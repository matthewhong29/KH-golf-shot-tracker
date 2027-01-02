// GolfBook: the stat book for real rounds on the course, the way golfers keep one: for each
// hole, where the drive went, the approach's yardage and whether it found the green (or which
// side it missed), the chips, bunker shots, putts and penalties. From those it works out the
// usual numbers (fairways, greens in regulation, putts, scrambling, sand saves), where the
// strokes over par went, an unofficial handicap index, and the yards GPS gives on the course (from
// the phone's position, which is never kept). No DOM; the node tests load it.
//
// Where the strokes went: each hole's strokes over par split four ways, adding up exactly to
// the score, using nothing but the player's own card (no benchmarks):
//   off the tee   penalties off the tee, and extra full shots after a missed drive
//   approach      a missed green (the shot it takes to get on), other penalties, other
//                 extra full shots (and a green reached early, a par 5 in two, counts back)
//   around green  chips and bunker shots beyond the one a missed green needs
//   putting       putts over two (a chip-in's saving counts to the chip, not the putter)
// A score said outright (one phone keeping everyone's cards: setScore) can be more than the marks
// explain. Those strokes are kept apart (unsaid), never put down to a part of the game nobody marked.
//
// By itself, his numbers against what golfers of a handicap average (against), from published figures (PEERS).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfBook = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function n0(v) { return isNum(v) ? v : 0; }

  // Where a drive finished, from a tap on the fairway drawing: x across it (−1 the left
  // edge of the drawing, 1 the right), the fairway between ±FAIRWAY.
  var FAIRWAY = 0.36;
  function driveZone(x) { return Math.abs(x) <= FAIRWAY ? 'fairway' : x < 0 ? 'left' : 'right'; }
  // Where an approach finished, from a tap on the green drawing: x left (−) or right (+) of
  // the middle, y short (−) or long (+), in green radii; on it inside 1. Off it, one of eight
  // sides (straight short, long, left or right within 22.5° of the line, the corners between).
  var MISS = ['right', 'long-right', 'long', 'long-left', 'left', 'short-left', 'short', 'short-right'];
  function greenZone(x, y) {
    if (x * x + y * y <= 1) return 'green';
    var a = Math.atan2(y, x), i = Math.round(a / (Math.PI / 4));
    return MISS[(i % 8 + 8) % 8];
  }
  // Where a side's button (not a tap) puts the ball on the green drawing: 1.45 green radii out,
  // in the middle of its side.
  var SIDE_AT = { long: [0, 1.45], short: [0, -1.45], left: [-1.45, 0], right: [1.45, 0], 'long-left': [-1.03, 1.03], 'long-right': [1.03, 1.03], 'short-left': [-1.03, -1.03], 'short-right': [1.03, -1.03] };
  // Which way a miss went, as parts: 'short-left' is short and left; 'miss' is off the green
  // with the side not marked (a bunker shot marked before the side), so no side at all.
  function missParts(to) {
    if (!to || to === 'green') return { short: 0, long: 0, left: 0, right: 0 };
    return { short: /short/.test(to) ? 1 : 0, long: /long/.test(to) ? 1 : 0, left: /left/.test(to) ? 1 : 0, right: /right/.test(to) ? 1 : 0 };
  }

  // Round versions: v 2 (from Nov 30, 2026) saves a club only when he tapped it (v 1 also saved
  // the one the page suggested) and an approach's yardage only when he set it (v 1 saved the
  // hole's yardage less the drive's when he marked where it finished, even after a penalty).
  // A new round: o { course (an id from GolfCourses, or null), name, tee, teeName, date,
  // holes: [{ n, par, yds }] }. Its id is the date, a count of that day's rounds on this phone
  // and a random part, so two phones starting a round the same day don't make the same id
  // (ids made before, like r-20261129-1, still work).
  function idSalt() { return (Math.random().toString(36) + '0000').slice(2, 6); }
  // Rounds played together, their cards kept on one phone: each is its own player's round, and they
  // share a group (o.group), so everyone's scores can be shown side by side.
  function newGroup(date, salt) { return 'g-' + String(date || '').replace(/-/g, '') + '-' + (salt || idSalt()); }
  function okGroup(g) { return typeof g === 'string' && /^g-\d{8}-[a-z0-9]{4,}$/.test(g); }
  // o.rating and o.slope: the tees' course rating and slope for 18 holes, from the scorecard, for
  // the handicap (both or neither); o.nines: each nine's own ({ front, back }, each { rating,
  // slope }), kept only with them; each hole's hcp: its line on the card's handicap row, and fix:
  // its numbers he changed from the course list's (see fixHole).
  function newRound(o) {
    var d = o.date || '';
    var r = {
      v: 2, id: 'r-' + d.replace(/-/g, '') + '-' + (o.seq || 1) + '-' + (o.salt || idSalt()), date: d, course: o.course || null, name: o.name || 'A course', tee: o.tee || null, teeName: o.teeName || '',
      cards: (o.holes || []).map(function (h) { var c = { n: h.n, par: h.par, yds: isNum(h.yds) ? h.yds : null }; if (okHcp(h.hcp)) c.hcp = h.hcp; if (Array.isArray(h.fix) && h.fix.length) c.fix = h.fix.slice(); return c; }), idx: 0, done: false
    };
    if (okRating(o.rating) && okSlope(o.slope)) { r.rating = o.rating; r.slope = o.slope; var nn = ninesOf(o.nines); if (nn) r.nines = nn; }
    if (okGroup(o.group)) r.group = o.group;
    return r;
  }
  // The score the card adds up to: the full shots a par asks for (one on a par 3, two on a
  // par 4, three on a par 5) and any extra he's added (a punch-out, a lost ball played
  // again: + ; a par 5 reached in two: −), plus the chips, bunker shots, putts and
  // penalties he's marked. Null until he's marked the putts.
  function autoScore(c) {
    if (!isNum(c.putts)) return null;
    return Math.max(1, Math.max(1, c.par - 2) + n0(c.extra)) + n0(c.chips) + n0(c.sand) + c.putts + n0(c.pen);
  }
  function scoreOf(c) { return isNum(c.score) ? c.score : autoScore(c); }
  // The tee shot played again after a ball out of bounds or lost (one of extra), and a par 5 gone
  // for in two (extra − 1): the rest of extra are the full shots he added or took off himself.
  function againShot(c) { return c.tee && c.tee.re && teePen(c) && (c.tee.pen === 'ob' || c.tee.pen === 'lost') ? 1 : 0; }
  function ownExtra(c) { return n0(c.extra) - againShot(c) + (c.par === 5 && c.sec && c.sec.go ? 1 : 0); }

  // A score said outright: “a 6, two putts”, tapped on everyone's page, with or without the shots
  // marked. c.score holds it, and it stays what he said while shots are marked around it (each one
  // explains a stroke of it) until the marks add up to more: then the card's own sum is the score
  // again (settle, after each change on his own page of the hole).
  // The strokes of it that no mark explains yet:
  function unsaid(c) { return isNum(c.score) && isNum(c.putts) ? Math.max(0, c.score - autoScore(c)) : 0; }
  // The fewest strokes the marks leave room for without the putts: a full shot (two after a ball out
  // of bounds or lost), his chips, bunker shots and penalties. A chip the page added by itself for a
  // missed green (not one he counted: set.chips) gives way, as a putt from the fringe.
  function ownChips(c) { return c.set && c.set.chips ? n0(c.chips) : 0; }
  function leastScore(c) { return 1 + againShot(c) + ownChips(c) + n0(c.sand) + n0(c.pen); }
  // The full shots brought into line with the score: a par 5 in 5 with three putts took one fewer.
  // marks: the marks win when they come to more than the score.
  function fit(c, marks) {
    if (!isNum(c.score) || !isNum(c.putts)) return c;
    var gap = c.score - autoScore(c), own = ownExtra(c), k;
    if (gap > 0 && own < 0) { k = Math.min(gap, -own); c.extra = n0(c.extra) + k; gap -= k; }
    if (gap >= 0) return c;
    if (marks) { c.score = null; return c; }
    k = Math.min(-gap, n0(c.chips) - ownChips(c));
    if (k > 0) { c.chips -= k; gap += k; }
    if (gap < 0) c.extra = Math.max(3 - c.par + againShot(c), n0(c.extra) + gap);
    return c;
  }
  function settle(c) { return fit(c, true); }
  // Said on a card c: the putts stay if there's room for them (otherwise they're asked again).
  // False, and nothing changed, when the marks on the card already come to more.
  function setScore(c, score) {
    if (!(score >= leastScore(c))) return false;
    c.score = score;
    if (isNum(c.putts) && c.putts > score - leastScore(c)) { c.putts = null; c.first = null; }
    fit(c, false);
    return true;
  }
  // The putts of a score that's been said (or added up): the score stays as it is. The same number
  // again takes them off, and the score waits for them. False when there's no room for them.
  function setPutts(c, n) {
    var sc = scoreOf(c), off = c.putts === n;
    if (!isNum(sc) || (!off && n > sc - leastScore(c))) return false;
    c.score = sc;
    c.putts = off ? null : n;
    if (!c.putts) c.first = null;
    if (c.app && c.app.holed && c.putts !== 0) c.app = Object.assign({}, c.app, { holed: false });
    fit(c, false);
    return true;
  }
  // The score taken off, and the putts with it (alone they'd add up to a score he never said). The
  // drive, the approach and the rest stay marked.
  function clearScore(c) {
    c.extra = n0(c.extra) - ownExtra(c);
    c.score = null;
    c.putts = null;
    c.first = null;
    if (c.app && c.app.holed) c.app = Object.assign({}, c.app, { holed: false });
    return c;
  }
  // + and − by the score on his own page: a full shot more or fewer. With a score he said, the
  // strokes no mark explains are the first to come off.
  function stepScore(c, d) {
    if (d < 0 && unsaid(c) > 0) { c.score -= 1; return c; }
    var e = Math.min(9, Math.max(3 - c.par, n0(c.extra) + d));
    if (isNum(c.score)) c.score += e - n0(c.extra);
    c.extra = e;
    return c;
  }
  // Where the approach finished (to: green, or the side it missed): on the green it needs no chip
  // or bunker shot, off it one, unless he's counted them himself (c.set) or his score has no room
  // for it (then it was putted from the fringe).
  function setGreen(c, to, x, y) {
    var a = Object.assign({}, c.app), mine = c.set || {};
    a.to = to;
    a.x = isNum(x) ? x : null;
    a.y = isNum(y) ? y : null;
    a.holed = false;
    if (to === 'green') a.sand = false;
    c.app = a;
    if (!mine.sand) c.sand = a.sand ? 1 : 0;
    if (!mine.chips) {
      c.chips = 0;
      if (to !== 'green' && !a.sand && !(isNum(c.score) && isNum(c.putts) && c.score - autoScore(c) < 1)) c.chips = 1;
    }
    return c;
  }
  // Penalties: c.pen is every penalty stroke on the hole (the score counts it). A penalty off
  // the tee (tee.pen: water, ob for out of bounds, lost for a lost ball) is one of them, so the
  // tee's count is never more than c.pen (a card marked Water and then taken back to 0
  // penalty strokes has none) and a par 3 has none (its tee shot is the approach).
  // Out of bounds and a lost ball are played again from the tee: the page adds that shot to
  // extra as well (tee.re says it did), so the card adds up without anything else to mark.
  function teePens(c) { return c.par >= 4 && c.tee && c.tee.pen ? (c.tee.pen === 'both' ? 2 : 1) : 0; }
  function teePen(c) { return Math.min(teePens(c), n0(c.pen)); }

  // A penalty off the tee, tapped (or tapped again to take it off), on a card c. Its stroke is
  // one of the hole's penalty strokes: one already on the counter and not yet for anything is
  // taken as this one, so marking it in both places counts it once. Out of bounds and a lost
  // ball add the tee shot played again too (extra, with tee.re to say so).
  function setTeePen(c, v) {
    var t = Object.assign({}, c.tee), had = teePen(c) ? t.pen : null, again = function (p) { return p === 'ob' || p === 'lost'; };
    if (had && t.re && again(had)) c.extra = n0(c.extra) - 1;
    delete t.re;
    if (had === v) { t.pen = null; c.pen = Math.max(0, n0(c.pen) - 1); }
    else {
      if (!had && !(n0(c.pen) > teePen(c))) c.pen = n0(c.pen) + 1;
      t.pen = v;
      if (again(v)) { c.extra = n0(c.extra) + 1; t.re = 1; }
    }
    c.tee = t;
    return c;
  }
  // A par 5's second shot (c.sec): a lay-up, o { to: fairway, left, right or short (topped),
  // x, yds: how far it went, club }, or o { go: true }: it went for the green, so the approach
  // was the second shot and the par's three full shots were two (extra −1, given back when
  // it's changed back to a lay-up).
  function setSec(c, o) {
    if (c.par !== 5) return c;
    var s = Object.assign({}, c.sec), go = !!s.go, want = 'go' in o ? !!o.go : 'to' in o ? false : go;
    if (want !== go) c.extra = want ? Math.max(3 - c.par, n0(c.extra) - 1) : n0(c.extra) + 1;
    Object.keys(o).forEach(function (k) { s[k] = o[k]; });
    s.go = want;
    if (want) { delete s.to; delete s.x; delete s.yds; delete s.club; }
    c.sec = s;
    return c;
  }
  // A hole's par changed (on a course he typed in). A par 3 has no drive, so the drive goes, and
  // with it its penalty stroke and the shot played again it added; only a par 5 has a second shot.
  function setPar(c, par) {
    if (par !== 5 && c.sec) {
      if (c.sec.go) c.extra = n0(c.extra) + 1;
      delete c.sec;
    }
    if (par < 4 && c.tee) {
      var tp = teePen(c);
      if (tp && c.tee.re && (c.tee.pen === 'ob' || c.tee.pen === 'lost')) c.extra = n0(c.extra) - 1;
      c.pen = Math.max(0, n0(c.pen) - tp);
      delete c.tee;
    }
    c.par = par;
    c.extra = Math.max(n0(c.extra), 3 - par);
    // a score he said is still what he shot
    return fit(c, false);
  }

  // A course from the list (js/courses.js) whose card in his hand says something else: he changes
  // the hole's par, yardage or handicap, and c.fix says which of them are his (def: the listed
  // hole, { par, yds, hcp }), so his next round there starts with them. Changed back, it's the
  // list's again, and follows the list if the list is put right later.
  var FIX = ['par', 'yds', 'hcp'];
  function fixHole(c, def) {
    var f = FIX.filter(function (k) { return (c[k] == null ? null : c[k]) !== (def[k] == null ? null : def[k]); });
    if (f.length) c.fix = f; else delete c.fix;
    return c;
  }
  // The holes of a listed course to start a round on (want(n) picks them), from its scorecard,
  // with what he changed on his last round there with that hole: a par or a handicap from any
  // tees, a yardage from the same ones. → [{ n, par, yds, hcp, fix? }]
  function courseHoles(course, tee, rounds, want) {
    var past = (rounds || []).filter(function (r) { return r && r.course === course.id && Array.isArray(r.cards); }).sort(function (a, b) { return byDateId(b, a); });
    return course.holes.filter(function (h) { return !want || want(h.n); }).map(function (h) {
      var def = { par: h.par, yds: isNum(h.yds[tee]) ? h.yds[tee] : null, hcp: h.hcp }, out = { n: h.n, par: def.par, yds: def.yds, hcp: def.hcp };
      FIX.forEach(function (k) {
        for (var i = 0; i < past.length; i++) {
          if (k === 'yds' && past[i].tee !== tee) continue;
          var c = past[i].cards.filter(function (x) { return x && x.n === h.n; })[0];
          if (!c) continue;
          if (Array.isArray(c.fix) && c.fix.indexOf(k) >= 0) out[k] = c[k] == null ? null : c[k];
          return;
        }
      });
      return fixHole(out, def);
    });
  }

  // A round moved to other tees of its course (picked wrong at the start): each hole's yardage is
  // theirs, unless he changed it himself.
  function setTees(r, course, tee) {
    var t = course.tees.filter(function (x) { return x.id === tee; })[0];
    if (!t) return r;
    r.tee = t.id; r.teeName = t.name;
    r.cards.forEach(function (c) {
      var h = course.holes.filter(function (x) { return x.n === c.n; })[0];
      if (!h || (Array.isArray(c.fix) && c.fix.indexOf('yds') >= 0)) return;
      c.yds = isNum(h.yds[tee]) ? h.yds[tee] : null;
    });
    return r;
  }

  // The approach's yardage: what he set, or else what the card works out: the hole's yardage on
  // a par 3, and the hole's less the drive's on a par 4 or 5 (to the nearest 5), worked out
  // again whenever the drive changes. Blank when it can't be known: a drive topped, in the
  // water, out of bounds or lost, or an extra full shot (a punch-out) before the approach, or
  // strokes of his score that no mark explains yet.
  function round5(v) { return Math.max(0, Math.round(v / 5) * 5); }
  // On a par 5 the approach is the shot into the green: the hole's yardage less the drive's and
  // the second shot's (or, when the second shot went for the green, less the drive's).
  function appYds(c) {
    var a = c.app || {}, t = c.tee || {}, sec = c.par === 5 ? c.sec || {} : null;
    if (isNum(a.yds)) return a.yds;
    if (!isNum(c.yds)) return null;
    if (c.par === 3) return c.yds;
    // the extra full shots he's added himself (a par 5 gone for in two counts one fewer)
    var added = n0(c.extra) + (sec && sec.go ? 1 : 0);
    if (!isNum(t.yds) || t.to === 'short' || !t.to || teePen(c) || added !== 0 || unsaid(c) > 0) return null;
    if (sec && !sec.go) return isNum(sec.yds) && sec.to && sec.to !== 'short' ? round5(c.yds - t.yds - sec.yds) : null;
    return round5(c.yds - t.yds);
  }
  // A version 1 card's approach yardage that was only the page's sum (the hole's less the drive's,
  // saved when he marked where it finished) where that sum was wrong: a par 5 (where it was the
  // lay-up's), or after a penalty off the tee or an extra shot. It isn't counted in the bands.
  function v1Guess(c) {
    var a = c.app || {}, t = c.tee || {};
    return isNum(a.yds) && isNum(c.yds) && isNum(t.yds) && (c.par === 5 || !!t.pen || n0(c.extra) > 0) && a.yds === round5(c.yds - t.yds);
  }

  // What one hole's card says.
  function holeParts(c) {
    var par = c.par, score = scoreOf(c), putts = isNum(c.putts) ? c.putts : null, chips = n0(c.chips), sand = n0(c.sand), pen = n0(c.pen);
    var teeTo = par >= 4 && c.tee && c.tee.to ? c.tee.to : null, tp = teePen(c);
    var appTo = c.app && c.app.to ? c.app.to : null;
    var out = { n: c.n, par: par, score: score, putts: putts, done: isNum(score) && putts !== null, teeTo: teeTo, appTo: appTo, pen: pen, teePen: tp };
    out.fir = par >= 4 && (teeTo || tp) ? teeTo === 'fairway' && !tp : null;
    if (!out.done) return out;
    var full = score - putts - chips - sand - pen;
    out.full = full;
    out.gir = score - putts <= par - 2;
    // the approach missed the green when he marked it so and a chip or bunker shot followed
    // (marked off it but putted from there, it was on the fringe: it counts as on, the same
    // on the card, in the misses and in where the strokes went); unmarked, when he chipped
    out.fringe = !!appTo && appTo !== 'green' && chips + sand === 0;
    var missed = appTo ? appTo !== 'green' && !out.fringe : !out.gir && chips + sand > 0;
    out.missedGreen = missed;
    out.scramble = out.gir ? null : score <= par;
    out.sandSave = sand > 0 ? sand === 1 && chips === 0 && putts <= 1 : null;
    out.upDown = chips + sand > 0 ? chips + sand + putts <= 2 : null;   // holed out in two from his first chip or bunker shot
    out.threePutt = putts >= 3;
    out.onePutt = putts === 1;
    // only a score and putts, nothing marked of how he got to the green
    out.bare = isNum(c.score) && !teeTo && !appTo && chips + sand + pen === 0 && !(c.sec && (c.sec.to || c.sec.go)) && ownExtra(c) <= 0;
    out.over = score - par;
    if (out.bare) {
      out.parts = { tee: 0, approach: 0, short: 0, putting: putts ? putts - 2 : 0 };
      out.unsaid = out.over - out.parts.putting;
      return out;
    }
    out.unsaid = unsaid(c);
    // where the strokes over par went (they add up to score − par exactly, with any unsaid)
    var extra = full - (par - 2) - out.unsaid, m = missed ? 1 : 0, teeMiss = (teeTo && teeTo !== 'fairway') || tp > 0;
    var b = { tee: tp, approach: m + (pen - tp), short: chips + sand - m, putting: putts - 2 };
    if (extra > 0) { if (teeMiss) b.tee += extra; else b.approach += extra; } else b.approach += extra;
    if (putts === 0) { if (chips + sand > 0) b.short -= 2; else b.approach -= 2; b.putting = 0; }
    out.parts = b;
    return out;
  }

  // The numbers for a set of holes (one round, or many): counts, rates and where the strokes
  // went (the page shows several rounds per 18 holes played, so 9-hole rounds mix in fairly).
  function stats(rounds) {
    rounds = (rounds || []).filter(Boolean);
    var holes = [], S = { rounds: rounds.length };
    rounds.forEach(function (r) { (r.cards || []).forEach(function (c) { var p = holeParts(c); if (p.done) holes.push(p); }); });
    S.holes = holes.length;
    S.played = rounds.map(function (r) { return (r.cards || []).filter(function (c) { return holeParts(c).done; }).length; });
    if (!holes.length) return S;
    var sum = function (f) { return holes.reduce(function (t, h) { return t + n0(f(h)); }, 0); };
    S.score = sum(function (h) { return h.score; });
    S.par = sum(function (h) { return h.par; });
    S.over = S.score - S.par;
    S.putts = sum(function (h) { return h.putts; });
    var drives = holes.filter(function (h) { return h.fir !== null && h.fir !== undefined; });
    S.fairways = { hit: drives.filter(function (h) { return h.fir; }).length, of: drives.length, left: drives.filter(function (h) { return h.teeTo === 'left'; }).length,
      right: drives.filter(function (h) { return h.teeTo === 'right'; }).length, short: drives.filter(function (h) { return h.teeTo === 'short'; }).length, pen: drives.filter(function (h) { return h.teePen; }).length };
    S.greens = { hit: holes.filter(function (h) { return h.gir; }).length, of: holes.length };
    var misses = holes.filter(function (h) { return h.missedGreen && h.appTo && h.appTo !== 'green'; }), mp = { short: 0, long: 0, left: 0, right: 0 };
    misses.forEach(function (h) { var q = missParts(h.appTo); mp.short += q.short; mp.long += q.long; mp.left += q.left; mp.right += q.right; });
    S.misses = { n: misses.length, short: mp.short, long: mp.long, left: mp.left, right: mp.right };
    // the misses whose club and yardage are known (a club he tapped: version 2 rounds), so a
    // callout can set the club's typical carry against the yardage
    S.missClubs = [];
    rounds.forEach(function (r) {
      if (!(r.v >= 2)) return;
      (r.cards || []).forEach(function (c) {
        var p = holeParts(c), y = appYds(c);
        if (p.done && p.missedGreen && c.app && c.app.club && isNum(y) && MISS.indexOf(p.appTo) >= 0) S.missClubs.push(Object.assign({ club: c.app.club, yds: y, course: r.course || null }, missParts(p.appTo)));
      });
    });
    var sc = holes.filter(function (h) { return h.scramble !== null; });
    S.scramble = { made: sc.filter(function (h) { return h.scramble; }).length, of: sc.length };
    var ss = holes.filter(function (h) { return h.sandSave !== null; });
    S.sand = { saved: ss.filter(function (h) { return h.sandSave; }).length, of: ss.length };
    var ud = holes.filter(function (h) { return h.upDown !== null; });
    S.upDowns = { made: ud.filter(function (h) { return h.upDown; }).length, of: ud.length };
    S.threePutts = holes.filter(function (h) { return h.threePutt; }).length;
    S.onePutts = holes.filter(function (h) { return h.onePutt; }).length;
    // putts per green hit: a holed tee shot or approach (0 putts) isn't a green putted on
    var gh = holes.filter(function (h) { return h.gir && h.putts > 0; });
    S.puttsPerGir = gh.length ? gh.reduce(function (t, h) { return t + h.putts; }, 0) / gh.length : null;
    S.pens = { all: sum(function (h) { return h.pen; }), tee: sum(function (h) { return h.teePen; }) };
    S.byPar = {};
    [3, 4, 5].forEach(function (p) {
      var hs = holes.filter(function (h) { return h.par === p; });
      if (hs.length) S.byPar[p] = { n: hs.length, avg: hs.reduce(function (t, h) { return t + h.score; }, 0) / hs.length };
    });
    S.kinds = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0, worse: 0 };
    holes.forEach(function (h) { var d = h.over; S.kinds[d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : d === 2 ? 'double' : 'worse']++; });
    var parts = { tee: 0, approach: 0, short: 0, putting: 0 };
    holes.forEach(function (h) { Object.keys(parts).forEach(function (k) { parts[k] += h.parts[k]; }); });
    S.parts = parts;
    // strokes to the green that no mark explains, and the holes with only a score and putts
    S.unsaid = sum(function (h) { return h.unsaid; });
    S.bare = holes.filter(function (h) { return h.bare; }).length;
    // the first putt's length, where he marked it: how often it dropped, by distance
    var fp = [];
    rounds.forEach(function (r) { (r.cards || []).forEach(function (c) { var p = holeParts(c); if (p.done && isNum(c.first) && p.putts > 0) fp.push({ ft: c.first, made: p.putts === 1, three: p.putts >= 3 }); }); });
    // each band from its low end up to (not including) the next band's, so 5.5 ft is inside 6 ft
    S.firstPutts = [[0, 6, 'Inside 6 ft'], [6, 16, '6–15 ft'], [16, Infinity, '16 ft and more']].map(function (b) {
      var xs = fp.filter(function (q) { return q.ft >= b[0] && q.ft < b[1]; });
      return { label: b[2], n: xs.length, made: xs.filter(function (q) { return q.made; }).length, three: xs.filter(function (q) { return q.three; }).length };
    });
    // approach yardages, where he wrote them: how often each band found the green
    var ap = [];
    rounds.forEach(function (r) {
      (r.cards || []).forEach(function (c) {
        var p = holeParts(c), y = appYds(c);
        if (p.done && c.app && c.app.to && isNum(y) && !(!(r.v >= 2) && v1Guess(c))) ap.push({ yds: y, on: c.app.to === 'green' || p.fringe });
      });
    });
    S.approaches = [[0, 100, 'Under 100 yds'], [100, 150, '100–149 yds'], [150, 200, '150–199 yds'], [200, Infinity, '200 yds and more']].map(function (b) {
      var xs = ap.filter(function (q) { return q.yds >= b[0] && q.yds < b[1]; });
      return { label: b[2], n: xs.length, on: xs.filter(function (q) { return q.on; }).length };
    });
    return S;
  }

  // Which rounds say how he's playing lately, newest first: the last 5 of 9 holes or more (one given up after a
  // hole or two would pull the averages down), or just the newest while there's none that long.
  var LONG = 9, LATELY = 5;
  function held(r) { return ((r && r.cards) || []).filter(function (c) { return holeParts(c).done; }).length; }
  function newestFirst(rounds) { return (rounds || []).filter(held).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1; }); }
  function longOnes(rounds) { return newestFirst(rounds).filter(function (r) { return held(r) >= LONG; }); }
  function lately(rounds) {
    var long = longOnes(rounds);
    return long.length ? long.slice(0, LATELY) : newestFirst(rounds).slice(0, 1);
  }

  // ----- His rounds against golfers of a handicap -----
  // What golfers of each handicap average on the course: Shot Scope's figures, as Golf Monthly and MyGolfSpy have
  // published them (README, "How you compare", links each one). Never change one, or add one, without a source.
  // greens: greens hit in regulation (%); upDowns: chips and bunker shots from inside 50 yds holed out in two (%);
  // putts: a round of 18; par3, par4, par5: the average score; doubles: holes of double bogey or worse, a round.
  var PEER_AT = [0, 5, 10, 15, 20, 25];
  var PEERS = {
    greens: [59, 41, 32, 21, 14, 9], upDowns: [54, 47, 39, 34, 31, 25], putts: [29.9, 30.3, 31.2, 32.1, 33.4, 34.3],
    par3: [3.2, 3.4, 3.7, 3.9, 4, 4.2], par4: [4.2, 4.5, 4.8, 5.1, 5.4, 5.9], par5: [4.8, 5.3, 5.6, 6, 6.3, 7],
    doubles: [0.27, 1.44, 2.88, 4.68, 6.66, 9.18]
  }, PEER_FAIRWAYS = 47;   // (fairways hit, %: within a point or three of it at every handicap, so they don't tell golfers apart)
  // What golfers of handicap h average: along a straight line between the published ones, and no further than they go.
  function peerAvg(id, h) {
    var t = PEERS[id], x = Math.max(0, Math.min(25, h)) / 5, i = Math.min(4, Math.floor(x));
    return t[i] + (t[i + 1] - t[i]) * (x - i);
  }
  // The other way round: the handicap whose golfers average v, from 0 to 25.
  function peerLike(id, v) {
    var t = PEERS[id], up = t[5] > t[0];
    if (up ? v <= t[0] : v >= t[0]) return 0;
    for (var i = 0; i < 5; i++) if (up ? v <= t[i + 1] : v >= t[i + 1]) return 5 * (i + (v - t[i]) / (t[i + 1] - t[i]));
    return 25;
  }
  // Luck: where his real number is, 19 times in 20, from what a few rounds show. For a share of n tries that's Wilson's
  // sums. An average is out by how much one hole varies, over √n: a score by 0.65 for a scratch golfer up to 1.1 for a 25
  // (that's how far apart the same figures' birdies, pars, bogeys and doubles are), and a hole's putts by 0.65 (a one-putt in three or so, and a three-putt in ten).
  // Golfers of one handicap aren't far apart to begin with, so after a round or two most of what looks like a difference
  // is luck all the same: nobody's called ahead or behind before 54 holes, as many as an index takes.
  var SURE = 1.96, PUTTS_VARY = 0.65, SCORES_VARY = [0.65, 0.82, 0.92, 1, 1.05, 1.1], ENOUGH = 54;
  function scoresVary(h) { var x = h / 5, i = Math.min(4, Math.floor(x)); return SCORES_VARY[i] + (SCORES_VARY[i + 1] - SCORES_VARY[i]) * (x - i); }
  function shareOf(k, n) {
    var z = SURE * SURE, p = k / n, mid = (p + z / (2 * n)) / (1 + z / n), half = SURE * Math.sqrt(p * (1 - p) / n + z / (4 * n * n)) / (1 + z / n);
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
  }
  // His numbers over some rounds (S: what stats makes of them), each against golfers of handicap h:
  //   [{ id, k (how many of them, where it's a share), n (holes, or chips and bunker shots), you, avg, like (the handicap that
  //      averages his), lo, hi (the handicaps it could be, with luck: lo the better end), past ('under' a scratch golfer's,
  //      'over' a 25's, or ''), is }]
  // is: 'better' or 'worse' when luck can't explain it; 'same' when he's within 3 handicaps of it and luck couldn't put him
  // far off; else, and before 54 holes, 'early'. One with too little to go by is left out.
  var VAGUE = 15, NEAR = 3;
  function against(S, h) {
    var out = [];
    function add(id, k, n, you, a, b) {
      var t = PEERS[id], up = t[5] > t[0], avg = peerAvg(id, h), l = [peerLike(id, a), peerLike(id, b)], lo = Math.min(l[0], l[1]), hi = Math.max(l[0], l[1]);
      out.push({ id: id, k: k, n: n, you: you, avg: avg, like: peerLike(id, you), lo: lo, hi: hi, past: (up ? you < t[0] : you > t[0]) ? 'under' : (up ? you > t[5] : you < t[5]) ? 'over' : '',
        is: S.holes < ENOUGH ? 'early' : (up ? b < avg : a > avg) ? 'better' : (up ? a > avg : b < avg) ? 'worse' : hi - lo > VAGUE || Math.abs(peerLike(id, you) - h) > NEAR ? 'early' : 'same' });
    }
    function share(id, k, n, per) { var r = shareOf(k, n); add(id, k, n, per * k / n, per * r[0], per * r[1]); }
    function mean(id, n, avg, vary, per) { var e = SURE * vary / Math.sqrt(n); add(id, null, n, per * avg, per * (avg - e), per * (avg + e)); }
    if (!(S.holes >= LONG)) return out;
    share('greens', S.greens.hit, S.greens.of, 100);
    if (S.upDowns.of >= 3) share('upDowns', S.upDowns.made, S.upDowns.of, 100);
    mean('putts', S.holes, S.putts / S.holes, PUTTS_VARY, 18);
    [3, 4, 5].forEach(function (p) { var q = S.byPar[p]; if (q && q.n >= 2) mean('par' + p, q.n, q.avg, scoresVary(peerLike('par' + p, q.avg)), 1); });
    share('doubles', S.kinds.double + S.kinds.worse, S.holes, 18);
    return out;
  }
  // Which rounds to go by, newest first: as many as a handicap index does, of 9 holes or more.
  function peerRounds(rounds) { return longOnes(rounds).slice(0, HCP.last); }
  // Whose numbers to set his against when he hasn't picked: golfers of his own handicap index, or until he has one, of
  // the handicap that would take as many strokes as he has on the same par 3s, 4s and 5s.
  // → { h (a whole number, 0 to 25), own (it's his index), over (he's past 25) }, or null with no holes to go by.
  function peerOf(S, index) {
    if (isNum(index)) return { h: Math.max(0, Math.min(25, Math.round(index))), own: true, over: index >= 25.5 };
    var ps = [3, 4, 5].filter(function (p) { return S.byPar && S.byPar[p]; }), a = 0, b = 25;
    if (!(S.holes >= LONG) || !ps.length) return null;
    var took = ps.reduce(function (t, p) { return t + S.byPar[p].n * S.byPar[p].avg; }, 0), by = function (h) { return ps.reduce(function (t, p) { return t + S.byPar[p].n * peerAvg('par' + p, h); }, 0); };
    for (var i = 0; i < 20; i++) { var m = (a + b) / 2; if (by(m) < took) a = m; else b = m; }
    return { h: Math.round((a + b) / 2), own: false, over: by(25) < took };
  }
  // ----- and in words (part: whose drills would help) -----
  var PEER_SAYS = {
    greens: { name: 'Greens hit', short: 'Greens', at: 'at hitting greens', part: 'approach' }, upDowns: { name: 'Up and downs', short: 'Up and downs', at: 'at getting up and down', part: 'short' },
    putts: { name: 'Putts', short: 'Putting', at: 'at putting', unit: ' a round', part: 'putting' }, par3: { name: 'Par 3s', short: 'Par 3s', at: 'on the par 3s' }, par4: { name: 'Par 4s', short: 'Par 4s', at: 'on the par 4s' },
    par5: { name: 'Par 5s', short: 'Par 5s', at: 'on the par 5s' }, doubles: { name: 'Doubles', short: 'Doubles', at: 'at keeping doubles off the card', unit: ' a round' }
  };
  function peerName(h) { return h <= 0 ? 'a scratch golfer' : (h === 8 || h === 11 || h === 18 ? 'an ' : 'a ') + h; }
  function peerNum(id, v) { return id === 'greens' || id === 'upDowns' ? Math.round(v) + '%' : v.toFixed(1); }
  // "like a 24", "like scratch or better", "like a 25 or higher"
  function peerIs(r) { return r.past === 'under' ? 'like scratch or better' : r.past === 'over' ? 'like a 25 or higher' : 'like ' + peerName(Math.round(r.like)); }
  // The two that say most: { worst, best } (rows, or null).
  function peerMost(rows, h) {
    var far = function (is) { return rows.filter(function (r) { return r.is === is; }).sort(function (a, b) { return Math.abs(b.like - h) - Math.abs(a.like - h); })[0] || null; };
    return { worst: far('worse'), best: far('better') };
  }
  // In a few words, for the row it's folded behind. S: what stats makes of the rounds the rows came from.
  function peerBrief(rows, h, S) {
    var m = peerMost(rows, h), r = m.worst || m.best;
    return S.holes < ENOUGH ? S.holes + ' of the ' + ENOUGH + ' holes it takes' : r ? PEER_SAYS[r.id].short + ' ' + peerIs(r) : 'Much like ' + peerName(h);
  }
  // In a sentence or two: what he's behind them at, and ahead.
  function peerLead(rows, h, S) {
    var m = peerMost(rows, h), who = peerName(h), from = 'Over your last ' + S.rounds + ' rounds';
    if (S.holes < ENOUGH) return 'After ' + ENOUGH + ' holes it says where you’re ahead of ' + who + ' and where you’re behind. You’ve ' + S.holes + ' so far, and luck still moves every one of these a long way.';
    var gap = function (r) { return PEER_SAYS[r.id].at + ' (' + peerNum(r.id, r.you) + (PEER_SAYS[r.id].unit || '') + ' to their ' + peerNum(r.id, r.avg) + ')'; };
    if (m.worst && m.best) return from + ' you’re behind ' + who + ' ' + gap(m.worst) + ', and ahead ' + gap(m.best) + '.';
    if (m.worst) return from + ' you’re behind ' + who + ' ' + gap(m.worst) + '.';
    if (m.best) return from + ' you’re ahead of ' + who + ' ' + gap(m.best) + '.';
    return rows.some(function (r) { return r.is === 'early'; }) ? from + ' nothing’s clearly better or worse than ' + who + '’s yet.' : from + ' you’ve played like ' + who + ' all round: nothing’s clearly better or worse.';
  }

  // The part of his game that cost the most, in plain words, or null when nothing stands out.
  var PART_NAMES = { tee: 'Off the tee', approach: 'Approach shots', short: 'Around the green', putting: 'Putting' };
  function weakness(S) {
    if (!S || !S.holes || !S.parts) return null;
    var ks = Object.keys(S.parts).sort(function (a, b) { return S.parts[b] - S.parts[a]; }), k = ks[0], v = S.parts[k];
    if (v <= 0) return null;
    // parts that cost just as much are named together; clear when they cost 2 or more and at
    // least 1 more than any other part would even with all the strokes nobody marked (which came
    // before the green, so never the putting); otherwise nothing stands out enough to work on
    var u = Math.max(0, n0(S.unsaid)), tied = ks.filter(function (x) { return Math.abs(S.parts[x] - v) < 1e-9; });
    var clear = v >= 2 && !(u && tied.length > 1) && ks.every(function (x) { return tied.indexOf(x) >= 0 || v >= S.parts[x] + (x === 'putting' ? 0 : u) + 1; });
    return { key: k, name: PART_NAMES[k], tied: tied, names: tied.map(function (x) { return PART_NAMES[x]; }), strokes: v, per18: S.holes ? v * 18 / S.holes : v,
      share: S.over > 0 ? v / S.over : 1, clear: clear };
  }

  // What stands out, in a sentence or two each, only where the card shows it clearly. opts.carry
  // (club, course): the club's typical carry there (null when unknown), so "take one more club"
  // is said only when the clubs' carries were shorter than the yardages (and "one less" when
  // longer); misses short with clubs that carry far enough point to the strike instead.
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function callouts(S, opts) {
    var out = [];
    if (!S || !S.holes) return out;
    var f = S.fairways, m = S.misses, k, carry = opts && typeof opts.carry === 'function' ? opts.carry : function () { return null; };
    if (f && f.left + f.right >= 3) {
      var side = f.right > f.left ? 'right' : 'left', n = Math.max(f.left, f.right);
      if (n >= 0.7 * (f.left + f.right)) out.push({ key: 'drive-side', text: 'Missed drives go ' + side + ': ' + n + ' of ' + (f.left + f.right) + '.' });
    }
    if (m && m.n >= 3) {
      ['short', 'long', 'left', 'right'].forEach(function (d) {
        if (!(m[d] >= 0.6 * m.n && m[d] >= 3)) return;
        var o = { key: 'miss-' + d, text: 'Most missed greens were ' + d + ': ' + m[d] + ' of ' + m.n + '.' };
        if (d === 'short' || d === 'long') {
          var known = (S.missClubs || []).filter(function (q) { return q[d] && isNum(carry(q.club, q.course)); });
          var off = known.filter(function (q) { var v = carry(q.club, q.course); return d === 'short' ? v < q.yds : v > q.yds; });
          if (known.length >= 2 && off.length >= 0.6 * known.length) o.text += ' The club’s typical carry was ' + (d === 'short' ? 'shorter' : 'longer') + ' than the yardage ' + off.length + ' of ' + known.length + ' times: next time, take one ' + (d === 'short' ? 'more' : 'less') + ' club.';
          else if (known.length >= 2 && d === 'short') { o.text += ' The clubs carry that far on the range, so it’s more likely the strike than the club.'; o.focus = 'contact'; }
        }
        out.push(o);
      });
    }
    if (S.threePutts >= 2) out.push({ key: 'three-putts', text: S.threePutts + ' three-putts' + (S.rounds > 1 ? ' in ' + S.rounds + ' rounds' : '') + '.' });
    var short = S.firstPutts && S.firstPutts[0];
    if (short && short.n >= 3 && short.made <= short.n - 2) out.push({ key: 'short-putts', text: 'Holed ' + short.made + ' of ' + short.n + ' first putts inside 6 ft.' });
    if (S.pens && S.pens.all >= 2) out.push({ key: 'penalties', text: S.pens.all + ' penalty strokes' + (S.pens.tee ? ', ' + S.pens.tee + ' off the tee' : '') + '.' });
    if (S.scramble && S.scramble.of >= 4) out.push({ key: 'scramble', text: 'Saved par without a green in regulation ' + S.scramble.made + ' of ' + S.scramble.of + ' times.' });
    // the hardest par, only from 4 holes or more of each par set side by side (a round's par 5s)
    if (S.byPar) {
      var worst = null;
      for (k in S.byPar) { var o = S.byPar[k].avg - k; if (S.byPar[k].n >= 4 && (!worst || o > worst.o)) worst = { p: +k, o: o }; }
      var others = Object.keys(S.byPar).filter(function (p) { return +p !== (worst && worst.p) && S.byPar[p].n >= 4; });
      if (worst && others.length && others.every(function (p) { return S.byPar[p].avg - p <= worst.o - 0.5; })) out.push({ key: 'par-' + worst.p, text: 'Par ' + worst.p + 's are the hardest: ' + (worst.o >= 0 ? '+' : '') + worst.o.toFixed(1) + ' a hole.' });
    }
    return out;
  }

  // ----- A handicap index (unofficial), worked out the way the World Handicap System does -----
  // The Rules of Handicapping (USGA and R&A), on his own rounds that have the tees' course rating
  // and slope (typed in from the scorecard):
  //   a score's differential is (113 ÷ slope) × (adjusted score − course rating), to a tenth,
  //   each hole counting at most a net double bogey: par + 2 + the strokes his course handicap
  //   gives him there (by the card's handicap row), or par + 5 before he has an index;
  //   the index is the average of the lowest differentials of his latest 20 scores (from 3
  //   scores, 54 holes, fewer of them, with an adjustment: HCP_TABLE), to a tenth, at most 54;
  //   a score 7 or more below the index before it takes 1 off his latest 20 differentials (10
  //   or more, 2); and from 20 scores the index climbs only half as fast past 3 above his lowest
  //   of the 365 days before, and never past 5 above it.
  // A 9-hole score (a round of 9 holes, or a whole nine of a round he stopped) is paired with his
  // next one into an 18-hole score: the scores and ratings added, the slopes averaged (the way
  // WHS paired nines until 2024). A round's rating and slope are the 18 holes' (the card's); a
  // nine's are its own when the round has them (nines, from the course list), else half the
  // rating and the same slope. Unofficial: from his rounds here only, without the day's playing
  // conditions (PCC).
  var HCP = { base: 113, last: 20, max: 54, holes: 54 };
  // scores in the record → [how many of the lowest differentials, the adjustment]
  var HCP_TABLE = { 3: [1, -2], 4: [1, -1], 5: [1, 0], 6: [2, -1], 7: [2, 0], 8: [2, 0], 9: [3, 0], 10: [3, 0], 11: [3, 0], 12: [4, 0], 13: [4, 0], 14: [4, 0],
    15: [5, 0], 16: [5, 0], 17: [6, 0], 18: [6, 0], 19: [7, 0], 20: [8, 0] };
  function tenth(v) { return Math.round(v * 10 + 1e-9) / 10; }
  function tenths(v) { return Math.round(v * 10); }  // a gap in tenths, for comparing without float dust
  function okRating(v) { return isNum(v) && v >= 40 && v <= 85; }
  function okSlope(v) { return isNum(v) && v >= 55 && v <= 155 && Math.round(v) === v; }
  function okHcp(v) { return isNum(v) && v >= 1 && v <= 18 && Math.round(v) === v; }
  // A nine's own course rating (half the 18 holes' range) and slope, and a round's or tees' nines
  // ({ front, back }), the ones that make sense, or null.
  function okNine(n) { return !!n && typeof n === 'object' && isNum(n.rating) && n.rating >= 20 && n.rating <= 42.5 && okSlope(n.slope); }
  function ninesOf(o) {
    var out = {};
    ['front', 'back'].forEach(function (k) { if (o && okNine(o[k])) out[k] = { rating: o[k].rating, slope: o[k].slope }; });
    return Object.keys(out).length ? out : null;
  }
  // Whether two nines add up to the 18 holes' numbers, as the USGA's do: the ratings to the
  // rating (within a tenth, for the rounding), the slopes' average to the slope (within a half).
  function ninesAddUp(rating, slope, n) {
    return !!n && okNine(n.front) && okNine(n.back) && Math.abs(tenths(n.front.rating + n.back.rating) - tenths(rating)) <= 1 && Math.abs((n.front.slope + n.back.slope) / 2 - slope) <= 0.5;
  }
  // A set of tees' numbers on the course list (js/courses.js: rating, slope, nines) when a round's
  // rating and slope are the same: { rating, slope, nines (or null) }; null when the tees have
  // none, or the round's are others (typed in from another card, or before a course was re-rated).
  function teeRate(tee, rating, slope) {
    if (!tee || !okRating(tee.rating) || !okSlope(tee.slope) || !isNum(rating) || tenths(rating) !== tenths(tee.rating) || slope !== tee.slope) return null;
    return { rating: tee.rating, slope: tee.slope, nines: ninesOf(tee.nines) };
  }
  // A course handicap: the strokes an index gives on the holes played (18, or 9 at half the
  // index), from their rating and par: index × slope ÷ 113 + (rating − par), to a whole stroke.
  function courseHandicap(index, slope, rating, par, holes) {
    if (!isNum(index) || !isNum(slope) || !isNum(rating) || !isNum(par)) return null;
    return Math.round(index * (holes === 9 ? 0.5 : 1) * slope / HCP.base + (rating - par));
  }
  // A course handicap on the holes played (nums) of a listed course (holes: its { n, par }), from
  // its tees' numbers (tee: rating, slope, nines): over a nine, from the nine's own when the tees
  // have them; otherwise the 18 holes' in proportion to the holes played (half over nine, a
  // little over one); without the tees' numbers, the index in proportion. → whole strokes, or null
  function playedHcp(index, tee, holes, nums) {
    var n = (nums || []).length;
    if (!isNum(index) || !n) return null;
    if (!tee || !okRating(tee.rating) || !okSlope(tee.slope)) return Math.round(index * n / 18);
    var par = function (xs) { return holes.filter(function (h) { return xs.indexOf(h.n) >= 0; }).reduce(function (t, h) { return t + h.par; }, 0); };
    var nine = n === 9 ? (nums.every(function (x) { return x <= 9; }) ? 'front' : nums.every(function (x) { return x >= 10; }) ? 'back' : null) : null;
    var own = nine && tee.nines && okNine(tee.nines[nine]) ? tee.nines[nine] : null;
    if (own) return courseHandicap(index, own.slope, own.rating, par(nums), 9);
    return Math.round((index * tee.slope / HCP.base + (tee.rating - par(holes.map(function (h) { return h.n; })))) * n / 18);
  }
  // The strokes a course handicap gives on each of the holes played, by the card's handicap row
  // (hcp: 1 the hardest), ranked among those holes (a front nine's 1, 3, … 17 are its 1st to
  // 9th): the handicap ÷ the holes on each, and one more on the hardest for the rest. A hole
  // without its hcp gets the most it could (rounded up), so its cap is never under the card's.
  function strokesOn(cards, ch) {
    var n = cards.length, base = Math.floor(ch / n), rest = ch - base * n;
    var known = cards.filter(function (c) { return okHcp(c.hcp); }).sort(function (a, b) { return a.hcp - b.hcp; });
    return cards.map(function (c) { var k = known.indexOf(c); return base + ((k < 0 ? rest > 0 : k < rest) ? 1 : 0); });
  }
  // The holes' adjusted score: each at most a net double bogey (par + 2 + its strokes), or par + 5
  // with no course handicap (before he has an index). → { gross, adjusted, capped: [{ n, score, max }] }
  function adjustedScore(cards, ch) {
    var st = isNum(ch) ? strokesOn(cards, ch) : null, out = { gross: 0, adjusted: 0, capped: [] };
    cards.forEach(function (c, i) {
      var sc = scoreOf(c), max = c.par + (st ? 2 + st[i] : 5);
      out.gross += sc;
      if (sc > max) out.capped.push({ n: c.n, score: sc, max: max });
      out.adjusted += Math.min(sc, max);
    });
    return out;
  }
  function differential(adjusted, rating, slope) { return tenth(HCP.base / slope * (adjusted - rating)); }
  // What a round gives the index: every one of 18 holes marked, an 18-hole score; else a whole
  // nine (holes 1–9 or 10–18: a round of 9, or one he stopped), a 9-hole score; null without
  // either, or without the tees' rating and slope.
  function hcpHoles(r) {
    if (!r || !Array.isArray(r.cards)) return null;
    var done = function (xs) { return xs.length > 0 && xs.every(function (c) { return holeParts(c).done; }); };
    var nine = function (lo) { var xs = r.cards.filter(function (c) { return c.n >= lo && c.n < lo + 9; }); return xs.length === 9 && done(xs) ? xs : null; };
    if (r.cards.length === 18 && done(r.cards)) return { holes: 18, cards: r.cards };
    var f = nine(1), xs = f || nine(10);
    return xs ? { holes: 9, nine: f ? 'front' : 'back', cards: xs } : null;
  }
  function hcpPart(r) {
    var h = hcpHoles(r);
    if (!h || !okRating(r.rating) || !okSlope(r.slope)) return null;
    var own = h.holes === 9 ? nineRate(r, h.nine) : null;
    return { round: r, holes: h.holes, nine: h.nine || null, cards: h.cards, rating: own ? own.rating : h.holes === 9 ? r.rating / 2 : r.rating, slope: own ? own.slope : r.slope, own: !!own,
      par: h.cards.reduce(function (t, c) { return t + c.par; }, 0) };
  }
  // A round's own numbers for one of its nines ('front' or 'back'): { rating, slope }, or null.
  function nineRate(r, nine) { var n = r && r.nines && r.nines[nine]; return okNine(n) ? { rating: n.rating, slope: n.slope } : null; }
  // Why a round doesn't count: 'holes' (neither 18 holes nor a whole nine marked), 'rating' (no
  // rating and slope), or null when it counts.
  function hcpWhy(r) { return !hcpHoles(r) ? 'holes' : !okRating(r.rating) || !okSlope(r.slope) ? 'rating' : null; }
  function dayNum(d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5; }
  // The index from a scoring record (oldest first): its latest 20 scores' lowest differentials
  // (less any exceptional-score reductions). → { v, used: [score], n, of, adj } or null
  function hcpIndex(scores) {
    var last = scores.slice(-HCP.last), t = HCP_TABLE[last.length];
    if (!t) return null;
    var low = last.slice().sort(function (a, b) { return (a.diff - a.esr) - (b.diff - b.esr); }).slice(0, t[0]);
    var avg = low.reduce(function (sum, x) { return sum + x.diff - x.esr; }, 0) / t[0];
    return { v: Math.min(HCP.max, tenth(avg + t[1])), used: low, n: t[0], of: last.length, adj: t[1] };
  }
  // Every score, oldest first, each with the index before it (which sets its caps), its
  // differential and the index after it; and the index now with the scores it's from.
  // → { index, scores: [{ date, ids, parts, gross, adjusted, rating, slope, diff, esr, before, after, capped }],
  //     used, n, of, adj, cap: { kind: 'soft' | 'hard', low (his lowest index of the year before), raw
  //     (the index without the cap) } or null, waiting: a 9-hole part with no pair yet, holes: the
  //     holes that count, need: holes to go }
  function handicap(rounds) {
    var parts = (rounds || []).map(hcpPart).filter(Boolean).sort(function (a, b) { return byDateId(a.round, b.round); });
    var scores = [], wait = null, index = null, hist = [];
    parts.forEach(function (p) {
      var ps = p.holes === 18 ? [p] : wait ? [wait, p] : null;
      // a nine waiting for its pair is capped with the index in effect the day it was played
      if (!ps) { wait = Object.assign({}, p, { index: index }); return; }
      if (p.holes === 9) wait = null;
      var before = index, sc = { date: p.round.date, ids: ps.map(function (x) { return x.round.id; }), before: before, gross: 0, adjusted: 0, rating: 0, capped: [], esr: 0, exceptional: 0 };
      sc.parts = ps.map(function (x) {
        var ch = courseHandicap(x.index !== undefined ? x.index : before, x.slope, x.rating, x.par, x.holes), a = adjustedScore(x.cards, ch);
        sc.gross += a.gross; sc.adjusted += a.adjusted; sc.rating += x.rating;
        a.capped.forEach(function (q) { sc.capped.push(Object.assign({ id: x.round.id }, q)); });
        return { id: x.round.id, date: x.round.date, holes: x.holes, nine: x.nine, ch: ch, gross: a.gross, adjusted: a.adjusted, par: x.par, rating: x.rating, slope: x.slope, own: x.own };
      });
      sc.slope = ps.length > 1 ? Math.round((ps[0].slope + ps[1].slope) / 2) : p.slope;
      sc.diff = differential(sc.adjusted, sc.rating, sc.slope);
      scores.push(sc);
      // an exceptional score: 7 or more below the index before it
      if (before !== null) {
        var drop = tenths(before - sc.diff), e = drop >= 100 ? 2 : drop >= 70 ? 1 : 0;
        if (e) { sc.exceptional = e; scores.slice(-HCP.last).forEach(function (x) { x.esr += e; }); }
      }
      var h = hcpIndex(scores), v = h ? h.v : null, d = dayNum(sc.date);
      // the caps, from 20 scores: against his lowest index of the 365 days before this score,
      // the one he carried into them included (an index stays in effect until it's revised)
      if (v !== null && scores.length >= HCP.last) {
        var inYear = hist.filter(function (x) { return x.day >= d - 365 && x.day < d; }), carried = hist.filter(function (x) { return x.day < d - 365; }).pop();
        var lows = inYear.concat(carried ? [carried] : []).map(function (x) { return x.v; });
        if (lows.length) {
          var lo = Math.min.apply(null, lows), raw = v;
          if (tenths(v - lo) > 30) { v = tenth(lo + 3 + (v - lo - 3) / 2); sc.cap = 'soft'; }
          if (tenths(v - lo) > 50) { v = tenth(lo + 5); sc.cap = 'hard'; }
          if (sc.cap) { sc.low = lo; sc.raw = raw; }
        }
      }
      sc.after = v;
      if (v !== null) hist.push({ day: d, v: v });
      index = v;
    });
    var h = hcpIndex(scores), holes = scores.length * 18 + (wait ? 9 : 0), last = scores[scores.length - 1];
    return { index: index, scores: scores, used: h ? h.used : [], n: h ? h.n : 0, of: h ? h.of : scores.length, adj: h ? h.adj : 0,
      cap: last && last.cap ? { kind: last.cap, low: last.low, raw: last.raw } : null,
      waiting: wait ? { id: wait.round.id, nine: wait.nine, date: wait.round.date } : null, holes: holes, need: index === null ? Math.max(0, HCP.holes - holes) : 0 };
  }

  // ----- GPS on the course: yards from the phone's position, which is never kept -----
  // A fix is { lat, lon } in degrees. How far apart two are, in yards: the haversine formula on a
  // sphere of the earth's mean radius (within a fraction of a yard over a shot).
  var EARTH_YDS = 6371008.8 / 0.9144;
  function gpsYds(a, b) {
    var r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * EARTH_YDS * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // A fix on a mapped course, in the map's yards east (x) and north (z) of its origin, the way
  // scripts/build-course-map.py puts OpenStreetMap's points there.
  function gpsLocal(origin, fix) {
    var kx = 111320 * Math.cos(origin.lat * Math.PI / 180) / 0.9144, ky = 110540 / 0.9144;
    return { x: (fix.lon - origin.lon) * kx, z: (fix.lat - origin.lat) * ky };
  }
  function inPoly(poly, p) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > p.z) !== (b[1] > p.z) && p.x < (b[0] - a[0]) * (p.z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  // The yards to the front, the middle and the back of a green (poly: its outline, [[x, z], ...];
  // mid: its middle) from p, along the line from p through the middle: where that line first
  // and last crosses the green's edge. Null on the green.
  function greenYds(poly, mid, p) {
    if (!poly || poly.length < 3 || inPoly(poly, p)) return null;
    var dx = mid.x - p.x, dz = mid.z - p.z, L = Math.sqrt(dx * dx + dz * dz), ts = [];
    if (!(L > 0)) return null;
    var ux = dx / L, uz = dz / L;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], den = ux * ez - uz * ex;
      if (Math.abs(den) < 1e-12) continue;
      var wx = a[0] - p.x, wz = a[1] - p.z, t = (wx * ez - wz * ex) / den, u = (wx * uz - wz * ux) / den;
      if (u >= 0 && u <= 1 && t > 0) ts.push(t);
    }
    return ts.length ? { front: Math.min.apply(null, ts), middle: L, back: Math.max.apply(null, ts) } : { front: L, middle: L, back: L };
  }
  // How far each club went on the course: the drives and a par 5's second shots he measured with
  // GPS (tee.gps, sec.gps: their yds are where the ball stopped), with the club he marked; not a
  // topped one, nor a drive with a penalty. → [{ club, n, avg, best, yds: [...], courses: [ids] }],
  // longest first.
  function clubYds(rounds) {
    var by = {};
    function add(club, yds, course) {
      if (!club || !isNum(yds) || yds <= 0) return;
      var e = by[club] || (by[club] = { club: club, yds: [], courses: [] });
      e.yds.push(yds);
      if (e.courses.indexOf(course || null) < 0) e.courses.push(course || null);
    }
    (rounds || []).forEach(function (r) {
      (r && Array.isArray(r.cards) ? r.cards : []).forEach(function (c) {
        if (!c) return;
        var t = c.tee, sc = c.sec;
        if (c.par >= 4 && t && t.gps && t.to !== 'short' && !teePen(c)) add(t.club, t.yds, r.course);
        if (c.par === 5 && sc && sc.gps && !sc.go && sc.to !== 'short') add(sc.club, sc.yds, r.course);
      });
    });
    return Object.keys(by).map(function (k) {
      var e = by[k];
      e.n = e.yds.length;
      e.avg = e.yds.reduce(function (x, v) { return x + v; }, 0) / e.n;
      e.best = Math.max.apply(null, e.yds);
      return e;
    }).sort(function (a, b) { return b.avg - a.avg; });
  }

  // Everyone's card for rounds played together: from each player's rounds (books: [{ id, name,
  // rounds }]), the one in this group, hole by hole. → { date, name, holes: [{ n, par, hcp }], cards:
  // [{ id, name, round, scores: { n: score }, holes, score, over, putts, greens }] } (in the books'
  // order; only the holes finished count, as on his own card), or null with nobody in it.
  function together(group, books) {
    var holes = {}, cards = [];
    if (!okGroup(group)) return null;
    (books || []).forEach(function (b) {
      var r = (b.rounds || []).filter(function (x) { return x && x.group === group && Array.isArray(x.cards); }).sort(function (x, y) { return String(x.updated || '') < String(y.updated || '') ? 1 : -1; })[0];
      if (!r) return;
      var o = { id: b.id, name: b.name, round: r, scores: {}, holes: 0, score: 0, over: 0, putts: 0, greens: 0 };
      r.cards.forEach(function (c) {
        if (!holes[c.n]) holes[c.n] = { n: c.n, par: c.par, hcp: okHcp(c.hcp) ? c.hcp : null };
        var p = holeParts(c);
        if (!p.done) return;
        o.scores[c.n] = p.score; o.holes++; o.score += p.score; o.over += p.over; o.putts += p.putts; o.greens += p.gir ? 1 : 0;
      });
      cards.push(o);
    });
    if (!cards.length) return null;
    return { date: cards[0].round.date, name: cards[0].round.name, holes: Object.keys(holes).map(function (n) { return holes[n]; }).sort(function (a, b) { return a.n - b.n; }), cards: cards };
  }

  // A round's card checked (for a copy saved anywhere but this page): messages for what's wrong.
  // Things that don't add up but still have a meaning the page reads (a penalty off the tee with
  // no stroke for it counts no penalty; a drive on a par 3 doesn't count; an approach marked off
  // the green with nothing played after it counts as on) go in warns when it's given (the data
  // check prints them as warnings), otherwise with the rest.
  function check(r, warns) {
    var errs = [], warn = Array.isArray(warns) ? warns : errs;
    if (!r || typeof r !== 'object') return ['not a round'];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) errs.push('date should be YYYY-MM-DD');
    if (!Array.isArray(r.cards) || !r.cards.length) errs.push('no holes');
    if (r.group != null && !okGroup(r.group)) errs.push('group (the rounds played together share it) should be like g-20261226-ab12');
    if (r.rating != null && !okRating(r.rating)) errs.push('rating should be the tees’ course rating for 18 holes (40 to 85)');
    if (r.slope != null && !okSlope(r.slope)) errs.push('slope should be a whole number from 55 to 155');
    if ((r.rating == null) !== (r.slope == null)) warn.push('a course rating without a slope, or a slope without a rating: it doesn’t count toward the handicap');
    if (r.nines != null) {
      var nn = r.nines, keys = nn && typeof nn === 'object' && !Array.isArray(nn) ? Object.keys(nn) : null;
      if (!keys || !keys.length || keys.some(function (k) { return (k !== 'front' && k !== 'back') || !okNine(nn[k]); })) errs.push('nines should be { front, back }, each a nine’s own course rating (20 to 42.5) and whole-number slope (55 to 155)');
      else if (!okRating(r.rating) || !okSlope(r.slope)) warn.push('the nines’ ratings without the 18 holes’ rating and slope: they don’t count');
      else if (nn.front && nn.back && !ninesAddUp(r.rating, r.slope, nn)) warn.push('the nines don’t add up to the 18 holes’ rating and slope (the ratings to ' + r.rating + ', the slopes’ average to ' + r.slope + ')');
    }
    (r.cards || []).forEach(function (c) {
      var w = 'hole ' + c.n + ': ';
      if (!(c.par >= 3 && c.par <= 6)) errs.push(w + 'par should be 3 to 6');
      if (c.putts != null && !(Number.isInteger(c.putts) && c.putts >= 0 && c.putts <= 9)) errs.push(w + 'putts should be 0 to 9');
      ['chips', 'sand', 'pen'].forEach(function (k) { if (c[k] != null && !(Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= 9)) errs.push(w + k + ' should be 0 to 9'); });
      if (c.score != null && !(Number.isInteger(c.score) && c.score >= 1 && c.score <= 20)) errs.push(w + 'score should be 1 to 20');
      if (isNum(c.score) && c.putts == null) warn.push(w + 'a score but no putts, so the hole doesn’t count');
      if (c.extra != null && !(Number.isInteger(c.extra) && c.extra >= 3 - c.par && c.extra <= 9)) errs.push(w + 'extra full shots should be ' + (3 - c.par) + ' to 9');
      if (c.hcp != null && !okHcp(c.hcp)) errs.push(w + 'hcp (the card’s handicap row) should be 1 to 18');
      if (c.fix != null && !(Array.isArray(c.fix) && c.fix.length && c.fix.every(function (k) { return FIX.indexOf(k) >= 0; }))) errs.push(w + 'fix lists the numbers he changed from the course list’s: par, yds or hcp');
      var p = holeParts(c);
      if (p.done && p.full < 1) errs.push(w + 'the score is less than the putts, chips, bunker shots and penalties marked');
      if (c.tee && c.tee.to && !/^(fairway|left|right|short)$/.test(c.tee.to)) errs.push(w + 'the drive went ' + c.tee.to + '?');
      if (c.tee && c.tee.pen && !/^(water|ob|lost|both)$/.test(c.tee.pen)) errs.push(w + 'the penalty off the tee is ' + c.tee.pen + '?');
      if (c.par >= 4 && teePens(c) > n0(c.pen)) warn.push(w + 'a penalty off the tee (' + c.tee.pen + ') but no penalty stroke for it, so it counts none');
      if (c.par < 4 && c.tee) warn.push(w + 'a drive marked on a par 3 (it doesn’t count)');
      if (c.sec && c.par !== 5) warn.push(w + 'a second shot marked on a par ' + c.par + ' (only a par 5 has one)');
      if (c.sec && c.sec.to && !/^(fairway|left|right|short)$/.test(c.sec.to)) errs.push(w + 'the second shot went ' + c.sec.to + '?');
      if (p.done && c.app && c.app.to && c.app.to !== 'green' && !c.app.holed && !n0(c.chips) && !n0(c.sand) && p.putts === 0) warn.push(w + 'the approach is marked off the green but nothing was played after it, so it counts as on');
      if (c.app && c.app.to && c.app.to !== 'green' && c.app.to !== 'miss' && MISS.indexOf(c.app.to) < 0) errs.push(w + 'the approach went ' + c.app.to + '?');
    });
    return errs;
  }


  // ----- Rounds saved in the player's data file ("stat_book_rounds"), so every phone has them -----
  // A round as it's saved there: the round and its cards, without the page's own state (the
  // hole he's on, whether it's open) and without empty values (null, false, '', {}). Numbers
  // stay, 0 included: 0 putts is a hole-out.
  // Its fields in this order, then any others it has (a field added later is kept, never dropped).
  var ROUND_KEYS = ['v', 'id', 'date', 'group', 'course', 'name', 'tee', 'teeName', 'rating', 'slope', 'nines', 'updated', 'cards'];
  var ROUND_STATE = ['idx', 'done', 'reopened'];
  function compact(o) {
    var out = {};
    Object.keys(o).forEach(function (k) {
      var v = o[k];
      if (v == null || v === false || v === '') return;
      if (typeof v === 'object' && !Array.isArray(v)) { v = compact(v); if (!Object.keys(v).length) return; }
      if (typeof v === 'number' && !Number.isInteger(v)) v = Math.round(v * 1000) / 1000;  // a tap on a drawing
      out[k] = v;
    });
    return out;
  }
  function cleanRound(r) {
    var out = {};
    r = r || {};
    ROUND_KEYS.concat(Object.keys(r).filter(function (k) { return ROUND_KEYS.indexOf(k) < 0 && ROUND_STATE.indexOf(k) < 0 && k.charAt(0) !== '_'; })).forEach(function (k) {
      var v = r[k];
      if (k === 'cards') v = (Array.isArray(v) ? v : []).map(function (c) { return compact(c || {}); });
      else if (v && typeof v === 'object' && !Array.isArray(v)) { v = compact(v); if (!Object.keys(v).length) return; }
      if (v == null || v === '' || v === false) return;
      out[k] = v;
    });
    return out;
  }
  // Enough of a round to show it: an id, a date and holes with their pars.
  function okRound(r) {
    return !!r && typeof r === 'object' && typeof r.id === 'string' && !!r.id && /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') &&
      Array.isArray(r.cards) && r.cards.length > 0 && r.cards.every(function (c) { return c && isNum(c.n) && isNum(c.par); });
  }
  // ----- A card one phone kept for somebody else -----
  // The round as it goes to them, and as theirs reads one that comes: only what a round has, in the same order every
  // time, and nothing else (a note typed on a hole stays where it was typed). What comes was written by somebody
  // else's phone, so nothing's taken as it is. Null when it isn't a card: no id or day, holes out of order, a number
  // that can't be (a wrong score is worse than none), or no hole finished. A detail that can't be, such as a club
  // nobody makes, is left out. course(id): the course list's, or null; one the page hasn't got is a course by name.
  var CLUB = /^(Driver|[2-9]w|[1-7]hy|[1-9]i|PW|GW|AW|SW|LW|\d{2}°)$/, LAND = ['fairway', 'left', 'right', 'short'];
  function box(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function str(v, most) { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : ''; }
  function whole(v, a, b) { return Number.isInteger(v) && v >= a && v <= b; }
  function dayOk(d) { var t = /^20\d\d-\d\d-\d\d$/.test(d) ? new Date(d + 'T00:00:00Z') : null; return !!t && !isNaN(t) && t.toISOString().slice(0, 10) === d; }
  function holeOf(c) {
    c = box(c);
    if (!whole(c.n, 1, 18) || !whole(c.par, 3, 6)) return null;
    var o = { n: c.n, par: c.par }, wrong = false;
    var count = function (k, a, b) { if (c[k] == null) return; if (whole(c[k], a, b)) o[k] = c[k]; else wrong = true; };
    // one shot's details: what's one of a few words, what's between two numbers, and its flags
    var shot = function (k, words, nums, flags) {
      var from = box(c[k]), to = {};
      Object.keys(words).forEach(function (w) { if (words[w].indexOf(from[w]) >= 0) to[w] = from[w]; });
      Object.keys(nums).forEach(function (n) { if (isNum(from[n]) && Math.abs(from[n]) <= Math.abs(nums[n]) && (nums[n] < 0 || from[n] >= 0)) to[n] = Math.round(from[n] * 1000) / 1000; });
      if (typeof from.club === 'string' && CLUB.test(from.club)) to.club = from.club;
      Object.keys(flags).forEach(function (g) { if (from[g]) to[g] = flags[g]; });
      if (Object.keys(to).length) o[k] = to;
    };
    if (whole(c.yds, 1, 999)) o.yds = c.yds;
    if (okHcp(c.hcp)) o.hcp = c.hcp;
    var fix = FIX.filter(function (k) { return Array.isArray(c.fix) && c.fix.indexOf(k) >= 0; });
    if (fix.length) o.fix = fix;
    ['putts', 'chips', 'sand', 'pen'].forEach(function (k) { count(k, 0, 9); });
    count('extra', 3 - c.par, 9);
    count('score', 1, 20);
    if (isNum(c.first) && c.first > 0 && c.first <= 150) o.first = c.first;
    shot('set', {}, {}, { chips: 1, sand: 1 });
    // (x and y are where he tapped on the drawing, from its middle: either way)
    if (c.par >= 4) shot('tee', { to: LAND, pen: ['water', 'ob', 'lost', 'both'] }, { x: -1, yds: 500 }, { re: 1, gps: 1 });
    if (c.par === 5) shot('sec', { to: LAND }, { x: -1, yds: 500 }, { go: true, gps: 1 });
    shot('app', { to: ['green', 'miss'].concat(MISS) }, { x: -3, y: -3, yds: 700 }, { sand: true, holed: true });
    return wrong ? null : o;
  }
  function cardOf(x, course) {
    x = box(x);
    var cards = (Array.isArray(x.cards) ? x.cards : []).map(holeOf), at = typeof x.course === 'string' && course ? course(x.course) : null;
    var tee = at ? at.tees.filter(function (t) { return t.id === x.tee; })[0] : null, nn = ninesOf(box(x.nines)), r = { v: 2 };
    if (typeof x.id !== 'string' || !/^r-\d{8}-[a-z0-9-]{1,40}$/.test(x.id) || !dayOk(str(x.date, 10)) || !cards.length || cards.length > 18) return null;
    if (cards.some(function (c, i) { return !c || (i > 0 && c.n <= cards[i - 1].n); })) return null;
    r.id = x.id;
    r.date = str(x.date, 10);
    if (okGroup(x.group)) r.group = x.group;
    if (at) r.course = at.id;
    r.name = at ? at.name : str(x.name, 60) || 'A course';
    if (tee) r.tee = tee.id;
    if (tee || str(x.teeName, 24)) r.teeName = tee ? tee.name : str(x.teeName, 24);
    if (okRating(x.rating) && okSlope(x.slope)) { r.rating = x.rating; r.slope = x.slope; if (nn) r.nines = nn; }
    if (typeof x.updated === 'string' && /^20\d\d-\d\d-\d\dT[\d:.]{5,15}Z$/.test(x.updated)) r.updated = x.updated;
    r.cards = cards;
    return cards.some(function (c) { return holeParts(c).done; }) && !check(r, []).length ? r : null;
  }
  // Whether two copies of a round say the same: the day, the tees and every hole (not when each was changed, or a
  // rating he's put on his).
  function sameCard(a, b, course) {
    var say = function (r) { var c = cardOf(cleanRound(r), course); return c ? JSON.stringify([c.date, c.tee || c.teeName, c.cards]) : ''; }, s = say(a);
    return !!s && s === say(b);
  }

  // A round from the file, for the page: finished, unless this phone has it open to change a hole.
  function fromFile(f, mine) {
    var r = JSON.parse(JSON.stringify(f));
    r.done = mine ? mine.done !== false : true;
    r.idx = mine && isNum(mine.idx) ? mine.idx : 0;
    if (mine && mine.reopened) r.reopened = true;
    return r;
  }
  // Rounds deleted, as the file keeps them ("stat_book_deleted": [{ id, at }], at the time of the
  // delete), so a delete and a change on two phones are settled by which came later: { id: at }.
  function tombs(list) {
    var t = {};
    (Array.isArray(list) ? list : []).forEach(function (d) { if (d && typeof d.id === 'string' && typeof d.at === 'string' && !(t[d.id] >= d.at)) t[d.id] = d.at; });
    return t;
  }
  // This phone's rounds after reading the file. s = { rounds, cur, pending: { id: 1 }, gone: [id] }:
  // pending are rounds changed here and not saved to the file yet, gone the ones deleted here.
  // The file's copy wins for the rest; a round changed here keeps this phone's copy unless the
  // file's was changed later (on another phone); a round the file no longer has was deleted on
  // another phone, unless it's waiting to go up or is the one being played, and wasn't deleted
  // (fileDeleted, the file's stat_book_deleted) after this phone last changed it. Returns
  // { rounds, pending, gone }.
  function mergeRounds(s, fileRounds, fileDeleted) {
    var pending = Object.assign({}, s.pending || {}), gone = (s.gone || []).slice(), mine = {}, seen = {}, out = [], tomb = tombs(fileDeleted);
    (s.rounds || []).forEach(function (r) { if (r && r.id) mine[r.id] = r; });
    (Array.isArray(fileRounds) ? fileRounds : []).forEach(function (f) {
      if (!okRound(f) || seen[f.id] || gone.indexOf(f.id) >= 0) return;
      seen[f.id] = true;
      var m = mine[f.id];
      if (m && pending[f.id]) {
        if (String(f.updated || '') > String(m.updated || '')) { delete pending[f.id]; out.push(fromFile(f, m)); } else out.push(m);
        return;
      }
      out.push(fromFile(f, m));
    });
    (s.rounds || []).forEach(function (r) {
      if (!r || !r.id || seen[r.id]) return;
      if (!(pending[r.id] || (r.id === s.cur && !r.done))) return;
      if (tomb[r.id] && tomb[r.id] >= String(r.updated || '')) { delete pending[r.id]; return; }  // deleted on another phone after this one's change
      out.push(r);
    });
    return { rounds: out, pending: pending, gone: gone };
  }
  function byDateId(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }
  // This phone's finished rounds (puts) and deletions (dels: { id, at }, or an id deleted before
  // deletes were timed) written into a parsed data file: a new object, its rounds in date order,
  // "stat_book_rounds" placed before "sessions" when it's new, and each delete kept in
  // "stat_book_deleted" with its time; null when nothing would change. Whichever came later
  // wins: a copy in the file changed later than this phone's is left as it is, a round changed
  // on another phone after this phone deleted it stays, and a round deleted after this phone's
  // change isn't put back.
  function applyRounds(fileObj, puts, dels) {
    if (!fileObj || typeof fileObj !== 'object') return null;
    var before = Array.isArray(fileObj.stat_book_rounds) ? fileObj.stat_book_rounds : [], byId = {}, order = [];
    var tombBefore = Array.isArray(fileObj.stat_book_deleted) ? fileObj.stat_book_deleted : [], tomb = tombs(tombBefore);
    before.forEach(function (r) { if (r && typeof r.id === 'string' && !byId[r.id]) { byId[r.id] = r; order.push(r.id); } });
    (dels || []).forEach(function (d) {
      var id = typeof d === 'string' ? d : d && d.id, at = d && typeof d === 'object' && typeof d.at === 'string' ? d.at : '';
      if (!id) return;
      if (at && byId[id] && String(byId[id].updated || '') > at) return;
      delete byId[id];
      if (at && !(tomb[id] >= at)) tomb[id] = at;
    });
    (puts || []).forEach(function (r) {
      if (!okRound(r)) return;
      var c = cleanRound(r), old = byId[c.id];
      if (old && String(old.updated || '') > String(c.updated || '')) return;
      if (!old && tomb[c.id] && tomb[c.id] >= String(c.updated || '')) return;
      delete tomb[c.id];
      if (!old && order.indexOf(c.id) < 0) order.push(c.id);
      byId[c.id] = c;
    });
    var list = order.filter(function (id) { return byId[id]; }).map(function (id) { return byId[id]; }).sort(byDateId);
    var gone = Object.keys(tomb).sort(function (a, b) { return tomb[a] < tomb[b] ? -1 : tomb[a] > tomb[b] ? 1 : a < b ? -1 : 1; }).map(function (id) { return { id: id, at: tomb[id] }; });
    var sameRounds = 'stat_book_rounds' in fileObj ? JSON.stringify(list) === JSON.stringify(before) : !list.length;
    var sameGone = 'stat_book_deleted' in fileObj ? JSON.stringify(gone) === JSON.stringify(tombBefore) : !gone.length;
    if (sameRounds && sameGone) return null;
    var out = {}, placed = false;
    var put = function () { out.stat_book_rounds = list; if (gone.length || 'stat_book_deleted' in fileObj) out.stat_book_deleted = gone; placed = true; };
    Object.keys(fileObj).forEach(function (k) {
      if (k === 'stat_book_deleted') return;
      if (k === 'stat_book_rounds') { put(); return; }
      if (k === 'sessions' && !placed) put();
      out[k] = fileObj[k];
    });
    if (!placed) put();
    return out;
  }

  return { FAIRWAY: FAIRWAY, MISS: MISS, SIDE_AT: SIDE_AT, PART_NAMES: PART_NAMES, driveZone: driveZone, greenZone: greenZone, missParts: missParts, newRound: newRound, fixHole: fixHole, courseHoles: courseHoles,
    autoScore: autoScore, scoreOf: scoreOf, ownExtra: ownExtra, againShot: againShot, unsaid: unsaid, leastScore: leastScore, settle: settle, setScore: setScore, setPutts: setPutts, clearScore: clearScore, stepScore: stepScore, setGreen: setGreen,
    newGroup: newGroup, okGroup: okGroup, together: together, setTees: setTees, appYds: appYds, teePen: teePen, setTeePen: setTeePen, setSec: setSec, setPar: setPar, holeParts: holeParts, stats: stats, lately: lately, LONG: LONG, PEER_AT: PEER_AT, PEERS: PEERS, PEER_FAIRWAYS: PEER_FAIRWAYS, PEER_SAYS: PEER_SAYS, peerAvg: peerAvg, peerLike: peerLike, peerRounds: peerRounds, peerOf: peerOf, against: against, PEER_HOLES: ENOUGH, peerMost: peerMost, peerName: peerName, peerNum: peerNum, peerIs: peerIs, peerBrief: peerBrief, peerLead: peerLead, weakness: weakness, callouts: callouts, check: check, pct: pct,
    cleanRound: cleanRound, okRound: okRound, mergeRounds: mergeRounds, applyRounds: applyRounds, cardOf: cardOf, sameCard: sameCard,
    HCP: HCP, HCP_TABLE: HCP_TABLE, okRating: okRating, okSlope: okSlope, okHcp: okHcp, okNine: okNine, ninesAddUp: ninesAddUp, teeRate: teeRate, nineRate: nineRate,
    courseHandicap: courseHandicap, playedHcp: playedHcp, strokesOn: strokesOn, adjustedScore: adjustedScore,
    differential: differential, hcpHoles: hcpHoles, hcpWhy: hcpWhy, handicap: handicap,
    gpsYds: gpsYds, gpsLocal: gpsLocal, greenYds: greenYds, clubYds: clubYds };
});
