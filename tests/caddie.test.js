// Tests for the game plan (js/caddie.js): its quick way of playing a shot against the game's own, his clubs, a hole worked
// out, whether the club it picks really scores better when the game's engine plays the hole out, how little hangs on
// what's assumed, and everything it says.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const PEOPLE = require('./people.js');
const fs = require('fs');
const path = require('path');
const { eq, ok, section } = global.T;
const C = require('../js/core.js');
const FL = require('../js/flight.js');
const GM = require('../js/game.js');
const COURSES = require('../js/courses.js');
const CD = require('../js/caddie.js');

const num = (v) => typeof v === 'number' && isFinite(v), sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
const name = (c) => { const n = C.clubName(c); return n.charAt(0).toLowerCase() + n.slice(1); };
function golfer(sessions, equip, chart) {
  const pools = GM.playPools(sessions, equip, chart && C.yardageChart(chart), (l) => C.recentSessions(l)), all = GM.clubPools(sessions, equip), clubs = CD.bag(pools, all, equip);
  return { pools, all, equip, clubs, flat: clubs.length ? CD.plain(clubs) : null };
}
// The three golfers as they were on Dec 6, 2026, so that new sessions and new clubs don't change what's checked here. Nate plays his
// yardage chart.
const FILE = (id) => PEOPLE.file(id), then = (id) => FILE(id).sessions.filter((s) => s.date <= '2026-12-06');
const CHART = { date: '2026-11-25', source: 'your clubs', clubs: { Driver: [250, 268], '3w': [235, 248], '5w': [220, 231], '5hy': [205, 213], '4i': [190, 197], '5i': [180, 186], '6i': [168, 173], '7i': [153, 160], '8i': [140, 144], '9i': [127, 130], PW: [113, 115], GW: [98, 99], SW: [84, 85] } };
Object.keys(CHART.clubs).forEach((c) => { const [carry_yds, total_yds] = CHART.clubs[c]; CHART.clubs[c] = { carry_yds, total_yds }; });
const WHO = { gus: golfer(then('gus'), {}), nate: golfer(then('nate').filter((s) => s.date < CHART.date), {}, CHART), leo: golfer(then('leo'), {}) };
const tees = (course) => (course.tees.find((t) => t.id === 'white') || course.tees[1]).id;
const built = {}, holeOf = (id, n) => { const k = id + n, course = COURSES.get(id); return built[k] || (built[k] = GM.buildHole(course, n, tees(course))); };
const plan = (g, id, n) => CD.hole(holeOf(id, n), g.clubs, g.flat);

section('game plan: a shot played the quick way');
{
  // his real shots off a dozen tees, played by the game's engine and by the plan's
  const LIE = { tee: 0, fairway: 0, fringe: 0, rough: 1, bunker: 2, trees: 3, green: 4, water: 5, penalty: 5, ob: 6 }, shots = [];
  Object.values(WHO).forEach((g) => Object.values(g.all).forEach((p) => p.ranked.concat(p.mis).filter((s) => num(s.offline_ft)).forEach((s, i) => { if (i % 9 === 0) shots.push([s, g.equip]); })));
  let n = 0, same = 0; const gaps = [], trees = [0, 0];
  COURSES.list.forEach((course) => [2, 11].forEach((k) => {
    const H = holeOf(course.id, k), M = CD.groundOf(H), st = { x: H.start.x, z: H.start.z, lie: 'tee' }, h0 = M.height(st.x, st.z);
    shots.forEach(([s, eq2]) => {
      const aim = GM.planAim(H, GM.totalOf(s), 0), r = GM.playShot(H, st, aim, s, { equip: eq2, rnd: () => 0.5 }), f = CD.flightOf(s, eq2, 0), hd = GM.headingTo(st, aim);
      CD.hit(M, f, st.x, st.z, h0, Math.sin(hd), Math.cos(hd), 1, 1, 1, H.air || 1, 5);
      const a = CD.end.pen && CD.end.lie !== CD.OB ? CD.WATER : CD.end.lie, b = r.result === 'tree' && !r.penalty ? CD.TREES : LIE[r.lie];
      n++; same += a === b; trees[0] += r.result === 'tree'; trees[1] += CD.end.tree;
      if (a < 5 && b < 5) gaps.push(Math.hypot(CD.end.x - r.rest.x, CD.end.z - r.rest.z));
    });
  }));
  gaps.sort((a, b) => a - b);
  const at = (p) => gaps[Math.floor(p * gaps.length)];
  ok(n > 500 && same > 0.9 * n, `${n} real shots off twelve tees: the same lie as the game’s ${same} times`);
  ok(at(0.5) < 1.2 && at(0.8) < 4, `half of them finish within ${at(0.5).toFixed(1)} yds of where the game has them, and 4 in 5 within ${at(0.8).toFixed(1)}`);
  ok(Math.abs(trees[1] - trees[0]) < 0.12 * trees[0] + 5, 'and trees stop about as many', trees);
}

section('game plan: his clubs');
{
  Object.entries(WHO).forEach(([id, g]) => {
    const T = g.clubs.map((b) => b.T), sets = g.clubs.flatMap((b) => [b.few, b.some, b.many]);
    ok(g.clubs.length > 6 && T.every((t, i) => !i || t >= T[i - 1]), `${id}: his clubs, shortest first`);
    ok(sets.every((l) => Math.abs(sum(l, (f) => f.w) - 1) < 1e-6 && l.every((f) => f.w > 0)), `${id}: a club’s shots share out the whole of it`);
    const off = g.clubs.map((b) => { const l = b.many.filter((f) => !f.mis), w = sum(l, (f) => f.w), mean = (v) => sum(l, (f) => f.w * v(f)) / w; return [b.club, mean((f) => (f.C + f.R) * f.len) / b.T - 1, mean((f) => (f.lr + (f.C + f.R) * f.turn) / b.T), Math.abs(sum(b.many.filter((f) => f.mis), (f) => f.w) - b.mis)]; });
    ok(off.every(([, len, side, mis]) => Math.abs(len) < 0.05 && Math.abs(side) < 0.035 && mis < 1e-6), `${id}: solid ones go as far as the club does on average, round where he aims, with its share of mis-hits`, off);
  });
  const d = WHO.gus.clubs.find((b) => b.club === '7i'), own = WHO.gus.pools['7i'];
  eq([d.n, d.bad, d.chart], [own.ranked.length + own.mis.length, own.mis.length, false], 'a club knows how many shots it goes by');
  const m = WHO.nate.clubs.find((b) => b.club === 'Driver');
  ok(m.T === 268 && m.chart && m.n > 0, 'one from a chart goes the chart’s distance, with his own shots’ spread');
  // mis-hits: a club's own share, leaning on his usual one while it has few shots
  const few = golfer(then('gus'), {}).clubs.find((b) => b.club === '5w');
  ok(few.n < CD.ENOUGH && few.mis > 0.1 && few.mis < few.bad / few.n, 'a club with few shots isn’t as wild as those few', [few.mis, few.bad, few.n]);
  // somebody with nothing hit yet, who's said how far his clubs go
  const said = (clubs) => golfer([], {}, { date: '2026-12-01', typed: true, source: 'you', clubs }), one = said({ Driver: { carry_yds: 230, total_yds: 250 } });
  eq([golfer([], {}).clubs, said({}).clubs], [[], []], 'no clubs, no plan');
  const l = one.clubs[0].many, near = (yds) => sum(l.filter((f) => Math.abs(f.lr + (f.C + f.R) * f.turn) <= yds), (f) => f.w);
  ok(near(20) > 0.42 && near(20) < 0.62 && near(40) > 0.8, 'an ordinary golfer’s drives: about half within 20 yds of the middle, and nearly all within 40', [near(20), near(40)]);
}

section('game plan: the strokes left');
{
  const p = [0, 2, 4.5, 8, 15, 30, 50].map(CD.putts);
  ok(p[0] === 1 && p.every((v, i) => !i || v > p[i - 1]) && Math.abs(p[2] - 1.5) < 0.05 && Math.abs(p[3] - 1.73) < 0.06 && p[5] > 2 && p[6] < 2.4, 'putts: half go in from 4 or 5 ft, about a third from 8, and two or a few more from far off', p);
  Object.entries(WHO).forEach(([id, g]) => {
    const far = [100, 150, 200, 300, 450], v = [0, 1, 2, 3].map((lie) => far.map((d) => g.flat(d, lie)));
    ok(v.every((l) => l.every((x, i) => !i || x > l[i - 1])) && far.every((_, i) => v[1][i] > v[0][i] && v[2][i] > v[1][i] && v[3][i] > v[0][i]), `${id}: more strokes from farther out, and from a worse lie`, v);
    ok(v[0][0] > 2.8 && v[0][0] < 3.8 && v[0][4] > v[0][1] + 1 && v[0][4] < 7, `${id}: about ${v[0][0].toFixed(1)} from 100 yds, and ${v[0][4].toFixed(1)} from 450`);
  });
  // what a worse lie costs on the whole, which the plan's toll is set for (CD.ASSUME.toll)
  const from = Array.from({ length: 40 }, (_, i) => 60 + 10 * i), costs = [1, 2, 3].map((lie) => sum(Object.values(WHO), (g) => sum(from, (d) => g.flat(d, lie) - g.flat(d, 0))) / from.length / 3);
  ok(Math.abs(costs[0] - 0.1) < 0.05 && costs.slice(1).every((c) => Math.abs(c - 0.5) < 0.08), `off the fairway costs what club golfers’ rounds show: ${costs[0].toFixed(2)} of a stroke in the rough, ${costs[1].toFixed(2)} in sand, ${costs[2].toFixed(2)} under trees`, costs);
}

const PLANS = [];
section('game plan: a hole');
{
  Object.entries(WHO).forEach(([id, g]) => COURSES.list.forEach((course, i) => [3, 5 + 2 * i, 13].forEach((n) => {
    if (id !== 'nate' && n !== 5 + 2 * i) return;
    const H = holeOf(course.id, n), p = plan(g, course.id, n), a = p.list[0], at = `${id}, ${course.id} ${n}`;
    PLANS.push({ p, H, at });
    const rest = p.list.slice(1), good = p.list.every((x) => Math.abs(sum(x.what.w, (v) => v) - 1) < 1e-6 && num(x.e) && x.e <= x.mid + 1e-9 && x.what.leave >= 0 && !!x.at && (x.down === null) === (x.off === 0) && x.y > 0 && x.p > 0 && x.p <= 1);
    ok(p.n === n && p.par === course.holes[n - 1].par && p.list.length >= 1 && good, `${at}: every club’s worked out`, p.list.map((x) => [x.club, x.e, x.off, x.at]));
    ok(rest.every((x, j) => !j || x.e >= rest[j - 1].e) && p.least === Math.min(...p.list.map((x) => x.e)) && a.e - p.least < CD.EVEN, `${at}: the one to hit is among the best, and the rest are best first`);
    const same = CD.level(p).filter((x) => x.b.chart || x.b.n >= CD.ENOUGH), calm = Math.min(...CD.level(p).map((x) => x.what.bad));
    if (p.par > 3) ok(!same.some((x) => x.b.T > a.b.T && x.what.bad - calm < 0.2), `${at}: and the longest of those that’s as safe`, [a.club, same.map((x) => [x.club, x.what.bad])]);
    ok(p.least > p.par - 0.6 && p.least < p.par + 3.2, `${at}: a score a golfer like him might have there, ${p.least.toFixed(1)} on a par ${p.par}`);
    const dots = CD.dots(H, a), bad = sum(dots.filter((d) => d.lie === CD.SAND || d.lie === CD.TREES || d.lie >= CD.WATER), (d) => d.w);
    ok(dots.length <= 60 && Math.abs(bad - a.what.bad) < 0.17, `${at}: the picture’s shots find trouble about as often as it says`, [bad, a.what.bad]);
  })));
  // shots that stop at the same spot are drawn beside each other
  const pile = Array.from({ length: 24 }, (_, i) => ({ x: i < 20 ? 5 : 5 + 30 * (i - 19), z: 9, lie: CD.TREES, w: 1 / 24, i })), put = CD.apart(pile, 3), gap = Math.min(...put.flatMap((a, i) => put.slice(0, i).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
  ok(gap >= 3 && put.every((d, i) => d.i === i && d.lie === CD.TREES && Math.hypot(d.x - pile[i].x, d.z - pile[i].z) < 12) && put.slice(20).every((d, i) => d.x === pile[20 + i].x) && pile[3].x === 5, 'twenty at one spot: none on top of another, all of them close by, and the ones elsewhere where they were', [gap, put.slice(0, 5)]);
  // a slice at a time comes to exactly the same, and gets there on any phone: with its time always up (-1), each still finishes a spot
  const line = (p) => p && JSON.stringify([p.least, p.list.map((x) => [x.club, x.e, x.off, x.what])]);
  [['nate', 'poplar-creek', 13], ['gus', 'sharp-park', 5]].forEach(([id, c, n]) => [2, -1].forEach((ms) => {
    const g = WHO[id], j = CD.job(holeOf(c, n), g.clubs, g.flat); let k = 0;
    while (!j.step(ms) && k < 20000) k++;
    ok(k > 5 && line(j.plan) === line(plan(g, c, n)), `${id}, ${c} ${n}: done ${ms > 0 ? 'in' : 'on the slowest phone, in'} ${k} slices, it’s the same plan`);
  }));
  // off the tee of a par 3 he can't reach, and with one club for every hole
  const only = (carry_yds) => golfer([], {}, { date: '2026-12-01', typed: true, source: 'you', clubs: { '7i': { carry_yds } } }), irons = only(120), one = [['sharp-park', 5], ['sharp-park', 8], ['poplar-creek', 15]].map(([c, n]) => plan(irons, c, n));
  eq(one.map((p) => p.list.map((x) => x.club)), [['7i'], ['7i'], ['7i']], 'one club: that’s the one to hit');
  ok(one[1].list[0].p < 1 && one[1].plays < 120 && /green/.test(one[1].list[0].at), 'with an easier swing on a hole that’s too short for it', [one[1].list[0].p, one[1].plays, one[1].list[0].at]);
  const short = plan(only(90), 'crystal-springs', 11);
  ok(CD.falls(short) && /^It’s out of reach for now: the 7 iron leaves about \d+ yds\.$/.test(CD.why(short, name)[0]), 'a par 3 he can’t reach says so', CD.why(short, name));
}

section('game plan: is it right? Holes played out by the game’s own engine');
{
  // his shots drawn at random and played shot by shot: the exact flight, the exact ground, and the game's own choice of club
  // and aim after the tee shot
  const g = WHO.nate, ok1 = (s) => num(s.offline_ft), rows = (p) => { const K = GM.planCarry(p), T = GM.planYds(p), ang = (s) => Math.atan2(s.offline_ft / 3, GM.totalOf(s)), l = p.ranked.filter(ok1), m = l.length ? sum(l, ang) / l.length : 0, row = (s) => { const t = GM.totalOf(s); return { c: s.carry_yds / K, t: t / T, a: ang(s) - m, b: (FL.curveOf(s, t - s.carry_yds) || 0) / 3 / t }; }; return { solid: l.map(row), mis: p.mis.filter(ok1).map(row) }; };
  const R = {}, every = { solid: [], mis: [] };
  Object.keys(g.all).forEach((c) => { R[c] = rows(g.all[c]); if (R[c].solid.length >= 8) { every.solid.push(...R[c].solid); every.mis.push(...R[c].mis); } });
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const draw = (club, rnd) => {
    const b = g.clubs.find((x) => x.club === club), mis = rnd() < b.mis, k = mis ? 'mis' : 'solid', mine = (R[club] || { solid: [], mis: [] })[k], need = mis ? 5 : 12, l = !mine.length || rnd() < Math.max(0, need - mine.length) / need ? every[k] : mine;
    const r = l[Math.floor(rnd() * l.length)], c = Math.max(1, r.c * b.K), t = Math.max(c, r.t * b.T);
    return { club, carry_yds: c, total_yds: t, offline_ft: 3 * t * Math.tan(r.a), curve_ft: 3 * r.b * t };
  };
  const NEAR = { fairway: 0, fringe: 0, tee: 0, rough: 1, bunker: 2, trees: 3 };
  function strokes(H, club, at, seed, memo) {
    const rnd = rng(seed), pin = { x: H.green.x, z: H.green.z };
    let ball = { x: H.start.x, z: H.start.z, lie: 'tee' }, n = 0;
    for (let k = 0; k < 14; k++) {
      let c = club, aim = at, power = 1;
      if (ball.lie !== 'tee') {
        const d = GM.dist(ball, pin);
        if (ball.lie === 'green' || (ball.lie === 'fringe' && d < 15)) return n + CD.putts(3 * Math.hypot(d, 6));
        if (d <= CD.ASSUME.near) return n + CD.ASSUME.base + CD.ASSUME.per * d + CD.ASSUME.add[NEAR[ball.lie] || 0];
        const key = Math.round(ball.x / 5) + ',' + Math.round(ball.z / 5) + ball.lie;
        if (!memo[key]) {
          const up = (GM.heightAt(H.ground, pin.x, pin.z) - GM.heightAt(H.ground, ball.x, ball.z)) / 3, cl = GM.suggestClub(g.pools, GM.playsLike(d, up, 46), ball.lie), reach = GM.goes(g.pools[cl], ball.lie), q = GM.aimFor(H, ball, pin, reach, 46);
          memo[key] = { cl, q, p: Math.min(1, Math.hypot(q.x - ball.x, q.z - ball.z) / reach) };
        }
        c = memo[key].cl; aim = memo[key].q; power = memo[key].p;
      }
      const r = GM.playShot(H, ball, aim, GM.adjustShot(draw(c, rnd), power, ball.lie), { equip: g.equip, rnd });
      n += 1 + ((r && r.penalty) || 0);
      if (!r) continue;
      if (r.lie === 'holed') return n;
      ball = r.next;
      if (r.result === 'ob' && k === 0) ball.lie = 'tee';
    }
    return n;
  }
  const N = 160, played = (H, x, at) => { const memo = {}; let s = 0; for (let i = 0; i < N; i++) s += strokes(H, x.club, at, 1000 + 7919 * i, memo); return s / N; };
  const H = holeOf('poplar-creek', 13), p = plan(g, 'poplar-creek', 13), a = p.list[0], far = CD.longest(p), says = far.e - a.e;
  const mid = GM.planAim(H, a.b.T, 0), real = [played(H, a, a.aim), played(H, far, far.aim), played(H, a, mid)];
  ok(far.club === 'Driver' && a.b.T < far.b.T && says > 0.4, `a tight hole: the ${name(a.club)}, by ${says.toFixed(1)} of a stroke`);
  ok(real[1] - real[0] > 0.3, `played out ${N} times each, the ${name(a.club)} beats the driver by ${(real[1] - real[0]).toFixed(1)}`);
  ok(a.mid - a.e > 0.2 && real[2] - real[0] > 0.1, `and aimed where it says beats down the middle: by ${(a.mid - a.e).toFixed(1)}, and ${(real[2] - real[0]).toFixed(1)} played out`);
  const q = plan(g, 'harding-park', 4), G = holeOf('harding-park', 4), b = q.list[0], small = q.list.filter((x) => x.b.T < 0.75 * b.b.T)[0], open = played(G, small, small.aim) - played(G, b, b.aim);
  ok(b.club === 'Driver' && small.e - b.e > 0.2 && open > 0.1, `a wide par 5: the driver, over the ${name(small.club)} by ${(small.e - b.e).toFixed(1)}, and ${open.toFixed(1)} played out`);
}

section('game plan: what’s assumed hardly matters');
{
  // his short game half a stroke better or worse, and trouble twice as bad: what following the changed plan would cost by the first one
  const g = WHO.nate, was = JSON.parse(JSON.stringify(CD.ASSUME)), holes = [['poplar-creek', 13], ['sharp-park', 5], ['harding-park', 13]], first = holes.map(([c, n]) => plan(g, c, n));
  [['a worse short game', { base: 2.9, per: 0.02 }], ['a better one', { base: 2.2, per: 0.012 }], ['trouble that costs more', { toll: [0, 0, 0.5, 0.6] }]].forEach(([what, o]) => {
    Object.assign(CD.ASSUME, o);
    const flat = CD.plain(g.clubs), cost = holes.map(([c, n], i) => { const pick = CD.hole(holeOf(c, n), g.clubs, flat).list[0].club, x = first[i].list.find((y) => y.club === pick); return x.e - first[i].least; });
    Object.assign(CD.ASSUME, was);
    ok(cost.every((v) => v < 0.12), `${what}: its picks cost next to nothing by the first plan`, cost);
  });
  eq(JSON.stringify(CD.ASSUME), JSON.stringify(was), 'and it’s put back');
}

section('game plan: in words');
{
  PLANS.forEach(({ p, at }) => {
    const l = CD.why(p, name), t = l.join(' ');
    ok(l.length >= 1 && l.length <= 4 && t.length < 330 && l.every((s) => /^[A-Z“]/.test(s) && /\.$/.test(s)) && !/undefined|NaN|null|\d\.\d|  | 1 times|\b1[1-9] in 10/.test(t), `${at}: why, in a few short sentences`, l);
    p.list.forEach((x) => ok(/^(down the middle|straight at the green|the middle of the green|the (left|right) (edge|side) of the (fairway|green)|about \d+ yds (left|right) of the (middle|fairway|green))$/.test(x.at), `${at}: where to aim the ${name(x.club)}`, x.at));
  });
  // made-up plans, one for each thing it can say
  const X = (club, T, e, o = {}) => {
    const w = [0.6, 0.3, 0, 0, 0, 0, 0]; Object.keys(o.w || {}).forEach((k) => { w[k] = o.w[k]; });
    const bad = w[2] + w[3] + w[5] + w[6];
    return { club, y: T, e, mid: e, off: o.off || 0, at: o.at || 'down the middle', p: 1, corner: !!o.corner, b: { club, T, n: o.n || 30, bad: o.mis || 2, mis: (o.mis || 2) / (o.n || 30) }, what: { w, bad, leave: o.leave === undefined ? 150 : o.leave }, down: o.down || null };
  }, P = (par, list, plays = 400) => ({ n: 1, par, yds: plays, d: plays, plays, least: Math.min(...list.map((x) => x.e)), list }), says = (par, list, plays) => CD.why(P(par, list, plays), name).join(' ');
  const D = (o, e = 4.8) => X('Driver', 260, e, Object.assign({ leave: 140 }, o)), H5 = (o, e = 4.4) => X('5hy', 210, e, Object.assign({ leave: 190 }, o));
  eq(says(4, [H5({ w: { 3: 0.2 } }), D({ w: { 3: 0.7 } })]), 'The driver finds trouble 7 times in 10 here (trees). The 5 hybrid finds it 2 times in 10, and leaves about 190 yds.', 'the longer club’s in trouble more often');
  eq(says(4, [H5(), D({ w: { 5: 0.3, 3: 0.3 } })]), 'The driver finds trouble 6 times in 10 here (trees and water). The 5 hybrid hardly ever finds trouble, and leaves about 190 yds.', 'two kinds of it');
  eq(says(4, [H5({ n: 40 }), D({ n: 20, mis: 9 })]), 'The driver has been mis-hit too often to gain from its extra yards: 9 of its last 20 shots. The 5 hybrid hardly ever finds trouble, and leaves about 190 yds.', 'or it’s been mis-hit');
  eq(says(4, [H5(), D()]), 'The driver goes farther, but scores no better from there. The 5 hybrid hardly ever finds trouble, and leaves about 190 yds.', 'or it’s farther for nothing');
  eq(says(4, [D({ w: { 3: 0.2 } }, 4.4), H5({}, 4.45)]), 'The driver finds trouble 2 times in 10 (trees), and leaves about 140 yds. The 5 hybrid is about as good: a longer shot in, but less trouble.', 'two as good as each other, and how they differ');
  eq(says(4, [D({}, 4.4), H5({}, 4.45)]), 'The driver hardly ever finds trouble, and leaves about 140 yds. The 5 hybrid is about as good.', 'or don’t');
  eq(says(4, [D({ w: { 3: 0.2 } }, 4.4), H5({}, 4.8)]), 'The extra yards are worth it: the driver leaves about 140 yds, the 5 hybrid 190. It finds trouble 2 times in 10 (trees), which costs less than the yards save.', 'the longest club’s worth its trouble');
  eq(says(4, [H5()]), 'The 5 hybrid hardly ever finds trouble, and leaves about 190 yds.', 'only one that fits');
  const down = { w: [0.4, 0.1, 0, 0.5, 0, 0, 0], bad: 0.5, leave: 190, at: 'down the middle' };
  ok(/\. Aimed down the middle, trees catch it 5 times in 10; at the right side of the fairway, 1\.$/.test(says(4, [H5({ off: 20, at: 'the right side of the fairway', w: { 3: 0.1 }, down })])), 'why it’s aimed off the middle: the trees it stays clear of');
  ok(/\. Aimed at the left edge of the fairway, it cuts the corner and leaves about 20 yds less\.$/.test(says(4, [H5({ off: -20, at: 'the left edge of the fairway', corner: true, leave: 170, down: { w: [0.6, 0.3, 0, 0, 0, 0, 0], bad: 0, leave: 190, at: 'down the middle' } })])), 'or the corner it cuts');
  ok(/\. Aimed about 10 yds left of the middle, it finds the fairway more often\.$/.test(says(4, [H5({ off: -10, at: 'about 10 yds left of the middle', down: { w: [0.4, 0.5, 0, 0, 0, 0, 0], bad: 0, leave: 190, at: 'down the middle' } })])), 'or the fairway it finds more often');
  const three = (club, T, e, o) => X(club, T, e, Object.assign({ at: 'the middle of the green', leave: 12 }, o));
  eq(says(3, [three('7i', 150, 3.3, { w: { 4: 0.5, 2: 0.1 } }), three('6i', 160, 3.35, { w: { 4: 0.4, 2: 0.1 } })], 150), 'The 7 iron finds the green 5 times in 10, and trouble 1 time in 10 (sand). The 6 iron is about as good.', 'a par 3: how often it’s on the green');
  eq(says(3, [three('6i', 160, 3.3, { w: { 4: 0.4 } }), three('7i', 150, 3.6, { w: { 4: 0.3, 5: 0.4 } })], 150), 'The 6 iron finds the green 4 times in 10, and hardly ever finds trouble. The 7 iron goes the distance, but finds trouble 4 times in 10 (water).', 'and why not the one that goes the distance');
  eq(says(3, [three('7i', 150, 3.3, { w: { 4: 0.03, 2: 0.2 } })], 150), 'The 7 iron seldom holds this green, and finds trouble 2 times in 10 (sand).', 'a green that’s hard to hold');
  ok(/finishes farther from the pin on average\.$/.test(says(3, [three('7i', 150, 3.3, { w: { 4: 0.5 } }), three('8i', 135, 3.6, { w: { 4: 0.2 } })], 150)), 'or the next one');

  // the whole plan, in a line
  const longer = (n, l) => Object.assign(P(4, l), { n }), dr = (e) => D({}, e), hy = (e) => H5({}, e);
  eq(CD.headline([]), null, 'nothing worked out yet');
  eq(CD.headline([Object.assign(P(3, [dr(3)]), { n: 1 }), null]), null, 'no longer holes');
  const h = CD.headline([longer(1, [dr(4.4), hy(4.45)]), longer(2, [dr(4.4), hy(4.8)]), longer(3, [hy(4.4), dr(5.1)]), Object.assign(P(3, [dr(3)]), { n: 4 }), longer(5, [dr(4.4), hy(4.42)]), null]);
  eq([h.main, h.on, h.of, h.not, h.shorter, h.also, h.most, h.long, Math.round(100 * h.saves)], ['Driver', 3, 4, [3], true, { club: '5hy', on: 2 }, [['Driver', 3], ['5hy', 1]], 'Driver', 70], 'the club for most of the longer holes, where it isn’t, the one as good, and what it saves over the longest club every time');
  eq([CD.and(['1']), CD.and([1, 2]), CD.and([1, 2, 3])], ['1', '1 and 2', '1, 2 and 3'], 'a list in words');
  // …and it goes by the clubs the rows show
  const course = COURSES.get('poplar-creek'), all = course.holes.map((x) => plan(WHO.nate, course.id, x.n)), top = CD.headline(all), rows = all.filter((p) => p.par > 3);
  eq([top.on, top.of, top.not], [rows.filter((p) => p.list[0].club === top.main).length, rows.length, rows.filter((p) => p.list[0].club !== top.main).map((p) => p.n)], 'a whole course: the line says what its rows do');
  ok(top.saves > 0.8 && top.long === 'Driver', `on a tight one the plan saves ${top.saves.toFixed(1)} strokes a round over a driver every time`);
}
