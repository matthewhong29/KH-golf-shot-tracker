// Tests for the Practice tab (Range, Swing, Drills). Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const { eq, ok, section, C } = global.T;

section('practice');

// Dad's last three sessions as Practice pools them (by id, so sessions added later don't move them).
const PRACTICE_POOL_IDS = ['2026-11-10-toptracer', '2026-11-12-toptracer', '2026-11-22-toptracer'];
const dadFile = global.T.fileData;
const dadPool = dadFile.sessions.filter((s) => PRACTICE_POOL_IDS.indexOf(s.id) >= 0);
const dadE = C.clubData(dadPool);
const nov22 = dadFile.sessions.find((s) => s.id === '2026-11-22-toptracer');
const nov22Shot = (n) => nov22.shots.find((s) => s.id === '2026-11-22-toptracer-' + n);
const checkReal = (s) => C.checkShot(dadE[s.club], s.club, { carry_yds: s.carry_yds, ball_speed_mph: s.ball_speed_mph, launch_deg: s.launch_deg, offline_ft: s.offline_ft }, dadFile.equipment);

section('Practice: Check a shot (item 1: "Good shot" within reach)');
{
  const ref7 = C.strikeReference(dadE['7i'], '7i', dadFile.equipment);
  eq([C.pureSpeed(ref7), C.slowSpeed(dadE['7i'])], [93, 81], 'Dad’s 7 iron: a pure strike is 93+ mph; slower than 81 is slower than 9 in 10 of his solid shots');
  const s048 = checkReal(nov22Shot('048'));
  eq([s048.verdict, s048.title, s048.lines.map((l) => l.ok)], ['good', 'Good shot', [null, true, true, true]],
    'Dad’s Nov 22 7 iron (113 yds, 88 mph, 23°, 21 ft R): in the zone and on line with an ordinary ball speed is a good shot');
  eq(s048.lines[0].text, 'Ball speed 88 mph: a typical strike for you (a pure strike is 93+).', 'a typical ball speed is neutral, not a fault');
  const s057 = checkReal(nov22Shot('057'));
  eq([s057.verdict, s057.lines[2].ok, s057.lines[2].text], ['good', null, 'Launch 25° is high (aim for 19–23°): keep your hands ahead.'],
    'a launch 2° over the window is something to work on, not a bad shot (110 yds, 86 mph, 3 ft L)');
  const s055 = checkReal(nov22Shot('055'));
  eq([s055.verdict, s055.lines[0].ok, s055.lines[0].text], ['keep', false, 'Ball speed 78 mph is slower than 9 in 10 of your solid shots, so it was likely off-centre.'],
    'a ball speed in mis-hit territory is still flagged (93 yds, 78 mph)');
  eq([checkReal(nov22Shot('045')).verdict, checkReal(nov22Shot('065')).verdict], ['pure', 'pure'], 'pure strikes are still pure (127 yds at 99 mph; 121 at 97)');
  const counts = { pure: 0, good: 0, keep: 0, mishit: 0 };
  nov22.shots.forEach((s) => { const r = checkReal(s); if (r) counts[r.verdict]++; });
  eq(counts, { pure: 15, good: 24, keep: 48, mishit: 6 }, 'Dad’s 93 Nov 22 shots: 24 good shots (it was 1), the same 15 pure strikes, and the misses are real ones');
  const novE = C.clubData([dadFile.sessions.find((s) => s.id === '2026-11-01-toptracer')]);
  eq([23, 20].map((la) => { const l = C.checkShot(novE.PW, 'PW', { launch_deg: la }).lines[0]; return [l.ok, l.text]; }),
    [[null, 'Launch 23° is a little low (aim for 26–30°).'], [false, 'Launch 20° is low (aim for 26–30°), so it was likely a little thin.']],
    'a launch a little under the window is a note; more than 4° under is likely a little thin');
}
