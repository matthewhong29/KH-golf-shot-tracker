// Tests for the course in 3D (js/scene.js): what the ground is made of, a shot laid over the real ground,
// the cameras, the shade, the pace it's drawn at and the pictures it's painted with. The drawing itself
// needs a browser (scripts/scene-check.js). With the clip's turf (js/club.js) and the made-up tee boxes.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, wait } = global.T;
const SC = require('../js/scene.js');
const FL = require('../js/flight.js');
const GM = require('../js/game.js');
const CO = require('../js/courses.js');
const CC = require('../js/club.js');
const C = require('../js/core.js');

const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${got}, not within ${by} of ${want}`);
const all = (list, f, label) => { const bad = list.filter((x) => !f(x)); ok(!bad.length, `${label}${bad.length ? ': not ' + JSON.stringify(bad.slice(0, 4)) : ''}`); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

section('3D: what the ground is made of');
{
  eq([SC.toByte(-99), SC.toByte(-8), SC.toByte(0), SC.toByte(4), SC.toByte(8), SC.toByte(99)], [0, 0, 128, 191, 255, 255], 'a distance in a byte: 8 yds outside to 8 yds inside');
  // every spot's distance to a shape's edge, against the plain way of working it out
  const rnd = FL.rng(5), poly = Array.from({ length: 11 }, (_, i) => { const a = i / 11 * 2 * Math.PI, r = 9 + 22 * rnd(); return [40 + r * Math.cos(a) * 1.7, 34 + r * Math.sin(a)]; });
  const g = { x0: 0, z0: 0, step: 1, nx: 90, nz: 70 }, got = new Map();
  SC.eachNear(g, poly, 8, (q, d) => got.set(q, d));
  const plain = (x, z) => {
    let best = 1e9, inside = false;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez)));
      best = Math.min(best, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
      if ((a[1] > z) !== (b[1] > z) && x < a[0] + ex * (z - a[1]) / ez) inside = !inside;
    });
    return Math.max(-8, Math.min(8, inside ? best : -best));
  };
  let worst = 0, missed = 0;
  for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
    const want = plain(i, j), v = got.get(j * g.nx + i);
    if (v == null) { if (want > -7.99) missed++; } else worst = Math.max(worst, Math.abs(v - want));
  }
  ok(worst < 1e-4 && !missed, `${got.size} spots round an awkward shape: each its true distance from the edge (at worst ${worst.toExponential(1)} off, ${missed} missed)`);

  // a little course of its own, on a slope
  const box = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const round = (x, z, r) => Array.from({ length: 24 }, (_, i) => [x + r * Math.cos(i * Math.PI / 12), z + r * Math.sin(i * Math.PI / 12)]);
  const slope = (x, z) => 0.05 * z + 0.02 * x;
  const m = SC.groundMaps({ box: [0, 0, 120, 200], height: slope, fairways: [{ poly: box(30, 30, 70, 150), spine: { pts: [{ x: 50, z: 30, s: 0 }, { x: 50, z: 90, s: 60 }, { x: 50, z: 150, s: 120 }] } }],
    greens: [{ poly: round(50, 172, 12) }], tees: [{ poly: box(45, 8, 55, 16) }], bunkers: [{ poly: round(80, 165, 7) }], ponds: [{ poly: round(100, 60, 12) }], boundary: box(5, 2, 115, 198) }, 1);
  const at = (x, z) => z * m.nx + x, layer = (map, c, x, z) => map[at(x, z) * 4 + c];
  eq([[50, 90], [50, 172], [80, 165], [100, 60]].map(([x, z]) => [0, 1, 2, 3].filter((c) => layer(m.m1, c, x, z) > 128)), [[0], [1], [2], [3]], 'the fairway, the green, the bunker and the pond, each only itself');
  eq([layer(m.m2, 0, 50, 12) > 128, layer(m.m2, 3, 50, 90), layer(m.m2, 3, 2, 90) < 128], [true, 255, true], 'the tee box; inside the boundary and outside it');
  near(layer(m.m1, 0, 34, 90), 128 + 4 * 127.5 / 8, 1, '4 yds inside the fairway’s edge');
  near(layer(m.m1, 0, 27, 90), 128 - 3 * 127.5 / 8, 1, '3 yds outside it');
  const spots = (x, z, r) => { const out = []; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (i * i + j * j <= r * r) out.push(m.h[at(x + i, z + j)]); return out; };
  const green = spots(50, 172, 10);
  ok(Math.max(...green) - Math.min(...green) < 0.01, 'the green is level');
  near(green[0], slope(50, 172) + 0.2, 0.05, 'a touch above the ground round it');
  near(m.yAt(50, 120), slope(50, 120), 1e-4, 'the fairway keeps the ground’s own height');
  near(m.yAt(50.5, 120.5), slope(50.5, 120.5), 1e-4, 'and so do spots between the grid’s');
  ok(m.h[at(80, 165)] < slope(80, 165) - 0.4 && m.h[at(80, 173)] > slope(80, 173), 'a bunker sinks, below a lip that stands a little proud');
  ok(m.h[at(100, 60)] < slope(100, 60) - 0.25, 'water sits under its bank');
  // which way the ground faces: a slope up to the north and east faces south and west
  ok(m.nrm[at(50, 120) * 2] < 128 && m.nrm[at(50, 120) * 2 + 1] < m.nrm[at(50, 120) * 2], 'the way the ground faces');

  const stripes = Array.from({ length: 400 }, (_, i) => SC.mown(i * 0.1 - 20, 5));
  ok(stripes.every((v) => v >= 0 && v <= 1) && stripes.filter((v) => v > 0.6).length > 120 && stripes.filter((v) => v < 0.4).length > 120, 'a fairway is mown in light and dark stripes');
  near(SC.mown(2, 5), SC.mown(2 + 2 * SC.MOW.along, 5), 1e-9, 'that come round again two stripes on');
}

section('3D: the real courses');
const mowBox = (p, x, z) => p.some((o) => GM.inPoly(o.poly || o, x, z));
const worlds = {};
CO.list.forEach((c) => {
  const course = CO.get(c.id), H1 = GM.buildHole(course, 1, course.tees[0].id), boxes = GM.madeBoxes(course);
  // as the page makes it (SC.make): with the tee boxes the map lacks
  const G = Object.assign({}, H1.ground, { tees: H1.ground.tees.concat(boxes) });
  const W = worlds[c.id] = SC.worldOf(course, G), yAt = W.maps.yAt;
  W.sun = SC.sunFor(0, 1);
  const holes = [];
  course.holes.forEach((h) => course.tees.forEach((t) => holes.push(GM.buildHole(course, h.n, t.id))));
  eq(boxes.length, { 'harding-park': 4, 'edgewood-tahoe': 19, 'sharp-park': 19, 'lincoln-park': 2, 'poplar-creek': 0, 'crystal-springs': 0 }[c.id], `${c.name}: tee boxes made where the map has none`);
  all(holes, (H) => mowBox(G.tees, H.start.x, H.start.z), `${c.name}: every tee shot is hit from a tee box`);
  all(holes.filter((H) => H.tee === course.tees[0].id), (H) => {
    const p = H.green.poly, ys = [];
    for (let k = 0; k < 40; k++) { const a = k * 2.4, r = 1.2 * Math.sqrt(k), x = H.green.x + r * Math.cos(a), z = H.green.z + r * Math.sin(a); if (GM.inPoly(p, x, z)) ys.push(yAt(x, z)); }
    return ys.length > 20 && Math.max(...ys) - Math.min(...ys) < 0.12;
  }, `${c.name}: every green is level`);
  ok(Array.from(W.maps.h).every(Number.isFinite), `${c.name}: ${W.maps.nx * W.maps.nz} heights, every one a number`);
  const M = W.maps, wet = (x, z) => { const i = Math.round((x - M.x0) / M.step), j = Math.round((z - M.z0) / M.step); return i < 0 || j < 0 || i >= M.nx || j >= M.nz ? 0 : M.m1[(j * M.nx + i) * 4 + 3]; };
  // (a real one by the fence is kept to the nearest yard, so it can come out just inside)
  const onFence = (t) => G.boundary.some((a, i) => { const b = G.boundary[(i + 1) % G.boundary.length], ex = b[0] - a[0], ez = b[1] - a[1], u = Math.max(0, Math.min(1, ((t.x - a[0]) * ex + (t.z - a[1]) * ez) / (ex * ex + ez * ez))); return Math.hypot(t.x - a[0] - ex * u, t.z - a[1] - ez * u) < 1; });
  all(W.more, (t) => (!GM.inPoly(G.boundary, t.x, t.z) || (c.surveyed && onFence(t))) && wet(t.x, t.z) <= 118 && t.h > (c.surveyed ? 2.5 : 3) && t.r > 0.5,
    `${c.name}: ${W.more.length} more trees for looks, none of them on the course or in the water`);

  // the view he aims from, off every tee and from out on every hole
  const bad = { under: [], ball: [], sky: [], aim: [], seen: [] };
  holes.forEach((H) => {
    const pin = GM.pinFor(H, 7), from = [H.start, H.at(H.L * 0.35), H.at(H.L * 0.72), H.at(Math.max(0, H.L - 45))];
    [[390, 585, 0.45], [390, 410, null], [1100, 620, 0.5], [390, 307, null], [320, 397, 0.19]].forEach(([w, h, low]) => from.forEach((b, i) => {
      const to = i ? pin : H.at(Math.min(H.L, 215)), cam = SC.behindCam(yAt, b, to, w, h, low), q = FL.project(cam, b.x, yAt(b.x, b.z) + 0.03, b.z), a = FL.project(cam, to.x, yAt(to.x, to.z), to.z), id = `${H.n} ${H.tee} ${i} ${w}x${h}`;
      if (cam.y < yAt(cam.x, cam.z) + 1) bad.under.push(id);
      if (!q || Math.abs(q.x - w / 2) > 2 || Math.abs(q.y - h / 2 * (1 + (low == null ? 0.7 : low))) > 6) bad.ball.push(id + ' ' + (q && [Math.round(q.x), Math.round(q.y)]));
      if (FL.horizonY(cam) < 8) bad.sky.push(id + ' ' + Math.round(FL.horizonY(cam)));
      if (!a || Math.abs(a.x - w / 2) > 2 || a.y > h) bad.aim.push(id);
      if (!SC.sees(cam, yAt, b.x, b.z, 0.05)) bad.seen.push(id);
    }));
  });
  const n = holes.length * 20;
  Object.entries({ under: 'the camera is over the ground', ball: 'the ball sits where the pad’s ball is', sky: 'there’s sky over the hole', aim: 'the aim is straight ahead', seen: 'no rise hides the ball' })
    .forEach(([k, say]) => ok(!bad[k].length, `${c.name}, ${n} views from behind the ball: ${say}${bad[k].length ? ` (not ${bad[k].length}: ${bad[k].slice(0, 5).join('; ')})` : ''}`));

  // the flyover, and a putt's camera
  const fly = [], putt = [];
  holes.forEach((H) => {
    const pin = GM.pinFor(H, 3), f = SC.flyover(H, pin, yAt, 390, 585);
    for (let k = 0; k <= 40; k++) { const cam = f.at(f.T * k / 40); if (![cam.x, cam.y, cam.z, cam.pitch, cam.yaw].every(Number.isFinite) || cam.y < yAt(cam.x, cam.z) + 2) fly.push(`${H.n} ${H.tee} at ${k}/40`); }
    const q = FL.project(f.at(f.T), pin.x, yAt(pin.x, pin.z), pin.z), q0 = FL.project(f.at(0), H.start.x, yAt(H.start.x, H.start.z), H.start.z);
    if (!q || q.x < 78 || q.x > 312 || q.y < 60 || q.y > 525) fly.push(`${H.n} ${H.tee} ends off its flag`);
    if (!q0) fly.push(`${H.n} ${H.tee} doesn’t start behind the tee`);
    [2, 9, 40].forEach((ft) => {
      const b = FL.offsetPoint(pin.x, pin.z, 1.1, ft / 3, 0), cam = SC.puttCam(yAt, b, pin, 390, 585, 0, 0.45), o = FL.project(cam, b.x, yAt(b.x, b.z), b.z), p = FL.project(cam, pin.x, yAt(pin.x, pin.z), pin.z);
      if (!o || !p || Math.abs(o.x - 195) > 2 || Math.abs(p.x - 195) > 2 || !(p.y < o.y) || p.y < 100 || o.y > 480) putt.push(`${H.n} ${ft} ft`);
    });
  });
  ok(!fly.length, `${c.name}: every flyover starts behind its tee, stays over the ground and ends at its flag${fly.length ? ' (not ' + fly.slice(0, 5).join('; ') + ')' : ''}`);
  ok(!putt.length, `${c.name}: every putt’s ball and hole are in the picture${putt.length ? ' (not ' + putt.slice(0, 5).join('; ') + ')' : ''}`);

  // the sun is never in his eyes, and the shadows are long enough to see
  all(holes, (H) => { const s = SC.holeOf(H, course, W.maps).sun, a = H.at(Math.min(H.L * 0.5, 200)), hd = Math.atan2(a.x - H.start.x, a.z - H.start.z), off = Math.abs(((Math.atan2(s[0], s[2]) - hd) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) * 180 / Math.PI; return s[1] > 0.5 && s[1] < 0.7 && off > 62; }, `${c.name}: the sun’s over his shoulder on every hole`);
});

section('3D: a shot over the real ground');
{
  const course = CO.get('harding-park'), W = worlds['harding-park'], yAt = W.maps.yAt;
  const pool = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'dad_golf_data.json'), 'utf8')).sessions.filter((s) => (s.date || '') <= '2026-11-25').flatMap((s) => s.shots || []);
  const shots = [['PW', 85], ['7i', 118], ['5w', 155], ['Driver', 170]].map(([club, yds]) => pool.filter((s) => s.club === club && s.carry_yds && s.apex_ft > 15).sort((a, b) => Math.abs(a.carry_yds - yds) - Math.abs(b.carry_yds - yds))[0]).filter(Boolean);
  shots.push(Object.assign({}, shots[1], { id: 'slice', curve_ft: 90, offline_ft: 110 }), Object.assign({}, shots[1], { id: 'hook', curve_ft: -80, offline_ft: -120 }));
  shots.push({ id: 'topped', club: '5hy', carry_yds: 18, total_yds: 84, ball_speed_mph: 74, launch_deg: 4, apex_ft: 3, landing_deg: 6, curve_ft: -2, offline_ft: -36 });   // (runs on long after it lands)
  const bad = [], cams = [], cuts = [], late = [];
  let n = 0;
  course.holes.forEach((h) => {
    const H = GM.buildHole(course, h.n, 'white'), hv = SC.holeOf(H, course, W.maps), pin = GM.pinFor(H, 2);
    shots.forEach((s, si) => {
      const b = si % 2 ? { x: H.start.x, z: H.start.z, lie: 'tee' } : Object.assign({ lie: 'fairway' }, H.at(H.L * 0.4)), aim = H.at(Math.min(H.L, (si % 2 ? 0 : H.L * 0.4) + s.carry_yds));
      const res = GM.playShot(H, b, aim, s, { pin, rnd: FL.rng(si + 1) });
      if (!res) return;
      n++;
      const tr = SC.onGround(res.traj, yAt, hv.sun), id = `${h.n} ${s.club} ${s.id || ''}`;
      if (Math.abs(tr.at(0).y - yAt(tr.origin.x, tr.origin.z)) > 0.35 || Math.abs(tr.at(tr.duration).y - yAt(tr.rest.x, tr.rest.z)) > 0.05 || tr.samples.some((p) => p.y < yAt(p.x, p.z) - 1e-6)) bad.push(id);
      if (Math.abs(tr.apexPoint.up - res.traj.apexPoint.y) > 1e-9 || tr.land.y !== yAt(tr.land.x, tr.land.z)) bad.push(id + ' height');
      [[390, 585, 0.45], [1100, 620, null], [390, 307, null]].forEach(([w, hh, low]) => {
        const c = SC.shotCams(tr, w, hh, { pin, aim, low }), first = c.at(0), aimed = SC.behindCam(yAt, tr.origin, aim, w, hh, low);
        if (Math.hypot(first.x - aimed.x, first.y - aimed.y, first.z - aimed.z) > 0.01 || Math.abs(first.yaw - aimed.yaw) > 0.01 || Math.abs(first.pitch - aimed.pitch) > 0.02) cams.push(id + ' doesn’t start from the view he aimed on');
        cuts.push(c.cut);
        late.push(c.cut < Infinity ? tr.hang - c.cut : 9);
        for (let t = 0; t <= tr.duration + 0.4; t += 0.1) {
          const cam = c.at(t), p = tr.at(Math.min(t, tr.duration)), q = FL.project(cam, p.x, p.y, p.z);
          if (cam.y < yAt(cam.x, cam.z) + 0.9) { cams.push(`${id} ${w}x${hh}: in the ground at ${t.toFixed(1)}`); break; }
          if (!q || q.x < 0 || q.x > w || q.y < 0 || q.y > hh) { cams.push(`${id} ${w}x${hh}: loses the ball at ${t.toFixed(1)} s (${q && [Math.round(q.x), Math.round(q.y)]})`); break; }
        }
      });
    });
  });
  ok(n > 80 && !bad.length, `${n} shots on Harding Park’s holes leave the ground they’re hit from, land and roll on it, and never go under it${bad.length ? ' (not ' + bad.slice(0, 5).join('; ') + ')' : ''}`);
  ok(!cams.length, `their cameras (${n * 3}) start from the view he aimed on, stay over the ground and keep the ball in the picture${cams.length ? ` (${cams.length} don’t: ${cams.slice(0, 6).join('; ')})` : ''}`);
  ok(cuts.some((c) => c < Infinity) && Math.min(...late) > 0.35, `a shot up long enough cuts to where it comes down, with time left to see it land (${Math.min(...late).toFixed(2)} s at least)`);
}

section('3D: the replay’s made-up hole');
{
  // every shot any of them has hit, laid out club by club as the page does it (rpClub)
  const KP = FL.keyPoints, clubs = [];
  ['dad', 'matthew', 'brother'].forEach((pid) => {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', pid + '_golf_data.json'), 'utf8')), by = {};
    d.sessions.forEach((s) => C.sessionShots(s).forEach((x) => { if (x.club && x.carry_yds > 0) (by[x.club] = by[x.club] || []).push(x); }));
    Object.keys(by).forEach((club) => {
      const win = C.launchWindow(club, d.equipment), trs = by[club].map((s) => FL.trajectory(s, { kind: C.clubKind(club), club, launch: win ? (win[0] + win[1]) / 2 : null })).filter(Boolean);
      const pin = Math.round(trs.map((t) => t.rest.z).sort((a, b) => a - b)[Math.floor(trs.length / 2)]), pts = trs.flatMap(KP);
      const spec = { pin, far: Math.ceil(Math.max(pin + 15, ...pts.map((p) => p.z)) / 10) * 10, left: Math.ceil(Math.max(0, ...pts.map((p) => -p.x)) / 6) * 6, right: Math.ceil(Math.max(0, ...pts.map((p) => p.x)) / 6) * 6, seed: pin * 131 + club.length };
      clubs.push({ id: `${pid} ${club}`, pin, trs, spec, must: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: pin + 15 }, { x: -13, y: 0, z: pin }, { x: 13, y: 0, z: pin }, { x: 0, y: 2.4, z: pin }].concat(pts) });
    });
  });
  const bad = [], cams = [], lost = [], turns = [];
  let n = 0, stood = 0;
  clubs.forEach((c) => {
    const W = SC.madeHole(c.spec), yAt = W.maps.yAt, sun = W.hv.sun, on = c.trs.map((t) => SC.onGround(FL.place(t, 0, 0, 0), yAt, sun));
    // the ground under his shots is as good as level, and clear of trees; the pin's on the green, the tee on the tee box
    const kinds = (x, z) => { const g = W.maps, q = (Math.round((z - g.z0) / g.step) * g.nx + Math.round((x - g.x0) / g.step)) * 4; return Array.from(W.maps.m1.slice(q, q + 4)); };
    if (!(kinds(0, c.pin)[1] > 200 && kinds(0, c.pin + 40)[1] < 40)) bad.push(c.id + ' no green round the pin ' + kinds(0, c.pin));
    on.forEach((t) => KP(t).forEach((p) => {
      if (p.z > 17 && p.z < c.pin + 14 && Math.abs(yAt(p.x, p.z)) > 0.45 && kinds(p.x, p.z)[2] < 100) bad.push(`${c.id} ground ${yAt(p.x, p.z).toFixed(2)} at ${Math.round(p.x)}, ${Math.round(p.z)}`);
      if (p.z < c.pin + 28 && W.trees.some((k) => dist(k, p) < 3)) bad.push(`${c.id} a tree at ${Math.round(p.x)}, ${Math.round(p.z)}`);
    }));
    [[356, 320], [980, 540], [286, 257]].forEach(([w, h]) => {
      const m = SC.madeCams(W, c.must, w, h), usual = new Map();
      const near = [{ x: -20, y: 0, z: c.pin - 22 }, { x: 20, y: 0, z: c.pin - 22 }, { x: -20, y: 0, z: c.pin + 22 }, { x: 20, y: 0, z: c.pin + 22 }], over = m.overGreen(near);
      if (!near.every((p) => FL.inside(over, p, 0.02))) cams.push(`${c.id} ${w}x${h} the green`);
      on.forEach((t, k) => {
        const tee = m.tee(t);
        usual.set(tee, (usual.get(tee) || 0) + 1);
        if (!t.samples.every((p) => FL.inside(tee, p, 0.01))) cams.push(`${c.id} ${w}x${h} shot ${k + 1} from the tee`);
        if (!t.samples.every((p) => FL.inside(m.side, p, 0.01))) cams.push(`${c.id} ${w}x${h} shot ${k + 1} from the side`);
        // after the ball: always in the picture, and at the end clear of the readout in the corner; never a whip round
        const f = SC.shotCams(t, w, h, { pin: { x: 0, z: c.pin } });
        let was = null, quick = 0;
        for (let s = 0; s <= t.duration; s += 1 / 15) {
          const cam = f.at(s), p = t.at(s);
          if (!FL.inside(cam, p, 0.02) || cam.y < yAt(cam.x, cam.z) + 0.9) { lost.push(`${c.id} ${w}x${h} shot ${k + 1} at ${s.toFixed(1)} s`); break; }
          if (was && !(s >= f.cut && s - 1 / 15 < f.cut)) quick = Math.max(quick, Math.hypot(Math.atan2(Math.sin(cam.yaw - was.yaw), Math.cos(cam.yaw - was.yaw)), cam.pitch - was.pitch) * 15 * 180 / Math.PI);
          was = cam;
        }
        const end = f.at(t.duration), q = FL.project(end, t.rest.x, t.rest.y, t.rest.z);
        if (!q || (q.x < 0.64 * w && q.y < (w < 600 ? 0.3 : 0.18) * h)) lost.push(`${c.id} ${w}x${h} shot ${k + 1} ends under the readout`);
        turns.push(quick);
        n++;
      });
      stood += Math.max(...usual.values());
    });
  });
  ok(clubs.length > 20 && !bad.length, `${clubs.length} clubs’ holes: level and clear where the shots go (but for the bunkers), a green round the pin${bad.length ? ` (not ${bad.slice(0, 5).join('; ')})` : ''}`);
  ok(!cams.length, `every shot fits the picture from the tee and from the side, and the green from above it (${n} looked at)${cams.length ? ` (${cams.length} don’t: ${cams.slice(0, 6).join('; ')})` : ''}`);
  ok(stood / n > 0.97, `the camera on the tee stays put for all but a wild shot (${(100 * stood / n).toFixed(1)}%)`);
  ok(!lost.length, `the camera after the ball never loses it, topped or shanked, or leaves it under the readout${lost.length ? ` (${lost.length} do: ${lost.slice(0, 6).join('; ')})` : ''}`);
  ok(Math.max(...turns) < 95, `and never whips round (${Math.round(Math.max(...turns))}° a second at most)`);
  // the same hole every time, and the same one from the worker that makes it
  const spec = clubs[0].spec, A = SC.madeHole(spec), was = global.self, sent = {};
  global.self = { postMessage: (out, send) => { sent.out = out; sent.send = send; } };
  SC.work({ data: { made: spec, paints: ['noise'] } });
  if (was === undefined) delete global.self; else global.self = was;
  const B = sent.out.W, same = (x, y) => Buffer.from(x.buffer).equals(Buffer.from(y.buffer));
  ok(B.key === A.key && !B.maps.yAt && same(A.maps.h, B.maps.h) && same(A.maps.m1, B.maps.m1) && JSON.stringify(A.trees) === JSON.stringify(B.trees) && sent.out.paints.noise && sent.send.length >= 5, `the worker makes the same hole (${A.trees.length} trees)`);
  ok(SC.madeHole(Object.assign({}, spec, { seed: 9 })).key !== A.key, 'and another club’s is another hole');
}

section('3D: what’s seen, and the shade');
{
  const flat = () => 0, hill = (x, z) => Math.max(0, 6 - Math.abs(z - 60) * 0.3);
  const cam = SC.behindCam(flat, { x: 0, z: 0 }, { x: 0, z: 150 }, 390, 585, 0.45);
  ok(SC.sees(cam, flat, 0, 120) && !SC.sees(SC.behindCam(hill, { x: 0, z: 0 }, { x: 0, z: 150 }, 390, 585, 0.45), hill, 0, 90), 'level ground hides nothing; a rise hides what’s behind it');
  [[0, 40], [14, 90], [-22, 150]].forEach(([x, z]) => { const q = FL.project(cam, x, 0, z), p = SC.pick(cam, flat, q.x, q.y, 600); near(Math.hypot(p.x - x, p.z - z), 0, 0.4, `the spot under a finger, ${z} yds out`); });
  eq(SC.pick(cam, flat, 195, 5, 600), null, 'the sky isn’t a spot');
  const skip = SC.inTheWay({ x: 0, z: 0 }, { x: 0, z: 20 }, 3);
  eq([[1, -2], [0.5, 10], [9, 10], [0, 30]].map(([x, z]) => skip({ x, z, r: 2, h: 12 })), [true, true, false, false], 'a tree on the camera or in front of the ball is left out; one beside the line or past the ball stays');
  const tree = { x: 0, z: 0, h: 14, r: 5 }, W = { maps: { yAt: flat }, trees: [tree], more: [], kind: 'cypress' }, sun = SC.sunFor(0, 0), far = 14 * 0.68 / sun[1];
  const under = SC.shadeAt(W, sun, -sun[0] * far, -sun[2] * far);
  ok(under > 0.8 && SC.shadeAt(W, sun, sun[0] * far, sun[2] * far) === 0 && SC.shadeAt({ maps: W.maps, trees: [] }, sun, 0, 0) === 0, `down the sun’s way from a tree it’s in shade (${under.toFixed(2)}), and on the other side it isn’t`);
}

section('3D: how fast it’s drawn');
{
  const run = (top, frame, secs) => { const p = SC.pacer(top).begin(); let t = 0, n = 0; while (t < secs * 1000) { const ms = frame(p, n++); p.took(ms); t += ms; } return p; };
  const fast = run(2, () => 16.7, 20);
  eq([fast.k, fast.fine, fast.poor], [2, 1, false], 'a quick phone ends up with every dot and every tree');
  // a phone that takes longer the more it draws
  const mid = run(2, (p) => Math.max(16.7, 40 * p.k * p.k / 4), 20);
  ok(mid.k < 2 && mid.k > 1 && !mid.poor && 40 * mid.k * mid.k / 4 < 27, `a slower one is drawn at ${mid.k.toFixed(2)} dots a pixel, and keeps up`);
  const slow = run(2, (p) => 60 + 60 * p.k, 20);
  ok(slow.poor && slow.k === 1, 'one that can’t keep up with the least gets still pictures');
  const saving = run(2, () => 33.4, 20);
  ok(!saving.poor && saving.k > 1.7, `one saving its battery, at 30 a second whatever’s drawn, keeps a sharp picture (${saving.k.toFixed(2)})`);
  const away = SC.pacer(2).begin(), k0 = away.k;
  for (let i = 0; i < 40; i++) away.took(i % 9 === 4 ? 5000 : 16.7);
  ok(away.k >= k0 && !away.poor, 'time away from the page isn’t a slow picture');
}

section('3D: the pictures it’s painted with, and the trees');
{
  const same = (p, n) => { let d = 0, inner = 0; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { d += Math.abs(p[(i * n) * 4 + k] - p[(i * n + n - 1) * 4 + k]); inner += Math.abs(p[(i * n + (n >> 1)) * 4 + k] - p[(i * n + (n >> 1) - 1) * 4 + k]); } return d < inner * 2.2 + n; };
  const turf = SC.grassTile(128, false, 1), rough = SC.grassTile(128, true, 2), sand = SC.sandTile(128, 3);
  ok([turf, rough, sand].every((p) => p.length === 128 * 128 * 4 && same(p, 128)), 'grass, rough and sand that join up with themselves');
  ['cypress', 'pine', 'oak'].forEach((kind) => {
    const t = SC.tree(kind, 4), again = SC.tree(kind, 4), arrays = Object.keys(t).filter((k) => t[k] && t[k].length);
    ok(arrays.length && arrays.every((k) => Array.from(t[k]).every((v) => typeof v !== 'number' || Number.isFinite(v))) && JSON.stringify(Array.from(t[arrays[0]])) === JSON.stringify(Array.from(again[arrays[0]])), `a ${kind}: the same one every time, with nothing broken in it`);
  });
  ok(SC.seedOf('harding-park:1') !== SC.seedOf('harding-park:2'), 'each hole has a seed of its own');
}

section('3D: the land round each course');
{
  CO.list.forEach((c) => ok(CO.SKIES[c.id] && fs.existsSync(path.join(__dirname, '..', CO.SKIES[c.id].split('?')[0])) && fs.statSync(path.join(__dirname, '..', CO.SKIES[c.id].split('?')[0])).size < 100000, `${c.name}’s skyline is there, and under 100 kB`));
  wait.push(() => Promise.all(CO.list.map((c) => CO.sky(c.id))).then((list) => {
    section('3D: the skylines');
    list.forEach((c) => {
      const s = c.sky, w = s.wide;
      ok(s.n > 300 && w.h.length === w.n * w.n * 2, `${c.name}: its skyline and the ground round it are whole`);
      const G = GM.buildHole(c, 1, c.tees[0].id).ground, W = SC.worldOf(c, G), m = W.maps, edge = [];
      // the ground beyond the course joins the course's own at its edge
      for (let z = m.z0 + 40; z < m.z0 + m.nz - 40; z += 60) edge.push(Math.abs(m.yAt(m.x0 - 0.5, z) - m.yAt(m.x0 + 0.5, z)));
      ok(m.wide && Math.max(...edge) < 0.6 && Number.isFinite(m.yAt(m.x0 - 900, m.z0)), `${c.name}: and joins the course’s own (at most ${Math.max(...edge).toFixed(2)} yds of a step)`);
      if (!G.beach) return;
      // a beach is sand from its back to the water, however wide it is
      let dry = 0, sand = 0;
      for (let j = 0; j < m.nz; j += 4) for (let i = 0; i < m.nx; i += 4) {
        const k = (j * m.nx + i) * 4;
        if (m.m1[k + 3] < 128 && GM.inPoly(G.lake, m.x0 + i * m.step, m.z0 + j * m.step)) { dry++; if (m.m1[k + 2] >= 128) sand++; }
      }
      ok(dry > 4000 && sand === dry, `${c.name}: its beach is sand all the way down to the water`);
      // the headland south of it stands in the ground round the course: beyond that it's open sea
      const out = Array.from(SC.skyTop(s).slice(222 * 4, 300 * 4 + 1));
      ok(Math.max(...out) < -0.2 && Math.min(...out) > -0.25, `${c.name}: and out to sea the skyline is the horizon, with no hill drawn twice`);
    });
    // the worker that gets a course ready sends back the same world
    const was = global.self;
    let sent = null;
    global.self = { postMessage: (out, list2) => { sent = { out, list2 }; } };
    try {
      // (what SC.make sends: Sharp Park has every kind of ground there is)
      const keys = (/\[('bb', [^\]]*)\]\.forEach\(function \(k\) \{ ground\[k\] = G\[k\]; \}\)/.exec(fs.readFileSync(path.join(__dirname, '..', 'js', 'scene.js'), 'utf8')) || ['', ''])[1].split(', ').map((k) => k.slice(1, -1));
      ok(['bb', 'elev', 'greens', 'fairways', 'tees', 'bunkers', 'ponds', 'ranges', 'pathStrips', 'roadStrips', 'lake', 'beach', 'boundary', 'trees', 'treeKind', 'treeKinds', 'belt'].every((k) => keys.includes(k)), 'the worker is sent all of a course’s ground');
      ['harding-park', 'sharp-park'].forEach((id) => {
        const c = CO.get(id), G = GM.buildHole(c, 1, 'white').ground, ground = {};
        keys.forEach((k) => { ground[k] = G[k]; });
        ok(!/function/.test(JSON.stringify(Object.values(ground).map((v) => typeof v))), `${c.name}: what the worker is sent is plain data`);
        SC.work({ data: { course: { id: c.id, sky: { wide: c.sky.wide } }, ground, paints: ['noise'] } });
        const W = SC.worldOf(c, G), a = sent.out.W.maps, b = W.maps, same = (k) => Buffer.from(a[k].buffer).equals(Buffer.from(b[k].buffer));
        ok(!a.yAt && sent.out.W.sky === null && ['h', 'm1', 'm2'].every(same) && sent.out.W.more.length === W.more.length && sent.out.paints.noise && sent.list2.every((x) => x instanceof ArrayBuffer), `${c.name}: the worker’s world is the one made here, its big parts handed over, not copied`);
      });
    } finally { if (was === undefined) delete global.self; else global.self = was; }
  }));
}

section('3D: the turf the strike is shown in');
{
  const cam = (h) => ({ pos: [30, h, -14], yaw: 2.4, pitch: -0.14, vfov: 0.5 });
  eq(['sand', 'bunker'].map((l) => CC.turfPlan(l, cam(9), 0.67, null)), [null, null], 'no grass in the sand');
  const lies = ['tee', 'fairway', 'fringe', 'rough'].map((l) => [l, CC.turfPlan(l, cam(9), 0.67, null)]).filter((x) => x[1]);
  ok(lies.length >= 3 && lies.every(([, p]) => p.n > 5000 && p.n <= 70000 && p.near > 200 && p.near <= 9000), `enough blades to look like turf, few enough to draw (${lies.map(([l, p]) => `${l} ${p.n}`).join(', ')})`);
  const by = Object.fromEntries(lies), long = (p) => p.blade[1];
  ok(long(by.rough) > long(by.fairway) * 1.8 && by.fairway.n > by.rough.n, 'the rough’s blades are longer and wider apart than the fairway’s');
  const scar = CC.turfPlan('fairway', cam(9), 0.67, [1.2, 5, 4]), clean = by.fairway;
  ok(scar.patch[3] > clean.patch[3] && scar.near > clean.near, 'the live patch round the ball reaches past the divot');
}
