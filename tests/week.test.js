// Tests for the challenge each week (js/week.js): the weeks and what each one is about, a score against his own
// usual, a day at the range or at home, everyone's table, the weeks won, what it takes to lead, somebody who joins
// the family later, the words, and that a good golfer wins it no more often than a poor one.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const W = require('../js/week.js');
const SG = require('../js/short.js');

section('the weekly challenge: its weeks');
eq(['2026-12-28', '2026-12-31', '2027-01-03', '2027-01-04', '2027-03-01', '2028-02-29'].map(W.mondayOf), ['2026-12-28', '2026-12-28', '2026-12-28', '2027-01-04', '2027-03-01', '2028-02-28'], 'a week is Monday to Sunday');
eq([W.sundayOf('2026-12-28'), W.mondayOf(null), W.mondayOf('soon')], ['2027-01-03', null, null], 'its Sunday; no date, no week');
eq([W.on('2026-12-21'), W.on('2026-12-28'), W.on('2027-06-07'), W.on(null)], [false, true, true, false], 'they start on December 28, 2026');
eq(['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-12-27'].map((m) => W.kindOf(m).id), ['line', 'number', 'solid', 'line', 'number'], 'three challenges, turn about');
eq([W.yearOf('2026-12-28'), W.yearOf('2027-12-20'), W.yearOf('2027-12-27')], ['2027', '2027', '2028'], 'a week counts in the year of its Sunday');

section('the weekly challenge: a score');
// A day: each club's balls, so many good ones first. by: { PW: [good, of], … }; what makes one good is the
// challenge's (on line, solid, or at the usual carry), and every other thing about it is ordinary.
const CARRY = { PW: 90, '8i': 120, '6i': 140, '5hy': 160 };
let made = 0;
const ball = (club, ok, kind) => ({ id: 'b' + (++made), time: null, club, carry_yds: kind === 'solid' && !ok ? 14 : CARRY[club] + (kind === 'number' && !ok ? (made % 2 ? 14 : -14) : made % 3), total_yds: 180, ball_speed_mph: 90, launch_deg: kind === 'solid' && !ok ? 1 : 20, apex_ft: 60, landing_deg: 42, curve_ft: 0, offline_ft: kind === 'line' && !ok ? 48 : 6 });
const day = (date, by, kind = 'line', more = {}) => ({ id: date + '-' + (++made), date, device: 'Toptracer', shots: Object.keys(by).flatMap((c) => Array.from({ length: by[c][1] }, (_, i) => ball(c, i < by[c][0], kind))), ...more });
const putts = (date, got, where = 'mat', test = 'putt') => ({ id: `${test}-${date}-${++made}`, test, date, where, got });
const M = '2026-12-28', LAST = ['2026-12-05', '2026-12-12', '2026-12-19'], him = (sessions, tests = []) => ({ id: 'x', name: 'X', sessions, tests });
const usual = (by, kind) => LAST.map((d) => day(d, by, kind));
const best = (now, before, tests) => W.best(him([...before, ...[].concat(now)], tests), M);
const half = usual({ PW: [20, 40] });
eq([best(day('2026-12-30', { PW: [20, 40] }), half)].map((g) => [g.kind, g.made, g.of, g.usual, g.score, g.date]), [['line', 20, 40, 20, 50, '2026-12-30']], 'his usual count is a 50');
const at = (n, of) => best(day('2026-12-30', { PW: [n, of] }), half).score;
ok(at(23, 40) > 70 && at(23, 40) < 85 && at(17, 40) > 15 && at(17, 40) < 30 && at(26, 40) > 90 && at(40, 40) === 99 && at(0, 40) === 1, 'more is higher and fewer is lower, 1 to 99', [at(23, 40), at(17, 40), at(26, 40), at(40, 40), at(0, 40)]);
ok(Array.from({ length: 41 }, (_, n) => at(n, 40)).every((v, i, a) => !i || v >= a[i - 1]), 'one more never scores less');
eq([at(10, 20), at(30, 60), at(50, 100)], [50, 50, 50], 'more balls at his usual rate gains nothing');
// clubs: he's usually straight with the wedge and not with the hybrid
const mixed = usual({ PW: [36, 40], '5hy': [4, 40] });
const easy = best(day('2026-12-30', { PW: [36, 40] }), mixed), hard = best(day('2026-12-30', { '5hy': [8, 40] }), mixed);
ok(easy.score > 40 && easy.score < 67 && hard.score > 75, 'an easy club wins nothing, and a good day with a hard one does', [easy, hard]);
ok(Math.abs(W.normal(0) - 0.5) < 1e-7 && Math.abs(W.normal(1) - 0.8413447) < 1e-6 && Math.abs(W.normal(-1.96) - 0.0249979) < 1e-6, 'the normal curve, against its tables');

section('the weekly challenge: a week of days');
eq([best(day('2026-12-30', { PW: [15, 19] }), half), best([], half)].map((g) => g && [g.of, g.few === true, g.score]), [[19, true, undefined], null], 'under 20 balls has no score; no day, nothing');
eq(best(day('2026-12-30', { PW: [15, 20] }), []).usual, null, 'nothing before to go by…');
eq(best(day('2026-12-30', { PW: [15, 20] }), []).score, 50, '…counts as a usual day');
eq(W.goes(him([...half, day('2026-12-27', { PW: [40, 40] }), day('2027-01-04', { PW: [40, 40] }), day('2027-01-03', { PW: [21, 40] })]), M).map((g) => g.date), ['2027-01-03'], 'only that week’s days, Sunday’s with them');
eq(W.goes(him([...half, day('2026-12-30', { PW: [40, 40] }, 'line', { date_approx: true })]), M).length, 0, 'not one whose date is a guess');
const two = [day('2026-12-29', { PW: [30, 40] }), day('2026-12-31', { PW: [24, 40] })];
eq([best(two, half).date, best(two.slice().reverse(), half).date], ['2026-12-29', '2026-12-29'], 'his best day of the week counts');
eq([best([day('2026-12-29', { PW: [20, 30] }), day('2026-12-29', { PW: [4, 14] })], half)].map((g) => [g.made, g.of]), [[24, 44]], 'two sessions in a day are one go, together');
eq([best([day('2026-12-29', { PW: [9, 12] }), day('2026-12-31', { PW: [20, 40] })], half).of, best([day('2026-12-29', { PW: [9, 12] }), day('2026-12-31', { PW: [9, 15] })], half).of], [40, 15], 'a day with a score beats one without; with none, the one that came nearest');
// Hit your number: held to his usual carry, not that day's
const wk2 = '2027-01-04', near = usual({ PW: [30, 40] }, 'number'), far = day('2027-01-06', { PW: [30, 40] }, 'number');
far.shots.forEach((b) => { b.carry_yds += 14; });
eq([W.best(him([...near, day('2027-01-06', { PW: [30, 40] }, 'number')]), wk2), W.best(him([...near, far]), wk2)].map((g) => [g.kind, g.made > 28 && g.score > 40, g.score < 5]), [['number', true, false], ['number', false, true]], 'Hit your number is his usual carry with the club, from before the week');
eq(W.best(him([day('2027-01-06', { PW: [30, 40] }, 'number')]), wk2).usual, null, 'with no days before, it’s held to its own');
const wk3 = '2027-01-11', solid = W.best(him([...usual({ PW: [36, 40] }, 'solid'), day('2027-01-12', { PW: [36, 40] }, 'solid')]), wk3);
eq([solid.kind, solid.made, solid.of, solid.score], ['solid', 36, 40, 50], 'Solid contact counts every ball it can judge');

section('the weekly challenge: at home');
const all = (n) => ({ 3: n, 4: n, 5: n, 6: n, 7: n, 8: n, 9: n }), had = ['2026-12-10', '2026-12-17'].map((d) => putts(d, all(3)));
const home = (tests, before = had) => W.best(him([], [...before, ...tests]), M), ordinary = (g) => Math.abs(g.score - 50) <= 1;
eq([home([putts('2026-12-29', all(3))])].map((g) => [g.kind, g.made, g.of, g.usual, ordinary(g)]), [['putt', 21, 35, 21, true]], 'a putting test is set against his last ones');
ok(home([putts('2026-12-29', all(4))]).score > 80 && home([putts('2026-12-29', all(2))]).score < 20, 'more dropped is higher');
eq([home([putts('2026-12-29', all(3), 'green')]).usual, home([putts('2026-12-29', { 5: 4, 10: 3, 15: 2, 20: 1 }, 'lawn', 'chip')]).usual], [null, null], 'a green isn’t set against a mat, nor a chip against a putt');
eq([home([putts('2026-12-29', { 3: 3, 4: 3, 5: 3 })]).few, home([putts('2026-12-29', { 3: 3, 4: 3, 5: 3, 6: 3 })])].map((g) => (g && g.of ? [g.of, g.usual, ordinary(g)] : g)), [true, [20, 12, true]], 'a short one counts from 20 putts, against the same spots');
const farther = putts('2026-12-18', { 3: 5, 4: 5, 5: 5, 6: 5 });
eq(home([putts('2026-12-29', all(3))], [farther]).usual, null, 'and a whole one isn’t set against one that only did the near spots');
// fishing for a good one: a day's tests go together
const five = [1, 5, 2, 4, 3].map((n) => putts('2026-12-29', all(n)));
eq([home(five)].map((g) => [g.made, g.of, ordinary(g)]), [[105, 175, true]], 'the same test over and over in a day is one go');
ok(W.best(him([...half, day('2026-12-30', { PW: [30, 40] })], [...had, putts('2026-12-29', all(3))]), M).kind === 'line' && W.best(him([...half, day('2026-12-30', { PW: [16, 40] })], [...had, putts('2026-12-29', all(4))]), M).kind === 'putt', 'the range or home, whichever went better');

section('the weekly challenge: everyone');
const who = (id, name, n, tests) => ({ id, name, sessions: n == null ? half : [...half, day('2026-12-30', { PW: [n, 40] })], tests: tests || [] });
const table = (list, m = M) => W.table(list, m).map((r) => [r.who.name, r.place, r.go && (r.go.few ? 'few' : r.go.score)]);
const fam = [who('a', 'Dad', 20), who('b', 'M2', null), who('c', 'M3', 25)];
eq(table(fam), [['M3', 1, W.best(fam[2], M).score], ['Dad', 2, 50], ['M2', null, null]], 'best first, and who hasn’t been');
eq(table([who('a', 'Dad', 20), { ...who('b', 'M2', null), sessions: [...half, day('2026-12-30', { PW: [5, 9] })] }, who('c', 'M3', 20)]), [['Dad', 1, 50], ['M3', 1, 50], ['M2', null, 'few']], 'a tie shares the lead; too few balls is no place');
eq([W.names(W.leaders(W.table([who('a', 'Dad', 20), who('c', 'M3', 20)], M))), W.leaders(W.table([who('a', 'Dad', null)], M)).length], ['Dad and M3', 0], 'who’s ahead, by name');
// the weeks before: Dec 28 (M3), Jan 4 (nobody), Jan 11 (both)
const later = [{ ...fam[0], sessions: [...fam[0].sessions, day('2027-01-13', { PW: [40, 40] }, 'solid')] }, fam[1], { ...fam[2], sessions: [...fam[2].sessions, day('2027-01-14', { PW: [40, 40] }, 'solid')] }];
const P = W.past(later, '2027-01-18');
eq([P.year, P.weeks.map((x) => [x.monday, x.kind.id, W.scores(x.rows)]), P.won], ['2027', [['2027-01-11', 'solid', `Dad ${W.best(later[0], wk3).score}, M3 ${W.best(later[2], wk3).score}`], ['2026-12-28', 'line', `M3 ${W.best(fam[2], M).score}, Dad 50`]], { a: 1, b: 0, c: 2 }], 'the weeks before, newest first, without the one nobody had a go in; a tie counts for both');
eq([W.past(fam, M).weeks.length, W.past(fam, '2027-01-04').weeks.length], [0, 1], 'none before the first');
eq([W.back('2027-01-18'), W.back('2027-12-27').length, W.back('2027-12-20').length, W.back(M).length], [['2027-01-11', '2027-01-04', '2026-12-28'], 1, 51, 0], 'the weeks it looks back over: this year’s, and always the last');
eq(W.past(later, '2027-01-18', W.back('2027-01-18').map((m) => W.table(later, m))), P, 'the same a few at a time');
const PY = W.past([{ ...fam[0], sessions: [...half, day('2027-12-22', { PW: [30, 40] })] }], '2027-12-27');
eq([PY.year, PY.weeks.map((x) => x.monday), PY.won], ['2028', ['2027-12-20'], { a: 0 }], 'the weeks won start again with the year, and last week’s still there');

section('the weekly challenge: what it takes');
const a0 = W.aim(who('b', 'M2', null), M, 80), hit = (n) => W.best(who('b', 'M2', n), M).score;
eq([a0.kind, a0.of, a0.usual], ['line', 40, 20], 'his usual, over as many balls as he usually has');
ok(hit(a0.need) > 80 && hit(a0.need - 1) <= 80, 'and how many it takes to beat a score, to the ball', [a0, hit(a0.need), hit(a0.need - 1)]);
eq([W.aim(who('b', 'M2', null), M, 99).need, W.aim(who('b', 'M2', null), M, null).need, W.aim(him([]), M, 50)], [null, null, null], 'none beats a 99; nobody to beat; nothing to go by');
eq([W.aim(him([], had), M, 60)].map((x) => [x.kind, x.of, x.usual, x.need > 21]), [['putt', 35, 21, true]], 'someone who only does the tests has his in putts');

section('the weekly challenge: in words');
const g = (o) => W.says({ kind: 'line', made: 52, of: 88, usual: 44, score: 90, ...o });
eq([g({}), g({ kind: 'number' }), g({ kind: 'solid' }), g({ kind: 'putt', made: 24, of: 35, usual: 20 }), g({ kind: 'chip', made: 9, of: 20, usual: 7 }), g({ usual: null }), g({ few: true, of: 12 }), g({ few: true, of: 1 }), W.says(null)],
  ['52 of 88 on line, usually 44', '52 of 88 on the number, usually 44', '52 of 88 solid, usually 44', '24 of 35 putts made, usually 20', '9 of 20 chips within 5 ft, usually 7', '52 of 88 on line. No usual to go by yet, so it counts as 50', 'Only 12 shots to go by: it takes 20', 'Only 1 shot to go by: it takes 20', 'Not yet'], 'under each name');
const aimSays = (list, id, m = M) => W.aimSays(list, W.table(list, m), m, id);
eq([aimSays(fam, 'c'), aimSays([fam[1], who('a', 'Dad', null)], 'b')], ['', 'You usually have 20 of 40 on line.'], 'nothing for the one who leads; his usual when nobody’s been');
ok(/^You usually have 20 of 40 on line\. About \d\d would take the lead\.$/.test(aimSays(fam, 'b')) && /^About \d\d of 40 on line would take the lead\.$/.test(aimSays(fam, 'a')), 'and what it would take, before he’s been and after', [aimSays(fam, 'b'), aimSays(fam, 'a')]);
eq([aimSays([him([])], 'x'), aimSays(fam, 'nobody')], ['There’s no usual to go by for you yet, so your first go counts as 50.', ''], 'with nothing to go by; for nobody we know');
eq([W.lastSays(W.past(fam, wk2), wk2), W.lastSays(P, '2027-01-18'), W.lastSays(W.past(fam, wk3), wk3)], [`M3 won last week with ${W.best(fam[2], M).score}.`, `Dad and M3 shared last week with ${W.best(later[0], wk3).score}.`, ''], 'last week, won, shared or missed');
eq([W.wonSays(later, P), W.wonSays(fam, W.past(fam, M))], ['Weeks won in 2027: M3 2, Dad 1, M2 0.', ''], 'the weeks won, most first; nothing before anybody has');
// someone on a page of his own: no lead to take, nobody to beat, and no name on his own score
const solo = W.past([fam[2]], wk2), own = W.best(fam[2], M).score;
eq([aimSays([fam[1]], 'b'), aimSays([fam[2]], 'c'), aimSays([him([])], 'x')], ['You usually have 20 of 40 on line. More than that scores over 50.', '', 'There’s no usual to go by for you yet, so your first go counts as 50.'], 'on his own: his usual is what to beat, until he’s been');
eq([W.lastSays(solo, wk2), W.wonSays([fam[2]], solo), solo.weeks.map((x) => W.scores(x.rows))], [`You scored ${own} last week.`, '', [`You scored ${own}`]], 'and his last week, and the ones before, without his name');
const line = 'This week’s golf challenge: Keep it on line (how many of your solid shots finish within 10 yds of the line, compared with your usual). ';
eq([W.text(W.table(fam, M), M, 'Until Sunday, Jan 3'), W.text(W.table([fam[1]], M), M, 'Until Sunday, Jan 3'), W.text(W.table([fam[0], fam[1], { ...fam[1], id: 'c', name: 'M3' }], M), M, 'Until Sunday, Jan 3')],
  [`${line}M3 ${W.best(fam[2], M).score}, Dad 50. M2 hasn’t been yet. Until Sunday, Jan 3.`, `${line}Nobody’s been yet. Until Sunday, Jan 3.`, `${line}Dad 50. M2 and M3 haven’t been yet. Until Sunday, Jan 3.`], 'for a text to the family');

section('the weekly challenge: with everybody he plays with');
{
  // Ray went in the same weeks as the family, and better: joined in the second one, he's in it from then on
  const late = (n, date, more = {}) => ({ id: 'u-ray', name: 'Ray', sessions: [...half, day('2026-12-30', { PW: [n, 40] }), day(date, { PW: [38, 40] }, 'solid')], tests: [], ...more });
  const ray = late(40, '2027-01-12'), on = { ...ray, from: '2027-01-04' }, now = '2027-01-18', was = W.past(later, now), P1 = W.past([...later, on], now), who2 = (P0, i) => W.names(W.leaders(P0.weeks[i].rows));
  eq([W.table([...fam, ray], M)[0].who.name, W.table([...fam, on], M).map((r) => r.who.name), W.table([...fam, on], '2027-01-04').length], ['Ray', ['M3', 'Dad', 'M2'], 4], 'somebody who joins is in it from the week he joined');
  eq([who2(P1, 1), W.scores(P1.weeks[1].rows), P1.won.c, P1.weeks[0].rows.length, P1.since], [who2(was, 1), W.scores(was.weeks[1].rows), was.won.c - (W.best(ray, wk3).score > was.weeks[0].rows[0].go.score ? 1 : 0), 4, null], 'so the weeks before it are won by who won them');
  // his own page works his weeks out, putts and all, and the others' read them
  const his = { id: 'u-ray', name: 'Ray', sessions: [...half, day('2026-12-30', { PW: [21, 40] }), day('2027-01-05', { PW: [9, 12] }, 'number')], tests: [...had, putts('2027-01-13', all(4))] };
  const sent = W.weeksOf(his, now), back = W.readWeeks(JSON.parse(JSON.stringify(sent)));
  eq([sent.map((x) => [x.length, ...x.slice(0, 2)]), sent[1]], [[[6, '2027-01-11', 'putt'], [3, '2027-01-04', 'number'], [6, '2026-12-28', 'line']], ['2027-01-04', 'number', W.best(his, wk2).of]], 'a week goes as what it was at and how it went, with nothing about the shots or the putts');
  const seen = (list) => W.back(now).concat(now).map((m) => W.table(list, m).map((r) => [r.who.name, r.place, r.go && [r.go.kind, r.go.made, r.go.of, r.go.score, r.go.usual, !!r.go.few], W.says(r.go)]));
  eq(seen([...later, { id: 'u-ray', name: 'Ray', sessions: [], tests: [], weeks: back }]), seen([...later, his]), 'the others’ pages show just what his own does');
  eq([W.past([...later, { ...his, sessions: [], tests: [], weeks: back }], now).won, W.lastSays(W.past([...later, { ...his, weeks: back }], now), now)], [W.past([...later, his], now).won, W.lastSays(W.past([...later, his], now), now)], 'and the same weeks won');
  eq([W.weeksOf({ ...his, from: '2027-01-11' }, now).map((x) => x[0]), W.weeksOf(him([]), now), W.weeksOf(his, M).map((x) => x[0])], [['2027-01-11'], [], [M]], 'only the weeks since he joined; none with nothing in them');
  // written by somebody else's page
  const fine = ['2027-01-04', 'number', 20, 40, 60, 18], bad = [null, 5, 'x', [], ['2027-01-05', 'number', 20, 40, 60, 18], ['2026-12-21', 'solid', 20, 40, 60, 18], ['2027-01-04', 'line', 20, 40, 60, 18], ['2027-01-04', 'constructor', 20, 40, 60, 18], ['2027-01-04', 'number', 41, 40, 60, 18], ['2027-01-04', 'number', 20, 40, 100, 18], ['2027-01-04', 'number', 20, 40, 0, 18],
    ['2027-01-04', 'number', 20, 40, '60', 18], ['2027-01-04', 'number', 20.5, 40, 60, 18], ['2027-01-04', 'number', 9, 12, 60, 4], ['2027-01-04', 'number', 20, 40, 60], ['2027-01-04', 'number', 20], ['2027-01-04', 'number', 0], ['2027-01-04', 'number', 20, 40, 60, 99], ['2027-01-04', 'number', -1, 40, 60, 18], ['<b>2027-01-04</b>', 'number', 20, 40, 60, 18]];
  eq([bad.map((x) => Object.keys(W.readWeeks([x])).length).join(''), W.readWeeks([fine, [...fine.slice(0, 4), 99, 18]]), [null, 'x', {}, undefined].map(W.readWeeks)], [bad.map(() => 0).join(''), { '2027-01-04': { kind: 'number', made: 20, of: 40, score: 60, usual: 18 } }, [{}, {}, {}, {}]], 'nothing that can’t be is read, and a week only once');
  // on Ray's own page: by himself till he joined, and in it with the others from then on
  const page = [his, { ...fam[2], from: '2027-01-11' }, { ...later[0], from: '2027-01-11' }], P2 = W.past(page, now);
  eq([P2.weeks.map((x) => W.scores(x.rows)), P2.won['u-ray'] + P2.won.a + P2.won.c, P2.since], [[W.scores(W.table([his, later[0]], wk3)), `You scored ${W.best(his, M).score}`], 1, '2027-01-11'], 'a week he had to himself stays as it was, and is nobody’s to win');
  ok(/^Weeks won since Jan 11: (Ray|Dad) 1, /.test(W.wonSays(page, P2)) && W.wonSays(page, W.past(page, '2027-01-11')) === '', 'so the weeks won are since they’ve played together', [W.wonSays(page, P2), W.wonSays(page, W.past(page, '2027-01-11'))]);
  const crowd = [...later, on, ...['Sue', 'Bo', 'Al'].map((n) => ({ id: n, name: n, sessions: [], tests: [] }))];
  ok(W.MOST === 4 && /^Weeks won in 2027: M3 \d, (Dad|Ray) \d(, (Dad|Ray) \d)?\.$/.test(W.wonSays(crowd, W.past(crowd, now))), 'with a crowd of them, only who’s won any', W.wonSays(crowd, W.past(crowd, now)));
}

section('the weekly challenge: the family’s own days, and a fair contest');
// Their real days up to Dec 6, 2026: what counted is what each session's own page says, and every score's in reason.
const file = (id) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', id + '_golf_data.json'), 'utf8'));
const real = [['dad', 'Dad'], ['matthew', 'M2'], ['brother', 'M3']].map(([id, name]) => { const f = file(id); return { id, name, sessions: f.sessions.filter((s) => s.date <= '2026-12-06'), tests: SG.merge(f.short_game_tests, []) }; }), wrong = [];
let days = 0;
['2026-10-26', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'].forEach((m) => W.table(real, m).forEach((r) => {
  if (!r.go || r.go.few || r.go.kind === 'number') return;
  const s = r.who.sessions.filter((x) => x.date === r.go.date), N = C.sessionNumbers(s)[r.go.kind];
  days++;
  if (N.n !== r.go.made || N.of !== r.go.of || !(r.go.score >= 1 && r.go.score <= 99) || /undefined|NaN|null/.test(W.says(r.go))) wrong.push([m, r.who.name, r.go, N]);
}));
eq([days >= 4, wrong], [true, []], `${days} real days: the counts are the ones their own pages show`);
// A good golfer, a middling one and a poor one, all hitting as they usually do: each should win about a week in three.
let seed = 20261228;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const G = [['good', 0.8, 60], ['middling', 0.55, 90], ['poor', 0.3, 40]], CL = [['PW', 0.15], ['8i', 0], ['6i', -0.05], ['5hy', -0.15]], won = { good: 0, middling: 0, poor: 0 }, sum = { good: 0, middling: 0, poor: 0 }, N = 300;
const trip = (date, p, n) => day(date, Object.fromEntries(CL.map(([c, d]) => [c, [Array.from({ length: n / 4 }, () => rnd() < Math.min(0.97, p + d)).filter(Boolean).length, n / 4]])));
for (let i = 0; i < N; i++) {
  const rows = W.table(G.map(([id, p, n]) => ({ id, name: id, tests: [], sessions: [...LAST.map((d) => trip(d, p, n)), trip('2026-12-30', p, n)] })), M), top = W.leaders(rows);
  top.forEach((r) => { won[r.who.id] += 1 / top.length; });
  rows.forEach((r) => { sum[r.who.id] += r.go.score / N; });
}
ok(Object.values(won).every((n) => n / N > 0.26 && n / N < 0.41) && Object.values(sum).every((v) => v > 45 && v < 55), `${N} weeks of a good golfer, a middling one and a poor one: each wins about a third, and averages about 50`, [won, sum]);

section('the weekly challenge: on the page');
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8'), part = app.slice(app.indexOf('  // ----- Home: this week\'s challenge'), app.indexOf('  // ----- Parts that fold -----'));
ok(part.length > 2000 && !/saveJSON|saveLocal|localStorage|syncSessions/.test(part), 'nothing about it is saved: it’s worked out from the data files');
const share = app.slice(app.indexOf("    'wk-text'() {"), app.indexOf("    'sg-open'(b) {"));
ok(/, window\.location\.origin \+ window\.location\.pathname\);/.test(share) && !/shareLink|location\.href|ghToken|hash/.test(share), 'a text about it has the site’s plain address, never a setup link’s key');
ok(/tests: SG \? SG\.merge\(file\.short_game_tests, lo\.tests, lo\.testsGone\) : \[\]/.test(app), 'the others’ putting and chipping tests come with their data');
