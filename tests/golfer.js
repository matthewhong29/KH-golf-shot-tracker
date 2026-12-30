/* A golfer made by numbers: where every joint of his is at every moment of a swing, seen by a camera
   anywhere, for testing the swing tracker against what really happened. paint() draws him.
   x is toward the target, y up, z out from him to the ball, in metres; his feet stand on z = 0. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.Golfer = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var IN = 0.0254, RAD = Math.PI / 180;
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function unit(a) { var l = len(a) || 1; return mul(a, 1 / l); }
  function mix(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  function mid(a, b) { return mix(a, b, 0.5); }
  // a smooth line through [t, v] keys that never overshoots them (v a number or a point)
  function curve(keys) {
    if (Array.isArray(keys[0][1])) { var cs = [0, 1, 2].map(function (i) { return curve(keys.map(function (k) { return [k[0], k[1][i]]; })); }); return function (t) { return [cs[0](t), cs[1](t), cs[2](t)]; }; }
    var n = keys.length, d = [], m = [], i;
    for (i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
    m[0] = 0; m[n - 1] = 0;
    for (i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
    return function (t) {
      if (t <= keys[0][0]) return keys[0][1];
      if (t >= keys[n - 1][0]) return keys[n - 1][1];
      var k = 0; while (t > keys[k + 1][0]) k++;
      var h = keys[k + 1][0] - keys[k][0], s = (t - keys[k][0]) / h, s2 = s * s, s3 = s2 * s;
      return keys[k][1] * (2 * s3 - 3 * s2 + 1) + m[k] * h * (s3 - 2 * s2 + s) + keys[k + 1][1] * (3 * s2 - 2 * s3) + m[k + 1] * h * (s3 - s2);
    };
  }
  // where a limb's middle joint is: a to b with bones l1 and l2, bending toward pole
  function bend(a, b, l1, l2, pole) {
    var ab = sub(b, a), d = Math.min(len(ab), (l1 + l2) * 0.9995), u = unit(ab);
    var x = (d * d + l1 * l1 - l2 * l2) / (2 * d), r = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = sub(pole, mul(u, dot(pole, u)));
    return add(add(a, mul(u, x)), mul(unit(p), r));
  }
  var DEFAULTS = {
    h: 1.75, left: false, wait: 1.5, back: 0.85, down: 0.25, thru: 0.55, hold: 1.6,
    // inches from where they were at address: hips away from the target (−) and toward it, the head too
    sway: -1.6, hipTop: -0.6, hipHit: 4.2, hipEnd: 6.2, headTop: -1, headHit: -0.8, headEnd: 6,
    // the head's height, the hips toward the ball, and how much his back straightens, degrees
    dipTop: 0, liftHit: 0, thrustHit: 0, rise: 0, riseTop: 0,
    tilt: 34, stance: 0.105, pelvisTop: 45, pelvisHit: 38, chestTop: 90, chestHit: 22, top: 142, fidget: 0,
    // the club: how far outside its usual way the head goes back, and how far over (+) or under (−) that it comes down,
    // inches; and how long it is, as a part of his height
    out: 0, over: 0, long: 0.5
  };
  // The golfer. o: any of the numbers above. → { pose(t), start, top, hit, end, dur, h }
  function make(o) {
    var g = {}, k;
    for (k in DEFAULTS) g[k] = o && o[k] != null ? o[k] : DEFAULTS[k];
    var H = g.h, t0 = g.wait, tT = t0 + g.back, tH = tT + g.down, tE = tH + g.thru;
    var pel = curve([[t0 + 0.04 * g.back, 0], [tT - 0.05 * g.down / 0.25, g.pelvisTop], [tH, -g.pelvisHit], [tE, -92]]);
    var che = curve([[t0, 0], [tT - 0.01, g.chestTop], [tH, -g.chestHit], [tE, -105]]);
    var hipX = curve([[t0, 0], [t0 + 0.6 * g.back, g.sway * IN], [tT, g.hipTop * IN], [tH, g.hipHit * IN], [tE, g.hipEnd * IN]]);
    var hipY = curve([[t0, 0.5], [tT, 0.497], [tH, 0.512], [tE, 0.522]]);
    var hipZ = curve([[t0, 0], [tT, 0], [tH, g.thrustHit * IN], [tE, Math.max(g.thrustHit, 3) * IN]]);
    var headX = curve([[t0, 0], [tT, g.headTop * IN], [tH, g.headHit * IN], [tE, g.headEnd * IN]]);
    var tilt = curve([[t0, g.tilt], [tT, g.tilt - g.riseTop], [tH, g.tilt - g.rise], [tE, 6]]);
    var lift = curve([[t0, 0], [tT, g.dipTop * IN], [tH, g.liftHit * IN], [tE, 0]]);
    var look = curve([[tH + 0.05, 0], [tE, 1]]); // his face: at the ball, then after it
    var heel = curve([[tH - 0.05, 0], [tE, 1]]); // his back heel coming up
    // his hands, as an angle round his chest: 0 at address, up to `top` going back, past 0 at impact
    var m1 = 1.3, vHit = -m1 * g.top / g.down, endA = -140;
    function hands(t) {
      var s;
      if (t <= t0) return 0;
      if (t <= tT) { s = (t - t0) / g.back; return g.top * s * s * s * (10 - 15 * s + 6 * s * s); }
      if (t <= tH) { s = (t - tT) / g.down; return g.top * (1 - (3 * s * s - 2 * s * s * s + m1 * (s * s * s - s * s))); }
      if (t >= tE) return endA;
      s = (t - tH) / g.thru; var sl = Math.max(-3 * Math.abs(endA), vHit * g.thru);
      return sl * (s * s * s - 2 * s * s + s) + endA * (3 * s * s - 2 * s * s * s);
    }
    // where that puts them from the middle of his shoulders, and which way the club points from them
    var AT = curve([[-140, [0.12, 0.13, -0.17]], [-90, [0.3, -0.02, 0.05]], [-45, [0.225, -0.235, 0.105]], [0, [0.006, -0.326, 0.11]], [45, [-0.21, -0.245, 0.1]], [90, [-0.3, -0.045, 0.035]], [142, [-0.2, 0.17, -0.12]], [165, [-0.14, 0.2, -0.17]]]);
    var CLUB = curve([[-140, [-0.6, -0.35, -0.7]], [-90, [0.3, 0.9, -0.2]], [-45, [0.95, 0.15, 0.1]], [0, [0, -0.86, 0.5]], [45, [-0.95, 0.05, 0.15]], [90, [-0.35, 0.9, -0.25]], [142, [0.85, 0.05, -0.25]], [165, [0.9, -0.2, -0.1]]]);
    // the keys were for a man of height 1, in order of angle; curve() wants them that way
    var spot = null;
    function pose(t) {
      if (t > t0 && !spot) pose(t0);
      var fid = g.fidget * IN * Math.sin(t * 5.1) * (t < t0 ? 1 : 0);
      var P = [hipX(t) + fid * 0.6, hipY(t) * H, -0.065 * H + hipZ(t)], L = 0.298 * H, th = tilt(t) * RAD;
      // his head goes where the numbers say; his shoulders are on the way there from his hips
      var hx = headX(t) + fid, Ln = 0.125 * H;
      var mx = P[0] + (hx - P[0]) * L / (L + Ln), dx = mx - P[0], dz = L * Math.sin(th), M = [mx, P[1] + Math.sqrt(Math.max(0.01, L * L - dx * dx - dz * dz)), P[2] + dz];
      var n = unit(sub(M, P)), nk = unit(add(mul(n, 0.62), [0, 0.38, 0.05])), Hd = add(M, mul(nk, Ln)); Hd[0] = hx; Hd[1] += lift(t);
      // shoulders and hips, turned
      var e1 = unit(sub([1, 0, 0], mul(n, n[0]))), f = cross(e1, n); if (f[2] < 0) f = mul(f, -1);
      var c = che(t) * RAD, sw = 0.108 * H, across = add(mul(e1, Math.cos(c)), mul(f, Math.sin(c)));
      var shL = add(M, mul(across, sw)), shR = add(M, mul(across, -sw));
      var r = pel(t) * RAD, hw = 0.05 * H, hz = [Math.cos(r), 0, Math.sin(r)], hipL = add(P, mul(hz, hw)), hipR = add(P, mul(hz, -hw));
      // hands, arms and club
      var a = hands(t), G = add(M, mul(AT(a), H)), arm = 0.33 * H;
      [shL, shR].forEach(function (s) { var v = sub(G, s), l = len(v); if (l > arm * 0.998) G = add(s, mul(v, arm * 0.998 / l)); });
      var cd = unit(CLUB(a)), k = Math.max(0, Math.min(1, a / g.top)), wide = t > t0 && t < tH ? (g.out + (t > tT ? g.over : 0)) * IN * Math.pow(Math.sin(Math.PI * k), 0.7) : 0;
      if (wide) cd = unit(add(mul(cd, g.long * H), [0, 0.5 * wide, 0.866 * wide])); // (square to the line up his shaft: up and out, or down and in)
      var wrL = add(G, mul(cd, -0.012 * H)), wrR = add(G, mul(cd, 0.032 * H));
      var elL = bend(shL, wrL, 0.186 * H, 0.146 * H, [0.6, -0.5, 0.3]), elR = bend(shR, wrR, 0.186 * H, 0.146 * H, [-0.5, -0.8, -0.15]);
      // legs: feet stay put but for the back heel at the end
      var up = heel(t), st = g.stance * H, anL = [st, 0.043 * H, 0], anR = [-st + 0.05 * H * up, (0.043 + 0.075 * up) * H, 0.035 * H * up];
      var knL = bend(hipL, anL, 0.245 * H, 0.246 * H, [0.12, 0, 1]), knR = bend(hipR, anR, 0.245 * H, 0.246 * H, [-0.12 + 0.6 * up, 0, 1]);
      var heL = [st, 0.02 * H, -0.045 * H], toL = [st + 0.03 * H, 0.015 * H, 0.1 * H], toR = [-st - 0.012 * H, 0.015 * H, 0.1 * H], heR = [-st + 0.045 * H * up, (0.02 + 0.1 * up) * H, (-0.045 + 0.055 * up) * H];
      // his face: down at the ball, turning to the target after it's gone
      var lk = look(t), fd = unit(mix(unit([0.02, -0.62, 0.78]), [0.97, -0.05, 0.1], lk)), side = unit(cross([0, 1, 0.0001], fd)), top = cross(fd, side);
      var at = function (fwd, s, u) { return add(Hd, add(add(mul(fd, fwd * H), mul(side, s * H)), mul(top, u * H))); };
      var p = { head: Hd, neck: M, pelvis: P, face: fd, crown: top, side: side,
        nose: at(0.062, 0, -0.008), eyeL: at(0.047, 0.018, 0.012), eyeR: at(0.047, -0.018, 0.012), earL: at(-0.004, 0.043, 0), earR: at(-0.004, -0.043, 0), mouthL: at(0.047, 0.013, -0.031), mouthR: at(0.047, -0.013, -0.031),
        shL: shL, shR: shR, elL: elL, elR: elR, wrL: wrL, wrR: wrR, haL: add(wrL, mul(cd, 0.045 * H)), haR: add(wrR, mul(cd, 0.045 * H)),
        hipL: hipL, hipR: hipR, knL: knL, knR: knR, anL: anL, anR: anR, heL: heL, heR: heR, toL: toL, toR: toR, grip: add(G, mul(cd, -0.06 * H)), clubEnd: add(G, mul(cd, g.long * H)) };
      // the ball, a little in front of the club head until he hits it
      if (t <= t0) spot = [p.clubEnd[0] + 0.075, 0.0214, p.clubEnd[2] + 0.02 * H];
      if (spot && t < tH) p.ball = spot;
      if (g.left) { // a left-hander is his mirror picture, his own left and right swapped
        var q = {}; Object.keys(p).forEach(function (k) { var j = /[LR]$/.test(k) && k.length < 7 ? k.slice(0, -1) + (k.slice(-1) === 'L' ? 'R' : 'L') : k; q[j] = [-p[k][0], p[k][1], p[k][2]]; });
        p = q;
      }
      return p;
    }
    return { pose: pose, hands: hands, start: t0, top: tT, hit: tH, end: tE, dur: tE + g.hold, h: H, g: g };
  }

  // ----- The camera -----
  // from: where it stands; to: what it looks at; long: how much of the picture's long side it sees, degrees
  function camera(o) {
    var fw = unit(sub(o.to, o.from)), rt = unit(cross(fw, [0, 1, 0])), up = cross(rt, fw), roll = (o.roll || 0) * RAD;
    var r2 = add(mul(rt, Math.cos(roll)), mul(up, Math.sin(roll))), u2 = sub(mul(up, Math.cos(roll)), mul(rt, Math.sin(roll)));
    var f = Math.max(o.w, o.h) / 2 / Math.tan((o.long || 65) / 2 * RAD);
    return { from: o.from, fw: fw, rt: r2, up: u2, f: f, w: o.w, h: o.h };
  }
  function see(c, p) { var d = sub(p, c.from), z = dot(d, c.fw); return [c.w / 2 + c.f * dot(d, c.rt) / z, c.h / 2 - c.f * dot(d, c.up) / z, z]; }
  // the two places to stand a phone: in front of him, and behind his hands looking at the target
  function faceOn(o) { o = o || {}; var d = o.away || 2.6, a = (o.turn || 0) * RAD, s = o.left ? -1 : 1; return camera({ from: [s * d * Math.sin(a), o.high || 0.95, 0.1 + d * Math.cos(a)], to: [0, o.aim || 0.88, 0.1], long: o.long, roll: o.roll, w: o.w || 360, h: o.h || 640 }); }
  function downLine(o) { o = o || {}; var d = o.away || 2.8, a = (o.turn || 0) * RAD, s = o.left ? -1 : 1; return camera({ from: [-s * d * Math.cos(a), o.high || 0.95, 0.15 + d * Math.sin(a)], to: [0, o.aim || 0.88, 0.15], long: o.long, roll: o.roll, w: o.w || 360, h: o.h || 640 }); }

  // The 33 points the tracker gives, as this camera would see them. → { marks: [{ x, y, z, visibility }] as
  // parts of the picture, world: [{ x, y, z }] in metres from the middle of his hips }
  var ORDER = ['nose', 'eyeL', 'eyeL', 'eyeL', 'eyeR', 'eyeR', 'eyeR', 'earL', 'earR', 'mouthL', 'mouthR', 'shL', 'shR', 'elL', 'elR', 'wrL', 'wrR', 'haL', 'haR', 'haL', 'haR', 'haL', 'haR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR', 'heL', 'heR', 'toL', 'toR'];
  function points(p, c) {
    var m = mid(p.hipL, p.hipR);
    return {
      marks: ORDER.map(function (k) { var q = see(c, p[k]); return { x: q[0] / c.w, y: q[1] / c.h, z: 0, visibility: 1 }; }),
      world: ORDER.map(function (k) { var d = sub(p[k], m); return { x: dot(d, c.rt), y: -dot(d, c.up), z: dot(d, c.fw), visibility: 1 }; })
    };
  }

  // ----- Drawing him -----
  // Every part is a ball or a sausage, each picture dot's ray met exactly and the nearest kept.
  function parts(p, H, o) {
    var skin = (o && o.skin) || [198, 148, 118], shirt = (o && o.shirt) || [176, 40, 44], pants = (o && o.pants) || [58, 62, 74], shoe = [232, 232, 228], hair = [52, 38, 30], glove = [240, 240, 238], L = [];
    var cap = function (a, b, r, c, r2) { L.push({ a: a, b: b, r: r * H, r2: (r2 == null ? r : r2) * H, c: c }); };
    var M = p.neck, P = p.pelvis, n = unit(sub(M, P)), low = add(P, mul(n, 0.02 * H)), chest = mix(P, M, 0.72), waist = mix(P, M, 0.4);
    // body
    cap(p.hipL, p.hipR, 0.058, pants); cap(add(p.hipL, mul(n, 0.05 * H)), add(p.hipR, mul(n, 0.05 * H)), 0.052, shirt);
    var sl = mix(p.shL, M, 0.18), sr = mix(p.shR, M, 0.18), dn = mul(n, -0.05 * H);
    cap(add(sl, mul(n, -0.02 * H)), add(sr, mul(n, -0.02 * H)), 0.05, shirt); cap(add(sl, mul(dn, 1.5)), add(sr, mul(dn, 1.5)), 0.062, shirt);
    cap(mix(add(sl, dn), p.hipL, 0.45), mix(add(sr, dn), p.hipR, 0.45), 0.057, shirt); cap(mix(add(sl, dn), p.hipL, 0.7), mix(add(sr, dn), p.hipR, 0.7), 0.054, shirt);
    cap(chest, waist, 0.07, shirt);
    // head and neck
    cap(add(M, mul(n, 0.01 * H)), add(p.head, mul(p.crown, -0.045 * H)), 0.03, skin);
    cap(add(p.head, add(mul(p.crown, 0.018 * H), mul(p.face, -0.004 * H))), add(p.head, add(mul(p.crown, -0.028 * H), mul(p.face, 0.008 * H))), 0.044, skin, 0.035);
    cap(add(p.head, add(mul(p.crown, 0.026 * H), mul(p.face, -0.012 * H))), add(p.head, add(mul(p.crown, 0.0 * H), mul(p.face, -0.02 * H))), 0.0465, hair);
    if (!o || o.cap !== false) { cap(add(p.head, mul(p.crown, 0.034 * H)), add(p.head, add(mul(p.crown, 0.034 * H), mul(p.face, 0.004 * H))), 0.0475, [238, 238, 240]); cap(add(p.head, add(mul(p.crown, 0.03 * H), mul(p.face, 0.05 * H))), add(p.head, add(mul(p.crown, 0.026 * H), mul(p.face, 0.078 * H))), 0.012, [226, 226, 230]); }
    cap(add(p.nose, mul(p.face, -0.012 * H)), p.nose, 0.0075, skin); cap(p.earL, p.earL, 0.011, skin); cap(p.earR, p.earR, 0.011, skin);
    [p.eyeL, p.eyeR].forEach(function (e) { cap(add(e, mul(p.face, -0.006 * H)), add(e, mul(p.face, -0.006 * H)), 0.0075, [236, 236, 236]); cap(add(e, mul(p.face, 0.0004 * H)), add(e, mul(p.face, 0.0004 * H)), 0.0042, [40, 30, 26]); });
    cap(add(p.mouthL, mul(p.face, -0.008 * H)), add(p.mouthR, mul(p.face, -0.008 * H)), 0.0045, [150, 74, 70]);
    // arms: short sleeves, a glove on the lead hand
    [['shL', 'elL', 'wrL', 'haL'], ['shR', 'elR', 'wrR', 'haR']].forEach(function (k, i) {
      cap(p[k[0]], mix(p[k[0]], p[k[1]], 0.62), 0.034, shirt, 0.031); cap(mix(p[k[0]], p[k[1]], 0.6), p[k[1]], 0.026, skin, 0.023); cap(p[k[1]], p[k[2]], 0.024, skin, 0.017); cap(p[k[2]], mix(p[k[2]], p[k[3]], 0.7), 0.022, i === 0 ? glove : skin);
    });
    [['hipL', 'knL', 'anL', 'heL', 'toL'], ['hipR', 'knR', 'anR', 'heR', 'toR']].forEach(function (k) {
      cap(p[k[0]], p[k[1]], 0.052, pants, 0.036); cap(p[k[1]], p[k[2]], 0.036, pants, 0.026); cap(add(p[k[3]], [0, 0.006 * H, 0]), add(p[k[4]], [0, 0.004 * H, 0]), 0.024, shoe, 0.02);
    });
    // the club
    var steel = (o && o.shaft) || [178, 182, 188], wood = o && o.wood, thin = (o && o.thin) || 1;
    cap(p.grip, mix(p.grip, p.clubEnd, 0.24), 0.0075, [30, 30, 32]); cap(mix(p.grip, p.clubEnd, 0.22), p.clubEnd, 0.0045 * thin, steel); cap(p.clubEnd, add(p.clubEnd, [0, 0, (wood ? 0.035 : 0.03) * H]), wood ? 0.026 : 0.014, (o && o.club) || [120, 124, 130]);
    if (o && o.ball && p.ball) cap(p.ball, p.ball, 0.02135 / H, [246, 246, 244]);
    return L;
  }
  function noise(x, y) { var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); }
  function soft(x, y) { var a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (noise(a, b) * (1 - u) + noise(a + 1, b) * u) * (1 - v) + (noise(a, b + 1) * (1 - u) + noise(a + 1, b + 1) * u) * v; }
  var SUN = unit([0.45, 0.8, 0.5]);
  // the picture behind him, once for each camera
  function scenery(c) {
    var w = c.w, h = c.h, out = new Float32Array(w * h * 3), x, y, i = 0;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++, i += 3) {
      var d = unit(add(add(c.fw, mul(c.rt, (x + 0.5 - w / 2) / c.f)), mul(c.up, (h / 2 - y - 0.5) / c.f))), col;
      if (d[1] < -0.004) {
        var t = -c.from[1] / d[1], gx = c.from[0] + d[0] * t, gz = c.from[2] + d[2] * t, far = Math.min(1, t / 60), g = 0.72 + 0.36 * soft(gx * 9, gz * 9) + 0.22 * (noise(Math.floor(gx * 60), Math.floor(gz * 60)) - 0.5) * (1 - far);
        // his mat, and the shade under him
        var mat = Math.abs(gx) < 0.75 && gz > -0.55 && gz < 1.25, dark = 1 - 0.42 * Math.exp(-(Math.pow((gx + 0.12) / 0.42, 2) + Math.pow((gz + 0.05) / 0.26, 2)));
        col = mat ? [52, 96, 66] : [98, 138, 62];
        col = [col[0] * g * dark, col[1] * g * dark, col[2] * g * dark];
      } else {
        var az = Math.atan2(d[2], d[0]) * 24, trees = 0.1 + 0.08 * soft(az * 0.5, 3) + 0.03 * soft(az * 3, 9);
        if (d[1] < trees) { var k = 0.55 + 0.6 * soft(az * 5, d[1] * 90); col = [46 * k, 72 * k, 44 * k]; }
        else { var s = Math.min(1, d[1] * 1.7); col = [196 - 70 * s, 216 - 48 * s, 236 - 16 * s]; }
      }
      out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2];
    }
    return out;
  }
  // him in front of it. into: a Float32Array to add him to, k: how much (several make a blur)
  function paintInto(into, k, p, H, c, back, look) {
    var w = c.w, h = c.h, deep = new Float32Array(w * h).fill(1e9), col = new Float32Array(back), L = parts(p, H, look), O = c.from;
    L.forEach(function (q) {
      // the part of the picture it can be in
      var a = see(c, q.a), b = see(c, q.b), ra = q.r * c.f / Math.max(0.2, a[2] - q.r) + 2, rb = q.r2 * c.f / Math.max(0.2, b[2] - q.r2) + 2;
      var x0 = Math.max(0, Math.floor(Math.min(a[0] - ra, b[0] - rb))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0] + ra, b[0] + rb))), y0 = Math.max(0, Math.floor(Math.min(a[1] - ra, b[1] - rb))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1] + ra, b[1] + rb)));
      var ba = sub(q.b, q.a), oa = sub(O, q.a), baba = Math.max(1e-9, dot(ba, ba)), x, y;
      for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) {
        var d = unit(add(add(c.fw, mul(c.rt, (x + 0.5 - w / 2) / c.f)), mul(c.up, (h / 2 - y - 0.5) / c.f)));
        // nearest the ray comes to its middle line, then a ball of its width there: near enough for a taper
        var bard = dot(ba, d), baoa = dot(ba, oa), rdoa = dot(d, oa), oaoa = dot(oa, oa), den = baba - bard * bard, s, r, t = -1, it;
        s = den > 1e-9 ? Math.max(0, Math.min(1, (baoa - rdoa * bard) / den)) : 0;
        for (it = 0; it < 3; it++) {
          var C = add(q.a, mul(ba, s)), oc = sub(O, C), bb = dot(oc, d), rr = q.r + (q.r2 - q.r) * s, disc = bb * bb - dot(oc, oc) + rr * rr;
          if (disc < 0) { t = -1; break; }
          t = -bb - Math.sqrt(disc); r = rr;
          var hit = add(O, mul(d, t)); s = Math.max(0, Math.min(1, dot(sub(hit, q.a), ba) / baba));
        }
        if (t < 0.1) continue;
        var i = y * w + x;
        if (t >= deep[i]) continue;
        deep[i] = t;
        var P = add(O, mul(d, t)), N = unit(sub(P, add(q.a, mul(ba, s)))), lit = 0.46 + 0.62 * Math.max(0, dot(N, SUN)) + 0.1 * N[1] - 0.14 * Math.pow(1 + dot(N, d), 3), g = 0.96 + 0.08 * noise(Math.floor(P[0] * 70) + 3, Math.floor(P[1] * 70 + P[2] * 50));
        col[i * 3] = Math.min(255, q.c[0] * lit * g); col[i * 3 + 1] = Math.min(255, q.c[1] * lit * g); col[i * 3 + 2] = Math.min(255, q.c[2] * lit * g);
      }
    });
    for (var j = 0; j < into.length; j++) into[j] += col[j] * k;
  }
  // One frame at time t: open for `shut` seconds (that's the blur), n pictures of it added up. → RGBA
  function paint(gf, t, c, back, o) {
    o = o || {};
    var n = o.shut ? o.n || 5 : 1, sum = new Float32Array(c.w * c.h * 3), out = new Uint8ClampedArray(c.w * c.h * 4), i, j;
    for (i = 0; i < n; i++) paintInto(sum, 1 / n, gf.pose(t + (o.shut || 0) * ((i + 0.5) / n - 0.5)), gf.h, c, back, o.look);
    for (i = 0, j = 0; i < sum.length; i += 3, j += 4) { var gr = o.grain ? (noise(i * 0.37 + t * 91, i * 0.11) - 0.5) * o.grain : 0; out[j] = sum[i] + gr; out[j + 1] = sum[i + 1] + gr; out[j + 2] = sum[i + 2] + gr; out[j + 3] = 255; }
    return out;
  }
  return { make: make, camera: camera, faceOn: faceOn, downLine: downLine, see: see, points: points, scenery: scenery, paint: paint, IN: IN, DEFAULTS: DEFAULTS, mid: mid };
});
