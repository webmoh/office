/* Mohamed Saied Businesses — app shell: state, UI, modals, persistence */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var STORE_KEY = 'msb-office-v1';
  var STATUS = {
    active: { label: 'شغال', hex: '#38d6b6', css: 'active' },
    waiting: { label: 'مستني', hex: '#f2b544', css: 'waiting' },
    done: { label: 'خلص', hex: '#43d97f', css: 'done' },
    paused: { label: 'متوقف', hex: '#8a97ae', css: 'paused' }
  };
  var ACCENTS = ['#38d6b6', '#8f7df8', '#f2b544', '#59a8f5', '#ef8fb4', '#43d97f'];
  var memOnly = false;
  function isPhone() { return window.matchMedia('(max-width: 760px)').matches; }

  /* ---------------- seed ---------------- */
  function seed() {
    var now = Date.now();
    return {
      v: 1,
      officeName: 'Mohamed Saied Businesses',
      projects: [
        { id: 'p1', name: 'منصة جامعة', status: 'active',
          agent: { name: 'وكيل التحصيلات', role: 'متابعة التحصيلات والمدفوعات',
            tracks: 'حالة تحصيل الرسوم لكل دفعة، المتأخرات، وتقارير الوصول',
            touch: ['تقارير التحصيل', 'كشف المدفوعات', 'حالة الطلاب'] } },
        { id: 'p2', name: 'Cost Control ERP', status: 'active',
          agent: { name: 'وكيل المخزن والتكاليف', role: 'متابعة المخزن والتكاليف',
            tracks: 'حركة المخزن، فروق التكاليف، والأصناف اللي قربت تخلص',
            touch: ['حركة المخزن', 'فروق التكاليف', 'تنبيهات الأصناف'] } },
        { id: 'p3', name: 'كورس Python', status: 'waiting',
          agent: { name: 'وكيل المذاكرة', role: 'تنظيم خطة المذاكرة',
            tracks: 'خطة الدروس، الواجبات المتأخرة، ومواعيد المراجعة',
            touch: ['خطة الدروس', 'الواجبات', 'ملاحظات المراجعة'] } },
        { id: 'p4', name: 'البريفنج اليومي', status: 'done',
          agent: { name: 'وكيل البريفنج', role: 'تجميع البريفنج اليومي',
            tracks: 'ملخص اليوم: المهام، المواعيد، والناقص',
            touch: ['ملخص اليوم', 'المواعيد', 'المهام المفتوحة'] } }
      ],
      pending: {
        projectName: 'مصاريف الفندق',
        agentName: 'وكيل مراجعة المصاريف',
        role: 'مراجع مصاريف',
        kind: 'expenses',
        tracks: 'مصاريف الفندق، الفواتير المرفقة، وفروق الحساب',
        touch: ['فواتير الفندق', 'كشف المصاريف', 'فروق الحساب']
      },
      events: [
        { ts: now - 4 * 60000, text: 'وكيل البريفنج خلّص ملخص اليوم' },
        { ts: now - 42 * 60000, text: 'وكيل المخزن والتكاليف حدّث حالة الأصناف' },
        { ts: now - 3 * 3600000, text: 'وكيل التحصيلات سجّل متابعة على دفعة متأخرة' }
      ]
    };
  }

  /* ---------------- persistence ---------------- */
  var state = load();
  var ui = { search: '', selected: null, dim: [] };

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && p.projects && p.projects.length !== undefined) return normalize(p);
      }
    } catch (e) { memOnly = true; }
    return normalize(seed());
  }
  function normalize(p) {
    p.v = 1;
    p.officeName = p.officeName || 'Mohamed Saied Businesses';
    p.projects = (p.projects || []).map(function (x, i) {
      return {
        id: x.id || 'p' + (i + 1) + '-' + Math.random().toString(36).slice(2, 6),
        name: x.name || 'مشروع',
        status: STATUS[x.status] ? x.status : 'active',
        agent: x.agent ? {
          name: x.agent.name || 'وكيل',
          role: x.agent.role || '',
          tracks: x.agent.tracks || '',
          touch: Array.isArray(x.agent.touch) ? x.agent.touch : [],
          kind: x.agent.kind === 'expenses' ? 'expenses' : 'view'
        } : null
      };
    });
    p.events = Array.isArray(p.events) ? p.events.slice(0, 40) : [];
    p.pending = p.pending || null;
    p.mode = p.mode === 'run' ? 'run' : 'view';
    p.runs = (p.runs && typeof p.runs === 'object') ? p.runs : {};
    return p;
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { memOnly = true; }
  }
  function addEvent(text) {
    state.events.unshift({ ts: Date.now(), text: text });
    state.events = state.events.slice(0, 40);
  }

  /* ---------------- helpers ---------------- */
  function relTime(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'الآن';
    if (m < 60) return 'من ' + m + ' دقيقة';
    var h = Math.round(m / 60);
    if (h < 24) return 'من ' + h + ' ساعة';
    var d = Math.round(h / 24);
    return 'من ' + d + ' يوم';
  }
  function accentFor(i) { return ACCENTS[i % ACCENTS.length]; }
  function roomNo(i) { return 'غرفة ' + (i + 1); }
  function byId(id) {
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === id) return state.projects[i];
    return null;
  }
  function indexOfId(id) {
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === id) return i;
    return -1;
  }
  function toast(msg) {
    var root = $('#toastRoot');
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2400);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2800);
  }

  /* ---------------- header + sidebar ---------------- */
  function renderHeader() {
    $('#officeName').textContent = state.officeName;
    document.title = state.officeName + ' · المكتب';
    document.querySelectorAll('.mode').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-mode') === state.mode);
    });
    var bar = $('#runBar');
    if (bar) bar.hidden = state.mode !== 'run';
  }

  function matches(p) {
    var q = ui.search.trim().toLowerCase();
    if (!q) return true;
    var hay = (p.name + ' ' + (p.agent ? p.agent.name + ' ' + p.agent.role : '')).toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function projActions(p) {
    if (!isExpenses(p)) return '';
    var run = runOf(p);
    var out = '';
    if (state.mode === 'run') out += '<button class="btn btn-mini btn-primary" data-upload="' + esc(p.id) + '">ارفع ملف المصاريف</button>';
    if (run) out += '<button class="btn btn-mini" data-result="' + esc(p.id) + '">النتيجة · ' + esc(hhmm(run.at)) + '</button>';
    return out ? '<div class="proj-acts">' + out + '</div>' : '';
  }

  function renderSidebar() {
    var list = $('#projList');
    var q = ui.search.trim();
    var html = '';
    state.projects.forEach(function (p, i) {
      var st = STATUS[p.status];
      var hit = matches(p);
      var cls = 'proj' + (ui.selected === p.id ? ' is-selected' : '') + (q && !hit ? ' is-dim' : '');
      html += '<div class="' + cls + '" data-id="' + esc(p.id) + '" role="button" tabindex="0">' +
        '<div class="proj-top">' +
          '<span class="dot ' + st.css + '"></span>' +
          '<h3>' + esc(p.name) + '</h3>' +
          '<button class="proj-edit" data-edit="' + esc(p.id) + '" title="تعديل" aria-label="تعديل ' + esc(p.name) + '">✎</button>' +
        '</div>' +
        '<div class="proj-agent">' + esc(p.agent ? p.agent.name : 'بدون وكيل — اضغط + وكيل جديد') + '</div>' +
        '<div class="proj-meta">' +
          '<select class="status-select st-' + st.css + '" data-status="' + esc(p.id) + '" aria-label="حالة ' + esc(p.name) + '">' +
            Object.keys(STATUS).map(function (k) {
              return '<option value="' + k + '"' + (k === p.status ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
            }).join('') +
          '</select>' +
          '<span class="proj-room">' + roomNo(i) + '</span>' +
        '</div>' +
        projActions(p) +
      '</div>';
    });
    list.innerHTML = html || '<p style="color:#5f6c85;font-size:12px;padding:6px 4px">مفيش مشاريع مطابقة.</p>';
    $('#projCount').textContent = state.projects.length;
    renderPending();
  }

  function renderPending() {
    var slot = $('#pendingSlot');
    if (!state.pending) { slot.innerHTML = ''; return; }
    var p = state.pending;
    slot.innerHTML =
      '<div class="pending-card">' +
        '<div class="pc-label"><span class="dot"></span> طلب موافقة</div>' +
        '<h3>' + esc(p.agentName) + ' · ' + esc(p.role) + '</h3>' +
        '<p>مشروع «' + esc(p.projectName) + '» — مفيش أي وكيل أو ربط بيتعمل قبل موافقتك.</p>' +
        '<div class="pc-actions">' +
          '<button class="btn btn-primary" data-pending="approve">مراجعة</button>' +
          '<button class="btn" data-pending="reject">رفض</button>' +
        '</div>' +
      '</div>';
  }

  function renderEvents() {
    var el = $('#events');
    var items = state.events.slice(0, 3);
    el.innerHTML = '<span class="events-label">آخر الأحداث</span><div class="events-list">' +
      (items.length ? items.map(function (e) {
        return '<span class="event"><time>' + esc(relTime(e.ts)) + '</time>' + esc(e.text) + '</span>';
      }).join('') : '<span class="event">لسه مفيش أحداث</span>') +
      '</div>';
  }

  function renderCards() {
    var layer = $('#cards');
    layer.innerHTML = '';
    if (isPhone()) {
      if (window.OfficeScene) window.OfficeScene.bindCards({});
      return;
    }
    var map = {};
    state.projects.forEach(function (p, i) {
      var st = STATUS[p.status];
      var el = document.createElement('div');
      el.className = 'card' + (ui.selected === p.id ? ' is-selected' : '') + (ui.search.trim() && !matches(p) ? ' is-dim' : '');
      el.dataset.id = p.id;
      el.innerHTML =
        '<div class="card-title"><span class="dot ' + st.css + '"></span><span>' + esc(p.name) + '</span>' +
        (runOf(p) ? '<span class="card-run" title="مراجعة جاهزة">✓</span>' : '') + '</div>' +
        '<div class="card-meta"><span class="card-agent">' + esc(p.agent ? p.agent.name : 'بدون وكيل') + '</span>' +
        '<span class="card-st" style="color:' + st.hex + '">' + st.label + '</span></div>';
      el.addEventListener('click', function () { select(p.id); });
      layer.appendChild(el);
      map[p.id] = el;
    });
    for (var k = 0; k < 2; k++) {
      var e = document.createElement('div');
      e.className = 'card card-empty';
      e.dataset.empty = String(k);
      e.innerHTML = '<div class="card-title">+ غرفة فاضية</div><div class="card-meta"><span class="card-agent">اضغط لتضيف وكيل</span></div>';
      e.addEventListener('click', function () { openApproval(null); });
      layer.appendChild(e);
      map['empty-' + k] = e;
    }
    if (window.OfficeScene) window.OfficeScene.bindCards(map);
  }

  function renderAll() {
    renderHeader();
    renderSidebar();
    renderEvents();
    renderCards();
    syncScene();
  }

  function syncScene() {
    if (!window.OfficeScene) return;
    var rooms = state.projects.map(function (p, i) {
      return { id: p.id, status: p.status, accent: accentFor(i), empty: false };
    });
    rooms.push({ id: 'empty-0', empty: true }, { id: 'empty-1', empty: true });
    OfficeScene.setRooms(rooms);
    OfficeScene.setSelected(ui.selected);
    OfficeScene.setDimmed(ui.search.trim() ? state.projects.filter(function (p) { return !matches(p); }).map(function (p) { return p.id; }) : []);
  }

  function select(id) {
    ui.selected = (ui.selected === id) ? null : id;
    renderSidebar();
    renderCards();
    if (window.OfficeScene) {
      OfficeScene.setSelected(ui.selected);
      if (ui.selected) OfficeScene.focusRoom(ui.selected);
    }
  }

  /* ---------------- modal plumbing ---------------- */
  var modalRoot = $('#modalRoot');
  function openModal(html, onMount, sheet) {
    modalRoot.hidden = false;
    modalRoot.className = 'modal-root' + (sheet ? ' is-sheet' : '');
    modalRoot.innerHTML = '<div class="modal' + (sheet ? ' sheet' : '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    modalRoot.onclick = function (ev) { if (ev.target === modalRoot) closeModal(); };
    document.addEventListener('keydown', escClose);
    if (onMount) onMount(modalRoot);
    var first = modalRoot.querySelector('input,select,textarea,button');
    if (first && window.innerWidth > 760) first.focus();
  }
  function escClose(ev) { if (ev.key === 'Escape') closeModal(); }
  function closeModal() {
    modalRoot.hidden = true;
    modalRoot.className = 'modal-root';
    modalRoot.innerHTML = '';
    document.removeEventListener('keydown', escClose);
  }

  function touchChips(touch) {
    return '<div class="chips">' + (touch || []).map(function (t) {
      return '<span class="chip chip-lock">' + esc(t) + '</span>';
    }).join('') + '</div>';
  }

  var ROLE_SUGGESTIONS = ['وكيل التحصيلات', 'وكيل المخزن والتكاليف', 'وكيل المذاكرة', 'وكيل البريفنج', 'مراجع مصاريف'];

  function openApproval(prefill) {
    var pf = prefill || {};
    var options = state.projects.map(function (p, i) {
      return '<option value="' + esc(p.id) + '"' + (p.name === pf.projectName ? ' selected' : '') + '>' +
        roomNo(i) + ' — ' + esc(p.name) + (p.agent ? ' (فيها وكيل)' : '') + '</option>';
    }).join('');
    var isNew = !pf.projectName || !state.projects.some(function (p) { return p.name === pf.projectName; });

    var html =
      '<div class="modal-head">' +
        '<h2>وكيل جديد</h2>' +
        '<p>مفيش أي وكيل أو ربط بيتعمل قبل موافقتك.</p>' +
      '</div>' +
      '<div class="modal-body">' +
        '<div class="field">' +
          '<label for="apProject">المشروع</label>' +
          '<select id="apProject"><option value="__new" selected>+ مشروع جديد (غرفة فاضية)</option>' + options + '</select>' +
        '</div>' +
        '<div class="field" id="apNewNameWrap">' +
          '<label for="apNewName">اسم المشروع الجديد</label>' +
          '<input id="apNewName" type="text" value="' + esc(isNew ? (pf.projectName || '') : '') + '" placeholder="مثال: مصاريف الفندق"/>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field"><label for="apAgent">اسم الوكيل</label>' +
            '<input id="apAgent" type="text" value="' + esc(pf.agentName || '') + '" placeholder="وكيل مراجعة المصاريف"/></div>' +
          '<div class="field"><label for="apRole">الدور</label>' +
            '<input id="apRole" type="text" value="' + esc(pf.role || '') + '" placeholder="مراجع مصاريف"/></div>' +
        '</div>' +
        '<div class="chips" id="apSuggest">' + ROLE_SUGGESTIONS.map(function (r) {
          return '<span class="chip chip-suggest" data-role="' + esc(r) + '">' + esc(r) + '</span>';
        }).join('') + '</div>' +
        '<div class="field"><label for="apKind">نوع الوكيل</label>' +
          '<select id="apKind">' +
            '<option value="view"' + (pf.kind === 'expenses' ? '' : ' selected') + '>عرض ومتابعة (مجاني)</option>' +
            '<option value="expenses"' + (pf.kind === 'expenses' ? ' selected' : '') + '>مراجعة مصاريف (تنفيذ فعلي · Groq)</option>' +
          '</select>' +
          '<span class="hintline">وكيل المصاريف بيقرا ملف CSV/XLSX على جهازك، وبيبعت ملخص رقمي لـ Groq بمفتاحك.</span></div>' +
        '<div class="field"><label for="apTracks">بيتابع إيه</label>' +
          '<textarea id="apTracks" placeholder="المهام والحاجات اللي الوكيل مسؤول عنها">' + esc(pf.tracks || '') + '</textarea></div>' +
        '<div class="field"><label>مسموح يلمس (قراءة فقط)</label>' + touchChips(pf.touch && pf.touch.length ? pf.touch : ['تقارير المشروع', 'ملفات المكتب', 'حالة المهام']) +
          '<span class="hintline">في النسخة المجانية ده عرض بس — مفيش تنفيذ ولا تعديل على أي نظام.</span></div>' +
        '<div class="cost-line"><span aria-hidden="true">●</span><span><strong>مجاني</strong> · بيشتغل على جهاز المكتب · بدون مفتاح AI</span></div>' +
        '<div class="callout"><span class="co-icon" aria-hidden="true">✓</span><span>بعد الموافقة بس بتتعمل الغرفة والوكيل. الرفض مش بيسيب أي أثر.</span></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="apApprove">موافقة وإنشاء الوكيل</button>' +
        '<button class="btn" id="apCancel">إلغاء</button>' +
        '<span class="spacer"></span>' +
      '</div>';

    openModal(html, function (root) {
      var sel = $('#apProject', root);
      var wrap = $('#apNewNameWrap', root);
      var syncNew = function () { wrap.style.display = sel.value === '__new' ? '' : 'none'; };
      sel.addEventListener('change', syncNew);
      syncNew();
      $('#apSuggest', root).addEventListener('click', function (ev) {
        var t = ev.target.closest('[data-role]');
        if (!t) return;
        $('#apRole', root).value = t.getAttribute('data-role');
        if (!$('#apAgent', root).value) $('#apAgent', root).value = t.getAttribute('data-role');
      });
      $('#apCancel', root).addEventListener('click', closeModal);
      $('#apApprove', root).addEventListener('click', function () { approveFrom(root); });
    });
  }

  function approveFrom(root) {
    var selVal = $('#apProject', root).value;
    var newName = $('#apNewName', root).value.trim();
    var agentName = $('#apAgent', root).value.trim();
    var role = $('#apRole', root).value.trim();
    var tracks = $('#apTracks', root).value.trim();
    var kind = $('#apKind', root) && $('#apKind', root).value === 'expenses' ? 'expenses' : 'view';

    var target = selVal === '__new' ? null : byId(selVal);
    var projectName = target ? target.name : newName;
    if (!projectName) { toast('اكتب اسم المشروع الأول'); $('#apNewName', root).focus(); return; }
    if (!agentName) { toast('اكتب اسم الوكيل'); $('#apAgent', root).focus(); return; }

    var touch = ['تقارير المشروع', 'ملفات المكتب', 'حالة المهام'];
    var agent = { name: agentName, role: role || 'وكيل', tracks: tracks || '—', touch: touch, kind: kind };

    if (target) {
      target.agent = agent;
      if (state.pending && state.pending.projectName === target.name) state.pending = null;
      addEvent('تمت الموافقة على «' + agentName + '» في ' + roomNo(indexOfId(target.id)) + ' — ' + target.name);
      ui.selected = target.id;
    } else {
      var id = 'p' + Date.now().toString(36);
      state.projects.push({ id: id, name: projectName, status: 'waiting', agent: agent });
      if (state.pending && state.pending.projectName === projectName) state.pending = null;
      addEvent('تمت الموافقة على «' + agentName + '» — غرفة جديدة: ' + projectName);
      ui.selected = id;
    }
    save();
    closeModal();
    renderAll();
    toast('تم إنشاء الوكيل بعد موافقتك');
    if (window.OfficeScene && ui.selected) setTimeout(function () { OfficeScene.focusRoom(ui.selected); }, 120);
  }

  function sheetActions(p) {
    if (!isExpenses(p)) return '';
    var run = runOf(p);
    var out = '';
    if (state.mode === 'run') out += '<button class="btn btn-primary" id="shUpload">ارفع ملف المصاريف</button>';
    else out += '<button class="btn" id="shRunMode">حوّل لتنفيذ فعلي</button>';
    if (run) out += '<button class="btn" id="shResult">افتح آخر نتيجة · ' + esc(hhmm(run.at)) + '</button>';
    return '<div class="sh-actions">' + out + '</div>';
  }

  function openRoomSheet(id) {
    var p = byId(id);
    if (!p) return;
    var idx = indexOfId(id);
    var st = STATUS[p.status];
    var opts = Object.keys(STATUS).map(function (k) {
      return '<option value="' + k + '"' + (k === p.status ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
    }).join('');
    var html =
      '<div class="sheet-head">' +
        '<div class="sh-title"><span class="dot ' + st.css + '"></span>' + esc(p.name) + '</div>' +
        '<button class="btn btn-icon" id="sheetX" aria-label="إغلاق">✕</button>' +
      '</div>' +
      '<div class="sheet-body">' +
        '<div class="sh-row"><span class="sh-label">الوكيل</span><span class="sh-val">' + esc(p.agent ? p.agent.name : 'بدون وكيل') + '</span></div>' +
        (p.agent && p.agent.role ? '<div class="sh-row"><span class="sh-label">الدور</span><span class="sh-val">' + esc(p.agent.role) + '</span></div>' : '') +
        (p.agent && p.agent.tracks ? '<p class="sh-note">' + esc(p.agent.tracks) + '</p>' : '') +
        '<div class="sh-row"><span class="sh-label">الحالة</span>' +
          '<select class="status-select st-' + st.css + '" id="sheetStatus">' + opts + '</select></div>' +
        '<div class="sh-row"><span class="sh-label">الغرفة</span><span class="sh-val">' + roomNo(idx) + '</span></div>' +
        sheetActions(p) +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="sheetEdit">تعديل المشروع</button>' +
        '<button class="btn" id="sheetClose">إغلاق</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#sheetX', root).addEventListener('click', closeModal);
      $('#sheetClose', root).addEventListener('click', closeModal);
      $('#sheetEdit', root).addEventListener('click', function () { closeModal(); openEdit(id); });
      var up = $('#shUpload', root);
      if (up) up.addEventListener('click', function () { closeModal(); pickExpensesFile(id); });
      var rm = $('#shRunMode', root);
      if (rm) rm.addEventListener('click', function () { closeModal(); state.mode = 'run'; save(); renderAll(); toast('وضع التنفيذ الفعلي شغال'); });
      var rs = $('#shResult', root);
      if (rs) rs.addEventListener('click', function () { closeModal(); openResult(id); });
      $('#sheetStatus', root).addEventListener('change', function (ev) {
        var v = ev.target.value;
        if (!STATUS[v] || v === p.status) return;
        p.status = v;
        addEvent('حالة «' + p.name + '» بقت: ' + STATUS[v].label);
        save(); renderAll(); closeModal(); toast('تم تحديث الحالة');
      });
    }, true);
  }

  function openEdit(id) {
    var p = byId(id);
    if (!p) return;
    var idx = indexOfId(id);
    var html =
      '<div class="modal-head"><h2>تعديل ' + esc(p.name) + '</h2><p>' + roomNo(idx) + ' · كل حاجة قابلة للتعديل</p></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="edName">اسم المشروع</label><input id="edName" type="text" value="' + esc(p.name) + '"/></div>' +
        '<div class="field-row">' +
          '<div class="field"><label for="edAgent">اسم الوكيل</label><input id="edAgent" type="text" value="' + esc(p.agent ? p.agent.name : '') + '"/></div>' +
          '<div class="field"><label for="edRole">الدور</label><input id="edRole" type="text" value="' + esc(p.agent ? p.agent.role : '') + '"/></div>' +
        '</div>' +
        '<div class="field"><label for="edStatus">حالة الشغل</label><select id="edStatus">' +
          Object.keys(STATUS).map(function (k) {
            return '<option value="' + k + '"' + (k === p.status ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label for="edTracks">بيتابع إيه</label><textarea id="edTracks">' + esc(p.agent ? p.agent.tracks : '') + '</textarea></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="edSave">حفظ</button>' +
        '<button class="btn" id="edCancel">إلغاء</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn btn-danger" id="edDelete">حذف المشروع</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#edCancel', root).addEventListener('click', closeModal);
      $('#edSave', root).addEventListener('click', function () {
        var name = $('#edName', root).value.trim() || p.name;
        if (name !== p.name) addEvent('تم تغيير اسم مشروع «' + p.name + '» لـ «' + name + '»');
        p.name = name;
        var an = $('#edAgent', root).value.trim();
        if (an || p.agent) {
          p.agent = p.agent || { name: '', role: '', tracks: '', touch: [] };
          p.agent.name = an || p.agent.name;
          p.agent.role = $('#edRole', root).value.trim();
          p.agent.tracks = $('#edTracks', root).value.trim();
        }
        var st = $('#edStatus', root).value;
        if (STATUS[st] && st !== p.status) { p.status = st; addEvent('حالة «' + p.name + '» بقت: ' + STATUS[st].label); }
        save(); closeModal(); renderAll(); toast('تم الحفظ');
      });
      $('#edDelete', root).addEventListener('click', function () {
        state.projects = state.projects.filter(function (x) { return x.id !== id; });
        addEvent('تم حذف مشروع «' + p.name + '»');
        if (ui.selected === id) ui.selected = null;
        save(); closeModal(); renderAll(); toast('تم الحذف');
      });
    });
  }

  function modelOptions(cur) {
    var list = ['openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'];
    if (cur && list.indexOf(cur) === -1) list.unshift(cur);
    return list.map(function (m) {
      return '<option value="' + esc(m) + '"' + (m === cur ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');
  }

  function openSettings() {
    var cfg = Groq.cfg();
    var html =
      '<div class="modal-head"><h2>الإعدادات</h2><p>اسم المكتب، ومفتاح التنفيذ الفعلي</p></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="stName">اسم المكتب</label><input id="stName" type="text" value="' + esc(state.officeName) + '"/></div>' +
        '<div class="field"><label for="stKey">Groq API key — للتنفيذ الفعلي</label>' +
          '<div class="key-row">' +
            '<input id="stKey" type="password" value="' + esc(cfg.key) + '" placeholder="gsk_..." autocomplete="off" spellcheck="false"/>' +
            '<button class="btn" id="stKeyShow" type="button">إظهار</button>' +
          '</div>' +
          '<span class="hintline">المفتاح بيتخزن في المتصفح على الجهاز ده بس، ومش بيتبعت لأي مكان غير api.groq.com. أي حد يستخدم المتصفح ده يقدر يستخدم المفتاح — امسحه لو الجهاز مش بتاعك.</span>' +
        '</div>' +
        '<div class="field"><label for="stModel">الموديل</label>' +
          '<select id="stModel">' + modelOptions(cfg.model) + '</select>' +
          '<span class="hintline">اضغط «اختبر المفتاح» عشان تجيب الموديلات المتاحة لمفتاحك.</span></div>' +
        '<div class="chips">' +
          '<button class="btn" id="stTest" type="button">اختبر المفتاح</button>' +
          '<button class="btn btn-danger" id="stKeyClear" type="button">امسح المفتاح</button>' +
        '</div>' +
        '<div class="test-out" id="stTestOut" hidden></div>' +
        '<div class="cost-line"><span aria-hidden="true">●</span><span>بيانات المكتب محفوظة في المتصفح على الجهاز ده — مفيش سيرفر ومفيش اشتراك.</span></div>' +
        '<div class="field"><label>نسخة احتياطية</label><div class="chips"><button class="btn" id="stExport" type="button">تنزيل نسخة JSON (من غير المفتاح)</button></div></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="stSave">حفظ</button>' +
        '<button class="btn" id="stCancel">إلغاء</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn btn-danger" id="stReset">استعادة البيانات الافتراضية</button>' +
      '</div>';
    openModal(html, function (root) {
      var out = $('#stTestOut', root);
      $('#stCancel', root).addEventListener('click', closeModal);
      $('#stKeyShow', root).addEventListener('click', function () {
        var f = $('#stKey', root);
        var show = f.type === 'password';
        f.type = show ? 'text' : 'password';
        this.textContent = show ? 'إخفاء' : 'إظهار';
      });
      $('#stSave', root).addEventListener('click', function () {
        var n = $('#stName', root).value.trim();
        if (n && n !== state.officeName) { addEvent('تم تغيير اسم المكتب لـ «' + n + '»'); state.officeName = n; }
        Groq.save({ key: $('#stKey', root).value.trim(), model: $('#stModel', root).value });
        save(); closeModal(); renderAll(); toast('تم الحفظ');
      });
      $('#stTest', root).addEventListener('click', function () {
        var key = $('#stKey', root).value.trim();
        out.hidden = false; out.className = 'test-out'; out.textContent = 'بختبر المفتاح…';
        if (!key) { out.className = 'test-out bad'; out.textContent = 'مفيش مفتاح. الصق المفتاح الأول.'; return; }
        Groq.listModels(key).then(function (ids) {
          var chat = ids.filter(function (m) { return !/whisper|tts|guard|safety/i.test(m); });
          var pick = Groq.pickModel(chat.length ? chat : ids, $('#stModel', root).value);
          var sel = $('#stModel', root);
          sel.innerHTML = (chat.length ? chat : ids).map(function (m) {
            return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
          }).join('');
          sel.value = pick;
          Groq.save({ key: key, model: pick });
          out.className = 'test-out ok';
          out.textContent = 'المفتاح شغال · متاح ' + ids.length + ' موديل · اخترنا ' + pick;
        }).catch(function (err) {
          out.className = 'test-out bad';
          out.textContent = (err && err.text) || 'الاختبار فشل.';
        });
      });
      $('#stKeyClear', root).addEventListener('click', function () {
        Groq.clear();
        $('#stKey', root).value = '';
        out.hidden = false; out.className = 'test-out'; out.textContent = 'اتمسح المفتاح من الجهاز.';
        toast('تم مسح المفتاح');
      });
      $('#stExport', root).addEventListener('click', function () {
        var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'office-backup.json';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
      });
      $('#stReset', root).addEventListener('click', function () {
        state = normalize(seed());
        save(); closeModal(); renderAll(); toast('تم استعادة البيانات الافتراضية');
      });
    });
  }

  /* ---------------- expenses agent (Groq, from the browser) ---------------- */
  var runAbort = null;

  function hhmm(ts) {
    try { return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  function fmtMoney(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    try { return n.toLocaleString('en-US', { maximumFractionDigits: 2 }); } catch (e) { return String(n); }
  }
  function isExpenses(p) { return !!(p && p.agent && p.agent.kind === 'expenses'); }
  function runOf(p) { return (state.runs && state.runs[p.id]) || null; }
  function hasKey() { return !!(window.Groq && Groq.cfg().key); }

  function pickExpensesFile(pid) {
    var inp = $('#fileInput');
    if (!inp) return;
    inp.value = '';
    inp.dataset.project = pid;
    inp.click();
  }
  function onFilePicked() {
    var inp = $('#fileInput');
    var f = inp.files && inp.files[0];
    var pid = inp.dataset.project;
    if (!f || !pid) return;
    previewExpenses(pid, f);
  }

  function openError(title, text, opts) {
    opts = opts || {};
    var html = '<div class="modal-head"><h2>' + esc(title) + '</h2><p>مفيش أي حاجة اتخزنت من المحاولة دي.</p></div>' +
      '<div class="modal-body"><div class="test-out bad">' + esc(text) + '</div></div>' +
      '<div class="modal-foot">' +
        (opts.settings ? '<button class="btn btn-primary" id="errSettings">الإعدادات</button>' : '') +
        (opts.retry ? '<button class="btn" id="errRetry">جرب تاني</button>' : '') +
        '<span class="spacer"></span><button class="btn" id="errClose">تمام</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#errClose', root).addEventListener('click', closeModal);
      var a = $('#errSettings', root);
      if (a) a.addEventListener('click', function () { closeModal(); openSettings(); });
      var b = $('#errRetry', root);
      if (b) b.addEventListener('click', function () { closeModal(); opts.retry(); });
    });
  }

  function previewExpenses(pid, file) {
    var p = byId(pid);
    if (!p) return;
    openModal('<div class="modal-head"><h2>بقرا الملف</h2><p>' + esc(file.name) + '</p></div>' +
      '<div class="modal-body"><div class="loading"><span class="spinner"></span> بقرا الملف على جهازك…</div></div>');
    Expenses.readFile(file).then(function (res) {
      var ex = res.extract;
      var cats = ex.categories.slice(0, 5).map(function (c) {
        return '<div class="sh-row"><span class="sh-label">' + esc(c.name) + '</span><span class="sh-val">' + fmtMoney(c.sum) + ' · ' + c.count + ' صف</span></div>';
      }).join('');
      var payload = JSON.stringify(ex);
      var keyOk = hasKey();
      var html =
        '<div class="modal-head"><h2>مراجعة المصاريف</h2><p>' + esc(p.name) + ' · ' + esc(file.name) + '</p></div>' +
        '<div class="modal-body">' +
          '<div class="field"><label>اللي قريته من الملف</label>' +
            '<div class="sh-row"><span class="sh-label">صفوف</span><span class="sh-val">' + ex.file.rows_used + ' من ' + ex.file.rows_in_file + (ex.file.rows_skipped ? ' · اتجاهل ' + ex.file.rows_skipped : '') + '</span></div>' +
            '<div class="sh-row"><span class="sh-label">الإجمالي</span><span class="sh-val">' + fmtMoney(ex.totals.sum) + ' ' + esc(ex.file.currency || '') + '</span></div>' +
            '<div class="sh-row"><span class="sh-label">الفترة</span><span class="sh-val">' + esc(ex.file.from || '—') + ' → ' + esc(ex.file.to || '—') + '</span></div>' +
            cats +
          '</div>' +
          '<div class="callout"><span class="co-icon" aria-hidden="true">✓</span><span>الملف بيتقري على جهازك. اللي بيتبعت لـ Groq هو الملخص الرقمي ده بس (' + payload.length + ' حرف)، مش الملف.</span></div>' +
          '<details class="fold"><summary>شوف الملخص اللي هيتبعت بالظبط</summary><pre class="payload">' + esc(JSON.stringify(ex, null, 1)) + '</pre></details>' +
          (keyOk
            ? '<div class="cost-line"><span aria-hidden="true">●</span><span><strong>' + esc(Groq.cfg().model) + '</strong> · مفتاحك من المتصفح لـ api.groq.com</span></div>'
            : '<div class="warn-banner"><span aria-hidden="true">⚠</span><span>مفيش مفتاح Groq. ضيفه من الإعدادات الأول.</span></div>') +
        '</div>' +
        '<div class="modal-foot">' +
          (keyOk ? '<button class="btn btn-primary" id="pvRun">شغّل المراجعة</button>'
                 : '<button class="btn btn-primary" id="pvKey">ضيف المفتاح</button>') +
          '<button class="btn" id="pvCancel">إلغاء</button><span class="spacer"></span>' +
        '</div>';
      openModal(html, function (root) {
        $('#pvCancel', root).addEventListener('click', closeModal);
        var b = $('#pvRun', root);
        if (b) b.addEventListener('click', function () { runExpenses(pid, ex, file.name); });
        var k = $('#pvKey', root);
        if (k) k.addEventListener('click', function () { closeModal(); openSettings(); });
      });
    }).catch(function (err) {
      openError('مش قادر أقرا الملف', (err && err.text) || 'خطأ غير معروف');
    });
  }

  function runExpenses(pid, ex, fileName) {
    var p = byId(pid);
    var cfg = Groq.cfg();
    if (!cfg.key) {
      openError('مفيش مفتاح Groq', 'ضيف المفتاح من الإعدادات وبعدين جرب تاني.', { settings: true });
      return;
    }
    runAbort = new AbortController();
    openModal('<div class="modal-head"><h2>بيراجع…</h2><p>' + esc(fileName) + '</p></div>' +
      '<div class="modal-body"><div class="loading"><span class="spinner"></span> بيبعت الملخص لـ Groq وبيستنى الرد…</div>' +
      '<p class="hintline">الملف نفسه مش بيتبعت. اللي بيتبعت هو الملخص الرقمي بس.</p></div>' +
      '<div class="modal-foot"><button class="btn" id="runCancel">إلغاء</button></div>', function (root) {
        $('#runCancel', root).addEventListener('click', function () { if (runAbort) runAbort.abort(); });
      });
    Groq.chat({ key: cfg.key, model: cfg.model, messages: Expenses.messages(ex), json: true, signal: runAbort.signal, maxTokens: 1600 })
      .then(function (res) {
        var checked = Expenses.checkResult(Expenses.parseResult(res.text), ex);
        var run = { at: Date.now(), file: { name: fileName, rows: ex.totals.count }, model: res.model, extract: ex, result: checked };
        state.runs = state.runs || {};
        state.runs[pid] = run;
        addEvent('«' + (p.agent ? p.agent.name : 'وكيل') + '» راجع ' + fileName + ' — ' + checked.findings.length + ' ملاحظة');
        save(); renderAll(); openResult(pid);
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') { closeModal(); toast('تم إلغاء المراجعة — مفيش أي حاجة اتخزنت'); return; }
        openError('المراجعة ما اشتغلتش', (err && err.text) || 'خطأ غير معروف', {
          settings: !!(err && (err.code === 'auth' || err.code === 'model')),
          retry: function () { runExpenses(pid, ex, fileName); }
        });
      });
  }

  function openResult(pid) {
    var p = byId(pid);
    var run = state.runs && state.runs[pid];
    if (!p || !run) return;
    var r = run.result;
    var findings = (r.findings || []).map(function (f) {
      var sev = f.severity === 'high' ? 'high' : (f.severity === 'low' ? 'low' : 'med');
      var badList = f.unverified || [];
      var nums = (f.numbers || []).filter(function (n) { return badList.indexOf(n) === -1; }).map(function (n) { return '<span class="num">' + fmtMoney(n) + '</span>'; }).join('');
      var bad = badList.map(function (n) { return '<span class="num num-bad">⚠ ' + fmtMoney(n) + '</span>'; }).join('');
      return '<div class="finding sev-' + sev + '">' +
        '<div class="f-head"><span class="f-dot"></span><strong>' + esc(f.title) + '</strong></div>' +
        '<p>' + esc(f.detail) + '</p>' +
        ((nums || bad) ? '<div class="nums">' + nums + bad + '</div>' : '') +
        (f.flagged ? '<div class="f-flag">الرقم المتعلّم ⚠ مش موجود في الملخص — بنعرضه كملاحظة مش كحقيقة.</div>' : '') +
      '</div>';
    }).join('');
    var recs = (r.recommendations || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    var html =
      '<div class="modal-head"><h2>نتيجة المراجعة</h2>' +
        '<p>' + esc(p.name) + ' · ' + esc(run.file.name) + ' · ' + esc(hhmm(run.at)) + '</p></div>' +
      '<div class="modal-body">' +
        (r.summary ? '<p class="summary">' + esc(r.summary) + '</p>' : '') +
        (r.flagged ? '<div class="warn-banner"><span aria-hidden="true">⚠</span><span>' + r.flagged + ' بند فيهم أرقام مش موجودة في الملخص — متعلّمة تحت ومش بنعرضها كحقيقة.</span></div>' : '') +
        (findings || '<p class="hintline">مفيش ملاحظات.</p>') +
        (recs ? '<div class="field"><label>توصيات</label><ul class="recs">' + recs + '</ul></div>' : '') +
        '<details class="fold"><summary>الأرقام اللي اتبعتت لـ Groq</summary><pre class="payload">' + esc(JSON.stringify(run.extract, null, 1)) + '</pre></details>' +
        '<div class="result-head">محفوظة على الجهاز · ' + esc(hhmm(run.at)) + ' · ' + esc(run.model || '') + '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="rsAgain">ارفع ملف تاني</button>' +
        '<button class="btn" id="rsClose">إغلاق</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#rsClose', root).addEventListener('click', closeModal);
      $('#rsAgain', root).addEventListener('click', function () { closeModal(); pickExpensesFile(pid); });
    });
  }

  /* ---------------- wiring ---------------- */
  function wire() {
    $('#btnAddAgent').addEventListener('click', function () { openApproval(null); });
    $('#btnSettings').addEventListener('click', openSettings);

    var search = $('#search');
    search.addEventListener('input', function () {
      ui.search = search.value;
      renderSidebar(); renderCards(); syncScene();
    });

    document.querySelectorAll('.mode').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-mode');
        if (m === state.mode) return;
        state.mode = m;
        save(); renderHeader(); renderSidebar(); renderCards();
        if (m === 'run') {
          toast(hasKey() ? 'وضع التنفيذ الفعلي شغال — افتح غرفة وكيل المصاريف وارفع ملف'
                         : 'وضع التنفيذ الفعلي — محتاج مفتاح Groq من الإعدادات');
        }
      });
    });
    var rbs = $('#runBarSettings');
    if (rbs) rbs.addEventListener('click', openSettings);
    var fi = $('#fileInput');
    if (fi) fi.addEventListener('change', onFilePicked);

    $('#projList').addEventListener('click', function (ev) {
      var editBtn = ev.target.closest('[data-edit]');
      if (editBtn) { ev.stopPropagation(); openEdit(editBtn.getAttribute('data-edit')); return; }
      var upBtn = ev.target.closest('[data-upload]');
      if (upBtn) { ev.stopPropagation(); pickExpensesFile(upBtn.getAttribute('data-upload')); return; }
      var resBtn = ev.target.closest('[data-result]');
      if (resBtn) { ev.stopPropagation(); openResult(resBtn.getAttribute('data-result')); return; }
      var item = ev.target.closest('.proj');
      if (item) select(item.getAttribute('data-id'));
    });
    $('#projList').addEventListener('change', function (ev) {
      var sel = ev.target.closest('[data-status]');
      if (!sel) return;
      var p = byId(sel.getAttribute('data-status'));
      if (!p) return;
      p.status = sel.value;
      addEvent('حالة «' + p.name + '» بقت: ' + STATUS[p.status].label);
      save(); renderSidebar(); renderCards(); syncScene(); renderEvents();
    });

    $('#pendingSlot').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-pending]');
      if (!b) return;
      if (b.getAttribute('data-pending') === 'reject') {
        addEvent('تم رفض طلب وكيل «' + state.pending.agentName + '»');
        state.pending = null;
        save(); renderAll(); toast('تم الرفض — مفيش أي حاجة اتعملت');
        return;
      }
      var pf = state.pending;
      openApproval({ projectName: pf.projectName, agentName: pf.agentName, role: pf.role, kind: pf.kind, tracks: pf.tracks, touch: pf.touch });
    });

    var hint = $('#hint');
    if (isPhone() && hint) hint.textContent = 'اضغط على أي غرفة لعرضها · اسحب للدوران';
    setTimeout(function () { if (hint) hint.classList.add('is-gone'); }, 9000);
    var mq = window.matchMedia('(max-width: 760px)');
    var onChange = function () { renderAll(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  /* ---------------- boot ---------------- */
  function boot() {
    wire();
    if (window.OfficeScene) {
      OfficeScene.mount($('#scene'), $('#viewport'), {
        onPick: function (hit) {
          if (!hit) { ui.selected = null; renderSidebar(); renderCards(); OfficeScene.setSelected(null); return; }
          if (hit.empty) { openApproval(null); return; }
          if (isPhone()) {
            ui.selected = hit.id;
            renderSidebar();
            openRoomSheet(hit.id);
            return;
          }
          select(hit.id);
        }
      });
    } else {
      $('#glFallback').hidden = false;
    }
    renderAll();
    window.__office = { state: state, ui: ui, save: save, render: renderAll, seed: seed };
    window.__office.state = state;
    setInterval(function () { renderEvents(); }, 60000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
