// GolfFlight: a shot's flight rebuilt from the range screen's numbers, and a small
// course to watch it on. No dependencies; the node tests load it too.
//
// World units are yards. x is left (−) or right (+) of the target line, y is up, and
// z is down the target line from the tee. A camera is turned left or right by `yaw`
// (positive turns right), then tilted down by `pitch` (negative looks down).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfFlight = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEG = Math.PI / 180;
  var YPS_PER_MPH = 1760 / 3600;  // yards per second in one mph
  var G_YDS = 9.81 / 0.9144;      // gravity, yd/s²
  var NEAR = 0.5;                 // nearest distance a camera draws, yds

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function isWedge(club) { return /^(PW|GW|AW|SW|LW|\d{2}°)$/.test(String(club)); }

  // ---------------------------------------------------------------------------
  // The flight
  // ---------------------------------------------------------------------------
  // trajectory(shot, opts) → null without a carry, else
  //   { carry, total, apex, launch, landing, hang, roll, rollT, duration, land, rest, apexPoint,
  //     estimated: [numbers worked out because the screen didn't give them],
  //     at(t) → { x, y, z, phase: 'tee' | 'flight' | 'roll' | 'rest' }, samples: [{ t, x, y, z }] }
  // opts: { kind: 'driver' | 'wood' | 'hybrid' | 'iron', club, launch: fallback launch angle }.
  //
  // Height: two smooth curves that meet at the apex. The first leaves the ground at the
  // launch angle and levels off at the apex height; the second falls from the apex and
  // meets the ground at the landing angle, at the carry. The apex sits a little past
  // halfway, more so when the ball comes down much steeper than it went up, as drag
  // makes it in a real flight.
  // Sideways: offline is where the ball finished (the data files' convention), so the
  // ball starts on the line that, with the curve in the air (growing with the square of
  // the distance) and then the roll, finishes it at the offline number.
  // Time: the ball leaves at its ball speed and slows the way drag slows it (speed
  // falling off exponentially), reaching the carry at the hang time. Without a hang
  // time, that's estimated from the apex height.
  // Roll: from the carry to the total, with a hop or two, slowing evenly to a stop.
  function trajectory(shot, opts) {
    opts = opts || {};
    shot = shot || {};
    var C = num(shot.carry_yds);
    if (C == null || C <= 0.5) return null;
    var club = String(shot.club || opts.club || '');
    var kind = opts.kind || 'iron', wedge = isWedge(club);
    var est = [];

    var L = num(shot.launch_deg);
    if (L == null) {
      L = num(opts.launch) != null ? opts.launch : wedge ? 30 : kind === 'iron' ? 20 : kind === 'hybrid' ? 16 : 13;
      est.push('launch');
    }
    L = clamp(L, 0.5, 70);
    var A = num(shot.apex_ft) != null ? shot.apex_ft / 3 : null;
    if (A == null) { A = 0.45 * C * Math.tan(L * DEG); est.push('apex'); }
    A = clamp(A, 0.12, C * 1.5);
    var D = num(shot.landing_deg);
    if (D == null) { D = Math.atan(2.2 * A / (0.4 * C)) / DEG; est.push('landing'); }
    D = clamp(D, 0.5, 80);

    // Where the apex sits, kept where both curves can rise and fall without passing it.
    var tL = Math.tan(L * DEG), tD = Math.tan(D * DEG);
    var sA = C * clamp(0.5 + 0.25 * (tD - tL) / (tD + tL), 0.5, 0.7);
    var lo = Math.max(0.3 * C, C - 3 * A / tD), hi = Math.min(0.8 * C, 3 * A / tL);
    if (lo <= hi) sA = clamp(sA, lo, hi);
    else { tL = Math.min(tL, 3 * A / sA); tD = Math.min(tD, 3 * A / (C - sA)); }
    function height(s) {
      if (s <= 0 || s >= C) return 0;
      if (s <= sA) { var u = s / sA; return A * u * u * (3 - 2 * u) + sA * tL * u * (1 - u) * (1 - u); }
      var v = (s - sA) / (C - sA);
      return A * (1 - v * v * (3 - 2 * v)) + tD * (C - sA) * v * v * (1 - v);
    }

    var T = num(shot.total_yds), R;
    if (T == null) { R = C * (wedge ? 0.03 : kind === 'iron' ? 0.06 : 0.09); est.push('total'); }
    else R = T - C;

    // The roll carries on 60% of the way the ball was heading as it landed (the slope of
    // the line below at the carry), so solving for the start line that finishes it at
    // the offline number: start·(C + 0.6R) + curve·(1 + 1.2R/C) = offline.
    var curve = num(shot.curve_ft), off = num(shot.offline_ft);
    if (curve == null) { curve = 0; est.push('curve'); }
    if (off == null) { off = curve; est.push('offline'); }
    var cY = curve / 3, oY = off / 3;
    // opts.start: the start line (yds sideways per yd ahead) when it's known, as when the
    // game moves where a ball stops (a roll down a slope) but not how it flew.
    var start = num(opts.start) != null ? opts.start : (oY - cY * (1 + 1.2 * R / C)) / (C + 0.6 * R);
    function lateral(s) { var r = s / C; return start * s + cY * r * r; }

    var V = num(shot.ball_speed_mph);
    var v0 = V != null && V > 1 ? V * YPS_PER_MPH * Math.cos(L * DEG) : null;
    var H = num(shot.hang_time_s);
    if (H == null || H < 0.3 || H > 15) {
      H = Math.max(0.6, 2.5 * Math.sqrt(2 * A / G_YDS));
      if (v0) H = Math.max(H, 1.12 * C / v0); // never faster than it left the club
      est.push('hang');
    }
    if (!v0) v0 = 1.6 * C / H;
    var k = solveK(C, H, v0), ek = k ? 1 - Math.exp(-k * H) : 1;
    function along(t) { return t >= H ? C : k ? C * (1 - Math.exp(-k * t)) / ek : C * t / H; }
    function speed(t) { return k ? C * k * Math.exp(-k * t) / ek : C / H; }

    var land = { x: lateral(C), y: 0, z: C };
    var rest = { x: oY, y: 0, z: C + R };
    var aR = Math.abs(R);
    var rollT = aR < 0.3 ? 0.3 : clamp(2 * aR / Math.max(0.45 * speed(H), 1.5), 0.4, 4);
    var hop = aR < 0.3 ? 0.04 : clamp(0.15 + 0.035 * aR, 0.1, 1.6);

    function at(t) {
      if (!(t > 0)) return { x: 0, y: 0, z: 0, phase: 'tee' };
      if (t < H) { var s = along(t); return { x: lateral(s), y: height(s), z: s, phase: 'flight' }; }
      var u = (t - H) / rollT;
      if (u >= 1 || t >= H + rollT) return { x: rest.x, y: 0, z: rest.z, phase: 'rest' };
      var d = 1 - (1 - u) * (1 - u), y = 0, z = C + R * d;
      if (u < 0.36) { var a = u / 0.36; y = hop * 4 * a * (1 - a); }
      else if (u < 0.58) { var b = (u - 0.36) / 0.22; y = hop * 1.2 * b * (1 - b); }
      if (R < 0 && u < 0.36) z += 0.5 * Math.sin(Math.PI * u / 0.36); // hops on before it spins back
      return { x: land.x + (rest.x - land.x) * d, y: y, z: z, phase: 'roll' };
    }

    var samples = [], N = 96;
    for (var i = 0; i < N; i++) { var ti = H * i / N, p = at(ti); samples.push({ t: ti, x: p.x, y: p.y, z: p.z }); }
    samples.push({ t: H, x: land.x, y: 0, z: C });
    var apexT = k ? -Math.log(1 - sA * ek / C) / k : H * sA / C;

    return {
      club: club, carry: C, total: C + R, apex: A, launch: L, landing: D, hang: H, roll: R, rollT: rollT, apexT: apexT, start: start, curveY: cY,
      duration: H + rollT, land: land, rest: rest, apexPoint: { x: lateral(sA), y: A, z: sA },
      estimated: est, at: at, height: height, lateral: lateral, along: along, samples: samples
    };
  }
  // Drag rate k so the ball leaves at v0 and covers the carry C in H seconds:
  // C·k / (1 − e^(−kH)) = v0. 0 when v0 is no faster than the average speed.
  function solveK(C, H, v0) {
    if (!(v0 > 1.0005 * C / H)) return 0;
    var lo = 1e-6, hi = 30;
    for (var i = 0; i < 60; i++) {
      var mid = (lo + hi) / 2;
      if (C * mid / (1 - Math.exp(-mid * H)) > v0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  }
  // The points a camera has to fit for one shot: the tee, points all along the flight
  // (seen from the tee, the early climb sits higher in view than the apex, being much
  // closer), the apex, the landing spot and where it stopped.
  function keyPoints(tr) {
    var out = [{ x: 0, y: 0, z: 0 }, tr.apexPoint, tr.land, tr.rest];
    for (var i = 4; i < tr.samples.length; i += 6) out.push(tr.samples[i]);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Cameras
  // ---------------------------------------------------------------------------
  function camera(x, y, z, pitch, vfov, w, h, yaw) {
    yaw = yaw || 0;
    return { x: x, y: y, z: z, pitch: pitch, yaw: yaw, vfov: vfov, w: w, h: h, F: (h / 2) / Math.tan(vfov / 2),
      sp: Math.sin(pitch), cp: Math.cos(pitch), sy: Math.sin(yaw), cy: Math.cos(yaw) };
  }
  function toCam(cam, x, y, z) {
    var rx = x - cam.x, ry = y - cam.y, rz = z - cam.z;
    var X = rx * cam.cy - rz * cam.sy, Z1 = rx * cam.sy + rz * cam.cy;
    return { X: X, Y: ry * cam.cp - Z1 * cam.sp, Z: ry * cam.sp + Z1 * cam.cp };
  }
  function screenOf(cam, v) { return { x: cam.w / 2 + cam.F * v.X / v.Z, y: cam.h / 2 - cam.F * v.Y / v.Z, z: v.Z, s: cam.F / v.Z }; }
  // Screen position of a world point (x, y in CSS pixels), with its depth z and scale s
  // (pixels per yard there); null when it's behind the camera.
  function project(cam, x, y, z) { var v = toCam(cam, x, y, z); return v.Z < NEAR ? null : screenOf(cam, v); }
  function horizonY(cam) { return cam.h / 2 + cam.F * Math.tan(cam.pitch); }
  function inside(cam, p, m) {
    var q = project(cam, p.x, p.y, p.z);
    return !!q && q.x >= cam.w * m && q.x <= cam.w * (1 - m) && q.y >= cam.h * m && q.y <= cam.h * (1 - m);
  }
  // Tilt (and zoom) a camera at a fixed spot and heading so every point fits, from the
  // lowest near the bottom to the highest near the top; null if they can't all fit.
  function aim(x, y, z, yaw, points, w, h, minFov, maxFov, margin) {
    var probe = camera(x, y, z, 0, 40 * DEG, w, h, yaw), lo = Infinity, hi = -Infinity;
    for (var i = 0; i < points.length; i++) {
      var v = toCam(probe, points[i].x, points[i].y, points[i].z);
      if (v.Z < NEAR) return null;
      var a = Math.atan2(v.Y, v.Z);
      if (a < lo) lo = a;
      if (a > hi) hi = a;
    }
    var want = (hi - lo) / (1 - 2.4 * margin);
    if (want > maxFov) return null;
    var cam = camera(x, y, z, (hi + lo) / 2, Math.max(want, minFov), w, h, yaw);
    return points.every(function (p) { return inside(cam, p, margin); }) ? cam : null;
  }
  // From the tee box: standing at the back of it, 8 yds behind the ball, at eye height
  // (a little over 6 ft; tee boxes sit a touch above the fairway), looking down the
  // target line the way the golfer sees the hole. Steps back if the shot won't fit.
  function fitTee(points, w, h) {
    var back = 8, cam = null;
    for (var it = 0; it < 30 && !cam; it++) { cam = aim(-0.6, 2.4, -back, 0, points, w, h, 30 * DEG, 62 * DEG, 0.04); back *= 1.15; }
    return cam || camera(-0.6, 2.4, -back, -8 * DEG, 62 * DEG, w, h, 0);
  }
  // From the side: well off to the right of the hole and square to it, tee on the left,
  // so the whole arc shows against the sky: launch, peak height, the drop and the roll.
  function fitSide(points, w, h) {
    var z0 = Infinity, z1 = -Infinity, top = 0;
    points.forEach(function (p) { z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); top = Math.max(top, p.y); });
    var hf = Math.atan(Math.tan(17 * DEG) * w / h);
    var dist = Math.max(((z1 - z0) / 2 + 12) / Math.tan(hf), 40), camH = 3 + 0.35 * top, cam = null;
    for (var it = 0; it < 30 && !cam; it++) { cam = aim(dist, camH, (z0 + z1) / 2, -90 * DEG, points, w, h, 16 * DEG, 50 * DEG, 0.06); dist *= 1.1; }
    return cam || camera(dist, camH, (z0 + z1) / 2, -4 * DEG, 50 * DEG, w, h, -90 * DEG);
  }
  // Above the green, tilted down steeply and centred on the points (where the ball
  // finished and the green), so the result reads like a hole map.
  function fitGreen(points, w, h) {
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    points.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, pitch = -62 * DEG, vfov = 42 * DEG;
    var hf = Math.atan(Math.tan(vfov / 2) * w / h);
    var d = Math.max(((z1 - z0) / 2 + 8) / Math.tan(vfov / 2), ((x1 - x0) / 2 + 8) / Math.tan(hf), 24);
    var cam = null;
    for (var it = 0; it < 30; it++) {
      cam = camera(cx, d * Math.sin(-pitch), cz - d * Math.cos(pitch), pitch, vfov, w, h);
      if (points.every(function (p) { return inside(cam, p, 0.1); })) return cam;
      d *= 1.1;
    }
    return cam;
  }
  // ---------------------------------------------------------------------------
  // The course: laid out from the pin distance, the same every time for one seed
  // ---------------------------------------------------------------------------
  function rng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var FAIRWAY_HALF = 15; // a 30-yard fairway, the same as the dispersion charts
  // course(pin, far, seed): green and flag at `pin`, fairway up to the green, bunkers,
  // trees down both sides and behind the green, and yardage markers every 50 yds.
  function course(pin, far, seed) {
    var rnd = rng(seed || Math.round(pin * 37 + far));
    var half = FAIRWAY_HALF, green = { x: 0, z: pin, rx: 11, rz: 13 };
    var c = {
      pin: pin, far: far, seed: seed || 1, half: half, green: green,
      fairway: { z0: Math.min(10, pin - green.rz - 8), z1: pin - green.rz + 3 },
      bunkers: [{ x: -green.rx - 4.5, z: pin - 4, rx: 5.5, rz: 3.6 }, { x: green.rx + 3.5, z: pin + 6, rx: 4.6, rz: 3 }],
      trees: [], markers: []
    };
    if (pin > 140) c.bunkers.push({ x: half + 2, z: Math.round(pin * 0.62), rx: 7, rz: 3.6 });
    var end = Math.max(far, pin + green.rz) + 70;
    [-1, 1].forEach(function (side) {
      for (var z = -14; z < end; z += 8 + rnd() * 7) {
        var x = side * (half + 22 + rnd() * 16);
        c.trees.push({ x: x, z: z, h: 7 + rnd() * 6, r: 3 + rnd() * 2.2, tone: Math.floor(rnd() * 3) });
        if (rnd() < 0.55) c.trees.push({ x: x + side * (7 + rnd() * 9), z: z + rnd() * 5, h: 8 + rnd() * 6, r: 3.4 + rnd() * 2.4, tone: Math.floor(rnd() * 3) });
      }
    });
    for (var x = -96; x <= 96; x += 7 + rnd() * 6) {
      c.trees.push({ x: x, z: pin + green.rz + 34 + rnd() * 26, h: 9 + rnd() * 6, r: 3.8 + rnd() * 2.6, tone: Math.floor(rnd() * 3) });
    }
    c.clouds = [0, 1, 2, 3].map(function () { return { x: rnd(), y: 0.2 + rnd() * 0.55, w: 0.12 + rnd() * 0.12 }; });
    c.hills = [0, 1, 2].map(function () { return rnd() * 6.28; });
    for (var d = 50; d <= pin - 15; d += 50) c.markers.push(d);
    return c;
  }

  // ---------------------------------------------------------------------------
  // Drawing (canvas 2D, in CSS pixels)
  // ---------------------------------------------------------------------------
  var COL = {
    skyTop: '#76aee0', skyLow: '#d8ecf7', cloud: 'rgba(255,255,255,0.75)', hills: '#8eb197', treeline: '#4a7a55',
    rough: '#558d43', roughFar: '#86ad72', fairway: '#78b857', stripe: '#86c564', fringe: '#86c862', green: '#9bd873',
    tee: '#8acb66', sand: '#eedfb0', sandEdge: '#c9b078', trunk: '#6a4e37', leaves: ['#2e6a3a', '#3b7b45', '#285c33'],
    leafShade: 'rgba(0,0,0,0.16)', pole: '#f4f4f4', flag: '#e8463a', post: '#ffffff',
    tracer: '#ff5a1f', glow: 'rgba(255,90,31,0.3)', past: 'rgba(255,214,120,0.9)', ball: '#ffffff', ballEdge: 'rgba(0,0,0,0.45)',
    shadow: '0,0,0', ring: 'rgba(255,255,255,0.95)', roll: 'rgba(255,255,255,0.9)', pill: 'rgba(6,26,17,0.82)', pillEdge: 'rgba(232,195,95,0.6)', pillText: '#ffffff'
  };
  var FONT = '600 15px Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  function ellipsePts(cx, cz, rx, rz, n) {
    var out = [];
    for (var i = 0; i < n; i++) { var a = 2 * Math.PI * i / n; out.push([cx + rx * Math.cos(a), cz + rz * Math.sin(a)]); }
    return out;
  }
  function rectPts(x0, z0, x1, z1) { return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; }
  // A fairway: straight sides with rounded ends.
  function stadiumPts(half, z0, z1, cap) {
    var out = [], n = 8, i;
    for (i = 0; i <= n; i++) { var a = Math.PI * i / n; out.push([half * Math.cos(a), z0 + cap - cap * Math.sin(a)]); }
    for (i = 0; i <= n; i++) { var b = Math.PI + Math.PI * i / n; out.push([half * Math.cos(b), z1 - cap - cap * Math.sin(b)]); }
    return out;
  }
  function clipNear(v) {
    var out = [];
    for (var i = 0; i < v.length; i++) {
      var a = v[i], b = v[(i + 1) % v.length], ain = a.Z >= NEAR, bin = b.Z >= NEAR;
      if (ain) out.push(a);
      if (ain !== bin) {
        var t = (NEAR - a.Z) / (b.Z - a.Z);
        out.push({ X: a.X + (b.X - a.X) * t, Y: a.Y + (b.Y - a.Y) * t, Z: NEAR });
      }
    }
    return out;
  }
  // Trace a shape lying on the ground (points are [x, z]); false when it's all behind the camera.
  function groundPath(ctx, cam, pts) {
    ctx.beginPath();
    return addGround(ctx, cam, pts);
  }
  // The same, added to the path being built (so shapes that overlap fill once).
  function addGround(ctx, cam, pts) {
    var v = clipNear(pts.map(function (p) { return toCam(cam, p[0], 0, p[1]); }));
    if (v.length < 3) return false;
    for (var i = 0; i < v.length; i++) { var s = screenOf(cam, v[i]); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); }
    ctx.closePath();
    return true;
  }
  function fillGround(ctx, cam, pts, color) { if (groundPath(ctx, cam, pts)) { ctx.fillStyle = color; ctx.fill(); } }
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // A label in a dark pill; returns its box so labels can avoid each other.
  function pill(ctx, cam, x, y, text, avoid) {
    ctx.font = FONT;
    var pw = Math.ceil(ctx.measureText(text).width) + 20, ph = 28;
    var px = clamp(x - pw / 2, 4, cam.w - pw - 4), py = clamp(y - ph - 10, 4, cam.h - ph - 4);
    var box = { x: px, y: py, w: pw, h: ph };
    if (avoid && avoid.some(function (b) { return b && px < b.x + b.w + 4 && b.x < px + pw + 4 && py < b.y + b.h + 4 && b.y < py + ph + 4; })) return null;
    roundRectPath(ctx, px, py, pw, ph, 14);
    ctx.fillStyle = COL.pill;
    ctx.fill();
    ctx.strokeStyle = COL.pillEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = COL.pillText;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(text, px + pw / 2, py + ph / 2 + 1);
    return box;
  }

  function drawSky(ctx, cam, c, hy) {
    var g = ctx.createLinearGradient(0, 0, 0, Math.max(1, hy));
    g.addColorStop(0, COL.skyTop);
    g.addColorStop(1, COL.skyLow);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cam.w, Math.min(cam.h, hy));
    var sun = ctx.createRadialGradient(cam.w * 0.18, hy * 0.08, 0, cam.w * 0.18, hy * 0.08, Math.max(cam.w, hy) * 0.75);
    sun.addColorStop(0, 'rgba(255,248,224,0.75)');
    sun.addColorStop(0.35, 'rgba(255,244,214,0.28)');
    sun.addColorStop(1, 'rgba(255,244,214,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, cam.w, Math.min(cam.h, hy));
    ctx.fillStyle = COL.cloud;
    (c.clouds || []).forEach(function (k) {
      var cy = hy * k.y, cw = cam.w * k.w, cx = cam.w * k.x;
      if (cy < 8) return;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, cw * 0.22, 0, 0, 2 * Math.PI);
      ctx.ellipse(cx + cw * 0.35, cy - cw * 0.1, cw * 0.5, cw * 0.2, 0, 0, 2 * Math.PI);
      ctx.fill();
    });
    // Far hills, then a line of trees along the horizon.
    var ph = c.hills || [0, 2, 4];
    [[COL.hills, 11, 0.011], [COL.treeline, 5, 0.05]].forEach(function (layer, li) {
      ctx.fillStyle = layer[0];
      ctx.beginPath();
      ctx.moveTo(0, hy + 1);
      for (var x = 0; x <= cam.w + 4; x += 4) {
        var y = hy - layer[1] * (0.55 + 0.45 * Math.sin(x * layer[2] + ph[li])) - (li ? 2.5 * Math.abs(Math.sin(x * 0.21 + ph[2])) : 0);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(cam.w, hy + 1);
      ctx.closePath();
      ctx.fill();
    });
  }
  // Everything that doesn't move: sky, ground, fairway, green, bunkers, trees, flag.
  function drawCourse(ctx, cam, c) {
    var w = cam.w, h = cam.h, hy = horizonY(cam);
    var g0 = Math.max(0, hy);
    if (g0 < h) {
      var gr = ctx.createLinearGradient(0, g0, 0, h);
      gr.addColorStop(0, hy > 0 ? COL.roughFar : COL.rough);
      gr.addColorStop(Math.min(1, 0.35), COL.rough);
      ctx.fillStyle = gr;
      ctx.fillRect(0, g0, w, h - g0);
    }
    if (hy > 0) drawSky(ctx, cam, c, hy);

    fillGround(ctx, cam, rectPts(-6, -12, 6, 3), COL.tee);
    var fw = c.fairway, cap = Math.min(10, (fw.z1 - fw.z0) / 3);
    if (fw.z1 - fw.z0 > 6) {
      fillGround(ctx, cam, stadiumPts(c.half, fw.z0, fw.z1, cap), COL.fairway);
      for (var z = fw.z0 + cap; z + 8 <= fw.z1 - cap; z += 16) fillGround(ctx, cam, rectPts(-c.half, z, c.half, z + 8), COL.stripe);
    }
    var gn = c.green;
    fillGround(ctx, cam, ellipsePts(gn.x, gn.z, gn.rx + 2.4, gn.rz + 2.4, 36), COL.fringe);
    fillGround(ctx, cam, ellipsePts(gn.x, gn.z, gn.rx, gn.rz, 36), COL.green);
    c.bunkers.forEach(function (b) {
      if (!groundPath(ctx, cam, ellipsePts(b.x, b.z, b.rx, b.rz, 24))) return;
      ctx.fillStyle = COL.sand;
      ctx.fill();
      ctx.strokeStyle = COL.sandEdge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    var labels = drawMarkers(ctx, cam, c);

    // Trees and the flag, farthest first so nearer ones overlap them. A camera off to the
    // side of the hole leaves out the trees between it and the hole, which would hide it.
    var aside = Math.abs(cam.x) > c.half + 30;
    var things = c.trees.filter(function (t) { return !(aside && t.x * cam.x > 0); })
      .map(function (t) { return { t: t, q: project(cam, t.x, 0, t.z) }; })
      .filter(function (o) { return o.q && o.q.x > -60 && o.q.x < w + 60; });
    var flag = project(cam, 0, 0, c.pin);
    if (flag) things.push({ flag: true, q: flag });
    things.sort(function (a, b) { return b.q.z - a.q.z; });
    things.forEach(function (o) { if (o.flag) drawFlag(ctx, cam, c); else drawTree(ctx, cam, o.t, o.q); });
    if (cam.pitch > -40 * DEG) drawMarkerLabels(ctx, labels); // from above the green, the labels there say the distances
  }
  // A broadleaf or cypress: its trunk, then a canopy of overlapping clumps, lit from the
  // sun's side (upper left) and shaded on the other, as a painter would. Far off (a few
  // pixels), just a disc.
  var CLUMPS = [[0, 0, 1], [-0.5, 0.14, 0.72], [0.52, 0.1, 0.76], [-0.2, -0.4, 0.66], [0.28, -0.34, 0.62]];
  function drawTree(ctx, cam, t, base) {
    var top = project(cam, t.x, t.h, t.z);
    if (!top) return;
    var r = Math.max(1.5, t.r * base.s), cx = base.x + (top.x - base.x) * 0.66, cy = base.y + (top.y - base.y) * 0.66;
    ctx.strokeStyle = COL.trunk;
    ctx.lineWidth = Math.max(1, 0.5 * base.s);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.fillStyle = COL.leaves[t.tone % 3];
    if (r < 4) {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = COL.leafShade;
      ctx.beginPath(); ctx.arc(cx + r * 0.25, cy + r * 0.2, r * 0.75, 0, 2 * Math.PI); ctx.fill();
      return;
    }
    var k = 0.84, spin = (t.tone || 0) * 0.7;
    ctx.save();
    ctx.beginPath();
    CLUMPS.forEach(function (c, i) {
      var a = i ? spin : 0, x = c[0] * Math.cos(a) - c[1] * Math.sin(a), y = c[0] * Math.sin(a) + c[1] * Math.cos(a);
      ctx.moveTo(cx + x * r * k + c[2] * r * k, cy + y * r * k);
      ctx.arc(cx + x * r * k, cy + y * r * k, c[2] * r * k, 0, 2 * Math.PI);
    });
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = 'rgba(0,22,10,0.24)';
    ctx.beginPath(); ctx.arc(cx + r * 0.42, cy + r * 0.46, r * 0.9, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = 'rgba(255,250,214,0.16)';
    ctx.beginPath(); ctx.arc(cx - r * 0.42, cy - r * 0.48, r * 0.62, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
  }
  // A pine (Lake Tahoe's Jeffrey and lodgepole pines): a short trunk under three tiers of
  // branches narrowing to its top, each shaded on the side away from the light. From above
  // it's its crown, a disc like any tree's.
  var PINE = ['#22523a', '#2b5e41', '#1f4a35'];
  function drawPine(ctx, cam, t, base) {
    var top = project(cam, t.x, t.h, t.z);
    if (!top) return;
    var vx = top.x - base.x, vy = top.y - base.y, tall = Math.hypot(vx, vy), w = Math.max(1.2, t.r * base.s);
    ctx.fillStyle = PINE[t.tone % 3];
    if (tall < w * 1.5 || cam.pitch < -60 * DEG) {   // from above: its crown
      var mx = base.x + vx * 0.5, my = base.y + vy * 0.5;
      ctx.beginPath(); ctx.arc(mx, my, w, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = COL.leafShade;
      ctx.beginPath(); ctx.arc(mx + w * 0.22, my + w * 0.18, w * 0.72, 0, 2 * Math.PI); ctx.fill();
      return;
    }
    var px = -vy / tall, py = vx / tall;   // across the tree, on the screen
    function at(f, side) { return [base.x + vx * f + px * side, base.y + vy * f + py * side]; }
    var trunk = at(0.25, 0);
    ctx.strokeStyle = COL.trunk;
    ctx.lineWidth = Math.max(1, 0.4 * base.s);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(trunk[0], trunk[1]); ctx.stroke();
    var tiers = [[0.15, 0.58, 1], [0.38, 0.8, 0.76], [0.6, 1, 0.52]];
    function tri(a, b, c) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(b[0], b[1]); ctx.closePath(); ctx.fill(); }
    tiers.forEach(function (k) { tri(at(k[0], -w * k[2]), at(k[0], w * k[2]), at(k[1], 0)); });
    ctx.fillStyle = COL.leafShade;
    tiers.forEach(function (k) { tri(at(k[0], 0), at(k[0], w * k[2]), at(k[1], 0)); });
  }
  function drawFlag(ctx, cam, c) {
    var base = project(cam, 0, 0, c.pin);
    if (!base) return;
    // A real flagstick is 7 ft; far away it's drawn at least 22 px tall so it can be seen.
    var hgt = Math.max(2.4, 22 / base.s), top = project(cam, 0, hgt, c.pin);
    if (!top) return;
    var len = Math.max(6, base.y - top.y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, Math.max(2, 0.3 * base.s), Math.max(1, 0.12 * base.s), 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = COL.pole;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
    ctx.fillStyle = COL.flag;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(top.x + len * 0.55, top.y + len * 0.16);
    ctx.lineTo(top.x, top.y + len * 0.32);
    ctx.closePath();
    ctx.fill();
  }
  // White posts beside the fairway every 50 yds. Returns where their numbers go; those
  // are drawn after the trees, so a tree never hides one.
  function drawMarkers(ctx, cam, c) {
    var labels = [];
    c.markers.forEach(function (d) {
      var b = project(cam, -c.half - 2.5, 0, d);
      if (!b || b.x < 30 || b.x > cam.w || b.y < 20 || b.y > cam.h) return;
      var len = Math.max(8, 1.2 * b.s);
      ctx.fillStyle = COL.post;
      ctx.fillRect(b.x - 1.5, b.y - len, 3, len);
      var ty = b.y - 1;
      if (!labels.some(function (u) { return Math.abs(u.y - ty) < 18 && Math.abs(u.x - b.x) < 48; })) labels.push({ x: b.x - 5, y: ty, text: String(d) });
    });
    return labels;
  }
  // Where the yardage markers' numbers sit, as boxes for a label to keep clear of.
  function markerBoxes(ctx, cam, c) {
    if (!c || !c.markers) return [];
    ctx.font = FONT;
    return c.markers.map(function (d) {
      var b = project(cam, -c.half - 2.5, 0, d);
      if (!b || b.x < 30 || b.x > cam.w || b.y < 20 || b.y > cam.h) return null;
      var w = Math.ceil(ctx.measureText(String(d)).width);
      return { x: b.x - 5 - w, y: b.y - 16, w: w, h: 18 };
    }).filter(Boolean);
  }
  function drawMarkerLabels(ctx, labels) {
    ctx.font = FONT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    labels.forEach(function (l) {
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(l.text, l.x, l.y);
    });
  }
  function strokePath(ctx, pts, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) { if (i) ctx.lineTo(pts[i].x, pts[i].y); else ctx.moveTo(pts[i].x, pts[i].y); }
    ctx.stroke();
  }
  // One shot at time t: its tracer so far, the landing spot and roll, the ball and its
  // shadow. Earlier shots ('past') show only a thin tracer and where they stopped.
  function drawShot(ctx, cam, tr, t, past) {
    var H = tr.hang, end = Math.min(t, H), pts = [];
    for (var i = 0; i < tr.samples.length && tr.samples[i].t <= end; i++) pts.push(tr.samples[i]);
    if (t > 0 && t < H) pts.push(tr.at(t));
    var scr = pts.map(function (p) { return project(cam, p.x, p.y, p.z); }).filter(Boolean);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (scr.length > 1) {
      if (past) strokePath(ctx, scr, COL.past, 2);
      else { strokePath(ctx, scr, COL.glow, 9); strokePath(ctx, scr, COL.tracer, 3.4); strokePath(ctx, scr, 'rgba(255,240,226,0.9)', 1.2); }
    }
    if (t >= H) {
      var lq = project(cam, tr.land.x, 0, tr.land.z);
      if (lq && !past) {
        ctx.strokeStyle = COL.ring;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(lq.x, lq.y, Math.max(4.5, 1.2 * lq.s), Math.max(2.5, 1.2 * lq.s * Math.max(0.3, -cam.sp)), 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
      var now = tr.at(t), rq = project(cam, now.x, 0, now.z);
      if (lq && rq && !past) {
        ctx.setLineDash([2, 5]);
        strokePath(ctx, [lq, rq], COL.roll, 2);
        ctx.setLineDash([]);
      }
    }
    if (past) {
      var pq = project(cam, tr.rest.x, 0, tr.rest.z);
      if (pq) { ctx.fillStyle = COL.past; ctx.beginPath(); ctx.arc(pq.x, pq.y, 2.6, 0, 2 * Math.PI); ctx.fill(); }
      return;
    }
    var p = tr.at(t), sh = project(cam, p.x, 0, p.z), b = project(cam, p.x, p.y, p.z);
    if (!b) return;
    var r = clamp(0.18 * b.s, 3, 6.5);
    if (sh) {
      ctx.fillStyle = 'rgba(' + COL.shadow + ',' + (0.32 * (1 - clamp(p.y / 30, 0, 0.75))).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, r * 1.15, r * Math.max(0.4, -cam.sp), 0, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = COL.ball;
    ctx.strokeStyle = COL.ballEdge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(b.x, b.y - (p.y < 0.05 ? r * 0.6 : 0), r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  function yds(v) { return Math.round(v) + (Math.round(v) === 1 ? ' yd' : ' yds'); }
  // Where it finished, seen from above: the distance to the pin and where it landed.
  function drawResult(ctx, cam, tr, c, view) {
    var rest = project(cam, tr.rest.x, 0, tr.rest.z);
    if (!rest) return;
    if (view === 'overhead') {
      var pin = project(cam, 0, 0, c.pin), d = Math.hypot(tr.rest.x, tr.rest.z - c.pin);
      var boxes = [], box = null;
      if (pin && d >= 1) {
        ctx.setLineDash([7, 6]);
        strokePath(ctx, [rest, pin], 'rgba(255,255,255,0.95)', 2);
        ctx.setLineDash([]);
        box = pill(ctx, cam, (rest.x + pin.x) / 2, Math.min(rest.y, pin.y) - 30, yds(d) + ' to the pin');
      } else if (pin) box = pill(ctx, cam, rest.x, rest.y - 30, 'Next to the pin');
      if (box) boxes.push(box);
      var lq = project(cam, tr.land.x, 0, tr.land.z);
      if (lq && Math.abs(tr.roll) >= 3) pill(ctx, cam, lq.x, Math.max(lq.y, rest.y) + 52, 'Landed at ' + yds(tr.carry), boxes);
      return;
    }
  }
  function toPin(tr, c) { return Math.hypot(tr.rest.x, tr.rest.z - c.pin); }
  // The readout in the top corner: how far out and how high the ball is while it flies,
  // then the carry and total once it stops (and, from the tee, how close to the pin).
  function hudLines(tr, t, c, view) {
    if (!(t > 0)) return [];
    var p = tr.at(t);
    if (p.phase === 'flight') return [Math.round(tr.along ? tr.along(t) : p.z) + ' yds · ' + Math.round(p.y * 3) + ' ft high'];
    if (p.phase === 'roll') return [Math.round(tr.carry) + ' carry · rolling'];
    var out = [Math.round(tr.carry) + ' carry · ' + Math.round(tr.total) + ' total'];
    if (view === 'tee') { var d = toPin(tr, c); out.push(d < 1 ? 'Next to the pin' : yds(d) + ' to the pin'); }
    if (view === 'game' && tr.apex * 3 >= 6) out.push('Peak ' + Math.round(tr.apex * 3) + ' ft');
    return out;
  }
  function drawHud(ctx, cam, lines) {
    ctx.font = FONT;
    return lines.map(function (text, i) {
      var pw = Math.ceil(ctx.measureText(text).width) + 20;
      return pill(ctx, cam, 10 + pw / 2, 48 + i * 34, text);
    });
  }
  // From the side, the peak height is labelled once the ball has been over the top.
  // Above the apex, or just under it, or to one side, wherever the corner readout and the
  // yardage markers' numbers aren't.
  function drawApex(ctx, cam, tr, t, avoid) {
    if (t < tr.apexT || tr.apex * 3 < 6) return;
    var q = project(cam, tr.apexPoint.x, tr.apexPoint.y, tr.apexPoint.z), text = Math.round(tr.apex * 3) + ' ft';
    if (!q) return;
    [[0, -4], [0, 46], [70, -4], [-70, -4]].some(function (o) { return pill(ctx, cam, q.x + o[0], q.y + o[1], text, avoid); });
  }
  var VIEWS = ['tee', 'side', 'green'];
  // One frame. o: { cam, view: 'tee' | 'side' | 'green', course, bg (the course already
  // drawn for this camera, or null), past: [trajectories], cur: trajectory, t: seconds
  // into it, hud: false to leave out the corner readout }
  function drawFrame(ctx, o) {
    var cam = o.cam, t = o.t || 0, tr = o.cur;
    if (o.bg) ctx.drawImage(o.bg, 0, 0, cam.w, cam.h);
    else drawCourse(ctx, cam, o.course);
    (o.past || []).forEach(function (p) { drawShot(ctx, cam, p, p.duration, true); });
    if (!tr) return;
    drawShot(ctx, cam, tr, t, false);
    var done = t >= tr.duration, hud = [];
    if (o.view === 'green' && done) drawResult(ctx, cam, tr, o.course, 'overhead');
    else if (o.hud !== false) hud = drawHud(ctx, cam, hudLines(tr, t, o.course, o.view));
    if (o.view === 'side') drawApex(ctx, cam, tr, t, (hud || []).concat(markerBoxes(ctx, cam, o.course)));
  }

  // ---------------------------------------------------------------------------
  // Real holes (the Game tab): any shape of hole, as js/game.js builds it
  // ---------------------------------------------------------------------------
  // A heading is the direction a shot or camera faces on the ground: 0 is +z, and it
  // turns right as it grows (the same as a camera's yaw). Sideways is to the right.
  function fwd(heading) { return { x: Math.sin(heading), z: Math.cos(heading) }; }
  // From a spot and heading to the ground: `along` yds ahead and `side` yds to the right.
  function offsetPoint(x, z, heading, along, side) {
    var sh = Math.sin(heading), ch = Math.cos(heading);
    return { x: x + along * sh + side * ch, z: z + along * ch - side * sh };
  }
  // A shot's flight moved onto a hole: it starts at (x, z) and flies along `heading`.
  // The same shape as trajectory()'s result, with every point in hole coordinates.
  function place(tr, x0, z0, heading) {
    function w(p) { var q = offsetPoint(x0, z0, heading, p.z, p.x); return { x: q.x, y: p.y, z: q.z }; }
    var out = {};
    for (var k in tr) if (Object.prototype.hasOwnProperty.call(tr, k)) out[k] = tr[k];
    out.samples = tr.samples.map(function (s) { var q = w(s); q.t = s.t; return q; });
    out.at = function (t) { var p = tr.at(t), q = w(p); q.phase = p.phase; return q; };
    out.land = w(tr.land);
    out.rest = w(tr.rest);
    out.apexPoint = w(tr.apexPoint);
    out.origin = { x: x0, y: 0, z: z0 };
    out.heading = heading;
    out.local = tr;
    return out;
  }
  // The spot on the ground under a point on the screen, or null above the horizon.
  function unproject(cam, sx, sy) {
    var X = (sx - cam.w / 2) / cam.F, Y = -(sy - cam.h / 2) / cam.F;
    var ry = Y * cam.cp + cam.sp, Z1 = -Y * cam.sp + cam.cp;
    var rx = X * cam.cy + Z1 * cam.sy, rz = -X * cam.sy + Z1 * cam.cy;
    if (!(ry < -1e-9)) return null;
    var t = -cam.y / ry;
    return { x: cam.x + rx * t, z: cam.z + rz * t };
  }
  // Straight down from above, turned so `heading` points up the screen, high enough that
  // every point fits inside the margin (a share of the width and height on each side).
  function fitTop(points, w, h, heading, margin) {
    var sh = Math.sin(heading), ch = Math.cos(heading), u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    points.forEach(function (p) {
      var u = p.x * ch - p.z * sh, v = p.x * sh + p.z * ch;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    });
    var m = margin == null ? 0.08 : margin, vf = 40 * DEG, t = Math.tan(vf / 2);
    var halfU = (u1 - u0) / 2 / (1 - 2 * m), halfV = (v1 - v0) / 2 / (1 - 2 * m);
    var hgt = Math.max(halfV / t, halfU / (t * w / h), 12);
    var c = offsetPoint(0, 0, heading, (v0 + v1) / 2, (u0 + u1) / 2);
    return camera(c.x, hgt, c.z, -90 * DEG, vf, w, h, heading);
  }
  // When the Game's camera cuts to the landing: after the apex, once the ball has come down
  // to half its peak height, and at least 0.6 s before it lands (at once for a low shot).
  function landCut(tr) {
    var top = tr.apexPoint ? tr.apexPoint.y : 0, t = tr.hang;
    for (var i = 0; i < tr.samples.length; i++) {
      var s = tr.samples[i];
      if (s.t > tr.apexT && s.y <= 0.5 * top) { t = s.t; break; }
    }
    return Math.max(tr.apexT, Math.min(t, tr.hang - 0.6));
  }
  // Framed on where the ball comes down: from behind and above the landing spot, looking
  // down the line of the shot at about 30°, so the end of the descent, the landing, the
  // bounce and the roll all show, with a little ground round them (and anything in `extra`,
  // such as the pin when it comes down near one). tr: a shot placed on a hole (place()).
  function fitLanding(tr, w, h, heading, extra) {
    var tc = landCut(tr), o = tr.land;
    var pts = tr.samples.filter(function (s) { return s.t >= tc && s.t <= tr.hang; }).map(function (s) { return { x: s.x, y: s.y, z: s.z }; });
    pts.push({ x: tr.land.x, y: 0, z: tr.land.z }, { x: tr.rest.x, y: 0, z: tr.rest.z });
    [[-9, -10], [9, -10], [-9, 6], [9, 6]].forEach(function (q) { var g = offsetPoint(o.x, o.z, heading, q[1], q[0]); pts.push({ x: g.x, y: 0, z: g.z }); });
    (extra || []).forEach(function (p) { pts.push({ x: p.x, y: p.y || 0, z: p.z }); });
    var sh = Math.sin(heading), ch = Math.cos(heading);
    var local = pts.map(function (p) { var dx = p.x - o.x, dz = p.z - o.z; return { x: dx * ch - dz * sh, y: p.y || 0, z: dx * sh + dz * ch }; });
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    local.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, pitch = -30 * DEG, vfov = 44 * DEG, d = Math.max(30, (z1 - z0) * 0.9), cam = null;
    for (var it = 0; it < 40; it++) {
      cam = camera(cx, d * Math.sin(-pitch), cz - d * Math.cos(pitch), pitch, vfov, w, h, 0);
      if (local.every(function (p) { return inside(cam, p, 0.08); })) break;
      d *= 1.1;
    }
    var q = offsetPoint(o.x, o.z, heading, cam.z, cam.x);
    return camera(q.x, cam.y, q.z, cam.pitch, cam.vfov, w, h, heading);
  }
  // From behind the ball at (x0, z0), facing `heading`, framed like the tee box view.
  function fitBehind(points, w, h, x0, z0, heading) {
    var sh = Math.sin(heading), ch = Math.cos(heading);
    var local = points.map(function (p) {
      var dx = p.x - x0, dz = p.z - z0;
      return { x: dx * ch - dz * sh, y: p.y || 0, z: dx * sh + dz * ch };
    });
    var c = fitTee(local, w, h), q = offsetPoint(x0, z0, heading, c.z, c.x);
    return camera(q.x, c.y, q.z, c.pitch, c.vfov, w, h, heading + c.yaw);
  }

  var HCOL = {
    water: '#4b97cf', waterEdge: '#d9ecf5', redStake: '#d6332a', ob: '#7f9a6c', whiteStake: '#ffffff', range: '#6c9f58',
    path: 'rgba(226,223,208,0.9)', cup: '#111a15', markers: { 100: '#d6332a', 150: '#ffffff', 200: '#2f6fd6' }
  };
  // A stake 1.1 yds tall, about as thick as a real one near by (at least 0.8 px). From high
  // above (the map) it's a dot; seen from low down, one too far off to stand 3 px tall isn't
  // drawn, so the boundary isn't a row of dots along the horizon.
  function post(ctx, cam, x, z, color, top) {
    var b = project(cam, x, 0, z), t = project(cam, x, top || 1.1, z);
    if (!b || !t || b.x < -10 || b.x > cam.w + 10 || b.y < -10 || b.y > cam.h + 10) return;
    if (Math.abs(b.y - t.y) < 3) {
      if (cam.pitch > -60 * DEG) return;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(b.x, b.y, 2.6, 0, 2 * Math.PI); ctx.fill();
      return;
    }
    var w = clamp(0.1 * b.s, 0.8, 2.5);
    if (w > 1.2) {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = w + 2;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(t.x, t.y - 0.01); ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(t.x, t.y - 0.01); ctx.stroke();
  }
  // A flag on a pin at (x, z), at least 22 px tall so it can be seen from far away.
  function flagAt(ctx, cam, x, z) {
    var base = project(cam, x, 0, z);
    if (!base) return;
    var hgt = Math.max(2.4, 22 / base.s), top = project(cam, x, hgt, z);
    if (!top) return;
    var len = Math.max(6, Math.hypot(base.x - top.x, base.y - top.y));
    ctx.fillStyle = HCOL.cup;
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, Math.max(2.5, 0.06 * base.s), Math.max(1.4, 0.06 * base.s * Math.max(0.3, -cam.sp)), 0, 0, 2 * Math.PI);
    ctx.fill();
    if (len < 8) return; // straight down from above: the cup is enough, the map draws its own flag
    ctx.strokeStyle = COL.pole;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    ctx.fillStyle = COL.flag;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(top.x + len * 0.55, top.y + len * 0.16);
    ctx.lineTo(top.x, top.y + len * 0.32);
    ctx.closePath();
    ctx.fill();
  }
  // Mowing stripes across a fairway, clipped to it (its outline must be the current path):
  // bands 14 yds deep every 28 yds, square to its spine (o.spine, from GolfGame: its hole's
  // line of play, corners rounded), so on a dogleg they turn with the hole.
  function stripes(ctx, cam, o) {
    var sp = o.spine;
    if (!sp || sp.pts.length < 2) return;
    ctx.save();
    ctx.clip();
    ctx.fillStyle = COL.stripe;
    for (var s = sp.s0 + 8; s < sp.s1; s += 28) {
      var l = [], r = [];
      [s, s + 7, s + 14].forEach(function (t) {
        var c = spineAt(sp, Math.min(t, sp.s1)), ch = Math.cos(c.h), sh = Math.sin(c.h);
        l.push([c.x - ch * sp.span, c.z + sh * sp.span]);
        r.unshift([c.x + ch * sp.span, c.z - sh * sp.span]);
      });
      if (groundPath(ctx, cam, l.concat(r))) ctx.fill();
    }
    ctx.restore();
  }
  // The point s yds along a spine, and its heading there.
  function spineAt(sp, s) {
    var p = sp.pts, i = 0;
    while (i < p.length - 2 && p[i + 1].s < s) i++;
    var a = p[i], b = p[i + 1], u = clamp((s - a.s) / ((b.s - a.s) || 1), 0, 1), dh = b.h - a.h;
    if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI;
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + dh * u };
  }
  // Cart paths: strips of pale ground 8 ft wide (H.ground.pathStrips, from GolfGame), filled
  // together so where two meet isn't paler.
  function cartPaths(ctx, cam, G) {
    var any = false;
    ctx.beginPath();
    (G.pathStrips || []).forEach(function (o) { if (addGround(ctx, cam, o.poly)) any = true; });
    if (!any) return;
    ctx.fillStyle = HCOL.path;
    ctx.fill();
  }
  // The lie of the land on the map from above (H.ground.elev, from GolfGame): each slope
  // shaded as if lit from the north-west, darker facing away and lighter facing the light,
  // made once per course as a small image, a pixel for each height in the grid, and kept
  // inside the course's boundary.
  function shadeOf(G) {
    if (G.shade !== undefined) return G.shade;
    var e = G.elev, cv = e && typeof document !== 'undefined' ? document.createElement('canvas') : null, c = cv && cv.getContext ? cv.getContext('2d') : null;
    if (!c) return (G.shade = null);
    cv.width = e.nx; cv.height = e.nz;
    var img = c.createImageData(e.nx, e.nz), d = img.data, LX = -0.5, LY = 0.7071, LZ = 0.5, EX = 2.4;
    for (var j = 0; j < e.nz; j++) {
      for (var i = 0; i < e.nx; i++) {
        var a = e.h[j * e.nx + Math.max(0, i - 1)], b = e.h[j * e.nx + Math.min(e.nx - 1, i + 1)];
        var u = e.h[Math.max(0, j - 1) * e.nx + i], v = e.h[Math.min(e.nz - 1, j + 1) * e.nx + i];
        var gx = EX * (b - a) / 3 / (2 * e.step), gz = EX * (v - u) / 3 / (2 * e.step), n = Math.sqrt(gx * gx + 1 + gz * gz);
        var lit = (-gx * LX + LY - gz * LZ) / n - LY, k = 4 * (j * e.nx + i);
        if (lit < 0) { d[k] = 0; d[k + 1] = 20; d[k + 2] = 0; d[k + 3] = Math.min(125, -lit * 800); }
        else { d[k] = 255; d[k + 1] = 255; d[k + 2] = 230; d[k + 3] = Math.min(75, lit * 600); }
      }
    }
    c.putImageData(img, 0, 0);
    // Only on the course: kept inside its boundary.
    if (G.boundary) {
      c.globalCompositeOperation = 'destination-in';
      c.beginPath();
      G.boundary.forEach(function (q, k) { var px = (q[0] - e.x0) / e.step + 0.5, pz = (q[1] - e.z0) / e.step + 0.5; if (k) c.lineTo(px, pz); else c.moveTo(px, pz); });
      c.closePath();
      c.fill();
      c.globalCompositeOperation = 'source-over';
    }
    return (G.shade = cv);
  }
  function drawShade(ctx, cam, G) {
    var e = G.elev, sh = e && cam.pitch < -80 * DEG ? shadeOf(G) : null;
    if (!sh) return;
    var p0 = project(cam, e.x0, 0, e.z0), px = project(cam, e.x0 + e.step, 0, e.z0), pz = project(cam, e.x0, 0, e.z0 + e.step);
    if (!p0 || !px || !pz) return;
    // The heights are 6 yds apart, too coarse to show close up: it fades as the map zooms in
    // past 4 px a yard (a third as strong by 11).
    var k = Math.hypot(px.x - p0.x, px.y - p0.y) / e.step;
    ctx.save();
    ctx.globalAlpha = clamp((14 - k) / 10, 0.3, 1);
    ctx.transform(px.x - p0.x, px.y - p0.y, pz.x - p0.x, pz.y - p0.y, p0.x, p0.y);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sh, -0.5, -0.5);
    ctx.restore();
  }
  // Everything on a hole that doesn't move, on the course's ground (H.ground, from
  // GolfGame.buildHole): out of bounds and the lake beyond the boundary; the rough,
  // practice ground, fairways (mowed in stripes), ponds, tee boxes, greens, bunkers and cart
  // paths; the yardage markers and the stakes along the boundary (white for out of
  // bounds, red by the lake); then the trees (cypress, or pines) and the flag, farthest
  // first. pin is { x, z }.
  // opts.near: leave out trees closer to the camera than this (yds), so a view from behind
  // the ball isn't blocked by the tree it's under.
  function drawHole(ctx, cam, H, pin, opts) {
    opts = opts || {};
    var G = H.ground, w = cam.w, h = cam.h, hy = horizonY(cam), g0 = Math.max(0, hy);
    if (g0 < h) { ctx.fillStyle = HCOL.ob; ctx.fillRect(0, g0, w, h - g0); }
    if (hy > 0) drawSky(ctx, cam, H, hy);
    if (groundPath(ctx, cam, G.lake)) {
      ctx.fillStyle = waterFill(ctx, cam, hy);
      ctx.fill();
      ctx.strokeStyle = HCOL.waterEdge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (groundPath(ctx, cam, G.boundary)) {
      var gr = ctx.createLinearGradient(0, g0, 0, h);
      gr.addColorStop(0, hy > 0 ? COL.roughFar : COL.rough);
      gr.addColorStop(0.35, COL.rough);
      ctx.fillStyle = gr;
      ctx.fill();
    }
    G.ranges.forEach(function (o) { fillGround(ctx, cam, o.poly, HCOL.range); });
    G.fairways.forEach(function (o) {
      if (!groundPath(ctx, cam, o.poly)) return;
      ctx.fillStyle = COL.fairway;
      ctx.fill();
      stripes(ctx, cam, o);
    });
    (G.ponds || []).forEach(function (o) {
      if (!groundPath(ctx, cam, o.poly)) return;
      ctx.fillStyle = waterFill(ctx, cam, hy);
      ctx.fill();
      ctx.strokeStyle = HCOL.waterEdge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    G.tees.forEach(function (o) { fillGround(ctx, cam, o.poly, COL.tee); });
    if (H.teeBoxDrawn) fillGround(ctx, cam, H.teeBox, COL.tee);
    drawShade(ctx, cam, G); // the slopes, on the map; under the greens, which putt level
    grain(ctx, cam, g0);
    G.greens.forEach(function (o, i) { if (i !== H.green.index) fillGround(ctx, cam, o.poly, COL.green); });
    fillGround(ctx, cam, H.green.fringePoly, COL.fringe);
    if (groundPath(ctx, cam, H.green.poly)) {
      ctx.fillStyle = COL.green;
      ctx.fill();
      var gq = project(cam, H.green.x, 0, H.green.z);
      if (gq) {
        var gr2 = Math.max(6, 16 * gq.s), sheen = ctx.createRadialGradient(gq.x - gr2 * 0.2, gq.y - gr2 * 0.15, 0, gq.x, gq.y, gr2);
        sheen.addColorStop(0, 'rgba(255,255,230,0.22)');
        sheen.addColorStop(1, 'rgba(255,255,230,0)');
        ctx.fillStyle = sheen;
        ctx.fill();
      }
    }
    G.bunkers.forEach(function (o) {
      if (!groundPath(ctx, cam, o.poly)) return;
      ctx.fillStyle = COL.sand;
      ctx.fill();
      // the lip's shadow, just inside the edge
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(150,118,60,0.38)';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = COL.sandEdge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    cartPaths(ctx, cam, G);
    // The yardage markers: discs a yard across (no bigger than 9 px, near by; one too far off
    // to be a pixel across isn't drawn), and on the map at least 3.5 px.
    var top = cam.pitch < -60 * DEG;
    H.markers.forEach(function (m) {
      var q = project(cam, m.x, 0, m.z);
      if (!q) return;
      var rx = top ? Math.max(3.5, 0.5 * q.s) : Math.min(9, 0.5 * q.s);
      if (rx < 1) return;
      ctx.fillStyle = HCOL.markers[m.d] || '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = Math.min(1.5, rx * 0.4);
      ctx.beginPath();
      ctx.ellipse(q.x, q.y, rx, Math.max(top ? 1.6 : 0.6, rx * Math.max(0.3, -cam.sp)), 0, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    });
    G.obStakes.forEach(function (s) { post(ctx, cam, s[0], s[1], HCOL.whiteStake); });
    G.lakeStakes.forEach(function (s) { post(ctx, cam, s[0], s[1], HCOL.redStake); });
    var near = opts.near || 0;
    treeShadows(ctx, cam, G.trees, near);
    var things = [];
    G.trees.forEach(function (t) {
      var q = project(cam, t.x, 0, t.z);
      if (q && q.z >= near && q.x > -100 && q.x < w + 100 && q.y > -100 && q.y < h + 400) things.push({ t: t, q: q });
    });
    if (pin) { var fq = project(cam, pin.x, 0, pin.z); if (fq) things.push({ flag: true, q: fq }); }
    things.sort(function (a, b) { return b.q.z - a.q.z; });
    var tree = G.treeKind === 'pine' ? drawPine : drawTree;
    things.forEach(function (o) { if (o.flag) flagAt(ctx, cam, pin.x, pin.z); else tree(ctx, cam, o.t, o.q); });
    atmosphere(ctx, cam, hy);
  }


  // ---------------------------------------------------------------------------
  // Light and air: the sun, shadows, water, grain, haze
  // ---------------------------------------------------------------------------
  // The sun is low over the left shoulder: trees throw their shadows along SUN (hole
  // coordinates), about half as long as they are tall.
  var SUN = { x: 0.78, z: 0.42, len: 0.55 };
  function treeShadows(ctx, cam, trees, near) {
    var n = 0;
    ctx.beginPath();
    (trees || []).forEach(function (t) {
      var q = project(cam, t.x, 0, t.z);
      if (!q || q.z < near || q.x < -200 || q.x > cam.w + 200 || q.y < -200 || q.y > cam.h + 300) return;
      var L = (t.h || 8) * SUN.len, cx = t.x + SUN.x * L * 0.45, cz = t.z + SUN.z * L * 0.45, rx = t.r * 0.95, rz = t.r * 0.95 + L * 0.45, pts = [];
      for (var i = 0; i < 12; i++) {
        var a = 2 * Math.PI * i / 12, u = Math.cos(a) * rz, v = Math.sin(a) * rx;
        pts.push([cx + SUN.x * u - SUN.z * v, cz + SUN.z * u + SUN.x * v]);
      }
      if (addGround(ctx, cam, pts)) n++;
    });
    if (n) { ctx.fillStyle = 'rgba(0,30,12,0.24)'; ctx.fill(); }
  }
  // Water: from low down it mirrors the sky toward the horizon and deepens near by.
  function waterFill(ctx, cam, hy) {
    if (cam.pitch < -60 * DEG) return HCOL.water;
    var g = ctx.createLinearGradient(0, Math.max(0, hy), 0, cam.h);
    g.addColorStop(0, '#b5d8ee');
    g.addColorStop(0.22, '#64a6d6');
    g.addColorStop(1, '#2a6ca3');
    return g;
  }
  // A fine grain over the grass, so it reads as turf and not as paint.
  var GRAIN = null;
  function grain(ctx, cam, g0) {
    if (GRAIN === null) {
      GRAIN = false;
      if (typeof document !== 'undefined') {
        var c = document.createElement('canvas'), x = c.getContext && c.getContext('2d');
        if (x) {
          c.width = c.height = 96;
          var img = x.createImageData(96, 96), d = img.data, r = rng(7);
          for (var i = 0; i < d.length; i += 4) { var v = 128 + (r() - 0.5) * 80; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
          x.putImageData(img, 0, 0);
          GRAIN = c;
        }
      }
    }
    if (!GRAIN || g0 >= cam.h) return;
    var pat = ctx.createPattern(GRAIN, 'repeat');
    if (!pat) return;
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = pat;
    ctx.fillRect(0, g0, cam.w, cam.h - g0);
    ctx.restore();
  }
  // From low down: the haze of distance along the horizon, and a soft vignette.
  function atmosphere(ctx, cam, hy) {
    if (cam.pitch < -60 * DEG) return;
    var w = cam.w, h = cam.h;
    if (hy > 0 && hy < h) {
      var deep = (h - hy) * 0.2, hz = ctx.createLinearGradient(0, hy - 6, 0, hy + deep);
      hz.addColorStop(0, 'rgba(226,238,246,0.38)');
      hz.addColorStop(1, 'rgba(226,238,246,0)');
      ctx.fillStyle = hz;
      ctx.fillRect(0, hy - 6, w, deep + 6);
    }
    var vg = ctx.createRadialGradient(w / 2, h * 0.46, Math.min(w, h) * 0.38, w / 2, h * 0.5, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  // ---------------------------------------------------------------------------
  // Cameras for the game: aiming and putting from behind the ball, and a hole's intro
  // ---------------------------------------------------------------------------
  // Aiming, from behind the ball as golf games and television do it: 7 yds back and 3.6 up,
  // looking down the line at `heading`, tilted so the aim (d yds out) sits a little above
  // the middle and the ball near the foot of the view.
  function fitAim(x0, z0, heading, d, w, h) {
    var back = 7, up = 3.6, at = Math.atan(up / (back + Math.max(1, d)));
    var pitch = -clamp(at + 7.4 * DEG, 8 * DEG, 14 * DEG), q = offsetPoint(x0, z0, heading, -back, 0);
    return camera(q.x, up, q.z, pitch, 50 * DEG, w, h, heading);
  }
  // Putting: low behind the ball, the hole up the screen.
  function fitPutt(x0, z0, heading, d, w, h) {
    var back = 2.6, up = 1.25, at = Math.atan(up / (back + Math.max(0.5, d)));
    var pitch = -clamp(at + 9 * DEG, 10 * DEG, 24 * DEG), q = offsetPoint(x0, z0, heading, -back, 0);
    return camera(q.x, up, q.z, pitch, 46 * DEG, w, h, heading);
  }
  // A hole's intro, the way television opens one: from high behind the tee down the hole,
  // then (on a par 4 or 5) over the landing area toward the green, then the green and its
  // flag from the approach. H: a hole from GolfGame.buildHole.
  function introCams(H, pin, w, h) {
    var tee = H.start, L = H.L, out = [];
    var land = H.at(Math.min(L * 0.55, 240)), hd1 = Math.atan2(land.x - tee.x, land.z - tee.z), dl = Math.hypot(land.x - tee.x, land.z - tee.z);
    var c1 = offsetPoint(tee.x, tee.z, hd1, -26, 0), y1 = 16;
    out.push(camera(c1.x, y1, c1.z, -(Math.atan(y1 / (26 + dl)) + 5 * DEG), 46 * DEG, w, h, hd1));
    var g = { x: H.green.x, z: H.green.z };
    if (L > 260) {
      var m = H.at(L * 0.38), hd2 = Math.atan2(g.x - m.x, g.z - m.z), c2 = offsetPoint(m.x, m.z, hd2, -30, 0), y2 = Math.max(45, L * 0.16);
      var d2 = Math.hypot(g.x - c2.x, g.z - c2.z);
      out.push(camera(c2.x, y2, c2.z, -(Math.atan(y2 / d2) + 6 * DEG), 46 * DEG, w, h, hd2));
    }
    var a = H.at(Math.max(0, L - 40)), hd3 = Math.atan2(pin.x - a.x, pin.z - a.z), c3 = offsetPoint(pin.x, pin.z, hd3, -38, 0), y3 = 7;
    out.push(camera(c3.x, y3, c3.z, -Math.atan(y3 / 38), 38 * DEG, w, h, hd3));
    return out;
  }
  // ---------------------------------------------------------------------------
  // The club at address: what a golfer sees standing over the ball, drawn big at the foot of
  // the view from behind the ball (as golf games do, so the club reads at a glance). The
  // ball, a tee under it on the tee, and the head soled just behind it, with the shaft
  // running up and away to his hands (to the left for a right-hander, so a left-hander's is
  // mirrored). Each kind of club has its own head: a driver's big dark crown, a fairway
  // wood's and a hybrid's smaller ones, an iron's satin cavity back, a wedge's taller
  // blade, a putter's long blade with its line.
  //   o: { x, y (where the ball sits on the screen), W (the view's width), kind ('driver',
  //   'wood', 'hybrid', 'iron', 'wedge' or 'putter'), hand (1, or -1 for a left-hander),
  //   teed, lie ('rough', 'bunker', …), alpha, noBall (the ball's gone: the club, and the tee left behind) }
  var HEAD = { driver: 0.23, wood: 0.19, hybrid: 0.172, iron: 0.158, wedge: 0.152, putter: 0.21 };
  function clubKindOf(club) {
    var c = String(club || '');
    if (c === 'Putter') return 'putter';
    if (isWedge(c)) return 'wedge';
    if (c === 'Driver') return 'driver';
    if (/^\d+w$/.test(c)) return 'wood';
    if (/^\d+hy$/.test(c)) return 'hybrid';
    return 'iron';
  }
  function drawBall(ctx, x, y, r) {
    var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.62, '#f1f3f2');
    g.addColorStop(1, '#bfc6c3');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
    // a few dimples catching the light
    ctx.fillStyle = 'rgba(120,132,128,0.18)';
    [[0.3, 0.25], [-0.25, 0.35], [0.05, -0.05], [0.45, -0.2], [-0.4, -0.05], [0.15, 0.55], [-0.1, 0.62], [0.55, 0.3]].forEach(function (d) {
      ctx.beginPath(); ctx.arc(x + d[0] * r, y + d[1] * r, r * 0.11, 0, 2 * Math.PI); ctx.fill();
    });
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(x, y, r - 0.4, 0, 2 * Math.PI); ctx.stroke();
  }
  function metal(ctx, x0, y0, x1, y1, stops) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function drawAddress(ctx, o) {
    var kind = o.kind || 'iron', hw = clamp(o.W * (HEAD[kind] || 0.16), 44, 132), br = clamp(o.W * 0.036, 8, 19);
    var teed = !!o.teed && kind !== 'putter', lift = teed ? (kind === 'driver' ? br * 1.25 : br * 0.55) : 0;
    ctx.save();
    if (o.alpha != null) ctx.globalAlpha = o.alpha;
    ctx.translate(o.x, o.y);
    if (o.hand < 0) ctx.scale(-1, 1);
    // Soft contact shadows on the grass: the ball's, and the head's behind it.
    if (!o.noBall) {
      var sg = ctx.createRadialGradient(0, br * 0.15, 0, 0, br * 0.15, br * 1.6);
      sg.addColorStop(0, 'rgba(0,25,10,0.42)'); sg.addColorStop(1, 'rgba(0,25,10,0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.ellipse(0, br * 0.15, br * 1.6, br * 0.55, 0, 0, 2 * Math.PI); ctx.fill();
    }
    var hy = br * (kind === 'putter' ? 0.5 : 0.6) + hw * (kind === 'driver' || kind === 'wood' || kind === 'hybrid' ? 0.02 : 0.06);   // the head sits just behind (below) the ball
    var hs = ctx.createRadialGradient(-hw * 0.04, hy + hw * 0.16, 0, -hw * 0.04, hy + hw * 0.16, hw * 0.62);
    hs.addColorStop(0, 'rgba(0,25,10,0.38)'); hs.addColorStop(1, 'rgba(0,25,10,0)');
    ctx.fillStyle = hs;
    ctx.beginPath(); ctx.ellipse(-hw * 0.04, hy + hw * 0.16, hw * 0.62, hw * 0.16, 0, 0, 2 * Math.PI); ctx.fill();
    // The tee, and the ball on it.
    if (teed) {
      ctx.fillStyle = metal(ctx, -br * 0.18, 0, br * 0.18, 0, [[0, '#d9d2c3'], [0.5, '#fbf8f1'], [1, '#c2b9a6']]);
      ctx.beginPath();
      ctx.moveTo(-br * 0.5, -lift + br * 0.15); ctx.lineTo(br * 0.5, -lift + br * 0.15);
      ctx.lineTo(br * 0.13, -lift + br * 0.45); ctx.lineTo(br * 0.1, br * 0.25); ctx.lineTo(-br * 0.1, br * 0.25); ctx.lineTo(-br * 0.13, -lift + br * 0.45);
      ctx.closePath(); ctx.fill();
    }
    if (!o.noBall) drawBall(ctx, 0, -br - lift + br * 0.15, br);
    // Grass round the ball in the rough, sand in a bunker.
    if (o.lie === 'rough' || o.lie === 'trees') {
      ctx.strokeStyle = 'rgba(46,96,40,0.95)';
      ctx.lineWidth = 1.6;
      for (var k = 0; k < 16; k++) {
        var gx = -br * 1.5 + k * br * 0.2, ht = br * (0.55 + 0.4 * Math.abs(Math.sin(k * 2.3)));
        ctx.beginPath(); ctx.moveTo(gx, br * 0.25); ctx.quadraticCurveTo(gx + br * 0.1, br * 0.2 - ht * 0.5, gx + br * 0.22 * Math.sin(k), br * 0.2 - ht); ctx.stroke();
      }
    } else if (o.lie === 'bunker') {
      var sd = ctx.createRadialGradient(0, br * 0.1, 0, 0, br * 0.1, br * 1.5);
      sd.addColorStop(0, 'rgba(222,203,154,0.95)'); sd.addColorStop(1, 'rgba(222,203,154,0)');
      ctx.fillStyle = sd;
      ctx.beginPath(); ctx.ellipse(0, br * 0.05, br * 1.5, br * 0.6, 0, 0, 2 * Math.PI); ctx.fill();
    }
    // The shaft, from the hosel at the heel up toward his hands (drawn first, under the head).
    var hx = -hw * 0.47, hyH = hy - hw * 0.1, ang = kind === 'putter' ? -1.95 : -2.25, len = o.W * 0.5;   // up and to the left
    var sx = hx + Math.cos(ang) * len, sy = hyH + Math.sin(ang) * len, graphite = kind === 'driver' || kind === 'wood' || kind === 'hybrid';
    ctx.lineCap = 'round';
    var fade = function (c0, c1) { var g = ctx.createLinearGradient(hx, hyH, sx, sy); g.addColorStop(0, c0); g.addColorStop(0.55, c0); g.addColorStop(1, c1); return g; };
    ctx.strokeStyle = fade('rgba(0,0,0,0.3)', 'rgba(0,0,0,0)');
    ctx.lineWidth = Math.max(3.5, hw * 0.06);
    ctx.beginPath(); ctx.moveTo(hx, hyH); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.strokeStyle = graphite ? fade('rgba(52,58,64,1)', 'rgba(52,58,64,0)') : fade('rgba(214,220,226,1)', 'rgba(214,220,226,0)');
    ctx.lineWidth = Math.max(2.2, hw * 0.036);
    ctx.beginPath(); ctx.moveTo(hx, hyH); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.strokeStyle = graphite ? fade('rgba(150,160,170,0.6)', 'rgba(150,160,170,0)') : fade('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)');
    ctx.lineWidth = Math.max(0.8, hw * 0.01);
    ctx.beginPath(); ctx.moveTo(hx + 0.6, hyH - 0.6); ctx.lineTo(sx + 0.6, sy - 0.6); ctx.stroke();
    ctx.translate(-hw * 0.04, hy);
    if (kind === 'driver' || kind === 'wood' || kind === 'hybrid') {
      var d = kind === 'driver' ? 1 : kind === 'wood' ? 0.85 : 0.8, W = hw, Hh = hw * 0.27 * d;
      // the skirt: the side of the head, just showing below the crown at the back
      ctx.beginPath();
      ctx.moveTo(-W * 0.5, -Hh * 0.1);
      ctx.bezierCurveTo(-W * 0.56, Hh * 0.82, -W * 0.22, Hh * 1.17, W * 0.05, Hh * 1.15);
      ctx.bezierCurveTo(W * 0.4, Hh * 1.12, W * 0.62, Hh * 0.56, W * 0.52, -Hh * 0.2);
      ctx.closePath();
      ctx.fillStyle = metal(ctx, 0, 0, 0, Hh * 1.3, [[0, '#2a2f34'], [1, '#08090a']]);
      ctx.fill();
      // the crown: wide and shallow, flatter along the face (the far edge)
      ctx.beginPath();
      ctx.moveTo(-W * 0.5, -Hh * 0.18);
      ctx.bezierCurveTo(-W * 0.32, -Hh * 0.82, W * 0.3, -Hh * 0.88, W * 0.52, -Hh * 0.28);
      ctx.bezierCurveTo(W * 0.6, Hh * 0.25, W * 0.34, Hh * 1.02, W * 0.04, Hh * 1.04);
      ctx.bezierCurveTo(-W * 0.3, Hh * 1.02, -W * 0.56, Hh * 0.5, -W * 0.5, -Hh * 0.18);
      ctx.closePath();
      var cg = ctx.createRadialGradient(-W * 0.12, -Hh * 0.35, W * 0.05, 0, 0, W * 0.62);
      cg.addColorStop(0, kind === 'hybrid' ? '#4b525a' : '#3b4148');
      cg.addColorStop(0.55, '#1d2125');
      cg.addColorStop(1, '#0d0f11');
      ctx.fillStyle = cg;
      ctx.fill();
      // the skirt's edge and the face's top line catching the light
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.strokeStyle = metal(ctx, -W * 0.45, 0, W * 0.5, 0, [[0, 'rgba(210,216,222,0.5)'], [0.5, 'rgba(245,247,249,0.95)'], [1, 'rgba(190,198,205,0.6)']]);
      ctx.lineWidth = Math.max(1.2, W * 0.022);
      ctx.beginPath();
      ctx.moveTo(-W * 0.46, -Hh * 0.3);
      ctx.bezierCurveTo(-W * 0.3, -Hh * 0.86, W * 0.3, -Hh * 0.92, W * 0.49, -Hh * 0.36);
      ctx.stroke();
      // a gloss across the crown, and a small gold alignment mark
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.ellipse(-W * 0.08, -Hh * 0.2, W * 0.3, Hh * 0.22, -0.15, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#e8c35f';
      ctx.beginPath(); ctx.moveTo(-W * 0.03, -Hh * 0.66); ctx.lineTo(W * 0.03, -Hh * 0.66); ctx.lineTo(0, -Hh * 0.34); ctx.closePath(); ctx.fill();
      // the hosel
      ctx.fillStyle = '#16191c';
      ctx.beginPath(); ctx.ellipse(-W * 0.46, -Hh * 0.26, W * 0.04, W * 0.055, -0.6, 0, 2 * Math.PI); ctx.fill();
    } else if (kind === 'putter') {
      var PW = hw, PH = hw * 0.2;
      ctx.beginPath();
      roundRectPath(ctx, -PW * 0.5, -PH * 0.6, PW, PH * 1.2, PH * 0.45);
      ctx.fillStyle = metal(ctx, 0, -PH * 0.6, 0, PH * 0.6, [[0, '#f2f4f6'], [0.45, '#b9c1c8'], [1, '#6f7880']]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-PW * 0.006 - 1, -PH * 0.58, 2.2, PH * 0.9);   // the sight line
      ctx.fillStyle = '#e8c35f';
      ctx.beginPath(); ctx.arc(PW * 0.32, PH * 0.05, Math.max(1.6, PH * 0.16), 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = metal(ctx, -PW * 0.5, 0, -PW * 0.38, 0, [[0, '#8d969e'], [1, '#e9ecef']]);
      ctx.fillRect(-PW * 0.47, -PH * 0.9, PW * 0.07, PH * 0.6);   // the plumber's neck
    } else {
      // an iron or a wedge from behind: the top line, the satin back, the cavity with its badge
      var IW = hw, IH = hw * (kind === 'wedge' ? 0.5 : 0.42);
      ctx.beginPath();
      ctx.moveTo(-IW * 0.5, IH * 0.42);
      ctx.lineTo(IW * 0.3, IH * 0.5);
      ctx.bezierCurveTo(IW * 0.52, IH * 0.52, IW * 0.58, -IH * 0.05, IW * 0.46, -IH * 0.42);
      ctx.bezierCurveTo(IW * 0.4, -IH * 0.6, IW * 0.2, -IH * 0.58, IW * 0.05, -IH * 0.5);
      ctx.lineTo(-IW * 0.44, -IH * 0.12);
      ctx.bezierCurveTo(-IW * 0.52, -IH * 0.05, -IW * 0.56, IH * 0.3, -IW * 0.5, IH * 0.42);
      ctx.closePath();
      ctx.fillStyle = metal(ctx, 0, -IH * 0.6, 0, IH * 0.55, [[0, '#f5f7f9'], [0.35, '#c9d0d6'], [0.7, '#98a1a9'], [1, '#6c757d']]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 1; ctx.stroke();
      // the cavity
      ctx.beginPath();
      ctx.moveTo(-IW * 0.36, IH * 0.22);
      ctx.lineTo(IW * 0.28, IH * 0.28);
      ctx.bezierCurveTo(IW * 0.42, IH * 0.28, IW * 0.44, -IH * 0.05, IW * 0.36, -IH * 0.25);
      ctx.bezierCurveTo(IW * 0.3, -IH * 0.38, IW * 0.18, -IH * 0.36, IW * 0.06, -IH * 0.3);
      ctx.lineTo(-IW * 0.32, -IH * 0.02);
      ctx.closePath();
      ctx.fillStyle = metal(ctx, 0, -IH * 0.38, 0, IH * 0.3, [[0, '#5d666e'], [1, '#2f353a']]);
      ctx.fill();
      // the badge: evergreen with a gold edge
      ctx.fillStyle = '#0e4a31';
      ctx.strokeStyle = '#e8c35f';
      ctx.lineWidth = Math.max(1, IW * 0.016);
      ctx.beginPath(); ctx.ellipse(IW * 0.02, IH * 0.08, IW * 0.13, IH * 0.12, -0.12, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      // the top line, bright where the light catches it
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, IW * 0.02);
      ctx.beginPath(); ctx.moveTo(-IW * 0.43, -IH * 0.13); ctx.lineTo(IW * 0.05, -IH * 0.5); ctx.bezierCurveTo(IW * 0.2, -IH * 0.58, IW * 0.38, -IH * 0.58, IW * 0.45, -IH * 0.42); ctx.stroke();
      // the hosel
      ctx.fillStyle = metal(ctx, -IW * 0.52, 0, -IW * 0.4, 0, [[0, '#8d969e'], [1, '#eef1f3']]);
      ctx.beginPath(); ctx.moveTo(-IW * 0.5, -IH * 0.05); ctx.lineTo(-IW * 0.41, -IH * 0.16); ctx.lineTo(-IW * 0.47, -IH * 0.32); ctx.lineTo(-IW * 0.55, -IH * 0.2); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  return {
    trajectory: trajectory, keyPoints: keyPoints, solveK: solveK,
    camera: camera, project: project, inside: inside, horizonY: horizonY, fitTee: fitTee, fitSide: fitSide, fitGreen: fitGreen, VIEWS: VIEWS,
    course: course, rng: rng, FAIRWAY_HALF: FAIRWAY_HALF,
    drawCourse: drawCourse, drawShot: drawShot, drawFrame: drawFrame, COL: COL,
    fwd: fwd, offsetPoint: offsetPoint, place: place, unproject: unproject, fitTop: fitTop, fitBehind: fitBehind, fitLanding: fitLanding, landCut: landCut,
    drawHole: drawHole, flagAt: flagAt, pill: pill, HCOL: HCOL, G_YDS: G_YDS,
    fitAim: fitAim, fitPutt: fitPutt, introCams: introCams, drawAddress: drawAddress, drawBall: drawBall, clubKind: clubKindOf,
    hud: function (ctx, cam, tr, t, view) { return drawHud(ctx, cam, hudLines(tr, t, null, view)); }
  };
});
