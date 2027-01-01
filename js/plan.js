// GolfPlan: the range plan for a trip (Practice, "Range plan"). It fills a bucket from the
// player's latest numbers: a warm-up, the club that needs work (its drill, then full swings), one
// wedge's three swing lengths for the wedge matrix, clubs with no recent numbers, and the combine.
// The page takes him through it a step at a time and notes when each step started and ended. The
// range screen's list gives a time and a club for every shot and nothing else, so those times are
// what tells one 9:00 wedge swing from the next (`marks`). No DOM: the tests and
// scripts/photo-read.js load it too.
//
// A step: { kind, club, balls } plus what its balls are marked with once they're shots: partial (a
// warm-up, a half-swing drill or a wedge swing, kept out of the full-swing numbers), swing (the
// wedge matrix's length) and target_yds (a combine target). kind is 'warm', 'drill' (drill: its key
// in js/tips.js), 'full', 'wedge', 'fresh' (a club with no recent numbers) or 'target'. A step
// that's been hit has from and to as well, by the phone's clock: "HH:MM:SS".
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GolfPlan = factory(root.GolfCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  var SIZES = [40, 60, 80, 100];
  var STALE_DAYS = 42;   // numbers older than this want bringing up to date (Practice's grey ones)
  var SPARE = 4;         // a plan may run this many balls over the bucket he picked
  var KEEP = 12;         // plans kept in the data file
  var KINDS = ['warm', 'drill', 'full', 'wedge', 'fresh', 'target'];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }
  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; }

  // ----- Building it -----
  // How the drills that can come up are hit (C.focusDrill). half: easy half swings. clubs: the ones
  // its steps name. A drill that's not here is full swings with the club he's working on. wedges: what
  // the plan's own wedge swings are.
  var DRILLS = {
    'contact:0': { half: true, clubs: ['9i', 'PW'] }, 'contact:2': { half: true, clubs: ['9i'] }, 'hands:0': { half: true, clubs: ['7i'] }, 'speed:2': { wedges: true }
  };
  // What the page knows about him, for build:
  //   clubs: { club: { entry, typical, last } }: Practice's clubs (entry: C.clubData's, from its latest
  //     session with enough shots; last: when it was last hit), have: the clubs he carries (his bag,
  //     or the ones he hits), matrix: C.wedgeMatrix, combine: C.combinePlan, lastCombine, lastWedges:
  //     the last day of each ('' for never), equipment, today, drill(focus, club): the drill Practice
  //     shows for it, a key in js/tips.js, or null.

  function daysBetween(a, b) { var x = Date.parse(a || ''), y = Date.parse(b || ''); return isFinite(x) && isFinite(y) ? Math.round((y - x) / 864e5) : null; }
  function isStale(me, c) { var k = me.clubs[c], d = k && k.last ? daysBetween(k.last, me.today) : null; return d == null || d > STALE_DAYS; }
  // The clubs with no numbers or old ones: never hit first, then the longest ago.
  function staleClubs(me) {
    var last = function (c) { return (me.clubs[c] && me.clubs[c].last) || ''; };
    return C.sortClubs(me.have).filter(function (c) { return isStale(me, c); }).map(function (c, i) { return { c: c, i: i, d: last(c) }; })
      .sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i; }).map(function (o) { return o.c; });
  }
  // Whether most of the bag has no recent numbers, so those clubs come first.
  function bagCheck(me) { var n = staleClubs(me).length; return n >= 4 && n >= 0.6 * me.have.length; }
  // His clubs, the one that needs work most first: the ones Practice marks "Needs work", then the
  // rest, each by how far short of its goals it is (solid 9 in 10, on line 8 in 10, in its zone 7
  // in 10), counting for less from only a few shots. Ones with old numbers come last.
  // → [{ club, focus (C.clubGoals'), flags (C.needsWork's), date, stale, score }]
  function needs(me) {
    var out = [];
    me.have.forEach(function (c) {
      var k = me.clubs[c], e = k && k.entry, g = e ? C.clubGoals(e, c, me.equipment, { typical: k.typical }) : null;
      if (!g || g.focus.few) return;
      var goal = function (id) { return g.goals.filter(function (x) { return x.id === id && !x.few; })[0] || null; };
      var short = function (id, want, weight) { var x = goal(id); return x && x.of ? weight * clamp((want - x.n / x.of) / want, 0, 1) * x.of / (x.of + 6) : 0; };
      out.push({ club: c, focus: g.focus, flags: C.needsWork(e), date: k.date || k.last || '', stale: isStale(me, c),
        score: Math.max(short('contact', 0.9, 1.2), short('line', 0.8, 1), short('carry', 0.7, 0.6)) });
    });
    return out.sort(function (a, b) { return (a.stale ? 1 : 0) - (b.stale ? 1 : 0) || (b.flags.length ? 1 : 0) - (a.flags.length ? 1 : 0) || b.score - a.score || C.clubRank(a.club) - C.clubRank(b.club); });
  }
  // The wedge whose swings the matrix knows least about, the scoring wedges first when it's a tie.
  function wedgeFor(me) {
    var order = ['SW', 'GW', 'AW', 'PW', 'LW'];
    var known = function (c) { var m = (me.matrix || {})[c] || {}; return C.SWING_LENGTHS.filter(function (l) { return m[l] && m[l].n >= 3; }).length; };
    var last = function (c) { var m = (me.matrix || {})[c] || {}; return C.SWING_LENGTHS.reduce(function (d, l) { return m[l] && m[l].last > d ? m[l].last : d; }, ''); };
    return me.have.filter(function (c) { return C.WEDGES.test(c); })
      .sort(function (a, b) { return known(a) - known(b) || (last(a) < last(b) ? -1 : last(a) > last(b) ? 1 : 0) || order.indexOf(a) - order.indexOf(b); })[0] || null;
  }
  // The club for a drill that names its own: his if it's one of them, else the nearest one he has.
  function drillClub(names, club, have) {
    if (!names || names.indexOf(club) >= 0) return club;
    var mine = names.filter(function (c) { return have.indexOf(c) >= 0; });
    return mine.sort(function (a, b) { return Math.abs(C.clubRank(a) - C.clubRank(club)) - Math.abs(C.clubRank(b) - C.clubRank(club)); })[0] || club;
  }

  // One wedge's three swings, and the combine (C.combinePlan's targets, then the drives): parts of a bucket, and each a
  // practice of its own off a launch monitor (js/coach.js).
  function wedgeSteps(w) { return C.SWING_LENGTHS.map(function (l) { return { kind: 'wedge', club: w, swing: l, balls: 5, partial: true }; }); }
  function combineSteps(t) {
    if (!t || t.targets.length < 3) return [];
    return t.targets.concat(t.driver ? [{ yds: t.driver.yds, club: 'Driver' }] : []).map(function (x) { return { kind: 'target', club: x.club || null, target_yds: x.yds, balls: C.COMBINE.balls }; });
  }

  // The plan for a bucket of about `size` balls. opts: club, the one to work on, and wedge, both
  // when he picked them himself; off: the blocks left out ({ work: true, … }).
  // → { size, balls, blocks: [{ id: 'warm' | 'work' | 'more' and 'more2' (a second and a third club) |
  //     'wedges' | 'fresh' | 'combine', club, need (from needs), clubs (the fresh ones), balls, off,
  //     steps }] }, in the order they're hit.
  function build(me, size, opts) {
    opts = opts || {};
    var off = opts.off || {}, room = size + SPARE, got = {}, stale = staleClubs(me), list = needs(me);
    var bag = bagCheck(me);   // the whole bag needs fresh numbers
    function put(id, steps, more) {
      var n = sum(steps.map(function (s) { return s.balls; }));
      if (!steps.length || n > room) return false;
      got[id] = Object.assign({ id: id, balls: n, off: !!off[id], steps: steps }, more);
      room -= n;
      return true;
    }
    var warm = ['PW', 'GW', 'SW', '9i', '8i'].filter(function (c) { return me.have.indexOf(c) >= 0; })[0] || C.sortClubs(me.have)[0];
    if (!warm) return { size: size, balls: 0, blocks: [] };
    put('warm', [{ kind: 'warm', club: warm, balls: size < 50 ? 5 : 10, partial: true }], { club: warm });

    var pick = opts.club && me.have.indexOf(opts.club) >= 0 ? opts.club : null;
    if (pick) list = (list.filter(function (x) { return x.club === pick; }).concat({ club: pick, focus: null, flags: [], date: '', score: 0 })).slice(0, 1).concat(list.filter(function (x) { return x.club !== pick; }));
    var wedge = null, busy = {};
    // a club to work on: its drill, then full swings, each ball counting
    function work(id, need, drillBalls, full) {
      var key = need.focus && need.focus.kind && me.drill ? me.drill(need.focus, need.club) : null, d = key ? DRILLS[key] || {} : null, steps = [];
      if (d && d.wedges) wedge = wedge || need.club;
      if (d && !d.wedges) steps.push(Object.assign({ kind: 'drill', drill: key, club: drillClub(d.clubs, need.club, me.have), balls: drillBalls }, d.half ? { partial: true } : {}));
      steps.push({ kind: 'full', club: need.club, balls: d && !d.wedges ? full : Math.max(full, 10) });
      if (put(id, steps, { club: need.club, need: need })) busy[need.club] = true;
    }
    function fresh(most) {
      var list5 = C.sortClubs(stale.filter(function (c) { return !busy[c]; }).slice(0, Math.min(most, Math.floor(room / 5))));
      put('fresh', list5.map(function (c) { return { kind: 'fresh', club: c, balls: 5 }; }), { clubs: list5 });
    }
    // the wedge swings and the combine: the one he did longest ago first, for when only one fits
    // (the wedge swings when they're the drill for the club he's working on)
    function tests() {
      var w = opts.wedge && me.have.indexOf(opts.wedge) >= 0 ? opts.wedge : wedge || wedgeFor(me), t = me.combine || { targets: [] };
      var wedges = function () { if (w) put('wedges', wedgeSteps(w), { club: w }); };
      var combine = function () { put('combine', combineSteps(t), {}); };
      if (wedge || (me.lastWedges || '') < (me.lastCombine || '')) { wedges(); combine(); } else { combine(); wedges(); }
    }
    var one = function (id, i) { if (list[i] && room >= 15) work(id, list[i], 10, size < 50 || i ? 5 : 10); };
    if (bag && !pick) { fresh(stale.length); tests(); if (list[0] && !busy[list[0].club] && !got.fresh) one('work', 0); }
    else {
      one('work', 0);
      tests();
      fresh(bag ? stale.length : size >= 80 ? size / 20 - 1 : 2);
      if (size >= 80 && list[1] && !list[1].stale) one('more', 1);
      if (size >= 100 && list[2] && !list[2].stale) one('more2', 2);
    }

    var order = bag ? ['warm', 'work', 'fresh', 'wedges', 'combine'] : ['warm', 'work', 'more', 'more2', 'wedges', 'fresh', 'combine'];
    var blocks = order.map(function (id) { return got[id]; }).filter(Boolean);
    return { size: size, blocks: blocks, balls: sum(blocks.map(function (b) { return b.off ? 0 : b.balls; })) };
  }
  // The steps to hit, in order, without the blocks he left out.
  function stepsOf(plan) {
    return plan.blocks.reduce(function (all, b) { return b.off ? all : all.concat(b.steps.map(function (s) { return Object.assign({}, s); })); }, []);
  }
  // The bucket nearest his usual one: the middle of his last three range sessions (20+ shots).
  function usualSize(sessions) {
    var n = (sessions || []).slice().sort(C.compareSessions).map(function (s) { return C.sessionShots(s).length; }).filter(function (k) { return k >= 20; }).slice(-3), m = median(n);
    return m == null ? 60 : SIZES.reduce(function (a, b) { return Math.abs(b - m) < Math.abs(a - m) ? b : a; });
  }
  // Seconds a ball at his usual pace (his last four sessions with times), or 45.
  function pace(sessions) {
    var v = (sessions || []).slice().sort(C.compareSessions).map(function (s) {
      var t = C.sessionShots(s).map(function (x) { return minutes(x.time); }).filter(isNum);
      return t.length >= 20 ? 60 * (Math.max.apply(null, t) - Math.min.apply(null, t)) / (t.length - 1) : null;
    }).filter(isNum).slice(-4);
    return v.length ? clamp(median(v), 20, 90) : 45;
  }

  // ----- Which ball was which -----
  // "HH:MM" or "HH:MM:SS" → minutes into the day
  function minutes(t) { var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(t || '')); return m ? +m[1] * 60 + +m[2] + (+m[3] || 0) / 60 : null; }
  // What a step's ball is marked with, for a shot the screen has under `club`: a wedge's swing
  // length means something only for a wedge, so another club's is just a half swing.
  function label(step, club) {
    var o = {};
    if (!step) return o;
    if (step.partial) o.partial = true;
    if (step.swing && C.WEDGES.test(club || step.club || '')) { o.partial = true; o.swing = step.swing; }
    if (isNum(step.target_yds)) o.target_yds = step.target_yds;
    return o;
  }
  // A step in a few words: "Gate drill for start line, 4 iron", "Pitching wedge to 9:00", "Combine,
  // 110 yds". club: a club's name from its code; drill: a drill's name from its key.
  function name(step, club, drill) {
    if (step.kind === 'target') return 'Combine, ' + (step.club === 'Driver' ? 'driver' : step.target_yds + ' yds');
    var c = step.club ? club(step.club) : '';
    if (step.kind === 'wedge') return c.charAt(0).toUpperCase() + c.slice(1) + ' to ' + step.swing;
    return (step.kind === 'warm' ? 'Warm-up' : step.kind === 'drill' ? drill(step.drill) || 'Drill' : 'Full swings') + (c ? ', ' + c : '');
  }
  // What a ball's marks say it was: "9:00 swing", "110 yd target", "Warm-up", "Half swing"; '' for a
  // full swing. step: the step it was hit in, when that's known.
  function ballWords(marked, club, step) {
    if (marked.swing) return marked.swing + ' swing';
    if (isNum(marked.target_yds)) return club === 'Driver' ? 'Combine drive' : marked.target_yds + ' yd target';
    return marked.partial ? (step && step.kind === 'warm' ? 'Warm-up' : 'Half swing') : '';
  }
  // What each oddity costs when the shots are fitted to the steps, about as unlikely as it is (the
  // minus log of how often it happens): the best fit is the cheapest one. Tuned on made-up trips
  // with late and forgotten taps, extra and missing balls, clubs left wrong on the screen and
  // clocks that disagree (tests/plan.test.js has about a hundred of them).
  var COST = {
    club: 2.5, wedge: 1.5, warm: 0.5, target: 1.5,   // a ball with another club than the step's,
    again: 0.3,                                      // and what share of that the ones after it cost
    part: 0.5, away: 1.2, perMin: 0.6, awayMax: 6,   // a ball whose minute is only partly in the step's time, or not in it
    off: 1.3, offMore: 0.4,                          // a step with more or fewer balls than planned, and each one more
    extra: 2.2, outside: 0.6,                        // a ball in no step: during the plan, and before or after it
    clock: 1, clockMax: 6                            // each minute the two clocks differ
  };
  // How unlikely a ball is to be a step's, going by its club.
  function clubCost(step, club) {
    if (step.kind === 'target') {
      // a drive is scored as a drive, whatever its target, so it can only be the driver's
      if ((step.club === 'Driver') !== (club === 'Driver')) return Infinity;
      return !step.club || step.club === club ? 0 : COST.target; // he can pick another club for a target
    }
    if (!step.club || step.club === club) return 0;
    if (step.kind === 'warm' && /^(PW|GW|AW|SW|LW|[789]i|\d{2}°)$/.test(club || '')) return COST.warm;
    return step.kind === 'wedge' && C.WEDGES.test(club || '') ? COST.wedge : COST.club;
  }
  // When each step was hit, in minutes. Steps tapped through quicker than their balls could be hit
  // (he forgot to tap, then caught up) share the time of the step before them: only the order, the
  // clubs and the counts tell those apart.
  function spans(steps) {
    var out = [], at = -1;
    steps.forEach(function (s, i) {
      var a = minutes(s.from), b = minutes(s.to);
      if (a == null) a = i ? out[i - 1].b : 0;
      if (b == null || b < a) b = a + s.balls;
      out.push({ a: a, b: b });
      var quick = (b - a) * 60 < 4 * s.balls;
      if (!quick) at = i;
      else if (at >= 0) for (var j = at; j <= i; j++) { out[j].a = out[at].a; out[j].b = b; }
    });
    return out;
  }
  // Which step each shot was hit in. The shots and the steps are both in time order, so it's the
  // best way of cutting one list to fit the other, weighing each shot's minute and club and each
  // step's number of balls; a shot can be in no step (one hit before he started, say). The range
  // screen's clock can be a few minutes off the phone's, so every offset up to 6 minutes is tried.
  // steps: the ones he did, in order, with from and to. shots: { time, club }, oldest first.
  // → { at: [each shot's step, or -1], got: [each step's shots], clock (the screen's clock less the
  //   phone's, in minutes), fits (whether it's a good enough fit to go by) }
  function marks(steps, shots) {
    var none = { at: shots.map(function () { return -1; }), got: steps.map(function () { return 0; }), clock: 0, fits: false };
    if (!steps.length || !shots.length) return none;
    var span = spans(steps), t = [], last = null;
    shots.forEach(function (s) { var m = minutes(s.time); if (m != null) last = m; t.push(m == null ? last : m); });
    if (last == null) return none;
    var next = null;
    for (var i = t.length - 1; i >= 0; i--) { if (t[i] == null) t[i] = next; else next = t[i]; }
    var best = null, tried = {};
    function attempt(clock) {
      if (tried[clock] || Math.abs(clock) > COST.clockMax) return;
      tried[clock] = true;
      var r = fit(steps, span, shots, t.map(function (m) { return m - clock; }));
      r.cost += COST.clock * Math.abs(clock);
      r.clock = clock;
      if (!best || r.cost < best.cost - 1e-9) best = r;
    }
    // whole minutes first, then quarters round the best (club changes pin it down that well)
    for (var d = 0; d <= COST.clockMax; d++) { attempt(d); attempt(-d); }
    var mid = best.clock;
    [0.25, 0.5, 0.75].forEach(function (q) { attempt(mid + q); attempt(mid - q); });
    var got = steps.map(function () { return 0; }), right = 0, in0 = 0;
    best.at.forEach(function (j, i2) {
      if (j < 0) return;
      got[j]++; in0++;
      if (!steps[j].club || steps[j].club === shots[i2].club) right++;
    });
    var planned = sum(steps.map(function (s) { return s.balls; })), full = sum(steps.map(function (s, j) { return Math.min(s.balls, got[j]); }));
    return { at: best.at, got: got, clock: best.clock, fits: in0 >= 5 && full >= 0.6 * planned && right >= 0.7 * in0 };
  }
  // The cheapest cut for one clock offset (dynamic programming: after each shot, the least it can
  // have cost to be in step j with k balls in it, the last of them hit with the step's club or, w,
  // with another: a club left wrong on the screen is usually wrong for the rest of the step, so the
  // balls after the first cost little). A state is (j × W + k) × 2 + w.
  function fit(steps, span, shots, t) {
    var n = shots.length, m = steps.length, K = Math.min(n, 60), W = K + 1, N = m * W * 2, INF = Infinity;
    var start = span[0].a, end = Math.max.apply(null, span.map(function (s) { return s.b; }));
    // what each step's number of balls costs
    var count = function (j, k) { var x = Math.abs(k - steps[j].balls); return x ? COST.off + COST.offMore * (x - 1) : 0; };
    var cost = new Float64Array(N).fill(INF), took = [], shut = [], i, j, k, w, at, c;
    cost[0] = 0;
    for (i = 0; i < n; i++) {
      // moving on from step j − 1 to step j, before this shot: from which state
      var from = new Int32Array(m).fill(-1);
      for (j = 1; j < m; j++) {
        for (at = (j - 1) * W * 2, k = 0; k <= Math.min(K, i); k++) {
          for (w = 0; w < 2; w++, at++) { c = cost[at] + count(j - 1, k); if (c < cost[j * W * 2] - 1e-12) { cost[j * W * 2] = c; from[j] = at; } }
        }
      }
      shut.push(from);
      // then this shot: in no step, or one more ball in step j
      var next = new Float64Array(N).fill(INF), how = new Uint8Array(N);
      var extra = t[i] + 1 < start || t[i] > end ? COST.outside : COST.extra;
      for (j = 0; j < m; j++) {
        var in0 = Math.min(t[i] + 1, span[j].b) - Math.max(t[i], span[j].a); // how much of the shot's minute is the step's
        var time = in0 > 0 ? -COST.part * Math.log(Math.max(in0, 0.1)) : COST.away + COST.perMin * Math.min(COST.awayMax, -in0);
        var club = clubCost(steps[j], shots[i].club), odd = club > 0 ? 1 : 0;
        for (at = j * W * 2, k = 0; k <= Math.min(K, i); k++) {
          for (w = 0; w < 2; w++, at++) {
            c = cost[at];
            if (c === INF) continue;
            if (c + extra < next[at]) { next[at] = c + extra; how[at] = 0; }
            var to = (j * W + k + 1) * 2 + odd, sum1 = c + time + (odd && w ? club * COST.again : club);
            if (k < K && sum1 < next[to]) { next[to] = sum1; how[to] = 1 + w; }
          }
        }
      }
      cost = next;
      took.push(how);
    }
    // the end: the steps after the last one he got to have no balls
    var tail = 0, least = INF, end0 = 0;
    for (j = m - 1; j >= 0; j--) {
      for (at = j * W * 2, k = 0; k <= K; k++) for (w = 0; w < 2; w++, at++) { c = cost[at] + count(j, k) + tail; if (c < least - 1e-12) { least = c; end0 = at; } }
      tail += count(j, 0);
    }
    // and back through the choices
    var out = new Array(n);
    for (at = end0, i = n - 1; i >= 0; i--) {
      j = Math.floor(at / 2 / W);
      if (took[i][at]) { out[i] = j; at = (Math.floor(at / 2) - 1) * 2 + took[i][at] - 1; } else out[i] = -1;
      while (at === j * W * 2 && j > 0 && shut[i][j] >= 0) { at = shut[i][j]; j--; }
    }
    return { cost: least, at: out };
  }

  // ----- In the data file: range_plans, [{ id, date, steps }], the last KEEP of them -----
  var CLUB = /^(Driver|[2-9]w|[2-7]hy|[2-9]i|PW|GW|SW|LW|\d{2}°)$/, CLOCK = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
  // What's wrong with a plan, in words, or ''.
  function trouble(p) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id) return 'needs an id';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) return 'needs a date, YYYY-MM-DD';
    if (!Array.isArray(p.steps) || !p.steps.length) return 'needs its steps';
    for (var i = 0; i < p.steps.length; i++) {
      var s = p.steps[i], w = 'step ' + (i + 1) + ' ';
      if (!s || KINDS.indexOf(s.kind) < 0) return w + 'needs a kind (' + KINDS.join(', ') + ')';
      if (s.club != null && !CLUB.test(s.club)) return w + 'has a club that isn’t a standard name (' + s.club + ')';
      if (!isNum(s.balls) || s.balls < 1 || s.balls > 100) return w + 'needs its number of balls';
      if (!CLOCK.test(s.from || '') || !CLOCK.test(s.to || '')) return w + 'needs the times it started and ended, HH:MM:SS';
      if (s.swing != null && C.SWING_LENGTHS.indexOf(s.swing) < 0) return w + 'has a swing that isn’t ' + C.SWING_LENGTHS.join(', ');
      if (s.target_yds != null && !(isNum(s.target_yds) && s.target_yds >= 10 && s.target_yds <= 400)) return w + 'has a target that isn’t 10 to 400 yds';
    }
    return '';
  }
  // A plan as the file keeps it: the steps he did, with their times and their marks.
  function forFile(p) {
    return { id: p.id, date: p.date, steps: p.steps.filter(function (s) { return s.from && s.to && !s.skipped; }).map(function (s) {
      var o = { kind: s.kind };
      ['club', 'balls', 'drill', 'partial', 'swing', 'target_yds', 'from', 'to'].forEach(function (k) { if (s[k] != null) o[k] = s[k]; });
      return o;
    }) };
  }
  function good(list) { return (Array.isArray(list) ? list : []).filter(function (p) { return !trouble(p); }); }
  // The file's plans and this phone's together, oldest first, each once.
  function merge(a, b) {
    var ids = {}, out = [];
    good(a).concat(good(b)).forEach(function (p) { if (!ids[p.id]) { ids[p.id] = true; out.push(p); } });
    return out.sort(function (x, y) { return x.date + x.steps[0].from < y.date + y.steps[0].from ? -1 : 1; });
  }
  // The data file with these plans in it too (a new object), or null when it has them already.
  function put(file, plans) {
    var had = Array.isArray(file.range_plans) ? file.range_plans : [], ids = {};
    had.forEach(function (p) { if (p) ids[p.id] = true; });
    var add = good(plans).filter(function (p) { return !ids[p.id]; });
    if (!add.length) return null;
    var next = merge(had, add).slice(-KEEP), out = {}, placed = false;
    if (JSON.stringify(next) === JSON.stringify(had)) return null; // older than every plan it keeps
    Object.keys(file).forEach(function (k) {
      if (k === 'range_plans' || (k === 'sessions' && !placed)) { out.range_plans = next; placed = true; }
      if (k !== 'range_plans') out[k] = file[k];
    });
    if (!placed) out.range_plans = next;
    return out;
  }
  // The steps he did on a day, from every plan that day, in time order.
  function onDay(plans, date) {
    return good(plans).filter(function (p) { return p.date === date; }).reduce(function (a, p) { return a.concat(p.steps); }, [])
      .sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; });
  }

  return {
    SIZES: SIZES, STALE_DAYS: STALE_DAYS, KEEP: KEEP, KINDS: KINDS, DRILLS: DRILLS,
    needs: needs, staleClubs: staleClubs, bagCheck: bagCheck, wedgeFor: wedgeFor, wedgeSteps: wedgeSteps, combineSteps: combineSteps, build: build, stepsOf: stepsOf, usualSize: usualSize, pace: pace,
    minutes: minutes, label: label, name: name, ballWords: ballWords, spans: spans, marks: marks, COST: COST,
    trouble: trouble, forFile: forFile, merge: merge, put: put, onDay: onDay
  };
});
