// Tests for the weekly email (README, "The weekly email"): what it says about made-up weeks, good, bad and first ones, and that
// every number in it is the one the pages show (scripts/weekly/letter.js); the email as mail servers take it, and the talk with
// Gmail, against a pretend one (scripts/weekly/post.js); who's asked for it, out of a pretend Firebase (scripts/weekly/people.js);
// and the job itself, that it only writes to people who've asked and says nothing about anyone in its public log
// (scripts/weekly-email.js). Nothing here reaches the internet. Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { eq, ok, section, C } = global.T;
const L = require('../scripts/weekly/letter.js');
const POST = require('../scripts/weekly/post.js');
const PEOPLE = require('../scripts/weekly/people.js');
const JOB = require('../scripts/weekly-email.js');
const BK = require('../js/book.js');
const SG = require('../js/short.js');
const GG = require('../js/goals.js');
const WEEK = require('../js/week.js');
const HOME = require('../js/home.js');
const PLAN = require('../js/plan.js');
const TIPS = require('../js/tips.js');
const { cloud } = require('./cloud.js');
const ROOT = path.join(__dirname, '..');

// ----- A made-up golfer -----
const CARRY = { PW: 90, '8i': 120, '6i': 140, '5hy': 165 }, CLUBS = { PW: 'Pitching wedge', '8i': '8 iron', '6i': '6 iron', '5hy': '5 hybrid' };
let made = 0;
// One ball. off: feet from the line, or null for one he topped; more: yards past the club's usual carry.
const ball = (club, off, more) => { made++; const bad = off === null, carry = bad ? 14 : CARRY[club] + more + (made % 5) - 2; return { id: 'b' + made, time: null, club, carry_yds: carry, total_yds: carry + 8, ball_speed_mph: bad ? 60 : 80 + CARRY[club] / 5, launch_deg: bad ? 2 : 20, apex_ft: bad ? 2 : 60, landing_deg: bad ? 5 : 45, hang_time_s: null, curve_ft: 3, offline_ft: bad ? 0 : off }; };
// A day at the range. by: { PW: [on line, wide right, topped, yards farther than usual] }.
const day = (date, by) => ({ id: date + '-toptracer', date, device: 'Toptracer', shot_level_data: true, metrics_not_available: [], shots: Object.keys(by).flatMap((c) => { const [good, wide = 0, topped = 0, more = 0] = by[c]; return Array.from({ length: good + wide + topped }, (_, i) => ball(c, i < good ? (i % 2 ? 9 : -9) : i < good + wide ? 60 : null, more)); }) });
// A round: his strokes over par on each hole, all of them from missing the green (two or more over: one hit twice).
const PARS = [4, 4, 3, 5];
const round = (salt, date, name, over, o) => {
  const r = BK.newRound(Object.assign({ date, seq: 1, salt, name, rating: 68.2, slope: 118, holes: over.map((s, i) => ({ n: i + 1, par: PARS[i % 4], yds: 350, hcp: i + 1 })) }, o));
  r.done = true; r.updated = 1;
  r.cards.forEach((c, i) => { const n = over[i]; c.putts = n < 0 ? 1 : 2; c.tee = { to: c.par === 3 ? (n > 0 ? 'short' : 'green') : i % 3 ? 'fairway' : 'right' }; if (c.par !== 3) c.app = { to: n > 0 ? 'short' : 'green' }; c.chips = n > 0 ? 1 : 0; if (n > 1) c.extra = n - 1; });
  return r;
};
const eighteen = (f) => Array.from({ length: 18 }, (_, i) => f(i));
const putts = (date, got, where = 'mat') => ({ id: `putt-${date}-1`, test: 'putt', date, where, got });
const golfer = (o) => Object.assign({ clubs: CLUBS, equipment: { bag: { PW: {}, '8i': {}, '6i': {}, '5hy': {} } }, personal_goals: [], sessions: [], stat_book_rounds: [], short_game_tests: [] }, o);
const BEFORE = [day('2026-12-05', { PW: [16, 7, 2], '8i': [14, 9, 2], '5hy': [10, 10, 5] }), day('2026-12-12', { PW: [15, 8, 2], '6i': [13, 9, 3], '5hy': [10, 11, 4] })];
const M = '2026-12-28', NEXT = '2027-01-04';
const letter = (file, o = {}) => { const who = { id: o.id || null, file, family: o.family || null }, D = L.of(who, o.monday || M, o.today || NEXT); return D && Object.assign(L.says(D), { D }); };
const lines = (list) => list.map((x) => (x.lead ? x.lead + ': ' : '') + x.text);

section('the weekly email: when there is one');
{
  const f = golfer({ sessions: BEFORE.concat(day('2026-12-30', { PW: [10] })) });
  eq([letter(golfer()), letter(f, { monday: '2026-12-21' }), L.letter({ id: null, file: null, family: null }, M, NEXT), !!letter(f)], [null, null, null, true], 'no golf that week, no email');
  eq([L.lastWeek(f, '2027-02-01'), L.lastWeek(f, '2026-12-29'), L.lastWeek(golfer(), NEXT), L.lastWeek(null, NEXT)], [M, '2026-12-07', null, null], 'the last week with golf in it, up to a day');
  eq([golfer({ sessions: BEFORE }), golfer({ stat_book_rounds: [round('aaaa', '2026-12-29', 'X', [0, 1, 0])] }), golfer({ short_game_tests: [putts('2027-01-03', { 3: 5 })] })].map((x) => L.lastWeek(x, NEXT)), ['2026-12-07', M, M], 'a round or a putting test is golf too');
  // a session whose day is only a guess isn't any week's
  const about = Object.assign(day('2026-12-30', { PW: [10] }), { date_approx: true });
  ok(C.dateApprox(about) ? letter(golfer({ sessions: [about] })) === null : true, 'a day that’s only a guess isn’t in a week');
  eq([[M, '2026-12-28'], ['2026-11-30', '2026-11-30'], ['2026-11-16', '2026-11-16']].map(([m, d]) => letter(golfer({ sessions: [day(d, { PW: [10] })] }), { monday: m }).subject),
    ['Your golf week, Dec 28 to Jan 3', 'Your golf week, Nov 30 to Dec 6', 'Your golf week, Nov 16 to 22'], 'its subject says which week');
}

section('the weekly email: a good week');
{
  const now = day('2026-12-30', { PW: [24, 1, 0, 7], '8i': [22, 2, 1], '6i': [19, 4, 2] }), f = golfer({ sessions: BEFORE.concat(now) }), X = letter(f);
  const N = C.sessionNumbers([now]), W = C.sessionNumbers(BEFORE);
  eq(X.lead, 'You hit 75 balls at the range on Wednesday.', 'what he did');
  eq(X.tiles, [{ label: 'Solid', big: '96%', sub: 'usually 88%' }, { label: 'On line', big: '90%', sub: 'usually 59%' }, { label: 'Longest', big: '142', unit: 'yds', sub: '6 iron' }], 'three numbers, against his usual');
  eq([X.tiles[0].big, X.tiles[1].big, X.tiles[0].sub, X.tiles[1].sub], [N.solid.pct, N.line.pct].map((v) => C.roundHalfEven(v, 0) + '%').concat([W.solid.pct, W.line.pct].map((v) => 'usually ' + C.roundHalfEven(v, 0) + '%')), 'the ones Stats works out');
  const bests = GG.newBests(f.sessions, now.id), first = GG.bestWords(bests[0], (c) => CLUBS[c]);
  eq(lines(X.well), [`${bests.length} new personal bests: ${first.head}, ${first.text}, and ${bests.length - 1} more`, 'On line was up: 28 points better than your usual with the same clubs', 'Pitching wedge: carried 97 yds, up 8 since Dec 5'], 'what went well: his records, what’s really up, and a club that goes farther');
  eq([X.less, X.none], [[], 'Nothing stood out. That’s a good week.'], 'and nothing to say about what didn’t');
  eq(X.days, [['Dec 5', false, BEFORE[0]], ['Dec 12', false, BEFORE[1]], ['Dec 30', true, now]].map(([when, is, s]) => { const n = C.sessionNumbers([s]); return { when, now: is, solid: C.roundHalfEven(n.solid.pct, 0), line: C.roundHalfEven(n.line.pct, 0) }; }), 'the trend: each range day’s own numbers');
  eq(X.far.map((x) => [x.club, x.carry, x.say, x.since]), [['Pitching wedge', '97 yds', 'up 8 yds', 'since Dec 5'], ['8 iron', '120 yds', 'steady', ''], ['6 iron', '140 yds', 'steady', '']], 'and how far each club went');
  // the thing to work on is Home's, and its drill is one of the page's
  const w = X.D.work.w, S = HOME.says(w, X.D.names, (d) => C.fmtDate(d, { short: true })), drill = TIPS.anyone.focus.flatMap((x) => x.drills).find((d) => d.name === X.work.drill.name);
  eq([X.work.title, X.work.text, X.work.sub, !!drill, X.work.drill.reps], [S.title, S.text, S.sub, true, '10 balls with your 5 hybrid'], 'the next thing to work on is Home’s, with one of the page’s drills');
  eq(X.preview, '96% solid, 90% on line. ' + lines(X.well)[0] + '.', 'the line the inbox shows says how it went');
}

section('the weekly email: a drill with the club he’s working on');
{
  // one club spraying, for each of the family's drills and everybody else's: the drill's card names clubs of its own ("10 balls
  // with the hybrid or 5 wood"), but he's told to hit it with the one that needs it, as the range plan has it
  const drills = (who) => (TIPS[who] || TIPS.anyone).focus, at = (who, k) => { const [id, i] = k.split(':'), p = drills(who).find((x) => x.id === id); return p && p.drills[+i]; };
  const got = Object.keys(CLUBS).flatMap((club) => ['dad', 'brother', null].map((id) => {
    const f = golfer({ sessions: [day('2026-12-30', Object.assign({ PW: [20], '8i': [20], '6i': [20], '5hy': [20] }, { [club]: [5, 15] }))] }), X = letter(f, { id }), lately = C.clubsLately(f.sessions), clubs = {};
    Object.keys(lately).forEach((c) => { clubs[c] = { entry: lately[c].entry, typical: lately[c].typical, last: lately[c].last }; });
    const step = PLAN.build({ clubs, have: Object.keys(CLUBS), equipment: f.equipment, today: NEXT, drill: (focus, c) => C.focusDrills(focus, c).find((k) => at(id, k)) || null }, 50).blocks.find((b) => b.id === 'work').steps[0];
    return [X.work.title, X.work.drill.name, X.work.drill.reps, at(id, step.drill).name, step.club];
  }));
  const name = (c) => CLUBS[c].charAt(0).toLowerCase() + CLUBS[c].slice(1), gate = 'Gate drill for start line';
  eq(got, Object.keys(CLUBS).flatMap((c) => Array(3).fill(['Work on your ' + name(c), gate, '10 balls with your ' + name(c), gate, c])), 'the club he’s told to work on, the drill and what to hit it with all agree, and with the range plan');
  // one that's a half swing with a set club stays as its card has it, and so does one that names none
  const topped = letter(golfer({ sessions: [day('2026-12-30', { PW: [20], '6i': [12, 0, 8] })] }));
  eq([topped.work.title, topped.work.drill.reps], ['Work on your 6 iron', TIPS.anyone.focus.flatMap((x) => x.drills).find((d) => d.name === topped.work.drill.name).reps], 'any other drill is as its card has it');
}

section('the weekly email: a bad week, and a first one');
{
  const now = day('2026-12-30', { PW: [7, 14, 4, -8], '8i': [6, 15, 4], '5hy': [4, 13, 8] }), X = letter(golfer({ sessions: BEFORE.concat(now) }));
  eq(lines(X.less).slice(0, 2), ['Solid contact was down: 10 points under your usual with the same clubs', 'On line was down: 31 points under your usual with the same clubs'], 'what didn’t go as well comes from what’s really down');
  ok(/^8 iron: misses about 14 yds right on average$/.test(lines(X.less)[2]), 'then the club that needs work the most, the way the page says it', lines(X.less)[2]);
  eq(lines(X.well), ['Most solid club: pitching wedge, 21 of 25 solid', 'Best run: 7 solid, on-line shots in a row'], 'and there’s still something good to say');
  eq(X.far.filter((x) => x.dir === 'worse').map((x) => [x.club, x.say]), [['Pitching wedge', 'down 9 yds']], 'a club that’s lost distance');
  ok(X.well.length <= 3 && X.less.length <= 3, 'three of each at most');

  const Y = letter(golfer({ sessions: [day('2026-12-29', { PW: [15, 8, 2] }), day('2026-12-31', { PW: [17, 6, 2], '8i': [14, 9, 2] })] }));
  eq([Y.lead, Y.first], ['You hit 75 balls over 2 range days.', 'These are your first numbers here. From next week they’re set against your usual.'], 'a first week says so');
  eq([Y.tiles.map((t) => t.sub), lines(Y.well).filter((t) => /best(s)?:/i.test(t) && /personal/.test(t))], [['69 of 75', '46 of 69', '8 iron'], []], 'with no usual to go by, and no records when there was nothing to beat');
  const few = letter(golfer({ sessions: [day('2026-12-30', { PW: [4, 1] })] }));
  eq([few.lead, lines(few.well), few.less, few.none, few.days], ['You hit 5 balls at the range on Wednesday.', ['You got out and played: every ball you hit is something to go by next time'], [], 'Too few balls to tell this time.', []], 'a few balls: nothing’s made of them');
}

section('the weekly email: rounds, tests and goals');
{
  const past = [round('aaaa', '2026-12-08', 'Lincoln Park', eighteen((i) => (i % 3 ? 1 : 2))), round('bbbb', '2026-12-19', 'Sharp Park', eighteen((i) => (i % 4 ? 1 : 2)))], now = round('cccc', '2027-01-02', 'Sharp Park', eighteen((i) => (i % 2 ? 1 : i === 4 ? -1 : 0)));
  const f = golfer({ stat_book_rounds: past.concat(now), personal_goals: [{ id: 'g1', text: 'Break 90', source: 'me', added: '2026-12-01', done: false }, { id: 'g2', text: 'Keep my head still', source: 'coach', added: '2026-12-01', done: false }] }), X = letter(f), S = BK.stats([now]);
  eq([X.lead, X.tiles, X.days, X.far], ['You played 18 holes at Sharp Park.', [], [], []], 'a week with only a round in it');
  eq(X.played, [{ head: `${S.score} (+${S.over}) at Sharp Park, Saturday`, sub: `${S.putts} putts, ${S.fairways.hit} of ${S.fairways.of} fairways, ${S.greens.hit} of ${S.greens.of} greens` }], 'its score and its numbers, as Rounds has them');
  eq(lines(X.well), ['You reached a goal: “Break 90”', 'Your best 18 holes yet: 80 (+8) at Sharp Park. Before that it was +23', 'On the course: 1 birdie and 8 pars'], 'a goal he reached comes first, then his best round');
  eq(lines(X.less), ['On the course: your approach shots cost you the most: 9 strokes', 'Missed drives go right: 5 of 5'], 'where the strokes went');
  eq([X.rounds.map((r) => [r.when, r.name, r.score, r.now]), X.index], [[['Dec 8', 'Lincoln Park', '96 (+24)', false], ['Dec 19', 'Sharp Park', '95 (+23)', false], ['Jan 2', 'Sharp Park', '80 (+8)', true]], `Handicap index: ${BK.handicap(f.stat_book_rounds).index.toFixed(1)} (unofficial)`], 'the rounds before it, and the index when there’s one');
  // the same goal, reached before the week or added after it, isn't news
  const g = (o) => lines(letter(Object.assign({}, f, { personal_goals: [Object.assign({ id: 'g1', text: 'Break 100', source: 'me', added: '2026-12-01', done: false }, o)] })).well).filter((t) => /goal/.test(t));
  eq([g({}), g({ text: 'Break 90' }).length, g({ text: 'Break 90', added: '2027-01-05' }), g({ text: 'Break 90', check: false })], [[], 1, [], []], 'only a goal reached that week, by the way the page measures it');

  const low = { 3: 4, 4: 2, 5: 1, 6: 1, 7: 1, 8: 0, 9: 0 }, high = { 3: 5, 4: 5, 5: 4, 6: 4, 7: 2, 8: 1, 9: 1 }, tests = (a, b, where) => letter(golfer({ short_game_tests: [putts('2026-12-20', a), putts('2026-12-31', b, where)] }));
  const up = tests(low, high), down = tests(high, low), other = tests(low, high, 'green');
  eq([up.lead, up.played[0].head, up.played[0].sub], ['You took the putting test.', 'Putting test, Thursday', `${SG.line(putts('2026-12-31', high))}. Dec 20: ${SG.line(putts('2026-12-20', low))}`], 'a putting test at home, against the last one');
  eq([lines(up.well), lines(down.less)], [['Putting from 3 to 6 ft: 18 of 20, up from 8 on Dec 20', 'Putting from 6 to 9 ft: 8 of 20, up from 2 on Dec 20'], ['Putting from 3 to 6 ft: 8 of 20, down from 18 on Dec 20', 'Putting from 6 to 9 ft: 2 of 20, down from 8 on Dec 20']], 'better and worse, when it’s more than luck');
  ok(!/Dec 20/.test(JSON.stringify([other.well, other.less, other.played])), 'a green is never set against a mat');
}

section('the weekly email: the family’s challenge, and somebody else’s email');
{
  const now = day('2026-12-30', { PW: [24, 1, 0, 7], '8i': [22, 2, 1], '6i': [19, 4, 2] }), f = golfer({ sessions: BEFORE.concat(now) });
  const other = (id, name, hit) => ({ id, name, sessions: [day('2026-12-05', { PW: [15, 15] }), day('2026-12-12', { '8i': [14, 16] }), day('2026-12-29', { PW: [hit, 30 - hit] })], tests: [] });
  const F = [{ id: 'dad', name: 'Dad', sessions: f.sessions, tests: [] }, other('matthew', 'M2', 19), other('brother', 'M3', 14)], T = WEEK.table(F, M);
  const X = letter(f, { id: 'dad', family: F }), Z = letter({ ...f, sessions: F[2].sessions }, { id: 'brother', family: F });
  eq([X.week.title, X.week.won, X.week.rows.map((r) => [r.name, r.score])], ['The family challenge: Keep it on line', `You won it with ${T[0].go.score}, where 50 is a usual week.`, T.map((r) => [r.who.id === 'dad' ? 'You' : r.who.name, String(r.go.score)])], 'the week’s table, as Home has it');
  ok(Z.week.won.startsWith('Dad won it with ') && Z.week.rows.some((r) => r.name === 'You') && !Z.week.rows.some((r) => r.name === 'M3'), 'each one’s own email calls him “you”', Z.week);
  ok(/^This week’s is Hit your number: how many /.test(X.week.next), 'and says what this week’s is', X.week.next);
  eq(letter({ ...f, sessions: BEFORE }, { id: 'dad', family: F, monday: '2026-12-07' }).week, null, 'there was no challenge before December 28');

  // somebody who isn't one of the family: nothing about them, or about how the site's kept
  const lone = letter(f), mail = L.letter({ id: null, file: f, family: null }, M, NEXT, { stop: 'abcd1234' });
  eq(lone.week, null, 'nobody else has a challenge');
  const all = (mail.subject + mail.html + mail.text).split(L.SITE).join('').replace(/font-family/g, '');
  ok(!/\b(dad|m2|m3|matthew|family|github|repositor|data file|firebase)/i.test(all), 'their email doesn’t name the family, or say where anything’s kept', /.{20}\b(dad|m2|m3|matthew|family|github|repositor|data file|firebase).{20}/i.exec(all));
  // a drill of each of the family's own, for the family
  ok(TIPS.dad && L.of({ id: 'dad', file: f, family: F }, M, NEXT).work.drill !== null, 'one of the family gets a drill from his own page');
}

section('the weekly email: its two copies');
{
  // everything someone could have typed has a tag in it
  const bad = '<img src=x onerror=alert(1)>"\'&', r = round('cccc', '2027-01-02', bad, eighteen((i) => i % 2)), now = day('2026-12-30', { PW: [24, 1, 0, 7], '8i': [22, 2, 1] });
  const f = golfer({ clubs: { PW: bad + ' wedge', '8i': '8 iron' }, sessions: BEFORE.concat(now), stat_book_rounds: [r], personal_goals: [{ id: 'g', text: 'Hit 10 in a row ' + bad, source: 'me', added: '2026-12-01', done: false }] });
  const mail = L.letter({ id: null, file: f, family: null }, M, NEXT, { stop: 'ab"><b', note: 'A <b>note</b>' }), html = mail.html;
  ok(html.indexOf('<img') < 0 && html.indexOf('<b>') < 0 && html.indexOf('"><b') < 0 && html.indexOf('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;') > 0, 'nothing typed on the site can be a tag in it');
  ok(mail.text.indexOf('at ' + bad + ', Saturday') > 0, 'and the plain copy has it as it was typed');
  const tags = [], open = [];   // (every tag closed, in order: a mail app won't mend it the way a browser does)
  html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(\/?)([a-z0-9]+)([^>]*)>/gi, (all, end, t) => { tags.push(t.toLowerCase()); if (/^(meta|br)$/i.test(t)) return ''; if (!end) open.push(t); else if (open.pop() !== t) ok(false, 'a tag that doesn’t match: ' + all); return ''; });
  eq([open, Array.from(new Set(tags)).filter((t) => 'html head meta title style body div table tr td th p h1 h2 h3 strong span a br'.split(' ').indexOf(t) < 0)], [[], []], 'its tags match, and they’re only the ones mail apps know');

  const full = L.letter({ id: null, file: golfer({ sessions: BEFORE.concat(now), stat_book_rounds: [round('aaaa', '2026-12-19', 'Sharp Park', eighteen(() => 1)), round('cccc', '2027-01-02', 'Lincoln Park', eighteen((i) => i % 2))], short_game_tests: [putts('2026-12-31', { 3: 5, 4: 5, 5: 4, 6: 4 })] }), family: null }, M, NEXT, { stop: 'abcd1234' });
  eq(Array.from(new Set(full.html.match(/(href|src)="[^"]*"/g))).filter((x) => x !== `href="${L.SITE}"` && x !== `href="${L.SITE}#stop=abcd1234"` && !/^href="https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}"$/.test(x)), [], 'its only links are the site, the one that stops it, and a coach’s video');
  ok(!/<script|<link|@import|url\(|https?:\/\/(?!matthewhong29\.github\.io\/KH-golf-shot-tracker\/|www\.youtube\.com\/watch)/i.test(full.html), 'nothing’s fetched when it’s opened, so nobody’s told it was');
  eq(Array.from(new Set(full.html.match(/font-size:\d+px/g))).map((x) => +x.match(/\d+/)[0]).filter((n) => n > 1 && n < 16), [], 'no small print');
  ok(full.html.length < 60000, 'short enough that Gmail shows all of it (it cuts them at 102 KB)', full.html.length);
  ok(full.text.indexOf('Stop these emails: ' + L.SITE + '#stop=abcd1234') > 0 && full.html.indexOf('Stop these emails') > 0, 'both say how to stop it');
  const src = fs.readFileSync(path.join(ROOT, 'scripts/weekly/letter.js'), 'utf8'), colour = Object.fromEntries(Array.from(src.matchAll(/\b([A-Z_0-9]+) = '(#[0-9a-f]{6})'/g)).map((m) => [m[1], m[2]]));
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  eq([['INK', '#ffffff'], ['INK2', '#ffffff'], ['MUTED', '#ffffff'], ['MUTED', '#fafbfc'], ['MUTED', colour.PAGE], ['GREEN', '#ffffff'], ['GREEN', colour.PAGE], ['AMBER', '#ffffff'], ['AMBER', '#fff4e4'], ['AMBER_DOT', '#ffffff']].filter(([c, on]) => !(ratio(colour[c], on) >= 4.5)), [], 'every colour of text is easy to read on what’s behind it');
  // each number on the page is in both copies
  const plain = full.html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<div style="display:none[\s\S]*?<\/div>/, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&zwnj;/g, '').replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const digits = (t) => Array.from(new Set(t.split(L.SITE + '#stop=abcd1234').join('').split(L.SITE).join('').replace(/https:\S+/g, '').match(/\d+(\.\d+)?/g))).sort();
  eq(digits(full.text).filter((n) => digits(plain).indexOf(n) < 0), [], 'the plain copy has no number the other one hasn’t');
}

section('the weekly email: the family’s own weeks');
{
  const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'players.json'), 'utf8')).players.map((p) => { const file = JSON.parse(fs.readFileSync(path.join(ROOT, p.file), 'utf8')); return { id: p.id, name: p.name, file, sessions: file.sessions, tests: file.short_game_tests || [] }; });
  let weeks = 0;
  const odd = [];
  F.forEach((p) => Array.from(new Set(p.sessions.concat(p.file.stat_book_rounds || []).map((s) => WEEK.mondayOf(s.date)))).filter(Boolean).forEach((m) => {
    const who = { id: p.id, file: p.file, family: F }, mail = L.letter(who, m, NEXT, { stop: 'x' }), range = p.sessions.filter((s) => WEEK.mondayOf(s.date) === m && !C.dateApprox(s));
    if (!mail) { if (range.some((s) => C.sessionShots(s).length)) odd.push(p.id + ' ' + m + ': no email'); return; }
    weeks++;
    const N = C.sessionNumbers(range), t = mail.text;
    if (/undefined|NaN|null|\[object|Infinity/.test(t + mail.html)) odd.push(p.id + ' ' + m + ': a hole in it');
    if (N.balls && t.indexOf(`hit ${N.balls} ball`) < 0) odd.push(p.id + ' ' + m + ': the balls');
    if (N.solid && t.indexOf(`Solid: ${C.roundHalfEven(N.solid.pct, 0)}%`) < 0) odd.push(p.id + ' ' + m + ': solid');
    if (N.line && t.indexOf(`On line: ${C.roundHalfEven(N.line.pct, 0)}%`) < 0) odd.push(p.id + ' ' + m + ': on line');
    if (N.best && t.indexOf(`Longest: ${C.roundHalfEven(N.best.carry_yds, 0)} yds`) < 0) odd.push(p.id + ' ' + m + ': the longest');
    if (F.some((x) => x.file.player && x.file.player.name && !/^(Dad|M2|M3)$/.test(x.file.player.name) && t.split(L.SITE).join('').indexOf(x.file.player.name) >= 0)) odd.push(p.id + ' ' + m + ': a real name');
  }));
  ok(weeks >= 9, 'there are weeks to try it on', weeks);
  eq(odd, [], 'every week of theirs makes an email, with the numbers Stats has');
}

// ----- An email as it's sent -----
// What a mail app makes of one: { headers, copies: { 'text/plain': …, 'text/html': … } }.
const unplain = (t) => Buffer.from(t.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8').replace(/\r\n/g, '\n');
function opened(raw) {
  const cut = raw.indexOf('\r\n\r\n'), headers = Object.fromEntries(raw.slice(0, cut).split('\r\n').map((h) => { const i = h.indexOf(': '); return [h.slice(0, i), h.slice(i + 2)]; }));
  const edge = /boundary="([^"]+)"/.exec(headers['Content-Type'])[1], copies = {};
  raw.slice(cut + 4).split('--' + edge).slice(1, -1).forEach((p) => { const i = p.indexOf('\r\n\r\n'); copies[/Content-Type: ([\w/]+)/.exec(p)[1]] = unplain(p.slice(i + 4).replace(/\r\n$/, '')); });
  return { headers, copies, ends: raw.endsWith('--' + edge + '--\r\n') };
}
section('the weekly email: as mail servers take it');
{
  eq(['a@b.co', 'first.last+golf@school.edu', 'x@y', 'a b@c.co', 'a@b.co\r\nRCPT TO:<z@z.co>', '<a@b.co>', 'a@b.co, c@d.co', '"a"@b.co', 'é@b.co', '', null, 'a@b..co', 'a'.repeat(250) + '@b.co'].map(POST.okAddress), [true, true, ...Array(11).fill(false)], 'only plain addresses, so none can add a line of its own');
  const odd = ['', 'plain', 'a = b', 'ends in a space ', 'tab\there', '.', '..two', '— “curly” ✓ ▲ é', 'x'.repeat(200), '✓'.repeat(60), 'a\r\nb\rc\n\nd', 'spaces ' + ' '.repeat(90)].join('\n'), sent = POST.plain(odd);
  eq(unplain(sent), odd.replace(/\r\n?/g, '\n'), 'any text at all comes out as it went in');
  eq(sent.split('\r\n').filter((l) => l.length > 76 || /[^\x20-\x7e]/.test(l) || / $/.test(l)), [], 'in plain letters, 76 to a line at most, with no space on the end of one');
  const m = { from: { name: 'The H Golf Shot Tracker', at: 'site@example.com' }, to: 'someone@example.com', subject: 'Your golf week\r\nBcc: other@example.com', html: '<p>H✓</p>\n', text: 'T ✓\n', stop: L.SITE + '#stop=abcd1234', now: Date.parse('2027-01-05T01:41:00Z') };
  const x = opened(POST.compose(m)), h = x.headers;
  eq([h.From, h.To, h.Subject, h.Date, h.Bcc], ['"The H Golf Shot Tracker" <site@example.com>', 'someone@example.com', 'Your golf week Bcc: other@example.com', 'Tue, 05 Jan 2027 01:41:00 +0000', undefined], 'who it’s from and to, and one subject however it’s written');
  ok(/^<[\w-]+@example\.com>$/.test(h['Message-ID']) && h['List-Unsubscribe'] === `<${m.stop}>` && h['Auto-Submitted'] === 'auto-generated' && h['MIME-Version'] === '1.0', 'with the link that stops it where mail apps look for one', h);
  eq([x.copies, x.ends], [{ 'text/plain': m.text, 'text/html': m.html }, true], 'and both copies');
}

// A pretend Gmail: it keeps what it's handed. says: what it answers next time it's told a word ({ RCPT: ['550 …'] });
// cuts: the words it hangs up at, once each ('END' is the dot that ends an email, 'HELLO' before a word's said).
function gmail(o) {
  const me = Object.assign({ mail: [], talks: 0, told: [], says: {}, cuts: [], quiet: [], pass: 'abcdefghijklmnop' }, o), socks = [];
  const server = net.createServer((s) => {
    let text = '', email = false, from = '', to = '';
    me.talks++; socks.push(s);
    const answer = (word, line) => {
      if (me.quiet.indexOf(word) >= 0) return false;
      if (me.cuts.indexOf(word) >= 0) { me.cuts.splice(me.cuts.indexOf(word), 1); s.destroy(); return false; }
      const said = (me.says[word] || []).shift() || line;
      s.write(said + '\r\n');
      return /^[23]/.test(said);
    };
    answer('HELLO', '220 smtp.example.com ESMTP');
    s.on('error', () => {});
    s.on('data', (d) => {
      text += d.toString('latin1');
      for (;;) {
        if (email) {
          const i = text.indexOf('\r\n.\r\n');
          if (i < 0) return;
          const raw = text.slice(0, i + 2).replace(/^\./gm, '');
          text = text.slice(i + 5); email = false;
          if (answer('END', '250 2.0.0 OK')) me.mail.push({ from, to, raw });
          continue;
        }
        const i = text.indexOf('\r\n');
        if (i < 0) return;
        const line = text.slice(0, i), word = line.split(/[ :]/)[0];
        text = text.slice(i + 2); me.told.push(line);
        if (word === 'EHLO') answer(word, '250-smtp.example.com at your service\r\n250-SIZE 35882577\r\n250 AUTH LOGIN PLAIN');
        else if (word === 'AUTH') answer(word, Buffer.from(line.split(' ')[2], 'base64').toString() === `\0site@example.com\0${me.pass}` ? '235 2.7.0 Accepted' : '535-5.7.8 Username and Password not accepted for site@example.com\r\n535 5.7.8 no');
        else if (word === 'MAIL') { from = /<(.*)>/.exec(line)[1]; answer(word, '250 2.1.0 OK'); }
        else if (word === 'RCPT') { to = /<(.*)>/.exec(line)[1]; answer(word, '250 2.1.5 OK'); }
        else if (word === 'DATA') email = answer(word, '354 Go ahead');
        else if (word === 'QUIT') answer(word, '221 2.0.0 closing');
        else answer(word, '502 5.5.1 Unrecognized command');
      }
    });
  });
  return new Promise((yes) => server.listen(0, '127.0.0.1', () => { me.port = server.address().port; me.stop = () => { socks.forEach((s) => s.destroy()); server.close(); }; me.connect = () => net.connect(me.port, '127.0.0.1'); yes(me); }));
}
async function gmailTests() {
  // (it waits as long as the real one does for an answer, but for the two tests with none: the other tests can keep this computer busy for seconds)
  const FAST = [1, 1, 1], G = async (o, more) => { const g = await gmail(o); return [g, POST.mailer(Object.assign({ user: 'site@example.com', pass: 'abcdefghijklmnop', connect: g.connect, waits: FAST }, more))]; };
  const how = (p) => p.then(() => 'sent', (e) => `${e.code} ${e.said}`);
  section('the weekly email: handing it to Gmail (a pretend one)');
  {
    const [g, m] = await G(), a = POST.compose({ from: { name: 'X', at: 'site@example.com' }, to: 'a@example.com', subject: 'S', html: '<p>.</p>', text: '.\n..\n.dots', stop: 'x', now: 0 });
    eq([await how(m.send('a@example.com', a)), await how(m.send('b@example.com', a))], ['sent', 'sent'], 'two emails');
    eq([g.talks, g.mail.map((x) => [x.from, x.to]), g.mail.every((x) => x.raw === a), opened(g.mail[0].raw).copies['text/plain']], [1, [['site@example.com', 'a@example.com'], ['site@example.com', 'b@example.com']], true, '.\n..\n.dots'], 'both in one talk, each as it was written, lines of dots and all');
    eq(await how(m.send('a@example.com>\r\nRCPT TO:<c@example.com', a)), 'ADDRESS 0', 'an address with a line of its own in it isn’t said at all');
    m.done(); g.stop();
  }
  const once = async (o, more) => { const [g, m] = await G(o, more), r = await how(m.send('a@example.com', 'Subject: x\r\n\r\nhello\r\n')); m.done(); g.stop(); return [r, g.mail.length, g.talks]; };
  eq(await once({ pass: 'something else!!' }), ['SIGN_IN 535', 0, 1], 'an app password it won’t take: said once, and not tried again');
  eq(await once({ says: { AUTH: ['454 4.7.0 Too many login attempts'] } }), ['sent', 1, 2], 'too busy to sign in: tried again');
  eq(await once({ says: { MAIL: ['421 4.7.0 Try again later'], RCPT: ['450 4.2.1 rate'] } }), ['sent', 1, 3], 'not now: tried again, each time from the start');
  eq(await once({ says: { DATA: Array(9).fill('451 4.3.0 later') } }), ['BUSY 451', 0, 4], 'and not for ever');
  eq(await once({ says: { RCPT: ['550 5.1.1 a@example.com does not exist'] } }), ['ADDRESS 550', 0, 1], 'an address it won’t have');
  eq(await once({ says: { END: ['550 5.4.5 Daily user sending limit exceeded'] } }), ['REFUSED 550', 0, 1], 'an email it won’t have');
  eq(await once({ cuts: ['HELLO', 'EHLO', 'RCPT'] }), ['sent', 1, 4], 'the line dropping before the email’s gone: tried again');
  eq(await once({ cuts: ['END'] }), ['MAYBE 0', 0, 1], 'and dropping after it has: never sent twice');
  eq(await once({ quiet: ['MAIL'] }, { slow: 40, waits: [1] }), ['NO_GMAIL 0', 0, 2], 'no answer');
  eq(await once({ quiet: ['END'] }, { slower: 40 }), ['MAYBE 0', 0, 1], 'or none once it’s gone');
  eq(await how(POST.mailer({ user: 'site@example.com', pass: 'x', connect: () => net.connect(1, '127.0.0.1'), waits: [1] }).send('a@example.com', 'x')), 'NO_GMAIL 0', 'nobody there at all');
  {
    const [g, m] = await G(), a = 'Subject: x\r\n\r\nhello\r\n';
    g.says.RCPT = ['550 5.1.1 no'];
    eq([await how(m.send('a@example.com', a)), await how(m.send('b@example.com', a)), g.mail.map((x) => x.to)], ['ADDRESS 550', 'sent', ['b@example.com']], 'one that’s refused doesn’t stop the next');
    m.done(); g.stop();
  }
  // the real one: Gmail's own address, over TLS, with its certificate checked
  eq(POST.GMAIL, { host: 'smtp.gmail.com', port: 465 }, 'it’s Gmail’s own server');
  ok(!/rejectUnauthorized|NODE_TLS/.test(['post', 'people'].map((f) => fs.readFileSync(path.join(ROOT, 'scripts/weekly', f + '.js'), 'utf8')).join('')), 'and nothing skips the check that it is');
}
global.T.wait.push(() => gmailTests().catch((err) => ok(false, 'the weekly email, Gmail: ' + (err && err.stack || err))));

// ----- Who's asked, and the job itself -----
const ACCOUNT = require('../js/account.js');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const PROJECT = ACCOUNT.CONFIG.projectId, WHO = 'weekly@example.iam.gserviceaccount.com';
const KEY = JSON.stringify({ type: 'service_account', project_id: PROJECT, private_key_id: 'k1', private_key: privateKey, client_email: WHO });
const NOW = Date.parse('2027-01-05T01:41:00Z');   // Monday, January 4, 5:41 pm in California
// A pretend Firebase with these people in it: [{ name, email, weekly, sure, family, file }].
async function town(list) {
  const cl = cloud({ now: () => NOW }), uids = {};
  for (const p of list) {
    let kept = null;
    const acc = ACCOUNT.make({ config: { apiKey: 'a-key', projectId: PROJECT }, fetch: cl.fetch, keep: { get: () => kept, set: (v) => { kept = v; } }, now: () => NOW });
    await acc.create({ name: p.name, email: p.email, password: 'a long password', weekly: p.weekly, family: p.family || null });
    if (p.sure) { cl.byEmail(p.email).sure = true; await acc.confirmed(); }
    if (p.file) await acc.putFile(typeof p.file === 'string' ? p.file : JSON.stringify(p.file), null);
    uids[p.name] = acc.me().uid;
  }
  cl.service = { email: WHO, key: publicKey };
  cl.asked.length = 0;
  return { cl, uids };
}
const fail = (p) => p.then(() => 'fine', (e) => `${e.code} ${e.said || 0}`);
async function peopleTests() {
  section('the weekly email: who’s asked for it, out of a pretend Firebase');
  const file = golfer({ sessions: BEFORE.concat(day('2026-12-30', { PW: [20, 5] })) }), big = JSON.stringify(golfer({ pad: '✓'.repeat(ACCOUNT.PIECE * 2) }));
  const { cl, uids } = await town([{ name: 'Sam', email: 'sam@example.com', weekly: true, sure: true, file }, { name: 'Alex', email: 'alex@example.com', weekly: true, sure: false, file }, { name: 'Kim', email: 'kim@example.com', weekly: false, sure: true, file },
    { name: 'One of them', email: 'one@example.com', weekly: true, sure: true, family: 'dad' }, { name: 'Big', email: 'big@example.com', weekly: false, sure: true, file: big }]);
  const reader = (o) => PEOPLE.reader(Object.assign({ key: KEY, project: PROJECT, fetch: cl.fetch, now: NOW, waits: [1, 1, 1] }, o)), r = reader();
  const all = (await r.people()).sort((a, b) => (a.name < b.name ? -1 : 1));
  eq(all, [{ uid: uids.Alex, name: 'Alex', email: 'alex@example.com', sure: false, family: null }, { uid: uids['One of them'], name: 'One of them', email: 'one@example.com', sure: true, family: 'dad' }, { uid: uids.Sam, name: 'Sam', email: 'sam@example.com', sure: true, family: null }], 'only the ones who’ve ticked the box');
  eq([JSON.stringify(await r.file(uids.Sam)) === JSON.stringify(file), JSON.stringify(await r.file(uids.Big)) === big, await r.file(uids['One of them'])], [true, true, {}], 'their golf, in however many pieces it’s kept; none yet is an empty file');
  eq(cl.asked, ['token', 'runQuery', 'batchGet', 'batchGet', 'batchGet', 'batchGet'], 'one pass does for the lot, and it only ever reads');
  // half of one save and half of another
  const piece = `projects/${PROJECT}/databases/(default)/documents/people/${uids.Big}/file/1`, was = cl.docs.get(piece);
  cl.docs.set(piece, { ...was, fields: { ...was.fields, stamp: { stringValue: 'another' } } });
  eq(await fail(r.file(uids.Big)), 'NO_GOOGLE 0', 'pieces of two saves are never put together');
  cl.docs.set(piece, was);

  const note = PEOPLE.note(JSON.parse(KEY), NOW).split('.'), says = JSON.parse(Buffer.from(note[1], 'base64url'));
  eq([says, crypto.verify('RSA-SHA256', Buffer.from(note[0] + '.' + note[1]), publicKey, Buffer.from(note[2], 'base64url'))], [{ iss: WHO, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: NOW / 1000, exp: NOW / 1000 + 3600 }, true], 'the note Google swaps for a pass, signed with the key');
  const other = (o) => JSON.stringify(Object.assign(JSON.parse(KEY), o));
  eq([await fail(reader({ key: 'hello' }).people()), await fail(reader({ key: '{}' }).people()), await fail(reader({ key: other({ private_key: 'x' }) }).people()), await fail(reader({ key: other({ project_id: 'another' }) }).people()), await fail(reader({ key: other({ client_email: 'x@example.com' }) }).people())],
    ['KEY_JSON 0', 'KEY_JSON 0', 'KEY_JSON 0', 'KEY_PROJECT 0', 'KEY 400'], 'a key that isn’t one, another project’s, and one Google won’t take');
  cl.service.role = false;
  eq(await fail(reader().people()), 'KEY_ROLE 403', 'a key that isn’t let into the database');
  cl.service.role = true; cl.full = true;
  eq(await fail(reader().people()), 'FULL 429', 'the day’s free use spent: not asked again');
  cl.full = false; cl.down = true;
  eq(await fail(reader().people()), 'NO_GOOGLE 0', 'no way through');
  cl.down = false;
  let bad = 2;
  eq((await reader({ fetch: (u, q) => (bad-- > 0 ? Promise.resolve(new Response('busy', { status: 503 })) : cl.fetch(u, q)) }).people()).length, 3, 'a busy moment: asked again');
}

// A pretend GitHub: the job's own runs, each with the steps it got to.
const github = (runs) => async (url) => {
  const u = new URL(url), id = /\/runs\/(\d+)\/jobs$/.exec(u.pathname);
  if (runs === 'down') return new Response('{}', { status: 502 });
  if (id) return Response.json({ jobs: [{ name: 'send', steps: runs.find((r) => r.id === +id[1]).steps }] });
  return Response.json({ workflow_runs: /\/repos\/someone\/something\/actions\/workflows\/weekly\.yml\/runs$/.test(u.pathname) && u.searchParams.get('created') ? runs.map((r) => ({ id: r.id, created_at: r.at })) : [] });
};
const step = (how) => [{ name: 'Write them and send them', conclusion: 'success' }, { name: JOB.GONE, conclusion: how }];
async function jobTests() {
  section('the weekly email: the job');
  eq(['2027-01-04', '2027-01-05', '2027-01-10', '2027-01-11'].map(JOB.lastWeek), [M, M, M, '2027-01-04'], 'the last whole week, whichever day it runs');
  eq([JOB.dayThere(NOW), JOB.dayThere(Date.parse('2027-01-05T07:59:00Z')), JOB.dayThere(Date.parse('2027-01-05T08:00:00Z')), JOB.startThere('2027-01-04'), JOB.startThere('2027-07-05')], ['2027-01-04', '2027-01-04', '2027-01-05', '2027-01-04T08:00:00.000Z', '2027-07-05T07:00:00.000Z'], 'by California’s clock, winter and summer');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-')), now = day('2026-12-30', { PW: [20, 5] }), file = golfer({ sessions: BEFORE.concat(now) });
  fs.mkdirSync(path.join(root, 'data'));
  const put = (f, v) => fs.writeFileSync(path.join(root, f), JSON.stringify(v)), theirs = golfer({ sessions: BEFORE.concat(day('2026-12-29', { '8i': [22, 8] })) });
  put('data/players.json', { players: [['dad', 'Dad'], ['matthew', 'M2'], ['brother', 'M3']].map(([id, name]) => ({ id, name, file: `data/${id}.json` })) });
  put('data/dad.json', theirs); put('data/matthew.json', golfer({ sessions: BEFORE })); put('data/brother.json', golfer());
  const PEOPLE1 = [{ name: 'Sam', email: 'sam@example.com', weekly: true, sure: true, file }, { name: 'Alex', email: 'alex@example.com', weekly: true, sure: false, file }, { name: 'Kim', email: 'kim@example.com', weekly: false, sure: true, file },
    { name: 'Pat', email: 'pat@example.com', weekly: true, sure: true, file: golfer({ sessions: BEFORE }) }, { name: 'Robin', email: 'robin@example.com', weekly: true, sure: true }, { name: 'One of them', email: 'one@example.com', weekly: true, sure: true, family: 'dad' }];
  const { cl, uids } = await town(PEOPLE1);
  // runs it. o: { env, runs (GitHub's), mail (the pretend Gmail's o) } → what it ended with, printed, sent, and whether it said this week's have gone
  const go = async (o = {}) => {
    const g = await gmail(o.mail), out = path.join(root, 'out'), printed = [];
    fs.writeFileSync(out, '');
    const code = await JOB.run({ env: Object.assign({ GITHUB_EVENT_NAME: 'schedule', FIREBASE_KEY: KEY, GMAIL_ADDRESS: 'site@example.com ', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop', GITHUB_REPOSITORY: 'someone/something', GITHUB_TOKEN: 't', GITHUB_OUTPUT: out }, o.env), now: NOW, root, waits: [1, 1, 1], say: (l) => printed.push(l),
      mail: { connect: g.connect }, fetch: (u, q) => (/^https:\/\/api\.github\.com\//.test(u) ? github(o.runs || [])(u, q) : cl.fetch(u, q)) });
    g.stop();
    return { code, printed, mail: g.mail.map((x) => ({ to: x.to, ...opened(x.raw) })), talks: g.talks, handed: g.told.filter((l) => l === 'DATA').length, gone: fs.readFileSync(out, 'utf8') };
  };
  const hand = { GITHUB_EVENT_NAME: 'workflow_dispatch' }, first = await go();
  eq([first.code, first.printed, first.gone, first.talks], [0, [JOB.DONE.everyone], 'gone=yes\n', 1], 'Monday evening: it goes, and says only that it has');
  eq(first.mail.map((x) => x.to).sort(), ['one@example.com', 'sam@example.com'], 'to the ones who’ve ticked the box, confirmed the address and played that week, and nobody else');
  const sam = first.mail.find((x) => x.to === 'sam@example.com'), dad = first.mail.find((x) => x.to === 'one@example.com');
  eq([sam.copies['text/plain'], sam.headers.Subject, sam.headers.From], [L.letter({ id: null, file, family: null }, M, NEXT, { stop: uids.Sam.slice(0, 8) }).text, 'Your golf week, Dec 28 to Jan 3', '"The H Golf Shot Tracker" <site@example.com>'], 'each with their own week, out of their account');
  eq([sam.headers['List-Unsubscribe'], dad.headers['List-Unsubscribe']], [`<${L.SITE}#stop=${uids.Sam.slice(0, 8)}>`, `<${L.SITE}#stop=${uids['One of them'].slice(0, 8)}>`], 'and a link that stops only their own');
  ok(/You hit 30 balls at the range on Tuesday\./.test(dad.copies['text/plain']) && /THE FAMILY CHALLENGE/.test(dad.copies['text/plain']) && !/FAMILY/.test(sam.copies['text/plain']), 'one of the family’s comes from his data file, with the challenge');

  const again = await go({ runs: [{ id: 7, at: '2027-01-05T01:41:30Z', steps: step('success') }] });
  eq([again.code, again.printed, again.mail, again.gone], [0, [JOB.DONE.before], [], ''], 'two hours later: they’ve gone, so nothing more does');
  const missed = [step('skipped'), [], step('success')].map((s, i) => go({ runs: [{ id: 7, at: i === 2 ? '2027-01-04T07:59:59Z' : '2027-01-05T01:41:30Z', steps: s }] }));
  eq((await Promise.all(missed.slice(0, 1))).concat(await missed[1], await missed[2]).map((r) => r.mail.length), [2, 2, 2], 'a first run that didn’t get that far, or last week’s, doesn’t count');
  const lost = await go({ runs: 'down' });
  eq([lost.code, lost.printed, lost.mail], [1, ['::error::' + JOB.SAYS.NO_GITHUB], []], 'not knowing whether they’ve gone, it sends none');

  const none = await go({ env: { FIREBASE_KEY: '', GMAIL_APP_PASSWORD: ' ' } }), asked = await go({ env: { ...hand, WHO: 'Just me, as a test', FIREBASE_KEY: '', GMAIL_APP_PASSWORD: undefined } });
  eq([[none.code, none.printed, none.gone], [asked.code, asked.printed]], [[0, [JOB.DONE.unset], ''], [1, [`::error::${JOB.SAYS.MISSING} FIREBASE_KEY, GMAIL_APP_PASSWORD.`]]], 'before it’s set up: nothing on its own, and what’s missing when it’s run by hand');

  const test = await go({ env: { ...hand, WHO: 'Just me, as a test' } }), t = test.mail[0];
  eq([test.code, test.printed, test.gone, test.mail.length, t.to, t.headers.Subject], [0, [JOB.DONE.test], '', 1, 'site@example.com', 'Test: Your golf week, Dec 28 to Jan 3'], 'a test only goes to the address it’s from');
  ok(t.copies['text/plain'].startsWith('This is a test, and it only came to you. It’s Dad’s week, the family’s latest with golf in it.\nAsked for it so far: ') && ['Sam', 'Alex (hasn’t confirmed the address yet)', 'Pat', 'Robin', 'One of them'].every((n) => t.copies['text/plain'].split('\n')[1].indexOf(n) > 0) && !/Kim/.test(t.copies['text/plain']), 'with whose week it is, and who’s asked for it', t.copies['text/plain'].slice(0, 300));
  ok(t.headers['List-Unsubscribe'] === `<${L.SITE}#stop=test>`, 'its stop link has nobody to stop');
  eq((await go({ env: { ...hand, WHO: 'Everyone, please' } })).mail.map((x) => x.to), ['site@example.com'], 'a choice it doesn’t know is a test too');
  eq((await go({ env: { ...hand, WHO: JOB.EVERYONE } })).mail.length, 2, 'and run by hand for everyone, it goes to everyone');

  // things going wrong: the others still get theirs, it's never twice, and GitHub tells Matthew it failed
  const kept = cl.docs.get(`projects/${PROJECT}/databases/(default)/documents/people/${uids.Sam}/file/0`).fields, was = kept.text;
  kept.text = { stringValue: JSON.stringify(Object.assign({}, file, { clubs: { PW: { a: 1 } } })) };
  const broken = await go();
  kept.text = was;
  eq([broken.code, broken.printed, broken.gone, broken.mail.map((x) => x.to)], [1, ['::error::' + JOB.SAYS.OTHER], 'gone=yes\n', ['one@example.com']], 'somebody’s data it can’t make sense of');
  const shut = await go({ mail: { pass: 'something else!!' } });
  eq([shut.code, shut.printed, shut.gone, shut.mail, shut.talks], [1, [`::error::${JOB.SAYS.SIGN_IN} (It said 535.)`], '', [], 1], 'an app password that’s stopped working: asked once, and the next run tries again');
  const dropped = await go({ mail: { cuts: ['END'] } });
  eq([dropped.code, dropped.printed, dropped.gone, dropped.mail.length, dropped.handed], [1, ['::error::' + JOB.SAYS.MAYBE], 'gone=yes\n', 1, 2], 'an email that may have gone isn’t sent again, and the next one still goes');
  cl.service.role = false;
  const barred = await go();
  eq([barred.code, barred.printed, barred.gone], [1, [`::error::${JOB.SAYS.KEY_ROLE} (It said 403.)`], ''], 'a key that can’t read the database');
  cl.service.role = true;
  eq((await go({ env: { GMAIL_ADDRESS: 'not an address' } })).printed, ['::error::' + JOB.SAYS.ADDRESS_OURS], 'an address that isn’t one');

  // nothing about anybody in what it prints, whatever happens (the log is public)
  const lines1 = [first, again, lost, none, asked, test, broken, shut, dropped, barred].flatMap((r) => r.printed), known = Object.values(JOB.DONE).concat(Object.values(JOB.SAYS));
  eq(lines1.filter((l) => known.indexOf(l.replace(/^::error::/, '').replace(/ \(It said \d+\.\)$/, '').replace(/ [A-Z_, ]+\.$/, '')) < 0), [], 'everything it prints is one of its own sentences');
  ok(!/\.(message|stack)\b/.test(['weekly-email.js', 'weekly/post.js', 'weekly/people.js'].map((x) => fs.readFileSync(path.join(ROOT, 'scripts', x), 'utf8')).join('')), 'and never what a fault or a server said');
  fs.rmSync(root, { recursive: true });

  // the workflow and the job have to agree
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/weekly.yml'), 'utf8');
  eq([JOB.NEEDS.every((k) => yml.indexOf(`${k}: \${{ secrets.${k} }}`) > 0), yml.indexOf(`- name: ${JOB.GONE}\n        if: always() && steps.post.outputs.gone == 'yes'`) > 0, yml.indexOf(`- ${JOB.EVERYONE}\n`) > 0, yml.split('secrets.').length - 1], [true, true, true, 3], 'the workflow gives it what it needs, and has the step it looks for');
  ok(!/pull_request|push:/.test(yml) && /permissions:\n {2}contents: read\n {2}actions: read\n/.test(yml) && !/: write/.test(yml), 'it only runs on its schedule or by hand, and can’t change anything here');
  eq(yml.match(/cron: '[^']+'/g), ['cron: \'41 1 * * 2\'', 'cron: \'41 3 * * 2\''], 'Monday evening in California, twice');
}
global.T.wait.push(() => peopleTests().then(jobTests).catch((err) => ok(false, 'the weekly email, the job: ' + (err && err.stack || err))));
