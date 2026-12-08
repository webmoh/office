/* Cloud sync — Supabase RPC only. The anon key is public by design; the sync secret
   lives in this browser's localStorage and is never logged or embedded. */
(function () {
  'use strict';

  var URL = 'https://ytckahmzdjvhjqkudqyp.supabase.co';
  var ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl0Y2thaG16ZGp2aGpxa3VkcXlwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3MTk5MDksImV4cCI6MjExMjI5NTkwOX0.Z890GKb5h9oTIu3vOTRovlS3AWrAKbBcHBozGp-Jx_k';
  var STORE = 'msb-sync-v1';
  var PULL_TIMEOUT = 4000;
  var DEBOUNCE = 1500;

  var status = 'off';           // off | stale | saving | ok
  var timer = null;
  var busy = false;
  var pending = null;
  var lastOk = 0;
  var api = { onStatus: null };

  function readSecret() {
    try {
      var o = JSON.parse(localStorage.getItem(STORE) || '{}');
      return (o && typeof o.secret === 'string') ? o.secret : '';
    } catch (e) { return ''; }
  }
  function writeSecret(s) {
    try { localStorage.setItem(STORE, JSON.stringify({ secret: s || '' })); } catch (e) {}
  }
  function headers() {
    return { 'apikey': ANON, 'Authorization': 'Bearer ' + ANON, 'Content-Type': 'application/json' };
  }
  function setStatus(s) {
    if (status === s) return;
    status = s;
    if (typeof api.onStatus === 'function') {
      try { api.onStatus(s, lastOk); } catch (e) {}
    }
  }

  function pull() {
    var secret = readSecret();
    if (!secret) return Promise.resolve({ ok: false, reason: 'nosecret' });
    var ctl = null, timerId = null;
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    var opts = { method: 'POST', headers: headers(), body: JSON.stringify({ p_secret: secret }) };
    if (ctl) opts.signal = ctl.signal;
    var timedOut = false;
    var guard = new Promise(function (resolve) {
      timerId = setTimeout(function () { timedOut = true; if (ctl) { try { ctl.abort(); } catch (e) {} } resolve({ ok: false, reason: 'timeout' }); }, PULL_TIMEOUT);
    });
    var call = fetch(URL + '/rest/v1/rpc/get_state', opts).then(function (r) {
      if (!r.ok) return { ok: false, reason: 'http', status: r.status };
      return r.json().then(function (j) {
        var data = (j && typeof j === 'object' && !Array.isArray(j)) ? j : null;
        return { ok: true, data: data };
      });
    }).catch(function (e) {
      return { ok: false, reason: timedOut ? 'timeout' : ((e && e.name === 'AbortError') ? 'timeout' : 'network') };
    });
    return Promise.race([call, guard]).then(function (res) {
      clearTimeout(timerId);
      return res;
    });
  }

  function save(data) {
    var secret = readSecret();
    if (!secret) return Promise.resolve({ ok: false, reason: 'nosecret' });
    return fetch(URL + '/rest/v1/rpc/save_state', {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ p_secret: secret, p_data: data })
    }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) return { ok: false, reason: 'http', status: r.status };
        var j = null;
        try { j = JSON.parse(t); } catch (e) { j = null; }
        if (j && j.ok) return { ok: true, at: j.updated_at || '' };
        return { ok: false, reason: 'secret' };
      });
    }).catch(function () { return { ok: false, reason: 'network' }; });
  }

  function flush(obj) {
    if (!obj) return Promise.resolve({ ok: false, reason: 'nodata' });
    if (busy) { pending = obj; return Promise.resolve({ ok: false, reason: 'busy' }); }
    busy = true;
    setStatus('saving');
    return save(obj).then(function (res) {
      busy = false;
      if (res.ok) { lastOk = Date.now(); setStatus('ok'); }
      else setStatus(res.reason === 'nosecret' ? 'off' : 'stale');
      if (pending) { var p = pending; pending = null; return flush(p); }
      return res;
    });
  }

  function queue(obj) {
    if (!readSecret()) { setStatus('off'); return; }
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; flush(obj); }, DEBOUNCE);
  }

  function retryNow(getState) {
    if (!readSecret()) return;
    if (timer) { clearTimeout(timer); timer = null; }
    var s = (typeof getState === 'function') ? getState() : null;
    if (s) flush(s);
  }

  window.addEventListener('online', function () {
    if (readSecret()) setStatus('stale');
  });

  api.hasSecret = function () { return !!readSecret(); };
  api.getSecret = function () { return readSecret(); };
  api.setSecret = function (s) {
    writeSecret(s);
    if (s) setStatus('stale'); else setStatus('off');
  };
  api.clear = function () { writeSecret(''); setStatus('off'); };
  api.status = function () { return status; };
  api.lastOk = function () { return lastOk; };
  api.pull = pull;
  api.push = queue;
  api.flush = flush;
  api.retry = retryNow;
  api.url = URL;

  window.Sync = api;
})();
