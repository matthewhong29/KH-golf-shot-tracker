// GolfClub: the club, the ball and the turf in 3D, for the game's swing clip: a close-up
// of the club swinging through the ball in slow motion before the flight. The geometry and
// the swing are plain maths, so the node tests load them; drawing them needs WebGL 2, and
// without it the game goes straight to the flight.
//
// Units: a club is built in inches in its own frame (x from heel to toe, y up, z toward
// the target with the face square, the leading edge along x at y = 0), then placed in yards
// in GolfFlight's frame around the ball: x right of the target line, y up, z down the line.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfClub = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DEG = Math.PI / 180, IN = 1 / 36, BALL_R = 0.84, G_IN = 386.1;   // inches; gravity in in/s²

  // ---------------------------------------------------------------------------
  // Small maths
  // ---------------------------------------------------------------------------
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(e0, e1, x) { var t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function nrm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  // 3×3 matrices, row by row. rot: a turn of `ang` about `axis` (right-handed).
  var I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  function rot(axis, ang) {
    var a = nrm(axis), x = a[0], y = a[1], z = a[2], c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  function mm(A, B) {
    var o = new Array(9);
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    return o;
  }
  function mv(M, v) { return [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]]; }
  function det3(M) { return M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6]); }
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  // ---------------------------------------------------------------------------
  // The clubs: loft, lie, length, shaft, and how each one swings
  // ---------------------------------------------------------------------------
  var LOFT = { Driver: 10.5, '2w': 12.5, '3w': 15, '4w': 16.5, '5w': 18, '7w': 21, '9w': 24, '2hy': 17, '3hy': 19, '4hy': 22, '5hy': 25, '6hy': 28, '7hy': 31,
    '2i': 18, '3i': 20, '4i': 22, '5i': 25, '6i': 28, '7i': 32, '8i': 36, '9i': 40, PW: 45, AW: 50, GW: 50, SW: 55, LW: 59, Putter: 3 };
  function kindOf(club) {
    var c = String(club || '');
    if (/^putter$/i.test(c)) return 'putter';
    if (/^(PW|GW|AW|SW|LW|\d{2}°)$/.test(c)) return 'wedge';
    if (/^driver$/i.test(c)) return 'driver';
    if (/w$/.test(c)) return 'wood';
    if (/hy$/.test(c)) return 'hybrid';
    return 'iron';
  }
  // Everything the clip needs to know about a club. A pitching wedge (and an approach
  // wedge) looks like the irons it comes with; the others are blade wedges.
  //   R: the club head's arc (yds, from the swing's centre between the shoulders), plane:
  //   the arc's tilt (°), attack (° at impact, down −), smash (ball speed per club speed),
  //   spin (rpm off a full swing), tee (in, the ball's bottom off the ground on a tee).
  function spec(club, loft, opts) {
    opts = opts || {};
    var c = String(club || ''), kind = kindOf(c);
    var lf = isNum(loft) ? loft : isNum(LOFT[c]) ? LOFT[c] : { driver: 10.5, wood: 16, hybrid: 22, iron: 30, wedge: 54, putter: 3 }[kind];
    var look = kind === 'wedge' && /^(PW|AW)$/.test(c) ? 'iron' : kind;
    var m = /^(\d)i$/.exec(c), num = m ? +m[1] : clamp(Math.round((lf - 13) / 4), 3, 10);
    var sp = { club: c, kind: kind, look: look, loft: lf, hand: opts.hand === -1 ? -1 : 1 };
    if (kind === 'driver') Object.assign(sp, { lie: 58, length: 45.5, shaft: 'graphite', R: 1.78, plane: 49, attack: 3, smash: 1.47, spin: 2600, tee: 1.15, lean: -1 });
    else if (kind === 'wood') Object.assign(sp, { lie: 57, length: 43 - (lf - 15) * 0.25, shaft: 'graphite', R: 1.72, plane: 53, attack: -1.5, smash: 1.43, spin: 3400 + (lf - 15) * 120, tee: 0.45, lean: 1 });
    else if (kind === 'hybrid') Object.assign(sp, { lie: 59, length: 40.5 - (lf - 19) * 0.25, shaft: 'graphite', R: 1.68, plane: 56, attack: -2.5, smash: 1.38, spin: 3800 + (lf - 19) * 150, tee: 0.3, lean: 3 });
    else if (kind === 'putter') Object.assign(sp, { lie: 70, length: 34, shaft: 'steel', R: 1.3, plane: 70, attack: 1, smash: 1, spin: 0, tee: 0, lean: 2 });
    else {
      var wedge = look === 'wedge', L = wedge ? 35.25 : 41 - num * 0.5;
      Object.assign(sp, { lie: wedge ? 64 : 59.5 + num * 0.45, length: L, shaft: 'steel', R: 1.4 + L * 0.0062, plane: wedge ? 63 : 57.5 + num * 0.6,
        attack: wedge ? -5 : -2 - num * 0.3, smash: wedge ? 1.18 : 1.44 - lf * 0.0045, spin: wedge ? 9800 : 2200 + lf * 160, tee: 0.25, lean: wedge ? 8 : 6 });
    }
    return sp;
  }

  // ---------------------------------------------------------------------------
  // Meshes: positions (in), normals, a material for each vertex, two texture numbers
  // (where it is on the face, for grooves and the badge) and how open it is to the sky.
  // ---------------------------------------------------------------------------
  var MAT = { chrome: 0, satin: 1, face: 2, badge: 3, ferrule: 4, steel: 5, graphite: 6, woodBody: 7, woodFace: 8, ball: 9, tee: 10, grip: 11, gold: 12, cavity: 13, turf: 14, soil: 15, adapter: 16, blade: 17 };
  function Mesh() { this.p = []; this.n = []; this.m = []; this.t = []; this.ao = []; this.i = []; }
  Mesh.prototype.v = function (p, n, m, u, w, ao) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n ? n[0] : 0, n ? n[1] : 0, n ? n[2] : 0);
    this.m.push(m);
    this.t.push(u || 0, w || 0);
    this.ao.push(ao == null ? 1 : ao);
    return this.p.length / 3 - 1;
  };
  Mesh.prototype.count = function () { return this.p.length / 3; };
  Mesh.prototype.tri = function (a, b, c) { this.i.push(a, b, c); };
  Mesh.prototype.quad = function (a, b, c, d) { this.i.push(a, b, c, a, c, d); };
  // A grid of (R+1) rows by C columns (C+1 unless it wraps round), made by f(r, c), as quads.
  Mesh.prototype.grid = function (R, C, f, wrap) {
    var base = this.count(), cols = wrap ? C : C + 1, r, c;
    for (r = 0; r <= R; r++) for (c = 0; c < cols; c++) { var q = f(r, c); this.v(q.p, q.n, q.m, q.u, q.w, q.ao); }
    for (r = 0; r < R; r++) for (c = 0; c < C; c++) {
      var c1 = wrap ? (c + 1) % C : c + 1, a = base + r * cols + c, b = base + r * cols + c1, d = base + (r + 1) * cols + c, e = base + (r + 1) * cols + c1;
      this.quad(a, b, e, d);
    }
    return base;
  };
  // Smooth normals from the triangles, for the vertices from `from` on.
  Mesh.prototype.normals = function (from) {
    var p = this.p, acc = new Float64Array(p.length), k, q;
    for (k = 0; k < this.i.length; k += 3) {
      var a = this.i[k] * 3, b = this.i[k + 1] * 3, c = this.i[k + 2] * 3;
      if (a < from * 3 && b < from * 3 && c < from * 3) continue;
      var f = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
      for (q = 0; q < 3; q++) { var j = this.i[k + q] * 3; acc[j] += f[0]; acc[j + 1] += f[1]; acc[j + 2] += f[2]; }
    }
    for (k = from * 3; k < p.length; k += 3) {
      var l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]);
      if (l > 0) { this.n[k] = acc[k] / l; this.n[k + 1] = acc[k + 1] / l; this.n[k + 2] = acc[k + 2] / l; }
      else if (k >= 3) { this.n[k] = this.n[k - 3]; this.n[k + 1] = this.n[k - 2]; this.n[k + 2] = this.n[k - 1]; }
      else this.n[k + 1] = 1;
    }
  };
  // Every normal pointing out of the shape (away from `c`, or along `dir` where given).
  Mesh.prototype.orient = function (from, c) {
    var p = this.p, n = this.n, s = 0, k;
    for (k = from * 3; k < p.length; k += 3) s += (p[k] - c[0]) * n[k] + (p[k + 1] - c[1]) * n[k + 1] + (p[k + 2] - c[2]) * n[k + 2];
    if (s >= 0) return;
    for (k = from * 3; k < p.length; k++) n[k] = -n[k];
    for (k = 0; k < this.i.length; k += 3) {
      if (this.i[k] >= from) { var t = this.i[k + 1]; this.i[k + 1] = this.i[k + 2]; this.i[k + 2] = t; }
    }
  };
  // Each triangle wound the way its vertices' normals face (so a drawing that lights only
  // the front of each can tell which side it's looking at).
  Mesh.prototype.fixWinding = function () {
    var p = this.p, n = this.n, I = this.i;
    for (var k = 0; k < I.length; k += 3) {
      var a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
      var g = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
      if (g[0] * (n[a] + n[b] + n[c]) + g[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + g[2] * (n[a + 2] + n[b + 2] + n[c + 2]) < 0) { var t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; }
    }
    return this;
  };
  Mesh.prototype.bounds = function () {
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (var k = 0; k < this.p.length; k += 3) for (var j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], this.p[k + j]); hi[j] = Math.max(hi[j], this.p[k + j]); }
    return { lo: lo, hi: hi };
  };

  // A closed outline through the points, smoothed (Catmull–Rom), `per` points a side.
  function spline(pts, per) {
    var out = [], n = pts.length;
    for (var i = 0; i < n; i++) {
      var p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (var k = 0; k < per; k++) {
        var t = k / per, t2 = t * t, t3 = t2 * t, q = [];
        for (var j = 0; j < 2; j++) q.push(0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3));
        out.push(q);
      }
    }
    return out;
  }
  // The outline's lowest and highest y at x.
  function spanAt(poly, x) {
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) {
        var y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
        if (y < lo) lo = y;
        if (y > hi) hi = y;
      }
    }
    return [lo, hi];
  }
  function edgeDist(poly, x, y) {
    var best = Infinity;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1];
      var t = clamp(((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = a[0] + ex * t - x, dy = a[1] + ey * t - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
    return Math.sqrt(best);
  }

  // ----- An iron's head (a cavity back) or a wedge's (a blade) -----
  // The face outline, seen square on: heel at −x, toe at +x, the leading edge along y = 0,
  // the top line sloping up to a rounded toe. y here runs up the face (along its loft).
  var IRON_OUTLINE = [[-1.18, 0], [-0.4, -0.01], [0.4, 0], [1.05, 0.04], [1.45, 0.2], [1.64, 0.6], [1.67, 1.1], [1.56, 1.62], [1.3, 1.98], [0.9, 2.1], [0.3, 1.97],
    [-0.4, 1.78], [-1.0, 1.58], [-1.32, 1.43], [-1.47, 1.15], [-1.52, 0.75], [-1.44, 0.3], [-1.32, 0.06]];
  var WEDGE_OUTLINE = [[-1.1, 0], [-0.4, -0.02], [0.4, 0], [1.0, 0.06], [1.4, 0.26], [1.62, 0.72], [1.66, 1.3], [1.55, 1.85], [1.25, 2.22], [0.8, 2.36], [0.2, 2.25],
    [-0.45, 2.0], [-1.0, 1.72], [-1.3, 1.5], [-1.45, 1.15], [-1.5, 0.75], [-1.42, 0.3], [-1.28, 0.06]];
  function ironHead(sp) {
    var wedge = sp.look === 'wedge', lf = sp.loft * DEG, sl = Math.sin(lf), cl = Math.cos(lf);
    var k = wedge ? 1 : clamp(0.94 + (sp.loft - 20) * 0.0042, 0.92, 1.06);   // long irons a little lower, short irons taller
    var poly = spline((wedge ? WEDGE_OUTLINE : IRON_OUTLINE).map(function (q) { return [q[0], q[1] * k]; }), 14);
    var xs = poly.map(function (q) { return q[0]; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var yAt0 = poly[xs.indexOf(x0)][1], yAt1 = poly[xs.indexOf(x1)][1];
    var NU = 60, NV = 52, soleW = wedge ? 0.98 : 0.72, floor = 0.11, topT = wedge ? 0.24 : 0.29, railT = 0.36;
    var badge = { x: 0.12, y: 0.98 * k, rx: 0.86, ry: 0.28 * k };
    var soleTop = function (x) { return (0.5 + 0.12 * (x - x0) / (x1 - x0)) * k; };
    // where a point (x, y) on the face is in the club's frame, and how thick the head is behind it
    var F = function (x, y) { return [x, y * cl, -y * sl]; };
    var thick = function (x, y) {
      var d = edgeDist(poly, x, y), t;
      if (wedge) return Math.max(0.2 + 0.32 * Math.exp(-Math.pow((y - 0.5) / 0.6, 2)), soleW * (1 - smooth(0, 0.34, y)));
      var sole = (soleW - y * sl * 0.85) * (1 - smooth(soleTop(x) - 0.06, soleTop(x) + 0.03, y));
      var rail = (y > soleTop(x) ? (x > 0.9 ? railT : topT) : railT) * (1 - smooth(0.17, 0.27, d));
      t = Math.max(floor, sole, rail);
      var e = Math.pow((x - badge.x) / badge.rx, 2) + Math.pow((y - badge.y) / badge.ry, 2);
      if (e < 1.25) t = Math.max(t, floor + 0.045 * (1 - smooth(0.85, 1.12, e)));
      return t;
    };
    var inBadge = function (x, y) { return !wedge && Math.pow((x - badge.x) / badge.rx, 2) + Math.pow((y - badge.y) / badge.ry, 2) < 1 && y > soleTop(x) + 0.05; };
    var colX = function (u) { return lerp(x0, x1, 0.5 - 0.5 * Math.cos(Math.PI * u)); };
    var span = function (x, u) { if (u <= 0) return [yAt0, yAt0]; if (u >= 1) return [yAt1, yAt1]; return spanAt(poly, x); };
    var rowV = function (r) { var v = r / NV; return v < 0.5 ? 0.5 * Math.pow(2 * v, 1.25) : 1 - 0.5 * Math.pow(2 - 2 * v, 1.6); };
    var mesh = new Mesh(), b0, b1;
    // the face: flat, a single row of quads across it, with its coordinates for the grooves
    b0 = mesh.count();
    mesh.grid(1, NU, function (r, c) {
      var u = c / NU, x = colX(u), s = span(x, u), y = r ? s[1] : s[0];
      return { p: F(x, y), n: [0, sl, cl], m: MAT.face, u: x, w: y, ao: 1 };
    });
    // the back: the cavity, the rails round it and the sole bar (or a wedge's muscle)
    b1 = mesh.count();
    mesh.grid(NV, NU, function (r, c) {
      var u = c / NU, x = colX(u), s = span(x, u), y = lerp(s[0], s[1], rowV(r)), t = thick(x, y), f = F(x, y);
      var cav = !wedge && t < floor + 0.06 && y > soleTop(x), ao = cav ? 0.62 + 0.3 * smooth(0.05, 0.45, edgeDist(poly, x, y)) : 1;
      return { p: [f[0], f[1], f[2] - t], m: inBadge(x, y) ? MAT.badge : cav ? MAT.cavity : MAT.satin, u: (x - badge.x) / badge.rx, w: (y - badge.y) / badge.ry, ao: ao };
    });
    mesh.normals(b1);
    mesh.orient(b1, [0, 1, 6]);
    // the walls all round, face edge to back edge: the sole underneath (cambered, with a
    // wedge's bounce), the top line and the toe rounded over
    var loop = [], c;
    for (c = 0; c <= NU; c++) loop.push({ u: c / NU, top: false });
    for (c = NU - 1; c >= 1; c--) loop.push({ u: c / NU, top: true });
    var WR = 6, b2 = mesh.count();
    mesh.grid(WR, loop.length, function (r, i) {
      var L = loop[i], x = colX(L.u), s = span(x, L.u), y = L.top ? s[1] : s[0], t = thick(x, y), f = F(x, y), w = r / WR;
      var p = [f[0], f[1], f[2] - t * w];
      var sole = !L.top && L.u > 0.04 && L.u < 0.96;
      if (sole) p[1] -= (wedge ? 0.09 * Math.sin(Math.PI * Math.pow(w, 0.8)) : 0.035 * Math.sin(Math.PI * w)) + (wedge ? 0.05 * w : 0);
      else {
        var j = (i + 1) % loop.length, h = (i - 1 + loop.length) % loop.length;
        var xa = colX(loop[j].u), sa = span(xa, loop[j].u), xb = colX(loop[h].u), sb = span(xb, loop[h].u);
        var ta = [xa - xb, (loop[j].top ? sa[1] : sa[0]) - (loop[h].top ? sb[1] : sb[0])], tl = Math.hypot(ta[0], ta[1]) || 1;
        var out = [ta[1] / tl, -ta[0] / tl], bul = 0.045 * Math.sin(Math.PI * w);
        p = add(p, [out[0] * bul, out[1] * bul * cl, -out[1] * bul * sl]);
      }
      return { p: p, m: sole ? MAT.satin : MAT.chrome, ao: 1 };
    }, true);
    mesh.normals(b2);
    mesh.orient(b2, [0.1, 0.75 * k, -0.35]);
    // the hosel: a neck rising from the heel along the shaft, flared where it meets the head
    var lie = sp.lie * DEG, axis = [-Math.cos(lie), Math.sin(lie), 0], base = [x0 + 0.42, 0.28, -0.24];
    tube(mesh, base, axis, [[0, 0.38], [0.3, 0.36], [0.75, 0.31], [1.3, 0.285], [2.3, 0.26], [2.42, 0.255]], 28, MAT.chrome);
    var face = { center: F(0.05, 0.8 * k), normal: [0, sl, cl] };
    var minY = 0;
    for (var q = 1; q < b2 * 3 + 0; q += 3) minY = Math.min(minY, mesh.p[q]);
    for (q = b2 * 3 + 1; q < mesh.p.length; q += 3) minY = Math.min(minY, mesh.p[q]);
    if (minY < 0) { for (q = 1; q < mesh.p.length; q += 3) mesh.p[q] -= minY; base = add(base, [0, -minY, 0]); face.center = add(face.center, [0, -minY, 0]); }
    mesh.fixWinding();
    return { mesh: mesh, hoselTop: add(base, mul(axis, 2.42)), axis: axis, face: face, size: [x1 - x0, 2.1 * k] };
  }

  // A surface of revolution along `axis` from `base`: prof is [[distance along, radius], …].
  function tube(mesh, base, axis, prof, segs, mat, opts) {
    opts = opts || {};
    var a = nrm(axis), ref = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], e1 = nrm(cross(a, ref)), e2 = cross(a, e1);
    var b = mesh.count();
    for (var i = 0; i < prof.length; i++) {
      var t = prof[i][0], r = prof[i][1], m = typeof prof[i][2] === 'number' ? prof[i][2] : mat;
      var ip = Math.max(0, i - 1), inx = Math.min(prof.length - 1, i + 1), dr = (prof[inx][1] - prof[ip][1]) / ((prof[inx][0] - prof[ip][0]) || 1);
      for (var s = 0; s < segs; s++) {
        var ang = 2 * Math.PI * s / segs, rad = add(mul(e1, Math.cos(ang)), mul(e2, Math.sin(ang)));
        var p = add(add(base, mul(a, t)), mul(rad, r)), n = nrm(sub(rad, mul(a, dr)));
        mesh.v(p, n, m, t, s / segs, 1);
      }
    }
    for (i = 0; i < prof.length - 1; i++) for (s = 0; s < segs; s++) {
      var s1 = (s + 1) % segs, p0 = b + i * segs;
      mesh.quad(p0 + s, p0 + s1, p0 + segs + s1, p0 + segs + s);
    }
    if (opts.cap) {
      var last = prof[prof.length - 1], c = mesh.v(add(base, mul(a, last[0])), a, opts.capMat == null ? mat : opts.capMat, 0, 0, 1), top = b + (prof.length - 1) * segs, rim = [];
      for (s = 0; s < segs; s++) rim.push(mesh.v([mesh.p[(top + s) * 3], mesh.p[(top + s) * 3 + 1], mesh.p[(top + s) * 3 + 2]], a, opts.capMat == null ? mat : opts.capMat, 0, 0, 1));
      for (s = 0; s < segs; s++) mesh.tri(c, rim[s], rim[(s + 1) % segs]);
    }
    return b;
  }

  // ----- A driver's, a fairway wood's or a hybrid's head -----
  // A rounded body (wider and taller at the face, the crown sloping to the back, the sole
  // flat with soft edges) cut at the front by the face, which bulges and rolls a little.
  var WOOD = {
    driver: { W: 4.75, D: 4.6, ys: 1.18, Hc: 2.66, Hb: 1.4, fw: 4.05, yfc: 1.3, Rb: 12, Rr: 10, hosel: 1.55 },
    wood: { W: 4.0, D: 3.45, ys: 0.68, Hc: 1.58, Hb: 0.95, fw: 3.55, yfc: 0.74, Rb: 11, Rr: 9, hosel: 1.25 },
    hybrid: { W: 3.7, D: 2.75, ys: 0.74, Hc: 1.72, Hb: 1.06, fw: 3.25, yfc: 0.8, Rb: 10, Rr: 8, hosel: 1.6 }
  };
  function woodHead(sp) {
    var o = WOOD[sp.kind] || WOOD.wood, lf = sp.loft * DEG, tl = Math.tan(lf);
    var zc = -o.D / 2, zB = -o.D, ax0 = o.W / 2;
    // the body's surface along a direction from its centre (0, ys, zc): found by halving
    var body = function (dir) {
      var lo = 0, hi = 4;
      for (var it = 0; it < 18; it++) {
        var r = (lo + hi) / 2, x = dir[0] * r, y = dir[1] * r, z = zc + dir[2] * r;
        var f = clamp((z - zB) / o.D, 0, 1), fs = f * f * (3 - 2 * f);
        var ax = ax0 * lerp(0.8, 1, Math.min(1, fs * 1.35)), ayu = lerp(o.Hb - o.ys, o.Hc - o.ys, fs), ayd = o.ys, az = o.D / 2;
        var v = Math.pow(Math.abs(x / ax), 2.35) + Math.pow(Math.abs(y / (y > 0 ? ayu : ayd)), y > 0 ? 2.1 : 3.6) + Math.pow(Math.abs((z - zc) / az), z > zc ? 3.1 : 2.25);
        if (v > 1) hi = r; else lo = r;
      }
      var R = (lo + hi) / 2;
      return [dir[0] * R, o.ys + dir[1] * R, zc + dir[2] * R];
    };
    var dirOf = function (al, th) { return [Math.sin(al) * Math.cos(th), Math.sin(al) * Math.sin(th), Math.cos(al)]; };
    // the face: a plane through the front, set back until it's as wide as a real face
    var zf0 = 0, faceZ = function (x, y) { return zf0 - (y - o.yfc) * tl - x * x / (2 * o.Rb) - (y - o.yfc) * (y - o.yfc) / (2 * o.Rr); };
    var front = function (p) { return p[2] - faceZ(p[0], p[1]); };
    var NT = 80, NF = 12, NB = 44, cuts = [], i, k;
    var findCuts = function () {
      cuts = [];
      for (i = 0; i < NT; i++) {
        var th = 2 * Math.PI * i / NT, lo = 0, hi = Math.PI * 0.75;
        if (front(body(dirOf(0, th))) <= 0) { cuts.push(0.02); continue; }
        for (var it = 0; it < 20; it++) { var mid = (lo + hi) / 2; if (front(body(dirOf(mid, th))) > 0) lo = mid; else hi = mid; }
        cuts.push((lo + hi) / 2);
      }
    };
    var lo = -1.2, hi = 0;
    for (var it = 0; it < 16; it++) {
      zf0 = (lo + hi) / 2;
      findCuts();
      var xs = cuts.map(function (a, j) { return body(dirOf(a, 2 * Math.PI * j / NT))[0]; });
      if (Math.max.apply(null, xs) - Math.min.apply(null, xs) > o.fw) lo = zf0; else hi = zf0;
    }
    zf0 = (lo + hi) / 2;
    findCuts();
    var rim = cuts.map(function (a, j) { return body(dirOf(a, 2 * Math.PI * j / NT)); });
    var fc = [0, 0, 0];
    rim.forEach(function (p) { fc[0] += p[0] / NT; fc[1] += p[1] / NT; });
    fc[2] = faceZ(fc[0], fc[1]);
    var mesh = new Mesh();
    // the face: rings from its middle out to the rim
    var bf = mesh.count();
    mesh.grid(NF, NT, function (r, j) {
      var t = r / NF, x = lerp(fc[0], rim[j][0], t), y = lerp(fc[1], rim[j][1], t);
      return { p: [x, y, faceZ(x, y)], m: MAT.woodFace, u: x, w: y - o.yfc, ao: 1 };
    }, true);
    mesh.normals(bf);
    mesh.orient(bf, [fc[0], fc[1], fc[2] - 6]);
    // the body: from the rim back over the crown, the skirt and the sole to the back
    var bb = mesh.count();
    mesh.grid(NB, NT, function (r, j) {
      var t = r / NB, al = lerp(cuts[j], Math.PI, Math.pow(t, 1.12)), p = body(dirOf(al, 2 * Math.PI * j / NT));
      return { p: p, m: MAT.woodBody, u: p[0], w: p[2], ao: 1 };
    }, true);
    mesh.normals(bb);
    mesh.orient(bb, [0, o.ys, zc]);
    // the hosel: where the shaft goes in near the heel, with an adjustable sleeve
    var lie = sp.lie * DEG, axis = [-Math.cos(lie), Math.sin(lie), 0], hx = -ax0 + (sp.kind === 'driver' ? 0.62 : 0.52), hz = -0.42;
    var top = body(nrm([hx, 4, hz - zc]));
    var base = [hx + 0.06, top[1] - 0.25, hz];
    tube(mesh, base, axis, [[0, 0.36], [0.3, 0.33], [o.hosel * 0.55, 0.3], [o.hosel * 0.6, 0.302, MAT.adapter], [o.hosel - 0.05, 0.29, MAT.adapter], [o.hosel, 0.27, MAT.adapter]], 28, MAT.woodBody);
    mesh.fixWinding();
    return { mesh: mesh, hoselTop: add(base, mul(axis, o.hosel)), axis: axis, face: { center: [fc[0], fc[1], fc[2]], normal: nrm([0, Math.sin(lf), Math.cos(lf)]) }, size: [o.W, o.Hc], body: o };
  }

  // The ferrule, shaft and grip up from the hosel's top: steel (with its steps) or graphite.
  function shaftMesh(mesh, sp, top, axis) {
    var steel = sp.shaft === 'steel', r0 = steel ? 0.178 : 0.168, L = Math.max(20, sp.length - 3.2), grip = 10.5;
    tube(mesh, top, axis, [[0, 0.262], [0.12, 0.262, MAT.gold], [0.17, 0.258, MAT.gold], [0.2, 0.255], [0.62, 0.21], [0.72, r0 + 0.008]], 24, MAT.ferrule);
    var prof = [[0.7, r0]], steps = steel ? [6.5, 9, 11.5, 14, 16.5] : [], i;
    for (i = 0; i < steps.length; i++) { var rr = r0 + 0.012 * (i + 1); prof.push([steps[i], rr - 0.006], [steps[i] + 0.12, rr]); }
    prof.push([L - grip, steel ? 0.3 : 0.29]);
    tube(mesh, top, axis, prof, 20, steel ? MAT.steel : MAT.graphite);
    tube(mesh, top, axis, [[L - grip - 0.4, 0.31], [L - grip, 0.43], [L - 1.5, 0.46], [L - 0.2, 0.5], [L, 0.5]], 20, MAT.grip, { cap: true });
  }

  // The whole club: head, hosel, ferrule, shaft and grip, with where its face is.
  function clubMesh(sp) {
    var h = sp.kind === 'driver' || sp.kind === 'wood' || sp.kind === 'hybrid' ? woodHead(sp) : ironHead(sp);
    shaftMesh(h.mesh, sp, h.hoselTop, h.axis);
    h.mesh.fixWinding();
    return h;
  }

  // ----- The ball, a tee, grass, a divot -----
  // A sphere from an icosahedron, split `n` times; its vertices also set the dimples.
  function icosphere(n) {
    var t = (1 + Math.sqrt(5)) / 2, v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
    var f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (var s = 0; s < n; s++) {
      var mid = {}, nf = [];
      var m = function (a, b) { var k = a < b ? a + '_' + b : b + '_' + a; if (mid[k] == null) { mid[k] = v.length; v.push(nrm(mul(add(v[a], v[b]), 0.5))); } return mid[k]; };
      f.forEach(function (q) { var a = m(q[0], q[1]), b = m(q[1], q[2]), c = m(q[2], q[0]); nf.push([q[0], a, c], [q[1], b, a], [q[2], c, b], [a, b, c]); });
      f = nf;
    }
    return { v: v, f: f };
  }
  // Dimple centres: an icosahedral layout (as many real balls use), 362 of them.
  function dimples() {
    var t = (1 + Math.sqrt(5)) / 2, base = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
    var f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    var N = 6, seen = {}, out = [];
    f.forEach(function (q) {
      for (var i = 0; i <= N; i++) for (var j = 0; j <= N - i; j++) {
        var a = (N - i - j) / N, b = i / N, c = j / N, p = nrm(add(add(mul(base[q[0]], a), mul(base[q[1]], b)), mul(base[q[2]], c)));
        var key = p.map(function (x) { return Math.round(x * 1e4); }).join(',');
        if (!seen[key]) { seen[key] = 1; out.push(p); }
      }
    });
    return out;
  }
  function ballMesh() {
    var s = icosphere(4), mesh = new Mesh();
    s.v.forEach(function (p) { mesh.v(mul(p, BALL_R), p, MAT.ball, 0, 0, 1); });
    s.f.forEach(function (q) { mesh.tri(q[0], q[1], q[2]); });
    return mesh.fixWinding();
  }
  // A wooden tee, its cup at the ball's bottom (`top` in above the ground).
  function teeMesh(top) {
    var mesh = new Mesh(), up = [0, 1, 0], L = 2.75;
    tube(mesh, [0, top - L, 0], up, [[0, 0.0], [0.25, 0.06], [0.7, 0.085], [L - 0.42, 0.095], [L - 0.2, 0.15], [L - 0.04, 0.215], [L, 0.22]], 18, MAT.tee);
    var c = mesh.v([0, top - 0.07, 0], up, MAT.tee, 0, 0, 0.8), rim = [];
    for (var s = 0; s < 18; s++) { var a = 2 * Math.PI * s / 18; rim.push(mesh.v([0.22 * Math.cos(a), top, 0.22 * Math.sin(a)], nrm([-Math.cos(a) * 0.4, 1, -Math.sin(a) * 0.4]), MAT.tee, 0, 0, 1)); }
    for (s = 0; s < 18; s++) mesh.tri(c, rim[(s + 1) % 18], rim[s]);
    return mesh.fixWinding();
  }
  // The grass round the ball, by lie: how tall it stands (in, from and to), how wide a blade is and
  // in how many pieces it bends, how many blades deep it looks, how far it lies down the line (a mown
  // fairway's does), and how its darkest and brightest blades compare with the ground. None in sand.
  var TURF = {
    tee: { h: [0.3, 0.5], w: 0.046, seg: 2, deep: 3, lay: 0.22 }, fairway: { h: [0.32, 0.56], w: 0.046, seg: 2, deep: 3, lay: 0.26 }, fringe: { h: [0.44, 0.74], w: 0.05, seg: 2, deep: 3, lay: 0.14 },
    green: { h: [0.13, 0.21], w: 0.034, seg: 1, deep: 1.2, lay: 0.2 }, rough: { h: [1.2, 2.9], w: 0.1, seg: 4, deep: 6, lay: 0, tone: [0.82, 1.28] }, trees: { h: [0.6, 1.9], w: 0.09, seg: 3, deep: 3.2, lay: 0, tone: [0.82, 1.28] } };
  // Where a clip's camera sees turf, and how many blades cover it: { blade: [from, to, width,
  // pieces], field: [the way it looks, half the spread, from, to (in, from under the camera)], n (the
  // blades that stand still), patch: [x, z, half its width, half its length] (round the ball, and the
  // divot's scar), near (its blades), lay, tone }. Thinner farther off, where each square inch is smaller in
  // the picture. cam: in inches; aspect: the picture's width over its height; scar: the swing's.
  function turfPlan(lie, cam, aspect, scar) {
    var o = TURF[lie];
    if (!o) return null;
    var F = Math.tan(cam.vfov / 2), p = -cam.pitch, hc = Math.max(2, cam.pos[1]), k = o.deep * hc / (o.w * (o.h[0] + o.h[1]) / 2);
    var half = Math.min(1.5, Math.atan(F * aspect / Math.max(0.2, Math.cos(p) - F * Math.sin(p))) + 0.07), from = Math.max(1.5, hc / Math.tan(clamp(p + cam.vfov / 2, 0.2, 1.4)) * 0.85), to = 64;
    var z0 = -3.3, z1 = 3.3, x = 0;
    if (scar) { z0 = Math.min(z0, scar[1] - scar[2] - 0.5); z1 = Math.max(z1, scar[1] + scar[2] + 0.5); x = scar[0] / 2; }
    var rx = 3.3 + Math.abs(x), rz = (z1 - z0) / 2, d = Math.hypot(cam.pos[0], cam.pos[2]);
    return { blade: [o.h[0], o.h[1], o.w, o.seg], field: [cam.yaw, half, from, to], n: Math.min(70000, Math.round(k * 2 * half * (to - from))),
      patch: [x, (z0 + z1) / 2, rx, rz], near: Math.min(9000, Math.round(k / d * Math.PI * rx * rz)), lay: o.lay, tone: o.tone || [0.92, 1.5] };
  }
  // A divot: a pelt of turf with ragged edges, w across and d long (in), its grass standing on h of
  // earth, thickest in the middle.
  function divotMesh(w, d, h) {
    var mesh = new Mesh(), R = rng(23), N = 26, rim = [], a, k, q;
    var edge = function (t) { return 1 + 0.13 * Math.sin(3 * t + 1) + 0.09 * Math.sin(7 * t + 2.4) + 0.05 * Math.sin(13 * t); };
    for (k = 0; k < N; k++) { a = 2 * Math.PI * k / N; rim.push([w / 2 * edge(a) * Math.cos(a), d / 2 * edge(a) * Math.sin(a)]); }
    var top = mesh.v([0, h, 0], [0, 1, 0], MAT.turf, 0, 0, 1), under = mesh.v([0, -h * 0.55, 0], [0, -1, 0], MAT.soil, 0, 0, 1);
    var ring = function (y, r, n, mat) { return rim.map(function (p) { var l = Math.hypot(p[0], p[1]) || 1; return mesh.v([p[0] * r, y, p[1] * r], nrm([n[0] * p[0] / l, n[1], n[0] * p[1] / l]), mat, 0, 0, 1); }); };
    var r0 = ring(h, 1, [0, 1], MAT.turf), r1 = ring(h, 1, [1, 0.2], MAT.soil), r2 = ring(h * 0.35, 0.94, [1, -0.6], MAT.soil), r3 = ring(-h * 0.25, 0.62, [0.4, -1], MAT.soil);
    for (k = 0; k < N; k++) {
      q = (k + 1) % N;
      mesh.tri(top, r0[q], r0[k]); mesh.quad(r1[k], r1[q], r2[q], r2[k]); mesh.quad(r2[k], r2[q], r3[q], r3[k]); mesh.tri(under, r3[k], r3[q]);
    }
    for (var b = 0; b < 460 * w * d / 4.4; b++) {
      a = R() * 2 * Math.PI;
      var rr = Math.sqrt(R()), x = w / 2 * edge(a) * rr * Math.cos(a), z = d / 2 * edge(a) * rr * Math.sin(a), hb = lerp(0.3, 0.55, R()), ww = 0.026 * lerp(0.7, 1.3, R()), f = R() * Math.PI, la = R() * 2 * Math.PI, ln = lerp(0.1, 0.8, R()), tone = R(), side = [Math.cos(f), 0, Math.sin(f)], prev = null;
      for (k = 0; k < 3; k++) {
        var t = k / 2, c = [x + Math.cos(la) * hb * ln * t * t, h + hb * t * (1 - 0.25 * ln * t), z + Math.sin(la) * hb * ln * t * t], n = nrm(cross(side, [Math.cos(la) * ln * 2 * t, 1, Math.sin(la) * ln * 2 * t])), s0 = ww * (1 - 0.85 * t);
        var v = [mesh.v(add(c, mul(side, -s0)), n, MAT.blade, tone, t, 1), mesh.v(add(c, mul(side, s0)), n, MAT.blade, tone, t, 1)];
        if (prev) mesh.quad(prev[0], prev[1], v[1], v[0]);
        prev = v;
      }
    }
    return mesh.fixWinding();
  }

  // ---------------------------------------------------------------------------
  // The swing: where the club, the ball and what flies up are at each moment of swing time
  // s (seconds, impact at 0), and the clip's slow motion (time on screen to swing time).
  // ---------------------------------------------------------------------------
  // Smooth, never-reversing curve through [time on screen, swing time] keys (monotone
  // cubic), so the clip eases in and out of its slow motion.
  function pchip(keys) {
    var n = keys.length, x = keys.map(function (k) { return k[0]; }), y = keys.map(function (k) { return k[1]; }), h = [], d = [], m = new Array(n), i;
    for (i = 0; i < n - 1; i++) { h[i] = x[i + 1] - x[i]; d[i] = (y[i + 1] - y[i]) / h[i]; }
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else { var w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
    }
    return function (t) {
      if (t <= x[0]) return y[0];
      if (t >= x[n - 1]) return y[n - 1] + m[n - 1] * (t - x[n - 1]);
      for (i = 0; i < n - 2 && t > x[i + 1]; i++);
      var u = (t - x[i]) / h[i], u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * y[i] + (u3 - 2 * u2 + u) * h[i] * m[i] + (3 * u2 - 2 * u3) * y[i + 1] + (u3 - u2) * h[i] * m[i + 1];
    };
  }

  // The swing for a club (sp, from spec) and its head (from clubMesh), for a shot:
  //   o: { speedMph (the ball's), launchDeg, startDeg (where it starts, + right), spinRpm,
  //   power (a full swing 1, a chip less), lie, teed, mis ('fat', 'thin', 'toe', 'heel',
  //   'shank'), pathDeg (+ in-to-out), faceDeg (+ open), seed }
  // The club turns as one piece about the swing's centre, in a plane tilted toward the
  // golfer (his lead arm and the club in line), with its face square to the arc and
  // turning closed through impact; it meets the ball with the face's middle (or where the
  // mis-hit was), coming down on it (irons) or up (a driver off a tee).
  function swing(sp, head, o) {
    o = o || {};
    var hand = sp.hand, lie = o.lie || 'fairway', teed = !!o.teed, mis = o.mis || null, R0 = rng(o.seed || 11);
    var power = clamp(isNum(o.power) ? o.power : 1, 0.12, 1.1), full = Math.min(1, power);
    var speed = isNum(o.speedMph) && o.speedMph > 3 ? o.speedMph : 80, vBall = speed * 17.6;
    var smash = mis === 'fat' ? sp.smash * 0.72 : mis === 'thin' ? sp.smash * 0.92 : mis ? sp.smash * 0.86 : sp.smash;
    var vClub = Math.max(250, vBall / smash);
    var R = sp.R * 36 * (power < 0.6 ? lerp(0.86, 1, power / 0.6) : 1);
    var theta = sp.plane * DEG, attack = ((teed && sp.kind === 'driver') ? 3 : sp.attack + (mis === 'fat' ? -3 : mis === 'thin' ? 2.5 : 0)) * DEG;
    var path = clamp(o.pathDeg || 0, -12, 12) * DEG, faceA = clamp(o.faceDeg || 0, -12, 12) * DEG;
    var ballY = teed ? BALL_R + (sp.kind === 'driver' ? sp.tee : sp.kind === 'wood' || sp.kind === 'hybrid' ? sp.tee : 0.22)
      : lie === 'bunker' ? BALL_R - 0.3 : lie === 'rough' || lie === 'trees' ? BALL_R - 0.32 : lie === 'green' ? BALL_R : BALL_R + 0.08;
    var ball0 = [0, ballY, 0];
    var f = [hand * Math.sin(path), 0, Math.cos(path)], right = [f[2], 0, -f[0]], g = mul(right, -hand);
    var up = add(mul(g, Math.cos(theta)), [0, Math.sin(theta), 0]), e1 = mul(up, -1), e2 = f, nAx = cross(e1, e2);
    var phiI = Math.atan(Math.tan(attack) / Math.sin(theta));
    var Mir = hand < 0 ? [-1, 0, 0, 0, 1, 0, 0, 0, 1] : I3;
    var Q = mm(rot([0, 1, 0], hand * faceA), mm(rot([1, 0, 0], (sp.lean || 0) * DEG), Mir));
    var nf = mv(Q, head.face.normal), fcW = mv(Q, head.face.center);
    var toe = mv(Q, [1, 0, 0]);
    var strike = mis === 'thin' ? [0, 0.55, 0] : mis === 'toe' ? mul(toe, -0.55) : mis === 'heel' ? mul(toe, 0.45) : mis === 'shank' ? mul(toe, 1.25) : mis === 'fat' ? [0, -0.15, 0] : [0, 0, 0];
    var T0 = add(sub(sub(ball0, mul(nf, BALL_R)), fcW), strike);
    var I = add(fcW, T0), C = sub(I, mul(add(mul(e1, Math.cos(phiI)), mul(e2, Math.sin(phiI))), R));
    // swing angle against swing time: a backswing, a downswing that speeds up to the
    // club's speed at impact, and a follow-through that winds down to a finish
    var omega = vClub / R, phiTop = -(1.25 + 2.85 * full), dPhi = phiI - phiTop;
    var Td = clamp(1.8 * dPhi / omega, 0.18, 0.62), kk = omega * Td / dPhi, ca = 3 - kk, cb = kk - 2;
    var Tb = lerp(0.42, 0.78, full), phiAddr = phiI - 0.75 / R;
    var phiEnd = phiI + 2.0 + 2.3 * full, tau = (phiEnd - phiI) / omega;
    function phiAt(s) {
      if (s >= 0) return phiI + omega * tau * (1 - Math.exp(-s / tau));
      if (s >= -Td) { var u = (s + Td) / Td; return phiTop + dPhi * (ca * u * u + cb * u * u * u); }
      var w = clamp((s + Td + Tb) / Tb, 0, 1);
      return lerp(phiAddr, phiTop, w * w * (3 - 2 * w));
    }
    var hinge = head.hoselTop, sAxis = head.axis;
    // the club's pose: rotation (club inches to world inches, mirrored for a left-hander)
    // and where its origin is, both in inches round the ball
    function clubAt(s) {
      var ph = phiAt(s), Rz = rot(nAx, ph - phiI), rel = rot(sAxis, -0.5 * clamp(ph - phiI, -1.2, 1.2));
      var M = mm(mm(Rz, Q), rel), t = add(C, mv(Rz, sub(T0, C)));
      t = add(t, mv(mm(Rz, Q), sub(hinge, mv(rel, hinge))));
      if (lie === 'bunker') t = add(t, [0, 0.55 * (1 - smooth(-(Td + Tb), -(Td + Tb) + 0.12, s)), 0]);
      return { M: M, t: t, phi: ph, head: add(mv(M, head.face.center), t) };
    }
    // the ball: squashed on the face for half a millisecond, then off at its speed, launch
    // and start line, spinning back
    var la = (isNum(o.launchDeg) ? o.launchDeg : 12) * DEG, st = (isNum(o.startDeg) ? clamp(o.startDeg, -25, 25) : 0) * DEG;
    var vdir = [Math.cos(la) * Math.sin(st), Math.sin(la), Math.cos(la) * Math.cos(st)], v0 = mul(vdir, vBall), tc = 0.00045;
    var spinAx = nrm(cross(vdir, [0, 1, 0])), spinW = (isNum(o.spinRpm) ? o.spinRpm : sp.spin * lerp(0.45, 1, full)) * 2 * Math.PI / 60;
    function ballAt(s) {
      if (s <= 0) return { p: ball0, squash: 0, spin: 0, dir: nf };
      if (s < tc) { var u = s / tc; return { p: add(ball0, mul(v0, u * u * tc / 2)), squash: Math.sin(Math.PI * u), spin: 0, dir: nf }; }
      var t = s - tc;
      return { p: add(add(ball0, mul(v0, tc / 2 + t)), [0, -0.5 * G_IN * t * t, 0]), squash: 0, spin: spinW * t, dir: nf };
    }
    // what flies up at impact: a divot and grass off an iron, sand from a bunker, cut grass
    // from the rough, the tee off a driver
    var parts = [], divot = null, teeFly = null, fwd = [f[0], 0, f[2]];
    var spray = function (n, kind, o2) {
      for (var i = 0; i < n; i++) {
        var a = (R0() - 0.5) * o2.spread, el = lerp(o2.el[0], o2.el[1], R0()) * DEG, sp2 = lerp(o2.v[0], o2.v[1], R0()) * vClub;
        var dir = add(mul(add(mul(fwd, Math.cos(a)), mul([fwd[2], 0, -fwd[0]], Math.sin(a))), Math.cos(el)), [0, Math.sin(el), 0]);
        var p0 = add(o2.at, [(R0() - 0.5) * o2.box[0], R0() * o2.box[1], (R0() - 0.5) * o2.box[2]]);
        parts.push({ kind: kind, p0: add(p0, mul(fwd, o2.ahead * R0())), v: mul(dir, sp2), s0: o2.s0 + R0() * o2.ds, size: lerp(o2.size[0], o2.size[1], R0()), tone: R0(), drag: o2.drag || 0 });
      }
    };
    var low = [0, 0, 0], down = sp.kind === 'iron' || sp.kind === 'wedge';
    if (lie === 'bunker') {
      spray(1400, 'sand', { at: add(low, mul(fwd, -1.4)), box: [3, 0.3, 3.5], ahead: 3.5, spread: 1.6, el: [18, 80], v: [0.06, 0.55], s0: -0.0007, ds: 0.005, size: [0.025, 0.08] });
      spray(80, 'cloud', { at: add(low, mul(fwd, -0.6)), box: [2.6, 0.8, 3.4], ahead: 2.5, spread: 1.8, el: [12, 75], v: [0.03, 0.2], s0: 0, ds: 0.008, size: [0.7, 1.8], drag: 0.2 });
    } else if (lie === 'rough' || lie === 'trees') {
      spray(170, 'grass', { at: low, box: [2.6, 1.2, 2.5], ahead: 3, spread: 1.3, el: [12, 60], v: [0.06, 0.32], s0: -0.0004, ds: 0.003, size: [0.25, 0.6] });
    } else if (!teed && (down || mis === 'fat') && lie !== 'green') {
      var big = mis === 'fat' ? 1.6 : sp.look === 'wedge' ? 1.15 : 1;
      divot = { p0: add(mul(fwd, mis === 'fat' ? -0.8 : 1.8), [0, -0.3, 0]), v: add(mul(fwd, vClub * 0.1 * big), [(R0() - 0.5) * 24, vClub * 0.05, 0]), s0: mis === 'fat' ? -0.0005 : 0.0016,
        w: [lerp(-14, 14, R0()), lerp(-6, 6, R0()), 18 + 14 * R0()], size: [1.5 * big, 2.9 * big, 0.26], yaw: Math.atan2(fwd[0], fwd[2]) };
      spray(70, 'grass', { at: add(low, mul(fwd, 0.5)), box: [1.6, 0.3, 2.5], ahead: 2.5, spread: 1.0, el: [10, 55], v: [0.08, 0.36], s0: 0.0006, ds: 0.003, size: [0.18, 0.4] });
      spray(36, 'soil', { at: add(low, mul(fwd, 1)), box: [1.4, 0.2, 2], ahead: 2, spread: 1.1, el: [15, 60], v: [0.06, 0.3], s0: 0.0008, ds: 0.003, size: [0.05, 0.12] });
    } else if (teed) {
      if (sp.kind === 'driver' || sp.kind === 'wood') teeFly = { v: add(mul(fwd, vClub * 0.035), [hand * 8 * (R0() - 0.3), vClub * 0.02, 0]), s0: 0.0002, w: [lerp(-60, 60, R0()), 0, 80 + 60 * R0()] };
      spray(18, 'grass', { at: low, box: [1.2, 0.2, 1.5], ahead: 1.5, spread: 1.0, el: [8, 40], v: [0.03, 0.12], s0: 0.0002, ds: 0.002, size: [0.15, 0.3] });
    } else spray(14, 'grass', { at: low, box: [1, 0.2, 1.4], ahead: 1.2, spread: 1.0, el: [8, 40], v: [0.03, 0.1], s0: 0.0003, ds: 0.002, size: [0.12, 0.25] });
    function partsAt(s) {
      var out = [];
      for (var i = 0; i < parts.length; i++) {
        var q = parts[i], t = s - q.s0;
        if (t <= 0) continue;
        var p;
        if (q.drag) { var k = q.drag, e = 1 - Math.exp(-t / k); p = add(add(q.p0, mul(q.v, k * e)), [0, -40 * t * t, 0]); }
        else { var tl = (q.v[1] + Math.sqrt(q.v[1] * q.v[1] + 2 * G_IN * Math.max(0, q.p0[1]))) / G_IN, tt = Math.min(t, tl); p = add(add(q.p0, mul(q.v, tt)), [0, -0.5 * G_IN * tt * tt, 0]); }
        if (p[1] < 0) p[1] = 0;
        out.push({ q: q, p: p, t: t });
      }
      return out;
    }
    function divotAt(s) {
      if (!divot || s < divot.s0) return null;
      // out of its hole and up, until it comes down on the turf (or never gets out of it)
      var t = s - divot.s0, vy = divot.v[1], y0 = divot.p0[1], disc = vy * vy + 2 * G_IN * y0, tl = disc > 0 ? (vy + Math.sqrt(disc)) / G_IN : Infinity, tt = Math.min(t, tl);
      var p = add(add(divot.p0, mul(divot.v, tt)), [0, -0.5 * G_IN * tt * tt, 0]);
      return { p: p, M: mm(rot(divot.w, len(divot.w) * tt), rot([0, 1, 0], divot.yaw)), size: divot.size };
    }
    function teeAt(s) {
      if (!teeFly || s < teeFly.s0) return { d: [0, 0, 0], M: I3 };
      var t = s - teeFly.s0;
      return { d: add(mul(teeFly.v, t), [0, -0.5 * G_IN * t * t, 0]), M: rot(teeFly.w, len(teeFly.w) * t) };
    }
    // the clip's timing: the address, the takeaway until the club's out of the shot, a jump
    // through the top, then slower and slower into impact, and out again
    var sTake = -(Td + Tb), sAddr = sTake - 0.22, sOut = sTake + 0.36 * Tb, sIn = -clamp(30 / vClub, 0.006, 0.06);
    var keys = [[0, sAddr], [0.22, sTake], [0.52, sOut], [0.64, sIn], [0.86, -0.0011], [1.1, 0.0011], [1.4, 0.013], [1.66, 0.13]];
    var warp = pchip(keys);
    return { sp: sp, head: head, clubAt: clubAt, ballAt: ballAt, partsAt: partsAt, divotAt: divotAt, teeAt: teeAt, warp: warp, duration: keys[keys.length - 1][0],
      phiAt: phiAt, ball0: ball0, scar: divot ? [divot.p0[0] + fwd[0] * divot.size[1] / 2, divot.p0[2] + fwd[2] * divot.size[1] / 2, divot.size[1]] : null, scarFrom: divot ? divot.s0 : 0, impact: { phi: phiI, point: I, normal: nf, vdir: vdir, vClub: vClub, vBall: vBall, center: C, axis: nAx }, teed: teed, lie: lie, teeTop: ballY - BALL_R, keys: keys };
  }

  // The clip's camera, round the ball in yards: low on the far side from the golfer and a
  // little behind the ball, looking across it toward the target, the way a camera at the
  // turf's level films the strike. tall: the picture's height over its width; an upright one keeps
  // the same view across.
  function camFor(sp, lie, teed, hand, tall) {
    var big = sp.kind === 'driver' ? 1.36 : sp.kind === 'wood' ? 1.18 : sp.kind === 'hybrid' ? 1.12 : 1, side = hand < 0 ? -1 : 1;
    var lift = teed ? (sp.kind === 'driver' ? 1.4 : 0.5) : lie === 'rough' || lie === 'trees' ? 0.6 : 0;
    var wood = sp.kind === 'driver' || sp.kind === 'wood' || sp.kind === 'hybrid';
    var pos = [11.5 * side * big, (wood ? 7.8 : 5.6) * big + lift, -10.5 * big], at = wood ? [0.6 * side, 1.15 * big + lift + 2.5, -0.5 * big] : [0.6 * side, 1.15 * big + lift, -0.5 * big], d = sub(at, pos);
    return { pos: mul(pos, IN), yaw: Math.atan2(d[0], d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), vfov: 2 * Math.atan(Math.tan(20 * DEG) * Math.max(1, tall || 1)) };
  }

  // ---------------------------------------------------------------------------
  // Drawing, in a browser with WebGL 2: one hidden canvas shared by every clip, drawn into
  // the game's canvas over the course behind. Each frame is drawn several times across the
  // camera's shutter and averaged where things move fast (motion blur), and every pass is
  // multisampled (smooth edges).
  // ---------------------------------------------------------------------------
  var PROJ = 'uniform vec3 uCam;\nuniform vec4 uRot;\nuniform vec4 uProj;\n' +
    'vec4 project(vec3 w) {\n  vec3 r = w - uCam;\n  float X = r.x * uRot.x - r.z * uRot.y, Z1 = r.x * uRot.y + r.z * uRot.x;\n' +
    '  float Y = r.y * uRot.z - Z1 * uRot.w, Z = r.y * uRot.w + Z1 * uRot.z;\n  return vec4(X * uProj.x, Y * uProj.y, Z * uProj.z + uProj.w, Z);\n}\n';
  // The sun's shadows: a picture of the club, the ball and the tee as the sun sees them (how far off
  // each is), and how much of the sun reaches a spot past them, soft at the edges.
  var REACH_SUN = 46;
  var LIT = 'uniform highp sampler2DShadow uShade;\nuniform vec3 uLu;\nuniform vec3 uLv;\n' +
    'float lit(vec3 p, float soft, float off) {\n  vec3 q = vec3(dot(p, uLu), dot(p, uLv), dot(p, uSun) / -' + REACH_SUN + '.0) * 0.5 + 0.5;\n' +
    '  if (min(min(q.x, q.y), q.z) < 0.0 || max(max(q.x, q.y), q.z) > 1.0) return 1.0;\n  q.z -= off;\n  float s = 0.0;\n' +
    '  for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472 + 0.3; s += texture(uShade, vec3(q.xy + vec2(cos(a), sin(a)) * (i % 2 == 0 ? soft : soft * 0.45), q.z)); }\n  return s / 6.0;\n}\n';
  var VS_SHD = '#version 300 es\nprecision highp float;\nlayout(location = 0) in vec3 aPos;\nuniform mat3 uM;\nuniform vec3 uT;\nuniform vec3 uSun;\nuniform vec3 uLu;\nuniform vec3 uLv;\n' +
    'void main() { vec3 p = uM * aPos + uT; gl_Position = vec4(dot(p, uLu), dot(p, uLv), dot(p, uSun) / -' + REACH_SUN + '.0, 1.0); }\n';
  var FS_SHD = '#version 300 es\nprecision mediump float;\nvoid main() {}\n';
  var VS_OBJ = '#version 300 es\nprecision highp float;\n' +
    'layout(location = 0) in vec3 aPos;\nlayout(location = 1) in vec3 aNrm;\nlayout(location = 2) in float aMat;\nlayout(location = 3) in vec2 aUV;\nlayout(location = 4) in float aAO;\n' +
    'uniform mat3 uM;\nuniform vec3 uT;\nuniform mat3 uN;\n' + PROJ +
    'centroid out vec3 vW;\ncentroid out vec3 vN;\ncentroid out vec3 vL;\ncentroid out vec2 vUV;\nflat out float vMat;\ncentroid out float vAO;\n' +
    'void main() {\n  vec3 w = uM * aPos + uT;\n  vW = w; vN = uN * aNrm; vL = aPos; vUV = aUV; vMat = aMat; vAO = aAO;\n  gl_Position = project(w);\n}\n';
  var FS_OBJ = '#version 300 es\nprecision highp float;\n' +
    'centroid in vec3 vW;\ncentroid in vec3 vN;\ncentroid in vec3 vL;\ncentroid in vec2 vUV;\nflat in float vMat;\ncentroid in float vAO;\n' +
    'uniform vec3 uCam;\nuniform vec3 uSun;\nuniform vec3 uSkyTop;\nuniform vec3 uSkyHor;\nuniform vec3 uGnd;\nuniform vec3 uGndS;\nuniform mat3 uN;\n' +
    'uniform sampler2D uBadge;\nuniform highp sampler2D uDimp;\nuniform float uSkirt;\nuniform float uScore;\nuniform float uExpo;\nuniform float uSunK;\n' + LIT +
    'out vec4 oCol;\nfloat gLit = 1.0, gTurn = 0.0;\n' +
    // the sky and the course reflected in the metal: the sky above, the grass below, the sun
    'vec3 envCol(vec3 r, float rough) {\n' +
    '  float k = mix(0.012, 0.45, rough);\n' +
    '  vec3 sky = mix(uSkyHor * 1.25, uSkyTop * 0.9, pow(clamp(r.y, 0.0, 1.0), 0.45));\n' +
    '  float az = atan(r.x, r.z), top = 0.24 + 0.09 * sin(az * 7.0) + 0.05 * sin(az * 19.0 + 1.3);\n' +
    '  float trees = smoothstep(0.0, k + 0.01, r.y) * (1.0 - smoothstep(top, top + k + 0.02, r.y));\n' +
    '  sky = mix(sky, vec3(0.025, 0.04, 0.03), trees * (1.0 - 0.8 * rough));\n' +
    '  vec3 g0 = mix(vec3(dot(uGnd, vec3(0.3, 0.55, 0.15))), uGnd, 0.35);\n' +
    '  vec3 gnd = mix(vec3(0.05, 0.055, 0.05), g0 * 0.7, smoothstep(-0.9, -0.05, r.y));\n' +
    '  vec3 c = mix(gnd, sky, smoothstep(-k, k, r.y));\n' +
    '  float sd = max(dot(r, uSun), 0.0);\n' +
    '  return c + gLit * vec3(1.0, 0.94, 0.82) * pow(sd, mix(2200.0, 30.0, rough)) * mix(60.0, 1.2, rough);\n}\n' +
    'vec3 hemi(vec3 n) { return mix(uGnd * 0.9, uSkyTop * 0.75 + uSkyHor * 0.35, n.y * 0.5 + 0.5); }\n' +
    'vec3 shade(vec3 N, vec3 V, vec3 base, float metal, float rough, float clear, float ao) {\n' +
    '  vec3 L = uSun, H = normalize(L + V);\n  rough = min(1.0, sqrt(rough * rough + gTurn * gTurn));\n' +
    '  float NL = max(dot(N, L), 0.0), NV = clamp(dot(N, V), 0.001, 1.0), NH = max(dot(N, H), 0.0);\n' +
    '  vec3 F0 = mix(vec3(0.04), base, metal);\n' +
    '  float fr = pow(1.0 - NV, 5.0);\n' +
    '  vec3 F = (F0 + (vec3(1.0) - F0) * fr * (1.0 - 0.75 * rough)) * (1.0 - clear * (1.0 - metal));\n' +
    '  vec3 R = reflect(-V, N);\n' +
    '  vec3 spec = envCol(R, rough) * F;\n' +
    '  float sh = 2.0 / max(rough * rough * rough, 0.0004);\n' +
    '  spec += vec3(1.0, 0.95, 0.85) * F * pow(NH, sh) * (sh + 8.0) / 25.13 * NL * 1.4 * gLit;\n' +
    '  vec3 diff = base * (1.0 - metal) * (NL * gLit * vec3(1.0, 0.95, 0.86) * 1.6 + hemi(N) * 0.7);\n' +
    '  vec3 c = (diff + spec) * ao;\n' +
    '  if (clear > 0.0) {\n' +
    '    float cf = (0.035 + 0.5 * fr) * clear;\n' +
    '    c = c * (1.0 - cf) + envCol(R, max(0.03, gTurn)) * cf + vec3(1.0, 0.96, 0.9) * pow(NH, 4000.0) * 60.0 * NL * clear * gLit;\n' +
    '  }\n  return c;\n}\n' +
    'vec3 tone(vec3 c) { c *= uExpo; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }\n' +
    'float lines(float x, float w) { float f = fwidth(x) + 1e-4, d = abs(fract(x + 0.5) - 0.5); return 1.0 - smoothstep(w - f, w + f, d); }\n' +
    'void main() {\n' +
    '  int m = int(vMat + 0.5);\n' +
    '  vec3 N = normalize(vN), nx = dFdx(N), ny = dFdy(N);\n  if (!gl_FrontFacing) N = -N;\n' +
    '  vec3 V = normalize(uCam - vW);\n' +
    '  gTurn = min(0.5, 0.75 * sqrt(dot(nx, nx) + dot(ny, ny)));\n' +   // edges and tight curves turn within a pixel: their reflection softens instead of sparkling
    '  gLit = lit(vW + N * 0.11, 0.0014, 0.0016) * uSunK;\n' +
    '  if (m == 17 || m == 14 || m == 15) {\n' +   // a divot: its grass, the thatch it stands in, and earth
    '    vec3 c = m == 17 ? uGndS * mix(0.9, 1.45, vUV.x) * mix(0.4, 1.12, smoothstep(0.0, 0.85, vUV.y)) : m == 14 ? uGndS * 0.42 : vec3(0.3, 0.23, 0.16) * (0.75 + 0.5 * sin(vL.x * 19.0) * sin(vL.z * 23.0 + vL.y * 31.0));\n' +
    '    float nl = dot(N, uSun);\n' +
    '    oCol = vec4(c * (0.6 + 0.55 * max(nl, m == 17 ? -0.8 * nl : 0.0) * gLit), 1.0);\n    return;\n  }\n' +
    '  vec3 base = vec3(0.85); float metal = 1.0, rough = 0.3, clear = 0.0, ao = vAO * mix(0.5, 1.0, smoothstep(-0.35, 0.95, vW.y));\n' +   // darker down in the grass
    '  if (m == 0) { base = vec3(0.95, 0.95, 0.96); rough = 0.11; }\n' +   // polished chrome
    '  else if (m == 1) { base = vec3(0.86, 0.87, 0.88); rough = 0.44; }\n' +   // satin chrome
    '  else if (m == 13) { base = vec3(0.42, 0.43, 0.45); rough = 0.46; }\n' +   // the cavity, gunmetal
    '  else if (m == 2) {\n' +   // an iron's face: satin, its grooves, fine milling
    '    base = vec3(0.74, 0.75, 0.76); rough = 0.34;\n' +
    '    float y = vUV.y, x = vUV.x;\n' +
    '    float area = smoothstep(0.14, 0.2, y) * (1.0 - smoothstep(1.78, 1.84, y)) * smoothstep(-1.12, -1.04, x) * (1.0 - smoothstep(1.32, 1.4, x));\n' +
    '    float gr = area * lines(y / 0.15, 0.13);\n' +
    '    base = mix(base, vec3(0.22, 0.23, 0.24), gr); rough = mix(rough, 0.55, gr); ao *= 1.0 - 0.3 * gr;\n' +
    '    base *= 0.97 + 0.03 * sin(x * 210.0 + sin(y * 9.0) * 3.0);\n  }\n' +
    '  else if (m == 3) {\n' +   // the badge: enamel and gold
    '    vec4 t = texture(uBadge, vUV * 0.5 + 0.5);\n' +
    '    float gold = smoothstep(0.18, 0.4, t.r - t.b);\n' +
    '    base = pow(t.rgb, vec3(2.2)) * mix(1.0, 1.25, gold); metal = 0.35 * gold; rough = mix(0.3, 0.38, gold); clear = 0.8;\n  }\n' +
    '  else if (m == 4) { base = vec3(0.012); metal = 0.0; rough = 0.35; clear = 0.4; }\n' +   // the ferrule
    '  else if (m == 5) { base = vec3(0.94, 0.94, 0.95); rough = 0.05; }\n' +   // a steel shaft
    '  else if (m == 6) {\n' +   // a graphite shaft, with a gold band
    '    base = vec3(0.03, 0.032, 0.036); metal = 0.0; rough = 0.32; clear = 0.85;\n' +
    '    float b = smoothstep(3.6, 3.65, vUV.x) * (1.0 - smoothstep(3.95, 4.0, vUV.x));\n' +
    '    base = mix(base, vec3(1.0, 0.74, 0.32), b); metal = b; rough = mix(rough, 0.22, b); clear *= 1.0 - b;\n  }\n' +
    '  else if (m == 7) {\n' +   // a wood: a black lacquered crown over a satin sole
    '    if (vL.y > uSkirt + 0.04 * vL.z) {\n' +
    '      float wv = sin((vL.x + vL.z) * 52.0) * sin((vL.x - vL.z) * 52.0) * (1.0 - smoothstep(30.0, 60.0, length(vW - uCam)));\n' +
    '      base = vec3(0.012, 0.013, 0.016) * (1.0 + 0.22 * wv); metal = 0.0; rough = 0.3 + 0.03 * wv; clear = 1.0;\n' +
    '      float mark = (1.0 - smoothstep(0.03, 0.045, abs(vL.x))) * smoothstep(-1.05, -1.0, vL.z) * (1.0 - smoothstep(-0.72, -0.67, vL.z));\n' +
    '      base = mix(base, vec3(1.0, 0.76, 0.34), mark); metal = mix(metal, 1.0, mark); clear *= 1.0 - mark;\n' +
    '    } else {\n' +
    '      base = vec3(0.4, 0.41, 0.43); rough = 0.3;\n' +
    '      float ln = 1.0 - smoothstep(0.015, 0.03, abs(vL.y - uSkirt - 0.04 * vL.z + 0.03));\n' +
    '      base = mix(base, vec3(0.95), ln); rough = mix(rough, 0.1, ln);\n    }\n  }\n' +
    '  else if (m == 8) {\n' +   // a wood's face, milled, with score lines on a fairway wood or hybrid
    '    base = vec3(0.4, 0.41, 0.43); rough = 0.38;\n' +
    '    float gr = uScore * lines(vUV.y / 0.14, 0.1) * (1.0 - smoothstep(0.9, 1.0, abs(vUV.x) / 1.3)) * (1.0 - smoothstep(0.5, 0.62, abs(vUV.y)));\n' +
    '    base = mix(base, vec3(0.18), gr); rough = mix(rough, 0.55, gr);\n' +
    '    base *= 0.96 + 0.04 * sin(vUV.y * 260.0);\n  }\n' +
    '  else if (m == 16) { base = vec3(0.9, 0.9, 0.92); rough = 0.12; }\n' +   // the hosel's sleeve
    '  else if (m == 12) { base = vec3(1.0, 0.74, 0.32); rough = 0.22; }\n' +   // gold
    '  else if (m == 11) { base = vec3(0.025); metal = 0.0; rough = 0.75; }\n' +   // the grip
    '  else if (m == 10) { base = vec3(0.86, 0.85, 0.82); metal = 0.0; rough = 0.55; }\n' +   // the tee
    '  else if (m == 9) {\n' +   // the ball, dimpled all over
    '    vec3 n = normalize(vL), bc = n; float best = -2.0;\n' +
    '    for (int i = 0; i < 362; i++) { vec3 c = texelFetch(uDimp, ivec2(i, 0), 0).xyz; float d = dot(n, c); if (d > best) { best = d; bc = c; } }\n' +
    '    float a = sqrt(max(0.0, 2.0 * (1.0 - best))), rd = 0.086;\n' +
    '    if (a < rd) {\n' +
    '      vec3 tg = n - bc * best; float tl = length(tg);\n' +
    '      vec3 np = normalize(n - (tl > 1e-5 ? tg / tl : vec3(0.0)) * 0.42 * (a / rd));\n' +
    '      N = normalize(uN * np); if (!gl_FrontFacing) N = -N;\n' +
    '      ao *= 0.86 + 0.14 * (a / rd);\n    }\n' +
    '    base = vec3(0.9, 0.9, 0.89); metal = 0.0; rough = 0.3; clear = 0.55;\n  }\n' +
    '  oCol = vec4(tone(shade(N, V, base, metal, rough, clear, ao)), 1.0);\n}\n';
  var VS_GND = '#version 300 es\nprecision highp float;\nlayout(location = 0) in vec3 aPos;\n' + PROJ + 'out vec3 vW;\nvoid main() { vW = aPos; gl_Position = project(aPos); }\n';
  var NOISE = 'float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\n' +
    'float vn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);\n' +
    '  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y); }\n';
  // The ground with nothing on it: raked sand, or the dark thatch the grass stands in.
  var FS_GND = '#version 300 es\nprecision highp float;\nin vec3 vW;\n' +
    'uniform vec3 uCam;\nuniform vec3 uGndS;\nuniform int uLie;\nuniform vec2 uFadeR;\nuniform vec4 uField;\nuniform vec3 uSun;\nout vec4 oCol;\n' + NOISE +
    'float sandY(vec2 q) {\n  vec2 w = q + 1.6 * (vec2(vn(q * 0.21), vn(q * 0.21 + 7.3)) - 0.5);\n' +   // furrows an inch or so apart, crumbling, and the grains
    '  return 0.05 * sin(dot(w, vec2(0.93, 0.37)) * 4.4) * (0.35 + 0.65 * vn(q * 0.45 + 3.0)) + 0.09 * vn(q * 0.8) + 0.022 * vn(q * 3.1) + 0.008 * vn(q * 8.0) + 0.0045 * vn(q * 21.0);\n}\n' +
    'void main() {\n' +
    '  vec2 q = vW.xz;\n' +
    '  float far = length(vW - uCam), det = 1.0 - smoothstep(26.0, 80.0, far);\n' +   // detail fades with distance
    '  vec3 c = uGndS;\n' +
    '  if (uLie == 3) {\n' +
    '    float e = 0.03, y0 = sandY(q);\n' +
    '    vec3 n = normalize(vec3(y0 - sandY(q + vec2(e, 0.0)), e, y0 - sandY(q + vec2(0.0, e))));\n' +
    '    c *= mix(1.0, clamp(0.42 + 0.58 * dot(n, uSun) / uSun.y, 0.45, 1.2), 0.85 * det);\n' +
    '    vec2 g = floor(q * 30.0); float s = h21(g);\n' +
    '    c *= 1.0 + det * (0.16 * (s - 0.5) - 0.22 * step(0.965, h21(g + 3.7)));\n' +
    '  } else {\n' +
    '    float f1 = vn(q * 3.5), f2 = vn(q * 1.1), f3 = vn(q * 0.33), d = length(vW.xz - uCam.xz);\n' +
    '    c *= 0.86 + 0.28 * (mix(0.5, f1, det) * 0.5 + mix(0.5, f2, det * 0.7 + 0.3) * 0.3 + f3 * 0.2);\n' +
    '    c *= mix(vec3(0.44, 0.42, 0.4), vec3(1.0), smoothstep(uField.w * 0.36, uField.w * 0.85, d));\n' +
    '  }\n' +
    '  float a = 1.0 - smoothstep(uFadeR.x, uFadeR.y, length(q));\n' +
    '  oCol = vec4(c * a, a);\n}\n';
  // The grass: each blade a strip of a few pieces, placed and shaped here from its own number, so
  // there's nothing to build or send. uPart 0: all that stands still, spread over what the camera
  // sees; 1: the patch round the ball, which the club presses, the ball parts and the divot cuts.
  var VS_TURF = '#version 300 es\nprecision highp float;\n' +
    'uniform vec4 uBlade;\nuniform vec4 uField;\nuniform vec4 uPatch;\nuniform int uPart;\nuniform float uLay;\nuniform vec4 uBall;\nuniform vec4 uPress;\nuniform float uPressK;\nuniform vec4 uScar;\nuniform float uGust;\nuniform vec2 uFadeR;\n' + PROJ + NOISE +
    'out vec3 vW;\nout vec3 vN;\nout vec4 vB;\nout float vFar;\n' +
    'float rnd(inout uint s) { s = s * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return float((w >> 22u) ^ w) / 4294967296.0; }\n' +
    'void main() {\n' +
    '  uint s = uint(gl_InstanceID) * 2654435761u + uint(uPart) * 6271u + 17u; rnd(s);\n' +
    '  float a = rnd(s), b = rnd(s), shy = 1.0; vec2 p; vFar = 0.0;\n' +
    '  if (uPart == 1) p = uPatch.xy + sqrt(a) * uPatch.zw * vec2(cos(6.28318 * b), sin(6.28318 * b));\n' +
    '  else {\n' +
    '    float th = uField.x + (b * 2.0 - 1.0) * uField.y, d = mix(uField.z, uField.w, a);\n' +
    '    p = uCam.xz + d * vec2(sin(th), cos(th)); shy = 1.0 - 0.6 * smoothstep(0.7, 1.0, a); vFar = smoothstep(0.3, 0.8, a);\n' +
    '    vec2 e = (p - uPatch.xy) / uPatch.zw; if (dot(e, e) < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }\n' +
    '  }\n' +
    '  float clump = vn(p * 0.9), h = mix(uBlade.x, uBlade.y, rnd(s) * 0.75 + clump * 0.25) * shy, w = uBlade.z * mix(0.7, 1.3, rnd(s));\n' +
    '  float turn = (rnd(s) - 0.5) * 2.3, lean = mix(0.08, 0.62, rnd(s)), la = 6.28318 * rnd(s), tone = rnd(s) * 0.62 + vn(p * 0.35 + 5.0) * 0.38, dry = rnd(s);\n' +
    // pressed down by the club, held under the ball, cut off in the divot's scar
    '  vec2 pr = (p - uPress.xy) / uPress.zw; h *= 1.0 - 0.85 * uPressK * (1.0 - smoothstep(0.7, 1.15, length(pr)));\n' +
    '  float bd = length(p - uBall.xz); if (bd < uBall.w) h = min(h, max(0.03, uBall.y - sqrt(uBall.w * uBall.w - bd * bd) + 0.12));\n' +
    '  if (uScar.w > 0.0) { vec2 e = (p - uScar.xy) / vec2(uScar.z * 0.42, uScar.z); h *= mix(1.0, smoothstep(0.88, 1.04, length(e) + 0.42 * (vn(p * 1.7 + 4.0) - 0.5) + 0.14 * (vn(p * 6.0) - 0.5)), uScar.w); }\n' +
    '  if (h < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }\n' +
    '  vec2 bend = lean * vec2(cos(la), sin(la)) + vec2(0.0, uLay + uGust * exp(-dot(p, p) / 30.0));\n' +
    '  int n = int(uBlade.w + 0.5); bool tip = gl_VertexID == 2 * n;\n' +
    '  float t = tip ? 1.0 : float(gl_VertexID / 2) / float(n), sd = tip ? 0.0 : gl_VertexID % 2 == 0 ? -1.0 : 1.0, ln = length(bend);\n' +
    '  vec2 v = normalize(p - uCam.xz); float ct = cos(turn), st = sin(turn);\n' +
    '  vec3 side = vec3(v.y * ct + v.x * st, 0.0, v.y * st - v.x * ct);\n' +   // more or less across the view, so it covers
    '  vec3 c = vec3(p.x + bend.x * h * t * t, h * t * (1.0 - 0.25 * ln * t), p.y + bend.y * h * t * t);\n' +
    '  vec3 along = normalize(vec3(bend.x * 2.0 * t, 1.0 - 0.5 * ln * t, bend.y * 2.0 * t));\n' +
    '  vW = c + side * (0.5 * w * (1.0 - 0.7 * t * t) * sd);\n' +
    '  vN = normalize(cross(side, along)) + side * sd * 0.6;\n' +
    '  vB = vec4(t, tone, dry, 1.0 - smoothstep(uFadeR.x, uFadeR.y, length(p)));\n' +
    '  gl_Position = project(vW);\n}\n';
  // Lit or glowing through, dark at the root and brighter at the tip, in the ground's own colour.
  var FS_TURF = '#version 300 es\nprecision highp float;\nin vec3 vW;\nin vec3 vN;\nin vec4 vB;\nin float vFar;\n' +
    'uniform vec3 uCam;\nuniform vec3 uGndS;\nuniform vec3 uSun;\nuniform vec4 uBall;\nuniform float uSunK;\nuniform vec2 uTone;\n' + LIT + 'out vec4 oCol;\n' +
    'void main() {\n' +
    '  vec3 N = normalize(vN), V = normalize(uCam - vW); if (dot(N, V) < 0.0) N = -N;\n' +
    '  float nl = dot(N, uSun), t = vB.x, sh = lit(vW, 0.0034, 0.0007) * uSunK;\n' +
    '  vec3 c = uGndS * mix(uTone.x, uTone.y, vB.y) * mix(vec3(0.86, 0.94, 0.86), vec3(1.12, 1.07, 0.92), t);\n' +
    '  c = mix(c, uGndS * vec3(1.62, 1.3, 1.05), 0.75 * smoothstep(0.955, 0.975, vB.z));\n' +   // a dry one here and there
    '  c *= mix(0.36, 1.12, smoothstep(0.0, 0.85, t)) * (mix(0.92, 0.6, uSunK) + (max(nl, 0.0) * 0.62 + max(-nl, 0.0) * 0.5) * sh);\n' +
    '  c += vec3(1.0, 0.98, 0.86) * pow(max(dot(N, normalize(uSun + V)), 0.0), 26.0) * 0.16 * sh * t;\n' +
    '  float dc = length(vW.xz - uBall.xz) / uBall.w;\n' +
    '  c *= 1.0 - 0.4 * exp(-dc * dc * 1.6) * exp(-1.6 * max(0.0, uBall.y - uBall.w - 0.1));\n' +   // close in under the ball
    '  c = mix(c, uGndS * mix(0.86, 1.14, vB.y), vFar * 0.9);\n' +
    '  oCol = vec4(c * vB.w, vB.w);\n}\n';
  var VS_PRT = '#version 300 es\nprecision highp float;\nlayout(location = 0) in vec3 aPos;\nlayout(location = 1) in vec4 aCol;\nlayout(location = 2) in vec3 aQ;\n' + PROJ +
    'out vec4 vCol;\nout vec3 vQ;\nvoid main() { vCol = aCol; vQ = aQ; gl_Position = project(aPos); }\n';
  var FS_PRT = '#version 300 es\nprecision highp float;\nin vec4 vCol;\nin vec3 vQ;\nout vec4 oCol;\n' +
    'void main() {\n  float r = length(vQ.xy);\n  if (r > 1.0) discard;\n  float a = vCol.a * mix(1.0, (1.0 - r * r) * (1.0 - r * r), vQ.z);\n  oCol = vec4(vCol.rgb * a, a);\n}\n';
  var VS_BLIT = '#version 300 es\nout vec2 vUV;\nvoid main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }\n';
  // The still turf the way a lens leaves it: sharp at the ball, softer nearer and farther off.
  //   uLens: how far off it's sharp (in), how soft it gets (px, a long way off), the most (px), and
  //   how much is let off, so all round the ball stays sharp
  var DEEP = 'uniform sampler2D uTex;\nuniform highp sampler2D uDep;\nuniform vec4 uProj;\n' +
    'float off(float d) { return d >= 1.0 ? 1e5 : uProj.w / (d * 2.0 - 1.0 - uProj.z); }\n';
  var FS_LENS = '#version 300 es\nprecision highp float;\n' + DEEP + 'uniform vec4 uLens;\nout vec4 oCol;\n' +
    'float soft(float z) { return clamp(abs(1.0 - uLens.x / z) * uLens.y - uLens.w, 0.0, uLens.z); }\n' +
    'void main() {\n' +
    '  ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(uTex, 0) - 1; float z0 = off(texelFetch(uDep, p, 0).r), r0 = soft(z0), n = 1.0; vec4 sum = texelFetch(uTex, p, 0);\n' +
    '  if (r0 > 0.35) for (int i = 0; i < 60; i++) {\n' +
    '    float r = sqrt((float(i) + 0.5) / 60.0) * r0, a = float(i) * 2.39996;\n' +
    '    ivec2 q = clamp(p + ivec2(floor(vec2(cos(a), sin(a)) * r + 0.5)), ivec2(0), top); float z = off(texelFetch(uDep, q, 0).r);\n' +
    '    float k = z < z0 - 0.4 ? smoothstep(r - 1.0, r + 1.0, soft(z)) : 1.0;\n' +   // something sharper in front stays out of it
    '    sum += texelFetch(uTex, q, 0) * k; n += k;\n  }\n' +
    '  oCol = sum / n;\n}\n';
  // The still turf laid down again under a frame, with how far off it is, so the club and the ball sit
  // in it: their shadows on it, the ground close under the ball and the divot's bare earth.
  var FS_LAY = '#version 300 es\nprecision highp float;\n' + DEEP + 'uniform vec3 uCam;\nuniform vec4 uRot;\nuniform vec3 uSun;\nuniform vec4 uBall;\nuniform vec4 uScar;\nuniform float uShut;\n' + LIT + NOISE + 'in vec2 vUV;\nout vec4 oCol;\n' +
    'void main() {\n' +
    '  ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uTex, p, 0); float d = texelFetch(uDep, p, 0).r;\n' +
    '  gl_FragDepth = d;\n' +
    '  if (c.a > 0.004 && d < 1.0) {\n' +
    '    vec2 n = vUV * 2.0 - 1.0; float Z = off(d), X = n.x * Z / uProj.x, Y = n.y * Z / uProj.y, z1 = Z * uRot.z - Y * uRot.w;\n' +
    '    vec3 w = vec3(X * uRot.x + z1 * uRot.y, Y * uRot.z + Z * uRot.w, z1 * uRot.x - X * uRot.y) + uCam;\n' +
    '    if (uScar.w > 0.0 && w.y < 0.08) {\n' +
    '      float r = length((w.xz - uScar.xy) / vec2(uScar.z * 0.42, uScar.z)) + 0.42 * (vn(w.xz * 1.7 + 4.0) - 0.5) + 0.14 * (vn(w.xz * 6.0) - 0.5);\n' +
    '      vec3 soil = vec3(0.31, 0.235, 0.165) * (0.62 + 0.6 * vn(w.xz * 5.0) + 0.3 * vn(w.xz * 17.0)) * mix(1.0, 0.55, smoothstep(0.62, 0.95, r));\n' +
    '      c.rgb = mix(c.rgb, soil * c.a, (1.0 - smoothstep(0.92, 1.02, r)) * uScar.w);\n    }\n' +
    '    c.rgb *= mix(uShut, 1.0, lit(w, 0.0034, 0.0007));\n' +
    '    float dc = length(w.xz - uBall.xz) / uBall.w;\n' +
    '    c.rgb *= 1.0 - 0.45 * exp(-dc * dc * 1.5) * exp(-1.6 * max(0.0, uBall.y - uBall.w - 0.1));\n' +
    '  }\n  oCol = c;\n}\n';
  var FS_BLIT = '#version 300 es\nprecision highp float;\nuniform sampler2D uTex;\nuniform float uK;\nin vec2 vUV;\nout vec4 oCol;\nvoid main() { oCol = texture(uTex, vUV) * uK; }\n';

  function program(gl, vs, fs) {
    var mk = function (type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    var p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('program: ' + gl.getProgramInfoLog(p));
    var locs = {};
    return { p: p, u: function (n) { if (!(n in locs)) locs[n] = gl.getUniformLocation(p, n); return locs[n]; } };
  }
  // A row-major 3×3 for GL (which reads columns), and its inverse transpose for normals.
  function colMajor(M) { return new Float32Array([M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]]); }
  function normalMat(M) {
    var d = det3(M) || 1, c = [M[4] * M[8] - M[5] * M[7], M[5] * M[6] - M[3] * M[8], M[3] * M[7] - M[4] * M[6], M[2] * M[7] - M[1] * M[8], M[0] * M[8] - M[2] * M[6], M[1] * M[6] - M[0] * M[7], M[1] * M[5] - M[2] * M[4], M[2] * M[3] - M[0] * M[5], M[0] * M[4] - M[1] * M[3]];
    return c.map(function (v) { return v / d; });   // the cofactors over the determinant: (M⁻¹)ᵀ
  }
  // The badge in an iron's cavity: The H Golf's mark, a bold white H on green enamel, ringed in silver.
  function badgeCanvas() {
    var c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 256; c.height = 128;
    var g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#0e8f59'); g.addColorStop(1, '#0a5c3b');
    x.fillStyle = '#0a5c3b'; x.fillRect(0, 0, 256, 128);
    x.fillStyle = g;
    x.beginPath(); x.ellipse(128, 64, 120, 58, 0, 0, 2 * Math.PI); x.fill();
    x.strokeStyle = '#e6eaee'; x.lineWidth = 5;
    x.beginPath(); x.ellipse(128, 64, 116, 54, 0, 0, 2 * Math.PI); x.stroke();
    // the H: two square stems and the bar, 76 px tall
    x.fillStyle = '#ffffff';
    x.fillRect(95, 26, 17, 76); x.fillRect(144, 26, 17, 76); x.fillRect(112, 57, 32, 14);
    return c;
  }

  var shared = null;
  function Renderer() {
    var cv = document.createElement('canvas');
    var gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.cv = cv;
    this.gl = gl;
    this.obj = program(gl, VS_OBJ, FS_OBJ);
    this.gnd = program(gl, VS_GND, FS_GND);
    this.turf = program(gl, VS_TURF, FS_TURF);
    this.lens = program(gl, VS_BLIT, FS_LENS);
    this.layer = program(gl, VS_BLIT, FS_LAY);
    this.shd = program(gl, VS_SHD, FS_SHD);
    this.prt = program(gl, VS_PRT, FS_PRT);
    this.blit = program(gl, VS_BLIT, FS_BLIT);
    this.meshes = {};
    this.w = this.h = 0;
    this.samples = Math.max(1, Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 1));
    this.half = !!gl.getExtension('EXT_color_buffer_float');
    this.empty = gl.createVertexArray();
    // the badge, and the dimples' centres as a 362×1 float texture
    this.badge = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.badge);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, badgeCanvas());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    var dm = dimples(), data = new Float32Array(dm.length * 4);
    dm.forEach(function (p, i) { data[i * 4] = p[0]; data[i * 4 + 1] = p[1]; data[i * 4 + 2] = p[2]; });
    this.dimp = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.dimp);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, dm.length, 1, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    // what the sun sees: how far off everything that throws a shadow is
    this.shade = this.depth(1024, 1024, true);
    // the ground: a square of turf round the ball, 13 ft across
    var gq = new Mesh(), S = 80;
    var a = gq.v([-S, 0, -S], [0, 1, 0], 0), b = gq.v([S, 0, -S], [0, 1, 0], 0), c = gq.v([S, 0, S], [0, 1, 0], 0), d = gq.v([-S, 0, S], [0, 1, 0], 0);
    gq.quad(a, d, c, b);
    this.groundMesh = this.upload('ground', gq);
    // particles: a buffer refilled each pass
    this.pvao = gl.createVertexArray();
    gl.bindVertexArray(this.pvao);
    this.pbuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
    gl.bufferData(gl.ARRAY_BUFFER, 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 28);
    gl.bindVertexArray(null);
    var me = this;
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); me.lost = true; });
  }
  Renderer.prototype.upload = function (key, mesh) {
    if (this.meshes[key]) return this.meshes[key];
    var gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var buf = function (data, loc, size) {
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    buf(mesh.p, 0, 3); buf(mesh.n, 1, 3); buf(mesh.m, 2, 1); buf(mesh.t, 3, 2); buf(mesh.ao, 4, 1);
    var big = mesh.count() > 65535, ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, big ? new Uint32Array(mesh.i) : new Uint16Array(mesh.i), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return (this.meshes[key] = { vao: vao, n: mesh.i.length, type: big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT });
  };
  // A frame that keeps only how far off things are; `cmp`: to be asked whether a spot is nearer.
  Renderer.prototype.depth = function (w, h, cmp) {
    var gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, cmp ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, cmp ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (cmp) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error('no depth textures');
    return { t: t, f: f, w: w, h: h };
  };
  // The hidden canvas at the game canvas's size, with its multisampled frame, a frame to
  // resolve each pass into, one to add the passes up in, and two for the still turf.
  Renderer.prototype.size = function (w, h) {
    if (w === this.w && h === this.h && this.fb) return;
    var gl = this.gl, o = this.fb;
    if (o) { [o.ms, o.rs, o.acc, o.soft, o.far.f].forEach(function (f) { gl.deleteFramebuffer(f); }); [o.rbc, o.rbd].forEach(function (r) { gl.deleteRenderbuffer(r); }); [o.rsTex, o.accTex, o.softTex, o.far.t].forEach(function (t) { gl.deleteTexture(t); }); }
    this.laid = null;
    this.cv.width = w; this.cv.height = h; this.w = w; this.h = h;
    var fb = {};
    fb.ms = gl.createFramebuffer(); fb.rbc = gl.createRenderbuffer(); fb.rbd = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, fb.rbc);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, fb.rbd);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb.ms);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, fb.rbc);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fb.rbd);
    var tex = function (half) {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    var target = function (t) { var f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return f; };
    fb.rsTex = tex(false); fb.rs = target(fb.rsTex);
    fb.accTex = tex(this.half); fb.acc = target(fb.accTex);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteTexture(fb.accTex); fb.accTex = tex(false); fb.acc = target(fb.accTex); }
    fb.softTex = tex(false); fb.soft = target(fb.softTex);
    fb.far = this.depth(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fb = fb;
  };
  Renderer.prototype.bind = function (P, name, unit, t) { var gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(P.u(name), unit); };
  // The sun, and the shadows it throws, for a program that asks lit().
  Renderer.prototype.sun = function (P, sc) {
    var gl = this.gl;
    gl.uniform3fv(P.u('uSun'), sc.sun); gl.uniform3fv(P.u('uLu'), sc.lu); gl.uniform3fv(P.u('uLv'), sc.lv);
    if (P !== this.shd) this.bind(P, 'uShade', 2, this.shade.t);
  };
  Renderer.prototype.camera = function (P, cam) {
    var gl = this.gl, F = 1 / Math.tan(cam.vfov / 2), n = 0.6, f = 3000;
    gl.uniform3fv(P.u('uCam'), cam.pos);
    gl.uniform4f(P.u('uRot'), Math.cos(cam.yaw), Math.sin(cam.yaw), Math.cos(cam.pitch), Math.sin(cam.pitch));
    gl.uniform4f(P.u('uProj'), F * this.h / this.w, F, (f + n) / (f - n), -2 * f * n / (f - n));
  };
  Renderer.prototype.draw = function (P, mesh, M, t) {
    var gl = this.gl;
    gl.uniformMatrix3fv(P.u('uM'), false, colMajor(M));
    gl.uniformMatrix3fv(P.u('uN'), false, colMajor(normalMat(M)));
    gl.uniform3fv(P.u('uT'), t);
    // The course's frame (x right, y up, z down the line) is left-handed, so a triangle wound
    // round its outward normal looks clockwise on the screen: that's its front (or anticlockwise, mirrored).
    gl.frontFace(det3(M) < 0 ? gl.CCW : gl.CW);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.n, mesh.type, 0);
  };
  // Where everything solid is at swing time s, drawn with a program: the tee, the ball, the club, the divot.
  Renderer.prototype.solids = function (P, sc, s, at) {
    var sw = sc.sw, ball = at.ball, BM;
    if (sc.tee) {
      var tp = sw.teeAt(s), cl = [0, sw.teeTop - 1.1, 0], ct = add(cl, tp.d);
      if (ct[1] < 0.12) ct[1] = 0.12;
      this.draw(P, sc.tee, tp.M, sub(ct, mv(tp.M, cl)));
    }
    if (ball.squash > 0) {
      var k1 = 1 - 0.2 * ball.squash, k2 = 1 + 0.09 * ball.squash, n = ball.dir;
      BM = [];
      for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) BM.push((r === c ? k2 : 0) + (k1 - k2) * n[r] * n[c]);
    } else BM = ball.spin ? rot(sw.spinAxis, ball.spin) : I3;
    this.draw(P, sc.ball, BM, ball.p);
    this.draw(P, sc.club, at.club.M, at.club.t);
    if (at.dv && sc.divot) this.draw(P, sc.divot, at.dv.M, add(at.dv.p, [0, at.dv.size[2] / 2, 0]));
  };
  // The grass: what stands still (part 0), or the patch round the ball (1) as it is at that moment.
  Renderer.prototype.grass = function (sc, part, at) {
    var gl = this.gl, P = this.turf, T = sc.turf, live = part === 1 && at;
    gl.useProgram(P.p);
    this.camera(P, sc.cam);
    this.sun(P, sc);
    gl.uniform3fv(P.u('uGndS'), sc.gndS);
    gl.uniform1f(P.u('uSunK'), sc.sunK);
    gl.uniform1i(P.u('uPart'), part);
    gl.uniform4fv(P.u('uBlade'), T.blade); gl.uniform4fv(P.u('uField'), T.field); gl.uniform4fv(P.u('uPatch'), T.patch);
    gl.uniform2f(P.u('uTone'), T.tone[0], T.tone[1]); gl.uniform1f(P.u('uLay'), T.lay); gl.uniform2f(P.u('uFadeR'), sc.fade[0], sc.fade[1]);
    gl.uniform4f(P.u('uBall'), live ? at.ball.p[0] : 0, live ? at.ball.p[1] : 1e3, live ? at.ball.p[2] : 0, BALL_R);
    gl.uniform4fv(P.u('uPress'), live ? at.press : [0, 0, 1, 1]); gl.uniform1f(P.u('uPressK'), live ? at.pressK : 0);
    gl.uniform4fv(P.u('uScar'), live ? at.scar : [0, 0, 1, 0]); gl.uniform1f(P.u('uGust'), live ? at.gust : 0);
    gl.bindVertexArray(this.empty);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * T.blade[3] + 1, part ? T.near : T.n);
  };
  // All that stands still through a clip, drawn once: the ground and the grass on it, out of focus
  // away from the ball, and how far off it all is.
  Renderer.prototype.lay = function (sc) {
    var gl = this.gl, fb = this.fb, me = this;
    var still = function () {
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
      var P = me.gnd;
      gl.useProgram(P.p);
      me.camera(P, sc.cam);
      gl.uniform3fv(P.u('uGndS'), sc.gndS);
      gl.uniform1i(P.u('uLie'), sc.sw.lie === 'bunker' ? 3 : 0);
      gl.uniform2f(P.u('uFadeR'), sc.fade[0], sc.fade[1]);
      gl.uniform4fv(P.u('uField'), sc.turf ? sc.turf.field : [0, 1, 0, 1]);
      gl.uniform3fv(P.u('uSun'), sc.sun);
      gl.bindVertexArray(me.groundMesh.vao);
      gl.drawElements(gl.TRIANGLES, me.groundMesh.n, me.groundMesh.type, 0);
      if (sc.turf) me.grass(sc, 0);
    };
    // nothing throws a shadow on it yet: those come with each frame
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shade.f);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.viewport(0, 0, this.w, this.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb.ms);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    still();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb.rs);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb.far.f);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    still();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb.soft);
    gl.disable(gl.DEPTH_TEST);
    var P = this.lens;
    gl.useProgram(P.p);
    this.camera(P, sc.cam);
    this.bind(P, 'uTex', 0, fb.rsTex); this.bind(P, 'uDep', 3, fb.far.t);
    gl.uniform4fv(P.u('uLens'), sc.lens);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.laid = sc;
  };
  // One pass of the scene at swing time s, into frame `into`.
  Renderer.prototype.scene = function (sc, s, into) {
    var gl = this.gl, sw = sc.sw, club = sw.clubAt(s), ball = sw.ballAt(s), P, i;
    var hc = add(mv(club.M, sc.headMid), club.t);
    var at = { club: club, ball: ball, dv: sw.divotAt(s), press: [hc[0], hc[2], sc.press[0], sc.press[1]], pressK: clamp(1 - (hc[1] - sc.headHalf) / 0.7, 0, 1),
      scar: sw.scar && s > sw.scarFrom ? [sw.scar[0], sw.scar[1], sw.scar[2], Math.min(1, (s - sw.scarFrom) / 0.002)] : [0, 0, 1, 0],
      gust: s > 0 ? 0.5 * (1 - Math.exp(-s / 0.004)) * Math.exp(-s / 0.05) : 0 };
    // what the sun sees
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    P = this.shd;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shade.f);
    gl.viewport(0, 0, this.shade.w, this.shade.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(P.p);
    this.sun(P, sc);
    this.solids(P, sc, s, at);
    // the turf that stands still, and their shadows on it
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    P = this.layer;
    gl.useProgram(P.p);
    this.camera(P, sc.cam);
    this.sun(P, sc);
    this.bind(P, 'uTex', 0, this.fb.softTex); this.bind(P, 'uDep', 3, this.fb.far.t);
    gl.uniform4f(P.u('uBall'), ball.p[0], ball.p[1], ball.p[2], BALL_R);
    gl.uniform4fv(P.u('uScar'), at.scar);
    gl.uniform1f(P.u('uShut'), lerp(1, sw.lie === 'bunker' ? 0.62 : 0.5, sc.sunK));
    gl.depthFunc(gl.ALWAYS);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LEQUAL);
    // the grass round the ball, then the solid things
    if (sc.turf) this.grass(sc, 1, at);
    P = this.obj;
    gl.useProgram(P.p);
    this.camera(P, sc.cam);
    this.sun(P, sc);
    gl.uniform3fv(P.u('uSkyTop'), sc.skyTop);
    gl.uniform3fv(P.u('uSkyHor'), sc.skyHor);
    gl.uniform3fv(P.u('uGnd'), sc.gnd);
    gl.uniform3fv(P.u('uGndS'), sc.gndS);
    gl.uniform1f(P.u('uSkirt'), sc.skirt);
    gl.uniform1f(P.u('uScore'), sc.score);
    gl.uniform1f(P.u('uExpo'), sc.expo);
    gl.uniform1f(P.u('uSunK'), sc.sunK);
    this.bind(P, 'uBadge', 0, this.badge); this.bind(P, 'uDimp', 1, this.dimp);
    this.solids(P, sc, s, at);
    // what flies up, soft-edged, over the rest
    var ps = sw.partsAt(s);
    if (ps.length) {
      var data = new Float32Array(ps.length * 60), cam = sc.cam, cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), spp = Math.sin(cam.pitch);
      var fw = [sy * cp, spp, cy * cp], rt = [cy, 0, -sy], upv = cross(fw, rt), o = 0;
      for (i = 0; i < ps.length; i++) {
        var pp = ps[i], q = pp.q, col = sc.partCol(q, pp.t), w = q.size, h = q.kind === 'grass' ? q.size * 0.11 : q.size, ang = q.tone * 6.283 + pp.t * 40 * (q.kind === 'grass' ? 1 : 0);
        var ca = Math.cos(ang), sa = Math.sin(ang), ax = add(mul(rt, ca * w), mul(upv, sa * w)), ay = add(mul(rt, -sa * h), mul(upv, ca * h));
        var corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]], soft = q.kind === 'cloud' ? 1 : 0, rnd = soft || q.kind === 'sand' ? 1 : q.kind === 'soil' ? 0.86 : 0.7;
        for (var k = 0; k < 6; k++) {
          var cx = corners[k][0], cz = corners[k][1], P3 = add(pp.p, add(mul(ax, cx), mul(ay, cz)));
          data.set([P3[0], P3[1], P3[2], col[0], col[1], col[2], col[3], cx * rnd, cz * rnd, soft], o);
          o += 10;
        }
      }
      P = this.prt;
      gl.useProgram(P.p);
      this.camera(P, sc.cam);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.bindVertexArray(this.pvao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, ps.length * 6);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  };
  Renderer.prototype.blitTex = function (tex, k) {
    var gl = this.gl, P = this.blit;
    gl.useProgram(P.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(P.u('uTex'), 0);
    gl.uniform1f(P.u('uK'), k);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // A frame: one pass, or several across the shutter added up.
  Renderer.prototype.frame = function (sc, times) {
    var gl = this.gl, fb = this.fb, w = this.w, h = this.h, K = times.length;
    if (this.laid !== sc) this.lay(sc);
    for (var i = 0; i < K; i++) {
      this.scene(sc, times[i], fb.ms);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb.ms);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, K === 1 ? null : fb.rs);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      if (K === 1) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); return; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb.acc);
      if (i === 0) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      this.blitTex(fb.rsTex, 1 / K);
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.blitTex(fb.accTex, 1);
  };
  function renderer() {
    if (shared && !shared.lost) return shared;
    if (shared === false || typeof document === 'undefined') return null;
    try { shared = new Renderer(); } catch (e) { shared = false; }
    return shared || null;
  }

  // ---------------------------------------------------------------------------
  // The clip: the swing at a club, drawn over the course behind it
  // ---------------------------------------------------------------------------
  //   o: { club, loft, hand (1, or −1 left-handed), lie, teed, shot (see swing), w, h, dpr,
  //   bg (the course behind, already blurred like a lens out of focus: a canvas the game's
  //   size), ground ([r, g, b] 0–255: the turf's colour under the ball), sun (toward it, round the
  //   ball: x right of the line, y up, z down it), shade (how much of it the trees keep off, 0 to 1),
  //   skyTop, skyHor }
  // Returns { duration (s), cam (yds, round the ball), frame(T, ctx) } or null without WebGL.
  var heads = {};
  function grey(c, k) { var m = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2]; return c.map(function (v) { return lerp(v, m, k); }); }
  function lin(c) { return [Math.pow(c[0] / 255, 2.2), Math.pow(c[1] / 255, 2.2), Math.pow(c[2] / 255, 2.2)]; }
  function clip(o) {
    var r = renderer();
    if (!r) return null;
    var sp = spec(o.club, o.loft, { hand: o.hand }), key = sp.club + ':' + sp.loft.toFixed(1);
    var head = heads[key] || (heads[key] = clubMesh(sp));
    var sh = o.shot || {}, sw = swing(sp, head, Object.assign({}, sh, { lie: o.lie, teed: o.teed }));
    var c0 = camFor(sp, o.lie, o.teed, sp.hand, o.h / o.w), cam = { pos: mul(c0.pos, 36), yaw: c0.yaw, pitch: c0.pitch, vfov: c0.vfov };
    var W = Math.max(2, Math.round(o.w * (o.dpr || 1))), H = Math.max(2, Math.round(o.h * (o.dpr || 1)));
    r.size(W, H);
    var lie = TURF[o.lie] ? o.lie : o.lie === 'bunker' ? null : 'fairway';
    var gS = (o.ground || [96, 150, 70]).map(function (v) { return v / 255; });
    sw.spinAxis = nrm(cross(sw.impact.vdir, [0, 1, 0]));
    var dv = sw.divotAt(1), sun = nrm(o.sun || [0.42 * sp.hand, 0.82, -0.42]), lu = nrm(cross([0, 0, 1], sun)), lv = cross(sun, lu), across = 14;
    var sc = {
      sw: sw, cam: cam,
      club: r.upload('club:' + key, head.mesh), ball: r.meshes.ball || r.upload('ball', ballMesh()),
      turf: turfPlan(lie, cam, W / H, sw.scar), fade: [34, 78],
      lens: [len(cam.pos), W * 0.0082, W * 0.013, 1.1 + W * 0.0006],
      tee: o.teed ? r.upload('tee:' + sw.teeTop.toFixed(2), teeMesh(sw.teeTop)) : null,
      divot: dv ? r.upload('divot:' + dv.size.join(','), divotMesh(dv.size[0], dv.size[1], dv.size[2])) : null,
      sun: sun, sunK: 1 - 0.92 * clamp(o.shade || 0, 0, 1), lu: mul(lu, 1 / across), lv: mul(lv, 1 / across), skyTop: grey(lin(o.skyTop || [120, 178, 228]), 0.5), skyHor: grey(lin(o.skyHor || [214, 232, 244]), 0.4), gnd: lin(o.ground || [96, 150, 70]), gndS: gS,
      skirt: head.body ? head.body.ys * 0.92 : 0, score: sp.kind === 'driver' ? 0 : 1, expo: 1 - 0.5 * clamp(o.shade || 0, 0, 1),
      headMid: head.body ? [0, head.body.ys, -head.body.D * 0.45] : [0.1, 0.7, -0.45], headHalf: head.body ? head.body.ys : 0.7,
      press: head.body ? [head.body.W * 0.55, head.body.D * 0.55] : [1.9, 0.85],
      partCol: function (q, t) {
        if (q.kind === 'sand') { var k = 0.7 + 0.42 * q.tone; return [gS[0] * k, gS[1] * k, gS[2] * k, 1]; }
        if (q.kind === 'cloud') return [gS[0] * 0.94, gS[1] * 0.94, gS[2] * 0.94, 0.16 * Math.max(0, 1 - t / 1.1)];
        if (q.kind === 'soil') return [0.17 + 0.15 * q.tone, 0.13 + 0.11 * q.tone, 0.09 + 0.07 * q.tone, 1];
        return [gS[0] * (0.5 + 0.7 * q.tone), gS[1] * (0.52 + 0.66 * q.tone), gS[2] * (0.4 + 0.5 * q.tone), 1];
      }
    };
    var proj = function (p) {
      var rr = sub(p, cam.pos), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), spp = Math.sin(cam.pitch);
      var X = rr[0] * cy - rr[2] * sy, Z1 = rr[0] * sy + rr[2] * cy, Y = rr[1] * cp - Z1 * spp, Z = Math.max(0.5, rr[1] * spp + Z1 * cp), F = (H / 2) / Math.tan(cam.vfov / 2);
      return [W / 2 + F * X / Z, H / 2 - F * Y / Z];
    };
    return {
      duration: sw.duration, cam: c0, sw: sw, spec: sp,
      // the frame at time T on screen (s), drawn into the game's canvas
      frame: function (T, ctx) {
        var s = sw.warp(T), rate = Math.max(0, (sw.warp(T + 0.004) - sw.warp(T - 0.004)) / 0.008), shut = rate / 60 * 0.55;
        var a = proj(sw.clubAt(s - shut / 2).head), b = proj(sw.clubAt(s + shut / 2).head), ba = proj(sw.ballAt(s - shut / 2).p), bb = proj(sw.ballAt(s + shut / 2).p);
        var px = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(bb[0] - ba[0], bb[1] - ba[1]));
        var K = clamp(Math.ceil(px / 5), 1, 8), times = [];
        for (var i = 0; i < K; i++) times.push(K === 1 ? s : s - shut / 2 + shut * i / (K - 1));
        r.frame(sc, times);
        if (o.bg) ctx.drawImage(o.bg, 0, 0, o.w, o.h);
        ctx.drawImage(r.cv, 0, 0, o.w, o.h);
        return K;
      }
    };
  }
  function supported() { return !!renderer(); }
  // A club readied ahead of its swing (while he aims): the drawing, its head and the ball, so the
  // clip starts without a pause. False without WebGL 2.
  function prepare(club, loft) {
    var r = renderer();
    if (!r) return false;
    var sp = spec(club, loft), key = sp.club + ':' + sp.loft.toFixed(1), head = heads[key] || (heads[key] = clubMesh(sp));
    r.upload('club:' + key, head.mesh);
    if (!r.meshes.ball) r.upload('ball', ballMesh());
    return true;
  }

  return {
    _: { DEG: DEG, IN: IN, BALL_R: BALL_R, G_IN: G_IN, isNum: isNum, clamp: clamp, lerp: lerp, smooth: smooth, add: add, sub: sub, mul: mul, dot: dot, cross: cross, len: len, nrm: nrm,
      rot: rot, mm: mm, mv: mv, det3: det3, I3: I3, rng: rng, Mesh: Mesh, MAT: MAT, tube: tube, spline: spline },
    LOFT: LOFT, kindOf: kindOf, spec: spec, MAT: MAT,
    ironHead: ironHead, woodHead: woodHead, clubMesh: clubMesh, ballMesh: ballMesh, teeMesh: teeMesh, turfPlan: turfPlan, divotMesh: divotMesh, dimples: dimples, icosphere: icosphere,
    swing: swing, pchip: pchip, camFor: camFor, clip: clip, supported: supported, prepare: prepare
  };
});
