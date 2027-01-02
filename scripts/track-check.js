#!/usr/bin/env node
// Checks the live swing tracker (Practice → Swing → Track your swing live) end to end in a browser, with a
// pretend camera: it films a golfer drawn by a program (tests/golfer.js), so what he really did is known.
// The real body tracker (vendor/mediapipe) follows him.
// It checks what the page tells him before he swings, that each swing is seen and timed about right, that his
// numbers wait for his club to be found, and go up without it on a slow phone, what's said of his head, hips and
// back, his club's lines (up his shaft, its way back and down) and his swing plane, the replay, the sheets, the
// picture and what's kept, every swing's numbers and when he hit it among them, for matching with his shots (js/pairs.js;
// fold-check.js has the rest of that); swings kept as videos, his own and somebody else's (js/movie.js), each with its lines on its
// own pictures; the ball that came of a swing, read off a launch monitor's screen on a computer that's signed in as him (this
// plays the computer), on its swing, out loud, on its video and with its numbers; his best swing and his worst side by side when
// he finishes, in step, with what was different; that ten seconds after he's been told a swing it's back to the camera with nobody
// touching it, and that somebody who has come to look at one can; the beat to swing to, off until he turns it on, each note when it should
// be and quiet once he's gone; a camera that's refused, taken away or left running with nobody there; no signal; a
// phone whose workers can't draw; every screen at four sizes, for errors, text under 16px, small tap targets,
// contrast and anything off the edge; and that no picture ever leaves the phone.
// The film plays in real time and the tracker runs on this computer's CPU, so times are looser here than in
// tests/track.test.js. Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/track-check.js [dir for screenshots]   (PORT=8815 to choose the port, ONLY=camera for
// the checks with that in their name)
'use strict';
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const ROOT = path.join(__dirname, '..');
const G = require('../tests/golfer.js'), SWING = require('../js/swing.js'), BALLS = require('../js/balls.js'), { hub, ours, asking, person } = require('./hub.js');
const FPS = 30;

// ----- The films: he walks out of the picture between swings, and it goes round and round -----
const MEN = {
  // face-on: a good swing, then one with his hips left behind him
  face: [{ h: 1.85, wait: 2.4, back: 0.93, down: 0.3, thru: 0.6, hold: 1.7 }, { h: 1.85, wait: 2.4, back: 0.75, down: 0.3, thru: 0.6, hold: 1.7, hipTop: -3, hipHit: -1.5, hipEnd: 1 }],
  // down the line, with a ball: one good, whose club’s above the white line both ways (20 inches and 18½), then one who stands up,
  // moves in to the ball and comes over the top, from under it going back (5 inches) to above it coming down (15)
  line: [{ h: 1.85, wait: 2.4, back: 0.9, down: 0.3, thru: 0.6, hold: 1.7 }, { h: 1.85, wait: 2.4, back: 0.9, down: 0.3, thru: 0.6, hold: 1.7, rise: 17, thrustHit: 6, out: -16, over: 12 }],
  // a computer's camera, which sees wide instead of tall: a left-hander, face-on
  wide: [{ h: 1.6, left: true, wait: 2.4, back: 0.9, down: 0.3, thru: 0.6, hold: 1.7 }],
  // face-on, to the slowest beat: one that's on it, one that's quick, and one who goes before it says to. (The second stands there
  // longer, and the third's a while coming: a slow computer takes several seconds to read out the swing before, and the beat
  // waits for that.)
  beat: [{ h: 1.85, wait: 4.8, back: 0.9, down: 0.3, thru: 0.6, hold: 1.5 }, { h: 1.85, wait: 10, back: 0.6, down: 0.26, thru: 0.6, hold: 1.5 }, { h: 1.85, gap: 6, wait: 1.8, back: 0.9, down: 0.3, thru: 0.6, hold: 1.5 }]
};
const GAP = 1; // seconds with nobody there before each, unless it says
const CAMS = { face: () => G.faceOn({ away: 2.9, long: 64, w: 360, h: 640 }), beat: () => G.faceOn({ away: 2.9, long: 64, w: 360, h: 640 }), line: () => G.downLine({ away: 3.1, long: 64, w: 360, h: 640 }), wide: () => G.faceOn({ away: 3, long: 72, w: 640, h: 360 }) };
// Every picture of a film: { g: which swing (or -1), t: the moment of it }.
function reel(view) {
  const out = [];
  MEN[view].forEach((o, g) => {
    const dur = G.make(o).dur;
    for (let i = 0; i < Math.round((o.gap || GAP) * FPS); i++) out.push({ g: -1, t: 0 });
    for (let i = 0; i < Math.round(dur * FPS); i++) out.push({ g, t: i / FPS });
  });
  return out;
}
if (!isMainThread) {
  // one of the painters: pictures from..to of a film, each as the camera's I420
  const { view, from, to } = workerData, cam = CAMS[view](), W = cam.w, H = cam.h, back = G.scenery(cam), look = { ball: view === 'line' }, men = MEN[view].map((o) => G.make(o)), all = reel(view), out = Buffer.alloc((to - from) * W * H * 3 / 2);
  let still = null;
  for (let i = from; i < to; i++) {
    const f = all[i], m = f.g < 0 ? null : men[f.g], at = (i - from) * W * H * 3 / 2, quiet = !m || f.t < m.start - 0.1 || f.t > m.end + 0.2, id = quiet ? `${f.g} ${m && f.t > m.end}` : '';
    if (quiet && still && still.id === id) { still.yuv.copy(out, at); continue; }
    let px;
    if (!m) { px = new Uint8ClampedArray(W * H * 4); for (let a = 0, b = 0; a < back.length; a += 3, b += 4) { px[b] = back[a]; px[b + 1] = back[a + 1]; px[b + 2] = back[a + 2]; } } else px = G.paint(m, f.t, cam, back, quiet ? { look } : { look, shut: 1 / 240, n: 3 });
    const yuv = Buffer.alloc(W * H * 3 / 2), U = W * H, V = U + U / 4;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4, r = px[j], g = px[j + 1], b = px[j + 2];
      yuv[y * W + x] = 16 + 0.257 * r + 0.504 * g + 0.098 * b;
      if (!(x & 1) && !(y & 1)) { const k = (y >> 1) * (W >> 1) + (x >> 1); yuv[U + k] = 128 - 0.148 * r - 0.291 * g + 0.439 * b; yuv[V + k] = 128 + 0.439 * r - 0.368 * g - 0.071 * b; }
    }
    yuv.copy(out, at);
    still = quiet ? { id, yuv } : null;
  }
  parentPort.postMessage(out);
  return;
}
// A film as a file the browser's pretend camera plays: .y4m, painted by every CPU at once.
async function film(view, dir) {
  const n = reel(view).length, cut = Math.max(2, Math.min(4, os.cpus().length)), parts = await Promise.all(Array.from({ length: cut }, (_, k) => new Promise((yes, no) => {
    const w = new Worker(__filename, { workerData: { view, from: Math.round(n * k / cut), to: Math.round(n * (k + 1) / cut) } });
    w.on('message', (b) => yes(Buffer.from(b)));
    w.on('error', no);
  })));
  const { w: W, h: H } = CAMS[view](), all = Buffer.concat(parts), one = W * H * 3 / 2, file = path.join(dir, view + '.y4m'), out = fs.openSync(file, 'w');
  fs.writeSync(out, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
  for (let i = 0; i < n; i++) { fs.writeSync(out, 'FRAME\n'); fs.writeSync(out, all, i * one, one); }
  fs.closeSync(out);
  return file;
}
module.exports = { film, reel, MEN, CAMS, FPS };
if (require.main !== module) return;

// ----- The site, on this computer: it notes what's asked of it, and can lose the tracker's files -----
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '';
const { audit } = require('./ui-check.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const asked = [];
// Each phone says which it is in a cookie: how its tracker's files come ('' as usual, 'lost', 'cut' off
// halfway or 'slow'), whether its workers can draw, and how many swings keep their pictures (clips).
const phones = {};
const site = http.createServer((q, r) => {
  const id = (/phone=(\w+)/.exec(q.headers.cookie || '') || [])[1], me = phones[id] || {}, url = new URL(q.url, BASE), f = path.join(ROOT, decodeURIComponent(url.pathname) === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  asked.push({ id, method: q.method, url: q.url, bytes: +q.headers['content-length'] || (q.headers['transfer-encoding'] ? 1 : 0), at: Date.now() });
  const body = f.indexOf(ROOT + path.sep) === 0 && fs.existsSync(f) && fs.statSync(f).isFile() ? fs.readFileSync(f) : null, big = /vendor\/mediapipe\//.test(q.url);
  if (!body || big && me.files === 'lost') { r.writeHead(404); r.end(); return; }
  const head = { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', 'content-length': body.length };
  if (/js\/(tracker|shaft)\.js/.test(q.url) && me.noDraw && q.headers['sec-fetch-dest'] === 'worker') { const b = Buffer.concat([Buffer.from('self.OffscreenCanvas = undefined;\n'), body]); r.writeHead(200, Object.assign(head, { 'content-length': b.length })); r.end(b); return; }
  if (me.clips && /js\/app\.js/.test(q.url)) { const b = Buffer.from(String(body).replace(/LT_CLIPS = \d+/, 'LT_CLIPS = ' + me.clips)); r.writeHead(200, Object.assign(head, { 'content-length': b.length })); r.end(b); return; }
  r.writeHead(200, head);
  if (big && me.files === 'cut') { r.write(body.subarray(0, body.length / 2), () => r.destroy()); return; }
  if (big && me.files === 'slow' && body.length > 1e6) { let i = 0; const next = () => { r.write(body.subarray(body.length * i / 12, body.length * (i + 1) / 12)); if (++i < 12) setTimeout(next, 60); else r.end(); }; next(); return; }
  r.end(body);
});

let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); } }
async function until(fn, ms = 6000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 40))) if (await fn()) return true; return false; }
const near = (a, b, by) => Math.abs(a - b) <= by;
const snap = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png') }); };

// ----- A phone in front of him -----
// In the page before its own scripts: what it beeps, says and shows are written down; the camera can be
// refused; the page can be put out of sight; and its clock can jump.
function spy(o) {
  if (o.iphone) Object.defineProperty(navigator, 'standalone', { value: o.iphone === 'home', configurable: true }); // (only Safari has it)
  const w = window, h = w.spy = { beeps: [], notes: [], said: [], heard: [], tags: [], tops: [], streams: [], asks: [], no: o.no || [], skip: 0, rate: 1, talk: o.talk || 0, hidden: false, awake: 0 };
  const now = () => performance.now() / 1000;
  const osc = AudioContext.prototype.createOscillator;
  // (each note: when it starts, by the page's clock (at) and the sound's own (on), how high, and when it was cut off, if it was)
  AudioContext.prototype.createOscillator = function () {
    const c = this, o = osc.call(c), start = o.start, join = o.connect, n = { at: 0, on: 0, hz: 0, cut: 0 };
    h.beeps.push(now());
    o.connect = (g) => { const off = g.disconnect; g.disconnect = () => { n.cut = now(); off.call(g); }; return join.call(o, g); };
    o.start = (t) => { Object.assign(n, { at: now() + t - c.currentTime, on: t, hz: o.frequency.value }); h.notes.push(n); start.call(o, t); };
    return o;
  };
  if (w.speechSynthesis) w.speechSynthesis.speak = (u) => { h.said.push(u.text); if (h.talk) setTimeout(() => u.onend && u.onend(), h.talk); };
  const md = navigator.mediaDevices, get = md.getUserMedia.bind(md);
  md.getUserMedia = (c) => {
    h.asks.push(c);
    const why = h.no.shift();
    return why ? Promise.reject(new DOMException('no', why)) : get(c).then((s) => { h.streams.push(s); return s; });
  };
  if (o.cams) md.enumerateDevices = () => Promise.resolve(Array.from({ length: o.cams }, (_, i) => ({ kind: 'videoinput', deviceId: String(i) })));
  const rv = HTMLVideoElement.prototype.requestVideoFrameCallback;
  let last = 0, from = 0;
  const by = () => h.skip + (last - from) * (h.rate - 1);
  h.run = (k) => { h.skip = by(); from = last; h.rate = k; };
  HTMLVideoElement.prototype.requestVideoFrameCallback = function (fn) { return rv.call(this, (t, m) => { last = m.presentationTime; fn(t + by(), Object.assign({}, { presentationTime: last + by(), mediaTime: m.mediaTime, captureTime: m.captureTime })); }); };
  const real = Date.now;
  let on = 0;
  h.later = (ms) => { on += ms; };
  Date.now = () => real() + on;
  Object.defineProperty(document, 'hidden', { get: () => h.hidden });
  h.hide = (v) => { h.hidden = v; if (v && h.lock) h.lock.release(); document.dispatchEvent(new Event('visibilitychange')); };
  if (navigator.wakeLock) navigator.wakeLock.request = () => { h.awake++; const w = { released: false, release: () => { if (!w.released) h.awake--; w.released = true; return Promise.resolve(); } }; h.lock = w; return Promise.resolve(w); };
  // every change of what's under the picture, of the label on it, and of the window's title
  new MutationObserver(() => {
    const p = document.querySelector('#ltPanel'), t = document.querySelector('#ltTag'), top = document.querySelector('#ltTitle');
    if (!p) return;
    if (!h.tops.length || h.tops[h.tops.length - 1].words !== top.textContent) h.tops.push({ t: now(), words: top.textContent });
    const big = p.querySelector('.lt-cue strong, .lt-num strong'), words = big ? big.textContent : '', tag = t.hidden ? '' : t.textContent;
    if (words && (!h.heard.length || h.heard[h.heard.length - 1].words !== words)) h.heard.push({ t: now(), words });
    if (!h.tags.length || h.tags[h.tags.length - 1].tag !== tag) h.tags.push({ t: now(), tag });
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
}
let many = 0;
async function phone({ film: view, player = 'gus', width = 390, height = 844, open = true, motion = 'no-preference', no, cams, iphone, talk, files = '', noDraw = false, noFilm = false, clips = 0 } = {}) {
  const { chromium } = require('playwright'), id = 'p' + ++many, touch = width < 1000;
  phones[id] = { files, noDraw, clips };
  // (a browser of its own, so that the film starts when his camera does)
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'].concat(view ? ['--use-file-for-fake-video-capture=' + await films[view]] : []) });
  const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: touch, hasTouch: touch, reducedMotion: motion, acceptDownloads: true });
  await c.addCookies([{ name: 'phone', value: id, url: BASE }]);
  const p = await c.newPage(), errors = [], sent = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|ERR_ABORTED/.test(m.text()) && !(phones[id].files && /404|ERR_|Failed to load/.test(m.text()))) errors.push(m.text()); });
  c.on('request', (r) => { if (asking(r)) return; if (r.method() !== 'GET' || r.postData() || !/^(blob:|data:)/.test(r.url()) && r.url().indexOf(BASE) !== 0 && !/fonts\.(googleapis|gstatic)\.com|i\.ytimg\.com\/vi\/[\w-]+\/\w+\.jpg$/.test(r.url())) sent.push(r.method() + ' ' + r.url().slice(0, 120)); });
  await c.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  const h = hub({ share: 'change' });
  await ours(c, h);
  await c.addInitScript(spy, { no, cams, iphone, talk });
  if (noFilm) await c.addInitScript(() => { delete window.VideoEncoder; }); // (a browser that can't make a video)
  await p.goto(`${BASE}?player=${player}#tips`);
  await p.click('[data-action="practice-view"][data-view="swing"]');
  await p.waitForSelector('#ltCard');
  if (open) await p.click('[data-action="lt-open"]');
  p.is = phones[id];
  p.hub = h;
  p.spy = (k) => p.evaluate((x) => window.spy[x], k);
  p.asked = (from) => asked.filter((x) => x.id === id && x.at > from); // (what it's asked the site for since then)
  // done: what the site was asked, and by whom, comes to nothing but its own files
  p.done = async () => {
    ok(!errors.length, 'no errors on the page', errors);
    ok(!sent.length && !asked.some((x) => x.id === id && (x.method !== 'GET' || x.bytes)), 'nothing was sent anywhere', sent);
    await b.close();
  };
  return p;
}
const text = (p, q) => p.locator(q).first().textContent({ timeout: 3000 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const act = (p, name, v) => p.click(`#fv [data-action="${name}"]${v === undefined ? '' : `[data-v="${v}"]`}`);
const big = (p) => text(p, '#ltPanel .lt-cue strong');
const says = (p, words, ms) => until(async () => (await big(p)) === words, ms);
// The swing on the screen: its number, its tempo, the verdict and each check.
const result = (p) => p.evaluate(() => {
  const q = (s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, times = /([\d.]+) s back ?([\d.]+) s down/.exec(q('.lt-num small')) || [];
  return { n: q('.lt-strip [aria-pressed="true"]'), ratio: parseFloat(q('.lt-num strong')), back: +times[1], down: +times[2], says: q('.lt-verdict'), of: Object.fromEntries(Array.from(document.querySelectorAll('.lt-chks li'), (l) => [l.querySelector('span').textContent, [l.className, l.querySelector('strong').textContent]])) };
});
const swing = (p, n, ms = 24000) => until(async () => (await result(p)).n === String(n), ms);
// What's on a canvas: a number for its picture, and how many different shades there are in it.
const look = (p, q) => p.evaluate((s) => Array.from(document.querySelectorAll(s), (c) => {
  const s2 = document.createElement('canvas'); s2.width = 40; s2.height = 60; const x = s2.getContext('2d'); x.drawImage(c, 0, 0, 40, 60);
  const d = x.getImageData(0, 0, 40, 60).data, seen = new Set(); let h = 7;
  for (let i = 0; i < d.length; i += 4) { h = (h * 31 + d[i] * 7 + d[i + 1] * 3 + d[i + 2]) % 1000003; seen.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); }
  return { h, shades: seen.size, w: c.width };
}), q);
// The club's lines on a canvas: how many of its dots are the colour of his way back, and of his way down.
const inks = (p, q, n = 0) => p.evaluate(([s, i]) => {
  const c = document.querySelectorAll(s)[i], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, out = { back: 0, down: 0 };
  for (let j = 0; j < d.length; j += 4) { const is = (r, g, b) => Math.abs(d[j] - r) + Math.abs(d[j + 1] - g) + Math.abs(d[j + 2] - b) < 24; if (is(95, 180, 255)) out.back++; else if (is(255, 210, 63)) out.down++; }
  return out;
}, [q, n]);
// The film goes round and round, so he'd swing again while his last one's being looked at: the camera's picture is held
// meanwhile. The film runs on behind it, so it's let go where the film was when that swing went up (`up`): his next one's
// about to walk in.
const hold = (p) => p.evaluate(() => document.querySelector('#ltVideo').pause());
const letGo = async (p, view, up) => { const round = reel(view).length / FPS * 1000; await p.waitForTimeout(round - (Date.now() - up) % round); await p.evaluate(() => document.querySelector('#ltVideo').play()); };
// A picture that stays as it is in place of the camera's: him, as he was when `take` took him, or the place with nobody there.
const take = (p) => p.evaluate(() => { const v = document.querySelector('#ltVideo'), c = window.spy.him = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); });
const show = (p, who) => p.evaluate((w) => {
  const v = document.querySelector('#ltVideo'), h = window.spy;
  h.cam = h.cam || v.srcObject;
  clearInterval(h.draws);
  if (w === 'camera') v.srcObject = h.cam;
  else {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    let n = 0;
    c.width = v.videoWidth; c.height = v.videoHeight;
    const draw = () => { x.fillStyle = '#4f7d46'; x.fillRect(0, 0, c.width, c.height); if (w === 'him') x.drawImage(h.him, 0, 0); x.fillStyle = n++ % 2 ? '#000' : '#fff'; x.fillRect(0, 0, 1, 1); };
    draw();
    h.draws = setInterval(draw, 33);
    v.srcObject = c.captureStream(30);
  }
  return v.play();
}, who);
// The swing on the screen once its numbers are up, which wait for his club to be found.
const timed = async (p) => { let r = null; await until(async () => { r = await result(p); return r.says && r.says !== 'One second'; }, 12000); return r; };
// Down the line, once his swing plane's up as well.
const planeIn = async (p) => { let r = null; await until(async () => { r = await result(p); return r.of['Swing plane'] && r.of['Swing plane'][0] !== 'wait'; }, 20000); return r; };
// What's found of his club kept back until it's let go, as on a slow phone.
const club = (p) => p.workers().find((x) => /shaft/.test(x.url()));
const keep = (p) => club(p).evaluate(() => { const post = self.postMessage.bind(self), kept = []; let on = true; self.postMessage = (m) => { if (on) kept.push(m); else post(m); }; self.give = () => { on = false; kept.splice(0).forEach((m) => post(m)); return true; }; self.has = () => kept.length; });
// The screen as it is, at each of four sizes: a small phone, a phone, one on its side, and a computer.
async function sizes(p, name) {
  const was = p.viewportSize();
  for (const [w, h] of [[320, 640], [844, 390], [1280, 800], [390, 844]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(120);
    const a = await p.evaluate(audit, w), mine = (l) => l.filter((x) => !/^(nav|header|main)/.test(x[0]));
    const out = await p.evaluate(() => { const f = document.querySelector('#fv').getBoundingClientRect(), s = document.querySelector('#ltShow:not([hidden])') || document.querySelector('#ltInk'), b = s && s.getBoundingClientRect(), st = document.querySelector('#ltStage').getBoundingClientRect(); return { fits: f.width <= innerWidth && f.height <= innerHeight + 1, pic: !b || !b.width || b.left >= st.left - 1 && b.right <= st.right + 1 && b.top >= st.top - 1 && b.bottom <= st.bottom + 1 }; });
    ok(a.scroll <= 1 && !a.off.length && !a.small.length && !a.taps.length && !a.contrast.length && out.fits && out.pic, `${name} at ${w}×${h}: everything fits, is big enough to read and tap, and stands out`, { scroll: a.scroll, off: mine(a.off), small: a.small, taps: a.taps, contrast: a.contrast, out });
    await snap(p, `${name.replace(/\W+/g, '-')}-${w}`);
  }
  await p.setViewportSize(was);
}
const saved = (p, id = 'gus') => p.evaluate((k) => JSON.parse(localStorage.getItem(`golfTracker.v3.u-${k}.track`) || '{}'), id);
// The video that's been made: its size, how long it is, whether it plays by itself, and how many dots there are of his club's two
// colours and of a ball's numbers', before he's gone back and once he's done.
const watch = (p) => p.evaluate(async () => {
  const v = document.querySelector('video.fv-made'), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), once = (k, go) => new Promise((yes) => { v.addEventListener(k, yes, { once: true }); go(); });
  if (v.readyState < 2) await once('loadeddata', () => {});
  const out = { w: c.width = v.videoWidth, h: c.height = v.videoHeight, long: v.duration, plays: !v.paused, of: v.getAttribute('aria-label'), first: null, last: null };
  v.pause();
  for (const [k, t] of [['first', 0.2], ['last', v.duration - 0.4]]) {
    await once('seeked', () => { v.currentTime = t; });
    x.drawImage(v, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data, n = out[k] = { back: 0, down: 0, ball: 0 };
    for (let j = 0; j < d.length; j += 4) { const is = (r, g, b) => Math.abs(d[j] - r) + Math.abs(d[j + 1] - g) + Math.abs(d[j + 2] - b) < 60; if (is(95, 180, 255)) n.back++; else if (is(255, 210, 63)) n.down++; else if (is(11, 122, 75)) n.ball++; }
  }
  return out;
});
// A video file as a player reads it.
const readFilm = (b) => { const at = b.indexOf('moov') - 4; return at > 0 && SWING.readFilm(b.subarray(at + 8, at + b.readUInt32BE(at))); };
// The videos in the phone's store: each swing's record, without its numbers, and how big its video is.
const store = (p) => p.evaluate(() => new Promise((yes) => {
  const r = indexedDB.open('golfTracker.swings');
  r.onerror = () => yes(null);
  r.onsuccess = () => {
    const t = r.result.transaction(['swings', 'videos'], 'readonly'), a = t.objectStore('swings').getAll(), b = t.objectStore('videos').getAll();
    t.oncomplete = () => { r.result.close(); yes(a.result.map((s) => ({ n: s.n, player: s.player, who: s.who || '', live: s.live, time: s.time, view: s.view, marks: s.marks, ball: s.ball ? [s.club, s.ball.carry_yds] : null, still: /^data:image\/jpeg/.test(s.still), club: !!(s.saw && s.saw.club), size: (b.result.find((v) => v.id === s.video) || { blob: { size: 0 } }).blob.size }))); };
  };
}));
// Which moment of the drawn golfer's swing the opened video's picture is of: the one it looks most like, of those round `t`.
async function moment(p, g, cam, t) {
  const W = 45, H = 80, got = await p.evaluate(([w, h]) => { const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = w; c.height = h; x.imageSmoothingQuality = 'high'; x.drawImage(document.querySelector('#fv .fv-pic video'), 0, 0, w, h); return Array.from(x.getImageData(0, 0, w, h).data); }, [W, H]);
  const back = G.scenery(cam), bw = cam.w / W, bh = cam.h / H; let best = null;
  for (let k = -9; k <= 9; k++) {
    const at = t + k / 60, px = G.paint(g, at, cam, back, { look: { ball: true }, shut: 1 / 240, n: 3 }), sum = new Float64Array(W * H * 3); let off = 0;
    for (let y = 0; y < cam.h; y++) for (let x = 0; x < cam.w; x++) { const j = (y * cam.w + x) * 4, i = (Math.floor(y / bh) * W + Math.floor(x / bw)) * 3; sum[i] += px[j]; sum[i + 1] += px[j + 1]; sum[i + 2] += px[j + 2]; }
    for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) off += Math.abs(sum[i * 3 + c] / (bw * bh) - got[i * 4 + c]);
    if (!best || off < best.off) best = { off, at };
  }
  return best.at - t;
}

const CHECKS = {
  async 'face-on, from the card to what’s kept'() {
    const p = await phone({ film: 'face', open: false }), him = MEN.face;
    ok(/It all happens on this phone, and nothing it sees is sent\. A swing’s video is kept only when you tap Keep\./.test(await text(p, '#ltCard')) && !(await p.locator('.lt-past').count()), 'the card says where it happens, with no sessions yet');
    await p.click('[data-action="lt-open"]');
    ok(await p.inputValue('#ltTall') === '72' && await p.getAttribute('[data-action="lt-sound"][data-v="beeps"]', 'aria-pressed') === 'true', 'where to stand the phone, his height from his numbers, and beeps to start with');
    await sizes(p, 'before the camera');
    await act(p, 'lt-sound', 'off');
    ok(/^No sound/.test(await text(p, '#ltSoundH')) && !(await p.spy('beeps')).length, 'sound off');
    await act(p, 'lt-sound', 'beeps');
    await until(async () => (await p.spy('beeps')).length === 1);
    await p.evaluate(() => { window.spy.beeps = []; });
    await act(p, 'lt-go');
    // before he swings
    ok(await says(p, 'Swing', 9000), 'set up and still: it says swing', await p.spy('heard'));
    const set = await p.spy('beeps');
    ok(set.length === 1, 'and beeps once', set);
    await snap(p, 'swing-1-ready');
    const live = await look(p, '#ltInk');
    ok(live[0].shades > 3, 'with his body and the lines drawn over the camera', live);
    // the first: a good one
    ok(await swing(p, 1), 'his first swing is seen', await p.spy('heard'));
    let up = Date.now();
    await hold(p);
    let r = await timed(p);
    const true1 = him[0].back / him[0].down;
    ok(near(r.ratio, true1, 0.25 * true1) && near(r.back, him[0].back, 0.13) && near(r.down, him[0].down, 0.06), `his tempo is about ${true1.toFixed(1)} to 1`, r);
    ok(r.says === 'All good' && ['Head', 'Hips going back', 'Hips at impact', 'Finish'].every((k) => r.of[k] && r.of[k][0] === 'good'), 'and nothing to fix', r);
    ok(await until(async () => (await p.spy('beeps')).length === 3, 2000), 'two beeps when it’s read', await p.spy('beeps'));
    const heard = (await p.spy('heard')).map((x) => x.words);
    ok(heard[0] === 'Getting ready' && /Step in.*,Swing,One second,Timing it…,\d\.\d$/.test(heard.join()), 'in order: getting ready, step in, swing, one second, timing it, and his numbers, once', heard);
    // its replay, over and over: a tap stops it, a finger steps through it
    const moves = async (ms) => { const a = await look(p, '#ltShow'); await p.waitForTimeout(ms); return a[0].h !== (await look(p, '#ltShow'))[0].h; };
    ok(await until(() => moves(120), 3000), 'the swing plays again, slowly');
    ok((await look(p, '#ltShow'))[0].shades > 40, 'with him in it');
    const box = await p.locator('#ltShow').boundingBox(), mid = [box.x + box.width / 2, box.y + box.height / 2], tag = () => text(p, '#ltTag');
    await p.mouse.click(mid[0], mid[1]);
    ok(!(await moves(350)), 'a tap stops it');
    const drag = async (dx) => { await p.mouse.move(mid[0], mid[1]); await p.mouse.down(); await p.mouse.move(mid[0] + dx / 2, mid[1], { steps: 3 }); await p.mouse.move(mid[0] + dx, mid[1], { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(250); };
    await drag(-190); await drag(-190);
    ok(/^Swing 1: Address/.test(await tag()), 'a finger to the left goes back to the start', await tag());
    await drag(190); await drag(190);
    ok(/^Swing 1: (Finish|Following through)/.test(await tag()), 'and to the right, on to the end', await tag());
    await p.mouse.click(mid[0], mid[1]);
    ok(await until(() => moves(150), 3000), 'and another tap starts it again');
    // all of it, on a sheet
    await act(p, 'lt-more');
    ok(await until(async () => { const s = await look(p, '.lt-stills canvas'); return s.length === 4 && s.every((x) => x.shades > 40) && new Set(s.map((x) => x.h)).size === 4; }), 'its sheet has him at address, the top, impact and the finish', await look(p, '.lt-stills canvas'));
    ok((await text(p, '.fv-sheet .fv-big')) === `${r.ratio.toFixed(1)} to 1` && /half a point out/.test(await text(p, '.fv-sheet')) && /can’t see how far you turn/.test(await text(p, '.fv-sheet')), 'with his tempo, how far to trust it, and what it can’t see', await text(p, '.fv-sheet'));
    ok(await until(async () => await p.locator('.fv-sheet .lt-key span').count() === 3, 30000), 'his club’s on them too, with what its colours mean', await text(p, '.fv-sheet'));
    const top = await inks(p, '.lt-stills canvas', 1), hit = await inks(p, '.lt-stills canvas', 2);
    ok(top.back > 40 && top.down < top.back / 4 && hit.back > 40 && hit.down > top.down * 2, 'its way back at the top, and its way down as well at impact', [top, hit]);
    ok(!/Swing plane|straight behind your hands/.test(await text(p, '.fv-sheet')) && /its lines are rougher/.test(await text(p, '.fv-sheet')), 'face-on there’s no swing plane, and it says how rough the lines are');
    await sizes(p, 'a swing’s sheet');
    await act(p, 'lt-pic');
    await p.waitForSelector('.fv-made');
    const pic = await p.evaluate(async () => { const i = document.querySelector('.fv-made'); await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight, alt: i.alt }; });
    const [file] = await Promise.all([p.waitForEvent('download'), act(p, 'fv-savepic')]), jpg = fs.readFileSync(await file.path());
    ok(pic.w >= 1000 && /start, the top, impact and the finish, with lines on the body and the way the club went/.test(pic.alt) && /^swing-gus-.*\.jpg$/.test(file.suggestedFilename()) && jpg[0] === 0xff && jpg[1] === 0xd8 && jpg.length > 40000, 'a picture of it to save', [pic, file.suggestedFilename(), jpg.length]);
    if (OUT) fs.writeFileSync(path.join(OUT, 'picture.jpg'), jpg);
    await p.goBack();
    ok(await until(async () => !(await p.locator('.fv-sheet').count())) && await p.locator('#fv').count() === 1, 'Back closes the sheet, and only that');
    // the second: his hips stay behind
    await letGo(p, 'face', up);
    ok(await swing(p, 2, 30000), 'his second swing is seen', await p.spy('heard'));
    up = Date.now();
    await hold(p);
    r = await timed(p);
    // (on a busy computer it can be his first again: it's left out)
    for (let k = 0; k < 2 && r.back > (him[0].back + him[1].back) / 2; k++) {
      const n = +r.n;
      await act(p, 'lt-more'); await act(p, 'lt-drop');
      await letGo(p, 'face', up);
      await until(async () => +(await result(p)).n > n, 30000);
      up = Date.now();
      await hold(p);
      r = await timed(p);
    }
    const true2 = him[1].back / him[1].down;
    ok(near(r.ratio, true2, 0.25 * true2), `his tempo is about ${true2.toFixed(1)} to 1`, r);
    ok(r.says === 'Hips hung back' && (r.of['Hips at impact'] || [])[0] === 'fix' && (r.of.Head || [])[0] !== 'fix', 'and it says his hips hung back', r);
    await sizes(p, 'a swing');
    ok(await p.locator('.lt-strip button').count() === 3, 'both are on the strip, after the camera');
    await act(p, 'lt-live');
    ok(await p.locator('#ltShow').isHidden(), 'Live goes back to the camera');
    await p.click('.lt-strip [data-n="1"]');
    ok((await result(p)).says === 'All good' && await until(() => moves(120), 3000), 'and a swing’s number shows it again');
    // one that shouldn't count
    await act(p, 'lt-more'); await act(p, 'lt-drop');
    ok(await p.locator('.lt-strip button').count() === 1 && (await saved(p)).sessions[0].n === 1, 'one left out is gone from the strip and the numbers', await saved(p));
    // Back: what the session came to, then out
    await p.goBack();
    ok(await until(async () => /^Your session/.test(await text(p, '.fv-sheet'))) && /One swing/.test(await text(p, '.fv-sheet')) && /Add today’s shots to the site, and it matches each swing to the ball it hit\./.test(await text(p, '.fv-sheet')), 'Back says what the session came to, and what adding his shots would do', await text(p, '.fv-sheet'));
    await sizes(p, 'the session');
    await p.click('.fv-sheet .row-actions [data-action="fv-sheet"]');
    ok(await p.locator('#fv').count() === 1 && !(await p.locator('.fv-sheet').count()), 'which he can carry on from');
    await p.goBack(); await p.waitForSelector('.fv-sheet'); await p.goBack();
    ok(await until(async () => !(await p.locator('#fv').count())), 'and Back again closes it');
    ok(await p.evaluate(() => window.spy.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))) && await until(() => p.workers().length === 0) && !(await p.spy('awake')), 'the camera, the tracker and the screen’s hold are all let go', [p.workers().length, await p.spy('awake')]);
    // what's kept
    const s = (await saved(p)).sessions, all = await p.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => !/\.track$|\.swings$|bundle/.test(k)).map((k) => localStorage[k])));
    ok(s.length === 1 && s[0].n === 1 && near(s[0].tempo.mean, true2, 0.25 * true2) && JSON.stringify(s).length < 900, 'only the numbers are kept, on this phone', s);
    ok(!/tempo|\bhang\b|\bruns\b/.test(all) && !p.hub.puts.length && !p.hub.text('gus').includes('"tempo"'), 'and nothing of it with his shots, goals and rounds, which are what’s saved in his account', p.hub.puts);
    // the swing itself, to line up with the balls he hit: its numbers and the time of day, the one he left out gone
    const runs = await p.evaluate(() => JSON.parse(localStorage.getItem('golfTracker.v3.u-gus.swings')).runs), k = runs[0].list[0], d = new Date(up), of = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    ok(runs.length === 1 && runs[0].list.length === 1 && runs[0].id === s[0].id && runs[0].date === s[0].date && runs[0].tall === 72 && k.v === 'face' && near(k.b / k.d, s[0].tempo.mean, 0.06) && k.hips[2] < 0.5 && !k.ball && JSON.stringify(runs).length < 260, 'and that swing’s own numbers, small, with no ball seen to go', runs);
    ok(near((k.at - of + 43200 + 86400) % 86400 - 43200, -4, 4.5), 'by when he hit it, in the few seconds before his numbers went up', [k.at, of]);
    ok(await until(async () => (await text(p, '#fold-sw-balls .fold-say')) === '1 swing, no shots yet'), 'its row on the page waits for that day’s shots', await text(p, '#fold-sw-balls .fold-say'));
    await p.click('#fold-sw-balls>summary'); await p.click('[data-more="sb-l"]>summary');
    ok(/^There are no shots on the site from .* yet\./.test(await text(p, '#fold-sw-balls .fold-body p:nth-of-type(2)')) && new RegExp(`^\\d+:\\d\\d [AP]M ?No shots that day ?${(k.b / k.d).toFixed(1)} to 1, hips hung back$`).test(await text(p, '.sb-list li')), 'and it’s in the list, with what was wrong with it', [await text(p, '#fold-sw-balls .fold-body'), await text(p, '.sb-list li')]);
    ok(/: 1 swing, 2\.\d to 1\./.test(await text(p, '.lt-past')), 'the card has it as his last time', await text(p, '.lt-past'));
    await p.done();
  },
  async 'down the line, on its side, with the voice'() {
    const p = await phone({ film: 'line', width: 844, height: 390 }), him = MEN.line;
    await act(p, 'lt-sound', 'voice');
    ok((await p.spy('said')).join() === 'Like this.', 'the voice says what it sounds like', await p.spy('said'));
    await act(p, 'lt-go');
    // his first on a slow phone: nothing's said until his club's in, but not for longer than six seconds
    ok(await until(() => !!club(p), 9000), 'what looks for his club is ready before he swings');
    await keep(p);
    ok(await swing(p, 1), 'his first swing is seen', await p.spy('heard'));
    let up = Date.now(), r = await result(p), said = await p.spy('said');
    const beeps = (await p.spy('beeps')).length;
    ok((await text(p, '.lt-num')) === 'Timing it…by yourclub head' && r.says === 'One second' && Object.keys(r.of).join() === 'Back angle,Hips to the ball,Head height,Swing plane' && Object.values(r.of).every((x) => x.join() === 'wait,…'), 'its numbers wait for his club head, every one of them', [await text(p, '.lt-num'), r]);
    ok(!(await p.locator('[data-action="lt-more"]').count()) && await p.getAttribute('.lt-strip [data-n="1"]', 'aria-label') === 'Swing 1: still being timed' && said.length === 2 && /^Step back/.test(said[1]), 'with nothing to open and nothing said yet', said);
    // he's quick to set up again (so the camera's clock is put on by the five seconds a swing's shown for)
    ok(await until(async () => (await p.spy('beeps')).length > beeps, 6000), 'he’s set up for his next one', await p.spy('beeps'));
    await p.evaluate(() => { window.spy.skip = 5000; });
    await p.waitForTimeout(300);
    await hold(p);
    ok((await text(p, '.lt-num')) === 'Timing it…by yourclub head' && await p.locator('#ltShow').isVisible(), 'and his last one stays till its numbers are up', await p.spy('heard'));
    await sizes(p, 'still timing it');
    r = await timed(p);
    const waited = Date.now() - up, is = him[0].back / him[0].down;
    ok(near(waited, 6000, 900) && near(r.ratio, is, 0.36 * is) && r.says === 'Body looks fine' && ['Back angle', 'Hips to the ball', 'Head height'].every((k) => r.of[k] && r.of[k][0] === 'good') && r.of['Swing plane'].join() === 'wait,Finding it…', 'after six seconds they go up as his body has them: a good one, with his back, hips and head all where they should be', [waited, r]);
    said = await p.spy('said');
    ok(said.length === 3 && said[2] === 'Body looks good.', 'and it says so out loud, with nothing of his tempo', said);
    ok(await until(() => club(p).evaluate(() => self.has() === 1), 20000) && await club(p).evaluate(() => self.give()), 'then his club comes');
    r = await planeIn(p);
    ok(r.of['Swing plane'][0] === 'good' && /^(Same way down|Dropped under)$/.test(r.of['Swing plane'][1]) && r.says === 'All good' && near(r.ratio, is, 0.36 * is), 'and that’s good too: he came down much the way he went back', r);
    said = await p.spy('said');
    ok(said.length === 4 && said[3] === 'Backswing above the line, downswing above the line.', 'then it says which side of the line his club went, back and down, and nothing twice', said);
    ok(/^Back: above the line ?Down: above the line$/.test(await text(p, '.lt-sides')), 'as it does on the screen', await text(p, '.lt-sides'));
    ok(await until(async () => { const k = await inks(p, '#ltShow'); return k.back > 150 && k.down > 80; }, 12000), 'the replay draws his club’s way back and his way down', await inks(p, '#ltShow'));
    await snap(p, 'down the line on its side'.replace(/ /g, '-'));
    await letGo(p, 'line', up);
    ok(await says(p, 'Swing', 9000) && await p.locator('#ltShow').isHidden(), 'now he’s been told, it’s back to the camera by itself when he’s set up', await p.spy('heard'));
    // his second as it usually goes: all of it at once
    ok(await swing(p, 2, 30000), 'his second swing is seen', await p.spy('heard'));
    up = Date.now();
    await hold(p);
    r = await timed(p);
    if (r.of['Back angle'][0] === 'good') { // (his first again, on a busy computer)
      await letGo(p, 'line', up);
      await swing(p, 3, 30000);
      await hold(p);
      r = await timed(p);
    }
    // (on a slow computer his club can take longer than the six seconds they wait for it: then his body's go up first)
    const second = +r.n, late = r.of['Swing plane'][0] === 'wait';
    if (late) { console.log('  (his club took over six seconds to find here, so its numbers came after the rest)'); r = await planeIn(p); }
    ok((r.of['Back angle'] || [])[0] === 'fix' && /^Up 1\d°$/.test(r.of['Back angle'][1]) && (r.of['Hips to the ball'] || [])[0] === 'fix', 'he stood up, about 15°, and moved in', r);
    ok(r.of['Swing plane'].join() === 'fix,Over the top' && r.says === 'Came over the top', 'and came over the top, which is the worst of it', r);
    said = (await p.spy('said')).slice(4);
    ok((late ? /^Stood up/.test(said[0]) && said.length === second : said.length === second - 1) && said[said.length - 1] === 'Backswing below the line, downswing above the line. Came over the top.', 'so that’s what it says out loud, once: where his club was each way, and the thing to work on', said);
    ok(!(await p.spy('said')).some((x) => / to 1|tempo/.test(x)), 'and never his tempo, because he hasn’t a usual one yet', await p.spy('said'));
    await sizes(p, 'his swing plane');
    const tags = (await p.spy('tags')).map((x) => x.tag);
    ok(!tags.some((t) => /^(Head|Hips|Standing)/.test(t)) || (await p.spy('tags')).filter((x) => /^(Head|Hips|Standing)/.test(x.tag)).length < 4, 'no warning hangs about once the ball’s gone', tags);
    // the fix, and its drill
    await act(p, 'lt-more');
    const sheet = await text(p, '.fv-sheet'), drill = p.locator('.fv-sheet [data-action="lt-drill"]').first();
    ok(/Came over the top.*(Stood up|Hips moved in)/.test(sheet) && await drill.count() === 1, 'both of them, and what to do, with a drill for it', sheet);
    ok(/Your club came down about \d+ inches over the way it went back, and over the line up your shaft\./.test(sheet) && /only sit right against the line up your shaft when the phone’s straight behind your hands/.test(sheet), 'how far over, and that the phone has to stand right for it', sheet);
    await sizes(p, 'a sheet down the line');
    const name = (await drill.textContent()).replace(/^Drill: |\s→$/g, ''), at = await drill.getAttribute('data-drill');
    await drill.click();
    ok(await until(async () => !(await p.locator('#fv').count())) && await until(() => p.locator(`#drill-${at.replace(':', '-')}`).isVisible()) && (await text(p, `#drill-${at.replace(':', '-')} h4`)) === name, 'its button closes the tracker and opens the drill', [name, at]);
    ok((await saved(p)).sessions[0].n === second && (await saved(p)).sessions[0].rows.some((x) => x.id === 'plane' && x.good < x.of), 'and the session’s kept, his swing plane with the rest', await saved(p));
    const list = await p.evaluate(() => JSON.parse(localStorage.getItem('golfTracker.v3.u-gus.swings')).runs[0].list), last = list[list.length - 1];
    ok(list.length === second && list.every((x) => x.v === 'line' && x.lean && x.plane && x.ball === 1) && last.plane[2] > 3 && list[0].plane[2] < 3 && last.at - list[0].at > 5, 'every swing’s numbers with it, his club’s way down among them, and a ball seen to go from each', list);
    await p.done();
  },
  async 'kept as videos: somebody else’s, then his own'() {
    const p = await phone({ film: 'line', player: 'nate' }), g = G.make(MEN.line[0]), cam = CAMS.line(), runs = () => p.evaluate(() => (JSON.parse(localStorage.getItem('golfTracker.v3.u-nate.swings') || '{}').runs || []).length);
    p.on('dialog', (d) => d.accept());
    ok((await p.locator('#ltWho option').allTextContents()).join() === 'Me,Gus,Leo,Someone else' && await p.inputValue('#ltWho') === '' && /but for the videos you keep/.test(await text(p, '#ltSetup')), 'who’s swinging: him, to start with, or anybody he plays with');
    await p.selectOption('#ltWho', 'Gus');
    ok(await until(async () => await p.inputValue('#ltTall') === '72', 5000) && (await text(p, '#ltTallL')) === 'How tall is Gus?' && /These won’t count in your numbers/.test(await text(p, '#ltWhoH')), 'Gus: by Gus’s own height, and it won’t count as his', [await p.inputValue('#ltTall'), await text(p, '.lt-who')]);
    await act(p, 'lt-sound', 'off');
    await act(p, 'lt-go');
    ok(await swing(p, 1), 'Gus’s swing is seen', await p.spy('heard'));
    await hold(p);
    const r = await planeIn(p);
    await act(p, 'lt-more');
    await act(p, 'mv-keep');
    ok(/^Gus’s swing 1 ?Keeping it on this phone…$/.test(await text(p, '.fv-sheet')), 'a tap keeps it, and says so while it does', await text(p, '.fv-sheet'));
    ok(await until(() => p.locator('video.fv-made').count(), 40000), 'then it’s up, with the lines in it', await text(p, '.fv-sheet'));
    const v = await watch(p);
    ok(v.w === 720 && v.h === 1280 && v.long > 11 && v.long < 18 && v.plays && v.of === 'Gus’s swing, at real speed and then slowly, with lines on the body and the way the club went', 'the whole swing, twice, playing by itself', v);
    ok(v.first.down < 60 && v.last.down > 1500 && v.last.back > v.first.back + 1500, 'his club’s way back and down drawn in it by the end', [v.first, v.last]);
    ok(/It’s kept on this phone, under Your swing on video/.test(await text(p, '.fv-sheet')), 'and where it’s kept');
    const [file] = await Promise.all([p.waitForEvent('download'), act(p, 'mv-save')]), mp4 = fs.readFileSync(await file.path()), read = readFilm(mp4);
    ok(/^swing-\d{4}-\d\d-\d\d-1\.mp4$/.test(file.suggestedFilename()) && read && read.w === 720 && read.silent && read.times.length === Math.round(30 * v.long) && read.times.every((t, i) => near(t, i / 30, 0.001)), 'one to save: a video file, 30 pictures a second, with no sound', [file.suggestedFilename(), mp4.length, read && read.times.length]);
    if (OUT) fs.writeFileSync(path.join(OUT, 'swing.mp4'), mp4);
    await sizes(p, 'a swing’s video');
    await p.goBack();
    ok(await until(async () => !(await p.locator('.fv-sheet').count())) && !(await p.locator('video.fv-made').count()), 'Back shuts it');
    await act(p, 'lt-more');
    ok((await text(p, '[data-action="mv-keep"]')) === 'Watch the video', 'and it’s there to watch again');
    await p.goBack(); await act(p, 'fv-close');
    ok(await until(async () => /^Gus’s session/.test(await text(p, '.fv-sheet'))) && /These are Gus’s, so they aren’t added to yours\. One video is kept/.test(await text(p, '.fv-sheet')) && !(await p.locator('[data-action="mv-all"]').count()), 'what Gus’s session came to, with nothing left to keep', await text(p, '.fv-sheet'));
    await act(p, 'lt-done');
    await until(async () => !(await p.locator('#fv').count()));
    ok(!(await saved(p, 'nate')).sessions.length && !(await p.locator('.lt-past').count()) && await runs() === 0, 'none of it’s in his own numbers', await saved(p, 'nate'));
    let s = await store(p);
    ok(s.length === 1 && s[0].who === 'Gus' && s[0].player === 'u-nate' && s[0].live === 1 && s[0].view === 'down-the-line' && s[0].club && s[0].still && s[0].size > 1e5 && s[0].size < 4e6, 'but his video is on the phone, with his club’s way', s);
    ok(/^Gus’s swing 1/.test(await text(p, '.fv-item')) && /\d:\d\d [AP]M ?Down the line · /.test(await text(p, '.fv-item')) && !(await p.locator('.fv-avg').count()), 'in the list by his name, and left out of his average', await text(p, '#fvCard'));
    // his own: every one of them at the end
    await p.click('[data-action="lt-open"]');
    ok(await p.inputValue('#ltWho') === 'Gus' && await p.inputValue('#ltTall') === '72', 'the same day, it’s still Gus');
    await p.selectOption('#ltWho', '');
    ok((await text(p, '#ltTallL')) === 'How tall are you?' && await p.inputValue('#ltTall') === '', 'until he says it’s him');
    await act(p, 'lt-go');
    ok(await swing(p, 2, 40000), 'two of his own', await p.spy('heard'));
    await hold(p);
    await timed(p);
    const n = (await p.locator('.lt-strip button').count()) - 1;
    await act(p, 'fv-close');
    await until(() => p.locator('.fv-sheet').isVisible());
    ok(new RegExp(n === 2 ? '^Keep both videos$' : `^Keep all ${n} videos$`).test(await text(p, '[data-action="mv-all"]')) && /The videos go when you close this, unless you keep them/.test(await text(p, '#ltGo')), 'at the end, all of them at once', [n, await text(p, '#ltEnds'), await text(p, '#ltGo')]);
    await sizes(p, 'keep them all');
    await act(p, 'mv-all');
    ok(await until(async () => !(await p.locator('[data-action="mv-all"]').count()), 40000) && new RegExp(`${n} videos are kept`).test(await text(p, '#ltGo')), 'kept, and it says how many', await text(p, '#ltGo'));
    await act(p, 'lt-done');
    await until(async () => !(await p.locator('#fv').count()));
    s = await store(p);
    ok(s.length === n + 1 && s.filter((x) => !x.who).map((x) => x.n).sort().join() === Array.from({ length: n }, (_, i) => i + 1).join() && s.every((x) => x.size > 1e5) && await p.locator('.fv-item').count() === Math.min(4, n + 1), 'every one with its own number and its own video', s.map((x) => [x.who, x.n, x.size]));
    // a session that shouldn't count
    ok((await saved(p, 'nate')).sessions.length === 1 && await runs() === 1 && await p.locator('.lt-past li').count() === 1, 'and his own count');
    await p.click('[data-action="lt-forget"]');
    ok(await until(async () => !(await p.locator('.lt-past').count())) && !(await saved(p, 'nate')).sessions.length && await runs() === 0 && (await store(p)).length === n + 1, 'the bin takes that session out of his numbers, and leaves the videos', await saved(p, 'nate'));
    // another day
    await p.goto(`${BASE}?player=nate#tips`); await p.reload();
    if (!(await p.locator('#fvCard').count())) await p.click('[data-action="practice-view"][data-view="swing"]');
    await until(() => p.locator('.fv-item').count());
    if (await p.locator('[data-action="fv-all"]').count()) await p.click('[data-action="fv-all"]');
    await p.locator('.fv-item').last().click();
    ok(await until(() => p.locator('#fv.ready').count(), 9000) && (await text(p, '[data-action="fv-mode"][aria-pressed="true"]')) === 'Club' && await p.getAttribute('#fvPlay', 'aria-label') === 'Pause', 'opened again: it plays, slowly, with the lines on', [await text(p, '#fv'), await p.getAttribute('#fvPlay', 'aria-label')]);
    ok(await until(async () => { const k = await inks(p, '#fv .fv-over'); return k.back > 150 && k.down > 80; }, 14000), 'his club’s way back and down over it', await inks(p, '#fv .fv-over'));
    await act(p, 'fv-mode', 'time');
    ok(parseFloat(await text(p, '.fv-tempo strong')) === r.ratio, 'the tempo it was given', [await text(p, '.fv-tempo'), r.ratio]);
    const off = [];
    for (const [k, t] of [['top', g.top], ['hit', g.hit]]) { await act(p, 'fv-mom', k); await p.waitForTimeout(250); off.push(await moment(p, g, cam, t)); }
    ok(near(off[0], 0, 0.09) && near(off[1], 0, 0.04), 'and its moments are on the right pictures', off);
    await act(p, 'fv-close');
    await until(async () => !(await p.locator('#fv').count()));
    await p.done();
  },
  async 'its ball, read off a launch monitor by a computer'() {
    const p = await phone({ film: 'face', open: false }), him = MEN.face, mac = (await person(p.hub, 'gus')).acc, seen = (q) => p.locator(q).first().innerText({ timeout: 3000 }).then((x) => x.replace(/\s+/g, ' ').trim()).catch(() => ''), strip = () => seen('#ltPanel .lt-ball');
    const kept = () => p.evaluate(() => JSON.parse(localStorage.getItem('golfTracker.v3.u-gus.swings')).runs[0].list.map((k) => k.hit || null)), spoken = async () => (await p.spy('said')).slice(-2);
    // what the page on the computer puts in his account: what it's read so far, each with when
    const l = [], read = (on, i, carry, off, club = '7i') => { if (i) l.push({ i, at: Date.now(), r: { time: '14:07', club, carry_yds: carry, total_yds: carry + 8, offline_ft: off, ball_speed_mph: 98.6, launch_deg: 17.1, apex_ft: 71 } }); return mac.sendBalls(BALLS.pack(l, Date.now(), on)); };
    await read(false, 'early', 99, 0);
    await p.click('[data-action="lt-open"]');
    ok(/^Using a launch monitor\? On a computer signed in as you, open Practice, then With a launch monitor\./.test(await text(p, '#ltLm')), 'with nobody reading his launch monitor, it says how to have it read', await text(p, '#ltLm'));
    // a computer that starts once he's out there: it's looked for as he sets up, and not only after he's hit one
    let looks = 0;
    const ask = p.hub.ask;
    p.hub.ask = (url, headers, body) => { if (/batchGet/.test(url) && /file\/39/.test(body)) looks++; return ask(url, headers, body); };
    await read(true);
    await p.evaluate(() => window.spy.later(21000));
    await act(p, 'lt-go');
    ok(await until(() => looks > 0, 20000) && !(await p.evaluate(() => localStorage.getItem('golfTracker.v3.u-gus.swings'))), 'and looks again as he sets up, before he’s swung', [looks, await text(p, '#ltPanel')]);
    await act(p, 'fv-close');
    await until(async () => !(await p.locator('#fv').count()));
    await p.click('[data-action="lt-open"]');
    ok(await until(async () => /^Your launch monitor’s being read\. Each ball’s numbers come up here/.test(await text(p, '#ltLm'))), 'and when a computer’s reading it, that it is', await text(p, '#ltLm'));
    await act(p, 'lt-sound', 'voice');
    await act(p, 'lt-go');
    ok(await swing(p, 1), 'his first swing is seen', await p.spy('heard'));
    let up = Date.now();
    await hold(p);
    const r = await timed(p);
    ok((await strip()) === 'Waiting for its ball' && !(await kept())[0], 'there’s a place for its ball, and the one he hit before he started isn’t it', [await strip(), await kept()]);
    await read(true, 'one', 131.4, 54.6);
    ok(await until(async () => (await strip()) === '7 iron 131 yds 18 right', 9000), 'then its ball’s there, over its tempo', await strip());
    ok((await spoken()).join('|') === 'Body looks good.|131 yards, 18 right.', 'and said, after the swing', await p.spy('said'));
    await sizes(p, 'a swing and its ball');
    await act(p, 'lt-more');
    ok(/^7 iron 131 yds 18 right 4 of 6 good It finished 18 yds right of the line\. Carry 131 yds Long Aim: 105–117 yds Total 139 yds Long Aim: 107–123 yds Side 18 yds right Right Aim: within 10 yds Ball speed 98\.6 mph Pure Aim: \d+\+ mph Launch angle 17\.1° A bit low Aim: 19–23° Height 71 ft Good Aim: about \d+ ft Not this swing’s ball$/.test(await seen('.fv-sheet .lt-hit')), 'its sheet has all its numbers, and which were good', await seen('.fv-sheet .lt-hit'));
    await sizes(p, 'a swing’s sheet, with its ball');
    await act(p, 'mv-keep');
    ok(await until(() => p.locator('video.fv-made').count(), 40000), 'its video’s kept', await text(p, '.fv-sheet'));
    const v = await watch(p);
    ok(v.last.ball > v.first.ball + 15000, 'with the ball’s numbers in it once he’s hit it, and not before', [v.first, v.last]);
    await p.goBack();
    let s = await store(p);
    ok(JSON.stringify([s.map((x) => x.ball), await kept()]) === JSON.stringify([[['7i', 131.4]], [{ t: '14:07', c: '7i', y: 131.4, o: 54.6, s: 98.6 }]]), 'kept with it, and with the swing’s own numbers', [s, await kept()]);
    await act(p, 'lt-live');
    ok((await seen('.lt-tab.last')) === 'Last: 131 yds, 18 right' && /^Last swing, number 1: .*\. 7 iron · 131 yds · 18 right$/.test(await p.getAttribute('.lt-tab.last', 'aria-label')), 'back at the camera, the last swing goes by its ball', await p.getAttribute('.lt-tab.last', 'aria-label'));
    await sizes(p, 'the last swing by its ball');
    // the second's is there before its own numbers are
    await letGo(p, 'face', up);
    ok(await until(async () => /Reading your swing\./.test(await text(p, '#ltPanel')), 20000), 'his second swing is seen', await p.spy('heard'));
    await p.waitForTimeout(700);
    await read(true, 'two', 84.6, -4, 'PW');
    await hold(p);
    await swing(p, 2);
    await timed(p);
    ok(await until(async () => (await strip()) === 'Pitching wedge 85 yds 1 left', 9000) && (await kept())[1].c === 'PW', 'a ball that’s quick waits for its swing', [await strip(), await kept()]);
    await act(p, 'lt-more'); await act(p, 'lt-noball');
    ok(!(await p.locator('.fv-sheet .lt-hit').count()) && (await strip()) === 'No ball on this one' && (await kept()).map((x) => !!x).join() === 'true,false', 'and comes off again when he says it isn’t that swing’s', [await strip(), await kept()]);
    await p.goBack();
    // then only practice swings: with nothing from three of them, it stops waiting
    await p.evaluate(() => document.querySelector('#ltVideo').play());
    const nones = [];
    for (let n = 3; n < 6; n++) {
      await swing(p, n, 30000);
      if (n === 5) await hold(p);
      await p.evaluate(() => window.spy.later(26000));
      await until(async () => (await strip()) !== 'Waiting for its ball', 5000);
      nones.push(await strip());
    }
    ok(nones.join('|') === 'No ball on this one|No ball on this one|', 'three in a row with no ball, and it’s no longer waited for', nones);
    await act(p, 'fv-close');
    ok(await until(async () => /1 of your [56] swings has its ball’s numbers\. The balls go in your sessions by themselves, from the page that reads them\./.test(await text(p, '.fv-sheet'))), 'at the end, how many have one, and where the balls go', await text(p, '.fv-sheet'));
    await act(p, 'lt-done');
    await until(async () => !(await p.locator('#fv').count()));
    ok(/7 iron.*131\.4 carry, 18 yds R/.test(await text(p, '.fv-item')), 'its video’s in the list by its club and its ball', await text(p, '.fv-item'));
    await p.click('#fold-sw-balls>summary'); await p.click('[data-more="sb-l"]>summary');
    ok(/The balls from .* aren’t in your sessions yet\. The page that read them puts them there as soon as it’s online, and then they count here too\./.test(await text(p, '#fold-sw-balls .fold-body')) && /7i, 131 yds, 18 right/.test(await text(p, '.sb-list li:last-child')) && (await p.locator('.sb-list .none').allTextContents()).every((x) => x === 'No ball'), 'and every swing has its ball, or none, with nothing to line up', await text(p, '#fold-sw-balls .fold-body'));
    await p.done();
  },
  async 'his best one and his worst, side by side'() {
    // (only his last two keep their pictures on this phone, so his first two have to be kept for being his best and his worst)
    const p = await phone({ film: 'face', open: false, clips: 2 }), mac = (await person(p.hub, 'gus')).acc, seen = (q) => p.locator(q).first().innerText({ timeout: 3000 }).then((x) => x.replace(/\s+/g, ' ').trim()).catch(() => '');
    const l = [], read = (club, carry, off, more) => { l.push(Object.assign({ i: 'b' + l.length, at: Date.now(), r: { time: '14:07', club, carry_yds: carry, total_yds: carry + 8, offline_ft: off, ball_speed_mph: carry * 0.75 } }, more)); return mac.sendBalls(BALLS.pack(l, Date.now(), true)); };
    await read('7i', 90, 0);
    await p.click('[data-action="lt-open"]');
    ok(await until(async () => /^Your launch monitor’s being read\. .* your best swing and your worst play side by side\.$/.test(await text(p, '#ltLm'))), 'with his launch monitor being read, it says what’s there when he finishes', await text(p, '#ltLm'));
    await act(p, 'lt-go');
    // his first's the best, the second (with his hips left behind him) the worst, the third's somebody else's, and then two with a wedge
    for (const [n, club, carry, off, more] of [[1, '7i', 131.4, -3], [2, '7i', 84.2, 72], [3, '7i', 140, 0, { who: 'u-nate', name: 'Nate' }], [4, 'PW', 61, -36]]) {
      ok(await swing(p, n, 30000), 'his swings are seen, one after another', [n, await p.spy('heard')]);
      await read(club, carry, off, more);
      ok(await until(async () => /yds/.test(await seen('#ltPanel .lt-ball')), 6000), 'each with its ball', [n, await seen('#ltPanel .lt-ball')]);
    }
    await swing(p, 5, 30000);
    const up = Date.now();
    await hold(p);
    await timed(p);
    // (the strip's buttons go the newest first, after the camera's own)
    const pick = (n) => p.click(`.lt-strip [data-action="lt-swing"][data-n="${n}"]`);
    await pick(1);
    ok(await until(async () => !/keep their pictures/.test(await text(p, '#ltTag')) && (await look(p, '#ltShow'))[0].shades > 40, 3000), 'his first swing still has its pictures, for being his best', await text(p, '#ltTag'));
    await pick(3);
    ok((await text(p, '#ltTag')) === 'Only your last 2 swings, and your best and worst, keep their pictures', 'and one that’s neither has let them go', await text(p, '#ltTag'));
    await act(p, 'fv-close');
    await until(() => p.locator('.fv-sheet').isVisible());
    const sides = async () => [await seen('#ltTwoP figure:nth-child(1) figcaption'), await seen('#ltTwoP figure:nth-child(2) figcaption')].join(' | '), two = (q) => p.locator('#ltTwo ' + q);
    ok((await seen('#ltTwo h3')) === 'Best and worst: 7 iron' && (await sides()) === 'Best 131 yds 1 left Swing 1 | Worst 84 yds 24 right Swing 2', 'when he finishes: his best and his worst, each with its ball', [await seen('#ltTwo h3'), await sides()]);
    const why = await two('.lt-two-d li').allInnerTexts();
    ok(why.length && why.length < 4 && /hips/.test(why[0]) && why.some((x) => /hips were about \d inches farther from the target/.test(x)), 'and what was different on the worst: his hips, which it was', why);
    ok(!(await two('.chip').count()) && /The other one was Nate’s, so it isn’t in these\./.test(await text(p, '.fv-sheet')) && /3 of your 4 swings have their ball’s numbers/.test(await text(p, '#ltHits')), 'nothing of somebody else’s in it, and no second club yet', await text(p, '.fv-sheet'));
    // both play, in step
    const pics = () => p.evaluate(() => Array.from(document.querySelectorAll('#ltTwoP canvas'), (c) => { const a = document.createElement('canvas'), x = a.getContext('2d'); a.width = 31; a.height = 50; x.drawImage(c, 0, 0, 31, 50); return Array.from(x.getImageData(0, 0, 31, 50).data); })), gap = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
    const moved = async (ms) => { const a = await pics(); await p.waitForTimeout(ms); const b = await pics(); return [gap(a[0], b[0]) > 0.02, gap(a[1], b[1]) > 0.02]; };
    ok(await until(async () => (await moved(250)).join() === 'true,true', 4000), 'both play, over and over');
    const lines = {};
    for (const k of ['Address', 'Top', 'Impact', 'Finish']) {
      await act(p, 'lt-two-at', k);
      await p.waitForTimeout(350);
      lines[k] = [await inks(p, '#ltTwoP canvas', 0), await inks(p, '#ltTwoP canvas', 1)];
      ok((await two('[aria-pressed="true"]').allInnerTexts()).join() === k && (await moved(250)).join() === 'false,false', 'a tap takes both to ' + k + ', and they stay there', await two('[aria-pressed="true"]').allInnerTexts());
    }
    // (his second swing goes back quicker than his first: if the two weren't in step, its club would be well on its way down at the top)
    ok([0, 1].every((i) => lines.Address[i].back < 60 && lines.Top[i].back > 250 && lines.Top[i].down < 70 && lines.Impact[i].down > 200 && lines.Finish[i].down >= lines.Impact[i].down), 'and each time they’re at the same moment, by their clubs’ lines', lines);
    const box = await two('canvas').first().boundingBox();
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    ok(await until(async () => (await moved(250)).join() === 'true,true', 3000) && await p.getAttribute('[data-action="lt-two-play"]', 'aria-label') === 'Stop them', 'a tap on either plays them again');
    await act(p, 'lt-two-at', 'Top');
    // a ball that's been a while on its way
    await read('PW', 88, 3, { at: up + 1000 });
    ok(await until(async () => (await two('.chip').allInnerTexts()).join() === 'PW,7i', 9000) && /^All of your 4 swings have their ball’s numbers\./.test(await text(p, '#ltHits')), 'his last one’s ball comes late, and the wedge is there too', [await two('.chip').allInnerTexts(), await text(p, '#ltHits')]);
    ok((await two('[aria-pressed="true"]').allInnerTexts()).join() === '7i,Top' && (await seen('#ltTwo h3')) === 'Best and worst: 7 iron', 'but he’s still where he was', await two('[aria-pressed="true"]').allInnerTexts());
    await sizes(p, 'his best and his worst');
    await act(p, 'lt-two', 'PW|face');
    ok((await seen('#ltTwo h3')) === 'Best and worst: pitching wedge' && (await sides()) === 'Best 88 yds 1 right Swing 5 | Worst 61 yds 12 left Swing 4', 'a club at a time', [await seen('#ltTwo h3'), await sides()]);
    await act(p, 'lt-two', '7i|face');
    await p.click('#ltTwo summary');
    ok(/^Best Worst Carry 131 yds 84 yds Total 139 yds 92 yds Side 1 yd left 24 yds right /.test(await seen('#ltTwo table')) && /Tempo \d\.\d to 1 \d\.\d to 1/.test(await seen('#ltTwo table')) && /Hips at impact \d″ forward \d″ behind/.test(await seen('#ltTwo table')), 'with all their numbers under it', await seen('#ltTwo table'));
    await sizes(p, 'his best and his worst, and all their numbers');
    // either of them, by itself
    await p.click('#ltTwoP figure:nth-child(1) [data-action="lt-swing"]');
    ok(!(await p.locator('.fv-sheet').count()) && (await result(p)).n === '1' && await p.locator('#ltShow').isVisible(), 'a tap on its number shows that swing', await result(p));
    await act(p, 'fv-close');
    await until(() => p.locator('.fv-sheet').isVisible());
    // kept, just the two
    ok((await text(p, '#ltTwoKeep button')) === 'Keep these two videos' && (await text(p, '#ltEnds [data-action="mv-all"]')) === 'Keep 4 videos', 'the two can be kept without the rest', await text(p, '#ltEnds'));
    await p.click('#ltTwoKeep button');
    ok(await until(async () => /^Both videos are kept, under Your swing on video\.$/.test(await text(p, '#ltTwoKeep')), 40000) && (await text(p, '#ltEnds [data-action="mv-all"]')) === 'Keep the other 2 videos', 'and then there’s only the rest to keep', [await text(p, '#ltTwoKeep'), await text(p, '#ltEnds')]);
    ok(JSON.stringify((await store(p)).map((x) => [x.n, x.ball]).sort()) === '[[1,["7i",131.4]],[2,["7i",84.2]]]', 'those two, with their balls', await store(p));
    await act(p, 'lt-done');
    await until(async () => !(await p.locator('#fv').count()));
    await p.done();
  },
  async 'back to the camera by itself, and a look at the last swing'() {
    const p = await phone({ film: 'face', cams: 2, talk: 2000 }), up = () => p.locator('#ltShow').isVisible(), top = () => text(p, '#ltTitle'), counts = (ms) => until(async () => /^Live in \d+Tap to stay$/.test(await top()), ms), run = (k) => p.evaluate((x) => window.spy.run(x), k);
    await act(p, 'lt-sound', 'voice');
    await act(p, 'lt-go');
    ok(await says(p, 'Swing', 9000), 'he’s set up', await p.spy('heard'));
    await take(p);
    ok(await swing(p, 1), 'his first swing is seen', await p.spy('heard'));
    // he walks off without touching anything, and there's nobody in the picture
    await show(p, 'nobody');
    await timed(p);
    ok((await top()) === 'Swing tracker' && await counts(5000), 'once it’s been read out, it says how long until it’s back to the camera', await p.spy('tops'));
    await sizes(p, 'counting down');
    ok(await until(async () => !(await up()), 12000) && await says(p, 'Step in', 1500), 'then it’s the camera again, though nobody’s there to be seen', [await top(), await p.spy('heard')]);
    const tops = await p.spy('tops'), told = (await p.spy('heard')).find((x) => /^\d\.\d$/.test(x.words)), one = tops.findIndex((x) => /^Live/.test(x.words)), count = tops.slice(one, one + 11);
    ok(near(count[0].t - told.t, 2, 0.6) && near(count[10].t - count[0].t, 10, 0.6), 'ten seconds, from when the voice is done', tops);
    ok(count.map((x) => parseInt(x.words.slice(8), 10) || x.words).join() === '10,9,8,7,6,5,4,3,2,1,Swing tracker', 'a second at a time', count);
    // somebody goes to the phone to look at it
    ok(/^Last swing: \d\.\d to 1$/.test(await text(p, '.lt-strip button')) && await p.locator('.lt-strip button').count() === 1, 'his last swing is there to look at, by its tempo', await text(p, '.lt-strip'));
    await sizes(p, 'after a swing');
    await p.click('.lt-tab.last');
    ok(await up() && (await result(p)).n === '1' && (await top()) === 'Swing tracker', 'a tap shows it', [await result(p), await top()]);
    await run(20);
    await p.waitForTimeout(2000);
    ok(await up() && (await top()) === 'Swing tracker', 'and it stays, a long way past ten seconds', await p.spy('tops'));
    ok(await counts(4000), 'until it’s been left alone for a minute');
    await run(1);
    await p.click('#ltShow');
    ok((await top()) === 'Swing tracker' && await up(), 'and a tap stops that too', await top());
    await act(p, 'lt-more');
    await run(25);
    await p.waitForTimeout(3300);
    ok(await p.locator('.fv-sheet').count() === 1, 'reading about it, there’s longer', await p.spy('tops'));
    ok(await until(async () => !(await p.locator('.fv-sheet').count()), 5000) && await until(async () => !(await up()), 3000), 'but it’s never left there for good', [await top(), await up()]);
    await run(1);
    // it doesn't go while he's looking, though somebody's set up in front of the camera
    await show(p, 'him');
    ok(await says(p, 'Swing', 6000), 'somebody else, say, is set up for the next one', await p.spy('heard'));
    await p.click('.lt-tab.last');
    await run(2);
    await p.waitForTimeout(3500);
    ok(await up(), 'and whoever’s looking at the last one can go on looking', await p.spy('heard'));
    await run(1);
    // his next swing takes over, whatever's on the screen (and on this phone, the voice never says when it's done)
    await show(p, 'camera');
    await p.evaluate(() => { window.spy.talk = 0; });
    ok(await swing(p, 2, 30000), 'the next swing goes up in its place', (await p.spy('heard')).slice(-6));
    await show(p, 'nobody');
    await timed(p);
    const from = Date.now();
    ok((await p.spy('said')).filter((x) => /Body looks|Hips hung back/.test(x)).length === 2 && await counts(9000) && near(Date.now() - from, 4700, 1500), 'it’s read out, and a phone that never says it’s finished doesn’t hold it up', [Date.now() - from, await p.spy('said')]);
    await act(p, 'fv-close');
    await until(() => p.locator('.fv-sheet').isVisible());
    await run(25);
    await p.waitForTimeout(700);
    ok(/^Your session/.test(await text(p, '.fv-sheet')) && await up(), 'and it leaves what the session came to where it is', await text(p, '.fv-sheet'));
    await act(p, 'lt-done');
    await until(async () => !(await p.locator('#fv').count()));
    await p.done();
  },
  async 'a beat to swing to, once he turns it on'() {
    const p = await phone({ film: 'beat', talk: 300 }), on = (name) => p.getAttribute(`#ltSetup [data-action="${name}"][aria-pressed="true"]`, 'data-v');
    // the beat's own notes, a time through at a time: when it began, how many of its five were heard, and the gaps between them
    const goes = async () => { const l = (await p.spy('notes')).filter((n) => ![660, 880].includes(n.hz)), out = []; for (let i = 0; i < l.length; i += 5) { const g = l.slice(i, i + 5); out.push({ at: g[0].at, on: g[0].on, hz: g.map((n) => n.hz), heard: g.filter((n) => !n.cut || n.cut > n.at).length, gaps: g.slice(1).map((n, k) => n.on - g[k].on) }); } return out; };
    const like = (g, back, down) => g && g.hz.length === 5 && g.hz[0] === g.hz[1] && g.hz[2] < g.hz[3] && g.hz[3] < g.hz[4] && [back, back, back, down].every((x, i) => near(g.gaps[i], x, 0.001));
    const times = () => text(p, '.lt-num small'), said = () => p.spy('said').then((l) => l.filter((x) => /Body looks/.test(x)));
    ok(await on('lt-beat') === 'off' && /Notes that say when to start back, when to be at the top and when to hit it\./.test(await text(p, '#ltBeatF')) && !(await p.locator('#ltNotes').count()), 'it’s off until he turns it on', await text(p, '#ltBeatF'));
    await act(p, 'lt-beat', 'on');
    let g = await goes();
    ok(g.length === 1 && like(g[0], 0.8, 8 / 30) && await on('lt-pace') === '24/8', 'turned on, it plays once: two ticks, then low, middle and high, three to one', g);
    ok(/It starts once you’re set, and goes round until you swing\./.test(await text(p, '#ltBeatF')) && (await p.locator('#ltNotes text').allTextContents()).join() === 'Two ticks,Start back,Top,Hit' && (await p.locator('[data-action="lt-pace"]').allTextContents()).join() === '0.8 s,0.9 s,1.1 s,1.2 s', 'with what each note’s for, and how long a swing it’s for', await text(p, '#ltBeatF'));
    await act(p, 'lt-pace', '27/9');
    g = await goes();
    ok(g.length === 2 && g[0].heard < 5 && like(g[1], 0.9, 0.3), 'a slower one plays in its place', g);
    await p.locator('#ltNotes').scrollIntoViewIfNeeded();
    await sizes(p, 'the beat turned on');
    await act(p, 'lt-sound', 'off');
    ok(await on('lt-beat') === 'off' && !(await p.locator('#ltNotes').count()), 'with the sound off there’s none');
    await act(p, 'lt-beat', 'on');
    ok(await on('lt-sound') === 'beeps' && await on('lt-pace') === '27/9' && (await goes()).length === 3, 'and turning it on turns the sound on too, at the pace he picked', await goes());
    await act(p, 'lt-sound', 'voice');
    ok((await goes())[2].heard < 5 && await on('lt-beat') === 'on', 'the voice and the beat together');
    // on a small phone, what each note's for is up where he can see it as they play
    await p.setViewportSize({ width: 320, height: 568 });
    await act(p, 'lt-beat', 'off');
    await p.evaluate(() => { const box = document.querySelector('#ltSetup'), b = document.querySelector('[data-action="lt-beat"]'); box.scrollTop += b.getBoundingClientRect().bottom - document.querySelector('.lt-go').getBoundingClientRect().top + 4; });
    await act(p, 'lt-beat', 'on');
    ok(await until(() => p.evaluate(() => { const at = (s) => document.querySelector(s).getBoundingClientRect(); return at('#ltBeatL').top >= at('#ltSetup').top - 1 && at('#ltNotes').bottom <= at('.lt-go').top; }), 3000), 'with the picture of its notes in view, above the button', await p.evaluate(() => ['#ltSetup', '#ltBeatL', '#ltNotes', '.lt-go'].map((s) => [s, document.querySelector(s).getBoundingClientRect().top, document.querySelector(s).getBoundingClientRect().bottom])));
    await p.setViewportSize({ width: 390, height: 844 });
    const before = (await goes()).length;
    await act(p, 'lt-go');
    // his first: it's been round once before he goes
    ok(await until(async () => /^Swing ?Start back on the low note\.$/.test(await text(p, '.lt-cue')), 15000), 'once he’s set, it says what to go on', await text(p, '#ltPanel'));
    const set = await p.evaluate(() => performance.now() / 1000);
    await take(p);
    ok(await text(p, '.lt-beat') === 'Beat on' && await p.getAttribute('.lt-beat', 'aria-pressed') === 'true', 'with its switch under the picture');
    await snap(p, 'beat-ready');
    ok(await swing(p, 1, 30000), 'his first swing is seen', await p.spy('heard'));
    let r = await timed(p);
    g = (await goes()).slice(before);
    ok(g.length === 1 && g[0].heard === 5 && like(g[0], 0.9, 0.3) && near(g[0].at - set, 0.95, 0.45), 'it went round once, a second after he was set, and not again once he’d gone', [set, g]);
    ok(/ downOn the beat$/.test(await times()) && r.says === 'All good' && (await said()).join() === 'On the beat. Body looks good.', 'he’s told he was on it, and out loud', [r, await times(), await said()]);
    // his second is quick
    ok(await swing(p, 2, 30000), 'his second swing is seen', await p.spy('heard'));
    r = await timed(p);
    ok(/ downBeat: 0\.[2-5] s quick$/.test(await times()) && r.says === 'All good' && (await said())[1] === 'Quicker than the beat. Body looks good.', 'he was quicker than it, which is never a fault', [r, await times(), await said()]);
    // his third doesn't wait for it
    let many = (await goes()).length;
    ok(await swing(p, 3, 30000), 'his third swing is seen', await p.spy('heard'));
    await show(p, 'nobody');
    r = await timed(p);
    g = (await goes()).slice(many);
    ok(g.every((x) => x.heard < 3) && / down$/.test(await times()) && (await said())[2] === 'Body looks good.', 'he went before the low note, so it stopped, and nothing’s said of it', [await times(), await said(), g.map((x) => x.heard), set, g]);
    await p.click('.lt-strip [data-n="2"]');
    await sizes(p, 'a swing to the beat');
    await act(p, 'lt-more');
    ok(/0\.[2-5] s quicker than the beat: 0\.[789]\d s from start to hit, and it’s 1\.20\./.test(await text(p, '.fv-sheet')), 'and how long he took', await text(p, '.fv-sheet'));
    await p.goBack();
    await act(p, 'lt-live');
    // round and round while he stands there, then off and on again with the switch under the picture
    many = (await goes()).length;
    await show(p, 'him');
    ok(await until(async () => (await goes()).length === many + 2, 14000), 'while he’s set it goes round', [many, await goes()]);
    g = (await goes()).slice(many);
    ok(near(g[1].on - g[0].on, 5.4, 0.001) && g[0].heard === 5, 'each time through on the beat of the one before', g);
    await p.click('.lt-beat');
    ok(await text(p, '.lt-beat') === 'Beat off' && (await goes())[many + 1].heard < 5 && (await saved(p)).beat === false, 'the switch stops it there and then', [await goes(), await saved(p)]);
    ok(await until(async () => /Whenever you’re ready\.$/.test(await text(p, '.lt-cue')), 5000), 'then it’s as it ever was', await text(p, '#ltPanel'));
    await p.waitForTimeout(1300);
    ok((await goes()).length === many + 2, 'with no beat', await goes());
    await sizes(p, 'the beat turned off');
    await p.click('.lt-beat');
    ok((await goes()).length === many + 3 && await text(p, '.lt-beat') === 'Beat on', 'and on again, to hear');
    // what the session came to, and what's kept
    await act(p, 'fv-close');
    await p.waitForSelector('.fv-sheet');
    ok(/On the beat ?1 of 2/.test(await text(p, '.fv-sheet')), 'how many were on it, at the end', await text(p, '.fv-sheet'));
    await act(p, 'lt-done');
    await until(async () => !(await p.locator('#fv').count()));
    const k = await saved(p), list = await p.evaluate(() => JSON.parse(localStorage.getItem('golfTracker.v3.u-gus.swings')).runs[0].list);
    ok(k.beat === true && k.pace === '27/9' && k.sessions[0].n === 3 && !/beat/i.test(JSON.stringify([k.sessions, list])), 'only that it’s on and its pace are kept, and nothing of it with his swings', [k, list]);
    await p.click('[data-action="lt-open"]');
    ok(await on('lt-beat') === 'on' && await on('lt-pace') === '27/9' && /Your own swings mostly take about 1\.[12] s\./.test(await text(p, '#ltBeatF')), 'the next time it’s as he left it, and knows how long his own take', await text(p, '#ltBeatF'));
    await p.done();
  },
  async 'a computer’s camera, a left-hander, on a phone whose workers can’t draw'() {
    // (an iPhone before iOS 17: the tracker runs in the page. And with less motion asked for, and no way to make a video)
    const p = await phone({ film: 'wide', player: 'leo', width: 1280, height: 800, noDraw: true, noFilm: true, motion: 'reduce' }), him = MEN.wide[0];
    ok(await p.inputValue('#ltTall') === '62', 'Leo’s height is his own', await p.inputValue('#ltTall'));
    await p.selectOption('#ltTall', '63');
    await act(p, 'lt-sound', 'off');
    await act(p, 'lt-go');
    ok(await says(p, 'Swing', 15000), 'it still sees him set up', await p.spy('heard'));
    ok(await swing(p, 1, 28000) && p.workers().length === 0, 'and his swing, with no worker, the club’s as well', [await p.spy('heard'), p.workers().length]);
    const r = await result(p), is = him.back / him.down;
    ok(near(r.ratio, is, 0.3 * is) && r.says === 'All good' && (r.of['Hips at impact'] || [])[0] === 'good', 'a left-hander’s good swing, timed about right', r);
    ok(!(await p.spy('heard')).some((x) => x.words === 'Timing it…'), 'and with no looking for his club, nothing to wait for', await p.spy('heard'));
    ok(/Impact$/.test(await text(p, '#ltTag')) && !(await p.spy('beeps')).length, 'with less motion asked for, its replay waits at impact; with sound off, no beeps', [await text(p, '#ltTag'), await p.spy('beeps')]);
    await p.waitForTimeout(300);
    ok(/Impact$/.test(await text(p, '#ltTag')), 'and stays there');
    await p.keyboard.press('Space');
    ok(await until(async () => !/Impact$/.test(await text(p, '#ltTag')), 4000), 'the space bar plays it', await text(p, '#ltTag'));
    await snap(p, 'computer');
    await p.keyboard.press('Escape');
    ok(await until(async () => /^Your session/.test(await text(p, '.fv-sheet'))), 'Escape says what the session came to');
    ok(!(await p.locator('[data-action^="mv-"]').count()) && /The pictures go when you close it\./.test(await text(p, '.fv-sheet')) && /No picture is kept\./.test(await text(p, '#ltCard')), 'with no videos to keep, it doesn’t offer to', await text(p, '.fv-sheet'));
    await act(p, 'lt-done');
    ok(await until(async () => !(await p.locator('#fv').count())) && (await saved(p, 'leo')).tall === 63 && !(await saved(p, 'gus')).sessions, 'Done closes it, and it’s kept as his, height and all', await saved(p, 'leo'));
    await p.click('[data-action="lt-open"]');
    ok(await p.inputValue('#ltTall') === '63', 'the height he picked is there next time');
    await p.done();
  },
  async 'a camera that’s refused, busy, missing, taken away, out of sight, or watching nobody'() {
    const p = await phone({ player: 'nate', cams: 2, no: ['NotAllowedError', 'NotReadableError', 'NotFoundError'] });
    ok(await p.inputValue('#ltTall') === '', 'nobody’s told it Nate’s height', await p.inputValue('#ltTall'));
    await act(p, 'lt-go');
    for (const [words, how] of [['Camera’s off', /allow the camera/], ['Camera’s busy', /Close that/], ['No camera', /no camera here/]]) {
      ok(await says(p, words) && how.test(await text(p, '#ltPanel .lt-cue span')), `${words}, and what to do about it`, await text(p, '#ltPanel'));
      if (words === 'Camera’s off') await sizes(p, 'no camera');
      await act(p, 'lt-again', 'cam');
    }
    ok(await says(p, 'Step in', 12000), 'then it’s let in, with nobody there yet', await text(p, '#ltPanel'));
    await sizes(p, 'nobody there');
    const streams = () => p.evaluate(() => window.spy.streams.map((s) => s.getVideoTracks()[0].readyState));
    ok(await p.evaluate(() => { const v = window.spy.asks[3].video; return v.facingMode === 'user' && window.spy.asks[3].audio === false && document.querySelector('#ltVideo').classList.contains('flip'); }), 'the camera on the screen’s side, seen as in a mirror, and never the microphone');
    // the other one
    await act(p, 'lt-flip');
    ok(await until(async () => (await streams()).join() === 'ended,live') && await p.evaluate(() => window.spy.asks[4].video.facingMode === 'environment' && !document.querySelector('#ltVideo').classList.contains('flip')) && (await saved(p, 'nate')).cam === 'environment', 'the back camera, not mirrored, and remembered', await streams());
    // out of sight and back
    await p.evaluate(() => window.spy.hide(true));
    ok((await streams()).every((s) => s === 'ended'), 'out of sight, the camera’s off', await streams());
    await p.evaluate(() => window.spy.hide(false));
    ok(await until(async () => (await streams()).join() === 'ended,ended,live') && await says(p, 'Step in', 8000), 'and back on again', await streams());
    // unplugged
    await p.evaluate(() => { const t = window.spy.streams[2].getVideoTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); });
    ok(await says(p, 'Camera stopped'), 'taken away, it says so', await text(p, '#ltPanel'));
    await act(p, 'lt-again', 'cam');
    ok(await says(p, 'Step in', 8000), 'and starts again');
    // left running
    await p.evaluate(() => { window.spy.skip = 241000; });
    ok(await says(p, 'Still there?') && (await streams()).every((s) => s === 'ended') && await p.spy('awake') === 0, 'four minutes with nobody there: the camera’s off, and the screen can sleep', [await text(p, '#ltPanel'), await streams(), await p.spy('awake')]);
    await act(p, 'lt-again', 'cam');
    ok(await says(p, 'Step in', 8000) && await p.spy('awake') === 1, 'until he starts it again', [await big(p), await p.spy('awake')]);
    await act(p, 'fv-close');
    ok(await until(async () => !(await p.locator('#fv').count())) && !(await saved(p, 'nate')).sessions.length && !(await p.locator('.lt-past').count()), 'with no swings, it just closes, and there’s nothing to keep');
    await p.done();
  },
  async 'no signal, then a slow one, and nothing goes out'() {
    const p = await phone({ files: 'lost', iphone: 'home', no: ['NotAllowedError'] });
    ok(/off silent to hear it/.test(await text(p, '#ltSoundH')), 'on an iPhone, it says silent mode keeps it quiet', await text(p, '#ltSoundH'));
    await act(p, 'lt-go');
    ok(await says(p, 'Camera’s off') && /open it again, then tap Allow/.test(await text(p, '#ltPanel')), 'refused on the home screen, where there’s no address bar: how to be asked again', await text(p, '#ltPanel'));
    await act(p, 'lt-again', 'cam');
    ok(await says(p, 'No signal') && /Check your signal/.test(await text(p, '#ltPanel')), 'its files don’t come: it says so', await text(p, '#ltPanel'));
    await sizes(p, 'no signal');
    p.is.files = 'cut';
    await act(p, 'lt-again', 'eng');
    ok(await until(async () => (await p.spy('heard')).filter((x) => x.words === 'No signal').length === 2), 'cut off halfway: the same', await p.spy('heard'));
    p.is.files = 'slow';
    const seen = new Set();
    await act(p, 'lt-again', 'eng');
    ok(await until(async () => { const n = /(\d+)% in/.exec(await text(p, '#ltPanel')); if (n) seen.add(+n[1]); return (await big(p)) === 'Step in'; }, 12000) && seen.size > 4 && Math.max(...seen) > 60, 'a slow one says how far along it is', [...seen]);
    // the tracker's way out is shut once it's in
    p.is.files = '';
    const w = p.workers().find((x) => /tracker/.test(x.url())), open = async () => { const no = []; for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'BroadcastChannel', 'importScripts', 'indexedDB', 'caches', 'Worker']) if (typeof self[k] !== 'undefined') no.push(k); return no; }, shut = [await w.evaluate(open), await club(p).evaluate(open)];
    ok(p.workers().length === 2 && !shut.flat().length, 'the tracker has no way left to send anything, and neither has what looks for his club', shut);
    const from = Date.now(); await p.waitForTimeout(1500);
    ok(!p.asked(from).some((x) => /mediapipe|tracker|shaft/.test(x.url)), 'and asks for nothing more while it watches', p.asked(from));
    ok(await p.evaluate(() => document.querySelector('#ltWait').hidden && document.querySelector('#ltVideo').videoWidth > 0), 'the camera’s on all the while');
    await act(p, 'fv-close');
    await until(async () => !(await p.locator('#fv').count()));
    await p.done();
  }
};

const films = {}, LONG = 'back to the camera by itself, and a look at the last swing'; // (goes first)
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'track-check-')), only = process.env.ONLY, names = Object.keys(CHECKS).filter((n) => !only || n.includes(only)), took = {};
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  await new Promise((yes, no) => { site.on('error', no); site.listen(PORT, yes); });
  try {
    // the films, one after another, each with every CPU; what needs none starts meanwhile
    const run = async (n) => { const t0 = Date.now(), was = bad; try { await CHECKS[n](); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')} ${(/track-check\.js:\d+/.exec(e.stack.split('\n').filter((l) => /CHECKS|Object\./.test(l)).join()) || [''])[0]}`); } took[n] = Date.now() - t0; console.log(`${bad > was ? '✗' : '✓'} ${n} (${(took[n] / 1000).toFixed(1)} s)`); };
    let last = Promise.resolve();
    ['face', 'line', 'wide', 'beat'].forEach((v) => { films[v] = last = last.then(() => film(v, dir)); });
    await last;
    const queue = names.filter((n) => n === LONG).concat(names.filter((n) => n !== LONG));
    // two phones at a time: each keeps a CPU and a half busy following him (with three, finding his club takes too long)
    await Promise.all([1, 2].map(async () => { for (let n; (n = queue.shift());) await run(n); }));
  } finally {
    site.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
