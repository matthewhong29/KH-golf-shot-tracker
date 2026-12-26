// Run with: node tests/core.test.js   (no dependencies)
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');

const fileText = fs.readFileSync(path.join(__dirname, '..', 'data', 'dad_golf_data.json'), 'utf8');
const fileData = JSON.parse(fileText);
// The tests check numbers worked out by hand from Dad's first two sessions (Aug 2026 and
// Nov 1), with no goals. Pinning to those keeps them passing as new range sessions and
// goals are added to the real file; scripts/check-data.js checks the file itself.
const FIXTURE_SESSIONS = ['2026-08-rapsodo', '2026-11-01-toptracer'];
const data = Object.assign({}, fileData, { personal_goals: [], sessions: fileData.sessions.filter((s) => FIXTURE_SESSIONS.indexOf(s.id) >= 0) });

let passed = 0, failed = 0;
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; return; }
  failed++;
  console.error(`  ✗ ${msg}\n      expected ${e}\n      actual   ${a}`);
}
function ok(cond, msg) { eq(!!cond, true, msg); }
function section(name) { console.log(name); }

const aug = data.sessions.find((s) => s.id === '2026-08-rapsodo');
const nov = data.sessions.find((s) => s.id === '2026-11-01-toptracer');

// ---------------------------------------------------------------------------
section('Expected averages from the brief (shots 001–036; unchanged in the full session)');
// Club: shots, carry avg (range), total, ball speed, launch, apex, landing, curve, offline
const EXPECTED = {
  PW: [9, '83.4', '69–96', '85.7', '71.8', '34.1', '62.1', '47.7', '5.0 R', '1.9 L'],
  '9i': [15, '100.7', '87–118', '102.8', '81.5', '31.7', '72.7', '47.7', '3.4 R', '7.2 R'],
  '7i': [8, '114.5', '100–128', '117.6', '88.8', '26.0', '70.9', '44.1', '9.4 R', '13.8 R'],
  '5hy': [4, '141.0', '131–152', '147.2', '101.8', '20.8', '71.2', '40.0', '27.0 R', '85.0 R'],
};
const AVG_KEYS = ['total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'curve_ft', 'offline_ft'];
const nov36 = Object.assign({}, nov, { shots: nov.shots.slice(0, 36) });
const byClub36 = C.clubData([nov36]);
const byClub = C.clubData([nov]);
eq(C.sessionShots(nov).length, 48, 'Nov 1 has 48 shots');
eq(C.sortClubs(Object.keys(byClub36)), ['PW', '9i', '7i', '5hy'], 'shots 001–036: four clubs');
eq(C.sortClubs(Object.keys(byClub)), ['SW', 'PW', '9i', '7i', '5hy', '5w'], 'full session: clubs sorted short to long');
for (const [label, entries] of [['001–036', byClub36], ['full session', byClub]]) {
  for (const club of Object.keys(EXPECTED)) {
    const [shots, carryAvg, carryRange, ...rest] = EXPECTED[club];
    const e = entries[club];
    eq([e.shots.length, e.solid.length, e.mis.length], [shots, shots, 0], `${label} ${club}: shots, all solid`);
    const carry = C.metricStat(e, 'carry_yds');
    eq(C.fmtAvg('carry_yds', carry.avg), carryAvg, `${label} ${club} carry avg`);
    eq(C.fmtRange(carry.min, carry.max), carryRange, `${label} ${club} carry range`);
    AVG_KEYS.forEach((key, i) => {
      const st = C.metricStat(e, key);
      eq(C.fmtAvg(key, st.avg), rest[i], `${label} ${club} ${key} avg`);
      eq(st.n, shots, `${label} ${club} ${key} n`);
      // Ranges for the other metrics, checked against an independent min/max of the raw data.
      const vals = e.shots.map((s) => s[key]);
      eq(C.fmtRange(st.min, st.max, C.METRIC[key].dir), C.fmtRange(Math.min(...vals), Math.max(...vals), C.METRIC[key].dir), `${label} ${club} ${key} range`);
    });
  }
}
eq(C.fmtRange(-31, 54, true), '31 L – 54 R', 'directional range format');

section('Second screenshot: SW, and the 5w without its mis-hits (solid shots 040–041)');
const EXPECTED_NEW = {
  SW: { n: 7, total: 7, carry_yds: ['67.7', '54–88'], total_yds: ['70.3', '56–95'], ball_speed_mph: ['63.7', '55–77'], launch_deg: ['40.0', '22–51'],
    apex_ft: ['54.7', '40–66'], landing_deg: ['50.0', '37–58'], curve_ft: ['10.4 R', '2 L – 26 R'], offline_ft: ['9.7 R', '17 L – 37 R'] },
  '5w': { n: 2, total: 5, carry_yds: ['137.0', '136–138'], total_yds: ['153.5', '150–157'], ball_speed_mph: ['107.0', '106–108'], launch_deg: ['10.0', '9–11'],
    apex_ft: ['38.0', '35–41'], landing_deg: ['28.0', '26–30'], curve_ft: ['35.5 R', '24 R – 47 R'], offline_ft: ['48.5 R', '21 R – 76 R'] },
};
for (const club of Object.keys(EXPECTED_NEW)) {
  const exp = EXPECTED_NEW[club];
  eq([byClub[club].shots.length, byClub[club].solid.length], [exp.total, exp.n], `${club}: ${exp.n} solid of ${exp.total}`);
  for (const key of Object.keys(exp)) {
    if (key === 'n' || key === 'total') continue;
    const st = C.metricStat(byClub[club], key);
    eq([C.fmtAvg(key, st.avg), C.fmtRange(st.min, st.max, C.METRIC[key].dir), st.n, st.of], exp[key].concat([exp.n, exp.n]), `${club} ${key} avg, range, n of N`);
  }
}
eq(byClub['5w'].mis.map((s) => s.id), ['2026-11-01-037', '2026-11-01-038', '2026-11-01-039'], '5w mis-hits kept for the charts');
eq([C.solidPct(byClub['5w']), C.solidPct(byClub.PW)], [40, 100], 'solid contact % by club');
eq(C.fmtSigned(C.metricStat(byClub['5w'], 'carry_yds').avg - C.metricStat(byClub['5hy'], 'carry_yds').avg, 1), '−4.0', 'gap 5hy → 5w');

section('Partial and missing metrics');
const hang = C.metricStat(byClub.PW, 'hang_time_s');
eq([hang.n, hang.of, C.fmtNum(hang.avg, 1), C.fmtRange(hang.min, hang.max)], [3, 9, '4.7', '4.3–5.1'], 'PW hang time uses the 3 shots that have it');
eq(C.metricStat(byClub['9i'], 'hang_time_s'), null, '9i hang time: no data -> null');
eq(C.metricStat(byClub.PW, 'club_speed_mph'), null, 'Toptracer has no club speed');
eq(C.metricStat(byClub.PW, 'spin_rpm'), null, 'Toptracer has no spin');
eq(C.metricStat(byClub.PW, 'smash_factor'), null, 'no smash without club speed');
eq(C.metricValue({ ball_speed_mph: 100, club_speed_mph: 80 }, 'smash_factor'), 1.25, 'smash derived from ball / club speed');
eq(C.metricValue({ ball_speed_mph: 100, club_speed_mph: null }, 'smash_factor'), null, 'smash null without club speed');
eq(C.summarize([], 'carry_yds').n, 0, 'empty summary');
eq(C.summarize([{ carry_yds: null }, {}], 'carry_yds'), { n: 0, of: 2, avg: null, min: null, max: null, sd: null, values: [] }, 'all-null summary');

section('Summary-only session (Aug Rapsodo)');
const augData = C.clubData([aug]);
eq(Object.keys(augData), ['PW'], 'Aug has PW only');
eq(augData.PW.shots.length, 0, 'Aug has no shots');
const augCarry = C.metricStat(augData.PW, 'carry_yds');
eq([augCarry.summaryOnly, augCarry.avg, C.fmtRange(augCarry.min, augCarry.max)], [true, null, '9–95'], 'Aug carry range');
eq(C.fmtRange(C.metricStat(augData.PW, 'launch_deg').min, C.metricStat(augData.PW, 'launch_deg').max), '1.7–32.4', 'Aug launch range');
eq(C.fmtRange(C.metricStat(augData.PW, 'club_speed_mph').min, C.metricStat(augData.PW, 'club_speed_mph').max), '60–67', 'Aug club speed range');
eq(C.solidPct(augData.PW), null, 'Aug solid contact % is unknown');
ok(C.isSummaryOnly(aug) && !C.isSummaryOnly(nov), 'isSummaryOnly');

section('Rounding & formatting');
eq(C.roundHalfEven(147.25, 1), 147.2, '147.25 -> 147.2 (half to even)');
eq(C.roundHalfEven(71.25, 1), 71.2, '71.25 -> 71.2');
eq(C.roundHalfEven(88.75, 1), 88.8, '88.75 -> 88.8');
eq(C.roundHalfEven(13.75, 1), 13.8, '13.75 -> 13.8');
eq(C.roundHalfEven(-71.25, 1), -71.2, '-71.25 -> -71.2');
eq(C.roundHalfEven(2.5, 0), 2, '2.5 -> 2');
eq(C.roundHalfEven(3.5, 0), 4, '3.5 -> 4');
eq(C.roundHalfEven(-0.04, 1), 0, 'no negative zero');
eq(C.fmtDir(-1.8889, 1), '1.9 L', 'fmtDir left');
eq(C.fmtDir(0.01, 1), '0.0', 'fmtDir zero');
eq(C.fmtSigned(60), '+60', 'signed +');
eq(C.fmtSigned(-1.25, 1), '−1.2', 'signed − with half-even');
eq(C.fmtDate('2026-08-09'), 'Aug 9, 2026', 'date');
eq(C.fmtNum(null, 1), '—', 'missing number dash');

section('Clubs');
const CLUBS = { '7 Iron': '7i', '7-iron': '7i', '9i': '9i', '5 Hybrid': '5hy', '5H': '5hy', '5hy': '5hy', 'Pitching Wedge': 'PW',
  pw: 'PW', '3 Wood': '3w', '3w': '3w', driver: 'Driver', 'Sand Wedge': 'SW', '56° wedge': '56°', Putter: null, '5R': null, '15': null };
for (const [k, v] of Object.entries(CLUBS)) eq(C.normClub(k), v, `normClub(${k})`);
eq(C.sortClubs(['5hy', 'PW', '7i', '9i', 'Driver', '3w', '5i', 'SW']), ['SW', 'PW', '9i', '7i', '5i', '5hy', '3w', 'Driver'], 'sortClubs');

section('Mis-hits & highlights');
eq(C.mishits(C.sessionShots(nov)).map((m) => m.shot.id), ['2026-11-01-037', '2026-11-01-038', '2026-11-01-039'], 'mis-hits on Nov 1: exactly the three topped 5w shots');
eq(C.sessionMishits(data.sessions).size, 3, 'mis-hits across all sessions');
eq(['5hy', '4hy', '5w', '3w', 'Driver', '7i', '4i', 'PW', 'SW'].map((c) => Math.round(C.launchFloor(c) * 10) / 10), [9, 8.4, 7.2, 6.6, 8.4, 11.4, 10, 15.6, 20.4],
  'launch floor: 5° woods/hybrids/driver and 10° irons/wedges, or 60% of the low end of the club’s usual launch window, whichever is higher');
eq(C.mishits([{ club: '5hy', carry_yds: 138, launch_deg: 9 }, { club: '5hy', carry_yds: 140, launch_deg: 18 }]).length, 0, 'a 9° hybrid shot is not a mis-hit');
eq(C.quantile([21, 26, 68, 136, 138], 0.75), 136, '5w upper quartile');
eq(C.quantile([54, 55, 63, 64, 70, 80, 88], 0.75), 75, 'SW upper quartile (interpolated)');
eq(C.median([21, 26, 68, 136, 138]), 68, 'median (why it was replaced: 60% of 68 misses the 68-yd top)');
const fake = [{ club: 'PW', carry_yds: 85, launch_deg: 30 }, { club: 'PW', carry_yds: 88, launch_deg: 31 }, { club: 'PW', carry_yds: 20, launch_deg: 28 }, { club: 'PW', carry_yds: 70, launch_deg: 4 }];
eq(C.mishits(fake).map((m) => m.reasons.join('+')), ['short carry', 'low launch'], 'mis-hit rules');
eq(C.mishits(fake).map(C.misKind), ['fat', 'thin'], 'named by what happened: a short carry at a normal height is fat, a low launch thin');
eq([C.mishits([{ club: 'Driver', carry_yds: 200, launch_deg: 9 }]).length, C.mishits([{ club: 'Driver', carry_yds: 150, launch_deg: 6 }]).length], [0, 1], 'a driver at 9° is fine, at 6° it came off thin');
// The real shots that launched far too low for the club but ran a long way: thin, not solid.
const allShots = data.sessions.concat(fileData.sessions).reduce((a, x) => a.concat(C.sessionShots(x)), []);
const thinIds = ['2026-11-10-toptracer-064', '2026-11-12-toptracer-042', '2026-11-22-toptracer-006'];
eq(fileData.sessions.filter((x) => C.sessionShots(x).length).reduce((a, x) => a.concat(C.mishits(C.sessionShots(x)).map((m) => m.shot.id)), []).filter((id) => thinIds.includes(id)), thinIds,
  'Dad’s 8° and 7° hybrids and his 11° pitching wedge count as thin');
ok(allShots.length > 0, 'shots to check');
const hlNov = C.buildHighlights([nov], aug).map((h) => h.text);
eq(hlNov, [
  '48 shots with 6 clubs (SW, PW, 9i, 7i, 5hy, 5w).',
  'Solid contact: 45 of 48 shots (94%).',
  '3 likely mis-hits, all with the 5w (2 thin or topped, launch as low as 2°; 1 fat or mis-struck, carry as short as 26 yds at a normal height).',
  'Average miss: SW 3.2 R · PW 0.6 L · 9i 2.4 R · 7i 4.6 R · 5hy 28.3 R · 5w 16.2 R yds. Mis-hits are left out.',
  'Best run: 6 solid shots in a row within 10 yds of the line (12:56–13:00).',
  'Needs work: SW (carry varies a lot, 54 to 88 yds), 9i (only 7 of 15 finished within 10 yds of the line, missing both ways), 5hy (misses about 28 yds right on average), 5w (3 of 5 shots were mis-hits).',
  'Since Aug 9, 2026 (baseline, on Rapsodo): PW shortest carry 9 → 69 yds, lowest launch 1.7° → 26°.',
], 'Nov 1 highlights');
// The first 36 shots alone (the brief's original data) still give the clean-contact line and the rightward trend.
eq(C.buildHighlights([nov36], aug).map((h) => h.text).slice(1, 4), [
  'Solid contact: 36 of 36 shots (100%).',
  'No likely mis-hits, lowest launch 18° (9i, 5hy).',
  'Average miss: PW 0.6 L · 9i 2.4 R · 7i 4.6 R · 5hy 28.3 R yds. The miss moves farther right as the clubs get longer.',
], 'first 36 shots: clean contact and rightward miss trend');
eq(C.buildHighlights([{ id: 'x', shots: [{ club: 'SW', carry_yds: 70, launch_deg: 40 }, { club: 'SW', carry_yds: 72, launch_deg: 41 }, { club: 'SW', carry_yds: 20, launch_deg: 30 }, { club: '5w', carry_yds: 140, launch_deg: 10 }, { club: '5w', carry_yds: 60, launch_deg: 3 }] }], null)[2].text,
  '2 likely mis-hits: SW ×1, 5w ×1 (1 thin or topped, launch as low as 3°; 1 fat or mis-struck, carry as short as 20 yds at a normal height).', 'contact text across clubs, by what happened');
// Nov 22: the miss only moves right with the hybrid (PW 1.1 L, 9i 0.3 L, 7i 1.3 R are the same within a yard), so no trend is claimed.
ok(!/moves farther/.test(C.buildHighlights([fileData.sessions.find((x) => x.id === '2026-11-22-toptracer')], null).map((h) => h.text).join(' ')), 'no miss trend from differences of a yard');
eq(C.buildHighlights([aug], aug).map((h) => h.text), [
  'Ranges only; individual shots weren’t recorded.',
  'Likely mis-hits among them: PW launch as low as 1.7°, carry as short as 9 yds.',
  'This is the baseline session that progress is measured from.',
], 'Aug highlights');
eq(C.buildHighlights([], null), [], 'no sessions -> no highlights');
// A club whose shots were all mis-hits: no numbers, nothing breaks.
const allMis = { id: 'am', date: '2026-12-01', shots: [
  { id: 'a1', club: '7i', carry_yds: 60, launch_deg: 4, offline_ft: 10 }, { id: 'a2', club: '7i', carry_yds: 62, launch_deg: 5, offline_ft: -5 },
  { id: 'a3', club: 'PW', carry_yds: 80, launch_deg: 30, offline_ft: 0 }] };
const am = C.clubData([allMis]);
const amSt = C.metricStat(am['7i'], 'carry_yds');
eq([amSt.allMis, amSt.total, amSt.avg, amSt.min, am['7i'].solid.length, C.solidPct(am['7i'])], [true, 2, null, null, 0, 0], 'a club whose shots were all mis-hits');
eq(C.metricStat(am['7i'], 'spin_rpm'), null, 'all-mis club: a metric no shot has stays null');
eq(C.buildHighlights([allMis], null).map((h) => h.text), [
  '3 shots with 2 clubs (PW, 7i).',
  'Solid contact: 1 of 3 shots (33%).',
  '2 likely thin or topped shots, all with the 7i (launch as low as 4°, carry as short as 60 yds).',
  'Needs work: 7i (2 of 2 shots were mis-hits).',
], 'highlights with an all-mis club');
eq(C.progressFor([allMis], '7i', null).rows.length, 1, 'progress still lists an all-mis club');

section('Outliers: far off the usual carry, still solid contact');
const ol = (carries, club, extra) => carries.map((c, i) => Object.assign({ id: 'o' + i, club: club || '7i', carry_yds: c, launch_deg: 20, offline_ft: 0 }, extra ? extra(c) : {}));
const olShots = ol([118, 120, 121, 119, 122, 120, 117, 123, 90, 150]);
eq(C.outliers(olShots).map((o) => [o.shot.carry_yds, o.side, o.usual]), [[90, 'short', 120], [150, 'long', 120]], 'a far-short and a far-long shot are outliers');
eq(C.outliers(ol([58, 61, 63, 66, 77, 77, 78, 82, 89, 92, 93, 94, 98, 102], 'PW')).length, 0, 'a wide spread has no outliers: the yardstick grows with it');
eq(C.outliers(ol([100, 100, 100, 101, 100, 110])).length, 0, 'tight group: 10% long is not an outlier (MAD floor)');
eq(C.outliers(ol([100, 100, 100, 101, 100, 117])).map((o) => o.shot.carry_yds), [117], 'tight group: 17% long is');
eq(C.outliers(ol([120, 121, 119, 90])).length, 0, 'needs 5 solid shots');
eq(C.outliers(ol([118, 120, 150, 119]).concat([{ id: 'm', club: '7i', carry_yds: 40, launch_deg: 4 }])).length, 0,
  'a mis-hit is never an outlier, and only solid shots count toward the 5');
eq(C.outliers(C.sessionShots(nov)).length, 0, 'Nov 1: no outliers, so the numbers above are unchanged');
const olSession = { id: 'ol', date: '2026-12-02', shots: olShots };
const olE = C.clubData([olSession])['7i'];
eq([olE.shots.length, olE.solid.length, olE.outliers.length, olE.mis.length, C.solidCount(olE), C.solidPct(olE)], [10, 8, 2, 0, 10, 100],
  'outliers stay out of the numbers but count as solid contact');
eq([C.metricStat(olE, 'carry_yds').avg, C.metricStat(olE, 'carry_yds').min, C.metricStat(olE, 'carry_yds').max], [120, 117, 123], 'average and range leave outliers out');
const olG = C.clubGoals(olE, '7i', null);
const olGoal = (id) => olG.goals.find((g) => g.id === id);
eq([olGoal('contact').n, olGoal('contact').of, olGoal('contact').met, olGoal('carry').of, olGoal('line').of], [10, 10, true, 10, 10],
  'goals: outliers count as solid, and in the carry-zone and on-line counts');
const olFast = C.clubData([{ id: 'f', shots: ol([118, 120, 121, 119, 122, 120, 117, 123, 150], '7i', (c) => ({ ball_speed_mph: c === 150 ? 105 : 88 + (c - 117) })) }])['7i'];
eq(C.strikeReference(olFast, '7i', null).metrics.carry_yds.max, 150, 'a long shot struck as fast as his best isn’t an outlier: it counts in the pure strike');
ok(C.outliers(olShots).some((o) => o.shot.carry_yds === 150), 'a long shot at an ordinary ball speed is still an outlier');
eq(C.buildHighlights([olSession], null).map((h) => h.text).slice(1, 4), [
  'Solid contact: 10 of 10 shots (100%).',
  'No likely mis-hits, lowest launch 20° (7i).',
  '2 outliers, far off the usual carry: 7i 90 and 150 yds (usually 120). They’re left out of the numbers but still count as solid contact.',
], 'highlights list the outliers');
eq(C.sessionCallout('carry', [olSession]).text, 'Typical carry: 7i 120 yds. Outliers are left out.', 'callout says outliers are left out');
eq(C.sessionCallout('mishits', [olSession]).text, 'No likely mis-hits in 10 shots.', 'outliers are not mis-hits');

section('Needs work and per-club goals');
const novE = C.clubData([nov]);
eq(C.sortClubs(Object.keys(novE)).map((c) => [c, C.needsWork(novE[c]).map((f) => f.kind)]),
  [['SW', ['distance']], ['PW', []], ['9i', ['direction']], ['7i', []], ['5hy', ['direction']], ['5w', ['contact']]], 'needs-work flags on Nov 1: the 9i misses both ways; 2 solid 5w shots are too few for a miss pattern');
eq(C.needsWork(novE['9i'])[0].text, 'only 7 of 15 finished within 10 yds of the line, missing both ways', '9i: a two-way miss');
eq(C.needsWork(novE['5hy'])[0].text, 'misses about 28 yds right on average', '5hy direction text');
eq(C.needsWork(novE['5w']).map((f) => f.key), ['solid_pct'], '5w flags point at solid contact');
eq(C.needsWork(novE['9i']).map((f) => f.key), ['offline_spread'], 'a two-way miss points at the spread, not the average offline');
{
  // goals judged on fewer than 3 shots aren't judged: "too few", never "on target"
  const two = C.clubData([{ id: 'g2', date: '2026-11-30', shots: [
    { id: 'g2-1', club: '8i', carry_yds: 140, total_yds: 146, ball_speed_mph: 105, launch_deg: 19, offline_ft: 6 },
    { id: 'g2-2', club: '8i', carry_yds: 141, total_yds: 147, ball_speed_mph: 106, launch_deg: 19, offline_ft: -3 }] }])['8i'];
  const G2 = C.clubGoals(two, '8i', null);
  ok(G2.goals.length && G2.goals.every((g) => g.few && !g.met), 'two shots: every goal is too few to judge, and none shows as met');
  eq(G2.focus.text, 'Too few shots with this club to judge yet: hit at least 3.', 'the focus asks for a few more shots');
  const three = C.clubData([{ id: 'g3', date: '2026-11-30', shots: [1, 2, 3].map((i) => ({ id: 'g3-' + i, club: '8i', carry_yds: 140 + i, total_yds: 146 + i, ball_speed_mph: 105, launch_deg: 19, offline_ft: 3 * i })) }])['8i'];
  ok(C.clubGoals(three, '8i', null).goals.every((g) => !g.few), 'three shots are enough to judge');
}
eq(C.needsWork(novE.SW)[0].key, 'carry_yds', 'SW flag points at carry');
eq(C.needsWork(null), [], 'no entry, no flags');
const goalsOf = (c) => {
  const G = C.clubGoals(novE[c], c), o = {};
  G.goals.forEach((g) => { o[g.id] = g.id === 'carry' ? [g.lo, g.hi, g.n, g.of, g.met] : g.id === 'launch' ? [g.lo, g.hi, g.status] : [g.n, g.of, g.met]; });
  return [G.focus.kind, o];
};
eq(goalsOf('PW'), ['launch', { carry: [77, 87, 6, 9, false], line: [6, 9, false], launch: [26, 30, 'high'], contact: [9, 9, true] }], 'PW goals: focus on launch; the same distance every time: ±5 yds around his typical 82');
eq(goalsOf('5hy'), ['direction', { carry: [132, 148, 2, 4, false], line: [1, 4, false], launch: [15, 19, 'high'], contact: [4, 4, true] }], '5hy goals: focus on direction');
eq([C.clubGoals(novE.PW, 'PW').goals[0].typical, C.clubGoals(novE.PW, 'PW').goals[0].pureCarry], [82, 91], 'the distance goal: his typical carry, with the pure strike beside it as the stretch target');
eq(goalsOf('5w'), ['contact', { carry: [129, 145, 2, 5, false], line: [1, 5, false], launch: [12, 16, 'low'], contact: [2, 5, false] }], '5w goals: focus on contact');
eq(goalsOf('SW'), ['launch', { carry: [59, 69, 2, 7, false], line: [6, 7, true], launch: [34, 38, 'high'], contact: [7, 7, true] }], 'SW goals');
// Launch cues by the kind of club: hands ahead lowers an iron or a hybrid, never a driver or a wood.
const lf = (c, avg, lo, hi) => C.launchFocus(c, { avg, lo, hi, status: avg > hi ? 'high' : avg < lo ? 'low' : 'ok' });
eq([lf('7i', 25, 19, 23), lf('5hy', 21, 15, 19), lf('3w', 17, 11, 15), lf('Driver', 19, 14, 18), lf('Driver', 21, 14, 18), lf('Driver', 12, 14, 18), lf('3w', 9, 11, 15), lf('7i', 21, 19, 23)],
  ['Lower launch: keep your hands ahead of the ball at impact.', 'Lower launch: keep your hands ahead of the ball at impact.', null, null,
    'Launch a touch high: try teeing it a little lower.', 'More launch: tee it a little higher and catch it on the way up.', 'A little more height: a shallow sweep, and let the loft get it up.', null],
  'launch cues: hands ahead for irons and hybrids; a driver only 3° or more over, and teed lower; a wood a little high is fine');
eq(C.launchWindow('Driver'), [14, 18], 'a driver with no loft listed: 14–18°, since a slower swing needs more launch off a tee');
eq(C.checkShot(novE['5hy'], '3w', { launch_deg: 17 }) && C.checkShot(novE['5hy'], '3w', { launch_deg: 17 }).lines.find((l) => l.key === 'launch').text,
  'Launch 17° is a little high (aim for 11–15°), which is fine with a wood.', 'a 3 wood a little high: no hands-ahead cue');
eq(C.clubGoals(novE['5w'], '5w').focus.text, 'Solid contact first: a shallow strike that brushes the grass.', 'contact focus for a wood: a shallow strike, not ball-then-turf');
// A scattered session can't widen the zone and pass: Dad's Nov 10 7 iron (81–132 yds) doesn't meet it.
ok(!C.clubGoals(C.clubData([fileData.sessions.find((x) => x.id === '2026-11-10-toptracer')])['7i'], '7i').goals[0].met, 'a scattered 7 iron doesn’t pass the same-distance goal');
eq(goalsOf('9i')[0], 'direction', '9i focus: direction (7 of 15 within 10 yds)');
eq(C.clubGoals(null, 'PW'), null, 'no shots, no goals');

section('Pure strikes and checking a live shot');
const refOf = (c) => { const r = C.strikeReference(novE[c], c); return [r.carry, r.n, r.metrics.ball_speed_mph.min, r.by]; };
eq(C.sortClubs(Object.keys(novE)).map((c) => [c].concat(refOf(c))), [
  ['SW', 75, 2, 64, 'ball_speed_mph'], ['PW', 91, 3, 73, 'ball_speed_mph'], ['9i', 110, 4, 84, 'ball_speed_mph'],
  ['7i', 127, 2, 95, 'ball_speed_mph'], ['5hy', 148, 2, 104, 'ball_speed_mph'], ['5w', 137, 2, 106, 'ball_speed_mph']],
  'pure-strike carry, shot count and ball speed per club');
eq(C.bestStrikes(novE.SW, 'SW').shots.some((s) => s.launch_deg === 22), false, 'the 22° sand wedge (a thin strike) is not a pure strike');
eq(C.bestStrikes(novE['9i'], '9i').shots.some((s) => s.launch_deg === 18), false, 'the 18° low 9i is left out');
eq(C.bestStrikes(novE['5w'], '5w').shots.map((s) => s.id).sort(), ['2026-11-01-040', '2026-11-01-041'], '5w: its two solid shots');
const noSpeed = { shots: [{ club: '7i', carry_yds: 100 }, { club: '7i', carry_yds: 120 }, { club: '7i', carry_yds: 110 }], mis: [], ranges: {} };
noSpeed.solid = noSpeed.shots;
eq([C.strikeReference(noSpeed, '7i').by, C.strikeReference(noSpeed, '7i').carry], ['carry_yds', 115], 'no ball speed: best quarter by carry');
eq(C.strikeReference(null, 'PW'), null, 'no data, no reference');
const pure = C.checkShot(novE.PW, 'PW', { carry_yds: 91, ball_speed_mph: 76, launch_deg: 28, offline_ft: 12 });
eq([pure.verdict, pure.title, pure.lines.map((l) => l.ok)], ['pure', 'Pure strike!', [true, true, true, true]], 'a pure PW strike');
eq(C.checkShot(novE.PW, 'PW', { carry_yds: 80, ball_speed_mph: 70, launch_deg: 35, offline_ft: -45 }).lines.map((l) => l.text), [
  'Ball speed 70 mph: close to a pure strike (73+).',
  'Carry 80 yds: in your 77–87 yd zone.',
  'Launch 35° is high (aim for 26–30°): keep your hands ahead.',
  '45 ft L (15 yds): outside the 10-yd target.'], 'a so-so PW: what was off');
eq(C.checkShot(novE.PW, 'PW', { carry_yds: 40, ball_speed_mph: 55, launch_deg: 6 }).verdict, 'mishit', 'a topped PW');
eq((({ verdict, title }) => [verdict, title])(C.checkShot(novE.PW, 'PW', { carry_yds: 93, ball_speed_mph: 80, launch_deg: 15, offline_ft: 6 })), ['mishit', 'Looks thin or topped'], 'a PW launched at 15° is thin, however fast and far');
eq(C.checkShot(novE.PW, 'PW', { carry_yds: 91, ball_speed_mph: 76, launch_deg: 20, offline_ft: 6 }).verdict, 'keep', 'a PW at 20° isn’t a pure strike: it launched well under the window');
eq(C.checkShot(novE.PW, 'PW', { carry_yds: 45, ball_speed_mph: 60, launch_deg: 29 }).title, 'Looks fat or mis-struck', 'a short PW at a normal height: fat');
eq(C.checkShot(novE['5hy'], '5hy', { carry_yds: 150, launch_deg: 17 }).verdict, 'good', 'carry and launch only: good shot');
eq(C.checkShot(null, 'PW', { carry_yds: 80 }), null, 'no data for the club: nothing to check');

section('Launch targets from his club lofts');
const blackCats = { bag: { '7i': { model: 'Lynx Black Cat', loft_deg: 33 }, '9i': { model: 'Lynx Black Cat', loft_deg: 41 }, PW: { model: 'Lynx Black Cat', loft_deg: 45 },
  '3i': { model: 'Lynx Black Cat', loft_deg: 20 }, '5hy': { model: 'Callaway Edge', loft_deg: null }, Driver: { model: 'Callaway Edge', loft_deg: 10.5 } } };
eq(['7i', '9i', 'PW', '5hy', 'SW'].map((c) => C.launchWindow(c, blackCats)), [[19, 23], [24, 28], [27, 31], [15, 19], [34, 38]],
  'windows from loft (64%, ±2°); clubs without a loft keep the general windows');
eq([C.clubLoft('7i', blackCats), C.clubLoft('5hy', blackCats), C.clubLoft('7i', null)], [33, null, null], 'club loft lookup');
eq(C.launchWindow('PW', null), [26, 30], 'no equipment: general window');
const pwG = C.clubGoals(novE.PW, 'PW', blackCats).goals.find((g) => g.id === 'launch');
eq([pwG.lo, pwG.hi, pwG.status], [27, 31, 'high'], 'PW goal uses the Black Cat loft');
eq(C.checkShot(novE.PW, 'PW', { launch_deg: 31 }, blackCats).lines[0].ok, true, 'a 31° PW launch is on target with a 45° PW');
eq(C.checkShot(novE.PW, 'PW', { launch_deg: 31 }).lines[0].ok, null, 'but a little high against the general 26–30° window: a note, not a fault');
eq(['3i', 'Driver', '5hy'].map((c) => C.launchWindow(c, blackCats)), [[11, 15], [12, 16], [15, 19]], '3 iron from its loft, driver loft + 3°, hybrid without a loft keeps the general window');
eq(C.launchWindow('5hy', { bag: { '5hy': { loft_deg: 25 } } }), [15, 19], 'a 25° hybrid: 68% of loft');
eq(C.launchWindow('3w', { bag: { '3w': { loft_deg: 15 } } }), [9, 13], 'a 15° 3 wood: 75% of loft');
eq(['PW', '7i', 'Driver', '5w', 'SW'].map(C.clubKind), ['iron', 'iron', 'driver', 'wood', 'iron'], 'club kinds');
eq([C.clubSpec('5hy', blackCats).model, C.clubSpec('SW', blackCats)], ['Callaway Edge', null], 'club spec lookup');
eq(Object.keys(fileData.equipment.bag).map((c) => [c, fileData.equipment.bag[c].model]).filter((x) => x[1] === 'Callaway Edge').map((x) => x[0]), ['5hy', 'Driver'],
  'Dad\u2019s file: the 5 hybrid and driver are Callaway Edge');
eq(['3i', '4i', '5i', '6i', '7i', '8i', '9i', 'PW'].every((c) => fileData.equipment.bag[c].model === 'Lynx Black Cat'), true, 'Dad\u2019s file: 3 iron to PW are Lynx Black Cats');
const w56 = { club: '56°', shots: [{ club: '56°', carry_yds: 60, launch_deg: 33 }], mis: [], ranges: {} };
w56.solid = w56.shots;
eq(C.clubGoals(w56, '56°').goals.map((g) => g.id), ['carry', 'contact'], 'no launch window or offline data: carry and contact goals only');

section('Personal and coach goals');
const fileGoals = [
  { id: 'g1', text: 'Hold your finish for 3 seconds', source: 'coach', added: '2026-11-02', done: false },
  { id: 'g2', text: 'Break 100 by spring', source: 'me', added: '2026-11-02', done: false },
  { id: 'g3', text: 'Old goal', source: 'coach', added: '2026-10-01', done: true },
];
eq(C.mergeGoals(fileGoals).map((g) => [g.id, g.source, g.done]), [['g1', 'coach', false], ['g2', 'me', false], ['g3', 'coach', true]], 'file goals pass through');
eq(C.mergeGoals(fileGoals, { added: [{ id: 'g4', text: 'Ball first, then turf', source: 'me', added: '2026-11-03' }], edits: { g1: { done: true }, g3: { done: false } }, removed: ['g2'] })
  .map((g) => [g.id, g.done]), [['g1', true], ['g3', false], ['g4', false]], 'device changes: add, mark done, undo, remove');
eq(C.mergeGoals([{ id: 'x', text: 'Keep your head still', source: 'Coach Jim' }, { id: 'x', text: 'dupe', source: 'me' }, { id: 'y', text: '' }, null, 'junk'])
  .map((g) => [g.id, g.source, g.text]), [['x', 'coach', 'Keep your head still']], 'bad entries skipped, first id wins, "Coach …" counts as a coach goal');
eq(C.mergeGoals(null, null), [], 'no goals');
eq(Array.isArray(fileData.personal_goals), true, 'Dad\u2019s file has a goals list');
eq(FIXTURE_SESSIONS.every((id) => fileData.sessions.some((s) => s.id === id)), true, 'the hand-checked sessions are still in the file');
// Saving goals back to the repo: only personal_goals changes, key order and formatting are kept.
const dadObj = JSON.parse(JSON.stringify(data));
const dadText = JSON.stringify(dadObj, null, 2) + (fileText.endsWith('\n') ? '\n' : '');
eq(C.applyGoals(dadObj, { added: [], edits: {}, removed: [] }), null, 'no goal changes: nothing to save');
const saved = C.applyGoals(dadObj, { added: [{ id: 'goal-2026-11-02-1', text: 'Keep your head still', source: 'coach', added: '2026-11-02' }], edits: {}, removed: [] });
eq(Object.keys(saved), Object.keys(dadObj), 'key order kept');
eq(saved.personal_goals, [{ id: 'goal-2026-11-02-1', text: 'Keep your head still', source: 'coach', added: '2026-11-02', done: false }], 'goal written in the file format');
eq(JSON.stringify(saved.sessions) === JSON.stringify(dadObj.sessions) && saved.player === dadObj.player, true, 'sessions and player untouched');
const savedText = JSON.stringify(saved, null, 2) + (dadText.endsWith('\n') ? '\n' : '');
const lineDiff = savedText.split('\n').filter((l, i, a) => dadText.split('\n').indexOf(l) < 0);
eq(lineDiff.every((l) => /goal-2026-11-02-1|Keep your head still|"source": "coach"|"added": "2026-11-02"|"done": false|"personal_goals": \[|^\s*[{}\]],?$/.test(l)), true, 'rewritten file differs only in the goals lines');
const done1 = C.applyGoals(saved, { added: [], edits: { 'goal-2026-11-02-1': { done: true } }, removed: [] });
eq(done1.personal_goals[0].done, true, 'mark done saves to the file');
eq(C.applyGoals(done1, { added: [], edits: {}, removed: ['goal-2026-11-02-1'] }).personal_goals, [], 'remove saves to the file');
const noKey = { player: { name: 'X' }, sessions: [] };
eq(Object.keys(C.applyGoals(noKey, { added: [{ id: 'a', text: 'Hi', source: 'me' }] })), ['player', 'personal_goals', 'sessions'], 'personal_goals added before sessions when missing');

section('Progress');
const pPW = C.progressFor(data.sessions, 'PW', data.baseline_session_id);
eq([pPW.rows.length, pPW.baseline.session.id, pPW.latest.session.id, pPW.fallback], [2, '2026-08-rapsodo', '2026-11-01-toptracer', false], 'PW progress uses the Aug baseline');
eq(pPW.rows.map((r) => C.solidPct(r.entry)), [null, 100], 'PW solid contact: unknown in Aug, 100% on Nov 1');
const p9 = C.progressFor(data.sessions, '9i', data.baseline_session_id);
eq([p9.rows.length, p9.baseline.session.id, p9.fallback], [1, '2026-11-01-toptracer', true], '9i falls back to its first session');
const cmp = C.compareStats(C.metricStat(pPW.baseline.entry, 'carry_yds'), C.metricStat(pPW.latest.entry, 'carry_yds'));
eq([cmp.dMin, cmp.dMax, cmp.dAvg], [60, 1, null], 'PW carry change since baseline');
eq(C.solidPct(C.progressFor(data.sessions, '5w', null).latest.entry), 40, '5w solid contact 40% in progress');

section('Better or worse since the baseline');
const sum = (key, vals) => C.summarize(vals.map((v) => ({ [key]: v })), key);
const tr = (key, a, b, w) => { const t = C.trend(key, sum(key, a), sum(key, b), { window: w }); return t && [t.dir, t.level, t.basis]; };
// A spread of shots around a middle: n shots, the middle m, ± up to sp.
const around = (m, sp, n) => Array.from({ length: n }, (_, i) => m + sp * Math.sin(i * 2.4));
eq(tr('carry_yds', around(100, 6, 15), around(105, 6, 15)), ['better', 2, 'average'], 'carry +5% over 15 shots each: better, two arrows');
eq(tr('carry_yds', around(100, 6, 15), around(90, 6, 15)), ['worse', 3, 'average'], 'carry −10%: much worse');
eq(tr('carry_yds', around(100, 6, 15), around(101, 6, 15)), ['same', 0, 'average'], 'carry +1%: about the same');
eq(tr('carry_yds', around(100, 12, 4), around(104, 12, 4)), ['same', 0, 'average'], 'carry +4% from 4 shots of a wide spread each: could be luck, so about the same');
eq(tr('ball_speed_mph', around(80, 1.5, 20), around(82, 1.5, 20)), ['better', 1, 'average'], 'ball speed +2.5% over 20 shots: a little better');
eq(tr('launch_deg', around(26, 1, 10), around(23, 1, 10), [19, 23]), ['better', 2, 'target'], 'launch moving into its window: better');
eq(tr('launch_deg', around(21, 1, 10), around(27, 1, 10), [19, 23]), ['worse', 3, 'target'], 'launch moving 4° past its window: much worse');
// Dad’s 7 iron, Nov 1 (8 shots) to Nov 22: 114.5 to 111.4 yds is within the noise.
const dad7 = (id) => C.metricStat(C.clubData([fileData.sessions.find((x) => x.id === id)])['7i'], 'carry_yds');
eq(C.trend('carry_yds', dad7('2026-11-01-toptracer'), dad7('2026-11-22-toptracer')).dir, 'same', 'Dad’s 7 iron 114.5 → 111.4 yds: about the same, not worse');
eq(C.trend('launch_deg', sum('launch_deg', [26]), sum('launch_deg', [23]), {}), null, 'launch with no window: no arrow');
eq(tr('offline_ft', [80, 90, 85, 88, 82], [-60, 20, 40, 30, 10, -5]), ['better', 3, 'line'], 'offline closer to the line on average is better, even with a wider spread');
eq(tr('curve_ft', [5, -6, 4, -5, 6, -4], [20, -22, 18, -20, 21, -19]), ['worse', 3, 'line'], 'more bend: worse');
eq(tr('apex_ft', [60, 60], [70, 70]), null, 'peak height gets no arrow');
const sp = (k, n) => ({ avg: 100 * k / n, n: k, of: n });
eq(C.trend('solid_pct', sp(80, 100), sp(90, 100)).dir + C.trend('solid_pct', sp(80, 100), sp(90, 100)).level, 'better2', 'solid contact +10 points over 100 shots each: better');
eq(C.trend('solid_pct', sp(16, 20), sp(18, 20)).dir, 'same', '+10 points over 20 shots each: could be luck');
eq(C.trend('solid_pct', sp(21, 30), sp(27, 30)).dir, 'better', '70% to 90% over 30 shots each: better');
eq(C.trend('solid_pct', sp(15, 15), sp(22, 23)).dir, 'same', '15 of 15 to 22 of 23: one mis-hit isn’t worse');
eq(C.trend('solid_pct', sp(90, 100), sp(88, 100)).dir, 'same', 'solid contact −2 points: about the same');
const summaryOnly = { n: 0, of: 0, avg: null, min: 9, max: 95, summaryOnly: true, values: [] };
eq((({ dir, level, basis, from, to }) => [dir, level, basis, from, to])(C.trend('carry_yds', summaryOnly, sum('carry_yds', [80, 108]))), ['same', 0, 'best', 95, 108],
  'a ranges-only baseline: the longest shots side by side, with no verdict (a longer list has a longer longest)');
// From one session to the next, a rate is judged on the clubs hit both times, each club evenly.
const rc = C.rateChange([].concat(Array(8).fill({ club: 'PW', ok: true }), Array(2).fill({ club: 'PW', ok: false }), Array(6).fill({ club: '5hy', ok: true }), Array(29).fill({ club: '5hy', ok: false })),
  [].concat(Array(9).fill({ club: 'PW', ok: true }), Array(5).fill({ club: 'PW', ok: false }), Array(4).fill({ club: '5hy', ok: true }), Array(4).fill({ club: '5hy', ok: false })));
ok(rc && rc.d < 15 && !rc.sig, `Nov 10 to Nov 12 on line, club by club: ${rc && rc.d.toFixed(1)} points, not a jump (pooled, the mix of clubs made it +14)`);
eq(C.rateChange([{ club: 'PW', ok: true }], [{ club: '7i', ok: true }]), null, 'no club in common: no change');
eq(C.trend('offline_ft', summaryOnly, sum('offline_ft', [5, 10])), null, 'a ranges-only baseline: no verdict on offline');
eq(C.trend('carry_yds', { allMis: true }, sum('carry_yds', [100])), null, 'all mis-hits: no arrow');
ok(C.trend('carry_yds', sum('carry_yds', [100, 101]), sum('carry_yds', [110])).few, 'flags a comparison with only a few shots');


section('Tips callouts (from the last session)');
const callTitle = 'From your last session (Nov 1, 2026)';
eq(C.sessionCallout('mishits', data.sessions), { sessionId: '2026-11-01-toptracer', title: callTitle,
  text: '3 likely mis-hits, all with the 5w (2 thin or topped, launch as low as 2°; 1 fat or mis-struck, carry as short as 26 yds at a normal height). Solid contact: 45 of 48 shots (94%).' }, 'mis-hits callout');
eq(C.sessionCallout('launch', data.sessions).text, 'Average launch: SW 40.0° · PW 34.1° · 9i 31.7° · 7i 26.0° · 5hy 20.8° · 5w 10.0°. Mis-hits are left out.', 'launch callout');
eq(C.sessionCallout('miss', data.sessions).text, 'Average miss: SW 3.2 R · PW 0.6 L · 9i 2.4 R · 7i 4.6 R · 5hy 28.3 R · 5w 16.2 R yds. Mis-hits are left out.', 'miss callout');
eq(C.sessionCallout('carry', data.sessions).text, 'Typical carry: SW 64 · PW 82 · 9i 100 · 7i 114 · 5hy 140 · 5w 137 yds. Mis-hits are left out.', 'carry callout: the typical carry, as Your yardages says it');
eq(C.sessionCallout('mishits', [nov36]).text, 'No likely mis-hits in 36 shots.', 'clean-session callout');
eq([C.sessionCallout('mishits', [aug]), C.sessionCallout('launch', []), C.sessionCallout('nope', data.sessions)], [null, null, null], 'no callout without shot data');

section('Players and tips content');
const root = path.join(__dirname, '..');
const players = JSON.parse(fs.readFileSync(path.join(root, 'data', 'players.json'), 'utf8')).players;
eq(players.map((p) => [p.id, p.name, p.file]), [['dad', 'Dad', 'data/dad_golf_data.json'], ['matthew', 'M2', 'data/matthew_golf_data.json'], ['brother', 'M3', 'data/brother_golf_data.json']], 'players.json: Dad, M2 (Matthew) and M3');
{
  const m2 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'matthew_golf_data.json'), 'utf8'));
  eq([m2.player.name, m2.baseline_session_id, Array.isArray(m2.personal_goals)], ['M2', null, true], 'M2’s file: his name on the tab, each club’s first session as its baseline');
}
for (const p of players) {
  const d = JSON.parse(fs.readFileSync(path.join(root, p.file), 'utf8'));
  eq([d.player.name, Array.isArray(d.sessions)], [p.name, true], `${p.id}: data file name matches and has sessions`);
}
const bro = JSON.parse(fs.readFileSync(path.join(root, 'data', 'brother_golf_data.json'), 'utf8'));
eq([bro.player.relationship, bro.player.level, bro.player.age, bro.player.height_in, bro.baseline_session_id],
  ["Matthew's brother", 'beginner', 14, 60, null], 'brother file: player details, baseline is each club’s first session');
ok(bro.sessions.every((s) => (s.shots || []).every((x) => bro.clubs[x.club])), 'brother file: every club he has hit is in the clubs map');
const broNov12 = bro.sessions.find((s) => s.id === '2026-11-12-toptracer');
eq([C.outliers(C.sessionShots(broNov12)).length, C.mishits(C.sessionShots(broNov12)).filter((m) => m.shot.club === 'Driver').map((m) => [m.shot.id, m.shot.carry_yds, C.misKind(m)])],
  [0, [['2026-11-12-toptracer-071', 132, 'thin']]], 'M3 Nov 12: the 132-yd driver launched at 6°, so it was thin, not a solid outlier');
eq(Object.keys(bro).filter((k) => k !== 'rounds_reset'), Object.keys(data).filter((k) => k !== 'equipment'), 'brother file has the same top-level keys as Dad’s (equipment and rounds_reset are optional)');
eq(bro.rounds_reset, '2026-11-25', 'M3’s rounds before Nov 26 (Matthew’s test rounds) are erased on every phone');
// M2's launch monitor data, from the file Matthew sent: six August sessions, partly filled.
{
  const m2 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'matthew_golf_data.json'), 'utf8'));
  const aug = m2.sessions.filter((s) => /^2026-08/.test(s.date));
  eq([aug.length, aug.reduce((t, s) => t + s.shots.length, 0)], [6, 22], 'M2: the six August sessions from his file, 22 shots');
  ok(m2.sessions.every((s) => s.shots.every((x) => m2.clubs[x.club])), 'M2: every club he has hit is in the clubs map');
  // May 1 and 3, every row of the Toptracer Range app's game tables (offline was in yards there).
  // The screens date May 1's last two games May 2, a day Matthew didn't hit, so they're filed with May 1.
  const may1 = m2.sessions.find((s) => s.id === '2026-05-01-toptracer'), late = may1.shots.slice(45);
  const byClub = (sh) => sh.reduce((o, x) => Object.assign(o, { [x.club]: (o[x.club] || 0) + 1 }), {});
  const may3 = m2.sessions.find((s) => s.id === '2026-05-03-toptracer');
  eq([byClub(may1.shots.slice(0, 45)), byClub(late), byClub(may3.shots), m2.sessions.some((s) => s.date === '2026-05-02')],
    [{ PW: 8, '7i': 14, '9i': 23 }, { Driver: 30, '7i': 19, '3w': 19, '5hy': 33 }, { PW: 13, '9i': 25 }, false],
    'M2 in May: 8 pitching wedges, 14 7 irons and 23 9 irons, then 30 drivers, 19 7 irons, 19 3 woods and 33 5 hybrids, on the 1st (none on the 2nd); 13 wedges and 25 9 irons on the 3rd');
  const yc = C.yardageChart(m2.yardage_chart);
  eq([yc.date, Object.keys(yc.clubs).length, yc.clubs.Driver.carry_yds, yc.clubs['7i'].carry_yds, yc.clubs.SW.total_yds, m2.equipment.bag.GW.loft_deg, m2.equipment.bag.SW.loft_deg],
    ['2026-11-25', 13, [248, 253], 153, 85, 52, 56], 'M2’s yardage chart: 13 clubs, the driver’s carry a range, the 52° gap wedge and 56° sand wedge in his bag');
  ok(Object.keys(yc.clubs).every((c) => m2.clubs[c]), 'every club on his chart is in his clubs map');
  eq([C.yardageChart(null), C.yardageChart({ date: 'Nov 25', clubs: { '7i': { carry_yds: 153 } } }), C.yardageChart({ date: '2026-11-25', clubs: { '7i': { total_yds: 160 }, Bat: { carry_yds: 1 } } }),
    C.yardageChart({ date: '2026-11-25', clubs: { '7i': { carry_yds: [160, 150], total_yds: 'far' }, PW: { carry_yds: 113 } } })],
    [null, null, null, { date: '2026-11-25', source: '', clubs: { PW: { carry_yds: 113 } } }], 'a chart needs a date and a carry; anything else on it is left out');
  eq([late[13].offline_ft, late[20].offline_ft, late[20].curve_ft, late[5].curve_ft, may1.shots[0].total_yds], [252, -15, 45, null, 68],
    'offline in yards became feet (R 84 yd is 252 ft, L 5 yd is -15); a bare “1 ft” curve with no side is null; “Distance trend” is the total');
  const nine = C.clubData([m2.sessions.find((s) => s.id === '2026-08-d-9i-12-shots')])['9i'];
  const car = C.summarize(nine.solid, 'carry_yds');
  eq([nine.mis.map((m) => m.id.slice(-3)), C.roundHalfEven(car.avg, 1), car.min, car.max], [['008'], 122.1, 109.4, 136.7], 'M2’s 9 iron: shot 8 (5.4° launch) is the thin mis-hit, and the rest average 122.1 yds (109.4–136.7), as his file says');
  // Each shot's club speed, ball speed, launch and smash, from Matthew's notes of the same chat.
  eq([['club_speed_mph', 1], ['ball_speed_mph', 2], ['launch_deg', 0], ['smash_factor', 2]].map(([k, dec]) => { const st = C.metricStat(nine, k); return [st.n, C.roundHalfEven(st.avg, dec), !!st.summaryOnly]; }),
    [[11, 77.5, false], [11, 91.75, false], [11, 23, false], [11, 1.18, false]], 'and each of the 12 has its own club speed, ball speed, launch and smash, which average what his file had for the session');
  ok(nine.shots.length === 12 && nine.shots.every((x) => Math.abs(x.ball_speed_mph / x.club_speed_mph - x.smash_factor) < 0.0015), 'every smash is that shot’s ball speed over its club speed');
  const seven = C.clubData([m2.sessions.find((s) => s.id === '2026-08-05-rapsodo-7i')])['7i'], bs = C.metricStat(seven, 'ball_speed_mph');
  eq([bs.summaryOnly, bs.min, bs.max, C.metricStat(seven, 'landing_deg').max, C.metricStat(seven, 'total_yds').n], [true, 107, 109, 34, 4], 'M2’s Aug 5 7 iron: ball speed and landing from the session’s ranges, totals from its shots');
  ok(m2.sessions.every((s) => s.shots.every((x) => !('descent_deg' in x))) && m2.sessions.some((s) => s.estimated), 'M2: descent became landing_deg; the estimated blocks are kept beside the shots, not in them');
}
eq([data.player.age, data.player.height_in], [56, 73], 'Dad: age and height');
eq([C.buildHighlights([], null), C.sessionCallout('carry', []), C.progressFor([], 'PW', null).rows.length], [[], null, 0], 'no data: no highlights, callouts or progress rows');
eq([C.resolvePlayer(players, 'brother', 'dad'), C.resolvePlayer(players, 'nobody', 'brother'), C.resolvePlayer(players, null, null), C.resolvePlayer([], 'x', 'y')],
  ['brother', 'brother', 'dad', null], 'resolvePlayer: URL, then last used, then first');
eq([C.fmtHeight(73), C.fmtHeight(60), C.fmtHeight(null)], ['6′1″', '5′0″', ''], 'fmtHeight');
eq(C.youtubeSearchUrl('golf towel drill'), 'https://www.youtube.com/results?search_query=golf%20towel%20drill', 'YouTube search link');
const TIPS = require('../js/tips.js');
// Warm-ups and half swings: left out of every number, the mis-hits and the hit rates.
{
  const m3s = bro.sessions.find((x) => x.id === '2026-11-12-toptracer'), sh = C.sessionShots(m3s);
  const easy = C.practiceSwings(sh);
  eq([...easy].map(([x, why]) => x.id.slice(-3) + ' ' + why), ['001 warm-up', '002 warm-up', '004 warm-up', '005 warm-up', '006 warm-up'],
    'M3’s Nov 12 warm-up: the soft pitching wedges in his first few minutes (44–50 yds at 51–53 mph)');
  eq(C.mishits(sh).length, 6, 'and they aren’t mis-hits: 6 left of 11');
  ok(C.mishits(sh).some((m) => m.shot.id === '2026-11-12-toptracer-083'), 'a fat-looking PW an hour later is still a mis-hit');
  const e = C.clubData([m3s]).PW;
  eq([e.shots.length, e.easy.length, e.mis.length], [15, 5, 1], 'the club’s numbers use only its full swings');
  const hl = C.buildHighlights([m3s], null);
  eq(hl.find((h) => h.id === 'solid').text, 'Solid contact: 88 of 94 full swings (94%).', 'solid contact counts full swings');
  eq(hl.find((h) => h.id === 'practice').text, '5 warm-up swings to start (PW, 44–50 yds): left out of the numbers, and not counted as mis-hits.', 'the highlights say which were warm-ups');
  eq(hl.find((h) => h.id === 'count').text.split(' ')[0], '99', 'the shot count still counts every ball');
  // a thin one in the warm-up is still a mis-hit; so is anything in a short session
  const thin = sh.map((x) => (x.id.endsWith('-002') ? Object.assign({}, x, { launch_deg: 8 }) : x));
  eq(C.practiceSwings(thin).size, 4, 'a thin shot in the warm-up is a mis-hit, not a warm-up');
  eq(C.practiceSwings(sh.slice(0, 15)).size, 0, 'a short session gets no warm-up');
  eq(C.practiceSwings(sh.map((x) => Object.assign({}, x, { time: null }))).size, 0, 'without times there is no warm-up');
  // a ball marked partial in the data file
  const marked = sh.map((x) => (x.id.endsWith('-083') ? Object.assign({}, x, { partial: true }) : x));
  const pm = C.practiceSwings(marked);
  eq([pm.get(marked[82]), C.mishits(marked).some((m) => m.shot === marked[82]), C.clubData([{ shots: marked }]).PW.easy.length], ['partial', false, 6], 'partial: true is a half swing, never a mis-hit');
  eq(C.practiceText(pm), '5 warm-up swings to start (PW, 44–50 yds) and 1 half swing or drill ball (PW, 41 yds): left out of the numbers, and not counted as mis-hits.', 'both kinds, named');
  // M3's Dec 6: his first ball (a 53-yd PW) looks fat only once the two soft balls after it are out (0.6 of the
  // PW's top quarter is 52.95 yds with them and 53.25 without), and the mis-hits are judged without them
  const d6 = C.sessionShots(bro.sessions.find((x) => x.id === '2026-12-06-toptracer')), w6 = C.practiceSwings(d6);
  eq([...w6].map(([x, why]) => x.id.slice(-3) + ' ' + why).sort(), ['001 warm-up', '003 warm-up', '005 warm-up'], 'M3’s Dec 6 warm-up: his first ball too, judged against the full swings as the mis-hits are');
  eq([C.mishits(d6).some((m) => m.shot === d6[0]), C.clubData([{ id: 'd6', shots: d6 }]).PW.mis.length], [false, 0], 'so it isn’t a fat mis-hit in his first minute');
  eq(C.practiceText(w6), '3 warm-up swings to start (PW, 44–53 yds): left out of the numbers, and not counted as mis-hits.', 'all three in the highlights');
  const late = d6.map((x) => (x.id.endsWith('-012') ? Object.assign({}, x, { carry_yds: 53 }) : x));
  eq([C.practiceSwings(late).size, C.mishits(late).some((m) => m.shot.id.endsWith('-012'))], [3, true], 'a ball as short after his first few minutes (his 12th, at 11:02) is still a mis-hit');
}
// index.html asks for each script by a hash of its contents, so phones never mix new and old files.
{
  const { stamped, stampedCourses } = require('../scripts/stamp.js'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), cs = fs.readFileSync(path.join(root, 'js', 'courses.js'), 'utf8');
  ok(stamped(html) === html && /js\/app\.js\?v=[0-9a-f]{8}/.test(html), 'index.html’s script stamps are current (run node scripts/stamp.js after changing a file in js/)');
  ok(stampedCourses(cs) === cs && /js\/courses\/edgewood-tahoe\.js\?v=[0-9a-f]{8}/.test(cs), 'js/courses.js stamps each course’s files too (node scripts/stamp.js)');
}
eq(TIPS.dad.focus.map((f) => f.id), ['straight', 'hands', 'turn', 'contact', 'short', 'fit', 'plan'], 'Dad focus areas: his biggest leaks first (the hybrid’s start line, then launch)');
eq(TIPS.brother.focus.map((f) => f.id), ['clubs', 'strike', 'short', 'speed', 'games', 'plan'], 'M3 focus areas');
// Tips are optional (M2 has none yet); a player who has them gets the full set.
ok(TIPS.dad && TIPS.brother && !TIPS.matthew, 'tips for Dad and M3');
for (const p of players.filter((x) => TIPS[x.id])) {
  const t = TIPS[p.id];
  ok(t && t.intro && /coach/i.test(t.lesson || ''), `${p.id}: intro and a coach line`);
  ok(!/brother/i.test(JSON.stringify(t)), `${p.id}: tips don't say "brother" (names come from the data)`);
  t.focus.forEach((f) => {
    ok(f.title && f.why && f.drills.length >= 2 && f.drills.length <= 4, `${p.id}/${f.id}: title, why, 2–4 drills`);
    ok(!f.callout || ['mishits', 'launch', 'miss', 'carry'].indexOf(f.callout) >= 0, `${p.id}/${f.id}: known callout`);
    f.drills.forEach((d) => ok(d.name && d.reps && d.search && d.steps.length >= 2, `${p.id}/${f.id}/${d.name}: steps, reps, search`));
  });
}

// ---------------------------------------------------------------------------
section('Drill animations and coach videos');
const DA = require('../js/drillart.js');
for (const p of players.filter((x) => TIPS[x.id])) {
  TIPS[p.id].focus.forEach((f) => f.drills.forEach((d, i) => {
    const w = `${p.id}/${f.id}:${i} ${d.name}`;
    eq(DA.validate(d.art), [], `${w}: animation is valid`);
    const big = DA.render(d.art, 0, { label: d.name }), thumb = DA.render(d.art, d.art.frames.length - 1, { thumb: true });
    ok(/^<svg class="da"/.test(big) && /role="img"/.test(big) && /aria-label="/.test(big), `${w}: stage frame is a labelled SVG`);
    ok(!/<text/.test(thumb), `${w}: strip frames have no text`);
    if (d.video) ok(/^[\w-]{11}$/.test(d.video.id) && d.video.title && d.video.by, `${w}: video has an id, title and coach`);
  }));
}
const towel = TIPS.dad.focus.find((f) => f.id === 'contact').drills[0].art;
ok(/da-towel/.test(DA.render(towel, 0)), 'towel drill frame draws the towel');
ok(DA.moves(towel) && !DA.moves(TIPS.brother.focus.find((f) => f.id === 'short').drills[0].art), 'swing scenes move; putting games cut');
const mid = DA.tween(towel, 0, 1, 0.5, {});
ok(mid !== DA.render(towel, 0) && mid !== DA.render(towel, 1), 'tween draws an in-between position');
eq(DA.tween(towel, 0, 1, 1, {}), DA.render(towel, 1, {}), 'tween at the end = the next frame');
eq(DA.validate({ scene: 'swing', frames: [{ pose: 'nope', cap: 'x' }] }), ['needs 2–4 frames', 'frame 1: unknown pose nope'], 'validate catches bad specs');
// The figure's positions follow real face-on swing positions.
const iron = { scene: 'swing', club: 'iron', frames: ['address', 'halfBack', 'top', 'impact', 'halfThru', 'finish'].map((pose) => ({ pose, cap: pose })) };
const P = iron.frames.map((f, i) => DA.points(iron, i));
ok(P[0].hands[1] > P[0].hip[1], 'address: hands hang below the belt');
ok(Math.abs(P[1].hands[1] - P[1].hip[1]) < 6 && P[1].hands[0] < P[0].hands[0] - 12, 'halfway back: hands at hip height, toward the trail side');
ok(P[2].hands[0] < P[2].head[0] - 14 && P[2].hands[1] < P[2].head[1], 'top: hands above and behind the head, not on it');
ok(P[3].hands[0] > P[3].ball[0], 'impact: hands ahead of the ball');
ok(P[4].hands[0] > P[3].hands[0] + 8, 'halfway through: hands past impact, toward the target');
ok(P[5].hands[0] > P[5].head[0] + 12 && P[5].hands[1] < P[5].head[1], 'finish: hands high on the target side of the head');
const film = { scene: 'camera', auto: false, frames: [{ view: 'face', cap: 'a' }, { scene: 'framing', view: 'face', cap: 'b' }, { view: 'dtl', cap: 'c' }, { scene: 'framing', view: 'dtl', cap: 'd' }] };
eq(DA.validate(film), [], 'filming guide spec is valid');
ok(/da-cam on/.test(DA.render(film, 0)) && /Face-on/.test(DA.render(film, 0)) && /Down the line/.test(DA.render(film, 2)), 'filming guide: the active camera and its label');
ok(/da-phone/.test(DA.render(film, 1)) && /da-phone/.test(DA.render(film, 3)), 'filming guide: what goes in the picture');

section('Shot replay: the flight from the numbers');
const FL = require('../js/flight.js');
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const peakOf = (tr) => { let m = 0; for (let i = 0; i <= 2000; i++) m = Math.max(m, tr.at(tr.hang * i / 2000).y); return m; };
const slopeDeg = (tr, s0, s1) => Math.atan2(tr.height(s1) - tr.height(s0), s1 - s0) * 180 / Math.PI;
const top3w0 = FL.trajectory({ club: '3w', carry_yds: 65, total_yds: 145, ball_speed_mph: 115, launch_deg: 2, apex_ft: 2, landing_deg: 3, curve_ft: 0, offline_ft: 15 }, { kind: 'wood' });
const t7 = FL.trajectory({ club: '7i', carry_yds: 125, total_yds: 130, ball_speed_mph: 94, launch_deg: 22, apex_ft: 63, landing_deg: 40, hang_time_s: null, curve_ft: -16, offline_ft: 6 }, { kind: 'iron' });
// The Game's landing camera: it cuts in after the apex, on the way down, and keeps the ball
// in view from there through the landing to where it stops (a chip, which barely rises, too).
{
  const seen = (cam, p) => { const q = FL.project(cam, p.x, p.y || 0, p.z); return !!q && q.x > 0 && q.x < cam.w && q.y > 0 && q.y < cam.h; };
  [[t7, 0.4], [FL.trajectory({ club: '9i', carry_yds: 12, total_yds: 30, ball_speed_mph: 40, launch_deg: 10, apex_ft: 6, landing_deg: 20, hang_time_s: null, curve_ft: 0, offline_ft: 0 }, { kind: 'iron' }), -1.1]].forEach(([tr0, hd], k) => {
    const tr = FL.place(tr0, 120, -40, hd), tc = FL.landCut(tr), cam = FL.fitLanding(tr, 390, 400, hd, []);
    const along = [tc, (tc + tr.hang) / 2, tr.hang, (tr.hang + tr.duration) / 2, tr.duration].map((t) => tr.at(t));
    ok(tc >= tr.apexT && tc <= tr.hang && along.every((p) => seen(cam, p)) && seen(cam, tr.rest), `${k ? 'a chip' : 'a 7 iron'}: the landing camera cuts in on the way down (${tc.toFixed(2)} s; apex ${tr.apexT.toFixed(2)} s, landing ${tr.hang.toFixed(2)} s) and sees the ball from there till it stops`);
  });
}
ok(near(peakOf(t7) * 3, 63, 0.2), 'peaks at the apex height (63 ft)');
ok(near(slopeDeg(t7, 0, 0.05), 22, 0.3), 'leaves the ground at the launch angle');
ok(near(-slopeDeg(t7, 124.95, 125), 40, 0.5), 'comes down at the landing angle');
ok(t7.apexPoint.z > 0.5 * 125 && t7.apexPoint.z < 0.7 * 125, 'apex a little past halfway');
eq([Math.round(t7.at(t7.hang).z), t7.rest.x, t7.rest.z, t7.at(t7.duration).x], [125, 2, 130, 2], 'lands at the carry, then finishes at the total, 6 ft right (offline is where it finished)');
ok(near(t7.land.x, 2, 0.2), 'the roll moves it only a little sideways');
ok(near((top3w0.rest.x - top3w0.land.x) / top3w0.roll, 0.6 * (top3w0.lateral(65) - top3w0.lateral(64.99)) / 0.01, 1e-3), 'it rolls on the way it was heading as it landed, a bit straighter');
ok(near(t7.lateral(125) - 125 * t7.lateral(0.01) / 0.01, -16 / 3, 0.05), 'bends 16 ft left of its start line (curve)');
ok(t7.samples.every((p, i, a) => !i || p.z > a[i - 1].z), 'always moving away from the tee');
ok(t7.estimated.join() === 'hang' && t7.hang > 4 && t7.hang < 6, 'no hang time on the screen: estimated from the apex (about 5 s)');
eq(['tee', 'flight', 'roll', 'rest'].map((ph, i) => t7.at([0, 1, t7.hang + 0.1, t7.duration + 1][i]).phase), ['tee', 'flight', 'roll', 'rest'], 'tee, flight, roll, rest');
ok(t7.along(1) > 30 && t7.along(1) < 45, 'first second: about the ball speed (94 mph is 46 yd/s across the ground at 22°)');
const top3w = FL.trajectory({ club: '3w', carry_yds: 65, total_yds: 145, ball_speed_mph: 115, launch_deg: 2, apex_ft: 2, landing_deg: 3, curve_ft: 0, offline_ft: 15 }, { kind: 'wood' });
ok(top3w.hang >= 65 / (115 * 1760 / 3600) && peakOf(top3w) * 3 <= 2.01 && top3w.rest.z === 145, 'topped 3 wood: low, never faster than it left the club, runs out to 145');
const bare = FL.trajectory({ club: 'PW', carry_yds: 90 }, { kind: 'iron' });
eq(bare.estimated, ['launch', 'apex', 'landing', 'total', 'curve', 'offline', 'hang'], 'only a carry: everything else estimated');
ok(near(bare.launch, 30, 1e-9) && near(bare.rest.z, 90 * 1.03, 1e-9) && bare.land.x === 0, 'wedge defaults: 30° launch, 3% roll, on line');
const back = FL.trajectory({ club: 'SW', carry_yds: 60, total_yds: 57, launch_deg: 34, apex_ft: 50, landing_deg: 50, curve_ft: 0, offline_ft: 0 }, { kind: 'iron' });
ok(back.rest.z === 57 && back.at(back.duration).z === 57, 'spins back to a total shorter than the carry');
eq([FL.trajectory({ club: '7i' }), FL.trajectory({ club: '7i', carry_yds: 0 })], [null, null], 'no replay without a carry');
// Every real shot in both data files flies to its own numbers.
let flown = 0, wrong = [];
['dad', 'brother'].forEach((pid) => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', `${pid}_golf_data.json`), 'utf8'));
  d.sessions.forEach((s) => C.sessionShots(s).forEach((x) => {
    if (!C.isNum(x.carry_yds)) return;
    const tr = FL.trajectory(x, { kind: C.clubKind(x.club) });
    flown++;
    const bad = [];
    if (!tr || Math.abs(tr.at(tr.hang).z - x.carry_yds) > 1e-6) bad.push('carry');
    else {
      if (C.isNum(x.total_yds) && Math.abs(tr.rest.z - x.total_yds) > 1e-6) bad.push('total');
      if (C.isNum(x.offline_ft) && (Math.abs(tr.rest.x - x.offline_ft / 3) > 1e-6 || Math.abs(tr.at(tr.duration).x - x.offline_ft / 3) > 1e-6)) bad.push('offline');
      if (C.isNum(x.curve_ft) && Math.abs(tr.lateral(x.carry_yds) - x.carry_yds * tr.lateral(1e-3) / 1e-3 - x.curve_ft / 3) > 0.01) bad.push('curve');
      if (C.isNum(x.apex_ft) && Math.abs(peakOf(tr) * 3 - x.apex_ft) > Math.max(0.3, 0.01 * x.apex_ft)) bad.push('apex');
      if (!(tr.duration > 0 && tr.duration < 20)) bad.push('time');
      if (tr.at(tr.duration).phase !== 'rest') bad.push('still moving at the end');
    }
    if (bad.length) wrong.push(`${pid} ${x.id || x.time}: ${bad.join(', ')}`);
  }));
});
eq(wrong, [], `every real shot (${flown}) lands at its carry, bends by its curve, peaks at its apex, and finishes at its total and offline`);
// Cameras: from the tee box and from the side the whole flight fits, every point of it;
// above the green, the ball and the pin.
const camPts = FL.keyPoints(t7).concat([{ x: 0, y: 0, z: 145 }, { x: -13, y: 0, z: 130 }, { x: 13, y: 0, z: 130 }]);
const allIn = (cam, pts, w, h) => pts.every((p) => { const q = FL.project(cam, p.x, p.y, p.z); return q && q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h; });
const flightPts = t7.samples.concat([t7.rest, { x: 0, y: 0, z: 0 }]);
[[358, 222], [268, 200], [600, 372]].forEach(([w, h]) => {
  const tee = FL.fitTee(camPts, w, h), side = FL.fitSide(camPts, w, h);
  ok(allIn(tee, flightPts, w, h) && allIn(tee, camPts, w, h), `tee box at ${w}×${h}: the ball on the tee, the whole climb and drop, the landing and the pin in view`);
  ok(tee.z < -3 && tee.z > -25 && Math.abs(tee.x) < 1 && tee.y > 2 && tee.y < 3 && tee.yaw === 0, `${w}×${h}: tee box camera stands behind the ball at eye height, facing down the line`);
  ok(allIn(side, flightPts, w, h), `side at ${w}×${h}: the whole arc in view`);
  const lo = FL.project(side, 0, 0, 0), hi = FL.project(side, 0, 0, 130);
  ok(side.x > 30 && lo.x < hi.x, `${w}×${h}: side camera off to the right, tee on the left`);
  const green = FL.fitGreen([t7.rest, t7.land, { x: 0, y: 0, z: 128 }], w, h);
  ok(allIn(green, [t7.rest, { x: 0, y: 0, z: 128 }], w, h) && green.pitch < -50 * Math.PI / 180, `above the green at ${w}×${h}: ball and pin in view, looking down`);
});
eq(FL.VIEWS, ['tee', 'side', 'green'], 'three camera views');
const crs = FL.course(128, 150, 42);
eq(JSON.stringify(FL.course(128, 150, 42)), JSON.stringify(crs), 'the same course every time for one club');
ok(crs.trees.every((t) => Math.abs(t.x) > crs.half + 15 || t.z > crs.pin + crs.green.rz + 20), 'trees stay off the fairway and the green');
eq([crs.green.z, crs.markers], [128, [50, 100]], 'green at the pin; yardage markers before it');
// Drawing runs start to finish on a stand-in canvas, for every view.
let drawCalls = 0;
const fakeCtx = new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : k === 'measureText' ? (s) => ({ width: String(s).length * 8 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => { drawCalls++; }),
  set: (o, k, v) => { o[k] = v; return true; }
});
let drewAll = true;
try {
  const cams = { tee: FL.fitTee(camPts, 358, 222), side: FL.fitSide(camPts, 358, 222), green: FL.fitGreen([t7.rest, t7.land, { x: 0, y: 0, z: 128 }], 358, 222) };
  FL.VIEWS.forEach((view) => [0, 1, t7.apexT + 0.1, t7.hang, t7.hang + 0.5, t7.duration].forEach((t) =>
    FL.drawFrame(fakeCtx, { cam: cams[view], view, course: crs, cur: t7, t, past: [top3w, back] })));
} catch (e) { drewAll = false; console.error(e); }
ok(drewAll && drawCalls > 500, 'draws the course, tracer, ball and labels in every view');

section('Best 10 for the shot replay');
// Ball speed rises with carry, so the longest normal shots are the pure strikes.
const bsShot = (id, carry, off, launch) => ({ id, club: '7i', carry_yds: carry, total_yds: carry + 4, ball_speed_mph: 80 + (carry - 100) / 2, launch_deg: launch || 20, offline_ft: off });
const bsEntry = C.clubData([{ id: 'bs', date: '2026-12-03', shots: [
  bsShot('a', 120, 0), bsShot('b', 118, 6), bsShot('c', 125, 30), bsShot('d', 110, 0), bsShot('e', 121, -3), bsShot('f', 119, 3),
  bsShot('g', 122, -60), bsShot('h', 117, 9), bsShot('low', 126, 0, 14), bsShot('j', 116, 0), bsShot('mis', 40, 0, 4), bsShot('l', 123, 15),
  bsShot('m', 115, 3), bsShot('n', 119, -12)] }])['7i'];
const bsRef = C.strikeReference(bsEntry, '7i', null);
const bsBest = C.bestShots(bsEntry, '7i', null, 10);
const bsScore = (s) => Math.max(0, bsRef.carry - s.carry_yds) + Math.abs(s.offline_ft) / 3;
eq(bsBest.length, 10, 'up to 10');
ok(!bsBest.some((s) => s.id === 'mis' || s.id === 'low'), 'no mis-hits, and nothing launched below the normal height (15° for a 7 iron, though 14° is no mis-hit)');
ok(bsBest.every((s, i, a) => !i || bsScore(a[i - 1]) <= bsScore(s)), 'ranked by yards short of the pure-strike carry plus yards off line');
const bsAll = C.bestShots(bsEntry, '7i', null, 20);
eq([bsRef.carry, bsAll.length], [123, 12], 'pure-strike carry 123 (the three fastest normal shots); 12 shots to rank');
ok(bsAll.findIndex((s) => s.id === 'c') < bsAll.findIndex((s) => s.id === 'd'), 'a long shot 10 yds right beats a straight one 13 yds short of a pure strike');
eq(bsBest.slice(0, 2).map((s) => s.id), ['e', 'a'], 'equal scores (3): the faster ball speed first');
eq([C.bestShots(bsEntry, '7i', null, 3).length, C.bestShots(null, '7i', null).length], [3, 0], 'n caps the list; no shots, no list');
eq(C.pinFor(bsEntry, '7i', null), 123, 'the pin is at his typical finish: the middle of his solid shots’ totals, carry plus roll (119 + 4)');
const dadNov22 = C.clubData([fileData.sessions.find((s) => s.id === '2026-11-22-toptracer')]);
eq(C.bestShots(dadNov22['5hy'], '5hy', fileData.equipment, 10).slice(0, 2).map((s) => [s.id, s.carry_yds]), [['2026-11-22-toptracer-080', 146], ['2026-11-22-toptracer-067', 152]],
  'Dad Nov 22: the best hybrids are his longest straight ones (146 yds 6 right, 152 yds 7 left)');

section('Swing reviews');
const SR = require('../js/review.js');
const rf = { src: 'media/dad/r1/1-top.jpg', w: 720, h: 1280, label: 'Top', marks: [
  { type: 'line', from: [360, 80], to: [360, 1200], kind: 'ref', dash: true },
  { type: 'circle', at: [360, 300], r: 60, kind: 'issue', n: 1 },
  { type: 'arrow', from: [600, 400], to: [420, 520], kind: 'fix', n: 2, label: 'turn here' },
  { type: 'angle', vertex: [360, 700], a: [360, 200], b: [610, 700], kind: 'ref' }],
  notes: [{ n: 1, kind: 'issue', text: 'Head moved back.' }, { n: 2, kind: 'fix', text: 'Turn your chest.' }] };
const mk = SR.markup(rf);
ok(/^<svg class="rv-svg" viewBox="0 0 720 1280"/.test(mk.svg) && (mk.svg.match(/class="rv-halo/g) || []).length === (mk.svg.match(/class="rv-ink/g) || []).length, 'markup: every shape has a halo and an ink stroke');
ok(/rv-m ref dash/.test(mk.svg) && /rv-m issue/.test(mk.svg) && /rv-m fix/.test(mk.svg), 'markup: kinds and dashes become classes');
eq(mk.pins.map((p) => [p.n, p.kind, p.label]), [[1, 'issue', ''], [2, 'fix', 'turn here'], [null, 'ref', '90°']], 'markup: number pins, labels and the angle in degrees');
eq([Math.round(mk.pins[1].x), Math.round(mk.pins[1].y)], [83, 31], 'markup: pins are placed in percent of the frame');
const review = { id: 'r1', date: '2026-11-15', view: 'face-on', club: '7i', summary: 's', frames: [rf], fixes: [{ text: 'Keep your head still', drill: 'contact:0' }] };
const ctx = { fileExists: () => true, clubOk: (c) => c === '7i', drillExists: (k) => k === 'contact:0', sessionExists: () => true };
eq(SR.validate(review, ctx), { errors: [], warnings: [] }, 'a good review passes');
const bad = SR.validate(Object.assign({}, review, { view: 'side', frames: [Object.assign({}, rf, { src: 'photos/x.heic', marks: [{ type: 'circle', at: [900, 10], kind: 'oops' }] })], fixes: [{ text: 'x', drill: 'nope:1' }] }), ctx);
eq(bad.errors.length, 6, 'a bad review: view, image path, mark kind, point outside the frame, circle radius, drill link');

// ---------------------------------------------------------------------------
section('Paste parser');
function shotsOf(text, opts, columns) {
  const p = C.parsePaste(text);
  return { p, rows: C.buildShots(p, columns || p.columns, opts || {}) };
}
function pick(shot, keys) { const o = {}; keys.forEach((k) => { o[k] = shot[k] === undefined ? null : shot[k]; }); return o; }
const K = ['club', 'time', ...C.TOPTRACER_ORDER];

let r = shotsOf('11:52 PW 81 87 72 26 44 41 24R 15R\n11:53 PW 69 75 63 29 38 40 7L 31L');
eq(r.p.columns, C.TOPTRACER_ORDER.filter((k) => k !== 'hang_time_s'), '8 values -> Toptracer order without hang time');
eq(pick(r.rows[0].shot, K), { club: 'PW', time: '11:52', carry_yds: 81, total_yds: 87, ball_speed_mph: 72, launch_deg: 26, apex_ft: 44, landing_deg: 41, hang_time_s: null, curve_ft: 24, offline_ft: 15 }, 'headerless row with attached R');
eq([r.rows[1].shot.curve_ft, r.rows[1].shot.offline_ft], [-7, -31], 'attached L');
eq(r.rows.every((x) => x.include && !x.warn.length), true, 'clean rows have no warnings');

r = shotsOf('PW 85 88 73 30 54 44 1 R 11 L');
eq([r.rows[0].shot.landing_deg, r.rows[0].shot.curve_ft, r.rows[0].shot.offline_ft], [44, 1, -11], 'detached suffix L/R');

r = shotsOf('PW 87 88 72 36 67 49 R 27 R 54\nPW 91 92 76 35 71 50 L 1 L 26');
eq(r.p.dirStyle, 'prefix', 'prefix style detected');
eq(r.rows.map((x) => [x.shot.landing_deg, x.shot.curve_ft, x.shot.offline_ft]), [[49, 27, 54], [50, -1, -26]], 'detached prefix L/R');

r = shotsOf('9i 111 112 86 33 86 50 -17 -58');
eq([r.rows[0].shot.curve_ft, r.rows[0].shot.offline_ft], [-17, -58], 'negative numbers = left');

r = shotsOf('PW 82 82 70 41 73 53 4.7 5R 15R\nPW 81 87 72 26 44 41 — 24R 15R');
eq(r.p.columns, C.TOPTRACER_ORDER, '9 values -> full Toptracer order');
eq(r.rows.map((x) => [x.shot.hang_time_s, x.shot.curve_ft, x.shot.offline_ft]), [[4.7, 5, 15], [null, 24, 15]], 'hang time and em-dash missing value');

r = shotsOf('7 iron\n12:21 113 116 90 22 61 43 5R 12L\n101 105 81 27 57 42 18R 41R\n5 Hybrid\n138 148 99 18 54 34 17L 19R');
eq(r.rows.map((x) => [x.shot.club, x.shot.time, x.shot.carry_yds]), [['7i', '12:21', 113], ['7i', null, 101], ['5hy', null, 138]], 'club-only lines set the club');

r = shotsOf('Pitching Wedge 91 92 76 35 71 50 1L 26L\n9 Iron 89 91 73 34 64 47 2R 13L');
eq(r.rows.map((x) => x.shot.club), ['PW', '9i'], 'long club names');

r = shotsOf('Average 83 86 72 34 62 4.4 47 5R 2L\nPW 81 87 72 26 44 41 24R 15R\nStd Dev 7 6 5 5 13 0.3 5 12 28');
eq(r.rows.length, 1, 'average / std rows skipped');

r = shotsOf('81\n69\n85', { defaultClub: 'PW' });
eq(r.rows.map((x) => [x.shot.club, x.shot.carry_yds]), [['PW', 81], ['PW', 69], ['PW', 85]], 'one value per line = carry');
r = shotsOf('81 15R\n69 31 L', { defaultClub: 'PW' });
eq(r.rows.map((x) => [x.shot.carry_yds, x.shot.offline_ft]), [[81, 15], [69, -31]], 'two values = carry, offline');
r = shotsOf('81 5R', { defaultClub: 'PW', lateralUnit: 'yd' });
eq(r.rows[0].shot.offline_ft, 15, 'offline in yards converted to feet');
r = shotsOf('81');
eq(r.rows[0].warn.indexOf('No club') >= 0 && !r.rows[0].include, true, 'no club -> warned and unticked');

r = shotsOf('Time Club Carry Total Ball Speed Launch Apex Landing Hang Time Curve Offline\n11:58 PW 82 82 70 41 73 53 4.7 5 R 15 R');
eq(r.p.hasHeader && r.p.columns, C.TOPTRACER_ORDER, 'whitespace header found by phrase scan');
eq(pick(r.rows[0].shot, K), { club: 'PW', time: '11:58', carry_yds: 82, total_yds: 82, ball_speed_mph: 70, launch_deg: 41, apex_ft: 73, landing_deg: 53, hang_time_s: 4.7, curve_ft: 5, offline_ft: 15 }, 'row under a whitespace header');

const RAPSODO = [
  'Rapsodo MLM2PRO: Dad - 08/09/2026 10:12 AM',
  '',
  '"Club Type","Club Brand","Club Model","Carry Distance (yds)","Total Distance (yds)","Ball Speed (mph)","Launch Angle (deg)","Launch Direction (deg)","Apex (ft)","Side Carry (yds)","Side Total (yds)","Club Speed (mph)","Smash Factor","Descent Angle (deg)","Attack Angle (deg)","Club Path (deg)","Spin Rate (rpm)","Spin Axis (deg)"',
  '"Pitching Wedge","Callaway","Edge",88.2,92.1,72.4,28.3,1.2,61.0,"3.1 R","4.0 R",63.5,1.14,48.2,-3.1,2.0,"7,812",4.1',
  '"Pitching Wedge","Callaway","Edge",9.4,31.0,40.2,1.7,-0.5,0.8,"0.4 L","1.2 L",62.0,0.65,2.1,-1.0,1.0,"1,204",-2.0',
  '"Average","","",48.8,61.6,56.3,15.0,0.4,30.9,"1.4 R","1.4 R",62.8,0.90,25.2,-2.1,1.5,"4,508",1.1',
  '"Std. Dev.","","",39.4,30.6,16.1,13.3,0.9,30.1,"1.8","2.6",0.8,0.25,23.1,1.1,0.5,"3,304",3.1',
].join('\n');
r = shotsOf(RAPSODO);
eq(r.p.delim, ',', 'Rapsodo CSV detected');
eq(r.p.columns, ['club', 'ignore', 'ignore', 'carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'ignore', 'apex_ft', 'ignore', 'offline_ft', 'club_speed_mph', 'smash_factor', 'landing_deg', 'ignore', 'ignore', 'spin_rpm', 'ignore'], 'Rapsodo header mapping (Side Total preferred)');
eq(r.rows.length, 2, 'Rapsodo summary rows skipped');
eq(pick(r.rows[0].shot, ['club', 'carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'offline_ft', 'club_speed_mph', 'smash_factor', 'landing_deg', 'spin_rpm']),
  { club: 'PW', carry_yds: 88.2, total_yds: 92.1, ball_speed_mph: 72.4, launch_deg: 28.3, apex_ft: 61, offline_ft: 12, club_speed_mph: 63.5, smash_factor: 1.14, landing_deg: 48.2, spin_rpm: 7812 }, 'Rapsodo row values and units');
eq(r.rows[1].shot.offline_ft, -3.6, 'Rapsodo side total in yds, L -> negative feet');
eq(C.mishits(r.rows.map((x) => x.shot)).length, 1, 'topped Rapsodo shot flagged');

r = shotsOf('Club,Carry (m),Ball Speed (km/h),Side (m)\n7i,100,150,-5');
eq(pick(r.rows[0].shot, ['club', 'carry_yds', 'ball_speed_mph', 'offline_ft']), { club: '7i', carry_yds: 109.4, ball_speed_mph: 93.2, offline_ft: -16.4 }, 'metres and km/h converted');

r = shotsOf('Club\tCarry\tTotal\tOffline (yds)\n7i\t113\t116\t4 L');
eq([r.p.delim, r.rows[0].shot.club, r.rows[0].shot.offline_ft], ['\t', '7i', -12], 'tab-separated with header units');

r = shotsOf('Club;Carry;Ball Speed;Hang Time\nPW;81;72;4,7');
eq([r.p.delim, r.rows[0].shot.hang_time_s], [';', 4.7], 'semicolon CSV with decimal comma');

r = shotsOf('PW 82 82 70 41 73 53 4.7 5R 15R\nPW 81 87 72 26 44 41 24R 15R');
eq(r.p.nCols, 9, 'mixed row lengths: mapping follows the longer row on a tie');
ok(r.rows[1].warn.some((w) => /8 values, expected 9 \(read without hang time\)/.test(w)), 'count mismatch warned, and the shorter row read without hang time');
eq([r.rows[1].shot.hang_time_s, r.rows[1].shot.curve_ft, r.rows[1].shot.offline_ft], [undefined, 24, 15], 'so its curve and offline land in the right columns');
ok(shotsOf('PW 82 82 70 41 73 53 4.7 5R 15R\nPW 81 87 72 26 44 41 24R 15R').rows[0].warn.length === 0, 'the full row needs no warning');
// A letter before the curve, with the landing angle before it: the curve's, not the landing's.
eq((({ landing_deg, curve_ft, offline_ft }) => [landing_deg, curve_ft, offline_ft])(C.buildShots(C.parsePaste('4:01 PM 9i 89 93 74 31 55 42 L 8 4'))[0].shot), [42, -8, 4], '"42 L 8 4": curve 8 left');
eq((({ hang_time_s, curve_ft, offline_ft }) => [hang_time_s, curve_ft, offline_ft])(C.buildShots(C.parsePaste('12:01 PM Pw 95 96 80 34 82 51 6 R 30\n12:00 PM Pw 96 97 81 35 83 52 5.1 ◀ 6 ◀ 31\n11:59 AM Pw 94 95 79 33 80 50 ◀ 4 12')).find((x) => x.shot.time === '12:00').shot),
  [5.1, -6, -31], 'a row with hang time among rows without: read by its own nine columns');

r = shotsOf('11:52\tPW\t81\t87\t72\t26\t44\t41\t\t24 R\t15 R');
eq([r.p.delim, r.p.nCols, r.rows[0].shot.hang_time_s, r.rows[0].shot.offline_ft], ['\t', 9, null, 15], 'headerless TSV keeps empty cells as missing');

section('Toptracer arrows, AM/PM and newest-first lists');
const SCREEN = [
  '01:00 PM Sw 63 64 60 51 65 58 16 ▶ 3 ▶',
  '01:00 PM Sw 55 57 55 44 49 52 3 ▶ 18 ▶',
  '12:58 PM Sw 70 72 64 38 57 49 ◀ 0 ◀ 2',
  '12:58 PM Sw 64 65 61 50 66 56 11 ▶ ◀ 17',
  '12:57 PM Sw 54 56 58 45 55 53 ◀ 2 2 ▶',
  '12:56 PM Sw 80 83 71 30 51 45 19 ▶ 27 ▶',
  '12:55 PM Sw 88 95 77 22 40 37 26 ▶ 37 ▶',
  '12:53 PM 5w 138 157 108 9 35 26 24 ▶ 21 ▶',
  '12:52 PM 5w 136 150 106 11 41 30 47 ▶ 76 ▶',
  '12:52 PM 5w 68 139 107 2 2 4 ◀ 2 ◀ 76',
  '12:52 PM 5w 26 35 44 30 12 34 ◀ 0 ◀ 55',
  '12:52 PM 5w 21 82 84 7 2 8 ◀ 2 ◀ 102',
];
const want = nov.shots.slice(36).map((x) => pick(x, K));
eq(want.length, 12, 'twelve reference shots in the data file');
r = shotsOf(SCREEN.join('\n'));
eq([r.p.reversed, r.p.nCols], [true, 8], 'newest-first list reversed; 8 columns');
eq(r.rows.map((x) => pick(x.shot, K)), want, 'screenshot rows (whitespace) = shots 037–048, chronological');
eq(r.rows.every((x) => x.include && !x.warn.length), true, 'screenshot rows clean');

const TSV = ['Time\tClub\tFlat carry\tTotal\tBall speed\tLaunch\tApex\tLanding\tCurve\tOffline']
  .concat(SCREEN.map((l) => {
    const m = /^(\S+ [AP]M) (\S+) (.*)$/.exec(l);
    const toks = m[3].split(' ');
    const vals = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t === '◀') { vals.push('◀ ' + toks[++i]); continue; }
      if (t === '▶') { vals[vals.length - 1] += ' ▶'; continue; }
      vals.push(t);
    }
    return [m[1], m[2]].concat(vals).join('\t');
  }));
r = shotsOf(TSV.join('\n'));
eq([r.p.delim, r.p.hasHeader, r.p.reversed], ['\t', true, true], 'TSV with header, reversed');
eq(r.p.columns, ['time', 'club', 'carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'curve_ft', 'offline_ft'], '"Flat carry" maps to carry');
eq(r.rows.map((x) => pick(x.shot, K)), want, 'screenshot rows (TSV) = shots 037–048');

r = shotsOf('PW 81 87 72 26 44 41 24▶ ◀15\nPW 82 82 70 41 73 53 ⬅️5 15➡️');
eq(r.rows.map((x) => [x.shot.curve_ft, x.shot.offline_ft]), [[24, -15], [-5, 15]], 'attached arrows and emoji arrows');
eq(C.parseCell('11 ▶', 'curve_ft'), 11, '▶ in a cell = right');
eq(C.parseCell('◀ 17', 'offline_ft'), -17, '◀ in a cell = left');
eq([C.normTime('01:00 PM'), C.normTime('12:58 PM'), C.normTime('12:05 am'), C.normTime('9:05'), C.normTime('noon')], ['13:00', '12:58', '00:05', '09:05', null], 'normTime');
r = shotsOf('11:52 PW 81\n11:53 PW 69');
eq(r.p.reversed, false, 'chronological list left alone');
const pr = C.parsedFromRows([{ cells: ['81', '15 R'], club: 'PW', time: '12:01 PM' }, { cells: ['69', '◀ 31'], club: 'PW', time: '11:59 AM' }]);
eq([pr.reversed, pr.columns, C.buildShots(pr).map((x) => [x.shot.time, x.shot.carry_yds, x.shot.offline_ft])],
  [true, ['carry_yds', 'offline_ft'], [['11:59', 69, -31], ['12:01', 81, 15]]], 'parsedFromRows takes rows from any source');

eq(C.parseCell('n/a', 'carry_yds'), null, 'n/a = missing');
eq(C.parseCell('-', 'carry_yds'), null, 'dash = missing');
eq(C.parseCell('abc', 'carry_yds'), undefined, 'unreadable = undefined');
eq(C.parseCell('R 15', 'offline_ft'), 15, 'prefix R inside a cell');
eq(C.parseCell('15 left', 'offline_ft'), -15, '"left" word');
eq(C.parseCell('44 ft', 'apex_ft', 'yd'), 44, 'cell unit beats the column hint');
eq(C.parseCell('26°', 'launch_deg'), 26, 'degree sign');
eq(C.parseCell('6200 rpm', 'spin_rpm'), 6200, 'rpm not read as direction or metres');

// ---------------------------------------------------------------------------
section('Game: TPC Harding Park');
const CO = require('../js/courses.js');
const GG = require('../js/game.js');
const HP = CO.get('harding-park');
eq(HP.holes.map((h) => h.n), Array.from({ length: 18 }, (_, i) => i + 1), 'holes 1–18 in order');
eq(HP.holes.map((h) => h.par), [4, 4, 3, 5, 4, 4, 4, 3, 5, 5, 3, 5, 4, 4, 4, 4, 3, 4], 'pars from the scorecard');
eq([CO.par(HP), CO.par(HP, [1, 2, 3, 4, 5, 6, 7, 8, 9]), CO.par(HP, [10, 11, 12, 13, 14, 15, 16, 17, 18])], [72, 36, 36], 'par 72: 36 out, 36 in');
eq(HP.holes.map((h) => h.yds.blue), [395, 430, 165, 580, 395, 440, 335, 200, 495, 550, 185, 480, 405, 440, 405, 330, 175, 440], 'Blue yardages (Offcourse)');
eq(HP.holes.map((h) => h.yds.white), [375, 400, 155, 540, 365, 390, 325, 190, 475, 530, 155, 450, 375, 410, 375, 310, 165, 420], 'White yardages (GolfPass)');
eq(HP.holes.map((h) => h.yds.red), [345, 360, 135, 500, 335, 350, 305, 170, 455, 500, 125, 410, 365, 370, 345, 280, 125, 400], 'Red yardages (GolfPass and Greenskeeper.org)');
eq(HP.holes.map((h) => h.yds.gold), [305, 320, 125, 460, 305, 310, 275, 150, 425, 470, 105, 380, 335, 350, 325, 250, 105, 380], 'Gold yardages (Greenskeeper.org)');
eq(HP.tees.map((t) => t.yds), [6845, 6405, 5875, 5375], 'four sets of tees, the longest first');
HP.tees.forEach((t) => eq(HP.holes.reduce((s, h) => s + h.yds[t.id], 0), t.yds, `${t.name} tees add up to ${t.yds}`));
ok(HP.holes.every((h) => h.yds.blue >= h.yds.white && h.yds.white >= h.yds.red && h.yds.red >= h.yds.gold), 'every Blue tee is behind the White one, White behind Red and Red behind Gold');
ok(HP.sources.length >= 2 && HP.sources.every((s) => /^https:\/\//.test(s.url) && s.title), 'sources listed');
ok(HP.holes.every((h) => h.note && h.note.length <= 140), 'every hole has a short note');

section('Game: the holes on the ground (OpenStreetMap)');
const MAP = HP.map;
ok(MAP && MAP.boundary.length > 20 && MAP.greens.length > 18 && MAP.trees.length > 500, 'the course map is loaded: the boundary, the golf features and the trees');
// How far a tee is from its green the way the hole is played: along the line of play, or from a
// tee well beside it straight to where a 200-yd drive comes down on the line, then along it.
const teeYds = (H) => {
  const st = GG.toHole(H, H.start.x, H.start.z), s1 = Math.min(H.L, st.s + 200);
  return Math.abs(st.lat) > 14 ? GG.dist(H.start, H.at(s1)) + H.L - s1 : st.g;
};
const offCard = [];
let badTee = 0, badGreen = 0, badPin = 0;
HP.holes.forEach((h) => HP.tees.forEach((t) => {
  const H = GG.buildHole(HP, h.n, t.id), pin = GG.pinFor(H, 99);
  if (Math.abs(teeYds(H) - h.yds[t.id]) > 12) offCard.push(`${h.n} ${t.id}: ${Math.round(teeYds(H))}`);
  if (GG.lieAt(H, H.start.x, H.start.z) !== 'fairway') badTee++;
  if (GG.lieAt(H, H.green.x, H.green.z) !== 'green') badGreen++;
  if (GG.lieAt(H, pin.x, pin.z) !== 'green') badPin++;
}));
eq([offCard, badTee, badGreen, badPin], [[], 0, 0, 0], 'every tee is within 12 yds of its scorecard yardage as the hole is played and stands on a tee box; every green and pin is on its green');
ok(HP.holes.every((h) => ['red', 'gold'].every((t) => MAP.holes[h.n].tees[t].box != null)), 'every Red and Gold tee stands on a tee box the map has');
eq([MAP.holes[18].tees.red.box, MAP.holes[18].tees.gold.box], [39, 38], '18: Red and Gold on the boxes up the peninsula (at their yardage on the line, Gold would stand in the lake)');
const usedGreens = new Set();
let sharedGreens = 0;
HP.holes.forEach((h) => { const gi = MAP.holes[h.n].green; if (gi != null) { if (usedGreens.has(gi)) sharedGreens++; usedGreens.add(gi); } });
const H9w = GG.buildHole(HP, 9, 'white');
eq([sharedGreens, MAP.greensBuilt, MAP.holes[9].green, H9w.green.built, H9w.green.standIn, !!MAP.holes[18].built], [0, [MAP.greens.length - 1], MAP.greens.length - 1, true, false, true], 'each hole has its own green; the 9th green (not mapped) is built, and the 18th’s line (not mapped) too');
// The 9th green: as big as the mapped ones, round the end of its line, clear of the sand,
// with a bunker down its left side and one short right (NBC's "front bunkers at the green").
const areaOf = (poly) => Math.abs(poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const mappedAreas = HP.holes.filter((h) => h.n !== 9).map((h) => areaOf(MAP.greens[MAP.holes[h.n].green]));
const segDist = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dz * u); };
const polyGap = (P, Q) => Math.min(...P.map((p) => Math.min(...Q.map((a, i) => segDist(p, a, Q[(i + 1) % Q.length])))));
const g9 = H9w.green, near9 = H9w.ground.bunkers.map((b) => b.poly).filter((b) => polyGap(g9.poly, b) < 25).map((b) => ({ gap: polyGap(g9.poly, b), at: GG.toHole(H9w, GG.centroidOf(b).x, GG.centroidOf(b).z) }));
ok(areaOf(g9.poly) >= Math.min(...mappedAreas) && areaOf(g9.poly) <= Math.max(...mappedAreas) && GG.dist(g9, H9w.at(H9w.L)) < 3, `9: the green built is as big as the mapped ones (${Math.round(areaOf(g9.poly))} sq yds) and stands at the end of the line`);
ok(near9.every((b) => b.gap >= 3.4) && near9.some((b) => b.at.lat < -12 && Math.abs(b.at.g) < 15) && near9.some((b) => b.at.lat > 3 && b.at.g > 25), '9: clear of the sand, with a bunker down its left and one short right');
// No spikes: no point on a fairway or tee box doubles back sharper than 35° beside a side
// shorter than 8 yds, and none on a green at all.
const spikes = [];
[['fairway', MAP.fairways, false], ['tee', MAP.tees, false], ['green', MAP.greens, true]].forEach(([kind, list, all]) => list.forEach((poly, i) => poly.forEach((b, k) => {
  const a = poly[(k - 1 + poly.length) % poly.length], c = poly[(k + 1) % poly.length], v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
  const n1 = Math.hypot(...v1), n2 = Math.hypot(...v2), ang = Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))) * 180 / Math.PI;
  if (ang < 35 && (all || Math.min(n1, n2) < 8)) spikes.push(`${kind} ${i} point ${k}`);
})));
eq(spikes, [], 'no spikes in the outlines');
// The fairways built where OSM has none: each starts about 130 yds off the back tee and
// runs on under the front of its green, and its stripes follow the hole round a dogleg.
const builtRun = MAP.fairwaysBuilt.map((fi) => {
  const n = [2, 4, 5, 7, 9, 13, 15].find((h) => { const H = GG.buildHole(HP, h, 'blue'); return GG.inPoly(MAP.fairways[fi], H.at(220).x, H.at(220).z); });
  const H = GG.buildHole(HP, n, 'blue');
  let first = null, last = null;
  for (let s = 0; s <= H.L; s += 2) { const q = H.at(s); if (GG.inPoly(MAP.fairways[fi], q.x, q.z)) { if (first == null) first = s; last = s; } }
  let front = H.L;
  while (GG.lieAt(H, H.at(front - 1).x, H.at(front - 1).z) === 'green') front--;
  return { n, first, under: last > front };
});
eq(builtRun.map((b) => b.n), [2, 4, 5, 7, 9, 13, 15], 'one fairway built for each of the seven holes OSM has none for');
ok(builtRun.every((b) => b.first >= 126 && b.first <= 136 && b.under), `they run from about 130 yds out (${builtRun.map((b) => b.first).join(', ')}) to under the front of the green`);
const spine4 = GG.buildHole(HP, 4, 'blue').ground.fairways[MAP.fairwaysBuilt[1]].spine;
const turn4 = (spine4.pts[spine4.pts.length - 6].h - spine4.pts[5].h) * 180 / Math.PI;
ok(turn4 < -25 && spine4.span > 15 && spine4.span < 30, `4: the stripes turn left with the dogleg (${Math.round(turn4)}°)`);
const H6w = GG.buildHole(HP, 6, 'white'), sp6 = H6w.ground.fairways.find((o) => GG.inPoly(o.poly, H6w.at(250).x, H6w.at(250).z)).spine;
const off6 = [250, 300, 350, 400].map((d) => { const q = H6w.at(d); return Math.min(...sp6.pts.map((p) => Math.hypot(p.x - q.x, p.z - q.z))); });
ok(off6.every((d) => d < 6), '6: a mapped fairway’s stripes run along its hole’s line of play too');
// OSM's outlines are polygons; the greens and bunkers are drawn as curves (corners rounded
// off, no turn sharper than 50°) the same size, give or take a few percent.
const turnMax = (poly) => Math.max(...poly.map((b, k) => { const a = poly[(k - 1 + poly.length) % poly.length], c = poly[(k + 1) % poly.length]; let d = Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d) * 180 / Math.PI; }));
const G6 = H6w.ground, shrink = G6.greens.map((o, i) => areaOf(o.poly) / areaOf(MAP.greens[i]));
ok(G6.greens.concat(G6.bunkers).every((o) => turnMax(o.poly) < 50) && shrink.every((r) => r > 0.94 && r <= 1.001), `greens and bunkers are curves, their size kept (greens ${Math.round(Math.min(...shrink) * 100)}–${Math.round(Math.max(...shrink) * 100)}% of OSM's)`);
// The 4th: "a large cypress at the corner of the dogleg", left (PGA, Arccos).
const H4b = GG.buildHole(HP, 4, 'blue'), corner4 = MAP.holes[4].line[1];
const big4 = H4b.ground.trees.filter((t) => t.h >= 25 && t.r >= 8 && Math.hypot(t.x - corner4[0], t.z - corner4[1]) < 40).map((t) => GG.toHole(H4b, t.x, t.z));
ok(big4.length === 1 && big4[0].lat < -25 && big4[0].lat > -35, `4: a large cypress inside the dogleg, ${big4.length ? Math.round(-big4[0].lat) : '?'} yds left of the line where it turns`);
// The fringe is the same width all round, and a cart path 8 ft wide.
const fr = H6w.green.fringePoly.map((p) => polyGap([p], H6w.green.poly));
ok(Math.min(...fr) > GG.FRINGE - 0.3 && Math.max(...fr) < GG.FRINGE * 2.6, `the fringe round the green is ${GG.FRINGE} yds wide all round (${Math.min(...fr).toFixed(1)}–${Math.max(...fr).toFixed(1)} at its points)`);
const strip0 = H6w.ground.pathStrips[0].poly, sw = Math.hypot(strip0[1][0] - strip0[strip0.length - 2][0], strip0[1][1] - strip0[strip0.length - 2][1]);
ok(H6w.ground.pathStrips.length >= MAP.paths.length && Math.abs(sw - GG.PATH_W) < 0.4, `cart paths are strips of ground ${GG.PATH_W} yds wide`);
let lakeEdges = 0, obEdges = 0, wrongSide = 0;
const H1w = GG.buildHole(HP, 1, 'white'), t1w = GG.toHole(H1w, H1w.start.x, H1w.start.z);
MAP.boundary.forEach((a, i) => {
  const b = MAP.boundary[(i + 1) % MAP.boundary.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len;
  if (GG.inPoly(MAP.boundary, mx + nx * 3, mz + nz * 3)) { nx = -nx; nz = -nz; }
  const lake = MAP.lakeFrom > MAP.lakeTo ? i >= MAP.lakeFrom || i < MAP.lakeTo : i >= MAP.lakeFrom && i < MAP.lakeTo;
  const lie = GG.lieAt(H1w, mx + nx * 20, mz + nz * 20);
  if (lie !== (lake ? 'water' : 'ob')) wrongSide++;
  if (lake) lakeEdges++; else obEdges++;
});
ok(wrongSide === 0 && lakeEdges > 10 && obEdges > 10, 'beyond the boundary: Lake Merced along the lake shore, out of bounds everywhere else');
// The nearest water (or out of bounds) left and right of a hole's line of play, from the tee to the green.
function sideOf(n, kind) {
  const H = GG.buildHole(HP, n, 'white'), t = GG.toHole(H, H.start.x, H.start.z);
  let l = Infinity, r = Infinity;
  for (let s = t.s + 20; s <= H.L; s += 8) {
    const p = H.at(s);
    for (let d = 6; d <= 90; d += 3) {
      if (GG.lieAt(H, p.x - Math.cos(p.h) * d, p.z + Math.sin(p.h) * d) === kind) l = Math.min(l, d);
      if (GG.lieAt(H, p.x + Math.cos(p.h) * d, p.z - Math.sin(p.h) * d) === kind) r = Math.min(r, d);
    }
  }
  return [l, r];
}
eq([14, 15, 16, 17].map((n) => { const s = sideOf(n, 'water'); return s[0] < 80 && s[1] === Infinity; }), [true, true, true, true], 'Lake Merced down the left of 14–17, and not the right');
ok(sideOf(12, 'ob')[0] < 20 && sideOf(1, 'ob')[0] === Infinity, 'out of bounds all down the left of 12 (none near the 1st)');
const H18w = GG.buildHole(HP, 18, 'white'), t18 = GG.toHole(H18w, H18w.start.x, H18w.start.z);
let inlet = 0;
for (let s = t18.s; s < t18.s + 200; s += 4) { const p = H18w.at(s); if (GG.lieAt(H18w, p.x, p.z) === 'water') inlet++; }
ok(inlet > 15, '18: the line of play carries the inlet of Lake Merced');
function bendOf(n) {
  const H = GG.buildHole(HP, n, 'blue'), t = GG.toHole(H, H.start.x, H.start.z);
  let d = (H.at(H.L - 10).h - H.at(t.s + 20).h) * 180 / Math.PI;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}
eq([[4, 15, 18].every((n) => bendOf(n) < -25), [7, 16].every((n) => bendOf(n) > 15), Math.abs(bendOf(14)) < 8], [true, true, true], 'doglegs left on 4, 15 and 18; 7 and 16 bend right; 14 is straight');
eq([110, 150, 200, 250].map((d) => { const p = H1w.at(t1w.s + d); return GG.lieAt(H1w, p.x, p.z); }), ['fairway', 'fairway', 'fairway', 'fairway'], 'the 1st fairway, 110 to 250 yds from the White tee');
const H2w = GG.buildHole(HP, 2, 'white'), t2w = GG.toHole(H2w, H2w.start.x, H2w.start.z);
const fwBunkers = H2w.ground.bunkers.map((b) => GG.centroidOf(b.poly)).map((c) => GG.toHole(H2w, c.x, c.z)).filter((q) => Math.abs(q.lat) < 45 && q.s - t2w.s > 60 && q.g > 40);
ok(fwBunkers.length >= 3 && fwBunkers.every((q) => q.lat < 0), 'the 2nd’s fairway bunkers are all down the left');
ok(MAP.trees.every((t) => GG.lieAt(H1w, t[0], t[1]) === 'trees'), 'every tree stands in the rough: off the fairways, greens, tee boxes and bunkers');
const g2 = H2w.green;
eq(GG.lieAt(H1w, g2.x, g2.z), 'fairway', 'another hole’s green plays as fairway');
const H4 = GG.buildHole(HP, 4, 'blue');
eq(JSON.stringify(GG.buildHole(HP, 15, 'white').start), JSON.stringify(GG.buildHole(HP, 15, 'white').start), 'a hole is the same every time');
ok(GG.pinFor(H4, 1).x !== GG.pinFor(H4, 2).x, 'the pin moves from round to round');

section('Game: Edgewood Tahoe');
const EW = CO.get('edgewood-tahoe'), EM = EW.map;
ok(CO.list.every((c) => CO.FILES[c.id] && CO.FILES[c.id].length === 2 && CO.FILES[c.id].every((f) => fs.existsSync(path.join(__dirname, '..', f.split('?')[0])))) && CO.list.every((c) => CO.loaded(c.id)), 'every course lists its two files (map and heights), and they’re there');

eq([CO.list.map((c) => c.id), EW.holes.map((h) => h.n)], [['harding-park', 'edgewood-tahoe'], Array.from({ length: 18 }, (_, i) => i + 1)], 'two courses; Edgewood’s holes 1–18 in order');
eq(EW.holes.map((h) => h.par), [4, 4, 5, 5, 3, 4, 3, 4, 4, 4, 4, 3, 4, 4, 4, 5, 3, 5], 'pars from the scorecard (OSM has the 17th, a par 3, as a par 4)');
eq([CO.par(EW), CO.par(EW, [1, 2, 3, 4, 5, 6, 7, 8, 9])], [72, 36], 'par 72: 36 out, 36 in');
eq(EW.holes.map((h) => h.yds.red), [343, 322, 413, 378, 107, 309, 112, 325, 342, 353, 259, 127, 315, 334, 309, 451, 107, 437], 'Edgewood: Red yardages (GolfPass and Greenskeeper.org)');
EW.tees.forEach((t) => eq(EW.holes.reduce((a, h) => a + h.yds[t.id], 0), t.yds, `Edgewood: ${t.name} tees add up to ${t.yds}`));
ok(EW.holes.every((h) => h.yds.blue >= h.yds.white && h.yds.white >= h.yds.red && h.note && h.note.length <= 150) && EW.sources.every((x) => /^https:\/\//.test(x.url) && x.title), 'every Blue tee behind the White, every White behind the Red, a short note on every hole, sources listed');
const ewBad = [];
EW.holes.forEach((h) => EW.tees.forEach((t) => {
  const H = GG.buildHole(EW, h.n, t.id), pin = GG.pinFor(H, 99);
  if (Math.abs(teeYds(H) - h.yds[t.id]) > 12) ewBad.push(`${h.n} ${t.id} at ${Math.round(teeYds(H))}`);
  if (GG.lieAt(H, H.start.x, H.start.z) !== 'fairway' || GG.lieAt(H, H.green.x, H.green.z) !== 'green' || GG.lieAt(H, pin.x, pin.z) !== 'green') ewBad.push(`${h.n} ${t.id}: tee, green or pin`);
}));
eq(ewBad, [], 'Edgewood: every tee within 12 yds of its yardage on a tee box, every green and pin on its green');
// The trees' places are made up, so none may stand in the way of a straight tee shot, from any tees.
const inTheWay = [];
[HP, EW].forEach((c) => c.tees.forEach((t) => c.holes.filter((h) => h.par > 3).forEach((h) => {
  const H = GG.buildHole(c, h.n, t.id);
  [110, 140, 170, 200].forEach((d) => {
    const shot = { club: '7i', carry_yds: d * 0.94, total_yds: d, offline_ft: 0, landing_deg: 42, launch_deg: 18 };
    if (GG.playShot(H, { x: H.start.x, z: H.start.z, lie: 'tee' }, GG.planAim(H, d * (H.air || 1), 0), shot, { rnd: () => 0.5 }).result === 'tree') inTheWay.push(`${c.name} ${h.n} ${t.id}, ${d} yds`);
  });
})));
eq(inTheWay, [], 'no tree in the way of a straight tee shot of 110 to 200 yds, from any tees on either course');
const ewG = new Set(EW.holes.map((h) => EM.holes[h.n].green));
eq([ewG.size, ewG.has(null), EM.treeKind, EM.ponds.length > 0, EM.fairwaysBuilt.length], [18, false, 'pine', true, 2], 'each hole its own mapped green; pines; ponds; fairways built for the two holes OSM has none for');
// Lake Tahoe down the west side, past the beach: water beyond the boundary there, out of bounds elsewhere.
const E1 = GG.buildHole(EW, 1, 'white');
let ewLake = 0, ewOb = 0, ewWrong = 0;
EM.boundary.forEach((a, i) => {
  const b = EM.boundary[(i + 1) % EM.boundary.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len;
  if (GG.inPoly(EM.boundary, mx + nx * 3, mz + nz * 3)) { nx = -nx; nz = -nz; }
  const lake = i >= EM.lakeFrom && i < EM.lakeTo, lie = GG.lieAt(E1, mx + nx * 20, mz + nz * 20);
  if (lie !== (lake ? 'water' : 'ob')) ewWrong++;
  if (lake) ewLake++; else ewOb++;
});
ok(ewWrong === 0 && ewLake >= 8 && ewOb > 20, `Lake Tahoe beyond the west side (${ewLake} edges), out of bounds beyond the rest`);
const ewSide = (n) => { const H = GG.buildHole(EW, n, 'blue'), t = GG.toHole(H, H.start.x, H.start.z); let l = 0, r = 0, across = 0;
  for (let s = t.s + 5; s < H.L - 5; s += 4) { const p = H.at(s); if (GG.lieAt(H, p.x, p.z) === 'water') across++;
    for (let d = 8; d <= 40; d += 4) { if (GG.lieAt(H, p.x - Math.cos(p.h) * d, p.z + Math.sin(p.h) * d) === 'water') { l++; break; } }
    for (let d = 8; d <= 40; d += 4) { if (GG.lieAt(H, p.x + Math.cos(p.h) * d, p.z - Math.sin(p.h) * d) === 'water') { r++; break; } } }
  return { l, r, across }; };
const w2 = ewSide(2), w17 = ewSide(17), w11 = ewSide(11), w8 = ewSide(8);
ok(w2.l > 60 && w17.r > 15 && w17.l === 0 && w11.across > 10 && w8.l + w8.r + w8.across === 0, 'the guides’ water: down the left of the 2nd, the lake past the beach right of the 17th, a pond carried off the 11th tee, none on the 8th');
let bend3 = (() => { const H = GG.buildHole(EW, 3, 'blue'), t = GG.toHole(H, H.start.x, H.start.z); let d = (H.at(H.L - 10).h - H.at(t.s + 20).h) * 180 / Math.PI; while (d > 180) d -= 360; while (d < -180) d += 360; return d; })();
ok(bend3 > 45, `the 3rd: "an epic dogleg right" (${Math.round(bend3)}°)`);
ok(EM.trees.every((t) => GG.lieAt(E1, t[0], t[1]) === 'trees'), 'every pine stands in the rough, none in a pond');
// Into a pond: a penalty, dropped back where it went in.
const H11 = GG.buildHole(EW, 11, 'blue'), t11 = { x: H11.start.x, z: H11.start.z, lie: 'tee' };
let wet11 = null;
for (let c = 80; c <= 180 && !wet11; c += 5) { const aim = H11.at(GG.toHole(H11, t11.x, t11.z).s + c), r = GG.playShot(H11, t11, aim, { club: '7i', carry_yds: c / H11.air, total_yds: c / H11.air, apex_ft: 60, launch_deg: 17, landing_deg: 48, offline_ft: 0, curve_ft: 0 }, { pin: GG.pinFor(H11, 1), rnd: FL.rng(2) }); if (r.result === 'water') wet11 = r; }
ok(wet11 && wet11.penalty === 1 && !/water|ob/.test(wet11.next.lie) && GG.toHole(H11, wet11.next.x, wet11.next.z).s < GG.toHole(H11, wet11.rest.x, wet11.rest.z).s, 'into the pond off the 11th tee: a penalty stroke, dropped back short of the water');
// Thin air: 6,250 ft up, the ball carries about 7% farther (Titleist: 1.16% for every 1,000 ft).
const flatShot = { club: '7i', carry_yds: 150, total_yds: 158, apex_ft: 80, launch_deg: 17, landing_deg: 47, offline_ft: 0, curve_ft: 0 };
eq([Math.round(E1.air * 1000) / 1000, GG.buildHole(HP, 1, 'white').air, GG.thinAir(flatShot, E1.air).carry_yds.toFixed(1), GG.thinAir(flatShot, 1).carry_yds], [1.073, 1, '160.9', 150], 'Edgewood’s air: a 150-yd carry flies 161 (Harding, by the sea, as it is)');
// A pine is a cone: its low branches reach out farther than its top.
const pine = { x: 0, z: 0, h: 30, r: 5 }, Gp = { trees: [pine], grid: { '0,0': [pine] }, treeKind: 'pine' };
const hitAt = (side, y) => { const samples = [{ x: side, y: 0, z: -10, t: 0 }, { x: side, y, z: 0, t: 1 }, { x: side, y, z: 10, t: 2 }]; return !!GG.treeHit({ ground: Gp }, { samples, local: { samples: samples.map((q) => ({ z: q.z + 20 })) } }, { lie: 'fairway' }, null, 0); };
eq([hitAt(3, 6), hitAt(3, 27), hitAt(0.2, 27)], [true, false, true], 'a pine: 3 yds from its trunk the low branches catch a ball, near the top they don’t, its spire does');

// The quick ways of finding a spot's lie and its place along the hole give the same answers
// as the slow ones: a big outline's sides filed in bands, and the line looked at in blocks.
{
  const plainIn = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const H4e = GG.buildHole(EW, 4, 'blue'), pond = H4e.ground.ponds.reduce((a, o) => (o.poly.length > a.poly.length ? o : a)).poly, r = FL.rng(77);
  const bb4 = H4e.ground.bb;
  let inDiff = 0, holeDiff = 0;
  for (let k = 0; k < 4000; k++) {
    const x = bb4[0] + r() * (bb4[2] - bb4[0]), z = bb4[1] + r() * (bb4[3] - bb4[1]);
    if (GG.inPoly(pond, x, z) !== plainIn(pond, x, z)) inDiff++;
    let best = null;
    for (let i = 0; i < H4e.path.length - 1; i++) { const a = H4e.path[i], b = H4e.path[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz, u = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)), d = Math.hypot(x - (a.x + dx * u), z - (a.z + dz * u)); if (!best || d < best.d) best = { d, s: a.s + 2 * u }; }
    if (Math.abs(GG.toHole(H4e, x, z).s - best.s) > 1e-9) holeDiff++;
  }
  eq([pond.length > 300, inDiff, holeDiff], [true, 0, 0], 'Edgewood’s big pond (a point every yard or so) and the 4th’s line: the quick look-ups agree with looking at every side and every point');
  ok(GG.wetAt(H4e, pond[0][0] * 0.999 + pond[5][0] * 0.001, pond[0][1]) === (GG.lieAt(H4e, pond[0][0] * 0.999 + pond[5][0] * 0.001, pond[0][1]) === 'water') && GG.wetAt(H4e, H4e.start.x, H4e.start.z) === false, 'wetAt says water or out of bounds exactly where lieAt does');
}

section('Game: his own shots');
// The game's tests use each player's sessions through Nov 25, 2026, so new range sessions
// don't move their answers (scripts/check-data.js checks the files themselves).
const gameSessions = (sessions) => sessions.filter((s) => (s.date || '') <= '2026-11-25');
const dadPools = GG.clubPools(gameSessions(fileData.sessions), fileData.equipment);
const m3Data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'brother_golf_data.json'), 'utf8'));
const m3Pools = GG.clubPools(gameSessions(m3Data.sessions), m3Data.equipment);
const allDad = C.clubData(gameSessions(fileData.sessions));
eq(Object.keys(dadPools).sort(), Object.keys(allDad).filter((c) => allDad[c].solid.length).sort(), 'a pool for every club with a solid shot');
eq(GG.rankShots(allDad['7i'], '7i', fileData.equipment).slice(0, 10).map((s) => s.id), C.bestShots(allDad['7i'], '7i', fileData.equipment, 10).map((s) => s.id), 'ranked the same way as Best 10');
eq(dadPools['5w'].misRate, 3 / 5, '5 wood: 3 of 5 shots were mis-hits');
ok(Object.keys(dadPools).every((c) => dadPools[c].full >= dadPools[c].carry), 'a good swing’s total is at least its carry');
let rnd = FL.rng(5);
const p7 = dadPools['7i'], n7 = p7.ranked.length;
const perfect = Array.from({ length: 60 }, () => GG.pickShot(p7, 0, rnd));
ok(perfect.every((x) => x.rank <= 1 + 2 * Math.round(n7 * 0.08) && x.grade === 'perfect'), 'on the line: one of his very best');
const early = Array.from({ length: 60 }, () => GG.pickShot(p7, -0.6, rnd)), late = Array.from({ length: 60 }, () => GG.pickShot(p7, 0.6, rnd));
ok(early.filter((x) => x.grade !== 'mishit').every((x) => x.shot.offline_ft < 0) && late.filter((x) => x.grade !== 'mishit').every((x) => x.shot.offline_ft > 0), 'early ones went left, late ones right');
const middle = Array.from({ length: 200 }, () => GG.pickShot(p7, 0.37, rnd)).filter((x) => x.rank);
const midRank = middle.reduce((s, x) => s + x.rank, 0) / middle.length / n7;
ok(midRank > 0.35 && midRank < 0.65, `a third of the window off: from the middle of his list (${midRank.toFixed(2)})`);
const way = GG.pickShot(p7, 1.4, rnd);
eq([way.grade, p7.mis.indexOf(way.shot) >= 0], ['mishit', true], 'outside the window: one of his mis-hits');
const noMis = Object.keys(m3Pools).find((c) => !m3Pools[c].mis.length), wayM3 = GG.pickShot(m3Pools[noMis], -1.4, rnd);
ok(wayM3.grade === 'mishit' && wayM3.rank > m3Pools[noMis].ranked.length * 0.6, 'a club he has never mis-hit: one of his worst solid shots');
eq([GG.timingOf(0.06), GG.timingOf(-0.12), GG.timingOf(0), GG.timingOf(0.17, true)], [-0.5, 1, -0, -1], 'timing: early is negative, late positive, ±1 at the window’s edge');
eq([0.05, -0.3, 0.7, -0.7, 1.3, -1.3].map(GG.timingWord), ['Perfect timing', 'Good timing', 'A little late', 'A little early', 'Way late', 'Way early'], 'timing in words');
// The meters' pace: however short the shot, the bar takes half a second to reach the power
// it wants and the marker 0.4 s to come back to the line; a putt's line is always at least
// 0.85 s away. Easy is slower still.
const r2t = (v) => Math.round(v * 100) / 100;
eq([GG.meterBackTime(1), r2t(GG.meterBackTime(0.2) * 0.2), r2t(1 / GG.meterDownSpeed(1)), r2t(0.2 / GG.meterDownSpeed(0.2))], [1.4, 0.5, 0.83, 0.4], 'the swing meter: 1.4 s to fill, half a second to a 20% swing’s line, 0.4 s back from it');
eq([r2t(GG.puttTarget(3) * GG.puttSweep(GG.puttTarget(3))), r2t(GG.puttTarget(10) * GG.puttSweep(GG.puttTarget(10))), r2t(GG.puttTarget(40) * GG.puttSweep(GG.puttTarget(40)))], [0.85, 0.85, 1.24], 'the putting meter: 0.85 s to a 3 ft or a 10 ft putt’s line, longer for a 40 ft one');
ok(GG.meterBackTime(1, true) > GG.meterBackTime(1) && GG.meterDownSpeed(1, true) < GG.meterDownSpeed(1) && GG.puttSweep(0.5, true) > GG.puttSweep(0.5), 'Easy is slower');

section('Game: power, lie and the driver off the turf');
const base = { club: '7i', carry_yds: 120, total_yds: 128, ball_speed_mph: 90, launch_deg: 20, apex_ft: 70, landing_deg: 44, hang_time_s: 5, curve_ft: 10, offline_ft: 30 };
const half = GG.adjustShot(base, 0.5, 'fairway');
eq([half.carry_yds, half.total_yds, half.offline_ft, half.curve_ft, half.apex_ft, Math.round(half.ball_speed_mph * 10) / 10, half.launch_deg], [60, 64, 15, 5, 35, 63.6, 20], 'half power: half as far and as wide, same launch');
const rough = GG.adjustShot(base, 1, 'rough');
eq([rough.carry_yds, Math.round(rough.offline_ft * 100) / 100], [108, 31.05], 'from the rough: 10% shorter, 15% wider');
const punch = GG.adjustShot(base, 1, 'trees');
ok(punch.carry_yds === 72 && punch.apex_ft < 30 && Math.abs(punch.total_yds - punch.carry_yds - 8 * 0.6 * 1.6) < 1e-9, 'from the trees: a low punch that runs');
const drv = { club: 'Driver', carry_yds: 160, total_yds: 170, offline_ft: 20 };
eq([GG.adjustShot(drv, 1, 'tee').carry_yds, Math.round(GG.adjustShot(drv, 1, 'fairway').carry_yds * 10) / 10], [160, 147.2], 'a driver off the turf goes a little shorter');
eq(base.carry_yds, 120, 'the real shot is left as it was');

section('Game: a shot on the hole');
// The flight and the roll on level ground first (the course without its heights).
const HPF = Object.assign({}, HP, { id: 'harding-park-level', elev: null });
const H1 = GG.buildHole(HPF, 1, 'white'), H2f = GG.buildHole(HPF, 2, 'white'), pin1 = GG.pinFor(H1, 3), tee1 = { x: H1.start.x, z: H1.start.z, lie: 'tee' }, down1 = H1.at(t1w.s + 175);
const aimHd = GG.headingTo(tee1, down1), across = (p) => (p.x - tee1.x) * Math.cos(aimHd) - (p.z - tee1.z) * Math.sin(aimHd);
const straight = GG.playShot(H1, tee1, down1, { club: '7i', carry_yds: 150, total_yds: 160, offline_ft: 0, curve_ft: 0 }, { pin: pin1, rnd: FL.rng(1) });
eq([straight.result, straight.lie, Math.round(straight.carry), Math.round(GG.dist(tee1, straight.rest)), Math.abs(across(straight.rest)) < 0.01],
  ['ok', 'fairway', 150, 160, true], 'straight down the 1st fairway: lands at its carry and finishes at its total, on the aim line');
eq(straight.next, { x: straight.rest.x, z: straight.rest.z, lie: 'fairway' }, 'the next shot is from where it stopped');
const right = GG.playShot(H1, tee1, down1, { club: '7i', carry_yds: 150, total_yds: 160, offline_ft: 30, curve_ft: 20 }, { pin: pin1, rnd: FL.rng(1) });
ok(Math.abs(across(right.rest) - 10) < 0.5, 'offline 30 ft: finishes 10 yds right of the aim line');
let wideAim = null;
for (let lat = 20; lat <= 34 && !wideAim; lat += 1) {
  const p = H1.at(t1w.s + 175), q = FL.offsetPoint(p.x, p.z, p.h, 0, lat), land = FL.offsetPoint(tee1.x, tee1.z, GG.headingTo(tee1, q), 150, 0);
  if (GG.lieAt(H1, land.x, land.z) === 'rough') wideAim = q;
}
const rollRough = GG.playShot(H1, tee1, wideAim, { club: '7i', carry_yds: 150, total_yds: 170, offline_ft: 0, curve_ft: 0 }, { pin: pin1, rnd: FL.rng(1) });
ok(GG.lieAt(H1, rollRough.land.x, rollRough.land.z) === 'rough' && GG.dist(rollRough.land, rollRough.rest) < 11, 'landing in the rough cuts the roll');
const H17 = GG.buildHole(HP, 17, 'white'), tee17 = { x: H17.start.x, z: H17.start.z, lie: 'tee' };
const wet = GG.playShot(H17, tee17, H17.spot(20, -70), { club: '7i', carry_yds: 150, total_yds: 158, offline_ft: 0, curve_ft: 0 }, { pin: GG.pinFor(H17, 3), rnd: FL.rng(1) });
ok(wet.result === 'water' && wet.penalty === 1 && !/water|ob/.test(wet.next.lie) && GG.dist(tee17, wet.next) < GG.dist(tee17, wet.land), 'into Lake Merced on 17: a penalty stroke, and a drop where it went in');
{
  // Relief is taken from the top of the bank, on a level stance, no nearer the hole: Lake
  // Merced's banks are steep for 12-15 yds from the water's edge
  const pin17 = GG.pinFor(H17, 3), slopeOf = (H, p) => { const q = GG.slopeAt(H.ground, p.x, p.z, 0); return Math.hypot(q.along, q.side); };
  ok(!wet.rehit && wet.next.lie !== 'tee' && slopeOf(H17, wet.next) <= 0.15, `into Lake Merced on 17: dropped at the top of the bank on a level stance (${(Math.atan(slopeOf(H17, wet.next)) * 180 / Math.PI).toFixed(0)}°)`);
  // the far bank of the 18th's inlet, where it went in after rolling back off the bank
  const H18 = GG.buildHole(HP, 18, 'white'), pin18 = GG.pinFor(H18, 398839888), a = { x: -322.4, z: 231.4 }, b = { x: -271.5, z: 318.9 };
  const track = Array.from({ length: 61 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / 60, z: a.z + (b.z - a.z) * i / 60 }));
  const old = GG.dropPoint(H18, track, null), dp = GG.dropPoint(H18, track, pin18);
  ok(GG.lieAt(H18, b.x, b.z) === 'water' && slopeOf(H18, old) > 0.45 && !dp.steep && slopeOf(H18, dp) < 0.15 && GG.dist(dp, pin18) >= GG.dist(old, pin18) - 0.01 && GG.dist(dp, old) <= 18.01,
    `the 18th's inlet: not on the ${(Math.atan(slopeOf(H18, old)) * 180 / Math.PI).toFixed(0)}° bank where it went in but ${GG.dist(dp, old).toFixed(0)} yds away on a ${(Math.atan(slopeOf(H18, dp)) * 180 / Math.PI).toFixed(0)}° stance, no nearer the hole`);
  // where every spot he may drop on is steep (here, the whole ground tilted 27°), stroke and distance
  const e0 = H18.ground.elev, tilt = Object.assign({}, e0, { h: Array.from({ length: e0.nx * e0.nz }, (_, k) => 3 * 0.5 * (e0.x0 + (k % e0.nx) * e0.step)) });
  const H18t = Object.assign({}, H18, { ground: Object.assign({}, H18.ground, { elev: tilt }) });
  ok(GG.dropPoint(H18t, track, pin18).steep, 'with nowhere level enough to drop, it’s stroke and distance');
  // a stance steeper than 15° plays as 15°: the 6-yd heights at a bank aren't a lie
  const steepLie = GG.lieSlope({ along: 0.1, side: 0.65 }, 'SW', 'R', null), lie15 = GG.lieSlope({ along: 0.1, side: Math.tan(15 * Math.PI / 180) }, 'SW', 'R', null);
  ok(Math.abs(steepLie.above - 15) < 1e-9 && Math.abs(steepLie.face - lie15.face) < 1e-9 && steepLie.face < -15, 'a 33° bank plays as a 15° stance: still well left with a wedge, ball above the feet');
}
const H12 = GG.buildHole(HP, 12, 'white'), tee12 = { x: H12.start.x, z: H12.start.z, lie: 'tee' };
const ob = GG.playShot(H12, tee12, H12.spot(300, -60), { club: '7i', carry_yds: 150, total_yds: 155, apex_ft: 160, offline_ft: 0, curve_ft: 0 }, { pin: GG.pinFor(H12, 3), rnd: FL.rng(1) });
eq([ob.result, ob.penalty, ob.next], ['ob', 1, tee12], 'out of bounds left of 12: a penalty stroke and hit again from the same spot');
const H3 = GG.buildHole(HP, 3, 'white'), tee3 = { x: H3.start.x, z: H3.start.z, lie: 'tee' }, s3 = GG.toHole(H3, tee3.x, tee3.z).s;
const tree3 = H3.ground.trees.find((t) => GG.dist(tee3, t) > 40 && GG.dist(tee3, t) < 120 && GG.toHole(H3, t.x, t.z).s > s3);
const low = GG.playShot(H3, tee3, tree3, { club: '7i', carry_yds: 140, total_yds: 150, apex_ft: 20, launch_deg: 8, landing_deg: 15, offline_ft: 0, curve_ft: 0 }, { pin: GG.pinFor(H3, 3), rnd: FL.rng(1) });
ok(low.result === 'tree' && low.tree && GG.dist(low.rest, low.tree) < low.tree.r + 4 && low.traj.hang < 4, 'a low shot into a cypress drops by the tree');
const tee2 = { x: H2f.start.x, z: H2f.start.z, lie: 'tee' };
const bk = H2f.ground.bunkers.map((b) => ({ b, c: GG.centroidOf(b.poly) })).find((o) => { const q = GG.toHole(H2f, o.c.x, o.c.z); return q.s - t2w.s > 200 && q.s - t2w.s < 260 && Math.abs(q.lat) < 30; }).c;
const toBk = GG.headingTo(tee2, bk);
let edge = 0;
while (GG.lieAt(H2f, bk.x - Math.sin(toBk) * edge, bk.z - Math.cos(toBk) * edge) === 'bunker') edge += 0.25;
const landSpot = { x: bk.x - Math.sin(toBk) * (edge + 1.5), z: bk.z - Math.cos(toBk) * (edge + 1.5) }, c2 = GG.dist(tee2, landSpot);
const intoSand = GG.playShot(H2f, tee2, bk, { club: '5hy', carry_yds: c2, total_yds: c2 + 12, apex_ft: 70, offline_ft: 0, curve_ft: 0 }, { pin: GG.pinFor(H2f, 3), rnd: FL.rng(1) });
ok(intoSand.result === 'ok' && intoSand.lie === 'bunker' && GG.dist(intoSand.land, intoSand.rest) < 5, 'a ball rolling into a fairway bunker on the 2nd stays in it');
const nearPin = { x: pin1.x - Math.sin(GG.headingTo(tee1, pin1)) * 30, z: pin1.z - Math.cos(GG.headingTo(tee1, pin1)) * 30, lie: 'fairway' };
const chip = GG.playShot(H1, nearPin, pin1, { club: 'SW', carry_yds: 27, total_yds: 31, offline_ft: 0, curve_ft: 0 }, { pin: pin1, rnd: FL.rng(1) });
eq([chip.result, chip.lie, chip.next], ['holed', 'holed', undefined], 'rolling over the hole slowly: in!');
ok(GG.dist(chip.rest, pin1) < GG.CUP, '…and it stops in the cup');

section('Game: the real ground (elevation)');
const GR = H1w.ground, ft = (x, z) => GG.heightAt(GR, x, z);
const climb = (n) => { const H = GG.buildHole(HP, n, 'blue'); return ft(H.green.x, H.green.z) - ft(H.start.x, H.start.z); };
ok(Math.abs(climb(3) - 17) < 3 && Math.abs(climb(10) - 22) < 3, `the course guides' climbs: the 3rd plays uphill ${climb(3).toFixed(0)} ft (17), the 10th ${climb(10).toFixed(0)} ft tee to green (22)`);
ok(climb(8) < -8 && climb(11) < 0 && climb(15) < -30, 'downhill on 8 and 11 (as the guides say), and the 15th falls away toward the lake');
const H14b = GG.buildHole(HP, 14, 'blue'), low14 = Math.min(...Array.from({ length: 30 }, (_, i) => { const q = H14b.at(GG.toHole(H14b, H14b.start.x, H14b.start.z).s + 150 + 5 * i); return ft(q.x, q.z); }));
ok(ft(H14b.green.x, H14b.green.z) - low14 > 8, 'the 14th: the approach climbs from the bottom of the fairway to the green');
const lakeQ = HP.map.lake[HP.map.lake.length - 3];
eq(Math.round(ft(lakeQ[0], lakeQ[1]) * 10) / 10, HP.elev.lake, 'Lake Merced is held at its shore’s height');
eq([Math.round(GG.playsLike(150, 16 / 3, 46) * 10) / 10, Math.round(GG.playsLike(150, -16 / 3, 46) * 10) / 10, GG.playsLike(100, 90, 46)], [155.2, 144.8, 140], 'plays like: 16 ft up, 5 yds longer with an iron; down, shorter; never more than 40%');
const flat7 = { club: '7i', carry_yds: 150, total_yds: 158, apex_ft: 75, launch_deg: 18, landing_deg: 45, offline_ft: 0, curve_ft: 0 };
const H15b = GG.buildHole(HP, 15, 'blue'), tee15 = { x: H15b.start.x, z: H15b.start.z, lie: 'tee' }, down15 = H15b.at(GG.toHole(H15b, tee15.x, tee15.z).s + 160);
const drop15 = GG.playShot(H15b, tee15, down15, flat7, { rnd: FL.rng(1) }), fall15 = (ft(tee15.x, tee15.z) - ft(drop15.land.x, drop15.land.z)) / 3;
ok(drop15.carry > 150 + 0.6 * fall15 && drop15.carry < 150 + 1.6 * fall15, `downhill off the 15th tee: ${fall15.toFixed(0)} yds below the tee, a 150-yd carry flies ${drop15.carry.toFixed(0)}`);
const H10b = GG.buildHole(HP, 10, 'blue'), s10 = GG.toHole(H10b, H10b.start.x, H10b.start.z).s;
// The steepest 150 yds up the 10th: a 150-yd carry comes down sooner, about the climb ÷ tan(45°) short.
let up10 = null;
for (let k = 0; k < 60; k++) { const a = H10b.at(s10 + 120 + 4 * k), b = H10b.at(s10 + 120 + 4 * k + 150), rise = (ft(b.x, b.z) - ft(a.x, a.z)) / 3; if (!up10 || rise > up10.rise) up10 = { a, b, rise }; }
const upShot = GG.playShot(H10b, { x: up10.a.x, z: up10.a.z, lie: 'fairway' }, up10.b, flat7, { rnd: FL.rng(1) });
ok(up10.rise > 2 && upShot.carry < 150 - 0.5 * up10.rise && upShot.carry > 150 - 1.6 * up10.rise, `uphill on the 10th (${(up10.rise * 3).toFixed(0)} ft up): the ground meets it sooner, ${upShot.carry.toFixed(0)} of 150`);
// Rolling: farther downhill, shorter uphill, and a side slope turns it.
let steep = null;
for (let s = 60; s < 300 && !steep; s += 4) {
  const s0 = GG.toHole(H15b, tee15.x, tee15.z).s, back = H15b.at(s0 + s - 24), a = H15b.at(s0 + s), b = H15b.at(s0 + s + 24);
  if ((ft(back.x, back.z) - ft(a.x, a.z)) / 72 > 0.03 && (ft(a.x, a.z) - ft(b.x, b.z)) / 72 > 0.03 && GG.lieAt(H15b, a.x, a.z) === 'fairway' && GG.lieAt(H15b, back.x, back.z) === 'fairway') steep = { a, h: GG.headingTo(a, b) };
}
const rollDir = (h) => ({ x: Math.sin(h), z: Math.cos(h) });
const downRoll = steep && GG.rollOut(H15b, steep.a, rollDir(steep.h), 15), upRoll = steep && GG.rollOut(H15b, steep.a, rollDir(steep.h + Math.PI), 15);
ok(steep && downRoll.d > 17 && upRoll.d < 13, `a 15-yd roll on the 15th's slope: ${steep ? downRoll.d.toFixed(0) : '?'} yds downhill, ${steep ? upRoll.d.toFixed(0) : '?'} back up it`);
let sideSpot = null;
for (let n = 1; n <= 18 && !sideSpot; n++) {
  const H = GG.buildHole(HP, n, 'blue'), s0 = GG.toHole(H, H.start.x, H.start.z).s;
  for (let s = 150; s < H.L - 40 && !sideSpot; s += 6) { const q = H.at(s), sl = GG.slopeAt(H.ground, q.x, q.z, q.h); if (Math.abs(sl.side) > 0.04 && Math.abs(sl.along) < 0.01 && GG.lieAt(H, q.x, q.z) === 'fairway') sideSpot = { H, q, sl }; }
}
const sideRoll = sideSpot && GG.rollOut(sideSpot.H, sideSpot.q, rollDir(sideSpot.q.h), 15), sideLoc = sideSpot && GG.localOf(sideSpot.q, sideSpot.q.h, sideRoll.end);
ok(sideSpot && sideLoc.side * sideSpot.sl.side < 0 && Math.abs(sideLoc.side) > 1, `on a side slope the roll turns downhill (${sideSpot ? sideLoc.side.toFixed(1) : '?'} yds sideways over ${sideSpot ? sideRoll.d.toFixed(0) : '?'})`);
const lvl = GG.rollOut(H1, H1.at(t1w.s + 200), rollDir(H1.at(t1w.s + 200).h), 15);
ok(Math.abs(lvl.d - 15) < 0.6 && Math.abs(GG.localOf(H1.at(t1w.s + 200), H1.at(t1w.s + 200).h, lvl.end).side) < 0.01, 'on level fairway it rolls just as far as it would, and straight');

section('Game: putting, clubs and the score');
rnd = FL.rng(11);
const makes = (ft, e) => Array.from({ length: 400 }, () => GG.putt(ft, e, rnd)).filter((r) => r.holed).length / 400;
const m3 = makes(3, 0), m10 = makes(10, 0), m30 = makes(30, 0), mShort = makes(10, -1.2);
ok(m3 > 0.75 && m10 > 0.25 && m10 < 0.6 && m30 < 0.25 && mShort === 0, `putts: 3 ft ${Math.round(m3 * 100)}%, 10 ft ${Math.round(m10 * 100)}%, 30 ft ${Math.round(m30 * 100)}%; never up, never in`);
ok(Array.from({ length: 100 }, () => GG.putt(20, 0.5, rnd)).every((r) => r.holed ? r.along === 20 : r.along > 0), 'a putt goes forward and a holed one ends at the hole');
ok([2, 6, 12, 25, 50, 90].map(GG.puttTarget).every((v, i, a) => v >= 0.14 && v <= 0.9 && (!i || v >= a[i - 1])), 'a longer putt needs a longer stroke');
eq([GG.suggestClub(dadPools, 200, 'tee'), GG.suggestClub(dadPools, 88, 'fairway'), GG.suggestClub(dadPools, 88, 'rough')], ['5hy', 'PW', '9i'], 'Dad: his 5 hybrid over the 5 wood he often mis-hits; one more club from the rough');
eq([GG.suggestClub(m3Pools, 250, 'tee'), GG.suggestClub(m3Pools, 250, 'fairway')], ['Driver', '3w'], 'M3: driver off the tee, 3 wood off the fairway');
const H4w = GG.buildHole(HP, 4, 'white'), aim4 = GG.aimFor(H4w, H4w.start, GG.pinFor(H4w, 1), 156);
ok(!aim4.pin && Math.abs(GG.dist(H4w.start, aim4) - 156) < 10 && GG.lieAt(H4w, aim4.x, aim4.z) === 'fairway', 'a long hole: aim down the fairway as far as the club goes');
const wetCarry = (H, a) => { let w = 0; for (let k = 1; k < 20; k++) { if (GG.lieAt(H, H.start.x + (a.x - H.start.x) * k / 20, H.start.z + (a.z - H.start.z) * k / 20) === 'water') w = k / 20; } return w * GG.dist(H.start, a); };
const aimDad18 = GG.aimFor(H18w, H18w.start, GG.pinFor(H18w, 1), 156), aimM318 = GG.aimFor(H18w, H18w.start, GG.pinFor(H18w, 1), 185);
ok(wetCarry(H18w, aimDad18) > 60 && wetCarry(H18w, aimDad18) < 156 - 30 && !/water|ob/.test(GG.lieAt(H18w, aimDad18.x, aimDad18.z)) && wetCarry(H18w, aimM318) > 80 && GG.lieAt(H18w, aimM318.x, aimM318.z) === 'fairway',
  '18: from the White tee the drive carries the inlet, as the course guides say: with 156 yds he clears it with room to spare, and 185 reaches the fairway');
// The lines of play follow the middle of their fairways (16 and 18 were re-routed), and the
// 13th's passes left of its fairway bunker, which the 2020 PGA Championship guides put down the right.
const fwShare = (n) => { const H = GG.buildHole(HP, n, 'blue'), t = GG.toHole(H, H.start.x, H.start.z); let k = 0, all = 0; for (let s = t.s + 60; s < H.L - 30; s += 5) { const q = H.at(s); all++; if (GG.lieAt(H, q.x, q.z) === 'fairway') k++; } return k / all; };
ok([16, 18].every((n) => fwShare(n) > 0.6) && [1, 2, 4, 5, 6, 9, 10, 12, 13, 14, 15].every((n) => fwShare(n) > 0.7), `the line of play stays in the fairway: 16 ${Math.round(fwShare(16) * 100)}%, 18 ${Math.round(fwShare(18) * 100)}% (the rest of the 18th is the carry over the inlet)`);
{
  const H13 = GG.buildHole(HP, 13, 'blue'), b13 = H13.ground.bunkers.map((b) => GG.toHole(H13, GG.centroidOf(b.poly).x, GG.centroidOf(b.poly).z)).filter((q) => q.g > 150 && q.g < 280 && Math.abs(q.lat) < 30);
  ok(b13.length === 1 && b13[0].lat > 5, `13: the fairway bunker in the landing area sits right of the line (${b13.length ? Math.round(b13[0].lat) : '?'} yds)`);
}
eq([HP.map.holes['18'].tees.blue.box, HP.map.holes['18'].tees.white.box], [36, 37], '18: Blue and White on their own tee boxes (the back box, at 466 yds, is the championship tee)');
const near1 = H1.spot(120, 0);
eq(GG.aimFor(H1, near1, pin1, 140).pin, true, 'in range: aim at the pin');
eq([GG.scoreName(1, 3), GG.scoreName(2, 5), GG.scoreName(3, 4), GG.scoreName(4, 4), GG.scoreName(5, 4), GG.scoreName(6, 4), GG.scoreName(8, 4)],
  ['Hole in one', 'Albatross', 'Birdie', 'Par', 'Bogey', 'Double bogey', '+4'], 'score names');
eq([GG.toParText(0), GG.toParText(5), GG.toParText(-2)], ['Even', '+5', '-2'], 'to par');
const round = GG.newRound(HP, { tee: 'white', holes: [1, 2, 3], mode: 'meter', seed: 7 });
eq(round.cards.map((c) => [c.n, c.par, c.yds]), [[1, 4, 375], [2, 4, 400], [3, 3, 155]], 'a round’s cards');
Object.assign(round.cards[0], { done: true, score: 5 });
Object.assign(round.cards[1], { done: true, score: 4 });
eq(GG.totals(round), { played: 2, holes: 3, strokes: 9, par: 8, toPar: 1, allPar: 11 }, 'totals so far');

section('Game: a whole round for each player');
function botRound(d, pools, seed) {
  const r = FL.rng(seed), gauss = () => { const u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return HP.holes.map((h) => {
    const H = GG.buildHole(HP, h.n, 'white'), pin = GG.pinFor(H, seed);
    let ball = { x: H.start.x, z: H.start.z, lie: 'tee' }, strokes = 0;
    while (strokes < 2 * h.par) {
      const dd = GG.dist(ball, pin);
      if (ball.lie === 'green') {
        strokes++;
        if (dd * 3 <= GG.TAP_IN) return strokes;
        const pr = GG.putt(dd * 3, gauss() * 0.5, r);
        if (pr.holed) return strokes;
        const q = FL.offsetPoint(ball.x, ball.z, GG.headingTo(ball, pin), pr.along / 3, pr.side / 3);
        ball = { x: q.x, z: q.z, lie: 'green' };
        continue;
      }
      const club = GG.suggestClub(pools, dd, ball.lie), pool = pools[club];
      const aim = GG.aimFor(H, ball, pin, GG.planYds(pool) * GG.lieFactor(club, ball.lie).dist);
      const pw = Math.max(0.05, Math.min(1, GG.powerFor(pool, GG.dist(ball, aim), ball.lie) + gauss() * 0.035));
      const res = GG.playShot(H, ball, aim, GG.adjustShot(GG.pickShot(pool, gauss() * 0.5, r).shot, pw, ball.lie), { pin, equip: d.equipment, rnd: r });
      strokes += 1 + res.penalty;
      if (res.result === 'holed') return strokes;
      ball = res.next.lie === 'fringe' ? Object.assign({}, res.next, { lie: 'green' }) : res.next;
    }
    return 2 * h.par;
  });
}
[[fileData, dadPools, 'Dad'], [m3Data, m3Pools, 'M3']].forEach(([d, pools, name]) => {
  const scores = botRound(d, pools, 21), total = scores.reduce((a, b) => a + b, 0);
  ok(scores.length === 18 && scores.every((s, i) => s >= 1 && s <= 2 * HP.holes[i].par) && total > 72 && total < 130, `${name}: 18 holes played, ${total} on the White tees`);
});
eq(JSON.stringify(botRound(fileData, dadPools, 4)), JSON.stringify(botRound(fileData, dadPools, 4)), 'the same seed plays the same round');


section('Game: the real swing (reading a swipe)');
// A finger's swipe as the pad samples it: rest on the ball, ease down for the backswing,
// maybe pause, speed up through the ball and on a little. Times in s, pixels with y down.
function fakeSwipe(o) {
  o = Object.assign({ back: 0.75, down: 0.25, depth: 1, full: 120, angle: 0, strike: 0, pause: 0, hz: 60, x0: 170, y0: 54, follow: 28, rest: 0.08, stopShort: 0 }, o);
  const D = o.depth * o.full, tan = Math.tan(o.angle * Math.PI / 180), xTop = o.x0 + o.strike - D * tan, yTop = o.y0 + D;
  const tB = o.rest, tTop = tB + o.back, tD = tTop + o.pause, tX = tD + o.down, vEnd = D * 1.6 / o.down, tEnd = tX + o.follow / vEnd + 1.5 / o.hz, out = [];
  for (let i = 0; i * (1 / o.hz) <= tEnd + 1e-9; i++) {
    const t = i / o.hz;
    let x, y;
    if (t < tB) { x = o.x0; y = o.y0; }
    else if (t < tTop) { const u = (t - tB) / o.back, k = u * u * (3 - 2 * u); x = o.x0 + (xTop - o.x0) * k; y = o.y0 + D * k; }
    else if (t < tD) { x = xTop; y = yTop; }
    else if (t < tX) { const u = (t - tD) / o.down; y = yTop - D * Math.pow(u, 1.6); x = xTop + (yTop - y) * tan; }
    else { const over = (t - tX) * vEnd; y = o.y0 - over; x = o.x0 + o.strike + over * tan; }
    if (o.stopShort && t >= tD && y < o.y0 + o.stopShort) break;
    out.push({ t, x, y });
  }
  return out;
}
const PAD = { full: 120, ball: 30 };
const rs = (o, putt) => GG.readSwing(fakeSwipe(o), Object.assign({ putt: !!putt }, PAD));
const s31 = rs({}), s41 = rs({ back: 0.8, down: 0.2 }), s21 = rs({ back: 0.7, down: 0.35 });
ok(s31.ok && Math.abs(s31.ratio - 3) < 0.1 && Math.abs(s31.depth - 1) < 0.01 && Math.abs(s31.angle) < 0.1 && Math.abs(s31.strike) < 0.01, `a 3 : 1 swipe reads 3 : 1 (${s31.ratio.toFixed(2)}), full, straight, out of the middle`);
ok(Math.abs(s41.ratio - 4) < 0.15 && s41.tempo > 0.25 && Math.abs(s21.ratio - 2) < 0.1 && s21.tempo < -0.35, `4 : 1 is quick (${s41.ratio.toFixed(2)}), 2 : 1 slow (${s21.ratio.toFixed(2)})`);
ok([[0.6, 0.2], [1.5, 0.5], [0.45, 0.15]].every(([b, d]) => Math.abs(rs({ back: b, down: d }).ratio - 3) < 0.15), 'the tempo is the ratio, whatever the pace');
const sP = rs({ pause: 0.3 });
ok(Math.abs(sP.pause - 0.3) < 0.03 && Math.abs(sP.ratio - 3) < 0.15, `a pause at the top counts in neither half (${sP.pause.toFixed(2)} s, ${sP.ratio.toFixed(2)} : 1)`);
ok(Math.abs(rs({ hz: 120 }).ratio - 3) < 0.1, 'the same on a 120 Hz screen');
eq([rs({ angle: 12 }).angle, rs({ angle: -8 }).angle].map((a) => Math.round(a)), [12, -8], 'the swipe’s angle, right of straight up');
eq(Math.round(rs({ strike: 21 }).strike * 10) / 10, 0.7, 'where it came back through: 21 px right is 0.7 of a ball');
eq([rs({ depth: 0.5, back: 0.5, down: 0.25 }).depth, rs({ depth: 1.2 }).depth].map((v) => Math.round(v * 100) / 100), [0.5, 1.2], 'how far back it went');
eq([GG.tempoTarget(1), GG.tempoTarget(0.3), GG.tempoTarget(0.575), GG.tempoTarget(1, true)], [3, 2, 2.5, 2], 'the tempo goal: 3 : 1 full, 2 : 1 short and for a putt');
eq([GG.powerOfDepth(0.6), GG.powerOfDepth(1), GG.powerOfDepth(1.2), GG.powerOfDepth(1.4)], [0.6, 1, 1.05, 1.06], 'power: the backswing, and only a little more past full');
eq([GG.readSwing([], PAD).why, GG.readSwing(fakeSwipe({ depth: 0.03 }), PAD).why, GG.readSwing(fakeSwipe({ stopShort: 40 }), PAD).why], ['still', 'noBack', 'noThrough'], 'not a swing: no movement, no backswing, or never back up through the ball');
const flick = GG.readSwing(fakeSwipe({ back: 0.6, down: 0.12, stopShort: 8 }), PAD);
ok(flick.ok && flick.ratio > 4, 'a quick flick that leaves the glass just short of the ball still counts');

section('Game: the real swing (face, path and the ball-flight laws)');
const d7 = dadPools['7i'], d5 = dadPools['5hy'], m8 = m3Pools['8i'];
const pr5 = GG.swingProfile(d5), pr8 = GG.swingProfile(m8);
ok(pr5.face > 2 && pr5.face > pr5.path && GG.swingProfile(d5) === pr5, `Dad’s 5 hybrid: the face ${pr5.face.toFixed(1)}° open, more than the path (${pr5.path.toFixed(1)}°): it starts right and fades`);
ok(pr8.path > 2 && pr8.face < pr8.path, `M3’s 8 iron: the path ${pr8.path.toFixed(1)}° in-to-out, the face shut to it: a draw`);
ok(Object.keys(GG.LAW).every((c) => GG.LAW[c][0] >= 0.6 && GG.LAW[c][0] <= 0.9) && GG.clubLaw('Driver').curve > GG.clubLaw('7i').curve && GG.clubLaw('7i').curve > GG.clubLaw('SW').curve,
  'the face sets most of the start line; a driver curves most for its face to path, a wedge least');
const still = (pool, sw, o) => GG.swingShot(pool, sw, Object.assign({ still: true, equip: fileData.equipment }, o || {})).rep;
const p0 = still(d7, s31), pQ = still(d7, s41), pS = still(d7, s21);
ok(pQ.face < p0.face - 2 && pQ.start < p0.start - 1.5 && pS.face > p0.face + 2 && pS.start > p0.start + 1.5, `quick from the top shuts the face (${(pQ.face - p0.face).toFixed(1)}°) and starts it left; slow opens it and starts it right`);
const rebuilt = (pool, rep, sw) => { const shot = GG.swingShot(pool, sw, { still: true }).shot; return GG.facePathOf(shot); };
const fp = rebuilt(d7, pQ, s41);
ok(Math.abs(fp.face - pQ.face) < 0.05 && Math.abs(fp.path - pQ.path) < 0.05, 'a shot built from a face and a path reads back as the same face and path');
const pIn = still(d7, rs({ angle: 12 })), pOut = still(d7, rs({ angle: -12 }));
ok(pIn.path > p0.path + 2.5 && pIn.curve < p0.curve - 5 && pOut.path < p0.path - 2.5 && pOut.curve > p0.curve + 5, `up and to the right is in-to-out and curves it left (${(pIn.curve - p0.curve).toFixed(0)} yds); up and to the left curves it right`);
ok(Math.abs(pIn.start - p0.start) < Math.abs(pQ.start - p0.start), 'the path moves the start line far less than the face does');
const drvM3 = m3Pools.Driver, w = still(drvM3, rs({ angle: 12 })), w0 = still(drvM3, s31), pw = still(dadPools.PW, rs({ angle: 12 })), pw0 = still(dadPools.PW, s31);
ok((w0.curve - w.curve) / w0.carry > 2 * (pw0.curve - pw.curve) / pw0.carry, 'the same swipe curves a driver more than twice as much as a wedge, for its carry');
const lefty = still(d7, s41, { hand: 'L' });
ok(lefty.start > p0.start + 1.5 && lefty.face < 0 && still(d7, rs({ angle: 12 }), { hand: 'L' }).path < 0, 'left-handed: quick shuts the face and starts it right; up and to the right is out-to-in');
eq([GG.shapeOf(0, 0, 150, 1), GG.shapeOf(-3, 0, 150, 1), GG.shapeOf(2.5, -6, 150, 1), GG.shapeOf(-2, 14, 150, 1), GG.shapeOf(0.5, -13, 150, 1), GG.shapeOf(-3, 0, 150, -1)],
  ['Straight', 'Pull', 'Push-draw', 'Pull-slice', 'Hook', 'Push'], 'shapes, for his hand');
const carryOf = (pool, sw) => FL.trajectory(GG.swingShot(pool, sw, { still: true }).shot, GG.flightOpts(pool.club)).carry;
ok(Math.abs(carryOf(d7, s31) - d7.pure) / d7.pure < 0.06 && Math.abs(carryOf(d7, rs({ depth: 0.5, back: 0.5, down: 0.25 })) / carryOf(d7, s31) - 0.5) < 0.06, `a perfect full swing carries his pure-strike carry (${carryOf(d7, s31).toFixed(0)} of ${d7.pure}); half back, about half as far`);
eq(JSON.stringify(GG.swingShot(d7, s41, { still: true })), JSON.stringify(GG.swingShot(d7, s41, { still: true })), 'a practice swing is the same every time');
const allow = GG.shapeAllowance(d5, 1, 'fairway', { equip: fileData.equipment });
ok(allow.side > 8 && /fade|slice/i.test(allow.shape), `the aim allows for his shape: Dad’s 5 hybrid finishes ${allow.side.toFixed(0)} yds right (${allow.shape})`);

section('Game: the real swing (strikes and mis-hits)');
rnd = FL.rng(31);
const kinds = (pool, sw, n) => { const k = {}; for (let i = 0; i < n; i++) { const r = GG.swingShot(pool, sw, { rnd }).rep; k[r.mis || 'solid'] = (k[r.mis || 'solid'] || 0) + 1; } return k; };
const kR = kinds(d7, rs({ back: 0.75, down: 0.12 }), 200), kS = kinds(d7, rs({ back: 0.75, down: 0.5 }), 200), kH = kinds(d7, rs({ strike: 80 }), 200), kT = kinds(d7, rs({ strike: -80 }), 200), kP = kinds(d7, s31, 200);
ok(kR.thin > 40 && !kR.fat && kS.fat > 40 && !kS.thin, `rushed, he thins it (${kR.thin} of 200); slow, he hits it fat (${kS.fat})`);
ok(kH.shank > 30 && !kH.toe && kT.toe > 30 && !kT.shank && kP.solid === 200, 'way off the heel, a shank; off the toe, a weak one; a perfect swing is always solid');
const shank = GG.swingShot(d7, rs({ strike: 80 }), { rnd: FL.rng(2) });
const sh = Array.from({ length: 40 }, () => GG.swingShot(d7, rs({ strike: 80 }), { rnd })).filter((x) => x.rep.mis === 'shank');
ok(sh.length && sh.every((x) => x.rep.start > 15 && x.rep.carry < 0.6 * d7.pure), 'a shank shoots off to the right, short');
const qOf = (o) => GG.strikeOf(rs(o), GG.SWING.normal).q;
ok(qOf({}) < 0.1 && qOf({ back: 0.8, down: 0.2 }) > 0.5 && qOf({ depth: 1.25 }) > 1 && qOf({ back: 0.15, down: 0.05 }) > 0.5, 'the strike: pure with a good swing, worse rushed, past full or snatched back');
const best = Array.from({ length: 60 }, () => GG.swingShot(d7, s31, { rnd }).shot.carry_yds), worse = Array.from({ length: 60 }, () => GG.swingShot(d7, s41, { rnd }).shot.carry_yds);
ok(best.reduce((a, b) => a + b) / 60 > worse.reduce((a, b) => a + b) / 60 + 3, 'the better the swing, the better struck: a good tempo carries further');
const tipsQ = GG.swingTips(still(d7, rs({ back: 0.8, down: 0.18 }))), tipsOut = GG.swingTips(pOut), tipsOver = GG.swingTips(still(d7, rs({ depth: 1.15 })));
ok(tipsQ.length && /quick from the top/.test(tipsQ[0]) && /left/.test(tipsQ[0]) && /out-to-in/.test(tipsOut.join(' ')) && /Full line/.test(tipsOver.join(' ')) && !GG.swingTips(p0).length,
  'the tips: quick from the top (it went left), out-to-in, past full; none for a perfect swing');
ok(/face 3\.\d° open/.test(GG.ownShapeText(still(d5, s31), '5 hybrid')) && GG.ownShapeText(still(d7, s31), '7 iron') === '', 'what a club usually does, when it’s worth saying');

section('Game: the real swing (putting)');
rnd = FL.rng(17);
const pDepth = (ft) => GG.puttDepth(ft), pSwipe = (ft, o) => rs(Object.assign({ depth: pDepth(ft), back: 0.35 + 0.45 * pDepth(ft), down: (0.35 + 0.45 * pDepth(ft)) / 2, follow: 20 }, o), true);
ok([3, 10, 25, 50].every((ft) => Math.abs(GG.puttLength(GG.puttDepth(ft)) - ft - 1.2) < 1e-9) && GG.puttDepth(40) > GG.puttDepth(10), 'the backstroke for a putt rolls it a foot past; a longer putt needs a longer one');
const putts = (ft, sw, n) => Array.from({ length: n }, () => GG.puttSwing(ft, sw, rnd, 'green'));
const makesP = (ft, sw) => putts(ft, sw, 300).filter((x) => x.holed).length / 300;
const m4 = makesP(4, pSwipe(4)), m10s = makesP(10, pSwipe(10)), m25 = makesP(25, pSwipe(25));
ok(m4 > 0.8 && m10s > 0.3 && m10s < 0.75 && m25 < 0.35, `a perfect stroke: 4 ft ${Math.round(m4 * 100)}%, 10 ft ${Math.round(m10s * 100)}%, 25 ft ${Math.round(m25 * 100)}%`);
const jab = GG.puttSwing(10, pSwipe(10, { down: (0.35 + 0.45 * pDepth(10)) / 3.2 }), rnd, 'green', { still: true }).rep, dead = GG.puttSwing(10, pSwipe(10, { down: (0.35 + 0.45 * pDepth(10)) / 1.3 }), rnd, 'green', { still: true }).rep;
ok(jab.past > 2 && dead.past < -0.5, `a jabbed stroke runs past (${jab.past.toFixed(1)} ft), a slow one dies short (${dead.past.toFixed(1)} ft)`);
const pushP = GG.puttSwing(10, pSwipe(10, { angle: 12 }), rnd, 'green', { still: true }).rep;
ok(pushP.start > 1 && putts(12, pSwipe(12), 50).every((x) => x.holed ? x.along === 12 : x.along > 0), 'swiped up to the right, it starts right; a putt goes forward, and a holed one ends at the hole');

section('Game: a whole round with the real swing');
function swingRound(d, pools, seed) {
  const r = FL.rng(seed), gauss = () => { const u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const swipe = (power, putt) => {
    const depth = Math.max(0.07, power + gauss() * 0.03), back = 0.55 + 0.3 * Math.min(1, depth);
    return GG.readSwing(fakeSwipe({ back, down: back / (GG.tempoTarget(depth, putt) * Math.exp(gauss() * 0.15)), depth, angle: gauss() * 5, strike: gauss() * 15 }), Object.assign({ putt }, PAD));
  };
  return HP.holes.map((h) => {
    const H = GG.buildHole(HP, h.n, 'white'), pin = GG.pinFor(H, seed);
    let ball = { x: H.start.x, z: H.start.z, lie: 'tee' }, strokes = 0;
    while (strokes < 2 * h.par) {
      const dd = GG.dist(ball, pin);
      if (ball.lie === 'green') {
        strokes++;
        if (dd * 3 <= GG.TAP_IN) return strokes;
        const pr = GG.puttSwing(dd * 3, swipe(Math.min(1.2, GG.puttDepth(dd * 3)), true), r, 'green');
        if (pr.holed) return strokes;
        const q = FL.offsetPoint(ball.x, ball.z, GG.headingTo(ball, pin), pr.along / 3, pr.side / 3);
        ball = { x: q.x, z: q.z, lie: 'green' };
        continue;
      }
      const club = GG.suggestClub(pools, dd, ball.lie), pool = pools[club];
      const target = GG.aimFor(H, ball, pin, GG.planYds(pool) * GG.lieFactor(club, ball.lie).dist), power = GG.powerFor(pool, GG.dist(ball, target), ball.lie);
      const side = GG.shapeAllowance(pool, power, ball.lie).side, aim = Math.abs(side) >= 3 ? FL.offsetPoint(target.x, target.z, GG.headingTo(ball, target), 0, -side) : target;
      const res = GG.playShot(H, ball, aim, GG.swingShot(pool, swipe(power, false), { lie: ball.lie, rnd: r }).shot, { pin, equip: d.equipment, rnd: r });
      strokes += 1 + res.penalty;
      if (res.result === 'holed') return strokes;
      ball = res.next.lie === 'fringe' ? Object.assign({}, res.next, { lie: 'green' }) : res.next;
    }
    return 2 * h.par;
  });
}
[[fileData, dadPools, 'Dad'], [m3Data, m3Pools, 'M3']].forEach(([d, pools, name]) => {
  const scores = swingRound(d, pools, 8), total = scores.reduce((a, b) => a + b, 0);
  ok(scores.length === 18 && scores.every((x, i) => x >= 1 && x <= 2 * HP.holes[i].par) && total > 72 && total < 130, `${name}: 18 holes with the real swing, ${total} on the White tees`);
});
eq(JSON.stringify(swingRound(m3Data, m3Pools, 5)), JSON.stringify(swingRound(m3Data, m3Pools, 5)), 'the same seed plays the same round');


section('Game: the shot he means to hit');
{
// Which shots are on offer: none on the green; from a bunker near the green a splash; under
// the trees a punch (hooked or cut if need be); round the green a pitch, chip or flop; full
// shots the rest, with a spinner only off a clean lie within 140.
eq([GG.shotTypes({ lie: 'green', d: 5, toGreen: 0 }), GG.shotTypes({ lie: 'bunker', d: 25, toGreen: 4 }), GG.shotTypes({ lie: 'bunker', d: 45, toGreen: 35 }), GG.shotTypes({ lie: 'trees', d: 200, toGreen: 180 }), GG.shotTypes({ lie: 'fairway', d: 30, toGreen: 18 })],
  [[], ['splash', 'normal'], ['normal', 'low'], ['punch', 'draw', 'fade'], ['pitch', 'chip', 'flop']], 'the shots on offer: on the green, in the sand by the green and 45 yds out, under the trees and round the green');
eq([GG.shotTypes({ lie: 'fairway', d: 160, toGreen: 150 }), GG.shotTypes({ lie: 'fairway', d: 120, toGreen: 110 }).indexOf('spinner') >= 0, GG.shotTypes({ lie: 'rough', d: 120, toGreen: 110 }).indexOf('spinner') >= 0],
  [['normal', 'draw', 'fade', 'high', 'low'], true, false], 'full shots, and a spinner only from a clean lie in range');
eq([GG.shotFits('flop', 'SW'), GG.shotFits('flop', '7i'), GG.shotFits('splash', 'PW'), GG.shotFits('spinner', '9i'), GG.shotFits('spinner', '7i'), GG.shotFits('chip', '8i'), GG.shotFits('chip', 'Driver'), GG.shotFits('chip', '3w'), GG.shotFits('draw', 'Driver')],
  [true, false, true, true, false, true, false, false, true], 'a flop or a splash needs a wedge, a spinner a short iron, a chip anything but a wood');
eq([GG.clubForShot('flop', m3Pools, '7i'), GG.clubForShot('chip', m3Pools, 'SW'), GG.clubForShot('chip', m3Pools, '9i'), GG.clubForShot('spinner', m3Pools, '6i'), GG.clubForShot('draw', m3Pools, 'Driver')],
  ['SW', '8i', '9i', 'PW', 'Driver'], 'the club a shot wants: his most lofted wedge to flop, one that runs to chip');
// A draw's setup: the ball starts right by as much as it curves back, so it finishes on line.
const law7 = GG.clubLaw('7i'), suD = GG.shapeSetup(-0.06, '7i'), startD = law7.face * suD.face + (1 - law7.face) * suD.path;
ok(Math.abs(startD - Math.atan(0.06) * 180 / Math.PI) < 1e-9 && Math.abs(law7.curve * (suD.face - suD.path) + 0.06) < 1e-9 && suD.path > suD.face,
  `a 7-iron draw: face ${suD.face.toFixed(1)}° and path ${suD.path.toFixed(1)}° right, so it starts ${startD.toFixed(1)}° right and curves 6% of its carry back`);
eq(GG.shapeSetup(0, '7i'), { face: 0, path: 0 }, 'no shape, no change to the setup');
// Each shot's flight, from a straight 7-iron (128 carry, 138 total, 70 ft apex, 45° landing).
const base7 = { club: '7i', carry_yds: 128, total_yds: 138, launch_deg: 18, apex_ft: 70, landing_deg: 45, hang_time_s: 6, curve_ft: 0, offline_ft: 0, ball_speed_mph: 110 };
const ty = (t, o) => GG.typeShot(base7, t, (o || {}).hand || 'R', (o || {}).lie || 'fairway', (o || {}).q != null ? o.q : 0.2);
const tD = ty('draw'), tF = ty('fade'), tH = ty('high'), tL = ty('low'), tLL = ty('draw', { hand: 'L' });
ok(tD.curve_ft / 3 < -7 && Math.abs(tD.offline_ft / 3) < 1.5 && tF.curve_ft / 3 > 7 && Math.abs(tF.offline_ft / 3) < 1.5, `a draw curves ${(tD.curve_ft / 3).toFixed(1)} yds left and a fade ${(tF.curve_ft / 3).toFixed(1)} right, both finishing on the line`);
ok(tLL.curve_ft > 0 && tD.total_yds > base7.total_yds && tF.total_yds < tD.total_yds, 'a left-hander’s draw curves right; a draw runs on, a fade stops sooner');
ok(tH.apex_ft > 80 && tH.landing_deg > 50 && tH.carry_yds < 128 && tH.total_yds - tH.carry_yds < 10, `high: up to ${Math.round(tH.apex_ft)} ft, down at ${tH.landing_deg}°, a little shorter, less roll`);
ok(tL.apex_ft < 40 && tL.landing_deg < 40 && tL.total_yds - tL.carry_yds > 15, `low: ${Math.round(tL.apex_ft)} ft high and running ${Math.round(tL.total_yds - tL.carry_yds)} yds`);
const baseSW = { club: 'SW', carry_yds: 70, total_yds: 73, launch_deg: 30, apex_ft: 60, landing_deg: 50, hang_time_s: 5, curve_ft: 0, offline_ft: 0 };
const tyW = (t, lie, q) => GG.typeShot(baseSW, t, 'R', lie || 'fairway', q != null ? q : 0.2);
const sSpin = tyW('spinner'), sLoose = tyW('spinner', 'fairway', 0.6), sRough = tyW('spinner', 'rough'), sFlop = tyW('flop'), sSplash = tyW('splash'), sChip = tyW('chip');
ok(sSpin.spun && sSpin.total_yds < sSpin.carry_yds && !sLoose.spun && sLoose.total_yds > sLoose.carry_yds && sRough.total_yds - sRough.carry_yds > 3,
  'a spinner struck pure spins back; not crisp, it releases; from the rough it comes out hot and runs');
ok(sFlop.carry_yds < 35 && sFlop.landing_deg >= 65 && sFlop.apex_ft / sFlop.carry_yds > 2 * baseSW.apex_ft / baseSW.carry_yds, `a full-swing flop carries ${Math.round(sFlop.carry_yds)} yds and lands at ${sFlop.landing_deg}°`);
ok(Math.abs(sSplash.carry_yds - 35) < 0.01 && sChip.total_yds > 1.4 * sChip.carry_yds, 'the sand takes half a splash; a chip rolls most of the way');
ok(['normal', 'pitch', 'punch'].every((t) => GG.typeShot(base7, t, 'R', 'fairway', 0.2) === base7 && GG.plainShot(t)) && !GG.plainShot('draw'), 'a normal shot, a pitch and a punch (the trees make it one) change nothing');
// How far a full swing goes with each, so the power allows for it.
ok(GG.shotReach('chip', 100, 8, '8i') > 1.3 && GG.shotReach('chip', 70, 3, 'SW') < 1.1 && GG.shotReach('high', 128, 10, '7i') < 1 && GG.shotReach('normal', 128, 10, '7i') === 1, 'a chip with an 8 iron runs well past a normal shot; with a sand wedge it goes about as far');
ok(GG.powerFor(m3Pools['8i'], 20, 'fairway', 'chip') < GG.powerFor(m3Pools['8i'], 20, 'fairway') * 0.8, 'a 20-yd chip needs less swing than a 20-yd pitch with the same club');
// Through the real swing: the setup is built in, a perfect swing plays the shot, and the
// report says what was planned.
const stR = (pool, t, o) => GG.swingShot(pool, rs({}), Object.assign({ still: true, type: t }, o || {})).rep;
const r0 = stR(m3Pools['7i'], 'normal'), rD = stR(m3Pools['7i'], 'draw'), rF = stR(m3Pools['7i'], 'fade');
ok(rD.curve < r0.curve - 5 && rD.start > r0.start + 2 && rF.curve > r0.curve + 5 && rF.start < r0.start - 2 && rD.type === 'draw' && Math.abs(rD.plan.path - GG.shapeSetup(-0.06, '7i').path) < 1e-9,
  `a perfect swing set up for a draw starts ${(rD.start - r0.start).toFixed(1)}° further right and curves ${(r0.curve - rD.curve).toFixed(1)} yds further left than his normal one`);
// Committed to a shape, his miss the other way is halved: over 400 swings, a fade finishes
// right of where his normal shot does, and a draw left, as he planned.
const sideAvg = (t) => { const r = FL.rng(7); let sum = 0; for (let i = 0; i < 400; i++) sum += GG.swingShot(m3Pools['7i'], s31, { rnd: r, type: t }).rep.side; return sum / 400; };
const sN = sideAvg('normal'), sFd = sideAvg('fade'), sDr = sideAvg('draw');
ok(sFd > sN + 0.2 && sDr < sN - 0.2, `the one-way miss: on average a fade finishes ${(sFd - sN).toFixed(1)} yds right of his normal shot, a draw ${(sN - sDr).toFixed(1)} left`);
const rSp = GG.swingShot(m3Pools.PW, rs({}), { still: true, type: 'spinner', lie: 'fairway' });
ok(rSp.rep.checked && !rSp.rep.spun && rSp.shot.total_yds >= rSp.shot.carry_yds && rSp.shot.total_yds - rSp.shot.carry_yds < 4, 'a pure wedge set up to spin at M3’s speed (about 76 mph) checks up instead of backing up');
const fastSW = Object.assign({}, baseSW, { ball_speed_mph: 90 }), slowSW = Object.assign({}, baseSW, { ball_speed_mph: 70 });
eq([GG.typeShot(fastSW, 'spinner', 'R', 'fairway', 0.2).spun, GG.typeShot(slowSW, 'spinner', 'R', 'fairway', 0.2).spun, GG.typeShot(slowSW, 'spinner', 'R', 'fairway', 0.2).checked],
  [true, undefined, true], 'a wedge backs up off a fast strike (85+ mph); a slower pure one checks');
eq(GG.shotVerdict({ type: 'spinner', checked: true }), { ok: true, text: 'It bit and checked up. A faster swing spins it back.' }, 'a checked spinner came off');
// Did it come off?
eq([GG.shotVerdict({ type: 'draw', curve: -8, carry: 150, hand: 'R' }).ok, GG.shotVerdict({ type: 'draw', curve: 6, carry: 150, hand: 'R' }).text, GG.shotVerdict({ type: 'draw', curve: 8, carry: 150, hand: 'L' }).ok, GG.shotVerdict({ type: 'fade', curve: -6, carry: 150, hand: 'R' }).text],
  [true, 'It didn’t draw: the face was open to the path.', true, 'It didn’t fade: the face was shut to the path.'], 'a draw that drew, one that faded instead, a left-hander’s draw, a fade that drew');
eq([GG.shotVerdict({ type: 'spinner', spun: true }).ok, GG.shotVerdict({ type: 'spinner', spun: false, lie: 'rough' }).text, GG.shotVerdict({ type: 'flop', mis: 'thin' }).text, GG.shotVerdict({ type: 'flop', mis: 'fat' }).text, GG.shotVerdict({ type: 'chip', mis: 'shank' }).text, GG.shotVerdict({ type: 'normal' }), GG.shotVerdict({ type: 'punch' })],
  [true, 'From the rough you can’t spin it: it came out hot and ran.', 'Skulled the flop: it shot across the green.', 'Chunked the flop: it barely moved.', 'A mis-hit, so the chip never had a chance.', null, null], 'spun back, the flier from the rough, the flop’s two mis-hits, and nothing to say for a normal shot');
// The words for his hand: a left-hander's draw starts left and curves right.
ok(/starts right/.test(GG.shotSay('draw', 'R')) && /starts left/.test(GG.shotSay('draw', 'L')) && /out to the left/.test(GG.shotSay('draw', 'L')) && GG.shotSay('flop', 'L') === GG.SHOTS.flop.say, 'the words swap sides for a left-hander, only where they name one');

}

section('Game: which shot to play (thinking like a golfer)');
{
const full = ['normal', 'draw', 'fade', 'high', 'low'], none = { left: { pen: 0, all: 0, what: '' }, right: { pen: 0, all: 0, what: '' } };
const sg = (o) => GG.suggestShot(Object.assign({ lie: 'fairway', d: 300, toGreen: 280, room: 15, reach: 180, club: 'Driver', hand: 'R', types: full, beside: none, bend: 0 }, o));
const side = (L, R) => ({ left: Object.assign({ pen: 0, all: 0, what: '' }, L), right: Object.assign({ pen: 0, all: 0, what: '' }, R) });
eq([sg({ types: ['splash', 'normal'] }).type, sg({ types: ['punch', 'draw', 'fade'] }).type, sg({ treesLow: true }).type, sg({ treesHigh: true }).type], ['splash', 'punch', 'low', 'high'], 'splash out, punch out, under trees in the way or over them');
const near = { types: ['pitch', 'chip', 'flop'], d: 25, reach: 70, club: 'SW' };
eq([sg(Object.assign({ overSand: true, room: 3 }, near)).type, sg(Object.assign({ overSand: true, room: 7 }, near)).type, sg(Object.assign({ toGreen: 6, room: 15, chipClub: '8i' }, near)).type, sg(Object.assign({ toGreen: 6, room: 15, chipClub: null }, near)).type, sg(Object.assign({ overSand: true, room: 14, toGreen: 12 }, near)).type, sg(Object.assign({ toGreen: 6, room: 4, chipClub: '9i' }, near)).type],
  ['flop', 'pitch', 'chip', 'pitch', 'pitch', 'pitch'], 'round the green: flop only to a pin tucked right over the sand, chip when a club lands it on the green, otherwise pitch');
// The chip club: the least lofted that still lands it a yard and a half on, as a golfer picks it.
eq([GG.chipClub(m3Pools, 25, 2), GG.chipClub(m3Pools, 25, 4), GG.chipClub(m3Pools, 25, 7), GG.chipClub(m3Pools, 30, 12), GG.chipClub(m3Pools, 30, 15), GG.chipClub(m3Pools, 20, 18)], ['6i', '8i', 'SW', 'SW', null, null], 'chip with a 6 iron from just off, more loft from further off, and not at all when even a sand wedge can’t land it on');
eq(['SW', 'PW', '8i', '6i'].map((c) => Math.round(GG.chipRun(c) * 10) / 10), [1, 2.2, 3.2, 4], 'how far a chip rolls for each yard it carries: the chipping ratios golfers are taught (1 : 1 sand wedge, 1 : 2 pitching wedge, 1 : 3 eight iron, 1 : 4 six iron)');
ok(['6i', '7i', '8i', '9i', 'PW', 'SW'].map((c) => GG.chipShare(m3Pools[c])).every((v, i, a) => !i || v > a[i - 1]), 'the more loft, the more of a chip is carry');
eq([GG.clubForShot('chip', m3Pools, 'SW', { d: 25, toGreen: 4 }), GG.clubForShot('chip', m3Pools, 'SW', { d: 20, toGreen: 18 })], ['8i', '8i'], 'tapping Chip switches to the club that lands it on the green');
// A chip's stroke: his biggest goes about 50 yds with any club, so 20 yds is a real stroke.
ok(['6i', '8i', 'PW'].every((c) => Math.abs(GG.strokeFor(m3Pools[c], 20, 'fairway', 'chip') - 0.4) < 0.01) && GG.strokeFor(m3Pools['8i'], 20, 'fairway') < 0.2, 'a 20-yd chip is a 40% stroke with any club (with a normal swing it would be a twitch)');
const chipSh = GG.swingShot(m3Pools['8i'], rs({ depth: 0.4, back: 0.5, down: 0.25 }), { still: true, type: 'chip' }).shot;
ok(Math.abs(chipSh.total_yds - 20) < 2 && Math.abs(chipSh.total_yds / chipSh.carry_yds - 1 - GG.chipRun('8i')) < 0.01, `a 40% chip stroke with an 8 iron: ${chipSh.carry_yds.toFixed(1)} carry, ${chipSh.total_yds.toFixed(1)} total`);
const water = side({ pen: 6, all: 6, what: 'water' }, {}), ob = side({}, { pen: 4, all: 4, what: 'ob' });
eq([sg({ beside: water }).type, sg({ beside: water, hand: 'L' }).type, sg({ beside: ob }).type, sg({ beside: water }).why], ['fade', 'draw', 'draw', 'water on the left: curve it away from it'],
  'curve it away from water or out of bounds: a fade for a right-hander, a draw for a left-hander');
eq([sg({ beside: water, ownCurve: 6 }), sg({ beside: water, ownCurve: -6 }).type, sg({ beside: water, ownCurve: 1 }).type, sg({ beside: water, hand: 'L', ownCurve: 5 }).why],
  [{ type: 'normal', why: 'water on the left: your usual fade curves away from it' }, 'fade', 'fade', 'water on the left: your usual draw curves away from it'],
  'play your usual shape: when his normal shot already curves away from the trouble (3 yds or more), that’s the shot');
eq(sg({ beside: side({}, { all: 8, what: 'trees' }), ownCurve: -5 }), { type: 'normal', why: 'trees down the right: your usual draw curves away from them' }, 'the same away from trees');
eq([sg({ bend: -1 }).type, sg({ bend: 1 }).type, sg({ bend: -1, hand: 'L' }).type, sg({ bend: -1, beside: side({}, { pen: 5, all: 5, what: 'water' }) }).type, sg({ bend: -1, beside: water }).type],
  ['draw', 'fade', 'fade', 'draw', 'fade'], 'round the corner, unless that curves it toward water');
eq([sg({ beside: side({}, { all: 4, what: 'trees' }) }).type, sg({ beside: side({ all: 3 }, { all: 4, what: 'trees' }) }).type, sg({ beside: side({}, { all: 4, what: 'trees' }) }).why],
  ['draw', 'normal', 'trees down the right: curve it away from them'], 'away from trees when one side is clearly worse; trees down both sides, just hit it');
const appr = { d: 110, reach: 120, club: 'PW', types: full.concat('spinner'), spinSpeed: 92 };
eq([sg(Object.assign({ overSand: true, room: 9 }, appr)).type, sg(Object.assign({ room: 5 }, appr)).type, sg(Object.assign({ room: 20, bend: -1 }, appr)).type, sg(Object.assign({ overSand: true, room: 9 }, appr, { d: 300, reach: 180, club: 'Driver' })).type],
  ['high', 'spinner', 'normal', 'normal'], 'approaches: high over a bunker to a tucked pin, a spinner to a tight one; no shaping a wedge; the pin out of reach, no high shot for a bunker by it');
eq([sg(Object.assign({ room: 5 }, appr, { spinSpeed: 76 })).type, sg(Object.assign({ room: 5 }, appr, { spinSpeed: null })).type, m3Pools.PW.pureSpeed < GG.SPIN.back], ['normal', 'normal', true],
  'no spinner suggested to a wedge too slow to back it up (M3’s pure PW is under 85 mph)');
eq(GG.suggestShot({ lie: 'green', d: 5, toGreen: 0 }), null, 'no suggestion on the green');
// The trouble on the real course, either side of his drive.
const besideOf = (n, club) => { const H = GG.buildHole(HP, n, 'white'), pin = GG.pinFor(H, 9), b = { x: H.start.x, z: H.start.z, lie: 'tee' }, tg = GG.aimFor(H, b, pin, m3Pools[club].full, m3Pools[club].landing); return GG.worseSide(GG.troubleBeside(H, b, tg)); };
eq([besideOf(12, 'Driver'), besideOf(17, '3w')], [{ side: -1, pen: true, what: 'ob' }, { side: -1, pen: true, what: 'water' }], 'out of bounds down the left of the 12th, Lake Merced left of the 17th');
eq([GG.worseSide(side({ pen: 5 }, { pen: 4 })), GG.worseSide(side({ pen: 1 }, {})), GG.worseSide(side({ all: 2.4 }, {}))], [null, null, null], 'trouble on both sides, or not much of it: no side is worse');
}

section('Game: swinging the phone (reading its gyroscope)');
{
  // A phone swung like a club, as its gyroscope reports it: body-frame rates (°/s) about
  // 60 times a second. The world: T toward the target, U up; the shaft up toward the
  // hands. The swing turns about n = shaft × T, back to `turn`°, then down through impact
  // `down` s after the top; the face rolls open on the way back (`roll`°) and back to `face`°
  // open; a downswing plane tilted about the target line makes a path (`path`°).
  const phoneSwing = (o) => {
    o = Object.assign({ hand: 'R', turn: 240, back: 0.8, down: 0.8 / 3, pause: 0, roll: 70, face: 0, path: 0, hz: 60, hold: 'upright', screen: 'target', lie: 60, follow: 120, gravity: 'up', pin: false, pw: 2 }, o);
    const h = o.hand === 'L' ? -1 : 1, R = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (a) => { const m = Math.hypot(a[0], a[1], a[2]); return [a[0] / m, a[1] / m, a[2] / m]; }, sc = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    const add = (...vs) => vs.reduce((t, v) => [t[0] + v[0], t[1] + v[1], t[2] + v[2]], [0, 0, 0]);
    const U = [0, 0, 1], T = [-h, 0, 0], W = [0, 1, 0], s0 = unit([0, -Math.cos(o.lie * R), Math.sin(o.lie * R)]), n = unit(cross(s0, T));
    const z = o.screen === 'target' ? T : sc(T, -1);
    let M = o.hold === 'upright' ? [cross(s0, z), s0, z] : [s0, cross(z, s0), z];
    const rot = (v, ax, a) => { const k = unit(ax), c = Math.cos(a), sn = Math.sin(a); return add(sc(v, c), sc(cross(k, v), sn), sc(k, dot(k, v) * (1 - c))); };
    // the downswing speeds up from rest at the top (o.pw 2: evenly, as a club does)
    const tB = o.back, tP = tB + o.pause, tI = tP + o.down, vI = o.turn * o.pw / o.down, tF = o.follow ? 2 * o.follow / vI : 0;
    const th = (t) => t <= 0 ? 0 : t <= tB ? o.turn * (t / tB) * (t / tB) * (3 - 2 * t / tB) : t <= tP ? o.turn : t <= tI ? o.turn * (1 - Math.pow((t - tP) / o.down, o.pw))
      : (t - tI >= tF ? -o.follow : -(vI * (t - tI) - vI * (t - tI) * (t - tI) / (2 * tF)));
    const roll = (t) => (t <= tP ? o.roll * th(t) / o.turn : o.face + (o.roll - o.face) * th(t) / o.turn);  // and on through impact at the same rate
    const out = [], dt = 0.0005;
    let t = -0.35, next = t, truth = null, prev = 0;
    while (t < tI + tF + 0.15) {
      const thd = (th(t + dt / 2) - th(t - dt / 2)) / dt * R, rd = (roll(t + dt / 2) - roll(t - dt / 2)) / dt * R, sNow = o.hold === 'upright' ? M[1] : M[0];
      const w = add(sc(n, thd), sc(sNow, -h * rd), sc(T, thd < 0 && t > tP && t <= tI + 0.05 ? h * Math.tan(o.path * R) * thd : 0));
      const now = th(t);
      if (!truth && t > tP && prev > 0 && now <= 0) { const F = o.screen === 'target' ? M[2] : sc(M[2], -1), v = cross(w, sc(sNow, -1)); truth = { face: Math.atan2(dot(F, W), dot(F, T)) / R, path: Math.atan2(dot(v, W), dot(v, T)) / R }; }
      prev = now;
      if (t >= next) {
        const wb = [dot(w, M[0]), dot(w, M[1]), dot(w, M[2])].map((v) => (o.pin ? Math.max(-2000, Math.min(2000, v / R * 1.6)) : v / R));
        const g = [dot(U, M[0]), dot(U, M[1]), dot(U, M[2])].map((v) => v * 9.81 * (o.gravity === 'ios' ? -1 : 1));
        out.push(o.gravity !== 'none' && t < 0 ? { t: t + 1, w: wb, g } : { t: t + 1, w: wb });
        next += 1 / o.hz;
      }
      const a = Math.hypot(w[0], w[1], w[2]) * dt;
      if (a > 0) M = M.map((v) => rot(v, w, a));
      t += dt;
    }
    out.truth = truth;
    return out;
  };
  const rm = (o, opts) => { const sm = phoneSwing(o); return Object.assign(GG.readMotion(sm, Object.assign({ hand: o.hand, putt: o.putt }, opts || {})), { truth: sm.truth }); };
  const m31 = rm({}), m41 = rm({ back: 0.8, down: 0.2 }), m21 = rm({ back: 0.8, down: 0.4 }), mHalf = rm({ turn: 120, back: 0.6, down: 0.3 }), mP = rm({ pause: 0.3 });
  ok(m31.ok && m31.motion && Math.abs(m31.depth - 1) < 0.01 && Math.abs(m31.ratio - 3) < 0.15, `a full 3 : 1 swing of the phone reads full (${m31.depth.toFixed(3)}) and ${m31.ratio.toFixed(2)} : 1`);
  ok(Math.abs(m41.ratio - 4) < 0.25 && m41.tempo > 0.2 && Math.abs(m21.ratio - 2) < 0.1 && m21.tempo < -0.3, `4 : 1 reads quick (${m41.ratio.toFixed(2)}), 2 : 1 slow (${m21.ratio.toFixed(2)})`);
  ok(Math.abs(mHalf.depth - 0.5) < 0.01 && Math.abs(mHalf.ratio - 2) < 0.1 && Math.abs(mP.pause - 0.3) < 0.06 && Math.abs(mP.ratio - 3) < 0.15, 'a half swing at 2 : 1, and a pause at the top that counts in neither half');
  const mOpen = rm({ face: 10 }), mShut = rm({ face: -8 });
  ok(Math.abs(mOpen.face - mOpen.truth.face) < 0.5 && mOpen.face > 7 && Math.abs(mShut.face - mShut.truth.face) < 0.5 && mShut.face < -5 && Math.abs(m31.face) < 0.5,
    `where the screen faced at impact: ${mOpen.face.toFixed(1)}° open (it was ${mOpen.truth.face.toFixed(1)}), ${mShut.face.toFixed(1)}° (${mShut.truth.face.toFixed(1)}), square reads ${m31.face.toFixed(1)}`);
  const mIn = rm({ path: 4 }), mOut = rm({ path: -5 });
  ok(Math.abs(mIn.path - mIn.truth.path) < 1 && mIn.path > 1.5 && Math.abs(mOut.path - mOut.truth.path) < 1 && mOut.path < -3 && Math.abs(mIn.face - mIn.truth.face) < 1,
    `the path: a flatter downswing reads ${mIn.path.toFixed(1)}° in-to-out (it was ${mIn.truth.path.toFixed(1)}), a steeper one ${mOut.path.toFixed(1)}° (${mOut.truth.path.toFixed(1)}), the face still right`);
  const variants = [['a left-hander', { hand: 'L', face: 10 }], ['held sideways', { hold: 'sideways', face: 6 }], ['the screen facing him', { screen: 'him', face: 6 }],
    ['gravity the other way round (as some phones give it)', { gravity: 'ios', face: 6, path: 3 }], ['no gravity', { gravity: 'none', face: 6 }], ['a flatter lie', { lie: 45, face: 6, path: -3 }],
    ['a left-hander, sideways, facing him', { hand: 'L', hold: 'sideways', screen: 'him', face: -5, path: 3 }], ['120 times a second', { hz: 120, face: 5 }], ['a fast swing', { back: 0.75, down: 0.25, face: 4 }]];
  variants.forEach(([what, o]) => {
    const r = rm(o);
    ok(r.ok && Math.abs(r.depth - 1) < 0.02 && Math.abs(r.ratio - (o.back || 0.8) / (o.down || 0.8 / 3)) < 0.25,
      `${what}: reads full at ${r.ok ? `${r.ratio.toFixed(2)} : 1, face ${r.face.toFixed(1)}° (${r.truth.face.toFixed(1)}), path ${r.path.toFixed(1)}° (${r.truth.path.toFixed(1)})` : r.why}`);
    ok(r.ok && Math.abs(r.face - r.truth.face) < 1 && Math.abs(r.path - r.truth.path) < 1, `${what}: the face and path within 1°`);
  });
  // Not a swing.
  const quiet = Array.from({ length: 60 }, (_, k) => ({ t: k / 60, w: [0.5, -0.3, 0.2] }));
  const noDown = phoneSwing({ turn: 180, down: 99, follow: 0 }).filter((q) => q.t < 1.9), pinned = rm({ pin: true, back: 0.5, down: 0.1 });
  eq([GG.readMotion(quiet, {}).why, GG.readMotion(noDown, {}).why, pinned.why], ['still', 'noThrough', 'tooFast'], 'held still, stopped at the top, or too fast for the gyroscope: not read as a swing');
  // A putt: a small stroke, read on its own scale.
  const mPutt = rm({ turn: 18, back: 0.5, down: 0.25, roll: 2, face: 1, putt: true, follow: 6 }), mShort = rm({ turn: 8, back: 0.45, down: 0.225, roll: 1, face: 0.5, putt: true, follow: 6 });
  ok(mPutt.ok && Math.abs(mPutt.depth - 0.6) < 0.02 && Math.abs(mPutt.ratio - 2) < 0.12 && Math.abs(mPutt.face - mPutt.truth.face) < 0.5 && mShort.ok && Math.abs(mShort.depth - 8 / 30) < 0.02,
    `a putting stroke of 18° reads ${Math.round(mPutt.depth * 100)}% of a full one at ${mPutt.ratio.toFixed(2)} : 1; a slow-starting 8° one ${Math.round(mShort.depth * 100)}%`);
  // The shot: the phone's face and path, a share of them, in place of the tempo's.
  const pool7 = m3Pools['7i'], shotOf = (sw) => GG.swingShot(pool7, sw, { still: true }).rep, base = shotOf(m31), opened = shotOf(Object.assign({}, m31, { face: 10 }));
  ok(Math.abs(opened.face - base.face - GG.MOTION.face * (10 - GG.MOTION.faceDead)) < 0.05 && opened.start > base.start && opened.motion && Math.abs(opened.phoneFace - 10) < 1e-9,
    `the phone 10° open at impact opens the club ${(opened.face - base.face).toFixed(1)}° (past the 4° a phone can't be held to), and the ball starts further right`);
  const quickSq = shotOf(Object.assign({}, m31, { tempo: 0.3, ratio: 4 }));
  ok(Math.abs(quickSq.face - base.face) < 0.05 && quickSq.q > base.q, 'with the phone, a quick tempo spoils the strike but doesn’t move the face it measured');
  const inOut = shotOf(Object.assign({}, m31, { path: 9 }));
  ok(Math.abs(inOut.path - base.path - GG.MOTION.path * (9 - GG.MOTION.pathDead)) < 0.05, 'its path, past 3°, moves the club’s path');
  const puttOpen = GG.puttSwing(10, Object.assign({}, mPutt, { face: 6 }), FL.rng(1), 'green', { still: true }), puttSq = GG.puttSwing(10, Object.assign({}, mPutt, { face: 0 }), FL.rng(1), 'green', { still: true });
  ok(puttOpen.rep.start > puttSq.rep.start + 0.5 && puttOpen.rep.motion, `a putt with the screen 6° open starts ${(puttOpen.rep.start - puttSq.rep.start).toFixed(1)}° right`);
  eq([GG.motionCue(1), GG.motionCue(0.75), GG.motionCue(0.4), GG.motionCue(0.5, true)], ['a full backswing', 'hands to the shoulder, the phone pointing up', 'hands to the hip, the phone level', 'a medium stroke'], 'how far back, in words he can feel');
  ok(GG.swingTips(Object.assign({}, opened, { phoneFace: 9 })).some((x) => /screen came back 9.0° open/.test(x)) && !GG.swingTips(Object.assign({}, opened, { phoneFace: 9, tempo: 0.3, ratio: 4, back: 0.8 })).some((x) => /Early, so the face/.test(x)),
    'the tips say where the screen faced, and don’t blame the tempo for a face the phone measured');
}

// ---------------------------------------------------------------------------
section('Reading the launch monitor’s screen (js/live.js)');
{
  const LV = require('../js/live.js');
  const pv = (t) => { const p = LV.parseText(t); return p ? [p.v, p.dir || (p.minus ? '-' : ''), p.dec] : null; };
  eq([pv('152.3'), pv('12.4 R'), pv('R 12.4'), pv('L8'), pv('-3.1'), pv('152,3'), pv('6,543'), pv('1 52.3'), pv('--'), pv(''), pv('4.2 L R')],
    [[152.3, '', 1], [12.4, 'R', 1], [12.4, 'R', 1], [8, 'L', 0], [3.1, '-', 1], [152.3, '', 1], [6543, '', 0], [152.3, '', 1], null, null, [4.2, '?', 1]],
    'the OCR’s text reads as a number with its side: a decimal comma, a thousands comma, a wide 1 split off, and dashes for no number');
  const fv = (id, t, unit, h) => { const v = LV.fieldValue(id, LV.parseText(t), unit, h); return v == null ? null : Math.round(v * 100) / 100; };
  eq([fv('carry', '152.3', 'yds'), fv('carry', '139.3', 'm'), fv('side', '4.2 R', 'yds'), fv('side', 'L 7.4', 'yds'), fv('side', '-3.1', 'ft'), fv('side', '0.0', 'yds'), fv('speed', '180', 'km/h'), fv('apex', '25', 'yds')],
    [152.3, 152.34, 12.6, -22.2, -3.1, 0, 111.85, 75], 'each value in the game’s units: yards, feet for the side and the height, mph; left is negative');
  eq([fv('carry', '1523', 'yds'), fv('speed', '1124', 'mph'), fv('launch', '75', '°'), fv('carry', '-152.3', 'yds'), fv('carry', '0.4', 'yds'), fv('descent', '0', '°'), fv('side', '4.2 L R', 'yds')],
    [152.3, 112.4, 7.5, null, null, null, null], 'a lost decimal point goes back when the number is ten times too big; impossible numbers, and both L and R, are left out');
  const h1 = LV.habit(['152.3', '149.8', '160.1'].map(LV.parseText)), hs = LV.habit(['4.2 R', 'L 3.0', '1.1 R'].map(LV.parseText));
  eq([h1.dec, h1.sure, hs.signed], [1, true, true], 'a box’s habit: it shows one decimal, and the side comes with its L or R');
  eq([fv('carry', '1491', 'yds', h1), fv('carry', '14.91', 'yds', h1), fv('side', '42R', 'yds', hs), fv('side', '4.2', 'yds', hs), fv('side', '0.0', 'yds', hs)],
    [149.1, 149.1, 12.6, null, 0], 'with that habit, a missed or misplaced point is put back, and a side read without its letter isn’t trusted (unless it’s 0)');
  const good = LV.checkReading({ carry: 152.3, total: 160.1, side: 12.6, speed: 112.4, launch: 18.7, apex: 82.5 });
  eq([good.carry, good.total, good.side, good.speed, good.left], [152.3, 160.1, 12.6, 112.4, []], 'a reading that adds up is kept whole');
  const odd = LV.checkReading({ carry: 152.3, total: 101.2, side: 900, speed: 12.4, apex: 600 });
  eq([odd.total, odd.side, odd.speed, odd.apex, odd.left], [undefined, undefined, undefined, undefined, ['total', 'side', 'speed', 'apex']],
    'what can’t go with the carry is left out: a total shorter than it, a side, a ball speed or a height no such shot has');
  eq([LV.checkReading({ total: 160 }), LV.checkReading({ carry: 0.2 })], [null, null], 'no carry, no shot');
  good.total = 160.12;
  eq([LV.sameReading(good, { carry: 152.8, total: 160.1, side: 12.6 }), LV.sameReading(good, { carry: 152.3, total: 160.1, side: -12.6 }), LV.sameReading(good, null)], [false, false, false], 'a new shot: the carry, total or side changed');
  eq(LV.sameReading({ carry: 152.3, total: 160.1, side: 12.6 }, { carry: 152.3, total: 160.1, side: 12.6, speed: 99 }), true, 'the same shot still on the screen, whatever the speed was read as');
  // the shot it hands the game flies the way the screen says: started on its launch direction,
  // finishing at its side number
  const sh = LV.toShot({ carry: 150, total: 162, side: -15, start: 2.5, speed: 110, launch: 19, apex: 80, descent: 44 }, '7i'), tr = FL.trajectory(sh, { kind: 'iron' });
  const flew = Math.abs(tr.start - Math.tan(2.5 * Math.PI / 180)) < 2e-4 && Math.abs(tr.rest.x - (-5)) < 1e-6 && sh.curve_ft < 0;
  eq([sh.club, sh.carry_yds, sh.total_yds, sh.offline_ft, sh.ball_speed_mph, sh.launch_deg, sh.apex_ft, sh.landing_deg], ['7i', 150, 162, -15, 110, 19, 80, 44], 'the shot in the data files’ keys');
  ok(flew, `a ball started 2.5° right that finishes 15 ft left curved ${sh.curve_ft} ft (a draw), and the flight starts and finishes there`);
  eq(LV.toShot({ carry: 98.6 }, '9i').offline_ft, 0, 'no side read: it plays straight');
  eq([LV.readingText({ carry: 152.3, total: 160.12, side: 12.6, speed: 112.4 }, {}), LV.readingText({ carry: 50, side: -3 }, { side: 'ft' }), LV.readingText({ carry: 50, side: 0 }, {})],
    ['152.3 carry · 160.1 total · 4.2 yds right · 112.4 mph', '50 carry · 3 ft left', '50 carry · straight'], 'the reading in words, in the screen’s units');
  // a new shot: the boxes change, then hold still for the settle time
  const sig = (v) => new Uint8ClampedArray(384).fill(v), noisy = sig(40).map((v, i) => v + (i % 5));
  ok(!LV.changed(sig(40), noisy) && LV.changed(sig(40), sig(40).map((v, i) => (i % 3 ? v : 220))), 'faint noise isn’t a change; a digit flipping a third of the pixels is');
  const d = LV.detector({ settle: 700 });
  eq([d.feed([sig(40)], 0), d.feed([sig(40)], 250), d.feed([sig(200)], 500), d.feed([sig(90)], 750), d.feed([sig(90)], 1000), d.feed([sig(90)], 1400), d.feed([sig(90)], 1500), d.feed([sig(90)], 1750)],
    [false, false, false, false, false, false, true, false], 'it says read once, when the boxes have held still 700 ms after the last change');
  // cleaning up a box: dark screens are flipped, so the digits are black on white
  const W = 60, H = 30, dark = new Uint8ClampedArray(W * H).fill(25), light = new Uint8ClampedArray(W * H).fill(235);
  for (let y = 8; y < 22; y++) for (let x = 20; x < 40; x++) { dark[y * W + x] = 240; light[y * W + x] = 20; }
  const cd = LV.cleanup(dark, W, H), cl = LV.cleanup(light, W, H);
  eq([cd.px[0], cd.px[15 * W + 30], cl.px[0], cl.px[15 * W + 30], LV.cleanup(new Uint8ClampedArray(W * H).fill(90), W, H).blank], [255, 0, 255, 0, true], 'white text on a dark screen and dark text on a light one both come out dark on white; an empty box is blank');
  // the number's line, its glyphs, the dot and a small L or R
  function page(w, h, rects) { const px = new Uint8ClampedArray(w * h).fill(255); rects.forEach(([x0, y0, x1, y1]) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px[y * w + x] = 0; }); return px; }
  // a label (12 px) above a number of three 50 px digits with a dot after the second, a ° sign
  const label = [[10, 4, 60, 15]], digits = [[10, 40, 35, 89], [50, 40, 75, 89], [100, 40, 125, 89]], dot = [[83, 82, 90, 89]], deg = [[135, 40, 145, 50]];
  const b1 = LV.textBand(page(200, 110, label.concat(digits, dot, deg)), 200, 110);
  eq([b1.y0, b1.y1, b1.glyphs.length, b1.dots.length, b1.x1 < 135], [40, 89, 3, 1, true], 'the tallest line is the number’s, with three glyphs and a decimal point; the ° sign is whited out');
  const small = [[10, 4, 21, 23], [26, 4, 37, 23], [42, 4, 53, 23]];
  eq(LV.textBand(page(200, 110, small.concat(digits)), 200, 110, 20 / 110).y1, 23, 'with the height it had before, it picks that line');
  eq(LV.textBand(page(200, 110, small.concat(digits)), 200, 110, 34 / 110), null, 'and none at all when no line is that height');
  eq(LV.textBand(page(200, 110, [[10, 60, 40, 64], [50, 60, 80, 64]]), 200, 110), null, 'a row of dashes isn’t a number');
  // a small R and a small L after the digits
  const R = [[140, 65, 143, 89], [140, 65, 152, 68], [149, 65, 152, 76], [140, 74, 152, 77], [148, 78, 152, 89]], Lsh = [[140, 65, 143, 89], [140, 86, 154, 89]];
  eq([LV.textBand(page(200, 110, digits.concat(R)), 200, 110).mark.kind, LV.textBand(page(200, 110, digits.concat(Lsh)), 200, 110).mark.kind], ['R', 'L'], 'a smaller R has its bowl at the top right, an L nothing there');
  const band = (gl, dots, mark) => ({ y0: 0, y1: 99, glyphs: gl.map(([a, b]) => ({ x0: a, x1: b, h: 100 })), dots, mark: mark || null });
  const f = (t, b, o) => { const r = LV.fitText(t, b, o); return [r.text, r.ok]; };
  eq([f('42R', band([[0, 60], [90, 150], [170, 230]], [75])), f('4.2R', band([[0, 60], [90, 150], [170, 230]], [75])), f('12.4', band([[0, 30], [50, 80], [100, 160], [200, 260]], [180]))],
    [['4.2R', true], ['4.2R', true], ['12.4', false]], 'the text matches the glyphs: a missed decimal point goes back; a dropped digit doesn’t match');
  eq([f('12.4', band([[0, 30], [50, 80], [100, 160], [200, 260]], [180]), { ones: true }), f('1.3', band([[0, 30], [50, 80], [120, 180]], [100]), { ones: true }), f('15.', band([[0, 30], [50, 110], [160, 190]], [130]), { ones: true })],
    [['112.4', true], ['11.3', true], ['15.1', true]], 'once no try matches, a dropped narrow 1 goes back, on the right side of the point');
  const mk = { kind: 'L', left: false, x0: 300, x1: 330 };
  eq([f('12.8.', band([[0, 60], [80, 140], [180, 240]], [160], mk), { dir: true }), f('12.84', band([[0, 60], [80, 140], [180, 240]], [160], mk), { dir: true }), f('12.8', band([[0, 60], [80, 140], [180, 240]], [160], mk))],
    [['12.8 L', true], ['12.8L', true], ['12.8', true]], 'a small L the OCR missed (or read as a digit) is put back on a side number, and ignored on any other');
  eq([LV.boxFrom({ x: 300, y: 50 }, { x: 100, y: 150 }, 1000, 500), LV.okBox({ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }), LV.okBox({ x: 0.9, y: 0.1, w: 0.2, h: 0.1 }), LV.okBox({ x: 0.1, y: 0.1, w: 0, h: 0.1 })],
    [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, true, false, false], 'a box from two corners, as fractions of the window, and only boxes inside it count');
  eq(LV.FIELDS.map((x) => x.id), ['carry', 'total', 'side', 'speed', 'launch', 'start', 'apex', 'descent'], 'the numbers it can read, carry first');
}

// ---------------------------------------------------------------------------
section('Game: a yardage chart (M2’s), until range sessions replace it');
{
  const m2 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'matthew_golf_data.json'), 'utf8'));
  const chart = C.yardageChart(m2.yardage_chart), pools = GG.playPools(m2.sessions, m2.equipment, chart);
  eq(C.sortClubs(Object.keys(pools)), ['SW', 'GW', 'PW', '9i', '8i', '7i', '6i', '5i', '5hy', '4i', '5w', '3w', 'Driver'], 'every club on his chart plays, the ones his range sessions never had too');
  eq([pools.Driver.carry, pools.Driver.full, pools['7i'].carry, pools['7i'].full, pools.SW.carry, pools['7i'].misRate, pools['7i'].mis.length, pools['7i'].ranked.length, pools['7i'].chart],
    [250.5, 268.5, 153, 160, 84, 0, 0, 1, true], 'each plays the chart’s carry and total (the middle of a range), one clean shot, no mis-hits; his early-May range shots don’t count against it');
  ok(GG.clubList(pools).map((p) => p.club).join() === 'SW,GW,PW,9i,8i,7i,6i,5i,4i,5hy,5w,3w,Driver', 'shortest to longest: the 205-yd hybrid sits between the 4 iron and the 5 wood');
  const c7 = carryOf(pools['7i'], s31), cD = FL.trajectory(GG.swingShot(pools.Driver, s31, { still: true, lie: 'tee' }).shot, GG.flightOpts('Driver')).carry;
  ok(Math.abs(c7 - 153) / 153 < 0.06 && Math.abs(cD - 250.5) / 250.5 < 0.06, `a perfect full swing carries the chart: the 7 iron ${c7.toFixed(0)} (153), the driver off the tee ${cD.toFixed(0)} (248–253)`);
  const prof = GG.swingProfile(pools['7i']);
  ok(Math.abs(prof.start) < 1e-9 && Math.abs(prof.f2p) < 1e-9 && prof.sdStart > 2 && prof.sdF2p > 1.5, 'with no miss of its own, the swing sends it left or right with an ordinary golfer’s scatter');
  ok(pools['7i'].spread.offSd > 6 && pools['7i'].spread.offSd < 7.5 && Math.abs(pools['7i'].spread.lenSd - 6.4) < 1e-9, 'the oval on the map: that scatter at 153 yds, and 4% long or short');
  // a range session from the chart's date on takes the club over (that club only)
  const later = { id: '2026-11-28-toptracer', date: '2026-11-28', shots: [
    { id: 'L-1', club: '7i', carry_yds: 158, total_yds: 165, ball_speed_mph: 110, launch_deg: 18, apex_ft: 80, landing_deg: 40, hang_time_s: 5, curve_ft: 10, offline_ft: 12 },
    { id: 'L-2', club: '7i', carry_yds: 150, total_yds: 157, ball_speed_mph: 106, launch_deg: 17, apex_ft: 74, landing_deg: 39, hang_time_s: 4.8, curve_ft: -6, offline_ft: -9 }] };
  const p2 = GG.playPools(m2.sessions.concat([later]), m2.equipment, chart);
  ok(!p2['7i'].chart && p2['7i'].ranked.length === 2 && p2['9i'].chart && p2.Driver.chart, 'a range session after the chart has the 7 iron: the 7 iron plays it, the rest still play the chart');
  const sameDay = GG.playPools(m2.sessions.concat([Object.assign({}, later, { date: '2026-11-25' })]), m2.equipment, chart);
  ok(!sameDay['7i'].chart, 'a range session on the chart’s own day counts as after it');
  // without a chart, only the clubs he has hit, from his range shots
  const none = GG.playPools(m2.sessions, m2.equipment, null);
  ok(!none.GW && !none['8i'] && none['7i'].ranked.length > 1 && !none['7i'].chart, 'with no chart, the game plays his range shots as before');
  // the meter plays the chart shot too: on the line, and off it the same clean strike
  const pk = GG.pickShot(pools['7i'], 0, FL.rng(3)), pk2 = GG.pickShot(pools['7i'], 0.8, FL.rng(3));
  ok(pk.shot.chart && pk.shot.carry_yds === 153 && pk2.shot.chart && pk2.grade !== 'mishit', 'the swing meter plays the chart’s shot, and a timing a little off doesn’t make it a mis-hit');
  // ...but the timing turns it: early pulls it, late pushes it, way off is a mis-hit made from it
  const r7 = FL.rng(11), many = (e, hand) => Array.from({ length: 80 }, () => GG.pickShot(pools['7i'], e, r7, hand));
  const on = many(0), erl = many(-0.8), lat = many(0.8), wayE = many(-1.5), wayL = many(1.5), lefty = many(-0.8, 'L');
  const offY = (l) => l.map((x) => x.play.offline_ft / 3), mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  ok(on.every((x) => Math.abs(x.play.offline_ft) / 3 < 6 && Math.abs(x.play.carry_yds - 153) < 0.01 && x.grade === 'perfect'), 'perfect timing: the chart’s 153 yds, within a few yards of the line');
  ok(mean(offY(erl)) < -5 && offY(erl).filter((v) => v < 0).length >= 72 && mean(offY(lat)) > 5 && offY(lat).filter((v) => v > 0).length >= 72,
    `a little early pulls it left (${mean(offY(erl)).toFixed(1)} yds), a little late pushes it right (${mean(offY(lat)).toFixed(1)})`);
  ok(erl.every((x) => x.play.carry_yds < 153 && x.play.carry_yds > 153 * 0.94 && x.grade === 'off'), 'off the middle it goes a little shorter');
  ok(wayE.concat(wayL).every((x) => x.grade === 'mishit' && /^(thin|fat|toe)$/.test(x.made) && x.play.carry_yds < 153 * 0.75 && x.shot.chart),
    'way off: a mis-hit made from the chart’s shot, thin, fat or off the toe, well short');
  ok(mean(offY(wayE)) < mean(offY(erl)) && mean(offY(wayL)) > mean(offY(lat)), 'way early goes further left than a little early, way late further right');
  ok(mean(offY(lefty)) > 5, 'for a left-hander, early pulls it right');
  // a club with enough shots picks a real one, mis-hits too: the one that went the timing's way
  const dad5hy = GG.clubPools(JSON.parse(fs.readFileSync(path.join(root, 'data', 'dad_golf_data.json'), 'utf8')).sessions)['5hy'];
  const lefts = dad5hy.mis.filter((x) => x.offline_ft < 0), rights = dad5hy.mis.filter((x) => x.offline_ft > 0), rr = FL.rng(4);
  ok(lefts.length && rights.length && Array.from({ length: 30 }, () => GG.pickShot(dad5hy, -1.5, rr)).every((x) => x.shot.offline_ft < 0 && x.play === x.shot && !x.made)
    && Array.from({ length: 30 }, () => GG.pickShot(dad5hy, 1.5, rr)).every((x) => x.shot.offline_ft > 0), 'Dad’s 5 hybrid: way early is one of his mis-hits that went left, way late one that went right');
}
// The swing clip (js/club.js): the clubs, the ball and the swing are plain maths, tested here
// without WebGL; the drawing is checked in a browser.
{
  const K = require('../js/club.js'), U = K._;
  ok(!K.supported() && K.clip({ club: '7i', w: 390, h: 320 }) === null && K.prepare('7i') === false, 'without WebGL 2 there’s no clip, so the game goes straight to the flight');
  eq(['Driver', '3w', '5hy', '7i', 'PW', 'GW', 'SW', 'Putter'].map(K.kindOf), ['driver', 'wood', 'hybrid', 'iron', 'wedge', 'wedge', 'wedge', 'putter'], 'what kind of club each is');
  eq([K.spec('PW').look, K.spec('SW').look, K.spec('GW', 52).loft, K.spec('7i').loft, K.spec('7i', null).loft, K.spec('Driver').shaft, K.spec('7i').shaft],
    ['iron', 'wedge', 52, 32, 32, 'graphite', 'steel'], 'a pitching wedge looks like the irons, the others are blade wedges; a loft from his bag wins; steel in irons, graphite in woods');
  eq(K.dimples().length, 362, 'the ball has 362 dimples, laid out on an icosahedron as many real balls are');
  const span = (m, mats) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; m.m.forEach((t, i) => { if (mats.includes(t)) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], m.p[i * 3 + j]); hi[j] = Math.max(hi[j], m.p[i * 3 + j]); } }); return hi.map((v, j) => v - lo[j]); };
  const iron = K.ironHead(K.spec('7i')), ib = span(iron.mesh, [K.MAT.face]), drv = K.woodHead(K.spec('Driver')), df = span(drv.mesh, [K.MAT.woodFace]), db = span(drv.mesh, [K.MAT.woodBody]);
  ok(ib[0] > 2.9 && ib[0] < 3.4 && df[0] > 3.9 && df[0] < 4.2 && df[1] > 1.9 && df[1] < 2.5 && db[2] > 4.2 && db[2] < 4.9,
    `real sizes: a 7 iron’s face ${ib[0].toFixed(2)} in heel to toe; a driver’s face ${df[0].toFixed(2)} × ${df[1].toFixed(2)} in, its head ${db[2].toFixed(2)} in deep`);
  ok(iron.mesh.bounds().lo[1] > -1e-9 && Math.abs(Math.min(...iron.mesh.p.filter((v, i) => i % 3 === 1))) < 1e-9, 'an iron sits on its sole: its lowest point on the ground, none below');
  for (const [c, o] of [['7i', { speedMph: 112, launchDeg: 17 }], ['SW', { speedMph: 40, launchDeg: 32, power: 0.4, lie: 'bunker' }], ['Driver', { speedMph: 140, launchDeg: 12, teed: true, lie: 'tee' }], ['5hy', { speedMph: 125, launchDeg: 15, lie: 'rough' }]]) {
    const sp = K.spec(c), h = K.clubMesh(sp), m = h.mesh, sw = K.swing(sp, h, o);
    const bad = m.p.concat(m.n).filter((v) => !Number.isFinite(v)).length, flat = [];
    for (let i = 0; i < m.n.length; i += 3) if (Math.abs(Math.hypot(m.n[i], m.n[i + 1], m.n[i + 2]) - 1) > 1e-3) flat.push(i / 3);
    ok(!bad && !flat.length && m.i.every((k) => k < m.count()), `${c}: ${m.count()} vertices, every one a number with a unit normal, every triangle on them`);
    const at = sw.clubAt(0), fc = U.add(U.mv(at.M, h.face.center), at.t), b0 = sw.ballAt(0).p;
    ok(Math.abs(U.len(U.sub(fc, b0)) - 0.84) < 1e-6, `${c}: at impact the face’s middle is on the back of the ball`);
    const v = U.len(U.sub(sw.clubAt(0.0005).head, sw.clubAt(-0.0005).head)) / 0.001 / 17.6;
    ok(Math.abs(v - o.speedMph / sp.smash) < 2, `${c}: the club comes through at ${v.toFixed(1)} mph, the ball’s ${o.speedMph} over its smash factor`);
    let low = Infinity;
    for (let s = -0.002; s <= 0.003; s += 0.0001) { const p = sw.clubAt(s); low = Math.min(low, U.add(U.mv(p.M, [0, 0, 0]), p.t)[1]); }
    ok(c === 'Driver' ? low > 0.2 : low < 0, `${c}: ${c === 'Driver' ? 'sweeps the ball off the tee' : 'takes the turf (or the sand) after the ball'} (leading edge’s lowest ${low.toFixed(2)} in)`);
    let prev = -Infinity, mono = true;
    for (let T = 0; T <= sw.duration + 1e-9; T += 0.004) { const s = sw.warp(T); if (s < prev - 1e-12) mono = false; prev = s; }
    ok(mono && sw.duration > 1.2 && sw.duration < 2 && sw.warp(sw.duration) > 0.05 && sw.warp(0) < -0.9, `${c}: the clip runs ${sw.duration} s, from the address to the follow-through, never backward`);
    const b1 = sw.ballAt(0.01).p, b2 = sw.ballAt(0.02).p, d = U.sub(b2, b1), la = Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180 / Math.PI;
    ok(Math.abs(la - o.launchDeg) < 1.5 && Math.abs(U.len(d) / 0.01 / 17.6 - o.speedMph) < 3, `${c}: the ball leaves at its launch (${la.toFixed(1)}°) and speed`);
  }
  const sp = K.spec('7i'), h = K.clubMesh(sp), R = K.swing(sp, h, { speedMph: 110, launchDeg: 16 }), L = K.swing(K.spec('7i', null, { hand: -1 }), h, { speedMph: 110, launchDeg: 16 });
  const toe = (sw) => U.mv(sw.clubAt(0).M, [1, 0, 0])[0], camR = K.camFor(sp, 'fairway', false, 1), camL = K.camFor(sp, 'fairway', false, -1);
  ok(toe(R) > 0.8 && toe(L) < -0.8 && camR.pos[0] > 0 && camL.pos[0] < 0, 'a left-hander’s club is mirrored (the toe the other way) and the camera stands on his far side');
  const thin = K.swing(sp, h, { speedMph: 90, launchDeg: 8, mis: 'thin' }), fat = K.swing(sp, h, { speedMph: 70, launchDeg: 20, mis: 'fat' });
  ok(thin.impact.point[1] > R.impact.point[1] + 0.4 && fat.divotAt(0.05) && fat.scar[1] < R.scar[1] && !K.swing(K.spec('Driver'), K.clubMesh(K.spec('Driver')), { speedMph: 140, teed: true, lie: 'tee' }).scar,
    'a thin strike meets the ball higher on the face; a fat one takes its divot from behind the ball; a driver off a tee takes none');
  ok(K.swing(K.spec('SW'), K.clubMesh(K.spec('SW')), { speedMph: 30, lie: 'bunker' }).partsAt(0.05).filter((p) => p.q.kind === 'sand').length > 300, 'out of a bunker the sand flies');
}
// The stat book for real rounds (js/book.js): the card's sums and where the strokes went.
{
  const B = require('../js/book.js');
  eq([B.driveZone(0), B.driveZone(-0.3), B.driveZone(-0.5), B.driveZone(0.9)], ['fairway', 'fairway', 'left', 'right'], 'a drive marked on the fairway drawing: in the fairway, or the side it missed');
  eq([B.greenZone(0.3, -0.4), B.greenZone(0, 1.6), B.greenZone(0, -1.6), B.greenZone(-1.5, 0), B.greenZone(1.2, 1.2), B.greenZone(-1.1, -1.1)],
    ['green', 'long', 'short', 'left', 'long-right', 'short-left'], 'an approach marked on the green drawing: on it, or one of eight sides');
  const hole = (o) => Object.assign({ n: 1, par: 4 }, o);
  const cases = [
    [hole({ tee: { to: 'fairway' }, app: { to: 'green' }, putts: 2 }), 4, { tee: 0, approach: 0, short: 0, putting: 0 }],
    [hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 1, putts: 2 }), 5, { tee: 0, approach: 1, short: 0, putting: 0 }],
    [hole({ tee: { to: 'left' }, app: { to: 'short-right' }, chips: 1, putts: 1 }), 4, { tee: 0, approach: 1, short: 0, putting: -1 }],
    [hole({ tee: { to: 'right', pen: 'ob' }, pen: 1, app: { to: 'green' }, putts: 2, extra: 1 }), 6, { tee: 2, approach: 0, short: 0, putting: 0 }],
    [hole({ tee: { to: 'left' }, app: { to: 'green' }, putts: 2, extra: 1 }), 5, { tee: 1, approach: 0, short: 0, putting: 0 }],
    [hole({ par: 3, app: { to: 'green' }, putts: 3 }), 4, { tee: 0, approach: 0, short: 0, putting: 1 }],
    [hole({ par: 5, tee: { to: 'fairway' }, app: { to: 'green' }, putts: 2, extra: -1 }), 4, { tee: 0, approach: -1, short: 0, putting: 0 }],
    [hole({ tee: { to: 'fairway' }, app: { to: 'long' }, chips: 1, putts: 0 }), 3, { tee: 0, approach: 1, short: -2, putting: 0 }],
    [hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 2, putts: 2 }), 6, { tee: 0, approach: 1, short: 1, putting: 0 }]
  ];
  ok(cases.every(([c, score, parts]) => { const p = B.holeParts(c); return p.score === score && JSON.stringify(p.parts) === JSON.stringify(parts) && Object.values(p.parts).reduce((a, b) => a + b, 0) === score - c.par; }),
    'each hole’s strokes over par split four ways that add up to its score: a missed green to the approach, an OB drive (2) and a punch-out to the tee shot, a three-putt to putting, a chip-in to the chip, a par 5 in two counts back');
  const p1 = B.holeParts(cases[0][0]), p2 = B.holeParts(cases[2][0]), p8 = B.holeParts(hole({ tee: { to: 'fairway' }, app: { to: 'left', sand: true }, sand: 1, putts: 1 }));
  eq([p1.gir, p1.fir, p2.gir, p2.fir, p2.scramble, p8.sandSave, B.holeParts(hole({ tee: { to: 'right', pen: 'water' }, pen: 1, app: { to: 'green' }, putts: 2 })).gir],
    [true, true, false, false, true, true, false], 'greens and fairways hit, par saved after a missed green, a sand save; with a penalty the green isn’t reached in regulation');
  eq([B.autoScore(hole({ putts: 2 })), B.autoScore(hole({ par: 3, putts: 0 })), B.autoScore(hole({ par: 5, putts: 2, extra: -1, chips: 1 })), B.autoScore(hole({})), B.scoreOf(hole({ putts: 2, score: 7 }))],
    [4, 1, 5, null, 7], 'the score adds itself up from the par’s full shots, any extra, the chips, bunker shots, putts and penalties (a hole-in-one is 1)');
  const round = B.newRound({ date: '2026-11-29', name: 'Test', holes: cases.map((c, i) => ({ n: i + 1, par: c[0].par })) });
  round.cards = cases.map((c, i) => Object.assign({}, c[0], { n: i + 1 }));
  const S = B.stats([round]);
  eq([S.holes, S.score, S.over, S.fairways.hit, S.fairways.of, S.greens.hit, S.misses.n, S.misses.short, S.threePutts, S.scramble.made, S.scramble.of, JSON.stringify(S.parts), B.weakness(S).tied, /^r-20261129-1-[a-z0-9]{4}$/.test(round.id)],
    [9, 41, 5, 5, 8, 3, 4, 3, 1, 2, 6, '{"tee":3,"approach":3,"short":-1,"putting":0}', ['tee', 'approach'], true],
    'a round’s numbers: score, fairways, greens, missed greens and their sides, three-putts, par saves; off the tee and approach shots cost 3 each, named together');
  ok(B.callouts(S).some((c) => c.key === 'miss-short' && !/take one more club/.test(c.text)), 'most missed greens short, but no clubs marked to set against the yardages: no “take one more club”');
  eq([B.weakness(B.stats([{ cards: [hole({ tee: { to: 'fairway' }, app: { to: 'green' }, putts: 2 })] }])), B.stats([]).holes], [null, 0], 'a clean card has no weakness; no rounds, no numbers');
  const two = B.stats([round, round]);
  eq([two.rounds, two.holes, B.weakness(two).per18], [2, 18, 6], 'over several rounds the weakness is per 18 holes played');
  eq(B.check(round), [], 'a round marked on the page checks out');
  ok(B.check({ date: 'Nov 29', cards: [{ n: 1, par: 7, putts: -1, score: 2, tee: { to: 'sideways' } }] }).length >= 4, 'a bad card is caught: the date, the par, the putts, the drive');
}
// Rounds saved in the data file (js/book.js): what's saved, how a phone merges the file's, and the file written.
{
  const B = require('../js/book.js');
  const mk = (id, date, updated, o) => Object.assign({ v: 1, id, date, name: 'Sharp Park', updated, cards: [{ n: 1, par: 4, putts: 2, tee: { to: 'fairway', pen: null }, app: { to: 'green', holed: false } }], done: true, idx: 3 }, o || {});
  const c = B.cleanRound(mk('r-1', '2026-11-29', 't1', { reopened: true, course: null, teeName: '' }));
  eq([c.id, 'done' in c, 'idx' in c, 'reopened' in c, 'course' in c, 'teeName' in c, JSON.stringify(c.cards[0])],
    ['r-1', false, false, false, false, false, '{"n":1,"par":4,"putts":2,"tee":{"to":"fairway"},"app":{"to":"green"}}'],
    'a round as the file keeps it: not the page’s own state (the hole he’s on, open or not), no empty values');
  eq(B.cleanRound(mk('r-2', '2026-11-29', 't', { cards: [{ n: 1, par: 3, putts: 0, chips: 0, pen: 0 }] })).cards[0], { n: 1, par: 3, putts: 0, chips: 0, pen: 0 }, 'numbers stay, 0 too: a hole-out keeps its 0 putts');
  const file = [mk('A', '2026-11-01', '2026-11-02T00:00:00Z', { name: 'Theirs' }), mk('B', '2026-11-03', 'b'), mk('E', '2026-11-07', 'e', { name: 'From the file' }), { id: 'bad', date: '2026-11-08' },
    mk('X', '2026-11-09', '2026-11-01T00:00:00Z', { name: 'Older' })];
  const st = { cur: 'E', pending: { A: 1, C: 1, X: 1 }, gone: ['B'], rounds: [mk('A', '2026-11-01', '2026-11-01T00:00:00Z', { name: 'Mine' }), mk('C', '2026-11-05', 'c'), mk('D', '2026-11-06', 'd'),
    mk('E', '2026-11-07', 'e', { done: false, idx: 5, reopened: true }), mk('X', '2026-11-09', '2026-11-02T00:00:00Z', { name: 'Newer, mine' })] };
  const m = B.mergeRounds(st, file);
  eq([m.rounds.map((r) => `${r.id} ${r.name} ${r.done}`), m.pending, m.gone, m.rounds[1].idx, m.rounds[1].reopened],
    [['A Theirs true', 'E From the file false', 'X Newer, mine true', 'C Sharp Park true'], { C: 1, X: 1 }, ['B'], 5, true],
    'a phone reads the file: the file’s copy unless this phone changed it later (A changed later on another phone, X here), a round deleted here stays out (B), one deleted on another phone goes (D), one not saved yet stays (C), the one open here stays open (E)');
  eq(B.mergeRounds({ rounds: [mk('N', '2026-11-29', 'n', { done: false })], cur: 'N', pending: {}, gone: [] }, []).rounds.map((r) => r.id), ['N'], 'the round being played is kept even before it’s marked to go up');
  const f0 = { player: { name: 'Dad' }, personal_goals: [], sessions: [] };
  const f1 = B.applyRounds(f0, [mk('r-20261129-1', '2026-11-29', 't2'), mk('r-20261101-1', '2026-11-01', 't1')], []);
  eq([Object.keys(f1), f1.stat_book_rounds.map((r) => r.id), 'stat_book_rounds' in f0, 'done' in f1.stat_book_rounds[0]],
    [['player', 'personal_goals', 'stat_book_rounds', 'sessions'], ['r-20261101-1', 'r-20261129-1'], false, false],
    'rounds written into the file: before the sessions, in date order, without the page’s state; the file read isn’t changed');
  eq([B.applyRounds(f1, [mk('r-20261101-1', '2026-11-01', 't1')], []), B.applyRounds(f0, [], []), B.applyRounds(f1, [mk('r-20261101-1', '2026-11-01', 't0', { name: 'Stale' })], [])],
    [null, null, null], 'nothing to write when the file already has it, when there’s nothing to send, or when the file’s copy was changed later');
  const f2 = B.applyRounds(f1, [mk('r-20261101-1', '2026-11-01', 't9', { name: 'Fixed hole 1' })], ['r-20261129-1']);
  eq([f2.stat_book_rounds.map((r) => r.name + ' ' + r.id), B.applyRounds(f2, [], ['r-20261101-1']).stat_book_rounds],
    [['Fixed hole 1 r-20261101-1'], []], 'a changed round replaces its copy, a deleted one goes; deleting the last leaves an empty list');
  eq(B.applyRounds(f0, [{ id: 'x', date: 'soon', cards: [] }], []), null, 'a round that isn’t one isn’t written');
}
// Each part of the app can keep its tests in a file of its own (any other tests/*.test.js),
// loaded here with the same helpers, so every test still runs with `node tests/core.test.js`.
// A test that has to wait for something puts its promise in T.wait.
global.T = { eq, ok, section, C, data, fileData, wait: [] };
fs.readdirSync(__dirname).filter((f) => /\.test\.js$/.test(f) && f !== 'core.test.js').sort()
  .forEach((f) => require(path.join(__dirname, f)));
Promise.all(global.T.wait).catch((e) => ok(false, e && e.stack)).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
