// Tests for Home (js/home.js): how long ago, the news from the last session, the one thing to work
// on and something to try, with the numbers it shares with Stats (C.mainSession, C.sessionNumbers).
// scripts/home-check.js taps its buttons in a browser. Loaded by tests/core.test.js, which runs them
// all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const H = require('../js/home.js');
const P = require('../js/plan.js');
const BK = require('../js/book.js');
const G = require('../js/goals.js');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');

section('Home');

// ----- How long ago -----
{
  const at = (d) => H.ago(d, '2026-12-28');
  eq(['2026-12-28', '2026-12-27', '2026-12-26', '2026-12-15', '2026-12-14', '2026-12-06', '2026-10-30', '2026-10-29', '2026-08-16', '2025-01-28', '2025-01-27', '2024-06-01'].map(at),
    ['today', 'yesterday', '2 days ago', '13 days ago', '2 weeks ago', '3 weeks ago', '8 weeks ago', '2 months ago', '4 months ago', '23 months ago', '2 years ago', '3 years ago'], 'how long ago a day was');
  eq([at('2026-12-29'), at(''), at(undefined), at('Dec 6')], ['', '', '', ''], 'a day still to come, or none: nothing');
}

// ----- The news: two lines at most, what says most first -----
{
  const up = { dir: 'up', text: '12 points vs Nov 29' }, down = { dir: 'down', text: '9 points vs Nov 29' }, same = { text: 'About the same as Nov 29' }, b = { head: '73% on line', text: 'your straightest day (46 of 63)' };
  const say = (x) => H.news(x).map((n) => `${n.kind}: ${n.lead}: ${n.text}`);
  eq(say({ bests: [b], solid: up, line: down, run: 16 }), ['best: New personal best: 73% on line, your straightest day (46 of 63)', 'up: Solid contact up: 12 points vs Nov 29'], 'a record first, then what went up');
  eq(say({ bests: [b, b, b, b], solid: null, line: null, run: 16 }), ['best: 4 new personal bests: 73% on line, your straightest day (46 of 63), and 3 more', 'run: Best run: 16 solid, on-line shots in a row'], 'several records: the first, and how many more; the run fills the second line');
  eq(say({ bests: [], solid: down, line: up, run: 20 }), ['up: On line up: 12 points vs Nov 29', 'down: Solid contact down: 9 points vs Nov 29'], 'up before down, and both before the run');
  eq(say({ solid: same, line: same, run: 9 }), ['same: Solid contact and on line: about the same as Nov 29', 'run: Best run: 9 solid, on-line shots in a row'], 'nothing changed: both in one line');
  eq(say({ solid: down, line: same, run: 4 }), ['down: Solid contact down: 9 points vs Nov 29'], 'a change says enough without the one that didn’t; a run under 5 isn’t news');
  eq(say({ solid: null, line: null, run: 0 }), [], 'no session to set it against, and no run: nothing');
}

// ----- The one thing to work on -----
{
  const TODAY = '2026-06-20';
  const shots = (club, n, carry, off = 0) => Array.from({ length: n }, (_, i) => ({ id: `${club}-${i}`, time: '10:00', club, carry_yds: carry + (i % 3) - 1, total_yds: carry + 5, ball_speed_mph: Math.round(carry * 0.72), launch_deg: null, offline_ft: i < off ? 70 : 6 }));
  const session = (date, list) => ({ id: date + '-toptracer', date, device: 'Toptracer Range', shots: list });
  const me = (sessions, have) => {
    const clubs = {};
    sessions.slice().sort(C.compareSessions).forEach((s) => { const e = C.clubData([s]); Object.keys(e).forEach((c) => { clubs[c] = { entry: e[c], typical: Math.round(C.median(e[c].solid.map((x) => x.carry_yds))), last: s.date, date: s.date }; }); });
    return { clubs, have: have || Object.keys(clubs), matrix: {}, combine: { targets: [] }, equipment: null, today: TODAY };
  };
  const base = [['PW', 95], ['9i', 108], ['8i', 120], ['7i', 132], ['6i', 144], ['5hy', 160]];
  const good = me([session('2026-06-10', [].concat(...base.map(([c, y]) => shots(c, 12, y))))]);
  const wide = me([session('2026-06-10', [].concat(...base.map(([c, y]) => shots(c, 12, y, c === '7i' ? 8 : 0))))]);
  const old = me([session('2026-03-01', [].concat(...base.map(([c, y]) => shots(c, 12, y)))), session('2026-06-10', shots('PW', 12, 95))]);
  const w = { key: 'putting', name: 'Putting', tied: ['putting'], names: ['Putting'], strokes: 6, per18: 5, clear: true }, course = (o, date = '2026-06-12') => ({ w: Object.assign({}, w, o), date, rounds: 3 });

  const a = H.work(wide, null);
  eq([a.kind, a.club, a.date, a.focus.kind], ['club', '7i', '2026-06-10', 'direction'], 'the club that needs it most, with what to work on and the day it comes from');
  eq(a.club, P.needs(wide)[0].club, 'the same club the range plan starts with');
  eq(P.build(wide, 60, {}).blocks.find((b) => b.id === 'work').club, '7i', '(the plan’s own first block)');
  eq(H.work(good, null).kind, 'ok', 'every club on target: it says so');
  const f = H.work(old, null);
  eq([f.kind, f.clubs.length, f.of, f.last, P.bagCheck(old), P.bagCheck(wide)], ['fresh', 5, 6, '2026-03-01', true, false], 'most of the bag has old numbers: fresh ones first, with how old the newest of them are');
  eq(H.work(old, course()).kind, 'course', 'what cost him most on the course comes before either');
  eq([H.work(wide, course({ key: 'short' })).kind, H.work(wide, course({ key: 'approach' })).kind, H.work(wide, course({ key: 'tee' })).kind], ['course', 'club', 'club'], 'putting and the short game do (the range can’t see them); a drive or an approach is the range’s to say');
  eq([H.work(wide, course({ clear: false })).kind, H.work(wide, course({ tied: ['putting', 'short'] })).kind, H.work(wide, course({}, '2026-05-01')).kind], ['club', 'club', 'club'], 'not when nothing stands out, two parts tie, or the last round was over 6 weeks ago');
  eq(H.work(me([]), course()).kind, 'course', 'no range numbers yet: the course can still say');
  eq([H.work(me([]), null), H.work(null, null)], [null, null], 'nothing to go on yet: nothing');
  eq(H.work(me([session('2026-06-10', shots('7i', 1, 132))]), null), null, 'one ball isn’t enough to judge a club by');
  // a real card, through the stat book's own sums: three-putts all day
  const hole = (putts) => ({ n: 1, par: 4, tee: { to: 'fairway' }, app: { to: 'green' }, putts });
  const S = BK.stats([{ cards: [3, 3, 3, 3, 2, 2, 2, 2, 2].map(hole) }]);
  eq(H.work(wide, { w: BK.weakness(S), date: '2026-06-12', rounds: 1 }).w.key, 'putting', 'the stat book’s weakness fits');
}

// ----- Something to try: one a day, never one he's used -----
{
  const ids = (l) => l.map((t) => t.id), all = ids(H.TRIES), day = (n) => new Date(Date.UTC(2026, 3, 1 + n)).toISOString().slice(0, 10);
  eq(new Set(all).size, all.length, 'every one has its own name');
  ok(H.TRIES.every((t) => t.title.length <= 34 && t.text.length <= 90 && /[.?]$/.test(t.text)), 'short enough to read at a glance');
  const seen = Array.from({ length: H.tries({}, { month: 4 }).length }, (_, i) => H.tryFor({}, day(i)).id);
  eq(new Set(seen).size, seen.length, 'a different one each day until they’ve all had a turn');
  ok(!ids(H.tries({}, { month: 4 })).includes('year') && ids(H.tries({}, { month: 12 })).includes('year') && ids(H.tries({}, { month: 1 })).includes('year'), 'the year in one picture: in December and January only');
  const used = {}; all.forEach((id) => { used[id] = true; });
  eq([H.tryFor(used, '2026-12-28'), H.tryFor(Object.assign({}, used, { wind: false }), '2026-12-28').id], [null, 'wind'], 'nothing left to try: nothing; one left: that one');
  // the page knows, for each, whether he's used it, where its button goes, and its icon
  const usedFn = (app.match(/function hmUsed\(\) \{[\s\S]*?\n {2}\}/) || [''])[0], go = (app.match(/'hm-try'\(b\) \{[\s\S]*?\n {4}\},/) || [''])[0], icons = (app.match(/const ICONS = \{[\s\S]*?\n {2}\};/) || [''])[0];
  eq(all.filter((id) => !new RegExp(`\\b${id}: `).test(usedFn) || go.indexOf(`'${id}'`) < 0), [], 'the page says when each has been used, and has somewhere to send him');
  eq(H.TRIES.filter((t) => !new RegExp(`\\n {4}${t.icon}: `).test(icons)).map((t) => t.icon), [], 'and draws its icon');
}

// ----- The session and the numbers Home and Stats share -----
{
  const s = (id, date, shots) => ({ id, date, device: 'Toptracer Range', shots }), x = (club, carry, off, o) => Object.assign({ club, carry_yds: carry, total_yds: carry + 5, ball_speed_mph: 90, offline_ft: off }, o);
  const big = s('a', '2026-06-01', [x('7i', 130, 5), x('7i', 132, -40), x('7i', 131, 10), x('PW', 95, 0), x('PW', 96, 3), x('PW', 60, null, { partial: true })]), small = s('b', '2026-06-09', [x('7i', 150, 0)]);
  eq([C.mainSession([small, big]).id, C.mainSession([small]).id, C.mainSession([]), C.mainSession([{ id: 'r', date: '2026-07-01', summary: {} }])], ['a', 'b', null, null], 'the latest session with 5 shots or more, else the latest with any; none without shots');
  const n = C.sessionNumbers([big]);
  eq([n.balls, n.clubs, n.full, n.best.carry_yds, n.best.club], [6, ['PW', '7i'], 5, 132, '7i'], 'every ball counted, half swings kept out of the full ones, and the longest carry');
  eq([n.solid, n.line], [{ n: 5, of: 5, pct: 100 }, { n: 4, of: 5, pct: 80 }], 'solid contact, and on line within 30 ft');
  eq(C.sessionNumbers([s('c', '2026-06-02', [x('7i', 130, null)])]).line, null, 'no offline number: no “on line”');
  eq([C.sessionNumbers([]).balls, C.sessionNumbers([]).solid, C.sessionNumbers([]).best], [0, null, null], 'no shots: nothing');
  // every player's real sessions: the news is never more than two lines, and never an empty one
  ['dad', 'matthew', 'brother'].forEach((p) => {
    const d = JSON.parse(fs.readFileSync(path.join(root, 'data', p + '_golf_data.json'), 'utf8')), m = C.mainSession(d.sessions), bests = G.newBests(d.sessions, m.id).map((b) => G.bestWords(b, (c) => C.clubName(c, d.clubs)));
    const news = H.news({ bests, solid: null, line: null, run: (C.bestRun([m]) || { n: 0 }).n }), num = C.sessionNumbers([m]);
    ok(num.solid && num.solid.n <= num.solid.of && num.best && news.length <= 2 && news.every((q) => q.lead && q.text && !/undefined|NaN|null/.test(q.lead + q.text)), `${p}: his last session’s numbers and news are whole`);
  });
  ok(/C\.mainSession\(data\.sessions\)/.test((app.match(/function scopeInfo\(\) \{[\s\S]*?\n {2}\}/) || [''])[0]) && /N = C\.sessionNumbers\(sc\.sessions\)[\s\S]*sessionSummary\(sc, hl, work, N\)/.test((app.match(/function renderStats\([\s\S]*?\n {2}\}/) || [''])[0]),
    'Stats opens on the same session and shows the same numbers');
}

// ----- The one thing to work on, in words (Home's card, and the weekly email) -----
{
  const say = (w) => { const s = H.says(w, (c) => C.clubName(c, { '7i': '7 iron' }), (iso) => C.fmtDate(iso, { short: true })); return [s.title, s.text, s.sub]; };
  eq(say({ kind: 'course', w: { key: 'putting', strokes: 12.78, per18: 4.26 }, rounds: 3 }), ['Work on your putting', 'It cost you the most on the course: 4.3 strokes a round over your last 3.', ''], 'putting, over three rounds');
  eq(say({ kind: 'course', w: { key: 'short', strokes: 5, per18: 10 }, rounds: 1 }), ['Work on your short game', 'It cost you the most on the course: 5 strokes in your last round.', ''], 'the short game, in one');
  eq(say({ kind: 'fresh', clubs: ['7i', 'PW', 'SW'], of: 5, last: '2026-08-05' }), ['Get fresh numbers', '3 of your 5 clubs don’t have range numbers from the last 6 weeks: the newest are from August. The plan for your next trip starts with them.', ''], 'most of the bag with nothing recent');
  eq(say({ kind: 'fresh', clubs: ['7i', 'PW'], of: 2, last: '' })[1], 'None of your clubs has range numbers from the last 6 weeks. The plan for your next trip starts with them.', 'or all of it');
  eq(say({ kind: 'ok' })[0], 'Every club’s on target', 'nothing to work on: it says so');
  eq([say({ kind: 'club', club: '7i', date: '2026-12-06', focus: { text: 'Start it on line.', why: '6 of 10 went right' } }), say({ kind: 'club', club: '7i', date: '', focus: { text: 'Start it on line.', why: '' } })],
    [['Work on your 7 iron', 'Start it on line.', 'Dec 6: 6 of 10 went right'], ['Work on your 7 iron', 'Start it on line.', '']], 'a club, what to do with it and why');
  ok(/const W = HOME\.says\(w, plClub, /.test((app.match(/function hmWorkHtml\(pc\) \{[\s\S]*?\n {2}\}/) || [''])[0]), 'Home’s card says it in these words, so it and the weekly email can’t differ');
}
