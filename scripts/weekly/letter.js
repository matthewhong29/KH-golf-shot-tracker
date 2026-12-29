// What the weekly email says (README, "The weekly email"): one player's week, Monday to Sunday, in plain words.
// of() works the week out by the rules the pages use (js/core.js, js/goals.js, js/book.js…), so it never says
// anything the site doesn't; says() puts it in words; html() and text() are the two copies every email carries.
// Nothing here opens a file, sends anything or knows an address: scripts/weekly-email.js does that. The tests are
// tests/weekly.test.js, and `node scripts/weekly-email.js --look DIR` writes a real week to look at.
'use strict';
const C = require('../../js/core.js');
const GG = require('../../js/goals.js');
const BK = require('../../js/book.js');
const SG = require('../../js/short.js');
const PLAN = require('../../js/plan.js');
const HOME = require('../../js/home.js');
const WEEK = require('../../js/week.js');
const TIPS = require('../../js/tips.js');

const SITE = 'https://matthewhong29.github.io/KH-golf-shot-tracker/';
const FEW = 5;       // full swings with a club in the week, before anything's said about it
const JUDGE = 8;     // and before it can be his best one
const USUAL = 20;    // shots before the week that make a usual
const DAY = 10;      // shots that make a range day worth a bar
const DAYS = 6, CLUBS = 6, ROUNDS = 5;   // how many each trend shows
const MOST = 3;      // things that went well, and things that didn't

const arr = (v) => (Array.isArray(v) ? v : []);
const and = (list) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const whole = (v) => C.roundHalfEven(v, 0);
const yds = (n) => n + (n === 1 ? ' yd' : ' yds');
const day = (iso) => C.fmtDate(iso, { short: true });
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (iso) => WEEKDAYS[new Date(iso + 'T12:00:00Z').getUTCDay()];
const dayBefore = (iso) => new Date(Date.parse(iso) - 864e5).toISOString().slice(0, 10);
const span = (a, b) => day(a) + ' to ' + (a.slice(0, 7) === b.slice(0, 7) ? String(+b.slice(8)) : day(b));   // "Nov 16 to 22"
const over = (n) => (n > 0 ? '+' + n : n < 0 ? '−' + -n : 'even');

// ----- The week, worked out -----
// who: { id (one of the family's page, or null), file (his data, as a data file), family ([{ id, name, sessions,
// tests }] for the challenge, or null) }. monday: the week's; today: the day it's sent, for what to work on next.
// → what says() needs, or null when there was no golf that week.
function of(who, monday, today) {
  const f = who.file && typeof who.file === 'object' ? who.file : {}, end = WEEK.sundayOf(monday);
  const dated = (x) => !!x && typeof x === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(x.date || ''), inIt = (x) => x.date >= monday && x.date <= end;
  const names = (c) => { const n = C.clubName(c, f.clubs || {}); return n.charAt(0).toLowerCase() + n.slice(1); };
  const every = arr(f.sessions).filter((s) => dated(s) && C.sessionShots(s).length).sort(C.compareSessions), all = every.filter((s) => s.date <= end);
  const range = all.filter((s) => inIt(s) && !C.dateApprox(s)), had = C.recentSessions(all.filter((s) => s.date < monday));
  const book = arr(f.stat_book_rounds).filter((r) => BK.okRound(r) && BK.stats([r]).holes).sort((a, b) => (a.date + a.id < b.date + b.id ? -1 : 1)), upTo = book.filter((r) => r.date <= end);
  const every2 = SG.merge(f.short_game_tests, []), tests = every2.filter((t) => t.date <= end);
  const D = { who, monday, end, names, range, had, rounds: upTo.filter(inIt), tests: tests.filter(inIt), all, book: upTo, shorts: tests };
  if (!range.length && !D.rounds.length && !D.tests.length) return null;

  D.days = range.map((s) => s.date).filter((d, i, a) => a.indexOf(d) === i);
  D.now = C.sessionNumbers(range);
  D.was = C.sessionNumbers(had);
  D.clubs = C.clubData(range);
  // against his usual with the same clubs: only a change that's more than luck has `sig`
  const rates = (list, kind) => [].concat(...list.map((s) => C.rateShots(s, kind)));
  D.change = {};
  ['solid', 'line'].forEach((k) => { D.change[k] = range.length && had.length ? C.rateChange(rates(had, k), rates(range, k)) : null; });
  D.bests = had.length ? records(all, range) : [];   // (in a first week there was nothing to beat)
  D.run = range.length ? C.bestRun(range) : null;
  D.won = reached(f, D, names, today);
  D.course = D.rounds.length ? BK.stats(D.rounds) : null;
  D.index = { now: indexOf(upTo), was: indexOf(upTo.filter((r) => r.date < monday)) };
  D.shares = shares(all, monday, rates);
  D.far = far(D);
  D.work = work(who.id, f, every, book, today);
  D.table = who.family && WEEK.on(monday) ? WEEK.table(who.family, monday) : [];
  return D;
}
function indexOf(rounds) { const h = BK.handicap(rounds); return h && C.isNum(h.index) ? h.index : null; }

// The records he set in the week. One set twice is the later one, against what it was before the week.
function records(all, range) {
  const by = new Map();
  range.forEach((s) => GG.newBests(all, s.id).forEach((b) => {
    const k = b.kind + (b.club || ''), was = by.get(k), first = (now, old) => (now && old ? Object.assign({}, now, { was: old.was, on: old.on }) : now || old || null);
    by.set(k, !was ? b : b.kind === 'club' ? Object.assign({}, b, { carry: first(b.carry, was.carry), speed: first(b.speed, was.speed) }) : first(b, was));
  }));
  const order = ['run', 'combine', 'line', 'solid', 'club'];
  return Array.from(by.values()).map((b, i) => ({ b, i })).sort((x, y) => order.indexOf(x.b.kind) - order.indexOf(y.b.kind) || (y.b.carry ? 1 : 0) - (x.b.carry ? 1 : 0) || x.i - y.i).map((x) => x.b);
}

// The goals he reached in the week, by the way the page measures them.
const ELSEWHERE = ['short', 'score', 'putts', 'three', 'hits', 'made', 'hcp'];   // (on the course, or the practice green)
function reached(f, D, names, today) {
  const me = { sessions: D.all, tests: D.shorts, names, rounds: () => D.book, hcp: () => indexOf(D.book), today };
  const before = (x) => x.date < D.monday, then = Object.assign({}, me, { sessions: D.all.filter(before), tests: D.shorts.filter(before), rounds: () => D.book.filter(before), hcp: () => indexOf(D.book.filter(before)), today: dayBefore(D.monday) });
  return arr(f.personal_goals).filter((g) => {
    if (!g || typeof g.text !== 'string' || g.check === false || (g.added || '') > D.end) return false;
    const m = GG.read(g.text.slice(0, 200));
    if (!m) return false;
    if (ELSEWHERE.indexOf(m.kind) < 0) return D.range.some((s) => GG.reachedIn(g, m, me, s.id));
    return GG.check(g, m, me).state === 'done' && GG.check(g, m, then).state !== 'done';
  }).map((g) => g.text);
}

// How solid and how straight he was on each of his last range days: [{ date, now (in this week), solid, line }], oldest
// first, the shares in percent (line null where the screen gave no left or right). [] without two, or one this week.
function shares(all, monday, rates) {
  const days = [];
  all.filter((s) => !C.dateApprox(s)).forEach((s) => { const d = days[days.length - 1]; if (d && d.date === s.date) d.list.push(s); else days.push({ date: s.date, list: [s] }); });
  const share = (list, kind) => { const x = rates(list, kind).filter((r) => r.ok != null); return x.length >= DAY ? 100 * x.filter((r) => r.ok).length / x.length : null; };
  const out = days.map((d) => ({ date: d.date, now: d.date >= monday, solid: share(d.list, 'solid'), line: share(d.list, 'line') })).filter((d) => d.solid != null).slice(-DAYS);
  return out.length > 1 && out.some((d) => d.now) ? out : [];
}

// How far the clubs he hit went, and whether that's a change (C.trendOver, as Progress draws it): the ones that moved
// first, then the ones he hit most, and then in the bag's order.
// → [{ club, carry, dir ('better', 'worse', 'same'), change, since, unclear, first (nothing to set it against) }]
function far(D) {
  const list = C.sortClubs(Object.keys(D.clubs)).map((club) => {
    const sum = C.summarize(D.clubs[club].solid, 'carry_yds');
    if (sum.n < FEW) return null;
    const T = C.trendOver(C.progressFor(D.all, club, null).rows, 'carry_yds', {}), real = T.dir === 'better' || T.dir === 'worse';
    return { club, n: sum.n, carry: whole(sum.avg), dir: T.dir || 'same', change: real ? whole(Math.abs(T.change)) : 0, since: T.points.length ? T.points[0].session.date : null, unclear: T.unclear, first: T.points.length < 2 };
  }).filter(Boolean);
  const moved = (x) => (x.dir === 'same' ? 0 : 1);
  const keep = list.slice().sort((a, b) => moved(b) - moved(a) || b.n - a.n).slice(0, CLUBS);
  return list.filter((x) => keep.indexOf(x) >= 0);
}

// The one thing to work on, the same as Home's (js/home.js), and its drill from js/tips.js.
function work(id, f, every, book, today) {
  const now = C.clubsLately(every), clubs = {}, bag = Object.keys((f.equipment && f.equipment.bag) || {}), late = BK.lately(book), S = late.length ? BK.stats(late) : null;
  Object.keys(now).forEach((c) => { clubs[c] = { entry: now[c].entry, typical: now[c].typical, last: now[c].last, date: now[c].session.date || '' }; });
  const w = HOME.work({ clubs, have: bag.length ? bag : Object.keys(now), equipment: f.equipment || null, today }, S ? { w: BK.weakness(S), date: late[0].date, rounds: late.length } : null);
  return w && { w, drill: w.kind === 'club' ? drillFor(id, w.focus, w.club) : null };
}
// The drill Practice gives him for a club: { name, reps, video }, or null. own: it's hit with that club, as the range plan has
// it (js/plan.js), so says() doesn't send him off with the ones its card names ("10 balls with the hybrid or 5 wood").
function drillFor(id, focus, club) {
  const mine = TIPS[id] || TIPS.anyone, at = (k) => { const m = /^([\w-]+):(\d+)$/.exec(k), p = m && mine.focus.find((x) => x.id === m[1]); return (p && p.drills[+m[2]]) || null; };
  const key = C.focusDrills(focus, club).find(at), d = key && at(key);
  return d ? { name: d.name, reps: d.reps || '', video: d.video || null, own: !PLAN.DRILLS[key] } : null;
}
// How much of it to do, in words. club: his club's name.
const amount = (d, club) => (d.own ? d.reps.replace(/^(\d+ balls) with .*$/, (all, n) => `${n} with your ${club}`) : d.reps);

// ----- In words -----
// The first of each part of his golf (the range, the course, the practice green), then the rest, up to MOST.
function pick(lists) {
  const firsts = lists.map((l) => l[0]).filter(Boolean), rest = [].concat(...lists.map((l) => l.slice(1)));
  return firsts.concat(rest).slice(0, MOST);
}
const PLACES = { tee: 'your tee shots', approach: 'your approach shots', short: 'shots around the green', putting: 'putting' };
const WHAT = { solid: 'Solid contact', line: 'On line' };

function wentWell(D) {
  const range = [], course = [], green = [], n = D.bests.length;
  if (n) { const b = GG.bestWords(D.bests[0], D.names); range.push({ lead: n === 1 ? 'New personal best' : n + ' new personal bests', text: b.head + ', ' + b.text + (n > 1 ? ', and ' + (n - 1) + ' more' : '') }); }
  ['solid', 'line'].forEach((k) => { const r = D.change[k]; if (r && r.sig && r.d > 0) range.push({ lead: WHAT[k] + ' was up', text: C.plural(whole(r.d), 'point') + ' better than your usual with the same clubs' }); });
  moves(D, 'better').forEach((x) => range.push(x));
  const top = steadiest(D);
  if (top) range.push(top);
  if (D.run && D.run.n >= FEW && !D.bests.some((b) => b.kind === 'run')) range.push({ lead: 'Best run', text: D.run.n + ' solid, on-line shots in a row' });

  if (D.course) {
    const best = bestRound(D), k = D.course.kinds, made = [[k.eagle, 'eagle'], [k.birdie, 'birdie'], [k.par, 'par']].filter((x) => x[0]).map((x) => C.plural(x[0], x[1]));
    if (best) course.push(best);
    if (made.length) course.push({ lead: 'On the course', text: and(made) });
  }
  D.tests.forEach((t) => SG.score(t).bands.forEach((b) => {
    const c = SG.change(D.shorts, t, b.band), at = SG.reached(b.band, b);
    if (c && c.sig && c.d > 0) green.push({ lead: cap(shot(t)) + ' ' + bandAt(t, b), text: against(b, c) });
    else if (at) green.push({ lead: cap(shot(t)) + ' ' + bandAt(t, b), text: SG.says(t, b).split(/\. (?=Next up)/)[0].replace(/\.$/, '') });
  }));
  const goals = D.won.map((g) => ({ lead: 'You reached a goal', text: '“' + g + '”' }));
  const out = goals.slice(0, MOST - 1).concat(pick([range, course, green])).slice(0, MOST);
  return out.length ? out : [{ lead: 'You got out and played', text: 'every ball you hit is something to go by next time' }];
}
const shot = (t) => (t.test === 'chip' ? 'chipping' : 'putting');
// "18 of 20, up from 11 on Dec 20", or by how many where the last test missed some of the spots out.
const against = (b, c) => `${b.made} of ${b.of}, ${c.d > 0 ? 'up' : 'down'} ${c.same ? 'from ' + (b.made - c.d) + ' on ' : Math.abs(c.d) + ' from the same spots since '}${day(c.was.date)}`;
const bandAt = (t, b) => (t.test === 'chip' ? 'to within 5 ft' : 'from ' + b.band.name);

// The clubs that have really gained distance, or lost it (but for ones that have been mentioned already), the most first.
function moves(D, dir, not) {
  return D.far.filter((x) => x.dir === dir && (not || []).indexOf(x.club) < 0).sort((a, b) => b.change / b.carry - a.change / a.carry)
    .map((x) => ({ lead: cap(D.names(x.club)), text: 'carried ' + yds(x.carry) + ', ' + (dir === 'better' ? 'up ' : 'down ') + x.change + ' since ' + day(x.since) }));
}
// His best club of the week: the straightest one, or, when none was straight, the one he hit most solidly.
function steadiest(D) {
  const best = (of) => Object.keys(D.clubs).map((c) => ({ c, x: of(D.clubs[c]) })).filter((o) => o.x.of >= JUDGE).sort((a, b) => (b.x.n + 1) / (b.x.of + 2) - (a.x.n + 1) / (a.x.of + 2))[0];
  const line = best((e) => { const v = C.summarize(e.solid, 'offline_ft').values; return { n: v.filter((x) => Math.abs(x) <= C.GOALS.lineFt).length, of: v.length }; });
  const solid = best((e) => ({ n: C.solidCount(e), of: C.judged(e) }));
  if (line && line.x.n / line.x.of >= 0.7) return { lead: 'Straightest club', text: D.names(line.c) + ', ' + line.x.n + ' of ' + line.x.of + ' within 10 yds of the line' };
  if (solid && solid.x.n / solid.x.of >= 0.6) return { lead: 'Most solid club', text: D.names(solid.c) + ', ' + solid.x.n + ' of ' + solid.x.of + ' solid' };
  return null;
}
// His best score yet over as many holes, when he'd played that many before.
function bestRound(D) {
  const holes = (r) => BK.stats([r]).holes, past = (r) => BK.stats([r]).over, top = D.rounds.filter((r) => holes(r) === 18 || holes(r) === 9).sort((a, b) => holes(b) - holes(a) || past(a) - past(b))[0];
  const had = top ? D.book.filter((r) => r.date < D.monday && holes(r) === holes(top)) : [], was = had.length ? Math.min(...had.map(past)) : null;
  return had.length && past(top) < was ? { lead: 'Your best ' + holes(top) + ' holes yet', text: scoreOf(top) + '. Before that it was ' + over(was) } : null;
}
function scoreOf(r) { const S = BK.stats([r]); return S.score + ' (' + over(S.over) + ')' + (r.name ? ' at ' + r.name : ''); }

function wentLess(D) {
  const range = [], course = [], green = [];
  ['solid', 'line'].forEach((k) => { const r = D.change[k]; if (r && r.sig && r.d < 0) range.push({ lead: WHAT[k] + ' was down', text: C.plural(whole(-r.d), 'point') + ' under your usual with the same clubs' }); });
  // the clubs the page would mark "Needs work" on the week's shots alone, the one furthest off first
  const clubs = {}, have = Object.keys(D.clubs).filter((c) => D.clubs[c].shots.length >= FEW);
  have.forEach((c) => { clubs[c] = { entry: D.clubs[c], typical: null, last: D.end, date: D.end }; });
  const off = PLAN.needs({ clubs, have, equipment: (D.who.file || {}).equipment || null, today: D.end }).filter((x) => x.flags.length);
  off.forEach((x) => range.push({ lead: cap(D.names(x.club)), text: x.flags[0].text }));
  moves(D, 'worse', off.map((x) => x.club)).forEach((x) => range.push(x));

  if (D.course) {
    const w = BK.weakness(D.course), calls = BK.callouts(D.course, null).filter((x) => x.key !== 'scramble');
    if (w && w.clear) course.push({ lead: 'On the course', text: and(w.tied.map((k) => PLACES[k])) + ' cost you the most: ' + C.plural(Math.round(10 * w.strokes) / 10, 'stroke') + (w.tied.length > 1 ? ' each' : '') });
    if (calls.length) course.push({ lead: '', text: calls[0].text.replace(/\.$/, '') });
  }
  D.tests.forEach((t) => SG.score(t).bands.forEach((b) => {
    const c = SG.change(D.shorts, t, b.band);
    if (c && c.sig && c.d < 0) green.push({ lead: cap(shot(t)) + ' ' + bandAt(t, b), text: against(b, c) });
  }));
  return pick([range, course, green]);
}

// Everything the email says, as plain words: html() and text() only lay it out.
function says(D) {
  const N = D.now, W = D.was, did = [], first = !!D.range.length && !D.had.length, usual = (k) => (W[k] && W[k].of >= USUAL ? 'usually ' + whole(W[k].pct) + '%' : N[k].n + ' of ' + N[k].of);
  if (D.range.length) did.push(D.days.length > 1 ? `hit ${N.balls} balls over ${D.days.length} range days` : `hit ${C.plural(N.balls, 'ball')} at the range on ${weekday(D.days[0])}`);
  if (D.rounds.length) did.push(D.rounds.length > 1 ? `played ${D.rounds.length} rounds` : `played ${C.plural(D.course.holes, 'hole')}${D.rounds[0].name ? ' at ' + D.rounds[0].name : ''}`);
  const kinds = SG.KINDS.filter((k) => D.tests.some((t) => t.test === k)).map((k) => (k === 'chip' ? 'chipping' : 'putting'));
  if (kinds.length) did.push(`took the ${and(kinds)} test${kinds.length > 1 ? 's' : ''}`);
  const tiles = [N.solid && { label: 'Solid', big: whole(N.solid.pct) + '%', sub: usual('solid') }, N.line && { label: 'On line', big: whole(N.line.pct) + '%', sub: usual('line') },
    N.best && { label: 'Longest', big: String(whole(N.best.carry_yds)), unit: 'yds', sub: D.names(N.best.club) }].filter(Boolean);

  const played = D.rounds.map((r) => {
    const S = BK.stats([r]), n = [S.putts ? C.plural(S.putts, 'putt') : '', S.fairways.of ? `${S.fairways.hit} of ${C.plural(S.fairways.of, 'fairway')}` : '', `${S.greens.hit} of ${C.plural(S.greens.of, 'green')}`].filter(Boolean);
    return { head: `${scoreOf(r)}, ${weekday(r.date)}`, sub: (S.holes === 18 ? '' : C.plural(S.holes, 'hole') + ': ') + n.join(', ') };
  });
  const shorts = D.tests.map((t) => {
    const had = D.shorts.filter((x) => x.test === t.test && x.where === t.where), last = had[had.map((x) => x.id).indexOf(t.id) - 1];
    return { head: `${SG.testOf(t.test).name}, ${weekday(t.date)}`, sub: SG.line(t) + (last ? `. ${day(last.date)}: ${SG.line(last)}` : '') };
  });

  const far = D.far.map((x) => ({ club: cap(D.names(x.club)), carry: yds(x.carry), dir: x.first ? 'first' : x.dir,
    say: x.first ? 'first numbers' : x.dir === 'better' ? 'up ' + yds(x.change) : x.dir === 'worse' ? 'down ' + yds(x.change) : x.unclear ? 'too soon to tell' : 'steady', since: x.dir === 'same' || x.first ? '' : 'since ' + day(x.since) }));
  const long = D.book.filter((r) => BK.stats([r]).holes >= BK.LONG).slice(-ROUNDS), rounds = D.rounds.length && long.length > 1 ? long.map((r) => { const S = BK.stats([r]); return { when: day(r.date), now: r.date >= D.monday, name: r.name || 'A round', score: S.score + ' (' + over(S.over) + ')' + (S.holes === 18 ? '' : ', ' + S.holes + ' holes') }; }) : [];
  const I = D.index, index = D.rounds.length && I.now != null ? `Handicap index: ${I.now.toFixed(1)}${I.was != null && I.was !== I.now ? `, ${I.now < I.was ? 'down' : 'up'} from ${I.was.toFixed(1)}` : ''} (unofficial)` : '';

  const wk = D.work ? HOME.says(D.work.w, D.names, day) : null, dr = D.work && D.work.drill;
  const dates = span(D.monday, D.end), subject = 'Your golf week, ' + dates, well = wentWell(D), less = wentLess(D);
  return {
    subject, title: 'Your week', dates, lead: 'You ' + and(did) + '.',
    preview: [N.solid ? tiles.slice(0, N.line ? 2 : 1).map((t) => `${t.big} ${t.label.toLowerCase()}`).join(', ') + '.' : '', `${well[0].lead}: ${well[0].text}.`].filter(Boolean).join(' '),
    tiles, first: first ? 'These are your first numbers here. From next week they’re set against your usual.' : '',
    played: played.concat(shorts), well, less, none: D.rounds.length || D.tests.length || N.full >= USUAL ? 'Nothing stood out. That’s a good week.' : 'Too few balls to tell this time.',
    days: D.shares.map((d) => ({ when: day(d.date), now: d.now, solid: whole(d.solid), line: d.line == null ? null : whole(d.line) })), far, rounds, index,
    work: wk && { title: wk.title, text: wk.text, sub: less.some((x) => wk.sub.toLowerCase().indexOf(x.text.toLowerCase()) >= 0) ? '' : wk.sub, drill: dr ? { name: dr.name, reps: amount(dr, D.names(D.work.w.club)), video: dr.video ? { url: 'https://www.youtube.com/watch?v=' + dr.video.id, by: dr.video.by } : null } : null },
    week: challenge(D)
  };
}
// How the family's challenge went, for one of the family: null with no score in it.
function challenge(D) {
  const top = WEEK.leaders(D.table), name = (r, i) => (r.who.id === D.who.id ? (i ? 'you' : 'You') : r.who.name);
  if (!top.length) return null;
  const k = WEEK.kindOf(D.monday), next = WEEK.kindOf(WEEK.mondayOf(new Date(Date.parse(D.end) + 864e5).toISOString().slice(0, 10)));
  return { title: 'The family challenge: ' + k.name, won: and(top.map(name)) + (top.length > 1 ? ' shared it with ' : ' won it with ') + top[0].go.score + ', where 50 is a usual week.',
    rows: D.table.filter((r) => r.go).map((r) => ({ name: name(r, 0), score: r.go.few ? '–' : String(r.go.score), say: WEEK.says(r.go) })), next: `This week’s is ${next.name}: ${next.what}.` };
}

// ----- The copy with a look: tables and styles on every tag, which is what mail apps understand -----
const INK = '#0d1117', INK2 = '#363e48', MUTED = '#5b6470', LINE = '#e3e6ea', PAGE = '#f4f5f7', GREEN = '#0b7a4b', MARK = '#0e8f59', PALE = '#8ccfae', GRID = '#eceef1', AMBER = '#713e00', AMBER_DOT = '#b45f06';
const FONT = 'font-family:Inter,-apple-system,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// (a date, a number and its unit, or two numbers with a dash between them never split across lines)
const keep = (s) => esc(s).replace(/\b([A-Z][a-z]{2}) (\d{1,2})\b/g, '$1&nbsp;$2').replace(/(\d) (yds?|ft|mph)\b/g, '$1&nbsp;$2').replace(/\d+–\d+(&nbsp;yds?)?/g, '<span style="white-space:nowrap">$&</span>');
const T = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const p = (html, more) => `<p style="margin:0;${FONT}font-size:17px;line-height:1.5;color:${INK2};${more || ''}">${html}</p>`;
const h2 = (t) => `<h2 style="margin:0 0 10px;${FONT}font-size:20px;line-height:1.25;font-weight:700;letter-spacing:-.02em;color:${INK}">${esc(t)}</h2>`;
const h3 = (t, more) => `<h3 style="margin:0 0 6px;${FONT}font-size:17px;line-height:1.35;font-weight:700;color:${INK};${more || ''}">${esc(t)}</h3>`;
const part = (html) => `<tr><td class="pad" style="padding:22px 26px;border-top:1px solid ${LINE}">${html}</td></tr>`;
const cell = (html, more) => `<td style="${FONT}font-size:16px;line-height:1.4;color:${INK2};padding:7px 0;${more || ''}">${html}</td>`;
const headCell = (t, more) => `<th scope="col" align="left" style="${FONT}font-size:16px;line-height:1.3;font-weight:600;color:${MUTED};padding:0 0 4px;${more || ''}">${esc(t)}</th>`;

function tileHtml(t, i, n) {
  return `<td class="tile" width="${Math.floor(100 / n)}%" valign="top" style="padding:12px 6px 12px 12px;${i ? `border-left:1px solid ${LINE};` : ''}">
    <div style="${FONT}font-size:16px;line-height:1.3;font-weight:600;color:${MUTED}">${esc(t.label)}</div>
    <div class="big" style="${FONT}font-size:30px;line-height:1.25;font-weight:800;letter-spacing:-.03em;white-space:nowrap;color:${INK}">${esc(t.big)}${t.unit ? `<span style="font-size:17px;font-weight:600;letter-spacing:0"> ${esc(t.unit)}</span>` : ''}</div>
    <div style="${FONT}font-size:16px;line-height:1.3;color:${MUTED}">${esc(t.sub)}</div></td>`;
}
function listHtml(items, mark, colour) {
  return `<table ${T} width="100%">${items.map((x) => `<tr><td width="24" valign="top" aria-hidden="true" style="${FONT}font-size:17px;line-height:1.5;font-weight:700;color:${colour};padding:3px 0">${mark}</td><td valign="top" style="padding:3px 0">${p((x.lead ? `<strong style="color:${INK}">${keep(x.lead)}:</strong> ` : '') + keep(x.lead ? x.text : cap(x.text)))}</td></tr>`).join('')}</table>`;
}
// A share as a bar, with its number before it. This week's are the strong green, the days before pale.
function barHtml(v, now) {
  if (v == null) return cell('–', 'padding-right:14px;');
  const at = Math.max(0, Math.min(100, v)), bit = (w, colour) => (w ? `<td width="${w}%" height="10" style="height:10px;font-size:1px;line-height:1px;background:${colour}" bgcolor="${colour}">&nbsp;</td>` : '');
  return `<td style="padding:7px 14px 7px 0"><table ${T} width="100%"><tr><td width="48" style="${FONT}font-size:16px;line-height:1.2;color:${INK};${now ? 'font-weight:700;' : ''}">${v}%</td><td><table ${T} width="100%" aria-hidden="true"><tr>${bit(at, now ? MARK : PALE)}${bit(100 - at, GRID)}</tr></table></td></tr></table></td>`;
}
function daysHtml(L) {
  const line = L.days.some((d) => d.line != null);
  return `<div>${h3('How you’ve been hitting it')}<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><tr>${headCell('Day', 'width:74px;')}${headCell('Solid')}${line ? headCell('On line') : ''}</tr>
    ${L.days.map((d) => `<tr><th scope="row" align="left" style="${FONT}font-size:16px;line-height:1.4;white-space:nowrap;padding:7px 12px 7px 0;color:${d.now ? INK : INK2};font-weight:${d.now ? 700 : 400}">${esc(d.when)}</th>${barHtml(d.solid, d.now)}${line ? barHtml(d.line, d.now) : ''}</tr>`).join('')}</table>${line ? p(ON_LINE, `font-size:16px;color:${MUTED};padding-top:4px;`) : ''}</div>`;
}
const ON_LINE = `On line is within ${C.GOALS.lineFt / 3} yds of the line.`;
function farHtml(L) {
  const say = (x) => (x.since ? `<strong style="color:${x.dir === 'better' ? GREEN : AMBER};white-space:nowrap">${x.dir === 'better' ? '▲' : '▼'} ${keep(x.say)}</strong> <span style="color:${MUTED};white-space:nowrap">${keep(x.since)}</span>` : `<span style="color:${MUTED}">${keep(x.say)}</span>`);
  return `<div style="padding-top:${L.days.length ? 20 : 0}px">${h3('How far each club carried')}<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse">
    ${L.far.map((x) => `<tr><th scope="row" align="left" style="${FONT}font-size:16px;line-height:1.4;font-weight:600;color:${INK};padding:7px 10px 7px 0">${esc(x.club)}</th>${cell(`<strong style="color:${INK};white-space:nowrap">${keep(x.carry)}</strong>`, 'padding-right:12px;')}${cell(say(x))}</tr>`).join('')}</table></div>`;
}
function roundsHtml(L) {
  return `<div style="padding-top:${L.days.length || L.far.length ? 20 : 0}px">${L.rounds.length ? h3('Your last rounds') + `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse">
    ${L.rounds.map((x) => `<tr><th scope="row" align="left" style="${FONT}font-size:16px;line-height:1.4;white-space:nowrap;padding:7px 12px 7px 0;color:${x.now ? INK : INK2};font-weight:${x.now ? 700 : 400}">${esc(x.when)}</th>${cell(esc(x.name), 'padding-right:12px;')}${cell(x.now ? `<strong style="color:${INK}">${esc(x.score)}</strong>` : esc(x.score))}</tr>`).join('')}</table>` : ''}${L.index ? p(esc(L.index), `padding-top:${L.rounds.length ? 8 : 0}px;`) : ''}</div>`;
}
const trends = (L) => !!(L.days.length || L.far.length || L.rounds.length || L.index);
const stopAt = (o) => `${SITE}#stop=${encodeURIComponent(o.stop || '')}`;

// o: { stop (which of the site's accounts it's to, for the link that stops them), note (a line over it all, for a test) }
function html(L, o) {
  const button = `<table ${T} style="margin-top:16px"><tr><td bgcolor="${GREEN}" style="background:${GREEN};border-radius:12px"><a href="${SITE}" style="display:inline-block;padding:13px 22px;${FONT}font-size:17px;line-height:1.2;font-weight:700;color:#ffffff;text-decoration:none">Open your page</a></td></tr></table>`;
  const link = (href, t) => `<a href="${esc(href)}" style="color:${GREEN};text-decoration:underline">${esc(t)}</a>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(L.subject)}</title>
<style>@media (max-width:480px){.pad{padding-left:18px!important;padding-right:18px!important}.tile{padding-left:10px!important;padding-right:2px!important}.out{padding-left:8px!important;padding-right:8px!important}}
@media (max-width:350px){.tile{padding-left:8px!important}.big{font-size:24px!important}.big span{font-size:16px!important}}</style></head>
<body style="margin:0;padding:0;background:${PAGE}">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${PAGE}">${esc(L.preview)}${'&nbsp;&zwnj;'.repeat(60)}</div>
<table ${T} width="100%" bgcolor="${PAGE}" style="background:${PAGE}"><tr><td class="out" align="center" style="padding:18px 12px 30px">
<!--[if mso]><table ${T} width="600"><tr><td><![endif]-->
<table ${T} width="100%" style="max-width:600px;text-align:left">
<tr><td style="padding:0 4px 14px"><table ${T}><tr><td width="36" height="36" align="center" bgcolor="${GREEN}" aria-hidden="true" style="background:${GREEN};border-radius:10px;${FONT}font-size:20px;line-height:36px;font-weight:800;color:#ffffff">H</td><td style="padding-left:10px;${FONT}font-size:18px;font-weight:700;letter-spacing:-.02em;color:${INK}">The H Golf Shot Tracker</td></tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${LINE};border-radius:16px"><table ${T} width="100%">
${o && o.note ? `<tr><td class="pad" bgcolor="#fff4e4" style="background:#fff4e4;border-radius:15px 15px 0 0;padding:14px 26px">${p(o.note.split('\n').map(keep).join('<br>'), `color:${AMBER};font-size:16px;`)}</td></tr>` : ''}
<tr><td class="pad" style="padding:24px 26px 22px"><h1 style="margin:0;${FONT}font-size:30px;line-height:1.15;font-weight:800;letter-spacing:-.03em;color:${INK}">${esc(L.title)}</h1>
${p(keep(L.dates), `color:${MUTED};font-weight:600;padding-top:2px;`)}${p(keep(L.lead), 'padding-top:12px;')}
${L.tiles.length ? `<table ${T} width="100%" bgcolor="#fafbfc" style="margin-top:16px;background:#fafbfc;border:1px solid ${LINE};border-radius:14px"><tr>${L.tiles.map((t, i) => tileHtml(t, i, L.tiles.length)).join('')}</tr></table>` : ''}
${L.first ? p(esc(L.first), `padding-top:12px;font-size:16px;color:${MUTED};`) : ''}
${L.played.map((x) => `<div style="padding-top:14px">${h3(x.head, 'margin:0;')}${p(keep(x.sub), 'font-size:16px;')}</div>`).join('')}</td></tr>
${part(h2('What went well') + listHtml(L.well, '✓', GREEN))}
${part(h2('What didn’t go as well') + (L.less.length ? listHtml(L.less, '●', AMBER_DOT) : p(L.none)))}
${trends(L) ? part(h2('Your trends') + (L.days.length ? daysHtml(L) : '') + (L.far.length ? farHtml(L) : '') + (L.rounds.length || L.index ? roundsHtml(L) : '')) : ''}
${part((L.work ? h2('Next time out') + p(`<strong style="color:${INK}">${esc(L.work.title)}.</strong> ${keep(L.work.text)}`) + (L.work.sub ? p(keep(L.work.sub), `font-size:16px;color:${MUTED};padding-top:4px;`) : '')
    + (L.work.drill ? p(`<strong style="color:${INK}">Drill: ${esc(L.work.drill.name)}.</strong> ${keep(L.work.drill.reps)}${L.work.drill.reps ? '. ' : ''}${L.work.drill.video ? link(L.work.drill.video.url, 'Watch it') + ` (${esc(L.work.drill.video.by)})` : ''}`, 'padding-top:10px;') : '') : '') + button)}
${L.week ? part(h2(L.week.title) + p(esc(L.week.won)) + `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:6px">${L.week.rows.map((r) => `<tr><th scope="row" align="left" style="${FONT}font-size:16px;line-height:1.4;font-weight:600;color:${INK};padding:6px 12px 6px 0;white-space:nowrap">${esc(r.name)}</th>${cell(`<strong style="color:${INK}">${esc(r.score)}</strong>`, 'padding:6px 14px 6px 0;')}${cell(esc(r.say), 'padding:6px 0;')}</tr>`).join('')}</table>` + p(esc(L.week.next), `font-size:16px;color:${MUTED};padding-top:8px;`)) : ''}
</table></td></tr>
<tr><td style="padding:16px 6px 0">${p(`You get this on Mondays after a week with golf in it, because you ticked the box on the site. ${link(stopAt(o || {}), 'Stop these emails')}, or just reply with a question.`, `font-size:16px;color:${MUTED};`)}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

// ----- The plain copy -----
function text(L, o) {
  const out = [], head = (t) => out.push('', t.toUpperCase()), item = (x) => out.push('- ' + (x.lead ? x.lead + ': ' + x.text : cap(x.text)));
  if (o && o.note) out.push(o.note, '');
  out.push(L.title + ', ' + L.dates, '', L.lead);
  if (L.tiles.length) out.push('', ...L.tiles.map((t) => `${t.label}: ${t.big}${t.unit ? ' ' + t.unit : ''}, ${t.sub}`));
  if (L.first) out.push(L.first);
  L.played.forEach((x) => out.push('', x.head, x.sub));
  head('What went well'); L.well.forEach(item);
  head('What didn’t go as well'); if (L.less.length) L.less.forEach(item); else out.push(L.none);
  if (trends(L)) head('Your trends');
  if (L.days.length) out.push('How you’ve been hitting it', ...L.days.map((d) => `${d.when}: ${d.solid}% solid${d.line == null ? '' : `, ${d.line}% on line`}`), ...(L.days.some((d) => d.line != null) ? [ON_LINE] : []));
  if (L.far.length) out.push(...(L.days.length ? [''] : []), 'How far each club carried', ...L.far.map((x) => `${x.club}: ${x.carry}, ${x.say}${x.since ? ' ' + x.since : ''}`));
  if (L.rounds.length) out.push(...(L.days.length || L.far.length ? [''] : []), 'Your last rounds', ...L.rounds.map((x) => `${x.when}: ${x.name}, ${x.score}`));
  if (L.index) out.push(L.index);
  if (L.work) {
    head('Next time out'); out.push(`${L.work.title}. ${L.work.text}`);
    if (L.work.sub) out.push(L.work.sub);
    const d = L.work.drill;
    if (d) out.push(`Drill: ${d.name}.${d.reps ? ' ' + d.reps + '.' : ''}${d.video ? ` Watch it: ${d.video.url}` : ''}`);
  }
  if (L.week) { head(L.week.title); out.push(L.week.won, ...L.week.rows.map((r) => `${r.name}: ${r.score}, ${r.say}`), L.week.next); }
  out.push('', 'Your page: ' + SITE, '', '--', 'You get this on Mondays after a week with golf in it, because you ticked the box on the site.', 'Stop these emails: ' + stopAt(o || {}), 'A question? Just reply.');
  return out.join('\n') + '\n';
}

// The whole of it for one player's week: { subject, html, text }, or null when he played no golf that week.
function letter(who, monday, today, o) {
  const D = of(who, monday, today);
  if (!D) return null;
  const L = says(D);
  return { subject: L.subject, html: html(L, o), text: text(L, o) };
}
// The Monday of the last week he had golf in, up to this day; null with none.
function lastWeek(file, today) {
  const f = file && typeof file === 'object' ? file : {};
  const days = arr(f.sessions).filter((s) => s && C.sessionShots(s).length && !C.dateApprox(s)).concat(arr(f.stat_book_rounds).filter((r) => BK.okRound(r) && BK.stats([r]).holes), SG.merge(f.short_game_tests, [])).map((x) => x.date).filter((d) => C.dayOf(d) != null && d <= today).sort();
  return days.length ? WEEK.mondayOf(days[days.length - 1]) : null;
}

module.exports = { SITE, stopAt, of, says, html, text, letter, lastWeek };
