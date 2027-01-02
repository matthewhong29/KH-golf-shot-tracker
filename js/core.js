/*
 * Golf Shot Tracker: core logic.
 * Pure functions with no DOM access, so the same file runs in the browser
 * (window.GolfCore) and in node (require('./core.js')) for the tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Metrics
  // ---------------------------------------------------------------------------
  // Units follow the data file: distances in yards, apex/curve/offline in feet,
  // curve and offline negative = left, positive = right.
  var METRICS = [
    { key: 'carry_yds', label: 'Carry', unit: 'yds', dec: 1 },
    { key: 'total_yds', label: 'Total', unit: 'yds', dec: 1 },
    { key: 'ball_speed_mph', label: 'Ball speed', unit: 'mph', dec: 1 },
    { key: 'launch_deg', label: 'Launch', unit: '°', dec: 1 },
    { key: 'apex_ft', label: 'Apex', unit: 'ft', dec: 1 },
    { key: 'landing_deg', label: 'Landing', unit: '°', dec: 1 },
    { key: 'hang_time_s', label: 'Hang time', unit: 's', dec: 1 },
    { key: 'curve_ft', label: 'Curve', unit: 'ft', dec: 1, dir: true },
    { key: 'offline_ft', label: 'Offline', unit: 'ft', dec: 1, dir: true },
    { key: 'club_speed_mph', label: 'Club speed', unit: 'mph', dec: 1, optional: true },
    { key: 'smash_factor', label: 'Smash factor', unit: '', dec: 2, optional: true },
    { key: 'spin_rpm', label: 'Spin', unit: 'rpm', dec: 0, optional: true }
  ];
  var METRIC = {};
  METRICS.forEach(function (m) { METRIC[m.key] = m; });
  // Where it starts, from the launch monitors that show it: kept with the shot, and in none of the stats.
  METRIC.launch_dir_deg = { key: 'launch_dir_deg', label: 'Launch direction', unit: '°', dec: 1, dir: true, optional: true };
  // Keys written on every new shot (null when missing), matching the data file.
  var CORE_KEYS = METRICS.filter(function (m) { return !m.optional; }).map(function (m) { return m.key; });

  // Plausible ranges, used only to flag pasted values that look mis-mapped.
  var SANE = {
    carry_yds: [1, 400], total_yds: [1, 450], ball_speed_mph: [10, 220], club_speed_mph: [10, 160],
    smash_factor: [0.5, 1.7], launch_deg: [-15, 80], apex_ft: [0, 250], landing_deg: [0, 90],
    hang_time_s: [0, 12], spin_rpm: [0, 15000], curve_ft: [-400, 400], offline_ft: [-600, 600], launch_dir_deg: [-60, 60],
    spin_axis_deg: [-90, 90], club_path_deg: [-30, 30], attack_angle_deg: [-25, 25]
  };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function metricValue(shot, key) {
    if (!shot) return null;
    var v = shot[key];
    if (key === 'smash_factor' && !isNum(v) && isNum(shot.ball_speed_mph) && isNum(shot.club_speed_mph) && shot.club_speed_mph > 0) {
      v = shot.ball_speed_mph / shot.club_speed_mph;
    }
    return isNum(v) ? v : null;
  }

  // ---------------------------------------------------------------------------
  // Rounding & formatting
  // ---------------------------------------------------------------------------
  // Round half to even (the convention Python and most stats tools use), so an
  // exact tie like 147.25 shows as 147.2 rather than 147.3.
  function roundHalfEven(x, d) {
    d = d || 0;
    var m = Math.pow(10, d);
    var y = x * m;
    var f = Math.floor(y);
    var diff = y - f;
    var r;
    if (Math.abs(diff - 0.5) < 1e-8) r = (f % 2 === 0) ? f : f + 1;
    else r = Math.round(y);
    r = r / m;
    return r === 0 ? 0 : r; // no negative zero
  }

  var DASH = '—';
  var MINUS = '−';

  function fmtNum(v, dec) {
    if (!isNum(v)) return DASH;
    return roundHalfEven(v, dec).toFixed(dec);
  }
  // Directional value: 5 -> "5.0 R", -1.89 -> "1.9 L", 0 -> "0.0".
  function fmtDir(v, dec) {
    if (!isNum(v)) return DASH;
    var r = roundHalfEven(v, dec);
    if (r === 0) return (0).toFixed(dec);
    return Math.abs(r).toFixed(dec) + (r < 0 ? ' L' : ' R');
  }
  // Raw values (ranges): integers as-is, otherwise one decimal.
  function fmtRaw(v) {
    if (!isNum(v)) return DASH;
    var r = roundHalfEven(v, 1);
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  function fmtRawDir(v) {
    if (!isNum(v)) return DASH;
    var r = roundHalfEven(v, 1);
    if (r === 0) return '0';
    return fmtRaw(Math.abs(r)) + (r < 0 ? ' L' : ' R');
  }
  function fmtRange(min, max, dir) {
    if (!isNum(min) && !isNum(max)) return DASH;
    var f = dir ? fmtRawDir : fmtRaw;
    if (!isNum(min)) return '≤ ' + f(max);
    if (!isNum(max)) return '≥ ' + f(min);
    if (roundHalfEven(min, 1) === roundHalfEven(max, 1)) return f(min);
    return dir ? f(min) + ' – ' + f(max) : f(min) + '–' + f(max);
  }
  function fmtAvg(metric, v) {
    var m = typeof metric === 'string' ? METRIC[metric] : metric;
    return m && m.dir ? fmtDir(v, m.dec) : fmtNum(v, m ? m.dec : 1);
  }
  // Signed change: +60, −1.2, ±0
  function fmtSigned(v, dec) {
    if (!isNum(v)) return DASH;
    var r = dec == null ? roundHalfEven(v, 1) : roundHalfEven(v, dec);
    var s = dec == null ? fmtRaw(Math.abs(r)) : Math.abs(r).toFixed(dec);
    if (r === 0) return '±' + s;
    return (r > 0 ? '+' : MINUS) + s;
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso, opts) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso || '';
    var s = MONTHS[+m[2] - 1] + ' ' + (+m[3]);
    return opts && opts.short ? s : s + ', ' + m[1];
  }
  function shortDevice(d) {
    if (!d) return 'Session';
    if (/toptracer/i.test(d)) return 'Toptracer';
    if (/rapsodo/i.test(d)) return 'Rapsodo';
    if (/trackman/i.test(d)) return 'TrackMan';
    if (/garmin/i.test(d)) return 'Garmin';
    return String(d);
  }
  // The launch monitors, for every list of them: the ones most people hit on, then the rest by name.
  var DEVICES = ['Toptracer Range', 'Rapsodo MLM2PRO', 'TrackMan', 'Garmin Approach R10', 'Awesome Golf', 'Bushnell Launch Pro', 'FlightScope Mevo', 'Foresight', 'Full Swing KIT', 'GSPro', 'Inrange',
    'PRGR', 'Shot Scope LM1', 'SkyTrak', 'Square Golf', 'Swing Caddie', 'Uneekor'];
  // How a session whose shots came from a launch monitor's file says so, first in its notes.
  var FROM_FILE = 'From a file the launch monitor’s app saved.';
  // The numbers that none of some shots have, for their session's metrics_not_available.
  function notGiven(shots) {
    return ['total_yds', 'ball_speed_mph', 'club_speed_mph', 'smash_factor', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft', 'spin_rpm'].filter(function (k) { return !shots.some(function (x) { return isNum(x[k]); }); });
  }
  function plural(n, word, many) { return n + ' ' + (n === 1 ? word : many || word + 's'); }

  // ---------------------------------------------------------------------------
  // Statistics
  // ---------------------------------------------------------------------------
  function summarize(shots, key) {
    var of = shots ? shots.length : 0;
    var vals = [];
    for (var i = 0; i < of; i++) {
      var v = metricValue(shots[i], key);
      if (v != null) vals.push(v);
    }
    if (!vals.length) return { n: 0, of: of, avg: null, min: null, max: null, sd: null, values: [] };
    var sum = 0, min = Infinity, max = -Infinity;
    vals.forEach(function (v) { sum += v; if (v < min) min = v; if (v > max) max = v; });
    var avg = sum / vals.length;
    var sd = null;
    if (vals.length > 1) {
      var ss = 0;
      vals.forEach(function (v) { ss += (v - avg) * (v - avg); });
      sd = Math.sqrt(ss / (vals.length - 1));
    }
    return { n: vals.length, of: of, avg: avg, min: min, max: max, sd: sd, values: vals };
  }

  // Quantile with linear interpolation between closest ranks (numpy's default).
  function quantile(arr, q) {
    var a = (arr || []).filter(isNum).slice().sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }
  function median(arr) { return quantile(arr, 0.5); }

  // ---------------------------------------------------------------------------
  // Clubs
  // ---------------------------------------------------------------------------
  // Canonical names follow the data file: PW, 9i, 7i, 5hy, plus 3w, Driver, GW…
  function normClub(raw) {
    if (raw == null) return null;
    var t = String(raw).trim().toLowerCase().replace(/[‐‑‒–—―]/g, '-').replace(/[\s_.\-]+/g, ' ').trim();
    if (!t) return null;
    var m;
    if (/^(?:dr|drv|driver|1 ?w|1 ?wood)$/.test(t)) return 'Driver';
    if ((m = /^([2-9]) ?(?:w|wd|wood|fw|fairway(?: wood)?)$/.exec(t))) return m[1] + 'w';
    if ((m = /^([1-9]) ?(?:h|hy|hyb|hybrid|ut|utility)$/.exec(t))) return m[1] + 'hy';
    if ((m = /^([1-9]) ?(?:i|ir|iron)$/.exec(t))) return m[1] + 'i';
    if (/^(?:pw|pitching|pitching wedge|p wedge)$/.test(t)) return 'PW';
    if (/^(?:gw|aw|uw|gap|gap wedge|approach|approach wedge|a wedge|g wedge|utility wedge)$/.test(t)) return 'GW';
    if (/^(?:sw|sand|sand wedge|s wedge)$/.test(t)) return 'SW';
    if (/^(?:lw|lob|lob wedge|l wedge)$/.test(t)) return 'LW';
    if ((m = /^(4[6-9]|5\d|6[0-4]) ?(?:°|deg|degrees?)? ?(?:w|wedge)$/.exec(t))) return m[1] + '°';
    return null;
  }

  var WEDGE_RANK = { LW: 0, SW: 1, GW: 2, PW: 3 };
  // Short to long. Hybrids sit just past the iron with the same number.
  function clubRank(c) {
    var m;
    if (Object.prototype.hasOwnProperty.call(WEDGE_RANK, c)) return WEDGE_RANK[c];
    if ((m = /^(\d+)°$/.exec(c))) return (64 - +m[1]) / 6;
    if ((m = /^(\d)i$/.exec(c))) return 3 + (10 - +m[1]) * 2;
    if ((m = /^(\d)hy$/.exec(c))) return 4 + (10 - +m[1]) * 2;
    if ((m = /^(\d)w$/.exec(c))) return 40 - +m[1];
    if (c === 'Driver') return 50;
    return 100;
  }
  function sortClubs(list) {
    return list.slice().sort(function (a, b) { return clubRank(a) - clubRank(b) || String(a).localeCompare(String(b)); });
  }
  function clubName(c, names) {
    if (names && names[c]) return names[c];
    var m;
    if (c === 'Driver') return 'Driver';
    if ((m = /^(\d)w$/.exec(c))) return m[1] + ' wood';
    if ((m = /^(\d)hy$/.exec(c))) return m[1] + ' hybrid';
    if ((m = /^(\d)i$/.exec(c))) return m[1] + ' iron';
    if ((m = /^(\d+)°$/.exec(c))) return m[1] + '° wedge';
    return { PW: 'Pitching wedge', GW: 'Gap wedge', SW: 'Sand wedge', LW: 'Lob wedge' }[c] || String(c);
  }
  var STANDARD_CLUBS = ['Driver', '3w', '5w', '7w', '3hy', '4hy', '5hy', '6hy', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];
  // Mis-hit launch floor: under 5° for woods, hybrids and driver and under 10° for irons
  // and wedges, or under 60% of the low end of the club's usual launch window, whichever
  // is higher (a pitching wedge that launches at 11°, or a 5 hybrid at 7°, came off thin
  // even if it ran a long way).
  function launchFloor(club) {
    var base = /^(Driver|\d+w|\d+hy)$/.test(String(club)) ? 5 : 10, w = LAUNCH_WINDOWS[club];
    return w ? Math.max(base, 0.6 * w[0]) : base;
  }
  // Why a likely mis-hit was flagged: 'thin' (it launched low: thin or topped) or 'fat'
  // (a short carry at a normal height: fat, or a soft, mis-struck swing).
  function misKind(m) { return m && m.reasons && m.reasons.indexOf('low launch') >= 0 ? 'thin' : 'fat'; }

  // ---------------------------------------------------------------------------
  // Sessions
  // ---------------------------------------------------------------------------
  function sessionShots(s) { return s && Array.isArray(s.shots) ? s.shots.filter(Boolean) : []; }
  // A yardage chart: how far each club goes from an estimate or a fitting, not a range
  // session. { date, source, clubs: { "7i": { carry_yds, total_yds, ball_speed_mph,
  // club_speed_mph } } }, each number a value or a [low, high] range. What isn't one is left
  // out, and a chart needs its date and a club with a carry. The game plays it (see
  // GolfGame.playPools) until range sessions from its date on have the club. One he typed in
  // himself (typed: true; js/setup.js) gives way to any range session with the club, whenever it
  // was, and a carry in it can be a guess (guess: true).
  var CHART_KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'club_speed_mph'];
  function chartNum(v) {
    if (isNum(v) && v > 0) return v;
    return Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) && v[0] > 0 && v[1] >= v[0] ? [v[0], v[1]] : null;
  }
  // a chart number as one value: the middle of a range
  function chartMid(v) { return Array.isArray(v) ? (v[0] + v[1]) / 2 : isNum(v) ? v : null; }
  function yardageChart(raw) {
    if (!raw || typeof raw !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date || '') || !raw.clubs || typeof raw.clubs !== 'object') return null;
    var clubs = {};
    Object.keys(raw.clubs).forEach(function (c) {
      var x = raw.clubs[c];
      if (!x || typeof x !== 'object' || !/^(Driver|[2-9]w|[1-7]hy|[1-9]i|PW|GW|AW|SW|LW)$/.test(c)) return;
      var out = {};
      CHART_KEYS.forEach(function (k) { var v = chartNum(x[k]); if (v) out[k] = v; });
      if (x.guess === true) out.guess = true;
      if (out.carry_yds) clubs[c] = out;
    });
    var chart = { date: raw.date, source: typeof raw.source === 'string' ? raw.source : '', clubs: clubs };
    if (raw.typed === true) chart.typed = true;
    return Object.keys(clubs).length ? chart : null;
  }
  // The day from which a range session's numbers take over from the chart's: '' for any day.
  function chartFrom(chart) { return chart.typed ? '' : chart.date; }
  function hasSummary(s) { return !!(s && s.summary && typeof s.summary === 'object' && Object.keys(s.summary).length); }
  function isSummaryOnly(s) { return !sessionShots(s).length && hasSummary(s); }
  function compareSessions(a, b) {
    var da = (a && a.date) || '', db = (b && b.date) || '';
    if (da !== db) return da < db ? -1 : 1;
    var ia = (a && a.id) || '', ib = (b && b.id) || '';
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  }
  // The recent shots that drive the pooled numbers (Stats' Recent, the game's clubs): his latest
  // sessions with shots, newest first, back until they add up to about RECENT_SHOTS (250). The
  // session that would take it past 250 comes in when that lands nearer 250 than leaving it out.
  // Whole sessions, so each one's mis-hits, outliers and warm-up are judged as ever; there's always
  // at least the latest. Sessions with ranges only aren't in it. → sessions, oldest first.
  var RECENT_SHOTS = 250;
  function recentSessions(sessions, n) {
    n = n || RECENT_SHOTS;
    var list = (sessions || []).filter(function (s) { return s && sessionShots(s).length; }).sort(compareSessions);
    var out = [], total = 0;
    for (var i = list.length - 1; i >= 0; i--) {
      var k = sessionShots(list[i]).length;
      if (out.length && total + k - n > n - total) break;
      out.unshift(list[i]); total += k;
      if (total >= n) break;
    }
    return out;
  }
  function asList(v) {
    if (v == null || v === '') return [];
    return (Array.isArray(v) ? v : [v]).map(String).filter(function (x) { return x.trim(); });
  }

  // Practice swings: balls that weren't full swings, so they're left out of every number,
  // the mis-hits and the hit rates (they're still listed and replayed). A shot marked
  // `partial: true` in the data file (he's said it was a drill ball or a half swing) is
  // one, and so is the warm-up: what would count as a fat mis-hit (a short carry at a
  // normal height, like a soft half swing) with a wedge or a short iron, among the first
  // 10 balls of a range session (20 or more, with times) and within 5 minutes of its first
  // shot. A thin or topped one there is still a mis-hit, and so is any fat shot later on.
  // Fat is judged against the full swings, as the mis-hits are: taking the warm-up out makes
  // its club's usual carry a little longer, which can show another early ball as fat,
  // so it looks again until nothing changes.
  // shots: one session's shots. → Map(shot → 'partial' | 'warm-up').
  var WARMUP = { balls: 10, minutes: 5, minSession: 20, clubs: /^(LW|SW|GW|AW|PW|[89]i|\d{2}°)$/ };
  // ----- The wedge matrix: each wedge's carry at three swing lengths, beside its full swing -----
  // A shot's `swing` says how far the lead arm went back, on a clock face with the golfer at its
  // centre, seen face on: 7:30 (halfway down from level), 9:00 (level with the ground) or 10:30
  // (halfway up). It's a half swing, so it goes with `partial: true`.
  var SWING_LENGTHS = ['7:30', '9:00', '10:30'];
  var WEDGES = /^(PW|GW|AW|SW|LW)$/;
  // → { club: { '9:00': { carry (the median, whole yds), n, low, high, sessions, last (date) } } }:
  //   each wedge and length's shots with a carry, from its last `pool` sessions with them (3).
  function wedgeMatrix(sessions, pool) {
    pool = pool || 3;
    var seen = {}, out = {};
    (sessions || []).slice().sort(compareSessions).reverse().forEach(function (s) {
      var by = {};
      sessionShots(s).forEach(function (x) {
        if (!x || !x.club || !WEDGES.test(x.club) || SWING_LENGTHS.indexOf(x.swing) < 0 || !isNum(x.carry_yds)) return;
        var k = x.club + '|' + x.swing;
        (by[k] || (by[k] = [])).push(x);
      });
      Object.keys(by).forEach(function (k) {
        var v = seen[k] || (seen[k] = { sessions: [], shots: [] });
        if (v.sessions.length >= pool) return;
        v.sessions.push(s);
        v.shots = v.shots.concat(by[k]);
      });
    });
    Object.keys(seen).forEach(function (k) {
      var i = k.indexOf('|'), v = seen[k], c = v.shots.map(function (x) { return x.carry_yds; });
      (out[k.slice(0, i)] || (out[k.slice(0, i)] = {}))[k.slice(i + 1)] = { carry: roundHalfEven(median(c), 0), n: c.length,
        low: Math.min.apply(null, c), high: Math.max.apply(null, c), sessions: v.sessions, last: v.sessions[0].date || '' };
    });
    return out;
  }
  // ----- The weather: a session's temperature (temp_f, in °F) -----
  // A rule of thumb from TrackMan's tests (Andrew Rice, via GOLF.com): a ball carries about 2 yds
  // less for every 10°F colder than 75°F, and about that much more in the heat. A day within
  // 10°F of 75 is too close to matter.
  var TEMP = { base: 75, perTen: 2, near: 10 };
  // yds of carry against a 75°F day (−5 at 52°F), or null with no temperature
  function tempEffect(f) { return isNum(f) ? Math.round(TEMP.perTen * (f - TEMP.base) / 10) : null; }
  function tempText(s) {
    var f = s && s.temp_f, d = tempEffect(f);
    if (d == null || Math.abs(f - TEMP.base) < TEMP.near || !d) return '';
    return 'It was ' + Math.round(f) + '°F: ' + (d < 0
      ? 'in the cold a ball carries about ' + plural(-d, 'yd') + ' less than on a 75°F day (about ' + TEMP.perTen + ' yds for every 10°F), so these carries are a little short of a warm day’s.'
      : 'in the heat a ball carries about ' + plural(d, 'yd') + ' farther than on a 75°F day (about ' + TEMP.perTen + ' yds for every 10°F).');
  }
  // Two sessions far apart in temperature (15°F or more): how much carry that's worth. → text or ''
  function tempGap(a, b, whenA, whenB) {
    if (!a || !b || !isNum(a.temp_f) || !isNum(b.temp_f)) return '';
    var gap = Math.round(b.temp_f - a.temp_f), yds = Math.abs(tempEffect(b.temp_f) - tempEffect(a.temp_f));
    if (Math.abs(gap) < 15 || !yds) return '';
    return whenB + ' (' + Math.round(b.temp_f) + '°F) was ' + Math.abs(gap) + '°F ' + (gap < 0 ? 'colder' : 'warmer') + ' than ' + whenA + ' (' + Math.round(a.temp_f) + '°F): that’s about ' + plural(yds, 'yd') + ' of carry, so some of the change is the weather.';
  }
  // ----- The combine: the same targets every time, 3 balls at each, every ball scored 0 to 100 -----
  // A ball's points: 100 on the target, down to 0 at a miss of a quarter of the target's distance
  // (25 yds at 100) or more. The miss is how far it finished from the target, long or short and
  // left or right (carry, and offline in yds). A drive's target is a carry to reach: falling
  // short of it is a miss, flying past it isn't. With no left or right number, carry alone.
  // (A quarter, not a fifth: scored against their own typical carries, a fifth left a quarter of
  // one golfer's hybrid shots with nothing, so a session told him little.)
  var COMBINE = { balls: 3, targets: 5, zeroAt: 0.25, round: 5 };
  function combinePoints(shot, target, driver) {
    if (!shot || !isNum(shot.carry_yds) || !isNum(target) || target <= 0) return null;
    var along = driver ? Math.max(0, target - shot.carry_yds) : shot.carry_yds - target;
    var side = isNum(shot.offline_ft) ? shot.offline_ft / 3 : 0;
    var miss = Math.sqrt(along * along + side * side);
    return Math.max(0, Math.round(100 * (1 - miss / (COMBINE.zeroAt * target))));
  }
  // A session's combine: its balls with a target_yds. → { score, mean, sd, balls, targets: [{ yds,
  // driver, club (the one hit most), n, score, points }] (shortest first, the drive last), session },
  // or null.
  function combineScore(session) {
    var by = {}, pts = [];
    sessionShots(session).forEach(function (x) {
      if (!x || !isNum(x.target_yds)) return;
      var drv = x.club === 'Driver', pt = combinePoints(x, x.target_yds, drv);
      if (pt == null) return;
      var k = (drv ? 'D' : 'T') + x.target_yds, t = by[k] || (by[k] = { yds: x.target_yds, driver: drv, clubs: {}, points: [] });
      t.points.push(pt);
      t.clubs[x.club] = (t.clubs[x.club] || 0) + 1;
      pts.push(pt);
    });
    if (!pts.length) return null;
    var targets = Object.keys(by).map(function (k) {
      var t = by[k], club = Object.keys(t.clubs).sort(function (a, b) { return t.clubs[b] - t.clubs[a]; })[0];
      return { yds: t.yds, driver: t.driver, club: club, n: t.points.length, score: ballStats(t.points).score, points: t.points };
    }).sort(function (a, b) { return (a.driver ? 1 : 0) - (b.driver ? 1 : 0) || a.yds - b.yds; });
    return Object.assign(ballStats(pts), { targets: targets, session: session });
  }
  // Balls' points → { score (their average, whole), mean, sd, balls }
  function ballStats(pts) {
    var mean = pts.reduce(function (a, b) { return a + b; }, 0) / pts.length;
    var sd = pts.length > 1 ? Math.sqrt(pts.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (pts.length - 1)) : 0;
    return { score: Math.round(mean), mean: mean, sd: sd, balls: pts.length };
  }
  // From one combine to the next: the change in score, and whether it's bigger than the spread of
  // their balls could make by luck (1.65 standard errors, as Progress's arrows). → { d, sig } or null.
  function combineChange(prev, cur) {
    if (!prev || !cur) return null;
    var se = Math.sqrt(prev.sd * prev.sd / prev.balls + cur.sd * cur.sd / cur.balls), d = cur.mean - prev.mean;
    return { d: cur.score - prev.score, sig: se > 0 ? Math.abs(d) > 1.65 * se : d !== 0 };
  }
  // Two combines on the targets both hit, for setting one against the other when their balls
  // differ (one skipped a target, or the drives joined later). → { a, b (each like ballStats, over
  // those targets' balls), same (the same targets), n (targets in common) }, or null with none.
  function combineShared(a, b) {
    if (!a || !b) return null;
    var key = function (t) { return (t.driver ? 'D' : 'T') + t.yds; };
    var kb = b.targets.map(key), both = a.targets.map(key).filter(function (k) { return kb.indexOf(k) >= 0; });
    if (!both.length) return null;
    var on = function (c) {
      var pts = [];
      c.targets.forEach(function (t) { if (both.indexOf(key(t)) >= 0) pts = pts.concat(t.points || []); });
      return pts.length ? ballStats(pts) : null;
    };
    var A = on(a), B = on(b);
    return A && B ? { a: A, b: B, same: both.length === a.targets.length && both.length === b.targets.length, n: both.length } : null;
  }
  // Every session's combine, oldest first.
  function combines(sessions) {
    return (sessions || []).slice().sort(compareSessions).map(combineScore).filter(Boolean);
  }
  // The targets to hit. A player's own `combine` block ({ targets: [yds], driver: yds }) wins;
  // then the ones his first combine was hit to, so every combine is scored against the same ones:
  // `start`, the plan his numbers gave just before it (as Practice showed it then), when every
  // target it has balls at is in it, so a combine still being hit, or added in two goes, keeps all
  // its targets; else the first combine's own. Before his first, up to 5 spread through his bag
  // from the number each club plays (Practice's typical carry), each to the nearest 5 yds. The
  // drive: the first combine with drives sets it; until one has, start's, or his driver's number
  // now (his driver may have no numbers when he starts). clubs: { club: carry }.
  // → { targets: [{ yds, club }], driver: { yds, club } or null, from: 'file' | 'first' | 'yardages' }
  function combinePlan(clubs, sessions, fixed, start) {
    var nearest = function (yds) {
      var best = null;
      Object.keys(clubs || {}).forEach(function (c) { if (c !== 'Driver' && isNum(clubs[c]) && (!best || Math.abs(clubs[c] - yds) < Math.abs(clubs[best] - yds))) best = c; });
      return best;
    };
    if (fixed && Array.isArray(fixed.targets) && fixed.targets.length) {
      return { targets: fixed.targets.filter(isNum).map(function (y) { return { yds: y, club: nearest(y) }; }),
        driver: isNum(fixed.driver) ? { yds: fixed.driver, club: 'Driver' } : null, from: 'file' };
    }
    var all = combines(sessions), first = all[0], now = yardagePlan(clubs);
    var drive = null;
    all.some(function (c) { drive = c.targets.filter(function (t) { return t.driver; })[0] || null; return !!drive; });
    if (first) {
      var own = first.targets.filter(function (t) { return !t.driver; });
      var keep = !!(start && start.targets && start.targets.length) && own.every(function (t) { return start.targets.some(function (q) { return q.yds === t.yds; }); });
      return { targets: (keep ? start.targets : own).map(function (t) { return { yds: t.yds, club: t.club || null }; }),
        driver: drive ? { yds: drive.yds, club: 'Driver' } : keep && start.driver ? { yds: start.driver.yds, club: 'Driver' } : now.driver,
        from: 'first', session: first.session };
    }
    return { targets: now.targets, driver: now.driver, from: 'yardages' };
  }
  // The plan from the numbers alone: each club's number to the nearest 5 (the shorter club where
  // two land on the same), then the ones nearest to evenly spaced points from his shortest to his
  // longest, and a drive at his driver's number. → { targets: [{ yds, club }], driver }
  function yardagePlan(clubs) {
    var r5 = function (v) { return Math.round(v / COMBINE.round) * COMBINE.round; };
    var byYds = {};
    Object.keys(clubs || {}).filter(function (c) { return c !== 'Driver' && isNum(clubs[c]) && clubs[c] > 0; })
      .sort(function (a, b) { return clubs[a] - clubs[b]; })
      .forEach(function (c) { var y = r5(clubs[c]); if (!byYds[y]) byYds[y] = c; });
    var ys = Object.keys(byYds).map(Number).sort(function (a, b) { return a - b; }), pick = [];
    if (ys.length <= COMBINE.targets) pick = ys;
    else {
      for (var i = 0; i < COMBINE.targets; i++) {
        var want = ys[0] + (ys[ys.length - 1] - ys[0]) * i / (COMBINE.targets - 1), best = null;
        ys.forEach(function (y) { if (pick.indexOf(y) < 0 && (best == null || Math.abs(y - want) < Math.abs(best - want))) best = y; });
        pick.push(best);
      }
      pick.sort(function (a, b) { return a - b; });
    }
    return { targets: pick.map(function (y) { return { yds: y, club: byYds[y] }; }),
      driver: isNum(clubs && clubs.Driver) && clubs.Driver > 0 ? { yds: r5(clubs.Driver), club: 'Driver' } : null };
  }
  // "Combine score: 62 (65 yds 71 · 85 yds 64 · Driver 48)."
  function combineText(c) {
    return 'Combine score: ' + c.score + ' of 100 (' + c.targets.map(function (t) { return (t.driver ? 'Driver' : t.yds + ' yds') + ' ' + t.score; }).join(' · ') + ').';
  }
  // The half swing for a yardage: the club and length whose carry is nearest, within `within`
  // yds (4). → { club, swing, carry, d } or null.
  function swingFor(yds, matrix, within) {
    var best = null;
    if (!isNum(yds)) return null;
    Object.keys(matrix || {}).forEach(function (c) {
      SWING_LENGTHS.forEach(function (len) {
        var m = matrix[c][len];
        if (!m || !isNum(m.carry)) return;
        var d = Math.abs(m.carry - yds);
        if (!best || d < best.d) best = { club: c, swing: len, carry: m.carry, d: d };
      });
    });
    return best && best.d <= (within == null ? 4 : within) ? best : null;
  }
  function clockMin(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? +m[1] * 60 + +m[2] : null; }
  function practiceSwings(shots) {
    var out = new Map(), list = (shots || []).filter(Boolean);
    // a wedge swing to 7:30, 9:00 or 10:30 (swing) is a half swing even if partial was left off
    list.forEach(function (s) { if (s.partial === true || SWING_LENGTHS.indexOf(s.swing) >= 0) out.set(s, 'partial'); });
    var rest = list.filter(function (s) { return !out.has(s); });
    if (rest.length < WARMUP.minSession) return out;
    var order = rest.map(function (s, i) { return { s: s, i: i, t: clockMin(s.time) }; }).filter(function (o) { return o.t != null; })
      .sort(function (a, b) { return a.t - b.t || a.i - b.i; });
    if (!order.length) return out;
    var first = order[0].t;
    var early = new Set(order.slice(0, WARMUP.balls).filter(function (o) { return o.t - first <= WARMUP.minutes; }).map(function (o) { return o.s; }));
    for (var found = true; found;) {
      found = false;
      rawMishits(rest.filter(function (s) { return !out.has(s); })).forEach(function (m) {
        if (early.has(m.shot) && misKind(m) === 'fat' && WARMUP.clubs.test(String(m.shot.club))) { out.set(m.shot, 'warm-up'); found = true; }
      });
    }
    return out;
  }
  function fullSwings(shots) { var easy = practiceSwings(shots); return (shots || []).filter(function (s) { return s && !easy.has(s); }); }
  // Practice swings across sessions, each judged within its own session.
  function sessionPractice(sessions) {
    var all = new Map();
    (sessions || []).forEach(function (s) { practiceSwings(sessionShots(s)).forEach(function (why, x) { all.set(x, why); }); });
    return all;
  }
  // "5 warm-up swings to start (PW, 44–50 yds)", for the highlights.
  function practiceText(easy) {
    var warm = [], part = [], clock = [];
    easy.forEach(function (why, s) { (why === 'warm-up' ? warm : SWING_LENGTHS.indexOf(s.swing) >= 0 ? clock : part).push(s); });
    var bits = [];
    function clubsOf(list) { return sortClubs(list.map(function (s) { return s.club; }).filter(function (c, i, a) { return c && a.indexOf(c) === i; })).join(', '); }
    function carries(list) { var v = list.map(function (s) { return s.carry_yds; }).filter(isNum); return v.length ? fmtRange(Math.min.apply(null, v), Math.max.apply(null, v)) + ' yds' : ''; }
    if (warm.length) bits.push(plural(warm.length, 'warm-up swing') + ' to start (' + [clubsOf(warm), carries(warm)].filter(Boolean).join(', ') + ')');
    if (clock.length) {
      var lens = SWING_LENGTHS.filter(function (l) { return clock.some(function (s) { return s.swing === l; }); });
      bits.push(plural(clock.length, 'wedge swing') + ' to ' + joinList(lens) + ' (' + [clubsOf(clock), carries(clock)].filter(Boolean).join(', ') + ')');
    }
    if (part.length) bits.push(plural(part.length, 'half swing or drill ball', 'half swings or drill balls') + ' (' + [clubsOf(part), carries(part)].filter(Boolean).join(', ') + ')');
    return bits.length ? cap1(joinList(bits)) + ': left out of the numbers, and not counted as mis-hits.' + (clock.length ? ' The wedge swings are in Practice’s wedge matrix.' : '') : '';
  }
  function cap1(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }

  // The best run: the most solid, on-line shots in a row, in time order within a session (not a
  // likely mis-hit, and finishing within GOALS.lineFt of the line; outliers count, as solid
  // contact). Warm-up and half swings (practiceSwings), and shots with no left or right number,
  // are passed over: they neither count nor break the run. A run never crosses sessions.
  // → { n, session, from, to (its first and last shot), balls }, or null when no shot counts.
  function bestRun(sessions) {
    var best = null;
    (sessions || []).forEach(function (s) {
      var mis = sessionMishits([s]), run = [];
      fullSwings(sessionShots(s)).map(function (x, i) { return { x: x, i: i, t: clockMin(x.time) }; })
        .sort(function (a, b) { return (a.t == null || b.t == null ? 0 : a.t - b.t) || a.i - b.i; })
        .forEach(function (o) {
          var x = o.x;
          if (!isNum(x.offline_ft)) return;
          if (!mis.has(x) && Math.abs(x.offline_ft) <= GOALS.lineFt) {
            run.push(x);
            if (!best || run.length > best.n) best = { n: run.length, session: s, from: run[0], to: x, balls: run.slice() };
          } else run = [];
        });
    });
    return best;
  }
  // Weeks in a row with a range session (Monday to Sunday; a session with a rough date doesn't
  // count). The current run stays alive through a week that hasn't had one yet, until a whole
  // week goes by without one.
  // → { current, best, bestFrom, bestTo (the Monday of its first week and the Sunday of its
  //   last, YYYY-MM-DD), thisWeek (a session this week already) }; today: 'YYYY-MM-DD'.
  // A run this long is worth a highlight.
  var RUN_MIN = 3;
  // "Best run: 12 solid shots in a row within 10 yds of the line (09:40–09:58)." Over several
  // sessions it names the day too.
  function runText(run, many) {
    var t = run.from.time && run.to.time ? (run.from.time === run.to.time ? run.from.time : run.from.time + '–' + run.to.time) : '';
    var when = [many ? fmtDate(run.session.date, { short: true }) : '', t].filter(Boolean).join(', ');
    return 'Best run: ' + run.n + ' solid shots in a row within ' + (GOALS.lineFt / 3) + ' yds of the line' + (when ? ' (' + when + ')' : '') + '.';
  }
  // A session whose day isn't known (date_approx, or a note saying "on or before" or "approximate").
  function dateApprox(s) { return !!s && (s.date_approx === true || /on or before|approximate|not stated/i.test(String(s.date_note || ''))); }
  function weekStreak(sessions, today) {
    var weeks = {}, list = [];
    function weekOf(d) { return Math.floor((d + 3) / 7); }   // 1 Jan 1970 was a Thursday, so weeks start on Monday
    function iso(d) { var t = new Date(d * 864e5); return t.getUTCFullYear() + '-' + ('0' + (t.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + t.getUTCDate()).slice(-2); }
    (sessions || []).forEach(function (s) { var d = s && !dateApprox(s) ? dayOf(s.date) : null; if (d != null && !weeks[weekOf(d)]) { weeks[weekOf(d)] = true; list.push(weekOf(d)); } });
    list.sort(function (a, b) { return a - b; });
    var out = { current: 0, best: 0, bestFrom: null, bestTo: null }, run = 0;
    list.forEach(function (w, i) {
      run = i && w === list[i - 1] + 1 ? run + 1 : 1;
      if (run > out.best) { out.best = run; out.bestFrom = iso((w - run + 1) * 7 - 3); out.bestTo = iso(w * 7 + 3); }
    });
    var now = dayOf(today);
    out.thisWeek = false;
    if (now != null) {
      var w = weekOf(now);
      out.thisWeek = !!weeks[w];
      if (!weeks[w]) w--;
      while (weeks[w]) { out.current++; w--; }
    }
    return out;
  }

  // Likely mis-hits, judged within each session, so a shot's status doesn't
  // change with whatever other sessions it's pooled with.
  function sessionMishits(sessions) {
    var set = new Set();
    (sessions || []).forEach(function (s) { mishits(sessionShots(s)).forEach(function (m) { set.add(m.shot); }); });
    return set;
  }
  // Outliers, judged within each session the same way.
  function sessionOutliers(sessions) {
    var set = new Set();
    (sessions || []).forEach(function (s) { outliers(sessionShots(s)).forEach(function (o) { set.add(o.shot); }); });
    return set;
  }

  // { club: { club, shots: [full swings], solid: [...], mis: [...], outliers: [...], easy: [practice swings],
  //   ranges: { metric: {min,max,avg?} } } }
  // Every computed number uses `solid`. Mis-hits and outliers stay in `shots` for
  // the charts, and outliers still count as solid contact (see solidCount). Warm-ups and
  // half swings (practiceSwings) are only in `easy`, so no number or rate counts them.
  function clubData(sessions) {
    var out = {};
    var mis = sessionMishits(sessions), odd = sessionOutliers(sessions), easy = sessionPractice(sessions);
    function get(c) { return out[c] || (out[c] = { club: c, shots: [], solid: [], mis: [], outliers: [], easy: [], ranges: {} }); }
    (sessions || []).forEach(function (s) {
      sessionShots(s).forEach(function (shot) {
        if (!shot.club) return;
        var e = get(shot.club);
        if (easy.has(shot)) { e.easy.push(shot); return; }
        e.shots.push(shot);
        (mis.has(shot) ? e.mis : odd.has(shot) ? e.outliers : e.solid).push(shot);
      });
      if (hasSummary(s)) {
        Object.keys(s.summary).forEach(function (club) {
          var e = get(club), metrics = s.summary[club] || {};
          Object.keys(metrics).forEach(function (key) {
            var r = metrics[key];
            if (r && typeof r === 'object' && (isNum(r.min) || isNum(r.max) || isNum(r.avg))) e.ranges[key] = r;
          });
        });
      }
    });
    return out;
  }
  function entryHasData(e) { return !!e && (e.shots.length > 0 || Object.keys(e.ranges).length > 0); }
  // Shots with solid contact: every shot but the likely mis-hits, so outliers count.
  // Solid contact counts only the shots it can judge: those with a carry or a launch, the numbers
  // the mis-hit rule reads (a screen that gave only a total can't say how a ball was struck).
  function judgeable(shot) { return !!shot && (isNum(shot.carry_yds) || isNum(shot.launch_deg)); }
  function judged(entry) { return entry && entry.shots ? entry.shots.filter(judgeable).length : 0; }
  function solidCount(entry) { return entry && entry.shots ? Math.max(0, judged(entry) - (entry.mis || []).length) : 0; }
  function solidPct(entry) { var n = judged(entry); return n ? 100 * solidCount(entry) / n : null; }
  var SOLID_METRIC = { key: 'solid_pct', label: 'Solid contact', unit: '%', dec: 0 };

  // Where a club's solid shots land, seen from above (Stats' carry gapping): those with both a
  // carry and a left/right number (offline, in yards), and an oval round their average,
  // LANDING_K (1.5) standard deviations each way, which holds about 2 of every 3 shots for an
  // ordinary spread: the same oval the game draws on the map. Mis-hits and outliers are left out,
  // as in the averages. With under LANDING_MIN (5) such shots there's no oval.
  // → { pts: [{ shot, x, y }], n, cx, cy, rx, ry, inside (how many sit in the oval) }, with rx, ry and
  //   inside null when there's no oval; or null when the club has no such shot.
  var LANDING_K = 1.5, LANDING_MIN = 5;
  function landingArea(entry) {
    if (!entry || !entry.solid) return null;
    var pts = entry.solid.filter(function (s) { return isNum(s.carry_yds) && isNum(s.offline_ft); })
      .map(function (s) { return { shot: s, x: s.offline_ft / 3, y: s.carry_yds }; });
    if (!pts.length) return null;
    var n = pts.length;
    function mean(k) { return pts.reduce(function (t, p) { return t + p[k]; }, 0) / n; }
    var cx = mean('x'), cy = mean('y'), out = { pts: pts, n: n, cx: cx, cy: cy, rx: null, ry: null, inside: null };
    if (n < LANDING_MIN) return out;
    function sd(k, m) { return Math.sqrt(pts.reduce(function (t, p) { return t + (p[k] - m) * (p[k] - m); }, 0) / (n - 1)); }
    // never under 2 yds either way, as in the game, so a tight group still shows
    out.rx = Math.max(2, LANDING_K * sd('x', cx));
    out.ry = Math.max(2, LANDING_K * sd('y', cy));
    out.inside = pts.filter(function (p) { var a = (p.x - cx) / out.rx, b = (p.y - cy) / out.ry; return a * a + b * b <= 1 + 1e-9; }).length;
    return out;
  }
  // Then vs now: how a club's landing area moved between two sets of shots (landingArea's, then
  // and now), in yds: carry (+ longer), side (+ right), wide and deep (the oval's width across
  // and its length front to back, + bigger). Null unless both have an oval.
  function landingChange(now, then) {
    if (!now || !then || !now.rx || !then.rx) return null;
    return { carry: now.cy - then.cy, side: now.cx - then.cx, wide: 2 * (now.rx - then.rx), deep: 2 * (now.ry - then.ry) };
  }

  // "Needs work" flags for one club, from its solid shots. Three simple rules a
  // beginner can act on:
  //   contact:   fewer than 80% of the club's shots were solid
  //   direction: the average shot finishes 10+ yds left or right of the target
  //              (a third of a 30-yard fairway)
  //   distance:  carry varies a lot: standard deviation over 15% of the average
  //              carry, judged only with 4+ solid shots
  // Each flag names the stat it belongs to (`key`) so the page can highlight it.
  //   on line:   under half his solid shots within 10 yds of the line (5+ shots),
  //              when the average miss alone doesn't say so (a miss both ways)
  // The direction rules need 4+ solid shots, so one stray shot isn't a pattern.
  var NEEDS_WORK = { solidPct: 80, missYds: 10, carryCv: 0.15, minCvShots: 4, minMissShots: 4, onLine: 0.5, minLineShots: 5 };
  function needsWork(entry) {
    var out = [];
    if (!entry || !entry.shots || !entry.shots.length) return out;
    var sp = solidPct(entry);
    if (sp != null && sp < NEEDS_WORK.solidPct) {
      out.push({ kind: 'contact', key: 'solid_pct', text: entry.mis.length + ' of ' + plural(entry.shots.length, 'shot') + ' were mis-hits' });
    }
    var off = summarize(entry.solid, 'offline_ft');
    if (off.n >= NEEDS_WORK.minMissShots && Math.abs(off.avg) / 3 >= NEEDS_WORK.missYds) {
      out.push({ kind: 'direction', key: 'offline_ft', text: 'misses about ' + fmtNum(Math.abs(off.avg) / 3, 0) + ' yds ' + (off.avg < 0 ? 'left' : 'right') + ' on average' });
    } else if (off.n >= NEEDS_WORK.minLineShots) {
      var on = off.values.filter(function (v) { return Math.abs(v) <= GOALS.lineFt; }).length;
      if (on / off.n < NEEDS_WORK.onLine) {
        var lefts = off.values.filter(function (v) { return v < -GOALS.lineFt; }).length, rights = off.values.filter(function (v) { return v > GOALS.lineFt; }).length;
        var way = lefts && rights && Math.min(lefts, rights) >= 0.25 * (lefts + rights) ? ', missing both ways' : lefts > rights ? ', mostly left' : ', mostly right';
        out.push({ kind: 'direction', key: 'offline_spread', text: 'only ' + on + ' of ' + off.n + ' finished within 10 yds of the line' + way });
      }
    }
    var car = summarize(entry.solid, 'carry_yds');
    if (car.n >= NEEDS_WORK.minCvShots && car.avg > 0 && isNum(car.sd) && car.sd / car.avg > NEEDS_WORK.carryCv) {
      out.push({ kind: 'distance', key: 'carry_yds', text: 'carry varies a lot, ' + fmtRaw(car.min) + ' to ' + fmtRaw(car.max) + ' yds' });
    }
    return out;
  }

  // Personal and coach goals: the shared list from the data file
  // (`personal_goals`), plus changes made on this device:
  // { added: [goal], edits: { id: { done, text, check } }, removed: [id] }.
  // A goal is { id, text, source: 'coach' | 'me', added: 'YYYY-MM-DD', done }, and check: false
  // when he's told the tracker not to measure it (js/goals.js).
  function mergeGoals(fileGoals, localGoals) {
    var lg = localGoals || {};
    var removed = lg.removed || [], edits = lg.edits || {};
    var out = [], seen = {};
    (Array.isArray(fileGoals) ? fileGoals : []).concat(Array.isArray(lg.added) ? lg.added : []).forEach(function (g) {
      if (!g || typeof g !== 'object' || !g.id || !g.text || seen[g.id] || removed.indexOf(g.id) >= 0) return;
      seen[g.id] = true;
      var e = edits[g.id] || {}, goal = {
        id: g.id, text: e.text || g.text, source: /coach/i.test(String(g.source || '')) ? 'coach' : 'me',
        added: g.added || null, done: e.done != null ? !!e.done : !!g.done
      };
      if ((e.check != null ? e.check : g.check) === false) goal.check = false;
      out.push(goal);
    });
    return out;
  }

  // Apply this device's goal changes to a parsed data file, for saving it back to
  // the repo. Returns a new object with the same key order (personal_goals goes
  // before sessions if it wasn't there), or null when nothing would change.
  function applyGoals(fileObj, localGoals) {
    if (!fileObj || typeof fileObj !== 'object') return null;
    var before = Array.isArray(fileObj.personal_goals) ? fileObj.personal_goals : [];
    var merged = mergeGoals(before, localGoals);
    if (JSON.stringify(merged) === JSON.stringify(before)) return null;
    var out = {}, placed = false;
    Object.keys(fileObj).forEach(function (k) {
      if (k === 'personal_goals') { out.personal_goals = merged; placed = true; return; }
      if (k === 'sessions' && !placed) { out.personal_goals = merged; placed = true; }
      out[k] = fileObj[k];
    });
    if (!placed) out.personal_goals = merged;
    return out;
  }

  // ---------------------------------------------------------------------------
  // This device's changes to the sessions in the data file
  // ---------------------------------------------------------------------------
  // A phone keeps only what it changed in a session from the data file, never a copy of the
  // whole session, so fixes made in the file later (a shot added, a number corrected) still
  // reach it. An edit: { notes: [coaching notes, when changed here], gone: [ids of the file's
  // shots deleted here], added: [shots added here, in order] }. Sessions added on the phone
  // itself are kept whole (local.sessions); local.edits maps a file session's id to its edit.
  function cloneJSON(o) { return JSON.parse(JSON.stringify(o)); }
  function emptyEdit(e) { return !e || (!Array.isArray(e.notes) && !(e.gone && e.gone.length) && !(e.added && e.added.length)); }
  // Two rows that are one shot: the same time, club and every number.
  function sameShot(a, b) {
    if (!a || !b || (a.club || null) !== (b.club || null) || (normTime(a.time) || null) !== (normTime(b.time) || null)) return false;
    return METRICS.every(function (m) { var x = a[m.key], y = b[m.key]; return isNum(x) || isNum(y) ? isNum(x) && isNum(y) && Math.abs(x - y) < 1e-9 : true; });
  }
  // Two that only share an id, because each was numbered on a phone of its own: most of their numbers aren't the same. (One
  // that's had a number put right since is still the same shot.)
  function otherShot(a, b) {
    var both = ROW_KEYS.filter(function (k) { return isNum(a[k]) && isNum(b[k]); }), same = both.filter(function (k) { return Math.abs(a[k] - b[k]) < 1e-9; }).length;
    return both.length > 0 && same < both.length / 2 && (both.length > 2 || (normTime(a.time) || '') !== (normTime(b.time) || ''));
  }
  // The next shot id for a session, continuing its sequence ("2026-11-01-049" after "-048");
  // a session whose ids don't share one pattern numbers on from "{session id}-".
  function nextShotId(s) {
    var shots = sessionShots(s);
    var ids = new Set(shots.map(function (x) { return x.id; }));
    var ms = shots.map(function (x) { return /^(.*?)(\d+)$/.exec(x.id || ''); }).filter(Boolean);
    var prefix = s.id + '-', width = 3, n = shots.length + 1, id;
    if (ms.length && ms.length === shots.length && ms.every(function (m) { return m[1] === ms[0][1]; })) {
      prefix = ms[0][1]; width = ms[0][2].length; n = Math.max.apply(null, ms.map(function (m) { return +m[2]; })) + 1;
    }
    do { id = prefix + String(n).padStart(width, '0'); n++; } while (ids.has(id));
    return id;
  }
  // A file session with this device's changes on top, its shots in time order.
  function applyEdits(s, e) {
    if (emptyEdit(e)) return s;
    var gone = new Set(e.gone || []), have = new Set();
    sessionShots(s).forEach(function (x) { if (x.id && !gone.has(x.id)) have.add(x.id); });
    var added = (e.added || []).filter(function (x) { return x && typeof x === 'object' && !(x.id && have.has(x.id)); });
    var out = Object.assign({}, s, { shots: editedShots(sessionShots(s), gone, added) });
    if (Array.isArray(e.notes)) out.coaching_notes = e.notes.slice();
    if (added.length && out.shot_level_data === false) out.shot_level_data = true;
    hasNow(out, added);
    return out;
  }
  // A session's shots without the ones that are gone, and with the ones added, in time order. One that's been put right is the old one
  // gone and a copy of it added, which goes where that was: there can be a few in a minute.
  function editedShots(shots, gone, added) {
    var left = added.slice(), out = [];
    shots.forEach(function (x) {
      var copy = x.id && gone.has(x.id) ? ballIn(x, left) : x;
      if (copy && copy !== x) left.splice(left.indexOf(copy), 1);
      if (copy) out.push(copy);
    });
    return added.length ? inTimeOrder(out.concat(left)) : out;
  }
  // (shots added to a session can have a number that none of its others did)
  function hasNow(s, add) {
    if (add.length && Array.isArray(s.metrics_not_available)) s.metrics_not_available = s.metrics_not_available.filter(function (k) { return !add.some(function (x) { return isNum(x[k]); }); });
  }
  // What a whole copy of a file session (the way older versions of the page kept a change, or
  // an imported session) changed, as an edit: its coaching notes when they differ, the shots it
  // has that the file doesn't (added here), and the file's shots it doesn't have that come
  // before the last file shot it does have (deleted here). A file shot after that is one the file
  // gained since the copy was made, so it shows. A shot in both keeps the file's numbers: the page
  // can't change a shot's numbers, so a difference is a fix made in the file. null: no change.
  function sessionDiff(fileS, copy) {
    var fs = sessionShots(fileS), cs = sessionShots(copy), fBy = {}, cBy = {}, last = -1, e = {};
    fs.forEach(function (x) { if (x.id) fBy[x.id] = x; });
    cs.forEach(function (x) { if (x.id) cBy[x.id] = x; });
    function inBoth(x, by) { return !!x.id && !!by[x.id] && !otherShot(x, by[x.id]); }
    fs.forEach(function (x, i) { if (inBoth(x, cBy)) last = i; });
    var fn = asList(fileS && fileS.coaching_notes), cn = asList(copy && copy.coaching_notes);
    if (JSON.stringify(fn) !== JSON.stringify(cn)) e.notes = cn;
    var gone = fs.filter(function (x, i) { return x.id && !inBoth(x, cBy) && i < last; }).map(function (x) { return x.id; });
    if (gone.length) e.gone = gone;
    var added = newRows(fs.filter(function (x) { return !inBoth(x, cBy); }), cs.filter(function (x) { return !inBoth(x, fBy); })).map(cloneJSON);
    if (added.length) e.added = added;
    return emptyEdit(e) ? null : e;
  }
  function combineEdits(a, b) {
    if (emptyEdit(a)) return b;
    if (emptyEdit(b)) return a;
    var out = {};
    if (Array.isArray(b.notes) || Array.isArray(a.notes)) out.notes = Array.isArray(b.notes) ? b.notes : a.notes;
    var gone = (a.gone || []).concat((b.gone || []).filter(function (id) { return (a.gone || []).indexOf(id) < 0; }));
    if (gone.length) out.gone = gone;
    var ids = new Set((a.added || []).map(function (x) { return x.id; }));
    var added = (a.added || []).concat((b.added || []).filter(function (x) { return !ids.has(x.id); }));
    if (added.length) out.added = added;
    return out;
  }
  // This device's changes brought up to date with the data file: a whole copy of a session the
  // file has (from an older version of the page, or a session added here and since put in the
  // file) becomes an edit; a change the file has caught up with goes (notes the same as the file's,
  // a deleted shot the file no longer has, an added shot the file now has); an added shot that only
  // shares its id with one of the file's gets a new id. local: { sessions, edits, ... }.
  // → { local (a new object), changed }
  function reconcileLocal(fileSessions, local) {
    local = local || {};
    var byId = {}, changed = false, edits = {};
    (fileSessions || []).forEach(function (s) { if (s && s.id) byId[s.id] = s; });
    Object.keys(local.edits || {}).forEach(function (id) { edits[id] = local.edits[id]; });
    var sessions = (local.sessions || []).filter(function (s) {
      var f = s && byId[s.id];
      if (!f) return true;
      var d = sessionDiff(f, s);
      if (d) edits[s.id] = combineEdits(edits[s.id], d);
      changed = true;
      return false;
    });
    Object.keys(edits).forEach(function (id) {
      var f = byId[id], e = edits[id];
      if (!f) return; // kept for when the file has the session again
      var fileShots = sessionShots(f), ids = new Set(fileShots.map(function (x) { return x.id; }).filter(Boolean));
      var out = {};
      if (Array.isArray(e && e.notes)) {
        if (JSON.stringify(asList(f.coaching_notes)) !== JSON.stringify(asList(e.notes))) out.notes = e.notes; else changed = true;
      }
      var gone = ((e && e.gone) || []).filter(function (g) { return ids.has(g); });
      if (gone.length) out.gone = gone;
      if (gone.length !== ((e && e.gone) || []).length) changed = true;
      var added = [], cur = { id: id, shots: fileShots.slice() };
      ((e && e.added) || []).forEach(function (x) {
        if (!x || typeof x !== 'object') { changed = true; return; }
        if (x.id && ids.has(x.id)) {
          var twin = fileShots.filter(function (y) { return y.id === x.id; })[0];
          changed = true;
          if (sameShot(twin, x)) return; // the file has it now
          x = Object.assign({}, x, { id: nextShotId({ id: id, shots: cur.shots.concat(added) }) });
        }
        if (x.id) ids.add(x.id);
        added.push(x);
      });
      // (one that went in the file as another number, and the answer never came back)
      var left = newRows(fileShots.filter(function (x) { return !(x.id && gone.indexOf(x.id) >= 0); }), added);
      if (left.length !== added.length) changed = true;
      if (left.length) out.added = left;
      if (emptyEdit(out)) { delete edits[id]; changed = true; } else edits[id] = out;
    });
    return { local: Object.assign({}, local, { sessions: sessions, edits: edits }), changed: changed };
  }
  // The sessions to show: the file's (minus the ones deleted on this device), each with this
  // device's changes on top, and the ones added on this device, in date order.
  // → [{ s, source: 'file' | 'edited' | 'local' }]
  function mergeLocalSessions(fileSessions, local) {
    var L = reconcileLocal(fileSessions, local).local, hidden = new Set(L.hidden || []), byId = new Map();
    (fileSessions || []).forEach(function (s) {
      if (!s || !s.id || hidden.has(s.id) || byId.has(s.id)) return;
      var e = L.edits[s.id];
      byId.set(s.id, emptyEdit(e) ? { s: s, source: 'file' } : { s: applyEdits(s, e), source: 'edited' });
    });
    L.sessions.forEach(function (s) { if (s && s.id && !byId.has(s.id)) byId.set(s.id, { s: s, source: 'local' }); });
    return Array.from(byId.values()).sort(function (a, b) { return compareSessions(a.s, b.s); });
  }

  // ----- Sessions a phone saves into the data file (a photo's shots, or ones typed in) -----
  // "13:05" as people say it: "1:05 PM".
  function clockTime(t) {
    var m = /^(\d{2}):(\d{2})/.exec(normTime(t) || '');
    return m ? (+m[1] % 12 || 12) + ':' + m[2] + (+m[1] < 12 ? ' AM' : ' PM') : '';
  }
  // Whether two rows are one shot, read twice: the same minute and club and every number but one
  // at most (one put right since), or every number the same with the club put right since. With
  // no time to go by, everything has to match.
  var ROW_KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'curve_ft', 'offline_ft'];
  function sameRow(a, b) {
    if (!a || !b || (normTime(a.time) || null) !== (normTime(b.time) || null)) return false;
    if (!normTime(a.time)) return sameShot(a, b);
    var both = ROW_KEYS.filter(function (k) { return isNum(a[k]) && isNum(b[k]); });
    var off = both.filter(function (k) { return Math.abs(a[k] - b[k]) > 1e-9; }).length;
    return (a.club || null) === (b.club || null) ? (both.length >= 4 ? off <= 1 : sameShot(a, b)) : both.length >= 6 && off === 0;
  }
  // The same shot in two places that round its numbers their own way (a bay's screen and its phone app, a file and a photo of
  // the list), one of which doesn't say when it was hit: at least five numbers in both, and none further apart than rounding
  // puts them. (No two shots in a session of anybody's in the tests are that close.)
  var ROUNDED = { carry_yds: 0.51, total_yds: 0.51, ball_speed_mph: 0.51, launch_deg: 0.51, landing_deg: 0.51, apex_ft: 1.51, curve_ft: 1.51, offline_ft: 1.51 };
  function nearRow(a, b) {
    if (!a || !b || (normTime(a.time) && normTime(b.time)) || (a.date && b.date && a.date !== b.date)) return false;
    var both = ROW_KEYS.filter(function (k) { return isNum(a[k]) && isNum(b[k]); });
    return both.length >= ((a.club || null) === (b.club || null) ? 5 : 7) && both.every(function (k) { return Math.abs(a[k] - b[k]) <= ROUNDED[k]; });
  }
  // The shot in a list that this ball is, from the few of its numbers that are kept with a swing: the same minute and carry,
  // and the same side and ball speed where both have them. (Not the club, which he may have put right since.) → it, or null
  function ballIn(r, shots) {
    var t = r && normTime(r.time), same = function (a, b) { return !isNum(a) || !isNum(b) || Math.abs(a - b) < 0.051; };
    if (!t || !isNum(r.carry_yds)) return null;
    return (shots || []).filter(function (x) { return x && normTime(x.time) === t && isNum(x.carry_yds) && same(r.carry_yds, x.carry_yds) && same(r.offline_ft, x.offline_ft) && same(r.ball_speed_mph, x.ball_speed_mph); })[0] || null;
  }
  // The rows a list of shots doesn't have yet (each shot it has stands for one row). near: one that's the same but for
  // rounding is there too (for looking shots over, where he's told; two phones' own changes go by sameRow alone).
  function newRows(shots, rows, near) {
    var pool = (shots || []).slice();
    function without(list, same) {
      return list.filter(function (r) {
        var i = -1;
        pool.some(function (x, j) { if (same(x, r)) { i = j; return true; } return false; });
        if (i < 0) return true;
        pool.splice(i, 1);
        return false;
      });
    }
    var left = without(rows || [], sameRow);
    return near ? without(left, nearRow) : left;
  }
  // Shots in time order, ones in the same minute as they were; one with no time stays after the
  // shot before it.
  function inTimeOrder(shots) {
    var last = '';
    return shots.map(function (x, i) { var t = normTime(x && x.time); if (t) last = t; return { x: x, t: last, i: i }; })
      .sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : a.i - b.i; }).map(function (o) { return o.x; });
  }
  // Why a session can't go in the data file (its checks would fail there), in words, or ''.
  var FILE_CLUB = /^(Driver|[2-9]w|[2-7]hy|[2-9]i|PW|GW|SW|LW|\d{2}°)$/;
  function fileTrouble(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) return 'the session has no date';
    var odd = sessionShots(s).filter(function (x) { return !FILE_CLUB.test(x.club || ''); })[0];
    return odd ? 'one of its shots has a club the tracker doesn’t know (' + (odd.club || 'none') + ')' : '';
  }
  // The data file with sessions from this phone in it (a new object), or null when it has them
  // all already. sent: [{ id, session }] (one added on this phone, whole) and [{ id, edit }] (what
  // this phone changed in one from the file). A shot the file already has isn't added twice, even
  // when another phone added it meanwhile; every session stays in time order; a new session goes
  // in by date; and a new club joins the clubs list.
  function putSessions(file, sent) {
    var out = Object.assign({}, file), list = (Array.isArray(file && file.sessions) ? file.sessions : []).slice(), changed = false;
    var used = new Set();
    list.forEach(function (s) { sessionShots(s).forEach(function (x) { if (x.id) used.add(x.id); }); });
    // shots for a session, each with an id no other shot has
    function withIds(s, add) {
      var cur = { id: s.id, shots: sessionShots(s).slice() };
      add.forEach(function (x) {
        var y = Object.assign({}, x);
        if (!y.id || used.has(y.id)) { y.id = nextShotId(cur); while (used.has(y.id)) y.id = y.id.replace(/\d+$/, function (n) { return String(+n + 1).padStart(n.length, '0'); }); }
        used.add(y.id);
        cur.shots.push(y);
      });
      return cur.shots;
    }
    (sent || []).forEach(function (q) {
      var i = list.findIndex(function (s) { return s && s.id === q.id; }), f = list[i], next;
      if (i < 0) {
        if (!q.session) return;
        next = cloneJSON(q.session);
        next.shots = inTimeOrder(withIds({ id: next.id, shots: [] }, sessionShots(q.session)));
        var at = list.findIndex(function (s) { return compareSessions(next, s) < 0; });
        list.splice(at < 0 ? list.length : at, 0, next);
        changed = true;
        return;
      }
      var e = q.session ? { added: sessionShots(q.session) } : q.edit || {}, gone = new Set(e.gone || []);
      var kept = sessionShots(f).filter(function (x) { return !(x.id && gone.has(x.id)); }), add = newRows(kept, e.added);
      next = Object.assign({}, f);
      if (add.length || kept.length !== sessionShots(f).length) {
        next.shots = inTimeOrder(editedShots(sessionShots(f), gone, withIds({ id: f.id, shots: kept }, add).slice(kept.length)));
        if (add.length && next.shot_level_data === false) next.shot_level_data = true;
        hasNow(next, add);
      }
      if (Array.isArray(e.notes) && JSON.stringify(asList(f.coaching_notes)) !== JSON.stringify(e.notes)) next.coaching_notes = e.notes.slice();
      if (JSON.stringify(next) !== JSON.stringify(f)) { list[i] = next; changed = true; }
    });
    if (!changed) return null;
    var clubs = Object.assign({}, out.clubs || {});
    list.forEach(function (s) { sessionShots(s).forEach(function (x) { if (x.club && !clubs[x.club]) clubs[x.club] = clubName(x.club); }); });
    out.clubs = clubs;
    out.sessions = list;
    return out;
  }
  // The data file with whole parts of it as they were set on a phone (parts: { my_courses: […] }; null takes
  // one out) and without the sessions deleted there (gone: their ids): a new object, or null when it's like
  // that already. A new part goes in before the sessions.
  function putParts(file, parts, gone) {
    var out = {}, changed = false, set = parts || {}, list = Array.isArray(file && file.sessions) ? file.sessions : [];
    function put(k) { if (set[k] != null || k === 'baseline_session_id') out[k] = set[k]; }
    Object.keys(set).forEach(function (k) { if (JSON.stringify(set[k] == null ? null : set[k]) !== JSON.stringify(file[k] == null ? null : file[k])) changed = true; });
    Object.keys(file).forEach(function (k) {
      if (k === 'sessions') Object.keys(set).forEach(function (n) { if (!(n in file)) put(n); });
      if (k in set) put(k); else out[k] = file[k];
    });
    if ((gone || []).length && list.some(function (s) { return gone.indexOf(s.id) >= 0; })) {
      out.sessions = list.filter(function (s) { return gone.indexOf(s.id) < 0; });
      changed = true;
    }
    return changed ? out : null;
  }
  // Sessions that already hold most of these rows, under any date: the same photos added before.
  // Times are left out, and so is one number either way. -> [{ s, same }], the closest first.
  function twinSessions(sessions, rows) {
    var KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'landing_deg'];
    function sig(x) { return KEYS.map(function (k) { return x[k]; }).join('|'); }
    return (sessions || []).map(function (s) {
      var pool = {}, same = 0;
      sessionShots(s).forEach(function (x) { var k = sig(x); pool[k] = (pool[k] || 0) + 1; });
      (rows || []).forEach(function (r) { var k = sig(r); if (pool[k]) { pool[k]--; same++; } });
      return { s: s, same: same };
    }).filter(function (o) { return o.same >= 5 && o.same >= 0.4 * rows.length; }).sort(function (a, b) { return b.same - a.same; });
  }

  // Ballpark launch windows (degrees) for a modest swing speed. Slower swings
  // launch a little higher than tour players, so these sit a few degrees above
  // tour averages. They're targets to aim at, not hard rules. The wedges follow the
  // same 64%-of-loft rule as a listed loft (about 50° gap, 56° sand and 60° lob wedges).
  // The driver's is higher still: off a tee a slower swing needs more launch (fitting
  // charts put the best at about 15–18° for an 80 mph swing), so it isn't held to a
  // strong player's 10–13°.
  var LAUNCH_WINDOWS = {
    LW: [36, 40], SW: [34, 38], GW: [30, 34], PW: [26, 30],
    '9i': [23, 27], '8i': [21, 25], '7i': [19, 23], '6i': [17, 21], '5i': [15, 19], '4i': [14, 18], '3i': [13, 17],
    '6hy': [16, 20], '5hy': [15, 19], '4hy': [14, 18], '3hy': [13, 17],
    '7w': [13, 17], '5w': [12, 16], '4w': [11, 15], '3w': [11, 15], Driver: [14, 18]
  };
  // A player's clubs, from his data file: equipment.bag = { "7i": { model, loft_deg }, ... }.
  function clubSpec(club, equip) {
    var bag = equip && equip.bag;
    return bag && bag[club] && typeof bag[club] === 'object' ? bag[club] : null;
  }
  function clubLoft(club, equip) {
    var spec = clubSpec(club, equip);
    return spec && isNum(spec.loft_deg) ? spec.loft_deg : null;
  }
  // Launch window for a club. When the player's data file gives the club's loft,
  // the window is ±2° around what a solid strike at a modest swing speed usually
  // launches at: about 64% of the loft for irons and wedges, 68% for hybrids
  // (their weight sits lower and farther back), 75% for fairway woods, and about
  // 3° above the loft for a driver hit off a tee. Without a loft, the ballpark
  // LAUNCH_WINDOWS apply.
  var LAUNCH_PER_LOFT = { iron: 0.64, hybrid: 0.68, wood: 0.75 };
  function clubKind(club) {
    var c = String(club);
    if (c === 'Driver') return 'driver';
    if (/^\d+w$/.test(c)) return 'wood';
    if (/^\d+hy$/.test(c)) return 'hybrid';
    return 'iron';
  }
  function launchWindow(club, equip) {
    var loft = clubLoft(club, equip);
    if (loft != null) {
      var kind = clubKind(club);
      var c = roundHalfEven(kind === 'driver' ? loft + 3 : LAUNCH_PER_LOFT[kind] * loft, 0);
      return [c - 2, c + 2];
    }
    return LAUNCH_WINDOWS[club] || null;
  }

  // ----- Pure strikes: what a well-struck shot does for this player -----
  // His best-struck shots with a club: solid shots that weren't launched more
  // than 4° below the club's launch window (those are usually thin), then the top
  // quarter by ball speed (at least 2 shots; equal speeds, as whole mph often are,
  // go to the longer carry). Ball speed is the best sign of a centred strike that
  // Toptracer shows. Without ball speed the top quarter by carry is used instead.
  function topQuarter(pool, key) {
    var sorted = pool.slice().sort(function (a, b) { return b[key] - a[key] || (b.carry_yds || 0) - (a.carry_yds || 0); });
    var k = Math.max(Math.min(2, sorted.length), Math.ceil(sorted.length / 4));
    return sorted.slice(0, k);
  }
  function bestStrikes(entry, club, equip) {
    if (!entry || !entry.solid) return { shots: [], by: null };
    var win = launchWindow(club, equip), floor = win ? win[0] - 4 : -Infinity;
    var normal = entry.solid.filter(function (s) { return isNum(s.carry_yds) && !(isNum(s.launch_deg) && s.launch_deg < floor); });
    var withSpeed = normal.filter(function (s) { return isNum(s.ball_speed_mph); });
    if (withSpeed.length) return { shots: topQuarter(withSpeed, 'ball_speed_mph'), by: 'ball_speed_mph' };
    if (normal.length) return { shots: topQuarter(normal, 'carry_yds'), by: 'carry_yds' };
    return { shots: [], by: null };
  }
  var REF_KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg'];
  // Reference numbers for a pure strike with this club: averages and ranges of
  // the best strikes, plus the pure-strike carry rounded to a yard.
  function strikeReference(entry, club, equip) {
    var b = bestStrikes(entry, club, equip);
    if (!b.shots.length) return null;
    var m = {};
    REF_KEYS.forEach(function (k) {
      var s = summarize(b.shots, k);
      if (s.n) m[k] = { avg: s.avg, min: s.min, max: s.max, n: s.n };
    });
    return { club: club, n: b.shots.length, solid: entry.solid.length, by: b.by, carry: roundHalfEven(m.carry_yds.avg, 0), metrics: m };
  }
  // The ball speed a pure strike needs, in whole mph as the page shows it ("93+"): the slowest
  // pure strike's, rounded down so every pure strike reaches it. null without ball speeds.
  function pureSpeed(ref) {
    var b = ref && ref.metrics && ref.metrics.ball_speed_mph;
    return b && isNum(b.min) ? Math.floor(b.min) : null;
  }
  // Slower than 9 in 10 of his solid shots with a club: where off-centre strikes are.
  function slowSpeed(entry) {
    return entry && entry.solid ? quantile(entry.solid.map(function (s) { return s.ball_speed_mph; }), 0.1) : null;
  }

  // The shot replay's pin for a club: his typical finish with it, the middle of his solid shots'
  // totals (carry plus roll), in whole yards, so about half his shots finish short of it and half
  // past; his typical carry when the screen gave no totals. (A pure strike's finish put most balls
  // short.) finish(shot), when given, says where a shot finished (the replay passes where it draws
  // each one, with any roll it had to estimate), so the pin and the balls agree.
  // (With only half swings, like a session for the wedge matrix, the pin goes where they finish.)
  function pinPool(entry) { return entry ? (entry.solid && entry.solid.length ? entry.solid : entry.shots && entry.shots.length ? entry.shots : entry.easy || []) : []; }
  function pinFor(entry, club, equip, finish) {
    var pool = pinPool(entry), tot = pool.map(function (s) { return finish ? finish(s) : s.total_yds; }).filter(isNum);
    var v = tot.length ? median(tot) : median(pool.map(function (s) { return s.carry_yds; }));
    return Math.max(25, Math.round(isNum(v) ? v : 100));
  }
  // What pinFor went by: 'total' (the middle of his solid shots' carry plus roll) or 'carry' (their
  // carry, when the screen gave no totals).
  function pinBasis(entry, club, equip) {
    return pinPool(entry).some(function (s) { return isNum(s.total_yds); }) ? 'total' : 'carry';
  }
  // His best shots with a club, to picture an ideal flight: solid shots (no mis-hits or
  // outliers) launched at a normal height, as for pure strikes, ranked by how close each
  // came to an ideal shot: carrying at least as far as his pure strike, and on line. The
  // score is the yards it landed short of the pure-strike carry (nothing for flying past
  // it, since that's a great strike) plus the yards it finished off line (offline; a
  // missing offline counts as on line). So a weak shot that rolls out straight doesn't
  // make the list, and a long, straight one does. Lowest score first; on a tie, the
  // faster ball speed first. Up to n (10) of them.
  // aim: the pure-strike carry to rank against, when the page has his usual one (Practice's).
  function bestShots(entry, club, equip, n, aim) {
    if (!entry || !entry.solid) return [];
    var win = launchWindow(club, equip), floor = win ? win[0] - 4 : -Infinity;
    var ref = isNum(aim) ? null : strikeReference(entry, club, equip);
    if (!isNum(aim)) aim = ref ? ref.carry : median(entry.solid.map(function (s) { return s.carry_yds; }));
    if (!isNum(aim)) return [];
    return entry.solid
      .filter(function (s) { return isNum(s.carry_yds) && !(isNum(s.launch_deg) && s.launch_deg < floor); })
      .map(function (s) { return { s: s, d: Math.max(0, aim - s.carry_yds) + (isNum(s.offline_ft) ? Math.abs(s.offline_ft) / 3 : 0) }; })
      .sort(function (a, b) { return a.d - b.d || (b.s.ball_speed_mph || 0) - (a.s.ball_speed_mph || 0); })
      .slice(0, n || 10)
      .map(function (x) { return x.s; });
  }

  // Smallest carry window (± yds) worth aiming at for each kind of club.
  function minCarryWindow(club) {
    var c = String(club);
    if (/^(LW|SW|GW|AW|PW|\d{2}°)$/.test(c)) return 5;
    if (/^\d+i$/.test(c)) return 6;
    return 8;
  }
  var GOALS = { inZone: 0.7, onLine: 0.8, lineFt: 30, solidPct: 90, minShots: 3 };

  // Range goals for one club, built from the player's own shots:
  //   distance:   the same distance every time: a carry zone centred on his typical
  //               carry (the median of his solid shots), ± minCarryWindow (5 yds for
  //               wedges, 6 for irons, 8 for the rest), whatever his spread, so a
  //               scattered session can't widen it; met when 7 of 10 shots land in
  //               it. The pure strike (strikeReference) is the stretch target beside it.
  //   on line:    8 of 10 shots finish within 10 yds (30 ft) of the target line
  //   launch:     average launch of solid shots inside LAUNCH_WINDOWS
  //   contact:    9 of 10 swings solid
  // `focus` picks the one thing to work on first: contact, then direction, then
  // launch, then distance, with `why`, the numbers behind it. Contact is the focus when the club
  // is flagged "Needs work" for it (under 80% solid, NEEDS_WORK), the same line as the flag, so a
  // club with no flag isn't told to fix its contact. opts: { typical: his typical carry from more
  // sessions than this one, to centre the zone on (the Practice tab's, so it stays put from day to day) }.
  function clubGoals(entry, club, equip, opts) {
    if (!entry || !entry.shots || !entry.shots.length) return null;
    var goals = [], g = {};
    function add(x) { goals.push(x); g[x.id] = x; }
    var ref = opts && opts.ref !== undefined ? opts.ref : strikeReference(entry, club, equip);
    var solidCarry = entry.solid.map(function (s) { return s.carry_yds; }).filter(isNum);
    if (solidCarry.length) {
      var center = roundHalfEven(opts && isNum(opts.typical) ? opts.typical : median(solidCarry), 0), half = minCarryWindow(club);
      var withCarry = entry.shots.filter(function (s) { return isNum(s.carry_yds); });
      var inZone = withCarry.filter(function (s) { return s.carry_yds >= center - half && s.carry_yds <= center + half; }).length;
      add({ id: 'carry', label: 'Distance', lo: center - half, hi: center + half, center: center, typical: center, pureCarry: ref ? ref.carry : null, pure: !!ref,
        n: inZone, of: withCarry.length, met: inZone / withCarry.length >= GOALS.inZone, few: withCarry.length < GOALS.minShots });
    }
    var offShots = entry.shots.filter(function (s) { return isNum(s.offline_ft); });
    if (offShots.length) {
      var within = offShots.filter(function (s) { return Math.abs(s.offline_ft) <= GOALS.lineFt; }).length;
      add({ id: 'line', label: 'On line', n: within, of: offShots.length, met: within / offShots.length >= GOALS.onLine, few: offShots.length < GOALS.minShots });
    }
    var win = launchWindow(club, equip), la = summarize(entry.solid, 'launch_deg');
    if (win && la.n) {
      var status = la.avg > win[1] ? 'high' : la.avg < win[0] ? 'low' : 'ok';
      add({ id: 'launch', label: 'Launch', lo: win[0], hi: win[1], avg: la.avg, status: status, met: status === 'ok', few: la.n < GOALS.minShots });
    }
    add({ id: 'contact', label: 'Solid contact', n: solidCount(entry), of: entry.shots.length, met: solidPct(entry) >= GOALS.solidPct, few: entry.shots.length < GOALS.minShots });
    // A goal judged on fewer than GOALS.minShots shots isn't judged at all (few): one shot
    // landing in the zone says nothing yet.
    goals.forEach(function (x) { if (x.few) x.met = false; });

    var flags = needsWork(entry), kind = clubKind(club);
    var lineText = 'Start it on line: pick a spot a few feet ahead on your target line and start the ball over it.';
    var judged = function (x) { return !!x && !x.few; }, some = goals.some(function (x) { return x.few; });
    var lf = judged(g.launch) ? launchFocus(club, g.launch) : null;
    var flagOf = function (k) { return flags.filter(function (f) { return f.kind === k; })[0] || null; };
    var lineWhy = function () { var f = flagOf('direction'); return f ? cap1(f.text) + '.' : g.line.n + ' of ' + g.line.of + ' finished within 10 yds of the line.'; };
    var focus;
    if (goals.every(function (x) { return x.few; })) focus = { kind: null, few: true, text: 'Too few shots with this club to judge yet: hit at least ' + GOALS.minShots + '.' };
    else if (judged(g.contact) && flagOf('contact')) focus = { kind: 'contact', text: CONTACT_FOCUS[kind], why: contactWhy(entry, club) };
    else if (judged(g.line) && !g.line.met && (g.line.n / g.line.of < 0.5 || flagOf('direction'))) {
      focus = { kind: 'direction', text: lineText, why: lineWhy() };
    } else if (lf) focus = { kind: 'launch', status: g.launch.status, text: lf, why: 'Your average launch was ' + fmtNum(g.launch.avg, 1) + '°; the window is ' + g.launch.lo + '–' + g.launch.hi + '°.' };
    else if (judged(g.carry) && !g.carry.met) focus = { kind: 'distance', text: 'Same distance every time: pick one target and land it in your carry zone.', why: g.carry.n + ' of ' + g.carry.of + ' landed in your ' + g.carry.lo + '–' + g.carry.hi + ' yd zone.' };
    else if (judged(g.line) && !g.line.met) focus = { kind: 'direction', text: lineText, why: lineWhy() };
    else focus = { kind: null, text: some ? 'On target so far: a few more shots will tell the rest.' : 'Keep it going: every goal here is on target.' };
    return { focus: focus, goals: goals, ref: ref };
  }
  // "2 of 16 were thin or topped": a club's mis-hits by kind (thin: launched under the floor).
  function contactWhy(entry, club) {
    var thin = entry.mis.filter(function (s) { return isNum(s.launch_deg) && s.launch_deg < launchFloor(club); }).length, fat = entry.mis.length - thin;
    var of = ' of ' + entry.shots.length;
    if (thin && fat) return entry.mis.length + of + ' were mis-hits: ' + thin + ' thin or topped, ' + fat + ' fat.';
    return (thin || fat) + of + (thin ? ' were thin or topped.' : ' were fat or mis-struck.').replace(' were', (thin || fat) === 1 ? ' was' : ' were');
  }
  // Solid contact means something different off the turf with an iron than with a long club.
  var CONTACT_FOCUS = {
    iron: 'Solid contact first: hit the ball, then the ground.',
    hybrid: 'Solid contact first: a shallow strike that brushes the grass.',
    wood: 'Solid contact first: a shallow strike that brushes the grass.',
    driver: 'Solid contact first: a smooth swing that sweeps it off the tee.'
  };
  // The focus for a launch outside the club's window, or null when it isn't worth one.
  // Hands ahead lowers an iron's or a hybrid's launch, but a driver should meet the ball
  // level or on the way up, so it only gets a cue when it's well over (3° or more), and a
  // fairway wood a little high is fine at a modest swing speed.
  function launchFocus(club, launch) {
    var kind = clubKind(club);
    if (launch.status === 'high') {
      if (kind === 'iron' || kind === 'hybrid') return 'Lower launch: keep your hands ahead of the ball at impact.';
      if (kind === 'driver' && isNum(launch.avg) && launch.avg >= launch.hi + 3) return 'Launch a touch high: try teeing it a little lower.';
      return null;
    }
    if (launch.status === 'low') {
      if (kind === 'driver') return 'More launch: tee it a little higher and catch it on the way up.';
      if (kind === 'iron') return 'A little more height: let the club’s loft do the work.';
      return 'A little more height: a shallow sweep, and let the loft get it up.';
    }
    return null;
  }

  // His clubs as they've been lately: what says how far each goes and which one to work on (Practice, Home, the
  // range plan and the weekly email). Each club: its most recent session with enough carries to judge
  // (GOALS.minShots, 3), or else its most recent with shots, in `session` and `entry` (clubData's); and its last
  // LATELY (3) with a solid carry, in `sessions` and `pooled`, for its yardages, so they move as he improves but
  // one bad day doesn't move them, and a session with no carry (a ball-speed-only screen) doesn't push out one
  // that has them. Mis-hits and outliers are judged within each session. typical: the middle of those carries, or
  // null; carries: how many solid shots it comes from (some screens give no carry); last: the day he last hit it.
  var LATELY = 3;
  function clubsLately(sessions) {
    var out = {}, newest = {}, recent = {}, any = {};
    var keep = function (o, c, s) { var r = o[c] || (o[c] = []); if (r.length < LATELY) r.push(s); };
    (sessions || []).slice().sort(compareSessions).reverse().forEach(function (s) {
      if (!sessionShots(s).length) return;
      var e = clubData([s]);
      Object.keys(e).forEach(function (c) {
        if (!e[c].shots.length) return;
        if (!newest[c]) newest[c] = { entry: e[c], session: s };
        if (!out[c] && e[c].shots.filter(function (x) { return isNum(x.carry_yds); }).length >= GOALS.minShots) out[c] = { entry: e[c], session: s };
        if (e[c].solid.some(function (x) { return isNum(x.carry_yds); })) keep(recent, c, s);
        keep(any, c, s);
      });
    });
    Object.keys(newest).forEach(function (c) { if (!out[c]) out[c] = newest[c]; if (!recent[c]) recent[c] = any[c]; });
    Object.keys(out).forEach(function (c) {
      var pooled = clubData(recent[c])[c], carries = pooled.solid.map(function (x) { return x.carry_yds; }).filter(isNum);
      Object.assign(out[c], { pooled: pooled, sessions: recent[c], typical: carries.length ? roundHalfEven(median(carries), 0) : null, carries: carries.length, last: newest[c].session.date || '' });
    });
    return out;
  }

  // The drill that trains each kind of focus: its key in js/tips.js ('section:drill'), or null. Long clubs get the
  // long-club drills: sweeping it off a low tee for contact, and for the start line a fairway game off the tee, else the
  // gate. The same distance every time is trained by the wedge ladder's swing lengths, or by a smooth, centred strike
  // (feet-together half swings). An iron launching low brushes the ground after the ball (the line drill).
  function focusDrill(focus, club) {
    var kind = clubKind(club), long = kind !== 'iron', wedge = /^(PW|GW|AW|SW|LW|\d{2}°)$/.test(String(club));
    switch (focus && focus.kind) {
      case 'contact': return long ? 'contact:3' : 'contact:0';
      case 'direction': return kind === 'driver' || kind === 'wood' ? 'games:2' : 'straight:2';
      // Stats' shot shape: the line it starts on (the gate), and how much it curves (the face)
      case 'start': return 'straight:2';
      case 'curve': return 'straight:1';
      case 'launch': return focus.status !== 'low' ? 'hands:0' : long ? 'contact:3' : 'contact:1';
      case 'distance': return wedge ? 'speed:2' : 'contact:2';
      default: return null;
    }
  }

  // Compare one live shot from the range screen with the player's numbers for
  // that club. shot: { carry_yds, ball_speed_mph, launch_deg, offline_ft }, any
  // of them missing; offline_unit: 'yds' shows the offline in yards, as he typed it. Returns { verdict: 'pure' | 'good' | 'mishit' | 'keep',
  // title, lines: [{ key, ok: true | false | null, text }] }.
  function checkShot(entry, club, shot, equip) {
    var G = clubGoals(entry, club, equip);
    if (!G) return null;
    shot = shot || {};
    var ref = G.ref, lines = [], bad = 0, good = 0;
    var zone = G.goals.filter(function (g) { return g.id === 'carry'; })[0];
    var minBs = pureSpeed(ref), slowBs = slowSpeed(entry);
    var bs = shot.ball_speed_mph, carry = shot.carry_yds, la = shot.launch_deg, off = shot.offline_ft;
    function line(key, ok, text) { lines.push({ key: key, ok: ok, text: text }); if (ok === true) good++; if (ok === false) bad++; }
    // A pure strike's speed is the goal, but most solid shots don't reach it: a speed his solid
    // shots usually have is a typical strike, neither good nor bad. Only one slower than 9 in 10
    // of them is likely off-centre.
    if (isNum(bs) && isNum(minBs)) {
      var bsTxt = 'Ball speed ' + fmtRaw(bs) + ' mph';
      if (bs >= minBs) line('ball', true, bsTxt + ': pure-strike speed (' + minBs + '+).');
      else if (bs >= 0.95 * minBs) line('ball', null, bsTxt + ': close to a pure strike (' + minBs + '+).');
      else if (isNum(slowBs) && bs < slowBs) line('ball', false, bsTxt + ' is slower than 9 in 10 of your solid shots, so it was likely off-centre.');
      else line('ball', null, bsTxt + ': a typical strike for you (a pure strike is ' + minBs + '+).');
    }
    // The zone is his typical carry; reaching his pure-strike carry (less a club's window) is
    // pure-strike distance, even past the zone.
    var pureCarry = zone && isNum(zone.pureCarry) ? zone.pureCarry : null, pureDist = isNum(carry) && isNum(pureCarry) && carry >= pureCarry - minCarryWindow(club);
    if (isNum(carry) && zone) {
      if (pureDist && carry > zone.hi) line('carry', true, 'Carry ' + fmtRaw(carry) + ' yds: pure-strike distance (' + fmtRaw(pureCarry) + ').');
      else if (carry >= zone.lo && carry <= zone.hi) line('carry', true, 'Carry ' + fmtRaw(carry) + ' yds: in your ' + zone.lo + '–' + zone.hi + ' yd zone.');
      else if (carry < zone.lo) line('carry', false, 'Carry ' + fmtRaw(carry) + ' yds: ' + fmtRaw(roundHalfEven(zone.lo - carry, 1)) + ' short of your ' + zone.lo + '–' + zone.hi + ' yd zone.');
      else line('carry', null, 'Carry ' + fmtRaw(carry) + ' yds: ' + fmtRaw(roundHalfEven(carry - zone.hi, 1)) + ' past your ' + zone.lo + '–' + zone.hi + ' yd zone.');
    }
    var win = launchWindow(club, equip), kind = clubKind(club);
    if (isNum(la) && win) {
      var aimFor = ' (aim for ' + win[0] + '–' + win[1] + '°)';
      if (la >= win[0] && la <= win[1]) line('launch', true, 'Launch ' + fmtRaw(la) + '°: in the ' + win[0] + '–' + win[1] + '° window.');
      // Outside the window is something to work on, not a bad shot: it's a fault only when it's low
      // enough to be a little thin (more than 4° under, as for pure strikes; under the floor is a mis-hit).
      else if (la > win[1] && (kind === 'iron' || kind === 'hybrid')) line('launch', null, 'Launch ' + fmtRaw(la) + '° is high' + aimFor + ': keep your hands ahead.');
      else if (la > win[1] && kind === 'driver' && la >= win[1] + 3) line('launch', null, 'Launch ' + fmtRaw(la) + '° is high' + aimFor + ': try teeing it a little lower.');
      else if (la > win[1]) line('launch', null, 'Launch ' + fmtRaw(la) + '° is a little high' + aimFor + ', which is fine with a ' + (kind === 'driver' ? 'driver' : 'wood') + '.');
      else if (la < win[0] - 4) line('launch', false, 'Launch ' + fmtRaw(la) + '° is low' + aimFor + ', so it was likely a little thin.');
      else line('launch', null, 'Launch ' + fmtRaw(la) + '° is a little low' + aimFor + '.');
    }
    if (isNum(off)) {
      // in the unit he typed it in (offline_unit 'yds': a Rapsodo screen, or Toptracer's games)
      var dir = off < 0 ? ' L' : off > 0 ? ' R' : '', inYds = shot.offline_unit === 'yds';
      var offTxt = inYds ? fmtRaw(roundHalfEven(Math.abs(off) / 3, 1)) + ' yds' : fmtRaw(Math.abs(off)) + ' ft';
      if (Math.abs(off) <= GOALS.lineFt) line('line', true, 'On line: ' + offTxt + dir + '.');
      else line('line', false, offTxt + dir + (inYds ? '' : ' (' + fmtNum(Math.abs(off) / 3, 0) + ' yds)') + ': outside the 10-yd target.');
    }
    var thin = isNum(la) && la < launchFloor(club), fat = !thin && isNum(carry) && ref && carry < 0.6 * ref.carry;
    var lowish = isNum(la) && win && la < win[0] - 4;  // low enough to be a little thin, as for pure strikes
    var ballOk = lines.some(function (l) { return l.key === 'ball' && l.ok === true; });
    var carryOk = pureDist || (!isNum(pureCarry) && lines.some(function (l) { return l.key === 'carry' && l.ok === true; }));
    var verdict = thin || fat ? 'mishit' : ballOk && carryOk && !lowish ? 'pure' : good && !bad ? 'good' : 'keep';
    var title = { mishit: thin ? 'Looks thin or topped' : 'Looks fat or mis-struck', pure: 'Pure strike!', good: 'Good shot', keep: 'Keep working' }[verdict];
    return { verdict: verdict, title: title, lines: lines };
  }

  // Summary of a metric over the club's solid shots ("n of N" counts solid
  // shots); { allMis: true } when every shot was a mis-hit; the recorded range
  // for summary-only sessions; else null.
  function metricStat(entry, key) {
    if (!entry) return null;
    var solid = entry.solid || entry.shots;
    var s = summarize(solid, key);
    if (s.n) return s;
    var mis = entry.mis || [];
    if (!solid.length && mis.some(function (x) { return metricValue(x, key) != null; })) {
      return { n: 0, of: 0, avg: null, min: null, max: null, sd: null, values: [], allMis: true, total: entry.shots.length };
    }
    var r = entry.ranges && entry.ranges[key];
    if (r) {
      return { n: 0, of: 0, avg: isNum(r.avg) ? r.avg : null, min: isNum(r.min) ? r.min : null,
        max: isNum(r.max) ? r.max : null, sd: null, values: [], summaryOnly: true };
    }
    return null;
  }

  // A likely thin, topped or fat shot: launch under the club's floor (launchFloor),
  // or carry under 60% of that club's upper-quartile carry. The upper quartile
  // stays sensible even when most of a club's shots were mis-hit, where the
  // median would not. Practice swings (warm-ups and half swings) are never mis-hits:
  // the rule runs over the full swings only.
  function mishits(shots) {
    var easy = practiceSwings(shots);
    return rawMishits((shots || []).filter(function (s) { return s && !easy.has(s); }));
  }
  function rawMishits(shots) {
    var by = {};
    (shots || []).forEach(function (s) { if (s && s.club) (by[s.club] || (by[s.club] = [])).push(s); });
    var q3 = {};
    Object.keys(by).forEach(function (c) { q3[c] = quantile(by[c].map(function (s) { return s.carry_yds; }), 0.75); });
    var out = [];
    (shots || []).forEach(function (s) {
      if (!s) return;
      var reasons = [];
      if (isNum(s.launch_deg) && s.launch_deg < launchFloor(s.club)) reasons.push('low launch');
      if (isNum(s.carry_yds) && by[s.club] && by[s.club].length >= 2 && isNum(q3[s.club]) && s.carry_yds < 0.6 * q3[s.club]) reasons.push('short carry');
      if (reasons.length) out.push({ shot: s, reasons: reasons });
    });
    return out;
  }

  // Outliers: solid shots whose carry is far off that club's usual in the session,
  // like a soft warm-up swing or a freak long one. They're left out of the
  // numbers (averages, ranges, pure strike, gapping) but still count as solid
  // contact, and in hit rates such as on line and in the carry zone.
  // The rule, for a club with 5+ solid shots: carry more than 3.5 robust standard
  // deviations from the median, i.e. 0.6745 × |carry − median| / MAD > 3.5, where
  // MAD is the median distance from the median. MAD is never taken below 3% of
  // the median, so a tight group can't turn ordinary shots into outliers: an
  // outlier is always at least about 16% shorter or longer than usual. A long one
  // struck at least as fast as his top quarter of ball speeds isn't an outlier: it's
  // his best strike of the day.
  var OUTLIER = { z: 3.5, minShots: 5, madFloor: 0.03 };
  function outliers(shots) {
    var bad = new Set(mishits(shots).map(function (m) { return m.shot; }));
    practiceSwings(shots).forEach(function (why, s) { bad.add(s); });
    var by = {};
    (shots || []).forEach(function (s) { if (s && s.club && !bad.has(s) && isNum(s.carry_yds)) (by[s.club] || (by[s.club] = [])).push(s); });
    var hit = new Map();
    Object.keys(by).forEach(function (c) {
      var list = by[c];
      if (list.length < OUTLIER.minShots) return;
      var carries = list.map(function (s) { return s.carry_yds; });
      var med = median(carries), fast = quantile(list.map(function (s) { return s.ball_speed_mph; }).filter(isNum), 0.75);
      var mad = Math.max(median(carries.map(function (v) { return Math.abs(v - med); })), OUTLIER.madFloor * Math.abs(med));
      if (!(mad > 0)) return;
      list.forEach(function (s) {
        var z = 0.6745 * (s.carry_yds - med) / mad;
        if (z > 0 && isNum(fast) && isNum(s.ball_speed_mph) && s.ball_speed_mph >= fast) return;
        if (Math.abs(z) > OUTLIER.z) hit.set(s, { shot: s, side: z < 0 ? 'short' : 'long', usual: med });
      });
    });
    return (shots || []).filter(function (s) { return hit.has(s); }).map(function (s) { return hit.get(s); });
  }
  // " Mis-hits are left out." and the like, for lines built from the numbers.
  function leftOutNote(nMis, nOut) {
    if (!nMis && !nOut) return '';
    return ' ' + (nMis && nOut ? 'Mis-hits and outliers are' : nMis ? 'Mis-hits are' : 'Outliers are') + ' left out.';
  }
  // "1 outlier, far off the usual carry: Driver 132 yds (usually 162). …"
  // usual: { club: typical carry } from the shots that count.
  function outlierText(odd, usual) {
    var clubs = sortClubs(odd.map(function (o) { return o.shot.club; }).filter(function (c, i, a) { return a.indexOf(c) === i; }));
    var parts = clubs.map(function (c) {
      var v = odd.filter(function (o) { return o.shot.club === c; }).map(function (o) { return o.shot.carry_yds; }).sort(function (a, b) { return a - b; });
      var vals = v.length <= 6 ? joinList(v.map(fmtRaw)) : v.length + ' shots from ' + fmtRaw(v[0]) + ' to ' + fmtRaw(v[v.length - 1]);
      return c + ' ' + vals + ' yds' + (usual && isNum(usual[c]) ? ' (usually ' + fmtRaw(roundHalfEven(usual[c], 0)) + ')' : '');
    });
    var one = odd.length === 1;
    return plural(odd.length, 'outlier') + ', far off the usual carry: ' + parts.join('; ') + '. ' +
      (one ? 'It’s' : 'They’re') + ' left out of the numbers but still count' + (one ? 's' : '') + ' as solid contact.';
  }
  function joinList(a) { return a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function minOf(arr) { var a = arr.filter(isNum); return a.length ? Math.min.apply(null, a) : null; }
  function pct(n, of) { return roundHalfEven(100 * n / of, 0) + '%'; }

  // "4 likely thin or topped shots: PW ×1, 9i ×1 (launch as low as 5°, …)." Each mis-hit
  // is named by what happened: a low launch is thin or topped; a short carry at a normal
  // height is fat, or a soft, mis-struck swing.
  function contactText(bad) {
    var clubs = sortClubs(bad.map(function (b) { return b.shot.club; }).filter(function (c, i, a) { return a.indexOf(c) === i; }));
    var many = bad.length > 1, thin = bad.filter(function (b) { return misKind(b) === 'thin'; }), fat = bad.filter(function (b) { return misKind(b) === 'fat'; });
    var low = minOf(thin.map(function (b) { return b.shot.launch_deg; }));
    var short = minOf(bad.map(function (b) { return b.shot.carry_yds; }));
    var who = clubs.length === 1
      ? (many ? ', all with the ' : ', with the ') + clubs[0]
      : ': ' + clubs.map(function (c) { return c + ' ×' + bad.filter(function (b) { return b.shot.club === c; }).length; }).join(', ');
    var name, detail = [];
    if (!fat.length) {
      name = 'likely thin or topped shot';
      if (low != null) detail.push((many ? 'launch as low as ' : 'launch ') + fmtRaw(low) + '°');
      if (short != null) detail.push((many ? 'carry as short as ' : 'carry ') + fmtRaw(short) + ' yds');
    } else if (!thin.length) {
      name = 'likely fat or mis-struck shot';
      if (short != null) detail.push((many ? 'carry as short as ' : 'carry ') + fmtRaw(short) + ' yds at a normal height');
    } else {
      name = 'likely mis-hit';
      detail.push(thin.length + ' thin or topped' + (low != null ? ', launch as low as ' + fmtRaw(low) + '°' : ''));
      detail.push(fat.length + ' fat or mis-struck, carry as short as ' + fmtRaw(minOf(fat.map(function (b) { return b.shot.carry_yds; }))) + ' yds at a normal height');
    }
    return plural(bad.length, name) + who + (detail.length ? ' (' + detail.join(thin.length && fat.length ? '; ' : ', ') + ')' : '') + '.';
  }

  // Plain-language highlights for the sessions in scope. Numbers use solid shots.
  function buildHighlights(scope, baseline) {
    var out = [];
    scope = scope || [];
    var shots = [], bad = [], odd = [], all = 0, easy = sessionPractice(scope);
    scope.forEach(function (s) {
      all += sessionShots(s).length;
      fullSwings(sessionShots(s)).forEach(function (x) { shots.push(x); });
      mishits(sessionShots(s)).forEach(function (m) { bad.push(m); });
      outliers(sessionShots(s)).forEach(function (o) { odd.push(o); });
    });
    var data = clubData(scope);
    var clubs = sortClubs(Object.keys(data));
    if (shots.length) {
      var shotClubs = clubs.filter(function (c) { return data[c].shots.length || data[c].easy.length; });
      out.push({ id: 'count', text: plural(all, 'shot') + ' with ' + plural(shotClubs.length, 'club') + ' (' + shotClubs.join(', ') + ').' });
      out.push({ id: 'solid', text: 'Solid contact: ' + (shots.length - bad.length) + ' of ' + plural(shots.length, easy.size ? 'full swing' : 'shot') + ' (' + pct(shots.length - bad.length, shots.length) + ').' });
      if (easy.size) out.push({ id: 'practice', text: practiceText(easy) });

      if (!bad.length) {
        var launch = summarize(shots, 'launch_deg');
        var lowClubs = [];
        if (launch.n) shots.forEach(function (s) { if (s.launch_deg === launch.min && lowClubs.indexOf(s.club) < 0) lowClubs.push(s.club); });
        out.push({ id: 'contact', text: 'No likely mis-hits' + (launch.n ? ', lowest launch ' + fmtRaw(launch.min) + '° (' + sortClubs(lowClubs).join(', ') + ')' : '') + '.' });
      } else {
        out.push({ id: 'contact', text: contactText(bad) });
      }
      if (odd.length) {
        // what each was judged against: the club's usual carry in its own session
        var usual = {};
        odd.forEach(function (o) { (usual[o.shot.club] || (usual[o.shot.club] = [])).push(o.usual); });
        Object.keys(usual).forEach(function (c) { usual[c] = median(usual[c]); });
        out.push({ id: 'outliers', text: outlierText(odd, usual) });
      }

      var miss = shotClubs.map(function (c) { return { club: c, st: summarize(data[c].solid, 'offline_ft') }; })
        .filter(function (x) { return x.st.n; });
      if (miss.length >= 2) {
        var text = 'Average miss: ' + miss.map(function (x) { return x.club + ' ' + fmtDir(x.st.avg / 3, 1); }).join(' · ') + ' yds.';
        if (miss.length >= 3) {
          // each club at least 2 yds (6 ft) farther the same way than the one before
          var a = miss.map(function (x) { return x.st.avg; });
          if (a.every(function (v, i) { return !i || v - a[i - 1] >= 6; })) text += ' The miss moves farther right as the clubs get longer.';
          else if (a.every(function (v, i) { return !i || a[i - 1] - v >= 6; })) text += ' The miss moves farther left as the clubs get longer.';
        }
        text += leftOutNote(bad.length, odd.length);
        out.push({ id: 'miss', text: text });
      }

      // his longest run of solid full swings within 10 yds of the line
      var run = bestRun(scope);
      if (run && run.n >= RUN_MIN) out.push({ id: 'run', n: run.n, text: runText(run, scope.length > 1) });
      // a cold or hot day's carries
      var tt = scope.length === 1 ? tempText(scope[0]) : '';
      if (tt) out.push({ id: 'weather', text: tt });
      // a session's combine score (one session at a time: each is scored on its own)
      var cs = scope.length === 1 ? combineScore(scope[0]) : null;
      if (cs) out.push({ id: 'combine', score: cs.score, text: combineText(cs) });

      var work = shotClubs.map(function (c) { return { club: c, flags: needsWork(data[c]) }; })
        .filter(function (w) { return w.flags.length; });
      if (work.length) {
        out.push({ id: 'work', clubs: work, text: 'Needs work: ' + work.map(function (w) {
          return w.club + ' (' + w.flags.map(function (f) { return f.text; }).join('; ') + ')';
        }).join(', ') + '.' });
      }
    } else if (all) {
      // every ball a half swing (a session for the wedge matrix, say): no full-swing numbers
      var halfClubs = clubs.filter(function (c) { return data[c].easy.length; });
      out.push({ id: 'count', text: plural(all, 'shot') + ' with ' + plural(halfClubs.length, 'club') + ' (' + halfClubs.join(', ') + '), none of them full swings.' });
      if (easy.size) out.push({ id: 'practice', text: practiceText(easy) });
    } else if (clubs.length) {
      out.push({ id: 'count', text: 'Ranges only; individual shots weren’t recorded.' });
      var parts = [];
      clubs.forEach(function (c) {
        var l = metricStat(data[c], 'launch_deg'), cr = metricStat(data[c], 'carry_yds');
        var lowL = l && isNum(l.min) && l.min < launchFloor(c);
        var lowC = cr && isNum(cr.min) && isNum(cr.max) && cr.min < 0.6 * cr.max;
        if (!lowL && !lowC) return;
        var seg = [];
        if (l && isNum(l.min)) seg.push('launch as low as ' + fmtRaw(l.min) + '°');
        if (cr && isNum(cr.min)) seg.push('carry as short as ' + fmtRaw(cr.min) + ' yds');
        parts.push(c + ' ' + seg.join(', '));
      });
      if (parts.length) out.push({ id: 'contact', text: 'Likely mis-hits among them: ' + parts.join('; ') + '.' });
    }

    if (scope.length === 1 && baseline && baseline.id !== scope[0].id) {
      var bd = clubData([baseline]);
      var bparts = [];
      clubs.forEach(function (c) {
        if (!bd[c]) return;
        var seg = [];
        // A baseline with ranges only kept every shot, mis-hits too, so the latest is
        // taken over every shot as well; otherwise solid shots on both sides.
        var rangesOnly = !bd[c].shots.length, now = function (key) { return rangesOnly ? summarize(data[c].shots, key) : metricStat(data[c], key); };
        var ac = metricStat(bd[c], 'carry_yds'), bc = now('carry_yds');
        if (ac && bc && isNum(ac.min) && isNum(bc.min)) seg.push('shortest carry ' + fmtRaw(ac.min) + ' → ' + fmtRaw(bc.min) + ' yds');
        var al = metricStat(bd[c], 'launch_deg'), bl = now('launch_deg');
        if (al && bl && isNum(al.min) && isNum(bl.min)) seg.push('lowest launch ' + fmtRaw(al.min) + '° → ' + fmtRaw(bl.min) + '°');
        if (seg.length) bparts.push(c + ' ' + seg.join(', '));
      });
      var other = baseline.device && scope[0].device && shortDevice(baseline.device) !== shortDevice(scope[0].device) ? ', on ' + shortDevice(baseline.device) : '';
      if (bparts.length) out.push({ id: 'baseline', text: 'Since ' + fmtDate(baseline.date) + ' (baseline' + other + '): ' + bparts.join('; ') + '.' });
    } else if (scope.length === 1 && baseline && baseline.id === scope[0].id) {
      out.push({ id: 'baseline', text: 'This is the baseline session that progress is measured from.' });
    }
    return out;
  }

  // Sessions that have data for a club, oldest first, with the baseline picked
  // from baselineId when that session has the club, else the club's first session.
  // latest: the last session with 5 or more shots of the club (one best shot isn't a session to
  // judge by), else the last one; a row with 1 to 4 shots is `few`. first: the first with 5 or more
  // shots (else the first with any); prev: the one before latest, the same way. They're what
  // Progress can compare the latest with.
  var PROGRESS_MIN = 5;
  function progressFor(sessions, club, baselineId) {
    var rows = [];
    (sessions || []).slice().sort(compareSessions).forEach(function (s) {
      var e = clubData([s])[club];
      if (entryHasData(e)) rows.push({ session: s, entry: e, few: e.shots.length > 0 && e.shots.length < PROGRESS_MIN });
    });
    var baseline = null;
    rows.forEach(function (r) { if (r.session.id === baselineId) baseline = r; });
    var fallback = !baseline && rows.length > 0;
    if (!baseline) baseline = rows[0] || null;
    var enough = rows.filter(function (r) { return r.entry.shots.length >= PROGRESS_MIN; }), shot = rows.filter(function (r) { return r.entry.shots.length; });
    var latest = enough.length ? enough[enough.length - 1] : rows.length ? rows[rows.length - 1] : null;
    var before = function (list) { var b = list.filter(function (r) { return rows.indexOf(r) < rows.indexOf(latest); }); return b.length ? b[b.length - 1] : null; };
    var first = enough[0] || shot[0] || null;
    var prev = before(enough) || before(shot) || before(rows);
    return { rows: rows, baseline: baseline, latest: latest, fallback: fallback, first: first !== latest ? first : null, prev: prev };
  }
  function compareStats(a, b) {
    if (!a || !b) return null;
    function d(x, y) { return isNum(x) && isNum(y) ? y - x : null; }
    function spread(s) { return isNum(s.min) && isNum(s.max) ? s.max - s.min : null; }
    return { dMin: d(a.min, b.min), dMax: d(a.max, b.max), dAvg: d(a.avg, b.avg), spreadA: spread(a), spreadB: spread(b) };
  }

  // Better or worse since the baseline, and by how much. `better` says what counts as better:
  // 'up' (a higher average), 'line' (closer to the target line on average, so less miss or less bend,
  // which doesn't depend on how many shots were hit) or 'target' (an average closer to the club's
  // launch window). steps are the changes that count as a little, clearly and a lot (a share
  // of the baseline when rel). Apex, landing angle, hang time and spin aren't better higher or lower,
  // so they get no verdict.
  var TREND = {
    solid_pct: { better: 'up', steps: [3, 8, 20] },
    carry_yds: { better: 'up', rel: true, steps: [0.015, 0.04, 0.08] },
    total_yds: { better: 'up', rel: true, steps: [0.015, 0.04, 0.08] },
    ball_speed_mph: { better: 'up', rel: true, steps: [0.015, 0.035, 0.07] },
    club_speed_mph: { better: 'up', rel: true, steps: [0.015, 0.035, 0.07] },
    smash_factor: { better: 'up', steps: [0.02, 0.05, 0.1] },
    launch_deg: { better: 'target', steps: [0.5, 1.5, 4] },
    curve_ft: { better: 'line', steps: [0.1, 0.25, 0.45] },
    offline_ft: { better: 'line', steps: [0.1, 0.25, 0.45] }
  };
  // a, b: metricStat-style stats for the baseline and the latest session (for solid contact,
  // { avg (%), n: solid shots, of: all shots }). opts.window: the launch window [lo, hi]. Returns null
  // when there's no fair comparison, else { dir: 'better' | 'worse' | 'same', level: 0 (same) to 3
  // (a lot), basis, few, sig, from, to }.
  // A change counts only when it’s bigger than the noise: 1.65 standard errors of the
  // difference (from each session's spread and number of shots; for solid contact, its odds),
  // so a few more shots one way or the other don't show as better or worse. A session with fewer
  // than 5 shots is `few`. basis 'best' means the baseline had ranges only (no spread and no count),
  // so only the longest shots can be set side by side, and that gets no verdict: a longer list
  // of shots has a longer longest.
  var TREND_SIG = 1.65, TREND_FEW = 5;
  function trend(key, a, b, opts) {
    var t = TREND[key];
    if (!t || !a || !b || a.allMis || b.allMis) return null;
    var shots = !a.summaryOnly && !b.summaryOnly, both = shots && isNum(a.avg) && isNum(b.avg);
    var gain = null, size = null, basis = null, from = null, to = null, se = null;
    function rel(d, base) { return t.rel ? Math.abs(d) / Math.max(Math.abs(base), 1e-9) : Math.abs(d); }
    function seOf(sa, na, sb, nb) { return isNum(sa) && isNum(sb) && na > 1 && nb > 1 ? Math.sqrt(sa * sa / na + sb * sb / nb) : null; }
    if (key === 'solid_pct') {
      if (isNum(a.avg) && isNum(b.avg)) {
        gain = b.avg - a.avg; size = Math.abs(gain); basis = 'average'; from = a.avg; to = b.avg;
        // the odds of a solid strike, with a shot's worth of doubt either way (so 15 of 15 isn't certainty)
        if (a.of > 0 && b.of > 0) {
          var pa = (a.n + 1) / (a.of + 2), pb = (b.n + 1) / (b.of + 2);
          se = 100 * Math.sqrt(pa * (1 - pa) / a.of + pb * (1 - pb) / b.of);
        }
      }
    } else if (t.better === 'up') {
      if (both) { gain = b.avg - a.avg; size = rel(gain, a.avg); basis = 'average'; from = a.avg; to = b.avg; se = seOf(a.sd, a.n, b.sd, b.n); }
      else if (isNum(a.max) && isNum(b.max)) { gain = b.max - a.max; size = rel(gain, a.max); basis = 'best'; from = a.max; to = b.max; }
    } else if (t.better === 'line') {
      var abs = function (v) { return v.map(Math.abs); }, mean = function (v) { return v.reduce(function (x, y) { return x + y; }, 0) / v.length; };
      var sdOf = function (v) { if (v.length < 2) return null; var m = mean(v); return Math.sqrt(v.reduce(function (x, y) { return x + (y - m) * (y - m); }, 0) / (v.length - 1)); };
      if (shots && a.values && a.values.length && b.values && b.values.length) {
        var va = abs(a.values), vb = abs(b.values), ma = mean(va), mb = mean(vb);
        gain = ma - mb; size = Math.abs(gain) / Math.max(ma, 3); basis = 'line'; from = ma; to = mb; se = seOf(sdOf(va), va.length, sdOf(vb), vb.length);
      }
    } else if (t.better === 'target') {
      var w = opts && opts.window;
      if (both && w) {
        var off = function (v) { return v < w[0] ? w[0] - v : v > w[1] ? v - w[1] : 0; };
        from = off(a.avg); to = off(b.avg); gain = from - to; size = Math.abs(gain); basis = 'target'; se = seOf(a.sd, a.n, b.sd, b.n);
      }
    }
    if (gain == null) return null;
    var count = function (x) { return key === 'solid_pct' ? x.of : x.n; };
    var few = basis !== 'best' && ((count(a) != null && count(a) < TREND_FEW) || (count(b) != null && count(b) < TREND_FEW));
    var sig = basis !== 'best' && isNum(se) && se > 0 && Math.abs(gain) >= TREND_SIG * se;
    // With fewer than 5 shots on either side there's no arrow at all: a change can't be told from luck.
    var level = !sig || few ? 0 : size < t.steps[0] ? 0 : size < t.steps[1] ? 1 : size < t.steps[2] ? 2 : 3;
    return { dir: level === 0 ? 'same' : gain > 0 ? 'better' : 'worse', level: level, basis: basis, from: from, to: to, few: !!few, sig: !!sig, counts: [count(a), count(b)] };
  }

  // The trend over time (Progress's trend charts): one number for each of a club's last TREND_SPAN
  // (6) sessions with 5 or more shots of it, and the straight line that fits them best. A session's
  // number is the average of its solid shots; for curve and offline, how far off the line they
  // finish on average; for solid contact, its share. Each session counts by how sure its number is
  // (from its shots' spread and count), plus how much his sessions vary from day to day beyond
  // that, worked out from how far they sit off the line once there are 3 or more (DerSimonian and
  // Laird's estimate), so one good or bad day doesn't make a trend. With two sessions the test is
  // trend()'s own. The change along the line, first session to last, counts as better or worse
  // the way trend() does: bigger than 1.65 standard errors, and past its first step; else 'same'
  // (flat). A flat one whose change would count as clear if it were real (past the second step)
  // is `unclear`: his shots vary too much to tell yet. A session that kept only ranges, or has
  // under 5 shots, isn't on it.
  // rows: progressFor's rows; key: a metric key or 'solid_pct'; opts.window: the launch window.
  // → { points: [{ session, day, y, se, n }], line: { d0, d1, y0, y1 } | null, change, se,
  //   dir: 'better' | 'worse' | 'same' | null (no verdict: higher isn't better), level, sig, unclear,
  //   days, older (qualifying sessions before the last 6), few, ranges (how many sessions were left
  //   off, and why), left: [{ session, why: 'few' | 'ranges' }] }
  var TREND_SPAN = 6;
  function dayOf(date) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; }
  function trendOver(rows, key, opts) {
    var t = TREND[key], line = t && t.better === 'line', res = Math.pow(10, -((METRIC[key] || {}).dec || 0));
    var pts = [], left = [];
    function mean(v) { return v.reduce(function (x, y) { return x + y; }, 0) / v.length; }
    function sdOf(v) { var m = mean(v); return v.length < 2 ? null : Math.sqrt(v.reduce(function (x, y) { return x + (y - m) * (y - m); }, 0) / (v.length - 1)); }
    (rows || []).forEach(function (r) {
      var e = r.entry, day = dayOf(r.session && r.session.date);
      if (!e || day == null) return;
      if (key === 'solid_pct') {
        if (!e.shots.length) { left.push({ session: r.session, why: 'ranges' }); return; }
        if (!judged(e)) { left.push({ session: r.session, why: 'blind' }); return; }
        if (judged(e) < PROGRESS_MIN) { left.push({ session: r.session, why: 'few' }); return; }
        var k = solidCount(e), n = judged(e), q = (k + 1) / (n + 2);
        pts.push({ session: r.session, day: day, y: 100 * k / n, v: 1e4 * q * (1 - q) / n, n: n });
        return;
      }
      var st = metricStat(e, key);
      if (!st || st.allMis) return;
      if (st.summaryOnly) { left.push({ session: r.session, why: 'ranges' }); return; }
      if (st.n < TREND_FEW) { left.push({ session: r.session, why: 'few' }); return; }
      var vals = line ? st.values.map(Math.abs) : null, y = line ? mean(vals) : st.avg, sd = line ? sdOf(vals) : st.sd;
      if (!isNum(y)) return;
      sd = Math.max(isNum(sd) ? sd : 0, res / 2);
      pts.push({ session: r.session, day: day, y: y, v: sd * sd / st.n, n: st.n });
    });
    var older = Math.max(0, pts.length - TREND_SPAN);
    pts = pts.slice(older);
    // only the sessions left off within the chart's dates
    if (older) left = left.filter(function (x) { return dayOf(x.session.date) >= pts[0].day; });
    var out = { points: pts.map(function (p) { return { session: p.session, day: p.day, y: p.y, se: Math.sqrt(p.v), n: p.n }; }),
      line: null, change: null, se: null, dir: null, level: 0, sig: false, unclear: false, crossed: null, days: 0, older: older, left: left,
      few: left.filter(function (x) { return x.why === 'few'; }).length, ranges: left.filter(function (x) { return x.why === 'ranges'; }).length };
    if (pts.length < 2) return out;
    var d0 = pts[0].day, d1 = pts[pts.length - 1].day;
    if (d1 === d0) return out;
    pts.forEach(function (p) { p.t = p.day - d0; });
    function fit(tau2) {
      var W = 0, Wt = 0, Wy = 0, Stt = 0, Sty = 0;
      pts.forEach(function (p) { p.w = 1 / (p.v + tau2); W += p.w; Wt += p.w * p.t; Wy += p.w * p.y; });
      var tb = Wt / W, yb = Wy / W;
      pts.forEach(function (p) { Stt += p.w * (p.t - tb) * (p.t - tb); Sty += p.w * (p.t - tb) * (p.y - yb); });
      return { a: yb - Sty / Stt * tb, b: Sty / Stt, Stt: Stt };
    }
    // the day-to-day variation beyond his shots' spread: none can be told with two sessions
    var tau2 = 0;
    if (pts.length >= 3) {
      var f0 = fit(0), Q = 0, S = 0, St = 0, Stt = 0, S2 = 0, S2t = 0, S2tt = 0;
      pts.forEach(function (p) {
        var w = 1 / p.v, r = p.y - (f0.a + f0.b * p.t);
        Q += w * r * r; S += w; St += w * p.t; Stt += w * p.t * p.t; S2 += w * w; S2t += w * w * p.t; S2tt += w * w * p.t * p.t;
      });
      var c = S - (Stt * S2 - 2 * St * S2t + S * S2tt) / (S * Stt - St * St);
      if (c > 0) tau2 = Math.max(0, (Q - (pts.length - 2)) / c);
    }
    var f = fit(tau2), span = d1 - d0, y0 = f.a, y1 = f.a + f.b * span;
    out.line = { d0: d0, d1: d1, y0: y0, y1: y1 };
    out.change = y1 - y0; out.se = Math.sqrt(1 / f.Stt) * span; out.days = span;
    if (!t) return out;
    var gain = null, size = 0;
    if (t.better === 'up') { gain = out.change; size = t.rel ? Math.abs(gain) / Math.max(Math.abs(y0), 1e-9) : Math.abs(gain); }
    else if (line) { gain = -out.change; size = Math.abs(gain) / Math.max(y0, 3); }
    else if (t.better === 'target') {
      var win = opts && opts.window;
      if (!win) return out;
      var off = function (v) { return v < win[0] ? win[0] - v : v > win[1] ? v - win[1] : 0; };
      gain = off(y0) - off(y1); size = Math.abs(gain);
      // from one side of the window right past it to the other: neither toward it nor away
      if ((y0 > win[1] && y1 < win[0]) || (y0 < win[0] && y1 > win[1])) out.crossed = y1 < y0 ? 'down' : 'up';
    }
    if (gain == null) return out;
    var sig = out.se > 0 && Math.abs(out.change) >= TREND_SIG * out.se;
    if (out.crossed) {
      // a real move past it says so (overshot); one luck could make is unclear when it's big
      out.sig = !!sig; out.level = 0; out.dir = 'same'; out.unclear = !sig && Math.abs(out.change) >= t.steps[1];
      if (!sig) out.crossed = null;
      return out;
    }
    var level = !sig ? 0 : size < t.steps[0] ? 0 : size < t.steps[1] ? 1 : size < t.steps[2] ? 2 : 3;
    out.sig = !!sig; out.level = level; out.dir = level === 0 ? 'same' : gain > 0 ? 'better' : 'worse';
    out.unclear = !sig && size >= t.steps[1];
    return out;
  }

  // The session to set this one against: the last one before it with 5 or more full swings of a club he
  // hit in both, or null.
  function prevSession(sessions, s) {
    var count = function (x) { var o = {}; fullSwings(sessionShots(x)).forEach(function (y) { o[y.club] = (o[y.club] || 0) + 1; }); return o; };
    var list = (sessions || []).slice().sort(compareSessions), mine = s ? count(s) : {}, at = -1;
    list.forEach(function (x, i) { if (s && x.id === s.id) at = i; });
    for (var j = at - 1; j >= 0; j--) {
      var c = count(list[j]);
      if (Object.keys(c).some(function (k) { return mine[k] && c[k] >= 5; })) return list[j];
    }
    return null;
  }
  // A session's shots for rateChange. kind: 'solid' (the ones it can judge) or 'line' (the solid ones
  // with an offline number).
  function rateShots(s, kind) {
    var mis = sessionMishits([s]);
    return fullSwings(sessionShots(s)).map(function (x) {
      return { club: x.club, ok: kind === 'solid' ? (judgeable(x) ? !mis.has(x) : null) : mis.has(x) || !isNum(x.offline_ft) ? null : Math.abs(x.offline_ft) <= GOALS.lineFt };
    });
  }
  // The change in a rate (solid contact, or on line) from one session to the next, judged
  // only on the clubs he hit in both, each weighted by the fewer of its two counts, so a
  // session of mostly hybrids isn't set against one of mostly wedges. a, b: [{ club, ok }]
  // (ok: true or false; anything else isn't counted). → { d (points), se, sig, clubs } or null
  // when no club was hit both times. sig: bigger than 1.65 standard errors and 3 points.
  function rateChange(a, b) {
    function by(list) { var o = {}; (list || []).forEach(function (x) { if (!x || (x.ok !== true && x.ok !== false)) return; var e = o[x.club] || (o[x.club] = { n: 0, k: 0 }); e.n++; if (x.ok) e.k++; }); return o; }
    var A = by(a), B = by(b), clubs = Object.keys(A).filter(function (c) { return B[c]; });
    if (!clubs.length) return null;
    var W = 0, d = 0, v = 0;
    clubs.forEach(function (c) {
      var w = Math.min(A[c].n, B[c].n), pa = A[c].k / A[c].n, pb = B[c].k / B[c].n;
      var qa = (A[c].k + 1) / (A[c].n + 2), qb = (B[c].k + 1) / (B[c].n + 2);
      W += w; d += w * (pb - pa); v += w * w * (qa * (1 - qa) / A[c].n + qb * (1 - qb) / B[c].n);
    });
    var diff = 100 * d / W, se = 100 * Math.sqrt(v) / W;
    return { d: diff, se: se, sig: Math.abs(diff) >= Math.max(3, TREND_SIG * se), clubs: sortClubs(clubs) };
  }

  // ---------------------------------------------------------------------------
  // Tips & players
  // ---------------------------------------------------------------------------
  function latestShotSession(sessions) {
    var withShots = (sessions || []).filter(function (s) { return sessionShots(s).length; }).sort(compareSessions);
    return withShots.length ? withShots[withShots.length - 1] : null;
  }
  // The session Stats opens on, and Home shows: the latest with enough shots to say something
  // (MAIN_SHOTS, 5), or else the latest with any.
  var MAIN_SHOTS = 5;
  function mainSession(sessions) {
    return latestShotSession((sessions || []).filter(function (s) { return sessionShots(s).length >= MAIN_SHOTS; })) || latestShotSession(sessions);
  }
  // The numbers at the top of a session, or of several: every ball and club, then solid contact (out
  // of the full swings it can judge) and on line (out of the solid ones with an offline number,
  // within GOALS.lineFt), both counting outliers, and the longest solid carry, which leaves them out.
  // → { balls, clubs, full (full swings), solid: { n, of, pct } or null, line: the same, best: the
  //   longest's shot, or null }
  function sessionNumbers(sessions) {
    var balls = [], shots = [], mis = sessionMishits(sessions || []), odd = sessionOutliers(sessions || []), clubs = {};
    (sessions || []).forEach(function (s) {
      balls = balls.concat(sessionShots(s));
      shots = shots.concat(fullSwings(sessionShots(s)));
    });
    balls.forEach(function (x) { clubs[x.club] = true; });
    var share = function (list, ok) { var n = list.filter(ok).length; return list.length ? { n: n, of: list.length, pct: 100 * n / list.length } : null; };
    var solid = shots.filter(function (x) { return !mis.has(x); });
    return {
      balls: balls.length, clubs: sortClubs(Object.keys(clubs)), full: shots.length,
      solid: share(shots.filter(judgeable), function (x) { return !mis.has(x); }),
      line: share(solid.filter(function (x) { return isNum(x.offline_ft); }), function (x) { return Math.abs(x.offline_ft) <= GOALS.lineFt; }),
      best: solid.filter(function (x) { return isNum(x.carry_yds) && !odd.has(x); }).reduce(function (a, b) { return !a || b.carry_yds > a.carry_yds ? b : a; }, null)
    };
  }
  // "From your last session" line for a tip; null when there's no shot data.
  // kind: mishits | launch | miss | carry
  function sessionCallout(kind, sessions) {
    var s = latestShotSession(sessions);
    if (!s) return null;
    var shots = fullSwings(sessionShots(s));
    var data = clubData([s]);
    var clubs = sortClubs(Object.keys(data)).filter(function (c) { return data[c].shots.length; });
    var bad = mishits(sessionShots(s));
    var note = leftOutNote(bad.length, outliers(sessionShots(s)).length);
    function per(key, fmt) {
      return clubs.map(function (c) { var st = summarize(data[c].solid, key); return st.n ? c + ' ' + fmt(st.avg) : null; }).filter(Boolean);
    }
    var text = null, list;
    if (kind === 'mishits') {
      text = bad.length
        ? contactText(bad) + ' Solid contact: ' + (shots.length - bad.length) + ' of ' + plural(shots.length, shots.length < sessionShots(s).length ? 'full swing' : 'shot') + ' (' + pct(shots.length - bad.length, shots.length) + ').'
        : 'No likely mis-hits in ' + plural(shots.length, shots.length < sessionShots(s).length ? 'full swing' : 'shot') + '.';
    } else if (kind === 'launch') {
      list = per('launch_deg', function (v) { return fmtNum(v, 1) + '°'; });
      if (list.length) text = 'Average launch: ' + list.join(' · ') + '.' + note;
    } else if (kind === 'miss') {
      list = per('offline_ft', function (v) { return fmtDir(v / 3, 1); });
      if (list.length) text = 'Average miss: ' + list.join(' · ') + ' yds.' + note;
    } else if (kind === 'carry') {
      // each club's typical carry, the middle of its solid shots in whole yards, as Practice's Your yardages says it
      list = clubs.map(function (c) { var v = median(data[c].solid.map(function (x) { return x.carry_yds; })); return isNum(v) ? c + ' ' + fmtNum(roundHalfEven(v, 0), 0) : null; }).filter(Boolean);
      if (list.length) text = 'Typical carry: ' + list.join(' · ') + ' yds.' + note;
    }
    return text ? { sessionId: s.id, title: 'From your last session (' + fmtDate(s.date) + ')', text: text } : null;
  }
  function fmtHeight(inches) {
    if (!isNum(inches) || inches <= 0) return '';
    var ft = Math.floor(inches / 12), inch = Math.round(inches - ft * 12);
    if (inch === 12) { ft++; inch = 0; }
    return ft + '′' + inch + '″';
  }
  function youtubeSearchUrl(query) { return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(String(query || '')); }

  // ---------------------------------------------------------------------------
  // Paste parser
  // ---------------------------------------------------------------------------
  var TOPTRACER_ORDER = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft'];

  // [field, priority, aliases...]; priority breaks ties when two columns map to one field. They're the names launch
  // monitors' apps give their columns, spelled any way: "Ball Speed (mph)", "BallSpeed" and "ball_speed" are one. A
  // date and a shot's number (nth) only matter in a whole file (js/files.js), not in rows pasted into a session.
  var ALIAS_TABLE = [
    ['club', 2, 'club', 'club name', 'clubs', 'club used', 'club id'],
    ['club', 1, 'club type', 'club description', 'club category', 'club label'],
    ['time', 1, 'time', 'shot time', 'time of shot', 'local time', 'timestamp', 'time stamp', 'date time', 'datetime', 'date and time', 'created', 'created at', 'created on', 'recorded at'],
    ['date', 1, 'date', 'shot date', 'session date', 'day'],
    ['nth', 1, 'shot', 'shot number', 'shot no', 'shot nr', 'shot num', 'shot id', 'shot index', '#', 'shot #', 'no', 'nr', 'index'],
    ['carry_yds', 2, 'flat carry', 'carry flat', 'flat carry distance', 'carry flat length'],
    ['carry_yds', 1, 'carry', 'carry distance', 'carry dist', 'carry length', 'est carry', 'estimated carry', 'carry yardage'],
    ['total_yds', 2, 'total', 'total distance', 'total dist', 'total length', 'est total', 'estimated total', 'est total distance', 'est total flat', 'est total flat length', 'total flat', 'total flat length'],
    ['total_yds', 1, 'distance', 'distance trend'],
    ['ball_speed_mph', 1, 'ball speed', 'ball spd', 'ball velocity', 'initial ball speed', 'initial speed', 'launch speed'],
    ['club_speed_mph', 1, 'club speed', 'clubhead speed', 'club head speed', 'swing speed', 'club spd', 'clubhead spd', 'chs', 'head speed', 'club velocity', 'clubhead velocity'],
    ['smash_factor', 1, 'smash', 'smash factor', 'smash fac', 'efficiency'],
    ['launch_deg', 1, 'launch', 'launch angle', 'launch ang', 'vla', 'vertical launch', 'vertical launch angle', 'launch v', 'launch vertical', 'launch angle v', 'launch angle vertical', 'vertical angle'],
    ['launch_dir_deg', 1, 'launch direction', 'launch dir', 'hla', 'horizontal launch', 'horizontal launch angle', 'launch h', 'launch horizontal', 'launch angle h', 'launch angle horizontal',
      'horizontal angle', 'azimuth', 'azimuth angle', 'side angle', 'direction', 'start direction', 'initial direction', 'start line'],
    ['apex_ft', 1, 'apex', 'height', 'max height', 'maximum height', 'peak height', 'apex height', 'peak', 'max height height', 'ball height'],
    ['landing_deg', 1, 'landing', 'landing angle', 'land angle', 'land ang', 'landing ang', 'descent', 'descent angle', 'decent angle', 'angle of descent', 'carry flat land angle'],
    ['hang_time_s', 1, 'hang time', 'hang', 'hangtime', 'flight time', 'time of flight', 'air time', 'airtime', 'carry flat time'],
    ['spin_rpm', 2, 'spin', 'spin rate', 'total spin', 'spin total', 'ball spin'],
    ['spin_rpm', 1, 'backspin', 'back spin', 'backspin rate', 'back spin rate'],
    ['curve_ft', 2, 'curve', 'curvature', 'curve distance'],
    ['curve_ft', 1, 'carry curve', 'carry curve distance', 'total curve distance'],
    ['offline_ft', 3, 'side total', 'total side', 'side total distance', 'total side distance', 'total offline', 'offline total', 'total deviation distance', 'total lateral', 'total lateral distance', 'est total flat side', 'total flat side'],
    ['offline_ft', 2, 'offline', 'offline distance', 'off line'],
    ['offline_ft', 1, 'side', 'side carry', 'carry side', 'side distance', 'carry side distance', 'lateral', 'lateral distance', 'lateral deviation', 'carry lateral', 'carry lateral distance', 'lateral carry', 'deviation', 'deviation distance',
      'carry deviation', 'carry deviation distance', 'dispersion', 'carry offline', 'offline carry', 'carry flat side', 'distance offline', 'distance off line'],
    ['ignore', 0, 'attack angle', 'att angle', 'attack ang', 'att ang', 'angle of attack', 'aoa', 'club path', 'path', 'club face', 'face', 'face angle', 'face to path', 'face to target', 'face path', 'face target', 'ftp', 'ftt', 'spin axis', 'axis', 'tilt angle', 'side spin', 'sidespin',
      'carry deviation angle', 'total deviation angle', 'spin rate type', 'spin reading', 'spin loft', 'club brand', 'club model', 'brand', 'model', 'ball', 'ball type', 'consistency', 'dynamic loft', 'dynamic lie', 'low point',
      'roll', 'roll distance', 'run', 'notes', 'note', 'tag', 'club data est type', 'player', 'player name', 'session', 'session id', 'hand', 'shot score', 'expected dist', 'shot type', 'shot classification', 'swing direction', 'swing plane',
      'impact height', 'impact offset', 'altitude', 'air density', 'air pressure', 'temperature', 'relative humidity', 'device']
  ];
  var ALIAS_MAP = {};
  var ALIASES_BY_LEN = [];
  function squash(name) { return name.replace(/[^a-z0-9#]+/g, ''); }
  ALIAS_TABLE.forEach(function (row) {
    for (var i = 2; i < row.length; i++) {
      ALIAS_MAP[squash(row[i])] = { field: row[0], prio: row[1] };
      ALIASES_BY_LEN.push({ alias: row[i], field: row[0], prio: row[1] });
    }
  });
  ALIASES_BY_LEN.sort(function (a, b) { return b.alias.length - a.alias.length; });
  ALIASES_BY_LEN.forEach(function (a) {
    a.re = new RegExp('(^|[\\s,;|/])(' + a.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+') + ')(?=[\\s,;|/(\\[]|$)', 'g');
  });

  var MISSING_RE = /^(?:-{1,3}|—|–|n\/?a|null|none|nan)?$/i;
  var DIR_WORD = /^(?:l|r|left|right)$/i;
  var UNIT_WORD = /^(?:yds?|yards?|ft|feet|'|m|mph|km\/h|kph|m\/s|°|deg|degs|degrees?|s|sec|secs|seconds?|rpm|%)$/i;
  var TIME_RE = /(^|\s)(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?)(?=\s|$)/gi;
  var DATE_RE = /(^|\s)(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})(?=\s|$)/g;
  var TIME_CELL = /^\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?$/i;
  var DATE_CELL = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})(?:[ t]\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?)?$/i;
  var CLUB_SEARCH = /(^|[\s,;|])(driver|dr|pw|gw|aw|sw|lw|(?:pitching|gap|sand|lob|approach)(?:\s+wedge)?|[2-9]\s?(?:wood|wd|w)|1\s?(?:wood|w)|[1-9]\s?-?\s?(?:iron|i|hybrid|hyb|hy|h)|(?:4[6-9]|5\d|6[0-4])\s?°?\s?(?:wedge|w))(?=$|[\s,;|])/i;
  var SUMMARY_RE = /^\s*(?:avg|average|averages|mean|median|std|st\.?\s?dev|stdev|standard deviation|totals?\s*[:,]|summary|min|max|consistency)\b/i;

  function unitOf(t) {
    t = ' ' + String(t || '').toLowerCase() + ' ';
    if (/m\/s/.test(t)) return 'm/s';
    if (/km\/?h|kph/.test(t)) return 'km/h';
    if (/mph/.test(t)) return 'mph';
    if (/[^a-z](?:yds?|yards?)[^a-z]/.test(t)) return 'yd';
    if (/[^a-z](?:ft|feet|foot)[^a-z]|'/.test(t)) return 'ft';
    if (/[^a-z/](?:m|meters?|metres?)[^a-z/]/.test(t)) return 'm';
    return null;
  }

  var TO_YD = { yd: 1, ft: 1 / 3, m: 1.09361 };
  var TO_FT = { yd: 3, ft: 1, m: 3.28084 };
  var TO_MPH = { mph: 1, 'km/h': 0.621371, 'm/s': 2.23694 };
  function round1(v) { var r = Math.round(v * 10) / 10; return r === 0 ? 0 : r; }

  // "01:00 PM" -> "13:00", "9:05" -> "09:05"; null when it isn't a time.
  function normTime(t) {
    var m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([ap])\.?\s?m\.?)?\s*$/i.exec(t == null ? '' : String(t));
    if (!m) return null;
    var h = +m[1];
    if (m[4]) h = (h % 12) + (m[4].toLowerCase() === 'p' ? 12 : 0);
    if (h > 23 || +m[2] > 59) return null;
    return (h < 10 ? '0' : '') + h + ':' + m[2] + (m[3] ? ':' + m[3] : '');
  }

  // The time in some words, which can have the day too ("11/15/2026 2:47 PM" -> "14:47"); null when there's none.
  function timeIn(t) {
    var m = /(?:^|[^\d:])(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?\s?m\b\.?)?)(?![\d:])/i.exec(String(t == null ? '' : t));
    return m ? normTime(m[1]) : null;
  }

  // Toptracer shows direction as arrows: ◀ before a number (left), ▶ after it (right).
  var LEFT_ARROWS = '◀◄←⬅';
  var RIGHT_ARROWS = '▶►→➡';
  var ARROW_RE = /[◀◄←⬅▶►→➡][︎️]?/g;
  function arrowsToLetters(s) {
    return String(s).replace(ARROW_RE, function (a) { return LEFT_ARROWS.indexOf(a.charAt(0)) >= 0 ? ' l ' : ' r '; });
  }

  function convert(v, field, u) {
    switch (field) {
      case 'carry_yds': case 'total_yds': return round1(v * (TO_YD[u] || 1));
      case 'apex_ft': case 'curve_ft': case 'offline_ft': return round1(v * (TO_FT[u] || 1));
      case 'ball_speed_mph': case 'club_speed_mph': return round1(v * (TO_MPH[u] || 1));
      case 'spin_rpm': return Math.round(v);
      case 'smash_factor': return Math.round(v * 100) / 100;
      default: return round1(v);
    }
  }

  // One cell -> number in the field's unit, null (missing), or undefined (unreadable).
  function parseCell(cell, field, unitHint) {
    if (cell == null) return null;
    var s = String(cell).trim();
    if (MISSING_RE.test(s)) return null;
    s = s.replace(/[−‒–]/g, '-')
      .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
      .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
    var nm = /-?\d*\.?\d+/.exec(s);
    if (!nm) return undefined;
    var v = parseFloat(nm[0]);
    if (!isFinite(v)) return undefined;
    var rest = arrowsToLetters(s.slice(0, nm.index) + ' ' + s.slice(nm.index + nm[0].length)).toLowerCase();
    if (METRIC[field] && METRIC[field].dir) {
      var d = /(?:^|[^a-z])(left|right|l|r)(?![a-z])/.exec(rest);
      if (d) v = (d[1].charAt(0) === 'l' ? -1 : 1) * Math.abs(v);
    }
    return convert(v, field, unitOf(rest) || unitHint || null);
  }

  function splitCells(line, delim) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (q) {
        if (ch === '"') { if (line.charAt(i + 1) === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    out = out.map(function (c) { return c.trim(); });
    while (out.length && out[out.length - 1] === '') out.pop();
    return out;
  }

  function detectDelimiter(lines) {
    var sample = lines.slice(0, 25);
    if (sample.some(function (l) { return l.indexOf('\t') >= 0; })) return '\t';
    var half = Math.ceil(sample.length / 2);
    var semi = sample.filter(function (l) { return (l.match(/;/g) || []).length >= 2; }).length;
    if (semi >= half) return ';';
    var comma = sample.filter(function (l) { return (l.match(/,/g) || []).length >= 2; }).length;
    if (comma >= half) return ',';
    return 'ws';
  }

  // A column's name as { name, unit (a distance's or a speed's), said (the unit in the file's own words) }.
  function normHeader(cell) {
    var s = String(cell || '').trim(), unit = null, said = '';
    if (!/\s/.test(s)) s = s.replace(/([a-z])([A-Z])/g, '$1 $2');   // (BallSpeed)
    s = s.toLowerCase().replace(/[(\[]([^)\]]*)[)\]]/g, function (_, u) { said = said || u.trim(); unit = unit || unitOf(u); return ' '; });
    s = s.replace(/[^a-z0-9#°\/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
    var m = /\s(yds?|yards?|ft|feet|m|meters?|metres?|mph|kmh|km\/h|kph|m\/s|deg|degrees?|°|rpm|s|sec|secs|seconds?)$/.exec(s);
    if (m) { said = said || m[1]; unit = unit || unitOf(m[1]); s = s.slice(0, m.index).trim(); }
    return { name: s, unit: unit, said: said };
  }
  // Which number a name means: { field, prio }, or null. "Club (mph)" is a speed and "Time (s)" the flight's.
  function aliasOf(h) {
    if (/^(?:mph|km\/h|m\/s)$/.test(h.unit || '') && (h.name === 'club' || h.name === 'ball')) return { field: h.name + '_speed_mph', prio: 1 };
    if (h.name === 'time' && /^s(?:ecs?|econds?)?$/.test(h.said)) return { field: 'hang_time_s', prio: 1 };
    return ALIAS_MAP[squash(h.name)] || null;
  }

  // One column for each number, the one with the best name; `keep` is what there can be several of.
  function resolveDuplicates(cols, keep) {
    var best = {};
    cols.forEach(function (c, i) {
      if (!c.field || c.field === 'ignore' || (keep && keep.test(c.field))) return;
      if (!(c.field in best) || c.prio > cols[best[c.field]].prio) best[c.field] = i;
    });
    cols.forEach(function (c, i) {
      if (c.field && c.field !== 'ignore' && !(keep && keep.test(c.field)) && best[c.field] !== i) c.field = 'ignore';
    });
  }

  // A row of names as columns, [{ field (null when it isn't one we know), prio, unit, raw }], or null when it isn't
  // one. Several can say the club, the time or the day; any other number has one, and the rest are 'ignore'.
  function columnsOf(cells) {
    if (cells.length < 2) return null;
    var cols = cells.map(function (c) {
      var h = normHeader(c), f = aliasOf(h);
      return { field: f ? f.field : null, prio: f ? f.prio : 0, unit: h.unit, raw: c };
    });
    var known = cols.filter(function (c) { return c.field && c.field !== 'ignore'; }).length;
    var numeric = cells.filter(function (c) { return /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(c); }).length;
    if (known < 2 || numeric > cells.length / 2) return null;
    resolveDuplicates(cols, /^(?:club|time|date)$/);
    return cols;
  }
  // A row under the names with nothing in it but units ("[mph]", "yds", "°"), as some apps have.
  var UNIT_CELL = /^[\[(]?\s*(?:mph|km\/?h|kph|m\/s|mps|yds?|yards?|ft|feet|m|meters?|metres?|in|inch(?:es)?|mm|cm|deg|degs|degrees?|°|º|rpm|s|secs?|seconds?|ms|%|-|kg\/m\^?[3³]|g\/cm\^?[3³]|°?\s?[cf]|[kh]?pa|m?bar)?\s*[\])]?$/i;
  function unitsRow(cells) { return cells.filter(function (c) { return c; }).length > 1 && cells.every(function (c) { return UNIT_CELL.test(c) || /^\[[^\]\d]{0,12}\]$/.test(c); }); }
  // The names again with the units from that row.
  function withUnits(cells, units) { return cells.map(function (c, i) { var u = String(units[i] || '').replace(/[\[\]()]/g, '').trim(); return u && !/[(\[]/.test(c) ? c + ' (' + u + ')' : c; }); }
  // For pasted rows. They go in a session that has its day, so a date is only good for a time beside it.
  function headerFromCells(cells) {
    var cols = columnsOf(cells);
    if (!cols) return null;
    if (!cols.some(function (c) { return c.field === 'time'; })) cols.forEach(function (c) { if (c.field === 'date') c.field = 'time'; });
    resolveDuplicates(cols);
    cols.forEach(function (c) { if (!c.field || c.field === 'date' || c.field === 'nth') c.field = 'ignore'; });
    return { columns: cols };
  }

  function scanHeaderWS(line) {
    var s0 = ' ' + line.toLowerCase() + ' ';
    var s = s0.replace(/[(\[][^)\]]*[)\]]/g, function (m) { return new Array(m.length + 1).join(' '); });
    var found = [];
    ALIASES_BY_LEN.forEach(function (a) {
      a.re.lastIndex = 0;
      s = s.replace(a.re, function (m, pre, word, off) {
        found.push({ idx: off + pre.length, len: word.length, field: a.field === 'nth' ? 'ignore' : a.field, prio: a.prio });
        return pre + new Array(word.length + 1).join(' ');
      });
    });
    var numeric = (s.match(/(?:^|\s)-?\d+(?:\.\d+)?(?=\s|$)/g) || []).length;
    var known = found.filter(function (f) { return f.field !== 'ignore'; }).length;
    if (known < 2 || numeric > 1) return null;
    found.sort(function (a, b) { return a.idx - b.idx; });
    found.forEach(function (f) {
      var um = /^\s*[(\[]([^)\]]*)[)\]]/.exec(s0.slice(f.idx + f.len));
      f.unit = um ? unitOf(um[1]) : null;
      f.raw = line.substr(f.idx - 1, f.len);
    });
    var cols = found.filter(function (f) { return f.field !== 'club' && f.field !== 'time' && f.field !== 'date'; });
    resolveDuplicates(cols);
    return { columns: cols, ws: true };
  }

  // Pull time, date and club out of a whitespace line.
  function stripTimeClub(line) {
    var time = null, club = null;
    var s = ' ' + line + ' ';
    s = s.replace(TIME_RE, function (m, pre, t) { if (!time) time = normTime(t) || t; return pre + ' '; });
    s = s.replace(DATE_RE, function (m, pre) { return pre + ' '; });
    var cm = CLUB_SEARCH.exec(s);
    if (cm) {
      club = normClub(cm[2]);
      if (club) s = s.slice(0, cm.index) + cm[1] + ' ' + s.slice(cm.index + cm[0].length);
    }
    s = s.replace(/(^|\s)#\d+(?=\s|$)/g, ' ');
    return { time: time, club: club, rest: s.trim() };
  }

  function detectDirStyle(lines) {
    var suffix = 0, prefix = 0;
    lines.forEach(function (line) {
      var toks = stripTimeClub(line).rest.split(/\s+/).filter(Boolean);
      toks.forEach(function (t, j) {
        if (!DIR_WORD.test(t)) return;
        if (j === toks.length - 1) suffix++;                                   // "... 15 R"
        else if (j === 0) prefix++;                                            // "R 15 ..."
        else if (j === toks.length - 2 && /\d/.test(toks[j + 1])) prefix++;    // "... R 15"
      });
    });
    return prefix > suffix ? 'prefix' : 'suffix';
  }

  var ATTACHED_DIR = /^(?:l|r|left|right)-?\.?\d|\d(?:l|r|left|right)$/i;

  function rowFromWS(line, style) {
    var st = stripTimeClub(line);
    var toks = st.rest.replace(ARROW_RE, function (a) { return ' ' + a.charAt(0) + ' '; }).split(/\s+/).filter(Boolean);
    var cells = [], dirs = [], pending = null;
    toks.forEach(function (t, k) {
      var n = cells.length;
      if (t.length === 1 && LEFT_ARROWS.indexOf(t) >= 0) { pending = 'L'; return; }   // ◀ belongs to the next number
      if (t.length === 1 && RIGHT_ARROWS.indexOf(t) >= 0) {                            // ▶ belongs to the one before
        if (n && cells[n - 1] !== '' && !dirs[n - 1]) { cells[n - 1] += ' R'; dirs[n - 1] = true; }
        else pending = 'R';
        return;
      }
      if (DIR_WORD.test(t)) {
        // Suffix style ("24 R"): the letter belongs to the value before it,
        // unless that value already has a direction; prefix style ("R 24"): the next.
        // Either way, a letter with exactly two numbers still to come in a row of Toptracer's
        // columns sits before the curve: the value before it is the landing angle, which has
        // no direction, so it's the curve's ("42 L 8 4": curve 8 left).
        var later = toks.slice(toks.indexOf(t, k) + 1).filter(function (x) { return /\d/.test(x) && !DIR_WORD.test(x); }).length;
        if (style === 'suffix' && n && cells[n - 1] !== '' && !dirs[n - 1] && !(later === 2 && n >= 6)) { cells[n - 1] += ' ' + t; dirs[n - 1] = true; }
        else pending = t;
        return;
      }
      if (UNIT_WORD.test(t) && n && cells[n - 1] !== '') { cells[n - 1] += ' ' + t; return; }
      if (MISSING_RE.test(t)) { cells.push(''); dirs.push(false); pending = null; return; }
      if (/\d/.test(t)) {
        cells.push((pending ? pending + ' ' : '') + t);
        dirs.push(!!pending || ATTACHED_DIR.test(t));
        pending = null;
      }
      // other words are ignored
    });
    return { time: st.time, club: st.club, cells: cells, clubOnly: !cells.length && !!st.club };
  }

  function rowFromCells(cells) {
    var time = null, club = null, vals = [];
    cells.forEach(function (c) {
      if (!time && TIME_CELL.test(c)) { time = normTime(c) || c; return; }
      if (DATE_CELL.test(c)) return;
      var n = !club && !/^-?\d+(?:\.\d+)?$/.test(c) ? normClub(c) : null;
      if (n) { club = n; return; }
      vals.push(c);
    });
    while (vals.length && vals[vals.length - 1] === '') vals.pop();
    var empty = !vals.some(function (v) { return /\d/.test(v); });
    return { time: time, club: club, cells: vals, clubOnly: empty && !!club, empty: empty };
  }

  function modeOf(arr) {
    var count = {}, best = 0, val = 0;
    arr.forEach(function (x) {
      count[x] = (count[x] || 0) + 1;
      if (count[x] > best || (count[x] === best && x > val)) { best = count[x]; val = x; }
    });
    return val;
  }

  function defaultColumns(n) {
    if (n <= 0) return [];
    if (n === 1) return ['carry_yds'];
    if (n === 2) return ['carry_yds', 'offline_ft'];
    var order = n === TOPTRACER_ORDER.length - 1
      ? TOPTRACER_ORDER.filter(function (k) { return k !== 'hang_time_s'; })
      : TOPTRACER_ORDER;
    var cols = order.slice(0, n);
    while (cols.length < n) cols.push('ignore');
    return cols;
  }

  // Parse pasted text into rows of cells plus a suggested column mapping.
  function parsePaste(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
      .map(function (l) { return l.replace(/\u00a0/g, ' ').trim(); })
      .filter(function (l) { return l.length && !/^sep=.$/i.test(l); });
    var delim = detectDelimiter(lines);
    var header = null, headerIdx = -1;
    for (var i = 0; i < Math.min(lines.length, 15); i++) {
      header = delim === 'ws' ? scanHeaderWS(lines[i]) : headerFromCells(splitCells(lines[i], delim));
      if (header) { headerIdx = i; break; }
    }
    if (header && delim !== 'ws' && lines[headerIdx + 1] && unitsRow(splitCells(lines[headerIdx + 1], delim))) {
      header = headerFromCells(withUnits(splitCells(lines[headerIdx], delim), splitCells(lines[headerIdx + 1], delim))) || header;
      headerIdx++;
    }
    var style = delim === 'ws' ? detectDirStyle(lines.slice(headerIdx + 1)) : 'suffix';
    var rows = [];
    var currentClub = null;
    for (var j = headerIdx + 1; j < lines.length; j++) {
      var line = lines[j];
      if (SUMMARY_RE.test(line.replace(/^["'\s]+/, ''))) continue;
      var row;
      if (delim !== 'ws' && header) {
        var cells = splitCells(line, delim);
        if (!cells.some(function (c) { return /\d/.test(c); })) continue;
        row = { time: null, club: null, cells: cells };
      } else if (delim !== 'ws') {
        row = rowFromCells(splitCells(line, delim));
        if (row.clubOnly) { currentClub = row.club; continue; }
        if (row.empty) continue;
      } else {
        row = rowFromWS(line, style);
        if (row.clubOnly) { currentClub = row.club; continue; }
        if (!row.cells.some(function (c) { return /\d/.test(c); })) continue;
      }
      row.clubFromGroup = !row.club && !!currentClub;
      if (!row.club) row.club = currentClub;
      row.line = line;
      rows.push(row);
    }
    return parsedFromRows(rows, header, { delim: delim, dirStyle: style, source: 'paste' });
  }

  // The structure the import preview works from. It doesn't care where rows
  // came from: paste today, a photo/OCR importer could feed it the same way.
  // rows:   [{ cells: [string], club?, time?, line? }]
  // header: optional { columns: [{ field, unit, raw }] }; without one the
  //         columns default to Toptracer order.
  // Lists shown newest first (first time later than the last) are reversed
  // so shots are stored in the order they were hit.
  function parsedFromRows(rows, header, meta) {
    meta = meta || {};
    rows = (rows || []).map(function (r) {
      return {
        cells: (r.cells || []).map(function (c) { return c == null ? '' : String(c); }),
        club: r.club || null,
        time: r.time ? (normTime(r.time) || String(r.time)) : null,
        line: r.line || '',
        clubFromGroup: !!r.clubFromGroup
      };
    });
    var nCols = header ? header.columns.length : modeOf(rows.map(function (r) { return r.cells.length; }));
    var columns = header ? header.columns.map(function (c) { return c.field; }) : defaultColumns(nCols);
    var timeIdx = columns.indexOf('time');
    function timeOf(r) { return r.time || (timeIdx >= 0 ? timeIn(r.cells[timeIdx]) : null); }
    var reversed = false;
    if (rows.length >= 2) {
      var first = timeOf(rows[0]), last = timeOf(rows[rows.length - 1]);
      if (first && last && first > last) { rows.reverse(); reversed = true; }
    }
    return {
      source: meta.source || 'rows',
      delim: meta.delim || null,
      dirStyle: meta.dirStyle || null,
      hasHeader: !!header,
      columns: columns,
      units: header ? header.columns.map(function (c) { return c.unit || null; }) : new Array(nCols).fill(null),
      headerLabels: header ? header.columns.map(function (c) { return c.raw || null; }) : null,
      nCols: nCols,
      rows: rows,
      reversed: reversed
    };
  }

  // Turn parsed rows into shots with the given column mapping.
  // opts: { lateralUnit: 'ft'|'yd', apexUnit: 'ft'|'yd', defaultClub }
  function buildShots(parsed, columns, opts) {
    opts = opts || {};
    columns = columns || parsed.columns;
    var lateral = opts.lateralUnit || 'ft', apexU = opts.apexUnit || 'ft';
    // the mapping as parsed (the page passes a copy), not one he's changed by hand
    var asParsed = columns.length === parsed.columns.length && columns.every(function (c, i) { return c === parsed.columns[i]; });
    return parsed.rows.map(function (row) {
      var shot = { club: row.club || null, time: row.time || null };
      var warn = [], bad = {}, cols = columns;
      // Without a header, a row of all nine Toptracer columns among rows of eight (or the other
      // way round) is mapped by its own count, so its hang time doesn't shift curve and offline.
      var own = !parsed.hasHeader && asParsed && row.cells.length !== parsed.nCols && Math.abs(row.cells.length - parsed.nCols) === 1 &&
        (row.cells.length === TOPTRACER_ORDER.length || row.cells.length === TOPTRACER_ORDER.length - 1);
      if (own) cols = defaultColumns(row.cells.length);
      cols.forEach(function (field, j) {
        if (!field || field === 'ignore') return;
        var cell = row.cells[j];
        if (field === 'club') {
          if (cell && String(cell).trim()) {
            var c = normClub(cell);
            shot.club = c || String(cell).trim();
            if (!c) warn.push('Unknown club “' + String(cell).trim() + '”');
          }
          return;
        }
        if (field === 'time') { if (cell && String(cell).trim()) shot.time = timeIn(cell); return; }
        if (cell == null || String(cell).trim() === '') { if (!(field in shot)) shot[field] = null; return; }
        var hint = parsed.units && parsed.units[j];
        if (!hint) {
          if (field === 'apex_ft') hint = apexU;
          else if (field === 'curve_ft' || field === 'offline_ft') hint = lateral;
        }
        var v = parseCell(cell, field, hint);
        if (v === undefined) { warn.push('Can’t read “' + cell + '” as ' + METRIC[field].label.toLowerCase()); bad[field] = true; return; }
        shot[field] = v;
        var r = SANE[field];
        if (v != null && r && (v < r[0] || v > r[1])) { warn.push(METRIC[field].label + ' ' + fmtRaw(v) + ' looks off'); bad[field] = true; }
      });
      if (!shot.club && opts.defaultClub) shot.club = opts.defaultClub;
      if (!shot.club) warn.push('No club');
      if (!isNum(shot.carry_yds)) warn.push('No carry');
      if (parsed.nCols && row.cells.length !== parsed.nCols) warn.push(row.cells.length + ' values, expected ' + parsed.nCols + (own ? (row.cells.length > parsed.nCols ? ' (read with hang time)' : ' (read without hang time)') : ''));
      if (isNum(shot.total_yds) && isNum(shot.carry_yds) && shot.total_yds < shot.carry_yds - 0.5) warn.push('Total is shorter than carry');
      var numeric = METRICS.filter(function (m) { return isNum(shot[m.key]); }).length;
      var include = !!shot.club && numeric > 0 && !(parsed.nCols >= 4 && row.cells.length < parsed.nCols / 2);
      return { shot: shot, warn: warn, bad: bad, include: include, line: row.line };
    });
  }

  return {
    METRICS: METRICS, METRIC: METRIC, CORE_KEYS: CORE_KEYS, SANE: SANE, STANDARD_CLUBS: STANDARD_CLUBS,
    TOPTRACER_ORDER: TOPTRACER_ORDER,
    isNum: isNum, metricValue: metricValue, roundHalfEven: roundHalfEven,
    fmtNum: fmtNum, fmtDir: fmtDir, fmtRaw: fmtRaw, fmtRawDir: fmtRawDir, fmtRange: fmtRange,
    fmtAvg: fmtAvg, fmtSigned: fmtSigned, fmtDate: fmtDate, shortDevice: shortDevice, DEVICES: DEVICES, FROM_FILE: FROM_FILE, notGiven: notGiven, plural: plural,
    summarize: summarize, median: median,
    normClub: normClub, clubRank: clubRank, sortClubs: sortClubs, clubName: clubName, launchFloor: launchFloor, misKind: misKind, rateChange: rateChange, rateShots: rateShots, prevSession: prevSession,
    sessionShots: sessionShots, hasSummary: hasSummary, isSummaryOnly: isSummaryOnly, compareSessions: compareSessions, recentSessions: recentSessions, RECENT_SHOTS: RECENT_SHOTS, yardageChart: yardageChart, chartFrom: chartFrom, chartMid: chartMid,
    asList: asList, clubData: clubData, entryHasData: entryHasData, metricStat: metricStat, mishits: mishits,
    sessionMishits: sessionMishits, outliers: outliers, sessionOutliers: sessionOutliers, OUTLIER: OUTLIER,
    practiceSwings: practiceSwings, fullSwings: fullSwings, SWING_LENGTHS: SWING_LENGTHS, WEDGES: WEDGES, wedgeMatrix: wedgeMatrix, swingFor: swingFor, COMBINE: COMBINE, combinePoints: combinePoints, combineScore: combineScore, combines: combines, combinePlan: combinePlan, combineText: combineText, combineChange: combineChange, combineShared: combineShared, TEMP: TEMP, tempEffect: tempEffect, tempText: tempText, tempGap: tempGap, bestRun: bestRun, runText: runText, RUN_MIN: RUN_MIN, weekStreak: weekStreak, dateApprox: dateApprox, sessionPractice: sessionPractice, practiceText: practiceText, WARMUP: WARMUP,
    solidCount: solidCount, solidPct: solidPct, judgeable: judgeable, judged: judged, SOLID_METRIC: SOLID_METRIC, latestShotSession: latestShotSession, mainSession: mainSession, sessionNumbers: sessionNumbers,
    needsWork: needsWork, NEEDS_WORK: NEEDS_WORK, clubGoals: clubGoals, clubsLately: clubsLately, LATELY: LATELY, focusDrill: focusDrill, GOALS: GOALS, LAUNCH_WINDOWS: LAUNCH_WINDOWS,
    mergeGoals: mergeGoals, applyGoals: applyGoals,
    sameShot: sameShot, nextShotId: nextShotId, applyEdits: applyEdits, sessionDiff: sessionDiff, emptyEdit: emptyEdit, reconcileLocal: reconcileLocal, mergeLocalSessions: mergeLocalSessions,
    clockTime: clockTime, sameRow: sameRow, ballIn: ballIn, newRows: newRows, inTimeOrder: inTimeOrder, fileTrouble: fileTrouble, putSessions: putSessions, putParts: putParts, twinSessions: twinSessions,
    bestStrikes: bestStrikes, strikeReference: strikeReference, pureSpeed: pureSpeed, slowSpeed: slowSpeed, pinFor: pinFor, pinBasis: pinBasis, bestShots: bestShots, checkShot: checkShot,
    launchWindow: launchWindow, minCarryWindow: minCarryWindow, launchFocus: launchFocus, clubLoft: clubLoft, clubSpec: clubSpec, clubKind: clubKind, LAUNCH_PER_LOFT: LAUNCH_PER_LOFT,
    sessionCallout: sessionCallout, fmtHeight: fmtHeight, youtubeSearchUrl: youtubeSearchUrl,
    buildHighlights: buildHighlights, progressFor: progressFor, PROGRESS_MIN: PROGRESS_MIN, compareStats: compareStats, trend: trend, TREND: TREND, trendOver: trendOver, TREND_SPAN: TREND_SPAN, dayOf: dayOf, landingArea: landingArea, landingChange: landingChange, LANDING_K: LANDING_K, LANDING_MIN: LANDING_MIN,
    ALIASES: ALIAS_TABLE, columnsOf: columnsOf, unitsRow: unitsRow, withUnits: withUnits, parsePaste: parsePaste, parsedFromRows: parsedFromRows, buildShots: buildShots, normTime: normTime, quantile: quantile, parseCell: parseCell, defaultColumns: defaultColumns, unitOf: unitOf
  };
});
