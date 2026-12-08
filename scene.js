/* Mohamed Saied Businesses — isometric 3D office (Three.js, no build step) */
(function () {
  'use strict';

  var THREE = window.THREE;
  if (!THREE) { window.OfficeScene = null; return; }

  var S = 4.4;      // room size
  var G = 1.45;     // gap between rooms
  var WALL_H = 1.15;
  var CARD_Y = 2.3;

  var STATUS_HEX = { active: 0x38d6b6, waiting: 0xf2b544, done: 0x43d97f, paused: 0x8a97ae };

  var R = {
    canvas: null, viewport: null, renderer: null, scene: null, camera: null, world: null,
    slots: [], pickables: [], cards: {}, sig: '', selected: null, dim: [], hovered: null,
    yaw: 0, zoom: 1, cols: 2, rows: 2, W: 0, D: 0,
    target: new THREE.Vector3(0, 0.45, 0), goal: { x: 0, z: 0 }, zoomGoal: 1, hh: 0, hhGoal: 0, vShift: 0, vShiftGoal: 0,
    rect: { width: 1, height: 1 }, onPick: null, reduce: false, ready: false,
    clock: 0, last: 0, isMobile: false, dirY: 1.34
  };

  /* ---------------- material / geometry helpers ---------------- */
  function mat(color, opts) {
    var o = { color: color, roughness: 0.82, metalness: 0.12 };
    if (opts) for (var k in opts) o[k] = opts[k];
    return new THREE.MeshStandardMaterial(o);
  }
  function box(w, h, d, m) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); }

  /* ---------------- one room ---------------- */
  function buildRoom(room, index) {
    var g = new THREE.Group();
    var col = index % R.cols, row = Math.floor(index / R.cols);
    var x = col * (S + G) - R.W / 2 + S / 2;
    var z = row * (S + G) - R.D / 2 + S / 2;
    g.position.set(x, 0, z);

    var accent = room.empty ? 0x2b3646 : (room.accent || 0x38d6b6);
    var statusHex = room.empty ? 0x2b3646 : (STATUS_HEX[room.status] || 0x38d6b6);

    // floor plate
    var floorMat = mat(room.empty ? 0x1d2734 : 0x2c3b53, { roughness: 0.88, metalness: 0.16 });
    var floor = box(S, 0.2, S, floorMat);
    floor.position.y = 0.1;
    floor.receiveShadow = true;
    floor.userData = { id: room.id, empty: !!room.empty };
    g.add(floor);
    R.pickables.push(floor);

    // inner tile
    var inner = new THREE.Mesh(new THREE.PlaneGeometry(S - 0.55, S - 0.55),
      mat(room.empty ? 0x222c3a : 0x34455f, { roughness: 0.95 }));
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.205;
    inner.receiveShadow = true;
    inner.userData = { id: room.id, empty: !!room.empty };
    g.add(inner);
    R.pickables.push(inner);

    // walls on the far sides (-x, -z)
    var wallMat = mat(0x44546b, { roughness: 0.7, metalness: 0.22 });
    var back = box(S, WALL_H, 0.16, wallMat);
    back.position.set(0, WALL_H / 2 + 0.1, -S / 2 + 0.08);
    back.castShadow = true; back.receiveShadow = true;
    g.add(back);
    var side = box(0.16, WALL_H, S, wallMat);
    side.position.set(-S / 2 + 0.08, WALL_H / 2 + 0.1, 0);
    side.castShadow = true; side.receiveShadow = true;
    g.add(side);

    // wall top trim in the project accent
    var trimMat = new THREE.MeshStandardMaterial({
      color: accent, emissive: accent, emissiveIntensity: room.empty ? 0.06 : 0.75, roughness: 0.45
    });
    var trimB = box(S, 0.055, 0.19, trimMat);
    trimB.position.set(0, WALL_H + 0.12, -S / 2 + 0.08);
    g.add(trimB);
    var trimS = box(0.19, 0.055, S, trimMat);
    trimS.position.set(-S / 2 + 0.08, WALL_H + 0.12, 0);
    g.add(trimS);

    var slot = {
      id: room.id, empty: !!room.empty, col: col, row: row, group: g, ring: null, avatar: null,
      screen: null, lift: 0, phase: index * 0.9, anchor: new THREE.Vector3(x, CARD_Y, z)
    };

    if (room.empty) {
      // dashed outline + plus, marking an empty room ready for an agent
      var lineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(S - 0.5, 0.02, S - 0.5));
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
      // status ring on the floor
      var ring = new THREE.Mesh(
        new THREE.RingGeometry(1.42, 1.58, 56),
        new THREE.MeshBasicMaterial({ color: statusHex, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.225;
      g.add(ring);
      slot.ring = ring;

      // desk
      var desk = new THREE.Group();
      desk.position.set(0.3, 0, 0.15);
      var topMat = mat(0x55647a, { roughness: 0.58, metalness: 0.25 });
      var top = box(1.75, 0.09, 0.85, topMat);
      top.position.y = 0.62; top.castShadow = true; top.receiveShadow = true;
      desk.add(top);
      var legMat = mat(0x3a4757, { roughness: 0.8 });
      [[-0.78, -0.34], [0.78, -0.34], [-0.78, 0.34], [0.78, 0.34]].forEach(function (p) {
        var leg = box(0.08, 0.6, 0.08, legMat);
        leg.position.set(p[0], 0.3, p[1]);
        leg.castShadow = true;
        desk.add(leg);
      });
      // monitor
      var mon = new THREE.Group();
      mon.position.set(0, 0.665, -0.24);
      var monBody = box(0.78, 0.46, 0.05, mat(0x2b3648, { roughness: 0.5, metalness: 0.4 }));
      monBody.position.y = 0.26; monBody.castShadow = true;
      mon.add(monBody);
      var stand = box(0.09, 0.16, 0.09, mat(0x161d28, { roughness: 0.6 }));
      stand.position.y = 0.06; mon.add(stand);
      var screen = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.37),
        new THREE.MeshStandardMaterial({
          color: 0x0b1220, emissive: statusHex, emissiveIntensity: 0.85,
          roughness: 0.35, metalness: 0
        }));
      screen.position.set(0, 0.26, 0.031);
      mon.add(screen);
      slot.screen = screen;
      desk.add(mon);
      // a couple of papers on the desk
      var paper = box(0.34, 0.015, 0.24, mat(0x3b4759, { roughness: 0.9 }));
      paper.position.set(-0.52, 0.675, 0.2);
      desk.add(paper);
      g.add(desk);

      // chair
      var chair = new THREE.Group();
      chair.position.set(0.3, 0, 1.12);
      var seat = box(0.52, 0.08, 0.5, mat(0x415063, { roughness: 0.75 }));
      seat.position.y = 0.46; seat.castShadow = true;
      chair.add(seat);
      var backRest = box(0.52, 0.52, 0.08, mat(0x415063, { roughness: 0.75 }));
      backRest.position.set(0, 0.72, 0.24); backRest.castShadow = true;
      chair.add(backRest);
      var pole = box(0.08, 0.44, 0.08, mat(0x1c2532, { roughness: 0.7 }));
      pole.position.y = 0.24;
      chair.add(pole);
      g.add(chair);

      // the agent
      if (room.agent !== false) {
        var agent = new THREE.Group();
        agent.position.set(0.3, 0, 0.98);
        var bodyMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55, metalness: 0.1 });
        var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.3, 4, 12), bodyMat);
        body.position.y = 0.78; body.castShadow = true;
        agent.add(body);
        var head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 18, 14),
          mat(0xe8d6c0, { roughness: 0.75 }));
        head.position.y = 1.16; head.castShadow = true;
        agent.add(head);
        var visor = box(0.26, 0.07, 0.06, new THREE.MeshStandardMaterial({
          color: 0x0b1220, emissive: statusHex, emissiveIntensity: 0.9, roughness: 0.4
        }));
        visor.position.set(0, 1.18, -0.16);
        agent.add(visor);
        g.add(agent);
        slot.avatar = agent;
      }

      // plant in the corner
      var pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 12), mat(0x26333f, { roughness: 0.85 }));
      pot.position.set(1.5, 0.32, -1.5); pot.castShadow = true;
      g.add(pot);
      var leaves = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10),
        mat(0x3d8a68, { roughness: 0.9 }));
      leaves.position.set(1.5, 0.66, -1.5); leaves.scale.set(1, 0.85, 1); leaves.castShadow = true;
      g.add(leaves);
    }

    R.world.add(g);
    R.slots.push(slot);
    return slot;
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
    disposeWorld();
    R.world = new THREE.Group();
    R.scene.add(R.world);
    R.cols = rooms.length <= 2 ? 2 : (rooms.length <= 4 ? 2 : 3);
    R.rows = Math.max(1, Math.ceil(rooms.length / R.cols));
    R.W = R.cols * S + (R.cols - 1) * G;
    R.D = R.rows * S + (R.rows - 1) * G;
    rooms.forEach(function (r, i) { buildRoom(r, i); });
    frame(true);
    R.slots.forEach(function (s) {
      s.group.scale.set(0.001, 0.001, 0.001);
      s.spawn = 0;
    });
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
    R.dirY = aspect < 1.05 ? 2.45 : 1.34;
    updateCamera();
    R.camera.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(R.camera.matrixWorld).invert();
    var hx = Math.max(R.W, 6) / 2, hz = Math.max(R.D, 6) / 2, top = 3.2;
    var maxX = 0.1, minY = 1e9, maxY = -1e9, v = new THREE.Vector3();
    for (var i = 0; i < 8; i++) {
      v.set((i & 1 ? 1 : -1) * hx, (i & 2 ? top : 0), (i & 4 ? 1 : -1) * hz);
      v.applyMatrix4(inv);
      if (Math.abs(v.x) > maxX) maxX = Math.abs(v.x);
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
    var pad = aspect < 1.05 ? 1.13 : 1.06;
    var halfH = ((maxY - minY) / 2) * pad;
    var halfW = maxX * pad;
    var hh = Math.max(halfH, halfW / aspect);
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
    var t = now / 1000;
    var dt = Math.min(0.05, t - (R.last || t));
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
      if (s.avatar && !R.reduce) {
        s.avatar.position.y = Math.sin(t * 1.5 + s.phase) * 0.022;
      }
      if (s.ring && !R.reduce) {
        var k = 0.42 + Math.sin(t * 1.8 + s.phase) * 0.16;
        s.ring.material.opacity = k;
      }
      if (s.screen && !R.reduce) {
        s.screen.material.emissiveIntensity = 0.72 + Math.sin(t * 2.2 + s.phase) * 0.18;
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
      return false;
    }
    R.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, R.isMobile ? 2 : 2));
    R.renderer.outputColorSpace = THREE.SRGBColorSpace;
    R.renderer.shadowMap.enabled = !R.isMobile;
    R.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    R.scene = new THREE.Scene();
    R.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 160);
    R.camera.zoom = 1;

    var hemi = new THREE.HemisphereLight(0xd2e4ff, 0x24313f, 1.5);
    R.scene.add(new THREE.AmbientLight(0x7e93ad, 0.75));
    R.scene.add(hemi);
    var key = new THREE.DirectionalLight(0xfff4e6, 1.7);
    key.position.set(14, 20, 12);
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
    var fill = new THREE.DirectionalLight(0x6aa6d8, 0.75);
    fill.position.set(-16, 10, -14);
    R.scene.add(fill);

    var ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: 0x1a2532, roughness: 1, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    R.scene.add(ground);

    var grid = new THREE.GridHelper(240, 120, 0x26344a, 0x18212e);
    grid.position.y = -0.015;
    grid.material.transparent = true;
    grid.material.opacity = 0.65;
    R.scene.add(grid);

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
    setRooms: function (rooms) {
      var sig = rooms.map(function (r) { return r.id + ':' + r.status + ':' + r.accent + ':' + (r.empty ? 1 : 0); }).join('|');
      if (sig === R.sig) return;
      var structural = sig.split('|').map(function (s) { return s.split(':')[0]; }).join(',') !==
        (R.sig ? R.sig.split('|').map(function (s) { return s.split(':')[0]; }).join(',') : '');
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
          var v = new THREE.Vector3(b.group.position.x + 0.3, 0.75, b.group.position.z + 0.15).project(R.camera);
          var sx = rect.left + (v.x * 0.5 + 0.5) * w;
          var sy = rect.top + (-v.y * 0.5 + 0.5) * h;
          if (sx > cr.left - 6 && sx < cr.right + 6 && sy > cr.top - 6 && sy < cr.bottom + 6) {
            out.push(a.id + ' covers desk of ' + b.id);
          }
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
    if (slot.ring) slot.ring.material.color.setHex(hex);
    if (slot.screen) slot.screen.material.emissive.setHex(hex);
  }
})();
