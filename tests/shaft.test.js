// Tests for the club in the live swing tracker's pictures (js/shaft.js): the line up his shaft at address, where the
// club head went, how his way down lay against his way back, what's drawn of it, and its worker. The pictures are
// painted by a program (tests/golfer.js), so where the club really was is known.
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
function film(o, view, FPS) {
  const g = G.make(Object.assign({ h: 1.8, fidget: 0.15 }, o)), c = { w: W, h: H, left: !!g.g.left }, cam = view === 'face' ? G.faceOn(c) : G.downLine(c), back = G.scenery(cam), fr = [];
  seed = 7;
  for (let i = 0; i / FPS < g.dur; i++) { const t = i / FPS, q = G.points(g.pose(t), cam); fr.push({ t, p: q.marks.map((m) => [m.x * W + bell() * 0.7, m.y * H + bell() * 0.7, 0.95]), w: q.world.map((m) => [m.x, m.y, m.z]) }); }
  const r = K.read(fr, { height: g.h / 0.0254 }), sw = r.swing, all = fr.filter((f) => f.t > sw.start - 0.7 && f.t < sw.end + 0.4);
  return { g, cam, r, FPS, sw: { start: sw.start, top: sw.top, hit: sw.hit, end: sw.end, ppi: sw.ppi }, to: r.m.view === 'line' ? r.m.address.to : 0,
    pics: all.map((f) => ({ t: f.t, p: f.p, blob: () => ({ width: W, height: H, rgba: G.paint(g, f.t, cam, back, { shut: 0.002, n: 3, grain: 6 }) }) })) };
}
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
  for (const [name, o, view, FPS] of [['over', { over: 8 }, 'line', 30], ['under', { over: -6, left: true }, 'line', 60], ['face', {}, 'face', 30], ['none', { long: 0.02 }, 'line', 30]]) {
    const f = film(o, view, FPS), a = await wk.ask({ id: name, pics: f.pics, sw: f.sw, to: f.to });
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
    const k = K.checks(Object.assign({}, r.m, { plane: P })).find((x) => x.id === 'plane');
    eq([k.short, k.tone], [say, tone], `${name}: and that’s what he’s told: ${k.text}`);
  });
  eq([out.face.c.plane, out.face.to], [null, 0], 'face-on there’s no swing plane to talk of');
  eq([out.none.c.line, out.none.c.plane, out.none.c.heads.filter(Boolean).length], [null, null, 0], 'swinging with no club in his hands: nothing at all');
  ok(!!(await wk.ask({ id: 9, pics: out.over.pics.slice(0, 8), sw: out.over.sw, to: 1 })).bad, 'too few pictures: it says it couldn’t');
  eq(worker({ OffscreenCanvas: function () { this.getContext = () => null; } }).said, [{ cant: true }], 'a browser whose workers can’t draw: it says so before anything’s asked of it');

  // what's drawn of it, all through the swing
  const { g, cam, sw, c } = out.over, ball = spot(g, cam, sw.start - 0.3), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / sw.ppi;
  const at = (t) => S.drawn(c, sw, t), long = (l) => l.reduce((n, run) => n + run.slice(1).reduce((m, q, i) => m + far(q, run[i]), 0), 0), A = at(sw.start - 0.12), B = at((sw.start + sw.top) / 2), C = at(sw.top), D = at(sw.hit - 0.04), E = at(sw.hit), Z = at(sw.end);
  ok([A, B, C, D, E, Z].every((d) => d.line && d.line[0][1] < G.see(cam, g.pose(0.5).crown)[1] && far(d.line[1], [ball.x, ball.y]) < 5 && d.line[1][1] > ball.y), 'the line’s there all through, from over his head down past the ball');
  ok(!A.down.length && !B.down.length && long(A.back) < 2 && long(B.back) > 15 && long(C.back) > long(B.back) + 15, 'going back, his club’s way grows behind it');
  ok(long(D.back) === long(C.back) && long(D.down) > 40 && long(E.down) > long(D.down) && long(Z.down) === long(E.down), 'coming down it stays, and the other colour grows beside it as far as the ball');
  const end = E.down[E.down.length - 1]; ok(far(end[end.length - 1], [ball.x, ball.y]) < 5, `and ends there: ${far(end[end.length - 1], [ball.x, ball.y]).toFixed(1)} inches from it`);
  ok([A, B, C, D, E].every((d, i) => d.now && far(d.now.head, (([t]) => { const q = spot(g, cam, t); return [q.x, q.y]; })([[sw.start - 0.12, (sw.start + sw.top) / 2, sw.top, sw.hit - 0.04, sw.hit][i]])) < 5) && !Z.now, 'with his club drawn where it is, until the ball’s gone');
};
global.T.wait.push(painted().then(made).catch((e) => ok(false, 'his club: ' + (e && e.stack || e))));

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

  section('live swing tracker: what’s said about his swing plane');
  const m = (b, d, o) => ({ view: 'line', address: { height: 71 }, lean: { top: 0, hit: 0 }, seat: 0, head: { up: 0, top: 0, hit: 0 }, hips: {}, plane: { back: b, down: d, over: o == null ? d - b : o, n: 10 } }), say = (b, d, o) => K.checks(m(b, d, o)).find((x) => x.id === 'plane');
  eq([[2, 12], [2, 5.4], [2, 3], [-6, 0], [-14, -6], [4, -4], [12, 1], [-1, 0], [8, 9]].map(([b, d]) => { const x = say(b, d); return [x.short, x.tone, x.k]; }), [
    ['over the top', 'fix', 'top'], ['a little over', 'ok', 'top'], ['same way down', 'good', null], ['on the line', 'good', null], ['under the line', 'good', null], ['dropped under', 'good', null], ['dropped under', 'good', null], ['same way down', 'good', null], ['same way down', 'good', null]], 'over the top is over his way back and over the line; under is never a fault');
  eq([say(2, 12).text, say(4, -4).text, say(12, 1).text, say(8, 9).text], ['Your club came down about 10 inches over the way it went back, and over the line up your shaft.', 'Your club came down about 8 inches under the way it went back, the way good players’ do.', 'Your club came down about 11 inches under the way it went back.', 'Your club came down much the way it went back, over the line up your shaft.'], 'in a sentence');
  [[34, 40, 'the ball'], [-22, -10, 'your heels']].forEach(([b, d, to]) => { const x = say(b, d); ok(x.short === 'check the phone' && x.tone === 'ok' && x.skip && x.text.includes(`Move it toward ${to} until`), `farther off than a swing goes: ${x.text}`); });
  const tall = (h, b, d) => K.checks(Object.assign(m(b, d), { address: { height: h } })).find((x) => x.id === 'plane').short;
  eq([tall(71, 0, 4), tall(60, 0, 4)], ['a little over', 'over the top'], 'less is needed of a boy of 5 feet');
  const r = { m: Object.assign(m(2, 12), { tempo: { ratio: 3, back: 0.9, down: 0.3 } }), checks: K.checks(m(2, 12)) }; r.fixes = K.toFix(r.checks);
  eq([r.fixes.map((f) => f.title), K.speak(r)], [['Came over the top'], '3.0 to 1. Came over the top.'], 'the thing to work on, and out loud');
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
