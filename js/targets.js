// GolfTargets: the target game (README, "The target game"). A made-up range with nine targets on it, each at its real
// distance. The game says which one to hit at, and the nearer its middle a ball lands, the more points it's worth. This has
// the targets and their rings, what a ball scores, who gets which target and whose turn it is, what it all came to, and the
// words for it; and the range itself, as a course that js/game.js plays his shots on and js/scene.js draws. No DOM, so the
// node tests use this file too. The page's part is "The target game" in js/app.js (tr...).
//
// A game: { v: 1, at (when it started, ms), balls (each), mode ('swing', 'meter' or 'live', as in a round), easy, seed,
//   players: [{ id, name, hand, calls (the target each of his balls is at), hit (his balls so far) }], up (somebody told to
//   go out of turn), over, early (stopped before the end), kept (it's with the games before it) }.
// A ball: { n (which of the whole game's it was, from 1), t (its target), ring (3 the middle, 2, 1, or 0 off it), pts, long and
//   right (yds from the middle: + is past it, and right of it), club, carry and side (yds), kind ('live' a real ball), id (what
//   the launch monitor's ball is saved as) }.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfTargets = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function tenth(v) { return Math.round(v * 10) / 10; }

  // ----- The targets -----
  // Every 25 yds from 50 to 250, left and right of the middle so that none of them hides another, and each exactly its own
  // distance from where he hits. Their rings grow with the distance, because a miss does: the edge is 5 yds and a tenth of the
  // distance from the middle, 10 yds at 50 and 30 at 250. (On real shots at full swings, between half and three quarters of them
  // are on it, near or far.)
  var SIDE = [[50, -6], [75, 20], [100, -22], [125, 26], [150, -26], [175, 28], [200, -40], [225, 52], [250, -14]];
  var RINGS = [{ part: 0.3, pts: 100 }, { part: 0.6, pts: 50 }, { part: 1, pts: 20 }], PTS = [0, 20, 50, 100];   // the middle first; points by ring
  var TARGETS = SIDE.map(function (s, i) { return { i: i, yds: s[0], x: s[1], z: Math.sqrt(s[0] * s[0] - s[1] * s[1]), out: 5 + 0.1 * s[0] }; });
  var BALLS = [5, 10, 20], MOST = 4;   // how many each, and how many of them can play

  // What a ball's worth that comes down at (x, z). Where it lands counts, and not where it rolls to, as at a range: that's the
  // number a launch monitor really measures.
  function score(t, x, z) {
    var ux = t.x / t.yds, uz = t.z / t.yds, dx = x - t.x, dz = z - t.z, off = Math.hypot(dx, dz), ring = 0;
    RINGS.forEach(function (r, i) { if (off <= t.out * r.part + 1e-6) ring = Math.max(ring, 3 - i); });
    return { ring: ring, pts: PTS[ring], long: tenth(dx * ux + dz * uz), right: tenth(dx * uz - dz * ux) };
  }

  // ----- Who gets which -----
  // clubs: [{ club, carry (usual, yds), sure (he's hit enough of them, cleanly) }].
  // The targets he can reach: his longest club usually carries there, or falls no more than NEARLY short, which is still on
  // it. With no shots of his to go by, out to 150.
  var NEARLY = 6;
  function reach(clubs) {
    var far = clubs.reduce(function (m, c) { return Math.max(m, c.carry); }, 0) || 150;
    return TARGETS.filter(function (t) { return !t.i || t.yds <= far + NEARLY; }).map(function (t) { return t.i; });
  }
  // The club for a target. With real balls it's the one that usually carries nearest to it, and short counts for more, because
  // most people are. A swing on the phone is as hard as the target needs, so it's the shortest that usually gets there. One
  // he's hardly hit, or hardly hits well, has to be 10 yds the better of the two.
  function clubFor(clubs, yds, real) {
    var best = null;
    clubs.forEach(function (c) {
      var d = c.carry - yds, cost = (d >= (real ? 0 : -3) ? Math.abs(d) : (real ? 1.5 : 4) * -d) + (c.sure ? 0 : 10);
      if (!best || cost < best.cost) best = { cost: cost, club: c.club };
    });
    return best ? best.club : null;
  }
  // Which target each of their balls is at (reaches: everybody's `reach`) → a list each. Each time round is the same sort of
  // shot for all of them, as far up his own targets as the others' are up theirs, so nobody gets a short one while somebody
  // else has the longest he's got. Everybody gets all of his, about as often as each other, starting in the nearer half, and
  // never the same one twice running if that can be helped.
  function calls(reaches, balls, rnd) {
    var order = [], i, k, j, was, n, now;
    for (i = 0; i < balls; i++) order.push((i + 0.5) / balls);
    for (i = balls - 1; i > 0; i--) { j = Math.floor(rnd() * (i + 1)); was = order[i]; order[i] = order[j]; order[j] = was; }
    function lists() { return reaches.map(function (r) { return order.map(function (f) { return r[Math.min(r.length - 1, Math.floor(f * r.length + 1e-9))]; }); }); }
    function wrong() { return lists().reduce(function (n, l) { return n + l.filter(function (t, q) { return q && t === l[q - 1]; }).length; }, 0) + (order[0] > 0.5 ? 1 : 0); }
    // (shuffled, then two swapped at a time for as long as that helps)
    for (k = 0, n = wrong(); k < 600 && n; k++) {
      i = Math.floor(rnd() * balls); j = Math.floor(rnd() * balls);
      was = order[i]; order[i] = order[j]; order[j] = was;
      now = wrong();
      if (now > n) { order[j] = order[i]; order[i] = was; } else n = now;
    }
    return lists();
  }

  // ----- A game -----
  // o: { players: [{ id, name, hand, clubs }], balls, mode, easy, at, rnd }
  function newGame(o) {
    var rnd = o.rnd || Math.random, lists = calls(o.players.map(function (p) { return reach(p.clubs || []); }), o.balls, rnd);
    return { v: 1, at: o.at, balls: o.balls, mode: o.mode, easy: !!o.easy, seed: 1 + Math.floor(rnd() * 1e6), up: null, over: false,
      players: o.players.map(function (p, i) { return { id: p.id, name: p.name, hand: p.hand === 'L' ? 'L' : 'R', calls: lists[i], hit: [] }; }) };
  }
  // A game the phone has kept, or null when it isn't one.
  function readGame(g) {
    if (!g || g.v !== 1 || !isNum(g.at) || BALLS.indexOf(g.balls) < 0 || ['swing', 'meter', 'live'].indexOf(g.mode) < 0 || !isNum(g.seed) || !Array.isArray(g.players) || !g.players.length || g.players.length > MOST) return null;
    var fine = g.players.every(function (p) {
      return p && typeof p.id === 'string' && p.id && typeof p.name === 'string' && Array.isArray(p.calls) && p.calls.length === g.balls && p.calls.every(function (t) { return !!TARGETS[t]; }) &&
        Array.isArray(p.hit) && p.hit.length <= g.balls && p.hit.every(function (b, i) { return b && isNum(b.n) && b.t === p.calls[i] && PTS[b.ring] === b.pts && isNum(b.long) && isNum(b.right); });
    });
    return fine ? g : null;
  }
  // Whose ball it is (his place in the list, or -1 when they've all been hit): somebody who's been told to go, or whoever's hit
  // the fewest, in the order they were tapped.
  function turn(g) {
    var best = -1, left = function (p) { return p && p.hit.length < g.balls; };
    if (g.over) return -1;
    if (isNum(g.up) && left(g.players[g.up])) return g.up;
    g.players.forEach(function (p, i) { if (left(p) && (best < 0 || p.hit.length < g.players[best].hit.length)) best = i; });
    return best;
  }
  // The target his next ball is at.
  function call(g, i) { var p = g.players[i]; return p && p.hit.length < g.balls ? TARGETS[p.calls[p.hit.length]] : null; }
  // His ball, that came down at (x, z). more: { club, carry, side, kind, id }. → the ball, as it's kept
  function add(g, i, x, z, more) {
    var t = call(g, i);
    if (!t || g.over) return null;
    var b = Object.assign({ n: count(g) + 1, t: t.i }, score(t, x, z), more);
    ['carry', 'side'].forEach(function (k) { if (isNum(b[k])) b[k] = tenth(b[k]); else delete b[k]; });
    g.players[i].hit.push(b);
    g.up = null;
    if (turn(g) < 0) g.over = true;
    return b;
  }
  function count(g) { return g.players.reduce(function (n, p) { return n + p.hit.length; }, 0); }
  // The last ball anybody hit: { i (whose), ball }, or null.
  function last(g) {
    var out = null;
    g.players.forEach(function (p, i) { var b = p.hit[p.hit.length - 1]; if (b && (!out || b.n > out.ball.n)) out = { i: i, ball: b }; });
    return out;
  }
  // Takes it back: it's his turn again, at the same target. → what last gave
  function back(g) {
    var l = last(g);
    if (!l) return null;
    g.players[l.i].hit.pop();
    g.up = l.i; g.over = false; delete g.early;
    return l;
  }
  // Enough for today: it's over as it stands.
  function stop(g) { if (!g.over) { g.over = true; g.early = true; } return g; }

  // ----- What it came to -----
  // Everybody's, best first: [{ i, id, name, pts, hit (balls), on (of them on the target), mid (in the middle), place (1 is first, and
  // level ones share it) }].
  function table(g) {
    var out = g.players.map(function (p, i) {
      return { i: i, id: p.id, name: p.name, hit: p.hit.length, pts: p.hit.reduce(function (n, b) { return n + b.pts; }, 0),
        on: p.hit.filter(function (b) { return b.ring > 0; }).length, mid: p.hit.filter(function (b) { return b.ring === 3; }).length };
    }).sort(function (a, b) { return b.pts - a.pts || a.i - b.i; });
    out.forEach(function (x) { x.place = 1 + out.filter(function (y) { return y.pts > x.pts; }).length; });
    return out;
  }
  // Which way a ball was off the middle: whichever it was more of.
  function way(b) { return Math.abs(b.long) >= Math.abs(b.right) ? (b.long < 0 ? 'short' : 'long') : b.right < 0 ? 'left' : 'right'; }
  // Which way the ones off the target missed, the usual way first: [['short', 3], ['right', 1]].
  function misses(hit) {
    var n = {};
    hit.forEach(function (b) { if (!b.ring) n[way(b)] = (n[way(b)] || 0) + 1; });
    return ['short', 'long', 'left', 'right'].filter(function (w) { return n[w]; }).map(function (w) { return [w, n[w]]; }).sort(function (a, b) { return b[1] - a[1]; });
  }
  // Whether every ball of somebody's was a real one.
  function real(p) { return p.hit.length > 0 && p.hit.every(function (b) { return b.kind === 'live'; }); }

  // ----- The games before -----
  // A game to keep in the list, and somebody's best with that many balls: real ones and swings on the phone each have their own,
  // because they aren't the same game.
  function small(g) {
    return { at: g.at, balls: g.balls, real: g.players.every(real), early: !!g.early, players: table(g).map(function (x) { return { id: x.id, name: x.name, pts: x.pts, on: x.on, hit: x.hit }; }) };
  }
  function bestKey(p, balls) { return (real(p) ? 'real-' : 'phone-') + balls; }
  // best: { 'real-10': { pts, at } … }. → the best it beat ({ pts, at }), 'first' when there was none, or null when it isn't a best.
  function newBest(best, g, id) {
    var p = g.players.filter(function (q) { return q.id === id; })[0];
    if (!p || p.hit.length < g.balls) return null;
    var k = bestKey(p, g.balls), pts = p.hit.reduce(function (n, b) { return n + b.pts; }, 0), was = best[k];
    if (!pts || (was && was.pts >= pts)) return null;
    best[k] = { pts: pts, at: g.at };
    return was || 'first';
  }

  // A real ball hit at a target well short of what its club usually carries (usual), and that came down well short of that
  // too, was a part swing: one of those says nothing about how far the club goes. (A full one that flew over it isn't.)
  function partSwing(yds, carry, usual) { return usual > 0 && yds < 0.85 * usual && carry < 0.9 * usual; }

  // ----- Words -----
  function yards(n, out) { return out ? n + (n === 1 ? ' yard' : ' yards') : n + (n === 1 ? ' yd' : ' yds'); }
  function andList(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function ballsSay(n) { return n + (n === 1 ? ' ball' : ' balls'); }
  function pointsSay(n) { return n + (n === 1 ? ' point' : ' points'); }
  // Where a ball came down, from the middle: "3 yds short and 4 right", "9 yds long", "on the flag". out: for saying out loud.
  function where(b, out) {
    var l = Math.round(Math.abs(b.long)), r = Math.round(Math.abs(b.right)), a = [];
    if (l) a.push(yards(l, out) + (b.long < 0 ? ' short' : ' long'));
    if (r) a.push((l ? r : yards(r, out)) + (b.right < 0 ? ' left' : ' right'));
    return a.join(' and ') || 'on the flag';
  }
  // What a ball came to, for the page: [the heading, the line under it].
  function ballSay(b) {
    var w = where(b);
    return [b.ring === 3 ? '100 points: in the middle' : b.ring ? pointsSay(b.pts) : 'Off the target', w === 'on the flag' ? 'It landed right on the flag.' : 'It landed ' + w + (b.ring ? ' of the middle.' : '.')];
  }
  // What pops up over where it came down: its points, or which way it missed and by how much.
  function pop(b) { return b.ring ? '+' + b.pts : Math.max(1, Math.round(Math.max(Math.abs(b.long), Math.abs(b.right)))) + ' ' + way(b); }
  // And out loud, where whoever's hitting can't see the screen.
  function speakBall(b) {
    var w = where(b, true);
    return (b.ring === 3 ? '100 points, in the middle' : (b.ring ? pointsSay(b.pts) : 'No points') + ', ' + w) + '.';
  }
  // Who's next and what at: "Leo, 125 yards, 6 iron." club: its name, or '' for none to suggest.
  function speakCall(g, i, club, first) {
    var t = call(g, i);
    if (!t) return '';
    return (g.players.length > 1 ? g.players[i].name + (first ? ' first' : '') : first ? 'First' : 'Next') + ', ' + yards(t.yds, true) + (club ? ', ' + club : '') + '.';
  }
  // How it ended, as a heading.
  function title(g) {
    var t = table(g), top = t.filter(function (x) { return x.place === 1; }), names = andList(top.map(function (x) { return x.name; }));
    if (t.length < 2) return pointsSay(t[0].pts) + (g.early ? ' from ' + ballsSay(t[0].hit) : '');
    if (g.early) return 'Stopped early: ' + names + (top.length > 1 ? ' were level' : ' was ahead');
    return top.length > 1 ? names + ' tie on ' + top[0].pts : names + ' wins by ' + (top[0].pts - t[1].pts);
  }
  // And out loud: everybody's points, so nobody has to walk over.
  function speakOver(g) {
    var t = table(g);
    if (t.length < 2) return 'That’s all of them. ' + pointsSay(t[0].pts) + ', ' + t[0].on + ' of ' + t[0].hit + ' on the target.';
    return 'That’s the game. ' + title(g).replace(/^Stopped early: /, '') + '. ' + t.map(function (x) { return x.name + ' ' + x.pts; }).join(', ') + '.';
  }
  // How somebody hit them: "7 of 10 on the target, 2 in the middle. Misses: 2 short, 1 right."
  function sum(p) {
    var n = p.hit.length, on = p.hit.filter(function (b) { return b.ring; }).length, mid = p.hit.filter(function (b) { return b.ring === 3; }).length, m = misses(p.hit);
    if (!n) return 'No balls hit.';
    return (on === n && n > 1 ? 'All ' + n : on ? on + ' of ' + n : 'None') + ' on the target' + (mid ? ', ' + mid + ' in the middle' : '') + '.' +
      (m.length ? (n - on === 1 ? ' The miss was ' + m[0][0] : ' Misses: ' + m.map(function (x) { return x[1] + ' ' + x[0]; }).join(', ')) + '.' : '');
  }

  // ----- The range -----
  // The ground it's all on, made the way js/courses.js has a real course's: each target's a hole of its own from the same tee, and
  // its outer ring is its green. It's flat, as a launch monitor's numbers take the ground to be, with nothing in the way, and
  // wide enough that only the wildest ball leaves it. `made` is for js/scene.js and the page: there's no map behind it to credit.
  var WIDE = 118, FAR = 335, BACK = -48, made = null;
  function course() {
    if (made) return made;
    var i, rows = [], nx = 62, nz = 86, holes = {};
    for (i = 0; i < nz; i++) rows.push('AA' + 'f'.repeat(nx - 1));   // (every height the same: js/game.js has how they're packed)
    function circle(t) { var p = []; for (var k = 0; k < 120; k++) { var a = 2 * Math.PI * k / 120; p.push([t.x + t.out * Math.cos(a), t.z + t.out * Math.sin(a)]); } return p; }
    function box(w, z0, z1, c) { return [[-w + c, z0], [w - c, z0], [w, z0 + c], [w, z1 - c], [w - c, z1], [-w + c, z1], [-w, z1 - c], [-w, z0 + c]]; }
    TARGETS.forEach(function (t) { holes[t.i + 1] = { line: [[0, 0], [t.x, t.z]], green: t.i, tees: { mat: { at: [0, 0], box: 0 } } }; });
    return (made = {
      id: 'target-range', name: 'Target range', made: true, tees: [{ id: 'mat', name: 'Mat' }],
      holes: TARGETS.map(function (t) { return { n: t.i + 1, par: 3, yds: { mat: t.yds }, note: '' }; }),
      map: {
        boundary: box(WIDE, BACK, FAR, 30), joins: [0, 1, 2, 3, 4, 5, 6, 7], greens: TARGETS.map(circle), bunkers: [], tees: [box(26, -7, 4, 2)], ranges: [], woods: [], paths: [], trees: [], treeKind: 'oak',
        fairways: [box(WIDE - 9, BACK + 8, FAR - 9, 26)], fairwaySpine: [[[0, BACK - 10], [0, FAR + 10]]], holes: holes
      },
      elev: { x0: -183, z0: -110, step: 6, nx: nx, nz: nz, base: 0, q: 0.1, rows: rows }
    });
  }

  return {
    TARGETS: TARGETS, RINGS: RINGS, PTS: PTS, BALLS: BALLS, MOST: MOST, score: score, reach: reach, clubFor: clubFor, calls: calls,
    newGame: newGame, readGame: readGame, turn: turn, call: call, add: add, count: count, last: last, back: back, stop: stop,
    table: table, misses: misses, real: real, small: small, bestKey: bestKey, newBest: newBest, partSwing: partSwing,
    where: where, ballSay: ballSay, pop: pop, speakBall: speakBall, speakCall: speakCall, title: title, speakOver: speakOver, sum: sum, pointsSay: pointsSay,
    course: course
  };
});
