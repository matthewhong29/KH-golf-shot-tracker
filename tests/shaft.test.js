// Tests for the club in the live swing tracker's pictures (js/shaft.js): the line up his shaft at address, where the
// club head went, when he started and when he hit it, how his way down lay against his way back, what's drawn of it,
// and its worker. The pictures are painted by a program (tests/golfer.js), so where the club really was is known.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section } = global.T;
const S = require('../js/shaft.js');
const K = require('../js/track.js');
const G = require('./golfer.js');

const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${got == null ? got : +got.toFixed(3)}, not within ${by} of ${want}`);
const mid = (l, k) => { const s = l.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * (k == null ? 0.5 : k)))]; };
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73; // about a normal spread of 1

// Where a golfer's club head and the top of his shaft are in a camera's picture at a moment, and the line up his shaft.
const spot = (g, cam, t) => { const p = g.pose(t), e = p.clubEnd, h = G.see(cam, G.mid(e, [e[0], e[1], e[2] + 0.03 * g.h])), a = G.see(cam, p.grip), b = G.see(cam, e); return { t, x: h[0], y: h[1], a: a[0], b: a[1], end: b }; };
const lineOf = (q) => { const l = Math.hypot(q.end[0] - q.a, q.end[1] - q.b); return { x: q.a, y: q.b, c: (q.end[0] - q.a) / l, z: (q.end[1] - q.b) / l, len: l }; };

// A swing's pictures as the phone keeps them (only smaller), with his points a little out, as the tracker's are. Each is
// painted when it's asked for: the worker leaves half of them out.
const W = 216, H = 384;
// (short: how many dots of the picture's left are cut off, for a phone with too little room behind him; real: the moment
// that's really in each picture, for a video that has some of them twice; quick: in slow motion, when the club hardly blurs)
function film(o, view, FPS, look, short = 0, real = (i) => i / FPS, quick) {
  const g = G.make(Object.assign({ h: 1.8, fidget: 0.15 }, o)), c = { w: W, h: H, left: !!g.g.left }, cam = view === 'face' ? G.faceOn(c) : G.downLine(c), back = G.scenery(cam), fr = [];
  seed = 7;
  for (let i = 0; i / FPS < g.dur; i++) { const t = i / FPS, q = G.points(g.pose(real(i)), cam); fr.push({ t, real: real(i), p: q.marks.map((m) => [m.x * W - short + bell() * 0.7, m.y * H + bell() * 0.7, 0.95]), w: q.world.map((m) => [m.x, m.y, m.z]) }); }
  const r = K.read(fr, { height: g.h / 0.0254 }), sw = r.swing, all = fr.filter((f) => f.t > sw.start - 0.7 && f.t < sw.end + 0.4);
  return { g, cam, r, FPS, look, sw: { start: sw.start, top: sw.top, hit: sw.hit, end: sw.end, ppi: sw.ppi }, to: r.m.view === 'line' ? r.m.address.to : 0,
    pics: all.map((f) => ({ t: f.t, real: f.real, p: f.p, blob: () => ({ width: W - short, height: H, rgba: cut(G.paint(g, f.real, cam, back, { shut: quick ? 0.001 : 0.002, n: quick ? 1 : 3, grain: 6, look }), short) }) })) };
}
function cut(px, short) { if (!short) return px; const w = W - short, out = new Uint8ClampedArray(w * H * 4); for (let y = 0; y < H; y++) out.set(px.subarray((y * W + short) * 4, (y + 1) * W * 4), y * w * 4); return out; }
// js/shaft.js as its own worker, with the little of a browser that it needs: what it posts goes to said.
function worker(more) {
  const said = [], g = Object.assign({ importScripts() {}, fetch() {}, WebSocket: function () {}, indexedDB: {}, postMessage: (m) => said.push(m),
    createImageBitmap: (blob) => Promise.resolve(blob()),
    OffscreenCanvas: function (w, h) { let on = null; this.getContext = () => ({ drawImage: (b) => { on = b; }, getImageData: () => ({ data: on.rgba }) }); } }, more);
  new Function('self', 'module', 'document', 'importScripts', 'createImageBitmap', 'OffscreenCanvas', fs.readFileSync(path.join(__dirname, '../js/shaft.js'), 'utf8'))(g, undefined, undefined, g.importScripts, g.createImageBitmap, g.OffscreenCanvas);
  return { g, said, ask: async (q) => { const n = said.length; g.onmessage({ data: q }); while (said.length === n) await new Promise((y) => setTimeout(y, 5)); return said[n]; } };
}

const painted = async () => {
  const wk = worker(), out = {};
  eq(['fetch', 'WebSocket', 'indexedDB', 'importScripts', 'XMLHttpRequest', 'Worker', 'BroadcastChannel', 'caches'].map((k) => typeof wk.g[k]), Array(8).fill('undefined'), 'its worker shuts every way out before it’s given a picture');
  for (const [name, o, view, FPS, look, short] of [['over', { over: 8 }, 'line', 30], ['under', { over: -6, left: true }, 'line', 60, { ball: true }], ['face', { left: true }, 'face', 30, { ball: true }], ['none', { long: 0.02 }, 'line', 30], ['tight', { out: -14 }, 'line', 30, null, 52]]) {
    const f = film(o, view, FPS, look || {}, short), a = await wk.ask({ id: name, pics: f.pics, sw: f.sw, to: f.to });
    out[name] = Object.assign(f, { c: a.out && JSON.parse(JSON.stringify(a.out)), a });
  }
  section('live swing tracker: his club, found in the pictures');
  [['over', 'from down the line, 8 inches over the top'], ['under', 'a left-hander, dropping under'], ['face', 'face-on']].forEach(([name, what]) => {
    const { g, cam, sw, c, a, FPS } = out[name], real = lineOf(spot(g, cam, sw.start - 0.3)), l = c && c.line, inch = sw.ppi;
    ok(a.id === name && a.ms > 0 && l, `${what}: the line up his shaft at address`); if (!l) return;
    near(Math.atan2(l.z * real.c - l.c * real.z, l.c * real.c + l.z * real.z) * 57.3, 0, 1.2, `${what}: its angle, in degrees`);
    near(((real.x - l.x) * -l.z + (real.y - l.y) * l.c) / inch, 0, 0.8, `${what}: it goes through his hands, in inches`);
    near(((real.x + real.c * real.len - l.x) * -l.z + (real.y + real.z * real.len - l.y) * l.c) / inch, 0, 0.8, `${what}: and through the club head`);
    const on = c.heads.filter((p) => p && p.t >= sw.start && p.t <= sw.hit + 0.03), off = on.map((p) => { const q = spot(g, cam, p.t); return Math.hypot(p.x - q.x, p.y - q.y) / inch; }), all = c.heads.length && Math.min(Math.floor((sw.hit + 0.03 - sw.start) * FPS) + 1, S.wanted(out[name].pics.map((q) => q.t), sw).filter((i) => out[name].pics[i].t >= sw.start && out[name].pics[i].t <= sw.hit + 0.03).length);
    ok(on.length >= (name === 'face' ? 0.6 : 0.85) * all, `${what}: the club head, seen in ${on.length} of ${all} pictures`);
    ok(mid(off) < 1.2 && mid(off, 0.9) < 3, `${what}: and where it really was, within ${mid(off).toFixed(1)} inches in the middle and ${mid(off, 0.9).toFixed(1)} for nine in ten`);
    ok(JSON.stringify(c).length < 9000, `${what}: what’s posted is small`);
  });
  [['over', 'over the top', 'fix'], ['under', 'dropped under', 'good']].forEach(([name, say, tone]) => {
    const { g, cam, sw, c, r, to } = out[name], q = spot(g, cam, sw.start - 0.3), T = S.plane({ line: lineOf(q), heads: Array.from({ length: 160 }, (_, i) => spot(g, cam, sw.start - 0.3 + i / 100)).filter((p) => p.t < sw.hit + 0.05) }, sw, to), P = c.plane;
    ok(P && P.n >= 5, `${name}: enough of it was seen to say how it came down`); if (!P) return;
    near(P.over, T.over, 3, `${name}: how far over the way it went back, in inches`);
    near(P.back, T.back, 3, `${name}: and how far over the line going back`);
    eq([c.sides, K.lineNot(Object.assign({}, r.m, { sides: c.sides }))], [{ back: P.back, down: P.down }, ''], `${name}: each way by itself is the same when both were seen`);
    const k = K.checks(Object.assign({}, r.m, { plane: P })).find((x) => x.id === 'plane');
    eq([k.short, k.tone], [say, tone], `${name}: and that’s what he’s told: ${k.text}`);
  });
  eq([out.face.c.plane, out.face.c.sides, out.face.to], [null, null, 0], 'face-on there’s no swing plane to talk of');
  // when he started and when he hit it: by the club head and the ball, which is nearer than his hands can say
  [['over', 'a practice swing, by his club head alone', 0.02], ['under', 'with a ball, 60 pictures a second', 0.009], ['face', 'face-on with a ball, 30 a second', 0.017]].forEach(([name, what, by]) => {
    const { g, c, r } = out[name], s = S.timed(c, r.swing), j = K.judge(s, { height: g.h / 0.0254 }, c.plane, c.sides);
    near(c.hit, g.hit, by, `${what}: when he hit it`);
    near(c.left, g.start + 0.04, 0.05, `${what}: when his club left the ball (the first of it’s too slow to see)`);
    eq([s.club, s.start, s.hit, s.top, r.swing.club], [true, c.left, c.hit, r.swing.top, undefined], `${what}: the swing goes by them, and the one from his body is left as it was`);
    near(j.m.tempo.back, s.top - s.start, 1e-9, `${what}: so nothing’s added to his time back for what couldn’t be seen`);
    near(j.m.tempo.ratio, g.g.back / g.g.down, 0.35, `${what}: his tempo`);
    eq([j.m.sides, K.sides(j.m) && !K.sides(j.m).far], c.sides ? [c.sides, true] : [undefined, null], `${what}: which side of the line with it`);
    eq([j.m.plane, j.checks.some((x) => x.id === 'plane'), j.fixes.map((x) => x.k)], [c.plane || undefined, !!c.plane, name === 'over' ? ['top'] : []], `${what}: and it’s all judged together`);
  });
  eq([out.none.c.line, out.none.c.plane, out.none.c.sides, out.none.c.heads.filter(Boolean).length], [null, null, null, 0], 'swinging with no club in his hands: nothing at all');
  eq(['over', 'under', 'face', 'none'].map((n) => out[n].c.gone), [false, true, true, false], 'whether a ball went: with one, and never on a practice swing (which is how js/pairs.js tells them apart)');
  {
    // not enough room behind him: his club goes out of the picture's side, and there's a gap there, not a guess
    const { g, cam, c, sw, pics } = out.tight, at = S.wanted(pics.map((q) => q.t), sw).map((i) => { const q = spot(g, cam, pics[i].t); return { t: q.t, x: q.x - 52, y: q.y }; }), away = (q) => q.x < 0, on = (q) => q.t >= sw.start && q.t <= sw.hit;
    ok(at.filter((q) => on(q) && away(q)).length > 4 && c.out === 'side' && !out.over.c.out && !out.under.c.out, 'a phone with no room behind him: it says which edge his club went out of', [c.out, at.filter((q) => on(q) && away(q)).length]);
    eq(at.filter((q, i) => c.heads[i] && away(q)).map((q) => q.t), [], 'and there’s nothing drawn while it’s out');
    const off = at.map((q, i) => c.heads[i] && on(q) && Math.hypot(c.heads[i].x - q.x, c.heads[i].y - q.y) / sw.ppi).filter((d) => d !== false && d != null);
    ok(off.length > 12 && mid(off, 0.9) < 3, `the ${off.length} it was seen in are where it was, within ${mid(off, 0.9).toFixed(1)} inches for nine in ten`);
  }
  {
    // an iPhone's slow motion, saved as an ordinary video: some of its pictures are there twice, and others left out
    const real = (i) => (2 * i - (i & 1 ? [2, 1, 0, 1][Math.floor(i / 12) % 4] : 0)) / 240, f = film({ over: 8, down: 0.29 }, 'line', 120, { ball: true }, 0, real, true), use = S.film(f.pics.map((q) => q.t), f.sw), c = (await wk.ask({ id: 'slow', pics: use.map((i) => f.pics[i]), sw: f.sw, to: f.to })).out, sw = c && c.line && S.timed(c, f.sw);
    ok(sw, 'a video in slow motion: his club’s found');
    if (sw) {
      const twice = f.pics.filter((q, i) => i && q.real === f.pics[i - 1].real && q.t > sw.top - 0.05 && q.t < sw.hit).map((q) => q.t), down = f.pics.filter((q) => q.t > sw.top && q.t < sw.hit + 1e-6), off = down.map((q) => { const n = S.drawn(c, sw, q.t).now, s = spot(f.g, f.cam, q.real); return n && Math.hypot(n.head[0] - s.x, n.head[1] - s.y) / sw.ppi; }), seen = off.filter((d) => d != null);
      ok(twice.length > 4 && twice.every((t) => c.twins.some((x) => x[0] === t)), `the ${twice.length} pictures that are there twice on the way down are known`, c.twins);
      ok(seen.length > 0.9 * down.length && mid(seen) < 1.2 && Math.max(...seen) < 5, `and coming down it’s drawn where it is in every picture, not where it’ll be in the next: within ${mid(seen).toFixed(1)} inches in the middle and ${Math.max(...seen).toFixed(1)} at worst, in ${seen.length} of ${down.length}`);
      near(sw.hit, f.g.hit, 0.009, 'when he hit it'); near(c.plane.over, out.over.c.plane.over, 4, 'and his swing plane’s what it is at an ordinary speed');
    }
  }
  ok(!!(await wk.ask({ id: 9, pics: out.over.pics.slice(0, 8), sw: out.over.sw, to: 1 })).bad, 'too few pictures: it says it couldn’t');
  eq(worker({ OffscreenCanvas: function () { this.getContext = () => null; } }).said, [{ cant: true }], 'a browser whose workers can’t draw: it says so before anything’s asked of it');

  // what's drawn of it, all through the swing
  const { g, cam, c } = out.over, sw = S.timed(c, out.over.sw), ball = spot(g, cam, sw.start - 0.3), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / sw.ppi;
  const at = (t) => S.drawn(c, sw, t), long = (l) => l.reduce((n, run) => n + run.slice(1).reduce((m, q, i) => m + far(q, run[i]), 0), 0), A = at(sw.start - 0.12), B = at((sw.start + sw.top) / 2), C = at(sw.top), D = at(sw.hit - 0.04), E = at(sw.hit), Z = at(sw.end);
  ok([A, B, C, D, E, Z].every((d) => d.line && d.line[0][1] < G.see(cam, g.pose(0.5).crown)[1] && far(d.line[1], [ball.x, ball.y]) < 5 && d.line[1][1] > ball.y), 'the line’s there all through, from over his head down past the ball');
  ok(!A.down.length && !B.down.length && long(A.back) < 2 && long(B.back) > 15 && long(C.back) > long(B.back) + 15, 'going back, his club’s way grows behind it');
  ok(long(D.back) === long(C.back) && long(D.down) > 40 && long(E.down) > long(D.down) && long(Z.down) === long(E.down), 'coming down it stays, and the other colour grows beside it as far as the ball');
  const end = E.down[E.down.length - 1]; ok(far(end[end.length - 1], [ball.x, ball.y]) < 5, `and ends there: ${far(end[end.length - 1], [ball.x, ball.y]).toFixed(1)} inches from it`);
  ok([A, B, C, D, E].every((d, i) => d.now && far(d.now.head, (([t]) => { const q = spot(g, cam, t); return [q.x, q.y]; })([[sw.start - 0.12, (sw.start + sw.top) / 2, sw.top, sw.hit - 0.04, sw.hit][i]])) < 5) && !Z.now, 'with his club drawn where it is, until the ball’s gone');
};
// ----- A video he's opened: more pictures than the phone's own camera gives, and not all of them new -----
function videos(sw) {
  section('swing videos: which of one’s pictures to find his club in');
  const of = (fps, o) => { const s = Object.assign({}, sw, o), ts = Array.from({ length: 4 * fps }, (_, i) => i / fps), want = S.wanted(ts, s), b = S.besides(ts, s, want), n = (l, from, to) => l.filter((i) => ts[i] >= from && ts[i] < to).length; return { ts, want, b, all: S.film(ts, s), n }; };
  const [a, b, c] = [60, 120, 240].map((f) => of(f)), down = (x) => x.n(x.want, 1.9, 2.15);
  eq([down(a), down(b), down(c)], [15, 30, 30], 'coming down, every one of them, up to 120 a second'); eq([a, b, c].map((x) => x.n(x.want, 1, 1.75) < 34 && x.n(x.want, 0, 0.45) === 0), [true, true, true], 'going back, fewer, and none from long before he goes');
  eq([a.b.close.length, b.b.close.length, c.b.close.every((i) => Math.abs(c.ts[i] - 2.15) < 0.09) && c.b.close.length > 15, c.b.more.length, c.b.more.some((i) => Math.abs(c.ts[i] - 2.15) < 0.09)], [0, 0, true, 8, false], 'the rest from round impact say when the ball went, and a few of the others what’s behind him');
  ok([a, b, c].every((x) => x.all.length === x.want.length + x.b.close.length + x.b.more.length && x.all.every((i, k) => !k || i > x.all[k - 1]) && x.want.every((i) => x.all.includes(i))), 'all of those together, each once and in order, are what the page has to get'); ok(c.all.length < 150, `and no more than it needs (${c.all.length} of ${c.ts.length})`);
  // the same picture twice: a light square that goes across a dark one, in small
  const w = 80, h = 40, frame = (x, noise) => { const f = new Uint8Array(w * h * 3).fill(40); for (let y = 10; y < 30; y++) for (let k = Math.round(x); k < Math.round(x) + 20; k++) for (let j = 0; j < 3; j++) f[(y * w + k) * 3 + j] = 220; for (let i = 0; i < f.length; i++) f[i] += noise * rnd(); return f; };
  const go = (xs) => S.twins(xs.map((x, i) => ({ t: 1.85 + i / 120, f: frame(x, 6) })), sw, w, h).map((q) => q.map((t) => Math.round((t - 1.85) * 120)));
  eq(go([0, 0, 0, 1, 4, 8, 8, 14, 20, 20, 28, 36, 44, 44, 50]), [[1, 0], [2, 0], [6, 5], [9, 8], [13, 12]], 'the second of two that are the same is known, and which one it’s the same as');
  eq(go([0, 4, 8, 12, 16, 20, 24, 28]), [], 'none, when they all move on'); eq(go(Array(12).fill(5)), [], 'nor when nothing does');
}

// ----- What real swings taught it, one rule at a time -----
// (filmed at the range: a club that went out of the picture, a white glove, hands that never came back to where they began)
function rules(sw, U, head, line) {
  section('live swing tracker: what real swings taught it');
  const ts = Array.from({ length: 84 }, (_, i) => 0.8 + i / 60), list = ts.map((t) => ({ t, s: [0, 0], O: [260, 220], p: [] })), real = ts.map((t) => { const q = head(t); return [q.x + 160, q.y + 20]; }), way = (skip) => real.map((q, i) => (skip && skip(ts[i]) ? null : q)), L = Object.assign({}, line, { x: 260, y: 220 });
  // when he hit it, with no ball there
  near(S.passed(list, way(), L, sw, U), 2.158, 0.003, 'with no ball, he hit it when his club was back where it lay, and a moment more');
  near(S.passed(list, way(), L, Object.assign({}, sw, { hit: 2.08 }), U), 2.158, 0.003, 'whatever his hands said');
  eq([S.passed(list, way((t) => t > 2.151), L, sw, U), S.passed(list, way((t) => t > 2.1 && t < 2.17), L, sw, U), S.passed(list, way().map((q) => [q[0], q[1] - 40]), L, sw, U)], [null, null, null], 'but not when it wasn’t seen going past, or never came near');
  // the swing by those times
  eq([S.timed({ left: 0.9, hit: 2.2 }, sw), sw.start, sw.club], [Object.assign({}, sw, { start: 0.9, hit: 2.2, club: true }), 1, undefined], 'the swing’s start and strike by them, and his own as they were');
  eq([S.timed({ left: null, hit: null }, sw), S.timed({ left: 1.8, hit: 1.95 }, sw)], [sw, sw], 'with none, or ones that can’t be, it stands as it was');
  // where its way is drawn
  const long = 150 / U, l = (t, o) => { const q = head(t); return Object.assign({ x: q.x + 160, y: q.y + 20, hx: q.x + 160, hy: q.y + 20, ox: 260, oy: 220, end: long, score: 0.7, head: 0.7 }, o); };
  const trail = (f) => { const path = ts.map((t) => f(t) || null), w = S.trail(list, path, sw, U, 520, 420, long); return { off: w.map((q, i) => q && Math.hypot(q[0] - real[i][0], q[1] - real[i][1]) / sw.ppi), whole: S.whole(w.slice(), list, path, sw).filter(Boolean).length, n: w.filter(Boolean).length }; };
  const all = trail((t) => l(t)), is = (t, n) => { const i = ts.findIndex((x) => x >= t); return ts.slice(i, i + n); };
  ok(all.n === 84 && Math.max(...all.off) < 0.6, 'seen in every picture, it’s drawn where it was');
  const miss = (t, n) => trail((x) => !is(t, n).includes(x) && l(x)), one = miss(1.45, 1);
  eq([one.n, miss(1.45, 2).n, miss(2.02, 1).n], [84, 82, 83], 'missed in one picture going back, it’s where the others say; in two together nobody can say, nor even in one coming down, when it goes too far between them');
  ok(Math.max(...one.off) < 2.5, `and that’s within ${Math.max(...one.off).toFixed(1)} inches of it`);
  { const at = is(1.5, 1)[0], stray = trail((x) => (x === at ? l(x, { hx: l(x).x + 70, x: l(x).x + 70, score: 0.35, head: 0.1 }) : l(x))); ok(!(stray.off[ts.indexOf(at)] > 2.5), 'one that’s well off the way the others go isn’t drawn there'); }
  { const cut = is(1.3, 9), r = trail((x) => l(x, cut.includes(x) ? { cut: 1, side: true, end: 0.55 * long, head: 0.2 } : {})); eq([r.n, cut.every((x) => r.off[ts.indexOf(x)] == null)], [75, true], 'a shaft that runs out of the picture’s side: a gap, because its end isn’t the club head'); }
  { const cut = is(1.3, 6), r = trail((x) => l(x, cut.includes(x) ? { cut: 1, head: x === cut[0] || x === cut[5] ? 0.98 : 0.3 } : {})); eq([r.n, r.off[ts.indexOf(cut[0])], r.off[ts.indexOf(cut[5])]], [78, null, null], 'and beside those, one that ends by the edge with what looks like a head isn’t believed'); }
  { const cut = is(1.3, 2), r = trail((x) => l(x, cut.includes(x) ? { cut: 1, head: 0.98 } : {})); eq(r.n, 84, 'but by itself it is: a club can swing by the edge and stay in the picture'); }
  { const lone = is(1.4, 2), r = (score, n) => trail((x) => (x < 1.2 || x > 1.65 || lone.slice(0, n).includes(x)) && l(x, { score: lone.includes(x) ? score : 0.7 })); eq([r(0.35, 2), r(0.7, 2)].map((x) => [x.n - x.whole]), [[2], [0]], 'seen twice by itself, and barely, it could be anything: left out. Plainly, and it stays'); }
  // what isn't a club
  const pt = Array(33).fill([0, 0]); pt[15] = [100, 100]; pt[11] = [100, 150]; pt[12] = [112, 150];
  eq([S.hand({ x: 100 + 0.1 * U, y: 100 }, pt, U), S.hand({ x: 100 + 0.2 * U, y: 100 }, pt, U)], [true, false], 'a line that ends on his glove is his glove');
  eq([S.side({ y: 170, t: 100 }, pt, [90, 100], U), S.side({ y: 170, t: 20 }, pt, [90, 100], U), S.side({ y: 330, t: 90 }, pt, [90, 200], U)], [true, false, false], 'with his hands over his shoulders, one that goes down from them is his side or his leg');

  // in small made-up pictures: grass, a club head on it, and a ball by it
  const w = 90, h = 70, V = 100, sm = { start: 1, top: 1.9, hit: 2.154, end: 2.8, ppi: V * S.IN }, low = { x: 15, y: -5, c: 0.6, z: 0.8, len: 50 }, base = Array.from({ length: w * h }, () => [58, 108, 62].map((v) => v + 9 * bell()));
  const club = (t, by = 0) => (t < 1 ? [45 - (t > 0.86 ? by : 0), 35] : t < 1.9 ? [45 - by - 420 * (t - 1) ** 2, 35 - 210 * (t - 1) ** 2] : t < 2.15 ? [45 - 1500 * (2.15 - t), 35 - 700 * (2.15 - t)] : [45 + 1500 * (t - 2.15), 35 - 500 * (t - 2.15)]);
  const pics = (o) => Array.from({ length: 126 }, (_, i) => {
    const t = 0.504 + i / 60, q = club(t, o.by), f = new Uint8Array(w * h * 3), over = o.cover && t > 2.12 && t < 2.15;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const on = Math.abs(x - q[0] - (over ? 10 : 0)) < 6 && Math.abs(y - q[1]) < 4, ball = o.ball && (t < 2.15 || o.ball === 'stays') && Math.hypot(x - 57, y - 36) < 2.2, c = on ? o.dull ? [64, 104, 66] : [32, 33, 38] : ball ? [244, 244, 240] : base[y * w + x];
      for (let k = 0; k < 3; k++) f[(y * w + x) * 3 + k] = Math.max(0, Math.min(255, c[k] + 1.5 * bell()));
    }
    return { t, f, s: [0, 0], at: q };
  });
  const seen = (o) => { const l = pics(o), few = l.filter((_, i) => i % 6 === 0); return { l, bg: S.still(few.map((q) => q.f), few.map((q) => q.s), w, h), path: l.map((q, i) => ({ x: q.at[0] + (i === 14 ? 9 : 0), y: q.at[1] })) }; };
  const all4 = (o) => { const { l, bg, path } = seen(o), calm = S.quiet(l, path, bg, sm, V, w, h); return { calm: [calm[0], l[calm[calm.length - 1]].t], left: S.left(l, calm, low, bg, sm, V, w, h), ball: S.ball(l, low, sm, V, w, h), early: S.ball(l, low, Object.assign({}, sm, { hit: 2.08 }), V, w, h) }; };
  const A = all4({ ball: true }), B = all4({ by: 2.6 }), C = all4({ ball: 'stays', dull: true }), D = all4({ ball: true, cover: true });
  ok(A.calm[0] === 0 && A.calm[1] > 0.95, 'he’s still until he goes, even when the line was a little out in one of the pictures', A.calm);
  near(A.left, 1, 0.04, 'he started when the club head left the ball'); near(B.left, 1, 0.045, 'not when he’d only shuffled it, a moment before');
  eq([C.left, C.ball, B.ball], [null, null, null], 'a club head the colour of the grass can’t say; nor can a ball that’s still there after, or no ball');
  near(A.ball.t, 2.15, 0.009, 'and he hit it when the ball went'); near(A.early.t, 2.15, 0.009, 'whatever his hands said');
  near(D.ball.t, 2.15, 0.009, 'not when the club head was over half of it, just before');
}

global.T.wait.push(() => painted().then(made).catch((e) => ok(false, 'his club: ' + (e && e.stack || e))));

// ----- On made-up spots: the rules by themselves -----
async function made() {
  section('live swing tracker: his club’s way, and where the phone stands');
  // a club head going round, 60 a second: back in 0.9 s from 1, down in 0.25 s
  const sw = { start: 1, top: 1.9, hit: 2.15, end: 2.8, ppi: 4 }, U = sw.ppi / S.IN, turn = (t) => (t < 1 ? 0 : t < 1.9 ? (t - 1) / 0.9 : Math.max(-0.2, 1 - (t - 1.9) / 0.25)) * 3.6, head = (t) => ({ t, x: 100 + 150 * Math.sin(0.7 - turn(t)), y: 200 + 150 * Math.cos(0.7 - turn(t)), a: 100, b: 200 });
  const line = { x: 100, y: 200, c: Math.sin(0.7), z: Math.cos(0.7), len: 150 }, heads = (skip) => { const out = []; for (let i = 0; i < 90; i++) { const t = 0.8 + i / 60; if (t < 2.2) out.push(skip && skip(t) ? null : head(t)); } return out; }, c = (skip) => ({ line, shake: null, heads: heads(skip), plane: null });
  const all = S.way(c(), sw, 1, 2.15);
  eq(all.length, 1, 'seen all the way: one line'); ok(all[0].every((q) => Math.abs(Math.hypot(q[0] - 100, q[1] - 200) - 150) < 1.5), 'and a smooth one, right through where it was between the pictures');
  eq([S.way(c((t) => t > 1.4 && t < 1.45), sw, 1, 1.9).length, S.way(c((t) => t > 1.4 && t < 1.55), sw, 1, 1.9).length], [1, 2], 'going back, a few pictures without it are joined over, but not nine');
  eq([S.way(c((t) => t > 2 && t < 2.03), sw, 1.9, 2.15).length, S.way(c((t) => t > 2 && t < 2.06), sw, 1.9, 2.15).length], [1, 2], 'coming down, two and no more: it’s going too fast to guess where it went');
  ok(S.clubAt(c((t) => t > 1.4 && t < 1.55), sw, 1.47) === null && Math.abs(S.clubAt(c(), sw, 1.207).x - head(1.207).x) < 0.3, 'and in a gap there’s no club');
  // a waggle before he goes, and an impact that's a picture late
  const wag = c(); wag.heads.forEach((p) => { if (p && p.t < 0.95 && p.t > 0.8) p.x += 60; });
  near(S.near(wag, sw)[0], 0.99, 0.12, 'a waggle isn’t part of his way back: it starts where he left the ball for good');
  near(S.near(c(), Object.assign({}, sw, { hit: 2.18 }))[1], 2.15, 0.012, 'and his way down ends at the ball, even if his impact was put a little late');
  eq(S.near({ heads: [], line: null }, sw).map((t) => +t.toFixed(3)), [0.85, 2.18], 'with no line, the body’s own times stand');
  // a phone that moved
  const shook = Object.assign(c(), { shake: [{ t: 1, s: [0, 0] }, { t: 2, s: [10, -4] }] });
  eq([S.moved(shook, 0), S.moved(shook, 1.5), S.moved(shook, 9), S.moved(c(), 1.5)], [[0, 0], [5, -2], [10, -4], [0, 0]], 'how far the phone had moved');
  ok(Math.abs(S.drawn(shook, sw, 1.5).line[1][0] - S.drawn(c(), sw, 1.5).line[1][0] + 5) < 1e-9, 'and everything’s drawn that much back');

  // in a picture it was looked for in and not seen, there's no club; one that's there twice has the first one's
  const last = c((t) => t > 2.03), at = (t, o) => { const n = S.drawn(Object.assign({}, last, o), sw, t).now; return n && +n.head[0].toFixed(3); };
  eq([at(2.0187) != null, at(2.0187, { none: [2.0187] }), at(2.03)], [true, null, null], 'past the last place it was seen, it isn’t held there: it’s going too fast');
  eq([at(1.202) != null, at(1.202, { none: [1.202] }) != null], [true, true], 'between two it was seen in, it is');
  eq([at(1.7, { twins: [[1.7, 1.65]] }), at(1.7, { twins: [[1.72, 1.65]] })], [at(1.65), at(1.7)], 'and one that’s the same picture as another has the same club');

  rules(sw, U, head, line);
  videos(sw);

  // the swing plane against where the phone stands: the drawn golfer's real club, from a phone 9 feet back
  const stand = (over, out, high, left) => {
    const g = G.make({ h: 1.8, over, left: !!left }), hand = g.pose(0.2).grip[2], z = hand + out * S.IN, d = left ? 2.75 : -2.75, cam = G.camera({ from: [d, high, z], to: [0, 0.85, z], w: 324, h: 576 }), q = spot(g, cam, 0.5), s = { start: g.start, top: g.top, hit: g.hit, end: g.end, ppi: cam.f / G.see(cam, g.pose(0.2).pelvis)[2] * S.IN };
    return S.plane({ line: lineOf(q), heads: Array.from({ length: 130 }, (_, i) => spot(g, cam, g.start - 0.2 + i / 90)).filter((p) => p.t < g.hit + 0.05) }, s, left ? -1 : 1);
  };
  [-6, 0, 6].forEach((over) => {
    const l = [-12, -6, 0, 6, 12].map((out) => stand(over, out, 0.85));
    ok(l.every((p, i) => !i || (l[i - 1].back - p.back > 3 && l[i - 1].back - p.back < 6)), `${over} inches over: each 6 inches the phone’s nearer the ball’s side moves his club 4 or 5 under (${l.map((p) => p.back.toFixed(0)).join(', ')})`);
    ok(l.every((p) => Math.abs(p.over - l[2].over) < 1.8 && (over ? p.over * over > 0 : Math.abs(p.over) < 2.5)), `but his way down against his way back, hardly at all (${l.map((p) => p.over.toFixed(1)).join(', ')})`);
  });
  near(stand(6, 0, 0.85, true).over, stand(6, 0, 0.85).over, 0.6, 'a left-hander’s is the same the other way round');
  // it's the way down that counts, not what the club does after the ball's gone
  const g8 = stand(8, 0, 0.85), w8 = stand(8, 0, 0.5); ok(g8.over > 6 && w8.over > 4.5, 'a club coming 8 inches over the top reads so from hand height and from lower');

  // only the one way seen: that one's said, and there's nothing to set against it
  {
    const g = G.make({ h: 1.8 }), hand = g.pose(0.2).grip[2], cam = G.camera({ from: [-2.75, 0.85, hand], to: [0, 0.85, hand], w: 324, h: 576 }), q = spot(g, cam, 0.5), at = { start: g.start, top: g.top, hit: g.hit, end: g.end, ppi: cam.f / G.see(cam, g.pose(0.2).pelvis)[2] * S.IN };
    const seen = (when) => { const r = { line: lineOf(q), heads: Array.from({ length: 130 }, (_, i) => spot(g, cam, g.start - 0.2 + i / 90)).filter((p) => p.t < g.hit + 0.05 && when(p.t)) }; return [S.plane(r, at, 1), S.sides(r, at, 1)]; };
    const all = seen(() => true), up = seen((t) => t < g.top), down = seen((t) => t > g.top + 0.05);
    eq([!!all[0], all[1]], [true, { back: all[0].back, down: all[0].down }], 'seen both ways: both, and one against the other');
    eq([up, [down[0], down[1] && down[1].back]], [[null, { back: all[1].back, down: null }], [null, null]], 'seen only going back, or only coming down');
    near(down[1] && down[1].down, all[1].down, 0.6, 'and it’s as far off the line as when both were');
    eq(seen((t) => t < g.start + 0.1), [null, null], 'too little of it: nothing');
  }

  section('live swing tracker: what’s said about his swing plane');
  const m = (b, d, o) => ({ view: 'line', address: { height: 71 }, lean: { top: 0, hit: 0 }, seat: 0, head: { up: 0, top: 0, hit: 0 }, hips: {}, plane: { back: b, down: d, over: o == null ? d - b : o, n: 10 } }), say = (b, d, o) => K.checks(m(b, d, o)).find((x) => x.id === 'plane');
  eq([[2, 12], [2, 5.4], [2, 3], [-6, 0], [-14, -6], [4, -4], [12, 1], [-1, 0], [8, 9]].map(([b, d]) => { const x = say(b, d); return [x.short, x.tone, x.k]; }), [
    ['over the top', 'fix', 'top'], ['a little over', 'ok', 'top'], ['same way down', 'good', null], ['on the line', 'good', null], ['under the line', 'good', null], ['dropped under', 'good', null], ['dropped under', 'good', null], ['same way down', 'good', null], ['same way down', 'good', null]], 'over the top is over his way back and over the line; under is never a fault');
  eq([say(2, 12).text, say(4, -4).text, say(12, 1).text, say(8, 9).text], ['Your club came down about 10 inches over the way it went back, and over the line up your shaft.', 'Your club came down about 8 inches under the way it went back, the way good players’ do.', 'Your club came down about 11 inches under the way it went back.', 'Your club came down much the way it went back, over the line up your shaft.'], 'in a sentence');
  [[34, 40, 'the ball'], [-32, -24, 'your heels']].forEach(([b, d, to]) => { const x = say(b, d); ok(x.short === 'check the phone' && x.tone === 'ok' && x.skip && x.text.includes(`Move it toward ${to} until`), `farther off than a swing goes: ${x.text}`); });
  eq([say(-20, -13), say(-26, -22)].map((x) => [x.short, x.tone, !!x.skip]), [['under the line', 'good', false], ['under the line', 'good', false]], 'but somebody who swings it well back round himself can be 20 under, and that’s him, not the phone');
  const tall = (h, b, d) => K.checks(Object.assign(m(b, d), { address: { height: h } })).find((x) => x.id === 'plane').short;
  eq([tall(71, 0, 4), tall(60, 0, 4)], ['a little over', 'over the top'], 'less is needed of a boy of 5 feet');
  const r = { m: Object.assign(m(2, 12), { tempo: { ratio: 3, back: 0.9, down: 0.3 } }), checks: K.checks(m(2, 12)) }; r.fixes = K.toFix(r.checks);
  eq([r.fixes.map((f) => f.title), K.speak(r)], [['Came over the top'], 'Backswing on the line, downswing above the line. Came over the top.'], 'the thing to work on; and out loud, which side of the line he was each way, then that');
  // which side of the line up his shaft, each way by itself
  const side = (b, d, o) => { const x = Object.assign(m(0, 0), { plane: undefined, sides: { back: b, down: d } }, o), l = K.sides(x); return [l && [l.back, l.down], K.lineSay(x), K.lineNot(x)]; };
  eq([side(0, -4), side(-9, 2.4), side(3, 0), side(2.5, -2.5)].map((x) => x[1]), ['Backswing on the line, downswing below the line.', 'Backswing below the line, downswing on the line.', 'Backswing above the line, downswing on the line.', 'Backswing on the line, downswing on the line.'], 'below, on or above, within 2½ inches of it');
  eq([side(1, null), side(null, 6)], [[['on', ''], 'Backswing on the line. I couldn’t see it coming down.', ''], [['', 'above'], 'Downswing above the line. I couldn’t see it going back.', '']], 'one of them when that’s all that was seen');
  eq([side(null, null), side(34, 38), side(-31, null)], [[null, '', 'I couldn’t see your club well enough.'], [['above', 'above'], '', 'The phone’s too far to one side to see your line.'], [['below', ''], '', 'The phone’s too far to one side to see your line.']], 'nothing when it couldn’t be seen or it’s the phone that’s off, and why');
  eq([side(0, 0, { view: 'face' }), K.lineSay(m(2, 12))], [[null, '', ''], 'Backswing on the line, downswing above the line.'], 'not face-on; and from the plane’s own numbers when that’s what there is');
  eq([side(2.4, 0, { address: { height: 60 } })[0], side(2.4, 0)[0]], [['above', 'on'], ['on', 'on']], 'and it’s nearer for a boy of 5 feet');
  eq([K.speak({ m: Object.assign(m(0, 0), { plane: undefined }), fixes: [], checks: [] }, { no: 'I couldn’t see your club well enough.' }), K.speak(r, { no: 'x', own: { say: 'Quicker than your usual tempo.' } })], ['I couldn’t see your club well enough.', 'Backswing on the line, downswing above the line. Quicker than your usual tempo. Came over the top.'], 'out loud: that first, and his tempo only when it’s off his own');
  Object.keys(K.SIDE).forEach((k) => ok(/^[a-z ]+$/.test(K.SIDE[k]), `in words: ${K.SIDE[k]}`));
  const off = K.checks(m(34, 40)); eq(K.session([{ m: r.m, checks: r.checks, fixes: r.fixes }, { m: r.m, checks: off, fixes: [] }]).rows.filter((x) => x.id === 'plane').map((x) => [x.name, x.good, x.of]), [['Swing plane', 0, 1]], 'a swing it couldn’t judge isn’t counted in the session’s');

  section('live swing tracker: one swing at a time, the newest first');
  {
    const was = ['Worker', 'OffscreenCanvas', 'createImageBitmap', 'setTimeout', 'clearTimeout'].map((k) => [k, global[k]]), wait = was[3][1], timers = [];
    let w = null;
    try {
      Object.assign(global, { OffscreenCanvas: function () {}, createImageBitmap() {}, Worker: function () { w = this; this.got = []; this.postMessage = (q) => this.got.push(q); this.terminate = () => { this.gone = true; }; } });
      eq([(global.Worker = undefined, S.start()), (global.Worker = function () { throw new Error('no'); }, S.start())], [null, null], 'a browser with no workers, or that won’t start one: there’s nothing to ask');
      global.Worker = function () { w = this; this.got = []; this.postMessage = (q) => this.got.push(q); this.terminate = () => { this.gone = true; }; };
      const say = [], go = (e, n) => e.find([{ t: n }], Object.assign({ still: [0, 1] }, sw), 1).then((v) => say.push([n, v])), soon = () => new Promise((y) => wait(y, 0));
      let e = S.start();
      [1, 2, 3].forEach((n) => go(e, n)); await soon();
      eq([w.got.map((q) => q.pics[0].t), say], [[1], [[2, undefined]]], 'three swings one after another: the first is being looked at, the third waits, and the second’s let go');
      eq(Object.keys(w.got[0].sw), ['start', 'top', 'hit', 'end', 'ppi'], 'it’s sent only what it needs');
      w.onmessage({ data: { id: w.got[0].id, out: { line: 1 } } }); await soon();
      eq([w.got.map((q) => q.pics[0].t), say[1]], [[1, 3], [1, { line: 1 }]], 'then the third');
      w.onmessage({ data: { id: w.got[1].id, bad: 'few' } }); await soon();
      eq(say[2], [3, null], 'one it couldn’t do: null, which isn’t the same as never having looked');
      go(e, 4); w.onmessage({ data: { cant: true } }); await soon(); go(e, 5); await soon();
      eq([say.slice(3), w.gone, w.got.length], [[[4, undefined], [5, undefined]], true, 3], 'a browser whose workers can’t draw: never looked, then or later');
      // one that takes too long
      global.setTimeout = (f, ms) => { timers.push([f, ms]); return timers.length; }; global.clearTimeout = () => {};
      e = S.start(); go(e, 6); go(e, 7); await new Promise((y) => wait(y, 0));
      ok(timers.length === 1 && timers[0][1] >= 30000, 'a slow phone has a good while'); timers[0][0](); await new Promise((y) => wait(y, 0));
      eq([say.slice(5), w.gone], [[[6, undefined], [7, undefined]], true], 'and past that it’s stopped, and the swings go without');
      e = S.start(); go(e, 8); e.stop(); await new Promise((y) => wait(y, 0)); eq([say[7], w.gone], [[8, undefined], true], 'closing the tracker lets it go');
    } finally { was.forEach(([k, v]) => { if (v === undefined) delete global[k]; else global[k] = v; }); }
  }
}
