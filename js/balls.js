// GolfBalls: each ball a launch monitor measures, on its way to the swing that hit it (README, "Each ball under its
// swing"). The screen's read in one place (js/live.js, on a computer, say) and the swings are filmed in another (js/track.js,
// on his phone), both signed in to his account. The one that reads puts each ball in one small record there as it comes
// up, with the few before it (pack; js/account.js: sendBalls). The phone looks for it in the seconds after each swing (due),
// reads it (read), and works out which swing hit it (swingOf). The rest are a ball's numbers in words.
// Only a ball's numbers go that way (and what it was meant to do: a part swing, or one at a target), and nothing the camera
// sees or measures. No DOM, so the node tests use this file too.
// The page's part is in js/app.js ("A ball to the swing that hit it", and "the ball that came of it" in the tracker).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GolfBalls = factory(root.GolfCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // ----- On its way -----
  var MOST = 4;              // how many balls go at once: the last few, so a phone that's missed one still gets it
  var EVERY = 5 * 60e3;      // ms: while it's reading, it says so this often, ball or no ball
  var LATELY = 7 * 60e3;     // ms: with nothing said for this long, whoever was reading the screen has gone
  var CLUB = /^(Driver|[2-9]w|[2-7]hy|[2-9]i|PW|GW|SW|LW|\d{2}°)$/;

  // list: the balls that have been read, oldest first: [{ i (the name it has where it was read), at (when, in ms by the
  // clock there), r (its numbers as a session keeps a shot: GolfLive.toRecord), who and name (whose page it's for, when that
  // isn't the account's own), part (it was meant to go short: an easy half swing, say), aim (the yards to the target, when it
  // was hit at one) }]; now: by the same clock; on: the screen's still being read.
  function pack(list, now, on) {
    return JSON.stringify({ v: 1, on: !!on, balls: list.slice(-MOST).map(function (b) {
      var o = { i: b.i, ago: Math.max(0, Math.round(now - b.at)), r: b.r };
      if (b.who) { o.who = b.who; o.name = b.name || ''; }
      if (b.part) o.part = true;
      if (isNum(b.aim)) o.aim = b.aim;
      return o;
    }) });
  }
  // age: how long ago it was put there, in ms (the account says, by the database's own clock, so no two clocks have to
  // agree). → { on, balls: [{ i, ago (ms since it was read), who, name, part, aim, r }] } or null. It's read from scratch, whatever's in there.
  function read(text, age) {
    var o, late = isNum(age) && age > 0 ? age : 0;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || typeof o !== 'object' || o.v !== 1 || !Array.isArray(o.balls)) return null;
    return { on: o.on === true && late < LATELY, balls: o.balls.slice(-MOST).map(function (b) {
      var r = b && typeof b === 'object' && typeof b.i === 'string' && b.i && b.i.length <= 40 && isNum(b.ago) && b.ago >= 0 ? record(b.r) : null;
      return r && { i: b.i, ago: b.ago + late, who: typeof b.who === 'string' ? b.who.slice(0, 80) : '', name: typeof b.name === 'string' ? b.name.slice(0, 40) : '', part: b.part === true, aim: isNum(b.aim) && b.aim >= 10 && b.aim <= 400 ? b.aim : null, r: r };
    }).filter(Boolean) };
  }
  // A shot's numbers, each of them one it could be, or left out; null without a club, a time and a carry.
  function record(r) {
    if (!r || typeof r !== 'object' || typeof r.club !== 'string' || !CLUB.test(r.club) || !/^\d\d:\d\d$/.test(r.time)) return null;
    var out = { time: r.time, club: r.club };
    Object.keys(C.SANE).forEach(function (k) { if (k in r) out[k] = isNum(r[k]) && r[k] >= C.SANE[k][0] && r[k] <= C.SANE[k][1] ? r[k] : null; });
    return isNum(out.carry_yds) ? out : null;
  }

  // ----- When the phone looks -----
  // A ball's numbers are a few seconds behind the swing: the launch monitor works them out, they come up on its screen, and
  // they're read off it. So it looks at these times after the swing (ms) while somebody's reading, and once when nobody is,
  // in case they've started since. since: how long ago he hit it; last: that at the last look (-1 for none yet).
  var LOOKS = [3500, 5500, 7500, 9500, 12000, 15000, 19000, 24000], ONCE = [8000];
  function due(since, last, on) { return (on ? LOOKS : ONCE).some(function (t) { return t > last && t <= since; }); }

  // ----- Which swing hit it -----
  var FIRST = [1000, 15000], USUAL = 4500;      // ms after the swing that a ball's read, while it isn't known how long this launch monitor takes
  var ENOUGH = 3, NEAR = 4000, FAR = 20000;     // once it's known from this many, within this of what's usual, and never longer than that (from fewer: within this of any of them, or of USUAL)
  var UNSEEN = 3000, CLEAR = 1500;              // between two swings: what it costs one that the camera saw no ball go from, and how far ahead one has to be
  // at: when it was read; swings: [{ at (when he hit it), ball (it has one already), gone (the camera saw a ball go: true; it
  // didn't, or couldn't tell: false; it's still being looked for: null) }], oldest first, all in ms by the phone's clock; lags:
  // how long the balls before this one took. → which swing, or -1. Balls come in the order they were hit, so it's none before
  // one that has its ball. With none at the right time it's none, and with two and no telling which it's none too, because a
  // wrong one's worse: asked again in a moment, what the camera saw may settle it.
  function swingOf(at, swings, lags) {
    var known = (lags || []).slice(-12), sure = known.length >= ENOUGH, l = [], is;
    var mid = C.median(sure ? known : known.concat([USUAL, USUAL]));   // (one that went wrong early on doesn't move it far)
    var took = sure ? [mid] : known.length ? known.concat(USUAL) : FIRST, near = known.length ? NEAR : 0;
    var lo = Math.max(sure ? 500 : FIRST[0], Math.min.apply(null, took) - near), hi = Math.min(sure ? FAR : FIRST[1], Math.max.apply(null, took) + near);
    for (var i = swings.length - 1; i >= 0 && !swings[i].ball; i--) {
      var s = swings[i], lag = at - s.at, off = Math.abs(lag - mid);
      if (lag >= lo && lag <= hi) l.push({ i: i, best: off + (s.gone === false ? UNSEEN : 0), worst: off + (s.gone === true ? 0 : UNSEEN) });
    }
    is = l.filter(function (x) { return l.every(function (y) { return y === x || y.best - x.worst >= CLEAR; }); });
    return is.length ? is[0].i : -1;
  }

  // ----- In words -----
  // "18 right", "straight", or nothing when it hasn't a side.
  function side(r) { var y = isNum(r.offline_ft) ? Math.round(Math.abs(r.offline_ft) / 3) : null; return y === null ? '' : y ? y + (r.offline_ft < 0 ? ' left' : ' right') : 'straight'; }
  function carry(r) { var y = Math.round(r.carry_yds); return y + (y === 1 ? ' yd' : ' yds'); }
  // names: his own names for his clubs. "7 iron · 131 yds · 18 right"
  function line(r, names) { return [C.clubName(r.club, names), carry(r), side(r)].filter(Boolean).join(' · '); }
  // Out loud: "131 yards, 18 right."
  function speak(r) { var s = side(r); return C.plural(Math.round(r.carry_yds), 'yard') + (s ? ', ' + s : '') + '.'; }
  // All it has, the ones that count most first: [{ id, name, say }]
  function yds(v) { return Math.round(v) + ' yds'; }
  function one(u) { return function (v) { return C.fmtRaw(v) + u; }; }
  function way(none, under, over) { return function (v) { return Math.abs(v) < 0.05 ? none : C.fmtRaw(Math.abs(v)) + '° ' + (v < 0 ? under : over); }; }
  var ROWS = [
    ['carry_yds', 'Carry', yds], ['total_yds', 'Total', yds],
    ['offline_ft', 'Side', function (v) { var y = Math.round(Math.abs(v) / 3); return y ? y + (y === 1 ? ' yd ' : ' yds ') + (v < 0 ? 'left' : 'right') : 'straight'; }],
    ['ball_speed_mph', 'Ball speed', one(' mph')], ['club_speed_mph', 'Club speed', one(' mph')], ['smash_factor', 'Smash factor', function (v) { return v.toFixed(2); }],
    ['launch_deg', 'Launch angle', one('°')], ['launch_dir_deg', 'Launch direction', way('straight', 'left', 'right')],
    ['apex_ft', 'Height', function (v) { return Math.round(v) + ' ft'; }], ['landing_deg', 'Landing angle', one('°')], ['spin_rpm', 'Spin', function (v) { return Math.round(v).toLocaleString('en-US') + ' rpm'; }],
    ['spin_axis_deg', 'Spin axis', way('level', 'left', 'right')], ['club_path_deg', 'Club path', way('straight', 'left', 'right')], ['attack_angle_deg', 'Angle of attack', way('level', 'down', 'up')], ['hang_time_s', 'Hang time', one(' s')]
  ];
  // (the smash factor's worked out when the screen has both speeds and not that)
  function numbers(r) { return ROWS.map(function (x) { var v = C.metricValue(r, x[0]); return isNum(v) ? { id: x[0], name: x[1], say: x[2](v) } : null; }).filter(Boolean); }

  return { MOST: MOST, EVERY: EVERY, LATELY: LATELY, CLUB: CLUB, LOOKS: LOOKS, ONCE: ONCE, pack: pack, read: read, due: due, swingOf: swingOf, side: side, carry: carry, line: line, speak: speak, numbers: numbers };
});
