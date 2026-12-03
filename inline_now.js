

/* ======================================================================
   ARCADE CUP  -  data layer
   Constants, small helpers, and teams built from window.NOMDB.
   Pure JS: no DOM access in here, so it also runs under Node for tests.
   ====================================================================== */

// ---- pitch geometry (world units) -------------------------------------
var PW = 900, PH = 520;                         // pitch size
var GOALH = 156, GY0 = (PH - GOALH) / 2, GY1 = GY0 + GOALH;   // goal mouth y-range
var GOALD = 38, POST_R = 5, BAR_Z = 34;         // goal depth, post radius, crossbar height
var PR = 13, BR = 7;                            // player and ball radius
var BOXD = 128, BOXY0 = 108, BOXY1 = PH - 108;  // penalty area
var SIXD = 44, SIXY0 = GY0 - 22, SIXY1 = GY1 + 22;            // goal area
var PSPOT = 92;                                 // penalty spot distance from the goal line

// ---- rules geometry -----------------------------------------------------
var FK_DIST = 110;                              // opponents stay this far from a free kick (5 m at this scale)
var FK_RANGE = 430;                             // a free kick this close to goal is a shooting chance
var GK_HOLD = 5.0;                              // a keeper may hold the ball this long (real seconds)
function atk(T, x) { return T.dir > 0 ? x : PW - x; }                 // how far x is towards the opponent's goal line (0..PW)
function ownGoalX(T) { return T.dir > 0 ? 0 : PW; }
function inBox(ti, x, y) { return y > BOXY0 && y < BOXY1 && (ti === 0 ? x < BOXD : x > PW - BOXD); }   // penalty area defended by team ti
function boxEdge(ti, x, y) {                    // signed distance to the edge of that team's penalty area (+ inside)
  var dx = ti === 0 ? BOXD - x : x - (PW - BOXD);
  return Math.min(dx, y - BOXY0, BOXY1 - y);
}

// ---- helpers ------------------------------------------------------------
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function hyp(x, y) { return Math.sqrt(x * x + y * y); }
function angDiff(a, b) {
  var d = a - b;
  while (d > Math.PI) d -= 6.283185307179586;
  while (d < -Math.PI) d += 6.283185307179586;
  return d;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function gauss(rng) {                           // approx N(0,1)
  return (rng() + rng() + rng() + rng() - 2) * 1.7320508;
}
function distSeg(px, py, ax, ay, bx, by) {      // distance from a point to a segment
  var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return hyp(px - ax, py - ay);
  var t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return hyp(px - (ax + dx * t), py - (ay + dy * t));
}

// ---- difficulty (applies to the computer-controlled opponent) ------------
// Every side plays by the same rules and has the same pace and tackling strength: a harder CPU only
// decides faster, aims truer, passes cleaner and presses more often. 'Even' is what a human-run side uses.
var DIFFS = [
  { name: 'Rookie',      spd: 1, react: 0.60, tkl: 1, aim: 1.9,  gk: 0.80, pass: 1.7,  think: 0.24, press: 0.65 },
  { name: 'Pro',         spd: 1, react: 0.38, tkl: 1, aim: 1.1,  gk: 0.95, pass: 1.1,  think: 0.16, press: 0.95 },
  { name: 'World Class', spd: 1, react: 0.22, tkl: 1, aim: 0.62, gk: 1.08, pass: 0.72, think: 0.09, press: 1.25 },
  { name: 'Legend',      spd: 1, react: 0.12, tkl: 1, aim: 0.38, gk: 1.2,  pass: 0.5,  think: 0.06, press: 1.5 },
  { name: 'Even',        spd: 1, react: 0.38, tkl: 1, aim: 1,    gk: 1,    pass: 1,    think: 0.16, press: 0.95 },
  { name: 'Custom',      spd: 1, react: 0.38, tkl: 1, aim: 1.1,  gk: 0.95, pass: 1.1,  think: 0.16, press: 0.95 }
];
var CUSTOM_DIFF = 5;                            // the row the sliders write into
var LVL_HUMAN = 4;                              // index of the neutral row above

// ---- formations (5-a-side: keeper + four) -------------------------------
// u runs from your own goal (0) to the opponent's goal (1), v from top to bottom.
var FORMS = [
  { name: 'Balanced',  code: '2-1-1', slots: [{ u: .20, v: .30 }, { u: .20, v: .70 }, { u: .42, v: .50 }, { u: .64, v: .50 }] },
  { name: 'Attacking', code: '1-1-2', slots: [{ u: .20, v: .50 }, { u: .44, v: .50 }, { u: .66, v: .27 }, { u: .66, v: .73 }] },
  { name: 'Defensive', code: '3-1',   slots: [{ u: .19, v: .17 }, { u: .19, v: .50 }, { u: .19, v: .83 }, { u: .52, v: .50 }] }
];

// ---- squads from the database ------------------------------------------
var POS_CLASS = { GK: 'GK', CB: 'DF', RB: 'DF', LB: 'DF', CDM: 'MF', CM: 'MF', LM: 'MF', RM: 'MF', CAM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW', CF: 'FW' };
var ROLE_ORDER = { CB: 0, RB: 0, LB: 0, CDM: 1, CM: 2, LM: 2, RM: 2, CAM: 3, LW: 4, RW: 4, CF: 5, ST: 5 };
var FAKE_NAME = { GK: 'Keeper', DF: 'Defender', MF: 'Midfielder', FW: 'Striker' };
var FAKE_POS = { GK: 'GK', DF: 'CB', MF: 'CM', FW: 'ST' };
var NUMS = { GK: [1], DF: [4, 5, 3, 2], MF: [8, 6, 10, 7], FW: [9, 11, 7, 10] };
var NAME_PARTICLES = { van: 1, de: 1, da: 1, di: 1, dos: 1, der: 1, den: 1, el: 1, al: 1, bin: 1, le: 1, la: 1, von: 1, ter: 1, ten: 1, del: 1, do: 1, du: 1, mac: 1 };
var UK_FLAGS = { England: ['🏴󠁧󠁢󠁥󠁮󠁧󠁿', '🇬🇧'] };      // the database uses the Union flag for some English players

function shortName(full) {
  var parts = String(full || '').split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  var last = parts[parts.length - 1];
  if (parts.length >= 3 && NAME_PARTICLES[parts[parts.length - 2].toLowerCase()]) return parts[parts.length - 2] + ' ' + last;
  return last;
}
function stripAccents(s) {
  try { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); } catch (e) { return String(s).toLowerCase(); }
}

// Fill in the six stats for an invented player, relative to a base rating.
function fakeStats(cls, base, rng) {
  var o = clamp(Math.round(base + (rng() * 6 - 3)), 42, 92);
  var t;
  if (cls === 'GK') t = { pac: -20, sho: -55, pas: -12, dri: -22, def: 0, phy: -2 };
  else if (cls === 'DF') t = { pac: -6, sho: -24, pas: -8, dri: -10, def: 2, phy: 2 };
  else if (cls === 'MF') t = { pac: -4, sho: -8, pas: 2, dri: 0, def: -10, phy: -4 };
  else t = { pac: 2, sho: 2, pas: -8, dri: 1, def: -30, phy: -3 };
  var out = { ovr: o };
  for (var k in t) out[k] = clamp(Math.round(o + t[k] + (rng() * 4 - 2)), 20, 97);
  return out;
}
function mkFake(cls, base, rng, slotNo, nm) {
  var st = fakeStats(cls, base, rng);
  var num = (NUMS[cls] || [slotNo])[slotNo % (NUMS[cls] || [1]).length];
  return {
    name: nm || (FAKE_NAME[cls] + ' ' + num), pos: FAKE_POS[cls], cls: cls, num: num, real: false, est: true,
    age: 0, ovr: st.ovr, pac: st.pac, sho: st.sho, pas: st.pas, dri: st.dri, def: st.def, phy: st.phy
  };
}
function mkReal(p) {
  var cls = POS_CLASS[p.pos] || 'MF';
  return {
    name: p.name, pos: p.pos, cls: cls, num: 0, real: true, est: !!p.est, age: p.age || 0, nat: p.nat || '',
    ovr: p.ovr, pac: p.pac, sho: p.sho, pas: p.pas, dri: p.dri, def: p.def, phy: p.phy
  };
}

// pool: database players (already filtered to the team). stars: priority names (nations).
function buildSquad(pool, baseRating, seed, stars) {
  var rng = mulberry32(hashStr(seed));
  var starKeys = (stars || []).map(stripAccents);
  function isStar(p) {
    var n = stripAccents(p.name);
    for (var i = 0; i < starKeys.length; i++) {
      var sk = starKeys[i].replace(/^[a-z]\./, '');          // 'B.Fernandes' -> 'fernandes'
      if (sk.length >= 4 && n.indexOf(sk) >= 0) return true;
    }
    return false;
  }
  function prio(p) { return (p.ovr || 0) + (isStar(p) ? 100 : 0); }
  var gks = pool.filter(function (p) { return p.pos === 'GK'; }).sort(function (a, b) { return prio(b) - prio(a); });
  var out = pool.filter(function (p) { return p.pos !== 'GK'; }).sort(function (a, b) { return prio(b) - prio(a); });
  var picks = [];
  function takeBest(cls) {
    for (var i = 0; i < out.length; i++) {
      if (POS_CLASS[out[i].pos] === cls && picks.indexOf(out[i]) < 0) { picks.push(out[i]); return true; }
    }
    return false;
  }
  // best defender, best midfielder, best forward, then the best of whoever is left
  var need = [];
  ['DF', 'MF', 'FW'].forEach(function (c) { if (!takeBest(c)) need.push(c); });
  for (var i = 0; i < out.length && picks.length + need.length < 4; i++) {
    if (picks.indexOf(out[i]) < 0) picks.push(out[i]);
  }
  var starNames = (stars || []).slice();
  var squad = [];
  squad.push(gks.length ? mkReal(gks[0]) : mkFake('GK', baseRating - 6, rng, 0));
  var used = {};
  picks.forEach(function (p) { squad.push(mkReal(p)); });
  // anything still missing: invent a player of that class (named after a nation star when we have one)
  var fillClasses = need.slice(), missing = 5 - squad.length;
  while (fillClasses.length < missing) fillClasses.push(['MF', 'FW', 'DF'][fillClasses.length % 3]);
  fillClasses.forEach(function (c) {
    if (squad.length >= 5) return;
    var nm = null;
    while (starNames.length && !nm) {
      var cand = starNames.shift();
      var already = squad.some(function (s) { return stripAccents(s.name).indexOf(stripAccents(cand).replace(/^[a-z]\./, '')) >= 0; });
      if (!already) nm = cand;
    }
    squad.push(mkFake(c, baseRating + (nm ? 2 : -3), rng, squad.length, nm));
  });
  // order the outfield by role (defenders first) and number the real players
  var gk = squad[0], rest = squad.slice(1);
  rest.sort(function (a, b) {
    var ra = ROLE_ORDER[a.pos] != null ? ROLE_ORDER[a.pos] : 2, rb = ROLE_ORDER[b.pos] != null ? ROLE_ORDER[b.pos] : 2;
    return ra - rb || b.ovr - a.ovr;
  });
  var cnt = { DF: 0, MF: 0, FW: 0 };
  rest.forEach(function (p) {
    p.cls = POS_CLASS[p.pos] || p.cls || 'MF';
    if (!p.num) { var arr = NUMS[p.cls] || [7]; p.num = arr[cnt[p.cls] % arr.length]; }
    cnt[p.cls] = (cnt[p.cls] || 0) + 1;
  });
  if (!gk.num) gk.num = 1;
  return [gk].concat(rest);
}

function squadRating(squad) {
  var s = 0; squad.forEach(function (p) { s += p.ovr; });
  return Math.round(s / squad.length);
}
function realCount(squad) { var n = 0; squad.forEach(function (p) { if (p.real) n++; }); return n; }

function clubToTeam(c, lg) {
  var squad = buildSquad(c.players || [], c.rating, 'club:' + c.name);
  return {
    id: 'c:' + c.name, kind: 'club', name: c.name, emoji: c.emoji || '⚽', color: c.color || '#3b82f6',
    league: lg.name, country: lg.country, flag: lg.flag, city: c.city, stadium: c.stadium,
    squad: squad, rating: squadRating(squad), real: realCount(squad), dbRating: c.rating, raw: c.players || []
  };
}
function nationToTeam(n, allPlayers) {
  var flags = UK_FLAGS[n.name] || [n.flag];
  var pool = allPlayers.filter(function (p) { return flags.indexOf(p.nat) >= 0; });
  var squad = buildSquad(pool, n.rating - 4, 'nation:' + n.name, n.stars);
  return {
    id: 'n:' + n.name, kind: 'nation', name: n.name, emoji: n.flag, color: n.color || '#3b82f6',
    league: n.conf, country: n.name, flag: n.flag, city: '', stadium: '',
    squad: squad, rating: squadRating(squad), real: realCount(squad), dbRating: n.rating, raw: pool
  };
}

function buildTeams(db) {
  var list = [], seen = {}, all = [];
  db.leagues.forEach(function (lg) {
    lg.clubs.forEach(function (c) { (c.players || []).forEach(function (p) { all.push(p); }); });
  });
  db.leagues.forEach(function (lg) {
    lg.clubs.forEach(function (c) {
      if (seen['c:' + c.name]) return;
      seen['c:' + c.name] = 1;
      list.push(clubToTeam(c, lg));
    });
  });
  db.nations.forEach(function (n) {
    if (seen['n:' + n.name]) return;
    seen['n:' + n.name] = 1;
    list.push(nationToTeam(n, all));
  });
  return list;
}

// ---- kit colours --------------------------------------------------------
function hex2rgb(h) {
  h = String(h || '#888888').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  var n = parseInt(h, 16);
  if (isNaN(n)) n = 0x888888;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgb2hex(r, g, b) {
  function c(v) { v = clamp(Math.round(v), 0, 255); return (v < 16 ? '0' : '') + v.toString(16); }
  return '#' + c(r) + c(g) + c(b);
}
function lumOf(hex) { var c = hex2rgb(hex); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
function colorDist(a, b) {
  var x = hex2rgb(a), y = hex2rgb(b);
  return hyp(hyp(x[0] - y[0], x[1] - y[1]), x[2] - y[2]);
}
function shade(hex, f) {                       // f<0 darker, f>0 lighter
  var c = hex2rgb(hex);
  if (f >= 0) return rgb2hex(c[0] + (255 - c[0]) * f, c[1] + (255 - c[1]) * f, c[2] + (255 - c[2]) * f);
  return rgb2hex(c[0] * (1 + f), c[1] * (1 + f), c[2] * (1 + f));
}
// Choose shirt colours so the two teams (and keepers) can always be told apart.
function pickKits(colA, colB) {
  var a = colA, b = colB;
  if (colorDist(a, b) < 110) {
    b = lumOf(a) > 0.55 ? '#16233f' : '#f4f4f4';
    if (colorDist(a, b) < 110) b = '#ffd23f';
  }
  var gkPool = ['#2fd16e', '#ffb020', '#c24cf0', '#19c3e6', '#ff5ea8'];
  function gk(avoid) {
    for (var i = 0; i < gkPool.length; i++) {
      var ok = true;
      for (var j = 0; j < avoid.length; j++) if (colorDist(gkPool[i], avoid[j]) < 120) ok = false;
      if (ok) return gkPool[i];
    }
    return '#ffffff';
  }
  var gA = gk([a, b]), gB = gk([a, b, gA]);
  return { a: a, b: b, gkA: gA, gkB: gB };
}

/* ======================================================================
   ARCADE CUP  -  match engine
   Fixed-step simulation. No DOM here. The UI drains G.events each frame.
   ====================================================================== */
var GRAV = 950, ROLL_K = 0.85, AIR_K = 0.12;
var GOAL_T = 2.6;                                   // celebration time after a goal (seconds)
var HALF_CLOCK = 2700, FULL_CLOCK = 5400, ET_CLOCK = 6300;   // game seconds (45', 90', 105')
var POSTS = [{ x: 0, y: GY0 }, { x: 0, y: GY1 }, { x: PW, y: GY0 }, { x: PW, y: GY1 }];

function newInput() {
  return { mx: 0, my: 0, sprint: false, shootHeld: false, shootPress: false, shootRel: false,
           passPress: false, lobPress: false, switchPress: false };
}
function emit(G, type, d) { d = d || {}; d.type = type; d.clock = G.clock; G.events.push(d); }

// ---- creation -----------------------------------------------------------
function mkPlayer(T, def, idx) {
  var isGK = idx === 0;
  var pac = clamp(def.pac, 30, 99);
  var p = {
    team: T, idx: idx, def: def, name: def.name, sname: shortName(def.name), num: def.num, pos: def.pos, isGK: isGK,
    x: 0, y: 0, vx: 0, vy: 0, face: T.dir > 0 ? 0 : Math.PI, run: idx * 1.7,
    spd: isGK ? 150 + (pac - 40) * 0.6 : 150 + (pac - 40) * 1.1,
    shotPow: 540 + clamp(def.sho, 20, 99) * 3.4,
    pas: def.pas, dri: def.dri, tkl: def.def, str: def.phy, sho: def.sho,
    ctrl: 330 + def.dri * 2.2, gkR: isGK ? gkRatingOf(def) : 0,
    st: 1, exhausted: false, sprinting: false,
    stunT: 0, tkCd: 0, tackleT: 0, tkAng: 0, tkHit: false, noPickT: 0, bumpCd: 0, kickAnim: 0, diveT: 0, diveCd: 0, diveDir: 0,
    hold: false, charge: 0, human: false, in: newInput(), cards: 0, off: false,
    slot: null, thinkT: (idx * 0.037) % 0.2, holdT: 0, holdWait: 1, react: 0.3, runT: 0, tx: 0, ty: 0, markId: -1,
    seenKick: -1, reactT: 0, celeb: 0, ovrShow: def.ovr,
    stats: { goals: 0, assists: 0, shots: 0, tackles: 0, saves: 0, passes: 0, onTarget: 0, fouls: 0, offsides: 0 }
  };
  p.in.act = null;
  return p;
}

function mkTeam(G, idx, tdef, formIdx, humanIn) {
  var T = {
    idx: idx, def: tdef, dir: idx === 0 ? 1 : -1, color: tdef.color, gkColor: '#2fd16e', players: [], score: 0,
    form: FORMS[formIdx || 0], human: !!humanIn, in: humanIn || null, activeIdx: -1, switchLock: 0, lvl: 1,
    chaser: null, chaseT: 0, presser: null,
    stats: { shots: 0, onTarget: 0, passes: 0, passOK: 0, tackles: 0, saves: 0, corners: 0, poss: 0, fouls: 0, yellows: 0, reds: 0, offsides: 0 }
  };
  tdef.squad.forEach(function (d, i) { T.players.push(mkPlayer(T, d, i)); });
  T.bench = (tdef.bench || []).map(function (d) { return { def: d, st: 1, cards: 0 }; });
  T.subsMade = 0; T.lastSub = -99;
  var slots = T.form.slots.slice().sort(function (a, b) { return a.u - b.u || a.v - b.v; });
  T.players.slice(1).forEach(function (p, i) { p.slot = slots[i]; });
  T.players[0].slot = { u: 0.04, v: 0.5 };
  return T;
}

// ---- substitutions: the bench, swapping a player in place, and the computer's own changes ------------------------------
function gkRatingOf(def) {
  var b = (def.ovr + def.def) / 2;
  if (def.pos !== 'GK' && def.cls !== 'GK') b -= 14;                 // an outfield player in goal is a poor keeper
  return clamp(b, 35, 97);
}
// give an existing player (a slot on the pitch) the attributes of another squad member; position, speed and state stay
function applyDef(p, def) {
  var pac = clamp(def.pac, 30, 99);
  p.def = def; p.name = def.name; p.sname = shortName(def.name); p.num = def.num; p.pos = def.pos;
  p.spd = p.isGK ? 150 + (pac - 40) * 0.6 : 150 + (pac - 40) * 1.1;
  p.shotPow = 540 + clamp(def.sho, 20, 99) * 3.4;
  p.pas = def.pas; p.dri = def.dri; p.tkl = def.def; p.str = def.phy; p.sho = def.sho;
  p.ctrl = 330 + def.dri * 2.2; p.gkR = p.isGK ? gkRatingOf(def) : 0; p.ovrShow = def.ovr;
}
function doSub(G, T, p, bi) {
  var be = T.bench && T.bench[bi];
  if (!be || !p || p.off || p.team !== T) return false;
  var out = { def: p.def, st: p.st, cards: p.cards || 0 };
  if (!G.retired) G.retired = [];
  G.retired.push({ name: p.name, team: T.idx, stats: p.stats });
  var offName = p.sname;
  applyDef(p, be.def);
  p.stats = { goals: 0, assists: 0, shots: 0, tackles: 0, saves: 0, passes: 0, onTarget: 0, fouls: 0, offsides: 0 };
  p.st = be.st; p.exhausted = p.st < 0.12; p.cards = be.cards || 0;
  p.stunT = 0; p.tackleT = 0; p.tkCd = 0; p.charge = 0; p.in.act = null; p.runT = 0; p.reactT = 0; p.thinkT = 0.05 + G.rng() * 0.15;
  T.bench[bi] = out;
  T.subsMade = (T.subsMade || 0) + 1; T.lastSub = G.realT;
  emit(G, 'sub', { team: T.idx, on: p.sname, off: offName, p: p });
  return true;
}
// the computer swaps a tired outfield player for a rested one (only at kick-offs and the break)
function cpuSub(G, T, force) {
  if (!T.bench || !T.bench.length) return false;
  if (!force && G.realT - (T.lastSub || -99) < 30) return false;
  var worst = null, i, p;
  for (i = 1; i < T.players.length; i++) {
    p = T.players[i];
    if (p.off || p.celeb > 0 || p.cards > 0 && !force) continue;
    if (!worst || p.st < worst.st) worst = p;
  }
  if (!worst || worst.st > (force ? 0.62 : 0.4)) return false;
  var bi = -1, bs = -1;
  T.bench.forEach(function (be, k) {
    if (be.def.pos === 'GK') return;
    var sc = be.st * 100 + be.def.ovr + (clsOf(be.def) === clsOf(worst.def) ? 8 : 0);
    if (be.st > worst.st + 0.3 && sc > bs) { bs = sc; bi = k; }
  });
  if (bi < 0) return false;
  return doSub(G, T, worst, bi);
}
function benchStep(G, dt) {
  var ti, T, k;
  for (ti = 0; ti < 2; ti++) {
    T = G.T[ti];
    if (!T.bench) continue;
    for (k = 0; k < T.bench.length; k++) T.bench[k].st = Math.min(1, T.bench[k].st + dt * 0.045);
  }
  G.subT = (G.subT || 0) + dt;
  if (G.subT < 1) return;
  G.subT = 0;
  if (G.phase === 'goal' || (G.phase === 'kickoff' && G.kick && !G.kick.live)) {
    for (ti = 0; ti < 2; ti++) if (!G.T[ti].human) cpuSub(G, G.T[ti], false);
  }
}

function createMatch(cfg) {
  var G = {
    cfg: cfg, diff: cfg.diff == null ? 1 : cfg.diff, lenSec: cfg.lenSec || 150,
    rng: mulberry32(cfg.seed != null ? cfg.seed : ((Math.random() * 4294967296) >>> 0)),
    T: [], all: [], ball: null, phase: 'kickoff', phaseT: 0, clock: 0, half: 1, realT: 0,
    restart: null, kick: null, kickLockT: 0, events: [], goals: [], score: [0, 0],
    holdForReplay: !!cfg.holdForReplay, over: false, result: null, lastGoal: null, kickId: 0,
    firstKick: cfg.firstKick != null ? cfg.firstKick : 0, mustWin: !!cfg.mustWin, lastTick: 0,
    rules: rulesFrom(cfg.rules), retired: [], ref: newRef(), 'var': { missed: [], edge: null }, varPending: null, pen: null, chain: { id: 1, team: -1 }
  };
  G.clockRate = FULL_CLOCK / G.lenSec;
  var hum = cfg.human || [null, null];
  G.T[0] = mkTeam(G, 0, cfg.home, cfg.formHome || 0, hum[0]);
  G.T[1] = mkTeam(G, 1, cfg.away, cfg.formAway || 0, hum[1]);
  var k = pickKits(cfg.home.color, cfg.away.color);
  G.T[0].color = k.a; G.T[1].color = k.b; G.T[0].gkColor = k.gkA; G.T[1].gkColor = k.gkB;
  G.T[0].lvl = G.T[0].human ? LVL_HUMAN : G.diff;
  G.T[1].lvl = G.T[1].human ? LVL_HUMAN : G.diff;
  G.T.forEach(function (T) { T.players.forEach(function (p) { G.all.push(p); }); });
  G.ball = {
    x: PW / 2, y: PH / 2, z: 0, vx: 0, vy: 0, vz: 0, owner: null, lastTeam: 0, lastP: null, prevP: null, prevT: -9,
    kind: '', passTarget: null, passT: 0, passLob: false, passerTeam: -1, roll: 0, shotInfo: null, kickId: 0, pass: null
  };
  startKickoff(G, G.firstKick);
  return G;
}

// ---- positions ------------------------------------------------------------
function slotWorld(T, s, shiftU, shiftV) {
  var u = clamp(s.u + (shiftU || 0), 0.05, 0.95), v = clamp(s.v + (shiftV || 0), 0.1, 0.9);
  return { x: T.dir > 0 ? u * PW : (1 - u) * PW, y: v * PH };
}
function uOf(T, x) { return T.dir > 0 ? x / PW : 1 - x / PW; }     // 0 at own goal, 1 at the opponent's

function resetPlayerState(p) {
  p.vx = p.vy = 0; p.stunT = 0; p.tackleT = 0; p.tkCd = 0; p.noPickT = 0; p.hold = false; p.charge = 0;
  p.diveT = 0; p.diveCd = 0; p.celeb = 0; p.kickAnim = 0; p.holdT = 0; p.runT = 0; p.sprinting = false;
  p.in.mx = p.in.my = 0; p.in.sprint = false; p.in.act = null; p.reactT = 0; p.seenKick = -1;
}

function startKickoff(G, teamIdx) {
  G.phase = 'kickoff'; G.phaseT = 0; G.restart = null;
  G.kick = { team: teamIdx, wait: 1.7, live: false, taker: null };
  G.chain = { id: G.chain.id + 1, team: -1 };
  var b = G.ball;
  b.pass = null;
  b.x = PW / 2; b.y = PH / 2; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = null; b.passTarget = null; b.kind = '';
  G.T.forEach(function (T) {
    T.chaser = null; T.presser = null;
    T.players.forEach(function (p, i) {
      if (p.off) return;
      resetPlayerState(p);
      if (i === 0) { p.x = T.dir > 0 ? 26 : PW - 26; p.y = PH / 2; }
      else { var u = Math.min(p.slot.u, 0.43); p.x = T.dir > 0 ? u * PW : (1 - u) * PW; p.y = p.slot.v * PH; }
      p.face = T.dir > 0 ? 0 : Math.PI;
      p.st = Math.min(1, p.st + 0.35);
    });
  });
  var K = G.T[teamIdx], taker = null;
  K.players.forEach(function (p) { if (!p.isGK && !p.off && (!taker || p.slot.u > taker.slot.u)) taker = p; });
  taker.x = PW / 2 - K.dir * (PR + BR + 1); taker.y = PH / 2; taker.hold = true;
  b.owner = taker; b.lastTeam = teamIdx; b.lastP = taker; b.prevP = null;
  b.x = PW / 2; b.y = PH / 2;
  G.kick.taker = taker;
  emit(G, 'kickoff', { team: teamIdx });
}

function startRestart(G, type, teamIdx, x, y, takerOverride, extra) {
  var T = G.T[teamIdx], b = G.ball;
  G.phase = 'restart'; G.phaseT = 0;
  G.chain = { id: G.chain.id + 1, team: -1 };
  b.pass = null;
  var R = { type: type, team: teamIdx, x: x, y: y, t: 0, taker: null, aiDelay: 0.8 + G.rng() * 0.6 };
  if (extra) for (var ek in extra) R[ek] = extra[ek];
  var taker = takerOverride || null;
  if (taker) { /* chosen by the caller */ }
  else if (type === 'goalkick') taker = T.players[0];
  else {
    var bd = 1e9;
    T.players.forEach(function (p, i) {
      if (i === 0 || p.stunT > 0 || p.off) return;
      var d = hyp(p.x - x, p.y - y);
      if (d < bd) { bd = d; taker = p; }
    });
  }
  if (!taker) T.players.forEach(function (p, i) { if (i > 0 && !taker && !p.off) taker = p; });
  R.taker = taker;
  var ix, iy;
  if (type === 'throw') { ix = 0; iy = y < PH / 2 ? 1 : -1; }
  else if (type === 'corner') { var vx = PW / 2 - x, vy = PH / 2 - y, m = hyp(vx, vy); ix = vx / m; iy = vy / m; }
  else if (type === 'freekick') { var fgx = T.dir > 0 ? PW : 0, fvx = fgx - x, fvy = PH / 2 - y, fm = hyp(fvx, fvy) || 1; ix = fvx / fm; iy = fvy / fm; }
  else { ix = T.dir; iy = 0; }
  taker.vx = taker.vy = 0; taker.hold = true; taker.charge = 0; taker.stunT = 0; taker.tackleT = 0;
  taker.x = x - ix * (PR + BR + 1); taker.y = y - iy * (PR + BR + 1); taker.face = Math.atan2(iy, ix);
  b.x = x; b.y = y; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = taker; b.lastTeam = teamIdx; b.lastP = taker; b.passTarget = null; b.kind = '';
  taker.holdT = 0; taker.holdWait = 1;
  G.restart = R;
  if (type === 'corner') T.stats.corners++;
  emit(G, 'restart', { rtype: type, team: teamIdx, x: x, y: y, why: R.why || '', direct: R.direct !== false, taker: taker });
}
function endRestart(G) {
  if (!G.restart) return;
  G.restart.taker.hold = false;
  G.restart = null;
  G.phase = 'play'; G.phaseT = 0;
}

// ---- the step -------------------------------------------------------------
function stepMatch(G, dt) {
  var ph = G.phase;
  if (ph === 'over' || ph === 'halftime' || ph === 'replaywait' || ph === 'shootout' || ph === 'paused' || ph === 'var' || ph === 'penalty') return;
  G.realT += dt; G.phaseT += dt;
  if (ph === 'kickoff') {
    var K = G.kick;
    if (!K.live) {
      K.wait -= dt;
      if (K.wait <= 0) {
        K.live = true; G.phase = 'play'; G.phaseT = 0; K.taker.hold = false; G.kickLockT = 1.1;
        emit(G, 'whistle', { kind: 'start' });
      }
    }
  }
  if (G.kickLockT > 0) G.kickLockT -= dt;
  simulate(G, dt);
  benchStep(G, dt);
  if (G.phase === 'play' || G.phase === 'restart' || (G.phase === 'kickoff' && G.kick.live)) advanceClock(G, dt);
  if (G.phase === 'restart' && G.restart) G.restart.t += dt;
  if (G.phase === 'goal' && G.phaseT >= GOAL_T) afterGoal(G);
  // edge flags are consumed by the first step that sees them
  for (var i = 0; i < 2; i++) {
    var hi = G.T[i].in;
    if (hi) { hi.shootPress = hi.shootRel = hi.passPress = hi.lobPress = hi.switchPress = false; }
  }
}

function advanceClock(G, dt) {
  G.clock += dt * G.clockRate;
  if (G.half === 1 && G.clock >= HALF_CLOCK) { G.clock = HALF_CLOCK; endHalf(G); }
  else if (G.half === 2 && G.clock >= FULL_CLOCK) { G.clock = FULL_CLOCK; endFull(G); }
  else if (G.half === 3 && G.clock >= ET_CLOCK) { G.clock = ET_CLOCK; finishMatch(G, 'et'); }
}
function endHalf(G) {
  G.phase = 'halftime'; G.phaseT = 0; G.restart = null;
  if (G.ball.owner) { G.ball.owner.hold = false; G.ball.owner = null; }
  emit(G, 'halftime');
}
function startSecondHalf(G) {
  G.half = 2; G.clock = HALF_CLOCK;
  startKickoff(G, 1 - G.firstKick);
}
function endFull(G) {
  if (G.mustWin && G.score[0] === G.score[1]) {
    G.half = 3; G.clock = FULL_CLOCK;
    if (G.ball.owner) { G.ball.owner.hold = false; G.ball.owner = null; }
    emit(G, 'extratime');
    startKickoff(G, G.rng() < 0.5 ? 0 : 1);
    return;
  }
  finishMatch(G, 'ft');
}
function finishMatch(G, how) {
  G.phase = 'over'; G.over = true;
  if (G.ball.owner) { G.ball.owner.hold = false; G.ball.owner = null; }
  var tie = G.score[0] === G.score[1];
  G.result = { score: [G.score[0], G.score[1]], how: how, needShootout: G.mustWin && tie, goals: G.goals.slice() };
  emit(G, 'fulltime', { how: how });
}
function afterGoal(G) {
  if (G.varPending) { G.phase = 'var'; G.phaseT = 0; emit(G, 'varstart', { kind: 'goal', V: G.varPending }); return; }
  afterGoalDone(G);
}
function afterGoalDone(G) {
  if (G.half === 3) { finishMatch(G, 'golden'); return; }
  if (G.holdForReplay && !(G.lastGoal && G.lastGoal.pen)) { G.phase = 'replaywait'; emit(G, 'replaywait'); return; }
  releaseReplay(G);
}
function releaseReplay(G) {
  if (G.phase === 'replaywait' || G.phase === 'goal') startKickoff(G, 1 - G.lastGoal.team);
}

function simulate(G, dt) {
  var all = G.all, i, p;
  updateActive(G);
  for (i = 0; i < all.length; i++) {
    p = all[i];
    if (p.off) continue;
    if (p.human) { p.in.mx = p.team.in.mx; p.in.my = p.team.in.my; p.in.sprint = p.team.in.sprint; }
    else if (p.isGK) gkThink(G, p, dt);
    else aiThink(G, p, dt);
  }
  if (G.phase !== 'goal') for (i = 0; i < all.length; i++) { if (!all[i].off) processActions(G, all[i], dt); }
  for (i = 0; i < all.length; i++) { if (!all[i].off) updatePlayer(G, all[i], dt); }
  playerCollisions(G);
  updateBall(G, dt);
  if (G.phase === 'play') {
    if (G.rules.fouls) handCheck(G);
    if (G.phase === 'play') ballPickups(G);
    if (G.phase === 'play') checkBounds(G);
    if (G.phase === 'play' && G.rules.vr) edgeWatch(G);
    var b = G.ball;
    if (b.owner) G.T[b.owner.team.idx].stats.poss += dt;
  } else if (G.phase === 'restart') {
    var R = G.restart;
    if (R) {
      G.T[R.team].stats.poss += dt;
      if (R.t > 9.5 && !R.forced) { R.forced = true; aiRestartKick(G, R.taker, true); }
    }
  }
}

// ---- players ---------------------------------------------------------------
function updatePlayer(G, p, dt) {
  var inp = p.in, b = G.ball;
  if (p.stunT > 0) p.stunT -= dt;
  if (p.tkCd > 0) p.tkCd -= dt;
  if (p.noPickT > 0) p.noPickT -= dt;
  if (p.bumpCd > 0) p.bumpCd -= dt;
  if (p.kickAnim > 0) p.kickAnim -= dt;
  if (p.diveT > 0) p.diveT -= dt;
  if (p.diveCd > 0) p.diveCd -= dt;
  if (p.celeb > 0) p.celeb -= dt;
  var mx = inp.mx, my = inp.my, mag = hyp(mx, my);
  if (mag > 1) { mx /= mag; my /= mag; mag = 1; }
  var frozen = p.hold || (G.phase === 'kickoff' && !G.kick.live);
  if (frozen) { mx = my = 0; mag = 0; }
  var has = b.owner === p;
  var sprinting = inp.sprint && mag > 0.3 && !p.exhausted && p.st > 0.02 && !frozen && p.tackleT <= 0;
  if (sprinting) {
    p.st -= dt * 0.24;
    if (p.st <= 0.02) { p.st = 0.02; p.exhausted = true; }
  } else {
    p.st = Math.min(1, p.st + dt * (mag > 0.3 ? 0.07 : 0.15));
    if (p.exhausted && p.st > 0.28) p.exhausted = false;
  }
  p.sprinting = sprinting;
  var maxV = p.spd * DIFFS[p.team.lvl].spd * (sprinting ? 1.26 : 1);   // the same pace for everybody (the Custom row can speed up or slow down the computer)
  if (has) maxV *= 0.93 + p.dri * 0.0006;
  if (p.diveT > 0) maxV = p.spd * 2.1;
  if (p.stunT > 0) maxV *= 0.2;
  if (p.st < 0.25 && !sprinting) maxV *= 0.9 + 0.4 * p.st;
  if (p.tackleT > 0) {
    p.tackleT -= dt;
    var f = Math.max(0, p.tackleT / 0.28);
    var sp = p.spd * (0.7 + 1.5 * f);
    p.vx = Math.cos(p.tkAng) * sp; p.vy = Math.sin(p.tkAng) * sp;
    tackleCheck(G, p);
    if (p.tackleT <= 0) p.tackleT = 0;
  } else {
    var k = 1 - Math.exp(-(mag > 0.05 ? 12 : 17) * dt);
    p.vx += (mx * maxV - p.vx) * k; p.vy += (my * maxV - p.vy) * k;
  }
  if (p.tackleT <= 0 && mag > 0.18 && !p.hold) {
    var d = angDiff(Math.atan2(my, mx), p.face), tr = (has ? 11 : 15) * dt;
    p.face += clamp(d, -tr, tr);
  }
  p.x += p.vx * dt; p.y += p.vy * dt;
  p.run += hyp(p.vx, p.vy) * dt * 0.075;
  // the field of play, plus a strip around it for throw-ins; nobody inside the nets
  if (p.x < -24) p.x = -24; else if (p.x > PW + 24) p.x = PW + 24;
  if (p.y < -24) p.y = -24; else if (p.y > PH + 24) p.y = PH + 24;
  if (p.y > GY0 - 3 && p.y < GY1 + 3) {
    if (p.x < 2) p.x = 2; else if (p.x > PW - 2) p.x = PW - 2;
  }
  // kick-off: the side that is not kicking stays out of the centre circle until the ball is played
  if (G.kickLockT > 0 && G.kick && p.team.idx !== G.kick.team) {
    var cdx = p.x - PW / 2, cdy = p.y - PH / 2, cd = hyp(cdx, cdy);
    if (cd < 76 && cd > 0.01) { p.x = PW / 2 + cdx / cd * 76; p.y = PH / 2 + cdy / cd * 76; }
  }
  // set pieces: the other side keeps its distance (free kicks) and stays out of the area (goal kicks, kicks from inside the area)
  var Rr = G.restart;
  if (Rr && G.phase === 'restart' && p.team.idx !== Rr.team) {
    if (Rr.type === 'freekick' && !p.isGK) {
      var fdx = p.x - Rr.x, fdy = p.y - Rr.y, fd = hyp(fdx, fdy);
      if (fd < FK_DIST) {
        if (fd < 0.01) { fdx = -p.team.dir; fdy = 0; fd = 1; }
        p.x = Rr.x + fdx / fd * FK_DIST; p.y = Rr.y + fdy / fd * FK_DIST;
        p.x = clamp(p.x, -20, PW + 20); p.y = clamp(p.y, -20, PH + 20);
      }
    }
    if (Rr.type === 'goalkick' || Rr.boxOut) pushOutOfBox(Rr.team, p);
  }
  // a keeper with the ball in his hands stays inside his own area
  if (p.isGK && has && !p.hold) {
    var gl = ownGoalX(p.team), gi = p.team.idx;
    p.x = gi === 0 ? clamp(p.x, 6, BOXD - 8) : clamp(p.x, PW - BOXD + 8, PW - 6);
    p.y = clamp(p.y, BOXY0 + 8, BOXY1 - 8);
  }
}
function pushOutOfBox(boxTeam, p) {                 // move a player of the other side to the nearest edge of that team's area
  if (!inBox(boxTeam, p.x, p.y)) return;
  var dx = boxTeam === 0 ? BOXD - p.x : p.x - (PW - BOXD), dt1 = p.y - BOXY0, db = BOXY1 - p.y;
  var m = Math.min(dx, dt1, db) + 3;
  if (dx + 3 === m) p.x = boxTeam === 0 ? BOXD + 3 : PW - BOXD - 3;
  else if (dt1 + 3 === m) p.y = BOXY0 - 3;
  else p.y = BOXY1 + 3;
}

function playerCollisions(G) {
  var all = G.all, b = G.ball, n = all.length;
  for (var i = 0; i < n; i++) {
    var a = all[i];
    if (a.off) continue;
    for (var j = i + 1; j < n; j++) {
      var c = all[j];
      if (c.off) continue;
      var dx = c.x - a.x, dy = c.y - a.y;
      if (dx > 2 * PR || dx < -2 * PR || dy > 2 * PR || dy < -2 * PR) continue;
      var d = hyp(dx, dy);
      if (d >= 2 * PR) continue;
      if (d < 0.001) { dx = 1; dy = 0; d = 1; }
      var nx = dx / d, ny = dy / d, ov = 2 * PR - d;
      var ma = 1 + a.str * 0.01 + (a.hold ? 3 : 0), mc = 1 + c.str * 0.01 + (c.hold ? 3 : 0);
      var wa = mc / (ma + mc), wc = ma / (ma + mc);
      a.x -= nx * ov * wa; a.y -= ny * ov * wa; c.x += nx * ov * wc; c.y += ny * ov * wc;
      var rvn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
      if (rvn < 0) {
        var imp = -rvn * 0.55;
        a.vx -= nx * imp * wa; a.vy -= ny * imp * wa; c.vx += nx * imp * wc; c.vy += ny * imp * wc;
      }
      // a hard shoulder can knock the ball loose
      if (G.phase === 'play' && a.team !== c.team) {
        var rel = hyp(a.vx - c.vx, a.vy - c.vy);
        var o = b.owner === a ? a : (b.owner === c ? c : null);
        if (o && !o.isGK && rel > 170) {
          var at = o === a ? c : a;
          if (at.bumpCd <= 0 && !at.isGK) {
            at.bumpCd = 0.7;
            var pw = 0.34 * clamp((rel - 150) / 190, 0, 1) * clamp(0.75 + (at.str - o.str) / 90, 0.3, 1.4);
            if (G.rng() < pw) looseFromOwner(G, o, at, 170);
          }
        }
      }
    }
  }
}

// the owner loses the ball; it squirts away from the challenger
function looseFromOwner(G, o, by, speed) {
  var b = G.ball;
  var ax = o.x - by.x, ay = o.y - by.y, d = hyp(ax, ay) || 1;
  b.owner = null; b.kind = ''; b.passTarget = null;
  var ang = Math.atan2(ay, ax) + (G.rng() - 0.5) * 1.2;
  b.vx = Math.cos(ang) * speed + o.vx * 0.3; b.vy = Math.sin(ang) * speed + o.vy * 0.3;
  o.noPickT = 0.45; o.stunT = Math.max(o.stunT, 0.25);
  touch(G, b, by);
}

// ---- actions ---------------------------------------------------------------
function processActions(G, p, dt) {
  var inp = p.in, b = G.ball, hi = p.human ? p.team.in : null;
  if (p.stunT > 0) { p.charge = 0; inp.act = null; return; }
  if (G.phase === 'kickoff' && !G.kick.live) { inp.act = null; return; }
  if (inp.act) { var a = inp.act; inp.act = null; execAct(G, p, a); return; }
  if (!hi) return;
  var has = b.owner === p;
  var amag = hyp(hi.mx, hi.my);
  var aim = amag > 0.2 ? Math.atan2(hi.my, hi.mx) : p.face;
  if (has) {
    if (p.isGK && !G.restart) {                                              // a keeper may only hold the ball so long
      p.holdT += dt;
      if (p.holdT >= GK_HOLD) { gkDistribute(G, p); return; }
    }
    if (p.hold && amag > 0.2) { var dd = angDiff(aim, p.face); p.face += clamp(dd, -9 * dt, 9 * dt); }
    if (hi.shootHeld) p.charge = Math.min(1, p.charge + dt / 0.85);
    else if (!hi.shootRel) p.charge = 0;
    if (hi.shootRel) {
      var pw = 0.28 + 0.72 * Math.max(p.charge, 0);
      if (p.isGK) gkKick(G, p, aim, pw); else humanShoot(G, p, aim, pw);
      p.charge = 0; return;
    }
    if (hi.passPress) { doPass(G, p, aim, false, null); return; }
    if (hi.lobPress) {
      var R0 = G.restart;
      if (R0 && R0.type === 'freekick' && R0.shoot && R0.team === p.team.idx && Math.abs(angDiff(aim, Math.atan2(PH / 2 - p.y, (p.team.dir > 0 ? PW : 0) - p.x))) < 0.7) humanShoot(G, p, aim, 0.82, true);   // chip it over the wall
      else doPass(G, p, aim, true, null);
      return;
    }
  } else {
    p.charge = 0;
    if (hi.shootPress) startTackle(G, p, amag > 0.2 ? aim : p.face);
  }
}

function execAct(G, p, a) {
  if (G.ball.owner !== p && a.type !== 'tackle') return;
  if (a.type === 'shoot') doShoot(G, p, a.ang, a.power);
  else if (a.type === 'pass') doPass(G, p, a.ang != null ? a.ang : Math.atan2(a.mate.y - p.y, a.mate.x - p.x), !!a.lob, a.mate ? { mate: a.mate } : null);
  else if (a.type === 'tackle') startTackle(G, p, a.ang);
}

// the aim assist pulls a roughly-goalward shot toward a spot inside the posts
function humanShoot(G, p, aim, power, chip) {
  var T = p.team, gx = T.dir > 0 ? PW : 0;
  var dg = hyp(gx - p.x, PH / 2 - p.y);
  var toGoal = Math.atan2(PH / 2 - p.y, gx - p.x);
  if (dg < 600 && Math.abs(angDiff(aim, toGoal)) < 0.6) {
    var c = Math.cos(aim);
    if (c * T.dir > 0.1) {
      var yAt = p.y + Math.sin(aim) * ((gx - p.x) / c);
      var yt = clamp(yAt, GY0 + 15, GY1 - 15);
      var angT = Math.atan2(yt - p.y, gx - p.x);
      aim += angDiff(angT, aim) * 0.7;
    }
  }
  doShoot(G, p, aim, power, chip);
}

function nearestOppDist(G, m, T) {
  var best = 999, opp = G.T[1 - T.idx].players;
  for (var i = 0; i < opp.length; i++) {
    if (opp[i].isGK || opp[i].off) continue;
    var d = hyp(opp[i].x - m.x, opp[i].y - m.y);
    if (d < best) best = d;
  }
  return best;
}

function touch(G, b, p) {
  if (b.lastP && b.lastP !== p && b.lastP.team === p.team) { b.prevP = b.lastP; b.prevT = G.realT; }
  else if (b.lastP && b.lastP.team !== p.team) { b.prevP = null; }
  b.lastP = p; b.lastTeam = p.team.idx;
}

function kickBall(G, p, vx, vy, vz, kind) {
  var b = G.ball;
  if (b.owner === p) b.owner = null;
  b.vx = vx; b.vy = vy; b.vz = vz || 0;
  if (vz > 0 && b.z < 1) b.z = 1;
  touch(G, b, p);
  b.kind = kind; b.kickId++; b.passerTeam = p.team.idx;
  b.pass = offsideSnapshot(G, p);
  p.noPickT = 0.3; p.kickAnim = 0.22; p.charge = 0;
  if (G.restart && G.restart.taker === p) endRestart(G);
  emit(G, 'kick', { p: p, kind: kind, speed: hyp(vx, vy), lob: vz > 0 });
}

function doShoot(G, p, ang, power, chip) {
  var T = p.team, b = G.ball, D = DIFFS[T.lvl];
  var spd = p.shotPow * (0.5 + 0.5 * Math.pow(clamp(power, 0, 1), 0.85));
  var near = nearestOppDist(G, p, T) < 40;
  var sdist = Math.abs((T.dir > 0 ? PW : 0) - b.x);
  var sigma = ((1 - p.sho / 110) * 0.2 + (power > 0.95 ? 0.03 : 0) + (near ? 0.025 : 0)) * (1 + sdist / 420);
  if (!p.human) sigma *= D.aim; else sigma *= 0.8;
  ang += gauss(G.rng) * sigma;
  var vx = Math.cos(ang) * spd, vy = Math.sin(ang) * spd, vz = 0;
  if (power > 0.97 && G.rng() < 0.35) vz = 170 + G.rng() * 150;      // skied
  else if (power < 0.5 && G.rng() < 0.3) vz = 90 + G.rng() * 80;     // looping effort
  var gx = T.dir > 0 ? PW : 0;
  var towards = vx * T.dir > 0, dist = Math.abs(gx - b.x);
  var R1 = G.restart;
  if (R1 && R1.type === 'freekick' && R1.wall && R1.wall.length && towards && (chip || !p.human)) vz = Math.max(vz, 238 + 40 * clamp(power, 0, 1));   // up and over the wall, dipping under the bar
  var info = null;
  if (towards && dist < 560 && !(G.restart && G.restart.type === 'throw')) {
    var yAt = b.y + vy / vx * (gx - b.x);
    var on = yAt > GY0 - 4 && yAt < GY1 + 4 && vz < 200;
    info = { team: T.idx, p: p, on: on, dist: dist, t: G.realT };
    T.stats.shots++; p.stats.shots++;
    if (on) { T.stats.onTarget++; p.stats.onTarget++; }
  }
  kickBall(G, p, vx, vy, vz, 'shot');
  b.shotInfo = info;
  emit(G, 'shot', { p: p, power: power, on: info ? info.on : false, counted: !!info });
}

function pickPassTarget(G, p, ang, lob) {
  var T = p.team, best = null, bs = -1e9;
  T.players.forEach(function (m) {
    if (m === p || m.off) return;
    var dx = m.x - p.x, dy = m.y - p.y, d = hyp(dx, dy);
    if (d < 45) return;
    var a = Math.atan2(dy, dx), diff = Math.abs(angDiff(a, ang));
    var cone = lob ? 0.85 : 0.95;
    if (diff > cone) return;
    var open = Math.min(140, nearestOppDist(G, m, T)) / 140;
    var score = (1 - diff / cone) * 1.2 + open * 0.35 - d / 1100 * (lob ? 0.1 : 0.45);
    if (m.isGK) { if (uOf(T, p.x) > 0.4) return; score -= 0.5; }
    if (lob && d < 170) score -= 0.4;
    if (score > bs) { bs = score; best = { mate: m }; }
  });
  return best;
}

function doPass(G, p, ang, lob, forced, distOverride) {
  var T = p.team, b = G.ball, D = DIFFS[T.lvl];
  var tgt = forced || pickPassTarget(G, p, ang, lob);
  var tx, ty, d;
  if (tgt && tgt.mate) {
    var m = tgt.mate; d = hyp(m.x - p.x, m.y - p.y);
    var lead = (lob ? 0.7 : 0.32) * Math.min(1, d / 300);
    tx = m.x + m.vx * lead; ty = m.y + m.vy * lead;
  } else {
    d = distOverride || (lob ? 320 : 240);
    tx = p.x + Math.cos(ang) * d; ty = p.y + Math.sin(ang) * d;
  }
  tx = clamp(tx, 20, PW - 20); ty = clamp(ty, 16, PH - 16);
  var dist = Math.max(30, hyp(tx - b.x, ty - b.y));
  var a = Math.atan2(ty - b.y, tx - b.x);
  var sig = (1 - p.pas / 105) * 0.075 * (lob ? 1.3 : 1);
  if (!p.human) sig *= D.pass;
  a += gauss(G.rng) * sig;
  var v0, vz = 0;
  if (lob) {
    var Tl = clamp(dist / 380, 0.5, 1.25);
    vz = GRAV * Tl / 2;
    v0 = dist * AIR_K / (1 - Math.exp(-AIR_K * Tl));
  } else {
    var Tg = clamp(dist / 420, 0.2, 1.2);
    v0 = clamp(dist * ROLL_K / (1 - Math.exp(-ROLL_K * Tg)), 280, 700);
  }
  if (G.restart && G.restart.type === 'throw') { v0 = Math.min(v0, 430); }
  kickBall(G, p, Math.cos(a) * v0, Math.sin(a) * v0, vz, 'pass');
  b.passTarget = tgt && tgt.mate ? tgt.mate : null; b.passT = G.realT; b.passLob = lob;
  T.stats.passes++; p.stats.passes++;
  emit(G, 'pass', { p: p, lob: lob, mate: b.passTarget });
}

function startTackle(G, p, ang) {
  if (p.tkCd > 0 || p.tackleT > 0 || p.stunT > 0 || p.hold || p.isGK && p.diveT > 0) return;
  p.tackleT = 0.28; p.tkCd = 1.05; p.tkAng = ang; p.face = ang; p.tkHit = false;
  emit(G, 'slide', { p: p });
}

function tackleCheck(G, p) {
  if (p.tkHit || G.phase !== 'play') return;
  var b = G.ball, o = b.owner, i, q;
  if (o && o.team !== p.team) {
    var d = hyp(o.x - p.x, o.y - p.y);
    if (d > PR * 2 + 9) return;
    p.tkHit = true;
    if (o.isGK) {                                         // a keeper with the ball cannot be tackled: going in on him is a foul
      if (G.rules.fouls) callFoul(G, p, o, { sev: 0.45 + G.rng() * 0.25, keeper: true, won: false, behind: false });
      return;
    }
    var ax = Math.atan2(p.y - o.y, p.x - o.x);
    var behind = Math.abs(angDiff(ax, o.face)) > 2.0;
    var pw = 0.44 + (p.tkl - o.dri) / 190 + (behind ? 0.18 : 0) - (o.sprinting ? 0.08 : 0);
    if (p.isGK) pw = 0.42 + (p.gkR - o.dri) / 220;
    pw = clamp(pw * DIFFS[p.team.lvl].tkl, 0.1, 0.9);
    var won = G.rng() < pw;
    var foul = G.rules.fouls ? foulRoll(G, p, o, won, behind) : null;
    if (won) {
      b.owner = null; b.kind = ''; b.passTarget = null;
      b.vx = Math.cos(p.tkAng) * 250 + (G.rng() - 0.5) * 90; b.vy = Math.sin(p.tkAng) * 250 + (G.rng() - 0.5) * 90;
      o.stunT = 0.45; o.noPickT = 0.55; p.noPickT = 0;
      touch(G, b, p);
      p.team.stats.tackles++; p.stats.tackles++;
      emit(G, 'tackle', { p: p, o: o, ok: !foul });
    } else {
      p.stunT = 0.5;
      emit(G, 'tackle', { p: p, o: o, ok: false });
    }
    if (foul) callFoul(G, p, o, foul);
    return;
  }
  if (!G.rules.fouls) return;
  // the slide takes a man who has not got the ball: a trip, unless he was going for the ball itself
  var opp = G.T[1 - p.team.idx].players;
  for (i = 0; i < opp.length; i++) {
    q = opp[i];
    if (q.off || q === o) continue;
    if (hyp(q.x - p.x, q.y - p.y) > PR * 2 + 2) continue;
    p.tkHit = true;
    if (!o && hyp(b.x - p.x, b.y - p.y) < PR + BR + 9) return;      // he got there first: fair
    if (G.rng() < 0.3) {
      q.stunT = Math.max(q.stunT, 0.4);
      var ax2 = Math.atan2(p.y - q.y, p.x - q.x);
      callFoul(G, p, q, { sev: 0.34 + G.rng() * 0.3, won: false, behind: Math.abs(angDiff(ax2, q.face)) > 2.0 });
    }
    return;
  }
}

// ---- the ball ----------------------------------------------------------------
function updateBall(G, dt) {
  var b = G.ball;
  if (b.owner) {
    var p = b.owner;
    var od = PR + BR + 1 + Math.sin(p.run * 4.4) * 2.0;
    var tx = p.x + Math.cos(p.face) * od, ty = p.y + Math.sin(p.face) * od;
    var k = 1 - Math.exp(-30 * dt);
    b.x += (tx - b.x) * k; b.y += (ty - b.y) * k;
    b.vx = p.vx; b.vy = p.vy; b.z = 0; b.vz = 0;
    b.roll += hyp(p.vx, p.vy) * dt / BR;
    return;
  }
  b.x += b.vx * dt; b.y += b.vy * dt;
  if (b.z > 0 || b.vz > 0) {
    b.vz -= GRAV * dt; b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < -70) { emit(G, 'bounce', { v: -b.vz }); b.vz = -b.vz * 0.5; b.vx *= 0.9; b.vy *= 0.9; }
      else b.vz = 0;
    }
  }
  var kf = b.z > 0 ? AIR_K : ROLL_K;
  var f = Math.exp(-kf * dt);
  b.vx *= f; b.vy *= f;
  var s = hyp(b.vx, b.vy);
  if (b.z === 0 && b.vz === 0 && s < 5) { b.vx = b.vy = 0; s = 0; }
  b.roll += s * dt / BR;
  // posts
  for (var i = 0; i < 4; i++) {
    var P = POSTS[i], dx = b.x - P.x, dy = b.y - P.y, d = hyp(dx, dy);
    if (d < BR + POST_R && d > 0.001) {
      var nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        b.vx -= 1.78 * vn * nx; b.vy -= 1.78 * vn * ny;
        if (-vn > 110) emit(G, 'post', { v: -vn });
      }
      b.x = P.x + nx * (BR + POST_R + 0.2); b.y = P.y + ny * (BR + POST_R + 0.2);
    }
  }
  // the net
  var inL = b.x < 0 && b.y > GY0 - 2 && b.y < GY1 + 2, inR = b.x > PW && b.y > GY0 - 2 && b.y < GY1 + 2;
  if ((inL || inR) && G.phase === 'goal') {
    var back = inL ? -GOALD + BR : PW + GOALD - BR;
    if (inL && b.x < back) { b.x = back; b.vx = Math.abs(b.vx) * 0.12; }
    if (inR && b.x > back) { b.x = back; b.vx = -Math.abs(b.vx) * 0.12; }
    if (b.y < GY0 + BR) { b.y = GY0 + BR; b.vy = Math.abs(b.vy) * 0.15; }
    if (b.y > GY1 - BR) { b.y = GY1 - BR; b.vy = -Math.abs(b.vy) * 0.15; }
    var nf = Math.exp(-3.2 * dt); b.vx *= nf; b.vy *= nf;
    if (b.z > 40) { b.z = 40; b.vz = -Math.abs(b.vz) * 0.2; }
  }
}

function takeBall(G, p) {
  var b = G.ball, T = p.team;
  if (G.chain.team !== T.idx) { G.chain = { id: G.chain.id + 1, team: T.idx }; linkMissed(G, T.idx); }
  if (b.pass && b.pass.team !== T.idx) b.pass = null;                // the other side has the ball now
  else if (offsideTouch(G, p)) return;
  if (b.kind === 'pass' && b.passerTeam === T.idx) T.stats.passOK++;
  b.owner = p; touch(G, b, p);
  p.holdT = 0; p.react = DIFFS[T.lvl].react * (0.7 + 0.6 * G.rng()); p.charge = 0;
  b.kind = ''; b.passTarget = null; b.shotInfo = null;
  emit(G, 'pickup', { p: p });
}

function deflectOff(G, p) {
  var b = G.ball;
  if (offsideTouch(G, p)) return;
  var nx = b.x - p.x, ny = b.y - p.y, d = hyp(nx, ny) || 1; nx /= d; ny /= d;
  var s = hyp(b.vx, b.vy), vn = b.vx * nx + b.vy * ny;
  if (vn < 0) { b.vx -= 1.5 * vn * nx; b.vy -= 1.5 * vn * ny; }
  b.vx = b.vx * 0.78 + p.vx * 0.4; b.vy = b.vy * 0.78 + p.vy * 0.4;
  b.x = p.x + nx * (PR + BR + 2); b.y = p.y + ny * (PR + BR + 2);
  p.noPickT = 0.12;
  var wasShot = b.kind === 'shot' && p.team.idx !== b.lastTeam;
  touch(G, b, p);
  b.kind = wasShot ? 'block' : '';
  if (wasShot) emit(G, 'block', { p: p, speed: s });
  b.passTarget = null;
}

function ballPickups(G) {
  var b = G.ball;
  if (b.owner) return;
  var best = null, bd = 1e9, all = G.all;
  for (var i = 0; i < all.length; i++) {
    var p = all[i];
    if (p.noPickT > 0 || p.stunT > 0 || p.hold || p.off) continue;
    var reach = PR + BR + (p.isGK ? (p.diveT > 0 ? 14 : 5) : 3);
    var dx = b.x - p.x, dy = b.y - p.y;
    if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
    var d = hyp(dx, dy);
    if (d > reach) continue;
    if (b.z > (p.isGK ? 30 : 15)) continue;
    if (d < bd) { bd = d; best = p; }
  }
  if (!best) return;
  if (best.isGK) { gkContact(G, best); return; }
  var rs = hyp(b.vx - best.vx, b.vy - best.vy);
  if (rs <= best.ctrl) takeBall(G, best); else deflectOff(G, best);
}

function gkContact(G, gk) {
  var b = G.ball, T = gk.team, D = DIFFS[T.lvl];
  var s = hyp(b.vx, b.vy);
  var skill = gk.gkR * D.gk;
  var isShot = b.kind === 'shot' || b.kind === 'block' || s > 380;
  var slow = s < 200;
  var pc = slow ? 0.98 : clamp(0.97 - (s - 250) / 720 + (skill - 72) / 150, 0.1, 0.97);
  if (G.rng() < pc) {
    if (isShot) { T.stats.saves++; gk.stats.saves++; emit(G, 'save', { gk: gk, how: 'catch', speed: s }); }
    takeBall(G, gk);
    gk.holdT = 0; gk.holdWait = 0.8 + G.rng() * 0.7;
  } else {
    var nx = b.x - gk.x, ny = b.y - gk.y, d = hyp(nx, ny) || 1; nx /= d; ny /= d;
    var od = T.dir;
    var side = (b.y < PH / 2 ? -1 : 1) * (0.35 + G.rng() * 0.6);
    var nvx = od * Math.abs(nx) * 0.55 + nx * 0.45, nvy = ny * 0.5 + side * 0.7;
    var m = hyp(nvx, nvy) || 1, sp = s * (0.3 + 0.25 * G.rng()) + 90;
    b.vx = nvx / m * sp; b.vy = nvy / m * sp; b.vz = 30 + G.rng() * 110;
    b.x = gk.x + nx * (PR + BR + 3); b.y = gk.y + ny * (PR + BR + 3);
    gk.noPickT = 0.4;
    touch(G, b, gk); b.kind = 'parry'; b.passTarget = null;
    if (isShot) { T.stats.saves++; gk.stats.saves++; }
    emit(G, 'save', { gk: gk, how: 'parry', speed: s });
  }
}

// ---- boundaries, goals, restarts ------------------------------------------------
function checkBounds(G) {
  var b = G.ball;
  if (b.x < 0 && b.y > GY0 && b.y < GY1) { goalLine(G, 0); return; }
  if (b.x > PW && b.y > GY0 && b.y < GY1) { goalLine(G, 1); return; }
  if (b.y < 0 || b.y > PH) {
    var tIdx = 1 - b.lastTeam;
    startRestart(G, 'throw', tIdx, clamp(b.x, 16, PW - 16), b.y < 0 ? 1 : PH - 1);
    emit(G, 'out', { rtype: 'throw' });
    return;
  }
  if (b.x < 0) outEnd(G, 0);
  else if (b.x > PW) outEnd(G, 1);
}

// the ball is across the goal line between the posts. side 0 is the left goal (team 0 defends it)
function goalLine(G, side) {
  var b = G.ball;
  if (b.z > BAR_Z + 6) { outEnd(G, side, true); return; }
  if (b.z > BAR_Z - 5 && b.vz >= -400) {          // clips the crossbar
    var lineChk = G.rules.vr && G.rng() < Math.min(1, 0.45 * varK(G)), cm = 2 + Math.floor(G.rng() * 13);
    if (lineChk && G.rng() < 0.5) { b.vz = Math.min(b.vz, -120); scoreGoal(G, 1 - side, { line: cm }); return; }   // it drops down behind the line
    b.x = side === 0 ? 1 : PW - 1;
    b.vx = (side === 0 ? 1 : -1) * Math.abs(b.vx) * 0.5; b.vz = -60;
    emit(G, 'post', { v: 300, bar: true });
    if (lineChk) varLineNoGoal(G, side, cm);
    return;
  }
  scoreGoal(G, 1 - side);
}

function outEnd(G, side, over) {
  var b = G.ball;
  var def = side;                                      // team that defends this goal line
  if (b.lastTeam === def) {                            // defender touched last: corner
    var cx = side === 0 ? 3 : PW - 3, cy = b.y < PH / 2 ? 3 : PH - 3;
    startRestart(G, 'corner', 1 - def, cx, cy);
    emit(G, 'out', { rtype: 'corner', over: !!over });
  } else {
    startRestart(G, 'goalkick', def, side === 0 ? SIXD : PW - SIXD, PH / 2);
    emit(G, 'out', { rtype: 'goalkick', over: !!over });
  }
}

function scoreGoal(G, scoringIdx, extra) {
  var b = G.ball, T = G.T[scoringIdx];
  var scorer = b.lastP, og = false;
  if (!scorer) scorer = T.players[1];
  if (scorer.team.idx !== scoringIdx) og = true;
  var assist = null;
  if (!og && b.prevP && b.prevP.team.idx === scoringIdx && b.prevP !== scorer && G.realT - b.prevT < 5) assist = b.prevP;
  var dist = (b.shotInfo && b.shotInfo.p === scorer) ? b.shotInfo.dist : Math.abs((scoringIdx === 0 ? PW : 0) - scorer.x);
  if (extra && extra.dist != null) dist = extra.dist;
  var tm = Math.floor(G.clock / 60) + 1;
  var rec = { team: scoringIdx, scorer: scorer, sn: scorer.name, ss: scorer.sname, an: assist ? assist.sname : '', assist: assist, og: og, minute: tm, clock: G.clock, dist: dist, half: G.half,
              shot: b.kind === 'shot', score: [G.score[0], G.score[1]], pen: !!(extra && extra.pen) };
  G.score[scoringIdx]++; T.score++;
  rec.score = [G.score[0], G.score[1]];
  if (!og) { scorer.stats.goals++; if (assist) assist.stats.assists++; }
  G.goals.push(rec); G.lastGoal = rec;
  G.varPending = (extra && extra.pen) ? null : (extra && extra.line ? varLineGoal(G, scoringIdx, extra.line) : varCheckGoal(G, scoringIdx));
  b.pass = null;
  G.phase = 'goal'; G.phaseT = 0; G.restart = null;
  if (b.owner) { b.owner.hold = false; b.owner = null; }
  G.all.forEach(function (p) { p.hold = false; p.celeb = 0; p.in.act = null; });
  emit(G, 'goal', { rec: rec });
}

// ---- goalkeepers ----------------------------------------------------------------
function gkThink(G, gk, dt) {
  var T = gk.team, b = G.ball, D = DIFFS[T.lvl], inp = gk.in;
  inp.mx = inp.my = 0; inp.sprint = false;
  if (G.phase === 'goal' || G.phase === 'halftime' || (G.phase === 'kickoff' && !G.kick.live)) return;
  var gx = T.dir > 0 ? 0 : PW, od = T.dir;
  if (b.owner === gk) {
    gk.holdT += dt;
    if (G.restart && G.restart.taker === gk) { if (G.restart.t > G.restart.aiDelay) gkDistribute(G, gk); }
    else if (gk.holdT > gk.holdWait) gkDistribute(G, gk);
    return;
  }
  var skill = gk.gkR * D.gk;
  var fx = (b.x - gx) * od, fy = b.y - PH / 2;
  var distBG = hyp(fx, fy);
  var vxl = b.vx * od, vyl = b.vy, speed = hyp(b.vx, b.vy);
  // where is the ball going to cross the goal line?
  var threat = false, yCross = 0, tCross = 9;
  if (!b.owner && vxl < -60 && fx > -4) {
    var kk = b.z > 0 ? AIR_K : ROLL_K, q = 1 + fx * kk / vxl;
    if (q > 0.02) {
      tCross = -Math.log(q) / kk;
      yCross = fy + vyl * (1 - Math.exp(-kk * tCross)) / kk;
      threat = tCross < 1.7 && Math.abs(yCross) < GOALH / 2 + 70;
    }
  }
  if (b.kickId !== gk.seenKick) {
    gk.seenKick = b.kickId;
    gk.reactT = clamp(0.30 - (skill - 60) * 0.0042, 0.05, 0.3) * (0.8 + G.rng() * 0.5);
  }
  if (gk.reactT > 0) gk.reactT -= dt;
  var tx, ty, boost = false;
  if (threat && gk.reactT <= 0 && (b.kind !== 'pass' || tCross < 0.9)) {
    tx = gx + od * clamp(fx * 0.0 + 14, 8, 30);
    ty = PH / 2 + clamp(yCross, -GOALH / 2 - 14, GOALH / 2 + 14);
    boost = true;
    if (tCross < 0.42 && gk.diveCd <= 0 && gk.diveT <= 0) {
      var rel = ty - gk.y;
      if (Math.abs(rel) > 18) { gk.diveT = 0.38; gk.diveCd = 0.9; gk.diveDir = rel > 0 ? 1 : -1; }
    }
  } else {
    var inBox = fx < BOXD + 12 && Math.abs(fy) < (BOXY1 - BOXY0) / 2 + 12;
    var swept = false;
    if (!b.owner && inBox && speed < 260 && b.z < 22) {
      var tg = hyp(b.x - gk.x, b.y - gk.y) / (gk.spd * 1.2), ta = 9, opp = G.T[1 - T.idx].players;
      for (var i = 1; i < opp.length; i++) { var tt = hyp(b.x - opp[i].x, b.y - opp[i].y) / (opp[i].spd * 1.2); if (tt < ta) ta = tt; }
      if (tg < ta + 0.12) { tx = b.x + b.vx * 0.12; ty = b.y + b.vy * 0.12; swept = true; boost = true; }
    }
    if (!swept) {
      var oppOwner = b.owner && b.owner.team !== T;
      var near = oppOwner && distBG < 280;
      var setX = clamp(distBG * (near ? 0.34 : 0.2), 22, near ? 120 : 92);
      var r = setX / Math.max(distBG, 1);
      tx = gx + od * clamp(fx * r, 20, near ? 120 : 92);
      ty = PH / 2 + clamp(fy * r, -GOALH / 2 + 10, GOALH / 2 - 10);
      if (oppOwner && b.owner && hyp(b.owner.x - gk.x, b.owner.y - gk.y) < PR * 2 + 30 && gk.tkCd <= 0) {
        startTackle(G, gk, Math.atan2(b.owner.y - gk.y, b.owner.x - gk.x));
      }
    }
  }
  var dx = tx - gk.x, dy = ty - gk.y, d = hyp(dx, dy);
  if (d > 2) {
    var mag = boost ? 1 : clamp(d / 24, 0, 1);
    inp.mx = dx / d * mag; inp.my = dy / d * mag;
  }
  inp.sprint = boost && !gk.exhausted;
  // keep the keeper near his goal
  var lim = gx + od * 150;
  if ((gk.x - lim) * od > 0) gk.x = lim;
}

function gkDistribute(G, gk) {
  var c = aiBestPass(G, gk, true);
  if (c && c.mate) doPass(G, gk, Math.atan2(c.mate.y - gk.y, c.mate.x - gk.x), !!c.lob, { mate: c.mate });
  else doPass(G, gk, (gk.team.dir > 0 ? 0 : Math.PI) + (G.rng() - 0.5) * 0.9, true, null);
}

// a taker who has waited too long (or an AI taker) plays the ball
function aiRestartKick(G, p, forced) {
  var R = G.restart;
  if (!R) return;
  var T = p.team;
  if (R.type === 'freekick') {
    var fgx = T.dir > 0 ? PW : 0, dg = hyp(fgx - p.x, PH / 2 - p.y);
    if (R.shoot && R.direct) {
      var pS = clamp(1.0 - dg / 650 + (p.sho - 70) / 220, 0.35, 0.92);
      if (G.rng() < pS) {
        var fgk = G.T[1 - T.idx].players[0], side = fgk.y < PH / 2 ? 1 : -1;
        var aimY = PH / 2 + side * (GOALH / 2 - 16 - G.rng() * 18);
        doShoot(G, p, Math.atan2(aimY - p.y, fgx - p.x), 0.78 + 0.2 * G.rng());
        return;
      }
    }
    var fc = aiBestPass(G, p, false);
    if (fc && fc.mate) doPass(G, p, Math.atan2(fc.mate.y - p.y, fc.mate.x - p.x), !!fc.lob, { mate: fc.mate });
    else doPass(G, p, Math.atan2(PH / 2 - p.y, fgx - p.x), true, null);
    return;
  }
  if (R.type === 'corner') {
    var tgt = null, bd = 1e9, spotX = T.dir > 0 ? PW - PSPOT : PSPOT;
    T.players.forEach(function (m) {
      if (m === p || m.isGK || m.off) return;
      var d = hyp(m.x - spotX, m.y - PH / 2);
      if (d < bd) { bd = d; tgt = m; }
    });
    if (tgt) { doPass(G, p, Math.atan2(tgt.y - p.y, tgt.x - p.x), true, { mate: tgt }); return; }
  }
  var c = aiBestPass(G, p, R.type === 'goalkick');
  if (c && c.mate) doPass(G, p, Math.atan2(c.mate.y - p.y, c.mate.x - p.x), !!c.lob, { mate: c.mate });
  else doPass(G, p, Math.atan2(PH / 2 - p.y, PW / 2 - p.x), R.type !== 'throw', null);
}

// ---- penalty shootout (resolved, not played) ---------------------------------------------
function runShootout(tA, tB, rng) {
  function order(t) {
    var o = t.squad.slice(1).sort(function (a, b) { return b.sho - a.sho; });
    return o.concat([t.squad[0]]);
  }
  var ord = [order(tA), order(tB)], tm = [tA, tB], sc = [0, 0], taken = [0, 0], log = [];
  function kick(ti) {
    var taker = ord[ti][taken[ti] % ord[ti].length], gk = tm[1 - ti].squad[0];
    var p = clamp(0.74 + (taker.sho - 75) / 170 - (((gk.ovr + gk.def) / 2) - 75) / 230 + (rng() - 0.5) * 0.12, 0.45, 0.93);
    var ok = rng() < p;
    if (ok) sc[ti]++;
    taken[ti]++;
    log.push({ team: ti, player: taker, ok: ok, a: sc[0], b: sc[1] });
  }
  function decided() {                                 // within the first five kicks each
    var remA = 5 - taken[0], remB = 5 - taken[1];
    return sc[0] > sc[1] + remB || sc[1] > sc[0] + remA;
  }
  for (var i = 0; i < 10; i++) { kick(i % 2); if (decided()) break; }
  var g = 0;
  while (sc[0] === sc[1] && g++ < 30) { kick(0); kick(1); }
  if (sc[0] === sc[1]) sc[rng() < 0.5 ? 0 : 1]++;     // safety valve
  return { a: sc[0], b: sc[1], winner: sc[0] > sc[1] ? 0 : 1, log: log };
}

/* ======================================================================
   ARCADE CUP  -  the referee: offside, fouls, cards, free kicks, penalties, VAR
   Every rule is applied the same way to both sides, human or computer.
   No DOM here: the UI listens to the events and runs the reviews and penalty kicks.
   ====================================================================== */

function rulesFrom(r) {
  r = r || {};
  return { fouls: r.fouls !== false, offside: r.offside !== false, vr: r.vr !== false, busy: !!r.busy };
}
function varK(G) { return G.rules.busy ? 3 : 1; }                // "Busy VAR" makes the extra checks three times as common
function varCount(G, key) { G.ref.varBy[key] = (G.ref.varBy[key] || 0) + 1; }
function newRef() {
  return { cards: [], fouls: [0, 0], yellows: [0, 0], reds: [0, 0], offsides: [0, 0], pens: [0, 0], pensScored: [0, 0], fks: [0, 0],
           varChecks: 0, varOver: 0, varGoalsOff: [0, 0], varPens: 0, varBy: {} };
}

// ---- offside ---------------------------------------------------------------------------------------------
// The line is the second-last opponent (the keeper counts). Margins are in pitch units; 0 means level.
function offsideLineU(G, T) {
  var opp = G.T[1 - T.idx].players, a = -1, b2 = -1, i, u;
  for (i = 0; i < opp.length; i++) {
    if (opp[i].off) continue;
    u = atk(T, opp[i].x);
    if (u > a) { b2 = a; a = u; } else if (u > b2) b2 = u;
  }
  return b2 < 0 ? a : b2;
}
// who stands offside at the moment this kick is played? Goal kicks, throw-ins, corners and the kick-off are exempt.
function offsideSnapshot(G, p) {
  if (!G.rules.offside || p.off) return null;
  var R = G.restart;
  if (R && (R.type === 'goalkick' || R.type === 'throw' || R.type === 'corner')) return null;
  if (G.kick && G.kick.taker === p && G.kickLockT > 0.3) return null;
  var T = p.team, b = G.ball, ballU = atk(T, b.x), lineU = offsideLineU(G, T);
  var info = { team: T.idx, t: G.realT, offs: {}, px: {}, py: {}, line: lineU, ballU: ballU, kicker: p.idx, done: false };
  for (var i = 1; i < T.players.length; i++) {
    var m = T.players[i];
    if (m === p || m.off) continue;
    var u = atk(T, m.x);
    if (u <= PW / 2) continue;
    var mg = u - Math.max(lineU, ballU);
    if (mg > 0.5) { info.offs[m.idx] = mg; info.px[m.idx] = m.x; info.py[m.idx] = m.y; }
  }
  return info;
}
// a player of the kicking side touches the ball: is it an offside offence?  true = play has been stopped
function offsideTouch(G, p) {
  var pi = G.ball.pass;
  if (!G.rules.offside || !pi || pi.done || pi.team !== p.team.idx || p.isGK || p.off) return false;
  var mg = pi.offs[p.idx];
  if (!(mg > 0)) return false;
  pi.done = true;
  var tol = 4 + G.rng() * 9;                           // the assistant cannot see a body-width reliably
  if (mg > tol) { callOffside(G, p, pi, mg); return true; }
  G.var.missed.push({ type: 'offside', team: p.team.idx, p: p, margin: mg, t: G.realT, kickT: pi.t, x: p.x, y: p.y, line: pi.line, chain: G.chain.id });
  if (G.var.missed.length > 12) G.var.missed.shift();
  return false;
}
function callOffside(G, p, pi, mg) {
  p.team.stats.offsides++; G.ref.offsides[p.team.idx]++;
  p.stats.offsides = (p.stats.offsides || 0) + 1;
  emit(G, 'offside', { p: p, margin: mg, line: pi.line, x: p.x, y: p.y });
  startFreeKick(G, 1 - p.team.idx, p.x, p.y, { direct: false, why: 'offside' });
}
function linkMissed(G, ti) {                           // a missed foul belongs to the next possession of the side that committed it
  var L = G.var.missed;
  for (var i = L.length - 1; i >= 0 && i >= L.length - 6; i--) {
    var m = L[i];
    if ((m.type === 'foul' || m.type === 'hand') && !m.chain && m.team === ti && G.realT - m.t < 4) m.chain = G.chain.id;
  }
}

// ---- fouls and cards -------------------------------------------------------------------------------------
// Chance that a challenge is a foul, and how bad. Identical for human and computer players.
function foulRoll(G, f, v, won, behind) {
  var pf;
  if (won) pf = behind ? 0.03 : 0.006;                  // a clean win is rarely a foul, unless it comes from behind
  else pf = behind ? 0.25 : 0.07;                      // a miss that takes the man is often one
  if (v.sprinting) pf += 0.05;
  if (G.rng() > pf) return null;
  var speed = hyp(f.vx, f.vy);
  var sev = 0.26 + (behind ? 0.26 : 0) + (won ? -0.1 : 0.12) + clamp((speed - 250) / 400, 0, 0.2) + (G.rng() - 0.5) * 0.34;
  return { sev: clamp(sev, 0.05, 1), behind: behind, won: won };
}

function cardTruth(G, f, v, info, box) {
  var out = { card: 0, second: false, dogso: false }, sev = info.sev;
  if (info.keeper) out.card = sev > 0.5 ? 1 : 0;       // charging a keeper who has the ball
  else {
    var VT = v.team, vu = atk(VT, v.x);
    var toGoal = Math.atan2(PH / 2 - v.y, (VT.dir > 0 ? PW : 0) - v.x);
    if (vu > PW - 215 && !f.isGK && G.ball.owner === v && Math.abs(angDiff(v.face, toGoal)) < 0.8 && !info.won && G.rng() < 0.6) {     // denying an obvious goal-scoring chance: he has the ball, he is heading for goal, nobody else is goal-side
      var cov = 0;
      f.team.players.forEach(function (d, i) { if (i === 0 || d === f || d.off) return; if (atk(VT, d.x) > vu + 4) cov++; });
      if (cov === 0) out.dogso = true;
    }
    if (out.dogso) out.card = (box || info.won) ? 1 : 2;
    else out.card = G.rng() < clamp(-0.3 + sev * 0.8, 0, 0.5) ? 1 : 0;
    if (!out.dogso && sev > 0.97 && G.rng() < 0.25) out.card = 2;           // violent
  }
  if (out.card === 1 && f.cards >= 1) { out.card = 2; out.second = true; }
  if (out.card === 2 && (G.ref.reds[f.team.idx] >= 2 || f.isGK)) out.card = 1;   // a side always keeps its keeper and two outfield players
  return out;
}

function nearMate(G, f) {                              // the closest team-mate of a player who could be mistaken for him
  var best = null, bd = 120;
  f.team.players.forEach(function (m, i) {
    if (i === 0 || m === f || m.off) return;
    var d = hyp(m.x - f.x, m.y - f.y);
    if (d < bd) { bd = d; best = m; }
  });
  return best;
}
// The foul has happened (f fouled v). The referee decides what he saw; VAR may correct a penalty or a red card.
// info: { sev, won, behind, keeper }
function callFoul(G, f, v, info) {
  var ti = f.team.idx, sx = clamp(v.x, 10, PW - 10), sy = clamp(v.y, 10, PH - 10);
  var truthBox = !info.keeper && inBox(ti, sx, sy);
  var truth = cardTruth(G, f, v, info, truthBox);
  truth.box = truthBox;
  var live = { box: truthBox, card: truth.card, second: truth.second, dogso: truth.dogso };
  var seen = G.rng() > 0.09 * (1 - info.sev * 0.5);
  if (Math.abs(boxEdge(ti, sx, sy)) < 9 && !info.keeper && G.rng() < 0.3) live.box = !truthBox;       // line calls are hard to see
  if (truth.card === 2 && !truth.second && G.rng() < 0.25) live.card = 1;
  else if (truth.card === 1 && info.sev > 0.85 && G.rng() < 0.08) live.card = 2;
  var V = { kind: 'foul', f: f, v: v, x: sx, y: sy, t: G.realT, sev: info.sev, truth: truth, live: live, seen: seen, keeper: !!info.keeper };
  if (truthBox && !info.keeper && info.sev < (G.rules.busy ? 0.5 : 0.3) && G.rng() < Math.min(0.9, 0.3 * varK(G))) {          // a dive: hardly any contact, but he goes down inside the area
    V.dive = true; truth.dive = true; truth.card = 0; truth.second = false; live.card = 0;
    if (G.rng() < 0.7) {                                                                    // the referee is fooled and points to the spot
      live.box = true;
      if (G.rules.vr) { varFoul(G, V, 'dive'); return; }
      applyFoul(G, V, { card: 0, box: true, second: false });
    }
    return;
  }
  if (G.rules.vr && seen && truth.card > 0 && G.rng() < 0.09 * varK(G)) {               // the referee books the wrong man
    var mate = nearMate(G, f);
    if (mate) { V.wrong = mate; varFoul(G, V, 'identity'); return; }
  }
  if (!seen) {                                         // play on. Only a clear penalty is worth a VAR intervention
    if (G.rules.vr && truthBox && info.sev >= 0.35) { varFoul(G, V, 'penalty'); return; }
    G.var.missed.push({ type: 'foul', team: ti, f: f, v: v, x: sx, y: sy, t: G.realT, sev: info.sev, chain: 0, truth: truth });
    if (G.var.missed.length > 12) G.var.missed.shift();
    return;
  }
  var wrongPen = live.box !== truth.box, wrongRed = (live.card === 2) !== (truth.card === 2);
  if (G.rules.vr && (wrongPen || wrongRed)) { varFoul(G, V, wrongPen ? 'penalty' : 'card'); return; }
  applyFoul(G, V, live);
}

function sendOff(G, p) {
  p.off = true; p.hold = false; p.tackleT = 0; p.stunT = 0; p.in.act = null; p.in.mx = p.in.my = 0; p.charge = 0;
  if (G.ball.owner === p) G.ball.owner = null;
  p.vx = p.vy = 0; p.x = PW / 2 + (p.team.idx ? 50 : -50); p.y = -48;           // off to the tunnel
  var T = p.team;
  if (T.activeIdx === p.idx) { T.activeIdx = -1; p.human = false; }
}

// the card is shown: 1 = yellow, 2 = red (second: it is a second yellow)
function giveCard(G, f, card, second) {
  var T = f.team, ti = T.idx, minute = Math.floor(G.clock / 60) + 1;
  if (card === 1) {
    f.cards = (f.cards || 0) + 1; T.stats.yellows++; G.ref.yellows[ti]++;
    G.ref.cards.push({ team: ti, name: f.name, sname: f.sname, minute: minute, color: 'yellow' });
    emit(G, 'card', { p: f, color: 'yellow', x: f.x, y: f.y });
  } else if (card === 2) {
    f.cards = (f.cards || 0) + 1; T.stats.reds++; G.ref.reds[ti]++;
    G.ref.cards.push({ team: ti, name: f.name, sname: f.sname, minute: minute, color: 'red', second: !!second });
    emit(G, 'card', { p: f, color: 'red', second: !!second, x: f.x, y: f.y });
    sendOff(G, f);
  }
}
function applyFoul(G, V, dec) {
  var f = V.f, v = V.v, T = f.team, ti = T.idx, b = G.ball, card = dec.card;
  T.stats.fouls++; G.ref.fouls[ti]++; f.stats.fouls = (f.stats.fouls || 0) + 1;
  giveCard(G, f, card, !!dec.second);
  var pen = !!dec.box && !V.keeper;
  emit(G, 'foul', { f: f, v: v, x: V.x, y: V.y, pen: pen, card: card, keeper: !!V.keeper, dogso: !!dec.dogso });
  if (b.owner) { b.owner.hold = false; b.owner = null; }
  if (pen) startPenalty(G, v.team.idx, v);
  else startFreeKick(G, v.team.idx, V.x, V.y, { direct: true, why: 'foul', taker: V.keeper ? v : null });
}

// ---- free kicks ---------------------------------------------------------------------------------------------
function chooseFkTaker(G, T, x, y) {
  var gx = T.dir > 0 ? PW : 0, dg = hyp(gx - x, PH / 2 - y), best = null, bs = -1e9;
  T.players.forEach(function (m, i) {
    if (i === 0 || m.off) return;
    var s = (dg < FK_RANGE ? m.sho : m.pas) - hyp(m.x - x, m.y - y) * 0.02;
    if (s > bs) { bs = s; best = m; }
  });
  return best || T.players[0];
}
// the defending side's wall stands between the ball and the goal, one body-width apart
function wallPos(G, R, p) {
  var T = G.T[R.team], gx = T.dir > 0 ? PW : 0, dx = gx - R.x, dy = PH / 2 - R.y, m = hyp(dx, dy) || 1;
  dx /= m; dy /= m;
  var n = R.wall.length, k = R.wall.indexOf(p), off = (k - (n - 1) / 2) * 30;
  return { x: R.x + dx * (FK_DIST + 8) - dy * off, y: R.y + dy * (FK_DIST + 8) + dx * off };
}
function startFreeKick(G, ti, x, y, o) {
  o = o || {};
  var T = G.T[ti];
  x = clamp(x, 12, PW - 12); y = clamp(y, 12, PH - 12);
  var ownDepth = Math.abs(x - ownGoalX(T)), taker = o.taker || null;
  if (!taker) taker = (ownDepth < SIXD + 8 && y > SIXY0 && y < SIXY1) ? T.players[0] : chooseFkTaker(G, T, x, y);
  var gx = T.dir > 0 ? PW : 0, dg = hyp(gx - x, PH / 2 - y), direct = o.direct !== false;
  var ex = { direct: direct, why: o.why || 'foul', boxOut: inBox(ti, x, y), wall: [], shoot: direct && dg < FK_RANGE && dg > 150 && ownDepth > PW * 0.42 };
  startRestart(G, 'freekick', ti, x, y, taker, ex);
  var R = G.restart;
  if (R.shoot) {
    var nW = dg < 300 ? 2 : 1, cand = [];
    G.T[1 - ti].players.forEach(function (m, i) { if (i > 0 && !m.off) cand.push(m); });
    cand.sort(function (a, c) { return hyp(a.x - x, a.y - y) - hyp(c.x - x, c.y - y); });
    R.wall = cand.slice(0, nW);
  }
  G.ref.fks[ti]++;
}

// ---- penalties ---------------------------------------------------------------------------------------------------
function startPenalty(G, ti, victim) {
  var T = G.T[ti], O = G.T[1 - ti], b = G.ball, taker = null, best = -1, gk = O.players[0];
  T.players.forEach(function (m, i) { if (i === 0 || m.off) return; var s = m.sho + (m === victim ? 5 : 0); if (s > best) { best = s; taker = m; } });
  if (!taker) taker = T.players[0];
  G.phase = 'penalty'; G.phaseT = 0; G.restart = null;
  G.chain = { id: G.chain.id + 1, team: -1 };
  G.pen = { team: ti, taker: taker, gk: gk, victim: victim };
  if (b.owner) { b.owner.hold = false; b.owner = null; }
  var spotX = T.dir > 0 ? PW - PSPOT : PSPOT;
  b.x = spotX; b.y = PH / 2; b.z = 0; b.vx = b.vy = b.vz = 0; b.kind = ''; b.passTarget = null; b.pass = null; b.shotInfo = null;
  // everybody else waits outside the area, the taker is at the spot and the keeper on his line
  var edgeX = O.idx === 0 ? BOXD + 18 : PW - BOXD - 18, out = O.idx === 0 ? 1 : -1, n = 0;
  G.all.forEach(function (p) {
    if (p.off) return;
    resetPlayerState(p);
    if (p === taker) { p.x = spotX - T.dir * 24; p.y = PH / 2; p.face = T.dir > 0 ? 0 : Math.PI; }
    else if (p === gk) { p.x = O.idx === 0 ? 14 : PW - 14; p.y = PH / 2; p.face = O.idx === 0 ? 0 : Math.PI; }
    else { p.x = edgeX + out * (n % 2) * 20; p.y = PH / 2 + (n - 3.5) * 36; p.face = T.dir > 0 ? 0 : Math.PI; n++; }
  });
  G.ref.pens[ti]++;
  emit(G, 'penalty', { team: ti, taker: taker, gk: gk, victim: victim });
}
// res: 'goal' | 'saved' | 'post' | 'wide' | 'over'   (the UI ran the kick and tells the engine how it ended)
function endPenalty(G, res) {
  var P = G.pen;
  if (!P) return;
  G.pen = null;
  var T = G.T[P.team], O = G.T[1 - P.team], b = G.ball, gk = P.gk, taker = P.taker, gx = T.dir > 0 ? PW : 0;
  T.stats.shots++; taker.stats.shots++;
  if (res === 'goal' || res === 'saved') { T.stats.onTarget++; taker.stats.onTarget++; }
  b.lastP = taker; b.lastTeam = T.idx; b.prevP = null; b.kind = 'shot';
  if (res === 'goal') {
    b.x = gx; b.y = PH / 2; b.z = 0;
    G.ref.pensScored[T.idx]++;
    scoreGoal(G, T.idx, { pen: true, dist: PSPOT });
    return;
  }
  G.phase = 'play'; G.phaseT = 0;
  if (res === 'saved') {
    O.stats.saves++; gk.stats.saves++;
    gk.x = O.idx === 0 ? 20 : PW - 20; gk.y = PH / 2; b.x = gk.x; b.y = gk.y;
    takeBall(G, gk); gk.holdWait = 1;
    emit(G, 'save', { gk: gk, how: 'catch', speed: 500 });
  } else if (res === 'post') {                         // off the woodwork and back into play
    var py = PH / 2 + (G.rng() < 0.5 ? -1 : 1) * GOALH / 2;
    b.x = gx + (T.dir > 0 ? -8 : 8); b.y = py; b.z = 0;
    b.vx = -T.dir * (150 + G.rng() * 90); b.vy = (py < PH / 2 ? -1 : 1) * (60 + G.rng() * 100); b.vz = 0;
    taker.noPickT = 1.2; b.kind = '';
    emit(G, 'post', { v: 400 });
  } else {                                             // wide or over: goal kick
    b.vx = b.vy = 0;
    outEnd(G, O.idx === 0 ? 0 : 1, res === 'over');
  }
}

// ---- VAR -----------------------------------------------------------------------------------------------------------------
function varFoul(G, V, reason) {
  G.ref.varChecks++; varCount(G, reason === 'penalty' ? 'penalty' : (reason === 'dive' ? 'dive' : (reason === 'identity' ? 'identity' : 'card')));
  V.reason = reason;
  var T = V.truth, L = V.live;
  V.apply = function (G2) { applyFoul(G2, V, V.truth); };
  if (reason === 'dive') {
    V.verdict = 'NO PENALTY'; V.sub = 'No contact: ' + shortName(V.v.name) + ' went down too easily and is booked';
    V.apply = function (G2) {
      var second = (V.v.cards || 0) >= 1;
      giveCard(G2, V.v, second ? 2 : 1, second);
      G2.phase = 'play'; G2.phaseT = 0;
      startFreeKick(G2, V.f.team.idx, V.x, V.y, { direct: false, why: 'dropball' });
    };
  } else if (reason === 'identity') {
    V.verdict = 'WRONG PLAYER'; V.sub = 'The card goes to ' + shortName(V.f.name) + ', not ' + shortName(V.wrong.name);
  } else if (reason === 'penalty') {
    if (T.box) { V.verdict = 'PENALTY'; V.sub = V.seen ? 'The contact was inside the area' : 'Contact inside the area: the referee had waved play on'; G.ref.varPens++; }
    else { V.verdict = 'NO PENALTY'; V.sub = 'The foul was outside the area: free kick'; }
  } else if (T.card === 2) { V.verdict = 'RED CARD'; V.sub = T.dogso ? 'Denied a clear goal-scoring chance' : 'Serious foul play'; }
  else { V.verdict = 'YELLOW CARD ONLY'; V.sub = 'Not worthy of a red card'; }
  V.overturn = true;
  G.varPending = V;
  G.phase = 'var'; G.phaseT = 0;
  emit(G, 'varstart', { kind: 'foul', V: V });
}

// ---- handball: a flying ball strikes the arm of an outfield player -------------------------------------------------------
var HAND_Z0 = 9, HAND_Z1 = 30, HAND_P = 0.045;           // arm height band (height units), chance that a ball through it hits an arm
function handCheck(G) {
  var b = G.ball;
  if (b.owner || !b.lastP || b.z < HAND_Z0 || b.z > HAND_Z1 || hyp(b.vx, b.vy) < 120) return;
  var all = G.all, reach = PR + BR + 2, i, p, dx, dy;
  for (i = 0; i < all.length; i++) {
    p = all[i];
    if (p.isGK || p.off || p === b.lastP || p.stunT > 0 || p.tackleT > 0 || p.diveT > 0) continue;
    dx = b.x - p.x; dy = b.y - p.y;
    if (dx > reach || dx < -reach || dy > reach || dy < -reach || hyp(dx, dy) > reach) continue;
    if (G.realT - (p.handT || -9) < 1.6) continue;                                // one roll per contact
    p.handT = G.realT;
    if (G.rng() < HAND_P * varK(G) * (inBox(p.team.idx, p.x, p.y) ? 2 : 1)) { handBall(G, p); return; }
  }
}
function handBall(G, p) {
  var b = G.ball, ti = p.team.idx, deliberate = G.rng() < 0.45;
  var truth = { offence: deliberate || G.rng() < 0.45, deliberate: deliberate };
  var seen = G.rng() > 0.38, live = seen && truth.offence;
  if (seen && G.rng() < 0.1) live = !live;                                          // the referee reads the arm wrongly
  var box = inBox(ti, clamp(p.x, 4, PW - 4), clamp(p.y, 4, PH - 4));
  var V = { kind: 'hand', p: p, x: clamp(p.x, 10, PW - 10), y: clamp(p.y, 10, PH - 10), z: b.z, t: G.realT, team: ti, truth: truth, live: live, seen: seen, box: box };
  var nx = b.x - p.x, ny = b.y - p.y, d = hyp(nx, ny) || 1;                           // the ball runs on, slower
  nx /= d; ny /= d;
  b.vx = b.vx * 0.55 + nx * 60; b.vy = b.vy * 0.55 + ny * 60; b.vz = Math.max(0, b.vz) * 0.5;
  if (b.pass && b.pass.team !== ti) b.pass = null;
  touch(G, b, p); b.kind = ''; b.passTarget = null; p.noPickT = 0.2;
  emit(G, 'armhit', { p: p, x: p.x, y: p.y, z: V.z });
  if (live) {
    if (G.rules.vr && !truth.offence) { varHand(G, V, 'overturn'); return; }
    applyHand(G, V);
    return;
  }
  if (!truth.offence || !G.rules.vr) return;
  if (box) { varHand(G, V, 'penalty'); return; }
  G.var.missed.push({ type: 'hand', team: ti, p: p, x: V.x, y: V.y, z: V.z, t: G.realT, chain: 0, V: V });   // a goal in this attack will be checked
  if (G.var.missed.length > 12) G.var.missed.shift();
}
function applyHand(G, V) {
  var p = V.p, T = p.team, ti = T.idx, b = G.ball, card = 0;
  T.stats.fouls++; G.ref.fouls[ti]++; p.stats.fouls = (p.stats.fouls || 0) + 1;
  if (V.truth.deliberate && G.rng() < (V.box ? 0.4 : 0.22)) {
    card = (p.cards || 0) >= 1 ? 2 : 1;
    if (card === 2 && G.ref.reds[ti] >= 2) card = 1;
    giveCard(G, p, card, card === 2 && (p.cards || 0) >= 1);
  }
  emit(G, 'hand', { p: p, x: V.x, y: V.y, pen: V.box, card: card });
  if (b.owner) { b.owner.hold = false; b.owner = null; }
  if (V.box) startPenalty(G, 1 - ti, null);
  else startFreeKick(G, 1 - ti, V.x, V.y, { direct: true, why: 'hand' });
}
function varHand(G, V, reason) {
  G.ref.varChecks++; varCount(G, 'hand');
  V.reason = reason; V.overturn = true;
  if (reason === 'penalty') {
    V.verdict = 'PENALTY'; V.sub = 'Handball by ' + shortName(V.p.name) + ' inside the area: the arm was away from the body'; G.ref.varPens++;
    V.apply = function (G2) { applyHand(G2, V); };
  } else {
    V.verdict = 'NO HANDBALL'; V.sub = (V.box ? 'No penalty: ' : 'No free kick: ') + 'the ball hit the arm in a natural position';
    V.apply = function (G2) { G2.phase = 'play'; G2.phaseT = 0; startFreeKick(G2, V.team, V.x, V.y, { direct: false, why: 'dropball' }); };
  }
  G.varPending = V; G.phase = 'var'; G.phaseT = 0;
  emit(G, 'varstart', { kind: 'hand', V: V });
}

// ---- goal-line technology ---------------------------------------------------------------------------------------------------
function varLineGoal(G, si, cm) {                       // the ball dropped behind the line off the underside of the bar: a goal, confirmed
  var b = G.ball;
  G.ref.varChecks++; varCount(G, 'line');
  return { kind: 'goal', reason: 'line', overturn: false, verdict: 'GOAL!', sub: 'Goal-line technology: the whole ball crossed the line by ' + cm + ' cm',
           cm: cm, team: si, t: G.realT, x: b.x, y: b.y, z: b.z, side: 1 - si };
}
function varLineNoGoal(G, side, cm) {                   // off the bar and back out: the line did not see it cross
  var b = G.ball;
  var V = { kind: 'line', reason: 'line', t: G.realT, side: side, cm: cm, team: 1 - side, x: b.x, y: b.y, z: b.z, overturn: false, verdict: 'NO GOAL',
            sub: 'The ball did not cross the line: ' + cm + ' cm short', apply: function (G2) { G2.phase = 'play'; G2.phaseT = 0; } };
  G.ref.varChecks++; varCount(G, 'line');
  G.varPending = V; G.phase = 'var'; G.phaseT = 0;
  emit(G, 'varstart', { kind: 'line', V: V });
}
// how close did the ball come to a line this possession? (for the "ball still in play" check on a goal)
function edgeWatch(G) {
  var b = G.ball, dx, dy, d, nvx = 0, nvy = 0, sp, vin;
  if (b.owner || G.chain.team < 0) return;
  dx = Math.min(b.x, PW - b.x); dy = Math.min(b.y, PH - b.y);
  if (b.y > GY0 && b.y < GY1) dx = 1e9;                                          // across the mouth of the goal it is a goal, not a line
  d = Math.min(dx, dy);
  if (d < 0 || d > BR * (G.rules.busy ? 1.5 : 0.8)) return;
  sp = hyp(b.vx, b.vy);
  if (sp < 120) return;
  if (dx <= dy) nvx = b.x < PW / 2 ? 1 : -1; else nvy = b.y < PH / 2 ? 1 : -1;
  vin = b.vx * nvx + b.vy * nvy;
  if (vin > 0.35 * sp) return;                                                   // leaving the line: not a near miss
  var E = G.var.edge;
  if (!E || E.chain !== G.chain.id || d < E.d) G.var.edge = { chain: G.chain.id, team: G.chain.team, d: d, x: b.x, y: b.y, t: G.realT, vert: dy < dx };
}

// a goal has just been scored by team si: was there an unseen offside or foul earlier in the same attack?
function varCheckGoal(G, si) {
  if (!G.rules.vr) return null;
  var list = G.var.missed, best = null, i, m;
  for (i = list.length - 1; i >= 0; i--) {
    m = list[i];
    var okChain = (m.chain === G.chain.id && G.chain.team === si) || (m.type === 'hand' && !m.chain && G.realT - m.t < 4);   // an arm that sends it straight in has no chain yet
    if (m.used || m.team !== si || !okChain || G.realT - m.t > 16) continue;
    if (!best || (m.type === 'offside' && best.type !== 'offside')) best = m;
  }
  if (!best) {                                                                       // nothing wrong: but was the ball nearly out in this attack?
    var E = G.var.edge;
    if (E && !E.used && E.team === si && G.chain.team === si && G.realT - E.t < 10 && G.rng() < 0.6) {
      E.used = true; G.ref.varChecks++; varCount(G, 'inplay');
      var spare = Math.max(1, Math.round((BR - E.d) * 0.0469 * 100 * 0.5));
      return { kind: 'goal', reason: 'inplay', overturn: false, verdict: 'GOAL STANDS', sub: 'The ball was still in play: part of it stayed on the line', cm: spare,
               team: si, t: E.t, x: E.x, y: E.y, vert: E.vert };
    }
    return null;
  }
  best.used = true;
  G.ref.varChecks++; varCount(G, best.type === 'offside' ? 'offside' : (best.type === 'hand' ? 'hand' : 'buildup'));
  var V = { kind: 'goal', reason: best.type, m: best, t: best.t, team: si, x: best.x, y: best.y };
  if (best.type === 'hand') {
    V.overturn = true; V.verdict = 'NO GOAL'; V.sub = 'Handball by ' + shortName(best.p.name) + ' in the build-up'; V.p = best.p; V.z = best.z; V.truth = best.V ? best.V.truth : null;
  } else if (best.type === 'offside') {
    V.overturn = true; V.verdict = 'NO GOAL'; V.sub = 'Offside: ' + shortName(best.p.name) + ' was ' + (best.margin * 0.0469).toFixed(2) + ' m beyond the last defender';
    V.p = best.p; V.line = best.line; V.margin = best.margin; V.kickT = best.kickT;
  } else {
    V.p = best.f; V.v = best.v;
    if (best.sev < 0.3) { V.overturn = false; V.verdict = 'GOAL STANDS'; V.sub = 'Minor contact: no clear and obvious error'; }
    else { V.overturn = true; V.verdict = 'NO GOAL'; V.sub = 'Foul by ' + shortName(best.f.name) + ' on ' + shortName(best.v.name) + ' in the build-up'; }
  }
  return V;
}
function varDisallow(G, V) {
  var rec = G.lastGoal, si = rec.team, T = G.T[si], m = V.m, b = G.ball;
  G.goals.pop(); G.score[si]--; T.score--;
  if (!rec.og) { rec.scorer.stats.goals--; if (rec.assist) rec.assist.stats.assists--; }
  G.lastGoal = G.goals.length ? G.goals[G.goals.length - 1] : null;
  G.ref.varOver++; G.ref.varGoalsOff[si]++;
  b.owner = null; b.vx = b.vy = b.vz = 0; b.z = 0; b.kind = ''; b.passTarget = null; b.shotInfo = null; b.pass = null;
  G.all.forEach(function (p) { resetPlayerState(p); });
  if (typeof recRestore === 'function') recRestore(G, V.t);        // the UI puts everybody back where they stood
  G.phase = 'play'; G.phaseT = 0;
  emit(G, 'varover', { V: V, team: si });
  if (V.reason === 'offside') {
    T.stats.offsides++; G.ref.offsides[si]++;
    startFreeKick(G, 1 - si, m.x, m.y, { direct: false, why: 'offside' });
  } else if (V.reason === 'hand') {
    T.stats.fouls++; G.ref.fouls[si]++; m.p.stats.fouls = (m.p.stats.fouls || 0) + 1;
    startFreeKick(G, 1 - si, m.x, m.y, { direct: true, why: 'hand' });
  } else {
    applyFoul(G, { f: m.f, v: m.v, x: m.x, y: m.y, keeper: false }, m.truth);
  }
}
// the review is over: carry out the final decision
function varResolve(G) {
  var V = G.varPending;
  if (!V) return;
  G.varPending = null;
  if (V.kind === 'goal') {
    if (V.overturn) varDisallow(G, V);
    else { G.phase = 'goal'; afterGoalDone(G); }
  } else V.apply(G);
  G.var.missed.length = 0;
}

// ---- the keeper with the ball ------------------------------------------------------------------------------------------------
// a human keeper kicks it long: power sets the distance, the aim snaps to a team-mate near the landing spot
function gkKick(G, p, aim, power) {
  var T = p.team, dist = 160 + 620 * clamp(power, 0, 1);
  var lx = p.x + Math.cos(aim) * dist, ly = p.y + Math.sin(aim) * dist, best = null, bd = 1e9;
  T.players.forEach(function (m, i) {
    if (i === 0 || m.off) return;
    var d = hyp(m.x - lx, m.y - ly), ang = Math.abs(angDiff(Math.atan2(m.y - p.y, m.x - p.x), aim));
    if (d < 95 && ang < 0.45 && d < bd) { bd = d; best = m; }
  });
  doPass(G, p, aim, true, best ? { mate: best } : {}, dist);               // {} = no target: it flies where he aimed, not to whoever is nearest
}

/* ======================================================================
   ARCADE CUP  -  outfield AI and the human "active player" logic
   ====================================================================== */

// ---- ball prediction ------------------------------------------------------
function ballAt(b, t) {
  var k = b.z > 0 ? AIR_K : ROLL_K, f = (1 - Math.exp(-k * t)) / k;
  return { x: b.x + b.vx * f, y: b.y + b.vy * f };
}
function landingTime(b) {                           // seconds until a lofted ball is back within reach of a foot
  if (b.z <= 12 && b.vz <= 0) return 0;
  var disc = b.vz * b.vz + 2 * GRAV * (b.z - 12);
  if (disc < 0) return 0;
  return (b.vz + Math.sqrt(disc)) / GRAV;
}
function interceptPoint(p, b, maxT) {
  var spd = p.spd * 1.15, t0 = Math.max(0.05, landingTime(b));
  for (var t = t0; t <= maxT; t += 0.08) {
    var q = ballAt(b, t);
    if (hyp(q.x - p.x, q.y - p.y) / spd <= t) return { x: q.x, y: q.y, t: t };
  }
  var q2 = ballAt(b, Math.max(maxT, t0));
  return { x: q2.x, y: q2.y, t: Math.max(maxT, t0) };
}

function moveTo(p, tx, ty, sprint, arrive) {
  var dx = tx - p.x, dy = ty - p.y, d = hyp(dx, dy);
  var a = arrive == null ? 16 : arrive;
  if (d < 1.5) { p.in.mx = p.in.my = 0; return; }
  var mag = d < a ? d / a : 1;
  p.in.mx = dx / d * mag; p.in.my = dy / d * mag;
  p.in.sprint = !!sprint;
}

// ---- shape -------------------------------------------------------------------
function shapePos(G, p, mode) {
  var T = p.team, b = G.ball, s = p.slot, bu = uOf(T, b.x), su;
  var isDef = s.u < 0.3, isFwd = s.u > 0.55;
  if (mode === 'att') su = clamp((bu - 0.5) * 0.55, -0.1, 0.28) + 0.05;
  else if (mode === 'def') su = clamp((bu - 0.5) * 0.5, -0.2, 0.1) - 0.04;
  else su = clamp((bu - 0.5) * 0.4, -0.15, 0.2);
  if (isDef) su *= 0.55;
  if (isFwd && mode === 'def') su = Math.max(su, -0.06);
  var sv = (b.y / PH - 0.5) * 0.34;
  return slotWorld(T, s, su, sv);
}

// ---- team level plan (about ten times a second) ------------------------------
function teamPlan(G, T) {
  if (T.planT !== undefined && G.realT - T.planT < 0.1 && G.realT >= T.planT) return;
  T.planT = G.realT;
  var b = G.ball, o = b.owner, cands = [], opp = G.T[1 - T.idx].players;
  T.players.forEach(function (p, i) { if (i > 0 && p.stunT <= 0 && !p.off) cands.push(p); });
  if (!o) {
    var best = null, bt = 1e9, curT = 1e9;
    cands.forEach(function (p) {
      var ip = interceptPoint(p, b, 1.6);
      var t = Math.max(ip.t, hyp(ip.x - p.x, ip.y - p.y) / (p.spd * 1.15));
      if (p.noPickT > 0.3) t += 0.5;
      if (p === T.chaser) curT = t;
      if (t < bt) { bt = t; best = p; }
    });
    if (T.chaser && best !== T.chaser && bt > curT - 0.12) best = T.chaser;
    T.chaser = best;
    T.presser = T.presser2 = null;
  } else {
    T.chaser = null;
    if (o.team !== T) {
      var arr = cands.map(function (p) { return { p: p, t: hyp(o.x - p.x, o.y - p.y) / p.spd }; }).sort(function (a, c) { return a.t - c.t; });
      var np = arr[0] ? arr[0].p : null;
      if (T.presser && arr.length) {
        for (var k = 0; k < arr.length; k++) {
          if (arr[k].p === T.presser && arr[k].t < arr[0].t + 0.18) { np = T.presser; break; }
        }
      }
      T.presser = np;
      T.presser2 = null;
      for (var j = 0; j < arr.length; j++) if (arr[j].p !== np) { T.presser2 = arr[j].p; break; }
    } else { T.presser = T.presser2 = null; }
  }
  // man-marking assignments for everybody who is not pressing
  var taken = {};
  cands.forEach(function (p) {
    p.markId = -1;
    if (p === T.presser || p === T.presser2 || p.human) return;
    var bd = 1e9, bi = -1;
    for (var i = 1; i < opp.length; i++) {
      if (taken[i] || opp[i] === o || opp[i].off) continue;
      var d = hyp(opp[i].x - p.x, opp[i].y - p.y);
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi >= 0) { taken[bi] = 1; p.markId = bi; }
  });
}

// ---- the per-player decision -----------------------------------------------------
function aiThink(G, p, dt) {
  var T = p.team, b = G.ball, inp = p.in;
  inp.mx = inp.my = 0; inp.sprint = false;
  if (G.phase === 'goal') { aiCelebrate(G, p, dt); return; }
  if (G.phase === 'kickoff' && !G.kick.live) return;
  if (G.phase === 'restart' && G.restart && G.restart.taker === p) {
    if (G.restart.t > G.restart.aiDelay) aiRestartKick(G, p, false);
    return;
  }
  teamPlan(G, T);
  var o = b.owner;
  if (o === p) aiCarry(G, p, dt);
  else if (o && o.team === T) aiSupport(G, p, dt);
  else if (o) aiDefend(G, p, dt);
  else aiLoose(G, p, dt);
}

function aiCelebrate(G, p, dt) {
  var T = p.team, gl = G.lastGoal;
  if (!gl) return;
  var sc = gl.scorer;
  if (gl.team === T.idx && !gl.og && !p.isGK) {
    if (p === sc) {
      if (G.phaseT < 1.4) { moveTo(p, p.x + T.dir * 40, p.y + (p.y < PH / 2 ? -30 : 30), true, 10); p.celeb = 1; }
      else p.celeb = 1;
    } else if (G.phaseT > 0.6) {
      var tx = sc.x - T.dir * 28 + ((p.idx * 17) % 30 - 15), ty = sc.y + ((p.idx * 23) % 40 - 20);
      moveTo(p, tx, ty, false, 22);
      p.celeb = 1;
    }
  } else {
    var s = shapePos(G, p, 'neu');
    moveTo(p, s.x, s.y, false, 30);
    p.in.mx *= 0.35; p.in.my *= 0.35;
  }
}

// the ball is loose
function aiLoose(G, p, dt) {
  var T = p.team, b = G.ball;
  if (T.chaser === p || b.passTarget === p) {
    var ip = interceptPoint(p, b, 1.8);
    var far = hyp(ip.x - p.x, ip.y - p.y) > 55;
    moveTo(p, ip.x, ip.y, far && !p.exhausted, 5);
    return;
  }
  var recent = b.lastTeam === T.idx;
  if (recent && b.kind === 'pass' && b.passTarget && b.passTarget.team === T) {
    aiSupportMove(G, p, dt, b.passTarget);
    return;
  }
  var s = shapePos(G, p, recent ? 'att' : 'def');
  moveTo(p, s.x, s.y, false, 26);
}

// a team-mate has the ball
function aiSupport(G, p, dt) {
  aiSupportMove(G, p, dt, G.ball.owner);
}
function aiSupportMove(G, p, dt, own) {
  var T = p.team;
  p.runT -= dt;
  var corner = G.restart && G.restart.type === 'corner' && G.restart.team === T.idx;
  if (p.runT <= 0 || p.runFor !== own) {
    p.runT = 0.8 + G.rng() * 0.7; p.runFor = own;
    if (corner) {
      var gx = T.dir > 0 ? PW : 0;
      p.tx = gx - T.dir * (PSPOT + (G.rng() * 70 - 25)); p.ty = PH / 2 + (G.rng() - 0.5) * 140;
    } else if (G.restart && G.restart.type === 'goalkick' && G.restart.team === T.idx) {
      var s0 = shapePos(G, p, 'neu'); p.tx = s0.x; p.ty = s0.y;
    } else pickRun(G, p, own);
  }
  var dd = hyp(p.tx - p.x, p.ty - p.y);
  moveTo(p, p.tx, p.ty, dd > 90 && !p.exhausted && G.phase === 'play', 12);
}
function pickRun(G, p, own) {
  var T = p.team, base = shapePos(G, p, 'att'), best = null, bs = -1e9;
  p.offLine = G.rules.offside ? Math.max(offsideLineU(G, T), atk(T, G.ball.x)) : 1e9;
  for (var k = 0; k < 8; k++) {
    var cx, cy;
    if (k === 0) { cx = base.x; cy = base.y; }
    else {
      var a = G.rng() * 6.283, r = 40 + G.rng() * 100;
      cx = base.x + Math.cos(a) * r + T.dir * G.rng() * 50; cy = base.y + Math.sin(a) * r;
    }
    cx = clamp(cx, 40, PW - 40); cy = clamp(cy, 34, PH - 34);
    var sc = scoreRunSpot(G, p, cx, cy, own, base);
    if (sc > bs) { bs = sc; best = { x: cx, y: cy }; }
  }
  p.tx = best.x; p.ty = best.y;
}
function scoreRunSpot(G, p, cx, cy, own, base) {
  var T = p.team, opp = G.T[1 - T.idx].players, s = 0, nd = 999, lane = 999, i;
  for (i = 1; i < opp.length; i++) {
    var o = opp[i];
    if (o.off) continue;
    var d = hyp(cx - o.x, cy - o.y);
    if (d < nd) nd = d;
    var dl = distSeg(o.x, o.y, own.x, own.y, cx, cy);
    if (dl < lane) lane = dl;
  }
  s += Math.min(nd, 120) * 0.5;
  s += lane < 26 ? -35 : Math.min(lane, 60) * 0.25;
  s += (uOf(T, cx) - uOf(T, own.x)) * 45;
  var dO = hyp(cx - own.x, cy - own.y);
  if (dO < 80) s -= 30; else if (dO > 380) s -= (dO - 380) * 0.2;
  s -= hyp(cx - base.x, cy - base.y) * 0.12;
  T.players.forEach(function (m) {
    if (m === p || m.isGK || m === own || m.off) return;
    var dm = hyp(cx - (m.tx || m.x), cy - (m.ty || m.y));
    if (dm < 70) s -= (70 - dm) * 0.5;
  });
  var gx = T.dir > 0 ? PW : 0;
  s -= hyp(gx - cx, PH / 2 - cy) * 0.03;
  if (p.offLine != null && atk(T, cx) > PW / 2 && atk(T, cx) > p.offLine - 8) s -= 38;      // do not wait in an offside position
  return s;
}

// the opponent has the ball
function aiDefend(G, p, dt) {
  var T = p.team, b = G.ball, o = b.owner, D = DIFFS[T.lvl];
  var gx = T.dir > 0 ? 0 : PW;
  var dOwn = hyp(o.x - p.x, o.y - p.y);
  var restartHold = !!G.restart, keeperHas = !!o.isGK;
  if (G.restart && G.restart.type === 'freekick' && G.restart.team !== T.idx && G.restart.wall.indexOf(p) >= 0) {     // stand in the wall
    var wp = wallPos(G, G.restart, p);
    moveTo(p, wp.x, wp.y, hyp(wp.x - p.x, wp.y - p.y) > 60, 3);
    return;
  }
  if (G.restart && G.restart.type === 'corner' && G.restart.team !== T.idx) {      // defending a corner
    if (p.runT <= 0 || p.runFor !== o) {
      p.runT = 1.2; p.runFor = o;
      p.tx = gx + T.dir * (36 + G.rng() * 70); p.ty = PH / 2 + (G.rng() - 0.5) * 150;
    }
    p.runT -= dt;
    moveTo(p, p.tx, p.ty, false, 14);
    return;
  }
  if (T.presser === p && !restartHold && !keeperHas) {
    var tx = o.x + o.vx * 0.2, ty = o.y + o.vy * 0.2;
    if (dOwn > 90) {                                       // approach from the goal side
      var ux = gx - tx, uy = PH / 2 - ty, ul = hyp(ux, uy) || 1;
      tx += ux / ul * 26; ty += uy / ul * 26;
    }
    moveTo(p, tx, ty, dOwn > 75 && !p.exhausted, 4);
    if (dOwn < PR * 2 + 20 && p.tkCd <= 0 && p.stunT <= 0 && p.tackleT <= 0) {
      var face = Math.atan2(o.y - p.y, o.x - p.x), rate = 2.3 * D.press;
      if (G.rules.fouls) {                                  // a careful defender thinks about the booking and about conceding a penalty
        if (p.cards > 0) rate *= 0.45;
        if (inBox(T.idx, p.x, p.y)) rate *= 0.45;
        if (Math.abs(angDiff(face, o.face)) < 1.2) rate *= 0.8;      // chasing him from behind
      }
      if (G.rng() < rate * dt) p.in.act = { type: 'tackle', ang: face };
    }
    return;
  }
  if (T.presser2 === p && !restartHold && !keeperHas) {
    var ownThreat = hyp(o.x - gx, o.y - PH / 2);
    if (ownThreat < 330) {
      var vx = gx - o.x, vy = PH / 2 - o.y, vl = hyp(vx, vy) || 1;
      moveTo(p, o.x + vx / vl * 70, o.y + vy / vl * 70, false, 12);
      return;
    }
  }
  // mark the assigned opponent, standing goal-side
  var opp = G.T[1 - T.idx].players, base = shapePos(G, p, 'def');
  var m = p.markId >= 0 ? opp[p.markId] : null;
  if (m && !restartHold || (m && restartHold && G.restart.type === 'goalkick')) {
    var mvx = gx - m.x, mvy = PH / 2 - m.y, ml = hyp(mvx, mvy) || 1;
    var mxp = m.x + mvx / ml * 36 + (b.x - m.x) * 0.1, myp = m.y + mvy / ml * 36 + (b.y - m.y) * 0.1;
    var fx = lerp(mxp, base.x, 0.25), fy = lerp(myp, base.y, 0.25);
    moveTo(p, fx, fy, hyp(fx - p.x, fy - p.y) > 120 && !p.exhausted, 14);
  } else {
    moveTo(p, base.x, base.y, false, 22);
  }
}

// ---- on the ball -----------------------------------------------------------------
function dribbleDir(G, p) {
  var T = p.team, opp = G.T[1 - T.idx].players, gx = T.dir > 0 ? PW : 0;
  var vx = gx - p.x, vy = PH / 2 - p.y, vl = hyp(vx, vy) || 1;
  vx /= vl; vy /= vl;
  var sx = 0, sy = 0, blocked = false, open = true;
  for (var i = 1; i < opp.length; i++) {
    var o = opp[i];
    if (o.off) continue;
    var rx = o.x - p.x, ry = o.y - p.y, d = hyp(rx, ry);
    if (d < 100 && d > 1) {
      var ahead = (rx * vx + ry * vy) / d;
      if (ahead > -0.2) {
        var w = 1 - d / 100; w = w * w * (0.4 + 0.8 * Math.max(0, ahead));
        var lat = rx * (-vy) + ry * vx;
        var sgn = lat > 0 ? -1 : 1;
        if (Math.abs(lat) < 5) sgn = (vx * (PH / 2 - p.y)) >= 0 ? 1 : -1;
        sx += (-vy * sgn) * w * 2.2 - rx / d * w * 0.8;
        sy += (vx * sgn) * w * 2.2 - ry / d * w * 0.8;
        if (d < 62 && ahead > 0.6) blocked = true;
        if (d < 115 && ahead > 0.5) open = false;
      }
    }
  }
  if (p.y < 38) sy += 0.9;
  if (p.y > PH - 38) sy -= 0.9;
  var ex = vx + sx, ey = vy + sy, el = hyp(ex, ey) || 1;
  return { x: ex / el, y: ey / el, blocked: blocked, open: open };
}

function aiShotEval(G, p) {
  var T = p.team, gx = T.dir > 0 ? PW : 0;
  var dist = hyp(gx - p.x, PH / 2 - p.y), range = 230 + p.sho * 2.6;
  if (dist > range) return { go: false };
  var oppT = G.T[1 - T.idx], gk = oppT.players[0];
  var side = gk.y < PH / 2 ? 1 : -1;
  if (Math.abs(gk.y - PH / 2) < 10) side = G.rng() < 0.5 ? 1 : -1;
  var aimY = PH / 2 + side * (GOALH / 2 - 7 - G.rng() * 14);
  var blocked = false, nearD = 999;
  for (var i = 1; i < oppT.players.length; i++) {
    var o = oppT.players[i];
    if (o.off) continue;
    var dl = distSeg(o.x, o.y, p.x, p.y, gx, aimY);
    if (dl < 17 && (o.x - p.x) * T.dir > 10) blocked = true;
    var d = hyp(o.x - p.x, o.y - p.y);
    if (d < nearD) nearD = d;
  }
  var a1 = Math.atan2(GY0 - p.y, gx - p.x), a2 = Math.atan2(GY1 - p.y, gx - p.x);
  var w = Math.abs(angDiff(a1, a2));
  var q = (1 - dist / range) * 0.55 + clamp(w / 0.5, 0, 1) * 0.3 + (blocked ? -0.3 : 0.1) + p.sho / 100 * 0.12;
  if (nearD < 40) q += 0.06;
  var go = q > 0.58 || (dist < 175 && !blocked && q > 0.46);
  if (go && G.rng() < 0.22) go = false;
  return { go: go, q: q, ang: Math.atan2(aimY - p.y, gx - p.x), power: 0.8 + 0.2 * G.rng() };
}

// the best team-mate to play the ball to (null if there is nobody sensible)
function aiBestPass(G, p, gkMode) {
  var T = p.team, opp = G.T[1 - T.idx].players, best = null;
  var pu = uOf(T, p.x), pressed = nearestOppDist(G, p, T) < 46;
  var offLine = (G.rules.offside && G.rng() > 0.3) ? Math.max(offsideLineU(G, T), atk(T, G.ball.x)) : 1e9;     // now and then a pass finds an offside man
  T.players.forEach(function (m) {
    if (m === p || m.off) return;
    if (m.isGK && !(pu < 0.28 && pressed && !gkMode)) return;
    var dx = m.x - p.x, dy = m.y - p.y, d = hyp(dx, dy);
    if (d < 65 || d > 600) return;
    if (!m.isGK && atk(T, m.x) > PW / 2 && atk(T, m.x) > offLine - 5) return;          // never play it to a team-mate who is offside
    var lane = 999, i;
    for (i = 1; i < opp.length; i++) { if (opp[i].off) continue; var dl = distSeg(opp[i].x, opp[i].y, p.x, p.y, m.x, m.y); if (dl < lane) lane = dl; }
    var openR = nearestOppDist(G, m, T), mu = uOf(T, m.x);
    var s = (mu - pu) * 70 + Math.min(openR, 110) * 0.35, lob = false;
    if (lane < 26) { if (d > 230) { lob = true; s -= 18; } else s -= 70; } else s += 8;
    var mInBox = Math.abs(m.x - (T.dir > 0 ? PW : 0)) < BOXD + 10 && m.y > BOXY0 && m.y < BOXY1;
    if (pu > 0.68 && (p.y < PH * 0.24 || p.y > PH * 0.76) && mInBox && d > 120) { lob = true; s += 10; }
    if (gkMode && d > 330) lob = true;
    if (mu > 0.78) s += 14;
    s -= d / 16;
    if (m.isGK) s -= 25;
    if (!best || s > best.score) best = { mate: m, score: s, lob: lob };
  });
  return best;
}

function aiCarry(G, p, dt) {
  var T = p.team, b = G.ball, D = DIFFS[T.lvl], inp = p.in;
  p.holdT += dt;
  var dir = dribbleDir(G, p);
  inp.mx = dir.x * 0.98; inp.my = dir.y * 0.98;
  inp.sprint = p.st > 0.3 && !p.exhausted && dir.open;
  if (p.holdT < p.react) { inp.mx *= 0.55; inp.my *= 0.55; inp.sprint = false; return; }
  p.thinkT -= dt;
  if (p.thinkT > 0) return;
  p.thinkT = D.think * (0.8 + 0.5 * G.rng());
  if (G.kick && G.kick.taker === p && G.kickLockT > 0.2) {                 // kick-off: play it back
    var kb = aiBestPass(G, p, false);
    if (kb) { inp.act = { type: 'pass', mate: kb.mate, lob: false }; return; }
  }
  var sh = aiShotEval(G, p);
  if (sh.go) { inp.act = { type: 'shoot', ang: sh.ang, power: sh.power }; return; }
  var bp = aiBestPass(G, p, false);
  var near = nearestOppDist(G, p, T), pressed = near < 44;
  if (bp && ((pressed && bp.score > -5) || (dir.blocked && bp.score > -12) || bp.score > 40 || p.holdT > 2.5 + G.rng() * 0.8)) {
    inp.act = { type: 'pass', mate: bp.mate, lob: bp.lob };
  }
}

// ---- who does the human control? ---------------------------------------------------------
function setActive(G, T, p) {
  if (T.activeIdx === p.idx) return;
  var old = T.activeIdx >= 0 ? T.players[T.activeIdx] : null;
  if (old) { old.human = false; old.charge = 0; }
  T.activeIdx = p.idx; p.human = true; p.charge = 0;
  T.switchLock = G.realT + 0.35;
  emit(G, 'switch', { team: T.idx, p: p });
}
function nearestOutfield(G, T, x, y, except) {
  var best = null, bd = 1e9;
  T.players.forEach(function (p, i) {
    if (i === 0 || p === except || p.stunT > 0.2 || p.off) return;
    var d = hyp(p.x - x, p.y - y);
    if (d < bd) { bd = d; best = p; }
  });
  return best;
}
function updateActive(G) {
  for (var ti = 0; ti < 2; ti++) {
    var T = G.T[ti];
    if (!T.human) continue;
    var b = G.ball, o = b.owner, tgt = null;
    var cur = T.activeIdx >= 0 ? T.players[T.activeIdx] : null;
    if (G.phase === 'kickoff' && G.kick && G.kick.team === ti) tgt = G.kick.taker;
    else if (G.restart && G.restart.team === ti) tgt = G.restart.taker;                  // includes the keeper on a goal kick
    else if (o && o.team === T) tgt = o;                                                 // includes a keeper holding the ball
    if (tgt && !tgt.off) { setActive(G, T, tgt); continue; }
    if (!cur || cur.isGK || cur.off) {
      var first = nearestOutfield(G, T, b.x, b.y, null);
      if (first) setActive(G, T, first);
      continue;
    }
    if (T.in.switchPress) {
      var bt = nearestOutfield(G, T, b.x, b.y, cur);
      if (bt) { setActive(G, T, bt); T.manualLock = G.realT + 0.9; }
      continue;
    }
    if (!o && b.passTarget && b.passTarget.team === T && !b.passTarget.isGK && G.realT - b.passT < 3 && b.passTarget !== cur) {
      setActive(G, T, b.passTarget);
      continue;
    }
    if (G.realT > T.switchLock && G.realT > (T.manualLock || 0)) {
      var bp = ballAt(b, 0.12);
      var best = nearestOutfield(G, T, bp.x, bp.y, null);
      if (best && best !== cur && hyp(cur.x - bp.x, cur.y - bp.y) - hyp(best.x - bp.x, best.y - bp.y) > 34) setActive(G, T, best);
    }
  }
}

/* ======================================================================
   ARCADE CUP  -  canvas renderer, effects and goal-replay recorder
   ====================================================================== */
var MARG = 90, MARGX = 240;                            // stands and boards around the pitch (vertical, horizontal)
var R = {
  cvs: null, c: null, w: 0, h: 0, dpr: 1, scale: 1, stage: null, stageScale: 0, stageKey: '',
  cam: { x: PW / 2, y: PH / 2, shake: 0, punch: 0 }, zoom: 1, zoomT: 1, parts: [], flash: 0, flashCol: '#ffffff', trail: [], time: 0,
  kitHome: '#d33', kitAway: '#36c', celebT: 0, lastBall: null, cardFx: [], offFx: null
};

// a 2D context, asked for in more than one way; null only when the browser really refuses
function getCtx2d(cv) {
  var c = null;
  try { c = cv.getContext('2d'); } catch (e) {}
  if (!c) { try { c = cv.getContext('2d', { alpha: false }); } catch (e2) {} }
  return c || null;
}
var RFAIL = '';                                          // why there is no drawing surface, for the message
function watchCanvas(cv) {
  try { if (R.ro) R.ro.disconnect(); } catch (e) {}
  R.ro = null;
  if (window.ResizeObserver) { try { R.ro = new ResizeObserver(resizeRender); R.ro.observe(cv); } catch (e2) {} }
}
// makes sure the pitch canvas has a 2D context (true when it does); a canvas that refused once is swapped for a fresh one
function ensureRender() {
  if (R.c) return true;
  var cv = R.cvs || $('pitch');
  if (!cv) { RFAIL = 'the canvas is missing from the page'; return false; }
  R.cvs = cv; R.c = getCtx2d(cv);
  if (!R.c) {
    try {
      var fresh = document.createElement('canvas');
      fresh.id = cv.id; fresh.className = cv.className;
      cv.parentNode.replaceChild(fresh, cv);
      R.cvs = fresh; R.c = getCtx2d(fresh); watchCanvas(fresh);
    } catch (e3) {}
  }
  if (!R.c) { RFAIL = 'this browser would not create a 2D canvas'; return false; }
  RFAIL = ''; R.w = 0;                                   // the next resize rebuilds everything
  try { resizeRender(); } catch (e4) {}
  return true;
}
function initRender(canvas) {
  R.cvs = canvas; R.c = null;
  ensureRender();
  if (!R.wired) { R.wired = true; window.addEventListener('resize', resizeRender); }
  if (R.cvs) watchCanvas(R.cvs);
}
function computeScale() {
  var fit = Math.min(R.w / (PW + 70), R.h / (PH + 70));
  if (fit >= 0.62) return fit;
  return Math.max(fit, Math.min(0.78, R.w / 600));
}
function resizeRender() {
  if (!R.cvs) return;
  var r = R.cvs.getBoundingClientRect();
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var w = Math.max(100, Math.round(r.width)), h = Math.max(100, Math.round(r.height));
  if (w === R.w && h === R.h && dpr === R.dpr && R.cvs.width === Math.round(w * dpr)) return;
  R.w = w; R.h = h; R.dpr = dpr;
  R.cvs.width = Math.round(w * dpr); R.cvs.height = Math.round(h * dpr);
  R.scale = computeScale() * (R.zoom || 1);
  buildStage(true);
}
function setKits(home, away) {
  R.kitHome = home; R.kitAway = away;
  buildStage(true);
}

// ---- the static stage: stands, boards, grass, lines, nets ----------------------------
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}
function buildStage(force) {
  if (!R.cvs) return;
  var want = clamp(R.scale * R.dpr, 0.6, 2);
  var key = R.kitHome + R.kitAway;
  if (!force && R.stage && Math.abs(want - R.stageScale) / want < 0.25 && key === R.stageKey) return;
  var S = want > 0 ? want : 1;
  var small = document.body.classList.contains('has-touch') || Math.min(window.innerWidth || 1000, window.innerHeight || 1000) < 560;
  S = Math.min(S, Math.sqrt((small ? 1.6e6 : 5e6) / ((PW + 2 * MARGX) * (PH + 2 * MARG))));     // about 6 MB on a phone
  var cv = R.stage || document.createElement('canvas'), c = null, tries = 0;
  while (!c && tries < 4) {                              // a surface that will not fit is tried again, smaller
    cv.width = Math.max(8, Math.round((PW + 2 * MARGX) * S)); cv.height = Math.max(8, Math.round((PH + 2 * MARG) * S));
    c = getCtx2d(cv);
    if (!c) { S = S * 0.7; tries++; }
  }
  if (!c) { R.stage = null; R.stageScale = want; R.stageKey = key; return; }          // drawScene then draws a plain pitch
  c.setTransform(S, 0, 0, S, MARGX * S, MARG * S);
  var rng = mulberry32(12345);
  // dark surround
  c.fillStyle = '#080b14'; c.fillRect(-MARGX, -MARG, PW + 2 * MARGX, PH + 2 * MARG);
  // crowd
  var pal = ['#e9e9f2', '#9aa0b8', '#ffd23f', '#3a4470', '#c8ccdc', '#ff6b35'];
  function crowd(x0, y0, x1, y1, homeShare, awayShare) {
    var g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#0d1222'); g.addColorStop(1, '#161c33');
    c.fillStyle = g; c.fillRect(x0, y0, x1 - x0, y1 - y0);
    for (var y = y0 + 4; y < y1 - 2; y += 7) {
      for (var x = x0 + 3; x < x1 - 2; x += 6) {
        var u = (x - x0) / Math.max(1, x1 - x0), rv = rng(), col;
        var hs = homeShare * (1 - u) + (awayShare || 0) * u * 0;                 // blended below
        var homeW = Math.max(0, 0.5 - Math.abs(x / PW - 0.0) * 0.9), awayW = Math.max(0, 0.5 - Math.abs(x / PW - 1.0) * 0.9);
        if (rv < homeW * homeShare) col = R.kitHome;
        else if (rv < homeW * homeShare + awayW * awayShare) col = R.kitAway;
        else col = pal[(rng() * pal.length) | 0];
        c.globalAlpha = 0.55 + rng() * 0.4; c.fillStyle = col;
        c.beginPath(); c.arc(x + (rng() - 0.5) * 2.2, y + (rng() - 0.5) * 2.2, 2.2 + rng() * 0.7, 0, 6.283); c.fill();
      }
    }
    c.globalAlpha = 1;
  }
  crowd(-MARGX, -MARG, PW + MARGX, -36, 0.7, 0.7);
  crowd(-MARGX, PH + 36, PW + MARGX, PH + MARG, 0.7, 0.7);
  crowd(-MARGX, -36, -34, PH + 36, 1.0, 0.0);
  crowd(PW + 34, -36, PW + MARGX, PH + 36, 0.0, 1.0);
  // advertising boards
  var ads = ['NAME-O-MATIC 9000', 'ARCADE CUP', 'FIVE-A-SIDE', 'GOAL!', 'REAL SQUADS'], adc = ['#ff6b35', '#ffd23f', '#06ffa5', '#a855f7', '#3b82f6', '#ec4899'];
  c.font = '700 9px Nunito, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  function board(x, y, w, h, i, vertical) {
    c.fillStyle = '#0a0d18'; c.fillRect(x, y, w, h);
    c.fillStyle = adc[i % adc.length]; c.globalAlpha = 0.9;
    if (vertical) { c.fillRect(x + 1, y + 1, w - 2, h - 2); c.globalAlpha = 1; c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(-Math.PI / 2); c.fillStyle = '#0a0d18'; c.fillText(ads[i % ads.length], 0, 0); c.restore(); }
    else { c.fillRect(x + 1, y + 1, w - 2, h - 2); c.globalAlpha = 1; c.fillStyle = '#0a0d18'; c.fillText(ads[i % ads.length], x + w / 2, y + h / 2 + 0.5); }
  }
  for (var i = 0, x = -MARGX; x < PW + MARGX; i++, x += 112) { board(x, -36, 112, 13, i); board(x, PH + 23, 112, 13, i + 2); }
  for (var j = 0, y = -36; y < PH + 36; j++, y += 112) { board(-34, y, 12, Math.min(112, PH + 36 - y), j, true); board(PW + 22, y, 12, Math.min(112, PH + 36 - y), j + 3, true); }
  // grass with mowing stripes
  c.fillStyle = '#196f2f'; c.fillRect(-22, -22, PW + 44, PH + 44);
  var n = 14, sw = PW / n;
  for (var s = 0; s < n; s++) {
    c.fillStyle = s % 2 ? '#1d7a34' : '#228a3b';
    c.fillRect(s * sw, 0, sw + 0.5, PH);
  }
  var gv = c.createRadialGradient(PW / 2, PH / 2, 60, PW / 2, PH / 2, PW * 0.62);
  gv.addColorStop(0, 'rgba(255,255,255,0.05)'); gv.addColorStop(1, 'rgba(0,0,0,0.18)');
  c.fillStyle = gv; c.fillRect(-22, -22, PW + 44, PH + 44);
  // faint centre logo
  c.save(); c.globalAlpha = 0.08; c.fillStyle = '#ffffff'; c.font = '700 34px Bangers, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('ARCADE CUP', PW / 2, PH / 2); c.restore();
  // lines
  c.strokeStyle = 'rgba(255,255,255,0.88)'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.fillStyle = 'rgba(255,255,255,0.9)';
  c.strokeRect(0, 0, PW, PH);
  c.beginPath(); c.moveTo(PW / 2, 0); c.lineTo(PW / 2, PH); c.stroke();
  c.beginPath(); c.arc(PW / 2, PH / 2, 70, 0, 6.2832); c.stroke();
  c.beginPath(); c.arc(PW / 2, PH / 2, 3.5, 0, 6.2832); c.fill();
  c.strokeRect(0, BOXY0, BOXD, BOXY1 - BOXY0); c.strokeRect(PW - BOXD, BOXY0, BOXD, BOXY1 - BOXY0);
  c.strokeRect(0, SIXY0, SIXD, SIXY1 - SIXY0); c.strokeRect(PW - SIXD, SIXY0, SIXD, SIXY1 - SIXY0);
  [PSPOT, PW - PSPOT].forEach(function (px) { c.beginPath(); c.arc(px, PH / 2, 3, 0, 6.2832); c.fill(); });
  c.beginPath(); c.arc(PSPOT, PH / 2, 62, -0.95, 0.95); c.stroke();
  c.beginPath(); c.arc(PW - PSPOT, PH / 2, 62, Math.PI - 0.95, Math.PI + 0.95); c.stroke();
  [[0, 0, 0, 1.5708], [PW, 0, 1.5708, 3.1416], [PW, PH, 3.1416, 4.7124], [0, PH, 4.7124, 6.2832]].forEach(function (q) {
    c.beginPath(); c.arc(q[0], q[1], 14, q[2], q[3]); c.stroke();
  });
  // goals: nets behind the goal line, frame and posts
  [[-GOALD, 0], [PW, PW + GOALD]].forEach(function (g, gi) {
    c.fillStyle = 'rgba(6,20,12,0.62)'; c.fillRect(g[0], GY0, GOALD, GY1 - GY0);
    c.strokeStyle = 'rgba(235,240,255,0.30)'; c.lineWidth = 0.9;
    c.beginPath();
    for (var xx = g[0]; xx <= g[1] + 0.1; xx += 7) { c.moveTo(xx, GY0); c.lineTo(xx, GY1); }
    for (var yy = GY0; yy <= GY1 + 0.1; yy += 7) { c.moveTo(g[0], yy); c.lineTo(g[1], yy); }
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(g[gi === 0 ? 1 : 0], GY0); c.lineTo(g[gi === 0 ? 0 : 1], GY0); c.lineTo(g[gi === 0 ? 0 : 1], GY1); c.lineTo(g[gi === 0 ? 1 : 0], GY1); c.stroke();
  });
  POSTS.forEach(function (P) {
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.arc(P.x + 1.5, P.y + 2, POST_R, 0, 6.2832); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(P.x, P.y, POST_R, 0, 6.2832); c.fill();
    c.strokeStyle = '#b9bfd3'; c.lineWidth = 1; c.stroke();
  });
  // corner flags
  [[0, 0], [PW, 0], [PW, PH], [0, PH]].forEach(function (q) {
    c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(q[0], q[1], 3.6, 0, 6.2832); c.fill();
    c.strokeStyle = '#c0392b'; c.lineWidth = 1.2; c.beginPath(); c.arc(q[0], q[1], 3.6, 0, 6.2832); c.stroke();
  });
  R.stage = cv; R.stageScale = S; R.stageKey = key;
}

// ---- camera -------------------------------------------------------------------------------
// rebuild the static stage for a given zoom, so a close-up stays sharp
function stageFor(zoom) {
  var keep = R.scale;
  R.scale = computeScale() * zoom;
  buildStage(true);
  R.scale = keep;
}
function updateCam(dt, fx, fy, snap) {
  R.zoom += (R.zoomT - R.zoom) * (snap ? 1 : 1 - Math.exp(-3 * dt));
  var cam = R.cam, s = R.scale = computeScale() * R.zoom;
  var vw = R.w / s, vh = R.h / s;
  var tx, ty;
  var mg = R.zoomT > 1.1 ? 92 : 26;                    // a close-up (penalties) may look past the goal line
  if (vw >= PW + 40) tx = PW / 2; else tx = clamp(fx, vw / 2 - mg, PW + mg - vw / 2);
  if (vh >= PH + 40) ty = PH / 2; else ty = clamp(fy, vh / 2 - mg, PH + mg - vh / 2);
  if (snap) { cam.x = tx; cam.y = ty; }
  else {
    var k = 1 - Math.exp(-5.5 * dt);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  }
  cam.shake *= Math.exp(-6 * dt); cam.punch *= Math.exp(-3.5 * dt);
}
function addShake(m) { R.cam.shake = Math.min(14, R.cam.shake + m); }

// ---- particles --------------------------------------------------------------------------------
function addPart(o) { if (R.parts.length < 420) R.parts.push(o); }
function fxBurst(x, y, n, col, spd, life, size, kind, grav) {
  for (var i = 0; i < n; i++) {
    var a = Math.random() * 6.283, v = spd * (0.35 + Math.random() * 0.75);
    addPart({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.6 + Math.random() * 0.6), max: life, size: size * (0.7 + Math.random() * 0.6),
              col: col, kind: kind || 'dot', g: grav || 0, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 12 });
  }
}
function updateParts(dt) {
  for (var i = R.parts.length - 1; i >= 0; i--) {
    var p = R.parts[i];
    p.life -= dt;
    if (p.life <= 0) { R.parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.exp(-1.6 * dt); p.vy = p.vy * Math.exp(-1.6 * dt) + p.g * dt; p.rot += p.vr * dt;
  }
  if (R.flash > 0) R.flash = Math.max(0, R.flash - dt * 1.6);
  for (i = R.cardFx.length - 1; i >= 0; i--) { R.cardFx[i].t += dt; if (R.cardFx[i].t > 2.8) R.cardFx.splice(i, 1); }
  if (R.offFx) { R.offFx.t += dt; if (R.offFx.t > 2.6) R.offFx = null; }
}
function drawParts(c) {
  for (var i = 0; i < R.parts.length; i++) {
    var p = R.parts[i], a = clamp(p.life / p.max, 0, 1);
    c.globalAlpha = p.kind === 'dust' ? a * 0.5 : a;
    c.fillStyle = p.col;
    if (p.kind === 'conf') { c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size); c.restore(); }
    else if (p.kind === 'ring') { c.strokeStyle = p.col; c.lineWidth = 2; c.beginPath(); c.arc(p.x, p.y, p.size * (1.6 - a) * 3, 0, 6.2832); c.stroke(); }
    else { c.beginPath(); c.arc(p.x, p.y, p.size * (p.kind === 'dust' ? (1.4 - a * 0.4) : 1), 0, 6.2832); c.fill(); }
  }
  c.globalAlpha = 1;
}
// reacts to engine events with sparks and shakes (sound is handled elsewhere)
function fxEvent(G, e) {
  var b = G.ball;
  if (e.type === 'kick') {
    if (e.speed > 560) { addShake(e.kind === 'shot' ? 2.2 : 0.8); fxBurst(b.x, b.y, 5, '#e9ffe9', 90, 0.35, 1.8, 'dust'); }
  } else if (e.type === 'tackle') {
    fxBurst(e.p.x, e.p.y, e.ok ? 10 : 5, '#d8e8c8', 110, 0.5, 2.4, 'dust');
    if (e.ok) addShake(2.5);
  } else if (e.type === 'slide') {
    fxBurst(e.p.x, e.p.y, 4, '#d8e8c8', 60, 0.45, 2, 'dust');
  } else if (e.type === 'post') {
    fxBurst(b.x, b.y, 8, '#ffffff', 160, 0.4, 1.6, 'dot'); addPart({ x: b.x, y: b.y, vx: 0, vy: 0, life: 0.45, max: 0.45, size: 6, col: '#ffffff', kind: 'ring', g: 0, rot: 0, vr: 0 });
    addShake(4);
  } else if (e.type === 'save') {
    fxBurst(e.gk.x, e.gk.y, 7, '#fff3a8', 120, 0.4, 2, 'dot'); addShake(2.5);
  } else if (e.type === 'goal') {
    var gx = e.rec.team === 0 ? PW : 0, col = G.T[e.rec.team].color;
    fxBurst(gx, PH / 2, 90, col, 340, 2.0, 3.2, 'conf', 120);
    fxBurst(gx, PH / 2, 70, '#ffffff', 300, 1.8, 2.8, 'conf', 120);
    fxBurst(gx, PH / 2, 40, '#ffd23f', 260, 1.6, 2.8, 'conf', 120);
    R.flash = 0.5; R.flashCol = col; R.cam.shake = 12; R.cam.punch = 1;
  } else if (e.type === 'whistle') {
    R.flash = 0.0;
  } else if (e.type === 'card') {
    var cc = e.color === 'red' ? '#ff3b3b' : '#ffd23f';
    R.cardFx.push({ x: e.x, y: e.y, col: cc, t: 0 });
    fxBurst(e.x, e.y, 12, cc, 130, 0.7, 2.2, 'dot');
  } else if (e.type === 'foul') {
    fxBurst(e.x, e.y, 8, '#ffffff', 90, 0.5, 2, 'ring');
  } else if (e.type === 'offside') {
    var ol = e.line;                                     // the line, as an x coordinate for the side that was attacking
    R.offFx = { x: e.p.team.dir > 0 ? ol : PW - ol, px: e.x, py: e.y, t: 0 };
  }
}

// ---- view models: the same drawing code serves live play and replays -----------------------------------
function viewFromMatch(G) {
  var b = G.ball, V = { ball: { x: b.x, y: b.y, z: b.z, roll: b.roll, vx: b.vx, vy: b.vy }, pl: [], T: G.T };
  for (var i = 0; i < G.all.length; i++) {
    var p = G.all[i];
    V.pl.push({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, face: p.face, run: p.run, team: p.team.idx, isGK: p.isGK, num: p.num, name: p.sname,
                tackleT: p.tackleT, tkAng: p.tkAng, diveT: p.diveT, diveDir: p.diveDir, stunT: p.stunT, celeb: p.celeb, kickAnim: p.kickAnim,
                human: p.human, hasBall: b.owner === p, st: p.st, charge: p.charge, sprinting: p.sprinting, hold: p.hold, off: !!p.off, ref: p });
  }
  return V;
}
function snapshotMatch(G) {
  var b = G.ball, a = new Float32Array(5 + 10 * 8), k = 0;
  a[k++] = b.x; a[k++] = b.y; a[k++] = b.z; a[k++] = b.roll; a[k++] = G.realT;
  for (var i = 0; i < G.all.length; i++) {
    var p = G.all[i];
    a[k++] = p.x; a[k++] = p.y; a[k++] = p.face; a[k++] = p.run;
    a[k++] = (p.tackleT > 0 ? 1 : 0) | (p.diveT > 0 ? 2 : 0) | (p.stunT > 0 ? 4 : 0) | (p.celeb > 0 ? 8 : 0) | (p.kickAnim > 0 ? 16 : 0) | (b.owner === p ? 32 : 0) | (p.sprinting ? 64 : 0) | (p.off ? 128 : 0);
    a[k++] = p.tkAng; a[k++] = p.diveDir; a[k++] = hyp(p.vx, p.vy);
  }
  return a;
}
function viewFromSnap(G, A, B, f) {
  function L(i) { return A[i] + (B[i] - A[i]) * f; }
  var V = { ball: { x: L(0), y: L(1), z: L(2), roll: L(3), vx: 0, vy: 0 }, pl: [], T: G.T };
  for (var i = 0; i < 10; i++) {
    var o = 5 + i * 8, p = G.all[i], fl = A[o + 4] | 0;
    var fa = A[o + 2], fb = B[o + 2], dfa = angDiff(fb, fa);
    V.pl.push({ x: L(o), y: L(o + 1), vx: 0, vy: 0, face: fa + dfa * f, run: L(o + 3), team: p.team.idx, isGK: p.isGK, num: p.num, name: p.sname,
                tackleT: (fl & 1) ? 0.15 : 0, tkAng: A[o + 5], diveT: (fl & 2) ? 0.2 : 0, diveDir: A[o + 6], stunT: (fl & 4) ? 0.2 : 0, celeb: (fl & 8) ? 1 : 0,
                kickAnim: (fl & 16) ? 0.1 : 0, human: false, hasBall: !!(fl & 32), st: 1, charge: 0, sprinting: !!(fl & 64), hold: false, off: !!(fl & 128), speed: L(o + 7), ref: p });
  }
  return V;
}

// ---- drawing the actors ----------------------------------------------------------------------------------
var SKIN = ['#f1c9a0', '#e0ac7e', '#c68a5c', '#8d5a3a', '#6b4128', '#f6d7b8'];
var HAIR = ['#1b1412', '#3a2616', '#6a4423', '#c8a15a', '#101010', '#7a2d1a'];
function drawPlayer(c, v, T, t) {
  var col = v.isGK ? T.gkColor : T.color;
  var dark = shade(col, -0.45), mid = shade(col, -0.18), light = shade(col, 0.28);
  var h = hashStr(v.name + v.num), skin = SKIN[h % SKIN.length], hair = HAIR[(h >> 3) % HAIR.length];
  var speed = v.speed != null ? v.speed : hyp(v.vx || 0, v.vy || 0);
  var sp = Math.min(1, speed / 210);
  var swing = Math.sin(v.run * 6.2832) * 5.2 * sp;
  var lum = lumOf(col), outline = lum < 0.22 ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.5)';
  c.save();
  c.translate(v.x, v.y);
  var pulse = 1;
  if (v.celeb > 0) { pulse = 1 + 0.1 * Math.abs(Math.sin(t * 13 + v.num)); }
  if (v.stunT > 0 && v.tackleT <= 0) { c.globalAlpha = 0.7 + 0.3 * Math.sin(t * 40); }
  if (v.tackleT > 0) {                                  // sliding tackle: body stretched along the slide
    c.rotate(v.tkAng);
    c.fillStyle = '#0d0d14'; c.beginPath(); c.ellipse(15, -4, 7, 3, 0, 0, 6.2832); c.ellipse(15, 4, 7, 3, 0, 0, 6.2832); c.fill();
    c.fillStyle = col; c.strokeStyle = outline; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(0, 0, 12, 9, 0, 0, 6.2832); c.fill(); c.stroke();
    c.fillStyle = hair; c.beginPath(); c.arc(-1, 0, 5.6, 0, 6.2832); c.fill();
    c.restore(); return;
  }
  if (v.diveT > 0) {                                    // keeper's dive: stretched sideways, gloves out
    var dd = v.diveDir >= 0 ? 1 : -1;
    c.rotate(dd > 0 ? Math.PI : 0);                    // the keeper stretches along the goal line, gloves leading
    c.fillStyle = col; c.strokeStyle = outline; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(0, 0, 9, 17, 0, 0, 6.2832); c.fill(); c.stroke();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(-4, -19, 3.4, 0, 6.2832); c.arc(4, -19, 3.4, 0, 6.2832); c.fill();
    c.fillStyle = hair; c.beginPath(); c.arc(0, -9, 5.6, 0, 6.2832); c.fill();
    c.restore(); return;
  }
  c.rotate(v.face);
  c.scale(pulse, pulse);
  // feet
  c.fillStyle = '#0d0d14';
  c.beginPath(); c.ellipse(swing + (v.kickAnim > 0 ? 7 : 0), -4.6, 5.2, 3.2, 0, 0, 6.2832); c.ellipse(-swing, 4.6, 5.2, 3.2, 0, 0, 6.2832); c.fill();
  // arms
  var armUp = v.celeb > 0;
  c.fillStyle = mid; c.strokeStyle = outline; c.lineWidth = 0.9;
  c.beginPath(); c.ellipse(-swing * 0.7, -12.4 - (armUp ? 3 : 0), 3.7, 5.6, 0, 0, 6.2832); c.fill(); c.stroke();
  c.beginPath(); c.ellipse(swing * 0.7, 12.4 + (armUp ? 3 : 0), 3.7, 5.6, 0, 0, 6.2832); c.fill(); c.stroke();
  if (v.isGK) { c.fillStyle = '#ffffff'; c.beginPath(); c.arc(-swing * 0.7 + 1, -17 - (armUp ? 3 : 0), 3, 0, 6.2832); c.arc(swing * 0.7 + 1, 17 + (armUp ? 3 : 0), 3, 0, 6.2832); c.fill(); }
  // shirt
  var g = c.createLinearGradient(-9, -12, 9, 12);
  g.addColorStop(0, light); g.addColorStop(0.5, col); g.addColorStop(1, dark);
  c.fillStyle = g; c.strokeStyle = outline; c.lineWidth = 1.3;
  c.beginPath(); c.ellipse(0, 0, 8.2, 12.6, 0, 0, 6.2832); c.fill(); c.stroke();
  // head
  c.fillStyle = hair; c.beginPath(); c.arc(0.5, 0, 6.2, 0, 6.2832); c.fill();
  c.fillStyle = skin; c.beginPath(); c.ellipse(2.8, 0, 3.9, 4.6, 0, 0, 6.2832); c.fill();
  c.restore();
}

function drawBall(c, B) {
  var z = B.z, r = BR * (1 + z / 150) * (R.scale < 0.72 ? 1.3 : 1);
  c.fillStyle = 'rgba(0,0,0,' + (0.32 - Math.min(0.2, z / 400)) + ')';
  c.beginPath(); c.ellipse(B.x + 1.5 + z * 0.12, B.y + 2.5 + z * 0.1, BR * (1 - Math.min(0.4, z / 220)), BR * 0.62 * (1 - Math.min(0.4, z / 220)), 0, 0, 6.2832); c.fill();
  var bx = B.x, by = B.y - z * 0.55;
  c.save(); c.translate(bx, by);
  var g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cfd3e2');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, 6.2832); c.fill();
  c.save(); c.beginPath(); c.arc(0, 0, r, 0, 6.2832); c.clip();
  c.fillStyle = '#1c1c28';
  var a0 = B.roll || 0;
  c.save(); c.rotate(a0); c.beginPath();
  for (var k = 0; k < 5; k++) { var ang = k * 1.2566; c.lineTo(Math.cos(ang) * r * 0.42, Math.sin(ang) * r * 0.42); }
  c.closePath(); c.fill();
  for (k = 0; k < 5; k++) { var an = k * 1.2566 + 0.628; c.beginPath(); c.arc(Math.cos(an) * r * 0.98, Math.sin(an) * r * 0.98, r * 0.34, 0, 6.2832); c.fill(); }
  c.restore(); c.restore();
  c.strokeStyle = 'rgba(20,20,35,0.85)'; c.lineWidth = 0.9; c.beginPath(); c.arc(0, 0, r, 0, 6.2832); c.stroke();
  c.restore();
}

// ---- one frame --------------------------------------------------------------------------------------------
// opts: {t, aim:{x,y,ang,target}, replay:bool}
// the plain pitch used when the stage picture could not be built (almost no memory): grass, lines and goals
function flatPitch(c) {
  c.fillStyle = '#080b14'; c.fillRect(-MARGX, -MARG, PW + 2 * MARGX, PH + 2 * MARG);
  c.fillStyle = '#196f2f'; c.fillRect(-22, -22, PW + 44, PH + 44);
  var n = 14, sw = PW / n, k;
  for (k = 0; k < n; k++) { c.fillStyle = k % 2 ? '#1d7a34' : '#228a3b'; c.fillRect(k * sw, 0, sw + 0.5, PH); }
  c.strokeStyle = 'rgba(255,255,255,0.88)'; c.lineWidth = 2.6; c.lineJoin = 'round';
  c.strokeRect(0, 0, PW, PH);
  c.beginPath(); c.moveTo(PW / 2, 0); c.lineTo(PW / 2, PH); c.stroke();
  c.beginPath(); c.arc(PW / 2, PH / 2, 70, 0, 6.2832); c.stroke();
  c.strokeRect(0, BOXY0, BOXD, BOXY1 - BOXY0); c.strokeRect(PW - BOXD, BOXY0, BOXD, BOXY1 - BOXY0);
  c.strokeRect(0, SIXY0, SIXD, SIXY1 - SIXY0); c.strokeRect(PW - SIXD, SIXY0, SIXD, SIXY1 - SIXY0);
  c.fillStyle = 'rgba(6,20,12,0.62)'; c.fillRect(-GOALD, GY0, GOALD, GY1 - GY0); c.fillRect(PW, GY0, GOALD, GY1 - GY0);
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2.4;
  c.strokeRect(-GOALD, GY0, GOALD, GY1 - GY0); c.strokeRect(PW, GY0, GOALD, GY1 - GY0);
}
// the browser would not give the game a canvas: say so and offer a retry, rather than failing on every frame
var NOSURF = null;
function nsClose() { var o = document.getElementById('nsOverlay'); if (o && o.parentNode) o.parentNode.removeChild(o); }
function noSurface(again) {
  if (NOSURF) return;
  NOSURF = again || function () {};
  if (M) { try { cancelAnimationFrame(M.raf); } catch (e) {} }
  nsClose();
  var o = document.createElement('div'); o.id = 'nsOverlay';
  o.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:9999;background:rgba(5,7,13,.92);display:flex;padding:14px;overflow:auto';
  o.innerHTML = '<div class="mbox"><div class="h2">The pitch could not be drawn</div><div class="note" style="margin:6px 0 10px">Your browser would not give the game a canvas to draw on (' + esc(RFAIL || 'no reason given') + ').</div>' +
    '<div class="note" style="margin:0 0 12px">Close other tabs and try again. If it keeps happening, switch off canvas-blocking or privacy add-ons for this page (in Firefox also the &quot;resist fingerprinting&quot; setting), or try another browser.</div>' +
    '<div class="row" style="justify-content:center"><button class="btn" id="nsTry">↻ Try again</button> <button class="btn alt" id="nsBack">☰ Back to menu</button></div></div>';
  document.body.appendChild(o);
  $('nsTry').onclick = function () { var f = NOSURF; NOSURF = null; nsClose(); if (ensureRender()) f(); else noSurface(f); };
  $('nsBack').onclick = function () { NOSURF = null; nsClose(); showMenu(); };
}
function drawScene(V, G, opts) {
  if (!R.c && !ensureRender()) { noSurface(function () { if (M) { M.last = 0; M.raf = requestAnimationFrame(frame); } }); return; }
  var c = R.c, cam = R.cam, s = R.scale, dpr = R.dpr, t = opts.t || 0;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#05070d'; c.fillRect(0, 0, R.cvs.width, R.cvs.height);
  var sc = s * (1 + 0.035 * cam.punch) * dpr;
  var sx = cam.shake ? (Math.random() - 0.5) * cam.shake : 0, sy = cam.shake ? (Math.random() - 0.5) * cam.shake : 0;
  c.setTransform(sc, 0, 0, sc, R.cvs.width / 2 - (cam.x - sx / s) * sc, R.cvs.height / 2 - (cam.y - sy / s) * sc);
  if (R.stage) c.drawImage(R.stage, -MARGX, -MARG, PW + 2 * MARGX, PH + 2 * MARG); else flatPitch(c);
  // crowd flash after a goal
  if (R.flash > 0) {
    c.globalAlpha = Math.min(0.5, R.flash * 0.6); c.fillStyle = R.flashCol;
    c.fillRect(-MARGX, -MARG, PW + 2 * MARGX, MARG - 30); c.fillRect(-MARGX, PH + 30, PW + 2 * MARGX, MARG - 30);
    c.fillRect(-MARGX, -MARG, MARGX - 30, PH + 2 * MARG); c.fillRect(PW + 30, -MARG, MARGX - 30, PH + 2 * MARG);
    c.globalAlpha = 1;
  }
  // shadows
  var i, p, v = V.pl;
  c.fillStyle = 'rgba(0,0,0,0.26)';
  for (i = 0; i < v.length; i++) { p = v[i]; if (p.off) continue; c.beginPath(); c.ellipse(p.x + 2, p.y + 4.5, 12.5, 8, 0, 0, 6.2832); c.fill(); }
  // markers under the active players
  if (!opts.replay) {
    for (i = 0; i < v.length; i++) {
      p = v[i];
      if (!p.human || p.off) continue;
      var tm = V.T[p.team], isP2 = tm.in && p.team === 1;
      var rc = isP2 ? '#19c3e6' : '#ffd23f';
      c.strokeStyle = rc; c.lineWidth = 2.4; c.globalAlpha = 0.9;
      c.beginPath(); c.ellipse(p.x, p.y + 1, 18, 13.5, 0, 0, 6.2832); c.stroke(); c.globalAlpha = 1;
    }
  }
  // players above the ball are drawn first
  var order = v.filter(function (q) { return !q.off; }).sort(function (a, b) { return a.y - b.y; });
  var bd = false;
  for (i = 0; i < order.length; i++) {
    p = order[i];
    if (!bd && p.y > V.ball.y) { drawBall(c, V.ball); bd = true; }
    drawPlayer(c, p, V.T[p.team], t);
  }
  if (!bd) drawBall(c, V.ball);
  if (!opts.replay) { drawOverlays(c, V, G, opts, t); drawCards(c, t); }
  if (opts.review && typeof drawReview === 'function') drawReview(c, V, G, opts, t);
  drawParts(c);
  // the ball's trail when it is fast
  c.setTransform(1, 0, 0, 1, 0, 0);
  // vignette
  var vg = c.createRadialGradient(R.cvs.width / 2, R.cvs.height / 2, Math.min(R.cvs.width, R.cvs.height) * 0.45, R.cvs.width / 2, R.cvs.height / 2, Math.max(R.cvs.width, R.cvs.height) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.38)');
  c.fillStyle = vg; c.fillRect(0, 0, R.cvs.width, R.cvs.height);
  if (opts.replay) {                                         // letterbox and tag
    var bh = Math.round(R.cvs.height * 0.07);
    c.fillStyle = 'rgba(0,0,0,0.72)'; c.fillRect(0, 0, R.cvs.width, bh); c.fillRect(0, R.cvs.height - bh, R.cvs.width, bh);
    var fs = Math.round(bh * 0.62);
    c.font = '900 ' + fs + 'px Bangers, Impact, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillStyle = (Math.floor(t * 2) % 2) ? '#ff4d6d' : '#ffffff'; c.fillText(opts.review ? '● VAR' : '● REPLAY', bh * 0.5, bh * 0.52);
  }
}

// aim line, pass target, charge ring, names, stamina: only for live play
function drawOverlays(c, V, G, opts, t) {
  var i, p, nameScale = Math.max(1, 9.5 / (R.scale * 11));
  // the offside line for the side you control, and the ten-yard circle on a free kick
  if (opts.offLine) {
    c.save(); c.strokeStyle = 'rgba(255,90,120,0.42)'; c.lineWidth = 1.6; c.setLineDash([7, 7]);
    c.beginPath(); c.moveTo(opts.offLine.x, 0); c.lineTo(opts.offLine.x, PH); c.stroke(); c.restore();
  }
  if (G.restart && G.restart.type === 'freekick' && G.phase === 'restart') {
    c.save(); c.strokeStyle = 'rgba(255,255,255,0.34)'; c.lineWidth = 1.6; c.setLineDash([4, 6]);
    c.beginPath(); c.arc(G.restart.x, G.restart.y, FK_DIST, 0, 6.2832); c.stroke(); c.restore();
  }
  if (R.offFx) {
    var of = R.offFx, oa = clamp(1 - of.t / 2.6, 0, 1);
    c.save(); c.globalAlpha = Math.min(1, oa * 1.6); c.strokeStyle = '#ff3b5c'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(of.x, 0); c.lineTo(of.x, PH); c.stroke();
    c.strokeStyle = '#ffd23f'; c.beginPath(); c.arc(of.px, of.py, 22 + Math.sin(t * 10) * 2, 0, 6.2832); c.stroke(); c.restore();
  }
  for (i = 0; i < V.pl.length; i++) {
    p = V.pl[i];
    if (!p.human) continue;
    var tm = V.T[p.team], rc = (p.team === 1 && tm.in) ? '#19c3e6' : '#ffd23f';
    // name tag
    c.save(); c.translate(p.x, p.y - 27); c.scale(nameScale, nameScale);
    c.font = '800 11px Nunito, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    var w = c.measureText(p.name).width + 12;
    c.fillStyle = 'rgba(7,7,15,0.82)'; rr(c, -w / 2, -8, w, 16, 8); c.fill();
    c.strokeStyle = rc; c.lineWidth = 1.2; c.stroke();
    c.fillStyle = '#ffffff'; c.fillText(p.name, 0, 0.5);
    c.restore();
    // stamina
    if (p.st < 0.985) {
      c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(p.x - 12, p.y + 20, 24, 3.5);
      c.fillStyle = p.st > 0.5 ? '#06ffa5' : (p.st > 0.25 ? '#ffd23f' : '#ff4d6d'); c.fillRect(p.x - 12, p.y + 20, 24 * p.st, 3.5);
    }
    // charge ring
    if (p.charge > 0.02) {
      c.lineWidth = 4; c.lineCap = 'round';
      c.strokeStyle = p.charge < 0.5 ? '#06ffa5' : (p.charge < 0.85 ? '#ffd23f' : '#ff4d6d');
      c.beginPath(); c.arc(p.x, p.y, 23, -1.5708, -1.5708 + 6.2832 * p.charge); c.stroke(); c.lineCap = 'butt';
    }
    // the keeper's clock: he may only hold the ball for so long
    if (opts.gkHold && opts.gkHold[p.team] != null && p.isGK && p.hasBall) {
      var gf = opts.gkHold[p.team], gcol = gf > 0.5 ? '#06ffa5' : (gf > 0.25 ? '#ffd23f' : '#ff4d6d');
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.45)'; c.beginPath(); c.arc(p.x, p.y, 31, 0, 6.2832); c.stroke();
      c.strokeStyle = gcol; c.beginPath(); c.arc(p.x, p.y, 31, -1.5708, -1.5708 + 6.2832 * gf); c.stroke();
    }
    // aim line and pass target
    var A = opts.aim && opts.aim[p.team];
    if (A && p.hasBall) {
      var len = 70 + 80 * p.charge;
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 2.2; c.setLineDash([5, 6]);
      c.beginPath(); c.moveTo(p.x + Math.cos(A.ang) * 20, p.y + Math.sin(A.ang) * 20); c.lineTo(p.x + Math.cos(A.ang) * (20 + len), p.y + Math.sin(A.ang) * (20 + len)); c.stroke(); c.setLineDash([]);
      var ex = p.x + Math.cos(A.ang) * (20 + len), ey = p.y + Math.sin(A.ang) * (20 + len);
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath();
      c.moveTo(ex + Math.cos(A.ang) * 7, ey + Math.sin(A.ang) * 7); c.lineTo(ex + Math.cos(A.ang + 2.4) * 6, ey + Math.sin(A.ang + 2.4) * 6); c.lineTo(ex + Math.cos(A.ang - 2.4) * 6, ey + Math.sin(A.ang - 2.4) * 6); c.fill();
      if (A.target) {
        var m = V.pl[A.target.idx + (p.team === 1 ? 5 : 0)];
        if (m) { c.strokeStyle = '#ffd23f'; c.lineWidth = 2.2; c.setLineDash([3, 4]); c.beginPath(); c.arc(m.x, m.y, 19 + Math.sin(t * 8) * 1.2, 0, 6.2832); c.stroke(); c.setLineDash([]); }
      }
    }
  }
}

function drawCards(c, t) {
  for (var i = 0; i < R.cardFx.length; i++) {
    var f = R.cardFx[i], a = f.t < 2.2 ? 1 : clamp((2.8 - f.t) / 0.6, 0, 1);
    var lift = Math.min(f.t, 0.35) * 70, sc = 1 + 0.25 * Math.max(0, 1 - f.t * 4);
    c.save(); c.translate(f.x, f.y - 30 - lift); c.rotate(-0.18); c.scale(sc, sc); c.globalAlpha = a;
    c.fillStyle = f.col; c.strokeStyle = '#ffffff'; c.lineWidth = 1.6;
    rr(c, -7, -10, 14, 20, 2.5); c.fill(); c.stroke(); c.restore();
  }
}

// ---- goal replay recorder ------------------------------------------------------------------------------------
var REC = { buf: [], max: 420, goalT: 0 };
function recReset() { REC.buf.length = 0; REC.goalT = 0; }
function recFrame(G) {
  REC.buf.push(snapshotMatch(G));
  if (REC.buf.length > REC.max) REC.buf.shift();
}
// the slice that shows the build-up and the finish (seconds of match time before and after the goal)
function recSlice(goalT, before, after) {
  var out = [];
  for (var i = 0; i < REC.buf.length; i++) {
    var tt = REC.buf[i][4];
    if (tt >= goalT - before && tt <= goalT + after) out.push(REC.buf[i]);
  }
  return out;
}
function replayView(G, frames, pos) {                        // pos is a fractional frame index
  var n = frames.length;
  var i = clamp(Math.floor(pos), 0, n - 1), j = Math.min(n - 1, i + 1), f = clamp(pos - i, 0, 1);
  return viewFromSnap(G, frames[i], frames[j], f);
}

// put every player back where he stood at match-time t (used when VAR rules a goal out)
function recRestore(G, t) {
  var best = null, bd = 1e9, i;
  for (i = 0; i < REC.buf.length; i++) { var d = Math.abs(REC.buf[i][4] - t); if (d < bd) { bd = d; best = REC.buf[i]; } }
  if (!best || bd > 1.5) return;
  G.ball.x = best[0]; G.ball.y = best[1]; G.ball.z = 0;
  for (var k = 0; k < G.all.length; k++) {
    var p = G.all[k], o = 5 + k * 8;
    if (p.off) continue;
    p.x = best[o]; p.y = best[o + 1]; p.face = best[o + 2]; p.vx = p.vy = 0;
  }
}

/* ======================================================================
   ARCADE CUP  -  sound, synthesised with WebAudio (no audio files)
   Everything is wrapped so a missing or blocked AudioContext never breaks the game.
   ====================================================================== */
var AUD = { ctx: null, master: null, noise: null, crowd: null, crowdGain: null, enabled: true, base: 0.05, lastShot: 0 };

function audInit() {
  if (AUD.ctx) { audResume(); return; }
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    var ctx = new AC();
    AUD.ctx = ctx;
    AUD.master = ctx.createGain(); AUD.master.gain.value = AUD.enabled ? 0.85 : 0;
    AUD.master.connect(ctx.destination);
    var n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    AUD.noise = buf;
    // crowd bed: looped noise, band-passed, with a slow wobble
    var src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 620; bp.Q.value = 0.45;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900;
    var g = ctx.createGain(); g.gain.value = 0.0001;
    var lfo = ctx.createOscillator(); lfo.frequency.value = 0.27;
    var lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg); lg.connect(bp.frequency); lfo.start();
    src.connect(bp); bp.connect(lp); lp.connect(g); g.connect(AUD.master); src.start();
    AUD.crowd = src; AUD.crowdGain = g;
  } catch (e) { AUD.ctx = null; }
}
function audResume() { try { if (AUD.ctx && AUD.ctx.state === 'suspended') AUD.ctx.resume(); } catch (e) {} }
function audEnable(on) {
  AUD.enabled = !!on;
  try { if (AUD.master) AUD.master.gain.setTargetAtTime(on ? 0.85 : 0, AUD.ctx.currentTime, 0.05); } catch (e) {}
}
function audOK() { return AUD.ctx && AUD.enabled && AUD.ctx.state !== 'closed'; }

function env(g, t0, a, d, peak) {
  g.gain.cancelScheduledValues(t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
}
function noiseBurst(dur, type, freq, q, peak, delay) {
  try {
    if (!audOK()) return;
    var c = AUD.ctx, s = c.createBufferSource(); s.buffer = AUD.noise;
    var f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q || 0.8;
    var g = c.createGain(); s.connect(f); f.connect(g); g.connect(AUD.master);
    var t = c.currentTime + (delay || 0);
    env(g, t, 0.004, dur, peak); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.06);
  } catch (e) {}
}
function tone(freq, dur, type, peak, delay, slideTo) {
  try {
    if (!audOK()) return;
    var c = AUD.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.connect(g); g.connect(AUD.master);
    var t = c.currentTime + (delay || 0);
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    env(g, t, 0.006, dur, peak); o.start(t); o.stop(t + dur + 0.06);
  } catch (e) {}
}

function sfxKick(power) {
  var p = clamp(power / 800, 0.2, 1);
  noiseBurst(0.07, 'lowpass', 900 + 600 * p, 0.7, 0.22 * p + 0.08);
  tone(130 + 40 * p, 0.09, 'sine', 0.3 * p + 0.1, 0, 55);
}
function sfxPass() { noiseBurst(0.05, 'lowpass', 700, 0.7, 0.12); tone(110, 0.06, 'sine', 0.14, 0, 70); }
function sfxTackle(ok) { noiseBurst(0.12, 'bandpass', 420, 0.8, ok ? 0.22 : 0.12); tone(90, 0.12, 'sine', ok ? 0.28 : 0.14, 0, 50); }
function sfxSlide() { noiseBurst(0.18, 'highpass', 2200, 0.5, 0.05); }
function sfxBounce(v) { var p = clamp(v / 300, 0.1, 1); tone(95, 0.07, 'sine', 0.12 * p, 0, 60); }
function sfxPost() { tone(1480, 0.55, 'sine', 0.22, 0); tone(2210, 0.35, 'sine', 0.12, 0); noiseBurst(0.05, 'highpass', 3000, 0.7, 0.14); }
function sfxSave() { noiseBurst(0.09, 'highpass', 1800, 0.7, 0.2); tone(120, 0.1, 'sine', 0.22, 0, 60); audCrowd(0.14, 0.25); }
function sfxNet() { noiseBurst(0.35, 'bandpass', 2600, 0.9, 0.16); }
function sfxClick() { tone(660, 0.05, 'square', 0.05, 0, 440); }
function sfxSwitch() { tone(980, 0.035, 'sine', 0.04, 0); }
function sfxBeep(hi) { tone(hi ? 1180 : 760, hi ? 0.34 : 0.14, 'square', 0.09, 0); }
function sfxWhistle(len) {
  try {
    if (!audOK()) return;
    var c = AUD.ctx, t = c.currentTime, dur = len || 0.35;
    [2740, 2980].forEach(function (fr) {
      var o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
      o.type = 'sine'; o.frequency.value = fr; l.frequency.value = 26; lg.gain.value = 70; l.connect(lg); lg.connect(o.frequency);
      o.connect(g); g.connect(AUD.master);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
      g.gain.setValueAtTime(0.11, t + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); l.start(t); o.stop(t + dur + 0.05); l.stop(t + dur + 0.05);
    });
    noiseBurst(dur, 'highpass', 3500, 0.6, 0.05);
  } catch (e) {}
}
function sfxGoal() {
  sfxNet();
  audCrowd(0.42, 3.6);
  tone(220, 0.7, 'sawtooth', 0.08, 0.05); tone(277, 0.7, 'sawtooth', 0.07, 0.05); tone(330, 0.7, 'sawtooth', 0.07, 0.05);
  tone(440, 0.55, 'sawtooth', 0.06, 0.65);
  setTimeout(function () { sfxWhistle(0.5); }, 250);
}
function sfxCheer(level) { audCrowd(level || 0.2, 1.6); }
function sfxFull() { sfxWhistle(0.35); setTimeout(function () { sfxWhistle(0.35); }, 450); setTimeout(function () { sfxWhistle(0.8); }, 950); }

// the crowd swells to `level` and drifts back to its resting volume
function audCrowd(level, sec) {
  try {
    if (!AUD.ctx || !AUD.crowdGain) return;
    var g = AUD.crowdGain.gain, t = AUD.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.linearRampToValueAtTime(level, t + 0.18);
    g.setTargetAtTime(AUD.base, t + 0.2, (sec || 1.5) / 3);
  } catch (e) {}
}
function audBase(v) {
  AUD.base = v;
  try {
    if (!AUD.ctx || !AUD.crowdGain) return;
    if (AUD.ctx.currentTime - (AUD.lastSet || 0) < 0.25) return;
    AUD.lastSet = AUD.ctx.currentTime;
    AUD.crowdGain.gain.setTargetAtTime(v, AUD.ctx.currentTime, 0.5);
  } catch (e) {}
}
function audCrowdOff() { AUD.base = 0.0001; try { if (AUD.crowdGain) AUD.crowdGain.gain.setTargetAtTime(0.0001, AUD.ctx.currentTime, 0.2); } catch (e) {} }

/* ======================================================================
   ARCADE CUP  -  menus: storage, team picker, settings, cup, records, achievements
   ====================================================================== */
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function pad2(n) { return (n < 10 ? '0' : '') + n; }

var KEY_STATS = 'nom_arcade', KEY_SET = 'nom_arcade_set', KEY_CUP = 'nom_arcade_cup';
var BUILD = { n: 4, date: '15 Nov 2026' };               // shown on the menu and in error messages; version.json carries the newest number
var UI = {
  teams: [], byId: {}, leagues: [], you: null, opp: null, focus: 'you', q: '', kind: 'all', league: '', shown: 60, tab: 'quick',
  set: { players: 1, diff: 1, len: 180, style: 0, sound: true, you: 'c:Arsenal', opp: 'c:Man City', cupPool: 'all', fx3d: true, rules: { fouls: true, offside: true, vr: true, busy: false }, speed: 1, cd: null, keys: null, lineups: {} },
  G: null, match: null, inGame: false, paused: false, touchMode: false, cup: null
};
var SET_DEFAULT = JSON.stringify(UI.set);

// ---- stats ---------------------------------------------------------------------------
function defStats() {
  return { v: 1, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, cleanSheets: 0, streak: 0, bestStreak: 0, cups: 0, cupsPlayed: 0,
           pensWon: 0, pensLost: 0, biggestWin: null, longestGoal: 0, ach: {}, recent: [], beaten: {}, saves: 0, tackles: 0, spotKicks: 0, cards: 0, varOff: 0 };
}
function loadStats() {
  var s = lsGet(KEY_STATS, null), d = defStats();
  if (s && typeof s === 'object') for (var k in d) {
    if (s[k] === undefined) continue;
    var dv = d[k], sv = s[k];
    if (dv !== null && typeof dv === 'object') { if (sv && typeof sv === 'object' && (sv instanceof Array) === (dv instanceof Array)) d[k] = sv; }
    else if (typeof dv === 'number') { if (typeof sv === 'number' && isFinite(sv)) d[k] = sv; }
    else d[k] = sv;                                       // biggestWin starts as null: any saved value
  }
  return d;
}
function saveStats(s) { lsSet(KEY_STATS, s); }

var ACH = [
  { id: 'first_win', ic: '🏁', t: 'First Win', d: 'Win a match.', chk: function (c) { return c.res === 'W'; } },
  { id: 'clean_sheet', ic: '🧤', t: 'Clean Sheet', d: 'Win without conceding a goal.', chk: function (c) { return c.res === 'W' && c.ga === 0; } },
  { id: 'hat_trick', ic: '🎩', t: 'Hat-trick Hero', d: 'Score three goals with one player in a match.', chk: function (c) { return c.hat; } },
  { id: 'rout', ic: '💥', t: 'Rout', d: 'Win by four or more goals.', chk: function (c) { return c.res === 'W' && c.gf - c.ga >= 4; } },
  { id: 'comeback', ic: '🔥', t: 'Comeback Kings', d: 'Win after trailing by two or more goals.', chk: function (c) { return c.res === 'W' && c.deficit >= 2; } },
  { id: 'cup_winner', ic: '🏆', t: 'Cup Winner', d: 'Win an Arcade Cup.', chk: function (c) { return c.cupWon; } },
  { id: 'giant_killer', ic: '🗡️', t: 'Giant Killer', d: 'Beat a team whose squad is rated 6 or more points higher.', chk: function (c) { return c.res === 'W' && c.oppR - c.myR >= 6; } },
  { id: 'early_bird', ic: '🐦', t: 'Early Bird', d: 'Score inside the first five minutes.', chk: function (c) { return c.early; } },
  { id: 'long_ranger', ic: '🎯', t: 'Long Ranger', d: 'Score from your own half or just past it.', chk: function (c) { return c.longGoal >= 430; } },
  { id: 'brick_wall', ic: '🧱', t: 'Brick Wall', d: 'Make eight saves in one match.', chk: function (c) { return c.saves >= 8; } },
  { id: 'on_a_roll', ic: '📈', t: 'On a Roll', d: 'Win five matches in a row.', chk: function (c) { return c.streak >= 5; } },
  { id: 'legend_slayer', ic: '👑', t: 'Legend Slayer', d: 'Beat the computer on Legend difficulty.', chk: function (c) { return c.res === 'W' && c.diff === 3; } },
  { id: 'nerves', ic: '🥅', t: 'Nerves of Steel', d: 'Win a cup match on penalties.', chk: function (c) { return c.penWin; } },
  { id: 'centurion', ic: '💯', t: 'Centurion', d: 'Score 50 goals in total.', chk: function (c) { return c.totalGf >= 50; } },
  { id: 'from_the_spot', ic: '🎯', t: 'Spot On', d: 'Score a penalty in a match.', chk: function (c) { return c.penGoals >= 1; } },
  { id: 'var_robbed', ic: '📺', t: 'VAR Drama', d: 'Have one of your goals ruled out by VAR.', chk: function (c) { return c.varOff >= 1; } },
  { id: 'fair_play', ic: '🤝', t: 'Fair Play', d: 'Win a match without a single card.', chk: function (c) { return c.res === 'W' && c.cards === 0 && c.rulesOn; } }
];

// sum: see makeSummary() in the match code. Returns the achievements unlocked by this result.
function applyResult(sum) {
  var S = loadStats(), gf = sum.score[0], ga = sum.score[1];
  var res = sum.winner === 0 ? 'W' : (sum.winner === 1 ? 'L' : 'D');
  S.played++; S.gf += gf; S.ga += ga;
  if (res === 'W') { S.wins++; S.streak++; if (S.streak > S.bestStreak) S.bestStreak = S.streak; }
  else { if (res === 'D') S.draws++; else S.losses++; S.streak = 0; }
  if (ga === 0 && res !== 'L') S.cleanSheets++;
  if (res === 'W') {
    var m = gf - ga;
    if (!S.biggestWin || m > S.biggestWin.m) S.biggestWin = { m: m, gf: gf, ga: ga, opp: sum.away.name };
    S.beaten[sum.away.id] = 1;
  }
  if (sum.pens) { if (sum.winner === 0) S.pensWon++; else S.pensLost++; }
  var longG = 0, early = false, perScorer = {}, hat = false;
  sum.goals.forEach(function (g) {
    if (g.team !== 0 || g.og) return;
    if (g.dist > longG) longG = g.dist;
    if (g.minute <= 5) early = true;
    perScorer[g.name] = (perScorer[g.name] || 0) + 1;
    if (perScorer[g.name] >= 3) hat = true;
  });
  if (longG > S.longestGoal) S.longestGoal = Math.round(longG);
  S.saves += sum.st[0].saves; S.tackles += sum.st[0].tackles;
  var RF = sum.ref || {}, penGoals = RF.pensScored ? RF.pensScored[0] : 0, varOff = RF.varGoalsOff ? RF.varGoalsOff[0] : 0, myCards = (sum.st[0].yellows || 0) + (sum.st[0].reds || 0);
  S.spotKicks += penGoals; S.cards += myCards; S.varOff += varOff;
  var cupWon = !!sum.cupWon;
  if (sum.mode === 'cup' && sum.cupFinished) S.cupsPlayed++;
  if (cupWon) S.cups++;
  var ctx = { res: res, gf: gf, ga: ga, hat: hat, deficit: sum.maxDeficit[0], cupWon: cupWon, oppR: sum.away.rating, myR: sum.home.rating, early: early,
              longGoal: longG, saves: sum.st[0].saves, streak: S.streak, diff: sum.diff, penWin: !!(sum.pens && sum.winner === 0 && sum.mode === 'cup'), totalGf: S.gf,
              penGoals: penGoals, varOff: varOff, cards: myCards, rulesOn: !!(sum.rules && sum.rules.fouls) };
  var fresh = [];
  ACH.forEach(function (a) {
    if (!S.ach[a.id] && a.chk(ctx)) { S.ach[a.id] = Date.now(); fresh.push(a); }
  });
  S.recent.unshift({ t: Date.now(), h: sum.home.name, a: sum.away.name, hs: gf, as: ga, pens: sum.pens ? [sum.pens.a, sum.pens.b] : null, res: res, mode: sum.mode, diff: sum.diff });
  if (S.recent.length > 14) S.recent.length = 14;
  saveStats(S);
  return fresh;
}

// ---- teams ---------------------------------------------------------------------------------
function shirtSVG(col, size) {
  var dark = shade(col, -0.4);
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true"><path d="M20 8 L8 16 L2 30 L14 36 L16 28 L16 58 L48 58 L48 28 L50 36 L62 30 L56 16 L44 8 C40 14 24 14 20 8 Z" fill="' +
    col + '" stroke="' + (lumOf(col) < 0.2 ? '#ffffff' : dark) + '" stroke-width="2.2" stroke-linejoin="round"/></svg>';
}
function initTeams() {
  UI.teams = buildTeams(window.NOMDB);
  UI.byId = {};
  var seen = {};
  UI.teams.forEach(function (t) { UI.byId[t.id] = t; if (!seen[t.league]) { seen[t.league] = 1; UI.leagues.push(t.league); } });
}
function teamBy(id, fb) { return UI.byId[id] || UI.byId[fb] || UI.teams[0]; }

function filteredTeams() {
  var q = stripAccents(UI.q.trim()), out = [];
  UI.teams.forEach(function (t) {
    if (UI.kind !== 'all' && t.kind !== UI.kind) return;
    if (UI.league && t.league !== UI.league) return;
    if (q && stripAccents(t.name + ' ' + t.league + ' ' + (t.country || '')).indexOf(q) < 0) return;
    out.push(t);
  });
  out.sort(function (a, b) { return b.rating - a.rating || a.name.localeCompare(b.name); });
  return out;
}

function renderCard(el, t, label, focus) {
  if (!t) { el.innerHTML = '<div class="tc-label">' + label + '</div><div class="tc-name" style="margin-top:44px">Pick a team</div>'; return; }
  var v = teamView(t);
  el.className = 'tcard' + (focus ? ' focus' : '');
  el.innerHTML = '<div class="tc-label">' + label + '</div><div class="tc-rate">' + v.rating + '</div><div class="tc-kit">' + shirtSVG(t.color, 56) + '</div>' +
    '<div class="tc-name">' + esc(t.emoji) + ' ' + esc(t.name) + '</div><div class="tc-meta">' + esc(t.league) + ' · ' + (v.custom ? 'your squad · ' : '') + v.real + ' real player' + (v.real === 1 ? '' : 's') + '</div>';
}
function renderVS() {
  var cup = UI.tab === 'cup';
  renderCard($('cardYou'), UI.you, cup ? 'YOUR TEAM' : 'YOU', UI.focus === 'you');
  renderCard($('cardOpp'), UI.opp, 'OPPONENT', UI.focus === 'opp');
  $('cardOpp').style.display = cup ? 'none' : '';
  document.querySelector('.vsmid').style.display = cup ? 'none' : '';
  document.querySelector('.vs').style.gridTemplateColumns = cup ? '1fr' : '';
  $('pickHint').textContent = cup ? 'Choose your team from the list. The seven opponents are drawn when you start the cup.' :
    'Tap a card, then choose a team from the list. Clubs and nations use their real squads from the database.';
}
function renderPicker() {
  var list = filteredTeams(), shown = Math.min(list.length, UI.shown), html = '';
  var sel = UI.focus === 'you' ? UI.you : UI.opp, other = UI.focus === 'you' ? UI.opp : UI.you;
  for (var i = 0; i < shown; i++) {
    var t = list[i];
    html += '<div class="trow' + (sel && sel.id === t.id ? ' sel' : (other && other.id === t.id ? ' sel2' : '')) + '" data-id="' + esc(t.id) + '"><span class="dot" style="background:' + t.color + '"></span>' +
      '<span class="nm">' + esc(t.emoji) + ' ' + esc(t.name) + ' <small>' + esc(t.league) + '</small></span><span class="rt">' + t.rating + '</span></div>';
  }
  if (!list.length) html = '<div class="note" style="padding:14px;text-align:center">No team matches that search.</div>';
  $('teamList').innerHTML = html;
  var more = $('moreBtn');
  if (list.length > shown) { more.classList.remove('hidden'); more.textContent = 'Show more (' + (list.length - shown) + ' left)'; } else more.classList.add('hidden');
}
// ---- squads: the pool of players behind every team, auto-pick, and the 5 + 3 line-up --------------------------------
function isGKdef(d) { return d.pos === 'GK' || d.cls === 'GK'; }
function clsOf(d) { return d.cls || POS_CLASS[d.pos] || 'MF'; }
function cloneDef(d) { var o = {}, k; for (k in d) o[k] = d[k]; return o; }
function byOvrDesc(a, b) { return b.ovr - a.ovr || (a.name < b.name ? -1 : 1); }
function getPool(t) {
  if (t._pool) return t._pool;
  var rng = mulberry32(hashStr('pool:' + t.id)), out = [], names = {}, cnt = { GK: 0, DF: 0, MF: 0, FW: 0 };
  function add(d) { names[d.name] = 1; out.push(d); var c = clsOf(d); cnt[c] = (cnt[c] || 0) + 1; }
  t.squad.forEach(add);
  (t.raw || []).forEach(function (p) { if (p && p.name && p.pos && !names[p.name]) add(mkReal(p)); });
  var base = t.dbRating || t.rating || 70;
  var want = { GK: 2, DF: 3, MF: 3, FW: 3 };
  ['GK', 'DF', 'MF', 'FW'].forEach(function (c) {
    while (cnt[c] < want[c]) {
      var f = mkFake(c, base - (c === 'GK' ? 8 : 5), rng, 0, 'Reserve ' + FAKE_NAME[c] + ' ' + (cnt[c] + 1));
      f.num = 0; f.reserve = true;
      add(f);
    }
  });
  t._pool = out; t._pmap = null;
  return out;
}
function poolBy(t) {
  var pool = getPool(t);                                  // first: building the pool also clears the name map
  if (!t._pmap) { t._pmap = {}; pool.forEach(function (d) { t._pmap[d.name] = d; }); }
  return t._pmap;
}
function autoSubs(t, start) {
  var used = {}, subs = [], i, have = {};
  start.forEach(function (d) { if (d) { used[d.name] = 1; have[clsOf(d)] = (have[clsOf(d)] || 0) + 1; } });
  var rest = getPool(t).filter(function (d) { return !used[d.name]; }).sort(byOvrDesc);
  var g = null;
  for (i = 0; i < rest.length; i++) if (isGKdef(rest[i])) { g = rest[i]; break; }
  if (g) subs.push(g);
  var outf = rest.filter(function (d) { return !isGKdef(d); });
  while (subs.length < 3 && outf.length) {
    var best = null, bs = -1e9;
    outf.forEach(function (d) { var sc = d.ovr + (have[clsOf(d)] ? 0 : 4); if (sc > bs) { bs = sc; best = d; } });
    subs.push(best); have[clsOf(best)] = (have[clsOf(best)] || 0) + 1; outf.splice(outf.indexOf(best), 1);
  }
  return subs;
}
// the line-up a team will really field: a saved custom one, or the default five plus the three best of the rest
function lineupFor(t) {
  var sv = UI.set.lineups && UI.set.lineups[t.id];
  if (sv && sv.s && sv.s.length === 5) {
    var m = poolBy(t), used = {}, ok = true;
    var st = sv.s.map(function (n) { var d = m[n]; if (!d || used[n]) ok = false; used[n] = 1; return d; });
    var sb = (sv.b || []).slice(0, 3).map(function (n) { var d = m[n]; if (!d || used[n]) return null; used[n] = 1; return d; }).filter(Boolean);
    if (ok) return { start: st, subs: sb, custom: true };
  }
  return { start: t.squad, subs: autoSubs(t, t.squad), custom: false };
}
function autoLineup(t, mode) {
  var pool = getPool(t), gks = pool.filter(isGKdef).sort(byOvrDesc), outf = pool.filter(function (d) { return !isGKdef(d); }).sort(byOvrDesc);
  var gk, picks = [], left, start, subs;
  if (mode === 'random') {
    shuffle(gks); shuffle(outf);
    gk = gks.length ? gks[0] : outf.shift();
    picks = outf.slice(0, 4);
    start = [gk].concat(picks);
    var rest = shuffle(pool.filter(function (d) { return start.indexOf(d) < 0; }));
    subs = rest.slice(0, 3);
    return { start: start, subs: subs };
  }
  gk = gks.length ? gks[0] : outf.shift();
  var plan = mode === 'attack' ? ['FW', 'FW', 'MF', 'DF'] : (mode === 'defence' ? ['DF', 'DF', 'MF', 'MF'] : ['DF', 'MF', 'FW', '']);
  left = outf.slice();
  plan.forEach(function (c) {
    var idx = -1, i;
    for (i = 0; i < left.length; i++) if (!c || clsOf(left[i]) === c) { idx = i; break; }
    if (idx < 0 && left.length) idx = 0;                           // none of that kind: the best who is left
    if (idx >= 0) picks.push(left.splice(idx, 1)[0]);
  });
  start = [gk].concat(picks);
  return { start: start, subs: autoSubs(t, start) };
}
function saveLineup(t, L) {
  if (!UI.set.lineups) UI.set.lineups = {};
  UI.set.lineups[t.id] = { s: L.start.map(function (d) { return d.name; }), b: L.subs.map(function (d) { return d.name; }) };
  lsSet(KEY_SET, UI.set);
}
function resetLineup(t) { if (UI.set.lineups) delete UI.set.lineups[t.id]; lsSet(KEY_SET, UI.set); }
// shirt numbers: keeper 1, outfield by role, subs from 12
function numberDefs(start, subs) {
  var used = {}, n = 12;
  function nextFree() { while (used[n]) n++; used[n] = 1; return n; }
  start[0].num = 1; used[1] = 1;
  start.slice(1).forEach(function (d) {
    var arr = NUMS[clsOf(d)] || [7], num = 0, i;
    for (i = 0; i < arr.length; i++) if (!used[arr[i]]) { num = arr[i]; break; }
    if (num) used[num] = 1; else num = nextFree();
    d.num = num;
  });
  subs.forEach(function (d) { if (isGKdef(d) && !used[13]) { used[13] = 1; d.num = 13; } else d.num = nextFree(); });
}
// the team definition handed to the match: numbered copies of the chosen five and the bench
function fieldTeam(t) {
  var L = lineupFor(t), d = {}, k;
  for (k in t) if (k !== '_pool' && k !== '_pmap' && k !== 'raw') d[k] = t[k];
  var start = L.start.map(cloneDef), subs = L.subs.map(cloneDef);
  var gk = start[0], rest = start.slice(1);
  rest.sort(function (a, b) {
    var ra = ROLE_ORDER[a.pos] != null ? ROLE_ORDER[a.pos] : 2, rb = ROLE_ORDER[b.pos] != null ? ROLE_ORDER[b.pos] : 2;
    return ra - rb || b.ovr - a.ovr;
  });
  start = [gk].concat(rest);
  numberDefs(start, subs);
  d.squad = start; d.bench = subs; d.rating = squadRating(start); d.real = realCount(start); d.custom = L.custom;
  return d;
}
function teamView(t) { var L = lineupFor(t); return { rating: squadRating(L.start), real: realCount(L.start), custom: L.custom }; }

function renderLineup() {
  var t = UI.focus === 'you' ? UI.you : UI.opp;
  if (!t) { $('lineup').innerHTML = ''; $('bench').innerHTML = ''; return; }
  $('luTitle').textContent = 'Line-up: ' + t.name;
  var ft = fieldTeam(t), h = '', hb = '';
  function row(p, tag) {
    return '<div class="lu"><span class="n">' + p.num + '</span><span class="p">' + esc(p.pos) + '</span><span class="nm">' + esc(p.name) + '</span>' +
      '<span class="bar"><i style="width:' + clamp((p.ovr - 40) * 100 / 55, 4, 100) + '%"></i></span><span class="o">' + p.ovr + '</span><span class="e" title="' + (p.est ? 'Estimated rating' : 'Database rating') + '">' + (p.est ? '~' : '') + '</span></div>';
  }
  ft.squad.forEach(function (p) { h += row(p); });
  $('lineup').innerHTML = h;
  ft.bench.forEach(function (p) { hb += row(p); });
  $('bench').innerHTML = ft.bench.length ? '<div class="lbl" style="margin:10px 0 2px">Substitutes</div><div class="lineup">' + hb + '</div>' : '<div class="note" style="margin-top:8px">No substitutes: the squad has no one else.</div>';
  var n = ft.real, note;
  if (n >= 5) note = 'All five starters come from the database.';
  else if (t.kind === 'nation') note = n + ' of 5 starters are database players matched by nationality; the rest are named stars or stand-ins with estimated ratings (~).';
  else note = 'The database lists only ' + n + ' starter' + (n === 1 ? '' : 's') + ' for this club, so the rest are stand-ins at the club\'s rating, marked ~.';
  $('luNote').textContent = (ft.custom ? 'Your own squad. ' : 'Default squad. ') + note + ' Five-a-side: a keeper plus four outfield players, and three subs you can bring on from the pause menu.';
  var rs = $('luReset'); if (rs) rs.classList.toggle('hidden', !ft.custom);
}

// ---- the squad editor ---------------------------------------------------------------------------------------------------------------------
var ED = null;
function edFind(d) {
  var i;
  for (i = 0; i < 5; i++) if (ED.start[i] === d) return { k: 's', i: i };
  for (i = 0; i < 3; i++) if (ED.subs[i] === d) return { k: 'b', i: i };
  return null;
}
function edGet(sl) { return sl.k === 's' ? ED.start[sl.i] : ED.subs[sl.i]; }
function edPut(sl, d) { if (sl.k === 's') ED.start[sl.i] = d; else ED.subs[sl.i] = d; }
function edNextEmpty() {
  var i;
  for (i = 0; i < 5; i++) if (!ED.start[i]) return { k: 's', i: i };
  for (i = 0; i < 3; i++) if (!ED.subs[i]) return { k: 'b', i: i };
  return null;
}
function edMsg(m) { var el = $('edMsg'); if (el) el.textContent = m || ''; }
function edComplete() { return ED.start.every(Boolean); }
function edPersist() { if (edComplete()) saveLineup(ED.t, { start: ED.start, subs: ED.subs.filter(Boolean) }); }
function edSlotHTML(kind, i, d) {
  var sel = ED.sel && ED.sel.k === kind && ED.sel.i === i, lab = kind === 's' ? (i === 0 ? 'GK' : 'OUT ' + i) : 'SUB ' + (i + 1);
  if (!d) return '<div class="slot empty' + (sel ? ' sel' : '') + '" data-k="' + kind + '" data-i="' + i + '"><span class="sl-l">' + lab + '</span><span class="sl-n">Empty: tap a player</span></div>';
  var warn = '';
  if (kind === 's' && i === 0 && !isGKdef(d)) warn = '<span class="warn">not a keeper</span>';
  else if (kind === 's' && i > 0 && isGKdef(d)) warn = '<span class="warn">keeper outfield</span>';
  return '<div class="slot' + (sel ? ' sel' : '') + '" data-k="' + kind + '" data-i="' + i + '"><span class="sl-l">' + lab + '</span><span class="p">' + esc(d.pos) + '</span><span class="sl-n">' + esc(d.name) + '</span>' + warn +
    '<span class="o">' + d.ovr + (d.est ? '~' : '') + '</span><button class="x" data-x="1" title="Take out" aria-label="Take out">✕</button></div>';
}
function edRenderSlots() {
  var h = '', i;
  for (i = 0; i < 5; i++) h += edSlotHTML('s', i, ED.start[i]);
  $('edStart').innerHTML = h;
  h = '';
  for (i = 0; i < 3; i++) h += edSlotHTML('b', i, ED.subs[i]);
  $('edSubs').innerHTML = h;
  var sq = ED.start.filter(Boolean), r = sq.length ? squadRating(sq) : 0, cc = { GK: 0, DF: 0, MF: 0, FW: 0 };
  sq.forEach(function (d) { cc[clsOf(d)]++; });
  $('edSub').textContent = ED.t.name + ' · starting five rated ' + (r || '–') + ' · ' + cc.GK + ' GK ' + cc.DF + ' DF ' + cc.MF + ' MF ' + cc.FW + ' FW' + (edComplete() ? '' : ' · fill all five places');
  var ad = $('edAuto'); if (ad) ad.classList.toggle('dim', false);
}
function edRenderPool() {
  var q = stripAccents(ED.q.trim()), list = getPool(ED.t).filter(function (d) {
    if (ED.cls !== 'all' && clsOf(d) !== ED.cls) return false;
    return !q || stripAccents(d.name + ' ' + d.pos).indexOf(q) >= 0;
  }).sort(byOvrDesc);
  var shown = Math.min(list.length, ED.shown), h = '', i;
  for (i = 0; i < shown; i++) {
    var d = list[i], at = edFind(d);
    h += '<div class="trow ed' + (at ? (at.k === 's' ? ' sel' : ' sel2') : '') + '" data-n="' + esc(d.name) + '"><span class="p">' + esc(d.pos) + '</span><span class="nm">' + esc(d.name) +
      (d.reserve ? ' <small>reserve</small>' : '') + '</span><span class="mini">' + d.pac + ' ' + d.sho + ' ' + d.pas + ' ' + d.dri + ' ' + d.def + ' ' + d.phy + '</span><span class="rt">' + d.ovr + (d.est ? '~' : '') + '</span>' +
      '<span class="tag">' + (at ? (at.k === 's' ? 'XI' : 'SUB') : '') + '</span></div>';
  }
  if (!list.length) h = '<div class="note" style="padding:14px;text-align:center">Nobody matches that.</div>';
  $('edPool').innerHTML = h;
  var more = $('edMore');
  if (list.length > shown) { more.classList.remove('hidden'); more.textContent = 'Show more (' + (list.length - shown) + ' left)'; } else more.classList.add('hidden');
}
function edRefresh() { edRenderSlots(); edRenderPool(); }
function edPlace(d) {
  var at = edFind(d), sel = ED.sel, i, tgt = null;
  edMsg('');
  if (sel) {
    var occ = edGet(sel);
    if (at) edPut(at, occ);                                         // he was already in the squad: the two swap places
    edPut(sel, d);
    ED.sel = edNextEmpty();
  } else if (at) {
    edPut(at, null);                                                // tapped with nothing selected: take him out
  } else {
    if (isGKdef(d) && !ED.start[0]) tgt = { k: 's', i: 0 };
    for (i = 1; i < 5 && !tgt; i++) if (!ED.start[i]) tgt = { k: 's', i: i };
    for (i = 0; i < 3 && !tgt; i++) if (!ED.subs[i]) tgt = { k: 'b', i: i };
    if (!tgt) { edMsg('The squad is full. Tap a place first, then tap the player to swap him in.'); return; }
    edPut(tgt, d);
  }
  edPersist(); edRefresh();
}
function edAuto(mode) {
  var t = ED.t, L;
  ED.sel = null; edMsg('');
  if (mode === 'clear') { ED.start = [null, null, null, null, null]; ED.subs = [null, null, null]; edRefresh(); return; }
  if (mode === 'default') { resetLineup(t); L = lineupFor(t); }
  else L = autoLineup(t, mode);
  ED.start = L.start.slice(); ED.subs = [L.subs[0] || null, L.subs[1] || null, L.subs[2] || null];
  if (mode !== 'default') saveLineup(t, { start: ED.start, subs: ED.subs.filter(Boolean) });
  edRefresh();
}
function edFill() {                                                 // fill any empty starting place with the best player not yet used
  var used = {}, rest;
  ED.start.concat(ED.subs).forEach(function (d) { if (d) used[d.name] = 1; });
  rest = getPool(ED.t).filter(function (d) { return !used[d.name]; }).sort(byOvrDesc);
  var gkRest = rest.filter(isGKdef), outRest = rest.filter(function (d) { return !isGKdef(d); });
  if (!ED.start[0]) { var g = gkRest.shift() || outRest.shift(); if (g) ED.start[0] = g; }
  for (var i = 1; i < 5; i++) if (!ED.start[i]) { var o = outRest.shift() || gkRest.shift(); if (o) ED.start[i] = o; }
}
function edClose() {
  if (!ED) return;
  if (!edComplete()) edFill();
  if (edComplete()) saveLineup(ED.t, { start: ED.start, subs: ED.subs.filter(Boolean) });
  ED = null;
  var el = $('sqEd'); el.classList.add('hidden'); el.innerHTML = '';
  document.body.style.overflow = '';
  renderMenu();
}
function openSquadEd(t) {
  if (!t) return;
  var L = lineupFor(t), el = $('sqEd');
  ED = { t: t, start: L.start.slice(), subs: [L.subs[0] || null, L.subs[1] || null, L.subs[2] || null], sel: null, q: '', cls: 'all', shown: 60 };
  el.innerHTML = '<div class="sqbox"><div class="sqhead"><div><div class="h2" style="margin:0">✏️ Pick your squad</div><div class="note" id="edSub"></div></div><button class="btn" id="edDone">✔ Done</button></div>' +
    '<div class="sqgrid"><div class="sqleft"><div class="lbl">Starting five <span class="note" style="font-weight:700">goalkeeper + four outfield</span></div><div class="slots" id="edStart"></div>' +
    '<div class="lbl" style="margin-top:12px">Substitutes <span class="note" style="font-weight:700">up to three, brought on from the pause menu</span></div><div class="slots" id="edSubs"></div>' +
    '<div class="lbl" style="margin-top:12px">Auto-pick</div><div class="chips" id="edAuto" style="margin-top:6px"><span class="chip" data-m="best">⚡ Best five</span><span class="chip" data-m="attack">⚔ Attacking</span><span class="chip" data-m="defence">🛡 Defensive</span>' +
    '<span class="chip" data-m="random">🎲 Random</span><span class="chip" data-m="clear">✖ Clear all</span><span class="chip" data-m="default">↺ Default</span></div><div class="note" id="edMsg" style="min-height:1.2em"></div>' +
    '<div class="note">Tap a player on the right to put him in the next free place. To choose the exact place, tap it first (it lights up), then tap the player. Tap a player already picked to take him out.</div></div>' +
    '<div class="sqright"><input class="search" id="edQ" placeholder="Search this squad…" autocomplete="off"><div class="chips" id="edCls"><span class="chip on" data-c="all">All</span><span class="chip" data-c="GK">Keepers</span><span class="chip" data-c="DF">Defenders</span>' +
    '<span class="chip" data-c="MF">Midfield</span><span class="chip" data-c="FW">Forwards</span></div><div class="mini-head"><span>POS</span><span>PLAYER</span><span>PAC SHO PAS DRI DEF PHY</span><span>OVR</span><span></span></div>' +
    '<div class="tlist" id="edPool"></div><button class="btn alt more hidden" id="edMore">Show more</button></div></div></div>';
  el.classList.remove('hidden'); el.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('edDone').onclick = edClose;
  $('edStart').onclick = $('edSubs').onclick = function (e) {
    var s = e.target.closest ? e.target.closest('.slot') : null;
    if (!s) return;
    var sl = { k: s.getAttribute('data-k'), i: parseInt(s.getAttribute('data-i'), 10) };
    if (e.target.getAttribute && e.target.getAttribute('data-x')) { edPut(sl, null); ED.sel = null; edPersist(); edRefresh(); return; }
    ED.sel = (ED.sel && ED.sel.k === sl.k && ED.sel.i === sl.i) ? null : sl;
    edMsg(''); edRefresh();
  };
  $('edPool').onclick = function (e) {
    var r = e.target.closest ? e.target.closest('.trow') : null;
    if (!r) return;
    var d = poolBy(ED.t)[r.getAttribute('data-n')];
    if (d) { edPlace(d); try { sfxClick(); } catch (er) {} }
  };
  $('edAuto').onclick = function (e) { var c = e.target.closest ? e.target.closest('.chip') : null; if (c) { edAuto(c.getAttribute('data-m')); try { sfxClick(); } catch (er) {} } };
  $('edCls').onclick = function (e) {
    var c = e.target.closest ? e.target.closest('.chip') : null;
    if (!c) return;
    ED.cls = c.getAttribute('data-c'); ED.shown = 60;
    [].forEach.call($('edCls').querySelectorAll('.chip'), function (x) { x.classList.toggle('on', x === c); });
    edRenderPool();
  };
  $('edQ').oninput = function () { ED.q = this.value; ED.shown = 60; edRenderPool(); };
  $('edMore').onclick = function () { ED.shown += 80; edRenderPool(); };
  edRefresh();
}

function wireSquad() {
  $('luEdit').addEventListener('click', function () { openSquadEd(UI.focus === 'you' ? UI.you : UI.opp); });
  $('luAuto').addEventListener('click', function () {
    var t = UI.focus === 'you' ? UI.you : UI.opp;
    if (!t) return;
    var L = autoLineup(t, $('luMode').value);
    saveLineup(t, L); renderMenu(); try { sfxClick(); } catch (e) {}
  });
  $('luReset').addEventListener('click', function () { var t = UI.focus === 'you' ? UI.you : UI.opp; if (!t) return; resetLineup(t); renderMenu(); });
  document.addEventListener('keydown', function (e) { if (ED && e.code === 'Escape') { e.preventDefault(); edClose(); } });
}

function renderSegs() {
  [['segPlayers', 'players'], ['segDiff', 'diff'], ['segLen', 'len'], ['segStyle', 'style']].forEach(function (p) {
    var el = $(p[0]);
    [].forEach.call(el.querySelectorAll('button'), function (b) { b.classList.toggle('on', String(UI.set[p[1]]) === b.getAttribute('data-v')); });
  });
  $('segDiff').style.opacity = UI.set.players === 2 ? 0.45 : 1;
  renderCD();
  var rc = $('ruleChips');
  if (rc) [].forEach.call(rc.querySelectorAll('.chip'), function (c) { c.classList.toggle('on', !!(UI.set.rules && UI.set.rules[c.getAttribute('data-r')])); });
  var vc = $('viewChips');
  if (vc) [].forEach.call(vc.querySelectorAll('.chip'), function (c) { c.classList.toggle('on', UI.set.fx3d !== false); });
}
function kbd(s) { return '<span class="kbd">' + s + '</span>'; }
/* ---- game speed, custom difficulty, rebindable controls ---------------------------------------------------- */
var SPD_MIN = 0.4, SPD_MAX = 1.6, SPD_STEPS = [0.5, 0.75, 1, 1.25, 1.5];
function spdClamp(v) { v = parseFloat(v); if (!(v > 0)) v = 1; return Math.round(clamp(v, SPD_MIN, SPD_MAX) * 20) / 20; }
function spdText(v) { return (Math.round(v * 100) / 100).toFixed(2) + '×'; }
function renderSpeed() {
  var s = $('spdSlider');
  if (!s) return;
  var v = spdClamp(UI.set.speed);
  s.value = v; $('spdVal').textContent = spdText(v);
  [].forEach.call(document.querySelectorAll('#spdChips .chip'), function (c) { c.classList.toggle('on', Math.abs(parseFloat(c.getAttribute('data-sp')) - v) < 0.001); });
}
function setSpeed(v, quiet) {
  v = spdClamp(v);
  UI.set.speed = v; lsSet(KEY_SET, UI.set);
  if (M) M.speed = v;
  renderSpeed();
  var po = $('pzSpd');
  if (po) { po.value = v; var pv = $('pzSpdO'); if (pv) pv.textContent = spdText(v); }
  var bs = $('btnSpd');
  if (bs) { bs.textContent = (Math.round(v * 100) / 100) + '×'; bs.classList.toggle('mod', Math.abs(v - 1) > 0.001); }
  if (M && !quiet) { try { toast('Game speed ' + spdText(v), 900); } catch (e) {} }
}
function cycleSpeed() {
  var v = M ? M.speed : UI.set.speed, nx = SPD_STEPS[0];
  for (var i = 0; i < SPD_STEPS.length; i++) if (SPD_STEPS[i] > v + 0.001) { nx = SPD_STEPS[i]; break; }
  setSpeed(nx);
}

// custom difficulty: every slider runs 0 (easy for you) .. 100 (hard for you) and maps onto a DIFFS field
var CD_DEF = [
  { k: 'react', t: 'Reactions',         lo: 0.80, hi: 0.06, a: 'Sluggish',  b: 'Instant' },
  { k: 'think', t: 'Decision speed',    lo: 0.30, hi: 0.04, a: 'Dithers',   b: 'Sharp' },
  { k: 'aim',   t: 'Shooting accuracy', lo: 2.40, hi: 0.25, a: 'Wild',      b: 'Clinical' },
  { k: 'pass',  t: 'Passing accuracy',  lo: 2.20, hi: 0.35, a: 'Sloppy',    b: 'Pinpoint' },
  { k: 'gk',    t: 'Goalkeeper',        lo: 0.60, hi: 1.40, a: 'Shaky',     b: 'A wall' },
  { k: 'press', t: 'Pressing',          lo: 0.30, hi: 1.80, a: 'Passive',   b: 'Relentless' },
  { k: 'spd',   t: 'Pace',              lo: 0.80, hi: 1.20, a: 'Heavy legs', b: 'Rapid' },
  { k: 'tkl',   t: 'Tackling',          lo: 0.70, hi: 1.30, a: 'Weak',      b: 'Strong' }
];
function cdFromRow(row) { var o = {}; CD_DEF.forEach(function (d) { o[d.k] = clamp(Math.round((row[d.k] - d.lo) / (d.hi - d.lo) * 100), 0, 100); }); return o; }
function cdToRow(cd) { var r = { name: 'Custom' }; CD_DEF.forEach(function (d) { var s = clamp(+cd[d.k], 0, 100); r[d.k] = d.lo + (d.hi - d.lo) * s / 100; }); return r; }
function cdClean(cd) {
  var base = cdFromRow(DIFFS[1]), o = {};
  CD_DEF.forEach(function (d) { var v = cd && typeof cd === 'object' ? parseFloat(cd[d.k]) : NaN; o[d.k] = isNaN(v) ? base[d.k] : clamp(Math.round(v), 0, 100); });
  return o;
}
function applyCustomDiff() { DIFFS[CUSTOM_DIFF] = cdToRow(UI.set.cd || cdFromRow(DIFFS[1])); }
function cdOverall(cd) { var s = 0; CD_DEF.forEach(function (d) { s += cd[d.k]; }); return Math.round(s / CD_DEF.length); }
function cdLabel(p) { return p < 18 ? 'Walkover' : p < 36 ? 'Rookie-ish' : p < 55 ? 'Pro-ish' : p < 74 ? 'World Class-ish' : p < 90 ? 'Legend-ish' : 'Impossible'; }
function cdSync() {
  CD_DEF.forEach(function (d) { var o = $('cdo_' + d.k); if (o) o.textContent = UI.set.cd[d.k] + '%'; });
  var p = cdOverall(UI.set.cd);
  $('cdOverall').textContent = '· overall ' + p + '% (' + cdLabel(p) + ')';
}
function renderCD() {
  var box = $('cdBox');
  if (!box) return;
  var on = UI.set.diff === CUSTOM_DIFF && UI.set.players !== 2;
  box.classList.toggle('hidden', !on);
  if (!on) return;
  var g = $('cdGrid');
  if (!g.firstChild) {
    g.innerHTML = CD_DEF.map(function (d) {
      return '<div class="sl"><span class="lbl">' + d.t + '</span><output id="cdo_' + d.k + '"></output><input type="range" min="0" max="100" step="1" id="cd_' + d.k +
        '" data-k="' + d.k + '" aria-label="' + d.t + '"><small><span>' + d.a + '</span><span>' + d.b + '</span></small></div>';
    }).join('');
    g.addEventListener('input', function (e) {
      var el = e.target, k = el && el.getAttribute ? el.getAttribute('data-k') : null;
      if (!k) return;
      UI.set.cd[k] = parseInt(el.value, 10) || 0; lsSet(KEY_SET, UI.set); cdSync();
    });
  }
  CD_DEF.forEach(function (d) { $('cd_' + d.k).value = UI.set.cd[d.k]; });
  cdSync();
}

// rebindable keyboard controls
var ACTS = [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ['shoot', 'Shoot / tackle'], ['pass', 'Pass'], ['lob', 'Lob / cross'], ['sprint', 'Sprint'], ['sw', 'Switch player']];
var BIND_DEFAULT = {
  solo: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], shoot: ['Space', 'KeyJ'], pass: ['KeyK', ''], lob: ['KeyL', ''], sprint: ['ShiftLeft', 'ShiftRight'], sw: ['KeyQ', ''] },
  p1:   { up: ['KeyW', ''], down: ['KeyS', ''], left: ['KeyA', ''], right: ['KeyD', ''], shoot: ['KeyF', ''], pass: ['KeyG', ''], lob: ['KeyH', ''], sprint: ['ShiftLeft', ''], sw: ['KeyQ', ''] },
  p2:   { up: ['ArrowUp', ''], down: ['ArrowDown', ''], left: ['ArrowLeft', ''], right: ['ArrowRight', ''], shoot: ['Comma', ''], pass: ['Period', ''], lob: ['Slash', ''], sprint: ['ShiftRight', ''], sw: ['Quote', ''] }
};
var BIND_RESERVED = { Escape: 1, KeyP: 1, KeyM: 1, BracketLeft: 1, BracketRight: 1, KeyU: 1, Tab: 1, ControlLeft: 1, ControlRight: 1, AltLeft: 1, AltRight: 1, MetaLeft: 1, MetaRight: 1, ContextMenu: 1, OSLeft: 1, OSRight: 1 };
for (var fk = 1; fk <= 12; fk++) BIND_RESERVED['F' + fk] = 1;
var BIND = { profile: 'solo', cap: null, msg: '', mode: -1 };
var KEY_NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', Comma: ',', Period: '.', Slash: '/', Quote: '\'', Semicolon: ';',
  Backquote: '`', Minus: '-', Equal: '=', Backslash: '\\', IntlBackslash: '\\', Enter: 'Enter', NumpadEnter: 'Num Enter', Backspace: 'Bksp', CapsLock: 'Caps', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  Insert: 'Ins', Delete: 'Del', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .' };
function keyLabel(c) {
  if (!c) return '—';
  if (KEY_NAMES[c]) return KEY_NAMES[c];
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit[0-9]$/.test(c)) return c.slice(5);
  if (/^Numpad[0-9]$/.test(c)) return 'Num ' + c.slice(6);
  return c;
}
function getBinds(prof) {
  var d = BIND_DEFAULT[prof], u = UI.set.keys && UI.set.keys[prof], out = {};
  ACTS.forEach(function (a) {
    var src = (u && u[a[0]]) ? u[a[0]] : d[a[0]];
    out[a[0]] = [String(src[0] || ''), String(src[1] || '')];
  });
  return out;
}
function keysClean(k) {
  if (!k || typeof k !== 'object') return null;
  var out = {}, any = false;
  ['solo', 'p1', 'p2'].forEach(function (pf) {
    var u = k[pf];
    if (!u || typeof u !== 'object') return;
    var o = {};
    ACTS.forEach(function (a) {
      var v = u[a[0]];
      if (v && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && !BIND_RESERVED[v[0]] && !BIND_RESERVED[v[1]] && (v[0] || v[1])) o[a[0]] = [v[0], v[1]];
    });
    out[pf] = o; any = true;
  });
  return any ? out : null;
}
function bindEdit(pf) {
  if (!UI.set.keys) UI.set.keys = {};
  UI.set.keys[pf] = getBinds(pf);
  return UI.set.keys[pf];
}
function bindProfiles(prof) { return prof === 'solo' ? ['solo'] : ['p1', 'p2']; }
function bindSet(code) {
  var cap = BIND.cap, prof = BIND.profile, act = cap.act, slot = cap.slot, msg = '', nm = '';
  var mine = bindEdit(prof);
  if (code === null) {
    if (!mine[act][1 - slot]) { BIND.msg = 'Every action needs at least one key. Press another key to replace this one.'; renderBinds(); return; }
    mine[act][slot] = '';
  } else {
    bindProfiles(prof).forEach(function (pf) {
      var bb = pf === prof ? mine : bindEdit(pf);
      ACTS.forEach(function (a) {
        for (var s = 0; s < 2; s++) {
          if (bb[a[0]][s] === code && !(pf === prof && a[0] === act && s === slot)) {
            bb[a[0]][s] = '';
            msg += keyLabel(code) + ' was taken from ' + (pf !== prof ? (pf === 'p1' ? 'Player 1 ' : 'Player 2 ') : '') + a[1] + '. ';
            if (!bb[a[0]][0] && !bb[a[0]][1]) nm += (pf !== prof ? (pf === 'p1' ? 'Player 1 ' : 'Player 2 ') : '') + a[1] + ', ';
          }
        }
      });
    });
    mine[act][slot] = code;
  }
  if (nm) msg += 'No key left for ' + nm.replace(/, $/, '') + '.';
  BIND.cap = null; BIND.msg = msg || 'Saved.';
  lsSet(KEY_SET, UI.set);
  renderBinds(); renderKeys();
}
function bindKey(e) {
  if (!BIND.cap) return;
  e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  var c = e.code;
  if (c === 'Escape') { BIND.cap = null; BIND.msg = ''; renderBinds(); return; }
  if (c === 'Backspace' || c === 'Delete') { bindSet(null); return; }
  if (!c || BIND_RESERVED[c]) { BIND.msg = 'That key is reserved (pause, mute, game speed or a browser key). Try another.'; renderBinds(); return; }
  bindSet(c);
}
function bindClick(e) {
  var t = e.target.closest ? e.target.closest('button') : null;
  if (!t) return;
  var p = t.getAttribute('data-p'), a = t.getAttribute('data-a');
  if (p) { BIND.profile = p; BIND.cap = null; BIND.msg = ''; renderBinds(); return; }
  if (a) { BIND.cap = { act: a, slot: parseInt(t.getAttribute('data-s'), 10) }; BIND.msg = 'Press the new key. Esc cancels, Backspace clears this slot.'; renderBinds(); return; }
  if (t.id === 'bindReset') { if (UI.set.keys) { delete UI.set.keys[BIND.profile]; } BIND.cap = null; BIND.msg = 'These keys are back to the defaults.'; lsSet(KEY_SET, UI.set); renderBinds(); renderKeys(); }
  else if (t.id === 'bindResetAll') { UI.set.keys = null; BIND.cap = null; BIND.msg = 'All controls are back to the defaults.'; lsSet(KEY_SET, UI.set); renderBinds(); renderKeys(); }
}
function renderBinds() {
  var box = $('bindBox');
  if (!box) return;
  if (BIND.mode !== UI.set.players) {                       // follow the player count unless the user is mid-edit
    BIND.mode = UI.set.players; BIND.cap = null;
    BIND.profile = UI.set.players === 2 ? (BIND.profile === 'p2' ? 'p2' : 'p1') : 'solo';
  }
  var prof = BIND.profile, b = getBinds(prof), h = '';
  h += '<div class="lbl" style="margin-bottom:6px">Customise controls <span class="note" style="font-weight:700">click a key, then press the new one · two keys per action</span></div>';
  h += '<div class="seg" id="bindTabs">' + [['solo', '1 Player'], ['p1', '2 Players · P1'], ['p2', '2 Players · P2']].map(function (t) {
    return '<button data-p="' + t[0] + '"' + (t[0] === prof ? ' class="on"' : '') + '>' + t[1] + '</button>';
  }).join('') + '</div><div class="bgrid">';
  ACTS.forEach(function (a) {
    var none = !b[a[0]][0] && !b[a[0]][1];
    h += '<div class="brow"><span>' + a[1] + (none ? ' <span class="unb">unbound</span>' : '') + '</span>';
    for (var s = 0; s < 2; s++) {
      var on = BIND.cap && BIND.cap.act === a[0] && BIND.cap.slot === s;
      h += '<button class="keycap' + (on ? ' cap' : '') + (!b[a[0]][s] && !on ? ' none' : '') + '" data-a="' + a[0] + '" data-s="' + s + '">' + (on ? 'press a key…' : esc(keyLabel(b[a[0]][s]))) + '</button>';
    }
    h += '</div>';
  });
  h += '</div><div class="row"><button class="btn alt" id="bindReset" style="padding:6px 12px;font-size:.74rem">Reset these keys</button><button class="btn alt" id="bindResetAll" style="padding:6px 12px;font-size:.74rem">Reset all controls</button>' +
    '<span class="note" id="bindMsg">' + esc(BIND.msg || '') + '</span></div>' +
    '<div class="note" style="margin-top:6px">Reserved: <b>P</b>/<b>Esc</b> pause, <b>M</b> mute, <b>[</b> and <b>]</b> game speed, <b>U</b> substitutions. Touch and gamepad layouts are fixed.</div>';
  box.innerHTML = h;
}
function kbs(prof, act) {
  var out = [];
  getBinds(prof)[act].forEach(function (c) { if (c) out.push(kbd(esc(keyLabel(c)))); });
  return out.length ? out.join(' / ') : '<span class="unb">unbound</span>';
}
function kl(prof, act) { var b = getBinds(prof)[act]; return esc(keyLabel(b[0] || b[1])); }
function dirsText(prof) { return kl(prof, 'up') + kl(prof, 'left') + kl(prof, 'down') + kl(prof, 'right'); }

function wireExtras() {
  $('spdSlider').addEventListener('input', function () { setSpeed(this.value, true); });
  $('spdChips').addEventListener('click', function (e) {
    var c = e.target.closest ? e.target.closest('.chip') : null;
    if (!c) return;
    setSpeed(parseFloat(c.getAttribute('data-sp')), true); try { sfxClick(); } catch (er) {}
  });
  $('cdPreset').addEventListener('change', function () {
    var i = parseInt(this.value, 10);
    if (isNaN(i) || !DIFFS[i]) return;
    UI.set.cd = cdFromRow(DIFFS[i]); lsSet(KEY_SET, UI.set); this.value = ''; renderCD();
  });
  $('cdReset').addEventListener('click', function () { UI.set.cd = cdFromRow(DIFFS[1]); lsSet(KEY_SET, UI.set); renderCD(); });
  $('bindBox').addEventListener('click', bindClick);
  document.addEventListener('keydown', bindKey, true);
  $('btnSpd').onclick = function () { cycleSpeed(); this.blur(); };
  wireSquad();
}

function renderKeys() {
  var two = UI.set.players === 2;
  var h = '', P = 'solo', S = 'sprint';
  if (!two) {
    h += '<div><b>Move</b> up ' + kbs(P, 'up') + ' · left ' + kbs(P, 'left') + ' · down ' + kbs(P, 'down') + ' · right ' + kbs(P, 'right') + '</div>';
    h += '<div><b>Shoot</b> hold ' + kbs(P, 'shoot') + ', release to strike. <b>Tackle</b> with the same key when you do not have the ball</div>';
    h += '<div><b>Pass</b> ' + kbs(P, 'pass') + ' · <b>Lob / cross</b> ' + kbs(P, 'lob') + ' · aim with the move keys</div>';
    h += '<div><b>Sprint</b> hold ' + kbs(P, S) + ' · <b>Switch player</b> ' + kbs(P, 'sw') + '</div>';
    h += '<div><b>Keeper</b>: you control him on goal kicks and after a catch. Hold ' + kbs(P, 'shoot') + ' and let go for a long punt, ' + kbs(P, 'pass') + ' to roll it out. Nobody can tackle a keeper who has the ball, and he has five seconds to let it go.</div>';
    h += '<div><b>Free kicks</b>: aim and shoot, or ' + kbs(P, 'lob') + ' to chip it over the wall. <b>Penalties</b>: pick a corner (' + (UI.set.fx3d !== false ? kbd('A') + ' left, ' + kbd('W') + ' centre, ' + kbd('D') + ' right, or the buttons' : kbd('W') + ' ' + kbd('A') + ' ' + kbd('S') + ' or the buttons') + '). <b>VAR</b>: ' + kbd('Space') + ' skips a review.</div>';
    if (UI.set.fx3d !== false) h += '<div><b>3D camera</b>: free kicks and goal kicks are shown from behind the ball. Your stick then works relative to the screen, so up is always away from the camera.</div>';
    h += '<div><b>Pause</b> ' + kbd('P') + ' or ' + kbd('Esc') + ' · <b>Sound</b> ' + kbd('M') + ' · <b>Game speed</b> ' + kbd('[') + ' slower ' + kbd(']') + ' faster · <b>Substitutions</b> ' + kbd('U') + '</div>';
    h += '<div><b>Touch</b>: stick on the left, buttons on the right. <b>Gamepad</b>: stick, A pass, B shoot, X lob, Y switch, RB sprint</div>';
  } else {
    h += '<div><b>Player 1</b> (left side, attacks right): move ' + kbs('p1', 'up') + kbs('p1', 'left') + kbs('p1', 'down') + kbs('p1', 'right') + ' · shoot ' + kbs('p1', 'shoot') + ' · pass ' + kbs('p1', 'pass') + ' · lob ' + kbs('p1', 'lob') + ' · sprint ' + kbs('p1', S) + ' · switch ' + kbs('p1', 'sw') + '</div>';
    h += '<div><b>Player 2</b> (right side, attacks left): move ' + kbs('p2', 'up') + kbs('p2', 'left') + kbs('p2', 'down') + kbs('p2', 'right') + ' · shoot ' + kbs('p2', 'shoot') + ' · pass ' + kbs('p2', 'pass') + ' · lob ' + kbs('p2', 'lob') + ' · sprint ' + kbs('p2', S) + ' · switch ' + kbs('p2', 'sw') + '</div>';
    h += '<div>Gamepads work too: the first pad drives Player 1, the second Player 2. <b>Pause</b> ' + kbd('P') + ' or ' + kbd('Esc') + ' · <b>Game speed</b> ' + kbd('[') + ' ' + kbd(']') + '</div>';
  }
  $('keysHelp').innerHTML = h;
  renderBinds();
}
function renderMenu() {
  renderVS(); renderPicker(); renderLineup(); renderSegs(); renderKeys(); renderSpeed();
  $('pQuick').classList.toggle('hidden', UI.tab !== 'quick');
  $('pCup').classList.toggle('hidden', UI.tab !== 'cup');
  $('pRec').classList.toggle('hidden', UI.tab !== 'rec');
  $('pTeams').classList.toggle('hidden', UI.tab === 'rec');
  $('tabQuick').classList.toggle('on', UI.tab === 'quick');
  $('tabCup').classList.toggle('on', UI.tab === 'cup');
  $('tabRec').classList.toggle('on', UI.tab === 'rec');
  if (UI.tab === 'cup') renderCup();
  if (UI.tab === 'rec') renderRecords();
}
function saveSettings() {
  UI.set.you = UI.you ? UI.you.id : ''; UI.set.opp = UI.opp ? UI.opp.id : '';
  lsSet(KEY_SET, UI.set);
}

// ---- cup ----------------------------------------------------------------------------------------
var ROUND_NAMES = ['Quarter-final', 'Semi-final', 'Final'];
function poolTeams(pool, user) {
  var list = UI.teams.filter(function (t) {
    if (user && t.id === user.id) return false;
    if (pool === 'top') return t.rating >= 80;
    if (pool === 'clubs') return t.kind === 'club';
    if (pool === 'nations') return t.kind === 'nation';
    if (pool.indexOf('lg:') === 0) return t.league === pool.slice(3);
    return true;
  });
  return list;
}
function mkMatch(a, b) { return { a: a, b: b, s: null, pens: null, w: null }; }
function pois(l) { var L = Math.exp(-l), k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; }
function cupSim(ta, tb) {
  var la = 3.6 * Math.exp((ta.rating - tb.rating) / 28), lb = 3.6 * Math.exp((tb.rating - ta.rating) / 28);
  var s = [pois(la), pois(lb)], pens = null, w;
  if (s[0] === s[1]) {
    var pa = 5 + (Math.random() < 0.5 ? 1 : 0), pb = 4 + (Math.random() < 0.5 ? 1 : 0);
    var fav = clamp(0.5 + (ta.rating - tb.rating) / 90, 0.3, 0.7);
    w = Math.random() < fav ? 0 : 1;
    pens = w === 0 ? [Math.max(pa, pb + 1), Math.min(pa, pb)] : [Math.min(pa, pb), Math.max(pa, pb + 1)];
  } else w = s[0] > s[1] ? 0 : 1;
  return { s: s, pens: pens, w: w };
}
function cupNew(user, pool) {
  var cands = shuffle(poolTeams(pool, user)).slice(0, 7);
  if (cands.length < 7) {
    var extra = shuffle(poolTeams('all', user).filter(function (t) { return cands.indexOf(t) < 0; }));
    while (cands.length < 7 && extra.length) cands.push(extra.shift());
  }
  var teams = shuffle([user].concat(cands));
  var cup = { user: user.id, pool: pool, round: 0, state: 'active', champion: null,
              rounds: [[mkMatch(teams[0].id, teams[1].id), mkMatch(teams[2].id, teams[3].id), mkMatch(teams[4].id, teams[5].id), mkMatch(teams[6].id, teams[7].id)],
                       [mkMatch(null, null), mkMatch(null, null)], [mkMatch(null, null)]] };
  cupSimOthers(cup, 0);
  return cup;
}
function cupWinnerId(m) { return m.w === 0 ? m.a : (m.w === 1 ? m.b : null); }
function cupSimOthers(cup, r) {
  cup.rounds[r].forEach(function (m) {
    if (m.w != null || !m.a || !m.b) return;
    if (m.a === cup.user || m.b === cup.user) return;
    var res = cupSim(teamBy(m.a), teamBy(m.b));
    m.s = res.s; m.pens = res.pens; m.w = res.w;
  });
}
function cupFill(cup, r) {                       // winners of round r feed round r+1
  if (r + 1 >= cup.rounds.length) return;
  var nxt = cup.rounds[r + 1];
  for (var i = 0; i < nxt.length; i++) {
    nxt[i].a = cupWinnerId(cup.rounds[r][i * 2]); nxt[i].b = cupWinnerId(cup.rounds[r][i * 2 + 1]);
  }
}
function cupFinishAll(cup) {                     // the user is out: play the rest of the bracket so there is a champion
  for (var r = cup.round; r < cup.rounds.length; r++) {
    if (r > cup.round) cupFill(cup, r - 1);
    cup.rounds[r].forEach(function (m) {
      if (m.w != null || !m.a || !m.b) return;
      var res = cupSim(teamBy(m.a), teamBy(m.b)); m.s = res.s; m.pens = res.pens; m.w = res.w;
    });
  }
  cup.champion = cupWinnerId(cup.rounds[2][0]);
}
function cupUserMatch(cup) {
  var r = cup.round;
  for (var i = 0; i < cup.rounds[r].length; i++) {
    var m = cup.rounds[r][i];
    if (m.w == null && (m.a === cup.user || m.b === cup.user)) return { m: m, r: r, i: i };
  }
  return null;
}
// called after the user's cup match is played. sum.winner is 0 when the user's team won.
function cupApply(cup, sum) {
  var um = cupUserMatch(cup);
  if (!um) return { finished: true, won: cup.state === 'won' };
  var m = um.m, userIsA = m.a === cup.user;
  var hs = sum.score[0], as = sum.score[1];
  m.s = userIsA ? [hs, as] : [as, hs];
  if (sum.pens) m.pens = userIsA ? [sum.pens.a, sum.pens.b] : [sum.pens.b, sum.pens.a];
  var userWon = sum.winner === 0;
  m.w = userWon ? (userIsA ? 0 : 1) : (userIsA ? 1 : 0);
  cupSimOthers(cup, um.r);
  if (!userWon) { cup.state = 'out'; cupFinishAll(cup); return { finished: true, won: false }; }
  if (um.r === 2) { cup.state = 'won'; cup.champion = cup.user; return { finished: true, won: true }; }
  cup.round = um.r + 1; cupFill(cup, um.r); cupSimOthers(cup, cup.round);
  return { finished: false, won: false };
}

function bracketMatchHTML(cup, m, r, i, isNow) {
  function row(id, idx) {
    if (!id) return '<div class="bm-row"><span class="dot" style="background:#333"></span><span class="nm" style="color:var(--muted)">TBD</span></div>';
    var t = teamBy(id), won = m.w === idx, lost = m.w != null && m.w !== idx;
    var sc = m.s ? m.s[idx] + (m.pens ? ' (' + m.pens[idx] + ')' : '') : '';
    return '<div class="bm-row' + (won ? ' w' : '') + (lost ? ' l' : '') + '"><span class="dot" style="background:' + t.color + '"></span><span class="nm">' + esc(t.emoji) + ' ' + esc(t.name) + (id === cup.user ? ' ⭐' : '') + '</span><span class="sc">' + sc + '</span></div>';
  }
  var me = m.a === cup.user || m.b === cup.user;
  return '<div class="bmatch' + (me ? ' me' : '') + (isNow ? ' now' : '') + '">' + row(m.a, 0) + row(m.b, 1) + '</div>';
}
function renderCup() {
  var sel = $('cupPool');
  if (!sel.options.length) {
    var o = [['all', 'Anyone (clubs and nations)'], ['top', 'Top teams only (rating 80+)'], ['clubs', 'Clubs only'], ['nations', 'Nations only']];
    UI.leagues.forEach(function (l) { o.push(['lg:' + l, l]); });
    sel.innerHTML = o.map(function (x) { return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>'; }).join('');
  }
  sel.value = UI.set.cupPool || 'all';
  var cup = UI.cup, box = $('cupBox');
  if (!cup) { box.classList.add('hidden'); $('cupStart').textContent = 'Start a new cup'; return; }
  box.classList.remove('hidden');
  var user = teamBy(cup.user), um = cupUserMatch(cup), h = '';
  for (var r = 0; r < 3; r++) {
    h += '<div class="bcol"><div class="bhead">' + ROUND_NAMES[r].toUpperCase() + '</div><div class="bwrap">';
    cup.rounds[r].forEach(function (m, i) { h += bracketMatchHTML(cup, m, r, i, um && um.m === m); });
    h += '</div></div>';
  }
  $('bracket').innerHTML = h;
  $('cupTitle').textContent = user.emoji + ' ' + user.name + ' in the Arcade Cup';
  var info, play = $('cupPlay');
  if (cup.state === 'won') { info = '🏆 You won the cup! Start a new one to go again.'; play.classList.add('hidden'); }
  else if (cup.state === 'out') { info = 'Knocked out. ' + (cup.champion ? teamBy(cup.champion).name + ' won the cup.' : '') + ' Start a new cup to try again.'; play.classList.add('hidden'); }
  else {
    var opp = um ? teamBy(um.m.a === cup.user ? um.m.b : um.m.a) : null;
    info = ROUND_NAMES[cup.round] + (opp ? ': ' + user.name + ' v ' + opp.name + ' (squad rating ' + user.rating + ' v ' + opp.rating + ')' : '');
    play.classList.remove('hidden'); play.textContent = '▶ Play the ' + ROUND_NAMES[cup.round].toLowerCase();
  }
  $('cupInfo').textContent = info;
  $('cupStart').textContent = cup.state === 'active' ? 'Replace with a new cup' : 'Start a new cup';
}

// ---- records ------------------------------------------------------------------------------------
function renderRecords() {
  var S = loadStats();
  var pct = S.played ? Math.round(S.wins / S.played * 100) : 0;
  var box = function (v, l) { return '<div class="stat-box"><b>' + v + '</b><small>' + l + '</small></div>'; };
  $('recStats').innerHTML = box(S.played, 'Played') + box(S.wins + '-' + S.draws + '-' + S.losses, 'W-D-L') + box(pct + '%', 'Win rate') + box(S.gf, 'Goals for') + box(S.ga, 'Goals against') +
    box(S.cleanSheets, 'Clean sheets') + box(S.bestStreak, 'Best win run') + box(S.cups, 'Cups won') + box(S.longestGoal ? S.longestGoal + 'u' : '-', 'Longest goal') +
    box(S.biggestWin ? S.biggestWin.gf + '-' + S.biggestWin.ga : '-', 'Biggest win') + box(S.saves, 'Saves made') + box(S.tackles, 'Tackles won') +
    box(S.spotKicks, 'Penalties scored') + box(S.cards, 'Cards picked up') + box(S.varOff, 'Goals ruled out');
  var n = 0, h = '';
  ACH.forEach(function (a) {
    var got = !!S.ach[a.id]; if (got) n++;
    h += '<div class="ach' + (got ? '' : ' lock') + '"><span class="ic">' + a.ic + '</span><span><b>' + esc(a.t) + '</b><small>' + esc(a.d) + '</small></span></div>';
  });
  $('recAch').innerHTML = h; $('achCount').textContent = '  ' + n + '/' + ACH.length;
  var rh = '';
  S.recent.forEach(function (r) {
    rh += '<div class="rrow"><span class="res ' + r.res + '">' + r.res + '</span><span class="m">' + esc(r.h) + ' ' + r.hs + '–' + r.as + ' ' + esc(r.a) + (r.pens ? ' <small>(pens ' + r.pens[0] + '–' + r.pens[1] + ')</small>' : '') + '</span><small>' + (r.mode === 'cup' ? 'Cup' : 'Quick') + '</small></div>';
  });
  $('recRecent').innerHTML = rh || '<div class="note">No matches yet. Win one against the computer to see it here.</div>';
}

// ---- menu wiring ----------------------------------------------------------------------------------
function pickTeam(id) {
  var t = UI.byId[id];
  if (!t) return;
  if (UI.focus === 'you') { UI.you = t; if (UI.tab === 'quick') UI.focus = 'opp'; } else UI.opp = t;
  saveSettings(); renderMenu();
  try { sfxClick(); } catch (e) {}
}
function wireMenu() {
  $('teamList').addEventListener('click', function (e) {
    var row = e.target.closest ? e.target.closest('.trow') : null;
    if (row) pickTeam(row.getAttribute('data-id'));
  });
  $('cardYou').addEventListener('click', function () { UI.focus = 'you'; renderMenu(); });
  $('cardOpp').addEventListener('click', function () { UI.focus = 'opp'; renderMenu(); });
  $('swapBtn').addEventListener('click', function () { var t = UI.you; UI.you = UI.opp; UI.opp = t; saveSettings(); renderMenu(); });
  $('q').addEventListener('input', function () { UI.q = this.value; UI.shown = 60; renderPicker(); });
  $('moreBtn').addEventListener('click', function () { UI.shown += 80; renderPicker(); });
  [].forEach.call($('chips').querySelectorAll('.chip[data-k]'), function (c) {
    c.addEventListener('click', function () {
      UI.kind = c.getAttribute('data-k'); UI.shown = 60;
      [].forEach.call($('chips').querySelectorAll('.chip[data-k]'), function (x) { x.classList.toggle('on', x === c); });
      renderPicker();
    });
  });
  var ls = $('leagueSel');
  ls.innerHTML = '<option value="">All leagues</option>' + UI.leagues.map(function (l) { return '<option value="' + esc(l) + '">' + esc(l) + '</option>'; }).join('');
  ls.addEventListener('change', function () { UI.league = this.value; UI.shown = 60; renderPicker(); });
  $('randBtn').addEventListener('click', function () {
    var list = filteredTeams();
    if (!list.length) return;
    pickTeam(pick(list).id);
  });
  var vcs = $('viewChips');
  if (vcs) vcs.addEventListener('click', function () {
    UI.set.fx3d = UI.set.fx3d === false;
    lsSet(KEY_SET, UI.set); renderSegs(); renderKeys(); try { sfxClick(); } catch (er) {}
  });
  var rcs = $('ruleChips');
  if (rcs) rcs.addEventListener('click', function (e) {
    var c = e.target.closest ? e.target.closest('.chip') : null;
    if (!c) return;
    var k = c.getAttribute('data-r');
    if (!UI.set.rules) UI.set.rules = { fouls: true, offside: true, vr: true, busy: false };
    UI.set.rules[k] = !UI.set.rules[k];
    lsSet(KEY_SET, UI.set); renderSegs(); try { sfxClick(); } catch (er) {}
  });
  [['segPlayers', 'players'], ['segDiff', 'diff'], ['segLen', 'len'], ['segStyle', 'style']].forEach(function (p) {
    $(p[0]).addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      UI.set[p[1]] = parseInt(b.getAttribute('data-v'), 10);
      lsSet(KEY_SET, UI.set); renderSegs(); renderKeys(); try { sfxClick(); } catch (er) {}
    });
  });
  [['tabQuick', 'quick'], ['tabCup', 'cup'], ['tabRec', 'rec']].forEach(function (p) {
    $(p[0]).addEventListener('click', function () {
      UI.tab = p[1]; if (p[1] === 'cup') UI.focus = 'you';
      renderMenu(); try { sfxClick(); } catch (e) {}
    });
  });
  $('startBtn').addEventListener('click', function () {
    audInit();
    if (!UI.you || !UI.opp) { $('startMsg').textContent = 'Pick a team for both sides first.'; return; }
    $('startMsg').textContent = '';
    launchMatch({ mode: 'quick', home: UI.you, away: UI.opp, players: UI.set.players, diff: UI.set.diff, lenSec: UI.set.len, formHome: UI.set.style, mustWin: false });
  });
  $('cupPool').addEventListener('change', function () { UI.set.cupPool = this.value; lsSet(KEY_SET, UI.set); });
  var armed = 0;
  $('cupStart').addEventListener('click', function () {
    audInit();
    if (!UI.you) return;
    if (UI.cup && UI.cup.state === 'active' && !armed) {
      armed = 1; this.textContent = 'Click again to replace your cup';
      var b = this; setTimeout(function () { armed = 0; renderCup(); }, 3500);
      return;
    }
    armed = 0;
    UI.cup = cupNew(UI.you, UI.set.cupPool || 'all');
    lsSet(KEY_CUP, UI.cup); renderCup(); try { sfxClick(); } catch (e) {}
  });
  $('cupPlay').addEventListener('click', function () { audInit(); cupPlayNext(); });
  var armed2 = 0;
  $('cupAbandon').addEventListener('click', function () {
    if (!armed2) { armed2 = 1; this.textContent = 'Click again to abandon'; var b = this; setTimeout(function () { armed2 = 0; b.textContent = 'Abandon cup'; }, 3000); return; }
    armed2 = 0; this.textContent = 'Abandon cup';
    UI.cup = null; try { localStorage.removeItem(KEY_CUP); } catch (e) {}
    renderCup();
  });
  var armed3 = 0;
  $('resetRec').addEventListener('click', function () {
    if (!armed3) { armed3 = 1; this.textContent = 'Click again to erase everything'; var b = this; setTimeout(function () { armed3 = 0; b.textContent = 'Reset records'; }, 3000); return; }
    armed3 = 0; this.textContent = 'Reset records';
    saveStats(defStats()); renderRecords();
  });
  wireExtras();
}

function cupPlayNext() {
  var cup = UI.cup;
  if (!cup || cup.state !== 'active') return;
  var um = cupUserMatch(cup);
  if (!um) return;
  var user = teamBy(cup.user), opp = teamBy(um.m.a === cup.user ? um.m.b : um.m.a);
  launchMatch({ mode: 'cup', home: user, away: opp, players: 1, diff: UI.set.diff, lenSec: UI.set.len, formHome: UI.set.style, mustWin: true, roundName: ROUND_NAMES[um.r] });
}

/* ======================================================================
   ARCADE CUP  -  match runtime: game loop, input, HUD, events, replays, half-time
   ====================================================================== */
var DT = 1 / 120;
var M = null;                       // the running match session; null while in the menus
var LAST_OPTS = null;               // options of the match just played (for "Rematch")
var PADS = false;                   // a gamepad has been seen
var TCH = { x: 0, y: 0, sprint: 0, shoot: 0, pass: 0, lob: 0, sw: 0, shootDown: 0, shootUp: 0, passDown: 0, lobDown: 0, swDown: 0 };

// ---- keyboard maps: key code -> action -----------------------------------------------------------
var KEYS_SOLO = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'shoot', KeyJ: 'shoot', KeyK: 'pass', KeyL: 'lob', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyQ: 'sw'
};
var KEYS_P1 = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', KeyF: 'shoot', KeyG: 'pass', KeyH: 'lob', ShiftLeft: 'sprint', KeyQ: 'sw' };
var KEYS_P2 = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Comma: 'shoot', Period: 'pass', Slash: 'lob', ShiftRight: 'sprint', Quote: 'sw' };
function buildKeymap(players) {
  var km = {};
  function add(prof, ti) {
    var b = getBinds(prof);
    ACTS.forEach(function (a) { b[a[0]].forEach(function (code) { if (code) km[code] = [ti, a[0]]; }); });
  }
  if (players === 1) add('solo', 0);
  else if (players === 2) { add('p1', 0); add('p2', 1); }
  return km;
}
function newSrc() {
  return { up: 0, down: 0, left: 0, right: 0, sprint: 0, shoot: 0, pass: 0, lob: 0, sw: 0, shootDown: 0, shootUp: 0, passDown: 0, lobDown: 0, swDown: 0 };
}
function newPrev() { return { shoot: false, pass: false, lob: false, sw: false }; }

function setSrc(ti, act, on) {
  var s = M && M.src[ti];
  if (!s) return;
  s[act] = on ? 1 : 0;
  if (act === 'shoot') s[on ? 'shootDown' : 'shootUp'] = 1;
  else if (on && (act === 'pass' || act === 'lob' || act === 'sw')) s[act + 'Down'] = 1;
}
function clearSrc() {
  if (!M) return;
  for (var i = 0; i < 2; i++) {
    var s = M.src[i];
    for (var k in s) s[k] = 0;
  }
}
function onKeyDown(e) {
  if (!M || e.ctrlKey || e.metaKey || e.altKey) return;
  var c = e.code, st = M.state;
  if (c === 'Escape' || c === 'KeyP') { if (!e.repeat) togglePause(); e.preventDefault(); return; }
  if (c === 'KeyM') { if (!e.repeat) toggleMute(); return; }
  if (c === 'KeyU') { if (!e.repeat) openSubsKey(); e.preventDefault(); return; }
  if (c === 'BracketLeft' || c === 'BracketRight') { setSpeed((M.speed || 1) + (c === 'BracketRight' ? 0.05 : -0.05)); e.preventDefault(); return; }
  if ((c === 'Space' || c === 'Enter') && !e.repeat) {
    if (st === 'intro' || st === 'count') { skipIntro(); e.preventDefault(); return; }
    if (st === 'replay') { endReplay(); e.preventDefault(); return; }
    if (st === 'var') { skipVar(); e.preventDefault(); return; }
    if (st === 'half') { resumeSecondHalf(); e.preventDefault(); return; }
  }
  if (st === 'pens') { pensKey(e); return; }
  var m = M.keymap[c];
  if (!m) return;
  e.preventDefault();
  if (e.repeat) return;
  setSrc(m[0], m[1], true);
}
function onKeyUp(e) {
  if (!M) return;
  var m = M.keymap[e.code];
  if (!m) return;
  e.preventDefault();
  setSrc(m[0], m[1], false);
}

// ---- touch controls ----------------------------------------------------------------------------------
function wireTouch() {
  var joy = $('joy'), stick = $('stick'), jid = null;
  function aim(e) {
    var r = joy.getBoundingClientRect(), rad = r.width / 2;
    var dx = e.clientX - (r.left + rad), dy = e.clientY - (r.top + rad);
    var m = hyp(dx, dy), k = m > rad ? rad / m : 1;
    dx *= k; dy *= k;
    var nx = dx / rad, ny = dy / rad, nm = hyp(nx, ny);
    if (nm < 0.14) { nx = 0; ny = 0; } else { var sc = (nm - 0.14) / 0.86 / nm; nx *= sc; ny *= sc; }
    TCH.x = nx; TCH.y = ny;
    stick.style.transform = 'translate(' + (dx * 0.58) + 'px,' + (dy * 0.58) + 'px)';
  }
  function jend(e) {
    if (e.pointerId !== jid) return;
    jid = null; TCH.x = 0; TCH.y = 0; stick.style.transform = '';
  }
  joy.addEventListener('pointerdown', function (e) {
    jid = e.pointerId;
    try { joy.setPointerCapture(e.pointerId); } catch (er) {}
    aim(e); e.preventDefault();
  });
  joy.addEventListener('pointermove', function (e) { if (e.pointerId === jid) { aim(e); e.preventDefault(); } });
  joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend); joy.addEventListener('lostpointercapture', jend);
  [['bShoot', 'shoot'], ['bPass', 'pass'], ['bLob', 'lob'], ['bSprint', 'sprint'], ['bSwitch', 'sw']].forEach(function (b) {
    var el = $(b[0]), id = null;
    function down(e) {
      id = e.pointerId;
      try { el.setPointerCapture(id); } catch (er) {}
      TCH[b[1]] = 1; el.classList.add('down');
      if (b[1] === 'shoot') TCH.shootDown = 1; else if (b[1] !== 'sprint') TCH[b[1] + 'Down'] = 1;
      e.preventDefault();
    }
    function up(e) {
      if (id === null || (e.pointerId !== undefined && e.pointerId !== id)) return;
      id = null; TCH[b[1]] = 0; el.classList.remove('down');
      if (b[1] === 'shoot') TCH.shootUp = 1;
    }
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  });
  var tc = $('touch');
  tc.addEventListener('contextmenu', function (e) { e.preventDefault(); });
}
function clearTouch() {
  TCH.x = TCH.y = TCH.sprint = TCH.shoot = TCH.pass = TCH.lob = TCH.sw = 0;
  TCH.shootDown = TCH.shootUp = TCH.passDown = TCH.lobDown = TCH.swDown = 0;
  try { $('stick').style.transform = ''; [].forEach.call(document.querySelectorAll('.tbtn'), function (b) { b.classList.remove('down'); }); } catch (e) {}
}

// ---- gamepads ------------------------------------------------------------------------------------------
function pollPads() {
  M.pad[0] = M.pad[1] = null;
  if (!PADS || !navigator.getGamepads) return;
  var pads;
  try { pads = navigator.getGamepads(); } catch (e) { return; }
  if (!pads) return;
  var k = 0;
  for (var i = 0; i < pads.length && k < 2; i++) {
    var g = pads[i];
    if (!g || !g.connected) continue;
    var x = g.axes[0] || 0, y = g.axes[1] || 0;
    if (hyp(x, y) < 0.22) { x = 0; y = 0; }
    var B = function (n) { return !!(g.buttons[n] && g.buttons[n].pressed); };
    if (B(14)) x = -1; else if (B(15)) x = 1;
    if (B(12)) y = -1; else if (B(13)) y = 1;
    M.pad[k] = { x: x, y: y, sprint: B(5) || B(7) || B(4) || B(6), shoot: B(1), pass: B(0), lob: B(2), sw: B(3) };
    if (k === 0) { var st = B(9); if (st && !M.padStart) togglePause(); M.padStart = st; }
    k++;
  }
}

function pickVec(a, b) { return hyp(a.x, a.y) >= hyp(b.x, b.y) ? a : b; }
function assembleInput() {
  for (var ti = 0; ti < 2; ti++) {
    var inp = M.ins[ti];
    if (!inp) continue;
    var s = M.src[ti], pv = M.pad[ti], tc = (ti === 0 && M.touchOn) ? TCH : null, pr = M.prev[ti];
    var v = { x: (s.right ? 1 : 0) - (s.left ? 1 : 0), y: (s.down ? 1 : 0) - (s.up ? 1 : 0) };
    var m = hyp(v.x, v.y);
    if (m > 1) { v.x /= m; v.y /= m; }
    if (pv) v = pickVec(v, pv);
    if (tc) v = pickVec(v, tc);
    var rt3 = r3InputRot();                                       // a 3D camera behind the ball: up on the stick is away from the camera
    if (rt3 && (v.x || v.y)) { var sx3 = v.x, sy3 = v.y; v.x = rt3.fx * -sy3 - rt3.fz * sx3; v.y = rt3.fz * -sy3 + rt3.fx * sx3; }
    inp.mx = v.x; inp.my = v.y;
    inp.sprint = !!(s.sprint || (pv && pv.sprint) || (tc && tc.sprint));
    var shoot = !!(s.shoot || (pv && pv.shoot) || (tc && tc.shoot));
    var pass = !!(s.pass || (pv && pv.pass) || (tc && tc.pass));
    var lob = !!(s.lob || (pv && pv.lob) || (tc && tc.lob));
    var sw = !!(s.sw || (pv && pv.sw) || (tc && tc.sw));
    inp.shootHeld = shoot;
    if (s.shootDown || (tc && tc.shootDown) || (shoot && !pr.shoot)) inp.shootPress = true;
    if (s.shootUp || (tc && tc.shootUp) || (!shoot && pr.shoot)) inp.shootRel = true;
    if (s.passDown || (tc && tc.passDown) || (pass && !pr.pass)) inp.passPress = true;
    if (s.lobDown || (tc && tc.lobDown) || (lob && !pr.lob)) inp.lobPress = true;
    if (s.swDown || (tc && tc.swDown) || (sw && !pr.sw)) inp.switchPress = true;
    pr.shoot = shoot; pr.pass = pass; pr.lob = lob; pr.sw = sw;
    s.shootDown = s.shootUp = s.passDown = s.lobDown = s.swDown = 0;
    if (tc) tc.shootDown = tc.shootUp = tc.passDown = tc.lobDown = tc.swDown = 0;
  }
}
function clearEdges() {
  for (var i = 0; i < 2; i++) {
    var inp = M.ins[i];
    if (inp) { inp.shootPress = inp.shootRel = inp.passPress = inp.lobPress = inp.switchPress = false; }
    var s = M.src[i]; s.shootDown = s.shootUp = s.passDown = s.lobDown = s.swDown = 0;
  }
  TCH.shootDown = TCH.shootUp = TCH.passDown = TCH.lobDown = TCH.swDown = 0;
}

// ---- small UI helpers ------------------------------------------------------------------------------------
function showModal(html) { var m = $('modal'); m.innerHTML = html; m.classList.remove('hidden'); m.scrollTop = 0; }
function hideModal() { var m = $('modal'); m.classList.add('hidden'); m.innerHTML = ''; }
function banner(big, sub, col, ms) {
  $('ovl').innerHTML = '<div class="banner pop"><div class="big"' + (col ? ' style="color:' + col + '"' : '') + '>' + big + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>';
  if (M) M.bannerUntil = ms ? M.t + ms / 1000 : 0;
}
function clearOvl() { $('ovl').innerHTML = ''; if (M) M.bannerUntil = 0; }
var toastH = 0;
function toast(text, ms) {
  var t = $('toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toastH); toastH = setTimeout(function () { t.classList.remove('on'); }, ms || 1500);
}
function say(html, prio) {                                       // commentary ticker; prio 2 always wins
  if (!M) return;
  if ((prio || 0) < 2 && M.t - M.sayT < 2.2 && M.sayPrio >= 1) return;
  $('ticker').innerHTML = html; M.sayT = M.t; M.sayPrio = prio || 0;
}
function dotHTML(col) { return '<span style="display:inline-block;width:.78em;height:.78em;border-radius:50%;background:' + col + ';border:2px solid #fff;vertical-align:-1px;margin-right:6px"></span>'; }
function muteIcon() { return UI.set.sound === false ? '🔇' : '🔊'; }
function updateMuteBtns() { $('navMute').textContent = muteIcon(); $('btnMute').textContent = muteIcon(); }
function toggleMute() {
  UI.set.sound = UI.set.sound === false;
  audEnable(UI.set.sound); lsSet(KEY_SET, UI.set); updateMuteBtns();
}

// ---- launching a match ------------------------------------------------------------------------------------------
function launchMatch(o) {
  try { audInit(); } catch (e) {}
  if (M) stopMatch();
  if (!ensureRender()) { noSurface(function () { launchMatch(o); }); return; }
  applyCustomDiff();
  var players = o.players, ins = [null, null];
  if (players >= 1) ins[0] = newInput();
  if (players === 2) ins[1] = newInput();
  var fr = Math.random();
  var cfg = {
    home: fieldTeam(o.home), away: fieldTeam(o.away), diff: o.diff == null ? 1 : o.diff, lenSec: o.lenSec || 180,
    formHome: o.formHome || 0, formAway: players === 2 ? (o.formHome || 0) : (fr < 0.55 ? 0 : (fr < 0.78 ? 1 : 2)),
    mustWin: !!o.mustWin, human: ins, holdForReplay: true, firstKick: Math.random() < 0.5 ? 0 : 1, rules: o.rules || UI.set.rules
  };
  var G;
  try { G = createMatch(cfg); }
  catch (err) { try { console.error(err); } catch (e2) {} alert('Could not start the match: ' + (err && err.message)); return; }
  LAST_OPTS = o;
  M = {
    G: G, o: o, mode: o.mode, players: players, ins: ins, src: [newSrc(), newSrc()], prev: [newPrev(), newPrev()], pad: [null, null], padStart: false,
    keymap: buildKeymap(players), speed: spdClamp(UI.set.speed), state: 'intro', prevState: '', stT: 0, t: 0, acc: 0, simN: 0, last: 0, raf: 0, camSnap: true, goalReal: 0,
    rp: null, rpNext: null, maxDef: [0, 0], hud: {}, bannerUntil: 0, sayT: -9, sayPrio: 0, auto: players === 0, cd: 4, crowdT: 0, possT: 0,
    touchOn: players === 1 && document.body.classList.contains('has-touch'), roundName: o.roundName || '', halfFormDone: false, pens: null, vr: null, defSnap: null, sp: null, goalDir: 1
  };
  try {
    if (UI.set.fx3d !== false) r3Load();
    clearTouch();
    R.zoomT = 1; R.zoom = 1; R.scale = computeScale();
    setKits(G.T[0].color, G.T[1].color);
    recReset(); R.parts.length = 0; R.flash = 0; R.cam.shake = 0; R.cam.punch = 0;
    $('menu').classList.add('hidden'); $('result').classList.add('hidden'); $('game').classList.remove('hidden');
    $('touch').style.display = players === 1 ? '' : 'none';
    $('skipBtn').classList.add('hidden'); hideModal(); clearOvl(); $('toast').classList.remove('on'); varTag(false);
    var pu = $('pensUI'); if (pu) { pu.classList.add('hidden'); pu.innerHTML = ''; }
    window.scrollTo(0, 0);
    resizeRender();
    updateActive(G);
    setupHUD();
    updateMuteBtns();
    setSpeed(M.speed, true);
    showIntro();
    M.last = 0;
    M.raf = requestAnimationFrame(frame);
  } catch (err) { fatal(err); }
}
function stopMatch() {
  if (!M) return;
  try { cancelAnimationFrame(M.raf); } catch (e) {}
  M = null;
  clearTouch();
  try { audCrowdOff(); } catch (e2) {}
  R.parts.length = 0; R.zoomT = 1; R.zoom = 1;
  var tt = $('toast'); if (tt) tt.classList.remove('on');
  try { varTag(false); } catch (e3) {}
  try { r3Show(false); var rt1 = $('rpTag'); if (rt1) rt1.classList.add('hidden'); } catch (e4) {}
}
function showMenu(tab) {
  stopMatch();
  hideModal(); clearOvl();
  $('game').classList.add('hidden'); $('result').classList.add('hidden'); $('menu').classList.remove('hidden');
  if (tab) UI.tab = tab;
  renderMenu();
  window.scrollTo(0, 0);
}

function setupHUD() {
  var G = M.G, h = G.cfg.home, a = G.cfg.away;
  $('hudN0').textContent = h.name; $('hudN1').textContent = a.name;
  $('hudC0').style.background = G.T[0].color; $('hudC1').style.background = G.T[1].color;
  var l0, l1;
  if (M.players === 1) { l0 = '🎮 YOU'; l1 = 'CPU · ' + DIFFS[G.diff].name.toUpperCase(); }
  else if (M.players === 2) { l0 = '🎮 PLAYER 1'; l1 = '🎮 PLAYER 2'; }
  else { l0 = 'CPU'; l1 = 'CPU'; }
  $('hudL0').textContent = l0; $('hudL1').textContent = l1;
  $('possA').style.background = G.T[0].color; $('possB').style.background = G.T[1].color;
  $('possA').style.width = '50%'; $('possB').style.width = '50%';
  $('hudS0').textContent = '0'; $('hudS1').textContent = '0'; $('hudClock').textContent = "1'"; $('hudHalf').textContent = '1ST HALF';
  $('ticker').innerHTML = '';
  M.hud = { s0: 0, s1: 0, clk: "1'", half: '1ST HALF' };
}

function controlsHint() {
  if (M.players === 0) return 'Watching the CPU play itself. Press <b>P</b> or <b>Esc</b> to pause and leave.';
  if (M.players === 2) return '<b>P1</b> ' + dirsText('p1') + ' · ' + kl('p1', 'shoot') + ' shoot · ' + kl('p1', 'pass') + ' pass · ' + kl('p1', 'lob') + ' lob &nbsp;|&nbsp; <b>P2</b> ' + dirsText('p2') + ' · ' + kl('p2', 'shoot') + ' shoot · ' + kl('p2', 'pass') + ' pass · ' + kl('p2', 'lob') + ' lob';
  if (M.touchOn) return 'Stick to move · hold <b>SHOOT</b> then let go · tap <b>PASS</b> · <b>SWAP</b> changes player';
  return dirsText('solo') + ' move · hold <b>' + kl('solo', 'shoot') + '</b> to shoot · <b>' + kl('solo', 'pass') + '</b> pass · <b>' + kl('solo', 'lob') + '</b> lob · <b>' + kl('solo', 'sprint') + '</b> sprint · <b>' + kl('solo', 'sw') + '</b> switch';
}
function keyFor(team, act) {                                    // the name of the button for an action, for the hints
  if (M.touchOn && team === 0) return act.toUpperCase();
  var prof = M.players === 2 ? (team === 0 ? 'p1' : 'p2') : 'solo', b = getBinds(prof)[act];
  return esc(keyLabel(b[0] || b[1]));
}

function showIntro() {
  var G = M.G, h = G.cfg.home, a = G.cfg.away, sub = [];
  if (M.roundName) sub.push(M.roundName);
  if (M.players === 1) sub.push(DIFFS[G.diff].name);
  sub.push(Math.round(G.lenSec / 60 * 10) / 10 + ' min');
  $('ovl').innerHTML = '<div class="banner pop up"><div class="intro"><div class="t">' + shirtSVG(G.T[0].color, 84) + esc(h.name) + '</div><div class="v">VS</div><div class="t">' +
    shirtSVG(G.T[1].color, 84) + esc(a.name) + '</div></div><div class="sub">' + esc(sub.join(' · ')) + '</div></div>';
  say(controlsHint(), 0);
}
function skipIntro() { if (M && (M.state === 'intro' || M.state === 'count')) goPlay(); }
function goPlay() {
  M.state = 'play'; M.stT = 0; M.acc = 0;
  M.G.kick.wait = Math.min(M.G.kick.wait, 0.4);
  clearOvl();
  sfxBeep(true);
  audCrowd(0.12, 1.6);
}

// ---- the frame loop --------------------------------------------------------------------------------------------------
function frame(ts) {
  if (!M) return;
  M.raf = requestAnimationFrame(frame);
  if (!M.last) M.last = ts;
  var dt = Math.min(0.05, Math.max(0, (ts - M.last) / 1000));
  M.last = ts;
  M.t += dt; M.stT += dt;
  var st = M.state;
  try {
    pollPads();
    if (st === 'play') { assembleInput(); stepSim(dt * (M.speed || 1)); }
    else {
      clearEdges();
      if (st === 'intro') { if (M.stT > 2.1) { M.state = 'count'; M.stT = 0; M.cd = 4; } }
      else if (st === 'count') {
        var n = 3 - Math.floor(M.stT / 0.7);
        if (n !== M.cd) {
          M.cd = n;
          if (n <= 0) goPlay();
          else { $('ovl').innerHTML = '<div class="cd tick">' + n + '</div>'; sfxBeep(false); }
        }
      }
      else if (st === 'replay') updateReplay(dt);
      else if (st === 'var') updateVar(dt);
      else if (st === 'half') { if (M.auto && M.stT > 6) resumeSecondHalf(); }
      else if (st === 'ft') { if (M.stT > 2.3) { var G0 = M.G; if (G0.result && G0.result.needShootout) startPens(); else finishGame(null); } }
      else if (st === 'pens') pensFrame(dt);
    }
    if (!M) return;
    render(dt);
    updateHUD(dt);
  } catch (err) { fatal(err); }
}

function stepSim(dt) {
  var G = M.G;
  M.acc += dt;
  var n = 0;
  while (M.acc >= DT && n < 12) {
    stepMatch(G, DT); M.acc -= DT; n++;
    if ((++M.simN & 3) === 0) recFrame(G);
    if (G.events.length) drainEvents();
    if (!M || M.state !== 'play') { if (M) M.acc = 0; break; }
  }
  var accCap = DT * 4 * Math.max(1, M.speed || 1);
  if (M && M.acc > accCap) M.acc = accCap;
}
function drainEvents() {
  var G = M.G, evs = G.events;
  G.events = [];
  for (var i = 0; i < evs.length; i++) onEvent(evs[i]);
}

function aimInfo(G) {
  var out = [null, null];
  for (var ti = 0; ti < 2; ti++) {
    var T = G.T[ti];
    if (!T.human || T.activeIdx < 0) continue;
    var p = T.players[T.activeIdx];
    if (!p || G.ball.owner !== p) continue;
    var amag = hyp(T.in.mx, T.in.my);
    var ang = amag > 0.2 ? Math.atan2(T.in.my, T.in.mx) : p.face;
    var tg = pickPassTarget(G, p, ang, false);
    out[ti] = { ang: ang, target: tg ? tg.mate : null };
  }
  return out;
}

// the dashed offside line you see while your side has the ball in the opposition half
function offLineFor(G) {
  if (!G.rules.offside || G.phase !== 'play') return null;
  var o = G.ball.owner, T = o ? o.team : null;
  if (!T || !T.human) return null;
  var u = offsideLineU(G, T);
  if (!(u > PW * 0.5)) return null;
  return { x: T.dir > 0 ? u : PW - u };
}
function gkHoldInfo(G) {                                         // how much of his five seconds a human keeper has left
  var out = [null, null];
  for (var ti = 0; ti < 2; ti++) {
    var gk = G.T[ti].players[0];
    if (G.T[ti].human && G.ball.owner === gk && !G.restart && G.phase === 'play') out[ti] = clamp(1 - gk.holdT / GK_HOLD, 0, 1);
  }
  return out;
}
var R3F = { slow: 0, watch: true };
function render3D(m3, G, dt) {
  var V, o = { t: M.t }, b = G.ball;
  if (m3 === 'replay') {
    var rp = M.rp, n = rp.frames.length, cur = rp.frames[clamp(Math.floor(rp.pos), 0, n - 1)];
    V = replayView(G, rp.frames, rp.pos); o.rel = cur[4] - rp.goalReal; o.goalDir = rp.goalDir;
  }
  else if (m3 === 'var') { V = replayView(G, M.vr.frames, M.vr.pos); o.review = M.vr; }
  else if (m3 === 'pens') { V = r3PensView(G); o.end = M.pens.phase === 'end'; }
  else { V = viewFromMatch(G); o.aim = aimInfo(G); o.sp = M.sp; }
  r3Show(true);
  r3Draw(V, G, m3, dt, o);
  var rt = $('rpTag'); if (rt) rt.classList.toggle('hidden', m3 !== 'replay');
  updateCam(dt, b.x, b.y, true); updateParts(dt); M.camSnap = true;
  if (R3F.watch) {                                                // a slow device drops back to 2D for good
    R3F.slow = dt > 0.042 ? R3F.slow + 1 : 0;
    if (R3F.slow > 45) { R3F.slow = 0; r3Fail(new Error('3D is too slow on this device'), true); }
  }
}
function render(dt) {
  var G = M.G, V, opts = { t: M.t }, fx, fy, st = M.state === 'paused' ? (M.prevState || 'play') : M.state, m3 = r3Mode(G, st);
  if (m3) { r3Load(); if (r3Ready()) { try { render3D(m3, G, dt); return; } catch (e3) { r3Fail(e3); } } }
  r3Show(false);
  var rt0 = $('rpTag'); if (rt0 && !rt0.classList.contains('hidden')) rt0.classList.add('hidden');
  if (st === 'replay' && M.rp) {
    V = replayView(G, M.rp.frames, M.rp.pos); opts.replay = true;
    fx = V.ball.x; fy = V.ball.y;
  } else if (st === 'var' && M.vr && M.vr.frames.length > 1) {
    V = replayView(G, M.vr.frames, M.vr.pos); opts.replay = true; opts.review = M.vr;
    fx = V.ball.x; fy = V.ball.y;
  } else if (st === 'pens' && M.pens) {
    V = pensView(dt); opts.pens = true;
    fx = penCamX(); fy = PH / 2;
  } else {
    V = viewFromMatch(G); opts.aim = aimInfo(G); opts.offLine = offLineFor(G); opts.gkHold = gkHoldInfo(G);
    var b = G.ball;
    fx = b.x + clamp(b.vx * 0.2, -80, 80); fy = b.y + clamp(b.vy * 0.2, -50, 50);
  }
  updateCam(dt, fx, fy, M.camSnap); M.camSnap = false;
  updateParts(dt);
  drawScene(V, G, opts);
}

function minuteOf(G) {
  var m = Math.floor(G.clock / 60) + 1;
  if (G.half === 1) return Math.min(45, m);
  if (G.half === 2) return Math.min(90, m);
  return Math.min(105, m);
}
function setScore(id, v, pop) {
  var el = $(id);
  el.textContent = v;
  if (pop) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
}
function updateHUD(dt) {
  var G = M.G, h = M.hud;
  if (h.s0 !== G.score[0]) { setScore('hudS0', G.score[0], true); h.s0 = G.score[0]; }
  if (h.s1 !== G.score[1]) { setScore('hudS1', G.score[1], true); h.s1 = G.score[1]; }
  var clk = minuteOf(G) + "'";
  if (h.clk !== clk) { $('hudClock').textContent = clk; h.clk = clk; }
  var half = M.state === 'var' ? 'VAR CHECK' : (M.state === 'pens' && !(M.pens && M.pens.single)) ? 'PENALTIES' : (G.phase === 'halftime' ? 'HALF TIME' : (G.phase === 'over' ? 'FULL TIME' : (G.half === 1 ? '1ST HALF' : (G.half === 2 ? '2ND HALF' : 'EXTRA TIME'))));
  if (h.half !== half) { $('hudHalf').textContent = half; h.half = half; }
  M.possT -= dt;
  if (M.possT <= 0) {
    M.possT = 0.5;
    var a = G.T[0].stats.poss, b = G.T[1].stats.poss, tot = a + b, pa = tot > 0.5 ? a / tot * 100 : 50;
    $('possA').style.width = pa.toFixed(1) + '%'; $('possB').style.width = (100 - pa).toFixed(1) + '%';
  }
  if (M.bannerUntil && M.t > M.bannerUntil) clearOvl();
  if (M.state === 'play') {
    M.crowdT -= dt;
    if (M.crowdT <= 0) {
      M.crowdT = 0.3;
      var bl = G.ball, near = Math.min(bl.x, PW - bl.x);
      audBase(0.04 + 0.05 * clamp(1 - near / 280, 0, 1));
    }
  }
}

// ---- engine events -> sound, effects, commentary -----------------------------------------------------------------------------
function tname(G, idx) { return esc(G.T[idx].def.name); }
function onEvent(e) {
  var G = M.G;
  fxEvent(G, e);
  switch (e.type) {
    case 'kick':
      if (e.kind === 'shot') sfxKick(e.speed); else if (e.speed > 300) sfxPass();
      break;
    case 'tackle':
      sfxTackle(e.ok);
      if (e.ok) say('<b>' + esc(e.p.sname) + '</b> wins the ball off ' + esc(e.o.sname), 0);
      break;
    case 'slide': sfxSlide(); break;
    case 'bounce': sfxBounce(e.v); break;
    case 'block': sfxTackle(true); break;
    case 'post':
      sfxPost(); toast(e.bar ? 'CROSSBAR!' : 'OFF THE POST!', 1300);
      say(e.bar ? 'Off the <b>crossbar</b>!' : 'Off the <b>post</b>! So close...', 2);
      break;
    case 'save':
      sfxSave(); toast('SAVE!', 1100);
      say('<b>' + esc(e.gk.sname) + '</b> ' + (e.how === 'catch' ? 'gathers it safely' + (e.gk.team.human ? ' · hold <b>' + keyFor(e.gk.team.idx, 'shoot') + '</b> and let go to punt · <b>' + keyFor(e.gk.team.idx, 'pass') + '</b> rolls it out' : '') : 'gets a hand to it and parries'), 2);
      break;
    case 'shot':
      if (e.counted && !e.on && e.power > 0.7) say(esc(e.p.sname) + ' blazes it <b>wide</b>', 1);
      break;
    case 'goal': onGoal(e); break;
    case 'whistle': sfxWhistle(0.32); if (M.bannerUntil) clearOvl(); break;
    case 'restart': onRestart(e); break;
    case 'switch': if (G.T[e.team].human) sfxSwitch(); break;
    case 'sub':
      say('<b>Substitution</b> · ' + esc(G.T[e.team].def.name) + ': <b>' + esc(e.on) + '</b> on for ' + esc(e.off), 1);
      try { R3.kitKey = ''; } catch (er) {}
      break;
    case 'halftime': onHalfTime(); break;
    case 'extratime':
      sfxWhistle(0.5); banner('EXTRA TIME', 'Golden goal: next goal wins it', '#ffd23f', 2600); say('<b>Extra time</b>: the next goal wins the match', 2);
      M.camSnap = true; recReset();
      break;
    case 'fulltime': onFullTime(e); break;
    case 'replaywait': startReplay(); break;
    case 'foul': onFoul(e); break;
    case 'card': onCard(e); break;
    case 'offside': onOffside(e); break;
    case 'hand': onHand(e); break;
    case 'penalty': startPenKick(e); break;
    case 'varstart': startVar(e); break;
    case 'varover': onVarOver(e); break;
    case 'pickup':
      if (e.p.isGK && e.p.team.human && !G.restart && G.phase === 'play') say('<b>' + esc(e.p.sname) + '</b> has it: hold <b>' + keyFor(e.p.team.idx, 'shoot') + '</b> and let go to punt · <b>' + keyFor(e.p.team.idx, 'pass') + '</b> rolls it out · five seconds', 2);
      break;
  }
}
function onRestart(e) {
  var G = M.G, T = G.T[e.team], nm = esc(T.def.name), fk = e.rtype === 'freekick', gk = !!(e.taker && e.taker.isGK);
  var label = e.rtype === 'corner' ? 'CORNER' : (e.rtype === 'goalkick' ? 'GOAL KICK' : (fk ? (e.direct === false ? 'INDIRECT FREE KICK' : 'FREE KICK') : 'THROW-IN'));
  var pre = fk ? (e.why === 'offside' ? 'OFFSIDE · ' : (e.why === 'foul' ? 'FOUL · ' : (e.why === 'hand' ? 'HANDBALL · ' : (e.why === 'dropball' ? 'DROP BALL · ' : '')))) : '';
  toast(pre + label + ' · ' + T.def.name, 1800);
  if (e.rtype === 'corner') say('Corner to <b>' + nm + '</b>', 1);
  else if (fk) say((e.why === 'offside' ? 'Offside. ' : (e.why === 'hand' ? 'Handball. ' : (e.why === 'dropball' ? 'Play restarts. ' : 'Foul. '))) + (e.direct === false ? 'Indirect free kick' : 'Free kick') + ' to <b>' + nm + '</b>', 1);
  if (!T.human) return;
  var sh = keyFor(e.team, 'shoot'), pa = keyFor(e.team, 'pass'), lo = keyFor(e.team, 'lob'), tail;
  if (gk) tail = 'you are the keeper: aim with the stick · hold <b>' + sh + '</b> and let go for a long punt · <b>' + pa + '</b> rolls it short';
  else if (fk && G.restart && G.restart.shoot) tail = 'aim and hold <b>' + sh + '</b> to shoot · <b>' + lo + '</b> chips it over the wall · <b>' + pa + '</b> passes';
  else tail = 'aim with the stick and press <b>' + pa + '</b> (or shoot) to take it';
  say('<b>' + label.toLowerCase() + '</b>: ' + tail, 2);
}
function onFoul(e) {
  var G = M.G, f = e.f, v = e.v;
  sfxWhistle(0.45);
  if (e.keeper) say('<b>' + esc(f.sname) + '</b> went through the keeper: foul!', 2);
  else if (e.pen) { toast('PENALTY!', 1500); say('<b>Foul</b> by ' + esc(f.sname) + ' on ' + esc(v.sname) + ' inside the area: <b>penalty!</b>', 2); }
  else say('<b>Foul</b> by ' + esc(f.sname) + ' (' + tname(G, f.team.idx) + ')' + (e.dogso ? ' · denying a clear chance' : ''), 2);
}
function onCard(e) {
  var p = e.p, red = e.color === 'red', T = p.team;
  try { if (red) { tone(190, 0.55, 'sawtooth', 0.06, 0.05); tone(142, 0.6, 'sawtooth', 0.05, 0.05); } else tone(740, 0.14, 'square', 0.04, 0.05); } catch (er) {}
  banner(red ? (e.second ? 'SECOND YELLOW' : 'RED CARD') : 'YELLOW CARD', dotHTML(T.color) + esc(p.name), red ? '#ff3b3b' : '#ffd23f', 1700);
  say('<b>' + esc(p.sname) + '</b> (' + esc(T.def.name) + ') ' + (red ? (e.second ? 'is sent off for a second yellow' : 'is shown a straight red') : 'is booked'), 2);
  if (red) addShake(3);
}
function onHand(e) {
  var p = e.p;
  sfxWhistle(0.45);
  if (e.pen) { toast('PENALTY!', 1500); say('<b>Handball</b> by ' + esc(p.sname) + ' inside the area: <b>penalty!</b>', 2); }
  else say('<b>Handball</b> by ' + esc(p.sname) + ' (' + tname(M.G, p.team.idx) + ')' + (e.card ? ' · and he is booked' : ''), 2);
}
function onOffside(e) {
  var p = e.p;
  sfxWhistle(0.45);
  say('<b>Offside</b>: ' + esc(p.sname) + ' (' + esc(p.team.def.name) + ') was ' + (e.margin * 0.0469).toFixed(1) + ' m past the line', 2);
}
function onVarOver(e) {
  var V = e.V;
  if (M.defSnap) { M.maxDef = M.defSnap; M.defSnap = null; }       // a goal that did not count cannot have put you behind
  say('<b>VAR</b>: ' + esc(V.verdict) + ' · ' + esc(V.sub), 2);
}
function onGoal(e) {
  var G = M.G, rec = e.rec, T = G.T[rec.team];
  M.goalReal = G.realT; M.goalDir = T.dir;
  M.defSnap = [M.maxDef[0], M.maxDef[1]];
  M.maxDef[0] = Math.max(M.maxDef[0], G.score[1] - G.score[0]);
  M.maxDef[1] = Math.max(M.maxDef[1], G.score[0] - G.score[1]);
  sfxGoal();
  var who = rec.og ? esc(rec.scorer.sname) + ' (OG)' : esc(rec.scorer.name);
  banner(rec.og ? 'OWN GOAL!' : 'GOAL!', dotHTML(T.color) + who + ' ' + rec.minute + "'", '#ffd23f', GOAL_T * 1000 + 200);
  var line = '<b>GOAL!</b> ' + who + ' for ' + esc(T.def.name) + ' (' + rec.minute + "')";
  if (rec.assist) line += ' · assist ' + esc(rec.assist.sname);
  if (!rec.og && rec.dist > 430) line += ' · what a strike from distance!';
  say(line, 2);
  toast('', 1);
}

// ---- half-time ----------------------------------------------------------------------------------------------------------------------
function sbar(label, a, b, suf, ca, cb, da, db) {
  var tot = a + b, pa = tot > 0 ? a / tot * 100 : 50;
  suf = suf || '';
  var ta = da != null ? da : a + suf, tb = db != null ? db : b + suf;
  return '<div class="sbar"><span class="v" style="text-align:left;color:' + ca + '">' + ta + '</span><div class="mid"><small>' + label + '</small><div class="tr"><i style="width:' + pa.toFixed(1) +
    '%;background:' + ca + '"></i><i style="width:' + (100 - pa).toFixed(1) + '%;background:' + cb + '"></i></div></div><span class="v" style="text-align:right;color:' + cb + '">' + tb + '</span></div>';
}
function cardTxt(S) { return (S.yellows ? '<span class="cdot y"></span>' + S.yellows : '') + (S.reds ? '<span class="cdot r"></span>' + S.reds : '') || '–'; }
function statsHTML(G) {
  var A = G.T[0].stats, B = G.T[1].stats, ca = G.T[0].color, cb = G.T[1].color;
  if (lumOf(ca) < 0.18) ca = shade(ca, 0.5);
  if (lumOf(cb) < 0.18) cb = shade(cb, 0.5);
  var pa = A.poss, pb = B.poss, tp = pa + pb || 1, pp = Math.round(pa / tp * 100);
  var accA = A.passes ? Math.round(A.passOK / A.passes * 100) : 0, accB = B.passes ? Math.round(B.passOK / B.passes * 100) : 0;
  return '<div class="mstats">' + sbar('Shots', A.shots, B.shots, '', ca, cb) + sbar('On target', A.onTarget, B.onTarget, '', ca, cb) + sbar('Possession', pp, 100 - pp, '%', ca, cb) +
    sbar('Passing', accA, accB, '%', ca, cb, A.passes ? null : '–', B.passes ? null : '–') +sbar('Tackles won', A.tackles, B.tackles, '', ca, cb) + sbar('Saves', A.saves, B.saves, '', ca, cb) + sbar('Corners', A.corners, B.corners, '', ca, cb) +
    (G.rules.fouls ? sbar('Fouls', A.fouls, B.fouls, '', ca, cb) + sbar('Cards', A.yellows + A.reds, B.yellows + B.reds, '', ca, cb, cardTxt(A), cardTxt(B)) : '') +
    (G.rules.offside ? sbar('Offsides', A.offsides, B.offsides, '', ca, cb) : '') + '</div>';
}
function setFormation(T, idx) {
  T.form = FORMS[idx];
  var slots = T.form.slots.slice().sort(function (a, b) { return a.u - b.u || a.v - b.v; });
  T.players.slice(1).forEach(function (p, i) { p.slot = slots[i]; });
}
function onHalfTime() {
  var G = M.G;
  M.state = 'half'; M.stT = 0;
  sfxWhistle(0.45); setTimeout(function () { sfxWhistle(0.45); }, 520);
  audCrowd(0.1, 2);
  // the computer reads the score and adjusts
  G.T.forEach(function (T, i) {
    if (T.human) return;
    var diff = G.score[i] - G.score[1 - i];
    if (diff <= -1) setFormation(T, 1); else if (diff >= 2) setFormation(T, 2);
    cpuSub(G, T, true); cpuSub(G, T, true);
  });
  showHalfModal();
}
function showHalfModal() {
  var G = M.G;
  var h = '<div class="mbox"><div class="lbl">HALF TIME</div><div class="res-score"><div class="tn">' + esc(G.cfg.home.name) + '</div><div class="n">' + G.score[0] + ' – ' + G.score[1] +
    '</div><div class="tn">' + esc(G.cfg.away.name) + '</div></div>' + statsHTML(G);
  G.T.forEach(function (T, i) {
    if (!T.human) return;
    h += '<div class="note" style="margin-top:6px">' + (M.players === 2 ? 'Player ' + (i + 1) + ' formation' : 'Your formation') + '</div><div class="chips" style="justify-content:center" data-team="' + i + '">';
    FORMS.forEach(function (f, fi) { h += '<span class="chip' + (T.form === f ? ' on' : '') + '" data-f="' + fi + '">' + f.name + ' ' + f.code + '</span>'; });
    h += '</div>';
  });
  h += '<div class="row" style="justify-content:center;margin-top:8px">' + (subTeams().length ? '<button class="btn alt" id="halfSub">🔁 Substitutions</button>' : '') + '<button class="btn big" id="halfGo">▶ Start 2nd half</button></div></div>';
  showModal(h);
  $('halfGo').onclick = function () { resumeSecondHalf(); };
  if ($('halfSub')) $('halfSub').onclick = function () { showSubs('half'); };
  [].forEach.call($('modal').querySelectorAll('.chips[data-team]'), function (box) {
    var ti = parseInt(box.getAttribute('data-team'), 10);
    [].forEach.call(box.querySelectorAll('.chip'), function (c) {
      c.addEventListener('click', function () {
        setFormation(G.T[ti], parseInt(c.getAttribute('data-f'), 10));
        [].forEach.call(box.querySelectorAll('.chip'), function (x) { x.classList.toggle('on', x === c); });
        sfxClick();
      });
    });
  });
}
function resumeSecondHalf() {
  if (!M || M.state !== 'half') return;
  var G = M.G;
  hideModal();
  startSecondHalf(G);
  recReset(); M.camSnap = true; M.state = 'play'; M.stT = 0; M.acc = 0;
  banner('SECOND HALF', '', '#ffffff', 1400);
}

// ---- goal replays ---------------------------------------------------------------------------------------------------------------------------
function startReplay(next) {
  var frames = recSlice(M.goalReal, 5.2, 1.8);
  M.rpNext = next || null;
  if (frames.length < 24) { M.rp = { frames: frames, pos: 0 }; endReplay(); return; }
  M.rp = { frames: frames, pos: 0, goalReal: M.goalReal, goalDir: M.goalDir };
  M.state = 'replay'; M.stT = 0; M.camSnap = true;
  clearOvl(); $('toast').classList.remove('on');
  $('skipBtn').classList.remove('hidden');
  say('<b>Replay</b>: press <b>Space</b> or tap Skip to continue', 2);
}
function updateReplay(dt) {
  var rp = M.rp, n = rp.frames.length;
  var cur = rp.frames[clamp(Math.floor(rp.pos), 0, n - 1)];
  var rel = cur[4] - rp.goalReal;
  var speed = rel < -1.7 ? 1.3 : (rel < 0.5 ? 0.5 : 0.95);
  rp.pos += dt * 30 * speed;
  if (rp.pos >= n - 1) endReplay();
}
function endReplay() {
  if (!M || !M.rp) return;
  $('skipBtn').classList.add('hidden');
  M.rp = null;
  recReset();
  if (M.rpNext) { var f = M.rpNext; M.rpNext = null; f(); return; }
  releaseReplay(M.G);
  M.camSnap = true; M.state = 'play'; M.stT = 0; M.acc = 0;
  say('Kick off', 0);
}

// ---- full time ---------------------------------------------------------------------------------------------------------------------------------
function onFullTime(e) {
  var G = M.G;
  var go = function () {
    M.state = 'ft'; M.stT = 0;
    sfxFull(); audCrowd(0.16, 2.4);
    var how = e.how === 'golden' ? 'GOLDEN GOAL!' : 'FULL TIME';
    banner(how, esc(G.cfg.home.name) + ' ' + G.score[0] + ' – ' + G.score[1] + ' ' + esc(G.cfg.away.name), '#ffffff', 2600);
    if (!(G.result && G.result.needShootout)) say('<b>Full time</b>: ' + esc(G.cfg.home.name) + ' ' + G.score[0] + '–' + G.score[1] + ' ' + esc(G.cfg.away.name), 2);
    else say('<b>Full time</b>: all square. Penalties decide it!', 2);
  };
  if (e.how === 'golden' && M.goalReal) {                     // show the winner once more before the whistle
    M.state = 'ft'; M.stT = -5;
    startReplay(go);
    return;
  }
  go();
}

// ---- pause ------------------------------------------------------------------------------------------------------------------------------------------
// ---- the substitutions screen (from the pause menu or at half-time) -------------------------------------------------------
var SUBUI = { ti: 0, sel: null, back: 'pause', msg: '' };
function subTeams() {
  var out = [];
  if (!M) return out;
  M.G.T.forEach(function (T) { if (T.human && T.bench && T.bench.length) out.push(T.idx); });
  return out;
}
function subRow(kind, i, num, pos, name, ovr, st, cards, off, sel) {
  var pc = Math.round(clamp(st, 0, 1) * 100);
  return '<div class="subrow' + (sel ? ' sel' : '') + (off ? ' off' : '') + '" data-k="' + kind + '" data-i="' + i + '"><span class="n">' + num + '</span><span class="p">' + esc(pos) + '</span><span class="nm">' + esc(name) +
    (cards ? ' <span class="cdot y"></span>' : '') + (off ? ' <small>sent off</small>' : '') + '</span><span class="o">' + ovr + '</span><span class="stb" title="Energy ' + pc + '%"><i style="width:' + pc + '%;background:' +
    (pc > 55 ? '#06ffa5' : (pc > 28 ? '#ffd23f' : '#ff4d6d')) + '"></i></span></div>';
}
function showSubs(back) {
  if (!M) return;
  if (back) SUBUI.back = back;
  var G = M.G, tis = subTeams(), h = '';
  if (!tis.length) { toast('No substitutes on the bench', 1200); return; }
  if (tis.indexOf(SUBUI.ti) < 0) { SUBUI.ti = tis[0]; SUBUI.sel = null; }
  var T = G.T[SUBUI.ti];
  h += '<div class="mbox wide"><div class="h2">🔁 SUBSTITUTIONS</div>';
  if (tis.length > 1) h += '<div class="seg" style="margin-bottom:8px" id="subTabs">' + tis.map(function (ti) {
    return '<button data-ti="' + ti + '"' + (ti === SUBUI.ti ? ' class="on"' : '') + '>' + (M.players === 2 ? 'Player ' + (ti + 1) + ' · ' : '') + esc(G.T[ti].def.name) + '</button>';
  }).join('') + '</div>';
  h += '<div class="note" style="margin-bottom:8px">Tap someone on the pitch, then a substitute (either order). The player who comes off rests and wins his energy back on the bench.</div>';
  h += '<div class="lbl">On the pitch</div><div class="sublist" id="subPitch">';
  T.players.forEach(function (p, i) { h += subRow('p', i, p.num, p.pos, p.name, p.def.ovr, p.st, p.cards, p.off, SUBUI.sel && SUBUI.sel.k === 'p' && SUBUI.sel.i === i); });
  h += '</div><div class="lbl" style="margin-top:8px">Bench</div><div class="sublist" id="subBench">';
  T.bench.forEach(function (be, i) { h += subRow('b', i, be.def.num, be.def.pos, be.def.name, be.def.ovr, be.st, be.cards, false, SUBUI.sel && SUBUI.sel.k === 'b' && SUBUI.sel.i === i); });
  h += '</div><div class="note" id="subMsg" style="min-height:1.3em;margin-top:8px">' + (SUBUI.msg || '') + '</div><div class="row" style="justify-content:center;margin-top:6px"><button class="btn" id="subBack">← Back</button></div></div>';
  showModal(h);
  $('subBack').onclick = function () { SUBUI.sel = null; SUBUI.msg = ''; if (SUBUI.back === 'half') showHalfModal(); else showPause(); };
  var tabs = $('subTabs');
  if (tabs) tabs.onclick = function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    SUBUI.ti = parseInt(b.getAttribute('data-ti'), 10); SUBUI.sel = null; SUBUI.msg = ''; showSubs();
  };
  $('subPitch').onclick = $('subBench').onclick = function (e) {
    var r = e.target.closest ? e.target.closest('.subrow') : null;
    if (r) subPick(r.getAttribute('data-k'), parseInt(r.getAttribute('data-i'), 10));
  };
}
function subPick(kind, i) {
  var G = M.G, T = G.T[SUBUI.ti], s = SUBUI.sel;
  if (kind === 'p' && T.players[i].off) return;
  if (!s || s.k === kind) { SUBUI.sel = (s && s.k === kind && s.i === i) ? null : { k: kind, i: i }; SUBUI.msg = ''; showSubs(); return; }
  var pi = kind === 'p' ? i : s.i, bi = kind === 'b' ? i : s.i, p = T.players[pi];
  if (p.off) { SUBUI.sel = null; showSubs(); return; }
  var offName = p.sname, bd = T.bench[bi].def, note = '';
  if (doSub(G, T, p, bi)) {
    if (pi === 0 && !isGKdef(bd)) note = ' · ' + esc(bd.name) + ' is no keeper!';
    else if (pi > 0 && isGKdef(bd)) note = ' · the keeper is out on the pitch';
    SUBUI.msg = '<b>' + esc(p.sname) + '</b> on for ' + esc(offName) + note;
    try { sfxSwitch(); } catch (e) {}
  }
  SUBUI.sel = null; showSubs();
}
function subBtnHTML() { return subTeams().length ? '<button class="btn alt" id="pzSub">🔁 Subs</button>' : ''; }
function openSubsKey() {
  if (!M) return;
  if (!subTeams().length) { toast('No substitutes for you in this match', 1200); return; }
  if (M.state === 'play' || M.state === 'intro' || M.state === 'count') togglePause();
  if (M.state === 'paused') showSubs('pause');
  else if (M.state === 'half') showSubs('half');
}

function showPause() {
  var sp = spdClamp(M.speed || 1);
  showModal('<div class="mbox"><div class="h2">⏸ PAUSED</div><div class="note" style="margin:4px 0 10px">' + controlsHint() + '</div>' +
    '<div class="sl" style="text-align:left;margin:6px 0 14px"><span class="lbl">Game speed</span><output id="pzSpdO">' + spdText(sp) + '</output><input type="range" id="pzSpd" min="' + SPD_MIN + '" max="' + SPD_MAX + '" step="0.05" value="' + sp +
    '" aria-label="Game speed"><small><span>Slow-mo</span><span>Normal</span><span>Frantic</span></small></div>' +
    '<div class="row" style="justify-content:center"><button class="btn" id="pzGo">▶ Resume</button><button class="btn alt" id="pzRe">↻ Restart</button>' + subBtnHTML() + '<button class="btn alt" id="pzQuit">☰ Quit</button></div></div>');
  $('pzGo').onclick = resumeFromPause;
  if ($('pzSub')) $('pzSub').onclick = function () { showSubs('pause'); };
  $('pzRe').onclick = function () { var o = M.o; stopMatch(); launchMatch(o); };
  $('pzQuit').onclick = function () { var cup = M.mode === 'cup'; showMenu(cup ? 'cup' : 'quick'); };
  $('pzSpd').oninput = function () { setSpeed(this.value, true); };
}
function togglePause() {
  if (!M) return;
  if (M.state === 'paused') { resumeFromPause(); return; }
  if (M.state === 'half' || M.state === 'ft') return;
  M.prevState = M.state; M.state = 'paused';
  audCrowdOff(); clearSrc(); clearTouch();
  showPause();
}
function resumeFromPause() {
  if (!M || M.state !== 'paused') return;
  hideModal();
  M.state = M.prevState || 'play';
  M.last = 0; clearSrc(); clearEdges();
  audCrowd(0.06, 1.2);
}
// where an error happened, short enough for the message box ("drawScene@arcade.html:2988:5")
function errWhere(err) {
  try {
    var st = String(err && err.stack || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    return st.slice(0, 2).map(function (s) { return s.replace(/(?:https?|file):\/\/[^\s)]*\//g, ''); }).join(' ← ').slice(0, 180);
  } catch (e) { return ''; }
}
// forget the old copy of the page the browser may be holding (service worker + cache) and load it again from the server;
// with clearSettings the saved line-ups, keys and difficulty go too (records and achievements stay)
function hardRefresh(clearSettings) {
  var fin = false;
  function go() { if (fin) return; fin = true; try { location.replace(location.pathname + '?fresh=' + Date.now()); } catch (e) { location.reload(); } }
  try { if (clearSettings) { localStorage.removeItem(KEY_SET); localStorage.removeItem(KEY_CUP); } } catch (e1) {}
  var jobs = [];
  try { if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); })); } catch (e2) {}
  try { if (window.caches && caches.keys) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); })); } catch (e3) {}
  if (!jobs.length || !window.Promise) { go(); return; }
  Promise.all(jobs).then(go, go);
  setTimeout(go, 2500);
}
function fatal(err) {
  try { console.error(err); } catch (e) {}
  if (M) { try { cancelAnimationFrame(M.raf); } catch (e2) {} }
  try {
    var where = errWhere(err);
    showModal('<div class="mbox"><div class="h2">Something went wrong</div><div class="note" style="margin:6px 0 8px">' + esc(err && err.message ? err.message : String(err)) + '</div>' +
      '<div class="note" style="margin:0 0 12px;font-size:.66rem;opacity:.8;word-break:break-word">Build ' + BUILD.n + ' · ' + esc(BUILD.date) + (where ? '<br>' + esc(where) : '') +
      (typeof BOOT_ERR !== 'undefined' && BOOT_ERR.length ? '<br>Start-up: ' + esc(BOOT_ERR.join(' · ')) : '') + '</div>' +
      '<div class="row" style="justify-content:center"><button class="btn" id="errBack">☰ Back to menu</button><button class="btn alt" id="errReset">↻ Reset &amp; reload</button></div>' +
      '<div class="note" style="margin-top:8px;font-size:.64rem">Reset clears saved line-ups and settings and loads a fresh copy of the page. Your records are kept.</div></div>');
    $('errBack').onclick = function () { showMenu(); };
    $('errReset').onclick = function () { hardRefresh(true); };
  } catch (e3) {}
}

/* ======================================================================
   ARCADE CUP  -  penalty shootout (cup matches still level after extra time)
   You pick a corner when you shoot and guess a side when you keep goal.
   The goal being attacked is always the right-hand one, so the camera never moves around.
   ====================================================================== */
var PZN = ['TOP', 'MIDDLE', 'BOTTOM'];
var PZY = [GY0 + 20, PH / 2, GY1 - 20];                 // where a shot to each zone arrives

function pens3d() { return UI.set.fx3d !== false && typeof r3Ready === 'function' && r3Ready(); }       // is the 3D camera taking the kicks?
function penOrder(T) {                                  // best shooters first, the keeper takes the last one
  var out = T.players.slice(1).sort(function (a, b) { return b.sho - a.sho || a.idx - b.idx; });
  out.push(T.players[0]);
  return out;
}
function wpick(w, rng) {
  var t = 0, i;
  for (i = 0; i < w.length; i++) t += w[i];
  var r = rng() * t;
  for (i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
  return w.length - 1;
}
function pensDecided(P) {
  var t0 = P.taken[0], t1 = P.taken[1], s0 = P.sc[0], s1 = P.sc[1];
  if (t0 <= 5 && t1 <= 5) return s0 > s1 + (5 - t1) || s1 > s0 + (5 - t0);
  return t0 === t1 && s0 !== s1;
}

function startPens() {
  var G = M.G, first = Math.random() < 0.5 ? 0 : 1;
  M.state = 'pens'; M.stT = 0;
  clearOvl(); hideModal(); $('skipBtn').classList.add('hidden');
  M.pens = {
    fx: PW - 150, sc: [0, 0], taken: [0, 0], order: [penOrder(G.T[0]), penOrder(G.T[1])], first: first, turn: first, n: 0, dots: [[], []],
    phase: 'intro', pt: 0, hist: [0, 0, 0], cur: null, rng: mulberry32((Math.random() * 4294967296) >>> 0), idle: 0,
    ball: { x: PW - PSPOT, y: PH / 2, z: 0, roll: 0 }
  };
  R.zoomT = R.w < 640 ? 1.15 : 1.5;
  stageFor(R.zoomT);
  var ui = $('pensUI');
  ui.innerHTML = '<div class="pn-board" id="pensBoard"></div><div class="pn-pick" id="pensPick"></div>';
  ui.classList.remove('hidden');
  pensBoard();
  sfxWhistle(0.4); audCrowd(0.1, 2);
  banner('PENALTIES', esc(G.T[first].def.name) + ' take the first kick', '#ffd23f', 2300);
  say('<b>Penalty shootout</b>: pick a corner when you shoot, guess a side when they do', 2);
}

function pensBoard() {
  if (!$('pensBoard')) return;
  var G = M.G, P = M.pens, h = '';
  for (var ti = 0; ti < 2; ti++) {
    var n = Math.max(5, P.dots[ti].length + (P.phase === 'end' ? 0 : 1));
    h += '<div class="pn-name"><span class="pk" style="background:' + G.T[ti].color + '"></span>' + esc(G.T[ti].def.name) + '</div><div class="pn-dots">';
    for (var k = 0; k < n; k++) {
      var d = P.dots[ti][k];
      var now = !d && P.cur && P.cur.ti === ti && k === P.taken[ti] && P.phase !== 'end';
      h += '<span class="pdot' + (d === 'g' ? ' g' : (d ? ' m' : '')) + (now ? ' now' : '') + '">' + (d === 'g' ? '✓' : (d ? '✕' : '')) + '</span>';
    }
    h += '<span class="pn-sc">' + P.sc[ti] + '</span></div>';
  }
  $('pensBoard').innerHTML = h;
}

function pensNext() {
  var G = M.G, P = M.pens, ti = P.turn;
  var taker = P.order[ti][P.taken[ti] % P.order[ti].length];
  var gk = G.T[1 - ti].players[0];
  pensBegin(ti, taker, gk);
}
function pensBegin(ti, taker, gk) {
  var G = M.G, P = M.pens;
  P.cur = { ti: ti, taker: taker, gk: gk, ki: G.all.indexOf(taker), gi: G.all.indexOf(gk), zs: -1, zk: -1, res: '', kicked: false, done: false, jy: 0, kamp: 58, kshift: 0, ky: PH / 2, whistled: false };
  P.phase = 'pick'; P.pt = 0; P.idle = 0;
  P.ball.x = PW - PSPOT; P.ball.y = PH / 2; P.ball.z = 0;
  pensBoard();
  var el = $('pensPick');
  if (M.players !== 1) { el.innerHTML = ''; setTimeout(function () { if (M && M.pens === P && P.phase === 'pick') pensChoose(Math.floor(Math.random() * 3)); }, 700); return; }
  var mine = ti === 0;
  el.innerHTML = '<div class="pn-ask">' + (mine ? '⚽ <b>' + esc(taker.sname) + '</b> steps up · pick your corner' : '🧤 <b>' + esc(taker.sname) + '</b> is shooting · guess where, then dive') + '</div>' +
    '<div class="pn-zones">' + [0, 1, 2].map(function (z) {
      return '<button class="zb" data-z="' + z + '">' + (pens3d() ? ['◀ LEFT', '● CENTRE', 'RIGHT ▶'] : ['▲ TOP', '● MIDDLE', '▼ BOTTOM'])[z] + '<small>' + (mine ? 'shoot' : 'dive') + ' · key ' + (z + 1) + '</small></button>';
    }).join('') + '</div>';
  [].forEach.call(el.querySelectorAll('.zb'), function (b) {
    b.onclick = function () { pensChoose(parseInt(b.getAttribute('data-z'), 10)); this.blur(); };
  });
}

// ---- one penalty kick inside a match (the foul was given in the area) ------------------------------------------------------
function startPenKick(e) {
  var G = M.G, ti = e.team;
  M.state = 'pens'; M.stT = 0;
  clearOvl(); hideModal(); $('skipBtn').classList.add('hidden'); clearSrc(); clearTouch();
  M.pens = {
    single: true, mirror: G.T[ti].dir < 0, fx: PW - 150, sc: [0, 0], taken: [0, 0], order: [[], []], first: ti, turn: ti, n: 0, dots: [[], []],
    phase: 'intro', pt: 0, hist: [0, 0, 0], cur: null, rng: mulberry32((Math.random() * 4294967296) >>> 0), idle: 0,
    ball: { x: PW - PSPOT, y: PH / 2, z: 0, roll: 0 }, e: e
  };
  R.zoomT = R.w < 640 ? 1.15 : 1.5;
  stageFor(R.zoomT);
  var ui = $('pensUI');
  ui.innerHTML = '<div></div><div class="pn-pick" id="pensPick"></div>';
  ui.classList.remove('hidden');
  M.camSnap = true;
  sfxWhistle(0.4); audCrowd(0.12, 1.8);
  banner('PENALTY!', dotHTML(G.T[ti].color) + esc(e.taker.name), '#ffd23f', 1100);
  say('<b>Penalty</b> to ' + esc(G.T[ti].def.name) + ': ' + esc(e.taker.name) + ' steps up', 2);
}
function penCamX() { var P = M.pens; return P.mirror ? PW - P.fx : P.fx; }
function penKickDone() {
  var P = M.pens, c = P.cur, G = M.G;
  var res = c.res === 'post' ? (c.zs === 1 ? 'over' : 'post') : c.res;
  M.pens = null;
  var ui = $('pensUI'); ui.classList.add('hidden'); ui.innerHTML = '';
  clearOvl();
  R.zoomT = 1; R.zoom = 1; R.scale = computeScale(); buildStage(true); M.camSnap = true;
  endPenalty(G, res);
  M.state = 'play'; M.stT = 0; M.acc = 0;
  drainEvents();
}

// the CPU keeper learns your habits: the more you repeat a corner, the likelier he guesses it
function pensChoose(z) {
  var P = M && M.pens;
  if (!P || P.phase !== 'pick') return;
  var G = M.G, c = P.cur, rng = P.rng, i;
  var humanShoots = M.players === 1 && c.ti === 0, humanKeeps = M.players === 1 && c.ti === 1;
  if (humanShoots) {
    var base = [0.36, 0.28, 0.36], w = [];
    for (i = 0; i < 3; i++) w[i] = base[i] + Math.min(0.4, 0.1 * P.hist[i]);
    c.zs = z; P.hist[z]++;
    c.zk = wpick(w, rng);
  } else {
    var bias = ((hashStr(c.taker.name) % 3) - 1) * 0.06, wz = [0.38 + bias, 0.24, 0.38 - bias];
    c.zs = wpick(wz, rng);
    c.zk = humanKeeps ? z : wpick([0.36, 0.28, 0.36], rng);
  }
  var cpuTakes = !(M.players === 1 && c.ti === 0), cpuKeeps = !(M.players === 1 && c.ti === 1);
  var D = DIFFS[G.diff], sho = c.taker.sho, gks = c.gk.gkR || 70, corner = c.zs !== 1;
  var pMiss = clamp(corner ? 0.19 - (sho - 60) * 0.0034 : 0.025, 0.03, 0.24);
  if (cpuTakes) pMiss = clamp(pMiss * D.aim, 0.012, 0.42);
  if (rng() < pMiss) c.res = rng() < 0.42 ? 'post' : 'wide';
  else {
    c.res = 'goal';
    if (c.zs === c.zk) {
      var skill = gks * (cpuKeeps ? D.gk : 1);
      var pSave = clamp(0.55 + (skill - 75) / 140 - (sho - 75) / 260 + (c.zs === 1 ? 0.14 : 0), 0.28, 0.9);
      if (rng() < pSave) c.res = 'saved';
    }
  }
  // keep the picture honest: a keeper who went the right way but still got beaten dives short
  c.jy = (rng() - 0.5) * 10;
  if (c.res === 'goal' && c.zs === c.zk) {
    c.kamp = 32;
    if (c.zs === 1) { c.kshift = (rng() < 0.5 ? -1 : 1) * 12; c.jy = (c.kshift < 0 ? 1 : -1) * 18; }
    else c.jy = (c.zs === 0 ? -1 : 1) * 12;
  }
  c.ky = PH / 2 + (c.zk === 0 ? -c.kamp : (c.zk === 2 ? c.kamp : c.kshift));
  P.phase = 'anim'; P.pt = 0;
  $('pensPick').innerHTML = '';
  sfxClick();
}

function pensBallPath(c, u) {
  var sx = PW - PSPOT, sy = PH / 2, e = 1 - Math.pow(1 - u, 1.5), x, y, z = 11 * Math.sin(Math.PI * u), zs = c.zs, ty = PZY[zs] + c.jy;
  if (c.res === 'goal') { x = lerp(sx, PW + 18, e); y = lerp(sy, ty, e); }
  else if (c.res === 'saved') { x = lerp(sx, PW - 19, e); y = lerp(sy, clamp(ty, c.ky - 12, c.ky + 12), e); }
  else if (c.res === 'post') {
    var py = zs === 0 ? GY0 : (zs === 2 ? GY1 : GY0);
    if (zs === 1) { x = lerp(sx, PW + 22, e); y = lerp(sy, PH / 2 + 8, e); z = 12 + 60 * Math.sin(Math.PI * u * 0.85); }   // over the bar
    else if (u < 0.75) { var ee = 1 - Math.pow(1 - u / 0.75, 1.5); x = lerp(sx, PW - 3, ee); y = lerp(sy, py, ee); }
    else { var v = (u - 0.75) / 0.25; x = PW - 3 - 42 * v; y = py + (zs === 0 ? -1 : 1) * 26 * v; z = 4 * Math.sin(Math.PI * v); }
  }
  else {                                                                                                        // wide
    x = lerp(sx, PW + 34, e);
    if (zs === 1) { y = lerp(sy, PH / 2 - 6, e); z = 12 + 66 * Math.sin(Math.PI * u * 0.85); }
    else y = lerp(sy, zs === 0 ? GY0 - 36 : GY1 + 36, e);
  }
  return { x: x, y: y, z: z };
}
function pensKeeperAt(c, t) {
  var x = PW - 9, y = PH / 2, dive = 0, dir = 0;
  if (t < 0.5) y += Math.sin(t * 5) * 5;
  else {
    var d = clamp((t - 0.5) / 0.34, 0, 1), e = 1 - (1 - d) * (1 - d);
    if (c.zk === 1) { x -= 7 * e; y += c.kshift * e; }
    else { dir = c.zk === 0 ? -1 : 1; y += dir * c.kamp * e; dive = d > 0 ? 0.2 : 0; }
  }
  return { x: x, y: y, diveT: dive, diveDir: dir };
}

function pensFrame(dt) {
  var P = M.pens;
  P.pt += dt;
  if (P.phase === 'intro') { if (P.pt > (P.single ? 1.2 : 2.4)) { if (P.single) pensBegin(P.e.team, P.e.taker, P.e.gk); else pensNext(); } }
  else if (P.phase === 'pick') { P.idle += dt; if (P.idle > 15) pensChoose(Math.floor(Math.random() * 3)); }
  else if (P.phase === 'anim') pensAnim();
  else if (P.phase === 'after') {
    if (P.single && P.vchk) pensVarStep(P);
    else if (P.pt > (P.single ? 1.45 : 1.7)) { if (P.single) penKickDone(); else pensAdvance(); }
  }
  else if (P.phase === 'end') { if (P.pt > 2.6) finishGame({ a: P.sc[0], b: P.sc[1] }); }
}
function pensAnim() {
  var P = M.pens, c = P.cur, t = P.pt;
  if (!c.whistled && t > 0.05) { c.whistled = true; sfxWhistle(0.22); }
  if (!c.kicked && t >= 0.55) { c.kicked = true; sfxKick(720); }
  if (c.kicked) {
    var u = clamp((t - 0.55) / 0.5, 0, 1), b = pensBallPath(c, u);
    P.ball.x = b.x; P.ball.y = b.y; P.ball.z = b.z; P.ball.roll += 0.5;
  }
  if (!c.done && t >= 1.12) { c.done = true; pensOutcome(); }
}
function pensOutcome() {
  var G = M.G, P = M.pens, c = P.cur, ti = c.ti, res = c.res, mine = ti === 0 && M.players === 1;
  var human = M.players === 1;
  P.dots[ti].push(res === 'goal' ? 'g' : 'm');
  if (res === 'goal') P.sc[ti]++;
  var good = human ? ((ti === 0 && res === 'goal') || (ti === 1 && res !== 'goal')) : res === 'goal';
  var col = good ? '#06ffa5' : '#ff6b6b', big, sub = esc(c.taker.sname);
  if (res === 'goal') { big = 'GOAL!'; sfxNet(); audCrowd(good ? 0.42 : 0.3, 2.6); fxBurst(P.mirror ? -6 : PW + 6, PH / 2, 44, G.T[ti].color, 260, 1.6, 3, 'conf', 120); fxBurst(P.mirror ? -6 : PW + 6, PH / 2, 26, '#ffffff', 220, 1.3, 2.6, 'conf', 120); addShake(5); }
  else if (res === 'saved') { big = 'SAVED!'; sfxSave(); addShake(3); }
  else if (res === 'post') { big = c.zs === 1 ? 'OVER THE BAR!' : 'OFF THE POST!'; if (c.zs !== 1) { sfxPost(); addShake(4); } audCrowd(0.14, 1.4); }
  else { big = 'MISSED!'; audCrowd(0.12, 1.2); }
  banner(big, sub, col, 1500);
  say('<b>' + esc(c.taker.sname) + '</b> (' + esc(G.T[ti].def.name) + '): ' + big.toLowerCase() + (P.single ? '' : ' · ' + P.sc[0] + '–' + P.sc[1]), 2);
  pensBoard();
  P.phase = 'after'; P.pt = 0;
  if (P.single && res === 'saved' && !P.retaken && G.rules.vr && P.rng() < Math.min(0.9, 0.14 * varK(G))) {       // VAR checks the keeper's feet
    P.vchk = { st: 0, t1: 0, t2: 0, cm: Math.round(9 * K3 * 100) };
    G.ref.varChecks++; varCount(G, 'retake');
  }
}
// the keeper was in front of his line when the kick was taken: the penalty is retaken
function pensVarStep(P) {
  var v = P.vchk, G = M.G;
  if (v.st === 0 && P.pt > 1.2) {
    v.st = 1; v.t1 = P.pt; clearOvl(); banner('VAR', 'Checking the goalkeeper’s feet…', '#a855f7', 0);
    sfxWhistle(0.22); audCrowd(0.06, 1.4); say('<b>VAR</b>: checking the goalkeeper’s feet', 2);
  } else if (v.st === 1 && P.pt > v.t1 + 2.8) {
    v.st = 2; v.t2 = P.pt; clearOvl(); banner('RETAKE!', 'Goalkeeper off his line by ' + v.cm + ' cm', '#ffd23f', 0);
    sfxWhistle(0.5); say('<b>VAR</b>: RETAKE · the keeper was off his line', 2);
    G.ref.varOver++;
  } else if (v.st === 2 && P.pt > v.t2 + 2.3) {
    P.vchk = null; P.retaken = true; clearOvl();
    pensBegin(P.e.team, P.e.taker, P.e.gk);
    banner('PENALTY RETAKE', dotHTML(G.T[P.e.team].color) + esc(P.e.taker.name), '#ffd23f', 1100);
  }
}
function pensAdvance() {
  var P = M.pens, G = M.G, c = P.cur;
  P.taken[c.ti]++; P.n++;
  if (pensDecided(P)) {
    P.phase = 'end'; P.pt = 0; P.cur = null;
    var w = P.sc[0] > P.sc[1] ? 0 : 1;
    pensBoard();
    banner(esc(G.T[w].def.name).toUpperCase() + ' WIN', P.sc[0] + ' – ' + P.sc[1] + ' on penalties', '#ffd23f', 2800);
    sfxGoal(); say('<b>' + esc(G.T[w].def.name) + '</b> win the shootout ' + P.sc[0] + '–' + P.sc[1], 2);
    return;
  }
  P.turn = 1 - P.turn;
  pensNext();
}

function pensView(dt) {
  var G = M.G, P = M.pens, c = P.cur, V = viewFromMatch(G), lineN = [0, 0], slotN = [0, 0], i, v;
  var win = (P.phase === 'end') ? (P.sc[0] > P.sc[1] ? 0 : 1) : -1;
  for (i = 0; i < V.pl.length; i++) {
    v = V.pl[i];
    var tm = v.team, k = lineN[tm]++;
    v.vx = v.vy = 0; v.speed = 0; v.tackleT = 0; v.diveT = 0; v.stunT = 0; v.kickAnim = 0; v.charge = 0; v.human = false; v.hasBall = false; v.sprinting = false;
    v.celeb = tm === win ? 1 : 0;
    v.x = PW / 2 - 28 + tm * 56; v.y = PH / 2 - 84 + k * 42 + (tm ? 10 : -10);
    v.face = tm === 0 ? 0 : Math.PI;
    if (P.single) {                                       // the taker and the keeper stand ready; everybody else waits outside the area, spread along its edge
      var atkT = tm === P.e.team, side, row, nn;
      v.face = 0; v.celeb = 0;
      if (i === G.all.indexOf(P.e.taker)) { v.x = PW - PSPOT - 74; v.y = PH / 2 + 7; }
      else if (i === G.all.indexOf(P.e.gk)) { v.x = PW - 9; v.y = PH / 2; }
      else { nn = slotN[tm]++; side = (nn % 2) ? 1 : -1; row = Math.floor(nn / 2); v.x = PW - BOXD - (atkT ? 8 : 34) - row * 8; v.y = PH / 2 + side * (86 + row * 50) + (atkT ? 0 : side * 22); }
    }
    if (win === tm) { v.x = PW - 190 + (k % 2) * 34; v.y = PH / 2 - 76 + k * 38; v.face = -Math.PI / 2 + (k % 2 ? 0.6 : -0.6); }
  }
  if (c) {
    var t = P.phase === 'anim' ? P.pt : (P.phase === 'after' ? 9 : 0), kv = V.pl[c.ki], gv = V.pl[c.gi];
    var sx = PW - PSPOT, run0 = sx - 74, ku = clamp(t / 0.55, 0, 1);
    kv.x = lerp(run0, sx - 17, ku); kv.y = PH / 2 + 7 * (1 - ku);
    kv.face = Math.atan2(PH / 2 - kv.y, sx - kv.x);
    kv.run = ku < 1 && t > 0 ? t * 5.5 : 0;
    kv.speed = ku < 1 && t > 0 ? 150 : 0;
    kv.kickAnim = (t >= 0.55 && t < 0.78) ? 0.15 : 0;
    var ka = pensKeeperAt(c.zk >= 0 ? c : { zk: 1, kshift: 0, kamp: 58 }, c.zk >= 0 ? t : 0);
    gv.x = ka.x; gv.y = ka.y; gv.face = Math.PI; gv.diveT = ka.diveT; gv.diveDir = ka.diveDir; gv.run = 0;
  }
  V.ball = { x: P.ball.x, y: P.ball.y, z: P.ball.z, roll: P.ball.roll, vx: 0, vy: 0 };
  if (P.mirror) {                                        // the kick is always drawn at the right-hand goal; mirror it for the left one
    for (i = 0; i < V.pl.length; i++) { v = V.pl[i]; v.x = PW - v.x; v.face = Math.PI - v.face; v.tkAng = Math.PI - (v.tkAng || 0); }
    V.ball.x = PW - V.ball.x;
  }
  return V;
}

function pensKey(e) {
  var P = M.pens;
  if (!P) return;
  var c = e.code, z = -1;
  if (pens3d()) {                                         // seen from behind the taker: left, centre, right
    if (c === 'ArrowLeft' || c === 'KeyA' || c === 'Digit1' || c === 'Numpad1') z = 0;
    else if (c === 'ArrowUp' || c === 'ArrowDown' || c === 'KeyW' || c === 'KeyS' || c === 'Digit2' || c === 'Numpad2') z = 1;
    else if (c === 'ArrowRight' || c === 'KeyD' || c === 'Digit3' || c === 'Numpad3') z = 2;
  } else if (c === 'ArrowUp' || c === 'KeyW' || c === 'Digit1' || c === 'Numpad1') z = 0;
  else if (c === 'ArrowLeft' || c === 'ArrowRight' || c === 'KeyA' || c === 'KeyD' || c === 'Digit2' || c === 'Numpad2') z = 1;
  else if (c === 'ArrowDown' || c === 'KeyS' || c === 'Digit3' || c === 'Numpad3') z = 2;
  if (z < 0) return;
  e.preventDefault();
  if (!e.repeat && P.phase === 'pick' && M.players === 1) pensChoose(z);
}

/* ======================================================================
   ARCADE CUP  -  VAR: the review screen (replay of the incident, lines, verdict)
   The engine has already decided; this plays it back and then calls varResolve().
   ====================================================================== */
var VAR_NAMES = { offside: 'offside', buildup: 'build-up foul', penalty: 'penalty', card: 'red card', hand: 'handball', line: 'goal-line', identity: 'wrong player', dive: 'dive', inplay: 'ball in play', retake: 'retake' };
function varBreakdown(by) {
  var parts = [], k;
  for (k in (by || {})) parts.push(VAR_NAMES[k] || k);
  return parts.length ? ' (' + parts.join(', ') + ')' : '';
}
function varTitle(X) {
  if (X.kind === 'goal') {
    if (X.reason === 'offside') return 'Checking for offside';
    if (X.reason === 'hand') return 'Checking for handball in the build-up';
    if (X.reason === 'line') return 'Goal-line technology';
    if (X.reason === 'inplay') return 'Checking the ball stayed in play';
    return 'Checking for a foul in the build-up';
  }
  if (X.kind === 'line') return 'Goal-line technology';
  if (X.kind === 'hand') return X.reason === 'penalty' ? 'Checking for handball' : 'Checking the handball decision';
  if (X.reason === 'dive') return 'Checking for simulation';
  if (X.reason === 'identity') return 'Checking the right player was booked';
  if (X.reason === 'penalty') return 'Checking the penalty decision';
  return 'Checking the red card';
}
function varColor(X) {
  var v = X.verdict;
  if (v === 'GOAL!' || v === 'GOAL STANDS') return '#06ffa5';
  if (v === 'NO GOAL') return '#ff4d6d';
  if (v === 'PENALTY') return '#ffd23f';
  if (v === 'RED CARD') return '#ff3b3b';
  if (v === 'WRONG PLAYER') return '#19c3e6';
  return '#ff9f43';
}
function startVar(e) {
  var G = M.G, X = G.varPending;
  if (!X) { varResolve(G); drainEvents(); return; }
  clearSrc(); clearTouch(); clearOvl(); hideModal();
  M.state = 'var'; M.stT = 0;
  var freezeT = (X.kind === 'goal' && X.reason === 'offside' && X.kickT) ? X.kickT : X.t;
  var endT = X.kind === 'goal' ? Math.max(M.goalReal, freezeT) + 0.9 : freezeT + 1.5;
  var frames = [], i, tt;
  for (i = 0; i < REC.buf.length; i++) { tt = REC.buf[i][4]; if (tt >= freezeT - 2.4 && tt <= endT) frames.push(REC.buf[i]); }
  var fi = 0, bd = 1e9;
  for (i = 0; i < frames.length; i++) { var d = Math.abs(frames[i][4] - freezeT); if (d < bd) { bd = d; fi = i; } }
  M.vr = { V: X, frames: frames, pos: 0, ph: frames.length >= 12 ? 'intro' : 'verdict', pt: 0, freeze: fi };
  M.state = 'var'; M.camSnap = true;
  sfxWhistle(0.22); audCrowd(0.06, 1.4);
  banner('VAR', 'VIDEO ASSISTANT REFEREE', '#a855f7', 0);
  if (M.vr.ph === 'verdict') varVerdict();
  $('skipBtn').classList.remove('hidden');
  say('<b>VAR</b>: ' + varTitle(X), 2);
}
function varTag(on) {
  var el = $('varTag');
  if (!el) return;
  if (!on) { el.classList.add('hidden'); return; }
  el.innerHTML = '📺 <b>VAR</b> · ' + esc(varTitle(M.vr.V)) + '…';
  el.classList.remove('hidden');
}
function varVerdict() {
  var r = M.vr, X = r.V, G = M.G, v = X.verdict;
  varTag(false);
  banner(esc(v), esc(X.sub), varColor(X), 0);
  $('toast').classList.remove('on');
  if (v === 'NO GOAL' || v === 'NO PENALTY' || v === 'NO HANDBALL') { sfxWhistle(0.5); audCrowd(0.02, 1.2); }
  else if (v === 'GOAL!' || v === 'GOAL STANDS' || v === 'PENALTY') sfxGoal();
  else sfxWhistle(0.4);
  r.ph = 'verdict'; r.pt = 0;
}
function updateVar(dt) {
  var r = M.vr;
  if (!r) return;
  r.pt += dt;
  var n = r.frames.length;
  if (r.ph === 'intro') {
    if (r.pt > 1.1) { r.ph = 'play'; r.pt = 0; clearOvl(); varTag(true); }
  } else if (r.ph === 'play') {
    r.pos = Math.min(r.freeze, r.pos + dt * 30 * 0.6);
    if (r.pos >= r.freeze - 0.01) { r.ph = 'freeze'; r.pt = 0; sfxClick(); }
  } else if (r.ph === 'freeze') {
    if (r.pt > 3.0) { r.ph = 'resume'; r.pt = 0; }
  } else if (r.ph === 'resume') {
    r.pos = Math.min(n - 1, r.pos + dt * Math.max(24, (n - 1 - r.freeze) / 3.2));          // long build-ups play faster so the review stays short
    if (r.pos >= n - 1 || r.pt > 3.6) varVerdict();
  } else if (r.ph === 'verdict') {
    if (r.pt > 2.8) endVar();
  }
}
function skipVar() {
  var r = M && M.vr;
  if (!r) return;
  if (r.ph !== 'verdict') varVerdict();
  else if (r.pt > 0.5) endVar();
}
function endVar() {
  var G = M.G, r = M.vr;
  if (!r) return;
  var keep = r.V.kind === 'goal' && !r.V.overturn;                                   // a goal that stands is still replayed from the recording
  M.vr = null;
  varTag(false); $('skipBtn').classList.add('hidden'); clearOvl();
  varResolve(G);
  if (!keep) recReset();
  M.camSnap = true;
  drainEvents();                                  // the decision may start a penalty, a free kick, a replay or a kick-off
  if (M && M.state === 'var') { M.state = 'play'; M.stT = 0; M.acc = 0; }
}

// ---- drawing: lines and rings on top of the replay (world coordinates) -------------------------------------------------
function varIdx(G, p) { return p ? G.all.indexOf(p) : -1; }
function drawReview(c, V, G, opts, t) {
  var r = opts.review, X = r.V, ft = r.ph === 'freeze' ? r.pt : -1, i, q;
  function ring(idx, col, rad) {
    q = V.pl[idx]; if (!q || q.off) return;
    c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.arc(q.x, q.y, rad + Math.sin(t * 9) * 1.5, 0, 6.2832); c.stroke();
  }
  function label(x, y, txt, col, size) {
    c.font = '800 ' + (size || 12) + 'px Nunito, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    var w = c.measureText(txt).width + 14;
    c.fillStyle = 'rgba(7,7,15,0.86)'; rr(c, x - w / 2, y - 10, w, 20, 10); c.fill();
    c.strokeStyle = col; c.lineWidth = 1.4; c.stroke();
    c.fillStyle = '#ffffff'; c.fillText(txt, x, y + 0.5);
  }
  function boxOutline(ti) {
    var bx = ti === 0 ? 0 : PW - BOXD;
    c.globalAlpha = 0.5 + 0.3 * Math.sin(t * 6); c.strokeStyle = '#ffd23f'; c.lineWidth = 3.5;
    c.strokeRect(bx, BOXY0, BOXD, BOXY1 - BOXY0); c.globalAlpha = 1;
  }
  c.save();
  if (X.kind === 'goal' && X.reason === 'offside') {
    var ai = varIdx(G, X.p), at = G.T[X.team], dir = at.dir;
    if (r.ph === 'play' || r.ph === 'freeze') ring(ai, '#ffd23f', 21);
    if (ft >= 0 && ai >= 0) {
      var top = -1, second = -1, ti2 = -1, ti1 = -1;
      for (i = 0; i < V.pl.length; i++) {
        q = V.pl[i];
        if (q.team === X.team || q.off) continue;
        var u = dir > 0 ? q.x : PW - q.x;
        if (u > top) { second = top; ti2 = ti1; top = u; ti1 = i; } else if (u > second) { second = u; ti2 = i; }
      }
      var ref = ti2 >= 0 ? V.pl[ti2] : null, att = V.pl[ai];
      if (ref && att) {
        var shown = clamp(ft / 0.7, 0, 1), lx = ref.x, ax = att.x;
        c.globalAlpha = 0.9 * shown;
        c.fillStyle = 'rgba(255,60,90,0.14)'; c.fillRect(Math.min(lx, ax), 0, Math.abs(ax - lx), PH);
        c.strokeStyle = '#ff3b5c'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(lx, 0); c.lineTo(lx, PH); c.stroke();
        c.strokeStyle = '#ffffff'; c.lineWidth = 2.2; c.setLineDash([8, 5]); c.beginPath(); c.moveTo(ax, 0); c.lineTo(ax, PH); c.stroke(); c.setLineDash([]);
        ring(ti2, '#19c3e6', 21);
        c.globalAlpha = 1;
        if (ft > 0.9) {
          var gapU = (dir > 0 ? ax - lx : lx - ax), meters = Math.max(0, gapU * 0.0469);
          label((lx + ax) / 2, PH / 2, 'OFFSIDE · ' + (X.margin != null ? X.margin * 0.0469 : meters).toFixed(2) + ' m', '#ff3b5c', 13);
        }
      }
    }
  } else if (X.kind === 'hand' || (X.kind === 'goal' && X.reason === 'hand')) {
    var hi = varIdx(G, X.p), hq = V.pl[hi];
    if (r.ph !== 'verdict' && hq && !hq.off) {
      ring(hi, '#ff4d6d', 21);
      if (ft >= 0) {
        c.fillStyle = '#ff4d6d'; c.beginPath(); c.arc(hq.x, hq.y, 5, 0, 6.2832); c.fill();
        label(hq.x, hq.y - 38, 'HANDBALL', '#ff4d6d', 12);
        if (ft > 0.9) label(hq.x, hq.y + 36, (X.truth && X.truth.deliberate) ? 'ARM REACHES FOR THE BALL' : ((X.truth && X.truth.offence) ? 'ARM AWAY FROM THE BODY' : 'ARM BY HIS SIDE'), '#ffd23f', 11);
      }
    }
    if (X.kind === 'hand' && X.box && ft >= 0) boxOutline(X.team);
  } else if (X.kind === 'line' || (X.kind === 'goal' && X.reason === 'line')) {
    var gxl = X.side === 0 ? 0 : PW, bo = V.ball;
    if (r.ph === 'freeze' || r.ph === 'verdict') {
      c.strokeStyle = '#ffffff'; c.lineWidth = 3; c.globalAlpha = 0.6 + 0.4 * Math.sin(t * 7);
      c.beginPath(); c.moveTo(gxl, GY0 - 24); c.lineTo(gxl, GY1 + 24); c.stroke(); c.globalAlpha = 1;
      c.strokeStyle = '#ffd23f'; c.lineWidth = 3; c.beginPath(); c.arc(bo.x, bo.y - bo.z * 0.55, 15, 0, 6.2832); c.stroke();
      label(gxl + (X.side === 0 ? 92 : -92), PH / 2 - 62, X.kind === 'goal' ? 'OVER THE LINE · ' + X.cm + ' cm' : 'NOT OVER · ' + X.cm + ' cm SHORT', X.kind === 'goal' ? '#06ffa5' : '#ff4d6d', 13);
    }
  } else if (X.kind === 'goal' && X.reason === 'inplay') {
    if (r.ph === 'freeze' || r.ph === 'verdict') {
      c.strokeStyle = '#ffffff'; c.lineWidth = 3; c.globalAlpha = 0.6 + 0.4 * Math.sin(t * 7); c.beginPath();
      if (X.vert) { var ly = X.y < PH / 2 ? 0 : PH; c.moveTo(X.x - 80, ly); c.lineTo(X.x + 80, ly); }
      else { var lx3 = X.x < PW / 2 ? 0 : PW; c.moveTo(lx3, X.y - 80); c.lineTo(lx3, X.y + 80); }
      c.stroke(); c.globalAlpha = 1;
      c.strokeStyle = '#06ffa5'; c.lineWidth = 3; c.beginPath(); c.arc(V.ball.x, V.ball.y - V.ball.z * 0.55, 15, 0, 6.2832); c.stroke();
      label(V.ball.x, V.ball.y - 36, 'STILL IN PLAY', '#06ffa5', 13);
    }
  } else {
    var fi = varIdx(G, X.f || X.p), vi = varIdx(G, X.v), wi = varIdx(G, X.wrong);
    if (r.ph !== 'verdict') {
      if (X.reason === 'identity') {
        ring(wi, '#ff9f43', 21); ring(fi, '#ff4d6d', 25); ring(vi, '#ffd23f', 21);
        if (ft >= 0) {
          var wq = V.pl[wi], fq2 = V.pl[fi];
          if (wq) label(wq.x, wq.y - 38, 'BOOKED BY THE REFEREE', '#ff9f43', 11);
          if (fq2) label(fq2.x, fq2.y + 38, ft > 0.9 ? 'REAL OFFENDER' : 'FOUL', '#ff4d6d', 12);
        }
      } else {
        ring(fi, '#ff4d6d', 21); ring(vi, '#ffd23f', 21);
        if (ft >= 0 || r.ph === 'resume') {
          var fq = V.pl[fi];
          if (fq) label(fq.x, fq.y - 36, X.reason === 'dive' ? 'CONTACT?' : 'FOUL', '#ff4d6d', 12);
        }
      }
    }
    if (X.kind === 'foul' && (X.reason === 'penalty' || X.reason === 'dive') && ft >= 0) {                  // the area, and where the contact was
      boxOutline(X.f.team.idx);
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(X.x, X.y, 4, 0, 6.2832); c.fill();
      if (ft > 0.9) label(X.x, X.y - 22, X.reason === 'dive' ? 'NO CONTACT' : (X.truth.box ? 'INSIDE THE AREA' : 'OUTSIDE THE AREA'), X.reason === 'dive' ? '#ff9f43' : (X.truth.box ? '#ffd23f' : '#ff9f43'), 12);
    }
  }
  c.restore();
}

/* ======================================================================
   ARCADE CUP  -  the 3D view (Three.js, loaded on demand from vendor/three.min.js)
   Used for goal replays, VAR reviews, penalties, free kicks and goal kicks.
   It draws the same view-model the 2D renderer draws, so the game itself never changes;
   if WebGL or Three.js is not available the 2D view simply carries on.
   Scale: 1 pitch unit = 0.0469 m across the pitch, 1 height unit = 0.0718 m.
   ====================================================================== */
var K3 = 0.0469, KZ = 0.0718;
var R3 = { failed: false, loading: false, ok: false, rend: null, scene: null, cam: null, cvs: null, pl: [], ball: null, ballQ: null, lastBall: null,
           kitKey: '', mode: '', cp: null, ct: null, fov: 45, shown: false, w: 0, h: 0, ovl: null, aim: null, rings: [] };
function X3(x) { return (x - PW / 2) * K3; }
function Z3(y) { return (y - PH / 2) * K3; }
function r3Supported() {
  try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'))); }
  catch (e) { return false; }
}
function r3Load() {
  if (R3.ok || R3.failed || R3.loading) return;
  if (!r3Supported()) { R3.failed = true; return; }
  if (window.THREE) { r3Init(); return; }
  R3.loading = true;
  var s = document.createElement('script');
  s.src = 'vendor/three.min.js';
  s.onload = function () { R3.loading = false; r3Init(); };
  s.onerror = function () { R3.loading = false; R3.failed = true; };
  document.head.appendChild(s);
}
function r3Init() {
  try { r3Build(); R3.ok = true; }
  catch (e) { try { console.error(e); } catch (e2) {} R3.failed = true; R3.ok = false; var cv = $('pitch3d'); if (cv) cv.classList.remove('on'); }
}
function r3Ready() { return R3.ok && !R3.failed; }

// ---- textures -------------------------------------------------------------------------------------------------------
function r3Canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function r3Ctx(cv) { var c = getCtx2d(cv); if (!c) throw new Error('no 2D canvas for the 3D textures'); return c; }
function r3Tex(cv, rep) {
  var t = new THREE.CanvasTexture(cv);
  t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
function r3PitchTex() {
  var S = 2, m = 40, cv = r3Canvas((PW + 2 * m) * S, (PH + 2 * m) * S), c = r3Ctx(cv);
  c.setTransform(S, 0, 0, S, m * S, m * S);
  c.fillStyle = '#196f2f'; c.fillRect(-m, -m, PW + 2 * m, PH + 2 * m);
  var n = 14, sw = PW / n, s;
  for (s = 0; s < n; s++) { c.fillStyle = s % 2 ? '#1d7a34' : '#25913f'; c.fillRect(s * sw, -m, sw + 0.5, PH + 2 * m); }
  c.strokeStyle = 'rgba(255,255,255,0.92)'; c.lineWidth = 3; c.lineJoin = 'round'; c.fillStyle = 'rgba(255,255,255,0.95)';
  c.strokeRect(0, 0, PW, PH);
  c.beginPath(); c.moveTo(PW / 2, 0); c.lineTo(PW / 2, PH); c.stroke();
  c.beginPath(); c.arc(PW / 2, PH / 2, 70, 0, 6.2832); c.stroke();
  c.beginPath(); c.arc(PW / 2, PH / 2, 4, 0, 6.2832); c.fill();
  c.strokeRect(0, BOXY0, BOXD, BOXY1 - BOXY0); c.strokeRect(PW - BOXD, BOXY0, BOXD, BOXY1 - BOXY0);
  c.strokeRect(0, SIXY0, SIXD, SIXY1 - SIXY0); c.strokeRect(PW - SIXD, SIXY0, SIXD, SIXY1 - SIXY0);
  [PSPOT, PW - PSPOT].forEach(function (px) { c.beginPath(); c.arc(px, PH / 2, 3.4, 0, 6.2832); c.fill(); });
  c.beginPath(); c.arc(PSPOT, PH / 2, 62, -0.95, 0.95); c.stroke();
  c.beginPath(); c.arc(PW - PSPOT, PH / 2, 62, Math.PI - 0.95, Math.PI + 0.95); c.stroke();
  [[0, 0, 0, 1.5708], [PW, 0, 1.5708, 3.1416], [PW, PH, 3.1416, 4.7124], [0, PH, 4.7124, 6.2832]].forEach(function (q) { c.beginPath(); c.arc(q[0], q[1], 14, q[2], q[3]); c.stroke(); });
  return r3Tex(cv);
}
function r3CrowdTex(a, b) {
  var cv = r3Canvas(1024, 256), c = r3Ctx(cv), rng = mulberry32(777), pal = ['#e9e9f2', '#9aa0b8', '#ffd23f', '#3a4470', '#c8ccdc', '#ff6b35'];
  var g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#0d1222'); g.addColorStop(1, '#1b2240'); c.fillStyle = g; c.fillRect(0, 0, 1024, 256);
  for (var y = 6; y < 252; y += 9) for (var x = 4; x < 1022; x += 8) {
    var rv = rng(), col = rv < 0.34 ? a : (rv < 0.6 ? b : pal[(rng() * pal.length) | 0]);
    c.globalAlpha = 0.6 + rng() * 0.4; c.fillStyle = col;
    c.beginPath(); c.arc(x + (rng() - 0.5) * 3, y + (rng() - 0.5) * 3, 3.2 + rng(), 0, 6.283); c.fill();
  }
  return r3Tex(cv, [3, 1]);
}
function r3AdTex() {
  var cv = r3Canvas(2048, 64), c = r3Ctx(cv), ads = ['NAME-O-MATIC 9000', 'ARCADE CUP', 'FIVE-A-SIDE', 'GOAL!', 'REAL SQUADS'], col = ['#ff6b35', '#ffd23f', '#06ffa5', '#a855f7', '#3b82f6', '#ec4899'];
  c.font = '800 34px Nunito, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (var i = 0; i < 8; i++) { c.fillStyle = col[i % col.length]; c.fillRect(i * 256 + 3, 3, 250, 58); c.fillStyle = '#0a0d18'; c.fillText(ads[i % ads.length], i * 256 + 128, 34); }
  return r3Tex(cv);
}
function r3NetTex() {
  var cv = r3Canvas(64, 64), c = r3Ctx(cv);
  c.strokeStyle = 'rgba(240,244,255,0.55)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 1); c.lineTo(64, 1); c.moveTo(1, 0); c.lineTo(1, 64); c.stroke();
  return r3Tex(cv, [1, 1]);
}
function r3BallTex() {
  var cv = r3Canvas(256, 128), c = r3Ctx(cv);
  c.fillStyle = '#f4f5fa'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#1c1c28';
  for (var i = 0; i < 6; i++) for (var j = 0; j < 2; j++) { c.beginPath(); c.arc(21 + i * 43 + j * 21, 24 + j * 64, 12, 0, 6.2832); c.fill(); }
  return r3Tex(cv);
}
function r3BlobTex() {
  var cv = r3Canvas(64, 64), c = r3Ctx(cv), g = c.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

// ---- the stadium ----------------------------------------------------------------------------------------------------
function r3Quad(p0, p1, p2, p3, uvr) {                                  // a flat four-corner face with its own uv repeat
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, uvr, 0, uvr, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  return g;
}
function r3Stadium(scene, home, away) {
  var hl = PW / 2 * K3, hw = PH / 2 * K3;
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0x0b0f1c }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; scene.add(ground);
  var pm = new THREE.Mesh(new THREE.PlaneGeometry((PW + 80) * K3, (PH + 80) * K3), new THREE.MeshBasicMaterial({ map: r3PitchTex() }));
  pm.rotation.x = -Math.PI / 2; scene.add(pm); R3.pitchMesh = pm;
  var crowd = r3CrowdTex(home, away), crowdMat = new THREE.MeshBasicMaterial({ map: crowd, side: THREE.DoubleSide }), dark = new THREE.MeshBasicMaterial({ color: 0x0a0e1a, side: THREE.DoubleSide });
  R3.crowdMat = crowdMat;
  var y0 = 0.9, y1 = 9.5, off0 = 3.4, off1 = 12;
  var Lx = hl + 8, Lz = hw + 8;
  // long sides (+z and -z), then the two ends
  [1, -1].forEach(function (s) {
    scene.add(new THREE.Mesh(r3Quad([-Lx - off1, y0, s * (hw + off0)], [Lx + off1, y0, s * (hw + off0)], [Lx + off1, y1, s * (hw + off1)], [-Lx - off1, y1, s * (hw + off1)], 1), crowdMat));
    scene.add(new THREE.Mesh(r3Quad([-Lx - off1, y1, s * (hw + off1)], [Lx + off1, y1, s * (hw + off1)], [Lx + off1, 0, s * (hw + off1)], [-Lx - off1, 0, s * (hw + off1)], 1), dark));
  });
  [1, -1].forEach(function (s) {
    scene.add(new THREE.Mesh(r3Quad([s * (hl + off0), y0, -Lz - off1], [s * (hl + off0), y0, Lz + off1], [s * (hl + off1), y1, Lz + off1], [s * (hl + off1), y1, -Lz - off1], 1), crowdMat));
    scene.add(new THREE.Mesh(r3Quad([s * (hl + off1), y1, -Lz - off1], [s * (hl + off1), y1, Lz + off1], [s * (hl + off1), 0, Lz + off1], [s * (hl + off1), 0, -Lz - off1], 1), dark));
  });
  // advertising boards
  var adT = r3AdTex(), adM = new THREE.MeshBasicMaterial({ map: adT });
  [1, -1].forEach(function (s) {
    var b = new THREE.Mesh(new THREE.BoxGeometry(hl * 2 + 6, 0.9, 0.12), adM); b.position.set(0, 0.45, s * (hw + 2.2)); scene.add(b);
    var e = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, hw * 2 + 4.6), adM); e.position.set(s * (hl + 3.2), 0.45, 0); scene.add(e);
  });
  // goals
  var postM = new THREE.MeshLambertMaterial({ color: 0xffffff }), netM = new THREE.MeshBasicMaterial({ map: r3NetTex(), transparent: true, side: THREE.DoubleSide, depthWrite: false });
  var gh = GOALH / 2 * K3, bar = BAR_Z * KZ, gd = GOALD * K3;
  [1, -1].forEach(function (s) {
    var gx = s * hl, i;
    for (i = -1; i <= 1; i += 2) { var p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, bar, 10), postM); p.position.set(gx, bar / 2, i * gh); scene.add(p); }
    var cb = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, gh * 2, 10), postM); cb.rotation.x = Math.PI / 2; cb.position.set(gx, bar, 0); scene.add(cb);
    function net(w, h, rx, ry, px, py, pz) {
      var t = r3NetTex(); t.repeat.set(Math.round(w / 0.18), Math.round(h / 0.18));
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.set(rx, ry, 0); m.position.set(px, py, pz); scene.add(m);
    }
    net(gh * 2, bar, 0, Math.PI / 2, gx + s * gd, bar / 2, 0);                         // back
    net(gd, bar, 0, 0, gx + s * gd / 2, bar / 2, gh); net(gd, bar, 0, 0, gx + s * gd / 2, bar / 2, -gh);   // sides
    net(gd, gh * 2, -Math.PI / 2, 0, gx + s * gd / 2, bar, 0);              // roof
  });
  // corner flags
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (q) {
    var f = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 6), new THREE.MeshLambertMaterial({ color: 0xffffff })); f.position.set(q[0] * hl, 0.75, q[1] * hw); scene.add(f);
    var fl = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide })); fl.position.set(q[0] * hl - q[0] * 0.2, 1.35, q[1] * hw); scene.add(fl);
  });
}

// ---- people and ball --------------------------------------------------------------------------------------------------
function r3Mat(col, basic) { return new (basic ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial)({ color: new THREE.Color(col) }); }
function r3MkPlayer(col, gk, skinC, hairC, glove) {
  var P = { g: new THREE.Group() }, kit = r3Mat(col), dark = r3Mat(shade(col, -0.45)), skin = r3Mat(skinC), hair = r3Mat(hairC), boot = r3Mat('#0d0d14'), sock = r3Mat(shade(col, -0.1));
  P.tilt = new THREE.Group(); P.g.add(P.tilt);
  P.yaw = new THREE.Group(); P.tilt.add(P.yaw);
  var torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.62, 10), kit); torso.position.y = 1.27; P.yaw.add(torso); P.torso = torso;
  var shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.26, 10), dark); shorts.position.y = 0.88; P.yaw.add(shorts);
  var head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), skin); head.position.set(0.02, 1.71, 0); P.yaw.add(head); P.head = head;
  var cap = new THREE.Mesh(new THREE.SphereGeometry(0.134, 12, 8, 0, 6.2832, 0, 1.32), hair); cap.position.set(-0.025, 1.722, 0); P.yaw.add(cap);
  var nose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), r3Mat(shade(skinC, -0.18))); nose.position.set(0.14, 1.69, 0); P.yaw.add(nose);
  function limb(sx, sz, y, upper, lower, uMat, lMat, len) {
    var gr = new THREE.Group(); gr.position.set(sx, y, sz);
    var a = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, upper, 8), uMat); a.position.y = -upper / 2; gr.add(a);
    var b = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, lower, 8), lMat); b.position.y = -upper - lower / 2; gr.add(b);
    P.yaw.add(gr); return gr;
  }
  P.legL = limb(0, -0.1, 0.8, 0.4, 0.4, skin, sock); P.legR = limb(0, 0.1, 0.8, 0.4, 0.4, skin, sock);
  [P.legL, P.legR].forEach(function (l) { var bt = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.13), boot); bt.position.set(0.07, -0.755, 0); l.add(bt); });
  P.armL = limb(0, -0.27, 1.5, 0.26, 0.28, kit, skin); P.armR = limb(0, 0.27, 1.5, 0.26, 0.28, kit, skin);
  if (gk) [P.armL, P.armR].forEach(function (a) { var gl = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), r3Mat(glove)); gl.position.y = -0.6; a.add(gl); });
  P.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: R3.blobTex, transparent: true, depthWrite: false }));
  P.blob.rotation.x = -Math.PI / 2; P.blob.position.y = 0.02;
  return P;
}
function r3Build() {
  var cv = $('pitch3d');
  if (!cv) throw new Error('no 3D canvas');
  R3.cvs = cv;
  cv.addEventListener('webglcontextlost', function (e) { try { e.preventDefault(); } catch (er) {} R3.failed = true; R3.ok = false; r3Show(false); }, false);
  R3.rend = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false });
  R3.rend.setClearColor(0x070a14, 1);
  R3.scene = new THREE.Scene();
  R3.scene.fog = new THREE.Fog(0x070a14, 60, 150);
  R3.cam = new THREE.PerspectiveCamera(45, 1.7, 0.1, 300);
  R3.cp = new THREE.Vector3(0, 14, 24); R3.ct = new THREE.Vector3(0, 0, 0);
  R3.blobTex = r3BlobTex();
  R3.scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x2c4a2c, 0.95));
  var sun = new THREE.DirectionalLight(0xffffff, 0.75); sun.position.set(-12, 30, 18); R3.scene.add(sun);
  r3Stadium(R3.scene, '#d33', '#36c');
  var bt = r3BallTex();
  R3.ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshLambertMaterial({ map: bt }));
  R3.scene.add(R3.ball);
  R3.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshBasicMaterial({ map: R3.blobTex, transparent: true, depthWrite: false }));
  R3.ballShadow.rotation.x = -Math.PI / 2; R3.ballShadow.position.y = 0.02; R3.scene.add(R3.ballShadow);
  // overlays: aim arrow, ring markers, review lines
  var am = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false });
  R3.aim = new THREE.Group();
  var shaft = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 0.1), am); shaft.position.x = 0.5; R3.aim.add(shaft);
  var head = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 10), am); head.rotation.z = -Math.PI / 2; head.position.x = 1.0; R3.aim.add(head);
  R3.aim.visible = false; R3.aim.renderOrder = 5; R3.scene.add(R3.aim); R3.aimShaft = shaft; R3.aimHead = head;
  R3.tgt = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 28), new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide, depthTest: false }));
  R3.tgt.rotation.x = -Math.PI / 2; R3.tgt.visible = false; R3.tgt.renderOrder = 5; R3.scene.add(R3.tgt);
  for (var i = 0; i < 4; i++) {
    var rg = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 28), new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95 }));
    rg.rotation.x = -Math.PI / 2; rg.position.y = 0.06; rg.visible = false; rg.renderOrder = 4; R3.scene.add(rg); R3.rings.push(rg);
  }
  var lm = function (c, a) { return new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: a, side: THREE.DoubleSide, depthTest: false }); };
  R3.lnRed = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lm(0xff3b5c, 0.95)); R3.lnWhite = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lm(0xffffff, 0.9)); R3.shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lm(0xff3c5a, 0.2));
  [R3.lnRed, R3.lnWhite, R3.shade].forEach(function (m) { m.rotation.x = -Math.PI / 2; m.position.y = 0.05; m.visible = false; m.renderOrder = 3; R3.scene.add(m); });
  R3.box = new THREE.Group();
  var edges = [[0, 0, 1, 0.12], [0, 0, 1, 0.12], [0, 0, 0.12, 1], [0, 0, 0.12, 1]];
  edges.forEach(function () { var e = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lm(0xffd23f, 0.95)); e.rotation.x = -Math.PI / 2; e.renderOrder = 3; R3.box.add(e); });
  R3.box.visible = false; R3.box.position.y = 0.05; R3.scene.add(R3.box);
  R3.mark = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.5, depthTest: false }));
  R3.mark.visible = false; R3.mark.renderOrder = 6; R3.scene.add(R3.mark);
  R3.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 8), new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.85, depthTest: false }));
  R3.beam.visible = false; R3.beam.renderOrder = 6; R3.scene.add(R3.beam);
  R3.pl = [];
  r3Resize(true);
}
function r3Kits(V) {
  var key = V.T[0].color + V.T[1].color + V.T[0].gkColor + V.T[1].gkColor + V.pl.length;
  if (key === R3.kitKey) return;
  R3.kitKey = key;
  R3.pl.forEach(function (P) { R3.scene.remove(P.g); R3.scene.remove(P.blob); });
  R3.pl = [];
  var hex = function (c) { return c; };
  V.pl.forEach(function (v) {
    var T = V.T[v.team], col = v.isGK ? T.gkColor : T.color, h = hashStr(v.name + v.num);
    var P = r3MkPlayer(hex(col), v.isGK, SKIN[h % SKIN.length], HAIR[(h >> 3) % HAIR.length], '#ffffff');
    R3.scene.add(P.g); R3.scene.add(P.blob); R3.pl.push(P);
  });
  if (R3.crowdMat) { R3.crowdMat.map = r3CrowdTex(V.T[0].color, V.T[1].color); R3.crowdMat.needsUpdate = true; }
}
function r3Resize(force) {
  if (!R3.rend) return;
  var w = R.w || 960, h = R.h || 560;
  if (!force && w === R3.w && h === R3.h) return;
  R3.w = w; R3.h = h;
  R3.rend.setPixelRatio(Math.min(R.dpr || 1, 1.5));
  R3.rend.setSize(w, h, false);
  R3.cam.aspect = w / h; R3.cam.updateProjectionMatrix();
}

// ---- posing the actors each frame --------------------------------------------------------------------------------
var Q3 = null;
function r3Pose(P, v, t) {
  var x = X3(v.x), z = Z3(v.y), speed = v.speed != null ? v.speed : hyp(v.vx || 0, v.vy || 0), sp = Math.min(1, speed / 210);
  var swing = Math.sin(v.run * 1.2566) * 0.95 * sp, lean = 0, bob = Math.abs(Math.sin(v.run * 1.2566)) * 0.05 * sp, yaw = -v.face, arm = 0, jump = 0;
  P.g.position.set(x, 0, z);
  P.blob.position.x = x; P.blob.position.z = z; P.blob.visible = true; P.blob.scale.set(1, 1, 1);
  P.tilt.quaternion.set(0, 0, 0, 1); P.tilt.position.set(0, 0, 0);
  P.legL.rotation.z = swing; P.legR.rotation.z = -swing; P.armL.rotation.z = -swing * 0.8; P.armR.rotation.z = swing * 0.8; P.armL.rotation.x = P.armR.rotation.x = 0;
  P.torso.rotation.z = -0.16 * sp * (v.sprinting ? 1.4 : 1);
  if (v.kickAnim > 0) { P.legR.rotation.z = 1.35; P.legL.rotation.z = -0.4; P.armL.rotation.z = 0.6; P.armR.rotation.z = -0.5; }
  if (v.celeb > 0) { jump = Math.abs(Math.sin(t * 9 + v.num)) * 0.22; P.armL.rotation.z = P.armR.rotation.z = -2.7; P.armL.rotation.x = 0.25; P.armR.rotation.x = -0.25; }
  var tx = 0, tz = 0, ang = 0;
  if (v.tackleT > 0) {                                           // slide tackle: feet first, body leaning back along the slide
    yaw = -(v.tkAng || v.face); tx = Math.cos(v.tkAng || 0); tz = Math.sin(v.tkAng || 0);
    ang = -1.25; P.legL.rotation.z = 1.5; P.legR.rotation.z = 1.2; P.armL.rotation.z = -1.0; P.armR.rotation.z = -1.0; P.g.position.y = 0.1;
    P.blob.scale.set(1.5, 1.5, 1.5);
  } else if (v.diveT > 0) {                                      // keeper dive: fully stretched sideways with gloves up
    var dd = v.diveDir >= 0 ? 1 : -1; tx = 0; tz = dd; ang = 1.25;
    P.armL.rotation.z = P.armR.rotation.z = -3.0; P.legL.rotation.z = 0.25; P.legR.rotation.z = -0.25; P.g.position.y = 0.55;
    P.blob.scale.set(1.5, 1.5, 1.5);
  } else if (v.stunT > 0) {                                      // knocked over
    tx = Math.cos(v.face); tz = Math.sin(v.face); ang = -1.4; P.g.position.y = 0.05; P.legL.rotation.z = 0.4; P.legR.rotation.z = 0.2;
  }
  if (ang) {                                                      // tilt towards (tx,tz): axis = up x dir
    if (!Q3) Q3 = new THREE.Quaternion();
    var ax = new THREE.Vector3(tz, 0, -tx).normalize();
    Q3.setFromAxisAngle(ax, ang); P.tilt.quaternion.copy(Q3);
  }
  P.yaw.rotation.y = yaw; P.yaw.position.y = bob + jump;
}
function r3Ball(B, dt) {
  var x = X3(B.x), z = Z3(B.y), y = 0.17 + Math.max(0, B.z) * KZ;
  if (R3.lastBall && dt > 0) {
    var dx = x - R3.lastBall.x, dz = z - R3.lastBall.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.0005 && d < 3) { var ax = new THREE.Vector3(dz, 0, -dx).normalize(); if (!Q3) Q3 = new THREE.Quaternion(); Q3.setFromAxisAngle(ax, d / 0.17); R3.ball.quaternion.premultiply(Q3); }
  }
  R3.lastBall = { x: x, z: z };
  R3.ball.position.set(x, y, z);
  var s = 1 / (1 + Math.max(0, B.z) * KZ * 0.35);
  R3.ballShadow.position.set(x + Math.max(0, B.z) * KZ * 0.12, 0.025, z + Math.max(0, B.z) * KZ * 0.06); R3.ballShadow.scale.set(s, s, s);
}

// ---- cameras -------------------------------------------------------------------------------------------------------------------
// the wanted camera for each kind of shot: { p: position, t: look-at, fov, k: how quickly it follows (0 = fixed), cut: a name, so a change of name is a hard cut }
function r3Shot(mode, V, G, o) {
  var B = V.ball, bx = X3(B.x), bz = Z3(B.y), hl = PW / 2 * K3, narrow = R3.w / R3.h < 1.35, s, sp = o.sp;
  if (mode === 'replay') {
    if (o.rel != null && o.rel > -0.8 && o.goalDir) {                 // the last moments: the camera behind the net, the ball coming at you
      s = o.goalDir;
      if (R3.cut !== 'goal') R3.gside = bz > 0 ? -1 : 1;              // the camera stands behind the line, to the side the ball is not on, so the net is not in the lens
      return { p: [s * (hl + 2.9), 1.9, (R3.gside || 1) * 8.5], t: [bx, 0.7 + B.z * KZ * 0.4, bz * 0.6], fov: narrow ? 62 : 46, k: 7, cut: 'goal' };
    }
    return { p: [clamp(bx * 0.85, -14, 14), 12.5, 20.5], t: [clamp(bx * 0.92, -18, 18), 0, bz * 0.4 - 0.5], fov: narrow ? 56 : 44, k: 3.4, cut: 'wide' };
  }
  if (mode === 'var') {
    var rv = o.review, XV = rv && rv.V, near = rv && (rv.ph === 'freeze' || rv.ph === 'verdict');
    if (XV && near) {
      if (XV.kind === 'line' || (XV.kind === 'goal' && XV.reason === 'line')) {          // straight down on the goal line
        var gs2 = XV.side === 0 ? -1 : 1;
        return { p: [gs2 * hl, 4.6, 0.02], t: [gs2 * hl, 0, 0.02], fov: narrow ? 36 : 30, k: 2.4, cut: 'var' };
      }
      if (XV.kind === 'goal' && XV.reason === 'inplay') {
        return { p: [X3(XV.x), 5.6, Z3(XV.y) + 0.02], t: [X3(XV.x), 0, Z3(XV.y)], fov: narrow ? 40 : 34, k: 2.4, cut: 'var' };
      }
      if (XV.x != null && XV.kind !== 'goal' || (XV.kind === 'goal' && XV.reason === 'hand')) {   // a close look at the incident, from the side the pitch is on
        var ix = X3(XV.x), iz = Z3(XV.y), sg = iz >= 0 ? 1 : -1;
        return { p: [ix + 2.8, 3.9, iz - sg * 6.4], t: [ix, 1.1, iz], fov: narrow ? 46 : 38, k: 2.6, cut: 'var' };
      }
    }
    return { p: [clamp(bx, -17, 17), 21, 15], t: [clamp(bx, -19, 19), 0, 0.5], fov: narrow ? 58 : 48, k: 3, cut: 'var' };
  }
  if (mode === 'pens') {
    if (o.end) return { p: [hl - 3.2, 1.7, -8.0], t: [hl - 8.6, 1.1, 0.4], fov: narrow ? 62 : 50, k: 0, cut: 'pensEnd' };      // the winners celebrate
    return { p: [hl - 9 - 6.1, 2.55, -1.7], t: [hl, 0.95, 0.1], fov: narrow ? 52 : 40, k: 0, cut: 'pens' };                   // behind the taker, the keeper small in the goal
  }
  if (mode === 'goalkick') {                                          // behind and above the keeper, looking up the pitch
    var d = G.T[sp.team].dir, kx = X3(sp.x);
    return { p: [kx - d * 8.0, 7.3, 0], t: [kx + d * 8.5, 0.2, 0], fov: narrow ? 62 : 50, k: 0, cut: 'gk' };
  }
  if (mode === 'freekick') {                                          // behind the ball, the wall and the goal beyond it
    var sx = X3(sp.x), sz = Z3(sp.y), dd = G.T[sp.team].dir, ux = dd * hl - sx, uz = -sz, um = Math.sqrt(ux * ux + uz * uz) || 1;
    ux /= um; uz /= um;
    var side = sz > 0 ? -1 : 1, after = sp.endT > 0;
    return { p: [sx - ux * 6.6 - uz * side * 1.3, 2.7, sz - uz * 6.6 + ux * side * 1.3],
             t: after ? [bx, 0.5 + B.z * KZ * 0.5, bz] : [sx + ux * um * 0.55, 1.1, sz + uz * um * 0.55],
             fov: narrow ? 62 : 52, k: after ? 4 : 0, cut: 'fk' };
  }
  return { p: [0, 16, 26], t: [0, 0, 0], fov: 45, k: 3, cut: 'wide' };
}
function r3Camera(mode, V, G, dt, o) {
  var sh = r3Shot(mode, V, G, o), C = R3.cam, snap = R3.mode !== mode || R3.cut !== sh.cut || o.snap, k = (snap || !sh.k) ? 1 : 1 - Math.exp(-sh.k * dt);
  var p = sh.p, t = sh.t;
  R3.cp.x += (p[0] - R3.cp.x) * k; R3.cp.y += (p[1] - R3.cp.y) * k; R3.cp.z += (p[2] - R3.cp.z) * k;
  R3.ct.x += (t[0] - R3.ct.x) * k; R3.ct.y += (t[1] - R3.ct.y) * k; R3.ct.z += (t[2] - R3.ct.z) * k;
  R3.fov += (sh.fov - R3.fov) * (snap ? 1 : 1 - Math.exp(-4 * dt));
  C.fov = R3.fov; C.updateProjectionMatrix();
  var shk = (R.cam && R.cam.shake) ? R.cam.shake * 0.012 : 0;
  C.position.set(R3.cp.x + (shk ? (Math.random() - 0.5) * shk : 0), R3.cp.y, R3.cp.z + (shk ? (Math.random() - 0.5) * shk : 0));
  C.lookAt(R3.ct);
  R3.mode = mode; R3.cut = sh.cut;
}

// ---- overlays: aim arrow, active-player rings, VAR lines ---------------------------------------------------------------------
function r3Ring(i, x, z, col, rad) {
  var r = R3.rings[i]; if (!r) return;
  r.position.x = x; r.position.z = z; r.visible = true; r.material.color.set(col); var s = rad || 1; r.scale.set(s, s, s);
}
function r3Overlays(V, G, mode, o, t) {
  var i, ri = 0;
  R3.rings.forEach(function (r) { r.visible = false; });
  R3.aim.visible = false; R3.tgt.visible = false;
  [R3.lnRed, R3.lnWhite, R3.shade].forEach(function (m) { m.visible = false; }); R3.box.visible = false;
  var lbl = $('varLbl'); if (lbl) lbl.classList.add('hidden');
  var lbl2 = $('varLbl2'); if (lbl2) lbl2.classList.add('hidden');
  R3.mark.visible = false; R3.beam.visible = false;
  if (o.review) { r3Review(V, G, o, t); return; }
  if (mode === 'pens' && M.pens && M.pens.vchk && M.pens.vchk.st >= 1) { r3PenVar(V); return; }
  if (mode === 'pens') return;
  for (i = 0; i < V.pl.length && ri < 2; i++) {                    // who you are playing
    var p = V.pl[i];
    if (!p.human || p.off) continue;
    var tm = V.T[p.team], isP2 = tm.in && p.team === 1;
    r3Ring(ri++, X3(p.x), Z3(p.y), isP2 ? 0x19c3e6 : 0xffd23f, 1 + 0.06 * Math.sin(t * 6));
    var A = o.aim && o.aim[p.team];
    if (A && p.hasBall) {
      var len = (70 + 80 * p.charge) * K3 + 0.6, a = A.ang;
      R3.aim.visible = true; R3.aim.position.set(X3(p.x), 0.07, Z3(p.y));
      R3.aim.rotation.y = -a; R3.aimShaft.scale.x = Math.max(0.5, len - 0.7); R3.aimShaft.position.x = R3.aimShaft.scale.x / 2 + 0.55; R3.aimHead.position.x = R3.aimShaft.scale.x + 0.85;
      if (A.target) { var m = V.pl[G.all.indexOf(A.target)]; if (m) { R3.tgt.visible = true; R3.tgt.position.set(X3(m.x), 0.07, Z3(m.y)); } }
    }
  }
}
function r3Flat(m, x0, z0, x1, z1, y) {                              // a flat strip between two points on the pitch
  var w = Math.abs(x1 - x0) || 0.12, d = Math.abs(z1 - z0) || 0.12;
  m.scale.set(w, d, 1); m.position.set((x0 + x1) / 2, y || 0.05, (z0 + z1) / 2); m.visible = true;
}
function r3Project(x, y, z) {
  var v = new THREE.Vector3(x, y, z).project(R3.cam);
  return { x: (v.x * 0.5 + 0.5) * R3.w, y: (-v.y * 0.5 + 0.5) * R3.h, vis: v.z < 1 };
}
function r3Label(txt, x, y, z, col, which) {
  var lbl = $(which ? 'varLbl2' : 'varLbl'); if (!lbl) return;
  var s = r3Project(x, y, z);
  if (!s.vis) { lbl.classList.add('hidden'); return; }
  lbl.textContent = txt; lbl.style.borderColor = col; lbl.style.left = clamp(s.x, 70, R3.w - 70) + 'px'; lbl.style.top = clamp(s.y, 40, R3.h - 40) + 'px'; lbl.classList.remove('hidden');
}
function r3BoxOutline(ti) {
  var bx0 = ti === 0 ? 0 : PW - BOXD, bx1 = ti === 0 ? BOXD : PW;
  var ex0 = X3(bx0), ex1 = X3(bx1), z0 = Z3(BOXY0), z1 = Z3(BOXY1), g = R3.box.children;
  R3.box.visible = true;
  g[0].scale.set(ex1 - ex0, 0.14, 1); g[0].position.set((ex0 + ex1) / 2, 0, z0); g[1].scale.set(ex1 - ex0, 0.14, 1); g[1].position.set((ex0 + ex1) / 2, 0, z1);
  g[2].scale.set(0.14, z1 - z0, 1); g[2].position.set(ex0, 0, (z0 + z1) / 2); g[3].scale.set(0.14, z1 - z0, 1); g[3].position.set(ex1, 0, (z0 + z1) / 2);
  g.forEach(function (e) { e.rotation.z = 0; });                       // the planes lie flat: x scale = length along x, y scale = length along z
}
// the goal-line view puts the ball exactly where the technology says it was
function r3ReviewBall(V, r) {
  var X = r.V;
  if (r.ph !== 'freeze' && r.ph !== 'verdict') return;
  if (X.kind === 'line' || (X.kind === 'goal' && X.reason === 'line')) {
    var over = X.kind === 'goal', cmv = (X.cm || 5) / 100, rad = 0.17, beyond = over ? rad + cmv : rad - cmv;
    V.ball.x = X.side === 0 ? -beyond / K3 : PW + beyond / K3; V.ball.y = PH / 2 + 8; V.ball.z = 0; V.ball.roll = 0;
  }
}
function r3Review(V, G, o, t) {
  var r = o.review, X = r.V, ft = r.ph === 'freeze' ? r.pt : -1, hw = PH / 2 * K3, hl = PW / 2 * K3, i, q;
  function idx(p) { return p ? G.all.indexOf(p) : -1; }
  function pul() { return 1.3 + 0.08 * Math.sin(t * 9); }
  var isLine = X.kind === 'line' || (X.kind === 'goal' && X.reason === 'line');
  if (X.kind === 'goal' && X.reason === 'offside') {
    var ai = idx(X.p), dir = G.T[X.team].dir;
    if (r.ph === 'play' || r.ph === 'freeze') { q = V.pl[ai]; if (q) r3Ring(0, X3(q.x), Z3(q.y), 0xffd23f, 1.3 + 0.08 * Math.sin(t * 9)); }
    if (ft >= 0 && ai >= 0) {
      var top = -1, second = -1, ti2 = -1, ti1 = -1;
      for (i = 0; i < V.pl.length; i++) {
        q = V.pl[i]; if (q.team === X.team || q.off) continue;
        var u = dir > 0 ? q.x : PW - q.x;
        if (u > top) { second = top; ti2 = ti1; top = u; ti1 = i; } else if (u > second) { second = u; ti2 = i; }
      }
      var ref = ti2 >= 0 ? V.pl[ti2] : null, att = V.pl[ai];
      if (ref && att) {
        var lx = X3(ref.x), ax = X3(att.x);
        R3.shade.material.opacity = 0.22 * clamp(ft / 0.7, 0, 1); r3Flat(R3.shade, lx, -hw, ax, hw, 0.04);
        r3Flat(R3.lnRed, lx - 0.06, -hw, lx + 0.06, hw, 0.06); r3Flat(R3.lnWhite, ax - 0.05, -hw, ax + 0.05, hw, 0.07);
        r3Ring(1, lx, Z3(ref.y), 0x19c3e6, 1.3);
        if (ft > 0.9) r3Label('OFFSIDE · ' + (X.margin != null ? X.margin * 0.0469 : Math.abs(ax - lx)).toFixed(2) + ' m', (lx + ax) / 2, 0.3, 0, '#ff3b5c');
      }
    }
  } else if (isLine) {                                              // goal-line technology: the camera looks straight down on the line
    if (r.ph === 'freeze' || r.ph === 'verdict') {
      var gs = X.side === 0 ? -1 : 1, gx = gs * hl, gh = GOALH / 2 * K3, gl = X.kind === 'goal';
      r3Flat(R3.lnWhite, gx - 0.03, -gh, gx + 0.03, gh, 0.07);
      r3Label(gl ? 'OVER THE LINE · ' + X.cm + ' cm' : 'NOT OVER · ' + X.cm + ' cm SHORT', gx - gs * 0.9, 0.2, Z3(PH / 2 + 8) - 0.9, gl ? '#06ffa5' : '#ff4d6d');
    }
  } else if (X.kind === 'goal' && X.reason === 'inplay') {           // the ball was nearly out: the line is lit up under it
    if (r.ph === 'freeze' || r.ph === 'verdict') {
      var ex = X3(X.x), ez = Z3(X.y);
      if (X.vert) { var lz = X.y < PH / 2 ? -hw : hw; r3Flat(R3.lnWhite, ex - 2.5, lz - 0.035, ex + 2.5, lz + 0.035, 0.07); }
      else { var lx2 = X.x < PW / 2 ? -hl : hl; r3Flat(R3.lnWhite, lx2 - 0.035, ez - 2.5, lx2 + 0.035, ez + 2.5, 0.07); }
      r3Ring(0, ex, ez, 0x06ffa5, 0.9);
      r3Label('STILL IN PLAY', ex, 0.2, ez + (X.vert ? (X.y < PH / 2 ? 1.1 : -1.1) : 1.1), '#06ffa5');
    }
  } else if (X.kind === 'hand' || (X.kind === 'goal' && X.reason === 'hand')) {
    var hi = idx(X.p), hq = V.pl[hi];
    if (r.ph !== 'verdict' && hq && !hq.off) {
      r3Ring(0, X3(hq.x), Z3(hq.y), 0xff4d6d, pul());
      if (ft >= 0) {
        var ay = 0.17 + (X.z || 16) * KZ;                                   // the height of the ball when it met the arm
        R3.mark.visible = true; R3.mark.position.set(X3(hq.x), ay, Z3(hq.y)); R3.mark.scale.setScalar(1 + 0.12 * Math.sin(t * 10));
        R3.beam.visible = true; R3.beam.position.set(X3(hq.x), ay / 2, Z3(hq.y)); R3.beam.scale.set(1, ay, 1);
        r3Label('HANDBALL', X3(hq.x), ay + 1.0, Z3(hq.y), '#ff4d6d');
        if (ft > 0.9) r3Label((X.truth && X.truth.deliberate) ? 'ARM REACHES FOR THE BALL' : ((X.truth && X.truth.offence) ? 'ARM AWAY FROM THE BODY' : 'ARM BY HIS SIDE'), X3(hq.x), 0.35, Z3(hq.y) + 0.7, '#ffd23f', 2);
      }
    }
    if (X.kind === 'hand' && X.box && ft >= 0) r3BoxOutline(X.team);
  } else {
    var fi = idx(X.f || X.p), vi = idx(X.v), wi = idx(X.wrong);
    if (r.ph !== 'verdict') {
      if (X.reason === 'identity') {
        q = V.pl[wi]; if (q) r3Ring(0, X3(q.x), Z3(q.y), 0xff9f43, pul());
        q = V.pl[fi]; if (q) r3Ring(1, X3(q.x), Z3(q.y), 0xff4d6d, 1.5);
        q = V.pl[vi]; if (q) r3Ring(2, X3(q.x), Z3(q.y), 0xffd23f, 1.3);
        if (ft >= 0) {
          if (V.pl[wi]) r3Label('BOOKED BY THE REFEREE', X3(V.pl[wi].x), 2.3, Z3(V.pl[wi].y), '#ff9f43');
          if (V.pl[fi]) r3Label(ft > 0.9 ? 'REAL OFFENDER' : 'FOUL', X3(V.pl[fi].x), 2.3, Z3(V.pl[fi].y), '#ff4d6d', 2);
        }
      } else {
        q = V.pl[fi]; if (q) r3Ring(0, X3(q.x), Z3(q.y), 0xff4d6d, pul());
        q = V.pl[vi]; if (q) r3Ring(1, X3(q.x), Z3(q.y), 0xffd23f, 1.3);
        if (ft >= 0 && V.pl[fi]) r3Label(X.reason === 'dive' ? 'CONTACT?' : 'FOUL', X3(V.pl[fi].x), 2.3, Z3(V.pl[fi].y), '#ff4d6d');
      }
    }
    if (X.kind === 'foul' && (X.reason === 'penalty' || X.reason === 'dive') && ft >= 0) {
      r3BoxOutline(X.f.team.idx);
      r3Ring(2, X3(X.x), Z3(X.y), 0xffffff, 0.45);
      if (ft > 0.9) {
        if (X.reason === 'dive') r3Label('NO CONTACT', X3(X.x), 1.2, Z3(X.y) - 0.6, '#ff9f43');
        else r3Label(X.truth.box ? 'INSIDE THE AREA' : 'OUTSIDE THE AREA', X3(X.x), 1.2, Z3(X.y) - 0.6, X.truth.box ? '#ffd23f' : '#ff9f43');
      }
    }
  }
}
// the keeper stood in front of his line: the goal line is lit up and he is ringed
function r3PenVar(V) {
  var hl = PW / 2 * K3, gh = GOALH / 2 * K3, gk = M.pens.e ? V.pl[M.G.all.indexOf(M.pens.e.gk)] : null;
  r3Flat(R3.lnWhite, hl - 0.05, -gh, hl + 0.05, gh, 0.07);
  if (gk) {
    r3Ring(0, X3(gk.x), Z3(gk.y), 0xff4d6d, 1.4);
    if (M.pens.vchk.st >= 1) r3Label('OFF HIS LINE · ' + M.pens.vchk.cm + ' cm', X3(gk.x) - 0.6, 0.25, Z3(gk.y) + 0.9, '#ff4d6d');
  }
}

// ---- the penalty scene: always the right-hand goal; the spot is drawn nine metres out so the camera can sit behind the taker ------------------
function r3PensX(x) { var d2 = PW - x; return d2 >= 0 ? PW - d2 * ((9 / K3) / PSPOT) : x; }
function r3PensView(G) {
  var P = M.pens, c = P.cur, V = viewFromMatch(G), i, v, n, wn = 0, others = [0, 0];
  var spotX = PW - 9 / K3, runX = spotX - 4.4 / K3, hitX = spotX - 0.78 / K3;
  var t = c ? (P.phase === 'anim' ? P.pt : (P.phase === 'after' ? 9 : 0)) : 0;
  var kiI = c ? c.ki : (P.single && P.e ? G.all.indexOf(P.e.taker) : -1), giI = c ? c.gi : (P.single && P.e ? G.all.indexOf(P.e.gk) : -1);
  var win = (P.phase === 'end') ? (P.sc[0] > P.sc[1] ? 0 : 1) : -1;
  for (i = 0; i < V.pl.length; i++) {
    v = V.pl[i];
    v.vx = v.vy = 0; v.speed = 0; v.tackleT = 0; v.diveT = 0; v.stunT = 0; v.kickAnim = 0; v.charge = 0; v.human = false; v.hasBall = false; v.sprinting = false; v.celeb = 0; v.run = 0; v.off = false;
    if (i === kiI || i === giI) continue;
    if (win >= 0) {                                                   // the winners line up in front of the camera and celebrate
      if (v.team !== win) { v.off = true; continue; }
      n = wn++; v.x = PW - 8.6 / K3 + (n % 2) * 1.6 / K3; v.y = PH / 2 + (n - 2) * 1.7 / K3; v.face = 0; v.celeb = 1;
    } else if (P.single && P.e) {                                     // a penalty inside the match: both sides wait at the edge of the area
      n = others[v.team]++;
      var side = (n % 2) ? 1 : -1, row = Math.floor(n / 2), atk = v.team === P.e.team;
      v.x = PW - 6.7 / K3 - (atk ? 0 : 1.3 / K3) - row * 0.9 / K3; v.y = PH / 2 + side * (4.0 + row * 1.7 + (atk ? 0 : 0.6)) / K3; v.face = 0;
    } else v.off = true;                                              // the rest of a shootout wait on the halfway line, out of shot
  }
  var kv = kiI >= 0 ? V.pl[kiI] : null, gv = giI >= 0 ? V.pl[giI] : null;
  if (kv) {
    var ku = clamp(t / 0.55, 0, 1);
    kv.x = lerp(runX, hitX, ku); kv.y = PH / 2 + 1.0 / K3 * (1 - ku); kv.face = Math.atan2(PH / 2 - kv.y, spotX - kv.x);
    kv.run = (ku < 1 && t > 0) ? t * 3.4 : 0; kv.speed = (ku < 1 && t > 0) ? 180 : 0; kv.kickAnim = (t >= 0.55 && t < 0.8) ? 0.15 : 0;
  }
  if (gv) {
    var ka = pensKeeperAt(c && c.zk >= 0 ? c : { zk: 1, kshift: 0, kamp: 58 }, c && c.zk >= 0 ? t : (P.pt || 0) * 0.6);
    gv.x = r3PensX(ka.x); gv.y = ka.y; gv.diveT = ka.diveT; gv.diveDir = ka.diveDir; gv.face = Math.PI;
  }
  var B = P.ball;
  V.ball = { x: r3PensX(B.x), y: B.y, z: B.z * 1.25, roll: B.roll, vx: 0, vy: 0 };
  if (!c || P.phase === 'intro' || P.phase === 'pick') { V.ball.x = spotX; V.ball.y = PH / 2; V.ball.z = 0; }
  return V;
}

// ---- one frame ---------------------------------------------------------------------------------------------------------------------------
function r3Draw(V, G, mode, dt, o) {
  r3Resize();
  r3Kits(V);
  var i, t = o.t || 0;
  for (i = 0; i < V.pl.length; i++) {
    var P = R3.pl[i], v = V.pl[i];
    if (!P) continue;
    if (v.off) { P.g.visible = false; P.blob.visible = false; continue; }
    P.g.visible = true; r3Pose(P, v, t);
  }
  if (o.review) r3ReviewBall(V, o.review);
  r3Ball(V.ball, dt);
  r3Camera(mode, V, G, dt, o);
  r3Overlays(V, G, mode, o, t);
  R3.rend.render(R3.scene, R3.cam);
}
function r3Show(on) {
  var cv = $('pitch3d');
  if (!cv || R3.shown === on) return;
  R3.shown = on; cv.classList.toggle('on', on);
  if (!on) { R3.mode = ''; var lbl = $('varLbl'); if (lbl) lbl.classList.add('hidden'); var lb2 = $('varLbl2'); if (lb2) lb2.classList.add('hidden'); }
}

// ---- when to use it (called by the match runtime each frame) -------------------------------------------------------------------------------
function spUpdate(G, st) {
  var R0 = G.restart, kind = '';
  if (st === 'play' && G.phase === 'restart' && R0) {
    if (R0.type === 'goalkick') kind = 'goalkick';
    else if (R0.type === 'freekick' && R0.shoot) kind = 'freekick';
  }
  var sp = M.sp;
  if (kind) { if (!sp || sp.R !== R0) M.sp = sp = { kind: kind, R: R0, t0: M.t, endT: 0, team: R0.team, x: R0.x, y: R0.y }; }
  else if (sp && !sp.endT) sp.endT = M.t + (sp.kind === 'freekick' ? 2.4 : (G.T[sp.team].human ? 1.9 : 1.1));
  if (sp && sp.endT && (M.t > sp.endT || (st === 'play' && (G.phase === 'halftime' || G.phase === 'over')))) M.sp = sp = null;
  return sp ? sp.kind : '';
}
function r3Mode(G, st) {
  if (!UI.set.fx3d || R3.failed || !st) return '';
  if (st === 'replay' && M.rp) return 'replay';
  if (st === 'var' && M.vr && M.vr.frames.length > 1) return 'var';
  if (st === 'pens' && M.pens) return 'pens';
  if (st === 'play') return spUpdate(G, st);
  if (M.sp) M.sp = null;
  return '';
}

// the stick is read against the screen, not the pitch, while a 3D camera that is not square to the pitch is up (free kicks, goal kicks)
function r3InputRot() {
  if (!R3.shown || !M || !M.sp || !R3.cp) return null;
  var fx = R3.ct.x - R3.cp.x, fz = R3.ct.z - R3.cp.z, m = Math.sqrt(fx * fx + fz * fz);
  if (m < 0.05) return null;
  return { fx: fx / m, fz: fz / m };
}
function r3Fail(err, slow) {
  try { console.error(err); } catch (e) {}
  R3.failed = true; R3.ok = false; r3Show(false); if (M) M.sp = null;
  try { toast(slow ? '3D is too slow on this device, back to the 2D view' : '3D view is not available here, staying in 2D', 3200); } catch (e2) {}
}

/* ======================================================================
   ARCADE CUP  -  end of match: summary, records, cup progress, result screen
   ====================================================================== */
function motmOf(G, winner) {
  var cands = [], best = null, bs = -1;
  G.all.forEach(function (p) { cands.push({ name: p.name, team: p.team.idx, s: p.stats }); });
  (G.retired || []).forEach(function (r) { cands.push({ name: r.name, team: r.team, s: r.stats }); });
  cands.forEach(function (c) {
    var s = c.s, sc = s.goals * 3 + s.assists * 2 + s.saves * 0.7 + s.tackles * 0.5 + s.onTarget * 0.25 + s.passes * 0.03;
    if (winner === c.team) sc += 1.2;
    if (sc > bs) { bs = sc; best = c; }
  });
  if (!best) return null;
  var s = best.s, bits = [];
  if (s.goals) bits.push(s.goals + (s.goals === 1 ? ' goal' : ' goals'));
  if (s.assists) bits.push(s.assists + (s.assists === 1 ? ' assist' : ' assists'));
  if (s.saves) bits.push(s.saves + (s.saves === 1 ? ' save' : ' saves'));
  if (s.tackles) bits.push(s.tackles + (s.tackles === 1 ? ' tackle' : ' tackles'));
  return { name: best.name, team: best.team, line: bits.slice(0, 2).join(' · ') };
}

function makeSummary(G, pens) {
  var sc = [G.score[0], G.score[1]];
  var winner = sc[0] > sc[1] ? 0 : (sc[1] > sc[0] ? 1 : -1);
  if (pens) winner = pens.a > pens.b ? 0 : 1;
  var goals = G.goals.map(function (g) {
    return { team: g.team, name: g.sn || g.scorer.name, sname: g.ss || g.scorer.sname, minute: g.minute, og: g.og, dist: g.dist, assist: g.an != null ? g.an : (g.assist ? g.assist.sname : '') };
  });
  var st = [0, 1].map(function (i) {
    var s = G.T[i].stats;
    return { shots: s.shots, onTarget: s.onTarget, passes: s.passes, passOK: s.passOK, tackles: s.tackles, saves: s.saves, corners: s.corners, poss: s.poss,
             fouls: s.fouls || 0, yellows: s.yellows || 0, reds: s.reds || 0, offsides: s.offsides || 0 };
  });
  return {
    mode: M.mode, home: G.cfg.home, away: G.cfg.away, score: sc, pens: pens || null, winner: winner, goals: goals, st: st, diff: G.diff,
    maxDeficit: [M.maxDef[0], M.maxDef[1]], cupWon: false, cupFinished: false, players: M.players, roundName: M.roundName, lenSec: G.lenSec,
    how: G.result ? G.result.how : 'ft', motm: motmOf(G, winner), kits: [G.T[0].color, G.T[1].color], statsHTML: statsHTML(G),
    rules: G.rules, ref: { cards: G.ref.cards.slice(), pens: G.ref.pens.slice(), pensScored: G.ref.pensScored.slice(), varChecks: G.ref.varChecks, varOver: G.ref.varOver, varGoalsOff: G.ref.varGoalsOff.slice(), varBy: JSON.parse(JSON.stringify(G.ref.varBy || {})) }
  };
}

function finishGame(pens) {
  if (!M || M.finished) return;
  M.finished = true;
  var G = M.G, sum = makeSummary(G, pens), fresh = [], cupRes = null, o = M.o;
  try {
    if (M.mode === 'cup' && UI.cup && UI.cup.state === 'active') {
      cupRes = cupApply(UI.cup, sum);
      sum.cupFinished = cupRes.finished; sum.cupWon = cupRes.won;
      lsSet(KEY_CUP, UI.cup);
    }
    if (M.players === 1) fresh = applyResult(sum);
  } catch (err) { try { console.error(err); } catch (e) {} }
  LAST_OPTS = o;
  stopMatch();
  showResult(sum, fresh, cupRes, o);
}

function jingle(win) {
  try {
    if (win) {
      [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.12, i * 0.12); });
      tone(1047, 0.7, 'triangle', 0.1, 0.52); tone(784, 0.7, 'triangle', 0.07, 0.52);
    } else { tone(330, 0.3, 'triangle', 0.1, 0); tone(262, 0.55, 'triangle', 0.1, 0.26); }
  } catch (e) {}
}

function scorerHTML(goals, team) {
  var order = [], map = {};
  goals.forEach(function (g) {
    if (g.team !== team) return;
    var key = g.sname + (g.og ? '|og' : '');
    if (!map[key]) { map[key] = { name: g.sname, og: g.og, mins: [] }; order.push(key); }
    map[key].mins.push(g.minute + "'");
  });
  if (!order.length) return '<small>–</small>';
  return order.map(function (k) {
    var s = map[k];
    return '⚽ ' + esc(s.name) + (s.og ? ' (OG)' : '') + ' <small>' + s.mins.join(' ') + '</small>';
  }).join('<br>');
}

function refereeHTML(sum) {
  var R = sum.ref;
  if (!R) return '';
  var bits = [];
  if (R.cards.length) bits.push(R.cards.map(function (c) { return '<span class="cdot ' + (c.color === 'red' ? 'r' : 'y') + '"></span>' + esc(c.sname) + ' ' + c.minute + "'"; }).join(' · '));
  if (R.pens[0] + R.pens[1]) bits.push('Penalties: ' + esc(sum.home.name) + ' ' + R.pensScored[0] + '/' + R.pens[0] + ' · ' + esc(sum.away.name) + ' ' + R.pensScored[1] + '/' + R.pens[1]);
  if (R.varChecks) bits.push('📺 VAR: ' + R.varChecks + (R.varChecks === 1 ? ' check' : ' checks') + (R.varOver ? ' · ' + R.varOver + (R.varOver === 1 ? ' decision' : ' decisions') + ' changed' : '') + varBreakdown(R.varBy));
  return bits.length ? '<div class="note ref-note">' + bits.join('<br>') + '</div>' : '';
}

function showResult(sum, fresh, cupRes, o) {
  $('game').classList.add('hidden'); hideModal(); clearOvl();
  var box = $('result');
  var win = sum.winner === 0, lose = sum.winner === 1, one = sum.players === 1, cup = sum.mode === 'cup';
  var title, col, sub = [];
  if (one) { title = win ? 'VICTORY!' : (lose ? 'DEFEAT' : 'DRAW'); col = win ? '#06ffa5' : (lose ? '#ff4d6d' : '#ffd23f'); }
  else if (sum.players === 2) { title = win ? 'PLAYER 1 WINS!' : (lose ? 'PLAYER 2 WINS!' : 'DRAW'); col = '#ffd23f'; }
  else { title = 'FULL TIME'; col = '#ffffff'; }
  if (cup && cupRes) {
    if (cupRes.won) { title = 'CUP WINNERS!'; col = '#ffd23f'; }
    else if (cupRes.finished) { title = 'KNOCKED OUT'; col = '#ff4d6d'; }
    else { title = 'THROUGH!'; col = '#06ffa5'; }
  }
  if (sum.roundName) sub.push(sum.roundName);
  if (one) sub.push(DIFFS[sum.diff].name);
  sub.push(sum.how === 'golden' ? 'won by a golden goal' : (sum.how === 'et' ? 'after extra time' : 'full time'));

  var h = '<div class="panel" style="max-width:660px;margin:18px auto 0;position:relative">';
  h += '<div class="res-title" style="color:' + col + '">' + title + '</div>';
  h += '<div class="center note">' + esc(sub.join(' · ')) + '</div>';
  h += '<div class="res-score"><div class="tn">' + shirtSVG(sum.kits[0], 54) + '<br>' + esc(sum.home.name) + '</div><div class="n">' + sum.score[0] + ' – ' + sum.score[1] +
    '</div><div class="tn">' + shirtSVG(sum.kits[1], 54) + '<br>' + esc(sum.away.name) + '</div></div>';
  if (sum.pens) h += '<div class="center" style="font-family:\'Fredoka One\',cursive;color:var(--a2);margin:-2px 0 8px">' + sum.pens.a + ' – ' + sum.pens.b + ' on penalties</div>';
  h += '<div class="scorers"><div>' + scorerHTML(sum.goals, 0) + '</div><div>' + scorerHTML(sum.goals, 1) + '</div></div>';
  if (sum.motm) {
    var mt = sum.motm.team === 0 ? sum.home.name : sum.away.name;
    h += '<div class="center note" style="margin-bottom:8px">⭐ Man of the match: <b style="color:var(--text)">' + esc(sum.motm.name) + '</b> (' + esc(mt) + ')' + (sum.motm.line ? ' · ' + esc(sum.motm.line) : '') + '</div>';
  }
  h += sum.statsHTML + refereeHTML(sum);
  fresh.forEach(function (a) {
    h += '<div class="unlock"><span class="ic">' + a.ic + '</span><div><b>Achievement unlocked: ' + esc(a.t) + '</b><div class="note">' + esc(a.d) + '</div></div></div>';
  });
  if (cup && cupRes) {
    var cp = UI.cup, um = cp && !cupRes.finished ? cupUserMatch(cp) : null, nx = '';
    if (cupRes.won) nx = '🏆 You won the Arcade Cup!';
    else if (cupRes.finished) nx = cp && cp.champion ? teamBy(cp.champion).name + ' went on to win the cup.' : 'Your cup run is over.';
    else if (um) nx = 'Next: ' + ROUND_NAMES[cp.round] + ' against ' + teamBy(um.m.a === cp.user ? um.m.b : um.m.a).name + '.';
    h += '<div class="center note" style="margin-top:10px">' + esc(nx) + '</div>';
  }
  h += '<div class="row" style="justify-content:center;margin-top:16px">';
  if (cup) h += '<button class="btn big" id="rsMain">' + (cupRes && !cupRes.finished ? '▶ Continue' : '🏆 Cup bracket') + '</button>';
  else h += '<button class="btn big" id="rsMain">🔁 Rematch</button>';
  h += '<button class="btn alt" id="rsMenu">☰ Menu</button></div></div>';
  box.innerHTML = h;
  box.classList.remove('hidden');
  $('rsMain').onclick = function () { if (cup) showMenu('cup'); else launchMatch(o); };
  $('rsMenu').onclick = function () { showMenu(cup ? 'cup' : 'quick'); };
  window.scrollTo(0, 0);
  if (one && sum.winner !== -1) jingle(cup ? !!(cupRes && (!cupRes.finished || cupRes.won)) : win);
  else if (sum.players === 2) jingle(true);
}

/* ======================================================================
   ARCADE CUP  -  start-up
   ====================================================================== */
function bootNum(v, d, lo, hi) { v = parseInt(v, 10); return isNaN(v) ? d : clamp(v, lo, hi); }
function validCup(c) {
  try {
    if (!c || typeof c !== 'object' || !c.rounds || c.rounds.length !== 3 || !UI.byId[c.user]) return false;
    if (c.state !== 'active' && c.state !== 'won' && c.state !== 'out') return false;
    for (var r = 0; r < 3; r++) {
      if (!c.rounds[r] || c.rounds[r].length !== (r === 0 ? 4 : (r === 1 ? 2 : 1))) return false;
      for (var i = 0; i < c.rounds[r].length; i++) {
        var m = c.rounds[r][i];
        if ((m.a && !UI.byId[m.a]) || (m.b && !UI.byId[m.b])) return false;
      }
    }
    if (c.state === 'active' && !cupUserMatch(c)) return false;
    return true;
  } catch (e) { return false; }
}

var BOOT_ERR = [];
function bootStep(name, fn) {
  try { fn(); return true; }
  catch (e) { BOOT_ERR.push(name + ': ' + (e && e.message ? e.message : e)); try { console.error('start-up step "' + name + '" failed', e); } catch (e2) {} return false; }
}
function lineupsClean(l) {
  var o = {}, id;
  if (!l || typeof l !== 'object' || l instanceof Array) return o;
  for (id in l) {
    var v = l[id];
    if (v && typeof v === 'object' && v.s instanceof Array && v.s.length === 5 && v.s.every(function (n) { return typeof n === 'string'; })) {
      o[id] = { s: v.s.slice(), b: (v.b instanceof Array ? v.b : []).filter(function (n) { return typeof n === 'string'; }).slice(0, 3) };
    }
  }
  return o;
}
function bootLoad() {                                    // the saved settings and cup, checked as they are read
  var s = lsGet(KEY_SET, null);
  if (s && typeof s === 'object') { for (var k in UI.set) if (s[k] !== undefined) UI.set[k] = s[k]; }
  UI.set.players = bootNum(UI.set.players, 1, 0, 2);
  var dv0 = parseInt(UI.set.diff, 10);
  UI.set.diff = (dv0 >= 0 && dv0 <= 3) || dv0 === CUSTOM_DIFF ? dv0 : 1;
  UI.set.speed = spdClamp(UI.set.speed);
  UI.set.cd = cdClean(UI.set.cd);
  UI.set.keys = keysClean(UI.set.keys);
  UI.set.lineups = lineupsClean(UI.set.lineups);
  applyCustomDiff();
  UI.set.style = bootNum(UI.set.style, 0, 0, 2);
  UI.set.len = [120, 180, 300].indexOf(parseInt(UI.set.len, 10)) >= 0 ? parseInt(UI.set.len, 10) : 180;
  UI.set.sound = UI.set.sound !== false;
  UI.set.fx3d = UI.set.fx3d !== false;
  var rr = UI.set.rules;
  UI.set.rules = { fouls: !rr || rr.fouls !== false, offside: !rr || rr.offside !== false, vr: !rr || rr.vr !== false, busy: !!(rr && rr.busy) };
  UI.set.cupPool = typeof UI.set.cupPool === 'string' ? UI.set.cupPool : 'all';
  UI.you = teamBy(typeof UI.set.you === 'string' ? UI.set.you : '', 'c:Arsenal');
  UI.opp = teamBy(typeof UI.set.opp === 'string' ? UI.set.opp : '', 'c:Man City');
  if (UI.you === UI.opp && UI.teams.length > 1) UI.opp = UI.teams[1];
  var cup = lsGet(KEY_CUP, null);
  UI.cup = validCup(cup) ? cup : null;
  if (!UI.cup && cup) { try { localStorage.removeItem(KEY_CUP); } catch (e) {} }
  AUD.enabled = UI.set.sound;
}
function bootNote() {                                    // a start-up step failed: say so on the menu, with a way out
  try {
    var m = $('menu'), d = document.createElement('div');
    d.className = 'panel'; d.style.cssText = 'border:1.5px solid #ff6b6b;margin-bottom:10px';
    d.innerHTML = '<div class="note"><b>Start-up problem:</b> ' + esc(BOOT_ERR.join(' · ')) + '. Part of this page may not work. <button class="btn alt" id="bootReset" style="margin-left:8px">Reset saved settings</button></div>';
    m.insertBefore(d, m.firstChild);
    $('bootReset').onclick = function () { hardRefresh(true); };
  } catch (e) {}
}
// asks the server which build is newest; a browser holding an older copy of this page is told so, with a one-tap update
function checkUpdate() {
  if (!window.fetch || !window.Promise || location.protocol === 'file:') return;
  fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (!j || typeof j.arcade !== 'number' || j.arcade <= BUILD.n) return;
    var m = $('menu'), d = document.createElement('div');
    d.className = 'panel'; d.style.cssText = 'border:1.5px solid #ffd23f;margin-bottom:10px';
    d.innerHTML = '<div class="note"><b>🆕 A newer version of the Arcade is on the server</b> (build ' + j.arcade + '; this page is build ' + BUILD.n + '). <button class="btn" id="updNow" style="margin-left:8px">Update now</button></div>';
    m.insertBefore(d, m.firstChild);
    $('updNow').onclick = function () { hardRefresh(false); };
  }).catch(function () {});
}
function boot() {
  try {
    if (!window.NOMDB) throw new Error('database.js did not load');
    initTeams();
    if (!UI.teams.length) throw new Error('the database holds no teams');
  } catch (err) {
    $('menu').innerHTML = '<div class="panel center" style="margin-top:30px"><div class="h2">Arcade Cup could not start</div><div class="note">' + esc(err && err.message) +
      '. Keep database.js in the same folder as this page.</div></div>';
    return;
  }
  if (!bootStep('saved settings', bootLoad)) {           // unreadable saved data: start again from the defaults
    try { UI.set = JSON.parse(SET_DEFAULT); localStorage.removeItem(KEY_SET); localStorage.removeItem(KEY_CUP); } catch (e0) {}
    bootStep('default settings', bootLoad);
  }
  bootStep('pitch canvas', function () { initRender($('pitch')); });          // first, so a menu problem can never leave a match without a pitch

  bootStep('touch check', function () {
    try { if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('has-touch'); } catch (e2) {}
    window.addEventListener('touchstart', function () { document.body.classList.add('has-touch'); }, { passive: true });
  });
  bootStep('menu buttons', wireMenu);
  bootStep('touch buttons', wireTouch);
  if (!bootStep('menu', renderMenu)) {                   // a saved line-up, key map or difficulty can upset the menu: forget those and try once more
    UI.set.lineups = {}; UI.set.keys = null; UI.set.cd = cdClean(null);
    try { applyCustomDiff(); lsSet(KEY_SET, UI.set); } catch (e5) {}
    bootStep('menu (again)', renderMenu);
  }
  bootStep('sound buttons', updateMuteBtns);

  bootStep('keyboard', function () {
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', function () { clearSrc(); clearTouch(); });
  });
  bootStep('gamepad', function () {
    window.addEventListener('gamepadconnected', function () { PADS = true; });
    try { var gp = navigator.getGamepads && navigator.getGamepads(); if (gp) for (var gi = 0; gi < gp.length; gi++) if (gp[gi]) PADS = true; } catch (e3) {}
  });
  bootStep('pause on hide', function () {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && M && (M.state === 'play' || M.state === 'intro' || M.state === 'count' || M.state === 'replay' || M.state === 'pens' || M.state === 'var')) togglePause();
    });
    var firstTouch = function () { try { audInit(); } catch (e4) {} };
    document.addEventListener('pointerdown', firstTouch, { once: true });
  });
  bootStep('match buttons', function () {
    $('btnPause').onclick = function () { togglePause(); this.blur(); };
    $('btnSub').onclick = function () { this.blur(); openSubsKey(); };
    $('btnMute').onclick = function () { toggleMute(); this.blur(); };
    $('navMute').onclick = function () { toggleMute(); this.blur(); };
    $('skipBtn').onclick = function () { if (M && M.state === 'var') skipVar(); else endReplay(); this.blur(); };
    $('stageWrap').addEventListener('pointerdown', function () { if (M && (M.state === 'intro' || M.state === 'count')) skipIntro(); });
  });
  bootStep('build label', function () { $('buildTag').textContent = 'Build ' + BUILD.n + ' · ' + BUILD.date; });
  if (BOOT_ERR.length) bootNote();
  bootStep('update check', checkUpdate);
}

boot();
