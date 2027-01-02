// Tests for the people who play together (js/group.js): the link, the copy of someone's clubs and shots, a
// player's card going up and coming down, a game on several phones that stays the same on all of them, and
// what's done with a record that isn't what it should be.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const G = require('../js/group.js');
const GM = require('../js/game.js');
const COURSES = require('../js/courses.js');

const PEOPLE = require('./people.js');
const recent = (l) => C.recentSessions(l);
const GID = 'AbCdEfGhIjKlMnOpQrStUvWx';

section('playing together: the link');
{
  eq(G.linkTo('https://golf.example/site/?player=gus#game', GID), 'https://golf.example/site/#join=' + GID, 'the site’s address, with nothing of his own on it');
  eq([G.joinFrom('#join=' + GID), G.joinFrom('#home&join=' + GID), G.joinFrom('#join=' + GID.slice(0, 11)), G.joinFrom('#join='), G.joinFrom('#rounds'), G.joinFrom(''), G.joinFrom(null)],
    [{ gid: GID, rest: '' }, { gid: GID, rest: 'home' }, { gid: '', rest: '' }, { gid: '', rest: '' }, null, null, null], 'read back; one cut short in the text says so; anything else isn’t one');
  eq([G.joinFrom('#join=' + GID + '/../people'), G.joinFrom('#join=<b>' + GID)], [{ gid: '', rest: '' }, { gid: '', rest: '' }], 'nothing but letters and numbers gets through');
}

section('playing together: the copy of someone’s clubs and shots');
{
  // what the game makes of a set of shots, without the shots' own names, and where two of them part
  const pools = (d, chart) => JSON.stringify(GM.playPools(d.sessions, d.equipment, C.yardageChart(chart), recent), (k, v) => (k === 'id' || k === 'target_yds' || v === null ? undefined : v));
  const parts2 = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a === b ? '' : `${a.slice(Math.max(0, i - 60), i + 60)} | ${b.slice(Math.max(0, i - 60), i + 60)}`; };
  PEOPLE.IDS.forEach((f) => {
    const d = PEOPLE.file(f), t = G.copyOf({ clubs: d.clubs, hand: 'R', equipment: d.equipment, chart: d.yardage_chart, index: 18.4, sessions: d.sessions }), r = G.readCopy(t);
    eq(parts2(pools(r, r.yardage_chart), pools(d, d.yardage_chart)), '', `${f}: every club plays just as it does from his own data`);
    eq([r.index, r.equipment.hand, C.sortClubs(Object.keys(r.clubs))], [18.4, 'R', C.sortClubs(Object.keys(d.clubs))], `${f}: his index, his hand and his clubs`);
    ok(t.length < 250000 && !/"(goal|note|swing_review|stat_book|coach|model|source|baseline|personal)/i.test(t), `${f}: and nothing else of his (${Math.round(t.length / 1000)} thousand characters)`);
    ok((d.personal_goals || []).every((g) => t.indexOf(g.text) < 0) && Object.values((d.equipment || {}).bag || {}).every((b) => !b.model || t.indexOf(b.model) < 0), `${f}: not a goal, or what makes of clubs they are`);
    eq(parts2(G.copyOf({ clubs: r.clubs, hand: r.equipment.hand, equipment: r.equipment, chart: r.yardage_chart, index: r.index, sessions: r.sessions }), t), '', `${f}: a copy of the copy is the same`);
    eq(G.stampOf(t), G.stampOf(t.slice()), `${f}: and has the same stamp`);
  });
  const leo = PEOPLE.file('leo'), say = (d) => G.copyOf(Object.assign({ clubs: leo.clubs, hand: 'R', equipment: leo.equipment, chart: null, index: null, sessions: leo.sessions }, d));
  ok(new Set([say({}), say({ index: 20 }), say({ hand: 'L' }), say({ sessions: leo.sessions.slice(0, -1) }), say({ clubs: { '7i': '7 iron' } })].map(G.stampOf)).size === 5, 'a new stamp once anything in it changes');

  // somebody who's hit thousands: the newest, and no more than it may hold
  const lots = Array.from({ length: 60 }, (_, i) => ({ id: 's' + i, date: `2026-${String(1 + Math.floor(i / 25)).padStart(2, '0')}-${String(1 + i % 25).padStart(2, '0')}`, device: 'Toptracer', shots: Array.from({ length: 100 }, (_, k) => ({ id: 'x', time: '10:' + String(k % 60).padStart(2, '0'), club: '7i', carry_yds: 120.123456 + k, total_yds: 130.654321, ball_speed_mph: 90.111111, launch_deg: 20.222222, apex_ft: 60.333333, landing_deg: 40.444444, hang_time_s: 4.555555, curve_ft: 5.666666, offline_ft: -5.777777, club_speed_mph: 70.888888, smash_factor: 1.3333333, spin_rpm: 6000.123456 })) }));
  const big = G.copyOf({ clubs: { '7i': '7 iron' }, sessions: lots }), back = G.readCopy(big), n = back.sessions.reduce((t, s) => t + s.shots.length, 0);
  ok(big.length <= 240000 && n >= 900 && n <= 1200 && back.sessions[back.sessions.length - 1].date === lots[59].date, `the newest ${n} of 6,000 shots, in ${big.length} characters`);
  const twice = G.readCopy(G.copyOf({ clubs: { PW: 'Wedge' }, sessions: [{ id: '2026-12-01-a', date: '2026-12-01', shots: [{ club: 'PW', carry_yds: 80 }] }, { id: '2026-12-01-b', date: '2026-12-01', shots: [{ club: 'PW', carry_yds: 90 }] }] }));
  eq(twice.sessions.map((s) => s.shots[0].carry_yds), [80, 90], 'two sessions on one day stay in order');
  const parts = G.readCopy(G.copyOf({ clubs: { SW: 'Sand wedge' }, sessions: [{ id: 'a', date: '2026-12-01', shots: [{ club: 'SW', carry_yds: 40, partial: true, swing: '9:00' }, { club: 'SW', carry_yds: 30, partial: true }, { club: 'SW', carry_yds: 70 }, { club: 'Putter', carry_yds: 3 }] }] }));
  eq(parts.sessions[0].shots.map((x) => [x.swing || null, !!x.partial]), [['9:00', true], [null, true], [null, false]], 'half swings stay half swings; what isn’t a club he hits stays out');
  // the direction a ball started in, from a launch monitor that gives it instead of a curve: it goes with the shot, last,
  // so that a page from before it reads the rest as it always has, and a copy from before is a shot without one
  {
    const said = G.copyOf({ clubs: { '7i': '7 iron' }, sessions: [{ id: 'a', date: '2026-12-01', shots: [{ club: '7i', carry_yds: 120, total_yds: 128, offline_ft: 9, launch_dir_deg: -2.5 }, { club: '7i', carry_yds: 121, offline_ft: 6, curve_ft: 3 }] }] }), rows = JSON.parse(said).sessions[0][2];
    eq(rows, [[0, '7i', 0, 120, 128, null, null, null, null, null, null, 9, null, null, null, -2.5], [0, '7i', 0, 121, null, null, null, null, null, null, 3, 6]], 'at the end of its numbers, and only when there is one');
    eq(G.readCopy(said).sessions[0].shots.map((x) => [x.offline_ft, x.curve_ft, x.launch_dir_deg]), [[9, null, -2.5], [6, 3, null]], 'and it’s there to play with');
  }
  // how his weeks went, for the challenge on their Home pages (js/week.js)
  const weeks = [['2027-01-04', 'number', 20, 40, 60, 18], ['2026-12-28', 'putt', 9]], W = require('../js/week.js');
  eq([G.readCopy(say({ weeks })).weeks, G.readCopy(say({ weeks: [['2027-01-04', 'number', 90, 40, 60, 18]] })).weeks, G.readCopy(say({})).weeks, G.readCopy('{"v":1}').weeks, G.readCopy('{"v":1,"weeks":{"2027-01-04":5}}').weeks], [W.readWeeks(weeks), {}, {}, null, null], 'his weeks go with it, each checked; an older page’s copy hasn’t any');
  const none = G.readCopy(G.copyOf({}));
  eq([none.clubs, none.equipment, none.sessions, none.yardage_chart, none.index], [{}, { hand: 'R', bag: {} }, [], null, null], 'somebody with nothing yet');

  // a copy that's been written by hand, or by something else
  eq([null, undefined, '', 'hello', '[]', '{}', '{"v":2}', 5, '{"v":1'].map(G.readCopy), Array(9).fill(null), 'not a copy: nothing');
  const odd = G.readCopy(JSON.stringify({ v: 1, hand: '<b>', index: 'low', clubs: { '7i': '<img src=x onerror=alert(1)>  long '.repeat(9), '<script>': 'x', PW: 5, __proto__: 1 }, loft: { '7i': 999, PW: '46', '9i': 40, '../x': 1 }, chart: { date: 'x' },
    sessions: [null, 7, ['soon', 'x', []], ['2026-12-01', { a: 1 }, [null, [], [0, '<b>', 0, 1], ['25:99x', '7i', 'half', 120, 'x', null, Infinity], ['10:05', '7i', 0, 121]]]] }));
  eq([Object.keys(odd.clubs), odd.clubs['7i'].length, odd.equipment, odd.yardage_chart, odd.index], [['7i'], 40, { hand: 'R', bag: { '7i': { model: '', loft_deg: null }, PW: { model: '', loft_deg: null }, '9i': { model: '', loft_deg: 40 } } }, null, null], 'only what’s known is read, and a name no longer than it may be');
  eq(odd.sessions.map((s) => [s.date, s.device, s.shots.map((x) => [x.club, x.time, x.carry_yds, x.total_yds, !!x.partial])]), [['2026-12-01', '', [['7i', null, 120, null, true], ['7i', '10:05', 121, null, false]]]], 'and only shots that are shots');
  ok(GM.playPools(odd.sessions, odd.equipment, C.yardageChart(odd.yardage_chart), recent)['7i'], 'the game can still play what’s left');
  const flood = G.readCopy(JSON.stringify({ v: 1, sessions: Array.from({ length: 900 }, () => ['2026-12-01', 'x', Array.from({ length: 9 }, () => [0, '7i', 0, 100])]) }));
  eq(flood.sessions.reduce((t, s) => t + s.shots.length, 0), 1200, 'and never more than it may hold');
}

// ----- A game -----
const course = COURSES.card ? COURSES.card('harding-park') : COURSES.get('harding-park');
const card9 = (id) => COURSES.get(id);
// a hole played the way the page writes it down: the strokes, and for the first, where it went
const strike = (p, i, o = {}) => {
  const c = p.round.cards[i], first = !c.shots.length;
  const s = first && c.par === 3 ? { kind: 'real', lie: o.green ? 'green' : 'rough', result: 'ok', penalty: 0, pinFt: o.green || 90, from: [0, 0], to: [0, 150] }
    : first ? { kind: 'real', lie: o.fair ? 'fairway' : 'rough', result: 'ok', penalty: 0, from: [0, 0], to: [0, o.fair || 180] }
    : { kind: 'putt', lie: 'green', result: 'ok', penalty: 0 };
  if (o.left !== undefined) s.left = o.left;
  if (o.pen) s.penalty = o.pen;
  c.shots.push(s);
  c.strokes += 1 + (o.pen || 0);
  c.penalties += o.pen || 0;
  p.at = c.n;
};
const hole = (p, i, score, o) => { strike(p, i, o); while (p.round.cards[i].strokes < score) strike(p, i); Object.assign(p.round.cards[i], { done: true, score: p.round.cards[i].strokes }); };
const pickUp = (p, i) => { const c = p.round.cards[i]; Object.assign(c, { done: true, picked: true, score: GM.MAX_OVER * c.par }); p.at = c.n; };
const holes = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const ask = { course: 'harding-park', tee: 'white', label: 'Front 9', game: 'stroke', holes, seed: 4242, easy: false };
const PLAYERS = [{ uid: 'uA', id: 'nate', name: 'Nate', strokes: 0 }, { uid: 'uA', id: 'gus', name: 'Gus', strokes: 5 }, { uid: 'uB', id: 'u-uB', name: 'Sam', strokes: 9 }];
// the record in the database, and what each phone does with it
const server = (players = PLAYERS, more = {}) => Object.assign({ id: 'game1', v: 1, by: 'uA', made: '2026-12-29T18:00:00.000Z', over: false }, G.startOf(Object.assign({}, ask, { players }, more)));
const phone = (rec, uid) => G.toMatch(G.readGame(rec, card9), uid, course, (s) => ({ id: s.who, name: s.name, hand: 'R' }));
const send = (m, rec, now = 1) => { G.touch(m); const out = G.outbox(m, now); out.forEach((x) => { rec['c' + x.i] = x.text; G.wentUp(m, x); }); return out.length; };
const look = (m, rec) => G.merge(m, G.readGame(rec, card9));
const sums = (m) => { const l = G.live(m), s = GM.matchOf(l.players, course); return JSON.stringify([s.holes, s.totals, s.carry, s.bestPin, s.bestDrive]); };

section('playing together: a card, as it goes up and comes down');
{
  const rec = server(), a = phone(rec, 'uA'), me = a.players[0];
  hole(me, 0, 5, { fair: 231.44 });
  hole(me, 1, 6, { pen: 1 });
  pickUp(me, 3);
  hole(me, 7, 2, { green: 11.26 });
  strike(me, 4, { left: 212.4 });
  const t = G.cardText(me.round, me.at, 1767000000000), r = G.readCard(t);
  eq(r, { t: 1767000000000, on: 5, h: [{ n: 1, s: 5, d: 1, far: 231.4 }, { n: 2, s: 6, d: 1, p: 1 }, { n: 4, s: 10, d: 1, k: 1 }, { n: 5, s: 1, to: 212, at: 'rough' }, { n: 8, s: 2, d: 1, pin: 11.3 }] }, 'each hole’s strokes, penalties and contests, and where the ball is on the one he’s playing');
  ok(t.length < 400, 'and nothing more');
  const b = phone(Object.assign({}, rec, { c0: t }), 'uB'), him = b.players[0];
  eq(G.cardText(him.round, him.at, 1767000000000), t, 'the other phone has the same card');
  eq(him.round.cards.map((c) => [c.done, c.score, !!c.picked]).slice(0, 5), [[true, 5, false], [true, 6, false], [false, null, false], [true, 10, true], [false, null, false]], 'finished, picked up or still going');
  eq([GM.driveOf(him.round.cards[0]), GM.driveOf(him.round.cards[1]), GM.pinOf(him.round.cards[7])], [231.4, null, 11.3], 'and the same drive and tee shot for the contests');
  const ace = phone(Object.assign({}, rec, { c0: JSON.stringify({ t: 1, on: 8, h: [{ n: 8, s: 1, d: 1, pin: 0 }] }) }), 'uB').players[0].round.cards[7];
  eq([ace.score, GM.pinOf(ace)], [1, 0], 'a hole in one');
  const full = phone(rec, 'uA').players[0];
  full.round.cards.forEach((c, i) => { hole(full, i, 2 * c.par, { fair: 200.123, green: 20.55 }); });
  ok(G.cardText(full.round, 9, Date.now()).length < 700, 'a whole nine is a few hundred characters');

  eq([null, '', 'x', '[]', 5, '{"h":7}', '{"on":99,"t":"now","h":[null]}'].map(G.readCard), Array(7).fill({ t: 0, on: 0, h: [] }), 'not a card: nothing on it');
  eq(G.readCard(JSON.stringify({ t: -1, on: 3, h: [{ n: 1, s: 4, d: 1 }, { n: 1, s: 1, d: 1 }, { n: 19, s: 3, d: 1 }, { n: 2, s: 0, d: 1 }, { n: 3, s: 2.5 }, { n: 4, s: 99, d: 1 }, { n: 5, s: 2, to: -4, at: '<b>', p: 'x' }, { n: 6, s: 3, d: 1, far: 9999, pin: 'close', to: 5 }] })),
    { t: 0, on: 3, h: [{ n: 1, s: 4, d: 1 }, { n: 5, s: 2 }, { n: 6, s: 3, d: 1 }] }, 'holes that aren’t there, scores nobody makes and words nobody uses are left out');
  eq(G.readCard(JSON.stringify({ h: [], x: 'y'.repeat(21000) })), { t: 0, on: 0, h: [] }, 'one that’s too long isn’t read');
  const over = phone(Object.assign({}, rec, { c0: JSON.stringify({ h: [{ n: 1, s: 20, d: 1 }] }) }), 'uB').players[0].round.cards[0];
  eq([over.done, over.score], [false, null], 'more than double par isn’t a score here');
}

section('playing together: where somebody is');
{
  const m = phone(server(), 'uA'), p = m.players[0], now = 1767000000000, says = () => G.whereSays(G.where(p));
  eq(says(), 'Hasn’t started yet', 'before the first tee');
  p.at = 1; eq(says(), 'On the tee at hole 1', 'on the tee');
  strike(p, 0, { left: 187.6 }); eq(says(), 'Hole 1, 1 stroke, 188 yds to go', 'after a stroke');
  Object.assign(p.round.cards[0].shots[0], { left: 1, at: 'fringe' }); eq(says(), 'Hole 1, 1 stroke, 1 yd to go', 'a yard is a yard');
  p.round.cards[0].shots.pop(); p.round.cards[0].strokes = 0; strike(p, 0, { left: 9 }); p.round.cards[0].shots[0].lie = 'green'; eq(says(), 'Hole 1, 1 stroke, on the green', 'on the green');
  hole(p, 0, 4); eq(says(), 'Finished hole 1', 'finished it');
  p.at = 2; eq([says(), G.where(p).played, G.where(p).toPar], ['On the tee at hole 2', 1, 0], 'on the next');
  p.out = true; eq(says(), 'Stopped after 1 hole', 'stopped');
  p.out = false; p.round.cards.forEach((c, i) => { if (!c.done) hole(p, i, c.par); }); eq(says(), 'Finished', 'finished');
  const q = m.players[1]; q.out = true; eq(G.whereSays(G.where(q)), 'Isn’t playing', 'somebody who never did');
  eq([1, 4, 5, 59, 61, 200, 1500, 4000].map((min) => G.agoSays(now - min * 60000, now)), ['', '', '5 min ago', '59 min ago', 'an hour ago', '3 hours ago', 'a day ago', '3 days ago'], 'how long since his phone last said so');
  eq(G.agoSays(0, now), '', 'nothing when it never has');
}

section('playing together: a game’s record');
{
  const rec = server(), g = G.readGame(rec, card9);
  eq([g.course, g.tee, g.label, g.game, g.holes, g.seed, g.easy, g.by, g.over], ['harding-park', 'white', 'Front 9', 'stroke', holes, 4242, false, 'uA', false], 'the game as it was set up');
  eq(g.seats.map((s) => [s.i, s.uid, s.who, s.name, s.strokes, s.out]), [[0, 'uA', 'nate', 'Nate', 0, false], [1, 'uA', 'gus', 'Gus', 5, false], [2, 'uB', 'u-uB', 'Sam', 9, false]], 'who’s in it, and whose phone plays them');
  ok(rec.setup.length < 4000 && server(PLAYERS, { holes: course.holes.map((h) => h.n) }).setup.length < 1000, 'well inside what the rules allow');
  const bad = (d) => G.readGame(Object.assign({}, rec, d), card9), set = (d) => bad({ setup: JSON.stringify(Object.assign(JSON.parse(rec.setup), d)) });
  eq([null, undefined, {}, [], 'x'].map((x) => G.readGame(x, card9)), Array(5).fill(null), 'not a game');
  eq([bad({ setup: 'x' }), bad({ setup: '[]' }), set({ course: 'pebble' }), set({ course: 5 }), set({ tee: 'gold2' }), set({ holes: [] }), set({ holes: [1, 1] }), set({ holes: [1, 22] }), set({ holes: 'all' }), set({ seed: 'x' }), bad({ p1: '', p2: '' })], Array(11).fill(null), 'a course, tees or holes this page doesn’t have, or nobody to play');
  const odd = bad({ n0: '<b>x</b>'.repeat(20), x1: 'yes', c2: 7, made: 'yesterday', over: 1, setup: JSON.stringify(Object.assign(JSON.parse(rec.setup), { strokes: [-4, 'x', 500], who: ['<b>', null], game: 'chess', label: 5, easy: 'yes' })) });
  eq([odd.seats.map((s) => [s.who, s.strokes, s.out, s.card]), odd.seats[0].name.length, odd.made, odd.over, odd.game, odd.label, odd.easy], [[['u-uA', 0, false, ''], ['u-uA', 0, false, ''], ['u-uB', 0, false, '']], 40, '', false, 'stroke', '', false], 'anything that isn’t what it should be is left at what it usually is');
  ok(phone(odd && Object.assign({}, rec, { c0: '{', n1: '' }), 'uB').players.length === 3, 'and the game still opens');
}

section('playing together: one game, several phones');
{
  const rec = server(), a = phone(rec, 'uA'), b = phone(rec, 'uB');
  eq([a.players.map((p) => p.here), b.players.map((p) => p.here), a.order, b.order], [[true, true, false], [false, false, true], [0, 1, 2], [2, 0, 1]], 'each phone plays its own, and they go first on it');
  eq([a.hole, a.over, a.on, a.started], [0, false, { id: 'game1', by: 'uA', made: '2026-12-29T18:00:00.000Z', begun: false }, '2026-12-29'], 'on the first tee');
  eq([a.players[0].round.seed, b.players[2].round.seed, a.players[2].round.cards.length], [4242, 4242, 9], 'everyone has the same pins and the same holes');
  eq([send(a, rec), send(b, rec)], [0, 0], 'nothing to say before anyone’s done anything');
  hole(a.players[0], 0, 4, { fair: 240 });
  eq([send(a, rec), send(a, rec)], [1, 0], 'his card goes up once, and only his');
  eq([look(b, rec), b.players[0].round.cards[0].score, G.whereSays(G.where(b.players[0]))], [{ news: true, mine: false }, 4, 'Finished hole 1'], 'and the other phone has it');
  eq(look(b, rec), { news: false, mine: false }, 'looking again is nothing new');
  // each at his own pace: B is two holes on before A's second player has begun
  hole(b.players[2], 0, 6, { fair: 251 }); hole(b.players[2], 1, 5); hole(b.players[2], 2, 3, { green: 14 }); send(b, rec);
  hole(a.players[1], 0, 5); send(a, rec);
  look(a, rec); look(b, rec);
  eq([G.live(a) === a, sums(a) === sums(b), GM.matchOf(a.players, course).holes.length], [true, true, 1], 'the sums go as far as everyone has, and say the same on both');
  eq([a.hole, b.hole], [0, 0], 'and nobody’s moved on by it');
  // to the end
  [0, 1, 2].forEach((k) => { const m = k < 2 ? a : b, p = m.players[k]; p.round.cards.forEach((c, i) => { if (!c.done) hole(p, i, c.par + (i + k) % 3, { fair: 200 + 7 * i + 11 * k, green: 5 + i + 3 * k }); }); send(m, rec); });
  const ra = look(a, rec), rb = look(b, rec);
  eq([ra.news, rb.news, a.over, b.over, !!a.ended, sums(a) === sums(b), GM.matchOf(b.players, course).done], [true, true, true, true, false, true, true], 'once everyone’s finished it’s over on both, with the same totals');
  const late = phone(rec, 'uB');
  eq([late.over, sums(late) === sums(a), late.hole], [true, true, 8], 'and on a phone that opens it afterwards');
}

section('playing together: when things cross');
{
  // a shot taken back, on the way to the same place
  const rec = server(), a = phone(rec, 'uA'), b = phone(rec, 'uB'), me = a.players[0];
  strike(me, 0, { left: 180 }); send(a, rec); look(b, rec);
  eq(b.players[0].round.cards[0].strokes, 1, 'one stroke');
  Object.assign(me.round.cards[0], { shots: [], strokes: 0 }); send(a, rec);
  eq([look(b, rec).news, b.players[0].round.cards[0].strokes, b.players[0].round.cards[0].shots.length, G.whereSays(G.where(b.players[0]))], [true, 0, 0, 'On the tee at hole 1'], 'a shot he took back goes from there too');
  // no signal: it all goes up at once later, and nothing that comes down meanwhile undoes it
  hole(me, 0, 5); G.touch(a); hole(me, 1, 4);
  eq([look(a, rec), me.round.cards.slice(0, 2).map((c) => c.score)], [{ news: false, mine: false }, [5, 4]], 'what he’s done here stands until it’s gone up');
  send(a, rec); look(b, rec);
  eq(b.players[0].round.cards.slice(0, 3).map((c) => c.score), [5, 4, null], 'and then the others have it');
  // another shot while the last one was on its way up
  G.touch(a); strike(me, 2, { left: 90 }); G.touch(a);
  const out = G.outbox(a, 1); strike(me, 2, { left: 3 }); G.touch(a);
  out.forEach((x) => { rec['c' + x.i] = x.text; G.wentUp(a, x); });
  eq([me.due, send(a, rec), me.due], [true, 1, false], 'isn’t lost: it goes up next');
  // or one hit as an older copy of the game, asked for before his last card went up, comes in
  const rec2 = server(), a2 = phone(rec2, 'uA'), nate = a2.players[0];
  strike(nate, 0, { left: 90 }); send(a2, rec2);
  const old = Object.assign({}, rec2);
  strike(nate, 0, { left: 3 }); send(a2, rec2); hole(nate, 0, 4);
  eq([look(a2, old), nate.round.cards[0].score, nate.due, send(a2, rec2), G.readCard(rec2.c0).h, look(a2, rec2).news], [{ news: false, mine: false }, 4, true, 1, [{ n: 1, s: 4, d: 1 }], false], 'and nor is one hit as an older copy of the game comes in');

  // he puts his phone down and carries on at his computer, and then picks the phone up again
  const pc = phone(rec, 'uA'), him = pc.players[0];
  eq([pc.hole, him.round.cards.slice(0, 4).map((c) => c.score), him.round.cards[2].strokes], [0, [5, 4, null, null], 0], 'the computer opens it at the hole he was on, from its tee');
  hole(him, 2, 3); hole(him, 3, 5); send(pc, rec);
  Object.assign(me.round, { idx: 2, ball: { x: 1, z: 140, lie: 'green' } });
  eq([look(a, rec), me.round.cards.slice(0, 4).map((c) => c.score), a.hole, me.round.ball], [{ news: true, mine: true }, [5, 4, 3, 5], 0, null], 'the phone takes the holes he finished there, and the ball he’d left on one of them');
  eq([send(a, rec), look(pc, rec)], [0, { news: false, mine: false }], 'and doesn’t send them back again');
  hole(me, 4, 4); send(a, rec);
  eq([look(pc, rec).mine, him.round.cards[4].score, send(pc, rec)], [true, 4, 0], 'and back the other way');
  // both at once: the one further on wins, and they settle
  hole(me, 5, 6); hole(him, 5, 3); hole(him, 6, 4); send(a, rec); send(pc, rec);
  for (let k = 0; k < 3; k++) { look(a, rec); look(pc, rec); send(a, rec); send(pc, rec); }
  const cards = [a, pc].map((m) => m.players[0].round.cards.map((c) => c.score));
  eq([cards[0][6], cards[1][6], G.outbox(a, 1).length, G.outbox(pc, 1).length], [4, 4, 0, 0], 'two of his devices at once come to rest, with nothing lost off the further one');
}

section('playing together: stopping, and playing on without somebody');
{
  const rec = server(), a = phone(rec, 'uA'), b = phone(rec, 'uB');
  hole(a.players[0], 0, 4); hole(a.players[1], 0, 5); hole(a.players[0], 1, 4); hole(a.players[1], 1, 4); send(a, rec);
  hole(b.players[2], 0, 6); send(b, rec); look(a, rec); look(b, rec);
  eq(GM.matchOf(a.players, course).holes.length, 1, 'waiting for Sam on the second');
  rec.x2 = true;
  eq([look(a, rec).news, G.whereSays(G.where(a.players[2])), GM.matchOf(G.live(a).players, course).holes.length, G.live(a).players.length, G.live(a).order], [true, 'Stopped after 1 hole', 2, 2, [0, 1]], 'Sam stops: the sums go on without them');
  look(b, rec);
  eq([b.players[2].out, G.holeNow(b), sums(a) === sums(b), b.over], [true, 8, true, false], 'on Sam’s phone too, with the game still going');
  a.players.slice(0, 2).forEach((p) => p.round.cards.forEach((c, i) => { if (!c.done) hole(p, i, c.par); })); send(a, rec);
  look(a, rec); look(b, rec);
  eq([a.over, b.over, !!b.ended], [true, true, false], 'it’s over when the others finish');
  rec.x2 = false;
  const c = phone(server(), 'uA');
  eq([G.allDone(c), G.merge(c, G.readGame(Object.assign(server(), { over: true }), card9)), c.over, c.ended], [false, { news: true, mine: false }, true, true], 'the one who started it ends it for everyone');
  const all = phone(server(), 'uA'); all.players.forEach((p) => { p.out = true; });
  eq([G.allDone(all), G.live(all).players.length], [false, 0], 'nobody left: not a finished game');
  // a record that isn't about the same players
  const d = phone(server(), 'uA'), other = G.readGame(Object.assign(server(), { p0: 'uZ', c0: JSON.stringify({ h: [{ n: 1, s: 4, d: 1 }] }) }), card9);
  eq([G.merge(d, other), d.players[0].round.cards[0].done], [{ news: false, mine: false }, false], 'somebody else’s card never lands on his');
}

section('playing together: how often to look, and shots hit on somebody else’s phone');
{
  eq([[0, true], [0, false], [179000, false], [180000, false], [899000, false], [900000, false], [1e9, true]].map(([ms, on]) => G.wait(ms, on)), [15000, 6000, 6000, 15000, 15000, 60000, 15000], 'often while he’s waiting, less the longer it goes on');
  const shots = [{ id: 1, date: '2026-12-29', r: { time: '18:04', club: '7i', carry_yds: 131, total_yds: 140, ball_speed_mph: 95.5, offline_ft: -12 }, part: false }, { id: 2, date: '2026-12-29', r: { time: '18:06', club: 'SW', carry_yds: 40 }, part: true }];
  eq(G.readShots(G.shotsText(shots)), [{ date: '2026-12-29', r: { time: '18:04', club: '7i', carry_yds: 131, total_yds: 140, ball_speed_mph: 95.5, offline_ft: -12 }, part: false }, { date: '2026-12-29', r: { time: '18:06', club: 'SW', carry_yds: 40 }, part: true }], 'they come through as they were');
  eq([null, 'x', '{}', '{"v":1}', '{"v":1,"shots":[null,5,["soon",0,"7i",0,100],["2026-12-29",0,"<b>",0,100],["2026-12-29",0,"7i",0],["2026-12-29",0,"7i",0,-3]]}'].map(G.readShots), [[], [], [], [], []], 'and nothing that isn’t a shot does');
  eq(G.readShots(G.shotsText([{ id: 3, date: '2026-12-29', r: { time: '18:09', club: '7i', carry_yds: 130, offline_ft: 6, launch_dir_deg: 1.4 }, part: false }]))[0].r, { time: '18:09', club: '7i', carry_yds: 130, offline_ft: 6, launch_dir_deg: 1.4 }, 'the direction it started in too');
  const why = { time: '18:09', club: '7i', carry_yds: 130, spin_axis_deg: -4, club_path_deg: 2.1, attack_angle_deg: -3.5 };
  eq(G.readShots(G.shotsText([{ id: 4, date: '2026-12-29', r: why, part: false }]))[0].r, why, 'and the club’s path, its angle of attack and the spin’s tilt, because it’s his own ball');
  const seen = G.readCopy(G.copyOf({ clubs: { '7i': '7 iron' }, sessions: [{ id: 's', date: '2026-12-29', device: 'Rapsodo', shots: [Object.assign({ id: 's-1' }, why)] }] })).sessions[0].shots[0];
  eq([seen.carry_yds, ['spin_axis_deg', 'club_path_deg', 'attack_angle_deg'].filter((k) => k in seen)], [130, []], 'the others see how far it went, and none of those three');
  eq(G.readShots(JSON.stringify({ v: 1, shots: Array.from({ length: 900 }, () => ['2026-12-29', 0, '7i', 0, 100]) })).length, 600, 'or more than anyone hits in a day');
  // a real round's card this phone kept for them
  const BK = require('../js/book.js'), round = BK.cardOf(BK.cleanRound(Object.assign(BK.newRound({ date: '2026-12-29', course: 'sharp-park', tee: 'white', salt: 'ab12', holes: [{ n: 1, par: 4 }, { n: 2, par: 3 }] }), { cards: [{ n: 1, par: 4, putts: 2 }, { n: 2, par: 3, putts: 1 }] })), COURSES.card), read = (d) => BK.cardOf(d, COURSES.card);
  eq(G.readRound(G.roundText(round), read), round, 'a card they had kept for them goes the same way');
  eq([null, 'x', '{}', '{"v":1}', '{"v":2,"round":{}}', '{"v":1,"round":[]}', '{"v":1,"round":{"id":"x"}}', G.shotsText(shots), JSON.stringify({ v: 1, round: Object.assign({}, round, { more: 'x'.repeat(60000) }) })].map((t) => G.readRound(t, read)), Array(9).fill(null), 'and nothing that isn’t one is read as one');
  eq([G.shotsText(shots), G.roundText(round), '{"v":2,"round":{}}', '{"v":1,"swing":{}}', 'x', null, '{"v":1,"round":[]}'].map(G.kindOf), ['shots', 'round', '', '', '', '', ''], 'the page knows which it’s been sent, and that something else is neither');
}

section('playing together: the page’s part');
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const fn = (name) => { const a = app.search(new RegExp(`^  function ${name}\\(`, 'm')), line = app.slice(a, app.indexOf('\n', a)); return a < 0 ? '' : /\}$/.test(line) ? line : app.slice(a, app.indexOf('\n  }\n', a)); };
  const act = (name) => { const a = app.indexOf(`\n    '${name}'(`), line = app.slice(a + 1, app.indexOf('\n', a + 1)); return a < 0 ? '' : /\},?$/.test(line) ? line : app.slice(a, app.indexOf('\n    },', a)); };
  // what the others can see
  ok((app.match(/GROUP\.copyOf\(/g) || []).length === 1 && /GROUP\.copyOf\(\{ clubs: data\.clubs, hand: gmHandOf\(gmState\(\), data\), equipment: data\.equipment, chart: file\.yardage_chart, index: tgIndex\(playerId\), sessions: data\.sessions, weeks: wkMine\(\) \}\)/.test(fn('frMine'))
    && !/email|goal|note|round/i.test(fn('frMine')) && /list: WEEK\.weeksOf\(\{ sessions: data\.sessions, tests: data\.tests, from \}, m\)/.test(fn('wkMine')), 'the others see his clubs, hand, shots, index and how his weeks went: no goals, notes, rounds or email go up');
  ok(/can see each other’s name, clubs, range shots and handicap index, so the game can play them, and everyone’s score in the week’s challenge\. Nobody sees your goals, notes, rounds or email\./.test(app) && /can see your name, clubs, range shots, handicap index, your score in the week’s challenge and the games/.test(app), 'and it says so before he makes or takes a link');
  ok((app.match(/acct\.share\(/g) || []).length === 1 && /bundleStatus !== 'fresh'\) return/.test(fn('frShare')) && /if \(!gid \|\| !ownPage\(\) \|\|/.test(fn('frShare')) && /if \(!frBegun \|\| !frGid\(\) \|\| !ownPage\(\)\) return;/.test(fn('frTick')), 'they go up from his newest data, never from a page that hasn’t read them yet, or from somebody else’s');
  // the link
  ok(app.indexOf('\n  takeJoin();') > 0 && app.indexOf('\n  takeJoin();') < app.indexOf('const ui = freshUI();') && /history\.replaceState\(/.test(fn('takeJoin')) && !/\$\{[^}]*\bgid\b[^}]*\}/.test(fn('jnHtml')), 'an invitation comes out of the address before anything else reads it, and never goes in the page’s markup');
  ok(/acct\.joinGroup\(/.test(fn('jnJoin')) && (app.match(/acct\.joinGroup\(/g) || []).length === 1 && /'jn-go'\(\) \{ jnJoin\(\); \}/.test(app), 'nobody’s joined without tapping Join');
  // on one phone the hole saves the game that's kept; on several, his own
  ok(/t = tgState\(\), one = tgMatch\(t\);/.test(fn('renderGameNow')) && /renderTogether\(el, tgShowing === 2 \? ogState\(\) : t, many \|\| one\)/.test(fn('renderGameNow')), 'the game on the page is the one that’s saved, so no hole of it is lost');
  ok(/ui\.game\.tg == null && !ui\.game\.setup && away\.length/.test(fn('renderGameNow')) && /m\.on\.begun && !m\.over/.test(fn('ogGoing')), 'a game somebody else starts never takes the tab over: it waits for him to play');
  // a hole he's playing
  ok(/else if \(gm && !r\.mine && !r\.m\.over\) ogOthersDraw\(r\.m\);/.test(fn('ogShow')) && !/renderGame|gmMount/.test(fn('ogOthersDraw')), 'what the others do never touches the hole he’s playing');
  ok(/m\.on && !more/.test(fn('smGo')) && /See how everyone’s doing/.test(fn('smHoledHtml')), 'the big screen goes on without the ones at home');
  // shots hit on this phone by somebody whose page he can't change
  ok(/mineKey\('guest\.' \+ sendUid\(id\)\)/.test(fn('lvLogKey')) && /canChange\(id\) \? \(canSave\(id\) \? 'file' : ''\) : lvTo\(id\) \? 'send' : ''/.test(fn('lvWay')) && /acct\.give\(to, GROUP\.shotsText\(his\)\)\.then\(\(\) => \{\s*lvDrop\(who, his\./.test(fn('lvSendTo')) && !/lvShotsKeep|lvDrop\([^w]/.test(fn('lvSendTo')), 'are kept apart, go to them alone, and stay here until they’ve gone');
  // a real round's card kept on this phone for one of them
  ok(/return bkMate\(id\) \? mineKey\('mate\.' \+ sendUid\(id\)\) : /.test(fn('bkKey')) && /const p = BK && players\.find\(\(x\) => x\.id !== playerId && canSave\(x\.id\)/.test(fn('syncOthers')) && !/tgPeople|bkPeople|bkMate/.test(fn('syncOthers') + fn('syncLeft')), 'their card is kept apart, and nothing’s saved on a page he hasn’t been let change');
  ok((app.match(/GROUP\.roundText\(/g) || []).length === 1 && /card = BK\.cardOf\(BK\.cleanRound\(r\), bkCourse\)/.test(fn('bkGive')) && /acct\.give\(lvTo\(p\.id\), GROUP\.roundText\(card\)\)/.test(fn('bkGive')), 'it goes to them alone, with only what cardOf says a round has');
  ok(/GROUP\.readRound\(x\.text, \(d\) => BK\.cardOf\(d, bkCourse\)\)/.test(fn('dcHave')) && !/bkMark|bkStore|saveJSON/.test(fn('dcHave')) && (app.match(/\bdcAdd\(/g) || []).length === 2 && /dcAdd\(x\)/.test(act('dc-add')), 'one that comes is read as if anybody had written it, and it’s in nobody’s rounds till he taps Add');
  ok(/bkMate\(bkPid\(\)\) \? '' : `<section class="bk-sec"><label class="bk-sub" for="bkNote">Notes/.test(app), 'there’s nowhere to type a note on their page of a hole');
  // nothing of theirs outlives it
  ok(/k === PALS \|\| k\.indexOf\(PAL\) === 0/.test(fn('frDrop')) && /frDrop\(\);/.test(fn('frLost')) && /ogStopAll\(\)/.test(act('fr-leave')), 'leaving takes their copies off this phone, and him out of the games');
  ok(/\.tg-sc\{position:relative;[^}]*overflow-x:auto\}/.test(html) && html.indexOf('src="js/group.js') > html.indexOf('src="js/game.js') && html.indexOf('src="js/group.js') < html.indexOf('src="js/app.js'), 'a wide card scrolls inside its own box, and the page has group.js before it needs it');
}
