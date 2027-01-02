// GolfRecords: his rounds in the Game as his account keeps them (game_rounds), and a course's records, worked out from
// them: the best score, the longest drive and the closest to the pin. No DOM: the tests and scripts/check-data.js load
// it too.
//
// A round: { id, date, time, course, tee, holes, scores, par, how, drives, pins, swiped, easy, with }.
//   id       the day it was started and its seed (GolfGame.newRound), so one that's saved twice is still one, and
//            everybody's in a game together have the same
//   holes    the holes that were picked; scores: what he made, from the first of them on, so fewer when he stopped early
//   par      the par of the holes he finished
//   how      the ways its shots were hit, in the order first used: 'live' (real balls), 'swing', 'meter'
//   drives   { hole: yds }, the tee shots on a par 4 or 5 that finished in the fairway (GolfGame.driveOf)
//   pins     { hole: ft }, the ones that stopped on a par 3's green (GolfGame.pinOf); 0 for a hole in one
//   swiped   in a round hit both ways, which of those weren't real balls; easy: with more room for error
//   with     who else was playing, by the names on that phone
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./game.js'));
  else root.GolfRecords = factory(root.GolfGame);
})(typeof self !== 'undefined' ? self : this, function (GM) {
  'use strict';
  var KEEP = 400;   // rounds kept in the data file (and any older one that still has a record of his)
  var HOW = { live: 1, swing: 1, meter: 1 }, DATE = /^\d{4}-\d{2}-\d{2}$/, CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
  var SETS = [['all', '18 holes', 1, 18], ['front', 'Front 9', 1, 9], ['back', 'Back 9', 10, 18]];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function whole(v, a, b) { return isNum(v) && v % 1 === 0 && v >= a && v <= b; }
  function obj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function total(a) { return a.reduce(function (n, v) { return n + v; }, 0); }
  function from(a, b) { var out = []; for (var n = a; n <= b; n++) out.push(n); return out; }
  // Which of the sets he can pick these holes are, as SETS has it, or null (one hole, say).
  function setOf(holes) { return SETS.filter(function (s) { return holes.join() === from(s[2], s[3]).join(); })[0] || null; }

  // ----- A round as it's kept -----
  // Its id. round: the Game's own; day: when it's saved, for one from before they said when they were started.
  function idOf(round, day) { return (DATE.test(round.started || '') ? round.started : day || '') + '-' + (isNum(round.seed) ? round.seed : 0).toString(36); }
  function byHand(x) { return x && x.kind && x.kind !== 'putt'; }
  // A round the Game has finished, or as far as it got; null when there's nothing in it to keep. round: the Game's own
  // (GolfGame.newRound's, with its shots). o: { date, time, with, holes: how many of them count, when it isn't all he did }.
  function keep(round, o) {
    var all = round.cards, most = isNum(o.holes) ? o.holes : all.length, cards = [], drives = {}, pins = {}, how = [], swiped = [];
    for (var i = 0; i < all.length && i < most && all[i].done && isNum(all[i].score); i++) cards.push(all[i]);
    var shots = cards.reduce(function (a, c) { return a.concat(c.shots || []); }, []);
    // (played on another phone or computer of his, which keeps it: this one only has how it went)
    if (!cards.length || (shots.length && !shots.some(function (x) { return x.kind; }))) return null;
    shots.filter(byHand).forEach(function (x) { var h = HOW[x.kind] ? x.kind : 'swing'; if (how.indexOf(h) < 0) how.push(h); });
    if (!how.length) how.push(HOW[round.mode] ? round.mode : 'swing');
    cards.forEach(function (c) {
      var d = GM.driveOf(c), p = GM.pinOf(c);
      if (isNum(d) && Math.round(d) > 0) drives[c.n] = Math.round(d);
      if (isNum(p)) pins[c.n] = p === 0 ? 0 : Math.max(1, Math.round(p));
      if ((c.n in drives || c.n in pins) && how.length > 1 && how.indexOf('live') >= 0 && c.shots[0].kind !== 'live') swiped.push(c.n);
    });
    var r = { id: idOf(round, o.date), date: o.date };
    if (o.time) r.time = o.time;
    Object.assign(r, { course: round.course, tee: round.tee, holes: all.map(function (c) { return c.n; }), scores: cards.map(function (c) { return c.score; }), par: total(cards.map(function (c) { return c.par; })), how: how });
    if (Object.keys(drives).length) r.drives = drives;
    if (Object.keys(pins).length) r.pins = pins;
    if (swiped.length) r.swiped = swiped;
    if (round.easy && how.join() !== 'live') r.easy = true;
    if (o.with && o.with.length) r.with = o.with.slice();
    return trouble(r) ? null : r;
  }
  // The list each phone kept by itself before they went into his account, newest first ({ date, course, tee, holes (how
  // many), label, strokes, par, scores, mode, modes, with }), as rounds to save, oldest first. It had no drives; rounds:
  // the ones over that the phone still has whole, whose drives come too, each of them for the newest on the list that's the
  // same. An id says what's in it, because two phones can have one each from the same day. One that can't be read is left out.
  function before(list, rounds) {
    var left = (rounds || []).filter(function (q) { return q && Array.isArray(q.cards); }), day = Object.create(null);
    return (Array.isArray(list) ? list : []).map(function (x) {
      var m = obj(x) && Array.isArray(x.scores) && x.scores.length ? /^(?:\d+ of )?(?:(18 holes)|(Front 9)|(Back 9)|Hole (\d+))$/.exec(x.label || (x.holes === 18 ? '18 holes' : '')) : null;
      if (!m) return null;
      var holes = m[1] ? from(1, 18) : m[2] ? from(1, 9) : m[3] ? from(10, 18) : [Number(m[4])], at = left.findIndex(function (q) {
        return q.course === x.course && q.tee === x.tee && q.cards.map(function (c) { return c.n; }).join() === holes.join() && q.cards.slice(0, x.scores.length).map(function (c) { return c.score; }).join() === x.scores.join();
      });
      return { x: x, holes: holes, whole: at < 0 ? null : left.splice(at, 1)[0] };
    }).filter(Boolean).reverse().map(function (o) {
      var x = o.x, n = day[x.date] = (day[x.date] || 0) + 1, r = o.whole ? keep(o.whole, { date: x.date, holes: x.scores.length, with: x.with }) : null;
      if (r) return r;
      var how = (Array.isArray(x.modes) ? x.modes : [x.mode]).filter(function (h) { return HOW[h]; });
      r = { id: ['old', x.date, (n < 10 ? '0' : '') + n, tag([x.course, x.tee, o.holes.join(), x.scores.join()].join('/'))].join('-'), date: x.date, course: x.course, tee: x.tee, holes: o.holes, scores: x.scores, par: x.par, how: how.length ? how : ['swing'] };
      if (Array.isArray(x.with) && x.with.length) r.with = x.with;
      return r;
    }).filter(function (r) { return !trouble(r); });
  }
  // A short name made from some words: the same words always give the same one.
  function tag(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }
  // What's wrong with one, in words, or ''.
  function trouble(r) {
    if (!obj(r) || typeof r.id !== 'string' || !r.id) return 'needs an id';
    if (!DATE.test(r.date || '')) return 'needs a date, YYYY-MM-DD';
    if (r.time != null && !CLOCK.test(r.time)) return 'has a time that isn’t HH:MM';
    if (typeof r.course !== 'string' || !/^[a-z0-9-]+$/.test(r.course)) return 'needs its course';
    if (typeof r.tee !== 'string' || !r.tee) return 'needs its tees';
    var h = r.holes, s = r.scores, n = Array.isArray(s) ? s.length : 0;
    if (!Array.isArray(h) || !h.length || !h.every(function (v, i) { return whole(v, 1, 18) && h.indexOf(v) === i; })) return 'needs its holes, each 1 to 18 and only once';
    if (!n || n > h.length || !s.every(function (v) { return whole(v, 1, 20); })) return 'needs a score for each hole he finished, and no more than were picked';
    if (!whole(r.par, 3 * n, 6 * n)) return 'needs the par of the holes he finished';
    if (!Array.isArray(r.how) || !r.how.length || !r.how.every(function (x) { return HOW[x] === 1; })) return 'needs how it was hit: live, swing or meter';
    var did = h.slice(0, n), on = function (o, a, b) { return o == null || (obj(o) && Object.keys(o).every(function (k) { return did.indexOf(Number(k)) >= 0 && whole(o[k], a, b); })); };
    if (!on(r.drives, 1, 600)) return 'has a drive that isn’t a hole he finished and a distance in yards';
    if (!on(r.pins, 0, 300)) return 'has a shot at a pin that isn’t a hole he finished and a distance in feet';
    if (r.swiped != null && !(Array.isArray(r.swiped) && r.swiped.every(function (v) { return did.indexOf(v) >= 0; }))) return 'has a hole in swiped that he didn’t finish';
    if (r.with != null && !(Array.isArray(r.with) && r.with.every(function (v) { return typeof v === 'string' && v && v.length < 60; }))) return 'has somebody in with that isn’t a name';
    return '';
  }

  // ----- In the data file: game_rounds, oldest first -----
  function order(a, b) { var k = function (r) { return r.date + ' ' + (r.time || '') + ' '; }; return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }
  function good(list) { return (Array.isArray(list) ? list : []).filter(function (r) { return !trouble(r); }); }
  function size(o) { return Object.keys(o || {}).length; }
  // The file's rounds and this phone's together, oldest first, each once, less the ones deleted (ids). Of two that are the
  // same round, the one with more in it: played on two phones, each has what was hit there.
  function merge(a, b, gone) {
    var by = Object.create(null), much = function (r) { return r.scores.length * 100 + size(r.drives) + size(r.pins); };
    good(a).concat(good(b)).forEach(function (r) { if (!by[r.id] || much(r) > much(by[r.id])) by[r.id] = r; });
    (gone || []).forEach(function (id) { delete by[id]; });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(order);
  }
  // The newest KEEP, and any older one that one of his records at a course is from.
  function trim(list) {
    var over = list.length - KEEP, hold = Object.create(null), at = {};
    if (over <= 0) return list;
    list.forEach(function (r) { at[r.course] = 1; });
    Object.keys(at).forEach(function (c) { records([{ id: '', rounds: list }], c).forEach(function (x) { hold[x.round.id] = true; }); });
    return list.filter(function (r) { return over <= 0 || hold[r.id] || over-- <= 0; });
  }
  // The data file with these rounds in it and those deleted (a new object), or null when it's like that already. One in
  // it that this page can't read (a newer page's, say) stays as it is.
  function put(file, rounds, gone) {
    var had = Array.isArray(file.game_rounds) ? file.game_rounds : [], out = {}, placed = false;
    var odd = had.filter(function (r) { return trouble(r) && !(obj(r) && (gone || []).indexOf(r.id) >= 0); }), next = odd.concat(trim(merge(had, rounds, gone)));
    if (JSON.stringify(next) === JSON.stringify(had)) return null;
    Object.keys(file).forEach(function (k) {
      if (k === 'game_rounds' || (k === 'sessions' && !placed)) { out.game_rounds = next; placed = true; }
      if (k !== 'game_rounds') out[k] = file[k];
    });
    if (!placed) out.game_rounds = next;
    return out;
  }

  // ----- What a round came to -----
  function strokes(r) { return total(r.scores); }
  function toPar(r) { return strokes(r) - r.par; }
  function done(r) { return r.scores.length === r.holes.length; }
  // Whether every shot in it was a real ball.
  function real(r) { return r.how.join() === 'live'; }
  // "18 holes", "Front 9", "Hole 7", or "7 of 18 holes" when that's as far as he got.
  function label(r) { var s = setOf(r.holes), name = s ? s[1] : r.holes.length === 1 ? 'Hole ' + r.holes[0] : r.holes.length + ' holes'; return done(r) ? name : r.scores.length + ' of ' + name; }
  // The best tee shots in it: { drive: [hole, yds], pin: [hole, ft] }, each null without one.
  function best(r) {
    var top = function (o, low) { return Object.keys(o || {}).map(function (k) { return [Number(k), o[k]]; }).reduce(function (b, x) { return !b || (low ? x[1] < b[1] : x[1] > b[1]) ? x : b; }, null); };
    return { drive: top(r.drives), pin: top(r.pins, true) };
  }

  // ----- A course's records -----
  // people: [{ id, rounds }]; course: its id; tees: its tees' ids, longest first. Rounds hit with real balls and the ones
  // swung on a phone are kept apart, and so is a best score from each set of tees, over 18 holes and over each nine. Every
  // drive and every shot at a pin counts, whatever he was playing. Whoever did it first has it until it's beaten.
  // → [{ real, what: 'score', 'drive' or 'pin', set, tee, n (the hole), v, who (his id), round }], in the order they're shown.
  function records(people, course, tees) {
    var best = Object.create(null), rank = function (x) { return (x.real ? 0 : 1000) + ({ score: 0, drive: 500, pin: 501 })[x.what] + (x.set ? SETS.map(function (s) { return s[0]; }).indexOf(x.set) * 50 + ((tees || []).indexOf(x.tee) + 1 || 40) : 0); };
    var take = function (x) { var k = [x.real, x.what, x.set, x.tee].join(), was = best[k]; if (!was || (x.what === 'drive' ? x.v > was.v : x.v < was.v)) best[k] = x; };
    var all = [];
    people.forEach(function (p) { p.rounds.forEach(function (r) { if (r.course === course) all.push({ who: p.id, round: r }); }); });
    all.sort(function (a, b) { return order(a.round, b.round); }).forEach(function (q) {
      var r = q.round, set = setOf(r.holes), by = function (n) { return r.how.indexOf('live') >= 0 && (r.swiped || []).indexOf(Number(n)) < 0; };
      if (set && done(r)) take({ real: real(r), what: 'score', set: set[0], tee: r.tee, n: 0, v: strokes(r), who: q.who, round: r });
      Object.keys(r.drives || {}).forEach(function (n) { take({ real: by(n), what: 'drive', set: '', tee: '', n: Number(n), v: r.drives[n], who: q.who, round: r }); });
      Object.keys(r.pins || {}).forEach(function (n) { take({ real: by(n), what: 'pin', set: '', tee: '', n: Number(n), v: r.pins[n], who: q.who, round: r }); });
    });
    return Object.keys(best).map(function (k) { return best[k]; }).sort(function (a, b) { return rank(a) - rank(b); });
  }
  // The records that a round has just set (everybody's in a game together have its id), against every one before it.
  // → [{ now, was }], was: the one it beat, or null when there wasn't one.
  function news(people, id, tees) {
    var mine = [], pick = function (test) { return people.map(function (p) { return { id: p.id, rounds: p.rounds.filter(test) }; }); };
    people.forEach(function (p) { p.rounds.forEach(function (r) { if (r.id === id) mine.push(r); }); });
    if (!mine.length) return [];
    var last = mine.slice().sort(order).pop(), past = function (r) { return r.id !== id && order(r, last) < 0; }, same = function (a) { return [a.real, a.what, a.set, a.tee].join(); };
    var was = records(pick(past), last.course, tees);
    return records(pick(function (r) { return r.id === id || past(r); }), last.course, tees).filter(function (x) { return x.round.id === id; }).map(function (x) {
      return { now: x, was: was.filter(function (y) { return same(y) === same(x); })[0] || null };
    });
  }
  function title(x) { return x.what === 'drive' ? 'Longest drive' : x.what === 'pin' ? 'Closest to the pin' : 'Best ' + ({ all: '18 holes', front: 'front 9', back: 'back 9' })[x.set]; }
  function far(x) { return x.what === 'drive' ? x.v + (x.v === 1 ? ' yd' : ' yds') : x.v === 0 ? 'Hole in one' : x.v + ' ft'; }
  // "84 (+12)", "251 yds", "6 ft" or "Hole in one".
  function value(x) { return x.what === 'score' ? x.v + ' (' + GM.toParText(toPar(x.round)) + ')' : far(x); }

  return {
    KEEP: KEEP, idOf: idOf, keep: keep, before: before, trouble: trouble, order: order, merge: merge, put: put,
    strokes: strokes, toPar: toPar, done: done, real: real, label: label, best: best, records: records, news: news, title: title, value: value
  };
});
