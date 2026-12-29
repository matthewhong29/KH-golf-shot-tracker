/* The H Golf: reading shots from a photo of the range's screen. Give it a photo of Toptracer's
   All shots list and it finds the table (at any angle, through reflections), flattens it, reads
   every cell and says how sure it is of each, so the page asks only about the ones it isn't.
   1. The table: the thin dark lines between the rows are found, then the evenly spaced run of
      them, then where they start and stop. That gives the way the table sits in the photo.
   2. Each cell is cut out flat, always the same size.
   3. A small neural network (js/photo-net.js, taught on this screen's own font) reads the cell.
      Every value the column could show is scored, so it also knows the runner-up.
   4. The rows are checked for sense (a shot's numbers go together, numbers sit in the middle of
      their column unless a digit's lost in the glare, times run down the list), and rows that
      show in two photos are joined.
   Everything here works on plain pixels with no DOM, so the tests load it in node. The photo
   never leaves the phone: nothing is uploaded, and only the numbers are kept. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./photo-net.js'));
  else root.GolfPhoto = factory(root.GolfPhotoNet);
})(typeof self !== 'undefined' ? self : this, function (NET) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // The All shots list's columns, left to right. x: the middle of each, as a part of the row's
  // width. kind: what it holds. hi: the most it could show (yds, mph, degrees, ft). mid: where its
  // numbers sit from there, in the reader's pixels.
  var COLS = [
    { key: 'time', x: 0.0475, kind: 'time', label: 'Time' },
    { key: 'club', x: 0.1445, kind: 'club', label: 'Club' },
    { key: 'carry_yds', x: 0.2445, kind: 'num', hi: 399, label: 'Flat carry' },
    { key: 'total_yds', x: 0.3437, kind: 'num', hi: 449, label: 'Total' },
    { key: 'ball_speed_mph', x: 0.4415, kind: 'num', hi: 229, label: 'Ball speed' },
    { key: 'launch_deg', x: 0.539, kind: 'num', hi: 89, label: 'Launch' },
    { key: 'apex_ft', x: 0.6365, kind: 'num', hi: 299, label: 'Apex' },
    { key: 'landing_deg', x: 0.7345, kind: 'num', hi: 90, label: 'Landing' },
    { key: 'curve_ft', x: 0.833, kind: 'side', hi: 449, label: 'Curve' },
    { key: 'offline_ft', x: 0.9255, kind: 'side', hi: 599, mid: 5, label: 'Offline' }
  ];
  // A cell as the reader sees it: CW by CH pixels, with PX of them across the whole row's width
  // and PY down a row (so the characters keep their shape).
  var CW = 96, CH = 28, PX = 972, PY = 36;

  // ----- The picture -----
  // Grey levels of an RGBA picture, averaged down to W across.
  function greyAt(img, W) {
    var w = img.w, h = img.h, d = img.data, k = Math.max(1, w / W), OW = Math.min(w, W), OH = Math.max(1, Math.round(h / k));
    var tmp = new Float32Array(OW * h), out = new Float32Array(OW * OH), x, y, i, a, b, s, c, t;
    for (y = 0; y < h; y++) for (x = 0; x < OW; x++) {
      a = x * k; b = Math.min(w, a + k); s = 0; c = 0;
      for (i = Math.floor(a); i < b; i++) {
        t = Math.min(b, i + 1) - Math.max(a, i);
        var p = 4 * (y * w + i);
        s += t * (0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]); c += t;
      }
      tmp[y * OW + x] = s / c;
    }
    var ky = h / OH;
    for (y = 0; y < OH; y++) {
      a = y * ky; b = Math.min(h, a + ky);
      for (x = 0; x < OW; x++) {
        s = 0; c = 0;
        for (i = Math.floor(a); i < b; i++) { t = Math.min(b, i + 1) - Math.max(a, i); s += t * tmp[i * OW + x]; c += t; }
        out[y * OW + x] = s / c;
      }
    }
    return { w: OW, h: OH, g: out };
  }

  // ----- The lines between the rows -----
  // How much darker each spot is than the ground just above and just below it, so a thin dark
  // line stands out and an edge or a shadow doesn't. One column for every `step` pixels.
  function valleys(p, step) {
    var w = p.w, h = p.h, g = p.g, nx = Math.floor(w / step), V = new Float32Array(nx * h), col = new Float32Array(h);
    for (var c = 0; c < nx; c++) {
      for (var y = 0; y < h; y++) { var s = 0; for (var i = 0; i < step; i++) s += g[y * w + c * step + i]; col[y] = s / step; }
      for (y = 4; y < h - 4; y++) {
        var mid = Math.min(col[y], (col[y] + col[y - 1]) / 2, (col[y] + col[y + 1]) / 2);
        var v = Math.min((col[y - 3] + col[y - 4]) / 2, (col[y + 3] + col[y + 4]) / 2) - mid;
        V[y * nx + c] = v > 0 ? Math.min(v, 24) : 0;
      }
    }
    return { nx: nx, h: h, V: V, step: step };
  }
  // Straight dark lines running nearly across: [{ y (at the middle), s (slope), n (how much of the
  // width it covers) }], top to bottom.
  function rowLines(v) {
    var nx = v.nx, h = v.h, xm = (nx - 1) / 2, ds = 0.0064 / v.step, ns = 2 * Math.round(0.22 / ds) + 1;
    var best = new Float32Array(h), slope = new Float32Array(h), on = new Uint8Array(nx * h), off = new Int32Array(nx), i, c, y;
    for (i = 0; i < on.length; i++) on[i] = v.V[i] > 5 ? 1 : 0;
    for (var a = 0; a < ns; a++) {
      var s = (a - (ns - 1) / 2) * ds;
      for (c = 0; c < nx; c++) off[c] = Math.round((c - xm) * v.step * s);
      for (y = 0; y < h; y++) {
        var n = 0;
        for (c = 0; c < nx; c += 2) { var yy = y + off[c]; if (yy >= 0 && yy < h) n += on[yy * nx + c]; }
        if (n > best[y]) { best[y] = n; slope[y] = s; }
      }
    }
    var out = [];
    for (y = 2; y < h - 2; y++) {
      var b = best[y], top = b >= 0.11 * nx;
      for (var d = -4; top && d <= 4; d++) { var q = y + d; if (d && q >= 0 && q < h && (best[q] > b || (best[q] === b && d < 0))) top = false; }
      if (top) out.push({ y: y, s: slope[y], n: 2 * b / nx });
    }
    return out;
  }
  // The longest run of evenly spaced ones (their spacing and slope change a little from one to
  // the next when the photo's taken at an angle): [{ k (its number), l }].
  function evenRun(L, h) {
    var best = null;
    function grow(got, d, dir) {
      var a = dir > 0 ? got[got.length - 1] : got[0], b = dir > 0 ? got[got.length - 2] : got[1], miss = 0, k = a.k;
      var dy = (a.l.y - b.l.y) / (a.k - b.k), ds = (a.l.s - b.l.s) / (a.k - b.k);
      for (;;) {
        k += dir;
        var st = k - a.k, py = a.l.y + dy * st, ps = a.l.s + ds * st, c = null;
        if (py < 0 || py >= h) return;
        for (var i = 0; i < L.length; i++) {
          var ey = Math.abs(L[i].y - py), es = Math.abs(L[i].s - ps), e = ey / Math.abs(d) + 12 * es;
          if (ey < 0.16 * Math.abs(dy * st) && es < 0.018 * Math.abs(st) + 0.004 && (!c || e < c.e)) c = { l: L[i], e: e };
        }
        if (!c) { if (++miss > 1) return; continue; }
        miss = 0;
        var n = { k: k, l: c.l };
        dy = (dy + (n.l.y - a.l.y) / (n.k - a.k)) / 2; ds = (ds + (n.l.s - a.l.s) / (n.k - a.k)) / 2;
        a = n;
        if (dir > 0) got.push(n); else got.unshift(n);
      }
    }
    for (var i = 0; i < L.length; i++) for (var j = i + 1; j < L.length; j++) {
      var d = L[j].y - L[i].y;
      if (d < 0.012 * h || d > 0.13 * h || Math.abs(L[j].s - L[i].s) > 0.035) continue;
      var got = [{ k: 0, l: L[i] }, { k: 1, l: L[j] }];
      grow(got, d, 1); grow(got, d, -1);
      var span = got[got.length - 1].k - got[0].k + 1, sc = -0.4 * (span - got.length);
      got.forEach(function (g) { sc += g.l.n; });
      if (!best || sc > best.sc) best = { sc: sc, got: got };
    }
    return best ? best.got : [];
  }
  // Least squares (the normal equations): the x that brings A x closest to b, or null.
  function solve(A, b) {
    var n = A[0].length, M = [], i, j, r;
    for (i = 0; i < n; i++) M.push(new Array(n + 1).fill(0));
    for (r = 0; r < A.length; r++) for (i = 0; i < n; i++) { for (j = 0; j < n; j++) M[i][j] += A[r][i] * A[r][j]; M[i][n] += A[r][i] * b[r]; }
    for (i = 0; i < n; i++) {
      var p = i;
      for (r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      if (Math.abs(M[p][i]) < 1e-14) return null;
      var t = M[i]; M[i] = M[p]; M[p] = t;
      for (r = 0; r < n; r++) { if (r === i) continue; var f = M[r][i] / M[i][i]; for (j = i; j <= n; j++) M[r][j] -= f * M[i][j]; }
    }
    return M.map(function (row, k) { return row[n] / row[k]; });
  }
  // Follows one line closely: the points on it, and where it starts (a) and stops (b).
  function trace(v, l) {
    var nx = v.nx, h = v.h, V = v.V, step = v.step, xm = (nx - 1) / 2 * step, y0 = l.y, s = l.s, pts = [], c;
    function off(q) { return Math.abs(q.y - y0 - s * (q.x - xm)); }
    for (var pass = 0; pass < 3; pass++) {
      var R = pass ? 2 : 4;
      pts = [];
      for (c = 0; c < nx; c++) {
        var py = y0 + s * (c * step - xm), b = 0, by = 0;
        for (var y = Math.max(1, Math.ceil(py - R)); y <= Math.min(h - 2, Math.floor(py + R)); y++) if (V[y * nx + c] > b) { b = V[y * nx + c]; by = y; }
        if (b > 4) {
          var u = V[(by - 1) * nx + c], d = V[(by + 1) * nx + c], den = u - 2 * b + d;
          pts.push({ c: c, x: c * step + (step - 1) / 2, y: by + (den < 0 ? clamp(0.5 * (u - d) / den, -0.5, 0.5) : 0) });
        }
      }
      var P = pts;
      for (var it = 0; it < 2; it++) {
        if (P.length < 8) return null;
        var r = solve(P.map(function (q) { return [1, q.x - xm]; }), P.map(function (q) { return q.y; }));
        if (!r) return null;
        y0 = r[0]; s = r[1];
        P = pts.filter(function (q) { return off(q) < 1.5; });
      }
    }
    pts = pts.filter(function (q) { return off(q) < 1.6; });
    var on = new Float32Array(nx).fill(-1), top = -1, cur = 0, st = 0, a = 0, z = 0;
    pts.forEach(function (q) { on[q.c] = 0.8; });
    for (c = 0; c < nx; c++) { if (cur <= 0) { cur = 0; st = c; } cur += on[c]; if (cur > top) { top = cur; a = st; z = c; } }
    return { y0: y0, s: s, xm: xm, a: a * step, b: z * step + step - 1, pts: pts.filter(function (q) { return q.c >= a && q.c <= z; }) };
  }
  // The side of the table: the straight line x = p + q y through most of the ends.
  function side(P, tol) {
    var best = null, i, j;
    for (i = 0; i < P.length; i++) for (j = i + 1; j < P.length; j++) {
      if (Math.abs(P[j].y - P[i].y) < 12) continue;
      var q = (P[j].x - P[i].x) / (P[j].y - P[i].y), p = P[i].x - q * P[i].y, n = 0, e = 0;
      P.forEach(function (z) { var d = Math.abs(z.x - p - q * z.y); if (d < tol) { n++; e += d; } });
      if (!best || n > best.n || (n === best.n && e < best.e)) best = { p: p, q: q, n: n, e: e };
    }
    if (!best) return null;
    var I = P.filter(function (z) { return Math.abs(z.x - best.p - best.q * z.y) < tol; });
    var r = solve(I.map(function (z) { return [1, z.y]; }), I.map(function (z) { return z.x; }));
    return r ? { p: r[0], q: r[1], n: I.length } : null;
  }
  function endOf(t, right) { var x = right ? t.b : t.a; return { x: x, y: t.y0 + t.s * (x - t.xm) }; }
  // A 3 by 3 map (nine numbers, row by row) applied to a point, and turned round.
  function at(m, x, y) { var w = m[6] * x + m[7] * y + m[8]; return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w }; }
  function invert(m) {
    var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
    var A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C;
    return [A / D, (c * h - b * i) / D, (b * f - c * e) / D, B / D, (a * i - c * g) / D, (c * d - a * f) / D, C / D, (b * g - a * h) / D, (a * e - b * d) / D];
  }
  // The map from the picture to the table: x 0 to 1 along a row, y the line's number.
  function fitTable(T, W, H, L, R) {
    var cx = W / 2, cy = H / 2, sc = W / 2, A = [], b = [];
    function add(x, y, X, Y, w) {
      x = (x - cx) / sc; y = (y - cy) / sc;
      if (X != null) { A.push([w * x, w * y, w, 0, 0, 0, -w * X * x, -w * X * y]); b.push(w * X); }
      if (Y != null) { A.push([0, 0, 0, w * x, w * y, w, -w * Y * x, -w * Y * y]); b.push(w * Y); }
    }
    T.forEach(function (o) {
      var n = o.t.pts.length, st = Math.max(1, Math.floor(n / 40));
      for (var i = 0; i < n; i += st) add(o.t.pts[i].x, o.t.pts[i].y, null, o.k, 0.1);
      var l = endOf(o.t, false), r = endOf(o.t, true);
      add(L.p + L.q * l.y, l.y, 0, null, 3);
      add(R.p + R.q * r.y, r.y, 1, null, 3);
    });
    var g = solve(A, b);
    if (!g) return null;
    return [g[0] / sc, g[1] / sc, g[2] - (g[0] * cx + g[1] * cy) / sc, g[3] / sc, g[4] / sc, g[5] - (g[3] * cx + g[4] * cy) / sc, g[6] / sc, g[7] / sc, 1 - (g[6] * cx + g[7] * cy) / sc];
  }
  // The table in a photo ({ w, h, data: RGBA }): { H (table to photo, in pixels), k0, k1 (the
  // first and last lines found), lines }, or null when there isn't one, or { off: 'left' or
  // 'right' } when the photo cuts off that side of it (so where its columns are can't be told).
  // Row k sits between lines k and k + 1; there can be rows past the last line on either side.
  function findTable(img) {
    var widths = [1200, 1900, 800], t = null, off = null;
    for (var i = 0; i < widths.length && !t; i++) {
      if (i && img.w <= widths[i] && widths[i] > 1200) continue;
      t = findAt(img, widths[i]);
      if (t && t.off) { off = off || t; t = null; }
    }
    return t || off;
  }
  function findAt(img, W) {
    var p = greyAt(img, W), run = evenRun(rowLines(valleys(p, 4)), p.h);
    if (run.length < 3) return null;
    var fine = valleys(p, 2);
    var T = run.map(function (g) { return { k: g.k, t: trace(fine, g.l) }; }).filter(function (o) { return o.t; });
    if (T.length < 3) return null;
    // where the lines stop, short of the photo's edge: one that runs off it doesn't show the side
    var l = T.map(function (o) { return endOf(o.t, false); }), r = T.map(function (o) { return endOf(o.t, true); }), far = p.w - 1;
    var L = side(l.filter(function (q) { return q.x > 3; }), 5), R = side(r.filter(function (q) { return q.x < far - 3; }), 5);
    var cutL = l.filter(function (q) { return q.x <= 3; }).length > (L ? L.n : 0), cutR = r.filter(function (q) { return q.x >= far - 3; }).length > (R ? R.n : 0);
    if (cutL || cutR) { // still the list's rows by their height? (a row is about 27 times as wide)
      var n = T.length - 1, row = (T[n].t.y0 - T[0].t.y0) / (T[n].k - T[0].k);
      return p.w > 9 * row && p.w < 42 * row ? { off: cutL ? 'left' : 'right' } : null;
    }
    if (!L || !R) return null;
    var good = T.filter(function (o, i) {
      return Math.abs(l[i].x - Math.max(0, L.p + L.q * l[i].y)) < 14 && Math.abs(r[i].x - Math.min(far, R.p + R.q * r[i].y)) < 14;
    });
    if (good.length < 3) return null;
    var G = fitTable(good, p.w, p.h, L, R);
    if (!G) return null;
    var H = invert(G), k = img.w / p.w, k0 = good[0].k, k1 = good[good.length - 1].k;
    // its shape: a row is about 27 times as wide as it's tall
    var a = at(H, 0, (k0 + k1) / 2), b = at(H, 1, (k0 + k1) / 2), c = at(H, 0.5, k0), d = at(H, 0.5, k1);
    var wide = Math.hypot(b.x - a.x, b.y - a.y), tall = Math.hypot(d.x - c.x, d.y - c.y) / (k1 - k0);
    if (!(wide / tall > 17 && wide / tall < 42) || wide < 0.25 * p.w) return null;
    // in the photo's own pixels (their middles are at whole numbers)
    var S = [k, 0, (k - 1) / 2, 0, k, (k - 1) / 2, 0, 0, 1];
    H = [0, 1, 2].reduce(function (o, r) { for (var j = 0; j < 3; j++) o.push(S[3 * r] * H[j] + S[3 * r + 1] * H[3 + j] + S[3 * r + 2] * H[6 + j]); return o; }, []);
    return { H: H, k0: k0, k1: k1, lines: good.length };
  }

  // ----- A cell, cut out flat -----
  // w by h RGB pixels round the point (X, Y) of the table, `zoom` of them for each of the
  // reader's (more for a picture to look at). Outside the photo is black.
  function patch(img, H, X, Y, w, h, zoom) {
    var d = img.data, W = img.w, out = new Float32Array(w * h * 3), o = 0;
    zoom = zoom || 1;
    for (var i = 0; i < h; i++) for (var j = 0; j < w; j++, o += 3) for (var q = 0; q < 4; q++) {
      var tx = X + (j + 0.25 + 0.5 * (q & 1) - w / 2) / (PX * zoom), ty = Y + (i + 0.25 + 0.5 * (q >> 1) - h / 2) / (PY * zoom);
      var z = H[6] * tx + H[7] * ty + H[8], x = (H[0] * tx + H[1] * ty + H[2]) / z, y = (H[3] * tx + H[4] * ty + H[5]) / z;
      if (!(x >= 0 && y >= 0 && x < W - 1.001 && y < img.h - 1.001)) continue;
      var x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, p = 4 * (y0 * W + x0), r = p + 4 * W;
      var a = 0.25 * (1 - fx) * (1 - fy), b = 0.25 * fx * (1 - fy), c = 0.25 * (1 - fx) * fy, e = 0.25 * fx * fy;
      out[o] += a * d[p] + b * d[p + 4] + c * d[r] + e * d[r + 4];
      out[o + 1] += a * d[p + 1] + b * d[p + 5] + c * d[r + 1] + e * d[r + 5];
      out[o + 2] += a * d[p + 2] + b * d[p + 6] + c * d[r + 2] + e * d[r + 6];
    }
    return out;
  }
  // look: { x, y (a nudge, in the reader's pixels), z (a little closer or further) }
  function cell(img, table, k, col, look) {
    look = look || NOLOOK;
    return patch(img, table.H, COLS[col].x + look.x / PX, k + 0.5 + look.y / PY, CW, CH, look.z);
  }
  var NOLOOK = { x: 0, y: 0, z: 1 };
  // the nudges tried on a cell the first look wasn't sure of
  var AGAIN = [{ x: -3, y: -1, z: 1.05 }, { x: 3, y: 1, z: 1.05 }, { x: -1.5, y: 1.2, z: 0.95 }, { x: 1.5, y: -1.2, z: 0.95 }];

  // ----- Reading a cell -----
  // The network: four small convolutions, then what each of 48 thin slices of the cell shows
  // (a character, or nothing). The weights are in js/photo-net.js.
  function unpack(net) {
    var bin = typeof atob === 'function' ? atob(net.data) : Buffer.from(net.data, 'base64').toString('binary'), o = 0;
    return net.layers.map(function (l) {
      var n = l.k[0] * l.k[1] * l.k[2] * l.k[3], out = l.k[3], W = new Float32Array(n), b = new Float32Array(out), i;
      for (i = 0; i < n; i++) W[i] = ((bin.charCodeAt(o++) << 24) >> 24) * l.w[i % out];
      for (i = 0; i < out; i++) b[i] = l.b[i];
      return { kh: l.k[0], kw: l.k[1], ci: l.k[2], co: out, W: W, b: b };
    });
  }
  // One convolution of an h by w by ci block, then (unless last) a cut at zero.
  function conv(x, h, w, L, padY, padX, last) {
    var ci = L.ci, co = L.co, kh = L.kh, kw = L.kw, W = L.W, oh = h + 2 * padY - kh + 1, ow = w + 2 * padX - kw + 1, out = new Float32Array(oh * ow * co), i, o;
    for (i = 0; i < out.length; i += co) for (o = 0; o < co; o++) out[i + o] = L.b[o];
    for (var y = 0; y < h; y++) for (var xx = 0; xx < w; xx++) for (var c = 0; c < ci; c++) {
      var a = x[(y * w + xx) * ci + c];
      if (a === 0) continue;
      for (var ky = 0; ky < kh; ky++) {
        var oy = y + padY - ky;
        if (oy < 0 || oy >= oh) continue;
        for (var kx = 0; kx < kw; kx++) {
          var ox = xx + padX - kx;
          if (ox < 0 || ox >= ow) continue;
          var bo = (oy * ow + ox) * co, bw = ((ky * kw + kx) * ci + c) * co;
          for (o = 0; o < co; o++) out[bo + o] += a * W[bw + o];
        }
      }
    }
    if (!last) for (i = 0; i < out.length; i++) if (out[i] < 0) out[i] = 0;
    return { x: out, h: oh, w: ow };
  }
  // The biggest of each ph by pw block.
  function pool(p, co, ph, pw) {
    var oh = Math.floor(p.h / ph), ow = Math.floor(p.w / pw), out = new Float32Array(oh * ow * co).fill(-Infinity);
    for (var y = 0; y < oh * ph; y++) for (var x = 0; x < ow * pw; x++) {
      var i = (y * p.w + x) * co, o = (Math.floor(y / ph) * ow + Math.floor(x / pw)) * co;
      for (var c = 0; c < co; c++) if (p.x[i + c] > out[o + c]) out[o + c] = p.x[i + c];
    }
    return { x: out, h: oh, w: ow };
  }
  // What each slice shows: { T slices, K characters, p: T by K chances }. Each cell is set to its
  // own light first, so a cell in glare and one in shadow look alike. can: which characters this
  // column could hold (a letter after a number is only a smudge).
  function look(px, layers, can) {
    var n = CW * CH, m = [0, 0, 0], v = 0, x = new Float32Array(n * 3), i, c;
    for (i = 0; i < n * 3; i++) m[i % 3] += px[i];
    for (c = 0; c < 3; c++) m[c] /= n;
    for (i = 0; i < n * 3; i++) { x[i] = px[i] - m[i % 3]; v += x[i] * x[i]; }
    v = Math.sqrt(v / (n * 3)) + 6;
    for (i = 0; i < n * 3; i++) x[i] /= v;
    var L = layers, p = pool(conv(x, CH, CW, L[0], 1, 1), L[0].co, 2, 2);
    p = pool(conv(p.x, p.h, p.w, L[1], 1, 1), L[1].co, 2, 1);
    p = pool(conv(p.x, p.h, p.w, L[2], 1, 1), L[2].co, 2, 1);
    p = conv(p.x, p.h, p.w, L[3], 0, 1);
    p = conv(p.x, p.h, p.w, L[4], 0, 0, true);
    var T = p.w, K = L[4].co, out = new Float64Array(T * K);
    for (var t = 0; t < T; t++) {
      var top = -Infinity, s = 0;
      for (c = 0; c < K; c++) if (!can || can[c]) top = Math.max(top, p.x[t * K + c]);
      for (c = 0; c < K; c++) s += out[t * K + c] = !can || can[c] ? Math.exp(p.x[t * K + c] - top) : 0;
      for (c = 0; c < K; c++) out[t * K + c] /= s;
    }
    return { T: T, K: K, p: out };
  }
  // The chance the slices spell this word (every way of spreading its characters over them, with
  // nothing between: CTC). word: character numbers.
  function chance(o, word) {
    var n = 2 * word.length + 1, a = new Float64Array(n), T = o.T, K = o.K, p = o.p, s, t;
    a[0] = p[0]; if (n > 1) a[1] = p[word[0]];
    for (t = 1; t < T; t++) {
      var at0 = t * K;
      for (s = n - 1; s >= 0; s--) {
        var v = a[s] + (s > 0 ? a[s - 1] : 0);
        if (s & 1) { var ch = word[s >> 1]; if (s > 1 && word[(s >> 1) - 1] !== ch) v += a[s - 2]; a[s] = v * p[at0 + ch]; } else a[s] = v * p[at0];
      }
    }
    return n > 1 ? a[n - 1] + a[n - 2] : a[0];
  }

  // Where a number's digits sit: { x: the middle of the first and last, in the reader's pixels from
  // the cell's middle, gap: the widest step from one to the next }. The likeliest way for the slices
  // to spell the word says which of them each character takes up.
  function digitsAt(o, word, text) {
    var n = 2 * word.length + 1, T = o.T, K = o.K, a = new Float64Array(n).fill(-Infinity), back = [], sum = [], s, t;
    function lp(t, s) { return Math.log(Math.max(o.p[t * K + (s & 1 ? word[s >> 1] : 0)], 1e-12)); }
    a[0] = lp(0, 0); a[1] = lp(0, 1);
    for (t = 1; t < T; t++) {
      var b = new Int8Array(n), z = new Float64Array(n);
      for (s = 0; s < n; s++) {
        var v = a[s], k = 0;
        if (s > 0 && a[s - 1] > v) { v = a[s - 1]; k = 1; }
        if ((s & 1) && s > 1 && word[s >> 1] !== word[(s >> 1) - 1] && a[s - 2] > v) { v = a[s - 2]; k = 2; }
        z[s] = v + lp(t, s); b[s] = k;
      }
      a = z; back.push(b);
    }
    s = a[n - 1] > a[n - 2] ? n - 1 : n - 2;
    for (t = T - 1; t >= 0; t--) {
      if (s & 1) { var q = sum[s >> 1] || (sum[s >> 1] = { lo: t, hi: t }); q.lo = t; }
      if (t) s -= back[t - 1][s];
    }
    var at0 = [], gap = 0;
    sum.forEach(function (q, i) {
      if (!/\d/.test(text[i])) return;
      var up = 0, w = 0;
      for (t = Math.max(0, q.lo - 1); t <= Math.min(T - 1, q.hi + 1); t++) { var p = o.p[t * K + word[i]]; up += t * p; w += p; }
      at0.push((w ? up / w : (q.lo + q.hi) / 2) * CW / T + CW / T / 2 - CW / 2);
    });
    at0.forEach(function (x, i) { if (i) gap = Math.max(gap, x - at0[i - 1]); });
    return at0.length ? { x: (at0[0] + at0[at0.length - 1]) / 2, gap: gap } : null;
  }

  // The characters each kind of cell could hold.
  var HOLDS = { time: '0123456789:APM', club: '0123456789APMWDRHYSGLI', num: '0123456789', side: '0123456789<>' };
  // Everything each kind of cell could show: [{ t: its text, w: its characters, v: its value }].
  // The arrows are < (left) and > (right), and capitals stand for either case. bare: a curve or
  // offline number whose arrow isn't there to see (only 0 goes without one).
  var CLUBS = ['DR', 'PW', 'GW', 'SW', 'LW', 'AW'];
  (function () { for (var n = 2; n <= 9; n++) { CLUBS.push(n + 'I', n + 'W'); if (n < 8) CLUBS.push(n + 'HY'); } })();
  var CLUB_NAMES = { DR: 'Driver', PW: 'PW', GW: 'GW', SW: 'SW', LW: 'LW', AW: 'GW' };
  function clubOf(t) { return CLUB_NAMES[t] || t.toLowerCase(); }
  function words(chars) {
    var ix = {}, W = {}, i, h, m;
    for (i = 0; i < chars.length; i++) ix[chars[i]] = i;
    function add(k, t, v, bare) { (W[k] = W[k] || []).push({ t: t, w: t.split('').map(function (c) { return ix[c]; }), v: v, bare: !!bare }); }
    function two(n) { return (n < 10 ? '0' : '') + n; }
    for (h = 0; h < 24; h++) for (m = 0; m < 60; m++) {
      add('time', (h % 12 || 12) + ':' + two(m) + (h < 12 ? 'AM' : 'PM'), two(h) + ':' + two(m));
      if (h > 12) add('time', h + ':' + two(m), two(h) + ':' + two(m));
    }
    CLUBS.forEach(function (c) { add('club', c, clubOf(c)); });
    for (i = 0; i <= 599; i++) { add('num', String(i), i); add('side', String(i), i, i > 0); add('side', '<' + i, -i || 0); add('side', i + '>', i); }
    return W;
  }
  // What a cell says: { v (its value), t (its text), p (how sure, 0 to 1), alts: the runners-up,
  // at: where its digits sit (digitsAt) }. p is the chance of that value among everything the
  // column could show, less when the reader saw something that spells none of them (a smudge, or
  // nothing at all). looks: the same cell seen once or a few times (px from cell()), averaged.
  var ALTS = 5;
  function readCell(looks, col, R) {
    if (!Array.isArray(looks)) looks = [looks];
    var list = R.words[col.kind], by = {}, sum = 0, none = 0, n = looks.length, first = null;
    looks.forEach(function (px) {
      var o = look(px, R.layers, R.can[col.kind]);
      first = first || o;
      none += chance(o, []) / n;
      for (var i = 0; i < list.length; i++) {
        var q = list[i];
        if (col.hi != null && Math.abs(q.v) > col.hi) continue;
        var c = chance(o, q.w) / n, k = q.v + (q.bare ? '?' : ''), e = by[k]; // "0", "<0" and "0>" all say zero
        sum += c;
        if (!e) by[k] = { v: q.v, t: q.t, w: q.w, bare: q.bare, c: c, top: c }; else { e.c += c; if (c > e.top) { e.top = c; e.t = q.t; e.w = q.w; } }
      }
    });
    var all = Object.keys(by).map(function (x) { return by[x]; }).sort(function (x, y) { return y.c - x.c; }).slice(0, ALTS);
    var total = Math.max(sum, 1e-30), seen = clamp(sum / Math.max(1 - none, 1e-6), 0, 1), top = all[0];
    var out = {
      v: top.v, t: top.t, p: top.c / total * Math.min(1, 1.25 * seen) * (1 - none), none: none, alts: [],
      at: col.kind === 'num' || col.kind === 'side' ? digitsAt(first, top.w, top.t) : null
    };
    // with no arrow to see, it's as likely left as right: he says which
    if (top.bare) { out.p = Math.min(out.p / 2, 0.45); out.hid = 'arrow'; out.alts.push({ v: -top.v, t: '<' + top.v, p: out.p }); }
    all.slice(1).forEach(function (x) {
      var p = x.c / total;
      if (p > 1e-5 && ![out].concat(out.alts).some(function (y) { return y.v === x.v; })) out.alts.push({ v: x.v, t: x.t, p: p });
    });
    return out;
  }
  var ready = null;
  function reader() {
    if (ready) return ready;
    var can = {};
    Object.keys(HOLDS).forEach(function (k) { can[k] = NET.chars.split('').map(function (c, i) { return i === 0 || HOLDS[k].indexOf(c) >= 0; }); });
    return (ready = { layers: unpack(NET), words: words(NET.chars), can: can });
  }

  // ----- A row -----
  // Where the list's bright rows give way to the dark edge of the screen, in the reader's lines
  // of row k: a row cut off through its numbers can't be trusted ("7" and "1" look alike with
  // their feet gone). lines: how bright each line is, from the columns' cells.
  var DIGITS = [7, 20]; // the lines the characters take up
  function lightLines(cells) {
    var out = [];
    for (var i = 0; i < CH; i++) {
      var a = [];
      for (var c = 2; c < 8; c++) for (var j = 0; j < CW; j += 3) { var o = 3 * (i * CW + j); a.push(0.299 * cells[c][o] + 0.587 * cells[c][o + 1] + 0.114 * cells[c][o + 2]); }
      a.sort(function (x, y) { return x - y; });
      out.push(a[a.length >> 1]);
    }
    return out;
  }
  function cutOff(cells) {
    var m = lightLines(cells), mid = m.slice(8, 15).sort(function (x, y) { return x - y; })[3], i;
    for (i = 15; i < DIGITS[1]; i++) if (m[i] < 0.6 * mid) return 'bottom';
    for (i = 13; i > DIGITS[0]; i--) if (m[i] < 0.6 * mid) return 'top';
    return '';
  }
  // Row k of the table: { k, cells: [a readCell for each column], cut }, or null when there's no
  // shot there (the list's heading, the edge of the screen, an empty line).
  function readRow(img, table, k, R) {
    R = R || reader();
    var px = [], cells = [];
    function get(c) { if (!cells[c]) { px[c] = cell(img, table, k, c); cells[c] = readCell(px[c], COLS[c], R); } return cells[c]; }
    // a shot has a time, or at least numbers under most of the plain columns
    if (get(0).p < 0.5 && [3, 4, 6].filter(function (c) { return get(c).p > 0.7; }).length < 2) return null;
    COLS.forEach(function (c, i) { get(i); });
    if (cells.filter(function (c) { return c.p > 0.5; }).length < 5) return null;
    var cut = cutOff(px);
    // a few more looks at any cell the first one wasn't sure of
    if (!cut) COLS.forEach(function (c, i) {
      if (cells[i].p < SURE) cells[i] = readCell([px[i]].concat(AGAIN.map(function (l) { return cell(img, table, k, i, l); })), c, R);
    });
    return { k: k, cells: cells, cut: cut };
  }
  // The rows worth trying: between the lines found, and a few past each end (a row whose own line
  // is hidden, or that's scrolled half under the heading).
  function rowsToTry(table) {
    if (!table || table.off) return [];
    var out = [];
    for (var k = table.k0 - 4; k < table.k1 + 4; k++) out.push(k);
    return out;
  }

  // ----- Do a shot's numbers go together? -----
  // Each of the six numbers follows from the other five closely (carry to within a yard or two,
  // launch and landing to within a degree), so a misread digit stands out. FIT holds a least
  // squares fit on the logs of the others, from the family's Toptracer shots.
  var SIX = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg'];
  function expected(vals, i) {
    var f = NET.fit && NET.fit[i], z = [], s, n = 1, a, b;
    if (!f) return null;
    for (a = 0; a < 6; a++) if (a !== i) z.push(Math.log(Math.max(vals[a], 0) + 4));
    s = f[0];
    for (a = 0; a < 5; a++) { s += f[n++] * z[a]; for (b = a; b < 5; b++) s += f[n++] * z[a] * z[b]; }
    return s;
  }

  // How each number on a row compares with what the other five say it should be: [{ i (in SIX),
  // off (how far), z (that against its usual miss) }]; null when a number's missing.
  function misfits(vals) {
    if (!NET.fit || vals.some(function (v) { return !isNum(v); })) return null;
    return SIX.map(function (key, i) { var off = vals[i] - expected(vals, i); return { key: key, off: off, z: Math.abs(off) / NET.miss[i] }; });
  }
  // The chance of a shot's six numbers together, on a scale only good for comparing two readings
  // of the same row. Heavy tails: a topped or fat shot fits the usual pattern less well.
  function together(vals) {
    var m = misfits(vals);
    return m ? m.reduce(function (t, o) { return t - 0.8 * Math.log(1 + o.z * o.z / 3); }, 0) : 0;
  }

  // ----- Settling a row -----
  var SURE = 0.97;   // sure enough on its own
  var ODD = 6;       // this many usual misses off what the rest of the shot says: worth a look
  var FITS = 3;      // and within this many, near enough to vouch for a number that wasn't clear
  // Each cell of a row gets ok: true (sure) or false (ask), with why. A cell the reader wasn't
  // sure of is settled by the rest of the shot when that clearly picks one reading.
  function settle(row) {
    var c = row.cells, at0 = SIX.map(function (k) { return COLS.findIndex(function (q) { return q.key === k; }); });
    c.forEach(function (q) { q.ok = q.mine || q.p >= SURE; q.why = q.ok ? '' : q.hid || 'unclear'; });
    var weak = at0.filter(function (i) { return !c[i].ok; });
    function vals(i, v) { return at0.map(function (j) { return j === i ? v : c[j].v; }); }
    // two or more unclear numbers can't vouch for each other
    if (weak.length === 1 && NET.fit) {
      var i = weak[0], opts = [{ v: c[i].v, t: c[i].t, p: c[i].p }].concat(c[i].alts), sum = 0;
      opts.forEach(function (o) { o.w = Math.max(o.p, 1e-6) * Math.exp(together(vals(i, o.v))); sum += o.w; });
      opts.sort(function (a, b) { return b.w - a.w; });
      var m = misfits(vals(i, opts[0].v));
      if (opts[0].p > 0.02 && opts[0].w / sum > 0.985 && m.every(function (o) { return o.z < FITS; })) {
        c[i].v = opts[0].v; c[i].t = opts[0].t; c[i].p = Math.max(c[i].p, SURE); c[i].ok = true; c[i].why = ''; c[i].settled = true;
      }
    }
    // numbers he's checked himself aren't questioned again
    if (at0.every(function (i) { return c[i].ok; }) && !row.sure) odd(row, at0);
    return row;
  }
  // A row whose numbers don't go together, marked on the one furthest off (the page asks about the
  // whole row: which number is wrong isn't certain).
  function odd(row, at0) {
    var c = row.cells, now = at0.map(function (i) { return c[i].v; }), m = misfits(now);
    if (c[at0[1]].v < c[at0[0]].v - 1) flag(at0[1], 'short');
    if (!m || !m.some(function (o) { return o.z >= ODD; })) return;
    var worst = m.map(function (o, i) { return { i: i, z: o.z }; }).sort(function (a, b) { return b.z - a.z; });
    flag(at0[worst[0].i], 'odd');
    function flag(i, why) { if (!c[i].mine) { c[i].ok = false; c[i].why = why; } }
  }

  // ----- A digit lost in the glare -----
  // The screen centres its numbers, so one with a digit hidden sits off to a side: "◀ 49" with only
  // the 4 showing. Each photo's columns set their own middles, a straight line down each (the table
  // is never found perfectly square). A number off it, or with a hole in it, isn't trusted: hid is
  // 'digit'. Over 2,000 numbers read whole, none sat more than 2.0 off; a lost digit makes it 4.
  var OFF = 2.3, FAR = 3.3, HOLE = 12;
  function middle(a) { return a.slice().sort(function (x, y) { return x - y; })[a.length >> 1]; }
  function centred(rows) {
    var every = [];
    function sits(r, c) { var q = r.cells[c]; return q.at && !q.mine && q.p > 0.9 && !r.cut ? q.at.x - (COLS[c].mid || 0) : null; }
    rows.forEach(function (r) { COLS.forEach(function (q, c) { var x = sits(r, c); if (x != null) every.push(x); }); });
    COLS.forEach(function (q, c) {
      var P = rows.map(function (r) { return { k: r.k, x: sits(r, c) }; }).filter(function (o) { return o.x != null; }), a, b = 0, far = OFF;
      if (P.length >= 5) { // the middle slope between any two, then the middle height
        var S = [];
        P.forEach(function (u, i) { P.slice(i + 1).forEach(function (v) { if (u.k !== v.k) S.push((v.x - u.x) / (v.k - u.k)); }); });
        b = S.length ? middle(S) : 0;
        a = middle(P.map(function (o) { return o.x - b * o.k; }));
      } else if (every.length >= 8) { a = middle(every); far = FAR; } else return;
      rows.forEach(function (r) {
        var z = r.cells[c];
        if (!z.at || z.mine || z.v == null) return;
        if (Math.abs(z.at.x - (q.mid || 0) - a - b * r.k) > far || z.at.gap > HOLE) { z.p = Math.min(z.p, 0.3); z.hid = z.hid || 'digit'; }
      });
    });
    return rows;
  }

  // ----- Joining the photos -----
  // Two readings of one cell, from two photos (his own answer beats both).
  function best2(a, b) {
    if (a.mine || b.mine) return Object.assign({}, a.mine ? a : b);
    var same = String(a.v) === String(b.v), hi = a.p >= b.p ? a : b, lo = hi === a ? b : a, o = Object.assign({}, hi);
    // a number with a digit or its arrow hidden in one photo says nothing against the whole one in the other
    o.p = same ? 1 - (1 - a.p) * (1 - b.p) : lo.hid && !hi.hid ? hi.p : hi.p * (1 - 0.9 * lo.p);
    if (o.p >= SURE) o.hid = '';
    return o;
  }
  // Whether two rows could be the same shot: how many cells match, and whether any two clear
  // ones differ.
  function matchRows(a, b) {
    var same = 0, clash = 0;
    a.cells.forEach(function (x, i) {
      var y = b.cells[i];
      if (String(x.v) === String(y.v)) same++;
      else if (x.p > 0.9 && y.p > 0.9 && !a.cut && !b.cut) clash++;
    });
    return { same: same, clash: clash };
  }
  function timeOf(r) { return r.cells[0].p > 0.5 ? r.cells[0].v : null; }
  function timesOf(rows) { return rows.map(timeOf).filter(Boolean).sort(); }
  // Every photo's rows as one list, newest first (the way the screen lists them). A photo taken
  // after scrolling a little shows some rows again: they're counted once, and each cell keeps its
  // clearer reading. pages: [{ rows }] in any order; they're left as they are (each row of the
  // list has from: the photos' rows it came from, so an answer can be kept with them).
  // -> { rows, repeats (how many were seen twice), gaps: [{ from, to }] (the times either side of
  //    a join with no row in common, where a shot could be missing), mixed: [[page, page]] (two
  //    photos of the same minutes with no shot in common: two people's, most likely) }
  function joinPages(pages) {
    var P = [];
    pages.forEach(function (p, i) {
      if (!p.rows.length) return;
      var rows = settleTimes(centred(p.rows.map(function (r) { return Object.assign({}, r, { from: [r], cells: r.cells.map(function (c) { return Object.assign({}, c); }) }); })));
      var t = timesOf(rows);
      P.push({ i: i, rows: rows, t: t[t.length >> 1] || '', lo: t[0] || '', hi: t[t.length - 1] || '' });
    });
    P.sort(function (a, b) { return a.t < b.t ? 1 : a.t > b.t ? -1 : a.i - b.i; });
    var list = [], gaps = [], mixed = [], repeats = 0;
    P.forEach(function (p, n) {
      if (!n) { list = p.rows; return; }
      var hit = null;
      for (var d = 0; d < list.length; d++) {
        var m = Math.min(list.length - d, p.rows.length), clash = 0, same = 0, full = 0;
        for (var i = 0; i < m; i++) { var q = matchRows(list[d + i], p.rows[i]); clash += q.clash; same += q.same; if (q.same >= 8) full++; }
        // nearly every cell of the rows in common has to match
        if (full && clash <= m / 4 && same / m >= 7.5 && (!hit || same > hit.same)) hit = { d: d, m: m, same: same };
      }
      if (!hit) {
        var up = timesOf(list);
        if (up.length && p.hi && mins(p.hi) - mins(up[0]) >= 2) mixed.push([P[n - 1].i, p.i]);
        else gaps.push({ from: p.hi || null, to: up[0] || null });
        list = list.concat(p.rows);
        return;
      }
      for (var j = 0; j < hit.m; j++) {
        var a = list[hit.d + j], b = p.rows[j], whole = a.cut && !b.cut ? b : !a.cut && b.cut ? a : null;
        list[hit.d + j] = Object.assign({}, whole || a, { from: a.from.concat(b.from), twice: true, off: a.off || b.off },
          whole ? null : { cells: a.cells.map(function (c, k) { return best2(c, b.cells[k]); }) });
        repeats++;
      }
      list = list.concat(p.rows.slice(hit.m));
    });
    return { rows: list, repeats: repeats, gaps: gaps, mixed: mixed };
  }
  // The photos' rows joined and settled: what the page shows. known: the clubs he has.
  function readList(pages, known) {
    var j = joinPages(pages);
    j.rows.forEach(settle);
    settleTimes(j.rows);
    settleClubs(j.rows, known);
    return j;
  }
  // Whether one photo's list has these ten columns. With others (Hang time among them, say, or some
  // cut off) the numbers sit somewhere else, so most rows hold three or more it can't make out,
  // where glare spoils one here and there.
  function tenColumns(rows) {
    var whole = readList([{ rows: rows }]).rows.filter(function (r) { return !r.cut; });
    return 2 * whole.filter(function (r) { return r.cells.filter(function (c) { return !c.ok; }).length > 2; }).length <= whole.length;
  }

  // ----- What the rest of the list says -----
  // Settles one column from the top of the list to the bottom: each row's readings, weighed by how
  // likely each is on its own (odds) and after the one above it (link), so the rows around an
  // unclear one help read it (the forward-backward sums). Sets v, p, ok and why.
  function settleDown(rows, col, odds, link) {
    if (!rows.length) return rows;
    var S = rows.map(function (r) {
      var c = r.cells[col];
      if (c.mine) return [{ v: c.v, t: c.t, w: 1 }];
      return [{ v: c.v, t: c.t, p: c.p }].concat(c.alts).map(function (o) { return { v: o.v, t: o.t, w: Math.max(o.p, 1e-7) * odds(o.v, r) }; });
    });
    function norm(a) { var t = a.reduce(function (x, y) { return x + y; }, 0) || 1; return a.map(function (x) { return x / t; }); }
    var F = [norm(S[0].map(function (o) { return o.w; }))], B = [], n = rows.length, i;
    for (i = 1; i < n; i++) F.push(norm(S[i].map(function (o) { return o.w * S[i - 1].reduce(function (t, q, j) { return t + F[i - 1][j] * link(q.v, o.v); }, 0); })));
    B[n - 1] = S[n - 1].map(function () { return 1; });
    for (i = n - 2; i >= 0; i--) B[i] = norm(S[i].map(function (o) { return S[i + 1].reduce(function (t, q, j) { return t + link(o.v, q.v) * q.w * B[i + 1][j]; }, 0); }));
    rows.forEach(function (r, k) {
      var c = r.cells[col], P = norm(F[k].map(function (f, j) { return f * B[k][j]; })), b = 0;
      P.forEach(function (p, j) { if (p > P[b]) b = j; });
      var was = c.p >= SURE && b === 0, o = S[k][b];
      c.settled = !was && P[b] >= SURE;
      // the runners-up, as they stand now
      c.alts = S[k].map(function (q, j) { return { v: q.v, t: q.t, p: P[j] }; }).filter(function (q, j) { return j !== b && q.p > 1e-4; }).sort(function (x, y) { return y.p - x.p; });
      c.v = o.v; c.t = o.t; c.p = P[b]; c.ok = P[b] >= SURE; c.why = c.ok ? '' : 'unclear';
    });
    return rows;
  }
  // The times: they never go up as the list goes down, one shot follows another within minutes,
  // and nobody's at the range in the small hours (which settles AM from PM).
  function mins(v) { return +v.slice(0, 2) * 60 + +v.slice(3); }
  function settleTimes(rows) {
    settleDown(rows, 0, function (v) { var h = +v.slice(0, 2); return h >= 6 && h < 22 ? 1 : h === 5 || h === 22 ? 0.2 : 0.01; },
      function (a, b) { var m = mins(a) - mins(b); return m < 0 ? 1e-5 : 1 / (1 + Math.pow(m / 15, 2)); });
    rows.forEach(function (r, i) {
      var up = i ? rows[i - 1].cells[0].v : null, c = r.cells[0];
      if (!c.mine && (up && c.v > up || c.v < '05:00' || c.v >= '23:00')) { c.ok = false; c.why = 'order'; }
    });
    return rows;
  }
  // The clubs: hit in runs, mostly ones he has (known: { club: true }), and each launches the ball
  // in its own range (a 5 wood never climbs like a sand wedge, which is all that tells "5w" from
  // "Sw" in a glare). Launch, in degrees: [usual, how much it varies].
  function launchOf(club) {
    var n = +club[0];
    return club === 'Driver' ? [13, 6] : /w$/.test(club) ? [14, 6] : /hy$/.test(club) ? [17, 6] : /i$/.test(club) ? [12 + 1.7 * n, 6] : club === 'PW' ? [31, 7] : [37, 9];
  }
  function settleClubs(rows, known) {
    var L = SIX.indexOf('launch_deg'), at0 = COLS.findIndex(function (q) { return q.key === SIX[L]; });
    return settleDown(rows, 1, function (v, r) {
      var l = r.cells[at0], u = launchOf(v), z = l.p > 0.9 ? (l.v - u[0]) / u[1] : 0;
      return (known && !known[v] ? 0.1 : 1) / Math.pow(1 + z * z / 3, 2);
    }, function (a, b) { return a === b ? 1 : 0.05; });
  }
  // The rows as shots, oldest first, in the tracker's own keys.
  function toShots(rows) {
    return rows.slice().reverse().map(function (r) { var s = {}; COLS.forEach(function (c, i) { s[c.key] = r.cells[i].v; }); return s; });
  }

  // ----- In words -----
  function clock(t) { return t ? (+t.slice(0, 2) % 12 || 12) + t.slice(2) + (+t.slice(0, 2) < 12 ? ' AM' : ' PM') : ''; }
  function and(a) { return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || ''; }
  // Where a shot could be missing between two photos: "1:05 PM", or "1:05 PM–1:08 PM".
  function gapText(g) { var a = clock(g.from), b = clock(g.to); return !a || !b ? a || b || 'no time' : a === b ? a : a + '–' + b; }
  // Whether a row stays out of the session: he left it out, or the edge of the photo cut it off
  // (until he puts it back).
  function leftOut(r) { return r.off === true || (!!r.cut && r.off !== false); }
  // What the session's notes say about where its shots came from. list: readList's; photos: how
  // many had the list in them.
  function sessionNotes(list, photos) {
    var t = timesOf(list.rows.filter(function (r) { return !leftOut(r); })), out = [], n = list.gaps.length, gone = list.rows.filter(leftOut);
    out.push('From ' + (photos === 1 ? 'one “All shots” photo' : photos + ' “All shots” photos') + (t.length ? ' covering ' + clock(t[0]) + '–' + clock(t[t.length - 1]) : '') + ', read by the tracker' +
      (list.repeats ? ', with ' + (list.repeats === 1 ? 'the one row two photos share' : 'the ' + list.repeats + ' rows two photos share') + ' added once' : '') + '.');
    if (n) out.push('No row shows up in two photos at ' + (n === 1 ? 'one join' : n + ' joins') + ' (' + and(list.gaps.map(gapText)) + '), so a shot could be missing there.');
    if (gone.length) out.push('Left out: ' + and(gone.map(function (r) { return (clock(r.cells[0].v) || 'no time') + ' ' + r.cells[1].v + (r.off === true ? '' : ' (cut off at the edge of the photo)'); })) + '.');
    out.push('This screen has no hang time column, so hang time isn’t recorded.');
    return out;
  }

  // ----- When the photo was taken -----
  // The date and time a phone writes into its photos (EXIF DateTimeOriginal), as
  // { date: 'YYYY-MM-DD', time: 'HH:MM' }, or null (a screenshot, or a photo sent through an app
  // that strips it). bytes: the start of the file.
  function takenAt(bytes) {
    var n = bytes.length, i, t = -1;
    function is(at0, str) { for (var j = 0; j < str.length; j++) if (bytes[at0 + j] !== str.charCodeAt(j)) return false; return true; }
    for (i = 0; i < n - 16 && t < 0; i++) {
      if (bytes[i] === 69 && is(i, 'Exif\0\0') && (is(i + 6, 'II') || is(i + 6, 'MM'))) t = i + 6;       // JPEG, HEIC
      else if (bytes[i] === 101 && is(i, 'eXIf') && (is(i + 4, 'II') || is(i + 4, 'MM'))) t = i + 4;     // PNG
    }
    if (t < 0) return null;
    var le = bytes[t] === 73;
    function u16(o) { return le ? bytes[o] | bytes[o + 1] << 8 : bytes[o] << 8 | bytes[o + 1]; }
    function u32(o) { return le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2); }
    function tags(at0, want) {
      var out = {};
      if (at0 + 2 > n) return out;
      for (var c = u16(at0), j = 0; j < c && at0 + 14 + 12 * j <= n; j++) { var e = at0 + 2 + 12 * j; if (want.indexOf(u16(e)) >= 0) out[u16(e)] = u32(e + 8); }
      return out;
    }
    var a = tags(t + u32(t + 4), [0x8769, 0x0132]), b = a[0x8769] ? tags(t + a[0x8769], [0x9003, 0x9004]) : {};
    var o = b[0x9003] || b[0x9004] || a[0x0132];
    if (!o || t + o + 19 > n) return null;
    for (var str = '', j = 0; j < 19; j++) str += String.fromCharCode(bytes[t + o + j]);
    var m = /^(20\d\d):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):([0-5]\d)/.exec(str);
    return m ? { date: m[1] + '-' + m[2] + '-' + m[3], time: m[4] + ':' + m[5] } : null;
  }

  return {
    COLS: COLS, CW: CW, CH: CH, PX: PX, PY: PY, CLUBS: CLUBS, clubOf: clubOf,
    greyAt: greyAt, valleys: valleys, rowLines: rowLines, evenRun: evenRun, findTable: findTable, at: at, invert: invert, solve: solve,
    patch: patch, cell: cell, unpack: unpack, pool: pool, look: look, chance: chance, digitsAt: digitsAt, centred: centred, words: words, readCell: readCell, reader: reader,
    lightLines: lightLines, cutOff: cutOff, readRow: readRow, rowsToTry: rowsToTry, SIX: SIX, expected: expected, misfits: misfits, together: together,
    SURE: SURE, settle: settle, matchRows: matchRows, joinPages: joinPages, readList: readList, tenColumns: tenColumns, settleDown: settleDown, settleTimes: settleTimes, settleClubs: settleClubs, launchOf: launchOf, toShots: toShots, gapText: gapText, leftOut: leftOut, sessionNotes: sessionNotes, takenAt: takenAt
  };
});
