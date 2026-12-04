// Tests for the Game tab. Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const { eq, ok, section, C } = global.T;

section('game');

const fs = require('fs'), path = require('path');
const GG = require('../js/game.js');
const gload = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
// As in core.test.js, the sessions through Nov 25, 2026, so new range sessions don't move the answers.
const gameSess = (d) => d.sessions.filter((s) => (s.date || '') <= '2026-11-25');

section('Game: each club plans with how far it usually goes');
{
  const dad = gload('dad_golf_data.json'), m2 = gload('matthew_golf_data.json');
  const pools = GG.playPools(gameSess(dad), dad.equipment, null, (l) => C.recentSessions(l));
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
  const chart = GG.playPools(gameSess(m2), m2.equipment, C.yardageChart(m2.yardage_chart), (l) => C.recentSessions(l));
  ok(Object.keys(chart).filter((c) => chart[c].chart).every((c) => chart[c].typical === chart[c].full && chart[c].typCarry === chart[c].carry),
    'a yardage chart’s club plans with the chart’s numbers');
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
  // a straight shot: on the line through the aim, at its total; one 30 ft right finishes right, more so as it rolls on
  const st = GG.planShots(H1, one(150, 158, 0), mid), s0 = st.shots[0], l0 = local(H1, s0, st.heading);
  ok(Math.abs(l0.a - 158) < 0.5 && Math.abs(l0.s) < 0.1 && Math.abs(local(H1, s0.land, st.heading).a - 150) < 0.5, `a straight shot lands at its carry (150) and finishes at its total (${l0.a.toFixed(1)}) on the line`);
  const rt = GG.planShots(H1, one(150, 158, 30), mid), l1 = local(H1, rt.shots[0], rt.heading);
  ok(Math.abs(local(H1, rt.shots[0].land, rt.heading).s - 10) < 0.1 && Math.abs(l1.s - 10 * 158 / 150) < 0.1, `30 ft right: 10 yds right where it lands, ${l1.s.toFixed(1)} where it finishes`);
  // water and sand stop it
  const H18 = GG.buildHole(level, 18, 'white'), wet = GG.planShots(H18, one(80, 88, 0), GG.planAim(H18, 80, 0)).shots[0];
  ok(wet.lie === 'water' && GG.dist(wet, wet.land) < 1e-9, 'the 18th’s drive carries the water: 80 yds lands in it and stays there');
  const H2 = GG.buildHole(level, 2, 'white'), sand = GG.planShots(H2, one(200, 230, -75, 'Driver'), GG.planAim(H2, 200, 0)).shots[0];
  ok(GG.lieAt(H2, sand.land.x, sand.land.z) === 'rough' && sand.lie === 'bunker' && GG.dist(H2.start, sand) < 225, 'one that lands in the rough and rolls into a bunker stops in it, short of its total');
  // the counts, his mis-hits, shots it can't place and a club that plays the yardage chart
  const dad = gload('dad_golf_data.json'), m2 = gload('matthew_golf_data.json');
  const pools = GG.playPools(gameSess(dad), dad.equipment, null, (l) => C.recentSessions(l)), hy = pools['5hy'];
  const H1r = GG.buildHole(HP, 1, 'white'), r = GG.planShots(H1r, hy, GG.planAim(H1r, GG.planYds(hy), 0));
  const tally = Object.keys(r.counts).reduce((x, k) => x + r.counts[k], 0), placeable = hy.ranked.concat(hy.mis).filter((x) => C.isNum(x.offline_ft)).length;
  ok(tally === r.n && r.n === placeable && r.n + r.noSide === hy.ranked.length + hy.mis.length && r.shots.filter((x) => x.mis).length === hy.mis.filter((x) => C.isNum(x.offline_ft)).length,
    `Dad’s 5 hybrid off the 1st: all ${r.n} of his shots placed (solid and mis-hit), and the counts add up`);
  eq(r.trouble, GG.PLAN_TROUBLE.reduce((x, k) => x + (r.counts[k] || 0), 0), 'trouble: the sand, the trees, the water and out of bounds');
  const noSide = GG.planShots(H1, one(150, 158, null), mid);
  eq([noSide.n, noSide.noSide], [0, 1], 'a shot without a left-right number can’t be placed');
  const chart = GG.playPools(gameSess(m2), m2.equipment, C.yardageChart(m2.yardage_chart), (l) => C.recentSessions(l));
  const dr = GG.planShots(H1, chart.Driver, mid);
  eq([chart.Driver.chart, dr.n, dr.noSide], [true, 0, 0], 'a club that plays the yardage chart has no real shots to lay on the hole');
  // up a mountain the ball carries farther
  const EW = CO.get('edgewood-tahoe'), Hew = GG.buildHole(Object.assign({}, EW, { id: 'edgewood-level', elev: null }), 1, 'white');
  const thin = GG.planShots(Hew, one(150, 158, 0), GG.planAim(Hew, 160, 0));
  ok(Math.abs(local(Hew, thin.shots[0], thin.heading).a - 158 * Hew.air) < 0.5, `at Edgewood the same shot finishes ${(158 * Hew.air).toFixed(1)} yds out, in the thin air`);
  // the page: the planner credits the map, and draws once the setup is up
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/class="card gp">[\s\S]*?\$\{GM_MAP_CREDIT\}/.test(app) && /gmSetupHtml\(st, pools, round\); gpMount\(\);/.test(app) && /gmResize\(\); gpResize\(\);/.test(app),
    'the planner credits OpenStreetMap and USGS like every map, and draws once the setup page is up (and again on a resize)');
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
  ok(/function gmHand\(\) \{ if \(gm && gm\.who\) return gm\.who\.hand;/.test(app) && /saveJSON\(st && st\.tg \? TG_KEY : key\('game'\), st\)/.test(app), 'his hand is his own, and a game together is saved as the phone’s, not one player’s');
  const tgData = app.slice(app.indexOf('  function tgData(id) {'), app.indexOf('  function tgHand(id)'));
  ok(tgData.length > 100 && !/saveJSON|saveLocal|setItem/.test(tgData), 'another player’s data is read from this phone, never written');
  ok(/if \(gm\.who && gm\.card\.par === 3 && !gm\.card\.shots\.length\) stroke\.pinFt = /.test(app), 'a par 3’s tee shot keeps how far from the pin it finished, in a game together only');
  ok(/with: m\.players\.filter\(\(q\) => q !== p\)\.map\(\(q\) => q\.name\)/.test(app) && /' · with ' \+ andList\(w\)/.test(app), 'each player’s rounds say who they played with');
}
