// GolfMarks: whether each of a ball's numbers is where it should be (README, "Good or off"). A launch monitor gives a dozen of
// them a ball, and on their own most say little. This says what each one should be with that club, and which way it's off.
// There are two kinds of "should be":
//   his own well-struck shots with the club, for the ones that hang on how fast he swings: carry, total, ball speed, height and
//     how steeply it lands. They come from the numbers Practice already gives him to aim for (js/core.js: strikeReference,
//     pureSpeed, minCarryWindow), so the two never disagree;
//   published figures, for the ones that don't: launch, smash factor, spin, club path, angle of attack and the spin's tilt
//     (README says whose).
// With neither, or too few shots of his to go by, a number's only shown: nothing's ever marked on a guess.
// No DOM, so the node tests use this file too. The page's part is "Practice: with a launch monitor" in js/app.js (np..., mk...).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./shape.js'));
  else root.GolfMarks = factory(root.GolfCore, root.GolfShape);
})(typeof self !== 'undefined' ? self : this, function (C, SHAPE) {
  'use strict';

  var RAD = Math.PI / 180;
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var OWN = 5;              // solid shots of his with a number, before his own are anything to go by
  var ON = 10, NEAR = 15;   // yds off line: on it (the page's own 10-yard rule), and a bit off it
  var GOOD = 0.7, FAIR = 0.4;   // how many of them have to be good for a ball (or a number, over the day) to be good, or fair
  // Every number, in the order a ball's are shown.
  var KEYS = ['carry_yds', 'total_yds', 'offline_ft', 'ball_speed_mph', 'club_speed_mph', 'smash_factor', 'launch_deg', 'launch_dir_deg', 'apex_ft', 'landing_deg', 'spin_rpm', 'spin_axis_deg', 'club_path_deg', 'attack_angle_deg', 'hang_time_s'];
  var SIDED = /^(offline_ft|launch_dir_deg|spin_axis_deg|club_path_deg)$/;   // (the ones that go left or right)

  // ----- Published figures -----
  // Smash factor and spin for each iron, by how fast he swings: slow, medium and fast are a 7 iron at under 75, 75 to 90 and
  // over 90 mph, and a driver at under 85, 85 to 105 and over 105 (GolfLink's tables). [lowest, highest]
  var BOOK = {
    Driver: { smash: [[1.44, 1.50], [1.46, 1.50], [1.48, 1.50]], spin: [[2600, 3000], [2000, 2700], [1800, 2300]] },
    '4i': { smash: [[1.34, 1.40], [1.40, 1.44], [1.43, 1.47]], spin: [[4000, 4600], [4400, 5200], [4800, 5600]] },
    '5i': { smash: [[1.32, 1.38], [1.38, 1.42], [1.41, 1.45]], spin: [[4500, 5200], [5000, 5800], [5400, 6200]] },
    '6i': { smash: [[1.30, 1.36], [1.35, 1.39], [1.38, 1.42]], spin: [[5200, 6000], [5800, 6600], [6200, 7000]] },
    '7i': { smash: [[1.26, 1.32], [1.30, 1.34], [1.32, 1.36]], spin: [[6000, 6800], [6500, 7400], [7000, 7800]] },
    '8i': { smash: [[1.23, 1.28], [1.26, 1.30], [1.28, 1.32]], spin: [[6800, 7600], [7200, 8200], [7600, 8600]] },
    '9i': { smash: [[1.21, 1.26], [1.24, 1.28], [1.26, 1.30]], spin: [[7500, 8400], [8000, 9000], [8500, 9400]] },
    PW: { smash: [[1.18, 1.22], [1.20, 1.24], [1.22, 1.26]], spin: [[8200, 9200], [8800, 9800], [9400, 10400]] }
  };
  // The middle of each of those speeds, so the figures go up smoothly with his speed and not in two jumps.
  var PACE = { iron: [67, 82.5, 95], driver: [75, 95, 110] };
  // How fast each iron's swung against a 7 iron, on TrackMan's tour averages.
  var TO7 = { '4i': 1.07, '5i': 1.04, '6i': 1.02, '7i': 1, '8i': 0.97, '9i': 0.95, PW: 0.92 };
  // Nobody publishes a smash factor for a golfer's woods, hybrids and 2 and 3 irons, so they go by loft, between the driver's
  // and the 4 iron's. (A loft of his own, from his bag, wins over the usual one.)
  var LOFT = { Driver: 10.5, '3w': 15, '4w': 17, '5w': 18, '7w': 21, '9w': 24, '2hy': 18, '3hy': 20, '4hy': 22, '5hy': 25, '6hy': 28, '7hy': 31, '2i': 18, '3i': 21, '4i': 24 };
  // The angle the club came in at, in degrees (up is over 0). A driver's, an iron's and a wedge's are Rapsodo's own ranges, a
  // degree wider each way, because it's only right to about one; a wedge's goes up to what the tours do with one, and a wood's
  // and a hybrid's are theirs too (TrackMan). [lowest, highest, how far outside is only a bit off]
  var ATTACK = { driver: [2, 6, 3], wood: [-5, 0, 2], hybrid: [-5, -1, 2], iron: [-6, -1, 2], wedge: [-10, -3, 2] };
  // Degrees left or right, then how far past that is only a bit off: the club's path (Rapsodo has 1 to 4 for a draw or a fade),
  // and the spin's tilt (up to 5 for a draw).
  var PATH = [4, 2], TILT = [5, 5];

  function kindOf(club) { return /°$/.test(club) || C.WEDGES.test(club) ? 'wedge' : C.clubKind(club); }
  // Between the three speeds' figures.
  function between(three, at, v) {
    var i = v <= at[1] ? 0 : 1, t = clamp((v - at[i]) / (at[i + 1] - at[i]), 0, 1);
    return three[i].map(function (a, k) { return a + (three[i + 1][k] - a) * t; });
  }
  function bookOf(club, what, mph) {
    var b = BOOK[club];
    if (!b || !isNum(mph)) return null;
    return club === 'Driver' ? between(b[what], PACE.driver, mph) : between(b[what], PACE.iron, mph / TO7[club]);
  }
  function spinFor(club, mph) { return bookOf(club, 'spin', mph); }
  // mph: how fast he swung it.
  function smashFor(club, mph, equip) {
    if (!isNum(mph)) return null;
    if (BOOK[club]) return bookOf(club, 'smash', mph);
    var bag = equip && equip.bag && equip.bag[club], loft = bag && isNum(bag.loft_deg) ? bag.loft_deg : LOFT[club];
    if (!isNum(loft) || loft > 32 || kindOf(club) === 'wedge') return null;
    // (a wood's swung nearly as fast as the driver, and a hybrid about as fast as a long iron)
    var d = bookOf('Driver', 'smash', mph * 1.1), i = bookOf('4i', 'smash', mph), t = clamp((loft - LOFT.Driver) / (LOFT['4i'] - LOFT.Driver), 0, 1.4);
    return d.map(function (a, k) { return a + (i[k] - a) * t; });
  }

  // ----- His own -----
  // What he usually does with a club, from its solid shots lately: o.entry is C.clubData's (Practice's pooled one), o.typical its
  // typical carry, o.chart the carry on a yardage chart that stands in for it. The ones he's too few shots for aren't there.
  function usual(club, o) {
    o = o || {};
    var e = o.entry, solid = (e && e.solid) || [], ref = solid.length ? C.strikeReference(e, club, o.equip) : null, m = ref ? ref.metrics : {}, out = {};
    function all(k) { return solid.map(function (s) { return C.metricValue(s, k); }).filter(isNum); }
    function enough(k) { return all(k).length >= OWN; }
    function mid(k) { return enough(k) ? C.median(all(k)) : null; }
    if (enough('carry_yds')) { out.carry = Math.round(isNum(o.typical) ? o.typical : C.median(all('carry_yds'))); out.pure = ref ? ref.carry : null; }
    if (isNum(o.chart)) { out.carry = Math.round(o.chart); out.pure = null; }
    out.total = mid('total_yds');
    if (enough('ball_speed_mph')) { out.fast = C.pureSpeed(ref); out.ball = isNum(out.fast) ? Math.ceil(0.95 * out.fast) : null; out.slow = C.slowSpeed(e); }
    // (the height and the landing of his best-struck ones, which fly higher than the rest)
    out.apex = enough('apex_ft') && m.apex_ft ? m.apex_ft.avg : null;
    out.land = enough('landing_deg') && m.landing_deg ? m.landing_deg.avg : null;
    out.swing = mid('club_speed_mph'); out.smash = mid('smash_factor'); out.spin = mid('spin_rpm'); out.hang = mid('hang_time_s');
    return out;
  }

  // ----- One ball -----
  // Good, a bit off or off; `low` and `high` are the words for under and over. good: [from, to]; near: how far outside is a bit off.
  function band(v, good, near, low, high) {
    if (v >= good[0] && v <= good[1]) return { mark: 'good', word: 'Good', way: 0 };
    var under = v < good[0], d = under ? good[0] - v : v - good[1], bit = d <= (Array.isArray(near) ? near[under ? 0 : 1] : near), w = under ? low : high;
    return { mark: bit ? 'near' : 'off', word: bit ? 'A bit ' + w.toLowerCase() : w, way: under ? -1 : 1 };
  }
  function sideways(v, on, near, good) {
    var d = Math.abs(v), bit = d <= near, left = v < 0;
    return d <= on ? { mark: 'good', word: good || 'On line', way: 0 } : { mark: bit ? 'near' : 'off', word: (bit ? 'A bit ' : '') + (left ? (bit ? 'left' : 'Left') : bit ? 'right' : 'Right'), way: left ? -1 : 1 };
  }
  function yds(a, b) { return a + '–' + b + ' yds'; }
  function num(v) { return Math.round(v).toLocaleString('en-US'); }

  // Each number a ball has that there's something to set it against, by its name in the shot: { mark ('good', 'near' (a bit
  // off), 'off', or '' when it's only set beside his usual), word, way (-1 under or left, 1 over or right, 0), aim (what it
  // should be, in words) }.
  // o: usual's, and equip (his lofts), part (a part swing: only which way it went counts, and how far when `swung`, his usual
  // carry with that swing, is there), target (the yards it was hit at, or null). o.is: usual's answer, when there are a lot of them to do.
  function of(shot, club, o) {
    o = o || {};
    var out = {}, at = isNum(o.target) && !o.part, u = o.part || at ? {} : o.is || usual(club, o), kind = kindOf(club), wood = kind === 'wood' || kind === 'driver';
    var carry = shot.carry_yds, w = C.minCarryWindow(club), v, t, mph = shot.club_speed_mph, smash = C.metricValue(shot, 'smash_factor');
    // where it finished, and where it started: the direction that would finish 10 yards off with no curve
    if (isNum(shot.offline_ft)) out.offline_ft = Object.assign(sideways(shot.offline_ft / 3, ON, NEAR), { aim: 'within ' + ON + ' yds' });
    if (isNum(shot.launch_dir_deg) && isNum(carry)) { v = clamp(Math.atan(ON / Math.max(carry, 1)) / RAD, 2, 5); out.launch_dir_deg = Object.assign(sideways(shot.launch_dir_deg, v, v * NEAR / ON), { aim: 'within ' + Math.round(v) + '°' }); }
    // (a drive's target is a carry to reach, so it's only ever short of it: C.combinePoints)
    if (at && isNum(carry)) out.carry_yds = club === 'Driver' ? Object.assign(carry >= o.target ? { mark: 'good', word: 'Past it', way: 0 } : band(carry, [o.target, 999], w, 'Short', 'Long'), { aim: 'past ' + o.target + ' yds' }) : Object.assign(band(carry, [o.target - w, o.target + w], w, 'Short', 'Long'), { aim: o.target + ' yds' });
    if (o.part && isNum(o.swung) && isNum(carry)) out.carry_yds = Object.assign(band(carry, [o.swung - w, o.swung + w], w, 'Short', 'Long'), { aim: yds(o.swung - w, o.swung + w) });
    if (o.part || at) return out;

    // his own: as far as usual, or as far as his best
    if (isNum(carry) && isNum(u.carry)) {
      t = band(carry, [u.carry - w, u.carry + w], w, 'Short', 'Long');
      if (t.way > 0) t = { mark: isNum(u.pure) && carry >= u.pure - w ? 'good' : 'near', word: 'Long', way: 1 };
      out.carry_yds = Object.assign(t, { aim: yds(u.carry - w, u.carry + w) });
    }
    if (isNum(shot.total_yds) && isNum(u.total)) {
      v = Math.round(u.total);
      t = band(shot.total_yds, [v - w - 2, v + w + 2], w + 2, 'Short', 'Long');
      if (t.way > 0) t = { mark: out.carry_yds && out.carry_yds.mark === 'good' ? 'good' : 'near', word: 'Long', way: 1 };
      out.total_yds = Object.assign(t, { aim: yds(v - w - 2, v + w + 2) });
    }
    v = shot.ball_speed_mph;
    if (isNum(v) && isNum(u.ball)) {
      t = v >= u.fast ? { mark: 'good', word: 'Pure', way: 0 } : v >= u.ball ? { mark: 'good', word: 'Good', way: 0 } : isNum(u.slow) && v < u.slow ? { mark: 'off', word: 'Slow', way: -1 } : { mark: 'near', word: 'A bit slow', way: -1 };
      out.ball_speed_mph = Object.assign(t, { aim: u.ball + '+ mph' });
    }
    if (isNum(shot.apex_ft) && isNum(u.apex)) out.apex_ft = Object.assign(band(shot.apex_ft, [0.8 * u.apex, 1.25 * u.apex], [0.15 * u.apex, 0.25 * u.apex], 'Low', 'High'), { aim: 'about ' + Math.round(u.apex) + ' ft' });
    if (isNum(shot.landing_deg) && isNum(u.land)) out.landing_deg = Object.assign(band(shot.landing_deg, [u.land - 5, u.land + 6], 4, 'Shallow', 'Steep'), { aim: 'about ' + Math.round(u.land) + '°' });
    // (how fast he swung says nothing about how well, so it's only set beside his usual; and so is how long it was up)
    if (isNum(mph) && isNum(u.swing)) { t = mph / u.swing - 1; v = Math.abs(t) <= 0.04 ? 0 : t < 0 ? -1 : 1; out.club_speed_mph = { mark: '', word: v ? (v < 0 ? 'Slower' : 'Faster') : 'As usual', way: v, aim: 'usually ' + Math.round(u.swing) + ' mph' }; }
    if (isNum(shot.hang_time_s) && isNum(u.hang)) out.hang_time_s = { mark: '', word: '', way: 0, aim: 'usually ' + C.fmtRaw(u.hang) + ' s' };

    // what's published, or how it usually is for him where nothing is
    w = C.launchWindow(club, o.equip);
    if (isNum(shot.launch_deg) && w) {
      t = band(shot.launch_deg, w, 4, 'Low', 'High');
      if (t.way > 0 && wood) t.mark = 'near';   // (never a fault with a wood or a driver: a high one still carries)
      out.launch_deg = Object.assign(t, { aim: C.fmtRaw(w[0]) + '–' + C.fmtRaw(w[1]) + '°' });
    }
    if (isNum(smash)) {
      v = smashFor(club, mph, o.equip) || (isNum(u.smash) ? [u.smash - 0.04] : null);
      if (v) out.smash_factor = Object.assign(band(smash, [v[0] - 0.005, 9], 0.05, 'Low', 'High'), { aim: v[0].toFixed(2) + '+' });
    }
    if (isNum(shot.spin_rpm)) {
      v = spinFor(club, isNum(mph) ? mph : isNum(shot.ball_speed_mph) && BOOK[club] ? shot.ball_speed_mph / BOOK[club].smash[1][0] : null) || (isNum(u.spin) ? [0.85 * u.spin, 1.15 * u.spin] : null);
      if (v) { v = v.map(function (x) { return Math.round(x / 100) * 100; }); out.spin_rpm = Object.assign(band(shot.spin_rpm, v, 0.15 * (v[0] + v[1]) / 2, 'Low', 'High'), { aim: num(v[0]) + '–' + num(v[1]) }); }
    }
    w = ATTACK[kind];
    if (isNum(shot.attack_angle_deg) && w) {
      t = band(shot.attack_angle_deg, w, w[2], 'Too steep', 'Too shallow');
      if (kind === 'driver') t.word = t.way < 0 ? (t.mark === 'near' ? 'A bit flat' : 'Too far down') : t.way > 0 ? (t.mark === 'near' ? 'A bit far up' : 'Too far up') : 'Good';
      else if (t.mark === 'near') t.word = t.way < 0 ? 'A bit steep' : 'A bit shallow';
      out.attack_angle_deg = Object.assign(t, { aim: kind === 'driver' ? w[0] + '–' + w[1] + '° up' : w[1] === 0 ? 'up to ' + -w[0] + '° down' : -w[1] + '–' + -w[0] + '° down' });
    }
    if (isNum(shot.club_path_deg)) out.club_path_deg = Object.assign(sideways(shot.club_path_deg, PATH[0], PATH[0] + PATH[1], 'Good'), { aim: 'within ' + PATH[0] + '°' });
    if (isNum(shot.spin_axis_deg)) out.spin_axis_deg = Object.assign(sideways(shot.spin_axis_deg, TILT[0], TILT[0] + TILT[1], 'Good'), { aim: 'within ' + TILT[0] + '°' });
    return out;
  }

  // ----- What it comes to -----
  function share(good, all) { return good / all >= GOOD ? 'good' : good / all >= FAIR ? 'near' : 'off'; }
  // How many of them are good, of the ones that are marked.
  function tally(m) {
    var all = Object.keys(m).filter(function (k) { return m[k].mark; });
    return { good: all.filter(function (k) { return m[k].mark === 'good'; }).length, of: all.length };
  }
  // A full swing that looks thin or topped, or that came up so short it was fat or off the middle: 'thin', 'short' or ''.
  // (C.checkShot's rule.)
  function missed(shot, club, o) {
    if (!o || o.part || isNum(o.target)) return '';
    var u = o.is || usual(club, o), best = isNum(u.pure) ? u.pure : u.carry;
    if (isNum(shot.launch_deg) && shot.launch_deg < C.launchFloor(club)) return 'thin';
    return isNum(shot.carry_yds) && isNum(best) && shot.carry_yds < 0.6 * best ? 'short' : '';
  }
  // The ball in a few words, for the top of its card: { mark, text }; null when there's too little marked to say (and for a part
  // swing or one at a target, which have their own). m: of's.
  function verdict(shot, club, m, o) {
    var t = tally(m), miss = missed(shot, club, o);
    if (miss) return { mark: 'off', text: miss === 'thin' ? 'Looks thin or topped' : kindOf(club) === 'wedge' ? 'Well short' : 'Looks mis-hit' };
    if (t.of < 3 || (o && (o.part || isNum(o.target)))) return null;
    if (t.good === t.of) return { mark: 'good', text: m.ball_speed_mph && m.ball_speed_mph.word === 'Pure' ? 'Pure strike' : 'All good' };
    return { mark: share(t.good, t.of), text: t.good + ' of ' + t.of + ' good' };
  }

  // The one thing that stands out, and what it most likely means, in a sentence; '' when nothing's off. hand: 'L' for a
  // left-hander. What made a ball go wrong can't all be seen from where it went, so it's "likely" wherever that's so.
  var ORDER = ['smash_factor', 'ball_speed_mph', 'offline_ft', 'launch_dir_deg', 'launch_deg', 'attack_angle_deg', 'club_path_deg', 'spin_rpm', 'apex_ft', 'landing_deg', 'carry_yds', 'total_yds', 'spin_axis_deg'];
  var EASY = /^(ball_speed_mph|apex_ft|landing_deg|carry_yds|total_yds)$/;   // (the ones a slower swing brings down by itself)
  var STRAIGHT = 3;   // yds: it started, or flew, as good as straight
  function side(v) { return v < 0 ? 'left' : 'right'; }
  // Where it went, by where it started and how it curved.
  function went(shot) {
    var all = Math.round(Math.abs(shot.offline_ft) / 3), s = SHAPE.split(shot), w = side(shot.offline_ft), face = 'the face was likely pointing ' + w + ' when it met the ball.';
    if (!s) return 'It finished ' + C.plural(all, 'yd') + ' ' + w + ' of the line.';
    var way = s.finish < 0 ? -1 : 1, start = s.start * way, curve = s.curve * way;   // (yards towards where it finished)
    if (start < -STRAIGHT) return 'It started ' + side(-way) + ', then curved ' + w + ' past the line.';
    if (start <= STRAIGHT) return 'It started on line and curved ' + w + '.';
    if (curve < -STRAIGHT) return 'It started ' + w + ' and only came part of the way back: ' + face;
    if (curve <= STRAIGHT) return 'It started ' + w + ' and stayed there: ' + face;
    return 'It started ' + w + ' and curved farther ' + w + ': ' + face;
  }
  function says(shot, club, m, o, hand) {
    var miss = missed(shot, club, o), kind = kindOf(club), first = function (mark) { return ORDER.filter(function (k) { return m[k] && m[k].mark === mark; })[0]; };
    if (miss === 'thin') return 'It came off low, so the club likely caught the top half of the ball.';
    if (miss) return kind === 'wedge' ? 'If that was a full swing, the club likely hit the ground first.' : 'It came up well short, so the club likely hit the ground first or caught it off the middle.';
    var k = first('off') || first('near'), easy = k === 'ball_speed_mph' && m.smash_factor && m.smash_factor.mark === 'good', x, d;
    if (!k) return '';
    // (a good strike with an easy swing is a slow ball too: that's only worth saying when nothing else was off by as much)
    if (easy) k = ORDER.filter(function (q) { return m[q] && m[q].mark === m.ball_speed_mph.mark && !EASY.test(q); })[0];
    if (!k) return 'The strike was fine: you swung it slower than on your best ones.';
    x = m[k];
    if (k === 'ball_speed_mph' || k === 'smash_factor') {
      return x.mark === 'off' ? 'The ball came off slow for that swing, so it was likely off the middle of the face.' : 'The ball came off a little slow: look for the middle of the face.';
    }
    if (k === 'offline_ft' || (k === 'launch_dir_deg' && m.offline_ft && m.offline_ft.mark !== 'good')) return went(shot);
    if (k === 'launch_dir_deg') return 'It started ' + side(x.way) + (m.offline_ft ? ' and came back' : '') + ': the face was likely pointing ' + side(x.way) + ' when it met the ball.';
    if (k === 'launch_deg') {
      if (x.way > 0) return kind === 'driver' ? 'It came out high, which costs roll: try teeing it a little lower.' : kind === 'wood' ? 'It came out a little high, which is fine with a wood.' : 'It came out high: keep your hands ahead of the ball as you hit it.';
      return kind === 'driver' ? 'It came out low: try teeing it a little higher.' : x.mark === 'off' ? 'It came out low, so it was likely caught a little thin.' : 'It came out a little low.';
    }
    if (k === 'attack_angle_deg') {
      if (kind === 'driver') return x.way < 0 ? 'With a driver, catch the ball on the way up: tee it forward in your stance.' : 'The club was going up steeply at the ball.';
      return x.way > 0 ? 'The club wasn’t going down enough: hit the ball first, then the grass after it.' : 'The club came down steeply at the ball.';
    }
    if (k === 'club_path_deg') return 'The club was swinging ' + side(x.way) + ' through the ball, ' + ((x.way < 0) === (hand !== 'L') ? 'from outside the line to inside it.' : 'from inside the line to outside it.');
    if (k === 'spin_rpm') return x.way > 0 ? (kind === 'driver' ? 'That’s a lot of spin for a driver, which costs roll.' : 'It had more spin than it should, so it climbs and comes down short.') : 'It had less spin than it should, so it won’t stop as quickly.';
    if (k === 'landing_deg') return x.way < 0 ? 'It came in shallower than your best ones, so it won’t stop as quickly.' : 'It came down steeper than your best ones.';
    if (k === 'apex_ft') return 'It flew ' + (x.way < 0 ? 'lower' : 'higher') + ' than your best ones.';
    if (k === 'spin_axis_deg') return 'Its spin was tilted ' + side(x.way) + ', which curves it that way.';
    d = isNum(o && o.target) ? Math.round(Math.abs(shot.carry_yds - o.target)) : 0;
    if (d) return 'It landed ' + C.plural(d, 'yd') + (x.way < 0 ? ' short of it.' : ' past it.');
    return x.way < 0 ? 'It came up short of your usual.' : 'It went past your usual.';
  }

  // ----- The club so far today -----
  // Each number over all of today's full swings with a club: → { mid (a shot made of the middle of each), rows: [{ id, aim, word,
  // good, of (how many were marked), mark (by how many were good; '' when it's only set beside his usual) }] }.
  function day(shots, club, o) {
    var mid = {}, k = Object.assign({}, o, { part: false, target: null }), all, m;
    k.is = k.is || usual(club, k);
    all = shots.map(function (s) { return of(s, club, k); });
    KEYS.forEach(function (id) { var v = shots.map(function (s) { return C.metricValue(s, id); }).filter(isNum); if (v.length) mid[id] = C.median(v); });
    m = of(mid, club, k);
    return { mid: mid, rows: KEYS.filter(function (id) { return m[id]; }).map(function (id) {
      var l = all.map(function (x) { return x[id]; }).filter(function (x) { return x && x.mark; }), good = l.filter(function (x) { return x.mark === 'good'; }).length;
      return { id: id, aim: m[id].aim, word: m[id].word, good: good, of: l.length, mark: l.length ? share(good, l.length) : '' };
    }) };
  }

  return { OWN: OWN, ON: ON, NEAR: NEAR, KEYS: KEYS, SIDED: SIDED, BOOK: BOOK, ATTACK: ATTACK, PATH: PATH, TILT: TILT, usual: usual, smashFor: smashFor, spinFor: spinFor, of: of, tally: tally, missed: missed, verdict: verdict, says: says, day: day };
});
