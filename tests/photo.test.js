// Tests for shots read from photos (js/photo.js) and for the sessions a phone saves into the data
// file (js/core.js). Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
// The two pictures in tests/fixtures are made up: invented shots on a drawing of the range's All
// shots list, seen at an angle through a reflection. No real photo belongs in this public repo.
'use strict';
const { eq, ok, section, C } = global.T;
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const P = require('../js/photo.js');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const KEYS = P.COLS.map((c) => c.key);

section('photos');

// A grey PNG's pixels, as the page gives them to the reader.
function png(file) {
  const b = fs.readFileSync(file), idat = [];
  let w = 0, h = 0;
  for (let i = 8; i < b.length;) {
    const n = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[9] !== 0) throw new Error('an 8-bit grey PNG is needed'); }
    if (type === 'IDAT') idat.push(d);
    i += 12 + n;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), g = new Uint8Array(w * h), data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0, f = raw[y * (w + 1)]; x < w; x++) {
    const a = x ? g[y * w + x - 1] : 0, u = y ? g[(y - 1) * w + x] : 0, c = x && y ? g[(y - 1) * w + x - 1] : 0, e = a + u - c;
    const pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c);
    g[y * w + x] = raw[y * (w + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f];
  }
  g.forEach((v, i) => { data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v; data[4 * i + 3] = 255; });
  return { w, h, data };
}
function readPhoto(img, page) {
  const t = P.findTable(img);
  return { rows: P.rowsToTry(t).map((k) => P.readRow(img, t, k)).filter(Boolean).map((r) => Object.assign(r, { page })) };
}
// A row as the reader gives it: shot is "12:03 SW 77 77 68 31 52 47 4 -10"; weak: { column: { p, alts } }.
function row(shot, k, weak) {
  const v = shot.split(' ');
  return { k, cut: '', cells: P.COLS.map((c, i) => Object.assign({ v: i < 2 ? v[i] : v[i] === '-' ? null : +v[i], t: v[i], p: 0.999, none: 0, alts: [] }, (weak || {})[i])) };
}
const said = (r) => r.cells.map((c) => c.v).join(' ');
const asked = (r) => r.cells.map((c, i) => (c.ok ? '' : `${KEYS[i]}:${c.why}`)).filter(Boolean);

// The whole reader on two photos, the second scrolled down a little: every number right, only the
// two put there to be asked about asked about, the three shots both show counted once, and the row
// cut off at the bottom left out.
{
  const SHOTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'range-screen.json'), 'utf8')).shots;
  const pages = [1, 2].map((n) => readPhoto(png(path.join(__dirname, 'fixtures', `range-screen-${n}.png`)), n - 1));
  eq(pages.map((p) => p.rows.map((r) => (r.cut ? 'cut ' + r.cut : 'whole')).join(' ')), ['whole '.repeat(9).trim(), 'whole '.repeat(9) + 'cut bottom'], 'two photos of the list, at an angle: nine whole rows in each, and one cut off at the bottom edge');
  const list = P.readList(pages, { '5hy': 1, '7i': 1, SW: 1 });
  const kept = list.rows.filter((r) => !P.leftOut(r));
  eq(P.toShots(kept).map((s) => KEYS.map((k) => s[k]).join(' ')).slice(0, -1), SHOTS.slice(0, -1), 'every number on every row, oldest first, with left negative and right positive');
  eq([list.repeats, list.gaps, list.mixed], [3, [], []], 'the three rows both photos show are counted once');
  const [smudged, topped] = [kept[0], kept.find((r) => r.cells[0].v === '12:02')];
  eq([kept.filter((r) => asked(r).length).length, asked(smudged), asked(topped).map((t) => t.split(':')[1])], [2, ['offline_ft:unclear'], ['odd']], 'two things to ask: the smudged number, and the topped ball whose numbers don’t usually go together');
  ok([smudged.cells[9]].concat(smudged.cells[9].alts).some((c) => c.v === -7) && said(smudged).startsWith('12:09 SW 76 77 64 36 54 47 31 '), 'the right answer is among its guesses, and the rest of that row is read');
  eq(P.readList(pages.slice().reverse(), {}).rows.length, 16, 'the photos can be picked in any order');
  eq(P.sessionNotes(list, 2), ['From 2 “All shots” photos covering 11:54 AM–12:09 PM, read by the tracker, with the 3 rows two photos share added once.',
    'Left out: 11:52 AM 5hy (cut off at the edge of the photo).', 'This screen has no hang time column, so hang time isn’t recorded.'], 'the session’s notes say where its shots came from and what was left out');
  eq([P.leftOut({ cut: 'top' }), P.leftOut({ cut: 'top', off: false }), P.leftOut({ cut: '', off: true }), P.leftOut({ cut: '' })], [true, false, true, false], 'a cut-off row stays out until he puts it back; a whole one stays in until he leaves it out');
  // the first photo taken too close: its right side, then its left, runs off the edge
  const img = png(path.join(__dirname, 'fixtures', 'range-screen-1.png'));
  const near = (x0, x1) => {
    const w = x1 - x0, o = { w, h: img.h, data: new Uint8ClampedArray(w * img.h * 4) };
    for (let y = 0; y < img.h; y++) o.data.set(img.data.subarray(4 * (y * img.w + x0), 4 * (y * img.w + x1)), 4 * y * w);
    return o;
  };
  eq([[0, 1100], [0, 1040], [150, 1280], [220, 1280]].map((x) => P.findTable(near(...x))), [{ off: 'right' }, { off: 'right' }, { off: 'left' }, { off: 'left' }], 'a photo that cuts off one side of the list says which, instead of reading the wrong columns');
  eq([P.rowsToTry({ off: 'right' }), P.rowsToTry(null), P.findTable(near(110, 1160)).lines > 5], [[], [], true], 'and one that only just fits it all in is read');
  // a list with other columns: most of its rows have several numbers it can't make out
  const odd = (n) => ({ [n]: { p: 0.4 }, [n + 2]: { p: 0.4 }, [n + 4]: { p: 0.4 } }), rows = [0, 1, 2, 3].map((k) => row(`12:0${9 - k} SW 77 77 68 31 52 47 4 -10`, k, k < 3 ? odd(3) : {}));
  eq([pages.map((p) => P.tenColumns(p.rows)), P.tenColumns(rows), P.tenColumns(rows.slice(2))], [[true, true], false, true], 'a list whose columns aren’t the ten it knows is turned down too, and one spoilt row doesn’t do it');
  const blank = { w: 640, h: 480, data: new Uint8ClampedArray(640 * 480 * 4).map((_, i) => (i % 4 === 3 ? 255 : 90 + (i * 7919 % 13))) };
  eq(P.findTable(blank), null, 'a photo with no list in it');
}

// One row: a digit the reader wasn't sure of is settled by the other five numbers when they pick
// one reading clearly, and asked about when they don't. Numbers that don't go together are asked
// about too, unless he's said they match; a number he typed is never questioned.
{
  const good = '11:56 7i 150 158 107 21 76 40 18 16';
  let r = P.settle(row(good, 0, { 2: { v: 190, t: '190', p: 0.6, alts: [{ v: 150, t: '150', p: 0.4 }] } }));
  eq([r.cells[2].v, r.cells[2].ok, r.cells[2].settled], [150, true, true], 'carry 190 or 150: with 158 total, 107 mph and 21° it was 150');
  r = P.settle(row(good, 0, { 2: { p: 0.6, alts: [{ v: 151, t: '151', p: 0.4 }] } }));
  eq([r.cells[2].ok, r.cells[2].why], [false, 'unclear'], '150 or 151 both fit the rest, so it’s asked');
  r = P.settle(row(good, 0, { 9: { p: 0.8, alts: [{ v: 36, t: '36>', p: 0.2 }] } }));
  eq(asked(r), ['offline_ft:unclear'], 'offline says nothing about the others, so an unclear one is asked');
  r = P.settle(row('11:56 7i 150 158 107 21 16 40 18 16', 0));
  ok(asked(r).length === 1 && /:odd$/.test(asked(r)[0]), 'a 16 ft apex on a 150-yard carry that lands at 40° is worth a look');
  r = P.settle(Object.assign(row('11:56 7i 150 158 107 21 16 40 18 16', 0), { sure: true }));
  eq(asked(r), [], 'not once he’s said the numbers match the photo');
  r = P.settle(row('11:56 7i 150 158 107 21 16 40 18 16', 0, { 6: { mine: true, p: 1 } }));
  ok(r.cells[6].ok, 'a number he typed isn’t questioned');
  ok(P.misfits([150, 158, 107, 21, 76, 40]).every((m) => m.z < 3) && P.misfits([150, null, 107, 21, 76, 40]) === null, 'the numbers of a normal shot go together; with one missing there’s nothing to compare');
}

// Glare. A curve or offline number with a digit hidden sits off the middle of its column, and one
// with its arrow hidden could be either way: both are asked about, not guessed.
{
  const at = (x, gap) => ({ at: { x, gap: gap || 0 } });
  const page = (odd) => [0, 1, 2, 3, 4, 5].map((k) => row(`12:0${9 - k} 7i 150 158 107 21 76 40 18 -${40 + k}`, k, { 9: Object.assign(at(5 + 0.3 * k, 8), k === 3 ? odd : {}) }));
  let L = P.centred(page({}));
  eq(L.map((r) => r.cells[9].hid || ''), ['', '', '', '', '', ''], 'numbers down a column sit in a line, even a leaning one');
  L = P.centred(page(Object.assign({ v: -4, t: '<4' }, at(5 + 0.9 - 4))));
  eq([L[3].cells[9].hid, L[3].cells[9].p < P.SURE, P.settle(L[3]).cells[9].why], ['digit', true, 'digit'], '“◀ 43” with the 3 hidden reads as 4, half a digit off to the left, so it’s asked about');
  L = P.centred(page(Object.assign({ v: -13, t: '<13' }, at(5.9, 16))));
  eq(L[3].cells[9].hid, 'digit', 'a hole in the middle of a number counts too');
  L = P.centred(page(Object.assign({ v: -4, t: '<4', mine: true, p: 1 }, at(1.9))));
  ok(!L[3].cells[9].hid && L[3].cells[9].p === 1, 'his own answer isn’t questioned');
  const T = '12:06 7i 150 158 107 21 76 40 18 -43', part = { rows: [row(T, 0, { 9: { v: -4, t: '<4', p: 0.3, hid: 'digit' } })] }, whole = { rows: [row(T, 0)] };
  eq(P.readList([part, whole], {}).rows.map((r) => [r.cells[9].v, r.cells[9].ok]), [[-43, true]], 'another photo that shows it whole settles it');
  const R = P.reader(), side = P.COLS[9];
  ok(R.words.side.some((w) => w.t === '24' && w.bare) && !R.words.side.some((w) => w.t === '0' && w.bare) && !R.can.num[R.words.time.find((w) => w.t === '1:00AM').w[4]] && side.key === 'offline_ft', 'only 0 goes without an arrow, and a number column holds no letters');
}

// Down the list: times never go up, nobody's at the range in the small hours, and clubs come in
// runs and launch the ball in their own range.
{
  const at = (t, p, alts) => row(`${t} 7i 150 158 107 21 76 40 18 16`, 0, p ? { 0: { p, alts: (alts || []).map(([v, q]) => ({ v, t: v, p: q })) } } : null);
  let L = P.settleTimes([at('12:09'), at('12:03', 0.5, [['12:08', 0.5]]), at('12:08')]);
  eq([L[1].cells[0].v, L[1].cells[0].ok], ['12:08', true], '12:03 or 12:08, between 12:09 and 12:08: it was 12:08');
  L = P.settleTimes([at('00:09', 0.6, [['12:09', 0.4]]), at('12:08')]);
  eq([L[0].cells[0].v, L[0].cells[0].ok], ['12:09', true], 'AM or PM is settled by the shots around it');
  L = P.settleTimes([at('12:01'), at('12:05'), at('12:00')]);
  eq(L.map((r) => r.cells[0].why), ['', 'order', ''], 'a clear time that goes up the list is asked about');
  eq(P.settleTimes([at('01:05')])[0].cells[0].ok, false, 'so is one in the small hours');
  const club = (v, launch, p, alts) => row(`12:00 ${v} 100 105 80 ${launch} 60 44 0 0`, 0, p ? { 1: { p, alts: alts.map(([a, q]) => ({ v: a, t: a, p: q })) } } : null);
  L = P.settleClubs([club('SW', 14, 0.55, [['5w', 0.45]])], { SW: 1, '5w': 1 });
  eq([L[0].cells[1].v, L[0].cells[1].ok], ['5w', false], '5w or Sw at a 14° launch: the 5 wood more likely, but still asked');
  L = P.settleClubs([club('5w', 15), club('SW', 14, 0.55, [['5w', 0.45]]), club('5w', 13)], { SW: 1, '5w': 1 });
  eq([L[1].cells[1].v, L[1].cells[1].ok], ['5w', true], 'and with 5 woods either side of it, settled');
}

// Joining photos of one session.
{
  const T = ['12:09 SW 76 77 64 36 54 47 31 -7', '12:07 SW 75 77 65 35 54 47 35 -20', '12:05 SW 70 72 63 37 53 48 5 -1', '12:04 SW 74 75 65 36 55 48 -2 30', '12:03 SW 77 77 68 31 52 47 4 -10', '12:02 7i 131 136 97 20 64 40 1 7'];
  const page = (a, b, weak) => ({ rows: T.slice(a, b).map((s, i) => row(s, i, weak && weak[i])) });
  const top = page(0, 4), low = page(2, 6, [{ 9: { v: 7, t: '7>', p: 0.4 } }]);
  let j = P.joinPages([low, top]);
  eq([j.rows.map(said), j.repeats, j.gaps, j.mixed], [T, 2, [], []], 'two photos that share two rows make one list, newest first, each shot once');
  eq([j.rows[2].from.length, j.rows[2].twice, low.rows[0].cells[9].v], [2, true, 7], 'the clearer reading is kept, the row knows both its photos, and the photos’ own rows are left as they were');
  j = P.joinPages([page(0, 3), page(3, 6)]);
  eq([j.rows.length, j.gaps], [6, [{ from: '12:04', to: '12:05' }]], 'photos with no row in common: the join is reported, since a shot could be missing there');
  const other = { rows: ['12:08 9i 101 104 82 30 70 46 3 9', '12:06 9i 98 101 80 31 69 47 -12 4', '12:04 9i 104 107 84 29 70 45 8 -15'].map((s, i) => row(s, i)) };
  j = P.joinPages([page(0, 5), other]);
  eq([j.mixed.map((m) => m.slice().sort()), j.rows.length], [[[0, 1]], 8], 'photos of the same minutes with different shots are likely two people’s');
  j = P.joinPages([page(0, 3), { rows: [] }]);
  eq([j.rows.length, j.gaps, j.mixed], [3, [], []], 'a photo with no list changes nothing');
  eq(P.joinPages([]), { rows: [], repeats: 0, gaps: [], mixed: [] }, 'no photos');
}

// A row cut off by the edge of the screen is spotted from its light: the list is bright, the edge dark.
{
  const cells = (dark) => P.COLS.map(() => { const px = new Float32Array(P.CW * P.CH * 3).fill(210); for (let y = 0; y < P.CH; y++) if (dark(y)) px.fill(30, y * P.CW * 3, (y + 1) * P.CW * 3); return px; });
  eq([P.cutOff(cells(() => false)), P.cutOff(cells((y) => y > 16)), P.cutOff(cells((y) => y < 10)), P.cutOff(cells((y) => y > 22))], ['', 'bottom', 'top', ''], 'a row cut through its numbers, and one whose numbers are all there');
}

// The day a photo was taken, from what the phone writes in it.
{
  const exif = (le, tags) => { // the EXIF block's directories: DateTime, then the photo's own (Exif) one
    const b = Buffer.alloc(200), u16 = (v, o) => (le ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o)), u32 = (v, o) => (le ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o));
    b.write(le ? 'II' : 'MM', 0, 'latin1'); u16(42, 2); u32(8, 4);
    const main = Object.keys(tags).filter((k) => k === '306'), sub = Object.keys(tags).filter((k) => k !== '306');
    let o = 8, text = 120;
    const entry = (tag, type, n, v) => { u16(tag, o); u16(type, o + 2); u32(n, o + 4); u32(v, o + 8); o += 12; };
    const put = (k) => { b.write(tags[k] + '\0', text, 'latin1'); entry(+k, 2, 20, text); text += 20; };
    u16(main.length + 1, o); o += 2; main.forEach(put); entry(0x8769, 4, 1, 70); o = 70;
    u16(sub.length, o); o += 2; sub.forEach(put);
    return b;
  };
  const jpeg = (t) => new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 210]), Buffer.from('Exif\0\0', 'latin1'), t, Buffer.from([0xff, 0xd9])]));
  eq(P.takenAt(jpeg(exif(false, { 306: '2026:12:08 20:15:00', 36867: '2026:12:06 12:41:07' }))), { date: '2026-12-06', time: '12:41' }, 'the time it was taken, not the time it was edited');
  eq(P.takenAt(jpeg(exif(true, { 306: '2026:12:06 12:41:07' }))), { date: '2026-12-06', time: '12:41' }, 'either byte order, and a photo with only the one date');
  eq(P.takenAt(new Uint8Array(Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\0eXIf', 'latin1'), exif(false, { 36867: '2026:11:29 09:05:00' })]))), { date: '2026-11-29', time: '09:05' }, 'a PNG’s');
  eq([P.takenAt(jpeg(exif(true, { 36867: '0000:00:00 00:00:00' }))), P.takenAt(new Uint8Array(40)), P.takenAt(new Uint8Array(0)), P.takenAt(jpeg(exif(true, { 36867: '2026:12:06 12:41:07' })).slice(0, 90))], [null, null, null, null], 'an empty date, no EXIF, an empty file, one cut short');
}

// Sessions a phone saves into the data file.
section('sessions saved from a phone');
{
  const s = (t, club, carry, more) => Object.assign({ time: t, club, carry_yds: carry, total_yds: carry + 6, ball_speed_mph: 90, launch_deg: 20, apex_ft: 60, landing_deg: 40, hang_time_s: null, curve_ft: 5, offline_ft: -9 }, more);
  eq([C.clockTime('13:05'), C.clockTime('00:30'), C.clockTime('12:00'), C.clockTime('9:07'), C.clockTime(null)], ['1:05 PM', '12:30 AM', '12:00 PM', '9:07 AM', ''], 'times as people say them');
  const a = s('12:01', '7i', 130);
  eq([C.sameRow(a, s('12:01', '7i', 130)), C.sameRow(a, s('12:01', '7i', 130, { offline_ft: 9 })), C.sameRow(a, s('12:01', '7i', 130, { offline_ft: 9, curve_ft: 0 })), C.sameRow(a, s('12:02', '7i', 130)), C.sameRow(a, s('12:01', '6i', 130)), C.sameRow(a, s('12:01', '6i', 131))],
    [true, true, false, false, true, false], 'one shot read twice: the same minute with one number (or only the club) put right since; two numbers off is another shot');
  eq([C.sameRow({ club: '9i', carry_yds: 120 }, { club: '9i', carry_yds: 120 }), C.sameRow({ club: '9i', carry_yds: 120 }, { club: '9i', carry_yds: 121 })], [true, false], 'with no time to go by, everything has to match');
  const twice = [a, s('12:01', '7i', 130)];
  eq([C.newRows([a], twice).length, C.newRows(twice, twice).length, C.newRows([], twice).length], [1, 0, 2], 'two identical shots in one minute are two shots');
  // the bay's screen, and the same shots in its phone app, which has no times and rounds heights and sides to a yard
  const bay = [s('12:01', '7i', 130, { offline_ft: 8, curve_ft: 13 }), s('12:02', '7i', 131, { offline_ft: -20 })], app = bay.map((x) => Object.assign({}, x, { time: null, apex_ft: 3 * Math.round(x.apex_ft / 3), offline_ft: 3 * Math.round(x.offline_ft / 3), curve_ft: 3 * Math.round(x.curve_ft / 3) })), off = Object.assign({}, app[0], { offline_ft: 12 });
  eq([C.newRows(bay, app).length, C.newRows(bay, app, true).length, C.newRows(app, bay, true).length, C.newRows(bay, app.concat(off), true)], [2, 0, 0, [off]], 'a list with no times, its numbers rounded another way, is the same shots when they’re looked over, whichever was here first; one that’s farther off than rounding isn’t');
  eq([C.newRows([bay[0]], [Object.assign({}, app[0], { club: '8i' })], true).length, C.newRows([{ club: '7i', carry_yds: 130, total_yds: 140, ball_speed_mph: 99 }], [{ club: '7i', carry_yds: 130.4, total_yds: 140, ball_speed_mph: 99 }], true).length, C.newRows([bay[0]], [Object.assign({}, bay[0], { time: '12:05' })], true).length], [0, 1, 1], 'with its club put right since, it’s still that shot; with three numbers there’s no telling, and two times are two shots');
  eq(C.inTimeOrder([s('12:05', 'SW', 1), { carry_yds: 2 }, s('11:59', 'SW', 3), s('12:05', 'SW', 4)]).map((x) => x.carry_yds), [3, 1, 2, 4], 'time order, ones in the same minute as they were, one with no time after the shot before it');
  eq([C.fileTrouble({ date: '2026-12-06', shots: [a] }), /no date/.test(C.fileTrouble({ shots: [a] })), /club/.test(C.fileTrouble({ date: '2026-12-06', shots: [s('12:00', 'Stick', 9)] })), C.fileTrouble({ date: '2026-12-06', shots: [s('12:00', '60°', 9)] })],
    ['', true, true, ''], 'a session the data file’s check would turn down isn’t sent');

  const file = { player: { name: 'Gus' }, clubs: { '7i': '7 iron' }, sessions: [
    { id: '2026-11-01-toptracer', date: '2026-11-01', shots: [Object.assign({ id: '2026-11-01-toptracer-001' }, s('10:00', '7i', 128)), Object.assign({ id: '2026-11-01-toptracer-002' }, s('10:05', '7i', 131))] },
    { id: '2026-12-01-toptracer', date: '2026-12-01', shots: [Object.assign({ id: '2026-12-01-toptracer-001' }, s('10:00', '7i', 125))] }] };
  const before = JSON.stringify(file);
  const mine = { id: '2026-11-15-toptracer', date: '2026-11-15', shots: [Object.assign({ id: '2026-11-15-toptracer-001' }, s('10:30', 'SW', 70)), Object.assign({ id: '2026-11-15-toptracer-002' }, s('10:20', 'SW', 72))] };
  const one = C.putSessions(file, [{ id: mine.id, session: mine }]);
  eq([one.sessions.map((x) => x.id.slice(0, 10)), one.sessions[1].shots.map((x) => x.time), one.clubs.SW, JSON.stringify(file) === before], [['2026-11-01', '2026-11-15', '2026-12-01'], ['10:20', '10:30'], C.clubName('SW'), true],
    'a new session goes in by its date, its shots in time order, a new club joins the list, and the file read isn’t changed');
  eq([C.putSessions(one, [{ id: mine.id, session: mine }]), C.putSessions(file, []), C.putSessions(one, [{ id: mine.id, edit: { added: mine.shots } }])], [null, null, null], 'saved already, by this phone or another: nothing to write');
  const more = C.putSessions(file, [{ id: '2026-11-01-toptracer', edit: { added: [Object.assign({ id: '2026-11-01-toptracer-002' }, s('10:02', '7i', 119)), s('10:05', '7i', 131)], gone: ['2026-11-01-toptracer-001'], notes: ['Good tempo'] } }]);
  eq([more.sessions[0].shots.map((x) => `${x.id.slice(-3)} ${x.time}`), more.sessions[0].coaching_notes, more.sessions[1] === file.sessions[1]], [['003 10:02', '002 10:05'], ['Good tempo'], true],
    'shots added to a session in the file: a clashing id gets a new one, one it has isn’t added twice, a deleted one goes, the note stays, and other sessions are left alone');
  const both = C.putSessions(C.putSessions(file, [{ id: mine.id, session: mine }]), [{ id: mine.id, session: Object.assign({}, mine, { shots: mine.shots.concat([Object.assign({ id: '2026-11-15-toptracer-003' }, s('10:40', '7i', 133))]) }) }]);
  eq([both.sessions[1].shots.length, new Set(both.sessions.flatMap((x) => x.shots.map((y) => y.id))).size], [3, 6], 'two phones add the same day: the second adds only what the first didn’t');
  const days = [mine, { id: 'x', date: '2026-11-20', shots: Array.from({ length: 6 }, (_, i) => s(`10:0${i}`, '7i', 120 + i)) }];
  eq([C.twinSessions(days, days[1].shots.map((x) => Object.assign({}, x, { time: '15:00' }))).map((t) => [t.s.id, t.same]), C.twinSessions(days, mine.shots)], [[['x', 6]], []], 'the same photos added under another day are noticed; a couple of like shots aren’t');
}

// The page: the photo stays on the phone, and what it saves takes turns with goals and rounds.
section('photos on the page');
{
  const part = app.slice(app.indexOf('// ----- Shots from photos'), app.indexOf('// ----- Data & backup (inside Sessions)'));
  ok(part.length > 5000 && !/fetch\(|XMLHttpRequest|sendBeacon/.test(part), 'reading photos sends nothing anywhere');
  ok(/<input type="file" id="picFile" accept="image\/\*" multiple hidden>/.test(html), 'photos are picked with the phone’s own picker, several at once');
  ok(/function picPick\(date, only\) \{\s*part\('photo'\)/.test(app) && /const get = async \(name\) => \{\s*try \{ await part\(name\); \} catch \(e\) \{[\s\S]{0,200}none: true/.test(part) && /await get\('photo'\)/.test(part), 'the reader starts to come as he goes to pick his photos, they wait for it, and he’s told if it doesn’t');
  const fn = (name) => (app.match(new RegExp(`async function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n {2}\\}`)) || [''])[0], sync = fn('syncSessions'), save = fn('saveFile');
  ok(/if \(!canSave\(\) \|\| upBusy\) return;/.test(sync) && /await saveFile\(info, \(obj\) => putIn\(obj, w, false\)\)/.test(sync) && /C\.putSessions\(/.test((app.match(/function putIn\([\s\S]*?\n {2}\}/) || [''])[0]) && /attempt < 3/.test(save) && /await fileGet\(p\)/.test(save) && /409/.test(save), 'a session goes up on its own turn, from the file’s latest copy, and tries again when another phone got in first');
  ok(/if \(!box\.puts\.length && !box\.dels\.length\) \{ if \(mine\) syncSessions\(false\); return; \}/.test(app) && /if \(upBusy && pendingGoals\(\)\)/.test(app), 'rounds hand on to sessions, and the goals card only says it’s saving when goals are');
}
