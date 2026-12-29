// GolfShape: the shape of a club's shots (Stats' "Shot shape" card). A ball finishes off line
// for two reasons: the line it starts on, and how it curves in the air. This splits every solid
// shot into the two and says, in plain words, what a club usually does and which of the two
// costs the most. Needs js/flight.js (the start line), js/game.js (when a shot counts as
// starting or curving to one side, and golf's names for it) and js/core.js. No DOM, so the node
// tests load it too.
//
// Everything is in yards, + right and − left of the target line:
//   start   where the ball would have finished with no curve at all
//   curve   how far the curve moved it from there
//   finish  where it finished: the screen's offline, so start + curve = finish for every shot
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./flight.js'), require('./game.js'), require('./core.js'));
  else root.GolfShape = factory(root.GolfFlight, root.GolfGame, root.GolfCore);
})(typeof self !== 'undefined' ? self : this, function (FL, GM, C) {
  'use strict';

  var RAD = Math.PI / 180;
  var SHOWN = 3;      // solid shots a club needs to be shown at all
  var PATTERN = 5;    // ...and to count toward the pattern through the bag
  var CAUSE = 10;     // ...and to say which of the two costs it more (with fewer, it's mostly luck)
  var LEAD = 0.6;     // one of them "mostly" does it from this share of the miss
  var KEEP = 0.8;     // a shape worth keeping: this share within 10 yds of the line (the page's goal)
  var OFF = 5;        // yds off line on average before the bag's summary names a club
  // A club goes "both ways" when more than half its shots leave the middle, and the smaller side is
  // at least this share of them all, this share of the bigger side and two shots: its average
  // then says little.
  var BOTH = { part: 0.2, even: 0.45, least: 2 };

  // One shot split in two, or null when it hasn't the numbers: a carry, an offline, and a curve or the
  // direction it started in (GolfFlight.curveOf).
  // deg: the start line in degrees; bend: the curve at the carry; side: GolfGame.shapeSides'.
  function split(shot) {
    if (!shot || !C.isNum(shot.carry_yds) || shot.carry_yds <= 1 || !C.isNum(FL.curveOf(shot)) || !C.isNum(shot.offline_ft)) return null;
    var t = FL.trajectory(shot, { kind: C.clubKind(shot.club), club: shot.club });
    if (!t) return null;
    var deg = Math.atan(t.start) / RAD, finish = shot.offline_ft / 3;
    return { shot: shot, deg: deg, start: t.straight, curve: finish - t.straight, finish: finish,
      bend: t.curveY, carry: t.carry, total: t.total, side: GM.shapeSides(deg, t.curveY, t.carry) };
  }

  // Whether any of a club's curves were worked out from the direction the ball started in, not measured.
  function workedOut(p) { return p.rows.some(function (r) { return !C.isNum(r.shot.curve_ft); }); }

  // Which way a club goes, from how many of its shots went each way and what the average did:
  // 'left', 'right', 'both', or `mid` when it does neither.
  function sideOf(count, avg, n, mid) {
    var lo = Math.min(count.left, count.right), hi = Math.max(count.left, count.right);
    if (lo >= BOTH.least && (lo + hi) * 2 > n && lo >= BOTH.part * n && lo >= BOTH.even * hi) return 'both';
    return avg < 0 ? 'left' : avg > 0 ? 'right' : mid;
  }

  // A club's usual shape, from its solid shots (C.clubData's `solid`: mis-hits, outliers and easy
  // swings are already out), or null when none has the numbers. share: how much of the miss is
  // the start line's (0 to 1), the rest being the curve's; see below. null with under CAUSE shots.
  function ofClub(club, solid) {
    var rows = (solid || []).map(split).filter(Boolean), n = rows.length;
    if (!n) return null;
    function mean(k) { return rows.reduce(function (t, r) { return t + r[k]; }, 0) / n; }
    function count(k, v) { return rows.filter(function (r) { return r.side[k] === v; }).length; }
    var p = { club: club, rows: rows, n: n, of: solid.length, start: mean('start'), curve: mean('curve'), finish: mean('finish'),
      deg: mean('deg'), bend: mean('bend'), carry: mean('carry'), total: mean('total') };
    p.starts = { left: count('start', -1), mid: count('start', 0), right: count('start', 1) };
    p.curves = { left: count('curve', -1), mid: count('curve', 0), right: count('curve', 1) };
    var w = GM.shapeSides(p.deg, p.bend, p.carry);
    p.big = w.big;
    p.side = { start: sideOf(p.starts, w.start, n, 'line'), curve: sideOf(p.curves, w.curve, n, 'straight') };
    p.onLine = rows.filter(function (r) { return Math.abs(r.finish) <= C.GOALS.lineFt / 3; }).length;
    // Each shot's miss, squared, is start × finish + curve × finish, so the two shares add up to
    // the whole. Squaring lets the big misses count for more, and covers an average off line and
    // a spread both ways alike.
    var all = rows.reduce(function (t, r) { return t + r.finish * r.finish; }, 0);
    var from = rows.reduce(function (t, r) { return t + r.start * r.finish; }, 0);
    p.share = n >= CAUSE && all > 0 ? Math.max(0, Math.min(1, from / all)) : null;
    p.cause = p.share == null ? null : p.share >= LEAD ? 'start' : p.share <= 1 - LEAD ? 'curve' : 'even';
    p.keep = n >= PATTERN && p.onLine >= KEEP * n;
    return p;
  }

  // The averages in whole yards that add up. The finish is rounded as the rest of the page rounds
  // it; then the start or the curve is, whichever leaves the smaller error, and the other is what's
  // left.
  function yards(p) {
    var F = C.roundHalfEven(p.finish, 0) || 0, a = C.roundHalfEven(p.start, 0) || 0, b = C.roundHalfEven(p.curve, 0) || 0;
    var errA = Math.max(Math.abs(a - p.start), Math.abs(F - a - p.curve)), errB = Math.max(Math.abs(b - p.curve), Math.abs(F - b - p.start));
    return errA <= errB + 1e-9 ? { start: a, curve: (F - a) || 0, finish: F } : { start: (F - b) || 0, curve: b, finish: F };
  }

  // ---------------------------------------------------------------------------
  // In words
  // ---------------------------------------------------------------------------
  function yd(n) { n = Math.abs(n); return n + (n === 1 ? ' yd' : ' yds'); }
  function way(n) { return n < 0 ? 'left' : 'right'; }

  // "Starts right, curves left"
  var STARTS = { left: 'Starts left', right: 'Starts right', line: 'Starts near the line', both: 'Starts both ways' };
  var CURVES = { left: 'curves left', right: 'curves right', straight: 'flies nearly straight', both: 'curves both ways' };
  function title(p) {
    if (p.side.start === 'both' && p.side.curve === 'both') return 'Starts and curves both ways';
    return STARTS[p.side.start] + ', ' + CURVES[p.side.curve];
  }

  // Golf's name for it ("Push-draw") for a right-hander (h 1) or a left-hander (−1); '' for a club
  // that goes both ways, which has no one name.
  var SIGN = { left: -1, right: 1, line: 0, straight: 0 };
  function golfName(p, h) {
    if (p.side.start === 'both' || p.side.curve === 'both') return '';
    return GM.shapeName({ start: SIGN[p.side.start], curve: SIGN[p.side.curve], big: p.big }, h === -1 ? -1 : 1);
  }

  // What it does on average: "starts 7 yds right and curves 8 yds back to the left", and does()
  // adds where that leaves it: ", so it finishes 1 yd left".
  function how(p) {
    var y = yards(p), s = y.start, k = y.curve;
    return (s ? 'starts ' + yd(s) + ' ' + way(s) : 'starts on line') + ' and ' +
      (!k ? 'flies straight' : 'curves ' + yd(k) + (!s ? ' ' : s * k > 0 ? ' more to the ' : ' back to the ') + way(k));
  }
  function does(p) {
    var y = yards(p), f = y.finish;
    if (!y.start && !y.curve) return 'starts on line, flies straight and finishes on line';
    return how(p) + ', so it finishes ' + (f ? yd(f) + ' ' + way(f) : 'on line');
  }
  // name: "7 iron". A club that goes both ways says so, and that its average hides the misses when
  // it does: when the average is under half the usual miss (their root mean square).
  function sentence(p, name) {
    var both = p.side.start === 'both' ? (p.side.curve === 'both' ? 'starts and curves' : 'starts') : p.side.curve === 'both' ? 'curves' : '';
    var usual = Math.sqrt(p.rows.reduce(function (t, r) { return t + r.finish * r.finish; }, 0) / p.n);
    return 'On average your ' + name + ' ' + does(p) + '.' + (!both ? '' : Math.abs(p.finish) < usual / 2 ? ' But it ' + both + ' both ways, so the average hides the misses.'
      : ' It ' + both + ' both ways, though.');
  }

  // Why a club needs work on its direction, to go after the flag's own words (C.needsWork): an
  // average off line (spread false) by how it got there, and misses all over the place (spread
  // true, where the average says little) by which of the two costs more. '' when that can't be said.
  function why(p, spread) {
    if (p.n < SHOWN) return '';
    if (!spread) return 'It ' + how(p) + '.';
    return p.cause === 'start' ? 'That’s mostly the line it starts on.' : p.cause === 'curve' ? 'That’s mostly how much it curves.'
      : p.cause === 'even' ? 'That’s where it starts and how much it curves, about equally.' : '';
  }

  // What to do about it: { kind: which drill ('start' or 'curve', or null for none), text }, or null
  // when there are too few shots to say. A shape that keeps finding the line is one to keep.
  function advice(p) {
    if (p.keep) return { kind: null, text: p.onLine + ' of ' + p.n + ' finished within 10 yds of the line, so ' + (golfName(p, 1) ? 'this shape works: keep it.' : 'there’s nothing to fix here.') };
    if (p.cause === 'start') return { kind: 'start', text: 'Mostly the start line. A ball starts close to where the clubface points as you hit it, so the thing to work on is a square face.' };
    if (p.cause === 'curve') return { kind: 'curve', text: 'Mostly the curve. A ball curves when the clubface points one way and the club swings another, so the thing to work on is getting the two to match.' };
    if (p.cause === 'even') return { kind: 'start', text: 'The start line and the curve, about equally. The clubface has a hand in both, so work on the start line first.' };
    return null;
  }

  // The clubface and the swing path that would give the average start and curve (js/game.js's
  // ball-flight laws, in degrees, + right), for a hand; null for a club that goes both ways.
  // text: "the clubface comes in 2.4° open and the path 4.5° in-to-out. …"
  function swing(p, h) {
    if (p.side.start === 'both' || p.side.curve === 'both') return null;
    var laws = p.rows.map(function (r) { return GM.facePathOf(r.shot); }).filter(Boolean), n = laws.length;
    if (!n) return null;
    // to a tenth of a degree, as they're shown, so the gap between them adds up
    function mean(k) { return Math.round(laws.reduce(function (t, r) { return t + r[k]; }, 0) / n * 10) / 10; }
    var face = mean('face'), path = mean('path'), gap = face - path, hand = h === -1 ? -1 : 1;
    var why = Math.abs(gap) < 0.45 ? 'The two match, so it flies nearly straight.'
      : 'The face points ' + Math.abs(gap).toFixed(1) + '° ' + way(gap) + ' of the path, and that’s what curves it ' + way(gap) + '.';
    return { face: face, path: path, text: 'the clubface comes in ' + GM.faceWord(hand * face) + ' and the swing path ' + GM.pathWord(hand * path) + '. ' + why };
  }

  // The pattern through the bag: what most of his clubs do, then the club that finishes farthest
  // off line. list: ofClub's for each club; name(club): "7 iron"; h: his hand. → sentences, or []
  // when under two clubs have enough shots.
  var BAG_START = { left: 'start left', right: 'start right', line: 'start near the line', both: 'start both ways' };
  var BAG_CURVE = { left: 'curve left', right: 'curve right', straight: 'fly nearly straight', both: 'curve both ways' };
  function bag(list, name, h) {
    var L = list.filter(function (p) { return p.n >= PATTERN; }), N = L.length, out = [];
    if (N < 2) return out;
    // the side more than half of them go, or null
    function most(k) {
      var by = {}, top = null;
      L.forEach(function (p) { by[p.side[k]] = (by[p.side[k]] || 0) + 1; });
      Object.keys(by).forEach(function (s) { if (by[s] * 2 > N) top = { side: s, n: by[s] }; });
      return top;
    }
    function of(n) { return n === N ? (N === 2 ? 'Both of your clubs' : 'All ' + N + ' of your clubs') : n + ' of your ' + N + ' clubs'; }
    var s = most('start'), c = most('curve');
    if (s && c) {
      var same = s.n === N && c.n === N, one = '';
      if (/left|right/.test(s.side) && /left|right/.test(c.side)
        && L.filter(function (p) { return p.side.start === s.side && p.side.curve === c.side; }).length * 2 > N) {
        one = ': a ' + GM.shapeName({ start: SIGN[s.side], curve: SIGN[c.side], big: false }, h === -1 ? -1 : 1).toLowerCase() + ' is your usual shape';
      }
      out.push(of(s.n) + ' ' + BAG_START[s.side] + (same ? ' and ' : ', and ' + (c.n === N ? 'all ' + N : c.n) + ' ') + BAG_CURVE[c.side] + one + '.');
    } else if (s) out.push(of(s.n) + ' ' + BAG_START[s.side] + '. How they curve changes from club to club.');
    else if (c) out.push(of(c.n) + ' ' + BAG_CURVE[c.side] + '. Where they start changes from club to club.');
    else out.push('No one shape through the bag: where they start and how they curve change from club to club.');
    var far = L.reduce(function (a, p) { return Math.abs(p.finish) > Math.abs(a.finish) ? p : a; });
    out.push(Math.abs(far.finish) >= OFF ? 'Farthest off line is your ' + name(far.club) + ': it ' + does(far) + '.'
      : 'Every one of them averages within ' + OFF + ' yds of the line.');
    return out;
  }

  return {
    split: split, ofClub: ofClub, workedOut: workedOut, yards: yards, title: title, golfName: golfName, how: how, does: does, sentence: sentence, why: why, advice: advice, swing: swing, bag: bag,
    SHOWN: SHOWN, PATTERN: PATTERN, CAUSE: CAUSE, LEAD: LEAD, KEEP: KEEP, OFF: OFF, BOTH: BOTH
  };
});
