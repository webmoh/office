/* Live layer — read-only numbers for the office rooms.
   Sources: Odoo drafts and n8n failures, through the two named webhooks
   in Settings → الوصلات. Nothing here writes anywhere. */
(function () {
  'use strict';
  var STORE = 'msb-live-v1';
  var LINKS = 'msb-links-v1';
  var DEF = {
    odoo: { stale: 600, every: 300000, label: 'أودو' },
    n8n: { stale: 300, every: 60000, label: 'n8n' },
    cost: { stale: 600, every: 300000, label: 'Cost Control' }
  };
  var SOURCES = ['n8n', 'odoo', 'cost'];
  /* Demo numbers, used only while a source has no webhook link. They are shown
     with a «تجريبي» marker everywhere; nothing here comes from his systems. */
  var DEMO = {
    n8n: { title: 'n8n', num: '12', unit: ' تشغيل النهاردة', em: '1 فشل', warn: true,
      line: 'قيود المستحقات 06:00 ✓ · المخزون 10:00 ✓ · مزامنة أودو فشلت 11:20' },
    odoo: { title: 'Odoo', num: '7', unit: ' فواتير مفتوحة', em: '128,400 ج.م', warn: false,
      line: '3 متأخرة · آخر ترحيل 11:04 · دفعات الشهر 41' },
    cost: { title: 'Cost Control', num: '2.4%', unit: ' فرق تكلفة', em: '3 أصناف', warn: true,
      line: 'زيت زيتون · دقيق · كرتون تغليف تحت الحد' }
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
    var re = kind === 'odoo' ? /(odoo|أودو|اودو)/i
      : (kind === 'cost' ? /(cost\s*control|costcontrol|كوست|تكلفة)/i : /(n8n|n8n\s*status)/i);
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
    if (!urlFor(kind)) return DEMO[kind] ? 'demo' : 'off';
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
    if (st === 'demo') {
      var DD = DEMO[kind];
      return { st: 'demo', text: DD.num + DD.unit + (DD.em ? ' · ' + DD.em : ''), sub: DD.line, demo: true };
    }
    if (kind === 'cost') {
      if (st === 'never') return { st: 'never', text: 'لسه مفيش بيانات', sub: 'أضف وصلة Cost Control في الإعدادات' };
      var gap = n(d.cost_gap_pct), items = n(d.items_below_min);
      var names = Array.isArray(d.items) ? d.items.slice(0, 3).join(' · ') : '';
      var mainC = (gap === null ? 'مفيش فرق مسجل' : 'فرق تكلفة ' + gap + '%') + (items ? ' · ' + items + ' أصناف' : '');
      if (st === 'fresh') return { st: 'fresh', text: mainC, sub: names };
      if (st === 'stale') return { st: 'stale', text: mainC, sub: names + ' · آخر تحديث ' + clock(s.fetched_at) };
      return { st: 'error', text: 'مش قادر أوصل بـ Cost Control', sub: mainC + ' · ' + clock(s.fetched_at), code: s.error };
    }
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
    if (project.live === 'odoo' || project.live === 'n8n' || project.live === 'cost') return project.live;
    var nm = String(project.name || '');
    if (/odoo|أودو|اودو/i.test(nm)) return 'odoo';
    if (/n8n/i.test(nm)) return 'n8n';
    if (/cost\s*control|costcontrol|كوست|تكلفة/i.test(nm)) return 'cost';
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
    var tip = l.demo ? 'بيانات تجريبية — مش من نظامك' : (l.st === 'stale' ? 'آخر تحديث ' + clock(sn.fetched_at) : (l.st === 'error' ? ('آخر محاولة ' + clock(sn.fetched_at) + (l.code ? ' · ' + l.code : '')) : (l.sub || '')));
    return '<div class="card-live is-' + l.st + '" title="' + esc(tip) + '"><span class="lv-dot is-' + l.st + '"></span><span class="lv-txt">' + esc(txt) + '</span>' +
      (l.demo ? '<span class="lv-demo">تجريبي</span>' : '') + '</div>';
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

  /* ---- pulse board: one block per source, each with its own numbers ---- */
  function srcView(kind) {
    var st = stateOf(kind), s = snap[kind] || {}, d = s.data || {}, D = DEMO[kind] || {};
    if (st === 'off') return null;
    if (st === 'demo') {
      return { st: 'demo', title: D.title, state: 'تجريبي · قراءة فقط', num: D.num, unit: D.unit,
        em: D.em, warn: !!D.warn, line: D.line, demo: true };
    }
    var lab = st === 'fresh' ? 'متصل · قراءة فقط' : (st === 'stale' ? 'بيانات قديمة · قراءة فقط'
      : (st === 'never' ? 'لسه مفيش بيانات' : 'مش قادر أوصل'));
    var stamp = (!s.fetched_at || st === 'fresh') ? '' : ' · آخر تحديث ' + clock(s.fetched_at);
    if (kind === 'odoo') {
      var c = n(d.draft_invoices), v = money(d.draft_value);
      return { st: st, title: 'Odoo', state: lab, num: c === null ? '—' : String(c), unit: ' فواتير مفتوحة',
        em: v ? v + ' ج.م' : '', warn: false,
        line: (d.oldest_days ? 'أقدم واحدة ' + d.oldest_days + ' يوم' : '') + stamp };
    }
    if (kind === 'cost') {
      var gap = n(d.cost_gap_pct), items = n(d.items_below_min);
      var names = Array.isArray(d.items) ? d.items.slice(0, 3).join(' · ') : '';
      return { st: st, title: 'Cost Control', state: lab, num: gap === null ? '—' : gap + '%', unit: ' فرق تكلفة',
        em: items ? items + ' أصناف' : '', warn: (items || 0) > 0,
        line: (names || '') + stamp };
    }
    var f = n(d.failed_24h), lf = d.last_failure || {};
    return { st: st, title: 'n8n', state: lab, num: f === null ? '—' : String(f), unit: ' تشغيل فاشل',
      em: '', warn: (f || 0) > 0,
      line: ((f && lf.workflow) ? (lf.workflow + (lf.at ? ' · ' + clock(new Date(lf.at).getTime()) : '')) : 'آخر 24 ساعة') + stamp };
  }
  function pulseHTML() {
    var rows = [], last = 0, demo = false;
    SOURCES.forEach(function (k) {
      var v = srcView(k);
      if (!v) return;
      var sn2 = snap[k] || {};
      if (v.demo) demo = true;
      else if (sn2.fetched_at) last = Math.max(last, sn2.fetched_at);
      rows.push('<div class="src' + (v.demo ? ' is-demo' : '') + '">' +
        '<div class="src-top"><span class="lv-dot is-' + v.st + '"></span><b>' + esc(v.title) + '</b><span>' + esc(v.state) + '</span></div>' +
        '<div class="src-num"><b>' + esc(v.num) + '</b>' + esc(v.unit) +
          (v.em ? '<em' + (v.warn ? ' class="warn"' : '') + '>' + esc(v.em) + '</em>' : '') + '</div>' +
        (v.line ? '<div class="src-line">' + esc(v.line) + '</div>' : '') +
      '</div>');
    });
    if (!rows.length) return '';
    var head = '<div class="pulse-head"><strong>نبض الشغل</strong><span>' +
      (demo ? 'بيانات تجريبية' : (last ? 'آخر تحديث ' + clock(last) : 'لسه مفيش تحديث')) + '</span></div>';
    return head + rows.join('');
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
      var o = snap.odoo || {}, nd = snap.n8n || {}, cd = snap.cost || {};
      var oSt = stateOf('odoo'), nSt = stateOf('n8n'), cSt = stateOf('cost');
      var oCount = (o.data && n(o.data.draft_invoices) !== null) ? n(o.data.draft_invoices) : '—';
      var nCount = (nd.data && n(nd.data.failed_24h) !== null) ? n(nd.data.failed_24h) : '—';
      var tiles = '';
      if (oSt !== 'off' && oSt !== 'demo') tiles += kpiHTML('odoo', oCount, 'مسودات أودو', o.data && o.data.draft_value ? money(o.data.draft_value) + ' ج.م' : '', oSt, (oCount > 0 ? 'warn' : ''));
      if (nSt !== 'off' && nSt !== 'demo') tiles += kpiHTML('n8n', nCount, 'تشغيلات فاشلة', nSt === 'fresh' ? 'آخر 24 ساعة' : (nd.error || ''), nSt, (nCount > 0 ? 'bad' : ''));
      if (cSt !== 'off' && cSt !== 'demo') tiles += kpiHTML('cost', (cd.data && n(cd.data.cost_gap_pct) !== null) ? n(cd.data.cost_gap_pct) + '%' : '—', 'فرق التكلفة', (cd.data && cd.data.items_below_min) ? (n(cd.data.items_below_min) + ' أصناف تحت الحد') : '', cSt, '');
      tiles += kpiHTML('local', t.review, 'بانتظار المراجعة', t.reviewNames.length ? t.reviewNames[0] : '', 'local');
      tiles += kpiHTML('local', t.late, 'فات موعدها', t.late ? 'مهام مفتوحة' : 'كله في الميعاد', 'local', (t.late > 0 ? 'warn' : ''));
      var html = tiles;
      if (bar.innerHTML !== html) bar.innerHTML = html;
      bar.hidden = !tiles;
    }
    var board = document.getElementById('pulseBoard');
    if (board) {
      var ph2 = pulseHTML();
      if (ph2) { if (board.innerHTML !== ph2) board.innerHTML = ph2; board.hidden = false; }
      else { board.hidden = true; board.innerHTML = ''; }
    }
    var trial = document.getElementById('trialBadge');
    if (trial) {
      var anyDemo = false;
      SOURCES.forEach(function (k) { if (stateOf(k) === 'demo') anyDemo = true; });
      trial.hidden = !anyDemo;
    }
    if (panel) {
      var items = [];
      var demoNeeds = false;
      SOURCES.forEach(function (k) { if (stateOf(k) === 'demo') demoNeeds = true; });
      var ln = line('n8n');
      if (ln && ln.st === 'demo') {
        items.push({ cls: 'red', title: 'وركفلو «مزامنة أودو» فشل 3 مرات', sub: 'بيانات تجريبية', val: 'إعادة' });
      } else if (ln && (ln.st === 'fresh' || ln.st === 'stale')) {
        var f = n((snap.n8n.data || {}).failed_24h);
        if (f > 0) items.push({ cls: 'red', title: ln.text, sub: ln.sub, st: ln.st, val: 'إعادة' });
      } else if (ln && ln.st === 'error') {
        items.push({ cls: 'red', title: ln.text, sub: ln.sub, st: 'error' });
      }
      var lo = line('odoo');
      if (lo && lo.st === 'demo') {
        items.push({ cls: 'amber', title: 'فاتورة مورد #INV/2026/118 مستنية اعتماد', sub: 'بيانات تجريبية', val: '12,400' });
      } else if (lo && (lo.st === 'fresh' || lo.st === 'stale')) {
        var c = n((snap.odoo.data || {}).draft_invoices);
        if (c > 0) items.push({ cls: 'amber', title: lo.text, sub: lo.sub, st: lo.st, val: (snap.odoo.data && snap.odoo.data.draft_value) ? money(snap.odoo.data.draft_value) : '' });
      } else if (lo && lo.st === 'error') {
        items.push({ cls: 'red', title: lo.text, sub: lo.sub, st: 'error' });
      }
      var lc = line('cost');
      if (lc && lc.st === 'demo') {
        items.push({ cls: 'amber', title: 'قيد تسوية مخزون (فرق 2.4%) للمراجعة', sub: 'بيانات تجريبية', val: '—' });
      } else if (lc && (lc.st === 'fresh' || lc.st === 'stale')) {
        var g2 = n((snap.cost.data || {}).cost_gap_pct), i2 = n((snap.cost.data || {}).items_below_min);
        if ((i2 || 0) > 0 || (g2 || 0) > 0) items.push({ cls: 'amber', title: lc.text, sub: lc.sub, st: lc.st, val: i2 ? (i2 + ' أصناف') : '' });
      } else if (lc && lc.st === 'error') {
        items.push({ cls: 'red', title: lc.text, sub: lc.sub, st: 'error' });
      }
      if (t.review > 0) items.push({ cls: 'teal', title: t.review + ' مهمة بانتظار مراجعتك', sub: t.reviewNames.join(' · '), st: 'local' });
      if (t.late > 0) items.push({ cls: 'amber', title: t.late + ' مهمة فات موعدها', sub: 'من لوحة المهام', st: 'local' });
      var ph = '<div class="needs-head">محتاجك' + (demoNeeds ? '<i class="needs-demo">تجريبي</i>' : '') +
        '<span class="needs-n">' + items.length + '</span></div>' +
        (items.length
          ? '<ul>' + items.slice(0, 4).map(function (i) {
              return '<li class="' + i.cls + '"><span class="n-dot"></span><div><b>' + esc(i.title) + '</b>' +
                (i.sub ? '<em>' + esc(i.sub) + '</em>' : '') + '</div>' +
                (i.val ? '<i class="n-val">' + esc(i.val) + '</i>' : '') + '</li>';
            }).join('') + '</ul>'
          : '<p class="needs-empty">مفيش حاجة مستنياك دلوقتي</p>');
      if (panel.innerHTML !== ph) panel.innerHTML = ph;
      panel.hidden = false;
    }
  }

  function start() {
    var board = document.getElementById('pulseBoard');
    if (board && !board.__wired) {
      board.__wired = true;
      try { if (localStorage.getItem('msb-pulse-closed') === '1') board.classList.add('is-collapsed'); } catch (e) {}
      board.addEventListener('click', function (ev) {
        if (!ev.target || !ev.target.closest || !ev.target.closest('.pulse-head')) return;
        var closed = board.classList.toggle('is-collapsed');
        try { localStorage.setItem('msb-pulse-closed', closed ? '1' : '0'); } catch (e) {}
      });
    }
    render();
    poll('odoo'); poll('n8n'); poll('cost');
    if (window.__liveTimer) clearInterval(window.__liveTimer);
    window.__liveTimer = setInterval(function () { poll('odoo'); poll('n8n'); poll('cost'); render(); }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { poll('odoo'); poll('n8n'); poll('cost'); render(); } });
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
