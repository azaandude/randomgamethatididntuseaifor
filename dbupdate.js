/* NAME-O-MATIC 9000 — live database updater
 *
 * Pulls squads, stadium coordinates, managers and short club histories from Wikidata / Wikipedia straight from the
 * visitor's browser (both services allow that) and keeps the result in localStorage ("nom_db_overlay"). database.js
 * applies that overlay on top of the built-in data on every page, so everything that reads NOMDB sees the update.
 * Offline, blocked or never run = the built-in data is used untouched. Nothing is ever sent to any other server.
 *
 * Used by: database.html (the "Live updates" tab: Update now / Stop / Reset, league picker, auto-update switch,
 * export / import) and, with data-auto on the script tag, by index.html / app.html for a quiet background refresh.
 *
 * What is real and what is estimated:
 *   - club facts (stadium, capacity, coordinates, manager, founding year) and the history blurb come from Wikidata /
 *     Wikipedia as they are;
 *   - squads come from Wikidata ("member of sports team" with no end date), so they are only as current as the
 *     volunteers who edit it;
 *   - Wikidata has no ratings, so players it adds get ESTIMATED ratings (marked est.), based on their club's rating
 *     and their position. Players already in the database keep their ratings.
 */
(function () {
  'use strict';
  if (window.NOMUP) return;
  var SCRIPT = document.currentScript, AUTO_TAG = !!(SCRIPT && SCRIPT.getAttribute('data-auto') !== null);
  var SCRIPT_SRC = SCRIPT && SCRIPT.src ? SCRIPT.src : '';
  var DELAY = SCRIPT ? parseInt(SCRIPT.getAttribute('data-delay'), 10) : NaN;          // ms to wait after the page has loaded before the quiet update starts (default 6000)
  var AUTO_MAX = SCRIPT ? parseInt(SCRIPT.getAttribute('data-max'), 10) : NaN;         // leagues per quiet update (default 2)
  var TOAST = !(SCRIPT && SCRIPT.getAttribute('data-toast') === '0');                  // database.html shows its own status line instead
  var FAST = !!window.NOM_UPDATER_FAST;                          // tests only: no politeness gaps

  var KEY = 'nom_db_overlay', KCFG = 'nom_db_cfg', DAY = 86400000;
  var API = 'https://www.wikidata.org/w/api.php';
  var SPARQL = 'https://query.wikidata.org/sparql';
  var WIKI = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
  var SKIP = { wsl: 1 };                                          // the women's league shares club names with the men's clubs
  var FRESH = { prem: 7, champ: 7, laliga: 7, bundesliga: 7, seriea: 7, ligue1: 7 };   // days between refreshes; other leagues 21
  var RESUME_MS = 45 * 60 * 1000;                                 // a squad fetched less than this long ago is not fetched again (lets an interrupted run resume)
  var MISS_MS = 30 * DAY;                                         // a club that could not be found on Wikidata is not searched for again for this long
  var SQUAD_TARGET = 24, QUOTA = { G: 3, D: 8, M: 8, F: 6 };      // squads are filled up to this size, in roughly this shape
  var ALIAS = {
    'Man City': 'Manchester City', 'Man United': 'Manchester United', 'Newcastle': 'Newcastle United', 'Tottenham': 'Tottenham Hotspur',
    'Wolves': 'Wolverhampton Wanderers', 'Brighton': 'Brighton & Hove Albion', 'West Ham': 'West Ham United', 'Bournemouth': 'AFC Bournemouth',
    'Barcelona': 'FC Barcelona', 'Athletic Bilbao': ['Athletic Bilbao', 'Athletic Club'], 'Celta Vigo': 'RC Celta de Vigo', 'Mallorca': 'RCD Mallorca',
    'Alavés': 'Deportivo Alavés', 'Osasuna': 'CA Osasuna', 'Espanyol': 'RCD Espanyol', 'Levante': 'Levante UD', 'Getafe': 'Getafe CF',
    'Bayern Munich': 'FC Bayern Munich', 'Mainz 05': '1. FSV Mainz 05', 'TSG Hoffenheim': 'TSG 1899 Hoffenheim', 'Werder Bremen': 'SV Werder Bremen',
    'Augsburg': 'FC Augsburg', 'Union Berlin': '1. FC Union Berlin',
    'Inter Milan': ['Inter Milan', 'Internazionale'], 'Napoli': 'S.S.C. Napoli', 'Atalanta': 'Atalanta BC', 'Roma': 'AS Roma', 'Lazio': 'S.S. Lazio',
    'Fiorentina': 'ACF Fiorentina', 'Bologna': 'Bologna FC 1909', 'Torino': 'Torino FC', 'Genoa': 'Genoa CFC', 'Como': 'Como 1907', 'Parma': 'Parma Calcio 1913',
    'Udinese': 'Udinese Calcio', 'Cagliari': 'Cagliari Calcio', 'Lecce': 'US Lecce', 'Sassuolo': 'US Sassuolo Calcio', 'Cremonese': 'US Cremonese',
    'PSG': 'Paris Saint-Germain', 'Lens': 'RC Lens', 'Lille': 'Lille OSC', 'Marseille': 'Olympique de Marseille', 'Lyon': 'Olympique Lyonnais', 'Nice': 'OGC Nice',
    'Rennes': 'Stade Rennais', 'Strasbourg': 'RC Strasbourg', 'Toulouse': 'Toulouse FC', 'Nantes': 'FC Nantes', 'Brest': 'Stade Brestois 29',
    'Le Havre': 'Le Havre AC', 'Auxerre': 'AJ Auxerre', 'Angers': 'Angers SCO', 'Lorient': 'FC Lorient',
    'Ajax': 'AFC Ajax', 'NEC Nijmegen': 'N.E.C.', 'sc Heerenveen': 'SC Heerenveen', 'Excelsior': 'Excelsior Rotterdam', 'Telstar': 'SC Telstar',
    'Benfica': 'S.L. Benfica', 'SC Braga': 'S.C. Braga', 'Vitória de Guimarães': 'Vitória S.C.', 'Famalicão': 'F.C. Famalicão', 'Estoril': 'G.D. Estoril Praia',
    'Arouca': 'F.C. Arouca', 'Alverca': 'F.C. Alverca', 'Estrela da Amadora': 'C.F. Estrela da Amadora', 'Santa Clara': 'C.D. Santa Clara', 'Casa Pia': 'Casa Pia A.C.',
    'Tondela': 'C.D. Tondela', 'AVS': 'AVS Futebol SAD',
    'LAFC': 'Los Angeles FC', 'Seattle Sounders': 'Seattle Sounders FC', 'Orlando City': 'Orlando City SC',
    'Al-Hilal': ['Al-Hilal', 'Al Hilal SFC'], 'Al-Ittihad': ['Al-Ittihad', 'Ittihad FC'], 'Al-Ahli': ['Al-Ahli Saudi FC', 'Al-Ahli'],
    'Celtic': 'Celtic F.C.', 'Rangers': 'Rangers F.C.', 'Aberdeen': 'Aberdeen F.C.', 'Dundee': 'Dundee F.C.', 'Falkirk': 'Falkirk F.C.',
    'Flamengo': 'CR Flamengo', 'Palmeiras': 'SE Palmeiras', 'São Paulo': 'São Paulo FC', 'Grêmio': 'Grêmio FBPA', 'Internacional': 'SC Internacional',
    'Botafogo': 'Botafogo de Futebol e Regatas', 'Cruzeiro': 'Cruzeiro Esporte Clube', 'Atlético Mineiro': 'Clube Atlético Mineiro',
    'River Plate': 'Club Atlético River Plate', 'Platense': 'Club Atlético Platense', 'Racing Club': 'Racing Club de Avellaneda',
    'Independiente': 'Club Atlético Independiente', 'San Lorenzo': 'San Lorenzo de Almagro', 'Estudiantes': 'Estudiantes de La Plata',
    'Vélez Sarsfield': 'Club Atlético Vélez Sarsfield', 'Toluca': 'Deportivo Toluca F.C.', 'Guadalajara': 'C.D. Guadalajara', 'Monterrey': 'C.F. Monterrey',
    'Pachuca': 'C.F. Pachuca', 'Zamalek': 'Zamalek SC', 'Al Ahly': 'Al Ahly SC', 'Al Masry': 'Al Masry SC', 'ENPPI': 'ENPPI Club'
  };
  var CW = { England: ['england', 'wales', 'united kingdom', 'english', 'welsh'], Scotland: ['scotland', 'united kingdom', 'scottish'], Spain: ['spain', 'spanish'],
    Germany: ['germany', 'german'], Italy: ['italy', 'italian'], France: ['france', 'french'], Netherlands: ['netherlands', 'dutch'], Portugal: ['portugal', 'portuguese'],
    'USA/Canada': ['united states', 'canada', 'american', 'canadian', 'usa'], Japan: ['japan', 'japanese'], 'Saudi Arabia': ['saudi'], Brazil: ['brazil', 'brazilian'],
    Argentina: ['argentina', 'argentine'], Mexico: ['mexico', 'mexican'], Egypt: ['egypt', 'egyptian'] };

  // ───────────────────────────── storage ─────────────────────────────
  function lsGet(k) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function blank() { return { v: 1, when: 0, leagues: {}, qids: {}, miss: {}, sq: {}, clubs: {}, adds: {}, moves: [], runs: [] }; }
  function loadOverlay() {
    var o = lsGet(KEY), b = blank();
    if (!o || typeof o !== 'object' || o.v !== 1) return b;
    for (var k in b) if (o[k] === undefined || o[k] === null) o[k] = b[k];
    return o;
  }
  function cfg() {
    var c = lsGet(KCFG) || {};
    return { auto: c.auto !== false, facts: c.facts !== false, squads: c.squads !== false, blurbs: c.blurbs !== false, lastTry: c.lastTry || 0, lastErr: c.lastErr || '', autoAt: c.autoAt || 0, autoNote: c.autoNote || '' };
  }
  function saveCfg(patch) { var c = lsGet(KCFG) || {}; for (var k in patch) c[k] = patch[k]; lsSet(KCFG, c); }
  function persist(ov) {
    if (lsSet(KEY, ov)) return true;
    var k;
    for (k in ov.clubs) delete ov.clubs[k].blurb;                        // too big for this browser's storage: drop the long text first
    if (lsSet(KEY, ov)) return true;
    for (k in ov.adds) ov.adds[k] = (ov.adds[k] || []).slice(0, 12);
    return lsSet(KEY, ov);
  }

  // ───────────────────────────── network ─────────────────────────────
  var RUN = null;
  function getJSON(url, o) {
    o = o || {};
    var tries = o.tries || 3, timeout = o.timeout || 30000, n = 0;
    return new Promise(function (resolve, reject) {
      (function go() {
        n++;
        if (RUN && RUN.cancelled) return reject(new Error('cancelled'));
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctl) ctl.abort(); }, timeout);
        function retry(e, wait) {
          if (n >= tries || (RUN && RUN.cancelled)) return reject(e);
          setTimeout(go, FAST ? 10 : Math.min(Math.max(wait || 0, 1500 * n * n), 20000));
        }
        fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
          clearTimeout(timer);
          if (r.status === 429 || r.status >= 500) return retry(new Error('HTTP ' + r.status), (parseFloat(r.headers.get('retry-after')) || 0) * 1000);
          if (!r.ok) return reject(new Error('HTTP ' + r.status));
          return r.json().then(resolve, function (e) { retry(e, 0); });
        }, function (e) { clearTimeout(timer); retry(e, 0); });
      })();
    });
  }
  function makePool(limit, gap) {
    var active = 0, queue = [], lastStart = 0;
    function pump() {
      while (active < limit && queue.length) {
        var job = queue.shift(); active++;
        var wait = Math.max(0, lastStart + gap - Date.now()); lastStart = Date.now() + wait;
        (function (job) {
          setTimeout(function () {
            Promise.resolve().then(job.fn).then(job.res, job.rej).then(function () { active--; pump(); });
          }, wait);
        })(job);
      }
    }
    return { add: function (fn) { return new Promise(function (res, rej) { queue.push({ fn: fn, res: res, rej: rej }); pump(); }); } };
  }
  var PAPI = makePool(3, FAST ? 0 : 120), PQ = makePool(1, FAST ? 0 : 1400), PWP = makePool(3, FAST ? 0 : 120);
  function sparql(q) { return PQ.add(function () { return getJSON(SPARQL + '?format=json&query=' + encodeURIComponent(q), { timeout: 60000 }); }); }

  // ───────────────────────────── helpers ─────────────────────────────
  function nk(s) { return (window.NOMDB && window.NOMDB.norm) ? window.NOMDB.norm(s) : String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function toks(name) { return nk(name).replace(/\bjr\b/g, 'junior').split(' ').filter(Boolean); }
  function qidOf(v) { var m = /(Q\d+)$/.exec(v || ''); return m ? m[1] : ''; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function h01(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; }
  function posGroup(p) { return p === 'GK' ? 'G' : (p === 'CB' || p === 'LB' || p === 'RB') ? 'D' : (p === 'LW' || p === 'RW' || p === 'ST' || p === 'CF') ? 'F' : 'M'; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function mapPos(labels) {
    var found = {};
    (labels || []).forEach(function (l) {
      l = String(l).toLowerCase();
      var c = '';
      if (/goalkeeper|goalie/.test(l)) c = 'GK';
      else if (/centre-back|center-back|central defender|centre back|center back|sweeper|libero/.test(l)) c = 'CB';
      else if (/left[- ]back|left wing[- ]?back|left full[- ]?back/.test(l)) c = 'LB';
      else if (/right[- ]back|right wing[- ]?back|right full[- ]?back/.test(l)) c = 'RB';
      else if (/full[- ]?back|wing[- ]?back/.test(l)) c = 'RB';
      else if (/defensive midfield|holding midfield|anchor/.test(l)) c = 'CDM';
      else if (/attacking midfield|playmaker|trequartista|second striker/.test(l)) c = 'CAM';
      else if (/left winger|left midfield|left wing/.test(l)) c = 'LW';
      else if (/right winger|right midfield|right wing/.test(l)) c = 'RW';
      else if (/winger|wide midfield|\bwing\b/.test(l)) c = 'RW';
      else if (/central midfield|box-to-box|midfielder|midfield/.test(l)) c = 'CM';
      else if (/striker|centre-forward|center-forward|centre forward|center forward|forward|attacker/.test(l)) c = 'ST';
      else if (/defender|defence|defense/.test(l)) c = 'CB';
      if (c) found[c] = 1;
    });
    var order = ['GK', 'LB', 'RB', 'CB', 'CDM', 'CAM', 'LW', 'RW', 'ST', 'CM'];
    for (var i = 0; i < order.length; i++) if (found[order[i]]) return order[i];
    return 'CM';
  }
  function flag(iso, label) {
    label = String(label || '');
    var tag = function (cs) { return String.fromCodePoint.apply(null, [0x1F3F4].concat(cs, [0xE007F])); };
    if (label === 'England') return tag([0xE0067, 0xE0062, 0xE0065, 0xE006E, 0xE0067]);
    if (label === 'Scotland') return tag([0xE0067, 0xE0062, 0xE0073, 0xE0063, 0xE0074]);
    if (label === 'Wales') return tag([0xE0067, 0xE0062, 0xE0077, 0xE006C, 0xE0073]);
    if (label === 'Northern Ireland') iso = 'GB';
    iso = String(iso || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(iso)) return '🏳️';
    return String.fromCodePoint(0x1F1E6 + iso.charCodeAt(0) - 65, 0x1F1E6 + iso.charCodeAt(1) - 65);
  }
  var PROF = null;
  function posProfile() {
    if (PROF) return PROF;
    var sums = {}, cnt = {}, keys = ['pac', 'sho', 'pas', 'dri', 'def', 'phy'];
    window.NOMDB.leagues.forEach(function (lg) { lg.clubs.forEach(function (c) { (c.players || []).forEach(function (p) {
      if (p.est || !p.pos || typeof p.ovr !== 'number') return;
      var s = sums[p.pos] || (sums[p.pos] = { pac: 0, sho: 0, pas: 0, dri: 0, def: 0, phy: 0 });
      keys.forEach(function (k) { s[k] += (p[k] || 0) - p.ovr; });
      cnt[p.pos] = (cnt[p.pos] || 0) + 1;
    }); }); });
    var dflt = { GK: { pac: -30, sho: -68, pas: -16, dri: -32, def: 2, phy: -4 }, CB: { pac: -8, sho: -34, pas: -12, dri: -16, def: 2, phy: 0 },
      LB: { pac: -4, sho: -26, pas: -8, dri: -6, def: -2, phy: -8 }, RB: { pac: -4, sho: -26, pas: -8, dri: -6, def: -2, phy: -8 },
      CDM: { pac: -12, sho: -18, pas: -4, dri: -8, def: 0, phy: -2 }, CM: { pac: -10, sho: -10, pas: -2, dri: -4, def: -14, phy: -8 },
      CAM: { pac: -8, sho: -4, pas: 0, dri: 0, def: -30, phy: -14 }, LW: { pac: -2, sho: -6, pas: -6, dri: 0, def: -42, phy: -16 },
      RW: { pac: -2, sho: -6, pas: -6, dri: 0, def: -42, phy: -16 }, ST: { pac: -4, sho: 0, pas: -12, dri: -4, def: -42, phy: -6 } };
    PROF = {};
    Object.keys(dflt).forEach(function (pos) {
      PROF[pos] = {};
      keys.forEach(function (k) { PROF[pos][k] = cnt[pos] >= 8 ? sums[pos][k] / cnt[pos] : dflt[pos][k]; });
    });
    return PROF;
  }
  function estimate(w, club) {
    var base = club.rating || 60, pf = posProfile()[w.pos] || posProfile().CM;
    var ovr = Math.round(base - 15 + h01(w.name) * 13);
    if (w.age >= 22 && w.age <= 31) ovr += 1;
    if (w.age <= 19) ovr -= 4;
    ovr = clamp(ovr, 38, Math.max(40, base - 1));
    var out = { ovr: ovr };
    ['pac', 'sho', 'pas', 'dri', 'def', 'phy'].forEach(function (k) { out[k] = clamp(Math.round(ovr + pf[k] + (h01(k + w.name) - 0.5) * 8), 15, 96); });
    if (w.age >= 33) out.pac = clamp(out.pac - 6, 15, 96);
    if (w.age <= 20) out.phy = clamp(out.phy - 4, 15, 96);
    return out;
  }

  // is this Wikidata player (w) the same man as this database player (p)?  other=true: p is at a different club, so be strict.
  function tokMatch(x, y) {
    if (x.length < 4 || y.length < 4) return false;
    if (x === y) return true;
    var s = x.length <= y.length ? x : y, l = s === x ? y : x;
    return l.length >= 5 && l.indexOf(s) === 0;                          // "Rodri" ~ "Rodrigo"
  }
  function sameMan(p, w, other) {
    var a = toks(p.name), b = toks(w.name);
    var ageOk = typeof p.age !== 'number' || !w.refAge || Math.abs(p.age - w.refAge) <= 1;
    var posOk = posGroup(p.pos) === posGroup(w.pos);
    if (a.join(' ') === b.join(' ')) return other ? (ageOk && posOk) : true;
    if (!ageOk || !posOk) return false;
    var s = a.length <= b.length ? a : b, l = s === a ? b : a;
    if (s.length && s.every(function (t) { return l.indexOf(t) >= 0; })) return true;          // "Gabriel" ~ "Gabriel Magalhães", "Son Heung Min" ~ "Heung Min Son"
    return a.some(function (x, i) { return b.some(function (y, j) {
      if (!(i === a.length - 1 || j === b.length - 1 || a.length === 1 || b.length === 1)) return false;   // a shared first name alone is not enough
      return tokMatch(x, y);
    }); });
  }
  function buildIndex() {
    var byName = {}, byTok = {};
    window.NOMDB.leagues.forEach(function (lg) { lg.clubs.forEach(function (cl) { (cl.players || []).forEach(function (p) {
      if (p.est) return;
      var e = { key: lg.id + '|' + cl.name, p: p }, k = nk(p.name);
      (byName[k] = byName[k] || []).push(e);
      toks(p.name).forEach(function (t) { if (t.length >= 4) (byTok[t] = byTok[t] || []).push(e); });
    }); }); });
    return { byName: byName, byTok: byTok };
  }
  function findElsewhere(idx, key, w) {
    var seen = [], hit = null;
    function test(list) {
      (list || []).forEach(function (e) {
        if (hit || e.key === key || seen.indexOf(e) >= 0) return;
        seen.push(e);
        if (sameMan(e.p, w, true)) hit = e;
      });
    }
    test(idx.byName[nk(w.name)]);
    if (!hit) toks(w.name).forEach(function (t) { if (t.length >= 4) test(idx.byTok[t]); });
    return hit;
  }
  function reviewMs(lg) {
    var m = (window.NOMDB && window.NOMDB.meta) || {};
    var d = Date.parse(((m.leagues && m.leagues[lg.id]) || m.lastFullReview || '') + 'T00:00:00Z');
    return isFinite(d) ? d : Date.parse('2026-05-01T00:00:00Z');
  }

  // ───────────────────────────── Wikidata ─────────────────────────────
  function searchTerms(club) {
    var t = [], a = ALIAS[club.name];
    if (a) t = t.concat(a);
    t.push(club.name);
    if (club.name.indexOf('-') >= 0) t.push(club.name.replace(/-/g, ' '));
    if (!/\bF\.?C\.?$/i.test(club.name)) t.push(club.name + ' F.C.');
    return t.filter(function (x, i) { return t.indexOf(x) === i; }).slice(0, 4);
  }
  function scoreCandidate(c, club, lg, term) {
    var d = String(c.description || '').toLowerCase(), l = String(c.label || '').toLowerCase(), s = 0;
    if (/football|soccer|fútbol|calcio|fußball|voetbal|futebol/.test(d)) s += 10; else s -= 6;
    if (/women|female|ladies|feminin|femenin|w\.f\.c|\bu ?(1[5-9]|2[0-3])\b|youth|reserve|academy|futsal|basketball|rugby|handball|volleyball|cricket|hockey|american football|stadium|\b(city|town|village|municipality|commune|district|suburb|borough) in\b/.test(d + ' ' + l)) s -= 14;
    (CW[lg.country] || []).some(function (w) { return d.indexOf(w) >= 0; }) && (s += 5);
    if (club.city && d.indexOf(String(club.city).toLowerCase()) >= 0) s += 3;
    var ct = nk(term || club.name).split(' ').filter(function (t) { return t.length > 1; }), lt = nk(c.label) + ' ' + nk(c.match && c.match.text);
    if (ct.length) s += 4 * ct.filter(function (t) { return lt.indexOf(t) >= 0; }).length / ct.length;
    if (c.match && nk(c.match.text) === nk(term || club.name)) s += 2;
    return s;
  }
  async function resolveClub(lg, club) {
    var terms = searchTerms(club);
    for (var i = 0; i < terms.length; i++) {
      var url = API + '?action=wbsearchentities&format=json&origin=*&language=en&uselang=en&type=item&limit=8&search=' + encodeURIComponent(terms[i]);
      var j = await PAPI.add(function () { return getJSON(url); });
      var best = null, bs = -99;
      ((j && j.search) || []).forEach(function (c) { var s = scoreCandidate(c, club, lg, terms[i]); if (s > bs) { bs = s; best = c; } });
      if (best && bs >= 8) return best.id;
    }
    return '';
  }
  function factsQuery(ids) {
    return 'SELECT ?c ?venueLabel ?cap ?coord ?inc ?coachLabel ?art WHERE {VALUES ?c {' + ids.map(function (q) { return 'wd:' + q; }).join(' ') + '} ' +
      'OPTIONAL{?c p:P115 ?vs. ?vs ps:P115 ?venue. FILTER NOT EXISTS{?vs pq:P582 ?ve} OPTIONAL{?venue wdt:P625 ?coord} OPTIONAL{?venue wdt:P1083 ?cap}} ' +
      'OPTIONAL{?c wdt:P571 ?inc} ' +
      'OPTIONAL{?c p:P286 ?cs. ?cs ps:P286 ?coach. FILTER NOT EXISTS{?cs pq:P582 ?ce}} ' +
      'OPTIONAL{?art schema:about ?c; schema:isPartOf <https://en.wikipedia.org/>} ' +
      'SERVICE wikibase:label{bd:serviceParam wikibase:language "en".}}';
  }
  function parseFacts(rows) {
    var by = {};
    (rows || []).forEach(function (r) {
      var id = qidOf(r.c && r.c.value); if (!id) return;
      var f = by[id] || (by[id] = { venues: {}, order: [] });
      if (r.inc && !f.founded) { var y = parseInt(String(r.inc.value).slice(0, 4), 10); if (y > 1800 && y < 2100) f.founded = y; }
      if (r.coachLabel && !/^Q\d+$/.test(r.coachLabel.value) && !f.manager) f.manager = r.coachLabel.value;
      if (r.art && !f.wiki) { var t = String(r.art.value).split('/wiki/')[1]; if (t) { try { f.wiki = decodeURIComponent(t); } catch (e) { f.wiki = t; } } }
      var vn = r.venueLabel && !/^Q\d+$/.test(r.venueLabel.value) ? r.venueLabel.value : '';
      if (!vn) return;
      var v = f.venues[vn];
      if (!v) { v = f.venues[vn] = { cap: 0 }; f.order.push(vn); }
      if (r.cap) { var cp = parseInt(r.cap.value, 10); if (cp >= 500 && cp <= 250000 && cp > v.cap) v.cap = cp; }
      if (r.coord && v.lat === undefined) {
        var m = /Point\(\s*([-+0-9.eE]+)\s+([-+0-9.eE]+)\s*\)/.exec(r.coord.value);
        if (m) { var lo = parseFloat(m[1]), la = parseFloat(m[2]); if (isFinite(lo) && isFinite(la) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) { v.lat = Math.round(la * 10000) / 10000; v.lng = Math.round(lo * 10000) / 10000; } }
      }
    });
    var out = {};
    Object.keys(by).forEach(function (id) {
      var f = by[id], pick = '', o = {};
      f.order.forEach(function (vn) { if (!pick || (f.venues[vn].lat !== undefined && f.venues[pick].lat === undefined)) pick = vn; });   // one venue, with its own capacity and coordinates
      if (pick) { var v = f.venues[pick]; o.stadium = pick; if (v.cap) o.cap = v.cap; if (v.lat !== undefined) { o.lat = v.lat; o.lng = v.lng; } }
      if (f.founded) o.founded = f.founded;
      if (f.manager) o.manager = f.manager;
      if (f.wiki) o.wiki = f.wiki;
      out[id] = o;
    });
    return out;
  }
  function squadQuery(qid) {
    return 'SELECT ?p ?pLabel ?dob ?posLabel ?iso ?natLabel ?start WHERE {' +
      '?p p:P54 ?st. ?st ps:P54 wd:' + qid + '. FILTER NOT EXISTS{?st pq:P582 ?e} ' +
      '?p wdt:P106 wd:Q937857; wdt:P569 ?dob. FILTER NOT EXISTS{?p wdt:P570 ?d} ' +
      'FILTER(?dob > "1984-01-01T00:00:00Z"^^xsd:dateTime) ' +
      'OPTIONAL{?st pq:P580 ?start} ' +
      'FILTER NOT EXISTS{?p p:P54 ?st2. ?st2 ps:P54 ?t2; pq:P580 ?s2. ?t2 wdt:P31 wd:Q476028. FILTER(?t2 != wd:' + qid + ' && BOUND(?start) && ?s2 > ?start)} ' +
      'OPTIONAL{?p wdt:P413 ?pos} OPTIONAL{?p wdt:P27 ?nat. OPTIONAL{?nat wdt:P297 ?iso}} ' +
      'SERVICE wikibase:label{bd:serviceParam wikibase:language "en".}}';
  }
  function parseSquad(rows, refMs) {
    var P = {}, now = Date.now(), ref = refMs || now, YR = 365.2425 * DAY;
    (rows || []).forEach(function (r) {
      var id = qidOf(r.p && r.p.value); if (!id) return;
      var o = P[id] || (P[id] = { id: id, name: '', dob: 0, pos: [], iso: '', nat: '', start: 0 });
      if (r.pLabel && !o.name) o.name = String(r.pLabel.value).replace(/\s*\(.*?\)\s*$/, '').trim();
      if (r.dob && !o.dob) o.dob = Date.parse(r.dob.value) || 0;
      if (r.posLabel) o.pos.push(r.posLabel.value);
      if (r.iso && !o.iso) o.iso = r.iso.value;
      if (r.natLabel && !o.nat) o.nat = r.natLabel.value;
      if (r.start) { var t = Date.parse(r.start.value); if (t > o.start) o.start = t; }
    });
    var list = [];
    Object.keys(P).forEach(function (id) {
      var o = P[id];
      if (!o.name || /^Q\d+$/.test(o.name) || !o.dob) return;
      o.age = Math.floor((now - o.dob) / YR);
      o.refAge = Math.floor((ref - o.dob) / YR);
      if (o.age < 15 || o.age > 42) return;
      o.pos = mapPos(o.pos);
      list.push(o);
    });
    list.sort(function (a, b) { return (b.start || 0) - (a.start || 0); });
    return list.slice(0, 45);
  }
  function pickBlurb(extract) {
    var t = String(extract || '').replace(/\s*\([^()]{0,160}\)/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    var re = /[.!?]\s+(?=[A-Z“"])/g, m, cut = -1;
    while ((m = re.exec(t))) { if (m.index + 1 >= 200) { cut = m.index + 1; break; } }      // end at the first sentence boundary after ~200 characters (so "F.C. " does not cut it short)
    var out = cut > 0 ? t.slice(0, cut) : t;
    if (out.length > 420) { out = out.slice(0, 420); out = out.slice(0, out.lastIndexOf(' ')) + '…'; }
    return out;
  }
  async function fetchBlurb(title) {
    var j = await PWP.add(function () { return getJSON(WIKI + encodeURIComponent(String(title).replace(/ /g, '_')), { tries: 2, timeout: 20000 }); });
    return pickBlurb(j && j.extract);
  }

  // one club's Wikidata squad → what to add to the overlay (new players, transfers); returns nothing, changes ov and st
  function processSquad(lg, cl, key, list, ov, idx, st) {
    var mine = cl.players || [], refMs = reviewMs(lg), since = refMs - 7 * DAY;
    var wdKeys = {}, fresh = [];
    list.forEach(function (w) {
      wdKeys[nk(w.name)] = 1;
      if (mine.some(function (p) { return sameMan(p, w, false); })) { st.matched++; return; }
      var other = findElsewhere(idx, key, w);
      if (other) {
        if (w.start && w.start >= since) {                           // he really signed for this club after the database was last reviewed
          var dup = ov.moves.some(function (m) { return m.from === other.key && m.to === key && nk(m.name) === nk(other.p.name); });
          if (!dup) { ov.moves.push({ from: other.key, to: key, name: other.p.name, at: Date.now() }); st.moved++; }
        }
        return;                                                      // the same man under another club: never duplicate him
      }
      fresh.push(w);
    });
    // earlier additions stay only while Wikidata still lists the player at this club
    var kept = (ov.adds[key] || []).filter(function (p) { return wdKeys[nk(p.name)]; });
    var seen = {}, existing = [];
    mine.concat(kept).forEach(function (p) { var k = nk(p.name); if (!seen[k]) { seen[k] = 1; existing.push(p); } });
    fresh = fresh.filter(function (w) { return !seen[nk(w.name)]; });
    var cnt = { G: 0, D: 0, M: 0, F: 0 }, room = Math.max(0, SQUAD_TARGET - existing.length), picks = [];
    existing.forEach(function (p) { cnt[posGroup(p.pos)]++; });
    function pick(source, useQuota) {
      source.forEach(function (w) {
        var g = posGroup(w.pos);
        if (picks.length >= room || picks.indexOf(w) >= 0) return;
        if (useQuota && cnt[g] >= QUOTA[g]) return;
        picks.push(w); cnt[g]++;
      });
    }
    var dated = fresh.filter(function (w) { return w.start; }), undated = fresh.filter(function (w) { return !w.start; });
    pick(dated, true); pick(dated, false);                           // players with a known start date first (a player with no dates is more likely a stale entry)
    if (existing.length + picks.length < 18) {
      var save = room; room = Math.min(room, Math.max(0, 18 - existing.length));
      pick(undated, true); pick(undated, false); room = save;
    }
    var made = picks.map(function (w) {
      var e = estimate(w, cl);
      return { name: w.name, pos: w.pos, nat: flag(w.iso, w.nat), age: w.age, ovr: e.ovr, pac: e.pac, sho: e.sho, pas: e.pas, dri: e.dri, def: e.def, phy: e.phy, est: 1, wd: w.id };
    }).sort(function (a, b) { return b.ovr - a.ovr; });
    ov.adds[key] = kept.concat(made);
    if (!ov.adds[key].length) delete ov.adds[key];
    st.added += made.length;
    if (ov.moves.length > 300) ov.moves = ov.moves.slice(-300);
  }

  // ───────────────────────────── the run ─────────────────────────────
  var LISTENERS = [];
  function onProgress(fn) { LISTENERS.push(fn); return function () { var i = LISTENERS.indexOf(fn); if (i >= 0) LISTENERS.splice(i, 1); }; }
  function emit(e) { LISTENERS.slice().forEach(function (fn) { try { fn(e); } catch (x) {} }); }
  function defaultLeagues() { return window.NOMDB.leagues.filter(function (l) { return !SKIP[l.id]; }).map(function (l) { return l.id; }); }
  function offlineErr() { var e = new Error('You are offline. The built-in database is being used.'); e.offline = true; return e; }
  function friendly(e) {
    var m = String((e && e.message) || e || '');
    if (/abort/i.test(m)) return 'Wikidata did not answer in time (the request timed out). Try again in a few minutes. The built-in database is being used.';
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'Could not reach Wikidata (offline, or the connection is blocked: ' + m.slice(0, 80) + '). Press “Test connection” in Live updates to see which service is blocked. The built-in database is being used.';
    if (/^HTTP (429|5\d\d)/.test(m)) return 'Wikidata is busy or down right now (' + m + '). Nothing was changed; try again later.';
    if (/^HTTP 4\d\d/.test(m)) return 'Wikidata refused the request (' + m + '). Nothing was changed.';
    return m;
  }

  async function run(opts) {
    opts = opts || {};
    if (RUN) throw new Error('An update is already running.');
    if (!window.NOMDB) throw new Error('The database is not loaded.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw offlineErr();
    var c = cfg();
    var o = { facts: opts.facts !== undefined ? opts.facts : c.facts, squads: opts.squads !== undefined ? opts.squads : c.squads, blurbs: opts.blurbs !== undefined ? opts.blurbs : c.blurbs };
    var ids = (opts.leagues && opts.leagues.length ? opts.leagues : defaultLeagues()).filter(function (id) { return !SKIP[id]; });
    var leagues = ids.map(function (id) { return window.NOMDB.leagues.find(function (l) { return l.id === id; }); }).filter(Boolean);
    var report = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
    var st = { leagues: 0, clubs: 0, matched: 0, unmatched: [], added: 0, moved: 0, facts: 0, blurbs: 0, errors: 0, failed: [], skipped: 0, cancelled: false, quota: false };
    var totalClubs = leagues.reduce(function (t, l) { return t + l.clubs.filter(function (cl) { return !/ B$/.test(cl.name); }).length; }, 0) || 1, doneClubs = 0;
    RUN = { cancelled: false };
    saveCfg({ lastTry: Date.now(), lastErr: '' });
    var ov = loadOverlay(), firstErr = null, stop = false, idx = buildIndex();
    function say(msg, extra) {
      var e = { msg: msg, pct: Math.min(99, Math.round(doneClubs / totalClubs * 100)) };
      if (extra) for (var k in extra) e[k] = extra[k];
      try { report(e); } catch (x) {}
      emit(e);
    }
    function note(err) { if (err && err.message === 'cancelled') return; st.errors++; if (!firstErr) firstErr = err; }
    function save() { ov.when = Date.now(); if (persist(ov)) return true; st.quota = true; stop = true; say('⚠️ Browser storage is full, so this update could not be saved.'); return false; }

    try {
      for (var li = 0; li < leagues.length && !stop; li++) {
        var lg = leagues[li];
        if (RUN.cancelled) break;
        var clubs = lg.clubs.filter(function (cl) { return !/ B$/.test(cl.name); });
        var errBefore = st.errors, leagueFail = 0, key, cl;
        say('📡 ' + lg.name + ': finding the clubs…');
        // 1. which Wikidata item is each club? (found once, then remembered)
        await Promise.all(clubs.map(function (club) {
          var k = lg.id + '|' + club.name;
          if (ov.qids[k] || (ov.miss[k] && Date.now() - ov.miss[k] < MISS_MS)) return null;
          return resolveClub(lg, club).then(function (q) { if (q) ov.qids[k] = q; else ov.miss[k] = Date.now(); }, function (e) { note(e); });
        }));
        if (RUN.cancelled) break;
        var found = clubs.filter(function (club) { return ov.qids[lg.id + '|' + club.name]; });
        clubs.forEach(function (club) { if (!ov.qids[lg.id + '|' + club.name]) st.unmatched.push(club.name); });
        st.clubs += clubs.length;
        say('📡 ' + lg.name + ': ' + found.length + ' of ' + clubs.length + ' clubs found');
        if (found.length && !save()) break;

        // 2. stadium, coordinates, manager, founding year, Wikipedia page
        if (o.facts && found.length) {
          for (var i = 0; i < found.length; i += 20) {
            if (RUN.cancelled) break;
            var chunk = found.slice(i, i + 20);
            try {
              var rows = (await sparql(factsQuery(chunk.map(function (club) { return ov.qids[lg.id + '|' + club.name]; })))).results.bindings;
              var facts = parseFacts(rows);
              chunk.forEach(function (club) {
                var k = lg.id + '|' + club.name, f = facts[ov.qids[k]];
                if (!f) return;
                var prev = ov.clubs[k] || {}, next = { at: Date.now(), wd: ov.qids[k] };
                ['stadium', 'cap', 'lat', 'lng', 'founded', 'manager', 'wiki'].forEach(function (p) { if (f[p] !== undefined) next[p] = f[p]; else if (prev[p] !== undefined) next[p] = prev[p]; });
                if (prev.blurb) next.blurb = prev.blurb;
                ov.clubs[k] = next; st.facts++;
              });
            } catch (e) { if (e.message !== 'cancelled') { note(e); leagueFail += chunk.length; st.failed.push(lg.name + ' (club facts)'); } }
          }
          if (!save()) break;
        }

        // 3. squads
        if (o.squads) {
          for (var ci = 0; ci < found.length && !stop; ci++) {
            if (RUN.cancelled) break;
            cl = found[ci]; key = lg.id + '|' + cl.name;
            if (!opts.force && ov.sq[key] && Date.now() - ov.sq[key] < RESUME_MS) { st.skipped++; doneClubs++; continue; }
            say('👕 ' + lg.name + ': ' + cl.name + ' squad (' + (ci + 1) + '/' + found.length + ')');
            var list;
            try { list = parseSquad((await sparql(squadQuery(ov.qids[key]))).results.bindings, reviewMs(lg)); }
            catch (e) { if (e.message !== 'cancelled') { note(e); leagueFail++; st.failed.push(cl.name); } doneClubs++; continue; }
            doneClubs++;
            if (list.length) processSquad(lg, cl, key, list, ov, idx, st);
            ov.sq[key] = Date.now();
            if (!save()) break;
          }
        }

        // 4. a short history from Wikipedia
        if (o.blurbs && !stop) {
          for (var bi = 0; bi < found.length; bi++) {
            if (RUN.cancelled) break;
            var kb = lg.id + '|' + found[bi].name, f2 = ov.clubs[kb];
            if (!f2 || !f2.wiki || f2.blurb) continue;
            say('📖 ' + lg.name + ': ' + found[bi].name + ' history');
            try { var bl = await fetchBlurb(f2.wiki); if (bl) { f2.blurb = bl; st.blurbs++; } } catch (e) { note(e); }
          }
        }

        // a league only counts as updated when something real came back (a dead connection must not mark it fresh)
        if (found.length && leagueFail < found.length || (!found.length && st.errors === errBefore)) {
          st.leagues++;
          ov.leagues[lg.id] = { at: Date.now(), clubs: clubs.length, found: found.length };
        }
        if (!save()) break;
      }
    } finally {
      st.cancelled = !!(RUN && RUN.cancelled);
      RUN = null;
      if (st.leagues || st.clubs) {
        ov.runs.unshift({ at: Date.now(), leagues: ids, leaguesDone: st.leagues, clubs: st.clubs, matched: st.matched, unmatched: st.unmatched.length, added: st.added, moved: st.moved, facts: st.facts, blurbs: st.blurbs, errors: st.errors, skipped: st.skipped });
        ov.runs.length = Math.min(ov.runs.length, 8);
        persist(ov);
      }
      if (firstErr && !st.leagues && !st.facts && !st.added) saveCfg({ lastErr: friendly(firstErr) });
      if (window.NOMDB && window.NOMDB.applyOverlay) { try { window.NOMDB.applyOverlay(ov); } catch (e) {} }
      emit({ done: true, msg: st.cancelled ? 'Stopped.' : 'Done.', pct: 100, stats: st });
    }
    if (firstErr && !st.leagues && !st.facts && !st.added && !st.cancelled) { var err = new Error(friendly(firstErr)); err.stats = st; throw err; }
    return st;
  }
  function cancel() { if (RUN) RUN.cancelled = true; }
  function reset() { lsDel(KEY); saveCfg({ lastTry: 0, lastErr: '' }); }

  // ───────────────────────────── import / export ─────────────────────────────
  function str(x, n) { return typeof x === 'string' ? x.replace(/[<>]/g, '').slice(0, n) : ''; }
  function num(x, a, b) { x = Number(x); return isFinite(x) && x >= a && x <= b ? x : undefined; }
  function sanitizeOverlay(o) {
    if (!o || typeof o !== 'object' || o.v !== 1) return null;
    var out = blank(), k, KEYRE = /^[a-z0-9]{1,24}\|.{1,80}$/i;
    out.when = num(o.when, 0, 9e12) || 0;
    for (k in (o.leagues || {})) if (KEYRE.test(k + '|x') && o.leagues[k]) out.leagues[str(k, 24)] = { at: num(o.leagues[k].at, 0, 9e12) || 0, clubs: num(o.leagues[k].clubs, 0, 999) || 0, found: num(o.leagues[k].found, 0, 999) || 0 };
    for (k in (o.qids || {})) if (KEYRE.test(k) && /^Q\d{1,12}$/.test(o.qids[k])) out.qids[k] = o.qids[k];
    for (k in (o.clubs || {})) {
      var f = o.clubs[k]; if (!KEYRE.test(k) || !f) continue;
      var c = { at: num(f.at, 0, 9e12) || 0 };
      if (/^Q\d{1,12}$/.test(f.wd)) c.wd = f.wd;
      if (f.stadium) c.stadium = str(f.stadium, 80);
      if (num(f.cap, 500, 250000)) c.cap = Math.round(f.cap);
      if (num(f.lat, -90, 90) !== undefined && num(f.lng, -180, 180) !== undefined) { c.lat = Number(f.lat); c.lng = Number(f.lng); }
      if (num(f.founded, 1800, 2100)) c.founded = Math.round(f.founded);
      if (f.manager) c.manager = str(f.manager, 60);
      if (f.wiki) c.wiki = str(f.wiki, 120);
      if (f.blurb) c.blurb = str(f.blurb, 600);
      out.clubs[k] = c;
    }
    var POS = { GK: 1, CB: 1, LB: 1, RB: 1, CDM: 1, CM: 1, CAM: 1, LW: 1, RW: 1, ST: 1, CF: 1, LM: 1, RM: 1 };
    for (k in (o.adds || {})) {
      if (!KEYRE.test(k) || !Array.isArray(o.adds[k])) continue;
      out.adds[k] = o.adds[k].slice(0, 40).map(function (p) {
        if (!p || !str(p.name, 60) || !POS[p.pos]) return null;
        var q = { name: str(p.name, 60), pos: p.pos, nat: str(p.nat, 24) || '🏳️', age: num(p.age, 14, 50) || 25, est: 1 };
        ['ovr', 'pac', 'sho', 'pas', 'dri', 'def', 'phy'].forEach(function (s) { q[s] = Math.round(num(p[s], 1, 99) || 50); });
        if (/^Q\d{1,12}$/.test(p.wd)) q.wd = p.wd;
        return q;
      }).filter(Boolean);
    }
    (Array.isArray(o.moves) ? o.moves : []).slice(-300).forEach(function (m) {
      if (m && KEYRE.test(m.from) && KEYRE.test(m.to) && str(m.name, 60)) out.moves.push({ from: m.from, to: m.to, name: str(m.name, 60), at: num(m.at, 0, 9e12) || 0 });
    });
    return out;
  }
  function exportJSON() { return JSON.stringify(loadOverlay()); }
  function importJSON(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { throw new Error('That file is not valid JSON.'); }
    var clean = sanitizeOverlay(o);
    if (!clean) throw new Error('That is not a NAME-O-MATIC live-data file.');
    if (!persist(clean)) throw new Error('Browser storage is full, the file could not be saved.');
    return { clubs: Object.keys(clean.clubs).length, adds: Object.keys(clean.adds).reduce(function (t, k) { return t + clean.adds[k].length; }, 0), moves: clean.moves.length };
  }

  // ───────────────────────────── status / auto ─────────────────────────────
  function status() {
    var ov = loadOverlay(), added = 0, k;
    for (k in ov.adds) added += (ov.adds[k] || []).length;
    return { when: ov.when || 0, leagues: ov.leagues, clubsLive: Object.keys(ov.clubs).length, added: added, moves: ov.moves.length, runs: ov.runs, running: !!RUN, cfg: cfg(), online: !(typeof navigator !== 'undefined' && navigator.onLine === false) };
  }
  function toast(msg, ms) {
    var d = document.createElement('div');
    d.setAttribute('data-nom-toast', 'dbupdate');
    d.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;background:rgba(14,14,30,.95);border:1.5px solid rgba(59,130,246,.6);border-radius:12px;padding:9px 16px;font:700 .74rem Nunito,system-ui,sans-serif;color:#eeeeff;max-width:92vw;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.45)';
    d.textContent = msg; document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, ms || 6000);
  }
  function ensureDB() {
    return new Promise(function (resolve) {
      if (window.NOMDB) return resolve(true);
      var s = document.createElement('script');
      s.src = SCRIPT_SRC ? SCRIPT_SRC.replace(/dbupdate\.js(\?.*)?$/, 'database.js') : 'database.js';
      s.onload = function () { resolve(!!window.NOMDB); }; s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }
  function dueLeagues(max) {
    var ov = loadOverlay(), now = Date.now();
    return window.NOMDB.leagues.filter(function (l) { return !SKIP[l.id]; }).map(function (l) {
      var at = (ov.leagues[l.id] || {}).at || 0, limit = (FRESH[l.id] || 21) * DAY;
      return { id: l.id, age: now - at, due: now - at > limit };
    }).filter(function (x) { return x.due; }).sort(function (a, b) { return b.age - a.age; }).slice(0, max).map(function (x) { return x.id; });
  }
  var AUTO_OK_GAP = 20 * 60 * 1000, AUTO_FAIL_GAP = 60 * 60 * 1000;      // between quiet tries: after a good run, after a failed one
  function autoNote(txt) { saveCfg({ autoAt: Date.now(), autoNote: txt }); emit({ auto: true, msg: txt }); }
  async function autoRun(opts) {
    opts = opts || {};
    try {
      var c = cfg();
      if (!c.auto) return { ran: false, why: 'off' };
      if (RUN) return { ran: false, why: 'running' };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { autoNote('you are offline, so nothing was checked.'); return { ran: false, why: 'offline' }; }
      if (!opts.force && typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData) { autoNote('Data Saver is on in this browser, so nothing was checked.'); return { ran: false, why: 'saveData' }; }
      if (document.visibilityState && document.visibilityState !== 'visible') {      // a tab in the background waits until somebody looks at it
        var again = function () { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', again); autoRun(opts); } };
        document.addEventListener('visibilitychange', again);
        return { ran: false, why: 'hidden' };
      }
      var gap = c.lastErr ? AUTO_FAIL_GAP : AUTO_OK_GAP;
      if (!opts.force && Date.now() - (c.lastTry || 0) < gap) return { ran: false, why: 'recent' };
      if (!(await ensureDB())) return { ran: false, why: 'nodb' };
      var list = dueLeagues(opts.max || (AUTO_MAX > 0 ? AUTO_MAX : 2));
      if (!list.length) { autoNote('everything is up to date (each league is refreshed about weekly).'); return { ran: false, why: 'fresh' }; }
      autoNote('updating ' + list.length + (list.length === 1 ? ' league' : ' leagues') + ' from Wikidata in the background…');
      if (TOAST) toast('🔄 Updating the football database in the background (Wikidata). Switch this off in Database → Live updates.', 5000);
      var st = await run({ leagues: list });
      autoNote(st.cancelled ? 'stopped.' : ('updated ' + st.leagues + (st.leagues === 1 ? ' league' : ' leagues') + ': ' + st.facts + ' clubs refreshed, +' + st.added + ' players, ' + st.moved + ' transfers.'));
      if (TOAST && (st.added || st.moved || st.facts)) toast('📚 Football database updated: ' + st.added + ' players added, ' + st.moved + ' transfers, ' + st.facts + ' clubs refreshed. Reload a page to see it.', 8000);
      return { ran: true, why: 'ran', stats: st };
    } catch (e) {
      autoNote('the automatic update failed. ' + ((e && e.message) || e));
      return { ran: false, why: 'error', error: e };
    }
  }

  // checks each service the updater needs, one at a time, and says in plain words what is wrong
  async function diagnose() {
    var tests = [
      { name: 'Wikidata search', host: 'www.wikidata.org', url: API + '?action=wbsearchentities&format=json&origin=*&language=en&type=item&limit=1&search=Arsenal', good: function (j) { return j && j.search && j.search.length; } },
      { name: 'Wikidata query service', host: 'query.wikidata.org', url: SPARQL + '?format=json&query=' + encodeURIComponent('SELECT ?x WHERE { wd:Q9617 wdt:P31 ?x } LIMIT 1'), good: function (j) { return j && j.results && j.results.bindings; } },
      { name: 'Wikipedia club histories', host: 'en.wikipedia.org', url: WIKI + 'Arsenal_F.C.', good: function (j) { return j && j.extract; } }
    ];
    var out = [];
    for (var i = 0; i < tests.length; i++) {
      var t = tests[i], r = { name: t.name, host: t.host, ok: false, ms: 0, msg: '' }, t0 = Date.now(), ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
      try {
        var resp = await fetch(t.url, ctl ? { signal: ctl.signal } : {});
        r.ms = Date.now() - t0;
        if (!resp.ok) r.msg = 'answered HTTP ' + resp.status + (resp.status === 429 ? ' (too many requests: wait a few minutes)' : (resp.status >= 500 ? ' (the service is busy or down)' : ''));
        else { var j = await resp.json(); if (t.good(j)) { r.ok = true; r.msg = 'reachable (' + r.ms + ' ms)'; } else r.msg = 'answered, but with something unexpected'; }
      } catch (e) {
        r.ms = Date.now() - t0;
        r.msg = /abort/i.test(String(e && e.message)) ? 'no answer within 20 seconds' : 'blocked or offline (' + String((e && e.message) || e).slice(0, 60) + ')';
      }
      clearTimeout(timer);
      out.push(r);
    }
    return out;
  }

  // ───────────────────────────── the panel in database.html ─────────────────────────────
  var CSS = '.up-card{background:rgba(255,255,255,.04);border:1.5px solid rgba(59,130,246,.3);border-radius:14px;padding:16px;margin-bottom:14px}' +
    '.up-h{font-family:Bangers,cursive;letter-spacing:2px;font-size:1.05rem;color:#3b82f6;margin-bottom:6px}' +
    '.up-p{font-size:.76rem;font-weight:700;color:#b9b9dd;line-height:1.6;margin-bottom:10px}' +
    '.up-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px;margin-bottom:10px}' +
    '.up-lg{display:flex;align-items:center;gap:7px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:9px;padding:6px 9px;font-size:.7rem;font-weight:800;cursor:pointer}' +
    '.up-lg small{display:block;font-size:.58rem;color:#8a8ab0;font-weight:700}' +
    '.up-opts{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:.72rem;font-weight:800;margin-bottom:12px}' +
    '.up-opts label,.up-auto{cursor:pointer;display:flex;align-items:center;gap:6px}' +
    '.up-btns{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}' +
    '.up-btn{font-family:"Fredoka One",cursive;font-size:.8rem;padding:9px 16px;border-radius:10px;border:1.5px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;cursor:pointer}' +
    '.up-btn.go{background:linear-gradient(135deg,#06ffa5,#3b82f6);color:#05101c;border:none}' +
    '.up-btn:disabled{opacity:.45;cursor:default}' +
    '.up-bar{height:9px;background:rgba(255,255,255,.1);border-radius:6px;overflow:hidden;margin-bottom:8px;display:none}' +
    '.up-fill{height:100%;width:0;background:linear-gradient(90deg,#06ffa5,#3b82f6);transition:width .3s}' +
    '.up-log{font-size:.68rem;font-weight:700;color:#b9b9dd;line-height:1.6;min-height:1.2em}' +
    '.up-msg{font-size:.74rem;font-weight:800;border-radius:9px;padding:8px 11px;margin:8px 0;display:none}' +
    '.up-msg.err{display:block;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.45);color:#fecaca}' +
    '.up-msg.ok{display:block;background:rgba(6,255,165,.1);border:1px solid rgba(6,255,165,.4);color:#bbf7d0}' +
    '.up-note{font-size:.62rem;font-weight:700;color:#8a8ab0;line-height:1.6;margin-top:10px}' +
    '.up-run{font-size:.66rem;font-weight:700;color:#9a9ac0;border-top:1px solid rgba(255,255,255,.08);padding-top:6px;margin-top:6px}' +
    '.up-det{font-size:.7rem;font-weight:700;color:#b9b9dd;margin-top:8px}.up-det summary{cursor:pointer;font-weight:800;color:#ffd23f}' +
    '.up-det ul{margin:6px 0 0 18px;line-height:1.7}.up-det small{color:#8a8ab0}' +
    '.up-diag{font-size:.72rem;font-weight:700;line-height:1.8;margin-top:8px}.up-diag:empty{display:none}.up-diag .bad{color:#fca5a5}.up-diag .good{color:#86efac}';
  function fmtTime(ts) { return new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function autoLine(c) {
    if (!c.auto) return 'Auto-update is switched off. Use “Update now” whenever you like.';
    if (!c.autoAt) return 'Auto-update is on: a few seconds after you open the site it looks for leagues that are due, then at most every 20 minutes.';
    return 'Auto-update is on. Last check ' + fmtTime(c.autoAt) + ': ' + (c.autoNote || 'done') + '';
  }
  function fmt(ts) { return ts ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'never'; }
  function cname(k) { return String(k).split('|').slice(1).join('|'); }

  function renderPanel(el, hooks) {
    hooks = hooks || {};
    if (!document.getElementById('upCss')) { var s = document.createElement('style'); s.id = 'upCss'; s.textContent = CSS; document.head.appendChild(s); }
    var DBx = window.NOMDB, sel = {}, unsub = null, manual = false;
    function changes(ov) {
      var mv = (ov.moves || []).slice(-40).reverse().map(function (m) { return '<li>' + esc(m.name) + ': ' + esc(cname(m.from)) + ' → <b>' + esc(cname(m.to)) + '</b></li>'; }).join('');
      var ad = [], k, n = 0;
      for (k in ov.adds) (ov.adds[k] || []).forEach(function (p) { n++; if (ad.length < 60) ad.push('<li>' + esc(p.name) + ' <small>' + esc(p.pos) + ' · ' + esc(cname(k)) + '</small></li>'); });
      var out = '';
      if (mv) out += '<details class="up-det" id="upMoves"><summary>↔ Transfers found (' + Math.min((ov.moves || []).length, 40) + (ov.moves.length > 40 ? ' of ' + ov.moves.length : '') + ')</summary><ul>' + mv + '</ul></details>';
      if (ad.length) out += '<details class="up-det" id="upAdds"><summary>➕ Players added (' + n + ')</summary><ul>' + ad.join('') + (n > ad.length ? '<li><small>…and ' + (n - ad.length) + ' more</small></li>' : '') + '</ul></details>';
      return out;
    }
    function html() {
      var st = status(), c = st.cfg, ov = loadOverlay();
      var lastRun = st.runs && st.runs[0], meta = DBx.meta || {};
      var rows = DBx.leagues.filter(function (l) { return !SKIP[l.id]; }).map(function (l) {
        var lv = st.leagues[l.id];
        return '<label class="up-lg"><input type="checkbox" data-lg="' + esc(l.id) + '" ' + (sel[l.id] !== false ? 'checked' : '') + '><span>' + esc(l.flag || '') + ' ' + esc(l.name) +
          '<small>' + (lv ? 'updated ' + fmt(lv.at) + ' · ' + lv.found + '/' + lv.clubs + ' clubs' : 'built-in data only') + '</small></span></label>';
      }).join('');
      return '<div class="up-card"><div class="up-h">🔄 LIVE UPDATES</div>' +
        '<div class="up-p">Built-in data was reviewed <b>' + esc(meta.lastFullReview || '') + '</b>. ' +
        (st.when ? 'Last live update: <b>' + fmt(st.when) + '</b> — ' + st.clubsLive + ' clubs with live facts, ' + st.added + ' players added, ' + st.moves + ' transfers applied.' : 'No live update has been run in this browser yet.') +
        ' Updates are kept in this browser and used by every page of the site, offline too. A league takes a minute or two (it asks Wikidata politely, one club at a time).</div>' +
        '<div class="up-grid" id="upLeagues">' + rows + '</div>' +
        '<div class="up-opts"><label><input type="checkbox" id="upFacts" ' + (c.facts ? 'checked' : '') + '> Stadiums, coordinates, managers</label>' +
        '<label><input type="checkbox" id="upSquads" ' + (c.squads ? 'checked' : '') + '> Squads (new players, transfers)</label>' +
        '<label><input type="checkbox" id="upBlurbs" ' + (c.blurbs ? 'checked' : '') + '> Club history (Wikipedia)</label></div>' +
        '<div class="up-btns"><button class="up-btn go" id="upGo"' + (st.running ? ' disabled' : '') + '>⬇ Update now</button><button class="up-btn" id="upStop"' + (st.running ? '' : ' disabled') + '>⏹ Stop</button>' +
        '<button class="up-btn" id="upAll">Select all</button><button class="up-btn" id="upNone">None</button><button class="up-btn" id="upReset">↩ Reset to built-in data</button></div>' +
        '<div class="up-bar" id="upBar"' + (st.running ? ' style="display:block"' : '') + '><div class="up-fill" id="upFill"></div></div>' +
        '<div class="up-log" id="upLog">' + (st.running ? 'An update is running…' : '') + '</div><div class="up-msg" id="upMsg"></div>' +
        '<label class="up-auto"><input type="checkbox" id="upAuto" ' + (c.auto ? 'checked' : '') + '> <span style="font-size:.74rem;font-weight:800">Keep it up to date automatically (a few leagues at a time, in the background, each league about weekly)</span></label>' +
        '<div class="up-run" id="upAutoNote">' + esc(autoLine(c)) + '</div>' +
        (lastRun ? '<div class="up-run">Last run ' + fmt(lastRun.at) + ': ' + lastRun.leaguesDone + ' leagues, ' + lastRun.clubs + ' clubs (' + lastRun.unmatched + ' not found on Wikidata), +' + lastRun.added + ' players, ' + lastRun.moved + ' transfers, ' + lastRun.blurbs + ' histories' + (lastRun.errors ? ', ' + lastRun.errors + ' request errors' : '') + '.</div>' : '') +
        (c.lastErr ? '<div class="up-run" style="color:#fca5a5">The last automatic attempt failed: ' + esc(c.lastErr) + '</div>' : '') +
        changes(ov) +
        (!st.online ? '<div class="up-msg err" style="display:block">You are offline. The built-in data is in use; updating needs a connection.</div>' : '') +
        '<div class="up-btns" style="margin-top:12px"><button class="up-btn" id="upTest">🩺 Test connection</button><button class="up-btn" id="upExport">⇩ Save live data to a file</button><button class="up-btn" id="upImport">⇧ Load a saved file</button><input type="file" id="upFile" accept=".json,application/json" style="display:none"></div>' +
        '<div class="up-diag" id="upDiag"></div>' +
        '<div class="up-note">Where it comes from: Wikidata (CC0) and Wikipedia text (CC BY-SA), fetched directly by your browser; nothing goes to any other server. Wikidata is edited by volunteers, so squads can lag behind real transfers, and nobody is ever removed. It has no ratings: players it adds get <b>estimated</b> ratings (marked <i>est.</i>) from their club\'s level and position, while players already in the database keep theirs. A club that cannot be matched to a Wikidata page is simply left as it is. The saved file lets you carry an update to another device (this browser\'s storage is per device).</div></div>';
    }
    function draw() { el.innerHTML = html(); wire(); }
    function msg(kind, text) { var m = el.querySelector('#upMsg'); if (!m) return; m.className = 'up-msg ' + kind; m.textContent = text; }
    function summary(s) {
      return (s.cancelled ? 'Stopped. ' : 'Finished. ') + s.clubs + ' clubs looked at, ' + (s.clubs - s.unmatched.length) + ' found on Wikidata; ' + s.facts + ' clubs refreshed, ' + s.added + ' players added, ' + s.moved + ' transfers, ' + s.blurbs + ' histories.' +
        (s.skipped ? ' ' + s.skipped + ' squads were already fresh.' : '') + (s.failed.length ? ' Could not fetch: ' + s.failed.slice(0, 6).join(', ') + (s.failed.length > 6 ? '…' : '') + '.' : '') + (s.quota ? ' Browser storage is full.' : '');
    }
    function chosen() { return [].slice.call(el.querySelectorAll('#upLeagues input:checked')).map(function (i) { return i.getAttribute('data-lg'); }); }
    function wire() {
      [].forEach.call(el.querySelectorAll('#upLeagues input'), function (i) { i.addEventListener('change', function () { sel[i.getAttribute('data-lg')] = i.checked; }); });
      ['upFacts:facts', 'upSquads:squads', 'upBlurbs:blurbs', 'upAuto:auto'].forEach(function (p) {
        var a = p.split(':'), i = el.querySelector('#' + a[0]);
        i.addEventListener('change', function () { var patch = {}; patch[a[1]] = i.checked; saveCfg(patch); });
      });
      el.querySelector('#upAll').onclick = function () { [].forEach.call(el.querySelectorAll('#upLeagues input'), function (i) { i.checked = true; sel[i.getAttribute('data-lg')] = true; }); };
      el.querySelector('#upNone').onclick = function () { [].forEach.call(el.querySelectorAll('#upLeagues input'), function (i) { i.checked = false; sel[i.getAttribute('data-lg')] = false; }); };
      el.querySelector('#upReset').onclick = function () {
        if (!window.confirm('Remove everything the live updates added and go back to the built-in data? (Reload the page afterwards.)')) return;
        reset(); draw(); msg('ok', 'Live data removed. Reload this page (and any open pages) to use the built-in data again.');
      };
      el.querySelector('#upStop').onclick = function () { cancel(); };
      el.querySelector('#upTest').onclick = async function () {
        var b = el.querySelector('#upTest'), d = el.querySelector('#upDiag');
        b.disabled = true; d.innerHTML = 'Testing the three services…';
        try {
          var rs = await diagnose(), bad = rs.filter(function (r) { return !r.ok; });
          d.innerHTML = rs.map(function (r) { return '<div class="' + (r.ok ? 'good' : 'bad') + '">' + (r.ok ? '✅ ' : '❌ ') + esc(r.name) + ' (' + esc(r.host) + '): ' + esc(r.msg) + '</div>'; }).join('') +
            '<div class="up-note">' + (bad.length ? 'Something between this browser and ' + esc(bad.map(function (r) { return r.host; }).join(', ')) + ' is stopping the update: no internet, an ad blocker or privacy setting, or a school or work network that blocks it. The built-in data keeps working. Try another network, or turn the blocker off for this site.' : 'All three services answer, so “Update now” should work.') + '</div>';
        } catch (e) { d.textContent = 'The test could not run: ' + ((e && e.message) || e); }
        b.disabled = false;
      };
      el.querySelector('#upExport').onclick = function () {
        try {
          var a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([exportJSON()], { type: 'application/json' }));
          a.download = 'nom-live-data.json'; document.body.appendChild(a); a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
        } catch (e) { msg('err', 'Could not save the file.'); }
      };
      el.querySelector('#upImport').onclick = function () { el.querySelector('#upFile').click(); };
      el.querySelector('#upFile').onchange = function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        if (f.size > 6e6) { msg('err', 'That file is too big to be a live-data file.'); return; }
        var rd = new FileReader();
        rd.onload = function () {
          try { var r = importJSON(String(rd.result)); window.NOMDB.applyOverlay(loadOverlay()); draw(); msg('ok', 'Loaded: ' + r.clubs + ' clubs, ' + r.adds + ' added players, ' + r.moves + ' transfers. Reload the page to see everything.'); if (hooks.onDone) hooks.onDone({}); }
          catch (e) { msg('err', e.message); }
        };
        rd.readAsText(f);
      };
      el.querySelector('#upGo').onclick = async function () {
        var leagues = chosen();
        if (!leagues.length) { msg('err', 'Pick at least one league.'); return; }
        var go = el.querySelector('#upGo'), stop = el.querySelector('#upStop'), bar = el.querySelector('#upBar');
        go.disabled = true; stop.disabled = false; bar.style.display = 'block'; el.querySelector('#upFill').style.width = '2%'; el.querySelector('#upMsg').style.display = 'none';
        manual = true;
        try {
          var s = await run({ leagues: leagues });
          manual = false; draw();
          msg(s.cancelled ? 'ok' : (s.errors && !s.added && !s.facts ? 'err' : 'ok'), summary(s));
          if (hooks.onDone) hooks.onDone(s);
        } catch (e) {
          manual = false; draw(); msg('err', e.message || 'The update failed.');
        }
      };
    }
    if (unsub) unsub();
    unsub = onProgress(function (e) {                                    // progress of this page's run or of a background run
      var log = el.querySelector('#upLog'), fill = el.querySelector('#upFill'), bar = el.querySelector('#upBar');
      if (e.auto) { var an = el.querySelector('#upAutoNote'); if (an) an.textContent = autoLine({ auto: cfg().auto, autoAt: Date.now(), autoNote: e.msg }); return; }
      if (e.done) { if (!manual) { draw(); if (e.stats) { msg('ok', summary(e.stats)); if (hooks.onDone) hooks.onDone(e.stats); } } return; }
      if (log) log.textContent = e.msg;
      if (bar) bar.style.display = 'block';
      if (fill) fill.style.width = Math.max(2, e.pct) + '%';
    });
    draw();
    return { redraw: draw };
  }

  window.NOMUP = { diagnose: diagnose, run: run, cancel: cancel, reset: reset, status: status, autoRun: autoRun, renderPanel: renderPanel, loadOverlay: loadOverlay,
    onProgress: onProgress, exportJSON: exportJSON, importJSON: importJSON,
    _t: { mapPos: mapPos, flag: flag, parseFacts: parseFacts, parseSquad: parseSquad, scoreCandidate: scoreCandidate, estimate: estimate, sameMan: sameMan, squadQuery: squadQuery,
      factsQuery: factsQuery, searchTerms: searchTerms, pickBlurb: pickBlurb, sanitizeOverlay: sanitizeOverlay, processSquad: processSquad, buildIndex: buildIndex, findElsewhere: findElsewhere, resolveClub: resolveClub } };

  if (AUTO_TAG) {
    var go = function () { setTimeout(function () { autoRun(); }, FAST ? 300 : (DELAY > 0 ? DELAY : 6000)); };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
  }
})();
