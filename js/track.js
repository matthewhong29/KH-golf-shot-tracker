/* The H Golf: his swing, followed live by the phone's camera (Practice → Swing → Track your swing live).
   js/tracker.js says where his joints are in each picture; this file makes a swing of them: whether all
   of him is in the picture, whether he's set up and still, where each swing starts, tops out, strikes and
   finishes, how far his head and hips moved (in inches, from his height), whether his back kept its
   angle, and what to say about it. The tracker can't see a club: js/shaft.js finds that in the pictures
   afterwards, and what it says about the swing plane is put into words here (m.plane and m.sides; checks, lineSay). Only what one
   camera can really show is measured, so not how far he turns: a picture is flat.
   No DOM here, so the node tests use this file too, with a golfer made by numbers (tests/golfer.js).
   The page's part is in js/app.js ("Practice: the live swing tracker"). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfTrack = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The tracker's 33 points: his own left and right, not the picture's.
  var EARS = [7, 8], SHOULDERS = [11, 12], ELBOWS = [13, 14], WRISTS = [15, 16], HIPS = [23, 24], KNEES = [25, 26], ANKLES = [27, 28], HEELS = [29, 30], TOES = [31, 32];
  var FRAME = SHOULDERS.concat(HIPS, KNEES, ANKLES);
  // The lines drawn on him: arms, body, legs and feet.
  var BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];

  function med(l) { if (!l.length) return NaN; var s = l.slice().sort(function (a, b) { return a - b; }), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
  function mean(l) { return l.reduce(function (a, b) { return a + b; }, 0) / l.length; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function mid(p, k) { return [(p[k[0]][0] + p[k[1]][0]) / 2, (p[k[0]][1] + p[k[1]][1]) / 2]; }
  function d3(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2])); }

  // One picture of him: { t: seconds, p: his 33 points as [x, y, how sure] in the picture's dots, w: the
  // same points in the tracker's own metres [x, y, z], or null }.

  // ----- How big he is in the picture -----
  // The picture's dots in one inch where he stands. The tracker also gives his joints in metres, for a
  // person of its own idea of an average size: from ear to ankle along his bones, however he's bent. His
  // real height puts that right; without it, its idea stands (within about 15%).
  var CHAIN = 1.13; // his height is this many times the way from his ears to his ankles along his bones
  function scale(frames, heightIn) {
    var ks = [], cs = [];
    frames.forEach(function (f) {
      if (!f.w) return;
      var a = 0, b = 0, m = [0, 0, 0, 0];
      FRAME.forEach(function (k) { m[0] += f.p[k][0] / 8; m[1] += f.p[k][1] / 8; m[2] += f.w[k][0] / 8; m[3] += f.w[k][1] / 8; });
      FRAME.forEach(function (k) { var x = f.w[k][0] - m[2], y = f.w[k][1] - m[3]; a += (f.p[k][0] - m[0]) * x + (f.p[k][1] - m[1]) * y; b += x * x + y * y; });
      var c = function (k) { return [0, 1, 2].map(function (i) { return (f.w[k[0]][i] + f.w[k[1]][i]) / 2; }); };
      if (!(a > 0) || !(b > 0)) return;
      ks.push(a / b);
      cs.push(d3(c(EARS), c(SHOULDERS)) + d3(c(SHOULDERS), c(HIPS)) + (d3(f.w[23], f.w[25]) + d3(f.w[24], f.w[26]) + d3(f.w[25], f.w[27]) + d3(f.w[26], f.w[28])) / 2);
    });
    if (!ks.length) return null;
    // (its idea of a grown-up's bones hardly changes; a chain far from it is a bad look at his legs)
    return heightIn > 0 ? med(ks) * clamp(med(cs), 1.3, 1.5) * CHAIN / heightIn : med(ks) * 0.0254;
  }

  // ----- A line through noisy points -----
  // The value and slope at t of the quadratic that fits the points within `half` seconds of it best, the
  // near ones counting most. null with under two.
  function fit(ts, vs, t, half) {
    var s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0, n = 0, i, d, w, k;
    for (i = 0; i < ts.length; i++) {
      d = ts[i] - t;
      if (d <= -half || d >= half || vs[i] == null) continue;
      k = Math.abs(d / half); w = 1 - k * k * k; w = w * w * w; n++;
      s0 += w; y0 += w * vs[i]; w *= d; s1 += w; y1 += w * vs[i]; w *= d; s2 += w; y2 += w * vs[i]; w *= d; s3 += w; w *= d; s4 += w;
    }
    if (!n) return null;
    if (n < 2) return { v: y0 / s0, d: 0 };
    var det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
    if (n < 4 || Math.abs(det) < 1e-14) { det = s0 * s2 - s1 * s1; return Math.abs(det) < 1e-12 ? { v: y0 / s0, d: 0 } : { v: (y0 * s2 - y1 * s1) / det, d: (s0 * y1 - s1 * y0) / det }; }
    return { v: (y0 * (s2 * s4 - s3 * s3) - s1 * (y1 * s4 - y2 * s3) + s2 * (y1 * s3 - y2 * s2)) / det, d: (s0 * (y1 * s4 - y2 * s3) - y0 * (s1 * s4 - s2 * s3) + s2 * (s1 * y2 - s2 * y1)) / det };
  }
  // Where a line through points comes down to nothing.
  function run0(xs, ys) {
    var mx = mean(xs), my = mean(ys), a = 0, b = 0;
    xs.forEach(function (x, i) { a += (x - mx) * (ys[i] - my); b += (x - mx) * (x - mx); });
    return a > 0 && b > 0 ? mx - my * b / a : NaN;
  }

  // The same, with a stray point or two among them: from the middle of the slopes between every two.
  function steady0(xs, ys) {
    if (xs.length < 4) return run0(xs, ys);
    var m = [];
    xs.forEach(function (x, i) { for (var j = i + 1; j < xs.length; j++) m.push((ys[j] - ys[i]) / (xs[j] - x)); });
    var a = med(m);
    return a > 0 ? med(xs.map(function (x, i) { return x - ys[i] / a; })) : NaN;
  }

  // ----- Finding a swing -----
  // His hands, in inches from where they were at address: up is up, and x is the picture's. Both are on
  // the club, so each wrist is measured from its own place and the one the tracker's surer of counts for
  // more; when one's hidden behind him (down the line, the far one), only the other counts. even: how much each
  // counts, the same in every picture: when the tracker goes over from one to the other, it looks like a move.
  function handsFrom(frames, still, ppi, even) {
    var at = {}, sure = {};
    WRISTS.forEach(function (k) {
      at[k] = [0, 1].map(function (c) { return med(still.map(function (f) { return f.p[k][c]; })); });
      sure[k] = mean(frames.map(function (f) { return f.p[k][2]; }));
    });
    var one = sure[15] < 0.62 * sure[16] ? 16 : sure[16] < 0.62 * sure[15] ? 15 : 0, was = [0, 0];
    return frames.map(function (f) {
      var d = {}, w = {}, sum = 0, g;
      WRISTS.forEach(function (k) { d[k] = [(f.p[k][0] - at[k][0]) / ppi, (at[k][1] - f.p[k][1]) / ppi]; w[k] = one && one !== k ? 0 : even ? even[k] : trust(f.p[k][2]); sum += w[k]; });
      if (!one && Math.hypot(f.p[15][0] - f.p[16][0], f.p[15][1] - f.p[16][1]) > 8 * ppi) {
        // they can't be that far apart (how far each has gone can differ by that: they turn over one another at the
        // top): the one nearer where the hands just were
        var k = Math.hypot(d[15][0] - was[0], d[15][1] - was[1]) * w[16] < Math.hypot(d[16][0] - was[0], d[16][1] - was[1]) * w[15] ? 15 : 16;
        g = d[k];
      } else g = [0, 1].map(function (c) { return (d[15][c] * w[15] + d[16][c] * w[16]) / sum; });
      was = g;
      return g;
    });
  }
  function trust(sure) { return Math.pow(Math.max(0.05, sure), 4); }
  function spread(pts) { // the widest any two of them are apart, near enough: across their box
    var x = pts.map(function (p) { return p[0]; }), y = pts.map(function (p) { return p[1]; });
    return Math.hypot(Math.max.apply(null, x) - Math.min.apply(null, x), Math.max.apply(null, y) - Math.min.apply(null, y));
  }
  // A place on the way between two pictures, nearest to (x, y).
  function nearest(ts, g, from, to, x, y) {
    var best = { t: NaN, far: Infinity };
    for (var i = 1; i < ts.length; i++) {
      if (ts[i] < from || ts[i - 1] > to) continue;
      var dx = g[i][0] - g[i - 1][0], dy = g[i][1] - g[i - 1][1], l = dx * dx + dy * dy, k = l ? clamp(((x - g[i - 1][0]) * dx + (y - g[i - 1][1]) * dy) / l, 0, 1) : 0;
      var far = Math.hypot(g[i - 1][0] + k * dx - x, g[i - 1][1] + k * dy - y);
      if (far < best.far) best = { t: ts[i - 1] + k * (ts[i] - ts[i - 1]), far: far };
    }
    return best;
  }
  // The pictures of him: one where the tracker took someone else, or something, for him has its hips a
  // long way from the rest, or a body of another size.
  function his(frames) {
    if (frames.length < 5) return frames;
    var tall = function (f) { return Math.abs(mid(f.p, ANKLES)[1] - mid(f.p, EARS)[1]); }, h = med(frames.map(tall)), x = med(frames.map(function (f) { return mid(f.p, HIPS)[0]; })), y = med(frames.map(function (f) { return mid(f.p, HIPS)[1]; }));
    return frames.filter(function (f) { var m = mid(f.p, HIPS), t = tall(f); return Math.hypot(m[0] - x, m[1] - y) < 0.28 * h && t > 0.6 * h && t < 1.6 * h; });
  }
  // The swing in these pictures (in time order, a second or so before it to half a second after), or null.
  // He's still; his hands go up, stop, fall fast past where they started, and go up again. o: { height,
  // in inches }. → { start, top, hit, end: seconds; still: [from, to], the spell he was still at address;
  // ppi; hands: his hands in every picture; high: how far they rose, inches }
  function find(frames, o) {
    frames = his(frames);
    var n = frames.length, H = o && o.height > 0 ? o.height : 69, i, j;
    if (n < 10) return null;
    var ppi = scale(frames, o && o.height);
    if (!(ppi > 0)) return null;
    var ts = frames.map(function (f) { return f.t; });
    var rough = frames.map(function (f) { return hand(f, ppi); });
    var head = frames.map(function (f) { var m = mid(f.p, EARS); return [m[0] / ppi, m[1] / ppi]; });
    var up = frames.map(function (f, k) { return mid(f.p, HIPS)[1] / ppi - rough[k][1]; }); // hands above his hips
    up = up.map(function (v, k) { return k && k < n - 1 ? med([up[k - 1], v, up[k + 1]]) : v; });
    var fall = ts.map(function (t) { return -fit(ts, up, t, 0.1).d; }), tries = [];
    for (i = 1; i < n - 1; i++) if (fall[i] > 22 && fall[i] >= fall[i - 1] && fall[i] > fall[i + 1]) tries.push(i);
    tries.sort(function (a, b) { return fall[b] - fall[a]; });
    for (j = 0; j < tries.length && j < 8; j++) { var s = tryAt(tries[j]); if (s) return s; }
    return null;

    function tryAt(q) {
      // back up from the fastest fall to the highest they'd been, and on down to the lowest they get
      var hi = q, lo = q, a = q, b = q;
      while (a > 0 && up[hi] - up[a] < 3 && ts[q] - ts[a] < 3) { a--; if (up[a] > up[hi]) hi = a; }
      while (b < n - 1 && up[b] - up[lo] < 3 && ts[b] - ts[q] < 3) { b++; if (up[b] < up[lo]) lo = b; }
      if (up[hi] - up[lo] < 0.2 * H) return null;
      var slow = Math.max(1, (ts[lo] - ts[hi]) / 0.3), after = 0;
      for (b = lo; b < n && ts[b] - ts[lo] < 0.9 * slow; b++) after = Math.max(after, up[b] - up[lo]);
      if (after < 0.12 * H) return null;
      // the last spell he was still, with his hands down
      var still = null, calm = Infinity, k, from;
      for (k = hi; k > 1 && ts[hi] - ts[k] < 5; k--) {
        if (up[k] > up[hi] - 0.15 * H) continue;
        for (from = k; from > 0 && ts[k] - ts[from - 1] < 0.25;) from--;
        if (ts[k] - ts[from] < 0.15) break;
        var m = spread(rough.slice(from, k + 1)) + spread(head.slice(from, k + 1));
        if (m < 2.4) { still = [from, k]; break; }
        if (m < calm) { calm = m; if (m < 7) still = [from, k]; }
      }
      if (!still) return null;
      // it may go back further: all of it is where he stood
      while (still[0] > 0 && ts[still[1]] - ts[still[0] - 1] < 0.8 && Math.hypot(rough[still[0] - 1][0] - rough[still[0]][0], rough[still[0] - 1][1] - rough[still[0]][1]) < 0.7) still[0]--;
      var g = handsFrom(frames, frames.slice(still[0], still[1] + 1), ppi), far = g.map(function (x) { return Math.hypot(x[0], x[1]); });

      // The top: when they leave it. They hang there, then go quickly, further from it like the square of
      // the time, so the root of how far runs straight back to when they left.
      var t0 = highest(g), both = {}; WRISTS.forEach(function (w) { both[w] = trust(mean(frames.slice(t0, lo + 1).map(function (f) { return f.p[w][2]; }))); });
      var before = frames.slice(still[0], still[1] + 1), top = topOf(handsFrom(frames, before, ppi, both));
      // (from down the line his hands start down straight away from the phone, so the first of it can't be seen: about this much)
      if (viewOf(before) === 'line') top -= 0.015 * slow;
      if (!(top > ts[still[1]])) return null;
      function highest(g) { var t0 = hi; for (var k = Math.max(still[1], hi - 6); k <= q; k++) if (g[k][1] > g[t0][1]) t0 = k; return t0; }
      function topOf(g) {
        var t0 = highest(g), there = [], k; for (k = Math.max(0, t0 - 1); k <= t0 + 1 && k < n; k++) there.push(g[k]);
        for (k = t0 - 2; k >= 0 && ts[t0] - ts[k] < 0.1; k--) there.push(g[k]);
        var L = [0, 1].map(function (c) { return med(there.map(function (x) { return x[c]; })); }), u = g.map(function (x) { return Math.hypot(x[0] - L[0], x[1] - L[1]); }), gone = t0, xs = [], ys = [];
        while (gone < lo && u[gone] < 14) gone++;
        // back from there while they're getting nearer the top (one stray reading doesn't stop it): the rest is
        // him hanging there, moving less than 20 inches a second
        for (k = gone; k > t0 && u[k] > 1.5; k--) {
          var step = k < gone ? Math.max(0.2, 20 * (ts[k + 1] - ts[k])) : 0;
          if (k < gone && u[k] > u[k + 1] - step && !(k - 1 > t0 && u[k - 1] < u[k + 1] - 2 * step)) break;
          xs.unshift(ts[k]); ys.unshift(Math.sqrt(u[k]));
        }
        if (!xs.length || xs.length < 2 && gone + 1 >= n) return NaN;
        if (xs.length < 2) { xs.push(ts[gone + 1]); ys.push(Math.sqrt(u[gone + 1])); }
        return clamp(steady0(xs, ys) || xs[0], ts[k] - 0.05, xs[0]);
      }

      // Impact: when they're back nearest where they were at address.
      var hit = nearest(ts, g, top + 0.05, ts[lo] + 0.12 * slow, 0, 0);
      if (!(hit.t > top) || hit.far > 0.14 * H) return null;

      // The start: when the first of them moves off, each run back to nothing the same way.
      var starts = [];
      WRISTS.concat(ELBOWS, SHOULDERS).forEach(function (w) {
        var at = [0, 1].map(function (c) { return med(frames.slice(still[0], still[1] + 1).map(function (f) { return f.p[w][c]; })); });
        var d = frames.map(function (f) { return Math.hypot(f.p[w][0] - at[0], f.p[w][1] - at[1]) / ppi; }), last = still[1], x = [], y = [], e;
        if (mean(frames.slice(still[0], hi + 1).map(function (f) { return f.p[w][2]; })) < 0.6) return; // one he's hiding
        for (e = still[0]; e < hi; e++) if (d[e] < 1.2) last = e;
        for (e = last; e < hi && d[e] < 9 && ts[e] < top; e++) if (d[e] >= 0.8) { x.push(ts[e]); y.push(Math.sqrt(d[e])); }
        var r = x.length > 1 ? run0(x, y) : NaN;
        starts.push({ k: w, t: r > ts[last] - 0.12 && r < ts[last] + 0.1 ? r : ts[last] });
      });
      if (!starts.length) return null;
      var bySoon = starts.map(function (x) { return x.t; }).sort(function (x, y) { return x - y; }), start = bySoon[Math.min(1, bySoon.length - 1)];
      if (top - start < 0.25 || top - start > 6) return null;

      // The finish: when they've stopped, or a second and a half on.
      var end = null;
      for (k = 0; k < n && end == null; k++) if (ts[k] > hit.t + 0.25 * slow) { var v = fit(ts, g.map(function (x) { return x[0]; }), ts[k], 0.12), z = fit(ts, g.map(function (x) { return x[1]; }), ts[k], 0.12); if (Math.hypot(v.d, z.d) < 14 / Math.sqrt(slow) || ts[k] > hit.t + 1.5 * slow) end = ts[k]; }
      return { start: start, top: top, hit: hit.t, end: end == null ? ts[n - 1] : end, still: [ts[still[0]], ts[still[1]]], ppi: ppi, hands: g, high: g[t0][1], frames: frames };
    }
  }

  // The same from times he's marked himself, in place of his hands' own: m: { start, top, hit, end }.
  function marked(frames, m, o) {
    frames = his(frames);
    var ppi = scale(frames, o && o.height), still = frames.filter(function (f) { return f.t >= m.start - 0.4 && f.t <= m.start + 0.02; });
    if (!(ppi > 0) || frames.length < 10 || !still.length) return null;
    var g = handsFrom(frames, still, ppi);
    return { start: m.start, top: m.top, hit: m.hit, end: m.end, still: [still[0].t, still[still.length - 1].t], ppi: ppi, hands: g, high: Math.max.apply(null, g.map(function (x) { return x[1]; })), frames: frames };
  }

  // ----- Spotting one as it happens -----
  // The live pictures are only 8 to 25 a second: too few to time a swing by, but enough to see that there's
  // been one, roughly when, and so which of the camera's pictures to go back and read. fs: the live ones so
  // far; o: { height, after: nothing before this time }. → { start, top, hit }, roughly, once he's finished,
  // or null.
  function swung(fs, now, o) {
    var H = o && o.height > 0 ? o.height : 69;
    fs = his(fs.filter(function (f) { return f.t > now - 6 && !(o && o.after >= f.t); }));
    var n = fs.length, i, k; if (n < 6) return null;
    var ppi = scale(fs, o && o.height); if (!(ppi > 0)) return null;
    var g = fs.map(function (f) { return hand(f, ppi); }), up = fs.map(function (f, j) { return mid(f.p, HIPS)[1] / ppi - g[j][1]; });
    // the fastest his hands came down, from up there to the lowest they got, and up again the other side
    var q = 0, most = 45, v; for (i = 1; i < n; i++) if (fs[i].t - fs[i - 1].t < 0.35 && (v = (up[i - 1] - up[i]) / (fs[i].t - fs[i - 1].t)) > most) { most = v; q = i; }
    if (!q) return null;
    var hi = q - 1, low = q, end = n - 1;
    for (i = q; i >= 0 && fs[q].t - fs[i].t < 0.8; i--) if (up[i] > up[hi]) hi = i;
    for (i = q; i < n && fs[i].t - fs[q].t < 0.5; i++) if (up[i] < up[low]) low = i;
    for (i = low + 1, v = 0; i < n; i++) { v = Math.max(v, up[i] - up[low]); if (end === n - 1 && fs[i].t - fs[low].t > 0.3 && Math.hypot(g[i][0] - g[i - 1][0], g[i][1] - g[i - 1][1]) < 40 * (fs[i].t - fs[i - 1].t)) end = i; }
    if (up[hi] - up[low] < 0.14 * H || v < 0.1 * H || now - fs[low].t < (end < n - 1 ? 0.5 : 0.9)) return null;
    // where they were before all that: the last place low down that they kept still
    var at = -1; k = Infinity;
    for (i = hi - 1; i > 0 && fs[hi].t - fs[i].t < 5 && k >= 14; i--) if (up[hi] - up[i] > 0.16 * H && (v = Math.hypot(g[i][0] - g[i - 1][0], g[i][1] - g[i - 1][1]) / Math.max(0.03, fs[i].t - fs[i - 1].t)) < k) { k = v; at = i; }
    if (at < 0 || k > 40) return null;
    var start = at; for (i = at; i < hi; i++) if (Math.hypot(g[i][0] - g[at][0], g[i][1] - g[at][1]) < 3) start = i;
    return { start: fs[start].t, top: fs[hi].t, hit: fs[low].t, end: fs[end].t, gap: med(fs.slice(1).map(function (f, j) { return f.t - fs[j].t; })) };
  }
  // His hands in one picture, in inches of the picture: the wrist the tracker's surer of counts for more.
  function hand(f, ppi) { var a = Math.pow(Math.max(0.05, f.p[15][2]), 4), b = Math.pow(Math.max(0.05, f.p[16][2]), 4); return [(f.p[15][0] * a + f.p[16][0] * b) / (a + b) / ppi, (f.p[15][1] * a + f.p[16][1] * b) / (a + b) / ppi]; }
  // Which of the camera's pictures to read to time that swing (their places in ts, in the order to read
  // them): the way down and the strike first, then the start, then enough of the rest to see him move.
  function wanted(ts, r) {
    var out = [], g = Math.max(0.1, 1.3 * r.gap), put = function (a, b, gap) { var last = -Infinity; ts.forEach(function (t, i) { if (t >= a && t <= b && t - last >= gap) { last = t; if (out.indexOf(i) < 0) out.push(i); } }); };
    put(r.top - g, r.hit + g, 0);
    put(r.start - 0.35, r.start + g, 0);
    put(r.start - 0.7, r.end + 0.3, 0.06);
    return out;
  }

  // ----- The same in a video he's opened -----
  // One of those isn't live. It can be minutes long with one swing in it, or have two; and one filmed in slow motion plays 4 or
  // 8 times slower than he swung. So it's looked over first, a few pictures over all of it (skim), then more round
  // wherever his hands were up (closer), and a swing's looked for in those as if they'd come in live, that many times
  // quicker than the video plays (spot). ts: when each of its pictures shows; fs: the ones read so far, their times the
  // video's own, in time order; slow: how many times slower it plays.
  var SKIM = 0.4, MOST = 60, LIKELY = 1.3;
  function skim(ts, from, to) { var a = Math.max(from, ts[0]), b = Math.min(to, ts[ts.length - 1]); return every(ts, a, b, Math.max(SKIM, (b - a) / MOST)); }
  // The places in ts from one time to another, this far apart or a little more.
  function every(ts, a, b, gap) { var out = [], last = -Infinity; ts.forEach(function (t, i) { if (t >= a && t <= b && t - last >= gap - 1e-3) { last = t; out.push(i); } }); return out; }
  function closer(ts, fs, slow, gap) {
    var up = [], out = [];
    fs.forEach(function (f, i) {
      var h = mid(f.p, HIPS)[1], tall = Math.abs(mid(f.p, ANKLES)[1] - mid(f.p, EARS)[1]), was = up[up.length - 1];
      if (h - hand(f, 1)[1] < 0.2 * tall) return;
      if (was && f.t - was[1] < 1.6 * slow) was[1] = f.t; else up.push([f.t, f.t]);
    });
    up.forEach(function (u) { every(ts, u[0] - 1.6 * slow, u[1] + 1.1 * slow, gap || 0.1 * slow).forEach(function (i) { if (out.indexOf(i) < 0) out.push(i); }); });
    return out;
  }
  // → every swing it could see at that speed: [{ start, top, hit, end, gap (in the video's own seconds), slow, odd: how
  // unlike a swing's its times are }]. One that's too quick to be real isn't there: it's for a slower speed.
  function spot(fs, slow, o) {
    var l = fs.map(function (f) { return { t: f.t / slow, p: f.p, w: f.w }; }), n = l.length, out = [], after = -Infinity, j, r;
    for (j = 5; j <= n && n; j++) {
      r = swung(l.slice(0, j + 1), j < n ? l[j].t : l[n - 1].t + 1, { height: o && o.height, after: after });
      if (!r) continue;
      after = r.end;
      var down = r.hit - r.top, back = r.top - r.start;
      if (slow > 1 && (down < 0.17 || back < 0.3)) continue;
      out.push({ start: r.start * slow, top: r.top * slow, hit: r.hit * slow, end: r.end * slow, gap: r.gap * slow, slow: slow, odd: Math.abs(Math.log(Math.max(0.05, down) / 0.3)) + 0.5 * Math.abs(Math.log(back / 0.9)) });
    }
    return out;
  }
  // The whole job. see(places in ts): reads those pictures, and gives a promise of all that have been read so far, as fs. o:
  // { height, fps, from, to (look only between these), mark (when impact is, if he's marked it), marks (all of the swing's,
  // when they're his), heard (when there were strikes in its sound), slow (how many times slowed down it is, if he's said),
  // usual (how many his last one was), speed (marks → how many it looks like: js/swing.js's slowOf) }, times all the video's.
  // → { swing: find()'s, in real seconds (the video's own over slow), slow, hits: when impact was in each swing it could see,
  // in the video's seconds } or null
  async function film(ts, see, o) {
    var real = o.fps > 100, speeds = o.slow ? [o.slow] : real ? [1] : [1, 4, 8], orders = speeds.length < 2 ? [speeds] : o.fps > 45 ? [[1], [4, 8]] : [[4, 8], [1]];
    var from = o.from == null ? -Infinity : o.from, to = o.to == null ? Infinity : o.to, fs = [], all = [], i, j, k, l, s;
    if (o.marks) {
      // only his body's to be found there. When find() makes something else of it, its times are the ones he marked.
      k = o.slow || o.speed(o.marks); s = await at(Object.assign({ gap: 0 }, o.marks), k);
      var m = { start: o.marks.start / k, top: o.marks.top / k, hit: o.marks.hit / k, end: o.marks.end / k }, like = s && Math.abs(s.top - m.top) < 0.15 && Math.abs(s.hit - m.hit) < 0.15;
      if (!like) s = marked(fs.filter(function (f) { return f.t / k > m.start - 0.9 && f.t / k < m.end + 0.6; }).map(function (f) { return { t: f.t / k, p: f.p, w: f.w }; }), m, o);
      return s && { swing: s, slow: k, hits: [s.hit * k] };
    }
    var here = function (l) { fs = l; return l.filter(function (f) { return f.t >= from && f.t <= to; }); };
    l = here(await see(skim(ts, from, to)));
    for (i = 0; i < orders.length; i++) {
      s = here(await see(orders[i][0] > 1 ? closer(ts, l, 8, SKIM) : closer(ts, l, 1)));
      var tries = []; for (j = 0; j < orders[i].length; j++) tries = tries.concat(spot(s, orders[i][j], o));
      // (the same one seen at two speeds is the likelier of them)
      tries = tries.filter(function (c) { return !tries.some(function (d) { return d !== c && Math.abs(d.hit - c.hit) < 0.35 * Math.max(c.slow, d.slow) && (d.odd < c.odd || d.odd === c.odd && tries.indexOf(d) < tries.indexOf(c)); }); });
      all = all.concat(tries.filter(function (c) { return c.odd < LIKELY; }));
      tries.forEach(function (c) { c.rank = (c.odd < LIKELY ? 2 : 0) + ((o.heard || []).some(function (t) { return Math.abs(t - c.hit) < 0.2 * c.slow; }) ? 1 : 0); });
      if (o.mark != null) tries = tries.filter(function (c) { return Math.abs(c.hit - o.mark) < 0.5 * c.slow; });
      tries.sort(function (a, b) { return b.rank - a.rank || b.hit - a.hit; }); // (the last of them, when nothing else tells: a practice swing comes first)
      for (j = 0; j < tries.length && j < 4; j++) if ((s = await fine(tries[j]))) return { swing: s.swing, slow: s.slow, hits: hits(s) };
    }
    return null;

    // One of them, properly: enough pictures of it to time it by, then again at the speed that makes the likeliest swing of it.
    async function fine(c) {
      var s = await at(c, c.slow), best = s && { swing: s, slow: c.slow };
      if (!s) return null;
      speeds.forEach(function (k) { var x = k !== c.slow && among(c, k); if (x && unlike(x, k) < unlike(best.swing, best.slow)) best = { swing: x, slow: k }; });
      if (best.slow !== c.slow) { s = best.swing; k = best.slow; best.swing = await at({ start: s.start * k, top: s.top * k, hit: s.hit * k, end: s.end * k, gap: c.gap }, k) || s; }
      return best;
    }
    async function at(c, k) {
      var rt = ts.map(function (t) { return t / k; }), r = { start: c.start / k, top: c.top / k, hit: c.hit / k, end: c.end / k, gap: Math.min(0.1, (c.gap || 0) / k) };
      // (sixty a second is plenty to see his body by)
      var thin = every(rt, r.start - 0.8, r.end + 0.5, 1 / 62), want = wanted(thin.map(function (i) { return rt[i]; }), r).map(function (j) { return thin[j]; }), s, turn;
      for (turn = 0; turn < 2; turn++) {
        fs = await see(turn ? thin : want.sort(function (a, b) { return a - b; }));
        if ((s = among(c, k))) return s;
      }
      return null;
    }
    // (he'll likely have filmed it the way he did the last one)
    function unlike(s, k) { return odd(s) - (k === o.usual ? 1.5 : 0); }
    // what find() makes of the pictures round there, played that many times quicker
    function among(c, k) {
      var s = find(fs.filter(function (f) { return f.t > c.start - 1.2 * Math.max(k, c.slow || 1) && f.t < c.end + 0.6 * Math.max(k, c.slow || 1); }).map(function (f) { return { t: f.t / k, p: f.p, w: f.w }; }), o);
      return s && s.hit - s.top > 0.1 ? s : null;
    }
    function hits(s) { var h = s.swing.hit * s.slow, l = all.filter(function (c) { return Math.abs(c.hit - h) > 1.2 * s.slow; }).map(function (c) { return c.hit; }); return l.filter(function (t, i) { return !l.some(function (u, j) { return j < i && Math.abs(t - u) < s.slow; }); }).concat(h).sort(function (a, b) { return a - b; }); }
  }
  // How unlike a real swing its times and his hands' speed make it, 0 for a usual one. Good or not, people's hands come down at
  // about 250 inches a second at their quickest, and the way down takes about a quarter of a second. Some take it easy, but
  // hardly anybody's much quicker than that, so too quick is odder than too slow. How long they take going back tells least.
  function odd(s) {
    var ts = s.frames.map(function (f) { return f.t; }), X = s.hands.map(function (g) { return g[0]; }), Y = s.hands.map(function (g) { return g[1]; }), most = 1;
    var half = Math.max(0.06, 2.2 * med(ts.slice(1).map(function (t, i) { return t - ts[i]; }))), off = function (v, usual, quick, slow) { var d = Math.log(v / usual); return Math.pow(d / (d > 0 ? quick : slow), 2); };
    ts.forEach(function (t) { if (t < s.top || t > s.hit + 0.03) return; var x = fit(ts, X, t, half), y = fit(ts, Y, t, half); most = Math.max(most, Math.hypot(x.d, y.d)); });
    return off(most, 250, 0.15, 0.25) + off(0.26 / (s.hit - s.top), 1, 0.18, 0.3) + off(0.8 / (s.top - s.start), 1, 0.4, 0.4);
  }

  // A swing small enough to keep: find()'s answer with his points as plain numbers. (In metres only from while he was still:
  // that's all measure() looks at.) unpack() gives it back.
  function pack(s) {
    var n = s.frames.length, l = s.frames.filter(function (f) { return stood(s, f) && f.w; }), p = new Float32Array(n * 99), w = new Float32Array(l.length * 99);
    [[s.frames, 'p', p], [l, 'w', w]].forEach(function (x) { x[0].forEach(function (f, i) { f[x[1]].forEach(function (q, j) { for (var c = 0; c < 3; c++) x[2][(i * 33 + j) * 3 + c] = q[c]; }); }); });
    return { start: s.start, top: s.top, hit: s.hit, end: s.end, still: s.still, ppi: s.ppi, high: s.high, t: s.frames.map(function (f) { return f.t; }), p: p, w: w };
  }
  // What pack() made, with its times moved on by d seconds: a swing kept as a video goes by the video's own, from its start.
  function later(o, d) {
    var out = {}, k, on = function (t) { return t + d; }; for (k in o) out[k] = o[k];
    ['start', 'top', 'hit', 'end'].forEach(function (x) { out[x] = o[x] + d; });
    out.still = o.still.map(on); out.t = o.t.map(on);
    return out;
  }
  function unpack(o) {
    var get = function (a, i) { var out = [], j; for (j = i * 99; j < i * 99 + 99; j += 3) out.push([a[j], a[j + 1], a[j + 2]]); return out; }, n = 0;
    var s = { start: o.start, top: o.top, hit: o.hit, end: o.end, still: o.still, ppi: o.ppi, high: o.high, frames: o.t.map(function (t, i) { return { t: t, p: get(o.p, i) }; }) }, l = s.frames.filter(function (f) { return stood(s, f); });
    l.forEach(function (f) { if (n < o.w.length / 99) f.w = get(o.w, n++); });
    s.hands = handsFrom(s.frames, l, s.ppi);
    return s;
  }
  function stood(s, f) { return f.t >= s.still[0] - 1e-6 && f.t <= s.still[1] + 1e-6; }

  // ----- Where he stood, and how far he's gone from it -----
  // How far round from the phone he's standing at address, in degrees: 0 facing it, 90 side on. It's what his
  // shoulders, hips, knees and feet come to together, in the tracker's own metres. (How wide his shoulders look
  // doesn't tell: on real swings a few that were bent over or turned a little looked as narrow as side on.)
  function turned(frames) {
    return med(frames.filter(function (f) { return f.w; }).map(function (f) { return mean([SHOULDERS, HIPS, KNEES, ANKLES].map(function (k) { var a = f.w[k[0]], b = f.w[k[1]]; return Math.atan2(Math.abs(a[2] - b[2]), Math.abs(a[0] - b[0])) * 180 / Math.PI; })); }));
  }
  // Which way the phone's looking: 'face' (at his chest), 'line' (down the target line) or '' (neither: too far
  // round to measure).
  function viewOf(frames) { var a = turned(frames); return a < 33 ? 'face' : a > 60 ? 'line' : ''; }
  // Him at address, from the pictures while he was still: the places the lines are drawn from and
  // everything's measured from. to: which way is toward the target (face-on) or the ball (down the line) in
  // the picture, +1 right or -1 left.
  function address(still, view, to, ppi, height) {
    var H = height > 0 ? height : 69, at = function (fn) { return med(still.map(fn)); }, xy = function (k) { return [at(function (f) { return mid(f.p, k)[0]; }), at(function (f) { return mid(f.p, k)[1]; })]; };
    var head = xy(EARS), hips = xy(HIPS), feet = xy(ANKLES), wide = at(function (f) { return Math.abs(f.p[23][0] - f.p[24][0]); }) / 2 + 0.05 * H * ppi;
    return { view: view, to: to, ppi: ppi, height: H, head: head, r: 0.068 * H * ppi, hips: hips, wide: wide, knees: xy(KNEES), feet: feet, tilt: tilt(head, hips, to), seat: hips[0] - to * 0.085 * H * ppi, low: at(function (f) { return hand(f, 1)[1]; }) };
  }
  // How far his back leans toward the ball, degrees: from his hips to his head, which the tracker sees best.
  function tilt(head, hips, to) { return Math.atan2((head[0] - hips[0]) * to, hips[1] - head[1]) * 180 / Math.PI; }
  // How far he's moved from there in one picture (inches and degrees): toward the target or the ball is +,
  // and so is up. lean: how much less he's bent over than he was. Face-on he's bent toward the phone, so his
  // head's nearer to it than the rest of him and looks to move farther than it does.
  var NEARER = 1.12;
  function moved(f, a) {
    var head = mid(f.p, EARS), hips = mid(f.p, HIPS), to = a.to || 1, n = a.ppi * (a.view === 'face' ? NEARER : 1);
    return { head: (head[0] - a.head[0]) * to / n, up: (a.head[1] - head[1]) / n, hips: (hips[0] - a.hips[0]) * to / a.ppi, lean: a.view === 'line' ? a.tilt - tilt(head, hips, to) : 0 };
  }

  // What a swing measures: find()'s answer and the height. → { view, address, tempo: { back, down, ratio },
  // slow (a rehearsal: its tempo doesn't count), short (less than a full swing), club (his club's head timed it), head: { top, hit, up },
  // hips: { back, hit, end, feet }, lean: { top, hit }, seat }, all from where he was at address, or null
  // when the phone was looking from neither side. (plane, from down the line, comes later, from js/shaft.js.)
  function measure(s, o) {
    var H = o && o.height > 0 ? o.height : 69, fr = s.frames, ts = fr.map(function (f) { return f.t; });
    var still = fr.filter(function (f) { return f.t >= s.still[0] - 1e-6 && f.t <= s.still[1] + 1e-6; }), view = viewOf(still);
    // (from down the line his hands go back straight at the phone, so the first of it can't be seen: about this much, unless
    // his club's head said when he started: s.club, from js/shaft.js)
    var unseen = view === 'line' && !s.club ? 0.2 : 0, back = s.top - s.start + unseen, down = s.hit - s.top, tempo = { back: back, down: down, ratio: back / down };
    var m = { view: view, tempo: tempo, slow: down > 0.5, short: s.high < 0.3 * H, club: !!s.club, address: null };
    if (!view) return m;
    // his hands go back away from the target; at address they hang on the ball's side of him
    var to = view === 'line' ? (med(still.map(function (f) { return Math.pow(f.p[15][2], 2) * (f.p[15][0] - mid(f.p, HIPS)[0]) + Math.pow(f.p[16][2], 2) * (f.p[16][0] - mid(f.p, HIPS)[0]); })) >= 0 ? 1 : -1)
      : -Math.sign(med(s.hands.filter(function (g, i) { return ts[i] > s.start + 0.35 * back && ts[i] < s.start + 0.85 * back; }).map(function (g) { return g[0]; })) || 1);
    var a = m.address = address(still, view, to, s.ppi, H), all = fr.map(function (f) { return moved(f, a); });
    var at = function (k, t, half) { var q = fit(ts, all.map(function (x) { return x[k]; }), t, half || 0.085); return q ? q.v : 0; };
    m.head = { top: at('head', s.top), hit: at('head', s.hit), up: at('up', s.hit), upTop: at('up', s.top) };
    if (view === 'face') {
      var away = 0;
      for (var t = s.start; t <= s.top + 0.05; t += 0.03) away = Math.min(away, at('hips', t, 0.12));
      var end = fr.filter(function (f) { return f.t >= s.end - 0.12 && f.t <= s.end + 0.3; }), front = to > 0 === a.feet[0] < still[0].p[27][0] ? 27 : 28;
      m.hips = { back: -away, top: at('hips', s.top), hit: at('hips', s.hit), end: at('hips', s.end, 0.15), feet: end.length ? med(end.map(function (f) { return (f.p[front][0] - mid(f.p, HIPS)[0]) * to / s.ppi; })) : null };
    } else {
      m.lean = { top: at('lean', s.top), hit: at('lean', s.hit) };
      m.seat = at('hips', s.hit);
    }
    return m;
  }

  // ----- What to say about it -----
  function whole(v) { return Math.max(1, Math.round(Math.abs(v))); }
  function inch(v) { return whole(v) === 1 ? 'about an inch' : 'about ' + whole(v) + ' inches'; }
  // Each fault: what it's called, why it matters, what to do about it, and the drills for it (tips.js's, by
  // name; a player without them just doesn't get the button).
  var WHY = {
    up: ['Head came up', 'That’s how balls get topped and thinned.', 'Keep your chest down until the ball’s gone. Try five slow swings here with your head inside the circle.', ['Towel drill', 'Line drill']],
    ahead: ['Head got ahead', 'In front of the ball, it’s hard to square the face or launch it.', 'Keep your head behind the ball until it’s gone. Try five slow swings here with it inside the circle.', ['Line drill', 'Punch shots']],
    drift: ['Head drifted back', 'It’s a long way to get back before impact.', 'Turn round your spine instead of moving off the ball. Try five slow swings here with your head inside the circle.', ['Cross-arm shoulder turn', 'Feet-together half swings', 'Towel drill']],
    over: ['Head went forward', 'It leaves your weight on your front foot at the top: a reverse pivot.', 'Let your weight go into your back foot as you turn.', ['Cross-arm shoulder turn', 'Feet-together half swings', 'Whoosh drill']],
    dip: ['Head dropped', 'The club gets to the ground early, so it’s easy to hit it fat.', 'Turn level and keep your height. Try five slow swings here with your head inside the circle.', ['Towel drill', 'Line drill']],
    sway: ['Hips swayed back', 'It costs power, and it’s hard to get back to the ball in time.', 'Turn your back hip behind you instead. Stand your bag just outside it, and turn without bumping it.', ['Cross-arm shoulder turn', 'Feet-together half swings', 'Whoosh drill']],
    hang: ['Hips hung back', 'With your weight on your back foot, the club gets to the ground early: fat and thin shots.', 'Start down by pressing into your front foot, and finish standing on it.', ['Hold your finish for 3 seconds', 'Line drill', 'Towel drill']],
    slide: ['Hips slid', 'When they slide well past the ball instead of turning, the club gets stuck behind you.', 'Turn your front hip back and out of the way, instead of toward the target.', ['Hold your finish for 3 seconds', 'Feet-together half swings', 'Punch shots']],
    fall: ['Finish fell short', 'Most of your weight should be on your front foot by the end.', 'Finish standing on your front foot, and hold it there.', ['Hold your finish for 3 seconds', 'Whoosh drill']],
    stood: ['Stood up', 'Losing the angle of your back lifts the club, so you thin it or save it with your hands.', 'Keep your chest over the ball through impact. Try slow swings here with your back on the line.', ['Towel drill', 'Line drill', 'Punch shots']],
    stoodTop: ['Stood up going back', 'You have to find your way back down before impact.', 'Turn your shoulders round the angle you set up with. Try slow swings here with your back on the line.', ['Cross-arm shoulder turn', 'Towel drill']],
    thrust: ['Hips moved in', 'That’s early extension. It crowds your arms, and brings blocks, hooks and thin shots.', 'Keep your backside on the line until the ball’s gone. At home, set up with it just touching a chair, and keep touching it.', ['Feet-together half swings', 'Punch shots', 'Towel drill']],
    top: ['Came over the top', 'The club cuts across the ball from outside. That’s where most pulls and slices come from.', 'Start down with your hips and let your arms drop before your shoulders turn. Do it slowly here, and watch the yellow line.', ['Feet-together half swings', 'Towel under both arms', 'Punch shots']]
  };
  // The checks for one swing, in the order they're shown. → [{ id, name, tone: 'good', 'ok' or 'fix', short (a
  // few words for the button), text, k (in WHY), bad: how far past the line, 0 on it }], and skip on one that
  // says nothing about his swing.
  function checks(m) {
    if (!m || !m.address) return [];
    var z = clamp(m.address.height / 71, 0.7, 1.1), out = [];
    // each way it can go wrong: [k, how far he went, where it stops being good, where it's a fault (inches for
    // a man of 5 ft 11, or degrees), a few words, the sentence]
    var put = function (id, name, ways, good) {
      var u = id === 'lean' ? 1 : z, w = ways.map(function (c) { return { k: c[0], bad: (c[1] - c[3] * u) / ((c[3] - c[2]) * u), short: c[4], text: c[5] }; }).sort(function (a, b) { return b.bad - a.bad; })[0];
      out.push(w.bad > -1 ? { id: id, name: name, tone: w.bad >= 0 ? 'fix' : 'ok', short: w.short, text: w.text, k: w.k, bad: w.bad } : { id: id, name: name, tone: 'good', short: good[0], text: good[1], k: null, bad: w.bad });
    };
    var h = m.head, n = function (v) { return whole(v) + '″'; }, level = [
      ['up', h.up, 1.7, 2.7, 'up ' + n(h.up), 'Your head came up ' + inch(h.up) + ' by impact.'],
      ['dip', -h.up, 2.6, 4, 'down ' + n(h.up), 'Your head dropped ' + inch(h.up) + ' by impact.']];
    if (m.view === 'face') {
      put('head', 'Head', level.concat([
        ['ahead', h.hit, 1.8, 3, n(h.hit) + ' ahead', 'Your head was ' + inch(h.hit) + ' closer to the target at impact than where it started.'],
        ['drift', -h.top, 3, 4.6, n(h.top) + ' back', 'Your head went ' + inch(h.top) + ' away from the target going back.'],
        ['over', h.top, 1.4, 2.5, n(h.top) + ' forward', 'Your head moved ' + inch(h.top) + ' toward the target going back.']]), ['steady', 'Your head stayed where it started, near enough.']);
      if (!m.short) {
        var p = m.hips, q = p.hit;
        put('back', 'Hips going back', [['sway', p.back, 2.7, 4.2, n(p.back) + ' back', 'Your hips slid ' + inch(p.back) + ' away from the target going back. Tour players’ move 1 or 2.']], p.back < 0.75 ? ['stayed put', 'Your hips stayed put and turned.'] : [n(p.back) + ' back', 'Your hips moved ' + inch(p.back) + ' back. Tour players’ move 1 or 2.']);
        put('hit', 'Hips at impact', [
          ['hang', -q, -1.7, -0.5, q > 0.5 ? n(q) + ' forward' : q > -0.5 ? 'no farther forward' : n(q) + ' behind', q > 0.5 ? 'Your hips were only ' + inch(q) + ' closer to the target at impact than at the start. Tour players’ are 3 to 5.' : q > -0.5 ? 'Your hips were no closer to the target at impact than at the start. Tour players’ are 3 to 5 inches closer.' : 'Your hips were ' + inch(q) + ' farther from the target at impact than at the start. Tour players’ are 3 to 5 inches closer.'],
          ['slide', q, 6.5, 8, n(q) + ' forward', 'Your hips were ' + inch(q) + ' closer to the target at impact than at the start. Tour players’ are 3 to 5.']], [n(q) + ' forward', 'Your hips were ' + inch(q) + ' closer to the target at impact. Tour players’ are 3 to 5.']);
        if (p.feet != null) put('end', 'Finish', [['fall', p.feet, 4, 5.5, n(p.feet) + ' short', 'You finished with your hips ' + inch(p.feet) + ' short of your front foot.']], ['on your front foot', 'You finished on your front foot.']);
      }
    } else {
      put('lean', 'Back angle', [
        ['stood', m.lean.hit, 6, 9, 'up ' + whole(m.lean.hit) + '°', 'You stood up about ' + whole(m.lean.hit) + '° by impact.'],
        ['stoodTop', m.lean.top, 7, 10, 'up ' + whole(m.lean.top) + '° going back', 'You stood up about ' + whole(m.lean.top) + '° going back.']], ['kept', 'Your back kept its angle until impact, near enough.']);
      put('seat', 'Hips to the ball', [['thrust', m.seat, 2.2, 3.4, n(m.seat) + ' closer', 'Your hips moved ' + inch(m.seat) + ' toward the ball by impact.']], ['stayed back', 'Your backside stayed on its line until impact.']);
      put('head', 'Head height', level, ['level', 'Your head stayed at the same height, near enough.']);
      if (m.plane) {
        // How far over or under the line his club looks hangs on where the phone stands: 6 inches to one side of his hands
        // moves it 4 or 5 (tests/shaft.test.js works it out on the drawn golfer). His way down against his way back moves by
        // about half an inch, so that's what gets the inches. Over the top is both at once: over the way it went back, and
        // over the line.
        // (Plenty of good players go back a little under or over it, and come down their own way, and somebody who swings it
        // back round himself can be 20 under.) Under is never a fault.
        var b = m.plane.back, d = m.plane.down, over = m.plane.over, bad = Math.min(d, over), came = 'Your club came down ', back = ' the way it went back';
        if (b > 30 * z || b < -28 * z) {
          // farther off than a swing goes: it's the phone
          out.push({ id: 'plane', name: 'Swing plane', tone: 'ok', short: 'check the phone', text: 'Your club went back a long way ' + (b > 0 ? 'over' : 'under') + ' the line up your shaft, so the phone was probably too far to ' + (b > 0 ? 'your heels’' : 'the ball’s') + ' side. Move it toward ' + (b > 0 ? 'the ball' : 'your heels') + ' until it’s straight behind your hands.', k: null, bad: -1, skip: true });
        } else {
          put('plane', 'Swing plane', [['top', bad, 2.5, 4.5, bad > 4.5 * z ? 'over the top' : 'a little over', came + inch(over) + ' over' + back + ', and over the line up your shaft.']],
            over < -2.5 * z ? ['dropped under', came + inch(over) + ' under' + back + (over > -9 * z ? ', the way good players’ do.' : '.')]
              : over <= 2.5 * z ? ['same way down', came + 'much' + back + ', ' + (d > 2.5 * z ? 'over' : d < -2.5 * z ? 'under' : 'close to') + ' the line up your shaft.']
                : [d < -2.5 * z ? 'under the line' : 'on the line', came + inch(over) + ' over' + back + ', but no higher than the line up your shaft, so that’s fine.']);
        }
      }
    }
    return out;
  }
  // The one or two to work on, the worst first. One that comes of another that's there already isn't said
  // twice: a man who stands up brings his head up with him.
  var COMES = { up: ['stood', 'thrust'], fall: ['hang'], stoodTop: ['stood'] };
  function toFix(list) {
    var bad = list.filter(function (c) { return c.tone === 'fix'; }), has = bad.map(function (c) { return c.k; });
    return bad.filter(function (c) { return !(COMES[c.k] || []).some(function (k) { return has.indexOf(k) >= 0; }); }).sort(function (a, b) { return b.bad - a.bad; }).slice(0, 2)
      .map(function (c) { var w = WHY[c.k]; return { id: c.id, k: c.k, title: w[0], short: c.short, text: c.text, why: w[1], go: w[2], drills: w[3] }; });
  }
  // The tempo, in a line, and whether it's one to change.
  function tempoSay(m) {
    if (m.slow) return 'A slow one, so its tempo doesn’t count.';
    var r = m.tempo.ratio;
    return r < 2.4 ? 'That’s quick going back for how long it takes to come down. Give the backswing a little more time.' : r > 4.6 ? 'That’s a long time going back for how quick it comes down.' : 'Good players are mostly between 3 and 4 to 1. What matters most is that yours is the same every time.';
  }
  // How far to trust it: 9 times in 10 on drawn swings (README, "Live swing tracking").
  function tempoTrust(m) { return m.view === 'line' ? 'From down the line it can be 1 out either way: face-on is best for tempo.' : 'It can be half a point out either way.'; }
  function tempoTimes(m) { return m.tempo.back.toFixed(2) + ' s back, ' + m.tempo.down.toFixed(2) + ' s down'; }

  // ----- Before he swings: what to tell him -----
  // Is he standing over the ball, still? From the last half second: his hands together at about the height of
  // his hips, bent over when he's seen from the side, and nothing moving much.
  function setUp(fs) {
    var last = fs[fs.length - 1], re = last ? fs.filter(function (f) { return f.t > last.t - 0.55; }) : [];
    if (re.length < 4 || last.t - re[0].t < 0.35) return null;
    var at = function (fn) { return med(re.map(fn)); }, tall = at(function (f) { return Math.max(f.p[27][1], f.p[28][1]) - mid(f.p, EARS)[1]; });
    if (!(tall > 0)) return null;
    var up = at(function (f) { return (mid(f.p, HIPS)[1] - hand(f, 1)[1]) / tall; }), wide = at(function (f) { return Math.abs(f.p[11][0] - f.p[12][0]) / tall; });
    var apart = at(function (f) { return Math.min(f.p[15][2], f.p[16][2]) > 0.6 ? Math.hypot(f.p[15][0] - f.p[16][0], f.p[15][1] - f.p[16][1]) / tall : 0; });
    var bent = at(function (f) { var h = mid(f.p, HIPS), e = mid(f.p, EARS); return Math.abs(Math.atan2(e[0] - h[0], h[1] - e[1])) * 180 / Math.PI; });
    if (up > 0.08 || up < -0.3 || apart > 0.17 || (wide < 0.12 && bent < 12)) return { over: false, still: false, frames: re };
    var move = spread(re.map(function (f) { return hand(f, 1); })) + spread(re.map(function (f) { return mid(f.p, EARS); }));
    return { over: true, still: move < 0.075 * tall, frames: re };
  }
  // The words on the screen, big enough to read from where he stands. fs: the latest pictures of him; o:
  // { now, w, h (the picture's size), height, beat (he's swinging to one) }. → { k, big, small, still (when he's ready): the pictures of
  // him standing there }
  function cue(fs, o) {
    var last = fs[fs.length - 1], say = function (k, big, small, more) { var r = more || {}; r.k = k; r.big = big; r.small = small; return r; };
    if (!last || o.now - last.t > 1.2) return say('nobody', 'Step in', 'Stand 8 to 10 feet from the phone, where it can see all of you.');
    var re = fs.filter(function (f) { return f.t > last.t - 0.5; }), at = function (fn) { return med(re.map(fn)); };
    var feet = at(function (f) { return Math.max(f.p[27][1], f.p[28][1]); }), ears = at(function (f) { return mid(f.p, EARS)[1]; }), x = at(function (f) { return mid(f.p, HIPS)[0]; }), tall = feet - ears;
    var low = feet > 0.975 * o.h, high = ears < 0.05 * o.h, room = Math.min(x, o.w - x) / tall; // (his hands go out about 0.43 of that)
    if (low && high) return say('back', 'Step back', 'You don’t all fit in the picture.');
    if (low) return say('back', 'Step back', 'Your feet are out of the picture. Or tip the phone down a little.');
    if (high) return say('back', 'Step back', 'Your head’s at the edge of the picture. Or tip the phone up a little.');
    if (tall < 0.3 * o.h) return say('near', 'Come closer', 'You’re small in the picture, and that makes it less sure.');
    if (room < 0.33) return o.w / 2 / tall < 0.36 ? say('back', 'Step back', 'Your hands would go out of the picture.') : say('side', 'Move to the middle', 'Your hands would go out of the picture.');
    var s = setUp(fs);
    if (!s || !s.over) return say('stand', 'Set up', 'Stand over the ball, and hold still for a second.');
    if (!s.still) return say('still', 'Hold still', 'Just for a second, so it can see where you start.');
    var view = viewOf(s.frames);
    if (!view) return say('turn', 'Turn the phone', 'It should look straight at your chest, or straight down your target line.');
    return say('ready', 'Swing', view === 'line' && tight(s.frames, tall, o) || (o.beat ? 'Start back on the low note.' : 'Whenever you’re ready.'), { still: s.frames });
  }
  // From down the line his club goes about as far behind him as it is long, and as far over his head. With less room than most
  // swings need, its lines just stop at the picture's edge: he's told, but it's his to put right or not. → words or ''
  function tight(still, tall, o) {
    var x = med(still.map(function (f) { return mid(f.p, HIPS)[0]; })), ball = med(still.map(function (f) { return hand(f, 1)[0]; })) >= x, back = (ball ? x : o.w - x) / tall, over = med(still.map(function (f) { return mid(f.p, EARS)[1]; })) / tall;
    return back < 0.5 ? 'With more room behind you, it can see more of your club.' : over < 0.5 ? 'With more room over your head, it can see more of your club.' : '';
  }
  // Him at address, live: the same lines, from the pictures of him standing there. Face-on, nobody knows which
  // way the target is until his hands go back, so to is what the last swing said, or 0.
  function stance(still, height, to) {
    var ppi = scale(still, height), view = viewOf(still), hx = med(still.map(function (f) { return hand(f, 1)[0] - mid(f.p, HIPS)[0]; }));
    return view ? address(still, view, view === 'line' ? (hx >= 0 ? 1 : -1) : to || 0, ppi, height) : null;
  }
  // One live picture against the lines: which he's gone outside, for turning them orange in a slow swing.
  // at: {} at address, and the same one for each picture after it: once his hands have been up and are back
  // where they started, that was the strike, and his head's free to come up. (A slow phone can miss them
  // there, so falling and going up again counts too.)
  // → { head, hips, back: true when he's out, say: the worst of them in a few words, or '' }
  function live(f, a, at) {
    var m = moved(f, a), z = clamp(a.height / 71, 0.7, 1.1), r = { head: false, hips: false, back: false, say: '' }, worst = 0;
    if (at) {
      var up = (a.low - hand(f, 1)[1]) / a.ppi / a.height;
      if (up > 0.2) at.up = true;
      at.high = Math.max(at.high || 0, up);
      if (at.up && up < at.high - 0.06) at.low = Math.min(at.low == null ? up : at.low, up);
      if (at.up && up < 0.07 || at.low != null && up > at.low + 0.06) at.past = true;
      if (at.past) return r;
    }
    var out = function (k, bad, say) { if (bad <= 0) return; r[k] = true; if (bad > worst) { worst = bad; r.say = say; } };
    var n = function (v) { return whole(v) + '″'; };
    out('head', Math.abs(m.up) / z - 2.7, 'Head ' + (m.up > 0 ? 'up ' : 'down ') + n(m.up));
    if (a.view === 'face') {
      out('head', Math.abs(m.head) / z - (a.to && m.head > 0 ? 2.7 : 4.2), 'Head ' + n(m.head) + (a.to ? m.head > 0 ? ' forward' : ' back' : ' over'));
      out('hips', Math.abs(m.hips) / z - (a.to && m.hips < 0 ? 4.2 : 8), 'Hips ' + n(m.hips) + (a.to ? m.hips > 0 ? ' forward' : ' back' : ' over'));
    } else {
      out('back', (m.lean - 9) / 3, 'Standing up ' + whole(m.lean) + '°');
      out('hips', (m.hips / z - 3.2) * 1.2, 'Hips ' + n(m.hips) + ' closer');
    }
    return r;
  }

  // ----- A beat to swing to -----
  // Notes that say when to start back, when to be at the top and when to hit it. It's off until he turns it on. The paces are
  // Tour Tempo's (README, "A beat to swing to"), in thirtieths of a second back and down, each of them 3 to 1.
  var PACES = [[18, 6], [21, 7], [24, 8], [27, 9]].map(function (f) { return { id: f.join('/'), back: f[0] / 30, down: f[1] / 30, all: (f[0] + f[1]) / 30, again: 6 * f[0] / 30 }; });
  function pace(id) { return PACES.filter(function (p) { return p.id === id; })[0] || PACES[2]; }
  // Once through: two ticks, a low note to start back, a middle one at the top and a high one at the ball. The ticks, the start
  // and the top are all as far apart, so he can hear the start coming; the next time through (p.again) begins on the beat too.
  // → [{ k: 'tick', 'start', 'top' or 'hit', at (seconds) }]
  function notes(p) { return ['tick', 'tick', 'start', 'top'].map(function (k, i) { return { k: k, at: i * p.back }; }).concat({ k: 'hit', at: 3 * p.back + p.down }); }
  // The one nearest to his own swings, from the numbers kept of them (js/pairs.js's keep), the last 30: → { id, mid (how long
  // his take from start to hit, seconds) }, or null with fewer than three full ones to go by.
  function paceOf(list) {
    var l = list.filter(function (k) { return k.b > 0 && k.d > 0 && !k.slow && !k.short; }).slice(-30).map(function (k) { return k.b + k.d; }), m = med(l);
    return l.length < 3 ? null : { id: PACES.slice().sort(function (a, b) { return Math.abs(a.all - m) - Math.abs(b.all - m); })[0].id, mid: m };
  }
  // How a swing went against it: how long he took from start to hit, and nothing finer, because what he heard was late by
  // however long the sound takes to reach him, and wireless earbuds are later still. m: measure()'s. His club's head
  // times it to a few hundredths; his hands, face-on, nearly as well; from down the line they can't say when he started.
  // → { on (true when he was on it), short, text, say (for the voice) }, or null when there's nothing to go by. Off it is never a
  // fault.
  function onBeat(m, p) {
    if (m.slow || !m.club && m.view !== 'face') return null;
    var took = m.tempo.back + m.tempo.down, off = took - p.all, on = Math.abs(off) <= (m.club ? 0.1 : 0.15), way = off < 0 ? 'quick' : 'slow', by = Math.abs(off).toFixed(1) + ' s ';
    return { on: on, short: on ? 'On the beat' : 'Beat: ' + by + way, text: (on ? 'On the beat' : by + way + 'er than the beat') + ': ' + took.toFixed(2) + ' s from start to hit, and it’s ' + p.all.toFixed(2) + '.', say: on ? 'on the beat' : way + 'er than the beat' };
  }

  // ----- After it: the words out loud, and the whole session -----
  // Everything about one swing, from find()'s answer: { swing, m, checks, fixes }. plane and sides: what js/shaft.js made of his
  // club's way, when there is one.
  function judge(s, o, plane, sides) {
    var m = measure(s, o), c;
    if (plane) m.plane = plane;
    if (sides) m.sides = sides;
    c = checks(m);
    return { swing: s, m: m, checks: c, fixes: toFix(c) };
  }
  // The same from the pictures, or null when there isn't a swing in them.
  function read(frames, o) { var s = find(frames, o); return s && judge(s, o); }
  function ratio(m) { return m.tempo.ratio.toFixed(1) + ' to 1'; }
  // Which side of the line up his shaft his club was, going back and coming down: { back, down }, each 'below', 'on', 'above', or
  // '' when it wasn't seen; far when it's so far off that it's the phone that's in the wrong place (as in checks()); or null, when
  // there's nothing to say. On it is within 2½ inches, as it is there.
  function sides(m) {
    var q = m.view === 'line' && m.address && (m.sides || m.plane), z = q && clamp(m.address.height / 71, 0.7, 1.1), v = q ? [q.back, q.down] : [];
    if (!v.some(function (x) { return x != null; })) return null;
    var l = v.map(function (x) { return x == null ? '' : x > 2.5 * z ? 'above' : x < -2.5 * z ? 'below' : 'on'; }), b = v[0] != null ? v[0] : v[1];
    return { back: l[0], down: l[1], far: b > 30 * z || b < -28 * z };
  }
  var SIDE = { below: 'below the line', on: 'on the line', above: 'above the line', '': 'not seen' };
  function lineSay(m) {
    var l = sides(m); if (!l) return '';
    return l.far ? '' : !l.down ? 'Backswing ' + SIDE[l.back] + '. I couldn’t see it coming down.' : !l.back ? 'Downswing ' + SIDE[l.down] + '. I couldn’t see it going back.'
      : 'Backswing ' + SIDE[l.back] + ', downswing ' + SIDE[l.down] + '.';
  }
  // Why it can't say, for a swing from down the line whose club was looked for; or ''.
  function lineNot(m) {
    var l = sides(m);
    return m.view !== 'line' || l && !l.far ? '' : l ? 'The phone’s too far to one side to see your line.' : 'I couldn’t see your club well enough.';
  }
  // ----- His own tempo -----
  // Everybody's is different, so it's only ever set against his own, and the voice says nothing of it until he has one: OWN.least
  // full swings of his that were timed well (face-on, or by his club's head), and most of them alike. It goes by how long he takes
  // from start to hit, which is what a camera times best.
  // list: the numbers kept of his swings (js/pairs.js's keep), the newest last. → { mid (that many seconds), near (how far off it
  // is still his), n } or null
  var OWN = { least: 12, last: 40, loose: 0.12, near: 0.12 };
  function usual(list) {
    var l = list.filter(function (k) { return k && k.b > 0 && k.d > 0 && !k.slow && !k.short && (k.v === 'face' || k.club || k.ball === 1); }).slice(-OWN.last).map(function (k) { return k.b + k.d; });
    var m = med(l), off = l.length ? 1.48 * med(l.map(function (x) { return Math.abs(x - m); })) : 0;
    return l.length < OWN.least || off > OWN.loose ? null : { mid: m, near: Math.max(OWN.near, 2.5 * off), n: l.length };
  }
  // How a swing's was against it: → { k: 'same', 'quick' or 'slow', short, text, say (for the voice: nothing, when it's the usual
  // one) }, or null when there's nothing to go by.
  function against(m, own) {
    if (!own || m.slow || m.short || !m.club && m.view !== 'face') return null;
    var took = m.tempo.back + m.tempo.down, off = took - own.mid, k = Math.abs(off) <= own.near ? 'same' : off < 0 ? 'quick' : 'slow', way = k === 'quick' ? 'Quicker' : 'Slower';
    return { k: k, short: k === 'same' ? 'Usual tempo' : way + ' than usual', text: took.toFixed(2) + ' s from start to hit' + (k === 'same' ? ', the same as usual.' : ', ' + way.toLowerCase() + ' than usual: that’s ' + own.mid.toFixed(2) + ' s.'), say: k === 'same' ? '' : way + ' than your usual tempo.' };
  }
  // What the voice says of a swing: which side of the line his club went, back and down (from down the line), and the one thing to
  // work on. Nothing of his tempo unless he's swinging to the beat (beat: onBeat()'s, or null), or it was off his own usual one
  // (own: against()'s, or null). no: why it can't say which side of the line, if that's to be said.
  function speak(r, o) {
    var out = [], f = r.fixes[0], n = f && f.k !== 'hang' && /(\d+)([″°])/.exec(f.short), line = lineSay(r.m), beat = o && o.beat, own = o && o.own;
    if (line || o && o.no) out.push(line || o.no);
    if (beat) out.push(beat.say.charAt(0).toUpperCase() + beat.say.slice(1) + '.'); else if (own && own.say) out.push(own.say);
    if (f) out.push(f.title + (n ? ', about ' + n[1] + (n[2] === '°' ? ' degrees' : n[1] === '1' ? ' inch' : ' inches') : '') + '.');
    else if (r.checks.length) out.push(r.checks.some(function (c) { return c.tone === 'ok'; }) ? 'Body looks fine.' : 'Body looks good.');
    return out.join(' ');
  }
  // The session so far, from its swings [{ m, checks, fixes }]: how steady his tempo is, how each check has gone,
  // and what's come up most. → { n, timed, tempo: { mean, low, high } or null, say, rows: [{ id, name, good, of }],
  // most: { k, title, n, of } or null }
  function session(list) {
    var t = list.filter(function (r) { return !r.m.slow; }).map(function (r) { return r.m.tempo.ratio; }), rows = [], tally = {};
    list.forEach(function (r) {
      r.checks.forEach(function (c) { if (c.skip) return; var w = rows.filter(function (x) { return x.id === c.id && x.view === r.m.view; })[0]; if (!w) rows.push(w = { id: c.id, view: r.m.view, name: c.name, good: 0, of: 0 }); w.of++; if (c.tone !== 'fix') w.good++; });
      r.fixes.forEach(function (f) { tally[f.k] = tally[f.k] || { k: f.k, title: f.title, n: 0, of: 0 }; tally[f.k].n++; });
    });
    var most = Object.keys(tally).map(function (k) { return tally[k]; }).sort(function (a, b) { return b.n - a.n; })[0] || null;
    if (most) most.of = list.length;
    var tempo = t.length ? { mean: mean(t), low: Math.min.apply(null, t), high: Math.max.apply(null, t) } : null, say = '';
    if (tempo) {
      var gap = tempo.high - tempo.low;
      say = t.length === 1 ? 'One swing timed so far.' : tempo.low.toFixed(1) === tempo.high.toFixed(1) ? 'The same every time.' : 'From ' + tempo.low.toFixed(1) + ' to ' + tempo.high.toFixed(1) + (t.length < 3 ? '.' : gap < 0.7 ? ': very steady.' : gap < 1.3 ? ': fairly steady.' : ': it moves around. Try to make them all alike.');
    }
    return { n: list.length, timed: t.length, tempo: tempo, say: say, rows: rows, most: most && most.n > 1 ? most : null };
  }

  // ----- Playing it back -----
  // Slow, slower still on the way down, with a stop at the top and at impact. s: { start, top, hit, end }.
  // → { len: seconds it lasts, at(u): the moment of the swing to show u seconds in, to(t): the other way }
  function reel(s) {
    var slow = Math.max(1, (s.hit - s.top) / 0.3), a = 3 / slow, b = 8 / slow, u = 0, parts = [];
    var go = function (t0, t1, k) { var d = Math.max(0, t1 - t0) * k; parts.push([u, u + d, t0, t1]); u += d; }, stop = function (t, d) { parts.push([u, u + d, t, t]); u += d; };
    go(s.start - 0.25, s.top, a); stop(s.top, 0.6); go(s.top, s.hit, b); stop(s.hit, 1); go(s.hit, s.end + 0.2, a); stop(s.end + 0.2, 0.9);
    return { len: u,
      at: function (v) { var i = 0; while (i < parts.length - 1 && v >= parts[i][1]) i++; var p = parts[i]; return p[1] > p[0] ? p[2] + (p[3] - p[2]) * clamp((v - p[0]) / (p[1] - p[0]), 0, 1) : p[2]; },
      to: function (t) { for (var i = 0; i < parts.length; i++) { var p = parts[i]; if (p[3] > p[2] && t <= p[3]) return p[0] + (p[1] - p[0]) * clamp((t - p[2]) / (p[3] - p[2]), 0, 1); } return u; } };
  }
  // What's happening at a moment of it, in a word or two.
  function moment(s, t) {
    var near = 0.02 * Math.max(1, (s.hit - s.top) / 0.3);
    return t <= s.start + 0.01 ? 'Address' : Math.abs(t - s.top) <= near ? 'Top' : Math.abs(t - s.hit) <= near ? 'Impact' : t < s.top ? 'Going back' : t < s.hit ? 'Coming down' : t < s.end - 0.05 ? 'Following through' : 'Finish';
  }

  // ----- Pictures in between -----
  // His points at any moment: the camera's pictures weren't all read, so this is on the way from the one
  // before to the one after.
  function between(fs, t) {
    if (!fs.length) return null;
    var i = 0; while (i < fs.length - 1 && fs[i + 1].t <= t) i++;
    var a = fs[i], b = fs[Math.min(i + 1, fs.length - 1)], k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    return a.p.map(function (q, j) { return [q[0] + (b.p[j][0] - q[0]) * k, q[1] + (b.p[j][1] - q[1]) * k, Math.min(q[2], b.p[j][2])]; });
  }
  // When each picture was taken. The camera's own clock is best, but some phones leave it out or let it stand
  // still, so it's only used when it runs like the phone's. l: [{ now, cam }], seconds. → seconds, one each
  function clock(l) {
    var n = l.length, good = n > 2 && l.every(function (x, i) { return x.cam != null && isFinite(x.cam) && (!i || x.cam > l[i - 1].cam); });
    if (good) { var a = l[n - 1].now - l[0].now, b = l[n - 1].cam - l[0].cam; good = Math.abs(a - b) < 0.05 + 0.03 * a; }
    if (!good) return l.map(function (x) { return x.now; });
    var off = med(l.map(function (x) { return x.now - x.cam; }));
    return l.map(function (x) { return x.cam + off; });
  }

  return { BONES: BONES, scale: scale, fit: fit, run0: run0, med: med, mid: mid, find: find, swung: swung, wanted: wanted, skim: skim, closer: closer, spot: spot, film: film, marked: marked, pack: pack, later: later, unpack: unpack, viewOf: viewOf, address: address, moved: moved, measure: measure, checks: checks, toFix: toFix, tempoSay: tempoSay, tempoTrust: tempoTrust, tempoTimes: tempoTimes, WHY: WHY, setUp: setUp, cue: cue, stance: stance, live: live, PACES: PACES, pace: pace, notes: notes, paceOf: paceOf, onBeat: onBeat, judge: judge, read: read, ratio: ratio, sides: sides, SIDE: SIDE, lineSay: lineSay, lineNot: lineNot, usual: usual, against: against, speak: speak, session: session, reel: reel, moment: moment, between: between, clock: clock };
});
