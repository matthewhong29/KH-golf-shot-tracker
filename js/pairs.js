// GolfPairs: his swings and the balls they hit, put together. The phone's camera times and measures each swing
// (js/track.js, js/shaft.js); the range's screen, or a launch monitor's, says what each ball did. Nothing says which
// swing hit which ball but the time of day: the phone's clock to the second, the range's only to the minute, and the
// two clocks needn't agree. match() lines them up and says how sure it is of each pair, and only the sure ones count.
// (A launch monitor whose screen was being read at the time told each swing its ball there and then, js/balls.js: those are
// known, and there's nothing to line up.)
// Then found() sets the swings behind his good balls against the ones behind each kind of miss, the same club against
// itself, and says what's different when it's more than luck; week by week is trend(). ends() picks the best and the worst
// of one go at it, to look at side by side, and differ() says what was different about those two.
// The swings' numbers stay on this phone (golfTracker.v3.<player id>.swings): keep() makes one small, back() gives it to
// js/track.js again. No DOM, so the node tests use this file too. The page's part is in js/app.js ("Practice: swings
// and the balls they hit").
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./track.js'));
  else root.GolfPairs = factory(root.GolfCore, root.GolfTrack);
})(typeof self !== 'undefined' ? self : this, function (C, TRACK) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // ----- Which swing hit which ball -----
  var SURE = 0.95;               // how sure of a pair it has to be
  var CLOCKS = 360, STEP = 4;    // s: how far apart the two clocks can be, and how finely that's tried
  var SOFT = 1.5, OUT = 15;      // s: how sharp the edge of a ball's minute is, and how far past it is out of the question
  var SPARE = 30;                // s: how long before a run's first swing and after its last one the camera was watching, at least
  var SOON = 20, TWO = 10;       // s: swings this near together go together; nobody hits two balls within this
  // Two swings one soon after the other: most often he's practised it and then hit it, sometimes the other way about.
  // [the first a practice one or a ball's][the second]: how likely each is, against swings that have nothing to do with
  // one another.
  var AFTER = [[1.2, 1.6], [0.4, 1]];
  var AIR = 0.01;                // how often a swing at nothing looks as if a ball went, at least

  function edge(x) { return 1 / (1 + Math.exp(-x / SOFT)); }
  function lap(a, b, c, d) { return Math.max(0, Math.min(b, d) - Math.max(a, c)); }

  // swings: [{ at (seconds into the day, by the phone's clock), run (which run of the camera it's from; none for a day with
  // one), ball (true when the camera saw a ball go, false when it could see where one would lie and none went, null when it
  // couldn't tell) }], balls: [{ from, to }] (seconds into the day, by the range's clock, that it was hit between), both in
  // the order they happened.
  // → { pairs: [{ s, b (their places in the lists), p (how sure, 0 to 1) }], every pair it's at all likely to be, best first
  //   for each ball; clock (the range's clock less the phone's, seconds) }
  function match(swings, balls) {
    var n = swings.length, m = balls.length, none = { pairs: [], clock: 0 }, d, all = [];
    if (!n || !m) return none;
    // the day, once: gap[i] is whether the camera was on all through from swing i − 1 to swing i
    var W = m + 1, day = { n: n, m: m, W: W, swings: swings, balls: balls, on: [], F: new Float64Array((n + 1) * 2 * W), B: new Float64Array(2 * W), A: new Float64Array(2 * W), lo: new Int32Array(n + 1), hi: new Int32Array(n + 1), watched: 0 };
    swings.forEach(function (s, i) {
      day.on.push(i > 0 && s.run === swings[i - 1].run);
      day.watched += day.on[i] ? s.at - swings[i - 1].at : 2 * SPARE;
    });
    for (d = -CLOCKS; d <= CLOCKS; d += STEP) all.push(d);
    // How often he hits a ball, swings without one, and how many of the ones he hits the camera sees swung, and sees go,
    // aren't known. They're worked out from the day itself: from a guess, over again until they settle. It can't say by
    // itself that the camera saw most of them, though: a day where it saw none, and every swing was at nothing, fits the
    // minutes about as well. So that's taken as known, within limits.
    var mins = day.watched / 60, seen = 0.92, went = 0.8, stray = AIR, r = null, i, k, at = all, inside, hits;
    for (i = 0; i < 6; i++) {
      inside = r ? r.inside : Math.min(m, n);
      hits = r ? r.hits : Math.min(n, seen * inside);
      r = round(day, { hit: seen * (inside + 0.5) / mins, air: (n - hits + 0.5) / mins, lost: (1 - seen) * (inside + 0.5) / mins, went: went, stray: stray }, i === 5 ? all : at);
      if (!r) return none;
      if (!i) at = r.at;
      seen = clamp((r.hits + 18) / (r.inside + 20), 0.7, 0.98);
      // (stray: a swing with no ball in the list can have sent one off all the same, when somebody else had a go, or the
      // photos missed some)
      var saw = 1, could = 1.25, odd = 0.05, not = 5;
      for (k = 0; k < n; k++) if (swings[k].ball != null) { could += r.real[k]; not += 1 - r.real[k]; if (swings[k].ball) { saw += r.real[k]; odd += 1 - r.real[k]; } }
      went = clamp(saw / could, 0.02, 0.98);
      stray = clamp(odd / not, AIR, 0.95);
    }
    return { pairs: r.pairs.filter(function (x) { return x.p > 0.02; }).sort(function (a, b) { return a.b - b.b || b.p - a.p; }), clock: r.clock };
  }
  // How likely each pair is, at these rates, over every way the clocks can differ (at: the ones to try).
  function round(day, rate, at) {
    var all = [], top = -Infinity, m = day.m;
    at.forEach(function (d) {
      // (two clocks a long way apart are unlikely, but past a few minutes one's as unlikely as another)
      var w = way(day, rate, d);
      if (!w) return;
      w.like -= Math.min(6, Math.abs(d) / 45);
      w.d = d;
      all.push(w);
      top = Math.max(top, w.like);
    });
    if (!all.length) return null;
    var sum = 0, clock = 0, hits = 0, inside = 0, real = new Float64Array(day.n), seen = {}, pairs = [];
    all.forEach(function (w) { w.k = Math.exp(w.like - top); sum += w.k; });
    all.forEach(function (w) {
      var k = w.k / sum, i, p, v, id;
      if (k < 1e-4) return;
      clock += k * w.d;
      inside += k * w.inside;
      for (i = 0; i < w.pairs.length; i++) { p = w.pairs[i]; v = k * p.p; id = p.s * m + p.b; hits += v; real[p.s] += v; if (seen[id]) seen[id].p += v; else pairs.push(seen[id] = { s: p.s, b: p.b, p: v }); }
    });
    return { pairs: pairs, clock: clock, hits: hits, inside: inside, real: real, like: top + Math.log(sum) - (rate.hit + rate.air + rate.lost) * day.watched / 60, at: all.filter(function (w) { return w.k > 1e-9; }).map(function (w) { return w.d; }) };
  }
  // The same for one difference between the clocks (d: what the range's says less the phone's): every way of putting the two
  // lists in one order, added up from the front and from the back. Between one swing and the next go the balls the camera
  // missed; a swing is either a ball's, the next one's, or nobody's. F, B: how likely it is to have got this far with j
  // balls used, the last swing a practice one (0) or a ball's (1); only the js that could be are looked at (lo to hi).
  function way(day, rate, d) {
    var n = day.n, m = day.m, W = day.W, sw = day.swings, balls = day.balls, F = day.F, lo = day.lo, hi = day.hi, i, j, c, k, v, h, e, o, q, like = 0, big, l = 0, u = 0;
    for (i = 0; i < n; i++) {
      v = sw[i].at + d;
      while (l < m && balls[l].to < v - OUT) l++;
      while (u < m && balls[u].from < v + OUT) u++;
      lo[i] = l; hi[i] = u;
    }
    lo[n] = hi[n] = m;
    // a ball it missed, hit between swing i − 1 and swing i: as many as there's room for in its minute (while the camera
    // was off, he hits them at his usual rate)
    function lost(i, j) {
      var b = balls[j], x = i ? sw[i - 1].at + d : -Infinity, y = i < n ? sw[i].at + d : Infinity, a = Math.max(b.from, x), z = Math.min(b.to, y);
      if (z <= a) return 0;
      if (day.on[i]) return rate.lost * (z - a) / 60;
      var seen = Math.min(z - a, lap(a, z, x, x + SPARE) + lap(a, z, y - SPARE, y));
      return (rate.lost * seen + (rate.hit + rate.lost) * (z - a - seen)) / 60;
    }
    function fits(i, j) { var x = sw[i].at + d, b = balls[j]; return x < b.from - OUT || x > b.to + OUT ? 0 : edge(x - b.from) * edge(b.to - x); }
    function air(i) { var s = sw[i].ball; return rate.air * (s == null ? 1 : s ? rate.stray : 1 - rate.stray); }
    function hit(i) { var s = sw[i].ball; return rate.hit * (s == null ? 1 : s ? rate.went : 1 - rate.went); }
    function next(i, was, is) { var g = i ? sw[i].at - sw[i - 1].at : Infinity; return g > SOON ? 1 : was && is && g < TWO ? 0.01 : AFTER[was][is]; }

    // from the front
    for (j = 0; j <= hi[0]; j++) F[j] = F[W + j] = 0;
    F[0] = 1;
    for (i = 0; i <= n; i++) {
      o = i * 2 * W;
      for (j = i ? lo[i - 1] : 0; j < hi[i]; j++) {
        if (!F[o + j] && !F[o + W + j]) continue;
        k = lost(i, j);
        if (k) { F[o + j + 1] += F[o + j] * k; F[o + W + j + 1] += F[o + W + j] * k; }
      }
      if (i === n) break;
      q = o + 2 * W;
      for (j = lo[i]; j <= Math.max(hi[i] + 1, hi[i + 1]) && j <= m; j++) F[q + j] = F[q + W + j] = 0;
      big = 0;
      for (j = lo[i]; j <= hi[i]; j++) {
        var f0 = F[o + j], f1 = F[o + W + j];
        if (!f0 && !f1) continue;
        v = F[q + j] += air(i) * (f0 * next(i, 0, 0) + f1 * next(i, 1, 0));
        if (v > big) big = v;
        if (j < m && (e = fits(i, j))) { v = F[q + W + j + 1] += hit(i) * e * (f0 * next(i, 0, 1) + f1 * next(i, 1, 1)); if (v > big) big = v; }
      }
      if (!big) return null;
      for (j = lo[i]; j <= hi[i] + 1 && j <= m; j++) { F[q + j] /= big; F[q + W + j] /= big; }
      like += Math.log(big);
    }
    o = n * 2 * W;
    var Z = F[o + m] + F[o + W + m];
    if (!Z) return null;
    // from the back: every way on from there to the end
    var B = day.B, A = day.A, pairs = [], inside = 0;
    B.fill(0);
    B[m] = B[W + m] = 1;
    for (i = n; i >= 0; i--) {
      for (j = hi[i] - 1; j >= (i ? lo[i - 1] : 0); j--) if (B[j + 1] || B[W + j + 1]) { k = lost(i, j); if (k) { B[j] += B[j + 1] * k; B[W + j] += B[W + j + 1] * k; } }
      if (!i) break;
      o = (i - 1) * 2 * W;
      A.fill(0);
      var sum = 0, from = pairs.length;
      big = 0;
      for (j = lo[i - 1]; j <= hi[i - 1]; j++) {
        e = j < m && B[W + j + 1] ? fits(i - 1, j) : 0;
        for (c = 0; c < 2; c++) {
          h = e ? B[W + j + 1] * hit(i - 1) * e * next(i - 1, c, 1) : 0;
          v = A[c * W + j] = B[j] * air(i - 1) * next(i - 1, c, 0) + h;
          if (v > big) big = v;
          k = F[o + c * W + j];
          sum += k * v;
          if (h && k) pairs.push({ s: i - 1, b: j, p: k * h });
        }
      }
      if (!sum) return null;
      for (k = from; k < pairs.length; k++) pairs[k].p /= sum;
      for (j = lo[i - 1]; j <= hi[i - 1]; j++) { A[j] /= big; A[W + j] /= big; }
      e = B; B = A; A = e;
    }
    // how many of the balls were hit while it was watching
    for (j = 0, i = 0; j < m; j++) {
      var b = balls[j], x = b.from - d, y = b.to - d;
      while (i < n && sw[i].at + SPARE < x) i++;
      for (k = i, v = 0; k < n && sw[k].at - SPARE < y; k++) v += day.on[k] ? lap(x, y, sw[k - 1].at, sw[k].at) : lap(x, y, sw[k].at - SPARE, sw[k].at) + (k ? lap(x, y, sw[k - 1].at, sw[k - 1].at + SPARE) : 0);
      if (k === n) v += lap(x, y, sw[n - 1].at, sw[n - 1].at + SPARE);
      inside += Math.min(1, v / (y - x));
    }
    return { like: like + Math.log(Z), pairs: pairs, inside: inside };
  }

  // ----- One swing's numbers, kept small -----
  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function nums(l) { return l.map(function (v) { return isNum(v) ? r1(v) : null; }); }
  // m: js/track.js's numbers for it; at: when he hit it, in seconds into the day; ball: whether js/shaft.js saw a ball go
  // (null when it couldn't make the club out, so couldn't say); hit: the ball itself, when a launch monitor's screen was being
  // read as he hit it (js/balls.js), as a session keeps one. A few of its numbers are enough to know it by.
  function keep(m, at, ball, hit) {
    var k = { at: r1(at), v: m.view, b: r2(m.tempo.back), d: r2(m.tempo.down) };
    if (hit) { k.hit = { t: hit.time, c: hit.club, y: hit.carry_yds }; if (isNum(hit.offline_ft)) k.hit.o = hit.offline_ft; if (isNum(hit.ball_speed_mph)) k.hit.s = hit.ball_speed_mph; }
    if (m.slow) k.slow = 1;
    if (m.short) k.short = 1;
    if (m.club) k.club = 1;
    if (ball != null) k.ball = ball ? 1 : 0;
    if (m.head) k.head = nums([m.head.top, m.head.hit, m.head.up, m.head.upTop]);
    if (m.hips) k.hips = nums([m.hips.back, m.hips.top, m.hips.hit, m.hips.end, m.hips.feet]);
    if (m.lean) { k.lean = nums([m.lean.top, m.lean.hit]); k.seat = r1(m.seat); }
    if (m.plane) k.plane = nums([m.plane.back, m.plane.down, m.plane.over]);
    return k;
  }
  // The other way: what js/track.js's checks() reads, with his height (tall, inches, or none).
  function back(k, tall) {
    var h = k.head, p = k.hips, l = k.lean, q = k.plane, m = { view: k.v, tempo: { back: k.b, down: k.d, ratio: k.b / k.d }, slow: !!k.slow, short: !!k.short, address: k.v && h ? { height: tall > 0 ? tall : 69 } : null };
    if (h) m.head = { top: h[0], hit: h[1], up: h[2], upTop: h[3] };
    if (p) m.hips = { back: p[0], top: p[1], hit: p[2], end: p[3], feet: p[4] };
    if (l) { m.lean = { top: l[0], hit: l[1] }; m.seat = k.seat; }
    if (q) m.plane = { back: q[0], down: q[1], over: q[2] };
    return m;
  }
  // The ball kept with a swing, as a shot; null when that isn't what's there.
  function hitOf(h) {
    var num = function (v) { return v === undefined || isNum(v); };
    return h && typeof h === 'object' && /^\d\d:\d\d$/.test(h.t) && typeof h.c === 'string' && h.c && isNum(h.y) && num(h.o) && num(h.s) ? { time: h.t, club: h.c, carry_yds: h.y, offline_ft: isNum(h.o) ? h.o : null, ball_speed_mph: isNum(h.s) ? h.s : null } : null;
  }
  // What's kept, from storage: { runs: [{ id, date, tall, list: [keep()'s, in time order] }] }, a run for each time the
  // tracker was open. What isn't one is left out, whatever's in there.
  function runs(o) {
    var row = function (l, n) { return l == null || Array.isArray(l) && l.length === n && l.every(function (v) { return v === null || isNum(v); }); };
    return (o && Array.isArray(o.runs) ? o.runs : []).filter(function (r) { return r && r.id && /^\d{4}-\d\d-\d\d$/.test(r.date) && Array.isArray(r.list); }).map(function (r) {
      return { id: r.id, date: r.date, tall: r.tall > 0 ? r.tall : null, list: r.list.filter(function (k) {
        return k && isNum(k.at) && k.b > 0 && k.d > 0 && ['face', 'line', ''].indexOf(k.v) >= 0 && row(k.head, 4) && row(k.hips, 5) && row(k.lean, 2) && row(k.plane, 3) && (k.v !== 'face' || k.head && k.hips) && (k.v !== 'line' || k.head && k.lean && isNum(k.seat));
      }).map(function (k) { return !('hit' in k) || hitOf(k.hit) ? k : Object.assign({}, k, { hit: undefined }); }).sort(function (a, b) { return a.at - b.at; }) };
    }).filter(function (r) { return r.list.length; });
  }
  // This run's swings put in with the rest (none of them: it's taken out), the oldest going once there are too many.
  var MOST = 1500;
  function put(o, run) {
    var l = runs(o).filter(function (r) { return r.id !== run.id; }), n = 0;
    if (run.list.length) l.push(run);
    l.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id; });
    return { runs: l.reverse().filter(function (r) { n += r.list.length; return n <= MOST || n === r.list.length; }).reverse() };
  }

  // ----- A day: his swings, and what each one's ball did -----
  // The balls of a day's sessions that have a time, in the order he hit them. A minute is all the range's screen says.
  function ballsOf(sessions) {
    var out = [];
    (sessions || []).forEach(function (s) {
      C.sessionShots(s).forEach(function (x, i) {
        var t = /^(\d\d?):(\d\d)$/.exec(x.time || ''), at = t && 60 * (60 * +t[1] + +t[2]);
        if (t) out.push({ from: at, to: at + 60, shot: x, session: s, i: i });
      });
    });
    return out.sort(function (a, b) { return a.from - b.from || a.i - b.i; });
  }
  // What came of each ball: 'good' (solid, and within 10 yds of the line: the page's own rule), 'left', 'right', or 'miss'
  // (a likely mis-hit). One with no side is judged on its strike alone. Warm-ups and half swings aren't judged. → Map
  function kinds(sessions) {
    var mis = C.sessionMishits(sessions), easy = C.sessionPractice(sessions), out = new Map(), far = C.GOALS.lineFt;
    sessions.forEach(function (s) {
      C.sessionShots(s).forEach(function (x) {
        if (easy.has(x)) return;
        out.set(x, mis.has(x) ? 'miss' : !isNum(x.offline_ft) || Math.abs(x.offline_ft) <= far ? 'good' : x.offline_ft < 0 ? 'left' : 'right');
      });
    });
    return out;
  }
  // One day: runs (its runs), sessions (its sessions). → { date, swings: [{ k, m, run, ball: { shot, session, kind } or
  // null, maybe: true when it's one of the day's balls, but which one isn't sure, told: true in a run where a launch monitor
  // said which swing hit what }], shots (how many he hit), n (the ones with a time, which are all that can be matched), sure
  // (how many swings' balls are known), clock (the range's clock less the phone's, seconds) }
  // A ball he was told of as he hit it goes on its swing for certain (session and kind are null until it's in one of his
  // sessions), and the other swings of a run like that had none: the screen was being read, and nothing came. Only the other
  // runs' are lined up by the times, with what's left.
  function day(list, sessions) {
    var sw = [], balls = ballsOf(sessions), timed = balls.length, kind = timed ? kinds(sessions) : null, sure = 0, told = {}, rest, r, some = {};
    list.forEach(function (run) { run.list.forEach(function (k) { if (k.hit) told[run.id] = true; sw.push({ k: k, m: back(k, run.tall), run: run.id, at: k.at, ball: null, maybe: false, told: false }); }); });
    sw.sort(function (a, b) { return a.at - b.at; });
    sw.forEach(function (x) {
      x.told = !!told[x.run];
      var h = hitOf(x.k.hit), s = h && C.ballIn(h, balls.map(function (b) { return b.shot; })), i = s ? balls.findIndex(function (b) { return b.shot === s; }) : -1, b = i < 0 ? null : balls.splice(i, 1)[0];
      if (!h) return;
      x.ball = b ? { shot: b.shot, session: b.session, kind: kind.get(b.shot) || null } : { shot: h, session: null, kind: null };
      sure++;
    });
    rest = sw.filter(function (x) { return !x.told; });
    r = match(rest.map(function (x) { return { at: x.at, run: x.run, ball: x.k.ball == null ? null : !!x.k.ball }; }), balls);
    r.pairs.forEach(function (p) {
      some[p.s] = (some[p.s] || 0) + p.p;
      if (p.p < SURE) return;
      var b = balls[p.b];
      rest[p.s].ball = { shot: b.shot, session: b.session, kind: kind.get(b.shot) || null };
      sure++;
    });
    rest.forEach(function (x, i) { x.maybe = !x.ball && some[i] > 0.5; });
    return { date: list.length ? list[0].date : null, swings: sw, shots: (sessions || []).reduce(function (n, s) { return n + C.sessionShots(s).length; }, 0), n: timed, sure: sure, clock: r.clock };
  }

  // ----- What his good ones have in common -----
  // What's set against what, from each side. of: the number; least: the least difference that's worth a word, in inches (or
  // degrees, or points of tempo); say: the sentence, with how much and which way it is on the misses; more, less: the fault
  // in js/track.js's WHY that it is, when it is one.
  function plane(m) { var z = clamp(m.address.height / 71, 0.7, 1.1), q = m.plane; return q && q.back <= 30 * z && q.back >= -28 * z ? q.over : null; }
  var UP = { id: 'up', name: 'Head up at impact', of: function (m) { return m.head.up; }, least: 0.8, say: 'At impact, your head was {n} {way}', way: ['higher', 'lower'], more: 'up', less: 'dip' };
  var TEMPO = { id: 'tempo', name: 'Tempo', of: function (m) { return m.slow ? null : m.tempo.ratio; }, least: 0.3, say: 'Your tempo was {bad}, against {good}', more: null, less: null };
  var LOOKS = {
    face: [UP,
      { id: 'ahead', name: 'Head toward the target at impact', of: function (m) { return m.head.hit; }, least: 0.8, say: 'At impact, your head was {n} {way} the target', way: ['closer to', 'farther from'], more: 'ahead', less: null },
      { id: 'drift', name: 'Head back at the top', of: function (m) { return -m.head.top; }, least: 0.8, say: 'Going back, your head went {n} {way} back', way: ['farther', 'less far'], more: 'drift', less: 'over' },
      { id: 'sway', name: 'Hips back at the top', of: function (m) { return m.hips.back; }, least: 1, say: 'Going back, your hips slid {n} {way}', way: ['farther', 'less'], more: 'sway', less: null },
      { id: 'hips', name: 'Hips toward the target at impact', of: function (m) { return m.hips.hit; }, least: 1, say: 'At impact, your hips were {n} {way} the target', way: ['closer to', 'farther from'], more: 'slide', less: 'hang' },
      { id: 'finish', name: 'Short of your front foot at the finish', of: function (m) { return m.hips.feet; }, least: 1, say: 'You finished with your hips {n} {way} your front foot', way: ['farther from', 'closer to'], more: 'fall', less: null },
      TEMPO],
    line: [
      { id: 'lean', name: 'Stood up by impact', deg: true, of: function (m) { return m.lean.hit; }, least: 2, say: 'By impact, you’d stood up {n} {way}', way: ['more', 'less'], more: 'stood', less: null },
      { id: 'leanTop', name: 'Stood up at the top', deg: true, of: function (m) { return m.lean.top; }, least: 2, say: 'Going back, you stood up {n} {way}', way: ['more', 'less'], more: 'stoodTop', less: null },
      { id: 'seat', name: 'Hips toward the ball', of: function (m) { return m.seat; }, least: 1, say: 'By impact, your hips were {n} {way} the ball', way: ['closer to', 'farther from'], more: 'thrust', less: null },
      UP,
      { id: 'plane', name: 'Club down over the way back', of: plane, least: 1.2, say: 'Coming down, your club was {n} {way} against the way it went back', way: ['higher', 'lower'], more: 'top', less: null },
      Object.assign({}, TEMPO, { least: 0.5 })]
  };
  // Each of them in a few words, more of it on the misses (+) or less (-).
  var LINES = { 'up+': 'head comes up', 'up-': 'head drops', 'ahead+': 'head gets ahead', 'ahead-': 'head hangs back', 'drift+': 'head drifts back', 'drift-': 'head stays forward', 'sway+': 'hips sway back', 'sway-': 'hips turn less', 'hips+': 'hips slide', 'hips-': 'hips hang back', 'finish+': 'finish falls short', 'finish-': 'finish too far forward',
    'lean+': 'you stand up', 'lean-': 'you stay down', 'leanTop+': 'you stand up early', 'leanTop-': 'you bend over more', 'seat+': 'hips move in', 'seat-': 'hips pull away', 'plane+': 'over the top', 'plane-': 'club drops under', 'tempo+': 'slow going back', 'tempo-': 'quick going back' };
  var KINDS = { right: 'When it goes right', left: 'When it goes left', miss: 'When you mis-hit it', all: 'When you miss' };
  // How many of each there have to be, and how unlikely it has to be that it's luck. (There are about 25 comparisons from
  // each side, so one in 20 would turn something up nearly every time.)
  var GOOD = 8, BAD = 5, LUCK = 0.005;

  function normal(z) { // how often luck alone is as far out as this, either way (Abramowitz and Stegun, 7.1.26)
    var x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
    return t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  }
  // Is a number different on the misses (bad: true) than on his good ones? Ranked against each other a club and a run at a
  // time, then added up (van Elteren's test), so neither a day the phone stood somewhere else nor a club he swings his
  // own way can pass for a difference. list: [{ v, bad, group }] → { good, bad (how many), d (how much bigger on the
  // misses: the middle of every one against every other), p (how likely as luck) } or null
  function apart(list) {
    var by = {}, z = 0, w = 0, n = [0, 0], gaps = [];
    list.forEach(function (x) { if (isNum(x.v)) (by[x.group] = by[x.group] || [[], []])[x.bad ? 1 : 0].push(x.v); });
    Object.keys(by).forEach(function (g) {
      var a = by[g][0], b = by[g][1], N = a.length + b.length, all, sum = 0, ties = 0, i, j;
      if (!a.length || !b.length) return;
      n[0] += a.length; n[1] += b.length;
      b.forEach(function (y) { a.forEach(function (x) { gaps.push(y - x); }); });
      all = a.map(function (v) { return [v, 0]; }).concat(b.map(function (v) { return [v, 1]; })).sort(function (x, y) { return x[0] - y[0]; });
      for (i = 0; i < N; i = j) {
        for (j = i; j < N && all[j][0] === all[i][0]; j++);
        ties += Math.pow(j - i, 3) - (j - i);
        for (var q = i; q < j; q++) if (all[q][1]) sum += (i + j + 1) / 2;
      }
      z += (sum - b.length * (N + 1) / 2) / (N + 1);
      w += a.length * b.length / 12 * (N + 1 - ties / (N * (N - 1))) / ((N + 1) * (N + 1));
    });
    return gaps.length && w > 0 ? { good: n[0], bad: n[1], d: C.median(gaps), p: normal(z / Math.sqrt(w)) } : null;
  }

  // Every swing whose ball is known, from all the days (day()'s): the ones that say something. A half swing isn't one of
  // his full ones, so it's left out.
  function known(days) {
    var out = [];
    days.forEach(function (d) { d.swings.forEach(function (x) { if (x.ball && x.ball.kind && x.m.address && !x.m.short) out.push({ m: x.m, view: x.m.view, kind: x.ball.kind, group: x.run + '|' + x.ball.shot.club }); }); });
    return out;
  }
  // → { n: { good, left, right, miss }, views: [{ view, n, typical (typical()'s words), finds: [{ kind, title, good, bad, lines: [{ id, text, go, drills }] }],
  //   few: true when there aren't enough of them yet to say }] }
  function found(days) {
    var all = known(days), count = function (l) { var n = { good: 0, left: 0, right: 0, miss: 0 }; l.forEach(function (x) { n[x.kind]++; }); return n; };
    return { n: count(all), views: ['face', 'line'].map(function (view) {
      var list = all.filter(function (x) { return x.view === view; }), n = count(list), bad = n.left + n.right + n.miss, by = {};
      LOOKS[view].forEach(function (t) {
        var best = null;
        Object.keys(KINDS).forEach(function (kind) {
          var r = apart(list.filter(function (x) { return x.kind === 'good' || kind === 'all' || x.kind === kind; }).map(function (x) { return { v: t.of(x.m), bad: x.kind !== 'good', group: x.group }; }));
          // (one kind of miss says more than all of them together, so they only win when they're much surer)
          if (r && r.good >= GOOD && r.bad >= BAD && r.p < LUCK && Math.abs(r.d) >= t.least && (!best || r.p < best.p * (kind === 'all' ? 0.1 : 1))) best = { kind: kind, p: r.p, r: r };
        });
        if (!best) return;
        var g = by[best.kind] = by[best.kind] || { kind: best.kind, title: KINDS[best.kind], good: 0, bad: 0, p: 1, lines: [] };
        g.good = Math.max(g.good, best.r.good); g.bad = Math.max(g.bad, best.r.bad); g.p = Math.min(g.p, best.p);
        g.lines.push(Object.assign({ p: best.p }, line(t, best.r, list)));
      });
      var finds = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.p - b.p; });
      finds.forEach(function (g) { g.lines.sort(function (a, b) { return a.p - b.p; }); });
      return { view: view, n: n, typical: typical(list), finds: finds, few: n.good < GOOD || Math.max(n.left, n.right, n.miss, bad) < BAD };
    }).filter(function (v) { return v.n.good + v.n.left + v.n.right + v.n.miss; }) };
  }
  // One difference, in words, and what to do about it.
  function line(t, r, list) {
    var up = r.d > 0, k = up ? t.more : t.less, why = k && TRACK.WHY[k], tempo = t.id === 'tempo';
    var good = tempo ? C.median(list.filter(function (x) { return x.kind === 'good' && !x.m.slow; }).map(function (x) { return t.of(x.m); })) : null;
    var go = tempo ? (up ? 'Keep your backswing moving, the way you do on your good ones.' : 'Give your backswing a little more time, the way you do on your good ones.') : why ? why[2] : 'Match your good ones there.';
    return { id: t.id, up: up, k: k, text: words(t, r.d, good, 'on your good ones'), go: go, drills: why ? why[3] : [] };
  }
  // d: how much more of it there was on the miss. good: the number itself on the good ones, for the tempo. on: what it's against.
  function words(t, d, good, on) {
    var n = Math.max(1, Math.round(Math.abs(d)));
    if (t.id === 'tempo') return t.say.replace('{bad}', (good + d).toFixed(1) + ' to 1').replace('{good}', good.toFixed(1)) + ' ' + on + '.';
    return t.say.replace('{n}', t.deg ? 'about ' + n + '°' : n === 1 ? 'about an inch' : 'about ' + n + ' inches').replace('{way}', t.way[d > 0 ? 0 : 1]) + ' than ' + on + '.';
  }
  // His typical good one from one side, in words: the middle of each number over all of them. → '' when there are too few
  function typical(list) {
    var l = list.filter(function (x) { return x.kind === 'good'; }), f = l[0] && l[0].view === 'face', out;
    var mid = function (of) { var v = l.map(function (x) { return of(x.m); }).filter(isNum); return v.length >= 3 ? C.median(v) : null; }, inch = function (v) { var n = Math.max(1, Math.round(Math.abs(v))); return n === 1 ? 'about an inch' : 'about ' + n + ' inches'; };
    if (l.length < GOOD) return '';
    var t = mid(TEMPO.of), up = mid(UP.of), head = Math.abs(up) < 0.75 ? 'your head level' : 'your head ' + inch(up) + (up > 0 ? ' up' : ' down') + ' at impact';
    if (f) {
      var a = mid(function (m) { return m.hips.back; }), b = mid(function (m) { return m.hips.hit; }), e = mid(function (m) { return m.hips.feet; });
      out = [head, (a < 0.75 ? 'your hips staying put going back' : 'your hips going back ' + inch(a)) + (b > 0.5 ? ', then ' + inch(b) + ' forward by impact' : ''), e === null ? '' : e < 4 ? 'a finish on your front foot' : 'a finish ' + inch(e) + ' short of your front foot'];
    } else {
      var n = mid(function (m) { return m.lean.hit; }), s = mid(function (m) { return m.seat; }), o = mid(plane);
      out = [n < 3 ? 'your back angle kept' : 'your back about ' + Math.round(n) + '° straighter by impact', s < 0.75 ? 'your hips back where they started' : 'your hips ' + inch(s) + ' closer to the ball at impact', head,
        o === null ? '' : Math.abs(o) <= 2.5 ? 'your club coming down the way it went back' : 'your club coming down ' + inch(o) + (o > 0 ? ' over' : ' under') + ' the way it went back'];
    }
    out = (t ? ['a tempo of ' + t.toFixed(1) + ' to 1'] : []).concat(out.filter(Boolean));
    return out.slice(0, -1).join(', ') + ' and ' + out[out.length - 1];
  }
  // The middle number of each kind, for the table: [{ view, kinds: [[kind, how many]], rows: [{ id, name, deg, at: [one a kind,
  // or null] }] }], for the kinds there are enough of.
  function numbers(days) {
    var all = known(days);
    return ['face', 'line'].map(function (view) {
      var list = all.filter(function (x) { return x.view === view; }), ks = ['good', 'left', 'right', 'miss'].map(function (k) { return [k, list.filter(function (x) { return x.kind === k; })]; }).filter(function (k) { return k[1].length >= BAD; });
      return { view: view, kinds: ks.map(function (k) { return [k[0], k[1].length]; }), rows: LOOKS[view].map(function (t) {
        return { id: t.id, name: t.name, deg: !!t.deg, at: ks.map(function (k) { var v = k[1].map(function (x) { return t.of(x.m); }).filter(isNum); return v.length >= 3 ? C.median(v) : null; }) };
      }).filter(function (r) { return r.at.some(isNum); }) };
    }).filter(function (v) { return v.kinds.length && v.kinds[0][0] === 'good'; });
  }

  // ----- His best one and his worst, side by side -----
  // From one time the camera was open: list is its swings, in the order he hit them, each { ball (its numbers: club,
  // carry_yds, offline_ft …, or null), m (the swing's), part (the ball was meant to go short), aim (the yards to the target,
  // when it was hit at one) }. Each club goes by itself, and so does each side it was filmed from, because two swings with
  // different clubs, or seen from different sides, are never alike. The best and the worst go by the rule the shot replay ranks
  // a club's shots by (js/core.js, bestShots): the yards it came up short of his pure strike with the club, and the yards it was
  // off line. full(club): that carry, or null while there's nothing to go by, and then it's the longest of these. At a target
  // it's how far from that it came down. A part swing, or a slow one, was meant to go shorter, so it isn't one of them. Nor is a
  // ball whose side wasn't read ever his best: nobody knows where it went.
  // → [{ club, view, n (how many balls), best, worst (their places in the list), near (true when there's next to nothing between
  // them) }], the club he hit most first
  function ends(list, full) {
    var by = {}, out = [];
    list.forEach(function (x, i) {
      var r = x.ball, k;
      if (!r || !r.club || !isNum(r.carry_yds) || x.part || x.m.slow || x.m.short) return;
      k = r.club + '|' + (x.m.view || '');
      (by[k] = by[k] || { club: r.club, view: x.m.view || null, l: [] }).l.push({ i: i, r: r, aim: x.aim, side: isNum(r.offline_ft) });
    });
    Object.keys(by).forEach(function (k) {
      var g = by[k], l = g.l, far = Math.max.apply(null, l.map(function (x) { return x.r.carry_yds; })), to = full ? full(g.club) : null, best, worst;
      if (l.length < 2) return;
      if (!isNum(to)) to = far;
      l.forEach(function (x) { x.d = (isNum(x.aim) ? Math.abs(x.aim - x.r.carry_yds) : Math.max(0, to - x.r.carry_yds)) + (x.side ? Math.abs(x.r.offline_ft) / 3 : 0); });
      l.sort(function (a, b) { return a.d - b.d || (b.r.ball_speed_mph || 0) - (a.r.ball_speed_mph || 0) || a.i - b.i; });
      best = l.filter(function (x) { return x.side; })[0] || l[0];
      worst = l.filter(function (x) { return x !== best; }).pop();
      out.push({ club: g.club, view: g.view, n: l.length, best: best.i, worst: worst.i, near: worst.d - best.d < Math.max(5, 0.08 * far) });
    });
    return out.sort(function (a, b) { return b.n - a.n || Math.max(b.best, b.worst) - Math.max(a.best, a.worst); });
  }
  // What was different about the worst of two, from what the camera measured of each: the biggest difference first, and only
  // what's farther apart than its numbers can be out (twice what it takes over many swings, where that evens out).
  // → [{ id, up, text }]
  function differ(good, bad) {
    if (good.view !== bad.view) return [];
    return (LOOKS[good.view] || [Object.assign({}, TEMPO, { least: 0.5 })]).map(function (t) {
      var a = t.of(good), b = t.of(bad), d = b - a;
      return isNum(a) && isNum(b) && Math.abs(d) >= 2 * t.least ? { id: t.id, up: d > 0, text: words(t, d, a, 'on your best one'), by: Math.abs(d) / t.least } : null;
    }).filter(Boolean).sort(function (a, b) { return b.by - a.by; }).map(function (x) { return { id: x.id, up: x.up, text: x.text }; });
  }

  // ----- His swing, day by day -----
  // From what each time the tracker was open came to (js/app.js keeps it: [{ date, n, timed, tempo: { mean, low, high }, rows:
  // [{ id, view, name, good, of }] }]), its last few days. → { days: [{ date, n, tempo (its average, or null) }], rows: [{ id, view,
  // name, at: [{ good, of } or null, one a day], now (the last of them), was (the days before it, together), way: 'up' or
  // 'down' when it's changed by more than luck would (as LUCK is, above), else '' }] }
  var SHOWN = 10, ENOUGH = 3, SOME = 5, MOVED = 2.8;
  function trend(sessions) {
    var by = {}, days = [], rows = [];
    (sessions || []).forEach(function (s) {
      var d = by[s.date];
      if (!d) days.push(d = by[s.date] = { date: s.date, n: 0, timed: 0, sum: 0, rows: {} });
      d.n += s.n;
      if (s.tempo && s.timed) { d.timed += s.timed; d.sum += s.timed * s.tempo.mean; }
      (s.rows || []).forEach(function (r) {
        var k = r.view + ' ' + r.id, o = d.rows[k] = d.rows[k] || { good: 0, of: 0 };
        o.good += r.good; o.of += r.of;
        if (!rows.some(function (x) { return x.key === k; })) rows.push({ key: k, id: r.id, view: r.view, name: r.name });
      });
    });
    days = days.sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(-SHOWN);
    var order = { face: ['head', 'back', 'hit', 'end'], line: ['lean', 'seat', 'head', 'plane'] };
    return { days: days.map(function (d) { return { date: d.date, n: d.n, tempo: d.timed ? d.sum / d.timed : null }; }), rows: rows.map(function (r) {
      var at = days.map(function (d) { var o = d.rows[r.key]; return o && o.of >= ENOUGH ? o : null; }), i = at.length, now = null, was = { good: 0, of: 0 }, way = '';
      while (i-- && !(now = at[i]));
      at.forEach(function (o, j) { if (o && j < i) { was.good += o.good; was.of += o.of; } });
      if (now && now.of >= SOME && was.of >= SOME) {
        var p = (now.good + was.good + 1) / (now.of + was.of + 2), z = (now.good / now.of - was.good / was.of) / Math.sqrt(p * (1 - p) * (1 / now.of + 1 / was.of));
        way = z >= MOVED ? 'up' : z <= -MOVED ? 'down' : '';
      }
      return { id: r.id, view: r.view, name: r.name, at: at, now: now, last: now ? days[i].date : null, was: was.of ? was : null, way: way };
    }).filter(function (r) { return r.now; }).sort(function (a, b) { return a.view === b.view ? order[a.view].indexOf(a.id) - order[b.view].indexOf(b.id) : a.view < b.view ? -1 : 1; }) };
  }

  return { SURE: SURE, MOST: MOST, GOOD: GOOD, BAD: BAD, KINDS: KINDS, LINES: LINES, LOOKS: LOOKS, match: match, keep: keep, back: back, runs: runs, put: put, ballsOf: ballsOf, kinds: kinds, day: day, apart: apart, found: found, numbers: numbers, ends: ends, differ: differ, trend: trend };
});
