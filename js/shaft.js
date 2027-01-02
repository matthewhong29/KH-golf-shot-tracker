/* The H Golf: the club in a swing's pictures (Practice → Swing → Track your swing live). The body tracker
   knows nothing about clubs, so this finds his in the camera's own pictures once the swing's over: the shaft
   at address, for the line that's carried on up through him, and where the club head was in the pictures
   after it, for its way back and its way down.
   What it goes by is what's changed. The phone stands still, so all that moves is him and his club: each
   picture is set against the middle of them all (still) and, where his body's behind the club, against the
   ones either side of it. Round his hands, which js/tracker.js has found, it looks every way for a thin line
   of change, or a fan of it when the club's quick, that ends in a spot (look, seek). Then it takes the one
   way through all the pictures that a club could really have gone (chain), looks again where that doesn't
   fit (settle), and smooths it (trail). Where it can't see the club it leaves a gap: that's better than a guess.
   When it can't make out the shaft at address, it says nothing at all.
   It also sees when the club head left the ball (left) and when the ball went (ball), which his hands only tell
   roughly: from down the line they start a third of a second later, and may never come back to where they were.
   plane() says how the way down lay against the way back and the line, and sides() how each lay against the line. All in the
   picture's own dots.
   This same file is its own worker, so the page never waits for it. The rest has no DOM, so the node tests
   load it, with a golfer drawn by a program (tests/golfer.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfShaft = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RAD = Math.PI / 180, IN = 0.0254;
  // The rings round his hands: a cell for every degree, this deep in metres, out past the end of a driver that's
  // coming at the phone.
  var NT = 360, DR = 0.012, FAR = 1.6, NR = Math.round(FAR / DR), WIN = 4;
  // (each ring is kept with some of its other end on either side, so nothing has to go round the corner)
  var PAD = 70, XT = NT + 2 * PAD, PW = XT + 1;
  // How wide a fan can be, in degrees either side, and how far to the side of his hands a line can start, in metres.
  var FANS = [0, 3, 7, 13], SIDES = [-0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06];
  // How much a phone's shutter bends a quick shaft, as a part of its length.
  var BOWS = [-0.12, -0.06, 0, 0.06, 0.12], STARTS = [-0.06, -0.03, 0, 0.03, 0.06];
  // What a line's worth: from this far out, less this much for every metre of it (or a line would never stop), for
  // change from LOW up (in how much a dot usually strays) to FULL above that, with this much for ending in a spot,
  // less where only one side of it can be seen, and where it's against his body.
  var FROM = 0.08, COST = 0.16, LOW = 0.2, FULL = 0.8, HEAD = 0.25, ONE = 0.3, OVER = 0.6;
  // A line ends at the far side of the club head: its middle's this far back up the shaft, in metres.
  var MIDDLE = 0.055;
  // The least a line can be worth to be his club: on swings it had never seen, two in three of the ones under it weren't.
  var SURE = 0.3;
  var R0 = Math.round(FROM / DR);

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, k) { return a + (b - a) * clamp(k, 0, 1); }
  function med(l) { var s = l.slice().sort(function (a, b) { return a - b; }), n = s.length; return n ? n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2 : NaN; }
  function slowOf(sw) { return Math.max(1, (sw.hit - sw.top) / 0.3); } // a slow-motion or a rehearsal: this many times slower than a swing

  // ----- Him, so that he isn't taken for his club -----
  // Where he holds it: the middle of his wrists and the knuckles.
  function hands(p) {
    var x = 0, y = 0, n = 0, k, w;
    for (k = 15; k <= 20; k++) { w = k < 17 ? 1 : 1.5; x += p[k][0] * w; y += p[k][1] * w; n += w; }
    return [x / n, y / n];
  }
  // His body as sausages along his bones: [x, y, x, y, how wide, 1 for his arms and head, how soft its edge], in dots
  // (U of them to a metre). His arms and head stay his even where a picture's only set against the ones either
  // side of it, because they move as well.
  function body(p, U) {
    var L = [];
    function put(a, b, r, own, soft) { L.push([a[0], a[1], b[0], b[1], r * U, own ? 1 : 0, (soft || 0.05) * U]); }
    function mid(a, b) { return [(p[a][0] + p[b][0]) / 2, (p[a][1] + p[b][1]) / 2]; }
    [[11, 13, 15], [12, 14, 16]].forEach(function (k) { put(p[k[0]], p[k[1]], 0.07, 1); put(p[k[1]], p[k[2]], 0.05, 1, 0.03); });
    var sh = mid(11, 12), hp = mid(23, 24), ear = mid(7, 8);
    put(p[11], p[23], 0.1, 0, 0.1); put(p[12], p[24], 0.1, 0, 0.1); put(sh, hp, 0.14, 0, 0.1); put(p[11], p[12], 0.08, 0, 0.08);
    // his head, with room for a cap's peak
    var nose = [ear[0] + (p[0][0] - ear[0]) * 1.5, ear[1] + (p[0][1] - ear[1]) * 1.5], up = [ear[0] * 1.4 - sh[0] * 0.4, ear[1] * 1.4 - sh[1] * 0.4];
    put(ear, up, 0.13, 1, 0.08); put(ear, nose, 0.09, 1, 0.06); put(up, [up[0] + nose[0] - ear[0], up[1] + nose[1] - ear[1]], 0.08, 1, 0.06); put(ear, sh, 0.07);
    [[23, 25, 27, 31, 29], [24, 26, 28, 32, 30]].forEach(function (k) { put(p[k[0]], p[k[1]], 0.1); put(p[k[1]], p[k[2]], 0.07); put(p[k[4]], p[k[3]], 0.05); });
    return L;
  }
  // How clear of him a place is: 0 on him, 1 well off him.
  function clear(L, x, y, own) {
    var most = 1, i, q, vx, vy, l, k, dx, dy, d;
    for (i = 0; i < L.length; i++) {
      q = L[i];
      if (own && !q[5]) continue;
      vx = q[2] - q[0]; vy = q[3] - q[1]; dx = x - q[0]; dy = y - q[1];
      l = vx * vx + vy * vy; k = l ? (dx * vx + dy * vy) / l : 0; k = k < 0 ? 0 : k > 1 ? 1 : k;
      dx -= k * vx; dy -= k * vy; d = dx * dx + dy * dy;
      if (d >= (q[4] + q[6]) * (q[4] + q[6])) continue;
      if (d <= q[4] * q[4]) return 0;
      d = (Math.sqrt(d) - q[4]) / q[6];
      if (d < most) most = d;
    }
    return most;
  }

  // ----- The camera's shake -----
  // How far each picture has moved from the first, in dots: its x, y is the still world's x + s[0], y + s[1]. A
  // phone that's standing on something gives nothing but noughts. pics: RGB; boxes: round him in each, left out.
  function shakes(pics, boxes, w, h) {
    var Q = 4, qw = w / Q | 0, qh = h / Q | 0, small = [], out = [[0, 0]];
    function shrink(i) {
      if (small[i]) return small[i];
      var o = small[i] = new Uint8Array(qw * qh), f = pics[i], x, y, a, b, s;
      for (y = 0; y < qh; y++) for (x = 0; x < qw; x++) { s = 0; for (b = 0; b < Q; b++) for (a = 0; a < Q; a++) s += f[((y * Q + b) * w + x * Q + a) * 3 + 1]; o[y * qw + x] = s / (Q * Q); }
      return o;
    }
    // how unlike two pictures are with one moved this far, leaving him out
    function unlike(A, B, W, H, st, z, bx, by, dx, dy, step) {
      var s = 0, n = 0, x, y, X, Y, x0 = Math.max(2, 2 - dx), x1 = Math.min(W, W - dx) - 2, y1 = Math.min(H, H - dy) - 2, d;
      for (y = Math.max(2, 2 - dy); y < y1; y += step) {
        Y = y * z;
        for (x = x0 + y % step; x < x1; x += step) {
          X = x * z;
          if (X > bx[0] && X < bx[2] && Y > bx[1] && Y < bx[3]) continue;
          if (X + dx * z > by[0] && X + dx * z < by[2] && Y + dy * z > by[1] && Y + dy * z < by[3]) continue;
          d = A[(y * W + x) * st + (st >> 1)] - B[((y + dy) * W + x + dx) * st + (st >> 1)]; if (d < 0) d = -d;
          s += d < 24 ? d : 24; n++;
        }
      }
      return n > 200 ? s / n : 1e9;
    }
    var WAYS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
    for (var i = 1; i < pics.length; i++) (function () {
      var had = {}, p = [0, 0], go, best, v, c, dx, dy;
      function at(x, y) { var k = x + ',' + y; return k in had ? had[k] : (had[k] = unlike(pics[i], pics[i - 1], w, h, 3, 1, boxes[i], boxes[i - 1], x, y, 5)); }
      function walk() { for (go = 0; go < 12; go++) { best = p; v = at(p[0], p[1]); WAYS.forEach(function (q) { c = at(p[0] + q[0], p[1] + q[1]); if (c < v - 0.01) { v = c; best = [p[0] + q[0], p[1] + q[1]]; } }); if (best === p) return; p = best; } }
      walk();
      if (p[0] || p[1]) { // it did move: look farther off too, roughly
        var a = shrink(i), b = shrink(i - 1), least = 1e9, to = null;
        for (dy = -4; dy <= 4; dy++) for (dx = -4; dx <= 4; dx++) { c = unlike(a, b, qw, qh, 1, Q, boxes[i], boxes[i - 1], dx, dy, 1); if (c < least) { least = c; to = [dx * Q, dy * Q]; } }
        if (to && at(to[0], to[1]) < at(p[0], p[1])) { p = to; walk(); }
      }
      var m = at(p[0], p[1]);
      function part(l, r) { var d = l - 2 * m + r, k = d > 0.02 ? clamp((l - r) / (2 * d), -0.5, 0.5) : 0; return k; }
      var x = p[0] + part(at(p[0] - 1, p[1]), at(p[0] + 1, p[1])), y = p[1] + part(at(p[0], p[1] - 1), at(p[0], p[1] + 1)), z = out[i - 1];
      out.push([z[0] + (Math.abs(x) < 0.12 ? 0 : x), z[1] + (Math.abs(y) < 0.12 ? 0 : y)]);
      small[i - 1] = null;
    })();
    return out;
  }

  // ----- What was there all along -----
  // Each dot's middle value over some of the pictures, and how far it usually strays from it. → { B, D, lo, hi (the
  // least and most of B round about, for a camera that moves), X, Y, W, H: where it is in the still world }
  function still(pics, sh, w, h) {
    var xs = sh.map(function (s) { return s[0]; }), ys = sh.map(function (s) { return s[1]; }), min = Math.min, max = Math.max;
    var X = Math.floor(min.apply(null, xs)), Y = Math.floor(min.apply(null, ys)), W = w + Math.ceil(max.apply(null, xs)) - X + 1, H = h + Math.ceil(max.apply(null, ys)) - Y + 1;
    var moving = sh.some(function (s) { return Math.abs(s[0] - sh[0][0]) > 0.4 || Math.abs(s[1] - sh[0][1]) > 0.4; });
    var n = pics.length, B = new Uint8Array(W * H * 3), D = new Uint8Array(W * H).fill(255), v = new Uint8Array(n), off = sh.map(function (s) { return [Math.round(s[0]) - X, Math.round(s[1]) - Y]; });
    var x, y, c, j, k, q, z, a, b, m, lo, hi, d, dl, dh, top, i, enough = min(5, n), use = new Int32Array(n), src = [];
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      k = 0;
      for (j = 0; j < n; j++) { a = x - off[j][0]; b = y - off[j][1]; if (a >= 0 && b >= 0 && a < w && b < h) { src[k] = pics[j]; use[k++] = (b * w + a) * 3; } }
      if (k < enough) continue;
      top = 0; m = k >> 1; i = y * W + x;
      for (c = 0; c < 3; c++) {
        for (j = 0; j < k; j++) { z = src[j][use[j] + c]; q = j; while (q > 0 && v[q - 1] > z) { v[q] = v[q - 1]; q--; } v[q] = z; }
        b = B[i * 3 + c] = v[m];
        for (lo = hi = m, d = 0, j = 0; j < m; j++) { dl = lo > 0 ? b - v[lo - 1] : 999; dh = hi < k - 1 ? v[hi + 1] - b : 999; if (dl < dh) { d = dl; lo--; } else { d = dh; hi++; } }
        if (d > top) top = d;
      }
      D[i] = min(top, 60);
    }
    var low = B, high = B;
    if (moving) {
      low = new Uint8Array(B); high = new Uint8Array(B);
      for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) for (c = 0; c < 3; c++) {
        i = (y * W + x) * 3 + c; lo = 255; hi = 0;
        for (q = -1; q <= 1; q++) for (k = -3; k <= 3; k += 3) { z = B[i + q * W * 3 + k]; if (z < lo) lo = z; if (z > hi) hi = z; }
        low[i] = lo; high[i] = hi;
      }
    }
    return { B: B, D: D, lo: low, hi: high, X: X, Y: Y, W: W, H: H, moving: moving };
  }

  // ----- The finder -----
  // For pictures w by h with U dots to a metre. It keeps its working room, which is what a phone's short of.
  function finder(w, h, U) {
    var N = NR * NT, arc = new Float32Array(NR), at = new Int32Array(NR), many = new Uint8Array(NR), dx, dy, r, t, j, k = 0;
    // some places in each cell, as steps from his hands: the far cells are bigger, and get more
    for (r = 0; r < NR; r++) { arc[r] = (r + 0.5) * DR * U * RAD; at[r] = k; many[r] = Math.max(1, Math.min(4, Math.round(arc[r] / 1.1))); k += many[r] * NT; }
    dx = new Int16Array(k); dy = new Int16Array(k);
    for (r = 0; r < NR; r++) for (t = 0; t < NT; t++) for (j = 0; j < many[r]; j++) { var a = (t + (j + 0.5) / many[r] - 0.5) * RAD, q = (r + 0.5) * DR * U, i = at[r] + t * many[r] + j; dx[i] = Math.round(q * Math.cos(a)); dy[i] = Math.round(q * Math.sin(a)); }
    var cs = new Float32Array(NT), sn = new Float32Array(NT); for (t = 0; t < NT; t++) { cs[t] = Math.cos((t + 0.5) * RAD); sn[t] = Math.sin((t + 0.5) * RAD); }
    function arrays(n, len) { var l = []; while (l.length < n) l.push(new Float32Array(len)); return l; }
    // Z: each cell's change (three colours from what was there all along, three from the pictures either side); K:
    // how much of that counts; P: the same added up, along the rings and round them; F: what each cell adds to a
    // line of each width that goes through it, and to one that ends there
    var Z = arrays(6, N), K = arrays(2, N), P = [arrays(4, NR * PW), arrays(4, NR * PW)], raw = arrays(4, N), row = new Float32Array(NT);
    var F = FANS.map(function () { return [arrays(2, NR * XT), arrays(2, NR * XT)]; }), kinds = 1;
    var QA = new Float32Array(256), QE = new Float32Array(256); for (j = 0; j < 256; j++) { QA[j] = 1 / (4 + 2 * Math.min(j, 25)); QE[j] = 1 / (6 + (j === 255 ? 6 : Math.min(j, 25))); }

    // One picture round his hands O. f: { f: RGB, s: its shake }; near: the same for the pictures either side
    function look(f, bg, near, L, O) {
      var px = f.f, s = f.s, ox = Math.round(O[0]), oy = Math.round(O[1]), B = bg.B, D = bg.D, lo = bg.lo, hi = bg.hi, W = bg.W, H = bg.H, bx = Math.round(s[0]) - bg.X, by = Math.round(s[1]) - bg.Y;
      var nr = near.map(function (q) { return [q.f, Math.round(s[0] - q.s[0]), Math.round(s[1] - q.s[1])]; }), m = nr.length, Zk;
      kinds = m ? 2 : 1;
      for (Zk = 0; Zk < 6; Zk++) Z[Zk].fill(0);
      for (var r = 0; r < NR; r++) {
        var n = many[r], far = (r + 0.5) * DR * U;
        for (var t = 0; t < NT; t++) {
          var c0 = r * NT + t, ka, ke;
          if (t & 1) { ka = K[0][c0 - 1]; ke = K[1][c0 - 1]; }
          else { var X0 = O[0] + far * cs[t], Y0 = O[1] + far * sn[t]; ka = clear(L, X0, Y0); ke = ka < 1 && m ? clear(L, X0, Y0, true) : 1; if (X0 < 0 || Y0 < 0 || X0 >= w || Y0 >= h) ka = ke = 0; }
          K[0][c0] = ka; K[1][c0] = ke;
          if (ka <= 0 && ke <= 0) continue;
          var c = 0, ca = 0, a0 = 0, a1 = 0, a2 = 0, e0 = 0, e1 = 0, e2 = 0;
          for (var i = at[r] + t * n, end = i + n; i < end; i++) {
            var x = ox + dx[i], y = oy + dy[i];
            if (x < 0 || y < 0 || x >= w || y >= h) continue;
            var p = (y * w + x) * 3, v0 = px[p], v1 = px[p + 1], v2 = px[p + 2], X = x + bx, Y = y + by, bi = Y * W + X, d = X >= 0 && Y >= 0 && X < W && Y < H ? D[bi] : 255, u, z;
            c++;
            if (ka > 0 && d < 255) {
              ca++; u = QA[d]; bi *= 3;
              z = (v0 > hi[bi] ? v0 - hi[bi] : v0 < lo[bi] ? v0 - lo[bi] : 0) * u; a0 += z > 3 ? 3 : z < -3 ? -3 : z;
              z = (v1 > hi[bi + 1] ? v1 - hi[bi + 1] : v1 < lo[bi + 1] ? v1 - lo[bi + 1] : 0) * u; a1 += z > 3 ? 3 : z < -3 ? -3 : z;
              z = (v2 > hi[bi + 2] ? v2 - hi[bi + 2] : v2 < lo[bi + 2] ? v2 - lo[bi + 2] : 0) * u; a2 += z > 3 ? 3 : z < -3 ? -3 : z;
            }
            // (against the ones either side only where he's behind the club: elsewhere the still picture's better)
            if (m && ke > 0 && ka < 0.5) {
              var l0 = 255, h0 = 0, l1 = 255, h1 = 0, l2 = 255, h2 = 0;
              for (var k = 0; k < m; k++) {
                var g = nr[k], X2 = x + g[1], Y2 = y + g[2];
                if (X2 < 0 || Y2 < 0 || X2 >= w || Y2 >= h) continue;
                var o = (Y2 * w + X2) * 3, G = g[0], u0 = G[o], u1 = G[o + 1], u2 = G[o + 2];
                if (u0 < l0) l0 = u0; if (u0 > h0) h0 = u0; if (u1 < l1) l1 = u1; if (u1 > h1) h1 = u1; if (u2 < l2) l2 = u2; if (u2 > h2) h2 = u2;
              }
              if (h0 >= l0) {
                u = QE[d];
                z = (v0 > h0 ? v0 - h0 : v0 < l0 ? v0 - l0 : 0) * u; e0 += z > 3 ? 3 : z < -3 ? -3 : z;
                z = (v1 > h1 ? v1 - h1 : v1 < l1 ? v1 - l1 : 0) * u; e1 += z > 3 ? 3 : z < -3 ? -3 : z;
                z = (v2 > h2 ? v2 - h2 : v2 < l2 ? v2 - l2 : 0) * u; e2 += z > 3 ? 3 : z < -3 ? -3 : z;
              }
            }
          }
          if (!c) { K[0][c0] = K[1][c0] = 0; continue; }
          if (ca) { Z[0][c0] = a0 / ca * ka; Z[1][c0] = a1 / ca * ka; Z[2][c0] = a2 / ca * ka; } else K[0][c0] = 0;
          if (m) { Z[3][c0] = e0 / c * ke; Z[4][c0] = e1 / c * ke; Z[5][c0] = e2 / c * ke; }
        }
      }
      for (var q = 0; q < kinds; q++) { for (var e = 0; e < 3; e++) sums(Z[q * 3 + e], P[q][e]); sums(K[q], P[q][3]); }
      for (var fan = 0; fan < FANS.length; fan++) fields(fan);
    }
    // each ring with the ones round it, then added up all the way round, so any stretch of it is one take-away
    function sums(z, out) {
      var r, t, a, p, v; row.fill(0);
      for (r = 0; r < WIN; r++) for (t = 0; t < NT; t++) row[t] += z[r * NT + t];
      for (r = 0; r < NR; r++) {
        if (r + WIN < NR) for (a = (r + WIN) * NT, t = 0; t < NT; t++) row[t] += z[a + t];
        if (r > WIN) for (a = (r - WIN - 1) * NT, t = 0; t < NT; t++) row[t] -= z[a + t];
        p = r * PW; v = 0; out[p] = 0;
        for (t = 0; t < PAD; t++) out[p + t + 1] = v += row[t + NT - PAD];
        for (t = 0; t < NT; t++) out[p + PAD + t + 1] = v += row[t];
        for (t = 0; t < PAD; t++) out[p + PAD + NT + t + 1] = v += row[t];
      }
    }
    // How much like the middle of a line, or a fan this wide, each cell is: how far it's changed over what's either
    // side of it. And how much like the end of a club: a spot with nothing beside it, or beyond it.
    function ridge(S, fan, V, E) {
      var A = S[0], B = S[1], C = S[2], W = S[3], span = 2 * WIN + 1, r, t; V.fill(-9); E.fill(0);
      for (r = 5; r < NR; r++) {
        var H = fan + Math.floor(1.3 / arc[r]), g = Math.ceil(1 / arc[r]) + (fan || H ? 0 : 1), D = Math.max(Math.ceil(3 / arc[r]), Math.round(fan * 0.8));
        if (H + g + D >= PAD) continue;
        var p = r * PW + PAD, need = 0.3 * (2 * H + 1) * span, side = 0.25 * D * span, o = r * NT;
        for (t = 0; t < NT; t++) {
          var a = p + t - H, b = p + t + H + 1, wi = W[b] - W[a];
          if (wi < need) continue;
          var l1 = a - g, l0 = l1 - D, r1 = b + g, r2 = r1 + D, wl = W[l1] - W[l0], wr = W[r2] - W[r1], okl = wl > side, okr = wr > side;
          if (!okl && !okr) continue;
          var i0 = (A[b] - A[a]) / wi, i1 = (B[b] - B[a]) / wi, i2 = (C[b] - C[a]) / wi, inn = i0 * i0 + i1 * i1 + i2 * i2;
          if (inn < LOW * LOW) { V[o + t] = 0; continue; }
          var m = 1e9, side2 = 0, x, y, z, n;
          if (okl) { x = (A[l1] - A[l0]) / wl; y = (B[l1] - B[l0]) / wl; z = (C[l1] - C[l0]) / wl; m = (i0 - x) * (i0 - x) + (i1 - y) * (i1 - y) + (i2 - z) * (i2 - z); side2 = x * x + y * y + z * z; }
          if (okr) { x = (A[r2] - A[r1]) / wr; y = (B[r2] - B[r1]) / wr; z = (C[r2] - C[r1]) / wr; n = (i0 - x) * (i0 - x) + (i1 - y) * (i1 - y) + (i2 - z) * (i2 - z); if (n < m) m = n; n = x * x + y * y + z * z; if (n > side2) side2 = n; }
          if (inn >= side2) { n = (Math.sqrt(m) - LOW) / FULL; n = n < 0 ? 0 : n > 1 ? 1 : n; if (!okl || !okr) n *= ONE; } else { n = (Math.sqrt(inn) - Math.sqrt(side2)) / FULL; if (n < -0.6) n = -0.6; }
          V[o + t] = n;
        }
        if (r < 14) continue;
        var rad = (r + 0.5) * DR, past = Math.min(NR - 1, r + 10) * PW + PAD, near = Math.min(NR - 1, r + 7) * PW + PAD;
        for (var big = 0; big < 2; big++) {
          var lh = Math.round(fan * 0.8 + (big ? 0.065 : 0.035) / rad / RAD), lo = Math.round(lh + 0.03 / rad / RAD), lw = Math.max(2, Math.round(0.04 / rad / RAD)), w0 = (2 * lh + 1) * span;
          if (lo + lw >= PAD) continue;
          for (t = 0; t < NT; t++) {
            var s = much(S, p + t - lh, p + t + lh + 1, 0.4 * w0);
            if (s < 2 * LOW) continue;
            var e1 = much(S, p + t - lo - lw, p + t - lo, 0.4 * lw * span), e2 = much(S, p + t + lo + 1, p + t + lo + lw + 1, 0.4 * lw * span);
            if (e1 < 0 || e2 < 0) continue;
            // (when past the end of it isn't in the picture, who knows whether that's where it ends: worth half)
            var e3 = much(S, past + t - lh, past + t + lh + 1, 0.3 * w0); if (e3 < 0) e3 = much(S, near + t - lh, near + t + lh + 1, 0.3 * w0);
            s = (s - Math.max(e1, e2, e3, 0) - LOW) / FULL;
            if (e3 < 0) s = Math.min(1, s) / 2;
            if (s > E[o + t]) E[o + t] = s > 1 ? 1 : s;
          }
        }
      }
    }
    function much(S, a, b, least) { var w = S[3][b] - S[3][a]; if (w < least) return -1; var x = S[0][b] - S[0][a], y = S[1][b] - S[1][a], z = S[2][b] - S[2][a]; return Math.sqrt(x * x + y * y + z * z) / w; }
    // Every cell's part in a line this wide: by the still picture, and (the second kind) by the pictures either side
    // of it wherever his body's in the way of that.
    function fields(f) {
      ridge(P[0], FANS[f], raw[0], raw[1]);
      if (kinds > 1) ridge(P[1], FANS[f], raw[2], raw[3]);
      for (var q = 0; q < kinds; q++) {
        var V = F[f][q][0], E = F[f][q][1], r, t, i, k, v, e, o;
        for (r = 0; r < NR; r++) {
          o = r * XT + PAD;
          for (t = 0; t < NT; t++) { i = r * NT + t; k = K[0][i]; v = raw[0][i]; e = raw[1][i]; if (q && k < 0.5) { k = K[1][i] * OVER; v = raw[2][i]; e = raw[3][i]; } V[o + t] = v < -8 || k <= 0 ? 0 : (v - COST) * k * DR; E[o + t] = e * k; }
          // (a thin line can lie between two cells)
          if (!f) { var was = V[o + NT - 1], first = V[o], now, next; for (t = 0; t < NT; t++) { now = V[o + t]; next = t < NT - 1 ? V[o + t + 1] : first; V[o + t] = Math.max(now, was * 0.95, next * 0.95); was = now; } }
          for (t = 0; t < PAD; t++) { V[o - PAD + t] = V[o + NT - PAD + t]; V[o + NT + t] = V[o + t]; E[o - PAD + t] = E[o + NT - PAD + t]; E[o + NT + t] = E[o + t]; }
        }
      }
    }
    var sum = new Float32Array(NT), top = new Float32Array(NT), last = new Int16Array(NT), spot = new Float32Array(NT), shift = SIDES.map(function (b) { var o = new Int32Array(NR); for (var r = 0; r < NR; r++) o[r] = r * XT + PAD + Math.round(Math.atan2(b, (r + 0.5) * DR) / RAD); return o; });
    // How much a cell has changed, by what a line goes by there: the still picture, or (the second kind) the pictures
    // either side of it wherever his body's in the way of that.
    function changed(i, q) { var j = q && K[0][i] < 0.5 ? 3 : 0; return Math.sqrt(Z[j][i] * Z[j][i] + Z[j + 1][i] * Z[j + 1][i] + Z[j + 2][i] * Z[j + 2][i]); }
    // The middle of the club head at the end of a line: the middle of all that's changed there, blur and all.
    function middle(v, O) {
      var e = Math.round(v.end / DR - 0.5), H = FANS[v.fan] + Math.round(0.06 / v.end / RAD), S = 0, X = 0, Y = 0, t0 = Math.round(v.t), r, u, i, m, a, q;
      for (r = Math.max(R0, e - 11); r <= Math.min(NR - 1, e + 1); r++) for (u = -H; u <= H; u++) {
        i = r * NT + ((t0 + u) % NT + NT) % NT; m = changed(i, v.q) - 0.35;
        if (m <= 0) continue;
        if (m > 1.2) m = 1.2;
        m *= arc[r]; a = (t0 + u) * RAD; q = (r + 0.5) * DR * U; S += m; X += m * q * Math.cos(a); Y += m * q * Math.sin(a);
      }
      return S > 0 ? [O[0] + X / S, O[1] + Y / S] : null;
    }
    // Whether a line may only end because the picture does. v.cut: 0 when it's nowhere near the edge, 1 when it is, 2
    // when there's too little left past its end to know, or the shaft's still there, or it can be followed on until it's
    // out of the picture; v.side: that's over a side, not the top or the bottom.
    function cut(v, O) {
      var l = Math.max(1, Math.hypot(v.x - v.ox, v.y - v.oy)), step = DR * U, gx = (v.x - v.ox) / l * step, gy = (v.y - v.oy) / l * step, n = 0, more = 0, usual = [], k, d, c, level;
      // how much has changed at a spot, or how much like a shaft it is; -1 over the top or the bottom, -2 over a side
      function at(x, y, thin) {
        var r = Math.round(Math.hypot(x - O[0], y - O[1]) / DR / U - 0.5), t = Math.round(Math.atan2(y - O[1], x - O[0]) / RAD), big = 0, i, j;
        if (x < 2 || x > w - 3) return -2;
        if (y < 2 || y > h - 3) return -1;
        if (r < 0 || r >= NR) return 0;
        for (j = -1; j <= 1; j++) { i = ((t + j) % NT + NT) % NT; big = Math.max(big, thin ? F[0][v.q][0][r * XT + PAD + i] : changed(r * NT + i, v.q)); }
        return big;
      }
      for (k = -12; k <= -1; k++) usual.push(at(v.x + k * gx, v.y + k * gy));
      level = Math.max(0.4, 0.5 * med(usual));
      v.cut = 0; v.side = false;
      for (k = 1; k <= 10; k++) {
        c = at(v.x + k * gx, v.y + k * gy);
        if (c < 0) { v.cut = n < 3 || more * 2 >= n ? 2 : 1; v.side = c < -1; return; }
        n++; if (c > level) more++;
      }
      // (a quick one bends, so it goes on a little to one side: it's followed from just short of its end, over any gap of
      // a ring or two)
      for (d = -14; d <= 14; d += 2) {
        var a = Math.cos(d * RAD), b = Math.sin(d * RAD), x = v.x - 0.04 / DR * gx, y = v.y - 0.04 / DR * gy, X = gx * a - gy * b, Y = gx * b + gy * a, miss = 0, good = 0;
        for (k = 1; miss < 4 && (c = at(x + k * X, y + k * Y)) >= 0; k++) if (c > level && at(x + k * X, y + k * Y, true) > 0) { good = k; miss = 0; } else miss++;
        if (c < 0 && good * DR > 0.12) { v.cut = 2; v.side = c < -1; return; }
      }
    }
    // where its head is, for the club's way through the swing: its own middle, or a little back from the end of the line
    function headed(v, O) { var m = v.head > 0.3 ? middle(v, O) : null, dx = v.x - v.ox, dy = v.y - v.oy, k = MIDDLE * U / Math.max(0.1 * U, Math.hypot(dx, dy)); v.hx = m ? m[0] : v.x - k * dx; v.hy = m ? m[1] : v.y - k * dy; cut(v, O); return v; }
    // The best few lines and fans out from his hands: { score (metres of good line, and its end), t (which way,
    // degrees), b, fan, end (metres), head (how much like one its end is), x, y (its end), ox, oy (its start), hx, hy
    // (the middle of the head) }. far: the longest one can be, in metres
    function seek(O, most, far) {
      var best = [], t, r, last0 = ringOf(far); for (t = 0; t < NT; t++) best.push(null);
      for (var f = 0; f < FANS.length; f++) for (var q = 0; q < kinds; q++) for (var b = 0; b < SIDES.length; b++) {
        var V = F[f][q][0], E = F[f][q][1], sh = shift[b]; sum.fill(0); top.fill(0);
        for (r = R0; r <= last0; r++) { var o = sh[r]; for (t = 0; t < NT; t++) { var s = sum[t] += V[o + t], e = E[o + t]; if (e > 0) s += HEAD * e; if (s > top[t]) { top[t] = s; last[t] = r; spot[t] = e; } } }
        for (t = 0; t < NT; t++) if (top[t] > 0 && (!best[t] || top[t] > best[t].score)) best[t] = { score: top[t], t: t, b: SIDES[b], bow: 0, fan: f, end: (last[t] + 0.5) * DR, head: spot[t], q: q };
      }
      return best.filter(function (v, i) {
        if (!v) return false;
        for (var k = -7; k <= 7; k++) { var z = best[(i + k + NT) % NT]; if (k && z && (z.score > v.score || z.score === v.score && k < 0)) return false; }
        return true;
      }).sort(function (a, b) { return b.score - a.score; }).slice(0, most || 8).map(function (v) {
        var c = Math.cos(v.t * RAD), s = Math.sin(v.t * RAD), x = O[0] - s * v.b * U, y = O[1] + c * v.b * U;
        v.ox = x + c * FROM * U; v.oy = y + s * FROM * U; v.x = x + c * v.end * U; v.y = y + s * v.end * U;
        return headed(v, O);
      });
    }
    function ringOf(far) { return far ? Math.min(NR - 1, Math.max(R0 + 4, Math.round(far / DR - 0.5))) : NR - 1; }
    // The best line that ends near a place (to, in the picture; give: how far off that may be, metres), bent if it has
    // to be. only: a line to stay with, so just its width is tried
    function trace(O, to, give, only, far) {
      var vx = (to[0] - O[0]) / U, vy = (to[1] - O[1]) / U, re = Math.hypot(vx, vy), te = Math.round(Math.atan2(vy, vx) / RAD), dT = Math.min(PAD - 34, Math.ceil(give / Math.max(re, 0.2) / RAD)), lo = Math.max(R0 + 4, Math.round((re - give) / DR)), hi = Math.min(ringOf(far), Math.round((re + give) / DR));
      var best = null, v = -Infinity, off = new Int32Array(NR), n = 2 * dT + 1, run = new Float32Array(n), first = ((te - dT) % NT + NT) % NT, d, r, f, q;
      for (var R = lo; R <= hi; R += 2) for (var w = 0; w < BOWS.length; w++) for (var b = 0; b < STARTS.length; b++) {
        var Rm = (R + 0.5) * DR, bow = BOWS[w];
        for (r = R0; r <= R; r++) { var z = (r + 0.5) * DR, k = z / Rm; off[r] = r * XT + PAD + clamp(Math.round(Math.atan2(STARTS[b] * (1 - k) + bow * Rm * 4 * k * (1 - k), z) / RAD), -34, 34) + (first > NT / 2 ? first - NT : first); }
        for (f = 0; f < FANS.length; f++) for (q = 0; q < kinds; q++) {
          if (only && (f !== only.fan || q !== only.q)) continue;
          var V = F[f][q][0], E = F[f][q][1]; run.fill(0);
          for (r = R0; r <= R; r++) { var o = off[r]; for (d = 0; d < n; d++) run[d] += V[wrap(o + d, r)]; }
          for (d = 0; d < n; d++) {
            var a = (te - dT + d) * RAD, e = Math.hypot(Math.cos(a) * Rm - vx, Math.sin(a) * Rm - vy) / give;
            if (e > 1.2) continue;
            var spot = E[wrap(R * XT + PAD + (first > NT / 2 ? first - NT : first) + d, R)], score = run[d] + HEAD * spot, val = score - 0.12 * e * e - (bow ? 0.02 : 0);
            if (val > v) { v = val; best = { score: score, t: ((te - dT + d) % NT + NT) % NT, b: STARTS[b], bow: bow, fan: f, end: Rm, head: spot, q: q }; }
          }
        }
      }
      if (!best) return null;
      var c = Math.cos(best.t * RAD), s = Math.sin(best.t * RAD), l = best.b * (1 - FROM / best.end);
      best.x = O[0] + c * best.end * U; best.y = O[1] + s * best.end * U; best.ox = O[0] + (c * FROM - s * l) * U; best.oy = O[1] + (s * FROM + c * l) * U;
      return headed(best, O);
    }
    // (a stretch of a ring that runs off the end of what's kept comes in again at the other)
    function wrap(i, r) { var o = r * XT; return i >= o + XT ? i - NT : i < o ? i + NT : i; }
    return { look: look, seek: seek, trace: trace, U: U };
  }

  // ----- The one way through them all -----
  // How fast a club head can be going at a moment of a swing (metres a second), and how hard it can be turning.
  function quick(t, sw, slow) {
    var v = t < sw.start ? 2.5 : t < sw.top - 0.1 * slow ? lerp(4, 11, (t - sw.start) / 0.25) : t < sw.top ? 9 : t < sw.hit ? lerp(9, 50, (t - sw.top) / (sw.hit - sw.top)) : lerp(50, 12, (t - sw.hit) / (0.35 * slow));
    return v / (t > sw.top - 0.1 ? slow : 1);
  }
  function turning(t, sw, slow) {
    var k = (t - sw.top) / (sw.hit - sw.top), v = t < sw.start ? 8 : t < sw.top - 0.1 * slow ? lerp(20, 80, (t - sw.start) / 0.2) : t < sw.top ? 100 : t < sw.hit ? 100 + 1500 * k * k : lerp(1600, 150, (t - sw.hit) / (0.3 * slow));
    return v / (t > sw.top - 0.1 ? slow * slow : 1);
  }
  // Each picture has a few lines it could be (list: [{ t, s, l }] in time order). The club was on one of them, or it
  // couldn't be seen; its head goes no faster than a club head can and doesn't turn on the spot, so one way through
  // them all is likeliest. → the line for each picture, or null
  function chain(list, sw, U, long) {
    var slow = slowOf(sw), at = [], P = [], best = null, GAP = 0.25 * slow, j, n, i, h;
    list.forEach(function (q, n) {
      at.push(P.length);
      q.l.forEach(function (l) {
        var len = Math.hypot(l.x - l.ox, l.y - l.oy) / U + FROM;
        // (one with no head at its end may be longer than it looks)
        P.push({ n: n, t: q.t, l: l, x: (l.x + q.s[0]) / U, y: (l.y + q.s[1]) / U, c: Math.cos(l.t * RAD), z: Math.sin(l.t * RAD), more: l.head > 0.3 ? 0 : clamp((long ? 1.05 * long : 1.15) - len, 0, 0.5), s: Math.min(0.8, l.score) - 0.05, back: [] });
      });
    });
    at.push(P.length);
    function off(p, x, y) { var dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy); if (!p.more) return d; var k = clamp(dx * p.c + dy * p.z, 0, p.more); return Math.min(d, Math.hypot(dx - k * p.c, dy - k * p.z) + 0.3 * k); }
    for (j = 0; j < P.length; j++) {
      var p = P[j];
      // (it can go unseen for a while at the top, straight behind his hands)
      for (n = p.n - 1; n >= 0; n--) {
        if (p.t - list[n].t > GAP && n < p.n - 1) break;
        for (i = at[n]; i < at[n + 1]; i++) {
          var q = P[i], dt = p.t - q.t, d = Math.min(off(p, q.x, q.y), off(q, p.x, p.y)), k = d / (Math.max(quick(p.t, sw, slow), quick(q.t, sw, slow), quick((p.t + q.t) / 2, sw, slow)) * dt + 0.12);
          if (k > 3) continue;
          var v = q.s, from = null, bend = Math.max(turning(p.t, sw, slow), turning(q.t, sw, slow));
          for (h = 0; h < q.back.length; h++) {
            var b = q.back[h], o = b.q, d0 = q.t - o.t, z = off(p, q.x + (q.x - o.x) * dt / d0, q.y + (q.y - o.y) * dt / d0) / (0.12 + 0.5 * bend * dt * (dt + d0) + 0.06 * dt / d0), u = b.v - 0.06 * Math.min(12, z * z);
            if (u > v) { v = u; from = b; }
          }
          v += p.s - 0.12 * k * k - 0.02 * (p.n - n - 1);
          var step = { q: q, v: v, from: from, end: p };
          p.back.push(step);
          if (!best || v > best.v) best = step;
        }
      }
      if (!best || p.s > best.v) best = { q: null, v: p.s, from: null, end: p };
    }
    var got = {};
    if (best) got[best.end.n] = best.end.l;
    for (; best && best.q; best = best.from) got[best.q.n] = best.q.l;
    return list.map(function (x, i) { return got[i] || null; });
  }

  // How far from his hands the head of a club this long can look at a moment, in metres: about its own length while he's
  // behind the ball and at impact, when it's side on to the phone, and more in between, when it comes nearer.
  function reach(t, sw, long) { return long ? long * (t < sw.start || Math.abs(t - sw.hit) < 0.05 * slowOf(sw) ? 1.15 : 1.45) : 0; }
  // A short line down one of his forearms, to about his elbow, is his arm. (At the top the club can point straight away
  // from the phone, with his hands in front of it.)
  function arm(l, p, O, U, long) {
    return l.end < 0.5 * (long || 1) && [13, 14].some(function (k) { var a = Math.atan2(p[k][1] - O[1], p[k][0] - O[0]) / RAD - l.t; return Math.abs(((a + 540) % 360 + 360) % 360 - 180) < 38 && Math.hypot(p[k][0] - l.x, p[k][1] - l.y) < 0.24 * U; });
  }
  // One that ends on one of his hands is that hand: a glove's as plain as a shaft.
  function hand(l, p, U) { return [15, 16, 17, 18, 19, 20, 21, 22].some(function (k) { return Math.hypot(p[k][0] - l.x, p[k][1] - l.y) < 0.135 * U; }); }
  // With his hands up over his shoulders the club points away from the phone, or it's behind him: a line that goes down
  // from there is his side, or his leg. (Not after impact, when it does go down his back.)
  function side(l, p, O, U) { return O[1] < (p[11][1] + p[12][1]) / 2 - 0.1 * U && l.y > O[1] + 0.15 * U && Math.abs(l.t - 90) < 35; }
  // Where a head should be at a time, from where it was round then (pts: [{ t, x, y, w }], metres): a smooth curve
  // through them that strays don't pull. sg: how far off one can be and still count. → [x, y, how far off that may be]
  function guess(pts, t, span, sg, ends) {
    var near = pts.filter(function (p) { return p.t !== t && Math.abs(p.t - t) <= span; }), n, out = null, go;
    if (near.length < 2 || !ends && (!near.some(function (p) { return p.t < t; }) || !near.some(function (p) { return p.t > t; }))) return null;
    n = near.length >= 5 ? 3 : 2;
    var base = near.map(function (p) { var k = Math.abs(p.t - t) / span / 1.05; k = 1 - k * k * k; return k * k * k * p.w; }), w = base;
    for (go = 0; go < 4; go++) {
      var A = [], a, b, c; for (a = 0; a < n; a++) A.push([0, 0, 0, 0, 0]);
      near.forEach(function (p, i) { var u = (p.t - t) / span, m = [1, u, u * u]; for (a = 0; a < n; a++) { for (b = 0; b < n; b++) A[a][b] += w[i] * m[a] * m[b]; A[a][n] += w[i] * m[a] * p.x; A[a][n + 1] += w[i] * m[a] * p.y; } });
      for (a = 1; a < n; a++) A[a][a] += 1e-3;
      for (a = 0; a < n; a++) { var d = A[a][a] || 1e-9; for (b = a; b < n + 2; b++) A[a][b] /= d; for (c = 0; c < n; c++) if (c !== a) { var k = A[c][a]; for (b = a; b < n + 2; b++) A[c][b] -= k * A[a][b]; } }
      var res = near.map(function (p) { var u = (p.t - t) / span, q = n > 2 ? u * u : 0; return Math.hypot(p.x - A[0][n] - A[1][n] * u - (q ? A[2][n] * q : 0), p.y - A[0][n + 1] - A[1][n + 1] * u - (q ? A[2][n + 1] * q : 0)); }), s = Math.max(sg, 1.5 * res.slice().sort(function (x, y) { return x - y; })[res.length >> 1]);
      out = [A[0][n], A[0][n + 1], s];
      w = base.map(function (x, i) { var k = Math.max(0, 1 - Math.pow(res[i] / (4 * s), 2)); return x * k * k; });
    }
    return out;
  }
  function gapOf(list) { return med(list.slice(1).map(function (q, i) { return q.t - list[i].t; })); }
  // A second look, with that way as a guide: at the pictures it had nothing for, and the ones that don't fit. A
  // plain line keeps its place unless there's one that's plainly better. again(i) looks at picture i again.
  function settle(list, path, sw, U, find, again, long) {
    var slow = slowOf(sw), dt = gapOf(list), to = path.slice(), LEAST = 0.12, GIVE = 0.2, been = {};
    function loose(t) { var k = t < sw.start ? 0.05 : t < sw.top ? 0.1 : t < sw.hit ? lerp(0.12, 0.3, (t - sw.top) / (sw.hit - sw.top)) : lerp(0.3, 0.12, (t - sw.hit) / (0.3 * slow)); return k * Math.max(1, dt * 30 / slow); }
    for (var go = 0; go < 2; go++) {
      var pts = spots(list, to, U);
      list.forEach(function (q, i) {
        var fast = q.t > sw.top && q.t < sw.hit + 0.1 * slow, g = guess(pts, q.t, Math.max(3.2 * dt, (fast ? 0.06 : 0.12) * slow), loose(q.t) * 0.5), l = to[i], z;
        if (!g) return;
        var x = g[0] * U - q.s[0], y = g[1] * U - q.s[1], d = l ? Math.hypot(l.x - x, l.y - y) / U : 0, key = i + ':' + Math.round(x / 4) + ':' + Math.round(y / 4);
        if (l && d <= 1.2 * g[2] + 0.04) {
          // it's where it should be: a shaft that's bent, or whose end isn't plain, is gone over once
          if (l.seen || l.head > 0.5 && l.score > 0.5 && d < 0.06) return;
          again(i); z = find.trace(q.O, [l.x, l.y], 0.12, l, q.far);
          if (z && z.score > l.score - 0.03) to[i] = z; else z = l;
          z.seen = true;
          return;
        }
        if (been[key]) return;
        been[key] = true;
        again(i); z = find.trace(q.O, [x, y], Math.max(0.15, 2.2 * g[2]), null, q.far);
        if (z && (arm(z, q.p, q.O, U, long) || hand(z, q.p, U) || q.t < sw.hit && side(z, q.p, q.O, U))) z = null;
        var has = l ? l.score - Math.min(GIVE, 0.02 * Math.pow(d / g[2], 2)) : LEAST;
        if (z && z.score > LEAST && z.score >= has) { z.seen = true; to[i] = z; } else if (l && has < LEAST) to[i] = null;
      });
    }
    return to;
  }
  function spots(list, path, U, head) { var out = []; list.forEach(function (q, i) { var l = path[i]; if (l) out.push({ i: i, t: q.t, x: ((head ? l.hx : l.x) + q.s[0]) / U, y: ((head ? l.hy : l.y) + q.s[1]) / U, w: Math.min(1, 0.1 + l.score + (l.head || 0)) }); }); return out; }

  // The club head's way through the swing, smoothed: a spot for each picture, [x, y] in the still world's dots, or null
  // where it wasn't seen (but for one picture between two that have it), or was out of the picture (w by h). long: his
  // club, hands to head, in metres: near the edge, one that's a lot shorter has been cut short.
  function trail(list, path, sw, U, w, h, long) {
    var slow = slowOf(sw), dt = gapOf(list), EDGE = 5;
    function outside(x, y) { return x < EDGE || y < EDGE || x > w - EDGE || y > h - EDGE; }
    // One that ends near the edge is only his club's whole length if there's a head there to see. Face-on it goes out of
    // the sides of the picture just where it's side on to the phone, so there it has to be as long as his club too.
    var gone = path.map(function (l) {
      if (!l) return false;
      if (l.cut) return l.head < 0.9 || l.side && l.end < (l.cut > 1 ? 0.9 : 0.75) * long;
      var k = long * U / Math.max(1, Math.hypot(l.x - l.ox, l.y - l.oy));
      return l.end < 0.85 * long && l.head < 0.5 && outside(l.ox + k * (l.x - l.ox), l.oy + k * (l.y - l.oy));
    });
    // (a picture or two between two that it's out of, it's out of too; and one that ends by the edge right beside one of
    // those isn't believed: what looks like a head there can be the last of the shaft)
    gone = gone.map(function (z, i, l) { return z || l[i - 1] && (l[i + 1] || l[i + 2]) || l[i - 2] && l[i + 1]; });
    gone = gone.map(function (z, i, l) { return z || path[i] && path[i].cut && (l[i - 1] || l[i + 1]); });
    var pts = spots(list, path.map(function (l, i) { return gone[i] ? null : l; }), U, true), has = {};
    pts.forEach(function (p) { has[p.i] = true; });
    return list.map(function (q, i) {
      if (gone[i]) return null;
      var fast = q.t > sw.top && q.t < sw.hit + 0.1 * slow, span = Math.max(2.2 * dt, (fast ? 0.035 : 0.07) * slow), me = null, near = [];
      pts.forEach(function (p) { if (p.i === i) me = p; else if (Math.abs(p.t - q.t) <= span) near.push(p); });
      // where the ones before and after it say it was, and how far out that may be: more, the harder a club head turns
      var g = guess(near, q.t, span, 0.02), out = g ? Math.max(g[2], (near.length > 3 ? 0.15 : 0.4) * turning(q.t, sw, slow) * dt * dt) : 0, d = me && g ? Math.hypot(me.x - g[0], me.y - g[1]) : 0, sure = me && (path[i].head > 0.3 || path[i].score > 0.2);
      if (!me || g && d > 3.5 * out + 0.08 || !g && !sure) {
        if (!g || !has[i - 1] || !has[i + 1] || out > 0.06 || outside(g[0] * U - q.s[0], g[1] * U - q.s[1]) || gone.some(function (z, k) { return z && Math.abs(list[k].t - q.t) <= span; })) return null;
        return [g[0] * U, g[1] * U];
      }
      if (!g) return [me.x * U, me.y * U];
      var k = out * out / (out * out + (sure ? 0.0004 : 0.004));
      return [(g[0] + (me.x - g[0]) * k) * U, (g[1] + (me.y - g[1]) * k) * U];
    });
  }
  // How long it can be out of sight, at a moment, for the line to be joined over it.
  function joins(t, sw) { var slow = slowOf(sw); return (t < sw.top - 0.1 * slow ? 0.105 : 0.055) * slow; }
  // Without what was seen only once or twice, cut off from the rest of its way, and barely.
  function whole(way, list, path, sw) {
    var run = [], last = null;
    function end() { if (run.length < 3 && run.every(function (i) { return !path[i] || path[i].score < 1.5 * SURE; })) run.forEach(function (i) { way[i] = null; }); run = []; }
    way.forEach(function (v, i) { if (!v) return; if (last != null && list[i].t - last > joins(last, sw)) end(); run.push(i); last = list[i].t; });
    end();
    return way;
  }
  // The pictures he was still in with the club behind the ball: the longest run of them before he starts that look the
  // same where its head is. (One line that's a little out would break it up, going by those; and from down the line his
  // hands go straight at the phone first, so the club moves before js/track.js sees him start.) With none, it's the one
  // picture it moved least at. → their places in list
  function quiet(list, path, bg, sw, U, w, h) {
    var on = [], best = [], i, k, d, least = Infinity;
    list.forEach(function (q, i) { if (q.t <= sw.start + 0.02 && path[i]) on.push(i); });
    if (!on.length) return best;
    var X = on.map(function (i) { return path[i].x + list[i].s[0]; }), Y = on.map(function (i) { return path[i].y + list[i].s[1]; }), spot = patch(med(X), med(Y), HEADS * U, bg, w, h);
    var l = on.map(function (i) { return spot(list[i]).map(function (d) { return Math.abs(d) > 14 ? d : 0; }); });
    for (i = 0; i < on.length; i++) {
      for (k = i + 1; k < on.length && alike(l[i], l[k]) > 0.85; k++);
      if (k - i >= Math.max(2, best.length)) best = on.slice(i, k);
    }
    if (!best.length) for (best = [on[0]], i = 1; i < on.length; i++) {
      d = Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]) / (list[on[i]].t - list[on[i - 1]].t);
      if (d < least) { least = d; best = [on[i - 1]]; }
    }
    return best;
  }
  function alike(a, b) { var u = 0, v = 0, z = 0, i; for (i = 0; i < a.length; i++) { u += a[i] * b[i]; v += a[i] * a[i]; z += b[i] * b[i]; } return u / Math.max(v, z, 1); }
  // A square of the still world, r dots each way from x, y: a function that gives how a picture differs there from what
  // was there all along, colour by colour (0 out of the picture).
  var HEADS = 0.1;
  function patch(x, y, r, bg, w, h) {
    var R = Math.round(r), W = 2 * R + 1, X = Math.round(x) - R, Y = Math.round(y) - R;
    return function (q) {
      var out = new Float32Array(W * W * 3), a = X - Math.round(q.s[0]), b = Y - Math.round(q.s[1]), i, j, c, k = 0;
      for (j = 0; j < W; j++) for (i = 0; i < W; i++, k += 3) if (i + a >= 0 && j + b >= 0 && i + a < w && j + b < h) for (c = 0; c < 3; c++) out[k + c] = q.f[((j + b) * w + i + a) * 3 + c] - bg.B[((Y + j - bg.Y) * bg.W + X + i - bg.X) * 3 + c];
      return out;
    };
  }

  // ----- The shaft at address -----
  // The pictures from while he was still, made into one so it's as clean as can be, then the line fitted closely to
  // the middle of the shaft all the way down. pics: [{ f, s, p }]. → { x, y (where it starts, near his hands), c, z
  // (which way it points: down to the ball), len, off (how far its spots stray from it, dots), n } in the still
  // world's dots, or null when it can't be seen
  function rest(pics, bg, w, h, U, find) {
    var n = pics.length; if (!n) return null;
    var one = pics[n >> 1], s0 = one.s, add = new Float32Array(w * h * 3), num = new Uint16Array(w * h), f = new Uint8Array(w * h * 3), i, k;
    pics.forEach(function (q) {
      var dx = Math.round(s0[0] - q.s[0]), dy = Math.round(s0[1] - q.s[1]), x, y, a, b;
      for (y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) { a = y * w + x; b = ((y + dy) * w + x + dx) * 3; num[a]++; a *= 3; add[a] += q.f[b]; add[a + 1] += q.f[b + 1]; add[a + 2] += q.f[b + 2]; }
    });
    for (i = 0; i < num.length; i++) for (k = 0; k < 3; k++) f[i * 3 + k] = num[i] ? Math.round(add[i * 3 + k] / num[i]) : 0;
    var p = one.p, O = hands(p), L = body(p, U), feet = Math.max(p[27][1], p[28][1], p[29][1], p[30][1], p[31][1], p[32][1]);
    find.look({ f: f, s: s0 }, bg, [], L, O);
    // it points at the ground, and ends near it: beside his feet, or nearer the phone than they are
    var l = find.seek(O).filter(function (l) { return l.t > 15 && l.t < 165 && l.end > 0.5 && l.y > O[1] + 0.3 * U && l.y > feet - 0.25 * U && l.y < feet + 0.7 * U; })[0];
    if (!l || l.score < 0.2) return null;
    var c = Math.cos(l.t * RAD), z = Math.sin(l.t * RAD), x0 = O[0] - z * l.b * U, y0 = O[1] + c * l.b * U, bx = Math.round(s0[0]) - bg.X, by = Math.round(s0[1]) - bg.Y, pts = [], r, d;
    // how much has changed at a spot between dots
    function change(x, y) {
      if (x < 1 || y < 1 || x >= w - 2 || y >= h - 2) return 0;
      var X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, v = 0;
      for (var k = 0; k < 3; k++) { var i = (Y * w + X) * 3 + k, j = ((Y + by) * bg.W + X + bx) * 3 + k, W = w * 3, B = bg.W * 3, d = (f[i] - bg.B[j]) * (1 - a) * (1 - b) + (f[i + 3] - bg.B[j + 3]) * a * (1 - b) + (f[i + W] - bg.B[j + B]) * (1 - a) * b + (f[i + W + 3] - bg.B[j + B + 3]) * a * b; v += d * d; }
      return Math.sqrt(v);
    }
    for (r = 0.12 * U; r < (l.end - 0.05) * U; r += 1.5) {
      var x = x0 + c * r, y = y0 + z * r, s = 0, m = 0, top = 0, v;
      if (clear(L, x, y) < 0.5) continue;
      for (d = -5; d <= 5; d += 0.5) { v = Math.max(0, change(x - z * d, y + c * d) - 9); s += v; m += v * d; if (v > top) top = v; }
      if (top > 6 && s > 0) pts.push([r, m / s, Math.min(top, 60)]);
    }
    if (pts.length < 8) return null;
    // the line through the middles that strays don't pull
    var a = 0, b = 0, wt = pts.map(function (q) { return q[2]; }), off;
    for (k = 0; k < 8; k++) {
      var S = 0, X = 0, Y = 0, XX = 0, XY = 0;
      pts.forEach(function (q, i) { var u = wt[i]; S += u; X += u * q[0]; Y += u * q[1]; XX += u * q[0] * q[0]; XY += u * q[0] * q[1]; });
      var D = S * XX - X * X; if (!(D > 0)) return null;
      b = (S * XY - X * Y) / D; a = (Y - b * X) / S;
      var e = pts.map(function (q) { return Math.abs(q[1] - a - b * q[0]); }); off = Math.max(0.25, med(e));
      wt = pts.map(function (q, i) { return q[2] * Math.pow(Math.max(0, 1 - Math.pow(e[i] / (4 * off), 2)), 2); });
    }
    var t = l.t * RAD + Math.atan(b), y1 = y0 + c * a, low = 0;
    // it goes down to the ground at least, where the ball is: a dark head on dark grass can't be seen
    for (k = 29; k <= 32; k++) low += p[k][1] / 4;
    return { x: x0 - z * a + s0[0], y: y1 + s0[1], c: Math.cos(t), z: Math.sin(t), len: Math.max(l.end * U, Math.min((low - y1) / Math.sin(t), 1.3 * l.end * U)), off: off, n: pts.length };
  }

  // ----- When he started, and when he hit it -----
  // When the club head left the ball. How it looks lying there is known from while he was still, so how much of that's
  // still there says to the picture when it goes, before his hands have moved enough to tell. calm: from quiet(); line:
  // from rest(). → when, or null
  function left(list, calm, line, bg, sw, U, w, h) {
    var spot = patch(line.x + line.c * line.len, line.y + line.z * line.len, HEADS * U, bg, w, h), slow = slowOf(sw), A = [], i, k, n = 0, all = 0;
    if (calm.length < 2) return null;
    calm.forEach(function (i) { spot(list[i]).forEach(function (d, k) { A[k] = (A[k] || 0) + d / calm.length; }); });
    for (k = 0; k < A.length; k++) if (Math.abs(A[k]) > 20) { n++; all += A[k] * A[k]; } else A[k] = 0;
    if (n < 0.006 * U * U) return null; // (it's the colour of what it's lying on)
    var l = list.filter(function (q) { return q.t >= list[calm[0]].t && q.t < sw.start + 0.4 * slow; }).map(function (q) { var u = 0; spot(q).forEach(function (d, k) { u += d * A[k]; }); return { t: q.t, k: u / all }; });
    // the first picture it's gone from for good, then back to the last that has it (or most of it, and no more in the
    // one before: he'd only shuffled it)
    for (i = 1; i < l.length - 2 && (l[i].k > 0.5 || l[i + 1].k > 0.6 || l[i + 2].k > 0.6); i++);
    if (i >= l.length - 2) return null;
    for (k = i - 1; k >= 0 && l[k].k < 0.85 && !(k && l[k].k > 0.6 && Math.abs(l[k].k - l[k - 1].k) < 0.06); k--);
    if (k < 0) return null;
    var a = Math.min(1, l[k].k), t = lerp(l[k].t, l[k + 1].t, (a - Math.min(0.85, a - 0.1)) / (a - l[k + 1].k)) - 0.03; // (by then it's gone half an inch)
    return t < sw.start - 0.45 * slow || t > sw.start + 0.1 * slow ? null : t;
  }
  // When the ball went. By his hands it's when they're back where they were at address, but one who stands up as he
  // comes down never gets them there. The ball's in every picture until then, and in none after: so, a spot by the end of
  // the line, about as big as one, that looks one way all the way down and another for good from then on, like the ground
  // round it. pics: all of them, in time order. → { x, y (in the still world), t, gap (from the last picture with it to
  // the first without) } or null
  var BALL = 0.0427, BY = 0.25;
  function ball(pics, line, sw, U, w, h) {
    var slow = slowOf(sw), D = BALL * U, R = Math.round((BY + 0.06) * U), W = 2 * R + 1, X = Math.round(line.x + line.c * line.len) - R, Y = Math.round(line.y + line.z * line.len) - R, i, k, c, best = null, seen = new Uint8Array(W * W);
    // the middle look of every dot there in some of the pictures from one moment to another, or -1 when they haven't got it
    function look(from, to, most) {
      var l = pics.filter(function (q) { return q.t > from && q.t < to; }), n, j, z, out = new Int16Array(W * W * 3).fill(-1), v = [];
      l = spread(l.length, most).map(function (i) { return l[i]; });
      for (var y = 0; y < W; y++) for (var x = 0; x < W; x++) for (c = 0; c < 3; c++) {
        for (n = 0, i = 0; i < l.length; i++) {
          var a = x + X - Math.round(l[i].s[0]), b = y + Y - Math.round(l[i].s[1]); if (a < 0 || b < 0 || a >= w || b >= h) continue;
          z = l[i].f[(b * w + a) * 3 + c]; for (j = n++; j > 0 && v[j - 1] > z; j--) v[j] = v[j - 1]; v[j] = z;
        }
        if (n > 2 && n > l.length / 2) out[(y * W + x) * 3 + c] = v[n >> 1];
      }
      return out;
    }
    var A = look(sw.start + 0.25 * slow, sw.hit - 0.07 * slow, 13), B = look(sw.hit + 0.08 * slow, Infinity, 9), d = new Uint8Array(W * W);
    for (i = 0; i < W * W; i++) for (c = i * 3; c < i * 3 + 3; c++) if (A[c] >= 0 && B[c] >= 0) d[i] = Math.max(d[i], Math.min(255, Math.abs(A[c] - B[c])));
    var least = Math.max(16, 6 * med(Array.from(d)));
    for (i = 0; i < W * W; i++) {
      if (seen[i] || d[i] < least) continue;
      // one spot of what's different, and all of it
      var todo = [i], on = [], x0 = W, x1 = 0, y0 = W, y1 = 0, sx = 0, sy = 0, sm = 0, x, y; seen[i] = 1;
      while (todo.length) {
        k = todo.pop(); on.push(k); x = k % W; y = (k - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); sx += x * d[k]; sy += y * d[k]; sm += d[k];
        for (var v = Math.max(0, y - 1); v <= Math.min(W - 1, y + 1); v++) for (var u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) { var z = v * W + u; if (!seen[z] && d[z] >= least) { seen[z] = 1; todo.push(z); } }
      }
      sx /= sm; sy /= sm; var wide = x1 - x0 + 1, tall = y1 - y0 + 1;
      if (Math.min(wide, tall) < 0.55 * D || wide > 2.2 * D + 1 || tall > 2.4 * D + 1 || on.length < 0.3 * D * D || Math.hypot(sx - R, sy - R) > BY * U) continue; // (its shadow can come with it)
      // it stood out from what's round it, which stays as it is, and what's there afterwards doesn't
      var edge = Math.max(2, Math.round(0.5 * D)), n = 0, many = 0, sum = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (y = Math.max(0, y0 - edge); y <= Math.min(W - 1, y1 + edge); y++) for (x = Math.max(0, x0 - edge); x <= Math.min(W - 1, x1 + edge); x++) {
        k = y * W + x; if (A[k * 3] < 0 || B[k * 3] < 0 || x > x0 - 2 && x < x1 + 2 && y > y0 - 2 && y < y1 + 2) continue;
        many++; if (d[k] >= least) continue;
        n++; for (c = 0; c < 3; c++) { sum[0][c] += A[k * 3 + c]; sum[1][c] += B[k * 3 + c]; }
      }
      if (!n || n < 0.75 * many) continue;
      on.forEach(function (k) { for (var c = 0; c < 3; c++) { sum[2][c] += A[k * 3 + c]; sum[3][c] += B[k * 3 + c]; } });
      var apart = [0, 1].map(function (j) { return Math.hypot.apply(null, [0, 1, 2].map(function (c) { return sum[j][c] / n - sum[j + 2][c] / on.length; })); });
      if (apart[1] <= 0.6 * apart[0] && (!best || sm > best.sm)) best = { x: sx + X, y: sy + Y, on: on, sm: sm };
    }
    if (!best) return null;
    // how much of it there is in a picture, 1 all to 0 none, and how unlike either that is: something's over it
    function there(q) {
      var a = X - Math.round(q.s[0]), b = Y - Math.round(q.s[1]), l = [], u = 0, v = 0, z = 0, e = 0;
      best.on.forEach(function (k) {
        var x = k % W + a, y = Math.floor(k / W) + b; if (x < 0 || y < 0 || x >= w || y >= h) return;
        for (var c = 0; c < 3; c++) { var f = q.f[(y * w + x) * 3 + c] - B[k * 3 + c], d = A[k * 3 + c] - B[k * 3 + c]; u += f * d; v += d * d; z += Math.abs(d); l.push([f, d]); }
      });
      if (!v) return { k: 1, odd: 1 };
      l.forEach(function (p) { e += Math.abs(p[0] - u / v * p[1]); });
      return { k: u / v, odd: e / z };
    }
    // It went by the first picture with the bare ground there, and the ones after it the same. (The club head can be over
    // it just before, and over where it was just after. Some of it there, and nothing over it: it went while that one was
    // being taken.)
    var late = pics.filter(function (q) { return q.t > sw.top; }), l = late.map(there), bare = l.map(function (p) { return p.k < 0.15 ? p.odd < 0.35 : p.k < 0.6 && p.odd < 0.1; });
    for (i = 0; i < late.length - 3 && !(bare[i] && bare[i + 1] + bare[i + 2] + bare[i + 3] > 1); i++);
    if (i < 2 || i >= late.length - 3 || l[i - 1].k < 0.6 && l[i - 2].k < 0.6) return null;
    var gap = late[i].t - late[i - 1].t, t = l[i].k > 0.15 ? late[i].t : late[i].t - gap / 2;
    return gap > 0.06 * slow || Math.abs(t - sw.hit) > 0.13 * slow || t < sw.top + 0.12 * slow ? null : { x: best.x, y: best.y, t: t, gap: gap };
  }

  // The same for a practice swing, or when the ball couldn't be told from the grass: when the club head was back nearest
  // to where it lay, and seen both sides of that. (A ball's off about 8 thousandths of a second after.) → seconds or null
  var CLOSE = 0.2, OFF = 0.008;
  function passed(list, way, line, sw, U) {
    var slow = slowOf(sw), x = line.x + line.c * line.len, y = line.y + line.z * line.len, l = [], best = null, i;
    way.forEach(function (v, i) { if (v && Math.abs(list[i].t - sw.hit) < 0.18 * slow) l.push({ t: list[i].t, x: v[0], y: v[1] }); });
    for (i = 1; i < l.length; i++) {
      var a = l[i - 1], b = l[i], dx = b.x - a.x, dy = b.y - a.y, u = clamp(((x - a.x) * dx + (y - a.y) * dy) / Math.max(1e-6, dx * dx + dy * dy), 0, 1), d = Math.hypot(a.x + u * dx - x, a.y + u * dy - y);
      if (b.t - a.t < 0.055 * slow && (!best || d < best.d)) best = { d: d, t: lerp(a.t, b.t, u), end: i === 1 && u < 0.02 || i === l.length - 1 && u > 0.98 };
    }
    return best && !best.end && best.d < CLOSE * U && Math.abs(best.t - sw.hit) < 0.13 * slow && best.t > sw.top + 0.12 * slow ? best.t + OFF * slow : null;
  }

  // ----- All of it -----
  // Which of a swing's pictures to look at (their places in ts): every one on the way down, half of them going back,
  // a few from while he's still. (Taken at 60 a second, that's about 70 of them.) A slow-motion video has more, and to a
  // 120th of a second it's still every one of them on the way down: they come unevenly (twins()), so where the club is in one
  // can't be worked out from the ones either side.
  function wanted(ts, sw) {
    var slow = slowOf(sw), out = [], last = -Infinity, fast = ts.filter(function (t) { return t > sw.top - 0.1 * slow && t < sw.hit + 0.1 * slow; }), fine = med(fast.slice(1).map(function (t, i) { return t - fast[i]; })) < 0.0125;
    ts.forEach(function (t, i) {
      var gap = t < sw.start - 0.02 ? 0.05 : t < sw.top - 0.1 * slow ? 0.028 : t < sw.hit + 0.1 * slow ? fine ? 0.0105 : 0.0145 * slow : t < sw.hit + 0.3 * slow ? 0.028 * slow : Infinity;
      if (t < sw.start - 0.51 || t - last < gap - 0.004) return;
      last = t; out.push(i);
    });
    return out;
  }
  // The pictures to make the still one of: spread over the whole swing, so that he and his club are nowhere for long.
  function spread(n, most) { var out = [], k = Math.min(n, most), i; for (i = 0; i < k; i++) out.push(Math.round((n - 1) * i / Math.max(1, k - 1))); return out; }
  // In a video he's opened there can be more of them than that. Of the ones wanted() leaves out, the ones close to impact say
  // which has the ball in it last (ball()), and a few of the others go in the still picture. → { close, more }: their places
  var NEAR = 0.09, MORE = 8;
  function besides(ts, sw, want) {
    var rest = ts.map(function (t, i) { return i; }).filter(function (i) { return want.indexOf(i) < 0; }), close = function (i) { return Math.abs(ts[i] - sw.hit) < NEAR * slowOf(sw); }, far = rest.filter(function (i) { return !close(i); });
    return { close: rest.filter(close), more: spread(far.length, MORE).map(function (i) { return far[i]; }) };
  }
  // An iPhone's slow motion comes out as an ordinary video with some of its pictures there twice and others left out. The
  // club hasn't moved in the second of two that are the same, and everything here goes by how far it moves, so the second is
  // left out, and gets the first one's club when it's drawn. → [[when it was, when the first was], …], on the way down
  function twins(pics, sw, w, h) {
    var slow = slowOf(sw), on = pics.filter(function (q) { return q.t > sw.top - 0.1 * slow && q.t < sw.hit + 0.3 * slow; }), first, out = [];
    // (how many of every fourth of its dots aren't what they are in another)
    function off(a, b) {
      var k = 0, x, y, j; a = a.f; b = b.f;
      for (y = 0; y < h; y += 2) for (x = 0, j = y * w * 3; x < w; x += 2, j += 6) if (Math.abs(a[j] - b[j]) + Math.abs(a[j + 1] - b[j + 1]) + Math.abs(a[j + 2] - b[j + 2]) > 36) k++;
      return k;
    }
    var n = on.map(function (q, i) { return i ? off(on[i - 1], q) : Infinity; }), usual = n.slice(1).sort(function (a, b) { return a - b; })[Math.floor(0.85 * (n.length - 1))], few = 0.03 * usual;
    // (at the top his club can creep along for a few of them, so it's the first that they all have to be like)
    if (usual > 60) on.forEach(function (q, i) { if (n[i] > few || first !== on[i - 1] && off(first, q) > few) first = q; else out.push([q.t, first.t]); });
    return out;
  }
  // All of those, for a page that has to go and get each one. ts: when each of the video's pictures was, in real seconds.
  function film(ts, sw) {
    var on = [], l; ts.forEach(function (t, i) { if (t >= sw.start - 0.6 && t <= sw.end + 0.15) on.push(i); });
    l = on.map(function (i) { return ts[i]; }); var want = wanted(l, sw), b = besides(l, sw, want);
    return want.concat(b.close, b.more).sort(function (a, b) { return a - b; }).map(function (i) { return on[i]; });
  }

  // The club all through a swing. pics: [{ t, f: RGB, p: his points }] in time order, the ones wanted() asked for; more:
  // others for the still picture ([{ t, f, p }]); sw: { start, top, hit, end, still, ppi }; close: more of them from round
  // impact, to see the ball go in.
  // → { line (rest(), or null), left (when its head left the ball) and hit (when it was back, and the ball went), null
  // where it couldn't tell, gone: whether a ball was seen to go, heads: [{ t, x, y }, null where it wasn't seen], out: 'side' or 'top' when a few of the
  // pictures lost its head over that edge, or '', shake: [{ t, s }] when the phone moved }
  function read(pics, more, w, h, sw, close) {
    var twice = twins(pics, sw, w, h);
    if (twice.length) pics = pics.filter(function (q) { return !twice.some(function (x) { return x[0] === q.t; }); });
    var U = sw.ppi / IN, by = function (a, b) { return a.t - b.t; }, some = pics.concat(more || []).sort(by), all = some.concat(close || []).sort(by);
    var sh = shakes(all.map(function (q) { return q.f; }), all.map(function (q) {
      var x = q.p.map(function (k) { return k[0]; }), y = q.p.map(function (k) { return k[1]; }), m = 0.18 * U;
      return [Math.min.apply(null, x) - m, Math.min.apply(null, y) - m, Math.max.apply(null, x) + m, Math.max.apply(null, y) + m];
    }), w, h);
    all.forEach(function (q, i) { q.s = sh[i]; });
    var use = spread(some.length, 21).map(function (i) { return some[i]; }), bg = still(use.map(function (q) { return q.f; }), use.map(function (q) { return q.s; }), w, h);
    var find = finder(w, h, U), slow = slowOf(sw), list = pics.map(function (q) { return { t: q.t, f: q.f, s: q.s, p: q.p, O: hands(q.p), l: [] }; });
    // the pictures either side of one: far enough off in time that the club has gone
    function either(i) { var out = []; [-0.068, -0.034, 0.034, 0.068].forEach(function (d) { var best = -1, far = Infinity, j, e; for (j = 0; j < list.length; j++) { if (j === i || (list[j].t - list[i].t) * d < 0) continue; e = Math.abs(list[j].t - list[i].t - d * slow); if (e < far) { far = e; best = j; } } if (best >= 0 && out.indexOf(list[best]) < 0) out.push(list[best]); }); return out; }
    function again(i) { var q = list[i]; find.look(q, bg, either(i), q.L || (q.L = body(q.p, U)), q.O); }
    // (nothing on his hands or down his side is his club, and when it's his arm that shows best, neither is what shows less)
    function lines(q, far) { var l = find.seek(q.O, 8, far).filter(function (l) { return !hand(l, q.p, U) && !(q.t < sw.hit && side(l, q.p, q.O, U)); }), his = l.filter(function (l) { return arm(l, q.p, q.O, U, long); }); return his.length ? l.slice(0, l.indexOf(his[0])) : l; }
    // First the line at address, from the pictures he was still in, and how long his club is by that. With no line
    // there's nothing: what couldn't be seen lying still isn't there to follow.
    var long = 0; list.forEach(function (q, i) { again(i); q.l = lines(q); });
    var path = chain(list, sw, U), calm = quiet(list, path, bg, sw, U, w, h), line = rest(calm.map(function (i) { return list[i]; }), bg, w, h, U, find), way = list.map(function () { return null; }), from = null, hit = null;
    if (line) {
      var gone = ball(all, line, sw, U, w, h); if (gone) sw = timed({ hit: gone.t }, sw);
      long = line.len / U; if (calm.length < 2) long = Math.max(long, 1.15); // (he never kept it still, so it may be longer than it looked)
      // one that's too long has run on into a shadow, say (but not when it's far better than any that's short enough)
      list.forEach(function (q, i) {
        q.far = reach(q.t, sw, long);
        if (!q.l.some(function (l) { return l.end > q.far; })) return;
        again(i); var l = lines(q, q.far);
        if (l.length && l[0].score > q.l[0].score - 0.2) q.l = l; else q.far = 0;
      });
      path = settle(list, chain(list, sw, U, long), sw, U, find, again, long).map(function (l) { return l && l.score >= SURE ? l : null; }); way = whole(trail(list, path, sw, U, w, h, long), list, path, sw);
      from = left(list, calm, line, bg, sw, U, w, h); hit = gone ? gone.t : passed(list, way, line, sw, U);
    } else path = way;
    var moved = sh.some(function (s) { return Math.hypot(s[0], s[1]) > 0.7; }), away = path.filter(function (l, i) { return l && l.cut && !way[i] && list[i].t < (hit || sw.hit); });
    return { line: line, left: from, hit: hit, gone: !!gone, heads: way.map(function (v, i) { return v && { t: list[i].t, x: v[0], y: v[1] }; }), out: away.length < 3 ? '' : 2 * away.filter(function (l) { return l.side; }).length >= away.length ? 'side' : 'top', times: list.map(function (q) { return q.t; }), still: calm.map(function (i) { return list[i].t; }), shake: moved ? all.map(function (q) { return { t: q.t, s: q.s }; }) : null, path: path, list: list, twins: twice };
  }

  // The swing's own times put right by the club's: when its head left the ball, and when it was back, where it could tell.
  // (Everything from here on goes by them.) → sw again, with club: true when the start is the club's.
  function timed(c, sw) {
    var o = {}, k; for (k in sw) o[k] = sw[k];
    if (c.left != null && c.left < sw.top - 0.25) { o.start = c.left; o.club = true; }
    if (c.hit != null && c.hit > sw.top + 0.1) o.hit = c.hit;
    return o;
  }

  // ----- What it says -----
  // How the club head came down against how it went back, at the same places along the line up his shaft: inches square
  // to that line, + for over it (up, and out on the ball's side). r: what read() gives; to: which side of him the
  // ball's on in the picture, +1 right, −1 left. → { back, down (how far off the line it was, in the middle of the
  // swing), over (down against back), n (how many places both were seen at) } or null when too little of it was
  var FROM_BALL = 0.5, TO_HANDS = 1.4, EVERY = 0.1, FEW = 5;
  function plane(r, sw, to) {
    var w = passes(r, sw, to);
    return w && w.over.length >= FEW ? { back: med(w.back), down: med(w.down), over: med(w.over), n: w.over.length } : null;
  }
  // The same for each way by itself, because one can be seen when the other can't: → { back, down }, either of them null when
  // too little of it was, or null when that's both.
  function sides(r, sw, to) {
    var w = passes(r, sw, to), of = function (l) { return l.length < FEW ? null : med(l); }, b = w && of(w.back), d = w && of(w.down);
    return w && (b != null || d != null) ? { back: b, down: d } : null;
  }
  // How far off the line it was at each of those places: going back, coming down, and the one against the other where it was
  // seen both times.
  function passes(r, sw, to) {
    var L = r.line, U = sw.ppi / IN; if (!L) return null;
    var bx = L.x + L.c * L.len, by = L.y + L.z * L.len, k = to < 0 ? -1 : 1;
    function run(a, b) { return way(r, sw, a, b).map(function (l) { return l.map(function (p) { return { s: ((bx - p[0]) * L.c + (by - p[1]) * L.z) / U, d: k * ((p[0] - bx) * L.z - (p[1] - by) * L.c) / sw.ppi }; }); }); }
    // how far off the line it was when it passed a place: the first time going back, the last coming down
    function pass(ls, s, last) {
      var out = null;
      ls.forEach(function (l) { for (var i = 1; i < l.length && (last || out == null); i++) { var a = l[i - 1], b = l[i]; if ((a.s - s) * (b.s - s) <= 0 && a.s !== b.s) out = a.d + (b.d - a.d) * (s - a.s) / (b.s - a.s); } });
      return out;
    }
    var up = run(sw.start - 0.15, sw.top), down = run(sw.top, near(r, sw)[1]), A = [], B = [], D = [];
    for (var s = FROM_BALL; s < TO_HANDS + 0.01; s += EVERY) { var a = pass(up, s), b = pass(down, s, true); if (a != null) A.push(a); if (b != null) B.push(b); if (a != null && b != null) D.push(b - a); }
    return { back: A, down: B, over: D };
  }

  // ----- For the page: what it draws -----
  // What read() found, small enough to post: { line (at address, or null), left, hit, gone, out, heads: [{ t, x, y (the club
  // head), a, b (the top of the shaft, by his hands) }, null where it wasn't seen], none (when that was), shake, twins, plane, sides }. All in the first
  // picture's dots: in a picture that the phone had moved by then, it's shake's that much less (moved()).
  function told(r, sw, to) {
    return { line: r.line && { x: r.line.x, y: r.line.y, c: r.line.c, z: r.line.z, len: r.line.len }, left: r.left, hit: r.hit, gone: r.gone, out: r.out, shake: r.shake, twins: r.twins, plane: to ? plane(r, timed(r, sw), to) : null, sides: to ? sides(r, timed(r, sw), to) : null,
      heads: r.heads.map(function (v, i) { var q = r.list[i], l = r.path[i], g = l ? [l.ox, l.oy] : q.O; return v && { t: v.t, x: v.x, y: v.y, a: g[0] + q.s[0], b: g[1] + q.s[1] }; }), none: r.list.filter(function (q, i) { return !r.heads[i]; }).map(function (q) { return q.t; }) };
  }
  // The same with its times moved on by d seconds (GolfTrack.later).
  function later(c, d) {
    var out = {}, k, on = function (t) { return t == null ? t : t + d; }; for (k in c) out[k] = c[k];
    out.left = on(c.left); out.hit = on(c.hit);
    out.shake = c.shake && c.shake.map(function (q) { return { t: on(q.t), s: q.s }; });
    out.twins = c.twins && c.twins.map(function (x) { return x.map(on); });
    out.heads = c.heads.map(function (v) { return v && { t: on(v.t), x: v.x, y: v.y, a: v.a, b: v.b }; });
    out.none = c.none && c.none.map(on);
    return out;
  }
  // How far the phone had moved at a moment of it.
  function moved(c, t) {
    var l = c.shake, i = 0; if (!l || !l.length) return [0, 0];
    while (i < l.length - 2 && l[i + 1].t <= t) i++;
    var a = l[i], b = l[Math.min(i + 1, l.length - 1)], k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    return [lerp(a.s[0], b.s[0], k), lerp(a.s[1], b.s[1], k)];
  }
  // The spots it was seen at, in runs: a picture or two where it wasn't is joined over, but not more than that.
  function runs(c, sw) {
    var out = [], run = null, last = null;
    c.heads.forEach(function (p) { if (!p) return; if (!last || p.t - last.t > joins(last.t, sw)) out.push(run = []); run.push(p); last = p; });
    return out;
  }
  // The club head's way from one moment to another, as smooth lines with a gap wherever it wasn't seen:
  // [[[x, y], …], …]
  var FINE = 5;
  function way(c, sw, from, to) {
    return runs(c, sw).map(function (l) { return smooth(l, from, to); }).filter(function (l) { return l.length > 1; });
  }
  // (a curve through every spot, each stretch of it bent by the ones either side, cut off at from and to)
  function smooth(l, from, to) {
    var out = [], i, k;
    for (i = 0; i < l.length - 1; i++) {
      var a = l[Math.max(0, i - 1)], b = l[i], d = l[i + 1], e = l[Math.min(l.length - 1, i + 2)];
      if (d.t < from || b.t > to) continue;
      for (k = 0; k <= FINE; k++) { var t = b.t + (d.t - b.t) * k / FINE; if (t < from - 1e-6 || t > to + 1e-6 || k === FINE && i < l.length - 2 && d.t <= to) continue; out.push(curve(a, b, d, e, t)); }
      if (to < d.t && to > b.t) out.push(curve(a, b, d, e, to));
      if (from > b.t && from < d.t) out.unshift(curve(a, b, d, e, from));
    }
    return out;
  }
  function curve(a, b, d, e, t) {
    var h = d.t - b.t, u = (t - b.t) / h, u2 = u * u, u3 = u2 * u, m = function (k) { return [d.t > a.t ? (d[k] - a[k]) / (d.t - a.t) * h : 0, e.t > b.t ? (e[k] - b[k]) / (e.t - b.t) * h : 0]; };
    return ['x', 'y'].map(function (k) { var v = m(k); return (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * v[0] + (3 * u2 - 2 * u3) * d[k] + (u3 - u2) * v[1]; });
  }
  // The club at one moment: { x, y, a, b } like a head's, or null when it wasn't seen then.
  function runAt(c, sw, t) { return runs(c, sw).filter(function (l) { return l.length > 1 && t >= l[0].t - 0.03 && t <= l[l.length - 1].t + 0.03; })[0]; }
  function clubAt(c, sw, t) {
    var l = runAt(c, sw, t), i = 0; if (!l) return null;
    while (i < l.length - 2 && l[i + 1].t <= t) i++;
    var p = l[i], q = l[i + 1], k = clamp((t - p.t) / (q.t - p.t), 0, 1), v = curve(l[i - 1] || p, p, q, l[i + 2] || q, clamp(t, p.t, q.t));
    return { x: v[0], y: v[1], a: lerp(p.a, q.a, k), b: lerp(p.b, q.b, k) };
  }

  // From when to when the club head's way is drawn: [from, to]. It starts once the head's clear of where it lay (he may
  // waggle it, or draw it straight back at the phone, which only looks like a wobble), and ends when it's back there.
  // Where it wasn't seen by the ball, the swing's own start and impact stand.
  var AFTER = 0.03, BY_BALL = 0.1;
  function near(c, sw) {
    var L = c.line, slow = slowOf(sw), from = sw.start - 0.15, last = sw.hit + AFTER * slow, to = last, least = Infinity, t, d;
    if (!L) return [from, to];
    function off(t) { var q = clubAt(c, sw, t); return q ? Math.hypot(q.x - L.x - L.c * L.len, q.y - L.y - L.z * L.len) : Infinity; }
    for (t = sw.start - 0.25; t < sw.start + 0.45 * slow; t += 0.01) if (off(t) < BY_BALL * sw.ppi / IN) from = t;
    for (t = sw.hit - 0.08 * slow; t <= last + 1e-6; t += 0.004 * slow) if ((d = off(t)) < least) { least = d; to = t; }
    return [from, to];
  }

  // Everything there is to draw at a moment of the swing, in that picture's own dots: { line: the two ends of the line
  // along his shaft at address, carried on up past him and down to the ball; back and down: the club head's way so far,
  // as way() gives it; now: the club at that moment, if it was seen then }. (After impact his body's in the way, so its
  // way stops there.)
  var PAST = 1.7, UNDER = 0.08, STAYS = 0.05;
  // Was it seen then? Near enough to a picture it was in, yes; but before the first of a run of them, or after the last,
  // only in one that wasn't looked at, and only while it can't have gone far.
  function there(c, sw, t) {
    var l = runAt(c, sw, t); if (!l) return false;
    var n = l.length, early = t < l[0].t, a = early ? l[0] : l[n - 1], b = early ? l[1] : l[n - 2], by = early ? a.t - t : t - a.t, near0 = t < sw.start + 0.02 ? 0.036 : 0.021 * slowOf(sw);
    if (by > 0.002) return !(c.none || []).some(function (x) { return Math.abs(x - t) < 0.002; }) && by * Math.hypot(a.x - b.x, a.y - b.y) / Math.abs(a.t - b.t) < STAYS * sw.ppi / IN;
    return l.some(function (p) { return Math.abs(p.t - t) < near0; });
  }
  function drawn(c, sw, t) {
    (c.twins || []).some(function (x) { return Math.abs(x[0] - t) < 1e-3 && (t = x[1], true); });
    var U = sw.ppi / IN, off = moved(c, t), L = c.line, ends = near(c, sw), now = t <= sw.hit + AFTER * slowOf(sw) + 1e-6 && there(c, sw, t) ? clubAt(c, sw, t) : null;
    function own(l) { return l.map(function (p) { return [p[0] - off[0], p[1] - off[1]]; }); }
    return { line: L && own([[L.x - L.c * PAST * U, L.y - L.z * PAST * U], [L.x + L.c * (L.len + UNDER * U), L.y + L.z * (L.len + UNDER * U)]]),
      back: way(c, sw, ends[0], Math.min(t, sw.top)).map(own), down: t > sw.top ? way(c, sw, sw.top, Math.min(t, ends[1])).map(own) : [],
      now: now && { head: [now.x - off[0], now.y - off[1]], grip: [now.a - off[0], now.b - off[1]] } };
  }

  var api = { hands: hands, body: body, clear: clear, shakes: shakes, still: still, finder: finder, chain: chain, settle: settle, trail: trail, whole: whole, hand: hand, side: side, quiet: quiet, rest: rest, left: left, ball: ball, passed: passed, timed: timed, wanted: wanted, spread: spread, besides: besides, twins: twins, film: film, read: read, plane: plane, sides: sides, told: told, later: later, moved: moved, way: way, clubAt: clubAt, near: near, drawn: drawn, IN: IN };

  // ----- As its own worker -----
  // In: { id, pics: [{ t, blob (a JPEG), p: his points }] in time order, sw, to }. Out: { id, out: told(), ms }, or
  // { id, bad }; and { cant: true } before anything when this browser's workers can't draw a picture.
  function work(g) {
    // It needs nothing from the network, and the page's Content Security Policy doesn't reach into a worker, so its ways
    // out are shut before it's given a picture (js/tracker.js does the same).
    ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'BroadcastChannel', 'Worker', 'SharedWorker', 'importScripts', 'indexedDB', 'caches'].forEach(function (k) {
      for (var o = g; o; o = Object.getPrototypeOf(o)) if (Object.prototype.hasOwnProperty.call(o, k)) try { delete o[k]; } catch (e) { /* not one it lets go of */ }
      try { Object.defineProperty(g, k, { value: undefined, configurable: false, writable: false }); } catch (e) { /* the same */ }
    });
    var x = null, w = 0, h = 0;
    try { if (!new OffscreenCanvas(1, 1).getContext('2d')) throw 0; } catch (e) { g.postMessage({ cant: true }); return; }
    function pixels(q) {
      return createImageBitmap(q.blob).then(function (b) {
        if (!x || b.width !== w || b.height !== h) { w = b.width; h = b.height; x = new OffscreenCanvas(w, h).getContext('2d', { alpha: false, willReadFrequently: true }); }
        x.drawImage(b, 0, 0);
        if (b.close) b.close();
        var d = x.getImageData(0, 0, w, h).data, f = new Uint8Array(w * h * 3), i, j;
        for (i = 0, j = 0; j < f.length; i += 4, j += 3) { f[j] = d[i]; f[j + 1] = d[i + 1]; f[j + 2] = d[i + 2]; }
        return { t: q.t, f: f, p: q.p };
      });
    }
    function all(l) { var out = []; return l.reduce(function (was, q) { return was.then(function () { return pixels(q); }).then(function (v) { out.push(v); }); }, Promise.resolve()).then(function () { return out; }); }
    g.onmessage = function (e) {
      var d = e.data, l = d.pics, ts = l.map(function (q) { return q.t; }), want = wanted(ts, d.sw), b = besides(ts, d.sw, want), t0 = Date.now(), some = function (is) { return all(is.map(function (i) { return l[i]; })); };
      Promise.resolve().then(function () {
        if (want.length < 12) throw new Error('few');
        return Promise.all([some(want), some(b.more), some(b.close)]).then(function (v) { g.postMessage({ id: d.id, out: told(read(v[0], v[1], w, h, d.sw, v[2]), d.sw, d.to), ms: Date.now() - t0 }); });
      }).catch(function (err) { g.postMessage({ id: d.id, bad: String(err && err.message || err) }); });
    };
  }
  // ----- In the page -----
  // Starts it: { find(pics, sw, to), stop() }, or null when it's plain from here that this browser can't. find() gives a
  // promise of what told() says; of null when it looked and couldn't make his club out; or of undefined when it never
  // looked: its worker can't draw a picture, or took longer than LATE over one (then it's stopped for good), or he'd swung
  // again twice before it got to this one. It does one at a time, and only the newest waits.
  var SRC = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '', LATE = 40000;
  api.start = function () {
    var w = null, on = null, next = null, timer = 0, n = 0;
    if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') return null;
    try { w = new Worker(SRC); } catch (e) { return null; }
    function go(q) { on = q; if (q) { timer = setTimeout(stop, LATE); w.postMessage(q.ask); } }
    function stop() { var l = [on, next]; clearTimeout(timer); if (w) w.terminate(); w = on = next = null; l.forEach(function (q) { if (q) q.yes(); }); }
    w.onerror = stop;
    w.onmessage = function (e) {
      var d = e.data, q = on, then = next;
      if (d.cant) { stop(); return; }
      if (!q || d.id !== q.ask.id) return;
      clearTimeout(timer);
      next = null;
      go(then);
      q.yes(d.out || null);
    };
    return { stop: stop, find: function (pics, sw, to) {
      return new Promise(function (yes) {
        var q = { yes: yes, ask: { id: ++n, pics: pics, sw: { start: sw.start, top: sw.top, hit: sw.hit, end: sw.end, ppi: sw.ppi }, to: to } };
        if (!w) { yes(); return; }
        if (!on) { go(q); return; }
        if (next) next.yes();
        next = q;
      });
    } };
  };
  if (typeof document === 'undefined' && typeof importScripts === 'function') work(self);
  return api;
});
