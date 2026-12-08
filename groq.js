/* Groq client — direct browser calls to api.groq.com (OpenAI-compatible). No proxy, no backend. */
(function () {
  'use strict';

  var BASE = 'https://api.groq.com/openai/v1';
  var KEY_STORE = 'msb-groq-v1';
  var DEFAULT_MODEL = 'openai/gpt-oss-20b';

  function readCfg() {
    try {
      var raw = localStorage.getItem(KEY_STORE);
      if (!raw) return { key: '', model: DEFAULT_MODEL };
      var o = JSON.parse(raw);
      return { key: o.key || '', model: o.model || DEFAULT_MODEL };
    } catch (e) { return { key: '', model: DEFAULT_MODEL }; }
  }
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

  function friendly(status, msg) {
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

  window.Groq = {
    DEFAULT_MODEL: DEFAULT_MODEL,
    cfg: readCfg,
    save: writeCfg,
    clear: clearCfg,
    listModels: listModels,
    pickModel: pickModel,
    chat: chat
  };
})();
