// Tests for reading a launch monitor's screen (js/live.js). Loaded by tests/core.test.js, which runs them
// all: node tests/core.test.js
// The ten pictures in tests/fixtures/live-*.png are made up: invented shots on screens drawn by a program,
// ten dark tiles (three shots of it: none yet, one, and the next), a light list of one shot's numbers, a
// list of balls, a row each, with the last one's numbers big over a (painted) camera's picture (none yet, three
// balls, and a fourth), and another with numbers up there that its list hasn't got (none yet, one ball, and a
// second). live-badges.png is a sheet of made-up badges, a band each: seven with a club on, one with somebody's
// initials, one with a loft, and a band with two. No picture of a real app belongs in this public repo. The camera is made
// up here too: it films those pictures at an angle.
'use strict';
const { eq, ok, section } = global.T;
const PEOPLE = require('./people.js');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const L = require('../js/live.js');
const FL = require('../js/flight.js');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const src = fs.readFileSync(path.join(root, 'js', 'live.js'), 'utf8');
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);

section('Reading the launch monitor’s screen (js/live.js)');

// ----- the words and numbers on a line -----
{
  const pv = (t, loose) => { const p = L.valueOf(t, loose); return p ? [p.v, p.dir || (p.minus ? '-' : ''), p.unit] : null; };
  eq(['152.3', '152.3YDS', '12.4 R', 'R 12.4', 'L8', '◀23', '-3.1°', '152,3', '1O4.8 mph', '4.2 yds L', '11.7Lyds'].map((t) => pv(t)),
    [[152.3, '', ''], [152.3, '', 'yds'], [12.4, 'R', ''], [12.4, 'R', ''], [8, 'L', ''], [23, 'L', ''], [3.1, '-', '°'], [152.3, '', ''], [104.8, '', 'mph'], [4.2, 'L', 'yds'], [11.7, 'L', 'yds']],
    'a number with its unit and its left or right, whichever way round they’re written; an O among digits is a 0');
  eq(['7IRON', '10:42', '2/14', 'L4.2R', '--', '', 'CARRY'].map((t) => pv(t)), [null, null, null, null, null, null, null], 'a club, a time, a fraction, dashes and a word aren’t numbers, and nor is one with both an L and an R');
  eq([pv('10.4RDS'), pv('10.4RDS', 1), pv('10.4RDS', 2), pv('4.2YOS', 1), pv('6.1LYDS', 2)], [null, [10.4, '', 'yds'], [10.4, 'R', 'yds'], [4.2, '', 'yds'], [6.1, 'L', 'yds']],
    'an R run into its unit is still an R on a number that comes with a side, and a letter of the unit can be misread');
  const fv = (id, t, unit, signed) => r2(L.fieldValue(id, L.valueOf(t), unit, signed));
  eq([fv('carry', '152.3', 'yds'), fv('carry', '139.3', 'm'), fv('side', '4.2 R', 'yds'), fv('side', 'L 7.4', 'yds'), fv('side', '-3.1', 'ft'), fv('side', '0.0', 'yds'), fv('speed', '180', 'km/h'), fv('apex', '25', 'yds'), fv('spin', '5,432', 'rpm')],
    [152.3, 152.34, 12.6, -22.2, -3.1, 0, 111.85, 75, 5432], 'each in the game’s units: yards, feet for the side and the height, mph; left is negative; a comma in the thousands');
  eq([fv('carry', '1523', 'yds'), fv('speed', '1124', 'mph'), fv('launch', '75', '°'), fv('carry', '-152.3', 'yds'), fv('carry', '12 L', 'yds'), fv('side', '4.2', 'yds'), fv('side', '4.2', 'yds', true), fv('sidecarry', '4.2 L', 'yds'), fv('sidecarry', '4.2', 'yds'), fv('axis', '5.1 R', '°'), fv('axis', '5.1', '°')],
    [null, null, null, null, null, null, 12.6, -12.6, null, 5.1, null], 'nothing impossible gets through: too big, a carry to one side, or a side with no L or R (unless this screen writes left as a minus)');
  eq([fv('attack', '-3.2', '°'), fv('attack', '+1.5', '°'), fv('attack', '3.2', '°'), fv('attack', '3.2', '°', true), fv('attack', '0.0', '°'), fv('attack', '3.2 L', '°'), fv('attack', '-31', '°'), fv('path', '2.4 L', '°'), fv('path', '-2.4', '°'), fv('path', '2.4', '°')],
    [-3.2, 1.5, null, 3.2, 0, null, null, -2.4, -2.4, null], 'an angle of attack goes down with a minus, and one with no sign on it is up only where a minus has been seen: it could be one that was missed');
  // names, as different launch monitors write them
  eq(['CARRY', 'Carry Distance', 'Flat carry', 'Total', 'Ball Speed', 'BALLSPEED', 'Club Speed', 'Club Head Speed', 'Smash Factor', 'Launch Angle', 'Launch Direction', 'HLA', 'Apex', 'Height', 'Descent Angle', 'Landing', 'Offline', 'Deviation', 'Hang time', 'Spin Rate', 'Side Carry', 'Side travel', 'Spin Axis', 'Side Spin', 'Club Path', 'Angle of Attack', 'Curve'].map((t) => (L.nameOf(t) || {}).id),
    ['carry', 'carry', 'carry', 'total', 'speed', 'speed', 'club', 'club', 'smash', 'launch', 'start', 'start', 'apex', 'apex', 'descent', 'descent', 'side', 'side', 'hang', 'spin', 'sidecarry', 'sidecarry', 'axis', '-sidespin', 'path', 'attack', '-curve'],
    'the names Rapsodo, Toptracer, Garmin and others print, each to its number; ones it doesn’t keep are known too, so their numbers aren’t taken for another’s');
  eq(['BA11 SPEED', 'CARPY', 'T0TAL', 'LAUNOH ANGLE', 'SESSION', 'PRACTICE', 'Home'].map((t) => (L.nameOf(t) || {}).id), ['speed', 'carry', 'total', 'launch', undefined, undefined, undefined], 'a letter or two misread in a long name is let go; other words aren’t names');
}

// ----- one shot's numbers, checked together -----
{
  const good = L.checkReading({ carry: 152.3, total: 160.1, side: 12.6, speed: 112.4, launch: 18.7, apex: 82.5, club: 84.5, smash: 1.33 });
  eq([good.carry, good.total, good.side, good.speed, good.club, good.smash, good.left], [152.3, 160.1, 12.6, 112.4, 84.5, 1.33, []], 'a reading that adds up is kept whole');
  const real = { carry: 152.3, total: 160.1, side: 12.6, speed: 112.4, launch: 18.7, apex: 82.5, descent: 44.1, hang: 6.1, club: 84.5, smash: 1.33 }, but = (o) => L.checkReading(Object.assign({}, real, o));
  eq([but({ total: 101.2 }), but({ side: 900 }), but({ sidecarry: -900 }), but({ speed: 12.4 }), but({ apex: 8.2 }), but({ apex: 280 }), but({ hang: 11 }), but({ descent: 4.1 }), but({ club: 45 }), but({ smash: 1.13 })].map((g) => [g.carry].concat(g.left).join(' ')),
    ['152.3 total', '152.3 side', '152.3 sidecarry', '152.3 speed', '152.3 apex', '152.3 launch apex', '152.3 hang', '152.3 descent', '152.3 club', '152.3 smash'],
    'one that can’t go with the carry is left out and named, and the shot still plays: a total shorter than it, a side, a ball speed, a height, a time or a landing no such shot has, a smash factor that isn’t the ball’s speed over the club’s');
  eq([but({ total: 101.2 }).total, but({ speed: 12.4 }).speed, but({ speed: 12.4 }).total], [undefined, undefined, 160.1], 'and it’s the odd one that goes, not the rest');
  eq([L.checkReading({ total: 160 }), L.checkReading({ carry: 0.2 })], [null, null], 'no carry, no shot');
  // the carry's the odd one out: a digit gone from it
  eq([but({ carry: 52.3 }), but({ carry: 15.2 }), but({ carry: 12.3 }), L.checkReading({ carry: 52.3, total: 160.1 }), L.checkReading({ carry: 52.3, speed: 112.4, launch: 18.7 }), L.checkReading({ carry: 15.3, apex: 82.5, hang: 6.1 }), L.checkReading({ carry: 161, total: 16.9, speed: 31 })], [null, null, null, null, null, null, null],
    'a carry the rest say is wrong is no shot at all, rather than one he never hit: a digit gone from it, or its point');
  // every real shot in tests/people, topped ones and all
  const all = [];
  ['gus', 'nate', 'leo'].forEach((p) => PEOPLE.file(p).sessions.forEach((s) => s.shots.forEach((x) => { if (x.carry_yds >= 1) all.push({ carry: x.carry_yds, total: x.total_yds, side: x.offline_ft, speed: x.ball_speed_mph, launch: x.launch_deg, apex: x.apex_ft, descent: x.landing_deg, club: x.club_speed_mph, smash: x.smash_factor, hang: x.hang_time_s }); })));
  const whole = all.filter((r) => { const g = L.checkReading(r); return g && !g.left.length; }).length;
  ok(all.length > 800 && whole >= all.length * 0.995, `${whole} of the ${all.length} real shots go through whole`);
  const cutOff = [], got = (r) => ['total', 'speed', 'launch', 'apex'].every((k) => r[k] != null);
  all.filter(got).forEach((r) => { const c = r.carry; if (c >= 100) cutOff.push(Object.assign({}, r, { carry: c % 100 })); if (c >= 10) cutOff.push(Object.assign({}, r, { carry: Math.floor(c / 10) })); });
  const through = cutOff.filter((r) => r.carry >= 1 && L.checkReading(r)).length;
  ok(cutOff.length > 1000 && through <= cutOff.length * 0.002, `and with the first or last digit of the carry gone, ${through} of ${cutOff.length} would play`);
  eq([L.sameReading(good, { carry: 152.8, total: 160.1, side: 12.6 }), L.sameReading(good, Object.assign({}, good, { side: -12.6 })), L.sameReading(good, null), L.sameReading(good, { carry: 152.3, total: 160.1 })], [false, false, false, true], 'a new shot when any number changed; one the first reading missed doesn’t make it new');
  eq([L.sameShot(good, { carry: 152.3, speed: 112.4, total: 163 }), L.sameShot(good, { carry: 152.3, total: 160.1, side: 12.6, speed: 99 }), L.sameShot(good, { carry: 152.3, speed: 99, total: 163 }), L.sameShot(good, { carry: 151, total: 160.1, side: 12.6 }), L.sameShot({ carry: 152.3, total: 160.1, sidecarry: 9 }, { carry: 152.3, total: 160.1, sidecarry: -9 })], [true, true, false, false, false],
    'the launch monitor can fill its numbers in one at a time: the same carry and ball speed, or carry, total and side, is the same ball');
  // the shot it hands the game flies the way the screen says
  const sh = L.toShot({ carry: 150, total: 162, side: -15, start: 2.5, speed: 110, launch: 19, apex: 80, descent: 44 }, '7i'), tr = FL.trajectory(sh, { kind: 'iron' });
  eq([sh.club, sh.carry_yds, sh.total_yds, sh.offline_ft, sh.ball_speed_mph, sh.launch_deg, sh.apex_ft, sh.landing_deg], ['7i', 150, 162, -15, 110, 19, 80, 44], 'the shot in the data files’ keys');
  ok(Math.abs(tr.start - Math.tan(2.5 * Math.PI / 180)) < 2e-4 && Math.abs(tr.rest.x + 5) < 1e-6 && sh.curve_ft < 0, `a ball started 2.5° right that finishes 15 ft left curved ${sh.curve_ft} ft (a draw), and the flight starts and finishes there`);
  eq(sh.curve_ft, Math.round(FL.curveOf(Object.assign(L.toRecord({ carry: 150, total: 162, side: -15, start: 2.5 }, '7i', '10:42'))) * 10) / 10, 'the same curve his Stats work out from the shot as it’s kept');
  ok(Math.abs(L.toShot({ carry: 20, total: 20, side: 600, start: -30 }, '7i').curve_ft) === 150, 'one no ball could have is held in');
  eq(L.toShot({ carry: 98.6 }, '9i').offline_ft, 0, 'no side read: it plays straight');
  const on = L.toShot({ carry: 150, total: 162, start: -2.5, speed: 110, launch: 19 }, '7i'), fl = FL.trajectory(on, { kind: 'iron' });
  ok(on.curve_ft === 0 && Math.abs(on.offline_ft + 3 * Math.tan(2.5 * Math.PI / 180) * 157.2) < 0.06 && Math.abs(fl.start + Math.tan(2.5 * Math.PI / 180)) < 2e-4, 'or, with the direction it started in, straight on from there', on);
  const kept = L.toRecord({ carry: 150, total: 162, start: -2.5 }, '7i', '10:42');
  eq([kept.offline_ft, kept.curve_ft, kept.launch_dir_deg], [null, null, -2.5], 'and what’s kept is only that direction: the screen never said where it finished');
  // side carry is where it landed: the curve's what took it there, and it rolls on the way it was heading
  const deg = (v) => Math.atan(v) * 180 / Math.PI, sc = { carry: 150, total: 162, start: 2.5, sidecarry: -15, speed: 110, launch: 19 }, down = L.toShot(sc, '7i'), fd = FL.trajectory(down, { kind: 'iron' });
  ok(Math.abs(fd.land.x * 3 + 15) < 0.1 && Math.abs(deg(fd.start) - 2.5) < 0.05 && fd.rest.x < fd.land.x - 0.3 && Math.abs(fd.rest.x * 3 - down.offline_ft) < 1e-6, `with side carry, the ball starts 2.5° right, lands 15 ft left and runs on to ${-down.offline_ft} ft left`, [fd.land.x * 3, deg(fd.start), fd.rest.x * 3]);
  const far = L.toShot({ carry: 150, total: 162, sidecarry: 30 }, '7i'), ff = FL.trajectory(far, { kind: 'iron' });
  ok(far.curve_ft === null && Math.abs(ff.land.x * 3 - 30) < 0.1 && ff.rest.x > ff.land.x, 'with nothing about how it started, straight at where it landed', [far, ff.land.x * 3]);
  const wild = FL.trajectory(L.toShot({ carry: 150, total: 162, start: -20, sidecarry: 150 }, '7i'), { kind: 'iron' });
  ok(Math.abs(wild.land.x * 3 - 150) < 0.1 && Math.abs(wild.curveY) <= 50, 'one that bent more than any ball does still lands where it did');
  eq([L.toShot(Object.assign({ side: -21 }, sc), '7i').offline_ft, L.toShot(Object.assign({ side: -21 }, sc), '7i').curve_ft], [-21, L.toShot({ carry: 150, total: 162, start: 2.5, side: -21 }, '7i').curve_ft], 'where it finished is what counts when the screen has both');
  eq([L.toRecord(sc, '7i').offline_ft, L.toRecord(Object.assign({ side: -21 }, sc), '7i').offline_ft, L.toRecord(sc, '7i').curve_ft], [-15, -21, null], 'what’s kept for his sessions is the side the screen showed, as a launch monitor’s own file has it');
  // the direction and the tilt of its spin: the site's own ball flight says how far that bends it
  const tilt = (a, more) => L.toShot(Object.assign({ carry: 150, total: 158, start: 0, speed: 105, launch: 19, axis: a }, more), '7i').curve_ft / 3;
  ok(tilt(5) > 4 && tilt(5) < 9 && Math.abs(tilt(-5) + tilt(5)) < 0.1 && tilt(10) > 1.8 * tilt(5) && tilt(0) === 0, `with a spin axis and no side, a 150-yd 7 iron tilted 5° right curves ${Math.round(tilt(5) * 10) / 10} yds right`, [tilt(-5), tilt(5), tilt(10)]);
  eq(L.toShot({ carry: 150, total: 162, start: 2.5, sidecarry: -15, axis: 12, speed: 110, launch: 19 }, '7i').curve_ft, down.curve_ft, 'where it landed is measured, so it goes before the tilt');
  const told = L.toRecord({ carry: 150, start: 1, axis: 5.04, path: -2.1, attack: -3.3 }, '7i');
  eq([told.curve_ft, told.spin_axis_deg, told.club_path_deg, told.attack_angle_deg, 'spin_axis_deg' in L.toRecord({ carry: 150 }, '7i')], [null, 5, -2.1, -3.3, false], 'and no curve worked out from it is kept: only what the screen showed, its tilt and how the club came in among them');
  // how high it went and how it came down, when the screen doesn't say: closer to what the real shots did than
  // the replay's rule of thumb is, and never kept
  const hit = [], out = { launch: [[], []], apex: [[], []], land: [[], []] }, half = (l) => l.sort((x, y) => x - y)[l.length >> 1];
  ['gus', 'nate', 'leo'].forEach((p) => PEOPLE.file(p).sessions.forEach((q) => (q.shots || []).forEach((x) => { if (/[iW]$/.test(x.club) && [x.carry_yds, x.total_yds, x.ball_speed_mph, x.launch_deg, x.apex_ft, x.landing_deg].every(Number.isFinite) && x.carry_yds > 40 && x.launch_deg > 6) hit.push(x); })));
  hit.forEach((x) => {
    const r = { carry: x.carry_yds, total: x.total_yds, speed: x.ball_speed_mph, launch: x.launch_deg }, k = { kind: 'iron' }, rule = (more) => FL.trajectory(Object.assign({ club: x.club, carry_yds: x.carry_yds, total_yds: x.total_yds, launch_deg: x.launch_deg }, more), k);
    out.apex[0].push(Math.abs(L.toShot(r, x.club).apex_ft - x.apex_ft)); out.apex[1].push(Math.abs(rule({}).apex * 3 - x.apex_ft));
    out.land[0].push(Math.abs(L.toShot(Object.assign({ apex: x.apex_ft }, r), x.club).landing_deg - x.landing_deg)); out.land[1].push(Math.abs(rule({ apex_ft: x.apex_ft }).landing - x.landing_deg));
    if (/i$/.test(x.club)) { out.launch[0].push(Math.abs(L.toShot({ carry: x.carry_yds, apex: x.apex_ft }, x.club).launch_deg - x.launch_deg)); out.launch[1].push(Math.abs(20 - x.launch_deg)); }
  });
  ok(hit.length > 300 && half(out.land[0]) < 1.5 && half(out.land[0]) < 0.5 * half(out.land[1]) && half(out.apex[0]) < half(out.apex[1]) && half(out.launch[0]) < half(out.launch[1]), `worked out for ${hit.length} real irons and wedges, half are within ${half(out.land[0]).toFixed(1)}° coming down (by the rule of thumb, ${half(out.land[1]).toFixed(1)}°) and ${half(out.apex[0]).toFixed(1)} ft in height (${half(out.apex[1]).toFixed(1)})`, [out.launch.map(half), out.apex.map(half), out.land.map(half)]);
  eq([L.toShot({ carry: 210, speed: 140, launch: 13 }, 'Driver').apex_ft, L.toShot({ carry: 150 }, '7i').apex_ft, L.toShot({ carry: 80, apex: 70 }, 'SW').launch_deg], [null, null, null], 'not where the rule of thumb does as well, or with too little to go by');
  const bare = L.toRecord({ carry: 150, total: 158, speed: 105, launch: 19 }, '7i');
  eq([bare.apex_ft, bare.landing_deg, bare.launch_deg, L.toRecord({ carry: 150, apex: 80 }, '7i').launch_deg, Object.keys(bare)], [null, null, 19, null, ['time', 'club', 'carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft']], 'and none of it’s kept');
  eq([L.toShot({ carry: 150, speed: 105, launch: 19, apex: 80, descent: 44 }, '7i').landing_deg, L.toShot({ carry: 150, speed: 105, launch: 19, apex: 80 }, '7i').apex_ft], [44, 80], 'what the screen does show is what it goes by');
  // as it's kept: only what the screen showed
  eq(L.toRecord({ carry: 98.6, total: 101.9, side: -35.1, start: -5.3, speed: 81, club: 70.8, smash: 1.14 }, 'PW', '10:42'),
    { time: '10:42', club: 'PW', carry_yds: 98.6, total_yds: 101.9, ball_speed_mph: 81, launch_deg: null, apex_ft: null, landing_deg: null, hang_time_s: null, curve_ft: null, offline_ft: -35.1, club_speed_mph: 70.8, smash_factor: 1.14, launch_dir_deg: -5.3 },
    'what’s saved for his sessions is only what the screen showed: the curve worked out for the game isn’t there, and what it didn’t show is null');
  eq(L.toRecord({ carry: 98.6 }, 'PW', '10:42').offline_ft, null, 'nor is a side it never saw');
  eq([L.readingText({ carry: 152.3, total: 160.12, side: 12.6, speed: 112.4 }, {}), L.readingText({ carry: 50, side: -3 }, { side: 'ft' }), L.readingText({ carry: 50, side: 0 }, {}), L.readingText({ carry: 50, start: -2.34, speed: 61 }, {}), L.readingText({ carry: 50, start: 0 }, {}), L.readingText({ carry: 50, sidecarry: 9, start: 1 }, {})],
    ['152.3 carry · 160.1 total · 4.2 yds right · 112.4 mph', '50 carry · 3 ft left', '50 carry · straight', '50 carry · started 2.3° left · 61 mph', '50 carry · started straight', '50 carry · 3 yds right'], 'the reading in words, in the screen’s units');
  // two looks at each number
  const at = (v, p, dir) => ({ v: { v, dec: 1, dir: dir || '', minus: false }, p });
  eq([L.settleLooks([at(152.3, 0.8), at(152.3, 0.8)]).sure, L.settleLooks([at(152.3, 0.8), at(152.8, 0.8)]).sure, L.settleLooks([at(4.2, 0.95, 'L'), at(4.2, 0.95, 'R')]).sure, L.settleLooks([null, null]).v], [true, false, false, null],
    'two looks that agree back each other up; two that don’t, by a digit or by an L and an R, leave it unsure, and an unsure number is left out');
  eq([L.settleLooks(Array(6).fill(at(5.5, 0.4))).sure, L.settleLooks(Array(4).fill(at(152.3, 0.5))).sure, L.settleLooks([at(5.5, 0.4), at(5.5, 0.4), at(5.5, 0.97)]).sure], [false, false, true],
    'one that something could be hidden from is no surer for being seen again, until a look that hides nothing says the same');
  const says = (t, p) => ({ v: L.valueOf(t), p }), four = (t, odd, p) => { const o = L.settleLooks([says(t, 0.99), says(odd, p), says(t, 0.99), says(t, 0.99)]); return o.sure ? o.v.t : '?'; };
  eq([four('5.4L', '5.1L', 0.3), four('5.4L', '5', 0.34), four('5.4L', '5.4R', 0.4), four('5.4L', '5.1L', 0.7), four('52.1', '152.1', 0.4), four('5.4', '-5.4', 0.4), four('5.4', '5.4L', 0.4)], ['5.4L', '5.4L', '5.4L', '?', '?', '?', '?'],
    'one faint look that says something else doesn’t spoil three clear ones, unless there’s more to it than to them: a digit, a minus or an L they haven’t seen');
  eq(L.settleLooks([says('5.4L', 0.99), says('5.1L', 0.3), says('5.4L', 0.99)]).sure, false, 'two aren’t enough for that');
}

// ----- spotting a new shot -----
{
  const sig = (v) => new Float32Array(384).fill(v), noisy = sig(40).map((v, i) => v + (i % 5));
  ok(!L.changed(sig(40), noisy) && L.changed(sig(40), sig(40).map((v, i) => (i % 3 ? v : 220))), 'faint noise isn’t a change; a digit flipping a third of the pixels is');
  const shade = (k, add) => L.evened(Uint8ClampedArray.from({ length: 384 }, (_, i) => (i % 7 < 2 ? 220 : 30) * k + add));
  ok(!L.changed(shade(1, 0), shade(0.8, 25)), 'nor is the camera brightening or dimming the picture');
  const feed = (d, list) => list.map(([v, t]) => d.feed([sig(v)], t));
  eq(feed(L.detector({ settle: 700 }), [[40, 0], [40, 250], [200, 500], [90, 750], [90, 1000], [90, 1400], [90, 1500], [90, 1750]]), [false, false, false, false, false, false, true, false], 'it says read once, when the numbers have held still 700 ms after the last change');
  const wobbly = L.detector({ settle: 500, most: 1800 });
  eq(feed(wobbly, [[40, 0], [90, 250], [140, 500], [90, 750], [140, 1000], [90, 1250], [140, 1500], [90, 1750], [140, 2100]]), [false, false, false, false, false, false, false, false, true], 'a camera on a wobbly stand never holds still: it waits 1.8 s at the most');
  const d = L.detector({ settle: 500 });
  d.reset();
  d.keep([sig(40)]);   // (what was on the screen as it was read)
  eq(feed(d, [[90, 250], [90, 500], [90, 800]]), [false, false, true], 'a ball hit while the last one is being read is a change from what was read, not the new normal');
  // some apps put a number over what their camera sees, which never holds still
  const both = L.detector({ settle: 500 }), says = Array.from({ length: 44 }, (_, i) => both.feed([sig(i % 2 ? 40 : 200), sig(i < 30 ? 40 : 90)], i * 250));
  eq([says.slice(12, 30).some(Boolean), says.slice(30).map((v, i) => (v ? i : -1)).filter((i) => i >= 0)], [false, [2]], 'a place that’s never still isn’t waited for, or read again and again: it goes by the one beside it');
}

// ----- whole screens -----
function png(file) {
  const b = fs.readFileSync(path.join(__dirname, 'fixtures', file)), idat = [];
  let w = 0, h = 0;
  for (let i = 8; i < b.length;) {
    const n = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[9] !== 0) throw new Error('an 8-bit grey PNG is needed'); }
    if (type === 'IDAT') idat.push(d);
    i += 12 + n;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), g = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, f = raw[y * (w + 1)]; x < w; x++) {
    const a = x ? g[y * w + x - 1] : 0, u = y ? g[(y - 1) * w + x] : 0, c = x && y ? g[(y - 1) * w + x - 1] : 0, e = a + u - c;
    const pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c);
    g[y * w + x] = (raw[y * (w + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f]) & 255;
  }
  return { g, W: w, H: h };
}
// a place cut out of a picture the way the page does it: big digits brought down to about 48 pixels
function cut(f, p) {
  if (!p.dh) p = L.roomy(p, f.W, f.H);
  const r = L.rectOf(p, f.W, f.H), s = Math.min(1, p.dh ? 48 / (p.dh * f.H) : 90 / (p.box.h * f.H)), w = Math.max(1, Math.round(r.w * s)), h = Math.max(1, Math.round(r.h * s)), g = new Uint8ClampedArray(w * h), kx = r.w / w, ky = r.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0, n = 0;
    for (let j = Math.floor(r.y + y * ky); j < Math.max(Math.floor(r.y + y * ky) + 1, r.y + (y + 1) * ky); j++) for (let i = Math.floor(r.x + x * kx); i < Math.max(Math.floor(r.x + x * kx) + 1, r.x + (x + 1) * kx); i++) if (i < f.W && j < f.H) { v += f.g[j * f.W + i]; n++; }
    g[y * w + x] = v / n;
  }
  return { g, w, h, s, p: Object.assign({}, p, { x: r.x / f.W, y: r.y / f.H }) };
}
// every place read once, as the page would take it
function readAll(f, at) {
  const out = {}, unsure = [];
  Object.keys(at.places).forEach((id) => {
    const q = cut(f, at.places[id]), r = L.readPlace(q.g, q.w, q.h, q.p, f.W, f.H, q.s, id), v = r && r.v && r.p >= L.SURE ? L.fieldValue(id, r.v, at.units[id], false) : null;
    if (v == null) unsure.push(id); else out[id] = r2(v);
  });
  return { out, unsure };
}
section('the launch monitor’s screen: the club he’s picked, off its badge');
{
  const sheet = png('live-badges.png'), H = 130, band = (i) => { const px = new Uint8ClampedArray(4 * sheet.W * H); for (let k = 0; k < sheet.W * H; k++) { px[4 * k] = px[4 * k + 1] = px[4 * k + 2] = sheet.g[i * H * sheet.W + k]; px[4 * k + 3] = 255; } return px; };
  const got = Array.from({ length: sheet.H / H }, (_, i) => L.badgeIn(band(i), sheet.W, H));
  eq(got.slice(0, 7).map((b) => b && b.club), ['7i', 'PW', 'Driver', '3w', '4hy', '9i', 'SW'], 'a round badge with a club on it is read, light on dark or dark on light');
  ok(got.slice(0, 7).every((b) => b.p >= L.BADGE.sure && b.r > 20 && b.r < 45), 'and it’s sure of each');
  eq(got.slice(7), [null, null, null], 'one with somebody’s initials isn’t a club, nor is a loft; and with two clubs there, as on the page to pick one from, it can’t tell');
  eq(L.discsIn(band(9), sheet.W, H).map((o) => [Math.round(o.x / 10), Math.round(o.y / 10)]), [[20, 6], [52, 6]], 'though it saw them both');
  const flat = new Uint8ClampedArray(4 * 640 * 200).fill(240), box = flat.slice();
  for (let y = 40; y < 120; y++) for (let x = 300; x < 380; x++) box[4 * (y * 640 + x)] = box[4 * (y * 640 + x) + 1] = 40;
  eq([L.badgeIn(flat, 640, 200), L.discsIn(box, 640, 200)], [null, []], 'a bare screen has none, and a square button isn’t round');
  eq(['7i', '7I', '71', 'Pw', 'PW', 'Dr', '1W', '3w', '3W', '4h', '4Hy', 'AW', 'Gw', 'Lw'].map(L.clubOn), ['7i', '7i', '7i', 'PW', 'PW', 'Driver', 'Driver', '3w', '3w', '4hy', '4hy', 'GW', 'GW', 'LW'], 'however each app writes it');
  eq(['', 'D', 'P', 'W', '7', '51', '61', '56', '60°', '1i', '8w', 'JD', 'OK', '7x', null].map(L.clubOn), ['', 'D', 'P', 'W', '7', '51', '61', '56', '60°', '1i', '8w', 'JD', 'OK', '7x', null].map(() => null), 'and nothing else is one: a D alone, or a 51, could be something else');
}

const T1 = { carry: 152.3, total: 160.1, side: 12.6, speed: 112.4, launch: 18.7, start: 1.6, apex: 82, descent: 44.1, club: 84.5, smash: 1.33 };
const T2 = { carry: 98.6, total: 101.9, side: -35.1, speed: 81, launch: 27.5, start: -5.3, apex: 71, descent: 48.9, club: 70.8, smash: 1.14 };
const LIST = { carry: 141, total: 149.5, side: -23, speed: 104.8, launch: 16.2, apex: 68, descent: 41, hang: 5.21 };
const sorted = (o) => Object.keys(o).sort().map((k) => `${k} ${o[k]}`);
const one = png('live-tiles-1.png'), two = png('live-tiles-2.png'), none = png('live-tiles-0.png'), list = png('live-list.png');
{
  const got = L.find(one.g, one.W, one.H), at = L.placesFrom(got, one.g);
  ok(L.enough(got), 'a screen of tiles: it’s a launch monitor’s, with a carry');
  eq(sorted(readAll(one, at).out), sorted(T1), 'all ten numbers are found by the names over them, and read right, with their units and sides');
  eq([got.units.carry, got.units.side, got.units.apex, got.units.speed], ['yds', 'yds', 'ft', 'mph'], 'each in the unit beside it');
  // the next shot, in the same places
  eq(sorted(readAll(two, at).out), sorted(T2), 'the next shot is read in the same places, without looking for them again');
  const still = Object.keys(at.names).every((id) => { const q = cut(two, at.names[id]), m = L.readName(q.g, q.w, q.h, q.p, two.W, two.H, q.s); return m && Math.abs(m.dx) * two.W < 1.5 && Math.abs(m.dy) * two.H < 1.5; });
  ok(still && Object.keys(at.names).length === 10, 'and the names are all where they were');
  // another number's in its place, by its unit
  const as = (from, id) => { const q = cut(one, at.places[from]), r = L.readPlace(q.g, q.w, q.h, q.p, one.W, one.H, q.s, id); return r && r.v ? r.p : 0; };
  eq([as('apex', 'carry'), as('speed', 'carry'), as('launch', 'carry'), as('descent', 'apex'), as('carry', 'speed')].filter((p) => p > 0.01), [], 'a number with another one’s unit isn’t taken for this one: a carry isn’t in feet, mph or degrees');
  // some draw a big number's decimals, or its letter, greyer than the rest
  const greyer = (x0, x1, id) => { const g = new Uint8ClampedArray(one.g), f = { g, W: one.W, H: one.H }; for (let y = 125; y < 200; y++) for (let x = x0; x < x1; x++) g[y * one.W + x] = 33 + (g[y * one.W + x] - 33) * 0.5; return readAll(f, { places: { [id]: at.places[id] }, units: at.units }).out[id]; };
  eq([greyer(168, 240, 'carry'), greyer(930, 990, 'side')], [T1.carry, T1.side], 'and one with its decimals or its letter in grey is read whole');
  // the app closed, or on another page
  const q = cut(list, at.names.carry);
  eq(L.readName(q.g, q.w, q.h, q.p, list.W, list.H, q.s), null, 'on another screen they aren’t, so it knows to look again');
}
{
  const got = L.find(none.g, none.W, none.H), at = L.placesFrom(got, none.g);
  ok(!L.enough(got) && L.expecting(got), 'before the first shot, with dashes for numbers: it can see the names and waits');
  eq([Object.keys(got.at), at && Object.keys(at.places).length >= 0], [[], true], 'and makes no numbers up');
  const ls = L.find(list.g, list.W, list.H), pl = L.placesFrom(ls, list.g);
  eq(sorted(readAll(list, pl).out), sorted(LIST), 'a list with each name to the left of its number, in Toptracer’s words and arrows, reads right too');
}
// a digit or a point that isn't there to see (glare on the glass, a faint screen): what's left is never
// taken for the number
{
  // one character of a number painted out: 0 the first, -1 the point
  const chars = (f, b) => L.blobsOf(L.inkOf(f.g, f.W, f.H).ink, f.W, f.H).filter((o) => { const x = (o.x0 + o.x1) / 2, y = (o.y0 + o.y1) / 2; return x > b.x0 - 2 && x < b.x1 + 2 && y > b.y0 - 2 && y < b.y1 + 3; }).sort((m, n) => m.x0 - n.x0);
  const tall = (o, b) => o.y1 - o.y0 > 0.5 * (b.y1 - b.y0);
  const without = (f, o) => { const g = new Uint8ClampedArray(f.g), bg = f.g[(Math.floor(o.y0) - 6) * f.W + Math.floor(o.x0)]; for (let y = Math.floor(o.y0) - 2; y <= o.y1 + 2; y++) g.fill(bg, y * f.W + Math.floor(o.x0) - 2, y * f.W + Math.ceil(o.x1) + 3); return Object.assign({}, f, { g }); };
  [[one, 'tiles'], [list, 'the list']].forEach(([f, name]) => {
    const got = L.find(f.g, f.W, f.H), at = L.placesFrom(got, f.g), tried = [], read = [];
    Object.keys(at.places).forEach((id) => { const b = got.at[id].at; chars(f, b).slice(1, -1).filter((o) => tall(o, b)).forEach((o) => { tried.push(id); const v = readAll(without(f, o), { places: { [id]: at.places[id] }, units: at.units }).out[id]; if (v != null) read.push(`${id} ${v}`); }); });
    ok(tried.length >= 8 && !read.length, `${name}: with a digit gone from the middle of a number (${tried.length} tried), it leaves the number out${read.length ? ': ' + read.join(', ') : ''}`);
    const b = got.at.carry.at, c = chars(f, b), cut1 = readAll(without(f, c[0]), at).out;
    eq([cut1.carry, L.checkReading(cut1)], [f === one ? 52.3 : 41, null], `${name}: with the carry’s first digit gone it can’t tell from that alone, but the other numbers give it away`);
    const w = without(f, c.filter((o) => !tall(o, b))[0]);
    eq([readAll(w, at).out.carry, readAll(w, L.placesFrom(L.find(w.g, w.W, w.H), w.g)).out.carry], [undefined, undefined], `${name}: with its point gone, a carry isn’t read, where it was or looked for afresh`);
  });
}
// the same screens through a camera: turned, at an angle, unevenly lit, soft and grainy
function film(f, o) {
  const W = 1600, H = 900, out = new Float32Array(W * H), r = FL.rng(o.seed || 1), k = o.k || 1.16, c = Math.cos(o.turn), s = Math.sin(o.turn);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = x - W / 2 - (o.dx || 0), py = y - H / 2 - (o.dy || 0), f1 = 1 - (o.lean || 0) * px / W, u = (px * c + py * s) / k / f1 + f.W / 2 - 0.5, v = (-px * s + py * c) / k / f1 + f.H / 2 - 0.5, i = Math.floor(u), j = Math.floor(v);
    let q = 70;
    if (i >= 0 && j >= 0 && i < f.W - 1 && j < f.H - 1) { const a = u - i, b = v - j, n = j * f.W + i; q = (f.g[n] * (1 - a) + f.g[n + 1] * a) * (1 - b) + (f.g[n + f.W] * (1 - a) + f.g[n + f.W + 1] * a) * b; }
    out[y * W + x] = q * (0.78 + 0.16 * x / W - 0.1 * y / H) + 22;
  }
  const g = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const n = y * W + x, a = x ? out[n - 1] : out[n], b = x < W - 1 ? out[n + 1] : out[n], u = y ? out[n - W] : out[n], d = y < H - 1 ? out[n + W] : out[n]; g[n] = out[n] * 0.44 + (a + b + u + d) * 0.14 + (r() + r() + r() - 1.5) * 9; }
  return { g, W, H };
}
{
  const a = film(one, { turn: 0.03, lean: 0.05, seed: 3 }), got = L.find(a.g, a.W, a.H), at = L.placesFrom(got, a.g);
  const first = readAll(a, at);
  eq([sorted(first.out), first.unsure], [sorted(T1), []], 'filmed by a phone, turned and at an angle, in uneven light: all ten numbers right');
  // the phone is knocked, and the next ball comes up
  const b = film(two, { turn: 0.032, lean: 0.05, dx: 7, dy: -5, seed: 4 }), q = cut(b, at.names.carry), m = L.readName(q.g, q.w, q.h, q.p, b.W, b.H, q.s);
  ok(m && Math.abs(m.dx * b.W - 7) < 3 && Math.abs(m.dy * b.H + 5) < 3, `a knock is measured by the names: ${m && (m.dx * b.W).toFixed(1)}, ${m && (m.dy * b.H).toFixed(1)} px (it was 7 and -5)`);
  Object.keys(at.places).forEach((id) => { at.places[id] = L.shifted(at.places[id], m.dx, m.dy); });
  const next = readAll(b, at);
  eq(next.unsure.concat(Object.keys(next.out).filter((id) => next.out[id] !== T2[id])), [], 'and the next shot is read where they’ve moved to, all ten right');
}
// a list, whose numbers are right across the screen from their names
{
  const wrong = [], n = [[0.05, 0.04, 5], [0.07, -0.06, 7]].map(([turn, lean, seed]) => { const f = film(list, { turn, lean, seed, k: 1.24 }), at = L.find(f.g, f.W, f.H).at; Object.keys(at).forEach((id) => { if (Math.abs(at[id].v - Math.abs(LIST[id])) > 0.01) wrong.push(`${id} ${at[id].v}`); }); return Object.keys(at).length; });
  eq([n, wrong], [[8, 8], []], 'a list filmed with a slant: the rows say how they run, so each name keeps its own number and not the next row’s');
  // all the names but two too faint to see
  const g = new Uint8ClampedArray(list.g);
  for (let y = 215; y < 648; y++) if ((y - 62) % 74 > 4 && (y - 62) % 74 < 70) g.fill(255, y * list.W + 30, y * list.W + 400);
  const got = L.find(g, list.W, list.H);
  eq([Object.keys(got.at), Object.keys(got.labels).sort(), L.enough(got)], [[], ['carry', 'total'], false], 'and with most of the names gone, it doesn’t go by the ones that are left');
}
// boxes drawn by hand, for a screen whose names it doesn't know
{
  const box = (x, y, w, h) => ({ x: x / one.W, y: y / one.H, w: w / one.W, h: h / one.H }), rd = (f, b, id) => { const q = cut(f, b), r = L.readPlace(q.g, q.w, q.h, q.p, f.W, f.H, q.s, id); return r && r.v ? r2(L.fieldValue(id, r.v, L.unitOf(id, ''), false)) : null; };
  eq([rd(one, box(326, 534, 74, 56), 'apex'), rd(one, box(40, 128, 200, 72), 'carry'), rd(one, box(800, 128, 190, 72), 'side')], [82, 152.3, 12.6], 'two digits filling their box, a whole carry, and a side with its R');
  const b = box(40, 128, 170, 72);
  eq([rd(two, b, 'carry'), rd(one, b, 'carry')], [98.6, 152.3], 'a box drawn round a short number reads a longer one that runs past it');
  eq([L.boxFrom({ x: 300, y: 50 }, { x: 100, y: 150 }, 1000, 500), L.okBox({ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }), L.okBox({ x: 0.9, y: 0.1, w: 0.2, h: 0.1 }), L.okBox({ x: 0.1, y: 0.1, w: 0, h: 0.1 })],
    [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, true, false, false], 'a box from two corners, as fractions of the window, and only boxes inside it count');
}
// ----- a list of balls, a row each -----
// Rapsodo's app is one like that. A new ball's row can come in at either end, there can be room for two or for
// twelve, he can scroll it, and the last ball's numbers can be up on big tiles too.
{
  // rows as a look at the list gives them: a ball's carry, ball speed, launch and total, ? after one it isn't sure of
  const row = (t, k) => ({ d: 60 + 40 * k, h: 14, of: Object.fromEntries(t.split(' ').map((v, i) => [['carry', 'speed', 'launch', 'total'][i], { val: L.valueOf(v.replace('?', '')), p: /\?/.test(v) ? 0.5 : 0.99 }])) });
  const A = '146.3 111.0 19.8 152.1', B = '151.7 113.8 18.6 158.0', X = '129.4 103.1 16.4 137.5', Y = '138.2 107.3 17.9 144.9';
  // looks one after another, [its rows, what the tiles say]: the carry it reads at each, 'tiles', 'wait' or '' for
  // nothing. (Numbers it's had are never another ball: the reader sees to that.)
  const trip = (looks, base) => {
    let was = L.unseen();
    const had = [];
    return looks.map(([l, up]) => {
      const big = up ? row(up, 0).of : {};
      was.tiled = was.tiled || !!up;
      const p = L.whichBall(was, l.map(row), big, !!base), c = p.go === 'row' ? String(p.row.of.carry.val.v) : p.go;
      was = L.looked(was, p, big, p.go === 'wait');
      base = false;
      if (p.go !== 'row') return c;
      if (had.indexOf(c) >= 0) return '';
      had.push(c);
      return c;
    });
  };
  eq(trip([[[]], [[A]], [[B, A]], [[X, B]], [[B, A]], [[X, B]], [[Y, X]]]), ['', '146.3', '151.7', '129.4', '', '', '138.2'], 'the newest on top, with room for two: every ball once, and scrolling it down and back plays nothing');
  eq(trip([[[]], [[A]], [[A, B]], [[B, X]], [[A, B]], [[B, X]], [[X, Y]]]), ['', '146.3', '151.7', '129.4', '', '', '138.2'], 'the newest at the foot, the same');
  eq([trip([[[X, B, A]], [[Y, X, B, A]]], true), trip([[[]], [[X, B, A]], [[X, B, A, Y]]])], [['', '138.2'], ['', '', '138.2']], 'balls that were there when it started, or that come up all at once (an old session opened), aren’t played; the next one is');
  eq(trip([[[]], [[A]], [[B, A]], [['151.7 118.8 18.6 158.0', A]], [['151.7 113.8 13.6? 158.0', '146.8? 111.0 19.8 152.1']], [[X, B, A]]]), ['', '146.3', '151.7', '', '', '129.4'], 'a number misread at a glance doesn’t make an old row a new ball');
  // their average, with no name to say so
  const mean = (...l) => l.map((t) => t.split(' ').map(Number)).reduce((s, v) => s.map((x, i) => x + v[i])).map((x) => (x / l.length).toFixed(1)).join(' ');
  eq([trip([[[]], [[A, A]], [[mean(A, B), B, A]], [[mean(A, B, X), X, B, A]]]), trip([[[]], [[A, A]], [[A, B, mean(A, B)]], [[A, B, X, mean(A, B, X)]]])], [['', '146.3', '151.7', '129.4'], ['', '146.3', '151.7', '129.4']], 'a row that’s the average of the others, at the top or the foot, isn’t a ball');
  eq(trip([[[]], [[A, A], A], [[mean(A, B), B], B], [[mean(A, B, X), X], X], [[mean(A, B, X, Y), Y], '9.2? 107.3 1.2? 14.9?']]), ['', '146.3', '151.7', '129.4', '138.2'], 'with room for the average and one more, the tiles say which is the ball, even by one number of theirs');
  // the tiles have a ball that the list doesn't show
  eq(trip([[[]], [[A], A], [[A, B], B], [[A, B], X], [[A, B], X], [[B, X], X], [[X, Y], Y]]), ['', '146.3', '151.7', 'tiles', '', '', '138.2'].map((v, i) => (i === 5 ? '129.4' : v)), 'one that’s only up on the tiles is read off them (when its row turns up it has the same numbers, so it isn’t another)');
  eq(trip([[[]], [[A], A], [[B, A], A], [[B, A], B]]), ['', '146.3', 'wait', '151.7'], 'and when the tiles are a moment behind the list, it waits for them');
  // he can put numbers on the tiles that the list hasn't got: side carry, apex, descent. They're the new ball's once
  // they've changed as its row came in. + when they are, … when they're worth another look, - when it's read without them
  const big = (t) => Object.fromEntries((t ? t.split(' ') : []).map((v) => { const [id, n] = v.split(':'); return [id, { val: L.valueOf(n.replace('?', '')), p: /\?/.test(n) ? 0.6 : 0.97 }]; }));
  const also = (looks) => {
    let was = L.unseen();
    return looks.map(([l, up]) => {
      was.tiled = true;
      const p = L.whichBall(was, l.map(row), big(up), false), out = p.go === 'row' ? `${p.row.of.carry.val.v}${p.sure ? ' +' : p.late ? ' …' : ' -'}` : p.go;
      if (!p.late || p.go !== 'row') was = L.looked(was, p, big(up), p.go === 'wait');
      return out;
    });
  };
  const a1 = 'sidecarry:5.2R apex:62 descent:44', b1 = 'sidecarry:11.4L apex:71 descent:47', x1 = 'sidecarry:0.8R apex:48 descent:47';
  eq(also([[[], ''], [[A], a1], [[B, A], b1], [[X, B], x1]]), ['', '146.3 +', '151.7 +', '129.4 +'], 'numbers only the tiles have go with the row that came in as they changed, whether or not one of them is the same as before');
  eq(also([[[], ''], [[A], a1], [[B, A], a1], [[B, A], b1], [[X, B], b1], [[X, B], b1]]), ['', '146.3 +', '151.7 …', '151.7 +', '129.4 …', '129.4 …'], 'while they still say what they said, they’re the last ball’s: it looks again');
  eq(also([[[], ''], [[A], a1], [[B, A], 'sidecarry:6.2R? apex:62 descent:44']]), ['', '146.3 +', '151.7 …'], 'one of them misread isn’t a change');
  eq(also([[[], ''], [[A], 'carry:146.3 ' + a1], [[B, A], 'carry:146.3 ' + a1], [[B, A], 'carry:151.7 ' + b1], [[X, B], 'carry:151.7 ' + x1]]), ['', '146.3 +', '151.7 …', '151.7 +', '129.4 …'], 'a carry up there as well says whose they are, before anything else does');
  eq(also([[[], ''], [[A], 'carry:146.3 ' + a1], [['146.3 109.2 18.0 151.6', A], 'carry:146.3 ' + b1], [['146.3 113.0 21.1 150.2', '146.3 109.2 18.0 151.6'], 'carry:146.3 ' + b1]]), ['', '146.3 +', '146.3 +', '146.3 …'], 'two balls that carried the same are told apart by the rest');
  eq(also([[[], ''], [[A], a1], [[A], b1], [[B, A], b1]]), ['', '146.3 +', 'wait', '151.7 …'], 'when they change with no new row it waits for one, and they’re never put with a row they didn’t come in with');
  const y1 = 'sidecarry:4.9L apex:55 descent:45';
  eq(also([[[], ''], [[A], a1], [[B, A], b1], [[X, B], x1], [[B, A], x1], [[X, B], x1], [[Y, X], y1]]), ['', '146.3 +', '151.7 +', '129.4 +', '', '', '138.2 +'], 'a ball that’s back in sight when he’s scrolled the list isn’t taken for a new one, so what the tiles say next goes with the ball that’s hit next');
  eq(also([[[], ''], [[A], a1], [[B, A], b1], [[X, B], x1], [[B, A], x1], [[X, B], y1]]).pop(), 'wait', 'nor does it get the numbers of a ball that’s on its way');
  eq(also([[[], ''], [[A], 'carry:146.3 ' + a1], [[A], 'carry:151.7 ' + b1]]), ['', '146.3 +', 'tiles'], 'and a carry of nobody’s there is a ball the list doesn’t show');
  eq([L.turned({ up: null, empty: true }, big(a1), []), L.turned({ up: null }, big(a1), []), L.turned({ up: big(a1) }, big('sidecarry:9.9L'), []), L.turned({ up: big(a1) }, big('sidecarry:9.9L?'), []), L.turned({ up: big(a1) }, {}, [])], [true, false, true, false, false], 'on tiles that were bare any number’s new; one number alone has to be sure');
  eq(Object.keys(L.looked({ rows: [], up: big(a1) }, { rows: [], fresh: [] }, big('apex:62'))['up']).length + '/' + Object.keys(L.looked({ rows: [], up: big(a1) }, { rows: [], fresh: [] }, big('apex:71'))['up']).length, '3/1', 'one that can’t be read for a moment is what it was, unless the others have changed');
  eq(['147 146.7', '147 146.4', '146.7 146.7', '146.7 146.8'].map((t) => t.split(' ').map((v) => L.valueOf(v))).map(([a, b]) => L.near(a, b)), [true, false, true, false], 'a tile can show a number to the nearest whole one');

  // the same on pictures of one
  const f0 = png('live-balls-0.png'), f1 = png('live-balls-1.png'), f2 = png('live-balls-2.png'), look = (f) => L.find(f.g, f.W, f.H);
  const text = (r) => ['carry', 'total', 'speed', 'launch', 'start'].map((id) => { const v = r.of[id]; return v ? `${v.val.v.toFixed(v.val.dec)}${v.dir || v.val.dir}` : '-'; }).join(' ');
  const BALLS = ['138.2 144.9 107.3 17.9 1.2L', '151.7 158.0 113.8 18.6 2.1R', '129.4 137.5 103.1 16.4 0.7R', '146.3 152.1 111.0 19.8 3.4L'];
  const g0 = look(f0), g1 = look(f1), g2 = look(f2);
  ok(L.expecting(g0) && g0.list && !g0.list.rows.length, 'a list with nothing on it yet: it can see the names, and waits');
  eq([g1.list.rows.map(text), g2.list.rows.map(text)], [BALLS.slice(0, 3), BALLS], 'every number in every row, in its own column');
  // what's on the tiles, each where it is
  const tiles = (f, ids) => { const out = {}; ids.forEach((id) => { const cx = { speed: 150, carry: 450, launch: 750, total: 1050 }[id], q = cut(f, L.placeOf({ x0: cx - 85, x1: cx + 85, y0: 146, y1: 200 }, f.W, f.H)), r = L.readPlace(q.g, q.w, q.h, q.p, f.W, f.H, q.s, id); if (r && r.v) out[id] = { val: r.v, p: r.p }; }); return out; };
  const T = ['speed', 'carry', 'launch', 'total'], p1 = L.whichBall(L.unseen(), g1.list.rows, tiles(f1, T), true), p2 = L.whichBall(Object.assign(L.looked(L.unseen(), p1, tiles(f1, T)), { tiled: true }), g2.list.rows, tiles(f2, T), false);
  eq([p1.go, text(p1.row), p2.go, text(p2.row), p2.sure], ['row', BALLS[2], 'row', BALLS[3], true], 'the ball on the big tiles is the last one there; then the row that’s come in under it');
  const at = L.placesFrom(L.onRow(g2, p2.row), f2.g);
  eq([sorted(readAll(f2, at).out), at.units.start, at.units.speed], [sorted({ carry: 146.3, total: 152.1, speed: 111, launch: 19.8, start: -3.4 }), '°', 'mph'], 'and its numbers are read out of that row, in the units under their names');
  // looked at again by itself, as the page does once it knows where the list is
  const parts = L.listParts(g2), r = L.rectOf(parts.box, f2.W, f2.H), g = new Uint8ClampedArray(r.w * r.h);
  for (let y = 0; y < r.h; y++) g.set(f2.g.subarray((r.y + y) * f2.W + r.x, (r.y + y) * f2.W + r.x + r.w), y * r.w);
  const again = L.finder(g, r.w, r.h, 0.09 * f2.H);
  while (!again.step());
  const p = L.placesFrom(L.onRow(again.got, again.got.list.rows[3])).places, off = Object.keys(at.places).map((id) => { const q = L.inWhole(p[id], r, f2.W, f2.H); return Math.max(Math.abs(q.dx - at.places[id].dx) * f2.W, Math.abs(q.dy - at.places[id].dy) * f2.H); });
  ok(again.got.list.rows.map(text).join() === BALLS.join() && Math.max(...off) < 2, 'its own part of the picture alone says the same, with every number in the same place', off);
  // through a camera
  const cam = film(f2, { turn: 0.02, lean: 0.03, seed: 6, k: 1.1 }), gc = look(cam);
  eq(gc.list && gc.list.rows.map(text), BALLS, 'and filmed by a phone, a little turned, every row is right');

  // big numbers over what a camera sees: a digit can melt into a light patch behind it. The digits are put over eighty
  // other pictures, half of soft patches and half of ones as bright as the digits are, and none may be read as a number
  // it isn't
  const over = (seed, patch) => {
    const rnd = FL.rng(seed), tried = { n: 0, right: 0, wrong: [] };
    for (let k = 0; k < 40; k++) {
      const id = T[k % 4], cx = { speed: 150, carry: 450, launch: 750, total: 1050 }[id], patches = Array.from({ length: 4 }, () => patch(rnd, cx)), h = new Uint8ClampedArray(f2.g);
      for (let y = 70; y < 290; y++) for (let x = Math.max(0, cx - 290); x < Math.min(f2.W, cx + 290); x++) {
        const i = y * f2.W + x, a = f0.g[i] > 250 ? 1 : Math.max(0, (f2.g[i] - f0.g[i]) / (255 - f0.g[i]));
        let v = 62;
        patches.forEach((b) => { const d = b.sq ? Math.max(Math.abs(x - b.x) / b.rx, Math.abs(y - b.y) / b.ry) : Math.hypot((x - b.x) / b.rx, (y - b.y) / b.ry), m = d < 1 - b.soft ? 1 : d < 1 ? (1 - d) / b.soft : 0; v += (b.v - v) * m; });
        h[i] = 255 * a + v * (1 - a);
      }
      const got = tiles({ g: h, W: f2.W, H: f2.H }, [id])[id], want = { speed: 111, carry: 146.3, launch: 19.8, total: 152.1 }[id];
      tried.n++;
      if (got && got.val.v === want && got.p >= L.SURE) tried.right++; else if (got && got.val.v !== want && got.p > 0.5) tried.wrong.push(`${id} ${got.val.v} ${got.p.toFixed(2)}`);
    }
    return tried;
  };
  const soft = over(5, (rnd, cx) => ({ x: cx + (rnd() - 0.5) * 300, y: 90 + rnd() * 190, rx: 30 + rnd() * 90, ry: 30 + rnd() * 90, v: rnd() < 0.7 ? 120 + rnd() * 55 : 20 + rnd() * 40, soft: 0.25 }));
  const hard = over(4, (rnd, cx) => ({ x: cx + (rnd() - 0.5) * 300, y: 90 + rnd() * 190, rx: 8 + rnd() * 110, ry: 20 + rnd() * 110, v: rnd() < 0.75 ? 110 + rnd() * 145 : 20 + rnd() * 40, sq: rnd() < 0.4, soft: 0.04 }));
  ok(soft.right >= 34 && !soft.wrong.length, `over a picture that changes, ${soft.right} of ${soft.n} looks at a big number are sure of it, and none of a wrong one`, soft.wrong);
  ok(hard.right >= 12 && !hard.wrong.length, `with things as bright as the digits behind them, ${hard.right} of ${hard.n}, and still none of a wrong one`, hard.wrong);
}
// ----- numbers the list has no room for, up on the big tiles -----
// A list has room for six or so on an iPad held upright, and the big tiles for four more: a side carry, a height. Their
// names are close under a pale bar there, over a (painted) picture, with a thin line between two tiles.
{
  const e = png('live-more-0.png'), a = png('live-more-1.png'), b = png('live-more-2.png'), films = [{ turn: 0.02, lean: 0.03, seed: 6, k: 1.1 }, { turn: -0.035, lean: 0.06, seed: 9, k: 1.2 }];
  const text = (r) => ['total', 'carry', 'speed', 'start'].map((id) => { const v = r.of[id]; return v ? v.val.v.toFixed(v.val.dec) + (v.dir || v.val.dir) : '-'; }).join(' ');
  const rd = (f, p, id) => { const q = cut(f, p), r = L.readPlace(q.g, q.w, q.h, q.p, f.W, f.H, q.s, id); return r && r.v && r.p >= L.SURE ? r.v.v.toFixed(r.v.dec) + r.v.dir : '?'; };
  const look = (f) => { const got = L.find(f.g, f.W, f.H), at = got.list ? L.listParts(got).tiles : {}; return { got, at, says: sorted(Object.fromEntries(Object.keys(at).map((id) => [id, rd(f, at[id], id)]))), rows: got.list && got.list.rows.map(text) }; };
  const A = sorted({ descent: '46.3', sidecarry: '6.8R', carry: '128.7', apex: '74' }), B = sorted({ descent: '47.9', sidecarry: '11.4L', carry: '134.1', apex: '81' }), LA = '134.2 128.7 101.4 0.9R', LB = '139.8 134.1 104.9 2.6L';
  const la = [a].concat(films.map((o) => film(a, o))).map(look), lb = [b].concat(films.map((o) => film(b, o))).map(look), le = [e].concat(films.map((o) => film(e, o))).map(look);
  eq([la.map((q) => q.says), lb.map((q) => q.says)], [[A, A, A], [B, B, B]], 'each number on the tiles goes by its own name, with its L or R, on a shared window and through a phone: “Side carry” isn’t the carry');
  eq([la.map((q) => q.rows), lb.map((q) => q.rows)], [[[LA], [LA], [LA]], [[LB, LA], [LB, LA], [LB, LA]]], 'and the list’s are the list’s, one ball on it or two');
  // nothing hit yet: a solid dash on each tile, where its number will be, and nothing at all on the list
  eq(le.map((q) => [Object.keys(q.got.at).length, q.says.length, q.got.list && q.got.list.cols.map((c) => c.id).join(' '), q.rows, q.got.named.slice().sort().join(' ')]), le.map(() => [0, 0, 'total carry speed start', [], 'apex carry descent sidecarry']), 'before the first ball the names over the dashes are the tiles’, and the ones with nothing under them the list’s');
  // two tiles' numbers can be close together: the next one's isn't part of this one's
  const p = lb[0].at.sidecarry, near = new Uint8ClampedArray(b.g), [x0, x1, y0, y1] = [491, 632, 98, 150], to = 430;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) near[y * b.W + to + x - x0] = b.g[y * b.W + x];
  const f = { g: near, W: b.W, H: b.H }, half = (x) => Object.assign({}, p, { to: x / b.W });
  ok(p.from * b.W > 172 && p.from * b.W < 262 && p.to * b.W > 410 && p.to * b.W < 487, 'how far each tile’s number can go is from the names’ places', [p.from * b.W, p.to * b.W]);
  eq([rd(f, half(427), 'sidecarry'), rd(f, Object.assign({}, p, { to: null }), 'sidecarry'), rd(f, half(350), 'sidecarry')], ['11.4L', '?', '?'], 'with the next one’s close by, it’s left out; and one that goes right up to there could have more to it, so it isn’t believed');
}
// what's told from what in the pieces of a picture
{
  const P = (kind, t, x0, y0, x1, y1, more) => Object.assign({ kind, t, x0, y0, x1, y1, p: 1 }, more), num = (t, x0, y0, x1, y1, more) => P('num', t, x0, y0, x1, y1, Object.assign({ val: L.valueOf(t), gx0: x0, gx1: x1 }, more));
  const says = (l) => l.map((v) => v.t).join(' ');
  // a number whose point has faded is two, close together; and so are two tiles' numbers, with a name over each
  const two = [num('146', 100, 60, 190, 104), num('3', 215, 60, 245, 104)], tiles = [num('105.4', 40, 60, 190, 104), num('20.3', 224, 60, 340, 104)], heads = L.findNames([P('word', 'CARRY', 92, 20, 136, 32), P('word', 'APEX', 262, 20, 300, 32)]);
  eq([says(L.findNumbers(two, heads)), says(L.findNumbers(tiles, heads)), says(L.findNumbers(tiles))], ['', '105.4 20.3', ''], 'two numbers close together are one with something missing, unless there’s a name over each of them');
  // one ball on the list so far, with two of its names on the tiles as well
  const small = (t, x) => num(t, x - 20, 250, x + 20, 264), big = (t, x) => num(t, x - 60, 60, x + 60, 88), nm = (t, x, y) => P('word', t, x - 25, y, x + 25, y + 12);
  const one1 = [nm('CARRY', 100, 20), nm('TOTAL', 320, 20), nm('APEX', 540, 20), nm('DESCENT', 760, 20), nm('CARRY', 130, 200), nm('TOTAL', 400, 200), nm('SPEED', 670, 200)].map((q) => (q.t === 'SPEED' ? Object.assign(q, { t: 'BALLSPEED' }) : q)).concat([big('146.3', 100), big('152.1', 320), big('81.0', 540), big('44.2', 760), small('146.3', 130), small('152.1', 400), small('111.0', 670)]);
  const got = L.layOut(one1.map((q) => Object.assign({ at: q }, q)), 900, 700);
  eq([got.list.cols.map((c) => c.id).join(' '), Object.keys(got.tiles).sort().join(' ')], ['carry total speed', 'apex carry descent total'], 'with one ball on it, the list is the one with the small numbers');
  // two tiles over two, laid out alike: where the fourth one's number is when it can't be read, or when something tall in
  // the picture beside it looks like one
  const four = [nm('CARRY', 100, 20), nm('SIDE', 320, 20), nm('APEX', 100, 180), nm('DESCENT', 320, 180), big('146.3', 100), big('5.4', 320)], third = num('81.0', 40, 220, 160, 248), last4 = num('44.2', 260, 220, 380, 248);
  const below = [nm('CARRY', 130, 400), nm('TOTAL', 400, 400), Object.assign(nm('SPEED', 670, 400), { t: 'BALLSPEED' }), num('146.3', 110, 450, 150, 464), num('152.1', 380, 450, 420, 464), num('111.0', 650, 450, 690, 464)];
  const spot = (...more) => { const s = L.layOut(below.concat(four, more).map((q) => Object.assign({ at: q }, q)), 900, 700).spots; return Object.keys(s).map((id) => `${id} ${['x0', 'x1', 'y0', 'y1'].map((k) => Math.round(s[id].at[k])).join(' ')}`).join(', '); };
  eq([spot(third), spot(third, num('4', 420, 150, 446, 300)), spot(third, num('4', 395, 200, 421, 330)), spot(third, last4)], ['descent 260 380 220 249', 'descent 260 380 220 249', 'descent 260 380 220 249', ''], 'with two big numbers over two, one that can’t be read is where it is under its name in the others, and one that can is where it was found');
  eq([spot(third, last4, nm('LAUNCH', 850, 414)), spot(third, last4, nm('APEX', 535, 414)), spot(third, last4, nm('APEX', 760, 20)), spot(third, last4, nm('LAUNCH', 760, 20))], ['', '', '', 'launch 700 820 60 89'], 'a name by the list’s own, or a second one that says the same as a tile’s, hasn’t one of its own');
  // an R that looks like an M isn't metres, on a screen that's in yards
  const at = (list) => Object.fromEntries(list.map(([id, t, unit]) => [id, Object.assign(num(t, 0, 0, 9, 9), { unit })])), units = (l) => { const u = L.unitsFor(at(l), {}); return l.map(([id]) => u[id]).join(' '); };
  eq([units([['carry', '142.1', 'yds'], ['sidecarry', '16.6', 'm']]), units([['carry', '130.1', 'm'], ['sidecarry', '5.2', 'm']])], ['yds yds', 'm m'], 'nor is one number in metres when the rest are in yards');
  // only strokes: a white bar over the edge between a dark patch and a light one, and a black one
  const W = 60, H = 40, g = new Uint8ClampedArray(W * H), dark = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const on = y > 15 && y < 21 && x > 9 && x < 50, side = x < 30 ? 60 : 150; g[y * W + x] = on ? 250 : side; dark[y * W + x] = on ? 5 : side; }
  const ink = (im) => { const b = L.blobsOf(im.ink, W, H).filter((q) => q.n > 3); return b.map((q) => [q.x0, q.x1, q.y0, q.y1].join(' ')).join(' / '); };
  eq([ink(L.strokesOf(g, W, H, 11, true)), ink(L.strokesOf(dark, W, H, 11, false))], ['10 49 16 20', '10 49 16 20'], 'a stroke across the edge of a patch of light is all there is, whichever way round it stands out');
}
// ----- what its worker does, a job at a time -----
// Going over a picture takes half a second or more, so a worker does it while the page goes on drawing.
{
  const end = (m) => { const go = L.JOBS[m.job](m); for (let k = 0; k < 1e5; k++) { const out = go(); if (out) return out; } return null; };
  const whole = (job, f) => end({ job, g: f.g, w: f.W, h: f.H, heads: [], flush: true }), said = (o) => sorted(Object.fromEntries(Object.keys(o.looks).filter((id) => o.looks[id] && o.looks[id].p >= L.SURE).map((id) => [id, r2(L.fieldValue(id, o.looks[id].v, o.units[id], false))])));
  const text = (r) => ['carry', 'total', 'speed', 'launch', 'start'].map((id) => { const v = r.of[id]; return v ? `${v.val.v.toFixed(v.val.dec)}${v.dir || v.val.dir}` : '-'; }).join(' ');
  const f2 = png('live-balls-2.png'), more = png('live-more-1.png'), rows = ['138.2 144.9 107.3 17.9 1.2L', '151.7 158.0 113.8 18.6 2.1R', '129.4 137.5 103.1 16.4 0.7R', '146.3 152.1 111.0 19.8 3.4L'];
  eq([Array.from(L.sized(Uint8ClampedArray.from([10, 20, 30, 40, 50, 60, 70, 80]), 4, { x: 0, y: 0, w: 4, h: 2 }, 2, 1)), Array.from(L.sized(Uint8ClampedArray.from([30, 60, 90]), 3, { x: 0, y: 0, w: 3, h: 1 }, 2, 1)), Array.from(L.sized(Uint8ClampedArray.from([1, 2, 3, 4, 5, 6, 7, 8, 9]), 3, { x: 1, y: 1, w: 2, h: 2 }, 2, 2))],
    [[35, 55], [40, 80], [5, 6, 8, 9]], 'part of a picture, smaller: each spot is the middle of all it covers, a piece of one counting for as much as it covers');
  const at = L.placesFrom(L.find(one.g, one.W, one.H), one.g).places, rd = (q, id) => { const r = L.readPlace(q.g, q.w, q.h, q.p, one.W, one.H, q.s, id); return r && r.t; };
  eq(Object.keys(at).map((id) => rd(L.cutOf(one.g, one.W, one.H, at[id]), id)), Object.keys(at).map((id) => rd(cut(one, at[id]), id)), 'a number cut out of a picture it’s kept reads as it did when it was on the screen');
  const whole1 = whole('flash', one), whole2 = whole('flash', more), found = whole('find', f2);
  eq(said(whole1), sorted(T1), 'every number on a page that came and went, read off the one picture of it');
  eq([said(whole2), whole2.got.list.rows.length], [sorted({ apex: 74, carry: 128.7, descent: 46.3, sidecarry: 20.4 }), 1], 'on a page with a list on it, the big ones, and the list as it is');
  eq([found.got.list.rows.map(text), found.got.pieces, found.sums], [rows, null, false], 'where everything is, with every ball on its list, and none of the words nobody asks for');
  // the list's own part of it, with what the tiles say; and one whose tile has gone on to another number
  const parts = L.listParts(found.got), r = L.rectOf(parts.box, f2.W, f2.H), g = new Uint8ClampedArray(r.w * r.h), tag = (id) => L.cutOf(f2.g, f2.W, f2.H, found.tags[id]), tile = (id, nm) => ({ id, q: L.cutOf(f2.g, f2.W, f2.H, parts.tiles[id]), nm });
  for (let y = 0; y < r.h; y++) g.set(f2.g.subarray((r.y + y) * f2.W + r.x, (r.y + y) * f2.W + r.x + r.w), y * r.w);
  const job = { job: 'list', g, w: r.w, h: r.h, reach: 0.09 * f2.H, heads: [], flush: true, W: f2.W, H: f2.H }, a = end(Object.assign({ tiles: ['carry', 'total'].map((id) => tile(id, tag(id))) }, job));
  const turned = Object.assign({}, tag('total')); turned.p = Object.assign({}, turned.p, { t: found.tags.carry.t });
  const b = end(Object.assign({ tiles: [tile('carry', turned), tile('total', tag('total'))] }, job));
  eq([a.got.list.rows.map(text), Object.keys(a.up).map((id) => `${id} ${a.up[id].val.v}`), a.off, Object.keys(b.up), b.off], [rows, ['carry 146.3', 'total 152.1'], [], ['total'], ['carry']], 'a look at the list by itself; and a big number that’s somebody else’s for now, going by the name over it, isn’t taken for its own');
  eq([L.another('TOTAL', 'carry', 'CARRY'), L.another('CARPY', 'carry', 'CARRY'), L.another('CARRY', 'carry', 'CARRY'), L.another('SMASH', 'speed', 'BALL SPEED'), L.another('XKQWZ', 'carry', 'CARRY'), L.another('', 'carry', 'CARRY')], [true, false, false, true, true, false], 'another name, or not a letter of its own: a letter misread, or a name it can’t read, isn’t one');
  const names = Object.keys(L.placesFrom(L.find(one.g, one.W, one.H), one.g).names).slice(0, 4), where = L.placesFrom(L.find(one.g, one.W, one.H), one.g).names;
  const still = end({ job: 'names', list: names.map((id) => cut(two, where[id])), W: two.W, H: two.H }), left = end({ job: 'names', list: names.map((id) => cut({ g: new Uint8ClampedArray(two.g.length).fill(20), W: two.W, H: two.H }, where[id])), W: two.W, H: two.H });
  ok(still.at.length === 2 && still.at.every((m) => Math.abs(m.dx) * two.W < 1.5 && Math.abs(m.dy) * two.H < 1.5) && !left.at.length, 'the names are where they were, the first two it can read; or they’ve gone');
  eq(end({ job: 'places', list: ['carry', 'side'].map((id) => ({ id, q: cut(two, at[id]) })), W: two.W, H: two.H }).looks.map((q) => `${q.v.v}${q.v.dir}`), ['98.6', '11.7L'], 'the numbers at some places, one after another');

  // the jobs take turns: what's wanted now first, then what can wait, and what it's told to forget isn't done
  const log = [], later = [], d = L.desk(1e9, (go) => later.push(go)), then = (n) => (out, bad) => log.push(bad ? `${n} ${bad.message}` : n), run = () => { while (later.length) later.shift()(); };
  L.JOBS.nap = (m) => { let n = m.n; return () => { if (m.bad) throw new Error('broke'); return --n > 0 ? null : { n: m.n }; }; };
  d.ask({ job: 'nap', n: 2, late: true }, then('late')); d.ask({ job: 'nap', n: 3 }, then('one')); d.ask({ job: 'nap', n: 1, bad: true }, then('two')); d.ask({ job: 'nap', n: 1, late: true, keep: true }, then('kept'));
  eq(later.length, 1, 'it’s only woken once'); run();
  d.ask({ job: 'nap', n: 2 }, then('gone')); d.ask({ job: 'nap', n: 2, late: true, keep: true }, then('kept too')); d.drop(); run();
  d.ask({ job: 'nap', n: 2, keep: true }, then('gone as well')); d.drop(true); run();
  eq(log, ['one', 'two broke', 'late', 'kept', 'kept too'], 'what’s wanted now comes before what can wait; one that breaks is said to have; and what’s dropped is never done, but for what was to be kept');
  // and one that's asked for in the middle of a long one that can wait goes first
  let t = 0; const was = Date.now; Date.now = () => (t += 5);
  const order = [], slow = L.desk(12, (go) => later.push(go));
  slow.ask({ job: 'nap', n: 9, late: true }, () => order.push('slow')); later.shift()(); slow.ask({ job: 'nap', n: 1 }, () => order.push('now')); run();
  Date.now = was;
  delete L.JOBS.nap;
  eq(order, ['now', 'slow'], 'a long one is put down for it, and gone on with');

  // this same file, as a worker: it brings in the two files it needs, shuts its ways out, and answers
  const SHUT = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'Worker'], turns = [], posted = [], brought = [];
  const me = { importScripts: (...f) => { brought.push(...f); me.GolfPhoto = require('../js/photo.js'); me.GolfLiveNet = require('../js/live-net.js'); }, postMessage: (m) => posted.push(m), MessageChannel: function () { const p = this.port1 = {}; this.port2 = { postMessage: () => turns.push(() => p.onmessage({})) }; } };
  SHUT.forEach((k) => { if (k !== 'importScripts') me[k] = () => { throw new Error('out'); }; });
  new Function('self', 'module', 'document', 'importScripts', 'MessageChannel', src)(me, undefined, undefined, (...f) => me.importScripts(...f), me.MessageChannel);
  me.onmessage({ data: { photo: 'js/photo.js', net: 'js/live-net.js' } });
  me.onmessage({ data: { id: 1, job: 'flash', g: one.g, w: one.W, h: one.H, heads: [], flush: true } });
  me.onmessage({ data: { id: 2, job: 'nothing' } });
  while (turns.length) turns.shift()();
  eq([brought, SHUT.filter((k) => me[k] !== undefined), posted.map((m) => m.id), said(posted[0].out), !!posted[1].bad], [['js/photo.js', 'js/live-net.js'], [], [1, 2], sorted(T1), true], 'as a worker it reads the same, with no way left to send anything');
}
// what's watched for, and two balls between looks
{
  const sig = (f, p) => L.evened(L.sized(f.g, f.W, L.rectOf(p, f.W, f.H), 32, 12)), names = L.placesFrom(L.find(one.g, one.W, one.H), one.g).names, box = (id) => { const p = names[id]; return { x: p.dx - p.dw / 2, y: p.dy - p.dh / 2, w: p.dw, h: p.dh }; }, dim = { g: one.g.map((v) => 40 + 0.6 * v), W: one.W, H: one.H };
  ok(L.likeness(sig(one, box('carry')), sig(two, box('carry'))) > 0.95 && L.likeness(sig(one, box('carry')), sig(dim, box('carry'))) > 0.95 && L.likeness(sig(one, box('carry')), sig(one, box('speed'))) < 0.6 && L.likeness(sig(one, box('carry')), L.evened(new Uint8ClampedArray(384).fill(20))) === 0, 'a name that’s still there is told from another one and from bare ground, dimmed or not');
  const flat = (v) => new Float32Array(384).fill(v), d = L.detector({ settle: 500 }), feed = (l, t) => { d.feed(l.map(flat), t); return d.share(); };
  eq([feed([40, 40, 40, 40], 0), feed([40, 40, 40, 90], 250), feed([90, 90, 90, 90], 500)], [0, 0.25, 1], 'how much of what’s watched has changed: one number of four can be a flicker, and all of them is a ball');
  const row = (t, k) => ({ d: 60 + 40 * k, h: 14, of: Object.fromEntries(t.split(' ').map((v, i) => [['carry', 'speed', 'launch', 'total'][i], { val: L.valueOf(v), p: 0.99 }])) }), A = '146.3 111.0 19.8 152.1', B = '151.7 113.8 18.6 158.0', X = '129.4 103.1 16.4 137.5', Y = '138.2 107.3 17.9 144.9';
  const after = (end, was, now) => { const p = L.whichBall({ rows: was.map(row), end, avg: '', empty: false, up: null, tiled: false, book: was.map(row) }, now.map(row), {}, false); return [p.go, p.row && p.row.of.carry.val.v].concat(p.also.map((r) => r.of.carry.val.v)); };
  eq([after('top', [A], [X, B, A]), after('foot', [A], [A, B, X]), after('top', [B, A], [Y, X]), after('top', [A], [B, A])], [['row', 129.4, 151.7], ['row', 129.4, 151.7], ['', null], ['row', 151.7]], 'two that came in between looks are both new, oldest first, while the last one it knew is still there to count from');
}
// ----- names it can't be sure of -----
{
  const P = (kind, t, x0, y0, x1, y1, more) => Object.assign({ kind, t, x0, y0, x1, y1, p: 1 }, more), num = (t, x0, y0, x1, y1, more) => P('num', t, x0, y0, x1, y1, Object.assign({ val: L.valueOf(t), gx0: x0, gx1: x1 }, more));
  const names = [P('word', 'CARRY', 891, 139, 933, 149), P('word', 'OFFLINE', 898, 282, 952, 294), P('word', 'LAUNCH', 917, 593, 977, 604)], next = [num('66.1', 1120, 163, 1199, 197), num('75.6', 1132, 303, 1222, 338), num('71', 1162, 604, 1206, 642)];
  const under = (last) => [num('62.5', 892, 158, 989, 194), num('27.4', 902, 304, 994, 339, { dir: 'L', gx1: 1031 }), num('6.5', 921, 614, 993, 655, last)], at = (last) => { const g = L.layOut(names.concat(under(last), next), 1800, 1251).at; return Object.keys(g).sort().map((id) => id + ' ' + g[id].t); };
  // (a camera set up badly: three names out of eight, and the last is what's left of "Launch direction")
  eq([at({}), at({ dir: 'R', gx1: 1055 })], [['carry 62.5', 'launch 6.5', 'side 27.4'], []], 'when the numbers under a few names go with them no better than the ones beside them, none of them does');
  const ids = (...l) => L.findNames(l).map((n) => n.id), launch = P('word', 'LAUNCH', 100, 100, 160, 111);
  eq([ids(launch), ids(launch, P('unit', '(DEG)', 166, 100, 190, 111, { unit: '°' })), ids(launch, P('word', 'DIRECTION', 166, 100, 250, 111)), ids(launch, P('word', 'OLREGIUM', 166, 100, 250, 111)), ids(launch, P('word', 'APEX', 166, 100, 200, 111)).sort()], [['launch'], ['launch'], ['start'], [], ['apex', 'launch']], '“Launch” with a word after it that couldn’t be read isn’t the launch angle');
}
// ----- a phone that isn't quite straight in front of the screen -----
{
  // level lines seen from an angle all meet at one point a long way off, so each has its own slope. Words on some,
  // with letters of two heights, beside shapes that are nothing (what's in a picture on the screen, say)
  const W = 1600, H = 1100, slope = (y, A, C) => A + C * (y / H - 0.5);
  const shapes = (A, C, seed, lines) => {
    const rnd = FL.rng(seed), out = [], word = (x, foot, n, jog) => out.push(Array.from({ length: n }, (_, i) => { const x0 = x + i * 14, w = 8 + rnd() * 5, h = rnd() < 0.7 ? 11 : 15, y1 = foot(x0 + w / 2) + (rnd() - 0.5) * jog; return { x0, x1: x0 + w, y0: y1 - h + 1, y1 }; }));
    lines.forEach((y) => { for (let x = 700; x < 1480; x += 150 + rnd() * 60) word(x, (q) => y + (q - W / 2) * slope(y, A, C), 3 + Math.floor(rnd() * 6), 1.2); });
    for (let i = 0; i < 40; i++) { const x = 30 + rnd() * 560, y = 60 + rnd() * 980, s = (rnd() - 0.5) * 0.8; word(x, (q) => y + (q - x) * s, 2 + Math.floor(rnd() * 5), 9); }
    return out;
  };
  const off = (lines) => [[0.02, 0.03], [-0.035, 0.05], [0.045, -0.06], [0.01, 0.09], [0.06, 0.04]].map(([A, C], i) => { const t = L.tiltOf(shapes(A, C, i + 1, lines), W, H); return Math.max(...lines.flatMap((y) => [720, 1100, 1460].map((x) => Math.abs(t(x, y + (x - W / 2) * slope(y, A, C)) - slope(y, A, C))))); });
  const all = off([90, 118, 200, 280, 360, 440, 520, 600, 680, 760]), names = off([90, 118]);
  ok(Math.max(...all) < 0.002 && Math.max(...names) < 0.004, 'how far each line runs up or downhill is found to a quarter of a degree, from ten lines of a list or only its names, whatever else is in the picture', [all, names]);
  eq([L.tiltOf(shapes(0, 0, 3, [90, 118, 200, 280]), W, H)(100, 900), L.tiltOf(shapes(0.05, 0, 3, [90]).slice(0, 1), W, H)(100, 100)], [0, 0], 'level lines are level, and a word or two is too little to say');
  const f = L.finder(list.g, list.W, list.H, 0, null, true);
  while (!f.step());
  eq([f.view.tilt(100, 100), L.enough(f.got)], [0, true], 'a shared window’s are, and nothing’s worked out');
}
// ----- a list with something in the way -----
{
  const f = png('live-balls-2.png'), e = png('live-balls-0.png'), got = L.find(f.g, f.W, f.H), empty = L.find(e.g, e.W, e.H), cols = 'total launch carry speed start';
  const lay = (pieces, heads) => { const l = L.layOut(pieces, f.W, f.H, heads).list; return l && [l.cols.map((c) => c.id).join(' '), l.rows.length]; };
  eq([lay(got.pieces), lay(got.pieces.map((q) => (q.t === 'DEG' ? Object.assign({}, q, { kind: 'word', t: 'DEC' }) : q)))], [[cols, 4], [cols, 4]], 'a unit under the names that’s misread as a word doesn’t hide the balls under it');
  const line = { kind: 'num', t: '1', x0: 690, x1: 693, y0: 390, y1: 750, gx0: 690, gx1: 693, p: 1, val: L.valueOf('1') };
  eq([lay(empty.pieces), lay(empty.pieces.concat([Object.assign({ at: line }, line)]))], [[cols, 0], [cols, 0]], 'nor is a long line that reads as a 1 a number on an empty list');
  // a name can't be read at one look (the light's on it): it's where it was at the looks before
  const heads = L.headings(got, { x: 0, y: 0, w: f.W, h: f.H }, f.W, f.H), px = (dx) => heads.map((h) => Object.assign({}, h, { words: h.words.map((q) => ({ x0: q.x0 * f.W + dx, x1: q.x1 * f.W + dx, y0: q.y0 * f.H, y1: q.y1 * f.H, slope: q.slope })) }));
  const g = new Uint8ClampedArray(f.g), c = got.list.names.filter((n) => n.id === 'carry')[0];
  for (let y = Math.floor(c.y0) - 4; y < c.y1 + 5; y++) g.fill(244, y * f.W + Math.floor(c.x0) - 6, y * f.W + Math.ceil(c.x1) + 7);
  const look = (h) => { const q = L.finder(g, f.W, f.H, 0, h); while (!q.step()); const l = q.got.list; return [l.cols.length, l.rows.map((r) => (r.of.carry ? r.of.carry.val.v : '-')).join(' ')]; };
  eq([look(null), look(px(0)), look(px(5)), look(px(190))], [[4, '- - - -'], [5, '138.2 151.7 129.4 146.3'], [5, '138.2 151.7 129.4 146.3'], [4, '- - - -']], 'a name that can’t be read for a moment is taken to be where it was, as long as the others are; once he’s scrolled the list across, it isn’t');
  // only part of the picture's looked at, and it can end close beside a number
  const b = { x0: 640, x1: 711, y0: 575, y1: 597 }, r = { x: 500, y: 300, w: 216, h: 400 }, q = L.inWhole(L.placeOf({ x0: b.x0 - r.x, x1: b.x1 - r.x, y0: b.y0 - r.y, y1: b.y1 - r.y }, r.w, r.h), r, f.W, f.H), p = L.placeOf(b, f.W, f.H);
  eq(Object.keys(p).filter((k) => Math.abs(q[k] - p[k]) > 1e-9), [], 'the room round a number, to read it with, is the picture’s, and isn’t cut off where the part that was looked at ends');
}
// ----- the words on the picture, bigger on the big screen -----
{
  const tr = FL.trajectory({ carry_yds: 221.4, total_yds: 238.6, ball_speed_mph: 143.8, launch_deg: 13.4, apex_ft: 78.2, landing_deg: 38, curve_ft: 4, offline_ft: 18.9 });
  // a pretend canvas that writes down its words, each letter half as wide as it's tall
  let words = [];
  const size = () => +/(\d+)px/.exec(ctx.font)[1], ctx = new Proxy({ font: '' }, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? (t) => ({ width: t.length * size() / 2 }) : k === 'fillText' ? (t, x, y) => { const w = t.length * size() / 2; words.push({ t, px: size(), l: x - w / 2, r: x + w / 2, y: y - 1 }); } : /Gradient/.test(k) ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const at = (W, H, t, view) => { words = []; FL.drawFrame(ctx, { cam: FL.camera(0, 2, -10, 0, 1, W, H), view: view || 'game', course: FL.course(230, 0), bg: {}, cur: tr, t, shot: () => {} }); return words; };
  const plain = at(390, 844, 2);
  ok(plain.length === 1 && /^\d+ yds · \d+ ft high$/.test(plain[0].t) && plain[0].px === 15 && plain[0].l === 20 && plain[0].y === 24, 'as usual the readout is one small line in the corner', plain);
  FL.labels(28, 24, 22, false);
  const wide = at(1280, 800, 2);
  ok(wide.length === 1 && wide[0].px === 28 && wide[0].l > 24 && wide[0].l < 50 && wide[0].y - 14 > 22, 'on a computer’s big screen it’s one big line, where the hole’s card is', wide);
  eq(at(1280, 800, 99).map((w) => w.t), ['221 carry · 239 total', 'Peak 78 ft'], 'then the carry and total');
  // a phone held up: a line each, clear of the small picture of the launch monitor and the ✕ beside it
  const over = [];
  [[320, 20], [360, 22], [390, 22], [430, 22]].forEach(([W, px]) => {
    FL.labels(px, 10, 57, true);
    [2, 99].forEach((t) => { const l = at(W, 844, t); l.forEach((w, i) => { if (w.px !== px || w.l < 10 || w.r + 14 > W - 164 || w.y - px / 2 < 57 || (i && w.y - l[i - 1].y < px * 1.7)) over.push([W, w]); }); if (l.length !== (t < 50 ? 2 : 3)) over.push([W, t, l.length]); });
  });
  eq(over, [], 'on a phone held up, a line for each thing it says, below the notch and clear of what’s beside it');
  ok(at(390, 844, 2, 'tee').every((w) => w.px === 16), 'the shot replay keeps its own');
  FL.labels(0);
  eq(at(390, 844, 2), plain, 'and closed, they’re as they were');
}
// ----- what he was told -----
{
  // (its worker brings in the two files it reads with, and the names of the ways out are there to be shut: tests/site.test.js)
  const shut = src.indexOf("['fetch'"), own = src.slice(0, shut) + src.slice(src.indexOf('].forEach', shut));
  ok(shut > 0 && !/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|toDataURL|toBlob/.test(own) && (own.match(/importScripts\(/g) || []).length === 1 && /importScripts\(e\.data\.photo, e\.data\.net\)/.test(own), 'the reader has no way to send or save a picture');
  const part = app.slice(app.indexOf('// ----- Reading the launch monitor'), app.indexOf('// ----- The big screen: hands free'));
  ok(part.length > 20000 && !/fetch\(|toDataURL|toBlob|MediaRecorder/.test(part), 'nor has the page around it: what the camera sees stays on the phone');
  ok(/getUserMedia\(\{ audio: false/.test(part) && /getDisplayMedia\(\{[^)]*audio: false/.test(part), 'and it never asks for sound');
  const net = fs.readFileSync(path.join(root, 'js', 'live-net.js'), 'utf8'), W = require('../js/live-net.js');
  ok(/Made by a program; don't edit it by hand/.test(net) && W.layers.length >= 5 && W.chars[0] === ' ' && /0123456789/.test(W.chars), 'its network is a small file made by a program');
}
