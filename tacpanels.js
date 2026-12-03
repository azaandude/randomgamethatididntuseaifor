/* tacpanels.js — the side panels of the Tactics Simulator (tactics, players, bench, stats, heatmaps, feed), the flat 2D pitch drawing
   and the half-time / full-time summary. State lives in the global G; tacui.js drives the page and calls into PAN. */
var G = { M: null, tid: 0, user: [true, false], speed: 1, paused: true, acc: 0, pre: true, tab: '', kit: ['#d33', '#36c'], log: [[], []], feed: [], selSlot: -1,
  preset: [{ id: 'bal', mod: false }, { id: 'bal', mod: false }], hm: { team: 0, mode: 'heat', player: -1 }, subSel: {}, followId: -1, evSeen: 0, lastRefresh: 0, opts: { pausePanel: true, pauseGoal: false, pauseRed: true, labels: true, rings: true } };
var PAN = (function () {
  'use strict';
  var D = window.TSDATA, TS = window.TS, clamp = D.clamp, lerp = D.lerp;
  function $(id) { return document.getElementById(id); }
  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.k); toast.k = setTimeout(function () { t.classList.remove('on'); }, 2400); }
  var PAN = { $: $, h: h, esc: esc, toast: toast };
  var GX = 21, GY = 14, PL = 105, PW = 68;
  var TABS = { tactics: 'Tactics', players: 'Players', subs: 'Bench & substitutions', stats: 'Match stats', heat: 'Heatmaps & shape', feed: 'Match feed' };
  var ICON = { goal: '⚽', save: '🧤', miss: '💨', block: '🛡', post: '🥅', foul: '🦵', yellow: '🟨', red: '🟥', corner: '🚩', offside: '🏳', sub: '🔁', formation: '🧩', pen: '🎯', ht: '⏸', ft: '🏁', ko: '▶', info: 'ℹ', tac: '⚙' };
  PAN.ICON = ICON;
  function clock(M) { var t = M.t, m = Math.floor(t / 60), s = Math.floor(t % 60); return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  PAN.clock = clock;
  function T0() { return G.M.teams[G.tid]; }
  function ro() { return !G.user[G.tid]; }
  function dotColor(t) { return G.kit[t] || '#888'; }
  function roleLabel(rid) { return (D.ROLES[rid] && D.ROLES[rid].label) || rid; }

  /* ---------------- change log ---------------- */
  PAN.logChange = function (tid, text) {
    var M = G.M, e = { t: M.t, min: TS.minStr(M), text: text, team: tid };
    G.log[tid].push(e); G.feed.push({ n: -1, min: e.min, type: 'tac', team: tid, text: M.teams[tid].name + ': ' + text, t: M.t });
    if (G.tab === 'feed') PAN.refresh(true);
  };
  function markCustom(tid) { G.preset[tid].mod = true; }

  /* ---------------- shared widgets ---------------- */
  function seg(opts, cur, disabled, on) {
    var d = h('div', 'seg');
    opts.forEach(function (o) { var b = h('button', cur === o[0] ? 'on' : '', esc(o[1])); b.type = 'button'; if (disabled) b.disabled = true; b.onclick = function () { if (disabled) return; Array.prototype.forEach.call(d.children, function (c) { c.classList.remove('on'); }); b.classList.add('on'); on(o[0], o[1]); }; d.appendChild(b); });
    return d;
  }
  function sel(opts, cur, disabled, on) {
    var s = h('select'); opts.forEach(function (o) { var op = h('option', '', esc(o[1])); op.value = o[0]; if (o[0] === cur) op.selected = true; s.appendChild(op); });
    s.disabled = !!disabled; s.onchange = function () { on(s.value, s.options[s.selectedIndex].text); }; return s;
  }
  function section(title, sub, collapsed) {
    var s = h('div', 'sec'), hd = h('h5', '', esc(title) + (sub ? ' <small>' + sub + '</small>' : '')), body = h('div', 'secBody');
    hd.onclick = function () { body.classList.toggle('hidden'); }; if (collapsed) body.classList.add('hidden');
    s.appendChild(hd); s.appendChild(body); s.body = body; return s;
  }
  function formCanvas(f, w, hh, on) {
    var cv = h('canvas'); cv.width = w; cv.height = hh; var g = cv.getContext('2d');
    g.fillStyle = '#0f4d22'; g.fillRect(0, 0, w, hh); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.strokeRect(2, 2, w - 4, hh - 4); g.beginPath(); g.moveTo(2, hh / 2); g.lineTo(w - 2, hh / 2); g.stroke();
    D.FORMS[f].forEach(function (s, i) { var x = (s[2] + 1) / 2 * (w - 16) + 8, y = hh - 6 - s[1] * (hh - 12); g.fillStyle = i === 0 ? '#ffd23f' : (on ? '#ffffff' : '#bfe8ff'); g.beginPath(); g.arc(x, y, 3.2, 0, 6.3); g.fill(); });
    return cv;
  }

  /* ---------------- tab: tactics ---------------- */
  function savedTactics() { try { return JSON.parse(localStorage.getItem('nom_tacsim_saved') || '{}'); } catch (e) { return {}; } }
  function putSaved(o) { try { localStorage.setItem('nom_tacsim_saved', JSON.stringify(o)); } catch (e) {} }
  function applySaved(tid, s) {
    var M = G.M, T = M.teams[tid], k, key;
    if (s.form && s.form !== T.form) TS.setFormation(M, tid, s.form);
    for (key in s.inst) TS.setInstr(M, tid, key, s.inst[key]);
    (s.roles || []).forEach(function (rid, k2) { if (rid && (D.ROLE_BY_POS[T.sp[k2]] || []).indexOf(rid) >= 0) TS.setRole(M, tid, k2, rid); });
    (s.pi || []).forEach(function (p, k2) { if (p) for (key in p) TS.setPI(M, tid, k2, key, p[key]); });
    G.preset[tid] = { id: 'custom', mod: false };
  }
  function tabTactics(body) {
    var M = G.M, tid = G.tid, T = M.teams[tid], dis = ro(), pr = G.preset[tid], prName = '';
    D.PRESETS.forEach(function (p) { if (p.id === pr.id) prName = p.name; });
    if (dis) body.appendChild(h('div', 'note', '👁 Scouting view of <b>' + esc(T.name) + '</b> — the AI manager\'s live plan (read-only). Everything they change shows up here.'));
    else {
      var cur = h('div', 'note', 'Current plan: <b>' + esc(prName || 'Custom') + (pr.mod ? ' (modified)' : '') + '</b> · formation <b>' + T.form + '</b> · mentality <b>' + esc(labelOf('mentality', T.inst.mentality)) + '</b>');
      cur.style.marginBottom = '8px'; body.appendChild(cur);
      var ai = h('label', 'note', '<input type="checkbox" ' + (T.ai ? 'checked' : '') + '> Assistant manager helps (makes subs and tweaks tactics when I am slow)'); ai.style.display = 'block'; ai.style.marginBottom = '10px';
      ai.firstChild.onchange = function () { T.ai = ai.firstChild.checked; toast(T.ai ? 'Assistant manager on' : 'Assistant manager off — it is all you'); };
      body.appendChild(ai);
    }
    var s1 = section('Style presets', 'one click sets formation, roles and instructions'); body.appendChild(s1);
    var ch = h('div', 'chips'); s1.body.appendChild(ch);
    D.PRESETS.forEach(function (p) {
      var b = h('button', 'pbtn' + (pr.id === p.id && !pr.mod ? ' on' : '') + (dis ? ' dis' : ''), esc(p.name)); b.title = p.desc + ' (' + p.form + ')';
      b.onclick = function () { TS.setPreset(M, tid, p.id); G.preset[tid] = { id: p.id, mod: false }; PAN.logChange(tid, 'Preset → ' + p.name + ' (' + p.form + ')'); PAN.refresh(true); G.onTactics && G.onTactics(); };
      ch.appendChild(b);
    });
    var pd = h('div', 'note', ''); pd.style.marginTop = '6px'; D.PRESETS.forEach(function (p) { if (p.id === pr.id && !pr.mod) pd.innerHTML = esc(p.desc); }); s1.body.appendChild(pd);
    var s2 = section('Formation', T.form); body.appendChild(s2);
    var fg = h('div', 'forms'); s2.body.appendChild(fg);
    D.FORM_LIST.forEach(function (f) {
      var b = h('div', 'fbtn' + (T.form === f ? ' on' : '')); b.appendChild(formCanvas(f, 66, 80, T.form === f)); b.appendChild(h('div', '', f)); if (dis) b.style.opacity = .6;
      b.onclick = function () { if (dis || T.form === f) return; TS.setFormation(M, tid, f); markCustom(tid); PAN.logChange(tid, 'Formation → ' + f); PAN.refresh(true); G.onTactics && G.onTactics(); };
      fg.appendChild(b);
    });
    var groups = []; D.INSTR.forEach(function (d) { if (groups.indexOf(d[1]) < 0) groups.push(d[1]); });
    groups.forEach(function (gname, gi) {
      var s = section(gname, '', gi > 1); body.appendChild(s);
      D.INSTR.forEach(function (d) {
        if (d[1] !== gname) return;
        var row = h('div', 'ins'); row.appendChild(h('label', '', esc(d[2]))); var curV = T.inst[d[0]];
        var on = function (v, lab) { TS.setInstr(M, tid, d[0], v); markCustom(tid); PAN.logChange(tid, d[2] + ' → ' + lab); G.onTactics && G.onTactics(); };
        row.appendChild(d[3].length <= 3 ? seg(d[3], curV, dis, on) : sel(d[3], curV, dis, on));
        var hint = h('div', 'hint', esc(d[5] || '')); row.appendChild(hint); s.body.appendChild(row);
      });
    });
    // saved tactics
    var s3 = section('My saved tactics', 'stored in this browser', true); body.appendChild(s3);
    var sv = savedTactics(), nm = h('input'); nm.type = 'text'; nm.placeholder = 'Name this tactic…'; nm.maxLength = 28;
    var save = h('button', 'pbtn' + (dis ? ' dis' : ''), '💾 Save current'); save.onclick = function () {
      var n = nm.value.trim(); if (!n) { toast('Give it a name first'); return; }
      var all = savedTactics(); all[n] = { form: T.form, inst: JSON.parse(JSON.stringify(T.inst)), roles: T.slotRole.slice(), pi: T.slotPI.map(function (p) { return p ? JSON.parse(JSON.stringify(p)) : null; }) };
      putSaved(all); toast('Saved “' + n + '”'); PAN.refresh(true);
    };
    var rw = h('div', 'row'); rw.appendChild(nm); rw.appendChild(save); rw.lastChild.style.flex = '0 0 auto'; s3.body.appendChild(rw);
    Object.keys(sv).forEach(function (n) {
      var r = h('div', 'row'); r.style.alignItems = 'center'; r.appendChild(h('div', 'note', '<b>' + esc(n) + '</b> · ' + esc(sv[n].form)));
      var l = h('button', 'pbtn' + (dis ? ' dis' : ''), 'Load'), x = h('button', 'pbtn', '✕'); l.style.flex = x.style.flex = '0 0 auto';
      l.onclick = function () { applySaved(tid, sv[n]); PAN.logChange(tid, 'Loaded saved tactic “' + n + '”'); PAN.refresh(true); G.onTactics && G.onTactics(); };
      x.onclick = function () { var all = savedTactics(); delete all[n]; putSaved(all); PAN.refresh(true); };
      r.appendChild(l); r.appendChild(x); s3.body.appendChild(r);
    });
  }
  function labelOf(key, val) { var out = val; D.INSTR.forEach(function (d) { if (d[0] === key) d[3].forEach(function (o) { if (o[0] === val) out = o[1]; }); }); return out; }

  /* ---------------- tab: players ---------------- */
  function tabPlayers(body) {
    var M = G.M, tid = G.tid, T = M.teams[tid], dis = ro(), k;
    body.appendChild(h('div', 'note', 'Tap a player for his role, individual instructions and to swap positions.'));
    body.lastChild.style.marginBottom = '6px';
    for (k = 0; k < 11; k++) {
      (function (k) {
        var P = T.slots[k]; if (!P) return;
        var gone = P.red || P.off, r = TS.rating(M, T, P), row = h('div', 'pl' + (G.selSlot === k && tid === G.tid ? ' sel' : '') + (gone ? ' out' : ''));
        var no = h('div', 'no', P.num); no.style.background = dotColor(tid); row.appendChild(no);
        var ic = (P.s.goals ? ' ⚽' + (P.s.goals > 1 ? '×' + P.s.goals : '') : '') + (P.s.assists ? ' 🅰' : '') + (P.yc ? ' 🟨' : '') + (P.red ? ' 🟥' : '');
        row.appendChild(h('div', 'nm', '<b>' + esc(P.name) + ic + '</b><small>' + T.sp[k] + ' · ' + esc(roleLabel(P.rid)) + ' · fit ' + Math.round(P.fit * 100) + '%</small>'));
        var rt = h('div', 'rt', r.toFixed(1)); var st = h('div', 'bar', '<i style="width:' + Math.round(P.stam * 100) + '%"></i>'); var rc = h('div'); rc.appendChild(rt); rc.appendChild(st); row.appendChild(rc);
        row.onclick = function () { G.selSlot = (G.selSlot === k) ? -1 : k; PAN.refresh(true); };
        body.appendChild(row);
        if (G.selSlot === k && !gone) {
          var d = h('div', 'pdet');
          var vr = D.ROLE_BY_POS[T.sp[k]] || [], rr = h('div', 'ins'); rr.appendChild(h('label', '', 'Role'));
          rr.appendChild(sel(vr.map(function (x) { return [x, roleLabel(x)]; }), P.rid, dis, function (v, lab) { TS.setRole(M, tid, k, v); markCustom(tid); PAN.logChange(tid, P.name + ' role → ' + lab); PAN.refresh(true); })); d.appendChild(rr);
          D.PLAYER_INSTR.forEach(function (pi) {
            var r2 = h('div', 'ins'); r2.appendChild(h('label', '', esc(pi[1])));
            r2.appendChild(sel(pi[2], (T.slotPI[k] || {})[pi[0]] || pi[3], dis, function (v, lab) { TS.setPI(M, tid, k, pi[0], v); markCustom(tid); PAN.logChange(tid, P.name + ': ' + pi[1] + ' → ' + lab); })); d.appendChild(r2);
          });
          var sw = h('div', 'ins'); sw.appendChild(h('label', '', 'Swap positions with'));
          var opts = [['', 'Choose…']]; for (var j = 0; j < 11; j++) if (j !== k && T.slots[j] && !T.slots[j].red && !T.slots[j].off) opts.push([String(j), T.slots[j].name + ' (' + T.sp[j] + ')']);
          sw.appendChild(sel(opts, '', dis, function (v) { if (v === '') return; TS.swapLineup(M, tid, k, +v); markCustom(tid); PAN.logChange(tid, 'Swapped ' + P.name + ' and ' + T.slots[k].name); G.selSlot = -1; PAN.refresh(true); G.onTactics && G.onTactics(); })); d.appendChild(sw);
          var fb = h('button', 'pbtn', '👤 Follow with the camera'); fb.onclick = function () { G.followId = P.id; if (G.setCamPlayer) G.setCamPlayer(P.id); }; d.appendChild(fb);
          var s = P.s; d.appendChild(h('div', 'note', 'Touches ' + s.touches + ' · passes ' + s.passOk + '/' + s.passes + ' · shots ' + s.shots + ' (' + s.sot + ' on) · xG ' + s.xg.toFixed(2) + ' · key passes ' + s.kp + ' · tackles ' + s.tkWon + '/' + s.tackles + ' · interceptions ' + s.inter + ' · run ' + (s.dist / 1000).toFixed(1) + ' km')); d.lastChild.style.marginTop = '6px';
          body.appendChild(d);
        }
      })(k);
    }
  }

  /* ---------------- tab: bench ---------------- */
  function tabSubs(body) {
    var M = G.M, tid = G.tid, T = M.teams[tid], dis = ro(), pre = M.k === 0;
    body.appendChild(h('div', 'note', pre ? '<b>Before kick-off</b> you can swap anybody into your XI for free.' : 'Substitutions used: <b>' + T.subsUsed + ' / ' + T.maxSubs + '</b>' + (T.subsUsed >= T.maxSubs ? ' — none left.' : '')));
    body.lastChild.style.marginBottom = '8px';
    T.bench.forEach(function (B, bi) {
      var row = h('div', 'pl'), no = h('div', 'no', B.num); no.style.background = dotColor(tid); row.appendChild(no);
      row.appendChild(h('div', 'nm', '<b>' + esc(B.name) + '</b><small>' + B.pos + ' · OVR ' + B.ovr + ' · PAC ' + B.a.pac + ' SHO ' + B.a.sho + ' PAS ' + B.a.pas + ' DEF ' + B.a.def + '</small>'));
      var can = !dis && (pre || TS.canSub(M, tid)), box = h('div'), opts = [['', 'Replace…']];
      for (var k = 0; k < 11; k++) { var P = T.slots[k]; if (P && !P.red && !P.off) opts.push([String(k), T.sp[k] + ' · ' + P.name + ' (' + Math.round(P.stam * 100) + '%' + (P.yc ? ' 🟨' : '') + ')']); }
      var s = sel(opts, '', !can, function (v) {
        if (v === '') return; var kk = +v, out = T.slots[kk], ok = pre ? TS.swapPre(M, tid, kk, bi) : TS.sub(M, tid, kk, bi);
        if (ok) { PAN.logChange(tid, (pre ? 'XI change: ' : 'Sub: ') + B.name + ' for ' + out.name); markCustom(tid); G.selSlot = -1; PAN.refresh(true); G.onTactics && G.onTactics(); } else toast('Cannot do that substitution');
      });
      s.style.width = '170px'; box.appendChild(s); row.appendChild(box); body.appendChild(row);
    });
    if (!T.bench.length) body.appendChild(h('div', 'note', 'Nobody left on the bench.'));
    if (T.subs.length) {
      var s2 = section('Substitutions made', ''); body.appendChild(s2);
      T.subs.forEach(function (x) { s2.body.appendChild(h('div', 'note', Math.floor(x.t / 60) + '′  🔁 ' + esc(x.inn.name) + ' ↔ ' + esc(x.out.name))); });
    }
  }

  /* ---------------- tab: stats ---------------- */
  function statRows(M) {
    var A = M.teams[0], B = M.teams[1], pc = function (T) { var tot = A.s.poss + B.s.poss; return tot ? 100 * T.s.poss / tot : 50; }, pa = function (T) { return T.s.passes ? 100 * T.s.passOk / T.s.passes : 0; };
    function r(label, f, dp, suf) { return { l: label, a: f(A, B), b: f(B, A), dp: dp || 0, suf: suf || '' }; }
    return [r('Possession', pc, 0, '%'), r('Shots', function (T) { return T.s.shots; }), r('Shots on target', function (T) { return T.s.sot; }), r('Expected goals (xG)', function (T) { return T.s.xg; }, 2),
      r('Big chances', function (T) { return T.s.bigCh; }), r('Passes', function (T) { return T.s.passes; }), r('Pass accuracy', pa, 0, '%'), r('Crosses', function (T) { return T.s.crosses; }), r('Dribbles won', function (T) { return T.s.dribOk; }),
      r('Tackles won', function (T) { return T.s.tkWon; }), r('Interceptions', function (T) { return T.s.inter; }), r('Clearances', function (T) { return T.s.clear; }), r('Blocks', function (T) { return T.s.blocks; }), r('Saves', function (T) { return T.s.saves; }),
      r('Corners', function (T) { return T.s.corners; }), r('Fouls', function (T) { return T.s.fouls; }), r('Offsides', function (T) { return T.s.offsides; }), r('Yellow cards', function (T) { return T.s.yc; }), r('Red cards', function (T) { return T.s.rc; })];
  }
  PAN.statRows = statRows;
  function statBars(parent, M) {
    statRows(M).forEach(function (x) {
      var tot = x.a + x.b, pa = tot > 0 ? 100 * x.a / tot : 50, d = h('div', 'sbar');
      d.innerHTML = '<div class="l"><span>' + x.a.toFixed(x.dp) + x.suf + '</span><span style="color:var(--muted)">' + x.l + '</span><span>' + x.b.toFixed(x.dp) + x.suf + '</span></div><div class="t"><i style="width:' + pa + '%;background:' + dotColor(0) + '"></i><i style="width:' + (100 - pa) + '%;background:' + dotColor(1) + '"></i></div>';
      parent.appendChild(d);
    });
  }
  function shotsOf(M) { var out = []; M.ev.forEach(function (e) { if (e.xg != null && e.sx != null && e.sx >= 0 && /^(goal|save|miss|block|post)$/.test(e.type)) out.push(e); }); return out; }
  function pitchLines(g, W, H, pad) {
    var sx = (W - 2 * pad) / PL, sy = (H - 2 * pad) / PW; function X(x) { return pad + x * sx; } function Y(y) { return pad + y * sy; }
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = Math.max(1, W / 480); g.strokeRect(X(0), Y(0), PL * sx, PW * sy); g.beginPath(); g.moveTo(X(52.5), Y(0)); g.lineTo(X(52.5), Y(68)); g.stroke();
    g.beginPath(); g.arc(X(52.5), Y(34), 9.15 * sx, 0, 6.3); g.stroke();
    [0, 1].forEach(function (s) {
      var x0 = s ? 105 : 0, dir = s ? -1 : 1;
      g.strokeRect(X(s ? 105 - 16.5 : 0), Y(13.84), 16.5 * sx, 40.32 * sy); g.strokeRect(X(s ? 105 - 5.5 : 0), Y(24.84), 5.5 * sx, 18.32 * sy);
      g.strokeRect(X(s ? 105 : -1.6), Y(30.34), 1.6 * sx, 7.32 * sy);
      g.beginPath(); g.arc(X(x0 + dir * 11), Y(34), 9.15 * sx, s ? 2.2 : -0.93, s ? 4.08 : 0.93); g.stroke();
    });
  }
  PAN.pitchLines = pitchLines;
  function tabStats(body) {
    var M = G.M;
    var hd = h('div', 'sbar'); hd.innerHTML = '<div class="l"><span style="color:' + dotColor(0) + '">● ' + esc(M.teams[0].name) + '</span><span style="color:' + dotColor(1) + '">' + esc(M.teams[1].name) + ' ●</span></div>'; body.appendChild(hd);
    statBars(body, M);
    // xG timeline
    var s1 = section('xG timeline', 'cumulative chance quality'); body.appendChild(s1);
    var cv = h('canvas', 'cv'); cv.width = 440; cv.height = 190; s1.body.appendChild(cv); drawXG(cv, M);
    // shot map
    var s2 = section('Shot map', 'size = xG, filled = goal; both teams attack →'); body.appendChild(s2);
    var c2 = h('canvas', 'cv'); c2.width = 440; c2.height = 290; s2.body.appendChild(c2); drawShots(c2, M);
  }
  function halfOf(M, e) { return (M.evStart > 0 && e.n >= M.evStart) ? 2 : 1; }
  function drawXG(cv, M) {
    var g = cv.getContext('2d'), W = cv.width, H = cv.height, P = 28, maxT = Math.max(95, M.t / 60 + 2), cum = [[0], [0]], tot = [0, 0];
    g.fillStyle = '#0b1a33'; g.fillRect(0, 0, W, H);
    var pts = [[{ m: 0, v: 0 }], [{ m: 0, v: 0 }]], goals = [[], []];
    shotsOf(M).forEach(function (e) { var t = e.st != null ? e.st : e.team, m = e.t / 60; tot[t] += e.xg; pts[t].push({ m: m, v: tot[t] }); if (e.type === 'goal') goals[t].push({ m: m, v: tot[t] }); });
    var mx = Math.max(1, tot[0], tot[1]) * 1.1; function X(m) { return P + (W - P - 8) * m / maxT; } function Y(v) { return H - P + 6 - (H - P - 14) * v / mx; }
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '10px sans-serif'; g.lineWidth = 1;
    for (var m = 0; m <= 90; m += 15) { g.beginPath(); g.moveTo(X(m), 6); g.lineTo(X(m), H - P + 6); g.stroke(); g.fillText(m + '′', X(m) - 8, H - 8); }
    for (var v = 0; v <= mx; v += (mx > 3 ? 1 : 0.5)) { g.beginPath(); g.moveTo(P, Y(v)); g.lineTo(W - 8, Y(v)); g.stroke(); g.fillText(v.toFixed(1), 2, Y(v) + 3); }
    [0, 1].forEach(function (t) {
      g.strokeStyle = dotColor(t); g.lineWidth = 2.4; g.beginPath(); var p = pts[t]; g.moveTo(X(p[0].m), Y(p[0].v));
      for (var i = 1; i < p.length; i++) { g.lineTo(X(p[i].m), Y(p[i - 1].v)); g.lineTo(X(p[i].m), Y(p[i].v)); } g.lineTo(X(M.t / 60), Y(tot[t])); g.stroke();
      goals[t].forEach(function (q) { g.fillStyle = '#fff'; g.beginPath(); g.arc(X(q.m), Y(q.v), 5, 0, 6.3); g.fill(); g.strokeStyle = dotColor(t); g.lineWidth = 2; g.stroke(); });
    });
    g.fillStyle = '#fff'; g.font = 'bold 11px sans-serif'; g.fillText(M.teams[0].name + ' ' + tot[0].toFixed(2) + '  v  ' + tot[1].toFixed(2) + ' ' + M.teams[1].name, P + 4, 16);
  }
  function drawShots(cv, M) {
    var g = cv.getContext('2d'), W = cv.width, H = cv.height, pad = 8; g.fillStyle = '#0f5a27'; g.fillRect(0, 0, W, H); pitchLines(g, W, H, pad);
    var sx = (W - 2 * pad) / PL, sy = (H - 2 * pad) / PW;
    shotsOf(M).forEach(function (e) {
      var t = e.st != null ? e.st : e.team, dir = (t === 0 ? 1 : -1) * (halfOf(M, e) === 2 ? -1 : 1), x = dir > 0 ? e.sx : PL - e.sx, y = dir > 0 ? e.sy : PW - e.sy, r = 3 + Math.sqrt(e.xg) * 12;
      g.beginPath(); g.arc(pad + x * sx, pad + y * sy, r, 0, 6.3); g.fillStyle = e.type === 'goal' ? dotColor(t) : 'rgba(0,0,0,.15)'; g.fill(); g.lineWidth = 2; g.strokeStyle = dotColor(t); g.stroke();
    });
  }
  PAN.drawXG = drawXG; PAN.drawShots = drawShots;

  /* ---------------- tab: heatmaps / shape ---------------- */
  function centroid(P) { var sx = 0, sy = 0, n = 0, i; for (i = 0; i < GX * GY; i++) { var c = P.heat[i]; if (c) { sx += ((i % GX) + 0.5) * c; sy += (Math.floor(i / GX) + 0.5) * c; n += c; } } return n ? { x: sx / n * PL / GX, y: sy / n * PW / GY, n: n } : null; }
  function tabHeat(body) {
    var M = G.M, hm = G.hm, T = M.teams[hm.team];
    var r1 = h('div', 'chips'); [[0, M.teams[0].name], [1, M.teams[1].name]].forEach(function (x) { var b = h('button', 'pbtn' + (hm.team === x[0] ? ' on' : ''), esc(x[1])); b.onclick = function () { hm.team = x[0]; hm.player = -1; PAN.refresh(true); }; r1.appendChild(b); }); body.appendChild(r1);
    var r2 = h('div', 'chips'); r2.style.marginTop = '6px'; [['heat', '🔥 Heatmap'], ['avg', '📍 Average positions'], ['net', '🕸 Pass network']].forEach(function (x) { var b = h('button', 'pbtn' + (hm.mode === x[0] ? ' on' : ''), x[1]); b.onclick = function () { hm.mode = x[0]; PAN.refresh(true); }; r2.appendChild(b); }); body.appendChild(r2);
    if (hm.mode === 'heat') {
      var ps = [['-1', 'Whole team']]; T.squad.forEach(function (P) { if (P.s.tin >= 0) ps.push([String(P.id), '#' + P.num + ' ' + P.name]); });
      var s = sel(ps, String(hm.player), false, function (v) { hm.player = +v; PAN.refresh(true); }); s.style.marginTop = '6px'; body.appendChild(s);
    }
    var cv = h('canvas', 'cv'); cv.width = 520; cv.height = 340; cv.style.marginTop = '8px'; body.appendChild(cv);
    var g = cv.getContext('2d'), W = cv.width, H = cv.height, pad = 10, sx = (W - 2 * pad) / PL, sy = (H - 2 * pad) / PW;
    g.fillStyle = '#0f5a27'; g.fillRect(0, 0, W, H);
    if (hm.mode === 'heat') {
      var src = hm.player >= 0 ? M.byId[hm.player].heat : T.s.heat, mx = 1, i; for (i = 0; i < src.length; i++) if (src[i] > mx) mx = src[i];
      for (i = 0; i < src.length; i++) { var v = src[i] / mx; if (v <= 0) continue; var cx = i % GX, cy = Math.floor(i / GX); g.fillStyle = 'rgba(' + Math.round(255) + ',' + Math.round(210 - 170 * v) + ',' + Math.round(63 - 40 * v) + ',' + (0.08 + 0.78 * Math.sqrt(v)) + ')'; g.fillRect(pad + cx * PL / GX * sx, pad + cy * PW / GY * sy, PL / GX * sx + 0.6, PW / GY * sy + 0.6); }
    }
    pitchLines(g, W, H, pad);
    if (hm.mode !== 'heat') {
      var cs = {}; T.squad.forEach(function (P) { if (P.s.tin >= 0) { var c = centroid(P); if (c) cs[P.sq] = { c: c, P: P }; } });
      if (hm.mode === 'net') {
        var links = []; T.squad.forEach(function (P) { for (var q in P.net) { var a = cs[P.sq], b = cs[q]; if (a && b) links.push({ a: a, b: b, n: P.net[q] }); } });
        var pair = {}; links.forEach(function (l) { var key = Math.min(l.a.P.sq, l.b.P.sq) + '-' + Math.max(l.a.P.sq, l.b.P.sq); pair[key] = pair[key] || { a: l.a, b: l.b, n: 0 }; pair[key].n += l.n; });
        var arr = Object.keys(pair).map(function (k2) { return pair[k2]; }).sort(function (p, q) { return q.n - p.n; }).slice(0, 26), top = arr.length ? arr[0].n : 1;
        arr.forEach(function (l) { g.strokeStyle = 'rgba(255,255,255,' + (0.25 + 0.6 * l.n / top) + ')'; g.lineWidth = 1 + 6 * l.n / top; g.beginPath(); g.moveTo(pad + l.a.c.x * sx, pad + l.a.c.y * sy); g.lineTo(pad + l.b.c.x * sx, pad + l.b.c.y * sy); g.stroke(); });
      }
      Object.keys(cs).forEach(function (k2) {
        var o = cs[k2], x = pad + o.c.x * sx, y = pad + o.c.y * sy; g.beginPath(); g.arc(x, y, 12, 0, 6.3); g.fillStyle = dotColor(hm.team); g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
        g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.P.num, x, y + 1); g.font = '10px sans-serif'; g.fillText(o.P.name.split(' ').slice(-1)[0], x, y + 22);
      });
      g.textAlign = 'left';
    }
    g.fillStyle = 'rgba(255,255,255,.8)'; g.font = 'bold 11px sans-serif'; g.fillText('attacking →', W - 84, H - 14);
    body.appendChild(h('div', 'note', hm.mode === 'heat' ? 'Where the team (or player) spent the match, always drawn attacking to the right.' : hm.mode === 'avg' ? 'Average position of each player over the match so far.' : 'Thicker line = more completed passes between two players.')).style.marginTop = '6px';
  }

  /* ---------------- tab: feed ---------------- */
  function tabFeed(body) {
    var arr = G.feed.slice().reverse(), n = 0;
    if (!arr.length) body.appendChild(h('div', 'note', 'Nothing yet — the match has not started.'));
    arr.forEach(function (e) {
      if (n++ > 260) return; var row = h('div', 'fe' + (e.type === 'goal' ? ' g' : ''));
      row.appendChild(h('small', '', e.min + '′')); row.appendChild(h('span', '', ICON[e.type] || '•')); var tx = h('span', '', esc(e.text || '')); if (e.team != null && e.team >= 0) tx.style.borderLeft = '3px solid ' + dotColor(e.team), tx.style.paddingLeft = '6px'; row.appendChild(tx); body.appendChild(row);
    });
  }

  /* ---------------- panel control ---------------- */
  var RENDER = { tactics: tabTactics, players: tabPlayers, subs: tabSubs, stats: tabStats, heat: tabHeat, feed: tabFeed };
  PAN.open = function (tab) {
    G.tab = tab; G.open = true; $('panel').classList.remove('hidden'); $('panTitle').textContent = TABS[tab];
    Array.prototype.forEach.call(document.querySelectorAll('#dock [data-tab]'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    var teamTab = tab === 'tactics' || tab === 'players' || tab === 'subs';
    var sw = $('panTeamSw'); sw.innerHTML = '';
    if (teamTab) [0, 1].forEach(function (t) { var b = h('button', 'nbtn sm' + (G.tid === t ? ' on' : ''), (t ? '' : '') + esc(G.M.teams[t].name) + (G.user[t] ? '' : ' 👁')); b.onclick = function () { G.tid = t; G.selSlot = -1; PAN.open(tab); }; sw.appendChild(b); });
    PAN.refresh(true); if (G.onPanel) G.onPanel(true);
  };
  PAN.close = function () { G.open = false; G.tab = ''; $('panel').classList.add('hidden'); Array.prototype.forEach.call(document.querySelectorAll('#dock [data-tab]'), function (b) { b.classList.remove('on'); }); if (G.onPanel) G.onPanel(false); };
  PAN.refresh = function (force) {
    if (!G.open || !G.M) return;
    var body = $('panBody'), ae = document.activeElement;
    if (!force && ae && body.contains(ae) && (ae.tagName === 'SELECT' || ae.tagName === 'INPUT')) return;
    var st = body.scrollTop; body.innerHTML = ''; RENDER[G.tab](body); body.scrollTop = st; G.lastRefresh = performance.now();
  };

  /* ---------------- flat 2D pitch (mini radar and the no-WebGL fallback) ---------------- */
  PAN.drawFlat = function (cv, M, a, o) {
    o = o || {}; var g = cv.getContext('2d'), W = cv.width, H = cv.height, pad = Math.round(W / 60), sx = (W - 2 * pad) / PL, sy = (H - 2 * pad) / PW, big = o.big;
    var i, t; g.fillStyle = '#17642d'; g.fillRect(0, 0, W, H);
    for (i = 0; i < 12; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.03)' : 'rgba(0,0,0,.05)'; g.fillRect(pad + i * PL / 12 * sx, pad, PL / 12 * sx, PH(H, pad)); }
    function PH(hh, p) { return hh - 2 * p; }
    pitchLines(g, W, H, pad);
    function X(x) { return pad + x * sx; } function Y(y) { return pad + y * sy; }
    // defensive lines
    for (t = 0; t < 2; t++) {
      var T = M.teams[t], u = T.dlU; if (u == null || !isFinite(u)) continue; var lx = T.dir > 0 ? u : PL - u;
      g.setLineDash([6, 5]); g.strokeStyle = G.kit[t]; g.globalAlpha = .75; g.lineWidth = 2; g.beginPath(); g.moveTo(X(lx), Y(0)); g.lineTo(X(lx), Y(PW)); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    }
    var rad = Math.max(5, W / 52);
    for (t = 0; t < 2; t++) M.teams[t].squad.forEach(function (P) {
      if (P.slot < 0 || P.off || P.red) return;
      var jump = Math.hypot(P.x - P.px, P.y - P.py) > 5, x = jump ? P.x : lerp(P.px, P.x, a), y = jump ? P.y : lerp(P.py, P.y, a);
      g.beginPath(); g.arc(X(x), Y(y), rad, 0, 6.3); g.fillStyle = P.slot === 0 ? '#111' : G.kit[t]; g.fill(); g.lineWidth = M.ball.owner === P ? 3 : 1.5; g.strokeStyle = M.ball.owner === P ? '#ffd23f' : '#fff'; g.stroke();
      if (rad > 6) { g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(rad * 1.05) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(P.num, X(x), Y(y) + 1); }
    });
    var B = M.ball, bx = lerp(B.px, B.x, a), by = lerp(B.py, B.y, a); g.beginPath(); g.arc(X(bx), Y(by) - B.z * 0.6, Math.max(3, rad * 0.5), 0, 6.3); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke();
    g.textAlign = 'left';
  };

  /* ---------------- summary (half-time / full-time) ---------------- */
  PAN.summaryHTML = function (M, final) {
    var S = TS.summary(M), A = M.teams[0], B = M.teams[1], out = '';
    var goals = M.ev.filter(function (e) { return e.type === 'goal'; });
    out += '<h2>' + (final ? 'FULL TIME' : 'HALF TIME') + '</h2>';
    out += '<div class="bigscore"><div><small style="color:' + G.kit[0] + '">' + esc(A.name) + '</small></div><div>' + A.score + ' – ' + B.score + '</div><div><small style="color:' + G.kit[1] + '">' + esc(B.name) + '</small></div></div>';
    if (goals.length) out += '<div class="note" style="text-align:center;margin-bottom:8px">' + goals.map(function (e) { var pn = esc(e.pn); return '⚽ ' + e.min + '′ ' + pn + (e.own ? ' (og)' : '') + (e.pen ? ' (pen)' : '') + ' <span style="color:' + G.kit[e.team] + '">●</span>'; }).join(' &nbsp; ') + '</div>';
    if (final && S.motm) out += '<div class="motm">⭐ Man of the match: ' + esc(S.motm.name) + ' (' + esc(M.teams[S.motm.team].name) + ') — ' + S.motm.rating.toFixed(1) + (S.motm.goals ? ' · ' + S.motm.goals + ' goal' + (S.motm.goals > 1 ? 's' : '') : '') + (S.motm.assists ? ' · ' + S.motm.assists + ' assist' + (S.motm.assists > 1 ? 's' : '') : '') + '</div>';
    out += '<div class="cols"><div><table class="tb"><tr><th>Stat</th><th class="r">' + esc(A.name.slice(0, 12)) + '</th><th class="r">' + esc(B.name.slice(0, 12)) + '</th></tr>';
    statRows(M).forEach(function (x) { out += '<tr><td>' + x.l + '</td><td class="r">' + x.a.toFixed(x.dp) + x.suf + '</td><td class="r">' + x.b.toFixed(x.dp) + x.suf + '</td></tr>'; });
    out += '</table></div><div>';
    S.teams.forEach(function (tm, t) {
      var ps = tm.players.slice().sort(function (p, q) { return q.rating - p.rating; }).slice(0, 6);
      out += '<table class="tb" style="margin-bottom:8px"><tr><th colspan="3" style="color:' + G.kit[t] + '">' + esc(tm.name) + ' — top performers</th></tr>';
      ps.forEach(function (p) { out += '<tr><td>' + p.num + ' ' + esc(p.name) + '</td><td>' + p.pos + (p.s.goals ? ' ⚽' + p.s.goals : '') + (p.s.assists ? ' 🅰' + p.s.assists : '') + '</td><td class="r">' + p.rating.toFixed(1) + '</td></tr>'; });
      out += '</table>';
    });
    out += '</div></div>';
    var chg = G.log[0].concat(G.log[1]).sort(function (p, q) { return p.t - q.t; });
    if (chg.length) { out += '<div class="sec" style="margin-top:10px"><h5>Tactical changes</h5>'; chg.slice(-14).forEach(function (c) { out += '<div class="note">' + c.min + '′ <span style="color:' + G.kit[c.team] + '">●</span> ' + esc(c.text) + '</div>'; }); out += '</div>'; }
    return out;
  };
  return PAN;
})();
