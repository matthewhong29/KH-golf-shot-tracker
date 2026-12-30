/* The H Golf: shots from a picture of a launch monitor's screen, whichever one it is (README, "Shots from photos"). Toptracer's
   own list has a reader of its own, js/photo.js, taught on its lettering. This one is for all the others, so nothing here
   knows any app's layout: it finds the names over the columns ("Carry", "Ball speed"), the way js/files.js does with a file,
   then the columns under them and the rows, and reads each number by itself with the network the range game uses
   (js/live-net.js). It takes a screenshot or a photo of the screen, straight or at an angle.
   What it isn't sure of it says so, for the page to ask him: a wrong number is worse than none. Its network was taught on
   made-up screens only; it's been checked on those, on Dad's real screenshots of Toptracer's own app and on the family's real
   photos of the range's screen, and none of those can be in this public repo.
   reader() reads one picture, join() puts several pictures of one long list together, settle() makes up its mind about each
   number (with what he's said), table() is the list as rows for js/files.js, which knows the units, the clubs and the days,
   and check() looks at the shots that come out. Plain pixels and no DOM, so the tests load it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./live.js'), require('./live-net.js'), require('./photo.js'));
  else root.GolfList = factory(root.GolfCore, root.GolfLive, root.GolfLiveNet, root.GolfPhoto);
})(typeof self !== 'undefined' ? self : this, function (C, LIVE, WEIGHTS, PHOTO) {
  'use strict';

  var SURE = 0.9;            // as likely as this, a reading goes by itself; under it, he's asked
  function hOf(b) { return b.y1 - b.y0 + 1; }
  function wOf(b) { return b.x1 - b.x0 + 1; }
  function midX(b) { return (b.x0 + b.x1) / 2; }
  function midY(b) { return (b.y0 + b.y1) / 2; }
  function middle(l) { var s = l.slice().sort(function (a, b) { return a - b; }); return s.length ? s[s.length >> 1] : 0; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function round(list) { return list.reduce(function (b, q) { return { x0: Math.min(b.x0, q.x0), x1: Math.max(b.x1, q.x1), y0: Math.min(b.y0, q.y0), y1: Math.max(b.y1, q.y1) }; }, { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }); }

  // ----- Words on whatever they're on -----
  // A list's words sit on a page, a heading's bar, a club's badge, a striped row: flat areas of colour, light or dark,
  // with the words darker or lighter. So every spot is set against the flat colour it's on, and what comes out is
  // black words on white, wherever they were.

  // The joined-up parts of a mask, as runs along the rows: { y, a, z, id: a run each; n, x0, y0, x1, y1: a part each }.
  function partsOf(mask, W, H) {
    var y0s = [], as = [], zs = [], ids = [], up = [], p0 = 0, p1 = 0, x, y, k;
    function top(a) { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }
    for (y = 0; y < H; y++) {
      var o = y * W, j = p0, from = as.length;
      for (x = 0; x < W; x++) {
        if (!mask[o + x]) continue;
        var a = x, id = -1;
        while (x < W && mask[o + x]) x++;
        while (j < p1 && zs[j] < a) j++;
        for (k = j; k < p1 && as[k] < x; k++) { var q = top(ids[k]); if (id < 0) id = q; else { var p = top(id); if (p !== q) up[p > q ? p : q] = p > q ? q : p; id = p > q ? q : p; } }
        if (id < 0) { id = up.length; up.push(id); }
        y0s.push(y); as.push(a); zs.push(x - 1); ids.push(id);
      }
      p0 = from; p1 = as.length;
    }
    var out = { y: y0s, a: as, z: zs, id: ids, part: {} };
    for (k = 0; k < as.length; k++) {
      var t = ids[k] = top(ids[k]), b = out.part[t];
      if (!b) out.part[t] = { n: zs[k] - as[k] + 1, x0: as[k], x1: zs[k], y0: y0s[k], y1: y0s[k] };
      else { b.n += zs[k] - as[k] + 1; if (as[k] < b.x0) b.x0 = as[k]; if (zs[k] > b.x1) b.x1 = zs[k]; b.y1 = y0s[k]; }
    }
    return out;
  }
  // Where a q by q square fits in a mask, at its middle.
  function fits(mask, W, H, q) {
    var r = q >> 1, across = new Uint8Array(W * H), out = new Uint8Array(W * H), run = new Int32Array(W), x, y;
    for (y = 0; y < H; y++) { var n = 0, o = y * W; for (x = 0; x < W; x++) { n = mask[o + x] ? n + 1 : 0; if (n >= q) across[o + x - r] = 1; } }
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { run[x] = across[y * W + x] ? run[x] + 1 : 0; if (run[x] >= q) out[(y - r) * W + x] = 1; }
    return out;
  }
  // All the spots those squares cover (at: their middles).
  function covered(at, W, H, q) {
    var r = q >> 1, across = new Uint8Array(W * H), out = new Uint8Array(W * H), last = new Int32Array(W).fill(-q), x, y;
    for (y = 0; y < H; y++) { var l = -q, o = y * W; for (x = 0; x < W; x++) { if (x + q - 1 - r < W && at[o + x + q - 1 - r]) l = x; if (x - l < q) across[o + x] = 1; } }
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { if (y + q - 1 - r < H && across[(y + q - 1 - r) * W + x]) last[x] = y; if (y - last[x] < q) out[y * W + x] = 1; }
    return out;
  }
  // The smallest number within an n by n square round each spot (most: the largest), as quick for a big square as a small one.
  function around(s, W, H, n, most) {
    var N = W * H, r = n >> 1, flip = most ? 255 : 0, a = new Uint8Array(N), b = new Uint8Array(N), t = new Uint8Array(N), out = new Uint8Array(N), x, y, i, o, v, q;
    for (y = 0; y < H; y++) {
      o = y * W;
      for (x = 0; x < W; x++) { v = s[o + x] ^ flip; a[o + x] = x % n && a[o + x - 1] < v ? a[o + x - 1] : v; }
      for (x = W - 1; x >= 0; x--) { v = s[o + x] ^ flip; b[o + x] = x < W - 1 && (x + 1) % n && b[o + x + 1] < v ? b[o + x + 1] : v; }
      for (x = 0; x < W; x++) { v = a[o + (x + r < W ? x + r : W - 1)]; q = x < r ? 255 : b[o + x - r]; t[o + x] = q < v ? q : v; }
    }
    for (y = 0; y < H; y++) for (o = y * W, i = o; i < o + W; i++) { v = t[i]; a[i] = y % n && a[i - W] < v ? a[i - W] : v; }
    for (y = H - 1; y >= 0; y--) for (o = y * W, i = o; i < o + W; i++) { v = t[i]; b[i] = y < H - 1 && (y + 1) % n && b[i + W] < v ? b[i + W] : v; }
    for (y = 0; y < H; y++) { var up = (y + r < H ? r : H - 1 - y) * W, dn = r * W; for (o = y * W, i = o; i < o + W; i++) { v = a[i + up]; q = y < r ? 255 : b[i - dn]; out[i] = (q < v ? q : v) ^ flip; } }
    return out;
  }
  // The picture as black words on white. h: how tall its words are. sharp: it came straight off a screen.
  // keen: under 1, for words fainter than the first look could see. plain: a camera's picture with everything on the flat
  // colour kept, reflections and all.
  function onWhite(g, W, H, h, sharp, keen, plain) {
    var N = W * H, s = g, flat = new Uint8Array(N), T = 5, x, y, i, k, cw = Math.ceil(W / 128), ch = Math.ceil(H / 128), Ts = new Float32Array(cw * ch).fill(5);
    if (!sharp) {
      // a camera's grain is evened out first; what's still there isn't an edge, and there's more of it where it's bright
      // (it's judged by the quieter spots of each patch, because the busier ones can be letters)
      s = new Uint8ClampedArray(g);
      for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) { i = y * W + x; s[i] = (4 * g[i] + 2 * (g[i - 1] + g[i + 1] + g[i - W] + g[i + W]) + g[i - W - 1] + g[i - W + 1] + g[i + W - 1] + g[i + W + 1]) / 16 + 0.5; }
      var hist = new Int32Array(256), ks = [];
      for (var cy = 0; cy < ch; cy++) for (var cx = 0; cx < cw; cx++) {
        var n = 0, ye = Math.min(H - 2, cy * 128 + 128), xe = Math.min(W - 2, cx * 128 + 128);
        hist.fill(0);
        for (y = Math.max(2, cy * 128); y < ye; y += 2) for (x = Math.max(2, cx * 128); x < xe; x++) { i = y * W + x; hist[Math.max(Math.abs(s[i - 1] - s[i + 1]), Math.abs(s[i - W] - s[i + W]))]++; n++; }
        for (k = 0, i = 0; k < 255 && (i += hist[k]) < 0.35 * n;) k++;
        ks.push(k); Ts[cy * cw + cx] = (keen || 1) * clamp(2.6 * k + 3, 5, plain ? 15 : 24);
      }
      T = (keen || 1) * clamp(2.6 * middle(ks) + 3, 5, 12);
      if (!plain) Ts = beside(Ts, cw, ch);
    }
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) { i = y * W + x; var t = Ts[(y >> 7) * cw + (x >> 7)]; if (Math.abs(s[i - 1] - s[i + 1]) <= t && Math.abs(s[i - W] - s[i + W]) <= t && Math.abs(s[i] - s[i - 1]) <= t && Math.abs(s[i] - s[i - W]) <= t) flat[i] = 1; }
    // a flat area is thicker somewhere than a letter's strokes are, and bigger than an arrow
    function area(b) { return (b.x1 - b.x0 > 1.15 * h && b.y1 - b.y0 > 1.15 * h) || b.n > 3 * h * h; }
    var q = Math.max(3, Math.round((sharp ? 0.42 : 0.34) * h)), at = fits(flat, W, H, q), P = partsOf(flat, W, H), keep = {}, on;
    for (k = 0; k < P.y.length; k++) if (!keep[P.id[k]] && area(P.part[P.id[k]])) for (x = P.a[k]; x <= P.z[k]; x++) if (at[P.y[k] * W + x]) { keep[P.id[k]] = true; break; }
    // or it's a thin frame right round some words, as a tight badge is
    var side = {};
    for (k = 0; k < P.y.length; k++) {
      var b = P.part[P.id[k]];
      if (keep[P.id[k]] || b.x1 - b.x0 < 1.4 * h || b.y1 - b.y0 < 1.25 * h || b.y1 - b.y0 > 3 * h) continue;
      var e = side[P.id[k]] || (side[P.id[k]] = [0, 0, 0, 0]), len = P.z[k] - P.a[k] + 1;
      if (P.y[k] === b.y0 + 1) e[0] += len; if (P.y[k] === b.y1 - 1) e[1] += len; if (P.a[k] <= b.x0 + 1) e[2]++; if (P.z[k] >= b.x1 - 1) e[3]++;
    }
    Object.keys(side).forEach(function (t) { var b = P.part[t], e = side[t], w = b.x1 - b.x0 + 1, l = b.y1 - b.y0 + 1; if (e[0] > 0.6 * w && e[1] > 0.6 * w && e[2] > 0.5 * l && e[3] > 0.5 * l) keep[t] = 2; });
    // (only where there's that much room: with a soft edge somewhere, the inside of a letter's stroke is joined on to what's
    // round it, and it's as flat, but it's part of the letter)
    on = covered(at, W, H, q);
    for (k = 0; k < P.y.length; k++) for (i = P.y[k] * W + P.a[k], x = i + P.z[k] - P.a[k]; i <= x; i++) on[i] = keep[P.id[k]] === 2 || (keep[P.id[k]] && on[i]) ? 3 : 0;
    for (i = 0; i < N; i++) if (on[i] < 3) on[i] = 0;
    // (a camera's picture of a screen shimmers, in bands a little lighter and darker by turns: an area's own colour is
    // evened out over about a letter's height, but never across an edge)
    var own = s;
    if (!sharp) {
      own = Float32Array.from(s);
      var a = Math.exp(-1.4 / h), z = 1 - a;
      for (y = 0; y < H; y++) {
        for (x = 1, i = y * W + 1; x < W; x++, i++) if (on[i] && on[i - 1]) own[i] = z * own[i] + a * own[i - 1];
        for (x = W - 2, i = y * W + x; x >= 0; x--, i--) if (on[i] && on[i + 1]) own[i] = z * own[i] + a * own[i + 1];
      }
      for (i = W; i < N; i++) if (on[i] && on[i - W]) own[i] = z * own[i] + a * own[i - W];
      for (i = N - W - 1; i >= 0; i--) if (on[i] && on[i + W]) own[i] = z * own[i] + a * own[i + W];
    }
    // everywhere else goes by the nearest of them, where crossing an edge is a long way round: beside a word on a bar
    // that's the bar, however close the page beyond it is
    var bg = new Uint8ClampedArray(N), far = new Uint16Array(N).fill(60000), any = false;
    for (i = 0; i < N; i++) if (on[i]) { bg[i] = own[i]; far[i] = 0; any = true; }
    if (!any) return g;
    var ease = 0.4 * T;
    function from(i, j, d) { var e = Math.abs(s[i] - s[j]) - ease; if (e > 0) d += 4 * e; if (far[j] + d < far[i]) { far[i] = far[j] + d; bg[i] = bg[j]; } }
    for (k = 0; k < 2; k++) {
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) { i = y * W + x; if (on[i]) continue; if (x) from(i, i - 1, 2); if (y) { from(i, i - W, 2); if (x) from(i, i - W - 1, 3); if (x < W - 1) from(i, i - W + 1, 3); } }
      for (y = H - 1; y >= 0; y--) for (x = W - 1; x >= 0; x--) { i = y * W + x; if (on[i]) continue; if (x < W - 1) from(i, i + 1, 2); if (y < H - 1) { from(i, i + W, 2); if (x < W - 1) from(i, i + W + 1, 3); if (x) from(i, i + W - 1, 3); } }
    }
    var out = new Uint8ClampedArray(N).fill(255), E = Math.max(8, 2 * T), r = sharp ? 1 : 2;
    // where one flat area meets another there's an edge, not a word
    if (sharp || plain) for (y = r; y < H - r; y++) for (x = r; x < W - r; x++) {
      i = y * W + x;
      if (Math.abs(bg[i - r] - bg[i + r]) > E || Math.abs(bg[i - r * W] - bg[i + r * W]) > E) continue;
      t = Math.abs(g[i] - bg[i]);
      if (t > 0) out[i] = 255 - t;
    }
    else strokes(g, s, bg, on, W, H, h, E, out);
    // a table's lines go too: long and thin, by themselves or joined up in a grid
    // (in a photo a pole's reflection can run right through a digit. It's a lot fainter, so what's fainter than a third of
    // the strongest thing beside it isn't joined on to that)
    var dark = new Uint8Array(N);
    if (sharp) { for (i = 0; i < N; i++) if (out[i] < 246) dark[i] = 1; }
    else {
      var bw = Math.ceil(W / 8), bh = Math.ceil(H / 8), low = new Uint8Array(bw * bh).fill(255), at8;
      for (i = 0; i < N; i++) if (out[i] < 246) { at8 = (i / W >> 3) * bw + (i % W >> 3); if (out[i] < low[at8]) low[at8] = out[i]; }
      low = around(low, bw, bh, 3);
      for (i = 0; i < N; i++) if (out[i] < 246 && 255 - out[i] > 0.33 * (255 - low[(i / W >> 3) * bw + (i % W >> 3)])) dark[i] = 1;
    }
    P = partsOf(dark, W, H);
    keep = {};
    Object.keys(P.part).forEach(function (t) { var b = P.part[t], w = b.x1 - b.x0 + 1, l = b.y1 - b.y0 + 1; if ((l > 2.2 * h && w < 0.35 * h + 0.15 * l && b.n < 0.3 * h * l) || (!sharp && ((l > 1.7 * h && b.n < 0.16 * h * l) || (w > 8 * h && l < 0.3 * h + 0.15 * w && b.n < 0.45 * h * w))) || (w > 3 * h && l < 0.3 * h + 0.15 * w && b.n < 0.25 * h * w) || ((w > 8 * h || l > 4 * h) && b.n < 0.12 * w * l)) keep[t] = true; });
    for (k = 0; k < P.y.length; k++) if (keep[P.id[k]]) out.fill(255, P.y[k] * W + P.a[k], P.y[k] * W + P.z[k] + 1);
    // and a badge too tight for its colour to have shown as a flat area is one lump, solid all the way round, with its
    // letters inside: they're set against the lump's own colour instead
    var lumps = {};
    Object.keys(P.part).forEach(function (t) { var b = P.part[t], w = b.x1 - b.x0 + 1, l = b.y1 - b.y0 + 1; if (!keep[t] && w > 1.4 * h && l > 1.25 * h && l < 3 * h + 0.12 * w && w < 9 * h && b.n > 0.4 * w * l) lumps[t] = [new Int32Array(256), new Int32Array(256)]; });
    if (Object.keys(lumps).length) for (k = 0; k < P.y.length; k++) { var n = lumps[P.id[k]]; if (n) for (i = P.y[k] * W + P.a[k], x = i + P.z[k] - P.a[k]; i <= x; i++) { n[0][out[i]]++; n[1][g[i]]++; } }
    Object.keys(lumps).forEach(function (t) {
      var b = P.part[t], own = lumps[t][1];
      if (unlump(out, W, H, b, lumps[t][0], r)) for (y = b.y0, k = own.indexOf(Math.max.apply(null, own)); y <= b.y1; y++) bg.fill(k, y * W + b.x0, y * W + b.x1 + 1);
    });
    if (sharp) evened(out, bg);
    return out;
  }
  // Faint words are made as strong as the rest: what counts as ink goes by the strongest thing near it, so names in grey on a
  // gold bar would be lost beside the bold numbers right under it. What's on one colour is judged together (bg): how strong
  // most of its words are there, with the table's lines gone. Next to nothing on it, or something too faint to be a word, is
  // left as it is.
  function evened(out, bg) {
    var N = out.length, n = new Uint32Array(256 * 32), by = new Float32Array(256), i, v, q, any = false;
    for (i = 0; i < N; i++) if (out[i] < 247) n[bg[i] * 32 + ((255 - out[i]) >> 3)]++;
    for (v = 0; v < 256; v++) {
      // (a colour that isn't quite even is still one)
      var sum = new Uint32Array(32), all = 0, at = 0;
      for (i = Math.max(0, v - 3); i <= Math.min(255, v + 3); i++) for (q = 0; q < 32; q++) { sum[q] += n[i * 32 + q]; all += n[i * 32 + q]; }
      for (q = 31; q >= 0 && (at += sum[q]) < 0.15 * all;) q--;
      by[v] = all > 60 && q > 1 && q < 15 ? 124 / (8 * q + 4) : 1;
      if (by[v] > 1) any = true;
    }
    if (any) for (i = 0; i < N; i++) if (out[i] < 255 && by[bg[i]] > 1) out[i] = 255 - Math.min(255, by[bg[i]] * (255 - out[i]));
  }
  // A camera sees more than the screen: the sky, a fence, whoever's holding it, all mirrored in the glass behind the words.
  // Those come and go more slowly than a letter's strokes do, so what's kept is only what's thin: how much lighter a spot
  // is than anything a stroke wider could be there, or how much darker. Which of the two the words are is known from the
  // flat colour they're on (bg), by all the spots of a word together.
  function strokes(g, s, bg, on, W, H, h, E, out) {
    var N = W * H, x, y, i, k, t, b, w, l, solid = new Uint8Array(N), run = new Int32Array(256), many = 0;
    for (i = 0; i < N; i++) if (!on[i] && Math.abs(s[i] - bg[i]) > E) solid[i] = 1;
    // (a stroke's width is these letters' own, blur and all: the middle one of the runs across everything shaped like a letter)
    var A = partsOf(solid, W, H);
    for (k = 0; k < A.y.length; k++) { b = A.part[A.id[k]]; w = b.x1 - b.x0 + 1; l = b.y1 - b.y0 + 1; if (l > 0.6 * h && l < 1.3 * h && w < 1.3 * h && b.n > 0.2 * w * l) { run[Math.min(255, A.z[k] - A.a[k] + 1)]++; many++; } }
    for (k = 0, t = 0; k < 255 && (t += run[k]) < 0.5 * many;) k++;
    var n = 2 * Math.round(Math.max(0.22 * h, many > 100 ? Math.min(0.5 * h, 0.9 * k) : 0)) + 1, low = around(around(s, W, H, n), W, H, n, true), high = around(around(s, W, H, n, true), W, H, n), vote = new Float32Array(N), cw = Math.ceil(W / 128), ch = Math.ceil(H / 128), dim = new Float32Array(cw * ch);
    for (i = 0; i < N; i++) { t = s[i] - low[i] > high[i] - s[i] ? s[i] - low[i] : high[i] - s[i]; if (t > 5 && !on[i]) vote[i] = clamp(s[i] - bg[i], -t, t); }
    blur(vote, W, H, Math.round(1.2 * h), Math.round(0.4 * h));
    // (the screen's own shimmer is thin too: what's no stronger than it is round there is nothing)
    for (k = 0; k < cw * ch; k++) {
      var sum = 0, m = 0;
      for (y = (k / cw | 0) * 128; y < Math.min(H, (k / cw | 0) * 128 + 128); y += 2) for (i = y * W + k % cw * 128, x = Math.min((y + 1) * W, i + 128); i < x; i++) if (on[i] && (t = vote[i] > 0 ? g[i] - low[i] : high[i] - g[i]) > 1.5) { sum += t; m++; }
      dim[k] = m > 200 ? 1.6 * sum / m : 4;
    }
    dim = beside(dim, cw, ch);
    for (y = 2; y < H - 2; y++) for (x = 2; x < W - 2; x++) { i = y * W + x; t = (vote[i] > 0 ? g[i] - low[i] : high[i] - g[i]) - dim[(y >> 7) * cw + (x >> 7)]; if (t > 0) out[i] = 255 - t; }
    // (an arrow's head is solid, and wider than that, so only its corners are left: what has its shape goes back in whole)
    var at = {};
    for (k = 0; k < A.y.length; k++) {
      b = A.part[A.id[k]]; w = b.x1 - b.x0 + 1; l = b.y1 - b.y0 + 1;
      if (Math.min(w, l) < 0.4 * h || Math.max(w, l) > 1.4 * h || b.n < 0.35 * w * l || b.n > 0.72 * w * l) continue;
      var e = at[A.id[k]] || (at[A.id[k]] = { top: new Int32Array(w).fill(H), foot: new Int32Array(w).fill(-1), w: w, l: l });
      for (x = A.a[k]; x <= A.z[k]; x++) { e.top[x - b.x0] = Math.min(e.top[x - b.x0], A.y[k]); e.foot[x - b.x0] = A.y[k]; }
    }
    for (k = 0; k < A.y.length; k++) {
      e = at[A.id[k]];
      if (!e || e.not || (e.not = !headed(e.w, e.l, function (x) { return e.foot[x] - e.top[x] + 1; }))) continue;
      for (i = A.y[k] * W + A.a[k], t = i + A.z[k] - A.a[k]; i <= t; i++) out[i] = Math.min(out[i], 255 - Math.abs(g[i] - bg[i]));
    }
  }
  // Whether something w by l is an arrow's head: from a point at one side it opens out evenly to its whole height at the
  // other. up: how tall it is, a column at a time.
  function headed(w, l, up) {
    var off = [0, 0];
    for (var x = 0; x < w; x++) { var e = up(x) / l, to = (x + 0.5) / w; off[0] += Math.abs(e - to) / w; off[1] += Math.abs(e - 1 + to) / w; }
    return Math.min(off[0], off[1]) < 0.13;
  }
  // Each patch's number, or the biggest beside it: one that's half the screen's dark frame says too little.
  function beside(v, w, h) { return v.map(function (n, k) { var x = k % w; return Math.max(n, x ? v[k - 1] : 0, x < w - 1 ? v[k + 1] : 0, k >= w ? v[k - w] : 0, k < w * (h - 1) ? v[k + w] : 0); }); }
  // Each spot's sum with its neighbours, a across and b down, either way.
  function blur(v, W, H, a, b) {
    var line = new Float64Array(Math.max(W, H) + 1), x, y;
    for (y = 0; y < H; y++) { var o = y * W; for (x = 0; x < W; x++) line[x + 1] = line[x] + v[o + x]; for (x = 0; x < W; x++) v[o + x] = line[Math.min(W, x + a + 1)] - line[Math.max(0, x - a)]; }
    for (x = 0; x < W; x++) { for (y = 0; y < H; y++) line[y + 1] = line[y] + v[y * W + x]; for (y = 0; y < H; y++) v[y * W + x] = line[Math.min(H, y + b + 1)] - line[Math.max(0, y - b)]; }
  }
  // A badge's letters by themselves, and whether it was one. seen: how many of its spots there are of each shade.
  function unlump(out, W, H, b, seen, r) {
    var x0 = Math.max(0, b.x0 - 1), y0 = Math.max(0, b.y0 - 1), w = Math.min(W - 1, b.x1 + 1) - x0 + 1, l = Math.min(H - 1, b.y1 + 1) - y0 + 1, m = 0, k = 0, x, y, i;
    while (m < 255 && (k += seen[m]) < 0.5 * b.n) m++;
    if (m > 238) return false;
    var mid = (255 + m) / 2, off = new Uint8Array(w * l), todo = [];
    // (its top and its foot are straight, or bend down into two round ends, as the tops of some letters run together don't)
    function straightEdge(y, by) {
      var at = [], n, half, from = Math.ceil(0.16 * w), R = l / 2;
      for (var x = from; x < 0.84 * w; x++) { for (var q = y; q >= 0 && q < l && out[(y0 + q) * W + x0 + x] >= mid;) q += by; at.push(by > 0 ? q : l - 1 - q); }
      n = at.length; half = n >> 1;
      return [0, 1].some(function (round) {
        var e = at.map(function (q, i) { var d = Math.max(0, R - Math.min(from + i, w - 1 - from - i)); return round ? q - R + Math.sqrt(Math.max(0, R * R - d * d)) : q; }), lean = [];
        for (var i = 0; i + half < n; i++) lean.push((e[i + half] - e[i]) / half);
        var s = middle(lean), c = middle(e.map(function (q, i) { return q - s * i; }));
        return e.filter(function (q, i) { return Math.abs(q - s * i - c) < 1.7; }).length > 0.88 * n;
      });
    }
    if (!straightEdge(0, 1) || !straightEdge(l - 1, -1)) return false;
    // what's round it, from the edges in, and a little more for the blur
    for (x = 0; x < w; x++) todo.push(x, (l - 1) * w + x);
    for (y = 0; y < l; y++) todo.push(y * w, y * w + w - 1);
    while (todo.length) {
      i = todo.pop(); x = i % w; y = (i - x) / w;
      if (off[i] || out[(y0 + y) * W + x0 + x] < mid) continue;
      off[i] = 1;
      if (x) todo.push(i - 1); if (x < w - 1) todo.push(i + 1); if (y) todo.push(i - w); if (y < l - 1) todo.push(i + w);
    }
    for (k = 1; k <= r + 1; k++) for (i = 0; i < off.length; i++) if (!off[i]) { x = i % w; if ((x && off[i - 1] === k) || (x < w - 1 && off[i + 1] === k) || (i >= w && off[i - w] === k) || (i < off.length - w && off[i + w] === k)) off[i] = k + 1; }
    for (i = 0; i < off.length; i++) { x = i % w; k = (y0 + (i - x) / w) * W + x0 + x; out[k] = off[i] ? 255 : 255 - Math.abs(out[k] - m); }
    return true;
  }

  // ----- The picture's lines, laid level -----
  // A picture that came straight off a screen (or a copy of one) has no grain: most spots are the very colour of the one
  // beside them. A camera's never are, but where it's so bright that it's all white. It's level, then.
  function straight(g, W, H) {
    var n = 0, same = 0, grain = 0;
    for (var y = 3; y < H; y += 7) for (var x = 1; x < W; x += 2) { var d = Math.abs(g[y * W + x] - g[y * W + x - 1]); n++; if (d < 1) same++; else if (d < 9) grain++; }
    return same > 0.55 * n && grain < 0.2 * n;
  }
  // The picture k times the size, for lettering too small to make out.
  function bigger(g, W, H, k) {
    var w = W * k, h = H * k, out = new Uint8ClampedArray(w * h), xs = [], x, y;
    for (x = 0; x < w; x++) { var q = clamp((x + 0.5) / k - 0.5, 0, W - 1), a = Math.min(W - 2, Math.floor(q)); xs.push([a, q - a]); }
    for (y = 0; y < h; y++) {
      var v = clamp((y + 0.5) / k - 0.5, 0, H - 1), b = Math.min(H - 2, Math.floor(v)), t = v - b, o = b * W;
      for (x = 0; x < w; x++) { var c = xs[x][0], s = xs[x][1]; out[y * w + x] = (g[o + c] * (1 - s) + g[o + c + 1] * s) * (1 - t) + (g[o + W + c] * (1 - s) + g[o + W + c + 1] * s) * t + 0.5; }
    }
    return out;
  }
  // How a photo's lines run. They all head for one far-off point, so two numbers say it all: how steep the middle one is
  // and how fast that changes up and down the picture. The right two are the ones that make the letters fall into the
  // sharpest rows, so they're tried, ever more finely. → { at(x, y): the slope there, up(x, y): how high its line is at
  // the middle }
  function pencil(W, H, b0, b1) {
    function up(x, y) { return (y - H / 2 - b0 * (x - W / 2)) / (1 + b1 * (x - W / 2)); }
    return { b0: b0, b1: b1, at: function (x, y) { return b0 + b1 * up(x, y); }, up: function (x, y) { return H / 2 + up(x, y); } };
  }
  function runsOf(blobs, W, H, h) {
    var use = blobs.filter(function (b) { return hOf(b) > 0.72 * h && hOf(b) < 1.3 * h && wOf(b) < 2 * h; }), step = Math.max(1, use.length / 1400), xs = [], ys = [], i;
    for (i = 0; i < use.length; i += step) { var b = use[i | 0]; xs.push(midX(b) - W / 2); ys.push(midY(b) - H / 2); }
    if (xs.length < 12) return pencil(W, H, 0, 0);
    function sharp(b0, b1, bin) {
      var n = new Float64Array(Math.ceil(2 * H / bin) + 4), s = 0;
      for (var i = 0; i < xs.length; i++) { var u = (ys[i] - b0 * xs[i]) / (1 + b1 * xs[i]) / bin + H / bin + 1, a = Math.floor(u); if (a > 0 && a < n.length - 1) { n[a] += 1 - u + a; n[a + 1] += u - a; } }
      for (i = 0; i < n.length; i++) s += n[i] * n[i];
      return s;
    }
    var at = [0, 0], span = [0.2, 0.13], bins = [0.6, 0.35, 0.2, 0.12], steps = [0.6 * h / W * 1.2, 0, 0, 0];
    bins.forEach(function (q, k) {
      var d = k ? steps[k - 1] / 3 : steps[0], best = -1, to = at, m = k ? 4 : Math.ceil(span[0] / d), n = k ? 4 : Math.ceil(span[1] / d);
      steps[k] = d;
      for (var a = -m; a <= m; a++) for (var c = -n; c <= n; c++) { var b0 = at[0] + a * d, e = at[1] + c * d, s = sharp(b0, e / (H / 2), q * h) * (1 - 0.4 * Math.abs(b0) - 0.4 * Math.abs(e)); if (s > best) { best = s; to = [b0, e]; } }
      at = to;
    });
    return pencil(W, H, at[0], at[1] / (H / 2));
  }
  function lay(g, W, H, room, keen) {
    var level = straight(g, W, H) ? function () { return 0; } : null, k = 1, P = first();
    if (level) { var lean = runsOf(P.blobs, W, H, P.h); if (Math.abs(lean.b0) > 0.003 || Math.abs(lean.b1) * H / 2 > 0.004) level = null; }
    // (the smaller lines of it, which are usually the names)
    var small = P.all.lines.filter(function (l) { return l.parts.length > 2; }).map(hOf).sort(function (a, b) { return a - b; }), least = small[Math.min(4, small.length - 1)] || P.h;
    if (level && !(room > 1.15) && least < 11.5 && 4 * W * H < 8e6) { k = least < 7 && 9 * W * H < 8e6 ? 3 : 2; g = bigger(g, W, H, k); W *= k; H *= k; P = first(); }
    function first() { var im = LIVE.inkOf(g, W, H), blobs = LIVE.blobsOf(im.ink, W, H), all = LIVE.linesOf(blobs, W, H, im, level); return { im: im, blobs: blobs, all: all, h: middle(all.lines.filter(function (l) { return l.parts.length > 1; }).map(hOf)) || 0.015 * H }; }
    var h = P.h, raw = g;
    g = onWhite(g, W, H, h, !!level, keen);
    var run = pencil(W, H, 0, 0);
    if (level) P = first();
    else {
      var im = LIVE.inkOf(g, W, H), blobs = LIVE.blobsOf(im.ink, W, H);
      run = runsOf(blobs, W, H, h);
      // (small bold letters blurred together are still a word, so what's drawn like one isn't asked here)
      P = { im: im, blobs: blobs, all: LIVE.linesOf(blobs.filter(function (b) { return b.n < 0.9 * wOf(b) * hOf(b) || wOf(b) < 0.5 * hOf(b); }), W, H, null, run.at) };
    }
    var all = P.all, flat = flatBy(run, H);
    heavy(all, P.blobs);
    var lines = all.lines.filter(function (l) { return l.parts.length <= 40 && hOf(l) < 3.5 * h && (l.parts.length > 1 || hOf(l) >= 5 * k); }).map(function (l) { return { l: l, b: flat(l) }; });
    // small letters are worth a closer look, when there's more to see in the picture itself than in this copy of it
    var closer = null;
    if (room > 1.15) {
      var word = all.lines.filter(function (l) { return l.parts.length > 2 && hOf(l) < 3 * h; }), tall = word.map(hOf).sort(function (a, b) { return a - b; });
      least = tall[Math.floor(0.08 * tall.length)];
      if (least < 14) {
        var b = round(all.lines.filter(function (l) { return hOf(l) > 0.6 * h && hOf(l) < 1.7 * h; })), x0 = clamp(b.x0 - 5 * h, 0, W), x1 = clamp(b.x1 + 5 * h, 0, W), y0 = clamp(b.y0 - 8 * h, 0, H), y1 = clamp(b.y1 + 6 * h, 0, H), z = Math.min(room, 17 / least, Math.sqrt(7e6 / (x1 - x0) / (y1 - y0)));
        if (z > 1.12) closer = { k: z, x0: x0 / W, x1: x1 / W, y0: y0 / H, y1: y1 / H };
      }
    }
    return { im: P.im, W: W, H: H, k: k, h: h, g: g, raw: raw, level: !!level, tilt: all.tilt, flat: flat, closer: closer, blobs: P.blobs.map(function (b) { return { p: b, b: flat(b), n: b.n }; }), lines: lines };
  }
  // An H or an N in heavy lettering is so nearly solid that it's taken for a block. One as tall as the letters right beside it
  // is one of them.
  function heavy(all, blobs) {
    var on = new Set(), left;
    all.lines.forEach(function (l) { l.parts.forEach(function (p) { on.add(p); }); });
    left = blobs.filter(function (b) { var h = hOf(b), w = wOf(b); return !on.has(b) && h > 7 && w > 0.4 * h && w < 1.3 * h && b.n > 0.85 * w * h; });
    for (var took = true; took && left.length;) took = left.some(function (b, i) {
      var h = hOf(b), k = all.lines.findIndex(function (l) { var gap = Math.max(b.x0 - l.x1, l.x0 - b.x1), p = b.x0 > l.x1 ? l.parts.reduce(function (a, q) { return q.x1 > a.x1 ? q : a; }) : l.parts.reduce(function (a, q) { return q.x0 < a.x0 ? q : a; }); return gap > 0 && gap < 0.35 * h && l.parts.some(function (q) { return Math.abs(hOf(q) - h) < 0.14 * h; }) && Math.abs(p.y1 - b.y1) < 0.14 * h; });
      if (k < 0) return false;
      all.lines[k] = pieceOf(all.lines[k].parts.concat([b]).sort(function (p, q) { return p.x0 - q.x0; }), all).l;
      left.splice(i, 1);
      return true;
    });
  }
  // A box as it would be with the picture laid level (the whole of it turned by its middle line's slope).
  function flatBy(run, H) { return function (b) { var x = midX(b), y = midY(b), dy = run.up(x, y) - y, dx = run.b0 * (y - H / 2); return { x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy }; }; }
  // Lines side by side, as rows, top to bottom.
  function rowsOf(lines) {
    var of = lines.map(function (x, i) { return i; }), by = of.slice().sort(function (a, b) { return lines[a].b.x0 - lines[b].b.x0; });
    function top(i) { while (of[i] !== i) i = of[i] = of[of[i]]; return i; }
    by.forEach(function (i, k) {
      var a = lines[i].b, best = -1;
      for (var q = k + 1; q < by.length; q++) {
        var b = lines[by[q]].b, h = Math.max(hOf(a), hOf(b));
        if (b.x0 < a.x1 - 0.3 * h || Math.abs(midY(a) - midY(b)) > 0.42 * h || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < 0.5 * Math.min(hOf(a), hOf(b))) continue;
        best = by[q];
        var x = top(i), y = top(best);
        if (x !== y) of[Math.max(x, y)] = Math.min(x, y);
        if (hOf(b) > 0.6 * hOf(a)) break;   // (past a small mark, like a comma, there's still the word after it)
      }
    });
    var g = {};
    lines.forEach(function (x, i) { var t = top(i); (g[t] = g[t] || []).push(x); });
    return Object.keys(g).map(function (k) { var l = g[k].sort(function (a, b) { return a.b.x0 - b.b.x0; }); return { cells: l, y: middle(l.map(function (x) { return midY(x.b); })), h: middle(l.map(function (x) { return hOf(x.b); })), read: false }; }).sort(function (a, b) { return a.y - b.y; });
  }
  function numeric(t) { return !!LIVE.valueOf(t) || /^[-.]{1,4}$/.test(t) || /^\d{1,2}[:.]\d\d([AP]M?)?$/.test(t); }
  // Whether a row's numbers: two or more, and (in a photo, where a mark can pass for a 1) as many as it has words.
  function numbered(r, P) { var n = 0, w = 0; r.cells.forEach(function (c) { if (numeric(c.t)) n++; else if (c.t && c.p > 0.5 && c.t.length > 1) w++; }); return n > 1 && (P.level || n >= w); }

  // ----- The names over the columns -----
  // The letters of a name as they look (an l is an I, a 0 an O), so one letter read as its lookalike is no matter.
  function looksOf(t) { var m = { L: 'I', 1: 'I', '|': 'I', '!': 'I', 0: 'O', Q: 'O', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' }; return String(t || '').toUpperCase().replace(/[L1|!0Q24568]/g, function (c) { return m[c]; }).replace(/[^A-Z]/g, ''); }
  function apart(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    var row = [], i, j;
    for (j = 0; j <= b.length; j++) row.push(j);
    for (i = 1; i <= a.length; i++) {
      var prev = row[0], low = i;
      row[0] = i;
      for (j = 1; j <= b.length; j++) { var was = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = was; if (row[j] < low) low = row[j]; }
      if (low > most) return most + 1;
    }
    return row[b.length];
  }
  var KNOWN = null;
  // The column a name stands for: { field, name (as the tracker's table has it), off }, or null.
  function nameOf(t) {
    var q = looksOf(t), best = null;
    if (q.length < 3) return null;
    if (!KNOWN) { KNOWN = []; C.ALIASES.forEach(function (row) { for (var i = 2; i < row.length; i++) { var k = looksOf(row[i]); if (k.length > 2) KNOWN.push({ field: row[0], name: row[i], t: k, most: k.length > 8 ? 2 : k.length > 3 ? 1 : 0 }); } }); }
    KNOWN.forEach(function (k) {
      var d = q === k.t ? 0 : apart(q, k.t, k.most);
      if (d <= k.most && (!best || d < best.off || (d === best.off && k.t.length > best.n))) best = { field: k.field, name: k.name, off: d, n: k.t.length };
    });
    return best;
  }
  var UNITS = { YDS: 'yds', YD: 'yds', YARDS: 'yds', YARD: 'yds', M: 'm', METERS: 'm', METRES: 'm', FT: 'ft', FEET: 'ft', MPH: 'mph', 'KM/H': 'km/h', KMH: 'km/h', KPH: 'km/h', 'M/S': 'm/s', RPM: 'rpm', S: 's', SEC: 's', SECS: 's', DEG: '°', DEGREES: '°', '°': '°', O: '°' };
  // The unit at the end of a heading: "(YDS)", "FT", or "DYDS)" (a square bracket, which the reader has no letter for).
  function unitIn(t) {
    var m = /^[(\[<\/DLCIJTE1]?([A-Z\/°]+?)[)\]>JIL1]?$/.exec(t);
    return UNITS[t] || (m && UNITS[m[1]]) || '';
  }
  // A heading's words as { field, name, unit, off (how far from right) }: "CARRY(YDS)" is Carry in yds.
  function headOf(t) {
    var s = String(t || '').toUpperCase(), best = null;
    for (var cut = s.length; cut >= Math.max(3, s.length - 9); cut--) {
      var n = nameOf(s.slice(0, cut)), end = s.slice(cut), u = end ? unitIn(end) : '', off = n ? n.off + (end && !u ? 0.5 + 0.5 * end.length : 0) : 9;
      if (n && (!best || off < best.off)) best = { field: n.field, name: n.name, unit: u, off: off };
    }
    return best && best.off <= 3 ? best : { field: null, name: s, unit: '', off: 9 };
  }
  // How well a text fits what the network sees along a line: the log of its chance, every way of spreading its
  // characters over the slices counted (CTC).
  function fit(o, text) {
    var w = [], n = 2 * text.length + 1, T = o.T, K = o.K, p = o.p, a = new Float64Array(n), z = new Float64Array(n), sum = 0, s, t, v;
    for (s = 0; s < text.length; s++) { v = WEIGHTS.chars.indexOf(text[s]); if (v < 1) return -1e3; w.push(v); }
    if (T < text.length || !text) return -1e3;
    a[0] = p[0] + 1e-7; a[1] = p[w[0]] + 1e-7;
    for (t = 1; t < T; t++) {
      var at = t * K, big = 0;
      for (s = 0; s < n; s++) {
        v = a[s];
        if (s) { v += a[s - 1]; if ((s & 1) && s > 1 && w[s >> 1] !== w[(s >> 1) - 1]) v += a[s - 2]; }
        z[s] = v *= p[at + (s & 1 ? w[s >> 1] : 0)] + 1e-7;
        if (v > big) big = v;
      }
      if (!(big > 0)) return -1e3;
      for (s = 0; s < n; s++) z[s] /= big;
      sum += Math.log(big);
      v = a; a = z; z = v;
    }
    return sum + Math.log(a[n - 1] + a[n - 2] + 1e-300);
  }
  // The same for a strip that's been read, and for what it was read as.
  function of(x, t) { var k = x.fits || (x.fits = {}); return t in k ? k[t] : (k[t] = fit(x.o, t)); }
  function freely(x) { return of(x, x.t); }
  var LENGTH = ['YDS', 'YD', 'M', 'YARDS', 'FT'], SPEED = ['MPH', 'KM/H', 'M/S', 'KPH'], TURN = ['°', 'DEG'], UNIT_OF = { carry_yds: LENGTH, total_yds: LENGTH, offline_ft: LENGTH, curve_ft: LENGTH, apex_ft: LENGTH, ball_speed_mph: SPEED, club_speed_mph: SPEED, launch_deg: TURN, launch_dir_deg: TURN, landing_deg: TURN, spin_rpm: ['RPM'], hang_time_s: ['S', 'SEC'], ignore: TURN.concat(['RPM', 'YDS', 'FT', 'MPH']) };
  // A short word can be cut short with a stop: "Launch Dir.", "Att. Angle".
  var CUT = /^(EST|ATT|DIST|DIR|ANG|MAX|AVG|SPD|FAC|LAND|NO|NR|NUM|HT|VERT|HORIZ)$/;
  // The name that fits some words best, out of every one the tracker knows, with the unit it may have after it: each
  // word of it whole, on one line or the next. → { field, name, unit, off: how much likelier what was read freely is
  // (a log), lead: how far ahead of the best name for another column it is }. but: fields it can't be.
  function known(list, P, but) {
    var l = inOrder(list), free = 0, text = '', by = {}, best = null;
    if (P) l = joined(l, P);
    if (!l || l.length > 4 || l.some(function (x) { return !x.o; })) return null;
    l.forEach(function (x) { free += freely(x); text += x.t; });
    if (!NAMED) {
      NAMED = [];
      C.ALIASES.forEach(function (row) { row.slice(2).forEach(function (name) { if (/^[a-z ]+$/.test(name) && name.length > 2) NAMED.push({ field: row[0], name: name, words: name.toUpperCase().split(' '), looks: looksOf(name) }); }); });
    }
    var q = looksOf(text), short = NAMED.filter(function (n) { return !but || but.indexOf(n.field) < 0; }).map(function (n) { return { n: n, d: apart(q, n.looks, 99) - (q.length > n.looks.length ? Math.min(4, q.length - n.looks.length) : 0) }; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 24);
    function put(words, unit, n) {
      var N = l.length, W = words.length;
      if (W < N) return;
      (function go(i, from, sum) {
        if (i === N - 1) { sum += of(l[i], words.slice(from).join('')); var k = n.field + unit, e = by[k]; if (!e || sum > e.sum) by[k] = { sum: sum, field: n.field, name: n.name, unit: unit }; return; }
        for (var to = from + 1; to <= W - (N - 1 - i); to++) go(i + 1, to, sum + of(l[i], words.slice(from, to).join('')));
      })(0, 0, 0);
    }
    short.forEach(function (s) {
      var n = s.n, ways = [n.words];
      n.words.forEach(function (w, i) { if (CUT.test(w)) ways.push(n.words.slice(0, i).concat(w + '.', n.words.slice(i + 1))); });
      ways.forEach(function (w) { put(w, '', n); (UNIT_OF[n.field] || []).forEach(function (u) { put(w.concat('(', u, ')'), UNITS[u], n); put(w.concat(u), UNITS[u], n); if (u === '°') put(w.concat('(', ')'), UNITS[u], n); }); });
    });
    Object.keys(by).forEach(function (f) { if (!best || by[f].sum > best.sum) best = by[f]; });
    if (!best) return null;
    var lead = Infinity, sure = Infinity, off = free - best.sum, units = {};
    Object.keys(by).forEach(function (f) { var d = best.sum - by[f].sum; if (by[f].field !== best.field) lead = Math.min(lead, d); else { units[by[f].unit] = -d; if (by[f] !== best) sure = Math.min(sure, d); } });
    // (a letter it can't make out costs it a few; a short name has no letters to spare, and a smudge is likelier to pass for
    // an M than for a YDS, so a unit of one letter has to be clear)
    return { field: best.field, name: best.name, units: units, unit: sure > 2 && (off < 3 || !/^[ms]$/.test(best.unit)) ? best.unit : '', off: off, lead: lead, ok: lead > 4 && off < (best.name.length < 5 ? 3 : Math.min(18, (lead > 10 ? 1.6 : 1.2) * best.name.length)) };
  }
  var NAMED = null;
  // Reads a line of a picture: what it says (t), how likely that is (p) and what else it could be (all), and keeps what the
  // network saw (o) when it's words, or when it's asked to.
  function sayer(im) {
    return function (x, keep) {
      var st = LIVE.stripOf(im, x.l), o = st && LIVE.look(st.px, st.w), all = o ? LIVE.beam(o, 5) : [];
      x.t = all.length ? all[0].t : ''; x.p = all.length ? all[0].p : 0; x.all = all;
      if (o && (keep || !numeric(x.t))) x.o = o;
    };
  }
  // Words side by side read again as one stretch, with any letter that got lost between them: a line for each line of
  // them, or null when they're too far apart to be one name.
  function joined(l, P) {
    var rows = [], far = false;
    l.forEach(function (x) { var r = rows[rows.length - 1], a = r && r[r.length - 1], h = a && Math.max(hOf(a.b), hOf(x.b)); if (a && Math.abs(midY(a.b) - midY(x.b)) < 0.5 * h) { if (x.b.x0 - a.b.x1 > 1.15 * h) far = true; r.push(x); } else rows.push([x]); });
    if (far) return null;
    return rows.map(function (r) {
      if (r.length < 2) return r[0];
      var last = r[r.length - 1], had = r[0].on || (r[0].on = []), hit = had.find(function (q) { return q.last === last && q.n === r.length; });
      if (!hit) {
        var x = pieceOf([].concat.apply([], r.map(function (x) { return x.l.parts; })), P);
        P.say(x, true);
        had.push(hit = { last: last, n: r.length, x: x });
      }
      return hit.x;
    });
  }
  // Some letters as a strip of their own.
  function pieceOf(parts, P) {
    var x0 = Math.min.apply(null, parts.map(function (q) { return q.x0; })), x1 = Math.max.apply(null, parts.map(function (q) { return q.x1; })), xm = (x0 + x1) / 2, s = P.tilt(xm, midY(parts[0]));
    return { l: { x0: x0, x1: x1, y0: Math.min.apply(null, parts.map(function (q) { return q.y0 - s * (midX(q) - xm); })), y1: Math.max.apply(null, parts.map(function (q) { return q.y1 - s * (midX(q) - xm); })), slope: s, parts: parts } };
  }
  // Some words as they'd be read: a line at a time, left to right.
  function inOrder(list) {
    var l = list.slice().sort(function (a, b) { return midY(a.b) - midY(b.b); }), out = [], row = [];
    l.forEach(function (x) { if (row.length && midY(x.b) - midY(row[0].b) > 0.5 * Math.max(hOf(x.b), hOf(row[0].b))) { out.push(row); row = []; } row.push(x); });
    out.push(row);
    return [].concat.apply([], out.map(function (r) { return r.sort(function (a, b) { return a.b.x0 - b.b.x0; }); }));
  }
  // The names along a band of words: words over each other are one name's, and so are words side by side when that
  // makes a name that's known, or they're close. → [{ field, name, unit, off, list, b }], left to right.
  function namesIn(words, cols, P) {
    var stacks = [];
    words.slice().sort(function (a, b) { return wOf(b.b) - wOf(a.b); }).forEach(function (x) {
      var into = stacks.filter(function (s) { return Math.min(s.b.x1, x.b.x1) - Math.max(s.b.x0, x.b.x0) > 0.4 * Math.min(wOf(s.b), wOf(x.b)); });
      var s = { list: [x], b: x.b };
      into.forEach(function (q) { s.list = s.list.concat(q.list); s.b = round([s.b, q.b]); stacks.splice(stacks.indexOf(q), 1); });
      stacks.push(s);
    });
    stacks.sort(function (a, b) { return a.b.x0 - b.b.x0; });
    // the gap between two stacks, in letters' heights: on the lines they both have, or else how far apart they are
    function gap(a, b) {
      var g = Infinity;
      a.list.forEach(function (p) { b.list.forEach(function (q) { var h = Math.max(hOf(p.b), hOf(q.b)); if (Math.abs(midY(p.b) - midY(q.b)) < 0.5 * h) g = Math.min(g, (q.b.x0 - p.b.x1) / h); }); });
      return g < Infinity ? g : Math.max(0, b.b.x0 - a.b.x1) / Math.min(hOf(a.list[0].b), hOf(b.list[0].b));
    }
    // the column each is nearest to
    stacks.forEach(function (s) { var d = Infinity; s.col = -1; (cols || []).forEach(function (c, i) { var q = Math.min(Math.abs(midX(c) - midX(s.b)), Math.abs(c.x0 - s.b.x0), Math.abs(c.x1 - s.b.x1)) + 0.01 * Math.abs(midX(c) - midX(s.b)); if (q < d) { d = q; s.col = i; } }); });
    function named(list) {
      var l = inOrder(list), texts = [''], best = null, most = l.length < 3 ? 4 : l.length < 5 ? 2 : 1;
      l.forEach(function (x) { var t = (x.all && x.all.length ? x.all.slice(0, most).map(function (q, i) { return i && q.p < 0.004 ? null : q.t; }).filter(function (q) { return q != null; }) : [x.t]); texts = [].concat.apply([], texts.map(function (a) { return t.map(function (b) { return a + b; }); })); });
      texts.slice(0, 40).forEach(function (t, i) { var h = headOf(t); h.off += i ? 0.4 : 0; if (!best || (h.field && h.off < best.off)) best = h; });
      if (best.field && best.off < 0.1) return best;
      var k = known(list, P);
      return k && (k.ok || (best.field && best.off >= 1 && k.field !== best.field && k.lead > 4 && k.off < 2 * k.name.length)) && (!best.field || k.field !== best.field || k.off / 4 < best.off) ? { field: k.field, name: k.name, unit: k.unit || (k.field === best.field ? best.unit : ''), off: k.off / 4 } : best;
    }
    var N = stacks.length, best = [{ c: 0 }], i, j;
    for (i = 1; i <= N; i++) {
      best[i] = { c: Infinity };
      for (j = i - 1; j >= Math.max(0, i - 4); j--) {
        var list = [].concat.apply([], stacks.slice(j, i).map(function (s) { return s.list; })), hd = named(list), c = best[j].c + (hd.field ? 0.25 * hd.off : /[A-Z]{2}/.test(hd.name) ? 1 : 0.4), k, g;
        for (k = j + 1; k < i; k++) { g = gap(stacks[k - 1], stacks[k]); c += (g < 0.6 ? 0 : g < 1.05 ? 0.1 : g < 1.4 ? 0.6 : 3) + (g > 0.45 && stacks[k].col !== stacks[k - 1].col ? 0.25 : 0); }
        if (j) { g = gap(stacks[j - 1], stacks[j]); if (g < 1.05) c += g < 0.5 ? 0.4 : 0.2; }
        if (c < best[i].c) best[i] = { c: c, from: j, hd: hd, list: list };
      }
    }
    var out = [];
    for (i = N; i > 0; i = best[i].from) out.push(Object.assign({}, best[i].hd, { list: best[i].list, b: round(best[i].list.map(function (x) { return x.b; })), text: inOrder(best[i].list).map(function (x) { return x.t; }).join(' ') }));
    // (in a photo, a mark or two that reads as a letter isn't one)
    return out.reverse().filter(function (n) { return P.level || n.field || /[A-Z]{3}/.test(n.name); });
  }
  // No screen has the same number twice, so of two columns with one name, the one that isn't clear is something else. And it
  // says how far in yards and feet or else in metres, never some in each: a name that's out of step with the others had its
  // unit misread, and takes the likeliest of theirs.
  function inStep(names, P) {
    // ("Launch" beside "Launch angle" has lost its other half, most likely the direction's)
    if (names.some(function (n) { return n.name === 'launch angle'; })) names.forEach(function (n) { if (n.name === 'launch') Object.assign(n, { field: null, off: 9 }); });
    names.forEach(function (n) {
      if (!CAN[n.field] || !(n.off >= 1) || !n.list || !n.list.length || !names.some(function (m) { return m !== n && m.field === n.field && m.off < n.off; })) return;
      var a = known(n.list, n.P || P), b = known(n.list, n.P || P, names.map(function (m) { return m.field; }).filter(function (f) { return CAN[f]; })), like = a && b && b.field && b.off < a.off + 8;
      Object.assign(n, like ? { field: b.field, name: b.name, unit: b.unit } : { field: null });
    });
    var on = names.filter(function (n) { return IN[n.field] === 'length' && n.unit && n.list && n.list.length; }), sum = 0;
    if (!on.some(function (n) { return n.unit === 'm'; }) || !on.some(function (n) { return n.unit === 'yds'; })) return;
    function by(n, u) { return n.fits[u] == null ? -60 : n.fits[u]; }
    on.forEach(function (n) { var k = known(n.list, n.P || P); n.fits = k && k.field === n.field ? k.units : {}; sum += Math.max(by(n, 'yds'), by(n, 'ft')) - by(n, 'm'); });
    on.forEach(function (n) {
      if ((n.unit === 'm') !== (sum > 0)) return;
      n.unit = sum <= 0 ? 'm' : /^(?:carry|total)_/.test(n.field) || by(n, 'yds') > by(n, 'ft') + 2 ? 'yds' : by(n, 'ft') > by(n, 'yds') + 2 ? 'ft' : '';
    });
  }
  // The band of names over the shots: the one with the most different columns that are known, a carry among them.
  // (part: a list can have been moved along sideways until its carry's off the edge, so any names of numbers will do)
  function bandOf(words, rows, W, h, P, part) {
    // words over each other are together, wherever the ones beside them are
    var of = words.map(function (x, i) { return i; }), best = null, tried = {};
    function top(i) { while (of[i] !== i) i = of[i] = of[of[i]]; return i; }
    words.forEach(function (a, i) { words.forEach(function (b, j) {
      if (j <= i) return;
      var m = Math.min(hOf(a.b), hOf(b.b)), g = Math.max(a.b.y0, b.b.y0) - Math.min(a.b.y1, b.b.y1), p, q;
      if (g > 1.05 * m || g < -0.4 * m || Math.max(hOf(a.b), hOf(b.b)) > 1.8 * m || Math.min(a.b.x1, b.b.x1) - Math.max(a.b.x0, b.b.x0) < 0.25 * Math.min(wOf(a.b), wOf(b.b))) return;
      if ((p = top(i)) !== (q = top(j))) of[Math.max(p, q)] = Math.min(p, q);
    }); });
    function carry(x) { if (x.carry == null) { var k = known([x]); x.carry = !!k && k.ok && k.field === 'carry_yds'; } return x.carry; }
    words.forEach(function (x, i) {
      if (tried[top(i)] || !(part ? /SPEED|ANG.E|AUNCH|HEIGH|APEX|SPIN|CURV|OFF|SIDE|HANG|SMASH|DESC|TOTA/.test(looksOf(x.t)) : /CARR|ARRY|CAR.Y|DIST/.test(looksOf(x.t)) || carry(x))) return;
      tried[top(i)] = true;
      // down to the first row of numbers under it
      var under = rows.find(function (r) { return r.y > x.b.y1 && numbered(r, P); }), foot = under ? middle(under.cells.filter(function (c) { return numeric(c.t); }).map(function (c) { return c.b.y0; })) : Infinity;
      var stacks = {}, own, band, names, cols, k;
      words.forEach(function (w, j) { if (midY(w.b) < foot) (stacks[top(j)] = stacks[top(j)] || []).push(w); });
      if (!stacks[top(i)]) return;
      own = round(stacks[top(i)].map(function (w) { return w.b; }));
      band = [].concat.apply([], Object.keys(stacks).filter(function (t) { var b = round(stacks[t].map(function (w) { return w.b; })), on = along(b); if (on && part) tried[t] = true; if (!on && !P.level) { stacks[t] = stacks[t].filter(function (w) { return along(w.b); }); on = stacks[t].length > 0; } return on; }).map(function (t) { return stacks[t]; }));
      function along(b) { return Math.min(b.y1, own.y1) - Math.max(b.y0, own.y0) > 0.5 * Math.min(hOf(b), hOf(own)); }
      cols = columnsIn(rows.filter(function (r) { return r.y > foot && numbered(r, P); }), W, h, P);
      names = namesIn(band, cols, P);
      k = new Set(names.map(function (n) { return n.field; }).filter(Boolean)).size;
      if ((part ? k > 2 && new Set(names.map(function (n) { return n.field; }).filter(function (f) { return CAN[f]; })).size > 1 : names.some(function (n) { return n.field === 'carry_yds'; })) && (!best || k > best.k)) best = { k: k, names: names, b: round(band.map(function (q) { return q.b; })), part: !!part, cols: cols };
    });
    return best;
  }

  // ----- The columns -----
  // How the columns lean, from each cell and the one under it, and every box straightened to the middle row.
  function straighten(P, rows) {
    var S = [];
    for (var i = 1; i < rows.length; i++) rows[i].cells.forEach(function (c) {
      var up = rows[i - 1].cells.filter(function (u) { return Math.min(u.b.x1, c.b.x1) - Math.max(u.b.x0, c.b.x0) > 0.4 * Math.min(u.b.x1 - u.b.x0, c.b.x1 - c.b.x0); })[0], dy = up && midY(c.b) - midY(up.b);
      if (!up || dy > 9 * hOf(c.b)) return;
      [c.b.x0 - up.b.x0, midX(c.b) - midX(up.b), c.b.x1 - up.b.x1].forEach(function (dx) { S.push({ s: dx / dy, x: midX(c.b) / P.W - 0.5, y: midY(c.b) / P.H - 0.5 }); });
    });
    if (S.length < 12) return function (b) { return b; };
    var A = middle(S.map(function (q) { return q.s; })), B = 0;
    [0.15, 0.1, 0.06, 0.04, 0.025, 0.02].forEach(function (far) {
      var n = 0, sx = 0, sy = 0, xx = 0, xy = 0;
      S.forEach(function (q) { if (Math.abs(q.s - A - B * q.x) > far) return; n++; sx += q.x; sy += q.s; xx += q.x * q.x; xy += q.x * q.s; });
      var d = n * xx - sx * sx;
      if (n > 8 && d > 1e-6) { B = (n * xy - sx * sy) / d; A = (sy - B * sx) / n; }
    });
    var ym = middle(rows.map(function (r) { return r.y; }));
    if (Math.abs(A) + Math.abs(B) / 2 < 0.002) return function (b) { return b; };
    return function (b) { var dx = (ym - midY(b)) * (A + B * (midX(b) / P.W - 0.5)); return { x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0, y1: b.y1 }; };
  }
  // What goes with the number beside it: a degree ring, an L or an R, an arrow, a unit.
  var BIT = /^(?:[°OQDC\u25cb]|[LRI1]|[<>()]|YDS?|FT|MPH|KM\/?H|RPM|M|S|DEG|[AP]\.?M\.?)$/, RING = /^[°OQDC\u25cb()]$/;
  // Where the columns are: the stretches most rows have something in, [{ x0, x1 }].
  // (P: for a photo, whose cells can need reading here to tell an arrow from a mark)
  function columnsIn(rows, W, h, P) {
    var n = new Float64Array(Math.ceil(W) + 2), out = [], on = false, need = Math.max(1, 0.16 * rows.length), i;
    // (a number, its arrow and a button after them can be one line, and a speck isn't one)
    if (P && !P.level) rows = rows.map(function (r) { return { cells: [].concat.apply([], r.cells.map(function (c) { return apartIn(c, h, P); })).filter(function (c) { return wOf(c.b) > 0.16 * h && hOf(c.b) > 0.4 * h; }) }; });
    rows.forEach(function (r) { r.cells.forEach(function (c) { var s = c.s || c.b; for (var x = Math.max(0, Math.floor(s.x0)); x <= Math.min(W, Math.ceil(s.x1)); x++) n[x]++; }); });
    for (var x = 0; x < n.length; x++) {
      if (n[x] >= need && !on) { on = true; out.push({ x0: x, x1: x }); }
      else if (n[x] < need) on = false;
      if (on) out[out.length - 1].x1 = x;
    }
    // stretches a letter's width apart are one column, and so is one with nothing in it but what goes with a number
    out.forEach(function (c) { c.has = []; });
    rows.forEach(function (r) { r.cells.forEach(function (q) { var m = midX(q.s || q.b), c = out.find(function (c) { return m >= c.x0 - 1 && m <= c.x1 + 1; }); if (c) c.has.push(q); }); });
    // (units are smaller than the numbers they go with, so a column of small words close after some numbers is theirs)
    function units(c, a) { return a && c.has.length > 0 && !(P && !P.level && readSome(c).some(function (q) { return /[<>]/.test(q.t) || !(q.p > 0.5); })) && middle(c.has.map(function (q) { return hOf(q.b); })) < 0.78 * h && middle(a.has.map(function (q) { return hOf(q.b); })) > 0.88 * h; }
    // (the space in "8 Iron" is wide enough in some lettering to look like one between columns)
    function sort(c, a) { var l = c.has.filter(function (q) { return q.t; }); return a && l.length > 0 && l.filter(function (q) { return /^(?:IRONS?|WOODS?|HY|HYBS?|HYBRIDS?|WEDGES?)$/.test(q.t); }).length > 0.5 * l.length; }
    function bits(c) { var l = c.has.filter(function (q) { return q.t; }); return l.length > 0 ? l.filter(function (q) { return BIT.test(q.t) && !(P && !P.level && ((q.t.length < 2 && wOf(q.b) > 0.9 * h) || (RING.test(q.t) && hOf(q.b) > 0.7 * h))); }).length >= 0.8 * l.length : c.has.length > 0 && c.x1 - c.x0 < 0.7 * h; }
    function readSome(c) { c.has.slice(0, 6).forEach(function (q) { if (!q.o && !q.t) P.say(q); }); return c.has.filter(function (q) { return q.t; }); }
    function digits(c) { return !!P && !P.level && readSome(c).slice(0, 6).filter(function (q) { return q.p > 0.8 && /\d/.test(q.t) && numeric(q.t.replace(/^<|>$/, '')); }).length >= 0.5 * Math.min(6, c.has.length); }
    // An arrow can stand well away from its number, before it when it points left and after it when it points right.
    // → -1 for a column of nothing but the first kind, 1 for the other, 2 for some of each, or 0
    function points(c) {
      if (!P || P.level || !c.has.length || middle(c.has.map(function (q) { return wOf(q.b); })) > 0.9 * h) return 0;
      var l = readSome(c), n = [0, 0];
      l.forEach(function (q) { var k = '<>'.indexOf(q.t); if (k >= 0) n[k]++; });
      return !l.length || n[0] + n[1] < 0.6 * l.length ? 0 : n[0] > 0.6 * l.length ? -1 : n[1] > 0.6 * l.length ? 1 : 2;
    }
    out.forEach(function (c) { c.way = points(c); c.num = !c.way && digits(c); });
    for (i = 0; i < out.length;) {
      var c = out[i], a = out[i - 1], z = out[i + 1], ga = a ? c.x0 - a.x1 : Infinity, gz = z ? z.x0 - c.x1 : Infinity, way = c.way, to = Math.min(ga, gz) < 0.42 * h || (bits(c) && Math.min(ga, gz) < 1.6 * h) ? (ga <= gz ? a : z) : ga < 1.3 * h && (units(c, a) || sort(c, a)) ? a : null;
      if (way && Math.min(ga, gz) > 0.42 * h) {
        // (the next number's arrow is nothing to do with it, and nor is a button)
        if (!a || !a.num) ga = Infinity; if (!z || !z.num) gz = Infinity;
        to = Math.min(ga, gz) > 3.4 * h ? null : ga < 0.6 * gz ? a : gz < 0.6 * ga ? z : way === 2 ? (ga < gz ? a : z) : way < 0 ? z : a;
      }
      if (!to) { i++; continue; }
      to.x0 = Math.min(to.x0, c.x0); to.x1 = Math.max(to.x1, c.x1); to.has = to.has.concat(c.has); to.num = to.num || c.num; to.way = to.num ? 0 : to.way || c.way;
      out.splice(i, 1);
      i = Math.max(0, i - 1);
    }
    return out;
  }
  // Whether one of a line's marks is an arrow's head.
  function arrowed(q, P) {
    var w = wOf(q), h = hOf(q), ink = P.im.ink;
    return w > 0.45 * h && w < 1.5 * h && h > 5 && headed(w, h, function (x) { for (var y = q.y0, a = -1, z = -1; y <= q.y1; y++) if (ink[y * P.W + q.x0 + x]) { if (a < 0) a = y; z = y; } return a < 0 ? 0 : z - a + 1; });
  }
  // A line cut up where there's most of a letter's room beside an arrow in it: each piece is a cell of its own.
  function apartIn(c, h, P) {
    var parts = c.l.parts.slice().sort(function (a, b) { return a.x0 - b.x0; }), runs = [], last = null;
    parts.forEach(function (q) {
      if (!last || (q.x0 - last.x1 > 0.55 * h && (arrowed(last, P) || arrowed(q, P)))) runs.push([]);
      runs[runs.length - 1].push(q);
      if (!last || q.x1 > last.x1) last = q;
    });
    if (runs.length < 2) return [c];
    return c.cuts || (c.cuts = runs.map(function (r) { var x = pieceOf(r, P); x.b = P.flat(x.l); x.s = P.S(x.b); return x; }));
  }
  // A row's cell without the bits of the screen's own dark frame beside it, which a photo can leave: taller than the row's
  // letters are, or no more than a sliver. null when that's all it was.
  function whole(c, r, P) {
    var parts = c.l.parts.filter(function (p) { var l = hOf(p) / r.dh, w = wOf(p) / r.dh; return l > 1.5 ? w > 0.85 : w > 0.12 || (l > 0.6 && l < 1.2); });
    if (!parts.length || parts.length === c.l.parts.length) return parts.length ? c : null;
    c = pieceOf(parts, P); c.b = P.flat(c.l); c.s = P.S(c.b);
    return c;
  }
  // Which column each heading is over: the pairing that leaves them all nearest, in order.
  function pairUp(heads, cols, room) {
    var N = heads.length, M = cols.length, best = [], from = [], i, j;
    function cost(a, b) { return Math.min(Math.abs(midX(a) - midX(b)), Math.abs(a.x0 - b.x0) + 0.1 * room, Math.abs(a.x1 - b.x1) + 0.1 * room) / room; }
    for (i = 0; i <= N; i++) { best.push([]); from.push([]); for (j = 0; j <= M; j++) {
      if (!i || !j) { best[i][j] = 0.8 * (i + j); from[i][j] = i ? 1 : 2; continue; }
      var c = cost(heads[i - 1].s, cols[j - 1]), a = best[i - 1][j - 1] + (c < 0.9 ? c : 9), b = best[i - 1][j] + 0.8, d = best[i][j - 1] + 0.8;
      best[i][j] = Math.min(a, b, d); from[i][j] = best[i][j] === a ? 0 : best[i][j] === b ? 1 : 2;
    } }
    var out = [];
    for (i = N, j = M; i > 0 && j > 0;) { var f = from[i][j]; if (f === 0) { out.push([i - 1, j - 1]); i--; j--; } else if (f === 1) i--; else j--; }
    return out.reverse();
  }

  // ----- A cell -----
  // The strip a cell is read from: every bit of ink between its column's edges on its row, at the row's own height.
  function cellLine(P, row, a, b) {
    var h = row.dh, near = row.ink.filter(function (q) { var x = midX(q.s); return x > a && x < b; });
    var big = near.filter(function (q) { return hOf(q.b) > 0.6 * h && hOf(q.b) < 1.5 * h && q.p.x1 - q.p.x0 < 4 * h; });
    if (!big.length) return P.level ? null : scraps(row, near);
    var small = near.filter(function (q) { return hOf(q.b) <= 0.6 * h && q.p.x1 - q.p.x0 < 1.1 * h && q.n > 2; });
    // (what's far from the digits is something else: a speck, a line's end)
    var x0 = Math.min.apply(null, big.map(function (q) { return q.s.x0; })), x1 = Math.max.apply(null, big.map(function (q) { return q.s.x1; }));
    for (var took = true; took;) took = small.some(function (q, i) {
      var y = midY(q.b), up = (row.base - y) / h;   // (0 at the digits' feet, 1 at their heads)
      if (up < -0.25 || up > 1.15 || q.s.x0 > x1 + 0.9 * h || q.s.x1 < x0 - 0.9 * h) return false;
      x0 = Math.min(x0, q.s.x0); x1 = Math.max(x1, q.s.x1); big.push(q); small.splice(i, 1);
      return true;
    });
    var parts = big.map(function (q) { return q.p; }), px0 = Math.min.apply(null, parts.map(function (q) { return q.x0; })), px1 = Math.max.apply(null, parts.map(function (q) { return q.x1; })), xm = (px0 + px1) / 2, slope = P.tilt(xm, midY(parts[0]));
    // its height: the digits' own, where they are
    var tall = big.filter(function (q) { return Math.abs(hOf(q.b) - h) < 0.18 * h; }), use = tall.length ? tall : big.filter(function (q) { return hOf(q.b) > 0.6 * h; });
    function ends(l) { return { a: l.map(function (q) { return q.p.y0 - slope * (midX(q.p) - xm); }), z: l.map(function (q) { return q.p.y1 - slope * (midX(q.p) - xm); }) }; }
    var e = ends(use), y0 = middle(e.a), y1 = middle(e.z);
    var d = ends(big.filter(function (q) { return hOf(q.b) > 0.6 * h; })), top = Math.min.apply(null, d.a), foot = Math.max.apply(null, d.z), ln = { x0: px0, x1: px1, y0: y0, y1: y1, slope: slope, parts: parts.sort(function (p, q) { return p.x0 - q.x0; }) };
    // (in some fonts a 6 stands higher than a 2, and a 9 hangs lower: then it can be from the top of one to the foot of the other)
    if (foot - top > 1.12 * (y1 - y0) && foot - top < 1.6 * (y1 - y0)) ln.tall = Object.assign({}, ln, { y0: top, y1: foot });
    return ln;
  }
  // A cell's reading, and the other way of reading it when its digits are at different heights: the surer of the two, but
  // not a sure one when they're both sure of something else.
  // What a reflection has left of a number: marks bigger than a speck that aren't a dash. It isn't an empty place, so he's
  // asked what's there.
  function scraps(row, near) {
    var h = row.dh, n = 0, on = near.filter(function (q) { var up = (row.base - midY(q.b)) / h; return hOf(q.b) > 0.28 * h && wOf(q.b) < 2.5 * h && q.n > 0.05 * h * h && up > -0.1 && up < 1.1; });
    on.forEach(function (q) { n += q.n; });
    return n > 0.12 * h * h ? Object.assign(round(on.map(function (q) { return q.p; })), { scraps: true, slope: 0, parts: on.map(function (q) { return q.p; }) }) : null;
  }
  function readCell(P, ln) {
    var a = LIVE.readLine(P.im, ln, 8), b = ln.tall && LIVE.readLine(P.im, ln.tall, 8), best = !b || (a && a.p > b.p) ? a : b, other = best === a ? b : a;
    if (!other || other.t === best.t || other.p < SURE || 1 - other.p > 4 * (1 - best.p)) return best;
    return Object.assign({}, best, { p: 0.5, all: best.all.concat(other.all).map(function (q) { return Object.assign({}, q, { p: q.p / 2 }); }).sort(function (x, y) { return y.p - x.p; }) });
  }

  // What each column's numbers can be, wherever they're measured in: a name with half of it lost to glare ("Spin" for
  // "Spin axis") doesn't go with the numbers under it. true: they can be to a side.
  var CAN = { carry_yds: [0, 450], total_yds: [0, 450], ball_speed_mph: [3, 400], club_speed_mph: [3, 320], smash_factor: [0.2, 2], launch_deg: [-45, 90], landing_deg: [-90, 90], spin_rpm: [50, 20000], hang_time_s: [0, 15], apex_ft: [0, 450], launch_dir_deg: [-90, 90, true], offline_ft: [-1000, 1000, true], curve_ft: [-1000, 1000, true] };
  var OF = { yds: 'length', m: 'length', ft: 'length', mph: 'speed', 'km/h': 'speed', 'm/s': 'speed', '°': 'turn', rpm: 'spin', s: 'time' }, IN = { carry_yds: 'length', total_yds: 'length', apex_ft: 'length', offline_ft: 'length', curve_ft: 'length', ball_speed_mph: 'speed', club_speed_mph: 'speed', launch_deg: 'turn', launch_dir_deg: 'turn', landing_deg: 'turn', spin_rpm: 'spin', hang_time_s: 'time' };
  function sensible(field, cells) {
    var can = CAN[field], n = 0, odd = 0;
    if (can) cells.forEach(function (c) { var q = numberOf(c), m = /^(-?[\d.]+)( [LR])?$/.exec(q.t); if (!m || q.p < 0.5) return; n++; if ((m[2] && !can[2]) || +m[1] < can[0] || +m[1] > can[1] || (OF[q.unit] && IN[field] && OF[q.unit] !== IN[field])) odd++; });
    return n < 3 || odd < 0.5 * n;
  }

  // ----- What goes with the numbers -----
  // The club, the time and the shot's own number, beside its numbers or on a line over a run of them. Each is matched with
  // every way it's written, going by what the network saw rather than its first guess: when only one of them's a club, a V
  // that could be a W is no matter.
  var CLUBS = null, SUMS = ['AVERAGE', 'AVERAGES', 'AVG', 'AVG.', 'MEAN', 'MEDIAN', 'TOTAL', 'TOTALS', 'STD', 'STD.', 'DEV', 'DEV.', 'STD.DEV.', 'STDDEV', 'STD.DEV', 'ST.DEV.', 'STDEV', 'STANDARDDEVIATION', 'DEVIATION', 'CONSISTENCY', 'SUMMARY', 'MIN', 'MAX', 'MINIMUM', 'MAXIMUM'].map(function (t) { return { t: t, v: 'Average' }; });
  function clubWords() {
    if (CLUBS) return CLUBS;
    CLUBS = [];
    function add(v, forms) { forms.split(' ').forEach(function (t) { CLUBS.push({ t: t, v: v }); }); }
    add('Driver', 'DRIVER DR DRV D 1W 1WOOD 1-WOOD');
    add('Pitching wedge', 'PW P PITCHINGWEDGE PITCHING PITCH PWEDGE P-WEDGE');
    add('Gap wedge', 'GW G GAPWEDGE GAP AW A APPROACHWEDGE APPROACH UW GWEDGE AWEDGE');
    add('Sand wedge', 'SW S SANDWEDGE SAND SWEDGE S-WEDGE');
    add('Lob wedge', 'LW L LOBWEDGE LOB LWEDGE L-WEDGE');
    add('Putter', 'PUTTER PT PUTT');
    for (var n = 1; n < 10; n++) {
      if (n > 1) add(n + ' wood', 'nW nWOOD n-WOOD Wn WOODn nFW nFAIRWAY nFAIRWAYWOOD FWn'.replace(/n/g, n));
      add(n + ' hybrid', 'nH nHY nHYB nHYB. nHYBRID n-HYBRID Hn HYn HYBn HYBRIDn nUT nUTILITY nRESCUE nR'.replace(/n/g, n));
      add(n + ' iron', 'nI nIRON n-IRON In IRONn nIR'.replace(/n/g, n));
    }
    for (n = 46; n < 65; n++) add(n + '°', 'n n° nDEG nWEDGE n°WEDGE nW'.replace(/n/g, n));
    return CLUBS;
  }
  // The word a strip is, out of a list of them: [{ v, p }], the likeliest first. It could be some other word altogether,
  // which is what other is: the longer it is, the less likely it reads like one of these by chance.
  function wordsOf(x, list, tail) {
    var by = {}, n = x.t.length, best, sum, out = [];
    if (!x.o || !n) return { list: out, other: 1 };
    tail = tail || '';
    best = sum = freely(x) - 3 - 2.2 * (n - tail.length);
    list.forEach(function (w) { var s = Math.abs(w.t.length + tail.length - n) > 3 ? -1e3 : of(x, w.t + tail); if (!(by[w.v] > s)) by[w.v] = s; if (s > best) best = s; });
    var other = Math.exp(sum - best);
    sum = other;
    Object.keys(by).forEach(function (v) { by[v] = Math.exp(by[v] - best); sum += by[v]; });
    Object.keys(by).forEach(function (v) { if (by[v] / sum > 1e-4) out.push({ v: v, t: v, p: by[v] / sum }); });
    return { list: out.sort(function (a, b) { return b.p - a.p; }), other: other / sum };
  }
  // A line that's a club ("LOBWEDGE17SHOTS" is, and so is "7I(12)"): { v, p, alts }, or null.
  var COUNT = /(?:[-(:.]?\d{0,3}(?:SHOTS?|BALLS?|SWINGS?|HITS?)\)?|\(\d{1,3}\)|[-(:.]?(?:SHOTS?|BALLS?|SWINGS?|HITS?)[:.]?\d{1,3}\)?)$/;
  function clubIn(x) {
    var tail = (COUNT.exec(x.t) || [''])[0], best = null, list = clubWords().filter(function (c) { return c.t.length > 1 && !/^\d+$/.test(c.t); }), tails = [tail], i;
    // (in "IRON712SHOTS" the 7 is the club's, and a count can be too faint to read as one)
    while (/^\d./.test(tail)) tails.push(tail = tail.slice(1));
    if (tails[0] === '') for (i = x.t.length - 2; i > 0 && tails.length < 5; i--) if ((/[\d(]/.test(x.t[i]) && !/\d/.test(x.t[i - 1])) || (x.t.length - i > 3 && ['SHOTS', 'BALLS', 'SWINGS'].some(function (w) { return apart(x.t.slice(i), w, 2) < 3; }))) tails.push(x.t.slice(i));
    tails.forEach(function (tail) { if (tail.length < x.t.length) { var w = wordsOf(x, list, tail); if (w.list.length && w.other < 0.5 && (!best || w.list[0].p * (1 - w.other) > best.p * (1 - best.other))) best = { v: w.list[0].v, t: w.list[0].v, p: w.list[0].p, alts: w.list.slice(1), other: w.other }; } });
    return best;
  }
  // The same for words side by side: all of them, or the first ones with a count (or something faint) after them.
  function clubOn(run, strip) {
    var best = null;
    for (var m = run.length; m > 0; m--) {
      if (m < run.length && !(/^[-(:.]?\d/.test(run[m].t) || run[m].p < 0.5)) continue;
      var x = strip(run.slice(0, m)), c = x && x.o && (x.t.length > 1 || x.p > 0.5) ? clubIn(x) : null;
      if (c && (!best || c.p * (1 - c.other) > best.p * (1 - best.other))) best = Object.assign(c, { ln: x.l });
    }
    return best;
  }
  // A time as it's written ("2:20PM" → "2:20 PM"), or ''.
  function timeIn(t, loose) {
    var m = (loose ? /^(\d{1,2})[:.](\d\d)(?:[:.](\d\d))?([AP])?\.?M?\.?$/ : /^(\d{1,2}):(\d\d)(?:[:.](\d\d))?([AP])?\.?M?\.?$/).exec(t), out = m ? m[1] + ':' + m[2] + (m[3] ? ':' + m[3] : '') + (m[4] ? ' ' + m[4] + 'M' : '') : '';
    return out && C.normTime(out) ? out : '';
  }
  // A day the same way ("MAR8.2026" → "Mar 8, 2026"), or ''.
  function dayIn(t) {
    var m = /^(.*?)(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEPT?(?:EMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)(.*)$/.exec(t), q;
    // (an O among the numbers is a 0, and an I or an L is a 1)
    function digits(s) { return s.replace(/O/g, '0').replace(/[IL|]/g, '1'); }
    if (m) {
      if ((q = /^\D?(\d{1,2})(?:ST|ND|RD|TH)?\D{0,3}(20\d\d)(?!\d)/.exec(digits(m[3])))) return cap(m[2].slice(0, 3)) + ' ' + +q[1] + ', ' + q[2];
      return (q = /(?:^|\D)(\d{1,2})(?:ST|ND|RD|TH)?\D?$/.exec(digits(m[1]))) && (m = [m[2], /^\D?(20\d\d)(?!\d)/.exec(digits(m[3]))])[1] ? +q[1] + ' ' + cap(m[0].slice(0, 3)) + ' ' + m[1][1] : '';
    }
    m = /(?:^|[^\d])(20\d\d[-\/.]\d{1,2}[-\/.]\d{1,2}|\d{1,2}([-\/.])\d{1,2}\2(?:20)?\d\d)(?!\d)/.exec(digits(t));
    return m ? m[1] : '';
  }
  var MONTHS = 'JAN JANUARY FEB FEBRUARY MAR MARCH APR APRIL MAY JUN JUNE JUL JULY AUG AUGUST SEP SEPT SEPTEMBER OCT OCTOBER NOV NOVEMBER DEC DECEMBER'.split(' ').map(function (t) { return { t: t, v: t }; });
  // The day that words side by side say between them, each read by itself: { v, p, from, to }, or null. (A comma isn't one
  // of the network's letters, so "Mar 8," and "2026" are surer apart.)
  function dayOf(cells) {
    for (var i = 0; i < cells.length; i++) {
      var said = [{ t: '', p: 1 }], last = null;
      for (var j = i; j < cells.length && j < i + 6; j++) {
        var x = cells[j], h = Math.max(hOf(x.b), last ? hOf(last.b) : 0), by = {}, best = '';
        if (last && x.b.x0 - last.b.x1 > 3 * h) break;
        if (!x.t || (last && hOf(x.b) < 0.6 * h)) continue;
        // (every way of putting their readings together, by the day it makes: what the comma was read as is no matter)
        said = [].concat.apply([], said.map(function (s) { return x.all.slice(0, 4).map(function (q) { return { t: s.t + (s.t ? '.' : '') + q.t, p: s.p * q.p }; }); })).sort(function (a, b) { return b.p - a.p; }).slice(0, 24);
        last = x;
        said.forEach(function (s) { var v = dayIn(s.t); if (!v) return; by[v] = (by[v] || 0) + s.p; if (!best || by[v] > by[best]) best = v; });
        if (best) return { v: best, t: best, p: by[best] / said.reduce(function (n, s) { return n + s.p; }, 0), from: i, to: j };
      }
    }
    return null;
  }
  // The same from one strip, whose month's name can be a letter out ("WAN4.2026").
  function dayAt(x) {
    var rx = /^[A-Z]{2,9}(\.?(\d{1,2})\D{0,3}(20\d\d))$/, m = rx.exec(x.t), w = m && wordsOf(x, MONTHS, m[1]), sum = 0, same = 0;
    if (!w || !w.list.length || w.other > 0.5) return readings(x, dayIn);
    // (how sure the numbers after it are)
    x.all.forEach(function (q) { var n = rx.exec(q.t); sum += q.p; if (n && n[2] === m[2] && n[3] === m[3]) same += q.p; });
    return w.list.map(function (q) { var v = dayIn(q.v + m[1]); return { v: v, t: v, p: q.p * Math.max(same / sum, 0.01) }; }).filter(function (q) { return q.v; });
  }
  // Every reading of a strip by what it comes to: the chances of the ones that come to the same thing go together.
  function readings(x, what) {
    var by = {}, out = [], sum = 0;
    (x.all || []).forEach(function (q) { var v = what(q.t); sum += q.p; if (!v) return; if (!by[v]) out.push(by[v] = { v: v, t: v, p: 0 }); by[v].p += q.p; });
    return out.sort(function (a, b) { return b.p - a.p; });
  }
  function cellOf(list, ln) { return list.length ? { v: list[0].v, t: list[0].t, p: list[0].p, alts: list.slice(1), ln: ln } : { v: '', t: '', p: 0, alts: [], ln: ln }; }

  // Reads them, a strip at a time. Each column gets what it is (kind: 'club', 'time', 'date', 'nth', 'num' or ''), each row
  // its words by column (r.say), whether it adds up the others (r.sum), and out.over the lines that say something for the
  // rows under them: [{ y, what: 'club', 'day' or 'words', cell }].
  function* wordsWith(P, out, rows, names, cols) {
    var body = out.rows, i, k, n = 0;
    function strip(list) { var j = list.length > 1 ? joined(list, P) : list; return j && j.length === 1 ? j[0] : null; }
    cols.forEach(function (c) { c.kind = kindOf(c.head); });
    // the words in a column, or beside the columns: each row's strip there (a line that runs on into another column is
    // cut where that one starts)
    function mine(r, c) {
      var out = [];
      r.cells.forEach(function (x) {
        var s = x.s || x.b, m = midX(s), long = cols.some(function (o) { return o !== c && Math.min(s.x1, o.x1) - Math.max(s.x0, o.x0) > 0.5 * hOf(s); }) && Math.min(s.x1, c.z) - Math.max(s.x0, c.a) > 0.5 * hOf(s);
        if (!long) { if (m > c.a && m < c.z) out.push(x); return; }
        var had = x.cut || (x.cut = new Map()), q = had.get(c);
        if (!q) { var parts = x.l.parts.filter(function (p) { var at = midX(P.S(P.flat(p))); return at > c.a && at < c.z; }); had.set(c, q = parts.length ? pieceOf(parts, P) : { none: true }); if (!q.none) { q.b = P.flat(q.l); q.s = P.S(q.b); } }
        if (!q.none) out.push(q);
      });
      return out;
    }
    for (k = 0; k < cols.length; k++) {
      var c = cols[k];
      if (c.kind === 'num') continue;
      for (i = 0; i < body.length; i++) {
        var l = mine(body[i].r, c), x = l.length ? strip(l.slice()) : null, say = body[i].say || (body[i].say = {});
        if (l.length && !x) x = l[0];
        // (a photo's shimmer can break a word up, and leave it out of the lines)
        var ln = !x && !P.level && body[i].cells[k].ln;
        if (ln && !ln.scraps) { x = { l: ln, b: P.flat(ln) }; x.s = P.S(x.b); }
        if (x && !x.o) { P.say(x, true); if (++n % 4 === 0) yield 0; }
        say[k] = x;
      }
      // a column with no name to go by can still say what it is
      var got = body.map(function (r) { return r.say[k]; }).filter(function (x) { return x && x.t; });
      if (!c.kind && !(c.head && c.head.field) && got.length > 0.5 * body.length) {
        if (got.filter(function (x) { return timeIn(x.t); }).length > 0.6 * got.length) c.kind = 'time';
        else if (counts(got)) c.kind = 'nth';
        else if (got.filter(function (x) { return !numeric(x.t) && clubIn(x); }).length > 0.6 * got.length) c.kind = 'club';
      }
      // (one that says it's the club's, but is full of numbers, isn't: "Club path" with half its name lost)
      if (c.kind === 'club' && c.head && got.filter(function (x) { return /^[LR<]?[-.\d]*°?[LR>]?°?$/.test(x.t) && wordsOf(x, clubWords()).other > 0.5; }).length > 0.5 * got.length) { c.kind = ''; c.head = null; }
    }
    // numbers that go up or down by one
    function counts(got) { var v = got.map(function (x) { return /^\D?(\d{1,4})\.?$/.exec(x.t); }).filter(Boolean), one = 0; for (var i = 1; i < v.length; i++) if (Math.abs(v[i][1] - v[i - 1][1]) === 1) one++; return v.length > 2 && v.length >= 0.5 * got.length && one >= 0.6 * (v.length - 1); }
    // a row of averages says so, in one of those columns or off to the side of them all
    for (i = 0; i < body.length; i++) {
      var r = body[i], beside = r.r.cells.filter(function (x) { var m = midX(x.s || x.b); return !cols.some(function (c) { return m > c.a && m < c.z; }) || cols.some(function (c) { return c.kind === 'num' && m > c.a && m < c.z && wOf(x.b) > 1.6 * (c.x1 - c.x0); }); });
      for (k = 0; k < beside.length; k++) if (!beside[k].o) { P.say(beside[k], true); if (++n % 4 === 0) yield 0; }
      r.sum = cols.map(function (c, k) { return c.kind === 'num' ? null : r.say[k]; }).concat(beside).some(function (x) { return x && x.t.length > 2 && !numeric(x.t) && wordsOf(x, SUMS).other < 0.5; });
    }
    // Names between the first row of numbers and the next, and not the ones over the columns: it's a screen's numbers in rows
    // of tiles, not a list.
    if (body.length) {
      var next = body[1] ? body[1].r.y : Infinity, words = [].concat.apply([], rows.filter(function (w) { return w.y > body[0].r.y && w.y < next && !body.some(function (r) { return r.r === w; }); }).map(function (w) { return w.cells; }));
      for (i = 0; i < words.length; i++) if (!words[i].o) { P.say(words[i], true); if (++n % 4 === 0) yield 0; }
      words = words.filter(function (x) { return x.t && !numeric(x.t); });
      if (words.length && words.length < 40) {
        var tiles = namesIn(words, cols, P), over = tiles.filter(function (q) { return q.field && q.off < 1 && !KIND[q.field] && !cols.some(function (c) { return c.head && c.head.field === q.field && (q.field !== 'ignore' || c.head.name === q.name) && Math.min(c.x1, q.b.x1) > Math.max(c.x0, q.b.x0); }); });
        if (over.length && over.length >= 0.5 * tiles.length && (over.length > 1 || over[0].field !== 'ignore')) { out.why = 'grid'; return; }
      }
      yield 0;
    }
    // the lines between the rows, and over the names
    var tall = middle(body.map(function (r) { return r.r.dh; }));
    out.over = [];
    function put(w, under, what, cell, more) { out.over.push(Object.assign({ y: w.y, under: under, what: what, at: cell.ln ? P.S(P.flat(cell.ln)).x0 : 0, cell: cell }, more)); }
    for (i = 0; i < rows.length; i++) {
      var w = rows[i], under = w.y > names.y1 && !(names.tops || []).some(function (t) { return Math.abs(midY(t) - w.y) < 0.35 * hOf(t); });
      if (body.some(function (r) { return r.r === w; }) || (w.y > names.y0 - 0.5 * w.h && !under) || (under && w.cells.length > 8)) continue;
      var on = yield* onLine(P, w), has = on.words.filter(function (x) { return x.l.y1 - x.l.y0 + 1 > 0.6 * tall; });
      if (on.day) put(w, under, 'day', on.day);
      if (under && on.words.length > 1) {
        // (small ones too: a screen of tiles has its names a good deal smaller than its numbers)
        var named = on.words.map(function (x) { var h = headOf(x.t), m = midX(P.S(P.flat(x.l))), c = cols.find(function (c) { return m > c.a && m < c.z; }); return h.field ? { sure: h.off < 1, same: !!(c && c.head && c.head.field === h.field) } : null; }).filter(Boolean), other = named.filter(function (q) { return q.sure && !q.same; }).length;
        // (names again, but not the ones over the columns: they're a screen's numbers in rows of tiles, or something else
        // that's under the list)
        if (other > 1 && other >= 0.5 * on.words.length) {
          var above = body.filter(function (r) { return r.r.y < w.y; });
          if (above.length < 2) { out.why = 'grid'; return; }
          out.rows = above;
          break;
        }
        // (the same ones are over another run of shots)
        if (named.length > 1 && named.length >= 0.5 * on.words.length) continue;
      }
      has.forEach(function (x) {
        var day = dayAt(x);
        if (day.length && day[0].p > 0.5) put(w, under, 'day', cellOf(day, x.l));
        else if (x.club) put(w, under, 'club', x.club);
        // (whatever's where the clubs are is one, whether or not it can be read)
        else put(w, under, 'words', { v: x.t, t: x.t, p: x.p, alts: [], ln: x.l }, { sum: wordsOf(x, SUMS).other < 0.5, stray: !under && !/[A-Z]{2}/.test(x.t) });
      });
    }
  }
  // What a line of words says: { day: the day it gives, or null, words: the rest of it, a strip for each run of words that
  // are together, with the club it is (club), when it's one }.
  function* onLine(P, w) {
    var has = [], run = [], day = null, cells = w.cells, n = 0, k, on;
    function strip(list) { var j = list.length > 1 ? joined(list, P) : list; return j && j.length === 1 ? j[0] : null; }
    for (k = 0; k < cells.length; k++) if (!cells[k].o) { P.say(cells[k], true); if (++n % 4 === 0) yield 0; }
    if ((on = dayOf(cells)) && on.p > 0.5) { day = { v: on.v, t: on.t, p: on.p, alts: [], ln: cells[on.from].l }; cells = cells.filter(function (x, i) { return i < on.from || i > on.to; }); }
    for (k = 0; k <= cells.length; k++) {
      var x = cells[k], z = run[run.length - 1];
      if (run.length && (!x || x.b.x0 - z.b.x1 > 1.15 * Math.max(hOf(x.b), hOf(z.b)))) { on = run.length < 6 && strip(run) || run[0]; on.club = clubOn(run.slice(0, 5), strip); has.push(on); if (run.length > 1 && ++n % 4 === 0) yield 0; run = []; }
      if (x) run.push(x);
    }
    return { day: day, words: has.filter(function (x) { return x.t && x.o; }) };
  }

  // ----- What's kept of a picture -----
  function none() { return { t: '', p: 1, all: [], ln: null }; }
  // Once it's read, only what each place says and where that is are kept, so a list can be settled again each time he says
  // something without holding on to the picture. Where: in the pixels of the whole copy of it the page made. (frame: the
  // part of that this was, { x, y: where it starts, k: how much bigger, W, H: the whole copy's size })
  function keep(out, frame) {
    var P = out.P, k = out.k * frame.k;
    function box(l) { return l && { x0: l.x0 / k + frame.x, x1: l.x1 / k + frame.x, y0: l.y0 / k + frame.y, y1: l.y1 / k + frame.y, slope: l.slope || 0 }; }
    out.level = P.level;   // (a screenshot, not a camera's photo of a screen)
    out.part = !out.one && !out.cols.some(function (c) { return c.head && c.head.field === 'carry_yds'; });   // (its carry's off the side)
    out.like = P.level && !out.one ? { W: frame.W, H: frame.H, part: out.part, cols: out.cols.map(function (c) { var b = box({ x0: c.x0, x1: c.x1, y0: 0, y1: 0 }); return { x0: b.x0, x1: b.x1, head: c.head && c.head.field ? { field: c.head.field, name: c.head.name, unit: c.head.unit, off: c.head.off } : null }; }), tops: (out.over || []).filter(function (q) { return !q.under && q.cell.ln; }).map(function (q) { return box(q.cell.ln); }) } : null;
    out.rows = out.rows.map(function (r) {
      return { y: r.r.y / k, h: r.r.dh / k, sum: !!r.sum, cells: r.cells.map(function (c) { return { t: c.t, p: c.p, all: c.all, ln: box(c.ln) }; }), say: out.cols.map(function (c, i) { var x = r.say && r.say[i]; return x && x.t && x.l ? { t: x.t, p: x.p, all: x.all, ln: box(x.l), club: c.kind === 'club' || !c.kind ? wordsOf(x, clubWords()) : null } : null; }) };
    });
    out.over = (out.over || []).map(function (q) { return { y: q.y / k, under: q.under, what: q.what, at: q.at / k, sum: !!q.sum, stray: !!q.stray, cell: Object.assign({}, q.cell, { ln: box(q.cell.ln) }) }; });
    out.cols = out.cols.map(function (c) { return { kind: c.kind, head: c.head ? { field: c.head.field, name: c.head.name, unit: c.head.unit } : null }; });
    out.W = frame.W; out.H = frame.H;
    ['P', 'k', 'heads', 'names', 'closer'].forEach(function (q) { delete out[q]; });
    return out;
  }

  // ----- Several pictures of one list -----
  // The columns of two pictures matched up in order: { cols: both's together, a, b: where each one's are among them }, or
  // null when they aren't of the same list. A name lost in one of them comes from the other. (few: any one column is enough,
  // for a list that's been moved along sideways between the two, when its rows say it's the same one. back: b's own columns
  // are to the left of a's, where nothing they share says which way round they go)
  function meet(a, b, few, back) {
    var N = a.length, M = b.length, best = [], from = [], out = { cols: [], a: [], b: [] }, i, j, same = 0;
    function named(c) { return c.head && c.head.field ? c.head : null; }
    function like(p, q) {
      var x = named(p), y = named(q);
      if (!x || !y) return p.kind && q.kind && p.kind !== q.kind ? -9 : 0.5;
      return x.field !== y.field || (x.field === 'ignore' && x.name !== y.name) || (x.unit && y.unit && x.unit !== y.unit) ? -9 : 2;
    }
    for (i = 0; i <= N; i++) { best.push([]); from.push([]); for (j = 0; j <= M; j++) {
      if (!i || !j) { best[i][j] = -0.3 * (i + j); from[i][j] = i ? 1 : 2; continue; }
      var s = best[i - 1][j - 1] + like(a[i - 1], b[j - 1]), u = best[i - 1][j] - 0.3, v = best[i][j - 1] - 0.3;
      best[i][j] = Math.max(s, u, v); from[i][j] = best[i][j] === s ? 0 : u === v ? (back ? 1 : 2) : best[i][j] === u ? 1 : 2;
    } }
    var way = [];
    for (i = N, j = M; i > 0 || j > 0;) { var f = from[i][j]; way.push([f === 2 ? -1 : i - 1, f === 1 ? -1 : j - 1]); if (f !== 2) i--; if (f !== 1) j--; }
    way.reverse().forEach(function (w) {
      var p = a[w[0]], q = b[w[1]], h = p && named(p) || q && named(q) || (p || q).head;
      if (p && q && named(p) && named(q)) same++;
      if (p) out.a[w[0]] = out.cols.length;
      if (q) out.b[w[1]] = out.cols.length;
      out.cols.push({ kind: p && p.kind || q && q.kind || '', head: h ? { field: h.field, name: h.name, unit: h.unit || (p && q && named(p) && named(q) ? p.head.unit || q.head.unit : '') } : null });
    });
    var all = out.cols.map(function (c) { return c.head && c.head.field; }).filter(function (f) { return f && f !== 'ignore'; }), least = Math.min(a.filter(named).length, b.filter(named).length);
    return same > (few ? 0 : 1) && (few || same >= 0.6 * least) && new Set(all).size === all.length ? out : null;
  }
  // What a strip of words says, and how sure that is: the club, where it can be one.
  function saysOf(x) { var c = x.club, l = c && c.list[0]; return l && c.other < 0.5 ? { t: l.v, p: l.p * (1 - c.other), club: true } : { t: x.t, p: x.p }; }
  // How much two rows are the same shot: by the digits of the numbers they share. A number one isn't sure of says nothing.
  // Rows that can't be the same count against the ones round them, but no more than one odd one in a long run can bear.
  function alike(r, s) {
    var n = 0, clash = 0, digits = 0;
    if (r.of && s.of && r.of !== s.of) return -12;   // (what's over them says they're two clubs')
    for (var k = 0; k < r.nums.length; k++) {
      var a = r.nums[k], b = s.nums[k];
      if (a.t && b.t) { n++; if (a.t === b.t) digits += a.t.replace(/\D/g, '').length; else if (a.p >= SURE && b.p >= SURE) clash++; }
      // (another number of its own, another time or another club is another shot)
      if (!/^(?:nth|time|date|club)$/.test(r.kinds[k]) || !r.say[k] || !s.say[k]) continue;
      a = saysOf(r.say[k]); b = saysOf(s.say[k]);
      if (a.p < SURE || b.p < SURE) continue;
      if (a.t !== b.t) { if (r.kinds[k] !== 'club' || (a.club && b.club)) return -12; }
      else if (r.kinds[k] === 'nth') digits += 2;
    }
    return clash > (n > 5 ? 1 : 0) ? -12 : digits < 4 ? -6 : digits - 3 * clash;
  }
  // The shots two runs of rows share, as pairs in order, or null. A picture scrolled on from another starts among its
  // last ones, or the other way round, or it's all in the other: so at each end no more than one row is over on both
  // sides (one that the picture's edge spoilt).
  function shared(A, B) {
    var S = [], from = [], best = null, out = [], n = A.length, m = B.length, i, j;
    for (i = 0; i < n; i++) { S.push([]); from.push([]); for (j = 0; j < m; j++) {
      var s = i < 2 || j < 2 ? 0 : -Infinity, f = 0;
      if (i && j && S[i - 1][j - 1] > s) { s = S[i - 1][j - 1]; f = 1; }
      // (and one can be missing from the middle of either)
      if (i > 1 && j && S[i - 2][j - 1] - 8 > s) { s = S[i - 2][j - 1] - 8; f = 2; }
      if (i && j > 1 && S[i - 1][j - 2] - 8 > s) { s = S[i - 1][j - 2] - 8; f = 3; }
      S[i][j] = s > -Infinity ? s + alike(A[i], B[j]) : s; from[i][j] = f;
      if (S[i][j] >= 8 && (!best || S[i][j] > best.s) && Math.min(n - 1 - i, m - 1 - j) < 2) best = { s: S[i][j], i: i, j: j };
    } }
    if (!best) return null;
    for (i = best.i, j = best.j; ;) { out.push([i, j]); f = from[i][j]; if (!f) break; i -= f === 2 ? 2 : 1; j -= f === 3 ? 2 : 1; }
    return out.reverse();
  }
  // Two readings of one number, from two pictures of it: the surer one. When both are sure and they differ, neither is.
  function surer(a, b) {
    if (!a.ln || !b.ln) return a.ln ? a : b;
    var x = numberOf(a), y = numberOf(b);
    if (x.t === y.t || Math.min(x.p, y.p) < SURE) return x.p >= y.p ? a : b;
    return Object.assign({}, a, { p: 0.5, all: a.all.concat(b.all).map(function (q) { return Object.assign({}, q, { p: q.p / 2 }); }).sort(function (p, q) { return q.p - p.p; }) });
  }
  function clearer(a, b) { return !b || (a && saysOf(a).p >= saysOf(b).p) ? a : b; }
  // Whether column k of a screenshot has gone in under the one that stays put, with no edge there to tell by: another one,
  // before it was moved along, has the same rows' numbers whole, and these are only the ends of them ("42" and "05" of
  // "142" and "105"), but for a first digit that can have been cut through and look like another. There can be next to
  // nothing left (")" of a 0, "3" of an 8), when the shots' own numbers say they're the same rows, or no name's left either
  // and the other hasn't the same column as it is.
  function ends(o, k, q) {
    if (o === q || !o.level || !q.level || o.W !== q.W || o.H !== q.H || (o.cols[k].kind && o.cols[k].kind !== 'num')) return false;
    var f = o.cols[k].head && o.cols[k].head.field, own = [o, q].map(function (p) { return p.cols.findIndex(function (c) { return c.kind === 'nth'; }); });
    function digits(c, f) { return numberOf(c, f).t.replace(/[^\d.]/g, ''); }
    function same(r, s) { var a = own[0] < 0 || own[1] < 0 ? null : r.say[own[0]], b = a && s.say[own[1]]; return b ? a.p >= SURE && b.p >= SURE && a.t === b.t : Math.abs(r.y - s.y) < 0.3 * r.h; }
    var on = o.rows.map(function (r) { return !r.sum && q.rows.find(function (s) { return !s.sum && same(r, s); }) || null; });
    if (!f && q.cols.some(function (c, j) { var n = 0, all = 0; o.rows.forEach(function (r, i) { var a = on[i] && r.cells[k].t; if (a) { all++; if (a === on[i].cells[j].t) n++; } }); return n > 1 && n >= 0.5 * all; })) return false;
    return q.cols.some(function (c, j) {
      var g = c.head && c.head.field, n = 0, part = 0, not = 0, short = 0;
      if (c.kind !== 'num' || (f ? f !== g : !g)) return false;
      o.rows.forEach(function (r, i) {
        var x = r.cells[k], a = on[i] ? digits(x, g) : '', b = on[i] ? digits(on[i].cells[j], g) : '', bit = a.length < 2 && !/[A-Z]/.test(x.t) && (!f || (!!x.ln && own[0] >= 0 && own[1] >= 0 && a.length < b.length));
        if (!b || (!a && !bit)) return;
        n++;
        if (a.length < b.length) short++;
        if (a === b) return;
        if (bit || (a.length <= b.length && b.slice(-Math.max(1, a.length - 1)) === (a.length > 1 ? a.slice(1) : a))) part++; else not++;
      });
      return part >= Math.max(2, 0.5 * n) && not <= 0.2 * n && (n > 2 || short === n);
    });
  }
  // What a column is, by the name over it: 'club', 'time', 'date', 'nth', 'num', or '' when it says nothing of use.
  var KIND = { club: 'club', time: 'time', date: 'date', nth: 'nth' };
  function kindOf(h) { return !h || !h.field || h.field === 'ignore' ? '' : KIND[h.field] || 'num'; }
  // Two screenshots of the same place along a list have the same names over the same places. So when some names of their
  // numbers agree, and none that both have well doesn't, one that was misread or lost on this one is what the other has there.
  // → what was read, with its names put right.
  function agreed(o, all) {
    var own = o.like, heads = null;
    function same(a, b) { return a.field === b.field && (a.field !== 'ignore' || a.name === b.name); }
    if (own) all.forEach(function (q) {
      var l = q !== o && !heads && q.like, yes = 0, no = 0;
      if (!l || l.W !== own.W || l.H !== own.H || l.cols.length !== own.cols.length) return;
      l.cols.forEach(function (c, i) {
        var m = own.cols[i], a = m.head, b = c.head;
        if (Math.min(c.x1, m.x1) - Math.max(c.x0, m.x0) < 0.5 * Math.min(c.x1 - c.x0, m.x1 - m.x0)) no++;
        if (!a || !b) return;
        if (!same(a, b)) { if (a.off < 1 && b.off < 1) no++; } else if (CAN[a.field] || a.field === 'ignore') yes++;
      });
      if (yes < 2 || no) return;
      l = l.cols.map(function (c, i) { var a = own.cols[i].head, b = c.head; return b && (!a || (!same(a, b) && b.off < a.off)) ? b : null; });
      if (l.some(Boolean)) heads = l;
    });
    return heads ? Object.assign({}, o, { cols: o.cols.map(function (c, i) { var h = heads[i]; return h ? { kind: kindOf(h), head: { field: h.field, name: h.name, unit: h.unit } } : c; }) }) : o;
  }
  // The pictures' lists put together: one for each way of laying out the columns, each with its rows once, in order.
  // outs: what reader found in each picture (with its id, a number of its own). → [{ cols, rows: [{ key (the same whatever
  // is added later), y, run (nothing says what's between one run and the next), cells, say, raws (the rows it comes from) }],
  // over: the lines between them, tops: what's over each picture's list, pages: their ids, twice: how many shots are in more
  // than one of them, cut: rows cut off by a picture's edge that no other has whole, runs }]
  function join(outs) {
    var pages = outs.filter(function (o) { return o && o.ok && o.rows.length; }).map(function (o, i, all) { return { o: agreed(o, all), at: i, to: null }; });
    // (to: where each of a picture's columns is in its list, or null for one that's half hidden)
    pages.forEach(function (p) { var n = 0; p.to = p.o.cols.map(function (c, k) { return pages.some(function (q) { return ends(p.o, k, q.o); }) ? null : n++; }); });
    var side = moved(pages), lists = pages.map(function (p) { return { cols: p.o.cols.filter(function (c, k) { return p.to[k] != null; }), pages: [p] }; });
    function both(a, b, m) {
      function to(l, way) { return l.pages.map(function (p) { return { o: p.o, at: p.at, to: p.to.map(function (k) { return k == null ? null : way[k]; }) }; }); }
      return { cols: m.cols, pages: to(a, m.a).concat(to(b, m.b)).sort(function (p, q) { return p.at - q.at; }) };
    }
    // (whether a list goes on past that side of one of its pictures)
    function off(i, side) { return lists[i].pages.some(function (p) { return (p.o.lost || []).some(function (q) { return q.side === side; }); }); }
    [false, true].forEach(function (few) {
      for (var i = 0; i < lists.length; i++) for (var j = i + 1; j < lists.length; j++) {
        var m = meet(lists[i].cols, lists[j].cols, few, (off(i, -1) || off(j, 1)) && !off(i, 1) && !off(j, -1)), l = m && both(lists[i], lists[j], m), a = lists[i].pages.map(function (p) { return p.at; });
        if (!l || (few && !l.pages.some(function (p) { return a.indexOf(p.at) >= 0 && l.pages.some(function (q) { return a.indexOf(q.at) < 0 && (side[p.at][q.at] != null || shared(rowsOn(l, p).rows, rowsOn(l, q).rows)); }); }))) continue;
        lists.splice(j, 1); lists[i] = l;
        i = -1;
        break;
      }
    });
    return lists.map(function (l) { return stitch(l, side); });
  }
  // Pictures of the same rows with other columns, the list moved along sideways between them until not a number's in both.
  // Then it takes the shots' own numbers (or their times) to be the same all the way down, the same thing said over them, and
  // no other picture it could be just as well. → for each, by the other's number: how many rows further down its first is.
  function moved(pages) {
    var see = pages.map(function (p) {
      var o = p.o, k = o.cols.findIndex(function (c) { return c.kind === 'nth'; }), rows = o.rows.filter(function (r) { return !r.sum; }), by = {};
      if (k < 0) k = o.cols.findIndex(function (c) { return c.kind === 'time'; });
      o.cols.forEach(function (c, i) { if (p.to[i] != null && c.kind === 'num' && c.head.field !== 'ignore') by[c.head.field] = i; });
      return { by: by, over: ['club', 'day'].map(function (w) { return overOf(o, w); }), nums: rows.map(function (r) { return r.cells.map(function (c, i) { return o.cols[i].kind === 'num' ? numberOf(c) : null; }); }), id: !o.level || k < 0 ? null : rows.map(function (r) { var x = r.say[k]; return x && x.p >= SURE ? x.t : ''; }) };
    });
    function common(a, b) { return Object.keys(a.by).filter(function (f) { return b.by[f] != null; }); }
    // (how far apart their rows are: row i of the one is row i + the answer of the other)
    function apart(a, b) {
      var ways = [], n = a.id.length, m = b.id.length;
      for (var d = 1 - n; d < m; d++) {
        var same = 0, not = 0, all = 0;
        for (var i = Math.max(0, -d); i < n && i + d < m; i++) { all++; if (a.id[i] && b.id[i + d]) { if (a.id[i] === b.id[i + d]) same++; else not++; } }
        if (!not && same >= Math.min(2, n, m) && same >= 0.7 * all) ways.push(d);
      }
      return ways.length === 1 ? ways[0] : null;
    }
    var out = pages.map(function () { return {}; });
    see.forEach(function (a, i) { see.forEach(function (b, j) {
      if (i === j || !a.id || !b.id || a.over.some(function (t, w) { return t !== b.over[w]; }) || common(a, b).length) return;
      var d = apart(a, b);
      if (d != null) out[i][j] = d;
    }); });
    // (another day's list of the same club has the same numbers down its side: with two it could be, it's neither)
    function other(i, q, j) { var d = out[i][j] - out[i][q]; return common(see[q], see[j]).some(function (f) { return see[q].nums.some(function (r, n) { var s = see[j].nums[n + d], x = r[see[q].by[f]], y = s && s[see[j].by[f]]; return x && y && x.t && y.t && x.p >= SURE && y.p >= SURE && x.t !== y.t; }); }); }
    var bad = [];
    out.forEach(function (l, i) { var on = Object.keys(l); on.forEach(function (j) { on.forEach(function (q) { if (q !== j && other(i, q, j)) bad.push([i, j], [i, q]); }); }); });
    bad.forEach(function (p) { delete out[p[0]][p[1]]; delete out[p[1]][p[0]]; });
    return out;
  }
  // What's said over the whole of a picture's list, when it's one thing: its club, or its day.
  function overOf(o, what) { var l = new Set(o.over.filter(function (q) { return !q.under && q.what === what && q.cell.p >= SURE; }).map(function (q) { return q.cell.t; })); return l.size === 1 ? l.values().next().value : ''; }
  // The rows of a list on one of its pictures: { n: which, rows: the shots, marks: the averages, and the lines between them }.
  function rowsOn(l, p) {
    var from = [], o = p.o, n = p.at, run = { n: n, rows: [], marks: [] }, kinds = l.cols.map(function (c) { return c.kind; }), top = overOf(o, 'club');
    // (the same words at the same height in another picture of the same screen are a bar that stays put, not part of the list)
    function fixed(q) { return q.what === 'words' && !!q.cell.ln && l.pages.some(function (p) { return p.o !== o && p.o.W === o.W && p.o.H === o.H && p.o.over.some(function (u) { return u.what === 'words' && u.cell.t === q.cell.t && u.cell.ln && Math.abs(midY(u.cell.ln) - midY(q.cell.ln)) < 0.3 * hOf(q.cell.ln) && Math.abs(midX(u.cell.ln) - midX(q.cell.ln)) < hOf(q.cell.ln); }); }); }
    p.to.forEach(function (K, k) { if (K != null) from[K] = k; });
    o.rows.forEach(function (r, i) {
      var before = o.rows[i - 1], row = { key: o.id + '-' + i, pg: [n], kinds: kinds, raws: [{ r: r, from: from, n: n, i: run.rows.length }], up: before ? (r.y - before.y) / r.h : 0 };
      row.cells = l.cols.map(function (c, K) { return Object.assign({ pg: o.id }, from[K] == null ? none() : r.cells[from[K]]); });
      row.say = l.cols.map(function (c, K) { var x = from[K] == null ? null : r.say[from[K]]; return x ? Object.assign({ pg: o.id }, x) : null; });
      row.nums = numbersIn(row);
      var line = o.over.filter(function (q) { return q.under && q.what === 'club' && q.y < r.y; }).pop();
      row.of = line ? (line.cell.p >= SURE ? line.cell.t : '') : top;
      if (r.sum) run.marks.push({ at: run.rows.length, n: n, y: r.y, row: row }); else run.rows.push(row);
    });
    o.over.forEach(function (q) {
      var at = 0;
      if (!q.under || fixed(q)) return;
      o.rows.forEach(function (r) { if (!r.sum && r.y < q.y) at++; });
      run.marks.push({ at: at, n: n, y: q.y, line: q });
    });
    return run;
  }
  // The rows two runs share when there's not a number in both, by the pictures they come from (side: moved's), or null.
  function aside(A, B, side) {
    var at = {}, out = [];
    B.rows.forEach(function (r, j) { r.raws.forEach(function (w) { at[w.n + ':' + w.i] = j; }); });
    A.rows.forEach(function (r, i) {
      var j = null;
      r.raws.forEach(function (w) { Object.keys(side[w.n]).forEach(function (m) { var q = at[m + ':' + (w.i + side[w.n][m])]; if (j == null && q != null) j = q; }); });
      if (j != null && (!out.length || j > out[out.length - 1][1])) out.push([i, j]);
    });
    return out.length ? out : null;
  }
  function stitch(l, side) {
    var runs = [], tops = [];
    l.pages.forEach(function (p) {
      var run = rowsOn(l, p);
      p.o.over.forEach(function (q) { if (!q.under && !q.stray) tops.push({ n: p.at, raw: q }); });
      if (!run.rows.length) return;
      // (a new picture can be the missing piece between two others)
      for (var again = true; again;) again = runs.some(function (other, i) {
        var pairs = shared(other.rows, run.rows) || aside(other, run, side);
        if (!pairs) return false;
        run = merged(other, run, pairs);
        runs.splice(i, 1);
        return true;
      });
      runs.push(run);
    });
    runs.sort(function (a, b) { return a.n - b.n; });
    // (a row's place is a number that goes up by one, and the lines and the averages between two rows go between them)
    var rows = [], over = [], at = 0;
    inTurn(runs).forEach(function (run, i) {
      var marks = pick(run.marks);
      function between(k) { marks.filter(function (m) { return m.at === k; }).forEach(function (m, q, all) { var y = at + (q + 1) / (all.length + 1); if (m.row) rows.push(Object.assign(m.row, { y: y, run: i, sum: true })); else over.push({ y: y, run: i, what: m.line.what, at: m.line.at, sum: m.line.sum, raw: m.line }); }); }
      run.rows.forEach(function (r, k) { between(k); at++; rows.push(Object.assign(r, { y: at, run: i, sum: false })); });
      between(run.rows.length);
      at++;
    });
    // rows cut off by an edge, but for the ones another picture has whole
    var cut = 0;
    l.pages.forEach(function (p) {
      var own = rows.filter(function (r) { return !r.sum && r.pg.indexOf(p.at) >= 0; }), all = rows.filter(function (r) { return !r.sum; }), a = all.indexOf(own[0]), z = all.indexOf(own[own.length - 1]);
      if (p.o.cut && p.o.cut.top && (a <= 0 || all[a].run !== all[a - 1].run)) cut++;
      if (p.o.cut && p.o.cut.foot && (z < 0 || z === all.length - 1 || all[z + 1].run !== all[z].run)) cut++;
    });
    // and columns half off the side, but for the ones another picture has whole
    var lost = [];
    l.pages.forEach(function (p) { var to = p.to.filter(function (K) { return K != null; }); (p.o.lost || []).forEach(function (q) {
      var whole = q.field ? l.cols.some(function (c) { return c.head && c.head.field === q.field; }) : q.side > 0 ? Math.max.apply(null, to) < l.cols.length - 1 : to.some(function (K, k) { return k && K > to[k - 1] + 1; }) || Math.min.apply(null, to) > 0;
      if (!whole) lost.push({ pg: p.o.id, side: q.side, name: q.field ? q.name : '' });
    }); });
    return { cols: l.cols, rows: rows, over: over, tops: tops, pages: l.pages.map(function (p) { return p.o.id; }), one: l.pages.every(function (p) { return p.o.one; }), twice: rows.filter(function (r) { return !r.sum && r.pg.length > 1; }).length, cut: cut, lost: lost, runs: runs.length };
  }
  function numbersIn(r) { return r.cells.map(function (c, k) { return r.kinds[k] === 'num' ? numberOf(c) : { t: '', p: 1 }; }); }
  // Two runs that share some rows, as one.
  function merged(A, B, pairs) {
    var a = [], b = [], rows = [], i = 0, j = 0, first = pairs[0], last = pairs[pairs.length - 1];
    function one(r, of, k) { of[k] = rows.length; rows.push(r); }
    // (what's over on both sides at an end is one row, spoilt in one of them by its picture's edge)
    function sure(r) { return r.nums.reduce(function (t, q) { return t + (q.t ? q.p : 0); }, 0); }
    if (first[0] > first[1] || (first[0] === first[1] && (!first[0] || sure(A.rows[0]) >= sure(B.rows[0])))) j = first[1]; else i = first[0];
    pairs.forEach(function (p) {
      while (i < p[0]) { one(A.rows[i], a, i); i++; }
      while (j < p[1]) { one(B.rows[j], b, j); j++; }
      a[i] = b[j] = rows.length;
      var x = A.rows[i++], y = B.rows[j++], q = A.n <= B.n ? x : y;
      q = { key: q.key, pg: x.pg.concat(y.pg), of: x.of || y.of, kinds: x.kinds, raws: x.raws.concat(y.raws), up: x.up || y.up, cells: x.cells.map(function (c, k) { return surer(c, y.cells[k]); }), say: x.say.map(function (c, k) { return clearer(c, y.say[k]); }) };
      q.nums = numbersIn(q);
      rows.push(q);
    });
    var ea = A.rows.length - i, eb = B.rows.length - j;
    if (ea > eb || (ea === eb && (!ea || sure(A.rows[i]) >= sure(B.rows[j])))) while (i < A.rows.length) { one(A.rows[i], a, i); i++; }
    else while (j < B.rows.length) { one(B.rows[j], b, j); j++; }
    // where a run's lines go among the rows of both. (What's past its first row or its last can be what's left of the next
    // one, cut through by the picture's edge: where the other run has those two rows, it shows what's between them.)
    function moved(run, to, other) {
      var from = 0, end = run.rows.length - 1;
      while (from < end && to[from] == null) from++;
      while (end > 0 && to[end] == null) end--;
      return run.marks.map(function (m) { return Object.assign({}, m, { at: (to[clamp(m.at, from, end)] || 0) + (m.at > end ? 1 : 0), out: (m.at <= from || m.at > end) && !(m.line && m.line.said) }); }).filter(function (m) { return !m.out || !other.some(function (r, k) { return r === m.at - 1 && other[k + 1] === m.at; }); });
    }
    return { n: Math.min(A.n, B.n), rows: rows, marks: moved(A, a, b).concat(moved(B, b, a)) };
  }
  // The lines between the same two rows in two pictures are the same lines: they're taken from the one that has them clearest.
  function pick(marks) {
    var by = {};
    marks.forEach(function (m) { (by[m.at] = by[m.at] || []).push(m); });
    return [].concat.apply([], Object.keys(by).map(function (at) {
      var score = {};
      by[at].forEach(function (m) { score[m.n] = (score[m.n] || 0) + (m.row ? 0.5 : m.line.said ? 9 : m.line.what === 'words' ? 0.4 * m.line.cell.p : 1 + m.line.cell.p); });
      var best = Object.keys(score).sort(function (a, b) { return score[b] - score[a] || a - b; })[0];
      return by[at].filter(function (m) { return String(m.n) === best; }).sort(function (a, b) { return a.y - b.y; });
    }));
  }
  // Runs with no shot in common go by the shots' own numbers or their times, when they have them; or else as they came.
  // (An app can number each club's shots from 1, so its runs are put in turn by themselves, where the first of them is.)
  function inTurn(runs) {
    var all = byNumber(runs), by = [];
    if (all) return all;
    runs.forEach(function (run) {
      var of = run.rows[0].of, g = of && run.rows.every(function (r) { return r.of === of; }) && by.find(function (q) { return q.of === of; });
      if (g) g.runs.push(run); else by.push({ of: of, runs: [run] });
    });
    return [].concat.apply([], by.map(function (g) { return byNumber(g.runs) || g.runs; }));
  }
  function byNumber(runs) {
    if (runs.length < 2) return runs;
    var way = 0, own = null;
    [function (t) { var m = /^\D{0,4}?(\d{1,4})\.?$/.exec(t); return m ? +m[1] : null; }, function (t) { return timeIn(t) ? mins(timeIn(t)) : null; }].some(function (num, w) {
      var at = runs.map(function (run) {
        var v = run.rows.map(function (r) { for (var k = 0; k < r.say.length; k++) if (r.say[k] && r.say[k].p >= SURE && r.kinds[k] === (w ? 'time' : 'nth')) { var n = num(r.say[k].t); if (n != null) return n; } return null; }).filter(function (n) { return n != null; });
        for (var i = 1; i < v.length; i++) way += Math.sign(v[i] - v[i - 1]);
        return v.length ? { a: Math.min.apply(null, v), m: middle(v), z: Math.max.apply(null, v) } : null;
      }), up = at.every(Boolean) ? at.slice().sort(function (p, q) { return p.a - q.a; }) : null;
      if (up && (w ? new Set(at.map(function (q) { return q.m; })).size === at.length : up.every(function (q, i) { return !i || up[i - 1].z < q.a; }))) own = at.map(function (q) { return q.m; });
      return !!own;
    });
    return own ? runs.map(function (r, i) { return i; }).sort(function (a, b) { return (way < 0 ? -1 : 1) * (own[a] - own[b]); }).map(function (i) { return runs[i]; }) : null;
  }

  // ----- The list, settled -----
  function blank() { return { v: '', t: '', p: 1, alts: [], ln: null, ok: true, why: '' }; }
  // A number as the file reader takes it ("12.3 L"), with what else it could be. field: what it's a number of, where that's
  // known: one that's never to a side has no L or R after it, only a unit that looks like one.
  function numberOf(c, field) {
    if (!c.t && !c.ln) return blank();
    if (/^(?:[-.]{1,4}|N\.?\/?A\.?)$/.test(c.t)) return Object.assign(blank(), { ln: c.ln, p: c.p });
    var of = Math.max(0.6, c.all.reduce(function (n, a) { return n + a.p; }, 0)), l = LIVE.valuesOf(c.all, 1).map(function (v) { var th = v.dec === 3, t = (v.minus ? '-' : '') + (th ? (v.v * 1000).toFixed(0) : v.v.toFixed(v.dec)) + (v.dir ? ' ' + v.dir : ''); return { v: t, t: t, p: v.p, dec: th ? 0 : v.dec, unit: v.unit }; });
    if (CAN[field] && !CAN[field][2]) l = l.reduce(function (all, v) { var t = v.t.replace(/ [LR]$/, ''), q = all.find(function (a) { return a.t === t; }); if (!q) all.push(Object.assign(v, { v: t, t: t })); else { q.p += v.p; q.unit = q.unit || v.unit; } return all; }, []).map(function (v) { v.p = Math.min(1, v.p / of); return v; }).sort(function (a, b) { return b.p - a.p; });
    return Object.assign(cellOf(l, c.ln), l.length ? { dec: l[0].dec, unit: l[0].unit } : {});
  }
  // What he's said a cell is, over whatever was read there. at: the rows or lines of the pictures it comes from, where his
  // answer is kept, so it's still there when another picture is added.
  function told(q, at) {
    var hit = at.map(function (a) { return a.on.said && a.on.said[a.k]; }).filter(Boolean)[0];
    q.at = at;
    if (hit) Object.assign(q, { alts: [{ v: q.v, t: q.t, p: q.p }].concat(q.alts).filter(function (a) { return a.t && a.t !== hit.t; }), v: hit.t, t: hit.t, was: q.t, p: 1, dec: (/\.(\d+)/.exec(hit.t) || ['', ''])[1].length, ok: true, why: '', mine: true, asked: hit.why });
    return q;
  }
  // He says what a cell is ('' when there's nothing there), or takes it back (null).
  function tell(q, t) { q.at.forEach(function (a) { var s = a.on.said || (a.on.said = {}); if (t == null) delete s[a.k]; else s[a.k] = { t: t, why: q.asked || q.why || 'own' }; }); }
  // He's looked at a row whose numbers don't go together, and they're what the picture says.
  function pass(row, yes) { row.raws.forEach(function (w) { w.r.fine = yes; }); }
  function common(list) { var n = {}, best = ''; list.forEach(function (v) { n[v] = (n[v] || 0) + 1; if (!best || n[v] > n[best]) best = String(v); }); return { v: best, n: n[best] || 0 }; }
  function cap(t) { return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; }
  // Clubs hardly anybody carries, so a reading that says one needs to be that much clearer (a PW can look like a 6W).
  var RARE = { '2 wood': 0.02, '4 wood': 0.3, '6 wood': 0.02, '8 wood': 0.01, '9 wood': 0.1, '1 iron': 0.03, '2 iron': 0.3, '1 hybrid': 0.03, '7 hybrid': 0.3, '8 hybrid': 0.05, '9 hybrid': 0.03, Putter: 0.1 };
  // How a club launches a ball, for telling an SW from a 5W.
  function clubKey(v) { var m = /^(\d\d)°$/.exec(v); return m ? (+m[1] < 49 ? 'PW' : +m[1] < 54 ? 'GW' : +m[1] < 58 ? 'SW' : 'LW') : C.normClub(v); }
  function mins(t) { var v = C.normTime(t); return v ? +v.slice(0, 2) * 60 + +v.slice(3, 5) : 0; }
  // What one of join's lists comes to: { cols: [{ raw (its name, for the file reader), kind, what: it has numbers and there's
  // no telling of what (its name couldn't be read, or isn't one the tracker knows) }], rows: [{ key, y, run, sum,
  // club, day, fine, cells: one for each column }], words (over the list), newest (it starts with the last one hit), and
  // join's pages, one, twice and cut }. A cell is { t: what it says, p: how likely that is, ok: sure enough to go by, why it
  // isn't, alts: what else it could be, ln: where it is, in which picture (pg), mine: he's said, was: over what }. A club or a day on a line
  // over some rows is one cell they share. known: { club: true } for the ones he has.
  function settle(j, known) {
    var list = { cols: [], rows: j.rows.map(function (r) { return { key: r.key, y: r.y, run: r.run, sum: r.sum, up: r.up, pg: r.pg, raws: r.raws, fine: r.raws.some(function (w) { return w.r.fine; }), club: null, day: null, cells: [] }; }), words: [], newest: false, one: j.one, pages: j.pages, twice: j.twice, cut: j.cut, lost: j.lost }, used = {}, pagesOf = {};
    j.rows.forEach(function (r) { var on = pagesOf[r.run] || (pagesOf[r.run] = new Set()); r.pg.forEach(function (n) { on.add(n); }); });
    var shots = list.rows.filter(function (r) { return !r.sum; }), over = j.over;
    function call(raw) { var n = raw, i = 2; while (used[n]) n = raw + ' ' + i++; used[n] = true; return n; }
    j.cols.forEach(function (c, k) {
      list.cols.push({ kind: c.kind, raw: '' });
      j.rows.forEach(function (r, i) {
        var x = r.say[k], q;
        if (c.kind === 'num' || !c.kind) q = numberOf(r.cells[k], c.head && c.head.field);
        else if (!x) q = blank();
        else if (c.kind === 'club') q = cellOf(x.club.list.concat({ v: x.t, t: x.t, p: x.club.other }).sort(function (a, b) { return b.p - a.p; }), x.ln);
        else q = cellOf(readings(x, c.kind === 'time' ? function (t) { return timeIn(t, true); } : c.kind === 'date' ? dayIn : function (t) { var m = /^\D{0,4}?(\d{1,4})\.?$/.exec(t); return m ? m[1] : ''; }), x.ln);
        q.pg = (c.kind === 'num' || !c.kind || !x ? r.cells[k] : x).pg;
        q.ok = !q.ln || q.p >= SURE; q.why = q.ok ? '' : 'unclear';
        list.rows[i].cells.push(told(q, r.raws.filter(function (w) { return w.from[k] != null; }).map(function (w) { return { on: w.r, k: w.from[k] }; })));
      });
    });
    means();
    j.cols.forEach(function (c, k) {
      var col = list.cols[k], own = shots.map(function (r) { return r.cells[k]; });
      if (c.kind === 'num') places(own);
      if (c.kind === 'time') times(col, k);
      if (c.kind === 'date') { var d = common(own.filter(function (q) { return q.t && q.ok; }).map(function (q) { return q.t; })); own.forEach(function (q) { if (!q.ok) Object.assign(q, { t: d.v, ok: true }); }); }
      if (c.kind === 'nth') order(k);
      var unit = c.head && c.head.unit || (c.kind === 'num' ? common(own.filter(function (q) { return q.unit; }).map(function (q) { return q.unit; })) : { v: '', n: 0 });
      if (unit.v != null) unit = unit.n > 0.3 * own.length ? unit.v : '';
      col.what = !c.kind && !(c.head && c.head.field) && own.filter(function (q) { return /\d/.test(q.t); }).length >= 0.5 * own.length;
      col.raw = call(c.kind && !(c.head && c.head.field) ? { club: 'Club', time: 'Time', nth: 'Shot' }[c.kind] || 'Column ' + (k + 1) : c.head && c.head.name ? cap(c.head.name) + (unit ? ' (' + unit + ')' : '') : 'Column ' + (k + 1));
    });
    extras();
    clubs();
    short();
    days();
    list.newest = newest();
    return list;

    // the shots a run at a time, what: given what each has
    function eachRun(of, what) { var run = []; shots.forEach(function (r) { if (run.length && run[0].run !== r.run) { what(run.map(of)); run = []; } run.push(r); }); if (run.length) what(run.map(of)); }
    // where one run of shots stops and the next starts
    function cut(i) { var a = list.rows[i - 1], b = list.rows[i]; return !a || !b || a.sum || b.sum || a.run !== b.run || over.some(function (q) { return q.y > a.y && q.y < b.y; }); }
    // A row with nothing where the others have their number, their time or their club isn't one of the shots, when it's at
    // the end of a run, or when the numbers go on past it as if it weren't there.
    function extras() {
      if (shots.length > 2) list.cols.forEach(function (c, k) {
        if (!/^(?:nth|time|club)$/.test(c.kind)) return;
        var none = shots.filter(function (r) { return !r.cells[k].t && !r.cells[k].ln; });
        if (!none.length || none.length > 0.34 * shots.length) return;
        none.forEach(function (r) {
          var i = list.rows.indexOf(r), a = i - 1, b = i + 1, two = c.kind === 'nth';
          while (two && a >= 0 && !list.rows[a].cells[k].t) a--;
          while (two && b < list.rows.length && !list.rows[b].cells[k].t) b++;
          if (two && a >= 0 && b < list.rows.length ? Math.abs(list.rows[a].cells[k].t - list.rows[b].cells[k].t) === 1 : cut(i) || cut(i + 1)) r.sum = true;
        });
      });
      shots = list.rows.filter(function (r) { return !r.sum; });
    }
    // A row at the end of a run whose numbers are the averages of that run (or of the whole list) is one of averages,
    // whatever it says it is. An ordinary shot can come close, so it takes more than luck would do: each column that
    // agrees counts for as much as it was unlikely to.
    function means() {
      var cols = j.cols.map(function (c, k) { return c.kind === 'num' ? k : -1; }).filter(function (k) { return k >= 0; }), num = list.rows.map(function (r) { return cols.map(function (k) { var q = r.cells[k], m = /^(-?[\d.]+)(?: ([LR]))?$/.exec(q.t); return m && q.p > 0.5 ? { v: m[1] * (m[2] === 'L' ? -1 : 1), dec: q.dec } : null; }); });
      var own = j.cols.map(function (c, k) { return c.kind === 'nth' || c.kind === 'time' ? k : -1; }).filter(function (k) { return k >= 0; });
      list.rows.forEach(function (r, i) {
        if (r.sum || !(cut(i) || cut(i + 1)) || own.some(function (k) { return r.cells[k].t; })) return;
        [[-1, true], [-1, false], [1, true], [1, false]].some(function (w) {
          var of = [], n = 0, same = 0, luck = 0;
          for (var j = i + w[0]; j >= 0 && j < num.length; j += w[0]) { if (!list.rows[j].sum) of.push(num[j]); if (w[1] && of.length && cut(w[0] < 0 ? j : j + 1)) break; }
          if (of.length < 2) return false;
          cols.forEach(function (k, c) {
            var q = num[i][c], v = of.map(function (o) { return o[c]; }).filter(Boolean).map(function (o) { return o.v; }), a = 0, b = 0, s = 0;
            if (!q || v.length < 2 || v.length < 0.8 * of.length) return;
            v.forEach(function (x) { a += x; b += Math.abs(x); });
            a /= v.length; b /= v.length;
            v.forEach(function (x) { s += (x - a) * (x - a); });
            // (how often a shot's own number would be as near as that: it's likeliest to be near the middle)
            var one = Math.pow(10, -q.dec), chance = Math.min(1, 0.7 * one / Math.sqrt(s / (v.length - 1) + 1e-9));
            n++;
            if (Math.min(Math.abs(q.v - a), Math.abs(Math.abs(q.v) - b)) < 0.85 * one) { same++; luck -= Math.log(chance); }
          });
          return (r.sum = n > 2 && same >= 0.75 * n && luck > 12);
        });
      });
      shots = list.rows.filter(function (r) { return !r.sum; });
    }
    // a column that always has so many decimals, but once: a point it didn't see, or one that isn't there
    function places(cells) {
      var on = cells.filter(function (q) { return q.t && q.ok; }), u = common(on.map(function (q) { return q.dec; })), odd = on.filter(function (q) { return String(q.dec) !== u.v && !q.mine; });
      if (on.length < 5 || odd.length > Math.max(1, 0.05 * on.length)) return;
      odd.forEach(function (q) {
        var m = /^(-?)([\d.]+)(.*)$/.exec(q.t), n = m[2].replace('.', ''), d = +u.v, t = d && n.length > d ? m[1] + n.slice(0, -d) + '.' + n.slice(-d) + m[3] : !d ? m[1] + n + m[3] : '';
        q.ok = false; q.why = 'places';
        if (t && !q.alts.some(function (a) { return a.t === t; })) q.alts.unshift({ v: t, t: t, p: 0.3 });
      });
    }
    function times(col, k) {
      var on = shots.map(function (r) { return r.cells[k]; }), sure = on.filter(function (q) { return q.t && q.p >= SURE; }), up = 0, down = 0;
      // (a clock with no AM or PM could mean either, and one that isn't a clock isn't a time)
      if (sure.length < 0.5 * on.length || sure.some(function (q) { return !/M$/.test(q.t) && mins(q.t) < 360; })) { on.forEach(function (q) { Object.assign(q, blank()); }); return; }
      eachRun(function (r) { return r.cells[k]; }, function (run) { run = run.filter(function (q) { return sure.indexOf(q) >= 0; }); for (var i = 1; i < run.length; i++) { var d = mins(run[i].t) - mins(run[i - 1].t); if (d > 0) up++; else if (d < 0) down++; } });
      col.way = up > 3 * down ? 1 : down > 3 * up ? -1 : 0;
      together(k, function (v) { var m = mins(v); return !v ? 0.01 : m >= 360 && m < 1320 ? 1 : 0.05; }, function (a, b) { var m = (mins(b) - mins(a)) * (col.way || 1); return !col.way ? 1 : m < 0 ? 1e-4 : 1 / (1 + Math.pow(m / 15, 2)); });
      // (one that isn't between the ones before it and after it was misread, and "1:06" between 11:05 and 11:07 has lost a 1)
      if (col.way) eachRun(function (r) { return r.cells[k]; }, function (run) { run.forEach(function (q, i) {
        var a = null, b = null, n;
        for (n = i - 1; n >= 0 && !a; n--) if (sure.indexOf(run[n]) >= 0) a = run[n];
        for (n = i + 1; n < run.length && !b; n++) if (sure.indexOf(run[n]) >= 0) b = run[n];
        if (q.mine || !q.ln || !(a || b)) return;
        var from = mins((col.way > 0 ? a || b : b || a).t), to = mins((col.way > 0 ? b || a : a || b).t), v = q.t ? mins(q.t) : -1, of = (a || b).t, fits = [];
        if (!(col.way > 0 ? a : b)) from -= 10;
        if (!(col.way > 0 ? b : a)) to += 10;
        if (from > to || to - from > 60) return;
        if (v >= from - (a && b ? 0 : 50) && v <= to + (a && b ? 0 : 50)) { if (!q.ok && q.p > 0.6 && a && b && to - from < 4) Object.assign(q, { ok: true, why: '' }); return; }
        for (n = from; n <= to; n++) { var h = Math.floor(n / 60), t = String(/M$/.test(of) ? (h + 11) % 12 + 1 : h).padStart(/^0\d:/.test(of) ? 2 : 1, '0') + ':' + String(n % 60).padStart(2, '0') + (/M$/.test(of) ? (h < 12 ? ' AM' : ' PM') : ''); if ([q].concat(q.alts).some(function (x) { return x.t && apart(x.t, t, 1) <= 1; })) fits.push({ v: t, t: t, p: 0.5 }); }
        Object.assign(q, fits.length === 1 && a && b ? { v: fits[0].v, t: fits[0].t, p: SURE, ok: true, why: '' } : { p: Math.min(q.p, 0.5), ok: false, why: 'unclear', alts: fits.concat(q.alts).slice(0, 5) });
      }); });
    }
    // the readings of a column's cells (or of one that isn't in a column), weighed against the ones above and under them
    function together(k, odds, link) { if (k.at) one([k]); else eachRun(function (r) { return r.cells[k]; }, one); function one(cells) {
      var rows = cells.filter(function (q) { return q.ln; }).map(function (q) { return { q: q, cells: [Object.assign({}, q, { mine: !!q.mine })] }; });
      rows.forEach(function (r) { r.was = {}; [r.q].concat(r.q.mine ? [] : r.q.alts).forEach(function (a) { r.was[a.v] = a.p; }); });
      PHOTO.settleDown(rows, 0, function (v, r) { return odds(v, r.q); }, link);
      // (readings can back each other up, but one of the ones that say the same has to have been clear by itself)
      rows.forEach(function (r, i) {
        var c = r.cells[0], v = c.v, ok = c.p >= SURE, a = i, b = i;
        while (a > 0 && rows[a - 1].cells[0].v === v) a--;
        while (b < rows.length - 1 && rows[b + 1].cells[0].v === v) b++;
        if (!(r.was[v] > 0.3) && !rows.slice(a, b + 1).some(function (q) { return q.was[v] >= SURE; })) ok = false;
        r.to = { v: v, t: v, p: ok ? c.p : Math.min(c.p, 0.6), alts: c.alts.map(function (a) { return { v: a.v, t: a.v, p: a.p }; }), ok: ok, why: ok ? '' : 'unclear' };
      });
      rows.forEach(function (r) { if (!r.q.mine) Object.assign(r.q, r.to); });
    } }
    // the shots' own numbers go up or down by one, so most of them say what the rest are; if they don't, they're no use
    function order(k) {
      var fine = true;
      eachRun(function (r) { return r.cells[k]; }, function (cells) {
        var best = null;
        [1, -1].forEach(function (d) { var a = common(cells.map(function (q, i) { return q.t ? +q.t - d * i : ''; }).filter(function (v) { return v !== ''; })); if (!best || a.n > best.n) best = { d: d, a: +a.v, n: a.n }; });
        if (cells.length > 1 && best && best.n > 0.6 * cells.length && cells.every(function (q, i) { return best.a + best.d * i > 0; })) cells.forEach(function (q, i) { Object.assign(q, { t: String(best.a + best.d * i), ok: true, why: '' }); });
        else if (cells.some(function (q) { return !q.ok || !q.t; })) fine = false;
      });
      if (!fine) shots.forEach(function (r) { Object.assign(r.cells[k], blank()); });
    }
    // what's over a row's own picture, when it says one thing (or over the pictures it runs on from): the raw line that says
    // it clearest, of all the ones over that run (all: them all, so what he says goes for each of them), or null
    function topOf(r, what) {
      var run = pagesOf[r.run];
      function says(q) { return told(Object.assign({}, q.raw.cell), [{ on: q.raw, k: 'cell' }]).t; }
      function of(on) {
        var l = j.tops.filter(function (q) { return q.raw.what === what && on(q.n) && (what === 'club' || q.raw.cell.p >= SURE); }), t = l.length && says(l[0]);
        if (!l.length || l.some(function (q) { return says(q) !== t; })) return null;
        l = j.tops.filter(function (q) { return q.raw.what === what && run.has(q.n) && says(q) === t; }).sort(function (a, b) { return b.raw.cell.p - a.raw.cell.p; });
        return { raw: l[0].raw, all: l.map(function (q) { return { on: q.raw, k: 'cell' }; }) };
      }
      return of(function (n) { return r.pg.indexOf(n) >= 0; }) || (j.tops.some(function (q) { return q.raw.what === what && r.pg.indexOf(q.n) >= 0; }) ? null : of(function (n) { return run.has(n); }));
    }
    function clubs() {
      var k = list.cols.findIndex(function (c) { return c.kind === 'club'; }), at = j.cols.findIndex(function (c) { return c.kind === 'num' && c.head.field === 'launch_deg'; }), by = new Map();
      function odds(v, q) {
        var c = clubKey(v), rows = by.get(q) || [], has = known && Object.keys(known).length > 0, w = c && has && known[c] ? 1 : (c && has ? 0.1 : 1) * (RARE[v] || (/^\d\d°$/.test(v) && !/^(?:46|48|5[02468]|60)/.test(v) ? 0.1 : 1));
        if (!c || at < 0) return w;
        var u = PHOTO.launchOf(c), l = middle(rows.map(function (r) { return r.cells[at]; }).filter(function (x) { return x.ok && x.t; }).map(function (x) { return parseFloat(x.t); }));
        return l ? w / Math.pow(1 + Math.pow((l - u[0]) / u[1], 2) / 3, 2) : w;
      }
      function link(a, b) { return a === b ? 1 : 0.05; }
      if (k >= 0) {
        shots.forEach(function (r) { r.club = r.cells[k]; by.set(r.club, [r]); });
        together(k, odds, link);
        // (a blank among them is one it couldn't see: likely the same as the one beside it)
        if (shots.some(function (r) { return r.club.t; })) shots.forEach(function (r, i) {
          if (r.club.t || r.club.mine) return;
          Object.assign(r.club, { p: 0, ok: false, why: 'unclear', alts: guesses([shots[i - 1], shots[i + 1]].map(function (q) { return q && q.club; })) });
        });
        return;
      }
      function guesses(l) { return l.filter(function (q) { return q && q.t; }).map(function (q) { return q.t; }).filter(function (t, j, l) { return l.indexOf(t) === j; }).map(function (t) { return { v: t, t: t, p: 0.4 }; }); }
      // or it's on a line over them: the last one above each in its run, or else the one that's over its picture
      var lines = over.filter(function (q) { return q.what === 'club'; }), under = lines.slice(), over1 = {}, cells = new Map(), last = null;
      if (under.length) over.forEach(function (q) { if (q.what === 'words' && !q.sum && under.some(function (u) { var a = u.raw.cell.ln, b = q.raw.cell.ln; return Math.abs(u.at - q.at) < 2 * hOf(a) && Math.abs(hOf(a) - hOf(b)) < 0.6 * hOf(a); })) lines.push(q); });
      // (where there's room for one between two rows but nothing was read, there's one it couldn't see)
      if (under.length) {
        var gaps = list.rows.map(function (r, i) { var a = list.rows[i - 1]; return !a || a.run !== r.run || over.some(function (q) { return q.y > a.y && q.y < r.y; }) ? 0 : r.up; });
        gaps.forEach(function (g, i) { var near = gaps.slice(Math.max(1, i - 4), i + 5).filter(Boolean); if (near.length > 2 && g > 1.5 * middle(near)) lines.push({ y: list.rows[i].y - 0.5, run: list.rows[i].run, what: 'gap', row: list.rows[i] }); });
      }
      function cellAt(x, make) { if (!cells.has(x)) cells.set(x, make()); return cells.get(x); }
      // (nothing's known of what's over a run that starts with no line of its own: likely more of the last one's)
      function unseen(r) {
        var q = lines.filter(function (q) { return q.raw && q.what === 'club' && q.y < r.y; }).sort(function (a, b) { return b.y - a.y; })[0];
        return told({ v: '', t: '', p: 0, alts: guesses([q ? heading(q) : last]), ln: null }, r.raws.map(function (w) { return { on: w.r, k: 'over' }; }));
      }
      function heading(q) { return cellAt(q.raw, function () { return told(Object.assign({}, q.raw.cell), [{ on: q.raw, k: 'cell' }]); }); }
      shots.forEach(function (r) {
        var q = lines.filter(function (q) { return q.run === r.run && q.y < r.y; }).sort(function (a, b) { return b.y - a.y; })[0], top = q ? null : topOf(r, 'club');
        if (q) r.club = q.raw ? heading(q) : cellAt(q, function () { return unseen(q.row); });
        else if (top) r.club = cellAt(top.raw, function () { return told(Object.assign({}, top.raw.cell), top.all); });
        else if (under.length || j.tops.some(function (q) { return q.raw.what === 'club'; })) r.club = over1[r.run] || (over1[r.run] = unseen(r));
        if (!r.club) return;
        last = r.club;
        by.set(r.club, (by.get(r.club) || []).concat(r));
      });
      by.forEach(function (rows, q) { q.pg = q.pg || rows[0].cells[0].pg; if (q.mine) return; q.ok = q.p >= SURE; q.why = q.ok ? '' : 'unclear'; if (q.ln && q.alts.length) together(q, odds, link); });
    }
    // A number can lose its first digit to glare ("140" as "40"). It's far too low for the club then, a digit put back in
    // front makes it one like the others, and the rest of the shot says it was an ordinary one.
    function short() {
      var cols = j.cols.map(function (c, k) { return c.kind === 'num' && /^(?:carry|total|apex|ball_speed|club_speed)/.test(c.head.field) ? k : -1; }).filter(function (k) { return k >= 0; });
      shots.forEach(function (r) {
        var same = shots.filter(function (q) { return q !== r && q.club && r.club && q.club.t === r.club.t; }), usual = 0, odd = 0, few = [];
        if (same.length < 4) same = shots.filter(function (q) { return q !== r; });
        cols.forEach(function (k) {
          var q = r.cells[k], n = parseFloat(q.t), v = same.map(function (o) { return o.cells[k]; }).filter(function (o) { return o.t && o.ok; }).map(function (o) { return parseFloat(o.t); });
          if (!q.t || !(n >= 0) || v.length < 4) return;
          var m = middle(v), s = Math.max(0.03 * m, 1.5 * middle(v.map(function (x) { return Math.abs(x - m); }))), ten = Math.pow(10, String(Math.floor(n)).length), more = n + ten * Math.round((m - n) / ten);
          if (Math.abs(n - m) < 3.5 * s) usual++;
          else if (more > n && Math.abs(more - m) < 3 * s && ten > 4 * s) few.push({ q: q, t: more.toFixed((q.t.split('.')[1] || '').length) });
          else odd++;
        });
        if (usual && !odd) few.forEach(function (x) { if (x.q.mine) return; x.q.ok = false; x.q.why = 'short'; if (!x.q.alts.some(function (a) { return a.t === x.t; })) x.q.alts.unshift({ v: x.t, t: x.t, p: 0.5 }); });
      });
    }
    function days() {
      var lines = over.filter(function (q) { return q.what === 'day' && q.raw.cell.p >= SURE; });
      shots.forEach(function (r) { var q = lines.filter(function (q) { return q.run === r.run && q.y < r.y; }).sort(function (a, b) { return b.y - a.y; })[0], top = q ? q : topOf(r, 'day'); r.day = top ? top.raw.cell : null; });
      j.tops.forEach(function (q) { if (q.raw.what === 'words' && q.raw.cell.p > 0.3 && list.words.indexOf(q.raw.cell.t) < 0) list.words.push(q.raw.cell.t); });
    }
    function newest() {
      var k = list.cols.findIndex(function (c) { return c.kind === 'nth'; }), way = list.cols.map(function (c) { return c.way || 0; }).find(Boolean), first = null;
      if (way) return way < 0;
      if (k >= 0) eachRun(function (r) { return r.cells[k].t; }, function (v) { v = v.filter(Boolean).map(Number); if (!first && v.length > 1) first = v; });
      return !!first && first[0] > first[first.length - 1];
    }
  }
  // The list as rows for the file reader (FILES.read), in the order they were hit. Each says which row it is (from), and
  // has its club and its day beside it, wherever the picture says them.
  function table(list) {
    var club = !list.cols.some(function (c) { return c.kind === 'club'; }), day = !list.cols.some(function (c) { return c.kind === 'date'; }) && list.rows.some(function (r) { return r.day; });
    var rows = list.rows.map(function (r) {
      var t = (club ? [r.club ? r.club.t : ''] : []).concat(day ? [r.day ? r.day.t : ''] : [], r.cells.map(function (q) { return q.t; }));
      if (r.sum) t[0] = 'Average';
      t.from = r.key;
      return t;
    });
    if (list.newest) rows.reverse();
    return list.words.map(function (w) { return [w]; }).concat([(club ? ['Club'] : []).concat(day ? ['Date'] : [], list.cols.map(function (c) { return c.raw; }))], rows);
  }

  // What doesn't go together in a shot, once the file reader has made shots of the rows (got: what FILES.read said): a
  // number it couldn't use is asked about, and so is a row whose numbers can't all be right (r.odd: the columns that
  // don't fit). What he's checked himself (a cell's mine, a row's fine) is left alone.
  var IDS = { carry_yds: 'carry', total_yds: 'total', ball_speed_mph: 'speed', launch_deg: 'launch', launch_dir_deg: 'start', apex_ft: 'apex', landing_deg: 'descent', club_speed_mph: 'club', smash_factor: 'smash', spin_rpm: 'spin', hang_time_s: 'hang', offline_ft: 'side' };
  function check(list, got) {
    var at = {}, by = {};
    got.cols.forEach(function (c) { var k = list.cols.findIndex(function (q) { return q.raw === c.raw; }); if (k >= 0 && (IDS[c.field] || c.field === 'curve_ft')) at[c.field] = k; });
    list.rows.forEach(function (r) { r.odd = null; by[r.key] = r; });
    got.shots.forEach(function (x) {
      var r = by[x.from], say = {}, on = [], res;
      if (!r) return;
      Object.keys(at).forEach(function (f) {
        var q = r.cells[at[f]], side = /^(?:offline|curve|launch_dir)/.test(f);
        if (C.isNum(x[f])) { if (IDS[f]) say[IDS[f]] = f === 'offline_ft' ? x[f] / 3 : x[f]; }
        else if (q.t && q.ok && !q.mine && parseFloat(q.t) !== 0 && !(side && got.sides === 'none')) { q.ok = false; q.why = 'range'; if (/^[\d.]+$/.test(q.t) && got.sides === 'letters' && side) ['L', 'R'].forEach(function (s) { q.alts.push({ v: q.t + ' ' + s, t: q.t + ' ' + s, p: 0.4 }); }); }
      });
      if (r.fine) return;
      res = LIVE.checkReading(say);
      Object.keys(at).forEach(function (f) { if (IDS[f] && (res ? res.left.indexOf(IDS[f]) >= 0 : /^(?:carry|total|ball_speed|launch_deg|apex|hang)/.test(f)) && r.cells[at[f]].t) on.push(at[f]); });
      if (on.length) r.odd = on;
    });
    // (when most of a column can't be right it's been cut short all the way down, and the rest of it is no better)
    Object.keys(at).forEach(function (f) {
      var k = at[f], rows = list.rows.filter(function (r) { return !r.sum && r.cells[k].t; });
      var bad = rows.filter(function (r) { var q = r.cells[k]; return q.mine ? q.asked === 'own' && q.was !== q.t : !!r.odd && r.odd.indexOf(k) >= 0; });
      if (bad.length > 2 && bad.length >= 0.5 * rows.length) rows.forEach(function (r) { if (!r.fine && !r.cells[k].mine && bad.indexOf(r) < 0) r.odd = (r.odd || []).concat(k); });
    });
    return list;
  }

  // ----- One shot -----
  // A place cut out of a grey picture, big digits brought down to about 48 pixels, as LIVE's own does from a camera.
  function cutOut(g, W, H, p) {
    var r = LIVE.rectOf(p, W, H), s = Math.min(1, 48 / (p.dh * H)), w = Math.max(1, Math.round(r.w * s)), h = Math.max(1, Math.round(r.h * s)), out = new Uint8ClampedArray(w * h), kx = r.w / w, ky = r.h / h;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var y0 = Math.floor(r.y + y * ky), y1 = Math.min(H, Math.max(y0 + 1, r.y + (y + 1) * ky)), x0 = Math.floor(r.x + x * kx), x1 = Math.min(W, Math.max(x0 + 1, r.x + (x + 1) * kx)), v = 0, n = 0;
      for (var j = y0; j < y1; j++) for (var i = x0; i < x1; i++) { v += g[j * W + i]; n++; }
      out[y * w + x] = v / n;
    }
    return { g: out, w: w, h: h, s: s, p: Object.assign({}, p, { x: r.x / W, y: r.y / H }) };
  }
  // What the range game calls each number, as the tracker's table has it.
  var SHOT = { carry: ['carry_yds', 'carry'], total: ['total_yds', 'total'], side: ['offline_ft', 'offline'], sidecarry: ['offline_ft', 'side carry'], speed: ['ball_speed_mph', 'ball speed'], club: ['club_speed_mph', 'club speed'], smash: ['smash_factor', 'smash factor'], launch: ['launch_deg', 'launch angle'], start: ['launch_dir_deg', 'launch direction'], apex: ['apex_ft', 'apex'], descent: ['landing_deg', 'landing angle'], spin: ['spin_rpm', 'spin rate'], hang: ['hang_time_s', 'hang time'] };
  // A screen with one shot on it, each number by its name, in tiles or down the page (or a few shots, each with the same
  // names): found the way the range game does it, then each number read again by itself. out gets a list of them, with
  // one: true.
  // (least: how many names it has to have, when it's been read as a list already)
  function* single(g, W, H, out, least) {
    var P = out.P, f = LIVE.finder(g, W, H, 0, null, P.level), k = P.k, n = 0, by = {}, i, c, of;
    while (!f.step()) if (++n % 4 === 0) yield 0;
    if (!LIVE.enough(f.got)) return;
    of = LIVE.pair(LIVE.findNames(f.got.pieces), LIVE.findNumbers(f.got.pieces), W, H).of;
    of.forEach(function (o) { if (SHOT[o.nm.id] && o.v && !o.v.dash) (by[o.nm.id] = by[o.nm.id] || []).push(o); });
    // (the same name twice is another shot's, further down, when they've all come twice)
    var N = (by.carry || []).length, ids = Object.keys(by).filter(function (id) { return by[id].length === N; }), shots = [];
    if (N < 2 || ids.length < 2) { N = 1; ids = Object.keys(f.got.at).filter(function (id) { return SHOT[id]; }); ids.forEach(function (id) { by[id] = [{ nm: f.got.labels[id], v: f.got.at[id] }]; }); }
    // (where it finished, and where it landed: the tracker keeps one side, and it's the first)
    if (ids.indexOf('side') >= 0) ids = ids.filter(function (id) { return id !== 'sidecarry'; });
    if (ids.length < (least || 0)) return;
    ids.forEach(function (id) { by[id].sort(function (a, b) { return a.v.y0 - b.v.y0; }); });
    function place(id) { var v = by[id][0].v; return v.y0 + 0.1 * v.x0; }
    ids.sort(function (a, b) { return place(a) - place(b); });
    for (i = 0; i < N; i++) {
      var cells = [], tall = [], y = 0;
      for (c = 0; c < ids.length; c++) {
        var o = by[ids[c]][i], v = o.v, p = LIVE.placeOf(v.at, W, H), q = cutOut(g, W, H, p), r = LIVE.readPlace(q.g, q.w, q.h, q.p, W, H, q.s, ids[c]), one = textOf(Object.assign({}, v.val, { dir: v.dir || v.val.dir })), two = r && r.v ? textOf(r.v) : '';
        // (two looks at each, one with the whole screen and one up close: when they differ, neither is sure)
        cells.push({ t: two || one, p: two === one ? r.p : 0.5, all: [{ t: two || one, p: two === one ? r.p : 0.5 }].concat(two && two !== one ? [{ t: one, p: 0.4 }] : []), ln: { x0: v.at.x0 * k, x1: v.at.x1 * k, y0: v.at.y0 * k, y1: v.at.y1 * k, slope: v.at.slope || 0 } });
        tall.push(hOf(v.at)); y = Math.max(y, (v.at.y0 + v.at.y1) / 2);
        yield 0;
      }
      shots.push({ r: { y: y * k, dh: middle(tall) * k }, cells: cells, sum: false });
    }
    out.rows = shots;
    out.cols = ids.map(function (id) { var u = by[id][0].v.unit || by[id][0].nm.unit || '', name = nameOf(by[id][0].nm.words.map(function (w) { return w.t; }).join('')); return { kind: 'num', head: { field: SHOT[id][0], name: name && name.field === SHOT[id][0] ? name.name : SHOT[id][1], unit: u } }; });
    // the club and the day, when it says one of each (a row of clubs to pick from says nothing). They can be twice as tall as
    // the names, so they're looked for in what the range game's own search saw, and then (a bar's letters can be lost beside
    // something bright) in the picture whitened for letters that size. What's been read already is left out: a number's
    // digits could pass for a club, and so could one mark on its own (the ball's flight, drawn beside the numbers, as a 4).
    var over = [], had = [], names = middle(ids.map(function (id) { return hOf(by[id][0].nm); }));
    of.forEach(function (o) { had = had.concat(o.nm.words.map(function (w) { return w.at; }), o.v ? o.v.at : []); });
    yield* seek(f.view);
    if (!over.some(function (q) { return q.what === 'club'; })) {
      yield 0;
      var im = LIVE.inkOf(onWhite(g, W, H, 2.2 * names, P.level), W, H), all = LIVE.linesOf(LIVE.blobsOf(im.ink, W, H), W, H, null, function () { return f.view.tilt(W / 2, H / 2); });
      yield 0;
      yield* seek({ im: im, lines: all.lines, tilt: all.tilt, flat: f.view.flat });
    }
    function full(q) { return Object.assign({}, q, { ln: { x0: q.ln.x0 * k, x1: q.ln.x1 * k, y0: q.ln.y0 * k, y1: q.ln.y1 * k, slope: q.ln.slope || 0 } }); }
    // (words have letters about as tall as each other: the corner of a tile and a unit beside it haven't)
    function even(l) { var t = l.parts.map(hOf), most = Math.max.apply(null, t); return hOf(l) < 4 * names && t.filter(function (h) { return h > 0.6 * most; }).length > 0.5 * t.length; }
    function* seek(see) {
      var Q = { im: see.im, W: W, H: H, tilt: see.tilt, flat: see.flat, say: sayer(see.im) };
      var rest = rowsOf(see.lines.filter(function (l) { return l.parts.length <= 40 && (l.parts.length > 1 || hOf(l) >= 8) && !had.some(function (b) { return Math.min(b.x1, l.x1) > Math.max(b.x0, l.x0) && Math.min(b.y1, l.y1) - Math.max(b.y0, l.y0) > 0.3 * Math.min(hOf(b), hOf(l)); }); }).map(function (l) { return { l: l, b: see.flat(l) }; }));
      for (var i = 0; i < rest.length; i++) {
        var w = rest[i], on = yield* onLine(Q, w), at = N < 2 ? null : shots.find(function (s) { return s.r.y > (w.y - w.h) * k; });
        if (on.day && !over.some(function (q) { return q.what === 'day'; })) over.push({ y: w.y * k, under: false, what: 'day', at: 0, cell: full(on.day) });
        on.words.forEach(function (x) { if (x.club && x.t.length > 1 && even(x.club.ln) && x.club.p * (1 - x.club.other) > 0.8 && !nameOf(x.t) && !UNITS[x.t] && (N < 2 || at)) over.push({ y: at ? at.r.y - 1e-3 * (shots.length - i) : w.y * k, under: N > 1, what: 'club', at: 0, cell: full(x.club) }); });
      }
    }
    out.over = over;
    out.one = N < 2; out.ok = true; out.why = '';
  }
  function textOf(v) { return (v.minus ? '-' : '') + v.v.toFixed(v.dec) + (v.dir || ''); }

  // ----- Reading a picture -----
  // A bit at a time, so the page can go on meanwhile: step() does the next bit and says whether that was the last; at is
  // how far along it is, 0 to 1; out is what's found: { ok, why, cols, rows, over, like, cut } (keep has what they are), for
  // join to put together with the others. (bare: a screenshot with rows of numbers and no names over them, which is what's
  // left of a list that's been scrolled down.)
  // about: { room: how many times this size the picture itself is, so that out.closer can say it's worth another go on a
  // bigger copy of the part with the words in ({ k, x0, y0, x1, y1 }: the part as shares of the picture's width and height),
  // part: where this is in the whole copy, when it's such a part ({ x, y, k, W, H }), like: another picture's out.like, for
  // one that's been scrolled on until its names are off the top }.
  function reader(g, w0, h0, about) {
    about = about || {};
    var out = { ok: false, why: '', heads: [], rows: [], names: [] }, self = { out: out, at: 0 }, it = go(), room = about.room, frame = about.part || { x: 0, y: 0, k: 1, W: w0, H: h0 };
    self.step = function () { return it.next().done; };
    function* go() {
      yield* once(1);
      if (out.closer) { delete out.P; return; }
      // (names too faint to see get one more go, by a keener eye)
      if (out.why === 'nonames' && !out.P.level) { out.why = ''; yield 0; yield* once(0.6); }
      // (tiles whose last row has the carry in it look like a short list: it's one when the names over its numbers are all
      // there are, or nearly. One row with only numbers in it is one shot either way, and big numbers read better as one.)
      if (!out.ok || out.rows.length < 5) {
        var few = out.ok ? out.cols.filter(function (c) { return c.head && c.head.field && c.head.field !== 'ignore'; }).length : 0, bare = out.ok && !out.cols.some(function (c) { return c.kind && c.kind !== 'num'; });
        self.at = Math.max(self.at, 0.6);
        yield* single(g, w0, h0, out, !out.ok ? 0 : out.rows.length < 2 ? few + (bare ? 0 : 1) : 1.5 * few + 1);
      }
      if (out.ok) keep(out, frame); else delete out.P;
      self.at = 1;
    }
    // Other pictures' columns, where they'd be on this one: a screenshot of the same screen, scrolled on. → one for each
    // picture of another place along the list, or null.
    function lent(P) {
      var all = P.level ? [].concat(about.like || []).filter(function (l) { return l.W === frame.W && l.H === frame.H; }) : [], k = frame.k * P.k;
      function here(b) { return { x0: (b.x0 - frame.x) * k, x1: (b.x1 - frame.x) * k, y0: (b.y0 - frame.y) * k, y1: (b.y1 - frame.y) * k }; }
      return all.length ? all.map(function (l) { return { lent: true, part: l.part, k: 9, b: { y0: Infinity, y1: -1, tops: l.tops.map(here) }, names: l.cols.map(function (c) { return Object.assign({ field: null, name: '', unit: '' }, c.head, { list: [], s: here({ x0: c.x0, x1: c.x1, y0: 0, y1: 0 }) }); }) }; }) : null;
    }
    // In a photo, taking the reflections out can take a thin letter with them. So when a name can't be made out, the band of
    // names is looked at once more with nothing taken out, and what's clearer there counts: a name where there was none, or
    // a better one than was there, as long as it's as much of the words.
    function plainer(P, top) {
      var ls = [].concat.apply([], top.names.map(function (n) { return n.list.map(function (x) { return x.l; }); }));
      if (!ls.length || (top.names.length >= top.cols.length && top.names.every(function (n) { return n.field && n.off < 0.5; }))) return;
      var all = round(ls), h = P.h, W = P.W, y0 = Math.max(0, Math.floor(all.y0 - 3 * h)), y1 = Math.min(P.H, Math.ceil(all.y1 + 3 * h)), H = y1 - y0, im = LIVE.inkOf(onWhite(P.raw.subarray(y0 * W, y1 * W), W, H, h, false, 1, true), W, H, 0.09 * P.H);
      var Q = { level: false, say: sayer(im), tilt: function (x, y) { return P.tilt(x, y + y0); }, flat: function (b) { return P.flat({ x0: b.x0, x1: b.x1, y0: b.y0 + y0, y1: b.y1 + y0 }); } };
      var words = LIVE.linesOf(LIVE.blobsOf(im.ink, W, H), W, H, null, Q.tilt).lines.filter(function (l) { return l.parts.length > 1 && l.parts.length <= 40 && hOf(l) < 2 * h && hOf(l) > 0.5 * h; }).map(function (l) { return { l: l, b: Q.flat(l) }; }).filter(function (x) { return Math.min(x.b.y1, top.b.y1) - Math.max(x.b.y0, top.b.y0) > 0.5 * hOf(x.b); });
      words.forEach(function (x) { Q.say(x); });
      words = words.filter(function (x) { return x.t && !numeric(x.t) && (x.p >= 0.25 || nameOf(x.t) || (known([x]) || {}).ok); });
      namesIn(words, top.cols, Q).forEach(function (n) {
        var on = top.names.filter(function (m) { return Math.min(m.b.x1, n.b.x1) - Math.max(m.b.x0, n.b.x0) > 0.4 * Math.min(wOf(m.b), wOf(n.b)); });
        if (!n.field || n.off > 1 || !/[A-Z].*[A-Z].*[A-Z].*[A-Z]/.test(n.text)) return;
        if (on.some(function (m) { return m.field && (wOf(n.b) < 0.7 * wOf(m.b) || (m.field === n.field ? m.off <= n.off : m.off < 1 || n.off > 0.5)); })) return;
        n.P = Q;
        top.names = top.names.filter(function (m) { return on.indexOf(m) < 0; }).concat([n]);
      });
      top.names.sort(function (a, b) { return a.b.x0 - b.b.x0; });
    }
    function* once(keen) {
      var W = w0, H = h0, P = lay(g, W, H, room, keen);
      out.P = P; out.k = P.k; W = P.W; H = P.H;
      if (P.closer) { out.closer = P.closer; out.why = 'closer'; return; }
      self.at = 0.1;
      yield 0;
      // (a small shape in a line's box is part of what's read with it)
      var lines = P.lines.filter(function (x) { return !P.lines.some(function (q) { return q !== x && (P.level || x.l.parts.length < 3) && hOf(x.b) < 0.7 * hOf(q.b) && x.b.x0 >= q.b.x0 - 1 && x.b.x1 <= q.b.x1 + 1 && x.b.y0 >= q.b.y0 - 0.2 * hOf(q.b) && x.b.y1 <= q.b.y1 + 0.2 * hOf(q.b); }); }), rows = rowsOf(lines), top = null, seen = [], i, under = 0, last = 0;
      out.cut = { top: false, foot: false };
      P.S = function (b) { return b; };
      var say = P.say = sayer(P.im);
      // (in a photo, a mark that can't be made out isn't a word, and "0F" right beside "ILNE" isn't a number)
      function words() {
        return [].concat.apply([], seen.map(function (r) {
          return r.cells.filter(function (x) {
            if (!x.t) return false;
            if (P.level) return !numeric(x.t);
            if (x.p < 0.25 && !nameOf(x.t) && !(known([x]) || {}).ok) return r.cells.some(function (q) { return q !== x && close(q, x) && q.p > 0.25 && !numeric(q.t); });
            return !numeric(x.t) || r.cells.some(function (q) { return q !== x && close(q, x) && !numeric(q.t) && /[A-Z]{2}/.test(q.t); });
          });
        }));
      }
      function close(a, b) { return Math.max(a.b.x0, b.b.x0) - Math.min(a.b.x1, b.b.x1) < 0.6 * Math.max(hOf(a.b), hOf(b.b)); }
      // from the top, until the names are found with two rows of numbers under them
      for (i = 0; i < rows.length; i++) {
        for (var c = 0; c < rows[i].cells.length; c++) { say(rows[i].cells[c]); if (c % 4 === 3) yield 0; }
        rows[i].read = true;
        rows[i].cells = rows[i].cells.filter(function (x) { return x.t; });
        seen.push(rows[i]);
        self.at = 0.1 + 0.2 * (i + 1) / rows.length;
        if (numbered(rows[i], P)) under++;
        if (under >= 2 && under !== last) { last = under; top = bandOf(words(), seen, W, P.h, P); if (top && top.k > 1 && seen.filter(function (r) { return r.y > top.b.y1 && numbered(r, P); }).length > 1) break; }
        yield 0;
      }
      if (!top || top.k < 2) top = bandOf(words(), seen, W, P.h, P);
      if (!top || top.k < 2) top = bandOf(words(), seen, W, P.h, P, true);
      var lents = top ? null : lent(P);
      if (lents) top = lents[0];
      out.names = top ? top.names : [];
      if (!top || top.k < 2) { out.why = 'nonames'; out.bare = P.level && under > 2; return; }
      if (!lents) { if (!P.level) plainer(P, top); inStep(top.names, P); }
      // (in a photo, bits of the upright lines between the columns can stand in a row too)
      function many(r) { return (r.read ? r.cells.filter(function (c) { return numeric(c.t); }) : P.level ? r.cells : r.cells.filter(function (c) { return wOf(c.b) > 0.16 * hOf(c.b); })).length >= Math.max(2, 0.4 * (top.names.length - 1)); }
      var body = rows.filter(function (r) { return r.y > top.b.y1 && many(r); });
      if (!body.length) { out.why = 'nonumbers'; return; }
      // (some degree rings by themselves aren't a row)
      var h = middle(body.map(function (r) { return r.h; }));
      body = body.filter(function (r) { return r.h > 0.5 * h; });
      var S = P.level ? function (b) { return b; } : straighten(P, body);
      P.S = S;
      lines.forEach(function (x) { x.s = S(x.b); });
      P.blobs.forEach(function (q) { q.s = S(q.b); });
      // the columns are where the rows' numbers are: a line with only a few words on it, or whose words are under nothing in
      // the others (a bar along the bottom), has no say in it
      var usual = Math.min(middle(body.map(function (r) { return r.cells.length; })), top.names.length), like = body.filter(function (r) {
        return r.cells.length >= 0.6 * usual && (body.length < 4 || r.cells.filter(function (c) { return body.some(function (q) { return q !== r && q.cells.some(function (o) { return Math.min(c.s.x1, o.s.x1) - Math.max(c.s.x0, o.s.x0) > 0.5 * Math.min(wOf(c.s), wOf(o.s)); }); }); }).length >= 0.5 * r.cells.length);
      });
      var cols = columnsIn(like.length ? like : body, W, h, P), heads;
      var gap = cols.length > 1 ? middle(cols.slice(1).map(function (c, i) { return midX(c) - midX(cols[i]); })) : W;
      function pair(names) {
        cols.forEach(function (c) { c.head = null; });
        heads = names.map(function (n) { return Object.assign({ s: n.s || S(n.b) }, n, OF[n.unit] && IN[n.field] && OF[n.unit] !== IN[n.field] ? { unit: '' } : null); });
        return pairUp(heads, cols, gap).map(function (p) { cols[p[1]].head = heads[p[0]]; return p; });
      }
      if (!lents) pair(top.names);
      out.cols = cols; out.heads = heads;
      // the cells, one at a time
      cols.forEach(function (c, i) { c.a = i ? (cols[i - 1].x1 + c.x0) / 2 : c.x0 - 2 * h; c.z = i < cols.length - 1 ? (c.x1 + cols[i + 1].x0) / 2 : c.x1 + 2 * h; });
      for (i = 0; i < body.length; i++) {
        var r = body[i], nums = r.read ? r.cells.filter(function (c) { return numeric(c.t); }) : r.cells, tall = [].concat.apply([], nums.map(function (c) { return c.l.parts; })), cells = [];
        r.dh = middle(tall.map(hOf).filter(function (t) { return t > 0.5 * r.h; })) || r.h;
        // (its digits' feet, whatever else is in its cells, like a bit of the line under it)
        var feet = tall.filter(function (q) { return Math.abs(hOf(q) - r.dh) < 0.18 * r.dh; }).map(function (q) { return P.flat(q).y1; });
        r.base = middle(feet.length ? feet : nums.map(function (c) { return c.b.y1; }));
        r.ink = P.blobs.filter(function (q) { var y = midY(q.b); return y > r.base - 1.6 * r.dh && y < r.base + 0.6 * r.dh; });
        if (!P.level) r.cells = r.cells.map(function (c) { return whole(c, r, P); }).filter(Boolean);
        for (var k = 0; k < cols.length; k++) {
          var ln = cellLine(P, r, cols[k].a, cols[k].z), rd = ln && !ln.scraps && readCell(P, ln);
          cells.push(rd ? { t: rd.t, p: rd.p, all: rd.all, ln: ln } : { t: '', p: ln ? 0 : 1, all: [], ln: ln });
          if (k % 4 === 3) yield 0;
        }
        self.at = 0.3 + 0.6 * (i + 1) / body.length;
        if (cells.filter(function (c) { return numeric(c.t); }).length >= Math.max(2, 0.3 * cols.length)) out.rows.push({ r: r, cells: cells });
        yield 0;
      }
      halves(P, cols);
      if (!P.level) hidden(P);
      // (in a photo a few stray marks can make a column, with a name over it that's the next one's: what has next to nothing
      // in it that can be read goes, and the names go to what's left)
      if (!P.level) {
        for (k = cols.length - 1; k >= 0; k--) if (cellsOf(k).filter(clear).length < 0.25 * out.rows.length) { cols.splice(k, 1); out.rows.forEach(function (r) { r.cells.splice(k, 1); }); }
        pair(top.names);
      }
      if (lents) {
        // (lent names have to fit: nearly all of them right over a column of numbers they can be, the carry's too)
        var fit = lents.map(function (l) {
          var on = pair(l.names), off = [], n = 0, bad = 0;
          on.forEach(function (p) { var a = heads[p[0]].s, c = cols[p[1]]; n++; off.push(Math.min(Math.abs(midX(a) - midX(c)), Math.abs(a.x0 - c.x0), Math.abs(a.x1 - c.x1)) / gap); if (heads[p[0]].field && !sensible(heads[p[0]].field, cellsOf(p[1]))) bad++; });
          return { l: l, n: n, bad: bad, off: middle(off), ok: n - bad >= 0.8 * l.names.length && bad <= 0.15 * n && middle(off) < 0.12 };
        }).filter(function (q) { return q.ok; }).sort(function (a, b) { return a.bad - b.bad || a.off - b.off; })[0];
        if (!fit) { out.names = []; out.rows = []; out.why = 'nonames'; out.bare = under > 2; return; }
        top = fit.l;
        pair(top.names);
        out.names = top.names;
      }
      // (names with words under them, not numbers, are beside their numbers: a screen with one shot on it)
      function full(c, k) { return !!(c.head && CAN[c.head.field]) && cellsOf(k).filter(function (q) { return numeric(q.t); }).length >= 0.4 * out.rows.length; }
      // (one whose carry is half off its side is still a list: another picture can have it. So is one with only scraps of it
      // left beside the column that stays put)
      if (P.level && cols.length > 3 && cols[1].head && cols[1].head.field === 'carry_yds' && !full(cols[1], 1) && cols.filter(full).length > 1) {
        out.lost.push({ side: -1, field: 'carry_yds', name: cols[1].head.name });
        cols.splice(1, 1);
        out.rows.forEach(function (r) { r.cells.splice(1, 1); });
      }
      if (!out.rows.length || (top.part || out.lost.some(function (q) { return q.field === 'carry_yds'; }) ? cols.filter(full).length < 2 : !cols.some(function (c, k) { return full(c, k) && c.head.field === 'carry_yds'; }))) { out.rows = []; out.why = 'nonumbers'; return; }
      // ("Time" over numbers like 4.9 is how long the ball was in the air, whatever was said before it)
      cols.forEach(function (c, k) { if (c.head && c.head.field === 'time' && !cols.some(function (q) { return q.head && q.head.field === 'hang_time_s'; }) && cellsOf(k).filter(function (q) { return /^\d\.\d{1,2}$/.test(q.t); }).length > 0.7 * out.rows.length) c.head = Object.assign({}, c.head, { field: 'hang_time_s', name: 'hang time', unit: 's' }); });
      cols.forEach(function (c, k) { if (c.head && c.head.field && !sensible(c.head.field, cellsOf(k))) c.head = c.head.field === 'spin_rpm' ? Object.assign({}, c.head, { field: 'ignore', name: 'spin axis', unit: '°' }) : null; });
      // and the words that go with them
      yield* wordsWith(P, out, rows, top.b, cols);
      if (out.why) { out.rows = []; return; }
      cutOff(P);
      out.ok = true;
    }
    function cellsOf(k) { return out.rows.map(function (r) { return r.cells[k]; }); }
    // Whether a cell can be read: words, or a number whose digits are clear, whatever its unit says.
    function clear(q) {
      function digits(t) { return t.replace(/[^\d.:]/g, ''); }
      return numeric(q.t) && digits(q.t) ? q.all.reduce(function (n, a) { return n + (digits(a.t) === digits(q.t) ? a.p : 0); }, 0) > 0.5 : q.p > 0.5 && (numeric(q.t) || /[A-Z\d]{2}/.test(q.t));
    }
    // A column that runs off the picture's side, or in under one that stays put while the others are moved along, has lost
    // some of its digits, and what's left reads as another number: it's left out (out.lost: the ones that were, side: 1 for
    // the right). So is one that turned out to have nothing in it, like a line down the page.
    function halves(P, cols) {
      out.lost = [];
      var at = cols.map(function (c, k) { return cellsOf(k).map(function (q) { return q.ln; }).filter(Boolean); }), under = at.map(function (l) { return tucked(P, l); }), grid = under.filter(function (u) { return u === 1; }).length > 1;
      for (var k = cols.length - 1; k >= 0; k--) {
        var c = cols[k], l = at[k], some = Math.max(1, 0.3 * l.length);
        var right = l.filter(function (n) { return n.x1 >= P.W - 3; }).length >= some, left = l.filter(function (n) { return n.x0 <= 2; }).length >= some || under[k] === 2 || (under[k] && !grid);
        if (l.length ? !right && !left : c.head && c.head.field) continue;
        // (what's at a photo's side can be the wall behind the screen)
        if (l.length && (P.level || (c.head && c.head.field) || cellsOf(k).filter(clear).length > 0.4 * out.rows.length)) out.lost.push({ side: right ? 1 : -1, field: c.head && c.head.field || null, name: c.head && c.head.name || '' });
        cols.splice(k, 1);
        out.rows.forEach(function (r) { r.cells.splice(k, 1); });
      }
    }
    // Light on the glass can leave nothing of a number for the reader where he can still see one, so an empty place in a
    // photo is looked at again as it is: with nearly as much going on there as in its column's nearest number, it's asked
    // about rather than taken as empty.
    function hidden(P) {
      function busy(b) {
        var all = [], x, y;
        for (y = Math.max(1, Math.round(b.y0)); y <= Math.min(P.H - 2, b.y1); y += 2) {
          var line = [], m;
          for (x = Math.max(1, Math.round(b.x0)); x <= Math.min(P.W - 2, b.x1); x++) { var i = Math.round(y + (b.slope || 0) * (x - midX(b))) * P.W + x; line.push((2 * P.raw[i] + P.raw[i - 1] + P.raw[i + 1] + P.raw[i - P.W] + P.raw[i + P.W]) / 6); }
          m = middle(line);
          line.forEach(function (v) { all.push(Math.abs(v - m)); });
        }
        return all.sort(function (a, c) { return a - c; })[Math.floor(0.9 * all.length)] || 0;
      }
      out.cols.forEach(function (c, k) {
        out.rows.forEach(function (r, i) {
          if (r.cells[k].ln) return;
          var near = out.rows.map(function (q, j) { return { q: q, far: Math.abs(j - i) }; }).filter(function (q) { return q.q.cells[k].ln && numeric(q.q.cells[k].t); }).sort(function (a, b) { return a.far - b.far; })[0], at = near && near.q.cells[k].ln, by = null;
          // (it'd be as far from that one as the numbers beside it are from theirs)
          if (at) out.cols.forEach(function (o, j) { var a = near.q.cells[j].ln, b = r.cells[j].ln; if (a && b && !b.scraps && (!by || Math.abs(j - k) < by.far)) by = { far: Math.abs(j - k), x: midX(b) - midX(a), y: b.y1 - a.y1 }; });
          if (!by) return;
          var b = { x0: at.x0 + by.x, x1: at.x1 + by.x, y0: at.y0 + by.y, y1: at.y1 + by.y, slope: at.slope };
          if (busy(b) > 0.4 * busy(at)) r.cells[k] = { t: '', p: 0, all: [], ln: Object.assign(b, { scraps: true, parts: [] }) };
        });
      });
    }
    // Whether a column has gone in under the edge of the one that stays put: an upright line beside its numbers, all the way
    // down the rows. 2 when there's something cut through at it (which can be taken for part of the line, and be gone from
    // the number), 1 when a number only comes right up against it. l: where its numbers are.
    function tucked(P, l) {
      if (!P.level || l.length < 2) return 0;
      var h = middle(l.map(hOf)), W = P.W, x1 = Math.round(Math.min.apply(null, l.map(function (n) { return n.x0; })) + 0.3 * h), x0 = Math.max(1, Math.round(x1 - 1.7 * h)), rows = l.map(function (n) { return [Math.max(0, Math.round(n.y0 - 0.45 * h)), Math.min(P.H - 1, Math.round(n.y1 + 0.45 * h))]; }), cut = 0, near = 9;
      function step(x) { return rows.filter(function (r) { var n = 0; for (var y = r[0]; y <= r[1]; y++) if (Math.abs(P.raw[y * W + x] - P.raw[y * W + x - 1]) > 4) n++; return n > 0.9 * (r[1] - r[0] + 1); }).length > 0.7 * rows.length; }
      for (var x = x1; x >= x0 && !step(x);) x--;
      if (x < x0) return 0;
      l.forEach(function (n, i) {
        // (what's beside the line above the number and below it is what it's on)
        var on = [], deep = 0, y, k, by = [0, 0], next = n.parts.filter(function (p) { return p.x1 > x + 0.15 * h; }).map(function (p) { return Math.max(p.x0, x); });
        for (y = rows[i][0]; y <= rows[i][1]; y++) if (y < n.y0 - 0.12 * h || y > n.y1 + 0.12 * h) on.push(P.raw[y * W + x + 1]);
        on = middle(on);
        for (y = Math.round(n.y0); y <= n.y1; y++) { for (k = Math.round(n.x0); k <= n.x1; k += 2) deep = Math.max(deep, Math.abs(P.raw[y * W + k] - on)); for (k = 0; k < 2; k++) if (Math.abs(P.raw[y * W + x + k] - on) > 0.4 * deep) by[k]++; }
        if (Math.min(by[0], by[1]) >= Math.max(2, 0.09 * h)) cut++;
        near = Math.min(near, ((next.length ? Math.min.apply(null, next) : n.x0) - x) / h);
      });
      return cut >= Math.max(1, 0.3 * l.length) ? 2 : near < 0.2 ? 1 : 0;
    }
    // The first row and the last can be cut through by the picture's edge, or by a bar that stays put while the list goes
    // under it: half a number reads as another, so they're left out.
    function cutOff(P) {
      ['top', 'foot'].forEach(function (end) {
        var foot = end === 'foot', i = foot ? out.rows.length - 1 : 0, near = foot ? out.rows.slice(-4, -1).reverse() : out.rows.slice(1, 4);
        if (!near.length || !((near.length > 1 && out.rows[i].r.dh <= 0.86 * middle(near.map(function (r) { return r.r.dh; }))) || (edged(P, out.rows[i], foot) && !edged(P, near[0], foot)))) return;
        if (!out.rows[i].sum) out.cut[end] = true;
        out.rows.splice(i, 1);
      });
    }
    // Whether something starts right at a row's feet (or its heads), with no gap: the picture's own edge, or the edge of a
    // bar, seen beside its numbers.
    function edged(P, row, foot) {
      var n = 0, yes = 0, by = foot ? 1 : -1;
      row.cells.forEach(function (c, k) {
        var ln = c.ln, h = ln && hOf(ln);
        if (!ln || out.cols[k].kind !== 'num') return;
        [[ln.x0 - 1.1 * h, ln.x0 - 0.3 * h], [ln.x1 + 0.3 * h, ln.x1 + 1.1 * h]].forEach(function (s) {
          var a = Math.max(0, Math.round(s[0])), z = Math.min(P.W - 1, Math.round(s[1])), m = [], d, x, y, t;
          if (z - a < 0.4 * h) return;
          for (d = -Math.ceil(0.15 * h) - 1; d <= Math.max(2, Math.round(0.07 * h)); d++) {
            for (t = 0, x = a; x <= z; x++) { y = Math.round((foot ? ln.y1 : ln.y0) + by * d + (ln.slope || 0) * (x - midX(ln))); t += y < 0 || y >= P.H ? 1e6 : P.raw[y * P.W + x]; }
            m.push(t / (z - a + 1));
          }
          n++;
          if (m.some(function (v, i) { return i > 1 && Math.abs(v - m[i - 2]) > (P.level ? 2.5 : 6); })) yes++;
        });
      });
      return n > 1 && yes >= 0.7 * n;
    }
    return self;
  }
  function read(g, W, H, about) { var r = reader(g, W, H, about); while (!r.step()); return r.out; }
  return { SURE: SURE, reader: reader, read: read, join: join, settle: settle, tell: tell, pass: pass, table: table, check: check, nameOf: nameOf, headOf: headOf, straight: straight };
});
