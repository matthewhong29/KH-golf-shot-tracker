/* The H Golf: reading a launch monitor's screen, live. The page watches the screen of the iPad (or
   phone) running the Rapsodo app: on a computer, mirrored to it and shared from its window; or
   through a phone's or a computer's camera. It finds each number by the name printed beside it
   (Carry, Total, Ball Speed...), reads them all whenever they change and settle, and the game
   plays every new shot.
   The reading is done by a small network of its own (js/live-net.js) that knows only the names,
   numbers and units a launch monitor shows. Everything but the capture works on plain grey pixels
   with no DOM, so the tests run it in node too. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./photo.js'), require('./live-net.js'));
  else root.GolfLive = factory(root.GolfPhoto, root.GolfLiveNet);
})(typeof self !== 'undefined' ? self : this, function (PHOTO, WEIGHTS) {
  'use strict';

  var YDS_PER_M = 1.0936133, FT_PER_M = 3.2808399, MPH_PER_KMH = 0.6213712, MPH_PER_MS = 2.2369363;

  // What it can read, in the order they're offered. Carry is the one it needs. The total adds
  // the roll, the side where it finished, and the rest the shape of the flight.
  // units: what the screen might show, the usual one first. lo/hi: what's possible, in the
  // game's units (yds, ft for the side and the height, mph, degrees); outside them it's a
  // misread. dir: a number that comes with a left or right.
  var FIELDS = [
    { id: 'carry', name: 'Carry', units: ['yds', 'm'], lo: 1, hi: 400, need: true },
    { id: 'total', name: 'Total', units: ['yds', 'm'], lo: 1, hi: 450 },
    { id: 'side', name: 'Side', units: ['yds', 'ft', 'm'], lo: 0, hi: 700, dir: true },
    { id: 'speed', name: 'Ball speed', units: ['mph', 'km/h', 'm/s'], lo: 5, hi: 230 },
    { id: 'launch', name: 'Launch angle', units: ['°'], lo: 0, hi: 70 },
    { id: 'start', name: 'Launch direction', units: ['°'], lo: 0, hi: 40, dir: true },
    { id: 'apex', name: 'Height', units: ['ft', 'yds', 'm'], lo: 1, hi: 300 },
    { id: 'descent', name: 'Descent angle', units: ['°'], lo: 1, hi: 90 },
    // these the flight doesn't need: they're kept with the shot
    { id: 'club', name: 'Club speed', units: ['mph', 'km/h', 'm/s'], lo: 5, hi: 160 },
    { id: 'smash', name: 'Smash factor', units: [''], lo: 0.4, hi: 1.7 },
    { id: 'spin', name: 'Spin', units: ['rpm'], lo: 50, hi: 15000 },
    { id: 'hang', name: 'Hang time', units: ['s'], lo: 0.2, hi: 12 }
  ];
  var FIELD = {};
  FIELDS.forEach(function (f) { FIELD[f.id] = f; });
  // Each unit in the game's: yards for distances, feet for the side and the height, mph.
  var FACTOR = {
    carry: { yds: 1, m: YDS_PER_M }, total: { yds: 1, m: YDS_PER_M },
    side: { yds: 3, ft: 1, m: FT_PER_M },
    speed: { mph: 1, 'km/h': MPH_PER_KMH, 'm/s': MPH_PER_MS }, club: { mph: 1, 'km/h': MPH_PER_KMH, 'm/s': MPH_PER_MS },
    apex: { ft: 1, yds: 3, m: FT_PER_M }
  };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function unitOf(id, unit) { var f = FIELD[id]; return f && f.units.indexOf(unit) >= 0 ? unit : f ? f.units[0] : ''; }
  function factor(id, unit) { var k = FACTOR[id]; return k ? k[unitOf(id, unit)] || 1 : 1; }

  // ----- What a line says -----
  // How units look on a line, in capitals.
  var UNITS = { YDS: 'yds', YD: 'yds', YARDS: 'yds', YARD: 'yds', M: 'm', MTS: 'm', METERS: 'm', METRES: 'm', METER: 'm', METRE: 'm', FT: 'ft', FEET: 'ft', MPH: 'mph', 'KM/H': 'km/h', KMH: 'km/h', KPH: 'km/h', 'M/S': 'm/s', MPS: 'm/s', RPM: 'rpm', S: 's', SEC: 's', SECS: 's', DEG: '°', '°': '°' };
  function unitIn(t) { return UNITS[String(t || '').toUpperCase().replace(/[()\s]/g, '')] || ''; }
  var MARK = /^(L|R|<|>|LEFT|RIGHT)$/;
  function markOf(t) { return t === '<' || t[0] === 'L' ? 'L' : 'R'; }
  // What comes after a number: nothing, a unit, a left or right, or both either way round.
  // `loose` lets a letter of a longer unit be misread, for a place whose number is known: 1, or 2 for
  // one that comes with a left or right, which runs into its unit when they're close ("10.4RDS").
  function tailOf(t, loose) {
    // (an f and a t run together, and come out as one of them)
    function unit(u) { return unitIn(u) || (u === 'T' || u === 'F' ? 'ft' : ''); }
    if (!t) return { dir: '', unit: '' };
    if (unit(t)) return { dir: '', unit: unit(t) };
    if (MARK.test(t)) return { dir: markOf(t), unit: '' };
    var a = /^(LEFT|RIGHT|[LR<>])(.+)$/.exec(t), b = /^(.+?)(LEFT|RIGHT|[LR<>])$/.exec(t);
    if (a && unit(a[2])) return { dir: markOf(a[1]), unit: unit(a[2]) };
    if (b && unit(b[1])) return { dir: markOf(b[2]), unit: unit(b[1]) };
    if (!loose) return null;
    // the unit it's nearest to: then what's left over is its L or R
    var best = null;
    function near(s, dir) {
      Object.keys(UNITS).forEach(function (u) {
        if (u.length < 2 || s.length < 2) return;
        var d = apart(s, u, 1) + (!dir ? 0 : loose === 2 ? -0.15 : 0.1);
        if (d <= 1.1 && (!best || d < best.d)) best = { d: d, dir: dir, unit: UNITS[u] };
      });
    }
    near(t, '');
    if (a) near(a[2], markOf(a[1]));
    if (b) near(b[1], markOf(b[2]));
    return best && { dir: best.dir, unit: best.unit };
  }
  // An O among digits is a 0.
  function zeros(t) { return t.replace(/[\dO.]*\d[\dO.]*/g, function (q) { return q.replace(/O/g, '0'); }); }
  // One number in a line's text ("152.3YDS", "12.4R", "L12.4", "<12", "-3.1°"): { v, dec (how many
  // decimals it shows), digits, minus, plus, dir: 'L', 'R' or '', unit, t } or null when that isn't
  // what it says (a time, a fraction, "7IRON").
  function valueOf(text, loose) {
    var t = zeros(String(text == null ? '' : text).toUpperCase().replace(/[−‒–—]/g, '-').replace(/◀|←/g, '<').replace(/▶|→/g, '>').replace(/,/g, '.').replace(/\s+/g, ''));
    var m = /^(LEFT|RIGHT|[LR<>+\-]?)(\d{1,5})(?:\.(\d{1,3}))?(\D*)$/.exec(t), z = m && tailOf(m[4], loose);
    if (!z) return null;
    var a = m[1], front = a && MARK.test(a) ? markOf(a) : '', frac = m[3] || '';
    if (front && z.dir && front !== z.dir) return null;
    return { v: parseFloat(m[2] + (frac ? '.' + frac : '')), dec: frac.length, digits: (m[2] + frac).length, minus: a === '-', plus: a === '+', dir: front || z.dir, unit: z.unit, t: t };
  }

  // One field's value in the game's units, or null if it can't be right. signed: the screen has
  // shown a minus for left here before, so a bare number is to the right.
  function fieldValue(id, q, unit, signed) {
    var f = FIELD[id];
    if (!f || !q) return null;
    var v = q.v;
    // "5,432": three figures after the point is a thousands comma, and only spin gets that big
    if (q.dec === 3) { if (id !== 'spin' && id !== 'smash') return null; if (id === 'spin') v = Math.round(v * 1000); }
    v *= factor(id, unit);
    if (v > f.hi) return null;
    if (f.dir) {
      // a left or right that isn't there to see is a number that can't be trusted
      if (q.v >= 0.05 && !q.dir && !q.minus && !q.plus && !signed) return null;
      return (q.dir === 'L' || (!q.dir && q.minus) ? -v : v) || 0;
    }
    if (q.minus || q.plus || q.dir || v < f.lo) return null;
    return v;
  }

  // Every number's value, checked as one shot. Carry is a must, because it's what plays. A number that
  // can't go with it (a total shorter than the carry, a ball speed that couldn't carry that far) is left
  // out, and named in `left`. But a total far past the carry, a ball speed and launch that would have
  // flown it much farther, or two of the others telling the same story, mean it's the carry that's wrong,
  // with a digit or its point gone: then it's null, no shot. The limits are well outside every shot in the
  // family's data files, the topped ones too (tests).
  function checkReading(r) {
    r = r || {};
    if (!(isNum(r.carry) && r.carry >= FIELD.carry.lo)) return null;
    var c = r.carry, v = r.speed, up = r.launch, D = Math.PI / 180, bad = {}, past = 0, shy = 0, out = { carry: c, left: [] };
    // the longest roll: a fast ball that leaves low and lands low
    var roll = 0.95 * Math.max(100, isNum(v) ? v : 0) * Math.min(isNum(up) ? clamp(1 - (up - 8) * 0.03, 0.25, 1) : 1, isNum(r.descent) ? clamp(1 - (r.descent - 15) * 0.022, 0.25, 1) : 1);
    if (isNum(r.total) && r.total - c > roll) return null;
    // how far a ball that leaves like this would go with no air, yds
    if (isNum(v) && isNum(up) && c < 0.4 * v * v * Math.sin(2 * up * D) * 0.0222868) return null;
    // how high a throw with that carry goes, ft
    var rise = isNum(up) ? 0.75 * c * Math.tan(up * D) : null;
    // a number that says the ball went much farther than the carry does, or nowhere near as far
    function odd(farther, nearer, ids) { if (farther) past++; else if (nearer) shy++; else return; ids.forEach(function (id) { bad[id] = true; }); }
    if (isNum(r.total)) odd(false, r.total < c - 1, ['total']);
    if (isNum(v)) odd(false, c > v * 2.3, ['speed']);
    if (isNum(r.apex)) { odd(r.apex > (rise == null ? 2 * c + 20 : 4 * rise + 20), false, ['apex', 'launch']); if (rise != null) odd(false, r.apex < 0.4 * rise - 5, ['apex']); }
    if (isNum(r.hang)) odd(r.hang > 2.5 + c / 20, r.hang < c / 60, ['hang']);
    if (isNum(r.side)) odd(Math.abs(r.side) > 3 * Math.max(c, isNum(r.total) ? r.total : 0) + 60, false, ['side']);
    if (past > 1 || shy > 1) return null;
    // these say nothing about the carry: a ball lands about as steep as it left or steeper, it leaves at up to
    // about half as fast again as the club, and the smash factor is the one over the other
    if (isNum(up) && r.descent < up * 0.7 - 3) bad.descent = true;
    if (isNum(v) && !bad.speed && isNum(r.club) && !(v <= r.club * 1.62 && v >= r.club * 0.4)) bad.club = true;
    if (isNum(v) && !bad.speed && isNum(r.club) && !bad.club && Math.abs(r.smash - v / r.club) >= 0.08) bad.smash = true;
    FIELDS.forEach(function (f) { if (f.id === 'carry' || !isNum(r[f.id])) return; if (bad[f.id]) out.left.push(f.id); else out[f.id] = r[f.id]; });
    if (out.total != null) out.total = Math.max(out.total, c);
    return out;
  }

  // The same shot still on the screen: every number they both have matches.
  function sameReading(a, b) {
    if (!a || !b || !isNum(a.carry) || !isNum(b.carry)) return false;
    var both = 0;
    var same = FIELDS.every(function (f) {
      var x = a[f.id], y = b[f.id];
      if (!isNum(x) || !isNum(y)) return true;
      both++;
      return Math.abs(x - y) < (f.id === 'smash' ? 0.005 : 0.05);
    });
    // with one of them hardly read, the carry alone says it's the same
    return same && both > 0;
  }

  // The curve (ft) that, with the ball starting on its launch direction, finishes it at the
  // side number: the flight's own sum (js/flight.js) solved the other way round. Without a
  // total, the roll is about 6% of the carry.
  function curveFrom(carry, total, sideFt, startDeg) {
    var C = carry, R = isNum(total) ? Math.max(0, total - C) : C * 0.06, st = Math.tan(startDeg * Math.PI / 180);
    return clamp(3 * (sideFt / 3 - st * (C + 0.6 * R)) / (1 + 1.2 * R / C), -150, 150);
  }

  // The reading as a shot for the game, in the data files' keys (offline_ft: negative is left).
  function toShot(r, club) {
    var s = {
      club: club, carry_yds: r1(r.carry), total_yds: isNum(r.total) ? r1(r.total) : null,
      ball_speed_mph: isNum(r.speed) ? r1(r.speed) : null, launch_deg: isNum(r.launch) ? r1(r.launch) : null,
      apex_ft: isNum(r.apex) ? r1(r.apex) : null, landing_deg: isNum(r.descent) ? r1(r.descent) : null,
      hang_time_s: isNum(r.hang) ? r1(r.hang) : null, offline_ft: isNum(r.side) ? r1(r.side) : 0, curve_ft: null
    };
    if (isNum(r.start) && isNum(r.side)) s.curve_ft = r1(curveFrom(r.carry, r.total, r.side, r.start));
    return s;
  }
  // The same reading as a shot for the data file: only what the screen showed, null for the rest.
  function toRecord(r, club, time) {
    var s = toShot(r, club), out = { time: time || null, club: club };
    ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s'].forEach(function (k) { out[k] = s[k]; });
    out.curve_ft = null;
    out.offline_ft = isNum(r.side) ? r1(r.side) : null;
    if (isNum(r.club)) out.club_speed_mph = r1(r.club);
    if (isNum(r.smash)) out.smash_factor = Math.round(r.smash * 1000) / 1000;
    if (isNum(r.spin)) out.spin_rpm = Math.round(r.spin);
    if (isNum(r.start)) out.launch_dir_deg = r1(r.start);
    return out;
  }

  // The reading in a few words: "152.3 carry · 160.1 total · 4.2 yds right".
  function readingText(r, units) {
    if (!r) return '';
    units = units || {};
    var out = [r1(r.carry) + ' carry'];
    if (isNum(r.total)) out.push(r1(r.total) + ' total');
    if (isNum(r.side)) {
      var u = unitOf('side', units.side), v = Math.abs(r.side) / factor('side', u);
      out.push(r1(v) === 0 ? 'straight' : r1(v) + ' ' + u + ' ' + (r.side < 0 ? 'left' : 'right'));
    }
    if (isNum(r.speed)) out.push(r1(r.speed / factor('speed', units.speed)) + ' ' + unitOf('speed', units.speed));
    return out.join(' · ');
  }

  // ----- Spotting a new shot -----
  // A number's little copy, set to its own light, so a camera brightening the picture isn't a change.
  function evened(g) {
    var n = g.length, m = 0, v = 0, i, out = new Float32Array(n);
    for (i = 0; i < n; i++) m += g[i] / n;
    for (i = 0; i < n; i++) v += (g[i] - m) * (g[i] - m) / n;
    v = Math.max(8, Math.sqrt(v));
    for (i = 0; i < n; i++) out[i] = (g[i] - m) / v * 45;
    return out;
  }
  // A place changed: enough of its little copy is different. A digit changing flips a lot of
  // pixels; the faint noise of a mirrored screen or a camera doesn't.
  function changed(a, b) {
    var n = Math.min(a.length, b.length), big = 0, sum = 0;
    if (!n || a.length !== b.length) return true;
    for (var i = 0; i < n; i++) { var d = Math.abs(a[i] - b[i]); sum += d; if (d > 40) big++; }
    return big / n > 0.02 || sum / n > 6;
  }
  // Feeds on each sample of the places (a little copy of each) and says when the screen has
  // changed and then held still for `settle` ms: the moment to read it. The numbers often
  // flicker or a replay plays over them while the launch monitor works the shot out. Each
  // sample is set against the last still one too, so a slow fade counts as well. most: how long
  // to wait for it to hold still (a camera on a wobbly stand never quite does).
  function detector(opts) {
    var settle = (opts && opts.settle) || 700, most = (opts && opts.most) || Infinity, prev = null, still = null, at = 0, from = 0, pending = false;
    function differ(a, b) { return a.length !== b.length || a.some(function (s, i) { return changed(b[i], s); }); }
    return {
      feed: function (sigs, now) {
        var moved = !!prev && differ(sigs, prev);
        if (!moved && !pending && still && differ(sigs, still)) { pending = true; at = from = now; }
        prev = sigs;
        if (!still) still = sigs;
        if (moved) { if (!pending) from = now; pending = true; at = now; }
        if (pending && (now - at >= settle || now - from >= most)) { pending = false; still = sigs; return true; }
        return false;
      },
      reset: function () { prev = null; still = null; pending = false; },
      // what's on the screen as it's being read: from here on, anything else is a change
      keep: function (sigs) { prev = still = sigs; pending = false; },
      waiting: function () { return pending; }
    };
  }

  // ----- The picture as ink -----
  // Grey levels from RGBA pixels.
  function grey(rgba) {
    var n = rgba.length >> 2, g = new Uint8ClampedArray(n);
    for (var i = 0; i < n; i++) g[i] = rgba[4 * i] * 0.299 + rgba[4 * i + 1] * 0.587 + rgba[4 * i + 2] * 0.114;
    return g;
  }
  // How far each spot is from the middle level round it (in a window wider than the strokes of the
  // biggest digits), so white on black and black on white both come out as ink, a tile's own colour
  // is gone, and so is light that falls unevenly on a screen a camera is looking at. reach: how far
  // round to look, in pixels. -> { d: the differences, ink: dark where there's ink, w, h }
  function inkOf(g, w, h, reach) {
    var c = Math.max(2, reach ? Math.round(reach / 12) : Math.round(h / 130)), cw = Math.ceil(w / c), ch = Math.ceil(h / c), low = new Uint8Array(cw * ch), mid = new Float32Array(cw * ch), x, y, i, j;
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
      var sum = 0, n = 0, y1 = Math.min(h, (y + 1) * c), x1 = Math.min(w, (x + 1) * c);
      for (j = y * c; j < y1; j++) for (i = x * c; i < x1; i++) { sum += g[j * w + i]; n++; }
      low[y * cw + x] = sum / n;
    }
    var R = Math.max(3, Math.round((reach || 0.09 * h) / c)), hist = new Int32Array(64);
    for (y = 0; y < ch; y++) {
      var a = Math.max(0, y - R), b = Math.min(ch - 1, y + R), count = 0;
      hist.fill(0);
      var col = function (cx, by) { if (cx < 0 || cx >= cw) return; for (var q = a; q <= b; q++) hist[low[q * cw + cx] >> 2] += by; count += by * (b - a + 1); };
      for (x = 0; x < R; x++) col(x, 1);
      for (x = 0; x < cw; x++) {
        col(x + R, 1);
        if (x) col(x - R - 1, -1);
        var half = count / 2, acc = 0, v = 0;
        while (v < 63 && (acc += hist[v]) < half) v++;
        mid[y * cw + x] = v * 4 + 2;
      }
    }
    var d = new Uint8ClampedArray(w * h), dh = new Int32Array(256);
    for (y = 0; y < h; y++) {
      var fy = clamp((y + 0.5) / c - 0.5, 0, ch - 1), y0 = Math.floor(fy), yb = Math.min(ch - 1, y0 + 1), ty = fy - y0;
      for (x = 0; x < w; x++) {
        var fx = clamp((x + 0.5) / c - 0.5, 0, cw - 1), x0 = Math.floor(fx), xb = Math.min(cw - 1, x0 + 1), tx = fx - x0;
        var bg = (mid[y0 * cw + x0] * (1 - tx) + mid[y0 * cw + xb] * tx) * (1 - ty) + (mid[yb * cw + x0] * (1 - tx) + mid[yb * cw + xb] * tx) * ty;
        dh[d[y * w + x] = Math.abs(g[y * w + x] - bg)]++;
      }
    }
    // the picture's own noise is let go: twice the middle difference and a bit
    var m = 0, t = 0;
    while (m < 255 && (t += dh[m]) < w * h / 2) m++;
    var floor = 2.5 * m + 3, ink = new Uint8ClampedArray(w * h), B = 8, bw = Math.ceil(w / B), bh = Math.ceil(h / B), top = new Uint8Array(bw * bh), gain = new Float32Array(bw * bh);
    // ink is what stands out by a third of what the strongest thing near it does. What's fainter than
    // 30 levels has to be a stroke too, with the background on both sides of it, and not a tile's edge
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { j = (y >> 3) * bw + (x >> 3); if (d[y * w + x] > top[j]) top[j] = d[y * w + x]; }
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) {
      var most = 0;
      for (j = Math.max(0, y - 1); j <= Math.min(bh - 1, y + 1); j++) for (i = Math.max(0, x - 1); i <= Math.min(bw - 1, x + 1); i++) most = Math.max(most, top[j * bw + i]);
      gain[y * bw + x] = 127.5 / clamp(0.32 * (most - floor), 9, 45);
    }
    var out = { g: g, d: d, ink: ink, w: w, h: h }, far = [3, 6, 11];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      ink[i] = 255 - clamp((d[i] - floor) * gain[(y >> 3) * bw + (x >> 3)], 0, 255);
      if (ink[i] < 128 && d[i] < floor + 30 && !onStroke(out, x, y, far)) ink[i] = 255;
    }
    return out;
  }
  // Whether a spot is on a stroke: the background shows on both sides of it, some way across, within one
  // of these distances.
  var WAYS = [[1, 0], [0, 1], [1, 1], [1, -1]];
  function onStroke(im, x, y, far) {
    var w = im.w, h = im.h, g = im.g, o = y * w + x, v = g[o], half = 0.55 * im.d[o];
    for (var a = 0; a < 4; a++) for (var b = 0; b < far.length; b++) {
      var dx = WAYS[a][0] * far[b], dy = WAYS[a][1] * far[b];
      if (x - dx < 0 || x + dx >= w || y - Math.abs(dy) < 0 || y + Math.abs(dy) >= h) continue;
      var p = g[o + dy * w + dx] - v, q = g[o - dy * w - dx] - v;
      if ((p >= half && q >= half) || (-p >= half && -q >= half)) return true;
    }
    return false;
  }
  // Whether a shape is drawn with strokes, as letters are: not a solid block, a tile's edge or the gap
  // between two tiles. (The smallest letters are too close together to tell.)
  function drawn(im, b) {
    var bw = b.x1 - b.x0 + 1, bh = hOf(b), far = [], yes = 0, all = 0;
    if (b.n > 0.9 * bw * bh && bw > 0.45 * bh) return false;
    [0.08, 0.15, 0.24, 0.36].forEach(function (k) { var r = Math.max(2, Math.round(k * bh)); if (far.indexOf(r) < 0) far.push(r); });
    for (var j = 0; j < 9; j++) for (var i = 0; i < 9; i++) {
      var x = b.x0 + Math.floor((i + 0.5) * bw / 9), y = b.y0 + Math.floor((j + 0.5) * bh / 9);
      if (im.ink[y * im.w + x] >= 128) continue;
      all++;
      if (onStroke(im, x, y, far)) yes++;
    }
    return yes >= 0.5 * all;
  }
  // Every joined-up bit of ink: [{ x0, y0, x1, y1, n }]. Runs along each row, joined to the ones they
  // touch in the row above.
  function blobsOf(ink, w, h) {
    var prev = [], id = 0, root = [], box = [], x, y, k;
    function find(a) { while (root[a] !== a) { root[a] = root[root[a]]; a = root[a]; } return a; }
    for (y = 0; y < h; y++) {
      var row = [], o = y * w, j = 0;
      for (x = 0; x < w; x++) {
        if (ink[o + x] >= 128) continue;
        var a = x;
        while (x < w && ink[o + x] < 128) x++;
        var run = { a: a, b: x - 1, r: -1 };
        while (j < prev.length && prev[j].b < a - 1) j++;
        for (k = j; k < prev.length && prev[k].a <= x; k++) {
          var q = find(prev[k].r);
          if (run.r < 0) run.r = q;
          else { var p = find(run.r); if (p !== q) { root[Math.max(p, q)] = Math.min(p, q); run.r = Math.min(p, q); } }
        }
        if (run.r < 0) { run.r = id; root.push(id); box.push(null); id++; }
        var B = box[run.r];
        if (!B) box[run.r] = { x0: a, y0: y, x1: x - 1, y1: y, n: x - a };
        else { B.x0 = Math.min(B.x0, a); B.x1 = Math.max(B.x1, x - 1); B.y1 = y; B.n += x - a; }
        row.push(run);
      }
      prev = row;
    }
    for (k = 0; k < id; k++) {
      var r = find(k);
      if (r === k || !box[k]) continue;
      if (!box[r]) box[r] = box[k];
      else { var c = box[r], e = box[k]; c.x0 = Math.min(c.x0, e.x0); c.y0 = Math.min(c.y0, e.y0); c.x1 = Math.max(c.x1, e.x1); c.y1 = Math.max(c.y1, e.y1); c.n += e.n; }
      box[k] = null;
    }
    return box.filter(Boolean);
  }

  // ----- Lines of text -----
  function hOf(b) { return b.y1 - b.y0 + 1; }
  function mid(b) { return (b.x0 + b.x1) / 2; }
  function middle(list) { var l = list.slice().sort(function (a, b) { return a - b; }); return l[l.length >> 1]; }
  // The box round some shapes on a line that slopes: its top and foot where its middle is.
  function around(parts, slope) {
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    parts.forEach(function (p) { x0 = Math.min(x0, p.x0); x1 = Math.max(x1, p.x1); });
    parts.forEach(function (p) { var dy = (slope || 0) * (mid(p) - (x0 + x1) / 2); y0 = Math.min(y0, p.y0 - dy); y1 = Math.max(y1, p.y1 - dy); });
    return { x0: x0, y0: y0, x1: x1, y1: y1, slope: slope || 0 };
  }
  // The lines of text among the shapes: letters and digits side by side, close together for their
  // size. A number and a small unit after it come out as two lines, so each can be read at its own
  // size. -> [[shapes, left to right]]
  function chains(blobs, W, H, im) {
    // (small letters can run together into one long shape, but a solid bar isn't one)
    var big = blobs.filter(function (b) { var bw = b.x1 - b.x0 + 1, bh = hOf(b), full = b.n / bw / bh; return bh >= 6 && bh <= 0.34 * H && bw <= (full < 0.78 ? 14 : 5) * bh && bw < 0.3 * W && full >= 0.1 && (!im || bh < 12 || drawn(im, b)); });
    big.sort(function (a, b) { return a.x0 - b.x0; });
    var n = big.length, of = big.map(function (b, i) { return i; });
    function top(i) { while (of[i] !== i) i = of[i]; return i; }
    // a decimal point between two digits, down at their feet
    function pointed(a, b, h) { return blobs.some(function (d) { return d.x0 > a.x1 - 1 && d.x1 < b.x0 + 1 && d.y1 - d.y0 < 0.3 * h && d.x1 - d.x0 < 0.35 * h && d.y1 > a.y1 - 0.25 * h && d.y1 < a.y1 + 0.2 * h; }); }
    for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
      var a = big[i], b = big[j], ha = hOf(a), hb = hOf(b), hm = Math.max(ha, hb), gap = b.x0 - a.x1;
      if (gap > 0.34 * H) break;
      if (gap > 1.1 * hm || Math.min(ha, hb) < 0.52 * hm) continue;
      if (gap > 0.62 * hm && !pointed(a, b, hm)) continue;
      if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1 < 0.6 * Math.min(ha, hb)) continue;
      var p = top(i), q = top(j);
      if (p !== q) of[Math.max(p, q)] = Math.min(p, q);
    }
    var groups = {};
    big.forEach(function (b, k) { var g = top(k); (groups[g] = groups[g] || []).push(b); });
    return Object.keys(groups).map(function (g) { return groups[g]; });
  }
  // How the lines run: level on a shared window, a little up or downhill where a camera looks at the
  // screen from an angle (and by a bit more or less from one side to the other). Letters of one
  // height on a line say how it runs; what most lines say, smoothly across the picture, is it.
  // -> a function: the slope at (x, y)
  function tiltOf(groups, W, H) {
    var P = [];
    groups.forEach(function (p) {
      var s = [], i, j;
      if (p.length < 4 || p.length > 40) return;
      for (i = 0; i < p.length; i++) for (j = i + 1; j < p.length; j++) {
        var a = p[i], b = p[j], ha = hOf(a), hb = hOf(b), dx = mid(b) - mid(a);
        if (dx > 1.2 * Math.max(ha, hb) && Math.abs(ha - hb) <= 0.12 * Math.max(ha, hb)) s.push((b.y1 - a.y1 + b.y0 - a.y0) / 2 / dx);
      }
      if (s.length < 3) return;
      var r = around(p);
      P.push({ s: middle(s), w: r.x1 - r.x0, x: mid(r) / W - 0.5, y: (r.y0 + r.y1) / 2 / H - 0.5 });
    });
    if (!P.length) return function () { return 0; };
    var A = middle(P.map(function (p) { return p.s; })), B = 0, C = 0;
    if (P.length >= 6) [0.04, 0.02].forEach(function (far) {
      var near = P.filter(function (p) { return Math.abs(p.s - A - B * p.x - C * p.y) < far; }), M = [[0, 0, 0], [0, 0.4, 0], [0, 0, 0.4]], v = [0, 0, 0];
      near.forEach(function (p) { var q = [1, p.x, p.y]; for (var i = 0; i < 3; i++) { v[i] += p.w / W * q[i] * p.s; for (var j = 0; j < 3; j++) M[i][j] += p.w / W * q[i] * q[j]; } });
      var z = near.length >= 5 && PHOTO.solve(M, v);
      if (z) { A = z[0]; B = z[1]; C = z[2]; }
    });
    if (Math.abs(A) + Math.abs(B) / 2 + Math.abs(C) / 2 < 0.005) return function () { return 0; };
    return function (x, y) { return clamp(A + B * (x / W - 0.5) + C * (y / H - 0.5), -0.25, 0.25); };
  }
  // -> { lines: [{ x0, y0, x1, y1 (at its middle), slope, parts }], tilt }. im: the picture they're from,
  // to leave out what isn't drawn like letters. tilt: as above, or worked out here.
  function linesOf(blobs, W, H, im, tilt) {
    var groups = chains(blobs, W, H, im);
    tilt = tilt || tiltOf(groups, W, H);
    return { tilt: tilt, lines: groups.map(function (p) { var b = around(p); return Object.assign({ parts: p }, around(p, tilt(mid(b), (b.y0 + b.y1) / 2))); }) };
  }

  // ----- Reading a line -----
  // The network looks at a line drawn 24 pixels high, its letters 18 of them. Six small convolutions
  // (the last two only along the line) say what each two-pixel slice of it shows: a character, or
  // nothing. The weights are in js/live-net.js.
  var LH = 24, TH = 18, EDGE = 3, NET = null;
  function net() {
    if (!NET) NET = { L: PHOTO.unpack(WEIGHTS), chars: WEIGHTS.chars };
    return NET;
  }
  // One convolution of an h by w by ci block, then (unless last) a cut at zero.
  function conv(x, h, w, L, padY, padX, last) {
    var ci = L.ci, co = L.co, kh = L.kh, kw = L.kw, W = L.W, b = L.b, oh = h + 2 * padY - kh + 1, ow = w + 2 * padX - kw + 1, out = new Float32Array(oh * ow * co), o;
    for (var y = 0; y < oh; y++) for (var xx = 0; xx < ow; xx++) {
      var bo = (y * ow + xx) * co;
      for (o = 0; o < co; o++) out[bo + o] = b[o];
      for (var ky = 0; ky < kh; ky++) {
        var iy = y - padY + ky;
        if (iy < 0 || iy >= h) continue;
        for (var kx = 0; kx < kw; kx++) {
          var ix = xx - padX + kx;
          if (ix < 0 || ix >= w) continue;
          var bi = (iy * w + ix) * ci, bw = (ky * kw + kx) * ci * co;
          for (var c = 0; c < ci; c++) {
            var a = x[bi + c];
            if (a === 0) continue;
            var q = bw + c * co;
            for (o = 0; o < co; o++) out[bo + o] += a * W[q + o];
          }
        }
      }
      if (!last) for (o = 0; o < co; o++) if (out[bo + o] < 0) out[bo + o] = 0;
    }
    return { x: out, h: oh, w: ow };
  }
  // What each slice of a strip shows: { T slices, K characters, p: T by K chances }.
  function look(px, w) {
    var N = net().L, pool = PHOTO.pool, p = pool(conv(px, LH, w, N[0], 1, 1), N[0].co, 2, 2);
    p = pool(conv(p.x, p.h, p.w, N[1], 1, 1), N[1].co, 2, 1);
    p = pool(conv(p.x, p.h, p.w, N[2], 1, 1), N[2].co, 2, 1);
    p = conv(p.x, p.h, p.w, N[3], 0, 1);
    p = conv(p.x, p.h, p.w, N[4], 0, 2);
    p = conv(p.x, p.h, p.w, N[5], 0, 0, true);
    var T = p.w, K = N[5].co, out = new Float64Array(T * K);
    for (var t = 0; t < T; t++) {
      var top = -Infinity, s = 0, c;
      for (c = 0; c < K; c++) top = Math.max(top, p.x[t * K + c]);
      for (c = 0; c < K; c++) s += out[t * K + c] = Math.exp(p.x[t * K + c] - top);
      for (c = 0; c < K; c++) out[t * K + c] /= s;
    }
    return { T: T, K: K, p: out };
  }
  // A line cut out of the picture at the network's size, level, its ink from 0 to about 1:
  // { px, w, k (its pixels to one of the picture's), left (the picture's x where it starts) }, or
  // null when there's nothing in it. ln: { x0, y0, x1, y1, slope }. nudge: { k, y }, for a second look.
  function stripOf(im, ln, nudge) {
    var h = hOf(ln) * (nudge ? nudge.k : 1), k = TH / h, sl = ln.slope || 0, xc = mid(ln), W = im.w, H = im.h, d = im.d;
    var w = Math.min(720, 2 * Math.ceil(((ln.x1 - ln.x0 + 1) * k + 2 * EDGE) / 2)), out = new Float32Array(LH * w), n = clamp(Math.ceil(1 / k), 1, 8), i, j, a, b, vals = [];
    var yc = (ln.y0 + ln.y1 + 1) / 2 + (nudge ? nudge.y / k : 0), left = (ln.x0 + ln.x1 + 1) / 2 - w / 2 / k;
    for (j = 0; j < LH; j++) for (i = 0; i < w; i++) {
      var s = 0;
      for (b = 0; b < n; b++) for (a = 0; a < n; a++) {
        var X = left + (i + (a + 0.5) / n) / k - 0.5, Y = yc + (j + (b + 0.5) / n - LH / 2) / k - 0.5 + sl * (X - xc);
        if (X < 0 || Y < 0 || X > W - 1 || Y > H - 1) continue;
        var x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, o = y0 * W + x0, r = x0 + 1 < W ? 1 : 0, u = y0 + 1 < H ? W : 0;
        s += (d[o] * (1 - fx) + d[o + r] * fx) * (1 - fy) + (d[o + u] * (1 - fx) + d[o + u + r] * fx) * fy;
      }
      out[j * w + i] = s / (n * n);
      if ((i & 1) && (j & 1)) vals.push(s / (n * n));
    }
    vals.sort(function (p, q) { return p - q; });
    var lo = vals[Math.floor(vals.length * 0.15)], hi = vals[Math.floor(vals.length * 0.985)];
    if (!(hi - lo >= 10)) return null;
    for (i = 0; i < out.length; i++) out[i] = clamp((out[i] - lo) / (hi - lo), 0, 1.2);
    return { px: out, w: w, k: k, left: left };
  }
  // The likeliest things a strip says, best first: [{ t, w: character numbers, p }]. Every way of
  // spreading a text's characters over the slices counts towards it (CTC).
  function beam(o, width) {
    var B = [{ w: [], b: 1, n: 0 }], T = o.T, K = o.K, p = o.p, chars = net().chars;
    for (var t = 0; t < T; t++) {
      var at = t * K, by = {}, list = [], can = [], c, i, j;
      for (c = 1; c < K; c++) if (p[at + c] > 2e-4) can.push(c);
      for (i = 0; i < B.length; i++) {
        var q = B[i], last = q.w.length ? q.w[q.w.length - 1] : 0, all = q.b + q.n, e = get(q.w);
        e.b += all * p[at];
        if (last) e.n += q.n * p[at + last];
        for (j = 0; j < can.length; j++) { c = can[j]; var add = (c === last ? q.b : all) * p[at + c]; if (add > 0) get(q.w.concat(c)).n += add; }
      }
      list.sort(function (x, y) { return y.b + y.n - x.b - x.n; });
      B = list.slice(0, width);
    }
    function get(w) { var k = w.join(','), e = by[k]; if (!e) { e = by[k] = { w: w, b: 0, n: 0 }; list.push(e); } return e; }
    return B.map(function (q) { return { w: q.w, p: q.b + q.n, t: q.w.map(function (c) { return chars[c]; }).join('') }; });
  }
  // Where each character of a text sits on its strip: the middle of the slices it takes up in the
  // likeliest way of spelling it, in the strip's pixels.
  function alignAt(o, word) {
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
    return sum.map(function (q) { return q.lo + q.hi + 1; });
  }
  // The readings that could be right, each surer for the ones that couldn't: most of what they had is
  // theirs. When none could, all of them.
  function possible(list, could) {
    var ok = list.filter(could), sum = function (l) { return l.reduce(function (a, q) { return a + q.p; }, 0); }, on = sum(ok), off = sum(list) - on;
    if (ok.length === list.length || on < 0.02) return list;
    return ok.map(function (q) { return Object.assign({}, q, { p: q.p / Math.max(on + 0.25 * off, on) }); });
  }
  // Reads a line: { t, p (how sure), at: [each character's x in the picture], all: the runners-up
  // too }, or null when there's no ink on it. A speed or a spin has no L or R, so an L in front of
  // one was a 1.
  var NO_SIDE = /^(mph|km\/h|m\/s|rpm|s)$/;
  function readLine(im, ln, width) {
    var st = stripOf(im, ln);
    if (!st) return null;
    var o = look(st.px, st.w), all = possible(beam(o, width || 6), function (q) { var v = valueOf(q.t); return !(v && v.dir && NO_SIDE.test(v.unit)); }), best = all[0];
    return { t: best.t, p: best.p, all: all, at: best.w.length ? alignAt(o, best.w).map(function (x) { return st.left + x / st.k; }) : [] };
  }
  // The numbers a line could be, likeliest first: [{ ...valueOf, p }]. The same number read with its
  // unit and without counts as one.
  function valuesOf(all, loose) {
    var by = {}, out = [];
    all.forEach(function (q) {
      var v = valueOf(q.t, loose);
      if (!v) return;
      var k = (v.minus ? '-' : '') + v.v.toFixed(v.dec) + v.dir, e = by[k];
      if (!e) { e = by[k] = Object.assign({ p: 0 }, v); out.push(e); }
      e.p += q.p;
      if (!e.unit) e.unit = v.unit;
    });
    return out.sort(function (a, b) { return b.p - a.p; });
  }

  // ----- Finding the numbers by their names -----
  // What launch monitors call each number, letters only. The numbers can be anywhere on the
  // screen: the page reads all of it once, finds the names, then the number that goes with each.
  // (sidecarry is where it landed, left or right: it stands in for the side when that isn't shown.)
  var NAMES = {
    carry: ['CARRY', 'CARRYDISTANCE', 'CARRYDIST', 'FLATCARRY', 'CARRYFLAT'],
    total: ['TOTAL', 'TOTALDISTANCE', 'TOTALDIST'],
    side: ['SIDE', 'SIDETOTAL', 'TOTALSIDE', 'OFFLINE', 'OFFLINETOTAL', 'DEVIATION', 'DEVIATIONDISTANCE', 'TOTALDEVIATION', 'LATERAL', 'SIDEDISTANCE'],
    sidecarry: ['SIDECARRY', 'CARRYSIDE', 'CARRYDEVIATION', 'OFFLINECARRY'],
    speed: ['BALLSPEED', 'BALLSPD', 'BALLVELOCITY'],
    club: ['CLUBSPEED', 'CLUBHEADSPEED', 'HEADSPEED', 'SWINGSPEED', 'CLUBSPD', 'CLUBHEADSPD'],
    smash: ['SMASH', 'SMASHFACTOR'],
    launch: ['LAUNCH', 'LAUNCHANGLE', 'VERTICALLAUNCH', 'VERTLAUNCH', 'VLA', 'LAUNCHV'],
    start: ['LAUNCHDIRECTION', 'LAUNCHDIR', 'DIRECTION', 'STARTDIRECTION', 'STARTLINE', 'HORIZONTALLAUNCH', 'HLA', 'LAUNCHH', 'SIDEANGLE'],
    apex: ['APEX', 'APEXHEIGHT', 'HEIGHT', 'MAXHEIGHT', 'PEAKHEIGHT', 'MAXIMUMHEIGHT', 'MAXHGT'],
    descent: ['DESCENT', 'DESCENTANGLE', 'LANDINGANGLE', 'LANDANGLE', 'LANDING', 'ANGLEOFDESCENT'],
    spin: ['SPIN', 'SPINRATE', 'BACKSPIN', 'TOTALSPIN'],
    hang: ['HANGTIME', 'HANG', 'FLIGHTTIME', 'AIRTIME'],
    // named so that their numbers aren't taken for another's
    '-axis': ['SPINAXIS', 'SPINTILT', 'TILTAXIS', 'SIDESPIN'],
    '-attack': ['ATTACKANGLE', 'ANGLEOFATTACK', 'ATTACK', 'AOA'],
    '-path': ['CLUBPATH', 'PATH', 'SWINGPATH'],
    '-face': ['FACEANGLE', 'CLUBFACE', 'FACETOPATH', 'FACETARGET', 'FACETOTARGET'],
    '-curve': ['CURVE'],
    '-loft': ['DYNAMICLOFT', 'DYNLOFT', 'SPINLOFT']
  };
  function lettersOf(t) { return String(t || '').toUpperCase().replace(/[|1!]/g, 'I').replace(/0/g, 'O').replace(/[^A-Z]/g, ''); }
  // Letters as they look, for telling names apart: an l is an I in most apps' lettering, and a digit in
  // a word is the letter it looks like.
  var LOOKS = { L: 'I', 1: 'I', '|': 'I', '!': 'I', 0: 'O', Q: 'O', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };
  function looksOf(t) { return String(t || '').toUpperCase().replace(/[L1|!0Q24568]/g, function (c) { return LOOKS[c]; }).replace(/[^A-Z]/g, ''); }
  // How many letters two words differ by (a letter wrong, missing or extra), giving up past `most`.
  function apart(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    var row = [], i, j;
    for (j = 0; j <= b.length; j++) row.push(j);
    for (i = 1; i <= a.length; i++) {
      var prev = row[0], low = i;
      row[0] = i;
      for (j = 1; j <= b.length; j++) {
        var was = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = was;
        if (row[j] < low) low = row[j];
      }
      if (low > most) return most + 1;
    }
    return row[b.length];
  }
  // The number a name stands for: { id, off (letters read wrong), n (its length) }, or null. A
  // letter wrong in five is let go, so a short name has to be right.
  var KNOWN = null;
  function nameOf(t) {
    var best = null, q = looksOf(t);
    if (q.length < 3) return null;
    if (!KNOWN) { KNOWN = []; Object.keys(NAMES).forEach(function (id) { NAMES[id].forEach(function (nm) { KNOWN.push({ id: id, t: looksOf(nm), n: nm.length, most: Math.min(2, Math.floor(nm.length / 5)) }); }); }); }
    KNOWN.forEach(function (k) {
      var d = q === k.t ? 0 : apart(q, k.t, k.most);
      if (d <= k.most && (!best || d < best.off || (d === best.off && k.n > best.n))) best = { id: k.id, off: d, n: k.n };
    });
    return best;
  }

  // What a line that's been read holds, as pieces: a word, a number (with whatever unit or L or R
  // is on its line), a unit, an L or R on its own, a dash where a number will be, or something
  // else ("7 IRON", "10:45"). Each has its box, level (see `level`), and `at`, where it is in the
  // picture. -> [{ kind, t, x0, y0, x1, y1, at, val, gx0, gx1, unit, dir }]
  function piecesOf(ln, rd, flat) {
    var t = zeros(rd.t), n, i, out = [];
    if (!t) return out;
    // "0FFLINE": a 0 or a 1 among the letters of a name is an O or an I
    if (/^[01]?[A-Z]+([01][A-Z]+)*$/.test(t) && nameOf(t)) t = t.replace(/0/g, 'O').replace(/1/g, 'I');
    n = t.length;
    i = t.search(/\d/);
    // characters a to b - 1: the shapes between the middles of their neighbours
    function part(a, b) {
      var l = a > 0 ? (rd.at[a - 1] + rd.at[a]) / 2 : ln.x0 - 1, r = b < rd.at.length ? (rd.at[b - 1] + rd.at[b]) / 2 : ln.x1 + 1;
      var q = ln.parts.filter(function (p) { return mid(p) > l && mid(p) < r; });
      return q.length ? around(q, ln.slope) : { x0: Math.max(l, ln.x0), y0: ln.y0, x1: Math.min(r, ln.x1), y1: ln.y1, slope: ln.slope };
    }
    function add(kind, a, b, more) {
      var at = part(a, b);
      // one thin upright shape is a 1, an I or an l, and nothing else
      if (b - a === 1 && at.x1 - at.x0 + 1 < 0.35 * hOf(at) && !/[1IL(\/.:-]/.test(t[a])) kind = 'other';
      out.push(Object.assign({ kind: kind, t: t.slice(a, b), at: at, p: rd.p }, flat(at), more));
      return out[out.length - 1];
    }
    // a number from a to b - 1: its box is its digits alone, and gx0 to gx1 everything with it
    function number(a, b, val) {
      var c = a, d = b, all = flat(part(a, b)), sure = valuesOf(rd.all).filter(function (q) { return q.v === val.v && q.dec === val.dec; })[0];
      while (!/\d/.test(t[c])) c++;
      while (!/\d/.test(t[d - 1])) d--;
      add('num', c, d, { val: val, unit: val.unit, dir: val.dir, gx0: all.x0, gx1: all.x1, p: sure ? sure.p : rd.p });
    }
    // a name, and a unit in brackets after it
    function word(a, b) {
      var m = /\(?([A-Z\/°]+)\)?$/.exec(t.slice(a, b)), u = /[(]/.test(t.slice(a, b)) && m ? unitIn(m[1]) : '', c = u ? a + m.index : b;
      if (c > a) add('word', a, c);
      if (u) add('unit', c, b, { unit: u });
    }
    if (i < 0) {
      if (/^[-.]{1,5}/.test(t) && hOf(ln) < 0.5 * (ln.x1 - ln.x0 + 1) && (!/[A-Z]/.test(t) || unitIn(t.replace(/^[-.]+/, '')))) add('dash', 0, n);
      else if (unitIn(t)) add('unit', 0, n, { unit: unitIn(t) });
      else {
        var tl = tailOf(t);
        if (tl) add('mark', 0, n, tl);
        else if (lettersOf(t).length < 2) add('other', 0, n);
        else word(0, n);
      }
      return out;
    }
    // a sign or an L or R just before the digits is the number's, when what's left is a name
    var j = i, full = nameOf(t.slice(0, i)), nm = nameOf(t.slice(0, i - 1));
    if (i && /[LR<>+\-]/.test(t[i - 1]) && (i === 1 || !/[LR]/.test(t[i - 1]) || (nm && (!full || nm.off < full.off)))) j = i - 1;
    var val = valueOf(t.slice(j));
    if (val && (!j || nameOf(t.slice(0, j).replace(/\(.*$/, '')))) { if (j) word(0, j); number(j, n, val); return out; }
    // two side by side, close enough to run together: "124.1YDS130.3YDS"
    if (!j) for (var c = 1; c < n; c++) if (/\d/.test(t[c]) && !/[\d.]/.test(t[c - 1])) {
      var a = valueOf(t.slice(0, c)), b = valueOf(t.slice(c));
      if (a && b) { number(0, c, a); number(c, n, b); return out; }
    }
    add('other', 0, n);
    return out;
  }

  // Two pieces on one line: most of the shorter one's height is beside the other.
  function level(a, b) { return Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) >= 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0); }
  function join(list) {
    return list.reduce(function (b, w) { return { x0: Math.min(b.x0, w.x0), y0: Math.min(b.y0, w.y0), x1: Math.max(b.x1, w.x1), y1: Math.max(b.y1, w.y1) }; }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  }
  // The names among the pieces: [{ id, off, x0, y0, x1, y1, words, unit }]. A name can run over two
  // lines ("Launch" over "Direction"), and carry its unit with it ("Carry (yds)").
  function findNames(pieces) {
    var list = pieces.filter(function (w) { return w.kind === 'word' || w.kind === 'unit' || (w.kind === 'other' && /[A-Z]/.test(w.t) && w.t.replace(/[^\d]/g, '').length < 2); }), cand = [], used = [];
    function wordy(w) { return w.kind !== 'unit'; }
    function after(w) {
      var best = null;
      list.forEach(function (q) {
        var gap = q.x0 - w.x1, h = Math.max(hOf(w), hOf(q));
        if (q === w || !level(w, q) || gap < -0.4 * h || gap > 1.3 * h || hOf(q) > 2 * hOf(w) || hOf(w) > 2 * hOf(q)) return;
        if (!best || q.x0 < best.x0) best = q;
      });
      return best;
    }
    function runs(w) {
      var out = [[w]], cur = [w], q = w;
      while (cur.length < 4 && (q = after(q))) { cur = cur.concat([q]); out.push(cur); }
      return out;
    }
    function under(run) {
      var b = join(run), h = hOf(b);
      return list.filter(function (q) {
        var gap = q.y0 - b.y1;
        if (!wordy(q) || run.indexOf(q) >= 0 || gap < -0.35 * h || gap > 0.9 * h || hOf(q) > 1.7 * h || h > 1.7 * hOf(q)) return false;
        return Math.min(b.x1, q.x1) - Math.max(b.x0, q.x0) > 0.3 * Math.min(b.x1 - b.x0, q.x1 - q.x0) || Math.abs(q.x0 - b.x0) < 0.6 * h;
      });
    }
    function add(run, stacked) {
      var unit = '', core = run.filter(function (w) { if (!wordy(w)) unit = w.unit; return wordy(w); });
      var nm = nameOf(core.map(function (w) { return w.t; }).join(''));
      if (nm) cand.push(Object.assign({ id: nm.id, off: nm.off, n: nm.n, words: core, unit: unit, stacked: stacked }, join(core)));
    }
    list.forEach(function (w) {
      if (!wordy(w)) return;
      runs(w).forEach(function (run) {
        add(run, false);
        under(run).forEach(function (q) { runs(q).forEach(function (r2) { if (run.length + r2.length <= 4) add(run.concat(r2), true); }); });
      });
    });
    // the longest names first ("Side carry" before "Carry"), then the best read, then one with its unit
    cand.sort(function (a, b) { return b.n - b.off * 2 - (a.n - a.off * 2) || a.off - b.off || a.stacked - b.stacked || (b.unit ? 1 : 0) - (a.unit ? 1 : 0); });
    return cand.filter(function (c) {
      if (c.words.some(function (w) { return used.indexOf(w) >= 0; })) return false;
      used = used.concat(c.words);
      return true;
    });
  }
  // The numbers among the pieces, each with the unit and the L or R beside it:
  // [{ x0, y0, x1, y1 (its digits), gx0, gx1 (all of it), at, val, unit, dir, dash }]
  function findNumbers(pieces) {
    var used = [];
    // a small ring high up beside a number is a degree sign, whatever it was read as
    pieces.forEach(function (q) {
      if (q.t.length > 1 || q.kind === 'unit') return;
      if (pieces.some(function (w) {
        var h = hOf(w), gap = q.x0 - w.x1;
        return w !== q && w.kind === 'num' && hOf(q) < 0.62 * h && hOf(q) > 0.15 * h && gap > -0.2 * h && gap < 1.5 * h && q.y1 < w.y0 + 0.62 * h && q.y0 > w.y0 - 0.3 * h;
      })) { q.kind = 'unit'; q.unit = '°'; }
    });
    var nums = pieces.filter(function (w) { return (w.kind === 'num' && w.p > 0.3) || w.kind === 'dash'; });
    // two with hardly a digit's width between them are one whose point (or a digit) has faded: neither is
    // the number
    nums = nums.filter(function (w) {
      return !nums.some(function (q) {
        var l = w.x0 < q.x0 ? w : q, r = l === w ? q : w, h = Math.max(hOf(w), hOf(q)), gap = r.x0 - l.x1;
        return q !== w && w.kind === 'num' && q.kind === 'num' && level(w, q) && Math.min(hOf(w), hOf(q)) > 0.75 * h && gap < 1.25 * h && !((l.gx1 == null ? l.x1 : l.gx1) - l.x1 > 0.3 * h);
      });
    });
    return nums.map(function (w) {
      var g = { x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, gx0: w.gx0 == null ? w.x0 : w.gx0, gx1: w.gx1 == null ? w.x1 : w.gx1, at: w.at, val: w.val || null, t: w.t, unit: w.unit || '', dir: w.dir || '', dash: w.kind === 'dash' };
      var h = g.dash ? Math.max(hOf(w), 0.8 * (w.x1 - w.x0)) : hOf(w);
      for (var took = true, turn = 0; took && turn < 3; turn++) {
        took = pieces.some(function (q) {
          if (used.indexOf(q) >= 0 || !((q.kind === 'unit' && !g.unit) || (q.kind === 'mark' && !g.dir && !(q.unit && g.unit)))) return false;
          if (q.y1 < g.y0 - 0.1 * h || q.y0 > g.y1 + 0.05 * h || hOf(q) > 1.3 * h) return false;
          var right = q.x0 - g.gx1, left = g.gx0 - q.x1;
          if (!(right > -0.25 * h && right < 0.9 * h) && !(q.kind === 'mark' && left > -0.25 * h && left < 0.9 * h)) return false;
          if (q.unit) g.unit = q.unit;
          if (q.kind === 'mark') g.dir = q.dir;
          used.push(q);
          g.gx0 = Math.min(g.gx0, q.x0); g.gx1 = Math.max(g.gx1, q.x1);
          return true;
        });
      }
      // or a unit on the line under it
      if (!g.unit) pieces.some(function (q) {
        var gap = q.y0 - g.y1;
        if (q.kind !== 'unit' || used.indexOf(q) >= 0 || gap < -0.1 * h || gap > 0.9 * h || q.x1 < g.x0 - 0.5 * h || q.x0 > g.x1 + 0.5 * h) return false;
        g.unit = q.unit;
        used.push(q);
        return true;
      });
      return g;
    });
  }
  // How badly a number goes with a name, sitting below it, above it, or to its right or left: 0 is
  // right beside it, and null is too far or out of line. (A list can have the number right across
  // the screen from its name, with nothing else on that line.)
  var SIDES = ['below', 'above', 'right', 'left'];
  function fit(side, nm, v, W, names, lean) {
    var hn = hOf(nm), hv = Math.max(hOf(v), 0.5 * hn), gap, off, most, slack;
    if (side === 'below' || side === 'above') {
      gap = side === 'below' ? v.y0 - nm.y1 : nm.y0 - v.y1;
      most = 2.4 * hn + 0.9 * hv;
      slack = hv + 1.5 * hn;
      off = Math.min(Math.abs(v.x0 - nm.x0), Math.abs(v.gx0 - nm.x0), Math.abs((v.gx0 + v.gx1) / 2 - mid(nm)), Math.abs(mid(v) - mid(nm)), Math.abs(v.gx1 - nm.x1));
    } else {
      gap = side === 'right' ? v.gx0 - nm.x1 : nm.x0 - v.gx1;
      most = side === 'right' ? W : 4 * hv;
      slack = 0.75 * Math.max(hn, hv);
      off = Math.abs((v.y0 + v.y1) / 2 - (nm.y0 + nm.y1) / 2 - (lean ? lean((nm.y0 + nm.y1) / 2) * (mid(v) - mid(nm)) : 0));
      if (gap > 3 * hv && names.some(function (q) { return q !== nm && q.x0 > nm.x1 && q.x1 < v.gx0 && level(q, nm); })) return null;
    }
    if (gap < -0.35 * Math.max(hn, 0.5 * hv) || gap > most || off > slack) return null;
    return Math.max(0, gap) / most + 0.6 * off / slack;
  }
  // Whether a number could be this name's: a carry has no L or R, and isn't in mph.
  function suits(id, v) {
    var f = FIELD[id === 'sidecarry' ? 'side' : id];
    if (!f) return true;
    if (v.dir && !f.dir) return false;
    return !v.unit || f.units.indexOf(v.unit) >= 0 || (v.unit === 'm' && f.units[0] === 'mph');   // (an mph cut off)
  }
  // Each name's number, all laid out the same way: the side most of them agree on, then any left
  // over wherever a number is close. -> { side, of: [{ nm, v }] }, v null for one with none.
  // On a list, a number can be right across the screen from its name, and through a camera the row
  // between them is never quite level: a hair of tilt left over, and a name gets the next row's number. So
  // a list's rows say for themselves how they run: every lean is tried (e at the middle of the picture, f
  // more of it down to its foot), the one that gives the most names a number that suits them wins, and a
  // name keeps its number only if every lean about as good gives it the same one.
  function pair(names, nums, W, H) {
    function match(side, ns, vs, limit, lean) {
      var all = [], got = [];
      ns.forEach(function (nm) { vs.forEach(function (v) { if (!suits(nm.id, v)) return; var c = fit(side, nm, v, W, names, lean); if (c != null && c <= limit) all.push({ nm: nm, v: v, c: c }); }); });
      all.sort(function (a, b) { return a.c - b.c; });
      all.forEach(function (o) { if (!got.some(function (q) { return q.nm === o.nm || q.v === o.v; })) got.push(o); });
      return got;
    }
    function score(got) { return got.length - 0.9 * got.reduce(function (s, o) { return s + o.c; }, 0); }
    function apart4(side, o) { return (side === 'right' ? o.v.gx0 - o.nm.x1 : side === 'left' ? o.nm.x0 - o.v.gx1 : 0) > 4 * hOf(o.nm); }
    function rows(side) {
      var level = match(side, names, nums, 2), tries = [{ got: level, s: score(level) }], top;
      if (!H || names.length < 3 || !names.some(function (nm) { return nums.some(function (v) { return apart4(side, { nm: nm, v: v }); }); })) return { side: side, got: level, score: tries[0].s };
      for (var e = -0.06; e < 0.0601; e += 0.006) for (var f = -0.12; f < 0.1201; f += 0.03) {
        var got = match(side, names, nums, 2, function (y) { return e + f * (y / H - 0.5); });
        tries.push({ got: got, s: score(got) - 3 * Math.abs(e) - Math.abs(f) });
      }
      tries.sort(function (a, b) { return b.s - a.s; });
      top = tries[0];
      return { side: side, score: top.s, got: top.got.filter(function (o) {
        return !apart4(side, o) || tries.every(function (t) { return t.s < top.s - 0.75 || !t.got.some(function (q) { return q.nm === o.nm && q.v !== o.v; }); });
      }) };
    }
    var best = null;
    SIDES.forEach(function (side) {
      var got = side === 'right' || side === 'left' ? rows(side) : { side: side, got: match(side, names, nums, 2) };
      if (got.score == null) got.score = score(got.got);
      if (!best || got.score > best.score) best = got;
    });
    var got = best.got.slice(), far = got.filter(function (o) { return apart4(best.side, o); });
    // where most of a list's numbers still have no name, the names are too faint to go by: none of them is
    // to be trusted
    if (far.length) {
      var x0 = Math.min.apply(null, far.map(function (o) { return o.v.x0 - hOf(o.v); })), x1 = Math.max.apply(null, far.map(function (o) { return o.v.x1 + hOf(o.v); }));
      if (far.length < 0.4 * nums.filter(function (v) { return v.x1 > x0 && v.x0 < x1; }).length) got = got.filter(function (o) { return far.indexOf(o) < 0; });
    }
    SIDES.forEach(function (side) {
      if (side === best.side) return;
      var ns = names.filter(function (nm) { return !got.some(function (o) { return o.nm === nm; }); }), vs = nums.filter(function (v) { return !got.some(function (o) { return o.v === v; }); });
      got = got.concat(match(side, ns, vs, 0.45).filter(function (o) { return !apart4(side, o); }));
    });
    return { side: best.side, of: names.map(function (nm) { var o = got.filter(function (q) { return q.nm === nm; })[0]; return { nm: nm, v: o ? o.v : null }; }) };
  }
  // The unit each number's in: what's beside it, or with its name; or else what the others are in (a
  // screen in metres has no yards on it).
  function unitsFor(at, labels) {
    var U = {}, ids = Object.keys(at), any = function (list, u) { return list.some(function (id) { return U[id] === u; }); };
    ids.forEach(function (id) { var u = at[id].unit || (labels[id] && labels[id].unit); U[id] = FIELD[id].units.indexOf(u) >= 0 ? u : ''; });
    var metres = any(ids, 'm') && !any(ids, 'yds'), sp = U.speed || U.club;
    ids.forEach(function (id) {
      if (U[id]) return;
      U[id] = metres && FIELD[id].units.indexOf('m') >= 0 ? 'm' : sp && (id === 'speed' || id === 'club') ? sp : FIELD[id].units[0];
    });
    return U;
  }
  // Reads a whole picture (grey, W by H) and finds each number by its name. A step reads one line, so
  // the page can take its time over it. After step() gives true, `got` is { W, H, at: { id: number },
  // labels: { id: name }, units, side, pieces }: labels has the names whose numbers aren't up yet
  // ("--"), too.
  function finder(g, W, H) {
    var im = null, lines = null, k = 0, pieces = [], me = { got: null, step: step };
    var flat = function (b) { return b; };
    function step() {
      if (me.got) return true;
      if (!im) { im = inkOf(g, W, H); return false; }
      if (!lines) {
        var all = linesOf(blobsOf(im.ink, W, H), W, H, im), s = all.tilt(W / 2, H / 2);
        // the pieces are laid level before their places are compared: each is moved along its line to
        // the middle of the picture, to see how high it is there
        flat = function (b) { var y = (b.y0 + b.y1) / 2, dx = s * (y - H / 2), dy = -all.tilt((mid(b) + W / 2) / 2, y) * (mid(b) - W / 2); return { x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy }; };
        lines = all.lines.filter(function (l) { return l.parts.length <= 40 && (l.parts.length > 1 || hOf(l) >= 8); });
        me.lines = lines.length;
        return false;
      }
      if (k < lines.length) {
        var l = lines[k++], rd = readLine(im, l, 5);
        if (rd && rd.t) pieces = pieces.concat(piecesOf(l, rd, flat));
        return false;
      }
      me.got = layOut(pieces, W, H);
      return true;
    }
    return me;
  }
  function find(g, W, H) { var f = finder(g, W, H); while (!f.step()); return f.got; }
  function layOut(pieces, W, H) {
    var names = findNames(pieces), nums = findNumbers(pieces), p = pair(names, nums, W, H), at = {}, labels = {}, waiting = {};
    p.of.forEach(function (o) {
      var id = o.nm.id;
      if (!FIELD[id] && id !== 'sidecarry') return;
      if (!o.v || o.v.dash) { if (!labels[id]) { labels[id] = o.nm; waiting[id] = !!o.v; } return; }
      // two with one name: the bigger number is this shot's (the other an average, or a list's)
      if (at[id] && hOf(at[id]) >= hOf(o.v)) return;
      at[id] = o.v; labels[id] = o.nm;
    });
    // "Side carry" is the side when there's no other
    if (labels.sidecarry && !at.side && (at.sidecarry || !labels.side)) {
      labels.side = labels.sidecarry;
      if (at.sidecarry) at.side = at.sidecarry;
      if (waiting.sidecarry != null) waiting.side = waiting.sidecarry;
    }
    [at, labels, waiting].forEach(function (m) { delete m.sidecarry; });
    // how tall the words are, as well as they were read: under about 9 pixels is too small to be sure of
    var tall = pieces.filter(function (q) { return q.kind === 'word'; }).map(hOf);
    return { W: W, H: H, at: at, labels: labels, waiting: waiting, units: unitsFor(at, labels), side: p.side, names: names.length, tall: tall.length ? middle(tall) : 0, pieces: pieces };
  }

  // ----- Reading the same places again -----
  // Where a number is, to read it there from now on: { x, y, w, h: the part of the picture to cut out
  // (as fractions of it, with room for a longer number), dh: its digits' height, dx, dy: their middle,
  // dw: how wide they were (all as fractions too), slope }. A box marked by hand has only x, y, w, h.
  function placeOf(b, W, H) {
    var h = hOf(b), w = b.x1 - b.x0 + 1, room = 3.2 * h, x0 = clamp(b.x0 - room, 0, W), x1 = clamp(b.x1 + room + 1, 0, W), up = 0.7 * h + Math.abs(b.slope || 0) * (room + w / 2), y0 = clamp(b.y0 - up, 0, H), y1 = clamp(b.y1 + up + 1, 0, H);
    return { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H, dh: h / H, dx: mid(b) / W, dy: (b.y0 + b.y1) / 2 / H, dw: w / W, slope: b.slope || 0 };
  }
  // A box marked by hand, with room round it: for a longer number than the one he marked, and because
  // what's round a number says which is ink and which is paper.
  function roomy(p, W, H) {
    var m = 0.6 * p.h, k = 1.8 * p.h * H / W, x = clamp(p.x - k, 0, 1), y = clamp(p.y - m, 0, 1);
    return { x: x, y: y, w: clamp(p.x + p.w + k, 0, 1) - x, h: clamp(p.y + p.h + m, 0, 1) - y, box: { x: p.x, y: p.y, w: p.w, h: p.h } };
  }
  // The same place after the picture has moved a little.
  function shifted(p, dx, dy) {
    var q = Object.assign({}, p, { x: clamp(p.x + dx, 0, 1 - p.w), y: clamp(p.y + dy, 0, 1 - p.h), dx: p.dx + dx, dy: p.dy + dy });
    if (p.t) { q.mx = p.mx + dx; q.my = p.my + dy; }
    return q;
  }
  // The line at a place: g, the grey picture of just that part, w by h, cut at `s` of its pixels to
  // one of the picture's (W by H). -> { im, ln } or null
  function lineAt(g, w, h, p, W, H, s) {
    var by = !p.dh, q = p.box || p, bx = { x0: (q.x - p.x) * W * s, x1: (q.x + q.w - p.x) * W * s, y0: (q.y - p.y) * H * s, y1: (q.y + q.h - p.y) * H * s };
    var dh = by ? 0.55 * (bx.y1 - bx.y0) : p.dh * H * s, im = inkOf(g, w, h, Math.max(8, 1.5 * dh)), all = blobsOf(im.ink, w, h), bl = all;
    // (only what's in the box he drew, which can take in the edge of its tile too)
    if (by) bl = bl.filter(function (b) { var x = mid(b), y = (b.y0 + b.y1) / 2; return x > bx.x0 && x < bx.x1 && y > bx.y0 && y < bx.y1 && b.x1 - b.x0 < bx.x1 - bx.x0 - 2 && b.y1 - b.y0 < 1.06 * (bx.y1 - bx.y0) && !(b.y1 - b.y0 > 0.94 * (bx.y1 - bx.y0) && b.x1 - b.x0 < 0.12 * h); });
    var cx = by ? (bx.x0 + bx.x1) / 2 : (p.dx - p.x) * W * s, cy = by ? (bx.y0 + bx.y1) / 2 : (p.dy - p.y) * H * s, sl = p.slope || 0, lines = linesOf(bl, 4 * w, 4 * h, null, function () { return sl; }).lines, main = null;
    lines.forEach(function (l) {
      var lh = hOf(l), off = Math.abs((l.y0 + l.y1) / 2 - sl * (mid(l) - cx) - cy), away = Math.max(0, l.x0 - cx, cx - l.x1);
      if (by) { if (!main || lh > hOf(main)) main = l; return; }
      // (another number can be on the same line, in the next tile)
      if (lh < 0.62 * dh || lh > 1.5 * dh || off > 0.7 * dh || away > dh) return;
      l.off = away + 2 * off;
      if (!main || l.off < main.off) main = l;
    });
    if (!main) return null;
    var mh = hOf(main), box = { x0: main.x0, x1: main.x1, y0: main.y0, y1: main.y1, slope: sl };
    // with it, what belongs to it: a unit after it, an L or R either side, digits a wide gap apart
    // (a speck is only noise, but in small print it can be the decimal point, down at the digits' feet)
    var rest = bl.filter(function (b) { return (b.n > 3 || (mh < 16 && Math.abs(b.y1 - main.y1) < 0.25 * mh)) && main.parts.indexOf(b) < 0; });
    // (and past the box he drew, more digits as big as the ones in it and right by them, with their point)
    if (by) all.forEach(function (b) {
      var bh = hOf(b), near = Math.max(2.2, 0.12 * mh);
      if (bl.indexOf(b) < 0 && b.n > 3 && Math.abs(b.y1 - main.y1) < near && (Math.abs(bh - mh) < near || bh < 0.3 * mh && b.x1 - b.x0 < 0.35 * mh)) rest.push(b);
    });
    // (more: how much farther off than that to look)
    function gather(box, rest, more) {
      for (var took = true; took;) {
        took = rest.some(function (b, i) {
          var c = (b.y0 + b.y1) / 2 - sl * (mid(b) - (box.x0 + box.x1) / 2), right = b.x0 - box.x1, left = box.x0 - b.x1;
          if (c < box.y0 - 0.1 * mh || c > box.y1 + 0.15 * mh || hOf(b) > 1.4 * mh || hOf(b) < 0.08 * mh) return false;
          var far = by && bl.indexOf(b) < 0 ? 0.45 : 1;
          if (!(right > -0.5 * mh && right < (1.05 * far + more) * mh) && !(left > -0.3 * mh && left < (0.9 * far + more) * mh)) return false;
          if (b.x0 <= 1 && b.x1 - b.x0 < 0.2 * mh || b.x1 >= w - 2 && b.x1 - b.x0 < 0.2 * mh) return false;
          var was = (box.x0 + box.x1) / 2;
          box.x0 = Math.min(box.x0, b.x0); box.x1 = Math.max(box.x1, b.x1);
          var dy = sl * ((box.x0 + box.x1) / 2 - was);
          box.y0 += dy; box.y1 += dy;
          rest.splice(i, 1);
          return true;
        });
      }
      return box;
    }
    gather(box, rest, 0);
    // something as big as its digits only a little farther off: the number could be cut short, with a
    // digit or the point between them faded
    var wide = !by && rest.some(function (b) { return hOf(b) > 0.7 * mh && hOf(b) < 1.3 * mh; }) ? gather(Object.assign({}, box), rest.slice(), 0.45) : null;
    if (wide && wide.x0 === box.x0 && wide.x1 === box.x1) wide = null;
    // how many letters and digits it looks like (two halves of one, over each other, are one)
    var end = -1, big = 0;
    all.filter(function (b) { return hOf(b) >= 0.55 * mh && hOf(b) <= 1.3 * mh && mid(b) >= box.x0 && mid(b) <= box.x1 && (b.y0 + b.y1) / 2 > box.y0 - 0.1 * mh && (b.y0 + b.y1) / 2 < box.y1 + 0.1 * mh; }).sort(function (a, b) { return a.x0 - b.x0; }).forEach(function (b) { if (mid(b) > end) big++; end = Math.max(end, b.x1); });
    return { im: im, ln: box, main: main, big: big, wide: wide, all: all };
  }
  // Whether there's a hole in a number, where a digit has been lost in glare. In 77 fonts, two digits side
  // by side are never more than half a digit's height apart (nor a digit and its point, but in one with
  // letters all one width), and one that's gone leaves nearly a whole one. A point too faint to be a
  // shape explains its own gap when it was read, and a number spaced out evenly isn't holed.
  // at: from lineAt; rd: from readLine.
  function holed(at, rd) {
    var a = rd.t.search(/\d/), b = rd.t.length - 1, mh = hOf(at.main), last = null, end = 0, gaps = [], x0, x1, dot, pt = false;
    while (b > a && !/\d/.test(rd.t[b])) b--;
    if (a < 0 || b <= a) return false;
    x0 = rd.at[a] - 0.6 * mh; x1 = rd.at[b] + 0.6 * mh;
    if (a > 0) x0 = Math.max(x0, (rd.at[a - 1] + rd.at[a]) / 2);
    if (b < rd.t.length - 1) x1 = Math.min(x1, (rd.at[b] + rd.at[b + 1]) / 2);
    dot = rd.t.indexOf('.', a);
    at.all.filter(function (q) {
      var h = hOf(q), y = (q.y0 + q.y1) / 2 - (at.ln.slope || 0) * (mid(q) - mid(at.ln));
      q.tall = h > 0.5 * mh;
      return mid(q) > x0 && mid(q) < x1 && y > at.ln.y0 && y < at.ln.y1 + 0.1 * mh && h < 1.4 * mh && (q.tall || (dot > 0 && q.y1 > at.ln.y1 - 0.35 * mh && q.x1 - q.x0 < 0.4 * mh));
    }).sort(function (p, q) { return p.x0 - q.x0; }).forEach(function (q) {
      if (!q.tall) pt = true;
      if (last) gaps.push({ g: Math.max(0, q.x0 - end) / mh, x: (q.x0 + end) / 2, most: last.tall && q.tall ? 0.56 : 0.66 });
      end = last ? Math.max(end, q.x1) : q.x1;
      last = q;
    });
    return gaps.some(function (o) {
      var rest = gaps.filter(function (q) { return q !== o; }).map(function (q) { return q.g; }), most = o.most;
      if (!pt && dot > 0 && dot < b && o.x > rd.at[dot - 1] && o.x < rd.at[dot + 1]) most = 0.86;
      return o.g > (rest.length > 1 ? Math.max(most, 1.8 * middle(rest) + 0.1) : most + 0.1);
    });
  }
  // The number at a place: { v: valueOf, p (how sure), t (all it read) }, or null when there's no
  // line there. id: which number it is, because a carry can't have an L or an R, so what looks like
  // one was a digit. Anything it isn't sure of gets a second look, a little closer.
  var PLACES = { smash: 3, spin: 3, hang: 2 };   // (how many decimals it can have, when it's more than one)
  function readPlace(g, w, h, p, W, H, s, id) {
    var at = lineAt(g, w, h, p, W, H, s), sided = !id || FIELD[id].dir;
    if (!at) return null;
    function could(all) {
      // (a height isn't in degrees: with another number's unit beside it, it's another number)
      all = all.filter(function (q) { var x = id && valueOf(q.t, sided ? 2 : 1); return !x || suits(id, { unit: x.unit }); });
      var list = valuesOf(all, sided ? 2 : 1), fits = function (q) { return (sided || !(q.dir || q.minus || q.plus)) && q.dec <= (PLACES[id] || 1); };
      return possible(list, fits).filter(fits);
    }
    var a = readLine(at.im, at.ln, 8), v = a ? could(a.all) : [];
    if (!a) return null;
    if (!v.length || v[0].p < 0.9) {
      var st = stripOf(at.im, at.ln, { k: 1.09, y: 0.35 }), more = st ? could(beam(look(st.px, st.w), 8)) : [];
      var key = function (q) { return q.v + '/' + q.dec + q.dir + q.minus; };
      more.forEach(function (q) { var e = v.filter(function (x) { return key(x) === key(q); })[0]; if (e) e.p = 1 - (1 - e.p) * (1 - q.p); else v.push(q); });
      // two different answers: neither is more than half sure
      v.sort(function (x, y) { return y.p - x.p; });
      if (v.length > 1) v[0].p = v[0].p * v[0].p / (v[0].p + v[1].p);
    }
    // cut short: with what's just beyond it, it reads as a longer number, or one of its digits is gone.
    // This look says nothing, then
    if (v.length && at.wide) {
      var more2 = readLine(at.im, at.wide, 8), long = more2 && valuesOf(more2.all, 2)[0];
      if (long && long.digits > v[0].digits) return { v: null, p: 0, t: more2.t };
    }
    if (v.length && holed(at, a)) return { v: null, p: 0, t: a.t };
    // a shape it made nothing of could be a digit, or the L that makes it a left: never sure of that one
    if (v.length && at.big > a.t.replace(/[^0-9A-Z<>]/g, '').length) v[0].p = Math.min(v[0].p, 0.4);
    return { v: v[0] || null, p: v.length ? v[0].p : 0, t: a.t };
  }
  // The letters at a place, and where their middle is (as fractions of the picture): { t, x, y }, or null.
  function nameAt(g, w, h, p, W, H, s) {
    var at = lineAt(g, w, h, p, W, H, s), rd = at && readLine(at.im, at.ln, 3), t = rd ? lettersOf(rd.t) : '';
    return t ? { t: t, x: mid(at.ln) / s / W + p.x, y: (at.ln.y0 + at.ln.y1) / 2 / s / H + p.y } : null;
  }
  // Whether the name is still where it was, for a screen that can change or move: { dx, dy } (how far
  // it's moved, as fractions of the picture), or null when it isn't there. lab: a placeOf, with
  // `t`, its letters, and `mx`, `my`, their middle.
  function readName(g, w, h, lab, W, H, s) {
    var q = nameAt(g, w, h, lab, W, H, s), most = Math.max(1, Math.floor(lab.t.length / 4));
    if (!q || apart(q.t, lab.t, most) > most) return null;
    return { dx: q.x - lab.mx, dy: q.y - lab.my };
  }
  // Several looks at the same number, put together: { v, p, sure }. Two that agree back each other up,
  // and two that don't leave it unsure unless one of them is much the clearer.
  var SURE = 0.9;
  function settleLooks(looks) {
    var by = [];
    looks.forEach(function (o) {
      if (!o || !o.v) return;
      var k = o.v.v.toFixed(o.v.dec) + o.v.dir + (o.v.minus ? '-' : ''), e = by.filter(function (x) { return x.k === k; })[0];
      if (!e) by.push({ k: k, v: o.v, miss: 1 - o.p, n: 1 }); else { e.miss *= 1 - o.p; e.n++; }
    });
    if (!by.length) return { v: null, p: 0, sure: false };
    by.sort(function (a, b) { return a.miss - b.miss; });
    var p = 1 - by[0].miss, other = by[1] ? 1 - by[1].miss : 0;
    return { v: by[0].v, p: p * (1 - other), sure: p * (1 - other) >= SURE };
  }

  // A box on the screen, as fractions of the shared window (so it fits a bigger or smaller copy
  // of the same window), from two corners in pixels.
  function boxFrom(a, b, w, h) {
    var x0 = clamp(Math.min(a.x, b.x) / w, 0, 1), x1 = clamp(Math.max(a.x, b.x) / w, 0, 1);
    var y0 = clamp(Math.min(a.y, b.y) / h, 0, 1), y1 = clamp(Math.max(a.y, b.y) / h, 0, 1), r = function (v) { return Math.round(v * 1e5) / 1e5; };
    return { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) };
  }
  function okBox(b) { return !!b && [b.x, b.y, b.w, b.h].every(isNum) && b.x >= 0 && b.y >= 0 && b.w > 0.004 && b.h > 0.004 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001; }
  // What the finder got, as places to read from now on: { places: { id }, names: { id }, units }. g: the
  // picture it was found in, because each name is kept as it reads at its place there. A name with no
  // number yet has its place worked out from where the others' numbers are.
  function placesFrom(got, g) {
    var W = got.W, H = got.H, out = { places: {}, names: {}, units: Object.assign({}, got.units) }, off = [];
    Object.keys(got.at).forEach(function (id) {
      var v = got.at[id].at, n = got.labels[id].words[0].at;
      out.places[id] = placeOf(v, W, H);
      off.push({ x: v.x0 - n.x0, m: mid(v) - mid(n), y: (v.y0 + v.y1 - n.y0 - n.y1) / 2, h: hOf(v), w: v.x1 - v.x0, at: (n.y0 + n.y1) / 2 });
    });
    function usual(k) { return middle(off.map(function (o) { return o[k]; })); }
    function spread(k) { var u = usual(k); return middle(off.map(function (o) { return Math.abs(o[k] - u); })); }
    // how far down a number is from its name: the usual, or on a list a camera sees at an angle, what it is
    // between the nearest rows
    function down(y) {
      if (spread('y') < 0.2 * usual('h')) return usual('y');
      var l = off.slice().sort(function (a, b) { return Math.abs(a.at - y) - Math.abs(b.at - y); }), a = l[0], b = l.filter(function (o) { return Math.abs(o.at - a.at) > o.h; })[0];
      return b ? a.y + (b.y - a.y) * clamp((y - a.at) / (b.at - a.at), -1.5, 1.5) : a.y;
    }
    if (off.length > 2) Object.keys(got.labels).forEach(function (id) {
      if (!FIELD[id] || out.places[id] || got.labels[id].words.length > 1 && got.labels[id].stacked) return;
      var n = got.labels[id].words[0].at, h = usual('h'), w = usual('w'), y = (n.y0 + n.y1) / 2 + down((n.y0 + n.y1) / 2), x = spread('x') <= spread('m') ? n.x0 + usual('x') + w / 2 : mid(n) + usual('m');
      out.places[id] = Object.assign(placeOf({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, slope: n.slope }, W, H), { guess: true });
      out.units[id] = got.labels[id].unit && FIELD[id].units.indexOf(got.labels[id].unit) >= 0 ? got.labels[id].unit : unitOf(id, '');
    });
    Object.keys(got.labels).forEach(function (id) {
      if (!FIELD[id]) return;
      var p = placeOf(got.labels[id].words[0].at, W, H), r = rectOf(p, W, H), c = new Uint8ClampedArray(r.w * r.h), y;
      for (y = 0; y < r.h; y++) c.set(g.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w);
      p.x = r.x / W; p.y = r.y / H;
      var q = nameAt(c, r.w, r.h, p, W, H, 1);
      if (q && q.t.length > 2) out.names[id] = Object.assign(p, { t: q.t, mx: q.x, my: q.y });
    });
    return out;
  }
  // Enough found to read shots by: the carry, and another name that says it's a launch monitor.
  function enough(got) { return !!got.at.carry && got.names >= 2; }
  // The names are up, but no number for the carry yet: it's waiting for a shot.
  function expecting(got) { return !got.at.carry && !!got.labels.carry && got.names >= 2; }

  // Whether a reading is a shot it's had already. The launch monitor can fill in its numbers one
  // at a time: the same carry, total and side is the same shot whatever else has changed, and so is
  // the same carry and ball speed.
  function sameShot(a, b) {
    if (!a || !b) return false;
    function m(k) { return isNum(a[k]) && isNum(b[k]) ? Math.abs(a[k] - b[k]) < 0.05 : null; }
    if (!m('carry')) return false;
    return (m('total') !== false && m('side') !== false) || m('speed') === true;
  }

  // ----- In the browser: the shared window, or the camera -----
  var DOM = typeof document !== 'undefined' && typeof window !== 'undefined';
  function canShare() { return DOM && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia); }
  function canFilm() { return DOM && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function now() { return performance.now(); }
  // The part of a picture a place covers, in its pixels.
  function rectOf(p, W, H) {
    var x = Math.floor(p.x * W), y = Math.floor(p.y * H);
    return { x: x, y: y, w: Math.max(1, Math.min(W - x, Math.ceil(p.w * W))), h: Math.max(1, Math.min(H - y, Math.ceil(p.h * H))) };
  }
  // The number itself, with room for one more digit each side: what's watched for a change.
  function closeUp(p, W, H) {
    if (!p.dh) return rectOf(p, W, H);
    var h = p.dh * H, w = p.dw * W + 2.4 * h;
    return rectOf({ x: clamp(p.dx - w / 2 / W, 0, 1), y: clamp(p.dy - 0.62 * p.dh, 0, 1), w: w / W, h: 1.24 * p.dh }, W, H);
  }
  // A place cut out of a frame, grey, with big digits brought down to about 48 pixels.
  function cut(frame, p) {
    var W = frame.width, H = frame.height;
    if (!p.dh) p = roomy(p, W, H);
    var r = rectOf(p, W, H), s = Math.min(1, p.dh ? 48 / (p.dh * H) : 90 / (p.box.h * H)), c = canvas(r.w * s, r.h * s), x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(frame, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    // where the cut really starts, to the pixel
    return { g: grey(x.getImageData(0, 0, c.width, c.height).data), w: c.width, h: c.height, s: s, p: Object.assign({}, p, { x: r.x / W, y: r.y / H }) };
  }
  // Does some work a slice at a time, so the page stays smooth: step() gives true when it's done.
  function inSlices(step, done, fail) {
    function go() {
      var t = now();
      try { while (now() - t < 9) if (step()) { done(); return; } } catch (e) { fail(e); return; }
      setTimeout(go, 0);
    }
    go();
  }

  // The reader. Give it the shared window or the camera (a MediaStream) and it keeps a video of it
  // out of sight. First it looks for the numbers by their names, all over the picture, until it finds
  // them. From then on it takes a little copy of each number four times a second, and when they
  // change and settle, reads them all, twice, and puts the two looks together. A reading that isn't a
  // shot it's had already goes to onShot. When the names aren't where they were (another screen, or
  // the camera was knocked), it looks for them again.
  // opts: camera (it's a camera looking at the screen), settle (ms), onShot(reading), onRead(reading or
  // null, info: clash has the numbers when it read a carry that doesn't go with them), onState(state:
  // 'look' for the numbers, 'wait' for the first shot, 'read'; info: again when it's a second look at
  // numbers that are there, but that it couldn't read), onEnd(), onError(err).
  var SIG_W = 32, SIG_H = 12, FIND_W = 2000;
  function reader(opts) {
    opts = opts || {};
    var video = document.createElement('video'), stream = null, timer = 0, busy = false, held = false, paused = false, gen = 0;
    var state = 'look', by = null, places = {}, names = {}, units = {}, own = {}, signed = false, texts = {}, had = {};
    var det = detector({ settle: opts.settle || 700, most: opts.camera ? 1800 : 6000 }), last = null, seen = [], base = true, again = false, missed = 0, blanks = 0, noCarry = 0, clashed = false, stale = null, nextFind = 0, checked = 0;
    var sig = canvas(SIG_W, SIG_H), sx = sig.getContext('2d', { willReadFrequently: true }), full = null, small = null;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    // kept in the page (Safari only plays a video that is), but out of sight
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
    function ready() { return stream && video.videoWidth > 0 && video.readyState >= 2; }
    function ids() { return FIELDS.map(function (f) { return f.id; }).filter(function (id) { return places[id]; }); }
    function unit(id) { return unitOf(id, own[id] || units[id]); }
    function say(s, info) { var was = state; state = s; if (opts.onState && (was !== s || info)) opts.onState(s, info || {}); }
    function fail(e) { busy = false; if (opts.onError) opts.onError(e); }
    // the whole frame, copied, so every number is read from the same moment
    function grab() {
      if (!ready()) return null;
      if (!full || full.width !== video.videoWidth || full.height !== video.videoHeight) full = canvas(video.videoWidth, video.videoHeight);
      full.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0);
      return full;
    }
    function sample(from) {
      return ids().map(function (id) {
        var r = closeUp(places[id], from ? from.width : video.videoWidth, from ? from.height : video.videoHeight);
        sx.drawImage(from || video, r.x, r.y, r.w, r.h, 0, 0, SIG_W, SIG_H);
        return evened(grey(sx.getImageData(0, 0, SIG_W, SIG_H).data));
      });
    }
    // ----- looking for the numbers
    function look() {
      if (busy || !ready() || now() < nextFind) return;
      var W = video.videoWidth, H = video.videoHeight, k = Math.min(1, FIND_W / Math.max(W, H)), me = gen;
      if (!small || small.width !== Math.round(W * k) || small.height !== Math.round(H * k)) small = canvas(W * k, H * k);
      var x = small.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(video, 0, 0, small.width, small.height);
      var g = grey(x.getImageData(0, 0, small.width, small.height).data), f = finder(g, small.width, small.height);
      busy = true;
      inSlices(f.step, function () {
        busy = false;
        nextFind = now() + 450;
        if (me !== gen || held) return;
        var got = f.got;
        if (enough(got)) {
          var p = placesFrom(got, g);
          places = p.places; names = p.names; units = p.units;
          // the numbers it had been waiting for are a new shot
          if (state === 'wait') base = false;
          det.reset();
          missed = noCarry = 0;
          checked = now();
          say('read');
          readAll();
        } else if (expecting(got)) { base = false; say('wait'); } else say('look', { small: got.tall > 0 && got.tall < 9, names: got.names });
      }, fail);
    }
    // ----- reading them
    // The names are where they were: true, with everything moved along when the picture has moved a
    // little; false when they've gone, or moved apart (the camera came closer).
    function inPlace(fr) {
      if (by === 'hand') return true;
      var W = fr.width, H = fr.height, got = [], list = ['carry'].concat(ids().slice().reverse(), Object.keys(names)).filter(function (id, i, a) { return names[id] && a.indexOf(id) === i; });
      for (var i = 0; i < list.length && i < 5 && got.length < 2; i++) { var q = cut(fr, names[list[i]]), m = readName(q.g, q.w, q.h, q.p, W, H, q.s); if (m) got.push(m); }
      if (!got.length || (got[1] && Math.hypot((got[0].dx - got[1].dx) * W, (got[0].dy - got[1].dy) * H) > 0.4 * names[list[0]].dh * H + 3)) return false;
      var dx = got.reduce(function (s, m) { return s + m.dx / got.length; }, 0), dy = got.reduce(function (s, m) { return s + m.dy / got.length; }, 0);
      if (Math.abs(dx) * W > 1.5 || Math.abs(dy) * H > 1.5) {
        [places, names].forEach(function (o) { Object.keys(o).forEach(function (id) { o[id] = shifted(o[id], dx, dy); }); });
        det.reset();
      }
      return true;
    }
    function readAll() {
      if (busy) { again = true; return; }
      var fr = grab();
      if (!fr) return;
      if (!inPlace(fr)) { lost(); return; }
      missed = 0;
      det.keep(sample(fr));   // (a ball hit while this one's being read is a change from it)
      var list = ids(), me = gen, looks = {}, turn = 0, todo = [], t0 = 0, W = fr.width, H = fr.height;
      if (!list.length) return;
      busy = true;
      list.forEach(function (id) { looks[id] = []; });
      function take(which, then) {
        t0 = now();
        todo = which.map(function (id) { return { id: id, q: cut(full, places[id]) }; });
        inSlices(function () {
          var o = todo.shift();
          if (o) { var r = readPlace(o.q.g, o.q.w, o.q.h, o.q.p, W, H, o.q.s, o.id); looks[o.id].push(r); texts[o.id] = r ? r.t : ''; }
          return !todo.length;
        }, then, fail);
      }
      function value(id) {
        var o = settleLooks(looks[id]);
        if (o.v && o.v.minus && FIELD[id].dir) signed = true;
        return o.v && o.sure ? fieldValue(id, o.v, unit(id), signed) : null;
      }
      // a camera's picture is never quite still: when the carry and one more are the last shot's, it's only that
      var two = ['carry', 'speed', 'total', 'side', 'launch'].filter(function (id) { return places[id] && last && isNum(last[id]); }).slice(0, 2);
      if (opts.camera && two.length === 2 && !base) {
        take(two, function () {
          if (me !== gen || held) { busy = false; return; }
          if (two.every(function (id) { var v = value(id); return isNum(v) && Math.abs(v - last[id]) < 0.05; })) { over(); return; }
          two.forEach(function (id) { looks[id] = []; });
          turn = 1;
          take(list, next);
        });
      } else { turn = 1; take(list, next); }
      // a second look at them all, from a frame a moment later; then only at what isn't sure yet
      function next() {
        if (me !== gen || held) { busy = false; return; }
        var open = turn < 2 ? list : list.filter(function (id) { var o = settleLooks(looks[id]); return !o.sure && (o.v || had[id]); });
        if (!open.length || turn >= 4 || (turn >= 3 && open.indexOf('carry') < 0)) { done(); return; }
        setTimeout(function () { if (me !== gen || held || !grab()) { busy = false; return; } turn++; take(open, next); }, Math.max(0, 170 - (now() - t0)));
      }
      function done() {
        var got = {}, unsure = [], blank = [];
        list.forEach(function (id) {
          got[id] = value(id);
          if (got[id] != null) return;
          if (settleLooks(looks[id]).v) unsure.push(id); else if (had[id]) blank.push(id);
        });
        var rd = checkReading(got), clash = !rd && isNum(got.carry) ? got : null;
        // the shot on the screen when it starts isn't played. When it couldn't read that one, a shot with other
        // numbers than those it could is a new one.
        var first = base && !(rd && stale && !sameReading(bare(rd), bare(stale)));
        if (base && !rd) stale = got;
        var same = !!rd && (sameShot(rd, last) || seen.some(function (s) { return sameReading(rd, s); }));
        // the numbers can come up one after another: it waits a moment for one the last shot had
        if (rd && !first && !same && blank.length && blanks < 2) { blanks++; busy = false; setTimeout(function () { if (me === gen && !held && state === 'read') readAll(); }, 700); return; }
        blanks = 0;
        if (rd) {
          base = clashed = false;
          stale = null;
          noCarry = 0;
          rd.left = rd.left.concat(unsure.filter(function (id) { return rd.left.indexOf(id) < 0; }));
          list.forEach(function (id) { if (isNum(got[id])) { had[id] = true; delete places[id].guess; } });
          // the shot on the screen while it's paused is taken as played
          if (first || paused || !same) { last = rd; seen = seen.concat([rd]).slice(-60); }
        }
        if (opts.onRead) opts.onRead(rd, { first: first, same: same, texts: texts, paused: paused, unsure: unsure, clash: clash });
        if (rd && !first && !same && !paused && opts.onShot) opts.onShot(rd);
        // no carry where it was, twice: look for it again. One that doesn't go with the other numbers gets that
        // once, in case its place was cut short; after that it's left until something on the screen changes.
        if (!rd && by !== 'hand' && !(clash && clashed)) {
          if (++noCarry >= 2) { noCarry = 0; clashed = !!clash; nextFind = now() + 600; busy = false; again = false; say('look', { again: true }); return; }
          again = true;
        }
        over();
      }
      function over() { busy = false; if (again) { again = false; setTimeout(function () { if (me === gen && !held && state === 'read') readAll(); }, 250); } }
    }
    // Not where they were. One look can catch the screen halfway through changing; twice, and it's gone.
    function lost() {
      if (++missed < 2) { det.reset(); again = false; setTimeout(function () { if (state === 'read' && !busy && !held) readAll(); }, 500); return; }
      missed = 0;
      again = false;
      nextFind = 0;
      say('look');
    }
    function tick() {
      if (!ready() || held || busy) return;
      if (state !== 'read') { look(); return; }
      if (!ids().length) return;
      if (det.feed(sample(), now())) { checked = now(); clashed = false; readAll(); return; }
      // a camera can be knocked with nothing on the screen changing
      if (opts.camera && by !== 'hand' && !det.waiting() && now() - checked > 2500) { checked = now(); var fr = grab(); if (fr && !inPlace(fr)) lost(); else missed = 0; }
    }
    function fresh() { gen++; busy = again = clashed = false; stale = null; missed = blanks = noCarry = 0; nextFind = 0; det.reset(); }
    // a reading without its carry
    function bare(r) { return Object.assign({}, r, { carry: 0 }); }
    return {
      // start with the stream: the shared window, or the camera
      start: function (s) {
        stream = s;
        if (!video.isConnected) document.body.appendChild(video);
        video.srcObject = s;
        var tr = s.getVideoTracks()[0];
        if (tr) tr.addEventListener('ended', function () { if (stream === s && opts.onEnd) opts.onEnd(); });
        if (!timer) timer = setInterval(tick, 250);
        var p = video.play();
        return p && p.then ? p.then(function () { return true; }) : Promise.resolve(true);
      },
      stop: function () {
        gen++;
        if (timer) clearInterval(timer);
        timer = 0;
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        stream = null;
        video.srcObject = null;
        if (video.isConnected) video.remove();
      },
      // lets go of the picture for now, and keeps all it knows: start() with a new one carries on
      rest: function () {
        fresh();
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        stream = null;
        video.srcObject = null;
      },
      live: function () { return !!stream && stream.getVideoTracks().some(function (t) { return t.readyState === 'live'; }); },
      ready: ready,
      video: function () { return video; },
      size: function () { return ready() ? { w: video.videoWidth, h: video.videoHeight } : null; },
      state: function () { return state; },
      // boxes marked by hand ({ carry: {x, y, w, h}, ... } as fractions) and their units: it reads those,
      // and looks for nothing. None: it finds the numbers itself.
      setBoxes: function (b, u) {
        fresh();
        by = b && okBox(b.carry) ? 'hand' : null;
        places = {}; names = {}; units = {}; had = {}; own = u || {}; last = null; seen = []; base = true;
        if (by) { Object.keys(b).forEach(function (id) { if (FIELD[id] && okBox(b[id])) places[id] = { x: b[id].x, y: b[id].y, w: b[id].w, h: b[id].h }; }); state = 'read'; if (opts.onState) opts.onState('read'); setTimeout(function () { if (!busy && !held && state === 'read') readAll(); }, 0); } else { state = 'look'; if (opts.onState) opts.onState('look'); }
      },
      byHand: function () { return by === 'hand'; },
      // the units he's picked himself, in place of what the screen seemed to say
      setUnits: function (u) { own = u || {}; },
      unit: unit,
      // what it's reading: the numbers it found, in order
      found: ids,
      // what's in each of the places now, as text (for showing him what it read)
      texts: function () { return texts; },
      // the next reading only sets what's on the screen now: it isn't played
      rebase: function () { base = true; det.reset(); if (state !== 'read') return; if (!busy && !held && ready()) readAll(); else again = true; },
      pause: function (on) { paused = !!on; },
      // no reading while the page is somewhere else, or boxes are being marked
      hold: function (on) { held = !!on; fresh(); },
      paused: function () { return paused; },
      // a copy of the screen right now, for marking the boxes
      still: function () { var fr = grab(); if (!fr) return null; var c = canvas(fr.width, fr.height); c.getContext('2d').drawImage(fr, 0, 0); return c; },
      // reads one marked box from a still, for showing what it reads while marking
      readStill: function (id, still, box, u) {
        var q = cut(still, { x: box.x, y: box.y, w: box.w, h: box.h }), r = readPlace(q.g, q.w, q.h, q.p, still.width, still.height, q.s, id), v = r && r.v ? fieldValue(id, r.v, u, r.v.plus) : null;
        return { id: id, v: v, p: r ? r.p : 0, text: r ? r.t : '', unsure: !!r && r.p < SURE };
      },
      // draws the picture small, with what it's reading marked, so he can see it's working
      thumb: function (c) {
        if (!ready() || !c) return;
        var x = c.getContext('2d'), W = c.width, H = c.height, s = Math.min(W / video.videoWidth, H / video.videoHeight), w = video.videoWidth * s, h = video.videoHeight * s, ox = (W - w) / 2, oy = (H - h) / 2;
        x.fillStyle = '#000';
        x.fillRect(0, 0, W, H);
        x.drawImage(video, ox, oy, w, h);
        if (state !== 'read') return;
        x.strokeStyle = '#9be3b9';
        x.lineWidth = Math.max(1.5, W / 130);
        ids().forEach(function (id) { if (places[id].guess) return; var r = closeUp(places[id], w, h); x.strokeRect(ox + r.x, oy + r.y, r.w, r.h); });
      }
    };
  }

  return {
    FIELDS: FIELDS, FIELD: FIELD, NAMES: NAMES, SURE: SURE,
    valueOf: valueOf, fieldValue: fieldValue, checkReading: checkReading, sameReading: sameReading, sameShot: sameShot,
    curveFrom: curveFrom, toShot: toShot, toRecord: toRecord, readingText: readingText, factor: factor, unitOf: unitOf,
    evened: evened, changed: changed, detector: detector, grey: grey, inkOf: inkOf, onStroke: onStroke, drawn: drawn, blobsOf: blobsOf, linesOf: linesOf, tiltOf: tiltOf,
    look: look, stripOf: stripOf, beam: beam, alignAt: alignAt, readLine: readLine, valuesOf: valuesOf,
    nameOf: nameOf, piecesOf: piecesOf, findNames: findNames, findNumbers: findNumbers, pair: pair, unitsFor: unitsFor, finder: finder, find: find, layOut: layOut,
    placeOf: placeOf, roomy: roomy, placesFrom: placesFrom, shifted: shifted, readPlace: readPlace, nameAt: nameAt, readName: readName, rectOf: rectOf, settleLooks: settleLooks, enough: enough, expecting: expecting, cut: cut,
    boxFrom: boxFrom, okBox: okBox, canShare: canShare, canFilm: canFilm, reader: reader
  };
});
