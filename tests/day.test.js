// Tests for a day at the range as one picture to text (js/day.js): each real session's numbers, what it says
// was new that day, its words, and the drawing itself, on a pretend canvas that says what was drawn where.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const D = require('../js/day.js');
const { canvas, wrong } = require('./canvas.js');

section('a day at the range in one picture: the numbers');

// The three of them, with their sessions up to Dec 6, 2026 (their phones add new ones).
const file = (id) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', id + '_golf_data.json'), 'utf8'));
const WHO = { dad: 'Dad', matthew: 'M2', brother: 'M3' };
const family = Object.fromEntries(Object.keys(WHO).map((id) => { const d = file(id); return [id, { who: WHO[id], names: d.clubs, sessions: d.sessions.filter((s) => s.date <= '2026-12-06') }]; }));
const real = [].concat(...Object.keys(family).map((id) => family[id].sessions.filter((s) => (s.shots || []).length).map((s) => ({ id, s, f: family[id] }))));
const pictured = (x, o) => D.of(x.f.sessions, x.s.id, { names: x.f.names, prev: C.prevSession(x.f.sessions, x.s), ...o });
const find = (id, sid) => real.find((x) => x.id === id && x.s.id === sid);
const words = (P, names) => D.tiles(P, names).map((t) => [t.label, t.value + (t.unit ? ' ' + t.unit : ''), t.sub].join(' / '));
const off = [];
real.forEach((x) => {
  const P = pictured(x), N = C.sessionNumbers([x.s]), shots = x.s.shots, say = (what) => off.push(`${x.id} ${x.s.id}: ${what}`);
  if (P.balls !== shots.length || P.clubs.reduce((n, c) => n + c.n, 0) !== shots.length) say('balls');
  if (JSON.stringify([P.solid, P.line, P.best]) !== JSON.stringify([N.solid, N.line, N.best])) say('not the numbers its own page has');
  if (P.clubs.map((c) => c.club).join() !== C.sortClubs(Array.from(new Set(shots.map((b) => b.club)))).join()) say('clubs');
  const out = C.sessionMishits([x.s]), odd = C.sessionOutliers([x.s]);
  P.clubs.forEach((c) => {
    const mine = shots.filter((b) => b.club === c.club && b.carry_yds != null), good = c.dots.filter((d) => d.ok).map((d) => d.v);
    if (c.dots.map((d) => d.v).join() !== mine.map((b) => b.carry_yds).join()) say(c.club + '’s balls');
    // hollow: a mis-hit, an outlier, or one that wasn't a full swing
    const full = C.fullSwings(shots);
    if (c.dots.map((d) => d.ok).join() !== mine.map((b) => full.indexOf(b) >= 0 && !out.has(b) && !odd.has(b)).join()) say(c.club + '’s hollow ones');
    if (good.length ? Math.abs(c.avg - good.reduce((a, b) => a + b, 0) / good.length) > 1e-9 : c.avg !== null) say(c.club + '’s average');
  });
  if (P.left !== P.clubs.some((c) => c.dots.some((d) => !d.ok))) say('left');
});
eq([real.length >= 17, off], [true, []], `all ${real.length} of the family’s days: every ball, the numbers their own pages show, and each club’s average, worked out again here`);
eq(words(pictured(find('dad', '2026-12-06-toptracer')), family.dad.names), ['Shots / 95 / 5 clubs', 'Solid / 93% / 88 of 95', 'On line / 55% / 48 of 88', 'Longest / 153 yds / 5 hybrid'], 'Dad’s Dec 6');
eq(words(pictured(find('brother', '2026-12-06-toptracer')), family.brother.names), ['Shots / 67 / 8 clubs', 'Solid / 98% / 63 of 64', 'On line / 73% / 46 of 63', 'Longest / 177 yds / Driver'], 'M3’s, less the 3 he warmed up with');
eq(words(pictured(find('matthew', '2026-08-d-9i-12-shots')), family.matthew.names), ['Shots / 12 / 1 club', 'Solid / 92% / 11 of 12', 'Longest / 137 yds / 9 iron'], 'M2’s 9 irons, which nobody measured left or right');
eq([D.of(family.dad.sessions, 'nope', {}), D.of([], 'x'), D.of(null, 'x')], [null, null, null], 'no such day, no picture');

section('a day at the range in one picture: what was new');

const ball = (i, o) => ({ id: 's' + i, time: `10:${String(10 + i).padStart(2, '0')}`, club: '7i', carry_yds: 140 + (i % 4), total_yds: 148 + (i % 4), ball_speed_mph: 108, launch_deg: 17, apex_ft: 75, landing_deg: 43, curve_ft: 0, offline_ft: 6, ...o });
const some = (n, o, from) => Array.from({ length: n }, (x, i) => ball((from || 0) + i, typeof o === 'function' ? o(i) : o));
const day = (id, date, shots, o) => ({ id, date, device: 'Toptracer Range', shots, ...o });
const news = (sessions, id, o) => { const s = sessions.find((x) => x.id === id); return D.of(sessions, id, { names: {}, prev: C.prevSession(sessions, s), ...o }).news.map((x) => `${x.kind}: ${x.text}`); };
eq(real.map((x) => pictured(x).news.length).filter((n) => n > D.NEWS), [], 'never more than three lines');
eq(pictured(find('brother', '2026-12-06-toptracer'), { goals: ['Hit 10 consistent shots in a row'] }).news.map((x) => x.text), ['Goal reached: Hit 10 consistent shots in a row', 'Straightest day yet: 73% on line', '3 more new bests'], 'M3’s Dec 6: his goal first, his best, and how many more');
eq(pictured(find('dad', '2026-11-29-toptracer')).news.map((x) => x.text), ['Longest 7 iron yet: 137 yds'], 'Dad’s Nov 29: his fastest 7 iron too, but the yards are what’s said');
eq(pictured(find('dad', '2026-12-06-toptracer')).news.map((x) => x.text), ['Best run: 9 solid and on line in a row'], 'his Dec 6 set no records: its best run instead');
eq(pictured(find('matthew', '2026-05-01-toptracer')).news, [], 'M2’s first day had nothing to beat, and no run of 5');
{
  const A = day('a', '2026-05-10', some(8, (i) => ({ offline_ft: i % 2 ? 60 : 6 }))), wide = (id, date, solid, line) => day(id, date, some(50, (i) => ({ offline_ft: i < line ? 3 : 60, carry_yds: i < solid ? 140 : 15, total_yds: i < solid ? 148 : 40, launch_deg: i < solid ? 17 : 2, apex_ft: i < solid ? 75 : 3, landing_deg: i < solid ? 43 : 5, ball_speed_mph: i < solid ? 108 : 60 })));
  eq(news([A], 'a'), [], 'a first day whose best run is 1 has nothing to say');
  eq(news([A, day('b', '2026-05-17', some(8, { offline_ft: 60, ball_speed_mph: 112 }))], 'b'), ['best: Fastest 7 iron yet: 112 mph'], 'faster and no longer');
  eq(news([A, day('b', '2026-05-17', some(8, { offline_ft: 60, carry_yds: 150, total_yds: 158 }))], 'b'), ['best: Longest 7 iron yet: 150 yds'], 'longer and no faster');
  // more solid and straighter than last time, by more than luck, with a better day before that
  const best = wide('best', '2026-04-01', 50, 50), low = wide('low', '2026-05-01', 30, 10), up = wide('up', '2026-05-08', 48, 40);
  eq(news([best, low, up], 'up'), ['up: Solid contact up 36 points since May 1', 'up: On line up 50 points since May 1'], 'better than last time, though not his best');
  eq(news([best, { ...low, date_note: 'Exact date not stated: on or before May 1.' }, up], 'up'), ['up: Solid contact up 36 points since May', 'up: On line up 50 points since May'], 'a day only roughly known goes by its month');
  ok(!news([best, up, { ...low, date: '2026-05-15' }], 'low').some((t) => /^up|down/.test(t)), 'worse than last time isn’t something to text');
  ok(!news([best, { ...low, date: '2026-05-08' }, up], 'up').some((t) => /^up/.test(t)), 'nor is the same day against itself');
  // the combine: always said, once
  const targets = [80, 95, 110, 125, 140], combine = (id, date, miss) => day(id, date, [].concat(...targets.map((t, k) => some(3, { carry_yds: t + miss, total_yds: t + miss + 8, target_yds: t, offline_ft: 60, ball_speed_mph: 108 - (140 - t) / 2 }, 3 * k))));
  const c1 = combine('c1', '2026-06-01', 0), c2 = combine('c2', '2026-06-08', 8), c3 = combine('c3', '2026-06-15', -8), score = (s) => C.combineScore(s).score;
  ok(score(c1) > score(c2), 'a made-up combine, and a worse one');
  eq([news([c1], 'c1'), news([c1, c2], 'c2').filter((t) => /ombine/.test(t))], [['combine: Combine: ' + score(c1) + ' of 100'], ['combine: Combine: ' + score(c2) + ' of 100']], 'a combine’s score is said, a record or not');
  eq(news([c2, { ...c1, date: '2026-06-22' }], 'c1').filter((t) => /ombine/.test(t)), [`best: Best combine yet: ${score(c1)} of 100`], 'and once when it is one');
  ok(news([c3], 'c3').length <= D.NEWS, 'with room for it');
  // three goals fill it; four are cut
  eq([news([A], 'a', { goals: ['One', 'Two', 'Three'] }), news([A], 'a', { goals: ['One', 'Two', 'Three', 'Four'] }).length], [['goal: Goal reached: One', 'goal: Goal reached: Two', 'goal: Goal reached: Three'], 3], 'goals before anything else');
  const B = day('b', '2026-05-17', some(8, { offline_ft: 6, carry_yds: 150, total_yds: 158 }).concat(some(8, { club: '8i', offline_ft: 6, carry_yds: 145, total_yds: 152 }, 8))), A2 = day('a', '2026-05-10', A.shots.concat(some(8, { club: '8i', offline_ft: 60, carry_yds: 130, total_yds: 138 }, 8)));
  eq(news([A2, B], 'b'), ['best: Longest run yet: 16 solid and on line in a row', 'best: Longest 8 iron yet: 145 yds', 'best: Longest 7 iron yet: 150 yds'], 'three new bests fit');
  eq(news([A2, B], 'b', { goals: ['One'] }), ['goal: Goal reached: One', 'best: Longest run yet: 16 solid and on line in a row', 'best: 2 more new bests'], 'and with a goal there’s room for one and a count');
  eq(news([A2, B], 'b', { goals: ['One', 'Two'] }), ['goal: Goal reached: One', 'goal: Goal reached: Two', 'best: 3 new bests'], 'or the count alone');
}

// the week's challenge: said when it was better than a usual day, after any goal, with a line to itself
const wk = (o, id = '2026-12-06-toptracer') => pictured(find('brother', id), o).news.map((n) => n.text);
eq([wk({ week: 84 }), wk({ week: 84, goals: ['Hit 10 in a row'] }).slice(0, 2)], [['This week’s challenge: 84 (50 is a usual day)', ...wk({})], ['Goal reached: Hit 10 in a row', 'This week’s challenge: 84 (50 is a usual day)']], 'a good day in the week’s challenge comes first, on top of what else was new');
eq([wk({ week: 50 }), wk({ week: 12 }), wk({ week: null })], [wk({}), wk({}), wk({})], 'a usual one, a poor one or none says nothing');
ok(real.every((x) => pictured(x, { week: 90, goals: ['a', 'b', 'c'] }).news.length <= D.NEWS + 1), 'never more than four lines');

section('a day at the range in one picture: its words');

const all = real.map((x) => { const P = pictured(x, { goals: ['Hit 10 in a row'] }); return [D.title(x.f.who), D.when(P), D.alt(P, x.f.who, x.f.names)].concat(D.caption(P)).join(' | '); });
eq(all.filter((t) => /\byou(r|rs|’re|’ve)?\b/i.test(t) || /undefined|null|NaN|  /.test(t)), [], 'whoever he sends it to reads it, so it never says you');
eq([D.when(pictured(find('dad', '2026-12-06-toptracer'))), D.when(pictured(find('matthew', '2026-08-d-9i-12-shots'))), D.when({ date: '2026-01-04', device: '' }), D.when({ date: '', device: 'Rapsodo' }), D.when({ date: '', device: '' })], ['Sunday, December 6, on Toptracer', 'August 2026, on Rapsodo', 'Sunday, January 4', 'On Rapsodo', ''], 'when: the day of the week, or the month when that’s all that’s known');
eq(D.alt(pictured(find('dad', '2026-12-06-toptracer')), 'Dad', family.dad.names), 'Dad at the range, Sunday, December 6, on Toptracer: shots 95 (5 clubs), solid 93% (88 of 95), on line 55% (48 of 88), longest 153 yds (5 hybrid). Average carry: Pitching wedge 82, 8 iron 104, 6 iron 118, 5 hybrid 152, 4 iron 136 yds. Best run: 9 solid and on line in a row.', 'the whole picture in words, for a screen reader');
eq([D.caption({ left: true }), D.caption({ left: false })], [['Each dot is a ball, by how far it carried.', 'The number is the average, without the hollow ones.'], ['Each dot is a ball, by how far it carried.', 'The number is the average carry in yards.']], 'hollow ones are only explained when there are some');
eq(words(D.of([day('one', '2026-07-04', [ball(0)])], 'one', {}), {})[0], 'Shot / 1 / 1 club', 'one shot is a shot');

section('a day at the range in one picture: where the balls go');

{
  const near = (X, r, half) => { const y = D.spread(X, r, half); let n = 0; X.forEach((a, i) => X.forEach((b, j) => { if (j > i && Math.hypot(a - b, y[i] - y[j]) < 1.7 * r - 1e-9) n++; })); return [n, Math.max(...y.map(Math.abs)) <= half]; };
  eq(D.spread([100, 300, 200], 8, 24), [0, 0, 0], 'balls apart stay in the middle of their row');
  eq(D.spread([100, 100, 100], 8, 24), [0, 16, -16], 'three that carried the same go one above the other');
  eq(near([100, 104, 112, 100, 120, 128], 8, 24), [0, true], 'a bunch spreads out, inside its row');
  const packed = near(Array.from({ length: 20 }, () => 100), 8, 24);
  eq([packed[0] > 0, packed[1], new Set(D.spread(Array.from({ length: 7 }, () => 100), 8, 24)).size], [true, true, 7], 'twenty in one spot can’t all be apart, but none leaves the row, and the first seven all show');
  eq(D.spread([], 8, 24), [], 'and none at all is fine');
}

section('a day at the range in one picture: the drawing');

const drawn = (P, who, names) => { const c = canvas(); eq(D.draw(c, P, { who, names }), c, 'it gives the canvas back'); return c; };
const DOT = 8.5, HOLLOW = 7, DEEP = '#093b27', PAD = 64;
// each row's balls, found again from where they were drawn; the white lines every 50 yds give the scale
const plotted = (c) => {
  const lines = c.rects.filter((r) => r.w === 3), marks = c.words.filter((w) => w.s === 28 && /^\d+$/.test(w.t)), X = lines.map((r) => r.X + 1.5), v = marks.map((w) => +w.t);
  if (X.length !== v.length || !X.length) return null;
  // one line: from the tee's end of the panel, where a ball that went nowhere would sit
  const s = X.length > 1 ? (X[1] - X[0]) / (v[1] - v[0]) : (X[0] - (PAD + 26 + 232 + 14 + DOT)) / v[0];
  return { of: (x) => v[0] + (x - X[0]) / s, dots: c.dots.filter((d) => d.r === DOT || d.r === HOLLOW), marks: c.boxes.filter((b) => b.w === 6 && b.fill === DEEP) };
};
const bad = [];
real.forEach((x) => {
  const P = pictured(x), c = drawn(P, x.f.who, x.f.names), R = D.rows(P), say = (what) => bad.push(`${x.id} ${x.s.id}: ${what}`), q = R.length ? plotted(c) : null;
  wrong(c).forEach(say);
  if (c.width !== 1080 || c.height > 1700) say('its size, ' + c.width + ' by ' + c.height);
  const has = c.words.map((w) => w.t), need = ['The H Golf', D.title(x.f.who), D.when(P), ...(P.rough ? [] : [C.fmtDate(P.date)]), ...D.tiles(P, x.f.names).flatMap((t) => [t.label, t.value, t.sub].concat(t.unit || [])), ...(R.length ? D.caption(P) : []), ...R.map((r) => C.clubName(r.club, x.f.names)).map((t) => t[0].toUpperCase() + t.slice(1)), ...P.news.map((n) => n.text)];
  need.filter((t) => has.indexOf(t) < 0).forEach((t) => say('doesn’t say ' + t));
  if (!R.length) return;
  const balls = [].concat(...R.map((r) => r.dots));
  if (!q || q.dots.length !== balls.length) return say('balls drawn');
  if (q.dots.filter((d) => d.r === DOT).length !== balls.filter((d) => d.ok).length) say('hollow ones drawn');
  // where each one is says how far it went
  const near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.01), up = (a, b) => a - b;
  if (!near(q.dots.map((d) => q.of(d.X)).sort(up), balls.map((d) => d.v).sort(up))) say('a ball in the wrong place');
  if (!near(q.marks.map((b) => q.of(b.X + 3)), R.filter((r) => r.avg != null).map((r) => r.avg))) say('an average in the wrong place');
  const panel = c.boxes.find((b) => b.fill === '#eef7f1');
  if (!panel || !q.dots.every((d) => d.X - d.r > panel.X && d.X + d.r < panel.X + panel.w - 120 && d.Y - d.r > panel.Y && d.Y + d.r < panel.Y + panel.h - 50)) say('a ball outside its panel');
});
eq(bad, [], 'every one of the family’s days: all its words in full with their own space, and every ball and average where its yards say');
{
  // each row's balls are in that row
  const P = pictured(find('brother', '2026-11-12-toptracer')), c = drawn(P, 'M3', family.brother.names), q = plotted(c), rows = q.marks.map((b) => b.Y + b.h / 2);
  eq(rows.length, 9, 'nine clubs, nine averages');
  eq(D.rows(P).map((r, i) => q.dots.filter((d) => Math.abs(d.Y - rows[i]) < (rows[1] - rows[0]) / 2).length), D.rows(P).map((r) => r.dots.length), 'and every ball in its own club’s row');
  // the numbers across the top are all the same size
  ['dad', 'matthew', 'brother'].forEach((id) => {
    const x = real.filter((y) => y.id === id && (y.s.shots || []).length > 20).pop(), T = D.tiles(pictured(x), x.f.names), k = drawn(pictured(x), x.f.who, x.f.names);
    eq(new Set(T.map((t) => k.words.find((w) => w.t === t.value && w.Y === 462).s)).size, 1, `${x.f.who}’s numbers are all one size`);
  });
}
{
  // a full bag, every row busy, the longest names there could be, and three long lines of news
  const clubs = ['LW', 'SW', 'GW', 'PW', '9i', '8i', '7i', '6i', '5i', '4i', '5hy', '5w', '3w', 'Driver'];
  const big = { id: 'x', date: '2026-12-31', rough: false, device: 'Toptracer', balls: 12345, clubs: clubs.map((c, k) => ({ club: c, n: 30, avg: 60 + 16 * k, dots: Array.from({ length: 30 }, (y, i) => ({ v: 40 + 16 * k + (i * 7) % 41, ok: i % 9 !== 0 })) })), left: true,
    solid: { n: 1234, of: 1245, pct: 99.1 }, line: { n: 1000, of: 1000, pct: 100 }, best: { carry_yds: 301, club: '5hy' },
    news: [{ kind: 'goal', text: 'Goal reached: Carry my 7 iron 150 yds with a nice high finish and hold it until the ball lands on the green' }, { kind: 'best', text: 'Longest pitching wedge yet: 103 yds' }, { kind: 'up', text: 'Solid contact up 36 points since Nov 30' }] };
  const names = { '5hy': '5 hybrid (the one with the long, long name)' }, c = drawn(big, 'Grandfather Maximilian', names);
  eq([wrong(c), c.height < 1800], [[], true], 'fourteen clubs of 30 balls, long names and all: nothing over anything else, and still one screen');
  eq(plotted(c).dots.length, 14 * 30, 'with every ball');
  ok(c.words.some((w) => /^Goal reached: Carry my 7 iron 150 yds.*…$/.test(w.t)) && c.words.some((w) => /^5 hybrid \(.*…$/.test(w.t)), 'what’s too long for its space loses its end');
  ok(c.words.some((w) => w.t === '100' && w.s === 28) && !c.words.some((w) => w.t === '50' && w.s === 28), 'past 260 yds the lines are every 100');
  // a day the screen gave no carry for, and one of short wedges
  const none = drawn(pictured(find('matthew', '2026-08-05-rapsodo-7i')), 'M2', family.matthew.names);
  eq([wrong(none), none.dots.filter((d) => d.r === DOT || d.r === HOLLOW).length, none.words.some((w) => /dot|average/.test(w.t))], [[], 0, false], 'no carry: no balls, and nothing said of them');
  const chips = D.of([day('w', '2026-07-04', some(6, { club: 'SW', carry_yds: 40, total_yds: 44, ball_speed_mph: 45, launch_deg: 38, apex_ft: 30, landing_deg: 50 }))], 'w', {}), w = drawn(chips, 'M3', {});
  eq([wrong(w), plotted(w).dots.length, c.words.length > 0], [[], 6, true], 'six 40-yard wedges');
  const rough = drawn(pictured(find('matthew', '2026-08-d-9i-12-shots')), 'M2', family.matthew.names);
  ok(!rough.words.some((t) => /2026$/.test(t.t) && t.s === 32), 'a day only roughly known has no date in the corner');
}

section('a day at the range in one picture: last time');

{
  const s = (id, date, clubs) => day(id, date, [].concat(...Object.keys(clubs).map((c, k) => some(clubs[c], { club: c }, 20 * k))));
  const a = s('a', '2026-05-01', { '7i': 5 }), b = s('b', '2026-05-08', { '7i': 4, '9i': 9 }), c = s('c', '2026-05-15', { PW: 9 }), d = s('d', '2026-05-22', { '7i': 1, PW: 2 }), list = [d, b, a, c], prev = (x) => { const p = C.prevSession(list, x); return p && p.id; };
  eq([prev(a), prev(b), prev(c), prev(d), C.prevSession(list, null), C.prevSession([], a)], [null, 'a', null, 'c', null, null], 'the last session with 5 of a club he hit in both, whatever order they’re in');
  eq(prev({ ...d, shots: d.shots.filter((x) => x.club === '7i') }), 'a', 'four 7 irons aren’t enough to be measured against');
  const m = s('m', '2026-06-01', { '7i': 3 });
  Object.assign(m.shots[0], { offline_ft: 45 }); Object.assign(m.shots[1], { offline_ft: null }); m.shots.push(ball(9, { carry_yds: 12, total_yds: 40, launch_deg: 1, apex_ft: 2, landing_deg: 3, ball_speed_mph: 60 }), ball(10, { partial: true }));
  eq([C.rateShots(m, 'solid').map((x) => x.ok), C.rateShots(m, 'line').map((x) => x.ok)], [[true, true, true, false], [false, null, true, null]], 'solid: every full swing; on line: the solid ones the screen gave a side for');
}
