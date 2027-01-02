// Tests for the live swing tracker (js/track.js): finding a swing in what the phone's camera saw, its tempo,
// how far his head and hips moved, his back angle, what's said about it, what he's told before he
// swings, and finding one in a video he's opened. The golfer is made by numbers (tests/golfer.js), so what
// really happened is known.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section } = global.T;
const K = require('../js/track.js');
const G = require('./golfer.js');
const TIPS = require('../js/tips.js');
const SW = require('../js/swing.js');

const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${got == null ? got : +got.toFixed(3)}, not within ${by} of ${want}`);
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73; // about a normal spread of 1
// What the tracker makes of a golfer: his 33 points in each picture, each a dot or so out, 60 a second.
function film(g, cam, o) {
  o = Object.assign({ fps: 60, from: 0, to: g.dur, rough: 1.2 }, o);
  const out = [];
  for (let i = Math.ceil(o.from * o.fps); i / o.fps < o.to; i++) {
    const t = i / o.fps, q = G.points(g.pose(t), cam);
    out.push({ t: t, p: q.marks.map((m) => [m.x * cam.w + bell() * o.rough, m.y * cam.h + bell() * o.rough, 0.95]), w: q.world.map((m) => [m.x, m.y, m.z]) });
  }
  return out;
}
const INCH = 0.0254, man = (o) => G.make(Object.assign({ h: 1.8, fidget: 0.2 }, o)), H = (g) => ({ height: g.h / INCH });
const swing = (o, view, f) => { const g = man(o); return { g, r: K.read(film(g, view === 'line' ? G.downLine({ left: g.g.left }) : G.faceOn({ left: g.g.left }), f), H(g)) }; };

section('live swing tracker: finding a swing and timing it');
[['face', 60], ['line', 60], ['face', 30], ['line', 30]].forEach(([view, fps]) => {
  [[0.9, 0.3], [0.75, 0.25], [1.05, 0.24]].forEach(([back, down]) => {
    const { g, r } = swing({ back, down }, view, { fps }), l = `${view === 'face' ? 'face-on' : 'down the line'}, ${fps} pictures a second, ${back} s back and ${down} s down`;
    ok(r, l + ': found'); if (!r) return;
    near(r.swing.hit, g.hit, 0.02, l + ': impact');
    near(r.swing.top, g.top, 0.05, l + ': the top');
    near(r.swing.start, g.start, view === 'face' ? 0.09 : 0.22, l + ': the start (from down the line his hands go straight at the phone first, so it shows later)');
    eq(r.m.view, view, l + ': which side the phone’s on');
    near(r.m.tempo.ratio, back / down, 0.2 * back / down, l + ': the tempo');
  });
});
{
  const { g, r } = swing({ left: true }, 'face');
  near(r.swing.hit, g.hit, 0.02, 'a left-hander’s impact');
  eq([r.m.address.to, swing({}, 'face').r.m.address.to], [-1, 1], 'the target is the way his hands don’t go first: the picture’s left for a left-hander, right for a right-hander');
  eq(r.fixes, [], 'and nothing’s wrong with it');
}
{
  // pictures missing here and there, and the odd one of somebody else
  const g = man({}), cam = G.faceOn({}), fr = film(g, cam).filter(() => rnd() > 0.25);
  for (let i = 9; i < fr.length; i += 23) fr[i] = Object.assign({}, fr[i], { p: fr[i].p.map((q) => [q[0] * 0.3 + 10, q[1] * 0.3 + 300, 0.9]) });
  const r = K.read(fr, H(g));
  ok(r && Math.abs(r.swing.hit - g.hit) < 0.02 && Math.abs(r.m.tempo.ratio - 3.4) < 0.7, 'a quarter of the pictures missing, and somebody else in a few of the rest: still found and timed');
}
{
  const { r } = swing({ back: 2.2, down: 0.9, thru: 1.4 }, 'face');
  ok(r && r.m.slow && r.checks.length > 2, 'a slow rehearsal: his body’s checked');
  ok(/doesn’t count/.test(K.tempoSay(r.m)) && K.against(r.m, { mid: 1, near: 0.1 }) === null, 'but its tempo doesn’t count');
}
{
  const { r } = swing({ top: 85 }, 'face');
  ok(r && r.m.short && r.checks.every((c) => c.id === 'head'), 'a half swing: his head only, because his hips needn’t go as far');
  eq(swing({ top: 50 }, 'face').r, null, 'a chip isn’t a swing');
}
eq(K.read([], {}), null, 'no pictures, no swing');
{
  // the top on the whole is neither early nor late, from either side
  ['face', 'line'].forEach((view) => {
    const off = [30, 60].flatMap((fps) => [[0.9, 0.3], [0.75, 0.25], [1.05, 0.24], [0.85, 0.28]].map(([back, down]) => { const { g, r } = swing({ back, down }, view, { fps }); return r.swing.top - g.top; })), mean = off.reduce((a, b) => a + b, 0) / off.length;
    near(mean, 0, 0.012, `${view === 'face' ? 'face-on' : 'down the line'}: the top, on the whole`);
  });
  // his hands turn over one another as he goes back, so how far each has gone differs by more than they're ever apart,
  // and the tracker's surer of one and then of the other; and he can hang at the top, his hands sinking a little while
  // the club finishes going back
  const inch = (g, cam) => cam.f / G.see(cam, g.pose(0.5).pelvis)[2] * INCH, move = (fr, fn) => fr.map((f) => Object.assign({}, f, { p: fn(f.p.slice(), f.t) }));
  const turned = (g, cam, fr, turn, flip) => { const r = 2.4 * inch(g, cam); return move(fr, (p, t) => { const m = [0, 1].map((i) => (p[15][i] + p[16][i]) / 2), a = Math.PI * turn * Math.max(0, Math.min(1, g.hands(t) / g.g.top)), v = [r * Math.sin(a), -r * Math.cos(a)], late = t > g.top + 0.02; p[15] = [m[0] + v[0], m[1] + v[1], flip && late ? 0.6 : 0.95]; p[16] = [m[0] - v[0], m[1] - v[1], flip && !late ? 0.6 : 0.95]; return p; }); };
  const sunk = (g, cam, fr) => { const k = inch(g, cam); return move(fr, (p, t) => p.map((q, i) => (i > 12 && i < 23 ? [q[0], q[1] - 16 * k * Math.max(0, 0.16 - Math.abs(t - g.top + 0.16)), q[2]] : q))); };
  [30, 60].forEach((fps) => [[0.95, 0.28], [0.8, 0.25]].forEach(([back, down]) => {
    const g = man({ back, down }), cam = G.downLine({}), fr = film(g, cam, { fps }), top = (x) => { const s = K.find(x, H(g)); return s && s.top; }, l = `${fps} pictures a second, ${down} s down`;
    near(top(turned(g, cam, fr, 1)), g.top, 0.014, `${l}: the top, his hands turned right over there`);
    near(top(turned(g, cam, fr, 0.6, true)), g.top, 0.014, `${l}: and with the tracker surer of one until then, and of the other after`);
    near(top(sunk(g, cam, fr)), g.top, fps === 30 ? 0.04 : 0.02, `${l}: and sinking a little before he goes`);
  }));
}
{
  // his club's own times, when js/shaft.js has them: his body's judged again by them, with his swing plane
  const { g, r } = swing({ rise: 12 }, 'line'), s = Object.assign({}, r.swing, { start: g.start + 0.02, hit: g.hit, club: true }), j = K.judge(s, H(g)), p = K.judge(s, H(g), { back: 1, down: 10, over: 9, n: 10 });
  near(r.m.tempo.back - (r.swing.top - r.swing.start), 0.2, 1e-9, 'down the line, what can’t be seen of his start by his hands is added on');
  near(j.m.tempo.back, s.top - s.start, 1e-9, 'but not when his club said when he started');
  near(j.m.tempo.ratio, g.g.back / g.g.down, 0.35, 'which is nearer');
  eq([r.checks.map((c) => c.id), j.checks.map((c) => c.id), p.checks.map((c) => c.id), p.fixes.map((f) => f.k)], [['lean', 'seat', 'head'], ['lean', 'seat', 'head'], ['lean', 'seat', 'head', 'plane'], ['top', 'stood']], 'the same checks, and his swing plane when there is one');
}

section('live swing tracker: what isn’t a swing');
const still = (g, cam, secs, move) => { // him at address, moved about
  const q = G.points(g.pose(0), cam), out = [];
  for (let i = 0; i < secs * 60; i++) { const t = i / 60; out.push({ t, p: q.marks.map((m, k) => { const d = move ? move(t, k) : [0, 0]; return [m.x * cam.w + d[0] + bell(), m.y * cam.h + d[1] + bell(), 0.95]; }), w: q.world.map((m) => [m.x, m.y, m.z]) }); }
  return out;
};
const ARMS = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22], front = G.faceOn({}), side = G.downLine({}), he = man({});
[['standing there', null], ['a waggle', (t, k) => (ARMS.includes(k) ? [9 * Math.sin(t * 9), 0] : [0, 0])], ['walking across', (t) => [Math.max(0, t - 1) * 90 - 120, 0]],
  ['hands up and slowly down', (t, k) => (ARMS.includes(k) ? [0, -130 * Math.exp(-Math.pow((t - 2) / 0.8, 2))] : [0, 0])],
  ['bending down to tee it up', (t, k) => { const b = Math.exp(-Math.pow((t - 2) / 0.35, 2)); return k < 23 ? [0, (ARMS.includes(k) ? 150 : 90) * b] : [0, 0]; }]].forEach(([what, move]) => {
  [front, side].forEach((cam) => { const fr = still(he, cam, 4, move); eq([K.find(fr, H(he)), K.swung(fr, 4, H(he))], [null, null], `${what}: no swing`); });
});

section('live swing tracker: how far he moved');
[[{ sway: -5.5, hipTop: -4 }, 'back', 5.5], [{ sway: -1, hipTop: 0 }, 'back', 1], [{ hipHit: 5 }, 'hit', 5], [{ hipHit: 1 }, 'hit', 1], [{ hipHit: -1.5 }, 'hit', -1.5]].forEach(([o, k, want]) => near(swing(o, 'face').r.m.hips[k], want, 0.9, `hips ${k}, ${JSON.stringify(o)}`));
[[{ headTop: -5 }, 'top', -5], [{ headTop: 3 }, 'top', 3], [{ headHit: -3 }, 'hit', -3], [{ headHit: 4 }, 'hit', 4]].forEach(([o, k, want]) => near(swing(o, 'face').r.m.head[k], want, 0.8, `head ${k}, ${JSON.stringify(o)}`));
near(swing({ liftHit: 4 }, 'face').r.m.head.up, 4.4, 1, 'his head coming up 4 inches');
[[{ rise: 14 }, 'hit', 14], [{ rise: 14, riseTop: 9 }, 'top', 9], [{}, 'hit', 0]].forEach(([o, k, want]) => near(swing(o, 'line').r.m.lean[k], want, 2.6, `back angle ${k}, ${JSON.stringify(o)}`));
[[{ thrustHit: 5 }, 5], [{ thrustHit: 0 }, 0], [{ thrustHit: 5, left: true }, 5]].forEach(([o, want]) => near(swing(o, 'line').r.m.seat, want, 0.9, `hips toward the ball, ${JSON.stringify(o)}`));
{
  // the inches come from his height; without it, from the tracker's idea of an average man
  const g = man({ h: 1.52 }), fr = film(g, front, { to: 1 }), dots = Math.hypot(...[0, 1].map((i) => { const a = G.see(front, [0, 1, 0.1]), b = G.see(front, [0, 1 + 10 * INCH, 0.1]); return a[i] - b[i]; })) / 10;
  near(K.scale(fr, 60) / dots, 1, 0.08, 'a boy of 5 feet: the picture’s dots in an inch');
  near(K.scale(fr) / dots, 1, 0.2, 'and without his height');
}

section('live swing tracker: what’s said about it');
const FAULTS = [['a good one', {}, 'face', []], ['a good one', {}, 'line', []],
  ['a big sway', { sway: -6.5, hipTop: -5 }, 'face', ['sway']], ['hips hung back', { hipHit: -1, hipEnd: 5.5 }, 'face', ['hang']], ['hung back, and finished there', { hipHit: -1, hipEnd: -1.5 }, 'face', ['hang']],
  ['a slide', { hipHit: 11.5, hipEnd: 11.5, stance: 0.14 }, 'face', ['slide']], ['the finish short', { hipHit: 3, hipEnd: 1 }, 'face', ['fall']],
  ['head up', { liftHit: 5 }, 'face', ['up']], ['head dropped', { liftHit: -7, dipTop: -4 }, 'face', ['dip']], ['head ahead', { headHit: 5.5 }, 'face', ['ahead']], ['head drifted back', { headTop: -7.5, headHit: -2 }, 'face', ['drift']], ['a reverse pivot', { headTop: 5, headHit: 1 }, 'face', ['over']],
  ['stood up', { rise: 17 }, 'line', ['stood']], ['stood up going back', { riseTop: 15, rise: 3 }, 'line', ['stoodTop']], ['early extension', { thrustHit: 6 }, 'line', ['thrust']]];
FAULTS.forEach(([what, o, view, want]) => { const { r } = swing(o, view); eq(r && r.fixes.map((f) => f.k), want, `${what}, ${view === 'face' ? 'face-on' : 'down the line'}`); });
{
  const seen = new Set(), names = new Set(TIPS.focus.flatMap((f) => f.drills.map((d) => d.name)));
  FAULTS.concat(FAULTS.map((f) => [f[0], Object.assign({ left: true }, f[1]), f[2]])).forEach(([, o, view]) => {
    const { r } = swing(o, view); if (!r) return;
    r.checks.forEach((c) => {
      ok(/^[A-Z].*[.]$/.test(c.text) && !/undefined|NaN|null|-\d/.test(c.text + c.short) && c.short.length <= 22 && ['good', 'ok', 'fix'].includes(c.tone), `a check’s words: ${c.short} | ${c.text}`);
    });
    r.fixes.forEach((f) => seen.add(f.k));
    ok(!/undefined|NaN|″|°/.test(K.speak(r)) && K.speak(r).length < 60, `out loud: ${K.speak(r)}`);
    ok(/[.]$/.test(K.tempoSay(r.m)), 'and its tempo, in a line');
  });
  // the swing plane's comes from js/shaft.js, once it's found his club (tests/shaft.test.js has the rest of it)
  { const r = swing({}, 'line').r; K.toFix(K.checks(Object.assign({}, r.m, { plane: { back: 1, down: 10, over: 9, n: 10 } }))).forEach((f) => seen.add(f.k)); eq(r.checks.some((c) => c.id === 'plane'), false, 'until then there’s nothing about the swing plane'); }
  eq(Object.keys(K.WHY).filter((k) => !seen.has(k)), [], 'every fault there’s advice for can come up');
  Object.keys(K.WHY).forEach((k) => {
    const w = K.WHY[k];
    ok(w[0].length <= 24 && w[1].length <= 110 && w[2].length <= 130 && /[.]$/.test(w[1]) && /[.]$/.test(w[2]), `${k}: a title, why, and what to do, short enough to read`);
    ok(w[3].length > 0 && w[3].every((d) => names.has(d)), `${k}: drills that are in tips.js (${w[3].join(', ')})`);
  });
  eq(K.speak(swing({ hipHit: -1, hipEnd: 5.5 }, 'face').r), 'Hips hung back.', 'the one thing to work on, and nothing of his tempo');
  eq(K.speak(swing({ sway: -6.5, hipTop: -5 }, 'face').r).replace(/about \d+/, 'about N'), 'Hips swayed back, about N inches.', 'with how far, in words a voice can say');
  eq(['face', 'line'].map((v) => K.speak(swing({}, v).r)), ['Body looks good.', 'Body looks good.'], 'or that there’s nothing to');
}
{
  const list = [{}, {}, { hipHit: -1, hipEnd: 5.5 }, { hipHit: -1, hipEnd: 5.5 }, { back: 2.2, down: 0.9, thru: 1.4 }].map((o) => swing(o, 'face').r), s = K.session(list);
  eq([s.n, s.timed, s.most && [s.most.k, s.most.n, s.most.of]], [5, 4, ['hang', 2, 5]], 'a session of five: four timed, and what came up most');
  near(s.tempo.mean, 3.6, 0.5, 'its tempo');
  eq(s.rows.map((r) => [r.id, r.good, r.of]), [['head', 5, 5], ['back', 5, 5], ['hit', 3, 5], ['end', 5, 5]], 'how each check has gone');
  eq(K.session([]), { n: 0, timed: 0, tempo: null, say: '', rows: [], most: null }, 'and an empty one');
  ok(/steady/.test(s.say) && /One swing/.test(K.session(list.slice(0, 1)).say), 'how steady, in words');
}

section('live swing tracker: seeing one live, from a few pictures a second');
[8, 12, 20].forEach((hz) => ['face', 'line'].forEach((view) => {
  const g = man({ wait: 2 }), cam = view === 'face' ? front : side, all = film(g, cam), ts = all.map((f) => f.t), few = [], got = new Set();
  let next = 0, sw = null, at = 0, early = false;
  for (let i = 0; i < all.length && !sw; i++) if (ts[i] >= next) { next = ts[i] + (0.75 + 0.5 * rnd()) / hz; few.push(all[i]); got.add(i); sw = K.swung(few, ts[i], H(g)); at = ts[i]; if (sw && at < g.hit + 0.3) early = true; }
  const l = `${view === 'face' ? 'face-on' : 'down the line'} at ${hz} a second`;
  ok(sw && !early && at < g.hit + 1, `${l}: seen, once he’s finished`); if (!sw) return;
  near(sw.hit, g.hit, 0.12, `${l}: roughly when`);
  const w = K.wanted(ts.filter((t) => t <= at), sw), extra = w.filter((i) => !got.has(i)).length; w.forEach((i) => got.add(i));
  ok(extra < 80 && new Set(w).size === w.length, `${l}: ${extra} more pictures to read of ${ts.length}`);
  const r = K.read([...got].sort((a, b) => a - b).map((i) => all[i]), H(g)), full = K.read(all, H(g));
  ok(r && Math.abs(r.swing.hit - full.swing.hit) < 0.012 && Math.abs(r.swing.top - full.swing.top) < 0.03, `${l}: then timed as well as from every picture`);
  eq(K.swung(few, at, Object.assign({ after: at }, H(g))), null, `${l}: and it isn’t seen twice`);
}));

section('live swing tracker: what he’s told before he swings');
{
  const cam = { w: 360, h: 640 }, at = (g, c, t, move) => still(g, c, t, move), say = (fr, more) => K.cue(fr, Object.assign({ now: fr.length ? fr[fr.length - 1].t : 0, w: cam.w, h: cam.h }, H(he), more)).k;
  const by = (x, y, k) => { const fr = at(he, front, 1); const m = [180, 320]; return fr.map((f) => Object.assign({}, f, { p: f.p.map((q) => [m[0] + (q[0] - m[0]) * (k || 1) + x, m[1] + (q[1] - m[1]) * (k || 1) + y, q[2]]) })); };
  eq([say([]), say(at(he, front, 1), { now: 5 })], ['nobody', 'nobody'], 'nobody there, or not any more');
  eq([say(at(he, front, 1)), say(at(he, side, 1))], ['ready', 'ready'], 'set up and still, from either side: swing');
  eq([say(by(0, 190)), say(by(0, -190)), say(by(0, 0, 2))], ['back', 'back', 'back'], 'his feet or his head out of the picture, or too close: step back');
  eq([say(by(0, 0, 0.4)), say(by(130, 0))], ['near', 'side'], 'too small: come closer. Off to one side: move to the middle');
  eq(say(at(he, G.faceOn({ turn: 45 }), 1)), 'turn', 'the phone at neither his chest nor his line: turn it');
  eq(say(at(he, front, 1, (t, k) => (ARMS.includes(k) ? [14 * Math.sin(t * 12), 0] : [0, 0]))), 'still', 'waggling: hold still');
  eq([say(at(he, front, 1, (t, k) => (k > 12 && k < 23 ? [k % 2 ? 70 : -70, 0] : [0, 0]))), say(film(he, front, { from: he.end + 0.4, to: he.end + 1.4 }))], ['stand', 'stand'], 'his hands apart, or up in his finish: set up');
  // how much room his club has, from down the line: he's told, and never stopped
  const small = (cm, x, y, o) => { const fr = still(o || he, cm, 1).map((f) => Object.assign({}, f, { p: f.p.map((q) => [q[0] + x, q[1] + y, q[2]]) })), k = K.cue(fr, Object.assign({ now: fr[fr.length - 1].t, w: cam.w, h: cam.h }, H(he))); return `${k.k}: ${k.small}`; }, room = 'ready: Whenever you’re ready.';
  const lefty = man({ left: true }), mirror = G.downLine({ left: true });
  eq([small(side, 40, 60), small(side, -10, 60), small(side, 40, -75), small(mirror, -40, 60, lefty), small(mirror, 10, 60, lefty)], [room, 'ready: With more room behind you, it can see more of your club.', 'ready: With more room over your head, it can see more of your club.', room, 'ready: With more room behind you, it can see more of your club.'], 'down the line it says when there’s too little room behind him or over him for his club');
  eq([small(front, 0, 40), small(front, -50, -40)], [room, room], 'face-on it doesn’t');
  const c = K.cue(at(he, front, 1), Object.assign({ now: 0.99, w: 360, h: 640 }, H(he))), a = K.stance(c.still, he.h / INCH, 0), b = K.stance(at(he, side, 1), he.h / INCH, 0), bl = K.stance(at(man({ left: true }), G.downLine({ left: true }), 1), he.h / INCH, 0);
  eq([a.view, a.to, b.view, b.to, bl.to], ['face', 0, 'line', 1, -1], 'the lines: face-on nobody knows the target’s side yet; down the line the ball’s is where his hands hang');
  ok(['nobody', 'back', 'near', 'side', 'stand', 'still', 'turn', 'ready'].every((k) => fs.readFileSync(path.join(__dirname, '../js/track.js'), 'utf8').includes(`say('${k}'`)), 'every one of them is there to be said');
  // a slow swing against the lines
  const slow = man({ sway: -7, hipTop: -6, back: 2.5, down: 1.2 }), up = man({ rise: 16, thrustHit: 6, back: 2.5, down: 1.2 });
  const one = (g, cm, t, to) => { const s = K.stance(film(g, cm, { to: 1 }), g.h / INCH, to); return K.live(film(g, cm, { from: t, to: t + 0.02 })[0], s); };
  eq([one(slow, front, 0.5, 1).say, one(slow, front, slow.start + 1.5, 1)], ['', { head: false, hips: true, back: false, say: 'Hips 7″ back' }], 'inside the lines at address; his hips past the back one going back');
  ok(/Hips 7″ over/.test(one(slow, front, slow.start + 1.5, 0).say) || one(slow, front, slow.start + 1.5, 0).say === '', 'not knowing the target’s side, it doesn’t say back or forward');
  const lost = one(up, side, up.hit, 1); ok(lost.back && lost.hips && lost.say, 'down the line: standing up and moving in turn both lines');
  // through a whole one: his head comes up at the finish, as it should, and by then nobody's counting
  [[front, 'face-on'], [side, 'down the line']].forEach(([cm, name]) => {
    const g = man({ back: 2.2, down: 1, thru: 1.6 }), fr = film(g, cm, { hz: 15 }), s = K.stance(fr.filter((f) => f.t < 0.9), g.h / INCH, 1), st = {}, out = fr.filter((f) => f.t >= g.start).map((f) => ({ t: f.t, r: K.live(f, s, st), free: K.live(f, s) }));
    eq(out.filter((x) => x.r.say).length, 0, `${name}: a good slow swing turns nothing orange, start to finish`);
    ok(st.up && st.past && out.some((x) => x.t > g.hit + 0.3 && x.free.say), `${name}: though his head's well out of its circle by the finish`);
    // a real one on a slow phone, which never sees his hands at the ball
    [8, 12, 20].forEach((hz) => {
      const f = man({ rise: 14 }), all = film(f, cm, { hz }), s2 = K.stance(all.filter((x) => x.t < 0.9), f.h / INCH, 1), s3 = {}, seen = all.filter((x) => x.t >= f.start && Math.abs(x.t - f.hit) > 0.07).map((x) => ({ t: x.t, r: K.live(x, s2, s3) }));
      eq(seen.filter((x) => x.r.say && x.t > f.hit + 0.08 + 1 / hz).length, 0, `${name}, ${hz} pictures a second and none at the strike: nothing’s said once the ball’s gone`);
    });
  });
}

section('live swing tracker: playing it back');
[{ start: 10, top: 10.9, hit: 11.2, end: 12 }, { start: 3, top: 5.4, hit: 6.3, end: 7.8 }].forEach((s, slow) => {
  const r = K.reel(s), at = []; for (let u = 0; u < r.len; u += 0.02) at.push(r.at(u));
  ok(at.every((t, i) => !i || t >= at[i - 1]) && at[0] === s.start - 0.25 && Math.abs(at[at.length - 1] - s.end - 0.2) < 0.01, 'from just before he starts to just after he finishes, never backward');
  const spent = (a, b) => at.filter((t) => t >= a && t <= b).length * 0.02;
  near(spent(s.top - 1e-9, s.top + 1e-9), 0.6, 0.05, 'it stops at the top'); near(spent(s.hit - 1e-9, s.hit + 1e-9), 1, 0.05, 'and at impact');
  near(r.len, slow ? 8 : 10.8, 1.5, slow ? 'a slow swing isn’t slowed much more' : 'about ten seconds in all');
  ok([s.start, s.top - 0.1, s.hit - 0.1, s.hit + 0.2, s.end].every((t) => Math.abs(r.at(r.to(t)) - t) < 1e-6) && r.to(99) === r.len, 'and back from a moment to when it’s shown');
  eq([s.start - 0.2, s.start + 0.3, s.top, s.hit - 0.1, s.hit, s.hit + 0.3, s.end].map((t) => K.moment(s, t)), ['Address', 'Going back', 'Top', 'Coming down', 'Impact', 'Following through', 'Finish'], 'each part of it named');
});

section('live swing tracker: pictures in between, and the camera’s clock');
{
  const fr = [{ t: 1, p: [[0, 0, 0.9], [10, 0, 1]] }, { t: 2, p: [[10, 20, 0.5], [10, 40, 1]] }];
  eq([K.between(fr, 1.5), K.between(fr, 0), K.between(fr, 9)], [[[5, 10, 0.5], [10, 20, 1]], fr[0].p, fr[1].p].map((x, i) => (i === 1 ? x.map((q, j) => [q[0], q[1], Math.min(q[2], fr[1].p[j][2])]) : x)), 'halfway between two pictures, and the ends');
  eq(K.between([], 1), null, 'none to go between');
  const jit = [0, 0.018, 0.031, 0.052, 0.066], c = [5, 5.0167, 5.0333, 5.05, 5.0667];
  eq(K.clock(jit.map((n, i) => ({ now: n, cam: c[i] }))).map((t) => Math.round((t - K.clock(jit.map((n, i) => ({ now: n, cam: c[i] })))[0]) * 1e4)), [0, 167, 333, 500, 667], 'the camera’s own times, when they run like the phone’s');
  eq(K.clock(jit.map((n) => ({ now: n, cam: 5 }))), jit, 'standing still: the phone’s');
  eq(K.clock(jit.map((n, i) => ({ now: n, cam: i ? c[i] : undefined }))), jit, 'left out: the phone’s');
  eq(K.clock([0, 1, 2].map((n) => ({ now: n, cam: n * 2 }))), [0, 1, 2], 'running at another speed: the phone’s');
}

section('live swing tracker: which side the phone’s on');
{
  // which side the phone's on, by how far round from it he's standing
  const seenAt = (view, turn, o) => { const g = man(o || {}), cam = (view === 'face' ? G.faceOn : G.downLine)({ turn, left: g.g.left }); return K.viewOf(film(g, cam, { to: 1 })); };
  eq([-20, -10, 0, 10, 20].map((t) => seenAt('face', t)), Array(5).fill('face'), 'the phone up to 20 degrees off square to his chest: still face-on');
  eq([-20, -10, 0, 10, 20].map((t) => seenAt('line', t)), Array(5).fill('line'), 'and up to 20 off his target line: still down the line');
  eq([[-45, 'face'], [45, 'face'], [45, 'line']].map(([t, v]) => seenAt(v, t)), ['', '', ''], 'halfway round: neither, so his body isn’t measured');
  eq([seenAt('face', 0, { left: true }), seenAt('line', 0, { left: true })], ['face', 'line'], 'a left-hander the same');
}

// ----- One he's opened: not live, maybe minutes long, maybe slowed down, maybe with two swings in it -----
// It, the way js/app.js hands it over. men: who swings in it one after another, with nobody there for 0.7 s after each; before
// and after: with nobody there either (all in real seconds); slow: how many times slower than that it plays. see() reads the
// pictures it's asked for, and gives back all that have been read so far. → { ts, see, real: the swings in the video's own
// seconds, n(): how many it's read, o: what film() wants told }
function video(men, view, o) {
  o = Object.assign({ fps: 30, slow: 1, before: 0, after: 0 }, o);
  const ts = [], who = [], had = new Map(), cam = (view === 'line' ? G.downLine : G.faceOn)({});
  let end = o.before;
  const real = men.map((m) => { const g = man(m), from = end; who.push([from, from + g.dur, g]); end += g.dur + 0.7; return Object.fromEntries(['start', 'top', 'hit', 'end'].map((k) => [k, (from + g[k]) * o.slow])); });
  end += o.after - (men.length ? 0.7 : 0);
  for (let i = 0; i / o.fps < end * o.slow; i++) ts.push(i / o.fps);
  const see = async (l) => {
    l.filter((i) => !had.has(i)).forEach((i) => { const t = ts[i] / o.slow, m = who.find((x) => t >= x[0] && t < x[1]), q = m && G.points(m[2].pose(t - m[0]), cam); had.set(i, q && { t: ts[i], p: q.marks.map((k) => [k.x * cam.w + bell() * 1.2, k.y * cam.h + bell() * 1.2, 0.95]), w: q.world.map((k) => [k.x, k.y, k.z]) }); });
    return Array.from(had).filter((x) => x[1]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  };
  return { ts, see, real, n: () => had.size, o: { height: 1.8 / INCH, fps: o.fps, speed: (m) => SW.slowOf(m, o.fps) } };
}
const look = async (men, view, vo, fo) => { const v = video(men, view, vo); return { v, r: await K.film(v.ts, v.see, Object.assign({}, v.o, typeof fo === 'function' ? fo(v.real) : fo)) }; };
global.T.wait.push(async () => {
  section('swing videos: finding his swing in one');
  for (const [view, fps, slow, m] of [['face', 30, 1], ['line', 30, 1], ['line', 60, 1], ['line', 240, 1], ['face', 30, 4], ['line', 30, 4], ['line', 30, 4, { back: 1.05, down: 0.33 }], ['face', 30, 4, { back: 0.7, down: 0.22 }], ['face', 30, 8], ['line', 30, 8]]) {
    const { v, r } = await look([m || {}], view, { fps, slow }), w = v.real[0], l = `${view === 'face' ? 'face-on' : 'down the line'}, ${fps} pictures a second${slow > 1 ? `, ${slow} times slower than he swung` : ''}${m ? ` (${m.back} s back, ${m.down} s down)` : ''}`;
    ok(r, l + ': found'); if (!r) continue;
    eq([r.slow, r.hits.length], [slow, 1], l + ': one swing, and how slowed down it is');
    near(r.swing.hit, w.hit / slow, 0.025, l + ': impact, in real seconds'); near(r.hits[0], w.hit, 0.025 * slow, l + ': and in the video’s own');
    near(r.swing.top, w.top / slow, 0.05, l + ': the top');
    near(r.swing.start, w.start / slow, view === 'face' ? 0.09 : 0.22, l + ': the start');
    ok(v.n() < 230, `${l}: without reading all of it (${v.n()} of ${v.ts.length})`);
  }
  const two = [{}, { back: 0.95, down: 0.31 }], say = ({ v, r }) => r && [v.real.findIndex((x) => Math.abs(x.hit - r.swing.hit * r.slow) < 0.03 * r.slow), r.hits.length, r.hits.every((t, i) => Math.abs(t - v.real[i].hit) < 0.05 * r.slow)];
  eq([say(await look(two, 'line')), say(await look(two, 'face', { slow: 4 }))], [[1, 2, true], [1, 2, true]], 'two swings: the last one, because a practice swing comes first, and when both were');
  eq([say(await look(two, 'line', {}, (w) => ({ mark: w[0].hit }))), say(await look(two, 'line', {}, (w) => ({ heard: [w[0].hit] })))], [[0, 2, true], [0, 2, true]], 'the first, when that’s the one he’s marked, or the one the strike was heard in');
  {
    // two minutes of it, with one swing 70 s in
    const long = { before: 30, after: 40 }, at = (o) => look([{ wait: 40 }], 'line', long, o), a = await at(), b = await at({ from: 60, to: 85 }), c = await at({ from: 5, to: 28 });
    ok(say(a)[0] === 0 && a.v.n() < 260, `two minutes long: found, from ${a.v.n()} of its ${a.v.ts.length} pictures`);
    eq([say(b), c.r], [[0, 1, true], null], 'told where to look: found there, or not at all');
  }
  eq([(await look([], 'line', { before: 12 })).r, (await look([{ wait: 12, top: 3 }], 'line')).r, (await look([{ wait: 12, top: 3 }], 'face', { slow: 4 })).r], [null, null, null], 'nobody in it, or somebody who only stands there: no swing');
  {
    const said = await look([{}], 'line', { slow: 8 }, { slow: 8 }); eq([said.r.slow, say(said)[0]], [8, 0], 'how slowed down it is, when he’s said so himself');
    // his own marks
    const his = await look([{}], 'line', { slow: 4 }, (w) => ({ marks: w[0] })), odd = { start: 5.2, top: 7.6, hit: 8.4, end: 11 }, other = await look([{}], 'line', { slow: 4 }, { marks: odd });
    eq([his.r.slow, say(his)[0]], [4, 0], 'all of it marked by him: only his body’s looked for');
    eq([other.r.slow, ['start', 'top', 'hit', 'end'].map((k) => +(other.r.swing[k] * 4).toFixed(3))], [4, [5.2, 7.6, 8.4, 11]], 'and marked where it can’t see a swing, his times stand');
    ok(other.r.swing.hands.length === other.r.swing.frames.length && K.measure(other.r.swing, other.v.o).address.view === 'line', 'with his body measured by them');
    eq(K.marked(other.r.swing.frames.slice(0, 6), odd, {}), null, 'but not from next to nothing');
  }
  {
    // kept with the video, and back
    const { v, r } = await look([{ headHit: 6 }], 'face', { slow: 4 }), p = K.pack(r.swing), u = K.unpack(p), told = (s) => K.judge(s, v.o).checks.map((c) => [c.id, c.short, c.tone]);
    ok(told(r.swing).length > 2 && told(r.swing).some((c) => c[2] === 'fix'), 'what’s wrong with one is said'); eq(told(u), told(r.swing), 'and the same when it’s been put away and got out again');
    eq([Object.keys(p).filter((k) => ArrayBuffer.isView(p[k])), p.p.length, u.frames.length, u.frames.filter((f) => f.w).length * 99], [['p', 'w'], r.swing.frames.length * 99, r.swing.frames.length, p.w.length], 'as plain numbers, and in metres only from while he stood still');
    ok(p.p.byteLength + p.w.byteLength < 9e4, `which is small (${Math.round((p.p.byteLength + p.w.byteLength) / 1000)} kB)`);
  }
  {
    const ts = Array.from({ length: 3600 }, (_, i) => i / 30), a = K.skim(ts, -Infinity, Infinity), b = K.skim(ts, 20, 24).map((i) => ts[i]);
    eq([a.length, a[0], a[1] - a[0], b.length, b[0], b[1] - b[0] >= 0.4 - 1e-3], [60, 0, 60, 11, 20, true], 'looked over first: 60 pictures of two minutes of it, or one every 0.4 s of a few');
    const up = (t) => { const p = G.points(man({}).pose(t < 50 || t > 51 ? 0 : 2.3), G.faceOn({})); return { t, p: p.marks.map((m) => [m.x * 324, m.y * 576, 1]) }; }, near2 = K.closer(ts, a.map((i) => up(ts[i])), 1).map((i) => ts[i]);
    ok(near2.length > 10 && near2.length < 40 && near2.every((t) => t > 48 && t < 53), `then round where his hands were up (${near2.length} pictures, from ${near2[0]} to ${near2[near2.length - 1]} s)`);
  }
});

section('live swing tracker: a beat to swing to');
{
  const was = seed; // (put back at the end: the ones above that are still to run go on from it)
  eq(K.PACES.map((p) => [p.id, +(p.back / p.down).toFixed(6), +p.all.toFixed(2)]), [['18/6', 3, 0.8], ['21/7', 3, 0.93], ['24/8', 3, 1.07], ['27/9', 3, 1.2]], 'four paces, every one of them three to one');
  eq(['21/7', '', '9/3', undefined].map((id) => K.pace(id).id), ['21/7', '24/8', '24/8', '24/8'], 'the one he picked, or the third when he hasn’t');
  K.PACES.forEach((p) => {
    const n = K.notes(p);
    eq(n.map((x) => x.k), ['tick', 'tick', 'start', 'top', 'hit'], `${p.id}: two ticks, then the start, the top and the ball`);
    [p.back, p.back, p.back, p.down].forEach((gap, i) => near(n[i + 1].at - n[i].at, gap, 1e-9, `${p.id}: the gap after note ${i + 1}`));
    near(p.again / p.back, 6, 1e-9, `${p.id}: the next time through comes in on the beat`);
    ok(p.again - n[4].at > 1.5, `${p.id}: with time to breathe before it`);
  });
  // his own pace, from the numbers kept of his swings
  const k = (b, d, more) => Object.assign({ b, d }, more), mine = (l) => { const r = K.paceOf(l); return r && [r.id, +r.mid.toFixed(2)]; };
  eq([mine([]), mine([k(0.9, 0.3), k(0.9, 0.3)])], [null, null], 'his own pace takes three swings to know');
  eq(mine([k(0.62, 0.22), k(2, 0.9, { slow: 1 }), k(0.66, 0.22), k(0.4, 0.2, { short: 1 }), k(0.9, 0.3)]), ['21/7', 0.88], 'the middle one of them, slow ones and half swings left out');
  eq(mine(Array(40).fill(k(0.6, 0.2)).concat(Array(30).fill(k(0.9, 0.3)))), ['27/9', 1.2], 'and it’s how he swings lately');
  // how a swing went against it: the time from start to hit
  const m = (all, more) => Object.assign({ view: 'face', club: true, slow: false, tempo: { back: all * 0.75, down: all * 0.25, ratio: 3 } }, more), p = K.pace('24/8'), on = (all, more) => { const r = K.onBeat(m(all, more), p); return r && r.short; };
  eq(K.onBeat(m(1.05), p), { on: true, short: 'On the beat', text: 'On the beat: 1.05 s from start to hit, and it’s 1.07.', say: 'on the beat' }, 'on it');
  eq(K.onBeat(m(0.84), p), { on: false, short: 'Beat: 0.2 s quick', text: '0.2 s quicker than the beat: 0.84 s from start to hit, and it’s 1.07.', say: 'quicker than the beat' }, 'quicker');
  eq([on(1.37), K.onBeat(m(1.37), p).say], ['Beat: 0.3 s slow', 'slower than the beat'], 'slower');
  eq([0.98, 0.96, 1.15, 1.18].map((t) => on(t)), ['On the beat', 'Beat: 0.1 s quick', 'On the beat', 'Beat: 0.1 s slow'], 'timed by his club head, within a tenth of a second is on it');
  eq([0.93, 0.9, 1.2, 1.23].map((t) => on(t, { club: false })), ['On the beat', 'Beat: 0.2 s quick', 'On the beat', 'Beat: 0.2 s slow'], 'by his hands there’s a little more room, because they’re a little less sure');
  eq([on(1.07, { slow: true }), on(1.07, { club: false, view: 'line' }), on(1.07, { club: false, view: '' }), on(1.07, { view: 'line' })], [null, null, null, 'On the beat'], 'nothing said of a slow one, or when his start couldn’t be seen');
  const loud = (x, o) => K.speak({ m: x, fixes: [], checks: [] }, o);
  eq([loud(m(1.05), { beat: K.onBeat(m(1.05), p) }), loud(m(0.8), { beat: K.onBeat(m(0.8), p) }), loud(m(0.8, { slow: true }), { beat: null })], ['On the beat.', 'Quicker than the beat.', ''], 'out loud');
  // his own usual one: every golfer's is different, so there's nothing to say of it until he has one
  const own = (n, all, by, more) => Array.from({ length: n }, (_, i) => Object.assign({ v: 'face', b: 0.75 * all + (i % 3 - 1) * (by || 0), d: 0.25 * all }, more)), is = (l) => { const u = K.usual(l); return u && [+u.mid.toFixed(2), +u.near.toFixed(2), u.n]; };
  eq([is([]), is(own(11, 1.1)), is(own(12, 1.1))], [null, null, [1.1, 0.12, 12]], 'a dozen full swings make a usual tempo');
  eq([is(own(30, 1.1, 0.06)), is(own(30, 1.1, 0.2))], [[1.1, 0.22, 30], null], 'most of them alike: with more between his own, more is still his; all over the place, there’s none yet');
  eq([is(own(20, 1.1, 0, { slow: 1 })), is(own(20, 1.1, 0, { short: 1 })), is(own(20, 1.1, 0, { v: 'line' })), is(own(20, 1.1, 0, { v: 'line', club: 1 })), is(own(20, 1.1, 0, { v: 'line', ball: 1 })), is([null, {}, 7].concat(own(12, 1.1)))], [null, null, null, [1.1, 0.12, 20], [1.1, 0.12, 20], [1.1, 0.12, 12]], 'only ones that were timed well: not slow ones or half swings, nor from down the line by his hands alone');
  eq(is(own(60, 1.4).concat(own(40, 1))), [1, 0.12, 40], 'and it’s how he swings lately');
  const u = K.usual(own(20, 1.1)), vs = (all, more) => K.against(m(all, more), u);
  eq([vs(1.15), vs(0.9), vs(1.3)].map((x) => [x.k, x.short, x.say]), [['same', 'Usual tempo', ''], ['quick', 'Quicker than usual', 'Quicker than your usual tempo.'], ['slow', 'Slower than usual', 'Slower than your usual tempo.']], 'against his own: only out loud when it’s off');
  eq([vs(1.15).text, vs(0.9).text], ['1.15 s from start to hit, the same as usual.', '0.90 s from start to hit, quicker than usual: that’s 1.10 s.'], 'and in numbers');
  eq([vs(0.9, { slow: true }), vs(0.9, { short: true }), vs(0.9, { club: false, view: 'line' }), K.against(m(0.9), null)], [null, null, null, null], 'nothing of a slow one, a half swing, one that couldn’t be timed, or with no usual to go by');
  eq([loud(m(1.15), { own: vs(1.15) }), loud(m(0.9), { own: vs(0.9) }), loud(m(0.9), { own: vs(0.9), beat: K.onBeat(m(0.9), p) })], ['', 'Quicker than your usual tempo.', 'Quicker than the beat.'], 'out loud, and the beat’s in its place when he’s swinging to one');
  // swings drawn on each beat and two paces off it, read from the pictures
  [30, 60].forEach((fps) => K.PACES.forEach((q, i) => {
    const r = swing({ back: q.back, down: q.down }, 'face', { fps }).r, other = K.PACES[(i + 2) % 4], w = K.onBeat(r.m, other);
    ok(K.onBeat(r.m, q).on && !w.on && /quick/.test(w.short) === i < 2, `${fps} pictures a second: one swung to ${q.id} is on it, and ${i < 2 ? 'quicker' : 'slower'} than ${other.id}`);
    ok(r.m.club === false && r.checks.every((c) => c.id !== 'beat'), 'it’s not one of the checks');
  }));
  const fr = (c) => still(he, c, 1), cue = (c, more) => K.cue(fr(c), Object.assign({ now: 0.99, w: 360, h: 640 }, H(he), more)).small;
  eq([cue(front, { beat: true }), cue(front, {}), cue(front, { beat: false })], ['Start back on the low note.', 'Whenever you’re ready.', 'Whenever you’re ready.'], 'set up, he’s told what to go on');
  seed = was;
}
