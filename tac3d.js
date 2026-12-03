/* tac3d.js — the 3D view of the 11 v 11 Tactics Simulator.
   It draws whatever the match engine (tacengine.js, global TS) is doing: 22 jointed players with kits and numbers, the ball, goals, a stadium,
   five camera modes. Positions are interpolated between the engine's 0.1 s steps so the play is smooth at any speed.
   Needs three.min.js and nom3d.js (global N3). Engine coordinates: x 0..105 along the pitch, y 0..68 across it; the 3D world is centred:
   X = x - 52.5, Z = y - 34 (a player facing +x has his right side at +z). */
var T3 = (function () {
  'use strict';
  var PL = 105, PW = 68, CX = 52.5, CY = 34, HL = 52.5, HW = 34, BR = 0.12, DT = 0.1;
  var clamp = N3.clamp, lerp = N3.lerp;
  var T3 = { ready: false, cam: 'broadcast', night: true, quality: 0, followId: -1, ringOn: true, labelOn: true, lastError: '' };
  var renderer, scene, camera, S, ball, amb, M = null, K = null, rigs = {}, rigList = [];
  var cam = { pos: new THREE.Vector3(0, 24, 60), look: new THREE.Vector3(0, 0, 0), hfov: 56, orbit: 0 };
  var tp = new THREE.Vector3(), tl = new THREE.Vector3();
  var ring = null, label = null, labelId = -2, qAcc = 0, qN = 0, focusT = 0, rng = N3.rng32(7), lastBallV = 0, sfxT = 0, camShake = 0;

  function rgb(c) { var k = new THREE.Color(c); return [k.r * 255, k.g * 255, k.b * 255]; }
  function cdist(a, b) { var x = rgb(a), y = rgb(b), r = x[0] - y[0], g = x[1] - y[1], bl = x[2] - y[2]; return Math.sqrt(r * r * 0.9 + g * g * 1.2 + bl * bl * 0.8); }
  function lum(c) { var x = rgb(c); return (0.299 * x[0] + 0.587 * x[1] + 0.114 * x[2]) / 255; }
  function farthest(list, avoid) { var best = list[0], bs = -1; list.forEach(function (c) { var m = 1e9; avoid.forEach(function (x) { m = Math.min(m, cdist(c, x)); }); if (m > bs) { bs = m; best = c; } }); return best; }
  var GKC = ['#ffd23f', '#2ee59d', '#ff7a1a', '#ec4899', '#7c5cff', '#22d3ee'];
  function mkKit(main, name) { var l = lum(main); return { main: main, trim: l > 0.6 ? '#14203a' : '#ffffff', shorts: l > 0.6 ? '#14203a' : (l < 0.22 ? '#eeeeee' : '#ffffff'), socks: main, style: [0, 0, 1, 2, 3][N3.hashStr(name || 'x') % 5] }; }
  function pickKits(m) {
    var h = m.teams[0].color || '#d63c3c', a = m.teams[1].color || '#3c6fd6', a2 = m.teams[1].color2;
    if (cdist(h, a) < 120 && a2 && cdist(h, a2) >= 120) a = a2;
    if (cdist(h, a) < 120) a = lum(h) > 0.5 ? '#16254a' : '#f3f3f3';
    if (cdist(h, a) < 120) a = '#f5d90a';
    var k = { team: [mkKit(h, m.teams[0].name), mkKit(a, m.teams[1].name)] };
    var g0 = farthest(GKC, [h, a]), g1 = farthest(GKC.filter(function (c) { return c !== g0; }), [h, a, g0]);
    k.gk = [mkKit(g0, 'gk0'), mkKit(g1, 'gk1')];
    k.gk.forEach(function (g) { g.style = 0; g.trim = '#111111'; g.shorts = '#111111'; g.socks = '#111111'; });
    return k;
  }
  function disposeNode(o) { o.traverse(function (n) { if (n.geometry) n.geometry.dispose(); if (n.material) { if (Array.isArray(n.material)) n.material.forEach(function (x) { x.dispose(); }); else n.material.dispose(); } }); }
  function clearRigs() { rigList.forEach(function (r) { scene.remove(r.root); disposeNode(r.root); }); rigs = {}; rigList = []; }

  function rigFor(P) {
    var r = rigs[P.id]; if (r) return r;
    var t = P.team, gk = P.slot === 0, kit = gk ? K.gk[t] : K.team[t], hh = N3.hashStr(P.name + ':' + P.num);
    r = N3.player({ kit: kit.main, trim: kit.trim, shorts: kit.shorts, socks: kit.socks, kitStyle: kit.style, number: P.num, name: P.name + P.id, gk: gk, height: 0.95 + (hh % 14) / 100 + (gk ? 0.04 : 0), build: 0.94 + ((hh >> 5) % 12) / 100 });
    r.pid = P.id; r.kickFoot = (hh & 1) ? 1 : -1; r.sp = 0; r.slide = false; r.lastTk = 99; r.vis = false; r.gkRig = gk; r.root.visible = false;
    scene.add(r.root); rigs[P.id] = r; rigList.push(r); return r;
  }
  function makeLabel() {
    var cv = N3.canvas(256, 64), tex = new THREE.CanvasTexture(cv), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
    sp.scale.set(4.4, 1.1, 1); sp.renderOrder = 10; sp.visible = false; sp.userData = { cv: cv, tex: tex }; return sp;
  }
  function setLabel(P) {
    var ud = label.userData, g = ud.cv.getContext('2d'), c = M.teams[P.team].color || '#fff', nm = P.name.split(' ').slice(-1)[0];
    g.clearRect(0, 0, 256, 64); g.fillStyle = 'rgba(8,10,24,.82)'; g.fillRect(8, 8, 240, 48); g.fillStyle = c; g.fillRect(8, 8, 8, 48);
    g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif'; g.textBaseline = 'middle'; g.fillText('' + P.num, 24, 33); g.font = 'bold 24px sans-serif'; g.fillText(nm.length > 13 ? nm.slice(0, 12) + '.' : nm, 62, 33);
    ud.tex.needsUpdate = true;
  }

  function applyAtmo() {
    var night = T3.night, dens = clamp(((M && M.dens) || 0.8), 0.1, 1);
    if (night) { scene.background = S.nightBG; scene.fog = S.nightFog; S.sun.intensity = 0.72; S.hemi.intensity = 0.78; amb.intensity = 0; }
    else { scene.background = new THREE.Color(0x8cc4ee); scene.fog = new THREE.Fog(0xbad8ee, 170, 430); S.sun.intensity = 1.05; S.hemi.intensity = 1.0; amb.intensity = 0.22; }
    S.lamps.forEach(function (l) { l.visible = night; });
    S.ground.material.color.set(night ? 0x0d1424 : 0x58764a);
    if (K) S.setTeams(K.team[0].main, K.team[1].main, dens, !night);
  }

  // ---- public ----------------------------------------------------------------------------------------------------------------------
  T3.supported = function () { return N3.supported(); };
  T3.init = function (cv) {
    if (!N3.supported()) return false;
    try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); } catch (e) { T3.lastError = String(e); return false; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75)); renderer.setSize(cv.clientWidth || window.innerWidth, cv.clientHeight || window.innerHeight, false);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(56, (cv.clientWidth || window.innerWidth) / (cv.clientHeight || window.innerHeight), 0.1, 700);
    S = N3.stadium(scene, { shadows: true, shadowSize: 1024 });
    amb = new THREE.AmbientLight(0xffffff, 0); scene.add(amb);
    ball = N3.ball(BR); scene.add(ball.group);
    ring = N3.ring(0.62, 0.78, 0xffffff, 0.95); ring.visible = false; scene.add(ring);
    label = makeLabel(); scene.add(label);
    T3.canvas = cv; T3.ready = true; T3.resize();
    window.addEventListener('resize', T3.resize);
    return true;
  };
  T3.resize = function () {
    if (!renderer) return; var cv = T3.canvas, w = cv.clientWidth || window.innerWidth, h = cv.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  T3.setMatch = function (m, opt) {
    if (!T3.ready) return; M = m; opt = opt || {}; M.dens = opt.dens != null ? opt.dens : 0.85;
    clearRigs(); K = pickKits(m); labelId = -2;
    m.teams.forEach(function (T) { T.slots.forEach(function (P) { if (P) rigFor(P); }); });
    applyAtmo(); cam.pos.set(0, 24, 60); cam.look.set(0, 0, 0); T3.followId = -1;
    N3.ballAt(ball, 0, BR, 0, false);
  };
  T3.kits = function () { return K; };
  T3.pickKits = pickKits;
  T3.setCam = function (c) { T3.cam = c; };
  T3.setNight = function (on) { T3.night = !!on; if (T3.ready && M) applyAtmo(); };
  T3.setQuality = function (q) {
    T3.quality = q; if (!renderer) return;
    if (q === 0) { S.sun.castShadow = true; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75)); }
    else if (q === 1) { S.sun.castShadow = false; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.2)); }
    else { S.sun.castShadow = false; renderer.setPixelRatio(0.8); }
    T3.resize();
  };
  T3.shake = function (v) { camShake = Math.max(camShake, v || 0.5); };

  // engine events -> sound, crowd and net
  T3.event = function (e, quiet) {
    if (!T3.ready || !e) return;
    var dirX = e.team != null && M ? M.teams[e.team].dir : 1;
    if (e.type === 'goal') { if (!quiet) { S.cheer(1); N3.sfx('net', 0.9); N3.sfx('cheer', 1); T3.shake(0.5); } var gs = M.ball.x > CX ? 1 : -1; N3.netHit(S.goals[gs], 16); }
    else if (e.type === 'post') { if (!quiet) N3.sfx('post', 0.9); }
    else if (e.type === 'save') { if (!quiet) { N3.sfx('save', 0.8); S.cheer(0.25); } }
    else if (e.type === 'miss' || e.type === 'block') { if (!quiet) N3.sfx('ooh', 0.5); }
    else if (e.type === 'foul' || e.type === 'offside' || e.type === 'pen' || e.type === 'yellow' || e.type === 'red') { if (!quiet) N3.sfx('whistle', 0.5); }
    else if (e.type === 'ko' || e.type === 'ht' || e.type === 'ft') { if (!quiet) N3.sfx('whistle', 0.7); }
  };

  function camTarget(mode, bx, bz, a) {
    var B = M.ball, hf = 56, rate = 2.4, lrate = 3.4, own = B.owner ? B.owner.team : (B.lastTeam >= 0 ? B.lastTeam : 0), dir = M.teams[own].dir;
    if (mode === 'tactical') { tp.set(bx * 0.12, 96, 30); tl.set(bx * 0.12, 0, -1); hf = 74; rate = 1.6; lrate = 2.2; }
    else if (mode === 'low') { tp.set(bx * 0.9, 3.4, HW + 5); tl.set(bx + dir * 9, 0.6, bz * 0.45); hf = 74; rate = 3; lrate = 4.5; }
    else if (mode === 'follow') { tp.set(bx - dir * 17, 9.5, bz * 0.7); tl.set(bx + dir * 9, 0.4, bz * 0.7); hf = 72; rate = 2.2; lrate = 3.4; }
    else if (mode === 'end') { var side = bx >= 0 ? 1 : -1; tp.set(side * (HL + 17), 8.5, bz * 0.35); tl.set(bx, 0.8, bz); hf = 58; rate = 1.8; lrate = 3.2; }
    else if (mode === 'player') {
      var P = M.byId[T3.followId] || (B.owner || null);
      if (P) { var r = rigs[P.id], px = lerp(P.px, P.x, a) - CX, pz = lerp(P.py, P.y, a) - CY, fx = P.fx || 1, fy = P.fy || 0; tp.set(px - fx * 7, 3.6, pz - fy * 7); tl.set(px + fx * 10 + (bx - px) * 0.2, 1.0, pz + fy * 10 + (bz - pz) * 0.2); hf = 80; rate = 4; lrate = 5; }
    }
    else if (mode === 'auto') {                                                  // broadcast, with cut-ins for set pieces and goals
      var rs = M.rs;
      if (M.state === 'goal' && M.celeb && M.celeb.p >= 0 && M.byId[M.celeb.p]) {
        var sc = M.byId[M.celeb.p], sx = lerp(sc.px, sc.x, a) - CX, sz = lerp(sc.py, sc.y, a) - CY; cam.orbit += 0.012;
        tp.set(sx + Math.cos(cam.orbit) * 9, 2.6, sz + Math.sin(cam.orbit) * 9); tl.set(sx, 1.4, sz); hf = 60; rate = 2.6; lrate = 5;
      } else if (rs && (rs.type === 'corner' || rs.type === 'penalty' || rs.type === 'freekick') && Math.abs(bx) > 24) {
        var sd = bx >= 0 ? 1 : -1; tp.set(sd * (HL + 6), 7.5, bz * 0.5); tl.set(sd * (HL - 12), 1.6, 0); hf = 62; rate = 2; lrate = 3.2;
      } else return camTarget('broadcast', bx, bz, a);
    }
    else { tp.set(bx * 0.62, 26, HW + 27); tl.set(bx * 0.8, 0, bz * 0.1 + 1); hf = 70; rate = 2.2; lrate = 3.2; }
    return { hf: hf, rate: rate, lrate: lrate };
  }
  function updateCamera(dt, bx, bz, a) {
    var c = camTarget(T3.cam, bx, bz, a), kk = 1 - Math.exp(-dt * c.rate), kl = 1 - Math.exp(-dt * c.lrate);
    tp.x = clamp(tp.x, -HL - 40, HL + 40); tp.z = clamp(tp.z, -HW - 40, HW + 32); tp.y = Math.max(0.9, tp.y);
    cam.pos.lerp(tp, kk); cam.look.lerp(tl, kl); cam.hfov += (c.hf - cam.hfov) * (1 - Math.exp(-dt * 3));
    camera.fov = clamp(2 * Math.atan(Math.tan(cam.hfov * Math.PI / 360) / camera.aspect) * 180 / Math.PI, 24, 95);
    camera.position.copy(cam.pos);
    if (camShake > 0.01) { camera.position.x += (rng() - 0.5) * camShake * 0.6; camera.position.y += (rng() - 0.5) * camShake * 0.4; camShake *= Math.exp(-dt * 5); }
    camera.lookAt(cam.look); camera.updateProjectionMatrix();
  }

  // draw one frame. a = how far (0..1) we are between the engine's previous step and its latest; dt = real seconds; rate = playback speed
  T3.frame = function (a, dt, rate) {
    if (!T3.ready || !M) return;
    dt = Math.min(dt || 0.016, 0.1); rate = rate || 1; a = clamp(a, 0, 1);
    var dp = dt * Math.min(rate, 2.5), t, i, P, r, B = M.ball, bx = lerp(B.px, B.x, a) - CX, bz = lerp(B.py, B.y, a) - CY, by = Math.max(0, lerp(B.pz, B.z, a));
    if (Math.hypot(B.x - B.px, B.y - B.py) > 8) { bx = B.x - CX; bz = B.y - CY; by = B.z; }
    for (t = 0; t < 2; t++) {
      var T = M.teams[t], sq = T.squad;
      for (i = 0; i < sq.length; i++) {
        P = sq[i]; var on = P.slot >= 0 && !P.off && !P.red;
        r = rigs[P.id]; if (!r) { if (!on) continue; r = rigFor(P); }
        else if (on && r.gkRig !== (P.slot === 0)) { scene.remove(r.root); disposeNode(r.root); rigList.splice(rigList.indexOf(r), 1); delete rigs[P.id]; r = rigFor(P); }
        if (r.vis !== on) { r.vis = on; r.root.visible = on; if (on && r.num !== P.num) r.setNumber(P.num); }
        if (!on) continue;
        var jump = Math.hypot(P.x - P.px, P.y - P.py) > 5, x = jump ? P.x : lerp(P.px, P.x, a), y = jump ? P.y : lerp(P.py, P.y, a);
        var vx = (P.x - P.px) / DT, vy = (P.y - P.py) / DT, sp = jump ? 0 : Math.hypot(vx, vy);
        r.sp += (sp - r.sp) * Math.min(1, dt * 7); r.speed = r.sp;
        if (sp > 0.7) N3.face(r, vx, vy); else if (P.fx || P.fy) N3.face(r, P.fx, P.fy);
        // one-shot animations driven by the engine's timers
        r.kickT = -1; r.slideT = -1; r.diveT = -1; r.fallT = -1; r.cel = false; r.kickFootSet = 0;
        if (P.kickT < 0.32) { r.kickT = 0.5 + P.kickT / 0.32 * 0.5; }
        if (P.tkT < r.lastTk - 0.001) r.slide = rng() < 0.4; r.lastTk = P.tkT;
        if (P.tkT < 0.8) { if (r.slide) r.slideT = P.tkT / 0.8; else r.kickT = 0.5 + P.tkT / 0.45 * 0.5; }
        if (P.dvT < 1.0) {
          r.diveT = P.dvT / 0.9; var d = P.dive; if (d) { var f = r.face, side = ((d.x - P.x) * Math.sin(f) + (d.y - P.y) * Math.cos(f)) >= 0 ? 1 : -1; r.diveSide = side; }
        }
        if (P.fallT < 1.9) { r.fallT = P.fallT; r.fallSign = (P.id & 1) ? 1 : -1; }
        if (P.celT < 6) r.cel = true;
        N3.setPos(r, x - CX, y - CY); N3.pose(r, dp);
      }
    }
    var bk = T3.cam === 'tactical' ? 2.4 : (T3.cam === 'broadcast' || T3.cam === 'auto') ? 1.6 : 1; ball.mesh.scale.setScalar(bk); N3.ballAt(ball, bx, by + BR * bk, bz);
    // carrier ring and name label
    var o = B.owner;
    if (o && T3.ringOn && rigs[o.id] && !o.off) {
      var ro = rigs[o.id]; ring.visible = true; ring.position.set(ro.root.position.x, 0.04, ro.root.position.z); ring.material.color.set(M.teams[o.team].color);
      if (T3.labelOn) { if (labelId !== o.id) { labelId = o.id; setLabel(o); } label.visible = true; label.position.set(ro.root.position.x, 2.7, ro.root.position.z); } else label.visible = false;
    } else { ring.visible = false; label.visible = false; }
    updateCamera(dt, bx, bz, a);
    S.update(dt);
    focusT -= dt; if (focusT <= 0) { focusT = 0.12; S.focus(bx, bz); }
    // sounds: a kick when the ball's speed jumps (only at slow playback)
    sfxT -= dt; var bv = Math.hypot(B.vx, B.vy, B.vz);
    if (rate <= 2 && sfxT <= 0 && bv - lastBallV > 5 && M.state === 'play') { N3.sfx('kick', clamp(bv / 25, 0.25, 0.8)); sfxT = 0.25; }
    lastBallV = bv;
    // auto quality
    qAcc += dt; qN++;
    if (qN >= 90) { var avg = qAcc / qN; qAcc = 0; qN = 0; if (avg > 0.045 && T3.quality < 2) T3.setQuality(T3.quality + 1); }
    renderer.render(scene, camera);
  };
  T3.info = function () { return { ready: T3.ready, rigs: rigList.length, visible: rigList.filter(function (r) { return r.vis; }).length, cam: T3.cam, quality: T3.quality, camPos: [+cam.pos.x.toFixed(1), +cam.pos.y.toFixed(1), +cam.pos.z.toFixed(1)] }; };
  return T3;
})();
