// Made-up screens of a launch monitor's shot list, for the tests of the reader (tests/list.test.js) and the browser check
// (scripts/list-check.js). The pictures in tests/fixtures/shot-list-*.png are invented shots on lists drawn by a program,
// laid out three ways: 1 a tablet's light one, with averages at its foot; 2a and 2b a phone's dark one, its clubs over their
// shots, scrolled down between the two; 3a and 3b one club's list wider than the phone, scrolled across. The rest is made out
// of them here: a photo of one, as a phone's camera would see it, and one with some of its digits gone. No picture of a real
// app belongs in this public repo.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const FL = require('../js/flight.js');

// The shots on them, in the order they were hit (all twelve on 1, and on 2a and 2b; the 7 irons on 3a and 3b): club, when,
// carry, total, ball speed, club speed, launch, spin, side (yds, left negative) and height. The seventh was topped.
const SHOTS = [
  ['5hy', '10:02', 168.4, 179.1, 118.6, 83.9, 16.2, 4125, 8.3, 71.6], ['5hy', '10:03', 171.9, 183, 120.2, 84.6, 15.4, 3987, -12.6, 70.2], ['5hy', '10:04', 159.7, 172.8, 114.9, 83.1, 14.1, null, 3, 58.9],
  ['7i', '10:06', 142.3, 149.8, 104.7, 78.8, 19.6, 6210, -4.4, 76.4], ['7i', '10:07', 138.6, 145.2, 102.9, 77.9, 20.8, 6394, 11.7, 79.3], ['7i', '10:07', 145, 152.1, 106.3, 79.2, 18.9, 6058, 0, 75.8], ['7i', '10:08', 61.2, 88.5, 71.4, 76.6, 6.3, 3310, -9.1, 9.8], ['7i', '10:10', 140.8, 147.9, 103.8, 78.4, 20.1, 6277, -2.7, 77.5],
  ['9i', '10:12', 118.9, 123.4, 92.6, 73.1, 25.7, 7841, 5.9, 81.2], ['9i', '10:13', 121.6, 126, 94, 73.9, 24.8, 7702, -7.8, 80.6], ['9i', '10:13', 115.3, 119.7, 90.8, 72.4, 26.9, 7966, 1.4, 82.9], ['9i', '10:15', 120.2, 124.8, 93.3, 73.6, 25.2, 7788, -3.6, 81]];
// One of the fixtures: { g: its greys, W, H }.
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
// part of a picture (all of it to start with), brought down to k of its size, each dot the average of what it covers
function small(f, k, c) {
  const x0 = c ? Math.floor(c.x0 * f.W) : 0, y0 = c ? Math.floor(c.y0 * f.H) : 0, w = (c ? Math.ceil(c.x1 * f.W) : f.W) - x0, h = (c ? Math.ceil(c.y1 * f.H) : f.H) - y0, W = Math.round(w * k), H = Math.round(h * k), g = new Uint8ClampedArray(W * H), t = new Float32Array(W * h);
  const over = (n, z, i, at) => { let v = 0, a = i * n / z, b = Math.min(n, (i + 1) * n / z); for (let j = Math.floor(a); j < b; j++) v += (Math.min(b, j + 1) - Math.max(a, j)) * at(j); return v / (b - a); };
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) t[y * W + x] = over(w, W, x, (j) => f.g[(y0 + y) * f.W + x0 + j]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = over(h, H, y, (j) => t[j * W + x]);
  return { g, W, H, x: x0, y: y0 };
}
// One of them on a screen, seen by a phone's camera: at an angle, soft, grainy, brighter on one side, with a lamp shining
// on the glass and the shimmer a camera gets off a screen's dots.
function photo(f, o) {
  const W = o.W || 2800, H = o.H || 2100, r = FL.rng(o.seed || 1), k = o.k || 1.5, c = Math.cos(o.turn), s = Math.sin(o.turn), a = new Float32Array(W * H), t = new Float32Array(W * H), out = new Uint8ClampedArray(W * H), soft = [0.06, 0.24, 0.4, 0.24, 0.06];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x - W / 2, Y = y - H / 2, z = 1 - o.lean * X / W - (o.tip || 0) * Y / H, u = (X * c + Y * s) / k / z + f.W / 2, v = (Y * c - X * s) / k / z + f.H / 2, i = Math.floor(u), j = Math.floor(v), n = j * f.W + i;
    let q = 90;                                                                 // the wall behind it
    if (i >= 0 && j >= 0 && i < f.W - 1 && j < f.H - 1) { const e = u - i, g = v - j; q = (f.g[n] * (1 - e) + f.g[n + 1] * e) * (1 - g) + (f.g[n + f.W] * (1 - e) + f.g[n + f.W + 1] * e) * g + 3 * Math.sin(1.9 * x + 0.8 * y + 0.6 * Math.sin(y / 60)); } else if (i > -24 && j > -24 && i < f.W + 23 && j < f.H + 23) q = 14;   // (its own dark frame)
    a[y * W + x] = q * (0.8 + 0.12 * x / W - 0.1 * y / H) + 10 + o.lamp * Math.exp(-(Math.pow(x - 0.7 * W, 2) + Math.pow(y - 0.3 * H, 2)) / (2 * 260 * 260));
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let e = 0; e < 5; e++) v += soft[e] * a[y * W + Math.min(W - 1, Math.max(0, x + e - 2))]; t[y * W + x] = v; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let e = 0; e < 5; e++) v += soft[e] * t[Math.min(H - 1, Math.max(0, y + e - 2)) * W + x]; out[y * W + x] = v + (r() + r() + r() - 1.5) * 8; }
  return { g: out, W, H };
}
// A picture as a PNG file's bytes, for a browser.
function pngOf(f) {
  const raw = Buffer.alloc((f.W + 1) * f.H), table = Array.from({ length: 256 }, (x, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  for (let y = 0; y < f.H; y++) raw.set(f.g.subarray(y * f.W, (y + 1) * f.W), y * (f.W + 1) + 1);
  const chunk = (type, d) => { const b = Buffer.alloc(12 + d.length); let c = 0xffffffff; b.writeUInt32BE(d.length, 0); b.write(type, 4, 'latin1'); d.copy(b, 8); for (let i = 4; i < 8 + d.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); b.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + d.length); return b; };
  const size = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0]);
  size.writeUInt32BE(f.W, 0); size.writeUInt32BE(f.H, 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', size), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// One of them with the first digit wiped off these numbers (at: where each is, { x0, y0, x1, y1 }).
function wiped(f, at) {
  const g = new Uint8ClampedArray(f.g), W = f.W;
  at.forEach((b) => { const bg = f.g[Math.round(b.y0 - 6) * W + Math.round(b.x0)]; for (let y = Math.floor(b.y0) - 3; y <= b.y1 + 3; y++) for (let x = Math.floor(b.x0) - 3; x < b.x0 + (b.x1 - b.x0) * 0.19; x++) g[y * W + x] = bg; });
  return { g, W, H: f.H };
}
// The wide list (3a and 3b) stopped d dots on its way across, under its first column, which stays put. What's left of the
// digits it's gone over reads as other numbers (142 as 42, or 2). edge: whether there's a line and a tint to show where that
// column ends.
function along([a, b], d, edge) {
  const W = a.W, g = new Uint8ClampedArray(a.g);
  for (let y = 110; y < a.H; y++) for (let x = 0; x < W; x++) {
    if (x >= 130) g[y * W + x] = x + d < W ? a.g[y * W + x + d] : b.g[y * W + Math.min(W - 1, x + d - 460)];
    else if (!edge && (x >= 128 || a.g[y * W + x] > 200)) g[y * W + x] = 255;
  }
  return { g, W, H: a.H };
}
module.exports = { SHOTS, png, pngOf, small, photo, wiped, along };
