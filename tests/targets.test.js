// Tests for the target game (js/targets.js): the targets and their rings, who gets which, turns, taking one back, the sums,
// every word it says, and the range itself, played on by the Game's own engine with real shots. Loaded by tests/core.test.js,
// which runs them all: node tests/core.test.js
'use strict';
const { eq, ok, section } = global.T;
const C = require('../js/core.js');
const GM = require('../js/game.js');
const FL = require('../js/flight.js');
const TR = require('../js/targets.js');
const LIVE = require('../js/live.js');
const PEOPLE = require('./people.js');

const rnd = (seed) => FL.rng(seed);
const near = (a, b, by) => Math.abs(a - b) <= by;
const poolsOf = (id) => { const d = PEOPLE.file(id); return { pools: GM.playPools(d.sessions, d.equipment, d.yardage_chart ? C.yardageChart(d.yardage_chart) : null, (l) => C.recentSessions(l)), equip: d.equipment }; };
const clubsOf = (pools) => GM.clubList(pools).map((p) => ({ club: p.club, carry: GM.planCarry(p), sure: GM.surely(p) }));
const GUS = poolsOf('gus'), NATE = poolsOf('nate'), LEO = poolsOf('leo');
const spot = (t, long, right) => ({ x: t.x + (long * t.x + right * t.z) / t.yds, z: t.z + (long * t.z - right * t.x) / t.yds });   // so many yds past a target's middle and right of it

section('the target game: nine targets, and what a ball’s worth');
{
  const T = TR.TARGETS;
  eq(T.map((t) => t.yds), [50, 75, 100, 125, 150, 175, 200, 225, 250], 'one every 25 yds from 50 to 250');
  ok(T.every((t, i) => t.i === i && near(Math.hypot(t.x, t.z), t.yds, 1e-9)), 'each exactly its own distance from where he hits');
  eq([T[0].out, T[2].out, T[8].out], [10, 15, 30], 'their rings grow with the distance');
  ok(T.every((a, i) => T.every((b, j) => j <= i || Math.hypot(a.x - b.x, a.z - b.z) > a.out + b.out + 1.5)), 'and no two touch, so a ball’s on one or none');
  const t = T[2], at = (long, right) => { const q = spot(t, long, right), s = TR.score(t, q.x, q.z); return [s.ring, s.pts, s.long, s.right]; };
  eq([at(0, 0), at(4.4, 0), at(0, -4.6), at(-8.9, 0), at(0, 9.1), at(14.9, 0), at(-15.1, 0)],
    [[3, 100, 0, 0], [3, 100, 4.4, 0], [2, 50, 0, -4.6], [2, 50, -8.9, 0], [1, 20, 0, 9.1], [1, 20, 14.9, 0], [0, 0, -15.1, 0]], 'at the 100: 100 within 4½ yds of the middle, 50 within 9, 20 within 15, and nothing past that');
  eq([at(4.5, 0)[1], at(9, 0)[1], at(0, -15)[1]], [100, 50, 20], 'on the line is in');
  eq(at(-6, 8), [1, 20, -6, 8], 'long and right are from where he stands, whichever side the target’s on');
  ok(T.every((a) => { const q = spot(a, 0, 3), s = TR.score(a, q.x, q.z); return s.long === 0 && s.right === 3; }), 'at every one of them');
}

section('the target game: who gets which target, and with what');
{
  const yds = (r) => r.map((i) => TR.TARGETS[i].yds);
  eq([yds(TR.reach(clubsOf(GUS.pools))), yds(TR.reach(clubsOf(LEO.pools)))], [[50, 75, 100, 125], [50, 75, 100, 125, 150]], 'out to what his longest club usually carries');
  eq(yds(TR.reach(clubsOf(NATE.pools))), [50, 75, 100, 125, 150, 175, 200, 225, 250], 'a long hitter gets them all');
  eq([yds(TR.reach([])), yds(TR.reach([{ club: 'PW', carry: 38, sure: true }])), yds(TR.reach([{ club: '7i', carry: 119, sure: true }])), yds(TR.reach([{ club: '7i', carry: 118.9, sure: true }]))],
    [[50, 75, 100, 125, 150], [50], [50, 75, 100, 125], [50, 75, 100]], 'somebody with no shots yet gets them out to 150, everybody gets the nearest, and up to 6 yds short will do');
  const bag = [{ club: 'SW', carry: 64, sure: true }, { club: 'PW', carry: 84, sure: true }, { club: '9i', carry: 97, sure: true }, { club: '7i', carry: 112, sure: true }];
  eq([50, 75, 90, 100, 104, 125].map((y) => TR.clubFor(bag, y, true)), ['SW', 'PW', '9i', '9i', '7i', '7i'], 'with real balls, the club that usually carries nearest, a little long sooner than a little short');
  eq([50, 75, 90, 100, 103, 125].map((y) => TR.clubFor(bag, y, false)), ['SW', 'PW', '9i', '9i', '7i', '7i'], 'on the phone, the shortest that gets there');
  eq(TR.clubFor([{ club: '9i', carry: 97, sure: true }, { club: '8i', carry: 101, sure: false }], 102, true), '9i', 'one he’s hardly hit only when it’s a lot nearer');
  eq(TR.clubFor([{ club: '9i', carry: 97, sure: true }, { club: '5w', carry: 150, sure: false }], 150, true), '5w', 'as it is here');
  eq(TR.clubFor([], 100, true), null, 'and none with no clubs to go by');

  let same = 0, games = 0, uneven = 0, first = 0, apart = 0;
  const reaches = [TR.reach(clubsOf(GUS.pools)), TR.reach(clubsOf(NATE.pools)), TR.reach(clubsOf(LEO.pools))];
  for (let s = 1; s <= 120; s++) {
    TR.BALLS.forEach((balls) => {
      const l = TR.calls(reaches, balls, rnd(s));
      games++;
      if (l.some((x, i) => x.length !== balls || x.some((t) => reaches[i].indexOf(t) < 0))) uneven++;
      l.forEach((x, i) => {
        same += x.filter((t, q) => q && t === x[q - 1]).length;
        const n = reaches[i].map((t) => x.filter((v) => v === t).length);
        if (Math.max(...n) - Math.min(...n) > 1) uneven++;
      });
      if (reaches.some((r, i) => r.indexOf(l[i][0]) > r.length / 2)) first++;
      for (let q = 0; q < balls; q++) { const up = l.map((x, i) => (reaches[i].indexOf(x[q]) + 0.5) / reaches[i].length); if (Math.max(...up) - Math.min(...up) > 0.24) apart++; }
    });
  }
  eq([uneven, first, apart], [0, 0, 0], `in ${games} games everybody gets each of his own about as often as the others, starts in the nearer half, and has as long a one for him as the rest have each time round`);
  eq(same, 0, 'and never the same one twice running');
  eq(TR.calls([[0]], 5, rnd(3)), [[0, 0, 0, 0, 0]], 'with only one in reach it’s always that');
}

section('the target game: turns, and taking one back');
const four = (over) => TR.newGame(Object.assign({ players: [{ id: 'u-gus', name: 'Gus', hand: 'R', clubs: clubsOf(GUS.pools) }, { id: 'u-nate', name: 'Nate', hand: 'L', clubs: clubsOf(NATE.pools) }, { id: 'u-leo', name: 'Leo', clubs: [] }], balls: 5, mode: 'live', easy: false, at: 1798000000000, rnd: rnd(7) }, over));
const hitAt = (g, i, long, right, more) => { const t = TR.call(g, i), q = spot(t, long, right); return TR.add(g, i, q.x, q.z, Object.assign({ club: '7i', carry: t.yds + long, side: right, kind: 'live', id: 'x' + TR.count(g) }, more)); };
{
  const g = four(), order = [];
  eq([g.players.map((p) => p.hand), g.players.map((p) => p.calls.length), TR.turn(g), g.over], [['R', 'L', 'R'], [5, 5, 5], 0, false], 'a game has who’s in it, in the order they were tapped, and the first of them starts');
  for (let k = 0; k < 7; k++) { const i = TR.turn(g); order.push(i); hitAt(g, i, 0, 0); }
  eq([order, TR.turn(g)], [[0, 1, 2, 0, 1, 2, 0], 1], 'a ball each, over and over');
  g.up = 2;
  eq(TR.turn(g), 2, 'somebody else can be told to go');
  hitAt(g, 2, -30, 0);
  eq([TR.turn(g), g.up], [1, null], 'and then it’s whoever’s hit the fewest');
  const was = JSON.stringify(g), t = TR.call(g, 1), b = hitAt(g, 1, 3.26, -12.04);
  eq([b.t, b.long, b.right, b.n, b.club, b.carry, b.side, b.kind, b.id], [t.i, 3.3, -12, 9, '7i', Math.round((t.yds + 3.26) * 10) / 10, -12, 'live', 'x8'], 'a ball’s kept with what it was at and where it came down');
  const l = TR.back(g);
  eq([l.i, l.ball.n, TR.turn(g), TR.call(g, 1).i, JSON.stringify(Object.assign({}, g, { up: null }))], [1, 9, 1, t.i, was], 'taken back, it’s his turn again at the same target, and nothing else has changed');
  while (TR.turn(g) >= 0) hitAt(g, TR.turn(g), 0, 1);
  eq([g.over, g.early, TR.count(g), g.players.map((p) => p.hit.length), TR.call(g, 0), TR.add(g, 0, 0, 0, {})], [true, undefined, 15, [5, 5, 5], null, null], 'it’s over when everybody’s hit his, and there’s nothing more to hit at');
  eq([TR.back(g).ball.n, g.over, TR.turn(g) >= 0], [15, false, true], 'the last one of all can be taken back too, and the game goes on');
  eq([TR.stop(g).early, g.over, TR.turn(g)], [true, true, -1], 'or stopped where it is');
  eq([TR.back(g).ball.n, g.early, g.over], [14, undefined, false], 'and gone on with');
  eq(TR.back(four()), null, 'with none hit there’s none to take back');
}
{
  const g = four(), again = (f) => { const c = JSON.parse(JSON.stringify(g)); f(c); return TR.readGame(c); };
  hitAt(g, 0, 2, 2); hitAt(g, 1, 40, 2);
  eq(JSON.stringify(TR.readGame(JSON.parse(JSON.stringify(g)))), JSON.stringify(g), 'a game comes back off the phone as it was');
  const bad = [(c) => { c.v = 2; }, (c) => { c.balls = 7; }, (c) => { c.mode = 'bowls'; }, (c) => { c.players = []; }, (c) => { c.players[0].calls[2] = 99; }, (c) => { c.players[0].calls.pop(); }, (c) => { c.players[0].hit[0].pts = 500; }, (c) => { c.players[0].hit[0].long = null; }, (c) => { c.players[0].hit[0].t = 8 - c.players[0].hit[0].t; }, (c) => { c.players[1].id = ''; }, (c) => { c.at = 'then'; }, (c) => { c.players = c.players.concat(c.players); }];
  eq([bad.map((f) => again(f)).filter(Boolean).length, TR.readGame(null), TR.readGame({})], [0, null, null], 'and anything that isn’t one is none, so the page starts again rather than falls over');
}

section('the target game: what it came to');
{
  const g = four();
  // Gus: 100, 50, 0 (short), 0 (right), 20; Nate: 100, 100, 0, 0, 0; Leo: nothing but misses
  const shots = [[[0, 0], [0, 0], [-40, 3]], [[0.4, 0], [1, 1], [-41, 3]], [[-35, 9], [60, 2], [50, 3]], [[4, 44], [5, -50], [-40, 2]], [[0.9, 0], [70, 0], [0, 51]]];
  shots.forEach((r) => r.forEach((q, i) => { const t = TR.call(g, i); hitAt(g, i, Math.abs(q[0]) < 1 && q[0] ? q[0] * t.out : q[0], q[1]); }));
  eq(TR.table(g).map((x) => [x.name, x.pts, x.on, x.mid, x.hit, x.place]), [['Nate', 200, 2, 2, 5, 1], ['Gus', 170, 3, 1, 5, 2], ['Leo', 0, 0, 0, 5, 3]], 'everybody’s points, best first');
  eq([TR.title(g), TR.speakOver(g)], ['Nate wins by 30', 'That’s the game. Nate wins by 30. Nate 200, Gus 170, Leo 0.'], 'who won, and by how much');
  eq(g.players.map(TR.sum), ['3 of 5 on the target, 1 in the middle. Misses: 1 short, 1 right.', '2 of 5 on the target, 2 in the middle. Misses: 2 long, 1 left.', 'None on the target. Misses: 3 short, 1 long, 1 right.'], 'how each of them hit them, and which way his misses went');
  eq(TR.misses(g.players[2].hit), [['short', 3], ['long', 1], ['right', 1]], 'the usual miss first');
  eq(TR.small(g), { at: 1798000000000, balls: 5, real: true, early: false, players: [{ id: 'u-nate', name: 'Nate', pts: 200, on: 2, hit: 5 }, { id: 'u-gus', name: 'Gus', pts: 170, on: 3, hit: 5 }, { id: 'u-leo', name: 'Leo', pts: 0, on: 0, hit: 5 }] }, 'it’s kept in the list in a few words');
  const best = {};
  eq([TR.newBest(best, g, 'u-gus'), best], ['first', { 'real-5': { pts: 170, at: 1798000000000 } }], 'somebody’s first is his best so far');
  eq([TR.newBest(best, g, 'u-gus'), TR.newBest(best, g, 'u-leo'), TR.newBest(best, g, 'u-zoe'), best['real-5'].pts], [null, null, null, 170], 'the same again isn’t, or less, or somebody who wasn’t there');
  best['real-5'].pts = 120;
  eq([TR.newBest(best, g, 'u-gus'), best['real-5'].pts], [{ pts: 120, at: 1798000000000 }, 170], 'more is, and says what it beat');
  g.players[0].hit[4].kind = 'motion';
  eq([TR.newBest(best, g, 'u-gus'), Object.keys(best), TR.small(g).real], ['first', ['real-5', 'phone-5'], false], 'swings on the phone have a best of their own, and one of them among real balls makes it theirs');
  const h = four({ players: [{ id: 'u-gus', name: 'Gus', clubs: [] }, { id: 'u-leo', name: 'Leo', clubs: [] }] });
  hitAt(h, 0, 0, 0); hitAt(h, 1, 0, 0); hitAt(h, 0, 0, 0);
  TR.stop(h);
  const nil = TR.newGame({ players: [{ id: 'u-gus', name: 'Gus', clubs: [] }], balls: 5, mode: 'live', at: 1, rnd: rnd(3) }), none = {};
  while (TR.turn(nil) >= 0) { const at = spot(TR.call(nil, 0), 40, 0); TR.add(nil, 0, at.x, at.z, { club: '9i', kind: 'live' }); }
  eq([nil.over, TR.newBest(none, nil, 'u-gus'), none], [true, null, {}], 'a game with no points in it is nobody’s best');
  eq([TR.title(h), TR.newBest({}, h, 'u-gus'), TR.speakOver(h)], ['Stopped early: Gus was ahead', null, 'That’s the game. Gus was ahead. Gus 200, Leo 100.'], 'one that’s stopped early has nobody winning it, and isn’t anybody’s best');
  TR.back(h); TR.stop(h);
  eq(TR.title(h), 'Stopped early: Gus and Leo were level', 'or level');
  const k = four(); while (TR.turn(k) >= 0) hitAt(k, TR.turn(k), 0, 0);
  eq([TR.title(k), TR.sum(k.players[0]), TR.table(k).map((x) => x.place)], ['Gus, Nate and Leo tie on 500', 'All 5 on the target, 5 in the middle.', [1, 1, 1]], 'a tie’s a tie');
  const one = four({ players: [{ id: 'u-gus', name: 'Gus', clubs: [] }], balls: 10 });
  eq(TR.sum(one.players[0]), 'No balls hit.', 'nothing yet');
  hitAt(one, 0, 0, 0);
  eq([TR.title(TR.stop(JSON.parse(JSON.stringify(one)))), TR.sum(one.players[0])], ['100 points from 1 ball', '1 of 1 on the target, 1 in the middle.'], 'one ball');
  while (TR.turn(one) >= 0) hitAt(one, 0, one.players[0].hit.length === 4 ? -80 : 0, 0);
  eq([TR.title(one), TR.speakOver(one), TR.sum(one.players[0])], ['900 points', 'That’s all of them. 900 points, 9 of 10 on the target.', '9 of 10 on the target, 9 in the middle. The miss was short.'], 'by himself it’s his points');
}

section('the target game: every word it says');
{
  const ball = (long, right, t) => { const a = TR.TARGETS[t == null ? 2 : t], q = spot(a, long, right); return Object.assign({ t: a.i }, TR.score(a, q.x, q.z)); };
  eq([[0, 0], [0.3, -0.4], [-3, 0], [1, 0], [0, 1.2], [-6, 4], [9.6, -7.5], [40, 1], [-22, -10]].map(([l, r]) => TR.where(ball(l, r))),
    ['on the flag', 'on the flag', '3 yds short', '1 yd long', '1 yd right', '6 yds short and 4 right', '10 yds long and 8 left', '40 yds long and 1 right', '22 yds short and 10 left'], 'where a ball came down, from the middle');
  eq([ball(0, 0), ball(2, 1), ball(-6, 4), ball(0, -13), ball(-22, -10)].map((b) => TR.ballSay(b)), [
    ['100 points: in the middle', 'It landed right on the flag.'], ['100 points: in the middle', 'It landed 2 yds long and 1 right of the middle.'], ['50 points', 'It landed 6 yds short and 4 right of the middle.'],
    ['20 points', 'It landed 13 yds left of the middle.'], ['Off the target', 'It landed 22 yds short and 10 left.']], 'on the page');
  eq([ball(0, 0), ball(-6, 4), ball(1, 13), ball(-22, 0)].map((b) => TR.speakBall(b)), ['100 points, in the middle.', '50 points, 6 yards short and 4 right.', '20 points, 1 yard long and 13 right.', 'No points, 22 yards short.'], 'out loud, in whole words');
  eq([ball(0, 0), ball(-6, 4), ball(1, 13), ball(-22, 10), ball(16, -16.4), ball(2, 31), ball(40, 3)].map((b) => TR.pop(b)), ['+100', '+50', '+20', '22 short', '16 left', '31 right', '40 long'], 'over the spot it came down on, its points, or which way it missed the most');
  const g = four(), y = (i) => TR.call(g, i).yds, solo = four({ players: [{ id: 'u-gus', name: 'Gus', clubs: [] }] });
  eq([TR.speakCall(g, 0, '9 iron', true), TR.speakCall(g, 1, 'pitching wedge'), TR.speakCall(g, 2, '')], [`Gus first, ${y(0)} yards, 9 iron.`, `Nate, ${y(1)} yards, pitching wedge.`, `Leo, ${y(2)} yards.`], 'who’s next, what at and what with');
  eq([TR.speakCall(solo, 0, '9 iron', true), TR.speakCall(solo, 0, '9 iron')], [`First, ${TR.call(solo, 0).yds} yards, 9 iron.`, `Next, ${TR.call(solo, 0).yds} yards, 9 iron.`], 'and by himself');
  let odd = '';
  TR.TARGETS.forEach((t) => { for (let l = -60; l <= 60; l += 1.7) for (let r = -40; r <= 40; r += 2.3) { const b = ball(l, r, t.i), s = [].concat(TR.ballSay(b), TR.speakBall(b), TR.where(b)).join(' | '); if (/undefined|NaN|null|\b1 (yds|yards|points)\b|(^|[^0-9])0 (yd|yard|left|right)| {2}/.test(s)) odd = s; } });
  eq(odd, '', 'wherever it lands, the words make sense');
}

section('the target game: part swings');
{
  eq([[50, 49, 64], [50, 57, 64], [50, 63, 64], [50, 71, 64], [75, 74, 84], [100, 84, 102], [50, 20, 84], [50, 49, 0]].map(([yds, carry, usual]) => GM.partSwing(yds, carry, usual)), [true, true, false, false, false, false, true, false],
    'a ball’s a part swing when its target’s well short of what the club usually carries and so is the ball; a full one over the top isn’t, or one that’s only come up short of its own target');
}

section('the target game: the range, played on with real shots');
{
  const R = TR.course(), G = GM.groundOf(R);
  ok(R.made && TR.course() === R, 'it’s a made-up place, made once');
  eq([G.obStakes.length, G.lakeStakes.length, G.trees.length, G.greens.length, G.bunkers.length, G.ponds.length], [0, 0, 0, 9, 0, 0], 'nine targets on open grass: no stakes, trees, sand or water');
  const H = TR.TARGETS.map((t) => GM.buildHole(R, t.i + 1, 'mat'));
  ok(H.every((h, i) => h && near(h.green.x, TR.TARGETS[i].x, 0.01) && near(h.green.z, TR.TARGETS[i].z, 0.01) && h.start.x === 0 && h.start.z === 0 && h.yds === TR.TARGETS[i].yds && near(h.L, h.yds, 1e-6) && !h.markers.length), 'each target’s a hole from the same tee, with its flag in the middle of its rings');
  ok(H.every((h, i) => near(h.green.rx, TR.TARGETS[i].out, 0.1) && near(h.green.rz, TR.TARGETS[i].out, 0.1)), 'and its outer ring for a green');
  eq([[0, 0], [0, 30], [-22, 97.5], [100, 200], [-113, 200], [0, 340]].map(([x, z]) => GM.lieAt(H[2], x, z)), ['fairway', 'fairway', 'green', 'fairway', 'rough', 'ob'], 'mown from end to end, with rough down the sides');
  ok([[0, 0], [40, 120], [-100, 300]].every(([x, z]) => GM.heightAt(G, x, z) === 0), 'and flat, as a launch monitor’s numbers take it to be');
  // every real shot there is, at each target: it comes down at its own carry and its own way off the line
  let n = 0, off = 0, wild = 0;
  [GUS, NATE, LEO].forEach((who) => Object.keys(who.pools).forEach((c) => who.pools[c].ranked.concat(who.pools[c].mis).forEach((s, k) => {
    const h = H[k % 9], t = TR.TARGETS[k % 9], res = GM.playShot(h, { x: 0, z: 0, lie: 'tee' }, { x: t.x, z: t.z }, s, { equip: who.equip, rnd: () => 0.5 }), tr = FL.trajectory(s, { kind: C.clubKind(c), club: c });
    if (!res || !tr) return;
    n++;
    const b = TR.score(t, res.land.x, res.land.z);
    if (!near(b.long, tr.carry - t.yds, 0.11) || !near(b.right, tr.lateral(tr.carry), 0.11) || res.result === 'tree') off++;
    if (res.result === 'ob') wild++;
  })));
  ok(n > 300 && off === 0, `${n} real shots come down where the launch monitor says they did (${off} didn’t)`);
  ok(wild / n < 0.01, `and hardly any leave the range (${wild})`);
  // a ball read off a launch monitor that says where it landed as well as where it finished: it's scored where it landed
  const wrong = [];
  [['SW', 62, 66, 65, 30], ['9i', 97, 103, 82, 24], ['7i', 118, 128, 92, 19], ['5w', 150, 168, 118, 14]].forEach(([club, carry, total, speed, launch]) => [-33, -6, 0, 12, 48].forEach((sidecarry) => [null, -3, 0, 2].forEach((start) => {
    const s = LIVE.toShot({ carry, total, speed, launch, start, sidecarry, side: null }, club), t = TR.TARGETS[3], res = GM.playShot(H[3], { x: 0, z: 0, lie: 'tee' }, { x: t.x, z: t.z }, s, { rnd: () => 0.5 }), b = TR.score(t, res.land.x, res.land.z);
    if (!near(b.right, sidecarry / 3, 0.06) || !near(b.long, carry - 125, 0.06)) wrong.push([club, sidecarry, start, b.long, b.right]);
  })));
  eq(wrong, [], 'a side carry read off the screen is exactly where it comes down, whichever way it started');
  // a few hundred games with those shots, each hit as hard as his target needs: what there is to win
  const per = (who) => {
    const clubs = clubsOf(who.pools), r = rnd(11), out = [];
    for (let k = 0; k < 150; k++) {
      const g = TR.newGame({ players: [{ id: 'u-x', name: 'X', clubs }], balls: 10, mode: 'live', at: 1, rnd: r });
      while (TR.turn(g) >= 0) {
        const t = TR.call(g, 0), p = who.pools[TR.clubFor(clubs, t.yds, true)], l = p.ranked.concat(p.mis), s = GM.adjustShot(l[Math.floor(r() * l.length)], Math.min(1, t.yds / GM.planCarry(p)), 'tee');
        const res = GM.playShot(H[t.i], { x: 0, z: 0, lie: 'tee' }, { x: t.x, z: t.z }, s, { equip: who.equip, rnd: r });
        TR.add(g, 0, res.land.x, res.land.z, { club: p.club, kind: 'live' });
      }
      out.push(TR.table(g)[0].pts);
    }
    out.sort((a, b) => a - b);
    return [out[15], out[75], out[135]];
  };
  const a = per(GUS), b = per(LEO);
  ok([a, b].every((x) => x[1] >= 200 && x[1] <= 420 && x[0] >= 80 && x[2] <= 620), `ten real balls are usually worth 200 to 400, and a good day a lot more than a bad one (${a.join(', ')}; ${b.join(', ')})`);
  ok(Math.abs(a[1] - b[1]) <= 90, 'and a short hitter’s as likely to win as a long one, because each has his own targets');
}

section('the target game: its cameras, and the rings in the picture');
{
  const SC = require('../js/scene.js');
  const R = TR.course(), G = GM.groundOf(R), W = SC.worldOf(R, G), yAt = W.maps.yAt, sun = SC.holeOf(GM.buildHole(R, 1, 'mat'), R, W.maps).sun;
  const ringOf = (t) => Array.from({ length: 48 }, (q, k) => { const a = Math.PI * k / 24, x = t.x + t.out * Math.cos(a), z = t.z + t.out * Math.sin(a); return { x, y: yAt(x, z), z }; });
  // a computer, a television, an iPad standing up, a phone on its side, phones with the swing pad over the picture and with the meter under it
  const SIZES = [[1280, 720, 0.45], [1920, 1080, 0.62], [1024, 1366, 0.72], [844, 390, null], [390, 585, 0.45], [320, 480, 0.33], [390, 409, null]], bad = [], wide = [];
  ok(W.more.length > 500 && W.more.every((t) => t.z > 0) && !W.trees.length, `there are trees beyond it (${W.more.length}), none on it, and none behind the bay, where the camera stands`);
  ok(new Set(TR.TARGETS.map((t) => { const v = SC.holeOf(GM.buildHole(R, t.i + 1, 'mat'), R, W.maps); return JSON.stringify([v.sun, v.tees]); })).size === 1, 'the sun and the mat stay where they are from one target to the next');
  SIZES.forEach(([w, h, low]) => {
    const across = [];
    TR.TARGETS.forEach((t) => {
      const c = SC.bayCam(yAt, { x: 0, z: 0 }, t, w, h, low), b = FL.project(c, 0, yAt(0, 0), 0), q = ringOf(t).map((p) => FL.project(c, p.x, p.y, p.z)), id = `${w}x${h} at ${t.yds}`;
      if (!b || !near(b.x, w / 2, 1) || !near(b.y, h / 2 * (1 + (low == null ? 0.62 : low)), 0.02 * h)) bad.push(`${id}: the ball’s at ${b && [Math.round(b.x), Math.round(b.y)]}`);
      if (!ringOf(t).every((p) => FL.inside(c, p, 0.08))) bad.push(`${id}: some of its ring is out of the picture`);
      if (c.y < yAt(c.x, c.z) + 2.9 || !SC.sees(c, yAt, t.x, t.z) || W.more.some(SC.inTheWay(c, { x: 0, z: 0 }, 3)) || W.more.some(SC.inTheWay(c, t, 3))) bad.push(`${id}: something’s in the way`);
      across.push((Math.max(...q.map((p) => p.x)) - Math.min(...q.map((p) => p.x))) / Math.min(w, h * 1.4));
    });
    wide.push(Math.min(...across));
    if (Math.max(...across) / Math.min(...across) > 1.75) bad.push(`${w}x${h}: one’s a lot bigger than another`);
  });
  eq(bad, [], 'from over the bay, the ball’s just clear of what’s under the picture, every target’s whole ring is in it, and they’re all about the same size, near or far');
  ok(Math.min(...wide) > 0.16, `and big enough to aim at (${Math.round(100 * Math.min(...wide))}% of the way across at the least)`);

  // every real shot there is, at the target its club would be for
  const lost = [], cuts = [], off = [];
  let n = 0, quick = 0;
  [GUS, NATE, LEO].forEach((who) => Object.keys(who.pools).forEach((club) => who.pools[club].ranked.concat(who.pools[club].mis).forEach((s, k) => {
    const yds = GM.planCarry(who.pools[club]), t = TR.TARGETS.slice().sort((a, b) => Math.abs(a.yds - yds) - Math.abs(b.yds - yds))[k % 2], h = GM.buildHole(R, t.i + 1, 'mat'), pin = { x: t.x, z: t.z };
    const res = GM.playShot(h, { x: 0, z: 0, lie: 'tee' }, pin, s, { equip: who.equip, rnd: () => 0.5 }), tr = res && SC.onGround(res.traj, yAt, sun);
    if (!tr) return;
    n++;
    SIZES.forEach(([w, hh, low], j) => {
      if ((n + j) % 3) return;   // (each at two or three of the sizes)
      const c = SC.targetCams(tr, w, hh, { pin, r: t.out, aim: pin, low }), id = `${club} ${s.carry_yds} at ${t.yds}, ${w}x${hh}`, c0 = c.at(0), b0 = SC.bayCam(yAt, tr.origin, pin, w, hh, low);
      if (!near(c0.x, b0.x, 1e-6) || !near(c0.y, b0.y, 1e-6) || !near(c0.pitch, b0.pitch, 1e-6)) lost.push(id + ' doesn’t start from the bay');
      let was = null;
      for (let u = 0; u <= tr.duration + 0.3; u += 0.1) {
        const cam = c.at(u), p = tr.at(Math.min(u, tr.duration)), q = FL.project(cam, p.x, p.y, p.z);
        if (was && !(u >= c.cut && u - 0.1 < c.cut)) quick = Math.max(quick, Math.hypot(Math.atan2(Math.sin(cam.yaw - was.yaw), Math.cos(cam.yaw - was.yaw)), cam.pitch - was.pitch) * 10 * 180 / Math.PI);
        was = cam;
        if (!q || q.x < 0 || q.x > w || q.y < 0 || q.y > hh) { lost.push(`${id}: loses the ball at ${u.toFixed(1)} s`); break; }
        if (cam.y < yAt(cam.x, cam.z) + 2) { lost.push(`${id}: in the ground`); break; }
      }
      if (c.cut === Infinity) { if (tr.land.z > 0.5 * t.yds && tr.hang > 2) cuts.push(id + ' never goes to the target'); return; }
      off.push(tr.hang - c.cut);
      const end = c.at(tr.hang);
      if (!ringOf(t).concat([{ x: tr.land.x, y: tr.land.y, z: tr.land.z }]).every((p) => FL.inside(end, p, 0.02))) lost.push(id + ': the rings and where it landed aren’t both in the picture');
    });
  })));
  ok(n > 300 && !lost.length, `${n} real shots: the camera never loses one, and has the whole target and where the ball came down in the picture as it lands${lost.length ? ` (${lost.length} not: ${lost.slice(0, 5).join('; ')})` : ''}`);
  off.sort((a, b) => a - b);
  ok(!cuts.length && off[0] > 0.15 && off[Math.floor(off.length / 20)] > 0.45, `it’s over the target in time to see the ball come down (${off[0].toFixed(2)} s at least, and ${off[Math.floor(off.length / 20)].toFixed(2)} for all but the lowest)${cuts.length ? ` (not ${cuts.slice(0, 4).join('; ')})` : ''}`);
  ok(quick < 95, `and never whips round (${Math.round(quick)}° a second at most)`);

  // what's drawn on the ground, and over it
  const paper = () => { const c = { fills: [], lines: 0, words: [], at: [0, 0], k: 1, far: 0 }; const p = { fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', measureText: (t) => ({ width: t.length * 0.62 * +/(\d+)px/.exec(p.font)[1] }), fill: () => c.fills.push(p.fillStyle), stroke: () => { c.lines++; }, translate: (x, y) => { c.at = [x, y]; }, scale: (k) => { c.k = k; }, fillText: (t) => c.words.push([t, p.fillStyle, p.font]), lineTo: (x, y) => { c.far = Math.max(c.far, Math.abs(x), Math.abs(y)); } }; ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'arcTo', 'arc', 'quadraticCurveTo', 'rect', 'roundRect'].forEach((f) => { p[f] = () => {}; }); return [p, c]; };
  const t = TR.TARGETS[3], cam = SC.bayCam(yAt, { x: 0, z: 0 }, t, 1280, 720, 0.5), at = { x: t.x, z: t.z, y: yAt(t.x, t.z), r: [t.out, t.out * 0.6, t.out * 0.3] };
  let [p, c] = paper();
  FL.drawTarget(p, cam, at, true);
  eq([c.fills.length, new Set(c.fills).size, c.lines, c.far < 1280], [3, 3, 3, true], 'the one he’s hitting at is painted in three colours, with a line round each');
  [p, c] = paper();
  FL.drawTarget(p, cam, at, false);
  eq([c.fills.length, c.lines], [0, 1], 'any other is just its edge');
  [p, c] = paper();
  FL.drawPop(p, cam, at, '+50', '#1e5cc4', '#fff', 0);
  eq(c.words, [], 'nothing pops up before the ball’s down');
  const pops = [[0.1], [0.2], [FL.POP], [3]].map(([u]) => { const [q, d] = paper(); FL.drawPop(q, cam, at, '+50', '#1e5cc4', '#fff', u); return d; });
  eq([pops[3].words[0].slice(0, 2), pops[3].k, pops[2].k, pops[0].k < 1, pops[1].k > 1], [['+50', '#fff'], 1, 1, true, true], 'then what it’s worth does, a touch past its size and back');
  ok(+/(\d+)px/.exec(pops[3].words[0][2])[1] >= 70, `big enough to read from the mat (${pops[3].words[0][2].split(' ')[1]} on a computer’s screen)`);
  const edge = [[320, 480], [1280, 720]].flatMap(([w, h]) => TR.TARGETS.flatMap((o) => [[-60, 0], [60, 0], [0, 40]].map(([x, z]) => { const k = SC.bayCam(yAt, { x: 0, z: 0 }, o, w, h, 0.45), [q, d] = paper(); FL.drawPop(q, k, { x: o.x + x, y: 0, z: o.z + z }, '14 short', '#16271e', '#fff', 1); const half = (8 * 0.62 + 0.8) * +/(\d+)px/.exec(d.words[0] ? d.words[0][2] : '0px')[1] / 2; return !d.words.length || (d.at[0] - half >= 0 && d.at[0] + half <= w && d.at[1] > 0 && d.at[1] < h); })));
  ok(edge.every(Boolean), 'and it stays in the picture wherever the ball came down');
}
