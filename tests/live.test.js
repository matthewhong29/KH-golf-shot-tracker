// Tests for reading a launch monitor's screen (js/live.js). Loaded by tests/core.test.js, which runs them
// all: node tests/core.test.js
// The four pictures in tests/fixtures/live-*.png are made up: invented shots on screens drawn by a program,
// ten dark tiles (three shots of it: none yet, one, and the next) and a light list. No picture of a real
// app belongs in this public repo. The camera is made up here too: it films those pictures at an angle.
'use strict';
const { eq, ok, section } = global.T;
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
  eq([fv('carry', '1523', 'yds'), fv('speed', '1124', 'mph'), fv('launch', '75', '°'), fv('carry', '-152.3', 'yds'), fv('carry', '12 L', 'yds'), fv('side', '4.2', 'yds'), fv('side', '4.2', 'yds', true)],
    [null, null, null, null, null, null, 12.6], 'nothing impossible gets through: too big, a carry to one side, or a side with no L or R (unless this screen writes left as a minus)');
  // names, as different launch monitors write them
  eq(['CARRY', 'Carry Distance', 'Flat carry', 'Total', 'Ball Speed', 'BALLSPEED', 'Club Speed', 'Club Head Speed', 'Smash Factor', 'Launch Angle', 'Launch Direction', 'HLA', 'Apex', 'Height', 'Descent Angle', 'Landing', 'Offline', 'Deviation', 'Hang time', 'Spin Rate', 'Side Carry', 'Spin Axis', 'Club Path', 'Curve'].map((t) => (L.nameOf(t) || {}).id),
    ['carry', 'carry', 'carry', 'total', 'speed', 'speed', 'club', 'club', 'smash', 'launch', 'start', 'start', 'apex', 'apex', 'descent', 'descent', 'side', 'side', 'hang', 'spin', 'sidecarry', '-axis', '-path', '-curve'],
    'the names Rapsodo, Toptracer, Garmin and others print, each to its number; ones it doesn’t keep are known too, so their numbers aren’t taken for another’s');
  eq(['BA11 SPEED', 'CARPY', 'T0TAL', 'LAUNOH ANGLE', 'SESSION', 'PRACTICE', 'Home'].map((t) => (L.nameOf(t) || {}).id), ['speed', 'carry', 'total', 'launch', undefined, undefined, undefined], 'a letter or two misread in a long name is let go; other words aren’t names');
}

// ----- one shot's numbers, checked together -----
{
  const good = L.checkReading({ carry: 152.3, total: 160.1, side: 12.6, speed: 112.4, launch: 18.7, apex: 82.5, club: 84.5, smash: 1.33 });
  eq([good.carry, good.total, good.side, good.speed, good.club, good.smash, good.left], [152.3, 160.1, 12.6, 112.4, 84.5, 1.33, []], 'a reading that adds up is kept whole');
  const real = { carry: 152.3, total: 160.1, side: 12.6, speed: 112.4, launch: 18.7, apex: 82.5, descent: 44.1, hang: 6.1, club: 84.5, smash: 1.33 }, but = (o) => L.checkReading(Object.assign({}, real, o));
  eq([but({ total: 101.2 }), but({ side: 900 }), but({ speed: 12.4 }), but({ apex: 8.2 }), but({ apex: 280 }), but({ hang: 11 }), but({ descent: 4.1 }), but({ club: 45 }), but({ smash: 1.13 })].map((g) => [g.carry].concat(g.left).join(' ')),
    ['152.3 total', '152.3 side', '152.3 speed', '152.3 apex', '152.3 launch apex', '152.3 hang', '152.3 descent', '152.3 club', '152.3 smash'],
    'one that can’t go with the carry is left out and named, and the shot still plays: a total shorter than it, a side, a ball speed, a height, a time or a landing no such shot has, a smash factor that isn’t the ball’s speed over the club’s');
  eq([but({ total: 101.2 }).total, but({ speed: 12.4 }).speed, but({ speed: 12.4 }).total], [undefined, undefined, 160.1], 'and it’s the odd one that goes, not the rest');
  eq([L.checkReading({ total: 160 }), L.checkReading({ carry: 0.2 })], [null, null], 'no carry, no shot');
  // the carry's the odd one out: a digit gone from it
  eq([but({ carry: 52.3 }), but({ carry: 15.2 }), but({ carry: 12.3 }), L.checkReading({ carry: 52.3, total: 160.1 }), L.checkReading({ carry: 52.3, speed: 112.4, launch: 18.7 }), L.checkReading({ carry: 15.3, apex: 82.5, hang: 6.1 }), L.checkReading({ carry: 161, total: 16.9, speed: 31 })], [null, null, null, null, null, null, null],
    'a carry the rest say is wrong is no shot at all, rather than one he never hit: a digit gone from it, or its point');
  // every shot the family has hit, topped ones and all
  const all = [];
  ['dad', 'matthew', 'brother'].forEach((p) => JSON.parse(fs.readFileSync(path.join(root, 'data', p + '_golf_data.json'), 'utf8')).sessions.forEach((s) => s.shots.forEach((x) => { if (x.carry_yds >= 1) all.push({ carry: x.carry_yds, total: x.total_yds, side: x.offline_ft, speed: x.ball_speed_mph, launch: x.launch_deg, apex: x.apex_ft, descent: x.landing_deg, club: x.club_speed_mph, smash: x.smash_factor, hang: x.hang_time_s }); })));
  const whole = all.filter((r) => { const g = L.checkReading(r); return g && !g.left.length; }).length;
  ok(all.length > 800 && whole >= all.length * 0.995, `${whole} of the family’s ${all.length} real shots go through whole`);
  const cutOff = [], got = (r) => ['total', 'speed', 'launch', 'apex'].every((k) => r[k] != null);
  all.filter(got).forEach((r) => { const c = r.carry; if (c >= 100) cutOff.push(Object.assign({}, r, { carry: c % 100 })); if (c >= 10) cutOff.push(Object.assign({}, r, { carry: Math.floor(c / 10) })); });
  const through = cutOff.filter((r) => r.carry >= 1 && L.checkReading(r)).length;
  ok(cutOff.length > 1000 && through <= cutOff.length * 0.002, `and with the first or last digit of the carry gone, ${through} of ${cutOff.length} would play`);
  eq([L.sameReading(good, { carry: 152.8, total: 160.1, side: 12.6 }), L.sameReading(good, Object.assign({}, good, { side: -12.6 })), L.sameReading(good, null), L.sameReading(good, { carry: 152.3, total: 160.1 })], [false, false, false, true], 'a new shot when any number changed; one the first reading missed doesn’t make it new');
  eq([L.sameShot(good, { carry: 152.3, speed: 112.4, total: 163 }), L.sameShot(good, { carry: 152.3, total: 160.1, side: 12.6, speed: 99 }), L.sameShot(good, { carry: 152.3, speed: 99, total: 163 }), L.sameShot(good, { carry: 151, total: 160.1, side: 12.6 })], [true, true, false, false],
    'the launch monitor can fill its numbers in one at a time: the same carry and ball speed, or carry, total and side, is the same ball');
  // the shot it hands the game flies the way the screen says
  const sh = L.toShot({ carry: 150, total: 162, side: -15, start: 2.5, speed: 110, launch: 19, apex: 80, descent: 44 }, '7i'), tr = FL.trajectory(sh, { kind: 'iron' });
  eq([sh.club, sh.carry_yds, sh.total_yds, sh.offline_ft, sh.ball_speed_mph, sh.launch_deg, sh.apex_ft, sh.landing_deg], ['7i', 150, 162, -15, 110, 19, 80, 44], 'the shot in the data files’ keys');
  ok(Math.abs(tr.start - Math.tan(2.5 * Math.PI / 180)) < 2e-4 && Math.abs(tr.rest.x + 5) < 1e-6 && sh.curve_ft < 0, `a ball started 2.5° right that finishes 15 ft left curved ${sh.curve_ft} ft (a draw), and the flight starts and finishes there`);
  eq(sh.curve_ft, Math.round(FL.curveOf(Object.assign(L.toRecord({ carry: 150, total: 162, side: -15, start: 2.5 }, '7i', '10:42'))) * 10) / 10, 'the same curve his Stats work out from the shot as it’s kept');
  ok(Math.abs(L.toShot({ carry: 20, total: 20, side: 600, start: -30 }, '7i').curve_ft) === 150, 'one no ball could have is held in');
  eq(L.toShot({ carry: 98.6 }, '9i').offline_ft, 0, 'no side read: it plays straight');
  // as it's kept: only what the screen showed
  eq(L.toRecord({ carry: 98.6, total: 101.9, side: -35.1, start: -5.3, speed: 81, club: 70.8, smash: 1.14 }, 'PW', '10:42'),
    { time: '10:42', club: 'PW', carry_yds: 98.6, total_yds: 101.9, ball_speed_mph: 81, launch_deg: null, apex_ft: null, landing_deg: null, hang_time_s: null, curve_ft: null, offline_ft: -35.1, club_speed_mph: 70.8, smash_factor: 1.14, launch_dir_deg: -5.3 },
    'what’s saved for his sessions is only what the screen showed: the curve worked out for the game isn’t there, and what it didn’t show is null');
  eq(L.toRecord({ carry: 98.6 }, 'PW', '10:42').offline_ft, null, 'nor is a side it never saw');
  eq([L.readingText({ carry: 152.3, total: 160.12, side: 12.6, speed: 112.4 }, {}), L.readingText({ carry: 50, side: -3 }, { side: 'ft' }), L.readingText({ carry: 50, side: 0 }, {})],
    ['152.3 carry · 160.1 total · 4.2 yds right · 112.4 mph', '50 carry · 3 ft left', '50 carry · straight'], 'the reading in words, in the screen’s units');
  // two looks at each number
  const at = (v, p, dir) => ({ v: { v, dec: 1, dir: dir || '', minus: false }, p });
  eq([L.settleLooks([at(152.3, 0.8), at(152.3, 0.8)]).sure, L.settleLooks([at(152.3, 0.8), at(152.8, 0.8)]).sure, L.settleLooks([at(4.2, 0.95, 'L'), at(4.2, 0.95, 'R')]).sure, L.settleLooks([null, null]).v], [true, false, false, null],
    'two looks that agree back each other up; two that don’t, by a digit or by an L and an R, leave it unsure, and an unsure number is left out');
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
  ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|importScripts|toDataURL|toBlob/.test(src), 'the reader has no way to send or save a picture');
  const part = app.slice(app.indexOf('// ----- Reading the launch monitor'), app.indexOf('// ----- The big screen: hands free'));
  ok(part.length > 20000 && !/fetch\(|toDataURL|toBlob|MediaRecorder/.test(part), 'nor has the page around it: what the camera sees stays on the phone');
  ok(/getUserMedia\(\{ audio: false/.test(part) && /getDisplayMedia\(\{[^)]*audio: false/.test(part), 'and it never asks for sound');
  const net = fs.readFileSync(path.join(root, 'js', 'live-net.js'), 'utf8'), W = require('../js/live-net.js');
  ok(/Made by a program; don't edit it by hand/.test(net) && W.layers.length >= 5 && W.chars[0] === ' ' && /0123456789/.test(W.chars), 'its network is a small file made by a program');
}
