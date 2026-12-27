// GolfShort: the short-game tests (Practice, "Short game"). The range's screen can't see a putt or
// a chip, so these are done at home or on a practice green, the same ones every time: 5 putts from
// each of 3 to 9 ft, counting the ones that drop, and 5 chips from each of 5 to 20 yds, counting the
// ones that stop within 5 ft. A score is set against the last one like it, and against what golfers
// of each handicap do on the course. No DOM: the tests and scripts/check-data.js load it too.
//
// A test: { id, test: 'putt' | 'chip', date, time, where, got: { spot: how many of its 5 } }. got has
// only the spots he did. A band is the spots that one published average covers, so it's only set
// against that average when he did every one of them.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GolfShort = factory(root.GolfCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  var BALLS = 5;     // at each spot
  var KEEP = 200;    // tests kept in the data file
  var LUCK = 1.65;   // standard errors a change has to pass to be more than luck (as C.combineChange)
  var RECENT = 3;    // tests taken together, for a steadier number than one gives

  // What golfers do on the course, best first (README, "Short game", has where each number is from).
  // Putts: Shot Scope's golfers by handicap, putts of 3 to 6 and 6 to 9 ft; a tour player's is the
  // PGA Tour's rate from each of the band's spots, averaged. Chips: Shot Scope's, from inside 25 yds,
  // that finished within 5 ft.
  function norms(list) { return list.map(function (x) { return { who: x[0], pct: x[1] }; }); }
  var TESTS = {
    putt: {
      id: 'putt', name: 'Putting test', unit: 'ft', spots: [3, 4, 5, 6, 7, 8, 9],
      where: [['mat', 'Mat or carpet'], ['green', 'Practice green']],
      bands: [
        { id: '3-6', name: '3 to 6 ft', spots: [3, 4, 5, 6], norms: norms([['Tour player', 85], ['Scratch', 76], ['5 handicap', 67], ['10 handicap', 65], ['15 handicap', 59], ['20 handicap', 55], ['25 handicap', 48]]) },
        { id: '6-9', name: '6 to 9 ft', spots: [6, 7, 8, 9], norms: norms([['Tour player', 58], ['Scratch', 49], ['5 handicap', 44], ['10 handicap', 39], ['15 handicap', 36], ['20 handicap', 33], ['25 handicap', 30]]) }
      ]
    },
    chip: {
      id: 'chip', name: 'Chipping test', unit: 'yds', spots: [5, 10, 15, 20],
      where: [['lawn', 'Lawn'], ['green', 'Practice green']],
      bands: [{ id: 'near', name: 'Within 5 ft', spots: [5, 10, 15, 20], norms: norms([['5 handicap', 45], ['15 handicap', 37], ['25 handicap', 31]]) }]
    }
  };
  var KINDS = Object.keys(TESTS);

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function testOf(kind) { return KINDS.indexOf(kind) >= 0 ? TESTS[kind] : null; }
  function bandOf(kind, id) { return testOf(kind).bands.filter(function (b) { return b.id === id; })[0] || null; }
  function and(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function placeOf(kind, where) { var w = testOf(kind).where.filter(function (x) { return x[0] === where; })[0]; return w ? w[1] : ''; }

  // ----- Scoring -----
  // How many of the balls from these spots counted: { made, of, n (spots done), full, pct }.
  function tally(got, spots) {
    var made = 0, n = 0;
    spots.forEach(function (s) { if (isNum(got[s])) { made += got[s]; n++; } });
    return { made: made, of: n * BALLS, n: n, full: n === spots.length, pct: n ? 100 * made / (n * BALLS) : null };
  }
  // A test's score: the same over all its spots, and in bands, each with its band.
  function score(t) {
    var T = testOf(t.test);
    return Object.assign(tally(t.got, T.spots), { bands: T.bands.map(function (b) { return Object.assign({ band: b }, tally(t.got, b.spots)); }) });
  }
  // The published averages for a band, with whether this percentage reaches each.
  function rungs(band, pct) { return band.norms.map(function (r) { return { who: r.who, pct: r.pct, got: isNum(pct) && pct >= r.pct }; }); }
  // The best one he's reached, and the next to reach with how many balls it takes; null for none.
  function reached(band, b) { return b.full ? rungs(band, b.pct).filter(function (r) { return r.got; })[0] || null : null; }
  function next(band, b) {
    var left = b.full ? rungs(band, b.pct).filter(function (r) { return !r.got; }) : [], r = left[left.length - 1];
    return r ? { who: r.who, pct: r.pct, need: Math.ceil(r.pct * b.of / 100 - 1e-9) } : null;
  }

  // ----- One test against the others -----
  // Oldest first, by the day and the time of it.
  function order(a, b) { var x = a.date + ' ' + (a.time || ''), y = b.date + ' ' + (b.time || ''); return x < y ? -1 : x > y ? 1 : 0; }
  function like(list, t) { return list.filter(function (x) { return x.test === t.test && x.where === t.where; }); }
  // The change in a band since the last test before this one in the same kind of place, over the
  // spots both have: { was (that test), d (balls more), of, same (every spot of the band), sig (more
  // than luck) }, or null with none to go by.
  function change(list, t, band) {
    var all = like(list, t), at = all.map(function (x) { return x.id; }).indexOf(t.id);
    for (var i = at - 1; i >= 0; i--) {
      var both = band.spots.filter(function (s) { return isNum(all[i].got[s]) && isNum(t.got[s]); });
      if (!both.length) continue;
      var a = tally(all[i].got, both), b = tally(t.got, both), p = (a.made + b.made) / (a.of + b.of);
      return { was: all[i], d: b.made - a.made, of: b.of, same: both.length === band.spots.length, sig: Math.abs(b.pct - a.pct) / 100 > LUCK * Math.sqrt(p * (1 - p) * (1 / a.of + 1 / b.of)) };
    }
    return null;
  }
  // His last few tests like this one, together: { made, of, pct, n (tests) }, or null until there are enough.
  function lately(list, t, band) {
    var full = like(list, t).filter(function (x) { return tally(x.got, band.spots).full; }).slice(-RECENT);
    if (full.length < RECENT) return null;
    var made = 0, of = 0;
    full.forEach(function (x) { var b = tally(x.got, band.spots); made += b.made; of += b.of; });
    return { made: made, of: of, pct: 100 * made / of, n: full.length };
  }
  // His best at a band, the first time he did it: { made, of, pct, t }, or null. where: only in that
  // kind of place (a flat mat's easier than a green).
  function best(list, kind, band, where) {
    var top = null;
    list.forEach(function (t) {
      if (t.test !== kind || (where && t.where !== where)) return;
      var b = tally(t.got, band.spots);
      if (b.full && (!top || b.pct > top.pct)) top = { made: b.made, of: b.of, pct: b.pct, t: t };
    });
    return top;
  }
  // His latest balls from these spots, back over as many tests as it takes to have `least` of them:
  // { made, of, pct, tests (newest first) }, or null with no such ball. For a goal.
  function latest(list, kind, spots, least) {
    var out = { made: 0, of: 0, tests: [] };
    for (var i = list.length - 1; i >= 0 && out.of < least; i--) {
      if (list[i].test !== kind) continue;
      var b = tally(list[i].got, spots);
      if (b.full) { out.made += b.made; out.of += b.of; out.tests.push(list[i]); }
    }
    out.pct = out.of ? 100 * out.made / out.of : null;
    return out.of ? out : null;
  }

  // ----- In words -----
  function spotWords(kind, spots) { return and(spots.map(String)) + ' ' + testOf(kind).unit; }
  // "13 of 20 from 3 to 6 ft, and 8 of 20 from 6 to 9 ft"; what he did when a band's cut short.
  function line(t) {
    var T = testOf(t.test), S = score(t), chips = T.id === 'chip';
    var done = T.spots.filter(function (s) { return isNum(t.got[s]); });
    if (chips) return S.made + ' of ' + S.of + ' chips within 5 ft' + (S.full ? '' : ', from ' + spotWords(T.id, done));
    if (!S.bands.some(function (b) { return b.full; })) return S.made + ' of ' + S.of + ' from ' + spotWords(T.id, done);
    var full = S.bands.filter(function (b) { return b.full; }), used = [];
    full.forEach(function (b) { used = used.concat(b.band.spots); });
    var rest = done.filter(function (s) { return used.indexOf(s) < 0; }), r = tally(t.got, rest);
    return and(full.map(function (b) { return b.made + ' of ' + b.of + ' from ' + b.band.name; }).concat(rest.length ? [r.made + ' of ' + r.of + ' from ' + spotWords(T.id, rest)] : []));
  }
  function whose(who) { return 'a ' + (who === 'Scratch' ? 'scratch golfer' : who.charAt(0).toLowerCase() + who.slice(1)) + '’s average'; }
  // How a band went, in a sentence or two: whose average on the course it matches or beats, and how
  // many balls the next one takes. '' when he didn't do every spot in it.
  function says(t, b) {
    if (!b.full) return '';
    var at = reached(b.band, b), to = next(b.band, b), did = b.made + ' of ' + b.of + (t.test === 'chip' ? ' chips within 5 ft' : ' from ' + b.band.name);
    return did + (at ? (Math.round(b.pct) === at.pct ? ' matches ' : ' beats ') + whose(at.who) + ' on the course (' + at.pct + '%).' : '.')
      + (to ? (at ? ' Next up: ' : ' The first to aim for: ') + to.need + ' of ' + b.of + ', ' + whose(to.who) + (at ? '' : ' on the course') + ' (' + to.pct + '%).' : '');
  }

  // ----- In the data file: short_game_tests, oldest first -----
  var DATE = /^\d{4}-\d{2}-\d{2}$/, CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
  // What's wrong with a test, in words, or ''.
  function trouble(t) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) return 'needs an id';
    var T = testOf(t.test);
    if (!T) return 'needs its test: ' + KINDS.join(' or ');
    if (!DATE.test(t.date || '')) return 'needs a date, YYYY-MM-DD';
    if (t.time != null && !CLOCK.test(t.time)) return 'has a time that isn’t HH:MM';
    if (!placeOf(T.id, t.where)) return 'needs where it was: ' + T.where.map(function (w) { return w[0]; }).join(' or ');
    var got = t.got && typeof t.got === 'object' && !Array.isArray(t.got) ? t.got : {}, keys = Object.keys(got);
    if (!keys.length) return 'needs got, how many counted from each spot';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], v = got[k];
      if (T.spots.map(String).indexOf(k) < 0) return 'has a spot that isn’t ' + T.spots.join(', ') + ' ' + T.unit + ' (' + k + ')';
      if (!isNum(v) || v % 1 || v < 0 || v > BALLS) return 'needs 0 to ' + BALLS + ' from ' + k + ' ' + T.unit;
    }
    return '';
  }
  function good(list) { return (Array.isArray(list) ? list : []).filter(function (t) { return !trouble(t); }); }
  // The file's tests and this phone's together, oldest first, each once, less the ones deleted (ids).
  function merge(a, b, gone) {
    var ids = {}, out = [];
    (gone || []).forEach(function (id) { ids[id] = true; });
    good(a).concat(good(b)).forEach(function (t) { if (!ids[t.id]) { ids[t.id] = true; out.push(t); } });
    return out.sort(order);
  }
  // The data file with these tests in it and those deleted (a new object), or null when it's like
  // that already.
  function put(file, tests, gone) {
    var had = Array.isArray(file.short_game_tests) ? file.short_game_tests : [], next = merge(had, tests, gone).slice(-KEEP), out = {}, placed = false;
    if (JSON.stringify(next) === JSON.stringify(had)) return null;
    Object.keys(file).forEach(function (k) {
      if (k === 'short_game_tests' || (k === 'sessions' && !placed)) { out.short_game_tests = next; placed = true; }
      if (k !== 'short_game_tests') out[k] = file[k];
    });
    if (!placed) out.short_game_tests = next;
    return out;
  }

  return {
    BALLS: BALLS, KEEP: KEEP, RECENT: RECENT, TESTS: TESTS, KINDS: KINDS,
    testOf: testOf, bandOf: bandOf, placeOf: placeOf, tally: tally, score: score, rungs: rungs, reached: reached, next: next,
    change: change, lately: lately, best: best, latest: latest, line: line, says: says, spotWords: spotWords,
    trouble: trouble, merge: merge, put: put
  };
});
