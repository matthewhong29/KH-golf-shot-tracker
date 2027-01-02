/*
 * What the wind does to a club: how much carry and roll it costs or adds, and how far it
 * pushes the ball sideways. Used by the Rounds tab's Yardages page, and with the hills by the
 * pages of a round's holes: "148 yds, plays 157" (playing).
 *
 * Nothing at the range measures wind, so these are worked out, not measured. The ball is flown
 * by its physics (gravity, drag, and the lift its backspin gives it) through still air first,
 * matched to what the club really does on the range screen, then again through the wind.
 *
 *   - DRAG and LIFT are fitted to TrackMan's tour averages (10 clubs from an 86 mph wedge to a
 *     167 mph drive, whose spin is known): it carries them to within 4 yds, and gives a tour
 *     7 iron -17 yds into a 10 mph wind and +13 with it, the published test numbers.
 *   - Range screens don't show spin, so match() finds the spin (and how draggy the ball is:
 *     range balls are a bit more so) that give the club's own height and carry.
 *   - ROLL is fitted to real Toptracer shots: a ball landing flatter and faster
 *     runs farther.
 *
 * Plain numbers in and out, no DOM: tests/wind.test.js loads it in node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./flight.js'));
  else root.GolfWind = factory(root.GolfFlight);
})(typeof self !== 'undefined' ? self : this, function (FL) {
  'use strict';

  var MPH = 0.44704, YD = 0.9144, FT = 0.3048, RPM = Math.PI / 30, DEG = Math.PI / 180;
  // The ball (the rules' weight and size), gravity, and the air by the sea at about 60°F.
  var MASS = 0.04593, RADIUS = 0.021335, AREA = Math.PI * RADIUS * RADIUS, G = 9.81, AIR = 1.2;
  // Drag and lift against the spin ratio (how fast the surface turns over how fast it flies):
  // drag = 0.193 + 0.388 s, lift = 0.526 s^0.51.
  var DRAG0 = 0.193, DRAG1 = 0.388, LIFT0 = 0.526, LIFT1 = 0.51;
  var STEP = 0.02, LONGEST = 15;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // Flies a ball until it's back at the height it left from, or down to ground that's `rise` ft above
  // that (- below it). Ground higher than it climbs stops it at its highest.
  //   f: { ball (mph), launch (deg), spin (rpm), drag (1 is a new ball), tilt (deg, + leaning right: how far over its
  //        spin's axis is, which is what curves a ball. Left out, it's level) }
  //   wind: { along (mph, + behind him, - into him), across (mph, + pushing it right),
  //           air (how thick the air is, 1 by the sea) }, each 0, 0 and 1 when left out
  // → { carry (yds), side (yds, + right), apex (ft), land (deg), speed (mph, as it lands), time (s) }
  function fly(f, wind, rise) {
    var w = wind || {}, level = (rise || 0) * FT, a = f.launch * DEG, vx = f.ball * MPH * Math.cos(a), vy = f.ball * MPH * Math.sin(a), vz = 0, x = 0, y = 0, z = 0, t = 0, top = 0;
    var wx = (w.along || 0) * MPH, wz = (w.across || 0) * MPH, turn = f.spin * RPM * RADIUS, k = 0.5 * AIR * (w.air || 1) * AREA / MASS, more = f.drag || 1, up = Math.cos((f.tilt || 0) * DEG), over = Math.sin((f.tilt || 0) * DEG);
    // The air pushes on the ball by how fast it moves through the air, not over the ground:
    // that's all a wind does.
    function push(ux, uy, uz) {
      var rx = ux - wx, rz = uz - wz, v = Math.sqrt(rx * rx + uy * uy + rz * rz) || 1e-6, s = turn / v;
      var d = k * v * (DRAG0 + DRAG1 * s) * more, l = k * v * LIFT0 * Math.pow(s, LIFT1);
      return [-d * rx - l * (up * uy + over * rz), -d * uy + l * up * rx - G, -d * rz + l * over * rx];
    }
    while (t < LONGEST) {
      var p = push(vx, vy, vz), h = STEP / 2, mx = vx + p[0] * h, my = vy + p[1] * h, mz = vz + p[2] * h, q = push(mx, my, mz);
      var x0 = x, y0 = y, z0 = z, ux = vx, uy = vy, uz = vz;
      x += mx * STEP; y += my * STEP; z += mz * STEP;
      vx += q[0] * STEP; vy += q[1] * STEP; vz += q[2] * STEP;
      t += STEP;
      if (y > top) top = y;
      if (y <= level && vy < 0) {
        // back to the moment it landed, part of the way through this step
        var part = y0 > y ? clamp((y0 - level) / (y0 - y), 0, 1) : 0;
        x = x0 + (x - x0) * part; z = z0 + (z - z0) * part;
        vx = ux + (vx - ux) * part; vy = uy + (vy - uy) * part; vz = uz + (vz - uz) * part;
        t -= STEP * (1 - part);
        break;
      }
    }
    var flat = Math.sqrt(vx * vx + vz * vz);
    return { carry: x / YD, side: z / YD, apex: top / FT, land: Math.atan2(-vy, flat) / DEG, speed: Math.sqrt(flat * flat + vy * vy) / MPH, time: t };
  }

  // The launch (deg) and spin (rpm) a club usually has, for one the range screen hasn't shown (a
  // yardage chart gives only carry, total and ball speed). About a tour player's.
  var USUAL = {
    Driver: [13, 2650], w: [11.5, 3600], hy: [13, 4500], '3i': [13, 4600], '4i': [14, 4800], '5i': [15, 5100], '6i': [17, 5900], '7i': [19, 6700], '8i': [21, 7500], '9i': [24, 7700],
    PW: [26, 8400], GW: [28, 8700], AW: [28, 8700], SW: [31, 9000], LW: [34, 9200]
  };
  function kindOf(club) {
    var c = String(club || ''), d = /^(\d{2})°$/.exec(c);
    return d ? (d[1] < 49 ? 'PW' : d[1] < 54 ? 'GW' : d[1] < 58 ? 'SW' : 'LW') : /w$/.test(c) ? 'w' : /hy$/.test(c) ? 'hy' : /^[12]i$/.test(c) ? '3i' : c;
  }
  function usual(club) { return USUAL[kindOf(club)] || USUAL['7i']; }
  // The spin of an iron or a wedge that left at `ball` mph: a slower swing spins it less, about in proportion on the real
  // shots in the tests (with the woods, the hybrids and the driver it makes no odds). TOUR_BALL is how fast a tour player's
  // leaves, which USUAL's spin goes with: TrackMan's averages down to the pitching wedge, and carried on from there.
  var TOUR_BALL = { '3i': 142, '4i': 137, '5i': 132, '6i': 127, '7i': 120, '8i': 115, '9i': 109, PW: 102, GW: 97, AW: 97, SW: 90, LW: 84 };
  function spinAt(club, ball) { var t = TOUR_BALL[kindOf(club)], s = usual(club)[1]; return t && ball > 0 ? s * clamp(ball / t, 0.3, 1.2) : s; }

  // The flight that does what the club does in still air.
  //   n: { club, carry (yds), ball (mph), launch (deg), apex (ft), spin (rpm) }, null for any the screen didn't show
  // → { ball, launch, spin, drag }, or null without a carry. With the first four numbers it finds the spin
  // and the drag that give his own height and carry. Without the height, or with the spin measured, that spin (or
  // the club's usual one at that speed: spinAt) and the drag that gives the carry; without the ball speed too, the ball speed that does.
  var SPIN = [150, 14000], DRAG = [0.4, 2.6];
  function match(n) {
    if (!n || !isNum(n.carry) || n.carry <= 0) return null;
    var u = usual(n.club), launch = isNum(n.launch) && n.launch > 0 && n.launch < 70 ? n.launch : u[0], ball = isNum(n.ball) && n.ball > 0 ? n.ball : null, spun = isNum(n.spin) && n.spin > 0, spin = spun ? n.spin : spinAt(n.club, ball);
    if (ball && !spun && isNum(n.launch) && isNum(n.apex) && n.apex > 0) {
      var both = matchBoth(ball, launch, n.apex, n.carry);
      if (both) return both;
    }
    if (ball) {
      var drag = between(function (d) { return -fly({ ball: ball, launch: launch, spin: spin, drag: d }).carry; }, -n.carry, DRAG[0], DRAG[1]);
      if (drag !== null) return { ball: ball, launch: launch, spin: spin, drag: drag };
    }
    function at(b) { return { ball: b, launch: launch, spin: spun ? spin : spinAt(n.club, b), drag: 1 }; }
    var speed = between(function (b) { return fly(at(b)).carry; }, n.carry, 10, 230);
    return speed === null ? null : at(speed);
  }
  // Where a rising f reaches want, between a and b, or null when it never does.
  function between(f, want, a, b) {
    if (f(a) > want || f(b) < want) return null;
    for (var i = 0; i < 18; i++) { var m = (a + b) / 2; if (f(m) < want) a = m; else b = m; }
    return (a + b) / 2;
  }
  // The spin and the drag that give both his height and his carry (Newton's method: try, see how
  // far out each is, step toward it), or null when no believable pair does.
  function matchBoth(ball, launch, apex, carry) {
    var s = Math.log(4500), d = 1.1, best = null, LO = Math.log(SPIN[0]), HI = Math.log(SPIN[1]);
    function off(s, d) { var z = fly({ ball: ball, launch: launch, spin: Math.exp(s), drag: d }); return [z.carry - carry, z.apex - apex]; }
    for (var i = 0; i < 14; i++) {
      var a = off(s, d), e = Math.abs(a[0]) + Math.abs(a[1]);
      if (!best || e < best.e) best = { e: e, s: s, d: d };
      if (e < 0.1) break;
      var hs = 0.05, hd = 0.03, b = off(s + hs, d), c = off(s, d + hd);
      var p = (b[0] - a[0]) / hs, q = (c[0] - a[0]) / hd, r = (b[1] - a[1]) / hs, t = (c[1] - a[1]) / hd, det = p * t - q * r;
      if (Math.abs(det) < 1e-6) break;
      s = clamp(s + clamp((q * a[1] - t * a[0]) / det, -0.6, 0.6), LO, HI);
      d = clamp(d + clamp((r * a[0] - p * a[1]) / det, -0.3, 0.3), DRAG[0], DRAG[1]);
    }
    return best.e < 2 ? { ball: ball, launch: launch, spin: Math.exp(best.s), drag: best.d } : null;
  }

  // How far a shot curves (yds at its carry, + right) with its spin's axis tilted that much (deg, + right): n as match has it.
  function bend(n, tilt) {
    var f = isNum(tilt) ? match(n) : null, z = f && fly({ ball: f.ball, launch: f.launch, spin: f.spin, drag: f.drag, tilt: tilt });
    return z && z.carry > 1 ? z.side / z.carry * n.carry : 0;
  }

  // How far a ball runs on after it lands (yds), from how fast (mph) and how steeply (deg) it comes down.
  var rolls = FL.rolls;

  // What a wind does to a flight, against the same ball in still air:
  // { carry, roll (yds more or less), side (yds it's pushed), still, blown (the two flights) }.
  function effect(flight, wind) {
    var w = wind || {}, still = fly(flight, { air: w.air }), blown = fly(flight, w);
    return { carry: blown.carry - still.carry, roll: rolls(blown.speed, blown.land) - rolls(still.speed, still.land), side: blown.side, still: still, blown: blown };
  }

  // The wind he picked, as numbers: dir is 'into', 'behind' or 'across' (anything else is calm).
  function windOf(dir, mph, air) {
    var v = isNum(mph) && mph > 0 ? mph : 0;
    return { along: dir === 'into' ? -v : dir === 'behind' ? v : 0, across: dir === 'across' ? v : 0, air: isNum(air) && air > 0 ? air : 1 };
  }
  // How thick the air is at a height (ft) against the sea's: about 83% at 6,250 ft.
  function thinAt(ft) { return Math.exp(-(isNum(ft) && ft > 0 ? ft : 0) / 33000); }

  // A club in a wind, in whole yards that add up: { carry, roll, total, dCarry, dRoll, dTotal, side }.
  //   club: { carry, roll (null when the screen didn't show it), flight (match's) }
  //   more: how much farther everything goes here than at the range (thin air), 1 by the sea
  function play(club, wind, more) {
    var m = isNum(more) && more > 0 ? more : 1, carry = Math.round(club.carry * m), roll = isNum(club.roll) ? Math.max(0, Math.round(club.roll)) : null;
    var e = club.flight && wind && (wind.along || wind.across) ? effect(club.flight, wind) : null;
    var c = e ? Math.max(0, Math.round(club.carry * m + e.carry)) : carry, r = roll === null ? null : e ? Math.max(0, Math.round(club.roll + e.roll)) : roll;
    return {
      carry: c, roll: r, total: r === null ? null : c + r,
      dCarry: c - carry, dRoll: r === null ? null : r - roll, dTotal: r === null ? null : c + r - carry - roll,
      side: e ? Math.round(Math.abs(e.side)) : 0
    };
  }

  // ----- A shot on a real hole -----
  // The wind against the way he's hitting, both in degrees clockwise from north (from: where it's coming from): how much
  // of it is along the shot and how much across it, as fly has them.
  function blowing(from, heading, mph) {
    var a = (from - heading) * DEG;
    return { along: -mph * Math.cos(a), across: -mph * Math.sin(a) };
  }
  // The same for words: way is 'into', 'behind' or 'across', and off the side it comes from ('left' or 'right') when it isn't
  // straight up or down the shot.
  function wayOf(from, heading) {
    var r = ((from - heading) % 360 + 540) % 360 - 180, a = Math.abs(r);
    return { way: a < 67.5 ? 'into' : a > 112.5 ? 'behind' : 'across', off: a < 22.5 || a > 157.5 ? '' : r < 0 ? 'left' : 'right' };
  }

  // A golfer with no clubs of his own here yet: about an average man's carries, with each club's usual flight. Only for what a
  // hill or a wind does to a shot of that length, never shown.
  var MIDDLING = null;
  function middling() {
    if (!MIDDLING) MIDDLING = [['LW', 60], ['SW', 75], ['PW', 102], ['9i', 114], ['8i', 126], ['7i', 138], ['6i', 148], ['5hy', 164], ['5w', 178], ['3w', 190], ['Driver', 210]].map(function (c) { return { carry: c[1], flight: match({ club: c[0], carry: c[1] }) }; });
    return MIDDLING;
  }

  // How far a shot plays: what he'd have to carry at the range (level ground, no wind, by the sea) to carry it here.
  // Each of his clubs is flown again from where he stands to ground as high as the green's, through the wind and the air
  // there, and what that takes from the ones that go about as far as the shot (or gives them) is what it plays longer or shorter.
  // A club that doesn't fly that high has little to say, or nothing, unless none of them do.
  //   clubs: [{ carry, flight }], as play has them (none: an average golfer's)
  //   h: { up (ft the green's above him, - below), along, across (mph), air (1 by the sea), more (how much farther it all goes there) }
  // → a function: of a shot's yards, { yds, hill, wind, air, side }. hill, wind and air are each one's part of the
  //   difference, in yds, and side is how far the wind pushes it (yds, + right).
  // A wind behind him never makes it play longer, nor one into him shorter. The sums can say so for a low shot up a steep hill (a
  // wind behind keeps it lower still, so it meets the hill sooner), by a few yards nobody should pick a club on.
  var ABOUT = 14;                        // clubs within about this many yards of the shot say most about it
  var CLEAR = 15;                        // and a club that flies at least this many ft above the green is one he could hit there
  var ACROSS = Math.tan(22.5 * DEG);     // a wind nearer square than this is across, as wayOf says it
  function playing(clubs, h) {
    var m = isNum(h.more) && h.more > 0 ? h.more : 1, up = isNum(h.up) ? h.up : 0, still = { air: h.air }, windy = !!(h.along || h.across), lo = Infinity, hi = 0;
    var helps = !windy || Math.abs(h.along || 0) < ACROSS * Math.abs(h.across || 0) ? 0 : h.along > 0 ? 1 : -1;
    var own = (clubs || []).filter(function (c) { return c && c.flight && c.carry > 0; });
    var list = (own.length ? own : middling()).map(function (c) {
      var base = fly(c.flight, still), hill = up ? fly(c.flight, still, up) : base, all = windy ? fly(c.flight, h, up) : hill, far = helps ? helps * Math.max(helps * all.carry, helps * hill.carry) : all.carry;
      var x = { can: clamp((base.apex - up) / CLEAR, 0, 1), need: c.carry, hill: c.carry * m + hill.carry - base.carry, all: c.carry * m + far - base.carry, side: all.side };
      return x;
    });
    list = list.some(function (c) { return c.can; }) ? list.filter(function (c) { return c.can; }) : list.map(function (c) { c.can = 1; return c; });
    list.forEach(function (c) { lo = Math.min(lo, c.all); hi = Math.max(hi, c.all); });
    // what f says for the clubs whose carry in column k is about d yds, the nearest counting most
    function about(d, k, f) {
      var near = Infinity, s = 0, t = 0;
      list.forEach(function (c) { near = Math.min(near, Math.abs(c[k] - d)); });
      list.forEach(function (c) { var q = Math.abs(c[k] - d), w = c.can * Math.exp((near * near - q * q) / (ABOUT * ABOUT)); s += w * f(c); t += w; });
      return s / t;
    }
    return function (d) {
      var hill = up ? about(d, 'hill', function (c) { return c.need - c.hill / m; }) : 0;
      // past his longest club, or inside his shortest, the wind has that much more or less time to work
      var reach = d > hi ? d / hi : d < lo ? d / lo : 1;
      var wind = windy ? (about(d, 'all', function (c) { return c.need - c.all / m; }) - hill) * reach : 0;
      if (helps * wind > 0) wind = 0;
      return { yds: d / m + hill + wind, hill: hill, wind: wind, air: d / m - d, side: windy ? about(d, 'all', function (c) { return c.side; }) * reach : 0 };
    };
  }

  return { fly: fly, usual: usual, match: match, bend: bend, rolls: rolls, effect: effect, windOf: windOf, thinAt: thinAt, play: play,
    blowing: blowing, wayOf: wayOf, middling: middling, playing: playing };
});
