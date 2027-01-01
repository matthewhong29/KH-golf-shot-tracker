// GolfScene: the course in 3D, for the Game tab's holes and the Stats tab's shot replay. The
// ground has its real rises and falls (the USGS heights), mown grass, bunkers with a lip, water
// that mirrors the sky and the trees, trees with leaves and shadows, and the real skyline.
//
// Units are yards, in GolfFlight's frame: x east, z north (on a mapped course), y up. A camera is
// GolfFlight's (camera, fitBehind, introCams…), so anything drawn over the picture with
// GolfFlight.project lands on the right spot.
//
// The first half is plain maths (what the ground is made of at every yard, the trees' shapes, the
// grass and leaf pictures, the cameras' paths), so the node tests load it. Drawing needs WebGL 2;
// without it, or on a phone too slow for it, the page keeps GolfFlight's flat drawing.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./flight.js'));
  else if (root.GolfFlight) root.GolfScene = factory(root.GolfFlight);
  // Started as a worker (make, below), to get a course ready without holding up the page: the
  // first message says where GolfFlight is.
  else if (typeof importScripts === 'function') root.onmessage = function (e) { importScripts(e.data.flight); (root.onmessage = factory(root.GolfFlight).work)(e); };
})(typeof self !== 'undefined' ? self : this, function (FL) {
  'use strict';
  var DEG = Math.PI / 180, TAU = 2 * Math.PI;
  var SRC = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';   // this file's address, for the worker

  // ---------------------------------------------------------------------------
  // Small maths
  // ---------------------------------------------------------------------------
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function rng(seed) { return FL.rng(seed); }
  function seedOf(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function bboxOf(poly) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    for (var i = 0; i < poly.length; i++) { b[0] = Math.min(b[0], poly[i][0]); b[1] = Math.min(b[1], poly[i][1]); b[2] = Math.max(b[2], poly[i][0]); b[3] = Math.max(b[3], poly[i][1]); }
    return b;
  }

  // ---------------------------------------------------------------------------
  // The ground: a grid of heights, and how far each spot is from the edge of each kind of grass
  // ---------------------------------------------------------------------------
  // A distance in the maps runs from -REACH (outside) to +REACH yds (inside), in a byte. Blending
  // distances gives a clean curved edge however close the camera gets, where blending colours
  // would give a blurred one.
  var REACH = 8;
  function toByte(d) { return Math.floor(clamp(d, -REACH, REACH) * 127.5 / REACH + 128); }

  // Calls f(index, d) for every grid point within `reach` of a shape, d being its distance inside
  // (+) or outside (-) the shape's edge, at most `reach` either way.
  function eachNear(grid, poly, reach, f) {
    var b = bboxOf(poly), s = grid.step;
    var i0 = clamp(Math.floor((b[0] - reach - grid.x0) / s), 0, grid.nx - 1), i1 = clamp(Math.ceil((b[2] + reach - grid.x0) / s), 0, grid.nx - 1);
    var j0 = clamp(Math.floor((b[1] - reach - grid.z0) / s), 0, grid.nz - 1), j1 = clamp(Math.ceil((b[3] + reach - grid.z0) / s), 0, grid.nz - 1);
    var w = i1 - i0 + 1, h = j1 - j0 + 1, n = poly.length, i, j, k;
    if (w <= 0 || h <= 0) return;
    if (!grid.tmp || grid.tmp.length < w * h) grid.tmp = new Float32Array(w * h);
    var d2 = grid.tmp, r2 = reach * reach;
    for (k = 0; k < w * h; k++) d2[k] = r2;
    // the distance to the nearest side: each side looked at only by the spots near it
    for (k = 0; k < n; k++) {
      var a = poly[k], c = poly[(k + 1) % n], ex = c[0] - a[0], ez = c[1] - a[1], l2 = ex * ex + ez * ez || 1e-9;
      var ia = Math.max(i0, Math.floor((Math.min(a[0], c[0]) - reach - grid.x0) / s)), ib = Math.min(i1, Math.ceil((Math.max(a[0], c[0]) + reach - grid.x0) / s));
      var ja = Math.max(j0, Math.floor((Math.min(a[1], c[1]) - reach - grid.z0) / s)), jb = Math.min(j1, Math.ceil((Math.max(a[1], c[1]) + reach - grid.z0) / s));
      var len = Math.sqrt(l2);
      for (j = ja; j <= jb; j++) {
        var pz = grid.z0 + j * s - a[1], row = (j - j0) * w - i0;
        // on a long slanting side, only the stretch of this row that comes within reach
        var ja0 = ia, ja1 = ib;
        if (Math.abs(ez) > 1e-6 && len > 3 * reach) {
          var mid = pz * ex / ez, half = reach * len / Math.abs(ez) + s;
          ja0 = Math.max(ia, Math.floor((a[0] + mid - half - grid.x0) / s)); ja1 = Math.min(ib, Math.ceil((a[0] + mid + half - grid.x0) / s));
        }
        for (i = ja0; i <= ja1; i++) {
          var px = grid.x0 + i * s - a[0], t = (px * ex + pz * ez) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          var dx = px - ex * t, dz = pz - ez * t, q = dx * dx + dz * dz;
          if (q < d2[row + i]) d2[row + i] = q;
        }
      }
    }
    // inside or outside, along each row: where the outline crosses it
    var xs = [];
    for (j = j0; j <= j1; j++) {
      var z = grid.z0 + j * s, m = 0, at = 0, inside = false;
      xs.length = 0;
      for (k = 0; k < n; k++) {
        var p = poly[k], q2 = poly[(k + 1) % n];
        if ((p[1] > z) !== (q2[1] > z)) xs.push(p[0] + (q2[0] - p[0]) * (z - p[1]) / (q2[1] - p[1]));
      }
      xs.sort(function (u, v) { return u - v; });
      m = xs.length;
      for (i = i0; i <= i1; i++) {
        var x = grid.x0 + i * s;
        while (at < m && xs[at] <= x) { at++; inside = !inside; }
        var v = Math.sqrt(d2[(j - j0) * w + i - i0]);
        f(j * grid.nx + i, inside ? v : -v);
      }
    }
  }

  // A course's heights, smoothed: the grid every 6 yds is drawn through with a smooth curve
  // (a cubic B-spline), so the ground rolls instead of showing the grid's facets. In yards.
  function smoothHeights(grid, elev, base) {
    var h = grid.h, nx = grid.nx, nz = grid.nz, s = grid.step, tmp = new Float32Array(nx * elev.nz), i, j;
    function weights(f) { var u = f, u2 = u * u, u3 = u2 * u; return [(1 - 3 * u + 3 * u2 - u3) / 6, (4 - 6 * u2 + 3 * u3) / 6, (1 + 3 * u + 3 * u2 - 3 * u3) / 6, u3 / 6]; }
    for (i = 0; i < nx; i++) {
      var fx = clamp((grid.x0 + i * s - elev.x0) / elev.step, 0, elev.nx - 1), a = Math.min(Math.floor(fx), elev.nx - 2), w = weights(fx - a);
      var c0 = Math.max(0, a - 1), c3 = Math.min(elev.nx - 1, a + 2);
      for (j = 0; j < elev.nz; j++) { var r = j * elev.nx; tmp[j * nx + i] = elev.h[r + c0] * w[0] + elev.h[r + a] * w[1] + elev.h[r + a + 1] * w[2] + elev.h[r + c3] * w[3]; }
    }
    for (j = 0; j < nz; j++) {
      var fz = clamp((grid.z0 + j * s - elev.z0) / elev.step, 0, elev.nz - 1), b = Math.min(Math.floor(fz), elev.nz - 2), v = weights(fz - b);
      var r0 = Math.max(0, b - 1) * nx, r1 = b * nx, r2 = (b + 1) * nx, r3 = Math.min(elev.nz - 1, b + 2) * nx, o = j * nx;
      for (i = 0; i < nx; i++) h[o + i] = (tmp[r0 + i] * v[0] + tmp[r1 + i] * v[1] + tmp[r2 + i] * v[2] + tmp[r3 + i] * v[3]) / 3 - base;
    }
  }

  // Down a bank to the lake the heights come in steps (the survey's own grid, 11 yds a side), which
  // would scallop the water's edge, so there each spot takes the average along the shore.
  function alongShore(g, lake) {
    var far = 44, n = g.nx * g.nz, d = new Float32Array(n).fill(-far), h = g.h, out = [], W = [1, 0.86, 0.54, 0.25, 0.085], i, j, k, q, m;
    eachNear(g, lake, far, function (q, v) { if (v > d[q]) d[q] = v; });
    for (j = 1; j < g.nz - 1; j++) for (i = 1; i < g.nx - 1; i++) {
      k = j * g.nx + i;
      if (Math.abs(d[k]) > far - 1.5) continue;
      var gx = d[k + 1] - d[k - 1], gz = d[k + g.nx] - d[k - g.nx], l = Math.hypot(gx, gz) || 1, sum = h[k], w = 1, x = g.x0 + i * g.step, z = g.z0 + j * g.step;
      for (q = 1; q < 5; q++) for (m = -5; m <= 5; m += 10) { sum += W[q] * gridAt(g, x - gz / l * q * m, z + gx / l * q * m); w += W[q]; }
      out.push(k, lerp(h[k], sum / w, 1 - smooth(26, far - 2, Math.abs(d[k]))));
    }
    for (i = 0; i < out.length; i += 2) h[out[i]] = out[i + 1];
  }

  // Mowing: how light a stripe is, 0 to 1, u yds across a fairway's line and s yds along it. Two
  // sets of stripes cross, one up the fairway and a fainter one across it, as a course is cut
  // for a tournament.
  var MOW = { along: 6.5, across: 13, soft: 0.6 };
  function band(v, w) { var t = v / w, f = t - 2 * Math.floor(t / 2), e = MOW.soft / w; return f < 1 ? smooth(0, e, f) * (1 - smooth(1 - e, 1, f)) * 2 - 1 : -(smooth(1, 1 + e, f) * (1 - smooth(2 - e, 2, f))) * 2 + 1; }
  function mown(u, s) { return clamp(0.5 + 0.5 * (0.68 * band(u, MOW.along) + 0.32 * band(s, MOW.across)), 0, 1); }

  // groundMaps(W, step) → what the ground is made of, on a grid every `step` yds:
  //   h       the height of the ground (yds above W.base), shaped: greens and tees level, bunkers
  //           sunk below their lips, ponds at their surface
  //   m1, m2  four bytes a spot each, distances inside (+) or outside each kind of ground (toByte):
  //           fairway, green, bunker, water; then tee box, cart path or road, how the grass is mown (not
  //           a distance; away from any fairway, how far into a marsh's reeds), and inside the
  //           course's boundary
  //   nrm     which way the ground faces there (east and north, two bytes)
  //   yAt(x, z): the height at any spot, the same as it's drawn
  // W: { box: [x0, z0, x1, z1], elev (feet, from GolfGame) or height(x, z) (yds), base, greens, fairways
  //   [{ poly, spine }], tees, bunkers, ponds [{ poly, y (its surface, yds, when it's known), marsh }],
  //   ranges, paths, roads, lake (or the sea: a shape, or null for any land past the boundary down at
  //   lakeY), boundary, lakeY, beach, trees (only those standing in a fairway, `inFair`, are used: it's
  //   rough under them) }
  function groundMaps(W, step) {
    var s = step || 1, x0 = W.box[0], z0 = W.box[1], nx = Math.ceil((W.box[2] - x0) / s) + 1, nz = Math.ceil((W.box[3] - z0) / s) + 1, n = nx * nz, i, j, k;
    var g = { x0: x0, z0: z0, step: s, nx: nx, nz: nz, h: new Float32Array(n), base: W.base || 0, lakeY: W.lakeY };
    var h = g.h;
    if (W.elev) smoothHeights(g, W.elev, g.base);
    else if (W.height) for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) h[j * nx + i] = W.height(x0 + i * s, z0 + j * s) - g.base;
    function field(v) { var a = new Float32Array(n); a.fill(v); return a; }
    var fair = field(-REACH), green = field(-REACH), bunk = field(-REACH), wet = field(-REACH), tee = field(-REACH), path = field(-REACH), mow = field(0.5), edge = field(W.boundary ? -REACH : REACH);
    function max(a) { return function (q, d) { if (d > a[q]) a[q] = d; }; }
    if (W.elev && W.lake && W.lakeY != null) alongShore(g, W.lake);

    // fairways and the practice ground, and the stripes on the fairways
    (W.fairways || []).forEach(function (o) {
      var sp = o.spine && o.spine.pts, at = 0, near = [];
      eachNear(g, o.poly, REACH, function (q, d) { if (d > fair[q]) { fair[q] = d; if (d > -3) near.push(q); } });
      if (!sp || sp.length < 2) return;
      // each spot's place along the fairway's line: the nearest stretch of it, looked for from the last spot's
      near.forEach(function (q) {
        var x = x0 + (q % nx) * s, z = z0 + Math.floor(q / nx) * s, best = Infinity, bi = at, bu = 0, bt = 0;
        function seg(m) {
          var a = sp[m], b = sp[m + 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1e-9, t = clamp(((x - a.x) * ex + (z - a.z) * ez) / l2, 0, 1);
          var dx = x - a.x - ex * t, dz = z - a.z - ez * t, dd = dx * dx + dz * dz;
          if (dd < best) { best = dd; bi = m; bt = a.s + (b.s - a.s) * t; bu = ((x - a.x) * ez - (z - a.z) * ex) / Math.sqrt(l2); return true; }
          return false;
        }
        seg(at);
        var m = at + 1; while (m < sp.length - 1 && (seg(m) || m < at + 3)) m++;
        m = at - 1; while (m >= 0 && (seg(m) || m > at - 3)) m--;
        if (best > 2500) for (m = 0; m < sp.length - 1; m++) seg(m);
        at = bi;
        mow[q] = mown(bu, bt);
      });
    });
    (W.ranges || []).forEach(function (o) { eachNear(g, o.poly || o, REACH, max(fair)); });
    (W.trees || []).forEach(function (t) {
      if (!t.inFair) return;
      var r = t.r * 0.85 + 0.5, a0 = Math.max(0, Math.ceil((t.x - r - REACH - x0) / s)), a1 = Math.min(nx - 1, Math.floor((t.x + r + REACH - x0) / s)), b0 = Math.max(0, Math.ceil((t.z - r - REACH - z0) / s)), b1 = Math.min(nz - 1, Math.floor((t.z + r + REACH - z0) / s));
      for (j = b0; j <= b1; j++) for (i = a0; i <= a1; i++) { k = j * nx + i; fair[k] = Math.max(-REACH, Math.min(fair[k], Math.hypot(x0 + i * s - t.x, z0 + j * s - t.z) - r)); }
    });
    (W.paths || []).concat(W.roads || []).forEach(function (o) { eachNear(g, o.poly || o, REACH, max(path)); });
    if (W.boundary) eachNear(g, W.boundary, REACH, max(edge));

    // the greens: each level, a touch above the ground round it, the ground easing up to it
    function level(poly, reach, raise, ease) {
      var sum = 0, cnt = 0, qs = [], ds = [];
      eachNear(g, poly, reach, function (q, d) { if (d > 0) { sum += h[q]; cnt++; } qs.push(q); ds.push(d); });
      if (!cnt) { var b = bboxOf(poly), qi = clamp(Math.round(((b[1] + b[3]) / 2 - z0) / s), 0, nz - 1) * nx + clamp(Math.round(((b[0] + b[2]) / 2 - x0) / s), 0, nx - 1); sum = h[qi]; cnt = 1; }
      var y = sum / cnt + raise;
      for (k = 0; k < qs.length; k++) h[qs[k]] = lerp(h[qs[k]], y, ease(ds[k]));
      return y;
    }
    (W.tees || []).forEach(function (o) {
      var p = o.poly || o;
      level(p, 6, 0.28, function (d) { return smooth(-4.2, -0.2, d); });
      eachNear(g, p, REACH, max(tee));
    });
    (W.greens || []).forEach(function (o) {
      var p = o.poly || o;
      level(p, 14, 0.2, function (d) { return smooth(-12, -1.6, d); });
      eachNear(g, p, REACH, max(green));
    });
    // a marsh: no open water, but reeds, standing about waist high (kept with the mowing, which nothing
    // else out there uses)
    (W.ponds || []).forEach(function (o) {
      if (o.marsh) eachNear(g, o.poly, REACH, function (q, d) { if (fair[q] <= -3) { mow[q] = Math.max(mow[q], 0.5 + 0.5 * clamp(d / 3 + 0.5, 0, 1)); h[q] += 0.75 * smooth(-0.3, 1.6, d); } });
    });
    // ponds and creeks: the heights already have their surface (level on a pond, falling with a
    // creek), so the water sits just under the bank all the way along. One whose level is known is
    // flat at it, and its bank comes down to it (but not a path across it, or a green or tee beside it)
    (W.ponds || []).forEach(function (o) {
      if (o.marsh) return;
      var y = o.y == null ? null : o.y - g.base;
      eachNear(g, o.poly || o, REACH, function (q, d) {
        if (d > wet[q]) wet[q] = d;
        if (y != null) { if (d > -3.5) h[q] = lerp(h[q], y, smooth(-3.5, 0, d) * (1 - smooth(-1.2, 0.3, Math.max(path[q], green[q], tee[q])))); }
        else if (d > -1.2) h[q] -= 0.3 * smooth(-1.2, 0.4, d);
      });
    });
    // bunkers: a lip a little proud of the grass, then down to a floor as deep as the bunker is big
    (W.bunkers || []).forEach(function (o) {
      var p = o.poly || o, b = bboxOf(p), size = Math.min(b[2] - b[0], b[3] - b[1]), deep = clamp(0.34 + 0.055 * size, 0.5, 1.15);
      eachNear(g, p, REACH, function (q, d) {
        if (d > bunk[q]) bunk[q] = d;
        if (d > -2.4) h[q] += d > 0 ? 0.16 * (1 - smooth(0, 0.7, d)) - deep * smooth(0.1, 2.9, d) : 0.16 * smooth(-2.4, 0, d);
      });
    });
    // the lake or the sea beyond the boundary: water where the ground is down at its surface, and
    // between the two a bank (or, by one with a beach, sand)
    if (W.lakeY != null) {
      var ly = W.lakeY - g.base, inLake = W.lake ? field(-REACH) : null;
      if (inLake) eachNear(g, W.lake, REACH, max(inLake));
      for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) {
        k = j * nx + i;
        if (inLake ? inLake[k] <= -REACH || (inLake[k] <= 0 && edge[k] > 0) : edge[k] > -0.5) continue;
        // how far to the water's edge: how high above it, over how steeply the ground falls to it
        var hx = h[k + (i < nx - 1 ? 1 : 0)] - h[k - (i ? 1 : 0)], hz = h[k + (j < nz - 1 ? nx : 0)] - h[k - (j ? nx : 0)];
        var up = h[k] - ly, d = clamp((0.14 - up) / Math.max(0.045, Math.sqrt(hx * hx + hz * hz) / (2 * s)), -REACH, REACH);
        if (d > wet[k]) wet[k] = d;
        if (d > 0) h[k] = Math.min(h[k], ly);
        if (W.beach && inLake && inLake[k] > -2) { var sd = Math.min(inLake[k] + 2, 3 - d, REACH); if (sd > bunk[k]) bunk[k] = sd; }
      }
      g.lakeY = ly;
    }
    // packed into bytes (every distance is within REACH by now, so no clamping)
    var m1 = g.m1 = new Uint8Array(n * 4), m2 = g.m2 = new Uint8Array(n * 4), nr = g.nrm = new Uint8Array(n * 2), kb = 127.5 / REACH, lo = Infinity, hi = -Infinity;
    for (k = 0, i = 0; k < n; k++, i += 4) {
      m1[i] = fair[k] * kb + 128; m1[i + 1] = green[k] * kb + 128; m1[i + 2] = bunk[k] * kb + 128; m1[i + 3] = wet[k] * kb + 128;
      m2[i] = tee[k] * kb + 128; m2[i + 1] = path[k] * kb + 128; m2[i + 2] = mow[k] * 255 + 0.5; m2[i + 3] = edge[k] * kb + 128;
      if (h[k] < lo) lo = h[k];
      if (h[k] > hi) hi = h[k];
    }
    for (j = 0; j < nz; j++) {
      var up1 = j < nz - 1 ? nx : 0, dn1 = j ? nx : 0, kz = 1 / ((up1 + dn1) / nx * s || 1);
      for (i = 0; i < nx; i++) {
        k = j * nx + i;
        var r1 = i < nx - 1 ? 1 : 0, l1 = i ? 1 : 0, gx = (h[k + r1] - h[k - l1]) / ((r1 + l1) * s || 1), gz = (h[k + up1] - h[k - dn1]) * kz, l = 127 / Math.sqrt(1 + gx * gx + gz * gz);
        nr[k * 2] = 128 - gx * l; nr[k * 2 + 1] = 128 - gz * l;
      }
    }
    delete g.tmp;
    g.lo = lo; g.hi = hi;
    return grounded(g);
  }
  var EASE = 60;
  // The maps' yAt (past their edge it eases over EASE yds onto the real land beyond, once `wide` is there).
  function grounded(g) {
    var x1 = g.x0 + (g.nx - 1) * g.step, z1 = g.z0 + (g.nz - 1) * g.step;
    g.yAt = function (x, z) {
      var y = gridAt(g, x, z), w = g.wide;
      if (!w) return y;
      var e = Math.hypot(x - clamp(x, g.x0, x1), z - clamp(z, g.z0, z1));
      return e > 0 ? lerp(y, Math.max(gridAt(w, x, z), g.lakeY == null ? -Infinity : g.lakeY), smooth(0, EASE, e)) : y;
    };
    return g;
  }
  // A grid's height at any spot, the way the page draws it: straight between its points.
  function gridAt(g, x, z) {
    var fx = clamp((x - g.x0) / g.step, 0, g.nx - 1.0001), fz = clamp((z - g.z0) / g.step, 0, g.nz - 1.0001), a = Math.floor(fx), b = Math.floor(fz), u = fx - a, v = fz - b, q = b * g.nx + a, h = g.h;
    return h[q] * (1 - u) * (1 - v) + h[q + 1] * u * (1 - v) + h[q + g.nx] * (1 - u) * v + h[q + g.nx + 1] * u * v;
  }

  // ---------------------------------------------------------------------------
  // Pictures of grass, sand and leaves, painted by the program (none are photos)
  // ---------------------------------------------------------------------------
  // Smooth random hills on a square that tiles: `cells` across, 0 to 1.
  function noiseTile(n, cells, seed) {
    var r = rng(seed), g = new Float32Array(cells * cells), out = new Float32Array(n * n), i, j;
    for (i = 0; i < g.length; i++) g[i] = r();
    for (j = 0; j < n; j++) {
      var y = j / n * cells, y0 = Math.floor(y), v = y - y0, a = (y0 % cells) * cells, b = ((y0 + 1) % cells) * cells;
      v = v * v * v * (v * (v * 6 - 15) + 10);
      for (i = 0; i < n; i++) {
        var x = i / n * cells, x0 = Math.floor(x), u = x - x0, c = x0 % cells, d = (x0 + 1) % cells;
        u = u * u * u * (u * (u * 6 - 15) + 10);
        out[j * n + i] = (g[a + c] * (1 - u) + g[a + d] * u) * (1 - v) + (g[b + c] * (1 - u) + g[b + d] * u) * v;
      }
    }
    return out;
  }
  // Layers of it, each twice as fine and about half as strong, spread to use the whole 0 to 1.
  function cloudTile(n, cells, layers, seed) {
    var out = new Float32Array(n * n), amp = 1, k, i, lo = Infinity, hi = -Infinity;
    for (k = 0; k < layers && cells << k <= n; k++) {
      var t = noiseTile(n, cells << k, seed + k * 101);
      for (i = 0; i < out.length; i++) out[i] += amp * t[i];
      amp *= 0.52;
    }
    for (i = 0; i < out.length; i++) { lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); }
    for (i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
    return out;
  }
  function noiseTexture(n) {
    var a = cloudTile(n, 4, 6, 11), b = cloudTile(n, 4, 6, 23), c = cloudTile(n, 16, 4, 37), d = cloudTile(n, 64, 2, 53), out = new Uint8Array(n * n * 4);
    for (var i = 0; i < n * n; i++) { out[i * 4] = a[i] * 255; out[i * 4 + 1] = b[i] * 255; out[i * 4 + 2] = c[i] * 255; out[i * 4 + 3] = d[i] * 255; }
    return out;
  }
  // A square picture (red, green, blue and how solid, 0 to 1) to paint strokes on: each a line with
  // soft edges that narrows and changes colour from one end to the other. wrap: off one side and
  // back on the other, so the picture tiles.
  function Paint(n, wrap) { this.n = n; this.wrap = wrap; this.p = new Float32Array(n * n * 4); }
  Paint.prototype.fill = function (c) { for (var i = 0; i < this.p.length; i += 4) { this.p[i] = c[0]; this.p[i + 1] = c[1]; this.p[i + 2] = c[2]; this.p[i + 3] = c[3]; } };
  Paint.prototype.stroke = function (x0, y0, x1, y1, w0, w1, c0, c1) {
    var n = this.n, p = this.p, m = Math.max(w0, w1) / 2 + 1, ex = x1 - x0, ey = y1 - y0, l2 = ex * ex + ey * ey || 1e-6;
    var i0 = Math.floor(Math.min(x0, x1) - m), i1 = Math.ceil(Math.max(x0, x1) + m), j0 = Math.floor(Math.min(y0, y1) - m), j1 = Math.ceil(Math.max(y0, y1) + m);
    if (!this.wrap) { i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(n - 1, i1); j1 = Math.min(n - 1, j1); }
    for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
      var px = i - x0, py = j - y0, t = (px * ex + py * ey) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      var dx = px - ex * t, dy = py - ey * t, d = Math.sqrt(dx * dx + dy * dy), hw = (w0 + (w1 - w0) * t) / 2, a = hw + 0.5 - d;
      if (a <= 0) continue;
      if (a > 1) a = 1;
      var q = (((j % n) + n) % n * n + ((i % n) + n) % n) * 4, k = 1 - 0.22 * Math.min(1, d / (hw + 0.01));   // a little darker down its sides: a blade is curved
      p[q] += ((c0[0] + (c1[0] - c0[0]) * t) * k - p[q]) * a;
      p[q + 1] += ((c0[1] + (c1[1] - c0[1]) * t) * k - p[q + 1]) * a;
      p[q + 2] += ((c0[2] + (c1[2] - c0[2]) * t) * k - p[q + 2]) * a;
      p[q + 3] += (1 - p[q + 3]) * a;
    }
  };
  // Grass from straight above, as how much lighter or darker (and yellower or bluer) than the
  // turf's own colour it is: 0.5 is the same. Blades lying every way, darker at the root, the
  // last ones painted catching the most light. rough: longer, thicker, with dark gaps between.
  function grassTile(n, rough, seed) {
    var P = new Paint(n, true), r = rng(seed), N = Math.round((rough ? 0.019 : 0.05) * n * n), i, out = new Uint8Array(n * n * 4), sum = [0, 0, 0];
    P.fill(rough ? [0.17, 0.2, 0.18, 0] : [0.3, 0.33, 0.3, 0]);
    for (i = 0; i < N; i++) {
      var x = r() * n, y = r() * n, a = r() * TAU, l = (rough ? lerp(16, 46, r()) : lerp(7, 19, r())) * n / 512, w = (rough ? lerp(2.2, 4.2, r()) : lerp(1.6, 2.7, r())) * n / 512;
      var up = i / N, v = lerp(rough ? 0.24 : 0.33, rough ? 0.62 : 0.6, up * 0.7 + r() * 0.3), hue = (r() - 0.5) * 0.17, dry = r() < 0.05 ? 0.2 : 0;
      var c = [v * (1 + hue + dry * 1.3), v * (1 + hue * 0.15 + dry * 0.35), v * (1 - hue * 1.4 - dry * 0.6), 1], bend = (r() - 0.5) * 0.9, l2 = l * 0.55;
      var xm = x + Math.cos(a) * l2, ym = y + Math.sin(a) * l2, dk = 0.7, c0 = [c[0] * dk, c[1] * dk, c[2] * dk, 1];
      P.stroke(x, y, xm, ym, w, w * 0.85, c0, c);
      P.stroke(xm, ym, xm + Math.cos(a + bend) * l * 0.45, ym + Math.sin(a + bend) * l * 0.45, w * 0.85, w * 0.25, c, [c[0] * 1.16, c[1] * 1.16, c[2] * 1.1, 1]);
    }
    for (i = 0; i < P.p.length; i += 4) { sum[0] += P.p[i]; sum[1] += P.p[i + 1]; sum[2] += P.p[i + 2]; }
    var m = n * n, k = [0.5 * m / sum[0], 0.5 * m / sum[1], 0.5 * m / sum[2]], even = evened(P.p, n, Math.round(n / 20));
    for (i = 0; i < P.p.length; i += 4) for (var q = 0; q < 4; q++) out[i + q] = q < 3 ? clamp(P.p[i + q] * k[q] * even[i >> 2] * 255, 0, 255) : 255;
    return out;
  }
  // What to multiply each spot of a tile by so no part of it is lighter or darker than the rest
  // (seen from a way off, a tile with a dark corner shows as a grid).
  function evened(p, n, R) {
    var a = new Float32Array(n * n), b = new Float32Array(n * n), i, j, s, pass, avg = 0;
    for (i = 0; i < n * n; i++) { a[i] = p[i * 4 + 1]; avg += a[i]; }
    avg /= n * n;
    for (pass = 0; pass < 4; pass++) {   // a running average along the rows, then the columns, twice
      var down = pass % 2, step = down ? n : 1, line = down ? 1 : n;
      for (j = 0; j < n; j++) {
        for (s = 0, i = -R; i <= R; i++) s += a[j * line + ((i + n) % n) * step];
        for (i = 0; i < n; i++) { b[j * line + i * step] = s / (2 * R + 1); s += a[j * line + ((i + R + 1) % n) * step] - a[j * line + ((i - R + n) % n) * step]; }
      }
      var t = a; a = b; b = t;
    }
    for (i = 0; i < n * n; i++) a[i] = avg / a[i];
    return a;
  }
  // Sand: fine grains, a few dark and a few bright, and soft drifts; the last number is how high
  // it stands, for the light to catch.
  function sandTile(n, seed) {
    var r = rng(seed), a = cloudTile(n, 8, 5, seed + 1), b = cloudTile(n, 32, 3, seed + 2), out = new Uint8Array(n * n * 4);
    for (var i = 0; i < n * n; i++) {
      var g = r(), v = 0.5 + (r() - 0.5) * 0.1 + (a[i] - 0.5) * 0.05 + (b[i] - 0.5) * 0.06 + (g < 0.02 ? -0.13 : g > 0.985 ? 0.12 : 0);
      out[i * 4] = clamp(v * 255, 0, 255); out[i * 4 + 1] = clamp((v - 0.004) * 255, 0, 255); out[i * 4 + 2] = clamp((v - 0.012) * 255, 0, 255); out[i * 4 + 3] = clamp((0.55 * a[i] + 0.45 * b[i]) * 255, 0, 255);
    }
    return out;
  }
  // Four sprays of leaves in a square of four cells, each a cluster the size of a small branch, on
  // nothing: a cypress's feathery sprays, a pine's bunches of needles, or a broad tree's leaves.
  // Painted from the back, in shade, to the front, where the tips catch the light.
  function leafTile(n, kind, seed) {
    var P = new Paint(n, false), r = rng(seed), h = n / 2, k = h / 256, lim = h / 2 - 4 * k, ox = 0, oy = 0, i, j;
    function tint(v, warm) { return [v * (1 + warm), v, v * (1 - warm * 1.3), 1]; }
    function put(x0, y0, x1, y1, w0, w1, c0, c1) {   // kept inside its cell
      if (Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)) < lim) P.stroke(ox + x0, oy + y0, ox + x1, oy + y1, w0, w1, c0, c1);
    }
    for (var cell = 0; cell < 4; cell++) {
      ox = (cell % 2) * h + h / 2; oy = Math.floor(cell / 2) * h + h / 2;
      if (kind === 'pine') {
        for (i = 0; i < 24; i++) {   // needles fanning out from the tips of the twigs
          var a = i * 2.4 + r(), d = Math.sqrt((i + 0.5) / 24) * 84 * k * lerp(0.8, 1.1, r()), bx = Math.cos(a) * d, by = Math.sin(a) * d, v0 = lerp(0.2, 0.62, r() * 0.35 + 0.65 * ((i * 7) % 24) / 24);
          put(bx * 0.2, by * 0.2, bx, by, 3.4 * k, 2.2 * k, [0.3, 0.24, 0.18, 1], [0.34, 0.27, 0.2, 1]);
          for (j = 0; j < 44; j++) {
            var b = a + (r() - 0.5) * 4.4, l = lerp(20, 40, r()) * k, v = v0 * lerp(0.7, 1.3, r());
            put(bx, by, bx + Math.cos(b) * l, by + Math.sin(b) * l, 2.5 * k, 1.1 * k, tint(v * 0.6, 0.02), tint(v * 1.2, 0.12));
          }
        }
      } else if (kind === 'oak') {
        for (i = 0; i < 640; i++) {
          var a2 = r() * TAU, d2 = Math.pow(r(), 0.58) * 114 * k * (0.86 + 0.14 * Math.sin(a2 * 5 + cell)), x = Math.cos(a2) * d2, y = Math.sin(a2) * d2, b2 = r() * TAU, l2 = lerp(5, 10, r()) * k, v2 = lerp(0.2, 0.66, i / 640) * lerp(0.75, 1.25, r());
          put(x, y, x + Math.cos(b2) * l2, y + Math.sin(b2) * l2, 6.4 * k, 2.4 * k, tint(v2 * 0.8, 0.04), tint(v2 * 1.12, 0.12));
        }
      } else {
        // a cypress: many small plumes, each a stem with short scaly shoots down both sides
        for (i = 0; i < 74; i++) {
          var a3 = r() * TAU, d3 = Math.sqrt(r()) * 78 * k, sx = Math.cos(a3) * d3, sy = Math.sin(a3) * d3, dir = a3 + (r() - 0.5) * 2.2, L = lerp(22, 44, r()) * k, v3 = lerp(0.16, 0.66, Math.pow(i / 74, 0.8));
          for (j = 0; j < 15; j++) {
            var t = j / 15, px = sx + Math.cos(dir) * L * t, py = sy + Math.sin(dir) * L * t, b3 = dir + (j % 2 ? 1 : -1) * lerp(0.35, 1.05, r()), l3 = lerp(11, 5, t) * lerp(0.7, 1.35, r()) * k, vv = v3 * lerp(0.75, 1.25, r());
            put(px, py, px + Math.cos(b3) * l3, py + Math.sin(b3) * l3, 3.6 * k, 1.8 * k, tint(vv * 0.66, 0.0), tint(vv * 1.2, 0.12));
          }
        }
      }
    }
    var out = new Uint8Array(n * n * 4), sum = 0, cnt = 0, q;
    for (i = 0; i < P.p.length; i += 4) if (P.p[i + 3] > 0.5) { sum += P.p[i + 1]; cnt++; }
    var g = 0.5 * cnt / sum;
    for (i = 0; i < P.p.length; i += 4) { for (q = 0; q < 3; q++) out[i + q] = clamp(P.p[i + q] * g * 255, 0, 255); out[i + 3] = P.p[i + 3] * 255; }
    return bleed(out, n);
  }
  // Four tufts of long grass in a square of four cells, each growing up from the bottom of its cell on
  // nothing: the blades at the back shorter and in shade, the front ones catching the light at their tips.
  function tuftTile(n, seed) {
    var P = new Paint(n, false), r = rng(seed), h = n / 2, k = h / 128, i, c, out = new Uint8Array(n * n * 4), sum = 0, cnt = 0, q;
    for (c = 0; c < 4; c++) {
      var ox = (c % 2) * h + h / 2, oy = Math.floor(c / 2) * h + 1.5 * k;
      for (i = 0; i < 46; i++) {
        var up = i / 46, x = (r() - 0.5) * 78 * k, L = lerp(46, 108, r()) * lerp(1, 0.86, up) * k * (1 - 0.35 * Math.abs(x) / (39 * k)), lean = (r() - 0.5) * 0.7 + x / (150 * k), v = lerp(0.24, 0.62, up * 0.7 + r() * 0.3), dry = r() < 0.07 ? 0.24 : 0, w = lerp(3.4, 5.4, r()) * k;
        var mx = x + Math.sin(lean * 0.6) * L * 0.55, my = Math.cos(lean * 0.6) * L * 0.55, ex = mx + Math.sin(lean * 1.7) * L * 0.45, ey = my + Math.cos(lean * 1.7) * L * 0.45, m = 58 * k;
        if (Math.max(Math.abs(x), Math.abs(mx), Math.abs(ex)) > m || ey > h - 6 * k) continue;
        var C = [v * (1 + dry * 1.3), v * (1 + dry * 0.3), v * (0.96 - dry * 0.6), 1];
        P.stroke(ox + x, oy, ox + mx, oy + my, w, w * 0.8, [C[0] * 0.6, C[1] * 0.6, C[2] * 0.6, 1], C);
        P.stroke(ox + mx, oy + my, ox + ex, oy + ey, w * 0.8, w * 0.22, C, [C[0] * 1.24, C[1] * 1.22, C[2] * 1.12, 1]);
      }
    }
    for (i = 0; i < P.p.length; i += 4) if (P.p[i + 3] > 0.5) { sum += P.p[i + 1]; cnt++; }
    for (i = 0; i < P.p.length; i += 4) { for (q = 0; q < 3; q++) out[i + q] = clamp(P.p[i + q] * 0.5 * cnt / sum * 255, 0, 255); out[i + 3] = P.p[i + 3] * 255; }
    return bleed(out, n);
  }
  // The clear parts of a cut-out picture take the colour of the leaves beside them, so its edges
  // don't go dark where the two are blended.
  function bleed(px, n) {
    var sum = new Float32Array(n * n * 4), i, q, m;
    for (i = 0; i < n * n; i++) { var a = px[i * 4 + 3] / 255; sum[i * 4] = px[i * 4] * a; sum[i * 4 + 1] = px[i * 4 + 1] * a; sum[i * 4 + 2] = px[i * 4 + 2] * a; sum[i * 4 + 3] = a; }
    for (m = 2; m <= 32; m *= 2) {
      // each clear spot takes the average of its block, block by block, growing
      var w = Math.ceil(n / m), blk = new Float32Array(w * w * 4), j, x, y, o;
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) { o = (Math.floor(y / m) * w + Math.floor(x / m)) * 4; i = (y * n + x) * 4; for (q = 0; q < 4; q++) blk[o + q] += sum[i + q]; }
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
        i = (y * n + x) * 4; o = (Math.floor(y / m) * w + Math.floor(x / m)) * 4;
        if (sum[i + 3] < 0.02 && blk[o + 3] > 0.05) { for (q = 0; q < 3; q++) px[i + q] = blk[o + q] / blk[o + 3]; sum[i] = px[i] * 0.03; sum[i + 1] = px[i + 1] * 0.03; sum[i + 2] = px[i + 2] * 0.03; sum[i + 3] = 0.03; }
      }
    }
    return px;
  }
  // The smaller copies of a cut-out picture (mipmaps), each as solid as the full one: averaged
  // plainly, leaves thin out to nothing in the distance.
  function cutoutMips(px, n) {
    function cover(p, k) { var c = 0; for (var i = 3; i < p.length; i += 4) if (p[i] * k > 127) c++; return c / (p.length / 4); }
    var want = cover(px, 1), out = [px], p = px, m = n;
    while (m > 1) {
      var h = m >> 1, q = new Uint8Array(h * h * 4), x, y, c;
      for (y = 0; y < h; y++) for (x = 0; x < h; x++) {
        var i = (y * 2 * m + x * 2) * 4, A = p[i + 3], B = p[i + 7], C = p[i + m * 4 + 3], D = p[i + m * 4 + 7], s = A + B + C + D + 0.04, o = (y * h + x) * 4;
        for (c = 0; c < 3; c++) q[o + c] = (p[i + c] * (A + 0.01) + p[i + 4 + c] * (B + 0.01) + p[i + m * 4 + c] * (C + 0.01) + p[i + m * 4 + 4 + c] * (D + 0.01)) / s;
        q[o + 3] = (A + B + C + D) / 4;
      }
      p = q; m = h;
      var lo = 0.5, hi = 4;
      if (m >= 4) { for (c = 0; c < 9; c++) { var mid = (lo + hi) / 2; if (cover(q, mid) < want) lo = mid; else hi = mid; } var f = new Uint8Array(q); for (c = 3; c < f.length; c += 4) f[c] = Math.min(255, f[c] * hi); out.push(f); }
      else out.push(q);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // The trees
  // ---------------------------------------------------------------------------
  // A tree in its own size: 1 across from the trunk to the edge of its leaves, and 1 tall. Its
  // leaves are cards: a spot, a size, which spray, and how the light meets it there.
  //   cards: CARD numbers each: x, y, z, size, turn, spray (0-3), the way it faces (x, y, z), how
  //   open it is to the sky (0-1), and its own tint (-1 to 1)
  //   wood: { p, n, t, i }: the trunk and the main branches, t being along it and round it
  var CARD = 11;
  function Wood() { this.p = []; this.n = []; this.t = []; this.i = []; }
  // A branch through the points, tapering from r0 to r1. sy: how much taller than wide the tree
  // is, so the branch is round once the tree is its real size.
  Wood.prototype.limb = function (pts, r0, r1, sides, sy) {
    var base = this.p.length / 3, m = pts.length, i, s;
    for (i = 0; i < m; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(m - 1, i + 1)], d = [b[0] - a[0], (b[1] - a[1]) * sy, b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]) || 1, r = lerp(r0, r1, i / (m - 1));
      d = [d[0] / l, d[1] / l, d[2] / l];
      var u = Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], e1 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], k = Math.hypot(e1[0], e1[1], e1[2]) || 1;
      e1 = [e1[0] / k, e1[1] / k, e1[2] / k];
      var e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
      for (s = 0; s <= sides; s++) {
        var t = TAU * s / sides, c = Math.cos(t), q = Math.sin(t), nx = e1[0] * c + e2[0] * q, ny = e1[1] * c + e2[1] * q, nz = e1[2] * c + e2[2] * q;
        this.p.push(pts[i][0] + nx * r, pts[i][1] + ny * r / sy, pts[i][2] + nz * r);
        this.n.push(nx, ny, nz);
        this.t.push(pts[i][1], s / sides);
      }
    }
    for (i = 0; i < m - 1; i++) for (s = 0; s < sides; s++) { var v = base + i * (sides + 1) + s, w = v + sides + 1; this.i.push(v, w, v + 1, v + 1, w, w + 1); }
  };
  // How much taller than wide each kind usually is (its height over the radius of its leaves).
  var SHAPE = { cypress: 3.3, pine: 6.6, oak: 2.6 };
  // A broad crown (Harding Park's cypress; the replay's oaks): a trunk that forks into limbs, each
  // ending in a cushion of leaves. An oak's make a dome down to low branches; a cypress's spread in
  // wide flat pads near the top, with the sky and its bare limbs showing between them.
  function crownTree(kind, seed) {
    var r = rng(seed), oak = kind === 'oak', sy = SHAPE[kind], cards = [], wood = new Wood(), clumps = [], i, j, lean = [(r() - 0.5) * 0.2, (r() - 0.5) * 0.2];
    var fork = oak ? lerp(0.22, 0.3, r()) : lerp(0.26, 0.4, r()), N = oak ? 34 : 27;
    for (i = 0; i < N; i++) {
      var f = (i + 0.5) / N, a = i * 2.39996 + r() * 1.1, up = i % 3, d, y, rad, flat;
      if (oak) {
        d = up === 2 ? lerp(0.45, 0.76, r()) : Math.sqrt(f) * lerp(0.62, 0.78, r());
        y = up === 2 ? lerp(0.34, 0.62, r()) : 0.87 - 0.36 * d * d - r() * 0.1;
        rad = lerp(0.2, 0.32, r()) * (1 - 0.2 * d); flat = 0.85;
      } else {
        d = up === 2 ? lerp(0.3, 0.74, r()) : Math.sqrt(f) * lerp(0.6, 0.8, r());
        y = up === 2 ? lerp(0.44, 0.72, r()) : 0.93 - 0.2 * d * d - r() * 0.13;
        rad = lerp(0.2, 0.36, r()) * (1 - 0.2 * d); flat = lerp(0.42, 0.62, r());
      }
      clumps.push({ x: Math.cos(a) * d + lean[0] * y, y: y, z: Math.sin(a) * d + lean[1] * y, r: rad, h: rad * flat / sy, tint: (r() - 0.5) * 1.3 });
    }
    // the trunk, and a limb out to most of the cushions
    var x0 = lean[0] * fork, z0 = lean[1] * fork, thick = oak ? 0.08 : 0.088;
    wood.limb([[0, -0.03, 0], [x0 * 0.2 + 0.015, fork * 0.35, z0 * 0.3 - 0.012], [x0, fork, z0]], thick * 1.3, thick * 0.84, 8, sy);
    clumps.forEach(function (c, q) {
      if (q % 4 === 3) return;
      var m = lerp(0.35, 0.6, r());
      wood.limb([[x0, fork * lerp(0.78, 1, r()), z0], [lerp(x0, c.x, m * 0.75), lerp(fork, c.y, m), lerp(z0, c.z, m * 0.75)], [c.x, c.y - c.h * 0.3, c.z]], thick * lerp(0.36, 0.58, r()), 0.012, 5, sy);
    });
    clumps.forEach(function (c) {
      var n = Math.round((oak ? 40 : 46) * lerp(0.7, 1.3, c.r / 0.3));
      for (j = 0; j < n; j++) {
        // most of them over the top and round the sides of the cushion, a few underneath
        var u = r(), cy = u < 0.84 ? lerp(-0.1, 1, Math.sqrt(r())) : lerp(-0.75, -0.1, r()), sr = Math.sqrt(Math.max(0, 1 - cy * cy)), b = r() * TAU, sh = lerp(0.55, 1.08, Math.sqrt(r()));
        var nx = Math.cos(b) * sr, nz = Math.sin(b) * sr, x = c.x + nx * c.r * sh, yy = c.y + cy * c.h * sh, z = c.z + nz * c.r * sh;
        // the way it faces: out of its cushion, and a little out of the whole tree
        var oy = (yy - 0.55) * sy * 0.5, ol = Math.hypot(x, oy, z) || 1;
        var fx = nx + 0.45 * x / ol, fy = cy + 0.3 + 0.4 * oy / ol, fz = nz + 0.45 * z / ol, fl = Math.hypot(fx, fy, fz) || 1;
        // how open to the sky: darker deep in the tree, and under each cushion
        var out = Math.hypot(x / 0.95, z / 0.95, (yy - 0.5) / 0.48), open = lerp(0.34, 1, smooth(0.25, 1.0, out)) * lerp(0.42, 1, smooth(-0.7, 0.5, cy)) * lerp(0.6, 1, smooth(0.3, 0.72, yy));
        cards.push(x, yy, z, (oak ? 0.15 : 0.155) * lerp(0.75, 1.3, r()), r() * TAU, Math.floor(r() * 4), fx / fl, fy / fl, fz / fl, open, clamp(c.tint + (r() - 0.5) * 0.8, -1, 1));
      }
    });
    return { kind: kind, sy: sy, cards: new Float32Array(cards), wood: wood };
  }
  // A tall pine (Lake Tahoe's Jeffrey pines): a straight trunk to the top, and rings of branches,
  // short near the top, longest a third of the way up, each hung with bunches of needles.
  function pineTree(seed) {
    var r = rng(seed), sy = SHAPE.pine, cards = [], wood = new Wood(), y = lerp(0.2, 0.3, r()), first = y, bend = [(r() - 0.5) * 0.12, (r() - 0.5) * 0.12], turn = r() * TAU;
    function trunkAt(t) { return [bend[0] * t * t, t, bend[1] * t * t]; }
    wood.limb([[0, -0.02, 0], trunkAt(0.12), trunkAt(0.35), trunkAt(0.6), trunkAt(0.82), trunkAt(0.985)], 0.125, 0.012, 7, sy);
    while (y < 0.97) {
      var t = (y - first) / (1 - first), reach = lerp(0.72, 1, smooth(0, 0.22, t)) * Math.pow(1 - t, 0.72) * 0.98 + 0.07, n = t > 0.85 ? 3 : 4 + Math.floor(r() * 2.4);
      turn += 0.9 + r();
      for (var b = 0; b < n; b++) {
        if (t < 0.25 && r() < 0.28) continue;   // the lowest ones die back
        var a = turn + TAU * b / n + (r() - 0.5) * 0.7, L = reach * lerp(0.66, 1.08, r()), c = trunkAt(y), rise = lerp(-0.1, 0.34, t) + (r() - 0.5) * 0.16;
        var tip = [c[0] + Math.cos(a) * L, y + rise * L / sy, c[2] + Math.sin(a) * L], tint = (r() - 0.5) * 1.2;
        wood.limb([c, [lerp(c[0], tip[0], 0.55), lerp(c[1], tip[1], 0.42) - 0.05 * L / sy, lerp(c[2], tip[2], 0.55)], tip], 0.03 * (1 - 0.6 * t), 0.006, 3, sy);
        var m = Math.max(2, Math.round(L * 9.5));
        for (var k = 0; k < m; k++) {
          var u = lerp(0.34, 1.02, (k + r() * 0.7) / m), w = 0.1 * (0.5 + u * 0.5), x = lerp(c[0], tip[0], u) + (r() - 0.5) * 2 * w, z = lerp(c[2], tip[2], u) + (r() - 0.5) * 2 * w, yy = lerp(c[1], tip[1], u) + ((r() - 0.35) * 0.15) / sy;
          var dx = x - c[0], dz = z - c[2], dl = Math.hypot(dx, dz) || 1, fy = 0.75 + (r() - 0.5) * 0.5, fl = Math.hypot(1, fy);
          var open = lerp(0.36, 1, smooth(0.15, 0.95, dl / (reach + 0.05))) * lerp(0.7, 1, t);
          cards.push(x, yy, z, lerp(0.15, 0.23, r()) * lerp(1, 0.8, t), r() * TAU, Math.floor(r() * 4), dx / dl / fl, fy / fl, dz / dl / fl, open, clamp(tint + (r() - 0.5) * 0.7, -1, 1));
        }
      }
      y += lerp(0.024, 0.042, r()) * lerp(1.15, 0.8, t);
    }
    // the leader at the very top
    for (var q = 0; q < 22; q++) { var tq = lerp(0.86, 1.005, q / 21), tp = trunkAt(tq), tw = 0.16 * (1.02 - tq) / 0.16; cards.push(tp[0] + (r() - 0.5) * tw, tq, tp[2] + (r() - 0.5) * tw, lerp(0.17, 0.10, q / 21), r() * TAU, q % 4, (r() - 0.5) * 0.8, 0.8, (r() - 0.5) * 0.8, 1, r() - 0.5); }
    return { kind: 'pine', sy: sy, cards: new Float32Array(cards), wood: wood };
  }
  function tree(kind, seed) { return kind === 'pine' ? pineTree(seed) : crownTree(kind, seed); }

  // painted(name) → a picture the drawing uses, painted once: 'noise', 'turf', 'rough', 'sand' (RGBA
  // bytes), or, with their smaller copies, 'tuft' and 'leaf:pine' (a kind of tree's leaves).
  var paints = {};
  function painted(k) {
    if (!paints[k]) paints[k] = k === 'noise' ? noiseTexture(256) : k === 'turf' ? grassTile(512, false, 5) : k === 'rough' ? grassTile(512, true, 6) : k === 'sand' ? sandTile(256, 7) : k === 'tuft' ? cutoutMips(tuftTile(256, 8), 256) : cutoutMips(leafTile(512, k.slice(5), 9), 512);
    return paints[k];
  }

  // ---------------------------------------------------------------------------
  // The world a hole is drawn in
  // ---------------------------------------------------------------------------
  // What each course's country looks like past its own ground: the haze (per yd close by) and how far
  // the air lets you see (m), the clouds, how thick the woods beyond the fence are, and the land: how
  // high its woods stop and its snow starts (m), how much of it is town and how dry it is (0-1); and
  // Tahoe's pines, beach and clear water.
  var COUNTRY = {
    'harding-park': { haze: 0.00019, see: 26000, cloud: 0.50, belt: 1, land: { town: 0.85, dry: 0.35 } },
    'edgewood-tahoe': { haze: 0.00008, see: 72000, cloud: 0.44, belt: 1.3, pines: true, beach: true, land: { woods: 2760, snow: 2820, town: 0, dry: 0.15 } },
    'sharp-park': { haze: 0.00022, see: 24000, cloud: 0.50, belt: 0.6, land: { town: 0.6, dry: 0.35 } },
    'lincoln-park': { haze: 0.00019, see: 28000, cloud: 0.47, belt: 0.7, land: { town: 0.85, dry: 0.3 } },
    'poplar-creek': { haze: 0.00017, see: 30000, cloud: 0.36, belt: 0.5, land: { town: 0.9, dry: 0.4 } },
    'crystal-springs': { haze: 0.00015, see: 34000, cloud: 0.38, belt: 0.9, land: { town: 0.3, dry: 0.45 } },
    'target-range': { haze: 0.00016, see: 26000, cloud: 0.42, belt: 1, land: { town: 0, dry: 0.5 } }   // (a made-up place: js/targets.js)
  };
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function two(str, i) { return B64.indexOf(str[i * 2]) * 64 + B64.indexOf(str[i * 2 + 1]); }
  // wideOf(sky, base, lakeY) → the real ground round the course, out to 1,500 yds each way, from
  // js/courses/COURSE-sky.js: h, its heights (yds above base) every `step` yds, smoothed like the
  // course's own; px, which way it faces there and how far inside the lake's edge it is (toByte);
  // yAt(x, z).
  function wideOf(sky, base, lakeY) {
    var w = sky.wide, fine = 4, n = (w.n - 1) * fine + 1, st = w.step / fine, src = new Float32Array(w.n * w.n), i, j, k;
    for (i = 0; i < src.length; i++) src[i] = (w.low + two(w.h, i) / 10) / 0.3048;   // feet, as smoothHeights takes them
    var g = { x0: -w.half, z0: -w.half, step: st, nx: n, nz: n, h: new Float32Array(n * n), px: new Uint8Array(n * n * 4) }, h = g.h;
    smoothHeights(g, { x0: -w.half, z0: -w.half, step: w.step, nx: w.n, nz: w.n, h: src }, base);
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      k = j * n + i;
      var r = i < n - 1 ? 1 : 0, l = i ? 1 : 0, u = j < n - 1 ? n : 0, d = j ? n : 0, gx = (h[k + r] - h[k - l]) / ((r + l) * st), gz = (h[k + u] - h[k - d]) / ((u + d) / n * st), q = 127 / Math.sqrt(1 + gx * gx + gz * gz);
      g.px[k * 4] = 128 - gx * q; g.px[k * 4 + 1] = 128 - gz * q;
      g.px[k * 4 + 2] = lakeY == null ? 0 : toByte((0.2 - (h[k] - lakeY)) / Math.max(0.05, Math.sqrt(gx * gx + gz * gz)));
    }
    return g;
  }
  function inPoly(poly, x, z) {
    var c = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > z) !== (poly[j][1] > z) && x < (poly[j][0] - poly[i][0]) * (z - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
    return c;
  }
  function edgeOff(poly, x, z) {   // how far a spot is from a shape's edge
    var best = Infinity;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1e-9), 0, 1);
      best = Math.min(best, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
    }
    return best;
  }
  // The real trees just past the fence, on a surveyed course (`belt` in js/courses/COURSE.js: six
  // characters each).
  var BELT = 100;   // yds past the fence that they go
  function beltOf(G) {
    var b = G.belt, out = [], i, w;
    function v(k) { return B64.indexOf(b.t.charAt(i + k)); }
    for (i = 0; b && i < b.t.length; i += 6) { w = v(5); out.push({ x: b.x + v(0) * 64 + v(1), z: b.z + v(2) * 64 + v(3), h: v(4), r: 1.5 + 0.65 * (w >> 2), tone: i % 3, kind: G.treeKinds[w & 3] }); }
    return out;
  }
  // Trees beyond the boundary, only for looks: the course's own trees are the ones the ball can
  // hit. Thick along the fence, in clumps farther off, along the far side of a lake, none in water.
  // Where a survey has the real ones by the fence (real), these start past them, and carry their woods
  // on: as thick as the real ones are nearby, and like them.
  function treesBeyond(G, maps, look, real) {
    var r = rng(9241), out = [], b = G.bb, wide = maps.wide, reach = wide ? 620 : 190, s = 10.5, noise = noiseTile(64, 8, 91), wet = maps.lakeY == null ? -Infinity : maps.lakeY + 0.35;
    var hs = G.trees.map(function (t) { return t.h; }).sort(function (a, c) { return a - c; }), rs = G.trees.map(function (t) { return t.r; }).sort(function (a, c) { return a - c; });
    var x1 = maps.x0 + (maps.nx - 1) * maps.step, z1 = maps.z0 + (maps.nz - 1) * maps.step;
    function put(x, z) { var i = Math.floor(lerp(0.15, 0.95, r()) * (hs.length - 1)); out.push({ x: x, z: z, h: (hs[i] || 15) * lerp(0.85, 1.1, r()), r: rs[Math.floor(lerp(0.1, 0.9, r()) * (rs.length - 1))] || 4, tone: Math.floor(r() * 3) }); }
    // how far outside the fence a spot is (inside it, less than nothing), worked out every 40 yds
    var o = { x0: b[0] - reach - 40, z0: b[1] - reach - 40, step: 40 };
    o.nx = Math.ceil((b[2] - b[0] + 2 * reach + 80) / 40) + 2; o.nz = Math.ceil((b[3] - b[1] + 2 * reach + 80) / 40) + 2; o.h = new Float32Array(o.nx * o.nz);
    for (var q = 0; q < o.h.length; q++) { var ox = o.x0 + (q % o.nx) * 40, oz = o.z0 + Math.floor(q / o.nx) * 40; o.h[q] = edgeOff(G.boundary, ox, oz) * (inPoly(G.boundary, ox, oz) ? -1 : 1); }
    var woods = real && real.length ? { x0: o.x0, z0: o.z0, step: 40, nx: o.nx, nz: o.nz, h: new Float32Array(o.h.length) } : null;
    if (woods) real.forEach(function (t) {
      var ci = Math.round((t.x - o.x0) / 40), cj = Math.round((t.z - o.z0) / 40);
      for (var j = Math.max(0, cj - 5); j <= Math.min(o.nz - 1, cj + 5); j++) for (var i = Math.max(0, ci - 5); i <= Math.min(o.nx - 1, ci + 5); i++) { var ex = o.x0 + i * 40 - t.x, ez = o.z0 + j * 40 - t.z; woods.h[j * o.nx + i] += Math.exp(-(ex * ex + ez * ez) / 9800); }
    });
    for (var z = b[1] - reach; z < b[3] + reach; z += s) for (var x = b[0] - reach; x < b[2] + reach; x += s) {
      var px = x + r() * s, pz = z + r() * s, roll = r(), d = gridAt(o, px, pz);
      if (d < (woods ? BELT : -30) || d > reach) continue;
      if (d < 40) { if (inPoly(G.boundary, px, pz)) continue; d = edgeOff(G.boundary, px, pz); if (d < 5) continue; }
      var clump = noise[(Math.floor(pz / 26 + 6400) % 64) * 64 + Math.floor(px / 26 + 6400) % 64], thick = woods ? 0.62 * smooth(12, 90, gridAt(woods, px, pz)) + 0.03 : look.belt * 0.62 * (1 - smooth(30, 190, d)) + 0.05;
      if (wide) thick = Math.max(thick, look.belt * (look.land.town ? 0.13 : 0.2) * smooth(0.5, 0.72, clump) * (1 - 0.6 * smooth(200, reach, d)));
      if (roll > thick) continue;
      if (px > maps.x0 && px < x1 && pz > maps.z0 && pz < z1) {
        var i = Math.round((px - maps.x0) / maps.step), j = Math.round((pz - maps.z0) / maps.step);
        if (maps.m1[(j * maps.nx + i) * 4 + 3] > 108) continue;   // in the water, or right at its edge
        if (woods && (maps.m2[(j * maps.nx + i) * 4 + 1] > 112 || maps.m1[(j * maps.nx + i) * 4 + 2] > 112)) continue;   // on a road or a beach
      } else if (maps.yAt(px, pz) < wet) continue;
      put(px, pz);
      if (woods) { var like = real[Math.floor(r() * real.length)], last = out[out.length - 1]; last.h = like.h * lerp(0.9, 1.1, r()); last.r = like.r; last.kind = like.kind; }
    }
    return out;
  }
  // worldOf(course, G) → a mapped course as Scene.world takes it. G: a hole's `ground`. (A made-up one, `made`, is the
  // target game's range: rolling country beyond it, and no trees behind the bay, where its camera stands.)
  function worldOf(course, G) {
    var look = COUNTRY[course.id] || { haze: 0.00016, see: 30000, cloud: 0.42, belt: 1, land: {} }, e = G.elev, sky = course.sky || null, lo = Infinity, i;
    for (i = 0; i < e.h.length; i++) if (e.h[i] < lo) lo = e.h[i];
    // the box is the course's and its beach's; a course bigger than a phone would want at a yard a spot is drawn at 1.5
    var box = [G.bb[0] - 60, G.bb[1] - 60, G.bb[2] + 60, G.bb[3] + 60], real = beltOf(G);
    (G.beach || []).forEach(function (p) { box[0] = Math.min(box[0], p[0] - 60); box[2] = Math.max(box[2], p[0] + 60); });
    var maps = groundMaps({ box: box, elev: e, base: lo / 3, greens: G.greens, fairways: G.fairways, tees: G.tees, bunkers: G.bunkers, ponds: G.ponds,
      ranges: G.ranges, paths: G.pathStrips, roads: G.roadStrips, lake: G.lake, boundary: G.boundary, trees: G.trees, lakeY: e.lake == null ? null : e.lake / 3, beach: look.beach || !!G.beach }, (box[2] - box[0]) * (box[3] - box[1]) > 3e6 ? 1.5 : 1);
    if (sky && sky.wide) maps.wide = wideOf(sky, maps.base, maps.lakeY); else if (course.made) maps.wide = madeCountry();
    // (they're kept to the nearest yard, which can put one on a bank in the water)
    real = real.filter(function (t) { var a = Math.round((t.x - maps.x0) / maps.step), b = Math.round((t.z - maps.z0) / maps.step); return a < 0 || b < 0 || a >= maps.nx || b >= maps.nz || maps.m1[(b * maps.nx + a) * 4 + 3] <= 116; });
    return { key: course.id, maps: maps, kind: G.treeKind || 'cypress', trees: G.trees, more: real.concat(treesBeyond(G, maps, look, real)).filter(function (t) { return !course.made || t.z > 0; }), sky: sky, land: look.land, pines: !!look.pines, roads: !!(G.roadStrips && G.roadStrips.length),
      haze: look.haze, see: look.see, cloud: look.cloud };
  }
  // make(course, G, boxes) → a promise of worldOf(course, G) with `boxes` among its tee boxes (the ones
  // the map lacks: GolfGame.madeBoxes), and with the pictures it's drawn with painted:
  // about 3 s of sums on an ordinary phone, so a worker does them and the page never stops. (With
  // no worker to be had, they're done here.)
  function make(course, G, boxes) {
    var sky = course.sky || null, ground = {};
    ['bb', 'elev', 'greens', 'fairways', 'tees', 'bunkers', 'ponds', 'ranges', 'pathStrips', 'roadStrips', 'lake', 'beach', 'boundary', 'trees', 'treeKind', 'treeKinds', 'belt'].forEach(function (k) { ground[k] = G[k]; });
    ground.tees = G.tees.concat(boxes || []);
    return aside({ course: { id: course.id, made: !!course.made, sky: sky && sky.wide ? { wide: sky.wide } : null }, ground: ground }, G.treeKinds || [G.treeKind || 'cypress'], function () { return worldOf(course, ground); })
      .then(function (W) { W.sky = sky; return W; });
  }
  // The same for a made-up hole (madeHole, below).
  function makeHole(o) { return aside({ made: o }, MADE_TREES, function () { return madeHole(o); }); }
  // A promise of a world, put together by a worker (what: what it's told to make) with the pictures it's
  // drawn with, or here with no worker to be had.
  function aside(what, trees, inPage) {
    var need = ['noise', 'turf', 'rough', 'sand', 'tuft'].concat(trees.map(function (k) { return 'leaf:' + k; })).filter(function (k) { return !paints[k]; });
    var fl = typeof document !== 'undefined' && document.querySelector('script[src*="js/flight.js"]');
    function here() { return new Promise(function (ok) { setTimeout(function () { ok(inPage()); }, 0); }); }
    if (!SRC || !fl || typeof Worker === 'undefined') return here();
    return new Promise(function (ok, fail) {
      var w = new Worker(SRC), timer = setTimeout(function () { end(new Error('too slow')); }, 25000);
      function end(err, W) { clearTimeout(timer); w.terminate(); if (err) fail(err); else ok(W); }
      w.onerror = function (e) { if (e.preventDefault) e.preventDefault(); end(new Error(e.message || 'the worker stopped')); };
      w.onmessage = function (e) {
        Object.keys(e.data.paints).forEach(function (k) { paints[k] = e.data.paints[k]; });
        grounded(e.data.W.maps);
        end(null, e.data.W);
      };
      w.postMessage(Object.assign({ flight: fl.src, paints: need }, what));
    }).catch(here);
  }
  // The worker's half.
  function work(e) {
    var d = e.data, W = d.made ? madeHole(d.made) : worldOf(d.course, d.ground), out = { W: W, paints: {} }, send = [], m = W.maps;
    d.paints.forEach(function (k) { out.paints[k] = painted(k); (Array.isArray(paints[k]) ? paints[k] : [paints[k]]).forEach(function (a) { send.push(a.buffer); }); });
    delete m.yAt; W.sky = null;
    [m.h, m.m1, m.m2, m.nrm, m.wide && m.wide.h, m.wide && m.wide.px].forEach(function (a) { if (a) send.push(a.buffer); });
    self.postMessage(out, send);
  }
  // The sun for a hole, toward it: a morning or an afternoon one, 36° up, whichever comes over the
  // golfer's shoulder, so the shadows fall across the hole and it's never in his eyes.
  function sunFor(heading, seed) {
    var best = null, el = (34 + (seed || 0) % 3 * 3) * DEG;
    [98, 118, 242, 262].forEach(function (az) {
      var d = Math.abs(((az * DEG - heading) % TAU + 3 * Math.PI) % TAU - Math.PI), off = Math.abs(d - 128 * DEG);
      if (!best || off < best.off) best = { off: off, az: az * DEG };
    });
    return [Math.sin(best.az) * Math.cos(el), Math.sin(el), Math.cos(best.az) * Math.cos(el)];
  }
  // What a hole needs drawn round it: its sun, the ground its shadows are drawn close up on, the
  // way it plays at the green, its stakes, plates and tee markers. (A made-up course's holes are all from
  // one tee, so its sun and its markers stay where they are from one to the next.)
  var TEE_C = { black: [0.02, 0.02, 0.022], blue: [0.02, 0.07, 0.42], white: [0.86, 0.86, 0.84], red: [0.56, 0.03, 0.025], gold: [0.68, 0.42, 0.04], green: [0.02, 0.22, 0.06], silver: [0.36, 0.38, 0.41], yellow: [0.80, 0.62, 0.03] };
  function holeOf(H, course, maps) {
    var G = H.ground, a = H.start, g = H.green, hd = Math.atan2(g.x - a.x, g.z - a.z), first = H.at(Math.min(H.L * 0.5, 200)), hd1 = Math.atan2(first.x - a.x, first.z - a.z), wide = 0, u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, c = Math.cos(hd), s = Math.sin(hd);
    H.path.forEach(function (q) { var x = q.x - a.x, z = q.z - a.z, u = x * c - z * s, v = x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
    wide = u1 - u0 + 150;
    var mu = (u0 + u1) / 2, mv = (v0 + v1) / 2, x = a.x + mu * c + mv * s, z = a.z - mu * s + mv * c, back = H.at(Math.max(0, H.L - 60)), lx = g.x - back.x, lz = g.z - back.z, ll = Math.hypot(lx, lz) || 1;
    var name = ((course.tees || []).filter(function (t) { return t.id === H.tee; })[0] || {}).name || H.tee || '', col = TEE_C[String(name).toLowerCase().split(' ')[0]] || TEE_C.white;
    return {
      tees: [-3.1, 3.1].map(function (d) { var q = FL.offsetPoint(a.x, a.z, course.made ? 0 : hd1, 0.5, d); return { x: q.x, z: q.z, c: col }; }),
      sun: course.made ? sunFor(0, 2) : sunFor(hd1, course.id.length + H.n), area: { x: x, z: z, y: maps.yAt(x, z), heading: hd, long: v1 - v0 + 170, wide: wide }, line: [lx / ll, lz / ll],
      stakes: G.obStakes.map(function (q) { return { x: q[0], z: q[1] }; }).concat(G.lakeStakes.map(function (q) { return { x: q[0], z: q[1], red: true }; })),
      plates: H.markers.map(function (m) { return { x: m.x, z: m.z, c: m.d === 100 ? [0.55, 0.03, 0.03] : m.d === 200 ? [0.03, 0.10, 0.48] : [0.85, 0.85, 0.85] }; })
    };
  }

  // ---------------------------------------------------------------------------
  // A made-up hole, for the Stats tab's shot replay
  // ---------------------------------------------------------------------------
  // The replay's pin stands where he usually finishes with a club, so each club has a hole of its own: a
  // fairway straight down his target line to a green round the pin, in rolling country with oaks and
  // pines. The middle, out past his widest shots, is all but level, as a range screen's numbers take the
  // ground to be, and clear of trees.
  // madeHole({ pin, far, left, right, seed }) (yds: the pin, the longest shot, and the widest one to each
  // side) → a world as Scene.world takes it, with `hv`, what Scene.draw needs round the hole.
  var MADE_TREES = ['oak', 'pine', 'cypress'];
  function madeHole(o) {
    var r = rng(o.seed || 1), pin = o.pin, half = FL.FAIRWAY_HALF, end = Math.max(o.far || 0, pin + 13), ph = [], i, x, z;
    var L = clamp((o.left || 0) + 10, 34, 80), R = clamp((o.right || 0) + 10, 34, 80);   // how far out it's clear
    for (i = 0; i < 14; i++) ph.push(r() * TAU);
    function wave(x, z, a) { return (Math.sin(x / 31 + z / 47 + ph[a]) + Math.sin(z / 29 - x / 53 + ph[a + 1]) + 0.6 * Math.sin(x / 19 + z / 71 + ph[a + 2])) / 2.6; }
    function height(x, z) {
      var out = smooth(-20, 24, x < 0 ? -x - L : x - R);
      return 0.14 * wave(x * 1.6, z * 1.6, 0) + out * (x < 0 ? 2.5 : 1.2) * (0.9 + 0.7 * wave(x, z, 3)) + smooth(pin + 17, pin + 58, z) * (2.3 + 1.2 * wave(x, z, 6)) + 0.9 * smooth(17, 4, z);
    }
    // a rounded shape: a green's, or a bunker's with more of a waist to it
    function blob(cx, cz, rx, rz, turn, wob, a) {
      var out = [], c = Math.cos(turn), s = Math.sin(turn), n = 34;
      for (var k = 0; k < n; k++) {
        var t = TAU * k / n, f = 1 + wob * (0.62 * Math.sin(2 * t + ph[a]) + 0.38 * Math.sin(3 * t + ph[a + 1])), u = rx * f * Math.cos(t), v = rz * f * Math.sin(t);
        out.push([cx + u * c - v * s, cz + u * s + v * c]);
      }
      return out;
    }
    // the fairway: its edges wander a little, its ends are round, and it narrows to the front of the green
    var z0 = Math.min(10, pin - 21), z1 = pin - 9.5, cap = Math.min(13, (z1 - z0) / 2), right = [], left = [];
    for (i = 0; i <= 60; i++) {
      z = lerp(z0, z1, 0.5 - 0.5 * Math.cos(Math.PI * i / 60));
      var w = Math.sqrt(Math.max(0, 1 - Math.pow(1 - clamp((z - z0) / cap, 0, 1), 2))) * Math.sqrt(Math.max(0, 1 - Math.pow(1 - clamp((z1 - z) / (cap * 0.7), 0, 1), 2))) * lerp(0.66, 1, smooth(0, 34, z1 - z));
      right.push([w * (half + 1.1 * Math.sin(z / 23 + ph[9]) + 0.6 * Math.sin(z / 11 + ph[10])), z]);
      left.push([-w * (half + 1.1 * Math.sin(z / 25 + ph[11]) + 0.6 * Math.sin(z / 12 + ph[12])), z]);
    }
    var fairway = right.concat(left.reverse()), green = blob(0, pin, 11, 13, 0, 0.05, 1);   // (the size the page calls the green)
    var bunkers = [blob(-17.6, pin - 5, 6, 4, 0.9, 0.3, 4), blob(16.8, pin + 5, 5.2, 3.7, 1.9, 0.3, 6)];
    if (pin > 75) bunkers.push(blob(15.8, pin - 13, 4.2, 3.1, 0.7, 0.26, 8));
    if (pin > 140) bunkers.push(blob(half + 5.6, Math.round(pin * 0.62), 3.8, 7, -0.12, 0.26, 2));
    if (pin > 190) bunkers.push(blob(-half - 5.4, Math.round(pin * 0.78), 3.6, 6.4, 0.16, 0.26, 5));
    // the cart path, winding along the right side past the tee and the green, then off through the trees
    var path = [], back = [];
    function pathX(z) { return Math.min(R - 5, half + 17) + 2.6 * Math.sin(z / 34 + ph[13]) + 1.2 * Math.sin(z / 15 + ph[2]) + 46 * Math.pow(smooth(pin - 14, pin + 96, z), 1.5); }
    for (i = 0; i <= 64; i++) {
      z = lerp(-54, pin + 84, i / 64);
      var a = Math.atan(pathX(z + 0.5) - pathX(z - 0.5)), c1 = 1.3 * Math.cos(a), s1 = 1.3 * Math.sin(a);
      path.push([pathX(z) - c1, z + s1]); back.push([pathX(z) + c1, z - s1]);
    }
    var tee = [[-4.6, -7.5], [4.6, -7.5], [5.8, -6.3], [5.8, 2.8], [4.6, 4], [-4.6, 4], [-5.8, 2.8], [-5.8, -6.3]];
    var box = [-L - 92, -58, R + 92, end + 100];
    var maps = groundMaps({ box: box, height: height, base: 0, greens: [green], fairways: [{ poly: fairway, spine: { pts: [{ x: 0, z: z0 - 20, s: 0 }, { x: 0, z: z1 + 20, s: z1 - z0 + 40 }] } }], tees: [tee], bunkers: bunkers, paths: [path.concat(back.reverse())] }, 1);
    maps.wide = madeCountry();
    // the trees: thick down both sides and behind the green, then in clumps over the country beyond,
    // where one of the replay's cameras may see them (down the hole, and across it from the right)
    var trees = [], noise = noiseTile(64, 8, 57), S = 8.5;
    for (z = -56; z < end + 640; z += S) for (x = -660; x < 480; x += S) {
      var px = x + r() * S, pz = z + r() * S, roll = r(), kind = r(), size = r(), off = Math.max(px < 0 ? -px - L : px - R, pz - (pin + 36 + 7 * Math.sin(px / 17 + ph[5])));
      if (off < 0 || (pz < -14 && Math.abs(px) < L + 14) || px > 110 + R + Math.max(0, pz) * 0.75 || (pz < pin + 90 && Math.abs(px - pathX(pz)) < 6)) continue;
      var clump = noise[(Math.floor(pz / 22 + 6400) % 64) * 64 + Math.floor(px / 22 + 6400) % 64], thick = off < 9 ? 0.34 : off < 60 ? 0.62 * smooth(0.22, 0.5, clump) : 0.34 * smooth(0.46, 0.66, clump) * (1 - 0.55 * smooth(200, 640, off));
      if (roll > thick) continue;
      kind = kind < 0.6 ? 'oak' : kind < 0.86 ? 'pine' : 'cypress';
      var h = kind === 'oak' ? lerp(9, 14.5, size) : kind === 'pine' ? lerp(15, 24, size) : lerp(12, 18, size);
      trees.push({ x: px, z: pz, h: h, r: h / SHAPE[kind] * lerp(0.92, 1.12, r()), kind: kind, tone: Math.floor(r() * 3) });
    }
    var az = 72 * DEG, el = 39 * DEG, plates = [];   // the sun: from his right, behind the camera at the side, so hollows look hollow from above
    for (i = 50; i <= pin - 15; i += 50) plates.push({ x: 0, z: i, r: 0.42, c: [0.86, 0.86, 0.84] });
    return {
      key: ['made', pin, o.far, L, R, o.seed].join(), maps: maps, kind: 'oak', trees: trees, more: [], sky: null, land: { town: 0, dry: 0.5 }, pines: false, haze: 0.00017, see: 24000, cloud: 0.47,
      hv: {
        sun: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)], area: { x: (R - L) / 2, z: end / 2, y: 0, heading: 0, long: end + 150, wide: L + R + 110 }, line: [0, 1],
        tees: [-3.6, 3.6].map(function (d) { return { x: d, z: 0.5, c: TEE_C.white }; }), stakes: [], plates: plates
      }
    };
  }
  // The land round every such hole, out to 1,500 yds: level by the hole (and to the right, where the
  // camera at the side stands), rising to hills.
  var country = null;
  function madeCountry() {
    if (country) return country;
    var n = 121, st = 25, g = { x0: -1500, z0: -1500, step: st, nx: n, nz: n, h: new Float32Array(n * n), px: new Uint8Array(n * n * 4) }, i, j, k;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      var x = g.x0 + i * st, z = g.z0 + j * st, d = Math.hypot(x > 0 ? x * 0.5 : x, z < 0 ? z * 0.6 : Math.max(0, z - 200));
      var w1 = Math.sin(x / 210 + z / 330 + 1.1) + Math.sin(z / 190 - x / 390 + 4.2), w2 = Math.sin(x / 83 + z / 121 + 2.4) + Math.sin(z / 77 - x / 139 + 0.6), w3 = Math.abs(Math.sin(x / 61 - z / 97 + 0.8 + 0.6 * w1)) + Math.abs(Math.sin(z / 58 + x / 88 + 2.9 + 0.5 * w2));
      g.h[j * n + i] = smooth(150, 1150, d) * (52 + 17 * w1 + 7 * w2 + 13 * w3) + smooth(60, 300, d) * (1.2 + 0.9 * w2);
    }
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      k = j * n + i;
      var r = i < n - 1 ? 1 : 0, l = i ? 1 : 0, u = j < n - 1 ? n : 0, dn = j ? n : 0, gx = (g.h[k + r] - g.h[k - l]) / ((r + l) * st), gz = (g.h[k + u] - g.h[k - dn]) / ((u + dn) / n * st), q = 127 / Math.sqrt(1 + gx * gx + gz * gz);
      g.px[k * 4] = 128 - gx * q; g.px[k * 4 + 1] = 128 - gz * q; g.px[k * 4 + 2] = 0; g.px[k * 4 + 3] = 255;
    }
    return (country = g);
  }

  // The replay's still cameras over such a hole. pts: what has to show, over level ground (every shot's
  // key points, the pin). tee(tr): the golfer's own view, from just behind the ball, with room for all but
  // his widest shots, so it holds still from one to the next; a wide one turns it, as his head would.
  // side: off to the right and as high as the shots peak, so the whole arc shows, tee on the left, with
  // the hole under it; overGreen(near): above the green and behind it, near being what has to show there.
  function madeCams(W, pts, w, h) {
    var yAt = W.maps.yAt, z0 = Infinity, z1 = -Infinity, top = 0, v = 36 * DEG, T = Math.tan(v / 2), cam = null;
    function lift(c, y) { return FL.camera(c.x, Math.max(c.y + y, yAt(c.x, c.z) + 1.5), c.z, c.pitch, c.vfov, w, h, c.yaw); }
    pts.forEach(function (p) { z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); top = Math.max(top, p.y); });
    var zc = (z0 + z1) / 2, d = Math.max(((z1 - z0) / 2 + 6) / (T * w / h), 42), base = 0.46;
    for (var i = 0; i < 60 && !cam; i++) {
      var y = 3 + top * 1.05, c = FL.camera(d, Math.max(y, yAt(d, zc) + 2), zc, Math.atan(base * T) - Math.atan2(y, d), v, w, h, -90 * DEG);
      if (pts.every(function (p) { return FL.inside(c, p, 0.045); })) cam = c; else { d *= 1.04; base = Math.min(0.66, base + 0.012); }
    }
    var ex = -0.6, ez = -8, ey = Math.max(yAt(0, 0) + 2.4, yAt(ex, ez) + 1.5), views = new Map(), high = w < 600 ? 0.66 : 0.86;   // (on a phone the readout is across the top)
    function from(list, least, most) {
      var a0 = Infinity, a1 = -Infinity, e0 = Infinity, e1 = -Infinity;
      list.forEach(function (p) { var a = Math.atan2(p.x - ex, p.z - ez), e = Math.atan2(p.y - ey, Math.hypot(p.x - ex, p.z - ez)); a0 = Math.min(a0, a); a1 = Math.max(a1, a); e0 = Math.min(e0, e); e1 = Math.max(e1, e); });
      // as close in as takes in how wide they go, the highest under the top and the ball above the bottom
      for (var v1 = Math.max(least, 2 * Math.atan(Math.tan(Math.min(1.3, (a1 - a0) * 0.56)) * h / w)); ; v1 += DEG) {
        var T1 = Math.tan(v1 / 2), lo = e1 - Math.atan(high * T1), hi = e0 + Math.atan(0.8 * T1);
        if (lo <= hi || v1 >= most) return FL.camera(ex, ey, ez, (lo + hi) / 2, Math.min(v1, most), w, h, (a0 + a1) / 2);
      }
    }
    var usual = from(pts.filter(function (p) { return Math.abs(p.x) < 0.34 * (p.z - ez) + 1; }), 40 * DEG, 62 * DEG);
    function teeCam(tr) {
      if (!views.has(tr)) {
        var must = FL.keyPoints(tr);
        views.set(tr, must.every(function (p) { return FL.inside(usual, p, 0.03); }) ? usual : from(must.concat(pts.slice(0, 5)), usual.vfov, 76 * DEG));
      }
      return views.get(tr);
    }
    return { tee: teeCam, side: cam || FL.fitSide(pts, w, h), overGreen: function (near) { return lift(FL.fitGreen(near, w, h, 50 * DEG), 0); } };
  }

  // ---------------------------------------------------------------------------
  // Shots and cameras over the real ground (yAt: its height at a spot, groundMaps' or none's)
  // ---------------------------------------------------------------------------
  function apart(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  // onGround(tr, yAt, sun) → a shot placed on a hole (GolfFlight.place) with its heights the real
  // ground's: it leaves the ground it's hit from, comes down on the ground where it lands and
  // rolls over it. Each point keeps `up`, its height in its own flight, for the words on the
  // screen; gy is the ground, for its roll and its shadow, which falls away from the sun.
  function onGround(tr, yAt, sun) {
    var o = tr.origin, y0 = yAt(o.x, o.z), rise = yAt(tr.land.x, tr.land.z) - y0, far = apart(tr.land, o) || 1, out = {}, k;
    for (k in tr) if (Object.prototype.hasOwnProperty.call(tr, k)) out[k] = tr[k];
    function lift(p) {
      var g = yAt(p.x, p.z), u = clamp(apart(p, o) / far, 0, 1), q = { x: p.x, y: !p.phase || p.phase === 'flight' ? Math.max(g, y0 + p.y + rise * u * u) : g + p.y, z: p.z, up: p.y };
      if (p.phase) q.phase = p.phase;
      if (p.t != null) q.t = p.t;
      return q;
    }
    function down(p) { return { x: p.x, y: yAt(p.x, p.z), z: p.z, up: 0 }; }
    out.at = function (t) { return lift(tr.at(t)); };
    out.samples = tr.samples.map(lift);
    out.land = down(tr.land); out.rest = down(tr.rest); out.origin = down(o);
    out.apexPoint = lift(tr.apexPoint);
    out.gy = yAt;
    out.cut = FL.landCut(tr);
    if (sun) out.shade = [-sun[0] / sun[1], -sun[2] / sun[1]];
    return out;
  }
  function turned(a) { return ((a % TAU) + 3 * Math.PI) % TAU - Math.PI; }   // an angle, -180° to 180°
  // A camera at (x, y, z) facing a point, turned and tilted to put it in the middle of the picture.
  function facing(x, y, z, p, vfov, w, h) { return FL.camera(x, y, z, Math.atan2(p.y - y, Math.max(0.5, Math.hypot(p.x - x, p.z - z))), vfov, w, h, Math.atan2(p.x - x, p.z - z)); }
  // As high as a camera at (x, z) must be to see p over the ground between.
  function clearOf(yAt, x, y, z, p, over) {
    for (var i = 1; i < 14; i++) { var u = i / 14, g = yAt(x + (p.x - x) * u, z + (p.z - z) * u) + over * (1 - u), at = y + (p.y - y) * u; if (at < g) y += (g - at) / (1 - u); }
    return y;
  }
  // How wide a view: `tall` degrees up and down (as many across, in an upright picture, so it's taller
  // still), and `wide` degrees across at the most.
  function viewOf(tall, wide, w, h) { return 2 * Math.atan(Math.min(Math.tan(tall * DEG / 2) * Math.max(1, h / w), Math.tan(wide * DEG / 2) * h / w)); }
  // Behind the ball at b, facing `to`, the way the golfer sees his shot: the ball low in the
  // picture, the hole beyond. Farther back and zoomed in for a shorter shot, so its green isn't tiny.
  // low: how far below the middle the ball is, as a part of half the picture (0.7, or higher up to
  // leave his thumb room below it); the camera comes down with it, so there's still some sky.
  function behindCam(yAt, b, to, w, h, low) {
    var d = apart(b, to), hd = Math.atan2(to.x - b.x, to.z - b.z), near = 1 - smooth(60, 230, d), back = lerp(6.6, 9.4, near), v = viewOf(lerp(50, 38, near), 70, w, h), T = Math.tan(v / 2), at = Math.atan((low == null ? 0.7 : low) * T);
    var yb = yAt(b.x, b.z), q = FL.offsetPoint(b.x, b.z, hd, -back, 0), y = Math.max(yb + clamp(back * Math.tan(at + Math.atan(0.3 * T)), 1.7, lerp(2.35, 2.9, near)), yAt(q.x, q.z) + 1.5);
    y = clearOf(yAt, q.x, y, q.z, { x: b.x, y: yb + 0.05, z: b.z }, 0.25);
    return FL.camera(q.x, y, q.z, at - Math.atan2(y - yb, back), v, w, h, hd);
  }
  // Behind a putt: low, the ball at the bottom of the picture (`low`, as above) and the hole up the
  // green. gone: how far along its roll it is (0-1), as the camera follows it.
  function puttCam(yAt, b, pin, w, h, gone, low) {
    var d = Math.max(0.6, apart(b, pin)), hd = Math.atan2(pin.x - b.x, pin.z - b.z), back = clamp(2.5 + d * 0.13, 2.6, 5.2), v = viewOf(44, 62, w, h), T = Math.tan(v / 2), at = Math.atan((low == null ? 0.68 : low) * T);
    var yb = yAt(b.x, b.z), a = 0.62 * d * (gone || 0), q = FL.offsetPoint(b.x, b.z, hd, a - back, 0), up = clamp(back * Math.tan(at + Math.atan(0.34 * T)), 0.95, clamp(1.05 + d * 0.05, 1.15, 2.4)), y = Math.max(yb + up, yAt(q.x, q.z) + 0.8);
    return FL.camera(q.x, y, q.z, at - Math.atan2(up, back), v, w, h, hd);
  }
  // c, turned as far as it takes to keep the ball in the picture: within k of the way from its middle to its edge. Turned to
  // put it on that line, then tilted, and round again, because each of them moves it a little the other way too.
  function kept(c, b, k) {
    var Y = k * Math.tan(c.vfov / 2), X = Y * c.w / c.h, half = Math.atan(Y), way = Math.atan2(b.x - c.x, b.z - c.z), el = Math.atan2(b.y - c.y, Math.max(1, apart(c, b))), yaw = c.yaw, pitch = c.pitch, moved = false;
    for (var i = 0; i < 6; i++) {
      var a = turned(way - yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), again = false;
      if (Math.abs(Math.sin(a)) > X * (Math.cos(a) * cp + Math.tan(el) * sp) * 1.0001) {
        var m = X * Math.tan(el) * sp / Math.sqrt(1 + X * X * cp * cp), to = (a < 0 ? -1 : 1) * (Math.abs(m) < 1 ? Math.max(0, Math.atan(X * cp) + Math.asin(m)) : 0);
        yaw += a - to; a = to; again = true;
      }
      var up = Math.atan2(Math.tan(el), Math.cos(a)) - pitch;
      if (Math.abs(up) > half * 1.0001) { pitch += up - clamp(up, -half, half); again = true; }
      if (!again) break;
      moved = true;
    }
    return moved ? FL.camera(c.x, c.y, c.z, pitch, c.vfov, c.w, c.h, yaw) : c;
  }
  // flyover(H, pin, yAt, w, h) → { T (s), at(t) }: up from behind the tee, down the hole along its
  // line of play, and down to its green and flag.
  function flyover(H, pin, yAt, w, h) {
    var o = H.at(0), o1 = H.at(8), tee = Math.min(0, ((H.start.x - o.x) * (o1.x - o.x) + (H.start.z - o.z) * (o1.z - o.z)) / 8);   // (some tees are back past the end of the line)
    var L = H.L, T = clamp(3.6 + L / 95, 4.8, 8.6), top = clamp(9 + L * 0.043, 13, 30), s0 = tee - 26, s1 = Math.max(6, L - 44), v = viewOf(50, 60, w, h);
    function line(s, x) { var a = H.at(s - 26), b = H.at(s), c = H.at(s + 26); return x ? { x: (a.x + 2 * b.x + c.x) / 4, z: (a.z + 2 * b.z + c.z) / 4 } : b; }
    function ground(p, r) { return (2 * yAt(p.x, p.z) + yAt(p.x + r, p.z) + yAt(p.x - r, p.z) + yAt(p.x, p.z + r) + yAt(p.x, p.z - r)) / 6; }
    return { T: T, at: function (t) {
      var u = clamp(t / T, 0, 1), e = u * u * (3 - 2 * u) * 0.55 + u * 0.45, s = lerp(s0, s1, e), p = line(s, true), a = line(Math.min(L, s + lerp(150, 60, e)), true), k = smooth(0.62, 1, e);
      var y = ground(p, 14) + lerp(5.5, lerp(top, 7.5, smooth(0.55, 1, e)), smooth(0, 0.42, e));
      a = { x: lerp(a.x, pin.x, k), z: lerp(a.z, pin.z, k) };
      a.y = ground(a, 8) + 1.5;
      return facing(p.x, y, p.z, a, v, w, h);
    } };
  }
  // shotCams(tr, w, h, o) → { cut (s, or Infinity), at(t) }: a shot (onGround) the way television
  // covers one. Behind the golfer as it leaves, then up and after the ball, and, for one that's
  // up long enough, a cut to where it comes down, following the bounce and the roll. o: { pin; aim and
  // low: where he aimed and behindCam's low, so it leaves from the picture he aimed on }
  function shotCams(tr, w, h, o) {
    var yAt = tr.gy, at0 = tr.origin, L = tr.land, C = apart(L, at0) || 1, hd = Math.atan2(L.x - at0.x, L.z - at0.z), sh = Math.sin(hd), ch = Math.cos(hd), pin = o && o.pin, R = tr.rest;
    var c0 = behindCam(yAt, at0, o && o.aim || L, w, h, o && o.low), h0 = o && o.aim ? Math.atan2(o.aim.x - at0.x, o.aim.z - at0.z) : hd, v = c0.vfov, half = Math.atan(Math.tan(v / 2) * w / h), gap = clamp(C * 0.17, 9, 30), hold = clamp(tr.hang * 0.17, 0.25, 0.9), cut = tr.cut;
    if (C < 55 || tr.duration - cut < 0.8) cut = Infinity;
    function along(p) { return (p.x - at0.x) * sh + (p.z - at0.z) * ch; }
    function side(p) { return (p.x - at0.x) * ch - (p.z - at0.z) * sh; }
    function mean(t) { var x = 0, y = 0, z = 0; [-0.3, -0.1, 0.1, 0.3, 0.5].forEach(function (d) { var p = tr.at(clamp(t + d, 0, tr.duration)); x += p.x / 5; y += p.y / 5; z += p.z / 5; }); return { x: x, y: y, z: z }; }
    // waiting for it: behind where it lands and a little to one side, close enough to see it bounce
    var back = clamp(C * 0.16, 22, 34), qL = FL.offsetPoint(L.x, L.z, hd, -back, side(R) > side(L) ? -5 : 5), yL = Math.max(yAt(qL.x, qL.z) + 2.6, L.y + back * 0.27), close = pin && apart(R, pin) < 30;
    yL = clearOf(yAt, qL.x, yL, qL.z, { x: L.x, y: L.y + 0.3, z: L.z }, 0.8);
    var vL = viewOf(46, 56, w, h);
    function landing(t) {
      var m = mean(t), g = yAt(m.x, m.z), roll = Math.max(0, along(m) - along(L)), q = FL.offsetPoint(qL.x, qL.z, hd, roll * 0.7, 0), p = { x: m.x, y: g + (m.y - g) * 0.62, z: m.z };
      if (close) { var k = 0.34 * smooth(cut, tr.hang + 0.8, t); p.x = lerp(p.x, pin.x, k); p.z = lerp(p.z, pin.z, k); p.y = lerp(p.y, yAt(pin.x, pin.z) + 1, k); }
      return facing(q.x, Math.max(yL, yAt(q.x, q.z) + 2.6), q.z, p, vL, w, h);
    }
    // it cuts there as the ball drops into that picture: until then it's still over that camera's head
    // (or, a low one, tearing past beside it)
    if (cut < Infinity) for (; cut < tr.hang - 0.2; cut += 0.04) {
      var pc = tr.at(cut), lc = landing(cut), qc = FL.project(lc, pc.x, pc.y, pc.z);
      if (qc && qc.x > 0.04 * w && qc.x < 0.96 * w && qc.y > 0.05 * h && apart(lc, pc) > 12) break;
    }
    // Once it's down it looks at the ball, and past it toward the pin: a topped one runs on well past where it landed.
    function beyond(b) {
      var dx = pin ? pin.x - b.x : sh * 20, dz = pin ? pin.z - b.z : ch * 20, k = 0.3 * Math.min(1, 40 / (Math.hypot(dx, dz) || 1)), x = b.x + dx * k, z = b.z + dz * k;
      return { x: x, y: yAt(x, z) + 0.4, z: z };
    }
    return { cut: cut, at: function (t) {
      if (t >= cut) return kept(landing(t), tr.at(Math.min(t, tr.duration)), 0.9);
      var b = tr.at(t), a = smooth(hold, hold + 1.5, t), q = FL.offsetPoint(at0.x, at0.z, hd, Math.max(-apart(c0, at0), along(b) - gap), side(b) * 0.8), c = { x: lerp(c0.x, q.x, a), z: lerp(c0.z, q.z, a) };
      var y = lerp(c0.y, Math.max(yAt(c.x, c.z) + 3.2, b.y + lerp(1.5, 5, smooth(20, 120, C))), a), ahead = lerp(0.12, 0.34, a), to = { x: lerp(b.x, L.x, ahead), y: lerp(b.y, L.y, ahead), z: lerp(b.z, L.z, ahead) }, down = cut === Infinity ? smooth(tr.hang * 0.7, tr.hang + 0.4, t) : 0;
      if (down) { var on = beyond(b); to = { x: lerp(to.x, on.x, down), y: lerp(to.y, on.y, down), z: lerp(to.z, on.z, down) }; }
      var f = facing(c.x, y, c.z, to, v, w, h);
      // while it waits behind him: still, but tilting up (and, for a wild one, turning) to keep the ball in the picture
      var el = Math.atan2(b.y - y, Math.max(1, Math.hypot(b.x - c.x, b.z - c.z))), up = c0.pitch + 0.03 * Math.log(1 + Math.exp(clamp((el - 0.66 * v / 2 - c0.pitch) / 0.03, -30, 30)));
      var off = turned(Math.atan2(b.x - c.x, b.z - c.z) - h0), pan = t > 0.05 ? off - clamp(off, -0.72 * half, 0.72 * half) : 0;
      // (and as it goes up after a wild one, or looks on toward the pin, never so far that the ball's out of the picture)
      return kept(FL.camera(c.x, y, c.z, Math.max(lerp(up, f.pitch, a), el - 0.8 * v / 2), v, w, h, h0 + lerp(pan, turned(f.yaw - h0), a)), b, lerp(0.95, 0.6, down));
    } };
  }
  // The target game's (js/targets.js) two cameras.
  // bayCam(yAt, b, to, w, h, low): over the bay, behind the ball and well above it, so a target lies open on
  // the ground instead of edge on. How far back and how high goes by how far off it is, so it's the same size
  // in the picture at 50 yds or 250. `low` is behindCam's; an upright picture, which shows less to each side,
  // looks down a little more, with the target higher in it.
  function bayCam(yAt, b, to, w, h, low) {
    var d = Math.max(20, apart(b, to)), hd = Math.atan2(to.x - b.x, to.z - b.z), v = viewOf(38, 52, w, h), T = Math.tan(v / 2), tall = smooth(0.8, 1.5, h / w), down = lerp(10, 14, tall) * DEG;
    var up = Math.atan(lerp(0.26, 0.42, tall) * T), at = Math.atan((low == null ? 0.62 : low) * T), A = Math.tan(down), B = Math.tan(down + up + at), back = d * A / (B - A), q = FL.offsetPoint(b.x, b.z, hd, -back, 0);
    return FL.camera(q.x, Math.max(yAt(b.x, b.z) + back * B, yAt(q.x, q.z) + 3), q.z, -down - up, v, w, h, hd);
  }
  // targetCams(tr, w, h, o) → { cut (s, or Infinity), at(t) }: a shot (onGround) at a target. Over the bay, still
  // but for turning to keep the ball in the picture, until it's on its way down; then over the target, looking
  // down on its rings, with the spot the ball comes down on in the picture too. One that never got going
  // stays in the first. o: { pin (the target's middle), r (its outer ring, yds), aim and low (as for shotCams) }
  function targetCams(tr, w, h, o) {
    var yAt = tr.gy, b0 = tr.origin, L = tr.land, pin = o.pin, d = apart(b0, pin), hd = Math.atan2(pin.x - b0.x, pin.z - b0.z), sh = Math.sin(hd), ch = Math.cos(hd), v = viewOf(42, 50, w, h), down = 40 * DEG, cut = tr.cut;
    var c0 = bayCam(yAt, b0, o.aim || pin, w, h, o.low), c1 = null, run = Math.min(1, 24 / (apart(tr.rest, L) || 1)), pts = [[L.x, L.z], [lerp(L.x, tr.rest.x, run), lerp(L.z, tr.rest.z, run)]], x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (var k = 0; k < 24; k++) pts.push([pin.x + o.r * Math.cos(TAU * k / 24), pin.z + o.r * Math.sin(TAU * k / 24)]);
    pts = pts.map(function (p) { var dx = p[0] - pin.x, dz = p[1] - pin.z, q = { x: dx * ch - dz * sh, y: yAt(p[0], p[1]), z: dx * sh + dz * ch }; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); return q; });
    // (straight up the line to the target, as near as has it all in the picture)
    for (var far = 20; far < 1200; far *= 1.03) {
      var x = (x0 + x1) / 2, z = (z0 + z1) / 2 - far * Math.cos(down), y = far * Math.sin(down), c = FL.camera(x, y, z, -down, v, w, h, 0);
      if (pts.every(function (p) { return FL.inside(c, p, 0.09); })) { var q = FL.offsetPoint(pin.x, pin.z, hd, z, x); c1 = FL.camera(q.x, Math.max(y, yAt(q.x, q.z) + 3), q.z, -down, v, w, h, hd); break; }
    }
    if (!c1 || apart(L, b0) < 0.35 * d || tr.hang - cut < 0.5) cut = Infinity;
    // it cuts there once the ball's dropped into that picture; or half a second before it lands, if a little turn finds it
    // (a low one's still under the camera then, so it waits for it to come by)
    else for (; cut < tr.hang - 0.2; cut += 0.04) {
      var c2 = kept(c1, tr.at(cut), 0.94), by = Math.hypot(turned(c2.yaw - c1.yaw), c2.pitch - c1.pitch);
      if (by < (cut < tr.hang - 0.5 ? 0.01 : 0.3)) break;
    }
    return { cut: cut, at: function (t) { return kept(t < cut ? c0 : c1, tr.at(Math.min(t, tr.duration)), t < cut ? 0.86 : 0.94); } };
  }
  // The trees a camera shouldn't have in its way: ones it's nearly in, and ones between it and
  // the ball. For Scene.draw's skip.
  function inTheWay(cam, p, clear) {
    var dx = p ? p.x - cam.x : 0, dz = p ? p.z - cam.z : 0, l2 = dx * dx + dz * dz || 1;
    return function (t) {
      var ax = t.x - cam.x, az = t.z - cam.z, d = Math.sqrt(ax * ax + az * az);
      if (d < t.r + (clear || 3)) return true;
      if (!p) return false;
      var u = (ax * dx + az * dz) / l2;
      return u > 0 && u < 0.97 && Math.abs(ax * dz - az * dx) / Math.sqrt(l2) < t.r * 0.8;
    };
  }
  // How much of the sun the trees keep off a spot, 0 (none) to 1: whether the way to the sun goes
  // through their crowns, each a rounded shape that thins out at its edge.
  function shadeAt(W, sun, x, z) {
    var y = W.maps.yAt(x, z), k = 1, pine = W.kind === 'pine';
    [W.trees, W.more || []].forEach(function (list) {
      for (var i = 0; i < list.length; i++) {
        var t = list[i], ox = x - t.x, oz = z - t.z, far = t.h / sun[1] + t.r;
        if (ox * ox + oz * oz > far * far) continue;
        var r = t.r * (pine ? 0.75 : 0.95), s = r / (t.h * (pine ? 0.45 : 0.34)), oy = (y - W.maps.yAt(t.x, t.z) - t.h * (pine ? 0.55 : 0.68)) * s, dy = sun[1] * s, dd = sun[0] * sun[0] + dy * dy + sun[2] * sun[2], u = -(ox * sun[0] + oy * dy + oz * sun[2]) / dd;
        if (u <= 0) continue;
        var a = ox + sun[0] * u, b = oy + dy * u, c = oz + sun[2] * u;
        k *= 1 - 0.88 * (1 - smooth(0.7, 1, Math.sqrt(a * a + b * b + c * c) / r));
      }
    });
    return 1 - k;
  }
  // Whether a spot on the ground (or `up` yds over it) can be seen from a camera, or a rise hides it.
  function sees(cam, yAt, x, z, up) {
    var y = yAt(x, z) + (up || 0.1), dx = x - cam.x, dy = y - cam.y, dz = z - cam.z, n = clamp(Math.round(Math.hypot(dx, dz) / 5), 6, 44);
    for (var i = 1; i < n; i++) { var u = i / n; if (yAt(cam.x + dx * u, cam.z + dz * u) > cam.y + dy * u + 0.12) return false; }
    return true;
  }
  // A golf ball at (x, y, z), its middle, as it looks from a camera, but never too small to make
  // out: lit from the sun's side, with its shadow on the ground (gy). o: { gy(x, z), sun, min (px) }
  function drawBall(ctx, cam, x, y, z, o) {
    var b = FL.project(cam, x, y, z), sun = o.sun || [0.4, 0.8, 0.4], g = o.gy ? o.gy(x, z) : 0, up = Math.max(0, y - g), sx = x - sun[0] / sun[1] * up, sz = z - sun[2] / sun[1] * up, sh = FL.project(cam, sx, o.gy ? o.gy(sx, sz) : 0, sz);
    if (!b) return null;
    var r = clamp(0.0233 * b.s, o.min || 2.7, 9), low = up < 0.2;
    if (sh) {
      var a = 0.42 * (1 - clamp(up / 40, 0, 0.8)), rs = low ? r : Math.max(1.6, r * 0.8), ox = low ? -(sun[0] * cam.cy - sun[2] * cam.sy) * r * 1.1 : 0;
      ctx.fillStyle = 'rgba(6,20,8,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(sh.x + ox, sh.y, rs * 1.25, rs * Math.max(0.34, -cam.sp), 0, 0, TAU); ctx.fill();
    }
    var by = b.y - (low ? r * 0.7 : 0), lx = (sun[0] * cam.cy - sun[2] * cam.sy) * r * 0.45, ly = -(sun[1] * cam.cp - (sun[0] * cam.sy + sun[2] * cam.cy) * cam.sp) * r * 0.45, f = ctx.createRadialGradient(b.x + lx, by + ly, r * 0.1, b.x, by, r);
    f.addColorStop(0, '#ffffff'); f.addColorStop(0.62, '#f1f3f1'); f.addColorStop(1, '#a9b3ad');
    ctx.fillStyle = f;
    ctx.beginPath(); ctx.arc(b.x, by, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(20,34,26,0.42)'; ctx.lineWidth = 0.8;
    ctx.stroke();
    if (o.deep && low) {   // sitting down in the rough: blades up in front of it
      var rr = rng(9), i, n = 7;
      ctx.lineCap = 'round';
      for (i = 0; i < n; i++) {
        var u = (i + 0.5) / n * 2 - 1, gx = b.x + u * r * 1.45 + (rr() - 0.5) * r * 0.3, gb = by + r * (1.12 - 0.12 * u * u), gh = r * lerp(0.5, 1.05, rr()) * o.deep * (1 + 0.35 * u * u), gl = (rr() - 0.5) * r * 0.9;
        ctx.strokeStyle = ['#486a22', '#5d7f2c', '#6f9238'][i % 3]; ctx.lineWidth = Math.max(0.8, r * 0.17);
        ctx.beginPath(); ctx.moveTo(gx, gb); ctx.quadraticCurveTo(gx + gl * 0.2, gb - gh * 0.6, gx + gl, gb - gh); ctx.stroke();
      }
    }
    return { x: b.x, y: by, r: r };
  }
  // A shot (onGround) at time t, the way television traces one: a thin bright line that draws
  // itself behind the ball, finer the farther off it is, then where it came down and its roll.
  // past: an earlier shot, only a faint line and a dot where it stopped. (tr.big: the least its ball is
  // drawn at, px, where somebody's watching from across a room.)
  function drawShot(ctx, cam, tr, t, past) {
    var end = Math.min(t, tr.hang), pts = [], i, q, was = null, sun = tr.shade ? [-tr.shade[0], 1, -tr.shade[1]] : null;
    if (past) {
      ctx.lineJoin = ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,232,176,0.62)'; ctx.lineWidth = 1.3;
      ctx.beginPath();
      tr.samples.forEach(function (p) { var q = FL.project(cam, p.x, p.y, p.z); if (q) { if (was) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); } was = q; });
      ctx.stroke();
      q = FL.project(cam, tr.rest.x, tr.rest.y + 0.03, tr.rest.z);
      if (q) { ctx.fillStyle = '#fff3d6'; ctx.strokeStyle = 'rgba(20,34,26,0.5)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(q.x, q.y, clamp(0.0233 * q.s, 2.2, 5), 0, TAU); ctx.fill(); ctx.stroke(); }
      return;
    }
    for (i = 0; i < tr.samples.length && tr.samples[i].t <= end; i++) pts.push(tr.samples[i]);
    if (t > 0 && t < tr.hang) pts.push(tr.at(t));
    if (sun) { var l = Math.hypot(sun[0], 1, sun[2]); sun = [sun[0] / l, 1 / l, sun[2] / l]; }
    ctx.lineJoin = ctx.lineCap = 'round';
    var scr = pts.map(function (p) { var q = FL.project(cam, p.x, p.y, p.z); if (q) q.w = clamp(110 / Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z), 1.7, 3.2); return q; });
    [['rgba(255,86,38,0.16)', 2.3], ['rgba(255,96,44,0.95)', 1], ['rgba(255,226,204,0.9)', 0.34]].forEach(function (pass) {
      ctx.strokeStyle = pass[0];
      for (was = null, i = 0; i < scr.length; i++) {
        q = scr[i];
        if (q && was) { ctx.lineWidth = (q.w + was.w) / 2 * pass[1]; ctx.beginPath(); ctx.moveTo(was.x, was.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
        was = q;
      }
      ctx.lineCap = 'butt';
    });
    ctx.lineCap = 'round';
    if (t >= tr.hang) {
      var L = FL.project(cam, tr.land.x, tr.gy(tr.land.x, tr.land.z), tr.land.z), now = tr.at(t), age = t - tr.hang;
      if (L) {   // a ring that opens as it lands
        var rr = lerp(0.3, 1.1, smooth(0, 0.35, age)) * L.s;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(L.x, L.y, Math.max(4, rr), Math.max(2, rr * Math.max(0.26, -cam.sp)), 0, 0, TAU); ctx.stroke();
      }
      var n = clamp(Math.round(apart(now, tr.land) / 1.5), 1, 30), run = [];
      for (i = 0; i <= n; i++) { var x = lerp(tr.land.x, now.x, i / n), z = lerp(tr.land.z, now.z, i / n); q = FL.project(cam, x, tr.gy(x, z) + 0.02, z); if (q) run.push(q); }
      if (run.length > 1) {
        ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); run.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    var p = tr.at(t);
    drawBall(ctx, cam, p.x, p.y + 0.0233, p.z, { gy: tr.gy, sun: sun, min: tr.big || 2.7 });
  }
  // pacer(top) → { k, fine, poor, begin(), took(ms) }: how sharply to draw moving pictures so they stay
  // smooth. Told how long each frame took (from begin, as a run of them starts), it draws with fewer dots (k, up to `top` a pixel) and thinner trees
  // (fine) when they come late, and more again when there's time to spare. poor: even the least is too
  // slow to move, so the page shows still pictures. A phone saving its battery shows 30 a second however
  // little there is to draw; when less doesn't come any faster, it goes back up and stays there.
  function pacer(top) {
    var q = 0.6, avg = 0, n = 0, idle = 0, before = 0, wasted = 0, capped = false, wait = 3, me = { poor: false };
    function set() { me.k = top * lerp(0.5, 1, q); me.fine = lerp(0.5, 1, q); n = 0; wait = 2; }   // the first pictures of a run, or a new size, are always slow
    me.begin = function () { n = 0; wait = 3; return me; };
    me.took = function (ms) {
      if (wait) { wait--; return me; }
      if (!(ms > 0) || ms > 1500) return me;   // the page was away
      avg = n ? avg + (ms - avg) * 0.18 : ms;
      if (++n < 8) return me;
      if (avg > (capped ? 45 : 27)) {
        if (before && avg > before * 0.9 && ++wasted >= 2 && avg < 45) { capped = true; q = 0.8; before = 0; set(); return me; }
        idle = 0;
        if (q > 0) { before = avg; q = Math.max(0, q - (avg > 60 ? 0.6 : 0.2)); set(); }
        else if (avg > 75 && n > 14) me.poor = true;
      } else if (avg < 19.5 && q < 1 && ++idle > 50) { idle = 0; before = 0; q = Math.min(1, q + 0.1); set(); }
      return me;
    };
    set();
    return me;
  }
  // The spot on the real ground under a point on the picture, or null (the sky, or too far off).
  function pick(cam, yAt, sx, sy, far) {
    var X = (sx - cam.w / 2) / cam.F, Y = -(sy - cam.h / 2) / cam.F, fz = cam.cp - Y * cam.sp, dx = cam.sy * fz + cam.cy * X, dy = cam.sp + Y * cam.cp, dz = cam.cy * fz - cam.sy * X, l = Math.hypot(dx, dz) || 1e-6, t = 0, was = 0, d = 1;
    for (; d < far; d *= 1.02, d += 0.2) {
      was = t; t = d / l;
      if (cam.y + dy * t <= yAt(cam.x + dx * t, cam.z + dz * t)) {
        for (var i = 0; i < 20; i++) { var m = (was + t) / 2; if (cam.y + dy * m <= yAt(cam.x + dx * m, cam.z + dz * m)) t = m; else was = m; }
        return { x: cam.x + dx * t, z: cam.z + dz * t };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Drawing it (WebGL 2)
  // ---------------------------------------------------------------------------
  var HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  // GolfFlight's camera: a point lands on the picture where GolfFlight.project puts it.
  var GL_CAM = `
uniform vec3 uCam;
uniform vec4 uRot;    // the cosine and sine of its yaw, then of its pitch
uniform vec4 uProj;
vec4 project(vec3 w) {
  vec3 r = w - uCam;
  float X = r.x * uRot.x - r.z * uRot.y, Z1 = r.x * uRot.y + r.z * uRot.x;
  float Y = r.y * uRot.z - Z1 * uRot.w, Z = r.y * uRot.w + Z1 * uRot.z;
  return vec4(X * uProj.x, Y * uProj.y, Z * uProj.z + uProj.w, Z);
}
`;
  // The sun, the sky's own light, the haze of distance, and the picture's exposure.
  var GL_AIR = `
uniform vec3 uEye;     // the camera, for the light
uniform vec3 uSun;     // toward the sun
uniform vec3 uSunC;    // its light
uniform vec3 uSkyC;    // the sky's light, from above
uniform vec4 uAir;     // haze (per yd, close by), how cloudy (0-1), and where the clouds are
uniform float uSee;    // haze far off (per yd)
uniform sampler2D uNoise;
vec3 air(vec3 d) {
  float y = clamp(d.y, 0.0, 1.0), s = max(dot(d, uSun), 0.0);
  vec3 c = mix(vec3(0.46, 0.66, 0.93), vec3(0.065, 0.185, 0.52), pow(y, 0.46));
  c = mix(c, vec3(0.76, 0.85, 0.94), exp(-y * 12.0) * 0.74);
  return c + vec3(1.0, 0.87, 0.68) * (0.09 * pow(s, 5.0) + 0.30 * pow(s, 60.0));
}
vec3 hazed(vec3 c, vec3 w) {
  vec3 v = w - uEye;
  float d = length(v), f = 1.0 - exp(-uAir.x * 1500.0 * (1.0 - exp(-d / 1500.0)) - d * uSee);
  return mix(c, air(normalize(vec3(v.x, max(v.y, 0.0) + 0.03 * d, v.z))), f);
}
// how much of the sun gets through the clouds drifting over the course to a spot on it
float passing(vec2 p) { vec2 q = p * 0.00062 + uAir.zw * 1.3; return 1.0 - 0.95 * uAir.y * smoothstep(0.49, 0.63, texture(uNoise, q).r * 0.72 + texture(uNoise, q * 3.7 + 0.2).g * 0.28); }
vec3 tone(vec3 c) {
  c *= 0.68;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(0.4545));
}
`;
  // The sky's clouds.
  var GL_SKY = `
vec4 clouds(vec3 d) {
  if (d.y < 0.012) return vec4(0.0);
  vec2 p = d.xz / (d.y + 0.14) * 0.62 + uAir.zw, q = p + normalize(uSun.xz) * 0.10;
  float hi = texture(uNoise, p * 0.83 + 0.13).g * 0.62 + texture(uNoise, p * 1.7 + 0.7).b * 0.38;
  float a = texture(uNoise, p * 0.12).r * 0.58 + texture(uNoise, p * 0.33 + 0.31).g * 0.24, b = texture(uNoise, q * 0.12).r * 0.58 + texture(uNoise, q * 0.33 + 0.31).g * 0.24;
  float n = a + hi * 0.18, e = 1.0 - uAir.y, k = smoothstep(e, e + 0.13, n), lit = clamp(0.78 + (a - b) * 3.4 + (hi - 0.5) * 0.55 - (n - e) * 0.9, 0.0, 1.0);
  return vec4(mix(vec3(0.60, 0.66, 0.75), vec3(1.55, 1.48, 1.38), lit), k * smoothstep(0.012, 0.13, d.y) * 0.95);
}
vec3 sky(vec3 d) { vec4 c = clouds(d); return mix(air(d), c.rgb, c.a); }
`;
  // The country past the course: woods and clearings, rock and snow by its height and slope, and a
  // town's streets and roofs. p: where (yds), high: metres above the sea, px: yds a pixel covers there.
  var GL_LAND = `
uniform vec4 uLandC;       // how high the woods stop and the snow starts (m), how much is town, and how dry (0-1)
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 town(vec2 p, float px, vec3 yard) {
  vec2 q = vec2(p.x * 0.985 - p.y * 0.174, p.x * 0.174 + p.y * 0.985), B = vec2(80.0, 214.0), id = floor(q / B), f = q - id * B;
  float u = min(f.x, B.x - f.x), v = min(f.y, B.y - f.y), side = step(B.x * 0.5, f.x), lot = floor(f.y / 9.0), h = hash(id * 13.0 + vec2(lot, side * 7.0 + 1.0)), h2 = hash(id * 7.0 + vec2(side * 5.0 + 3.0, lot + 11.0));
  float road = 1.0 - smoothstep(6.0 - px, 6.0 + px, min(u, v)), e = max(px * 0.7, 0.4), l = abs(fract(f.y / 9.0) - 0.5) * 9.0;
  float house = smoothstep(9.0 - e, 9.0 + e, u) * (1.0 - smoothstep(24.0 + 6.0 * h - e, 24.0 + 6.0 * h + e, u)) * (1.0 - 0.6 * smoothstep(4.0 - e, 4.4, l)) * smoothstep(10.0 - e, 10.0 + e, v) * step(0.06, h2);
  vec3 roof = mix(mix(vec3(0.21, 0.20, 0.20), vec3(0.50, 0.47, 0.43), h * h), vec3(0.42, 0.29, 0.22), step(0.80, h2) * 0.6);
  vec3 c = mix(mix(yard, roof, house), vec3(0.17, 0.17, 0.18), road * 0.85);
  return mix(c, mix(yard, vec3(0.29, 0.275, 0.26), 0.58), smoothstep(1.6, 6.5, px));
}
vec3 country(vec2 p, float high, float px, inout vec3 N) {
  vec2 r = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8);
  vec4 a = texture(uNoise, p * 0.00019), b = texture(uNoise, r * 0.00083 + 0.37), c = texture(uNoise, p * 0.0051 + 0.61), e = texture(uNoise, r * 0.019);
  float n1 = a.r * 0.55 + b.r * 0.45, n2 = b.b * 0.45 + c.g * 0.3 + e.b * 0.25;
  high += (n1 - 0.5) * 260.0 + (n2 - 0.5) * 140.0;
  float steep = 1.0 - N.y;
  N = normalize(N + vec3(b.b - 0.5 + 0.7 * (c.b - 0.5), 0.0, b.g - 0.5 + 0.7 * (c.r - 0.5)) * 0.42);
  vec3 wood = mix(vec3(0.020, 0.036, 0.016), vec3(0.066, 0.094, 0.036), smoothstep(0.22, 0.78, n2)), dry = mix(vec3(0.090, 0.108, 0.044), vec3(0.165, 0.152, 0.080), n2);
  vec3 col = mix(wood, dry, uLandC.w * smoothstep(0.40, 0.62, n1 * 0.6 + b.g * 0.4));
  if (uLandC.z > 0.0) {
    float t = uLandC.z * smoothstep(0.36, 0.46, a.g * 0.6 + b.g * 0.4) * (1.0 - smoothstep(0.04, 0.12, steep));
    if (t > 0.0) col = mix(col, town(p, px, col * 1.35), t);
  }
  col = mix(col, mix(vec3(0.19, 0.17, 0.155), vec3(0.32, 0.29, 0.26), n2), smoothstep(uLandC.x - 160.0, uLandC.x + 190.0, high + steep * 520.0));
  float snow = smoothstep(uLandC.y - 130.0, uLandC.y + 260.0, high + N.z * 420.0 - steep * 380.0);
  return mix(col, vec3(0.80, 0.84, 0.90), snow * smoothstep(0.30, 0.52, n2 * 0.6 + snow * 0.55));
}
// the shadows of the clouds, drifting over it
float shaded(vec2 p) { return 1.0 - 0.5 * smoothstep(0.50, 0.68, texture(uNoise, p * 0.00007 + uAir.zw * 0.3).r * 0.75 + texture(uNoise, p * 0.00031).g * 0.25); }
`;
  // The real hills round the course (js/courses/COURSE-sky.js): in each direction, how high the
  // skyline stands, and the land below it, row by row, how it faces and how far off it is.
  var GL_RING = `
uniform sampler2D uTop;    // the skyline from the perch (degrees), then from the ground, and how far off it is (m)
uniform sampler2D uLand;   // the land below it: how it faces (east, north), and how far off
uniform vec4 uRing;        // the lowest row (degrees), degrees a row, how many rows, and the first direction drawn
uniform vec4 uPerch;       // the perch: yds over the maps' base, m above the sea; the nearest land (m), and ln(far / near)
float metres(float b) { return uPerch.z * exp(b * uPerch.w); }
`;
  var VS_HILLS = `
out vec3 vW, vN;
out float vHigh;
out vec2 vFar;             // how far off it is (ln of it over the nearest land's), and 1 down at the sea
void main() {
  int i = (int(uRing.w) + gl_InstanceID + (gl_VertexID & 1)) % 1440, j = gl_VertexID >> 1;
  float top = texelFetch(uTop, ivec2(i, 0), 0).r, el = min(uRing.x + float(j) * uRing.y, top), az = float(i) / 1440.0;
  vec3 L = texelFetch(uLand, ivec2(i, min(j, int(ceil((top - uRing.x) / uRing.y)))), 0).rgb;
  float m = metres(L.b), up = m * tan(radians(el)), a = az * 6.2831853;
  // the tops of its trees and houses, which are real ground's to the heights: less of them nearer,
  // where the directions drawn are only a few yards apart
  float tops = ((textureLod(uNoise, vec2(az * 190.0, el * 1.7), 0.0).b - 0.5) * 9.0 + (textureLod(uNoise, vec2(az * 610.0, el * 2.3 + 0.4), 0.0).a - 0.5) * 9.0) * clamp(m / 3500.0, 0.3, 1.0);
  vec2 nm = (L.rg * 255.0 - 128.0) / 127.0;
  vN = vec3(nm.x, sqrt(max(0.04, 1.0 - dot(nm, nm))), nm.y);
  vHigh = uPerch.y + up + m * m / 14866000.0;
  vFar = vec2(L.b * uPerch.w, 1.0 - smoothstep(1.0, 3.0, vHigh));
  vW = vec3(sin(a) * m, up + tops * smoothstep(uLandC.x + 100.0, uLandC.x - 200.0, vHigh) * smoothstep(3.0, 12.0, up + uPerch.x * 0.9144) , cos(a) * m) / 0.9144;
  vW.y += uPerch.x - 1.0 - (j == 0 ? 60.0 : 0.0);
  gl_Position = project(vW);
}
`;
  var FS_HILLS = `
in vec3 vW, vN;
in float vHigh;
in vec2 vFar;
uniform vec4 uPerch;
uniform float uLake;       // a lake's surface (yds over the base)
out vec4 oCol;
void main() {
  // the sea by the course is drawn with the ground: a slope strung from a near hill's top to the sea far
  // behind it isn't there
  if (uLake - uPerch.x + uPerch.y / 0.9144 < 2.5 && uLake > -90.0 && vFar.y > 0.002 && log(length(vW.xz) * 0.9144 / uPerch.z) - vFar.x > 0.03) discard;
  vec3 N = normalize(vN);
  float px = max(length(dFdx(vW.xz)), length(dFdy(vW.xz)));
  vec3 col = country(vW.xz, vHigh, px, N), c = col * (uSunC * max(dot(N, uSun), 0.0) * shaded(vW.xz) + uSkyC * (0.55 + 0.45 * N.y));
  if (vHigh < 0.8) { vec3 V = normalize(vW - uEye); c = mix(vec3(0.012, 0.040, 0.055), air(normalize(vec3(V.x, 0.12, V.z))), 0.55); }   // the sea
  oCol = vec4(tone(hazed(c, vW)), 1.0);
}
`;
  var VS_SKY = `
uniform vec4 uRot;
uniform vec4 uView;   // how far the picture's edges are from its middle (tangents), and which way up
out vec3 vD;
void main() {
  vec2 q = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1);
  gl_Position = vec4(q, 0.99999, 1.0);
  vec2 s = q * uView.xy;
  float Y = s.y * uRot.z + uRot.w, Z1 = -s.y * uRot.w + uRot.z;
  vD = vec3(s.x * uRot.x + Z1 * uRot.y, Y, -s.x * uRot.y + Z1 * uRot.x);
}
`;
  var FS_SKY = `
in vec3 vD;
out vec4 oCol;
void main() { oCol = vec4(tone(sky(normalize(vD))), 1.0); }
`;
  // The ground's height, from the map's grid; past its edge it eases onto the real land beyond (a
  // grid of its own), and down on a lake's surface where that's lower.
  var GL_HEIGHT = `
uniform sampler2D uH, uWideH;
uniform vec4 uMap;     // the map's corner, and one over its size
uniform vec4 uMapN;    // the grid's columns, rows and step, and 0 to draw it flat
uniform vec4 uWide;    // the land beyond: half its width, its step, how many points a side, and the lake's surface
float grid(sampler2D t, vec2 g, ivec2 n) {
  vec2 c = clamp(g, vec2(0.0), vec2(n) - 1.001), f = fract(c);
  ivec2 q = ivec2(c), r = min(q + 1, n - 1);
  return mix(mix(texelFetch(t, q, 0).r, texelFetch(t, ivec2(r.x, q.y), 0).r, f.x), mix(texelFetch(t, ivec2(q.x, r.y), 0).r, texelFetch(t, r, 0).r, f.x), f.y);
}
float height(vec2 p) {
  vec2 g = (p - uMap.xy) / uMapN.z - 0.5;
  float y = grid(uH, g, ivec2(uMapN.xy)), e = length(g - clamp(g, vec2(0.0), uMapN.xy - 1.0)) * uMapN.z;
  if (e > 0.0) {
    float w = grid(uWideH, (p + uWide.x) / uWide.y, ivec2(uWide.z)), out1 = max(abs(p.x), abs(p.y)) - uWide.x;
    y = mix(y, max(w, uWide.w), smoothstep(0.0, 60.0, e));
    if (w > uWide.w) y -= 40.0 * smoothstep(-220.0, 0.0, out1);   // under the hills that start here
  }
  return y;
}
`;
  var VS_GROUND = `
layout(location = 0) in vec2 aP;
layout(location = 1) in vec4 aT;   // a tile: its corner, its cells' size, its own size
uniform vec2 uLod;                 // the camera's height over the ground
out vec3 vW;
out float vH;                      // the ground's real height, for the shadows, even when it's drawn level
void main() {
  vec2 p = aT.xy + aP * aT.z;
  float d = length(vec3(p - uCam.xz, uLod.x)) / aT.w, k = clamp((d - 3.95) / 1.0, 0.0, 1.0);
  p -= fract(aP * 0.5) * 2.0 * aT.z * k;    // toward the coarser tiles' grid, so tiles meet without a gap
  vH = height(p);
  vW = vec3(p.x, vH * uMapN.w, p.y);
  gl_Position = project(vW);
}
`;
  // Tree shadows on the ground: a picture of every tree's shadow, slid along the sun's rays onto
  // one level (its q), one close-up round the hole and one of the whole course.
  var GL_SHADE = `
uniform sampler2D uShA, uShB;
uniform vec4 uShAm, uShAo, uShBm, uShBo;   // each picture's turn, and its middle and scale
vec2 shUV(vec4 m, vec4 o, vec2 q) { q -= o.xy; return vec2(q.x * m.x - q.y * m.y, q.x * m.y + q.y * m.x) * o.zw + 0.5; }
float sunlit(vec3 w) {
  vec2 q = w.xz - uSun.xz / uSun.y * w.y, a = shUV(uShAm, uShAo, q), b = shUV(uShBm, uShBo, q);
  float e = max(abs(a.x - 0.5), abs(a.y - 0.5)), f = max(abs(b.x - 0.5), abs(b.y - 0.5));
  float s = mix(texture(uShA, a).r, texture(uShB, b).r * smoothstep(0.5, 0.48, f), smoothstep(0.45, 0.495, e));
  return 1.0 - 0.88 * s;
}
`;
  // The rough's own colour at a spot, from the noise there.
  var GL_ROUGH = `
vec3 roughOf(vec4 n0, vec4 n1, vec4 n2, vec4 n3) {
  float big = n0.r * 0.6 + n1.g * 0.4, clump = n2.b * 0.5 + n3.b * 0.5;
  vec3 c = mix(vec3(0.046, 0.082, 0.020), vec3(0.080, 0.112, 0.031), smoothstep(0.25, 0.8, big)) * (0.50 + 1.0 * clump);
  return mix(c, vec3(0.150, 0.138, 0.062), smoothstep(0.58, 0.95, n1.r * 0.45 + n2.g * 0.55) * 0.34);
}
`;
  var FS_GROUND = `
in vec3 vW;
in float vH;
uniform vec4 uMap, uMapN, uWide;
uniform vec2 uSea;     // the maps' base above the sea (m), and the lake's surface over it (yds; far below with none)
uniform sampler2D uM1, uM2, uN, uTurf, uRough, uSand, uUnder, uRefl, uWideN;
uniform vec4 uPin;     // the pin (x, z), whether to draw its hole, and the time
uniform vec4 uLine;    // the way the hole plays there (x, z), pine country (0-1), and whether there's a mirror picture
uniform vec2 uSize;
uniform float uRoads;  // whether the paths past the fence are roads (0-1)
out vec4 oCol;
float band(float v) { float f = abs(fract(v) - 0.5) * 2.0; return smoothstep(0.42, 0.58, f) * 2.0 - 1.0; }
// what a ray off the water meets: the sky, or the hills on the skyline
vec3 heavens(vec3 R) {
  vec3 c = sky(R);
  float az = atan(R.x, R.z) / 6.2831853, el = degrees(asin(clamp(R.y, -1.0, 1.0)));
  az = az < 0.0 ? az + 1.0 : az;
  float u = az * 1440.0, f = fract(u);
  int i = int(floor(u));
  vec3 T = mix(texelFetch(uTop, ivec2(i % 1440, 0), 0).rgb, texelFetch(uTop, ivec2((i + 1) % 1440, 0), 0).rgb, f);
  float in1 = smoothstep(0.25, -0.25, el - T.g);
  if (in1 <= 0.0) return c;
  float e = min(el + T.r - T.g, T.r);
  vec3 L = textureLod(uLand, vec2(az + 0.5 / 1440.0, clamp((e - uRing.x) / uRing.y + 0.5, 0.5, uRing.z - 0.5) / uRing.z), 0.0).rgb;
  float m = metres(L.b);
  vec2 nm = (L.rg * 255.0 - 128.0) / 127.0, q = normalize(R.xz) * m / 0.9144;
  vec3 N = normalize(vec3(nm.x, sqrt(max(0.04, 1.0 - dot(nm, nm))), nm.y)), col = country(q, uPerch.y + m * tan(radians(e)), 14.0, N);
  col *= uSunC * max(dot(N, uSun), 0.0) + uSkyC * (0.55 + 0.45 * N.y);
  return mix(c, hazed(col, uEye + vec3(q.x, 0.0, q.y)), in1);
}
void main() {
  vec2 p = vW.xz, g = (p - uMap.xy), uv = g * uMap.zw, size = 1.0 / uMap.zw;
  vec4 a = texture(uM1, uv) * 16.0 - 8.0314, b = texture(uM2, uv) * vec4(16.0, 16.0, 1.0, 16.0) - vec4(8.0314, 8.0314, 0.0, 8.0314);
  float beyond = length(g - clamp(g, vec2(0.0), size)), px = max(length(dFdx(p)), length(dFdy(p)));
  vec4 wd = vec4(0.0);
  if (beyond > 0.0) {
    wd = texture(uWideN, ((p + uWide.x) / uWide.y + 0.5) / uWide.z);
    a = vec4(-8.0, -8.0, -8.0, mix(a.w, wd.b * 16.0 - 8.0314, smoothstep(0.0, 25.0, beyond))); b = vec4(-8.0, -8.0, 0.5, -8.0);
    if (a.w < -0.5 && max(abs(p.x), abs(p.y)) > uWide.x) discard;   // past it all but the lake: the hills' own drawing
  }
  vec4 n0 = texture(uNoise, p * 0.0071), n1 = texture(uNoise, p * 0.031 + 0.31), n2 = texture(uNoise, p * 0.137), n3 = texture(uNoise, vec2(p.x * 0.83 - p.y * 0.56, p.x * 0.56 + p.y * 0.83) * 0.089 + 0.17);
  vec4 n4 = texture(uNoise, p * 1.13 + 0.43);
  float wob = (n2.g - 0.5) * 0.45 + (n3.b - 0.5) * 0.3;
  vec3 V = normalize(uEye - vW), L = uSun;
  vec2 nm = (texture(uN, uv).rg * 255.0 - 128.0) / 127.0;
  if (beyond > 0.0) nm = mix(nm, (wd.rg * 255.0 - 128.0) / 127.0, smoothstep(0.0, 60.0, beyond));
  vec3 N = normalize(vec3(nm.x, sqrt(max(0.05, 1.0 - dot(nm, nm))), nm.y));
  float lit = sunlit(vec3(p.x, vH, p.y)), near = 1.0 - smoothstep(0.012, 0.07, px);

  // water: ripples, the sky and the trees in it, and the bottom showing by the edge
  float we = a.w + (n2.g - 0.5) * 0.35 + (n3.b - 0.5) * 0.16, ww = max(fwidth(we), 0.02), wet = smoothstep(-ww, ww, we);
  vec3 water = vec3(0.0);
  if (wet > 0.0) {
    float dist = length(uEye - vW), t = uPin.w;
    vec2 r1 = texture(uNoise, p * 0.021 + t * vec2(0.006, 0.004)).rg - 0.5, r2 = texture(uNoise, p * 0.093 - t * vec2(0.012, 0.009)).gb - 0.5, r3 = texture(uNoise, p * 0.37 + t * vec2(-0.02, 0.017)).br - 0.5;
    float calm = 1.0 / (1.0 + dist * 0.004 + px * 5.0);
    vec3 W = normalize(vec3((r1 * 0.07 + r2 * 0.09 + r3 * 0.05 * near).x * calm, 1.0, (r1 * 0.07 + r2 * 0.09 + r3 * 0.05 * near).y * calm));
    vec3 R = reflect(-V, W);
    R.y = abs(R.y) + 0.004;
    R = normalize(R);
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(V, W), 0.0), 5.0);
    vec3 up = heavens(R);
    if (uLine.w > 0.5) { vec4 m = texture(uRefl, gl_FragCoord.xy / uSize + W.xz * vec2(0.55, 0.9) * (0.25 + 0.75 * near)); up = mix(up, m.rgb, m.a); }
    float deep = smoothstep(0.0, 7.5, we);
    vec3 body = mix(uLine.z > 0.5 ? vec3(0.050, 0.120, 0.115) : vec3(0.045, 0.062, 0.040), uLine.z > 0.5 ? vec3(0.006, 0.036, 0.062) : vec3(0.008, 0.024, 0.027), deep);
    if (uMapN.w < 0.5 && uLine.z < 0.5) body = mix(vec3(0.030, 0.068, 0.062), vec3(0.010, 0.042, 0.056), deep);   // (on a map it has to read as water)
    body *= uSunC * 0.28 + uSkyC;
    float gl = pow(max(dot(R, L), 0.0), 500.0) * 14.0 + pow(max(dot(R, L), 0.0), 60.0) * 0.35;
    water = mix(body, up, F) + uSunC * gl * lit * 0.3;
  }
  if (wet > 0.999) { oCol = vec4(tone(hazed(water, vW)), 1.0); return; }

  // the grass: rough, fairway, collar, green, and the tees
  vec3 tr = mix(texture(uRough, p / 2.1).rgb, texture(uRough, vec2(p.x * 0.788 - p.y * 0.616, p.x * 0.616 + p.y * 0.788) / 3.3).rgb, 0.40) * 2.0, tt = mix(texture(uTurf, p / 1.15).rgb, texture(uTurf, vec2(p.x * 0.788 - p.y * 0.616, p.x * 0.616 + p.y * 0.788) / 1.9).rgb, 0.40) * 2.0;
  float blade = tr.g - 1.0, big = n0.r * 0.6 + n1.g * 0.4, clump = n2.b * 0.5 + n3.b * 0.5, fine = n2.a * 0.25 + n3.a * 0.25 + n4.b * 0.5;
  float det = 1.0 - 0.72 * smoothstep(0.012, 0.055, px);
  tr = mix(vec3(1.0), pow(tr, vec3(1.35)), det); tt = pow(tt, vec3(1.5));
  vec3 rough = roughOf(n0, n1, n2, n3) * mix(vec3(1.0), tr, 0.95);
  float fd = a.r + wob * 0.5 + blade * 0.22 * near, fw = max(fwidth(a.r) * 0.8, 0.10), first = smoothstep(-3.0 - fw, -2.6 + fw, fd);
  vec3 cut = mix(vec3(0.062, 0.115, 0.026), vec3(0.080, 0.132, 0.034), big) * (0.74 + 0.52 * clump) * mix(vec3(1.0), tr, 0.7);
  vec3 fair = mix(vec3(0.084, 0.150, 0.034), vec3(0.100, 0.165, 0.042), n1.b * 0.5 + n0.g * 0.5) * (0.84 + 0.32 * fine) * (0.94 + 0.12 * n2.r) * mix(vec3(1.0), tt, 0.95);
  float stripe = (b.z - 0.5) * 2.0;
  fair *= 1.0 + 0.15 * stripe;
  vec3 col = mix(rough, cut, first);
  col = mix(col, fair, smoothstep(-fw, fw, fd));
  float across = dot(p, vec2(uLine.y, -uLine.x)), along = dot(p, uLine.xy);
  float te = b.x + wob * 0.2 + blade * 0.15 * near, tw = max(fwidth(b.x), 0.06);
  vec3 tee = fair / (1.0 + 0.15 * stripe) * (1.04 + 0.075 * band(across / 3.6));
  col = mix(col, tee, smoothstep(-tw, tw, te));
  float ge = a.g + wob * 0.12, gw = max(fwidth(a.g) * 0.8, 0.045);
  vec3 collar = mix(vec3(0.074, 0.134, 0.032), vec3(0.090, 0.150, 0.040), n1.b) * (0.86 + 0.28 * fine) * mix(vec3(1.0), tt, 0.95);
  vec3 green = mix(vec3(0.116, 0.194, 0.055), vec3(0.130, 0.208, 0.064), n1.r) * (0.93 + 0.14 * fine) * mix(vec3(1.0), tt, 0.5) * (1.0 + 0.05 * band(across / 3.4));
  col = mix(col, collar, smoothstep(-2.3 - gw, -2.3 + gw, ge + blade * 0.12 * near));
  float onGreen = smoothstep(-gw, gw, ge);
  col = mix(col, green, onGreen);
  float mownArea = max(max(smoothstep(-fw, fw, fd), smoothstep(-tw, tw, te)), smoothstep(-2.3 - gw, -2.3 + gw, ge));
  // a marsh's reeds: tawny over green, in thick clumps
  float reed = smoothstep(0.70, 0.79, b.z + wob * 0.12) * (1.0 - smoothstep(-4.6, -4.0, a.r));
  if (reed > 0.0) {
    vec3 reeds = mix(vec3(0.066, 0.084, 0.026), vec3(0.176, 0.146, 0.066), smoothstep(0.28, 0.72, n1.g * 0.45 + n2.r * 0.55)) * (0.46 + 1.0 * clump) * mix(vec3(1.0), tr, 0.95);
    col = mix(col, reeds, reed); mownArea = max(mownArea, reed);
  }

  // under the trees and out past the boundary: needles, bark and bare earth
  float under = texture(uUnder, uv).r;
  if (beyond > 0.0) under = 0.55;
  vec3 duff = mix(uLine.z > 0.5 ? vec3(0.17, 0.115, 0.065) : vec3(0.088, 0.079, 0.042), vec3(0.060, 0.072, 0.030), smoothstep(0.35, 0.7, n2.g)) * (0.6 + 0.8 * clump) * mix(vec3(1.0), tr, 0.7);
  float bare = smoothstep(0.35, 0.95, under * 0.95 + ((n2.b - 0.5) * 0.9 + (n1.a - 0.5) * 0.3) * smoothstep(0.05, 0.4, under)) * (1.0 - mownArea);
  float ob = smoothstep(0.5, -2.5, b.w + wob);
  bare = max(bare, ob * (1.0 - mownArea) * smoothstep(0.35, 0.75, n1.g * 0.5 + n2.r * 0.5 + under * 0.3) * 0.8);
  col = mix(col, duff, bare * 0.85);
  if (beyond > 0.0) {   // and into the country beyond
    float k = smoothstep(20.0, 150.0, beyond);
    vec3 M = N;
    col = mix(col, country(p, uSea.x + vH * 0.9144, px, M), k);
    N = normalize(mix(N, M, k));
    under *= 1.0 - k;
    lit *= mix(passing(p), shaded(p), k);
  } else lit *= passing(p);

  float ao = 1.0 - 0.42 * under * (beyond > 0.0 ? 0.5 : 1.0);
  // cart paths
  float pe = b.y - 0.15 + (n3.b - 0.5) * 0.10, pw = max(fwidth(pe) * 0.7, 0.03), onPath = smoothstep(-pw, pw, pe) * (1.0 - onGreen);
  vec3 path = vec3(0.245, 0.235, 0.215) * (0.78 + 0.36 * n2.r) * (0.93 + 0.14 * texture(uSand, p / 0.9).r);
  path = mix(path, vec3(0.098, 0.100, 0.106) * (0.82 + 0.34 * n2.r), uRoads * (1.0 - smoothstep(-0.4, 0.4, b.w)));
  col = mix(col, path, onPath);

  // sand: the face under the lip, the lip's own shadow, and the rake's lines
  float se = a.b + (n2.g - 0.5) * 0.24 + (n3.b - 0.5) * 0.10 - blade * 0.07 * near, sw = max(fwidth(a.b) * 0.8, 0.035), onSand = smoothstep(-sw, sw, se);
  if (onSand > 0.0) {
    vec4 st = texture(uSand, p / 0.55), s2 = texture(uSand, p / 2.9);
    vec3 sand = mix(vec3(0.53, 0.45, 0.33), vec3(0.60, 0.53, 0.41), n1.b) * (0.86 + 0.28 * st.r) * (0.94 + 0.12 * s2.a);
    float rake = sin(a.b * 19.0 + n2.r * 5.0) * (1.0 - smoothstep(0.02, 0.09, px));
    sand *= 1.0 + 0.055 * rake;
    vec2 bump = (vec2(st.a, texture(uSand, p / 0.55 + 0.013).a) - 0.5) * 0.16 * near + (vec2(s2.a, texture(uSand, p / 2.9 + 0.02).a) - 0.5) * 0.22;
    N = normalize(N + vec3(bump.x, 0.0, bump.y) * onSand);
    float past = texture(uM1, uv + L.xz * 0.95 * uMap.zw).b * 16.0 - 8.0314;   // is the lip between here and the sun?
    float lip = smoothstep(0.12, -0.35, past) * step(0.0, 7.0 - beyond);
    lit *= 1.0 - 0.72 * lip * onSand * smoothstep(-0.05, 0.1, se);
    ao = mix(ao, ao * (1.0 - 0.42 * exp(-max(se, 0.0) * 3.2)), onSand);
    col = mix(col, sand, onSand);
  }
  // the grass round a bunker's edge stands proud and catches a dark line
  col *= 1.0 - 0.38 * smoothstep(-0.42, -0.02, se) * (1.0 - onSand);
  // wet earth at the water's edge
  col = mix(col, vec3(0.055, 0.048, 0.030), smoothstep(-0.62, -0.12, we) * 0.7 * (1.0 - onSand * 0.6));

  // the hole
  if (uPin.z > 0.5) {
    float r = length(p - uPin.xy), rw = max(fwidth(r), 0.002);
    col = mix(col, vec3(0.82), smoothstep(rw, -rw, r - 0.064) * 0.9);
    float hole = smoothstep(rw, -rw, r - 0.059);
    col = mix(col, vec3(0.012), hole);
    lit *= 1.0 - hole;
  }

  float nl = max(dot(N, L), 0.0), back = pow(max(dot(-V, L), 0.0), 3.0);
  vec3 light = uSunC * nl * lit + uSkyC * (0.55 + 0.45 * N.y) * ao;
  // sunlight through the blades, looking toward the sun, and the fresh cut's sheen
  float grass = (1.0 - onSand) * (1.0 - onPath);
  vec3 c = col * light + col * uSunC * lit * grass * back * vec3(0.55, 0.6, 0.25);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  c += uSkyC * grass * fres * vec3(0.045, 0.055, 0.04) * (0.4 + 0.6 * lit);
  if (wet > 0.0) c = mix(c, water, wet);
  oCol = vec4(tone(hazed(c, vW)), 1.0);
}
`;
  // Long grass in the rough, close up: a card of blades each, standing where Scene.tufts puts it, in the
  // rough's own colour there.
  var VS_TUFT = `
layout(location = 0) in vec4 aT;   // where it stands, and how tall
uniform vec3 uRight;
uniform vec4 uMap;
uniform sampler2D uN;
uniform float uTime;
out vec2 vUV;
out vec3 vW, vC;
out vec3 vL;                       // the sun on it, the sky's light, and how far up the blade
out float vNear;                   // how much of its own shape shows: far off it's the ground's colour
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 p = aT.xz, q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float r1 = rnd(p * 37.0), r2 = rnd(p * 91.0 + 5.0), k = floor(r1 * 4.0);
  vUV = (vec2(mod(k, 2.0), floor(k / 2.0)) + 0.01 + 0.98 * vec2(r2 > 0.5 ? q.x : 1.0 - q.x, q.y)) * 0.5;
  float sway = sin(uTime * 1.9 + p.x * 0.6 + p.y * 0.4) * 0.10 + sin(uTime * 3.7 + p.x * 1.9) * 0.05;
  vec3 w = aT.xyz + uRight * (q.x - 0.5) * (0.15 + 0.7 * aT.w);
  w += vec3(0.86, 0.0, 0.5) * sway * aT.w * q.y + vec3(0.0, aT.w * q.y, 0.0);
  vec4 n0 = textureLod(uNoise, p * 0.0071, 0.0), n1 = textureLod(uNoise, p * 0.031 + 0.31, 0.0), n2 = textureLod(uNoise, p * 0.137, 0.0), n3 = textureLod(uNoise, vec2(p.x * 0.83 - p.y * 0.56, p.x * 0.56 + p.y * 0.83) * 0.089 + 0.17, 0.0);
  vC = roughOf(n0, n1, n2, n3) * (0.86 + 0.34 * r2);
  if (aT.w > 0.2) vC = mix(vec3(0.080, 0.092, 0.030), vec3(0.200, 0.166, 0.076), r2 * 0.6 + n2.r * 0.4) * (0.7 + 0.6 * n2.b);   // reeds
  vec2 nm = (texture(uN, (p - uMap.xy) * uMap.zw).rg * 255.0 - 128.0) / 127.0;
  vec3 N = vec3(nm.x, sqrt(max(0.05, 1.0 - dot(nm, nm))), nm.y);
  vL = vec3(max(dot(N, uSun), 0.0) * sunlit(aT.xyz) * passing(p), 0.55 + 0.45 * N.y, q.y);
  vNear = 1.0 - smoothstep(6.5, 12.5, distance(aT.xyz, uCam));
  vW = w;
  gl_Position = project(w);
}
`;
  var FS_TUFT = `
in vec2 vUV;
in vec3 vW, vC, vL;
in float vNear;
uniform sampler2D uTuft;
out vec4 oCol;
void main() {
  vec4 t = texture(uTuft, vUV);
  float al = clamp((t.a - 0.5) / max(fwidth(t.a), 0.06) + 0.5, 0.0, 1.0);
  if (al < 0.05) discard;
  vec3 V = normalize(uEye - vW), c = vC * mix(vec3(1.0), t.rgb * 2.0 * mix(0.74, 1.2, vL.z), vNear);
  c = c * (uSunC * vL.x + uSkyC * vL.y * mix(1.0, mix(0.7, 1.0, vL.z), vNear)) + c * uSunC * vL.x * pow(max(dot(-V, uSun), 0.0), 3.0) * vec3(0.55, 0.6, 0.25);
  oCol = vec4(tone(hazed(c, vW)), al);
}
`;
  // The trees' leaves: each card turned to face the picture, thinning out with distance.
  var GL_TREE = `
layout(location = 0) in vec4 aA;   // where a spray is on the tree, and its size
layout(location = 1) in vec4 aB;   // the way it faces, and how open it is to the sky
layout(location = 2) in vec4 aC;   // its turn, which spray, its tint, and when it's left out as trees thin
layout(location = 3) in vec4 aI;   // the tree: where it stands, and its height
layout(location = 4) in vec4 aJ;   // its spread, its turn, its tint, and how many of its sprays to draw (0-1)
uniform vec4 uTree;                // the crown's middle, half its height, the time, how it stands from the ground's flatness
vec3 spun(vec3 v) { float c = cos(aJ.y), s = sin(aJ.y); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
vec2 corner() { int i = gl_VertexID & 3; return vec2(i == 1 || i == 2 ? 1.0 : -1.0, i >= 2 ? 1.0 : -1.0); }
float grown() { return aA.w * aJ.x * smoothstep(aC.w, aC.w + 0.08, aJ.w * 1.08) / sqrt(max(aJ.w, 0.05)); }
vec2 turned(vec2 q) { float c = cos(aC.x), s = sin(aC.x); return vec2(q.x * c - q.y * s, q.x * s + q.y * c); }
vec2 leafUV(vec2 q) { float k = floor(aC.y + 0.5); return (vec2(mod(k, 2.0), floor(k / 2.0)) + 0.5 + q * 0.49) * 0.5; }
`;
  var VS_LEAF = `
uniform vec3 uRight, uUp, uSunL;
uniform vec2 uMirror;              // drawn upside down below this height, for the water's mirror
out vec2 vUV;
out vec3 vW, vN;
out vec4 vK;                       // open, tint, sunlight that gets to it, tree's tint
void main() {
  vec3 l = spun(aA.xyz), w = aI.xyz + vec3(l.x * aJ.x, l.y * aI.w, l.z * aJ.x);
  float sway = sin(uTree.z * 1.3 + aI.x * 0.7 + aI.z * 0.5 + l.y * 3.0) * 0.012 * l.y * aJ.x;
  w.xz += vec2(sway, sway * 0.6);
  vec2 q = corner(), r = turned(q) * grown();
  w += uRight * r.x + uUp * r.y;
  vUV = leafUV(q);
  vN = spun(aB.xyz);
  // how much of the crown the sun's light passes through to get here
  vec3 e = vec3(1.0, uTree.y * 1.12, 1.0), o = (l - vec3(0.0, uTree.x, 0.0)) / e, d = normalize(vec3(uSunL.x / aJ.x, uSunL.y / aI.w, uSunL.z / aJ.x)) / e;
  float A = dot(d, d), B = dot(o, d), C = dot(o, o) - 1.0, disc = B * B - A * C, path = disc > 0.0 ? max(0.0, (-B + sqrt(disc)) / A) : 0.0;
  vK = vec4(aB.w, aC.z, exp(-path * 1.9), aJ.z);
  if (uMirror.x > 0.5) w.y = 2.0 * uMirror.y - w.y;
  vW = w;
  gl_Position = project(w);
}
`;
  var FS_LEAF = `
in vec2 vUV;
in vec3 vW, vN;
in vec4 vK;
uniform sampler2D uLeaf;
uniform vec3 uLeafC, uLeafD;
uniform vec2 uCut;       // solid edges (the mirror) or ones that blend by coverage
out vec4 oCol;
void main() {
  vec4 t = texture(uLeaf, vUV);
  float al = clamp((t.a - 0.5) / max(fwidth(t.a), 0.06) + 0.5, 0.0, 1.0) * smoothstep(1.5, 7.0, distance(uEye, vW));   // (a camera right by a tree sees through it)
  if (al < 0.05) discard;
  vec3 V = normalize(uEye - vW), N = normalize(vN);
  float tint = vK.y * 0.5 + vK.w * 0.6;
  vec3 alb = mix(uLeafD, uLeafC, clamp(0.5 + tint * 0.6, 0.0, 1.0)) * t.rgb * 2.0 * (0.9 + 0.2 * tint);
  float nl = dot(N, uSun), wrap = clamp((nl + 0.32) / 1.32, 0.0, 1.0);
  float lit = passing(vW.xz), sun = wrap * mix(0.16, 1.0, vK.z) * lit, through = pow(max(dot(-V, uSun), 0.0), 4.0) * vK.z * lit;
  vec3 c = alb * (uSunC * sun + uSkyC * (0.42 + 0.58 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0)) * vK.x * 0.95 + uSunC * vec3(0.05, 0.06, 0.02) * vK.x);
  c += alb * uSunC * vec3(0.9, 1.0, 0.35) * through * 0.5;
  oCol = vec4(tone(hazed(c, vW)), al);
}
`;
  var VS_WOOD = `
layout(location = 0) in vec3 aP;
layout(location = 1) in vec3 aN;
layout(location = 2) in vec2 aU;
layout(location = 3) in vec4 aI;
layout(location = 4) in vec4 aJ;
uniform vec2 uMirror;
out vec3 vW, vN;
out vec3 vU;
void main() {
  float c = cos(aJ.y), s = sin(aJ.y);
  vec3 l = vec3(aP.x * c + aP.z * s, aP.y, aP.z * c - aP.x * s);
  vN = vec3(aN.x * c + aN.z * s, aN.y, aN.z * c - aN.x * s);
  vec3 w = aI.xyz + vec3(l.x * aJ.x, l.y * aI.w, l.z * aJ.x);
  vU = vec3(aU.y, aP.y * aI.w, aP.y);
  if (uMirror.x > 0.5) w.y = 2.0 * uMirror.y - w.y;
  vW = w;
  gl_Position = project(w);
}
`;
  var FS_WOOD = `
in vec3 vW, vN, vU;
uniform vec3 uBark;
uniform vec4 uTree;
out vec4 oCol;
void main() {
  vec3 N = normalize(vN);
  float n = texture(uNoise, vec2(vU.x * 0.7, vU.y * 0.035)).b, m = texture(uNoise, vec2(vU.x * 2.1, vU.y * 0.13)).a;
  vec3 c = uBark * (0.45 + 0.75 * n) * (0.75 + 0.5 * m);
  float in1 = smoothstep(uTree.x - uTree.y * 1.1, uTree.x - uTree.y * 0.3, vU.z);   // up in the crown it's in shade
  float sun = max(dot(N, uSun), 0.0) * mix(0.75, 0.1, in1) * passing(vW.xz);
  c *= uSunC * sun + uSkyC * (0.5 + 0.3 * N.y) * mix(0.9, 0.35, in1);
  oCol = vec4(tone(hazed(c, vW)), smoothstep(1.2, 5.0, distance(uEye, vW)));
}
`;
  // The trees' shadows, drawn from the sun onto one level.
  var VS_SHADOW = `
uniform vec3 uSunL, uSunR, uSunU;
uniform vec4 uShM, uShO;
out vec2 vUV;
void main() {
  vec3 l = spun(aA.xyz), w = aI.xyz + vec3(l.x * aJ.x, l.y * aI.w, l.z * aJ.x);
  vec2 q = corner(), r = turned(q) * grown();
  w += uSunR * r.x + uSunU * r.y;
  vUV = leafUV(q);
  vec2 g = w.xz - uSunL.xz / uSunL.y * w.y - uShO.xy;
  gl_Position = vec4(vec2(g.x * uShM.x - g.y * uShM.y, g.x * uShM.y + g.y * uShM.x) * uShO.zw * 2.0, 0.0, 1.0);
}
`;
  var FS_SHADOW = `
in vec2 vUV;
uniform sampler2D uLeaf;
out vec4 oCol;
void main() { float a = texture(uLeaf, vUV).a; if (a < 0.02) discard; oCol = vec4(a * 0.9); }
`;
  var VS_POST = `
layout(location = 0) in vec3 aP;
layout(location = 3) in vec4 aI;
layout(location = 4) in vec4 aJ;
uniform vec3 uSunL;
uniform vec4 uShM, uShO;
void main() {
  float c = cos(aJ.y), s = sin(aJ.y);
  vec3 w = aI.xyz + vec3((aP.x * c + aP.z * s) * aJ.x, aP.y * aI.w, (aP.z * c - aP.x * s) * aJ.x);
  vec2 g = w.xz - uSunL.xz / uSunL.y * w.y - uShO.xy;
  gl_Position = vec4(vec2(g.x * uShM.x - g.y * uShM.y, g.x * uShM.y + g.y * uShM.x) * uShO.zw * 2.0, 0.0, 1.0);
}
`;
  var FS_POST = `
out vec4 oCol;
void main() { oCol = vec4(0.94); }
`;
  // Small solid things: the flag and its pole, stakes, tee markers.
  var VS_THING = `
layout(location = 0) in vec3 aP;
layout(location = 1) in vec3 aN;
layout(location = 2) in vec3 aC;
out vec3 vW, vN, vC;
void main() { vW = aP; vN = aN; vC = aC; gl_Position = project(aP); }
`;
  var FS_THING = `
in vec3 vW, vN, vC;
out vec4 oCol;
void main() {
  vec3 N = normalize(vN), V = normalize(uEye - vW);
  if (dot(N, V) < 0.0) N = -N;
  float nl = dot(N, uSun), sun = max(nl, 0.0) + max(-nl, 0.0) * 0.35;
  vec3 c = vC * (uSunC * sun * 0.9 * passing(vW.xz) + uSkyC * (0.6 + 0.4 * N.y)) + uSunC * pow(max(dot(reflect(-V, N), uSun), 0.0), 40.0) * 0.12;
  oCol = vec4(tone(hazed(c, vW)), 1.0);
}
`;

  // The shaders build side by side while the page carries on (Scene.built); each is checked the
  // first time it's used, which waits for it.
  function program(gl, vs, fs) {
    var p = gl.createProgram(), locs = {}, ok = false, sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(function (q) {
      var s = gl.createShader(q[0]);
      gl.shaderSource(s, HEAD + q[1]);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    return {
      p: p,
      u: function (n) { if (!(n in locs)) locs[n] = gl.getUniformLocation(p, n); return locs[n]; },
      use: function () {
        if (!ok && !gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader: ' + (gl.isContextLost() ? 'the graphics card was taken away' : sh.map(function (s) { return gl.getShaderInfoLog(s); }).join(' ') + gl.getProgramInfoLog(p)));
        ok = true;
        gl.useProgram(p);
      }
    };
  }

  var TILE = 32, TREES = { cypress: 3, pine: 3, oak: 3 };
  var LOOK = {   // each kind of tree's leaves (sunnier and shadier), bark, and where its crown sits
    cypress: { c: [0.074, 0.112, 0.037], d: [0.036, 0.064, 0.026], bark: [0.30, 0.26, 0.21], mid: 0.66, half: 0.34 },
    pine: { c: [0.072, 0.102, 0.040], d: [0.036, 0.062, 0.030], bark: [0.33, 0.21, 0.13], mid: 0.60, half: 0.42 },
    oak: { c: [0.082, 0.128, 0.038], d: [0.042, 0.078, 0.026], bark: [0.25, 0.21, 0.17], mid: 0.62, half: 0.38 }
  };
  function Scene() {
    var cv = document.createElement('canvas'), me = this;
    var gl = cv.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    if (gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 2 || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096) throw new Error('Not enough of WebGL 2');
    this.cv = cv; this.gl = gl;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.aside = gl.getExtension('KHR_parallel_shader_compile');
    this.P = {
      sky: program(gl, VS_SKY, GL_AIR + GL_SKY + FS_SKY),
      hills: program(gl, GL_CAM + 'uniform sampler2D uNoise;\nuniform vec4 uLandC;\n' + GL_RING + VS_HILLS, GL_AIR + GL_LAND + FS_HILLS),
      ground: program(gl, GL_CAM + GL_HEIGHT + VS_GROUND, GL_AIR + GL_SKY + GL_RING + GL_LAND + GL_SHADE + GL_ROUGH + FS_GROUND),
      tuft: program(gl, GL_CAM + GL_AIR + GL_SHADE + GL_ROUGH + VS_TUFT, GL_AIR + FS_TUFT),
      leaf: program(gl, GL_CAM + GL_TREE + VS_LEAF, GL_AIR + FS_LEAF),
      wood: program(gl, GL_CAM + VS_WOOD, GL_AIR + FS_WOOD),
      shadow: program(gl, GL_TREE + VS_SHADOW, FS_SHADOW), post: program(gl, VS_POST, FS_POST),
      thing: program(gl, GL_CAM + VS_THING, GL_AIR + FS_THING)
    };
    this.kinds = {};
    // the ground's tile: a square of cells, drawn over and over at every size
    var v = [], ix = [], i, j;
    for (j = 0; j <= TILE; j++) for (i = 0; i <= TILE; i++) v.push(i, j);
    for (j = 0; j < TILE; j++) for (i = 0; i < TILE; i++) { var q = j * (TILE + 1) + i; ix.push(q, q + TILE + 1, q + 1, q + 1, q + TILE + 1, q + TILE + 2); }
    this.tile = gl.createVertexArray();
    gl.bindVertexArray(this.tile);
    this.buffer(new Float32Array(v), 0, 2);
    this.tiles = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tiles);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.tileN = ix.length;
    this.empty = gl.createVertexArray();
    this.inst = gl.createBuffer();
    this.things = gl.createVertexArray();
    gl.bindVertexArray(this.things);
    this.thingBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.thingBuf);
    [0, 1, 2].forEach(function (l) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 36, l * 12); });
    gl.bindVertexArray(null);
    this.tuftV = gl.createVertexArray();
    gl.bindVertexArray(this.tuftV);
    this.tuftBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tuftBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
    this.w = this.h = 0;
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); me.lost = true; });
  }
  // Whether every shader has been built (they build aside, where the browser can).
  Scene.prototype.built = function () {
    var gl = this.gl, x = this.aside, P = this.P;
    return !x || gl.isContextLost() || Object.keys(P).every(function (k) { return gl.getProgramParameter(P[k].p, x.COMPLETION_STATUS_KHR); });
  };
  Scene.prototype.buffer = function (data, loc, size) {
    var gl = this.gl, b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    return b;
  };
  // A texture. o: wrap (it tiles), near (no blending between its spots), mips (its smaller copies,
  // made already), plain (no smaller copies), kind ('r32f', 'rg', 'r', 'rgba32f'; otherwise RGBA).
  Scene.prototype.picture = function (px, w, h, o) {
    var gl = this.gl, t = gl.createTexture(), F = { r32f: [gl.R32F, gl.RED, gl.FLOAT], rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT], rg: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], r: [gl.R8, gl.RED, gl.UNSIGNED_BYTE] }[o.kind] || [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (o.mips) o.mips.forEach(function (m, i) { gl.texImage2D(gl.TEXTURE_2D, i, F[0], Math.max(1, w >> i), Math.max(1, h >> i), 0, F[1], F[2], m); });
    else gl.texImage2D(gl.TEXTURE_2D, 0, F[0], w, h, 0, F[1], F[2], px);
    var flat = o.near || o.plain;
    if (!flat && !o.mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.near ? gl.NEAREST : flat ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, o.near ? gl.NEAREST : gl.LINEAR);
    var edge = o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge);
    if (this.aniso && !flat && !o.mips) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return t;
  };
  // A kind of tree: its leaf picture and its shapes, made the first time they're needed.
  Scene.prototype.trees = function (kind) {
    if (this.kinds[kind]) return this.kinds[kind];
    var gl = this.gl, me = this;
    var out = { leaf: this.picture(null, 512, 512, { mips: painted('leaf:' + kind) }), shapes: [] };
    for (var v = 0; v < TREES[kind]; v++) {
      var t = tree(kind, 101 + v * 7), n = t.cards.length / CARD, r = rng(77 + v), order = [], i, k;
      for (i = 0; i < n; i++) order.push(i);
      for (i = n - 1; i > 0; i--) { k = Math.floor(r() * (i + 1)); var sw = order[i]; order[i] = order[k]; order[k] = sw; }   // so any first part of them is spread over the whole tree
      var A = new Float32Array(n * 16), B = new Float32Array(n * 16), C = new Float32Array(n * 16), ix = new Uint16Array(n * 6);
      for (i = 0; i < n; i++) {
        var o = order[i] * CARD, c = t.cards;
        for (k = 0; k < 4; k++) {
          var q = (i * 4 + k) * 4;
          A[q] = c[o]; A[q + 1] = c[o + 1]; A[q + 2] = c[o + 2]; A[q + 3] = c[o + 3];
          B[q] = c[o + 6]; B[q + 1] = c[o + 7]; B[q + 2] = c[o + 8]; B[q + 3] = c[o + 9];
          C[q] = c[o + 4]; C[q + 1] = c[o + 5]; C[q + 2] = c[o + 10]; C[q + 3] = i / n;
        }
        ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      }
      var leaves = gl.createVertexArray();
      gl.bindVertexArray(leaves);
      me.buffer(A, 0, 4); me.buffer(B, 1, 4); me.buffer(C, 2, 4);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
      var wood = gl.createVertexArray();
      gl.bindVertexArray(wood);
      me.buffer(new Float32Array(t.wood.p), 0, 3); me.buffer(new Float32Array(t.wood.n), 1, 3); me.buffer(new Float32Array(t.wood.t), 2, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(t.wood.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      out.shapes.push({ leaves: leaves, n: n, wood: wood, woodN: t.wood.i.length });
    }
    return (this.kinds[kind] = out);
  };
  // The tree instances for a draw: where each one stands, its size and turn, how full it is.
  Scene.prototype.instances = function (at) {
    var gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    [3, 4].forEach(function (l, i) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 32, at * 32 + i * 16); gl.vertexAttribDivisor(l, 1); });
  };

  // How dark it is under the trees, on a grid of its own every 2 yds: a soft patch under each.
  function underTrees(box, trees) {
    var s = 2, nx = Math.ceil((box[2] - box[0]) / s) + 1, nz = Math.ceil((box[3] - box[1]) / s) + 1, px = new Uint8Array(nx * nz);
    trees.forEach(function (t) {
      var R = t.r * 1.45, i0 = Math.max(0, Math.ceil((t.x - R - box[0]) / s)), i1 = Math.min(nx - 1, Math.floor((t.x + R - box[0]) / s)), j0 = Math.max(0, Math.ceil((t.z - R - box[1]) / s)), j1 = Math.min(nz - 1, Math.floor((t.z + R - box[1]) / s));
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
        var d = Math.hypot(box[0] + i * s - t.x, box[1] + j * s - t.z) / R, v = 255 * (1 - smooth(0.15, 1, d)), k = j * nx + i;
        px[k] = Math.min(255, px[k] + v * (1 - px[k] / 330));
      }
    });
    return { px: px, nx: nx, nz: nz, box: [box[0] - s / 2, box[1] - s / 2, box[0] + (nx - 0.5) * s, box[1] + (nz - 0.5) * s] };
  }
  // The skyline (js/courses/COURSE-sky.js) in degrees, one for each direction, as seen from the perch.
  function skyTop(sky) {
    var out = new Float32Array(sky.n);
    for (var i = 0; i < sky.n; i++) out[i] = two(sky.top, i) * sky.unit + sky.low;
    return out;
  }
  // Its pictures of the land, read into bytes (a promise): sky.px, a spot for each direction and row
  // (the lowest first): how it faces (east, north) and how far off it is.
  function skyLand(sky) {
    if (!sky || sky.px) return Promise.resolve(sky);
    if (sky.wait) return sky.wait;
    function read(src, h) {
      return new Promise(function (ok, fail) {
        var img = new Image();
        img.onload = function () {
          var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
          c.width = sky.n; c.height = h;
          x.drawImage(img, 0, 0);
          ok(x.getImageData(0, 0, sky.n, h).data);
        };
        img.onerror = function () { fail(new Error('The skyline’s picture didn’t load')); };
        img.src = src;
      });
    }
    sky.wait = Promise.all([read(sky.slopes, sky.rows * 2), read(sky.off, sky.rows)]).then(function (d) {
      var n = sky.n, m = sky.rows, px = new Uint8Array(n * m * 4), i, j;
      for (j = 0; j < m; j++) for (i = 0; i < n; i++) {
        var q = ((m - 1 - j) * n + i) * 4, o = (j * n + i) * 4;
        px[q] = d[0][o]; px[q + 1] = d[0][o + m * n * 4]; px[q + 2] = d[1][o]; px[q + 3] = 255;
      }
      sky.px = px;
      return sky;
    }, function (e) { sky.wait = null; throw e; });
    return sky.wait;
  }
  // For each direction: the skyline from the perch, the one from the ground (the near land stands
  // higher from there, so it may hide the far), and how far off that is (m).
  function ringOf(sky) {
    var n = sky.n, out = new Float32Array(n * 4), top = skyTop(sky), k = Math.log(sky.far / sky.near), i, j;
    for (i = 0; i < n; i++) {
      var best = -90, off = sky.far;
      for (j = 0; j < sky.rows; j++) {
        var el = Math.min(sky.low + j * sky.step, top[i]), m = sky.near * Math.exp(sky.px[(j * n + i) * 4 + 2] / 255 * k), low = el + 28 / m / DEG;
        if (low > best) { best = low; off = m; }
        if (el >= top[i]) break;
      }
      out[i * 4] = top[i]; out[i * 4 + 1] = best; out[i * 4 + 2] = off;
    }
    return out;
  }

  // The land round a made-up hole: level.
  var FLAT = { x0: -1500, z0: -1500, step: 3000, nx: 2, nz: 2, h: new Float32Array(4), px: new Uint8Array([128, 128, 0, 255, 128, 128, 0, 255, 128, 128, 0, 255, 128, 128, 0, 255]) };
  // Puts a course (or the replay's hole) on the graphics card, in place of the last one.
  //   W: { key, maps (groundMaps), kind (its trees), trees [{ x, z, h, r, tone }], more (trees beyond
  //   the boundary, only for looks), sky (its pictures read by skyLand first), land { woods, snow,
  //   town, dry }, pines (pine country: needles on the ground, clear blue water), roads (the paths
  //   past the fence are roads), haze, see, cloud }
  Scene.prototype.world = function (W) {
    if (this.W && this.W.key === W.key) return;
    var gl = this.gl, g = W.maps, me = this;
    if (!this.tex) this.tex = {   // the pictures every course uses
      noise: this.picture(painted('noise'), 256, 256, { wrap: true }), turf: this.picture(painted('turf'), 512, 512, { wrap: true }),
      rough: this.picture(painted('rough'), 512, 512, { wrap: true }), sand: this.picture(painted('sand'), 256, 256, { wrap: true }), tuft: this.picture(null, 256, 256, { mips: painted('tuft') })
    };
    if (this.wt) Object.keys(this.wt).forEach(function (k) { gl.deleteTexture(me.wt[k]); });
    this.W = W;
    var sk = W.sky && W.sky.px ? W.sky : null, w = g.wide || FLAT;
    var all = W.trees.concat(W.more || []), u = this.under = underTrees([g.x0, g.z0, g.x0 + (g.nx - 1) * g.step, g.z0 + (g.nz - 1) * g.step], all);
    this.wt = {
      h: this.picture(g.h, g.nx, g.nz, { kind: 'r32f', near: true }),
      m1: this.picture(g.m1, g.nx, g.nz, {}), m2: this.picture(g.m2, g.nx, g.nz, {}), n: this.picture(g.nrm, g.nx, g.nz, { kind: 'rg' }),
      under: this.picture(u.px, u.nx, u.nz, { kind: 'r' }),
      wideH: this.picture(w.h, w.nx, w.nz, { kind: 'r32f', near: true }), wideN: this.picture(w.px, w.nx, w.nz, { plain: true }),
      top: this.picture(sk ? ringOf(sk) : new Float32Array([-9, -9, 5e4, 0]), sk ? sk.n : 1, 1, { kind: 'rgba32f', near: true }),
      land: this.picture(sk ? sk.px : new Uint8Array([128, 128, 40, 255]), sk ? sk.n : 1, sk ? sk.rows : 1, { plain: true })
    };
    gl.bindTexture(gl.TEXTURE_2D, this.wt.land);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    var r = rng(4177), kinds = {};
    this.list = all.map(function (t) {
      var kind = t.kind || W.kind;
      kinds[kind] = 1;
      return { x: t.x, y: g.yAt(t.x, t.z) - 0.15, z: t.z, h: t.h, r: t.r, kind: kind, shape: Math.floor(r() * TREES[kind]), turn: r() * TAU, tint: r() * 2 - 1 };
    });
    Object.keys(kinds).forEach(function (k) { me.trees(k); });
    this.shadeKey = this.tuftKey = null;
  };
  // Long grass standing in the rough close to the camera, on a grid of its own, so each tuft stands where
  // it stood last time: shorter in the first cut and under the trees, reeds in a marsh, thinning out to
  // nothing at 15 yds.
  // Sends them and returns how many.
  Scene.prototype.tufts = function (cam, fine) {
    var g = this.W.maps, S = 0.15, far = 15, key = [cam.x.toFixed(2), cam.z.toFixed(2), cam.yaw.toFixed(3), cam.w, cam.h, fine].join(), gl = this.gl;
    if (this.tuftKey === key) return this.tuftN;
    this.tuftKey = key; this.tuftN = 0;
    if (cam.y - g.yAt(cam.x, cam.z) > 7 || cam.sp < -0.8) return 0;   // looked down on from up there, none shows
    var tx = cam.w / 2 / cam.F * 1.08, u = this.under, d = this.tuftD || (this.tuftD = new Float32Array(9000 * 4)), n = 0, X = [0, far * (cam.sy + cam.cy * tx), far * (cam.sy - cam.cy * tx)], Z = [0, far * (cam.cy - cam.sy * tx), far * (cam.cy + cam.sy * tx)];
    var i0 = Math.floor((cam.x + Math.min.apply(null, X)) / S), i1 = Math.ceil((cam.x + Math.max.apply(null, X)) / S), j0 = Math.floor((cam.z + Math.min.apply(null, Z)) / S), j1 = Math.ceil((cam.z + Math.max.apply(null, Z)) / S);
    for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
      var h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
      var x = (i + (h & 255) / 255) * S, z = (j + (h >>> 8 & 255) / 255) * S, dx = x - cam.x, dz = z - cam.z, f = dx * cam.sy + dz * cam.cy;
      if (f < 0.8 || f > far || Math.abs(dx * cam.cy - dz * cam.sy) > f * tx + 0.35 || (h >>> 16 & 255) / 255 > (far - f) / (far * 0.6) * fine) continue;
      var a = Math.round((x - g.x0) / g.step), b = Math.round((z - g.z0) / g.step);
      if (a < 0 || b < 0 || a >= g.nx || b >= g.nz) continue;
      var q = (b * g.nx + a) * 4, first = 112 < g.m1[q] ? 1 : g.m1[q] > 80 ? 0.55 : 0, reed = g.m2[q + 2] > 200 && g.m1[q] < 60;   // (125 is about 0.2 yds outside an edge)
      if (g.m1[q] > 124 || g.m1[q + 1] > 92 || g.m1[q + 2] > 122 || g.m1[q + 3] > 120 || g.m2[q] > 123 || g.m2[q + 1] > 124) continue;
      var dark = u.px[clamp(Math.round((z - g.z0) / 2), 0, u.nz - 1) * u.nx + clamp(Math.round((x - g.x0) / 2), 0, u.nx - 1)] / 255;
      if (dark > 0.35 && (h >>> 24 & 255) / 255 < dark) continue;
      if (n >= 9000) break;
      d[n * 4] = x; d[n * 4 + 1] = g.yAt(x, z) - 0.012; d[n * 4 + 2] = z;
      d[n * 4 + 3] = reed ? lerp(0.42, 0.95, (h >>> 20 & 255) / 255) * clamp((far - f) / (far * 0.4), 0.55, 1) : lerp(0.075, 0.135, (h >>> 20 & 255) / 255) * (1 - 0.45 * first) * (1 - 0.45 * dark) * clamp((far - f) / (far * 0.4), 0.35, 1);
      n++;
    }
    if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, this.tuftBuf); gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, n * 4), gl.DYNAMIC_DRAW); }
    return (this.tuftN = n);
  };
  // The trees' shadows for a sun, one picture close up over `area` ({ x, z, heading, long, wide },
  // the hole) and one over the whole course.
  Scene.prototype.shade = function (sun, area, without) {
    var key = [sun.join(), area.x, area.z, area.heading, area.long, area.wide, without ? without.key : ''].join('|');
    if (this.shadeKey === key) return;
    this.shadeKey = key;
    var g = this.W.maps;
    var L = Math.hypot(sun[0], sun[2]), R = [sun[2] / L, 0, -sun[0] / L], U = [sun[1] * R[2] - sun[2] * R[1], sun[2] * R[0] - sun[0] * R[2], sun[0] * R[1] - sun[1] * R[0]];
    if (U[1] < 0) U = [-U[0], -U[1], -U[2]];
    var w = (g.nx - 1) * g.step, h = (g.nz - 1) * g.step, mid = (g.lo + g.hi) / 2, sx = sun[0] / sun[1], sz = sun[2] / sun[1];
    // each picture's middle, on the level the shadows are slid along the sun's rays to
    var near = { x: area.x - sx * area.y, z: area.z - sz * area.y, h: area.heading, W: area.wide, L: area.long, n: 1024, m: 4096 };   // (a hole's a few times longer than it's wide)
    var far = { x: g.x0 + w / 2 - sx * mid, z: g.z0 + h / 2 - sz * mid, h: 0, W: w + 80, L: h + 80, n: 1024, m: 1024 };
    var list = without ? this.list.filter(function (t) { return !without.of(t); }) : this.list;
    this.shA = this.shadeOne(this.shA, near, sun, R, U, 0.7, list);
    this.shB = this.shadeOne(this.shB, far, sun, R, U, 0.22, list);
  };
  Scene.prototype.shadeOne = function (old, o, sun, R, U, keep, all) {
    var gl = this.gl, me = this, P = this.P.shadow, S = old || {}, c = Math.cos(o.h), s = Math.sin(o.h);
    if (!S.t) {
      S.t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, S.t);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(o.n, o.m))) + 1, gl.R8, o.n, o.m);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      S.f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, S.t, 0);
    }
    S.m = [c, s, 0, 0]; S.o = [o.x, o.z, 1 / o.W, 1 / o.L];
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.f);
    gl.viewport(0, 0, o.n, o.m);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    P.use();
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform3fv(P.u('uSunL'), sun); gl.uniform3fv(P.u('uSunR'), R); gl.uniform3fv(P.u('uSunU'), U);
    gl.uniform4fv(P.u('uShM'), S.m); gl.uniform4fv(P.u('uShO'), S.o);
    gl.uniform1i(P.u('uLeaf'), 0);
    var sx = sun[0] / sun[1], sz = sun[2] / sun[1];
    var list = all.filter(function (t) {
      var x = t.x - sx * (t.y + t.h * 0.6) - o.x, z = t.z - sz * (t.y + t.h * 0.6) - o.z, a = Math.abs(x * c - z * s), b = Math.abs(x * s + z * c), m = t.h * 1.2 + t.r;
      return a < o.W / 2 + m && b < o.L / 2 + m;
    });
    this.eachBatch(list, function () { return keep; }, function (K, shape, n) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, K.leaf);
      gl.bindVertexArray(shape.leaves);
      return function (at, cards) { me.instances(at); gl.drawElementsInstanced(gl.TRIANGLES, cards * 6, gl.UNSIGNED_SHORT, 0, n); };
    });
    if (keep > 0.5) {   // and the trunks', close up
      P = this.P.post;
      P.use();
      gl.uniform3fv(P.u('uSunL'), sun); gl.uniform4fv(P.u('uShM'), S.m); gl.uniform4fv(P.u('uShO'), S.o);
      this.eachBatch(list, function () { return keep; }, function (K, shape, n) {
        gl.bindVertexArray(shape.wood);
        return function (at) { me.instances(at); gl.drawElementsInstanced(gl.TRIANGLES, shape.woodN, gl.UNSIGNED_SHORT, 0, n); };
      });
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, S.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    return S;
  };
  // Sorts trees into batches that draw together (one shape, about the same number of its sprays),
  // sends them, and hands each batch over: f(kind, shape, how many trees) → draw(first tree, sprays).
  var STEPS = [1, 0.62, 0.38, 0.23, 0.14, 0.08];
  Scene.prototype.eachBatch = function (list, keepOf, f, flat) {
    var gl = this.gl, me = this, groups = {}, order = [], n = 0;
    list.forEach(function (t) {
      var k = clamp(keepOf(t), STEPS[STEPS.length - 1], 1), b = 0;
      while (b < STEPS.length - 1 && k <= STEPS[b + 1]) b++;
      var id = t.kind + t.shape + '/' + b, g = groups[id];
      if (!g) { g = groups[id] = { kind: t.kind, shape: t.shape, step: b, list: [] }; order.push(g); }
      g.list.push(t, k);
      n++;
    });
    if (!n) return;
    if (!this.data || this.data.length < n * 8) this.data = new Float32Array(n * 8 + 512);
    var d = this.data, q = 0;
    order.sort(function (a, b) { return a.step - b.step; });
    order.forEach(function (g) {
      g.at = q / 8;
      for (var i = 0; i < g.list.length; i += 2) {
        var t = g.list[i];
        d[q] = t.x; d[q + 1] = flat ? 0 : t.y; d[q + 2] = t.z; d[q + 3] = t.h; d[q + 4] = t.r; d[q + 5] = t.turn; d[q + 6] = t.tint; d[q + 7] = g.list[i + 1];
        q += 8;
      }
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, q), gl.DYNAMIC_DRAW);
    order.forEach(function (g) {
      var K = me.kinds[g.kind], shape = K.shapes[g.shape], draw = f(K, shape, g.list.length / 2, g);
      if (draw) draw(g.at, Math.ceil(shape.n * STEPS[g.step]));
    });
  };
  // Which tiles of ground to draw: small ones by the camera, twice the size each time it's twice as far.
  Scene.prototype.groundTiles = function (cam, up, flat) {
    var g = this.W.maps, lo = flat ? -1 : g.lo - 6, hi = flat ? 1 : g.hi + 12, out = [], cx = g.x0 + g.nx * g.step / 2, cz = g.z0 + g.nz * g.step / 2, tx = cam.w / 2 / cam.F, ty = cam.h / 2 / cam.F;
    function hidden(x, z, S) {   // wholly outside one side of the picture?
      var L = 0, R = 0, T = 0, B = 0, N = 0;
      for (var i = 0; i < 8; i++) {
        var dx = x + (i & 1 ? S : 0) - cam.x, dy = (i & 2 ? hi : lo) - cam.y, dz = z + (i & 4 ? S : 0) - cam.z;
        var X = dx * cam.cy - dz * cam.sy, Z1 = dx * cam.sy + dz * cam.cy, Y = dy * cam.cp - Z1 * cam.sp, Z = dy * cam.sp + Z1 * cam.cp;
        if (Z < 0.2) N++;
        if (X < -Z * tx) L++;
        if (X > Z * tx) R++;
        if (Y < -Z * ty) B++;
        if (Y > Z * ty) T++;
      }
      return L === 8 || R === 8 || T === 8 || B === 8 || N === 8;
    }
    (function walk(x, z, S) {
      if (hidden(x, z, S)) return;
      var dx = Math.max(x - cam.x, 0, cam.x - x - S), dz = Math.max(z - cam.z, 0, cam.z - z - S), d = Math.sqrt(dx * dx + dz * dz + up * up);
      if (S > 16 && d < 2.5 * S) { var h = S / 2; walk(x, z, h); walk(x + h, z, h); walk(x, z + h, h); walk(x + h, z + h, h); } else out.push(x, z, S / TILE, S);
    })(cx - 8192, cz - 8192, 16384);
    return out;
  };

  // The flag, waving, on its pole; thickened with distance so it can always be made out.
  function flagThing(out, x, y, z, k, t, c, wind) {
    var R = 0.012 * k, H = 2.35 * k, i, j, W = 0.62 * k, T = 0.43 * k, dx = Math.sin(wind), dz = Math.cos(wind);
    for (i = 0; i < 6; i++) {
      var a = TAU * i / 6, b = TAU * (i + 1) / 6;
      quadThing(out, [x + Math.cos(a) * R, y, z + Math.sin(a) * R], [x + Math.cos(b) * R, y, z + Math.sin(b) * R], [x + Math.cos(b) * R, y + H, z + Math.sin(b) * R], [x + Math.cos(a) * R, y + H, z + Math.sin(a) * R], [Math.cos((a + b) / 2), 0, Math.sin((a + b) / 2)], [0.86, 0.85, 0.80]);
    }
    function at(u, v) { var s = Math.sin(u * 7.5 - t * 6.5 + v * 1.1) * 0.10 * u * k + Math.sin(u * 3.1 - t * 3.7) * 0.05 * u * k; return [x + dx * (R + u * W) - dz * s, y + H - 0.03 * k - v * T * (1 - 0.12 * u) - u * u * 0.05 * k, z + dz * (R + u * W) + dx * s]; }
    function spot(i, j) {   // a corner of the cloth, facing the way it does there, so the folds shade smoothly
      var u = i / 16, v = j / 4, p = at(u, v), a = at(u + 0.02, v), b = at(u, v + 0.05), e = [a[0] - p[0], a[1] - p[1], a[2] - p[2]], f = [b[0] - p[0], b[1] - p[1], b[2] - p[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
      out.push(p[0], p[1], p[2], n[0] / l, n[1] / l, n[2] / l, c[0], c[1], c[2]);
    }
    for (i = 0; i < 16; i++) for (j = 0; j < 4; j++) { spot(i, j); spot(i + 1, j); spot(i + 1, j + 1); spot(i, j); spot(i + 1, j + 1); spot(i, j + 1); }
  }
  function quadThing(out, a, b, c, d, n, col) {
    if (!n) { var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; var l = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / l, n[1] / l, n[2] / l]; }
    [a, b, c, a, c, d].forEach(function (p) { out.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]); });
  }
  // A square post (a stake), or a low block (a tee marker).
  function postThing(out, x, y, z, h, r, c) {
    var q = [[-r, -r], [r, -r], [r, r], [-r, r]], i;
    for (i = 0; i < 4; i++) { var a = q[i], b = q[(i + 1) % 4], n = [(a[0] + b[0]) / (2 * r), 0, (a[1] + b[1]) / (2 * r)]; quadThing(out, [x + a[0], y, z + a[1]], [x + b[0], y, z + b[1]], [x + b[0], y + h, z + b[1]], [x + a[0], y + h, z + a[1]], n, c); }
    quadThing(out, [x - r, y + h, z - r], [x + r, y + h, z - r], [x + r, y + h, z + r], [x - r, y + h, z + r], [0, 1, 0], c);
  }
  // A flat disc on the ground (a yardage plate).
  function discThing(out, x, y, z, r, c) {
    for (var i = 0; i < 14; i++) { var a = TAU * i / 14, b = TAU * (i + 1) / 14; quadThing(out, [x, y, z], [x + Math.cos(a) * r, y, z + Math.sin(a) * r], [x + Math.cos(b) * r, y, z + Math.sin(b) * r], [x, y, z], [0, 1, 0], c); }
  }

  // One picture, on this.cv. o: { cam (GolfFlight's; its height above the maps' base), k (device
  // pixels per camera pixel), flat (the ground drawn level, for the map from above), sun (toward
  // it), area (see shade), pin { x, z }, hole (draw the cup), line [x, z] (the way the hole
  // plays), t (s, for the wind and the water), near (leave out trees closer than this), skip(tree),
  // without ({ key, of(tree) }: trees left out with their shadows; key names which), stakes, plates,
  // tees, fine (0-1: how many of the trees' sprays to draw) }
  Scene.prototype.draw = function (o) {
    var gl = this.gl, me = this, cam = o.cam, W = this.W, g = W.maps, T = this.wt, tex = this.tex, flat = !!o.flat, w = Math.round(cam.w * o.k), h = Math.round(cam.h * o.k), t = o.t || 0, fine = o.fine == null ? 1 : o.fine;
    if (this.w !== w || this.h !== h) { this.cv.width = this.w = w; this.cv.height = this.h = h; }
    var sun = o.sun, sunC = o.sunC || [3.15, 2.80, 2.28], skyC = o.skyC || [0.36, 0.49, 0.70], haze = W.haze || 0.00016;
    this.shade(sun, o.area, o.without);
    var gy = flat ? 0 : g.yAt(cam.x, cam.z), up = Math.max(1, cam.y - gy), F = 1 / Math.tan(cam.vfov / 2), n = flat ? Math.max(1, cam.y * 0.2) : 0.25, f = 130000;
    var proj = [F * cam.h / cam.w, F, (f + n) / (f - n), -2 * f * n / (f - n)], rot = [cam.cy, cam.sy, cam.cp, cam.sp];
    var right = [cam.cy, 0, -cam.sy], upv = [-cam.sp * cam.sy, cam.cp, -cam.sp * cam.cy], eye = [cam.x, cam.y, cam.z];
    function common(P) {
      P.use();
      gl.uniform3fv(P.u('uCam'), eye); gl.uniform4fv(P.u('uRot'), rot); gl.uniform4fv(P.u('uProj'), proj);
      gl.uniform3fv(P.u('uEye'), eye); gl.uniform3fv(P.u('uSun'), sun); gl.uniform3fv(P.u('uSunC'), sunC); gl.uniform3fv(P.u('uSkyC'), skyC);
      gl.uniform4f(P.u('uAir'), flat ? 0 : haze, flat ? 0 : W.cloud == null ? 0.42 : W.cloud, (o.clouds || 0) + t * 0.0012, (o.clouds || 0) * 1.7);
      gl.uniform1f(P.u('uSee'), flat ? 0 : 0.9144 / (W.see || 30000));
      bind(P, 'uNoise', 0, tex.noise);
    }
    function bind(P, name, unit, tx) { var l = P.u(name); if (l === null) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(l, unit); }
    var sk = W.sky && W.sky.px ? W.sky : null, lc = W.land || {}, wide = g.wide || FLAT, lakeY = g.lakeY == null ? -99 : g.lakeY;
    var perch = sk ? [sk.eye / 0.9144 - g.base, sk.eye, sk.near, Math.log(sk.far / sk.near)] : [0, 0, 1000, 1];
    function landIn(P, col) {
      bind(P, 'uTop', 1, T.top); bind(P, 'uLand', 14, T.land);
      gl.uniform4f(P.u('uRing'), sk ? sk.low : 0, sk ? sk.step : 1, sk ? sk.rows : 1, col || 0); gl.uniform4fv(P.u('uPerch'), perch);
      gl.uniform4f(P.u('uLandC'), lc.woods || 1e5, lc.snow || 1e5, lc.town || 0, lc.dry || 0);
    }

    // the trees in the picture, and how full to draw each
    var tx = cam.w / 2 / cam.F, ty = cam.h / 2 / cam.F, near = o.near || 0, seen = [];
    this.list.forEach(function (q) {
      var dx = q.x - cam.x, dy = (flat ? 0 : q.y) + q.h * 0.5 - cam.y, dz = q.z - cam.z, X = dx * cam.cy - dz * cam.sy, Z1 = dx * cam.sy + dz * cam.cy, Y = dy * cam.cp - Z1 * cam.sp, Z = dy * cam.sp + Z1 * cam.cp, R = Math.max(q.r, q.h * 0.5) * 1.15;
      if (Z < -R || Math.abs(X) > Math.max(Z, 0) * tx + R * 1.3 || Math.abs(Y) > Math.max(Z, 0) * ty + R * 1.3) return;
      if (Math.hypot(dx, dz) < near + q.r * 0.6 || (o.skip && o.skip(q)) || (o.without && o.without.of(q))) return;
      q.d = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz));
      seen.push(q);
    });
    seen.sort(function (a, b) { return a.d - b.d; });
    var tall = F * h / 2;   // a tree's height on the picture is tall · its height / its distance
    function keepOf(q) { return clamp(fine * Math.pow(tall * q.h / q.d / 620, 1.15), 0.08, 1); }
    function trees(mirror, scale) {
      var P = me.P.leaf;
      common(P);
      gl.uniform3fv(P.u('uRight'), right); gl.uniform3fv(P.u('uUp'), upv); gl.uniform3fv(P.u('uSunL'), sun);
      gl.uniform2f(P.u('uMirror'), mirror == null ? 0 : 1, mirror || 0);
      if (mirror == null) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      me.eachBatch(seen, function (q) { return keepOf(q) * scale; }, function (K, shape, count, b) {
        var L = LOOK[b.kind];
        gl.bindVertexArray(shape.leaves);
        bind(P, 'uLeaf', 2, K.leaf);
        gl.uniform3fv(P.u('uLeafC'), L.c); gl.uniform3fv(P.u('uLeafD'), L.d); gl.uniform4f(P.u('uTree'), L.mid, L.half, t, 0);
        return function (at, cards) { me.instances(at); gl.drawElementsInstanced(gl.TRIANGLES, cards * 6, gl.UNSIGNED_SHORT, 0, count); };
      }, flat);
      P = me.P.wood;
      common(P);
      gl.uniform2f(P.u('uMirror'), mirror == null ? 0 : 1, mirror || 0);
      me.eachBatch(seen, function (q) { return keepOf(q) * scale; }, function (K, shape, count, b) {
        var L = LOOK[b.kind];
        gl.bindVertexArray(shape.wood);
        gl.uniform3fv(P.u('uBark'), L.bark); gl.uniform4f(P.u('uTree'), L.mid, L.half, t, 0);
        return function (at) { me.instances(at); gl.drawElementsInstanced(gl.TRIANGLES, shape.woodN, gl.UNSIGNED_SHORT, 0, count); };
      }, flat);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.bindVertexArray(null);
    }

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    // the mirror picture for the water: the trees upside down below its surface
    var pool = flat || o.mirror === false ? null : this.waterIn(cam), mirror = pool != null;
    if (mirror) {
      var mw = Math.ceil(w / 2), mh = Math.ceil(h / 2);
      this.mirrorAt(mw, mh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.mir.f);
      gl.viewport(0, 0, mw, mh);
      gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      trees(pool, 0.45);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.5, 0.6, 0.7, 1); gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // the ground
    var P = this.P.ground, tiles = this.groundTiles(cam, up, flat);
    common(P);
    landIn(P);
    bind(P, 'uWideH', 2, T.wideH); bind(P, 'uWideN', 15, T.wideN);
    bind(P, 'uH', 3, T.h); bind(P, 'uM1', 4, T.m1); bind(P, 'uM2', 5, T.m2); bind(P, 'uN', 6, T.n); bind(P, 'uUnder', 7, T.under);
    bind(P, 'uTurf', 8, tex.turf); bind(P, 'uRough', 9, tex.rough); bind(P, 'uSand', 10, tex.sand); bind(P, 'uShA', 11, this.shA.t); bind(P, 'uShB', 12, this.shB.t);
    bind(P, 'uRefl', 13, mirror ? this.mir.t : tex.noise);
    gl.uniform4f(P.u('uMap'), g.x0 - g.step / 2, g.z0 - g.step / 2, 1 / (g.nx * g.step), 1 / (g.nz * g.step));
    gl.uniform4f(P.u('uMapN'), g.nx, g.nz, g.step, flat ? 0 : 1);
    gl.uniform4f(P.u('uWide'), -wide.x0, wide.step, wide.nx, lakeY); gl.uniform2f(P.u('uSea'), g.base * 0.9144, lakeY);
    gl.uniform2f(P.u('uLod'), up, 0);
    gl.uniform4fv(P.u('uShAm'), this.shA.m); gl.uniform4fv(P.u('uShAo'), this.shA.o); gl.uniform4fv(P.u('uShBm'), this.shB.m); gl.uniform4fv(P.u('uShBo'), this.shB.o);
    gl.uniform4f(P.u('uPin'), o.pin ? o.pin.x : 0, o.pin ? o.pin.z : 0, o.pin && o.hole ? 1 : 0, t);
    gl.uniform4f(P.u('uLine'), o.line ? o.line[0] : 0, o.line ? o.line[1] : 1, W.pines ? 1 : 0, mirror ? 1 : 0);
    gl.uniform2f(P.u('uSize'), w, h); gl.uniform1f(P.u('uRoads'), W.roads ? 1 : 0);
    gl.bindVertexArray(this.tile);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tiles);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tiles), gl.DYNAMIC_DRAW);
    gl.drawElementsInstanced(gl.TRIANGLES, this.tileN, gl.UNSIGNED_SHORT, 0, tiles.length / 4);

    trees(null, 1);
    var tn = flat || o.tufts === false ? 0 : this.tufts(cam, fine);
    if (tn) {
      P = this.P.tuft;
      common(P);
      gl.uniform3fv(P.u('uRight'), right); gl.uniform1f(P.u('uTime'), t);
      gl.uniform4f(P.u('uMap'), g.x0 - g.step / 2, g.z0 - g.step / 2, 1 / (g.nx * g.step), 1 / (g.nz * g.step));
      gl.uniform4fv(P.u('uShAm'), this.shA.m); gl.uniform4fv(P.u('uShAo'), this.shA.o); gl.uniform4fv(P.u('uShBm'), this.shB.m); gl.uniform4fv(P.u('uShBo'), this.shB.o);
      bind(P, 'uTuft', 2, tex.tuft); bind(P, 'uN', 6, T.n); bind(P, 'uShA', 11, this.shA.t); bind(P, 'uShB', 12, this.shB.t);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.bindVertexArray(this.tuftV);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, tn);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }

    // the flag, the stakes, the plates and the tee markers
    var th = [], y0 = function (x, z) { return flat ? 0 : g.yAt(x, z); }, far = function (x, z) { return Math.hypot(x - cam.x, z - cam.z, cam.y - y0(x, z)); };
    if (o.pin && o.flag !== false) { var pd = far(o.pin.x, o.pin.z), pk = Math.max(1, 26 * o.k * pd / (tall * 2.35)); flagThing(th, o.pin.x, y0(o.pin.x, o.pin.z), o.pin.z, pk, t, [0.62, 0.025, 0.018], (o.wind == null ? 1.2 : o.wind)); }
    (o.stakes || []).forEach(function (s) { if (far(s.x, s.z) < 260) postThing(th, s.x, y0(s.x, s.z), s.z, 1.05, 0.035, s.red ? [0.6, 0.03, 0.02] : [0.85, 0.85, 0.83]); });
    (o.plates || []).forEach(function (s) { discThing(th, s.x, y0(s.x, s.z) + 0.03, s.z, s.r || 0.32, s.c); });
    (o.tees || []).forEach(function (s) { postThing(th, s.x, y0(s.x, s.z), s.z, 0.14, 0.07, s.c); });
    if (th.length) {
      P = this.P.thing;
      common(P);
      gl.bindVertexArray(this.things);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.thingBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(th), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, th.length / 9);
    }
    // the hills all round, those in the picture, and the sky where nothing else is
    if (!flat) {
      gl.bindVertexArray(this.empty);
      if (sk) {
        P = this.P.hills;
        common(P);
        this.hillsIn(cam, sk).forEach(function (q) { landIn(P, q[0]); gl.uniform1f(P.u('uLake'), lakeY); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, sk.rows * 2, q[1]); });
      }
      P = this.P.sky;
      common(P);
      gl.uniform4f(P.u('uView'), tx, ty, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(null);
    return { tiles: tiles.length / 4, trees: seen.length, tufts: tn };
  };
  // How high the water in the picture stands (the most of it, when a pond and the lake both show), or
  // null with none: rays through the picture, each followed to the ground.
  Scene.prototype.waterIn = function (cam) {
    var g = this.W.maps, w = g.wide, tx = cam.w / 2 / cam.F, ty = cam.h / 2 / cam.F, found = {}, best = null, x1 = g.x0 + (g.nx - 1) * g.step, z1 = g.z0 + (g.nz - 1) * g.step;
    for (var i = 0; i < 9; i++) for (var j = 0; j < 16; j++) {
      var u = (i - 4) / 4 * tx, v = (7.5 - j) / 7.5 * ty, fz = cam.cp - v * cam.sp, dx = cam.sy * fz + cam.cy * u, dy = cam.sp + v * cam.cp, dz = cam.cy * fz - cam.sy * u, t = 2, x, y, z;
      if (dy > 0.05) continue;
      for (; t < 6000; t *= 1.13) { x = cam.x + dx * t; z = cam.z + dz * t; y = cam.y + dy * t; if (y <= g.yAt(x, z)) break; }
      if (t >= 6000) continue;
      var wet = x > g.x0 && x < x1 && z > g.z0 && z < z1 ? g.m1[(Math.round((z - g.z0) / g.step) * g.nx + Math.round((x - g.x0) / g.step)) * 4 + 3] > 130
        : w ? w.px[(Math.round(clamp((z - w.z0) / w.step, 0, w.nz - 1)) * w.nx + Math.round(clamp((x - w.x0) / w.step, 0, w.nx - 1))) * 4 + 2] > 130 : false;
      if (!wet) continue;
      var h = g.yAt(x, z), k = Math.round(h * 1.5), f = found[k] || (found[k] = { n: 0, sum: 0 });
      f.n++; f.sum += h;
      if (!best || f.n > best.n) best = f;
    }
    return best ? best.sum / best.n : null;
  };
  // The runs of directions ([first, how many]) whose hills may be in the picture, in blocks of 20.
  Scene.prototype.hillsIn = function (cam, sk) {
    var half = Math.atan2(cam.w / 2 / cam.F, Math.max(0.05, cam.cp - Math.abs(cam.sp) * cam.h / 2 / cam.F)) + 2 * DEG, out = [], n = sk.n, last = null;
    for (var i = 0; i < n; i += 20) {
      var near = Infinity;
      for (var a = i; a <= i + 20; a += 10) for (var q = 0; q < 4; q++) {
        var d = [sk.near, sk.near * 2.4, sk.near * 7, sk.far][q] / 0.9144, t = TAU * a / n, h = Math.atan2(Math.sin(t) * d - cam.x, Math.cos(t) * d - cam.z);
        near = Math.min(near, Math.abs(((h - cam.yaw) % TAU + 3 * Math.PI) % TAU - Math.PI));
      }
      if (near > half + 3 * DEG) continue;
      if (last && last[0] + last[1] === i) last[1] += 20; else out.push(last = [i, 20]);
    }
    return out;
  };
  Scene.prototype.mirrorAt = function (w, h) {
    var gl = this.gl, m = this.mir;
    if (m && m.w === w && m.h === h) return;
    if (m) { gl.deleteTexture(m.t); gl.deleteRenderbuffer(m.d); gl.deleteFramebuffer(m.f); }
    m = this.mir = { w: w, h: h, t: this.picture(null, w, h, { plain: true }), d: gl.createRenderbuffer(), f: gl.createFramebuffer() };
    gl.bindRenderbuffer(gl.RENDERBUFFER, m.d);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, m.t, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, m.d);
  };

  // One renderer for the page, made the first time it's needed (and again if the graphics card is
  // taken away, as a phone does to a page left in the background); null where it can't be.
  var shared = null, remade = 0;
  function renderer() {
    if (shared && !shared.lost) return shared;
    if (shared === false || typeof document === 'undefined' || (shared && ++remade > 6)) return null;
    try { shared = new Scene(); } catch (e) { shared = false; if (typeof console !== 'undefined') console.warn('No 3D course: ' + e.message); }
    return shared || null;
  }
  // A promise of the renderer with its shaders built.
  function ready() {
    return new Promise(function (ok, fail) {
      var S = renderer();
      if (!S) { fail(new Error('No 3D')); return; }
      (function look() { if (S.built()) ok(S); else setTimeout(look, 25); })();
    });
  }

  return { REACH: REACH, toByte: toByte, eachNear: eachNear, groundMaps: groundMaps, worldOf: worldOf, holeOf: holeOf, sunFor: sunFor, skyTop: skyTop, skyLand: skyLand, mown: mown, MOW: MOW, seedOf: seedOf,
    onGround: onGround, facing: facing, behindCam: behindCam, puttCam: puttCam, flyover: flyover, shotCams: shotCams, bayCam: bayCam, targetCams: targetCams, inTheWay: inTheWay, shadeAt: shadeAt, pick: pick,
    noiseTexture: noiseTexture, grassTile: grassTile, sandTile: sandTile, leafTile: leafTile, cutoutMips: cutoutMips, tree: tree, CARD: CARD, SHAPE: SHAPE, painted: painted, make: make, makeHole: makeHole, madeHole: madeHole, madeCams: madeCams, work: work,
    sees: sees, drawBall: drawBall, drawShot: drawShot, pacer: pacer, renderer: renderer, ready: ready };
});
