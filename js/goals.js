// GolfGoals: goals that check themselves, and personal bests. A goal is the player's own words
// ("Hit 10 consistent shots in a row"). read() finds what in them the tracker can measure, and
// check() measures it from his range shots and his rounds, so the goals card says how far along he
// is. A goal it can't read stays a plain reminder. It only ever measures: ticking a goal off is his.
// bests() is his records and newBests() the ones a session set. No DOM, so the tests load it.
//
// A measure, from read(): { kind, … } with clubs (a list of codes, or 'irons', 'wedges', 'woods',
// 'hybrids'; null for any) and, by kind:
//   run     n shots in a row: solid, and within ft of the line (ft null: solid is enough)
//   solid   pct of his full swings solid
//   line    pct of his solid shots within ft of the line
//   bend    side 1 (a slice) or -1 (a hook): few enough of his shots bending that way
//   typical n yds (or mph; key) as what a club usually does
//   best    n yds (or mph) with one shot
//   gain    n yds (or mph) more than when he set the goal
//   far     more of something (keys), with no number: the trend (swing: he said club speed)
//   often   n sessions (or balls) each week or month (per); run: that many weeks in a row
//   combine a score of n
//   short   pct of the putts, or the chips, from those spots in the short-game tests (test, spots)
//   score   n or less for holes 18 or 9; hcp: an index of n or less; putts: n or fewer a round;
//   three   no three-putts; hits: n (or pct) fairways or greens (what) in a round; made: n of what
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./book.js'), require('./short.js'), require('./flight.js'));
  else root.GolfGoals = factory(root.GolfCore, root.GolfBook, root.GolfShort, root.GolfFlight);
})(typeof self !== 'undefined' ? self : this, function (C, BK, SG, FL) {
  'use strict';
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nums(list, key) { return list.map(function (x) { return x[key]; }).filter(isNum); }
  function short(iso) { return C.fmtDate(iso, { short: true }); }
  function yd(n, unit) { return n + ' ' + (unit === 'yds' && Math.abs(n) === 1 ? 'yd' : unit); }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function and(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function whole(v) { return C.roundHalfEven(v, 0); }

  // ----- Reading a goal -----
  var DIGITS = { one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
  // Lower case, straight quotes, numbers in digits ("two hundred" → 200), single spaces.
  function plain(text) {
    return String(text || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[‐‑‒–—]/g, '-')
      .replace(/\b(?:(a|one|two|three) )?hundred\b/g, function (_, w) { return String(100 * (w && w !== 'a' ? DIGITS[w] : 1)); })
      .replace(/\b[a-z]+\b/g, function (w) { return Object.prototype.hasOwnProperty.call(DIGITS, w) ? w === 'once' ? '1 time' : w === 'twice' ? '2 times' : String(DIGITS[w]) : w; })
      .replace(/\s+/g, ' ').trim();
  }
  var ONE = /\b([2-9]) ?-?(irons?|i|hybrids?|hy|h|woods?|w)\b|\b(drivers?|drives?|driving it|tee shots?)\b|\b(pitching|gap|sand|lob|approach) ?wedges?\b|\b(pw|gw|aw|sw|lw)\b/g;
  // The clubs a goal names, and what's left of its words without them:
  // { clubs: ['7i', '8i'] | 'irons' | … | null, rest }
  function clubsIn(t) {
    // "7 and 8 iron", "7/8 irons": each number is a club
    t = t.replace(/\b([2-9])((?: ?(?:,|and|&|\/|or) ?[2-9])+) ?-?(irons?|woods?|hybrids?)\b/g, function (_, a, more, w) {
      return [a].concat(more.match(/[2-9]/g)).map(function (n) { return n + ' ' + w.replace(/s$/, ''); }).join(' and ');
    });
    var list = [];
    var rest = t.replace(ONE, function (m, n, kind, driver, wedge, code) {
      var c = n ? n + (kind[0] === 'i' ? 'i' : kind[0] === 'h' ? 'hy' : 'w') : driver ? 'Driver' : wedge ? { p: 'PW', g: 'GW', a: 'GW', s: 'SW', l: 'LW' }[wedge[0]] : code === 'aw' ? 'GW' : code.toUpperCase();
      if (list.indexOf(c) < 0) list.push(c);
      return ' club ';
    });
    var g = list.length ? null : /\b(irons|wedges|woods|hybrids?)\b/.exec(rest);
    if (g) rest = rest.replace(g[0], ' club ');
    return { clubs: list.length ? list : g ? g[1].replace(/s?$/, 's') : null, rest: rest.replace(/\s+/g, ' ').trim() };
  }
  function hasClub(clubs, c) {
    if (!clubs) return true;
    if (Array.isArray(clubs)) return clubs.indexOf(c) >= 0;
    return clubs === 'wedges' ? C.WEDGES.test(c) : clubs === 'irons' ? /^[2-9]i$/.test(c) || c === 'PW' : clubs === 'woods' ? /^([2-9]w|Driver)$/.test(c) : /^[2-9]hy$/.test(c);
  }
  // What the words are about. Swing thoughts ("keep your head still for better contact") name what
  // to do, not how much, so they're left alone.
  var THOUGHT = /\b(head|grip|hands?|wrists?|elbows?|arms?|shoulders?|hips?|knees?|feet|stance|posture|spine|weight|balance|tempo|rhythm|finish(?! \d+ (?:of|out|balls|shots|in)\b)|follow through|backswing|downswing|takeaway|plane|over the top|at the top|straight back|straight through|divots?|breathe|relax|routine|setup|alignment|eyes?|smile|fun|lessons?)\b/;
  // Chips, bunkers and the like: nothing here measures them, but for the short-game tests (putts
  // are theirs with a length, a round's without one).
  var SHORT = /\b(chip\w*|pitch(?:es|ing)?|bunkers?|up[ -]and[ -]downs?|short game|sand saves?|flop\w*)\b/;
  var LINE = /\b(on line|on-line|online|straight|straighter|straightest|fairway|accura\w*|on target|target|offline|off line|within)\b/;
  var SOLID = /\b(solid|solidly|contact|clean|cleanly|pure|pured|flush|crisp|mis-?hits?|topp(?:ed|ing)|tops|top (?:it|the ball|shots?)|chunk\w*|duff\w*|shank\w*|thin|fat)\b/;
  var MORE = /\b(more|better|improve|improving|increase|increasing|gain|gaining|add|adding|get|raise|boost|build|cleaner|straighter|farther|further|longer|faster|harder|fewer|less|stop|quit|no|no more|reduce|cut|cut out|avoid|eliminate|hit|swing|keep)\b/;
  var FAR = /\b(distance|farther|further|longer|yards|yardage|yds|power)\b/, FAST = /\b(speed|faster|harder|mph)\b/;

  // "Hole 15 of 20 from 3 to 6 ft", "make 8 of 10 5-footers", "get 10 of 20 chips within 5 ft": a share
  // of the putts or chips one of the short-game tests has (js/short.js), or null.
  function shortIn(t) {
    var chips = /\b(chip|chips|chipping|chipped)\b/.test(t), few = /\b(\d{1,2}) ?(?:of|out of|\/) ?(?:my )?(\d{1,3})\b/.exec(t), share = /\b(\d{1,3}) ?(?:%|percent)/.exec(t);
    var pct = share ? +share[1] : few && +few[2] >= 5 && +few[1] <= +few[2] ? 100 * few[1] / few[2] : 0;
    if (!SG || !(pct > 0 && pct <= 100) || !(chips || /\b(putt\w*|hole|holed|holing|make|making|sink|drain)\b/.test(t))) return null;
    var far = /\b(?:(inside|within|under) )?(\d{1,2})(?: ?(?:-|to|and) ?(\d{1,2}))?[ -]?(?:feet|foot|ft|footers?)\b/.exec(few ? t.replace(few[0], ' ') : t), T = SG.testOf(chips ? 'chip' : 'putt');
    if (!far) return null;
    if (chips) return far[1] !== 'under' && !far[3] && +far[2] === 5 ? { kind: 'short', test: 'chip', spots: T.spots, pct: pct } : null;
    var lo = far[1] ? T.spots[0] : +far[2], hi = +(far[3] || far[2]);
    return T.spots.indexOf(lo) >= 0 && T.spots.indexOf(hi) >= lo - T.spots[0] ? { kind: 'short', test: 'putt', spots: T.spots.filter(function (s) { return s >= lo && s <= hi; }), pct: pct } : null;
  }

  function read(text) {
    var t = plain(text), x = clubsIn(t), clubs = x.clubs, r = x.rest, m;
    if (!t) return null;
    if ((m = shortIn(r))) return m;
    var within = /\bwithin (\d{1,2}) ?(yds?|yards?|y|feet|ft|foot)\b/.exec(r), ft = within ? (/^y/.test(within[2]) ? 3 : 1) * +within[1] : C.GOALS.lineFt;
    var bare = within ? r.replace(within[0], 'within') : r;          // the numbers left are the goal's own
    var one = function (o) { return Object.assign(o, clubs ? { clubs: clubs } : {}); };
    if (SHORT.test(bare)) return null;
    var putting = /\bputt/.test(r), course = /\b(round|rounds|course|holes?|pars?|birdies?|eagles?|bogeys?|greens?|fairways)\b/.test(r);

    // so many in a row
    if (/\b(in a row|consecutive|consecutively|back[ -]to[ -]back|straight (?:shots|balls|swings|club))\b/.test(bare)) {
      if ((m = /(\d{1,2}) (?:club )?weeks?\b/.exec(bare))) return { kind: 'often', n: 1, per: 'week', run: +m[1] };
      m = /\b(\d{1,3})\b/.exec(bare);
      if (!m || +m[1] < 2 || +m[1] > 200 || putting || course || THOUGHT.test(bare) || /\b(days?|months?|sessions?|drills?|minutes?)\b/.test(bare)) return null;
      return one({ kind: 'run', n: +m[1], ft: SOLID.test(bare) && !LINE.test(bare.replace(/straight (?=shots|balls|swings|club)/, '')) ? null : ft });
    }
    // the combine
    if (/\bcombine\b/.test(bare)) { m = /\b(\d{1,3})\b/.exec(bare); return m && +m[1] <= 100 ? { kind: 'combine', n: +m[1] } : null; }
    // rounds on the course
    if (/\b(handicap|index)\b/.test(bare)) { m = /\b(\d{1,2}(?:\.\d)?)\b/.exec(bare); return m ? { kind: 'hcp', n: +m[1], under: /\b(under|below|less than|lower than|break)\b/.test(bare) } : null; }
    if (/\b(3|0 3)[ -]?putt/.test(bare) && /\b(no|0|fewer|less|stop|avoid|without|cut|eliminate|quit)\b/.test(bare)) return { kind: 'three' };
    if (putting) {
      if (/\b2[ -]?putts? (?:a|per|every|each|on every) (?:hole|green)\b/.test(bare)) return { kind: 'putts', n: 36 };
      m = /\b(\d{2}) putts\b/.exec(bare);
      return m && +m[1] >= 18 && +m[1] <= 60 ? { kind: 'putts', n: /\b(under|below|fewer than|less than|break)\b/.test(bare) ? +m[1] - 1 : +m[1] } : null;
    }
    if ((m = /\b(break|shoot|score|card)\b[^\d]{0,24}(\d{2,3})(s)?\b(?! ?(?:%|percent|yds?|yards?|mph|balls|shots|swings|of|out))/.exec(bare)) && +m[2] >= 30 && +m[2] <= 160) {
      var under = /\b(under|below|break|less than|lower than)\b/.test(bare), holes = +m[2] < 62 || /\b(9 holes?|front 9|back 9|for 9)\b/.test(bare) ? 9 : 18;
      return { kind: 'score', n: m[3] ? +m[2] + 9 : under ? +m[2] - 1 : +m[2], holes: holes };
    }
    if ((m = /\b(fairways|greens)\b/.exec(bare))) {
      var pc = /\b(\d{1,3}) ?(?:%|percent)/.exec(bare), of = /\b(\d{1,2})\b/.exec(bare);
      return pc ? { kind: 'hits', what: m[1], pct: Math.min(100, +pc[1]) } : of && +of[1] <= 18 ? { kind: 'hits', what: m[1], n: +of[1] } : null;
    }
    if ((m = /\b(make|get|have|score|hit|first)\b[^.]*\b(birdie|par|eagle)s?\b/.exec(bare)) && !/\bpar (?:3|4|5)s?\b|\b(?:even|over|under|below|to) par\b/.test(bare)) {
      var k = /\b(\d{1,2})\b/.exec(bare);
      return { kind: 'made', what: m[2], n: k ? +k[1] : 1, round: /\bround\b/.test(bare) || (!!k && +k[1] > 1 && !/\b(year|season|month|total|summer|winter|spring|fall)\b/.test(bare)) };
    }
    // how often he practises
    if ((m = /\b(week|weekly|month|monthly)\b/.exec(bare))) {
      if (/\b(gym|stretch\w*|play|course|video|minutes?|hours?)\b/.test(bare) || THOUGHT.test(bare) || !/\b(range|practi[cs]\w*|sessions?|buckets?|balls|shots|swings|trips?|times?|days?|\d+ ?x)\b/.test(bare)) return null;
      var per = /^month/.test(m[1]) ? 'month' : 'week', balls = /\b(\d{2,4}) (?:range )?(?:balls|shots|swings)\b/.exec(bare);
      if (balls) return { kind: 'often', n: +balls[1], per: per, balls: true };
      m = /\b(\d{1,2}) ?(?:x|times?|days?|sessions?|trips?|visits?|buckets?|range sessions?)? ?(?:a|per|each|every) (?:week|month)\b/.exec(bare);
      return m || /\b(every|each|a|per) (week|month)\b|\b(weekly|monthly)\b/.test(bare) ? { kind: 'often', n: m ? +m[1] : 1, per: per } : null;
    }
    if (THOUGHT.test(bare)) return null;
    // a ball speed
    if ((m = /\b(\d{1,3}) ?mph\b/.exec(bare))) {
      if (+m[1] <= 20 && /\b(gain|add|more|extra|faster|increase|\+|up)/.test(bare)) return one({ kind: 'gain', key: 'ball_speed_mph', n: +m[1] });
      if (/\b(club|swing|head) ?(?:head )?speed\b/.test(t) && !/\bball speed\b/.test(t)) return null;  // the range's screen has only the ball's
      return +m[1] < 40 ? null : one({ kind: Array.isArray(clubs) && clubs.length === 1 && !/\b(a|an|1|time)\b/.test(bare) ? 'typical' : 'best', key: 'ball_speed_mph', n: +m[1] });
    }
    // so many in every so many, or a percentage
    var pct = null, share = /\b(\d{1,3}) ?(?:%|percent)/.exec(bare), few = /\b(\d{1,2}) ?(?:of|out of|\/|in) ?(?:every )?(\d{1,3})\b/.exec(bare);
    if (share) pct = +share[1]; else if (few && +few[2] >= 5 && +few[1] <= +few[2]) pct = 100 * few[1] / few[2];
    if (pct != null) return pct > 100 || pct <= 0 ? null : SOLID.test(bare) ? one({ kind: 'solid', pct: pct }) : LINE.test(bare) || within ? one({ kind: 'line', pct: pct, ft: ft }) : null;
    // yards more than now, or a distance to reach
    m = /(?:\+|\b(?:add|gain|pick up|increase\b[^.]*\bby|plus)) ?(?:another |an extra |extra |about |around |at least )?(\d{1,2}) ?(?:more |extra )?(?:yds?|yards?|y)\b/.exec(bare)
      || /\b(\d{1,2}) (?:more|extra|additional) (?:yds?|yards?)\b/.exec(bare) || /\b(\d{1,2}) ?(?:yds?|yards?) (?:farther|further|longer|more|extra)\b/.exec(bare);
    if (m && !within) return one({ kind: 'gain', key: 'carry_yds', n: +m[1] });
    if (/\bfrom \d/.test(bare)) return null;                         // "on the green from 100 yards" is how far away he is
    m = /\b(\d{2,3})[ -]?(?:yds?|yards?|y)\b/.exec(bare) || (clubs ? /\b(\d{2,3})\b(?! ?(?:balls|shots|swings|times|ft|feet|degrees|°|minutes|sec\w*))/.exec(bare) : null);
    if (m && !within && +m[1] >= 30 && +m[1] <= 400) {
      var total = Array.isArray(clubs) && clubs[0] === 'Driver' && !/\bcarry\b/.test(bare);
      var shot = !clubs || !Array.isArray(clubs) || /\b(a|an|1)\b(?! (?:average|typical))/.test(bare);
      return !shot && clubs.length > 1 ? null : one({ kind: shot ? 'best' : 'typical', key: total ? 'total_yds' : 'carry_yds', n: +m[1] });
    }
    // no number: a slice or a hook, better contact, straighter, or longer and faster
    if ((m = /\b(slic\w*|hook\w*)\b/.exec(bare))) return one({ kind: 'bend', side: m[1][0] === 's' ? 1 : -1 });
    if (!MORE.test(bare) || /\b(consistent|control|green)\b|\b(practi[cs]e|work|try|play|train|walk) (harder|faster|more|longer|better)\b/.test(bare)) return null;
    if (SOLID.test(bare)) return one({ kind: 'solid', pct: 90 });
    if (LINE.test(bare)) return one({ kind: 'line', pct: 80, ft: ft });
    var keys = (FAR.test(bare) ? ['carry_yds'] : []).concat(FAST.test(bare) ? ['ball_speed_mph'] : []);
    return keys.length ? one(Object.assign({ kind: 'far', keys: keys }, keys.length && /\b(club|swing|head) ?(?:head )?speed\b/.test(t) ? { swing: true } : {})) : null;
  }

  // ----- In words -----
  // "7 iron", "7 iron and 8 iron", "irons"; '' for any club. names: a club's name from its code.
  function clubWords(clubs, names) { return !clubs ? '' : Array.isArray(clubs) ? and(clubs.map(names)) : clubs; }
  var KEY = { carry_yds: ['carry', 'yds'], total_yds: ['distance with the roll', 'yds'], ball_speed_mph: ['ball speed', 'mph'] };
  // Where a short-game goal's balls are hit from: "3 to 6 ft", "5 ft".
  function spotsOf(m) { var s = m.spots; return s.length > 1 ? s[0] + ' to ' + s[s.length - 1] + ' ft' : s[0] + ' ft'; }
  var SHORT_LEAST = 10; // balls it takes to judge one: two tests, for a single spot
  // What a goal is measured by, to finish "The tracker checks this one: …".
  function what(m, names) {
    var w = clubWords(m.clubs, names), your = w ? ' with your ' + w : '', yds = isNum(m.ft) ? Math.round(m.ft / 3 * 10) / 10 + ' yds' : '';
    switch (m.kind) {
      case 'run': return 'your longest run of solid full swings' + (m.ft ? ' within ' + yds + ' of the line' : '') + your + ', from the day you set it';
      case 'solid': return 'how many of your full swings' + your + ' were solid on your last range day (goal ' + whole(m.pct) + '%)';
      case 'line': return 'how many of your solid shots' + your + ' finished within ' + yds + ' of the line on your last range day (goal ' + whole(m.pct) + '%)';
      case 'bend': return 'how many of your solid shots' + your + ' bent ' + (m.side > 0 ? 'right' : 'left') + ' by more than 1 yd in every 20 on your last range day (goal 1 in 10, or fewer)';
      case 'typical': return 'your ' + w + '’s typical ' + KEY[m.key][0] + ', the middle of your solid shots over its last 3 sessions';
      case 'best': return (m.key === 'ball_speed_mph' ? 'your fastest ball' : 'your longest solid shot') + (m.key === 'total_yds' ? ', roll and all,' : '') + your + ' from the day you set it';
      case 'gain': return 'your typical ' + KEY[m.key][0] + your + ' against what it was when you set it';
      case 'far': return 'whether your ' + and(m.keys.map(function (k) { return KEY[k][0]; })) + your + (m.keys.length > 1 ? ' have' : ' has') + ' been going up, over all your range days' + (m.swing ? ' (the range’s screen doesn’t show club speed, and ball speed goes up with it)' : '');
      case 'often': return m.balls ? 'the balls you’ve hit this ' + m.per : 'your range days this ' + m.per + (m.run || m.n === 1 ? ', and how many ' + m.per + 's in a row' : '');
      case 'combine': return 'your best combine score from the day you set it';
      case 'short': return 'how many of your ' + (m.test === 'chip' ? 'chips stopped within 5 ft in your last chipping test' : 'putts from ' + spotsOf(m) + ' dropped in your last ' + (m.spots.length > 1 ? 'putting test' : '2 putting tests')) + ' (goal ' + whole(m.pct) + '%)';
      case 'score': return 'your best ' + m.holes + '-hole score on the Rounds tab, from the day you set it';
      case 'hcp': return 'your handicap index on the Rounds tab';
      case 'putts': return 'your fewest putts in an 18-hole round on the Rounds tab, from the day you set it';
      case 'three': return 'the three-putts in your last round on the Rounds tab';
      case 'hits': return 'your best round for ' + m.what + ' on the Rounds tab, from the day you set it';
      default: return 'the ' + m.what + 's on your cards on the Rounds tab, from the day you set it';
    }
  }

  // ----- Measuring -----
  // me, what the page knows about him: { sessions, tests (his short-game ones), names(club), rounds()
  // (finished ones), hcp() (his handicap index, or null), today }.
  function shotsOf(s) { return C.sessionShots(s); }
  function withShots(me) { return me.sessions.filter(function (s) { return shotsOf(s).length; }).sort(C.compareSessions); }
  // His longest run in these sessions, by the best run's rules (C.bestRun), for a goal's clubs and
  // width of line. → { n, session } or null
  function runOf(sessions, m) {
    var best = null;
    sessions.forEach(function (s) {
      var mis = C.sessionMishits([s]), run = 0;
      C.inTimeOrder(C.fullSwings(shotsOf(s))).forEach(function (x) {
        if (!hasClub(m.clubs, x.club) || (m.ft != null && !isNum(x.offline_ft))) return;
        run = !mis.has(x) && (m.ft == null || Math.abs(x.offline_ft) <= m.ft) ? run + 1 : 0;
        if (run && (!best || run > best.n)) best = { n: run, session: s };
      });
    });
    return best;
  }
  // A day's share of solid swings, on-line shots or bent ones: { n, of } or null with too few to judge.
  var ENOUGH = 20, ENOUGH_CLUB = 5;
  function rateOf(s, m) {
    var mis = C.sessionMishits([s]), full = C.fullSwings(shotsOf(s)).filter(function (x) { return hasClub(m.clubs, x.club); });
    if (m.kind === 'solid') full = full.filter(function (x) { return C.judgeable(x); });
    var list = m.kind === 'solid' ? full : full.filter(function (x) { return !mis.has(x) && isNum(m.kind === 'line' ? x.offline_ft : FL.curveOf(x)) && (m.kind === 'line' || x.carry_yds > 0); });
    if (list.length < (m.clubs ? ENOUGH_CLUB : ENOUGH)) return null;
    return { of: list.length, n: list.filter(function (x) {
      return m.kind === 'solid' ? !mis.has(x) : m.kind === 'line' ? Math.abs(x.offline_ft) <= m.ft : m.side * FL.curveOf(x) / 3 > 0.05 * x.carry_yds;
    }).length };
  }
  // A club's solid shots over the last 3 of these sessions (oldest first) that have any: the ones
  // Practice's typical carry comes from.
  function pooled(sessions, club, key) {
    var had = [];
    for (var i = sessions.length - 1; i >= 0 && had.length < 3; i--) {
      var e = C.clubData([sessions[i]])[club];
      if (e && nums(e.solid, key).length) had.push(sessions[i]);
    }
    return had.length ? nums(C.clubData(had)[club].solid, key) : [];
  }
  function typicalOf(sessions, club, key) { var v = pooled(sessions, club, key || 'carry_yds'); return v.length ? whole(C.median(v)) : null; }
  // The longest (or fastest) solid shot: { v, club, session } or null.
  function topOf(sessions, m) {
    var best = null;
    sessions.forEach(function (s) {
      var e = C.clubData([s]);
      Object.keys(e).forEach(function (c) {
        if (hasClub(m.clubs, c)) e[c].solid.forEach(function (x) { if (isNum(x[m.key]) && (!best || x[m.key] > best.v)) best = { v: x[m.key], club: c, session: s }; });
      });
    });
    return best;
  }

  // How a goal is going: { line (in words; one that's reached follows "Reached:"), frac (0 to 1, or null when there's no bar to show),
  // state: 'done' (he's there), 'up' (going the right way), '' or 'wait' (nothing to go by yet),
  // go (where the page shows it: { tab, session, club, metric, at: 'log', 'all' (every club's
  // trend), 'combine' or 'short' (a short-game test, by test) }) }.
  function check(goal, m, me) {
    var all = withShots(me), since = goal.added || '', fresh = all.filter(function (s) { return (s.date || '') >= since; }), before = all.filter(function (s) { return (s.date || '') < since; });
    var your = m.clubs ? ' with your ' + clubWords(m.clubs, me.names) : '';
    function out(line, state, frac, go) { return { line: line, state: state || '', frac: frac == null ? null : clamp(frac, 0, 1), go: go || null }; }
    function wait(line, go) { return out(line, 'wait', null, go); }
    var none = since ? 'No range day since you set it' : 'No range shots yet';
    if (m.kind === 'run') {
      var run = runOf(fresh, m), was = run ? null : runOf(before, m);
      if (!run) return wait(fresh.length ? 'None yet' + your : was ? none + '. Your best before that: ' + was.n + ', ' + short(was.session.date) : none, was ? { tab: 'stats', session: was.session.id } : null);
      return out(run.n >= m.n ? run.n + ' in a row on ' + short(run.session.date) : 'Best so far: ' + run.n + ' in a row, ' + short(run.session.date), run.n >= m.n ? 'done' : '', run.n / m.n, { tab: 'stats', session: run.session.id });
    }
    if (m.kind === 'solid' || m.kind === 'line' || m.kind === 'bend') {
      var day = null, r = null;
      for (var i = all.length - 1; i >= 0 && !r; i--) { r = rateOf(all[i], m); day = all[i]; }
      if (!r) return wait('Not enough shots' + your + ' in one range day yet');
      var pct = 100 * r.n / r.of, when = short(day.date), go = { tab: 'stats', session: day.id, club: Array.isArray(m.clubs) ? m.clubs[0] : null };
      var there = m.kind === 'bend' ? pct <= 10 : Math.round(pct) >= Math.round(m.pct), late = (day.date || '') >= since;
      var text = m.kind === 'bend' ? r.n + ' of ' + r.of + ' bent ' + (m.side > 0 ? 'right' : 'left') + ' on ' + when : whole(pct) + '% ' + (m.kind === 'solid' ? 'solid' : 'on line') + ' on ' + when + ' (' + r.n + ' of ' + r.of + ')';
      return out(text + (there && !late ? ', before you set it. Once more and it’s done' : ''), there && late ? 'done' : '', m.kind === 'bend' || (there && !late) ? null : pct / m.pct, go);
    }
    if (m.kind === 'typical') {
      var club = m.clubs[0], v = pooled(all, club, m.key), unit = KEY[m.key][1], prog = { tab: 'progress', club: club, metric: m.key };
      if (v.length < 3) return wait('Not enough ' + me.names(club) + ' shots yet' + (v.length ? ' (' + v.length + ')' : ''));
      var now = whole(C.median(v)), its = me.names(club) + (m.key === 'ball_speed_mph' ? ' ball speed' : ''), roll = m.key === 'total_yds' ? ', with the roll' : '';
      return out(now >= m.n ? 'your typical ' + its + ' is ' + now + ' ' + unit + roll : 'Typical ' + its + ': ' + now + ' of ' + m.n + ' ' + unit + roll, now >= m.n ? 'done' : '', now / m.n, prog);
    }
    function topCheck(q) {
      var top = topOf(fresh, q), old = top ? null : topOf(before, q), u = KEY[q.key][1], word = q.key === 'ball_speed_mph' ? 'Fastest' : 'Longest';
      var at = function (b) { return b && { tab: 'progress', club: b.club, metric: q.key }; };
      if (!top) return wait(fresh.length ? 'None yet' + your : old ? none + '. ' + word + ' before that: ' + whole(old.v) + ' ' + u + ', ' + short(old.session.date) : none, at(old));
      var hit = whole(top.v) >= q.n, with1 = q.clubs && Array.isArray(q.clubs) && q.clubs.length === 1 ? '' : ' with your ' + me.names(top.club);
      return out(hit ? whole(top.v) + ' ' + u + with1 + ' on ' + short(top.session.date) : word + ' so far: ' + whole(top.v) + ' of ' + q.n + ' ' + u + with1 + ', ' + short(top.session.date), hit ? 'done' : '', top.v / q.n, at(top));
    }
    if (m.kind === 'best') return topCheck(m);
    if (m.kind === 'gain') return gainCheck();
    function gainCheck() {
      // each club against itself: what it did over its last 3 sessions before the goal, and since
      var first = since ? before : all.slice(0, 1), later = since ? fresh : all.slice(1), u = KEY[m.key][1], diffs = [], starts = [];
      C.sortClubs(Object.keys(C.clubData(all))).forEach(function (c) {
        if (!hasClub(m.clubs, c)) return;
        var a = pooled(first, c, m.key), b = pooled(later, c, m.key);
        if (a.length < 3) return;
        starts.push({ c: c, v: whole(C.median(a)) });
        if (b.length >= 3) diffs.push({ c: c, d: C.median(b) - C.median(a) });
      });
      var g = { tab: 'progress', club: (diffs[0] || starts[0] || {}).c, metric: m.key };
      if (!starts.length) return wait('Not enough shots' + your + ' from before you set it');
      if (!diffs.length) return wait(starts.length === 1 ? 'Starts from ' + starts[0].v + ' ' + u + your + '. Nothing hit since yet' : none, g);
      var d = whole(diffs.reduce(function (s, x) { return s + x.d; }, 0) / diffs.length), by = diffs.length > 1 ? ' on average over ' + diffs.length + ' clubs' : your || ' with your ' + me.names(diffs[0].c);
      return out((d > 0 ? '+' + d + ' of ' + m.n + ' ' + u + by : (d ? 'Down ' + yd(-d, u) : 'No change') + by) + ' since ' + short(since || first[0].date), d >= m.n ? 'done' : d > 0 ? 'up' : '', d / m.n, g);
    }
    if (m.kind === 'far') return farCheck();
    function farCheck() {
      var clubs = C.sortClubs(Object.keys(C.clubData(all)).filter(function (c) { return hasClub(m.clubs, c); })), from = null, parts = [], any = { up: 0, down: 0 }, first = null;
      m.keys.forEach(function (key) {
        var up = [], down = [], flat = 0;
        clubs.forEach(function (c) {
          var T = C.trendOver(C.progressFor(all, c, null).rows, key, {});
          if (!T.line) return;
          if (from == null || T.line.d0 < from) { from = T.line.d0; }
          if (T.dir === 'better') up.push({ c: c, d: T.change }); else if (T.dir === 'worse') down.push({ c: c, d: T.change }); else flat++;
        });
        if (!up.length && !down.length && !flat) return;
        any.up += up.length; any.down += down.length;
        first = first || (up[0] || down[0] || {}).c;
        var say = function (list, w) { return list.length ? w + ' with your ' + and(list.map(function (o) { return me.names(o.c) + (list.length < 3 ? ' (' + (o.d > 0 ? '+' : '−') + yd(whole(Math.abs(o.d)), KEY[key][1]) + ')' : ''); })) : ''; };
        var said = [say(up, 'up'), say(down, 'down')].filter(Boolean), n = flat;
        if (n) said.push('flat with ' + (said.length ? (n === 1 ? '1 other club' : n + ' others') : parts.length ? (n === 1 ? 'that one' : n === 2 ? 'both' : 'all ' + n) : n === 1 ? 'your one regular club' : n === 2 ? 'both your regular clubs' : 'all ' + n + ' of your regular clubs'));
        parts.push({ key: key, text: said.join(', ') });
      });
      if (!parts.length) return wait('Shows after two range days with the same club, 5 shots or more each');
      var iso = new Date(from * 864e5).toISOString().slice(0, 10), same = parts.length === 2 && !any.up && !any.down;
      var line = same ? cap(KEY[parts[0].key][0]) + ' and ' + KEY[parts[1].key][0] + ': ' + parts[0].text : parts.map(function (p) { return cap(KEY[p.key][0]) + ': ' + p.text; }).join('. ');
      return out(line + ', since ' + short(iso), any.up && !any.down ? 'up' : '', null, { tab: 'progress', club: first || (clubs.length > 1 ? null : clubs[0]), metric: m.keys[0], at: clubs.length > 1 ? 'all' : '' });
    }
    if (m.kind === 'often') return oftenCheck();
    function oftenCheck() {
      var days = all.filter(function (s) { return !C.dateApprox(s) && C.dayOf(s.date) != null; }), today = C.dayOf(me.today), go = { tab: 'progress', at: 'log' };
      var at = m.per === 'week' ? function (d) { return Math.floor((d + 3) / 7); } : function (d) { var x = new Date(d * 864e5); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
      var by = {};
      days.forEach(function (s) { var w = at(C.dayOf(s.date)); by[w] = (by[w] || 0) + (m.balls ? shotsOf(s).length : 1); });
      var w0 = at(today), n = by[w0] || 0, met = n >= m.n, run = 0;
      for (var w = met ? w0 : w0 - 1; (by[w] || 0) >= m.n; w--) run++;
      var row = run > 1 ? run + ' ' + m.per + 's in a row' : '';
      if (m.run) return out(run >= m.run ? row : run + ' of ' + m.run + ' ' + m.per + 's in a row' + (met ? '' : ', none yet this ' + m.per), run >= m.run ? 'done' : '', run / m.run, go);
      var many = m.balls ? n + ' of ' + m.n + ' balls' : m.n === 1 ? (met ? '' : 'Not yet') : n + ' of ' + m.n;
      return out((met ? 'Done this ' + m.per + (many ? ': ' + many : '') : many + ' this ' + m.per) + (row ? ', ' + row : ''), met ? 'up' : '', n / m.n, go);
    }
    if (m.kind === 'combine') {
      var list = C.combines(all), mine = list.filter(function (c) { return (c.session.date || '') >= since; }), top = mine.reduce(function (a, c) { return !a || c.score > a.score ? c : a; }, null), last = list[list.length - 1], cg = { tab: 'tips', at: 'combine' };
      if (!top) return wait(last ? 'None since you set it. Last one: ' + last.score + ', ' + short(last.session.date) : 'No combine yet: it’s at the end of your range plan', cg);
      return out(top.score >= m.n ? top.score + ' on ' + short(top.session.date) : 'Best so far: ' + top.score + ' of ' + m.n + ', ' + short(top.session.date), top.score >= m.n ? 'done' : '', top.score / m.n, cg);
    }
    if (m.kind === 'short') return shortCheck();
    function shortCheck() {
      var tests = me.tests || [], L = SG.latest(tests.filter(function (x) { return x.date >= since; }), m.test, m.spots, SHORT_LEAST), old = L ? null : SG.latest(tests, m.test, m.spots, SHORT_LEAST), sg = { tab: 'tips', at: 'short', test: m.test };
      var did = function (l) { return l.made + ' of ' + l.of + (m.test === 'chip' ? ' within 5 ft' : ' from ' + spotsOf(m)); }, name = SG.testOf(m.test).name.toLowerCase();
      if (!L) return wait(old ? 'No ' + name + ' since you set it. Before that: ' + did(old) + ', ' + short(old.tests[0].date) : 'No ' + name + ' yet: it’s under Practice, Short game', sg);
      if (L.of < SHORT_LEAST) return wait(did(L) + ' on ' + short(L.tests[0].date) + '. One more test makes it ' + SHORT_LEAST + ' balls', sg);
      var there = L.pct >= m.pct - 1e-9, last = L.tests.length > 1 ? 'your last ' + L.tests.length + ' tests' : short(L.tests[0].date);
      return out(there ? did(L) + (L.tests.length > 1 ? ', ' + last : ' on ' + last) : (L.tests.length > 1 ? cap(last) : 'Last test, ' + last) + ': ' + did(L), there ? 'done' : '', L.pct / m.pct, sg);
    }
    return roundCheck();
    // the ones on the course, from the Rounds tab's finished rounds
    function roundCheck() {
      var go = { tab: 'rounds' };
      if (m.kind === 'hcp') {
        var h = me.hcp();
        return isNum(h) ? out(((m.under ? h < m.n : h <= m.n) ? 'your' : 'Your') + ' index is ' + h.toFixed(1), (m.under ? h < m.n : h <= m.n) ? 'done' : '', null, go) : wait('No index yet: it takes 54 holes with the tees’ rating and slope', go);
      }
      var rounds = me.rounds().filter(function (r) { return (r.date || '') >= since; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).map(function (r) { return { r: r, S: BK.stats([r]), h: BK.hcpHoles(r) }; }).filter(function (x) { return x.S.holes; });
      var place = function (x) { return (x.r.name ? ' at ' + x.r.name : '') + ', ' + short(x.r.date); };
      var least = function (list, f) { return list.reduce(function (a, x) { return !a || f(x) < f(a) ? x : a; }, null); };
      if (m.kind === 'score' && m.holes === 9) {
        // every nine he's finished, on its own or as half of a round
        var nines = [];
        rounds.forEach(function (x) { [1, 10].forEach(function (lo) { var c = x.r.cards.filter(function (y) { return y.n >= lo && y.n < lo + 9; }), S = c.length === 9 ? BK.stats([{ cards: c }]) : null; if (S && S.holes === 9) nines.push({ r: x.r, v: S.score }); }); });
        var n9 = least(nines, function (x) { return x.v; });
        return n9 ? out((n9.v <= m.n ? '' : 'Best so far: ') + n9.v + place(n9), n9.v <= m.n ? 'done' : '', null, go) : wait('No 9 holes on the Rounds tab' + (since ? ' since you set it' : ' yet'), go);
      }
      var full = rounds.filter(function (x) { return x.h && x.h.holes === 18; }), missing = 'No 18-hole round on the Rounds tab' + (since ? ' since you set it' : ' yet');
      if (m.kind === 'score' || m.kind === 'putts') {
        var f = function (x) { return m.kind === 'score' ? x.S.score : x.S.putts; }, b = least(full, f);
        return b ? out((f(b) <= m.n ? '' : m.kind === 'score' ? 'Best so far: ' : 'Fewest so far: ') + f(b) + (m.kind === 'putts' ? ' putts' : '') + place(b), f(b) <= m.n ? 'done' : '', null, go) : wait(missing, go);
      }
      if (m.kind === 'three') {
        var x3 = full[full.length - 1];
        return x3 ? out((x3.S.threePutts || 'no') + ' three-putt' + (x3.S.threePutts === 1 ? '' : 's') + place(x3), x3.S.threePutts ? '' : 'done', null, go) : wait(missing, go);
      }
      if (m.kind === 'hits') {
        var share = function (x) { var y = x.S[m.what]; return m.pct ? 100 * y.hit / Math.max(1, y.of) : y.hit; }, want = m.pct || m.n, t = full.reduce(function (a, x) { return !a || share(x) > share(a) ? x : a; }, null);
        return t ? out((share(t) >= want ? '' : 'Best so far: ') + t.S[m.what].hit + ' of ' + t.S[m.what].of + ' ' + m.what + place(t), share(t) >= want ? 'done' : '', share(t) / want, go) : wait(missing, go);
      }
      var count = function (x) { return x.S.kinds[m.what] + (m.what === 'par' ? x.S.kinds.birdie + x.S.kinds.eagle : m.what === 'birdie' ? x.S.kinds.eagle : 0); };
      if (!rounds.length) return wait('No round on the Rounds tab' + (since ? ' since you set it' : ' yet'), go);
      if (m.round) { var most = rounds.reduce(function (a, x) { return !a || count(x) > count(a) ? x : a; }, null); return out('Most in a round: ' + count(most) + place(most), count(most) >= m.n ? 'done' : '', count(most) / m.n, go); }
      var got = rounds.reduce(function (s, x) { return s + count(x); }, 0), when1 = rounds.filter(function (x) { return count(x); })[0];
      return got ? out(got + ' so far, the first' + place(when1), got >= m.n ? 'done' : '', got / m.n, go) : out('None yet, in ' + C.plural(rounds.length, 'round'), '', 0, go);
    }
  }

  // Whether this session is the one he reached a goal in: he was there once it was hit, and hadn't been
  // since he set it. (A goal keeps its day once he's ticked it off.)
  function reachedIn(goal, m, me, id) {
    var all = withShots(me), at = all.map(function (s) { return s.id; }).indexOf(id);
    if (!m || at < 0 || (all[at].date || '') < (goal.added || '')) return false;
    // as it stood after the first n of his sessions
    var there = function (n) { return check(goal, m, Object.assign({}, me, { sessions: all.slice(0, n), today: n ? all[n - 1].date : me.today })).state === 'done'; };
    if (!there(at + 1)) return false;
    for (var n = at; n >= 0; n--) { if (there(n)) return false; if (n && (all[n - 1].date || '') < (goal.added || '')) break; }
    return true;
  }

  // ----- Goals to pick from -----
  // A few he could set next, each one read() understands, a step on from where he is now. goals:
  // the ones he has open, so the same kind isn't offered twice.
  function ideas(me, goals) {
    var had = {}, all = withShots(me), out = [], last3 = all.slice(-3);
    (goals || []).forEach(function (g) { var m = g.done ? null : read(g.text); if (m) had[m.kind] = true; });
    if (!all.length) return ['Go to the range every week'];
    var run = runOf(all, { ft: C.GOALS.lineFt }), next = [5, 10, 15, 20, 25, 30, 40, 50].filter(function (n) { return !run || n > run.n; })[0];
    if (!had.run && next) out.push('Hit ' + next + ' solid, on-line shots in a row');
    // the club he's hit most lately, a step past what it usually does
    var n = {}, e = C.clubData(last3);
    Object.keys(e).forEach(function (c) { if (!C.WEDGES.test(c) && c !== 'Driver' && nums(e[c].solid, 'carry_yds').length >= 3) n[c] = e[c].solid.length; });
    var c1 = Object.keys(n).sort(function (a, b) { return n[b] - n[a] || C.clubRank(a) - C.clubRank(b); })[0];
    if (!had.typical && !had.far && !had.gain && c1) out.push('Carry my ' + me.names(c1) + ' ' + 5 * Math.ceil((typicalOf(all, c1) + 4) / 5) + ' yds');
    var lineM = { kind: 'line', ft: C.GOALS.lineFt }, solidM = { kind: 'solid' }, day = all[all.length - 1], L = rateOf(day, lineM), S = rateOf(day, solidM);
    if (!had.line && L && L.n / L.of < 0.87) out.push('Finish ' + Math.ceil(10 * L.n / L.of + 0.3) + ' of 10 within 10 yds of the line');
    else if (!had.solid && S && S.n / S.of < 0.9) out.push('90% solid contact');
    var rounds = me.rounds().filter(function (r) { var h = BK.hcpHoles(r); return h && h.holes === 18; }), low = rounds.length ? Math.min.apply(null, rounds.map(function (r) { return BK.stats([r]).score; })) : null;
    if (!had.score && low) out.push('Break ' + (low > 100 ? 10 * Math.ceil(low / 10 - 1) : 5 * Math.ceil(low / 5 - 1)));
    var cs = C.combines(all), top = cs.length ? Math.max.apply(null, cs.map(function (c) { return c.score; })) : null;
    if (!had.combine && top != null && top < 95) out.push('Score ' + 5 * Math.floor(top / 5 + 1) + ' on the combine');
    // the next golfer up from his last putting test, or his chipping one
    if (!had.short && SG) SG.KINDS.some(function (k) {
      var t = (me.tests || []).filter(function (x) { return x.test === k; }).pop(), b = t && SG.score(t).bands[0], to = b && SG.next(b.band, b);
      if (to) out.push(k === 'chip' ? 'Get ' + to.need + ' of ' + b.of + ' chips within 5 ft' : 'Hole ' + to.need + ' of ' + b.of + ' putts from ' + b.band.name);
      return !!to;
    });
    if (!had.often) out.push('Go to the range every week');
    return out.slice(0, 4);
  }

  // ----- Personal bests -----
  // A record needs something to beat: a club with 5 solid shots before that day, and days of 40 full
  // swings or more for the shares.
  var BEST_SHOTS = 5, BEST_DAY = 40;
  function recorded(s) { return shotsOf(s).length || C.hasSummary(s); }
  function dayShare(s, kind) { var r = rateOf(s, { kind: kind, ft: C.GOALS.lineFt }); return r && r.of >= BEST_DAY ? { v: 100 * r.n / r.of, n: r.n, of: r.of, session: s } : null; }
  // His records over these sessions: { clubs: { club: { carry, speed (each { v, session }), n } },
  // run, line, solid, combine } (each { v, session, … } or null). A session that kept only ranges
  // (Dad's August one) counts by the top of each.
  function bests(sessions) {
    var out = { clubs: {}, run: null, line: null, solid: null, combine: null };
    (sessions || []).filter(recorded).sort(C.compareSessions).forEach(function (s) {
      var e = C.clubData([s]), run = C.bestRun([s]);
      Object.keys(e).forEach(function (c) {
        var b = out.clubs[c] || (out.clubs[c] = { carry: null, speed: null, n: 0 });
        b.n += nums(e[c].solid, 'carry_yds').length;
        [['carry', 'carry_yds'], ['speed', 'ball_speed_mph']].forEach(function (k) {
          var range = e[c].ranges[k[1]];
          nums(e[c].solid, k[1]).concat(range && isNum(range.max) ? [range.max] : []).forEach(function (v) { if (!b[k[0]] || whole(v) > whole(b[k[0]].v)) b[k[0]] = { v: v, session: s }; });
        });
      });
      if (run && (!out.run || run.n > out.run.v)) out.run = { v: run.n, session: s };
      ['line', 'solid'].forEach(function (k) { var d = dayShare(s, k); if (d && (!out[k] || Math.round(d.v) > Math.round(out[k].v))) out[k] = d; });
    });
    C.combines(sessions || []).forEach(function (c) { if (!out.combine || c.score > out.combine.v) out.combine = { v: c.score, session: c.session }; });
    return out;
  }
  // The records a session set, against every session before it, the ones that say most first:
  // [{ kind: 'run' | 'combine' | 'line' | 'solid' | 'club', … }]; a club's has carry and speed, each
  // { v, was, on (the day of the old one) }.
  function newBests(sessions, id) {
    var order = (sessions || []).filter(recorded).sort(C.compareSessions), at = -1;
    order.forEach(function (s, i) { if (s.id === id) at = i; });
    if (at < 1) return [];
    var old = bests(order.slice(0, at)), now = bests([order[at]]), out = [];
    var beat = function (a, b) { return a && b && whole(a.v) > whole(b.v) ? { v: whole(a.v), was: whole(b.v), on: b.session.date } : null; };
    ['run', 'combine', 'line', 'solid'].forEach(function (k) { var b = beat(now[k], old[k]); if (b) out.push(Object.assign({ kind: k, n: now[k].n, of: now[k].of }, b)); });
    C.sortClubs(Object.keys(now.clubs)).map(function (c) {
      var o = old.clubs[c];
      if (!o || o.n < BEST_SHOTS) return null;
      var carry = beat(now.clubs[c].carry, o.carry), speed = beat(now.clubs[c].speed, o.speed);
      return carry || speed ? { kind: 'club', club: c, carry: carry, speed: speed } : null;
    }).filter(Boolean).sort(function (a, b) { return (b.carry ? 1 : 0) - (a.carry ? 1 : 0); }).forEach(function (b) { out.push(b); });
    return out;
  }
  // One of them in words: { head: 'Pitching wedge', text: '103 yds, your longest, and 83 mph, your
  // fastest ball', was: 'Was 102 yds and 81 mph, Nov 12' }
  function bestWords(b, names) {
    if (b.kind !== 'club') {
      var w = { run: [b.v + ' in a row', 'solid and on line, your longest run'], combine: [b.v + ' on the combine', 'your best score'],
        line: [b.v + '% on line', 'your straightest day (' + b.n + ' of ' + b.of + ')'], solid: [b.v + '% solid', 'your best day for contact (' + b.n + ' of ' + b.of + ')'] }[b.kind];
      return { head: w[0], text: w[1], was: 'Was ' + b.was + (b.kind === 'line' || b.kind === 'solid' ? '%' : '') + ', ' + short(b.on) };
    }
    var c = b.carry, s = b.speed, both = c && s, same = both && c.on === s.on;
    return { head: cap(names(b.club)), text: [c ? c.v + ' yds, your longest' : '', s ? s.v + ' mph, your fastest ball' : ''].filter(Boolean).join(', and '),
      was: 'Was ' + (c ? c.was + ' yds' + (same ? '' : ', ' + short(c.on)) : '') + (both ? (same ? ' and ' : ', and ') : '') + (s ? s.was + ' mph, ' + short(s.on) : '') };
  }

  return { read: read, what: what, check: check, reachedIn: reachedIn, ideas: ideas, hasClub: hasClub, typicalOf: typicalOf, bests: bests, newBests: newBests, bestWords: bestWords, BEST_SHOTS: BEST_SHOTS, BEST_DAY: BEST_DAY };
});
