/* Live layer — read-only numbers for the office rooms.
   Sources: Odoo drafts and n8n failures, through the two named webhooks
   in Settings → الوصلات. Nothing here writes anywhere. */
(function () {
  'use strict';
  var STORE = 'msb-live-v1';
  var LINKS = 'msb-links-v1';
  var DEF = {
    odoo: { stale: 600, every: 300000, label: 'أودو' },
    n8n: { stale: 300, every: 60000, label: 'n8n' }
  };
  var snap = loadSnap(), subs = [], busy = {};

  function loadSnap() {
    try { var r = localStorage.getItem(STORE); if (r) { var o = JSON.parse(r); if (o && typeof o === 'object') return o; } } catch (e) {}
    return {};
  }
  function saveSnap() { try { localStorage.setItem(STORE, JSON.stringify(snap)); } catch (e) {} }
  function links() {
    try { var a = JSON.parse(localStorage.getItem(LINKS) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function urlFor(kind) {
    var re = kind === 'odoo' ? /(odoo|أودو|اودو)/i : /(n8n|n8n\s*status)/i;
    var hit = links().filter(function (l) { return l && String(l.url || '').trim() && re.test(String(l.name || '')); })[0];
    return hit ? String(hit.url).trim() : '';
  }
  function emit() {
    saveSnap();
    subs.forEach(function (cb) { try { cb(); } catch (e) {} });
    try { render(); } catch (e) {}
  }
  function get(url) {
    return new Promise(function (res, rej) {
      var ctrl = window.AbortController ? new AbortController() : null;
      var t = setTimeout(function () { if (ctrl) ctrl.abort(); rej(new Error('timeout')); }, 8000);
      fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' }, cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(res).catch(function (e) { clearTimeout(t); rej(e); });
    });
  }
  function poll(kind) {
    var url = urlFor(kind);
    if (!url || busy[kind]) return;
    busy[kind] = true;
    var t0 = Date.now();
    get(url).then(function (j) {
      var ok = !!(j && j.ok === true && j.data);
      var prev = snap[kind] || {};
      snap[kind] = {
        ok: ok,
        data: ok ? j.data : (prev.data || null),
        error: ok ? null : String((j && j.error && (j.error.code || j.error.message)) || 'رد غير متوقع'),
        fetched_at: Date.now(),
        took: Date.now() - t0,
        fails: ok ? 0 : ((prev.fails || 0) + 1),
        stale_after: (j && j.meta && Number(j.meta.stale_after_s)) || DEF[kind].stale
      };
    }).catch(function (e) {
      var prev = snap[kind] || {};
      snap[kind] = {
        ok: false,
        data: prev.data || null,
        error: (e && e.name === 'AbortError') ? 'اتأخر في الرد' : 'مش قادر أوصل',
        fetched_at: prev.fetched_at || null,
        fails: (prev.fails || 0) + 1,
        stale_after: prev.stale_after || DEF[kind].stale
      };
    }).then(function () { busy[kind] = false; emit(); });
  }
  function stateOf(kind) {
    var s = snap[kind] || {};
    if (!urlFor(kind)) return 'off';
    if (!s.fetched_at) return s.fails ? 'error' : 'never';
    var age = (Date.now() - s.fetched_at) / 1000;
    if (s.ok && age <= (s.stale_after || DEF[kind].stale)) return 'fresh';
    if (s.ok) return 'stale';
    return 'error';
  }
  function n(v) { return (v === null || v === undefined || isNaN(Number(v))) ? null : Number(v); }
  function money(v) { var x = n(v); return x === null ? '' : x.toLocaleString('en-US'); }
  function clock(ts) { if (!ts) return ''; var d = new Date(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function ago(ts) {
    if (!ts) return '';
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'من ' + m + ' د';
    var h = Math.round(m / 60);
    return 'من ' + h + ' س';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; });
  }

  /* ---- what each room says ---- */
  function line(kind) {
    var st = stateOf(kind), s = snap[kind] || {}, d = s.data || {};
    if (st === 'off') return null;
    if (kind === 'odoo') {
      if (st === 'never') return { st: 'never', text: 'لسه مفيش بيانات', sub: 'أضف وصلة أودو في الإعدادات' };
      if (st === 'error' && !d.draft_invoices && d.draft_invoices !== 0) return { st: 'error', text: 'مش قادر أوصل بأودو', sub: 'آخر محاولة ' + clock(s.fetched_at), code: s.error };
      var c = n(d.draft_invoices), v = money(d.draft_value);
      var main = (c === 0 ? 'مفيش مسودات' : c + ' مسودة' + (v ? ' · ' + v + ' ج.م' : ''));
      if (st === 'fresh') return { st: 'fresh', text: main, sub: d.oldest_days ? 'أقدم واحدة ' + d.oldest_days + ' يوم' : '' };
      if (st === 'stale') return { st: 'stale', text: main, sub: 'آخر تحديث ' + clock(s.fetched_at) };
      return { st: 'error', text: 'مش قادر أوصل بأودو', sub: main + ' · ' + clock(s.fetched_at), code: s.error };
    }
    if (st === 'never') return { st: 'never', text: 'لسه مفيش بيانات', sub: 'أضف وصلة n8n في الإعدادات' };
    var f = n(d.failed_24h), lf = d.last_failure || {};
    var head = (f === 0 ? 'مفيش تشغيلات فاشلة' : f + ' تشغيل فاشل');
    var sub = (f && lf.workflow) ? (lf.workflow + (lf.at ? ' · ' + clock(new Date(lf.at).getTime()) : '')) : 'آخر 24 ساعة';
    if (st === 'fresh') return { st: 'fresh', text: head, sub: sub };
    if (st === 'stale') return { st: 'stale', text: head, sub: sub + ' · اتحدّث ' + clock(s.fetched_at) };
    return { st: 'error', text: 'مش قادر أوصل بـ n8n', sub: head + ' · ' + clock(s.fetched_at), code: s.error };
  }

  function kindOf(project) {
    if (!project) return '';
    if (project.live === 'odoo' || project.live === 'n8n') return project.live;
    var nm = String(project.name || '');
    if (/odoo|أودو|اودو/i.test(nm)) return 'odoo';
    if (/n8n/i.test(nm)) return 'n8n';
    return '';
  }
  function cardLine(project) {
    var kind = kindOf(project);
    if (!kind) return '';
    var l = line(kind);
    if (!l) return '';
    var sn = snap[kind] || {};
    var txt = l.text;
    if (l.st === 'stale' && sn.fetched_at) txt += ' · ' + clock(sn.fetched_at);
    var tip = (l.st === 'stale' ? 'آخر تحديث ' + clock(sn.fetched_at) : (l.st === 'error' ? ('آخر محاولة ' + clock(sn.fetched_at) + (l.code ? ' · ' + l.code : '')) : (l.sub || '')));
    return '<div class="card-live is-' + l.st + '" title="' + esc(tip) + '"><span class="lv-dot is-' + l.st + '"></span><span class="lv-txt">' + esc(txt) + '</span></div>';
  }

  /* ---- local counts (tasks) ---- */
  function tasks() {
    var out = { review: 0, late: 0, done: 0, reviewNames: [] };
    var st = window.__office && window.__office.state;
    if (!st || !st.projects) return out;
    var today = new Date(); var iso = today.getFullYear() + '-' + ('0' + (today.getMonth() + 1)).slice(-2) + '-' + ('0' + today.getDate()).slice(-2);
    st.projects.forEach(function (p) {
      (p.agents || []).forEach(function (a) {
        (a.tasks || []).forEach(function (t) {
          var s = (t && t.status) ? t.status : (t && t.done ? 'done' : 'new');
          if (s === 'review') { out.review++; if (out.reviewNames.length < 3) out.reviewNames.push(a.name); }
          else if (s === 'done') out.done++;
          else if (t && t.due && String(t.due) < iso) out.late++;
        });
      });
    });
    return out;
  }

  /* ---- render ---- */
  function kpiHTML(kind, value, label, sub, st, tone) {
    return '<div class="kpi is-' + st + (tone ? ' tone-' + tone : '') + '"><div class="kpi-top"><span class="lv-dot is-' + st + '"></span>' +
      '<b>' + esc(value) + '</b></div><span class="kpi-lab">' + esc(label) + '</span>' +
      (sub ? '<em>' + esc(sub) + '</em>' : '') + '</div>';
  }
  function paintCards() {
    var st = window.__office && window.__office.state;
    if (!st || !st.projects) return;
    st.projects.forEach(function (p) {
      var html = cardLine(p);
      ['.card[data-id="' + p.id + '"]', '.proj[data-id="' + p.id + '"]'].forEach(function (sel) {
        var el = document.querySelector(sel);
        if (!el) return;
        var box = el.querySelector('.card-live');
        if (!html) { if (box) box.parentNode.removeChild(box); return; }
        if (box) box.outerHTML = html; else el.insertAdjacentHTML('beforeend', html);
      });
    });
  }

  function render() {
    var bar = document.getElementById('liveBar');
    var panel = document.getElementById('needsPanel');
    var t = tasks();
    try { paintCards(); } catch (e) {}
    if (bar) {
      var o = snap.odoo || {}, nd = snap.n8n || {};
      var oSt = stateOf('odoo'), nSt = stateOf('n8n');
      var oCount = (o.data && n(o.data.draft_invoices) !== null) ? n(o.data.draft_invoices) : '—';
      var nCount = (nd.data && n(nd.data.failed_24h) !== null) ? n(nd.data.failed_24h) : '—';
      var tiles = '';
      if (oSt !== 'off') tiles += kpiHTML('odoo', oCount, 'مسودات أودو', o.data && o.data.draft_value ? money(o.data.draft_value) + ' ج.م' : '', oSt, (oCount > 0 ? 'warn' : ''));
      if (nSt !== 'off') tiles += kpiHTML('n8n', nCount, 'تشغيلات فاشلة', nSt === 'fresh' ? 'آخر 24 ساعة' : (nd.error || ''), nSt, (nCount > 0 ? 'bad' : ''));
      tiles += kpiHTML('local', t.review, 'بانتظار المراجعة', t.reviewNames.length ? t.reviewNames[0] : '', 'local');
      tiles += kpiHTML('local', t.late, 'فات موعدها', t.late ? 'مهام مفتوحة' : 'كله في الميعاد', 'local', (t.late > 0 ? 'warn' : ''));
      var html = tiles;
      if (bar.innerHTML !== html) bar.innerHTML = html;
      bar.hidden = false;
    }
    if (panel) {
      var items = [];
      var ln = line('n8n');
      if (ln && (ln.st === 'fresh' || ln.st === 'stale')) {
        var f = n((snap.n8n.data || {}).failed_24h);
        if (f > 0) items.push({ cls: 'red', title: ln.text, sub: ln.sub, st: ln.st });
      } else if (ln && ln.st === 'error') {
        items.push({ cls: 'red', title: ln.text, sub: ln.sub, st: 'error' });
      }
      var lo = line('odoo');
      if (lo && (lo.st === 'fresh' || lo.st === 'stale')) {
        var c = n((snap.odoo.data || {}).draft_invoices);
        if (c > 0) items.push({ cls: 'amber', title: lo.text, sub: lo.sub, st: lo.st });
      } else if (lo && lo.st === 'error') {
        items.push({ cls: 'red', title: lo.text, sub: lo.sub, st: 'error' });
      }
      if (t.review > 0) items.push({ cls: 'teal', title: t.review + ' مهمة بانتظار مراجعتك', sub: t.reviewNames.join(' · '), st: 'local' });
      if (t.late > 0) items.push({ cls: 'amber', title: t.late + ' مهمة فات موعدها', sub: 'من لوحة المهام', st: 'local' });
      var ph = '<div class="needs-head">محتاجك<span class="needs-n">' + items.length + '</span></div>' +
        (items.length
          ? '<ul>' + items.slice(0, 4).map(function (i) {
              return '<li class="' + i.cls + '"><span class="n-dot"></span><div><b>' + esc(i.title) + '</b>' +
                (i.sub ? '<em>' + esc(i.sub) + '</em>' : '') + '</div></li>';
            }).join('') + '</ul>'
          : '<p class="needs-empty">مفيش حاجة مستنياك دلوقتي</p>');
      if (panel.innerHTML !== ph) panel.innerHTML = ph;
      panel.hidden = false;
    }
  }

  function start() {
    render();
    poll('odoo'); poll('n8n');
    if (window.__liveTimer) clearInterval(window.__liveTimer);
    window.__liveTimer = setInterval(function () { poll('odoo'); poll('n8n'); render(); }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { poll('odoo'); poll('n8n'); render(); } });
  }

  window.Live = {
    start: start,
    refresh: function () { poll('odoo'); poll('n8n'); },
    on: function (cb) { subs.push(cb); },
    render: render,
    cardLine: cardLine,
    kindOf: kindOf,
    line: line,
    state: stateOf,
    snap: function (k) { return snap[k] || null; },
    urlFor: urlFor,
    clear: function () { snap = {}; saveSnap(); emit(); render(); }
  };
})();
