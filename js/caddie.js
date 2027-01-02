// GolfCaddie: a game plan for a real round (Rounds, "Game plan"): which club off each tee is likely to cost
// the fewest strokes, and where to aim it. Every hole of a mapped course is played over and over with his own
// shots: each club he could hit off the tee, at each of a row of aims, with every shot he's hit with it (the
// mis-hits too), over the course's real ground, trees, sand and water. Where each one stops is worth the strokes
// he'd need from there, worked out the same way with his own clubs, shot after shot, down to the green.
//
// It isn't the Game tab, which never says what to aim at: this is for the real course, before a round.
//
//   - His clubs' distances are the ones the site plays (GolfGame.playPools). How they spread is from his own
//     shots; a club with only a few borrows the rest from his others, and somebody with none on record has an
//     ordinary golfer's. A club's shots are laid round where he aims: which way it usually misses is on Stats,
//     and the range's line may not be the one he was aiming at.
//   - The short game and the putting aren't on record for anybody, so they're an ordinary golfer's (SHORT). They
//     count the same whichever club he hits, so they hardly touch which one is best (the tests check).
//   - There's no luck in it: the same shots on the same hole always say the same.
//
// Needs js/core.js, js/flight.js and js/game.js. No DOM, so the node tests load it. The page's part is "Rounds:
// the game plan" in js/app.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./flight.js'), require('./game.js'));
  else root.GolfCaddie = factory(root.GolfCore, root.GolfFlight, root.GolfGame);
})(typeof self !== 'undefined' ? self : this, function (C, FL, GM) {
  'use strict';
  var RAD = Math.PI / 180;
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function sum(list, f) { return list.reduce(function (t, x) { return t + f(x); }, 0); }

  // What a ball can lie on, as numbers.
  var FAIR = 0, ROUGH = 1, SAND = 2, TREES = 3, GREEN = 4, WATER = 5, OB = 6;
  var CODE = { tee: 0, fairway: 0, fringe: 0, rough: 1, bunker: 2, trees: 3, green: 4, water: 5, penalty: 5, ob: 6 };
  var LIES = ['fairway', 'rough', 'bunker', 'trees'];   // the ones he can play from, by the game's names

  // What's assumed, all in one place, so that the tests can change it and see how little the plan does.
  var ASSUME = {
    // An ordinary golfer's spread, for somebody with nothing on record: degrees off line (one standard deviation: half his
    // drives finish within 20 yds of the middle, as the R&A measured club golfers'), the share of a shot's length, and mis-hits.
    off: 6.5, len: 0.08, mis: 0.12,
    // Strokes left within `near` yds of the middle of the green: base + per yd, and what each lie adds (fairway, rough, sand,
    // trees). Shot Scope's golfers of a 20 to 25 handicap: down in two from inside 25 yds 35 to 41% of the time, 9 to 14% from
    // 25 to 50, and about 3 strokes in all from inside 50.
    near: 50, base: 2.5, per: 0.0165, add: [-0.08, 0.05, 0.55, 0.45],
    // What a lie costs from farther out, on top of the distance and the spread it takes (GolfGame.LIE): sand and trees more
    // than the game's own numbers do. They're set so that it all comes to about 0.1 of a stroke for the rough and half a one for
    // sand or trees, as club golfers' rounds show (Arccos, Shot Scope): when the game's own numbers change, set them again by that.
    toll: [0, 0, 0.25, 0.3]
  };

  // ---------------------------------------------------------------------------
  // His clubs: every shot he could hit with each
  // ---------------------------------------------------------------------------
  var ENOUGH = 12;   // solid shots a club needs to go by its own; with fewer it borrows the rest from his others
  var MIS_N = 10;    // how many shots his usual share of mis-hits counts for, against a club's own
  var MIS_FEW = 5;   // mis-hits a club needs for them to be its own only
  var LEND = 8;      // solid shots a club needs to lend its spread
  var FEW = 16, MOST = 60;   // how many of a club's shots are played after the tee shot, and off the tee

  // A club's shots as shares of its own usual one: c and t (carry and total), a (radians off the middle of them all), b (its
  // curve over its total), and the shot itself.
  function rowsOf(pool) {
    var K = GM.planCarry(pool), T = GM.planYds(pool), sided = function (s) { return isNum(s.offline_ft); }, ok = pool.chart ? [] : pool.ranked.filter(sided);
    function ang(s) { return Math.atan2(s.offline_ft / 3, GM.totalOf(s)); }
    var mean = ok.length ? sum(ok, ang) / ok.length : 0;
    function row(s) { var t = GM.totalOf(s); return { c: s.carry_yds / K, t: t / T, a: ang(s) - mean, b: (FL.curveOf(s, t - s.carry_yds) || 0) / 3 / t, s: s, K: K }; }
    return { solid: ok.map(row), mis: pool.chart ? [] : pool.mis.filter(sided).map(row), n: pool.chart ? 0 : pool.ranked.length, m: pool.chart ? 0 : pool.mis.length, mean: mean };
  }
  // An ordinary golfer's: thirty-six solid shots spread evenly, and a few mis-hits (topped, thin, fat, off the toe and the heel).
  function ordinary() {
    var q = [-1.4, -0.7, -0.2, 0.2, 0.7, 1.4], out = { solid: [], mis: [], n: 0, m: 0 };
    q.forEach(function (x, i) {
      q.forEach(function (y, j) { var l = 1 + 1.1 * y * ASSUME.len; out.solid.push({ c: l, t: l, a: 1.1 * x * ASSUME.off * RAD, b: 0.02 * x * ((i + j) % 2 ? 1 : -1), s: null, K: 0 }); });
    });
    // (the topped one and the thin one come off low)
    [[0.04, 0.22, 0, 4], [0.5, 0.55, 5], [0.55, 0.95, -4, 8], [0.72, 0.88, 9], [0.45, 0.6, -9]].forEach(function (r) { out.mis.push({ c: r[0], t: r[1], a: r[2] * RAD, b: 0, s: null, K: 0, low: r[3] }); });
    return out;
  }
  // How a club's shots usually fly: the launch, the height (ft, for every yd of carry) and how steeply they come down; null for
  // what nothing says.
  function wayOf(pool) {
    function mid(f) { var v = pool.ranked.map(f).filter(isNum); return v.length ? C.median(v) : null; }
    return { launch: mid(function (s) { return s.launch_deg; }), high: mid(function (s) { return isNum(s.apex_ft) ? s.apex_ft / s.carry_yds : null; }), land: mid(function (s) { return s.landing_deg; }) };
  }
  // A shot with this club made from a row: its own usual carry (K) and total (T), flown as it usually flies (way), and missed the
  // way the row was. A mis-hit flies as that one did.
  function shotOf(club, K, T, r, mis, way) {
    var c = Math.max(1, r.c * K), t = Math.max(c, r.t * T), s = mis && r.s, k = s ? K / r.K : 0;
    return { club: club, carry_yds: c, total_yds: t, offline_ft: 3 * t * Math.tan(r.a), curve_ft: 3 * r.b * t, ball_speed_mph: s && isNum(s.ball_speed_mph) ? s.ball_speed_mph * Math.sqrt(k) : null,
      launch_deg: s ? s.launch_deg : r.low || way.launch, landing_deg: s ? s.landing_deg : r.low ? null : way.land, apex_ft: s ? (isNum(s.apex_ft) ? s.apex_ft * k : null) : r.low || !isNum(way.high) ? null : way.high * c };
  }
  // A flight as the plan plays it: carry (C) and roll (R, as its total says), how far to the side it lands and stops (lc, lr;
  // turned by `turn`, so that the club's middle is where he aims) and how far to the side it goes for each yd it runs (slip);
  // how steeply it comes down (D, deg, and its tan) and how fast (v, mph); where it'd run to on a green (G); its height (h) and
  // side (l) every GAP yds. And as a punch from under the trees (GolfGame.LIE: shorter, and low), for a full swing: pD, ptan, pv
  // and pR, its run.
  var GAP = 4;
  function flightOf(shot, equip, turn) {
    var tr = FL.trajectory(shot, GM.flightOpts(shot.club, equip));
    if (!tr) return null;
    var n = Math.max(1, Math.floor(tr.carry / GAP)), h = new Float32Array(n), l = new Float32Array(n), ball = shot.ball_speed_mph, P = GM.lieFactor(shot.club, 'trees'), q = Math.sqrt(P.dist);
    for (var i = 0; i < n; i++) { var s = (i + 1) * tr.carry / (n + 1); h[i] = tr.height(s); l[i] = tr.lateral(s) - s * turn; }
    var f = { C: tr.carry, R: tr.roll, lc: tr.lateral(tr.carry) - tr.carry * turn, lr: tr.rest.x - (tr.carry + tr.roll) * turn, slip: 0.6 * tr.start + 1.2 * tr.curveY / tr.carry - turn,
      D: tr.landing, tan: Math.tan(tr.landing * RAD), v: FL.landSpeed(ball, tr.carry, tr.apex, tr.landing), n: n, h: h, l: l };
    f.G = f.C + (f.R <= -1 ? f.R : GM.GREEN_RUN * runOf(f, GREEN, 1, false, 0, 1));
    f.pD = f.D * P.low; f.ptan = Math.tan(f.pD * RAD); f.pv = FL.landSpeed(isNum(ball) ? ball * q : ball, f.C * P.dist, tr.apex * P.dist * P.low, f.pD) / q;
    f.pR = runOf(f, FAIR, P.dist, true, 0, 1) / P.dist;
    return f;
  }
  // How far a flight runs on once it's down, as yds of level fairway: GolfGame.runFrom (and adjustShot, for a punch), done
  // quickly. lie, up: what it comes down on, and its slope; kr: the share of its full swing; low: a punch; air: how much farther
  // it goes up there. − when it spins back.
  function runOf(f, lie, kr, low, up, air) {
    var q = Math.sqrt(kr), own = f.R * kr, D = (low ? f.pD : f.D) + 1, v = (low ? f.pv : f.v) * q, by;
    if (!low && own * air <= -1) return own * air;
    if (lie === GREEN) return FL.rolls(v, D);
    own = Math.max(0, own);
    if (low) { by = FL.rolls(v, D); own = Math.max(0, own + by - FL.rolls(f.v * q, f.D + 1)); }
    if (Math.abs(up) <= 0.01) return own * air;
    return Math.max(0, own * air + FL.rolls(v, D + Math.atan(up) / RAD) - (low ? by : FL.rolls(v, D)));
  }
  // Fewer shots that stand for them all: `solid` of the solid ones and `mis` of the mis-hits, evenly from the ones farthest left
  // to the ones farthest right, each kind with the share it had, and the solid ones as long as they all were on average.
  function fewer(shots, solid, mis) {
    function some(isMis, k) {
      var list = shots.filter(function (f) { return f.mis === isMis; }).sort(function (a, b) { return a.a - b.a || a.t - b.t; }), w = sum(list, function (f) { return f.w; }), out = [], at = 0;
      if (list.length <= k) return list;
      list.forEach(function (f) { at += f.w; while (out.length < k && at >= (out.length + 0.5) * w / k - 1e-9) out.push({ ...f, w: w / k }); });
      if (!isMis) { var m = sum(list, function (f) { return f.w * f.t; }) / w, o = sum(out, function (f) { return f.t; }) / out.length; out.forEach(function (f) { f.len = m / o; }); }
      return out;
    }
    return some(false, solid).concat(some(true, mis));
  }
  // (A shot's copied by spreading it, which stays quick to read: a hole's plan reads these a hundred thousand times.)
  // Each shot three times, a little left, right, longer and shorter, so that one tree or one bunker doesn't decide a hole. The
  // spread stays as wide as it was.
  var SMOOTH = 0.35, WAYS = [[-1.22, 0.7], [0, -1.41], [1.22, 0.7]];
  function smoothed(shots) {
    var ok = shots.filter(function (f) { return !f.mis; }), w = sum(ok, function (f) { return f.w; }), k = 1 / Math.sqrt(1 + SMOOTH * SMOOTH), out = [];
    var mid = sum(ok, function (f) { return f.w * f.t; }) / w, sa = Math.sqrt(sum(ok, function (f) { return f.w * f.a * f.a; }) / w), sl = Math.sqrt(sum(ok, function (f) { return f.w * (f.t - mid) * (f.t - mid); }) / w);
    shots.forEach(function (f) {
      WAYS.forEach(function (v) {
        var turn = f.mis ? SMOOTH * v[0] * sa : (k - 1) * f.a + k * SMOOTH * v[0] * sa, len = f.mis ? 1 : (mid + k * (f.t - mid) + k * SMOOTH * v[1] * sl) / f.t;
        out.push({ ...f, w: f.w / WAYS.length, turn: Math.tan(turn), len: len * (f.len || 1) });
      });
    });
    return out;
  }
  // bag(pools, all, equip) → his clubs, shortest first: [{ club, T, K (its usual total and carry), G (how far it usually goes to
  // stop on a green), P (and as a punch from under the trees), kind, n (shots of its own to
  // go by), bad (how many of them were mis-hits), chart (its distance is from his yardage chart), mis (the share the plan has it
  // mis-hit), few, some, many (its shots, as flightOf's with a share each, w: after the tee shot, for the picture, and off the tee) }].
  //   pools: the clubs as the site plays them (GolfGame.playPools); all: every shot of his, club by club (GolfGame.clubPools of
  //   all his sessions); equip: his equipment, for the lofts.
  function bag(pools, all, equip) {
    var rows = {}, ours = { solid: [], mis: [], n: 0, m: 0 };
    Object.keys(all || {}).forEach(function (c) {
      var r = rows[c] = rowsOf(all[c]);
      if (r.solid.length < LEND) return;
      ours.solid = ours.solid.concat(r.solid); ours.mis = ours.mis.concat(r.mis); ours.n += r.n; ours.m += r.m;
    });
    if (ours.solid.length < 2 * ENOUGH) ours = ordinary();
    if (!ours.mis.length) ours.mis = ordinary().mis;
    var usual = ours.n ? ours.m / (ours.n + ours.m) : ASSUME.mis;
    return GM.clubList(pools).map(function (p) {
      var K = GM.planCarry(p), T = GM.planYds(p), own = p.chart ? rows[p.club] || rowsOf(p) : rowsOf(p), real = !p.chart, way = wayOf(p), shots = [];
      var share = (own.m + MIS_N * usual) / (own.n + own.m + MIS_N), short = Math.max(0, ENOUGH - own.solid.length), bad = Math.max(0, MIS_FEW - own.mis.length);
      function add(mine, theirs, need, part, mis) {
        var list = mine.map(function (r) { return [r, 1, real]; }).concat(need ? theirs.map(function (r) { return [r, need / theirs.length, false]; }) : []), w = sum(list, function (x) { return x[1]; });
        list.forEach(function (x) {
          var f = flightOf(x[2] ? x[0].s : shotOf(p.club, K, T, x[0], mis, way), equip, x[2] ? Math.tan(own.mean) : 0);
          if (f) { f.w = part * x[1] / w; f.mis = mis; f.a = x[0].a; f.t = x[0].t; shots.push(f); }
        });
      }
      add(own.solid, ours.solid, short, 1 - share, false);
      add(own.mis, ours.mis, bad, share, true);
      var w = sum(shots, function (f) { return f.w; });
      shots.forEach(function (f) { f.w /= w; });
      var some = fewer(shots, MOST - 12, 12);
      return { club: p.club, T: T, K: K, G: GM.goes(p, 'tee', 'green'), P: GM.goes(p, 'trees'), kind: C.clubKind(p.club), chart: !!p.chart, n: own.n + own.m, bad: own.m, mis: share, few: fewer(shots, FEW - 5, 5), some: some, many: smoothed(some) };
    });
  }

  // ---------------------------------------------------------------------------
  // The ground of a hole, read a spot at a time, the first time a ball comes near it
  // ---------------------------------------------------------------------------
  var CELL = 2, WIDE = 110, BLOCK = 12;
  function groundOf(H) {
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, G = H.ground;
    H.path.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
    x0 -= WIDE; z0 -= WIDE; x1 += WIDE; z1 += WIDE;
    var nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL), lies = new Int8Array(nx * nz).fill(-1), top = new Float32Array(nx * nz).fill(NaN), low = new Float32Array(nx * nz);
    var bx = Math.ceil((x1 - x0) / BLOCK) + 1, bz = Math.ceil((z1 - z0) / BLOCK) + 1, tall = new Float32Array(bx * bz).fill(-1e6);
    G.trees.forEach(function (t) {
      if (t.x < x0 - 20 || t.x > x1 + 20 || t.z < z0 - 20 || t.z > z1 + 20) return;
      var m = t.r + 2 * GAP + 1, hi = GM.heightAt(G, t.x, t.z) / 3 + t.h, i1 = Math.min(bx - 1, Math.floor((t.x + m - x0) / BLOCK)), j1 = Math.min(bz - 1, Math.floor((t.z + m - z0) / BLOCK));
      for (var i = Math.max(0, Math.floor((t.x - m - x0) / BLOCK)); i <= i1; i++) for (var j = Math.max(0, Math.floor((t.z - m - z0) / BLOCK)); j <= j1; j++) if (hi > tall[j * bx + i]) tall[j * bx + i] = hi;
    });
    function cell(x, z) { var i = Math.floor((x - x0) / CELL), j = Math.floor((z - z0) / CELL); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; }
    function mid(k) { return { x: x0 + (k % nx + 0.5) * CELL, z: z0 + (Math.floor(k / nx) + 0.5) * CELL }; }
    // The trees over a spot, as treeHit in js/game.js has them: from the lowest leaves to the top (yds above the sea; none: −1e6).
    function trees(k) {
      var p = mid(k), near = GM.treesNear(G, p.x, p.z), hi = -1e6, lo = 1e6;
      near.forEach(function (t) {
        var d = Math.hypot(p.x - t.x, p.z - t.z), r = t.r * 0.85;
        if (d >= r) return;
        var g = GM.heightAt(G, t.x, t.z) / 3, pine = (t.kind || G.treeKind) === 'pine', leaves = (pine ? GM.PINE_LEAVES : GM.LEAVES) * t.h;
        hi = Math.max(hi, g + (pine ? leaves + (t.h - leaves) * (1 - d / r) : t.h)); lo = Math.min(lo, g + leaves);
      });
      top[k] = hi; low[k] = lo;
    }
    return {
      height: function (x, z) { return GM.heightAt(G, x, z) / 3; },
      lie: function (x, z) {
        var k = cell(x, z);
        if (k < 0) return CODE[GM.lieAt(H, x, z)];
        if (lies[k] < 0) { var p = mid(k); lies[k] = CODE[GM.lieAt(H, p.x, p.z)]; }
        return lies[k];
      },
      // Whether a ball y yds above the sea hits a tree here.
      tree: function (x, z, y) { var k = cell(x, z); if (k < 0) return false; if (top[k] !== top[k]) trees(k); return y < top[k] && y > low[k]; },
      // The top of the tallest tree within a couple of steps of here.
      tall: function (x, z) { var i = Math.floor((x - x0) / BLOCK), j = Math.floor((z - z0) / BLOCK); return i < 0 || j < 0 || i >= bx || j >= bz ? 1e6 : tall[j * bx + i]; }
    };
  }

  // ---------------------------------------------------------------------------
  // One shot on it
  // ---------------------------------------------------------------------------
  // What each kind of ground leaves of a run that comes down in it (none: it stops there), and what a yard of rolling over it
  // takes, against the fairway: GolfGame.rollOut's own.
  var HELD = [1, GM.LAND_ROLL.rough, GM.LAND_ROLL.bunker, GM.LAND_ROLL.trees, 1, 0, 0], COST = [1, GM.ROLL_COST.rough, 1, GM.ROLL_COST.trees, GM.ROLL_COST.green, 1, 1];
  // Where the ball stopped, or where he drops: pen is the penalty stroke, tree whether one stopped it. One of these for every
  // shot, so read it before the next.
  var end = { x: 0, z: 0, lie: 0, pen: 0, tree: false };
  // Plays a flight from (x, z), the ground there h0 yds up, along the heading with sine sn and cosine cs: GolfGame.playShot
  // done quickly (the tests check that the two agree). k, spray, low: what the lie and an easier swing do to it
  // (GolfGame.lieFactor); air: how much farther it goes up there; skip: yds before a tree can stop it.
  function hit(M, f, x, z, h0, sn, cs, k, spray, low, air, skip) {
    var kc = k * (f.len || 1) * air, turn = f.turn || 0, gap = f.C / (f.n + 1), i, s, l, px, pz;
    end.pen = 0; end.tree = false;
    for (i = 0; i < f.n; i++) {
      if (i % 4 === 0) {   // four steps at a time, over any trees or where there aren't any
        var e = Math.min(f.n, i + 4) - 1, m = (i + e) / 2;
        s = (m + 1) * gap; l = ((f.l[Math.floor(m)] + f.l[Math.ceil(m)]) / 2 * spray + s * turn) * kc; s *= kc;
        if (h0 + Math.min(f.h[i], f.h[e]) * low * kc > M.tall(x + s * sn + l * cs, z + s * cs - l * sn)) { i = e; continue; }
      }
      s = (i + 1) * gap; l = (f.l[i] * spray + s * turn) * kc; s *= kc;
      px = x + s * sn + l * cs; pz = z + s * cs - l * sn;
      if (s > skip && M.tree(px, pz, h0 + f.h[i] * low * kc)) {
        var back = Math.min(s, 2);
        end.x = px - back * sn; end.z = pz - back * cs; end.lie = M.lie(end.x, end.z); end.tree = true;
        if (end.lie === FAIR || end.lie === ROUGH) end.lie = TREES;
        else if (end.lie === WATER) drop(M, f, x, z, sn, cs, kc, spray, turn, i);
        else if (end.lie === OB) end.pen = 1;
        return;
      }
    }
    // Down to the ground, sooner uphill and later downhill.
    var Cy = f.C * kc, lc = (f.lc * spray + f.C * turn) * kc, up = M.height(x + Cy * sn + lc * cs, z + Cy * cs - lc * sn) - h0;
    if (up) { var c2 = Math.max(0.3 * Cy, Cy - up / (low < 1 ? f.ptan : f.tan)); lc *= c2 / Cy; Cy = c2; }
    px = x + Cy * sn + lc * cs; pz = z + Cy * cs - lc * sn;
    var lie = M.lie(px, pz), held = HELD[lie];
    if (held) {
      up = lie === GREEN ? 0 : (M.height(px + 3 * sn, pz + 3 * cs) - M.height(px - 3 * sn, pz - 3 * cs)) / 6;
      var R = runOf(f, lie, kc / air, low < 1, up, air), slip = f.slip * spray + turn, ax = sn + slip * cs, az = cs - slip * sn;
      if (R < 0) { px += R * held * ax; pz += R * held * az; lie = M.lie(px, pz); }
      else {
        // a few hops, and then it rolls (`roll`: how far it still would on a level fairway), a step at a time
        var hops = R * GM.HOPS * held, roll = R * (1 - GM.HOPS) * held, most = 6 * R + GAP, h1 = M.height(px, pz), on = lie;
        for (var gone = 0; gone < most; gone += GAP) {
          var qx = px + GAP * ax, qz = pz + GAP * az, l2 = M.lie(qx, qz), air1 = Math.min(1, hops / GAP), flat = on === GREEN || l2 === GREEN, h2 = flat ? h1 : M.height(qx, qz);
          if (hops > 0 && HELD[l2] && HELD[l2] < HELD[on]) { hops *= HELD[l2] / HELD[on]; roll *= HELD[l2] / HELD[on]; }
          var takes = (1 - air1) * (GAP * (HELD[l2] ? (COST[on] + COST[l2]) / 2 : COST[on]) + (flat ? 0 : (h2 - h1) / GM.ROLL_MU));
          if (takes >= roll) {
            var part = air1 + (1 - air1) * (takes > 0 ? roll / takes : 1);
            px += part * GAP * ax; pz += part * GAP * az; lie = M.lie(px, pz);
            break;
          }
          px = qx; pz = qz; lie = l2; h1 = h2;
          if (!HELD[lie]) break;
          roll -= takes; hops -= air1 * GAP; on = lie;
        }
      }
    }
    end.x = px; end.z = pz; end.lie = lie;
    if (lie === WATER) drop(M, f, x, z, sn, cs, kc, spray, turn, f.n);
    else if (lie === OB) end.pen = 1;
  }
  // In the water: a stroke, and a drop where it last crossed dry ground.
  function drop(M, f, x, z, sn, cs, kc, spray, turn, from) {
    end.pen = 1;
    for (var i = Math.min(from, f.n) - 1; i >= 0; i--) {
      var s = (i + 1) * f.C / (f.n + 1), l = (f.l[i] * spray + s * turn) * kc; s *= kc;
      var px = x + s * sn + l * cs, pz = z + s * cs - l * sn, lie = M.lie(px, pz);
      if (lie !== WATER && lie !== OB) { end.x = px; end.z = pz; end.lie = lie === GREEN ? ROUGH : lie; return; }
    }
    end.x = x; end.z = z; end.lie = ROUGH;
  }

  // ---------------------------------------------------------------------------
  // The strokes left from a spot
  // ---------------------------------------------------------------------------
  // Putts from ft away, an ordinary golfer's: he makes about half from 4 or 5 ft and a third from 8, and takes three now and
  // then from farther. The pin could be anywhere on the green, so a ball in the middle still has 18 ft to go.
  function putts(ft) { return 1 + 1.12 * (1 - Math.exp(-ft / 7.5)) + 0.0045 * Math.max(0, ft - 15); }
  function onGreen(d) { return putts(3 * Math.hypot(d, 6)); }
  function nearby(d, lie) { return ASSUME.base + ASSUME.per * d + ASSUME.add[lie]; }

  // How far a full swing goes from a lie, to stop on a fairway, or on a green.
  function goes(b, lie, green) { return lie === TREES ? b.P : (green ? b.G : b.T) * GM.lieFactor(b.club, LIES[lie]).dist; }
  // The clubs worth trying d yds out from a lie: [{ b, p (the share of a full swing), gets (it reaches) }]: the shortest that
  // gets there and an easy swing with the next two, and the longest that doesn't, or his longest few with nothing that does.
  // The driver's only for the tee, and no woods from sand or the trees.
  var EASY = 0.75;
  function choices(clubs, d, lie) {
    var list = clubs.filter(function (b) { return b.kind !== 'driver' && !(lie >= SAND && b.kind === 'wood'); }), gets = [], falls = [], out = [], i;
    if (!list.length) list = clubs;
    function far(b) { return goes(b, lie, true); }
    list.forEach(function (b) { (far(b) >= d - 4 ? gets : falls).push(b); });
    gets.slice(0, 3).forEach(function (b, j) { var p = d / far(b); if (!j || p > EASY) out.push({ b: b, p: Math.min(1, p), gets: true }); });
    falls.reverse();
    for (i = 0; i < falls.length && i < (gets.length ? 1 : 3); i++) out.push({ b: falls[i], p: 1, gets: false });
    if (!gets.length) for (i = 3; i < falls.length; i += 2) if (falls[i].T > 0.5 * falls[0].T) out.push({ b: falls[i], p: 1, gets: false });
    return out;
  }
  // plain(clubs) → (d, lie) → the strokes left on a plain hole: a fairway 30 yds wide, rough either side of it, then trees here
  // and there, and a middling green. For a ball that ends up no nearer than it was.
  var STEP = 5, FAR = 160, GREEN_R = 13;
  function plain(clubs) {
    var V = LIES.map(function () { return new Float64Array(FAR); });
    function at(d, lie) { if (d <= ASSUME.near) return nearby(d, lie); var u = Math.min(FAR - 1.001, d / STEP), i = Math.floor(u); return V[lie][i] + (V[lie][i + 1] - V[lie][i]) * (u - i); }
    for (var i = 0; i < FAR; i++) {
      LIES.forEach(function (name, lie) {
        var d = i * STEP, best = Infinity;
        if (d <= ASSUME.near) { V[lie][i] = nearby(d, lie); return; }
        V[lie][i] = V[lie][i - 1] + 0.02;
        choices(clubs, d, lie).forEach(function (c) {
          var f = GM.lieFactor(c.b.club, name), k = c.p * f.dist, e = 1;
          c.b.few.forEach(function (s) {
            var end = lie === TREES ? s.C + s.pR : c.gets ? s.G : s.C + s.R, l = (s.lc + s.slip * (end - s.C)) * k * f.spray, r = Math.hypot(d - end * k * (s.len || 1), l), side = Math.abs(l);
            e += s.w * (r <= GREEN_R ? onGreen(r) : r <= ASSUME.near ? nearby(r, ROUGH) : (r = Math.min(r, d - 3), side < 15 ? at(r, FAIR) : side < 32 ? at(r, ROUGH) : (at(r, ROUGH) + at(r, TREES)) / 2));
          });
          best = Math.min(best, e);
        });
        V[lie][i] = best + ASSUME.toll[lie];
      });
    }
    return at;
  }

  // The spot to aim at with a club that goes y yds from (x, z): on the hole's line of play that far ahead, `off` yds right (+)
  // or left of it.
  function ahead(H, x, z, y, off) {
    var from = Math.max(0, GM.toHole(H, x, z).s), q = null;
    for (var s = from + 5; s <= H.L && !q; s += 5) { var p = H.at(s); if (Math.hypot(p.x - x, p.z - z) >= y) q = p; }
    if (!q) q = H.at(H.L);
    return Object.assign(FL.offsetPoint(q.x, q.z, q.h, 0, off || 0), { h: q.h });
  }

  // Works out the strokes left from any spot of a hole, each one once: spots are SPOT yds apart, each a shot (or two, or three)
  // nearer the green than the last. PAUSE is thrown when its time is up (`until`), but never before it has finished a spot
  // (`got`), or a slow phone would go round for ever: everything finished is kept, and so is how far it had got with the rest
  // (`going`, and `on` for a club's shots), so the same call again goes on from there.
  var SPOT = 12, PAUSE = {}, until = Infinity, got = 0;
  function solver(H, clubs, flat) {
    var M = groundOf(H), known = new Map(), going = new Map(), g = H.green, gh = M.height(g.x, g.z), air = H.air || 1;
    function dTo(x, z) { return Math.hypot(x - g.x, z - g.z); }
    // The strokes left with the ball at (x, z) on this lie, from a shot hit d0 yds out.
    function left(x, z, lie, d0) {
      var d = dTo(x, z);
      if (lie === GREEN) return onGreen(d);
      if (d <= ASSUME.near) return nearby(d, lie);
      var i = Math.round(x / SPOT), j = Math.round(z / SPOT), d1 = dTo(i * SPOT, j * SPOT);
      if (d1 > d0 - 3) return flat(d, lie);
      var key = ((i + 2000) * 4000 + j + 2000) * 4 + lie, v = known.get(key);
      if (v === undefined) { v = best(i * SPOT, j * SPOT, lie, d1, key); known.set(key, v); }
      return v;
    }
    // The strokes to finish with a club aimed at a spot, over all of `shots`. One that goes out of bounds is played again from
    // the same place, a stroke worse. on: how far it had got ({} to start with).
    function value(b, shots, p, x, z, h0, lie, aim, d0, on) {
      var f = lie < 0 ? GM.lieFactor(b.club, 'tee') : GM.lieFactor(b.club, LIES[lie]), hd = Math.atan2(aim.x - x, aim.z - z), sn = Math.sin(hd), cs = Math.cos(hd);
      if (!on.i) { on.i = 0; on.e = 1; on.ob = 0; }
      for (; on.i < shots.length; on.i++) {
        var s = shots[on.i];
        hit(M, s, x, z, h0, sn, cs, p * f.dist, f.spray, f.low || 1, air, lie === TREES ? 14 : 5);
        if (end.lie === OB) on.ob += s.w; else on.e += s.w * (end.pen + left(end.x, end.z, end.lie, d0));
      }
      return (on.e + on.ob) / Math.max(0.2, 1 - on.ob);
    }
    // The fewest strokes from a spot, with the club and the aim that take them: each club at the green or up the hole, then
    // the best of them to either side (from under the trees, much farther round, with a punch).
    function best(x, z, lie, d, key) {
      if (got && Date.now() > until) throw PAUSE;
      var h0 = M.height(x, z), w = going.get(key);
      if (!w) going.set(key, w = { all: choices(clubs, GM.playsLike(d, gh - h0, 46) / air, lie), turn: lie === TREES ? [-70, -45, -25, 25, 45, 70] : [-12, 12], i: 0, j: 0, top: null, least: Infinity, on: {} });
      for (; w.i < w.all.length; w.i++, w.on = {}) {
        var c = w.all[w.i], y = goes(c.b, lie, c.gets) * air, aim = c.gets || y > d - 25 ? g : ahead(H, x, z, y, 0), e = value(c.b, c.b.few, c.p, x, z, h0, lie, aim, d, w.on);
        if (e < w.least) { w.least = e; w.top = { b: c.b, p: c.p, aim: aim }; }
      }
      for (var top = w.top; w.j < w.turn.length; w.j++, w.on = {}) {
        var hd = Math.atan2(top.aim.x - x, top.aim.z - z) + w.turn[w.j] * RAD;
        w.least = Math.min(w.least, value(top.b, top.b.few, lie === TREES ? 0.6 : top.p, x, z, h0, lie, { x: x + 100 * Math.sin(hd), z: z + 100 * Math.cos(hd) }, d, w.on));
      }
      going.delete(key);
      got++;
      return w.least + ASSUME.toll[lie];
    }
    return { M: M, value: value, dTo: dTo, gh: gh };
  }

  // ---------------------------------------------------------------------------
  // Off the tee
  // ---------------------------------------------------------------------------
  var OFFS = [0, -10, 10, -20, 20, -30, 30, -40, 40, -50, 50], OFFS3 = [0, -5, 5, -10, 10, -15, 15];
  var MIDDLE = 0.06;   // an aim off the middle has to save this much (strokes) to be worth saying
  var EVEN = 0.1;      // clubs within this much of the best are as good
  var RISKY = 0.2;     // of those, one that finds trouble this much more often than another isn't the one to hit first
  // The clubs worth trying off a tee: on a par 3 the ones that go about that far (or his longest few, when none does), on a longer
  // hole every one that goes at least 45% as far as his longest and doesn't fly the green. With none like that, the hole's too short
  // for them all: his shortest, with an easier swing.
  function offTee(H, clubs, d, plays) {
    var most = clubs[clubs.length - 1].T, goal = Math.min(plays, most);
    var list = clubs.filter(function (b) { return H.par === 3 ? b.T >= 0.8 * goal && b.T <= 1.2 * plays : b.T >= 0.45 * most && b.T <= 1.15 * plays; });
    return list.length ? list : clubs.slice(0, 1);
  }
  // job(H, clubs, flat) → a hole (GolfGame.buildHole's) to work out: step(ms) goes on with it for about that long and says whether
  // it's done; then `plan` is
  //   { n, par, yds, d (to the middle of the green), plays (with its climb), least (the fewest strokes to finish), list: [{ club, b, p (the share of a full swing), y (how far it goes there), off (yds right (+)
  //     or left of the middle to aim), aim (the spot), at (where that is, in words), e (strokes to finish), mid (the same aimed at the
  //     middle), what, down (`tally` of it aimed there, and down the middle) }] }: the club to hit first, then the fewest strokes first.
  //     Of the clubs as good as the best (EVEN), the one to hit is the one he'd reach for: the longest off a longer hole's tee, and
  //     on a par 3 the one that goes the distance, as long as there are shots enough on record to go by, and it isn't in trouble
  //     much more often than the others (RISKY).
  function job(H, clubs, flat) {
    var st = H.start, S = null, tries = [], at = 0, out = { plan: null, step: step };
    function begin() {
      S = solver(H, clubs, flat);
      var h0 = S.M.height(st.x, st.z), d = S.dTo(st.x, st.z), plays = GM.playsLike(d, S.gh - h0, 46) / (H.air || 1);
      S.h0 = h0; S.d = d; S.plays = plays;
      offTee(H, clubs, d, plays).forEach(function (b) {
        var p = Math.min(1, b.T > 1.2 * plays ? plays / b.T : 1), y = p * b.T * (H.air || 1), there = y > d - (H.par === 3 ? 30 : 12);
        (H.par === 3 ? OFFS3 : OFFS).forEach(function (off) { tries.push({ b: b, p: p, y: y, off: off, there: there, on: {}, aim: there ? Object.assign(FL.offsetPoint(H.green.x, H.green.z, H.green.rot, 0, off), { h: H.green.rot }) : ahead(H, st.x, st.z, y, off), e: null }); });
      });
    }
    function step(ms) {
      if (out.plan) return true;
      until = Date.now() + (isNum(ms) ? ms : Infinity); got = 0;
      try {
        if (!S) begin();
        for (; at < tries.length; at++) { var t = tries[at]; t.e = S.value(t.b, t.b.many, t.p, st.x, st.z, S.h0, -1, t.aim, S.d + 50, t.on); if (Date.now() > until && at < tries.length - 1) { at++; return false; } }
      } catch (x) {
        if (x !== PAUSE) throw x;
        return false;
      } finally { until = Infinity; }
      out.plan = finish();
      return true;
    }
    function finish() {
      var by = {}, list = [];
      tries.forEach(function (t) { (by[t.b.club] = by[t.b.club] || []).push(t); });
      Object.keys(by).forEach(function (c) {
        var all = by[c], mid = all[0], least = Math.min.apply(null, all.map(function (t) { return t.e; }));
        var use = mid.e - least < MIDDLE ? mid : all.filter(function (t) { return t.e - least < MIDDLE / 2; }).sort(function (a, b) { return Math.abs(a.off) - Math.abs(b.off) || a.e - b.e; })[0];
        list.push({ club: c, b: use.b, p: use.p, y: use.y, off: use.off, aim: { x: use.aim.x, z: use.aim.z }, at: where(S.M, use, H.par), corner: !use.there && turns(use) * use.off > 0, e: use.e, mid: mid.e, what: tally(use), down: use === mid ? null : Object.assign(tally(mid), { at: where(S.M, mid, H.par) }) });
      });
      list.sort(function (a, b) { return a.e - b.e; });
      var least = list[0].e, same = list.filter(function (x) { return x.e - least < EVEN; }), calm = Math.min.apply(null, same.map(function (x) { return x.what.bad; }));
      var sure = same.filter(function (x) { return (x.b.chart || x.b.n >= ENOUGH) && x.what.bad - calm < RISKY; });
      sure.sort(function (a, b) { return H.par === 3 ? Math.abs(a.b.T - S.plays) - Math.abs(b.b.T - S.plays) : b.b.T - a.b.T; });
      if (sure.length) list.unshift(list.splice(list.indexOf(sure[0]), 1)[0]);
      return { n: H.n, par: H.par, yds: H.yds, d: S.d, plays: S.plays, least: least, list: list };
    }
    // Which way the hole goes on from where a try's aimed, against the line to it from the tee: 1 right, -1 left, 0 straight on.
    function turns(t) {
      var x = t.aim.x - t.off * Math.cos(t.aim.h), z = t.aim.z + t.off * Math.sin(t.aim.h), on = Math.atan2(H.green.x - x, H.green.z - z) - Math.atan2(x - st.x, z - st.z);
      on = Math.atan2(Math.sin(on), Math.cos(on)) / RAD;
      return on > 10 ? 1 : on < -10 ? -1 : 0;
    }
    // Where a club's shots end up: the share on each lie (w, by the numbers at the top; a tree's are in the trees and the water's in
    // it, wherever he drops), in any trouble (bad), and how far a good one leaves: a solid one that finds none.
    function tally(t) {
      var hd = Math.atan2(t.aim.x - st.x, t.aim.z - st.z), sn = Math.sin(hd), cs = Math.cos(hd), w = [0, 0, 0, 0, 0, 0, 0], leave = 0, n = 0;
      t.b.many.forEach(function (s) {
        hit(S.M, s, st.x, st.z, S.h0, sn, cs, t.p, 1, 1, H.air || 1, 5);
        w[end.lie === OB ? OB : end.pen ? WATER : end.lie] += s.w;
        if (!s.mis && !end.pen && end.lie !== SAND && end.lie !== TREES) { leave += s.w * S.dTo(end.x, end.z); n += s.w; }
      });
      return { w: w, bad: w[SAND] + w[TREES] + w[WATER] + w[OB], leave: n ? leave / n : Math.max(0, S.d - t.y) };
    }
    return out;
  }
  // The same, all at once.
  function hole(H, clubs, flat) { var j = job(H, clubs, flat); j.step(); return j.plan; }
  // Where a club's shots finish (x: a line of the plan's list), for the picture: [{ x, z, lie, mis, w }]. One in the water is where he'd
  // drop.
  function dots(H, x) {
    var M = groundOf(H), st = H.start, h0 = M.height(st.x, st.z), hd = Math.atan2(x.aim.x - st.x, x.aim.z - st.z);
    return x.b.some.map(function (s) {
      hit(M, s, st.x, st.z, h0, Math.sin(hd), Math.cos(hd), x.p, 1, 1, H.air || 1, 5);
      return { x: end.x, z: end.z, lie: end.lie === OB ? OB : end.pen ? WATER : end.lie, mis: s.mis, w: s.w };
    });
  }
  // The same, with none on top of another: one within `gap` yds of one before it goes in the nearest room beside it. (A tree near the
  // tee stops shot after shot at the same spot, and a picture with one dot there would hide how many.)
  function apart(list, gap) {
    var put = [];
    list.forEach(function (d) {
      var x = d.x, z = d.z, k = 0;
      function near(o) { return Math.hypot(o.x - x, o.z - z) < gap; }
      while (k < 200 && put.some(near)) { var r = 0.55 * gap * Math.sqrt(++k), a = 2.4 * k; x = d.x + r * Math.cos(a); z = d.z + r * Math.sin(a); }
      put.push(Object.assign({}, d, { x: x, z: z }));
    });
    return put;
  }

  // ---------------------------------------------------------------------------
  // In words
  // ---------------------------------------------------------------------------
  function r5(v) { return 5 * Math.round(v / 5); }
  // Where a try is aimed, by what's there: "the right edge of the fairway", "about 15 yds left of the green"; "down the middle" of a
  // hole's line of play where there's no fairway to go by, or one so wide that another hole shares it. On a longer hole he can
  // reach from the tee, "straight at the green".
  var BROAD = 70;
  function where(M, t, par) {
    var L = null, R = null, off = t.off, name = t.there ? 'green' : 'fairway', runs = [], run = null, sn = Math.sin(t.aim.h), cs = Math.cos(t.aim.h);
    var mid = par === 3 && t.there ? 'the middle of the green' : par === 3 || t.there ? 'straight at the green' : 'down the middle';
    for (var u = -80; u <= 80; u += 2) {   // yds right of the middle
      var lie = M.lie(t.aim.x + (u - off) * cs, t.aim.z - (u - off) * sn), on = t.there ? lie === GREEN : lie === FAIR || lie === GREEN;
      if (on) { if (run) run[1] = u; else runs.push(run = [u, u]); } else run = null;
    }
    runs.sort(function (a, b) { return gap(a, 0) - gap(b, 0) || (b[1] - b[0]) - (a[1] - a[0]); });
    function gap(r, v) { return v < r[0] ? r[0] - v : v > r[1] ? v - r[1] : 0; }
    if (runs.length && gap(runs[0], 0) <= 25) { L = runs[0][0] - 1; R = runs[0][1] + 1; }
    if (L === null || R - L > BROAD || R - L < 8) return !off ? mid : 'about ' + Math.abs(off) + ' yds ' + (off < 0 ? 'left' : 'right') + ' of the middle';
    var p = (off - L) / (R - L), out = Math.max(L - off, off - R);
    if (out > 3) return 'about ' + Math.max(5, r5(out)) + ' yds ' + (off < L ? 'left' : 'right') + ' of the ' + name;
    return p < 0.18 ? 'the left edge of the ' + name : p < 0.36 ? 'the left side of the ' + name : p <= 0.64 ? mid : p <= 0.82 ? 'the right side of the ' + name : 'the right edge of the ' + name;
  }
  // How often, out of ten.
  function tens(v) { return Math.round(10 * v); }
  function times(v) { var n = tens(v); return n + (n === 1 ? ' time' : ' times') + ' in 10'; }
  // The trouble a club finds, the most of it first: "mostly trees", "trees and water", "sand"; '' when there's next to none.
  var TROUBLE = { 2: 'sand', 3: 'trees', 5: 'water', 6: 'out of bounds' };
  function trouble(w) {
    var l = [SAND, TREES, WATER, OB].filter(function (k) { return w[k] >= 0.04; }).sort(function (a, b) { return w[b] - w[a]; }), all = sum(l, function (k) { return w[k]; });
    return !l.length ? '' : l.length === 1 ? TROUBLE[l[0]] : w[l[0]] >= 0.6 * all ? 'mostly ' + TROUBLE[l[0]] : TROUBLE[l[0]] + ' and ' + TROUBLE[l[1]];
  }
  function finds(w) { var n = tens(w); return !n ? 'hardly ever finds trouble' : n > 9 ? 'finds trouble nearly every time' : 'finds trouble ' + times(w); }
  function and(l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]; }

  // The clubs on a hole that are as good as the best, the one to hit first; and the longest he could hit there.
  function level(plan) { return plan.list.filter(function (x) { return x.e - plan.least < EVEN; }); }
  function longest(plan) { return plan.list.reduce(function (a, x) { return x.y > a.y ? x : a; }); }
  // Out of reach: a par 3 his longest doesn't get to.
  function falls(plan) { return plan.par === 3 && longest(plan).b.T < plan.plays - 25; }

  // why(plan, name) → why that club, and why aimed there: a few short sentences. name(club) is what a club's called in the middle of one
  // ("driver", "5 hybrid").
  function why(plan, name) {
    var a = plan.list[0], same = level(plan).slice(1), far = longest(plan), out = [], A = 'the ' + name(a.club), b;
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function of(x) { var t = tens(x.what.bad) ? trouble(x.what.w) : ''; return t ? ' (' + t + ')' : ''; }
    function leaves(x) { return 'about ' + r5(x.what.leave) + ' yds'; }
    // The club to hit: how often it finds trouble, and what it leaves. The other one as good, and how the two differ.
    function pick(it) { return cap(A) + ' ' + (it && tens(a.what.bad) ? 'finds it ' + times(a.what.bad) : finds(a.what.bad) + of(a)) + ', and leaves ' + leaves(a) + '.'; }
    function level2(x) {
      var near = x.what.leave - a.what.leave, safe = a.what.bad - x.what.bad;
      return 'The ' + name(x.club) + ' is about as good' + (near >= 12 && safe >= 0.07 ? ': a longer shot in, but less trouble.' : near <= -12 && safe <= -0.07 ? ': a shorter shot in, but more trouble.' : '.');
    }
    if (falls(plan)) out.push('It’s out of reach for now: ' + A + ' leaves ' + leaves(a) + '.');
    else if (plan.par === 3) {
      var on = tens(a.what.w[GREEN]);
      out.push(cap(A) + (on ? ' finds the green ' + times(a.what.w[GREEN]) : ' seldom holds this green') + (tens(a.what.bad) ? ', and ' + (on ? '' : 'finds ') + 'trouble ' + times(a.what.bad) + of(a) : ', and hardly ever finds trouble') + '.');
      b = plan.list.reduce(function (m, x) { return Math.abs(x.b.T - plan.plays) < Math.abs(m.b.T - plan.plays) ? x : m; });
      if (b !== a && same.indexOf(b) < 0 && b.what.bad - a.what.bad >= 0.08) out.push('The ' + name(b.club) + ' goes the distance, but finds trouble ' + times(b.what.bad) + of(b) + '.');
      if (same.length) out.push('The ' + name(same[0].club) + ' is about as good.');
      else if (out.length < 2 && (b = plan.list[1])) out.push(b.what.bad - a.what.bad >= 0.08 ? 'The ' + name(b.club) + ' finds trouble ' + times(b.what.bad) + of(b) + '.' : 'The ' + name(b.club) + ' finishes farther from the pin on average.');
    } else if (far !== a && same.indexOf(far) < 0) {
      if (far.what.bad - a.what.bad >= 0.08) out.push('The ' + name(far.club) + ' ' + finds(far.what.bad) + ' here' + of(far) + '.', pick(true));
      else if (far.b.mis - a.b.mis >= 0.05 && far.b.bad) out.push('The ' + name(far.club) + ' has been mis-hit too often to gain from its extra yards: ' + far.b.bad + ' of its last ' + far.b.n + ' shots.', pick());
      else out.push('The ' + name(far.club) + ' goes farther, but scores no better from there.', pick());
      if (same.length) out.push(level2(same[0]));
    } else if (same.length) out.push(pick(), level2(same.indexOf(far) >= 0 ? far : same[0]));
    else if ((b = plan.list[1]) && b.what.leave - a.what.leave >= 12) {
      out.push('The extra yards are worth it: ' + A + ' leaves ' + leaves(a) + ', the ' + name(b.club) + ' ' + r5(b.what.leave) + '.');
      if (tens(a.what.bad)) out.push('It ' + finds(a.what.bad) + of(a) + (a.what.bad - b.what.bad >= 0.07 && tens(b.what.bad) < tens(a.what.bad) ? ', which costs less than the yards save.' : '.'));
    } else out.push(pick());
    if (a.down && a.down.at !== a.at) out.push(aimed(a));
    return out;
  }
  // Why a club's aimed off the middle: the trouble it stays clear of, the corner it cuts, or the fairway it finds more often.
  function aimed(x) {
    var d = x.down.w, w = x.what.w, k = [SAND, TREES, WATER, OB].sort(function (a, b) { return (d[b] - w[b]) - (d[a] - w[a]); })[0], now = tens(w[k]), was = tens(d[k]);
    function at(s) { return /^the /.test(s) ? 'at ' + s : s; }
    var what = { 2: 'sand catches it', 3: 'trees catch it', 5: 'it’s in the water', 6: 'it’s out of bounds' }[k], there = at(x.at);
    if (d[k] - w[k] >= 0.07 && was > now) return 'Aimed ' + at(x.down.at) + ', ' + what + ' ' + times(d[k]) + '; ' + there + ', ' + (now || 'hardly ever') + '.';
    var less = x.down.leave - x.what.leave, more = w[FAIR] + w[GREEN] - d[FAIR] - d[GREEN] >= 0.07 ? 'finds ' + (/green$/.test(x.at) ? 'the green' : 'the fairway') + ' more often' : '';
    if (x.corner) return 'Aimed ' + there + ', it cuts the corner' + (less >= 12 ? ' and leaves about ' + r5(less) + ' yds less' : more ? ' and ' + more : '') + '.';
    return 'Aimed ' + there + ', it ' + (more || 'scores a little better than ' + at(x.down.at)) + '.';
  }

  // The whole plan in a line, for his longer holes (par 4s and 5s), by the club to hit on each: { main (the club for the most of them),
  // on, of, not (the holes it's another club), shorter (each of those is shorter than it), also (another club that's as good on two in
  // three of main's holes or more: { club, on }, or null), most ([club, how many holes], the most first), long (his longest club with
  // ENOUGH shots on record), saves (strokes a round, against hitting that one off all of them) }; null with none worked out.
  function headline(plans) {
    var longer = plans.filter(function (p) { return p && p.par > 3 && p.list.length; }), picks = {}, fits = {}, T = {}, long = null, main, on, also;
    if (!longer.length) return null;
    function by(n) { return function (a, b) { return n[b] - n[a] || T[b] - T[a]; }; }
    longer.forEach(function (p) {
      picks[p.list[0].club] = (picks[p.list[0].club] || 0) + 1;
      p.list.forEach(function (x) { T[x.club] = x.b.T; if (x.b.n >= ENOUGH && (!long || x.b.T > long.T)) long = x.b; });
    });
    main = Object.keys(picks).sort(by(picks))[0];
    on = longer.filter(function (p) { return p.list[0].club === main; });
    on.forEach(function (p) { level(p).forEach(function (x) { if (x.club !== main) fits[x.club] = (fits[x.club] || 0) + 1; }); });
    also = Object.keys(fits).sort(by(fits))[0];
    var not = longer.filter(function (p) { return on.indexOf(p) < 0; });
    return { main: main, on: on.length, of: longer.length, not: not.map(function (p) { return p.n; }), shorter: not.every(function (p) { return p.list[0].b.T < T[main]; }),
      also: also && fits[also] >= on.length * 2 / 3 ? { club: also, on: fits[also] } : null, most: Object.keys(picks).sort(by(picks)).map(function (k) { return [k, picks[k]]; }), long: long && long.club,
      saves: !long ? 0 : sum(longer, function (p) { var x = p.list.filter(function (y) { return y.club === long.club; })[0]; return x ? x.e - p.least : 0; }) };
  }

  return {
    ASSUME: ASSUME, EVEN: EVEN, MIDDLE: MIDDLE, ENOUGH: ENOUGH, FAIR: FAIR, ROUGH: ROUGH, SAND: SAND, TREES: TREES, GREEN: GREEN, WATER: WATER, OB: OB,
    bag: bag, plain: plain, job: job, hole: hole, dots: dots, apart: apart, level: level, longest: longest, falls: falls, why: why, headline: headline, tens: tens, and: and,
    groundOf: groundOf, flightOf: flightOf, hit: hit, end: end, putts: putts
  };
});
