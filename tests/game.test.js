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
