// Tests for his swings and the balls they hit (js/pairs.js): which swing hit which ball, by the times of both; a swing's
// numbers kept small and put back; what the swings behind his good ones have in common, and nothing said when there's
// nothing in it; the ones whose ball was read off a launch monitor there and then; the best and the worst of one go at it,
// and what was different about the two; and his swing day by day. The swings are made up (tests/swings.js) behind real shots (tests/people), so which ball each one hit is known.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const PEOPLE = require('./people.js');
const fs = require('fs');
const path = require('path');
const { eq, ok, section } = global.T;
const C = require('../js/core.js');
const P = require('../js/pairs.js');
const K = require('../js/track.js');
const G = require('./golfer.js');
const TIPS = require('../js/tips.js');
const { behind } = require('./swings.js');

const FILE = (id) => PEOPLE.file(id).sessions.filter((s) => C.sessionShots(s).some((x) => x.time));
const GUS = FILE('gus').filter((s) => s.date <= '2026-12-06'), Leo = FILE('leo').filter((s) => s.date <= '2026-12-06');
const min = (m) => ({ from: 60 * m, to: 60 * m + 60 }), sure = (r) => r.pairs.filter((p) => p.p >= P.SURE).map((p) => [p.s, p.b]);

section('swings and balls: which swing hit which');
{
  eq([P.match([], [min(700)]), P.match([{ at: 42000, ball: null }], [])], [{ pairs: [], clock: 0 }, { pairs: [], clock: 0 }], 'nothing to line up');
  // a ball every 40 seconds or so, and a swing for each: only the minute's known for a ball
  const at = Array.from({ length: 24 }, (_, i) => 42010 + 41 * i), balls = at.map((t) => min(Math.floor(t / 60)));
  const r = P.match(at.map((t) => ({ at: t, run: 1, ball: true })), balls);
  eq(sure(r), at.map((_, i) => [i, i]), 'a swing for every ball: each finds its own');
  ok(Math.abs(r.clock) < 25, 'and the clocks are about right: ' + r.clock.toFixed(1));
  // a swing at nothing before each of them, which the camera sees no ball go from
  const two = at.flatMap((t) => [{ at: t - 9, run: 1, ball: false }, { at: t, run: 1, ball: true }]);
  eq(sure(P.match(two, balls)), at.map((_, i) => [2 * i + 1, i]), 'practice swings before every ball: they’re told apart by the ball going');
  // the range's clock two minutes ahead of the phone's
  const late = P.match(at.map((t) => ({ at: t - 120, run: 1, ball: true })), balls), l = sure(late);
  ok(l.length > 12 && l.every(([s, b]) => s === b) && Math.abs(late.clock - 120) < 25, 'the range’s clock two minutes ahead: found, and allowed for', [l.length, late.clock]);
  // it was started late and stopped early: balls this evenly apart would fit one along nearly as well, so it won't say
  const some = P.match(at.slice(8, 18).map((t) => ({ at: t, run: 1, ball: true })), balls);
  ok(!sure(some).length && some.pairs.filter((p) => p.p > 0.5).every((p) => p.b === p.s + 8), 'the camera only on for the middle of it, and every ball as far apart: right, but not sure', some.pairs.filter((p) => p.p > 0.2));
  // hours apart: no swing hit any of them
  eq(sure(P.match(at.map((t) => ({ at: t - 7200, run: 1, ball: true })), balls)), [], 'balls from two hours later aren’t his swings’');
  // two swings in a ball's minute, with nothing to say which hit it
  const either = P.match([{ at: 42010, run: 1, ball: null }, { at: 42040, run: 1, ball: null }], [min(700)]);
  ok(!sure(either).length && either.pairs.length === 2, 'two swings in its minute and one ball: it doesn’t pick', either.pairs);
}
{
  // days at the range as they really go, with practice swings, some the camera missed, and clocks that don't agree
  let n = 0, right = 0, seen = 0, wrong = [];
  [[1, 3], [2, -20], [3, 45], [4, 100]].forEach(([seed, off]) => [GUS, Leo].forEach((l) => {
    const b = behind(l.slice(-2), { seed: 100 * seed, off });
    b.runs.forEach((run, i) => {
      const day = l.filter((s) => s.date === run.date), balls = P.ballsOf(day), d = P.day([run], day);
      seen += b.of[i].filter((x) => x >= 0).length;
      d.swings.forEach((x, j) => { if (!x.ball) return; n++; if (b.of[i][j] >= 0 && balls[b.of[i][j]].shot === x.ball.shot) right++; else wrong.push([run.date, seed, j]); });
    });
  }));
  ok(n > 0.6 * seen && right >= 0.97 * n, `real days, 16 of them: sure of ${n} of ${seen}, and ${right} of those right`, wrong);
  const part = behind(GUS.slice(-1), {}), all = part.runs[0].list, mid = [Math.round(0.3 * all.length), Math.round(0.7 * all.length)], cut = P.day([Object.assign({}, part.runs[0], { list: all.slice(mid[0], mid[1]) })], GUS.slice(-1)), day = P.ballsOf(GUS.slice(-1));
  ok(cut.sure > 20 && cut.swings.every((x, j) => !x.ball || day[part.of[0][mid[0] + j]].shot === x.ball.shot), 'the camera on for only the middle of a real day: those balls and no others, all of them right: ' + cut.sure);
  const blind = behind(GUS.slice(-1), { goes: null, practice: 1 }), d = P.day(blind.runs, GUS.slice(-1));
  ok(d.sure < 0.35 * d.n && d.swings.some((x) => x.maybe), 'when it can’t see the ball go and he practises every one, it’s sure of few, and says so for the rest: ' + d.sure + ' of ' + d.n);
}

section('swings and balls: a swing’s numbers, kept and put back');
{
  const INCH = 0.0254, film = (g, cam) => Array.from({ length: Math.floor(60 * g.dur) }, (_, i) => { const q = G.points(g.pose(i / 60), cam); return { t: i / 60, p: q.marks.map((m) => [m.x * cam.w, m.y * cam.h, 0.95]), w: q.world.map((m) => [m.x, m.y, m.z]) }; });
  [['face', { hipHit: -1.5, hipTop: -3, hipEnd: 1 }], ['face', {}], ['line', { rise: 17, thrustHit: 6 }], ['line', {}]].forEach(([view, o]) => {
    const g = G.make(Object.assign({ h: 1.8 }, o)), r = K.read(film(g, view === 'line' ? G.downLine({}) : G.faceOn({})), { height: g.h / INCH });
    if (view === 'line') r.m.plane = { back: 3.04, down: 9.26, over: 6.22 };
    const k = P.keep(r.m, 43210.123, true), m = P.back(JSON.parse(JSON.stringify(k)), g.h / INCH), say = (x) => K.checks(x).map((c) => [c.id, c.tone, c.k]);
    eq(say(m), say(r.m), `${view === 'face' ? 'face-on' : 'down the line'}${Object.keys(o).length ? ', with a fault' : ''}: the same checks from what’s kept`);
    eq([P.keep(Object.assign({}, r.m, { club: true }), 1).club, 'club' in P.keep(Object.assign({}, r.m, { club: false }), 1)], [1, false], 'and whether it was timed by his club');
    ok(K.ratio(m) === K.ratio(r.m) && m.view === view && k.at === 43210.1 && k.ball === 1 && JSON.stringify(k).length < 160, 'the same tempo, when he hit it, and small', k);
  });
  {
    // and the ball itself, when it was read off a launch monitor as he hit it
    const r = K.read(film(G.make({ h: 1.8 }), G.faceOn({})), { height: 70 }), rec = { time: '14:07', club: '7i', carry_yds: 131.4, total_yds: 139, offline_ft: 54.6, ball_speed_mph: 98.6, launch_deg: 17.1 };
    eq(P.keep(r.m, 43210, true, rec).hit, { t: '14:07', c: '7i', y: 131.4, o: 54.6, s: 98.6 }, 'with enough of its ball’s numbers to know it by');
    eq([P.keep(r.m, 43210, true, { time: '14:07', club: 'PW', carry_yds: 80, offline_ft: null }).hit, 'hit' in P.keep(r.m, 43210, true), 'hit' in P.keep(r.m, 43210, true, null)], [{ t: '14:07', c: 'PW', y: 80 }, false, false], 'only the ones it showed, and nothing for a swing with none');
  }
  const k = { at: 100, v: 'face', b: 0.9, d: 0.3, head: [0, 0, 0, 0], hips: [1, 0, 3, 5, null] }, run = (id, date, list) => ({ id, date, tall: 70, list });
  eq(P.runs({ runs: [null, 7, run(0, '2026-12-06', [k]), run(1, 'today', [k]), run(2, '2026-12-06', 'none'), run(3, '2026-12-06', [k, null, {}, { at: 'x' }, Object.assign({}, k, { b: -1 }), Object.assign({}, k, { v: 'up' }), Object.assign({}, k, { head: [1, 2] }), Object.assign({}, k, { hips: undefined }), Object.assign({}, k, { v: 'line' }), Object.assign({}, k, { at: 50 })])] }).map((r) => [r.id, r.list.map((x) => x.at)]), [[3, [50, 100]]], 'what isn’t a swing is left out, whatever’s in the phone’s storage');
  eq([P.runs(null), P.runs({}), P.runs({ runs: 4 }), P.runs('x')], [[], [], [], []], 'and nothing at all is nothing');
  const hit = { t: '14:07', c: '7i', y: 131.4, o: 54.6, s: 98.6 }, hits = [hit, { t: '14:07', c: '7i', y: 131.4 }, null, 4, {}, Object.assign({}, hit, { t: 'noon' }), Object.assign({}, hit, { c: 7 }), Object.assign({}, hit, { y: '131' }), Object.assign({}, hit, { o: 'left' })];
  eq(P.runs({ runs: [run(1, '2026-12-06', hits.map((h, i) => Object.assign({}, k, { at: i, hit: h })))] })[0].list.map((x) => x.hit || null), [hit, hits[1]].concat(Array(7).fill(null)), 'a swing whose ball isn’t one stays, without it');
  const many = (n) => Array.from({ length: n }, (_, i) => Object.assign({}, k, { at: i }));
  let o = P.put(null, run(5, '2026-12-01', many(3)));
  o = P.put(o, run(4, '2026-11-20', many(2)));
  o = P.put(o, run(5, '2026-12-01', many(4)));
  eq(o.runs.map((r) => [r.id, r.list.length]), [[4, 2], [5, 4]], 'a run goes in once, however often it’s saved, in the order of the days');
  eq(P.put(o, run(5, '2026-12-01', [])).runs.map((r) => r.id), [4], 'with none left in it, it goes');
  o = P.put(P.put(o, run(6, '2026-12-02', many(P.MOST - 500))), run(7, '2026-12-03', many(499)));
  eq(o.runs.map((r) => r.id), [6, 7], 'past the most it keeps, the oldest go');
  eq(P.put(o, run(8, '2026-12-04', many(P.MOST + 9))).runs.map((r) => r.id), [8], 'and the last run always stays');
}

section('swings and balls: his balls, and a day');
{
  const shot = (id, time, club, carry, offline, more) => Object.assign({ id, time, club, carry_yds: carry, total_yds: carry + 4, ball_speed_mph: carry * 0.78, launch_deg: 27, apex_ft: 70, landing_deg: 45, curve_ft: 0, offline_ft: offline }, more);
  const s = { id: 'a', date: '2026-12-20', device: 'Toptracer', shot_level_data: true, shots: [shot('1', '13:05', '7i', 118, 6), shot('2', '13:05', '7i', 120, -48), shot('3', '13:06', '7i', 119, 40), shot('4', '13:07', '7i', 121, null), shot('5', '13:08', '7i', 60, 3, { partial: true }), shot('6', null, '7i', 119, 0), shot('7', '13:09', '7i', 117, 30)] };
  eq(P.ballsOf([s]).map((b) => [b.shot.id, b.from, b.to]), [['1', 47100, 47160], ['2', 47100, 47160], ['3', 47160, 47220], ['4', 47220, 47280], ['5', 47280, 47340], ['7', 47340, 47400]], 'the balls with a time, each in its minute');
  const kinds = P.kinds([s]);
  eq(s.shots.map((x) => kinds.get(x) || ''), ['good', 'left', 'right', 'good', '', 'good', 'good'], 'good is within 10 yds of the line, or a side nobody measured; a half swing isn’t judged');
  const k = (at, ball) => ({ at, v: 'face', b: 0.9, d: 0.3, ball: ball ? 1 : 0, head: [0, 0, 0, 0], hips: [1, 0, 3, 5, 2] }), run = { id: 9, date: s.date, tall: 71, list: [k(47110, 1), k(47145, 1), k(47180, 1), k(47230, 0), k(47242, 1), k(47300, 1), k(47365, 1)] }, d = P.day([run], [s]);
  eq([d.date, d.shots, d.n, d.sure, d.swings.map((x) => (x.ball ? x.ball.shot.id + ' ' + x.ball.kind : '-'))], ['2026-12-20', 7, 6, 6, ['1 good', '2 left', '3 right', '-', '4 good', '5 null', '7 good']], 'a day put together: each swing’s ball, and what came of it');
  const bare = P.day([run], []), late = P.day([run], [Object.assign({}, s, { shots: s.shots.map((x) => Object.assign({}, x, { time: null })) })]);
  eq([bare.shots, bare.n, late.shots, late.n, late.swings.every((x) => !x.ball && !x.maybe)], [0, 0, 7, 0, true], 'a day with no shots yet, and one whose shots have no times, are told apart');
}

section('swings and balls: the ones he was told of as he hit them');
{
  const shot = (id, time, club, carry, offline, more) => Object.assign({ id, time, club, carry_yds: carry, total_yds: carry + 4, ball_speed_mph: carry * 0.78, launch_deg: 27, apex_ft: 70, landing_deg: 45, curve_ft: 0, offline_ft: offline }, more);
  const s = { id: 'a', date: '2026-12-20', device: 'Rapsodo MLM2PRO', shot_level_data: true, shots: [shot('1', '13:05', '7i', 118, 6), shot('2', '13:05', '7i', 120, -48), shot('3', '13:06', '7i', 119, 40), shot('4', '13:07', '7i', 121, 3), shot('5', '13:08', '7i', 117, -6), shot('6', '13:09', '7i', 122, 9)] };
  const hit = (x, more) => Object.assign({ t: x.time, c: x.club, y: x.carry_yds, o: x.offline_ft, s: x.ball_speed_mph }, more);
  const k = (at, h, ball) => Object.assign({ at, v: 'face', b: 0.9, d: 0.3, ball: ball === undefined ? 1 : ball, head: [0, 0, 0, 0], hips: [1, 0, 3, 5, 2] }, h ? { hit: h } : {}), says = (d) => d.swings.map((x) => (x.ball ? (x.ball.shot.id || 'kept') + ' ' + x.ball.kind : '-') + (x.maybe ? '?' : '') + (x.told ? '' : ' by the times'));
  const told = { id: 9, date: s.date, tall: 71, list: [k(47110, hit(s.shots[0])), k(47145, null), k(47180, hit(s.shots[2], { c: '8i' })), k(47230, hit(s.shots[3], { y: 99 }))] };
  const d = P.day([told], [s]);
  eq([says(d), d.shots, d.n, d.sure], [['1 good', '-', '3 right', 'kept null'], 6, 6, 3], 'each on its own shot for certain, whatever its club’s been put down as since; one that came with nothing has none, though the times would fit; and one that’s in none of his sessions is just its numbers');
  eq(d.swings[3].ball.shot, { time: '13:07', club: '7i', carry_yds: 99, offline_ft: 3, ball_speed_mph: 121 * 0.78 }, 'those it was kept with');
  eq([says(P.day([told], [])), P.day([told], []).sure], [['kept null', '-', 'kept null', 'kept null'], 3], 'the same before he’s added any of them');
  // another time that day, with no launch monitor read: its swings are lined up with the shots that are left
  const other = { id: 10, date: s.date, tall: 71, list: [k(47242), k(47300), k(47365)] }, both = P.day([other, Object.assign({}, told, { list: told.list.slice(0, 3) })], [s]);
  eq(says(both), ['1 good', '-', '3 right', '4 good by the times', '5 good by the times', '6 good by the times'], 'and the rest of the day’s are still lined up by the times');
  eq(P.found([d]).n, { good: 1, left: 0, right: 1, miss: 0 }, 'what the good ones share counts the ones that are in a session');
  // two the same in one minute are two shots
  const twins = Object.assign({}, s, { shots: [shot('1', '13:05', '7i', 118, 6), shot('2', '13:05', '7i', 118, 6)] });
  eq(says(P.day([Object.assign({}, told, { list: [k(47110, hit(twins.shots[0])), k(47140, hit(twins.shots[0]))] })], [twins])), ['1 good', '2 good'], 'two the same in a minute aren’t one shot twice');
}

section('swings and balls: what his good ones share');
{
  const view = (d) => (d === 1 ? 'face' : 'line'), days = (o) => { const b = behind(GUS.slice(-3), Object.assign({ view }, o)); return b.runs.map((r) => P.day([r], GUS.filter((s) => s.date === r.date))); };
  const told = P.found(days({ more: { right: { over: 4.6, feet: 2.2 }, miss: { up: 2.2 } } })), [face, line] = told.views, says = (v, kind) => (v.finds.find((g) => g.kind === kind) || { lines: [] }).lines.map((l) => l.id + (l.up ? '+' : '-'));
  eq([face.view, line.view, says(face, 'right'), says(line, 'right')], ['face', 'line', ['finish+'], ['plane+']], 'balls going right with the club over the top, and a finish that falls short: that’s what it finds');
  ok(says(line, 'miss').join() === 'up+' && line.finds[0].kind === 'right', 'and his head up on the mis-hits, after the one it’s surest of', line.finds.map((g) => [g.kind, g.p]));
  const l = line.finds[0].lines[0];
  ok(/^Coming down, your club was about [3-6] inches higher against the way it went back than on your good ones\.$/.test(l.text) && l.go === K.WHY.top[2] && l.drills.join() === K.WHY.top[3].join(), 'in words, with what to do about it and its drills', l);
  ok(/^a tempo of \d\.\d to 1, your head level, your hips going back about 2 inches, then about 3 inches forward by impact and a finish on your front foot$/.test(face.typical) && / and your club coming down the way it went back$/.test(line.typical), 'and what a typical good one looks like', [face.typical, line.typical]);
  // the table has the same thing in it
  const t = P.numbers(days({ more: { right: { over: 4.6 } } })).find((x) => x.view === 'line'), row = t.rows.find((r) => r.id === 'plane'), at = (k) => row.at[t.kinds.findIndex((x) => x[0] === k)];
  ok(t.kinds[0][0] === 'good' && at('right') - at('good') > 3 && at('right') - at('good') < 6 && t.rows.length === 6, 'the middle of each number, for each kind of ball', [t.kinds, row.at]);
  // nothing behind them: it has nothing to say, nearly every time (it's allowed to be wrong about one time in thirty)
  let none = 0;
  for (let i = 1; i <= 12; i++) none += P.found(days({ seed: 1000 + 37 * i, goes: 1, practice: 0 })).views.reduce((n, v) => n + v.finds.length, 0);
  ok(none <= 2, 'with nothing different about them, it doesn’t make something up: ' + none + ' in 12 tries of three days');
  // a day the phone stood somewhere else can't pass for a difference
  const shift = days({ practice: 0, goes: 1 });
  shift.forEach((d, i) => d.swings.forEach((x) => { x.m.head.up += 3 * i; }));
  ok(!P.found(shift).views.some((v) => v.finds.some((g) => g.lines.some((x) => x.id === 'up'))), 'nor for days that all read a few inches higher');
  const start = behind(GUS.slice(-1), { practice: 0, more: { right: { over: 9 } } }).runs[0], few = P.found([P.day([Object.assign({}, start, { list: start.list.slice(0, 12) })], GUS.slice(-1))]).views;
  ok(few.length === 1 && few[0].few && !few[0].finds.length && few[0].typical === '', 'and with only a few of them, it says there aren’t enough yet', few);
  // half swings, ones it couldn't size up, and balls that aren't judged stay out of it
  const odd = days({}), n0 = P.found(odd).n.good, good = odd[0].swings.filter((x) => x.ball && x.ball.kind === 'good');
  good[0].m.short = true; good[1].m.address = null; good[2].ball.kind = null;
  eq(P.found(odd).n.good, n0 - 3, 'a half swing, one with no size to go by and a warm-up ball aren’t counted');
  eq(P.found([]), { n: { good: 0, left: 0, right: 0, miss: 0 }, views: [] }, 'and with no days there’s nothing');
}
{
  // every number it looks at, both ways: words for the page, advice that's in js/track.js and drills that are there
  const names = new Set(TIPS.focus.flatMap((f) => f.drills.map((d) => d.name))), bad = [];
  Object.keys(P.LOOKS).forEach((view) => P.LOOKS[view].forEach((t) => {
    ['+', '-'].forEach((w) => { if (!/^[a-z ]{8,24}$/.test(P.LINES[t.id + w] || '')) bad.push(['line', t.id + w]); });
    [t.more, t.less].filter(Boolean).forEach((k) => { if (!K.WHY[k] || !K.WHY[k][3].every((d) => names.has(d))) bad.push(['why', k]); });
    if (!(t.least > 0) || !t.name || !/\{(n|bad)\}/.test(t.say)) bad.push(['look', t.id]);
  }));
  eq([bad, Object.keys(P.LINES).length], [[], 2 * new Set([].concat(...Object.values(P.LOOKS)).map((t) => t.id)).size], 'every number has its words both ways, and advice and drills that are there');
  // the test itself, by hand: two groups of three against three with none of them crossing
  const v = (l, b, group) => l.map((x) => ({ v: x, bad: b, group })), r = P.apart(v([1, 2, 3], false, 'a').concat(v([4, 5, 6], true, 'a'), v([11, 12, 13], false, 'b'), v([14, 15, 16], true, 'b'), v([99], true, 'c'), [{ v: null, bad: true, group: 'a' }]));
  // (each: the misses' ranks come to 15 against 10.5, over 7; 9/12 × 7 / 49 for the spread: z = 1.2857 / √0.2143 = 2.777)
  ok(r.good === 6 && r.bad === 6 && r.d === 3 && Math.abs(r.p - 0.00548) < 0.0001, 'ranked a club and a day at a time, and one with nothing to set it against left out', r);
  eq([P.apart(v([1, 2], false, 'a')), P.apart(v([5, 5], false, 'a').concat(v([5, 5], true, 'a')))], [null, null], 'nothing to compare, or all the same: nothing');
}

section('swings and balls: his best one and his worst');
{
  const m = (more) => Object.assign({ view: 'line', slow: false, short: false }, more), b = (club, carry, side, more) => ({ ball: Object.assign({ club, carry_yds: carry, offline_ft: side === null ? null : 3 * side, ball_speed_mph: 90 }, more), m: m() });
  const ends = (l, full) => P.ends(l, full).map((x) => [x.club, x.n, x.best, x.worst, x.near]);
  eq([P.ends([], null), ends([b('7i', 120, 0)]), ends([{ ball: null, m: m() }, { ball: null, m: m() }])], [[], [], []], 'there have to be two balls to set side by side');
  const five = [b('7i', 121, 9), b('7i', 118, 2), b('7i', 60, 1), b('7i', 125, -3), b('7i', 119, -25)];
  eq(ends(five, () => 122), [['7i', 5, 3, 2, false]], 'the best came nearest to a pure strike on line, and flying past it is no fault; the worst was 62 yds short of it');
  eq(ends(five), [['7i', 5, 3, 2, false]], 'with no pure strike to go by, it’s the longest of them');
  eq(ends(five.slice(0, 2).concat(five[4]), () => 122), [['7i', 3, 1, 2, false]], 'one that went a long way off line is as bad as one that went nowhere');
  eq(ends([b('7i', 118, 2), b('7i', 120, 3), b('7i', 119, 1)], () => 122), [['7i', 3, 2, 0, true]], 'three much alike: there’s next to nothing between them');
  eq(ends([b('7i', 118, 2, { ball_speed_mph: 91 }), b('7i', 118, 2, { ball_speed_mph: 95 }), b('7i', 90, 2)], () => 122), [['7i', 3, 1, 2, false]], 'and the faster ball of two that did the same');
  eq(ends([b('7i', 125, null), b('7i', 110, 4), b('7i', 40, null)], () => 122), [['7i', 3, 1, 2, false]], 'one whose side wasn’t read is never the best, because nobody knows where it went, but it can be the worst');
  eq(ends([b('7i', 125, null), b('7i', 110, null)], () => 122), [['7i', 2, 0, 1, false]], 'with none of their sides read, how far they went is all there is');
  const part = (x) => Object.assign({}, x, { part: true }), at = (x, aim) => Object.assign({}, x, { aim });
  eq(ends([b('SW', 64, 2), part(b('SW', 31, 0)), { ball: b('SW', 30, 0).ball, m: m({ short: true }) }, { ball: b('SW', 20, 0).ball, m: m({ slow: true }) }, b('SW', 55, 6)], () => 66), [['SW', 2, 0, 4, false]], 'one that was meant to go short isn’t his worst, nor a half swing, nor a slow one');
  eq(ends([at(b('PW', 84, 1), 75), at(b('PW', 77, 2), 75), at(b('PW', 92, 3), 100), at(b('PW', 60, 2), 75)], () => 86), [['PW', 4, 1, 3, false]], 'at a target, the best came down nearest to it');
  const both = [b('7i', 120, 2), b('PW', 84, 1), b('PW', 50, 1), b('7i', 90, 12), b('PW', 80, 3), { ball: b('PW', 40, 3).ball, m: m({ view: 'face' }) }];
  eq(ends(both, null), [['PW', 3, 1, 2, false], ['7i', 2, 0, 3, false]], 'each club by itself, the one he hit most first, and only swings seen from the same side');

  // every real session, club by club: nothing in it was better than the best, or worse than the worst
  let n = 0, near = 0; const bad = [];
  ['gus', 'leo'].forEach((id) => { const f = PEOPLE.file(id); f.sessions.forEach((s) => {
    const shots = C.sessionShots(s).filter((x) => C.isNum(x.carry_yds)), all = C.clubData([s]), full = (c) => { const r = C.strikeReference(all[c], c, f.equipment); return r && r.carry; };
    P.ends(shots.map((x) => ({ ball: x, m: m(), part: !!x.partial || !!x.swing })), full).forEach((x) => {
      const to = full(x.club), d = (i) => Math.max(0, to - shots[i].carry_yds) + Math.abs(shots[i].offline_ft || 0) / 3, mine = shots.map((y, i) => i).filter((i) => shots[i].club === x.club && !shots[i].partial && !shots[i].swing), top = C.bestShots(all[x.club], x.club, f.equipment, 1, to)[0];
      n++; if (x.near) near++;
      if (!C.isNum(to)) return;
      if (mine.some((i) => d(i) > d(x.worst) + 1e-9 || (C.isNum(shots[i].offline_ft) && d(i) < d(x.best) - 1e-9)) || (top && d(x.best) > d(shots.indexOf(top)) + 1e-9) || shots[x.best].club !== x.club || shots[x.worst].club !== x.club) bad.push([id, s.date, x.club]);
    });
  }); });
  ok(n > 40 && !bad.length && near < 0.1 * n, `${n} clubs on real days: the best and the worst are the ones the shot replay would say, and there’s nearly always something between them`, [bad.slice(0, 5), near]);
}
{
  const line = (o) => ({ view: 'line', slow: false, address: { height: 71 }, tempo: { ratio: o.tempo || 3 }, head: { top: -1, hit: 0, up: o.up || 0 }, lean: { top: o.leanTop || 2, hit: o.lean || 3 }, seat: o.seat || 1, plane: { back: 2, down: 2, over: o.over || 0 } });
  const face = (o) => ({ view: 'face', slow: false, address: { height: 71 }, tempo: { ratio: o.tempo || 3 }, head: { top: o.top || -1, hit: o.hit || 0, up: o.up || 0 }, hips: { back: o.back || 1, hit: o.hips || 3, feet: o.feet || 2 } });
  const say = (a, b) => P.differ(a, b).map((x) => x.text);
  eq([say(line({}), line({})), say(face({}), face({})), say(line({}), face({ up: 9 })), say(line({}), line({ up: 1.4, lean: 6, tempo: 3.8 }))], [[], [], [], []], 'two alike, two seen from different sides, or only as far apart as the camera can be out: nothing was different');
  eq(say(line({}), line({ up: 2.1, lean: 12, over: -6, tempo: 4.3 })), ['Coming down, your club was about 6 inches lower against the way it went back than on your best one.', 'By impact, you’d stood up about 9° more than on your best one.', 'At impact, your head was about 2 inches higher than on your best one.', 'Your tempo was 4.3 to 1, against 3.0 on your best one.'], 'what was: the biggest difference first, in words, against his best one');
  eq(say(face({ tempo: 2.6 }), face({ hips: -1.5, feet: 6, top: -3.4 })), ['At impact, your hips were about 5 inches farther from the target than on your best one.', 'You finished with your hips about 4 inches farther from your front foot than on your best one.', 'Going back, your head went about 2 inches farther back than on your best one.'], 'and face-on');
  eq(say(Object.assign(line({}), { view: null }), Object.assign(line({ tempo: 2, up: 9 }), { view: null })), ['Your tempo was 2.0 to 1, against 3.0 on your best one.'], 'with no telling where the phone stood, only its tempo counts');
  eq([say(line({}), Object.assign(line({ tempo: 9 }), { slow: true })), say(line({}), Object.assign(line({}), { plane: null }))], [[], []], 'and what wasn’t measured isn’t different');
  // every one of them, each way
  const all = [];
  [[line, { up: 5, leanTop: 12, lean: 14, seat: 7, over: 8, tempo: 5 }], [face, { hit: 4, up: 5, top: 4, back: 6, hips: 9, feet: 8, tempo: 5 }]].forEach(([of, more]) => Object.keys(more).forEach((k) => [[of({}), of({ [k]: more[k] })], [of({ [k]: more[k] }), of({})]].forEach(([a, b]) => all.push(P.differ(a, b)))));
  ok(all.length === 26 && all.every((l) => l.length === 1 && /^[A-Z][^{}]+ on your best one\.$/.test(l[0].text) && !/NaN|undefined/.test(l[0].text)) && new Set(all.map((l) => l[0].text)).size === 22, `each thing the camera measures, more of it and less: ${all.length} sentences`, all.filter((l) => l.length !== 1));
}

section('swings and balls: day by day');
{
  const day = (date, n, mean, head, more) => Object.assign({ id: 1, date, n, timed: n, tempo: { mean, low: mean, high: mean }, most: null, rows: [{ id: 'head', view: 'face', name: 'Head', good: head, of: n }] }, more);
  const t = P.trend([day('2026-12-13', 20, 3, 18), day('2026-11-29', 10, 2.6, 4), day('2026-11-29', 10, 2.8, 5), day('2026-12-06', 2, 2.9, 1)]);
  eq(t.days.map((d) => [d.date, d.n, +d.tempo.toFixed(2)]), [['2026-11-29', 20, 2.7], ['2026-12-06', 2, 2.9], ['2026-12-13', 20, 3]], 'a day’s sessions together, in the order of the days');
  eq([t.rows.length, t.rows[0].at.map((o) => o && [o.good, o.of]), t.rows[0].now, t.rows[0].was, t.rows[0].way, t.rows[0].last], [1, [[9, 20], null, [18, 20]], { good: 18, of: 20 }, { good: 9, of: 20 }, 'up', '2026-12-13'], 'a check’s share each day it had enough, the last against all before it, and better by more than luck');
  eq([P.trend([day('2026-12-01', 20, 3, 18), day('2026-12-08', 20, 3, 8)]).rows[0].way, P.trend([day('2026-12-01', 20, 3, 18), day('2026-12-08', 20, 3, 16)]).rows[0].way, P.trend([day('2026-12-01', 4, 3, 4), day('2026-12-08', 4, 3, 0)]).rows[0].way], ['down', '', ''], 'slipping, about the same, and too few to say');
  eq([P.trend([]), P.trend(null), P.trend([{ date: '2026-12-01', n: 1, timed: 0, tempo: null, rows: [] }])], [{ days: [], rows: [] }, { days: [], rows: [] }, { days: [{ date: '2026-12-01', n: 1, tempo: null }], rows: [] }], 'and with nothing timed or checked, it copes');
  eq(P.trend(Array.from({ length: 14 }, (_, i) => day('2026-10-' + String(i + 1).padStart(2, '0'), 5, 3, 4))).days.length, 10, 'the last ten days');
}
