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

section('Practice: the focus agrees with "Needs work" and says why (item 8)');
{
  const n22 = C.clubData([nov22]), n1 = C.clubData([dadFile.sessions.find((s) => s.id === '2026-11-01-toptracer')]);
  const pw = C.clubGoals(n22.PW, 'PW', dadFile.equipment);
  eq([C.solidCount(n22.PW), n22.PW.shots.length, C.needsWork(n22.PW).length, pw.focus.kind, pw.focus.why],
    [14, 16, 0, 'launch', 'Your average launch was 35.9°; the window is 27–31°.'],
    'Dad’s Nov 22 PW: 14 of 16 solid isn’t flagged, so its focus is its launch, not its contact');
  eq(C.clubGoals(n1['5w'], '5w', dadFile.equipment).focus.why, '3 of 5 were mis-hits: 2 thin or topped, 1 fat.', 'a contact focus says what the mis-hits were');
  eq(C.clubGoals(n22['5hy'], '5hy', dadFile.equipment).focus.why, 'Misses about 18 yds right on average.', 'a direction focus gives the miss');
  eq(C.clubGoals(n22['7i'], '7i', dadFile.equipment).focus.why, '12 of 26 landed in your 104–116 yd zone.', 'a distance focus gives the count in the zone');
  // every club of every session, for all three players: contact is the focus only when it's flagged
  const fs = require('fs'), path = require('path');
  const bad = [];
  ['dad', 'matthew', 'brother'].forEach((p) => {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', p + '_golf_data.json'), 'utf8'));
    d.sessions.forEach((s) => {
      const E = C.clubData([s]);
      Object.keys(E).forEach((c) => {
        const G = C.clubGoals(E[c], c, d.equipment);
        if (!G || G.focus.few) return;
        const flagged = C.needsWork(E[c]).some((f) => f.kind === 'contact');
        if ((G.focus.kind === 'contact') !== flagged) bad.push(p + ' ' + s.id + ' ' + c);
      });
    });
  });
  eq(bad, [], 'the contact focus and the contact "Needs work" flag agree for every club in every session');
}

section('Practice: Check a shot takes offline in yards too (item 11)');
{
  const novE = C.clubData([dadFile.sessions.find((s) => s.id === '2026-11-01-toptracer')]);
  const lineOf = (shot) => C.checkShot(novE.PW, 'PW', shot).lines.find((l) => l.key === 'line');
  eq([lineOf({ offline_ft: 21, offline_unit: 'yds' }).text, lineOf({ offline_ft: -45, offline_unit: 'yds' }).text, lineOf({ offline_ft: -45 }).text],
    ['On line: 7 yds R.', '15 yds L: outside the 10-yd target.', '45 ft L (15 yds): outside the 10-yd target.'],
    'offline typed in yards (7 yds is 21 ft) is judged the same and shown in yards; in feet it shows both');
}

section('Practice: ball speed in whole mph (item 13)');
{
  const m2 = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'matthew_golf_data.json'), 'utf8'));
  const e = C.clubData([m2.sessions.find((s) => s.id === '2026-08-e-toptracer-7i')])['7i'], ref = C.strikeReference(e, '7i', m2.equipment);
  eq([ref.metrics.ball_speed_mph.min, C.pureSpeed(ref), C.pureSpeed(null)], [110.2, 110, null], 'M2’s Aug 16 7 iron: a 110.2 mph pure strike needs 110+, in whole mph');
  eq(C.checkShot(e, '7i', { ball_speed_mph: 110 }, m2.equipment).lines[0].text, 'Ball speed 110 mph: pure-strike speed (110+).', 'the check uses the same whole number it shows');
}

section('Practice: a review arrow’s label sits clear of the arrow (item 14)');
{
  const SR = require('../js/review.js');
  const pinOf = (m) => SR.markup({ w: 360, h: 640, marks: [Object.assign({ kind: 'fix', n: 1, label: 'Turn your chest' }, m)] }).pins[0];
  eq([pinOf({ type: 'arrow', from: [100, 300], to: [200, 300] }).at, pinOf({ type: 'arrow', from: [200, 300], to: [100, 300] }).at,
    pinOf({ type: 'arrow', from: [100, 300], to: [180, 250] }).at, pinOf({ type: 'arrow', from: [180, 300], to: [180, 400] }).at,
    pinOf({ type: 'arrow', from: [300, 300], to: [300, 400] }).at, pinOf({ type: 'arrow', from: [100, 40], to: [200, 40] }).at],
    ['above-start', 'above-end', 'below-start', 'right', 'left', 'below-start'],
    'off the arrow: above a level one, running its way; below one that climbs; beside an upright one; turned round at the edges');
  const p = pinOf({ type: 'arrow', from: [100, 300], to: [200, 300] });
  eq([p.x, p.y], [100 / 360 * 100, 300 / 640 * 100], 'the pin is still placed at the arrow’s start');
  eq(pinOf({ type: 'circle', at: [100, 100], r: 10 }).at, null, 'a circle’s pin is placed as before');
}

section('Practice: the feet-together drill shows the ball and the club (item 16)');
{
  const DA = require('../js/drillart.js'), TIPS = require('../js/tips.js');
  const art = TIPS.dad.focus.find((f) => f.id === 'contact').drills.find((d) => /Feet-together/.test(d.name)).art;
  const ok16 = art.frames.map((f, i) => {
    const svg = DA.render(art, i, {}), ball = svg.indexOf('class="da-ball"'), cy = +(/class="da-ball" cx="[\d.]+" cy="([\d.]+)"/.exec(svg) || [])[1];
    return ball > svg.lastIndexOf('class="da-leg"') && ball > svg.lastIndexOf('class="da-head') && cy - 4.5 > 178.5;
  });
  eq(ok16, [true, true, true], 'every frame: the ball is drawn after the legs and the clubhead, on the ground in front of the shoes');
  const towel = TIPS.dad.focus.find((f) => f.id === 'contact').drills[0].art, t0 = DA.render(towel, 0, {});
  ok(t0.indexOf('class="da-ball"') < t0.indexOf('class="da-leg"'), 'a normal stance still draws the ball where it was');
}

section('Practice: range-scene flag labels never run together (item 17)');
{
  const DA = require('../js/drillart.js'), TIPS = require('../js/tips.js'), clash = [];
  ['dad', 'brother', 'anyone'].forEach((p) => TIPS[p].focus.forEach((f) => f.drills.forEach((d) => {
    if (!d.art || d.art.scene !== 'range') return;
    d.art.frames.forEach((fr, i) => {
      const L = [...DA.render(d.art, i, {}).matchAll(/<text class="da-t" x="([\d.]+)" y="188" text-anchor="middle">([^<]+)</g)]
        .map((m) => ({ x: +m[1], half: m[2].length * 5.4, t: m[2] })).sort((a, b) => a.x - b.x);
      L.forEach((l, k) => { if (l.x - l.half < 0 || l.x + l.half > 240 || (k && L[k - 1].x + L[k - 1].half + 4 > l.x - l.half)) clash.push(`${p} ${d.name} frame ${i + 1}: ${l.t}`); });
    });
  })));
  eq(clash, [], 'every range scene’s labels sit apart and inside the picture (M3’s Wedge and 7 iron included)');
}

section('Practice: every drill frame shows its own step (item 18)');
{
  const DA = require('../js/drillart.js'), TIPS = require('../js/tips.js'), same = [];
  ['dad', 'brother', 'anyone'].forEach((p) => TIPS[p].focus.forEach((f) => f.drills.forEach((d) => {
    if (!d.art) return;
    const r = d.art.frames.map((x, i) => DA.render(d.art, i, {}));
    r.forEach((a, i) => r.forEach((b, j) => { if (j > i && a === b) same.push(`${p} ${d.name}: frames ${i + 1} and ${j + 1}`); }));
  })));
  eq(same, [], 'no drill draws two frames the same (Alignment sticks, both Carry-zone tests)');
  const cz = TIPS.dad.focus.find((f) => f.id === 'plan').drills.find((d) => d.name === 'Carry-zone test').art;
  const f3 = DA.render(cz, 2, {});
  eq([/class="da-zone"/.test(DA.render(cz, 0, {})), (f3.match(/class="da-ball"/g) || []).length - 1, (f3.match(/da-out/g) || []).length, />7 of 10</.test(f3)],
    [true, 7, 3, true], 'the carry-zone test draws its zone, then 7 balls landing in it and 3 outside, with the count');
}

section('Practice: no made-up numbers or fixed claims in M3’s drills (item 19)');
{
  const TIPS = require('../js/tips.js'), txt = JSON.stringify(TIPS.brother);
  ok(!/40 to 95/.test(txt) && !/start a little right and draw back/.test(txt), 'the wedge ladder promises no distances and the gate drill doesn’t claim his shape');
}

section('Practice: “typical carry” everywhere (item 21)');
{
  const TIPS = require('../js/tips.js'), speed = TIPS.brother.focus.find((f) => f.id === 'speed');
  const kyc = speed.drills.find((d) => d.name === 'Know your carry');
  ok(/typical carry/.test(speed.why) && kyc.steps.some((s) => /Your yardages/.test(s) && /typical carry/.test(s)) && !/Stats tab/.test(kyc.steps.join(' ') + speed.why),
    'M3’s Know your carry points at the typical carry in Your yardages, as Dad’s does');
}

section('Practice: drill text stays at 16 px or more in a small picture (item 24)');
{
  const DA = require('../js/drillart.js'), TIPS = require('../js/tips.js'), u = 240 / 117, small = [], out = [];
  const BASE = { 'da-t': 18, 'da-bt': 17, 'da-n': 17, 'da-lt': 24, 'da-lt on': 24, 'da-big': 40 };
  ['dad', 'brother', 'anyone'].forEach((p) => TIPS[p].focus.forEach((f) => f.drills.forEach((d) => d.art && d.art.frames.forEach((fr, i) => {
    const svg = DA.render(d.art, i, { u });
    for (const m of svg.matchAll(/<text class="([^"]+)"[^>]*?(?: style="font-size:([\d.]+)px")?>/g)) {
      const px = (m[2] ? +m[2] : BASE[m[1]]) / u;
      if (px < 15.99) small.push(`${p} ${d.name} ${i + 1}: ${m[1]} ${px.toFixed(1)}px`);
    }
    for (const m of svg.matchAll(/<rect class="da-badge" x="([\d.-]+)" y="[\d.-]+" width="([\d.]+)"/g)) if (+m[1] < 0 || +m[1] + +m[2] > 240) out.push(`${p} ${d.name} ${i + 1}: badge`);
  }))));
  eq([small, out], [[], []], 'in a picture 117 px wide (a phone at 200% zoom) every label, badge, number and letter shows at 16 px or more, badges inside the picture');
  const kyc = TIPS.brother.focus.find((f) => f.id === 'speed').drills.find((d) => d.name === 'Know your carry').art;
  const L = [...DA.render(kyc, 2, { u }).matchAll(/<text class="da-t" x="([\d.]+)" y="([\d.]+)"/g)].map((m) => [+m[1], +m[2]]);
  eq([L.length, L.filter((l) => l[1] === 188).length, L.filter((l) => l[1] === 120).length], [3, 2, 1], 'M3’s three range labels that can’t share a row at that size: two under the flags, one above');
  const t = TIPS.dad.focus[0].drills[2].art;
  eq(DA.render(t, 0, { u: 0.8, label: 'x' }), DA.render(t, 0, { label: 'x' }), 'a picture big enough draws exactly as before');
}

section('Practice: Drills headings step down one level at a time (item 25)');
{
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const view = (app.match(/function renderTips\([\s\S]*?\n {2}\}/) || [''])[0];
  ok(/<h\$\{level\} class="fold-h">/.test(app) && /drillsView = \(\) => \(t \? [^\n]*\$\{foldsHtml\(parts, 3\)\}/.test(view) && /<div class="drill"[^\n]*\n\s*<h4>/.test((app.match(/function tipPart\([\s\S]*?\n {2}\}/) || [''])[0]), 'each focus area’s title is an H3 (under the H2 Tips & drills), so its drills’ H4s don’t skip a level');
}

section('Practice: the wedge matrix (each wedge’s carry at 7:30, 9:00 and 10:30)');
{
  let k = 0;
  const sw = (club, swing, carry, extra) => Object.assign({ id: 'w-' + (++k), time: `13:${String(k % 60).padStart(2, '0')}`, club, carry_yds: carry, total_yds: carry == null ? null : carry + 2, ball_speed_mph: 50, launch_deg: 32,
    apex_ft: 30, landing_deg: 46, hang_time_s: null, curve_ft: 0, offline_ft: 3, partial: true, swing }, extra || {});
  const full = (club, carry) => ({ id: 'f-' + (++k), time: '13:59', club, carry_yds: carry, total_yds: carry + 3, ball_speed_mph: 70, launch_deg: 30, apex_ft: 50, landing_deg: 48, hang_time_s: null, curve_ft: 0, offline_ft: 0 });
  const day = (d, shots) => ({ id: `${d}-toptracer`, date: d, device: 'Toptracer', shots });
  // four sessions with SW 9:00 swings: only the last three count; the oldest one's 90s don't
  const sessions = [
    day('2026-11-01', [sw('SW', '9:00', 90), sw('SW', '9:00', 90), sw('SW', '9:00', 90)]),
    day('2026-11-08', [sw('SW', '9:00', 48), sw('SW', '9:00', 50), full('SW', 75)]),
    day('2026-11-15', [sw('SW', '9:00', 52), sw('SW', '7:30', 31), sw('SW', '7:30', null), sw('PW', '10:30', 88)]),
    day('2026-11-22', [sw('SW', '9:00', 55), sw('SW', '9:00', 51), sw('SW', '10:30', 66), full('SW', 77), full('PW', 100)])
  ];
  const M = C.wedgeMatrix(sessions, 3);
  eq([M.SW['9:00'].carry, M.SW['9:00'].n, M.SW['9:00'].low, M.SW['9:00'].high, M.SW['9:00'].sessions.length, M.SW['9:00'].last], [51, 5, 48, 55, 3, '2026-11-22'],
    'SW 9:00: the middle of its shots from its last 3 sessions with them (48, 50, 52, 55, 51), not the oldest one’s');
  eq([M.SW['7:30'].carry, M.SW['7:30'].n], [31, 1], 'a wedge swing with no carry on the screen isn’t counted');
  eq([M.SW['10:30'].carry, M.PW['10:30'].carry, M.PW['9:00'], M.SW.Full], [66, 88, undefined, undefined], 'each club and length on its own; full swings aren’t in it');
  eq(C.wedgeMatrix([], 3), {}, 'no sessions, an empty matrix');
  eq(C.wedgeMatrix([day('2026-11-29', [full('SW', 70), Object.assign(full('SW', 40), { partial: true })])], 3), {}, 'a half swing without a length isn’t in it');
  // a wedge swing is a half swing: out of the full-swing numbers even if partial was left off
  const noFlag = sw('SW', '9:00', 50, { partial: undefined });
  const mix = [noFlag, full('SW', 75), full('SW', 76), full('SW', 74)];
  eq([C.practiceSwings(mix).get(noFlag), C.fullSwings(mix).length, C.clubData([{ id: 'm', shots: mix }]).SW.easy.length], ['partial', 3, 1],
    'a swing of 9:00 is a half swing, with or without partial: true');
  // the highlights name them
  const hl = C.buildHighlights([sessions[3]], null);
  eq(hl.find((h) => h.id === 'practice').text, '3 wedge swings to 9:00 and 10:30 (SW, 51–66 yds): left out of the numbers, and not counted as mis-hits. The wedge swings are in Practice’s wedge matrix.',
    'the highlights say which were wedge swings, and where they went');
  // a session of nothing but wedge swings isn't "ranges only"
  const only = C.buildHighlights([day('2026-12-01', [sw('SW', '9:00', 50), sw('SW', '9:00', 52), sw('PW', '7:30', 45)])], null).map((h) => h.text);
  eq(only, ['3 shots with 2 clubs (SW, PW), none of them full swings.', '3 wedge swings to 7:30 and 9:00 (SW, PW, 45–52 yds): left out of the numbers, and not counted as mis-hits. The wedge swings are in Practice’s wedge matrix.'],
    'a session of only wedge swings says so');
  // the replay's pin, with only half swings, goes where they finish
  const half = C.clubData([day('2026-12-01', [sw('SW', '9:00', 50), sw('SW', '9:00', 52), sw('SW', '9:00', 54)])]).SW;
  eq(C.pinFor(half, 'SW', null), 54, 'with only half swings, the pin is at their typical finish (52 carry + 2 roll)');
  // the half swing for a yardage (the Rounds tab's suggestion)
  eq([C.swingFor(53, M), C.swingFor(64, M), C.swingFor(40, M)], [{ club: 'SW', swing: '9:00', carry: 51, d: 2 }, { club: 'SW', swing: '10:30', carry: 66, d: 2 }, null],
    'the nearest wedge swing within 4 yds, or none');
  eq(C.swingFor(86, M, 4).club, 'PW', 'any club with wedge swings marked');
  // the data file's shape (scripts/check-data.js checks it)
  eq(C.SWING_LENGTHS, ['7:30', '9:00', '10:30'], 'the three lengths');
  ok(['PW', 'GW', 'AW', 'SW', 'LW'].every((c) => C.WEDGES.test(c)) && !C.WEDGES.test('9i'), 'the wedges');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/if \(C\.SWING_LENGTHS\.indexOf\(src\.swing\) >= 0\) \{ shot\.partial = true; shot\.swing = src\.swing; \}/.test(app), 'a shot added on the phone keeps its swing, as a half swing');
  const check = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'check-data.js'), 'utf8');
  ok(/"swing" must be one of/.test(check) && /needs "partial": true too/.test(check), 'the data check takes only the three lengths, with partial: true');
}

section('Practice: the combine (the same targets every time, scored 0 to 100)');
{
  // a ball's points: 100 on the target, 0 at a miss of a quarter of its distance
  const pts = (carry, off, t, drv) => C.combinePoints({ carry_yds: carry, offline_ft: off }, t, drv);
  eq([pts(100, 0, 100), pts(90, 0, 100), pts(100, 30, 100), pts(110, -30, 100), pts(75, 0, 100), pts(60, 0, 100)], [100, 60, 60, 43, 0, 0],
    'on the target 100; 10 yds short, or 10 yds right, 60; 0 at a miss of 25 yds or more at 100');
  eq([pts(220, 30, 200, true), pts(180, null, 200, true), pts(200, 0, 200, true)], [80, 60, 100], 'a drive loses points for falling short or missing the line, not for flying past');
  eq([pts(null, 0, 100), C.combinePoints({ carry_yds: 100 }, 100)], [null, 100], 'no carry, no points; no left or right number, carry alone');
  // a session's score
  let k = 0;
  const ball = (club, t, carry, off) => ({ id: 'c-' + (++k), time: '10:00', club, carry_yds: carry, total_yds: carry + 3, ball_speed_mph: 80, launch_deg: 20, apex_ft: 60, landing_deg: 42, hang_time_s: null, curve_ft: 0, offline_ft: off, target_yds: t });
  const day = (d, shots) => ({ id: d + '-toptracer', date: d, device: 'Toptracer', shots });
  const s1 = day('2026-12-01', [ball('PW', 85, 85, 0), ball('PW', 85, 80, 0), ball('PW', 85, 90, 15), ball('7i', 110, 100, 0), ball('7i', 110, 110, 0), ball('7i', 110, 120, -30),
    ball('Driver', 190, 200, 30), ball('Driver', 190, 170, 0), ball('Driver', 190, 150, 0), Object.assign(ball('9i', 95, 95, 0), { target_yds: undefined })]);
  const c1 = C.combineScore(s1);
  eq([c1.score, c1.balls, c1.targets.map((t) => [t.yds, t.driver, t.club, t.n, t.score])], [68, 9, [[85, false, 'PW', 3, 81], [110, false, '7i', 3, 71], [190, true, 'Driver', 3, 51]]],
    'the score is the average of every ball (PW 100, 76, 67; 7i 64, 100, 49; drives 79, 58, 16); the drive last; a ball with no target isn’t in it');
  eq(C.combineText(c1), 'Combine score: 68 of 100 (85 yds 81 · 110 yds 71 · Driver 51).', 'the highlight’s words');
  eq(C.buildHighlights([s1], null).find((h) => h.id === 'combine').score, 68, 'Stats’ highlights give a session’s combine score');
  ok(!C.buildHighlights([s1, day('2026-12-02', [])], null).some((h) => h.id === 'combine'), 'not when sessions are pooled');
  eq(C.combineScore(day('2026-12-01', [ball('PW', 85, 85, 0)].map((x) => Object.assign(x, { target_yds: undefined })))), null, 'no target, no combine');
  // the change from one to the next counts only when it's bigger than luck
  const s2 = day('2026-12-08', s1.shots.filter((x) => C.isNum(x.target_yds)).map((x) => Object.assign({}, x, { id: x.id + 'b', carry_yds: x.carry_yds + (x.target_yds - x.carry_yds) * 0.5, offline_ft: x.offline_ft / 2 })));
  const c2 = C.combineScore(s2), list = C.combines([s2, s1]);
  eq([list.map((c) => c.session.id), c2.score > c1.score], [['2026-12-01-toptracer', '2026-12-08-toptracer'], true], 'every combine, oldest first');
  eq(C.combineChange(c1, c2).sig, false, '+' + (c2.score - c1.score) + ' from 9 balls each is within luck');
  const tight = (sc, n) => ({ score: sc, mean: sc, sd: 6, balls: n });
  eq([C.combineChange(tight(60, 18), tight(70, 18)).sig, C.combineChange(tight(60, 18), tight(62, 18)).sig], [true, false], 'a 10-point change from steady balls is real; 2 points isn’t');
  // the plan: before his first combine, from his yardages; then the first combine's
  const dadPlays = { SW: 64, PW: 86, '9i': 96, '7i': 111, '5hy': 134, '5w': 137 };
  eq(C.combinePlan(dadPlays, [], null), { targets: [{ yds: 65, club: 'SW' }, { yds: 85, club: 'PW' }, { yds: 95, club: '9i' }, { yds: 110, club: '7i' }, { yds: 135, club: '5hy' }], driver: null, from: 'yardages' },
    'Dad’s plan from his yardages: five targets to the nearest 5, no two the same (his 5 hybrid and 5 wood both make 135), and no drive with no driver numbers');
  const m3Plays = { SW: 64, PW: 77, '9i': 95, '8i': 110, '7i': 118, '6i': 128, '4hy': 134, '3w': 149, Driver: 160 };
  eq(C.combinePlan(m3Plays, [], null).targets.map((t) => t.yds).concat(C.combinePlan(m3Plays, [], null).driver.yds), [65, 95, 110, 130, 150, 160], 'M3’s: spread evenly from his shortest to his longest, and a drive');
  const fromFirst = C.combinePlan(dadPlays, [s2, s1], null);
  eq([fromFirst.from, fromFirst.session.id, fromFirst.targets.map((t) => t.yds), fromFirst.driver.yds], ['first', '2026-12-01-toptracer', [85, 110], 190], 'after his first combine, its targets are the plan');
  const noDrive = day('2026-11-20', [ball('PW', 85, 85, 0)]);
  eq(C.combinePlan(dadPlays, [noDrive, s1], null).driver.yds, 190, 'a drive joins the plan with the first combine that has one');
  eq(C.combinePlan(dadPlays, [s1], { targets: [60, 90], driver: null }), { targets: [{ yds: 60, club: 'SW' }, { yds: 90, club: 'PW' }], driver: null, from: 'file' }, 'a combine block in the data file wins');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/if \(C\.isNum\(src\.target_yds\) && src\.target_yds > 0\) shot\.target_yds = src\.target_yds;/.test(app), 'a ball added on the phone keeps its combine target');
  const check = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'check-data.js'), 'utf8');
  ok(/"target_yds" must be the combine target/.test(check) && /so its score won't compare/.test(check), 'the data check takes a target in yards, and warns about targets that aren’t the plan’s');
}

section('Practice: a combine keeps its targets while it’s hit, and combines compare on the targets both had');
{
  let k = 0;
  const ball = (club, t, carry, off) => ({ id: 'k-' + (++k), time: '10:00', club, carry_yds: carry, total_yds: carry + 3, ball_speed_mph: 80, launch_deg: 20, apex_ft: 60, landing_deg: 42, hang_time_s: null, curve_ft: 0, offline_ft: off, target_yds: t });
  const day = (d, shots) => ({ id: d + '-toptracer', date: d, device: 'Toptracer', shots });
  const dadPlays = { SW: 64, PW: 86, '9i': 96, '7i': 111, '5hy': 134 };
  const start = C.combinePlan(dadPlays, [], null);
  const one = day('2026-12-05', [ball('SW', 65, 63, 6)]);
  const p1 = C.combinePlan({ SW: 60, PW: 86, '9i': 96, '7i': 111, '5hy': 134 }, [one], null, start);
  eq([p1.from, p1.targets.map((t) => t.yds), p1.targets[4].club], ['first', [65, 85, 95, 110, 135], '5hy'],
    'one ball in, the first combine keeps all five targets it started with (not just 65), even when that ball moves his numbers');
  eq(C.combinePlan(dadPlays, [day('2026-12-05', [ball('SW', 60, 63, 6)])], null, start).targets.map((t) => t.yds), [60], 'a first combine hit to other targets keeps its own');
  eq(C.combinePlan(dadPlays, [one], null, null).targets.map((t) => t.yds), [65], 'with no start, its own targets');
  eq(C.combinePlan(Object.assign({ Driver: 212 }, dadPlays), [one], null, start).driver, { yds: 210, club: 'Driver' }, 'no drives in a combine yet: his driver’s number now, once it has one');
  // two combines with different balls: compared on the targets both had
  const full = day('2026-12-01', [85, 85, 85, 110, 110, 110].map((t, i) => ball(t === 85 ? 'PW' : '7i', t, t + (i % 3) * 4 - 4, 0)));
  const part = day('2026-12-08', [85, 85, 85].map((t, i) => ball('PW', t, t + i * 2 - 2, 0)));
  const sh = C.combineShared(C.combineScore(full), C.combineScore(part));
  eq([sh.same, sh.n, sh.a.balls, sh.b.balls, sh.a.score], [false, 1, 3, 3, 87], 'compared on the one target both had, 3 balls each (at 85 yds: 81, 100 and 81 points, 87)');
  eq(C.combineShared(C.combineScore(full), C.combineScore(day('2026-12-09', [ball('9i', 95, 95, 0)]))), null, 'no target in common, no comparison');
  eq(C.combineShared(C.combineScore(full), C.combineScore(full)).same, true, 'the same targets');
  // the wedge matrix takes wedges only
  const M = C.wedgeMatrix([day('2026-12-05', [Object.assign(ball('8i', null, 120, 0), { partial: true, swing: '9:00' }), Object.assign(ball('SW', null, 50, 0), { partial: true, swing: '9:00' })])], 3);
  eq(Object.keys(M), ['SW'], 'an 8 iron at 9:00 isn’t a wedge swing, so it isn’t in the matrix (or the Rounds tab’s suggestions)');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/'entry-other-club'\(el\) \{[\s\S]{0,400}C\.SWING_LENGTHS\.indexOf\(ui\.entry\.swing\) >= 0 && ui\.entry\.club && !C\.WEDGES\.test\(ui\.entry\.club\)/.test(app), 'picking another club clears a wedge swing, as a club chip does');
  ok(/'open-session'\(b\) \{[^\n]*freshEntry\(\)/.test(app) && /freshEntry\(\);\n    resetImport\(\);/.test(app), 'opening or making a session starts the swing and the combine target fresh');
  ok(/start = C\.combinePlan\(combinePlays\(practiceClubs\(before\), before\), \[\], null\)/.test(app), 'the page works out the targets the first combine started with from the sessions before it');
  ok(/const sh = C\.combineShared\(prev, last\), ch = sh \? C\.combineChange\(sh\.a, sh\.b\) : null/.test(app), 'the latest combine is set against the last one on the targets both had');
  const check = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'check-data.js'), 'utf8');
  ok(/GolfCore\.combinePlan\(\{\}, data\.sessions/.test(check), 'the data check scores against the page’s plan (the drive from the first combine with one)');
}

section('Practice: each club as it’s been lately');
{
  let k = 0;
  const ball = (club, carry, o) => Object.assign({ id: 'l-' + (++k), time: null, club, carry_yds: carry, total_yds: carry == null ? null : carry + 5, ball_speed_mph: 100, launch_deg: 20, offline_ft: 0 }, o);
  const day = (date, list) => ({ id: date + '-toptracer', date, device: 'Toptracer', shots: list }), three = (club, carry) => [-1, 0, 1].map((d) => ball(club, carry + d));
  const days = [day('2026-06-01', three('7i', 100)), day('2026-06-08', three('7i', 110)), day('2026-06-15', three('7i', 120)), day('2026-06-22', three('7i', 140)), day('2026-06-29', [ball('7i', 132), ball('PW', 90)])];
  const L = C.clubsLately([days[3], days[0], days[4], days[1], days[2]]);
  eq([Object.keys(L).sort(), L['7i'].session.date, L['7i'].last, L['7i'].sessions.map((x) => x.date)], [['7i', 'PW'], '2026-06-22', '2026-06-29', ['2026-06-29', '2026-06-22', '2026-06-15']],
    'judged on its latest day with three carries, its yardages from its last three days, whatever order they come in');
  eq([L['7i'].typical, L['7i'].carries, L['7i'].entry.shots.length, L['7i'].pooled.shots.length], [132, 7, 3, 7], 'the middle of those seven carries, and the day it’s judged on by itself');
  eq([L.PW.session.date, L.PW.typical, L.PW.carries], ['2026-06-29', 90, 1], 'a club with one ball: that one, until there’s more');
  // a screen that only shows ball speed has no carry to give, so it doesn't push out a day that has
  const M = C.clubsLately(days.slice(0, 3).concat(day('2026-07-06', [ball('7i', null), ball('7i', null), ball('7i', null)])));
  eq([M['7i'].sessions.map((x) => x.date), M['7i'].typical, M['7i'].last], [['2026-06-15', '2026-06-08', '2026-06-01'], 110, '2026-07-06'], 'a day with no carries doesn’t push out one that has them');
  const N = C.clubsLately([day('2026-07-06', [ball('7i', null)])]);
  eq([N['7i'].typical, N['7i'].carries, N['7i'].last], [null, 0, '2026-07-06'], 'and with none at all there’s no number to play');
  eq([C.clubsLately([]), C.clubsLately(null), C.clubsLately([{ id: 'r', date: '2026-07-01', summary: {} }])], [{}, {}, {}], 'nothing hit: no clubs');
}
