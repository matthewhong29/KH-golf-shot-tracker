// Tests for the swing videos (js/swing.js): reading a video file's own notes, the strike in its sound,
// where the top and the start look to be, the moments and the tempo, two swings side by side, the
// lines, and which shot it was. The made-up video in tests/fixtures was drawn by a program.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, wait } = global.T;
const S = require('../js/swing.js');
const R = require('../js/review.js');

const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${got}, not within ${by} of ${want}`);
const r3 = (v) => Math.round(v * 1000) / 1000;

section('swing videos: what a video file says about itself');

// the moov box of a file, found the way the page finds it
function moov(b) {
  for (let at = 0; at + 8 <= b.length;) {
    const h = S.boxHead(b.subarray(at, at + 16), b.length - at);
    if (!h) return null;
    if (h.type === 'moov') return b.subarray(at + h.head, at + h.size);
    at += h.size;
  }
  return null;
}
const FILM = fs.readFileSync(path.join(__dirname, 'fixtures', 'swing.mp4'));
const film = S.readFilm(moov(FILM));
eq([film.times.length, film.w, film.h, film.silent], [270, 270, 480, false], 'the made-up video: its frames, its size, and it has sound');
eq([film.times[0], r3(film.times[1]), r3(film.times[269])], [0, 0.033, 8.967], 'each frame’s time');
near(S.fpsOf(film.times), 30, 0.01, '30 frames a second');
eq(film.filmed, { date: '2026-12-20', time: '11:57:02' }, 'the day and time on the phone that filmed it');
eq([film.sound.rate, film.sound.channels, film.sound.spots.length > 400], [3, 1, true], 'its sound: 48,000 samples a second, one channel');
ok(film.sound.spots.every((x) => x.size > 0 && x.off + x.size <= FILM.length), 'and where each piece of it is in the file');
{
  const cut = Buffer.from(FILM);
  cut.write('free', cut.lastIndexOf('trak', cut.indexOf('soun')), 'latin1');
  const m = S.readFilm(moov(cut));
  eq([m.silent, m.sound, m.times.length], [true, null, 270], 'a video with no sound says so');
}
[[Buffer.alloc(0), 'nothing'], [Buffer.from('not a film at all, whatever it says'), 'words'], [moov(FILM).subarray(0, 200), 'half of one']].forEach(([b, what]) => eq(S.readFilm(b), null, `${what} isn’t a film`));

// films written by hand here, for what phones do that the made-up one doesn't
const n32 = (...v) => Buffer.concat(v.map((x) => { const b = Buffer.alloc(4); b.writeInt32BE(x | 0); return b; }));
const n64 = (x) => { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(x)); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts.map((x) => (typeof x === 'string' ? Buffer.from(x, 'latin1') : x))); return Buffer.concat([n32(body.length + 8), Buffer.from(type, 'latin1'), body]); };
const header = (type, v, created, scale) => (v ? box(type, n32(1 << 24), n64(created), n64(created), n32(scale), n64(0)) : box(type, n32(0, created, created, scale, 0)));
const track = (kind, o, stbl) => box('trak', o.elst ? box('edts', box('elst', o.elst)) : Buffer.alloc(0),
  box('mdia', header('mdhd', o.v, 0, o.scale || 600), box('hdlr', n32(0, 0), kind, n32(0, 0, 0)), box('minf', box('stbl', ...stbl))));
const video = (o) => track('vide', o, [box('stsd', n32(0, 1), box('hvc1', Buffer.alloc(24), Buffer.from([0x04, 0x38, 0x07, 0x80]), Buffer.alloc(50))),
  box('stts', n32(0, o.runs.length, ...o.runs.flat())), o.shifts ? box('ctts', n32(o.shiftV ? 1 << 24 : 0, o.shifts.length, ...o.shifts.flat())) : Buffer.alloc(0)]);
const read = (...tracks) => S.readFilm(Buffer.concat([header('mvhd', 0, 0, 600), ...tracks]));
const at20 = (f) => f && f.times.map((t) => Math.round(t * 30)); // in 30ths of a second

eq([read(video({ runs: [[4, 20]] })).w, read(video({ runs: [[4, 20]] })).h], [1080, 1920], 'an upright phone’s 1080 × 1920');
eq(at20(read(video({ runs: [[5, 20]], shifts: [[1, 20], [1, 60], [2, 0], [1, 20]], elst: n32(0, 1, 0, 20, 1 << 16) }))), [0, 1, 2, 3, 4], 'frames stored out of order come out in the order they show');
eq(at20(read(video({ runs: [[4, 20]], shifts: [[4, -20]], shiftV: 1, elst: n32(0, 1, 0, -20, 1 << 16) }))), [0, 1, 2, 3].map((x) => x - 1).filter((x) => x >= 0), 'a shift can be backwards; nothing shows before the film starts');
eq(read(video({ runs: [[4, 20]], v: 1, elst: Buffer.concat([n32(1 << 24, 2), n64(300), n64(-1), n32(1 << 16), n64(0), n64(0), n32(1 << 16)]) })).times.map(r3), [0.5, 0.533, 0.567, 0.6], 'a track that starts half a second late');
eq(at20(read(video({ runs: [[10, 20]], elst: n32(0, 1, 80, 40, 1 << 16) }))), [0, 1, 2, 3], 'trimmed on the phone: only the part it shows');
eq(read(video({ runs: [[2, 20], [2, 5], [2, 20]] })).times.map((t) => Math.round(t * 600)), [0, 20, 40, 45, 50, 70], 'frames that aren’t evenly spaced keep their own times');
eq(S.readFilm(Buffer.concat([header('mvhd', 1, 2082844800 + 1766260800, 600), video({ runs: [[4, 20]] })])).filmed, { utc: 1766260800000 }, 'with no day of its own, the file’s');
eq(read(video({ runs: [[4, 20]] })).filmed, null, 'a phone that never set it says nothing');
{
  const esds = box('esds', n32(0), Buffer.from([3, 0x80, 0x80, 0x80, 34, 0, 1, 0, 4, 0x80, 0x80, 0x80, 20, 0x40, 0x15]), Buffer.alloc(11), Buffer.from([5, 0x80, 0x80, 0x80, 2, 0x12, 0x10]));
  const sound = (o) => track('soun', { scale: 44100, elst: o.elst }, [box('stsd', n32(0, 1), box(o.type || 'mp4a', Buffer.alloc(28), o.type ? Buffer.alloc(8) : esds)),
    box('stts', n32(0, 1, 5, 1024)), box('stsz', o.same ? n32(0, 90, 5) : n32(0, 0, 5, 10, 11, 12, 13, 14)), box('stsc', n32(0, 2, 1, 3, 1, 2, 2, 1)),
    o.big ? box('co64', n32(0, 2), n64(5e9), n64(5e9 + 1000)) : box('stco', n32(0, 2, 1000, 2000))]);
  const v = video({ runs: [[4, 20]] }), spots = (s) => s.sound.spots.map((x) => [x.off, x.size]);
  const a = read(v, sound({}));
  eq([a.sound.rate, a.sound.channels, a.sound.at], [4, 2, 0], '44,100 samples a second in stereo');
  eq(spots(a), [[1000, 10], [1010, 11], [1021, 12], [2000, 13], [2013, 14]], 'its pieces: three in the first chunk, two in the next');
  eq(spots(read(v, sound({ same: 1, big: 1 }))), [[5e9, 90], [5e9 + 90, 90], [5e9 + 180, 90], [5e9 + 1000, 90], [5e9 + 1090, 90]], 'pieces all one size, in a file past 4 GB');
  near(read(v, sound({ elst: n32(0, 1, 0, 2112, 1 << 16) })).sound.at, -2112 / 44100, 1e-9, 'sound that starts before the picture');
  const other = read(v, sound({ type: 'alac' }));
  eq([other.sound, other.silent], [null, false], 'sound of a kind this can’t cut out isn’t silence: the page opens the whole file');
  const h = S.aacHeader(a.sound, 300);
  eq([h.length, h[0], h[1] & 0xf0, h[2] >> 6, (h[2] >> 2) & 15, ((h[2] & 1) << 2) | (h[3] >> 6), ((h[3] & 3) << 11) | (h[4] << 3) | (h[5] >> 5)], [7, 0xff, 0xf0, 1, 4, 2, 307], 'a piece’s own header: AAC, its rate, its channels and its length');
}
eq(S.boxHead(Buffer.concat([n32(1), Buffer.from('mdat'), n64(6e9)]), 7e9), { type: 'mdat', size: 6e9, head: 16 }, 'a box too big for a small number');
eq(S.boxHead(Buffer.concat([n32(0), Buffer.from('mdat')]), 1234), { type: 'mdat', size: 1234, head: 8 }, 'one that runs to the end of the file');
eq([S.boxHead(Buffer.from([0, 0, 0, 4, 109, 111, 111, 118]), 99), S.boxHead(Buffer.from('abc'), 99), S.boxHead(Buffer.concat([n32(500), Buffer.from('moov')]), 99)], [null, null, null], 'and not a box at all');

section('swing videos: frames');
const T30 = S.evenFrames(2, 30);
eq([T30.length, T30[0], r3(T30[59])], [60, 0, 1.967], 'a video whose file can’t be read: 30 a second');
eq([S.evenFrames(0, 30), S.fpsOf([0]), S.fpsOf([])], [[0], 30, 30], 'a picture with no length');
near(S.fpsOf([0, 0.0042, 0.0083, 0.0125, 0.05, 0.0542]), 240, 3, 'the usual gap, whatever the odd one is');
ok(T30.every((t, i) => S.frameAt(T30, S.inFrame(T30, i, 2)) === i && S.frameAt(T30, t) === i), 'asked for a frame, a time in the middle of it');
eq([S.frameAt(T30, -1), S.frameAt(T30, 99), S.frameAt(T30, 1 / 30 - 0.001)], [0, 59, 0], 'before the first, after the last, and just before the next');
ok(S.inFrame(T30, 59, 2) < 2 && S.inFrame([0, 1, 9], 1, 9) < 1.06, 'never past the end, or deep into a long still one');

section('swing videos: the strike, by its sound');
{
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const sound = (secs, cracks, hiss, rate) => { // cracks: [when, how loud]; hiss: the noise under them
    const x = new Float32Array(secs * rate);
    for (let i = 0; i < x.length; i++) x[i] = rand() * hiss + 0.02 * Math.sin(i / rate * 2 * Math.PI * 110);
    cracks.forEach(([t, loud]) => { for (let i = Math.round(t * rate), k = 0; k < 0.03 * rate && i < x.length; i++, k++) x[i] += rand() * loud * Math.exp(-k / (0.004 * rate)); });
    return x;
  };
  const heard = (x, rate) => S.strikes(x, rate).map((h) => Math.round(h.t * 100) / 100);
  [44100, 48000, 16000].forEach((rate) => eq(heard(sound(4, [[1.2, 0.6]], 0.005, rate), rate), [1.2], `one strike, at ${rate} samples a second`));
  eq(heard(sound(9, [[1.2, 0.6], [6.4, 0.45]], 0.005, 48000), 48000), [1.2, 6.4], 'two swings');
  eq(heard(sound(5, [[1.2, 0.6], [1.28, 0.3], [1.5, 0.25]], 0.005, 48000), 48000), [1.2], 'a strike and its echo is one');
  eq(heard(sound(5, [[1.2, 0.6], [3.1, 0.1]], 0.005, 48000), 48000), [1.2], 'somebody hitting further down the range isn’t his');
  eq([heard(new Float32Array(48000), 48000), heard(sound(4, [], 0.03, 48000), 48000), heard(new Float32Array(20), 48000)], [[], [], []], 'silence, wind, and next to nothing');
  const two = S.strikes(sound(9, [[1.2, 0.3], [6.4, 0.6]], 0.005, 48000), 48000);
  ok(two.length === 2 && two[1].loud === 1 && two[0].loud < 0.8, 'how loud each was against the loudest');
}

section('swing videos: the top and the start, by looking');
// Small grey pictures of somebody swinging a club: his arms hang still, go back as the club hinges and
// his body turns, stop, and come down and through. t: real seconds from impact.
const BACK = 0.85, DOWN = 0.26;
function pose(t) { // [his arms' angle from hanging, the club's from his arms, how far he's turned]
  const u = t + DOWN + BACK, past = (v) => Math.max(0, Math.min(1, v));
  if (u <= 0) return [0, 0, 0];
  if (u <= BACK) { const k = u / BACK, s = k * k * (3 - 2 * k); return [172 * s, 88 * Math.pow(past((k - 0.18) / 0.7), 1.2), s]; }
  if (t <= 0) { const k = (u - BACK) / DOWN, s = Math.pow(k, 1.85); return [172 * (1 - s), 88 * (1 - Math.pow(past((k - 0.45) / 0.55), 1.6)), 1 - 1.35 * s]; }
  const k = past(t / 0.7), s = 1 - Math.pow(1 - k, 2.2);
  return [-168 * s, -80 * past((k - 0.2) / 0.6), -0.35 - 0.9 * s];
}
function picture(t, o) {
  const w = 72, h = 128, g = new Uint8Array(w * h), [arm, hinge, turn] = pose(t), rad = Math.PI / 180, dx = (o.shake || 0) * Math.sin(t * 5), dy = (o.shake || 0) * Math.cos(t * 4);
  const hand = [36 - Math.sin(arm * rad) * 21, 53 + Math.cos(arm * rad) * 21], tip = [hand[0] - Math.sin((arm + hinge) * rad) * 31, hand[1] + Math.cos((arm + hinge) * rad) * 31];
  const from = (x, y, a, b) => { const ux = b[0] - a[0], uy = b[1] - a[1], l = Math.max(0, Math.min(1, ((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy))); return Math.hypot(x - a[0] - l * ux, y - a[1] - l * uy); };
  const on = (v, over, d) => { const k = Math.max(0, Math.min(1, d + 0.5)); return v + (over - v) * k; }; // (soft edges, as a small picture of a big one has)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x - dx, Y = y - dy, hill = 58 + 5 * Math.sin(X / 6) + 3 * Math.sin(X / 2.7);
    let v = on(190 - Y / 5, 95, Y - hill);          // sky, and trees along the bottom of it
    v = on(v, 140 + 8 * Math.sin(Y / 9), Y - 68);   // grass
    v = on(v, 70, 6 + 2 * Math.abs(turn) - from(X, Y, [36, 56], [36, 76]));
    v = on(v, 50, 4 - Math.min(from(X, Y, [34, 78], [29, 108]), from(X, Y, [38, 78], [43, 108])));
    v = on(v, 205, 5.5 - Math.hypot(X - 36, Y - 43));
    v = on(v, 200, 2.4 - from(X, Y, [36, 53], hand));
    v = on(v, 240, 0.9 - from(X, Y, hand, tip));
    if (o.passer) v = on(v, 30, 4 - from(X, Y, [5 + 3 * Math.sin(t * 5), 55], [5 + 3 * Math.sin(t * 5), 75])); // somebody behind, at the side
    g[y * w + x] = v;
  }
  return { g, w };
}
const looks = {};
const looking = (name, slow, o, fps) => {
  const hit = Math.max(2.5, 2 * slow);
  let n = 0;
  const look = (t) => { n++; return Promise.resolve(picture((t - hit) / slow, o)); };
  return S.findTop(look, hit, fps).then((x) => (x ? S.findStart(look, x, fps).then((start) => Object.assign(x, { start })) : x)).then((x) => { looks[name] = { x, hit, slow, n }; });
};
wait.push(() => Promise.all([
  looking('filmed at 30', 1, {}, 30), looking('filmed at 60', 1, {}, 60), looking('4 times slower', 4, {}, 30), looking('8 times slower', 8, {}, 30),
  looking('held in the hand', 1, { shake: 1 }, 30), looking('people behind', 8, { passer: true }, 30),
  S.findTop(() => Promise.resolve(picture(-9, {})), 4, 30).then((x) => { looks.still = x; }), S.findTop(() => Promise.resolve(picture(-9, {})), 0.05, 30).then((x) => { looks.short = x; }),
  S.findTop(() => Promise.reject(new Error('stopped')), 4, 30).then(() => { looks.threw = false; }, () => { looks.threw = true; })
]).then(() => {
  section('swing videos: what the looks found');
  Object.keys(looks).filter((k) => looks[k] && looks[k].hit).forEach((k) => {
    const { x, hit, slow, n } = looks[k];
    if (!x) { ok(false, `${k}: it found no top`); return; }
    eq(x.slow, slow, `${k}: how slowed down it is`);
    near((x.top - hit) / slow, -DOWN, 0.05, `${k}: the top`);
    if (x.start == null) ok(false, `${k}: it found no start`); else near((x.start - hit) / slow, -DOWN - BACK, k === 'held in the hand' ? 0.45 : 0.12, `${k}: the start`); // (a hand's shake hides a slow first move)
    ok(n < 140, `${k}: with ${n} looks`);
  });
  eq([looks.still, looks.short, looks.threw], [null, null, true], 'nobody swinging, no film before impact: it can’t tell; and it stops when it’s stopped');
}));

section('swing videos: moments and tempo');
const M = { start: 1, top: 1.9, hit: 2.2 };
eq([S.nextMoment({}), S.nextMoment({ hit: 2 }), S.nextMoment({ hit: 2, top: 1 }), S.nextMoment(M)], ['hit', 'top', 'start', null], 'impact first, then back to the top and the start');
eq(['hit', 'top', 'start', 'end'].map((k) => S.guess({}, k, 1, 9)), [null, null, null, null], 'nothing to go by yet');
eq([r3(S.guess({ hit: 2 }, 'top', 1, 9)), r3(S.guess({ hit: 8 }, 'top', 8, 9)), r3(S.guess({ hit: 2, top: 1.7 }, 'start', 1, 9)), r3(S.guess({ hit: 2 }, 'end', 1, 9))], [1.74, 5.92, 0.85, 2.9], 'where the next is likely, at normal speed and slowed down');
eq([S.guess({ hit: 0.1 }, 'start', 1, 9), S.guess({ hit: 8.8 }, 'end', 1, 9), r3(S.guess({ top: 1 }, 'hit', 1, 9)), r3(S.guess({ start: 1 }, 'top', 1, 9)), r3(S.guess({ start: 1 }, 'hit', 1, 9))], [0, 9, 1.26, 1.85, 2.11], 'never off either end of the film');
eq([S.outOfOrder({ hit: 2 }, 'top', 2.5), S.outOfOrder({ top: 2 }, 'hit', 1.5), S.outOfOrder({ hit: 2 }, 'start', 2), S.outOfOrder({ hit: 2 }, 'end', 1)],
  ['The top comes before impact.', 'Impact comes after the top.', 'The start comes before impact.', 'The finish comes after impact.'], 'out of order: why not');
eq([S.outOfOrder({ hit: 2 }, 'top', 1.5), S.outOfOrder(M, 'top', 1.8), S.outOfOrder({}, 'hit', 0)], ['', '', ''], 'in order: nothing to say');
eq([S.slowOf(M, 30), S.slowOf({ start: 1, hit: 5.4 }, 30), S.slowOf({ start: 1, hit: 9.8 }, 30), S.slowOf({ top: 2, hit: 2.3 }, 30), S.slowOf({ top: 2, hit: 4.2 }, 30), S.slowOf({ hit: 2 }, 30)], [1, 4, 8, 1, 8, 1], 'how slowed down it is, from how long the swing takes');
eq([S.slowOf({ start: 1, hit: 9.8 }, 240), S.slowOf({ start: 1, hit: 2.6 }, 30), S.slowOf({ start: 1, hit: 1.9 }, 30)], [1, 1, 1], 'a file with 240 frames a second plays at real speed; a slow swing or a quick one isn’t slow motion');
// with all three, the way down says most: somebody who takes a long time going back isn't twice as slowed down
eq([S.slowOf({ start: 3.5, top: 8.8, hit: 10.13 }, 30), S.slowOf({ start: 2, top: 9.1, hit: 10.3 }, 30), S.slowOf({ start: 1, top: 2.7, hit: 3 }, 30), S.slowOf({ start: 1, top: 8.2, hit: 10.6 }, 30)], [4, 4, 1, 8], 'and a long way back doesn’t make it slower motion, when the top’s marked too');
{
  const t = S.tempo(M, 1, 30), slow = S.tempo({ start: 8, top: 15.2, hit: 17.6 }, 8, 30);
  eq([S.tempoTitle(t), S.tempoTimes(t)], ['3 to 1', '0.90 s back, 0.30 s down'], 'the tempo');
  eq([S.tempoTitle(slow), S.tempoTimes(slow)], ['3 to 1', '0.90 s back, 0.30 s down'], 'the same swing in slow motion');
  eq([S.tempo({ start: 1, hit: 2 }, 1, 30), S.tempo({ start: 1, top: 1, hit: 2 }, 1, 30), S.tempo(null, 1, 30)], [null, null, null], 'not until all three are marked');
  eq(S.tempoTrust(t), 'At 30 frames a second, a frame either way makes it anything from 2.6 to 3.5. Filmed at 60, or in slow motion, it’s much closer.', 'how far to trust it at 30 frames a second');
  eq(S.tempoTrust(S.tempo(M, 1, 60)), 'At 60 frames a second, it’s between 2.8 and 3.2.', 'at 60');
  eq(S.tempoTrust(slow), 'At 240 frames a second, it’s between 2.9 and 3.1.', 'in slow motion');
  eq(S.tempoTrust(S.tempo({ start: 1, top: 1.8, hit: 1.83 }, 1, 30)), 'At 30 frames a second, a frame either way makes it anything from 12.1 up. Filmed at 60, or in slow motion, it’s much closer.', 'a downswing of one frame says only so much');
  const list = [t, S.tempo({ start: 1, top: 1.8, hit: 2.1 }, 1, 30), null, S.tempo({ start: 1, top: 1.93, hit: 2.23 }, 1, 30)];
  eq(S.temposSay(S.tempos(list)), 'Your tempo averages 2.9 to 1 over 3 swings, from 2.7 to 3.1.', 'several swings');
  eq([S.temposSay(S.tempos([t, t])), S.tempos([t]), S.tempos([null, null])], ['Your tempo averages 3 to 1 over 2 swings, the same every time.', null, null], 'the same every time; and one says nothing about the usual');
  ok(!/\bpro(s|per)?\b|should|must/i.test(S.TOUR) && /your own/.test(S.TOUR), 'what tour players average is said as a guide, not a rule');
}

section('swing videos: two side by side');
{
  const a = S.whole(M, 1, 9), b = S.whole({ start: 4, top: 12, hit: 14, end: 22 }, 8, 60);
  eq([a.end, S.whole(M, 1, 2.5).end, b.end, S.whole({ hit: 2 }, 1, 9)], [3.1, 2.5, 22, null], 'the finish is filled in, inside the film, when he hasn’t marked it');
  ['start', 'top', 'hit', 'end'].forEach((k) => near(S.across(a, b, a[k], 'moments'), b[k], 1e-9, `moment for moment: ${k}`));
  near(S.across(a, b, (a.start + a.top) / 2, 'moments'), 8, 1e-9, 'halfway back is halfway back');
  eq([r3(S.across(a, b, 0.5, 'moments')), r3(S.across(a, b, 3.6, 'moments'))], [0, 26], 'before the start and after the finish, at its own speed');
  eq([r3(S.across(a, b, a.hit, 'real')), r3(S.across(a, b, a.hit - 0.3, 'real')), r3(S.across(a, b, a.hit + 0.5, 'real'))], [14, 11.6, 18], 'at real speed: together at impact, and 8 times as far along the slow one');
  near(S.paceAt(a, b, 1.5, 'moments'), 8 / 0.9, 1e-6, 'how fast the other has to run on the way back');
  near(S.paceAt(a, b, 1.5, 'real'), 8, 1e-6, 'and at real speed');
  // the one on the right followed all the way along never goes backwards
  let last = -Infinity, back = 0;
  for (let t = 0.6; t < 3.5; t += 0.01) { const v = S.across(a, b, t, 'moments'); if (v < last) back++; last = v; }
  eq(back, 0, 'it only ever goes forwards');
}

section('swing videos: lines, circles and angles');
{
  const line = S.drawn('line', [10, 10], [110, 10], 'fix'), circle = S.drawn('circle', [50, 50], [80, 90], 'ref'), angle = S.drawn('angle', [100, 100], [200, 100], 'issue');
  eq([line, circle, angle], [{ type: 'line', from: [10, 10], to: [110, 10], kind: 'fix' }, { type: 'circle', at: [50, 50], r: 50, kind: 'ref' }, { type: 'angle', vertex: [100, 100], a: [200, 100], b: [100, 10], kind: 'issue' }], 'drawn from one point to another');
  eq(R.degrees(angle), 90, 'an angle starts square');
  eq([S.off(line, [60, 14]), S.off(line, [120, 10]), S.off(circle, [50, 95]), S.off(angle, [150, 103]), S.off({ type: 'box' }, [0, 0])], [4, 10, 5, 3, Infinity], 'how far a finger is from each');
  const marks = [line, circle, angle];
  eq([S.grab(marks, -1, [60, 14], 12), S.grab(marks, -1, [60, 40], 12), S.grab(marks, 0, [105, 14], 12), S.grab(marks, 2, [100, 12], 12)], [{ mark: 0, handle: -1 }, null, { mark: 0, handle: 1 }, { mark: 2, handle: 2 }], 'a press takes the nearest line, or an end of the chosen one');
  eq(S.moved(angle, 5, -5), { type: 'angle', vertex: [105, 95], a: [205, 95], b: [105, 5], kind: 'issue' }, 'moved whole');
  eq([S.reshaped(line, 1, [50, 50]).to, S.reshaped(circle, 0, [50, 20]).r, S.reshaped(angle, 2, [0, 100]).b, S.reshaped(circle, 0, [50, 50]).r], [[50, 50], 30, [0, 100], 4], 'or by one of its points; a circle never shrinks away');
  eq([line.to, angle.a, circle.at], [[110, 10], [200, 100], [50, 50]], 'and the one he had isn’t changed, so undo works');
  // the degrees sit inside the angle, off its lines
  [[200, 100], [170, 40], [190, 60], [0, 100], [20, 180]].forEach((a) => {
    const m = { type: 'angle', vertex: [100, 100], a, b: [100, 0] }, p = S.inside(m, 30), way = (q) => Math.atan2(q[1] - 100, q[0] - 100), turn = (x, y) => Math.abs(((x - y) * 180 / Math.PI + 540) % 360 - 180), whole = turn(way(a), way([100, 0]));
    near(turn(way(p), way(a)), whole / 2, 0.01, `the degrees of ${Math.round(whole)}° are down its middle`);
    ok(S.off(m, p) > 20 || whole < 30, `and off its lines (${S.off(m, p).toFixed(1)})`);
  });
  const flat = S.inside({ type: 'angle', vertex: [100, 100], a: [200, 100], b: [0, 100] }, 30);
  ok(Math.abs(flat[0] - 100) < 0.01 && Math.abs(Math.abs(flat[1] - 100) - 30) < 0.01, 'a straight angle’s sit to one side');
  // what the page draws of them is js/review.js's
  const svg = R.markup({ w: 270, h: 480, u: 0.8, marks }).svg;
  eq([(svg.match(/<circle/g) || []).length, (svg.match(/<line/g) || []).length], [2, 6], 'each is drawn twice, a dark edge under its colour');
  ok(/--rv-w:1\.9/.test(svg) && /--rv-w:2\.4/.test(R.markup({ w: 360, h: 640, marks }).svg), 'as thick as it’s asked to be; a review’s frame as before');
}
S.CHECKS.forEach((c) => {
  const right = S.checkMarks(c.id, 1080, 1920, false), left = S.checkMarks(c.id, 1080, 1920, true), pts = (m) => [m.at, m.from, m.to].filter(Boolean);
  ok(right.length && right.every((m) => m.kind === 'ref' && m.check === c.id && pts(m).every((p) => p[0] > 0 && p[0] < 1080 && p[1] > 0 && p[1] < 1920)), `${c.name}: its lines are on the picture`);
  const turned = JSON.stringify(left) !== JSON.stringify(right);
  eq(turned, c.view === 'down-the-line', `${c.name}: turned round for a left-hander ${c.view === 'down-the-line' ? 'from down the line' : 'only from down the line'}`);
  ok(c.put.length + c.look.length < 175 && /\.$/.test(c.put) && /\.$/.test(c.look), `${c.name}: what it says fits over the picture`);
});
eq([S.checkMarks('nothing', 10, 10), S.check('head').name], [[], 'Head'], 'a check it doesn’t have');

section('swing videos: which shot it was');
{
  const shot = (time, id) => ({ id, time, club: '7i' }), day = [{ id: 'a', date: '2026-12-20', shots: [shot('11:55', 1), shot('11:56', 2), shot('11:57', 3), shot('11:58', 4), shot('12:01', 5), shot(null, 6), null] }, { id: 'b', date: '2026-12-19', shots: [shot('11:57', 7)] }];
  eq(S.shotsNear(day, { date: '2026-12-20', time: '11:57:04' }).map((x) => x.shot.id), [3, 2, 4, 1], 'the ones hit within two minutes, the nearest first');
  eq([S.shotsNear(day, { date: '2026-12-20', time: '' }), S.shotsNear(day, { date: '2026-12-25', time: '11:57:04' }), S.shotsNear(null, { date: '2026-12-20', time: '11:57:04' }), S.shotsNear(day, null)], [[], [], [], []], 'no time, another day, no sessions');
  eq([S.later('13:07:41', 3.2), S.later('23:59:59', 2), S.later('09:05', 61), S.later('', 5)], ['13:07:44', '00:00:01', '09:06:01', ''], 'a time some seconds on');
}
