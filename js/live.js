/* The H Golf: reading a launch monitor's screen, live. The page watches the screen of the iPad (or
   phone) running the Rapsodo app: on a computer, mirrored to it and shared from its window; or
   through a phone's or a computer's camera. It finds each number by the name printed beside it
   (Carry, Total, Ball Speed...), reads them all whenever they change and settle, and the game
   plays every new shot (or, practising, the page keeps it under the club he's hitting). Where the app
   has the club he's picked in a round badge, it reads that too.
   The reading is done by a small network of its own (js/live-net.js) that knows only the names,
   numbers and units a launch monitor shows. Everything but the capture works on plain grey pixels
   with no DOM, so the tests run it in node too. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./photo.js'), require('./live-net.js'), require('./flight.js'), require('./wind.js'));
  // Started as a worker (helper, below), to do the reading without holding up the page: the first message says where the
  // two files that takes are.
  else if (typeof document === 'undefined' && typeof importScripts === 'function') root.onmessage = function (e) { importScripts(e.data.photo, e.data.net); factory(root.GolfPhoto, root.GolfLiveNet).work(root); };
  else root.GolfLive = factory(root.GolfPhoto, root.GolfLiveNet, root.GolfFlight, root.GolfWind);
})(typeof self !== 'undefined' ? self : this, function (PHOTO, WEIGHTS, FL, WIND) {
  'use strict';

  var YDS_PER_M = 1.0936133, FT_PER_M = 3.2808399, MPH_PER_KMH = 0.6213712, MPH_PER_MS = 2.2369363;

  // What it can read, in the order they're offered. Carry is the one it needs. The total adds
  // the roll, the side where it finished (or side carry, where it landed), and the rest the shape of the flight.
  // units: what the screen might show, the usual one first. lo/hi: what's possible, in the
  // game's units (yds, ft for the side and the height, mph, degrees); outside them it's a
  // misread. dir: a number that comes with a left or right; updown: one that's down with a minus, and up without.
  var FIELDS = [
    { id: 'carry', name: 'Carry', units: ['yds', 'm'], lo: 1, hi: 400, need: true },
    { id: 'total', name: 'Total', units: ['yds', 'm'], lo: 1, hi: 450 },
    { id: 'side', name: 'Side', units: ['yds', 'ft', 'm'], lo: 0, hi: 700, dir: true },
    { id: 'sidecarry', name: 'Side carry', units: ['yds', 'ft', 'm'], lo: 0, hi: 700, dir: true },
    { id: 'speed', name: 'Ball speed', units: ['mph', 'km/h', 'm/s'], lo: 5, hi: 230 },
    { id: 'launch', name: 'Launch angle', units: ['°'], lo: 0, hi: 70 },
    { id: 'start', name: 'Launch direction', units: ['°'], lo: 0, hi: 40, dir: true },
    { id: 'apex', name: 'Height', units: ['ft', 'yds', 'm'], lo: 1, hi: 300 },
    { id: 'descent', name: 'Descent angle', units: ['°'], lo: 1, hi: 90 },
    { id: 'axis', name: 'Spin axis', units: ['°'], lo: 0, hi: 90, dir: true },
    // these the flight doesn't need: they're kept with the shot
    { id: 'club', name: 'Club speed', units: ['mph', 'km/h', 'm/s'], lo: 5, hi: 160 },
    { id: 'smash', name: 'Smash factor', units: [''], lo: 0.4, hi: 1.7 },
    { id: 'spin', name: 'Spin', units: ['rpm'], lo: 50, hi: 15000 },
    { id: 'hang', name: 'Hang time', units: ['s'], lo: 0.2, hi: 12 },
    { id: 'path', name: 'Club path', units: ['°'], lo: 0, hi: 30, dir: true },
    { id: 'attack', name: 'Angle of attack', units: ['°'], lo: 0, hi: 25, updown: true }
  ];
  var FIELD = {};
  FIELDS.forEach(function (f) { FIELD[f.id] = f; });
  // Each unit in the game's: yards for distances, feet for the side and the height, mph.
  var FACTOR = {
    carry: { yds: 1, m: YDS_PER_M }, total: { yds: 1, m: YDS_PER_M },
    side: { yds: 3, ft: 1, m: FT_PER_M }, sidecarry: { yds: 3, ft: 1, m: FT_PER_M },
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
  // shown a minus for left here before (or for down, with the angle of attack), so a bare number is to the right (or up).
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
    if (f.updown) return q.dir || (q.v >= 0.05 && !q.minus && !q.plus && !signed) ? null : (q.minus ? -v : v) || 0;
    if (q.minus || q.plus || q.dir || v < f.lo) return null;
    return v;
  }

  // Every number's value, checked as one shot. Carry is a must, because it's what plays. A number that
  // can't go with it (a total shorter than the carry, a ball speed that couldn't carry that far) is left
  // out, and named in `left`. But a total far past the carry, a ball speed and launch that would have
  // flown it much farther, or two of the others telling the same story, mean it's the carry that's wrong,
  // with a digit or its point gone: then it's null, no shot. The limits are well outside every real shot
  // in the tests, the topped ones too.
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
    ['side', 'sidecarry'].forEach(function (id) { if (isNum(r[id])) odd(Math.abs(r[id]) > 3 * Math.max(c, isNum(r.total) ? r.total : 0) + 60, false, [id]); });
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

  // The numbers the screen showed, in the data files' keys, null for the rest.
  function shown(r, club) {
    function n(id) { return isNum(r[id]) ? r1(r[id]) : null; }
    return { club: club, carry_yds: n('carry'), total_yds: n('total'), ball_speed_mph: n('speed'), launch_deg: n('launch'), apex_ft: n('apex'), landing_deg: n('descent'), hang_time_s: n('hang') };
  }
  // The reading as a shot for the game (offline_ft: negative is left), with what the screen didn't show worked out
  // from the rest.
  function toShot(r, club) {
    var C = r.carry, R, dir = isNum(r.start) ? Math.tan(r.start * Math.PI / 180) : null, land = isNum(r.sidecarry) ? r.sidecarry / 3 : null, cY = 0, s = shown(r, club), f;
    s.offline_ft = isNum(r.side) ? r1(r.side) : 0;
    s.curve_ft = null;
    // How it left, from how high it went. (On the real shots in the tests half are within 3°, and by what the club
    // usually does within 4°; not a wedge's.)
    if (s.launch_deg === null && s.apex_ft !== null && !/W$/.test(club)) s.launch_deg = r1(Math.atan(s.apex_ft / 3 / 0.45 / C) * 180 / Math.PI);
    // How high it went and how steeply it came down, by the site's own ball flight: with the height, half of them are
    // within about 1° of how they came down, and by flight.js's rule of thumb 2° to 5°. Without the height a wedge or an
    // iron is a lot closer too, but not a driver.
    if ((s.apex_ft === null || s.landing_deg === null) && isNum(r.speed) && isNum(r.launch) && (s.apex_ft !== null || club !== 'Driver')) {
      f = WIND.match({ club: club, carry: C, ball: r.speed, launch: r.launch, apex: s.apex_ft, spin: s.apex_ft === null ? r.spin : null });
      if (f) { f = WIND.fly(f); if (s.apex_ft === null) s.apex_ft = r1(f.apex); if (s.landing_deg === null) s.landing_deg = r1(f.land); }
    }
    // where it finished: the curve's what takes it there from the direction it started in, for drawing the flight
    if (isNum(r.side)) {
      if (dir != null) s.curve_ft = r1(clamp(FL.curveOf({ carry_yds: C, total_yds: r.total, offline_ft: r.side, launch_dir_deg: r.start }), -150, 150));
      return s;
    }
    if (land == null && dir == null) return s;
    R = isNum(r.total) ? r.total - C : (FL.trajectory(s, { club: club }) || { roll: 0 }).roll;
    // or where it landed, the same way: then it rolls on the way it was heading. With only the direction, it bends as far
    // as its spin's axis would bend it, or not at all when that isn't there either
    if (land == null) cY = isNum(r.axis) ? clamp(WIND.bend({ club: club, carry: C, ball: r.speed, launch: r.launch, apex: r.apex, spin: r.spin }, r.axis), -50, 50) : 0;
    else { if (dir != null) cY = clamp(land - dir * C, -50, 50); dir = (land - cY) / C; }
    s.offline_ft = r1(3 * (dir * (C + 0.6 * R) + cY * (1 + 1.2 * R / C)));
    s.curve_ft = isNum(r.start) ? r1(3 * cY) : null;
    return s;
  }
  // The same reading as a shot for the data file: only what the screen showed.
  function toRecord(r, club, time) {
    var out = Object.assign({ time: time || null }, shown(r, club), { curve_ft: null });
    // (where it landed stands in for where it finished, as it does in a launch monitor's own file)
    out.offline_ft = isNum(r.side) ? r1(r.side) : isNum(r.sidecarry) ? r1(r.sidecarry) : null;
    if (isNum(r.club)) out.club_speed_mph = r1(r.club);
    if (isNum(r.smash)) out.smash_factor = Math.round(r.smash * 1000) / 1000;
    if (isNum(r.spin)) out.spin_rpm = Math.round(r.spin);
    if (isNum(r.start)) out.launch_dir_deg = r1(r.start);
    if (isNum(r.axis)) out.spin_axis_deg = r1(r.axis);
    if (isNum(r.path)) out.club_path_deg = r1(r.path);
    if (isNum(r.attack)) out.attack_angle_deg = r1(r.attack);
    return out;
  }

  // The reading in a few words: "152.3 carry · 160.1 total · 4.2 yds right", or "started 1.6° right" when the screen
  // has no side number.
  function readingText(r, units) {
    if (!r) return '';
    units = units || {};
    var out = [r1(r.carry) + ' carry'], sd = isNum(r.side) ? 'side' : 'sidecarry';
    if (isNum(r.total)) out.push(r1(r.total) + ' total');
    if (isNum(r[sd])) {
      var u = unitOf(sd, units[sd]), v = Math.abs(r[sd]) / factor(sd, u);
      out.push(r1(v) === 0 ? 'straight' : r1(v) + ' ' + u + ' ' + (r[sd] < 0 ? 'left' : 'right'));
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
  // How alike two of them are, whatever light either's in: 1 for the same, about 0 for two that have nothing to do with
  // each other (or nothing in them).
  function likeness(a, b) {
    var ab = 0, aa = 0, bb = 0, i;
    if (a.length !== b.length || a.ink < 2 || b.ink < 2) return 0;
    for (i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
    return ab / Math.sqrt(aa * bb) || 0;
  }
  // Feeds on each sample of the places (a little copy of each) and says when the screen has
  // changed and then held still for `settle` ms: the moment to read it. The numbers often
  // flicker or a replay plays over them while the launch monitor works the shot out. Each
  // sample is set against the last still one too, so a slow fade counts as well. most: how long
  // to wait for it to hold still (a camera on a wobbly stand never quite does).
  // Some apps put their numbers over a live picture of him, which never stops moving: a place that's been
  // changing all the time isn't waited for, as long as there's another with something in it to go by.
  function detector(opts) {
    var settle = (opts && opts.settle) || 700, most = (opts && opts.most) || Infinity, prev = null, still = null, at = 0, from = 0, pending = false, busy = [], off = [], share = 0;
    return {
      feed: function (sigs, now) {
        var like = !!prev && prev.length === sigs.length, moves = sigs.map(function (s, i) { return like && changed(prev[i], s); });
        if (!like) busy = off = [];
        busy = sigs.map(function (s, i) { return 0.85 * (busy[i] || 0) + (moves[i] ? 0.15 : 0); });
        off = busy.map(function (v, i) { return v > (off[i] ? 0.25 : 0.6); });
        var some = sigs.some(function (s, i) { return !off[i] && !(s.ink < 12); }), counts = function (i) { return !some || !off[i]; }, was = still, n = sigs.filter(function (s, i) { return counts(i); }).length;
        share = was && was.length === sigs.length && n ? sigs.filter(function (s, i) { return counts(i) && changed(was[i], s); }).length / n : 0;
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
      waiting: function () { return pending; },
      // how many of them aren't what they were when it last held still, of the ones that are waited for (0 to 1)
      share: function () { return share; }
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
  // room as well. only: 1 for just what's lighter than its ground, -1 for just what's darker. -> { d: the differences,
  // ink: dark where there's ink, w, h }
  function inkOf(g, w, h, reach, only) {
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
    var d = new Uint8ClampedArray(w * h);
    for (y = 0; y < h; y++) {
      var fy = clamp((y + 0.5) / c - 0.5, 0, ch - 1), y0 = Math.floor(fy), yb = Math.min(ch - 1, y0 + 1), ty = fy - y0;
      for (x = 0; x < w; x++) {
        var fx = clamp((x + 0.5) / c - 0.5, 0, cw - 1), x0 = Math.floor(fx), xb = Math.min(cw - 1, x0 + 1), tx = fx - x0;
        var bg = (mid[y0 * cw + x0] * (1 - tx) + mid[y0 * cw + xb] * tx) * (1 - ty) + (mid[yb * cw + x0] * (1 - tx) + mid[yb * cw + xb] * tx) * ty;
        i = y * w + x;
        d[i] = only ? only * (g[i] - bg) : Math.abs(g[i] - bg);
      }
    }
    return inked(g, d, w, h);
  }
  function inked(g, d, w, h) {
    var dh = new Int32Array(256), x, y, i, j;
    for (i = 0; i < w * h; i++) dh[d[i]]++;   // (the whole number it's kept as: a fraction would count for nothing)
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
  // And by their strokes: only what's thinner than wide, whatever's behind it, so a patch of light or shade in the
  // picture isn't ink, nor is its edge, with a digit right across it. light: whether they're lighter than the picture.
  function strokesOf(g, w, h, wide, light) {
    var r = Math.max(2, Math.round(wide / 2)), k = 2 * r + 1, n = w * h, a = new Uint8ClampedArray(n), d = new Uint8ClampedArray(n), f = new Uint8Array(Math.max(w, h)), b = new Uint8Array(Math.max(w, h)), x, y, i;
    // (a little softer first, or the noise's own darkest spots would be the ground)
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      a[i] = (2 * g[i] + g[x ? i - 1 : i] + g[x < w - 1 ? i + 1 : i] + g[y ? i - w : i] + g[y < h - 1 ? i + w : i]) / 6;
      if (!light) a[i] = 255 - a[i];
    }
    var soft = a.slice();
    // each spot takes the least (or the most) of the ones within r of it, along every line: the least so far from the
    // start of each run of k, and from its end, are all it needs
    function near(len, lines, step, line, most) {
      for (var l = 0; l < lines; l++) {
        var o = l * line, q, v, lo, hi;
        for (q = 0; q < len; q++) { v = a[o + q * step]; f[q] = q % k && (most ? f[q - 1] > v : f[q - 1] < v) ? f[q - 1] : v; }
        for (q = len - 1; q >= 0; q--) { v = a[o + q * step]; b[q] = q % k < k - 1 && q < len - 1 && (most ? b[q + 1] > v : b[q + 1] < v) ? b[q + 1] : v; }
        for (q = 0; q < len; q++) {
          lo = Math.max(0, q - r); hi = Math.min(len - 1, q + r);
          a[o + q * step] = Math.floor(lo / k) === Math.floor(hi / k) ? (lo % k ? b[lo] : f[hi]) : most ? Math.max(b[lo], f[hi]) : Math.min(b[lo], f[hi]);
        }
      }
    }
    [false, true].forEach(function (most) { near(w, h, 1, w, most); near(h, w, w, 1, most); });
    for (i = 0; i < n; i++) d[i] = soft[i] - a[i];
    return inked(g, d, w, h);
  }
  // What a line's on (at: what lineAt found). off: how much of the paper round it isn't the shade the rest is, 0 to 1:
  // next to none on a tile, and more where light falls on one, or over a picture. (Right by a letter it's neither, so
  // that isn't counted.) hid: how much of the spot where its next digit would be, one side or the other or between two
  // of them, is about the digits' own shade with no letter there to say why: one could be there, melted into what's
  // behind it. It's all of it when something taller than the digits has run into the line itself. by: how much of the
  // spots on either side has ink in it of any kind.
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
    function hiding(x0, x1, within) {
      // (two digits can touch, and come out as one wide piece: it's still drawn with strokes)
      var n = 0, t = 0, k = 0, letters = blobs.filter(function (b) { return b.x1 >= x0 && b.x0 <= x1 && !tall(b) && (b.x1 - b.x0 < 1.2 * h || (within && drawn(im, b))); });
      at.walls.forEach(function (q) { if (q.x < ln.x0) x0 = Math.max(x0, q.x + 0.06 * h + 1); else if (q.x > ln.x1) x1 = Math.min(x1, q.x - 0.06 * h - 1); });
      over(x0, x1, function (x, y, o) { n++; if (im.ink[o] < 128) k++; if (Math.abs(im.g[o] - ink) < 0.4 * Math.abs(ink - m) && !letters.some(function (b) { return x >= b.x0 - 1 && x <= b.x1 + 1 && y >= b.y0 - 1 && y <= b.y1 + 1; })) t++; });
      if (within) n = Math.min(n, 0.28 * h * Math.floor((y1 - y0) / 2 + 1));   // (as big as one of those spots)
      else by = Math.max(by, n ? k / n : 0);
      return n ? t / n : 0;
    }
    var by = 0, hid = Math.max(hiding(ln.x0 - 0.6 * h, ln.x0 - 0.04 * h), hiding(ln.x1 + 0.04 * h, ln.x1 + 0.6 * h), hiding(ln.x0, ln.x1, true));
    return { light: ink > m, off: n ? off / n : 1, by: by, hid: blobs.some(function (b) { return tall(b) && mid(b) > ln.x0 && mid(b) < ln.x1; }) ? 1 : hid };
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
  var NAMES = {
    carry: ['CARRY', 'CARRYDISTANCE', 'CARRYDIST', 'FLATCARRY', 'CARRYFLAT'],
    total: ['TOTAL', 'TOTALDISTANCE', 'TOTALDIST'],
    side: ['SIDE', 'SIDETOTAL', 'TOTALSIDE', 'OFFLINE', 'OFFLINETOTAL', 'DEVIATION', 'DEVIATIONDISTANCE', 'TOTALDEVIATION', 'LATERAL', 'SIDEDISTANCE', 'SIDEDIST', 'SIDETOT'],
    sidecarry: ['SIDECARRY', 'CARRYSIDE', 'CARRYDEVIATION', 'OFFLINECARRY', 'SIDETRAVEL'],
    speed: ['BALLSPEED', 'BALLSPD', 'BALLVELOCITY'],
    club: ['CLUBSPEED', 'CLUBHEADSPEED', 'HEADSPEED', 'SWINGSPEED', 'CLUBSPD', 'CLUBHEADSPD'],
    smash: ['SMASH', 'SMASHFACTOR', 'SMASHFACT', 'SMASHFAC'],
    launch: ['LAUNCH', 'LAUNCHANGLE', 'LAUNCHANG', 'VERTICALLAUNCH', 'VERTLAUNCH', 'VLA', 'LAUNCHV'],
    start: ['LAUNCHDIRECTION', 'LAUNCHDIR', 'DIRECTION', 'STARTDIRECTION', 'STARTLINE', 'HORIZONTALLAUNCH', 'HLA', 'LAUNCHH', 'SIDEANGLE'],
    apex: ['APEX', 'APEXHEIGHT', 'HEIGHT', 'MAXHEIGHT', 'PEAKHEIGHT', 'MAXIMUMHEIGHT', 'MAXHGT', 'PEAKHT', 'APEXHT'],
    descent: ['DESCENT', 'DESCENTANGLE', 'DESCENTANG', 'DESCANGLE', 'DESCANG', 'LANDINGANGLE', 'LANDANGLE', 'LANDING', 'ANGLEOFDESCENT'],
    spin: ['SPIN', 'SPINRATE', 'BACKSPIN', 'TOTALSPIN'],
    hang: ['HANGTIME', 'HANG', 'FLIGHTTIME', 'AIRTIME'],
    axis: ['SPINAXIS', 'SPINTILT', 'TILTAXIS', 'SPINAXISTILT'],
    path: ['CLUBPATH', 'PATH', 'SWINGPATH'],
    attack: ['ATTACKANGLE', 'ATTACKANG', 'ANGLEOFATTACK', 'ATTACK', 'AOA'],
    // named so that their numbers aren't taken for another's
    '-sidespin': ['SIDESPIN'],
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
      var q = ln.parts.filter(function (p) { return mid(p) > l && mid(p) < r; }), h = q.length && middle(q.map(hOf));
      // (a thin line taller than the rest, out at the end of them, is the one between two tiles)
      function wall(p) { return q.length > 1 && hOf(p) > 1.35 * h && p.x1 - p.x0 + 1 < 0.12 * hOf(p) + Math.abs(ln.slope || 0) * hOf(p); }
      while (wall(q[0])) q.shift();
      while (wall(q[q.length - 1])) q.pop();
      return q.length ? around(q, ln.slope) : { x0: Math.max(l, ln.x0), y0: ln.y0, x1: Math.min(r, ln.x1), y1: ln.y1, slope: ln.slope };
    }
    function add(kind, a, b, more) {
      var at = part(a, b);
      // one thin upright shape is a 1, an I or an l, and nothing else; and a thinner one yet is a line
      if (b - a === 1 && (at.x1 - at.x0 + 1 < 0.35 * hOf(at) && !/[1IL(\/.:-]/.test(t[a]) || kind === 'num' && at.x1 - at.x0 + 1 < 0.1 * hOf(at) + Math.abs(ln.slope || 0) * hOf(at))) kind = 'other';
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
  // Whether a name's over a number, or under it.
  function over(nm, v) { return mid(nm) > v.x0 && mid(nm) < v.x1 && Math.max(v.y0 - nm.y1, nm.y0 - v.y1) < 1.5 * hOf(v); }
  function findNumbers(pieces, names) {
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
    // the number. (With a name of its own over each, or under it, they're two tiles' numbers.)
    function apiece(a, b) { return (names || []).some(function (p) { return over(p, a) && !over(p, b) && names.some(function (q) { return q !== p && level(p, q) && over(q, b) && !over(q, a); }); }); }
    nums = nums.filter(function (w) {
      return !nums.some(function (q) {
        var l = w.x0 < q.x0 ? w : q, r = l === w ? q : w, h = Math.max(hOf(w), hOf(q)), gap = r.x0 - l.x1;
        return q !== w && w.kind === 'num' && q.kind === 'num' && level(w, q) && Math.min(hOf(w), hOf(q)) > 0.75 * h && gap < 1.25 * h && !((l.gx1 == null ? l.x1 : l.gx1) - l.x1 > 0.3 * h) && !apiece(w, q);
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
    var f = FIELD[id];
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
  // screen in metres has no yards on it, and on one with yards an M by a number is a shape in the picture behind it).
  function unitsFor(at, labels) {
    var U = {}, ids = Object.keys(at), any = function (list, u) { return list.some(function (id) { return U[id] === u; }); };
    ids.forEach(function (id) {
      var v = at[id], q = v.val || {}, u = v.unit === 'm' && FIELD[id].dir && !(v.dir || q.dir || q.minus) ? '' : v.unit;   // (an R misread)
      u = u || (labels[id] && labels[id].unit);
      U[id] = FIELD[id].units.indexOf(u) >= 0 ? u : '';
    });
    var yards = any(ids, 'yds') || Object.keys(labels).some(function (id) { return labels[id].unit === 'yds'; }), metres = any(ids, 'm') && !yards, sp = U.speed || U.club;
    if (yards) ids.forEach(function (id) { if (U[id] === 'm') U[id] = ''; });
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
  // Where a number will be, from its dash, which is about a third as wide as a digit's tall.
  function dashed(b) { var w = b.x1 - b.x0 + 1, y = high(b); return { t: '-', x0: b.x0, y0: y - 1.5 * w, x1: b.x1, y1: y + 1.5 * w, gx0: b.x0, gx1: b.x1, dash: true }; }
  // dashes: the ones on the screen that are solid bars (see dashesOf).
  function listOf(names, nums, pieces, W, dashes) {
    var best = null, tried = [];
    names.forEach(function (seed) {
      if (tried.indexOf(seed) >= 0) return;
      var h = hOf(seed.words[0]), ids = {}, G = names.filter(function (q) { var k = hOf(q.words[0]) / h; return k < 1.4 && k > 0.7 && level(q, seed); }).sort(function (a, b) { return mid(a) - mid(b); }).filter(function (q) { var twice = ids[q.id]; ids[q.id] = true; return !twice; });
      tried = tried.concat(G);
      var got = G.length > 2 && under(G, h);
      if (got && (!best || got.rows.length - best.rows.length || smaller(best, got) || got.cols.length - best.cols.length) > 0) best = got;
    });
    return best;

    // (with one ball on it so far, it and the tiles can look alike: a list's numbers are the small ones)
    function smaller(a, b) { var k = a.rows.length === 1 && b.rows.length === 1 ? a.rows[0].h / b.rows[0].h : 1; return k > 1.4 ? 1 : k < 1 / 1.4 ? -1 : 0; }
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
        if (cols.filter(function (c) { return nums.concat(dashes || []).some(function (v) { return !/^1+$/.test(v.t) && by(c.nm, v.dash ? dashed(v) : v); }); }).length > (n > 3 ? 1 : 0)) return null;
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
  // Whether the tiles have gone on to another ball since the last look, going by the numbers only they have. (One number
  // alone has to have been sure both times: over a live picture it could be the same one misread.)
  function turned(was, up, rows) {
    var on = 0, off = 0, sure = 0, only = Object.keys(up).filter(function (id) { return !rows.some(function (r) { return r.of[id]; }); });
    // (the list had nothing on it then, and nor did they)
    if (!was.up) return !!was.empty && only.length > 0;
    only.forEach(function (id) {
      var a = up[id], b = was.up[id];
      if (!b) return;
      if (near(a.val, b.val)) off++; else if (a.p > 0.7 && b.p > 0.7) { on++; sure = Math.min(a.p, b.p); }
    });
    return on > off && (on > 1 || sure >= SURE);
  }
  // Which ball to read, from a list's rows and what the tiles say at a glance (up: { id: number }; the last ball's,
  // big, and some of them over a live picture, so one can be misread). was: { rows, end, avg (averageAt), empty:
  // there were none at the last look, up: what the tiles said then, tiled: it knows where they are, book: all the
  // rows there've been }; base: what's there now was hit before. -> { go: 'row' (row: read that one), 'tiles' (they
  // have a ball the list doesn't show), 'wait' (it can't tell yet) or '' (nothing's new), row, end, avg, base,
  // rows: the balls on it, fresh, also: the rows that came in with it, when there's been more than one ball since the last
  // look, oldest first, sure: the tiles are on this row's ball, so what the list hasn't got can be read off
  // them, late: they aren't, or it can't tell, and a moment later they can be }
  function whichBall(was, rows, up, base) {
    var all = rows.filter(function (r, i) { return !r.not && !rows.slice(0, i).some(function (q) { return !q.not && alike(q, r); }); }), old = was.rows, avg = was.empty && all.length < 2 ? '' : was.avg || '', found;
    if (!avg) { found = avg = averageAt(old, all); }
    // (an average that's the same as the only ball has gone already)
    if (avg && all.length === rows.length) { all = avg === 'top' ? all.slice(1) : all.slice(0, -1); if (found && old.length > 2) old = avg === 'top' ? old.slice(1) : old.slice(0, -1); }
    // more than one all at once, on one that was empty when it was first seen: hit before
    if (was.empty && all.length > 1 && !old.length) base = true;
    var came = cameIn(old, all, was.end, was.empty), shown = null, top = 0, a, at;
    var n = Object.keys(up).filter(function (id) { return up[id].p > 0.7 && (!all.length || all.some(function (r) { return r.of[id]; })); }).length;
    var out = { go: '', row: null, end: was.end || '', avg: avg, base: base, rows: all, fresh: came.fresh, also: [], sure: false, late: false }, on;
    // (one that's been there before, and is back in sight now he's scrolled it, is no new ball)
    function had(r) { return (was.book || []).some(function (b) { return agree(b.of, r.of).same > 1 && alike(b, r); }); }
    var row = came.row && !had(came.row) ? came.row : null;
    all.forEach(function (r) {
      a = agree(up, r.of);
      var s = a.same > 2 * a.not ? a.same - a.not : 0;
      if (s && s >= top) { shown = s > top ? r : null; top = s; }
    });
    // (one number alone could be another ball's too, but for a row that's only just come in)
    if (top < 2 && all.length > 1 && old.some(function (r) { return shown && alike(r, shown); })) shown = null;
    // the tiles are on a row's ball when they've a number of its; or, with none of the list's on them that says
    // otherwise, when they've changed as it came in, or it's the only ball there is
    on = !base && turned(was, up, all);
    function take(r) { out.go = 'row'; out.row = r; out.sure = r === shown || (!agree(up, r.of).not && (on || (base && all.length === 1))); out.late = !out.sure && !base; out.also = before(r); return out; }
    // Everything between it and the last ball there was: those are new as well, when that one's still on the list.
    function before(r) {
      var l = out.end === 'foot' ? all.slice().reverse() : all, k = l.map(function (q) { return old.some(function (b) { return alike(b, q); }); }).indexOf(true);
      return base || !out.end || l[0] !== r || k < 2 || l.slice(1, k).some(had) ? [] : l.slice(1, k).reverse();
    }
    if (base) return shown ? take(shown) : all.length === 1 && n < 2 ? take(all[0]) : Object.assign(out, { go: n ? 'tiles' : '' });
    if (shown) {
      if (!old.some(function (r) { return alike(r, shown); })) {
        at = shown === all[0] ? 'top' : shown === all[all.length - 1] ? 'foot' : '';
        if (all.length > 1 && old.length && !came.lost && at) out.end = at;
        return take(shown);
      }
      // the tiles are on a ball that was there before: he's only scrolled it, or they're behind
      return row ? Object.assign(out, { go: 'wait' }) : out;
    }
    if (n > 1 || (n && !all.length)) {
      a = was.up ? agree(up, was.up) : { same: 0, not: 0 };
      if (a.same > 1 && a.same > 2 * a.not) return row ? Object.assign(out, { go: 'wait' }) : out;
      if (!row) return Object.assign(out, { go: 'tiles' });
    }
    if (row) { out.end = came.end; return take(row); }
    // no telling from the last look (he'd scrolled it, say): the one at the end that's never been there before
    if (came.lost && all.length > 1 && was.end) {
      a = all.filter(function (r) { return !had(r); });
      if (a.length === 1 && a[0] === (was.end === 'top' ? all[0] : all[all.length - 1])) return take(a[0]);
    }
    // (they've gone on to a ball that no row's come in for: it's not on the list, when their carry's nobody's there)
    if (on) return Object.assign(out, { go: n && !top ? 'tiles' : 'wait' });
    return came.lost && was.tiled ? Object.assign(out, { go: 'wait' }) : out;
  }
  // What the tiles say after a look, for the next one: what couldn't be read this time, or not as well, is what it was,
  // as long as nothing else on them has changed.
  function stillUp(was, up) {
    if (!was || agree(up, was).not) return Object.keys(up).length ? up : was;
    var out = Object.assign({}, was);
    Object.keys(up).forEach(function (id) { if (!out[id] || up[id].p >= out[id].p) out[id] = up[id]; });
    return out;
  }
  // What the next look is set against (whichBall's was): what's on the list now, and none of it's a new ball any
  // more. open: but for the rows that have come in, when it couldn't tell whose they are: the tiles can be on one in
  // a moment.
  function looked(was, pick, up, open) {
    var rows = pick.rows.filter(function (r) { return !open || pick.fresh.indexOf(r) < 0; }), book = was.book || [];
    rows.forEach(function (r) { if (!book.some(function (b) { return alike(b, r); })) book = book.concat([r]).slice(-80); });
    // (one that's empty for a moment, while it's drawn again, still has them)
    return { rows: pick.rows.length ? rows : was.rows, end: pick.end, avg: pick.avg, empty: !pick.rows.length, up: stillUp(was.up, up), tiled: was.tiled, book: book };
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
    var im = null, lines = null, k = 0, pieces = [], big = null, bare = null, bars = [], tilt = null, me = { got: null, step: step };
    var flat = function (b) { return b; };
    function step() {
      if (me.got) return true;
      if (!im) { im = inkOf(g, W, H, reach); return false; }
      if (!lines) {
        var blobs = blobsOf(im.ink, W, H), all = linesOf(blobs, W, H, im, flush ? function () { return 0; } : null), s = all.tilt(W / 2, H / 2);
        // the pieces are laid level before their places are compared: each is moved along its line to
        // the middle of the picture, to see how high it is there
        flat = function (b) { var y = (b.y0 + b.y1) / 2, dx = s * (y - H / 2), dy = -all.tilt(mid(b), y) * (mid(b) - W / 2); return { x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy }; };
        lines = all.lines.filter(function (l) { return l.parts.length <= 40 && (l.parts.length > 1 || hOf(l) >= 8); });
        me.lines = lines.length;
        me.view = { im: im, lines: lines, tilt: all.tilt, flat: flat };
        tilt = all.tilt;
        bars = dashesOf(blobs, flat);
        return false;
      }
      if (k < lines.length) {
        var l = lines[k++], rd = readLine(im, l, 5);
        if (rd && rd.t) pieces = pieces.concat(piecesOf(l, rd, flat));
        return false;
      }
      var got = big && !big.found ? big.got : layOut(pieces, W, H, (heads || []).map(function (q) {
        var words = q.words.map(function (a) { return Object.assign({ at: a }, flat(a)); });
        return Object.assign({ id: q.id, unit: q.unit, words: words }, join(words));
      }), bars);
      // the names of big numbers: what's over each row of them, or else what's under it, has another look
      if (!big) {
        big = bigRows(got, bars); big.got = got;
        if (!big.length && !bare) {
          bare = bareRow(got) || {};
          var seen = bare.of ? within(g, W, H, bare, tilt, flat, pieces) : pieces;
          if (seen !== pieces) { pieces = seen; big = null; }
          return false;
        }
      }
      if (!big.length) { me.got = got; return true; }
      var r = big[0], more;
      if (!r.seen) { r.seen = true; more = within(g, W, H, r, tilt, flat, pieces); if (more !== pieces) { pieces = more; big.found = true; } return false; }
      more = beside(g, W, H, r, tilt, flat, pieces);
      if (more.any || r.under) big.shift(); else r.under = true;
      if (more.pieces !== pieces) { pieces = more.pieces; big.found = true; }
      return false;
    }
    return me;
  }
  // The dashes that are drawn as solid bars, where numbers will be: shapes as wide as a dash is, two or more of a size
  // on one level (flat lays them level).
  function dashesOf(blobs, flat) {
    var bars = blobs.filter(function (b) { var bw = b.x1 - b.x0 + 1, bh = hOf(b); return bh > 3 && bw >= 1.5 * bh && bw <= 5 * bh && b.n > 0.85 * bw * bh; }).map(flat);
    return bars.filter(function (b) {
      var w = b.x1 - b.x0 + 1;
      return bars.some(function (q) { return q !== b && Math.abs(high(q) - high(b)) < 0.2 * w && Math.abs(q.x1 - q.x0 + 1 - w) < 0.2 * w && Math.abs(q.x0 - b.x0) > 3 * w; });
    }).map(function (b) { return Object.assign({ dash: true, t: '-' }, b); });
  }
  // The big numbers on a screen (or the dashes where they'll be), as the rows they're in: [{ y0, y1, h: how tall they
  // are, n: how many }], level, the likeliest first: shapes in a picture can look like a number, but hardly ever like
  // a row of them. A list's own numbers aren't any of them. bars: the dashes that are solid (dashesOf).
  function bigRows(got, bars) {
    var names = Object.keys(got.labels).map(function (id) { return hOf(got.labels[id]); }), least = names.length ? 2 * middle(names) : 24, rows = [];
    function add(b) {
      var h = hOf(b.dash ? dashed(b) : b), y = high(b), row = rows.filter(function (r) { return Math.abs(r.y - y) < 0.3 * Math.max(h, r.h) && Math.max(h, r.h) < 1.4 * Math.min(h, r.h); })[0];
      if (h < least || h > 0.2 * got.H) return;
      if (row) row.n++; else rows.push(row = { y: y, h: h, n: 1 });
      if (h > row.h) { row.y = y; row.h = h; }
    }
    got.nums.concat(bars).forEach(add);
    rows.sort(function (a, b) { return b.n - a.n || b.h - a.h; });
    return rows.slice(0, names.length ? 3 : 2).map(function (r) { return { y0: r.y - r.h / 2, y1: r.y + r.h / 2, h: r.h, n: r.n }; });
  }
  // A strip of the picture along a row of big numbers, cut out level. read(im, least, most, flat): the pieces of the
  // lines in it that are so many times as tall as the numbers, where they are in the whole picture.
  function strip(g, W, H, r, tilt, top, tall) {
    var n = Math.round(tall), s = new Uint8ClampedArray(W * n), x, y;
    top = Math.round(top);
    function down(x) { return Math.round(tilt(x, r.y0) * (x - W / 2)) + top; }
    for (x = 0; x < W; x++) for (y = 0; y < n; y++) s[y * W + x] = g[clamp(y + down(x), 0, H - 1) * W + x];
    return { g: s, n: n, read: function (im, least, most, flat) {
      var out = [];
      // (without what's taller, such as the lines between tiles; and what's as tall as the numbers is most of a strip
      // that's cut to them)
      linesOf(blobsOf(im.ink, W, n).filter(function (b) { return hOf(b) < most * r.h; }), W, most > 1 ? 4 * n : n, im, function () { return 0; }).lines.filter(function (l) {
        return l.parts.length > 1 && l.parts.length <= 40 && hOf(l) > least * r.h && hOf(l) < most * r.h;
      }).slice(0, 24).forEach(function (l) {
        var rd = readLine(im, l, 5), to = function (b) { var d = down(mid(b)); return Object.assign({}, b, { y0: b.y0 + d, y1: b.y1 + d }); };
        if (rd && rd.t) out = out.concat(piecesOf(Object.assign(to(l), { slope: tilt(mid(l), r.y0), parts: l.parts.map(to) }), rd, flat));
      });
      return out;
    } };
  }
  // Whether two pieces are in the same place.
  function on(a, b) { return level(a, b) && Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0); }
  // Where that row would be, when none of it's been seen: under the names with nothing by them, two or more on a level.
  function bareRow(got) {
    var best = [];
    got.bare.forEach(function (nm) { var l = got.bare.filter(function (q) { return level(q, nm); }); if (l.length > best.length) best = l; });
    var h = best.length > 1 ? middle(best.map(function (nm) { return hOf(nm.words[0]); })) : 0;
    return h ? { y0: Math.max.apply(null, best.map(function (nm) { return nm.y1; })) + 1.6 * h, h: 3.6 * h, tall: 9 * h, of: best } : null;
  }
  // Another look at the numbers in that row themselves, by their strokes: over a picture, one can run into what's behind
  // it, or lose a digit there. -> the pieces, with any it hadn't seen, or had seen less of, or wasn't sure of.
  function within(g, W, H, r, tilt, flat, pieces) {
    var s = strip(g, W, H, r, tilt, r.y0 - 0.4 * r.h, r.tall || 1.8 * r.h), out = pieces;
    [true, false].forEach(function (light) {
      var fresh = s.read(strokesOf(s.g, W, s.n, 0.36 * r.h, light), r.of ? 0.5 : 0.7, r.of ? 2.2 : 1.35, flat);
      // (with nothing but names to go by, it's a number when there's one of its size on its level under another of them)
      if (r.of) fresh = fresh.filter(function (q) { return r.of.some(function (a) { return over(a, q) && fresh.some(function (p) { return p !== q && p.kind === 'num' && level(p, q) && Math.abs(hOf(p) - hOf(q)) < 0.2 * hOf(q) && r.of.some(function (b) { return b !== a && over(b, p); }); }); }); });
      fresh.forEach(function (q) {
        var had = q.kind === 'num' ? out.filter(function (p) { return p.kind === 'num' && on(p, q); }) : null;
        if (had && had.every(function (p) { return q.p > p.p + 0.3 || q.x1 - q.x0 > 1.1 * (p.x1 - p.x0); })) out = out.filter(function (p) { return had.indexOf(p) < 0; }).concat(q);
      });
    });
    return out;
  }
  // Another look for names over a row of big numbers, or under it. A name's small, and beside something bright it can be
  // lost when the ground is taken from as far round as big digits need, or lose a word ("Side carry" would be the
  // carry): here it's from only as far as a name does, and what's lighter than it is kept apart from what's darker, so
  // a letter can't run into the bar beside it; then by its strokes. -> { pieces: with the names' words among them,
  // any: it saw a name }
  function beside(g, W, H, r, tilt, flat, pieces) {
    var s = strip(g, W, H, r, tilt, r.under ? r.y1 + 0.05 * r.h : r.y0 - 1.7 * r.h, 1.65 * r.h), out = pieces, any = false;
    [1, -1, 0].forEach(function (only) {
      var fresh = s.read(only ? inkOf(s.g, W, s.n, 0.22 * r.h, only) : strokesOf(s.g, W, s.n, 0.13 * r.h, true), 0.1, 0.8, flat), had = findNames(out);
      var names = findNames(fresh);
      any = any || names.length > 0;
      // (one that was read before stays, unless there's more of it now)
      names = names.filter(function (nm) { return !had.some(function (q) { return on(q, nm) && q.x1 - q.x0 > 0.9 * (nm.x1 - nm.x0); }); });
      if (!names.length) return;
      names.forEach(function (nm) { out = out.filter(function (q) { return q.kind === 'num' || !on(q, nm); }).concat(nm.words); });
      out = out.concat(fresh.filter(function (q) { return q.kind === 'unit' && !out.some(function (p) { return on(p, q); }); }));
    });
    return { pieces: out, any: any };
  }
  function find(g, W, H, flush) { var f = finder(g, W, H, 0, null, flush); while (!f.step()); return f.got; }
  function layOut(pieces, W, H, heads, dashes) {
    var read = findNames(pieces), all = remembered(read, heads || []), every = findNumbers(pieces, all), list = listOf(all, every, pieces, W, dashes), names = read, nums = every, at = {}, labels = {}, waiting = {};
    if (list) {
      // (its names and numbers go together; the rest are tiles)
      names = read.filter(function (nm) { return list.names.indexOf(nm) < 0; });
      nums = every.filter(function (v) { return !list.rows.some(function (r) { return Object.keys(r.of).some(function (id) { return r.of[id] === v; }); }); });
      // his last ball, as far as one picture can say: the one on the big tiles, or the only one there is
      var balls = list.rows.filter(function (r) { return !r.not; }), up = onTiles(balls, nums);
      list.on = up ? up.on : {};
      list.last = up ? up.row : balls.length === 1 ? balls[0] : null;
    }
    var p = pair(names, nums, W, H), spots = list ? spotsOf(p.of, list) : {}, named = p.of.map(function (o) { return o.nm.id; }).filter(function (id) { return FIELD[id]; });
    p.of.forEach(function (o) {
      var id = o.nm.id;
      if (!FIELD[id]) return;
      if (!o.v || o.v.dash) { if (!labels[id]) { labels[id] = o.nm; waiting[id] = !!o.v; } return; }
      // two with one name: the bigger number is this shot's (the other an average, or a list's)
      if (at[id] && hOf(at[id]) >= hOf(o.v)) return;
      at[id] = o.v; labels[id] = o.nm;
    });
    if (list) fence(p.of, spots);
    // how tall the words are, as well as they were read: under about 9 pixels is too small to be sure of
    var tiles = Object.assign({}, at), tall = pieces.filter(function (q) { return q.kind === 'word'; }).map(hOf);
    var got = { W: W, H: H, at: at, labels: labels, waiting: waiting, units: unitsFor(at, labels), side: p.side, list: list, tiles: tiles, tags: Object.assign({}, labels), spots: spots, named: named, bare: p.of.filter(function (o) { return !o.v; }).map(function (o) { return o.nm; }), nums: nums, names: all.length, tall: tall.length ? middle(tall) : 0, pieces: pieces };
    // (which row's his can be too much to tell from one picture: then the top one, to know there are shots on it)
    return list ? onRow(got, list.last || list.rows.filter(function (r) { return !r.not; })[0]) : got;
  }
  // Tiles side by side (or two over two) are laid out alike, so one whose number's half lost in the picture behind it,
  // or can't be read at all, is where its name says: as far from that as the others' are from theirs. of: [{ nm, v }],
  // as pair has them; list: the list they're with.
  // -> { id: { at: where it is, guess: true } }
  function spotsOf(of, list) {
    var out = {}, all = of.map(function (o) { return { id: o.nm.id, nm: o.nm, n: join(o.nm.words.map(function (w) { return w.at; })), v: o.v && !o.v.dash ? o.v.at : null, dash: !!o.v && o.v.dash, slope: o.nm.words[0].at.slope }; });
    var big = all.filter(function (o) { return o.v && hOf(o.v) > 2 * hOf(o.n) && hOf(o.v) < 8 * hOf(o.n); });
    // (one of the list's own names has no tile, and which of two that say the same is the tile's can't be told)
    var own = list.names.map(function (n) { return join(n.words.map(function (w) { return w.at; })); }), c = list.cols, edge = function (k, f) { return f.apply(null, own.map(function (b) { return b[k]; })); };
    var top = edge('y0', Math.min) - 1.5 * list.h, left = edge('x0', Math.min) - 1.1 * c[0].gap, right = edge('x1', Math.max) + 1.1 * c[c.length - 1].gap;
    function listed(o) { return high(o.n) > top && mid(o.n) > left && mid(o.n) < right; }
    all.forEach(function (o) {
      var rest = big.filter(function (q) { return q !== o; }), row = rest.filter(function (q) { return level(q.nm, o.nm); }), by = row.length > 1 ? row : listed(o) ? [] : rest, usual = function (f) { return middle(by.map(f)); }, across = function (q) { return mid(q.v) - mid(q.n); }, down = function (q) { return high(q.v) - high(q.n); };
      if (!FIELD[o.id] || o.dash || by.length < 2 || all.some(function (q) { return q !== o && q.id === o.id; })) return;
      var h = usual(function (q) { return hOf(q.v); }), m = usual(across), y = usual(down), w = Math.max.apply(null, by.map(function (q) { return q.v.x1 - q.v.x0; }));
      if (usual(function (q) { return Math.abs(across(q) - m); }) > 0.3 * h || (by === rest && usual(function (q) { return Math.abs(down(q) - y); }) > 0.3 * h) || (o.v && Math.abs(across(o) - m) < 0.35 * h && Math.abs(down(o) - y) < 0.3 * h)) return;
      out[o.id] = { at: { x0: mid(o.n) + m - w / 2, x1: mid(o.n) + m + w / 2, y0: high(o.n) + y - h / 2, y1: high(o.n) + y + h / 2, slope: o.slope }, guess: true };
    });
    return out;
  }
  // How far each tile's number can reach (from and to, on where it is): no farther than halfway to the ones beside it,
  // or to where those can begin. (Over a picture, a speck or two between them can make one number of both.)
  function fence(of, spots) {
    var all = of.map(function (o) { return { id: o.nm.id, nm: o.nm, n: join(o.nm.words.map(function (w) { return w.at; })), v: o.v && !o.v.dash ? o.v.at : null }; });
    var big = all.filter(function (o) { return o.v && hOf(o.v) > 2 * hOf(o.n) && hOf(o.v) < 8 * hOf(o.n); });
    if (!big.length) return;
    var h = middle(big.map(function (o) { return hOf(o.v); })), m = middle(big.map(function (o) { return mid(o.v) - mid(o.n); }));
    if (Math.abs(m) > 1.2 * h) return;
    all.forEach(function (o) {
      var x = mid(o.n) + m, from = -Infinity, to = Infinity;
      all.forEach(function (q) {
        var y = mid(q.n) + m;
        if (q === o || !level(q.nm, o.nm)) return;
        if (y > x) to = Math.min(to, Math.max((x + y) / 2, y - 2.2 * h)); else from = Math.max(from, Math.min((x + y) / 2, y + 2.2 * h));
      });
      [o.v, spots[o.id] && spots[o.id].at].forEach(function (b) { if (b) { b.from = Math.min(from, b.x0 - 0.6 * h); b.to = Math.max(to, b.x1 + 0.6 * h); } });
    });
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
  // dw: how wide they were (all as fractions too), slope, and from and to when another number's beside it (fence) }. A
  // box marked by hand has only x, y, w, h.
  function placeOf(b, W, H) {
    var h = hOf(b), w = b.x1 - b.x0 + 1, room = 3.2 * h, x0 = clamp(b.x0 - room, 0, W), x1 = clamp(b.x1 + room + 1, 0, W), up = 0.7 * h + Math.abs(b.slope || 0) * (room + w / 2), y0 = clamp(b.y0 - up, 0, H), y1 = clamp(b.y1 + up + 1, 0, H);
    var p = { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H, dh: h / H, dx: mid(b) / W, dy: (b.y0 + b.y1) / 2 / H, dw: w / W, slope: b.slope || 0 };
    if (b.from > 0) p.from = b.from / W;
    if (b.to < W) p.to = b.to / W;
    return p;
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
    if (p.from) q.from = p.from + dx;
    if (p.to) q.to = p.to + dx;
    return q;
  }
  // The line at a place: g, the grey picture of just that part, w by h, cut at `s` of its pixels to
  // one of the picture's (W by H). im: its ink, when that's been worked out. -> { im, ln } or null
  function lineAt(g, w, h, p, W, H, s, im) {
    var by = !p.dh, q = p.box || p, bx = { x0: (q.x - p.x) * W * s, x1: (q.x + q.w - p.x) * W * s, y0: (q.y - p.y) * H * s, y1: (q.y + q.h - p.y) * H * s };
    var dh = by ? 0.55 * (bx.y1 - bx.y0) : p.dh * H * s, from = p.from ? (p.from - p.x) * W * s : -Infinity, to = p.to ? (p.to - p.x) * W * s : Infinity, all, bl;
    im = im || inkOf(g, w, h, Math.max(8, 1.5 * dh));
    bl = all = blobsOf(im.ink, w, h).filter(function (b) { return mid(b) > from && mid(b) < to; });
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
    // (more: how much farther off than that to look. Past the line between two tiles it's how far from the digits
    // themselves, and not from a speck beside them)
    var core = { x0: main.x0, x1: main.x1 };
    function gather(box, rest, more) {
      for (var took = true; took;) {
        took = rest.some(function (b, i) {
          var from = !by && bl.indexOf(b) < 0 ? core : box, c = (b.y0 + b.y1) / 2 - sl * (mid(b) - (box.x0 + box.x1) / 2), right = b.x0 - from.x1, left = from.x0 - b.x1;
          if (c < box.y0 - 0.1 * mh || c > box.y1 + 0.15 * mh || hOf(b) > 1.4 * mh || hOf(b) < 0.08 * mh) return false;
          var far = by && bl.indexOf(b) < 0 ? 0.45 : 1;
          if (!(right > -0.5 * mh && right < (1.05 * far + more) * mh) && !(left > -0.3 * mh && left < (0.9 * far + more) * mh)) return false;
          if (b.x0 <= 1 && b.x1 - b.x0 < 0.2 * mh || b.x1 >= w - 2 && b.x1 - b.x0 < 0.2 * mh) return false;
          var was = (box.x0 + box.x1) / 2;
          box.x0 = Math.min(box.x0, b.x0); box.x1 = Math.max(box.x1, b.x1);
          if (hOf(b) > 0.7 * mh) { core.x0 = Math.min(core.x0, b.x0); core.x1 = Math.max(core.x1, b.x1); }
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
    // (run: it goes right up to where the next tile's number can begin, so there could be more of it)
    return { im: im, ln: box, main: main, big: big, wide: wide, all: all, walls: walls, dh: dh, run: main.x0 < from + 0.45 * mh || main.x1 > to - 0.45 * mh };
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
    var px = p.dh ? p.dh * H * s : 0.55 * (p.box || p).h * H * s, at = lineAt(g, w, h, p, W, H, s, inkOf(g, w, h, Math.max(8, 1.5 * px))), a = readAt(at, id), on = at && paper(at);
    // (with another number's unit beside it, it's another number, whatever its light says)
    if (!p.dh || px < BIG || (a && a.another) || (on && Math.max(on.off, on.hid, on.by) < PLAIN)) return a;
    // Big numbers can be over what a camera sees, where a digit can melt into what's behind it and leave no gap that
    // says so. So where the ground isn't plain they're read two more ways: by their light, and by their strokes.
    function by(ims) {
      var best = null;
      ims.forEach(function (im) {
        var l = im && lineAt(g, w, h, p, W, H, s, im), r = readAt(l, id);
        if (r && r.v && (!best || r.p > best.p)) { best = r; r.hid = paper(l).hid; }
      });
      return best;
    }
    var b = by([lightOf(g, w, h, false), lightOf(g, w, h, true)]), c = by((on ? [on.light] : [true, false]).map(function (light) { return strokesOf(g, w, h, 0.36 * px, light); }));
    if (a) a.hid = on.hid;
    // Its strokes are what to go by. But never sure of one that a digit could be missing from, nor one that another way
    // of reading it is just as sure is a different number; and when one of them's sure there's more to it, it's that.
    if (c) {
      var sure = [a, b].filter(function (q) { return q && q.v && q.p >= SURE && q.hid < PLAIN; });
      if (c.hid >= PLAIN) c.p = Math.min(c.p, 0.4);
      if (sure.some(function (q) { return !holds(c.v, q.v) && !holds(q.v, c.v); })) c.p = Math.min(c.p, 0.5);
      return sure.filter(function (q) { return holds(q.v, c.v) && !holds(c.v, q.v); })[0] || c;
    }
    // (whichever way it's read, it can be the same digit that's missing)
    if (!b) return a && Object.assign(a, { p: a.hid < PLAIN ? a.p : Math.min(a.p, 0.4) });
    // (the decimals, the letter and the unit can be greyer than the rest, and gone from the light's)
    if (a && a.v && holds(a.v, b.v)) { a.p = Math.min(holds(b.v, a.v) ? Math.max(a.p, b.p) : a.p, Math.min(a.hid, b.hid) < PLAIN ? 1 : 0.5); return a; }
    // when they say different numbers it goes by the light, but not by one look
    if ((a && a.v) || b.hid >= PLAIN) b.p = Math.min(b.p, 0.5);
    return b;
  }
  var BIG = 30, PLAIN = 0.06;
  // Whether one reading says all that another does, and maybe more.
  function holds(x, y) { return (x.dec === y.dec ? x.v === y.v : !y.dec && Math.floor(x.v) === y.v) && (!y.dir || x.dir === y.dir) && (!y.minus || x.minus); }
  function readAt(at, id) {
    var sided = !id || FIELD[id].dir, signs = sided || FIELD[id].updown;
    if (!at) return null;
    // (a height isn't in degrees: with another number's unit beside it, it's another number)
    function another(q) { var x = id && valueOf(q.t, sided ? 2 : 1); return !!x && !suits(id, { unit: x.unit }); }
    function could(all) {
      all = all.filter(function (q) { return !another(q); });
      var list = valuesOf(all, sided ? 2 : 1), fits = function (q) { return (sided || !q.dir) && (signs || !(q.minus || q.plus)) && q.dec <= (PLACES[id] || 1); };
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
    if (v.length && (holed(at, a) || at.run)) return { v: null, p: 0, t: a.t };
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
  // and two that don't leave it unsure unless one of them is much the clearer. (A look that's a half sure at most is one
  // that something could be missing from, or that reads as another number another way. However many of those agree,
  // it's no surer. And one of those by itself doesn't count against three that are sure, unless it has more to it than
  // they have: a digit, a minus, an L or an R.)
  var SURE = 0.9;
  function settleLooks(looks) {
    var by = [];
    looks.forEach(function (o) {
      if (!o || !o.v) return;
      var k = o.v.v.toFixed(o.v.dec) + o.v.dir + (o.v.minus ? '-' : ''), e = by.filter(function (x) { return x.k === k; })[0];
      if (!e) by.push(e = { k: k, v: o.v, miss: 1, top: 0, n: 0, clear: 0 });
      e.miss *= 1 - o.p;
      e.top = Math.max(e.top, o.p);
      e.n++;
      if (o.p >= SURE) e.clear++;
    });
    if (!by.length) return { v: null, p: 0, sure: false };
    by.sort(function (a, b) { return a.miss - b.miss; });
    by = by.filter(function (e, i) { return !i || by[0].clear < 3 || e.n > 1 || e.top > 0.5 || e.v.digits > by[0].v.digits || holds(e.v, by[0].v); });
    var p = by[0].top > 0.5 ? 1 - by[0].miss : by[0].top, other = by[1] ? 1 - by[1].miss : 0;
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
    if (g) out.names = namesAt(got.labels, g, W, H);
    return out;
  }
  // Each of these names as it reads at its own place in the picture (g, W by H) it was found in: { id: its place, with
  // `t`, its letters, and `mx`, `my`, their middle }.
  function namesAt(labels, g, W, H) {
    var out = {};
    Object.keys(labels).forEach(function (id) {
      if (!FIELD[id]) return;
      var p = placeOf(labels[id].words[0].at, W, H), r = rectOf(p, W, H), c = new Uint8ClampedArray(r.w * r.h), y;
      for (y = 0; y < r.h; y++) c.set(g.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w);
      p.x = r.x / W; p.y = r.y / H;
      var q = nameAt(c, r.w, r.h, p, W, H, 1);
      if (q && q.t.length > 2) out[id] = Object.assign(p, { t: q.t, mx: q.x, my: q.y });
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
    [l.on, got.tiles, got.spots].forEach(function (o) { Object.keys(o || {}).forEach(function (id) { if (FIELD[id]) tiles[id] = inWhole(placeOf(o[id].at, got.W, got.H), r, W, H); }); });
    return { box: from(r.y + edge('y0', Math.min) - 1.5 * h), under: from(foot), strips: clamp(Math.round((H - foot) / (3.2 * h)), 2, 40), tiles: tiles, order: c.map(function (q) { return q.id; }) };
  }
  // How far round each spot to look for the paper on a list whose names are h tall, in a picture of W by H.
  function listReach(h, W, H) { return clamp(6 * h, 24, 0.09 * Math.min(W, H)); }
  // A place found in part of a picture (r, in the pixels of the whole one, W by H), as a place in the whole. The room
  // round it is worked out again: the part can end close beside a number, or partway along it.
  function inWhole(p, r, W, H) {
    var x = r.x + p.dx * r.w, y = r.y + p.dy * r.h, w = (p.dw * r.w - 1) / 2, h = (p.dh * r.h - 1) / 2;
    return Object.assign(placeOf({ x0: x - w, x1: x + w, y0: y - h, y1: y + h, slope: p.slope, from: p.from && r.x + p.from * r.w, to: p.to && r.x + p.to * r.w }, W, H), p.guess ? { guess: true } : {});
  }
  // Enough found to read shots by: the carry, and another name that says it's a launch monitor.
  function enough(got) { return !!got.at.carry && got.names >= 2; }
  // The names are up, but no number for the carry yet: it's waiting for a shot.
  function expecting(got) { return !got.at.carry && !!got.labels.carry && got.names >= 2; }

  // Whether a reading is a shot it's had already. The launch monitor can fill in its numbers one
  // at a time: the same carry, total and side (either one) is the same shot whatever else has changed, and so is
  // the same carry and ball speed.
  function sameShot(a, b) {
    if (!a || !b) return false;
    function m(k) { return isNum(a[k]) && isNum(b[k]) ? Math.abs(a[k] - b[k]) < 0.05 : null; }
    if (!m('carry')) return false;
    return (m('total') !== false && m('side') !== false && m('sidecarry') !== false) || m('speed') === true;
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
  // Part of a grey picture (r, in its pixels; W across) at another size, w by h: each spot the middle level of all it covers.
  function sized(g, W, r, w, h) {
    var kx = r.w / w, ky = r.h / h, out = new Uint8ClampedArray(w * h), line = new Float32Array(w), sum = new Float32Array(w), x0 = [], x1 = [], x, y, i, a, b, s, o, n, k;
    for (x = 0; x < w; x++) { x0.push(Math.floor(x * kx + 1e-6)); x1.push(Math.max(x0[x] + 1, Math.min(r.w, Math.ceil((x + 1) * kx - 1e-6)))); }
    for (y = 0; y < h; y++) {
      a = y * ky; b = a + ky; sum.fill(0); n = 0;
      for (i = Math.floor(a + 1e-6); i < Math.max(Math.floor(a + 1e-6) + 1, Math.min(r.h, Math.ceil(b - 1e-6))); i++) {
        o = (r.y + i) * W + r.x; k = Math.max(1e-3, Math.min(b, i + 1) - Math.max(a, i)); n += k;
        for (x = 0; x < w; x++) {
          // (the spots at either end count for as much of them as it covers)
          s = 0;
          if (x1[x] - x0[x] === 1) s = g[o + x0[x]] * kx; else {
            s = g[o + x0[x]] * (x0[x] + 1 - x * kx) + g[o + x1[x] - 1] * ((x + 1) * kx - x1[x] + 1);
            for (var j = x0[x] + 1; j < x1[x] - 1; j++) s += g[o + j];
          }
          line[x] = s;
        }
        for (x = 0; x < w; x++) sum[x] += k * line[x];
      }
      for (x = 0; x < w; x++) out[y * w + x] = sum[x] / n / kx;
    }
    return out;
  }
  // A place cut out of a frame (a canvas, or the video itself), grey, with big digits brought down to about 48 pixels.
  function cut(frame, p) {
    var W = frame.videoWidth || frame.width, H = frame.videoHeight || frame.height;
    if (!p.dh) p = roomy(p, W, H);
    var r = rectOf(p, W, H), s = Math.min(1, p.dh ? 48 / (p.dh * H) : 90 / (p.box.h * H)), c = canvas(r.w * s, r.h * s), x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(frame, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    // where the cut really starts, to the pixel
    return { g: grey(x.getImageData(0, 0, c.width, c.height).data), w: c.width, h: c.height, s: s, p: Object.assign({}, p, { x: r.x / W, y: r.y / H }) };
  }
  // The same, from a picture that's grey already (g, W by H).
  function cutOf(g, W, H, p) {
    if (!p.dh) p = roomy(p, W, H);
    var r = rectOf(p, W, H), s = Math.min(1, p.dh ? 48 / (p.dh * H) : 90 / (p.box.h * H)), w = Math.max(1, Math.round(r.w * s)), h = Math.max(1, Math.round(r.h * s));
    return { g: sized(g, W, r, w, h), w: w, h: h, s: s, p: Object.assign({}, p, { x: r.x / W, y: r.y / H }) };
  }
  // ----- The club he's picked, off its badge -----
  // Rapsodo's app has the club he's picked in a round badge at the top right: two or three letters in one colour on a disc
  // of another ("7i", "Pw", "Dr"). So the page can go by it, and he needn't pick the club in both places. It's a disc and
  // a few letters that can only be a club's, or it's nothing.
  // px: the top right part of the screen (BADGE: how much of it), w by h. → [{ x, y, r, c: its colour }], the discs in it: one
  // colour, as wide as it's high, and round all the way.
  var BADGE = { x: 0.6, y: 0.3, w: 640, sure: 0.95 };   // from this far across, down to this far, drawn this wide; and how sure it has to be
  function discsIn(px, w, h) {
    var n = w * h, of = new Int32Array(n), q = new Int32Array(n), out = [], id = 0, i, j, k, d, x, y, nx, ny, top, end, a, r, g, b, x0, x1, y0, y1, t, R, cx, cy, on, off;
    // (it starts from somewhere flat, because where two colours meet there's a little of both)
    function off2(i, j) { return Math.abs(px[4 * i] - px[4 * j]) + Math.abs(px[4 * i + 1] - px[4 * j + 1]) + Math.abs(px[4 * i + 2] - px[4 * j + 2]); }
    for (i = 2 * w + 2; i < n - 2 * w - 2; i++) {
      if (of[i] || off2(i, i - 2) > 24 || off2(i, i + 2) > 24 || off2(i, i - 2 * w) > 24 || off2(i, i + 2 * w) > 24) continue;
      id++; of[i] = id; q[0] = i; top = 0; end = 1; a = 4 * i; r = px[a]; g = px[a + 1]; b = px[a + 2];
      x0 = x1 = i % w; y0 = y1 = (i / w) | 0;
      while (top < end) {
        j = q[top++]; x = j % w; y = (j / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (d = 0; d < 4; d++) {
          nx = x + (d === 0) - (d === 1); ny = y + (d === 2) - (d === 3); k = ny * w + nx;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || of[k]) continue;
          if (Math.abs(px[4 * k] - r) + Math.abs(px[4 * k + 1] - g) + Math.abs(px[4 * k + 2] - b) > 60) continue;
          of[k] = id; q[end++] = k;
        }
      }
      x = x1 - x0 + 1; y = y1 - y0 + 1;
      if (x < 24 || y < 24 || x > 0.3 * w || Math.abs(x - y) > 0.1 * Math.max(x, y) + 1) continue;
      R = (x + y) / 4; cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; on = off = 0;
      for (k = 0; k < 48; k++) {
        t = k / 24 * Math.PI;
        nx = Math.round(cx + Math.cos(t) * (R - 0.08 * R - 1)); ny = Math.round(cy + Math.sin(t) * (R - 0.08 * R - 1));
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && of[ny * w + nx] === id) on++;
        nx = Math.round(cx + Math.cos(t) * (R + 0.08 * R + 1)); ny = Math.round(cy + Math.sin(t) * (R + 0.08 * R + 1));
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || of[ny * w + nx] !== id) off++;
      }
      if (on > 35 && off > 43) out.push({ x: cx, y: cy, r: R, c: [r, g, b] });
    }
    return out;
  }
  // A club's letters on a badge, or null. An I can come out as a 1, which no club has after its number but one: 51 and 61 can
  // be a wedge's loft, so those are left alone. So is a D by itself, which a P can look like.
  function clubOn(text) {
    var t = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), m = /^([2-7])(HY?|HYB|W|WD)$/.exec(t);
    if (/^(DR|DRV|DRIVER|1W)$/.test(t)) return 'Driver';
    if (m) return m[1] + (m[2][0] === 'H' ? 'hy' : 'w');
    if ((m = /^([2-9])(I|IR)$/.exec(t) || /^([234789])1$/.exec(t))) return m[1] + 'i';
    return /^[PGASL]W$/.test(t) ? (t === 'AW' ? 'GW' : t) : null;
  }
  // → { club, p (how sure), x, y, r } or null. With two clubs there it's the app's page to pick one on, so it can't tell.
  function badgeIn(px, w, h) {
    var best = null, two = false;
    discsIn(px, w, h).forEach(function (o) {
      // its letters: what's far from the disc's own colour, inside it
      var s = Math.floor(0.86 * o.r), n = 2 * s + 1, d = new Uint8ClampedArray(n * n), x0 = n, x1 = -1, y0 = n, y1 = -1, x, y, i, v, all, r, by = {};
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
        if (Math.hypot(x - s, y - s) > 0.86 * o.r) continue;
        i = 4 * ((Math.round(o.y) - s + y) * w + Math.round(o.x) - s + x);
        v = Math.abs(px[i] - o.c[0]) + Math.abs(px[i + 1] - o.c[1]) + Math.abs(px[i + 2] - o.c[2]);
        d[y * n + x] = Math.min(255, v / 2);
        if (v > 150) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      if (x1 < 0 || y1 - y0 < 0.3 * o.r) return;
      r = readLine({ d: d, w: n, h: n }, { x0: x0, y0: y0, x1: x1, y1: y1, slope: 0 });
      if (!r) return;
      // (everything it could say, club by club: a Pw and a PW are one)
      r.all.forEach(function (q) { var c = clubOn(q.t); if (c) by[c] = (by[c] || 0) + q.p; });
      all = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
      if (!all.length || by[all[0]] < 0.5) return;
      if (best && best.club !== all[0]) two = true;
      if (!best || by[all[0]] > best.p) best = { club: all[0], p: by[all[0]], x: o.x, y: o.y, r: o.r };
    });
    return best && !two && best.p >= BADGE.sure ? best : null;
  }

  // ----- The work, on a thread of its own -----
  // Going over a whole picture takes a computer half a second or more, and the page has a golf course to draw
  // meanwhile: done in between, a ball's numbers can have come and gone before it's read them. So a worker does it (this
  // same file), a job at a time, what's wanted now ahead of what can wait (late), turning from one to the other between
  // two lines of print. Where there's no worker to be had, the page does it, a slice at a time. Each of these gives a
  // step to call until it says what came of it.
  var JOBS = {
    // a whole picture: what's on it, and where that is, to read it there from now on
    find: function (m) {
      var f = finder(m.g, m.w, m.h, 0, m.heads, m.flush);
      return function () { return f.step() ? foundIn(f.got, m.g) : null; };
    },
    // the same, and each number on it that isn't a list's, read where it is
    flash: function (m) {
      var f = finder(m.g, m.w, m.h, 0, m.heads, m.flush), out = null, at, l;
      return function () {
        if (!out) {
          if (!f.step()) return null;
          out = foundIn(f.got, m.g);
          at = f.got.list ? listParts(f.got).tiles : out.set.places;
          l = Object.keys(at).filter(function (id) { return f.got.list || !at[id].guess; });
          out.looks = {}; out.units = f.got.list ? unitsFor(f.got.tiles, f.got.tags) : out.set.units;
          return l.length ? null : out;
        }
        var id = l.shift(), q = cutOf(m.g, m.w, m.h, at[id]);
        out.looks[id] = readPlace(q.g, q.w, q.h, q.p, m.w, m.h, q.s, id);
        return l.length ? null : out;
      };
    },
    // a list's own part of one, and what the tiles say (tiles: [{ id, q: the number cut out, nm: its name }], each where it
    // is in a picture W by H). off: the tiles with another number on them just now
    list: function (m) {
      var f = finder(m.g, m.w, m.h, m.reach, m.heads, m.flush), out = { got: null, up: {}, off: [] }, i = 0;
      return function () {
        if (!out.got) { if (!f.step()) return null; out.got = slim(f.got); return f.got.list && m.tiles.length ? null : out; }
        var o = m.tiles[i++], nm = o.nm && nameAt(o.nm.g, o.nm.w, o.nm.h, o.nm.p, m.W, m.H, o.nm.s), v;
        // (some apps put one number after another up on a tile: it's this one's only while this one's name is there)
        if (nm && another(nm.t, o.id, o.nm.p.t)) out.off.push(o.id);
        else { v = readPlace(o.q.g, o.q.w, o.q.h, o.q.p, m.W, m.H, o.q.s, o.id); if (v && v.v && v.p > 0.25) out.up[o.id] = { val: v.v, p: v.p }; }
        return i < m.tiles.length ? null : out;
      };
    },
    // the numbers at some places: [{ id, q: cut out }]
    places: function (m) {
      var out = [];
      return function () { var o = m.list[out.length]; if (o) out.push(readPlace(o.q.g, o.q.w, o.q.h, o.q.p, m.W, m.H, o.q.s, o.id)); return out.length < m.list.length ? null : { looks: out }; };
    },
    // whether some names are still where they were: how far the first two it finds have moved
    names: function (m) {
      var at = [], i = 0;
      return function () { var q = m.list[i++], r = q && readName(q.g, q.w, q.h, q.p, m.W, m.H, q.s); if (r) at.push(r); return i < m.list.length && at.length < 2 ? null : { at: at }; };
    },
    badge: function (m) { return function () { return { badge: badgeIn(m.px, m.w, m.h) }; }; }
  };
  // (an average of the lot, or how the session went, has the same names on it as a ball)
  var SUMS = /SUMMARY|AVERAGE|OVERVIEW|STATISTIC|^AVG|^STATS$|^MEDIAN/;
  function foundIn(got, g) { return { got: slim(got), set: placesFrom(got, g), tags: got.list ? namesAt(got.tags, g, got.W, got.H) : {}, sums: got.pieces.some(function (q) { return q.kind === 'word' && SUMS.test(lettersOf(q.t)); }) }; }
  // (without the words and numbers it was put together from, which nobody asks for)
  function slim(got) { return Object.assign({}, got, { pieces: null, nums: null, bare: null }); }
  // Whether the letters where a number's name was (was: how that read) are another number's: another name, or not a letter of it.
  function another(t, id, was) {
    var d = was ? apart(t, was, 20) : 0, q = d > Math.max(1, Math.floor(was.length / 4)) ? nameOf(t) : null;
    return q ? q.id !== id : d > 0.7 * Math.max(t.length, was ? was.length : 0) && t.length > 2;
  }
  // Does the jobs one at a time. slice: how long (ms) to keep at it before seeing whether something else has been asked
  // for, and rest(go): calls go a moment later.
  function desk(slice, rest) {
    var jobs = [], on = false;
    function go() {
      var t = Date.now(), j, out, bad;
      while (jobs.length && Date.now() - t < slice) {
        j = jobs[0]; out = bad = null;
        try { if (!j.step) j.step = JOBS[j.m.job](j.m); out = j.step(); } catch (e) { bad = e; }
        if (!out && !bad) continue;
        jobs.splice(jobs.indexOf(j), 1);
        j.then(out, bad);
      }
      if (jobs.length) rest(go); else on = false;
    }
    return {
      ask: function (m, then) {
        jobs.splice(m.late ? jobs.length : jobs.filter(function (q) { return !q.m.late; }).length, 0, { m: m, then: then, step: null });
        if (!on) { on = true; rest(go); }
      },
      // forgets what it's been asked for (all: what was to be kept, too)
      drop: function (all) { jobs = all ? [] : jobs.filter(function (q) { return q.m.keep; }); }
    };
  }
  // The worker's half. It needs nothing from the network, and the page's Content Security Policy doesn't reach into a
  // worker, so its ways out are shut before it's given a picture (js/tracker.js does the same).
  function work(g) {
    ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'BroadcastChannel', 'Worker', 'SharedWorker', 'importScripts', 'indexedDB', 'caches'].forEach(function (k) {
      for (var o = g; o; o = Object.getPrototypeOf(o)) if (Object.prototype.hasOwnProperty.call(o, k)) try { delete o[k]; } catch (e) { /* not one it lets go of */ }
      try { Object.defineProperty(g, k, { value: undefined, configurable: false, writable: false }); } catch (e) { /* the same */ }
    });
    var ch = new MessageChannel(), next = null, d = desk(12, function (go) { next = go; ch.port2.postMessage(0); });
    ch.port1.onmessage = function () { var go = next; next = null; if (go) go(); };
    g.onmessage = function (e) {
      var m = e.data;
      if (m.drop) { d.drop(m.all); return; }
      d.ask(m, function (out, bad) { g.postMessage(bad ? { id: m.id, bad: String(bad.message || bad) } : { id: m.id, out: out }); });
    };
  }
  // The page's half: ask(job, then(out, bad)).
  var SRC = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  function helper() {
    var here = desk(9, function (go) { setTimeout(go, 0); }), w = null, n = 0, asked = {};
    function src(f) { var s = document.querySelector('script[src*="js/' + f + '.js"]'); return s ? s.src : ''; }
    // (it never started, or it's stopped: the page does what it had been asked for, and the rest)
    function fall() { var l = asked; if (w) w.terminate(); w = null; asked = {}; Object.keys(l).forEach(function (k) { here.ask(l[k].m, l[k].then); }); }
    if (SRC && src('photo') && src('live-net') && typeof Worker === 'function') {
      try {
        w = new Worker(SRC);
        w.onerror = function (e) { if (e.preventDefault) e.preventDefault(); fall(); };
        w.onmessage = function (e) { var q = asked[e.data.id]; if (!q) return; delete asked[e.data.id]; q.then(e.data.out, e.data.bad ? new Error(e.data.bad) : null); };
        w.postMessage({ photo: src('photo'), net: src('live-net') });
      } catch (e) { w = null; }
    }
    return {
      ask: function (m, then) {
        if (!w) { here.ask(m, then); return; }
        m.id = ++n;
        asked[n] = { m: m, then: then, at: now() };
        w.postMessage(m);
      },
      // (one that's been asked and hasn't answered for this long isn't going to)
      check: function (t) { if (w && Object.keys(asked).some(function (k) { return t - asked[k].at > 20000; })) fall(); },
      drop: function (all) { Object.keys(asked).forEach(function (k) { if (all || !asked[k].m.keep) delete asked[k]; }); if (w) w.postMessage({ drop: true, all: !!all }); else here.drop(all); },
      stop: function () { if (w) w.terminate(); w = null; asked = {}; here.drop(true); }
    };
  }

  // The reader. Give it the shared window or the camera (a MediaStream) and it keeps a video of it
  // out of sight. First it looks for the numbers by their names, all over the picture, until it finds
  // them. From then on it takes a little copy of each number four times a second, and when they
  // change and settle, reads them all, twice, and puts the two looks together. A reading that isn't a
  // shot it's had already goes to onShot.
  // Where they're a list, a ball a row, it watches all of it, looks at it again by itself when it changes, and
  // the row that's come in is what it reads. The same numbers up on big tiles say which row's the last when
  // the list alone can't, and are read when the list doesn't show the new ball. It looks at the list every few
  // seconds whether anything seems to have changed or not, so nothing on it goes by for good.
  // The page they're on is its home, and it stays that. An app can put a ball's numbers up big for a moment, or play the
  // shot back, over all of it: its names have gone, then (marks), but nothing's forgotten. Each picture that comes up is
  // kept and read in its turn, even once it's gone (flash), and as soon as the names are back it's the list, or the
  // tiles, that say what the ball was, with what only came up over them put to it when it's the same ball. When they
  // don't say, or not yet, what came up does by itself, as long as it was sure. Only a page that stays there is a new home.
  // The looking and reading are done by a worker (JOBS), so a page that's drawing a golf course holds none of it up.
  // opts: camera (it's a camera looking at the screen), settle (ms), onShot(reading), onRead(reading or
  // null, info: clash has the numbers when it read a carry that doesn't go with them), onState(state:
  // 'look' for the numbers, 'wait' for the first shot, 'read'; info: again when it's a second look at
  // numbers that are there, but that it couldn't read), onClub(club, first) (the club picked on the screen, off its
  // badge, once it's been there at two looks running: first is the one it had when it started, and then it's told each
  // time another is picked), onSeen(what) (before it's read: 'change' when something new's come up, 'ball' once there are
  // numbers in it, '' when that's been played or came to nothing), onStill(on) (a shared window's picture has stopped
  // for good, having moved all the time before; and false when it goes again), onEnd(), onError(err).
  var SIG_W = 32, SIG_H = 12, LIST_W = 96, FIND_W = 2000, EYE = 1000, SMALL = 9;
  // How long a page that isn't its home has to stay there with numbers on it to be the new one, or with nothing it can
  // read before it says so; how often it looks at the list anyway; how long nothing new comes up before it's all there;
  // how long the list has to have the ball before it goes by what came up; and how long a picture that always moved
  // has to have stopped (all ms).
  var STAYS = 6000, BLANK = 7000, SWEEP = 4000, ALL_UP = 900, OWN = 2500, STOPPED = 8000;
  function reader(opts) {
    opts = opts || {};
    var video = document.createElement('video'), stream = null, timer = 0, held = false, paused = false, quiet = false, boss = helper();
    // (quiet: what's being read came up while it was paused)
    // busy, since when; gen goes up when all it's asked for is to be forgotten, and run when only what it was reading at home is
    var busy = false, since = 0, looking = false, asking = false, gen = 0, run = 0, faults = 0;
    var state = 'look', by = null, places = {}, names = {}, units = {}, own = {}, signed = {}, texts = {}, had = {};
    // a list: where it is (listParts), and { up: what its tiles say, pick: which ball that makes it (whichBall),
    // tries, tags: how its tiles' names read }; kept: what whichBall needs to know of the look before
    var tab = null, kept = unseen();
    // marks: home's names, as they look there. away: what's over it now. flash: what came up with a ball, until that's been
    // played. flashed: the numbers of one that was played by those alone. lastOf: the last ball's numbers as they read.
    // more: whether the rest of the screen has had more to say as a ball came in on the list. owed: the balls it saw come up and
    // hadn't read when the next one did. offs: the numbers of the last few played by those alone, as flashed's are
    var marks = [], away = null, flash = null, flashed = null, lastOf = null, owed = [], offs = [], more = { tries: 0, worth: false }, sign = '', pulse = { sum: 0, at: 0, n: 0, was: 0, still: false };
    var settle = opts.settle || 700, det = detector({ settle: settle, most: opts.camera ? 1800 : 6000 }), rows = detector({ settle: opts.camera ? 400 : 240, most: opts.camera ? 1800 : 6000 });
    var spent = 0, tall = 0, last = null, seen = [], base = true, again = false, flashedAt = -1e9, missed = 0, blanks = 0, noCarry = 0, clashed = false, stale = null, nextFind = 0, checked = 0, swept = 0;
    var full = null, small = null, lens = null, crown = null;
    // the club on its badge: what it was at the last look that could read it, and when; the last one told; when to look next; and when another was picked
    var worn = { club: null, at: 0 }, told = null, nextBadge = 0, picked = -1e9;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    // kept in the page (Safari only plays a video that is), but out of sight
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
    function ready() { return stream && video.videoWidth > 0 && video.readyState >= 2; }
    function ids(at) { return FIELDS.map(function (f) { return f.id; }).filter(function (id) { return (at || places)[id]; }); }
    function unit(id) { return unitOf(id, own[id] || units[id]); }
    // A minus by one of them: this app writes left that way, so one with nothing by it went right. (And down, and up.)
    function minus(id) { var f = FIELD[id]; if (f && (f.dir || f.updown)) signed[f.dir ? 'left' : 'down'] = true; }
    function minusSeen(id) { return !!signed[FIELD[id].dir ? 'left' : 'down']; }
    function say(s, info) { var was = state; state = s; if (opts.onState && (was !== s || info)) opts.onState(s, info || {}); }
    function tell(s) { if (sign === s || (s === 'change' && sign) || (s && (paused || base))) return; sign = s; if (opts.onSeen) opts.onSeen(s); }
    // (one look that went wrong is only one look)
    function fail(e) { busy = quiet = looking = asking = false; if (++faults > 3 && opts.onError) opts.onError(e); }
    function begin() { busy = true; since = now(); }
    // Asks for a job: then(what came of it), unless what it was for is over by the time it's done.
    function ask(m, then) { var me = gen, my = run; boss.ask(m, function (out, bad) { if (me !== gen || my !== run || held) return; if (bad) { fail(bad); return; } faults = 0; then(out); }); }
    function soon(go, ms) { var me = gen, my = run; setTimeout(function () { if (me === gen && my === run && !held) go(); }, ms); }
    // the whole frame, copied, so every number is read from the same moment
    function grab() {
      if (!ready()) return null;
      if (!full || full.width !== video.videoWidth || full.height !== video.videoHeight) full = canvas(video.videoWidth, video.videoHeight);
      full.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0);
      return full;
    }
    // A picture (the video, or a copy of it) brought down into c, and that in grey.
    function down(from, c, k, how) {
      var W = from.videoWidth || from.width, H = from.videoHeight || from.height, w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), x;
      if (!c || c.width !== w || c.height !== h) c = canvas(w, h);
      x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = how;
      x.drawImage(from, 0, 0, w, h);
      return { c: c, g: grey(x.getImageData(0, 0, w, h).data), w: w, h: h };
    }
    function scale(most) { return Math.min(1, most / Math.max(video.videoWidth, video.videoHeight)); }
    // All of what's there now, as sharp as it needs to be to read. e: its eye, if that's been taken.
    function picture(e) {
      if (!ready()) return null;
      var q = down(video, small, scale(FIND_W), 'high');
      small = q.c;
      return { g: q.g, w: q.w, h: q.h, at: now(), e: e || eyeOf() };
    }
    // ----- what's watched
    // A small copy of it all, that whatever's watched for a change is cut from, always the same way: so the video's only
    // read back once a look.
    function eyeOf(from) {
      var q = down(from || video, lens, scale(EYE), 'medium');
      lens = q.c;
      return { g: q.g, w: q.w, h: q.h };
    }
    function part(e, p, w, h, least) { return evened(sized(e.g, e.w, rectOf(p, e.w, e.h), w, h), least); }
    // How many strips a part of it makes, one under another, each set to its own light.
    function strips(e, p, n) {
      var all = sized(e.g, e.w, rectOf(p, e.w, e.h), LIST_W, SIG_H * n), one = LIST_W * SIG_H, out = [], i;
      for (i = 0; i < n; i++) out.push(evened(all.subarray(i * one, (i + 1) * one), 20));
      return out;
    }
    // The numbers, or with a list its tiles' ones and everything under its names (a new ball can come in anywhere on it).
    function sample(e) {
      var at = tab ? tab.tiles : places;
      return { tiles: ids(at).map(function (id) { return evened(sized(e.g, e.w, closeUp(at[id], e.w, e.h), SIG_W, SIG_H)); }), list: tab ? strips(e, tab.under, tab.strips) : [] };
    }
    function keep(e) { var s = sample(e); det.keep(s.tiles); rows.keep(s.list); }
    // Home's names, as they look now: a list's, or the ones by its numbers.
    function mark(e) {
      var at = tab ? tab.heads.map(function (h) { return h.words.reduce(function (b, a) { return { x0: Math.min(b.x0, a.x0), y0: Math.min(b.y0, a.y0), x1: Math.max(b.x1, a.x1), y1: Math.max(b.y1, a.y1) }; }, { x0: 1, y0: 1, x1: 0, y1: 0 }); })
        : Object.keys(names).map(function (id) { var p = names[id]; return { x0: p.dx - p.dw / 2, y0: p.dy - p.dh / 2, x1: p.dx + p.dw / 2, y1: p.dy + p.dh / 2 }; });
      marks = at.map(function (b) {
        var m = 0.25 * (b.y1 - b.y0), x = clamp(b.x0 - m, 0, 1), y = clamp(b.y0 - m, 0, 1), p = { x: x, y: y, w: clamp(b.x1 + m, x, 1) - x, h: clamp(b.y1 + m, y, 1) - y };
        return { p: p, s: part(e, p, SIG_W, SIG_H) };
      });
    }
    // Whether something's over them: more than half don't look as they did.
    function gone(e) { return 2 * marks.filter(function (m) { return likeness(m.s, part(e, m.p, SIG_W, SIG_H)) < 0.6; }).length > marks.length; }
    // A shared window's picture that has a camera's in it never holds still. When it does, for good, whatever mirrors the
    // iPad has stopped (a Mac rests a program whose window it can't see).
    function stopped(e, t) {
      var sum = 0, i;
      for (i = 0; i < e.g.length; i += 3) sum = (sum * 31 + e.g[i]) | 0;
      if (sum !== pulse.sum) {
        pulse.n = pulse.was = 0.98 * pulse.n + 0.02; pulse.sum = sum; pulse.at = t;
        if (pulse.still) { pulse.still = false; if (opts.onStill) opts.onStill(false); }
        return;
      }
      pulse.n *= 0.98;
      if (!pulse.still && !opts.camera && !away && pulse.was > 0.7 && t - pulse.at > STOPPED) { pulse.still = true; pulse.n = 1; if (opts.onStill) opts.onStill(true); }
    }
    // ----- the club he's picked
    // One look at its badge, if there is one.
    function badge(then) {
      if (!opts.onClub || !ready()) { if (then) then(); return; }
      var t = now(), W = video.videoWidth, H = video.videoHeight, w = BADGE.w, h = Math.max(1, Math.round(w * BADGE.y * H / ((1 - BADGE.x) * W))), x;
      if (!crown || crown.width !== w || crown.height !== h) crown = canvas(w, h);
      x = crown.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(video, BADGE.x * W, 0, (1 - BADGE.x) * W, BADGE.y * H, 0, 0, w, h);
      nextBadge = t + 2000;
      ask({ job: 'badge', px: x.getImageData(0, 0, w, h).data, w: w, h: h }, function (out) {
        var b = out.badge, first;
        if (b && b.club !== worn.club) {
          if (worn.club && t - worn.at < 5000) picked = t;
          worn.club = b.club;
          nextBadge = now() + 500;
        } else if (b && b.club !== told) { first = told === null; told = b.club; opts.onClub(b.club, first); }
        if (b) worn.at = t;
        if (then) then();
      });
    }
    // ----- looking for the numbers
    // Goes over the whole picture, and hands on what's in it, and the picture. (That's as it was when it began: a ball that
    // comes up meanwhile is a change from it.) behind: there's other work to get on with, and this is only for when there's none.
    function whole(job, behind, then) {
      var q = looking || now() < nextFind ? null : picture();
      if (!q) return false;
      looking = true;
      if (!behind) begin();
      ask({ job: job, g: q.g, w: q.w, h: q.h, heads: heads({ x: 0, y: 0, w: 1, h: 1 }, q.w, q.h), flush: !opts.camera, late: behind }, function (out) {
        looking = false;
        nextFind = now() + 450;
        if (behind && busy) return;   // (there's been a ball since)
        busy = false;
        if (out.got.names) tall = out.got.list ? out.got.list.h : out.got.tall;
        then(out, q);
      });
      return true;
    }
    // The list's names as they've been read so far, for a look at part of the picture (r, as fractions of it), w by h.
    function heads(r, w, h) {
      return (tab ? tab.heads : []).map(function (q) { return Object.assign({}, q, { words: q.words.map(function (a) { return { x0: (a.x0 - r.x) / r.w * w, y0: (a.y0 - r.y) / r.h * h, x1: (a.x1 - r.x) / r.w * w, y1: (a.y1 - r.y) / r.h * h, slope: a.slope }; }) }); });
    }
    function look() { whole('find', false, function (out, q) { if (!homeIs(out, q)) say('look', { small: out.got.tall > 0 && out.got.tall < SMALL, names: out.got.names }); }); }
    // The page that's to be read from here on, as a look at it all found it; false when it isn't one.
    function homeIs(out, q) {
      var got = out.got, l = got.list, first = state === 'wait';
      // (with no names to know it by, it couldn't tell when it's gone)
      if (!(l && got.labels.carry && l.rows.length) && !expecting(got) && !(enough(got) && (l || Object.keys(out.set.names).length))) return false;
      away = null;
      if (l && got.labels.carry && (l.rows.length || enough(got))) {
        // (the first ball on a list that was empty: once all of its numbers are up)
        listAt(out, q);
        say('read');
        later(first ? 450 : 0);
      } else if (enough(got)) {
        places = out.set.places; names = out.set.names; units = out.set.units; tab = null;
        // the numbers it had been waiting for are a new shot
        if (first) base = false;
        settled(q.e);
        say('read');
        readAll();
      } else {
        // nothing hit yet. With an empty list, what's under its names is what's watched, and all of it's gone over
        // only now and then, in case the first ball comes up on the tiles alone
        base = quiet = false;
        kept.empty = true;
        if (l) { listAt(out, q); nextFind = now() + 2500; } else { tab = null; marks = []; }
        say('wait');
      }
      return true;
    }
    function settled(e) { mark(e); det.reset(); rows.reset(); keep(e); missed = noCarry = 0; checked = swept = now(); }
    // A list, where a look at it all found it.
    function listAt(out, q) {
      var got = out.got, old = tab;
      tab = Object.assign({ tries: 0, learnt: 0, spare: 0, sought: 0, good: {}, lost: {}, off: {}, tags: out.tags, named: got.named, heads: headings(got, { x: 0, y: 0, w: got.W, h: got.H }, got.W, got.H) }, listParts(got));
      // (while the list's where it was, so are the tiles that were found before)
      if (old && Math.abs(old.box.x - tab.box.x) + Math.abs(old.box.y - tab.box.y) < 0.01) { tab.tiles = Object.assign({}, old.tiles, tab.tiles); tab.tags = Object.assign({}, old.tags, tab.tags); tab.named = both(old.named, tab.named); tab.good = old.good; tab.lost = old.lost; }
      names = out.set.names;
      units = Object.assign({}, units, out.set.units);
      settled(q.e);
    }
    function both(a, b) { return a.concat(b.filter(function (id) { return a.indexOf(id) < 0; })); }
    // The numbers that are only on its tiles: of all the names seen up there, or of the ones whose places are known.
    function only(l) { return l.filter(function (id) { return tab.order.indexOf(id) < 0; }); }
    // Where its tiles are, when there's been a ball and they aren't all known yet. first: that ball hasn't been read
    // yet, and is once they've been looked for.
    function findTiles(first) {
      var on = whole('flash', !first, function (out, q) {
        if (!tab) return;
        var t = out.got.list ? listParts(out.got).tiles : {}, up = {};
        if (out.got.list) tab.named = both(tab.named, out.got.named);
        if (Object.keys(t).length) {
          // (one that's been read where it is stays there, unless it's been lost since and can be read where it is now)
          Object.keys(t).forEach(function (id) { var v = out.looks[id]; if (!tab.tiles[id] || !tab.good[id] || (tab.lost[id] && v && v.v && v.p > 0.25)) { tab.tiles[id] = t[id]; if (out.tags[id]) tab.tags[id] = out.tags[id]; } });
          only(Object.keys(t)).forEach(function (id) { units[id] = out.units[id]; });
          if (!first) Object.keys(t).forEach(function (id) { var v = out.looks[id]; if (v && v.v && v.p > 0.25) up[id] = { val: v.v, p: v.p }; });
          kept.up = stillUp(kept.up, up);
          det.keep(sample(q.e).tiles);
        }
        if (first) readAll();
      });
      if (first && !on) later(0);
    }
    // ----- reading them
    // Whether the names are where they were: then(true, whether it's moved), with everything moved along when the picture
    // has moved a little; then(false) when they've gone, or moved apart (the camera came closer). from: what to see it on.
    function inPlace(from, then) {
      var W = from.videoWidth || from.width, H = from.videoHeight || from.height;
      var list = ['carry'].concat(ids().slice().reverse(), Object.keys(names)).filter(function (id, i, a) { return names[id] && a.indexOf(id) === i; }).slice(0, 5);
      if (!list.length) { then(false); return; }
      ask({ job: 'names', list: list.map(function (id) { return cut(from, names[id]); }), W: W, H: H }, function (out) {
        var got = out.at, dx, dy;
        if (!got.length || (got[1] && Math.hypot((got[0].dx - got[1].dx) * W, (got[0].dy - got[1].dy) * H) > 0.4 * names[list[0]].dh * H + 3)) { then(false); return; }
        dx = got.reduce(function (s, m) { return s + m.dx / got.length; }, 0); dy = got.reduce(function (s, m) { return s + m.dy / got.length; }, 0);
        if (Math.abs(dx) * W <= 1.5 && Math.abs(dy) * H <= 1.5) { then(true, false); return; }
        [places, names].concat(tab ? [tab.tiles, tab.tags] : []).forEach(function (o) { Object.keys(o).forEach(function (id) { o[id] = shifted(o[id], dx, dy); }); });
        if (tab) {
          ['box', 'under'].forEach(function (k) { var b = tab[k]; tab[k] = { x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 0.99), w: b.w, h: 1 - clamp(b.y + dy, 0, 0.99) }; });
          tab.heads.forEach(function (h) { h.words.forEach(function (a) { a.x0 += dx; a.x1 += dx; a.y0 += dy; a.y1 += dy; }); });
        }
        then(true, true);
      });
    }
    // Whether home can be trusted to be there by how its names look: in a window, a list's are on plain ground and never
    // move. A camera's picture does, and a tile's name can be over a live one: whether those have gone is for reading them to say.
    function plain() { return !!tab && !opts.camera; }
    function readAll() {
      if (paused) quiet = true;
      if (away) return;   // (once it's back)
      if (busy) { again = true; return; }
      if (!grab()) return;
      var e = eyeOf(full);
      if (by === 'hand') { keep(e); readPlaces(); return; }
      if (plain() && gone(e)) { cover(e, now()); return; }
      begin();
      if (tab) { keep(e); glance(); return; }
      inPlace(full, function (ok) {
        if (!ok) { busy = false; cover(e, now()); return; }
        mark(e);
        keep(e);   // (a ball hit while this one's being read is a change from it)
        readPlaces();
      });
    }
    // ----- a list of balls
    // Another look at the list, its own part of the picture only, and at its numbers' tiles.
    function glance() {
      var W = full.width, H = full.height, k = Math.min(1, FIND_W / Math.max(W, H)), r = rectOf(tab.box, W, H), c = canvas(r.w * k, r.h * k), x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(full, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
      swept = now();
      ask({
        job: 'list', g: grey(x.getImageData(0, 0, c.width, c.height).data), w: c.width, h: c.height, reach: listReach(tall, W * k, H * k), heads: heads({ x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H }, c.width, c.height), flush: !opts.camera, W: W, H: H,
        tiles: ids(tab.tiles).map(function (id) { return { id: id, q: cut(full, tab.tiles[id]), nm: tab.tags[id] ? cut(full, tab.tags[id]) : null }; })
      }, function (out) {
        if (!out.got.list) { busy = false; lost(); return; }
        missed = 0;
        onList(out.got, r, out.up, out.off);
      });
    }
    // Which ball's new, and where its numbers are, to read them properly. got: what a look at the list's part of the
    // picture found (part: where that is); up: what the tiles say; off: the ones that have another number on them just now.
    function onList(got, part, up, off) {
      var rws = got.list.rows, W = full.width, H = full.height, pick, parts = listParts(got, part, W, H), line, n;
      tab.heads = headings(got, part, W, H);
      // (with a name that hadn't been read before, there can be more of it)
      ['box', 'under'].forEach(function (k) { var a = tab[k], b = parts[k], x = Math.min(a.x, b.x); tab[k] = { x: x, y: a.y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: a.h }; });
      tab.order = parts.order;
      // (one that's had another number on it time after time isn't this one's any more: it's looked for again)
      ids(tab.tiles).forEach(function (id) { tab.off[id] = off.indexOf(id) < 0 ? 0 : (tab.off[id] || 0) + 1; if (tab.off[id] > 5) { delete tab.tiles[id]; delete tab.tags[id]; tab.spare = 0; } });
      rws.forEach(function (r) { ids(r.of).forEach(function (id) { var v = r.of[id]; if (v && v.val && v.val.minus && v.p >= SURE) minus(id); }); });
      if (rws.length || Object.keys(up).length) say('read');
      kept.tiled = ids(tab.tiles).length > 1;
      n = !base && flash && !flash.home && !flash.done ? numbers(flash) : {};
      // (a list that was empty, and has more than one on it now. They've been seen to come up since, so it's no list of before: the
      // ones that were played by what came up are the balls it had)
      if (kept.empty && !kept.rows.length && rws.length > 1 && !base && (offs.length || owed.length || Object.keys(n).length)) {
        kept = Object.assign({}, kept, { empty: false, rows: rws.filter(function (r) { return offs.some(function (o) { return alike({ of: o }, r); }); }) });
      }
      pick = whichBall(kept, rws, up, base);
      // what came up over it says which row's the ball, when the list and its tiles can't
      if (pick.go !== 'row' && !pick.base && flash && !flash.done) {
        if (flash.home) n = numbers(flash);
        line = pick.rows.filter(function (r) { var a = agree(n, r.of); return a.same > 1 && !a.not && !hit(r); });
        if (line.length === 1) pick = Object.assign({}, pick, { go: 'row', row: line[0], sure: false, late: false, also: [] });
      }
      // (and one that was up before it, and hadn't been read: the last one that had can be off the list by now)
      if (pick.go === 'row' && !base && owed.length) {
        line = pick.rows.filter(function (r) { return r === pick.row || pick.also.indexOf(r) >= 0 || (!hit(r) && owed.some(function (o) { var a = agree(o, r.of); return a.same > 1 && !a.not; })); });
        pick.also = (pick.rows.indexOf(pick.row) ? line : line.reverse()).filter(function (r) { return r !== pick.row; });
      }
      base = pick.base;
      tab.up = up; tab.pick = pick;
      if ((pick.go === 'row' || pick.go === 'tiles') && !(flashed && (pick.go === 'tiles' || alike({ of: flashed }, pick.row)))) tell('ball');
      if (pick.go === 'row' && !base && !last && tab.sought < 2 && only(tab.named).some(function (id) { return !tab.tiles[id]; })) {
        // the first ball, on a screen that had none: some of its numbers are only on the tiles, so where those are comes
        // first (with a second look for any that didn't turn up at the first)
        tab.sought++;
        nextFind = 0;
        busy = looking = false;
        findTiles(true);
      } else if (pick.go === 'row' && pick.late && tab.tries < 2 && only(ids(tab.tiles)).length) {
        // the tiles can be a moment behind the list
        tab.tries++;
        later(500);
      } else if (pick.go === 'row') {
        // (and any more that came in with it, oldest first)
        line = pick.also.concat([pick.row]);
        (function one() {
          var r = line.shift(), p = placesFrom(onRow(got, r)), at = {};
          tab.pick = Object.assign({}, pick, { row: r, sure: pick.sure && r === pick.row });
          ids(p.places).forEach(function (id) { at[id] = inWhole(p.places[id], part, W, H); });
          units = Object.assign({}, units, p.units);
          // what the list hasn't got, off its tiles
          if (tab.pick.sure) ids(tab.tiles).forEach(function (id) { if (!at[id] && off.indexOf(id) < 0) at[id] = tab.tiles[id]; });
          places = at;
          readPlaces(line.length ? one : null);
        })();
      } else if (pick.go === 'tiles' && tab.tiles.carry) {
        places = Object.assign({}, tab.tiles);
        off.forEach(function (id) { delete places[id]; });
        readPlaces();
      } else if (pick.go && !base && tab.tries < 2) { tab.tries++; later(500); } else {
        // nothing new: what's there was hit before now
        known(pick.go === 'wait');
        if (base && opts.onRead) opts.onRead(null, { first: true, same: false, texts: texts, paused: paused || quiet, unsure: [], clash: null });
        base = false;
        over();
      }
    }
    // Whether a row (or a ball's numbers, as { of }) has been there before, or been played by what came up.
    function hit(r) { return kept.rows.concat(kept.book, offs.map(function (o) { return { of: o }; })).some(function (b) { return alike(b, r); }); }
    // Done with this look. (Something changed meanwhile: another.)
    function over() { busy = false; if (again) { again = false; later(250); } else quiet = false; }
    function later(ms) { busy = false; soon(function () { if (state !== 'look') readAll(); }, ms); }
    // What's on the list now is what the next look at it is set against (looked), and has been hit.
    function known(open) {
      kept = looked(kept, tab.pick, tab.up, open && !base);
      tab.tries = 0;
      owed = [];
      kept.rows.forEach(function (r) {
        var o = {}, q;
        ids(r.of).forEach(function (id) { var v = r.of[id], n = v.dash || v.p < 0.8 ? null : fieldValue(id, v.val, unit(id), minusSeen(id)); if (n != null) o[id] = n; });
        q = Object.keys(o).length > 2 && checkReading(o);
        if (q && !seen.some(function (s) { return sameReading(q, s); })) seen = seen.concat([q]).slice(-80);
      });
    }
    // The tiles that have a row's numbers on them, worked out from the ones that are known: side by side, in the
    // list's own order. One counts once it reads the same as its number on the list.
    function learn(of) {
      var T = tab.tiles, o = tab.order, k = o.filter(function (id) { return T[id]; }), a = k[0], b = k[k.length - 1], me = tab, step, list;
      if (k.length < 2 || tab.learnt > 2) return;
      tab.learnt++;
      step = (T[b].dx - T[a].dx) / (o.indexOf(b) - o.indexOf(a));
      list = o.map(function (id) {
        var x = T[a].dx + step * (o.indexOf(id) - o.indexOf(a)), v = of[id], p = shifted(T[a], x - T[a].dx, 0);
        return T[id] || !FIELD[id] || !v || v.dash || x < 0.02 || x > 0.98 ? null : { id: id, p: p, q: cut(full, p) };
      }).filter(Boolean);
      if (list.length) ask({ job: 'places', list: list.map(function (q) { return { id: q.id, q: q.q }; }), W: full.width, H: full.height, late: true }, function (out) {
        var n = 0;
        if (tab !== me) return;
        out.looks.forEach(function (r, i) { var q = list[i], up = {}; if (r && r.v && near(r.v, of[q.id].val)) { T[q.id] = q.p; up[q.id] = { val: r.v, p: r.p }; kept.up = stillUp(kept.up, up); n++; } });
        if (n && ready()) det.keep(sample(eyeOf()).tiles);
      });
    }
    // ----- the numbers themselves
    // then: there's another ball to read after this one
    function readPlaces(then) {
      var list = ids(), looks = {}, turn = 0, t0 = 0, W = full.width, H = full.height;
      if (!list.length) { busy = quiet = false; return; }
      begin();
      list.forEach(function (id) { looks[id] = []; });
      function take(which, next) {
        var todo = which.map(function (id) { return { id: id, q: cut(full, places[id]) }; });
        t0 = now();
        // (one that isn't clear on the list after two looks: with what its tile says, too)
        if (turn > 2 && tab && tab.pick.sure) which.forEach(function (id) { if (tab.tiles[id] && tab.tiles[id] !== places[id]) todo.push({ id: id, q: cut(full, tab.tiles[id]) }); });
        ask({ job: 'places', list: todo, W: W, H: H }, function (out) {
          out.looks.forEach(function (r, i) { looks[todo[i].id].push(r); texts[todo[i].id] = r ? r.t : ''; });
          next();
        });
      }
      function value(id) {
        var o = settleLooks(looks[id]);
        if (o.v && o.v.minus) minus(id);
        return o.v && o.sure ? fieldValue(id, o.v, unit(id), minusSeen(id)) : null;
      }
      // a camera's picture is never quite still: when the carry and one more are the last shot's, it's only that
      var two = ['carry', 'speed', 'total', 'side', 'sidecarry', 'launch'].filter(function (id) { return places[id] && last && isNum(last[id]); }).slice(0, 2);
      if (opts.camera && two.length === 2 && !base && !tab) {
        take(two, function () {
          if (two.every(function (id) { var v = value(id); return isNum(v) && Math.abs(v - last[id]) < 0.05; })) { over(); return; }
          two.forEach(function (id) { looks[id] = []; });
          turn = 1;
          take(list, next);
        });
      } else { turn = 1; take(list, next); }
      // a second look at them all, from a frame a moment later; then only at what isn't sure yet, and longest at how far
      // left or right it went: nothing else on the screen says that, and what's behind it on a tile can be moving
      function next() {
        var open = turn < 2 ? list : list.filter(function (id) {
          var o = settleLooks(looks[id]), side = id === 'side' || id === 'sidecarry';
          return !o.sure && turn < (id === 'carry' || (side && !o.v) ? 4 : side ? 6 : 3) && (o.v || had[id] || side);
        });
        if (!open.length) { done(); return; }
        soon(function () {
          if (!grab()) { busy = false; return; }
          var e = plain() ? eyeOf(full) : null;
          if (e && gone(e)) { cover(e, now()); return; }   // (from the start, once it's back)
          turn++;
          take(open, next);
        }, Math.max(0, 170 - (now() - t0)));
      }
      function done() {
        var got = {}, raw = {}, unsure = [], blank = [], plus;
        list.forEach(value);   // (a minus by any of them says how this screen writes left, for the others)
        list.forEach(function (id) {
          var o = settleLooks(looks[id]);
          if (o.v) raw[id] = { val: o.v, p: o.p };
          got[id] = value(id);
          if (got[id] != null) return;
          if (o.v) unsure.push(id); else if (had[id]) blank.push(id);
        });
        // (what came up over it is still being read, and can have more to say of this one)
        if (waitsFor(got)) { soon(done, 120); return; }
        if (!base) plus = withMore(got, raw);
        if (plus) { got = plus; unsure = unsure.filter(function (id) { return got[id] == null; }); }
        var rd = checkReading(got), clash = !rd && isNum(got.carry) ? got : null;
        // the shot on the screen when it starts isn't played. When it couldn't read that one, a shot with other
        // numbers than those it could is a new one.
        var first = base && !(rd && stale && !sameReading(bare(rd), bare(stale)));
        if (base && !rd) stale = got;
        // (a row that's just come in on a list is another ball, even one that went as far; but not when it's the one that
        // was played by what came up)
        var came = tab && tab.pick.go === 'row' && tab.pick.fresh.indexOf(tab.pick.row) >= 0, was = !!rd && !!flashed && alike({ of: flashed }, { of: raw });
        var same = !!rd && (was || (!came && (sameShot(rd, last) || (!tab && !!lastOf && alike({ of: lastOf }, { of: raw })))) || seen.some(function (s) { return sameReading(rd, s); }));
        // the numbers can come up one after another: it waits a moment for one the last shot had
        if (rd && !first && !same && blank.length && blanks < 2) { blanks++; later(700); return; }
        // a ball that's only on the tiles so far can be a moment from being on the list, with more to it there; and
        // one it can't read off the list gets another look or two
        if (tab && !first && (rd ? !same && tab.pick.go === 'tiles' : true) && tab.tries < 3) { tab.tries++; later(600); return; }
        blanks = 0;
        if (was) flashed = null;
        if (tab) {
          // (what was read off the tiles is what they said, however it looked at a glance; one that couldn't be read
          // may not be where it was thought to be)
          list.forEach(function (id) {
            var o = places[id] === tab.tiles[id] && settleLooks(looks[id]);
            if (o && o.sure) { tab.up[id] = { val: o.v, p: o.p }; tab.good[id] = true; delete tab.lost[id]; } else if (o && rd) tab.lost[id] = true;
          });
          tab.spare = 0;
          if (!then) { known(!rd && tab.pick.go === 'tiles'); if (rd && tab.pick.sure) learn(tab.pick.row.of); }
          base = false;
        }
        if (rd) {
          base = clashed = false;
          stale = null;
          noCarry = 0;
          rd.left = rd.left.concat(unsure.filter(function (id) { return rd.left.indexOf(id) < 0; }));
          list.forEach(function (id) { if (isNum(got[id])) { had[id] = true; delete places[id].guess; } });
          // the shot on the screen while it's paused is taken as played
          if (first || paused || quiet || !same) { last = rd; lastOf = raw; seen = seen.concat([rd]).slice(-60); }
          if (flash && (first || flash.home || agree(numbers(flash), raw).same > 1)) flash.done = true;
        }
        if (opts.onRead) opts.onRead(rd, { first: first, same: same, texts: texts, paused: paused || quiet, unsure: unsure, clash: clash });
        if (rd && !first && !same && !paused && !quiet && opts.onShot) opts.onShot(rd);
        if (then) { then(); return; }
        if (rd) tell('');
        // no carry where it was, twice: look for it again. One that doesn't go with the other numbers gets that
        // once, in case its place was cut short; after that it's left until something on the screen changes.
        if (!rd && by !== 'hand' && !tab && !(clash && clashed)) {
          if (++noCarry >= 2) { noCarry = 0; clashed = !!clash; nextFind = now() + 600; busy = false; again = false; marks = []; say('look', { again: true }); return; }
          again = true;
        }
        over();
      }
    }
    // Not where they were. One look can catch the screen halfway through changing; twice, and it's gone.
    function lost() {
      if (++missed < 2) { det.reset(); rows.reset(); again = false; soon(function () { if (state !== 'look' && !busy) readAll(); }, 500); return; }
      missed = 0;
      again = false;
      nextFind = 0;
      marks = [];
      say('look');
    }
    // ----- what comes up over it
    // Something's over home: the ball he's just hit, more often than not, big, for a moment or two. Each picture of it that
    // holds still is kept to read, and a few of one that doesn't.
    function cover(e, t) {
      var s = strips(e, { x: 0, y: 0, w: 1, h: 1 }, 16), moved = !away || away.was.some(function (q, i) { return changed(q, s[i]); }), f = flash, pic, room;
      if (!away) {
        away = { at: t, was: s, pic: null, n: 0, calm: 0 };
        // (whatever it was reading there is read again when it's back)
        run++;
        boss.drop();
        if (busy && tab && !base && tab.pick && tab.pick.go === 'row') owed.push(tab.pick.row.of);
        busy = looking = asking = again = false;
        if (f && !f.done && !f.home && f.back && t - f.back > 1500 && !base && !playOff(f, t)) owed.push(numbers(f));
        if (!f || f.done || f.home || (f.back && t - f.back > 1500)) f = flash = flashOf(t);
        f.back = 0;
        // (but for what's left of the one that's only just been played)
        if (!opts.camera && !(flashed && t - flashedAt < 3000)) tell('change');
      }
      // (another, with one ball played off it already: when it goes on moving, there can be a few of these that come to nothing)
      if (!f || (moved && f.done)) { f = flash = flashOf(t); if (++away.n > 3) f.most = 1; }
      away.was = s;
      pic = away.pic;
      room = f.todo.length < 8 && f.pics.length < 40;
      if (moved) {
        if (pic && !pic.sent && f.loose < f.most + (t - f.at) / 2000) { f.loose++; send(pic, false); }
        away.pic = room && f.loose < f.most + (t - f.at) / 2000 ? picture(e) : null;
        away.calm = 0;
      } else if (!away.calm++) {
        if (!away.pic && room) away.pic = picture(e);
        if (away.pic && !away.pic.sent) send(away.pic, true);
      }
      // a page that stays there with its numbers on is the one to read now; and one with none isn't one it can
      pic = f.top;
      if (t - away.at > STAYS && pic && (enough(pic.out.got) || expecting(pic.out.got)) && !pic.out.sums && (pic.again || (!moved && pic.q === away.pic))) { f.done = true; homeIs(pic.out, pic.q); return; }
      if (t - away.at > BLANK && state !== 'look' && (f.not || !f.pics.some(function (p) { return Object.keys(p.of).length; }))) { tell(''); say('look'); }
      alone(t);
    }
    // todo: pictures to be read; pics: what the ones that have been said; news: when the last one with anything new in it was
    // taken, seen: when the last one that's been read was; back: when home was to be seen again; not: it's no ball; most, loose: how
    // many that don't hold still are kept to start with (and then one every two seconds), and how many have been
    function flashOf(t) { return { at: t, most: 3, loose: 0, pics: [], todo: [], on: false, back: 0, news: t, seen: t, top: null, home: false, not: false, done: false, quiet: paused }; }
    function send(q, still) { q.sent = true; q.still = still; flash.todo.push(q); pump(); }
    // Reads the pictures it's kept, one after another.
    function pump() {
      var f = flash, q = f && !f.on && f.todo.shift(), me = gen;
      if (!q) return;
      f.on = true;
      boss.ask({ job: 'flash', g: q.g, w: q.w, h: q.h, heads: [], flush: !opts.camera, late: true, keep: true }, function (out, bad) {
        var k, l = out && out.got.list;
        f.on = false;
        if (me !== gen || held) return;
        if (bad) { fail(bad); pump(); return; }
        // (where its carry is, or its list: in the same spot twice, it's one page, however much is moving round it)
        k = q.home ? '' : l ? 'list ' + Math.round(40 * l.names[0].y0 / out.got.H) : out.set.places.carry ? Math.round(40 * out.set.places.carry.dx) + ' ' + Math.round(40 * out.set.places.carry.dy) : '';
        if (!q.home) f.top = { out: out, q: q, k: k, again: !!k && !!f.top && f.top.k === k };
        // home itself, somewhere else: the iPad's been turned, the list slid across, or the camera knocked
        if (away && !q.home && (q.still || f.top.again) && (l ? !!out.got.labels.carry : opts.camera && !tab && moving(out))) { f.done = true; homeIs(out, q); return; }
        heard(f, q, out);
        if (flash === f) pump();
      });
    }
    // Whether it's the same page of numbers, for a camera: most of the same names, about the size they were.
    function moving(out) {
      var was = Object.keys(names), is = out.set.names, l = was.filter(function (id) { return is[id] && is[id].dh < 1.4 * names[id].dh && is[id].dh > 0.7 * names[id].dh; });
      return was.length > 1 && l.length >= 0.7 * was.length;
    }
    // What one of them said.
    function heard(f, q, out) {
      var p = { home: !!q.home, still: q.still, of: {}, units: out.units }, was = numbers(f), is, n;
      Object.keys(out.looks).forEach(function (id) { var r = out.looks[id]; if (r && r.v) p.of[id] = { val: r.v, p: r.p }; });
      n = Object.keys(p.of).length;
      // (an average of the lot, or how the session went, is no ball)
      if (!q.home && out.sums) f.not = true;
      f.pics.push(p);
      f.seen = q.at;
      // (the last one's numbers, still up: he's been told of that one)
      if (!q.home && n && !f.not) { if (!(lastOf && alike(p, { of: lastOf }))) tell('ball'); } else if (!q.home && q.still && !f.pics.some(function (x) { return Object.keys(x.of).length; })) tell('');
      is = numbers(f);
      if (Object.keys(is).some(function (id) { return !was[id] || !near(was[id].val, is[id].val); })) f.news = q.at;
      // (too late for the one that's been played: but now it's known that there's more to see)
      if (q.home && lastOf && f.done) worth(numbers(f, lastOf));
    }
    // The numbers that came up, the ones it's sure of: for each, the last thing it said, for as long as it went on saying it
    // (they can count up to what they are). of: a ball's. What was up on home's own page has to be that one's to count.
    function numbers(f, of) {
      var all = {}, out = {};
      f.pics.forEach(function (p) {
        var a = p.home ? agree(p.of, of || {}) : null;
        if (a && (!a.same || a.not)) return;
        Object.keys(p.of).forEach(function (id) { if (p.of[id].p > 0.5) (all[id] = all[id] || []).push({ v: p.of[id].val, p: p.of[id].p, still: p.still, unit: p.units[id] }); });
      });
      Object.keys(all).forEach(function (id) {
        var l = all[id], i = l.length, end = l[i - 1], o;
        while (i > 0 && near(l[i - 1].v, end.v) && l[i - 1].v.dir === end.v.dir) i--;
        o = settleLooks(l.slice(i));
        if (o.sure && (l.length - i > 1 || end.still)) out[id] = { val: o.v, p: o.p, unit: end.unit };
      });
      return out;
    }
    function inGame(n) {
      var out = {};
      Object.keys(n).forEach(function (id) { if (n[id].val.minus) minus(id); });
      Object.keys(n).forEach(function (id) { var v = fieldValue(id, n[id].val, unitOf(id, own[id] || units[id] || n[id].unit), minusSeen(id)); if (v != null) out[id] = v; });
      return out;
    }
    // Whether to give it a moment more before a ball's played, for what else came up with it: got, its numbers so far. Not when
    // all that's been read of what came up is on home too.
    function waitsFor(got) {
      var f = flash, t = now();
      if (!f || f.done || base || !(f.on || f.todo.length)) return false;
      if (f.home) return more.worth && t - f.at < 2500;
      return t - f.back < 1500 && (!f.pics.length || f.pics.some(function (p) { return Object.keys(p.of).some(function (id) { return got[id] == null; }); }));
    }
    // A ball's numbers with the ones home hasn't got, or couldn't read, off what came up with it: null when there are none, or when
    // what came up was another ball's.
    function withMore(got, raw) {
      var n = flash && !flash.done ? numbers(flash, raw) : {}, a = agree(n, raw), v = inGame(n), out = Object.assign({}, got), add = Object.keys(v).filter(function (id) { return got[id] == null; });
      if (!a.same || a.same <= 2 * a.not || !add.length) return null;
      add.forEach(function (id) { out[id] = v[id]; });
      worth(n);
      return checkReading(out) ? out : null;
    }
    // Whether the rest of the screen had numbers that are nowhere else, as a ball came in on the list: then the next one
    // waits a moment for them.
    function worth(n) { if (tab && flash.home && Object.keys(n).some(function (id) { return tab.order.indexOf(id) < 0 && !tab.tiles[id]; })) { more.worth = true; more.tries = 0; } }
    // The ball off what came up, by itself: it's sure of it, nothing more has come up for a moment, and home hasn't got it yet.
    function alone(t) {
      var f = flash;
      if (!f || f.done || f.not || f.home || busy || base || (f.on || f.todo.length ? f.seen : t) - f.news < ALL_UP || (!away && (!f.back || t - f.back < OWN))) return;
      if (!playOff(f, t) && !away) f.done = true;
    }
    // (false when it isn't sure enough)
    function playOff(f, t) {
      var n = numbers(f), rd = !f.not && n.carry && Object.keys(n).length > 2 ? checkReading(inGame(n)) : null;
      if (!rd) return false;
      f.done = true;
      // (one it's had: he's looking at it again)
      if (hit({ of: n }) || (lastOf && alike({ of: lastOf }, { of: n })) || seen.some(function (s) { return sameReading(rd, s); })) { tell(''); return true; }
      last = rd; lastOf = flashed = n; flashedAt = t;
      offs = offs.concat([n]).slice(-8);
      seen = seen.concat([rd]).slice(-60);
      if (opts.onRead) opts.onRead(rd, { first: false, same: false, texts: texts, paused: paused || f.quiet, unsure: [], clash: null });
      if (!paused && !f.quiet && opts.onShot) opts.onShot(rd);
      tell('');
      return true;
    }
    // ----- four times a second
    function tick() {
      var t = now(), e;
      if (!ready() || held) return;
      boss.check(t);
      // (whatever went wrong, it never waits for good)
      if (busy && t - since > 25000) { run++; busy = looking = asking = again = false; }
      if (by !== 'hand' && !marks.length) { if (!busy) look(); return; }
      if (!tab && !ids().length) return;
      e = eyeOf();
      stopped(e, t);
      if (by === 'hand' || !gone(e)) { atHome(e, t); return; }
      if (plain()) { cover(e, t); return; }
      if (asking) return;
      asking = true;
      inPlace(video, function (ok, moved) {
        asking = false;
        if (!ok) { cover(e, t); return; }
        mark(e);
        if (moved) { det.reset(); rows.reset(); }
        if (moved && !away && !busy) readAll(); else atHome(e, t);
      });
    }
    // Home's there to be seen: has anything on it changed?
    function atHome(e, t) {
      var s, a, b, q, f = flash;
      if (away) {
        // what was over it has gone, and the ball's on it, or will be in a moment
        away = null;
        if (f) f.back = t;
        if (state === 'look') say(tab && kept.empty && !kept.rows.length ? 'wait' : 'read');
        checked = t;
        readAll();
        return;
      }
      // (the club on its badge is wanted before the first ball is, and that takes two looks)
      if (busy) { if (told === null && t > nextBadge) badge(); return; }
      if (state === 'look') say('read');
      s = sample(e); a = rows.feed(s.list, t); b = det.feed(s.tiles, t);
      if (a || b) {
        checked = t; clashed = false;
        if (paused) quiet = true;
        // (some apps put more up on the rest of the screen for a moment, as a ball comes in on the list)
        if (a && !opts.camera && !base && (more.worth || more.tries < 4) && (!f || f.done) && (q = picture(e))) {
          more.tries++;
          if (more.tries > 4) more.worth = false;
          flash = flashOf(t);
          flash.home = q.home = true;
          send(q, true);
        }
        // Another club picked can change the list to that club's balls, and none of those has only just been hit: nobody
        // picks one and hits it in the same breath. So what comes up with it only sets what's on the screen.
        begin();
        badge(function () { if (now() - picked < 2500) base = true; busy = false; readAll(); });
        return;
      }
      if (t > nextBadge) badge();
      // (but not for the one that's been played by what came up)
      if (!opts.camera && !base && !(flashed && t - flashedAt < 6000) && (tab ? rows.waiting() : det.waiting() && det.share() > 0.5)) tell('change');
      if (tab && !det.waiting() && !rows.waiting() && t - checked > 700 && t > nextFind && !looking) {
        if (state === 'wait') { look(); return; }
        if (kept.rows.length && (ids(tab.tiles).length < 2 || only(tab.named).some(function (id) { return !tab.tiles[id] || tab.lost[id]; })) && tab.spare < 2 && spent < 12) { tab.spare++; spent++; findTiles(); }
      }
      // whatever it hadn't noticed on the list, it sees all the same
      if (tab && state === 'read' && t - swept > (opts.camera ? 2 : 1) * SWEEP && !rows.waiting()) { readAll(); return; }
      // a camera can be knocked with nothing on the screen changing
      if (opts.camera && by !== 'hand' && !det.waiting() && t - checked > 2500 && !asking) {
        checked = t; asking = true;
        inPlace(video, function (ok, moved) { asking = false; if (!ok) { cover(e, t); return; } mark(e); if (moved) { det.reset(); rows.reset(); readAll(); } });
      }
      alone(t);
      if (f && !f.done && t - (f.home ? f.at : f.back) > 6000) f.done = true;
      // nothing came of it
      if (sign && !busy && !rows.waiting() && !det.waiting() && (!f || f.done || f.home || t - f.back > OWN + 800)) tell('');
    }
    function fresh() {
      gen++; run++;
      boss.drop(true);
      busy = looking = asking = again = clashed = quiet = false;
      stale = away = flash = flashed = null;
      owed = []; offs = [];
      missed = blanks = noCarry = 0;
      nextFind = 0;
      det.reset(); rows.reset();
      tell('');
    }
    // a reading without its carry
    function bare(r) { return Object.assign({}, r, { carry: 0 }); }
    return {
      // start with the stream: the shared window, or the camera
      start: function (s) {
        stream = s;
        pulse = { sum: 0, at: now(), n: 0, was: 0, still: false };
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
        boss.stop();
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
        places = {}; names = {}; units = {}; had = {}; own = u || {}; last = lastOf = null; seen = []; base = true; tab = null; kept = unseen(); marks = [];
        if (by) { Object.keys(b).forEach(function (id) { if (FIELD[id] && okBox(b[id])) places[id] = { x: b[id].x, y: b[id].y, w: b[id].w, h: b[id].h }; }); state = 'read'; if (opts.onState) opts.onState('read'); setTimeout(function () { if (!busy && !held && state === 'read') readAll(); }, 0); } else { state = 'look'; if (opts.onState) opts.onState('look'); }
      },
      byHand: function () { return by === 'hand'; },
      // the units he's picked himself, in place of what the screen seemed to say
      setUnits: function (u) { own = u || {}; },
      unit: unit,
      // what it's reading: the numbers it found, in order
      found: function () { return tab ? FIELDS.map(function (f) { return f.id; }).filter(function (id) { return places[id] || tab.tiles[id] || tab.order.indexOf(id) >= 0 || tab.named.indexOf(id) >= 0; }) : ids(); },
      // what's in each of the places now, as text (for showing him what it read)
      texts: function () { return texts; },
      // the names are too small in the picture to be sure of every number
      small: function () { return tall > 0 && tall < SMALL; },
      // the next reading only sets what's on the screen now: it isn't played
      rebase: function () { base = true; flash = null; det.reset(); rows.reset(); if (state === 'look' || (state === 'wait' && !tab)) return; if (!busy && !held && ready()) readAll(); else again = true; },
      // (going on again, it looks there and then: a ball that came up a moment ago was hit while it was paused)
      pause: function (on) { if (paused && !on) tick(); if (paused && (det.waiting() || rows.waiting())) quiet = true; paused = !!on; },
      // no reading while the page is somewhere else, or boxes are being marked
      hold: function (on) { held = !!on; fresh(); },
      paused: function () { return paused; },
      // whether its picture has stopped (onStill)
      stopped: function () { return pulse.still; },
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
        if (state !== 'read' || away) return;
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
    nameOf: nameOf, piecesOf: piecesOf, findNames: findNames, findNumbers: findNumbers, pair: pair, unitsFor: unitsFor, listOf: listOf, onTiles: onTiles, onRow: onRow, near: near, lineUp: lineUp, cameIn: cameIn, averageAt: averageAt, turned: turned, whichBall: whichBall, looked: looked, unseen: unseen, lightOf: lightOf, strokesOf: strokesOf, paper: paper, finder: finder, find: find, layOut: layOut,
    placeOf: placeOf, roomy: roomy, placesFrom: placesFrom, listParts: listParts, inWhole: inWhole, headings: headings, remembered: remembered, listReach: listReach, shifted: shifted, readPlace: readPlace, nameAt: nameAt, readName: readName, rectOf: rectOf, settleLooks: settleLooks, enough: enough, expecting: expecting, cut: cut,
    boxFrom: boxFrom, okBox: okBox, BADGE: BADGE, discsIn: discsIn, clubOn: clubOn, badgeIn: badgeIn, likeness: likeness, sized: sized, cutOf: cutOf, namesAt: namesAt, another: another, JOBS: JOBS, desk: desk, work: work, reader: reader
  };
});
