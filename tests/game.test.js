// Tests for the Game tab. Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const { eq, ok, section, C } = global.T;

section('game');

const fs = require('fs'), path = require('path');
const GG = require('../js/game.js');
const PEOPLE = require('./people.js');
// As in core.test.js, the sessions through Nov 25, 2026, so new range sessions don't move the answers.
const gameSess = (d) => d.sessions.filter((s) => (s.date || '') <= '2026-11-25');

section('Game: each club plans with how far it usually goes');
{
  const gus = PEOPLE.file('gus'), nate = PEOPLE.file('nate');
  const pools = GG.playPools(gameSess(gus), gus.equipment, null, (l) => C.recentSessions(l));
  const p7 = pools['7i'], tots = p7.ranked.map(GG.totalOf);
  ok(Object.keys(pools).every((c) => pools[c].typical <= pools[c].full + 1e-9 && pools[c].typCarry <= pools[c].carry + 1e-9 && GG.planYds(pools[c]) === pools[c].typical),
    'every club plans with its typical total, which is no longer than a good swing’s');
  eq(Math.round(p7.typical * 10) / 10, Math.round(C.median(tots) * 10) / 10, `the 7 iron’s typical total is the middle of all ${tots.length} solid shots`);
  ok(p7.full - p7.typical >= 5, `the 7 iron usually goes ${Math.round(p7.typical)}, and a good swing ${Math.round(p7.full)}`);
  eq(GG.suggestClub(pools, p7.typical, 'fairway'), '7i', 'at its typical distance the 7 iron is the club');
  ok(GG.clubList(pools).findIndex((p) => p.club === GG.suggestClub(pools, p7.full, 'fairway')) > GG.clubList(pools).findIndex((p) => p.club === '7i'),
    'at a good swing’s distance it takes more club');
  ok(GG.powerFor(p7, p7.typical, 'fairway') >= 0.999 && Math.abs(GG.powerFor(p7, p7.typical / 2, 'fairway') - 0.5) < 1e-9, 'a full swing for its typical distance, half for half of it');
  const pw = GG.powerFor(p7, p7.typical * 0.8, 'fairway'), flown = p7.ranked.map((s) => GG.totalOf(GG.adjustShot(s, pw, 'fairway')));
  ok(Math.abs(C.median(flown) - p7.typical * 0.8) < 1.5, `struck as usual, the power for ${Math.round(p7.typical * 0.8)} yds gets there (${Math.round(C.median(flown))} in the middle)`);
  ok(Math.max.apply(null, flown) > p7.typical * 0.8 + 3, 'and a pure strike flies past it');
  const cl = GG.clubList(pools).map((p) => p.club);
  ok(cl.every((c, i) => !i || GG.planYds(pools[cl[i - 1]]) <= GG.planYds(pools[c])), `the bag is in order of the typical distance: ${cl.join(', ')}`);
  const chart = GG.playPools(gameSess(nate), nate.equipment, C.yardageChart(nate.yardage_chart), (l) => C.recentSessions(l));
  ok(Object.keys(chart).filter((c) => chart[c].chart).every((c) => chart[c].typical === chart[c].full && chart[c].typCarry === chart[c].carry),
    'a yardage chart’s club plans with the chart’s numbers');
  // (only the 7 iron at the range since the chart: the rest of the bag is still the chart's, and still there to be suggested)
  const since = JSON.parse(JSON.stringify(gameSess(nate).find((x) => (x.shots || []).filter((q) => q.club === '7i').length >= 6)));
  since.date = '2026-12-30'; since.shots = since.shots.filter((q) => q.club === '7i');
  const mixed = GG.playPools([since], nate.equipment, C.yardageChart(nate.yardage_chart), (l) => C.recentSessions(l));
  eq([!!mixed['7i'].chart, Object.keys(mixed).filter((c) => mixed[c].chart).length, [250, 180, 100].map((d) => GG.suggestClub(mixed, d, 'tee'))], [false, 12, ['3w', '5i', 'GW']],
    'with a session of one club since his chart, the others on it are still suggested');
  const plain = { club: '7i', full: 130, carry: 124, ranked: [] };
  eq([GG.planYds(plain), GG.planCarry(plain)], [130, 124], 'a pool without a typical number plans with a good swing’s');
}

section('Game: the hole planner (his real shots laid on a hole from its tee)');
{
  const CO = require('../js/courses.js');
  const HP = CO.get('harding-park'), level = Object.assign({}, HP, { id: 'harding-park-level', elev: null });
  const one = (carry, total, off, club) => ({ club: club || '7i', ranked: [{ club: club || '7i', carry_yds: carry, total_yds: total, offline_ft: off, landing_deg: 45 }], mis: [] });
  // where a spot is from the tee, along a heading and across it (+ right)
  const local = (H, p, hd) => { const dx = p.x - H.start.x, dz = p.z - H.start.z; return { a: dx * Math.sin(hd) + dz * Math.cos(hd), s: dx * Math.cos(hd) - dz * Math.sin(hd) }; };
  const H1 = GG.buildHole(level, 1, 'white');
  const mid = GG.planAim(H1, 150, 0), t = GG.toHole(H1, mid.x, mid.z);
  ok(Math.abs(GG.dist(H1.start, mid) - 150) < 2 && Math.abs(t.lat) < 0.5, `the aim for 150 yds is on the line of play, 150 yds out (${GG.dist(H1.start, mid).toFixed(1)})`);
  eq([-30, -10, 0, 10, 30].map((o) => { const a = GG.planAim(H1, 150, o); return Math.round(GG.planOff(H1, 150, a.x, a.z)); }), [-30, -10, 0, 10, 30],
    'planOff reads back the yds left (−) or right (+) of the middle an aim is');
  const far = GG.planAim(H1, 900, 0);
  ok(Math.abs(GG.toHole(H1, far.x, far.z).s - H1.L) < 1, 'aiming past the green aims at the end of the line, the green');
  // a straight shot: on the line through the aim, at its total; one 30 ft right finishes 10 yds right, as in the game
  const st = GG.planShots(H1, one(150, 158, 0), mid), s0 = st.shots[0], l0 = local(H1, s0, st.heading);
  ok(Math.abs(l0.a - 158) < 0.5 && Math.abs(l0.s) < 0.1 && Math.abs(local(H1, s0.land, st.heading).a - 150) < 0.5, `a straight shot lands at its carry (150) and finishes at its total (${l0.a.toFixed(1)}) on the line`);
  const rt = GG.planShots(H1, one(150, 158, 30), mid), l1 = local(H1, rt.shots[0], rt.heading), ld = local(H1, rt.shots[0].land, rt.heading);
  ok(Math.abs(l1.s - 10) < 0.1 && ld.s > 9 && ld.s < 10, `30 ft right finishes 10 yds right, where its offline says, as the game plays it (${ld.s.toFixed(1)} where it lands)`);
  // water and sand stop it; the rough slows it
  const H18 = GG.buildHole(level, 18, 'white'), wet = GG.planShots(H18, one(80, 88, 0), GG.planAim(H18, 80, 0)).shots[0];
  ok(wet.lie === 'water' && GG.dist(wet, wet.land) < 1e-9, 'the 18th’s drive carries the water: 80 yds lands in it and stays there');
  const H2 = GG.buildHole(level, 2, 'white'), sand = GG.planShots(H2, one(205, 250, -45, 'Driver'), GG.planAim(H2, 205, 0)).shots[0];
  ok(GG.lieAt(H2, sand.land.x, sand.land.z) === 'fairway' && sand.lie === 'bunker' && GG.dist(H2.start, sand) < 230, `one that lands in the fairway and rolls into a bunker stops in it, short of its total (${GG.dist(H2.start, sand).toFixed(0)} of 250)`);
  const rough = GG.planShots(H2, one(200, 230, -75, 'Driver'), GG.planAim(H2, 200, 0)).shots[0], rl = GG.dist(rough, rough.land);
  ok(GG.lieAt(H2, rough.land.x, rough.land.z) === 'rough' && rl > 1 && rl < 15, `one that lands in the rough rolls ${rl.toFixed(0)} of its 30 yds, as the game’s rough slows it`);
  // a tree it hits: in the trees, wherever it drops
  const tree = one(150, 165, -150, '5hy'), hit = GG.playShot(H1, { x: H1.start.x, z: H1.start.z, lie: 'tee' }, mid, tree.ranked[0], { rnd: () => 0.5 });
  eq([hit.result, GG.planShots(H1, tree, mid).shots[0].lie], ['tree', 'trees'], 'a shot that hits a tree counts as in the trees');
  // the counts, his mis-hits, shots it can't place and a club that plays the yardage chart
  const gus = PEOPLE.file('gus'), nate = PEOPLE.file('nate');
  const pools = GG.playPools(gameSess(gus), gus.equipment, null, (l) => C.recentSessions(l)), hy = pools['5hy'];
  const H1r = GG.buildHole(HP, 1, 'white'), r = GG.planShots(H1r, hy, GG.planAim(H1r, GG.planYds(hy), 0));
  const tally = Object.keys(r.counts).reduce((x, k) => x + r.counts[k], 0), placeable = hy.ranked.concat(hy.mis).filter((x) => C.isNum(x.offline_ft)).length;
  ok(tally === r.n && r.n === placeable && r.n + r.noSide === hy.ranked.length + hy.mis.length && r.shots.filter((x) => x.mis).length === hy.mis.filter((x) => C.isNum(x.offline_ft)).length,
    `Gus’s 5 hybrid off the 1st: all ${r.n} of his shots placed (solid and mis-hit), and the counts add up`);
  eq(r.trouble, GG.PLAN_TROUBLE.reduce((x, k) => x + (r.counts[k] || 0), 0), 'trouble: the sand, the trees, the water and out of bounds');
  // every shot finishes where the game's swing would put it, on the real ground (the slopes and the thin air too)
  const same = (H, pool) => {
    const aim = GG.planAim(H, GG.planYds(pool) * (H.air || 1), 0), res = GG.planShots(H, pool, aim, null, { equip: gus.equipment });
    const from = { x: H.start.x, z: H.start.z, lie: 'tee' }, list = pool.ranked.concat(pool.mis).filter((x) => C.isNum(x.carry_yds) && x.carry_yds > 0 && C.isNum(x.offline_ft));
    return res.n === list.length && res.shots.every((x, i) => {
      const g = GG.playShot(H, from, aim, list[i], { equip: gus.equipment, rnd: () => 0.5 });
      return Math.hypot(g.rest.x - x.x, g.rest.z - x.z) < 1e-9 && (g.result === 'tree' ? 'trees' : g.lie) === x.lie;
    });
  };
  const EWr = CO.get('edgewood-tahoe');
  ok(same(H1r, hy) && same(GG.buildHole(HP, 13, 'white'), pools['7i']) && same(GG.buildHole(EWr, 3, 'white'), hy),
    'each shot on the planner finishes where the game plays it off the tee: Harding’s 1st and 13th, and Edgewood’s 3rd up in the thin air');
  const noSide = GG.planShots(H1, one(150, 158, null), mid);
  eq([noSide.n, noSide.noSide], [0, 1], 'a shot without a left-right number can’t be placed');
  const chart = GG.playPools(gameSess(nate), nate.equipment, C.yardageChart(nate.yardage_chart), (l) => C.recentSessions(l));
  const dr = GG.planShots(H1, chart.Driver, mid);
  eq([chart.Driver.chart, dr.n, dr.noSide], [true, 0, 0], 'a club that plays the yardage chart has no real shots to lay on the hole');
  // up a mountain the ball carries farther
  const EW = CO.get('edgewood-tahoe'), Hew = GG.buildHole(Object.assign({}, EW, { id: 'edgewood-level', elev: null }), 1, 'white');
  const thin = GG.planShots(Hew, one(150, 158, 0), GG.planAim(Hew, 160, 0));
  ok(Math.abs(local(Hew, thin.shots[0], thin.heading).a - 158 * Hew.air) < 0.5, `at Edgewood the same shot finishes ${(158 * Hew.air).toFixed(1)} yds out, in the thin air`);
  // a tap near the tee on a dogleg aims the way it points, never the other way (gpTap's sums)
  const tapAim = (course, n, tee, pool, out, side) => {
    const H = GG.buildHole(course, n, tee), s = H.start, typ = GG.planYds(pool) * (H.air || 1), hd = GG.headingTo(s, GG.planAim(H, typ, 0));
    const p = { x: s.x + out * Math.sin(hd) + side * Math.cos(hd), z: s.z + out * Math.cos(hd) - side * Math.sin(hd) };
    const off = Math.max(-60, Math.min(60, Math.round(GG.planOff(H, typ, p.x, p.z)))), a = GG.headingTo(s, GG.planAim(H, typ, off)) - hd;
    return { off, turn: Math.atan2(Math.sin(a), Math.cos(a)) };
  };
  const ew3 = tapAim(EWr, 3, 'white', chart.Driver, 10, -40), hp18 = tapAim(HP, 18, 'white', pools.PW, 10, -30);
  ok(ew3.off < 0 && ew3.turn < 0 && hp18.off < 0 && hp18.turn < 0, `a tap 10 yds out and 40 left on Edgewood’s 3rd aims left (${ew3.off}), and 30 left on Harding’s 18th too (${hp18.off})`);
  let wrong = 0, taps = 0;
  [[HP, pools], [EWr, chart]].forEach(([co, pl]) => co.holes.forEach((h) => ['Driver', '7i', 'PW'].filter((c) => pl[c]).forEach((c) => [6, 12, 40].forEach((out) => [-40, -15, 15, 40].forEach((side) => {
    const r = tapAim(co, h.n, 'white', pl[c], out, side);
    taps++;
    if (Math.sign(r.turn) !== Math.sign(side) && Math.abs(r.turn) > 0.01) wrong++;
  })))));
  eq(wrong, 0, `every one of ${taps} taps near and past the tee, on every hole of both courses, aims to the side it was tapped`);
  // the page: the planner credits the map, and draws once the setup is up
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/class="gp">[\s\S]*?\$\{gmCredit\(course\)\}/.test(app) && /gmSetupHtml\(st, pools, round\); gpMount\(\);/.test(app) && /id: 'plan',[^\n]*draw: gpMount \}/.test(app) && /gmResize\(\); gpResize\(\);/.test(app),
    'the planner credits OpenStreetMap and USGS like every map, and draws once the setup page is up or he opens it (and again on a resize)');
  ok(/GM\.planShots\(H, pool, aim, null, \{ equip: data\.equipment \}\)/.test(app), 'the planner flies his shots with his own clubs’ lofts, as the game does');
}

section('Game: a club plays his recent shots only once it has 5 solid ones in them');
{
  const gus = PEOPLE.file('gus'), sess = gameSess(gus), recent = (l) => C.recentSessions(l);
  const flies = { '7i': [105, 18, 80, 45], SW: [60, 30, 60, 50] };   // ball speed, launch, apex and landing like a solid strike
  const shot = (i, club, carry, total, off) => { const f = flies[club]; return { id: 'z-' + i, time: '10:' + String(i).padStart(2, '0'), club, carry_yds: carry, total_yds: total, ball_speed_mph: f[0], launch_deg: f[1], apex_ft: f[2], landing_deg: f[3], hang_time_s: null, curve_ft: 0, offline_ft: off }; };
  const session = (list) => ({ id: '2026-12-01-toptracer', date: '2026-12-01', device: 'toptracer', shot_level_data: true, shots: list });
  const sevens = Array.from({ length: 29 }, (x, i) => shot(i, '7i', 140 + (i % 5), 148 + (i % 5), (i % 7) - 3));
  const before = GG.playPools(sess, gus.equipment, null, recent);
  const withOne = sess.concat(session(sevens.concat(shot(40, 'SW', 70, 74, 0)))), one = GG.playPools(withOne, gus.equipment, null, recent);
  ok(before.SW.ranked.length >= 5 && one.SW.ranked.length === before.SW.ranked.length + 1, `one sand wedge in a new session doesn’t replace its ${before.SW.ranked.length} solid shots: it joins them`);
  const lately = new Set(C.recentSessions(withOne).reduce((a, x) => a.concat(x.shots.map((y) => y.id)), []));
  ok(one['7i'].ranked.every((x) => lately.has(x.id)) && one['7i'].ranked.length < sess.reduce((n, x) => n + x.shots.filter((y) => y.club === '7i').length, 0) + 29,
    'a club with plenty of shots lately plays only those');
  const withFive = sess.concat(session(sevens.concat([0, 1, 2, 3, 4].map((k) => shot(41 + k, 'SW', 70 + k, 74 + k, k - 2)))));
  const five = GG.playPools(withFive, gus.equipment, null, recent), swLately = GG.clubPools(C.recentSessions(withFive), gus.equipment).SW;
  eq([GG.RECENT_SOLID, five.SW.ranked.length], [5, swLately.ranked.length], `with 5 solid ones lately, the sand wedge plays only its recent shots (${swLately.ranked.length})`);
}

section('Game: his clubs from a launch monitor that gives the direction, not the curve');
{
  const SH = require('../js/shape.js');
  const inDir = (x) => { const r = SH.split(x); return r ? Object.assign({}, x, { curve_ft: null, launch_dir_deg: Math.round(r.deg * 10) / 10 }) : x; };
  let n = 0, curve = 0, deg = 0, spread = 0;
  PEOPLE.IDS.forEach((f) => {
    const d = PEOPLE.file(f), a = GG.clubPools(d.sessions, d.equipment), b = GG.clubPools(d.sessions.map((s) => Object.assign({}, s, s.shots ? { shots: s.shots.map(inDir) } : {})), d.equipment);
    Object.keys(a).filter((c) => a[c].curve != null).forEach((c) => {
      const x = GG.swingProfile(a[c]), y = GG.swingProfile(b[c]);
      n++; curve = Math.max(curve, Math.abs(a[c].curve - b[c].curve)); deg = Math.max(deg, Math.abs(x.face - y.face), Math.abs(x.path - y.path)); spread = Math.max(spread, Math.abs(x.sdStart - y.sdStart), Math.abs(x.sdF2p - y.sdF2p));
    });
  });
  ok(n >= 20 && curve < 0.1 && deg < 0.06 && spread < 0.06, `all ${n} of their clubs swing the same: their curve to ${curve.toFixed(2)} yds, their face and path to ${deg.toFixed(2)}°, their scatter to ${spread.toFixed(2)}°`);
  const x = { club: '7i', carry_yds: 120, total_yds: 128, offline_ft: 0, curve_ft: null, launch_dir_deg: 4 }, half = GG.adjustShot(x, 0.5, 'fairway'), fp = GG.facePathOf(x);
  ok(Math.abs(fp.start - 4) < 1e-9 && fp.f2p < 0 && fp.face < fp.path, `started 4° right and came back: a draw, its face ${(fp.path - fp.face).toFixed(1)}° closed to the path`);
  ok(Math.abs(half.curve_ft * 2 - require('../js/flight.js').curveOf(x)) < 1e-9 && Math.abs(GG.facePathOf(half).start - 4) < 1e-6, 'half a swing starts on the same line and curves half as far');
}

section('Game: playing together (pass the phone, each player with their own clubs)');
{
  const CO = require('../js/courses.js'), HP = CO.get('harding-park');
  const holes = HP.holes.map((h) => ({ n: h.n, hcp: h.hcp })), sumOf = (o) => Object.keys(o).reduce((t, k) => t + o[k], 0);
  // strokes go to the hardest holes first, by the card's handicap row
  const five = GG.strokesOn(holes, 5), hard5 = HP.holes.filter((h) => h.hcp <= 5).map((h) => h.n).sort((a, b) => a - b);
  eq([sumOf(five), Object.keys(five).filter((n) => five[n] === 1).map(Number).sort((a, b) => a - b)], [5, hard5], 'five strokes over 18: one on each of the five hardest holes');
  const twenty = GG.strokesOn(holes, 20), two = HP.holes.filter((h) => h.hcp <= 2).map((h) => h.n);
  ok(sumOf(twenty) === 20 && two.every((n) => twenty[n] === 2) && HP.holes.every((h) => twenty[h.n] >= 1), 'twenty strokes: one on every hole, and a second on the two hardest');
  const front = GG.strokesOn(holes.filter((h) => h.n <= 9), 3), f3 = HP.holes.filter((h) => h.n <= 9).sort((a, b) => a.hcp - b.hcp).slice(0, 3).map((h) => h.n);
  ok(sumOf(front) === 3 && f3.every((n) => front[n] === 1), 'over the front nine, its three hardest holes get three strokes');
  eq([sumOf(GG.strokesOn(holes, 0)), sumOf(GG.strokesOn(holes, -4)), sumOf(GG.strokesOn(holes, 'x'))], [0, 0, 0], 'no strokes, or nonsense, gives none');
  // three players over three holes: a par 4, a par 3 and a par 5
  const shot = (from, to, lie, extra) => Object.assign({ kind: 'real', club: '7i', from, to, lie, result: 'ok', penalty: 0 }, extra || {});
  const card = (n, par, score, shots) => ({ n, par, yds: 300, shots: shots || [], strokes: score, penalties: 0, done: true, score, picked: false });
  const round = (cards) => ({ v: 1, course: 'harding-park', tee: 'white', idx: 0, seed: 7, cards });
  const P = [
    { strokes: 0, round: round([card(1, 4, 5, [shot([0, 0], [0, 250], 'fairway')]), card(3, 3, 3, [shot([0, 0], [0, 150], 'green', { pinFt: 20 })]), card(4, 5, 6, [shot([0, 0], [0, 200], 'water', { result: 'water', penalty: 1 })])]) },
    { strokes: 0, round: round([card(1, 4, 5, [shot([0, 0], [0, 270], 'rough')]), card(3, 3, 4, [shot([0, 0], [0, 150], 'green', { pinFt: 12 })]), card(4, 5, 6, [shot([0, 0], [0, 280], 'fairway')])]) },
    { strokes: 1, round: round([card(1, 4, 6, [shot([0, 0], [0, 240], 'fairway', { result: 'tree' })]), card(3, 3, 4, [shot([0, 0], [0, 140], 'bunker')]), card(4, 5, 6, [shot([0, 0], [0, 230], 'fairway')])]) }
  ];
  const m = GG.matchOf(P, HP), h = m.holes;
  eq(h.map((x) => x.skin.to), [-1, 0, 2], 'skins: a tie on the 1st carries it, the 3rd goes to the one lowest score, the 4th to a net score');
  eq([h[1].skin.worth, h[2].skin.worth, m.carry], [2, 1, 0], 'the 3rd is worth two skins, with the one carried over');
  eq(h[2].strokes, [0, 0, 1], 'the third player’s stroke is on the hardest of the three holes (the 4th, its handicap 1)');
  eq([h[0].drive && h[0].drive.i, h[0].drive && Math.round(h[0].drive.v), h[1].drive, h[2].drive && h[2].drive.i], [0, 250, null, 1],
    'longest drive: in the fairway only (a tree on the way still counts), none on a par 3, none after the water');
  eq([h[1].pin && h[1].pin.i, h[1].pin && h[1].pin.v, h[0].pin], [1, 12, null], 'closest to the pin: the tee shot on the green nearest the pin, on par 3s only');
  eq(m.totals.map((t) => [t.gross, t.net, t.toPar, t.skins, t.pins, t.drives]), [[14, 14, 2, 2, 0, 1], [15, 15, 3, 0, 1, 1], [16, 15, 4, 1, 0, 0]], 'each player’s totals: strokes, net, to par, skins and contests');
  eq([m.bestDrive.i, Math.round(m.bestDrive.v), m.bestDrive.n, m.bestPin.i, m.bestPin.n, m.done], [1, 280, 4, 1, 3, true], 'the longest drive and the closest shot of the game');
  eq([GG.matchLeaders(m, 'stroke'), GG.matchLeaders(m, 'skins')], [[0], [0]], 'the leader: the fewest strokes, or the most skins');
  // a tie on the last hole: its skins go to nobody, and a tie at the top is a tie
  const tied = GG.matchOf([{ strokes: 0, round: round([card(1, 4, 4), card(3, 3, 3)]) }, { strokes: 0, round: round([card(1, 4, 4), card(3, 3, 3)]) }], HP);
  eq([tied.carry, tied.holes[1].skin.worth, GG.matchLeaders(tied, 'stroke'), GG.matchLeaders(tied, 'skins')], [2, 2, [0, 1], [0, 1]], 'ties all the way: two skins left over, and everyone leads');
  // only the holes everyone has finished count
  const part = [{ strokes: 0, round: round([card(1, 4, 4), card(3, 3, 3)]) }, { strokes: 0, round: round([card(1, 4, 5), Object.assign(card(3, 3, 2), { done: false, score: null })]) }];
  const pm = GG.matchOf(part, HP);
  eq([pm.holes.length, pm.done, pm.totals[0].gross, pm.totals[0].skins], [1, false, 4, 1], 'a hole still being played isn’t counted yet');
  // the honour, and the contests' rules
  eq([GG.honourOf([0, 1, 2], [5, 4, 4]), GG.honourOf([2, 0, 1], [4, 4, 4])], [[1, 2, 0], [2, 0, 1]], 'the honour: the lowest score on the last hole, a tie keeping the order played');
  eq([GG.pinOf(card(3, 3, 1, [shot([0, 0], [0, 150], 'holed', { result: 'holed' })])), GG.pinOf(card(3, 3, 4, [shot([0, 0], [0, 150], 'green', { pinFt: 9, penalty: 1 })])), GG.pinOf(card(1, 4, 4, [shot([0, 0], [0, 150], 'green', { pinFt: 9 })]))],
    [0, null, null], 'a hole in one is closest of all; a penalty or a longer hole has no closest to the pin');
  eq([GG.driveOf(card(1, 4, 4, [shot([0, 0], [0, 260], 'fairway', { result: 'ob', penalty: 1 })])), GG.driveOf(card(1, 4, 4, [shot([0, 0], [0, 260], 'bunker')])), Math.round(GG.driveOf(card(1, 4, 4, [shot([0, 0], [30, 40], 'green')])))],
    [null, null, 50], 'out of bounds or in the sand is no drive; one on a short par 4’s green is, measured over the ground');
  // the page: each turn plays that player's own clubs, bag and hand, and his data is only read
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const inRound = app.slice(app.indexOf('  function gmClubs() {'), app.indexOf('  // ----- The round -----'));
  ok(!/\bdata\.(clubs|equipment|sessions|yardageChart)\b/.test(inRound) && /gmD\(\)\.equipment/.test(inRound), 'everything a hole does uses the golfer whose turn it is (gmD), never the page’s player');
  ok(/function gmHand\(\) \{ if \(gm && gm\.who\) return gm\.who\.hand;/.test(app) && /saveJSON\(st && st\.tr \? mineKey\('targets'\) : st && st\.tg === 2 \? key\('online'\) : st && st\.tg \? TG_KEY : key\('game'\), st\)/.test(app), 'his hand is his own, and a game passing the phone round is saved as the phone’s, not one player’s (one on several phones is his, and so are his target games)');
  const tgData = app.slice(app.indexOf('  function tgData(id) {'), app.indexOf('  function tgHand(id)'));
  ok(tgData.length > 100 && !/saveJSON|saveLocal|setItem/.test(tgData), 'another player’s data is read from this phone, never written');
  ok(/if \(gm\.who && gm\.card\.par === 3 && !gm\.card\.shots\.length\) stroke\.pinFt = /.test(app), 'a par 3’s tee shot keeps how far from the pin it finished, in a game together only');
  ok(/with: m\.players\.filter\(\(q\) => q !== p\)\.map\(\(q\) => q\.name\)/.test(app) && /r\.with \? `\$\{[^}]*\} \$\{andList\(r\.with\)\}`/.test(app), 'each player’s rounds say who they played with');
  // which game shows: the results after a reload, both under way, the course loading, a round alone after one together
  const act = (name) => app.slice(app.indexOf(`    '${name}'(`), app.indexOf('\n    },', app.indexOf(`    '${name}'(`)));
  ok(/tgSave\(t, m\); m\.over = true; \}[\s\S]*?Object\.assign\(ui\.game, \{ card: false, tg: tgTag\(t\) \}\)/.test(act('tg-next')), 'the last hole’s results show even when the game started showing after a reload');
  ok(/if \(ui\.game\.tg == null && \(going \? 1 : 0\) \+ \(together \? 1 : 0\) \+ away\.length > 1\) ui\.game\.setup = true;/.test(app) && /\(ui\.game\.tg === true \|\| \(ui\.game\.tg == null && together\)\)/.test(app),
    'with more than one under way (a round alone, a game passing the phone, a game on several), the setup offers them all, each with its Carry on');
  ok(/gmLoadCourse\(el, m\.course, 'tg-continue'\)/.test(app) && /data-action="\$\{again \|\| 'gm-continue'\}">Try again/.test(app), 'a game together’s course that didn’t load tries again in the game together');
  ok(/Object\.assign\(ui\.game, \{ setup: false, card: false, dir: null, tg: false \}\);\n    gmScrollOnLoad/.test(app) && /'gm-new'\(\) \{ Object\.assign\(ui\.game, \{ setup: true, tg: null \}\)/.test(app),
    'a round alone started after a game together shows the round, not the game');
  ok(/Object\.assign\(ui\.game, \{ card: false, tg: false \}\);   \/\/ a finished round alone shows its summary/.test(act('gm-next')), 'a finished round alone shows its own summary');
  // the others' pages: out of their accounts, read whole only when they've changed, and fetched in a game too
  const fetchOf = app.slice(app.indexOf('  function tgFetch(id, done, every) {'), app.indexOf('  function tgFetchAll() {'));
  ok(/ask\.sha \? acct\.look\(id === MINE \? null : p\.uid\)/.test(fetchOf) && /now && now === ask\.sha \? false : fileGet\(p\)/.test(fetchOf) && /\.catch\(\(\) => \{ ask\.at = 0; return false; \}\)/.test(fetchOf),
    'another player’s page comes out of his account, whole only when it’s changed, and one that can’t be read leaves the copy this phone has');
  ok(/function renderTogether\(el, t, m\) \{\n    gmStop\(\);\n    tgFetchAll\(\);/.test(app) && /id="tgMissing"/.test(app), 'opening the page straight into a game fetches the other players’ newest files too');
  // strokes set by hand count for 18 holes and scale, with a way back
  ok(/tgByHand\(t, id\) \? Math\.round\(by\[id\] \* holes \/ 18\)/.test(app) && /\[id\]: Math\.min\(TG_MAX_STROKES, Math\.round\(next \* 18 \/ holes\)\)/.test(act('tg-str')),
    'strokes set by hand are kept for 18 holes, so a nine or one hole gets its share');
  // from the handicap indexes: the difference in course handicaps on the tees picked, from their
  // rating and slope where the course list has the USGA's (BK.playedHcp; the sums are in the rounds tests)
  ok(/function tgHcp\(idx, set, course\) \{\n    return idx === null \? null : BK\.playedHcp\(idx, bkTeeRate\(course\.id, set\.tee\), course\.holes, gmHolesOf\(set, course\)\);/.test(app) &&
    /ch = idx\.map\(\(v\) => tgHcp\(v, set, course\) \|\| 0\)/.test(app) && (app.match(/[=?] tgStrokes\(t, ids, set, course\)/g) || []).length === 4 && !/tgStrokes\(t, ids, holes/.test(app),
    'strokes from the indexes are the difference in course handicaps on the tees and holes picked, wherever they’re worked out');
  ok(/rated \? ` in course handicaps from the \$\{esc\(rated\.name\)\} tees \(the USGA’s rating \$\{rated\.rating\} and slope \$\{rated\.slope\}\)` : ''/.test(app),
    'and the setup says so where the tees have the USGA’s numbers');
  ok(/data-action="tg-str-reset"/.test(app) && /delete t\.last\.strokes18;/.test(act('tg-str-reset')), 'and there’s a way back to the handicap indexes');
}

section('Game: taking turns on every shot');
{
  // whose turn it is, from the cards on this screen, in the order they tee off. A card here: how far each shot left him (yds), a putt as 'p12'
  const card = (...left) => ({ shots: left.map((x) => (typeof x === 'string' ? { kind: 'putt', left: +x.slice(1) } : { kind: 'real', left: x })), done: false }), done = (...left) => Object.assign(card(...left), { done: true }), off = (c) => Object.assign(c, { off: true });
  const list = (...cards) => cards.map((c, i) => ({ id: 'abcd'[i], card: c, off: !!c.off })), turn = GG.turnOf;
  eq([turn(list(card(), card(), card())), turn(list(card(150), card(), card())), turn(list(card(150), card(90), card()))], [0, 1, 2], 'everybody tees off, in the order they were picked');
  eq([turn(list(card(150), card(182.4), card(90))), turn(list(card(150), card(182.4, 31), card(90))), turn(list(card(150, 4), card(182.4, 31), card(90)))], [1, 0, 2], 'then it’s whoever’s furthest from the hole');
  eq([turn(list(card(150), card(182.4, 170), card(90))), turn(list(card(150), card(182.4, 170, 160.1), card(90)))], [1, 1], 'the same one again, when he’s still the furthest');
  eq([turn(list(card(310), card(), card())), turn(list(card(341.2), card(200), card(190)))], [1, 0], 'one that goes out of bounds is hit again once the others have teed off');
  eq([turn(list(card(150, 6.7), card(182, 4.1), card(90))), turn(list(card(150, 6.7), card(182, 4.1), card(90, 9))), turn(list(card(150, 6.7, 'p2.3'), card(182, 4.1), card(90, 'p1.1')))], [2, 2, 1], 'on the green it goes the same way, putts too');
  eq([turn(list(card(150, 6.7, 'p0.4'), card(182, 4.1), card(90, 9))), turn(list(card(150, 6.7, 'p0.6'), card(182, 4.1), card(90, 9))), turn(list(card(150, 0.3), card(182, 4.1), card(90, 9)))], [0, 2, 2], 'but one who’s putted up to a tap-in finishes (not one who’s chipped it that close: he can mark it)');
  eq([turn(list(card(150, 120), card(120), card(90))), turn(list(card(120), card(120), card(90))), turn(list(card(90), card(120, 120), card(150, 120, 120)))], [1, 0, 1], 'level, it’s whoever’s hit the fewest, then the order');
  eq([turn(list(done(150, 5), card(140, 130, 90), card(190, 100))), turn(list(done(4), done(3), card(60)))], [2, 2], 'somebody who’s holed out is done, and the rest carry on');
  eq([turn(list(card(150), card(182), card(90)), 'c'), turn(list(card(), card(), card()), 'b')], [2, 1], 'somebody told to go goes, whoever’s turn it was');
  eq([turn(list(card(150), done(3)), 'b'), turn(list(card(150), card()), 'z'), turn(list(card(150), card()), null)], [0, 1, 1], 'unless he’s finished, or isn’t playing');
  eq([turn(list(done(3), done(4))), turn([]), turn(list(card(150, 60)))], [-1, -1, 0], 'nobody once the hole’s over; one player alone just plays on');
  // somebody who can't hit just now
  eq([turn(list(card(150), off(card(182)), card(90))), turn(list(off(card()), card(), card())), turn(list(off(card(150)), off(card(182)), card(90)))], [0, 1, 2], 'the others go on without one who can’t hit just now');
  eq([turn(list(done(4), off(card(182)), done(3))), turn(list(done(4), off(card(182)), off(card(190)))), turn(list(card(150), off(card(182)), card(90)), 'b')], [1, 2, 1], 'until they’re all in, or he’s told to go');
  eq([turn([{ id: 'a', card: { shots: [{ kind: 'putt' }], done: false } }, { id: 'b', card: card(90) }]), turn([{ id: 'a', card: { shots: [{ kind: 'real' }], done: false } }, { id: 'b', card: card(90) }])], [0, 1], 'and a game from before that was kept with each shot carries on');
  // a whole hole of it: everybody tees off in turn, nobody hits while somebody who can is farther away, and everybody gets there
  let state = 12345;
  const rnd = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  let fair = true, over = true, again = 0;
  for (let game = 0; game < 300; game++) {
    const l = list(...Array.from({ length: 2 + game % 3 }, () => card())), away = (i) => GG.farOf(l[i].card);
    let n = 0, last = -1;
    for (let i; (i = turn(l)) >= 0 && n < 200; n++) {
      const c = l[i].card, was = c.shots[c.shots.length - 1], far = away(i), up = l.filter((p) => !p.card.done && !p.off);
      if (was && was.kind === 'putt' && was.left < 0.57) { /* (a tap-in) */ } else if (up.length && (l[i].off || up.some((p) => GG.farOf(p.card) > far))) fair = false;
      if (!c.shots.length && l.slice(0, i).some((p) => !p.card.shots.length && !p.off)) fair = false;
      again += i === last && up.length > 1 ? 1 : 0;
      last = i;
      const from = Math.min(far, 400), putt = from <= 12, left = putt ? (rnd() < 0.5 ? 0 : from * rnd() * 0.3) : Math.round(from * (0.05 + rnd() * 0.9) * 10) / 10;
      c.shots.push({ kind: putt ? 'putt' : 'real', left });
      c.done = putt && left < 0.05;
      l.forEach((p) => { p.off = rnd() < 0.15 ? !p.off : p.off; });   // (people come and go)
    }
    if (!l.every((p) => p.card.done)) over = false;
  }
  ok(fair && over && again > 100, 'over 300 made-up holes everyone finishes, and it’s always the furthest away of whoever can hit', { fair, over, again });
  // the page
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const fn = (name) => { const a = app.indexOf(`  function ${name}(`), line = app.slice(a, app.indexOf('\n', a)); return /\}$/.test(line) && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length ? line : app.slice(a, app.indexOf('\n  }\n', a)); };
  const act = (name) => { const a = app.indexOf(`    '${name}'(`), line = app.slice(a, app.indexOf('\n', a)); return /\},?$/.test(line) ? line : app.slice(a, app.indexOf('\n    },', a)); };
  ok(/return m\.turns !== 'hole';/.test(fn('tgShots')) && /turns: t\.last && t\.last\.turns === 'hole' \? 'hole' : 'shot'/.test(fn('tgStart')), 'a shot each unless he picks a hole each');
  ok(/if \(m\) Object\.assign\(m, \{ up: null, off: .*filter\(\(id\) => id !== gm\.who\.id\) \}\);/.test(fn('gmCommit')) && /tgPut\(m, p\);/.test(act('tg-up')) && /m\.ready = m\.up = null; m\.off = \[\];/.test(act('tg-next')), 'somebody told to go has one shot, then it goes on as it was; and nobody sits out the next hole');
  // putting somebody else up: whoever's turn it was sits out until he's brought back, and bringing him back sits nobody else out
  const put = new Function('tgHere', 'tgShots', 'GM', `${fn('tgCurrent')}\n  }\n${fn('tgOff')}\n${fn('tgPut')}\n  }\nreturn { tgPut, tgCurrent };`)(() => true, () => true, GG);
  const m = { order: [0, 1, 2], hole: 0, up: null, players: ['a', 'b', 'c'].map((id, i) => ({ id, round: { cards: [card([150, 182, 90][i])] } })) }, now = () => put.tgCurrent(m).id, hit = (id) => { m.up = null; m.off = (m.off || []).filter((x) => x !== id); };
  const went = [now()];
  put.tgPut(m, m.players[0]); went.push(now(), m.off.join()); hit('a'); went.push(now());   // (b can't: a hits, and then it isn't b's)
  put.tgPut(m, m.players[2]); went.push(now(), m.off.join()); hit('c'); went.push(now());   // (nor can a)
  put.tgPut(m, m.players[1]); went.push(now(), m.off.join()); hit('b'); went.push(now());   // (b's back: c, whose turn it was, isn't left out)
  eq(went, ['b', 'a', 'b', 'a', 'c', 'b,a', 'c', 'b', 'a', 'b'], 'whoever can’t hit just now is left out until a tap on his name');
  ok(/if \(tgShots\(m\)\) return m\.order;/.test(fn('tgOrder')), 'they tee off in the same order all game');
  ok(/hit && gm\.big && tgPlaying\(m\)\.length > 1/.test(fn('gmNextUp')) && (app.match(/gmNewSpot\(true\);/g) || []).length === 2, 'on the big screen it says so when the same one goes again, so that nobody else hits');
  ok(/if \(gm\.next\) gm\.phase = 'pass';/.test(fn('gmNewSpot')) && /gm\.phase === 'pass'\) return;/.test(act('gm-pickup')), 'between turns the hole shows with everybody’s ball, and there’s nothing to swing or pick up');
  ok(/if \(gmOnward\(\)\) \{ smGo\(\); return smTheirs\(rd\); \}/.test(fn('smAhead')) && /return !gm\.tr && \(!!gmOnward\(\) \|\|/.test(fn('smAheadOn')), 'a ball hit between turns is the next player’s, on the big screen or off it (at targets there’s nothing between turns: the next target’s up as soon as a ball’s down)');
  ok(/if \(m\) m\.up = u\.who;/.test(fn('smBack')) && /q\.id === u\.who/.test(fn('smBackTo')), 'and one taken back is whoever hit it’s to hit again, even after the turn’s moved on');
  // the setup: just him until he taps somebody, for the day, and by whoever's signed in
  ok(/l\.day === todayISO\(\) && l\.by === tgBy\(\)/.test(fn('tgToday')) && /players: now \? l\.players : \[playerId\], how: now && l\.how === 'own' \? 'own' : 'one'/.test(fn('tgToday')), 'it’s just him, on this screen, until he taps somebody, and his picks are for the day');
  ok(/gmRoundKeep\(p\.id, RC\.keep\(p\.round, /.test(fn('tgKeep')) && /if \(!RC \|\| !r \|\| !canChange\(id\)\) return false;/.test(fn('gmRoundKeep')) && /at = LS \+ '\.' \+ id \+ '\.local', L = open \? local : loadLocal\(at\)/.test(fn('gmRoundKeep')),
    'each one’s round goes on his own page, when it’s one this phone can change, and on nobody else’s');
  ok(/const won = m\.players\.length < 2 \? \[\] : /.test(fn('tgSave')), 'one of the others alone is in the games on this phone, with nobody the winner');
  ok(/const calm = onlyDiffers\(saved, bundle, 'game_rounds'\);/.test(app) && /if \(calm\) \{ data = merge\(\); gmPastDraw\(\); gmRecDraw\(\); \} else refreshWhenFree\(\);/.test(app),
    'a round going up doesn’t draw the page again under somebody who’s over a ball in the next one');
  ok(!/\b(draw|fade|slice|hook|curv)/i.test([fn('smPassHtml'), fn('smWhoHtml'), fn('gmTurnHtml'), fn('tgUpSay')].join().replace(/gm(Draw|FT)\w*/g, '')), 'and nothing between turns says a word about anybody’s shape');
  ok(/smCanBack\(\)/.test(fn('smPassHtml')) && !/sm-stay/.test(fn('smPassHtml')), 'between turns there’s no waiting to ask for: the next ball is the next player’s whenever it’s hit');
}

section('Game: hitting real balls');
{
  // his own numbers lead; what the hole did to them comes after
  const hit = { carry_yds: 178.4, total_yds: 186 }, at = (carry, result) => ({ carry, result: result || 'ok' });
  eq(GG.hereSays(hit, at(180.2), 'tee', -1.67, 1), 'Here it carried 180, 5 ft downhill.', 'a ball that flew farther downhill says so');
  eq(GG.hereSays(hit, at(170.4), 'fairway', 4.2, 1), 'Here it carried 170, 13 ft uphill.', 'and one that came up shorter uphill');
  eq(GG.hereSays(hit, at(160.6), 'rough', 0.2, 1), 'Here it carried 161, from the rough.', 'from the rough, with no hill to speak of');
  eq(GG.hereSays(hit, at(196), 'bunker', -2, 1.07), 'Here it carried 196, from the sand, 6 ft downhill, in the thin air.', 'and everything at once');
  eq(GG.hereSays(hit, at(190.9), 'fairway', 0, 1.07), 'Here it carried 191, in the thin air.', 'up a mountain');
  eq([at(179.4), at(177), at(178.4)].map((r) => GG.hereSays(hit, r, 'fairway', -3, 1)), ['', '', ''], 'a yard either way isn’t worth a word');
  eq(GG.hereSays(hit, at(90, 'tree'), 'fairway', 0, 1), '', 'a ball a tree stopped is told by the tree');
  // the putts counted for him: a launch monitor doesn't see them
  eq([1, 8, 8.1, 25, 40, 40.1, 90].map(GG.autoPutts), [1, 1, 2, 2, 2, 3, 3], 'one putt within 8 ft, two within 40, three from farther');
  let bad = 0;
  for (let ft = 1; ft <= 120; ft += 0.7) {
    for (const r of [0, 0.31, 0.5, 0.99]) {
      let d = ft, n = GG.autoPutts(ft), k = 0;
      for (; k < 5; k++) {
        const p = GG.autoPutt(d, n - k, () => r);
        if (p.holed) { k++; break; }
        const left = Math.hypot(d - p.along, p.side);
        if (!(p.along > 0 && p.along < d && left < d && left <= 8.01)) bad++;
        d = left;
      }
      if (k !== n) bad++;
    }
  }
  eq(bad, 0, 'and each one stops short of the hole, nearer than the last, until the last goes in');
  // the hole from above with the controls over its foot: everything he needs to see is above them
  const FLT = require('../js/flight.js'), pts = [{ x: 0, z: 0 }, { x: 20, z: 180 }, { x: -25, z: 90 }];
  for (const [w, h, top, bottom] of [[390, 640, 90, 0], [390, 844, 100, 300], [1280, 800, 60, 190]]) {
    const cam = FLT.fitTop(pts, w, h, 0.1, 0.08, top, bottom), at2 = pts.map((p) => FLT.project(cam, p.x, 0, p.z));
    ok(at2.every((p) => p && p.x > 0 && p.x < w && p.y > top && p.y < h - bottom), `the hole from above fits a ${w} × ${h} picture between its top ${top} px and the ${bottom} px of controls`, at2);
  }
}
