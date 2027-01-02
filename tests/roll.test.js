// Tests for how far a ball runs on after it lands: from how it comes down (js/flight.js), over what's really there
// (js/game.js's runFrom and rollOut), what the launch monitor's own total has to do with it, and what's said of it.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const PEOPLE = require('./people.js');
const { eq, ok, section } = global.T;
const C = require('../js/core.js');
const FL = require('../js/flight.js');
const W = require('../js/wind.js');
const GM = require('../js/game.js');
const CD = require('../js/caddie.js');

const num = (v) => typeof v === 'number' && isFinite(v), r1 = (v) => Math.round(v * 10) / 10;
const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${r1(got)}, not within ${by} of ${r1(want)}`);
const without = (s, ...keys) => { const o = Object.assign({}, s); keys.forEach((k) => delete o[k]); return o; };

section('roll: how a ball comes down');
{
  // every real shot in the tests that the range's screen gave it all for, run on without being told its total
  const shots = PEOPLE.IDS.flatMap((id) => PEOPLE.file(id).sessions.flatMap((s) => C.sessionShots(s))).filter((s) => ['carry_yds', 'total_yds', 'landing_deg', 'apex_ft', 'launch_deg'].every((k) => num(s[k])) && s.carry_yds > 5);
  const half = (l, p) => { const a = l.map(Math.abs).sort((x, y) => x - y); return a[Math.floor((p || 0.5) * a.length)]; };
  const ran = (s) => s.total_yds - s.carry_yds, says = (s, ...no) => FL.trajectory(without(s, 'total_yds', ...no), { kind: C.clubKind(s.club) }).roll;
  const share = (s) => s.carry_yds * (/W$/.test(s.club) ? 0.03 : C.clubKind(s.club) === 'iron' ? 0.06 : 0.09);   // (a share of the carry, as it was before)
  const now = shots.map((s) => says(s) - ran(s)), was = shots.map((s) => share(s) - ran(s));
  ok(shots.length > 700 && half(now) < 1.1 && half(now, 0.9) < 4, `${shots.length} real range shots: half run on within ${half(now).toFixed(1)} yds of what it says, and 9 in 10 within ${half(now, 0.9).toFixed(1)}`);
  ok(half(was) > 4 * half(now) && half(was, 0.9) > 6 * half(now, 0.9), `a share of the carry is out by ${half(was).toFixed(1)} and ${half(was, 0.9).toFixed(1)}`);
  near(now.reduce((t, x) => t + x, 0) / now.length, 0, 0.3, 'and it’s no longer or shorter on the whole');
  [[0, 8], [8, 14], [14, 20], [20, 28], [28, 36], [36, 44], [44, 90]].forEach(([a, b]) => {
    const l = shots.filter((s) => s.landing_deg >= a && s.landing_deg < b), x = half(l.map((s) => says(s) - ran(s))), y = half(l.map((s) => share(s) - ran(s)));
    ok(l.length > 10 && x < 0.45 * y, `coming down at ${a} to ${b}°: half of ${l.length} within ${x.toFixed(1)} yds (${y.toFixed(1)} before)`);
  });
  // fewer numbers on the screen: still better than a share of the carry
  [['no height', ['apex_ft']], ['no landing angle', ['landing_deg']], ['neither', ['apex_ft', 'landing_deg']], ['no ball speed', ['ball_speed_mph']], ['only a carry', ['apex_ft', 'landing_deg', 'ball_speed_mph', 'launch_deg', 'hang_time_s']]].forEach(([what, no]) => {
    const x = half(shots.map((s) => says(s, ...no) - ran(s)));
    ok(x < half(was), `${what}: half within ${x.toFixed(1)}`);
  });

  // what each thing does by itself
  const on = (ball, carry, high, land, up) => FL.runOn(ball, carry, high, land, up);
  ok(on(88, 111, 20, 35) > on(88, 111, 20, 41) && on(88, 111, 20, 41) > on(88, 111, 20, 47), 'the steeper it comes down, the less it runs');
  ok(on(88, 111, 24, 41) > on(88, 111, 20, 41), 'the higher it falls from, the faster it lands, and the farther it runs');
  ok(on(90, 20, 0.7, 5) > 1.3 * on(70, 20, 0.7, 5), 'a topped one hardly leaves the ground: it’s its ball speed that carries it on');
  near(on(88, 111, 20, 41), on(null, 111, 20, 41), 0.01, 'one that falls from a height runs the same whether the ball speed’s there or not');
  ok(on(88, 111, 20, 41, 3) < on(88, 111, 20, 41) && on(88, 111, 20, 41, -3) > on(88, 111, 20, 41), 'ground tilted up at it stops it sooner, and tilted away lets it go on');
  ok([[40, 5, 0.5, 3], [70, 20, 0.7, 5], [95, 90, 6, 16], [150, 200, 30, 30], [60, 30, 12, 60]].every(([b, c, a, d]) => FL.landSpeed(b, c, a, d) <= b), 'never faster than it left the club');
  ok([[0, 0], [30, 90], [90, 2], [-5, -5]].every(([v, d]) => { const r = FL.rolls(v, d); return num(r) && r >= 0; }) && num(on(0, 1, 0, 0)) && num(on(undefined, 50, 0.1, 0.5)), 'and always a number, however odd the shot');
  eq(W.rolls(44, 42), FL.rolls(44, 42), 'the wind’s sums use the same roll');
}

// A made-up field in strips, each one kind of ground, running up the page (+z): fairway, green, rough, sand and under a tree.
// up and side: how it slopes that way and to the right, in yds a yd.
const AT = { fairway: -35, green: 35, rough: -85, bunker: 95, trees: -170 };
let strips = 0;
function field(up, side) {
  const box = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const H = GM.buildHole({ id: 'strips-' + (++strips), name: 'Strips', tees: [{ id: 'mat', name: 'Mat' }], holes: [{ n: 1, par: 3, yds: { mat: 200 }, note: '' }], map: {
    boundary: box(-250, 250, -100, 500), greens: [box(10, 60, 10, 450)], fairways: [box(-60, -10, -50, 450)], bunkers: [box(80, 110, -50, 450)], tees: [box(-3, 3, -3, 3)], ranges: [], woods: [], paths: [],
    trees: [[-170, 130, 30, 70, 0]], treeKind: 'oak', fairwaySpine: [[[-35, -50], [-35, 450]]], holes: { 1: { line: [[0, 0], [35, 200]], green: 0, tees: { mat: { at: [0, 0], box: 0 } } } } } }, 1, 'mat');
  if (up || side) { const n = 61, h = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = 3 * (300 + (-100 + 10 * j) * up + (-300 + 10 * i) * (side || 0)); H.ground.elev = { x0: -300, z0: -100, step: 10, nx: n, nz: n, h }; }
  return H;
}
const flat = field(), HILL = Math.tan(3 * Math.PI / 180);
const run = (H, kind, R, dir) => GM.rollOut(H, { x: AT[kind], z: 100 }, dir || { x: 0, z: 1 }, R).d;

section('roll: the ground it runs over');
{
  eq(Object.keys(AT).map((k) => GM.lieAt(flat, AT[k], 100)), Object.keys(AT), 'the field has a strip of each');
  [3, 10, 40].forEach((R) => near(run(flat, 'fairway', R), R, 0.02, `${R} yds on a level fairway is ${R} yds`));
  ok([3, 10, 40].every((R) => Math.abs(run(flat, 'green', R) / R - GM.GREEN_RUN) < 0.01) && GM.GREEN_RUN > 1.2 && GM.GREEN_RUN < 1.5, `a green lets it run ${GM.GREEN_RUN.toFixed(2)} times as far: half of a run is hops, and the rest rolls on less`);
  const of = (k) => run(flat, k, 20) / 20;
  ok(of('rough') > 0.25 && of('rough') < 0.45 && of('trees') < of('rough') && of('trees') > 0.1, `the rough takes about two thirds of it (${of('rough').toFixed(2)} left), and under the trees more`);
  eq(run(flat, 'bunker', 20), 0, 'a ball that comes down in sand stays there');
  // from one to another
  const edge = (x, dx, R) => GM.rollOut(flat, { x, z: 100 }, { x: dx, z: 0 }, R);
  const off = edge(-13, 1, 20), sand = edge(72, 1, 30), slow = edge(72, 1, 8);
  ok(off.lie === 'rough' && off.d > 3 && off.d < 12, `off the fairway after 3 yds, the rough stops it in ${off.d.toFixed(0)}`);
  ok(sand.lie === 'bunker' && sand.d < 10, 'one that rolls into a bunker stops in it');
  ok(slow.lie === 'rough' && slow.d < 8, 'one that hasn’t enough left stops short of it');
  // slopes (only the rolling half of it here: runFrom does the hops)
  const up = field(HILL), down = field(-HILL);
  ok(run(up, 'fairway', 20) < 18 && run(down, 'fairway', 20) > 24, `3° up takes 20 yds to ${run(up, 'fairway', 20).toFixed(0)}, and 3° down to ${run(down, 'fairway', 20).toFixed(0)}`);
  near(run(up, 'green', 20), run(flat, 'green', 20), 0.01, 'a green plays level, as it putts');
  const across = GM.rollOut(field(0, HILL), { x: -35, z: 100 }, { x: 0, z: 1 }, 20);
  ok(across.end.x < -35.5, `a side slope turns it downhill, by ${(-35 - across.end.x).toFixed(1)} yds`);
  const steep = GM.rollOut(field(-0.4), { x: -35, z: 100 }, { x: 0, z: 1 }, 10);
  ok(num(steep.d) && steep.d < 70, 'and down a bank it does come to a stop');
}

section('roll: a shot that comes down on each');
{
  const seven = { club: '7i', carry_yds: 111, total_yds: 118, ball_speed_mph: 88, launch_deg: 22, apex_ft: 59.5, landing_deg: 41, curve_ft: 0, offline_ft: 0 };
  const play = (H, kind, s, from) => GM.playShot(H, { x: AT[kind], z: 0, lie: from || 'fairway' }, { x: AT[kind], z: 300 }, s, { rnd: () => 0.5 });
  const out = (r) => r.rest.z, by = GM.runFrom(without(seven, 'total_yds'), FL.trajectory(without(seven, 'total_yds'), GM.flightOpts('7i')), 'fairway', 0);
  near(out(play(flat, 'fairway', seven)), 118, 0.1, 'on a level fairway it finishes at the launch monitor’s own total');
  near(out(play(flat, 'fairway', without(seven, 'total_yds'))), 111 + by, 0.1, 'with no total, by how it came down');
  ok(by > 3 && by < 7, `which is ${by.toFixed(1)} yds for a full 7 iron`);
  const green = out(play(flat, 'green', seven));
  near(green, 111 + by * GM.GREEN_RUN, 0.1, 'on a green, always by how it came down');
  eq([113, 130, null].map((t) => r1(out(play(flat, 'green', Object.assign({}, seven, { total_yds: t }))))), [r1(green), r1(green), r1(green)], '…whatever the total says: that’s for a fairway');
  const rough = out(play(flat, 'rough', seven)), sand = play(flat, 'bunker', seven);
  ok(rough > 111.5 && rough < 115, `in the rough it runs on ${(rough - 111).toFixed(1)}`);
  eq([sand.lie, r1(out(sand))], ['bunker', 111], 'and in sand it stays put');
  const wedge = { club: 'PW', carry_yds: 84, ball_speed_mph: 72, launch_deg: 30, apex_ft: 58, landing_deg: 45, curve_ft: 0, offline_ft: 0 }, thin = { club: '7i', carry_yds: 80, ball_speed_mph: 82, launch_deg: 10, apex_ft: 18, landing_deg: 18, curve_ft: 0, offline_ft: 0 }, top = { club: '7i', carry_yds: 20, ball_speed_mph: 70, launch_deg: 3, apex_ft: 2, landing_deg: 5, curve_ft: 0, offline_ft: 0 };
  const far = [wedge, seven, thin, top].map((s) => play(flat, 'green', without(s, 'total_yds')).run.yds);
  ok(far[0] < 4 && far[0] < far[1] && far[1] < 10 && far[2] > 4 * far[1] && far[3] > far[2], `on a green: a wedge runs ${far[0].toFixed(0)}, a 7 iron ${far[1].toFixed(0)}, a thin one ${far[2].toFixed(0)} and a topped one ${far[3].toFixed(0)}`);
  // a slope: met steeper or flatter, and then rolled up or down. The total is for level ground.
  const upx = play(field(HILL), 'fairway', seven), dnx = play(field(-HILL), 'fairway', seven);
  ok(upx.run.yds < 5 && dnx.run.yds > 9, `its 7 yds are ${upx.run.yds.toFixed(0)} into a 3° slope and ${dnx.run.yds.toFixed(0)} down one`);
  // one that spins back
  const bite = { club: 'SW', carry_yds: 90, total_yds: 86, ball_speed_mph: 88, launch_deg: 32, apex_ft: 75, landing_deg: 52, curve_ft: 0, offline_ft: 0 };
  eq(['green', 'fairway', 'rough', 'bunker'].map((k) => r1(out(play(flat, k, bite)))), [86, 86, 88, 90], 'one that spins back does it on short grass, half as far in the rough, and not in sand');

  // what's said of it
  const says = (H, k, s) => GM.ranSays(play(H, k, s)).replace('\u00a0', ' ');
  eq(says(flat, 'green', seven), `It came down at about 41° on the green and ran on ${Math.round(green - 111)} yds.`, 'on a green');
  eq(says(flat, 'rough', without(wedge, 'total_yds')), 'It came down at about 45° in the rough and ran on 1 yd.', 'in the rough');
  eq(says(flat, 'bunker', seven), '', 'nothing of one that’s in the sand');
  eq(says(flat, 'green', bite), 'It came down at about 52° on the green and spun back 4 yds.', 'one that spun back');
  ok(/ on the fairway, into an upslope, and ran on \d yds?\.$/.test(says(field(HILL), 'fairway', seven)) && / on the fairway, on a downslope, and ran on \d+ yds\.$/.test(says(field(-HILL), 'fairway', seven)), 'and a slope when there’s one to speak of');
  eq(says(flat, 'green', Object.assign({}, bite, { total_yds: 90, landing_deg: 62 })), 'It came down at about 62° on the green and stopped.', 'one that stopped');
  const wet = GM.playShot(flat, { x: 0, z: 0, lie: 'fairway' }, { x: 300, z: 0 }, Object.assign({}, seven, { carry_yds: 260, total_yds: 270 }), { rnd: () => 0.5 });
  eq([wet.result, GM.ranSays(wet)], ['ob', ''], 'nothing of one that’s gone');
}

section('roll: his clubs');
{
  const sessions = PEOPLE.file('gus').sessions.filter((s) => s.date <= '2026-12-06'), pools = GM.playPools(sessions, {}, null, (l) => C.recentSessions(l)), list = GM.clubList(pools);
  ok(list.every((p) => GM.goes(p, 'fairway') === GM.planYds(p) * GM.lieFactor(p.club, 'fairway').dist && GM.goes(p, 'rough') < GM.goes(p, 'fairway')), 'on a fairway a club goes its usual total, and less from the rough');
  const gap = list.map((p) => [p.club, r1(GM.goes(p, 'tee', 'green') - GM.goes(p, 'tee'))]);
  ok(gap.every(([, d]) => d > -3 && d < 16) && gap[gap.length - 1][1] > gap[0][1] + 3, 'to a green the longer clubs run on more, the wedges hardly differ', gap);
  const seven = pools['7i'], d = 100;
  ok(GM.powerFor(seven, d, 'fairway', null, 'green') < GM.powerFor(seven, d, 'fairway') && Math.abs(GM.powerFor(seven, d, 'fairway', null, 'green') * GM.goes(seven, 'fairway', 'green') - d) < 0.01, 'so the swing it asks for at a green is that much less');
  // a punch: 60% of the carry, and a long run on
  const s = seven.ranked[0], p = GM.adjustShot(s, 1, 'trees');
  ok(Math.abs(p.carry_yds - 0.6 * s.carry_yds) < 1e-9 && GM.totalOf(p) - p.carry_yds > 15 && GM.goes(seven, 'trees') < 0.95 * GM.goes(seven, 'tee') && GM.goes(seven, 'trees') > 0.7 * GM.goes(seven, 'tee'), `punched from the trees, his 7 iron flies ${p.carry_yds.toFixed(0)} and runs to ${GM.goes(seven, 'trees').toFixed(0)}`);
  // a yardage chart's club has only a carry and a total: it flies as that club usually does
  const chart = GM.chartPools(C.yardageChart({ date: '2026-11-25', source: 'your clubs', clubs: { '7i': { carry_yds: 153, total_yds: 160 }, Driver: { carry_yds: 250, total_yds: 268 }, PW: { carry_yds: 113 } } }));
  const c7 = chart['7i'].ranked[0], cp = GM.adjustShot(c7, 1, 'trees');
  ok(num(c7.launch_deg) && num(c7.apex_ft) && c7.landing_deg > 38 && c7.landing_deg < 52 && c7.total_yds === 160, 'a chart’s 7 iron comes down as a 7 iron does', c7);
  ok(cp.apex_ft < 0.35 * c7.apex_ft && GM.totalOf(cp) - cp.carry_yds > 15, 'and punched, it stays low and runs');
  ok(GM.planYds(chart.PW) > 113 && GM.planYds(chart.PW) < 118 && chart.Driver.ranked[0].launch_deg === null, 'a club with no total on the chart runs on as it’d come down; the driver’s left as it is', GM.planYds(chart.PW));
  eq(GM.asUsual(s), s, 'a shot with its own numbers keeps them');
}

section('roll: the spin a slower swing leaves');
{
  // with no spin on the screen, a club's usual one is for a tour player's ball speed, and less below it
  const spin = (club, ball, carry) => W.match({ club, carry, ball, launch: 22 }).spin, full = W.usual('7i')[1];
  near(spin('7i', 120, 172), full, 1, 'a 7 iron hit as hard as a tour player’s has the club’s usual spin');
  near(spin('7i', 90, 115), full * 0.75, 1, 'three quarters as hard, three quarters as much');
  ok(spin('7i', 30, 20) >= 0.3 * full - 1 && spin('7i', 160, 220) <= 1.2 * full + 1, 'within reason either way');
  eq([spin('Driver', 110, 150), spin('5w', 110, 150), spin('5hy', 100, 130)], [W.usual('Driver')[1], W.usual('5w')[1], W.usual('5hy')[1]], 'the driver, the woods and the hybrids keep their usual spin');
  eq(W.usual('56°'), W.usual('SW'), 'a wedge that goes by its loft is a wedge');
}

section('roll: the game plan’s quick way, off every lie');
{
  // the plan plays thousands of shots, so it has its own quick copy of all this: it has to come to the same place as the game's
  const LIE = { tee: 0, fairway: 0, fringe: 0, rough: 1, bunker: 2, trees: 3, green: 4, water: 5, penalty: 5, ob: 6 }, COURSES = require('../js/courses.js'), shots = [];
  PEOPLE.IDS.forEach((id) => Object.values(GM.clubPools(PEOPLE.file(id).sessions.filter((s) => s.date <= '2026-12-06'), {})).forEach((p) => p.ranked.concat(p.mis).filter((s) => num(s.offline_ft)).forEach((s, i) => { if (i % 18 === 0) shots.push(s); })));
  const set = (lie, k, back) => {
    let n = 0, same = 0, long = 0; const gaps = [];
    COURSES.list.forEach((course) => [2, 11].forEach((h) => {
      const H = GM.buildHole(course, h, (course.tees.find((t) => t.id === 'white') || course.tees[1]).id), M = CD.groundOf(H), pin = { x: H.green.x, z: H.green.z };
      shots.forEach((s) => {
        const st = H.at(Math.max(0, H.L - GM.totalOf(s) * k * back)), h0 = M.height(st.x, st.z), f = GM.lieFactor(s.club, lie), hd = GM.headingTo(st, pin);
        const r = GM.playShot(H, { x: st.x, z: st.z, lie }, pin, GM.adjustShot(s, k, lie), { equip: {}, rnd: () => 0.5 });
        CD.hit(M, CD.flightOf(s, {}, 0), st.x, st.z, h0, Math.sin(hd), Math.cos(hd), k * f.dist, f.spray, f.low || 1, H.air || 1, lie === 'trees' ? 14 : 5);
        const a = CD.end.pen && CD.end.lie !== CD.OB ? CD.WATER : CD.end.lie, b = r.result === 'tree' && !r.penalty ? CD.TREES : LIE[r.lie];
        n++; same += a === b;
        if (a < 5 && b < 5) { gaps.push(Math.hypot(CD.end.x - r.rest.x, CD.end.z - r.rest.z)); if (r.run) long += Math.hypot(CD.end.x - st.x, CD.end.z - st.z) - Math.hypot(r.rest.x - st.x, r.rest.z - st.z); }
      });
    }));
    gaps.sort((x, y) => x - y);
    return { n, same: same / n, half: gaps[gaps.length >> 1], most: gaps[Math.floor(0.8 * gaps.length)], long: long / gaps.length };
  };
  [['the fairway', 'fairway', 1, 1, 0.84, 1, 3], ['the rough', 'rough', 1, 0.9, 0.84, 1, 3], ['the fairway, three quarters of a swing', 'fairway', 0.75, 1, 0.84, 1, 3], ['the trees', 'trees', 1, 0.85, 0.65, 5, 11]].forEach(([what, lie, k, back, same, half, most]) => {
    const t = set(lie, k, back);
    ok(t.same > same && t.half < half && t.most < most && Math.abs(t.long) < 1.5, `${t.n} real shots from ${what}: the same lie ${Math.round(100 * t.same)}% of the time, half within ${t.half.toFixed(1)} yds and 4 in 5 within ${t.most.toFixed(1)}`, t);
  });
}
