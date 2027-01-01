// GolfCoach: practice that runs off the launch monitor (README, "Practice that runs itself"). The page reads each ball off
// its screen (js/live.js), and this counts them through a range plan (js/plan.js), the combine or a wedge's three swings:
// which step a ball was hit in and with which club, what it's marked with, when that step's done, the words that are said
// out loud so nobody has to walk over to look, and what it all came to. No DOM, so the node tests use this file too. The
// page's part is "Practice: run by the launch monitor" in js/app.js (co...).
//
// now: the plan he's in the middle of, as the page keeps it: { id, date, steps (js/plan.js's), at (the step he's on), club
//   (one he's picked for this step, when it isn't the plan's), moved (when a ball finished the step before this one, in ms;
//   0 once he's hit one in this, or he moved on by hand) }.
// list: the balls that have been read, oldest first, as the page keeps them: [{ id, r (its numbers, as a session keeps a shot),
//   plan (now.id), step, part, swing and target (what it's marked with), extra (one more than its step had, hit before he could
//   have known), out (he took it back) }].
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./plan.js'), require('./balls.js'));
  else root.GolfCoach = factory(root.GolfCore, root.GolfPlan, root.GolfBalls);
})(typeof self !== 'undefined' ? self : this, function (C, PLAN, BALLS) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // ----- Counting them -----
  // All of this plan's that haven't been taken back, and the ones that count for a step.
  function mine(list, now) { return list.filter(function (x) { return x.plan === now.id && !x.out; }); }
  function of(list, now, i) { return mine(list, now).filter(function (x) { return x.step === i && !x.extra; }); }
  function left(list, now) { return Math.max(0, now.steps[now.at].balls - of(list, now, now.at).length); }
  // How many he's hit of how many there are, whole plan: a step he moved on from early, or left out, has only what he hit.
  function so(list, now) {
    var hit = now.steps.map(function (s, i) { return of(list, now, i).length; });
    return { hit: hit.reduce(function (a, b) { return a + b; }, 0), all: now.steps.reduce(function (n, s, i) { return n + (i < now.at ? hit[i] : Math.max(hit[i], s.balls)); }, 0) };
  }
  // The club a ball's for in a step: the plan's, until he picks another. A drive's scored as a drive, so it's only ever the
  // driver's, and the driver's not for the other targets.
  function drive(s) { return s.kind === 'target' && s.club === 'Driver'; }
  function clubOf(s, picked, near) { return drive(s) ? 'Driver' : (s.kind === 'target' && picked === 'Driver' ? '' : picked) || s.club || near || ''; }

  // A ball's numbers are a few seconds behind it, and it's only then that he's told the step's done. So one read this soon
  // after that was hit before he could have known, with the club he had: nobody's changed clubs and hit another that fast. With
  // the same club for both steps, it's the next one's sooner. Two in a row at most, each saying so: after that he knows, and
  // somebody who hits them this fast all the time gets on with it.
  var QUICK = { club: 10000, same: 6000 }, EXTRAS = 2;   // ms
  // Where the next ball goes, one that's read at `at`. → { step, club, extra, and its marks }
  function take(list, now, at, near) {
    var i = now.at, s = now.steps[i], club = clubOf(s, now.club, near);
    if (i && now.moved && !now.club && mine(list, now).slice(-EXTRAS).filter(function (x) { return x.extra; }).length < EXTRAS) {
      var b = of(list, now, i - 1), was = b.length ? b[b.length - 1].r.club : '';
      if (was && at - now.moved < (was === club ? QUICK.same : QUICK.club)) return Object.assign({ step: i - 1, club: was, extra: true }, marks(now.steps[i - 1], was, true));
    }
    return Object.assign({ step: i, club: club }, marks(s, club));
  }
  // What it's marked with. One more at a target isn't the combine's: that's the same number of balls at each, every time.
  function marks(s, club, extra) {
    var l = PLAN.label(s, club), o = {};
    if (l.partial) o.part = true;
    if (l.swing) o.swing = l.swing;
    if (isNum(l.target_yds) && !extra) o.target = l.target_yds;
    return o;
  }

  // ----- Moving on -----
  // (`clock`: "HH:MM:SS", for when each step was hit.) Ends the step he's on. → 'next', or 'done' when it was the last.
  function on(now, clock) {
    now.steps[now.at].to = clock;
    now.club = '';
    if (now.at === now.steps.length - 1) return 'done';
    now.at++;
    now.steps[now.at].from = clock;
    return 'next';
  }
  // A ball that's just gone in the list: x is its entry, read at `at`. → 'ball' (more to come in this step), 'next' (that was the
  // last of it), 'done' (and of the plan) or 'extra' (hit before he knew the step was done: he still has to change).
  function hit(list, now, x, at, clock) {
    now.moved = x.extra ? at : 0;
    if (x.extra) return 'extra';
    if (of(list, now, now.at).length < now.steps[now.at].balls) return 'ball';
    var what = on(now, clock);
    now.moved = at;
    return what;
  }
  // He's tapped Next step: one he hasn't hit a ball in is left out.
  function skip(list, now, clock) {
    var s = now.steps[now.at], none = !of(list, now, now.at).length;
    now.moved = 0;
    if (none) s.skipped = true;
    var what = on(now, clock);
    if (none) { delete s.from; delete s.to; }
    return what;
  }
  // Back to the step before, when it was left early: to one that's had all its balls, there's only taking one back.
  function canBack(list, now) { var i = now.at - 1; return i >= 0 && of(list, now, i).length < now.steps[i].balls; }
  function back(list, now, clock) {
    if (!canBack(list, now)) return false;
    reopen(now, clock);
    return true;
  }
  function reopen(now, clock) {
    var s = now.steps[now.at], p = now.steps[now.at - 1];
    delete s.from; delete s.to;
    delete p.to; delete p.skipped;
    if (!p.from) p.from = clock;
    now.at--; now.club = ''; now.moved = 0;
  }
  // The ball he can take back: the last one he hit. (The page marks it out.) When it's the one that finished the step before,
  // that step isn't done after all. → its entry, or null.
  function undo(list, now, clock) {
    var b = mine(list, now), x = b[b.length - 1] || null;
    if (!x) return null;
    if (!x.extra && x.step === now.at - 1 && of(list, now, x.step).length === now.steps[x.step].balls) {
      var s = now.steps[x.step];
      reopen(now, clock);
      if (x.r.club !== s.club) now.club = x.r.club;
    }
    now.moved = 0;
    return x;
  }

  // ----- Out loud -----
  var LENGTHS = { '7:30': 'seven thirty', '9:00': 'nine o\'clock', '10:30': 'ten thirty' };
  function up(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function first(steps, i) { var p = steps[i - 1], s = steps[i]; return !p || p.kind !== s.kind || (s.kind === 'wedge' && p.club !== s.club); }
  // What to hit now. names: { club: a club's name from its code, drill: a drill's from its key }; next: another step's just been
  // finished. (n: how many of it there are to go, for one that's picked up again part way.)
  function stepSay(steps, i, names, next, n) {
    var s = steps[i], k = n || s.balls, balls = C.plural(k, 'ball'), c = s.club ? names.club(s.club) : '', say = '';
    if (s.kind === 'wedge' && !first(steps, i)) return 'Now back to ' + LENGTHS[s.swing] + '. ' + balls + '.';
    if (drive(s)) return 'Now ' + C.plural(k, 'drive') + ': past ' + s.target_yds + ' yards, and on line.';
    if (s.kind === 'target' && !first(steps, i)) return 'Next target: ' + s.target_yds + ' yards.';
    if (s.kind === 'warm') say = 'Warm-up. ' + C.plural(k, 'easy swing') + ' with your ' + c + '.';
    else if (s.kind === 'drill') say = up(names.drill(s.drill) || 'drill') + '. ' + balls + ' with your ' + c + (s.partial ? ', easy half swings.' : '.');
    else if (s.kind === 'wedge') say = up(c) + ', back to ' + LENGTHS[s.swing] + '. ' + balls + '.';
    else if (s.kind === 'target') say = 'The combine. ' + balls + ' at ' + s.target_yds + ' yards.';
    else say = C.plural(k, 'full swing') + ' with your ' + c + '.';
    return (next ? 'Next: ' : '') + say;
  }
  // A ball: its numbers, its points at a target, and when there's only one more before he changes.
  function ballSay(x, togo) { var p = points(x); return BALLS.speak(x.r) + (p == null ? '' : ' ' + C.plural(p, 'point') + '.') + (togo === 1 ? ' One more.' : ''); }
  // What's said after a ball, by what it did (hit's answer) and how much he wants to hear: 'all', 'next' (only what to hit
  // now) or 'off'. talked: something else here says the numbers.
  function say(how, what, x, list, now, names, talked) {
    if (how === 'off' || what === 'done') return '';
    var ball = how === 'all' && !talked ? ballSay(x, what === 'ball' ? left(list, now) : 0) : '', step = '';
    if (what === 'next') step = stepSay(now.steps, now.at, names, true);
    if (what === 'extra') step = 'That was one extra. ' + stepSay(now.steps, now.at, names, true);
    return [ball, step].filter(Boolean).join(' ');
  }

  // ----- What it came to -----
  function points(x) { return isNum(x.target) ? C.combinePoints(x.r, x.target, x.r.club === 'Driver') : null; }
  // The combine's score so far, over the balls he's hit in it. → { score, balls } or null
  function score(list, now) {
    var p = mine(list, now).map(points).filter(isNum);
    return p.length ? { score: Math.round(p.reduce(function (a, b) { return a + b; }, 0) / p.length), balls: p.length } : null;
  }
  // shots: its balls as they go in his sessions; before: his sessions without them.
  // → { balls, combine: { score, balls, targets (C.combineScore's), was (the last one's date), change: { d, sig } or null } or null,
  //   wedges: [{ club, swing, n, carry, was, last }], clubs: [{ club, n, carry, line: { n, of }, solid: { n, of } }] (full swings
  //   only), easy (the warm-up and half swings, which count for nothing else) }
  function came(shots, before) {
    var one = { id: 'now', date: '9999-12-31', shots: shots }, all = C.combines(before), c = C.combineScore(one), was = all[all.length - 1] || null, both = c && C.combineShared(was, c);
    var M = C.wedgeMatrix([one], 1), old = C.wedgeMatrix(before, C.LATELY), E = C.clubData([one]), wedges = [], clubs = [], easy = 0;
    C.sortClubs(Object.keys(M)).forEach(function (w) {
      C.SWING_LENGTHS.forEach(function (l) { var m = M[w][l], o = old[w] && old[w][l]; if (m) wedges.push({ club: w, swing: l, n: m.n, carry: m.carry, was: o ? o.carry : null, last: o ? o.last : '' }); });
    });
    C.sortClubs(Object.keys(E)).forEach(function (k) {
      var e = E[k], far = e.solid.map(function (x) { return x.carry_yds; }).filter(isNum), aimed = e.shots.filter(function (x) { return !isNum(x.target_yds); }), n = C.sessionNumbers([{ id: 'now', date: one.date, shots: aimed }]);
      easy += e.easy.filter(function (x) { return !x.swing; }).length;
      if (aimed.length) clubs.push({ club: k, n: aimed.length, carry: far.length ? C.roundHalfEven(C.median(far), 0) : null, line: n.line, solid: n.solid });
    });
    return { balls: shots.length, easy: easy, wedges: wedges, clubs: clubs,
      combine: c ? { score: c.score, balls: c.balls, targets: c.targets, was: both ? was.session.date : '', change: both ? C.combineChange(both.a, both.b) : null } : null };
  }
  // The same in a breath. (early: he stopped before the end of it)
  function cameSay(r, saved, early) {
    var c = r.combine, d = c && c.change;
    return [!c ? (early ? C.plural(r.balls, 'ball') + '.' : 'That\'s the last one. Well done.') : 'Combine score: ' + c.score + ' out of 100' + (!d ? '' : d.sig ? ', ' + (d.d > 0 ? 'up ' : 'down ') + Math.abs(d.d) + ' on last time' : ', about the same as last time') + '.', saved].filter(Boolean).join(' ');
  }

  return {
    QUICK: QUICK, mine: mine, of: of, left: left, so: so, drive: drive, clubOf: clubOf, take: take, marks: marks,
    hit: hit, skip: skip, canBack: canBack, back: back, undo: undo,
    stepSay: stepSay, ballSay: ballSay, say: say, points: points, score: score, came: came, cameSay: cameSay
  };
});
