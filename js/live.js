/* The H Golf: reading a launch monitor's screen, live. The page watches the screen of the iPad (or
   phone) running the Rapsodo app: on a computer, mirrored to it and shared from its window; or
   through a phone's or a computer's camera. It finds each number by the name printed beside it
   (Carry, Total, Ball Speed...), reads them all whenever they change and settle, and the game
   plays every new shot.
   The reading is done by a small network of its own (js/live-net.js) that knows only the names,
   numbers and units a launch monitor shows. Everything but the capture works on plain grey pixels
   with no DOM, so the tests run it in node too. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./photo.js'), require('./live-net.js'), require('./flight.js'));
  else root.GolfLive = factory(root.GolfPhoto, root.GolfLiveNet, root.GolfFlight);
})(typeof self !== 'undefined' ? self : this, function (PHOTO, WEIGHTS, FL) {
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

  // The reading as a shot for the game, in the data files' keys (offline_ft: negative is left).
  function toShot(r, club) {
    var s = {
      club: club, carry_yds: r1(r.carry), total_yds: isNum(r.total) ? r1(r.total) : null,
      ball_speed_mph: isNum(r.speed) ? r1(r.speed) : null, launch_deg: isNum(r.launch) ? r1(r.launch) : null,
      apex_ft: isNum(r.apex) ? r1(r.apex) : null, landing_deg: isNum(r.descent) ? r1(r.descent) : null,
      hang_time_s: isNum(r.hang) ? r1(r.hang) : null, offline_ft: isNum(r.side) ? r1(r.side) : 0, curve_ft: null
    };
    // the curve that takes it from the direction it started in to its side number, for drawing the flight
    if (isNum(r.start) && isNum(r.side)) s.curve_ft = r1(clamp(FL.curveOf({ carry_yds: r.carry, total_yds: r.total, offline_ft: r.side, launch_dir_deg: r.start }), -150, 150));
    // no side number on the screen: straight on, the way it started (the same sum the other way round, with no curve)
    else if (isNum(r.start)) {
      s.offline_ft = r1(3 * Math.tan(r.start * Math.PI / 180) * (r.carry + 0.6 * (isNum(r.total) ? r.total - r.carry : 0.06 * r.carry)));
      s.curve_ft = 0;
    }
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

  // The reading in a few words: "152.3 carry · 160.1 total · 4.2 yds right", or "started 1.6° right" when the screen
  // has no side number.
  function readingText(r, units) {
    if (!r) return '';
    units = units || {};
    var out = [r1(r.carry) + ' carry'];
    if (isNum(r.total)) out.push(r1(r.total) + ' total');
    if (isNum(r.side)) {
      var u = unitOf('side', units.side), v = Math.abs(r.side) / factor('side', u);
      out.push(r1(v) === 0 ? 'straight' : r1(v) + ' ' + u + ' ' + (r.side < 0 ? 'left' : 'right'));
    } else if (isNum(r.start)) out.push(r1(r.start) === 0 ? 'started straight' : 'started ' + r1(Math.abs(r.start)) + '° ' + (r.start < 0 ? 'left' : 'right'));
    if (isNum(r.speed)) out.push(r1(r.speed / factor('speed', units.speed)) + ' ' + unitOf('speed', units.speed));
    return out.join(' · ');
  }

  // ----- Spotting a new shot -----
  // A number's little copy, set to its own light, so a camera brightening the picture isn't a change.
  // least: how much there has to be in it to count for all of that (a blank part of a list is only noise).
  function evened(g, least) {
    var n = g.length, m = 0, v = 0, i, out = new Float32Array(n);
    for (i = 0; i < n; i++) m += g[i] / n;
    for (i = 0; i < n; i++) v += (g[i] - m) * (g[i] - m) / n;
    out.ink = Math.sqrt(v);
    v = Math.max(least || 8, out.ink);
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
  // Some apps put their numbers over a live picture of him, which never stops moving: a place that's been
  // changing all the time isn't waited for, as long as there's another with something in it to go by.
  function detector(opts) {
    var settle = (opts && opts.settle) || 700, most = (opts && opts.most) || Infinity, prev = null, still = null, at = 0, from = 0, pending = false, busy = [], off = [];
    return {
      feed: function (sigs, now) {
        var like = !!prev && prev.length === sigs.length, moves = sigs.map(function (s, i) { return like && changed(prev[i], s); });
        if (!like) busy = off = [];
        busy = sigs.map(function (s, i) { return 0.85 * (busy[i] || 0) + (moves[i] ? 0.15 : 0); });
        off = busy.map(function (v, i) { return v > (off[i] ? 0.25 : 0.6); });
        var some = sigs.some(function (s, i) { return !off[i] && !(s.ink < 12); }), counts = function (i) { return !some || !off[i]; };
        var moved = !!prev && (!like || moves.some(function (m, i) { return m && counts(i); }));
        if (still && still.length === sigs.length) still = still.map(function (s, i) { return counts(i) ? s : sigs[i]; });
        if (!moved && !pending && still && (still.length !== sigs.length || sigs.some(function (s, i) { return counts(i) && changed(still[i], s); }))) { pending = true; at = from = now; }
        prev = sigs;
        if (!still) still = sigs;
        if (moved) { if (!pending) from = now; pending = true; at = now; }
        if (pending && (now - at >= settle || now - from >= most)) { pending = false; still = sigs; return true; }
        return false;
      },
      reset: function () { prev = null; still = null; pending = false; busy = off = []; },
      // what's on the screen as it's being read: from here on, anything else is a change
      keep: function (sigs) { if (!prev || prev.length !== sigs.length) busy = off = []; prev = still = sigs; pending = false; },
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
  // round to look, in pixels: no farther than it needs to, because by the edge of the screen there's the
  // room as well. -> { d: the differences, ink: dark where there's ink, w, h }
  function inkOf(g, w, h, reach) {
    reach = reach || 0.09 * Math.min(w, h);
    var c = Math.max(2, Math.round(reach / 12)), cw = Math.ceil(w / c), ch = Math.ceil(h / c), low = new Uint8Array(cw * ch), mid = new Float32Array(cw * ch), x, y, i, j;
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
      var sum = 0, n = 0, y1 = Math.min(h, (y + 1) * c), x1 = Math.min(w, (x + 1) * c);
      for (j = y * c; j < y1; j++) for (i = x * c; i < x1; i++) { sum += g[j * w + i]; n++; }
      low[y * cw + x] = sum / n;
    }
    var R = Math.max(3, Math.round(reach / c)), hist = new Int32Array(64);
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
        i = y * w + x;
        d[i] = Math.abs(g[i] - bg);
        dh[d[i]]++;   // (the whole number it's kept as: a fraction would count for nothing)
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
  // The same for numbers over a picture (some apps put them over what the camera sees), where a digit can melt
  // into whatever's behind it: by their light alone. They're brighter than all of it (dark: darker), so down from
  // their level there's a gap with hardly anything in it, and what's past that is ink. null when there's no gap.
  function lightOf(g, w, h, dark) {
    var n = w * h, hist = new Int32Array(256), more = new Int32Array(257), t, i, top = 0, d, ink, k;
    for (i = 0; i < n; i++) hist[dark ? 255 - g[i] : g[i]]++;
    for (t = 255; t >= 0; t--) more[t] = more[t + 1] + hist[t];
    // the first stretch of over 30 levels where 10 more bring in hardly any more of it
    for (t = 255; t > 10 && more[t] < 0.4 * n; t--) {
      if (more[t] > 0.01 * n && more[t - 10] - more[t] < 0.07 * more[t]) top = top || t;
      else if (top - t > 30) break;
      else top = 0;
    }
    if (top - t <= 30) return null;
    d = new Uint8ClampedArray(n); ink = new Uint8ClampedArray(n); k = 200 / (top - t);
    for (i = 0; i < n; i++) { d[i] = ((dark ? 255 - g[i] : g[i]) - t) * k; ink[i] = d[i] > 100 ? 0 : 255; }
    return { g: d, d: d, ink: ink, w: w, h: h };
  }
  // What a line's on (at: what lineAt found). off: how much of the paper round it isn't the shade the rest is, 0 to 1:
  // next to none on a tile, and more where light falls on one, or over a picture. (Right by a letter it's neither, so
  // that isn't counted.) hid: how much of the spot where its next digit would be, one side or the other, is about the
  // digits' own shade with no letter there to say why: one could be there, melted into what's behind it. It's all of
  // it when something taller than the digits has run into the line itself.
  function paper(at) {
    var im = at.im, ln = at.ln, w = im.w, h = hOf(ln), r = Math.max(2, Math.round(0.08 * h)), y0 = Math.max(0, Math.round(ln.y0 - 0.1 * h)), y1 = Math.min(im.h - 1, Math.round(ln.y1 + 0.1 * h));
    var own = new Int32Array(256), all = new Int32Array(256), n = 0, off = 0, ink, m, i;
    var blobs = at.all.filter(function (b) { return b.y1 >= y0 && b.y0 <= y1 && !at.walls.some(function (q) { return q.b === b; }); });
    function tall(b) { return hOf(b) > 1.25 * at.dh; }
    function middleOf(hist) { var m = 0, t = 0, n = 0, i; for (i = 0; i < 256; i++) n += hist[i]; while (m < 255 && (t += hist[m]) < n / 2) m++; return m; }
    function bare(x, y) {
      for (var j = -r; j <= r; j += r / 2) for (var i = -r; i <= r; i += r / 2) if (im.ink[clamp(Math.round(y + j), 0, im.h - 1) * w + clamp(Math.round(x + i), 0, w - 1)] < 200) return false;
      return true;
    }
    function over(x0, x1, go) { for (var y = y0; y <= y1; y += 2) for (var x = Math.max(0, Math.round(x0)); x <= Math.min(w - 1, x1); x += 2) go(x, y, y * w + x); }
    over(ln.x0 - 0.5 * h, ln.x1 + 0.5 * h, function (x, y, o) { if (bare(x, y)) { all[im.g[o]]++; n++; } else if (x >= ln.x0 && x <= ln.x1 && im.ink[o] < 40) own[im.g[o]]++; });
    m = middleOf(all); ink = middleOf(own);
    for (i = 0; i < 256; i++) if (Math.abs(i - m) > 14) off += all[i];
    function hiding(x0, x1) {
      var n = 0, t = 0, letters = blobs.filter(function (b) { return b.x1 >= x0 && b.x0 <= x1 && !tall(b) && b.x1 - b.x0 < 1.2 * h; });
      at.walls.forEach(function (q) { if (q.x < ln.x0) x0 = Math.max(x0, q.x + 0.06 * h + 1); else if (q.x > ln.x1) x1 = Math.min(x1, q.x - 0.06 * h - 1); });
      over(x0, x1, function (x, y, o) { n++; if (Math.abs(im.g[o] - ink) < 0.4 * Math.abs(ink - m) && !letters.some(function (b) { return x >= b.x0 - 1 && x <= b.x1 + 1 && y >= b.y0 - 1 && y <= b.y1 + 1; })) t++; });
      return n ? t / n : 0;
    }
    return { off: n ? off / n : 1, hid: blobs.some(function (b) { return tall(b) && mid(b) > ln.x0 && mid(b) < ln.x1; }) ? 1 : Math.max(hiding(ln.x0 - 0.6 * h, ln.x0 - 0.04 * h), hiding(ln.x1 + 0.04 * h, ln.x1 + 0.6 * h)) };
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
    // (small letters can run together into one long shape, but a solid bar isn't one, nor is the thin line between
    // two tiles)
    var big = blobs.filter(function (b) { var bw = b.x1 - b.x0 + 1, bh = hOf(b), full = b.n / bw / bh; return bh >= 6 && bh <= 0.34 * H && (bh < 40 || bw > 0.035 * bh) && bw <= (full < 0.78 ? 14 : 5) * bh && bw < 0.3 * W && full >= 0.1 && (!im || bh < 12 || drawn(im, b)); });
    big.sort(function (a, b) { return a.x0 - b.x0; });
    var n = big.length, of = big.map(function (b, i) { return i; });
    function top(i) { while (of[i] !== i) i = of[i]; return i; }
    // a decimal point between two digits, down at their feet, or a comma that hangs from them with a digit close on both sides
    // (in widely spaced lettering "6,279" can look like a 6 and then another number)
    function pointed(a, b, h) {
      return blobs.some(function (d) {
        var tall = d.y1 - d.y0;
        if (d.x0 <= a.x1 - 1 || d.x1 >= b.x0 + 1 || d.x1 - d.x0 >= 0.35 * h) return false;
        return (tall < 0.3 * h && d.y1 > a.y1 - 0.25 * h && d.y1 < a.y1 + 0.2 * h) || (tall < 0.5 * h && d.y0 > a.y1 - 0.3 * h && d.y1 < a.y1 + 0.4 * h && d.x0 - a.x1 < 0.42 * h && b.x0 - d.x1 < 0.42 * h);
      });
    }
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
  // How the lines run: level on a shared window, a little up or downhill where a camera looks at the screen
  // from an angle, and by more or less at the top than at the foot when it's off to one side. Lines that are level
  // on the screen all meet at one point a long way off, so two numbers say it for the whole picture: A, the slope
  // across its middle, and C, how much more it is at the foot than at the top. The right two put the feet of the most
  // letters on the same few lines. (A few letters say too little of it on their own, and part of a photo on the
  // screen can look like some.)
  // -> a function: the slope at (x, y)
  function tiltOf(groups, W, H) {
    var X = [], Y = [], n, N = Math.ceil(1.6 * H) + 8, bin = new Float32Array(N), level, best;
    groups.forEach(function (p) { if (p.length > 1 && p.length <= 40) p.forEach(function (b) { if (hOf(b) < 0.12 * H) { X.push(mid(b) - W / 2); Y.push(b.y1); } }); });
    n = X.length;
    // where a foot's line crosses the middle of the picture
    function across(x, y, A, C) { return (y - (A - C / 2) * x) / (1 + C * x / H); }
    function score(A, C, soft) {
      var s = 0, i, k, y, v;
      bin.fill(0);
      for (i = 0; i < n; i++) { y = across(X[i], Y[i], A, C) + 0.3 * H; k = Math.floor(y); if (k > 0 && k < N - 2) { bin[k] += k + 1 - y; bin[k + 1] += y - k; } }
      for (k = 1; k < N - 1; k++) { v = soft ? bin[k - 1] / 2 + bin[k] + bin[k + 1] / 2 : bin[k]; s += v * v; }
      return s;
    }
    function round(A, C, a, c, na, nc, soft) {
      var top = null;
      for (var i = -na; i <= na; i++) for (var j = -nc; j <= nc; j++) { var s = score(A + i * a, C + j * c, soft); if (!top || s > top.s) top = { s: s, A: A + i * a, C: C + j * c }; }
      return top;
    }
    level = function () { return 0; };
    if (n < 8) return level;
    best = round(0, 0, 0.004, 0.016, 32, 25, true);
    best = round(best.A, best.C, 0.001, 0.004, 5, 5, false);
    if (best.s < 1.05 * score(0, 0, false)) return level;
    return function (x, y) { return clamp(best.A + best.C * (across(x - W / 2, y, best.A, best.C) / H - 0.5), -0.25, 0.25); };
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
    launch: ['LAUNCH', 'LAUNCHANGLE', 'LAUNCHANG', 'VERTICALLAUNCH', 'VERTLAUNCH', 'VLA', 'LAUNCHV'],
    start: ['LAUNCHDIRECTION', 'LAUNCHDIR', 'DIRECTION', 'STARTDIRECTION', 'STARTLINE', 'HORIZONTALLAUNCH', 'HLA', 'LAUNCHH', 'SIDEANGLE'],
    apex: ['APEX', 'APEXHEIGHT', 'HEIGHT', 'MAXHEIGHT', 'PEAKHEIGHT', 'MAXIMUMHEIGHT', 'MAXHGT'],
    descent: ['DESCENT', 'DESCENTANGLE', 'DESCENTANG', 'LANDINGANGLE', 'LANDANGLE', 'LANDING', 'ANGLEOFDESCENT'],
    spin: ['SPIN', 'SPINRATE', 'BACKSPIN', 'TOTALSPIN'],
    hang: ['HANGTIME', 'HANG', 'FLIGHTTIME', 'AIRTIME'],
    // named so that their numbers aren't taken for another's
    '-axis': ['SPINAXIS', 'SPINTILT', 'TILTAXIS', 'SIDESPIN'],
    '-attack': ['ATTACKANGLE', 'ATTACKANG', 'ANGLEOFATTACK', 'ATTACK', 'AOA'],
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
    }).filter(function (c) {
      // ("Launch" with a word after it that couldn't be read may be "Launch direction". Both are in degrees, so nothing
      // else would tell: it's no name, then)
      var next = c.id === 'launch' && c.words.length === 1 && after(c.words[0]);
      return !next || !wordy(next) || used.indexOf(next) >= 0;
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
      var g = { x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, gx0: w.gx0 == null ? w.x0 : w.gx0, gx1: w.gx1 == null ? w.x1 : w.gx1, at: w.at, val: w.val || null, p: w.p, t: w.t, unit: w.unit || '', dir: w.dir || '', dash: w.kind === 'dash' };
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
    var all = SIDES.map(function (side) {
      var got = side === 'right' || side === 'left' ? rows(side) : { side: side, got: match(side, names, nums, 2) };
      if (got.score == null) got.score = score(got.got);
      return got;
    }).sort(function (a, b) { return b.score - a.score; }), best = all[0];
    // when a few names are all it has, another way round can fit about as well and give a name another number: then
    // there's no telling, and none has one. (The right way round is far ahead of the next, even through a camera set
    // up badly.)
    if (all.some(function (o) { return o !== best && o.score > 0.8 * best.score && o.got.some(function (a) { return best.got.some(function (b) { return a.nm === b.nm && a.v !== b.v; }); }); })) return { side: best.side, of: names.map(function (nm) { return { nm: nm, v: null }; }) };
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
  // ----- A list of shots -----
  // Some screens list the shots, a ball a row under the names: the same names as on their big tiles, or
  // the only ones there are. Three names or more side by side, with rows of numbers lined up under them. A
  // row of tiles isn't one: its numbers are big, close under their names, and there's only one row before
  // the next names. -> { h (how tall the names are), names, cols: [{ id, nm, x, gap }], rows: [{ y, h (its
  // digits), of: { id: number }, not (an average, say) }] },
  // top row first and none before the first shot; or null.
  var NOT_SHOT = /^(AVG|AVERAGE|AVERAGES|MEAN|MEDIAN|MAX|MIN|BEST|STD|STDEV|STDDEV|DEV|SD|DISPERSION|CONSISTENCY)$/;
  function high(b) { return (b.y0 + b.y1) / 2; }
  function listOf(names, nums, pieces, W) {
    var best = null, tried = [];
    names.forEach(function (seed) {
      if (tried.indexOf(seed) >= 0) return;
      var h = hOf(seed.words[0]), ids = {}, G = names.filter(function (q) { var k = hOf(q.words[0]) / h; return k < 1.4 && k > 0.7 && level(q, seed); }).sort(function (a, b) { return mid(a) - mid(b); }).filter(function (q) { var twice = ids[q.id]; ids[q.id] = true; return !twice; });
      tried = tried.concat(G);
      var got = G.length > 2 && under(G, h);
      if (got && (!best || got.rows.length - best.rows.length || got.cols.length - best.cols.length) > 0) best = got;
    });
    return best;

    function by(nm, v) { return fit('below', nm, v, W, names) != null || fit('above', nm, v, W, names) != null; }
    function under(G, h) {
      var foot = Math.max.apply(null, G.map(function (q) { return q.y1; })), cells = [], rows = [], n = G.length;
      var cols = G.map(function (nm, i) { return { id: nm.id, nm: nm, x: mid(nm), gap: Math.min(i ? mid(nm) - mid(G[i - 1]) : Infinity, i + 1 < n ? mid(G[i + 1]) - mid(nm) : Infinity) }; });
      var x0 = cols[0].x - 0.6 * cols[0].gap, x1 = cols[n - 1].x + 0.6 * cols[n - 1].gap;
      // each number under them, in the column it lines up with: by its middle, or by its left or right edge
      nums.forEach(function (v) {
        var c = null, off = Infinity;
        if (v.y0 < foot - 0.2 * h || mid(v) < x0 || mid(v) > x1) return;
        cols.forEach(function (q) { var o = Math.min(Math.abs(mid(v) - q.x), Math.abs(v.gx0 - q.nm.x0), Math.abs(v.gx1 - q.nm.x1)); if (o < off) { off = o; c = q; } });
        if (off <= 0.3 * c.gap && suits(c.id, v)) cells.push({ id: c.id, v: v, off: off });
      });
      cells.sort(function (a, b) { return high(a.v) - high(b.v); });
      cells.forEach(function (o) {
        var r = rows[rows.length - 1], t = hOf(o.v);
        if (o.v.dash) return;
        if (!r || high(o.v) - r.y > 0.6 * Math.max(r.h, t)) { rows.push({ y: high(o.v), h: t, all: [o] }); return; }
        r.all.push(o);
        r.h = middle(r.all.map(function (q) { return hOf(q.v); }));
        r.y = middle(r.all.map(function (q) { return high(q.v); }));
      });
      rows = rows.filter(function (r) {
        r.of = {};
        r.all.concat(cells.filter(function (o) { return o.v.dash && Math.abs(high(o.v) - r.y) < 0.6 * r.h; })).sort(function (a, b) { return a.off - b.off; }).forEach(function (o) { if (!r.of[o.id]) r.of[o.id] = o.v; });
        r.n = Object.keys(r.of).filter(function (id) { return !r.of[id].dash; }).length;
        delete r.all;
        return r.n > 1;
      });
      // as far down as it goes on the same way: digits of one size, no more than a missing row apart, and
      // no words between two rows (those would be the next names; but right under a list's own names are their units,
      // and one of those can be misread)
      var pitch = Infinity, end = rows.length;
      for (var i = 0; i < end; i++) {
        var r = rows[i], up = i ? rows[i - 1] : null, step = up ? r.y - up.y : r.y - foot, t = up ? up.y : foot + 1.8 * h;
        if (r.h > 2.6 * h || (up ? r.h > 1.3 * rows[0].h || r.h < rows[0].h / 1.3 || step > 2.4 * pitch : step > 15 * h) || pieces.some(function (q) { return q.kind === 'word' && q.p > 0.5 && lettersOf(q.t).length > 2 && mid(q) > x0 && mid(q) < x1 && q.y0 > t + 0.4 * r.h && q.y1 < r.y - 0.4 * r.h; })) end = i;
        else if (up) pitch = Math.min(pitch, step);
      }
      rows = rows.slice(0, end);
      if (!rows.length) {
        // the names of a list with nothing in it yet: there's no number (or dash) by them (one by one of them can be a
        // speck, and "1" is only a line, which can be a long one)
        if (cols.filter(function (c) { return nums.some(function (v) { return !/^1+$/.test(v.t) && by(c.nm, v); }); }).length > (n > 3 ? 1 : 0)) return null;
      } else if (rows.length === 1) {
        // one row: a list's, when it's too far under its names to be a tile's, or the tiles have those names too
        var one = rows[0], far = cols.every(function (c) { return !one.of[c.id] || fit('below', c.nm, one.of[c.id], W, names) == null; });
        if (!far && !names.some(function (q) { return G.indexOf(q) < 0 && G.some(function (nm) { return nm.id === q.id; }); })) return null;
        if (names.some(function (q) { return G.indexOf(q) < 0 && cols.some(function (c) { return one.of[c.id] && by(q, one.of[c.id]); }); })) return null;
      }
      rows.forEach(function (r) {
        pieces.forEach(function (q) {
          if (Math.abs(high(q) - r.y) > 0.6 * r.h) return;
          if (/[A-Z]/.test(q.t) && NOT_SHOT.test(lettersOf(q.t))) r.not = true;
        });
      });
      // (where he scrolls it across, the side can be how far to the side it carried)
      if (!cols.some(function (c) { return c.id === 'side'; })) cols.forEach(function (c) { if (c.id === 'sidecarry') { c.id = 'side'; rows.forEach(function (r) { if (r.of.sidecarry) { r.of.side = r.of.sidecarry; delete r.of.sidecarry; } }); } });
      rows.forEach(function (r) { r.d = r.y - high(G[0]); });
      return { h: h, names: G, cols: cols, rows: rows };
    }
  }
  // The row whose numbers are up on the big tiles too, more of them than any other row's: { row, on: { id: the
  // number on its tile } }, or null. big: the numbers on the screen that aren't the list's.
  function onTiles(rows, big) {
    var top = 0, got = null;
    rows.forEach(function (r) {
      var on = {}, n = 0;
      if (r.not || rows.some(function (q) { return got && q === got.row && alike(q, r); })) return;
      Object.keys(r.of).forEach(function (id) {
        var a = r.of[id], t = !a.dash && big.filter(function (v) { return !v.dash && hOf(v) > 1.5 * r.h && v.val.v === a.val.v && v.val.dec === a.val.dec; })[0];
        if (t) { on[id] = t; n++; }
      });
      if (n && n >= top) { got = n > top ? { row: r, on: on } : null; top = n; }
    });
    return got;
  }
  // The same number, as two parts of a screen show it: one of them can be to the nearest whole one.
  function near(a, b) { return a.dec === b.dec ? a.v === b.v : Math.abs(a.v - b.v) <= 0.5 * Math.pow(10, -Math.min(a.dec, b.dec)) + 1e-6; }
  // Two looks at a ball's numbers, { id: number } each: how many are the same, and how many aren't. (One can
  // be misread at a glance, so what it isn't sure of doesn't count against it.)
  function agree(a, b) {
    var out = { same: 0, not: 0 };
    Object.keys(a).forEach(function (id) {
      var p = a[id], q = b[id];
      if (!q || p.dash || q.dash) return;
      if (near(p.val, q.val)) out.same++; else if (p.p > 0.8 && q.p > 0.8) out.not++;
    });
    return out;
  }
  // Two rows, a look apart, that are the same ball.
  function alike(a, b) { var n = agree(a.of, b.of); return n.same >= Math.min(2, n.same + n.not) && n.same > 2 * n.not; }
  // How a list's rows line up with the ones at the last look: { k: how many more there are on top now, same, not:
  // how many of the ones they both have are the same ball, and aren't }, or null.
  function lineUp(was, now) {
    var best = null, i, k;
    for (k = 1 - was.length; k < now.length; k++) {
      var same = 0, not = 0;
      for (i = Math.max(0, -k); i < was.length && i + k < now.length; i++) if (alike(was[i], now[i + k])) same++; else not++;
      if (same > not && (!best || same - not > best.same - best.not)) best = { k: k, same: same, not: not };
    }
    return best;
  }
  // What's come in on a list since the last look. A new ball's row goes in at the top or the foot, whichever
  // the app does, and the others move along. was, now: its rows then and now; end: the end they've come in at
  // ('top' or 'foot', '' until that's been seen: rows at the other end are only him scrolling it); empty: there's
  // been nothing on it since.
  // -> { row: the newest one, or null, end, fresh: the rows that weren't there, lost: it can't tell }
  function cameIn(was, now, end, empty) {
    var best = lineUp(was, now), one = now.length === 1 && (was.length < 2 || empty);
    // (the first one there, or one row that every ball takes over, is new)
    if (!best) return { row: one ? now[0] : null, end: end, fresh: now, lost: now.length > 0 && !one };
    var fresh = now.filter(function (r, i) { return i < best.k || i >= was.length + best.k; }), top = best.k > 0, foot = now.length - was.length - best.k > 0, at = top && foot ? end : top ? 'top' : foot ? 'foot' : '';
    if (!fresh.length && !best.not) return { row: null, end: end, fresh: fresh, lost: false };
    // a row that isn't what it was, in among them, is too much to go by; and until it's known which end they come in
    // at, so is anything but one more, with the rows where rows were (he's scrolled it, then)
    var step = now.length > 1 ? now[1].d - now[0].d : 0, off = Math.abs(now[0].d - was[0].d);
    if (step > 0) off = Math.abs(off - step * Math.round(off / step));
    if (best.not || !at || (!end && (fresh.length > 1 || off > now[0].h))) return { row: null, end: end, fresh: fresh, lost: true };
    if (end && at !== end) return { row: null, end: end, fresh: [], lost: false };
    return { row: at === 'top' ? now[0] : now[now.length - 1], end: at, fresh: fresh, lost: false };
  }
  // A list can have their average on it too, with no name to say so. With a few balls it's the mean of the others;
  // with more than there's room for, it's the row that stays where it is and changes, while the rest move along by
  // it. (With one ball, it's the same as that one.) -> 'top', 'foot' or ''
  function averageAt(was, now) {
    var got = '';
    if (now.length < 3) return '';
    [0, now.length - 1].forEach(function (i) {
      var is = 0, not = 0;
      ['carry', 'total', 'speed', 'club', 'launch'].forEach(function (id) {
        var v = now.map(function (r) { return r.of[id]; }), mean = 0;
        if (v.some(function (q) { return !q || q.dash || q.val.dec !== 1; })) return;
        v.forEach(function (q, j) { if (j !== i) mean += q.val.v / (now.length - 1); });
        if (Math.abs(v[i].val.v - mean) < 0.11) is++; else not++;
      });
      if (is > 2 && !not) got = i ? 'foot' : 'top';
    });
    function neat(a, b) { var l = lineUp(a, b); return !!l && !l.not && l.same > 1; }
    if (got || was.length < 3 || neat(was, now)) return got;
    var top = neat(was.slice(1), now.slice(1)), foot = neat(was.slice(0, -1), now.slice(0, -1));
    return top && !foot ? 'top' : foot && !top ? 'foot' : '';
  }
  // Which ball to read, from a list's rows and what the tiles say at a glance (up: { id: number }; the last ball's,
  // big, and some of them over a live picture, so one can be misread). was: { rows, end, avg (averageAt), empty:
  // there were none at the last look, up: what the tiles said then, tiled: it knows where they are, book: all the
  // rows there've been }; base: what's there now was hit before. -> { go: 'row' (row: read that one), 'tiles' (they
  // have a ball the list doesn't show), 'wait' (it can't tell yet) or '' (nothing's new), row, end, avg, base,
  // rows: the balls on it, fresh, sure: the tiles have this row's numbers on them }
  function whichBall(was, rows, up, base) {
    var all = rows.filter(function (r, i) { return !r.not && !rows.slice(0, i).some(function (q) { return !q.not && alike(q, r); }); }), old = was.rows, avg = was.empty && all.length < 2 ? '' : was.avg || '', found;
    if (!avg) { found = avg = averageAt(old, all); }
    // (an average that's the same as the only ball has gone already)
    if (avg && all.length === rows.length) { all = avg === 'top' ? all.slice(1) : all.slice(0, -1); if (found && old.length > 2) old = avg === 'top' ? old.slice(1) : old.slice(0, -1); }
    // more than one all at once, on one that was empty when it was first seen: hit before
    if (was.empty && all.length > 1 && !old.length) base = true;
    var came = cameIn(old, all, was.end, was.empty), shown = null, top = 0, a, at;
    var n = Object.keys(up).filter(function (id) { return up[id].p > 0.7 && (!all.length || all.some(function (r) { return r.of[id]; })); }).length;
    var out = { go: '', row: null, end: was.end || '', avg: avg, base: base, rows: all, fresh: came.fresh, sure: false };
    all.forEach(function (r) {
      a = agree(up, r.of);
      var s = a.same > 2 * a.not ? a.same - a.not : 0;
      if (s && s >= top) { shown = s > top ? r : null; top = s; }
    });
    // (one number alone could be another ball's too, but for a row that's only just come in)
    if (top < 2 && all.length > 1 && old.some(function (r) { return shown && alike(r, shown); })) shown = null;
    function take(r) { out.go = 'row'; out.row = r; out.sure = r === shown; return out; }
    if (base) return shown ? take(shown) : all.length === 1 && n < 2 ? take(all[0]) : Object.assign(out, { go: n ? 'tiles' : '' });
    if (shown) {
      if (!old.some(function (r) { return alike(r, shown); })) {
        at = shown === all[0] ? 'top' : shown === all[all.length - 1] ? 'foot' : '';
        if (all.length > 1 && old.length && !came.lost && at) out.end = at;
        return take(shown);
      }
      // the tiles are on a ball that was there before: he's only scrolled it, or they're behind
      return came.row ? Object.assign(out, { go: 'wait' }) : out;
    }
    if (n > 1 || (n && !all.length)) {
      a = was.up ? agree(up, was.up) : { same: 0, not: 0 };
      if (a.same > 1 && a.same > 2 * a.not) return came.row ? Object.assign(out, { go: 'wait' }) : out;
      if (!came.row) return Object.assign(out, { go: 'tiles' });
    }
    if (came.row) { out.end = came.end; return take(came.row); }
    // no telling from the last look (he'd scrolled it, say): the one at the end that's never been there before
    if (came.lost && all.length > 1 && was.end) {
      a = all.filter(function (r) { return !(was.book || []).some(function (b) { return alike(b, r); }); });
      if (a.length === 1 && a[0] === (was.end === 'top' ? all[0] : all[all.length - 1])) return take(a[0]);
    }
    return came.lost && was.tiled ? Object.assign(out, { go: 'wait' }) : out;
  }
  // What the next look is set against (whichBall's was): what's on the list now, and none of it's a new ball any
  // more. open: but for the rows that have come in, when it couldn't tell whose they are: the tiles can be on one in
  // a moment.
  function looked(was, pick, up, open) {
    var rows = pick.rows.filter(function (r) { return !open || pick.fresh.indexOf(r) < 0; }), book = was.book || [];
    rows.forEach(function (r) { if (!book.some(function (b) { return alike(b, r); })) book = book.concat([r]).slice(-80); });
    // (one that's empty for a moment, while it's drawn again, still has them)
    return { rows: pick.rows.length ? rows : was.rows, end: pick.end, avg: pick.avg, empty: !pick.rows.length, up: Object.keys(up).length > 1 ? up : was.up, tiled: was.tiled, book: book };
  }
  function unseen() { return { rows: [], end: '', avg: '', empty: false, up: null, tiled: false, book: [] }; }
  // Reads a whole picture (grey, W by H) and finds each number by its name. A step reads one line, so
  // the page can take its time over it. After step() gives true, `got` is { W, H, at: { id: number },
  // labels: { id: name }, units, side, pieces }: labels has the names whose numbers aren't up yet
  // ("--"), too.
  // reach: how far round each spot to look for the paper, when it's only part of a picture (see inkOf). heads: a
  // list's names that have been read there before (headings), with their words' places in its pixels. flush: it's a
  // window's picture, not a camera's, so its lines are level (a small name beside a big number, with their middles in
  // line and not their feet, can look a little downhill all down a screen).
  function finder(g, W, H, reach, heads, flush) {
    var im = null, lines = null, k = 0, pieces = [], me = { got: null, step: step };
    var flat = function (b) { return b; };
    function step() {
      if (me.got) return true;
      if (!im) { im = inkOf(g, W, H, reach); return false; }
      if (!lines) {
        var all = linesOf(blobsOf(im.ink, W, H), W, H, im, flush ? function () { return 0; } : null), s = all.tilt(W / 2, H / 2);
        // the pieces are laid level before their places are compared: each is moved along its line to
        // the middle of the picture, to see how high it is there
        flat = function (b) { var y = (b.y0 + b.y1) / 2, dx = s * (y - H / 2), dy = -all.tilt(mid(b), y) * (mid(b) - W / 2); return { x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy }; };
        lines = all.lines.filter(function (l) { return l.parts.length <= 40 && (l.parts.length > 1 || hOf(l) >= 8); });
        me.lines = lines.length;
        me.view = { im: im, lines: lines, tilt: all.tilt, flat: flat };
        return false;
      }
      if (k < lines.length) {
        var l = lines[k++], rd = readLine(im, l, 5);
        if (rd && rd.t) pieces = pieces.concat(piecesOf(l, rd, flat));
        return false;
      }
      me.got = layOut(pieces, W, H, (heads || []).map(function (q) {
        var words = q.words.map(function (a) { return Object.assign({ at: a }, flat(a)); });
        return Object.assign({ id: q.id, unit: q.unit, words: words }, join(words));
      }));
      return true;
    }
    return me;
  }
  function find(g, W, H, flush) { var f = finder(g, W, H, 0, null, flush); while (!f.step()); return f.got; }
  function layOut(pieces, W, H, heads) {
    var read = findNames(pieces), all = remembered(read, heads || []), every = findNumbers(pieces), list = listOf(all, every, pieces, W), names = read, nums = every, at = {}, labels = {}, waiting = {};
    if (list) {
      // (its names and numbers go together; the rest are tiles)
      names = read.filter(function (nm) { return list.names.indexOf(nm) < 0; });
      nums = every.filter(function (v) { return !list.rows.some(function (r) { return Object.keys(r.of).some(function (id) { return r.of[id] === v; }); }); });
      // his last ball, as far as one picture can say: the one on the big tiles, or the only one there is
      var balls = list.rows.filter(function (r) { return !r.not; }), up = onTiles(balls, nums);
      list.on = up ? up.on : {};
      list.last = up ? up.row : balls.length === 1 ? balls[0] : null;
    }
    var p = pair(names, nums, W, H);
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
    var tiles = Object.assign({}, at), tall = pieces.filter(function (q) { return q.kind === 'word'; }).map(hOf);
    var got = { W: W, H: H, at: at, labels: labels, waiting: waiting, units: unitsFor(at, labels), side: p.side, list: list, tiles: tiles, names: all.length, tall: tall.length ? middle(tall) : 0, pieces: pieces };
    // (which row's his can be too much to tell from one picture: then the top one, to know there are shots on it)
    return list ? onRow(got, list.last || list.rows.filter(function (r) { return !r.not; })[0]) : got;
  }
  // The names read at a look, and with them the ones a list had there before (heads): its letters are small, and a
  // name that can't be read at one look in ten would lose its ball a number. Only while most of them are read where
  // they were, and none is anywhere else, or has another in its place: he hasn't scrolled it across, then. ("Launch" on
  // its own can be "Launch direction" with a word not read.)
  function remembered(read, heads) {
    function there(a, b) { return Math.abs(high(a) - high(b)) < hOf(b) && Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.4 * Math.min(a.x1 - a.x0, b.x1 - b.x0); }
    function half(nm, h) { return nm.id === 'launch' && nm.words.length === 1 && h.id === 'start'; }
    var on = heads.map(function (h) { return read.filter(function (nm) { return there(nm, h); })[0]; }), same = heads.filter(function (h, i) { return on[i] && on[i].id === h.id; });
    if (2 * same.length < heads.length || heads.some(function (h, i) { return on[i] ? on[i].id !== h.id && !half(on[i], h) : read.some(function (nm) { return nm.id === h.id && Math.abs(high(nm) - high(h)) < hOf(h); }); })) return read;
    return read.filter(function (nm) { return !heads.some(function (h, i) { return on[i] === nm && nm.id !== h.id; }); }).concat(heads.filter(function (h) { return same.indexOf(h) < 0; }));
  }
  // What a list's names are after a look at it, for the next one: [{ id, unit, words: where its words are,
  // as fractions of the whole picture }]. r: the part of that that was looked at (W by H).
  function headings(got, r, W, H) {
    var kx = r.w / got.W, ky = r.h / got.H;
    return got.list.names.map(function (nm) {
      return { id: nm.id, unit: nm.unit, words: nm.words.map(function (w) { return { x0: (r.x + w.at.x0 * kx) / W, y0: (r.y + w.at.y0 * ky) / H, x1: (r.x + w.at.x1 * kx) / W, y1: (r.y + w.at.y1 * ky) / H, slope: w.at.slope || 0 }; }) };
    });
  }
  // The same, with a list's numbers taken from one of its rows: they're on a plain ground, with their units in
  // the names over them, so what a list has comes from there and not off a tile.
  function onRow(got, row) {
    var at = Object.assign({}, got.tiles), labels = Object.assign({}, got.labels), waiting = Object.assign({}, got.waiting);
    got.list.cols.forEach(function (c) {
      var v = row && row.of[c.id];
      if (!FIELD[c.id]) return;
      labels[c.id] = c.nm;
      if (v && !v.dash) at[c.id] = v; else if (!at[c.id]) waiting[c.id] = !!v;
    });
    return Object.assign({}, got, { at: at, labels: labels, waiting: waiting, units: unitsFor(at, labels) });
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
  // one of the picture's (W by H). im: its ink, when that's been worked out. -> { im, ln } or null
  function lineAt(g, w, h, p, W, H, s, im) {
    var by = !p.dh, q = p.box || p, bx = { x0: (q.x - p.x) * W * s, x1: (q.x + q.w - p.x) * W * s, y0: (q.y - p.y) * H * s, y1: (q.y + q.h - p.y) * H * s };
    var dh = by ? 0.55 * (bx.y1 - bx.y0) : p.dh * H * s, all, bl;
    im = im || inkOf(g, w, h, Math.max(8, 1.5 * dh));
    bl = all = blobsOf(im.ink, w, h);
    // (only what's in the box he drew, which can take in the edge of its tile too)
    if (by) bl = bl.filter(function (b) { var x = mid(b), y = (b.y0 + b.y1) / 2; return x > bx.x0 && x < bx.x1 && y > bx.y0 && y < bx.y1 && b.x1 - b.x0 < bx.x1 - bx.x0 - 2 && b.y1 - b.y0 < 1.06 * (bx.y1 - bx.y0) && !(b.y1 - b.y0 > 0.94 * (bx.y1 - bx.y0) && b.x1 - b.x0 < 0.12 * h); });
    var cx = by ? (bx.x0 + bx.x1) / 2 : (p.dx - p.x) * W * s, cy = by ? (bx.y0 + bx.y1) / 2 : (p.dy - p.y) * H * s, sl = p.slope || 0, walls = [];
    // a thin line taller than its digits is the one between two tiles: a number doesn't go on past it. (Anything
    // else that tall could have a digit run into it.)
    if (!by) all.forEach(function (b) {
      var x0 = Infinity, x1 = -Infinity, rows = 0, y0 = Math.max(0, Math.round(cy - 0.6 * dh)), y1 = Math.min(h - 1, Math.round(cy + 0.6 * dh)), x, y, on;
      if (hOf(b) <= 1.5 * dh || b.y0 > y0 || b.y1 < y1) return;
      for (y = y0; y <= y1; y++) { for (on = false, x = b.x0; x <= b.x1; x++) if (im.ink[y * w + x] < 128) { on = true; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } if (on) rows++; }
      if (rows > 0.8 * (y1 - y0) && x1 - x0 <= 0.12 * dh + Math.abs(sl) * (y1 - y0)) walls.push({ b: b, x: (x0 + x1) / 2 });
    });
    if (walls.length) bl = bl.filter(function (b) { return !walls.some(function (q) { return q.b === b || (q.x < cx ? mid(b) < q.x : mid(b) > q.x); }); });
    var lines = linesOf(bl, 4 * w, 4 * h, null, function () { return sl; }).lines, main = null;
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
    // (past a line like that, only more digits, when they're close: something else has got between them)
    var rest = all.filter(function (b) { return bl.indexOf(b) >= 0 || (walls.length && hOf(b) > 0.7 * mh && hOf(b) < 1.4 * mh && drawn(im, b)); }).filter(function (b) { return (b.n > 3 || (mh < 16 && Math.abs(b.y1 - main.y1) < 0.25 * mh)) && main.parts.indexOf(b) < 0; });
    // (and past the box he drew, more digits as big as the ones in it and right by them, with their point)
    if (by) all.forEach(function (b) {
      var bh = hOf(b), near = Math.max(2.2, 0.12 * mh);
      if (bl.indexOf(b) < 0 && b.n > 3 && Math.abs(b.y1 - main.y1) < near && (Math.abs(bh - mh) < near || bh < 0.3 * mh && b.x1 - b.x0 < 0.35 * mh)) rest.push(b);
    });
    // a dashed line running down between two tiles isn't part of either's number: short upright strokes, one of
    // them going on past the digits' top or foot, and the ones in line with it
    function stroke(b) { var bw = b.x1 - b.x0 + 1, bh = hOf(b); return bw <= 0.1 * mh + 1 && bh > 2.5 * bw && bh < 0.7 * mh; }
    var past = all.filter(function (b) {
      var dy = sl * (mid(b) - mid(main)), up = main.y0 + dy - b.y0, down = b.y1 - main.y1 - dy;
      return stroke(b) && (up > 0.15 * mh && b.y1 > main.y0 + dy || down > 0.15 * mh && b.y0 < main.y1 + dy);
    });
    rest = rest.filter(function (b) { return !stroke(b) || !past.some(function (q) { return Math.abs(mid(q) - mid(b)) <= 0.06 * mh + 1; }); });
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
    var wide = !by && rest.some(function (b) { return hOf(b) > 0.7 * mh && hOf(b) < 1.3 * mh; }) ? gather(Object.assign({}, box), rest.filter(function (b) { return !stroke(b); }), 0.45) : null;
    if (wide && wide.x0 === box.x0 && wide.x1 === box.x1) wide = null;
    // how many letters and digits it looks like (two halves of one, over each other, are one)
    var end = -1, big = 0;
    all.filter(function (b) { return hOf(b) >= 0.55 * mh && hOf(b) <= 1.3 * mh && mid(b) >= box.x0 && mid(b) <= box.x1 && (b.y0 + b.y1) / 2 > box.y0 - 0.1 * mh && (b.y0 + b.y1) / 2 < box.y1 + 0.1 * mh; }).sort(function (a, b) { return a.x0 - b.x0; }).forEach(function (b) { if (mid(b) > end) big++; end = Math.max(end, b.x1); });
    return { im: im, ln: box, main: main, big: big, wide: wide, all: all, walls: walls, dh: dh };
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
    var im = inkOf(g, w, h, Math.max(8, 1.5 * (p.dh ? p.dh * H * s : 0.55 * (p.box || p).h * H * s))), at = lineAt(g, w, h, p, W, H, s, im), a = readAt(at, id), b = null, on = at && paper(at), bh = 1;
    // (with another number's unit beside it, it's another number, whatever its light says)
    if (!p.dh || p.dh * H * s < BIG || (a && a.another) || (on && on.off < PLAIN && on.hid < PLAIN)) return a;
    // Big numbers can be over what a camera sees, where a digit can melt into what's behind it and leave no gap that
    // says so. So where the ground isn't plain they're read by their light as well.
    [false, true].forEach(function (dark) {
      var by = lightOf(g, w, h, dark), at2 = by && lineAt(g, w, h, p, W, H, s, by), r = readAt(at2, id);
      if (r && r.v && (!b || r.p > b.p)) { b = r; bh = paper(at2).hid; }
    });
    // Never sure of one that a digit could be missing from, whichever way it's read: both ways it can be the same one
    var ah = on ? on.hid : 1;
    if (!b) return a && Object.assign(a, { p: ah < PLAIN ? a.p : Math.min(a.p, 0.4) });
    // (the decimals, the letter and the unit can be greyer than the rest, and gone from the light's)
    if (a && a.v && holds(a.v, b.v)) { a.p = Math.min(holds(b.v, a.v) ? Math.max(a.p, b.p) : a.p, Math.min(ah, bh) < PLAIN ? 1 : 0.5); return a; }
    // when they say different numbers it goes by the light, but not by one look
    if ((a && a.v) || bh >= PLAIN) b.p = Math.min(b.p, 0.5);
    return b;
  }
  var BIG = 30, PLAIN = 0.06;
  // Whether one reading says all that another does, and maybe more.
  function holds(x, y) { return (x.dec === y.dec ? x.v === y.v : !y.dec && Math.floor(x.v) === y.v) && (!y.dir || x.dir === y.dir) && (!y.minus || x.minus); }
  function readAt(at, id) {
    var sided = !id || FIELD[id].dir;
    if (!at) return null;
    // (a height isn't in degrees: with another number's unit beside it, it's another number)
    function another(q) { var x = id && valueOf(q.t, sided ? 2 : 1); return !!x && !suits(id, { unit: x.unit }); }
    function could(all) {
      all = all.filter(function (q) { return !another(q); });
      var list = valuesOf(all, sided ? 2 : 1), fits = function (q) { return (sided || !(q.dir || q.minus || q.plus)) && q.dec <= (PLACES[id] || 1); };
      return possible(list, fits).filter(fits);
    }
    var a = readLine(at.im, at.ln, 8), v = a ? could(a.all) : [];
    if (!a) return null;
    if (a.all[0] && another(a.all[0])) return { v: null, p: 0, t: a.t, another: true };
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
  // number yet has its place worked out from where the others' numbers are. (No picture: no names.)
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
    if (g) Object.keys(got.labels).forEach(function (id) {
      if (!FIELD[id]) return;
      var p = placeOf(got.labels[id].words[0].at, W, H), r = rectOf(p, W, H), c = new Uint8ClampedArray(r.w * r.h), y;
      for (y = 0; y < r.h; y++) c.set(g.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w);
      p.x = r.x / W; p.y = r.y / H;
      var q = nameAt(c, r.w, r.h, p, W, H, 1);
      if (q && q.t.length > 2) out.names[id] = Object.assign(p, { t: q.t, mx: q.x, my: q.y });
    });
    return out;
  }
  // Where a list is, from the picture it was found in: { box: all of it, to look at again by itself, down to
  // the picture's foot, with room each side for one more column; under: what's below its names, to watch for a new
  // ball; strips: how many strips a little taller than a number that's cut into; tiles: { id: place } the last ball's
  // numbers up on big tiles; order: what its columns are }, all as fractions of the whole picture. r: the part of
  // that that was looked at (W by H), when it was only part of it.
  function listParts(got, r, W, H) {
    W = W || got.W; H = H || got.H; r = r || { x: 0, y: 0, w: W, h: H };
    var l = got.list, k = r.w / got.W, h = l.h * k, c = l.cols, tiles = {}, at = [], edge = function (q, f) { return f.apply(null, at.map(function (b) { return b[q]; })) * k; };
    l.names.forEach(function (n) { n.words.forEach(function (w) { at.push(w.at); }); });
    var x0 = clamp((r.x + edge('x0', Math.min) - 1.1 * k * c[0].gap) / W, 0, 1), x1 = clamp((r.x + edge('x1', Math.max) + 1.1 * k * c[c.length - 1].gap) / W, 0, 1), foot = r.y + edge('y1', Math.max) + 0.5 * h;
    function from(y) { y = clamp(y / H, 0, 0.99); return { x: x0, y: y, w: x1 - x0, h: 1 - y }; }
    [l.on, got.tiles].forEach(function (o) { Object.keys(o || {}).forEach(function (id) { if (FIELD[id]) tiles[id] = inWhole(placeOf(o[id].at, got.W, got.H), r, W, H); }); });
    return { box: from(r.y + edge('y0', Math.min) - 1.5 * h), under: from(foot), strips: clamp(Math.round((H - foot) / (3.2 * h)), 2, 40), tiles: tiles, order: c.map(function (q) { return q.id; }) };
  }
  // How far round each spot to look for the paper on a list whose names are h tall, in a picture of W by H.
  function listReach(h, W, H) { return clamp(6 * h, 24, 0.09 * Math.min(W, H)); }
  // A place found in part of a picture (r, in the pixels of the whole one, W by H), as a place in the whole. The room
  // round it is worked out again: the part can end close beside a number, or partway along it.
  function inWhole(p, r, W, H) {
    var x = r.x + p.dx * r.w, y = r.y + p.dy * r.h, w = (p.dw * r.w - 1) / 2, h = (p.dh * r.h - 1) / 2;
    return Object.assign(placeOf({ x0: x - w, x1: x + w, y0: y - h, y1: y + h, slope: p.slope }, W, H), p.guess ? { guess: true } : {});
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
  // Where they're a list, a ball a row, it watches all of it, looks at it again by itself when it changes, and
  // the row that's come in is what it reads. The same numbers up on big tiles say which row's the last when
  // the list alone can't, and are read when the list doesn't show the new ball.
  // opts: camera (it's a camera looking at the screen), settle (ms), onShot(reading), onRead(reading or
  // null, info: clash has the numbers when it read a carry that doesn't go with them), onState(state:
  // 'look' for the numbers, 'wait' for the first shot, 'read'; info: again when it's a second look at
  // numbers that are there, but that it couldn't read), onEnd(), onError(err).
  var SIG_W = 32, SIG_H = 12, LIST_W = 96, FIND_W = 2000, SMALL = 9;
  function reader(opts) {
    opts = opts || {};
    var video = document.createElement('video'), stream = null, timer = 0, busy = false, held = false, paused = false, gen = 0;
    var state = 'look', by = null, places = {}, names = {}, units = {}, own = {}, signed = false, texts = {}, had = {};
    // a list: where it is (listParts), and { now: its rows at this look, up: what its tiles say, pick: which ball that
    // makes it (whichBall), tries }; kept: what whichBall needs to know of the look before
    var tab = null, kept = unseen();
    var spent = 0, tall = 0, det = detector({ settle: opts.settle || 700, most: opts.camera ? 1800 : 6000 }), last = null, seen = [], base = true, again = false, missed = 0, blanks = 0, noCarry = 0, clashed = false, stale = null, nextFind = 0, checked = 0;
    var sig = canvas(SIG_W, SIG_H), sx = sig.getContext('2d', { willReadFrequently: true }), full = null, small = null, strip = null;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    // kept in the page (Safari only plays a video that is), but out of sight
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
    function ready() { return stream && video.videoWidth > 0 && video.readyState >= 2; }
    function ids(at) { return FIELDS.map(function (f) { return f.id; }).filter(function (id) { return (at || places)[id]; }); }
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
    // What's watched for a change: the numbers, or with a list, everything under its names (a new ball can come
    // in anywhere on it) and its numbers' tiles.
    function sample(from) {
      var W = from ? from.width : video.videoWidth, H = from ? from.height : video.videoHeight, at = tab ? tab.tiles : places;
      var out = ids(at).map(function (id) {
        var r = closeUp(at[id], W, H);
        sx.drawImage(from || video, r.x, r.y, r.w, r.h, 0, 0, SIG_W, SIG_H);
        return evened(grey(sx.getImageData(0, 0, SIG_W, SIG_H).data));
      });
      if (!tab) return out;
      var u = rectOf(tab.under, W, H), n = tab.strips, one = LIST_W * SIG_H, x, g;
      if (!strip || strip.height !== SIG_H * n) strip = canvas(LIST_W, SIG_H * n);
      x = strip.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'medium';
      x.drawImage(from || video, u.x, u.y, u.w, u.h, 0, 0, LIST_W, SIG_H * n);
      g = grey(x.getImageData(0, 0, LIST_W, SIG_H * n).data);
      for (var i = 0; i < n; i++) out.push(evened(g.subarray(i * one, (i + 1) * one), 20));
      return out;
    }
    // ----- looking for the numbers
    // Goes over the whole picture, and hands on what's in it. (`full` stays as it was when it began: a ball that
    // comes up meanwhile is a change from that.)
    function whole(then) {
      if (busy || now() < nextFind || !grab()) return;
      var W = full.width, H = full.height, k = Math.min(1, FIND_W / Math.max(W, H)), me = gen;
      if (!small || small.width !== Math.round(W * k) || small.height !== Math.round(H * k)) small = canvas(W * k, H * k);
      var x = small.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(full, 0, 0, small.width, small.height);
      var g = grey(x.getImageData(0, 0, small.width, small.height).data), f = finder(g, small.width, small.height, 0, heads({ x: 0, y: 0 }, small.width / W), !opts.camera);
      busy = true;
      inSlices(f.step, function () {
        busy = false;
        nextFind = now() + 450;
        if (f.got.names) tall = f.got.list ? f.got.list.h : f.got.tall;
        if (me === gen && !held) then(f.got, g);
      }, fail);
    }
    // The list's names as they've been read so far, for a look at part of the picture (from r, k of its pixels to one).
    function heads(r, k) {
      var W = full.width, H = full.height;
      return (tab ? tab.heads : []).map(function (h) { return Object.assign({}, h, { words: h.words.map(function (a) { return { x0: (a.x0 * W - r.x) * k, y0: (a.y0 * H - r.y) * k, x1: (a.x1 * W - r.x) * k, y1: (a.y1 * H - r.y) * k, slope: a.slope }; }) }); });
    }
    // What one of the tiles says, or null.
    function tileSays(fr, id) {
      var q = cut(fr, tab.tiles[id]), v = readPlace(q.g, q.w, q.h, q.p, fr.width, fr.height, q.s, id);
      return v && v.v && v.p > 0.25 ? { val: v.v, p: v.p } : null;
    }
    function look() {
      whole(function (got, g) {
        var l = got.list;
        if (l && (got.labels.carry && l.rows.length || enough(got))) {
          // (the first ball on a list that was empty: once all of its numbers are up)
          var ms = state === 'wait' ? 450 : 0;
          listAt(got, g);
          say('read');
          later(ms);
        } else if (enough(got)) {
          var p = placesFrom(got, g);
          places = p.places; names = p.names; units = p.units; tab = null;
          // the numbers it had been waiting for are a new shot
          if (state === 'wait') base = false;
          det.reset();
          missed = noCarry = 0;
          checked = now();
          say('read');
          readAll();
        } else if (expecting(got)) {
          // nothing hit yet. With an empty list, what's under its names is what's watched, and all of it's gone over
          // only now and then, in case the first ball comes up on the tiles alone
          base = false;
          if (l) { listAt(got, g); kept.empty = true; nextFind = now() + 2500; } else tab = null;
          say('wait');
        } else say('look', { small: got.tall > 0 && got.tall < SMALL, names: got.names });
      });
    }
    // A list, where a look at it all found it.
    function listAt(got, g) {
      var old = tab;
      tab = Object.assign({ tries: 0, learnt: 0, spare: 0, heads: headings(got, { x: 0, y: 0, w: full.width, h: full.height }, full.width, full.height) }, listParts(got));
      // (while the list's where it was, so are the tiles that were found before)
      if (old && Math.abs(old.box.x - tab.box.x) + Math.abs(old.box.y - tab.box.y) < 0.01) tab.tiles = Object.assign({}, old.tiles, tab.tiles);
      names = placesFrom(got, g).names;
      det.reset();
      det.keep(sample(full));
      missed = noCarry = 0;
      checked = now();
    }
    // Where its tiles are, when there's been a ball and they aren't known yet.
    function findTiles() {
      whole(function (got) {
        if (!tab || !got.list) return;
        var t = listParts(got).tiles, up = {};
        if (!Object.keys(t).length) return;
        tab.tiles = Object.assign({}, tab.tiles, t);
        ids(tab.tiles).forEach(function (id) { var v = tileSays(full, id); if (v) up[id] = v; });
        if (Object.keys(up).length > 1) kept.up = up;
        det.keep(sample(full));
      });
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
        [places, names].concat(tab ? [tab.tiles] : []).forEach(function (o) { Object.keys(o).forEach(function (id) { o[id] = shifted(o[id], dx, dy); }); });
        if (tab) {
          ['box', 'under'].forEach(function (k) { var b = tab[k]; tab[k] = { x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 0.99), w: b.w, h: 1 - clamp(b.y + dy, 0, 0.99) }; });
          tab.heads.forEach(function (h) { h.words.forEach(function (a) { a.x0 += dx; a.x1 += dx; a.y0 += dy; a.y1 += dy; }); });
        }
        det.reset();
      }
      return true;
    }
    function readAll() {
      if (busy) { again = true; return; }
      var fr = grab();
      if (!fr) return;
      if (tab) { det.keep(sample()); glance(fr); return; }
      if (!inPlace(fr)) { lost(); return; }
      missed = 0;
      det.keep(sample());   // (a ball hit while this one's being read is a change from it)
      readPlaces(fr);
    }
    // ----- a list of balls
    // Another look at the list, its own part of the picture only, and at its numbers' tiles.
    function glance(fr) {
      var W = fr.width, H = fr.height, k = Math.min(1, FIND_W / Math.max(W, H)), r = rectOf(tab.box, W, H), c = canvas(r.w * k, r.h * k), x = c.getContext('2d', { willReadFrequently: true }), me = gen, up = {}, todo = ids(tab.tiles);
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(fr, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
      var g = grey(x.getImageData(0, 0, c.width, c.height).data), f = finder(g, c.width, c.height, listReach(tall, W * k, H * k), heads(r, c.width / r.w), !opts.camera);
      busy = true;
      inSlices(function () {
        if (!f.step()) return false;
        var id = todo.shift(), v = id && tileSays(fr, id);
        if (v) up[id] = v;
        return !todo.length;
      }, function () {
        if (me !== gen || held) { busy = false; return; }
        if (!f.got.list) { busy = false; lost(); return; }
        missed = 0;
        onList(f.got, r, up);
      }, fail);
    }
    // Which ball's new, and where its numbers are, to read them properly. got: what a look at the list's part of the
    // picture found (part: where that is); up: what the tiles say.
    function onList(got, part, up) {
      var rows = got.list.rows, W = full.width, H = full.height, at = {}, pick, p, more = listParts(got, part, W, H);
      tab.heads = headings(got, part, W, H);
      // (with a name that hadn't been read before, there can be more of it)
      ['box', 'under'].forEach(function (k) { var a = tab[k], b = more[k], x = Math.min(a.x, b.x); tab[k] = { x: x, y: a.y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: a.h }; });
      tab.order = more.order;
      // a minus by one of them: this app writes left that way, so one with nothing by it went right
      if (rows.some(function (r) { return ['side', 'start'].some(function (id) { var v = r.of[id]; return v && v.val && v.val.minus && v.p >= SURE; }); })) signed = true;
      if (rows.length || Object.keys(up).length) say('read');
      kept.tiled = ids(tab.tiles).length > 1;
      pick = whichBall(kept, rows, up, base);
      base = pick.base;
      tab.up = up; tab.pick = pick;
      if (pick.go === 'row') {
        p = placesFrom(onRow(got, pick.row));
        ids(p.places).forEach(function (id) { at[id] = inWhole(p.places[id], part, W, H); });
        units = Object.assign({}, units, p.units);
        // what the list hasn't got, off its tiles
        if (pick.sure) ids(tab.tiles).forEach(function (id) { if (!at[id]) at[id] = tab.tiles[id]; });
        places = at;
        readPlaces(full);
      } else if (pick.go === 'tiles' && tab.tiles.carry) {
        places = Object.assign({}, tab.tiles);
        readPlaces(full);
      } else if (pick.go && !base && tab.tries < 2) { tab.tries++; later(500); } else {
        // nothing new: what's there was hit before now
        known(pick.go === 'wait');
        if (base && opts.onRead) opts.onRead(null, { first: true, same: false, texts: texts, paused: paused, unsure: [], clash: null });
        base = false;
        over();
      }
    }
    // Done with this look. (Something changed meanwhile: another.)
    function over() { busy = false; if (again) { again = false; later(250); } }
    function later(ms) { var me = gen; busy = false; setTimeout(function () { if (me === gen && !held && state !== 'look') readAll(); }, ms); }
    // What's on the list now is what the next look at it is set against (looked), and has been hit.
    function known(open) {
      kept = looked(kept, tab.pick, tab.up, open && !base);
      tab.tries = 0;
      kept.rows.forEach(function (r) {
        var o = {}, q;
        ids(r.of).forEach(function (id) { var v = r.of[id], n = v.dash || v.p < 0.8 ? null : fieldValue(id, v.val, unit(id), signed); if (n != null) o[id] = n; });
        q = Object.keys(o).length > 2 && checkReading(o);
        if (q && !seen.some(function (s) { return sameReading(q, s); })) seen = seen.concat([q]).slice(-80);
      });
    }
    // The tiles that have a row's numbers on them, worked out from the ones that are known: side by side, in the
    // list's own order. One counts once it reads the same as its number on the list.
    function learn() {
      var T = tab.tiles, of = tab.pick.row.of, o = tab.order, k = o.filter(function (id) { return T[id]; }), a = k[0], b = k[k.length - 1], n = 0;
      if (k.length < 2 || tab.learnt > 2) return;
      tab.learnt++;
      var step = (T[b].dx - T[a].dx) / (o.indexOf(b) - o.indexOf(a));
      o.forEach(function (id) {
        var x = T[a].dx + step * (o.indexOf(id) - o.indexOf(a)), v = of[id], p, q, r;
        if (T[id] || !FIELD[id] || !v || v.dash || x < 0.02 || x > 0.98) return;
        p = shifted(T[a], x - T[a].dx, 0); q = cut(full, p); r = readPlace(q.g, q.w, q.h, q.p, full.width, full.height, q.s, id);
        if (r && r.v && near(r.v, v.val)) { T[id] = p; tab.up[id] = { val: r.v, p: r.p }; n++; }
      });
      if (n) det.keep(sample(full));
    }
    // ----- the numbers themselves
    function readPlaces(fr) {
      var list = ids(), me = gen, looks = {}, turn = 0, todo = [], t0 = 0, W = fr.width, H = fr.height;
      if (!list.length) { busy = false; return; }
      busy = true;
      list.forEach(function (id) { looks[id] = []; });
      function take(which, then) {
        t0 = now();
        todo = which.map(function (id) { return { id: id, q: cut(full, places[id]) }; });
        // (one that isn't clear on the list after two looks: with what its tile says, too)
        if (turn > 2 && tab && tab.pick.sure) which.forEach(function (id) { if (tab.tiles[id] && tab.tiles[id] !== places[id]) todo.push({ id: id, q: cut(full, tab.tiles[id]) }); });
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
      if (opts.camera && two.length === 2 && !base && !tab) {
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
        // (a row that's just come in on a list is another ball, even one that went as far)
        var came = tab && tab.pick.go === 'row' && tab.pick.fresh.indexOf(tab.pick.row) >= 0, same = !!rd && ((!came && sameShot(rd, last)) || seen.some(function (s) { return sameReading(rd, s); }));
        // the numbers can come up one after another: it waits a moment for one the last shot had
        if (rd && !first && !same && blank.length && blanks < 2) { blanks++; later(700); return; }
        // a ball that's only on the tiles so far can be a moment from being on the list, with more to it there; and
        // one it can't read off the list gets another look or two
        if (tab && !first && (rd ? !same && tab.pick.go === 'tiles' : true) && tab.tries < 3) { tab.tries++; later(600); return; }
        blanks = 0;
        if (tab) {
          if (rd && tab.pick.sure) learn();
          tab.spare = 0;
          known(!rd && tab.pick.go === 'tiles');
          base = false;
        }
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
        if (!rd && by !== 'hand' && !tab && !(clash && clashed)) {
          if (++noCarry >= 2) { noCarry = 0; clashed = !!clash; nextFind = now() + 600; busy = false; again = false; say('look', { again: true }); return; }
          again = true;
        }
        over();
      }
    }
    // Not where they were. One look can catch the screen halfway through changing; twice, and it's gone.
    function lost() {
      if (++missed < 2) { det.reset(); again = false; setTimeout(function () { if (state !== 'look' && !busy && !held) readAll(); }, 500); return; }
      missed = 0;
      again = false;
      nextFind = 0;
      say('look');
    }
    function tick() {
      if (!ready() || held || busy) return;
      if (state === 'look' || (state === 'wait' && !tab)) { look(); return; }
      if (!tab && !ids().length) return;
      if (det.feed(sample(), now())) { checked = now(); clashed = false; readAll(); return; }
      if (tab && !det.waiting() && now() - checked > 700 && now() > nextFind) {
        if (state === 'wait') { look(); return; }
        if (kept.rows.length && ids(tab.tiles).length < 2 && tab.spare < 2 && spent < 12) { tab.spare++; spent++; findTiles(); return; }
      }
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
        places = {}; names = {}; units = {}; had = {}; own = u || {}; last = null; seen = []; base = true; tab = null; kept = unseen();
        if (by) { Object.keys(b).forEach(function (id) { if (FIELD[id] && okBox(b[id])) places[id] = { x: b[id].x, y: b[id].y, w: b[id].w, h: b[id].h }; }); state = 'read'; if (opts.onState) opts.onState('read'); setTimeout(function () { if (!busy && !held && state === 'read') readAll(); }, 0); } else { state = 'look'; if (opts.onState) opts.onState('look'); }
      },
      byHand: function () { return by === 'hand'; },
      // the units he's picked himself, in place of what the screen seemed to say
      setUnits: function (u) { own = u || {}; },
      unit: unit,
      // what it's reading: the numbers it found, in order
      found: function () { return tab ? FIELDS.map(function (f) { return f.id; }).filter(function (id) { return places[id] || tab.tiles[id] || tab.order.indexOf(id) >= 0; }) : ids(); },
      // what's in each of the places now, as text (for showing him what it read)
      texts: function () { return texts; },
      // the names are too small in the picture to be sure of every number
      small: function () { return tall > 0 && tall < SMALL; },
      // the next reading only sets what's on the screen now: it isn't played
      rebase: function () { base = true; det.reset(); if (state === 'look' || (state === 'wait' && !tab)) return; if (!busy && !held && ready()) readAll(); else again = true; },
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
    toShot: toShot, toRecord: toRecord, readingText: readingText, factor: factor, unitOf: unitOf,
    evened: evened, changed: changed, detector: detector, grey: grey, inkOf: inkOf, onStroke: onStroke, drawn: drawn, blobsOf: blobsOf, linesOf: linesOf, tiltOf: tiltOf,
    look: look, stripOf: stripOf, beam: beam, alignAt: alignAt, readLine: readLine, valuesOf: valuesOf,
    nameOf: nameOf, piecesOf: piecesOf, findNames: findNames, findNumbers: findNumbers, pair: pair, unitsFor: unitsFor, listOf: listOf, onTiles: onTiles, onRow: onRow, near: near, lineUp: lineUp, cameIn: cameIn, averageAt: averageAt, whichBall: whichBall, looked: looked, unseen: unseen, lightOf: lightOf, paper: paper, finder: finder, find: find, layOut: layOut,
    placeOf: placeOf, roomy: roomy, placesFrom: placesFrom, listParts: listParts, inWhole: inWhole, headings: headings, remembered: remembered, listReach: listReach, shifted: shifted, readPlace: readPlace, nameAt: nameAt, readName: readName, rectOf: rectOf, settleLooks: settleLooks, enough: enough, expecting: expecting, cut: cut,
    boxFrom: boxFrom, okBox: okBox, reader: reader
  };
});
