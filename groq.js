/* Groq client — direct browser calls to api.groq.com (OpenAI-compatible). No proxy, no backend. */
(function () {
  'use strict';

  var BASE = 'https://api.groq.com/openai/v1';
  var KEY_STORE = 'msb-groq-v1';
  var DEFAULT_MODEL = 'openai/gpt-oss-20b';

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
    if (status === 429) return { code: 'rate', text: 'الحد المجاني خلص مؤقتًا (429). استنى شوية وجرب تاني. ' + msg };
    if (status === 404 || /model/i.test(msg)) return { code: 'model', text: 'الموديل مش متاح للمفتاح ده (' + status + '). ' + msg };
    if (status >= 500) return { code: 'server', text: 'Groq عنده مشكلة دلوقتي (' + status + '). جرب بعد شوية. ' + msg };
    return { code: 'http', text: 'Groq رفض الطلب (' + status + '). ' + msg };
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
    var key = opts.key, model = opts.model, signal = opts.signal;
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
      var text = await r.text();
      if (!r.ok) {
        // gpt-oss sometimes emits a tool call with no tools in the request; retry once
        // with an explicit no-tools system line before giving up
        if (isToolErr(text) && !payload._toolRetry) {
          var hp = harden(payload);
          hp._toolRetry = true;
          return call(hp);
        }
        var err = friendly(r.status, errText(r.status, text));
        err.status = r.status;
        err.raw = text.slice(0, 300);
        throw err;
      }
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
    var key = opts.key, model = opts.model, signal = opts.signal;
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
      r = await fetch(BASE + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw { code: 'network', text: 'مش قادر أوصل لـ api.groq.com من المتصفح. اتأكد من النت.' };
    }
    if (!r.ok) {
      var t = await r.text();
      if (isToolErr(t)) {
        // same tool-call quirk while streaming: answer once without streaming
        var hp2 = harden({ messages: opts.messages });
        var r2 = await chat({
          key: key, model: model, messages: hp2.messages, maxTokens: opts.maxTokens || 900,
          effort: opts.effort, temperature: 0.35
        });
        if (opts.onDelta && r2.text) opts.onDelta(r2.text);
        return r2;
      }
      var err = friendly(r.status, errText(r.status, t));
      err.status = r.status;
      throw err;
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
    cfg: readCfg,
    setSession: setSession,
    save: writeCfg,
    clear: clearCfg,
    listModels: listModels,
    pickModel: pickModel,
    chat: chat,
    chatStream: chatStream
  };
})();
