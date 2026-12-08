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
    if (readSecret()) { setStatus('stale'); rtConnect(); }
  });

  api.hasSecret = function () { return !!readSecret(); };
  api.getSecret = function () { return readSecret(); };
  api.setSecret = function (s) {
    writeSecret(s);
    if (s) { setStatus('stale'); rtConnect(); } else { setStatus('off'); api.rt.close(); }
  };
  api.clear = function () { writeSecret(''); setStatus('off'); api.rt.close(); };
  api.status = function () { return status; };
  api.lastOk = function () { return lastOk; };
  api.pull = pull;
  api.push = queue;
  api.flush = flush;
  api.retry = retryNow;
  api.url = URL;

  /* ---- realtime (Supabase Realtime broadcast, channel derived from the secret) ---- */
  var RT_ID = Math.random().toString(36).slice(2, 10);
  var RT = { ws: null, live: false, state: 'off', ref: 0, joinRef: '1', topic: '', tries: 0, hb: null, want: false, last: null, onRemote: null, log: [] };

  function hexOf(buf) {
    var b = new Uint8Array(buf), out = '';
    for (var i = 0; i < b.length; i++) out += ('0' + b[i].toString(16)).slice(-2);
    return out;
  }
  function channelFor(secret) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      var enc = new TextEncoder().encode('msb-sync-v1:' + secret);
      return crypto.subtle.digest('SHA-256', enc).then(function (d) { return 'msb-' + hexOf(d).slice(0, 32); })
        .catch(function () { return 'msb-fb-' + hexOf(new TextEncoder().encode(secret)).slice(0, 12); });
    }
    return Promise.resolve('msb-fb-' + hexOf(new TextEncoder().encode(secret)).slice(0, 12));
  }
  function rtSet(s) {
    if (RT.state === s) return;
    RT.state = s;
    if (typeof api.onRt === 'function') { try { api.onRt(s); } catch (e) {} }
  }
  function rtFrame(o) { try { RT.ws.send(JSON.stringify(o)); } catch (e) {} }
  function rtJoin() {
    RT.ref++;
    RT.joinRef = String(RT.ref);
    rtFrame({
      topic: RT.topic, event: 'phx_join', ref: RT.joinRef, join_ref: RT.joinRef,
      payload: { config: { broadcast: { self: false }, presence: { key: '' }, postgres_changes: [] }, access_token: ANON }
    });
    if (RT.hb) clearInterval(RT.hb);
    RT.hb = setInterval(function () {
      if (!RT.ws || RT.ws.readyState !== 1) return;
      RT.ref++;
      rtFrame({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(RT.ref) });
    }, 25000);
  }
  function rtDown() {
    RT.live = false;
    if (RT.hb) { clearInterval(RT.hb); RT.hb = null; }
    try { if (RT.ws) RT.ws.close(); } catch (e) {}
    RT.ws = null;
    rtSet(RT.want && readSecret() ? 'stale' : 'off');
    if (!RT.want || !readSecret()) return;
    RT.tries++;
    var wait = Math.min(15000, 800 * Math.pow(1.7, Math.min(RT.tries, 6)));
    setTimeout(function () { if (RT.want && !RT.ws) rtConnect(); }, wait);
  }
  function rtConnect() {
    var secret = readSecret();
    if (!secret) { RT.want = false; rtDown(); rtSet('off'); return; }
    RT.want = true;
    if (RT.ws && (RT.ws.readyState === 0 || RT.ws.readyState === 1)) return;
    rtSet('connecting');
    channelFor(secret).then(function (topic) {
      RT.topic = 'realtime:' + topic;
      var url = URL.replace('https://', 'wss://') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(ANON) + '&vsn=1.0.0';
      var ws;
      try { ws = new WebSocket(url); } catch (e) { rtSet('off'); return; }
      RT.ws = ws;
      ws.onopen = function () { RT.tries = 0; rtJoin(); };
      ws.onmessage = function (ev) {
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        RT.log.push((m.event || '?') + ':' + (m.topic || '') + ':' + ((m.payload && m.payload.status) || ''));
        if (RT.log.length > 20) RT.log.shift();
        if (m.event === 'phx_reply' && m.payload && m.payload.status === 'ok' && m.topic === RT.topic) {
          RT.live = true; rtSet('live');
          if (RT.last) { var l = RT.last; RT.last = null; rtPost(l); }
          return;
        }
        if (m.event === 'broadcast' && m.payload && m.payload.event === 'state') {
          var d = m.payload.payload || {};
          if (d.from && d.from === RT_ID) return;
          if (typeof RT.onRemote === 'function') { try { RT.onRemote(d); } catch (e) {} }
          return;
        }
        if (m.event === 'phx_error' || m.event === 'phx_close') rtDown();
      };
      ws.onclose = function () { rtDown(); };
      ws.onerror = function () { rtDown(); };
    });
  }
  function rtPost(msg) {
    if (!RT.ws || RT.ws.readyState !== 1 || !RT.live) { RT.last = msg; return; }
    RT.ref++;
    rtFrame({
      topic: RT.topic, event: 'broadcast', ref: String(RT.ref), join_ref: RT.joinRef,
      payload: { type: 'broadcast', event: 'state', payload: msg }
    });
  }

  api.rt = {
    id: RT_ID,
    state: function () { return RT.state; },
    onRemote: function (fn) { RT.onRemote = fn; },
    send: rtPost,
    connect: rtConnect,
    debug: function () { return { state: RT.state, topic: RT.topic, log: RT.log.slice(-8), ready: RT.ws ? RT.ws.readyState : -1 }; },
    close: function () { RT.want = false; rtDown(); }
  };
  api.onRt = null;

  window.Sync = api;
})();
