// Tests for the Game's rounds as his account keeps them, and a course's records (js/records.js). Loaded by
// tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { eq, ok, section } = global.T;
const R = require('../js/records.js');
const GROUP = require('../js/group.js');
const COURSES = require('../js/courses.js');
const PEOPLE = require('./people.js');
const { FRONT, BACK, ALL, par, round, listed: was } = require('./sims.js');

const H = COURSES.get('harding-park');
const on = (date, o) => Object.assign({ date, time: '19:30' }, o);

section('the Game’s rounds: what’s kept');
{
  const r = R.keep(round(FRONT, [5, 4, 4, 6, 5, 4, 5, 3, 6], { 1: 231.6, 4: 250.7, 3: 14.2, 8: 41.5 }), on('2027-01-02', { with: ['Leo', 'Nate'] }));
  eq(r, { id: '2027-01-02-2n9c', date: '2027-01-02', time: '19:30', course: 'harding-park', tee: 'white', holes: FRONT, scores: [5, 4, 4, 6, 5, 4, 5, 3, 6], par: 36, how: ['live'], drives: { 1: 232, 4: 251 }, pins: { 3: 14, 8: 42 }, with: ['Leo', 'Nate'] }, 'a front nine with real balls');
  eq([R.strokes(r), R.toPar(r), R.done(r), R.real(r), R.label(r), R.best(r)], [42, 6, true, true, 'Front 9', { drive: [4, 251], pin: [3, 14] }], 'and what it came to');
  ok(JSON.stringify(r).length < 330, 'in a few hundred letters', JSON.stringify(r).length);
  eq(JSON.parse(JSON.stringify(r)), r, 'the same through the file and back');
  const all = R.keep(round(ALL, par(ALL), Object.fromEntries(ALL.map((n) => [n, 20 + n]))), on('2027-01-02', {}));
  ok(R.label(all) === '18 holes' && R.toPar(all) === 0 && JSON.stringify(all).length < 480, 'eighteen, with every tee shot good', JSON.stringify(all).length);
  eq('with' in all, false, 'nobody with him, so nothing’s said of it');
}
{
  const a = round(ALL, [5, 4, 4, 6], { 1: 240 }), r = R.keep(a, on('2027-01-02'));
  eq([r.holes.length, r.scores, r.par, R.done(r), R.label(r)], [18, [5, 4, 4, 6], 16, false, '4 of 18 holes'], 'stopped after four');
  eq(R.keep(a, on('2027-01-02', { holes: 2 })).scores, [5, 4], 'only as many as count, in a game where the others weren’t done');
  eq(R.keep(round(ALL, []), on('2027-01-02')), null, 'nothing finished, nothing kept');
  const one = R.keep(round([7], [5], { 7: 260 }), on('2027-01-02'));
  eq([R.label(one), one.holes, one.drives], ['Hole 7', [7], { 7: 260 }], 'one hole by itself');
  eq(R.keep(round([3], [1], { 3: 0 }), on('2027-01-02')).pins, { 3: 0 }, 'a hole in one is 0 ft');
  eq(R.keep(round([3], [2], { 3: 0.3 }), on('2027-01-02')).pins, { 3: 1 }, 'and a tap-in isn’t one');
}
{
  const ways = (kinds, o) => { const r = R.keep(round(FRONT, par(FRONT), { 1: 230, 2: 240, 3: 20, 4: 250 }, Object.assign({ kinds }, o)), on('2027-01-02')); return [r.how, r.swiped || null, !!r.easy, R.real(r)]; };
  eq(ways({}, { kind: 'real', mode: 'swing' }), [['swing'], null, false, false], 'swiped on a phone');
  eq(ways({}, { kind: 'meter', mode: 'meter', easy: true }), [['meter'], null, true, false], 'the meter, with more room for error');
  eq(ways({}, { easy: true }), [['live'], null, false, true], 'easy makes no difference to real balls');
  eq(ways({ 2: 'real', 3: 'meter' }), [['live', 'swing', 'meter'], [2, 3], false, false], 'some of each: which weren’t real balls');
  eq(ways({ 1: 'meter' }, { kind: 'real' }), [['meter', 'swing'], null, false, false], 'neither way with real balls, so there’s nothing to tell apart');
  // another of his phones played it, and this one has only its scores and where his balls went
  const far = round(FRONT, par(FRONT), { 1: 230 });
  far.cards.forEach((c) => c.shots.forEach((s) => { delete s.kind; }));
  eq(R.keep(far, on('2027-01-02')), null, 'one played on another of his phones is kept there, not here');
  far.cards.forEach((c) => { c.shots = []; });
  eq(R.keep(far, on('2027-01-02')).how, ['live'], 'with no shots at all, as it was set up');
}
eq([R.idOf({ started: '2027-01-02', seed: 35 }), R.idOf({ seed: 36 }, '2026-12-01'), R.idOf({ started: 'x' }, '')], ['2027-01-02-z', '2026-12-01-10', '-0'], 'an id from the day it was started and its seed, so everybody’s in a game have the same');

section('the Game’s rounds: the lists from before');
{
  // newest first, as each phone kept them
  const list = [was('2027-01-01', 'Front 9', par(FRONT), { with: ['Leo'], modes: ['live'] }), was('2027-01-01', '4 of 18 holes', [5, 4, 4, 6]), was('2026-12-30', 'Hole 3', [3], { par: 3 }), was('2026-12-30', 'Hole 3', [3], { par: 3 })];
  const got = R.before(list, []);
  eq(got.map((r) => [r.date, R.label(r), r.scores.length, r.how[0], r.with || null]), [['2026-12-30', 'Hole 3', 1, 'swing', null], ['2026-12-30', 'Hole 3', 1, 'swing', null], ['2027-01-01', '4 of 18 holes', 4, 'swing', null], ['2027-01-01', 'Front 9', 9, 'live', ['Leo']]], 'all of them, oldest first');
  eq([new Set(got.map((r) => r.id)).size, got.map(R.trouble).join('')], [4, ''], 'each with an id of its own, even two that are the same');
  eq(R.before(list, []).map((r) => r.id), got.map((r) => r.id), 'and the same ids if it’s done again, so none is there twice');
  const other = R.before([was('2027-01-01', 'Front 9', [6].concat(par(FRONT).slice(1)))], []);
  ok(got.every((r) => r.id !== other[0].id), 'another phone’s from the same day isn’t taken for one of these');
  eq(R.merge(got, other).length, 5, 'so both phones’ are kept');
  eq(got.map((r) => !!(r.drives || r.pins)), [false, false, false, false], 'with no drives, which those lists never had');
  // the round that's still whole on this phone brings its own: one of the two the same, the newest
  const whole = round([3], [3], { 3: 12 }, { seed: 99, started: '2026-12-30' }), with2 = R.before(list, [whole]);
  eq(with2.map((r) => [r.id, r.pins || null]).slice(0, 2), [[got[0].id, null], ['2026-12-30-2r', { 3: 12 }]], 'one still whole brings its tee shots, to one of them only');
  eq(with2.length, 4, 'and none is lost');
  eq(R.before(list, [round(FRONT, [3], { 1: 250 })])[1].pins || null, null, 'a round over other holes isn’t taken for it');
  eq(R.before([was('2026-11-30', '', par(ALL), { holes: 18, par: 72 }), was('2026-11-30', '', par(FRONT)), was('2026-11-30', 'Front 9', []), null, 'x', { date: '2026-11-30' }], []).map(R.label), ['18 holes'], 'what can’t be read is left out');
  eq([R.before(null, []), R.before(undefined), R.before([], null)], [[], [], []], 'no list, nothing');
}

section('the Game’s rounds: in the data file');
const A = R.keep(round(FRONT, [5, 4, 4, 6, 5, 4, 5, 3, 6], { 1: 232, 3: 14 }, { seed: 1, started: '2026-12-28' }), on('2026-12-28'));
const B = R.keep(round(ALL, par(ALL).map((p) => p + 1), { 1: 240, 3: 30 }, { seed: 2, started: '2026-12-30' }), on('2026-12-30'));
const D = R.keep(round(BACK, par(BACK), { 10: 262 }, { seed: 3, started: '2027-01-01', kind: 'real', mode: 'swing' }), on('2027-01-01'));
eq([A, B, D].map(R.trouble), ['', '', ''], 'good rounds');
[[null, 'needs an id'], [{ ...A, id: '' }, 'needs an id'], [{ ...A, id: 7 }, 'needs an id'], [{ ...A, date: 'Dec 28' }, 'needs a date, YYYY-MM-DD'], [{ ...A, time: '7:30' }, 'has a time that isn’t HH:MM'],
  [{ ...A, course: 'Harding Park' }, 'needs its course'], [{ ...A, course: null }, 'needs its course'], [{ ...A, tee: '' }, 'needs its tees'], [{ ...A, holes: [] }, 'needs its holes, each 1 to 18 and only once'], [{ ...A, holes: [1, 1] }, 'needs its holes, each 1 to 18 and only once'],
  [{ ...A, holes: [19] }, 'needs its holes, each 1 to 18 and only once'], [{ ...A, scores: [] }, 'needs a score for each hole he finished, and no more than were picked'], [{ ...A, scores: A.scores.concat(4) }, 'needs a score for each hole he finished, and no more than were picked'],
  [{ ...A, scores: [0].concat(A.scores.slice(1)) }, 'needs a score for each hole he finished, and no more than were picked'], [{ ...A, par: 20 }, 'needs the par of the holes he finished'], [{ ...A, how: ['thrown'] }, 'needs how it was hit: live, swing or meter'], [{ ...A, how: ['toString'] }, 'needs how it was hit: live, swing or meter'],
  [{ ...A, drives: { 10: 250 } }, 'has a drive that isn’t a hole he finished and a distance in yards'], [{ ...A, drives: { 1: 250.5 } }, 'has a drive that isn’t a hole he finished and a distance in yards'], [{ ...A, drives: { 1: 900 } }, 'has a drive that isn’t a hole he finished and a distance in yards'],
  [{ ...A, pins: { 3: -1 } }, 'has a shot at a pin that isn’t a hole he finished and a distance in feet'], [{ ...A, pins: [3] }, 'has a shot at a pin that isn’t a hole he finished and a distance in feet'], [{ ...A, swiped: [12] }, 'has a hole in swiped that he didn’t finish'], [{ ...A, with: [''] }, 'has somebody in with that isn’t a name']
].forEach(([r, want]) => eq(R.trouble(r), want, `trouble: ${want}`));
eq(R.merge([D, A], [A, B, { id: 'bad' }]).map((r) => r.id), [A.id, B.id, D.id], 'the file’s and the phone’s together, each once, oldest first, without a broken one');
eq(R.merge([A, B], [D], [B.id]).map((r) => r.id), [A.id, D.id], 'less the ones deleted');
{
  const less = { ...A }; delete less.drives;
  eq([R.merge([less], [A])[0], R.merge([A], [less])[0]], [A, A], 'of two that are the same round, the one with more in it');
  const early = { ...B, time: '09:00' }, late = { ...B, id: 'z', time: '21:00' }, none = { ...B, id: 'a', time: undefined };
  eq(R.merge([late, early, none], []).map((r) => r.id), ['a', B.id, 'z'], 'a day’s by the time, and one with no time before them');
}
{
  const file = { player: { name: 'X' }, personal_goals: [], sessions: [] }, one = R.put(file, [B], []);
  eq(Object.keys(one), ['player', 'personal_goals', 'game_rounds', 'sessions'], 'before the sessions, so they’re easy to find');
  ok(!file.game_rounds, 'as a new file, the old one left alone');
  const two = R.put(one, [A, D], [B.id]);
  eq(two.game_rounds.map((r) => r.id), [A.id, D.id], 'added and deleted at once');
  eq(Object.keys(two), Object.keys(one), 'where they were');
  eq([R.put(two, [A], []), R.put(two, [], ['nobody']), R.put(file, [], []), R.put(two, [], [B.id])], [null, null, null, null], 'nothing to save when nothing changes');
  eq(R.put(two, [], [A.id, D.id]).game_rounds, [], 'the last one deleted');
  const odd = { id: 'new-kind', v: 9 }, kept = R.put({ game_rounds: [A, odd], sessions: [] }, [B], []);
  eq(kept.game_rounds.map((r) => r.id), ['new-kind', A.id, B.id], 'one this page can’t read, from a newer one, stays');
  eq(R.put(kept, [], ['new-kind']).game_rounds.map((r) => r.id), [A.id, B.id], 'unless it’s deleted');
  // more than it keeps: the oldest go, but not one that has a record of his
  const many = Array.from({ length: R.KEEP + 30 }, (_, i) => ({ ...B, id: 'n' + i, date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), scores: B.scores.map((s, k) => s + (i === 7 && !k ? -1 : k ? 0 : 1)), drives: { 1: i === 4 ? 290 : 240 }, pins: { 3: i === 400 ? 2 : 30 } }));
  const full = R.put(file, many, []).game_rounds;
  eq([full.length, full[0].id, full[1].id, full[2].id, full[full.length - 1].id], [R.KEEP, 'n4', 'n7', 'n32', `n${R.KEEP + 29}`], `the last ${R.KEEP}, with the older ones that still have a record`);
  eq(R.put({ game_rounds: full, sessions: [] }, [], []), null, 'and it stays like that');
}
{
  // the data check, as it runs on a file
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sims-')), f = path.join(dir, 'x.json');
  const run = (list) => {
    fs.writeFileSync(f, JSON.stringify({ player: { name: 'X' }, clubs: {}, personal_goals: [], game_rounds: list, sessions: [] }));
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'check-data.js'), f], { encoding: 'utf8' });
    return [r.status, (r.stdout + r.stderr).replace(/\s+/g, ' ').trim()];
  };
  const fine = run([A, B]), one = run([A]), twice = run([A, { ...A }]), bad = run([{ ...A, scores: [] }]), wrong = run([{ ...A, par: 35 }]), gone = run([{ ...A, course: 'old-place' }]), none = run('none');
  ok(fine[0] === 0 && /, 2 rounds in the Game$/.test(fine[1]) && /, 1 round in the Game$/.test(one[1]), 'the data check takes them', fine);
  ok(twice[0] === 1 && twice[1].indexOf(`round in the Game ${A.id}: duplicate id`) >= 0, 'and finds one saved twice', twice);
  ok(bad[0] === 1 && bad[1].indexOf(`round in the Game ${A.id}: needs a score`) >= 0, 'and one that can’t be right', bad);
  ok(wrong[0] === 1 && /its par isn't that of the holes he finished/.test(wrong[1]), 'and a par that isn’t the course’s', wrong);
  ok(gone[0] === 0 && /there's no course called "old-place"/.test(gone[1]), 'and warns of a course it hasn’t got', gone);
  ok(none[0] === 1 && /"game_rounds" must be an array/.test(none[1]), 'and a list that isn’t one', none);
  fs.unlinkSync(f); fs.rmdirSync(dir);
}
{
  // the people he plays with, who've only joined him, are told what they'll see, and this isn't in it
  const d = PEOPLE.file('leo'), give = { clubs: d.clubs, hand: 'R', equipment: d.equipment, chart: null, index: 12, sessions: d.sessions, weeks: [] };
  eq(GROUP.copyOf(Object.assign({}, give, { game_rounds: [A, B], sims: [A, B], file: { game_rounds: [A] } })), GROUP.copyOf(give), 'nothing of them goes to the others’ phones');
}

section('course records: who has them');
const TEES = H.tees.map((t) => t.id);
let seed = 100;
// one of somebody's: his scores to par over the holes, and his tee shots
const did = (date, holes, over, tee, o = {}) => R.keep(round(holes, par(holes).map((p, i) => p + (i < over ? 1 : 0)), tee, Object.assign({ seed: ++seed, started: date }, o)), on(date, { time: o.time || '12:00' }));
const says = (list) => list.map((x) => [R.title(x), x.tee || `hole ${x.n}`, R.value(x), x.who, x.real ? 'real' : 'phone'].join(' | '));
{
  const gus = [did('2026-12-20', ALL, 12, { 1: 240, 3: 22 }), did('2026-12-22', ALL, 9, { 1: 236, 4: 251, 8: 9 }), did('2026-12-24', FRONT, 3, { 2: 248 }), did('2026-12-26', ALL, 14, {}, { tee: 'blue' })];
  const leo = [did('2026-12-21', ALL, 20, { 9: 244, 11: 6 }), did('2026-12-23', BACK, 2, { 12: 199 }), did('2026-12-25', ALL, 1, { 10: 280 }, { kind: 'real', mode: 'swing' })];
  const people = [{ id: 'gus', rounds: gus }, { id: 'leo', rounds: leo }];
  eq(says(R.records(people, 'harding-park', TEES)), ['Best 18 holes | blue | 86 (+14) | gus | real', 'Best 18 holes | white | 81 (+9) | gus | real', 'Best front 9 | white | 39 (+3) | gus | real', 'Best back 9 | white | 38 (+2) | leo | real',
    'Longest drive | hole 4 | 251 yds | gus | real', 'Closest to the pin | hole 11 | 6 ft | leo | real', 'Best 18 holes | white | 73 (+1) | leo | phone', 'Longest drive | hole 10 | 280 yds | leo | phone'], 'each set of tees apart, each nine, and real balls apart from swings on a phone');
  eq(R.records(people, 'sharp-park', TEES), [], 'none at a course nobody’s played');
  eq(R.records([{ id: 'gus', rounds: [] }], 'harding-park', TEES), [], 'and none from nothing');
  eq(says(R.records(people.slice(1), 'harding-park', TEES))[1], 'Best back 9 | white | 38 (+2) | leo | real', 'his own alone, when there’s only him');
  // a tie stays with whoever did it first, whichever page it's on
  const tie = [{ id: 'leo', rounds: [did('2026-12-22', FRONT, 3, { 1: 250 }, { time: '18:00' })] }, { id: 'gus', rounds: [did('2026-12-22', FRONT, 3, { 1: 250 }, { time: '09:00' })] }];
  eq(says(R.records(tie, 'harding-park', TEES)).map((x) => x.split(' | ')[3]), ['gus', 'gus'], 'a tie stays with the first to do it');
  // not finished, or one hole: its tee shots count, its score doesn't
  const part = [{ id: 'gus', rounds: [R.keep(round(ALL, [3, 3, 2], { 1: 270 }, { seed: 7 }), on('2027-01-02')), R.keep(round([8], [2], { 8: 3 }, { seed: 8 }), on('2027-01-02'))] }];
  eq(says(R.records(part, 'harding-park', TEES)), ['Longest drive | hole 1 | 270 yds | gus | real', 'Closest to the pin | hole 8 | 3 ft | gus | real'], 'a round he stopped, and one hole by itself, count for their tee shots');
  // hit both ways
  const both = [{ id: 'gus', rounds: [R.keep(round(FRONT, par(FRONT), { 1: 230, 2: 300 }, { seed: 9, kinds: { 2: 'real' } }), on('2027-01-02'))] }];
  eq(says(R.records(both, 'harding-park', TEES)), ['Longest drive | hole 1 | 230 yds | gus | real', 'Best front 9 | white | 36 (Even) | gus | phone', 'Longest drive | hole 2 | 300 yds | gus | phone'], 'in a round hit both ways, each drive by how it was hit, and the score with the phone’s');
  const ace = [{ id: 'gus', rounds: [did('2027-01-01', [3], 0, { 3: 1 }), did('2027-01-02', [3], 0, { 3: 0 })] }];
  eq(says(R.records(ace, 'harding-park', TEES)), ['Closest to the pin | hole 3 | Hole in one | gus | real'], 'nothing’s closer than a hole in one');
}

section('course records: the ones a round has just set');
{
  const heard = (people, id) => R.news(people, id, TEES).map(({ now, was }) => [R.title(now), R.value(now), now.who, was ? `${R.value(was)} ${was.who}` : 'first'].join(' | '));
  const first = did('2026-12-20', ALL, 12, { 1: 240, 3: 22 }), second = did('2026-12-22', ALL, 12, { 1: 241, 3: 22 }), third = did('2026-12-24', ALL, 8, { 2: 200 }), last = did('2026-12-28', ALL, 2, { 1: 290 });
  const gus = [{ id: 'gus', rounds: [first, second, third, last] }];
  eq(heard(gus, first.id), ['Best 18 holes | 84 (+12) | gus | first', 'Longest drive | 240 yds | gus | first', 'Closest to the pin | 22 ft | gus | first'], 'the first round at a course sets them all, whatever came after');
  eq(heard(gus, second.id), ['Longest drive | 241 yds | gus | 240 yds gus'], 'a tie isn’t a record');
  eq(heard(gus, third.id), ['Best 18 holes | 80 (+8) | gus | 84 (+12) gus'], 'a better score, and what it beat');
  eq([heard(gus, 'nobody'), R.news([], first.id, TEES)], [[], []], 'none from a round that isn’t there');
  // a game together: everybody's has the same id, and only the best of them has it
  const game = (over, tee) => R.keep(round(FRONT, par(FRONT).map((p, i) => p + (i < over ? 1 : 0)), tee, { seed: 555, started: '2026-12-30' }), on('2026-12-30'));
  const two = [{ id: 'gus', rounds: [first, game(5, { 1: 255 })] }, { id: 'leo', rounds: [game(3, { 1: 262, 3: 20 })] }];
  eq(heard(two, game(0).id), ['Best front 9 | 39 (+3) | leo | first', 'Longest drive | 262 yds | leo | 240 yds gus', 'Closest to the pin | 20 ft | leo | 22 ft gus'], 'from everybody in the game, each once');
  const swiped = did('2026-12-31', FRONT, 0, { 1: 300 }, { kind: 'real', mode: 'swing' });
  eq(heard([{ id: 'gus', rounds: [first, swiped] }], swiped.id), ['Best front 9 | 36 (Even) | gus | first', 'Longest drive | 300 yds | gus | first'], 'swung on a phone, it beats nothing that was hit with a real ball');
}
// every kind in words, for the page
eq([{ what: 'score', set: 'all' }, { what: 'score', set: 'front' }, { what: 'score', set: 'back' }, { what: 'drive' }, { what: 'pin' }].map(R.title), ['Best 18 holes', 'Best front 9', 'Best back 9', 'Longest drive', 'Closest to the pin'], 'their names');
eq([{ what: 'drive', v: 1 }, { what: 'drive', v: 251 }, { what: 'pin', v: 6 }, { what: 'pin', v: 0 }].map(R.value), ['1 yd', '251 yds', '6 ft', 'Hole in one'], 'and what they’re worth');

section('the Game’s rounds: on the page');
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8'), fn = (name) => (app.match(new RegExp(`\\n {2}(?:async )?function ${name}\\([\\s\\S]*?\\n {2}\\}`)) || [''])[0];
  ok(/sims: l\.sims, simsGone: l\.simsGone/.test(fn('waitingIn')) && /w\.sims\.length \+ w\.simsGone\.length/.test(fn('anyWaiting')) && /RC\.put\(next \|\| file, w\.sims, w\.simsGone\)/.test(fn('putIn')) && /L\.sims = L\.sims\.filter/.test(fn('wentIn')), 'they go up with the rest of what’s waiting');
  ok(/RC\.put\(tests, local\.sims, local\.simsGone\)/.test(fn('exportObject')) && /RC\.merge\(local\.sims, d\.game_rounds/.test(fn('importData')), 'and they’re in a saved copy, and come back from one');
  ok(/if \(!RC \|\| !r \|\| !canChange\(id\)\) return false;/.test(fn('gmRoundKeep')), 'one goes only on a page he can change');
  ok(!/\.history = \[\{ date: todayISO\(\), course: /.test(app.replace(/t\.history = \[\{ date: day/, '')) && !/slice\(0, 20\)/.test(fn('gmFinish') + fn('gmStartRound') + fn('gmEndRound') + fn('tgKeep')), 'and no phone keeps a list of its own any more');
}
