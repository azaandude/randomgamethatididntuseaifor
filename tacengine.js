/* NAME-O-MATIC 11v11 match engine (needs tacsim.js first). No DOM. Pitch 105 x 68 m, step 0.1 s.
 * Team 0 attacks +x in the first half, team 1 attacks -x; sides swap at half time. */
(function (root) {
'use strict';
var D = root.TSDATA;
var PL = D.PL, PW = D.PWD, DT = 0.1, CX = PL / 2, CY = PW / 2, HGW = 3.66, GH = 2.44;
var BOXD = 16.5, BOXW = 20.16, SIXD = 5.5, SPOT = 11, GX = 21, GY = 14, DRAG = 0.5;
var clamp = D.clamp, lerp = D.lerp, hyp = D.hyp, FORMS = D.FORMS, ROLES = D.ROLES;

function rr(M, a, b) { return a + (b - a) * M.rng(); }
function gauss(M) { var u = 1 - M.rng(), v = M.rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v); }
function dist(a, b) { return hyp(a.x - b.x, a.y - b.y); }
function uOf(T, x) { return T.dir > 0 ? x : PL - x; }
function xOf(T, u) { return T.dir > 0 ? u : PL - u; }
function goalX(T) { return T.dir > 0 ? PL : 0; }
function ownX(T) { return T.dir > 0 ? 0 : PL; }
function extend(a, b) { for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; return a; }
function segDist(px, py, ax, ay, bx, by) {
  var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return hyp(px - ax, py - ay);
  var t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return hyp(px - (ax + t * dx), py - (ay + t * dy));
}
function goalAngle(x, y, gx) { var dx = Math.max(0.4, Math.abs(gx - x)); return Math.abs(Math.atan2(CY + HGW - y, dx) - Math.atan2(CY - HGW - y, dx)); }
function xgModel(d, ang) { return 1 / (1 + Math.exp(-(-1.986 - 0.0854 * d + 2.21 * ang))); }
function V(u, y) { var s = clamp(u / PL, 0, 1), c = 1 - Math.abs(y - CY) / CY; return 0.004 + 0.28 * Math.pow(s, 4.2) * (0.55 + 0.45 * c); }

function defaultPI() { var o = {}; D.PLAYER_INSTR.forEach(function (d) { o[d[0]] = d[3]; }); return o; }
function calcMods(role, pi) {
  var m = {};
  m.ad = role.ad + (pi.duty === 'att' ? 7 : pi.duty === 'def' ? -7 : 0);
  m.dd = role.dd + (pi.duty === 'def' ? -4 : pi.duty === 'att' ? 5 : 0);
  m.roam = clamp(role.roam + (pi.roam === 'yes' ? 0.4 : pi.roam === 'no' ? -0.25 : 0), 0, 1);
  m.shoot = role.shoot * (pi.shoot === 'more' ? 1.5 : pi.shoot === 'less' ? 0.6 : 1) * (pi.duty === 'att' ? 1.12 : pi.duty === 'def' ? 0.8 : 1);
  m.pass = role.pass + (pi.pass === 'short' ? -0.35 : pi.pass === 'long' ? 0.35 : pi.pass === 'risky' ? 0.3 : 0);
  m.risk = role.risk + (pi.pass === 'risky' ? 0.3 : 0);
  m.drib = role.drib * (pi.drib === 'more' ? 1.5 : pi.drib === 'less' ? 0.6 : 1);
  m.cross = role.cross * (pi.cross === 'more' ? 1.5 : pi.cross === 'less' ? 0.55 : 1);
  m.close = role.press + (pi.close === 'more' ? 0.45 : pi.close === 'less' ? -0.35 : 0);
  m.tackle = pi.tackle === 'hard' ? 1.5 : pi.tackle === 'ease' ? 0.6 : 1;
  m.width = pi.width === 'wide' ? 1.22 : pi.width === 'narrow' ? 0.72 : 1;
  m.run = role.run; m.hold = role.hold; m.wi = role.wi; m.wo = role.wo;
  return m;
}
var NUMPREF = { GK: [1, 13, 12, 25], RB: [2, 12, 22], LB: [3, 15, 23], CB: [4, 5, 6, 15, 3, 2], CDM: [6, 4, 5, 8, 14], CM: [8, 6, 14, 16, 18], CAM: [10, 8, 17, 20], LM: [11, 7, 19, 16], RM: [7, 11, 17, 21], LW: [11, 10, 19, 27], RW: [7, 17, 21, 25], ST: [9, 19, 18, 20, 11], CF: [9, 10, 21] };
function numberSquad(sq) {
  var used = {}, order = sq.map(function (p, i) { return i; });
  order.sort(function (a, b) { return (sq[b].ovr || 0) - (sq[a].ovr || 0); });
  order.forEach(function (i) {
    var p = sq[i], pref = NUMPREF[p.pos] || [], n = 0, j;
    if (p.num && !used[p.num]) { used[p.num] = 1; return; }
    for (j = 0; j < pref.length; j++) if (!used[pref[j]]) { n = pref[j]; break; }
    if (!n) { n = 2; while (used[n]) n++; }
    used[n] = 1; p.num = n;
  });
}
function mkPlayer(M, T, idx, src) {
  var P = { id: M.pid++, team: T.id, sq: idx, name: src.name || ('Player ' + (idx + 1)), pos: src.pos || 'CM', ovr: src.ovr || 70, num: src.num || 0, age: src.age || 25,
    a: { pac: src.pac || 60, sho: src.sho || 50, pas: src.pas || 60, dri: src.dri || 60, def: src.def || 50, phy: src.phy || 60 },
    e: null, slot: -1, gk: false, fit: 1, role: null, rid: '', m: null, pi: null, gkR: 0, off: false, red: false, yc: 0,
    x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, fx: 1, fy: 0, tx: 0, ty: 0, spd: 0.62, sprint: false, stam: 1,
    cd: 0, tcd: 0, think: 0, hold: 0, dr: null, restrict: null, chase: false, dive: null, assistFrom: null, assistT: -99,
    kickT: 9, tkT: 9, dvT: 9, fallT: 9, celT: 9, lastPasser: null, lastPassT: -9,
    s: { touches: 0, passes: 0, passOk: 0, shots: 0, sot: 0, goals: 0, assists: 0, tackles: 0, tkWon: 0, inter: 0, fouls: 0, fouled: 0, yc: 0, rc: 0, saves: 0, dist: 0, crosses: 0, drib: 0, dribOk: 0, clear: 0, off: 0, kp: 0, xg: 0, xa: 0, tin: 0, tout: -1, conc: 0 },
    heat: new Uint16Array(GX * GY), net: {} };
  return P;
}
function setSlotPlayer(T, P, k) {
  P.slot = k; P.gk = k === 0; P.fit = D.fitOf(T.sp[k], P.pos);
  var q = 0.55 + 0.45 * P.fit, key, rid = T.slotRole[k], valid = D.ROLE_BY_POS[T.sp[k]] || [];
  P.e = {}; for (key in P.a) P.e[key] = (52 + (P.a[key] * q - 52) * 0.6) * (T.homeK || 1);
  if (!rid || valid.indexOf(rid) < 0) rid = D.DEFAULT_ROLE[T.sp[k]] || 'CM';
  T.slotRole[k] = rid; P.rid = rid; P.role = ROLES[rid];
  P.pi = T.slotPI[k] || (T.slotPI[k] = defaultPI());
  P.m = calcMods(P.role, P.pi);
  P.gkR = P.gk ? clamp((P.e.def * 0.65 + P.e.phy * 0.1 + (52 + (P.ovr * q - 52) * 0.6) * 0.25) / 100, 0.2, 0.99) : 0;
}
function applySlots(M, T) {
  var slots = FORMS[T.form], dmin = 9, dmax = 0, k, P;
  for (k = 1; k < 11; k++) { dmin = Math.min(dmin, slots[k][1]); dmax = Math.max(dmax, slots[k][1]); }
  T.fr = []; T.fw = []; T.sp = [];
  for (k = 0; k < 11; k++) { T.fr[k] = k ? (slots[k][1] - dmin) / (dmax - dmin) : 0; T.fw[k] = slots[k][2]; T.sp[k] = slots[k][0]; }
  T.players = [];
  for (k = 0; k < 11; k++) { P = T.slots[k]; if (!P) continue; setSlotPlayer(T, P, k); if (!P.red && !P.off) T.players.push(P); }
  T.gkP = T.slots[0] && !T.slots[0].red && !T.slots[0].off ? T.slots[0] : null;
  T.markList = T.players.filter(function (p) { return !p.gk; }).sort(function (a, b) { return T.fr[a.slot] - T.fr[b.slot]; });
}
function genFiller(i, base) { var pos = ['GK', 'CB', 'CM', 'ST', 'LB', 'RM', 'CDM'][i % 7], o = Math.max(40, base - 12); return { name: 'Reserve ' + (i + 1), pos: pos, ovr: o, pac: o, sho: o - 10, pas: o, dri: o - 5, def: pos === 'GK' ? o : o - 5, phy: o }; }
function mkStats() { return { poss: 0, shots: 0, sot: 0, xg: 0, passes: 0, passOk: 0, crosses: 0, tackles: 0, tkWon: 0, fouls: 0, yc: 0, rc: 0, corners: 0, offsides: 0, saves: 0, inter: 0, clear: 0, drib: 0, dribOk: 0, blocks: 0, bigCh: 0, pen: 0, long: 0, passLen: 0, fwdPass: 0, heat: new Uint16Array(GX * GY), thirds: [0, 0, 0] }; }
function mkTeam(M, id, o) {
  o = o || {};
  var T = { id: id, dir: id === 0 ? 1 : -1, sgn: id === 0 ? 1 : -1, name: o.name || (id ? 'Away' : 'Home'), emoji: o.emoji || '', color: o.color || (id ? '#d6402f' : '#2f6fe0'), color2: o.color2 || '#ffffff',
    ai: !!o.ai, rating: o.rating || 75, style: o.style || '', score: 0, subsUsed: 0, maxSubs: o.maxSubs || 5, homeK: (id === 0 && !M.neutral) ? 1.03 : 1,
    slotRole: o.roles ? extend([], o.roles) : [], slotPI: [], trapT: 0, cpT: 0, regT: 0, counterT: 0, offU: CX, s: mkStats(), subs: [], changes: [], lastAI: 0, form: '' };
  var src = (o.players || []).map(function (p) { return extend({}, p); }), i;
  src = D.padSquad(src);
  numberSquad(src);
  T.form = o.form && FORMS[o.form] ? o.form : D.bestFormation(src);
  var L = o.lineup || D.autoLineup(src, T.form);
  T.squad = src.map(function (p, j) { return mkPlayer(M, T, j, p); });
  T.slots = []; T.bench = [];
  L.start.forEach(function (j, k) { T.slots[k] = T.squad[j]; T.squad[j].s.tin = 0; });
  L.bench.forEach(function (j) { T.bench.push(T.squad[j]); });
  if (o.pi) for (i = 0; i < 11; i++) if (o.pi[i]) T.slotPI[i] = extend(defaultPI(), o.pi[i]);
  T.inst = extend(D.defaultInstr(), o.inst || {});
  T.st = D.resolve(T.inst);
  applySlots(M, T);
  return T;
}

/* ------------------------------------------------ events */
function minStr(M) {
  var m = Math.floor(M.t / 60) + 1;
  if (M.half === 1 && m > 45) return '45+' + (m - 45);
  if (M.half === 2 && m > 90) return '90+' + (m - 90);
  return '' + m;
}
function ev(M, type, o) { o = o || {}; o.type = type; o.t = M.t; o.min = minStr(M); o.n = M.ev.length; M.ev.push(o); return o; }
var C = {
  goal: ['GOAL! {p} scores for {T}!', '{p} finds the net! {T} score!', 'It\'s in! {p} with the finish for {T}!', 'GOAL for {T}! {p} makes no mistake.'],
  save: ['Good save by {k} to deny {p}.', '{p} tests {k}, who gets down well.', '{k} keeps out the effort from {p}.'],
  miss: ['{p} drags it wide.', '{p} fires over the bar.', '{p} sees the shot go just past the post.', 'Wasteful from {p}.'],
  block: ['{p}\'s shot is blocked.', 'Brave block to deny {p}.'],
  post: ['{p} hits the post!', 'Off the woodwork! {p} is denied by the frame of the goal.'],
  foul: ['Foul by {p} on {q}.', '{q} is brought down by {p}.', 'Free kick: {p} fouls {q}.'],
  yellow: ['{p} goes into the book.', 'Yellow card for {p}.'],
  red: ['RED CARD! {p} is sent off!', '{p} has to go. {T} are down to {n}.'],
  corner: ['Corner to {T}.', '{T} win a corner.'],
  offside: ['Flag up: {p} is offside.', '{p} is caught offside.'],
  throw: [], pen: ['PENALTY to {T}!', 'The referee points to the spot for {T}.'],
  sub: ['{T} substitution: {p} replaces {q}.'], formation: ['{T} change shape to {p}.']
};
function say(M, type, o) {
  var arr = C[type] || [], s = arr.length ? arr[Math.floor(M.rng() * arr.length)] : '';
  s = s.replace(/\{p\}/g, o.pn || '').replace(/\{q\}/g, o.qn || '').replace(/\{T\}/g, o.Tn || '').replace(/\{k\}/g, o.kn || '').replace(/\{n\}/g, o.nn || '');
  o.text = s; return s;
}

/* ------------------------------------------------ setters (usable live) */
function setInstr(M, tid, key, val) { var T = M.teams[tid]; T.inst[key] = val; T.st = D.resolve(T.inst); T.changes.push({ t: M.t, what: key, val: val }); }
function setPI(M, tid, k, key, val) { var T = M.teams[tid]; if (!T.slotPI[k]) T.slotPI[k] = defaultPI(); T.slotPI[k][key] = val; if (T.slots[k]) setSlotPlayer(T, T.slots[k], k); }
function setRole(M, tid, k, rid) { var T = M.teams[tid]; T.slotRole[k] = rid; if (T.slots[k]) setSlotPlayer(T, T.slots[k], k); }
function reassign(M, T, form) {
  var slots = FORMS[form], on = [], k, i, pairs = [], used = {}, taken = {}, newSlots = [];
  for (k = 0; k < 11; k++) if (T.slots[k] && !T.slots[k].red && !T.slots[k].off) on.push(T.slots[k]);
  on.forEach(function (p, a) { for (k = 0; k < 11; k++) pairs.push([p.gk ? (k === 0 ? 2 : 0.1) : (k === 0 ? 0.05 : D.fitOf(slots[k][0], p.pos) + (p.ovr / 1000)), a, k]); });
  pairs.sort(function (a, b) { return b[0] - a[0]; });
  pairs.forEach(function (pr) { if (used[pr[1]] || taken[pr[2]]) return; used[pr[1]] = 1; taken[pr[2]] = 1; newSlots[pr[2]] = on[pr[1]]; });
  T.slots = newSlots; T.form = form; var oldRoles = T.slotRole; T.slotRole = []; T.slotPI = [];
  for (k = 0; k < 11; k++) if (newSlots[k]) { var p = newSlots[k]; T.slotRole[k] = (p.rid && (D.ROLE_BY_POS[slots[k][0]] || []).indexOf(p.rid) >= 0) ? p.rid : D.DEFAULT_ROLE[slots[k][0]]; T.slotPI[k] = defaultPI(); }
  applySlots(M, T);
}
function setFormation(M, tid, form) {
  var T = M.teams[tid]; if (!FORMS[form] || form === T.form) return;
  reassign(M, T, form); T.changes.push({ t: M.t, what: 'formation', val: form });
  if (M.k > 0) { var o = ev(M, 'formation', { team: tid, pn: form, Tn: T.name }); say(M, 'formation', o); } else resetKickoff(M);
}
function setPreset(M, tid, id) {
  var T = M.teams[tid], pr = null; D.PRESETS.forEach(function (p) { if (p.id === id) pr = p; }); if (!pr) return;
  if (T.form !== pr.form) reassign(M, T, pr.form);
  T.inst = extend(D.defaultInstr(), pr.i); T.st = D.resolve(T.inst);
  var k; for (k = 0; k < 11; k++) { var rid = pr.roles && pr.roles[k]; if (rid && T.slots[k] && (D.ROLE_BY_POS[T.sp[k]] || []).indexOf(rid) >= 0) T.slotRole[k] = rid; else if (T.slots[k]) T.slotRole[k] = D.DEFAULT_ROLE[T.sp[k]]; if (T.slots[k]) T.slotPI[k] = defaultPI(); }
  applySlots(M, T); T.changes.push({ t: M.t, what: 'preset', val: id });
  if (M.k === 0) resetKickoff(M);
}
function swapLineup(M, tid, a, b) { /* swap two on-pitch players between slots (positions) */
  var T = M.teams[tid], t = T.slots[a]; T.slots[a] = T.slots[b]; T.slots[b] = t; applySlots(M, T); if (M.k === 0) resetKickoff(M);
}
function resetKickoff(M) {
  if (M.k > 0) return;
  M.teams.forEach(function (T) { T.players.forEach(function (p) { kickoffTarget(M, T, p); p.x = p.tx; p.y = p.ty; p.px = p.x; p.py = p.y; p.fx = T.dir; p.fy = 0; }); });
  planAll(M);
}
/* free changes to the starting XI before the first whistle (they do not count as substitutions) */
function swapPre(M, tid, k, benchIdx) {
  var T = M.teams[tid]; if (M.k > 0) return false;
  var out = T.slots[k], inn = T.bench[benchIdx]; if (!out || !inn) return false;
  T.bench[benchIdx] = out; T.slots[k] = inn; out.s.tin = -1; inn.s.tin = 0; out.slot = -1;
  applySlots(M, T); resetKickoff(M); return true;
}
function canSub(M, tid) { var T = M.teams[tid]; return T.subsUsed < T.maxSubs && T.bench.length > 0 && M.state !== 'ft'; }
function sub(M, tid, k, benchIdx) {
  var T = M.teams[tid], out = T.slots[k], inn = T.bench[benchIdx];
  if (!out || !inn || T.subsUsed >= T.maxSubs) return false;
  T.bench.splice(benchIdx, 1); T.subsUsed++;
  out.off = true; out.s.tout = M.t; inn.s.tin = M.t; inn.stam = 1;
  inn.entering = true; inn.x = clamp(out.x, 4, PL - 4); inn.y = out.y < CY ? -1.2 : PW + 1.2; inn.px = inn.x; inn.py = inn.y; inn.vx = inn.vy = 0;
  T.slots[k] = inn; T.subs.push({ t: M.t, out: out, inn: inn });
  var carrier = M.ball.owner === out; if (carrier) { M.ball.owner = null; }
  applySlots(M, T);
  var o = ev(M, 'sub', { team: tid, pn: inn.name, qn: out.name, Tn: T.name, p: inn.id, q: out.id }); say(M, 'sub', o);
  if (M.rs && M.rs.taker === out) M.rs.taker = null;
  return true;
}
function sendOff(M, P) {
  var T = M.teams[P.team], k = P.slot;
  P.red = true; P.s.tout = M.t;
  if (M.ball.owner === P) M.ball.owner = null;
  applySlots(M, T);
}

/* ------------------------------------------------ opponent AI choices */
function aiSetup(squad, rating, oppRating, style, seed) {
  var rng = D.mulberry((seed | 0) + 77), diff = rating - oppRating, st = (style || '').toLowerCase(), pick;
  function has(s) { return st.indexOf(s) >= 0; }
  var pool;
  if (has('tiki') || has('possess') || has('pass')) pool = ['tiki', 'poss', 'bal'];
  else if (has('counter') || has('defens') || has('catenaccio') || has('compact')) pool = ['lowblock', 'cat', 'bal'];
  else if (has('press') || has('gegen') || has('intens') || has('energy')) pool = ['gegen', 'total', 'bal'];
  else if (has('direct') || has('physical') || has('long')) pool = ['route1', 'wings', 'bal'];
  else if (has('wing') || has('flair') || has('attack')) pool = ['wings', 'total', 'tiki'];
  else pool = ['bal', 'tiki', 'gegen', 'wings'];
  if (diff >= 8) pool = pool.concat(['tiki', 'gegen', 'total', 'poss']);
  else if (diff <= -8) pool = pool.concat(['lowblock', 'lowblock', 'cat', 'trap']);
  if (diff <= -16) pool = ['lowblock', 'cat', 'bus', 'lowblock'];
  pick = pool[Math.floor(rng() * pool.length)];
  var pr = null; D.PRESETS.forEach(function (p) { if (p.id === pick) pr = p; });
  squad = D.padSquad(squad);
  var best = D.bestFormation(squad), form = pr.form, sc = function (f) { var L = D.autoLineup(squad, f), s = 0; L.start.forEach(function (j, k) { s += squad[j].ovr * D.fitOf(FORMS[f][k][0], squad[j].pos); }); return s; };
  if (sc(form) < sc(best) * 0.985) form = best;
  return { preset: pr.id, name: pr.name, form: form, inst: extend({}, pr.i), roles: form === pr.form ? (pr.roles ? extend([], pr.roles) : []) : [] };
}

/* ------------------------------------------------ prediction, planning, movement */
function topSpeed(M, P) { var T = M.teams[P.team]; return (5.3 + 4.3 * P.e.pac / 100) * (0.62 + 0.38 * P.stam) * T.st.work * (P.gk ? 0.8 : 1); }
function trajectory(M) {
  var B = M.ball, tr = [], x = B.x, y = B.y, z = B.z, vx = B.vx, vy = B.vy, vz = B.vz, n, s, k = Math.exp(-DRAG * 0.1);
  for (n = 1; n <= 15; n++) {
    for (s = 0; s < 2; s++) {
      if (z > 0.02 || vz > 0.01) { vz -= 0.98; vx *= 0.994; vy *= 0.994; } else { vx *= k; vy *= k; }
      x += vx * 0.1; y += vy * 0.1; z += vz * 0.1;
      if (z < 0) { z = 0; vz = vz < -1.2 ? -vz * 0.52 : 0; }
    }
    tr.push({ t: n * 0.2, x: x, y: y, z: z });
  }
  M.traj = tr;
}
function intercept(M, P) {
  var tr = M.traj, vm = topSpeed(M, P), i, q;
  for (i = 0; i < tr.length; i++) { q = tr[i]; if (q.z > 2.3) continue; if (hyp(q.x - P.x, q.y - P.y) <= vm * q.t * 0.92 + 0.6) return { t: q.t, x: q.x, y: q.y }; }
  q = tr[tr.length - 1]; return { t: 99, x: q.x, y: q.y };
}
function inOwnBox(T, x, y) { return uOf(T, x) < BOXD + 2 && Math.abs(y - CY) < BOXW + 1; }
function computeLines(M) {
  var tid, T, O, a, b, u, i;
  for (tid = 0; tid < 2; tid++) {
    T = M.teams[tid]; O = M.teams[1 - tid]; a = -1; b = -1;
    for (i = 0; i < O.players.length; i++) { u = uOf(T, O.players[i].x); if (u > a) { b = a; a = u; } else if (u > b) b = u; }
    T.offU = Math.max(b, CX);
  }
}
function gkPlan(M, T, P, ballU, bx, by, attacking, dlU) {
  var gx = ownX(T), d = hyp(bx - gx, by - CY), sweep = P.role.sweep ? 1 : 0, gu;
  if (attacking) gu = clamp(2 + ballU * 0.12 + sweep * 10, 2, 16 + sweep * 14);
  else { gu = clamp(1.8 + d * 0.07, 2.2, 8.5); if (sweep || T.st.lineU >= 41) gu = clamp(dlU - 15 + sweep * 3, gu, 30); }
  var bd = Math.max(1, Math.abs(bx - gx));
  P.tx = xOf(T, gu); P.ty = CY + clamp((by - CY) * gu / bd * 1.15, -HGW - 1, HGW + 1);
  P.sprint = d < 26 && !attacking; P.spd = 0.5;
}
function plan(M, T) {
  var O = M.teams[1 - T.id], B = M.ball, st = T.st, sgn = T.sgn, play = M.state === 'play';
  var bo = B.owner, bx = bo ? bo.x : B.x, by = bo ? bo.y : B.y, ballU = uOf(T, bx);
  var attacking = M.poss === T.id, oc = bo && bo.team !== T.id ? bo : null, my = bo && bo.team === T.id ? bo : null;
  var ps = T.players, i, j, P, q, k, m, f, w, u, y, dlU, fwU, offU = T.offU, tm = M.t, busy = {}, dd, d;
  if (attacking) {
    dlU = clamp(ballU - 25 + st.attBias * 0.6, 16, 56);
    fwU = clamp(ballU + 19 + st.attBias * 0.5, dlU + 26, 97);
    if (ballU > 68) fwU = Math.max(fwU, 90 + st.attBias * 0.3);
    if (T.counterT > 0) fwU = Math.max(fwU, Math.min(ballU + 32, 100));
  } else {
    dlU = clamp(Math.min(st.lineU + (T.regT > 0 ? -5 : 0), ballU - 5), 10, 62);
    if (T.trapT > 0) dlU = Math.min(dlU + 3, 64);
    fwU = clamp(dlU + clamp(ballU + 12 - dlU, 26, 50) * st.blockK, dlU + 24, 100);
    if (st.counter === 2 && ballU < 60) fwU = Math.max(fwU, 54);
  }
  T.dlU = dlU; T.fwU = fwU;
  for (i = 0; i < ps.length; i++) {
    P = ps[i]; k = P.slot; P.sprint = false; P.spd = 0.6; P.chase = false;
    if (P.gk) { gkPlan(M, T, P, ballU, bx, by, attacking, dlU); continue; }
    m = P.m; f = T.fr[k]; w = T.fw[k];
    u = dlU + f * (fwU - dlU) + (attacking ? m.ad : m.dd);
    var wk = attacking ? st.widthIn * m.width * (Math.abs(w) > 0.5 ? m.wi : 1) : st.widthOut * m.width * (Math.abs(w) > 0.5 ? m.wo : 1);
    y = CY + sgn * w * CY * 0.9 * wk;
    if (attacking && st.focus !== 'mix') {
      if (st.focus === 'centre') y = CY + (y - CY) * 0.82; else y += sgn * (st.focus === 'left' ? -1 : 1) * 4.5 * (1 - Math.abs(w) * 0.3);
    }
    if (!attacking && st.force !== 'none') { var fy = CY + (st.force === 'centre' ? 0 : (st.force === 'left' ? -O.sgn : O.sgn) * CY); y -= clamp((fy - CY) / CY, -1, 1) * 3; }
    y += (by - y) * (attacking ? 0.14 : 0.3);
    var rm = clamp(m.roam + st.fluid * 0.15, 0, 1);
    u += (ballU - u) * 0.16 * rm; y += (by - y) * 0.22 * rm;
    if (st.fluid > 0) { y += Math.sin(tm * 0.35 + k * 1.7) * 2.6 * st.fluid; u += Math.cos(tm * 0.3 + k * 2.3) * 2.2 * st.fluid; }
    if (attacking) {
      var isFB = T.sp[k] === 'LB' || T.sp[k] === 'RB';
      var ovl = st.overlap === 'both' || (st.overlap === 'left' && w < -0.5) || (st.overlap === 'right' && w > 0.5);
      if (ovl && isFB && ballU > 42) { u += 13; y = CY + sgn * (w < 0 ? -1 : 1) * CY * 0.92; }
      if (f > 0.55 && ballU > 38 && m.run > 0.3) u = lerp(u, offU - 0.6, clamp(m.run * 0.85, 0, 0.9));
      var lim = Math.max(offU, ballU) - 0.4; if (f > 0.3 && u > lim) u = lim;
    }
    u = clamp(u, 4, 101); y = clamp(y, 2.5, PW - 2.5);
    P.tx = xOf(T, u); P.ty = y;
    dd = hyp(P.tx - P.x, P.ty - P.y);
    P.spd = clamp(0.4 + dd * 0.05, 0.4, 1);
    if (T.counterT > 0 && f > 0.45 && attacking) P.sprint = true;
  }
  if (play && !bo) {
    var bestP = null, bestT = 99, bI = null, recv = B.pass && B.pass.to && B.pass.to.team === T.id ? B.pass.to : null, I;
    for (i = 0; i < ps.length; i++) {
      P = ps[i]; if (P.gk && !inOwnBox(T, B.x, B.y)) continue; if (P.kickT < 0.5) continue; if (B.shot && !P.gk) continue;
      I = intercept(M, P); if (P === recv) I.t *= 0.55;
      if (I.t < bestT) { bestT = I.t; bestP = P; bI = I; }
    }
    if (bestP && bestT < 9) { bestP.tx = bI.x; bestP.ty = bI.y; bestP.sprint = true; bestP.chase = true; busy[bestP.id] = 1; }
  }
  if (play && oc) {
    var inZone = ballU <= (T.cpT > 0 ? 106 : st.pressMaxU), cand = [];
    for (i = 0; i < ps.length; i++) { P = ps[i]; if (P.gk) continue; d = dist(P, oc); if (d > 34) continue; cand.push({ p: P, c: d - 7 * P.m.close + (T.fr[P.slot] < 0.15 ? 5 : 0) }); }
    cand.sort(function (a, b) { return a.c - b.c; });
    var gxn = ownX(T), ux, uy, ln;
    if (inZone) {
      var n = clamp(st.nPress + (T.cpT > 0 ? 1 : 0), 1, 4), near = [];
      for (j = 0; j < O.players.length; j++) { q = O.players[j]; if (q !== oc && !q.gk) near.push({ q: q, d: dist(q, oc) }); }
      near.sort(function (a, b) { return a.d - b.d; });
      for (i = 0; i < n && i < cand.length; i++) {
        P = cand[i].p; busy[P.id] = 1;
        if (i === 0) { ux = gxn - oc.x; uy = CY - oc.y; ln = Math.max(1, hyp(ux, uy)); P.tx = oc.x + ux / ln * 1.3; P.ty = oc.y + uy / ln * 1.3; P.sprint = true; P.chase = true; }
        else if (near[i - 1]) { q = near[i - 1].q; P.tx = q.x - T.dir * 1.8; P.ty = q.y + (oc.y - q.y) * 0.15; P.spd = 0.95; }
      }
    } else if (cand.length && cand[0].c < 16) {
      P = cand[0].p; busy[P.id] = 1; ux = gxn - oc.x; uy = CY - oc.y; ln = Math.max(1, hyp(ux, uy)); P.tx = oc.x + ux / ln * 3.6; P.ty = oc.y + uy / ln * 3.6; P.spd = 0.8;
    }
    var eng = 0;
    for (i = 0; i < cand.length && eng < 2; i++) {
      P = cand[i].p; if (busy[P.id]) continue;
      d = dist(P, oc); if (d > 8) continue;
      if (uOf(T, P.x) > uOf(T, oc.x) + 1.5) continue;
      busy[P.id] = 1; eng++; P.tx = oc.x + oc.vx * 0.5; P.ty = oc.y + oc.vy * 0.5; P.sprint = true; P.chase = true;
    }
  }
  if (play && !attacking && st.markMan > 0) {
    var nm = Math.round(st.markMan * 8), assigned = {}, cnt = 0, a, bq, bd;
    for (a = 0; a < T.markList.length && cnt < nm; a++) {
      P = T.markList[a]; if (busy[P.id] || P.off || P.red) continue;
      bq = null; bd = 22;
      for (j = 0; j < O.players.length; j++) { q = O.players[j]; if (q.gk || q === oc || assigned[q.id]) continue; d = hyp(q.x - P.tx, q.y - P.ty); if (d < bd) { bd = d; bq = q; } }
      if (bq) { assigned[bq.id] = 1; P.tx = bq.x - T.dir * 1.6; P.ty = bq.y + (by - bq.y) * 0.1; P.spd = 0.85; cnt++; }
    }
  }
  if (my) { if (my.dr) { my.tx = my.dr.x; my.ty = my.dr.y; my.spd = my.dr.spd; my.sprint = !!my.dr.sprint; } else { my.tx = my.x; my.ty = my.y; my.spd = 0.3; } }
  for (i = 0; i < ps.length; i++) {
    P = ps[i]; if (P.chase || P === my || P.gk) continue;
    for (j = i + 1; j < ps.length; j++) {
      q = ps[j]; if (q.chase || q === my || q.gk) continue;
      var ddx = P.tx - q.tx, ddy = P.ty - q.ty; dd = hyp(ddx, ddy);
      if (dd < 3.2 && dd > 0.01) { var push = (3.2 - dd) * 0.5; P.tx += ddx / dd * push; P.ty += ddy / dd * push; q.tx -= ddx / dd * push; q.ty -= ddy / dd * push; }
    }
  }
}
function planAll(M) {
  if (!M.ball.owner) trajectory(M);
  computeLines(M); plan(M, M.teams[0]); plan(M, M.teams[1]);
}
function movePlayer(M, T, P) {
  var B = M.ball, vmax = topSpeed(M, P), dx, dy, d, cap, vd, wx, wy, a, ax, ay, am, sp;
  if (P.dive) {
    var rem = Math.max(0.12, P.dive.t1 - M.t), kk = Math.min(1, DT / rem);
    P.x += (P.dive.x - P.x) * kk; P.y += (P.dive.y - P.y) * kk; P.vx = P.vy = 0;
    if (M.t > P.dive.t1 + 0.9) P.dive = null;
    return;
  }
  if (B.owner === P) vmax *= (0.8 + 0.18 * P.e.dri / 100) * (P.jock || 1);
  cap = vmax * (P.sprint ? 1 : P.spd);
  if (P.stun > 0) { cap *= 0.12; P.stun -= DT; }
  dx = P.tx - P.x; dy = P.ty - P.y; d = hyp(dx, dy);
  vd = Math.min(cap, d * 2.2);
  wx = d > 0.01 ? dx / d * vd : 0; wy = d > 0.01 ? dy / d * vd : 0;
  a = (6.5 + 3 * P.e.pac / 100) * DT; ax = wx - P.vx; ay = wy - P.vy; am = hyp(ax, ay);
  if (am > a) { ax *= a / am; ay *= a / am; }
  P.vx += ax; P.vy += ay; P.x += P.vx * DT; P.y += P.vy * DT;
  if (P.x < -2.5) { P.x = -2.5; P.vx = 0; } else if (P.x > PL + 2.5) { P.x = PL + 2.5; P.vx = 0; }
  if (P.y < -2.5 && P.s.tin >= 0 && !P.entering) { P.y = -2.5; P.vy = 0; } else if (P.y > PW + 2.5 && !P.entering) { P.y = PW + 2.5; P.vy = 0; }
  sp = hyp(P.vx, P.vy);
  if (sp > 0.9) { var tfx = P.vx / sp, tfy = P.vy / sp; P.fx += (tfx - P.fx) * 0.35; P.fy += (tfy - P.fy) * 0.35; }
  else { var lx = B.x - P.x, ly = B.y - P.y, ll = Math.max(0.1, hyp(lx, ly)); P.fx += (lx / ll - P.fx) * 0.25; P.fy += (ly / ll - P.fy) * 0.25; }
  var fl = Math.max(0.01, hyp(P.fx, P.fy)); P.fx /= fl; P.fy /= fl;
  P.s.dist += sp * DT; P.speed = sp;
  P.stam = Math.max(0.05, P.stam - DT * (0.00006 + 0.00032 * Math.pow(sp / Math.max(1, vmax), 2)) * T.st.drain * (1.35 - 0.6 * P.e.phy / 100) * (P.gk ? 0.2 : 1));
  if (P.entering && P.y > 0 && P.y < PW) P.entering = false;
}
function movePlayers(M) {
  var tid, i, T;
  for (tid = 0; tid < 2; tid++) { T = M.teams[tid]; for (i = 0; i < T.players.length; i++) movePlayer(M, T, T.players[i]); }
}

/* ------------------------------------------------ ball control, passing, shooting */
function pressureOn(M, P) {
  var O = M.teams[1 - P.team], nd = 99, i, d, q, near = null;
  for (i = 0; i < O.players.length; i++) { q = O.players[i]; d = dist(P, q); if (d < nd) { nd = d; near = q; } }
  return { p: clamp(1 - (nd - 1.2) / 6.5, 0, 1), d: nd, q: near };
}
function kickBall(M, P, tx, ty, speed, vz, kind, recv, meta) {
  var B = M.ball, dx = tx - P.x, dy = ty - P.y, d = Math.max(0.5, hyp(dx, dy));
  B.x = P.x + dx / d * 0.5; B.y = P.y + dy / d * 0.5; B.z = 0.1;
  B.owner = null; B.vx = dx / d * speed; B.vy = dy / d * speed; B.vz = vz;
  B.kind = kind; B.last = P; B.lastTeam = P.team; B.shot = null; B.aerial = vz > 2.5;
  B.pass = (recv || meta) ? extend({ from: P, to: recv || null, t: M.t, kind: kind, off: false }, meta || {}) : null;
  P.cd = 0.5; P.kickT = 0; P.fx = dx / d; P.fy = dy / d; P.dr = null; M.poss = P.team;
}
function isOffside(M, P, q) {
  var T = M.teams[P.team], O = M.teams[1 - P.team], uq = uOf(T, q.x);
  if (uq <= CX) return false;
  return uq > Math.max(uOf(T, P.x), T.offU - (O.st.trap ? 1.0 : 0)) + 0.15;
}
function turnover(M, nt) {
  var T = M.teams[nt], O = M.teams[1 - nt];
  T.counterT = T.st.counter === 2 ? 7 : 0; T.cpT = 0; T.regT = 0;
  if (O.st.cpress) { O.cpT = 4.5; O.regT = 0; } else { O.regT = 3.5; O.cpT = 0; }
  O.counterT = 0;
}
function callOffside(M, P) {
  var T = M.teams[P.team], B = M.ball;
  T.s.offsides++; P.s.off++;
  var o = ev(M, 'offside', { team: P.team, pn: P.name, p: P.id }); say(M, 'offside', o);
  B.owner = null; B.pass = null;
  startRestart(M, 'freekick', 1 - P.team, clamp(P.x, 1, PL - 1), clamp(P.y, 1, PW - 1), { indirect: true });
}
function takeBall(M, P) {
  var B = M.ball, T = M.teams[P.team], pass = B.pass, prevTeam = B.lastTeam;
  if (B.shot) return;
  var fromMate = pass && pass.from && pass.from.team === P.team && pass.from !== P, fromOpp = pass && pass.from && pass.from.team !== P.team;
  if (fromMate) {
    if (pass.off && pass.to === P) { callOffside(M, P); return; }
    if (!pass.noStat) { pass.from.s.passOk++; T.s.passOk++; pass.from.net[P.sq] = (pass.from.net[P.sq] || 0) + 1; }
    P.assistFrom = pass.from; P.assistT = M.t; P.lastPasser = pass.from; P.lastPassT = M.t;
  } else if (fromOpp) { if (!pass.noStat) { P.s.inter++; T.s.inter++; } }
  if (prevTeam >= 0 && prevTeam !== P.team && M.state === 'play') turnover(M, P.team);
  B.owner = P; B.vx = B.vy = B.vz = 0; B.z = 0; B.pass = null; B.shot = null; B.aerial = false; B.kind = 'carry'; B.last = P; B.lastTeam = P.team;
  M.poss = P.team; P.s.touches++; P.dr = null; P.chase = false; P.dribChk = 0; P.gotT = M.t;
  var pr = pressureOn(M, P).p;
  P.think = T.st.thinkInt * (0.5 + 0.7 * M.rng()) * (1 - 0.35 * pr);
  if (P.gk) { P.hold = rr(M, 0.8, 2.2) * (1 + 0.6 * T.st.timeWaste); P.restrict = 'gk'; }
}
function doPass(M, P, o) {
  var T = M.teams[P.team], O = M.teams[1 - P.team], q = o.q, tx = o.tx, ty = o.ty, d = hyp(tx - P.x, ty - P.y);
  var pq = P.e.pas / 100, press = pressureOn(M, P).p;
  var sg = (1 - pq) * 1.6 + d * 0.018 + press * 0.9 + (o.kind === 'lob' ? 0.04 * d : 0);
  tx += gauss(M) * sg; ty += gauss(M) * sg;
  var sp, vz = 0, kind = o.kind;
  if (kind === 'lob') { var Tf = 0.8 + d * 0.045; sp = d / Tf; vz = 4.9 * Tf; }
  else if (o.throwin) { sp = clamp(6 + d * 0.5, 7, 17); vz = 2.4; kind = 'pass'; }
  else sp = clamp(7 + d * 0.62, 9, 27);
  var off = q && !o.noOff ? isOffside(M, P, q) : false;
  kickBall(M, P, tx, ty, sp, vz, kind === 'through' ? 'pass' : kind, q, { off: off, kp: !!o.kp, through: o.kind === 'through', ps: o.ps });
  P.s.passes++; T.s.passes++; T.s.passLen += d; if (d > 30) T.s.long++;
  if ((tx - P.x) * T.dir > 3) T.s.fwdPass++;
  if (O.st.trap) O.trapT = 1.3;
}
function doClear(M, P) {
  var T = M.teams[P.team], tx = P.x + T.dir * rr(M, 26, 42), ty = clamp(P.y + gauss(M) * 14, 4, PW - 4), tg = null, bs = -1;
  if (P.gk) { tx = xOf(T, rr(M, 45, 70)); ty = CY + gauss(M) * 12; }
  T.players.forEach(function (q) { if (!q.gk && T.fr[q.slot] > 0.6) { var s = 34 - hyp(q.x - tx, q.y - ty); if (s > bs) { bs = s; tg = q; } } });
  if (tg && M.rng() < 0.6) { tx = tg.x + T.dir * 3; ty = tg.y; }
  tx = clamp(tx + gauss(M) * 3, 2, PL - 2); ty = clamp(ty + gauss(M) * 3, 2, PW - 2);
  if (!P.gk && uOf(T, P.x) < 20 && M.rng() < 0.07) { tx = xOf(T, -3); ty = clamp(P.y + (P.y < CY ? -1 : 1) * rr(M, 6, 14), 3, PW - 3); tg = null; }  /* hacked behind for a corner */
  var d = hyp(tx - P.x, ty - P.y), Tf = 0.9 + d * 0.045;
  kickBall(M, P, tx, ty, d / Tf, 4.9 * Tf, 'clear', tg, { noStat: true });
  P.s.clear++; T.s.clear++;
}
function doCross(M, P, tgt, opt) {
  opt = opt || {};
  var T = M.teams[P.team], gx = goalX(T), pq = P.e.pas / 100, press = opt.set ? 0 : pressureOn(M, P).p, tx, ty;
  if (tgt) { tx = tgt.x + tgt.vx * 0.6; ty = tgt.y + tgt.vy * 0.6; } else { tx = gx - T.dir * 9; ty = CY; }
  var sg = (1 - pq) * 2.2 + 0.8 + press * 1.4; tx += gauss(M) * sg; ty += gauss(M) * sg;
  var d = Math.max(4, hyp(tx - P.x, ty - P.y)), style = T.st.cross, high = style === 'high' || (style === 'mixed' && M.rng() < 0.5), Tf = high ? 1.2 + d * 0.045 : 0.7 + d * 0.035;
  kickBall(M, P, tx, ty, d / Tf, 4.9 * Tf, 'cross', tgt, { off: tgt && !opt.noOff ? isOffside(M, P, tgt) : false, noStat: true });
  P.s.crosses++; T.s.crosses++; M.ball.aerial = true;
}
function gkFilter(T, q, style) {
  var f = T.fr[q.slot], w = Math.abs(T.fw[q.slot]);
  if (q.gk) return false;
  if (style === 'cb') return f < 0.3 && w < 0.6;
  if (style === 'fb') return f < 0.4 && w >= 0.6;
  if (style === 'long') return f > 0.7;
  return f > 0.45 && w > 0.6;
}
function decide(M, P) {
  var T = M.teams[P.team], O = M.teams[1 - P.team], st = T.st, m = P.m, rst = P.restrict, i, j, q, opts = [];
  P.restrict = null;
  var pr = pressureOn(M, P), press = pr.p, gx = goalX(T), gd = hyp(gx - P.x, CY - P.y), u = uOf(T, P.x), ang = goalAngle(P.x, P.y, gx);
  var riskP = clamp(st.risk + m.risk, 0.05, 1), dirk = clamp(st.direct + m.pass, 0, 1);
  if (T.counterT > 0) dirk = clamp(dirk + 0.35, 0, 1);
  if (press > 0.5) dirk = clamp(dirk + 0.4 * press, 0, 1);
  var lead = T.score - O.score, tw = lead > 0 ? st.timeWaste : 0, pq = P.e.pas / 100;
  var longThrow = rst === 'throw' && st.throw === 'long' && u > 76;
  if (!rst && gd < 36 && !P.gk) {
    var xg = xgModel(gd, ang) * (1 - 0.3 * press), kf = clamp(st.shootK * m.shoot * (gd > 20 ? st.longK : 1) * (0.6 + P.e.sho / 130), 0.35, 3.5);
    opts.push({ k: 'shoot', u: xg * kf - 0.055 + (gd < 7 ? 0.02 : 0), xg: xg });
  }
  for (i = 0; i < T.players.length; i++) {
    q = T.players[i]; if (q === P) continue;
    var dx = q.x - P.x, dy = q.y - P.y, d = hyp(dx, dy);
    if (d < 4.5 || d > 58) continue;
    if (rst === 'throw' && d > (longThrow ? 31 : 26)) continue;
    if (rst === 'gk' && q.gk) continue;
    var tu = uOf(T, q.x), ld8 = Math.min(1.1, d / 20), tx = q.x + q.vx * ld8, ty = q.y + q.vy * ld8, kind = 'pass', through = false;
    if (!rst && tu - u > 10 && q.m.run > 0.3 && tu > 45 && T.fr[q.slot] > 0.4 && tu >= T.offU - 6) { through = true; tx += T.dir * 5.5; ty += (CY - ty) * 0.15; kind = 'through'; }
    tx = clamp(tx, 1, PL - 1); ty = clamp(ty, 1, PW - 1);
    d = hyp(tx - P.x, ty - P.y);
    if (d > 31 || (rst === 'gk' && dirk > 0.55 && d > 25) || (longThrow && d > 14)) kind = through && d <= 31 ? 'through' : 'lob';
    var lofted = kind === 'lob', od = 99, ld = 99, k2, o2;
    for (k2 = 0; k2 < O.players.length; k2++) { o2 = O.players[k2]; od = Math.min(od, hyp(o2.x - tx, o2.y - ty)); if (!lofted) ld = Math.min(ld, segDist(o2.x, o2.y, P.x, P.y, tx, ty)); }
    var ps = clamp(0.985 - 0.0042 * d * (1.45 - pq) - 0.18 * clamp(1 - ld / 3.4, 0, 1) - 0.12 * clamp(1 - od / 4.2, 0, 1) - 0.1 * press - (lofted ? 0.14 : 0) - (through ? 0.1 : 0), 0.05, 0.985);
    if (lofted) {
      ps = clamp(0.74 - 0.007 * d * (1.3 - pq) - 0.4 * clamp(1 - od / 6, 0, 1) - 0.1 * press - (through ? 0.1 : 0) + (O.st.lineU > 40 && tu > u + 15 ? 0.12 : 0), 0.05, 0.9);
      ps *= 1 - 0.3 * clamp((hyp(q.x - tx, q.y - ty) / topSpeed(M, q) - (0.8 + d * 0.045)) / 1.5, 0, 1);
    } else {
      var v0 = clamp(7 + d * 0.62, 9, 27), pInt = 0, sx = tx - P.x, sy = ty - P.y, sl2 = sx * sx + sy * sy || 1, tbEnd = d * DRAG / v0 < 0.95 ? -Math.log(1 - d * DRAG / v0) / DRAG : 3;
      for (k2 = 0; k2 < O.players.length; k2++) {
        o2 = O.players[k2];
        var tt = clamp(((o2.x - P.x) * sx + (o2.y - P.y) * sy) / sl2, 0, 1), cx = P.x + sx * tt, cy = P.y + sy * tt, dd2 = hyp(o2.x - cx, o2.y - cy), fr = tt * d * DRAG / v0;
        if (fr >= 0.95) continue;
        var pi2 = clamp((-Math.log(1 - fr) / DRAG + 0.3 - Math.max(0, dd2 - 1.1) / (topSpeed(M, o2) * 0.85)) / 0.8, 0, 1);
        if (pi2 > pInt) pInt = pi2;
      }
      ps *= 1 - 0.5 * pInt;
      ps *= 1 - 0.2 * clamp((hyp(q.x - tx, q.y - ty) / topSpeed(M, q) - tbEnd) / 1.5, 0, 1);
    }
    if (!lofted) ps = clamp(ps + 0.1 + (through && O.st.lineU > 38 ? 0.14 : 0), 0.05, 0.985);
    if (!rst || rst === 'fk') { if (isOffside(M, P, q) && M.rng() < 0.985) continue; }
    if (rst !== 'gk' && !(M.t > 4800 && lead < 0) && ps < 0.42 + 0.25 * (1 - riskP)) continue;
    var tuT = uOf(T, tx), Vr = V(tuT, ty), Wl = 0.55 * V(PL - tuT, ty);
    var util = ps * Vr * (0.8 + 0.6 * riskP) - (1 - ps) * (Wl + 0.03) * (1.5 - riskP);
    util -= 0.0007 * Math.abs(d - lerp(9, 30, dirk));
    if (through) util += 0.008 * (st.throughK - 1);
    if (q.m.hold > 0.2 && tu > 60) util += 0.006 * q.m.hold * st.holdK;
    if (q === P.lastPasser && M.t - P.lastPassT < 3.5) util -= 0.01;
    var side = (ty - CY) * T.sgn;
    if (st.focus === 'left') util += 0.005 * clamp(-side / CY, -1, 1); else if (st.focus === 'right') util += 0.005 * clamp(side / CY, -1, 1); else if (st.focus === 'centre') util += 0.004 * (1 - Math.abs(side) / CY);
    if (rst === 'gk') util += gkFilter(T, q, st.gk) ? 0.03 : -0.02;
    if (longThrow && tu > PL - 22 && Math.abs(q.y - CY) < 18) util += 0.03;
    if (rst === 'ko') { if (tu > u + 3) continue; util += 0.01; }
    if (lofted) util += (dirk - 0.5) * 0.02 - 0.006 + (O.st.lineU > 40 && tu > u + 15 ? 0.012 : 0);
    util += gauss(M) * 0.004 * (1.5 - riskP);
    opts.push({ k: 'pass', q: q, kind: kind, tx: tx, ty: ty, u: util, ps: ps, kp: tuT > PL - 28 && Vr > 0.08 });
  }
  if (!rst) {
    var best = null, bs = -1e9, ang0 = Math.atan2(CY - P.y, gx - P.x), a, th, ex, ey, clr, sc;
    for (a = -3; a <= 3; a++) {
      th = ang0 + a * 0.42; ex = P.x + Math.cos(th) * 9; ey = P.y + Math.sin(th) * 9;
      if (ex < 1 || ex > PL - 1 || ey < 1 || ey > PW - 1) continue;
      clr = 99; for (j = 0; j < O.players.length; j++) clr = Math.min(clr, segDist(O.players[j].x, O.players[j].y, P.x, P.y, ex, ey));
      sc = V(uOf(T, ex), ey) * 2.2 + 0.012 * Math.min(clr, 6) - 0.002 * Math.abs(a);
      if (sc > bs) { bs = sc; best = { x: ex, y: ey, clr: clr }; }
    }
    if (best) {
      var free = best.clr > 4.4, pD = free ? 0.97 : clamp(0.28 + 0.005 * (P.e.dri - (pr.q ? pr.q.e.def : 60)) - 0.12 * press, 0.1, 0.7);
      var Ve = V(uOf(T, best.x), best.y), uc = pD * Ve * (0.8 + 0.6 * riskP) * (free ? 1 : 0.8) - (1 - pD) * (0.55 * V(PL - u, P.y) + 0.03) * (1.5 - riskP);
      uc += (st.dribK * m.drib - 1) * 0.006 + (T.counterT > 0 ? 0.006 : 0);
      opts.push({ k: 'carry', x: best.x, y: best.y, u: uc, free: free, pD: pD });
    }
    if (u > 72 && Math.abs(P.y - CY) > 17) {
      var inBox = 0, tq = null, tsc = -1;
      for (i = 0; i < T.players.length; i++) { q = T.players[i]; if (q !== P && uOf(T, q.x) > PL - BOXD - 3 && Math.abs(q.y - CY) < BOXW - 2) { inBox++; var s2 = q.e.phy * 0.4 + q.e.sho * 0.5 + 12 * M.rng(); if (s2 > tsc) { tsc = s2; tq = q; } } }
      if (inBox) { var pc = clamp(0.3 + 0.35 * pq - 0.22 * press, 0.1, 0.8); opts.push({ k: 'cross', q: tq, u: pc * 0.16 * (1 + 0.12 * inBox) * st.crossK * m.cross * 0.75 + 0.004 }); }
    }
    if (u < 30 && press > 0.6) opts.push({ k: 'clear', u: 0.002 + 0.01 * press * (1.1 - riskP) });
    if ((P.holdN || 0) < 2) opts.push({ k: 'hold', u: -0.006 + tw * 0.012 - 0.002 * press });
  } else if (rst === 'gk') opts.push({ k: 'clear', u: -0.05 });
  var pick = null, pu = -1e9;
  for (i = 0; i < opts.length; i++) if (opts[i].u > pu) { pu = opts[i].u; pick = opts[i]; }
  if (!pick) { doClear(M, P); return; }
  var thinkBase = st.thinkInt * (0.55 + 0.6 * M.rng()) * (1 - 0.35 * press);
  if (pick.k === 'shoot') doShoot(M, P, {});
  else if (pick.k === 'pass') doPass(M, P, { q: pick.q, kind: pick.kind, tx: pick.tx, ty: pick.ty, kp: pick.kp, ps: pick.ps, throwin: rst === 'throw', noOff: rst === 'throw' || rst === 'gk' || rst === 'ko' });
  else if (pick.k === 'cross') doCross(M, P, pick.q);
  else if (pick.k === 'clear') doClear(M, P);
  else if (pick.k === 'carry') {
    P.dr = { x: pick.x, y: pick.y, spd: pick.free ? 0.86 : 0.95, sprint: !pick.free }; P.think = 0.9 + 0.5 * M.rng();
    if (!pick.free && M.t - (P.lastTake || -9) > 1.5) { P.s.drib++; T.s.drib++; P.dribChk = M.t + 1.4; P.lastTake = M.t; }
  } else { P.dr = null; P.think = 0.6 + 0.3 * M.rng(); P.holdN = (P.holdN || 0) + 1; }
  if (pick.k !== 'hold') P.holdN = 0;
  if (pick.k !== 'carry' && pick.k !== 'hold') P.think = thinkBase;
}

/* ------------------------------------------------ shots */
function doShoot(M, P, o) {
  o = o || {};
  var T = M.teams[P.team], O = M.teams[1 - P.team], B = M.ball, gx = goalX(T), gd = hyp(gx - P.x, CY - P.y), ang = goalAngle(P.x, P.y, gx);
  var pr = (o.free || o.pen) ? 0 : pressureOn(M, P).p;
  var xg = o.pen ? 0.76 : xgModel(gd, ang) * (o.head ? 0.62 : 1) * (1 - 0.28 * pr) * (o.free ? 1.35 : 1);
  var q = P.e.sho / 100, gk = O.gkP, gkR = gk ? gk.gkR : 0.3;
  var pg = o.pen ? clamp(0.76 + (q - 0.6) * 0.3 - (gkR - 0.6) * 0.25, 0.55, 0.9) : clamp(xg * (0.72 + 0.55 * q) * (1.28 - 0.5 * gkR), 0.003, 0.93);
  var onP = o.pen ? 0.9 : clamp(0.12 + 0.28 * q + 0.35 * ang - 0.004 * gd - 0.12 * pr + (o.head ? -0.04 : 0), 0.08, 0.75);
  if (pg > onP * 0.95) pg = onP * 0.95;
  var r = M.rng(), out, blocker = null, blockP = o.free ? 0.22 : clamp(0.18 + 0.32 * pr + (gd > 20 ? 0.06 : 0), 0.08, 0.55);
  if (r < pg) out = 'goal'; else if (r < onP) out = 'save';
  else { var r2 = M.rng(); out = (r2 < blockP && !o.head && !o.pen) ? 'block' : (r2 > 0.93 ? 'post' : 'miss'); }
  var dirx = gx - P.x, diry = CY - P.y, dl = Math.max(1, hyp(dirx, diry)), j, q2, bd = 99;
  if (out === 'block') {
    for (j = 0; j < O.players.length; j++) { q2 = O.players[j]; if (q2.gk) continue; var sd = segDist(q2.x, q2.y, P.x, P.y, gx, CY), along = ((q2.x - P.x) * dirx + (q2.y - P.y) * diry) / dl; if (sd < 2.2 && along > 1.2 && along < dl - 1 && along < bd) { bd = along; blocker = q2; } }
    if (!blocker) out = 'miss';
  }
  var ty, tz, gsd = gk ? (gk.y > CY ? -1 : 1) : 1, sgn2 = M.rng() < 0.5 ? -1 : 1;
  if (out === 'goal') { var sd2 = M.rng() < 0.65 ? gsd : sgn2; ty = CY + sd2 * HGW * (0.45 + 0.5 * M.rng()); tz = 0.25 + M.rng() * 1.9; }
  else if (out === 'save') { ty = CY + (M.rng() - 0.5) * 2 * HGW * 0.85; tz = 0.2 + M.rng() * 1.8; }
  else if (out === 'post') { ty = CY + sgn2 * HGW; tz = 1.0 + M.rng() * 0.8; }
  else if (out === 'block') { ty = blocker.y; tz = 0.4; }
  else { if (M.rng() < 0.4) { ty = CY + (M.rng() - 0.5) * 2 * HGW * 0.9; tz = GH + 0.5 + M.rng() * 3.5; } else { ty = CY + sgn2 * (HGW + 0.5 + M.rng() * 3.2); tz = M.rng() * 3; } }
  var tgx = out === 'block' ? blocker.x : gx, dd = Math.max(2, hyp(tgx - P.x, ty - P.y));
  var sp = o.head ? rr(M, 11, 17) : o.pen ? rr(M, 24, 28) : o.free ? rr(M, 23, 30) : clamp(16 + 13 * q + rr(M, -2, 3), 15, 31);
  var Tf = dd / (sp * 0.95), vz = (tz - (o.head ? 1.9 : 0.15) + 4.9 * Tf * Tf) / Tf;
  var ast = (!o.pen && !o.free && P.assistFrom && M.t - P.assistT < 7 && P.assistFrom !== P) ? P.assistFrom : null;
  kickBall(M, P, tgx, ty, sp, vz, 'shot', null, { noStat: true });
  B.pass = null; B.aerial = false; if (o.head) B.z = 1.9;
  B.shot = { ox: P.x, oy: P.y, P: P, team: P.team, out: out, xg: xg, head: !!o.head, free: !!o.free, pen: !!o.pen, t0: M.t, blocker: blocker, ty: ty, tz: tz, ast: ast, done: false };
  P.s.shots++; T.s.shots++; T.s.xg += xg; P.s.xg += xg;
  if (out === 'goal' || out === 'save') { P.s.sot++; T.s.sot++; }
  if (xg >= 0.3) T.s.bigCh++;
  if (o.pen) T.s.pen++;
  if (ast) { ast.s.kp++; ast.s.xa += xg; }
  if (gk && !gk.dive) {
    var dvx = gx + (gx > CX ? -0.8 : 0.8);
    if (out === 'save') gk.dive = { x: dvx, y: clamp(ty, CY - HGW - 0.6, CY + HGW + 0.6), t1: M.t + Tf * 0.95 };
    else if (out === 'goal' && M.rng() < 0.75) gk.dive = { x: dvx, y: clamp(ty + (M.rng() < 0.5 ? -1 : 1) * (1.2 + 2 * M.rng()) * (ty > CY ? -1 : 1), CY - HGW - 0.6, CY + HGW + 0.6), t1: M.t + Tf * 0.95 };
    if (gk.dive) gk.dvT = 0;
  }
}
function shotStep(M, ox, oy) {
  var B = M.ball, S = B.shot, gx, crossed;
  if (!S) return false;
  var T = M.teams[S.team], O = M.teams[1 - S.team];
  gx = goalX(T);
  if (S.out === 'block' && S.blocker) {
    var bl = S.blocker;
    if (segDist(bl.x, bl.y, ox, oy, B.x, B.y) < 1.0) {
      var th = Math.atan2(B.y - oy, B.x - ox) + gauss(M) * 1.2, sp = rr(M, 5, 11);
      B.vx = Math.cos(th) * sp; B.vy = Math.sin(th) * sp; B.vz = rr(M, 0, 3); B.x = bl.x; B.y = bl.y; B.kind = 'loose'; B.last = bl; B.lastTeam = bl.team; B.shot = null; B.pass = null; B.aerial = false;
      bl.s.tkWon += 0; O.s.blocks++; M.poss = S.team;
      var o = ev(M, 'block', { team: S.team, pn: S.P.name, qn: bl.name, p: S.P.id, xg: S.xg, sx: S.ox, sy: S.oy, st: S.team }); say(M, 'block', o);
      if (M.rng() < 0.34) cornerNow(M, S.team, goalX(T), B.y);
      bl.cd = 0.4; return true;
    }
    return false;
  }
  crossed = gx > CX ? (ox < gx && B.x >= gx) : (ox > gx && B.x <= gx);
  if (S.out === 'save' && !S.done && Math.abs(B.x - gx) < 2.2) { S.done = true; resolveSave(M, S); return true; }
  if (crossed && S.out === 'post') {
    var o2 = ev(M, 'post', { team: S.team, pn: S.P.name, p: S.P.id, xg: S.xg, sx: S.ox, sy: S.oy, st: S.team }); say(M, 'post', o2);
    B.vx = -B.vx * 0.55; B.vy = (M.rng() < 0.5 ? -1 : 1) * rr(M, 3, 8); B.vz = rr(M, 0, 3); B.x = gx - T.dir * 0.3; B.shot = null; B.kind = 'loose'; B.last = S.P; B.lastTeam = S.team; B.pass = null; B.aerial = false; M.poss = S.team;
    return true;
  }
  if (crossed && S.out === 'miss') {
    B.shot = null; var o3 = ev(M, 'miss', { team: S.team, pn: S.P.name, p: S.P.id, xg: S.xg, sx: S.ox, sy: S.oy, st: S.team }); say(M, 'miss', o3);
  }
  return false;
}
function cornerNow(M, att, edge, yRef) {
  M.teams[att].s.corners++;
  var o = ev(M, 'corner', { team: att, Tn: M.teams[att].name }); say(M, 'corner', o);
  startRestart(M, 'corner', att, edge, yRef < CY ? 0.3 : PW - 0.3);
}
function resolveSave(M, S) {
  var B = M.ball, T = M.teams[S.team], O = M.teams[1 - S.team], gk = O.gkP, P = S.P, gx = goalX(T);
  B.shot = null;
  if (!gk) { B.shot = S; S.out = 'goal'; return; }
  O.s.saves++; gk.s.saves++;
  var o = ev(M, 'save', { team: O.id, pn: P.name, kn: gk.name, p: P.id, k: gk.id, xg: S.xg, sx: S.ox, sy: S.oy, st: S.team }); say(M, 'save', o);
  var r = M.rng(), catchP = clamp(0.62 - 0.55 * S.xg + (gk.gkR - 0.6) * 0.5, 0.18, 0.85);
  if (r < catchP) { gk.x = B.x; gk.y = B.y; B.last = gk; takeBall(M, gk); turnover(M, O.id); }
  else if (r < catchP + 0.28) {
    if (M.rng() < 0.7) { B.last = gk; B.lastTeam = O.id; cornerNow(M, S.team, gx, B.y); return; }
    B.vx = (gx > CX ? 1 : -1) * rr(M, 2, 6); B.vy = (B.y < CY ? -1 : 1) * rr(M, 5, 9); B.vz = rr(M, 1, 4); B.last = gk; B.lastTeam = O.id; B.kind = 'loose'; B.pass = null; M.poss = S.team;
  } else {
    var th = Math.atan2(CY - B.y, -(gx > CX ? 1 : -1)) + (M.rng() - 0.5) * 2.2, sp = rr(M, 5, 10);
    B.vx = Math.cos(th) * sp; B.vy = Math.sin(th) * sp; B.vz = rr(M, 0, 2.5); B.x = gx - T.dir * 0.8; B.last = gk; B.lastTeam = O.id; B.kind = 'loose'; B.pass = null; B.aerial = false; M.poss = S.team;
  }
}
function goalScored(M, att) {
  var B = M.ball, T = M.teams[att], O = M.teams[1 - att], S = B.shot, P = (S && S.P) || B.last, own = !P || P.team !== att;
  if (!P) P = T.players[0];
  T.score++;
  var ast = null;
  if (!own) { P.s.goals++; if (S && S.ast) { ast = S.ast; ast.s.assists++; } }
  else { P.s.og = (P.s.og || 0) + 1; }
  if (O.gkP) O.gkP.s.conc++;
  var o = ev(M, 'goal', { team: att, pn: P.name, Tn: T.name, p: P.id, q: ast ? ast.id : -1, an: ast ? ast.name : '', xg: S ? S.xg : 0, sx: S ? S.ox : -1, sy: S ? S.oy : -1, st: att, own: own, score: [M.teams[0].score, M.teams[1].score], pen: !!(S && S.pen), head: !!(S && S.head) });
  say(M, 'goal', o); if (own) o.text = 'OWN GOAL! ' + P.name + ' puts it into his own net.';
  M.state = 'goal'; M.gt = 8.5; M.celeb = { team: att, p: own ? -1 : P.id, t: M.t };
  if (!own) P.celT = 0;
  B.owner = null; B.shot = null; B.kind = 'dead'; B.pass = null; B.aerial = false; B.vx *= 0.2; B.vy *= 0.2;
  M.kickTeam = 1 - att;
}
function checkOut(M, ox, oy, oz) {
  var B = M.ball, lt = B.lastTeam < 0 ? 0 : B.lastTeam, ln = B.x < 0 || B.x > PL, tl = B.y < 0 || B.y > PW, edge, t, yc, zc, att, dt;
  if (!ln && !tl) return false;
  if (ln) {
    edge = B.x < 0 ? 0 : PL; t = (edge - ox) / ((B.x - ox) || 1); yc = oy + t * (B.y - oy); zc = oz + t * (B.z - oz);
    att = goalX(M.teams[0]) === edge ? 0 : 1; dt = 1 - att;
    if (Math.abs(yc - CY) < HGW && zc < GH) { goalScored(M, att); return true; }
    if (lt === att || (B.shot && B.shot.team === att)) {
      var gk = M.teams[dt].gkP; if (B.shot) B.shot = null;
      startRestart(M, 'goalkick', dt, edge === 0 ? SIXD : PL - SIXD, CY + (M.rng() < 0.5 ? -1 : 1) * 4.5);
    } else {
      M.teams[att].s.corners++;
      var o = ev(M, 'corner', { team: att, Tn: M.teams[att].name }); say(M, 'corner', o);
      startRestart(M, 'corner', att, edge, yc < CY ? 0.3 : PW - 0.3);
    }
    return true;
  }
  var ye = B.y < 0 ? 0 : PW, t2 = (ye - oy) / ((B.y - oy) || 1), xc = clamp(ox + t2 * (B.x - ox), 1.5, PL - 1.5);
  startRestart(M, 'throwin', 1 - lt, xc, ye === 0 ? 0.2 : PW - 0.2);
  return true;
}
function aerialDuel(M) {
  var B = M.ball, tid, i, P, T, d, s, best = null, bs = -1;
  for (tid = 0; tid < 2; tid++) {
    T = M.teams[tid];
    for (i = 0; i < T.players.length; i++) {
      P = T.players[i]; if (P.cd > 0 || P.stun > 0.8 || P.dive) continue;
      d = hyp(P.x - B.x, P.y - B.y); if (d > 2.6) continue;
      s = (P.e.phy * 0.5 + (P.team === B.lastTeam ? P.e.sho * 0.3 : P.e.def * 0.35) + P.e.pac * 0.05 + 16 * M.rng()) * (1.25 - d / 4) * (P.gk ? 1.12 : 1) * (B.pass && B.pass.to === P ? 1.12 : 1);
      if (s > bs) { bs = s; best = P; }
    }
  }
  if (!best) return false;
  var W = best, T2 = M.teams[W.team], uW = uOf(T2, W.x);
  B.aerial = false; W.cd = 0.3;
  var pass = B.pass; if (pass && pass.off && pass.to === W) { callOffside(M, W); return true; }
  if (W.gk) { if (M.rng() < 0.84) { takeBall(M, W); } else { W.x = B.x; W.y = B.y; doClear(M, W); } return true; }
  var shootZone = uW > PL - 19 && Math.abs(W.y - CY) < 17, kd = B.kind, setP = kd === 'cross' || kd === 'corner';
  if (shootZone && (setP || M.rng() < 0.12)) { W.x = B.x; W.y = B.y; B.pass = null; doShoot(M, W, { head: true }); return true; }
  var pressW = pressureOn(M, W).p;
  if (uW < 22 && (setP || pressW > 0.4) && M.rng() < 0.8) {
    if (B.lastTeam !== W.team && M.state === 'play') turnover(M, W.team);
    W.x = B.x; W.y = B.y; M.poss = W.team; doClear(M, W); return true;
  }
  if (M.rng() < 0.4) {
    var mate = null, md = 99; T2.players.forEach(function (p) { if (p !== W && !p.gk) { var dm = dist(p, W); if (dm > 4 && dm < md) { md = dm; mate = p; } } });
    if (mate) { if (B.lastTeam !== W.team && M.state === 'play') turnover(M, W.team); W.x = B.x; W.y = B.y; M.poss = W.team; doPass(M, W, { q: mate, kind: 'pass', tx: mate.x, ty: mate.y, noOff: true }); return true; }
  }
  takeBall(M, W); return true;
}
function capture(M, ox, oy, oz) {
  var B = M.ball, cands = [], tid, i, P, T, sd, R;
  if (B.shot || B.z > 2.6) return false;
  if (B.aerial && B.vz < 0 && B.z > 0.6) return aerialDuel(M);
  if (B.z > 1.5) return false;
  for (tid = 0; tid < 2; tid++) {
    T = M.teams[tid];
    for (i = 0; i < T.players.length; i++) {
      P = T.players[i]; if (P.cd > 0 || P.stun > 1.2 || P.dive) continue;
      if (B.pass && B.kind === 'pass' && P.team !== B.pass.from.team && M.t - B.pass.t < 0.3) continue;
      sd = segDist(P.x, P.y, ox, oy, B.x, B.y);
      R = P.gk ? (inOwnBox(T, B.x, B.y) ? 2.1 : 1.3) : 1.2;
      if (!P.gk && B.pass && B.kind === 'pass' && P.team !== B.pass.from.team && B.pass.to !== P) R = 0.95;
      if (B.pass && B.pass.to === P) R += 0.5;
      if (B.z > 0.6) R -= 0.25;
      if (sd < R) cands.push({ p: P, sd: sd, R: R });
    }
  }
  if (!cands.length) return false;
  var best = null, bw = -1, c, w, recv = B.pass && B.pass.to;
  for (i = 0; i < cands.length; i++) {
    c = cands[i]; P = c.p;
    w = (0.45 + 0.55 * M.rng()) * (1.5 - c.sd / c.R) * (0.55 + P.e.dri / 220 + P.e.pac / 400 + P.e.def / 400) * (P === recv ? 1.9 : 1) * (P.team === B.lastTeam ? 1.12 : 1) * (recv && P.team !== recv.team && B.kind !== 'loose' ? 0.62 : 1);
    if (w > bw) { bw = w; best = c; }
  }
  if (recv && best.p !== recv && M.rng() < 0.8) { for (i = 0; i < cands.length; i++) if (cands[i].p === recv) { best = cands[i]; break; } }
  P = best.p;
  var press = pressureOn(M, P).p, fast = Math.max(0, hyp(B.vx, B.vy) - 6);
  var pc = clamp(0.975 - 0.005 * fast - 0.18 * press - (B.z > 0.6 ? 0.08 : 0) + 0.0012 * (P.e.dri - 60), 0.45, 0.99);
  if (P.gk) pc = Math.max(pc, 0.88);
  if (P === recv) pc = Math.max(pc, 0.9);
  if (M.rng() < pc) takeBall(M, P);
  else { B.vx = B.vx * 0.45 + gauss(M) * 1.8; B.vy = B.vy * 0.45 + gauss(M) * 1.8; P.cd = 0.5; B.last = P; B.lastTeam = P.team; B.pass = null; B.kind = 'loose'; M.poss = P.team; }
  return true;
}
function ballStep(M) {
  var B = M.ball, n = 2, h = DT / n, s, ox, oy, oz, k;
  if (B.owner) {
    var P = B.owner;
    B.x = P.x + P.fx * 0.7; B.y = P.y + P.fy * 0.7; B.z = 0; B.vx = P.vx; B.vy = P.vy; B.vz = 0;
    if (B.x < 0 || B.x > PL || B.y < 0 || B.y > PW) { B.owner = null; B.last = P; B.lastTeam = P.team; B.vx = B.vy = 0; B.pass = null; checkOut(M, clamp(B.x, 0.05, PL - 0.05), clamp(B.y, 0.05, PW - 0.05), 0); }
    return;
  }
  for (s = 0; s < n; s++) {
    ox = B.x; oy = B.y; oz = B.z;
    if (B.z > 0.02 || B.vz > 0.01) { B.vz -= 9.8 * h; B.vx *= (1 - 0.06 * h); B.vy *= (1 - 0.06 * h); }
    else { k = Math.exp(-DRAG * h); B.vx *= k; B.vy *= k; }
    B.x += B.vx * h; B.y += B.vy * h; B.z += B.vz * h;
    if (B.z < 0) { B.z = 0; if (B.vz < -1.2) { B.vz = -B.vz * 0.52; B.vx *= 0.85; B.vy *= 0.85; } else B.vz = 0; }
    if (B.z === 0 && B.vz === 0) B.aerial = false;
    if (shotStep(M, ox, oy)) { if (M.state !== 'play') return; continue; }
    if (checkOut(M, ox, oy, oz)) return;
    if (M.state !== 'play') return;
    if (capture(M, ox, oy, oz)) { if (M.state !== 'play') return; if (B.owner) return; }
  }
}

/* ------------------------------------------------ duels, fouls, cards */
function card(M, q, kind) {
  var O = M.teams[q.team];
  if (kind === 'yellow') {
    q.yc++; q.s.yc++; O.s.yc++;
    var o = ev(M, 'yellow', { team: q.team, pn: q.name, p: q.id }); say(M, 'yellow', o);
    if (q.yc >= 2) { var o2 = ev(M, 'red', { team: q.team, pn: q.name, p: q.id, second: true, Tn: O.name, nn: String(O.players.length - 1) }); say(M, 'red', o2); o2.text = 'SECOND YELLOW! ' + q.name + ' is sent off.'; q.s.rc++; O.s.rc++; sendOff(M, q); }
  } else {
    q.s.rc++; O.s.rc++;
    var o3 = ev(M, 'red', { team: q.team, pn: q.name, p: q.id, Tn: O.name, nn: String(O.players.length - 1) }); say(M, 'red', o3); sendOff(M, q);
  }
}
function foul(M, q, C) {
  var O = M.teams[q.team], B = M.ball;
  q.s.fouls++; O.s.fouls++; C.s.fouled++;
  var o = ev(M, 'foul', { team: q.team, pn: q.name, qn: C.name, p: q.id, q: C.id }); say(M, 'foul', o);
  C.stun = 2.4; C.fallT = 0;
  var pen = uOf(O, C.x) < BOXD && Math.abs(C.y - CY) < BOXW, fx = clamp(C.x, 1, PL - 1), fy = clamp(C.y, 1, PW - 1);
  var r = M.rng() / M.strict, pY = clamp(0.15 * O.st.tackleAgg * q.m.tackle * (q.yc ? 1.25 : 1), 0.04, 0.55), pR = 0.012 * O.st.tackleAgg;
  B.owner = null; B.kind = 'dead'; B.pass = null;
  if (pen) { var o4 = ev(M, 'pen', { team: C.team, Tn: M.teams[C.team].name }); say(M, 'pen', o4); startRestart(M, 'penalty', C.team, goalX(M.teams[C.team]) + (goalX(M.teams[C.team]) > CX ? -SPOT : SPOT), CY); }
  else startRestart(M, 'freekick', C.team, fx, fy);
  if (r < pR) card(M, q, 'red'); else if (r < pR + pY) card(M, q, 'yellow');
  if (M.rs && M.rs.taker && M.rs.taker.red) M.rs.taker = pickTaker(M, M.teams[M.rs.team], M.rs.type, M.rs.x, M.rs.y);
}
function challenge(M, q, C) {
  var O = M.teams[q.team], B = M.ball;
  q.s.tackles++; O.s.tackles++; q.tkT = 0;
  var foulP = clamp(0.1 * O.st.tackleAgg * q.m.tackle * (1.15 - q.e.def / 140), 0.03, 0.34);
  var winP = clamp(0.42 + 0.35 * (q.e.def - C.e.dri) / 100 + 0.12 * (q.e.phy - C.e.phy) / 100, 0.15, 0.78);
  if (M.rng() < foulP) { foul(M, q, C); return; }
  if (M.rng() < winP) {
    q.s.tkWon++; O.s.tkWon++; C.stun = 0.5;
    if (M.rng() < 0.62) { turnover(M, q.team); takeBall(M, q); }
    else {
      var th = M.rng() * 6.283, sp = rr(M, 3, 6);
      B.owner = null; B.x = C.x + C.fx * 0.6; B.y = C.y + C.fy * 0.6; B.vx = Math.cos(th) * sp; B.vy = Math.sin(th) * sp; B.vz = 0; B.kind = 'loose'; B.last = q; B.lastTeam = q.team; B.pass = null; M.poss = q.team; turnover(M, q.team); q.cd = 0.3;
    }
  } else { q.stun = 0.9; }
}
function tackles(M) {
  var B = M.ball, C = B.owner; if (!C) return;
  var O = M.teams[1 - C.team], i, q, d, rate, list = O.players.slice();
  for (i = 0; i < list.length; i++) {
    q = list[i]; if (q.gk || q.tcd > 0 || q.stun > 0.6 || q.red || q.off) continue;
    d = dist(q, C); if (d > 1.9) continue;
    if (M.t - (C.gotT || 0) < 0.7) return;
    rate = 0.26 * O.st.tackleAgg * q.m.tackle * (0.65 + 0.35 * clamp(q.m.close + 0.5, 0, 1.3)) * (q.e.def + 25) / (C.e.dri + 25) * (1.15 - 0.3 * clamp(d - 0.8, 0, 1));
    if (M.rng() < 1 - Math.exp(-rate * DT)) { q.tcd = 1.8; challenge(M, q, C); if (B.owner !== C || M.state !== 'play') return; }
  }
}

/* ------------------------------------------------ restarts and set pieces */
function pickTaker(M, T, type, x, y) {
  var best = null, bs = -1e9, i, P, s, d, gdist = hyp(goalX(T) - x, CY - y);
  for (i = 0; i < T.players.length; i++) {
    P = T.players[i];
    if (type === 'goalkick') { if (P.gk) return P; continue; }
    d = hyp(P.x - x, P.y - y);
    if (type === 'penalty') s = P.e.sho + P.ovr * 0.3 - (P.gk ? 200 : 0);
    else if (type === 'corner') s = P.e.pas + (/^(LW|RW|LM|RM)$/.test(T.sp[P.slot]) ? 12 : 0) + (/^(LB|RB|CAM)$/.test(T.sp[P.slot]) ? 6 : 0) - d * 0.08 - (P.gk ? 300 : 0);
    else if (type === 'freekick') s = gdist < 34 ? (P.e.sho * 0.55 + P.e.pas * 0.45 - (P.gk ? 300 : 0)) : (P.e.pas - d * 0.7 - (P.gk ? 30 : 0));
    else if (type === 'throwin') s = -d - (P.gk ? 200 : 0) + (/^(LB|RB|LM|RM|LW|RW)$/.test(T.sp[P.slot]) ? 5 : 0);
    else s = (/^(ST|CF|CAM)$/.test(T.sp[P.slot]) ? 20 : 0) + P.e.pas * 0.1 - (P.gk ? 200 : 0) - d * 0.2;
    if (s > bs) { bs = s; best = P; }
  }
  if (!best) { for (i = 0; i < T.players.length; i++) if (T.players[i].gk) return T.players[i]; best = T.players[0]; }
  return best;
}
function startRestart(M, type, team, x, y, opt) {
  var B = M.ball, T = M.teams[team], O = M.teams[1 - team];
  opt = opt || {};
  M.state = type === 'kickoff' ? 'kickoff' : 'dead';
  B.owner = null; B.x = x; B.y = y; B.z = 0; B.vx = B.vy = B.vz = 0; B.kind = 'dead'; B.shot = null; B.pass = null; B.aerial = false;
  M.poss = team;
  var wait = { throwin: 2.2, goalkick: 3.6, corner: 6.5, freekick: 5, penalty: 7.5, kickoff: 3.2 }[type] || 3;
  if (opt.indirect) wait = 4;
  if (T.score > O.score) wait *= 1 + 0.55 * T.st.timeWaste;
  M.rs = { type: type, team: team, x: x, y: y, t: wait, taker: null, opt: opt };
  M.rs.taker = pickTaker(M, T, type, x, y);
  T.counterT = 0;
}
function keepAway(P, x, y, r) {
  var dx = P.tx - x, dy = P.ty - y, d = hyp(dx, dy);
  if (d < r) { if (d < 0.01) { dx = 1; dy = 0; d = 1; } P.tx = x + dx / d * r; P.ty = y + dy / d * r; }
}
function kickoffTarget(M, T, P) {
  var k = P.slot, slots = FORMS[T.form], u, y;
  if (P.gk) { P.tx = xOf(T, 3); P.ty = CY; return; }
  u = clamp(slots[k][1] * PL * 0.92, 8, 49); y = CY + T.sgn * slots[k][2] * CY * 0.8;
  P.tx = xOf(T, u); P.ty = y;
}
function cornerPlan(M, rs, T, O) {
  var gx = goalX(T), dirIn = -T.dir, side = rs.y < CY ? -1 : 1, n = T.st.cornerMen, taker = rs.taker, cand = [], i, P, q, j;
  T.players.forEach(function (p) { if (!p.gk && p !== taker) cand.push(p); });
  cand.sort(function (a, b) { return (b.e.phy + b.e.sho * 0.5 + (T.fr[b.slot] < 0.2 ? 15 : 0)) - (a.e.phy + a.e.sho * 0.5 + (T.fr[a.slot] < 0.2 ? 15 : 0)); });
  var Z = [[5.0, side * 3.6], [6.2, -side * 4.4], [10.5, -side * 0.5], [5.8, -side * 0.4], [17.5, -side * 4], [16, side * 5], [9, -side * 9]], att = [];
  taker.tx = rs.x; taker.ty = rs.y;
  for (i = 0; i < cand.length; i++) {
    P = cand[i];
    if (i < n) { P.tx = gx + dirIn * Z[i][0]; P.ty = CY + Z[i][1]; att.push(P); }
    else { var bi = i - n; P.tx = xOf(T, 40 + (bi < 2 ? 8 : 0) - bi * 2); P.ty = CY + (bi % 2 ? 1 : -1) * (6 + bi * 3); }
  }
  if (T.st.corners === 'short' && cand.length > n) { cand[n].tx = gx + dirIn * 7; cand[n].ty = rs.y + (side < 0 ? 7 : -7); }
  var gk = O.gkP, def = O.players.filter(function (p) { return !p.gk; }).sort(function (a, b) { return (b.e.phy + b.e.def) - (a.e.phy + a.e.def); });
  if (gk) { gk.tx = gx + dirIn * 0.9; gk.ty = CY + side * 1.2; }
  var cd = O.st.cornerDef, nz = cd === 'zonal' ? 6 : cd === 'man' ? 0 : cd === 'counter' ? 4 : 3, used = {}, zl = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5];
  if (cd === 'counter') { var fw = def.slice().sort(function (a, b) { return O.fr[b.slot] - O.fr[a.slot]; }).slice(0, 2); fw.forEach(function (p, ii) { used[p.id] = 1; p.tx = xOf(O, 52); p.ty = CY + (ii ? 6 : -6); }); }
  var zi = 0;
  for (i = 0; i < def.length && zi < nz; i++) { P = def[i]; if (used[P.id]) continue; used[P.id] = 1; P.tx = gx + dirIn * 5.5; P.ty = CY + zl[zi % 6]; zi++; }
  for (i = 0; i < def.length; i++) {
    P = def[i]; if (used[P.id]) continue; used[P.id] = 1;
    var bq = null, bd = 99;
    for (j = 0; j < att.length; j++) { var d = hyp(att[j].tx - P.x, att[j].ty - P.y); if (d < bd && !att[j].marked) { bd = d; bq = att[j]; } }
    if (bq) { bq.marked = 1; P.tx = bq.tx + (gx - bq.tx) * 0.12; P.ty = bq.ty; } else { P.tx = gx + dirIn * 20; P.ty = CY + (i % 2 ? 1 : -1) * 10; }
  }
  att.forEach(function (a) { a.marked = 0; });
}
function fkPlan(M, rs, T, O) {
  var gx = goalX(T), gd = hyp(gx - rs.x, CY - rs.y), taker = rs.taker, uT = uOf(T, rs.x), i, q, ux = (gx - rs.x) / Math.max(1, gd), uy = (CY - rs.y) / Math.max(1, gd);
  taker.tx = rs.x - T.dir * 0.8; taker.ty = rs.y;
  var wallN = rs.opt.indirect ? 0 : (gd < 20 ? 5 : gd < 26 ? 4 : gd < 32 ? 3 : 0), wall = [];
  if (wallN) {
    wall = O.players.filter(function (p) { return !p.gk; }).sort(function (a, b) { return b.e.phy - a.e.phy; }).slice(0, wallN);
    wall.forEach(function (p, ii) { var o = ii - (wallN - 1) / 2; p.tx = rs.x + ux * 9.6 - uy * o * 0.8; p.ty = rs.y + uy * 9.6 + ux * o * 0.8; });
  }
  O.players.forEach(function (p) { if (wall.indexOf(p) < 0 && !p.gk) keepAway(p, rs.x, rs.y, 9.6); });
  T.players.forEach(function (p) { if (p !== taker) keepAway(p, rs.x, rs.y, 2.5); });
  if (uT > 60) {
    var cand = T.players.filter(function (p) { return !p.gk && p !== taker; }).sort(function (a, b) { return (b.e.phy + b.e.sho * 0.5) - (a.e.phy + a.e.sho * 0.5); }).slice(0, 5), dirIn = -T.dir, Z = [[7, -4], [8, 1], [11, 5], [12, -7], [16, 0]];
    cand.forEach(function (p, ii) { p.tx = gx + dirIn * Z[ii][0]; p.ty = CY + Z[ii][1]; });
  }
  if (O.gkP) { O.gkP.tx = ownX(O) + (ownX(O) > CX ? -1.5 : 1.5); O.gkP.ty = CY + clamp((rs.y - CY) * 0.2, -3, 3); }
}
function penPlan(M, rs, T, O) {
  var gx = goalX(T), dirIn = -T.dir, taker = rs.taker, a = [], b = [];
  taker.tx = rs.x - T.dir * 1.2; taker.ty = CY;
  if (O.gkP) { O.gkP.tx = gx + dirIn * 0.4; O.gkP.ty = CY; }
  T.players.forEach(function (p) { if (p !== taker) a.push(p); });
  O.players.forEach(function (p) { if (!p.gk) b.push(p); });
  a.forEach(function (p, i) { p.tx = gx + dirIn * (BOXD + 3.5); p.ty = CY + (i - (a.length - 1) / 2) * 3.4; });
  b.forEach(function (p, i) { p.tx = gx + dirIn * (BOXD + 6.5); p.ty = CY + (i - (b.length - 1) / 2) * 3.4; });
  if (T.gkP && T.gkP !== taker) { T.gkP.tx = xOf(T, 30); T.gkP.ty = CY; }
}
function deadPlan(M) {
  var rs = M.rs, tp = rs.type, T = M.teams[rs.team], O = M.teams[1 - rs.team], i, P, q, tid, TT, gx = goalX(T);
  planAll(M);
  if (tp === 'kickoff') {
    for (tid = 0; tid < 2; tid++) {
      TT = M.teams[tid];
      for (i = 0; i < TT.players.length; i++) { P = TT.players[i]; kickoffTarget(M, TT, P); P.tx = xOf(TT, Math.min(uOf(TT, P.tx), TT === O ? 41.5 : 51)); P.spd = 0.8; }
    }
    var tk = rs.taker, partner = null, bd = 99;
    T.players.forEach(function (p) { if (p !== tk && !p.gk) { var d = Math.abs(p.ty - CY) + (T.fr[p.slot] > 0.4 ? 0 : 10); if (d < bd) { bd = d; partner = p; } } });
    tk.tx = CX; tk.ty = CY; if (partner) { partner.tx = xOf(T, 50); partner.ty = CY + 5; }
  } else if (tp === 'throwin') {
    rs.taker.tx = rs.x; rs.taker.ty = rs.y;
    var near = T.players.filter(function (p) { return p !== rs.taker && !p.gk; }).sort(function (a, b) { return dist(a, rs) - dist(b, rs); });
    var iy = rs.y < CY ? 8 : PW - 8;
    if (near[0]) { near[0].tx = clamp(rs.x + T.dir * 7, 3, PL - 3); near[0].ty = iy; near[0].spd = 0.9; }
    if (near[1]) { near[1].tx = clamp(rs.x - T.dir * 6, 3, PL - 3); near[1].ty = rs.y < CY ? 13 : PW - 13; near[1].spd = 0.9; }
  } else if (tp === 'goalkick') {
    rs.taker.tx = rs.x; rs.taker.ty = rs.y;
    O.players.forEach(function (p) { if (!p.gk && uOf(T, p.tx) < BOXD + 2.5) p.tx = xOf(T, BOXD + 3); });
  } else if (tp === 'corner') cornerPlan(M, rs, T, O);
  else if (tp === 'freekick') fkPlan(M, rs, T, O);
  else if (tp === 'penalty') penPlan(M, rs, T, O);
  if (tp !== 'kickoff') for (i = 0; i < 2; i++) M.teams[i].players.forEach(function (p) { p.sprint = false; p.spd = 0.85; });
}
function doCorner(M, rs, P) {
  var T = M.teams[rs.team], gx = goalX(T), dirIn = -T.dir, side = rs.y < CY ? -1 : 1, rt = T.st.corners;
  if (rt === 'mixed') rt = ['near', 'far', 'spot', 'edge', 'short', 'far', 'near', 'spot'][Math.floor(M.rng() * 8)];
  P.x = rs.x + dirIn * 0.5; P.y = rs.y + (side < 0 ? 0.5 : -0.5);
  var q = null, bd = 99;
  if (rt === 'short') {
    T.players.forEach(function (p) { if (p !== P && !p.gk) { var d = dist(p, P); if (d < bd && d > 3) { bd = d; q = p; } } });
    if (q) { doPass(M, P, { q: q, kind: 'pass', tx: q.x, ty: q.y, noOff: true }); return; }
    rt = 'far';
  }
  var zx, zy;
  if (rt === 'near') { zx = 5.0; zy = side * 3.6; } else if (rt === 'far') { zx = 6.2; zy = -side * 4.4; } else if (rt === 'spot') { zx = 10.5; zy = -side * 0.5; } else { zx = 17.5; zy = -side * 4; }
  var tx = gx + dirIn * zx, ty = CY + zy, tg = null; bd = 99;
  T.players.forEach(function (p) { if (p !== P && !p.gk) { var d = hyp(p.x - tx, p.y - ty); if (d < bd) { bd = d; tg = p; } } });
  if (rt === 'edge' && tg) { doPass(M, P, { q: tg, kind: 'pass', tx: tg.x, ty: tg.y, noOff: true }); return; }
  doCross(M, P, tg, { set: true, noOff: true });
}
function doFreeKick(M, rs, P) {
  var T = M.teams[rs.team], B = M.ball, gx = goalX(T), gd = hyp(gx - rs.x, CY - rs.y), fk = T.st.fk, uT = uOf(T, rs.x), act;
  P.x = rs.x - T.dir * 0.8; P.y = rs.y;
  var canShoot = gd < 31 && !rs.opt.indirect;
  if (rs.opt.indirect) act = uT > 66 ? 'cross' : 'short';
  else if (fk === 'shoot') act = canShoot ? 'shoot' : (uT > 58 ? 'cross' : 'short');
  else if (fk === 'cross') act = uT > 55 ? 'cross' : 'short';
  else if (fk === 'short') act = 'short';
  else if (canShoot && gd < 26 && M.rng() < 0.62) act = 'shoot';
  else if (uT > 62 && M.rng() < 0.55) act = 'cross';
  else act = 'short';
  if (act === 'shoot') { doShoot(M, P, { free: true }); return; }
  if (act === 'cross') {
    var tg = null, bs = -1;
    T.players.forEach(function (p) { if (p !== P && !p.gk && uOf(T, p.x) > PL - 22 && Math.abs(p.y - CY) < 14) { var s = p.e.phy + p.e.sho * 0.5 + 12 * M.rng(); if (s > bs) { bs = s; tg = p; } } });
    if (tg) { doCross(M, P, tg, { set: true, noOff: rs.opt.indirect ? false : true }); return; }
  }
  B.owner = P; B.kind = 'carry'; B.last = P; B.lastTeam = P.team; B.x = P.x; B.y = P.y; P.restrict = 'fk'; P.think = 0.2; P.hold = 0; P.dr = null; M.poss = P.team;
}
function executeRestart(M) {
  var rs = M.rs, T = M.teams[rs.team], B = M.ball, P = rs.taker, tp = rs.type;
  if (!P || P.red || P.off) P = rs.taker = pickTaker(M, T, tp, rs.x, rs.y);
  M.state = 'play'; M.rs = null;
  if (dist(P, rs) > 1.8) { P.x = rs.x - (tp === 'throwin' || tp === 'goalkick' ? 0 : T.dir * 0.5); P.y = rs.y; }
  B.x = rs.x; B.y = rs.y; B.z = 0;
  if (tp === 'kickoff' || tp === 'throwin' || tp === 'goalkick') {
    B.owner = P; B.kind = 'carry'; B.last = P; B.lastTeam = P.team; B.vx = B.vy = B.vz = 0; B.pass = null; M.poss = P.team;
    P.restrict = tp === 'throwin' ? 'throw' : tp === 'goalkick' ? 'gk' : 'ko'; P.think = 0.25; P.hold = 0; P.dr = null; P.s.touches++;
    P.fx = tp === 'throwin' ? 0 : T.dir; P.fy = tp === 'throwin' ? (rs.y < CY ? 1 : -1) : 0;
  } else if (tp === 'corner') doCorner(M, rs, P);
  else if (tp === 'freekick') doFreeKick(M, rs, P);
  else if (tp === 'penalty') { P.x = rs.x - T.dir * 1.0; P.y = CY; doShoot(M, P, { pen: true }); }
}
function stepDead(M) {
  var rs = M.rs, B = M.ball, P;
  if (!rs) { M.state = 'play'; return; }
  B.x = rs.x; B.y = rs.y; B.z = 0; B.vx = B.vy = B.vz = 0; B.owner = null;
  P = rs.taker;
  if (!P || P.red || P.off) P = rs.taker = pickTaker(M, M.teams[rs.team], rs.type, rs.x, rs.y);
  deadPlan(M); movePlayers(M);
  rs.t -= DT;
  if (rs.t <= 0 && (dist(P, rs) < 2.2 || rs.t < -5)) executeRestart(M);
}
function stepGoal(M) {
  var B = M.ball, S = M.celeb, tid, i, P, T, sc = S && S.p >= 0 ? M.byId[S.p] : null;
  B.vx *= 0.9; B.vy *= 0.9; B.x = clamp(B.x + B.vx * DT, -2.2, PL + 2.2); B.y = clamp(B.y + B.vy * DT, -1, PW + 1); B.z = 0;
  for (tid = 0; tid < 2; tid++) {
    T = M.teams[tid];
    for (i = 0; i < T.players.length; i++) { P = T.players[i]; kickoffTarget(M, T, P); P.sprint = false; P.spd = 0.8; if (M.gt > 3.5 && tid === S.team && P.id !== (sc && sc.id) && !P.gk) { } }
  }
  if (sc && M.gt > 3.5) {
    var T2 = M.teams[S.team], cy = sc.y < CY ? 3 : PW - 3, cx = goalX(T2) - T2.dir * 4;
    sc.tx = cx; sc.ty = cy; sc.sprint = true;
    var mates = T2.players.filter(function (p) { return p !== sc && !p.gk; }).sort(function (a, b) { return dist(a, sc) - dist(b, sc); });
    mates.slice(0, 4).forEach(function (p, ii) { p.tx = sc.x + (ii - 1.5) * 1.5; p.ty = sc.y + (ii % 2 ? 1.5 : -1.5); p.sprint = true; });
  }
  movePlayers(M);
  M.gt -= DT;
  if (M.gt <= 0) {
    for (tid = 0; tid < 2; tid++) M.teams[tid].players.forEach(function (p) { kickoffTarget(M, M.teams[tid], p); var d = hyp(p.tx - p.x, p.ty - p.y); if (d > 14) { p.x = p.tx + (p.x - p.tx) / d * 14; p.y = p.ty + (p.y - p.ty) / d * 14; } });
    startRestart(M, 'kickoff', M.kickTeam, CX, CY);
  }
}

/* ------------------------------------------------ clock, half time, AI */
function stoppage(M) {
  var g = 0, s = 0, c = 0, i, e;
  for (i = M.evStart; i < M.ev.length; i++) { e = M.ev[i]; if (e.type === 'goal') g++; else if (e.type === 'sub') s++; else if (e.type === 'yellow' || e.type === 'red') c++; }
  return clamp(Math.round((55 + 32 * g + 17 * s + 14 * c + 40 * M.rng()) / 60) * 60, 60, 420);
}
function canEnd(M) {
  if (M.state === 'goal') return false;
  var lim = M.half === 1 ? M.lim1 : M.lim2;
  if (M.state === 'dead' || M.state === 'kickoff') { var tp = M.rs ? M.rs.type : ''; return (tp !== 'penalty' && tp !== 'corner') || M.t > lim + 40; }
  if (M.ball.shot) return false;
  var C = M.ball.owner; if (C && uOf(M.teams[C.team], C.x) > 78 && M.t < lim + 40) return false;
  return true;
}
function endHalf(M) {
  var B = M.ball;
  B.owner = null; B.vx = B.vy = B.vz = 0; B.shot = null; B.pass = null; M.rs = null;
  if (M.half === 1) {
    M.state = 'ht'; var o = ev(M, 'ht', { score: [M.teams[0].score, M.teams[1].score], text: 'Half time: ' + M.teams[0].name + ' ' + M.teams[0].score + ' - ' + M.teams[1].score + ' ' + M.teams[1].name });
    M.teams.forEach(function (T) { if (T.ai) aiThink(M, T, true); });
  } else {
    M.state = 'ft'; ev(M, 'ft', { score: [M.teams[0].score, M.teams[1].score], text: 'Full time: ' + M.teams[0].name + ' ' + M.teams[0].score + ' - ' + M.teams[1].score + ' ' + M.teams[1].name });
    M.teams.forEach(function (T) { T.squad.forEach(function (p) { if (p.s.tout < 0 && p.s.tin >= 0 && !p.off) p.s.tout = M.t; }); });
  }
}
function resume(M) {
  if (M.state !== 'ht') return;
  M.half = 2; M.t = 2700; M.lim1 = M.lim1 || 2700; M.lim2 = 0; M.evStart = M.ev.length;
  M.teams.forEach(function (T) { T.dir = -T.dir; T.sgn = -T.sgn; T.players.forEach(function (p) { p.x = PL - p.x; p.y = PW - p.y; p.px = p.x; p.py = p.y; p.vx = p.vy = 0; }); T.counterT = T.cpT = T.regT = 0; });
  startRestart(M, 'kickoff', 1 - M.firstKick, CX, CY);
  M.teams.forEach(function (T) { T.players.forEach(function (p) { kickoffTarget(M, T, p); p.x = p.tx; p.y = p.ty; p.px = p.x; p.py = p.y; }); });
  ev(M, 'ko', { text: 'Second half under way.' });
}
function clockCheck(M) {
  if (M.half === 1) {
    if (!M.lim1 && M.t >= 2700) { M.add1 = stoppage(M); M.lim1 = 2700 + M.add1; ev(M, 'info', { text: M.add1 / 60 + ' minute' + (M.add1 > 60 ? 's' : '') + ' of added time.' }); }
    if (M.lim1 && M.t >= M.lim1 && canEnd(M)) endHalf(M);
  } else {
    if (!M.lim2 && M.t >= 5400) { M.add2 = stoppage(M); M.lim2 = 5400 + M.add2; ev(M, 'info', { text: M.add2 / 60 + ' minute' + (M.add2 > 60 ? 's' : '') + ' of added time.' }); }
    if (M.lim2 && M.t >= M.lim2 && canEnd(M)) endHalf(M);
  }
}
var CHASE = { '4-4-2': '4-3-3', '4-2-3-1': '3-4-3', '4-1-4-1': '4-3-3', '5-3-2': '3-5-2', '5-4-1': '4-4-2', '4-5-1': '4-3-3', '4-3-3': '3-4-3', '3-5-2': '3-4-3', '4-4-1-1': '4-3-3' };
var PROTECT = { '4-3-3': '4-5-1', '4-4-2': '5-3-2', '4-2-3-1': '5-4-1', '3-4-3': '5-4-1', '3-5-2': '5-3-2', '4-1-4-1': '5-4-1', '4-4-1-1': '5-4-1' };
function aiSub(M, T) {
  var lead = T.score - M.teams[1 - T.id].score, min = M.t / 60, best = -1, bk = -1, k, P, s;
  for (k = 1; k < 11; k++) {
    P = T.slots[k]; if (!P || P.red) continue;
    s = (1 - P.stam) * 1.6 + P.yc * 0.25 + (lead < 0 && /^(CB|LB|RB|CDM)$/.test(T.sp[k]) && min > 70 ? 0.3 : 0) + (lead > 0 && /^(ST|LW|RW|CAM)$/.test(T.sp[k]) && min > 75 ? 0.25 : 0);
    if (s > best) { best = s; bk = k; }
  }
  if (bk < 0 || best < 0.55) return false;
  var bi = -1, bsx = -1;
  T.bench.forEach(function (b, j) { if (b.pos === 'GK') return; var f = D.fitOf(T.sp[bk], b.pos), sc = b.ovr * f + (lead < 0 && /^(ST|LW|RW|CAM|LM|RM)$/.test(b.pos) ? 6 : 0) + (lead > 0 && /^(CB|CDM|LB|RB)$/.test(b.pos) ? 6 : 0); if (sc > bsx) { bsx = sc; bi = j; } });
  return bi >= 0 ? sub(M, T.id, bk, bi) : false;
}
function aiThink(M, T, force) {
  var O = M.teams[1 - T.id], min = M.t / 60, lead = T.score - O.score, ment = ['vdef', 'def', 'cau', 'bal', 'pos', 'att', 'all'], mi = ment.indexOf(T.inst.mentality), want = mi;
  if (!force && M.t - T.lastAI < 150) return;
  T.lastAI = M.t;
  if (T.baseMi == null) T.baseMi = mi;
  if (min >= 55 && lead < 0) {
    want = clamp(T.baseMi + 1 + (min >= 75 ? 1 : 0) + (lead <= -2 ? 1 : 0), 0, 6);
    if (T.inst.tempo === 'norm' || T.inst.tempo === 'slow') setInstr(M, T.id, 'tempo', 'fast');
    if (min >= 75 && T.inst.passing !== 'vdirect') setInstr(M, T.id, 'passing', 'direct');
    if (min >= 70 && !T.aiForm && CHASE[T.form]) { T.aiForm = 1; setFormation(M, T.id, CHASE[T.form]); }
  } else if (min >= 62 && lead > 0) {
    want = clamp(T.baseMi - (lead >= 2 ? 2 : 1) - (min >= 82 ? 1 : 0), 0, 6);
    if (min >= 70) setInstr(M, T.id, 'timewaste', min >= 82 ? 'lots' : 'some');
    if (min >= 78 && !T.aiForm && PROTECT[T.form]) { T.aiForm = 1; setFormation(M, T.id, PROTECT[T.form]); }
  } else if (lead === 0 && min >= 75 && T.baseMi < 4) want = T.baseMi + 1;
  if (want !== mi) setInstr(M, T.id, 'mentality', ment[want]);
  if (!force && min >= 55 && M.state === 'dead' && canSub(M, T.id)) { var win = Math.floor((min - 55) / 9) + 1; if (T.subsUsed < Math.min(T.maxSubs, win)) aiSub(M, T); }
  if (force && min < 50 && canSub(M, T.id) && M.state === 'ht') { var w2 = 0; T.players.forEach(function (p) { if (p.yc && /^(CB|LB|RB|CDM)$/.test(T.sp[p.slot])) w2 = 1; }); }
}

/* ------------------------------------------------ main loop */
function updateAux(M) {
  var B = M.ball, tid, T, i, P, c, pt;
  if (M.state === 'play') {
    pt = B.owner ? B.owner.team : M.poss;
    if (pt >= 0) M.teams[pt].s.poss += DT;
    for (tid = 0; tid < 2; tid++) { T = M.teams[tid]; T.s.thirds[Math.min(2, Math.max(0, Math.floor(uOf(T, B.x) / 35)))] += DT; }
  }
  if (M.k % 5 === 0) for (tid = 0; tid < 2; tid++) {
    T = M.teams[tid];
    for (i = 0; i < T.players.length; i++) { P = T.players[i]; c = clamp(Math.floor((T.dir > 0 ? P.x : PL - P.x) / (PL / GX)), 0, GX - 1) + clamp(Math.floor((T.dir > 0 ? P.y : PW - P.y) / (PW / GY)), 0, GY - 1) * GX; P.heat[c]++; T.s.heat[c]++; }
  }
}
function stepPlay(M) {
  var B = M.ball, C;
  if (M.k % 2 === 0) planAll(M);
  C = B.owner;
  if (C) {
    if (C.hold > 0) { C.hold -= DT; C.dr = null; }
    else {
      var pq0 = pressureOn(M, C); C.jock = pq0.d < 3 ? 0.55 + 0.45 * pq0.d / 3 : 1;
      if (C.dr && pq0.d < 3.2 && C.think > 0.2) C.think = 0.2;
      C.think -= DT; if (C.think <= 0) decide(M, C);
    }
    if (B.owner === C && C.dribChk && M.t >= C.dribChk) { C.s.dribOk++; M.teams[C.team].s.dribOk++; C.dribChk = 0; }
  }
  movePlayers(M);
  tackles(M);
  ballStep(M);
}
function step(M) {
  if (M.state === 'ht' || M.state === 'ft') return;
  var tid, i, T, P, B = M.ball;
  M.t += DT; M.k++;
  for (tid = 0; tid < 2; tid++) {
    T = M.teams[tid];
    for (i = 0; i < T.squad.length; i++) { P = T.squad[i]; P.px = P.x; P.py = P.y; P.kickT += DT; P.tkT += DT; P.dvT += DT; P.fallT += DT; P.celT += DT; if (P.cd > 0) P.cd -= DT; if (P.tcd > 0) P.tcd -= DT; }
    T.trapT = Math.max(0, T.trapT - DT); T.cpT = Math.max(0, T.cpT - DT); T.regT = Math.max(0, T.regT - DT); T.counterT = Math.max(0, T.counterT - DT);
  }
  B.px = B.x; B.py = B.y; B.pz = B.z;
  if (M.state === 'play') stepPlay(M);
  else if (M.state === 'dead' || M.state === 'kickoff') stepDead(M);
  else if (M.state === 'goal') stepGoal(M);
  updateAux(M);
  if (M.k % 100 === 0) for (tid = 0; tid < 2; tid++) if (M.teams[tid].ai && (M.state === 'play' || M.state === 'dead')) aiThink(M, M.teams[tid], false);
  clockCheck(M);
}
function run(M, secs) { var n = Math.round(secs / DT); while (n-- > 0 && M.state !== 'ft' && M.state !== 'ht') step(M); }
function runToEnd(M) { var guard = 0; while (M.state !== 'ft' && guard++ < 120000) { if (M.state === 'ht') resume(M); step(M); } }

/* ------------------------------------------------ ratings and summary */
function rating(M, T, P) {
  var s = P.s, O = M.teams[1 - T.id], r = 6.0, win = T.score - O.score, g = T.sp[P.slot >= 0 ? P.slot : 0] || P.pos;
  r += s.goals * 0.9 + s.assists * 0.55 + s.sot * 0.07 + s.kp * 0.12 + s.tkWon * 0.08 + Math.min(s.inter, 40) * 0.03 + s.clear * 0.04 + s.saves * 0.3;
  r -= (s.tackles - s.tkWon) * 0.07 + s.fouls * 0.1 + s.yc * 0.3 + s.rc * 1.4 + (s.passes - s.passOk) * 0.02 - s.passOk * 0.006;
  r += win > 0 ? 0.3 : win < 0 ? -0.2 : 0;
  if (/^(GK|CB|LB|RB|CDM)$/.test(P.pos)) { r -= O.score * (P.pos === 'GK' ? 0.28 : 0.15); if (O.score === 0) r += 0.4; }
  if ((s.og || 0) > 0) r -= 1;
  return clamp(r, 3, 10);
}
function summary(M) {
  var out = { score: [M.teams[0].score, M.teams[1].score], teams: [], motm: null }, best = null, bs = -1;
  M.teams.forEach(function (T) {
    var tot = T.s.poss + M.teams[1 - T.id].s.poss, ps = [];
    T.squad.forEach(function (P) {
      if (P.s.tin < 0) return;
      var r = rating(M, T, P), tout = P.s.tout >= 0 ? P.s.tout : M.t, mins = Math.max(0, (tout - Math.max(0, P.s.tin)) / 60);
      ps.push({ id: P.id, name: P.name, pos: P.pos, num: P.num, rating: r, mins: Math.round(mins), s: P.s, stam: P.stam, yc: P.yc, red: P.red, off: P.off });
      if (r > bs && mins > 20) { bs = r; best = { team: T.id, name: P.name, rating: r, id: P.id, goals: P.s.goals, assists: P.s.assists }; }
    });
    out.teams.push({ name: T.name, color: T.color, stats: T.s, poss: tot ? T.s.poss / tot : 0.5, players: ps, form: T.form });
  });
  out.motm = best; return out;
}
function newMatch(o) {
  o = o || {};
  var seed = (o.seed != null ? o.seed : Math.floor(Math.random() * 2147483647)) | 0;
  var M = { seed: seed, rng: D.mulberry(seed), t: 0, k: 0, half: 1, state: 'kickoff', pid: 0, ev: [], evStart: 0, teams: [], ball: null, poss: 0, lim1: 0, lim2: 0, add1: 0, add2: 0, rs: null, gt: 0, neutral: !!o.neutral, traj: [], byId: {}, firstKick: 0, kickTeam: 0, celeb: null };
  M.strict = 0.75 + 0.55 * M.rng();
  M.ball = { x: CX, y: CY, z: 0, vx: 0, vy: 0, vz: 0, px: CX, py: CY, pz: 0, owner: null, last: null, lastTeam: -1, kind: 'dead', pass: null, shot: null, aerial: false };
  M.teams.push(mkTeam(M, 0, o.home), mkTeam(M, 1, o.away));
  M.teams.forEach(function (T) { T.squad.forEach(function (P) { M.byId[P.id] = P; }); });
  M.firstKick = o.kickoffTeam != null ? o.kickoffTeam : 0;
  startRestart(M, 'kickoff', M.firstKick, CX, CY);
  M.teams.forEach(function (T) { T.players.forEach(function (p) { kickoffTarget(M, T, p); p.x = p.tx; p.y = p.ty; p.px = p.x; p.py = p.y; p.fx = T.dir; p.fy = 0; }); T.slots.forEach(function (p) { if (p) p.s.tin = 0; }); });
  planAll(M);
  return M;
}
root.TS = { DT: DT, newMatch: newMatch, step: step, run: run, runToEnd: runToEnd, resume: resume, setInstr: setInstr, setPI: setPI, setRole: setRole, setFormation: setFormation, setPreset: setPreset, swapLineup: swapLineup, swapPre: swapPre, resetKickoff: resetKickoff, sub: sub, canSub: canSub, aiSetup: aiSetup, minStr: minStr, summary: summary, rating: rating, xgModel: xgModel, defaultPI: defaultPI, goalX: goalX, uOf: uOf, version: 1 };
})(typeof window !== 'undefined' ? window : globalThis);
