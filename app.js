/* Mohamed Saied Businesses — app shell: state, UI, modals, persistence */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var CHAT_ICON = '<svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><path d="M20.5 11.6a7.7 7.7 0 0 1-7.7 7.7H9l-4.2 3v-4.4a7.7 7.7 0 0 1 8-11.7 7.7 7.7 0 0 1 7.7 5.4z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
  var STORE_KEY = 'msb-office-v1';
  var STATUS = {
    active: { label: 'شغال', hex: '#38d6b6', css: 'active' },
    waiting: { label: 'مستني', hex: '#f2b544', css: 'waiting' },
    done: { label: 'خلص', hex: '#43d97f', css: 'done' },
    paused: { label: 'متوقف', hex: '#8a97ae', css: 'paused' }
  };
  /* المهمة بقت بأربع حالات + موعد + مخرج. الحقل done فضل موجود كمرآة لحالة «مكتملة»
     عشان البيانات القديمة وأي كود قديم يفضلوا شغالين. */
  var TASK_ST = {
    new: { label: 'جديدة', css: 'new' },
    doing: { label: 'قيد التنفيذ', css: 'doing' },
    review: { label: 'بانتظار المراجعة', css: 'review' },
    done: { label: 'مكتملة', css: 'done' }
  };
  var TASK_ORDER = ['new', 'doing', 'review', 'done'];
  var MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  function taskStatus(t) { return TASK_ST[t && t.status] ? t.status : ((t && t.done) ? 'done' : 'new'); }
  function isTaskDone(t) { return taskStatus(t) === 'done'; }
  function isoDay(d) {
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  function isTaskLate(t) {
    if (!t || !t.due || isTaskDone(t)) return false;
    return String(t.due) < isoDay(new Date());
  }
  function fmtDue(due) {
    var s = String(due || '').split('-');
    if (s.length !== 3) return String(due || '');
    var d = parseInt(s[2], 10), m = parseInt(s[1], 10);
    if (!d || !m || !MONTHS_AR[m - 1]) return String(due);
    return d + ' ' + MONTHS_AR[m - 1] + (String(new Date().getFullYear()) === s[0] ? '' : ' ' + s[0]);
  }
  function taskStateOptions(sel) {
    var k = TASK_ST[sel] ? sel : 'new';
    return TASK_ORDER.map(function (x) {
      return '<option value="' + x + '"' + (x === k ? ' selected' : '') + '>' + TASK_ST[x].label + '</option>';
    }).join('');
  }
  function depOptions(a, p, id) {
    return '<select id="' + id + '" aria-label="مستنية نتيجة مين">' +
      '<option value="">مش مستنية حد</option>' +
      agentsOf(p).filter(function (x) { return x.id !== a.id; }).map(function (x) {
        return '<option value="' + esc(x.id) + '">مستنية نتيجة ' + esc(x.name) + '</option>';
      }).join('') +
    '</select>';
  }
  var ACCENTS = ['#38d6b6', '#8f7df8', '#f2b544', '#59a8f5', '#ef8fb4', '#43d97f'];
  var LOOK_KEYS = ['man', 'young', 'woman', 'youngWoman'];
  var LOOK_LABEL = { man: 'راجل', young: 'شاب', woman: 'سيدة', youngWoman: 'شابة' };
  var AGENT_COLORS = [0x4ad6c0, 0x5aa9ff, 0xf2b544, 0xd97cf0, 0x8ce08a, 0xff9a6b, 0x9fb0c9];
  var AGENT_HEX = ['#4ad6c0', '#5aa9ff', '#f2b544', '#d97cf0', '#8ce08a', '#ff9a6b', '#c9d4e4'];
  var BUILD = 'v0.1.1 · 2026-12-23';
  var memOnly = false, rtTimer = null;
  var linkDraft = [];
  /* agent kinds: the picker label, the one-line hint under it, and the instruction
     line that reaches the model. A kind never changes what an agent may read —
     that stays with the links. */
  var KINDS = {
    view: {
      label: 'عرض ومتابعة وشات (مجاني)',
      hint: 'بيشوف حالة المكتب ويتكلم في الشات بس — من غير قراءة ملفات ولا أنظمة.',
      prompt: 'نوعك: عرض ومتابعة وشات — ردك من بريفك وبيانات المكتب اللي فوق بس، من غير قراءة ملفات ولا أنظمة خارجية.'
    },
    files: {
      label: 'تحليل ملفات',
      hint: 'بيقرا ملفات CSV/XLSX المسموح له بيها، يلخص الأرقام، ويطلع أهم الملاحظات والأرقام الشاذة.',
      prompt: 'نوعك: تحليل ملفات — ركّز على الأرقام: الإجماليات والفروق، وسمّي أهم 3 ملاحظات أو أرقام شاذة في نقاط قصيرة. لو مفيش ملف في الطلب، قول إنك محتاج ملف CSV/XLSX.'
    },
    alerts: {
      label: 'تنبيهات',
      hint: 'بيراقب اللي مسموح له بيه وبيبلغ باختصار عن اللي محتاج انتباه بس.',
      prompt: 'نوعك: تنبيهات — ممنوع التقارير الطويلة. اكتب تنبيه واحد قصير (سطرين بالكتير) يبدأ بـ «تنبيه:» عن اللي محتاج انتباه فعلًا. لو مفيش حاجة تستاهل، اكتب «مفيش جديد محتاج انتباه».'
    },
    assistant: {
      label: 'مساعد محادثة',
      hint: 'بيجاوب على أسئلتك من بيانات المكتب، ردود قصيرة ومباشرة.',
      prompt: 'نوعك: مساعد محادثة — جاوب على السؤال مباشرة من بيانات المكتب في أقصر رد مفيد، سطرين بالكتير، من غير مقدمات ولا تفاصيل زيادة.'
    },
    expenses: {
      label: 'مراجعة مصاريف (تنفيذ فعلي · Groq)',
      hint: 'بيقرا ملف مصاريف CSV/XLSX، يبعت ملخص رقمي لـ Groq، ويرجع بند بالبند.',
      prompt: 'نوعك: مراجعة مصاريف — راجع الأرقام بند بند، وعلّم أي بند مش متأكد منه بدل ما تخمّنه.'
    }
  };
  var KIND_PICK = ['view', 'files', 'alerts', 'assistant'];
  var sceneMounted = false;
  function isPhone() { return window.matchMedia('(max-width: 760px)').matches; }

  /* ---------------- seed ---------------- */
  function mkAgent(id, name, role, spec, tracks, touch, status, parentId, kind, tasks) {
    return {
      id: id, name: name, role: role, specialism: spec, tracks: tracks, touch: touch || [],
      status: status || 'active', parentId: parentId || null, kind: kind || 'view',
      tasks: tasks || [], results: []
    };
  }
  function seed() {
    var now = Date.now();
    return {
      v: 2,
      officeName: 'Mohamed Saied Businesses',
      projects: [
        { id: 'p1', name: 'منصة جامعة', status: 'active', agents: [
          mkAgent('a1', 'وكيل التحصيلات', 'مدير المشروع', 'التحصيلات والمدفوعات',
            'حالة تحصيل الرسوم لكل دفعة، المتأخرات، وتقارير الوصول',
            ['تقارير التحصيل', 'كشف المدفوعات', 'حالة الطلاب'], 'active', null, 'view',
            [{ id: 't1', text: 'متابعة دفعة يونيو المتأخرة', done: false }, { id: 't2', text: 'تقرير وصول الأسبوع', done: true }]),
          mkAgent('a1s1', 'وكيل المدفوعات', 'متخصص', 'تسوية المدفوعات',
            'تسوية دفعات الطلاب ومطابقة الإيصالات مع كشف البنك',
            ['كشف المدفوعات', 'الإيصالات'], 'active', 'a1', 'view',
            [{ id: 't3', text: 'مطابقة إيصالات 14 دفعة', done: false }]),
          mkAgent('a1s2', 'وكيل التقارير', 'متخصص', 'تقارير الوصول',
            'تجهيز تقرير وصول أسبوعي للمشرفين',
            ['تقارير التحصيل'], 'waiting', 'a1', 'view',
            [{ id: 't4', text: 'تجهيز تقرير الجمعة', done: false }])
        ] },
        { id: 'p2', name: 'Cost Control ERP', status: 'active', agents: [
          mkAgent('a2', 'وكيل المخزن والتكاليف', 'مدير المشروع', 'المخزن والتكاليف',
            'حركة المخزن، فروق التكاليف، والأصناف اللي قربت تخلص',
            ['حركة المخزن', 'فروق التكاليف', 'تنبيهات الأصناف'], 'active')
        ] },
        { id: 'p3', name: 'كورس Python', status: 'waiting', agents: [
          mkAgent('a3', 'وكيل المذاكرة', 'مدير المشروع', 'خطة المذاكرة',
            'خطة الدروس، الواجبات المتأخرة، ومواعيد المراجعة',
            ['خطة الدروس', 'الواجبات', 'ملاحظات المراجعة'], 'waiting')
        ] },
        { id: 'p4', name: 'البريفنج اليومي', status: 'done', agents: [
          mkAgent('a4', 'وكيل البريفنج', 'مدير المشروع', 'البريفنج اليومي',
            'ملخص اليوم: المهام، المواعيد، والناقص',
            ['ملخص اليوم', 'المواعيد', 'المهام المفتوحة'], 'done')
        ] }
      ],
      pending: {
        projectName: 'مصاريف الفندق',
        agentName: 'وكيل مراجعة المصاريف',
        role: 'مدير المشروع',
        specialism: 'مراجعة مصاريف',
        kind: 'expenses',
        parentName: null,
        tracks: 'مصاريف الفندق، الفواتير المرفقة، وفروق الحساب',
        touch: ['فواتير الفندق', 'كشف المصاريف', 'فروق الحساب']
      },
      chats: {},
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
    p.v = 2;
    p.keyEnc = (p.keyEnc && p.keyEnc.ct && p.keyEnc.salt && p.keyEnc.iv) ? p.keyEnc : null;
    p.officeName = p.officeName || 'Mohamed Saied Businesses';
    p.projects = (p.projects || []).map(function (x, i) {
      var raw = Array.isArray(x.agents) ? x.agents : (x.agent ? [x.agent] : []);
      var agents = raw.map(function (a, j) {
        a = a || {};
        return {
          id: a.id || ('a' + (i + 1) + 'x' + j + Math.random().toString(36).slice(2, 5)),
          name: a.name || 'وكيل',
          role: a.role || (j === 0 ? 'مدير المشروع' : 'متخصص'),
          specialism: a.specialism || a.role || '',
          tracks: a.tracks || '',
          touch: Array.isArray(a.touch) ? a.touch : [],
          kind: a.kind === 'expenses' ? 'expenses' : (KINDS[a.kind] ? a.kind : 'view'),
          status: STATUS[a.status] ? a.status : (STATUS[x.status] ? x.status : 'active'),
          parentId: a.parentId || null,
          sup: !!a.sup,
          look: LOOK_KEYS.indexOf(a.look) !== -1 ? a.look : LOOK_KEYS[(i + j) % LOOK_KEYS.length],
          linkIds: Array.isArray(a.linkIds) ? a.linkIds.map(String).slice(0, 30) : null,
          color: /^#[0-9a-f]{6}$/i.test(String(a.color || '')) ? String(a.color).toLowerCase() : null,
          tasks: Array.isArray(a.tasks) ? a.tasks.map(function (t, k) {
            var stk = TASK_ST[t.status] ? t.status : (t.done ? 'done' : 'new');
            return {
              id: t.id || ('t' + k + Math.random().toString(36).slice(2, 5)),
              text: String(t.text || ''),
              status: stk,
              done: stk === 'done',
              due: /^\d{4}-\d{2}-\d{2}$/.test(String(t.due || '')) ? String(t.due) : '',
              out: String(t.out || '').slice(0, 140),
              dep: t.dep || null
            };
          }) : [],
          results: Array.isArray(a.results) ? a.results.slice(0, 20) : []
        };
      });
      if (agents.length && !agents.some(function (a) { return !a.parentId; })) agents[0].parentId = null;
      var ids = agents.map(function (a) { return a.id; });
      agents.forEach(function (a) { if (a.parentId && ids.indexOf(a.parentId) === -1) a.parentId = null; });
      return {
        id: x.id || ('p' + (i + 1) + '-' + Math.random().toString(36).slice(2, 6)),
        color: /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? String(x.color).toLowerCase() : null,
        name: x.name || 'مشروع',
        status: STATUS[x.status] ? x.status : 'active',
        live: (x.live === 'odoo' || x.live === 'n8n' || x.live === 'cost') ? x.live : null,
        agents: agents
      };
    });
    p.events = Array.isArray(p.events) ? p.events.slice(0, 40) : [];
    p.pending = p.pending || null;
    p.mode = p.mode === 'run' ? 'run' : 'view';

    // results used to be keyed by project id; move them onto the agent that owns them
    var oldRuns = (p.runs && typeof p.runs === 'object') ? p.runs : {};
    var agentIds = {};
    p.projects.forEach(function (pr) { pr.agents.forEach(function (a) { agentIds[a.id] = true; }); });
    var runs = {};
    Object.keys(oldRuns).forEach(function (k) {
      if (agentIds[k]) { runs[k] = oldRuns[k]; return; }
      var pr = null;
      for (var i = 0; i < p.projects.length; i++) if (p.projects[i].id === k) pr = p.projects[i];
      if (!pr) return;
      var owner = pr.agents.filter(function (a) { return a.kind === 'expenses'; })[0] || pr.agents[0];
      if (owner) runs[owner.id] = oldRuns[k];
    });
    p.runs = runs;

    var chats = (p.chats && typeof p.chats === 'object') ? p.chats : {};
    Object.keys(chats).forEach(function (k) {
      if (!agentIds[k] || !Array.isArray(chats[k])) { delete chats[k]; return; }
      chats[k] = chats[k].slice(-60).map(function (m) {
        return { role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text || '').slice(0, 4000), at: m.at || Date.now() };
      });
    });
    p.chats = chats;
    p.savedAt = typeof p.savedAt === 'number' ? p.savedAt : 0;
    p.projects.forEach(ensureManagers);
    return p;
  }
  /* Only structure + task data ever leaves for the cloud: no key, no results,
     no extracts, no filenames, no chat. */
  function syncPayload() {
    return {
      v: 2,
      officeName: state.officeName,
      savedAt: state.savedAt || Date.now(),
      pending: state.pending || null,
      keyEnc: state.keyEnc || null,
      events: (state.events || []).slice(0, 40).map(function (e) { return { ts: e.ts, text: e.text }; }),
      projects: state.projects.map(function (p) {
        return {
          id: p.id, name: p.name, status: p.status, color: p.color || null, live: p.live || null,
          agents: agentsOf(p).map(function (a) {
            return {
              id: a.id, name: a.name, role: a.role, specialism: a.specialism, status: a.status,
              parentId: a.parentId, sup: !!a.sup, kind: a.kind, tracks: a.tracks, touch: a.touch, look: lookOf(a),
              linkIds: Array.isArray(a.linkIds) ? a.linkIds.map(String).slice(0, 30) : null,
              color: a.color || null,
              tasks: (a.tasks || []).map(function (t) {
                return { id: t.id, text: t.text, status: taskStatus(t), done: isTaskDone(t), due: t.due || '', out: t.out || '' };
              })
            };
          })
        };
      })
    };
  }

  function save() {
    state.savedAt = Date.now();
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { memOnly = true; }
    if (window.Sync) { try { Sync.push(syncPayload()); } catch (e) {} }
    if (window.Sync && Sync.rt && Sync.hasSecret()) {
      if (rtTimer) clearTimeout(rtTimer);
      rtTimer = setTimeout(function () {
        rtTimer = null;
        try { Sync.rt.send({ from: Sync.rt.id, savedAt: state.savedAt, data: syncPayload() }); } catch (e) {}
      }, 220);
    }
  }

  function rtLabel() {
    if (!window.Sync || !Sync.rt) return 'مش متاح';
    if (!Sync.hasSecret()) return 'محتاج رمز المزامنة';
    var st = Sync.rt.state();
    if (st === 'live') return 'متصل لحظي';
    if (st === 'connecting') return 'بيوصل…';
    if (st === 'stale') return 'غير متصل — بيحاول يرجع';
    return 'غير متصل';
  }

  function syncLabel() {
    var st = window.Sync ? Sync.status() : 'off';
    if (!window.Sync || !Sync.hasSecret()) return 'مش مفعّل';
    if (st === 'ok') return 'متزامن';
    if (st === 'saving') return 'بيزامن…';
    return 'غير متزامن';
  }
  function renderSync() {
    var chip = $('#syncChip');
    if (!chip) return;
    if (!window.Sync || !Sync.hasSecret()) { chip.hidden = true; return; }
    var st = Sync.status();
    chip.hidden = st === 'ok';
    chip.textContent = st === 'saving' ? 'بيزامن…' : 'غير متزامن';
    chip.classList.toggle('is-bad', st !== 'saving');
    var lab = $('#stSyncState');
    if (lab) lab.textContent = syncLabel() + (Sync.lastOk() ? ' · آخر مزامنة ' + hhmm(Sync.lastOk()) : '');
    var rt = $('#stRt');
    if (rt) rt.textContent = rtLabel();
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
  function projAccent(p, i) { return (p && /^#[0-9a-f]{6}$/i.test(String(p.color || ''))) ? p.color : accentFor(i); }
  function lookOf(a) { return (a && LOOK_KEYS.indexOf(a.look) !== -1) ? a.look : 'man'; }
  function lookThumb(k, accent) {
    if (!window.OfficeScene || !OfficeScene.portraitDataURL) return '';
    var src = OfficeScene.portraitDataURL(k, accent || 0x38d6b6);
    return src ? '<img class="look-thumb" alt="" src="' + src + '"/>' : '';
  }
  function avatarMode() { return !!(window.OfficeScene && window.OfficeScene.figureMode && window.OfficeScene.figureMode() === 'avatar'); }
  /* look picker: one dropdown with the same thumbnail next to it */
  function lookSelect(sel, accent, selId) {
    var k = LOOK_KEYS.indexOf(sel) !== -1 ? sel : 'man';
    return '<div class="look-row">' +
      '<span class="look-prev" id="' + selId + 'Prev">' + lookThumb(k, accent) + '</span>' +
      '<select id="' + selId + '" aria-label="الشكل">' + LOOK_KEYS.map(function (x) {
        return '<option value="' + x + '"' + (x === k ? ' selected' : '') + '>' + LOOK_LABEL[x] + '</option>';
      }).join('') + '</select></div>';
  }
  function roomNo(i) { return 'غرفة ' + (i + 1); }
  function byId(id) {
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === id) return state.projects[i];
    return null;
  }
  function indexOfId(id) {
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === id) return i;
    return -1;
  }
  function agentsOf(p) { return (p && p.agents) || []; }
  /* every project has exactly one supervision manager (sup). Everyone else
     reports to him and keeps their own specialism. */
  function ensureManagers(p) {
    var list = agentsOf(p);
    if (!list.length) return null;
    var sup = list.filter(function (a) { return a.sup; })[0];
    if (!sup) {
      var id = 'mgr-' + p.id;
      if (list.some(function (a) { return a.id === id; })) id = id + '-' + Math.random().toString(36).slice(2, 5);
      sup = mkAgent(id, 'مدير ' + p.name, 'متابعة الوكلاء',
        'متابعة الوكلاء والمهام والتصعيد للمالك',
        'بيتابع الوكلاء اللي تحت إدارته: حالتهم، مهامهم المفتوحة، آخر نشاط، واللي محتاج تصعيد للمالك',
        ['متابعة', 'تصعيد'], 'active', null, 'view', []);
      sup.sup = true;
      list.unshift(sup);
    }
    sup.parentId = null;
    list.forEach(function (a) {
      if (a === sup) return;
      a.parentId = sup.id;
      if (/مدير المشروع/.test(a.role || '')) a.role = a.specialism || 'متخصص';
    });
    return sup;
  }

  function managerOf(p) {
    var l = agentsOf(p), i;
    for (i = 0; i < l.length; i++) if (l[i].sup) return l[i];
    for (i = 0; i < l.length; i++) if (!l[i].parentId) return l[i];
    return l[0] || null;
  }
  function agentById(p, id) {
    var l = agentsOf(p), i;
    for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function findAgent(id) {
    for (var i = 0; i < state.projects.length; i++) {
      var a = agentById(state.projects[i], id);
      if (a) return { p: state.projects[i], a: a };
    }
    return null;
  }
  function depthOf(p, a) {
    var d = 0, cur = a, guard = 0;
    while (cur && cur.parentId && guard++ < 12) { cur = agentById(p, cur.parentId); if (cur) d++; }
    return d;
  }
  function treeOf(p) {
    var list = agentsOf(p), out = [], seen = {};
    var roots = list.filter(function (a) { return !a.parentId; });
    if (!roots.length && list.length) roots = [list[0]];
    function walk(a, depth) {
      if (seen[a.id]) return;
      seen[a.id] = true;
      out.push({ a: a, depth: depth });
      list.filter(function (c) { return c.parentId === a.id; }).forEach(function (c) { walk(c, depth + 1); });
    }
    roots.forEach(function (r) { walk(r, 0); });
    list.forEach(function (a) { if (!seen[a.id]) { seen[a.id] = true; out.push({ a: a, depth: 0 }); } });
    return out;
  }
  function parentNameOf(p, a) {
    var par = a && a.parentId ? agentById(p, a.parentId) : null;
    return par ? par.name : null;
  }
  function agentRun(a) { return (state.runs && state.runs[a.id]) || null; }
  function projectRun(p) {
    var best = null;
    agentsOf(p).forEach(function (a) {
      var r = agentRun(a);
      if (r && (!best || r.at > best.at)) best = { a: a, at: r.at };
    });
    return best;
  }
  function isExpenses(a) { return !!(a && (a.kind === 'expenses' || a.kind === 'files')); }

  function kindOf(a) { var k = a && a.kind; return KINDS[k] ? k : 'view'; }
  function kindOptions(sel) {
    var k = KINDS[sel] ? sel : 'view';
    var list = KIND_PICK.slice();
    if (list.indexOf(k) === -1) list.push(k);   // keep a legacy kind selectable for that agent
    return list.map(function (x) {
      return '<option value="' + x + '"' + (x === k ? ' selected' : '') + '>' + esc(KINDS[x].label) + '</option>';
    }).join('');
  }
  function activityOf(a) {
    var open = (a && a.tasks ? a.tasks : []).filter(function (t) { return !isTaskDone(t); });
    return open.length ? 'working' : 'idle';
  }
  function syncActivity() {
    if (!window.OfficeScene || !OfficeScene.setActivity) return;
    state.projects.forEach(function (p) {
      agentsOf(p).forEach(function (a) { OfficeScene.setActivity(a.id, activityOf(a)); });
    });
  }
  function statusOf(p) { return STATUS[p.status] ? p.status : 'active'; }
  function chatOf(a) {
    state.chats = state.chats || {};
    if (!Array.isArray(state.chats[a.id])) state.chats[a.id] = [];
    return state.chats[a.id];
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

  /* Groq 429: the client retries by itself; tell the user what is happening instead of
     leaving a frozen "بيكتب…" on screen. Throttled so a burst of calls makes one toast. */
  var lastLimitToast = 0;
  if (window.Groq && Groq.setRetryNotice) {
    Groq.setRetryNotice(function (n) {
      if (!n) return;
      if (n.kind === 'model') { toast('حد Groq اتزنق — بحاول بموديل أصغر'); return; }
      if (Date.now() - lastLimitToast < 6000) return;
      lastLimitToast = Date.now();
      var secs = Math.max(1, Math.round((n.waitMs || 0) / 1000));
      toast('حد Groq مزدحم — بحاول تاني بعد ' + secs + ' ثانية');
    });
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
    var hay = p.name + ' ' + agentsOf(p).map(function (a) {
      return a.name + ' ' + (a.role || '') + ' ' + (a.specialism || '');
    }).join(' ');
    return hay.toLowerCase().indexOf(q) !== -1;
  }

  function agentActions(a) {
    if (!isExpenses(a)) return '';
    var run = agentRun(a);
    var out = '';
    if (state.mode === 'run') out += '<button class="btn btn-mini btn-primary" data-upload="' + esc(a.id) + '">ارفع ملف المصاريف</button>';
    if (run) out += '<button class="btn btn-mini" data-result="' + esc(a.id) + '">النتيجة · ' + esc(hhmm(run.at)) + '</button>';
    return out ? '<div class="proj-acts">' + out + '</div>' : '';
  }

  function renderSidebar() {
    var list = $('#projList');
    var q = ui.search.trim();
    var html = '';
    state.projects.forEach(function (p, i) {
      var st = STATUS[statusOf(p)];
      var hit = matches(p);
      var cls = 'proj' + (ui.selected === p.id ? ' is-selected' : '') + (q && !hit ? ' is-dim' : '');
      var tree = treeOf(p);
      var opts = Object.keys(STATUS).map(function (k) {
        return '<option value="' + k + '"' + (k === statusOf(p) ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
      }).join('');
      var rows = tree.map(function (row) {
        var a = row.a, ast = STATUS[a.status] || STATUS.active;
        var run = agentRun(a);
        var askName = (ui.asking && ui.asking[a.id]) || '';
        return '<div class="arow-wrap d' + row.depth + '">' +
          '<div class="arow' + (ui.selectedAgent === a.id ? ' is-sel' : '') + (askName ? ' is-asking' : '') + '" data-agent="' + esc(a.id) + '" role="button" tabindex="0">' +
            '<span class="dot ' + ast.css + '"></span>' +
            (avatarMode() ? lookThumb(lookOf(a), projAccent(p, i)) : '') +
            '<span class="arow-name">' + esc(a.name) + '</span>' +
            (a.sup ? '<span class="arow-mgr" title="مدير المشروع">مدير</span>' : '') +
            (a.sup ? '<button class="arow-brief" data-brief="' + esc(a.id) + '" title="بريف المتابعة" aria-label="بريف متابعة ' + esc(a.name) + '">◈</button>' : '') +
            '<span class="arow-role">' + esc(askName ? ('بيسأل ' + askName) : (a.specialism || a.role || '')) + '</span>' +
            (run ? '<span class="arow-run" title="فيه نتيجة محفوظة">✓</span>' : '') +
            '<button class="arow-chat" data-chat="' + esc(a.id) + '" title="شات الوكيل" aria-label="شات ' + esc(a.name) + '">' + CHAT_ICON + '</button>' +
          '</div>' + agentActions(a) +
        '</div>';
      }).join('');
      html += '<div class="' + cls + '" data-id="' + esc(p.id) + '" role="button" tabindex="0">' +
        '<div class="proj-top">' +
          '<span class="dot ' + st.css + '"></span>' +
          '<h3>' + esc(p.name) + '</h3>' +
          '<button class="proj-edit" data-edit="' + esc(p.id) + '" title="تعديل" aria-label="تعديل ' + esc(p.name) + '">✎</button>' +
        '</div>' +
        '<div class="proj-meta">' +
          '<select class="status-select st-' + st.css + '" data-status="' + esc(p.id) + '" aria-label="حالة ' + esc(p.name) + '">' + opts + '</select>' +
          '<span class="proj-room">' + roomNo(i) + '</span>' +
          '<span class="proj-agents">' + agentsOf(p).length + ' وكيل</span>' +
        '</div>' +
        (window.Live ? Live.cardLine(p) : '') +
        (rows ? '<div class="agent-rows">' + rows + '</div>'
              : '<div class="proj-agent">بدون وكيل — اضغط + وكيل جديد</div>') +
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
      var st = STATUS[statusOf(p)];
      var mgr = managerOf(p);
      var n = agentsOf(p).length;
      var el = document.createElement('div');
      el.className = 'card' + (ui.selected === p.id ? ' is-selected' : '') + (ui.search.trim() && !matches(p) ? ' is-dim' : '');
      el.dataset.id = p.id;
      el.style.setProperty('--acc', p.color || accentFor(i));
      el.innerHTML =
        '<div class="card-title"><span class="dot ' + st.css + '"></span><span>' + esc(p.name) + '</span>' +
        (projectRun(p) ? '<span class="card-run" title="فيه نتيجة محفوظة">✓</span>' : '') +
        (mgr ? '<button class="card-chat" data-chat="' + esc(mgr.id) + '" title="شات الوكيل" aria-label="شات">' + CHAT_ICON + '</button>' : '') +
        '</div>' +
        '<div class="card-meta"><span class="card-agent">' +
          esc(mgr ? (n > 1 ? mgr.name + ' +' + (n - 1) : mgr.name) : 'بدون وكيل') + '</span>' +
        (mgr ? '<span class="card-mgr" title="مدير المشروع">مدير</span>' : '') +
        '<span class="card-st" style="color:' + st.hex + '">' + st.label + '</span></div>' +
        (window.Live ? Live.cardLine(p) : '');
      el.addEventListener('click', function (ev) {
        var c = ev.target.closest('[data-chat]');
        if (c) { ev.stopPropagation(); openChat(c.getAttribute('data-chat')); return; }
        select(p.id);
      });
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
    if (window.Live && Live.render) Live.render();
  }

  function figureStyle() {
    try { var v = localStorage.getItem('msb-figure-v1'); return (v === 'figures' || v === 'real') ? v : 'real'; } catch (e) { return 'real'; }
  }
  function applyFigureStyle(v) {
    try { localStorage.setItem('msb-figure-v1', v); } catch (e) {}
    if (window.OfficeScene && OfficeScene.setFigureMode) { OfficeScene.setFigureMode(v); syncScene(); }
    return v;
  }
  function syncScene() {
    if (!window.OfficeScene || !sceneMounted) return;
    var rooms = state.projects.map(function (p, i) {
      var mgr = managerOf(p);
      var ac = projAccent(p, i);
      var acNum = typeof ac === 'string' ? parseInt(ac.replace('#', ''), 16) : ac;
      return {
        id: p.id, status: statusOf(p), accent: acNum, empty: false,
        agents: agentsOf(p).map(function (a, k) {
          return { id: a.id, status: a.status, manager: a === mgr, look: lookOf(a), color: a.color ? parseInt(a.color.slice(1), 16) : null, fallbackColor: AGENT_COLORS[k % AGENT_COLORS.length] };
        })
      };
    });
    rooms.push({ id: 'empty-0', empty: true }, { id: 'empty-1', empty: true });
    rooms.push({ id: '__owner', owner: true }, { id: '__hall', hall: true });
    OfficeScene.setRooms(rooms);
    syncActivity();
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
    setTimeout(paintAsking, 0);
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

  /* «مسموح يلمس» is display only: it lists the links this agent actually reads,
     using the same rule as agentAllowsLink. Nothing here changes permissions. */
  function touchNames(a) {
    return links().filter(function (l) { return agentAllowsLink(a, l); }).map(function (l) {
      return String(l.name || 'بدون اسم');
    });
  }
  function touchChips(a, hint) {
    var names = touchNames(a);
    if (!names.length) return '<p class="hintline">مفيش وصلات — ضيفها من الإعدادات ← الوصلات</p>';
    return '<div class="chips">' + names.map(function (n) {
      return '<span class="chip">' + esc(n) + '</span>';
    }).join('') + '</div>' +
      '<span class="hintline">' + esc(hint || 'ده عرض للوصلات اللي الوكيل بيقرا منها فعلًا — التفعيل من «الوصلات المسموح له بيها» فوق.') + '</span>';
  }


  function parentOptions(p, selected) {
    var out = '<option value=""' + (!selected ? ' selected' : '') + '>مدير المشروع — فوق الكل (مفيش وكيل فوقه)</option>';
    if (!p) return out;
    treeOf(p).forEach(function (row) {
      var a = row.a;
      out += '<option value="' + esc(a.id) + '"' + (selected === a.id ? ' selected' : '') + '>' +
        new Array(row.depth + 1).join('\u00a0\u00a0\u00a0') + 'تحت: ' + esc(a.name) +
        (a.specialism ? ' · ' + esc(a.specialism) : '') + '</option>';
    });
    return out;
  }

  function openApproval(prefill) {
    var pf = prefill || {};
    var hasProjects = state.projects.length > 0;
    var selId = '';
    if (pf.projectName) {
      var m0 = state.projects.filter(function (p) { return p.name === pf.projectName; })[0];
      if (m0) selId = m0.id;
    }
    if (!selId && ui.selected && byId(ui.selected)) selId = ui.selected;
    if (!selId && hasProjects) selId = state.projects[0].id;
    var matched = selId ? byId(selId) : null;
    var missingName = (pf.projectName && !state.projects.some(function (p) { return p.name === pf.projectName; })) ? pf.projectName : '';
    var options = state.projects.map(function (p, i) {
      return '<option value="' + esc(p.id) + '"' + (p.id === selId ? ' selected' : '') + '>' +
        roomNo(i) + ' — ' + esc(p.name) + ' (' + agentsOf(p).length + ' وكيل)</option>';
    }).join('');

    var html =
      '<div class="modal-head">' +
        '<h2>وكيل جديد</h2>' +
        '<p>مفيش أي وكيل أو ربط بيتعمل قبل موافقتك.</p>' +
      '</div>' +
      '<div class="modal-body">' +
        (hasProjects
          ? '<div class="field">' +
              '<label for="apProject">المشروع</label>' +
              '<select id="apProject">' + options + '</select>' +
              '<span class="hintline">الوكيل بيتضاف جوه غرفة موجودة. عايز غرفة جديدة؟ اعملها من «+ مشروع جديد» في الشريط.</span></div>'
          : '<div class="callout"><span class="co-icon" aria-hidden="true">!</span><span>مفيش غرف لسه. اعمل غرفة الأول من «+ مشروع جديد» في الشريط الجانبي، وبعدها ضيف الوكلاء من جواها.</span></div>') +
        (missingName ? '<p class="hintline">«' + esc(missingName) + '» مش موجود — اعمله من «+ مشروع جديد» الأول.</p>' : '') +
        '<div class="field" id="apParentWrap">' +
          '<label for="apParent">مكانه في الشجرة</label>' +
          '<select id="apParent">' + parentOptions(matched, pf.parentId || '') + '</select>' +
          '<span class="hintline">مدير المشروع بيشرف على المتخصصين. المتخصص بيتحط تحت وكيل موجود.</span>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field"><label for="apAgent">اسم الوكيل</label>' +
            '<input id="apAgent" type="text" value="' + esc(pf.agentName || '') + '" placeholder="وكيل مراجعة المصاريف"/></div>' +
          '<div class="field"><label for="apSpec">التخصص</label>' +
            '<input id="apSpec" type="text" value="' + esc(pf.specialism || '') + '" placeholder="تسوية المدفوعات"/></div>' +
        '</div>' +
        '<div class="field"><label>الدور في المشروع</label>' +
          '<input id="apRole" type="text" value="' + esc(pf.role || '') + '" placeholder="مدير المشروع أو متخصص"/>' +
        '</div>' +
        '<div class="field"><label>الشكل</label>' + lookSelect(pf.look || 'man', accentFor(0), 'apLook') + '</div>' +
        '<div class="field"><label for="apKind">نوع الوكيل</label>' +
          '<select id="apKind">' + kindOptions(pf.kind) + '</select>' +
          '<span class="hintline" id="apKindHint">' + esc(KINDS[pf.kind && KINDS[pf.kind] ? pf.kind : 'view'].hint) + '</span></div>' +
        '<div class="field"><label for="apTracks">بيغطي إيه بالظبط</label>' +
          '<textarea id="apTracks" placeholder="المهام والحاجات اللي الوكيل مسؤول عنها">' + esc(pf.tracks || '') + '</textarea></div>' +
        '<div class="field"><label>مسموح يلمس (قراءة فقط)</label>' + touchChips(null, 'الوصلات اللي الوكيل ده هياخد بياناتها — الإيميلات مفعّلة افتراضيًا، وأي وصلة تانية تتفعّل له من شيت الوكيل بعد الإنشاء. في النسخة المجانية ده عرض وشات بس — مفيش تعديل على أي نظام.') + '</div>' +
        '<div class="callout" id="apSummary"></div>' +
        '<div class="cost-line"><span aria-hidden="true">●</span><span><strong>مجاني</strong> · بيشتغل على جهاز المكتب · الشات والتنفيذ بمفتاحك لو حبيت</span></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="apApprove">موافقة وإنشاء الوكيل</button>' +
        '<button class="btn" id="apCancel">إلغاء</button>' +
        '<span class="spacer"></span>' +
      '</div>';

    openModal(html, function (root) {
      var sel = $('#apProject', root);
      var pWrap = $('#apParentWrap', root);
      var parentSel = $('#apParent', root);
      var summary = $('#apSummary', root);

      function currentProject() { return sel ? byId(sel.value) : null; }
      function refresh() {
        var cur = currentProject();
        if (pWrap) pWrap.style.display = cur ? '' : 'none';
        if (parentSel) parentSel.innerHTML = parentOptions(cur, parentSel.value);
        var name = $('#apAgent', root).value.trim() || 'الوكيل الجديد';
        var spec = $('#apSpec', root).value.trim();
        var tracks = $('#apTracks', root).value.trim() || 'لسه مش محدد';
        var parId = parentSel ? parentSel.value : '';
        var par = parId && cur ? agentById(cur, parId) : null;
        var where = !cur ? 'لسه محتاج غرفة' : (par ? 'تحت «' + par.name + '»' : 'تحت مدير المشروع');
        summary.innerHTML = '<span class="co-icon" aria-hidden="true">✓</span><span><strong>' + esc(name) + '</strong>' +
          (spec ? ' · ' + esc(spec) : '') + '<br>هيغطي: ' + esc(tracks) +
          '<br>هيلمس: ' + esc((function () { var n = touchNames(null); return n.length ? n.join('، ') : 'مفيش وصلات لسه'; })()) +
          '<br>مكانه: ' + esc(where) + '</span>';
      }
      if (sel) sel.addEventListener('change', refresh);
      var kindBox = $('#apKind', root), kindHint = $('#apKindHint', root);
      if (kindBox && kindHint) kindBox.addEventListener('change', function () {
        var k = KINDS[kindBox.value] ? kindBox.value : 'view';
        kindHint.textContent = KINDS[k].hint;
      });
      var apLook = $('#apLook', root), apLookPrev = $('#apLookPrev', root);
      if (apLook && apLookPrev) apLook.addEventListener('change', function () {
        var cur2 = currentProject();
        apLookPrev.innerHTML = lookThumb(LOOK_KEYS.indexOf(apLook.value) !== -1 ? apLook.value : 'man', projAccent(cur2, cur2 ? indexOfId(cur2.id) : 0));
      });
      if (parentSel) parentSel.addEventListener('change', refresh);
      ['#apAgent', '#apSpec', '#apTracks'].forEach(function (q) {
        $(q, root).addEventListener('input', refresh);
      });
      refresh();
      $('#apCancel', root).addEventListener('click', closeModal);
      $('#apApprove', root).addEventListener('click', function () { approveFrom(root); });
    });
  }

  function openNewProject() {
    var html =
      '<div class="modal-head"><h2>مشروع جديد</h2><p>غرفة جديدة + «مدير المشروع» بيتعمل تلقائي.</p></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="npName">اسم المشروع</label>' +
          '<input id="npName" type="text" placeholder="مثال: مصاريف الفندق"/></div>' +
        '<span class="hintline">بعد ما الغرفة تتعمل، ضيف الوكلاء من جواها بـ «+ وكيل في الغرفة».</span>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="npCreate">إنشاء الغرفة</button>' +
        '<button class="btn" id="npCancel">إلغاء</button><span class="spacer"></span>' +
      '</div>';
    openModal(html, function (root) {
      var inp = $('#npName', root);
      inp.focus();
      $('#npCancel', root).addEventListener('click', closeModal);
      function create() {
        var name = inp.value.trim();
        if (!name) { toast('اكتب اسم المشروع الأول'); inp.focus(); return; }
        var id = 'p' + Date.now().toString(36);
        var mgr = mkAgent('mgr-' + id, 'مدير ' + name, 'متابعة الوكلاء',
          'متابعة الوكلاء والمهام والتصعيد للمالك',
          'بيتابع الوكلاء اللي تحت إدارته: حالتهم، مهامهم المفتوحة، آخر نشاط، واللي محتاج تصعيد للمالك',
          ['متابعة', 'تصعيد'], 'active', null, 'view', []);
        mgr.sup = true;
        var proj = { id: id, name: name, status: 'waiting', agents: [mgr] };
        state.projects.push(proj);
        ensureManagers(proj);
        addEvent('اتعمل مشروع «' + name + '» ومعاه مدير مشروع');
        ui.selected = id;
        save();
        closeModal();
        renderAll();
        toast('اتعملت الغرفة ومعاها «مدير ' + name + '»');
        openRoomSheet(id);
      }
      $('#npCreate', root).addEventListener('click', create);
      inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') create(); });
    });
  }

  function approveFrom(root) {
    var target = $('#apProject', root) ? byId($('#apProject', root).value) : null;
    var agentName = $('#apAgent', root).value.trim();
    var spec = $('#apSpec', root).value.trim();
    var role = $('#apRole', root).value.trim();
    var tracks = $('#apTracks', root).value.trim();
    var kindSel = $('#apKind', root) ? $('#apKind', root).value : 'view';
    var kind = KINDS[kindSel] ? kindSel : 'view';
    var lookPick = $('#apLook', root) ? $('#apLook', root).value : 'man';
    if (LOOK_KEYS.indexOf(lookPick) === -1) lookPick = 'man';
    var parentId = $('#apParent', root) && $('#apParent', root).value ? $('#apParent', root).value : null;

    if (!target) { toast('اعمل غرفة الأول من «+ مشروع جديد»'); return; }
    if (!agentName) { toast('اكتب اسم الوكيل'); $('#apAgent', root).focus(); return; }

    var touch = ['تقارير المشروع', 'ملفات المكتب', 'حالة المهام'];
    var agent = {
      id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      name: agentName, role: role || 'متخصص',
      specialism: spec || role || 'وكيل',
      tracks: tracks || '—', touch: touch, kind: kind, look: lookPick,
      status: 'active', parentId: parentId, tasks: [], results: []
    };

    target.agents = agentsOf(target).concat([agent]);
    if (state.pending && state.pending.projectName === target.name) state.pending = null;
    var par = agent.parentId ? agentById(target, agent.parentId) : null;
    addEvent('تمت الموافقة على «' + agentName + '» في ' + roomNo(indexOfId(target.id)) + (par ? ' تحت ' + par.name : ' كمدير'));
    ui.selected = target.id;
    ui.selectedAgent = agent.id;
    save();
    closeModal();
    renderAll();
    toast('تم إنشاء الوكيل بعد موافقتك');
    if (window.OfficeScene && ui.selected) setTimeout(function () { OfficeScene.focusRoom(ui.selected); }, 120);
  }

  function treeNode(p, row) {
    var a = row.a, ast = STATUS[a.status] || STATUS.active;
    var run = agentRun(a);
    var kids = agentsOf(p).filter(function (c) { return c.parentId === a.id; }).length;
    return '<div class="tnode d' + row.depth + (ui.selectedAgent === a.id ? ' is-sel' : '') + '" data-agent="' + esc(a.id) + '" role="button" tabindex="0">' +
      '<span class="tn-line">' + (row.depth ? '↳' : '◆') + '</span>' +
      '<span class="dot ' + ast.css + '"></span>' +
      '<span class="tn-main"><span class="tn-name">' + esc(a.name) + '</span>' +
        '<span class="tn-role">' + esc(a.specialism || a.role || '') + (kids ? ' · ' + kids + ' تحته' : '') + '</span></span>' +
      '<span class="tn-st" style="color:' + ast.hex + '">' + ast.label + '</span>' +
      (run ? '<span class="tn-badge">✓</span>' : '') +
      '<button class="tn-chat" data-chat="' + esc(a.id) + '" aria-label="شات ' + esc(a.name) + '" title="شات">' + CHAT_ICON + '</button>' +
    '</div>';
  }

  function openRoomSheet(id) {
    var p = byId(id);
    if (!p) return;
    var idx = indexOfId(id);
    var st = STATUS[statusOf(p)];
    var opts = Object.keys(STATUS).map(function (k) {
      return '<option value="' + k + '"' + (k === statusOf(p) ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
    }).join('');
    var tree = treeOf(p).map(function (row) { return treeNode(p, row); }).join('');
    var html =
      '<div class="sheet-head">' +
        '<div class="sh-title"><span class="dot ' + st.css + '"></span>' + esc(p.name) + '</div>' +
        '<button class="btn btn-icon" id="sheetX" aria-label="إغلاق">✕</button>' +
      '</div>' +
      '<div class="sheet-body">' +
        '<div class="field"><label>فريق الغرفة (' + agentsOf(p).length + ')</label>' +
          '<div class="sh-tree">' + (tree || '<p class="hintline">مفيش وكلاء في الغرفة دي.</p>') + '</div>' +
        '</div>' +
        '<div class="sh-row"><span class="sh-label">حالة المشروع</span>' +
          '<select class="status-select st-' + st.css + '" id="sheetStatus">' + opts + '</select></div>' +
        '<div class="sh-row"><span class="sh-label">الغرفة</span><span class="sh-val">' + roomNo(idx) + '</span></div>' +
        '<div class="field"><label>مصدر بيانات الغرفة</label>' +
          '<select id="shLive">' +
            '<option value=""' + (!p.live ? ' selected' : '') + '>مفيش — بيانات محلية بس</option>' +
            '<option value="odoo"' + (p.live === 'odoo' ? ' selected' : '') + '>أودو</option>' +
            '<option value="n8n"' + (p.live === 'n8n' ? ' selected' : '') + '>n8n</option>' +
            '<option value="cost"' + (p.live === 'cost' ? ' selected' : '') + '>Cost Control</option>' +
          '</select>' +
          '<span class="hintline">بيقرا من وصلة الوصلات بس (قراءة فقط). من غير وصلة بيظهر رقم تجريبي مكتوب عليه «تجريبي».</span></div>' +
        '<div class="field"><label>لون المشروع</label>' +
          '<div class="chips color-chips" id="shColor">' +
            '<button class="btn btn-mini color-chip' + (p.color ? '' : ' is-on') + '" type="button" data-color="">افتراضي</button>' +
            AGENT_HEX.map(function (c) {
              return '<button class="btn btn-mini color-chip' + (p.color === c ? ' is-on' : '') + '" type="button" data-color="' + c + '" style="background:' + c + '"></button>';
            }).join('') +
          '</div>' +
          '<span class="hintline">بيتطبق على لون الغرفة والوكلاء اللي ملهاش لون خاص.</span></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="sheetAdd">+ وكيل في الغرفة</button>' +
        '<button class="btn" id="sheetEdit">تعديل المشروع</button>' +
        '<button class="btn" id="sheetClose">إغلاق</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#sheetX', root).addEventListener('click', closeModal);
      $('#sheetClose', root).addEventListener('click', closeModal);
      $('#sheetEdit', root).addEventListener('click', function () { closeModal(); openEdit(id); });
      var shc = $('#shColor', root);
      if (shc) shc.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-color]') : null;
        if (!b) return;
        var c = b.getAttribute('data-color') || '';
        p.color = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
        save();
        Array.prototype.forEach.call(shc.querySelectorAll('[data-color]'), function (x) { x.classList.toggle('is-on', x === b); });
        renderAll(); syncScene();
        toast(p.color ? 'لون المشروع اتغير' : 'رجع لون المشروع الافتراضي');
      });
      var shLive = $('#shLive', root);
      if (shLive) shLive.addEventListener('change', function () {
        p.live = (shLive.value === 'odoo' || shLive.value === 'n8n' || shLive.value === 'cost') ? shLive.value : null;
        save(); renderAll();
        if (window.Live && Live.render) Live.render();
        toast(p.live ? 'الغرفة بقت بتقرا من ' + ({ odoo: 'أودو', n8n: 'n8n', cost: 'Cost Control' })[p.live] : 'الغرفة رجعت لبياناتها المحلية');
      });
      $('#sheetAdd', root).addEventListener('click', function () {
        var mgr = managerOf(p);
        closeModal();
        openApproval({ projectName: p.name, parentId: mgr ? mgr.id : null });
      });
      root.addEventListener('click', function (ev) {
        var chat = ev.target.closest('[data-chat]');
        if (chat) { ev.stopPropagation(); closeModal(); openChat(chat.getAttribute('data-chat')); return; }
        var node = ev.target.closest('[data-agent]');
        if (node) { closeModal(); openAgentSheet(node.getAttribute('data-agent')); }
      });
      $('#sheetStatus', root).addEventListener('change', function (ev) {
        var v = ev.target.value;
        if (!STATUS[v] || v === p.status) return;
        p.status = v;
        addEvent('حالة «' + p.name + '» بقت: ' + STATUS[v].label);
        save(); renderAll(); closeModal(); toast('تم تحديث الحالة');
      });
    }, true);
  }

  function openAgentSheet(id) {
    var found = findAgent(id);
    if (!found) return;
    var p = found.p, a = found.a;
    var ast = STATUS[a.status] || STATUS.active;
    var par = a.parentId ? agentById(p, a.parentId) : null;
    var kids = agentsOf(p).filter(function (c) { return c.parentId === a.id; });
    var run = agentRun(a);
    var opts = Object.keys(STATUS).map(function (k) {
      return '<option value="' + k + '"' + (k === a.status ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
    }).join('');
    var tasks = a.tasks.length ? a.tasks.map(function (t) {
      var stk = taskStatus(t), late = isTaskLate(t);
      var depName = t.dep ? ((agentById(p, t.dep) || {}).name || 'وكيل') : '';
      return '<div class="task' + (stk === 'done' ? ' is-done' : '') + (late ? ' is-late' : '') + '">' +
        '<button class="task-check" data-toggle="' + esc(t.id) + '" aria-label="تم">' + (stk === 'done' ? '✓' : '') + '</button>' +
        '<div class="task-main">' +
          '<div class="task-top">' +
            '<span class="task-text">' + esc(t.text) + '</span>' +
            '<select class="tstate tstate-' + TASK_ST[stk].css + '" data-tstate="' + esc(t.id) + '" aria-label="حالة المهمة">' + taskStateOptions(stk) + '</select>' +
          '</div>' +
          '<div class="task-meta">' +
            (late ? '<span class="tdue is-late">فات الموعد · ' + esc(fmtDue(t.due)) + '</span>' :
              (t.due ? '<span class="tdue">الموعد ' + esc(fmtDue(t.due)) + '</span>' : '')) +
            (depName ? '<span class="task-dep">مستنية ' + esc(depName) + '</span>' : '') +
          '</div>' +
          (t.out ? '<div class="task-out"><b>المخرج:</b> ' + esc(t.out) + '</div>' : '') +
        '</div>' +
        (stk !== 'done' && a.id !== (managerOf(p) || {}).id ? '<button class="task-follow" data-follow="' + esc(t.id) + '">متابعة</button>' : '') +
        '<button class="task-del" data-del="' + esc(t.id) + '" aria-label="حذف">✕</button>' +
      '</div>';
    }).join('') : '<p class="hintline">مفيش مهام مسجّلة للوكيل ده.</p>';
    var results = (a.results || []).length ? a.results.slice(0, 5).map(function (r) {
      return '<div class="res-row"><span>' + esc(r.title) + '</span><span class="res-meta">' + esc(hhmm(r.at)) + (r.note ? ' · ' + esc(r.note) : '') + '</span></div>';
    }).join('') : '<p class="hintline">مفيش نتايج محفوظة.</p>';
    var html =
      '<div class="modal-head"><h2>' + esc(a.name) + '</h2>' +
        '<p>' + esc(p.name) + ' · ' + esc(a.specialism || a.role || '') + '</p></div>' +
      '<div class="modal-body">' +
        '<div class="sh-row"><span class="sh-label">الدور</span><span class="sh-val">' + esc(a.role || '—') + '</span></div>' +
        '<div class="sh-row"><span class="sh-label">النوع</span><span class="sh-val">' + esc(KINDS[kindOf(a)].label) + '</span></div>' +
        '<div class="sh-row"><span class="sh-label">تحت</span><span class="sh-val">' + esc(par ? par.name : 'مدير المشروع — فوق الكل') + '</span></div>' +
        (kids.length ? '<div class="sh-row"><span class="sh-label">تحته</span><span class="sh-val">' + esc(kids.map(function (k) { return k.name; }).join('، ')) + '</span></div>' : '') +
        '<div class="sh-row"><span class="sh-label">الحالة</span>' +
          '<select class="status-select st-' + ast.css + '" id="agStatus">' + opts + '</select></div>' +
        '<div class="field"><label>الشكل</label>' + lookSelect(lookOf(a), projAccent(p, indexOfId(p.id)), 'agLook') + '</div>' +
        '<div class="field"><label>الوصلات المسموح له بيها</label>' +
          (function () {
            var ls = links();
            if (!ls.length) return '<p class="hintline">مفيش وصلات مسجلة — ضيفها من الإعدادات ← الوصلات.</p>';
            return '<div class="link-perms">' + ls.map(function (l) {
              var on = agentAllowsLink(a, l);
              return '<label class="link-perm"><input type="checkbox" data-perm="' + esc(l.id) + '"' + (on ? ' checked' : '') + '/>' +
                '<span>' + esc(l.name || 'بدون اسم') + '</span>' +
                (isEmailLink(l) ? '<span class="perm-tag">إيميلات</span>' : '') + '</label>';
            }).join('') + '</div>';
          })() +
          '<span class="hintline">الوكيل بياخد بيانات الوصلة اللي عليها علامة بس. الإيميلات مفعّلة افتراضيًا، وأي وصلة تانية لازم تفعّلها له بنفسك.</span></div>' +
        '<div class="field"><label>لون الوكيل</label>' +
          '<div class="chips color-chips" id="agColor">' +
            '<button class="btn btn-mini color-chip' + (a.color ? '' : ' is-on') + '" type="button" data-color="">افتراضي</button>' +
            AGENT_HEX.map(function (c) {
              return '<button class="btn btn-mini color-chip' + (a.color === c ? ' is-on' : '') + '" type="button" data-color="' + c + '" style="background:' + c + '"></button>';
            }).join('') +
          '</div>' +
          '<span class="hintline">«افتراضي» = لون المشروع. اختيار لون بيدي الوكيل لون ثابت مهما كان المشروع.</span></div>' +
        '<p class="ask-line" id="agAskLine" hidden></p>' +
        (a.tracks ? '<p class="sh-note">' + esc(a.tracks) + '</p>' : '') +
        '<div class="field"><label>مسموح يلمس</label>' + touchChips(a) + '</div>' +
        '<div class="field"><label>مهامه</label>' +
          '<div class="tasks" id="agTasks">' + tasks + '</div>' +
          '<div class="task-add" id="agTaskQuick"><input id="agTaskNew" type="text" placeholder="مهمة جديدة للوكيل"/>' +
            depOptions(a, p, 'agTaskDep') +
            '<button class="task-addtoggle" id="agTaskMore" type="button">+ موعد ومخرج</button>' +
            '<button class="btn btn-mini" id="agTaskAdd" type="button">إضافة</button></div>' +
          '<div class="task-form" id="agTaskForm" hidden>' +
            '<div><label for="agTaskTitle">عنوان المهمة</label>' +
              '<input id="agTaskTitle" type="text" placeholder="مهمة جديدة للوكيل"/></div>' +
            '<div class="tf-row">' +
              '<div><label for="agTaskDue">الموعد</label><input id="agTaskDue" type="date"/>' +
                '<span class="hintline" id="agTaskDueEcho"></span></div>' +
              '<div><label for="agTaskSt">الحالة الابتدائية</label><select id="agTaskSt">' + taskStateOptions('new') + '</select></div>' +
            '</div>' +
            '<div><label for="agTaskOut">المخرج المطلوب</label>' +
              '<input id="agTaskOut" type="text" placeholder="إيه اللي المفروض يتسلّم؟"/></div>' +
            '<div><label for="agTaskDep2">مستنية نتيجة مين</label>' + depOptions(a, p, 'agTaskDep2') + '</div>' +
            '<div class="tf-actions">' +
              '<button class="btn btn-mini btn-primary" id="agTaskAdd2" type="button">أضف المهمة</button>' +
              '<button class="btn btn-mini" id="agTaskCancel" type="button">إلغاء</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="field"><label>نتايجه</label>' + results +
          (run ? '<button class="btn btn-mini" id="agResult">افتح آخر نتيجة · ' + esc(hhmm(run.at)) + '</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="agChat">افتح الشات</button>' +
        '<button class="btn" id="agClose">إغلاق</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn btn-danger" id="agDel">حذف الوكيل</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#agClose', root).addEventListener('click', closeModal);
      $('#agChat', root).addEventListener('click', function () { closeModal(); openChat(id); });
      var rr = $('#agResult', root);
      if (rr) rr.addEventListener('click', function () { closeModal(); openResult(id); });
      $('#agStatus', root).addEventListener('change', function (ev) {
        var v = ev.target.value;
        if (!STATUS[v]) return;
        a.status = v;
        addEvent('حالة «' + a.name + '» بقت: ' + STATUS[v].label);
        save(); renderAll(); closeModal(); toast('تم تحديث الحالة');
      });
      var lookSel = $('#agLook', root);
      if (lookSel) lookSel.addEventListener('change', function () {
        var k = LOOK_KEYS.indexOf(lookSel.value) !== -1 ? lookSel.value : 'man';
        a.look = k;
        save();
        var prev = $('#agLookPrev', root);
        if (prev) prev.innerHTML = lookThumb(k, projAccent(p, indexOfId(p.id)));
        renderSidebar(); syncScene();
        toast('شكل «' + a.name + '» بقى: ' + LOOK_LABEL[k]);
      });
      var permWrap = root.querySelector('.link-perms');
      if (permWrap) permWrap.addEventListener('change', function (ev) {
        var cb = ev.target;
        if (!cb || !cb.getAttribute || !cb.getAttribute('data-perm')) return;
        var picked = Array.prototype.map.call(permWrap.querySelectorAll('input[data-perm]'), function (x) {
          return x.checked ? x.getAttribute('data-perm') : null;
        }).filter(Boolean);
        a.linkIds = picked;
        save();
        toast('اتحدثت وصلات «' + a.name + '»: ' + (picked.length || 'مفيش'));
      });
      var colorWrap = $('#agColor', root);
      if (colorWrap) colorWrap.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-color]') : null;
        if (!b) return;
        var c = b.getAttribute('data-color') || '';
        a.color = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
        save();
        Array.prototype.forEach.call(colorWrap.querySelectorAll('[data-color]'), function (x) { x.classList.toggle('is-on', x === b); });
        syncScene();
        toast(a.color ? ('لون «' + a.name + '» اتغير') : ('«' + a.name + '» رجع للون المشروع'));
      });
      function addTask(text, due, status, out, dep) {
        var stk = TASK_ST[status] ? status : 'new';
        a.tasks.push({
          id: 't' + Date.now().toString(36), text: text, status: stk, done: stk === 'done',
          due: /^\d{4}-\d{2}-\d{2}$/.test(String(due || '')) ? String(due) : '',
          out: String(out || '').trim().slice(0, 140), dep: dep || null
        });
        var mgr = managerOf(p);
        if (window.OfficeScene && OfficeScene.handoff) {
          if (dep) {
            OfficeScene.handoff(a.id, dep, { wait: 2400 });
            var dp = agentById(p, dep);
            addEvent('«' + a.name + '» راح لـ«' + (dp ? dp.name : 'وكيل') + '» يستنى نتيجته');
          } else if (mgr && mgr.id !== a.id) {
            OfficeScene.handoff(mgr.id, a.id, { wait: 1800 });
            addEvent('«' + mgr.name + '» راح لـ«' + a.name + '» يسلّمه مهمة جديدة');
          } else {
            addEvent('«' + a.name + '» بدأ يشتغل على مهمة جديدة');
          }
        }
        save(); closeModal(); renderAll(); openAgentSheet(id);
      }
      $('#agTaskAdd', root).addEventListener('click', function () {
        var v = $('#agTaskNew', root).value.trim();
        if (!v) return;
        var depSel = $('#agTaskDep', root);
        addTask(v, '', 'new', '', depSel ? (depSel.value || null) : null);
      });
      var taskMore = $('#agTaskMore', root);
      if (taskMore) taskMore.addEventListener('click', function () {
        var quick = $('#agTaskQuick', root), form = $('#agTaskForm', root);
        var tt = $('#agTaskTitle', root), qq = $('#agTaskNew', root);
        if (tt && qq) tt.value = qq.value;
        if (quick) quick.hidden = true;
        if (form) form.hidden = false;
        if (tt) tt.focus();
      });
      var dueIn = $('#agTaskDue', root), dueEcho = $('#agTaskDueEcho', root);
      if (dueIn && dueEcho) {
        var echoDue = function () { dueEcho.textContent = dueIn.value ? ('= ' + fmtDue(dueIn.value)) : ''; };
        dueIn.addEventListener('change', echoDue);
        dueIn.addEventListener('input', echoDue);
      }
      var taskCancel = $('#agTaskCancel', root);
      if (taskCancel) taskCancel.addEventListener('click', function () {
        var quick = $('#agTaskQuick', root), form = $('#agTaskForm', root);
        var tt = $('#agTaskTitle', root), qq = $('#agTaskNew', root);
        if (tt && qq) qq.value = tt.value;
        if (form) form.hidden = true;
        if (quick) quick.hidden = false;
      });
      var taskAdd2 = $('#agTaskAdd2', root);
      if (taskAdd2) taskAdd2.addEventListener('click', function () {
        var tt = $('#agTaskTitle', root);
        var v = tt ? tt.value.trim() : '';
        if (!v) { if (tt) tt.focus(); return; }
        var dueEl = $('#agTaskDue', root), stEl = $('#agTaskSt', root);
        var outEl = $('#agTaskOut', root), depEl = $('#agTaskDep2', root);
        addTask(v, dueEl ? dueEl.value : '', stEl ? stEl.value : 'new', outEl ? outEl.value : '', depEl ? (depEl.value || null) : null);
      });
      root.addEventListener('change', function (ev) {
        var sel = (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-tstate')) ? ev.target : null;
        if (!sel) return;
        var tid2 = sel.getAttribute('data-tstate');
        var stk2 = TASK_ST[sel.value] ? sel.value : 'new';
        a.tasks.forEach(function (x) { if (x.id === tid2) { x.status = stk2; x.done = stk2 === 'done'; } });
        if (window.OfficeScene && OfficeScene.setActivity) OfficeScene.setActivity(a.id, activityOf(a));
        save(); renderAll(); closeModal(); openAgentSheet(id);
      });
      root.addEventListener('click', function (ev) {
        var f = ev.target.closest('[data-follow]');
        if (f) {
          var fid = f.getAttribute('data-follow');
          var task = null;
          a.tasks.forEach(function (x) { if (x.id === fid) task = x; });
          var mgr2 = managerOf(p);
          if (mgr2 && mgr2.id !== a.id && window.OfficeScene && OfficeScene.handoff) {
            OfficeScene.handoff(mgr2.id, a.id, { wait: 2200 });
            addEvent('«' + mgr2.name + '» راح لـ«' + a.name + '» يتابع مهمة واقفة');
          }
          save(); closeModal(); renderAll(); openAgentSheet(id);
          return;
        }
        var t = ev.target.closest('[data-toggle]');
        if (t) {
          var tid = t.getAttribute('data-toggle');
          a.tasks.forEach(function (x) {
            if (x.id !== tid) return;
            var wasDone = isTaskDone(x);
            x.status = wasDone ? 'new' : 'done';
            x.done = !wasDone;
          });
          if (window.OfficeScene && OfficeScene.setActivity) OfficeScene.setActivity(a.id, activityOf(a));
          save(); closeModal(); renderAll(); openAgentSheet(id); return;
        }
        var d = ev.target.closest('[data-del]');
        if (d) {
          var did = d.getAttribute('data-del');
          a.tasks = a.tasks.filter(function (x) { return x.id !== did; });
          save(); closeModal(); renderAll(); openAgentSheet(id);
        }
      });
      $('#agDel', root).addEventListener('click', function () {
        var ids = [a.id];
        var changed = true;
        while (changed) {
          changed = false;
          agentsOf(p).forEach(function (x) {
            if (x.parentId && ids.indexOf(x.parentId) !== -1 && ids.indexOf(x.id) === -1) { ids.push(x.id); changed = true; }
          });
        }
        p.agents = agentsOf(p).filter(function (x) { return ids.indexOf(x.id) === -1; });
        ids.forEach(function (x) {
          if (state.runs) delete state.runs[x];
          if (state.chats) delete state.chats[x];
        });
        addEvent('تم حذف «' + a.name + '»' + (ids.length > 1 ? ' و' + (ids.length - 1) + ' وكيل تحته' : ''));
        ui.selectedAgent = null;
        save(); closeModal(); renderAll(); toast('تم حذف الوكيل');
      });
    });
  }

  function openEdit(id) {
    var p = byId(id);
    if (!p) return;
    var idx = indexOfId(id);
    var html =
      '<div class="modal-head"><h2>تعديل ' + esc(p.name) + '</h2><p>' + roomNo(idx) + ' · ' + agentsOf(p).length + ' وكيل في الغرفة</p></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="edName">اسم المشروع</label><input id="edName" type="text" value="' + esc(p.name) + '"/></div>' +
        '<div class="field"><label for="edStatus">حالة المشروع</label><select id="edStatus">' +
          Object.keys(STATUS).map(function (k) {
            return '<option value="' + k + '"' + (k === statusOf(p) ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label>لون المشروع</label>' +
          '<div class="chips color-chips" id="edColor">' +
            '<button class="btn btn-mini color-chip' + (p.color ? '' : ' is-on') + '" type="button" data-color="">افتراضي</button>' +
            AGENT_HEX.map(function (c) {
              return '<button class="btn btn-mini color-chip' + (p.color === c ? ' is-on' : '') + '" type="button" data-color="' + c + '" style="background:' + c + '"></button>';
            }).join('') +
          '</div>' +
          '<span class="hintline">بيتطبق على لون الغرفة والوكلاء اللي ملهاش لون خاص. بيتحفظ على طول.</span></div>' +
        '<div class="field"><label for="edLive">بيانات حية في الغرفة</label><select id="edLive">' +
          '<option value=""' + (!p.live ? ' selected' : '') + '>بدون</option>' +
          '<option value="odoo"' + (p.live === 'odoo' ? ' selected' : '') + '>أودو — مسودات الفواتير</option>' +
          '<option value="n8n"' + (p.live === 'n8n' ? ' selected' : '') + '>n8n — تشغيلات فاشلة</option>' +
          '</select><span class="hintline">الغرفة بتقرأ من وصلة بنفس الاسم في «الوصلات». قراءة بس — مفيش أي تعديل في أودو أو n8n.</span></div>' +
                '<p class="hintline">أسماء الوكلاء وتخصصاتهم ومهامهم بتتعدل من كارت الوكيل في الغرفة أو من الشريط الجانبي.</p>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="edSave">حفظ</button>' +
        '<button class="btn" id="edCancel">إلغاء</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn btn-danger" id="edDelete">حذف المشروع</button>' +
      '</div>';
    openModal(html, function (root) {
      $('#edCancel', root).addEventListener('click', closeModal);
      var edc = $('#edColor', root);
      if (edc) edc.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-color]') : null;
        if (!b) return;
        var c = b.getAttribute('data-color') || '';
        p.color = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
        save();
        Array.prototype.forEach.call(edc.querySelectorAll('[data-color]'), function (x) { x.classList.toggle('is-on', x === b); });
        renderAll(); syncScene();
        toast(p.color ? 'لون المشروع اتغير' : 'رجع لون المشروع الافتراضي');
      });
      $('#edSave', root).addEventListener('click', function () {
        var name = $('#edName', root).value.trim() || p.name;
        if (name !== p.name) addEvent('تم تغيير اسم مشروع «' + p.name + '» لـ «' + name + '»');
        p.name = name;
        var st = $('#edStatus', root).value;
        if (STATUS[st] && st !== p.status) { p.status = st; addEvent('حالة «' + p.name + '» بقت: ' + STATUS[st].label); }
        var lv = $('#edLive', root).value;
        p.live = (lv === 'odoo' || lv === 'n8n') ? lv : null;
        if (window.Live) Live.refresh();
        save(); closeModal(); renderAll(); toast('تم الحفظ');
      });
      $('#edDelete', root).addEventListener('click', function () {
        agentsOf(p).forEach(function (a) {
          if (state.runs) delete state.runs[a.id];
          if (state.chats) delete state.chats[a.id];
        });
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

  function showSceneFallback(reason) {
    var box = $('#glFallback');
    if (!box) return;
    var r = $('#glfReason');
    if (r) r.textContent = 'السبب: ' + (reason || 'مش معروف');
    box.hidden = false;
  }

  /* one small line under the scene: what the figures are doing, never an empty room */
  function showFigureNote(text) {
    var el = $('#figNote');
    if (!el) return;
    if (text) { el.textContent = text; el.hidden = false; }
    else { el.hidden = true; el.textContent = ''; }
  }

  function checkScene() {
    if (!window.OfficeScene || !OfficeScene.diagnostics) return;
    var d = OfficeScene.diagnostics();
    if (!d || !d.mounted) { showSceneFallback(d && d.mountError ? d.mountError : 'المشهد ما اتبناش'); return; }
    var w = d.canvasCss ? d.canvasCss[0] : 0, h = d.canvasCss ? d.canvasCss[1] : 0;
    var why = '';
    if (d.contextLost) why = 'الـ WebGL context اتفصل من المتصفح';
    else if (d.frames < 2) why = 'حلقة الرسم مش شغالة';
    else if (w < 40 || h < 40) why = 'مساحة الرسم صغيرة أوي (' + w + '×' + h + ')';
    else if (d.drawCalls === 0) why = 'الرسم شغال بس مفيش حاجة بتترسم';
    if (why) showSceneFallback(why);
  }

  function openDiag() {
    var d = (window.OfficeScene && OfficeScene.diagnostics) ? OfficeScene.diagnostics() : null;
    var rows = [];
    function row(k, v) { rows.push('<div class="sh-row"><span class="sh-label">' + esc(k) + '</span><span class="sh-val">' + esc(String(v)) + '</span></div>'); }
    if (!d) {
      rows.push('<div class="sh-row"><span class="sh-label">نسخة التطبيق</span><span class="sh-val">' + esc(BUILD) + '</span></div>');
      rows.push('<p class="hintline">مكتبة المشهد مش محمّلة خالص (OfficeScene = null) — يعني ملف scene.js أو three.js مش وصل للمتصفح.</p>');
    } else {
      row('نسخة التطبيق', BUILD);
      row('مفتاح Groq', (window.Groq && Groq.cfg().key ? 'موجود' : 'مش موجود') + (state.keyEnc ? ' · نسخة مشفرة في السحابة' : ' · مفيش نسخة سحابية'));
      row('المشهد اتبني', d.mounted ? 'أيوه' : 'لأ — ' + (d.mountError || '—'));
      row('WebGL 2', d.probe.webgl2 ? 'متاح' : 'مش متاح');
      row('WebGL 1', d.probe.webgl1 ? 'متاح' : 'مش متاح');
      row('نسخة WebGL', d.probe.version || '—');
      row('كارت الرسم', d.probe.renderer || '—');
      row('المُصنّع', d.probe.vendor || '—');
      row('أقصى حجم texture', d.probe.maxTex || '—');
      row('غلط WebGL', d.probe.error === '' ? 'مفيش' : String(d.probe.error));
      row('devicePixelRatio', d.dpr);
      row('حجم الكانفس (CSS)', d.canvasCss ? d.canvasCss.join(' × ') : '—');
      row('حجم الكانفس (buffer)', d.canvasBuf ? d.canvasBuf.join(' × ') : '—');
      row('حجم الـ viewport', d.viewport ? d.viewport.join(' × ') : '—');
      row('عدد الفريمات', d.frames + (d.msSinceFrame != null ? ' · آخر فريم قبل ' + d.msSinceFrame + 'ms' : ''));
      row('حلقة الرسم', d.raf ? 'شغالة' : 'واقفة');
      row('draw calls', d.drawCalls == null ? '—' : d.drawCalls);
      row('مثلثات', d.triangles == null ? '—' : d.triangles);
      row('context lost', d.contextLost ? 'أيوه' : 'لأ');
      row('ظلال', d.shadows ? 'شغالة' : 'مقفولة');
      row('غرف مرسومة', d.rooms);
      row('zoom الكاميرا', d.cameraZoom);
      row('reduce motion', d.reduceMotion ? 'أيوه' : 'لأ');
    }
    openModal('<div class="modal-head"><h2>تشخيص المشهد</h2><p>أرقام حقيقية من المتصفح ده دلوقتي</p></div>' +
      '<div class="modal-body">' + rows.join('') +
        '<span class="hintline">لو «كارت الرسم» مكتوب فيه SwiftShader أو Software يبقى مفيش تسريع رسومات (hardware acceleration) شغال في المتصفح — ده أشهر سبب لمشهد فاضي.</span>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-primary" id="diagClose">تمام</button>' +
        '<button class="btn" id="diagRetry">حمّل المشهد تاني</button></div>',
      function (root) {
        $('#diagClose', root).addEventListener('click', closeModal);
        $('#diagRetry', root).addEventListener('click', function () { location.reload(); });
      });
  }

  function keyCloudState() {
    var hasLocal = !!(window.Groq && Groq.cfg().key);
    var cloud = !!(state.keyEnc && window.KeyVault && KeyVault.has(state.keyEnc));
    var secret = !!(window.Sync && Sync.hasSecret());
    if (cloud) {
      return {
        cloud: true, secret: secret,
        text: hasLocal ? 'المفتاح محفوظ على الجهازين (مشفر)' : 'المفتاح مشفّر في السحابة — بيتفك على الجهاز ده برمز المزامنة'
      };
    }
    return { cloud: false, secret: secret, text: hasLocal ? 'المفتاح محفوظ على الجهاز ده فقط' : 'مفيش مفتاح محفوظ' };
  }

  function keyCloudHtml() {
    var st = keyCloudState();
    return '<div class="kcloud' + (st.cloud ? ' is-cloud' : '') + '"><span class="kcloud-dot"></span><span>' + esc(st.text) + '</span></div>' +
      (st.cloud ? '<button class="btn btn-mini" id="stKeyCloudClear" type="button">امسح نسخة السحابة</button>' : '') +
      '<span class="hintline">' + (st.secret
        ? 'النسخة المشفرة بتترفع مع بيانات المكتب. أي حد عنده رمز المزامنة يقدر يفكها ويستخدم المفتاح.'
        : 'ضيف رمز المزامنة تحت لو عايز المفتاح يوصلك على جهاز تاني (بيتخزن مشفر).') + '</span>';
  }

  function syncKeyToCloud(key) {
    if (!window.KeyVault) return Promise.resolve();
    var secret = (window.Sync && Sync.hasSecret() && Sync.getSecret) ? Sync.getSecret() : '';
    if (!key || !secret) {
      if (state.keyEnc) { state.keyEnc = null; save(); }
      return Promise.resolve();
    }
    return KeyVault.encrypt(key, secret).then(function (blob) {
      state.keyEnc = blob;
      save();
      if (window.Sync && Sync.hasSecret()) Sync.flush(syncPayload()).catch(function () {});
    }).catch(function (err) {
      toast((err && err.text) || 'مش قادر أشفر المفتاح، فمش هيتزامن.');
    });
  }

  /* one place that takes a newer remote snapshot: last save wins by savedAt.
     local-only things (runs, chats, meetings, briefs, the key) never travel. */
  function adoptRemote(data, remoteAt, quiet) {
    if (!data || !data.projects || data.projects.length === undefined) return false;
    if (!(Number(remoteAt) > (Number(state.savedAt) || 0))) return false;
    var localRuns = state.runs || {}, localChats = state.chats || {}, localMode = state.mode;
    var localMeetings = state.meetings || [], localBriefs = state.briefs || {};
    var next = normalize(data);
    var live = {};
    next.projects.forEach(function (pr) { pr.agents.forEach(function (a) { live[a.id] = true; }); });
    next.runs = {};
    Object.keys(localRuns).forEach(function (k) { if (live[k]) next.runs[k] = localRuns[k]; });
    next.chats = {};
    Object.keys(localChats).forEach(function (k) { if (live[k]) next.chats[k] = localChats[k]; });
    next.mode = localMode;
    next.meetings = localMeetings;
    next.briefs = localBriefs;
    next.keyEnc = state.keyEnc || next.keyEnc || null;
    next.savedAt = Number(remoteAt);
    state = next;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
    if (window.__office) window.__office.state = state;
    renderAll(); renderSync();
    adoptCloudKey();
    if (!quiet) toast('المكتب اتحدّث من جهاز تاني');
    return true;
  }

  function adoptCloudKey() {
    if (!window.KeyVault || !window.Groq) return Promise.resolve(false);
    if (Groq.cfg().key) return Promise.resolve(false);
    if (!state.keyEnc || !KeyVault.has(state.keyEnc)) return Promise.resolve(false);
    if (!window.Sync || !Sync.hasSecret() || !Sync.getSecret) return Promise.resolve(false);
    return KeyVault.decrypt(state.keyEnc, Sync.getSecret()).then(function (key) {
      Groq.setSession(key);
      renderSync();
      return true;
    }).catch(function (err) {
      toast((err && err.text) || 'مش قادر أفك تشفير المفتاح.');
      return false;
    });
  }

  /* ---------------- manager brief (supervision only) ---------------- */
  function briefRoster(p) {
    var mgr = managerOf(p);
    var kids = agentsOf(p).filter(function (a) { return a !== mgr; });
    var pend = (state.pending && state.pending.projectName === p.name) ? 1 : 0;
    var rows = kids.map(function (a) {
      var st = STATUS[a.status] || STATUS.active;
      var open = (a.tasks || []).filter(function (t) { return !isTaskDone(t); });
      var last = (a.results || [])[0] || null;
      var blocked = a.status === 'waiting' ? (open[0] ? open[0].text : 'مستني رد') : '';
      return '<div class="bf-row">' +
          '<div class="bf-top"><span class="dot ' + st.css + '"></span><strong>' + esc(a.name) + '</strong>' +
            '<span class="bf-st" style="color:' + st.hex + '">' + st.label + '</span></div>' +
          '<div class="bf-line"><span class="bf-k">مهام مفتوحة</span><span>' + (open.length ? (open.length + ' · ' + esc(open.slice(0, 2).map(function (t) { return t.text; }).join('، '))) : 'مفيش') + '</span></div>' +
          '<div class="bf-line"><span class="bf-k">آخر نشاط</span><span>' + (last ? (esc(last.title || 'نتيجة') + ' · ' + esc(hhmm(last.at))) : 'مفيش نشاط مسجل') + '</span></div>' +
          (blocked ? '<div class="bf-line"><span class="bf-k">واقف على</span><span>' + esc(blocked) + '</span></div>' : '') +
        '</div>';
    });
    var plain = kids.map(function (a) {
      var open = (a.tasks || []).filter(function (t) { return !isTaskDone(t); });
      var last = (a.results || [])[0] || null;
      return '- ' + a.name + ' (' + (a.specialism || a.role || 'وكيل') + '): حالة ' + ((STATUS[a.status] || STATUS.active).label) +
        ' | مهام مفتوحة: ' + (open.length ? open.map(function (t) { return t.text; }).join('، ') : 'مفيش') +
        ' | آخر نشاط: ' + (last ? (last.title || 'نتيجة') : 'مفيش') +
        (a.status === 'waiting' ? ' | واقف على: ' + (open[0] ? open[0].text : 'مستني') : '');
    }).join('\n');
    return { mgr: mgr, kids: kids, pend: pend, rows: rows, plain: plain };
  }

  function openBrief(p) {
    var r = briefRoster(p);
    var b = (state.briefs || {})[p.id] || null;
    openModal('<div class="modal-head"><h2>بريف المتابعة</h2><p>' + esc(p.name) + ' · ' + (r.mgr ? esc(r.mgr.name) : '—') + '</p></div>' +
      '<div class="modal-body">' +
        '<div class="bf-sum"><span class="bf-k">طلبات موافقة معلقة في المشروع</span><span class="bf-num">' + r.pend + '</span></div>' +
        '<div class="bf-list">' + (r.rows.length ? r.rows.join('') : '<p class="hintline">مفيش وكلاء تحت المدير لسه.</p>') + '</div>' +
        '<div class="field"><label>سطر المتابعة</label><div class="bf-line-text" id="bfOut">' +
          (b ? esc(b.text).replace(/\n/g, '<br>') : 'لسه مكتوبش. اضغط «اكتب سطر المتابعة» — نداء واحد للمدير، مش نداء لكل وكيل.') + '</div>' +
          (b ? '<span class="hintline">اتكتب ' + esc(hhmm(b.at)) + '</span>' : '') + '</div>' +
        '<div class="test-out" id="bfErr" hidden></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-primary" id="bfRun">' + (b ? 'حدّث سطر المتابعة' : 'اكتب سطر المتابعة') + '</button>' +
        '<button class="btn" id="bfClose">تمام</button></div>',
      function (root) {
        $('#bfClose', root).addEventListener('click', closeModal);
        $('#bfRun', root).addEventListener('click', function () { runBrief(p, root); });
      });
  }

  function runBrief(p, root) {
    var r = briefRoster(p);
    if (!r.mgr) return;
    var err = $('#bfErr', root);
    function fail(msg) {
      if (err) { err.hidden = false; err.className = 'test-out bad'; err.textContent = msg; }
    }
    if (!hasKey()) { fail('محتاج مفتاح Groq — ضيفه من الإعدادات.'); return; }
    var btn = $('#bfRun', root), out = $('#bfOut', root);
    if (btn) { btn.disabled = true; btn.textContent = 'بيكتب…'; }
    if (out) out.textContent = 'بيكتب…';
    var cfg = Groq.cfg();
    var sys = chatBrief(p, r.mgr) + '\n' +
      'انت مدير متابعة، دورك متابعة بس ومش متخصص في مجال الوكلاء. اكتب سطر متابعة قصير للمالك:\n' +
      '- حالة كل وكيل تحتك في سطر واحد مختصر (3-5 سطور بالكتير للكل).\n' +
      '- اللي واقف وسببه.\n' +
      '- آخر سطر يبدأ بـ «تصعيد للمالك:» واكتب اللي محتاج قرار منه، أو «مفيش حاجة محتاجة تصعيد».\n' +
      'من غير مقدمات ولا مبالغة، ومتألفش أرقام مش موجودة فوق.';
    var usr = 'المشروع: ' + p.name + '\nطلبات موافقة معلقة في المشروع: ' + r.pend + '\nالوكلاء:\n' + r.plain;
    Groq.chat({ key: cfg.key, model: cfg.model, maxTokens: 800, messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }] })
      .then(function (res) {
        var text = stripAsk((res && res.text) || '').trim();
        if (!text) throw { text: 'مفيش رد من الموديل' };
        state.briefs = state.briefs || {};
        state.briefs[p.id] = { text: text, at: Date.now() };
        save();
        addEvent('مدير مشروع «' + p.name + '» كتب سطر متابعة');
        if ($('#bfOut', root)) $('#bfOut', root).innerHTML = esc(text).replace(/\n/g, '<br>');
        if (btn) { btn.disabled = false; btn.textContent = 'حدّث سطر المتابعة'; }
        toast('سطر المتابعة اتكتب');
      })
      .catch(function (e2) {
        fail((e2 && e2.text) || 'مش قادر أكتب سطر المتابعة.');
        if (btn) { btn.disabled = false; btn.textContent = 'اكتب سطر المتابعة'; }
        if (out) out.textContent = 'مفيش سطر متابعة لسه.';
      });
  }

  /* ---------------- owner desk summary ---------------- */
  function ownerSummaryHtml() {
    var rows = state.projects.map(function (p, i) {
      var mgr = managerOf(p);
      var kids = agentsOf(p).filter(function (a) { return a !== mgr; });
      var st = STATUS[statusOf(p)] || STATUS.active;
      return '<div class="ow-proj">' +
        '<div class="ow-ptop"><span class="dot ' + st.css + '"></span><strong>' + esc(p.name) + '</strong>' +
          '<span class="ow-pst" style="color:' + st.hex + '">' + st.label + '</span>' +
          '<span class="ow-room">' + roomNo(i) + '</span></div>' +
        '<div class="ow-line"><span class="ow-k">مدير المتابعة</span><span>' + (mgr ? esc(mgr.name) + ' · ' + esc((STATUS[mgr.status] || STATUS.active).label) : '—') +
          (mgr ? '<button class="btn btn-mini ow-briefbtn" data-owbrief="' + esc(p.id) + '">بريف</button>' : '') + '</span></div>' +
        (state.briefs && state.briefs[p.id] ? '<div class="ow-line ow-briefline"><span class="ow-k">سطر المتابعة</span><span>' + esc((state.briefs[p.id].text || '').split('\n')[0]) + '</span></div>' : '') +
        (kids.length ? '<div class="ow-line"><span class="ow-k">الوكلاء</span><span>' +
          kids.map(function (a) { return esc(a.name) + ' (' + esc((STATUS[a.status] || STATUS.active).label) + ')'; }).join('، ') + '</span></div>' : '') +
        '<div class="ow-line"><span class="ow-k">مهام مفتوحة</span><span>' +
          agentsOf(p).reduce(function (n, a) { return n + (a.tasks || []).filter(function (t) { return !isTaskDone(t); }).length; }, 0) + '</span></div>' +
      '</div>';
    }).join('');
    var evs = (state.events || []).slice(0, 5).map(function (e) {
      return '<div class="ow-ev"><span>' + esc(e.text) + '</span><time>' + esc(hhmm(e.ts)) + '</time></div>';
    }).join('') || '<p class="hintline">مفيش أحداث لسه.</p>';
    var pend = state.pending ? '<div class="ow-pend"><strong>' + esc(state.pending.agentName) + '</strong> · ' + esc(state.pending.projectName) +
      '<button class="btn btn-mini btn-primary" id="owPendOpen">راجع الطلب</button></div>' : '<p class="hintline">مفيش طلبات موافقة معلّقة.</p>';
    var runs = [];
    state.projects.forEach(function (p) {
      agentsOf(p).forEach(function (a) {
        (a.results || []).forEach(function (r) { runs.push({ p: p.name, a: a.name, r: r }); });
      });
    });
    runs.sort(function (x, y) { return (y.r.at || 0) - (x.r.at || 0); });
    var last = runs.slice(0, 4).map(function (x) {
      return '<div class="ow-ev"><span>' + esc(x.a) + ' · ' + esc(x.r.title || 'نتيجة') + '</span><time>' + esc(hhmm(x.r.at)) + '</time></div>';
    }).join('') || '<p class="hintline">مفيش نتايج محفوظة.</p>';
    var mts = meetings().filter(function (m) { return m.status === 'scheduled' || m.status === 'due'; });
    var nextMeet = mts.length ? '<div class="ow-ev"><span>' + esc(mts[0].topic) + '</span><time>' + esc(fmtWhen(mts[0].at)) + '</time></div>' : '<p class="hintline">مفيش اجتماعات جاية.</p>';
    return '<div class="modal-head"><h2>مكتب المالك</h2><p>ملخص المكتب دلوقتي · ' + esc(state.officeName) + '</p></div>' +
      '<div class="modal-body ow">' +
        '<div class="ow-sec"><h3>المشاريع (' + state.projects.length + ')</h3>' + rows + '</div>' +
        '<div class="ow-sec"><h3>طلبات موافقة معلّقة</h3>' + pend + '</div>' +
        '<div class="ow-sec"><h3>آخر الأحداث</h3>' + evs + '</div>' +
        '<div class="ow-sec"><h3>آخر النتايج</h3>' + last + '</div>' +
        '<div class="ow-sec"><h3>الاجتماع الجاي</h3>' + nextMeet + '</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-primary" id="owClose">تمام</button>' +
        '<button class="btn" id="owMeets">قاعة الاجتماعات</button></div>';
  }

  function openOwner() {
    openModal(ownerSummaryHtml(), function (root) {
      $('#owClose', root).addEventListener('click', closeModal);
      $('#owMeets', root).addEventListener('click', openMeetings);
      var pb = $('#owPendOpen', root);
      if (pb) pb.addEventListener('click', function () { closeModal(); openApproval(null); });
      root.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-owbrief]');
        if (!b) return;
        var pr = state.projects.filter(function (x) { return x.id === b.getAttribute('data-owbrief'); })[0];
        if (pr) openBrief(pr);
      });
    });
  }

  /* ---------------- meeting hall ---------------- */
  var MEET_ST = {
    scheduled: { label: 'مجدول', hex: '#59a8f5' },
    due: { label: 'مستحق', hex: '#f2b544' },
    running: { label: 'شغال دلوقتي', hex: '#2fd3b2' },
    done: { label: 'خلص', hex: '#43d97f' },
    canceled: { label: 'ملغي', hex: '#8a97ae' }
  };
  function meetings() { state.meetings = state.meetings || []; return state.meetings; }
  function fmtWhen(ts) {
    var d = new Date(ts);
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + ' · ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function meetingById(id) { return meetings().filter(function (m) { return m.id === id; })[0] || null; }

  function openMeetings() {
    var list = meetings().slice().sort(function (a, b) { return b.at - a.at; });
    var rows = list.map(function (m) {
      var st = MEET_ST[m.status] || MEET_ST.scheduled;
      return '<div class="meet-row">' +
        '<div class="meet-main"><span class="meet-st" style="color:' + st.hex + '">' + st.label + '</span>' +
          '<span class="meet-topic">' + esc(m.topic) + '</span>' +
          '<span class="meet-when">' + esc(fmtWhen(m.at)) + ' · ' + m.ids.length + ' حاضر</span></div>' +
        '<div class="meet-acts">' +
          ((m.status === 'scheduled' || m.status === 'due') ? '<button class="btn btn-mini" data-mcancel="' + esc(m.id) + '">إلغاء</button>' : '') +
          (m.status === 'due' ? '<button class="btn btn-mini btn-primary" data-mstart="' + esc(m.id) + '">ابدأ دلوقتي</button>' : '') +
          (m.status === 'done' ? '<button class="btn btn-mini" data-mopen="' + esc(m.id) + '">افتح المحضر</button>' : '') +
        '</div></div>';
    }).join('') || '<p class="hintline">مفيش اجتماعات. اعمل اجتماع واختار لحد 15 وكيل من أي مشروع.</p>';
    openModal('<div class="modal-head"><h2>قاعة الاجتماعات</h2><p>لحد 15 وكيل من أي مشروع · كل واحد يدّي مساهمة، وبعدها محضر</p></div>' +
      '<div class="modal-body"><div class="meet-list" id="meetList">' + rows + '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-primary" id="meetNew">+ اجتماع جديد</button>' +
        '<button class="btn" id="meetClose">إغلاق</button></div>',
      function (root) {
        $('#meetClose', root).addEventListener('click', closeModal);
        $('#meetNew', root).addEventListener('click', openNewMeeting);
        root.addEventListener('click', function (ev) {
          var c = ev.target.closest('[data-mcancel]');
          if (c) { var m = meetingById(c.getAttribute('data-mcancel')); if (m && (m.status === 'scheduled' || m.status === 'due')) { m.status = 'canceled'; save(); renderMeetBadge(); openMeetings(); toast('اتلغى الاجتماع'); } return; }
          var s2 = ev.target.closest('[data-mstart]');
          if (s2) { var m2 = meetingById(s2.getAttribute('data-mstart')); if (m2) { closeModal(); startMeeting(m2); } return; }
          var o2 = ev.target.closest('[data-mopen]');
          if (o2) { var m3 = meetingById(o2.getAttribute('data-mopen')); if (m3) openMinutes(m3); return; }
        });
      });
  }

  function openNewMeeting() {
    var all = allAgents();
    var opts = all.map(function (x) {
      return '<label class="mpick"><input type="checkbox" value="' + esc(x.a.id) + '"/>' +
        '<span class="mpick-n">' + esc(x.a.name) + '</span>' +
        '<span class="mpick-p">' + esc(x.p.name) + '</span>' +
        (!x.a.parentId ? '<span class="arow-mgr">مدير</span>' : '') + '</label>';
    }).join('');
    var d = new Date(Date.now() + 5 * 60000);
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    var val = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes());
    openModal('<div class="modal-head"><h2>اجتماع جديد</h2><p>لحد 15 وكيل من أي مشروع · مساهمة واحدة لكل واحد + محضر</p></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="mtTopic">الموضوع</label><input id="mtTopic" type="text" placeholder="مثال: متأخرات التحصيل الشهر ده"/></div>' +
        '<div class="field"><label for="mtAt">الميعاد</label><input id="mtAt" type="datetime-local" value="' + val + '"/>' +
          '<span class="hintline">لو التطبيق مقفول في الميعاد، الاجتماع يتحوّل «مستحق» ويبدأ أول ما تفتحه.</span></div>' +
        '<div class="field"><label>الحاضرين <span class="mpick-count" id="mtCount">0/15</span></label><div class="mpick-list" id="mtList">' + opts + '</div></div>' +
        '<div class="test-out" id="mtOut" hidden></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-primary" id="mtSave">جدول الاجتماع</button>' +
        '<button class="btn" id="mtCancel">إلغاء</button></div>',
      function (root) {
        $('#mtCancel', root).addEventListener('click', function () { openMeetings(); });
        var list = $('#mtList', root);
        list.addEventListener('change', function () {
          var picked = Array.prototype.filter.call(list.querySelectorAll('input:checked'), function (x) { return x; });
          if (picked.length > 15) { picked[picked.length - 1].checked = false; picked.pop(); }
          $('#mtCount', root).textContent = picked.length + '/15';
        });
        $('#mtSave', root).addEventListener('click', function () {
          var topic = $('#mtTopic', root).value.trim();
          var at = $('#mtAt', root).value ? new Date($('#mtAt', root).value).getTime() : 0;
          var picked = Array.prototype.map.call(list.querySelectorAll('input:checked'), function (x) { return x.value; });
          var out = $('#mtOut', root);
          function bad(msg) { out.hidden = false; out.className = 'test-out bad'; out.textContent = msg; }
          if (!topic) return bad('اكتب موضوع الاجتماع.');
          if (!at) return bad('اختار ميعاد.');
          if (!picked.length) return bad('اختار وكيل واحد على الأقل.');
          if (picked.length > 15) return bad('الحد الأقصى 15 وكيل.');
          meetings().push({ id: 'mt' + Date.now().toString(36), topic: topic, at: at, ids: picked, status: 'scheduled', createdAt: Date.now(), minutes: [], summary: '' });
          save(); renderMeetBadge(); closeModal(); openMeetings();
          toast('اتجدول الاجتماع — الوكلاء هيتحركوا للقاعة في الميعاد');
          tickMeetings();
        });
      });
  }

  function openMinutes(m) {
    var st = MEET_ST[m.status] || MEET_ST.scheduled;
    var who = m.ids.map(function (id) { var f = findAgent(id); return f ? (f.a.name + ' · ' + f.p.name) : id; });
    var body = (m.minutes || []).map(function (x) {
      return '<div class="mn-item"><div class="mn-who">' + esc(x.name || '') + (x.project ? ' · ' + esc(x.project) : '') + '</div>' +
        '<div class="mn-text' + (x.err ? ' is-err' : '') + '">' + esc(x.err || x.text || '—') + '</div></div>';
    }).join('') || '<p class="hintline">مفيش مساهمات مسجلة.</p>';
    openModal('<div class="modal-head"><h2>محضر اجتماع</h2><p>' + esc(fmtWhen(m.at)) + ' · ' + esc(st.label) + '</p></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label>الموضوع</label><div class="mn-topic">' + esc(m.topic) + '</div></div>' +
        '<div class="field"><label>الحاضرين</label><div class="mn-who-list">' + who.map(function (w) { return '<span class="mn-chip">' + esc(w) + '</span>'; }).join('') + '</div></div>' +
        '<div class="field"><label>المساهمات</label>' + body + '</div>' +
        '<div class="field"><label>الملخص</label><div class="mn-sum">' + (m.summary ? esc(m.summary).replace(/\n/g, '<br>') : (m.err ? esc(m.err) : 'لسه مفيش ملخص.')) + '</div></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-primary" id="mnClose">تمام</button></div>',
      function (root) { $('#mnClose', root).addEventListener('click', closeModal); });
  }

  function renderMeetBadge() {
    var b = $('#meetBadge');
    if (!b) return;
    var n = meetings().filter(function (m) { return m.status === 'scheduled' || m.status === 'due' || m.status === 'running'; }).length;
    b.hidden = !n;
    b.textContent = n ? String(n) : '';
  }

  function tickMeetings() {
    var list = meetings();
    var due = list.filter(function (m) { return m.status === 'scheduled' && m.at <= Date.now(); });
    due.forEach(function (m) {
      if (!hasKey()) { m.status = 'due'; return; }
      startMeeting(m);
    });
    if (due.length) { save(); renderMeetBadge(); }
    renderMeetBadge();
  }

  function startMeeting(m) {
    if (m.status === 'running') return;
    var parts = m.ids.map(function (id) { var f = findAgent(id); return f ? { id: id, p: f.p, a: f.a } : null; }).filter(Boolean);
    if (!parts.length) { m.status = 'canceled'; save(); return; }
    if (!hasKey()) { m.status = 'due'; save(); renderMeetBadge(); toast('الاجتماع محتاج مفتاح Groq — ضيفه من الإعدادات'); openSettings(); return; }
    m.status = 'running'; m.startedAt = Date.now(); m.minutes = []; m.summary = ''; m.err = '';
    save(); renderMeetBadge();
    addEvent('بدأ اجتماع في قاعة المكتب — ' + parts.length + ' حاضر');
    if (window.OfficeScene && OfficeScene.gather) OfficeScene.gather(m.ids);
    var cfg = Groq.cfg();
    var names = parts.map(function (x) { return x.a.name + ' (' + x.p.name + ')'; }).join('، ');
    var chain = Promise.resolve();
    parts.forEach(function (x) {
      chain = chain.then(function () {
        var sys = chatBrief(x.p, x.a) + '\n' +
          'انت دلوقتي في اجتماع في قاعة المكتب. الموضوع: «' + m.topic + '». الحاضرين: ' + names + '.\n' +
          'ادّي مساهمة واحدة قصيرة (سطرين بالكتير) من بريفك انت بس، من غير أي سؤال لوكيل تاني.';
        return Groq.chat({
          key: cfg.key, model: cfg.model, maxTokens: 450,
          messages: [{ role: 'system', content: sys }, { role: 'user', content: 'مساهمتك في الاجتماع؟' }]
        }).then(function (res) {
          m.minutes.push({ id: x.a.id, name: x.a.name, project: x.p.name, text: stripAsk((res && res.text) || '').trim() || '—' });
        }).catch(function (err) {
          m.minutes.push({ id: x.a.id, name: x.a.name, project: x.p.name, err: (err && err.text) || 'مردش' });
        });
        save();
      });
    });
    chain.then(function () {
      var lead = parts.filter(function (x) { return !x.a.parentId; })[0] || parts[0];
      var body = m.minutes.map(function (mm) { return '• ' + mm.name + ': ' + (mm.text || mm.err || '—'); }).join('\n');
      var sys2 = chatBrief(lead.p, lead.a) + '\nانت اللي بتكتب محضر الاجتماع بالعربي المصري: 3-5 سطور، قرارات ونقاط تنفيذ بس، من غير مقدمات.';
      return Groq.chat({
        key: cfg.key, model: cfg.model, maxTokens: 600,
        messages: [{ role: 'system', content: sys2 }, { role: 'user', content: 'الموضوع: ' + m.topic + '\nالمساهمات:\n' + body }]
      });
    }).then(function (res) {
      m.summary = stripAsk((res && res.text) || '').trim();
      m.status = 'done'; m.doneAt = Date.now();
      save(); renderMeetBadge();
      addEvent('خلص اجتماع القاعة — المحضر محفوظ على الجهاز ده');
      setTimeout(function () { if (window.OfficeScene && OfficeScene.dismiss) OfficeScene.dismiss(); }, 2600);
      if ($('#meetList')) openMeetings();
      toast('خلص الاجتماع — المحضر جاهز');
    }).catch(function (err) {
      m.status = 'done'; m.doneAt = Date.now();
      m.err = 'الاجتماع وقف قبل المحضر: ' + ((err && err.text) || 'مشكلة في الاتصال') +
        ((err && err.detail) ? ' · ' + err.detail : '');
      save(); renderMeetBadge();
      addEvent('اجتماع القاعة وقف قبل المحضر');
      setTimeout(function () { if (window.OfficeScene && OfficeScene.dismiss) OfficeScene.dismiss(); }, 2600);
      if ($('#meetList')) openMeetings();
      toast('الاجتماع وقف — شوف السبب في المحضر');
    });
  }

  function openSettings() {
    var cfg = Groq.cfg();
    linkDraft = links().slice();
    var html =
      '<div class="modal-head"><h2>الإعدادات</h2><p>اسم المكتب، مفتاح التنفيذ الفعلي، ومصادر الوكيل</p></div>' +
      '<div class="st-tabs" role="tablist">' +
        '<button class="st-tab is-on" type="button" role="tab" data-tab="key" aria-selected="true">المفتاح والموديل</button>' +
        '<button class="st-tab" type="button" role="tab" data-tab="links" aria-selected="false">الوصلات</button>' +
        '<button class="st-tab" type="button" role="tab" data-tab="sync" aria-selected="false">المزامنة</button>' +
        '<button class="st-tab" type="button" role="tab" data-tab="scene" aria-selected="false">المشهد</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<div class="st-pane" data-pane="key">' +
          '<div class="field"><label for="stName">اسم المكتب</label><input id="stName" type="text" value="' + esc(state.officeName) + '"/></div>' +
          '<div class="field"><label for="stKey">Groq API key — للتنفيذ الفعلي</label>' +
            '<div class="key-row">' +
              '<input id="stKey" type="password" value="' + esc(cfg.key) + '" placeholder="gsk_..." autocomplete="off" spellcheck="false"/>' +
              '<button class="btn" id="stKeyShow" type="button">إظهار</button>' +
            '</div>' +
            '<span class="hintline">المفتاح بيتخزن في المتصفح على الجهاز ده بس، ومش بيتبعت لأي مكان غير api.groq.com. أي حد يستخدم المتصفح ده يقدر يستخدم المفتاح — امسحه لو الجهاز مش بتاعك.</span>' +
            '<div id="stKeyCloud">' + keyCloudHtml() + '</div>' +
          '</div>' +
          '<div class="field"><label for="stModel">الموديل</label>' +
            '<select id="stModel">' + modelOptions(cfg.model) + '</select>' +
            '<span class="hintline">اضغط «اختبر المفتاح» عشان تجيب الموديلات المتاحة لمفتاحك.</span></div>' +
          '<div class="chips">' +
            '<button class="btn" id="stTest" type="button">اختبر المفتاح</button>' +
            '<button class="btn btn-danger" id="stKeyClear" type="button">امسح المفتاح</button>' +
          '</div>' +
          '<div class="test-out" id="stTestOut" hidden></div>' +
          '<div class="field"><label>نسخة احتياطية</label><div class="chips"><button class="btn" id="stExport" type="button">تنزيل نسخة JSON (من غير المفتاح)</button></div></div>' +
          '<div class="field"><label>نسخة التطبيق</label><div class="sh-row"><span class="sh-label">مبنية بتاريخ</span><span class="sh-val" id="stBuild">' + esc(BUILD) + '</span></div>' +
            '<span class="hintline">لو النسخة دي مش اللي متوقعها، اعمل تحديث قوي للصفحة (Ctrl+Shift+R) — المتصفح ساعات بيفضل شايل نسخة قديمة.</span></div>' +
        '</div>' +
        '<div class="st-pane" data-pane="links" hidden>' +
          '<div class="links" id="stLinks"></div>' +
          '<div class="chips"><button class="btn" id="stLinkAdd" type="button">أضف وصلة</button></div>' +
          '<span class="hintline">كل وصلة ليها اسم ورابط. وصلة اسمها فيه «الإيميلات» بتتبعت للوكيل كإيميلات (آخر 5: من، الموضوع، مقتطف قصير، التاريخ، مقروء). أي وصلة تانية: لو سؤالك فيه اسمها، التطبيق بيناديها ويحط الرد الخام (أول 2500 حرف) في البرومبت. اللي بيرجع من الوصلات بيتحط في برومبت الوكيل وبيتبعت لـ Groq مع سؤالك. الوصلات بتتخزن على الجهاز ده بس ومش بتتزامن.</span>' +
        '</div>' +
        '<div class="st-pane" data-pane="sync" hidden>' +
          '<div class="field"><label for="stSync">رمز المزامنة</label>' +
            '<div class="key-row">' +
              '<input id="stSync" type="password" value="' + (window.Sync && Sync.hasSecret() ? '••••••••' : '') + '" placeholder="الصق رمز المزامنة هنا" autocomplete="off" spellcheck="false"/>' +
              '<button class="btn" id="stSyncClear" type="button">امسح الرمز</button>' +
            '</div>' +
            '<span class="hintline">الرمز بيتخزن في المتصفح ده بس، ومش بيتبعت لأي مكان غير مشروع المزامنة بتاعك. اللي بيترفع: المشاريع والوكلاء ومهامهم بس — مش مفتاح Groq، ولا نتايج المراجعات، ولا الشات، ولا أسماء أي ملفات.</span>' +
          '</div>' +
          '<div class="cost-line"><span aria-hidden="true">●</span><span>حالة المزامنة: <strong id="stSyncState">' + esc(syncLabel()) + '</strong></span></div>' +
          '<div class="cost-line"><span aria-hidden="true">●</span><span>المزامنة اللحظية: <strong id="stRt">' + esc(rtLabel()) + '</strong></span>' +
            '<button class="btn btn-mini" id="stSyncNow" type="button" style="margin-inline-start:auto">زامن دلوقتي</button></div>' +
          '<div class="cost-line"><span aria-hidden="true">●</span><span>بيانات المكتب محفوظة في المتصفح على الجهاز ده — مفيش سيرفر ومفيش اشتراك.</span></div>' +
        '</div>' +
        '<div class="st-pane" data-pane="scene" hidden>' +
          '<div class="field"><label>المشهد ثلاثي الأبعاد</label><div class="chips"><button class="btn" id="stDiag" type="button">تشخيص المشهد</button></div>' +
            '<span class="hintline">لو الغرف مش ظاهرة، اضغط هنا: بيوريك WebGL والكانفاس والفريمات وأي غلط من المتصفح.</span></div>' +
          '<div class="field"><label for="stFigure">شكل الموظفين</label>' +
            '<select id="stFigure">' +
              '<option value="real"' + (figureStyle() === 'real' ? ' selected' : '') + '>مجسمات واقعية (أربع شخصيات)</option>' +
              '<option value="figures"' + (figureStyle() === 'figures' ? ' selected' : '') + '>مجسمات خفيفة — للأجهزة الضعيفة</option>' +
            '</select>' +
            '<span class="hintline">على الموبايل بيحمّل مجسم واحد بس للغرفة اللي بتفتحها، وعلى الكمبيوتر بيحمّل الأربعة. لو الجهاز بطيء، اختار الخفيفة.</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn btn-primary" id="stSave">حفظ</button>' +
        '<button class="btn" id="stCancel">إلغاء</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn btn-danger" id="stReset">استعادة البيانات الافتراضية</button>' +
      '</div>';
    openModal(html, function (root) {
      var mbox = root.querySelector('.modal');
      if (mbox) mbox.classList.add('has-tabs');
      var stTabs = root.querySelectorAll('.st-tab');
      function showStTab(name) {
        Array.prototype.forEach.call(stTabs, function (b) {
          var on = b.getAttribute('data-tab') === name;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        Array.prototype.forEach.call(root.querySelectorAll('.st-pane'), function (p) {
          p.hidden = p.getAttribute('data-pane') !== name;
        });
        var bd = root.querySelector('.modal-body');
        if (bd) bd.scrollTop = 0;
      }
      Array.prototype.forEach.call(stTabs, function (b) {
        b.addEventListener('click', function () { showStTab(b.getAttribute('data-tab')); });
      });
      if (window.innerWidth > 760) { var nmf = $('#stName', root); if (nmf) nmf.focus(); }
      var out = $('#stTestOut', root);
      var sdiag = $('#stDiag', root);
      if (sdiag) sdiag.addEventListener('click', openDiag);
      var sfig = $('#stFigure', root);
      if (sfig) sfig.addEventListener('change', function () { applyFigureStyle(sfig.value); });
      $('#stCancel', root).addEventListener('click', closeModal);
      $('#stKeyShow', root).addEventListener('click', function () {
        var f = $('#stKey', root);
        var show = f.type === 'password';
        f.type = show ? 'text' : 'password';
        this.textContent = show ? 'إخفاء' : 'إظهار';
      });
      $('#stSave', root).addEventListener('click', function () {
        var badLink = linkDraft.filter(function (l) { return String(l.url || '').trim() && !/^https?:\/\//i.test(String(l.url).trim()); })[0];
        if (badLink) { toast('رابط وصلة «' + (badLink.name || 'بدون اسم') + '» لازم يبدأ بـ http أو https'); return; }
        setLinks(linkDraft);
        var n = $('#stName', root).value.trim();
        if (n && n !== state.officeName) { addEvent('تم تغيير اسم المكتب لـ «' + n + '»'); state.officeName = n; }
        var typedKey = $('#stKey', root).value.trim();
        Groq.save({ key: typedKey, model: $('#stModel', root).value });
        var sv = $('#stSync', root).value.trim();
        if (window.Sync && sv && sv !== '••••••••') Sync.setSecret(sv);
        save();
        syncKeyToCloud(typedKey).then(function () {
          closeModal(); renderAll(); renderSync();
          if (window.Sync && Sync.hasSecret()) { Sync.flush(syncPayload()).then(function () { renderSync(); }); }
          toast('تم الحفظ');
        });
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
      var linksBox = $('#stLinks', root);
      function renderLinks() {
        if (!linksBox) return;
        if (!linkDraft.length) { linksBox.innerHTML = '<p class="hintline">مفيش وصلات مسجلة.</p>'; return; }
        linksBox.innerHTML = linkDraft.map(function (l, i) {
          return '<div class="link-row">' +
            '<div class="link-top">' +
              '<input class="link-name" data-name="' + i + '" type="text" value="' + esc(l.name) + '" placeholder="الاسم (مثال: الإيميلات)"/>' +
              '<button class="btn btn-mini" type="button" data-del="' + i + '">امسح</button>' +
            '</div>' +
            '<div class="key-row">' +
              '<input class="link-url" data-url="' + i + '" type="url" dir="ltr" value="' + esc(l.url) + '" placeholder="https://n8n.example.com/webhook/..." autocomplete="off" spellcheck="false"/>' +
              '<button class="btn" type="button" data-test="' + i + '">اختبر</button>' +
            '</div>' +
            '<div class="test-out" data-out="' + i + '" hidden></div>' +
          '</div>';
        }).join('');
      }
      if (linksBox) {
        linksBox.addEventListener('input', function (ev) {
          var t = ev.target;
          if (t.hasAttribute && t.hasAttribute('data-name')) { var a1 = +t.getAttribute('data-name'); if (linkDraft[a1]) linkDraft[a1].name = t.value; }
          if (t.hasAttribute && t.hasAttribute('data-url')) { var a2 = +t.getAttribute('data-url'); if (linkDraft[a2]) linkDraft[a2].url = t.value; }
        });
        linksBox.addEventListener('click', function (ev) {
          var del = ev.target.closest ? ev.target.closest('[data-del]') : null;
          if (del) { linkDraft.splice(+del.getAttribute('data-del'), 1); renderLinks(); return; }
          var tb = ev.target.closest ? ev.target.closest('[data-test]') : null;
          if (!tb) return;
          var idx = +tb.getAttribute('data-test');
          var l = linkDraft[idx];
          var out2 = linksBox.querySelector('[data-out="' + idx + '"]');
          if (!l) return;
          if (out2) { out2.hidden = false; out2.className = 'test-out'; out2.textContent = 'بجرب الرابط…'; }
          var u = String(l.url || '').trim();
          if (!/^https?:\/\//i.test(u)) { if (out2) { out2.className = 'test-out bad'; out2.textContent = 'الرابط لازم يبدأ بـ http أو https'; } return; }
          fetchLinkAny(u).then(function (r) {
            if (!out2) return;
            if (r.ok) { out2.className = 'test-out ok'; out2.textContent = 'شغالة · رجّعت ' + r.count + ' عنصر'; }
            else { out2.className = 'test-out bad'; out2.textContent = 'مش رادة: ' + r.text + ' — اتأكد إن الـworkflow متفعل وإنك باستخدم Production URL.'; }
          });
        });
      }
      var addLink = $('#stLinkAdd', root);
      if (addLink) addLink.addEventListener('click', function () {
        linkDraft.push({ id: 'l' + Date.now().toString(36), name: '', url: '' });
        renderLinks();
        var last = linksBox ? linksBox.querySelector('.link-name[data-name="' + (linkDraft.length - 1) + '"]') : null;
        if (last) last.focus();
      });
      renderLinks();
      var kcc = $('#stKeyCloudClear', root);
      if (kcc) kcc.addEventListener('click', function () {
        state.keyEnc = null;
        save();
        if (window.Sync && Sync.hasSecret()) Sync.flush(syncPayload()).catch(function () {});
        var box = $('#stKeyCloud', root);
        if (box) box.innerHTML = keyCloudHtml();
        toast('اتمسحت نسخة السحابة — المفتاح فضل على الجهاز ده بس');
      });
      $('#stKeyClear', root).addEventListener('click', function () {
        Groq.clear();
        $('#stKey', root).value = '';
        out.hidden = false; out.className = 'test-out'; out.textContent = 'اتمسح المفتاح من الجهاز.';
        toast('تم مسح المفتاح');
      });
      var sc = $('#stSyncClear', root);
      if (sc) sc.addEventListener('click', function () {
        if (window.Sync) Sync.clear();
        $('#stSync', root).value = '';
        $('#stSyncState', root).textContent = syncLabel();
        renderSync();
        toast('تم مسح رمز المزامنة من الجهاز');
      });
      var sn = $('#stSyncNow', root);
      if (sn) sn.addEventListener('click', function () {
        if (!window.Sync || !Sync.hasSecret()) { toast('مفيش رمز مزامنة'); return; }
        var v = $('#stSync', root).value.trim();
        if (v && v !== '••••••••') Sync.setSecret(v);
        $('#stSyncState', root).textContent = 'بيزامن…';
        Sync.flush(syncPayload()).then(function (res) {
          $('#stSyncState', root).textContent = syncLabel() + (Sync.lastOk() ? ' · آخر مزامنة ' + hhmm(Sync.lastOk()) : '');
          renderSync();
          toast(res && res.ok ? 'تمت المزامنة' : 'المزامنة ما نجحتش — الشغل محفوظ على الجهاز');
        });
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
  function hasKey() { return !!(window.Groq && Groq.cfg().key); }

  function pickExpensesFile(aid) {
    var inp = $('#fileInput');
    if (!inp) return;
    inp.value = '';
    inp.dataset.agent = aid;
    inp.click();
  }
  function onFilePicked() {
    var inp = $('#fileInput');
    var f = inp.files && inp.files[0];
    var aid = inp.dataset.agent;
    if (!f || !aid) return;
    previewExpenses(aid, f);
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

  function previewExpenses(aid, file) {
    var found = findAgent(aid);
    if (!found) return;
    var p = found.p, a = found.a;
    openModal('<div class="modal-head"><h2>بقرا الملف</h2><p>على جهازك — مفيش حاجة بتطلع من المتصفح في الخطوة دي</p></div>' +
      '<div class="modal-body"><div class="loading"><span class="spinner"></span> بقرا الملف على جهازك…</div></div>');
    Expenses.readFile(file).then(function (res) {
      var ex = res.extract;
      var cats = ex.categories.slice(0, 5).map(function (c) {
        return '<div class="sh-row"><span class="sh-label">' + esc(c.name) + '</span><span class="sh-val">' + fmtMoney(c.sum) + ' · ' + c.count + ' صف</span></div>';
      }).join('');
      var payload = JSON.stringify(ex);
      var keyOk = hasKey();
      var html =
        '<div class="modal-head"><h2>مراجعة المصاريف</h2><p>' + esc(a.name) + ' · ' + esc(p.name) + '</p></div>' +
        '<div class="modal-body">' +
          '<div class="field"><label>اللي قريته من الملف</label>' +
            '<div class="sh-row"><span class="sh-label">صفوف</span><span class="sh-val">' + ex.file.rows_used + ' من ' + ex.file.rows_in_file + (ex.file.rows_skipped ? ' · اتجاهل ' + ex.file.rows_skipped : '') + '</span></div>' +
            '<div class="sh-row"><span class="sh-label">الإجمالي</span><span class="sh-val">' + fmtMoney(ex.totals.sum) + ' ' + esc(ex.file.currency || '') + '</span></div>' +
            '<div class="sh-row"><span class="sh-label">الفترة</span><span class="sh-val">' + esc(ex.file.from || '—') + ' → ' + esc(ex.file.to || '—') + '</span></div>' +
            cats +
          '</div>' +
          '<div class="callout"><span class="co-icon" aria-hidden="true">✓</span><span>الملف بيتقري على جهازك. اللي بيتبعت لـ Groq أرقام وتواريخ وتصنيفات بس (' + payload.length + ' حرف) — من غير اسم الملف، ولا أسماء الموردين، ولا أي نص حر.</span></div>' +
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
        if (b) b.addEventListener('click', function () { runExpenses(aid, ex); });
        var k = $('#pvKey', root);
        if (k) k.addEventListener('click', function () { closeModal(); openSettings(); });
      });
    }).catch(function (err) {
      openError('مش قادر أقرا الملف', (err && err.text) || 'خطأ غير معروف');
    });
  }

  function runExpenses(aid, ex) {
    var found = findAgent(aid);
    if (!found) return;
    var a = found.a;
    var cfg = Groq.cfg();
    if (!cfg.key) {
      openError('مفيش مفتاح Groq', 'ضيف المفتاح من الإعدادات وبعدين جرب تاني.', { settings: true });
      return;
    }
    runAbort = new AbortController();
    openModal('<div class="modal-head"><h2>بيراجع…</h2><p>بيبعت ملخص أرقام من غير أسماء</p></div>' +
      '<div class="modal-body"><div class="loading"><span class="spinner"></span> بيبعت الملخص لـ Groq وبيستنى الرد…</div>' +
      '<p class="hintline">الملف نفسه مش بيتبعت. اللي بيتبعت هو الملخص الرقمي بس.</p></div>' +
      '<div class="modal-foot"><button class="btn" id="runCancel">إلغاء</button></div>', function (root) {
        $('#runCancel', root).addEventListener('click', function () { if (runAbort) runAbort.abort(); });
      });
    Groq.chat({ key: cfg.key, model: cfg.model, messages: Expenses.messages(ex), json: true, signal: runAbort.signal, maxTokens: 1600 })
      .then(function (res) {
        var checked = Expenses.checkResult(Expenses.parseResult(res.text), ex);
        var run = { at: Date.now(), rows: ex.totals.count, model: res.model, extract: ex, result: checked };
        state.runs = state.runs || {};
        state.runs[aid] = run;
        a.results.unshift({ at: run.at, title: 'مراجعة ملف المصاريف', note: checked.findings.length + ' ملاحظة' });
        a.results = a.results.slice(0, 20);
        addEvent('«' + a.name + '» راجع ملف المصاريف — ' + checked.findings.length + ' ملاحظة');
        save(); renderAll(); openResult(aid);
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') { closeModal(); toast('تم إلغاء المراجعة — مفيش أي حاجة اتخزنت'); return; }
        openError('المراجعة ما اشتغلتش', (err && err.text) || 'خطأ غير معروف', {
          settings: !!(err && (err.code === 'auth' || err.code === 'model')),
          retry: function () { runExpenses(aid, ex); }
        });
      });
  }

  function openResult(aid) {
    var found = findAgent(aid);
    var run = state.runs && state.runs[aid];
    if (!found || !run) return;
    var p = found.p, a = found.a;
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
        '<p>' + esc(a.name) + ' · ' + esc(p.name) + ' · ' + esc(hhmm(run.at)) + ' · ' + esc(run.rows || (run.file && run.file.rows) || '') + ' صف</p></div>' +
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
      $('#rsAgain', root).addEventListener('click', function () { closeModal(); pickExpensesFile(aid); });
    });
  }

  /* ---------------- agent chat ---------------- */
  var chatUI = { agentId: null, busy: false, abort: null, lastUser: '', asks: 0 };

  function agentData(p, a) {
    var st = STATUS[a.status] || STATUS.active;
    var tasks = (a.tasks || []);
    var open = tasks.filter(function (t) { return !isTaskDone(t); });
    var done = tasks.filter(function (t) { return isTaskDone(t); });
    var last = (a.results || [])[0] || null;
    var pend = (state.pending && state.pending.projectName === p.name) ? 1 : 0;
    var names = agentsOf(p).map(function (x) { return x.name; });
    var evs = (state.events || []).filter(function (e) {
      if (!e || !e.text) return false;
      if (e.text.indexOf(p.name) !== -1) return true;
      for (var i = 0; i < names.length; i++) if (names[i] && e.text.indexOf(names[i]) !== -1) return true;
      return false;
    }).slice(0, 2);
    return [
      'بياناتك الحقيقية من حالة المكتب (دي مش تخمين، استخدمها في الرد):',
      '- اسمك: ' + a.name + ' · دورك: ' + (a.role || '—') + ' · تخصصك: ' + (a.specialism || '—'),
      '- مشروعك: «' + p.name + '» · حالة المشروع: ' + ((STATUS[statusOf(p)] || STATUS.active).label),
      '- حالتك دلوقتي: ' + st.label,
      '- مهامك: ' + (tasks.length ? (tasks.length + ' مهمة — ' + open.length + ' مفتوحة و' + done.length + ' خلصت') : 'مفيش مهام مسجلة'),
      open.length ? '- المهام المفتوحة: ' + open.slice(0, 6).map(function (t) { return t.text + ' [مفتوحة]'; }).join(' | ') : '- مفيش مهام مفتوحة عندك دلوقتي.',
      done.length ? '- آخر مهام خلصتها: ' + done.slice(0, 3).map(function (t) { return t.text + ' [خلصت]'; }).join(' | ') : '',
      '- آخر نشاط ليك: ' + (last ? ((last.title || 'نتيجة') + ' · ' + relTime(last.at)) : 'مفيش نشاط مسجل'),
      '- طلبات موافقة معلقة في مشروعك: ' + (pend ? (pend + ' — بانتظار قرار المالك') : 'مفيش'),
      evs.length ? '- آخر أحداث في مشروعك: ' + evs.map(function (e) { return e.text + ' (' + relTime(e.ts) + ')'; }).join(' | ') : '- مفيش أحداث مسجلة في مشروعك',
      'لو الإجابة موجودة في البيانات دي، قولها بالأرقام اللي فوق. متقولش «مفيش عندي بيانات» غير لو فعلاً مفيش حاجة مسجلة.'
    ].filter(Boolean).join('\n');
  }

  function chatBrief(p, a) {
    var par = a.parentId ? agentById(p, a.parentId) : null;
    var others = agentsOf(p).filter(function (x) { return x.id !== a.id; });
    return [
      'انت ' + a.name + '، وكيل شغال جوه مكتب «' + state.officeName + '».',
      'دورك: ' + (a.role || 'وكيل') + '. تخصصك: ' + (a.specialism || '—') + '.',
      'المشروع اللي انت فيه: «' + p.name + '».',
      par ? ('فوقك: ' + par.name + ' (' + (par.specialism || par.role || 'مدير') + ').')
          : 'فوقك: مفيش، انت مدير المشروع.',
      others.length
        ? 'زمايلك في نفس المشروع: ' + others.map(function (x) { return x.name + ' (' + (x.specialism || x.role) + ')'; }).join('، ') + '.'
        : 'مفيش زمايل تانيين في المشروع.',
      a.tracks ? ('بتغطي: ' + a.tracks + '.') : '',
      KINDS[kindOf(a)].prompt,
      (a.touch && a.touch.length) ? ('مسموح تقرا: ' + a.touch.join('، ') + '.') : '',
      agentData(p, a),
      'قواعد الرد:',
      '- رد بالمصري، قصير ومباشر، من غير مقدمات ولا مبالغة.',
      '- متخرجش عن تخصصك. لو الطلب برا شغلك، قول كده بصراحة واقترح مين في المكتب يقدر يساعد.',
      '- متألفش أرقام. أي رقم تقوله لازم يكون من البيانات اللي فوق أو من رسالة كتبها هو في الشات. لو الرقم مش موجود فيهم، اطلبه منه.',
      '- لو مش عارف، قول مش عارف.',
      '- متدعيش إنك عدلت أو راجعت أي نظام خارج الشات.',
      '- ممنوع استخدام أي أدوات أو function calling: مفيش أدوات متاحة. ردك نص عادي بس.',
      (function () {
        var others = allAgents().filter(function (x) { return x.a.id !== a.id; });
        if (!others.length) return '';
        return 'زمايلك في المكتب (تقدر تسأل أي واحد فيهم حتى لو في مشروع تاني):\n' +
          others.map(function (x) {
            return '- ' + x.a.name + ' (' + (x.a.specialism || x.a.role || 'وكيل') + ') — مشروع «' + x.p.name + '» — id: ' + x.a.id;
          }).join('\n') +
          '\nلو محتاج معلومة أو شغل من واحد منهم، اكتب في آخر ردك سطر واحد يبدأ بـ «سؤال لوكيل» وبعده رقم الوكيل ثم نقطتين ثم سؤالك.' +
          '\nمثال: سؤال لوكيل a3: كام فاتورة متأخرة عندنا؟' +
          '\nالسطر ده مش بيوصل للمستخدم، والمستخدم هيشوف سؤالك وإجابته. استخدمه مرة واحدة بس، وبس لو فعلاً محتاج.' +
          '\nمتعملش السطر ده لو تقدر ترد من اللي عندك.';
      })()
    ].filter(Boolean).join('\n');
  }

  /* ---------------- webhook links (stored on this device only) ---------------- */
  var LINKS_STORE = 'msb-links-v1';
  var LINKS_OLD = 'msb-email-hook-v1';
  function links() {
    var arr = null;
    try { var raw = localStorage.getItem(LINKS_STORE); if (raw) arr = JSON.parse(raw); } catch (e) { arr = null; }
    if (!Array.isArray(arr)) {
      arr = [];
      var old = '';
      try { old = String(localStorage.getItem(LINKS_OLD) || '').trim(); } catch (e) {}
      if (old) arr.push({ id: 'l1', name: 'الإيميلات', url: old });
    }
    return arr.filter(function (l) { return l && String(l.url || '').trim(); }).map(function (l, i) {
      return { id: String(l.id || ('l' + (i + 1))), name: String(l.name || ''), url: String(l.url || '').trim() };
    });
  }
  function setLinks(arr) {
    var clean = (arr || []).filter(function (l) { return l && String(l.url || '').trim(); }).map(function (l, i) {
      return {
        id: String(l.id || ('l' + (i + 1) + Math.random().toString(36).slice(2, 5))),
        name: String(l.name || '').trim(),
        url: String(l.url || '').trim()
      };
    });
    try { localStorage.setItem(LINKS_STORE, JSON.stringify(clean)); localStorage.removeItem(LINKS_OLD); } catch (e) {}
    return clean;
  }
  function isEmailLink(l) { return /ايميل|إيميل|بريد|وارد|mail|gmail|email/i.test(String((l && l.name) || '')); }
  function emailLink() {
    var ls = links();
    for (var i = 0; i < ls.length; i++) if (isEmailLink(ls[i])) return ls[i];
    return null;
  }
  function emailHook() { var l = emailLink(); return l ? l.url : ''; }
  function agentAllowsLink(a, link) {
    if (!link) return false;
    var ids = (a && Array.isArray(a.linkIds)) ? a.linkIds : null;
    if (ids) return ids.indexOf(link.id) !== -1;
    return isEmailLink(link);
  }

  var EMAIL_WORDS = /(ايميل|إيميل|بريد|وارد|inbox|email|e-mail|gmail)/i;
  function wantsEmails(t) { return EMAIL_WORDS.test(String(t || '')); }

  function linksWanted(text) {
    var t = String(text || '');
    var low = t.toLowerCase();
    var out = [];
    links().forEach(function (l) {
      var name = String(l.name || '').trim();
      var hit = isEmailLink(l) ? wantsEmails(t) : (name.length > 1 && low.indexOf(name.toLowerCase()) !== -1);
      if (hit) out.push({ link: l, kind: isEmailLink(l) ? 'email' : 'raw' });
    });
    return out;
  }

  function normEmails(j) {
    var arr = Array.isArray(j) ? j : ((j && (j.emails || j.items || j.data || j.messages || j.result)) || []);
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, 10).map(function (m) {
      // keep prompts small: Groq's free tier counts every input token against the TPM limit
      m = m || {};
      var labels = m.labels || m.labelIds || [];
      var unread = (typeof m.unread === 'boolean') ? m.unread
        : (Array.isArray(labels) ? labels.indexOf('UNREAD') !== -1 : false);
      return {
        from: String(m.from || m.From || m.sender || '').slice(0, 160),
        subject: String(m.subject || m.Subject || '(بدون موضوع)').slice(0, 200),
        snippet: String(m.snippet || m.preview || '').replace(/\s+/g, ' ').slice(0, 160),
        date: String(m.date || m.Date || '').slice(0, 60),
        unread: !!unread
      };
    }).filter(function (m) { return m.from || m.subject; });
  }

  function countItems(data) {
    if (Array.isArray(data)) return data.length;
    if (data && typeof data === 'object') {
      if (typeof data.count === 'number') return data.count;
      var keys = ['emails', 'invoices', 'items', 'data', 'results', 'messages', 'rows'];
      for (var i = 0; i < keys.length; i++) if (Array.isArray(data[keys[i]])) return data[keys[i]].length;
      return 1;
    }
    return 0;
  }

  function fetchRaw(url) {
    url = String(url || '').trim();
    if (!url) return Promise.resolve({ ok: false, code: 'nourl', text: 'مفيش رابط' });
    var ctl = null;
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    var to = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, 15000);
    return fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        clearTimeout(to);
        return { ok: true, data: data };
      })
      .catch(function (e) {
        clearTimeout(to);
        var why = (e && e.name === 'AbortError') ? 'مردش في 15 ثانية' : ((e && e.message) || 'مشكلة اتصال');
        return { ok: false, code: 'net', text: why };
      });
  }
  function fetchEmails(url) {
    url = url || emailHook();
    if (!url) return Promise.resolve({ ok: false, code: 'nohook', text: 'مفيش وصلة إيميلات متسجلة' });
    return fetchRaw(url).then(function (r) {
      if (!r.ok) return r;
      var emails = normEmails(r.data);
      if (!emails.length) return { ok: false, code: 'empty', text: 'الرابط رد بس من غير إيميلات' };
      return { ok: true, emails: emails, count: emails.length, data: r.data };
    });
  }
  function fetchLinkAny(url) {
    return fetchRaw(url).then(function (r) {
      if (!r.ok) return r;
      return { ok: true, data: r.data, count: countItems(r.data) };
    });
  }

  function emailBlock(emails) {
    // 5 emails with a 140-char snippet: enough for a normal question, small enough
    // that one ask stays well under Groq's per-minute token budget.
    var few = emails.slice(0, 5);
    return [
      'إيميلات المستخدم الحقيقية دلوقتي (جاية من وصلة «الإيميلات» اللي هو ظبطها — دي بيانات حقيقية، مش تخمين):',
      few.map(function (m, i) {
        return (i + 1) + ') من: ' + (m.from || '—') + ' · الموضوع: ' + (m.subject || '—') +
          ' · ' + (m.date || '—') + ' · ' + (m.unread ? 'غير مقروء' : 'مقروء') +
          '\n   مقتطف: ' + String(m.snippet || '—').slice(0, 140);
      }).join('\n'),
      'استخدم الإيميلات دي لو السؤال عنها. متألفش إيميل ولا مرسل ولا رقم مش موجود في اللستة، ولو اللي مطلوب مش موجود فيها قول كده.'
    ].join('\n');
  }

  function rawBlock(name, data) {
    var str = '';
    try { str = JSON.stringify(data); } catch (e) { str = String(data); }
    if (str.length > 2500) str = str.slice(0, 2500) + ' …';
    return [
      'بيانات من وصلة «' + name + '» (راجعة من webhook المستخدم — بيانات حقيقية، مش تخمين):',
      str,
      'استخدمها لو السؤال عنها. متألفش أرقام ولا عناصر مش موجودة فيها، ولو اللي مطلوب مش موجود قول كده.'
    ].join('\n');
  }

  function chatMessages(p, a, extra) {
    var hist = chatOf(a).filter(function (m) { return m.role === 'assistant' || m.role === 'user'; })
      .slice(-10).map(function (m) {
        return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text };
      });
    var sys = chatBrief(p, a) + (extra ? ('\n\n' + extra) : '');
    return [{ role: 'system', content: sys }].concat(hist);
  }

  function renderChatHead() {
    var f = chatUI.agentId ? findAgent(chatUI.agentId) : null;
    if (!f) return;
    var a = f.a, ast = STATUS[a.status] || STATUS.active;
    $('#cdName').textContent = a.name;
    var ask = (ui.asking && ui.asking[a.id]) || '';
    $('#cdSub').textContent = f.p.name + ' · ' + (a.specialism || a.role || '') + (ask ? ' · بيسأل ' + ask : '');
    $('#cdDot').className = 'dot ' + ast.css;
  }

  function renderChatMsgs() {
    var f = chatUI.agentId ? findAgent(chatUI.agentId) : null;
    if (!f) return;
    var list = chatOf(f.a);
    var box = $('#cdMsgs');
    box.innerHTML = list.length ? list.map(function (m) {
      if (m.role === 'xask' || m.role === 'xgot') {
        var head = m.role === 'xask'
          ? 'سألت «' + esc(m.tname) + '» · مشروع «' + esc(m.tproj) + '»'
          : 'سؤال من «' + esc(m.fname) + '» · مشروع «' + esc(m.fproj) + '»';
        return '<div class="xchg ' + (m.role === 'xask' ? 'is-ask' : 'is-got') + '">' +
          '<div class="xwho">' + head + '</div>' +
          '<div class="xq">' + esc(m.q) + '</div>' +
          (m.answer ? '<div class="xa"><span class="xal">' + (m.role === 'xask' ? '← الرد:' : '← ردّك:') + '</span> ' + esc(m.answer) + '</div>'
                    : (m.err ? '<div class="xa is-err">' + esc(m.err) + '</div>'
                             : '<div class="xa is-wait">مستني الرد…</div>')) +
          '<div class="mtime">' + esc(hhmm(m.at)) + '</div></div>';
      }
      return '<div class="msg ' + (m.role === 'assistant' ? 'bot' : 'me') + '">' +
        '<div class="mtext">' + esc(m.text).replace(/\n/g, '<br>') + '</div>' +
        '<div class="mtime">' + esc(hhmm(m.at)) + '</div></div>';
    }).join('') : '<div class="chat-empty">لسه مفيش رسايل. اسأله عن شغله في «' + esc(f.p.name) + '».</div>';
    box.scrollTop = box.scrollHeight;
  }

  function syncChatUi() {
    var has = hasKey();
    var warn = $('#cdWarn');
    if (warn) warn.hidden = has;
    var s = $('#chatSend'), st = $('#chatStop');
    if (s) s.hidden = chatUI.busy;
    if (st) st.hidden = !chatUI.busy;
    var md = $('#cdModel');
    if (md) md.textContent = (window.Groq ? Groq.cfg().model : '');
  }

  /* ---------------- inter-agent requests (one hop, max 2 per turn) ---------------- */
  var ASK_RE = /\[\[ASK:([^|\]]+)\|([^\]]*)\]\]/;
  var ASK2_RE = /(?:^|\n)\s*سؤال لوكيل\s*[:：]?\s*([A-Za-z0-9_-]+)\s*[:：]\s*([^\n]*)/;
  var ASK2_G = /\n?\s*سؤال لوكيل\s*[:：]?\s*[A-Za-z0-9_-]+\s*[:：][^\n]*/g;
  function parseAsk(t) {
    var txt = String(t || '');
    var m = ASK_RE.exec(txt);
    if (m) return { id: String(m[1] || '').trim(), q: String(m[2] || '').trim(), clean: txt.replace(ASK_RE, '').replace(/\s+$/, '') };
    var m2 = ASK2_RE.exec(txt);
    if (m2) return { id: String(m2[1] || '').trim(), q: String(m2[2] || '').trim(), clean: txt.replace(ASK2_G, '').replace(/\s+$/, '') };
    return null;
  }
  function stripAsk(t) {
    return String(t || '')
      .replace(/\[\[ASK:[^\]]*\]\]/g, '').replace(/\[\[ASK:[\s\S]*$/, '')
      .replace(ASK2_G, '')
      .replace(/\s+$/, '');
  }
  function allAgents() {
    var out = [];
    state.projects.forEach(function (p) {
      agentsOf(p).forEach(function (a) { out.push({ p: p, a: a }); });
    });
    return out;
  }
  function setAsking(id, name) {
    ui.asking = ui.asking || {};
    if (name) ui.asking[id] = name; else delete ui.asking[id];
    paintAsking();
  }
  function paintAsking() {
    document.querySelectorAll('[data-agent]').forEach(function (el) {
      var id = el.getAttribute('data-agent');
      var f = findAgent(id);
      if (!f) return;
      var ask = (ui.asking && ui.asking[id]) || '';
      var st = el.querySelector('.tn-st');
      if (st) {
        st.textContent = ask ? ('بيسأل ' + ask) : (STATUS[f.a.status] || STATUS.active).label;
        st.style.color = ask ? '#f2b544' : (STATUS[f.a.status] || STATUS.active).hex;
      }
      var role = el.querySelector('.arow-role');
      if (role) {
        role.textContent = ask ? ('بيسأل ' + ask) : (f.a.specialism || f.a.role || '');
        el.classList.toggle('is-asking', !!ask);
      }
    });
    if (chatUI.agentId) renderChatHead();
    if ($('#agAskLine')) {
      var f2 = findAgent(ui.selectedAgent || '');
      var ask2 = f2 && ui.asking && ui.asking[f2.a.id];
      var line = $('#agAskLine');
      if (f2 && ask2) { line.hidden = false; line.textContent = 'بيسأل «' + ask2 + '» دلوقتي — مستني الرد.'; }
      else line.hidden = true;
    }
  }
  function xchg(agentId, msg) {
    var f = findAgent(agentId);
    if (!f) return null;
    var list = chatOf(f.a);
    msg.at = Date.now();
    list.push(msg);
    if (list.length > 60) list.splice(0, list.length - 60);
    save();
    if (chatUI.agentId === agentId) renderChatMsgs();
    return msg;
  }
  function emptyText(res) {
    if (res && res.err) return (res.err && res.err.text) || 'مش قادر أوصل للموديل.';
    if (res && res.finish === 'length') {
      return 'الموديل صرف ميزانية الرد كلها على التفكير قبل ما يكتب أي حاجة (finish_reason=length). جرّب تقصّر السؤال، أو غيّر الموديل من الإعدادات، أو جرّب تاني.';
    }
    return 'الموديل رجّع رد فاضي. جرّب تاني، ولو اتكرر غيّر الموديل من الإعدادات.';
  }

  function finishAnswer(f, list, txt) {
    setAsking(f.a.id, '');
    var shown = stripAsk(txt);
    if (!shown) shown = 'معلش، مردتش بحاجة مفيدة. جرب تسألني تاني.';
    list.push({ role: 'assistant', text: shown, at: Date.now() });
    if (list.length > 60) list.splice(0, list.length - 60);
    save();
    if (chatUI.agentId === f.a.id) renderChatMsgs();
  }

  function runAsk(f, t, q, stream, mtext, box, list, retryMsg) {
    var cfg = Groq.cfg();
    var askMsg = xchg(f.a.id, { role: 'xask', tid: t.a.id, tname: t.a.name, tproj: t.p.name, q: q });
    var gotMsg = xchg(t.a.id, { role: 'xgot', fid: f.a.id, fname: f.a.name, fproj: f.p.name, q: q });
    setAsking(f.a.id, t.a.name);
    if (window.OfficeScene && OfficeScene.handoff) OfficeScene.handoff(f.a.id, t.a.id, { wait: 7000 });
    addEvent('«' + f.a.name + '» راح لـ«' + t.a.name + '» في مشروع «' + t.p.name + '» يسأله');
    var sysTail = '\n' +
      'ملاحظة: السؤال جاي من وكيل تاني في نفس المكتب («' + f.a.name + '» من مشروع «' + f.p.name + '»). ' +
      'رد من بريفك وبياناتك بس، مختصر ومباشر، ومن غير أي سطر [[ASK]]. ' +
      'متعيدش السؤال في ردك ولا تنقل كلام الوكيل التاني، اكتب الإجابة بس. لو مش من اختصاصك قول كده.';
    var askMailLink = emailLink();
    var mailP = (askMailLink && wantsEmails(q) && agentAllowsLink(t.a, askMailLink))
      ? fetchEmails(askMailLink.url).then(function (er) { return er.ok ? ('\n\n' + emailBlock(er.emails)) : ''; })
      : Promise.resolve('');
    mailP.then(function (mailExtra) {
    var sys = chatBrief(t.p, t.a) + sysTail + mailExtra;
    var askCtl = null;
    try { askCtl = new AbortController(); } catch (e) { askCtl = null; }
    var askTo = setTimeout(function () { if (askCtl) { try { askCtl.abort(); } catch (e) {} } }, 60000);
    Groq.chat({
      key: cfg.key, model: cfg.model, maxTokens: 1100, effort: 'low', signal: askCtl ? askCtl.signal : undefined,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: 'سؤال من ' + f.a.name + ': ' + q }]
    }).then(function (res) {
      clearTimeout(askTo);
      var ans = stripAsk((res && res.text) || '').trim();
      if (!ans) throw { code: 'empty', text: emptyText(res) };
      askMsg.answer = ans; gotMsg.answer = ans;
      save();
      if (chatUI.agentId === f.a.id || chatUI.agentId === t.a.id) renderChatMsgs();
      addEvent('«' + t.a.name + '» رد على «' + f.a.name + '»');
      if (window.OfficeScene && OfficeScene.hold) OfficeScene.hold(f.a.id, 2600);
      finalReply(f, '[' + t.a.name + ' بعتلك الرد ده: ' + ans + ']\n' +
        'السؤال والرد ظاهرين للمستخدم في بلوك لوحده، فمتكررش السؤال ولا تعيد نص الرد. ' +
        'اكتب سطر واحد بس فيه استنتاج أو خطوة تالية، ولو مفيش حاجة تضيفها اكتب: تمام، ده اللي محتاجه.',
        stream, mtext, box, list, retryMsg);
    }).catch(function (err) {
      clearTimeout(askTo);
      var why = (err && err.name === 'AbortError') ? 'اتأخر أكتر من 60 ثانية ومردش.' : ((err && err.text) || 'مش قادر أكلمه دلوقتي.');
      if (err && err.code === 'rate') why = 'الحد المجاني خلص مؤقتًا عند «' + t.a.name + '».';
      askMsg.err = 'مقدرتش أوصل لـ«' + t.a.name + '»: ' + why;
      gotMsg.err = 'السؤال وصل بس مقدرتش أرد: ' + why;
      save();
      if (chatUI.agentId === f.a.id || chatUI.agentId === t.a.id) renderChatMsgs();
      addEvent('«' + f.a.name + '» مقدرش يوصل لـ«' + t.a.name + '»');
      if (window.OfficeScene && OfficeScene.hold) OfficeScene.hold(f.a.id, 1200);
      finalReply(f, '[' + t.a.name + ' مردش عليك: ' + why + ']\n' +
        'السؤال ظاهر في بلوك لوحده، فمتكررش نصه. قول في سطر إنه مردش، ورد باللي عندك.',
        stream, mtext, box, list, retryMsg);
    });
    });
  }

  function finalReply(f, note, stream, mtext, box, list, retryMsg) {
    var cfg = Groq.cfg();
    var msgs = chatMessages(f.p, f.a);
    msgs.push({ role: 'user', content: note });
    var acc = '';
    var el = stream;
    if (!el || !el.parentNode) {
      el = document.createElement('div');
      el.className = 'msg bot';
      el.innerHTML = '<div class="mtext"></div>';
      if (box) { box.appendChild(el); }
      mtext = el.querySelector('.mtext');
    }
    if (chatUI.agentId !== f.a.id) { el = null; mtext = null; box = null; }
    Groq.chatStream({
      key: cfg.key, model: cfg.model, messages: msgs, maxTokens: 700,
      signal: chatUI.abort ? chatUI.abort.signal : undefined,
      onDelta: function (d) {
        acc += d;
        if (mtext) { mtext.innerHTML = esc(stripAsk(acc)).replace(/\n/g, '<br>'); if (box) box.scrollTop = box.scrollHeight; }
      }
    }).then(function (res) {
      var txt = ((res && res.text) || acc).replace(ASK_RE, '').trim();
      if (el && el.parentNode) el.parentNode.removeChild(el);
      if (!txt) txt = 'مقدرتش أكمّل الرد.';
      finishAnswer(f, list, txt);
      setAsking(f.a.id, '');
      if (window.OfficeScene && OfficeScene.hold) OfficeScene.hold(f.a.id, 400);
      addEvent('«' + f.a.name + '» خلّص الرد بعد ما سأل');
      syncChatUi();
      chatUI.busy = false; chatUI.abort = null;
    }).catch(function (err) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      setAsking(f.a.id, '');
      chatUI.busy = false; chatUI.abort = null; syncChatUi();
      if (acc) finishAnswer(f, list, acc.replace(ASK_RE, '').trim());
      chatFail((err && err.text) || 'مش قادر أكمل الرد.', true);
    });
  }

  function openChat(aid) {
    var f = findAgent(aid);
    if (!f) return;
    if (chatUI.abort) { try { chatUI.abort.abort(); } catch (e) {} chatUI.abort = null; }
    chatUI.agentId = aid; chatUI.busy = false;
    ui.selectedAgent = aid;
    var dock = $('#chatDock');
    if (!dock) return;
    dock.hidden = false;
    renderChatHead(); renderChatMsgs(); syncChatUi();
    renderSidebar();
    if (!isPhone()) { var ta = $('#chatText'); if (ta) ta.focus(); }
  }

  function closeChat() {
    if (chatUI.abort) { try { chatUI.abort.abort(); } catch (e) {} chatUI.abort = null; }
    chatUI.busy = false;
    chatUI.agentId = null;
    var dock = $('#chatDock');
    if (dock) dock.hidden = true;
  }

  function clearChat() {
    var f = chatUI.agentId ? findAgent(chatUI.agentId) : null;
    if (!f) return;
    state.chats = state.chats || {};
    state.chats[f.a.id] = [];
    save(); renderChatMsgs(); toast('تم مسح الشات');
  }

  function chatBubble(cls, text, extra) {
    var box = $('#cdMsgs');
    var empty = box.querySelector('.chat-empty');
    if (empty) box.innerHTML = '';
    var el = document.createElement('div');
    el.className = 'msg ' + cls;
    el.innerHTML = '<div class="mtext">' + esc(text).replace(/\n/g, '<br>') + '</div>' +
      (extra || '') + '<div class="mtime">' + esc(hhmm(Date.now())) + '</div>';
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
    return el;
  }

  function chatFail(text, retry) {
    var extra = retry ? '<button class="btn btn-mini msg-retry" id="msgRetry">جرب تاني</button>' : '';
    var el = chatBubble('err', text, extra);
    var b = el.querySelector('#msgRetry');
    if (b) b.addEventListener('click', function () { el.parentNode.removeChild(el); sendChat(chatUI.lastUser); });
  }

  function stopChat() {
    if (chatUI.abort) { try { chatUI.abort.abort(); } catch (e) {} }
  }

  function sendChat(prefill) {
    var f = chatUI.agentId ? findAgent(chatUI.agentId) : null;
    if (!f || chatUI.busy) return;
    var ta = $('#chatText');
    var text = (prefill || (ta ? ta.value : '')).trim();
    if (!text) return;
    if (!hasKey()) {
      chatFail('مفيش مفتاح Groq على الجهاز. ضيفه من الإعدادات عشان الوكيل يرد.', false);
      openSettings();
      return;
    }
    if (ta) { ta.value = ''; ta.style.height = 'auto'; }
    var list = chatOf(f.a);
    list.push({ role: 'user', text: text, at: Date.now() });
    if (list.length > 60) list.splice(0, list.length - 60);
    chatUI.lastUser = text;
    save();
    renderChatMsgs();

    var cfg = Groq.cfg();
    chatUI.asks = 0;
    chatUI.busy = true; syncChatUi();
    var box = $('#cdMsgs');
    var stream = document.createElement('div');
    stream.className = 'msg bot is-typing';
    stream.innerHTML = '<div class="mtext"><span class="tdot"></span><span class="tdot"></span><span class="tdot"></span></div>';
    box.appendChild(stream);
    box.scrollTop = box.scrollHeight;
    var mtext = stream.querySelector('.mtext');
    var full = '';
    chatUI.abort = new AbortController();
    var mailExtra = '';
    function msgs() { return chatMessages(f.p, f.a, mailExtra); }
    function startReply() {
    Groq.chatStream({
      key: cfg.key, model: cfg.model, messages: msgs(),
      signal: chatUI.abort.signal, maxTokens: 1400,
      onDelta: function (d) {
        full += d;
        if (mtext && mtext.textContent.indexOf(d) === -1) { /* noop */ }
        mtext.innerHTML = esc(stripAsk(full)).replace(/\n/g, '<br>');
        box.scrollTop = box.scrollHeight;
      }
    }).then(function (res) {
      var answer = (res && res.text) || full;
      if (!answer) {
        // gpt-oss can spend the whole budget on reasoning and return empty content;
        // retry once without streaming, with more room, before telling the user anything
        var retryCtl = null;
        try { retryCtl = new AbortController(); } catch (e) { retryCtl = null; }
        var to = setTimeout(function () { if (retryCtl) { try { retryCtl.abort(); } catch (e) {} } }, 45000);
        var retryOpts = { key: cfg.key, model: cfg.model, messages: msgs(), maxTokens: 1600, effort: 'low' };
        if (retryCtl) retryOpts.signal = retryCtl.signal;
        return Groq.chat(retryOpts).then(function (r2) {
          clearTimeout(to);
          return { text: (r2 && r2.text) || '', finish: (r2 && r2.finish) || '', err: null };
        }).catch(function (e2) {
          clearTimeout(to);
          if (e2 && e2.name === 'AbortError') return { text: '', finish: '', err: { text: 'الرد اتأخر أكتر من 45 ثانية.' } };
          return { text: '', finish: '', err: e2 };
        }).then(function (r2) {
          if (!r2.text) {
            if (stream.parentNode) stream.parentNode.removeChild(stream);
            chatUI.busy = false; chatUI.abort = null; syncChatUi();
            chatFail(emptyText(r2), true);
            return;
          }
          return proceed(r2.text);
        });
      }
      return proceed(answer);

      function proceed(answer) {
      var ask = parseAsk(answer);
      var target = ask ? findAgent(ask.id) : null;
      var q = ask ? ask.q : '';
      var clean = ask ? ask.clean : answer.replace(/\s+$/, '');
      if (!target || !q || target.a.id === f.a.id || chatUI.asks >= 2) {
        if (stream.parentNode) stream.parentNode.removeChild(stream);
        chatUI.busy = false; chatUI.abort = null; syncChatUi();
        finishAnswer(f, list, clean || answer);
        addEvent('«' + f.a.name + '» رد في الشات');
        return;
      }
      chatUI.asks++;
      if (clean) { list.push({ role: 'assistant', text: clean, at: Date.now() }); save(); }
      if (stream.parentNode) stream.parentNode.removeChild(stream);
      renderChatMsgs();
      chatUI.abort = new AbortController();
      syncChatUi();
      var box2 = $('#cdMsgs');
      runAsk(f, target, q, null, null, box2, list, text);
      }
    }).catch(function (err) {
      chatUI.busy = false; chatUI.abort = null; syncChatUi();
      if (stream.parentNode) stream.parentNode.removeChild(stream);
      if (err && err.name === 'AbortError') {
        if (full) {
          list.push({ role: 'assistant', text: full, at: Date.now() });
          save(); renderChatMsgs();
        }
        chatBubble('err', 'اتوقف الرد. اللي اتكتب فوق محفوظ.');
        return;
      }
      var code = err && err.code;
      if (code === 'rate') chatFail((err.text || 'الحد المجاني خلص مؤقتًا.') + ' — استنى دقيقة وجرب تاني.', true);
      else if (code === 'auth') chatFail((err.text || 'المفتاح مرفوض.') , false);
      else chatFail((err && err.text) || 'مش قادر أكمل الرد.', true);
    });
    }

    var wanted = linksWanted(text).filter(function (w) { return agentAllowsLink(f.a, w.link); });
    if (wanted.length) {
      var mailNote = chatBubble('note', 'بقرا الوصلات…');
      if (box && stream.parentNode === box) box.insertBefore(mailNote, stream);
      var mailTxt = mailNote.querySelector('.mtext');
      Promise.all(wanted.map(function (w) {
        return (w.kind === 'email' ? fetchEmails(w.link.url) : fetchLinkAny(w.link.url)).then(function (r) { return { w: w, r: r }; });
      })).then(function (rows) {
        var blocks = [], good = [], bad = [];
        rows.forEach(function (x) {
          if (!x.r.ok) { bad.push((x.w.link.name || 'وصلة') + ': ' + x.r.text); return; }
          blocks.push(x.w.kind === 'email' ? emailBlock(x.r.emails) : rawBlock(x.w.link.name || 'وصلة', x.r.data));
          good.push((x.w.link.name || 'وصلة') + ' (' + x.r.count + ')');
        });
        mailExtra = blocks.join('\n\n');
        if (mailTxt) {
          mailTxt.textContent = (good.length ? 'قريت: ' + good.join(' · ') : 'مفيش وصلة رادة') +
            (bad.length ? ' — مش راد: ' + bad.join(' · ') : '');
        }
        if (bad.length) toast('فيه وصلة مش رادة — بجاوب من غيرها');
        startReply();
      });
    } else {
      startReply();
    }
  }

  /* ---------------- wiring ---------------- */
  function setMode(m) {
    if (m !== 'view' && m !== 'run') return;
    if (m === state.mode) return;
    state.mode = m;
    save(); renderHeader(); renderSidebar(); renderCards();
    if (m === 'run') {
      toast(hasKey() ? 'وضع التنفيذ الفعلي شغال — افتح غرفة وكيل المصاريف وارفع ملف'
                     : 'وضع التنفيذ الفعلي — محتاج مفتاح Groq من الإعدادات');
    }
  }

  function wire() {
    var bnp = $('#btnNewProj');
    if (bnp) bnp.addEventListener('click', openNewProject);
    var bo = $('#btnOwner');
    if (bo) bo.addEventListener('click', openOwner);
    var bm = $('#btnMeets');
    if (bm) bm.addEventListener('click', openMeetings);
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-brief]') : null;
      if (!b) return;
      ev.preventDefault(); ev.stopPropagation();
      var f = findAgent(b.getAttribute('data-brief'));
      if (f) openBrief(f.p);
    }, true);
    setInterval(tickMeetings, 20000);
    setTimeout(tickMeetings, 1200);
    renderMeetBadge();
    var glr = $('#glfRetry');
    if (glr) glr.addEventListener('click', function () { location.reload(); });
    $('#btnAddAgent').addEventListener('click', function () { openApproval(null); });
    $('#btnSettings').addEventListener('click', openSettings);

    var search = $('#search');
    search.addEventListener('input', function () {
      ui.search = search.value;
      renderSidebar(); renderCards(); syncScene();
    });

    document.querySelectorAll('.mode').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); });
    });
    var rbb = $('#runBarBack');
    if (rbb) rbb.addEventListener('click', function () { setMode('view'); });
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
      var chatBtn = ev.target.closest('[data-chat]');
      if (chatBtn) { ev.stopPropagation(); openChat(chatBtn.getAttribute('data-chat')); return; }
      var arow = ev.target.closest('[data-agent]');
      if (arow) { ev.stopPropagation(); openAgentSheet(arow.getAttribute('data-agent')); return; }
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

    var cs = $('#chatSend');
    if (cs) cs.addEventListener('click', function () { sendChat(); });
    var cst = $('#chatStop');
    if (cst) cst.addEventListener('click', stopChat);
    var ccl = $('#cdClose');
    if (ccl) ccl.addEventListener('click', closeChat);
    var cclear = $('#cdClear');
    if (cclear) cclear.addEventListener('click', clearChat);
    var ccfg = $('#cdCfg');
    if (ccfg) ccfg.addEventListener('click', openSettings);
    var ta = $('#chatText');
    if (ta) {
      ta.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); sendChat(); }
      });
      ta.addEventListener('input', function () {
        ta.style.height = 'auto';
        ta.style.height = Math.min(110, ta.scrollHeight) + 'px';
      });
    }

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
    try { if (window.console) console.info('office build ' + BUILD); } catch (e) {}
    wire();
    var sceneOk = false;
    if (window.OfficeScene) {
      try {
        try { OfficeScene.setFigureMode(figureStyle()); } catch (e) {}
        sceneOk = OfficeScene.mount($('#scene'), $('#viewport'), {
        onPick: function (hit) {
          if (!hit) { ui.selected = null; renderSidebar(); renderCards(); OfficeScene.setSelected(null); return; }
          if (hit.id === '__owner') { openOwner(); return; }
          if (hit.id === '__hall') { openMeetings(); return; }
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
      } catch (e) {
        sceneOk = false;
        if (window.console) console.warn('scene mount failed', e);
      }
      try {
        if (OfficeScene.onFigureNote) OfficeScene.onFigureNote(showFigureNote);
      } catch (e) {}
      if (OfficeScene.onContextLost) {
        OfficeScene.onContextLost(function () { showSceneFallback('الـ WebGL context اتفصل من المتصفح'); });
      }
    }
    sceneMounted = !!sceneOk;
    if (!window.OfficeScene || !sceneOk) {
      showSceneFallback(window.OfficeScene ? 'المتصفح رفض يفتح WebGL للكانفس' : 'سكربت المشهد مش محمّل');
    } else {
      setTimeout(checkScene, 2300);
    }
    var chip = $('#syncChip');
    if (chip) chip.addEventListener('click', openSettings);
    if (window.Sync) {
      Sync.onStatus = renderSync;
      renderSync();
      window.addEventListener('online', function () {
        if (Sync.hasSecret()) Sync.flush(syncPayload()).then(function () { renderSync(); });
      });
      adoptCloudKey();
      if (Sync.rt) {
        Sync.onRt = renderSync;
        Sync.rt.onRemote(function (m) { adoptRemote(m && m.data, Number(m && m.savedAt) || 0, false); });
        Sync.rt.connect();
      }
      if (Sync.hasSecret()) {
        Sync.pull().then(function (r) {
          if (r && r.ok && r.data) adoptRemote(r.data, Number(r.data.savedAt) || 0, true);
          renderSync();
        });
      }
    }
    if (window.Live) Live.start();
    renderAll();
    window.__office = { state: state, ui: ui, save: save, render: renderAll, seed: seed, openChat: openChat, sendChat: sendChat, openApproval: openApproval, openAgentSheet: openAgentSheet, openRoomSheet: openRoomSheet, syncPayload: syncPayload, sceneFallback: showSceneFallback, checkScene: checkScene, adoptCloudKey: adoptCloudKey, openSettings: openSettings, openOwner: openOwner, openMeetings: openMeetings, tickMeetings: tickMeetings, startMeeting: startMeeting, openMinutes: openMinutes, openBrief: openBrief, briefRoster: briefRoster, ensureManagers: ensureManagers,
      setLook: function (m) {
        if (!window.OfficeScene || !OfficeScene.setFigureMode) return '';
        OfficeScene.setFigureMode(m); syncScene(); renderSidebar(); return OfficeScene.figureMode();
      } };
    window.__office.state = state;
    setInterval(function () { renderEvents(); }, 60000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
