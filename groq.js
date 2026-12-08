/* Groq client — direct browser calls to api.groq.com (OpenAI-compatible). No proxy, no backend. */
(function () {
  'use strict';

  var BASE = 'https://api.groq.com/openai/v1';
  var KEY_STORE = 'msb-groq-v1';
  var DEFAULT_MODEL = 'openai/gpt-oss-20b';
  /* free tier on the default model is 8000 TPM; when it clogs we retry, then fall
     back to the cheapest model on the same key instead of failing the whole run */
  var SMALL_MODEL = 'llama-3.1-8b-instant';
  var MAX_RETRIES = 3;
  var RETRY_MIN_MS = 800;
  var RETRY_MAX_MS = 15000;

  var sessionKey = '';
  function readCfg() {
    try {
      var raw = localStorage.getItem(KEY_STORE);
      if (!raw) return { key: sessionKey || '', model: DEFAULT_MODEL };
      var o = JSON.parse(raw);
      return { key: sessionKey || o.key || '', model: o.model || DEFAULT_MODEL };
    } catch (e) { return { key: sessionKey || '', model: DEFAULT_MODEL }; }
  }
  function setSession(k) { sessionKey = k || ''; }
  function writeCfg(cfg) {
    try { localStorage.setItem(KEY_STORE, JSON.stringify({ key: cfg.key || '', model: cfg.model || DEFAULT_MODEL })); }
    catch (e) { /* storage blocked */ }
  }
  function clearCfg() { try { localStorage.removeItem(KEY_STORE); } catch (e) {} }

  /* retry notices go to whatever the page registers, so the UI can say "waiting on the limit" */
  var noticeFn = null;
  function setRetryNotice(fn) { noticeFn = fn || null; }
  function notify(fn, info) { try { if (fn) fn(info); } catch (e) { /* ui must never break a call */ } }

  function errText(status, body) {
    var msg = '';
    try {
      var j = typeof body === 'string' ? JSON.parse(body) : body;
      msg = (j && j.error && (j.error.message || j.error.code)) || '';
    } catch (e) { msg = String(body || '').slice(0, 200); }
    return msg || ('HTTP ' + status);
  }

  function isToolErr(txt) { return /called a tool|tool choice is none/i.test(String(txt || '')); }
  function harden(payload) {
    var msgs = (payload.messages || []).slice();
    var line = '\nممنوع استخدام أي أدوات أو function calling — مفيش أدوات متاحة في الطلب ده. اكتب رد نصي عادي بس، ومن غير أي شكل يشبه استدعاء دالة.';
    if (msgs[0] && msgs[0].role === 'system') msgs[0] = { role: 'system', content: String(msgs[0].content || '') + line };
    else msgs.unshift({ role: 'system', content: line });
    var out = {};
    for (var k in payload) out[k] = payload[k];
    out.messages = msgs;
    out.temperature = 0.35;
    return out;
  }

  function friendly(status, msg) {
    if (isToolErr(msg)) return { code: 'tools', text: 'الموديل حاول ينفذ أداة والطلب مفيهوش أدوات فـ Groq رفضه (400). جرّب تاني، ولو اتكرر غيّر الموديل من الإعدادات لـ llama-3.3-70b-versatile.' };
    if (status === 401 || status === 403) return { code: 'auth', text: 'المفتاح مرفوض (' + status + '). ' + msg };
    if (status === 429) {
      var tpm = /tokens per minute \(TPM\):\s*Limit\s*(\d+)/i.exec(String(msg || ''));
      return {
        code: 'rate',
        text: 'حد Groq المجاني خلص دلوقتي، جرب تاني بعد لحظات.',
        detail: tpm ? ('الحد ' + tpm[1] + ' توكن/دقيقة') : ''
      };
    }
    if (status === 404 || /model/i.test(msg)) return { code: 'model', text: 'الموديل مش متاح للمفتاح ده (' + status + '). ' + msg };
    if (status >= 500) return { code: 'server', text: 'Groq عنده مشكلة دلوقتي (' + status + '). جرب بعد شوية. ' + msg };
    return { code: 'http', text: 'Groq رفض الطلب (' + status + '). ' + msg };
  }

  function sleep(ms, signal) {
    return new Promise(function (res, rej) {
      var t = setTimeout(res, ms);
      if (signal && signal.addEventListener) {
        if (signal.aborted) { clearTimeout(t); rej({ name: 'AbortError' }); return; }
        signal.addEventListener('abort', function () { clearTimeout(t); rej({ name: 'AbortError' }); }, { once: true });
      }
    });
  }

  /* Groq says "Please try again in 5.205s." — honour that, plus a small margin */
  function retryWaitMs(err) {
    var ms = 0;
    var h = err && err.retryAfter;
    if (h != null && h !== '' && isFinite(parseFloat(h))) ms = parseFloat(h) * 1000;
    if (!ms) {
      var txt = String((err && err.raw) || (err && err.text) || '');
      var m = /try again in\s*([0-9]+)m\s*([0-9]+(?:\.[0-9]+)?)s/i.exec(txt);
      if (m) ms = parseInt(m[1], 10) * 60000 + parseFloat(m[2]) * 1000;
      if (!ms) {
        m = /try again in\s*([0-9]+(?:\.[0-9]+)?)\s*(ms|s)/i.exec(txt);
        if (m) ms = (String(m[2]).toLowerCase() === 'ms') ? parseFloat(m[1]) : parseFloat(m[1]) * 1000;
      }
    }
    if (!ms) ms = 2500;
    ms += 400;
    if (ms < RETRY_MIN_MS) ms = RETRY_MIN_MS;
    if (ms > RETRY_MAX_MS) ms = RETRY_MAX_MS;
    return Math.round(ms);
  }

  function clone(p) { var o = {}; for (var k in p) o[k] = p[k]; return o; }

  /* one POST. Resolves with the raw Response; throws a friendly error object on !ok. */
  async function postOnce(payload, key, signal) {
    var r;
    try {
      r = await fetch(BASE + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(payload),
        signal: signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw { code: 'network', text: 'مش قادر أوصل لـ api.groq.com من المتصفح. اتأكد من النت.' };
    }
    if (r.ok) return r;
    var text = await r.text();
    var err = friendly(r.status, errText(r.status, text));
    err.status = r.status;
    err.raw = text.slice(0, 800);
    try { err.retryAfter = r.headers && r.headers.get ? r.headers.get('retry-after') : null; } catch (e2) { err.retryAfter = null; }
    throw err;
  }

  /* 429-aware POST: wait what Groq asks, retry up to MAX_RETRIES, then try a smaller model. */
  async function postRetry(payload, key, signal, notice) {
    var p = payload, tries = 0, smallUsed = false;
    while (true) {
      try {
        return await postOnce(p, key, signal);
      } catch (e) {
        if (!e || e.status !== 429) throw e;
        if (tries < MAX_RETRIES) {
          tries++;
          var ms = retryWaitMs(e);
          notify(notice, { kind: 'wait', attempt: tries, max: MAX_RETRIES, waitMs: ms, model: p.model });
          await sleep(ms, signal);
          continue;
        }
        if (!smallUsed && p.model !== SMALL_MODEL) {
          smallUsed = true; tries = 0;
          p = clone(p);
          p.model = SMALL_MODEL;
          delete p.reasoning_effort;
          notify(notice, { kind: 'model', attempt: 0, max: MAX_RETRIES, waitMs: 0, model: SMALL_MODEL });
          continue;
        }
        throw e;
      }
    }
  }

  async function listModels(key, signal) {
    var r;
    try {
      r = await fetch(BASE + '/models', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + key },
        signal: signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw { code: 'network', text: 'مش قادر أوصل لـ api.groq.com من المتصفح. اتأكد من النت.' };
    }
    var text = await r.text();
    if (!r.ok) throw friendly(r.status, errText(r.status, text));
    var data = {};
    try { data = JSON.parse(text); } catch (e) { throw { code: 'parse', text: 'رد غير مفهوم من Groq.' }; }
    var ids = (data.data || []).map(function (m) { return m.id; }).filter(Boolean).sort();
    return ids;
  }

  function pickModel(ids, current) {
    if (current && ids.indexOf(current) !== -1) return current;
    var pref = ['openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'];
    for (var i = 0; i < pref.length; i++) if (ids.indexOf(pref[i]) !== -1) return pref[i];
    return ids[0] || DEFAULT_MODEL;
  }

  async function chat(opts) {
    var key = opts.key, model = opts.model || DEFAULT_MODEL, signal = opts.signal;
    var notice = opts.onRetry || noticeFn;
    var body = {
      model: model,
      messages: opts.messages,
      temperature: opts.temperature == null ? 0.2 : opts.temperature,
      max_tokens: opts.maxTokens || 1400
    };
    if (opts.json) body.response_format = { type: 'json_object' };
    // gpt-oss models spend output tokens on reasoning first: keep that small so the
    // answer is not cut off with an empty content field.
    if (/^openai\/gpt-oss/.test(model)) body.reasoning_effort = opts.effort || 'low';

    async function call(payload) {
      var r;
      try {
        r = await postRetry(payload, key, signal, notice);
      } catch (e) {
        // gpt-oss sometimes emits a tool call with no tools in the request; retry once
        // with an explicit no-tools system line before giving up
        if (e && e.status !== 429 && isToolErr(e.raw || '') && !payload._toolRetry) {
          var hp = harden(payload);
          hp._toolRetry = true;
          return call(hp);
        }
        throw e;
      }
      var text = await r.text();
      var data = {};
      try { data = JSON.parse(text); } catch (e) { throw { code: 'parse', text: 'رد غير مفهوم من Groq.' }; }
      var choice = (data.choices || [])[0] || {};
      return {
        text: (choice.message && choice.message.content) || '',
        finish: choice.finish_reason || '',
        usage: data.usage || null,
        model: data.model || model
      };
    }

    try {
      return await call(body);
    } catch (e) {
      // some models reject response_format; retry once without it
      if (opts.json && e && e.status === 400 && /response_format|json/i.test((e.raw || '') + (e.text || ''))) {
        delete body.response_format;
        return await call(body);
      }
      throw e;
    }
  }

  async function chatStream(opts) {
    var key = opts.key, model = opts.model || DEFAULT_MODEL, signal = opts.signal;
    var notice = opts.onRetry || noticeFn;
    var body = {
      model: model,
      messages: opts.messages,
      temperature: opts.temperature == null ? 0.5 : opts.temperature,
      max_tokens: opts.maxTokens || 800,
      stream: true
    };
    if (/^openai\/gpt-oss/.test(model)) body.reasoning_effort = opts.effort || 'low';
    var r;
    try {
      r = await postRetry(body, key, signal, notice);
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      if (isToolErr(e && e.raw)) {
        // same tool-call quirk while streaming: answer once without streaming
        var hp2 = harden({ messages: opts.messages });
        var r2 = await chat({
          key: key, model: model, messages: hp2.messages, maxTokens: opts.maxTokens || 900,
          effort: opts.effort, temperature: 0.35, onRetry: notice
        });
        if (opts.onDelta && r2.text) opts.onDelta(r2.text);
        return r2;
      }
      throw e;
    }
    var ctype = r.headers.get('content-type') || '';
    if (!r.body || !r.body.getReader || ctype.indexOf('event-stream') === -1) {
      var raw = await r.text(), out = '';
      try {
        var j = JSON.parse(raw);
        out = (((j.choices || [])[0] || {}).message || {}).content || '';
      } catch (e) { out = ''; }
      if (!out) throw { code: 'parse', text: 'رد غير مفهوم من Groq.' };
      if (opts.onDelta) opts.onDelta(out);
      return { text: out, model: model };
    }
    var reader = r.body.getReader();
    var dec = new TextDecoder();
    var buf = '', full = '', reasoning = 0, finish = '';
    while (true) {
      var chunk = await reader.read();
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
      var lines = buf.split('\n');
      buf = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf('data:') !== 0) continue;
        var payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          var jj = JSON.parse(payload);
          var ch = jj.choices && jj.choices[0];
          var d = ch && ch.delta;
          if (ch && ch.finish_reason) finish = ch.finish_reason;
          if (d && d.reasoning) reasoning += String(d.reasoning).length;
          var c = d && d.content;
          if (c) { full += c; if (opts.onDelta) opts.onDelta(c); }
        } catch (e) { /* partial line */ }
      }
    }
    return { text: full, finish: finish, reasoningChars: reasoning, model: model };
  }

  window.Groq = {
    DEFAULT_MODEL: DEFAULT_MODEL,
    SMALL_MODEL: SMALL_MODEL,
    cfg: readCfg,
    setSession: setSession,
    save: writeCfg,
    clear: clearCfg,
    setRetryNotice: setRetryNotice,
    retryWaitMs: retryWaitMs,
    listModels: listModels,
    pickModel: pickModel,
    chat: chat,
    chatStream: chatStream
  };
})();
