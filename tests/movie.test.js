// Tests for the videos the page makes of a swing (js/movie.js): the MP4 it writes, read back the way a player reads one
// (js/swing.js reads its times, and a small reader here its boxes); which way it asks the browser to make one, and what it
// does when that goes wrong, with a pretend encoder; the film with his lines in it, once at real speed and then slowly;
// and a swing's own numbers put on its video's time (GolfTrack.later, GolfShaft.later).
// scripts/track-check.js and scripts/swing-check.js make real ones, in a browser.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const { eq, ok, section, wait } = global.T;
const M = require('../js/movie.js');
const S = require('../js/swing.js');
const K = require('../js/track.js');
const H = require('../js/shaft.js');
const G = require('./golfer.js');

const r3 = (v) => Math.round(v * 1000) / 1000;
const whole = (parts) => Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
// The boxes in a stretch of a file: [{ type, at (where what's in it starts), end }].
const boxes = (b, at, end) => { const out = []; while (at + 8 <= end) { const n = b.readUInt32BE(at); out.push({ type: b.toString('latin1', at + 4, at + 8), at: at + 8, end: at + n }); if (n < 8) break; at += n; } return out; };
const find = (b, path) => path.split('/').reduce((k, type) => k && boxes(b, k.at, k.end).find((x) => x.type === type) || null, { at: 0, end: b.length });
const STBL = 'moov/trak/mdia/minf/stbl/';
// A table of a file's, as rows of n numbers.
const table = (b, name, n, from = 4) => { const k = find(b, STBL + name); if (!k) return null; return Array.from({ length: b.readUInt32BE(k.at + from) }, (_, i) => Array.from({ length: n }, (_, j) => b.readUInt32BE(k.at + from + 4 + (i * n + j) * 4))); };
// Every picture's bytes, found the way a player finds them: which piece it's in, where that starts, and the sizes before it.
function pictures(b) {
  const size = table(b, 'stsz', 1, 8).map((x) => x[0]), spot = table(b, 'stco', 1).map((x) => x[0]), per = table(b, 'stsc', 3), out = [];
  spot.forEach((at, i) => { const n = per.filter((p) => p[0] <= i + 1).pop()[1]; for (let k = 0; k < n; k++) { const j = out.length; out.push(b.subarray(at, at + size[j])); at += size[j]; } });
  return out;
}
const film = (b) => { const k = find(b, 'moov'); return S.readFilm(b.subarray(k.at, k.end)); };
// n made-up pictures at these times (seconds): each one's bytes say which it is.
const chunks = (times, key = (i) => i % 10 === 0) => times.map((t, i) => ({ t: Math.round(t * 1e6), key: key(i), data: Uint8Array.from({ length: 5 + (i * 7) % 11 }, () => i) }));
const COLOR = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, DESC = [1, 100, 0, 31, 255, 225];

section('a swing as a video: the file');
{
  const times = Array.from({ length: 150 }, (_, i) => i / 60), l = chunks(times), made = Date.UTC(2026, 11, 31, 20, 15, 30), b = whole(M.mp4({ w: 324, h: 576, codec: 'avc1.64001f', desc: DESC, color: COLOR, chunks: l, last: 1 / 60, made }));
  eq([boxes(b, 0, b.length).map((x) => x.type), boxes(b, 0, b.length).pop().end], [['ftyp', 'moov', 'mdat'], b.length], 'what’s in it comes before the pictures, so it plays before it’s all come, and it all adds up');
  const f = film(b);
  eq([f.times.length, f.w, f.h, f.silent, new Date(f.filmed.utc).toISOString()], [150, 324, 576, true, '2026-12-31T20:15:30.000Z'], 'read back: its pictures, its size, no sound, and when it was filmed');
  ok(f.times.every((t, i) => Math.abs(t - times[i]) < 1e-5), 'each shows when it was taken');
  const got = pictures(b);
  ok(got.length === 150 && got.every((p, i) => p.length === l[i].data.length && p.every((v) => v === i)), 'and each is where the file says it is');
  eq(table(b, 'stss', 1).map((x) => x[0]), l.map((x, i) => (x.key ? i + 1 : 0)).filter(Boolean), 'which ones are whole pictures, so it can start from any of them');
  eq([table(b, 'stts', 2), find(b, STBL + 'ctts'), find(b, 'moov/trak/edts')], [[[150, 1500]], null, null], 'evenly apart: said once');
  const sd = find(b, STBL + 'stsd'), look = b.subarray(sd.at + 8, sd.end), cfg = look.indexOf('avcC'), col = look.indexOf('nclx');
  eq([look.toString('latin1', 4, 8), Array.from(look.subarray(cfg + 4, cfg + 4 + DESC.length)), Array.from(look.subarray(col + 4, col + 11))], ['avc1', DESC, [0, 1, 0, 1, 0, 1, 0]], 'it’s H.264, with what a player needs to know and its colours');
  eq(find(whole(M.mp4({ w: 324, h: 576, codec: 'avc1.64001f', desc: DESC, chunks: chunks(times, () => true), last: 1 / 60 })), STBL + 'stss'), null, 'all of them whole ones: there’s no need to say so');

  // a phone's camera doesn't keep time, and one can go missing
  const odd = [0, 0.017, 0.031, 0.083, 0.1, 0.116, 0.134, 0.15], e = film(whole(M.mp4({ w: 324, h: 576, codec: 'avc1.64001f', desc: DESC, chunks: chunks(odd), last: 0.02 })));
  ok(e.times.length === 8 && e.times.every((t, i) => Math.abs(t - odd[i]) < 1e-5), 'pictures that aren’t evenly apart keep their own times');
  const late = film(whole(M.mp4({ w: 324, h: 576, codec: 'avc1.64001f', desc: DESC, chunks: chunks(odd.map((t) => t + 7.5)), last: 0.02 })));
  ok(late.times.every((t, i) => Math.abs(t - odd[i]) < 1e-5), 'from whenever the first was');

  // an encoder that makes some from the ones after them hands them over in another order
  const order = [0, 3, 1, 2, 6, 4, 5, 7], mixed = whole(M.mp4({ w: 720, h: 1280, codec: 'avc1.64001f', desc: DESC, chunks: order.map((i) => ({ t: Math.round(i * 1e6 / 30), key: i === 0, data: Uint8Array.from([i, i]) })), last: 1 / 30 }));
  const read = table(mixed, 'stts', 2).flatMap(([n, d]) => Array(n).fill(d)).reduce((a, d) => a.concat(a[a.length - 1] + d), [0]).slice(0, 8), wait2 = table(mixed, 'ctts', 2).flatMap(([n, d]) => Array(n).fill(d));
  ok(wait2.every((d) => d >= 0) && read.every((t, i) => !i || t > read[i - 1]), 'pictures that come out in another order than they show: read one after another, none late', [read, wait2]);
  eq(read.map((t, i) => Math.round((t + wait2[i] - Math.min(...read.map((x, j) => x + wait2[j]))) / 3000)), order, 'each shows in its own place');
  ok(film(mixed).times.every((t, i) => Math.abs(t - i / 30) < 1e-5) && pictures(mixed).map((p) => p[0]).join() === order.join(), 'and it starts at nothing');

  // the other way of making one
  const v = whole(M.mp4({ w: 720, h: 1280, codec: 'vp09.00.31.08', desc: null, chunks: chunks(times), last: 1 / 60 })), vs = find(v, STBL + 'stsd'), vl = v.subarray(vs.at + 8, vs.end), at = vl.indexOf('vpcC');
  eq([vl.toString('latin1', 4, 8), Array.from(vl.subarray(at + 8, at + 11)), film(v).times.length, vl.indexOf('nclx')], ['vp09', [0, 31, 0x82], 150, -1], 'VP9, with its level; and with no colours told, none are said');
  // a long one goes in a second at a time
  const ten = whole(M.mp4({ w: 324, h: 576, codec: 'avc1.64001f', desc: DESC, chunks: chunks(Array.from({ length: 451 }, (_, i) => i / 30)), last: 1 / 30 }));
  ok(table(ten, 'stco', 1).length === 16 && pictures(ten).length === 451 && pictures(ten).every((p, i) => p[0] === (i & 255)), 'fifteen seconds of it, in sixteen pieces');
  eq(Math.round(ten.readUInt32BE(find(ten, 'moov/mvhd').at + 16) / 900) / 100, 15.03, 'and it says how long it is');
}

section('a swing as a video: what the browser’s asked for');
{
  const first = (w, h, fps) => M.ways({ w, h, fps, bits: 5e6 }).map((x) => x.codec);
  eq(first(324, 576, 60), ['avc1.64001f', 'avc1.4d001f', 'avc1.42e01f', 'vp09.00.30.08'], 'one of the tracker’s: H.264 three ways, best first, then VP9');
  eq([first(720, 1280, 30)[0], first(1080, 1920, 30)[0], first(1080, 1920, 60)[0], first(2160, 3840, 60)[0]], ['avc1.64001f', 'avc1.640028', 'avc1.64002a', 'avc1.640033'], 'and as good a player as the size and the pace need');
  eq([first(720, 1280, 30)[3], first(1080, 1920, 30)[3]], ['vp09.00.31.08', 'vp09.00.40.08'], 'the same for VP9');
  eq(M.ways({ w: 720, h: 1280, fps: 30, bits: 5068800.4 })[0], { codec: 'avc1.64001f', width: 720, height: 1280, bitrate: 5068800, framerate: 30, avc: { format: 'avc' } }, 'all that it’s told');
  eq([M.size(1080, 1920, 720, 1080), M.size(2160, 3840, 720, 1080), M.size(324, 576, 720, 1080), M.size(270, 480, 720, 1080), M.size(1920, 1080, 720, 1080), M.size(405, 720, 720, 1080)].map((z) => z.w + 'x' + z.h), ['1080x1920', '1080x1920', '720x1280', '720x1280', '1920x1080', '720x1280'], 'a film’s size: as it was filmed up to 1080 across, and never under 720, so the lines are sharp');
  ok([[333, 577], [641, 359], [1079, 1917]].every(([w, h]) => { const z = M.size(w, h, 720, 1080); return z.w % 2 === 0 && z.h % 2 === 0; }), 'both sides even, which an encoder needs');
}

section('a swing as a video: with the lines in it');
{
  const sw = { start: 1.1, top: 2, hit: 2.3, end: 2.9 }, times = Array.from({ length: 204 }, (_, i) => i / 60), reel = K.reel(sw), p = M.plan(sw, reel, times, 1), n = (f) => p.filter(f).length / M.FPS;
  const real = p.filter((q) => q.real), slow = p.filter((q) => !q.real);
  ok(real[0].t > 0.45 && real[0].t < 0.55 && p.indexOf(slow[0]) === real.length, 'at real speed first, from a moment before he starts');
  ok(real.every((q, i) => !i || q.t >= real[i - 1].t) && Math.abs(real[45].t - real[15].t - 1) < 0.02, 'a second of it to a second of his swing');
  ok(real.slice(-15).every((q) => q.t === real[real.length - 1].t) && Math.abs(real[real.length - 1].t - 3.15) < 0.02, 'to just after he’s done, and a rest');
  ok(slow.every((q, i) => !i || q.t >= slow[i - 1].t) && slow[0].t <= sw.start && Math.abs(slow[slow.length - 1].t - reel.at(reel.len)) < 0.02, 'then slowly, all the way through', [slow[0].t, slow[slow.length - 1].t]);
  const about = (t) => n((q) => !q.real && Math.abs(q.t - t) < 0.02);
  ok(about(sw.top) > 0.4 && about(sw.hit) > 0.4 && about(1.5) < 0.3, 'stopping at the top and at impact', [about(sw.top), about(sw.hit), about(1.5)]);
  ok(n((q) => q.done) >= 1.6 && p[p.length - 1].done && !p.some((q, i) => i && !q.done && p[i - 1].done), 'and at the end, where his tempo goes up');
  ok(p.length / M.FPS > 9 && p.length / M.FPS < 16, `${(p.length / M.FPS).toFixed(1)} seconds of it`);
  ok(p.every((q) => q.t === times[q.i]), 'each picture’s the one it says');
  // one that was filmed in slow motion: the first time through is at the speed he really swung it
  const s4 = { start: 4.4, top: 8, hit: 9.2, end: 11.6 }, t4 = Array.from({ length: 400 }, (_, i) => i / 30), p4 = M.plan(s4, K.reel(s4), t4, 4), r4 = p4.filter((q) => q.real);
  ok(Math.abs(r4[45].t - r4[15].t - 4) < 0.05 && Math.abs(r4.length / M.FPS - (0.6 + 1.8 + 0.25 + 0.5)) < 0.1, 'slowed down 4 times: four seconds of it to a second');
  // cut close
  const tight = M.plan({ start: 0.1, top: 0.9, hit: 1.2, end: 1.6 }, K.reel({ start: 0.1, top: 0.9, hit: 1.2, end: 1.6 }), Array.from({ length: 50 }, (_, i) => i / 30), 1);
  ok(tight[0].i === 0 && tight.every((q) => q.i >= 0 && q.i < 50), 'one with nothing before it or after it starts and ends where it does');
}

// ----- The browser's encoder, pretended -----
// how: 'no' (it says it can't), 'breaks' (it says it can, then doesn't), 'short' (it loses some), 'throws' (it won't be set
// up), 'quiet' (nothing ever comes out), or nothing (it works). Pictures come out a moment after they go in.
function pretend(how = {}) {
  const log = { asked: [], tried: [], open: 0, shut: 0, most: 0, keys: [], inside: 0 };
  global.VideoFrame = class { constructor(c, o) { if (!c) throw new Error('no picture'); this.of = c; this.o = o; log.open++; } close() { log.shut++; } };
  global.VideoEncoder = class {
    static isConfigSupported(way) { log.asked.push(way.codec); return how[way.codec] === 'no' ? Promise.resolve({ supported: false }) : how[way.codec] === 'odd' ? Promise.reject(new TypeError('what?')) : Promise.resolve({ supported: true }); }
    constructor(o) { this.o = o; this.state = 'unconfigured'; this.encodeQueueSize = 0; this.n = 0; this.left = []; }
    configure(way) { this.way = way; this.how = how[way.codec]; log.tried.push(way.codec); if (this.how === 'throws') throw new Error('no'); this.state = 'configured'; }
    encode(f, o) {
      if (this.state !== 'configured') throw new Error('closed');
      const at = this.n++, key = o.keyFrame;
      this.encodeQueueSize++; log.most = Math.max(log.most, this.encodeQueueSize);
      if (key) log.keys.push(at);
      if (this.how === 'breaks' && at === 4) { setTimeout(() => { this.state = 'closed'; this.o.error(new Error('gone')); }, 0); return; }
      this.left.push(new Promise((yes) => setTimeout(() => {
        this.encodeQueueSize--;
        if (this.how !== 'quiet' && this.state === 'configured' && !(this.how === 'short' && at === 3)) this.o.output({ byteLength: 3, type: key ? 'key' : 'delta', timestamp: f.o.timestamp, copyTo: (b) => b.set([at, 1, 2]) }, at ? {} : { decoderConfig: { description: Uint8Array.from(DESC).buffer, colorSpace: COLOR } });
        yes();
      }, 1)));
    }
    flush() { return this.how === 'quiet' ? new Promise(() => {}) : Promise.all(this.left); }
    close() { this.state = 'closed'; log.closed = (log.closed || 0) + 1; }
  };
  return log;
}
const gone = () => { delete global.VideoEncoder; delete global.VideoFrame; };
const says = (p) => p.then(() => 'made', (e) => e.message);

wait.push(async () => {
  section('a swing as a video: making one, and an encoder that goes wrong');
  const job = (o) => Object.assign({ w: 324, h: 576, fps: 60, bits: 4e6, every: 8, n: 30, made: 0, pic: (k) => ({ c: { k }, t: k / 60, d: 1 / 60 }) }, o);
  gone();
  eq([M.can(), await says(M.make(job()))], [false, 'cant'], 'an older phone, with nothing to make one with: it says so');
  try {
    let log = pretend(), went = [], r = await M.make(job({ went: (f) => went.push(f) }));
    const f = film(whole(r.parts));
    eq([M.can(), r.codec, r.n, r3(r.dur), f.times.length], [true, 'avc1.64001f', 30, 0.5, 30], 'thirty pictures in, and a file with thirty in it');
    ok(f.times.every((t, i) => Math.abs(t - i / 60) < 1e-5) && pictures(whole(r.parts)).every((p, i) => p[0] === i), 'in order, at their times');
    eq([log.open, log.shut, log.closed, log.keys], [30, 30, 1, [0, 8, 16, 24]], 'every picture’s let go of, the encoder’s shut, and there’s a whole picture every eight');
    ok(log.most <= 5 && went.length === 30 && went[29] === 1 && went.every((v, i) => !i || v > went[i - 1]), 'it doesn’t get far ahead of the encoder, and says how far it’s got', [log.most, went.length]);
    // pictures that take their time
    r = await M.make(job({ n: 6, pic: (k) => new Promise((yes) => setTimeout(() => yes({ c: { k }, t: k / 30, d: 1 / 30 }), 3 - k % 3)) }));
    ok(pictures(whole(r.parts)).map((p) => p[0]).join() === '0,1,2,3,4,5', 'pictures that take a while to come still go in in order');

    // one way it can't, one it can't even ask about, then one it can
    log = pretend({ 'avc1.64001f': 'no', 'avc1.4d001f': 'odd' }); r = await M.make(job());
    eq([r.codec, log.tried, log.asked.length], ['avc1.42e01f', ['avc1.42e01f'], 3], 'what the browser says it can’t do isn’t tried');
    log = pretend({ 'avc1.64001f': 'breaks', 'avc1.4d001f': 'short', 'avc1.42e01f': 'throws' }); r = await M.make(job());
    eq([r.codec, log.tried, r.n, pictures(whole(r.parts))[0][0], log.open === log.shut], ['vp09.00.30.08', ['avc1.64001f', 'avc1.4d001f', 'avc1.42e01f', 'vp09.00.30.08'], 30, 0, true], 'one that says it can and then breaks, one that loses pictures and one that won’t start: the next, from the beginning');
    log = pretend({ 'avc1.64001f': 'no', 'avc1.4d001f': 'no', 'avc1.42e01f': 'breaks', 'vp09.00.30.08': 'no' });
    eq(await says(M.make(job())), 'cant', 'and when there are no more, it says so');

    // stopped, and a picture that can't be had
    log = pretend(); let at = 0;
    eq([await says(M.make(job({ n: 500, off: () => at > 10, pic: (k) => { at = k; return { c: { k }, t: k / 60, d: 1 / 60 }; } }))), at < 14, log.closed, log.open === log.shut], ['stopped', true, 1, true], 'he shuts it: it stops there');
    log = pretend();
    eq([await says(M.make(job({ pic: (k) => { if (k === 5) throw new Error('that one’s gone'); return { c: { k }, t: k / 60, d: 1 / 60 }; } }))), log.tried.length, log.closed], ['that one’s gone', 1, 1], 'a picture that can’t be had isn’t the encoder’s fault: no other way’s tried');

    // one that goes quiet (with a clock that runs fast)
    const now = Date.now, every = global.setInterval, t0 = now();
    Date.now = () => t0 + (now() - t0) * 2000; global.setInterval = (fn) => every(fn, 2);
    try {
      log = pretend({ 'avc1.64001f': 'quiet', 'avc1.4d001f': 'quiet', 'avc1.42e01f': 'quiet', 'vp09.00.30.08': 'quiet' });
      eq([await says(M.make(job({ n: 3 }))), log.tried.length, log.closed], ['cant', 4, 4], 'nothing ever comes out: it doesn’t wait for ever');
    } finally { Date.now = now; global.setInterval = every; }
  } finally { gone(); }
});

section('a swing as a video: its numbers go by the video’s own time');
{
  // his body: put away, moved on, and got out again
  let n = 7; const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647 - 0.5;
  const g = G.make({ h: 1.8, headHit: 6 }), cam = G.faceOn({}), pics = [];
  for (let i = 0; i / 60 < g.dur; i++) { const q = G.points(g.pose(i / 60), cam); pics.push({ t: 100 + i / 60, p: q.marks.map((m) => [m.x * cam.w + rnd(), m.y * cam.h + rnd(), 0.95]), w: q.world.map((m) => [m.x, m.y, m.z]) }); }
  const o = { height: 71 }, r = K.read(pics, o), kept = K.pack(r.swing), moved = K.later(kept, -100), u = K.unpack(moved), say = (s) => K.judge(s, o).checks.map((c) => [c.id, c.short, c.tone]);
  ok(['start', 'top', 'hit', 'end'].every((k) => Math.abs(moved[k] - r.swing[k] + 100) < 1e-9) && u.frames.every((f, i) => Math.abs(f.t - r.swing.frames[i].t + 100) < 1e-6), 'every moment and every picture of it');
  ok(say(r.swing).length > 2 && say(r.swing).some((c) => c[2] === 'fix'), 'what’s said of one'); eq(say(u), say(r.swing), 'and the same of it once it’s moved');
  eq([kept.start, kept.t[0]], [r.swing.start, r.swing.frames[0].t], 'with the one it’s from left alone');
  // his club, with everything read() can say of one
  const sw = { start: 101, top: 101.9, hit: 102.15, end: 102.8, ppi: 4 }, line = { x: 100, y: 200, c: Math.sin(0.7), z: Math.cos(0.7), len: 150 }, turn = (t) => (t < 101 ? 0 : t < 101.9 ? (t - 101) / 0.9 : Math.max(-0.2, 1 - (t - 101.9) / 0.25)) * 3.6;
  const heads = Array.from({ length: 84 }, (_, i) => { const t = 100.8 + i / 60; return i % 9 === 4 ? null : { t, x: 100 + 150 * Math.sin(0.7 - turn(t)), y: 200 + 150 * Math.cos(0.7 - turn(t)), a: 100, b: 200 }; });
  const c = { line, left: 101.02, hit: 102.16, gone: true, out: '', plane: { over: 1.5, n: 12 }, heads, none: [101.45], twins: [[101.7, 101.65]], shake: [{ t: 101, s: [0, 0] }, { t: 102, s: [6, -3] }] }, z = H.later(c, -100.8), on = Object.assign({}, sw); ['start', 'top', 'hit', 'end'].forEach((k) => { on[k] -= 100.8; });
  const near = (a, b) => { if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6; if (a && b && typeof a === 'object') { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => near(a[x], b[x])); } return a === b; };
  ok(Array.from({ length: 100 }, (_, i) => 100.9 + i * 0.019).every((t) => near(H.drawn(c, sw, t), H.drawn(z, on, t - 100.8))), 'his club’s lines are the same ones, at every moment of it');
  const a = H.timed(c, sw), b = H.timed(z, on);
  ok(['start', 'top', 'hit', 'end'].every((k) => Math.abs(a[k] - b[k] - 100.8) < 1e-9) && b.club && z.gone === true && z.plane.over === 1.5 && c.left === 101.02 && c.heads[0].t === 100.8, 'and so are when it left the ball and hit it');
  eq(['left', 'hit', 'shake', 'twins'].map((k) => H.later({ line: null, left: null, hit: null, heads: [], none: [], shake: null, twins: null }, 5)[k]), [null, null, null, null], 'what it never found stays not found');
}
