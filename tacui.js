/* tacui.js — drives the Tactics Simulator page: team pickers (clubs and nations from the database), match set-up, the real-time loop that steps the engine
   and draws it (3D through T3, or the flat 2D pitch when WebGL is missing), the HUD, events, half-time / full-time and the settings. */
(function () {
  'use strict';
  var D = window.TSDATA, TS = window.TS, DB = window.NOMDB, $ = PAN.$, h = PAN.h, esc = PAN.esc, toast = PAN.toast, clamp = D.clamp;
  var SPEEDS = [0.5, 1, 2, 4, 8, 16, 32], DT = TS.DT;
  var CLUBS = [], NATIONS = [], SEL = [null, null], FILT = [{ kind: 'club', league: '', q: '' }, { kind: 'club', league: '', q: '' }], use3d = false, flat = null, radar = null, lastT = 0;
  var tickerItems = [], bannerT = 0, lastHud = { clock: '', phase: '', a: -1, b: -1 }, ff = null, htShown = false, ftShown = false, lastSetup = null, engineError = null;
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* =============================== data: clubs and nations =============================== */
  function squadChip(info) {
    var n = info.players.length;
    return n >= 16 ? ['Full squad · ' + n, 'g'] : n >= 11 ? [n + ' real + fill-ins', 'y'] : n > 0 ? [n + ' real + fill-ins', 'r'] : ['fill-ins only', 'r'];
  }
  function pickNationSquad(ps) {
    var seen = {}, uniq = []; ps.sort(function (a, b) { return b.ovr - a.ovr; }).forEach(function (p) { if (!seen[p.name]) { seen[p.name] = 1; uniq.push(p); } });
    var groups = { GK: ['GK'], DEF: ['CB', 'LB', 'RB'], MID: ['CDM', 'CM', 'CAM', 'LM', 'RM'], ATT: ['LW', 'RW', 'ST', 'CF'] }, quota = { GK: 3, DEF: 8, MID: 7, ATT: 6 }, out = [], used = {};
    Object.keys(groups).forEach(function (g) { var n = 0; uniq.forEach(function (p) { if (n < quota[g] && groups[g].indexOf(p.pos) >= 0) { out.push(p); used[p.name] = 1; n++; } }); });
    uniq.forEach(function (p) { if (out.length < 24 && !used[p.name]) { out.push(p); used[p.name] = 1; } });
    return out;
  }
  function buildLists() {
    var byFlag = {};
    DB.leagues.forEach(function (l) {
      l.clubs.forEach(function (c) {
        CLUBS.push({ kind: 'club', name: c.name, emoji: c.emoji || '⚽', color: c.color || '#888888', rating: c.rating || 70, players: c.players || [], league: l.name, stadium: c.stadium, cap: c.cap, city: c.city, style: '' });
        (c.players || []).forEach(function (p) { (byFlag[p.nat] = byFlag[p.nat] || []).push(p); });
      });
    });
    DB.nations.forEach(function (n) {
      NATIONS.push({ kind: 'nation', name: n.name, emoji: n.flag || '🏳', color: n.color || '#888888', rating: n.rating || 70, players: pickNationSquad((byFlag[n.flag] || []).slice()), league: n.conf || '', style: n.style || '', manager: n.manager, stars: n.stars });
    });
  }
  function quality(i) { var n = i.players.length; return n >= 16 ? 2 : n >= 11 ? 1 : 0; }
  function listFor(i) {
    var f = FILT[i], src = f.kind === 'club' ? CLUBS : NATIONS, q = f.q.trim().toLowerCase();
    return src.filter(function (x) { return (!f.league || x.league === f.league) && (!q || x.name.toLowerCase().indexOf(q) >= 0 || (x.city || '').toLowerCase().indexOf(q) >= 0); })
      .sort(function (a, b) { return quality(b) - quality(a) || b.rating - a.rating || (a.name < b.name ? -1 : 1); });
  }

  /* =============================== set-up screen =============================== */
  function buildSide(i) {
    var root = $(i ? 'sideB' : 'sideA'); root.innerHTML = '';
    root.appendChild(h('h3', '', i ? 'Team B — opponent' : 'Team A — your side'));
    var pk = h('div', 'pick'); pk.id = 'pick' + i; root.appendChild(pk);
    var tabs = h('div', 'tabs'); [['club', '🏟 Clubs'], ['nation', '🌍 Nations']].forEach(function (x) { var b = h('button', 'nbtn sm', x[1]); b.dataset.kind = x[0]; b.onclick = function () { FILT[i].kind = x[0]; FILT[i].league = ''; fillLeagues(i); updateList(i); markTabs(i); }; tabs.appendChild(b); }); tabs.id = 'tabs' + i; root.appendChild(tabs);
    var row = h('div', 'row'), sl = h('select'); sl.id = 'lg' + i; sl.onchange = function () { FILT[i].league = sl.value; updateList(i); }; row.appendChild(sl);
    var q = h('input'); q.type = 'text'; q.placeholder = 'Search…'; q.oninput = function () { FILT[i].q = q.value; updateList(i); }; row.appendChild(q);
    var rnd = h('button', 'nbtn sm', '🎲'); rnd.title = 'Random side from this list'; rnd.style.flex = '0 0 auto'; rnd.onclick = function () { var l = listFor(i).filter(function (x) { return quality(x) >= 1; }); if (l.length) choose(i, l[Math.floor(Math.random() * l.length)]); }; row.appendChild(rnd);
    root.appendChild(row);
    var list = h('div', 'list'); list.id = 'list' + i; root.appendChild(list);
    fillLeagues(i); markTabs(i); updateList(i); updatePick(i);
  }
  function markTabs(i) { Array.prototype.forEach.call($('tabs' + i).children, function (b) { b.classList.toggle('on', b.dataset.kind === FILT[i].kind); }); }
  function fillLeagues(i) {
    var sl = $('lg' + i), src = FILT[i].kind === 'club' ? CLUBS : NATIONS, seen = {}, opts = [];
    src.forEach(function (x) { if (x.league && !seen[x.league]) { seen[x.league] = 1; opts.push(x.league); } });
    sl.innerHTML = '<option value="">' + (FILT[i].kind === 'club' ? 'All leagues' : 'All confederations') + '</option>' + opts.map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('');
  }
  function updateList(i) {
    var list = $('list' + i); list.innerHTML = ''; var l = listFor(i), frag = document.createDocumentFragment();
    l.forEach(function (x) {
      var c = squadChip(x), r = h('div', 'li' + (SEL[i] === x ? ' sel' : ''));
      r.innerHTML = '<span style="font-size:1.1rem">' + esc(x.emoji) + '</span><span class="n">' + esc(x.name) + '</span><span class="chip ' + c[1] + '">' + c[0] + '</span><span class="chip">' + x.rating + '</span>';
      r.onclick = function () { choose(i, x); }; frag.appendChild(r);
    });
    if (!l.length) frag.appendChild(h('div', 'li', 'Nothing matches.'));
    list.appendChild(frag);
  }
  function updatePick(i) {
    var x = SEL[i], pk = $('pick' + i); if (!x) { pk.innerHTML = '<div class="note">Pick a side below.</div>'; return; }
    var c = squadChip(x), top = x.players.slice().sort(function (a, b) { return b.ovr - a.ovr; }).slice(0, 3).map(function (p) { return esc(p.name.split(' ').slice(-1)[0]) + ' ' + p.ovr; }).join(' · ');
    pk.style.borderLeftColor = x.color; pk.innerHTML = '<div class="em">' + esc(x.emoji) + '</div><div><b>' + esc(x.name) + '</b><small>' + esc(x.kind === 'club' ? (x.league + (x.stadium ? ' · ' + x.stadium : '')) : (x.league + (x.manager ? ' · ' + x.manager : ''))) + '</small><small>Rating ' + x.rating + ' · <span class="chip ' + c[1] + '">' + c[0] + '</span></small>' + (top ? '<small>' + top + '</small>' : '') + '</div>';
  }
  function choose(i, x) { SEL[i] = x; updatePick(i); updateList(i); }
  function findTeam(spec) { if (!spec) return null; var src = spec.kind === 'nation' ? NATIONS : CLUBS; for (var i = 0; i < src.length; i++) if (src[i].name === spec.name) return src[i]; return null; }
  function initSetup() {
    buildLists(); var last = load('nom_tacsim_last', null);
    SEL[0] = findTeam(last && last.a) || findTeam({ kind: 'club', name: 'Arsenal' }) || listFor(0)[0];
    SEL[1] = findTeam(last && last.b) || findTeam({ kind: 'club', name: 'Real Madrid' }) || listFor(1)[1];
    if (last) { if (last.a) FILT[0].kind = last.a.kind; if (last.b) FILT[1].kind = last.b.kind; ['oCtl', 'oVenue', 'oKO', 'oSubs', 'oNight'].forEach(function (k) { if (last[k] != null) $(k).value = last[k]; }); }
    buildSide(0); buildSide(1); showHist();
  }
  function showHist() {
    var hs = load('nom_tacsim_hist', []); if (!hs.length) { $('histNote').textContent = ''; return; }
    $('histNote').innerHTML = 'Last results: ' + hs.slice(-4).reverse().map(function (r) { return esc(r.a) + ' <b>' + r.sa + '–' + r.sb + '</b> ' + esc(r.b); }).join(' &nbsp;·&nbsp; ');
  }

  /* =============================== starting a match =============================== */
  function mkSide(info, rival, seed, user, maxSubs) {
    var ai = TS.aiSetup(info.players, info.rating, rival.rating, info.style || '', seed);
    return { name: info.name, emoji: info.emoji, color: info.color, rating: info.rating, style: info.style || '', players: info.players, form: ai.form, inst: ai.inst, roles: ai.roles, ai: !user, maxSubs: maxSubs, _preset: ai.preset };
  }
  function startMatch(carry) {
    var A = SEL[0], B = SEL[1]; if (!A || !B) { toast('Pick two teams first'); return; }
    var ctl = $('oCtl').value, seedTxt = $('oSeed').value.trim(), seed = seedTxt ? (parseInt(seedTxt, 10) || N3.hashStr(seedTxt)) : Math.floor(Math.random() * 2147483000), ko = $('oKO').value, subs = +$('oSubs').value;
    var user = [ctl === 'a' || ctl === 'both', ctl === 'b' || ctl === 'both'], koTeam = ko === 'toss' ? (Math.random() < 0.5 ? 0 : 1) : +ko;
    save('nom_tacsim_last', { a: { kind: A.kind, name: A.name }, b: { kind: B.kind, name: B.name }, oCtl: ctl, oVenue: $('oVenue').value, oKO: ko, oSubs: $('oSubs').value, oNight: $('oNight').value });
    var ha = mkSide(A, B, seed + 1, user[0], subs), hb = mkSide(B, A, seed + 2, user[1], subs), M;
    try { M = TS.newMatch({ seed: seed, neutral: $('oVenue').value === 'neutral', kickoffTeam: koTeam, home: ha, away: hb }); } catch (e) { toast('Could not build the match: ' + e.message); console.error(e); return; }
    lastSetup = { A: A, B: B, seed: seed };
    G.M = M; G.user = user; G.tid = user[0] || !user[1] ? 0 : 1; G.log = [[], []]; G.feed = []; G.evSeen = 0; G.pre = true; G.paused = true; G.acc = 0; G.selSlot = -1; G.followId = -1; G.koTeam = koTeam;
    G.preset = [{ id: ha._preset, mod: false }, { id: hb._preset, mod: false }]; G.A = A; G.B = B; htShown = ftShown = false; ff = null; engineError = null; tickerItems = []; $('ticker').innerHTML = ''; $('banner').classList.add('hidden');
    var kits = T3.pickKits(M); G.kit = [kits.team[0].main, kits.team[1].main];
    $('nameA').textContent = A.name; $('nameB').textContent = B.name; $('dotA').style.background = G.kit[0]; $('dotB').style.background = G.kit[1];
    if (use3d) { var cap = A.kind === 'club' ? (A.cap || 40000) : 60000; T3.setMatch(M, { dens: clamp(cap / 60000, 0.3, 1) }); T3.setNight($('oNight').value === '1'); T3.ringOn = G.opts.rings; T3.labelOn = G.opts.labels; }
    if (carry) { carry.forEach(function (c, t) { if (c && user[t]) { PAN.applyTactic(t, c); } }); }
    $('setup').classList.add('hidden'); $('game').classList.remove('hidden'); closeModal(); sizeCanvases();
    setSpeed(1); updatePlayBtn(); $('kickoff').classList.remove('hidden'); $('btnKO').textContent = '▶ KICK OFF';
    $('koNote').textContent = (koTeam ? B.name : A.name) + ' kick off. ' + (user[0] || user[1] ? 'Set your tactics and XI first — the match is paused.' : 'You are just watching — press kick-off.');
    G.hudForce = true; if (user[0] || user[1]) PAN.open('tactics');
  }
  PAN.applyTactic = function (tid, s) { /* re-apply a saved tactic object (used by rematch) */
    var M = G.M, T = M.teams[tid], key; if (s.form && s.form !== T.form) TS.setFormation(M, tid, s.form);
    for (key in s.inst) TS.setInstr(M, tid, key, s.inst[key]);
    (s.roles || []).forEach(function (rid, k) { if (rid && (D.ROLE_BY_POS[T.sp[k]] || []).indexOf(rid) >= 0) TS.setRole(M, tid, k, rid); });
    (s.pi || []).forEach(function (p, k) { if (p) for (key in p) TS.setPI(M, tid, k, key, p[key]); }); G.preset[tid] = { id: 'custom', mod: false };
  };
  function kickOff() {
    if (!G.M) return; N3.unlock(); G.pre = false; G.paused = false; $('kickoff').classList.add('hidden'); updatePlayBtn();
    if (G.M.state === 'ht') { TS.resume(G.M); htShown = false; N3.sfx('whistle', 0.6); } else N3.sfx('whistle', 0.6);
  }

  /* =============================== HUD =============================== */
  function setSpeed(s) { G.speed = s; Array.prototype.forEach.call($('speedBtns').children, function (b) { b.classList.toggle('on', +b.dataset.s === s); }); }
  function updatePlayBtn() { var m = G.M, st = m ? m.state : ''; $('btnPlay').textContent = G.paused ? '▶ Play' : '⏸ Pause'; }
  function fmt(t) { var m = Math.floor(t / 60), s = Math.floor(t % 60); return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  var RS = { kickoff: 'Kick-off', throwin: 'Throw-in', goalkick: 'Goal kick', corner: 'Corner', freekick: 'Free kick', penalty: 'PENALTY' };
  function hud() {
    var M = G.M; if (!M) return;
    var c = M.half === 1 ? (M.t >= 2700 ? '45+' + fmt(M.t - 2700) : fmt(M.t)) : (M.t >= 5400 ? '90+' + fmt(M.t - 5400) : fmt(M.t));
    var ph = G.pre ? 'Pre-match' : M.state === 'ht' ? 'Half-time' : M.state === 'ft' ? 'Full-time' : M.state === 'goal' ? 'GOAL!' : (M.state === 'dead' || M.state === 'kickoff') && M.rs ? (RS[M.rs.type] || '') : (M.half === 1 ? '1st half' : '2nd half');
    var add = M.half === 1 ? M.add1 : M.add2; if (add && !/Half|Full|Pre/.test(ph)) ph += ' · +' + Math.round(add / 60) + '′ added';
    if (c !== lastHud.clock) { $('clock').textContent = c; lastHud.clock = c; } if (ph !== lastHud.phase) { $('phase').textContent = ph; lastHud.phase = ph; }
    var a = M.teams[0].score, b = M.teams[1].score; if (a !== lastHud.a) { $('goalsA').textContent = a; lastHud.a = a; } if (b !== lastHud.b) { $('goalsB').textContent = b; lastHud.b = b; }
  }
  function addTicker(e) {
    var big = /^(goal|red|yellow|pen|sub|ht|ft|post|ko|formation)$/.test(e.type) || (e.type === 'info' && /added/.test(e.text || ''));
    if (G.speed > 2 && !big) return; if (!e.text || e.type === 'foul' && G.speed > 1) return;
    var d = h('div', '', '<small>' + e.min + '′</small>' + (PAN.ICON[e.type] || '') + ' ' + esc(e.text)); d.style.borderLeftColor = e.team != null && e.team >= 0 && G.kit[e.team] ? G.kit[e.team] : '#888';
    $('ticker').appendChild(d); tickerItems.push({ el: d, t: performance.now() }); while ($('ticker').children.length > 3) { $('ticker').removeChild($('ticker').firstChild); tickerItems.shift(); }
  }
  function banner(e) {
    var b = $('banner'), M = G.M; b.innerHTML = '<b>GOAL!</b><span>⚽ ' + e.min + '′ ' + esc(e.pn) + (e.own ? ' (own goal)' : '') + ' · ' + esc(M.teams[e.team].name) + ' · ' + e.score[0] + '–' + e.score[1] + (e.an ? ' · assist ' + esc(e.an) : '') + '</span>';
    b.style.background = 'linear-gradient(135deg,' + G.kit[e.team] + 'ee,rgba(20,20,40,.92))'; b.classList.remove('hidden'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; bannerT = performance.now() + 4800;
  }
  function pump() {
    var M = G.M, e;
    while (G.evSeen < M.ev.length) {
      e = M.ev[G.evSeen++]; G.feed.push({ n: e.n, min: e.min, type: e.type, team: e.team, text: e.text || '', t: e.t });
      addTicker(e); if (use3d) T3.event(e, G.speed > 2 || !!ff);
      if (e.type === 'goal') { banner(e); if (G.opts.pauseGoal) G.pendingPause = true; }
      if (e.type === 'red' && G.opts.pauseRed && !ff) { G.paused = true; updatePlayBtn(); toast('🟥 Red card — match paused'); }
    }
    if (G.open && (G.tab === 'feed')) PAN.refresh(true);
  }
  PAN.pump = pump;

  /* =============================== main loop =============================== */
  function effPaused() { var M = G.M; return G.paused || G.pre || !M || M.state === 'ht' || M.state === 'ft' || (G.open && G.opts.pausePanel) || !$('modal').classList.contains('hidden'); }
  function advance(dt) {
    var M = G.M, t0;
    if (ff) {
      t0 = performance.now();
      try {
        while (performance.now() - t0 < 14) {
          if (M.state === 'ft') break;
          if (M.state === 'ht') { if (ff.kind === 'ft') { TS.resume(M); htShown = false; } else break; }
          TS.step(M); if (ffDone()) break;
        }
      } catch (e) { engineFail(e); return; }
      if (ffDone() || M.state === 'ht' || M.state === 'ft') { ff = null; G.paused = true; updatePlayBtn(); }
      G.acc = 0; return;
    }
    if (effPaused()) return;
    G.acc += dt * G.speed; var guard = 0;
    try { while (G.acc >= DT && guard++ < 600) { TS.step(M); G.acc -= DT; if (M.state === 'ht' || M.state === 'ft') break; } } catch (e) { engineFail(e); return; }
    if (G.pendingPause && M.state !== 'goal') { G.pendingPause = false; G.paused = true; updatePlayBtn(); }
  }
  function ffDone() { var M = G.M; if (!ff) return true; if (ff.kind === 'goal') return M.teams[0].score + M.teams[1].score > ff.g0; if (ff.kind === 'min') return M.t >= ff.until; return false; }
  function engineFail(e) { console.error(e); engineError = e; G.paused = true; ff = null; updatePlayBtn(); toast('⚠ Engine error: ' + e.message + ' — paused'); }
  function frame(ts) {
    var dt = Math.min(0.1, (ts - lastT) / 1000 || 0.016); lastT = ts;
    if (G.M && !$('game').classList.contains('hidden')) {
      advance(dt); pump(); hud();
      var M = G.M, alpha = effPaused() && !ff ? 1 : clamp(G.acc / DT, 0, 1);
      if (use3d) T3.frame(alpha, dt, G.speed); else { PAN.drawFlat(flat, M, alpha, { big: true }); }
      PAN.drawFlat(radar, M, alpha, {});
      if (M.state === 'ht' && !htShown) { htShown = true; G.paused = true; updatePlayBtn(); showHalfTime(); }
      if (M.state === 'ft' && !ftShown) { ftShown = true; G.paused = true; showFullTime(); }
      if (bannerT && performance.now() > bannerT) { bannerT = 0; $('banner').classList.add('hidden'); }
      if (tickerItems.length && performance.now() - tickerItems[0].t > 7000) { var it = tickerItems.shift(); if (it.el.parentNode) it.el.parentNode.removeChild(it.el); }
      if (G.open && performance.now() - G.lastRefresh > (G.tab === 'stats' ? 1500 : G.tab === 'heat' ? 3000 : 1800) && (G.tab === 'players' || G.tab === 'stats' || G.tab === 'heat') && !effPaused()) PAN.refresh(false);
    }
    requestAnimationFrame(frame);
  }

  /* =============================== modals =============================== */
  function openModal(html) { $('mbox').innerHTML = html; $('modal').classList.remove('hidden'); $('mbox').scrollTop = 0; }
  function closeModal() { $('modal').classList.add('hidden'); }
  function showHalfTime() {
    var M = G.M; N3.sfx('whistle', 0.7);
    openModal(PAN.summaryHTML(M, false) + '<div class="sec"><h5>Shape of the first half</h5><canvas class="cv" id="mXG" width="440" height="190"></canvas></div>' +
      '<div style="text-align:center;margin-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="nbtn" data-act="talk">⚙ Team talk — change tactics</button><button class="big" style="font-size:1.2rem;padding:8px 20px" data-act="second">▶ Start 2nd half</button></div>');
    PAN.drawXG($('mXG'), M);
  }
  function showFullTime() {
    var M = G.M, A = M.teams[0], B = M.teams[1]; N3.sfx('whistle', 0.9);
    var hs = load('nom_tacsim_hist', []); hs.push({ a: A.name, b: B.name, sa: A.score, sb: B.score, xa: +A.s.xg.toFixed(2), xb: +B.s.xg.toFixed(2), at: Date.now() }); save('nom_tacsim_hist', hs.slice(-30)); showHist();
    openModal(PAN.summaryHTML(M, true) + '<div class="cols"><div class="sec"><h5>xG timeline</h5><canvas class="cv" id="mXG" width="440" height="190"></canvas></div><div class="sec"><h5>Shot map</h5><canvas class="cv" id="mSH" width="440" height="290"></canvas></div></div>' +
      '<div style="text-align:center;margin-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="nbtn" data-act="stats">📊 All stats</button><button class="nbtn" data-act="rematch">🔁 Rematch (keep my tactics)</button><button class="nbtn" data-act="rematch2">🔁 Rematch (fresh start)</button><button class="nbtn" data-act="setup">⚙ New match</button></div>');
    PAN.drawXG($('mXG'), M); PAN.drawShots($('mSH'), M);
  }
  function showSettings() {
    var o = G.opts, q = use3d ? T3.quality : 0;
    openModal('<h2>SETTINGS</h2><div class="optgrid" style="margin-top:10px">' +
      chk('pausePanel', 'Pause while a tactics panel is open', o.pausePanel) + chk('pauseGoal', 'Pause after every goal', o.pauseGoal) + chk('pauseRed', 'Pause on red cards', o.pauseRed) + chk('labels', 'Name tag on the ball carrier', o.labels) + chk('rings', 'Ring under the ball carrier', o.rings) +
      '<div class="opt"><label>Graphics</label><select id="sQ"><option value="0">High</option><option value="1">Medium (no shadows)</option><option value="2">Low (fast)</option></select></div>' +
      '<div class="opt"><label>Lighting</label><select id="sN"><option value="1">Floodlit night</option><option value="0">Daylight</option></select></div></div>' +
      '<p class="note" style="margin-top:10px">Keys: <b>Space</b> pause · <b>1–7</b> speed · <b>C</b> camera · <b>T</b> tactics · <b>P</b> players · <b>B</b> bench · <b>S</b> stats · <b>H</b> heatmaps · <b>F</b> feed · <b>Esc</b> close.</p>' +
      '<div style="text-align:center;margin-top:12px"><button class="nbtn" data-act="close">Done</button></div>');
    $('sQ').value = String(q); $('sN').value = use3d && T3.night ? '1' : '0';
    $('sQ').onchange = function () { if (use3d) T3.setQuality(+$('sQ').value); }; $('sN').onchange = function () { if (use3d) T3.setNight($('sN').value === '1'); };
  }
  function chk(k, label, v) { return '<label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-opt="' + k + '" ' + (v ? 'checked' : '') + '> ' + label + '</label>'; }
  function showSkip() {
    openModal('<h2>SKIP AHEAD</h2><div style="display:flex;flex-direction:column;gap:8px;margin-top:12px"><button class="nbtn" data-act="ff-goal">⚽ Skip to the next goal</button><button class="nbtn" data-act="ff-5">⏩ Skip 5 minutes</button><button class="nbtn" data-act="ff-15">⏩ Skip 15 minutes</button><button class="nbtn" data-act="ff-ht">⏸ Skip to half-time</button><button class="nbtn" data-act="ff-ft">🏁 Skip to full-time</button><button class="nbtn" data-act="close">Cancel</button></div><p class="note" style="margin-top:10px">Skipping simulates at full speed; the match pauses when it arrives. Your tactics stay as they are.</p>');
  }
  function startFF(kind, v) {
    closeModal(); var M = G.M; if (!M || M.state === 'ft') return;
    if (kind === 'ht' && M.half !== 1) { toast('Half-time has already passed'); return; }
    if (G.pre) kickOff(); G.paused = false; updatePlayBtn(); G.pendingPause = false;
    if (kind === 'goal') ff = { kind: 'goal', g0: M.teams[0].score + M.teams[1].score };
    else if (kind === 'min') ff = { kind: 'min', until: M.t + v * 60 };
    else ff = { kind: kind };
    if (M.state === 'ht') { TS.resume(M); htShown = false; }
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target, act = t && t.getAttribute && t.getAttribute('data-act'), M = G.M;
    if (t && t.getAttribute && t.getAttribute('data-opt')) { var k = t.getAttribute('data-opt'); G.opts[k] = t.checked; save('nom_tacsim_opts', G.opts); if (use3d) { T3.ringOn = G.opts.rings; T3.labelOn = G.opts.labels; } return; }
    if (!act) return;
    if (act === 'close') closeModal();
    else if (act === 'second') { closeModal(); kickOff(); }
    else if (act === 'talk') { closeModal(); $('kickoff').classList.remove('hidden'); $('btnKO').textContent = '▶ START 2ND HALF'; $('koNote').textContent = 'Make your changes, then start the second half.'; G.pre = false; PAN.open('tactics'); }
    else if (act === 'stats') { closeModal(); PAN.open('stats'); }
    else if (act === 'setup') { closeModal(); toSetup(); }
    else if (act === 'rematch' || act === 'rematch2') { var carry = act === 'rematch' ? [0, 1].map(function (t) { var T = M.teams[t]; return G.user[t] ? { form: T.form, inst: JSON.parse(JSON.stringify(T.inst)), roles: T.slotRole.slice(), pi: T.slotPI.map(function (p) { return p ? JSON.parse(JSON.stringify(p)) : null; }) } : null; }) : null; $('oSeed').value = ''; closeModal(); startMatch(carry); }
    else if (act === 'ff-goal') startFF('goal'); else if (act === 'ff-5') startFF('min', 5); else if (act === 'ff-15') startFF('min', 15); else if (act === 'ff-ht') startFF('ht'); else if (act === 'ff-ft') startFF('ft');
  });
  function toSetup() { G.M = null; ff = null; $('game').classList.add('hidden'); $('setup').classList.remove('hidden'); PAN.close(); closeModal(); buildSide(0); buildSide(1); showHist(); }

  /* =============================== wiring =============================== */
  function sizeCanvases() {
    if (!use3d && flat) { var d = Math.min(window.devicePixelRatio || 1, 2); flat.width = Math.round(window.innerWidth * d); flat.height = Math.round(window.innerHeight * d); }
    if (use3d) T3.resize();
  }
  function wire() {
    SPEEDS.forEach(function (s) { var b = h('button', '', s === 0.5 ? '½×' : s + '×'); b.dataset.s = s; b.onclick = function () { setSpeed(s); }; $('speedBtns').appendChild(b); });
    $('btnPlay').onclick = function () { if (G.pre) { kickOff(); return; } if (G.M && G.M.state === 'ht') { kickOff(); return; } G.paused = !G.paused; ff = null; updatePlayBtn(); N3.unlock(); };
    $('btnKO').onclick = kickOff; $('btnFF').onclick = showSkip; $('btnSet').onclick = showSettings; $('panClose').onclick = PAN.close;
    $('btnMenu').onclick = function () { if (confirm('Leave this match and go back to the set-up screen?')) toSetup(); };
    $('btnSnd').onclick = function () { N3.unlock(); N3.mute(!N3.isMuted()); $('btnSnd').textContent = N3.isMuted() ? '🔇' : '🔊'; };
    $('camSel').onchange = function () { if (use3d) T3.setCam($('camSel').value); };
    $('radar').onclick = function () { $('radar').classList.toggle('big'); };
    Array.prototype.forEach.call(document.querySelectorAll('#dock [data-tab]'), function (b) { b.onclick = function () { var t = b.getAttribute('data-tab'); if (G.open && G.tab === t) PAN.close(); else PAN.open(t); }; });
    $('goBtn').onclick = function () { N3.unlock(); startMatch(null); };
    G.setCamPlayer = function (id) { G.followId = id; if (use3d) { T3.followId = id; T3.setCam('player'); $('camSel').value = 'player'; } toast('Following the player'); };
    G.onTactics = function () { if (G.M && G.M.k === 0 && !use3d) { } };
    window.addEventListener('resize', sizeCanvases);
    window.addEventListener('keydown', function (e) {
      if (!G.M || $('game').classList.contains('hidden')) return; var tg = e.target.tagName; if (tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;
      var k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); $('btnPlay').click(); }
      else if (k >= '1' && k <= '7') setSpeed(SPEEDS[+k - 1]);
      else if (k === 'c') { var cs = $('camSel'); cs.selectedIndex = (cs.selectedIndex + 1) % cs.options.length; cs.onchange(); }
      else if (k === 't') $('dock').querySelector('[data-tab=tactics]').click(); else if (k === 'p') $('dock').querySelector('[data-tab=players]').click(); else if (k === 'b') $('dock').querySelector('[data-tab=subs]').click();
      else if (k === 's') $('dock').querySelector('[data-tab=stats]').click(); else if (k === 'h') $('dock').querySelector('[data-tab=heat]').click(); else if (k === 'f') $('dock').querySelector('[data-tab=feed]').click();
      else if (k === 'escape') { if (!$('modal').classList.contains('hidden')) closeModal(); else PAN.close(); }
    });
  }

  function boot() {
    try {
      var o = load('nom_tacsim_opts', null); if (o) for (var k in o) G.opts[k] = o[k];
      flat = $('flat'); radar = $('radar'); use3d = T3.supported() && T3.init($('gl'));
      if (!use3d) { flat.classList.remove('hidden'); $('gl').classList.add('hidden'); $('camSel').classList.add('hidden'); toast('WebGL is not available here — showing the 2D pitch instead'); }
      wire(); initSetup(); $('loading').classList.add('hidden'); $('setup').classList.remove('hidden'); requestAnimationFrame(frame);
    } catch (e) { $('loadMsg').innerHTML = 'Something went wrong while starting: <b>' + esc(e.message) + '</b>'; console.error(e); }
  }
  window.TACSIM = { G: G, PAN: PAN, T3: T3, TS: TS, start: startMatch, setup: function () { return { SEL: SEL, CLUBS: CLUBS.length, NATIONS: NATIONS.length }; }, use3d: function () { return use3d; }, ff: startFF, err: function () { return engineError; }, kickOff: kickOff, setSpeed: setSpeed, choose: choose, find: findTeam };
  if (!window.NOMDB || !window.TS || !window.TSDATA) { $('loadMsg').textContent = 'A script failed to load — check your connection and reload.'; } else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
