// Tests for whether each of a ball's numbers is where it should be (js/marks.js): what his own shots say it should be, the
// published figures where they can't, the words, and how a day's come out, on made-up balls and on every real shot there is.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const { eq, ok, section } = global.T;
const M = require('../js/marks.js');
const C = require('../js/core.js');
const B = require('../js/balls.js');
const PEOPLE = require('./people.js');

// A golfer's 7 iron, hit 24 times: 140 yds carry or so, 96 to 104 mph off the face, a little faster and farther each time.
const RANGE = Array.from({ length: 24 }, (_, i) => ({ time: '10:00', club: '7i', carry_yds: 130 + i * 20 / 23, total_yds: 140 + i * 20 / 23, ball_speed_mph: 96 + i * 8 / 23, club_speed_mph: 74 + i * 4 / 23, launch_deg: 20, apex_ft: 74 + i * 12 / 23, landing_deg: 43 + i * 4 / 23, offline_ft: (i % 5 - 2) * 9, hang_time_s: 5 }));
const ENTRY = C.clubData([{ id: 's', date: '2026-12-01', shots: RANGE }])['7i'], BAG = { bag: { '7i': { loft_deg: 32 } } }, O = { entry: ENTRY, typical: 140, equip: BAG };
const ball = (more) => Object.assign({ time: '11:00', club: '7i', carry_yds: 141, total_yds: 149, offline_ft: -9, ball_speed_mph: 101, club_speed_mph: 76, launch_deg: 20.5, launch_dir_deg: -1, apex_ft: 82, landing_deg: 45, spin_rpm: 6700 }, more);
const mark = (more, o) => M.of(ball(more), '7i', Object.assign({}, O, o)), say = (m, k) => (m[k] ? [m[k].mark, m[k].word, m[k].aim].join(' · ') : '');

section('good or off: what a number should be');
{
  const u = M.usual('7i', O);
  eq([u.carry, u.pure, u.fast, u.ball, Math.round(u.total), Math.round(u.apex), Math.round(u.land), Math.round(u.swing)], [140, 148, 102, 97, 150, 85, 47, 76], 'his own: the carry he’s used to, and his best-struck ones’ carry, ball speed, height and landing');
  const G = C.clubGoals(ENTRY, '7i', BAG, { typical: 140 }), r = C.strikeReference(ENTRY, '7i', BAG);
  eq([u.pure, u.fast, u.slow], [r.carry, C.pureSpeed(r), C.slowSpeed(ENTRY)], 'they’re the ones Practice has him aim for, by the same sums');
  ok(G.goals.some((g) => g.id === 'carry'), 'and it has those');
  eq(Object.keys(M.usual('7i', { entry: C.clubData([{ id: 's', date: '2026-12-01', shots: RANGE.slice(0, 4) }])['7i'] })).filter((k) => M.usual('7i', { entry: C.clubData([{ id: 's', date: '2026-12-01', shots: RANGE.slice(0, 4) }])['7i'] })[k] != null), [], 'four shots aren’t enough to go by');
  eq([M.usual('7i', { chart: 152.4 }).carry, M.usual('7i', Object.assign({ chart: 152.4 }, O)).carry, M.usual('7i', {}).carry, M.usual('7i').carry], [152, 152, undefined, undefined], 'a yardage chart that stands in for the club says how far; with nothing there’s nothing');
  const all = mark();
  eq(M.KEYS.filter((k) => all[k]).map((k) => `${k}: ${say(all, k)}`), ['carry_yds: good · Good · 134–146 yds', 'total_yds: good · Good · 142–158 yds', 'offline_ft: good · On line · within 10 yds', 'ball_speed_mph: good · Good · 97+ mph', 'club_speed_mph:  · As usual · usually 76 mph',
    'smash_factor: good · Good · 1.28+', 'launch_deg: good · Good · 18–22°', 'launch_dir_deg: good · On line · within 4°', 'apex_ft: good · Good · about 85 ft', 'landing_deg: good · Good · about 47°', 'spin_rpm: good · Good · 6,300–7,100'],
  'a good one: every number with what it should be');
  eq([145.9, 146.1, 139.9, 133.9, 128, 127.9, 148, 160].map((v) => say(mark({ carry_yds: v }), 'carry_yds').replace(/ · 134.*/, '')), ['good · Good', 'good · Long', 'good · Good', 'near · A bit short', 'near · A bit short', 'off · Short', 'good · Long', 'good · Long'], 'carry: 6 yds either way with an iron, 6 more is a bit off, and as far as his best is good');
  eq([97, 96.9, 96, 90, 102, 120].map((v) => say(mark({ ball_speed_mph: v }), 'ball_speed_mph').replace(/ · 97.*/, '')), ['good · Good', 'near · A bit slow', 'off · Slow', 'off · Slow', 'good · Pure', 'good · Pure'], 'ball speed: as fast as his best is pure, 95% of it’s good, and slower than nine in ten of his is off');
  eq([30, -30, 33, -45, 46, -90, 0].map((v) => say(mark({ offline_ft: v }), 'offline_ft').replace(/ · within.*/, '')), ['good · On line', 'good · On line', 'near · A bit right', 'near · A bit left', 'off · Right', 'off · Left', 'good · On line'], 'side: on line within 10 yds, as everywhere else on the site');
  eq([18, 17.9, 14, 13.9, 22, 26, 26.1].map((v) => say(mark({ launch_deg: v }), 'launch_deg').replace(/ · 18.*/, '')), ['good · Good', 'near · A bit low', 'near · A bit low', 'off · Low', 'good · Good', 'near · A bit high', 'off · High'], 'launch: the window for his loft, and 4° round it');
  eq([60, 50, 110, 130].map((v) => mark({ apex_ft: v }).apex_ft.word), ['A bit low', 'Low', 'A bit high', 'High'], 'height');
  eq([40, 36, 53, 60].map((v) => mark({ landing_deg: v }).landing_deg.word), ['A bit shallow', 'Shallow', 'A bit steep', 'Steep'], 'and how it came down');
  eq([70, 76, 82].map((v) => [mark({ club_speed_mph: v }).club_speed_mph.mark, mark({ club_speed_mph: v }).club_speed_mph.word]), [['', 'Slower'], ['', 'As usual'], ['', 'Faster']], 'how fast he swung is neither good nor bad, so it’s only set beside his usual');
  eq([mark({ hang_time_s: 5.4 }).hang_time_s.aim, mark({ hang_time_s: 5.4 }).hang_time_s.mark], ['usually 5 s', ''], 'and how long it was up');
  ok(!mark({ carry_yds: null, launch_dir_deg: 2 }).launch_dir_deg && !mark({ carry_yds: null }).carry_yds, 'with no carry there’s nothing to say of it, or of which way it set off');
  eq([250, 140, 60].map((v) => M.of(ball({ carry_yds: v, launch_dir_deg: 0 }), 'PW', {}).launch_dir_deg.aim), ['within 2°', 'within 4°', 'within 5°'], 'the direction that would finish 10 yds off, for how far it went');
  // somebody new: what's published is all there is
  eq(M.KEYS.filter((k) => M.of(ball(), '7i', {})[k]), ['offline_ft', 'smash_factor', 'launch_deg', 'launch_dir_deg', 'spin_rpm'], 'somebody new has only the published ones, and the line');
  eq(Object.keys(M.of({ club: '7i' }, '7i', O)), [], 'a ball with nothing on it has nothing');
}

section('good or off: the published figures');
{
  const inc = (k, c) => M.BOOK[c][k].every((x, i) => x[0] < x[1] && (!i || (c === 'Driver' && k === 'spin' ? x[0] <= M.BOOK[c][k][i - 1][0] : x[0] >= M.BOOK[c][k][i - 1][0])));
  ok(Object.keys(M.BOOK).every((c) => inc('smash', c) && inc('spin', c)), 'the harder an iron’s swung the more it spins, and a driver the less; a better golfer’s smash factor is higher');
  eq([M.smashFor('7i', 67), M.smashFor('7i', 82.5), M.smashFor('7i', 95), M.smashFor('7i', 120), M.smashFor('7i', 40)].map((r) => r.map((v) => +v.toFixed(3))), [[1.26, 1.32], [1.3, 1.34], [1.32, 1.36], [1.32, 1.36], [1.26, 1.32]], 'each speed’s own figures in the middle of it, and never past the last');
  const at = (c) => M.smashFor(c, 80)[0], order = ['Driver', '3w', '5w', '4hy', '4i', '5i', '6i', '7i', '8i', '9i', 'PW'];
  ok(order.every((c, i) => !i || at(c) < at(order[i - 1]) + 0.012), 'and the more loft, the lower it is, woods and hybrids among them', order.map((c) => c + ' ' + at(c).toFixed(3)));
  eq([M.smashFor('SW', 70), M.smashFor('52°', 70), M.smashFor('7i', null), M.spinFor('5w', 80), M.spinFor('7i', null)], [null, null, null, null, null], 'none where nobody publishes one');
  ok(M.smashFor('5hy', 75, { bag: { '5hy': { loft_deg: 19 } } })[0] > M.smashFor('5hy', 75)[0], 'a loft of his own goes before the usual one');
  const hit = (k, v, c) => M.of(ball({ [k]: v }), c || '7i', O)[k], words = (k, list, c) => list.map((v) => hit(k, v, c).mark + ' ' + hit(k, v, c).word);
  eq([words('smash_factor', [1.28, 1.25, 1.2, 1.5]), hit('smash_factor', 1.28).aim], [['good Good', 'near A bit low', 'off Low', 'good Good'], '1.28+'], 'a smash factor can’t be too good');
  eq(M.of(ball({ smash_factor: null, ball_speed_mph: 101, club_speed_mph: 76 }), '7i', O).smash_factor.mark, 'good', 'and it’s worked out from the two speeds when the screen hasn’t got it');
  eq([words('spin_rpm', [6700, 5600, 4000, 7900, 9500]), M.of(ball({ club_speed_mph: null }), '7i', O).spin_rpm.aim], [['good Good', 'near A bit low', 'off Low', 'near A bit high', 'off High'], '6,300–7,200'], 'spin, by how fast he swung, or near enough from the ball’s speed');
  eq([words('attack_angle_deg', [-4, -1, -0.5, 1.5, -7, -9]), words('attack_angle_deg', [4, 1, -1, -3, 8, 10], 'Driver'), words('attack_angle_deg', [-5, -2, 1, -11.5], 'SW')],
    [['good Good', 'good Good', 'near A bit shallow', 'off Too shallow', 'near A bit steep', 'off Too steep'], ['good Good', 'near A bit flat', 'near A bit flat', 'off Too far down', 'near A bit far up', 'off Too far up'], ['good Good', 'near A bit shallow', 'off Too shallow', 'near A bit steep']], 'an iron’s hit going down, a wedge more so, and a driver going up');
  eq(['7i', 'Driver', 'SW', '5w', '5hy'].map((c) => hit('attack_angle_deg', -3, c).aim), ['1–6° down', '2–6° up', '3–10° down', 'up to 5° down', '1–5° down'], 'each in words');
  eq([words('club_path_deg', [3.9, -3.9, 5, -7]), words('spin_axis_deg', [5, -7, 12])], [['good Good', 'good Good', 'near A bit right', 'off Left'], ['good Good', 'near A bit left', 'off Right']], 'a path and a tilt are good either way, up to what a draw or a fade has');
  eq([M.of(ball({ launch_deg: 30 }), 'Driver', {}).launch_deg.mark, M.of(ball({ launch_deg: 30 }), '7i', {}).launch_deg.mark], ['near', 'off'], 'a high one’s never off with a driver');
}

section('good or off: a part swing, or one at a target');
{
  const part = M.of(ball({ carry_yds: 62, offline_ft: 12 }), 'PW', Object.assign({ part: true }, O)), swung = (v) => say(M.of(ball({ carry_yds: v }), 'PW', { part: true, swung: 60 }), 'carry_yds');
  eq(Object.keys(part).sort(), ['launch_dir_deg', 'offline_ft'], 'a part swing’s only about which way it went');
  eq([swung(62), swung(66), swung(71)], ['good · Good · 55–65 yds', 'near · A bit long · 55–65 yds', 'off · Long · 55–65 yds'], 'and how far, beside what he usually does with that swing');
  const at = (v, c, t) => say(M.of(ball({ carry_yds: v }), c, Object.assign({ target: t }, O)), 'carry_yds');
  eq([at(118, '7i', 120), at(112, '7i', 120), at(104, '7i', 120), at(127, '7i', 120)], ['good · Good · 120 yds', 'near · A bit short · 120 yds', 'off · Short · 120 yds', 'near · A bit long · 120 yds'], 'one at a target goes by the target');
  eq([at(190, 'Driver', 180), at(181, 'Driver', 180), at(175, 'Driver', 180), at(160, 'Driver', 180)], ['good · Past it · past 180 yds', 'good · Past it · past 180 yds', 'near · A bit short · past 180 yds', 'off · Short · past 180 yds'], 'and a drive only has to get past it');
  eq([M.verdict(ball(), 'PW', part, { part: true }), M.missed(ball({ carry_yds: 40, launch_deg: 8 }), 'PW', { part: true })], [null, ''], 'neither’s called good or mis-hit by the others');
  eq([M.says(ball({ carry_yds: 112 }), '7i', M.of(ball({ carry_yds: 112 }), '7i', { target: 120 }), { target: 120 }, 'R'), M.says(ball({ carry_yds: 131 }), '7i', M.of(ball({ carry_yds: 131 }), '7i', { target: 120 }), { target: 120 }, 'R')], ['It landed 8 yds short of it.', 'It landed 11 yds past it.'], 'how far from it');
}

section('good or off: what a ball comes to, in words');
{
  const v = (more) => { const b = ball(more), m = M.of(b, '7i', O), x = M.verdict(b, '7i', m, O); return x && x.mark + ': ' + x.text; }, s = (more, hand) => { const b = ball(more); return M.says(b, '7i', M.of(b, '7i', O), O, hand); };
  eq([v(), v({ ball_speed_mph: 103 }), v({ launch_deg: 25 }), v({ carry_yds: 130, total_yds: 137, apex_ft: 60, launch_deg: 25 }), v({ launch_deg: 8 }), v({ carry_yds: 80 })],
    ['good: All good', 'good: Pure strike', 'good: 9 of 10 good', 'near: 6 of 10 good', 'off: Looks thin or topped', 'off: Looks mis-hit'], 'a ball in a few words');
  eq(M.verdict({ club: '7i', carry_yds: 140, offline_ft: 3 }, '7i', M.of({ club: '7i', carry_yds: 140, offline_ft: 3 }, '7i', O), O), null, 'two numbers aren’t enough to sum it up');
  eq([s(), s({ launch_deg: 8 }), s({ carry_yds: 80 }), s({ ball_speed_mph: 90 }), s({ ball_speed_mph: 96.9, club_speed_mph: 78 }), s({ ball_speed_mph: 90, club_speed_mph: 68 })],
    ['', 'It came off low, so the club likely caught the top half of the ball.', 'It came up well short, so the club likely hit the ground first or caught it off the middle.', 'The ball came off slow for that swing, so it was likely off the middle of the face.', 'The ball came off a little slow: look for the middle of the face.', 'The strike was fine: you swung it slower than on your best ones.'],
    'nothing when it’s all good; else the one thing that stands out, and an easy swing isn’t a bad strike');
  const way = (off, dir) => s({ offline_ft: off * 3, launch_dir_deg: dir });
  eq([way(20, 0), way(-20, 0), way(20, 8), way(20, 4), way(-20, -4), way(14, -3), way(14, 9)],
    ['It started on line and curved right.', 'It started on line and curved left.', 'It started right and stayed there: the face was likely pointing right when it met the ball.', 'It started right and curved farther right: the face was likely pointing right when it met the ball.', 'It started left and curved farther left: the face was likely pointing left when it met the ball.', 'It started left, then curved right past the line.', 'It started right and only came part of the way back: the face was likely pointing right when it met the ball.'],
    'one that went off line says where it started and how it curved');
  eq([s({ offline_ft: 60, launch_dir_deg: null }), s({ offline_ft: 6, launch_dir_deg: 6.4 }), s({ offline_ft: null, launch_dir_deg: 6.4 })], ['It finished 20 yds right of the line.', 'It started right and came back: the face was likely pointing right when it met the ball.', 'It started right: the face was likely pointing right when it met the ball.'], 'or only where it finished, or how it started, when that’s all there is');
  eq([s({ club_path_deg: -8 }), s({ club_path_deg: -8 }, 'L'), s({ club_path_deg: 8 })], ['The club was swinging left through the ball, from outside the line to inside it.', 'The club was swinging left through the ball, from inside the line to outside it.', 'The club was swinging right through the ball, from inside the line to outside it.'], 'a path’s the other way round for a left-hander');
  eq([s({ attack_angle_deg: 2 }), s({ spin_rpm: 9500 }), s({ apex_ft: 50 }), s({ landing_deg: 34 }), s({ spin_axis_deg: 14 })], ['The club wasn’t going down enough: hit the ball first, then the grass after it.', 'It had more spin than it should, so it climbs and comes down short.', 'It flew lower than your best ones.', 'It came in shallower than your best ones, so it won’t stop as quickly.', 'Its spin was tilted right, which curves it that way.'], 'and the rest');
}

section('good or off: the club so far today');
{
  const today = [ball(), ball({ carry_yds: 131, launch_deg: 24 }), ball({ carry_yds: 138, offline_ft: 60 }), ball({ carry_yds: 120, ball_speed_mph: 92, offline_ft: -50 })], d = M.day(today, '7i', O), row = (k) => d.rows.find((r) => r.id === k);
  eq(d.rows.map((r) => `${r.id} ${r.good}/${r.of} ${r.mark}`), ['carry_yds 2/4 near', 'total_yds 4/4 good', 'offline_ft 2/4 near', 'ball_speed_mph 3/4 good', 'club_speed_mph 0/0 ', 'smash_factor 3/4 good', 'launch_deg 3/4 good', 'launch_dir_deg 4/4 good', 'apex_ft 4/4 good', 'landing_deg 4/4 good', 'spin_rpm 4/4 good'], 'each number: how many of them were good');
  eq([d.mid.carry_yds, d.mid.offline_ft, row('carry_yds').aim, row('club_speed_mph').aim], [134.5, -9, '134–146 yds', 'usually 76 mph'], 'the middle of them, and what it should be');
  eq(B.numbers(d.mid).map((x) => x.id), M.KEYS.filter((k) => C.isNum(C.metricValue(d.mid, k))), 'in the same order as a ball’s own numbers');
  eq(M.day([], '7i', O), { mid: {}, rows: [] }, 'none for a club he hasn’t hit');
}

section('good or off: on every real shot there is');
{
  const n = { solid: { good: 0, all: 0 }, mis: { off: 0, all: 0 } }, words = new Set(), bad = [], long = [];
  PEOPLE.IDS.forEach((id) => {
    const d = JSON.parse(PEOPLE.text(id)), lately = C.clubsLately(d.sessions);
    Object.keys(lately).forEach((c) => {
      const e = lately[c].pooled, o = { entry: e, typical: lately[c].typical, equip: d.equipment };
      o.is = M.usual(c, o);
      [['solid', e.solid], ['mis', e.mis]].forEach(([kind, list]) => list.forEach((x) => {
        const m = M.of(x, c, o), v = M.verdict(x, c, m, o), t = M.says(x, c, m, o, d.equipment && d.equipment.hand);
        n[kind].all++;
        if (v && v.mark === (kind === 'solid' ? 'good' : 'off')) n[kind][v.mark]++;
        Object.keys(m).forEach((k) => { words.add(m[k].word); if (/NaN|undefined|null|Infinity/.test(JSON.stringify(m[k])) || !m[k].aim || ['good', 'near', 'off', ''].indexOf(m[k].mark) < 0) bad.push([id, c, k, m[k]]); if (m[k].aim.length > 18 || m[k].word.length > 15) long.push(m[k]); });
        if (t.length > 115 || /NaN|undefined|null|[–—]/.test(t) || (t && !/\.$/.test(t))) bad.push(t);
      }));
    });
  });
  ok(n.solid.good / n.solid.all > 0.5 && n.mis.off / n.mis.all > 0.9, `his solid ones mostly come out good (${Math.round(100 * n.solid.good / n.solid.all)}%), and ${n.mis.off} of ${n.mis.all} mis-hits come out off`, n);
  eq([bad.slice(0, 3), long.slice(0, 3)], [[], []], 'every mark has its words, and they’re short enough for a phone');
}
