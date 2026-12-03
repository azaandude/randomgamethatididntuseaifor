/* NAME-O-MATIC 11v11 tactics engine. No DOM: runs in the browser and in Node.
 * Pitch 105 x 68 m. Team 0 attacks +x, team 1 attacks -x. Fixed step of 0.1 s of match time. */
(function (root) {
'use strict';
var PL = 105, PWD = 68, DT = 0.1, GOALW = 7.32, HGW = GOALW / 2;
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function hyp(a, b) { return Math.sqrt(a * a + b * b); }
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------------------------------------------------------------- formations: [pos, depth 0..1, width -1(left)..+1(right)] */
var DEF4 = [['LB', .24, -.8], ['CB', .2, -.27], ['CB', .2, .27], ['RB', .24, .8]];
var FORMS = {
  '4-4-2': [['GK', .03, 0]].concat(DEF4, [['LM', .5, -.82], ['CM', .44, -.25], ['CM', .44, .25], ['RM', .5, .82], ['ST', .8, -.2], ['ST', .8, .2]]),
  '4-4-1-1': [['GK', .03, 0]].concat(DEF4, [['LM', .5, -.82], ['CM', .44, -.25], ['CM', .44, .25], ['RM', .5, .82], ['CAM', .65, 0], ['ST', .83, 0]]),
  '4-2-3-1': [['GK', .03, 0]].concat(DEF4, [['CDM', .36, -.22], ['CDM', .36, .22], ['LW', .62, -.78], ['CAM', .63, 0], ['RW', .62, .78], ['ST', .83, 0]]),
  '4-3-3': [['GK', .03, 0]].concat(DEF4, [['CDM', .36, 0], ['CM', .46, -.3], ['CM', .46, .3], ['LW', .76, -.8], ['ST', .84, 0], ['RW', .76, .8]]),
  '4-1-4-1': [['GK', .03, 0]].concat(DEF4, [['CDM', .34, 0], ['LM', .52, -.82], ['CM', .5, -.25], ['CM', .5, .25], ['RM', .52, .82], ['ST', .83, 0]]),
  '4-3-2-1': [['GK', .03, 0]].concat(DEF4, [['CDM', .38, 0], ['CM', .46, -.32], ['CM', .46, .32], ['CAM', .65, -.3], ['CAM', .65, .3], ['ST', .84, 0]]),
  '4-1-2-1-2': [['GK', .03, 0]].concat(DEF4, [['CDM', .34, 0], ['CM', .46, -.36], ['CM', .46, .36], ['CAM', .63, 0], ['ST', .82, -.2], ['ST', .82, .2]]),
  '4-2-2-2': [['GK', .03, 0]].concat(DEF4, [['CDM', .36, -.22], ['CDM', .36, .22], ['CAM', .62, -.5], ['CAM', .62, .5], ['ST', .82, -.2], ['ST', .82, .2]]),
  '3-5-2': [['GK', .03, 0], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['LM', .5, -.9], ['CM', .44, -.28], ['CDM', .34, 0], ['CM', .44, .28], ['RM', .5, .9], ['ST', .8, -.2], ['ST', .8, .2]],
  '3-4-3': [['GK', .03, 0], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['LM', .46, -.86], ['CM', .42, -.22], ['CM', .42, .22], ['RM', .46, .86], ['LW', .76, -.6], ['ST', .84, 0], ['RW', .76, .6]],
  '3-4-1-2': [['GK', .03, 0], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['LM', .48, -.86], ['CM', .42, -.22], ['CM', .42, .22], ['RM', .48, .86], ['CAM', .65, 0], ['ST', .82, -.2], ['ST', .82, .2]],
  '3-4-2-1': [['GK', .03, 0], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['LM', .48, -.86], ['CM', .42, -.22], ['CM', .42, .22], ['RM', .48, .86], ['CAM', .65, -.3], ['CAM', .65, .3], ['ST', .84, 0]],
  '5-3-2': [['GK', .03, 0], ['LB', .3, -.88], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['RB', .3, .88], ['CM', .44, -.3], ['CDM', .4, 0], ['CM', .44, .3], ['ST', .8, -.2], ['ST', .8, .2]],
  '5-4-1': [['GK', .03, 0], ['LB', .3, -.88], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['RB', .3, .88], ['LM', .48, -.55], ['CM', .44, -.2], ['CM', .44, .2], ['RM', .48, .55], ['ST', .82, 0]],
  '4-5-1': [['GK', .03, 0]].concat(DEF4, [['LM', .52, -.85], ['CM', .44, -.3], ['CDM', .38, 0], ['CM', .44, .3], ['RM', .52, .85], ['ST', .83, 0]]),
  '5-2-3': [['GK', .03, 0], ['LB', .3, -.88], ['CB', .2, -.4], ['CB', .18, 0], ['CB', .2, .4], ['RB', .3, .88], ['CM', .42, -.2], ['CM', .42, .2], ['LW', .74, -.7], ['ST', .84, 0], ['RW', .74, .7]]
};
var FORM_LIST = ['4-4-2', '4-4-1-1', '4-2-3-1', '4-3-3', '4-1-4-1', '4-3-2-1', '4-1-2-1-2', '4-2-2-2', '3-5-2', '3-4-3', '3-4-1-2', '3-4-2-1', '5-3-2', '5-4-1', '4-5-1', '5-2-3'];

/* ---------------------------------------------------------------- roles */
var R0 = { ad: 0, dd: 0, wi: 1, wo: 1, roam: .2, run: .2, shoot: 1, cross: 1, drib: 1, risk: 0, press: 0, hold: 0, pass: 0, mark: 0 };
function R(label, o) { var r = {}, k; for (k in R0) r[k] = R0[k]; for (k in o) r[k] = o[k]; r.label = label; return r; }
var ROLES = {
  GK: R('Goalkeeper', { sweep: 0 }), SK: R('Sweeper keeper', { sweep: 1, pass: .2 }),
  CB: R('Central defender', {}), BPD: R('Ball-playing defender', { pass: .35, ad: 2, risk: .1 }), STP: R('Stopper', { press: .35, ad: 3, dd: 2 }), COV: R('Covering defender', { dd: -4, ad: -3 }),
  FB: R('Full-back', { ad: 6, wi: 1.05, run: .35, cross: 1.1 }), WB: R('Wing-back', { ad: 15, dd: 5, wi: 1.2, wo: 1.1, run: .65, cross: 1.5, roam: .35 }), IFB: R('Inverted full-back', { ad: -2, wi: .4, wo: .6, pass: .25 }), DFB: R('Defensive full-back', { ad: -7, dd: -2, run: .05 }),
  AN: R('Anchor', { ad: -6, dd: -2, run: 0, roam: .05, press: 0 }), BWM: R('Ball-winning midfielder', { press: .5, roam: .55, dd: 2, ad: 1 }), DLP: R('Deep-lying playmaker', { ad: -4, pass: .45, hold: .3, risk: .1 }), HB: R('Half-back', { ad: -9, dd: -7, run: 0 }),
  CM: R('Central midfielder', {}), BBM: R('Box-to-box midfielder', { ad: 9, dd: 0, roam: .8, run: .5, shoot: 1.1, press: .2 }), PLM: R('Playmaker', { pass: .4, hold: .2, risk: .12, ad: 2 }), MEZ: R('Mezzala', { ad: 8, wi: 1.55, wo: 1.2, run: .5, drib: 1.1 }), CAR: R('Carrilero', { wi: 1.2, roam: .5, ad: 1, dd: 1, press: .2 }),
  AM: R('Attacking midfielder', { ad: 3, shoot: 1.1 }), AP: R('Advanced playmaker', { ad: 2, pass: .5, risk: .15, hold: .15 }), SS: R('Shadow striker', { ad: 9, run: .75, shoot: 1.25, wi: .9 }), TQ: R('Trequartista', { ad: 5, dd: 7, roam: .85, pass: .3, shoot: 1.1, risk: .2, press: -.3 }),
  WG: R('Winger', { ad: 4, wi: 1.2, wo: 1.05, cross: 1.4, run: .4, drib: 1.15 }), IF: R('Inside forward', { ad: 8, wi: .5, wo: .9, shoot: 1.5, run: .65, cross: .4 }), WP: R('Wide playmaker', { ad: 2, wi: 1.15, pass: .4, cross: 1.1, risk: .12 }), DW: R('Defensive winger', { ad: -3, dd: -7, wi: 1.1, run: .15, press: .3 }), IW: R('Inverted winger', { ad: 5, wi: .6, wo: .9, drib: 1.4, shoot: 1.3, run: .5, cross: .4 }),
  TM: R('Target man', { ad: -3, hold: .5, roam: .1, run: .1, shoot: .95, pass: .1 }), POA: R('Poacher', { ad: 7, dd: 6, run: .8, shoot: 1.5, roam: .05, press: -.3, pass: -.2 }), CF: R('Complete forward', { ad: 2, run: .5, shoot: 1.1, pass: .15, drib: 1.1 }), F9: R('False nine', { ad: -9, dd: -4, pass: .45, hold: .2, roam: .6, shoot: .85, risk: .15 }), PF: R('Pressing forward', { press: .8, run: .55, dd: -3, roam: .5 }), AF: R('Advanced forward', { ad: 6, run: .85, shoot: 1.25, press: .1 })
};
var ROLE_BY_POS = {
  GK: ['GK', 'SK'], CB: ['CB', 'BPD', 'STP', 'COV'], LB: ['FB', 'WB', 'IFB', 'DFB'], RB: ['FB', 'WB', 'IFB', 'DFB'], CDM: ['AN', 'BWM', 'DLP', 'HB'], CM: ['CM', 'BBM', 'PLM', 'MEZ', 'CAR'],
  CAM: ['AM', 'AP', 'SS', 'TQ'], LM: ['WG', 'IF', 'WP', 'DW', 'IW'], RM: ['WG', 'IF', 'WP', 'DW', 'IW'], LW: ['WG', 'IF', 'WP', 'DW', 'IW'], RW: ['WG', 'IF', 'WP', 'DW', 'IW'], ST: ['CF', 'TM', 'POA', 'F9', 'PF', 'AF'], CF: ['CF', 'TM', 'POA', 'F9', 'PF', 'AF']
};
var DEFAULT_ROLE = { GK: 'GK', CB: 'CB', LB: 'FB', RB: 'FB', CDM: 'AN', CM: 'CM', CAM: 'AM', LM: 'WG', RM: 'WG', LW: 'WG', RW: 'WG', ST: 'CF', CF: 'CF' };
/* per-player toggles (instructions) */
var PLAYER_INSTR = [
  ['duty', 'Duty', [['def', 'Defend'], ['sup', 'Support'], ['att', 'Attack']], 'sup'],
  ['roam', 'Roam from position', [['no', 'Hold position'], ['mid', 'Normal'], ['yes', 'Roam freely']], 'mid'],
  ['shoot', 'Shooting', [['less', 'Shoot less often'], ['mid', 'Normal'], ['more', 'Shoot more often']], 'mid'],
  ['pass', 'Passing', [['short', 'Shorter passes'], ['mid', 'Normal'], ['long', 'More direct passes'], ['risky', 'Try killer balls']], 'mid'],
  ['drib', 'Dribbling', [['less', 'Dribble less'], ['mid', 'Normal'], ['more', 'Dribble more']], 'mid'],
  ['cross', 'Crossing', [['less', 'Cross less often'], ['mid', 'Normal'], ['more', 'Cross more often']], 'mid'],
  ['close', 'Closing down', [['less', 'Close down less'], ['mid', 'Normal'], ['more', 'Close down more']], 'mid'],
  ['tackle', 'Tackling', [['ease', 'Stay on feet'], ['mid', 'Normal'], ['hard', 'Tackle harder']], 'mid'],
  ['width', 'Width', [['narrow', 'Stay narrower'], ['mid', 'Normal'], ['wide', 'Stay wider']], 'mid']
];

/* ---------------------------------------------------------------- team instructions: [key, group, label, options, default, hint] */
var INSTR = [
  ['mentality', 'Overall', 'Mentality', [['vdef', 'Very defensive'], ['def', 'Defensive'], ['cau', 'Cautious'], ['bal', 'Balanced'], ['pos', 'Positive'], ['att', 'Attacking'], ['all', 'All-out attack']], 'bal', 'Shifts the whole team up or down the pitch and changes how much risk it takes'],
  ['workrate', 'Overall', 'Work rate', [['low', 'Save energy'], ['norm', 'Normal'], ['high', 'Work flat out']], 'norm', 'Runs faster and further, but tires sooner'],
  ['tempo', 'In possession', 'Tempo', [['slow', 'Slow it down'], ['norm', 'Normal'], ['fast', 'Quick'], ['vfast', 'Very quick']], 'norm', 'How quickly players decide and move the ball'],
  ['passing', 'In possession', 'Passing style', [['vshort', 'Very short'], ['short', 'Short'], ['mixed', 'Mixed'], ['direct', 'Direct'], ['vdirect', 'Very direct']], 'mixed', 'Short passes keep the ball, direct passes go forward quickly'],
  ['width', 'In possession', 'Attacking width', [['vnarrow', 'Very narrow'], ['narrow', 'Narrow'], ['norm', 'Normal'], ['wide', 'Wide'], ['vwide', 'Very wide']], 'norm', 'How far apart the players spread'],
  ['risk', 'In possession', 'Risk taking', [['safe', 'Play it safe'], ['bal', 'Balanced'], ['risky', 'Creative freedom']], 'bal', 'Safe keeps possession; risky tries killer passes'],
  ['buildup', 'In possession', 'Goalkeeper distribution', [['cb', 'Short to the centre-backs'], ['fb', 'Roll out to the full-backs'], ['long', 'Long to the striker'], ['flank', 'Long to the flanks']], 'cb', 'Goal kicks and keeper restarts'],
  ['focus', 'In possession', 'Attack focus', [['left', 'Down the left'], ['mix', 'Mixed'], ['centre', 'Through the middle'], ['right', 'Down the right']], 'mix', 'Where the team tries to build its attacks'],
  ['final', 'In possession', 'Final third', [['work', 'Work it into the box'], ['through', 'Through balls'], ['cross', 'Cross early'], ['shoot', 'Shoot on sight'], ['hold', 'Hold up and lay off']], 'work', 'What the team tries to do near the box'],
  ['crossing', 'In possession', 'Crossing', [['low', 'Low and whipped'], ['mixed', 'Mixed'], ['high', 'High and floated']], 'mixed', 'Style of crosses'],
  ['dribble', 'In possession', 'Dribbling', [['less', 'Dribble less'], ['norm', 'Normal'], ['more', 'Dribble more']], 'norm', 'How often players run at defenders'],
  ['longshots', 'In possession', 'Long shots', [['no', 'Discourage'], ['norm', 'Normal'], ['yes', 'Encourage']], 'norm', 'Shots from outside the box'],
  ['overlap', 'In possession', 'Overlapping full-backs', [['none', 'No overlaps'], ['left', 'Left side'], ['right', 'Right side'], ['both', 'Both sides']], 'none', 'Full-backs run beyond the winger'],
  ['shape', 'In possession', 'Structure', [['rigid', 'Very structured'], ['norm', 'Balanced'], ['fluid', 'Fluid']], 'norm', 'Fluid teams swap positions and roam more'],
  ['counter', 'Transitions', 'On winning the ball', [['hold', 'Hold shape'], ['norm', 'Build up'], ['counter', 'Counter-attack at once']], 'norm', 'Counter-attack: go forward fast while the other team is out of shape'],
  ['timewaste', 'Transitions', 'Time wasting', [['no', 'Never'], ['some', 'Sometimes'], ['lots', 'Often']], 'no', 'Slows the game down when ahead'],
  ['defline', 'Out of possession', 'Defensive line', [['vdeep', 'Very deep'], ['deep', 'Deep'], ['std', 'Standard'], ['high', 'High'], ['vhigh', 'Very high']], 'std', 'How far from the goal the back line stands'],
  ['press', 'Out of possession', 'Pressing', [['low', 'Stand off'], ['std', 'Standard'], ['high', 'Press hard'], ['gegen', 'Extreme gegenpress']], 'std', 'How many players close the ball down'],
  ['presszone', 'Out of possession', 'Start pressing', [['own', 'In our own third'], ['mid', 'In the middle third'], ['opp', 'In their half'], ['high', 'Everywhere']], 'mid', 'Where on the pitch the team starts to press'],
  ['tackling', 'Out of possession', 'Tackling', [['ease', 'Stay on feet'], ['norm', 'Normal'], ['hard', 'Aggressive']], 'norm', 'Aggressive tackling wins the ball but gives away fouls and cards'],
  ['defwidth', 'Out of possession', 'Defensive width', [['narrow', 'Narrow'], ['norm', 'Normal'], ['wide', 'Wide']], 'norm', 'Narrow is solid in the middle but leaves the flanks open'],
  ['trap', 'Out of possession', 'Offside trap', [['off', 'Off'], ['on', 'Play offside']], 'off', 'The back line steps up together to catch runners offside'],
  ['marking', 'Out of possession', 'Marking', [['zonal', 'Zonal'], ['mixed', 'Mixed'], ['man', 'Man-to-man']], 'zonal', 'Man marking follows opponents; zonal guards areas'],
  ['cpress', 'Out of possession', 'Counter-press', [['no', 'Regroup'], ['yes', 'Counter-press at once']], 'no', 'What happens when the ball is lost'],
  ['force', 'Out of possession', 'Show them', [['none', 'Nothing special'], ['left', 'Towards their left'], ['right', 'Towards their right'], ['centre', 'Into the middle']], 'none', 'Which side the team tries to push attacks to'],
  ['corners', 'Set pieces', 'Corner routine', [['mixed', 'Mixed'], ['near', 'Near post'], ['far', 'Far post'], ['short', 'Short corner'], ['edge', 'Cut-back to the edge'], ['spot', 'Penalty spot']], 'mixed', 'Where the corner is aimed'],
  ['cornermen', 'Set pieces', 'Corner takers go up', [['few', '3 attackers'], ['norm', '5 attackers'], ['many', '7 attackers']], 'norm', 'How many players join the attack for a corner'],
  ['cornerdef', 'Set pieces', 'Defending corners', [['zonal', 'Zonal'], ['mixed', 'Mixed'], ['man', 'Man-to-man'], ['counter', 'Leave two up']], 'mixed', 'How the team marks corners'],
  ['freekicks', 'Set pieces', 'Free kicks', [['mixed', 'Mixed'], ['shoot', 'Shoot'], ['cross', 'Cross'], ['short', 'Short routine']], 'mixed', 'What to do with free kicks near the box'],
  ['throwins', 'Set pieces', 'Throw-ins', [['short', 'Keep it short'], ['norm', 'Forward'], ['long', 'Long throw into the box']], 'norm', 'Long throws near the opposing box']
];
var INSTR_IDX = {};
INSTR.forEach(function (d) { INSTR_IDX[d[0]] = d; });
function defaultInstr() { var o = {}; INSTR.forEach(function (d) { o[d[0]] = d[4]; }); return o; }
function ix(inst, k) { var d = INSTR_IDX[k], v = inst[k], i; for (i = 0; i < d[3].length; i++) if (d[3][i][0] === v) return i; return indexOfDefault(d); }
function indexOfDefault(d) { var i; for (i = 0; i < d[3].length; i++) if (d[3][i][0] === d[4]) return i; return 0; }

/* the instructions become numbers the simulation can use */
function resolve(inst) {
  inst = inst || {};
  var mi = ix(inst, 'mentality') - 3, dl = ix(inst, 'defline'), pr = ix(inst, 'press'), pz = ix(inst, 'presszone'), wd = ix(inst, 'width'), tp = ix(inst, 'tempo'), ps = ix(inst, 'passing');
  var fin = inst.final || 'work', st = {};
  st.mi = mi;
  st.attBias = mi * 2.4;
  st.lineU = clamp([19, 26, 33, 41, 48][dl] + mi * 2.0, 13, 56);
  st.blockK = 1 - mi * 0.025 + (dl - 2) * 0.03;
  st.pressI = clamp([0.15, 0.45, 0.78, 1.0][pr] + mi * 0.05, 0.05, 1);
  st.pressMaxU = [36, 70, 92, 106][pz];
  st.nPress = Math.round(1 + st.pressI * 2.1);
  st.widthIn = [0.64, 0.82, 1.0, 1.15, 1.3][wd];
  st.widthOut = [0.78, 0.95, 1.1][ix(inst, 'defwidth')] * 0.86;
  st.tackleAgg = [0.55, 1, 1.55][ix(inst, 'tackling')];
  st.trap = inst.trap === 'on';
  st.markMan = [0, 0.45, 0.9][ix(inst, 'marking')];
  st.thinkInt = [2.4, 1.7, 1.15, 0.8][tp];
  st.tempo = tp;
  st.direct = [0, 0.25, 0.5, 0.78, 1.0][ps];
  st.risk = clamp([0.22, 0.5, 0.78][ix(inst, 'risk')] + mi * 0.05, 0.05, 0.98);
  st.dribK = [0.6, 1, 1.5][ix(inst, 'dribble')];
  st.longK = [0.45, 1, 1.9][ix(inst, 'longshots')];
  st.shootK = (fin === 'shoot' ? 1.4 : 1) * (1 + mi * 0.04);
  st.crossK = (fin === 'cross' ? 1.7 : (fin === 'work' ? 0.75 : 1)) * 1;
  st.throughK = fin === 'through' ? 1.8 : 1;
  st.holdK = fin === 'hold' ? 1.6 : 1;
  st.cross = inst.crossing || 'mixed';
  st.counter = ix(inst, 'counter');
  st.timeWaste = ix(inst, 'timewaste');
  st.cpress = inst.cpress === 'yes';
  st.force = inst.force || 'none';
  st.overlap = inst.overlap || 'none';
  st.fluid = ix(inst, 'shape');
  st.work = [0.9, 1, 1.1][ix(inst, 'workrate')];
  st.drain = [0.8, 1, 1.28][ix(inst, 'workrate')] * (0.85 + 0.45 * st.pressI);
  st.gk = inst.buildup || 'cb';
  st.focus = inst.focus || 'mix';
  st.corners = inst.corners || 'mixed'; st.cornerMen = [3, 5, 7][ix(inst, 'cornermen')]; st.cornerDef = inst.cornerdef || 'mixed';
  st.fk = inst.freekicks || 'mixed'; st.throw = inst.throwins || 'norm';
  return st;
}

/* ---------------------------------------------------------------- presets */
var PRESETS = [
  { id: 'bal', name: 'Balanced', desc: 'No extremes: a solid 4-4-2 that adapts to the game.', form: '4-4-2', i: {} },
  { id: 'tiki', name: 'Tiki-taka', desc: 'Short passes, patient build-up, high line and a quick counter-press.', form: '4-3-3', i: { mentality: 'pos', tempo: 'norm', passing: 'vshort', width: 'narrow', risk: 'bal', defline: 'std', press: 'std', presszone: 'opp', cpress: 'yes', buildup: 'cb', shape: 'fluid', final: 'work' }, roles: { 1: 'IFB', 5: 'DLP', 6: 'MEZ', 7: 'CM', 9: 'F9' } },
  { id: 'gegen', name: 'Gegenpress', desc: 'Win the ball back within seconds and attack at speed.', form: '4-2-3-1', i: { mentality: 'pos', tempo: 'fast', passing: 'mixed', risk: 'bal', defline: 'std', press: 'gegen', presszone: 'opp', cpress: 'yes', tackling: 'norm', counter: 'counter', workrate: 'high', final: 'work' }, roles: { 5: 'BWM', 6: 'BBM', 10: 'PF' } },
  { id: 'lowblock', name: 'Low block and counter', desc: 'Sit deep, stay compact, hit them on the break.', form: '4-4-2', i: { mentality: 'cau', tempo: 'fast', passing: 'direct', defline: 'deep', press: 'low', presszone: 'own', defwidth: 'narrow', counter: 'counter', risk: 'bal', marking: 'mixed', width: 'wide', final: 'through' }, roles: { 9: 'POA', 10: 'PF' } },
  { id: 'route1', name: 'Route one', desc: 'Long balls to a target man, fight for the second ball.', form: '4-4-2', i: { mentality: 'pos', tempo: 'fast', passing: 'direct', width: 'wide', buildup: 'long', final: 'cross', crossing: 'high', risk: 'bal', defline: 'high', press: 'high', longshots: 'yes' }, roles: { 9: 'TM', 10: 'AF' } },
  { id: 'total', name: 'Total football', desc: 'Fluid positions, overlapping full-backs, everybody attacks and defends.', form: '4-3-3', i: { mentality: 'pos', tempo: 'norm', passing: 'short', width: 'wide', shape: 'fluid', overlap: 'both', defline: 'std', press: 'high', presszone: 'opp', cpress: 'yes', risk: 'bal' }, roles: { 1: 'WB', 4: 'WB', 6: 'BBM', 7: 'BBM', 8: 'IF', 10: 'IF' } },
  { id: 'cat', name: 'Catenaccio', desc: 'Man-marking, a deep line and almost no risk.', form: '5-3-2', i: { mentality: 'def', tempo: 'slow', passing: 'direct', width: 'narrow', risk: 'safe', defline: 'deep', press: 'low', presszone: 'own', marking: 'man', counter: 'counter', timewaste: 'some', defwidth: 'narrow', final: 'hold' }, roles: { 3: 'COV', 9: 'TM' } },
  { id: 'wings', name: 'Wing play', desc: 'Stretch them wide and put crosses in for two strikers.', form: '4-4-2', i: { mentality: 'pos', width: 'vwide', final: 'cross', crossing: 'mixed', overlap: 'both', passing: 'direct', tempo: 'fast' }, roles: { 1: 'WB', 4: 'WB', 5: 'WG', 8: 'WG', 9: 'TM', 10: 'POA' } },
  { id: 'poss', name: 'Possession and patience', desc: 'Keep the ball for as long as possible and wait for the gap.', form: '4-1-2-1-2', i: { mentality: 'pos', tempo: 'slow', passing: 'short', width: 'narrow', risk: 'safe', defline: 'high', press: 'std', cpress: 'no', final: 'work', buildup: 'cb' }, roles: { 5: 'AN', 6: 'PLM', 7: 'BBM', 8: 'AP' } },
  { id: 'trap', name: 'High line and offside trap', desc: 'Squeeze the pitch and catch them offside.', form: '4-4-2', i: { mentality: 'bal', defline: 'vhigh', trap: 'on', press: 'std', presszone: 'mid', defwidth: 'narrow', marking: 'zonal', tackling: 'norm' }, roles: { 2: 'STP', 3: 'CB' } },
  { id: 'bus', name: 'Park the bus', desc: 'Ten behind the ball. Do not lose.', form: '5-4-1', i: { mentality: 'vdef', tempo: 'slow', passing: 'vdirect', risk: 'safe', defline: 'vdeep', press: 'low', presszone: 'own', defwidth: 'narrow', timewaste: 'lots', counter: 'hold', width: 'narrow', final: 'hold' }, roles: { 9: 'TM' } }
];

/* ---------------------------------------------------------------- squads */
function fitOf(slotPos, pos) {
  if (slotPos === pos) return 1;
  if (slotPos === 'GK' || pos === 'GK') return 0.25;
  var near = {
    LB: ['LM', 'CB', 'LW', 'RB'], RB: ['RM', 'CB', 'RW', 'LB'], CB: ['CDM', 'LB', 'RB'], CDM: ['CM', 'CB'], CM: ['CDM', 'CAM', 'LM', 'RM'], CAM: ['CM', 'CF', 'LW', 'RW', 'ST'],
    LM: ['LW', 'LB', 'CM', 'CAM'], RM: ['RW', 'RB', 'CM', 'CAM'], LW: ['LM', 'RW', 'CAM', 'ST'], RW: ['RM', 'LW', 'CAM', 'ST'], ST: ['CF', 'CAM', 'LW', 'RW'], CF: ['ST', 'CAM']
  };
  if ((near[slotPos] || []).indexOf(pos) >= 0) return 0.92;
  var grp = { CB: 'D', LB: 'D', RB: 'D', CDM: 'M', CM: 'M', CAM: 'M', LM: 'M', RM: 'M', LW: 'A', RW: 'A', ST: 'A', CF: 'A' };
  return grp[slotPos] === grp[pos] ? 0.84 : 0.68;
}
function padSquad(squad) {
  var out = squad.slice(), base = 70, i, n = 0, tot = 0;
  squad.forEach(function (p) { tot += p.ovr || 70; n++; });
  if (n) base = tot / n;
  var need = ['GK', 'CB', 'CB', 'LB', 'RB', 'CM', 'CM', 'CDM', 'LM', 'RM', 'ST', 'ST', 'CAM', 'LW', 'RW', 'CB'];
  var have = {}; squad.forEach(function (p) { have[p.pos] = (have[p.pos] || 0) + 1; });
  for (i = 0; out.length < 16 || (!have.GK && i < 1); i++) {
    var pos = need[i % need.length], o = Math.max(40, Math.round(base - 12));
    out.push({ name: 'Academy ' + pos + (i > 6 ? ' ' + (i + 1) : ''), pos: pos, ovr: o, pac: o, sho: o - 10, pas: o, dri: o - 5, def: pos === 'GK' ? o : o - 5, phy: o });
    have[pos] = (have[pos] || 0) + 1;
  }
  return out;
}
function autoLineup(squad, form) {
  squad = padSquad(squad);
  var slots = FORMS[form] || FORMS['4-4-2'], used = {}, pick = [], i, order = [];
  slots.forEach(function (s, k) { order.push(k); });
  order.sort(function (a, b) { return (slots[a][0] === 'GK' ? -1 : 0) - (slots[b][0] === 'GK' ? -1 : 0); });
  order.forEach(function (k) {
    var best = -1, bs = -1e9;
    squad.forEach(function (p, j) { if (used[j]) return; var sc = p.ovr * fitOf(slots[k][0], p.pos) + (p.pos === slots[k][0] ? 1.5 : 0); if (sc > bs) { bs = sc; best = j; } });
    used[best] = 1; pick[k] = best;
  });
  var bench = [], want = ['GK', 'D', 'D', 'M', 'M', 'A', 'A'], grp = { GK: 'GK', CB: 'D', LB: 'D', RB: 'D', CDM: 'M', CM: 'M', CAM: 'M', LM: 'M', RM: 'M', LW: 'A', RW: 'A', ST: 'A', CF: 'A' };
  want.forEach(function (g) {
    var best = -1, bs = -1;
    squad.forEach(function (p, j) { if (used[j]) return; if (grp[p.pos] !== g) return; if (p.ovr > bs) { bs = p.ovr; best = j; } });
    if (best >= 0) { used[best] = 1; bench.push(best); }
  });
  squad.forEach(function (p, j) { if (!used[j] && bench.length < 7) { used[j] = 1; bench.push(j); } });
  return { start: pick, bench: bench };
}
function bestFormation(squad) {
  squad = padSquad(squad);
  var best = '4-4-2', bs = -1;
  FORM_LIST.forEach(function (f) {
    var L = autoLineup(squad, f), sc = 0, slots = FORMS[f];
    L.start.forEach(function (j, k) { sc += squad[j].ovr * fitOf(slots[k][0], squad[j].pos); });
    if (sc > bs) { bs = sc; best = f; }
  });
  return best;
}

root.TSDATA = { PL: PL, PWD: PWD, FORMS: FORMS, FORM_LIST: FORM_LIST, ROLES: ROLES, ROLE_BY_POS: ROLE_BY_POS, DEFAULT_ROLE: DEFAULT_ROLE, INSTR: INSTR, PLAYER_INSTR: PLAYER_INSTR, PRESETS: PRESETS,
  defaultInstr: defaultInstr, resolve: resolve, padSquad: padSquad, fitOf: fitOf, autoLineup: autoLineup, bestFormation: bestFormation, mulberry: mulberry, clamp: clamp, lerp: lerp, hyp: hyp, R0: R0 };
})(typeof window !== 'undefined' ? window : globalThis);
