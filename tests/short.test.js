// Tests for the short-game tests (js/short.js): scoring putts and chips, setting them against the
// last ones and against what golfers do on the course, goals about them, and keeping them in the
// data file. Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { eq, ok, section, C } = global.T;
const S = require('../js/short.js');
const G = require('../js/goals.js');
const TIPS = require('../js/tips.js');

section('short game: the tests');

// Made-up tests: putts from 3 to 9 ft, or chips from 5 to 20 yds (null: that spot wasn't done)
let id = 0;
const make = (test, spots) => (date, list, o = {}) => ({ id: `${test}-${date}-${++id}`, test, date, time: '10:00', where: test === 'putt' ? 'mat' : 'lawn',
  got: Object.fromEntries(list.map((n, i) => [spots[i], n]).filter((x) => x[1] != null)), ...o });
const putt = make('putt', S.TESTS.putt.spots), chip = make('chip', S.TESTS.chip.spots);
const band = (kind, i = 0) => S.TESTS[kind].bands[i];
const bandsOf = (t) => S.score(t).bands.map((b) => (b.full ? `${b.made}/${b.of} ${Math.round(b.pct)}%` : `${b.n} spots`));

eq([S.TESTS.putt.spots.length * S.BALLS, S.TESTS.chip.spots.length * S.BALLS], [35, 20], '35 putts and 20 chips');
S.KINDS.forEach((k) => S.TESTS[k].bands.forEach((b) => {
  ok(b.spots.every((s) => S.TESTS[k].spots.indexOf(s) >= 0) && b.spots.length * S.BALLS === 20, `${k}, ${b.name}: 20 balls, from spots the test has`);
  ok(b.norms.length >= 3 && b.norms.every((r, i) => r.pct > 0 && r.pct < 100 && (!i || r.pct < b.norms[i - 1].pct)), `${k}, ${b.name}: averages from the best golfer down`);
}));
{
  // the averages as published: Shot Scope's chart by handicap (MyGolfSpy), and for tour players the
  // PGA Tour's rates from 3 to 9 ft (GOLF.com), averaged over the band's spots
  const of = (i) => Object.fromEntries(band('putt', i).norms.map((r) => [r.who, r.pct])), tour = { 3: 99.4, 4: 91.43, 5: 80.72, 6: 70.21, 7: 60.6, 8: 52.86, 9: 46.38 };
  eq([of(0)['15 handicap'], of(0).Scratch, of(0)['25 handicap']], [59, 76, 48], 'from 3 to 6 ft: a 15 handicap holes 59%, a scratch golfer 76% and a 25 handicap 48%');
  eq([of(1)['15 handicap'], of(1).Scratch, of(1)['25 handicap']], [36, 49, 30], 'from 6 to 9 ft: 36, 49 and 30%');
  [0, 1].forEach((i) => eq(of(i)['Tour player'], Math.round(band('putt', i).spots.reduce((n, s) => n + tour[s], 0) / 4), `a tour player from ${band('putt', i).name}`));
  eq(band('chip').norms.map((r) => [r.who, r.pct]), [['5 handicap', 45], ['15 handicap', 37], ['25 handicap', 31]], 'chips within 5 ft');
}

section('short game: scoring');

const A = putt('2026-12-06', [5, 4, 3, 0, 1, 1, 1]), B = putt('2026-12-13', [5, 4, 3, 1, 2, 2, 3]);
eq(bandsOf(A), ['12/20 60%', '3/20 15%'], 'two scores, with 6 ft in both');
eq([S.score(A).made, S.score(A).of], [15, 35], 'and every ball');
eq(bandsOf(putt('2026-12-06', [5, 4, 3])), ['3 spots', '0 spots'], 'no score for a band that isn’t finished');
eq(bandsOf(putt('2026-12-06', [5, 4, 3, 2])), ['14/20 70%', '1 spots'], 'one of the two, short of room');
eq(S.tally({ 3: 0, 4: 0 }, [3, 4]).pct, 0, 'none in is a score too');
eq(S.tally({}, [3, 4]).pct, null, 'nothing marked isn’t');
eq(S.line(B), '13 of 20 from 3 to 6 ft and 8 of 20 from 6 to 9 ft', 'in words');
eq(S.line(putt('2026-12-06', [5, 4, 3])), '12 of 15 from 3, 4 and 5 ft', 'the first three spots');
eq(S.line(putt('2026-12-06', [5, 4, 3, 2, 1])), '14 of 20 from 3 to 6 ft and 1 of 5 from 7 ft', 'one band and a spot of the next');
eq(S.line(putt('2026-12-06', [null, null, null, null, 2, 1, 1])), '4 of 15 from 7, 8 and 9 ft', 'only the long ones');
eq(S.line(chip('2026-12-06', [4, 2, 1, 1])), '8 of 20 chips within 5 ft', 'chips');
eq(S.line(chip('2026-12-06', [4, 2])), '6 of 10 chips within 5 ft, from 5 and 10 yds', 'chips in a small yard');

section('short game: against the course');

const said = (t) => S.score(t).bands.map((b) => S.says(t, b)).filter(Boolean);
eq(said(B), ['13 of 20 from 3 to 6 ft matches a 10 handicap’s average on the course (65%). Next up: 14 of 20, a 5 handicap’s average (67%).',
  '8 of 20 from 6 to 9 ft beats a 10 handicap’s average on the course (39%). Next up: 9 of 20, a 5 handicap’s average (44%).'], 'whose average he’s reached, and the next');
eq(said(putt('2026-12-06', [3, 2, 1, 1])), ['7 of 20 from 3 to 6 ft. The first to aim for: 10 of 20, a 25 handicap’s average on the course (48%).'], 'under them all: the first one to aim for');
eq(said(putt('2026-12-06', [5, 5, 5, 5])), ['20 of 20 from 3 to 6 ft beats a tour player’s average on the course (85%).'], 'over them all: nothing next');
eq(said(putt('2026-12-06', [5, 5, 4, 2])), ['16 of 20 from 3 to 6 ft beats a scratch golfer’s average on the course (76%). Next up: 17 of 20, a tour player’s average (85%).'], 'a scratch golfer, then the tour');
eq(said(putt('2026-12-06', [5, 4, 3])), [], 'nothing to say about a band that isn’t finished');
eq(said(chip('2026-12-06', [4, 2, 1, 1])), ['8 of 20 chips within 5 ft beats a 15 handicap’s average on the course (37%). Next up: 9 of 20, a 5 handicap’s average (45%).'], 'chips');
// every score there can be reads as a sentence, and its next step is one ball or more away
S.KINDS.forEach((k) => S.TESTS[k].bands.forEach((b) => {
  let wrong = 0;
  for (let n = 0; n <= 20; n++) {
    const t = S.tally(Object.fromEntries(b.spots.map((s, i) => [s, Math.max(0, Math.min(5, n - 5 * i))])), b.spots), to = S.next(b, t), at = S.reached(b, t), w = S.says({ test: k }, Object.assign({ band: b }, t));
    if (t.made !== n || (to && (to.need <= n || 100 * to.need / 20 < to.pct || 100 * (to.need - 1) / 20 >= to.pct)) || (!to && !at) || (at && at.pct > t.pct) || /undefined|null|NaN|  /.test(w) || !/^\d+ of 20 .*\.$/.test(w)) wrong++;
  }
  eq(wrong, 0, `${k}, ${b.name}: 0 to 20, each with the right golfer beaten and the right number next`);
}));

section('short game: against the last one');

const D = putt('2026-12-20', [5, 5, 4, 4, 3, 3, 2]), green = putt('2026-12-20', [4, 3, 2, 1, 1, 0, 0], { where: 'green', time: '15:00' }), all = [A, B, D, green];
const ch = (t, i = 0, list = all) => { const c = S.change(list, t, band(t.test, i)); return c && [c.was.id, c.d, c.of, c.sig]; };
eq(ch(A), null, 'the first has nothing before it');
eq(ch(B), [A.id, 1, 20, false], 'one more of 20 is luck');
eq(ch(B, 1), [A.id, 5, 20, true], 'five more, up from 3, isn’t');
eq(ch(D, 1), [B.id, 4, 20, false], 'against the last one, not the first');
eq(ch(green), null, 'a green isn’t set against a mat');
eq(ch(putt('2026-12-27', [5, 5, 5]), 0, all.concat({ ...putt('2026-12-27', [5, 5, 5]), id: 'x' })), null, 'one not in the list has none');
{
  const short = putt('2026-12-27', [5, 5, 5]), c = S.change(all.concat(short), short, band('putt'));
  eq([c.was.id, c.d, c.of, c.same], [D.id, 1, 15, false], 'over the spots both have, when one was cut short');
  const long = putt('2026-12-28', [null, null, null, null, 2, 1, 1]), e = S.change(all.concat(short, long), long, band('putt', 1));
  eq([e.was.id, e.of], [D.id, 15], 'back past a test with none of its spots');
}
{
  // luck: with 20 balls at the same true rate, a change is called real about 1 time in 10
  let seed = 7, calls = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, five = (p) => Array.from({ length: 5 }, rnd).filter((x) => x < p).length;
  for (let i = 0; i < 2000; i++) { const a = putt('2026-01-01', [0, 0, 0, 0].map(() => five(0.6))), b = putt('2026-01-02', [0, 0, 0, 0].map(() => five(0.6))); if (S.change([a, b], b, band('putt')).sig) calls++; }
  ok(calls > 100 && calls < 260, 'a change with nothing behind it is called one about 1 time in 10', calls / 2000);
}
eq(S.lately([A, B], B, band('putt')), null, 'two tests aren’t enough to take together');
eq(S.lately(all, D, band('putt')), { made: 43, of: 60, pct: 100 * 43 / 60, n: 3 }, 'three on the mat are, and the green isn’t one of them');
eq([S.best(all, 'putt', band('putt')).t.id, S.best(all, 'putt', band('putt'), 'green').t.id, S.best(all, 'chip', band('chip'))], [D.id, green.id, null], 'his best, anywhere or in one kind of place');
eq(S.best([B, { ...B, id: 'later', date: '2026-12-25' }], 'putt', band('putt')).t.id, B.id, 'a tie is the first time he did it');

section('short game: goals');

const me = (tests) => ({ sessions: [], tests, names: (c) => c, rounds: () => [], hcp: () => null, today: '2026-12-27' });
const read = (t) => { const m = G.read(t); return m && m.kind === 'short' ? `${m.test} ${m.spots.join(' ')}: ${Math.round(m.pct)}%` : m && m.kind; };
[
  ['Hole 15 of 20 from 3 to 6 ft', 'putt 3 4 5 6: 75%'],
  ['Hole 15 of 20 putts from 3 to 6 ft', 'putt 3 4 5 6: 75%'],
  ['Make 80% of my putts from 3-6 feet', 'putt 3 4 5 6: 80%'],
  ['Make 70% of putts inside 6 ft', 'putt 3 4 5 6: 70%'],
  ['Make 8 of 10 from 5 ft', 'putt 5: 80%'],
  ['Make eight out of ten five-footers', 'putt 5: 80%'],
  ['Make 90% of my 3 foot putts', 'putt 3: 90%'],
  ['Get 10 of 20 chips within 5 ft', 'chip 5 10 15 20: 50%'],
  ['Chip 8 of 10 within 5 feet', 'chip 5 10 15 20: 80%'],
  // spots the tests don't have, and goals that aren't a share
  ['Make 5 of 10 from 10 ft', null], ['Make 6 of 10 from 3 to 12 ft', null], ['Get 8 of 10 chips within 6 ft', null], ['Make 10 putts in a row from 3 ft', null],
  ['Make all my 3 footers', null], ['Hole a 20 foot putt', null], ['Better chipping', null], ['Get up and down 5 of 10', null],
  // and what was read before still is
  ['Under 36 putts', 'putts'], ['No three-putts', 'three'], ['Finish 8 of 10 within 10 yds of the line', 'line'], ['Hit 9 out of 10 solid', 'solid'], ['Make a birdie', 'made'], ['Hit 8 of 14 fairways', 'hits']
].forEach(([t, want]) => eq(read(t), want, `“${t}”`));
const goal = (text, added, tests) => { const r = G.check({ text, added }, G.read(text), me(tests)); return (r.state ? r.state + ': ' : '') + r.line; };
eq(goal('Hole 18 of 20 from 3 to 6 ft', '2026-12-01', [A, B]), 'Last test, Dec 13: 13 of 20 from 3 to 6 ft', 'how the last test went');
eq(goal('Hole 13 of 20 from 3 to 6 ft', '2026-12-01', [A, B]), 'done: 13 of 20 from 3 to 6 ft on Dec 13', 'reached');
eq(goal('Hole 13 of 20 from 3 to 6 ft', '2026-12-14', [A, B]), 'wait: No putting test since you set it. Before that: 13 of 20 from 3 to 6 ft, Dec 13', 'only tests since he set it');
eq(goal('Hole 13 of 20 from 3 to 6 ft', '2026-12-14', []), 'wait: No putting test yet: it’s under Practice, Short game', 'where to find it');
eq(goal('Make 8 of 10 from 5 ft', '2026-12-10', [A, B]), 'wait: 3 of 5 from 5 ft on Dec 13. One more test makes it 10 balls', 'one spot takes two tests');
eq(goal('Make 8 of 10 from 5 ft', '2026-12-01', [A, B]), 'Your last 2 tests: 6 of 10 from 5 ft', 'both of them');
eq(goal('Make 5 of 10 from 5 ft', '2026-12-01', [A, B]), 'done: 6 of 10 from 5 ft, your last 2 tests', 'both, reached');
eq(goal('Get 10 of 20 chips within 5 ft', '2026-12-01', [B, chip('2026-12-20', [4, 2, 1, 1])]), 'Last test, Dec 20: 8 of 20 within 5 ft', 'chips');
eq(G.check({ text: 'x' }, G.read('Get 10 of 20 chips within 5 ft'), me([])).go, { tab: 'tips', at: 'short', test: 'chip' }, 'and it opens the test it’s about');
eq(['Hole 15 of 20 from 3 to 6 ft', 'Make 8 of 10 from 5 ft', 'Get 10 of 20 chips within 5 ft'].map((t) => G.what(G.read(t), (c) => c)), [
  'how many of your putts from 3 to 6 ft dropped in your last putting test (goal 75%)', 'how many of your putts from 5 ft dropped in your last 2 putting tests (goal 80%)',
  'how many of your chips stopped within 5 ft in your last chipping test (goal 50%)'], 'what each is measured by');
{
  const day = { id: 'd', date: '2026-12-01', device: 'Toptracer Range', shots: [{ id: 'd-1', time: '10:00', club: '7i', carry_yds: 120, total_yds: 125, ball_speed_mph: 90, launch_deg: 20, apex_ft: 60, landing_deg: 40, curve_ft: 0, offline_ft: 0 }] };
  const with1 = (tests, goals) => G.ideas(Object.assign(me(tests), { sessions: [day] }), goals || []).filter((t) => /putts|chips/.test(t));
  eq(with1([A, B]), ['Hole 14 of 20 putts from 3 to 6 ft'], 'the next step up from his last putting test');
  eq(with1([putt('2026-12-06', [5, 5, 5, 5]), chip('2026-12-20', [4, 2, 1, 1])]), ['Get 9 of 20 chips within 5 ft'], 'or his chips, when his putting beats them all');
  eq([with1([]), with1([A], [{ text: 'Make 8 of 10 from 5 ft', done: false }])], [[], []], 'none before a test, or with one set already');
  with1([A, B]).concat(with1([chip('2026-12-20', [4, 2, 1, 1])])).forEach((t) => ok(/^(putt|chip) /.test(read(t)), `“${t}” is one the tracker can check`));
}

section('short game: in the data file');

eq([A, chip('2026-12-06', [4, 2]), putt('2026-12-06', [0])].map(S.trouble), ['', '', ''], 'good tests');
[[null, 'needs an id'], [{ ...A, id: '' }, 'needs an id'], [{ ...A, test: 'bunker' }, 'needs its test: putt or chip'], [{ ...A, test: 'toString' }, 'needs its test: putt or chip'], [{ ...A, date: 'Dec 6' }, 'needs a date, YYYY-MM-DD'],
  [{ ...A, time: '25:00' }, 'has a time that isn’t HH:MM'], [{ ...A, where: 'lawn' }, 'needs where it was: mat or green'], [{ ...A, got: {} }, 'needs got, how many counted from each spot'], [{ ...A, got: [5, 4] }, 'needs got, how many counted from each spot'],
  [{ ...A, got: { 10: 1 } }, 'has a spot that isn’t 3, 4, 5, 6, 7, 8, 9 ft (10)'], [{ ...A, got: { 3: 6 } }, 'needs 0 to 5 from 3 ft'], [{ ...A, got: { 3: 2.5 } }, 'needs 0 to 5 from 3 ft'], [{ ...A, got: { 3: '5' } }, 'needs 0 to 5 from 3 ft']
].forEach(([t, want]) => eq(S.trouble(t), want, `trouble: ${want}`));
eq(S.merge([B, green], [A, B, D, { id: 'bad' }]).map((t) => t.id), [A.id, B.id, D.id, green.id], 'the file’s and the phone’s together, each once, in time order, without a broken one');
eq(S.merge([A, B], [D], [B.id]).map((t) => t.id), [A.id, D.id], 'less the ones deleted');
{
  const file = { player: { name: 'X' }, personal_goals: [], sessions: [] }, one = S.put(file, [B], []);
  eq(Object.keys(one), ['player', 'personal_goals', 'short_game_tests', 'sessions'], 'before the sessions, so they’re easy to find');
  ok(!file.short_game_tests, 'as a new file, the old one left alone');
  const two = S.put(one, [A, D], [B.id]);
  eq(two.short_game_tests.map((t) => t.id), [A.id, D.id], 'added and deleted at once');
  eq(Object.keys(two), Object.keys(one), 'where they were');
  eq([S.put(two, [A], []), S.put(two, [], ['nobody']), S.put(file, [], [])], [null, null, null], 'nothing to save when nothing changes');
  eq(S.put(two, [], [A.id, D.id]).short_game_tests, [], 'the last one deleted');
  const many = Array.from({ length: S.KEEP + 3 }, (_, i) => ({ ...A, id: 'n' + i, date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10) }));
  eq([S.put(file, many, []).short_game_tests.length, S.put(file, many, []).short_game_tests[0].id], [S.KEEP, 'n3'], `the last ${S.KEEP} are kept`);
  eq(JSON.parse(JSON.stringify(one)).short_game_tests, [B], 'as he did it, through the file and back');
}
{
  // the data check, as it runs on a file
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'short-')), f = path.join(dir, 'x.json');
  const run = (tests) => {
    fs.writeFileSync(f, JSON.stringify({ player: { name: 'X' }, clubs: {}, personal_goals: [], short_game_tests: tests, sessions: [] }));
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'check-data.js'), f], { encoding: 'utf8' });
    return [r.status, (r.stdout + r.stderr).replace(/\s+/g, ' ').trim()];
  };
  const fine = run([A, B]), twice = run([A, { ...A }]), high = run([{ ...A, got: { 3: 9 } }]), none = run('none');
  ok(fine[0] === 0 && /, 2 short-game tests$/.test(fine[1]), 'the data check takes them', fine);
  ok(twice[0] === 1 && twice[1].indexOf(`short-game test ${A.id}: duplicate id`) >= 0, 'and finds one saved twice', twice);
  ok(high[0] === 1 && high[1].indexOf(`short-game test ${A.id}: needs 0 to 5 from 3 ft`) >= 0, 'and one that can’t be right', high);
  ok(none[0] === 1 && /"short_game_tests" must be an array/.test(none[1]), 'and a list that isn’t one', none);
  fs.unlinkSync(f); fs.rmdirSync(dir);
}
// each player with drills has one for putting and one for chipping, for the cards to send him to
Object.keys(TIPS).forEach((p) => {
  const f = TIPS[p].focus.find((x) => x.id === 'short'), names = (re) => f.drills.filter((d) => re.test(d.search || d.name)).length;
  ok(f && names(/putt/i) && names(/chip|up.and.down/i), `${p}: a putting drill and a chipping one`);
});
