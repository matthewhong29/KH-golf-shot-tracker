// Tests for practice that runs off the launch monitor (js/coach.js): which step each ball counts for and with which club,
// moving on, taking one back, what's said out loud, and what it came to. Loaded by tests/core.test.js, which runs them all:
// node tests/core.test.js
'use strict';
const { eq, ok, section } = global.T;
const C = require('../js/core.js');
const P = require('../js/plan.js');
const K = require('../js/coach.js');
const TIPS = require('../js/tips.js');
const PEOPLE = require('./people.js');

const T0 = 1798000000000;
const names = { club: (c) => C.clubName(c).replace(/^./, (x) => x.toLowerCase()), drill: (k) => { const [f, i] = k.split(':'); return TIPS.focus.find((x) => x.id === f).drills[+i].name; } };
const clock = (ms) => new Date(ms).toISOString().slice(11, 19);
const STEPS = () => [{ kind: 'warm', club: 'PW', balls: 3, partial: true }, { kind: 'drill', drill: 'straight:2', club: '7i', balls: 3 }, { kind: 'full', club: '7i', balls: 2 }]
  .concat(P.wedgeSteps('SW').map((s) => Object.assign(s, { balls: 2 })), P.combineSteps({ targets: [{ yds: 85, club: 'PW' }, { yds: 110, club: '8i' }, { yds: 130, club: null }], driver: { yds: 210 } }));
// A practice as the page runs one: hit(ms after the last one's numbers, { carry, side (yds, right is more) }), pick(a club in the
// launch monitor's app), next, back and undo; what each ball went down as is its row.
function trip(steps) {
  const now = { id: 'plan-a', date: '2026-12-01', steps: steps || STEPS(), at: 0, club: '', moved: 0 }, list = [];
  let t = T0, n = 0;
  now.steps[0].from = clock(t);
  const me = { now, list, get t() { return t; }, said: [], what: '',
    hit(gap = 30000, r = {}) {
      t += gap;
      const k = K.take(list, now, t, '7i'), x = Object.assign({ id: 'b' + ++n, plan: now.id, r: Object.assign({ time: clock(t).slice(0, 5), club: k.club, carry_yds: r.carry || 100, offline_ft: (r.side || 0) * 3 }, r.more) }, k);
      delete x.club;
      list.push(x);
      me.what = K.hit(list, now, x, t, clock(t));
      me.said.push(K.say(r.how || 'all', me.what, x, list, now, names, r.talked));
      return me;
    },
    hits(k, gap, r) { for (let i = 0; i < k; i++) me.hit(gap, r); return me; },
    pick(c) { now.club = c; return me; }, next() { me.what = K.skip(list, now, clock(t)); return me; }, back() { me.ok = K.back(list, now, clock(t)); return me; },
    undo() { const x = K.undo(list, now, clock(t)); if (x) x.out = true; me.took = x && x.id; return me; },
    row: (x) => `${x.step} ${x.r.club}${x.extra ? ' extra' : ''}${x.part ? ' part' : ''}${x.swing ? ' ' + x.swing : ''}${x.target ? ' ' + x.target : ''}${x.out ? ' out' : ''}`, get rows() { return list.map(me.row); } };
  return me;
}

section('practice off the launch monitor: counting a plan’s balls');
{
  const a = trip().hits(3);
  eq([a.now.at, a.what, a.rows], [1, 'next', ['0 PW part', '0 PW part', '0 PW part']], 'each ball counts for the step he’s on, with its club and its marks, and the last one of it moves him on');
  a.hits(3).hits(2);
  eq([a.now.at, a.rows.slice(3)], [3, ['1 7i', '1 7i', '1 7i', '2 7i', '2 7i']], 'a drill that’s hit with full swings counts as full swings');
  a.hits(6);
  eq([a.now.at, a.rows.slice(8)], [6, ['3 SW part 7:30', '3 SW part 7:30', '4 SW part 9:00', '4 SW part 9:00', '5 SW part 10:30', '5 SW part 10:30']], 'a wedge’s swings have their length, for the wedge matrix');
  a.hits(9);
  eq([a.now.at, a.rows.slice(14)], [9, ['6 PW 85', '6 PW 85', '6 PW 85', '7 8i 110', '7 8i 110', '7 8i 110', '8 7i 130', '8 7i 130', '8 7i 130']], 'the combine’s have their target, with the club it suggests, or the one his numbers do');
  a.hits(2);
  eq([a.what, a.now.at], ['ball', 9], 'and the drives are the last');
  a.hit();
  eq([a.what, a.now.at, a.rows.slice(23)], ['done', 9, ['9 Driver 210', '9 Driver 210', '9 Driver 210']], 'the last ball of the last step is the end of it');
  ok(a.now.steps.every((s) => /^\d\d:\d\d:\d\d$/.test(s.from) && /^\d\d:\d\d:\d\d$/.test(s.to) && s.from <= s.to), 'every step has when it was hit, for the plan that’s kept');
  eq(P.trouble(P.forFile(a.now)), '', 'and the plan can be kept as it is');
  eq([K.so(a.list, a.now), K.score(a.list, a.now).balls], [{ hit: 26, all: 26 }, 12], 'every ball of it');
}
{
  const a = trip().hit();
  eq([K.left(a.list, a.now), K.so(a.list, a.now)], [2, { hit: 1, all: 3 + 3 + 2 + 6 + 12 }], 'how many to go in this step, and in all');
  a.next();
  eq([a.now.at, a.now.steps[0].skipped, K.so(a.list, a.now).all], [1, undefined, 1 + 3 + 2 + 6 + 12], 'a step he moves on from early counts for what he hit');
  a.next();
  eq([a.now.at, a.now.steps[1].skipped, a.now.steps[1].from, a.now.steps[1].to], [2, true, undefined, undefined], 'and one he hits nothing in is left out');
  a.back();
  eq([a.ok, a.now.at, a.now.steps[1].skipped, a.now.steps[1].from], [true, 1, undefined, clock(a.t)], 'he can go back to it');
  a.back();
  eq([a.now.at, K.left(a.list, a.now), a.now.steps[0].from, a.now.steps[0].to], [0, 2, clock(T0), undefined], 'and to one he left early, to go on from there');
  a.hits(2).back();
  eq([a.ok, a.now.at], [false, 1], 'but not to one that’s had all its balls: there’s only taking one back');
  eq(trip().back().ok, false, 'nor back from the first');
  const b = trip(P.wedgeSteps('SW')).next().next().next();
  eq([b.what, b.list.length, P.forFile(b.now).steps.length], ['done', 0, 0], 'leaving every step out is a plan with nothing hit');
}

section('practice off the launch monitor: the club each ball counts for');
{
  const a = trip().hits(3).pick('8i').hits(2);
  eq(a.rows.slice(3), ['1 8i', '1 8i'], 'one he picks in the launch monitor’s app counts for the rest of the step');
  a.hit().hit();
  eq(a.rows.slice(5), ['1 8i', '2 7i'], 'and the next step has its own again');
  const w = trip(P.wedgeSteps('SW')).pick('PW').hit().pick('8i').hit();
  eq(w.rows, ['0 PW part 7:30', '0 8i part'], 'another wedge’s swing counts for that wedge, and a club that isn’t one has no lengths, so it’s only a part swing');
  const t = trip(P.combineSteps({ targets: [{ yds: 85, club: 'PW' }, { yds: 110, club: '8i' }, { yds: 130, club: '6i' }], driver: { yds: 210 } }));
  t.pick('9i').hit().pick('Driver').hit().hit().next().next().pick('3w').hit();
  eq(t.rows, ['0 9i 85', '0 PW 85', '0 PW 85', '3 Driver 210'], 'any club will do for a target but the driver, and a drive’s only ever the driver’s');
  eq(K.clubOf({ kind: 'target', club: null, target_yds: 90 }, '', ''), '', 'with nothing to go by there’s no club');
}

section('practice off the launch monitor: a ball hit before he knew the step was done');
{
  // the numbers come up, and say he's done, some seconds after he hit it
  const a = trip().hits(3).hit(8000);
  eq([a.what, a.now.at, a.rows[3]], ['extra', 1, '0 PW extra part'], 'another that soon after was hit with the same club: nobody’s changed that fast');
  eq([K.of(a.list, a.now, 0).length, K.left(a.list, a.now)], [3, 3], 'so it’s one more of those, and the new step hasn’t started');
  a.hit(9000);
  eq([a.what, a.rows[4]], ['extra', '0 PW extra part'], 'and another straight after that is as well');
  a.hit(11000);
  eq([a.what, a.rows[5]], ['ball', '1 7i'], 'once he’s had time to change, it’s the new one’s');
  a.hit(3000);
  eq(a.rows[6], '1 7i', 'however quick the next one is');
  eq(trip().hits(3).hits(4, 7000).rows.slice(3), ['0 PW extra part', '0 PW extra part', '1 7i', '1 7i'], 'never more than two in a row: somebody who hits them that fast gets on with it');
  const b = trip().hits(3).pick('7i').hit(8000);
  eq(b.rows[3], '1 7i', 'when he’s picked the new club in the app already, it’s that one’s');
  const c = trip().hits(3).hits(3).hit(7000), d = trip().hits(3).hits(3).hit(5000);
  eq([c.rows[6], d.rows[6]], ['2 7i', '1 7i extra'], 'with the same club for both, only one that’s sooner than that');
  const t = trip(P.combineSteps({ targets: [{ yds: 85, club: 'PW' }, { yds: 110, club: '8i' }, { yds: 130, club: '6i' }], driver: null })).hits(3).hit(7000);
  eq([t.rows[3], K.score(t.list, t.now).balls], ['0 PW extra', 3], 'a fourth at a target isn’t the combine’s, which has the same number at each every time');
  const n = trip().hits(3).next().hit(2000);
  eq([n.now.at, n.rows[3]], [2, '2 7i'], 'after he’s moved on by hand there’s no doubt about it');
}

section('practice off the launch monitor: taking one back');
{
  const a = trip().hits(2).undo();
  eq([a.took, a.now.at, K.left(a.list, a.now)], ['b2', 0, 2], 'the last one he hit comes off the count');
  a.undo().undo();
  eq([a.took, a.list.map((x) => !!x.out)], [null, [true, true]], 'and the one before it, until there are none');
  const b = trip().hits(3).undo();
  eq([b.took, b.now.at, K.left(b.list, b.now), b.now.steps[0].to, b.now.steps[1].from], ['b3', 0, 1, undefined, undefined], 'the one that finished a step opens it again');
  b.hit();
  eq([b.what, b.now.at], ['next', 1], 'and hitting another finishes it');
  const c = trip().hits(3).hit(8000).undo();
  eq([c.took, c.now.at], ['b4', 1], 'one extra comes off and changes nothing else');
  c.undo();
  eq([c.took, c.now.at, K.left(c.list, c.now)], ['b3', 0, 1], 'then the one that finished the step');
  const d = trip().hit().next().undo();
  eq([d.took, d.now.at], ['b1', 1], 'a step he left early stays left');
  const e = trip().hits(3).pick('6i').hits(3).undo();
  eq([e.now.at, e.now.club], [1, '6i'], 'a step that’s open again has the club he was hitting in it');
  const f = trip().hits(3).hit(12000).undo().hit(4000);
  eq(f.rows[4], '1 7i', 'and the next ball’s this step’s, however soon');
}

section('practice off the launch monitor: what’s said');
{
  const say = (i, next, n) => K.stepSay(STEPS(), i, names, next, n);
  eq([say(0), say(1, true), say(2, true)], ['Warm-up. 3 easy swings with your pitching wedge.', 'Next: Gate drill for start line. 3 balls with your 7 iron.', 'Next: 2 full swings with your 7 iron.'], 'what to hit next, with what');
  eq([say(3, true), say(4, true), say(5, true)], ['Next: Sand wedge, back to seven thirty. 2 balls.', 'Now back to nine o\'clock. 2 balls.', 'Now back to ten thirty. 2 balls.'], 'a wedge’s lengths as a clock’s read out');
  eq([say(6, true), say(7, true), say(9, true)], ['Next: The combine. 3 balls at 85 yards.', 'Next target: 110 yards.', 'Now 3 drives: past 210 yards, and on line.'], 'the combine’s targets, and its drives');
  eq(say(0, false, 1), 'Warm-up. 1 easy swing with your pitching wedge.', 'picked up again part way, only what’s left');
  eq(K.stepSay([{ kind: 'drill', drill: 'contact:0', club: '9i', balls: 10, partial: true }], 0, names), `${names.drill('contact:0')}. 10 balls with your 9 iron, easy half swings.`, 'a drill that’s half swings says so');
  TIPS.focus.forEach((f) => f.drills.forEach((d, i) => ok(K.stepSay([{ kind: 'drill', drill: `${f.id}:${i}`, club: '7i', balls: 10 }], 0, names).startsWith(d.name), `a drill goes by its name: ${d.name}`)));
}
{
  const a = trip().hit(30000, { carry: 82.4, side: 3 }).hit(30000, { carry: 85, side: -12 }).hit(30000, { carry: 80 });
  eq(a.said, ['82 yards, 3 right.', '85 yards, 12 left. One more.', '80 yards, straight. Next: Gate drill for start line. 3 balls with your 7 iron.'], 'each ball’s numbers, when there’s one more before he changes, and then what’s next');
  const b = trip().hits(3, 30000, { how: 'next' });
  eq(b.said, ['', '', 'Next: Gate drill for start line. 3 balls with your 7 iron.'], 'or only what’s next');
  eq(trip().hits(3, 30000, { how: 'off' }).said, ['', '', ''], 'or nothing');
  eq(trip().hits(3, 30000, { talked: true }).said, ['', '', 'Next: Gate drill for start line. 3 balls with your 7 iron.'], 'and not the numbers when the swing tracker here says them');
  const c = trip().hits(3).hit(8000, { carry: 90 });
  eq(c.said[3], '90 yards, straight. That was one extra. Next: Gate drill for start line. 3 balls with your 7 iron.', 'one more than the step had: he’s told again what’s next');
  const t = trip(P.combineSteps({ targets: [{ yds: 100, club: 'PW' }, { yds: 120, club: '8i' }, { yds: 130, club: '6i' }], driver: null })).hit(30000, { carry: 100 }).hit(30000, { carry: 90 }).hit(30000, { carry: 100, side: 25 });
  eq(t.said, ['100 yards, straight. 100 points.', '90 yards, straight. 60 points. One more.', '100 yards, 25 right. 0 points. Next target: 120 yards.'], 'at a target, its points as well');
  eq(K.score(t.list, t.now), { score: 53, balls: 3 }, 'and the score so far');
  const one = trip(P.wedgeSteps('SW')).next().next().hits(5);
  eq([one.what, one.said[4]], ['done', ''], 'the last ball says what it all came to instead');
}

section('practice off the launch monitor: what it came to');
{
  const shot = (club, carry, side, more) => Object.assign({ time: '10:00', club, carry_yds: carry, total_yds: carry + 6, ball_speed_mph: Math.round(carry * 0.75), launch_deg: 20, apex_ft: 60, offline_ft: side * 3 }, more);
  const swing = (l, carry) => shot('SW', carry, 1, { partial: true, swing: l }), at = (yds, carry, side, club = 'PW') => shot(club, carry, side, { target_yds: yds });
  const then = { id: 'a', date: '2026-11-01', shots: [swing('9:00', 50), swing('9:00', 52), swing('9:00', 54), at(85, 85, 0), at(85, 75, 0), at(85, 95, 0), at(110, 104, 4), at(110, 116, 0), at(110, 90, 0)] };
  const now = [shot('PW', 40, 0, { partial: true }), shot('7i', 120, 2), shot('7i', 124, 15), shot('7i', 122, 3), swing('7:30', 33), swing('9:00', 57), swing('9:00', 58), swing('9:00', 59), at(85, 85, 0), at(85, 85, 2), at(85, 84, 0), at(110, 110, 0), at(110, 111, 0), at(110, 109, 1)];
  const r = K.came(now, [then]);
  eq([r.balls, r.easy, r.combine.score, r.combine.balls, r.combine.was, r.combine.change.sig, r.combine.change.d > 0], [14, 1, 96, 6, '2026-11-01', true, true], 'the combine’s score, and whether it’s really up on the last one');
  eq(r.wedges, [{ club: 'SW', swing: '7:30', n: 1, carry: 33, was: null, last: '' }, { club: 'SW', swing: '9:00', n: 3, carry: 58, was: 52, last: '2026-11-01' }], 'how far each wedge swing went, and how far it used to');
  eq(r.clubs, [{ club: '7i', n: 3, carry: 122, line: { n: 2, of: 3, pct: 200 / 3 }, solid: { n: 3, of: 3, pct: 100 } }], 'each club he hit full, with the warm-up, the wedge swings and the combine left out');
  eq(K.cameSay(r, 'They\'re all in your sessions.'), `Combine score: 96 out of 100, up ${r.combine.change.d} on last time. They're all in your sessions.`, 'said in a breath');
  eq(K.cameSay(K.came(now, []), ''), 'Combine score: 96 out of 100.', 'the first one has nothing to go by');
  eq(K.cameSay(K.came(now, [{ id: 'b', date: '2026-11-01', shots: now }]), ''), 'Combine score: 96 out of 100, about the same as last time.', 'and no more is made of a change than luck could do');
  eq([K.came(now.slice(0, 4), [then]).combine, K.cameSay(K.came(now.slice(0, 4), [then]), 'x')], [null, 'That\'s the last one. Well done. x'], 'with no combine in it, it says he’s done');
  eq(K.cameSay(K.came(now.slice(0, 4), [then]), 'x', true), '4 balls. x', 'or how many he hit, when he stopped before the end');
}

section('practice off the launch monitor: every golfer’s own plan');
PEOPLE.IDS.map(PEOPLE.file).forEach((f) => {
  // his bucket as the page builds it, hit with a real session's shots in between its steps, and read back as his session
  const sessions = f.sessions, clubs = C.clubsLately(sessions), have = Object.keys((f.equipment || {}).bag || {}).length ? Object.keys(f.equipment.bag) : Object.keys(clubs), plays = {}, known = {};
  Object.keys(clubs).forEach((c) => { plays[c] = clubs[c].typical; known[c] = { entry: clubs[c].entry, typical: clubs[c].typical, last: clubs[c].last, date: clubs[c].session.date }; });
  const me = { clubs: known, have, matrix: C.wedgeMatrix(sessions, 3), combine: C.combinePlan(plays, sessions, null, null), lastCombine: '', lastWedges: '', equipment: f.equipment, today: '2026-12-20', drill: C.focusDrill };
  const steps = P.stepsOf(P.build(me, 60, {}));
  if (!steps.length) { ok(!have.length, `${f.player.name}: a plan, or no clubs to make one from`); return; }
  const a = trip(steps);
  while (a.what !== 'done' && a.list.length < 300) a.hit(25000, { carry: 90 + (a.list.length % 9), side: a.list.length % 5 - 2 });
  const shots = a.list.map((x) => Object.assign({}, x.r, x.part ? { partial: true } : {}, x.swing ? { swing: x.swing } : {}, x.target ? { target_yds: x.target } : {}));
  eq([a.list.length, a.list.map((x) => x.step).every((s, i, l) => !i || s === l[i - 1] || s === l[i - 1] + 1), steps.map((s, i) => K.of(a.list, a.now, i).length)], [steps.reduce((n, s) => n + s.balls, 0), true, steps.map((s) => s.balls)], `${f.player.name}: every step gets its balls, in order, and then it’s over`);
  const r = K.came(shots, sessions);
  eq([r.balls, r.wedges.reduce((n, w) => n + w.n, 0) + r.clubs.reduce((n, c) => n + c.n, 0) + r.easy + (r.combine ? r.combine.balls : 0)], [shots.length, shots.length], 'and every ball’s in what it came to, once');
  ok(a.said.every((s, i) => i === a.said.length - 1 || s) && a.said.every((s) => s.length < 170 && !/undefined|null|NaN/.test(s)), 'with something short to say about each', a.said.filter((s) => s.length >= 170));
});
