// Tests for what a player tells the site about himself (js/setup.js): his clubs, how far each goes until
// the range says, the courses he plays, and Home's first steps. scripts/account-check.js does it all in a
// browser. Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const PEOPLE = require('./people.js');
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const S = require('../js/setup.js');
const GG = require('../js/game.js');
const COURSES = require('../js/courses.js');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const files = Object.fromEntries(['gus', 'nate', 'leo'].map((id) => [id, PEOPLE.file(id)]));
const copy = (o) => JSON.parse(JSON.stringify(o));
// what the page hands it: each club's typical carry at the range
const ranges = (f) => Object.fromEntries(Object.entries(GG.clubPools(f.sessions, f.equipment)).map(([c, p]) => [c, p.typCarry]).filter((x) => C.isNum(x[1])));

section('Your clubs: a carry he types');
eq(['150', ' 150 ', 150, '149.6', '5', '400', '4', '401', '0', '', 'abc', '1e2', '-20', null, undefined, NaN].map(S.carry), [150, 150, 150, 150, 5, 400, null, null, null, null, null, null, null, null, null, null], 'whole yards from 5 to 400, or nothing');

section('Your clubs: the guesses');
{
  const from7 = S.guess(S.USUAL, { '7i': 140 });
  eq(from7, { Driver: 210, '3w': 190, '5hy': 160, '6i': 150, '8i': 130, '9i': 120, PW: 105, SW: 80 }, 'a bag from a 7 iron alone, to the nearest 5');
  ok(!('7i' in from7), 'never one for a club he knows');
  eq([S.guess(S.USUAL, {}), S.guess(S.USUAL, null), S.guess(['7i'], { '7i': 'far' })], [{}, {}, {}], 'nothing to go by: no guesses');
  // every bag comes out in order, whatever he types: longer clubs go farther
  const wrong = [], by = S.CLUBS.slice().sort((a, b) => S.REACH[a] - S.REACH[b]);
  for (const c of ['Driver', '3w', '5hy', '7i', '9i', 'PW', 'SW']) for (let y = 40; y <= 280; y += 7) {
    const g = Object.assign(S.guess(S.CLUBS, { [c]: y }), { [c]: y });
    by.forEach((x, i) => { if (i && g[x] != null && g[by[i - 1]] != null && S.REACH[x] > S.REACH[by[i - 1]] && g[x] < g[by[i - 1]]) wrong.push([c, y, by[i - 1], g[by[i - 1]], x, g[x]]); });
  }
  eq(wrong.slice(0, 3), [], 'a longer club is never guessed shorter');
  // between two he knows, in proportion; and never level with one of them or past it
  eq([S.guess(['5hy'], { '7i': 140, Driver: 230 }), S.guess(['8i'], { '7i': 135, '9i': 130 }), S.guess(['8i'], { '7i': 131, '9i': 130 })], [{ '5hy': 165 }, { '8i': 133 }, { '8i': 131 }], 'between the two either side, by the yard where they’re close');
  eq([S.guess(['Driver', 'SW'], { PW: 100, '7i': 140 })], [{ Driver: 210, SW: 75 }], 'past them, from the nearest');
  eq(S.guess(['LW', 'Driver'], { PW: 5, '3w': 390 }), {}, 'none that couldn’t be a carry');
  // set against what Gus and Leo really hit, from their 7 irons alone (Nate's few sessions are the ones his swing notes are about)
  const off = ['gus', 'leo'].flatMap((id) => { const r = ranges(files[id]), g = S.guess(Object.keys(r), { '7i': r['7i'] }); return Object.keys(g).map((c) => [id, c, Math.abs(g[c] - r[c])]); });
  ok(off.length >= 14 && off.every((x) => x[2] <= 20) && off.filter((x) => x[2] <= 10).length >= off.length * 0.8, 'and near what Gus and Leo really hit, from their 7 irons alone', off);
}

section('Your clubs: the bag as the page shows it');
{
  const b = S.bagOf(null, null, null);
  eq([b.hand, b.clubs, b.guess, b.list.length], ['R', C.sortClubs(S.USUAL.slice()), true, S.CLUBS.length], 'someone new: right-handed, the usual clubs, and guesses on');
  eq(b.rows['7i'], { model: '', loft: null, typed: null, range: null }, 'with nothing filled in');
  const few = S.bagOf(null, null, { '4hy': 135, '7i': 119 }), many = S.bagOf(null, null, ranges(files.leo));
  ok(few.clubs.indexOf('4hy') >= 0 && few.clubs.indexOf('Driver') >= 0, 'only a couple hit at the range: those, and the usual ones');
  eq(many.clubs, C.sortClubs(Object.keys(ranges(files.leo))), 'most of a bag hit at the range: just those');
  const gus = S.bagOf(files.gus.equipment, null, ranges(files.gus));
  eq([gus.clubs, gus.rows.PW.model, gus.rows['5hy'].loft, gus.guess], [C.sortClubs(Object.keys(files.gus.equipment.bag)), files.gus.equipment.bag.PW.model, files.gus.equipment.bag['5hy'].loft_deg, false], 'one set up already: his clubs with their models and lofts, and no guesses until he asks');
  ok(gus.list.indexOf('SW') >= 0 && gus.clubs.indexOf('SW') < 0 && gus.rows.SW.range > 0, 'a club he’s hit that isn’t in the bag is there to add');
  const guessed = S.bagOf({ bag: { '7i': {}, '8i': {} } }, { typed: true, date: '2026-12-29', clubs: { '7i': { carry_yds: 140 }, '8i': { carry_yds: 130, guess: true } } }, {});
  eq([guessed.rows['7i'].typed, guessed.rows['8i'].typed, guessed.guess, S.guesses(guessed)], [140, null, true, { '8i': 130 }], 'a guess isn’t put in the box as if he’d typed it');
  eq(S.known(S.bagOf(null, { typed: true, date: '2026-12-29', clubs: { '7i': { carry_yds: 140 } } }, { '7i': 151 }))['7i'], 151, 'his range shots count before what he typed');
}

section('Your clubs: what’s saved');
{
  const today = '2026-12-29', bag = (o) => Object.assign(S.bagOf(null, null, null), o);
  // opening the page and saving changes nothing, for any of the three
  Object.entries(files).forEach(([id, f]) => {
    const b = S.bagOf(f.equipment, C.yardageChart(f.yardage_chart) ? f.yardage_chart : null, ranges(f)), out = S.toFile(b, f.equipment, f.yardage_chart || null, today);
    if (f.equipment && Object.keys(f.equipment.bag || {}).length) eq(out, {}, `${id}: opened and saved with nothing changed, nothing is written`);
    else eq([Object.keys(out), Object.keys(out.equipment.bag).length, out.equipment.hand], [['equipment'], b.clubs.length, 'R'], `${id}: his first bag`);
  });
  const b = bag({}); b.rows['7i'].typed = 140;
  const out = S.toFile(b, null, null, today);
  eq([out.yardage_chart.date, out.yardage_chart.typed, out.yardage_chart.source, out.yardage_chart.clubs['7i'], out.yardage_chart.clubs.Driver], [today, true, 'The carries you typed in, and a guess for the rest.', { carry_yds: 140 }, { carry_yds: 210, guess: true }], 'what he typed, with the guesses marked as guesses');
  eq([out.equipment.hand, Object.keys(out.equipment.bag).length, out.equipment.bag['7i']], ['R', S.USUAL.length, { model: null, loft_deg: null }], 'and his bag, with what he left blank as null');
  ok(C.yardageChart(out.yardage_chart) && Object.keys(C.yardageChart(out.yardage_chart).clubs).length === S.USUAL.length, 'which the site reads back');
  const again = S.bagOf(out.equipment, out.yardage_chart, null);
  eq([again.guess, S.toFile(again, out.equipment, out.yardage_chart, '2027-02-01')], [true, {}], 'saved again as it is: nothing changes, the day he typed it included');
  const none = S.bagOf(out.equipment, out.yardage_chart, null); none.guess = false; none.rows['7i'].typed = null;
  eq(S.toFile(none, out.equipment, out.yardage_chart, today), { yardage_chart: null }, 'every number taken out: the chart goes');
  const off = S.bagOf(out.equipment, out.yardage_chart, null); off.clubs = off.clubs.filter((c) => c !== '3w');
  const cut = S.toFile(off, out.equipment, out.yardage_chart, today);
  ok(!('3w' in cut.equipment.bag) && !('3w' in cut.yardage_chart.clubs) && cut.yardage_chart.clubs['7i'].carry_yds === 140, 'a club taken out of the bag comes off the chart too');
  const left = S.bagOf(files.gus.equipment, null, ranges(files.gus)); left.hand = 'L'; left.rows['5hy'].loft = 25; left.rows['5hy'].model = '  Edge  ';
  const eq2 = S.toFile(left, files.gus.equipment, null, today);
  eq([Object.keys(eq2), eq2.equipment.hand, eq2.equipment.bag['5hy'], eq2.equipment.note === files.gus.equipment.note, Object.keys(eq2.equipment.bag)], [['equipment'], 'L', { model: 'Edge', loft_deg: 25 }, true, Object.keys(files.gus.equipment.bag)], 'a loft, a model and his hand: the rest of what the file says stays, in its order');
  // a chart that came from somewhere else (Nate's, from a chat) keeps what it says
  const m = files.nate, mb = S.bagOf(m.equipment, m.yardage_chart, ranges(m)), was = m.yardage_chart.clubs['8i'];
  mb.rows['8i'].typed = S.carry(C.chartMid(was.carry_yds)) + 6;
  const mo = S.toFile(mb, m.equipment, m.yardage_chart, today);
  eq([Object.keys(mo), mo.yardage_chart.date, mo.yardage_chart.source, mo.yardage_chart.typed, mo.yardage_chart.clubs['7i']], [['yardage_chart'], m.yardage_chart.date, m.yardage_chart.source, undefined, m.yardage_chart.clubs['7i']], 'its day, its source and every number he didn’t change');
  const now = mo.yardage_chart.clubs['8i'], mid = (v) => Math.round(C.chartMid(v));
  eq([now.carry_yds, now.total_yds == null || now.total_yds - mid(was.total_yds) === 6, 'ball_speed_mph' in now], [mid(was.carry_yds) + 6, true, false], 'the one he did: its total moves with it, and the old carry’s speeds go');
}

section('Your clubs: a set filled in at one tap');
{
  const edge = S.setOf('callaway-edge'), wedges = S.setOf('kirkland-gen3'), today = '2026-12-29';
  // what's in the list: clubs the page knows, lofts that run the right way, and a name and a model of its own
  eq(S.SETS.filter((s) => !/^[a-z0-9-]+$/.test(s.id) || !s.name || !s.model || !Object.keys(s.lofts).length || Object.keys(s.lofts).some((c) => S.CLUBS.indexOf(c) < 0 || !(s.lofts[c] >= 7 && s.lofts[c] <= 64))).map((s) => s.id), [], 'every set has clubs the page knows, with lofts a club can have');
  eq(S.SETS.filter((s) => { const l = C.sortClubs(Object.keys(s.lofts)).map((c) => s.lofts[c]); return l.some((v, i) => i && v >= l[i - 1]); }).map((s) => s.id), [], 'and the shorter the club, the more loft it has');
  ok(new Set(S.SETS.map((s) => s.id)).size === S.SETS.length && new Set(S.SETS.map((s) => s.model)).size === S.SETS.length && S.setOf('nope') === null, 'no two sets the same, and none for a name that isn’t one');
  // somebody new, with the usual bag
  const b = S.bagOf(null, null, null), had = b.clubs.slice();
  ok(!S.setIn(b, edge).on && S.setIn(b, edge).fill.length === 9, 'somebody new: nothing’s in yet');
  const was = S.useSet(b, edge);
  eq([b.clubs, b.rows['8i'].model, b.rows['8i'].loft, b.rows.Driver.loft, S.setIn(b, edge).on], [had, 'Callaway Edge', 34.5, 10.5, true], 'one tap fills in the set');
  eq(S.setSays(was, edge), '9 clubs filled in.', 'and says so');
  const out = S.toFile(b, null, null, today).equipment;
  eq([out.bag['7i'], C.clubLoft('7i', out), C.launchWindow('7i', out), C.launchWindow('7i', null)], [{ model: 'Callaway Edge', loft_deg: 30 }, 30, [17, 21], [19, 23]], 'saved with his clubs, and the launch to aim for goes by it');
  // the three wedges after: the sand wedge is theirs, and two more clubs go in the bag
  const w = S.useSet(b, wedges);
  eq([C.sortClubs(w.fill), b.rows.SW.model, b.rows.SW.loft, ['GW', 'LW'].every((c) => b.clubs.indexOf(c) >= 0), b.clubs.length], [['LW', 'SW', 'GW'], 'Kirkland Signature Gen 3 Forged', 56, true, 11], 'three wedges he bought by themselves take the sand wedge’s place');
  eq([S.setIn(b, edge).on, S.setIn(b, edge).kept, S.setIn(b, wedges).on], [true, ['SW'], true], 'and both sets show as in');
  // the other way round comes to the same bag
  const o = S.bagOf(null, null, null); S.useSet(o, wedges); S.useSet(o, edge);
  eq([o.clubs, o.rows], [b.clubs, b.rows], 'whichever he taps first');
  // a bag set up already, with wedges of his own and nothing said of the rest
  const n = files.nate, nb = S.bagOf(n.equipment, n.yardage_chart, ranges(n)), got = S.useSet(nb, edge);
  eq([C.sortClubs(got.fill), got.kept, C.sortClubs(got.rest)], [['PW', '9i', '8i', '7i', '6i', '5hy', '3w', 'Driver'], ['SW'], ['5i', '4i', '5w']], 'only the ones with nothing said of them are filled in');
  eq([nb.rows.SW.model, nb.rows.SW.loft, nb.rows['4i'].model, nb.clubs.length], [n.equipment.bag.SW.model, 56, '', Object.keys(n.equipment.bag).length], 'his own sand wedge stays his, and a club that isn’t in the set is left alone');
  eq(S.setSays(got, edge), '8 clubs filled in. Your sand wedge stays as you had it. The 5 wood, 4 iron and 5 iron aren’t in this set, so tap off any you don’t carry.', 'and it says all of that');
  eq([S.setSays({ fill: ['GW'], kept: ['SW', 'LW'], rest: ['7i'], has: [] }, wedges), S.setSays({ fill: ['7i'], kept: [], rest: ['5w'], has: [] }, edge)], ['1 club filled in. Your sand wedge and lob wedge stay as you had them.', '1 club filled in. The 5 wood isn’t in this set, so tap it off if you don’t carry it.'], 'one or two of them, and nothing about the rest for a few wedges');
  const saved = S.toFile(nb, n.equipment, n.yardage_chart, today);
  eq([Object.keys(saved), saved.equipment.note, saved.equipment.bag.LW], [['equipment'], n.equipment.note, n.equipment.bag.LW], 'his note and his chart aren’t touched');
  // tapped again, it comes out, and only what it put in
  const gone = S.dropSet(nb, edge);
  eq([gone.has.length, S.toFile(nb, n.equipment, n.yardage_chart, today), S.setIn(nb, edge).on], [8, {}, false], 'tapped again it’s all as it was');
  // what he typed himself stays, whatever it is
  const typed = S.bagOf(null, null, null); Object.assign(typed.rows['7i'], { model: 'Mizuno JPX', loft: 32 }); Object.assign(typed.rows['8i'], { loft: 36 }); Object.assign(typed.rows['9i'], { model: 'callaway edge' }); Object.assign(typed.rows.PW, { model: 'Callaway Edge', loft: 45 }); Object.assign(typed.rows['6i'], { loft: 26 });
  const kept = S.useSet(typed, edge);
  eq([typed.rows['7i'].model, typed.rows['7i'].loft, typed.rows['8i'].model, typed.rows['8i'].loft, typed.rows['9i'].loft, typed.rows.PW.loft, typed.rows['6i'].model], ['Mizuno JPX', 32, '', 36, 39, 45, 'Callaway Edge'], 'a model or a loft he typed is never changed, and what’s missing beside it is filled in');
  eq([kept.kept, S.setIn(typed, edge).on], [['8i', '7i'].sort(), true], 'those count as his own');
  // a note from before, about the set he's now filled in himself
  const eq3 = { note: 'Your bag. Irons: Callaway Edge, only sure for 7.5 of them. Wedges are new.', bag: { '7i': { model: null, loft_deg: null } } };
  const nt = S.bagOf(eq3, null, {}); S.useSet(nt, edge);
  eq(S.toFile(nt, eq3, null, today).equipment.note, 'Your bag. Wedges are new.', 'an old note loses what it guessed about that set, and nothing else');
  const only = { note: 'Callaway Edge irons, probably', bag: { '7i': { model: null, loft_deg: null } } }, on = S.bagOf(only, null, {}); S.useSet(on, edge);
  ok(!('note' in S.toFile(on, only, null, today).equipment) && S.toFile(S.bagOf(only, null, {}), only, null, today).equipment === undefined, 'a note that said nothing else goes, and no set filled in leaves it alone');
}

section('Your clubs: guesses that keep up with his swing');
{
  const chart = { date: '2026-12-29', typed: true, source: '', clubs: { '7i': { carry_yds: 140 }, '8i': { carry_yds: 130, guess: true }, PW: { carry_yds: 105, guess: true } } };
  eq(S.live(chart, { '7i': 155 }).clubs, { '7i': { carry_yds: 140 }, '8i': { carry_yds: 145, guess: true }, PW: { carry_yds: 120, guess: true } }, 'after a session with his 7 iron, the clubs he hasn’t hit follow');
  eq([S.live(chart, {}).clubs, S.live(null, {}), S.live({ date: 'x', clubs: { '7i': { carry_yds: 140 } } }, { '7i': 155 }).clubs], [chart.clubs, null, { '7i': { carry_yds: 140 } }], 'nothing new to go by, or no guesses: as it was');
  eq(chart.clubs['8i'].carry_yds, 130, 'and the file’s own copy isn’t touched');
}

section('Your clubs: in the game, until the range says');
{
  const chart = C.yardageChart({ date: '2026-12-29', typed: true, source: 'x', clubs: { '7i': { carry_yds: 140 }, '8i': { carry_yds: 130, guess: true }, junk: { carry_yds: 1 } } });
  eq([chart.typed, chart.clubs['8i'].guess, 'guess' in chart.clubs['7i'], Object.keys(chart.clubs)], [true, true, false, ['7i', '8i']], 'the site reads which were typed, and which are guesses');
  eq([C.chartFrom(chart), C.chartFrom(C.yardageChart(files.nate.yardage_chart))], ['', files.nate.yardage_chart.date], 'any range session takes over from one he typed; from another, the ones since');
  const shot = (n, club, carry) => ({ id: 's-' + n, time: '10:0' + n, club, carry_yds: carry, total_yds: carry + 8, ball_speed_mph: 95, launch_deg: 20, apex_ft: 60, landing_deg: 42, hang_time_s: null, curve_ft: 2, offline_ft: 4 });
  const old = [{ id: '2026-06-01-toptracer', date: '2026-06-01', device: 'Toptracer', shots: [0, 1, 2, 3, 4, 5].map((n) => shot(n, '7i', 120 + n)) }];
  const p = GG.playPools(old, null, chart);
  eq([!!p['7i'].chart, p['7i'].typCarry < 126, !!p['8i'].chart, Math.round(p['8i'].typCarry)], [false, true, true, 130], 'so a 7 iron he’s hit plays his shots, however long ago, and the 8 iron the guess');
  eq(!!GG.playPools(old, null, Object.assign({}, chart, { typed: undefined }))['7i'].chart, true, 'where a chart from a fitting would still count over older shots');
}

section('What he sets goes in his file');
{
  const f = { player: { name: 'Sam' }, clubs: { '7i': '7 iron' }, sessions: [{ id: 'a' }, { id: 'b' }], range_plans: [] };
  const n = C.putParts(f, { my_courses: ['sharp-park'], clubs: { '7i': '7 iron', PW: 'Pitching wedge' } }, ['a']);
  eq([Object.keys(n), n.sessions, n.clubs.PW, f.sessions.length], [['player', 'clubs', 'my_courses', 'sessions', 'range_plans'], [{ id: 'b' }], 'Pitching wedge', 2], 'a new part goes in before the sessions, a changed one where it was, and a session he deleted comes out');
  eq([C.putParts(f, { clubs: { '7i': '7 iron' } }, []), C.putParts(f, {}, ['zz']), C.putParts(f, null, null), C.putParts(f, { yardage_chart: null }, [])], [null, null, null, null], 'nothing to write when the file has it already');
  eq(Object.keys(C.putParts(Object.assign({ yardage_chart: { x: 1 } }, f), { yardage_chart: null }, [])), ['player', 'clubs', 'sessions', 'range_plans'], 'a part taken out goes');
  ok(/const SETS = \['equipment', 'yardage_chart', 'my_courses'\];/.test(app), 'and the page sends all three');
}

section('Your courses');
{
  const all = COURSES.list.concat(COURSES.cards), ids = (l) => l.map((c) => c.id);
  ok(all.every((c) => typeof c.area === 'string' && c.area && /^.+, .+$/.test(c.place)), 'every course says where it is, and what people there call it');
  eq([ids(S.mine(['sharp-park', 'nowhere', 'sharp-park', 'harding-park'], all)), S.mine(null, all), S.mine('sharp-park', all)], [['sharp-park', 'harding-park'], [], []], 'the ones he picked, in his order; not twice, and none the site doesn’t have');
  const find = (q) => ids(S.find(q, all));
  eq([find('').length, find('sharp'), find('  SHARP  park'), find('pacifica'), find('peninsula').length, find('san fran lincoln'), find('park harding'), find('arding'), find('zzz')],
    [all.length, ['sharp-park'], ['sharp-park'], ['sharp-park'], 3, ['lincoln-park'], ['harding-park'], [], []], 'found by its name, town or area: the start of each word, in any order');
  const far = [{ id: 'a', name: 'St. Andrew’s', place: 'Pebble Beach, California', area: 'Monterey' }, { id: 'b', name: 'Peña Blanca', place: 'X, Y', area: 'Z' }];
  eq(["st andrews", 'pena', 'monterey st', '!!'].map((q) => S.find(q, far).map((c) => c.id).join()), ['a', 'b', 'a', 'a,b'], 'accents, dots and apostrophes don’t matter');
  const long = Array.from({ length: 300 }, (_, i) => ({ id: 'c' + i, name: `Course ${i}`, place: `Town ${i % 40}, California`, area: 'ABCDEFGHIJKL'[i % 12] + 'shire' }));
  eq([S.find('course 299', long).map((c) => c.id), S.find('cshire', long).length], [['c299'], 25], 'in a list of hundreds too');
  eq(S.areas(all, []).map((g) => g.area)[0], 'Peninsula', 'by area: the one with most courses first');
  eq(S.areas(all, ['lincoln-park']).map((g) => [g.area, ids(g.courses)])[0], ['San Francisco', ['harding-park', 'lincoln-park']], 'or the one with most of his');
  eq([].concat(...S.areas(all, []).map((g) => g.courses)).length, all.length, 'and every course is in one');
}

section('The first steps');
{
  const t = S.steps({ clubs: true });
  eq(t.map((s) => [s.id, s.done]), [['clubs', true], ['courses', false], ['session', false]], 'his clubs, his courses, his first range session, ticked off as he goes');
  ok(t.every((s) => s.title.length <= 30 && s.text.length <= 60), 'short enough to read at a glance');
  const go = (app.match(/'hm-setup'\(b\) \{.*\n/) || [''])[0];
  ok(/bagOpen\('home'\)/.test(go) && /crsGo\(\)/.test(go) && /tab: 'sessions'/.test(go), 'and each has somewhere to send him');
  ok(/function hmSetup\(\) \{ return !!SETUP && ownPage\(\) && !!bundle && !data\.sessions\.length && !hmSeen\(\)\.setup; \}/.test(app), 'only for someone new, on a page of his own, until he’s been or he puts it away');
}
