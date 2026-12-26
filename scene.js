/* Mohamed Saied Businesses — isometric 3D office (Three.js, no build step) */
(function () {
  'use strict';

  var THREE = window.THREE;
  if (!THREE) { window.OfficeScene = null; return; }

  var S = 4.4;      // room size
  var G = 1.45;     // gap between rooms
  var WALL_H = 3.0;
  var CARD_Y = 3.55;

  var STATUS_HEX = { active: 0x38d6b6, waiting: 0xf2b544, done: 0x43d97f, paused: 0x8a97ae };

  var R = {
    canvas: null, viewport: null, renderer: null, scene: null, camera: null, world: null,
    slots: [], pickables: [], cards: {}, sig: '', selected: null, dim: [], hovered: null,
    yaw: 0, zoom: 1, cols: 2, rows: 2, W: 0, D: 0,
    target: new THREE.Vector3(0, 0.45, 0), goal: { x: 0, z: 0 }, zoomGoal: 1, hh: 0, hhGoal: 0, vShift: 0, vShiftGoal: 0,
    rect: { width: 1, height: 1 }, onPick: null, reduce: false, ready: false,
    clock: 0, last: 0, isMobile: false, dirY: 1.34, actors: {}, actorsLayer: null,
    onContextLost: null, diag: { error: null, frames: 0, lastFrame: 0, lost: false, lostAt: 0, restored: 0, glError: null, checked: false }
  };

  /* ---------------- material / geometry helpers ---------------- */
  function mat(color, opts) {
    var o = { color: color, roughness: 0.82, metalness: 0.12 };
    if (opts) for (var k in opts) o[k] = opts[k];
    return new THREE.MeshStandardMaterial(o);
  }
  function box(w, h, d, m) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); }

  /* soft pool of light on the floor, one canvas per accent colour */
  var POOL_CACHE = {};
  function lightPool(accent) {
    var key = accent >>> 0;
    if (POOL_CACHE[key]) return POOL_CACHE[key];
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var g = c.getContext('2d');
    var col = new THREE.Color(accent);
    var rg = g.createRadialGradient(128, 128, 6, 128, 128, 128);
    rg.addColorStop(0, 'rgba(' + Math.round(col.r * 255) + ',' + Math.round(col.g * 255) + ',' + Math.round(col.b * 255) + ',0.55)');
    rg.addColorStop(0.45, 'rgba(90,140,210,0.10)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    POOL_CACHE[key] = tex;
    return tex;
  }

  /* ---------------- walking agents ---------------- */
  function actorFor(id, unit, side, seed) {
    return {
      id: id, avatar: unit.avatar, body: unit.body, head: unit.head, arm: unit.arm,
      legs: unit.legs || null, legHinge: !!(unit.legs && unit.legs.userData && unit.legs.userData.hinge),
      baseY: unit.seatY || 0, status: unit.status || 'active',
      deskX: unit.deskX, deskZ: unit.deskZ,
      homeX: unit.homeX, homeZ: unit.homeZ,
      x: unit.homeX, z: unit.homeZ,
      side: side, scale: unit.scale || 1, roomId: unit.roomId || null,
      queue: [], state: 'idle', timer: 0, speed: 1.55, walkPhase: seed * 1.3, activity: 'idle'
    };
  }

  /* ---- walking: floor plan + A* so agents never cut through desks or walls ---- */
  function obstacles() {
    var obs = [];
    R.slots.forEach(function (s) {
      var hx = s.hw || S / 2, hz = s.hd || S / 2;
      obs.push({ x0: s.wx - hx - 0.26, x1: s.wx - hx + 0.14, z0: s.wz - hz - 0.26, z1: s.wz + hz + 0.26 });
      obs.push({ x0: s.wx - hx - 0.26, x1: s.wx + hx + 0.26, z0: s.wz - hz - 0.26, z1: s.wz - hz + 0.14 });
      (s.desks || []).forEach(function (d) {
        obs.push({
          x0: d.x - d.w / 2 - 0.20, x1: d.x + d.w / 2 + 0.20,
          z0: d.z - d.d / 2 - 0.06, z1: d.z + d.d / 2 + 0.22
        });
      });
    });
    return obs;
  }

  function hit(x, z, obs) {
    for (var i = 0; i < obs.length; i++) {
      var o = obs[i];
      if (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) return true;
    }
    return false;
  }

  function findPath(sx, sz, gx, gz) {
    var obs = obstacles();
    var CS = 0.2, PAD = 1.9;
    var minX = -R.W / 2 - PAD, minZ = -R.D / 2 - PAD;
    var nx = Math.ceil((R.W + PAD * 2) / CS), nz = Math.ceil((R.D + PAD * 2) / CS);
    function ci(x, lim) { return Math.max(0, Math.min(lim - 1, Math.round((x - (lim === nx ? minX : minZ)) / CS))); }
    function ix(i) { return minX + i * CS; }
    function iz(j) { return minZ + j * CS; }
    var si = ci(sx, nx), sj = ci(sz, nz), gi = ci(gx, nx), gj = ci(gz, nz);
    var key = function (i, j) { return i * 1000 + j; };
    var start = key(si, sj), goal = key(gi, gj);
    var gScore = {}, came = {}, openKeys = [start], inOpen = {}, closed = {};
    gScore[start] = 0; inOpen[start] = true;
    var guard = 0;
    while (openKeys.length && guard++ < 9000) {
      var bi = 0, bf = Infinity;
      for (var k = 0; k < openKeys.length; k++) {
        var kk = openKeys[k], i0 = Math.floor(kk / 1000), j0 = kk % 1000;
        var f = gScore[kk] + Math.abs(i0 - gi) + Math.abs(j0 - gj);
        if (f < bf) { bf = f; bi = k; }
      }
      var cur = openKeys.splice(bi, 1)[0];
      inOpen[cur] = false; closed[cur] = true;
      if (cur === goal) break;
      var ci2 = Math.floor(cur / 1000), cj2 = cur % 1000;
      for (var d = 0; d < 8; d++) {
        var dx = [1, -1, 0, 0, 1, 1, -1, -1][d], dz = [0, 0, 1, -1, 1, -1, 1, -1][d];
        var ni = ci2 + dx, nj = cj2 + dz;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
        var nk = key(ni, nj);
        if (closed[nk]) continue;
        if (hit(ix(ni), iz(nj), obs) && nk !== goal && nk !== start) continue;
        if (dx && dz && (hit(ix(ni), iz(cj2), obs) || hit(ix(ci2), iz(nj), obs))) continue;
        var cost = gScore[cur] + (dx && dz ? 1.42 : 1);
        if (gScore[nk] === undefined || cost < gScore[nk]) {
          gScore[nk] = cost; came[nk] = cur;
          if (!inOpen[nk]) { openKeys.push(nk); inOpen[nk] = true; }
        }
      }
    }
    if (came[goal] === undefined && goal !== start) return null;
    var path = [], cur2 = goal, safety = 0;
    while (cur2 !== undefined && cur2 !== start && safety++ < 6000) {
      path.push({ x: ix(Math.floor(cur2 / 1000)), z: iz(cur2 % 1000) });
      cur2 = came[cur2];
    }
    path.reverse();
    // smooth: keep only the points needed to stay clear of obstacles
    var out = [], anchor = { x: sx, z: sz }, i2 = 0;
    while (i2 < path.length) {
      var far = i2;
      for (var j2 = path.length - 1; j2 > i2; j2--) {
        var clear = true;
        var ddx = path[j2].x - anchor.x, ddz = path[j2].z - anchor.z;
        var len = Math.sqrt(ddx * ddx + ddz * ddz), steps = Math.ceil(len / 0.14);
        for (var t2 = 1; t2 <= steps; t2++) {
          if (hit(anchor.x + ddx * t2 / steps, anchor.z + ddz * t2 / steps, obs)) { clear = false; break; }
        }
        if (clear) { far = j2; break; }
      }
      out.push(path[far]); anchor = path[far]; i2 = far + 1;
    }
    return out;
  }

  /* ---------------- agent figures: 3 looks × 4 types ---------------- */
  var FIG = { mode: 'real', note: '', hardFallback: false, onNote: null };
  /* what is actually drawn: a device-level fallback keeps the light figures even if "real" is picked */
  function figMode() { return (FIG.mode === 'real' && FIG.hardFallback) ? 'figures' : FIG.mode; }
  var LOOK_KEYS = ['man', 'young', 'woman', 'youngWoman'];
  var LOOK_LABEL = { man: 'راجل', young: 'شاب', woman: 'سيدة', youngWoman: 'شابة' };
  var LOOK_STYLE = {
    man:        { hs: 1.00, hair: 'short', skirt: false, hairColor: 0x24272f, skin: 0xe6d3bb },
    young:      { hs: 0.92, hair: 'short', skirt: false, hairColor: 0x1a1d24, skin: 0xefdec9 },
    woman:      { hs: 0.96, hair: 'long',  skirt: true,  hairColor: 0x3a2626, skin: 0xe3cdb2 },
    youngWoman: { hs: 0.89, hair: 'pony',  skirt: true,  hairColor: 0x2b2130, skin: 0xf0dfca }
  };
  var AGENT_COLORS = [0x4ad6c0, 0x5aa9ff, 0xf2b544, 0xd97cf0, 0x8ce08a, 0xff9a6b, 0x9fb0c9];
  function hexStr(n) { return '#' + ('000000' + (n >>> 0).toString(16)).slice(-6); }

  var _portraitCache = {};
  function portraitCanvas(look, accent) {
    var st = LOOK_STYLE[look] || LOOK_STYLE.man;
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var x = c.getContext('2d');
    var ring = hexStr(accent || 0x38d6b6);
    var skin = hexStr(st.skin);
    var hair = hexStr(st.hairColor);
    x.clearRect(0, 0, 128, 128);
    x.beginPath(); x.arc(64, 64, 60, 0, Math.PI * 2); x.closePath();
    x.fillStyle = '#101d29'; x.fill();
    x.lineWidth = 7; x.strokeStyle = ring; x.stroke();
    x.save();
    x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.clip();
    // shoulders
    x.fillStyle = ring;
    x.beginPath(); x.moveTo(14, 128); x.quadraticCurveTo(64, 74, 114, 128); x.closePath(); x.fill();
    // neck
    x.fillStyle = skin; x.fillRect(56, 82, 16, 18);
    // long hair behind the face
    if (st.hair !== 'short') {
      x.fillStyle = hair;
      x.beginPath(); x.ellipse(64, 66, 33, 40, 0, 0, Math.PI * 2); x.fill();
    }
    // head
    x.fillStyle = skin;
    x.beginPath(); x.ellipse(64, 62, 25, 29, 0, 0, Math.PI * 2); x.fill();
    // hair on top
    x.fillStyle = hair;
    if (st.hair === 'short') {
      x.beginPath(); x.ellipse(64, 46, 26, 18, 0, Math.PI, Math.PI * 2); x.fill();
      x.fillRect(38, 44, 52, 7);
    } else if (st.hair === 'long') {
      x.beginPath(); x.ellipse(64, 44, 27, 20, 0, Math.PI, Math.PI * 2); x.fill();
      x.beginPath(); x.moveTo(37, 52); x.quadraticCurveTo(34, 96, 40, 104); x.lineTo(48, 100); x.quadraticCurveTo(43, 74, 46, 52); x.fill();
      x.beginPath(); x.moveTo(91, 52); x.quadraticCurveTo(94, 96, 88, 104); x.lineTo(80, 100); x.quadraticCurveTo(85, 74, 82, 52); x.fill();
    } else {
      x.beginPath(); x.ellipse(64, 44, 26, 19, 0, Math.PI, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(96, 52, 12, 0, Math.PI * 2); x.fill();
    }
    // eyes + smile
    x.fillStyle = '#20262f';
    x.beginPath(); x.arc(55, 63, 3.1, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.arc(73, 63, 3.1, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#8a5a4e'; x.lineWidth = 2.4; x.lineCap = 'round';
    x.beginPath(); x.arc(64, 72, 7, 0.35 * Math.PI, 0.65 * Math.PI); x.stroke();
    x.restore();
    return c;
  }
  function portraitTexture(look, accent) {
    var key = look + ':' + accent;
    if (_portraitCache[key]) return _portraitCache[key];
    var t = new THREE.CanvasTexture(portraitCanvas(look, accent));
    t.needsUpdate = true;
    _portraitCache[key] = t;
    return t;
  }
  function portraitDataURL(look, accent) {
    try { return portraitCanvas(look, accent).toDataURL('image/png'); } catch (e) { return ''; }
  }


  /* ---------------- realistic figures (CC0 MakeHuman, Quaternius clips) ---------------- */
  /* who is looking: a phone loads one figure at a time, a weak device keeps the light ones */
  var DEV = (function () {
    var ua = navigator.userAgent || '';
    var narrow = false;
    try { narrow = window.matchMedia('(max-width: 760px)').matches; } catch (e) {}
    var phone = narrow || /Android|iPhone|iPod|Windows Phone/i.test(ua);
    var why = [];
    var mem = navigator.deviceMemory || 0;
    if (mem && mem <= 2) why.push('الذاكرة ' + mem + ' جيجا');
    var cores = navigator.hardwareConcurrency || 0;   // reported for diagnostics, not a downgrade reason
    var conn = navigator.connection || {};
    if (conn.saveData) why.push('توفير البيانات');
    if (/^(slow-)?2g$/.test(conn.effectiveType || '')) why.push('الشبكة ' + conn.effectiveType);
    return { phone: phone, weak: why.length > 0, why: why.join(' · '), mem: mem, cores: cores };
  })();

  var REAL = {
    figures: {}, clips: null, slots: [], pending: {}, failed: {}, want: {},
    lazy: false, booted: false, clipsTried: false, fallbackNote: '', hint: ''
  };
  var REAL_KEYS = ['man', 'young', 'woman', 'youngWoman'];
  function realKey(look) { return REAL_KEYS.indexOf(look) > -1 ? look : 'man'; }
  function realFile(key) { return 'assets/figures/' + String(key).toLowerCase() + '.glb'; }
  function realLoader() { return new THREE.GLTFLoader(); }

  /* one line of plain Arabic about what the figures are doing right now */
  function realSay(msg) {
    var next = msg || '';
    if (FIG.note === next) return;
    FIG.note = next;
    if (typeof FIG.onNote === 'function') { try { FIG.onNote(next); } catch (e) {} }
  }
  function realSayState() {
    var busy = false, k;
    for (k in REAL.pending) { if (REAL.pending[k]) busy = true; }
    realSay(REAL.fallbackNote || (busy ? 'بنجهّز المجسم الواقعي…' : REAL.hint));
  }
  function realClips() {
    if (REAL.clips || REAL.clipsTried) return;
    REAL.clipsTried = true;
    try {
      realLoader().load('assets/clips-ual.glb', function (c) { REAL.clips = c.animations || []; },
        undefined, function () { REAL.clips = []; });
    } catch (e) { REAL.clips = []; }
  }
  function realRequest(key) {
    key = realKey(key);
    if (REAL.figures[key] || REAL.pending[key] || REAL.failed[key]) return;
    REAL.pending[key] = true;
    realSayState();
    try {
      realLoader().load(realFile(key), function (g) {
        delete REAL.pending[key];
        REAL.figures[key] = g.scene;
        REAL.slots.forEach(function (rec) { if (rec.key === key) realMaterialize(rec); });
        realSayState();
      }, undefined, function () {
        delete REAL.pending[key];
        REAL.failed[key] = true;
        REAL.fallbackNote = 'المجسم الواقعي مش راضي يتحمّل على الشبكة دي، فبنعرض المجسمات الخفيفة.';
        realSayState();
      });
    } catch (e) {
      delete REAL.pending[key];
      REAL.failed[key] = true;
      REAL.fallbackNote = 'المتصفح مش قادر يحمّل المجسمات الواقعية، فبنعرض المجسمات الخفيفة.';
      realSayState();
    }
  }
  /* ask for these figures; a room asks for at most two so a phone never pulls the whole set */
  function realWant(keys) {
    (keys || []).slice(0, 2).forEach(function (k) { REAL.want[realKey(k)] = true; realRequest(k); });
  }
  function realFallback(msg) {
    REAL.fallbackNote = msg || '';
    if (!FIG.hardFallback) {
      FIG.hardFallback = true;
      R.sig = ''; R.shape = '';
    }
    realSayState();
  }
  function realBoot(gl2) {
    if (REAL.booted) return;
    REAL.booted = true;
    if (!THREE.GLTFLoader || !THREE.SkeletonUtils) {
      realFallback('مكتبة تحميل المجسمات مش محمّلة، فبنعرض المجسمات الخفيفة.');
      return;
    }
    if (DEV.weak || !gl2) {
      realFallback(DEV.weak
        ? 'الجهاز ده بيشغّل المجسمات الخفيفة عشان ' + DEV.why + '.'
        : 'المتصفح ده مش بيدعم WebGL2، فبنعرض المجسمات الخفيفة.');
      return;
    }
    REAL.lazy = DEV.phone;
    if (!REAL.lazy) { REAL_KEYS.forEach(function (k) { realRequest(k); }); realClips(); }
    else {
      /* a phone gets one figure at a time: say so once, then get out of the way */
      REAL.hint = 'المجسم الواقعي بيظهر للغرفة اللي بتفتحها. اضغط على أي غرفة.';
      realSayState();
      setTimeout(function () {
        REAL.hint = '';
        if (!REAL.fallbackNote && !Object.keys(REAL.pending).length) realSay('');
      }, 9000);
    }
  }
  function boneByName(root, re) { var hit = null; root.traverse(function (o) { if (!hit && o.isBone && re.test(o.name)) hit = o; }); return hit; }
  function seatReal(root) {
    var B = {};
    root.traverse(function (o) { if (o.isBone) B[o.name] = o; });
    var set = function (n, x, y, z) { var b = B[n]; if (!b) return; if (x != null) b.rotation.x = x; if (y != null) b.rotation.y = y; if (z != null) b.rotation.z = z; };
    /* seated at a desk: thighs level, shins down, feet flat under the desk,
       a working lean into the screen, upper arms hanging close, elbows bent, hands on the desk */
    set('thigh_l', 1.76); set('thigh_r', 1.76);
    set('calf_l', 1.55); set('calf_r', 1.55);
    set('foot_l', 0.35); set('foot_r', 0.35);
    set('spine_01', -0.100); set('spine_02', 0.050);
    set('neck_01', 0.060);
    set('upperarm_l', 0, 0, 0); set('upperarm_r', 0, 0, 0);
    set('lowerarm_l', 0, 0, 0); set('lowerarm_r', 0, 0, 0);
    /* keep the sole level with this shin angle */
    (function () {
      var fl = B['foot_l'], bl = B['ball_l'];
      if (!fl || !bl || !B['foot_r']) return;
      var v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
      for (var i = 0; i < 40; i++) {
        root.updateMatrixWorld(true);
        fl.getWorldPosition(v1); bl.getWorldPosition(v2);
        var dy = v2.y - v1.y;
        if (Math.abs(dy) < 0.0015) break;
        fl.rotation.x += (dy > 0 ? -0.03 : 0.03);
        B['foot_r'].rotation.x = fl.rotation.x;
      }
    })();
  }
  /* arms: two-bone IK so the hands land on the desk surface instead of guessing Euler angles */
  var SEAT_SPINE_02 = 0.050;
  function seatArms(m) {
    if (!m) return;
    var B = {};
    m.traverse(function (o) { if (o.isBone) B[o.name] = o; });
    if (!B.thigh_l) return;
    function wp(n) { var v = new THREE.Vector3(); if (B[n]) B[n].getWorldPosition(v); return v; }
    var hip = wp('thigh_l');
    function aim(bone, qW) {
      if (!bone || !bone.parent) return;
      var pq = new THREE.Quaternion();
      bone.parent.getWorldQuaternion(pq);
      var inv = pq.clone().invert();
      var local = bone.quaternion.clone();
      bone.quaternion.copy(inv.multiply(qW).multiply(pq).multiply(local));
      m.updateMatrixWorld(true);
    }
    [['l', -1], ['r', 1]].forEach(function (sd) {
      var side = sd[0], sgn = sd[1];
      var U = B['upperarm_' + side], F = B['lowerarm_' + side];
      if (!U || !F || !B['hand_' + side]) return;
      U.rotation.set(0, 0, 0); F.rotation.set(0, 0, 0);
      m.updateMatrixWorld(true);
      /* the upper arm hangs straight down: elbow under the shoulder, close to the ribs */
      var curU = wp('lowerarm_' + side).sub(wp('upperarm_' + side)).normalize();
      aim(U, new THREE.Quaternion().setFromUnitVectors(curU, new THREE.Vector3(0, -1, 0)));
      /* the forearm reaches the keyboard, so it lies almost level with the desk */
      var elbowY = wp('lowerarm_' + side).y;
      var W = new THREE.Vector3(hip.x + sgn * 0.02, elbowY - 0.02, hip.z - 0.252);
      var Enow = wp('lowerarm_' + side);
      var curF = wp('hand_' + side).sub(Enow).normalize();
      aim(F, new THREE.Quaternion().setFromUnitVectors(curF, W.clone().sub(Enow).normalize()));
      /* palm flat, fingers curled onto the keys */
      var H = B['hand_' + side];
      if (H) {
        var curH = wp('index_02_' + side).sub(wp('hand_' + side)).normalize();
        aim(H, new THREE.Quaternion().setFromUnitVectors(curH, new THREE.Vector3(0, 0, -1)));
        ['thumb_01_' + side, 'index_01_' + side, 'middle_01_' + side, 'ring_01_' + side, 'pinky_01_' + side].forEach(function (fn) {
          var fb = B[fn];
          if (fb) fb.rotation.x += 0.55;
        });
        m.updateMatrixWorld(true);
      }
    });
  }

  /* where the hips have to sit: the chair seat top */
  var SEAT_HIP = 0.49;
  var DESK_TOP_Y = 0.67;
  var ANKLE_OVER_SOLE = 0.045;   // ankle height above the sole with a level foot, measured
  function placeSeated(m) {
    m.position.set(0, 0, 0);
    m.updateMatrixWorld(true);
    var hip = null;
    m.traverse(function (o) { if (!hip && o.isBone && o.name === 'thigh_l') hip = o; });
    if (!hip) return;
    var v = new THREE.Vector3();
    hip.getWorldPosition(v);
    m.position.set(-v.x, SEAT_HIP - v.y, -v.z);
    m.updateMatrixWorld(true);
  }

  function realMaterialize(rec) {
    if (!rec || rec.built) return;
    var src = REAL.figures[rec.key];
    if (!src || !THREE.SkeletonUtils) return;
    rec.built = true;
    var g = rec.group;
    var m = THREE.SkeletonUtils.clone(src);
    m.rotation.y = Math.PI;              /* this rig's mesh front is +Z: turn it to face the desk */
    var restMin = 0;
    try { restMin = new THREE.Box3().setFromObject(src).min.y; } catch (e) {}
    seatReal(m);
    m.scale.multiplyScalar(1.0);
    placeSeated(m);
    /* every character has slightly different leg lengths: scale so the soles reach the floor
       with the hips still on the seat, instead of some sitting on air */
    var fit = 1;
    try {
      var ank = new THREE.Vector3(), fl = null;
      m.traverse(function (o) { if (!fl && o.isBone && o.name === 'foot_l') fl = o; });
      if (fl) {
        fl.getWorldPosition(ank);
        var drop = SEAT_HIP - ank.y;
        if (drop > 0.12) fit = (SEAT_HIP - ANKLE_OVER_SOLE) / drop;
        if (fit > 1.15) fit = 1.15;
        if (fit < 0.85) fit = 0.85;
        if (Math.abs(fit - 1) > 0.005) { m.scale.multiplyScalar(fit); placeSeated(m); }
      }
    } catch (e) {}
    try { seatArms(m); } catch (e) {}
    /* the desk follows the character: surface 2.5 cm under the elbow, chair stays put */
    try {
      var dg = g.userData.deskGroup;
      var eb = null;
      m.traverse(function (o) { if (!eb && o.isBone && o.name === 'lowerarm_l') eb = o; });
      if (dg && eb) {
        var ev = new THREE.Vector3();
        eb.getWorldPosition(ev);
        var delta = (ev.y - 0.025) - (DESK_TOP_Y + dg.position.y);
        if (Math.abs(delta) > 0.002) {
          dg.position.y += delta;
          var ch = dg.getObjectByName('chair');
          if (ch) ch.position.y -= delta;
          var ag = dg.getObjectByName('agent');
          if (ag) ag.position.y -= delta;
        }
      }
    } catch (e) {}
    var shirt = new THREE.Color(rec.accent);
    m.traverse(function (o) {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      if (/casualsuit|suit|shirt/i.test(o.name || '') && o.material) {
        o.material = o.material.clone();
        o.material.color = new THREE.Color(1, 1, 1).lerp(shirt, 0.18);
      }
    });
    rec.holder.add(m);
    if (rec.placeholder) rec.placeholder.visible = false;
    var bones = {}; m.traverse(function (o) { if (o.isBone) bones[o.name] = o; });
    var mixer = new THREE.AnimationMixer(m);
    var clips = REAL.clips || [];
    var walkClip = clips.filter(function (cc) { return /walk/i.test(cc.name); })[0];
    var walkAct = walkClip ? mixer.clipAction(walkClip) : null;
    if (walkAct) { walkAct.setLoop(THREE.LoopRepeat); walkAct.enabled = false; }
    g.userData.realFig = { model: m, bones: bones, mixer: mixer, walk: walkAct, walking: false, last: null, phase: 0,
      seatY: m.position.y, walkY: -restMin * fit, spineBase: SEAT_SPINE_02 };
  }

  function realFigure(look, accent, scale, opts) {
    var o = opts || {};
    var base = scale || 1;
    var key = realKey(look);
    var g = new THREE.Group();
    /* the light figure stands in while the realistic one loads, so a desk never looks empty */
    var light = buildFigure({ mode: 'figures', look: look, accent: accent, color: o.color, hex: o.hex, sc: base });
    light.group.position.y = sitFigure(light, SEAT_TOP);
    g.add(light.group);
    var holder = new THREE.Object3D();
    g.add(holder);
    var rec = { key: key, accent: accent || 0x38d6b6, group: g, holder: holder, placeholder: light.group, built: false };
    REAL.slots.push(rec);
    if (REAL.figures[key]) realMaterialize(rec);
    else if (!REAL.lazy || REAL.want[key]) realRequest(key);
    g.userData.real = true;
    return { group: g, body: new THREE.Object3D(), head: new THREE.Object3D(), arm: new THREE.Object3D(), legs: null, scale: base, seatY: 0, real: true };
  }

  function buildFigure(o) {
    var mode = o.mode || 'human';
    if (mode === 'real' && FIG.hardFallback) mode = 'figures';
    var st = LOOK_STYLE[o.look] || LOOK_STYLE.man;
    var base = o.sc || 1;
    var sc = base * st.hs;
    var accent = o.accent || 0x38d6b6;
    var hex = o.hex || accent;
    var g = new THREE.Group();
    var skinMat = mat(st.skin, { roughness: 0.85 });
    var hairMat = mat(st.hairColor, { roughness: 0.9 });
    var body = new THREE.Object3D(), head = new THREE.Object3D(), arm = new THREE.Object3D();
    var legsGrp = null;

    if (mode === 'real') {
      return realFigure(o.look, o.accent || 0x38d6b6, base, o);
    } else if (mode === 'avatar') {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: portraitTexture(o.look, o.color || accent), transparent: true, depthWrite: false, depthTest: true
      }));
      var ss = 0.86 * base;
      sp.scale.set(ss, ss, 1);
      sp.position.y = 1.34 * base;
      g.add(sp);
      var post = box(0.035, 0.62, 0.035, mat(0x2a3646, { roughness: 0.7 }));
      post.position.y = 0.86; g.add(post);
    } else if (mode === 'figures') {
      var col = (o.color != null ? o.color : (o.fallbackColor != null ? o.fallbackColor : accent));
      var bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.08 });
      body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17 * sc, 0.30 * sc, 4, 12), bodyMat);
      body.position.y = 0.84 * sc; body.castShadow = true; g.add(body);
      var legsMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.125 * sc, 0.145 * sc, 0.52 * sc, 10), mat(0x2f3a4a, { roughness: 0.85 }));
      legsMesh.position.y = 0.27 * sc; legsMesh.castShadow = true;
      legsGrp = new THREE.Group(); legsGrp.userData.hinge = false; legsGrp.add(legsMesh); g.add(legsGrp);
      if (st.skirt) {
        var skirt = new THREE.Mesh(new THREE.ConeGeometry(0.245 * sc, 0.36 * sc, 12), bodyMat);
        skirt.position.y = 0.60 * sc; skirt.castShadow = true; g.add(skirt);
      }
      head = new THREE.Mesh(new THREE.SphereGeometry(0.185 * sc, 18, 14), skinMat);
      head.position.y = 1.20 * sc; head.castShadow = true; g.add(head);
      var cap = new THREE.Mesh(new THREE.SphereGeometry(0.193 * sc, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hairMat);
      cap.position.y = 1.205 * sc; g.add(cap);
      if (st.hair !== 'short') {
        var backHair = box(0.235 * sc, 0.30 * sc, 0.10 * sc, hairMat);
        backHair.position.set(0, 1.06 * sc, 0.12 * sc); g.add(backHair);
      }
      var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05 * sc, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: hex, emissiveIntensity: 1, roughness: 0.4 }));
      lamp.position.set(0.105 * sc, 0.98 * sc, -0.155 * sc); g.add(lamp);
      arm = new THREE.Group(); arm.position.set(0.205 * sc, 0.96 * sc, 0);
      var armMesh = box(0.085 * sc, 0.27 * sc, 0.085 * sc, bodyMat);
      armMesh.position.y = -0.135 * sc; armMesh.castShadow = true; arm.add(armMesh);
      g.add(arm);
    } else {
      // low-poly person: one project colour, head + torso + two arms + legs
      var uni = new THREE.MeshStandardMaterial({ color: (o.color != null ? o.color : accent), roughness: 0.6, metalness: 0.06 });
      var dark = mat(0x2b3442, { roughness: 0.85 });
      // legs hang from a hip hinge so the same figure can stand or sit
      legsGrp = new THREE.Group();
      legsGrp.position.y = 0.58 * sc;
      legsGrp.userData.hinge = true;
      var legL = box(0.085 * sc, 0.58 * sc, 0.10 * sc, dark);
      legL.position.set(-0.075 * sc, -0.29 * sc, 0); legL.castShadow = true; legsGrp.add(legL);
      var legR = legL.clone(); legR.position.x = 0.075 * sc; legsGrp.add(legR);
      g.add(legsGrp);
      if (st.skirt) {
        var sk2 = new THREE.Mesh(new THREE.ConeGeometry(0.255 * sc, 0.42 * sc, 12), uni);
        sk2.position.y = 0.56 * sc; sk2.castShadow = true; g.add(sk2);
      }
      var torso = new THREE.Mesh(new THREE.CylinderGeometry(0.155 * sc, 0.20 * sc, 0.44 * sc, 10), uni);
      torso.position.y = 0.96 * sc; torso.castShadow = true; g.add(torso);
      var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * sc, 0.055 * sc, 0.08 * sc, 8), skinMat);
      neck.position.y = 1.20 * sc; g.add(neck);
      head = new THREE.Mesh(new THREE.SphereGeometry(0.165 * sc, 16, 12), skinMat);
      head.position.y = 1.31 * sc; head.castShadow = true; g.add(head);
      var cap2 = new THREE.Mesh(new THREE.SphereGeometry(0.172 * sc, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), hairMat);
      cap2.position.y = 1.315 * sc; g.add(cap2);
      if (st.hair === 'long') {
        var bh = box(0.215 * sc, 0.30 * sc, 0.09 * sc, hairMat);
        bh.position.set(0, 1.17 * sc, 0.105 * sc); g.add(bh);
      } else if (st.hair === 'pony') {
        var pony = new THREE.Mesh(new THREE.SphereGeometry(0.085 * sc, 10, 8), hairMat);
        pony.position.set(0, 1.22 * sc, 0.15 * sc); g.add(pony);
      }
      arm = new THREE.Group(); arm.position.y = 1.12 * sc;
      var armL = box(0.075 * sc, 0.34 * sc, 0.085 * sc, uni);
      armL.position.set(-0.205 * sc, -0.17 * sc, 0); armL.castShadow = true; arm.add(armL);
      var armR = box(0.075 * sc, 0.34 * sc, 0.085 * sc, uni);
      armR.position.set(0.205 * sc, -0.17 * sc, 0); armR.castShadow = true; arm.add(armR);
      g.add(arm);
      var lamp2 = new THREE.Mesh(new THREE.SphereGeometry(0.045 * sc, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: hex, emissiveIntensity: 1, roughness: 0.4 }));
      lamp2.position.set(0.11 * sc, 1.02 * sc, -0.16 * sc); g.add(lamp2);
    }

    if (o.manager) {
      var crownMat = new THREE.MeshStandardMaterial({
        color: 0xf2c14a, emissive: 0xc08f1c, emissiveIntensity: 0.65, roughness: 0.34, metalness: 0.45
      });
      var crown = new THREE.Group();
      var band = box(0.26 * base, 0.05 * base, 0.09 * base, crownMat);
      crown.add(band);
      [-0.085, 0, 0.085].forEach(function (dx) {
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.04 * base, 0.10 * base, 4), crownMat);
        spike.position.set(dx * base, 0.072 * base, 0);
        crown.add(spike);
      });
      crown.position.set(0, mode === 'avatar' ? 1.80 * base : 1.47 * base, 0);
      crown.name = 'crown';
      g.add(crown);
    }
    return { group: g, body: body, head: head, arm: arm, legs: legsGrp, scale: sc };
  }

  /* ---------------- sitting ---------------- */
  var SEAT_TOP = 0.50;                       // top of the desk chair seat
  var SEAT_LEG = Math.PI * 0.47;             // thighs forward, shins down
  function sitFigure(fig, seatTop) {
    if (!fig) return 0;
    var hip = 0.58 * (fig.scale || 1);
    if (fig.legs && fig.legs.userData && fig.legs.userData.hinge) fig.legs.rotation.x = SEAT_LEG;
    return (seatTop == null ? SEAT_TOP : seatTop) - hip;   // drop so the hips rest on the seat
  }

  /* ---------------- one desk (one agent) ---------------- */
  /* monitor content: a small chart, so a desk shows what its agent is doing
     instead of a flat glowing panel. Same drawing on every desk, tinted by the
     room accent; the status animation still drives emissiveIntensity on top. */
  var CHART_CACHE = {};
  function chartTexture(accent, kind) {
    var key = (accent >>> 0).toString(16) + '|' + kind;
    if (CHART_CACHE[key]) return CHART_CACHE[key];
    var c = document.createElement('canvas'); c.width = 256; c.height = 148;
    var g = c.getContext('2d');
    g.fillStyle = '#0b1220'; g.fillRect(0, 0, 256, 148);
    var col = '#' + ('000000' + (accent >>> 0).toString(16)).slice(-6);
    g.strokeStyle = 'rgba(120,150,190,.18)'; g.lineWidth = 1;
    for (var i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, i * 37); g.lineTo(256, i * 37); g.stroke(); }
    if (kind === 'line') {
      g.strokeStyle = col; g.lineWidth = 3; g.beginPath();
      var pts = [0.2, 0.34, 0.28, 0.52, 0.46, 0.7, 0.62, 0.82];
      for (var p = 0; p < pts.length; p++) {
        var x = 8 + p * 34, y = 126 - pts[p] * 100;
        if (!p) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
      g.fillStyle = col; g.globalAlpha = 0.18;
      g.lineTo(246, 132); g.lineTo(8, 132); g.closePath(); g.fill(); g.globalAlpha = 1;
    } else if (kind === 'rows') {
      for (var r = 0; r < 4; r++) {
        g.fillStyle = 'rgba(120,150,190,.16)'; g.fillRect(12, 22 + r * 30, 90, 8);
        g.fillStyle = r === 0 ? 'rgba(242,181,68,.85)' : col;
        g.globalAlpha = r === 0 ? 1 : 0.7;
        g.fillRect(150, 22 + r * 30, 94, 8);
        g.globalAlpha = 1;
      }
    } else {
      var vals = [0.35, 0.55, 0.42, 0.72, 0.6, 0.88, 0.5, 0.66, 0.79];
      for (var b = 0; b < vals.length; b++) {
        var h = vals[b] * 100;
        g.fillStyle = b === 5 ? 'rgba(242,181,68,.9)' : col;
        g.globalAlpha = b === 5 ? 1 : 0.75;
        g.fillRect(10 + b * 26, 126 - h, 15, h);
      }
      g.globalAlpha = 1;
    }
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    CHART_CACHE[key] = tex;
    return tex;
  }

  function deskUnit(parent, o) {
    var hex = STATUS_HEX[o.status] || 0x38d6b6;
    var w = o.w, d = o.d;
    var grp = new THREE.Group();
    grp.position.set(o.x, 0, o.z);
    var topMat = mat(o.manager ? 0x5f6f89 : 0x54637a, { roughness: 0.58, metalness: 0.26 });
    var top = box(w, 0.09, d, topMat);
    top.position.y = 0.625; top.castShadow = true; top.receiveShadow = true;
    grp.add(top);
    var legMat = mat(0x3a4757, { roughness: 0.8 });
    [[-w / 2 + 0.09, -d / 2 + 0.09], [w / 2 - 0.09, -d / 2 + 0.09], [-w / 2 + 0.09, d / 2 - 0.09], [w / 2 - 0.09, d / 2 - 0.09]].forEach(function (q) {
      var leg = box(0.08, 0.58, 0.08, legMat);
      leg.position.set(q[0], 0.29, q[1]); leg.castShadow = true; grp.add(leg);
    });
    var mon = new THREE.Group();
    mon.name = 'monitor';
    mon.position.set(0, 0.67, d / 2 - 0.42);
    var mw = Math.min(0.8, w * 0.52);
    var monBody = box(mw, 0.44, 0.05, mat(0x2b3648, { roughness: 0.5, metalness: 0.4 }));
    monBody.position.y = 0.25; monBody.castShadow = true; mon.add(monBody);
    var stand = box(0.09, 0.16, 0.09, mat(0x161d28, { roughness: 0.6 }));
    stand.position.y = 0.06; mon.add(stand);
    var chartTex = chartTexture(hex, o.chart || (o.manager ? 'line' : 'bars'));
    var screen = new THREE.Mesh(new THREE.PlaneGeometry(mw - 0.1, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, map: chartTex, emissive: 0xffffff, emissiveMap: chartTex, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0 }));
    screen.position.set(0, 0.25, 0.031);
    mon.add(screen);
    // a thin bright line that scrolls down the screen while the agent is working
    var band = new THREE.Mesh(new THREE.PlaneGeometry(mw - 0.16, 0.03),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }));
    band.position.set(0, 0.25, 0.033);
    band.visible = false;
    mon.add(band);
    grp.add(mon);
    var paper = box(0.3, 0.015, 0.2, mat(0x3b4759, { roughness: 0.9 }));
    paper.position.set(w / 2 - 0.20, 0.677, d / 2 - 0.20);
    var kb = box(0.44, 0.022, 0.15, mat(0x1a222e, { roughness: 0.75 }));
    kb.position.set(0, 0.681, d / 2 - 0.06);
    kb.castShadow = true;
    grp.add(kb);
    var kbGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.11),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: hex, emissiveIntensity: 0.28, roughness: 0.5 }));
    kbGlow.rotation.x = -Math.PI / 2;
    kbGlow.position.set(0, 0.693, d / 2 - 0.06);
    grp.add(kbGlow);
    grp.add(paper);
    var cz = d / 2 + 0.22;
    var chair = new THREE.Group();
    chair.name = 'chair';
    chair.position.set(0, 0, cz);
    var seat = box(0.48, 0.08, 0.46, mat(0x415063, { roughness: 0.75 }));
    seat.position.y = 0.45; seat.castShadow = true; chair.add(seat);
    var backRest = box(0.48, 0.48, 0.08, mat(0x415063, { roughness: 0.75 }));
    backRest.position.set(0, 0.71, 0.17); backRest.castShadow = true; chair.add(backRest);
    var pole = box(0.08, 0.48, 0.08, mat(0x1c2532, { roughness: 0.7 }));
    pole.position.y = 0.25; chair.add(pole);
    grp.add(chair);
    var sc = o.manager ? 1.14 : 0.9;
    var mode = figMode();
    var fig = buildFigure({ mode: mode, look: o.look, accent: o.accent, color: o.color, hex: hex, sc: sc, manager: o.manager });
    var agent = fig.group;
    agent.userData.deskGroup = grp;
    var body = fig.body, head = fig.head, armPivot = fig.arm;
    var wx, wz;
    if (mode === 'avatar') {
      chair.visible = true;
      wx = (o.ox || 0) + o.x;
      wz = (o.oz || 0) + o.z - d * 0.02;
    } else {
      // everyone sits on the chair in front of their own screen, owner included
      chair.visible = true;
      wx = (o.ox || 0) + o.x;
      wz = (o.oz || 0) + o.z + d / 2 + 0.22;
    }
    var seatY = (mode === 'avatar' || mode === 'real') ? 0 : sitFigure(fig, SEAT_TOP);
    agent.position.set(wx, seatY, wz);
    R.actorsLayer.add(agent);
    parent.add(grp);
    return {
      group: grp, screen: screen, avatar: agent, screenMat: screen.material, x: o.x, z: o.z,
      band: band, status: o.status, seatY: seatY, legs: fig.legs,
      deskX: wx, deskZ: (o.oz || 0) + o.z, homeX: wx, homeZ: wz,
      body: body, head: head, arm: armPivot, scale: sc
    };
  }

  function specSpots(n) {
    if (n <= 0) return [];
    if (n === 1) return [{ x: 0, z: 1.05 }];
    if (n === 2) return [{ x: -0.72, z: 1.05 }, { x: 0.72, z: 1.05 }];
    if (n === 3) return [{ x: -1.06, z: 1.05 }, { x: 0, z: 1.05 }, { x: 1.06, z: 1.05 }];
    if (n === 4) return [{ x: -1.26, z: 1.05 }, { x: -0.42, z: 1.05 }, { x: 0.42, z: 1.05 }, { x: 1.26, z: 1.05 }];
    var out = [], i;
    for (i = 0; i < 4; i++) out.push({ x: -1.26 + 0.84 * i, z: 0.58 });
    for (i = 0; i < Math.min(4, n - 4); i++) out.push({ x: -1.26 + 0.84 * i, z: 1.62 });
    return out;
  }

  /* ---------------- owner avatar (scene only, never an agent) ---------------- */
  var OWNER = { style: 'suit', hex: 0xffd166, suit: 0x22334f, suit2: 0x4d6584 };

  function ownerRing(g, radius, y) {
    var ring = new THREE.Mesh(new THREE.RingGeometry(radius, radius + 0.07, 48),
      new THREE.MeshBasicMaterial({ color: OWNER.hex, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, y, 0);
    g.add(ring);
    return ring;
  }

  function buildOwnerFigure(g, accent) {
    var grp = new THREE.Group();
    var goldMat = new THREE.MeshStandardMaterial({ color: OWNER.hex, emissive: OWNER.hex, emissiveIntensity: 0.6, roughness: 0.32, metalness: 0.6 });
    if (OWNER.style === 'seat') {
      var chairMat = mat(0x3a3222, { roughness: 0.8, metalness: 0.25 });
      var rug = box(1.5, 0.02, 1.15, new THREE.MeshStandardMaterial({ color: OWNER.hex, emissive: OWNER.hex, emissiveIntensity: 0.18, roughness: 0.85 }));
      rug.position.set(0, 0.015, -0.1); grp.add(rug);
      var back = box(0.62, 0.86, 0.1, chairMat);
      back.position.set(0, 0.6, 0.36); back.castShadow = true; grp.add(back);
      var rim = box(0.66, 0.06, 0.12, goldMat);
      rim.position.set(0, 1.02, 0.36); grp.add(rim);
      var post = box(0.1, 0.44, 0.1, mat(0x1c2532, { roughness: 0.7 }));
      post.position.set(0, 0.2, 0.36); grp.add(post);
      var seatPad = box(0.54, 0.08, 0.48, chairMat);
      seatPad.position.set(0, 0.42, 0.12); grp.add(seatPad);
      var fig = buildFigure({ mode: 'human', look: 'man', accent: accent, color: OWNER.suit2, sc: 1.06 });
      fig.group.position.set(0, -0.12, 0.1);
      fig.group.rotation.y = Math.PI;
      grp.add(fig.group);
      var bb0 = new THREE.Box3().setFromObject(fig.group);
      var badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), goldMat);
      badge.position.set(0.13, bb0.min.y + (bb0.max.y - bb0.min.y) * 0.62, 0.2);
      grp.add(badge);
      return grp;
    }
    var sc2 = 1.24;
    var fig2 = buildFigure({ mode: 'human', look: 'man', accent: accent, color: OWNER.suit, sc: sc2 });
    var seatY2 = sitFigure(fig2, 0.505);
    fig2.group.position.set(0, seatY2, 0.5);      // on his own chair, facing the desk
    grp.add(fig2.group);
    // shirt + gold tie ride on the figure, so they stay on the chest in any pose
    var shirt = box(0.17 * sc2, 0.26 * sc2, 0.05, mat(0xe9eef6, { roughness: 0.8 }));
    shirt.position.set(0, 0.99 * sc2, -0.17 * sc2);
    fig2.group.add(shirt);
    var tie = box(0.06 * sc2, 0.24 * sc2, 0.03, goldMat);
    tie.position.set(0, 0.97 * sc2, -0.20 * sc2);
    fig2.group.add(tie);
    var star = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshStandardMaterial({ color: OWNER.hex, emissive: OWNER.hex, emissiveIntensity: 1.4, roughness: 0.25, metalness: 0.4 }));
    star.position.set(0, 1.66 * sc2, 0);
    star.rotation.y = Math.PI / 4;
    star.name = 'ownerStar';
    fig2.group.add(star);
    // gold epaulettes: the suit reads as "the owner" from behind too
    [-1, 1].forEach(function (sgn) {
      var ep = box(0.13 * sc2, 0.05, 0.11 * sc2, goldMat);
      ep.position.set(sgn * 0.19 * sc2, 1.17 * sc2, 0);
      fig2.group.add(ep);
    });
    // gold rug + ring on the plinth under his chair, so the owner's spot is obvious
    var rug = box(1.15, 0.02, 0.75, new THREE.MeshStandardMaterial({ color: OWNER.hex, emissive: OWNER.hex, emissiveIntensity: 0.18, roughness: 0.85 }));
    rug.position.set(0, 0.345, 0.35);
    grp.add(rug);
    var rg2 = ownerRing(grp, 0.5, 0.36);
    rg2.position.set(0, 0.36, 0.35);
    return grp;
  }

  /* ---------------- owner desk + meeting hall ---------------- */
  var HALL_MAX = 15, HALL_TABLE = { w: 6.2, d: 1.3 };
  function hallSeats() {
    var out = [], i, x;
    for (i = 0; i < 8; i++) { x = -2.45 + i * 0.7; out.push([x, -1.52]); }
    for (i = 0; i < 7; i++) { x = -2.1 + i * 0.7; out.push([x, 1.52]); }
    return out;
  }

  function buildSpecial(g, room, accent, RW, RD) {
    var gold = new THREE.MeshStandardMaterial({ color: 0xf2c14a, emissive: 0xb98a1e, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.5 });
    if (room.owner) {
      var plinth = box(3.3, 0.14, 2.2, mat(0x3a4257, { roughness: 0.85, metalness: 0.2 }));
      plinth.position.set(0, 0.27, -0.35); plinth.receiveShadow = true; g.add(plinth);
      var rim = box(3.34, 0.05, 0.06, gold);
      rim.position.set(0, 0.345, 0.74); g.add(rim);
      var desk = box(1.9, 0.1, 0.9, mat(0x6b5a33, { roughness: 0.5, metalness: 0.35 }));
      desk.position.set(0, 0.62, -0.45); desk.castShadow = true; g.add(desk);
      var legMat = mat(0x3a3222, { roughness: 0.8 });
      [[-0.82, -0.35], [0.82, -0.35], [-0.82, 0.3], [0.82, 0.3]].forEach(function (q) {
        var leg = box(0.08, 0.5, 0.08, legMat);
        leg.position.set(q[0], 0.37, -0.45 + q[1]); g.add(leg);
      });
      var mon = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: 0xf2c14a, emissiveIntensity: 0.75, roughness: 0.4 }));
      mon.position.set(0, 0.92, -0.72); g.add(mon);
      var plaque = box(0.62, 0.2, 0.05, gold);
      plaque.position.set(0, 0.4, 0.66); g.add(plaque);
      var chair = box(0.5, 0.09, 0.48, mat(0x46506a, { roughness: 0.75 }));
      chair.position.set(0, 0.46, 0.5); chair.castShadow = true; g.add(chair);
      var back = box(0.5, 0.5, 0.08, mat(0x46506a, { roughness: 0.75 }));
      back.position.set(0, 0.72, 0.72); g.add(back);
      var backRim = box(0.52, 0.055, 0.1, gold);
      backRim.position.set(0, 0.99, 0.72); g.add(backRim);
      if (OWNER.style !== 'off') {
        var of = buildOwnerFigure(g, 0xf2c14a);
        if (OWNER.style === 'seat') { of.position.set(0.02, 0.34, 0.16); of.rotation.y = Math.PI; }
        else { of.position.set(0, 0, 0); }        // the seated owner carries its own chair offset
        g.add(of);
      }
      return;
    }
    // meeting hall: one long table for up to 15, seats both sides, a wall screen
    var TW = HALL_TABLE.w, TD = HALL_TABLE.d;
    var top = box(TW, 0.12, TD, mat(0x4a5568, { roughness: 0.55, metalness: 0.25 }));
    top.position.set(0, 0.6, 0); top.castShadow = true; top.receiveShadow = true; g.add(top);
    var inset = new THREE.Mesh(new THREE.PlaneGeometry(TW - 0.5, TD - 0.34),
      mat(0x39445a, { roughness: 0.9 }));
    inset.rotation.x = -Math.PI / 2; inset.position.set(0, 0.665, 0); g.add(inset);
    var tleg = mat(0x2b3444, { roughness: 0.8 });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      var l = box(0.12, 0.6, 0.12, tleg);
      l.position.set(q[0] * (TW / 2 - 0.35), 0.3, q[1] * (TD / 2 - 0.28)); g.add(l);
    });
    var glow = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(4.2, RW - 1.2), 1.15),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, emissive: accent, emissiveIntensity: 0.6, roughness: 0.5 }));
    glow.position.set(0, 1.62, -RD / 2 + 0.17); g.add(glow);
    var seats = hallSeats();
    var chairMat = mat(0x415063, { roughness: 0.8 });
    seats.forEach(function (q) {
      var seat = box(0.42, 0.07, 0.4, chairMat);
      seat.position.set(q[0], 0.44, q[1]); g.add(seat);
      var bk = box(0.42, 0.42, 0.07, chairMat);
      bk.position.set(q[0], 0.66, q[1] + (q[1] < 0 ? -0.2 : 0.2)); g.add(bk);
    });
    return seats;
  }

  /* ---------------- one room ---------------- */
  function buildRoom(room, index, geo) {
    var g = new THREE.Group();
    var col = geo.col, row = geo.row, x = geo.x, z = geo.z;
    var RW = geo.w, RD = geo.d;
    g.position.set(x, 0, z);

    var accent = room.empty ? 0x2b3646 : (room.accent || 0x38d6b6);
    var statusHex = room.empty ? 0x2b3646 : (STATUS_HEX[room.status] || 0x38d6b6);

    // ---- floor: accent pad + rug + light pool (all rooms stand on the shared slab) ----
    var padMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accent).multiplyScalar(0.17), roughness: 0.9, metalness: 0.08,
      transparent: true, opacity: room.empty ? 0.4 : 0.6
    });
    var pad = new THREE.Mesh(new THREE.PlaneGeometry(RW - 0.06, RD - 0.06), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.014;
    pad.receiveShadow = true;
    pad.userData = { id: room.id, empty: !!room.empty };
    g.add(pad);
    R.pickables.push(pad);

    // invisible tap target over the whole footprint
    var hitBox = new THREE.Mesh(new THREE.BoxGeometry(RW, 0.6, RD), new THREE.MeshBasicMaterial({ visible: false }));
    hitBox.position.y = 0.3;
    hitBox.userData = { id: room.id, empty: !!room.empty };
    g.add(hitBox);
    R.pickables.push(hitBox);

    var rug = new THREE.Mesh(new THREE.CircleGeometry(Math.min(RW, RD) * 0.27, 40),
      new THREE.MeshStandardMaterial({ color: accent, roughness: 0.95, transparent: true, opacity: 0.13 }));
    rug.rotation.x = -Math.PI / 2; rug.position.y = 0.022; g.add(rug);

    var pool = new THREE.Mesh(new THREE.PlaneGeometry(RW * 0.96, RD * 0.96),
      new THREE.MeshBasicMaterial({ map: lightPool(accent), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.032; pool.renderOrder = 2; g.add(pool);

    // ---- glass walls: frosted base, clear glass above, accent sill ----
    var glassMat = new THREE.MeshStandardMaterial({
      color: 0x9fc4ff, transparent: true, opacity: 0.07, roughness: 0.08, metalness: 0.2,
      side: THREE.DoubleSide, depthWrite: false
    });
    var frostMat = new THREE.MeshStandardMaterial({
      color: 0xa8c8f0, transparent: true, opacity: 0.4, roughness: 0.45, metalness: 0.05,
      side: THREE.DoubleSide, depthWrite: false
    });
    var lowH = 1.05;
    var wallAt = function (len, px, pz, ry) {
      var lo = new THREE.Mesh(new THREE.PlaneGeometry(len, lowH), frostMat);
      lo.position.set(px, lowH / 2, pz); lo.rotation.y = ry; g.add(lo);
      var up = new THREE.Mesh(new THREE.PlaneGeometry(len, WALL_H - lowH), glassMat);
      up.position.set(px, lowH + (WALL_H - lowH) / 2, pz); up.rotation.y = ry; g.add(up);
      var sill = new THREE.Mesh(new THREE.BoxGeometry(ry === 0 ? len : 0.05, 0.05, ry === 0 ? 0.05 : len),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.5 }));
      sill.position.set(px, lowH, pz); g.add(sill);
    };
    wallAt(RW, 0, RD / 2, 0);
    wallAt(RD, -RW / 2, 0, Math.PI / 2);
    wallAt(RD, RW / 2, 0, Math.PI / 2);

    // ---- solid back wall with the accent stripe ----
    var backMat = mat(0x2b3d57, { roughness: 0.78, metalness: 0.12 });
    var back = box(RW, 2.35, 0.16, backMat);
    back.position.set(0, 1.18, -RD / 2); back.castShadow = true; back.receiveShadow = true; g.add(back);
    var stripe = new THREE.Mesh(new THREE.BoxGeometry(RW * 0.9, 0.06, 0.02),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.85 }));
    stripe.position.set(0, 2.1, -RD / 2 + 0.1); g.add(stripe);

    // ---- frame posts + accent top rails ----
    var postMat = mat(0x2b3a4f, { roughness: 0.5, metalness: 0.5 });
    [[-RW / 2, -RD / 2], [RW / 2, -RD / 2], [-RW / 2, RD / 2], [RW / 2, RD / 2]].forEach(function (pt) {
      var post = box(0.12, WALL_H, 0.12, postMat);
      post.position.set(pt[0], WALL_H / 2, pt[1]);
      g.add(post);
    });
    var railMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.45 });
    [[0, -RD / 2, RW, 0.05], [0, RD / 2, RW, 0.05], [-RW / 2, 0, 0.05, RD], [RW / 2, 0, 0.05, RD]].forEach(function (rl) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(rl[2], 0.05, rl[3]), railMat);
      m.position.set(rl[0], WALL_H, rl[1]);
      g.add(m);
    });

    // ---- ceiling fixture (the source of the floor pool) + room light ----
    var fixture = new THREE.Mesh(new THREE.PlaneGeometry(RW * 0.44, RD * 0.44),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.13, depthWrite: false }));
    fixture.rotation.x = Math.PI / 2;
    fixture.position.y = WALL_H - 0.03;
    g.add(fixture);
    var roomLight = new THREE.PointLight(accent, 1.35, Math.max(RW, RD) * 1.3);
    roomLight.position.set(0, 2.3, 0);
    g.add(roomLight);

    var slot = {
      id: room.id, empty: !!room.empty, col: col, row: row, group: g, ring: null, avatar: null,
      screen: null, lift: 0, phase: index * 0.9, anchor: new THREE.Vector3(x, CARD_Y, z),
      avatars: [], screens: [], screenStatus: [], bands: [], rings: [], desks: [], actors: []
    };

    if (room.owner || room.hall) {
      slot.seats = buildSpecial(g, room, accent, RW, RD);
      if (room.hall) slot.desks.push({ x: 0, z: 0, w: HALL_TABLE.w, d: HALL_TABLE.d });
      R.world.add(g);
      slot.wx = x; slot.wz = z; slot.hw = RW / 2; slot.hd = RD / 2;
      R.slots.push(slot);
      return slot;
    }

    if (room.empty) {
      // dashed outline + plus, marking an empty room ready for an agent
      var lineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(RW - 0.5, 0.02, RD - 0.5));
      var dashed = new THREE.LineSegments(lineGeo, new THREE.LineDashedMaterial({
        color: 0x475a76, dashSize: 0.32, gapSize: 0.26, transparent: true, opacity: 0.9
      }));
      dashed.computeLineDistances();
      dashed.position.y = 0.24;
      g.add(dashed);

      var plusMat = new THREE.MeshStandardMaterial({
        color: 0x4a628a, emissive: 0x33507a, emissiveIntensity: 0.9, roughness: 0.55
      });
      var plusG = new THREE.Group();
      plusG.rotation.y = Math.PI / 4;
      var p1 = box(0.95, 0.05, 0.13, plusMat); p1.position.set(0, 0.27, 0); plusG.add(p1);
      var p2 = box(0.13, 0.05, 0.95, plusMat); p2.position.set(0, 0.27, 0); plusG.add(p2);
      g.add(plusG);
    } else {
      var list = (room.agents && room.agents.length) ? room.agents : [{ id: 'one', status: room.status, manager: true }];
      var mgr = null, specs = [], i;
      for (i = 0; i < list.length; i++) { if (list[i].manager && !mgr) mgr = list[i]; else specs.push(list[i]); }
      if (!mgr && list.length) { mgr = list[0]; specs = list.slice(1); }
      if (!mgr) mgr = { id: 'one', status: room.status, manager: true };

      // status halo on the floor
      var ring = new THREE.Mesh(
        new THREE.RingGeometry(1.74, 1.9, 64),
        new THREE.MeshBasicMaterial({ color: statusHex, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.228;
      g.add(ring);
      slot.ring = ring; slot.rings.push(ring);

      // the head of the room: the manager's platform + bigger desk
      var platMat = mat(room.empty ? 0x232d3a : 0x33445c, { roughness: 0.9, metalness: 0.1 });
      var plat = box(2.6, 0.05, 1.55, platMat);
      plat.position.set(0, 0.235, -0.85);
      plat.receiveShadow = true;
      g.add(plat);
      var edgeMat = new THREE.MeshStandardMaterial({
        color: accent, emissive: accent, emissiveIntensity: 0.5, roughness: 0.5
      });
      var platEdge = box(2.6, 0.045, 0.05, edgeMat);
      platEdge.position.set(0, 0.245, -0.09);
      g.add(platEdge);

      var head = deskUnit(g, { x: 0, z: -0.92, w: 2.05, d: 0.95, manager: true, accent: accent, status: mgr.status, look: mgr.look, color: mgr.color, ox: x, oz: z, chart: 'line' });
      head.roomId = room.id;
      slot.avatars.push(head.avatar); slot.screens.push(head.screenMat);
      slot.screenStatus.push(head.status); slot.bands.push(head.band);
      slot.desks.push({ x: head.deskX, z: head.deskZ, w: 2.05, d: 0.95, manager: true });
      slot.actors.push(actorFor(mgr.id, head, 1, index));
      slot.figKeys = [realKey(mgr.look)];

      // specialists around the head
      var spots = specSpots(specs.length);
      var sw = specs.length >= 4 ? 0.82 : 0.95;
      var sd = specs.length >= 5 ? 0.6 : 0.7;
      spots.forEach(function (sp, k) {
        var a = specs[k];
        if (!a) return;
        var u = deskUnit(g, { x: sp.x, z: sp.z, w: sw, d: sd, manager: false, accent: accent, status: a.status, look: a.look, color: a.color, ox: x, oz: z, chart: ['bars', 'rows', 'line'][k % 3] });
        u.roomId = room.id;
        slot.avatars.push(u.avatar); slot.screens.push(u.screenMat);
        slot.screenStatus.push(u.status); slot.bands.push(u.band);
        slot.desks.push({ x: u.deskX, z: u.deskZ, w: sw, d: sd, manager: false });
        slot.actors.push(actorFor(a.id, u, (sp.x <= 0 ? 1 : -1), index + k));
        slot.figKeys.push(realKey(a.look));
      });

      // plant in the corner
      var pot = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.11, 0.22, 12), mat(0x26333f, { roughness: 0.85 }));
      pot.position.set(RW / 2 - 0.42, 0.31, -RD / 2 + 0.48); pot.castShadow = true;
      g.add(pot);
      var leaves = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), mat(0x3d8a68, { roughness: 0.9 }));
      leaves.position.set(RW / 2 - 0.42, 0.62, -RD / 2 + 0.48); leaves.scale.set(1, 0.85, 1); leaves.castShadow = true;
      g.add(leaves);
      slot.avatar = head.avatar;
      slot.screen = head.screenMat;
    }

    R.world.add(g);
    slot.wx = x; slot.wz = z; slot.hw = RW / 2; slot.hd = RD / 2;
    R.slots.push(slot);
    return slot;
  }

  /* the platform is exactly the office plus a walkway margin */
  function sizeSlab() {
    if (!R.slabBox) return;
    var w = Math.max(R.W || 12, 12) + 9;
    var d = Math.max(R.D || 9, 9) + 7;
    R.slabBox.geometry.dispose();
    R.slabBox.geometry = new THREE.BoxGeometry(w, 0.9, d);
    R.slabBox.position.set(0, -0.46, 0);
    R.slabTop.geometry.dispose();
    R.slabTop.geometry = new THREE.PlaneGeometry(w - 0.1, d - 0.1);
    if (R.gtex) R.gtex.repeat.set(w / 4.4, d / 4.4);
    var ex = [[0, -d / 2, w, 0.06], [0, d / 2, w, 0.06], [-w / 2, 0, 0.06, d], [w / 2, 0, 0.06, d]];
    R.slabEdges.forEach(function (m, i) {
      m.geometry.dispose();
      m.geometry = new THREE.BoxGeometry(ex[i][2], 0.05, ex[i][3]);
      m.position.set(ex[i][0], 0.02, ex[i][1]);
    });
  }

  /* ---------------- scene lifecycle ---------------- */
  function disposeWorld() {
    if (!R.world) return;
    R.world.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(function (m) { m.dispose(); });
        else o.material.dispose();
      }
    });
    R.scene.remove(R.world);
    R.world = null;
    R.slots = [];
    R.pickables = [];
  }

  function rebuild(rooms) {
    if (!R.renderer || !R.scene) return;
    REAL.slots.length = 0;
    disposeWorld();
    R.world = new THREE.Group();
    R.scene.add(R.world);
    R.actorsLayer = new THREE.Group();
    R.world.add(R.actorsLayer);
    var singles = rooms.filter(function (r) { return !r.hall; });
    var halls = rooms.filter(function (r) { return !!r.hall; });
    R.cols = singles.length <= 2 ? 2 : (singles.length <= 4 ? 2 : 3);
    R.rows = Math.max(1, Math.ceil(singles.length / R.cols));
    var cells = [];
    singles.forEach(function (r, i) { cells.push({ room: r, col: i % R.cols, row: Math.floor(i / R.cols), span: 1 }); });
    halls.forEach(function (r) {
      var lastRow = R.rows - 1;
      var used = singles.length - lastRow * R.cols;
      var span = R.cols - used;
      if (span >= 2) cells.push({ room: r, col: used, row: lastRow, span: span });
      else { cells.push({ room: r, col: 0, row: R.rows, span: R.cols }); R.rows += 1; }
    });
    R.W = R.cols * S + (R.cols - 1) * G;
    R.D = R.rows * S + (R.rows - 1) * G;
    sizeSlab();
    cells.forEach(function (c, i) {
      var w = c.span * S + (c.span - 1) * G;
      buildRoom(c.room, i, {
        x: c.col * (S + G) - R.W / 2 + w / 2,
        z: c.row * (S + G) - R.D / 2 + S / 2,
        w: w, d: S, col: c.col, row: c.row
      });
    });
    R.actors = {};
    R.slots.forEach(function (s) {
      (s.actors || []).forEach(function (a) { R.actors[a.id] = a; });
    });
    frame(true);
    R.slots.forEach(function (s) {
      s.group.scale.set(0.001, 0.001, 0.001);
      s.spawn = 0;
    });
    /* on a phone only the room in view gets a realistic figure; start with the first room */
    if (REAL.lazy && R.slots[0] && R.slots[0].figKeys) realWant(R.slots[0].figKeys.slice(0, 1));
  }

  function applyFrustum() {
    var aspect = R.rect.width / Math.max(R.rect.height, 1);
    R.camera.left = -R.hh * aspect;
    R.camera.right = R.hh * aspect;
    R.camera.top = R.hh + R.vShift;
    R.camera.bottom = -R.hh + R.vShift;
    R.camera.updateProjectionMatrix();
  }

  function frame(instant) {
    var aspect = R.rect.width / Math.max(R.rect.height, 1);
    R.dirY = aspect < 1.05 ? 1.75 : 1.02;
    updateCamera();
    R.camera.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(R.camera.matrixWorld).invert();
    var hx = Math.max(R.W, 6) / 2, hz = Math.max(R.D, 6) / 2, top = CARD_Y + 0.25;
    var maxX = 0.1, minY = 1e9, maxY = -1e9, v = new THREE.Vector3();
    for (var i = 0; i < 8; i++) {
      v.set((i & 1 ? 1 : -1) * hx, (i & 2 ? top : 0), (i & 4 ? 1 : -1) * hz);
      v.applyMatrix4(inv);
      if (Math.abs(v.x) > maxX) maxX = Math.abs(v.x);
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
    var pad = aspect < 1.05 ? 1.1 : 1.02;
    var halfH = ((maxY - minY) / 2) * pad;
    var halfW = maxX * pad;
    var hh = Math.max(halfH, halfW / aspect) * 0.9;
    R.hhGoal = hh;
    R.vShiftGoal = (maxY + minY) / 2;
    if (instant || !R.hh) { R.hh = hh; R.vShift = R.vShiftGoal; }
    applyFrustum();
  }

  function updateCamera() {
    var dir = new THREE.Vector3(1, R.dirY || 1.34, 1).normalize();
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), R.yaw);
    R.camera.position.copy(R.target).add(dir.multiplyScalar(46));
    R.camera.lookAt(R.target);
  }

  /* ---------------- cards ---------------- */
  function updateCards() {
    if (!R.ready) return;
    var w = R.rect.width, h = R.rect.height;
    var v = new THREE.Vector3();
    R.slots.forEach(function (s) {
      var el = R.cards[s.id];
      if (!el) return;
      v.copy(s.anchor).project(R.camera);
      var sx = (v.x * 0.5 + 0.5) * w;
      var sy = (-v.y * 0.5 + 0.5) * h;
      if (R.cols > 1 && !R.isMobile) sx += s.col === 0 ? -14 : (s.col === R.cols - 1 ? 14 : 0);
      if (v.z > 1 || sx < -140 || sx > w + 140 || sy < -60 || sy > h + 120) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      el.style.pointerEvents = '';
      el.style.opacity = '';
      var hw = el._hw || 60;
      if (sx < hw + 4) sx = hw + 4;
      if (sx > w - hw - 4) sx = w - hw - 4;
      el.style.transform = 'translate(-50%,-100%) translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0)';
    });
  }

  /* ---------------- picking ---------------- */
  function raycast(clientX, clientY) {
    var rect = R.canvas.getBoundingClientRect();
    var p = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    var ray = new THREE.Raycaster();
    ray.setFromCamera(p, R.camera);
    var hits = ray.intersectObjects(R.pickables, false);
    return hits.length ? hits[0].object.userData : null;
  }

  function setHover(hit) {
    var id = hit ? hit.id : null;
    if (R.hovered === id) return;
    R.hovered = id;
    R.slots.forEach(function (s) { s.lift = (s.id === id) ? 0.16 : 0; });
    R.canvas.style.cursor = id ? 'pointer' : 'grab';
  }

  /* ---------------- loop ---------------- */
  function tick(now) {
    R.raf = requestAnimationFrame(tick);
    R.diag.frames++;
    R.diag.lastFrame = Date.now();
    var t = now / 1000;
    var raw = t - (R.last || t);
    var dt = Math.min(0.05, raw);
    var adt = Math.min(0.16, raw) * (R.speedMul || 1);
    R.last = t;

    // target + zoom easing
    R.target.x += (R.goal.x - R.target.x) * 0.12;
    R.target.z += (R.goal.z - R.target.z) * 0.12;
    R.zoom += (R.zoomGoal - R.zoom) * 0.12;
    if (Math.abs(R.camera.zoom - R.zoom) > 0.0005) {
      R.camera.zoom = R.zoom;
      R.camera.updateProjectionMatrix();
    }
    if (Math.abs(R.hh - R.hhGoal) > 0.002 || Math.abs(R.vShift - R.vShiftGoal) > 0.002) {
      R.hh += (R.hhGoal - R.hh) * 0.14;
      R.vShift += (R.vShiftGoal - R.vShift) * 0.14;
      applyFrustum();
    }
    updateCamera();

    for (var i = 0; i < R.slots.length; i++) {
      var s = R.slots[i];
      if (s.spawn !== undefined && s.spawn < 1) {
        s.spawn = Math.min(1, s.spawn + dt * 2.6);
        var e = 1 - Math.pow(1 - s.spawn, 3);
        s.group.scale.set(e, e, e);
      }
      s.group.position.y += (s.lift - s.group.position.y) * 0.16;
      if (s.avatars && s.avatars.length) {
        var vis = s.spawn > 0.4;
        for (var av = 0; av < s.avatars.length; av++) s.avatars[av].visible = vis;
      }
      if (s.rings && s.rings.length && !R.reduce) {
        var kk = 0.34 + Math.sin(t * 1.8 + s.phase) * 0.13;
        for (var rg = 0; rg < s.rings.length; rg++) s.rings[rg].material.opacity = kk;
      }
      for (var ac = 0; ac < (s.actors ? s.actors.length : 0); ac++) {
        var A = s.actors[ac];
        var RF = A && A.avatar && A.avatar.userData && A.avatar.userData.realFig;
        if (RF) {
          var px = RF.last ? RF.last.x : A.avatar.position.x, pz = RF.last ? RF.last.z : A.avatar.position.z;
          var moved = Math.sqrt((A.avatar.position.x - px) * (A.avatar.position.x - px) + (A.avatar.position.z - pz) * (A.avatar.position.z - pz)) > 0.004;
          RF.last = { x: A.avatar.position.x, z: A.avatar.position.z };
          if (moved !== RF.walking) {
            RF.walking = moved;
            if (RF.walk) { RF.walk.enabled = moved; if (moved) { RF.walk.reset().play(); } else { RF.walk.stop(); seatReal(RF.model); } }
            if (!moved) seatReal(RF.model);
            /* standing on the walk clip the feet own the floor; seated the hips own the seat */
            if (RF.model) RF.model.position.y = moved ? RF.walkY : RF.seatY;
          }
          if (RF.walking) { RF.mixer.update(adt); }
          else if (!R.reduce) {
            RF.phase += adt;
            var sp = RF.bones['spine_02'], nk = RF.bones['neck_01'];
            if (sp) sp.rotation.x = (RF.spineBase == null ? 0.10 : RF.spineBase) + Math.sin(RF.phase * 1.5) * 0.02;
            if (nk) nk.rotation.y = Math.sin(RF.phase * 0.6) * 0.12;
          }
        }
        if (A.state === 'pause') {
          A.timer -= dt;
          if (A.timer <= 0) A.state = 'walk';
        } else if (A.state === 'seat') {
          // stays seated until dismissed
        } else if (A.state !== 'idle') {
          var wp = A.queue[0];
          if (!wp) {
            A.state = 'idle'; A.x = A.homeX; A.z = A.homeZ;
            A.avatar.position.set(A.x, A.baseY || 0, A.z); A.avatar.rotation.y = 0;
            if (A.legHinge && A.legs) A.legs.rotation.x = SEAT_LEG;
          } else if (wp.pause != null) {
            A.queue.shift(); A.state = 'pause'; A.timer = wp.pause / 1000;
          } else if (wp.seat) {
            A.queue.shift(); A.state = 'seat';
            A.avatar.rotation.y = A.seatYaw || 0;
            A.avatar.position.set(A.x, -0.16, A.z);
          } else {
            var ddx = wp.x - A.x, ddz = wp.z - A.z;
            var dist = Math.sqrt(ddx * ddx + ddz * ddz), step = A.speed * adt;
            if (dist <= step || dist < 0.0001) { A.x = wp.x; A.z = wp.z; A.queue.shift(); }
            else { A.x += ddx / dist * step; A.z += ddz / dist * step; }
            A.walkPhase += adt * 10;
            A.avatar.position.x = A.x; A.avatar.position.z = A.z;
            if (A.legHinge && A.legs && A.legs.rotation.x !== 0) A.legs.rotation.x = 0;   // stands up to walk
            A.avatar.position.y = R.reduce ? 0 : Math.abs(Math.sin(A.walkPhase)) * 0.05;
            if (dist > 0.02) A.avatar.rotation.y = Math.atan2(-ddx, -ddz);
          }
        }
        var busy = (A.status === 'active' || A.activity === 'working');
        if (R.reduce) {
          // reduced motion: hold the pose, no idle movement
          if (A.state === 'idle') {
            A.body.rotation.x = 0.15; A.arm.rotation.x = 0; A.arm.rotation.z = 0;
            A.avatar.position.y = A.baseY || 0;
          }
        } else if (A.state === 'seat') {
          A.body.rotation.x = 0.16; A.arm.rotation.z = 0.35;
          A.arm.rotation.x = Math.sin(t * 1.6 + A.walkPhase) * 0.12;
          A.head.rotation.y = Math.sin(t * 0.9 + A.walkPhase) * 0.2;
        } else if (A.state === 'pause') {
          A.arm.rotation.z = 0.95; A.body.rotation.x = -0.04; A.arm.rotation.x = 0;
          A.head.rotation.y = Math.sin(t * 1.1 + A.walkPhase) * 0.18;
        } else if (A.state !== 'idle') {
          A.arm.rotation.z = Math.sin(A.walkPhase) * 0.5; A.body.rotation.x = 0.06;
          A.arm.rotation.x = 0; A.head.rotation.y = 0;
        } else if (busy) {
          // working: typing hands, slight lean, shoulders breathing
          A.body.rotation.x = 0.17; A.arm.rotation.z = 0;
          A.arm.rotation.x = Math.sin(t * 7 + A.walkPhase) * 0.20;
          A.head.rotation.y = Math.sin(t * 0.7 + A.walkPhase) * 0.05;
          A.head.rotation.x = 0.10 + Math.sin(t * 3.4 + A.walkPhase) * 0.03;
          A.avatar.position.y = (A.baseY || 0) + Math.abs(Math.sin(t * 5 + A.walkPhase)) * 0.012;
        } else {
          // waiting / done: sits still, only a slow head turn
          A.body.rotation.x = 0.15; A.arm.rotation.x = 0.05; A.arm.rotation.z = 0;
          A.head.rotation.x = 0;
          A.head.rotation.y = Math.sin(t * 0.5 + A.walkPhase) * 0.13;
          A.avatar.position.y = A.baseY || 0;
        }
      }
      if (s.screens && s.screens.length) {
        for (var sm = 0; sm < s.screens.length; sm++) {
          var st = (s.screenStatus && s.screenStatus[sm]) || 'waiting';
          var scr = s.screens[sm];
          var bd = s.bands && s.bands[sm];
          var ph = s.phase + sm * 0.9;
          if (R.reduce) {
            // reduced motion: the screen still says what the agent is doing, it just holds still
            scr.emissiveIntensity = st === 'active' ? 1.0 : (st === 'done' ? 0.44 : 0.62);
            if (bd) bd.visible = false;
            continue;
          }
          if (st === 'active') {
            // working: bright screen, quick flicker, a line scrolling down it
            scr.emissiveIntensity = 0.96 + Math.sin(t * 5.4 + ph) * 0.22;
            if (bd) {
              bd.visible = true;
              var kk2 = (t * 0.42 + ph * 0.13) % 1;
              bd.position.y = 0.25 + (0.5 - kk2) * 0.30;
              bd.material.opacity = 0.28 + Math.sin(kk2 * Math.PI) * 0.34;
            }
          } else if (st === 'done') {
            scr.emissiveIntensity = 0.44 + Math.sin(t * 0.9 + ph) * 0.04;
            if (bd) bd.visible = false;
          } else {
            scr.emissiveIntensity = 0.62 + Math.sin(t * 1.5 + ph) * 0.07;
            if (bd) bd.visible = false;
          }
        }
      }
    }

    updateCards();
    R.renderer.render(R.scene, R.camera);
  }

  /* ---------------- mount ---------------- */
  function mount(canvas, viewport, opts) {
    R.canvas = canvas;
    R.viewport = viewport;
    R.onPick = (opts && opts.onPick) || function () {};
    R.isMobile = window.matchMedia('(max-width: 760px)').matches;
    if (R.isMobile) { R.zoom = 1; R.zoomGoal = 1; }
    R.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    try {
      R.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    } catch (err) {
      R.diag.error = (err && err.message) || String(err || 'WebGLRenderer failed');
      return false;
    }
    if (!R.renderer || !R.renderer.getContext || !R.renderer.getContext()) {
      R.diag.error = 'no webgl context on the renderer';
      return false;
    }
    var gl2 = false;
    try { gl2 = !!(R.renderer.capabilities && R.renderer.capabilities.isWebGL2); } catch (err) {}
    realBoot(gl2);
    canvas.addEventListener('webglcontextlost', function (e) {
      if (e && e.preventDefault) e.preventDefault();
      R.diag.lost = true; R.diag.lostAt = Date.now();
      if (typeof R.onContextLost === 'function') R.onContextLost();
    }, false);
    canvas.addEventListener('webglcontextrestored', function () {
      R.diag.lost = false; R.diag.restored++;
      try { resize(); } catch (err) {}
    }, false);
    R.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, R.isMobile ? 2 : 2));
    R.renderer.outputColorSpace = THREE.SRGBColorSpace;
    R.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    R.renderer.toneMappingExposure = 1.22;
    R.renderer.shadowMap.enabled = !R.isMobile;
    R.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    R.scene = new THREE.Scene();
    R.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 160);
    R.camera.zoom = 1;

    R.scene.fog = new THREE.FogExp2(0x070b13, 0.0035);
    var hemi = new THREE.HemisphereLight(0x9fc0ff, 0x0a1020, 0.9);
    R.scene.add(hemi);
    var key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(22, 32, 18);
    if (!R.isMobile) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -20;
      key.shadow.camera.right = 20;
      key.shadow.camera.top = 20;
      key.shadow.camera.bottom = -20;
      key.shadow.camera.far = 70;
      key.shadow.bias = -0.0006;
    }
    R.scene.add(key);
    var fill = new THREE.DirectionalLight(0x6f9bff, 0.55);
    fill.position.set(-20, 14, -22);
    R.scene.add(fill);

    // dark ground far below, then the office slab with a faint grid
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600),
      new THREE.MeshStandardMaterial({ color: 0x080d14, roughness: 1, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.92;
    ground.receiveShadow = true;
    R.scene.add(ground);

    var gc = document.createElement('canvas'); gc.width = gc.height = 512;
    var gx = gc.getContext('2d');
    gx.fillStyle = '#0e1622'; gx.fillRect(0, 0, 512, 512);
    gx.strokeStyle = 'rgba(90,130,190,0.16)'; gx.lineWidth = 2;
    for (var gi = 0; gi <= 512; gi += 64) {
      gx.beginPath(); gx.moveTo(gi, 0); gx.lineTo(gi, 512); gx.stroke();
      gx.beginPath(); gx.moveTo(0, gi); gx.lineTo(512, gi); gx.stroke();
    }
    var gtex = new THREE.CanvasTexture(gc);
    gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping;
    R.gtex = gtex;
    R.slabBox = new THREE.Mesh(new THREE.BoxGeometry(40, 0.9, 30),
      new THREE.MeshStandardMaterial({ color: 0x111a27, roughness: 0.9, metalness: 0.08 }));
    R.slabBox.position.y = -0.46;
    R.slabBox.receiveShadow = true;
    R.scene.add(R.slabBox);
    R.slabTop = new THREE.Mesh(new THREE.PlaneGeometry(39.9, 29.9),
      new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.95 }));
    R.slabTop.rotation.x = -Math.PI / 2;
    R.slabTop.position.y = 0.004;
    R.slabTop.receiveShadow = true;
    R.scene.add(R.slabTop);
    R.slabEdges = [];
    var edgeMat = new THREE.MeshBasicMaterial({ color: 0x2b6ea8, transparent: true, opacity: 0.5 });
    for (var ei = 0; ei < 4; ei++) {
      var em = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 1), edgeMat);
      R.slabEdges.push(em);
      R.scene.add(em);
    }
    sizeSlab();

    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(viewport);
    window.addEventListener('resize', resize);

    var down = false, moved = false, sx = 0, sy = 0;
    canvas.addEventListener('pointerdown', function (e) {
      down = true; moved = false; sx = e.clientX; sy = e.clientY;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    });
    canvas.addEventListener('pointermove', function (e) {
      if (down) {
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) + Math.abs(dy) > 7) {
          moved = true;
          R.yaw = Math.max(-0.5, Math.min(0.5, R.yaw + dx * 0.006));
          sx = e.clientX; sy = e.clientY;
          frame(false);
          canvas.style.cursor = 'grabbing';
        }
        return;
      }
      setHover(raycast(e.clientX, e.clientY));
    });
    canvas.addEventListener('pointerup', function (e) {
      down = false;
      canvas.style.cursor = 'grab';
      if (!moved) R.onPick(raycast(e.clientX, e.clientY));
    });
    canvas.addEventListener('pointercancel', function () { down = false; });
    canvas.addEventListener('pointerleave', function () { setHover(null); });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      R.zoomGoal = Math.min(2.6, Math.max(0.62, R.zoomGoal * (e.deltaY > 0 ? 0.92 : 1.08)));
    }, { passive: false });

    R.ready = true;
    R.camera.zoom = R.zoom;
    updateCamera();
    R.raf = requestAnimationFrame(tick);
    return true;
  }

  function resize() {
    if (!R.renderer || !R.viewport) return;
    var w = R.viewport.clientWidth || 1;
    var h = R.viewport.clientHeight || 1;
    R.rect.width = w; R.rect.height = h;
    R.renderer.setSize(w, h, false);
    Object.keys(R.cards).forEach(function (k) {
      var el = R.cards[k];
      if (el) el._hw = el.offsetWidth / 2;
    });
    frame(true);
    updateCamera();
  }

  /* ---------------- public API ---------------- */
  window.__R = R;
  window.OfficeScene = {
    mount: mount,
    bindCards: function (map) {
      R.cards = map || {};
      requestAnimationFrame(function () {
        Object.keys(R.cards).forEach(function (k) {
          var el = R.cards[k];
          if (el) el._hw = el.offsetWidth / 2;
        });
      });
    },
    setOwnerStyle: function (v) {
      var next = (v === 'seat' || v === 'suit' || v === 'off') ? v : 'suit';
      if (next === OWNER.style) return OWNER.style;
      OWNER.style = next; R.sig = ''; R.shape = '';
      return OWNER.style;
    },
    ownerStyle: function () { return OWNER.style; },
    setFigureMode: function (m) {
      var next = (m === 'figures' || m === 'avatar' || m === 'human' || m === 'real') ? m : 'real';
      if (next === 'real' && FIG.hardFallback) {
        /* the user picked realism by hand: honour it and try again */
        FIG.hardFallback = false;
        REAL.fallbackNote = '';
        REAL.failed = {};
        REAL.lazy = DEV.phone;
      }
      if (next === FIG.mode) { R.sig = ''; R.shape = ''; realSayState(); return figMode(); }
      FIG.mode = next; R.sig = ''; R.shape = '';
      if (next === 'real') realSayState();
      return figMode();
    },
    figureNote: function () { return FIG.note || ''; },
    onFigureNote: function (fn) {
      FIG.onNote = (typeof fn === 'function') ? fn : null;
      if (FIG.onNote) { try { FIG.onNote(FIG.note || ''); } catch (e) {} }
    },
    deviceProfile: function () {
      return {
        phone: DEV.phone, weak: DEV.weak, why: DEV.why, mem: DEV.mem, cores: DEV.cores,
        lazy: REAL.lazy, hardFallback: !!FIG.hardFallback, mode: figMode(), note: FIG.note || '',
        loaded: Object.keys(REAL.figures), pending: Object.keys(REAL.pending), failed: Object.keys(REAL.failed)
      };
    },
    figureMode: function () { return figMode(); },
    portraitDataURL: portraitDataURL,
    lookKeys: function () { return LOOK_KEYS.slice(); },
    lookLabels: function () { return LOOK_LABEL; },
    setRooms: function (rooms) {
      var sig = rooms.map(function (r) {
        return r.id + ':' + r.status + ':' + r.accent + ':' + (r.empty ? 1 : 0) + ':' + figMode() + ':' +
          (r.agents || []).map(function (a) { return a.id + a.status + (a.manager ? 'M' : 'S') + (a.look || ''); }).join(',');
      }).join('|');
      if (sig === R.sig) return;
      var shape = rooms.map(function (r) {
        return r.id + ':' + r.accent + ':' + (r.agents || []).map(function (a) {
          return a.id + ':' + (a.look || '') + ':' + (a.color == null ? '-' : a.color);
        }).join(',');
      }).join('|');
      var structural = shape !== R.shape;
      R.shape = shape;
      R.sig = sig;
      if (structural) rebuild(rooms);
      else R.slots.forEach(function (s, i) { updateLook(s, rooms[i]); });
      updateCards();
    },
    setSelected: function (id) {
      R.selected = id;
      R.slots.forEach(function (s) { s.group.position.y = s.group.position.y; });
    },
    setDimmed: function (ids) { R.dim = ids || []; },
    focusRoom: function (id) {
      var s = R.slots.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      if (REAL.lazy && s.figKeys) realWant(s.figKeys);
      R.goal.x = s.group.position.x * 0.55;
      R.goal.z = s.group.position.z * 0.55;
      R.zoomGoal = Math.min(1.35, Math.max(R.zoomGoal, 1.15));
    },
    resetView: function () { R.goal.x = 0; R.goal.z = 0; R.zoomGoal = 1; R.yaw = 0; },
    auditCards: function () {
      var rect = R.canvas.getBoundingClientRect();
      var w = R.rect.width, h = R.rect.height;
      var out = [];
      R.slots.forEach(function (a) {
        var card = R.cards[a.id];
        if (!card) return;
        var cr = card.getBoundingClientRect();
        R.slots.forEach(function (b) {
          if (a === b) return;
          (b.desks || []).forEach(function (dk) {
            var v = new THREE.Vector3(b.group.position.x + dk.x, 0.72, b.group.position.z + dk.z).project(R.camera);
            var sx = rect.left + (v.x * 0.5 + 0.5) * w;
            var sy = rect.top + (-v.y * 0.5 + 0.5) * h;
            if (sx > cr.left - 6 && sx < cr.right + 6 && sy > cr.top - 6 && sy < cr.bottom + 6) {
              out.push(a.id + ' covers desk of ' + b.id);
            }
          });
        });
      });
      return out;
    },
    screenOf: function (id) {
      var s = R.slots.filter(function (x) { return x.id === id; })[0];
      if (!s) return null;
      var rect = R.canvas.getBoundingClientRect();
      var v = new THREE.Vector3(s.group.position.x, 0.4, s.group.position.z).project(R.camera);
      return { x: rect.left + (v.x * 0.5 + 0.5) * R.rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * R.rect.height };
    },
    handoff: function (fromId, toId, opts) {
      opts = opts || {};
      var A = R.actors[fromId], B = R.actors[toId];
      if (!A || !B || fromId === toId) return false;
      var gx = B.homeX + 0.30 * (B.side || 1), gz = B.homeZ + 0.22;
      var pts = findPath(A.x, A.z, gx, gz) || [{ x: gx, z: gz }];
      var back = findPath(gx, gz, A.homeX, A.homeZ) || [];
      var stops = pts.map(function (p) { return { x: p.x, z: p.z }; });
      var home = back.map(function (p) { return { x: p.x, z: p.z }; });
      A.queue = stops.concat([{ pause: opts.wait || 1500 }], home, [{ x: A.homeX, z: A.homeZ }]);
      A.state = 'walk';
      A.away = true;
      return true;
    },
    gather: function (ids) {
      var hall = R.slots.filter(function (s) { return s.id === '__hall'; })[0];
      if (!hall) return 0;
      var n = 0;
      var seats = (hall.seats && hall.seats.length) ? hall.seats : [[0, 0]];
      (ids || []).slice(0, seats.length).forEach(function (id, k) {
        var A = R.actors[id];
        if (!A) return;
        var q = seats[k];
        var sx = hall.wx + q[0], sz = hall.wz + q[1];
        var pts = findPath(A.x, A.z, sx, sz) || [{ x: sx, z: sz }];
        A.queue = pts.concat([{ seat: true }]);
        A.state = 'walk';
        A.seatYaw = Math.atan2(q[0], q[1]);
        n++;
      });
      return n;
    },
    dismiss: function () {
      var n = 0;
      Object.keys(R.actors).forEach(function (id) {
        var A = R.actors[id];
        if (A.state !== 'seat') return;
        var back = findPath(A.x, A.z, A.homeX, A.homeZ) || [];
        A.queue = back.concat([{ x: A.homeX, z: A.homeZ }]);
        A.state = 'walk';
        A.avatar.position.y = 0;
        n++;
      });
      return n;
    },
    hold: function (id, ms) {
      var A = R.actors[id];
      if (!A) return false;
      if (A.state === 'pause') A.timer = Math.max(A.timer, ms / 1000);
      else if (A.state === 'walk' && A.queue[0] && A.queue[0].pause != null) A.queue[0].pause = Math.max(A.queue[0].pause, ms);
      return true;
    },
    setActivity: function (id, act) {
      var a = R.actors[id];
      if (!a) return false;
      a.activity = act === 'working' ? 'working' : 'idle';
      return true;
    },
    walk: function (fromId, toId, opts) { return this.handoff(fromId, toId, opts); },
    setSpeed: function (mult) { R.speedMul = mult || 1; return R.speedMul; },
    onContextLost: function (fn) { R.onContextLost = fn; },
    diagnostics: function () {
      var c = R.canvas, gl = null, probe = { webgl2: false, webgl1: false, version: '', vendor: '', renderer: '', maxTex: 0, error: '' };
      try { gl = (R.renderer && R.renderer.getContext) ? R.renderer.getContext() : null; } catch (e) { gl = null; }
      try {
        var t = document.createElement('canvas');
        var g2 = t.getContext('webgl2');
        if (g2) probe.webgl2 = true;
        var g1 = g2 || t.getContext('webgl') || t.getContext('experimental-webgl');
        if (!g2 && g1) probe.webgl1 = true;
        if (g1) {
          probe.version = String(g1.getParameter(g1.VERSION) || '');
          probe.vendor = String(g1.getParameter(g1.VENDOR) || '');
          probe.renderer = String(g1.getParameter(g1.RENDERER) || '');
          var dbg = g1.getExtension('WEBGL_debug_renderer_info');
          if (dbg) {
            probe.renderer = String(g1.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || probe.renderer);
            probe.vendor = String(g1.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || probe.vendor);
          }
          probe.maxTex = g1.getParameter(g1.MAX_TEXTURE_SIZE) || 0;
          probe.error = g1.getError();
        } else { probe.error = 'no context'; }
      } catch (e) { probe.error = String((e && e.message) || e); }
      if (gl && !R.diag.checked) {
        try { R.diag.glError = gl.getError(); R.diag.checked = true; } catch (e) {}
      }
      var info = (R.renderer && R.renderer.info && R.renderer.info.render) ? R.renderer.info.render : null;
      return {
        mounted: !!R.renderer, mountError: R.diag.error, probe: probe,
        dpr: window.devicePixelRatio || 1,
        canvasCss: c ? [c.clientWidth, c.clientHeight] : null,
        canvasBuf: c ? [c.width, c.height] : null,
        viewport: R.viewport ? [R.viewport.clientWidth, R.viewport.clientHeight] : null,
        rect: [Math.round(R.rect.width), Math.round(R.rect.height)],
        frames: R.diag.frames, msSinceFrame: R.diag.lastFrame ? (Date.now() - R.diag.lastFrame) : null,
        raf: !!R.raf, contextLost: R.diag.lost, restored: R.diag.restored, glError: R.diag.glError,
        shadows: R.renderer ? !!R.renderer.shadowMap.enabled : null,
        rooms: R.slots.length, drawCalls: info ? info.calls : null, triangles: info ? info.triangles : null,
        cameraZoom: R.camera ? R.camera.zoom : null, reduceMotion: R.reduce, mobile: R.isMobile,
        figureMode: figMode(), figureNote: FIG.note || '', figureLazy: REAL.lazy, figureHardFallback: !!FIG.hardFallback,
        figuresLoaded: Object.keys(REAL.figures), figuresPending: Object.keys(REAL.pending), figuresFailed: Object.keys(REAL.failed)
      };
    },
    debugPath: function (fromId, toId) {
      var A = R.actors[fromId], B = R.actors[toId];
      if (!A || !B) return null;
      var gx = B.homeX + 0.30 * (B.side || 1), gz = B.homeZ + 0.22;
      return {
        from: { x: A.x, z: A.z, home: [A.homeX, A.homeZ] },
        to: { home: [B.homeX, B.homeZ], goal: [gx, gz] },
        rooms: R.slots.map(function (s) { return { id: s.id, wx: s.wx, wz: s.wz, desks: s.desks }; }),
        path: findPath(A.x, A.z, gx, gz)
      };
    },
    actors: function (id) {
      var out = [];
      R.slots.forEach(function (s) {
        (s.actors || []).forEach(function (a) {
          if (id && a.id !== id) return;
          out.push({
            id: a.id, room: s.id, state: a.state, activity: a.activity, status: a.status,
            x: +a.x.toFixed(2), z: +a.z.toFixed(2),
            seatY: +(a.baseY || 0).toFixed(3), legX: a.legs ? +a.legs.rotation.x.toFixed(2) : 0,
            away: (Math.abs(a.x - a.homeX) + Math.abs(a.z - a.homeZ)) > 0.3
          });
        });
      });
      return out;
    },
    motionSample: function () {
      var out = [];
      R.slots.forEach(function (s) {
        var a = (s.actors || [])[0];
        out.push({
          id: s.id,
          status: (s.screenStatus && s.screenStatus[0]) || '',
          screen: (s.screens && s.screens[0]) ? +s.screens[0].emissiveIntensity.toFixed(3) : null,
          band: (s.bands && s.bands[0]) ? (s.bands[0].visible ? +s.bands[0].position.y.toFixed(3) : null) : null,
          arm: (a && a.arm) ? +a.arm.rotation.x.toFixed(3) : null,
          y: (a && a.avatar) ? +a.avatar.position.y.toFixed(3) : null
        });
      });
      return out;
    },
    deskCount: function (id) {
      var s = R.slots.filter(function (x) { return x.id === id; })[0];
      return s ? s.desks.length : 0;
    },
    fillRatio: function () {
      return { hh: R.hh, dirY: R.dirY, ratio: R.rect.height ? (R.rect.height / (2 * R.hh * R.camera.zoom)) : 0 };
    },
    setShadows: function (on) {
      R.renderer.shadowMap.enabled = !!on;
      R.scene.traverse(function (o) { if (o.material) o.material.needsUpdate = true; });
    },
    debug: function () {
      var lights = R.scene.children.filter(function (o) { return o.isLight; })
        .map(function (o) { return o.type + ':' + o.intensity; });
      var em = null;
      R.world.traverse(function (o) {
        if (!em && o.material && o.material.emissive && o.material.emissiveIntensity > 0.5) {
          em = o.material.emissive.getHexString() + '@' + o.material.emissiveIntensity;
        }
      });
      return {
        slots: R.slots.length,
        cards: Object.keys(R.cards).length,
        zoom: R.zoom,
        w: R.rect.width, h: R.rect.height,
        webgl: !!(R.renderer && R.renderer.getContext()),
        output: R.renderer ? R.renderer.outputColorSpace : null,
        tone: R.renderer ? R.renderer.toneMapping : null,
        lights: lights,
        emissiveSample: em,
        hh: R.hh
      };
    }
  };

  function updateLook(slot, room) {
    if (!room || slot.empty || room.empty) return;
    var hex = STATUS_HEX[room.status] || 0x38d6b6;
    if (slot.rings) slot.rings.forEach(function (r) { r.material.color.setHex(hex); });
    var list = (room.agents || []).slice().sort(function (a, b) { return (b.manager ? 1 : 0) - (a.manager ? 1 : 0); });
    if (slot.screens) slot.screens.forEach(function (m, i) {
      var a = list[i];
      m.emissive.setHex(a ? (STATUS_HEX[a.status] || hex) : hex);
    });
  }
})();
/* dev only: ?optsheet=1 opens the settings sheet for a check */
(function () {
  if (!/optsheet/.test(location.search)) return;
  setTimeout(function () {
    try { window.__office.openSettings(); } catch (e) { document.title = 'optsheet ' + e.message; }
  }, 2500);
})();
