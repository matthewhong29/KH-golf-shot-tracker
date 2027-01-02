// GolfSetup: what a player tells the site about himself (README, "Your clubs" and "Your courses"): the
// clubs in his bag, how far each carries until the range says, and the courses he plays. No DOM, so the
// tests load it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GolfSetup = factory(root.GolfCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  // ----- His clubs -----
  // The clubs to pick from, and the usual ones a bag starts with.
  var CLUBS = ['Driver', '3w', '5w', '7w', '3hy', '4hy', '5hy', '6hy', '3i', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];
  var USUAL = ['Driver', '3w', '5hy', '6i', '7i', '8i', '9i', 'PW', 'SW'];
  // How far each carries beside a 7 iron. The 5 iron to the pitching wedge, the driver and the 3 wood are
  // near TrackMan's LPGA Tour averages (README, "Yardages and wind"), the closest published set to a club
  // golfer's speed, with the driver and woods a little shorter, as a slower swing hits them; the rest sit
  // between by loft. They're only ever a starting guess, and said to be one.
  var REACH = { Driver: 1.5, '2w': 1.42, '3w': 1.36, '4w': 1.32, '5w': 1.28, '7w': 1.21, '9w': 1.14, '1hy': 1.36, '2hy': 1.31, '3hy': 1.26, '4hy': 1.2, '5hy': 1.14, '6hy': 1.08, '7hy': 1.01,
    '1i': 1.36, '2i': 1.3, '3i': 1.24, '4i': 1.19, '5i': 1.14, '6i': 1.08, '7i': 1, '8i': 0.92, '9i': 0.84, PW: 0.76, GW: 0.66, AW: 0.66, SW: 0.56, LW: 0.47 };
  // A carry he could have typed: a whole number of yards from 5 to 400, or null.
  function carry(v) { var n = typeof v === 'number' ? v : /^\s*\d+(\.\d+)?\s*$/.test(v || '') ? parseFloat(v) : NaN; n = Math.round(n); return n >= 5 && n <= 400 ? n : null; }
  // The other clubs' carries, guessed from the ones he knows ({ club: yds }): between two of them, in
  // proportion; past them, by how far each club goes beside the nearest. To the nearest 5 yds, because
  // that's as sure as it is (to the yard where 5 would put it level with or past one he knows).
  // → { club: yds } for the clubs asked that aren't known; {} with nothing to go on.
  function guess(clubs, known) {
    var at = Object.keys(known || {}).filter(function (c) { return REACH[c] && carry(known[c]) != null; })
      .map(function (c) { return { r: REACH[c], y: carry(known[c]) }; }).sort(function (a, b) { return a.r - b.r; }), out = {};
    if (!at.length) return out;
    clubs.forEach(function (c) {
      if (!REACH[c] || (known && carry(known[c]) != null)) return;
      var r = REACH[c], lo = null, hi = null;
      at.forEach(function (p) { if (p.r <= r) lo = p; else if (!hi) hi = p; });
      var y = lo && hi ? lo.y + (hi.y - lo.y) * (r - lo.r) / (hi.r - lo.r) : (lo || hi).y * r / (lo || hi).r, v = Math.round(y / 5) * 5;
      if ((lo && lo.r < r && v <= lo.y) || (hi && v >= hi.y)) v = Math.round(y);
      if (carry(v) != null) out[c] = v;
    });
    return out;
  }
  // The bag as the page shows it, short to long: { hand, clubs: [the ones he carries], list: [all to pick
  // from], rows: { club: { model, loft, typed (what's in the box), range (his typical carry at the range) } },
  // guess: whether the ones he leaves blank are guessed }.
  // equipment, chart: as his data file has them; range: { club: yds }, from his range sessions.
  // One never set up starts with the clubs he's hit or has numbers for, and the usual ones when that's
  // only a few.
  function bagOf(equipment, chart, range) {
    var eq = equipment || {}, bag = eq.bag || {}, ch = (chart && chart.clubs) || {}, rg = range || {}, listed = Object.keys(bag), hit = Object.keys(rg);
    var once = function (c, i, a) { return !!REACH[c] && a.indexOf(c) === i; }, seen = hit.concat(Object.keys(ch)).filter(once);
    var clubs = listed.length ? listed : seen.length >= 6 ? seen : seen.concat(USUAL);
    var rows = {}, list = C.sortClubs(CLUBS.concat(clubs, seen).filter(once));
    list.forEach(function (c) {
      var spec = bag[c] || {}, x = ch[c];
      rows[c] = { model: typeof spec.model === 'string' ? spec.model : '', loft: C.isNum(spec.loft_deg) ? spec.loft_deg : null, typed: x && !x.guess ? Math.round(C.chartMid(x.carry_yds)) : null, range: C.isNum(rg[c]) ? rg[c] : null };
    });
    // guessed for a bag that's never been set up, and from then on if they were last time
    var guessed = Object.keys(ch).some(function (c) { return ch[c].guess; });
    return { hand: eq.hand === 'L' ? 'L' : 'R', clubs: list.filter(function (c) { return clubs.indexOf(c) >= 0; }), list: list, rows: rows, guess: guessed || (!listed.length && !Object.keys(ch).length) };
  }
  // What's known, for the guesses: his range numbers first, then what he typed (every club, in the bag or not).
  function known(bag) {
    var out = {};
    bag.list.forEach(function (c) { var r = bag.rows[c], v = C.isNum(r.range) ? r.range : r.typed; if (carry(v) != null) out[c] = carry(v); });
    return out;
  }
  // The guess for each club in the bag that has nothing else.
  function guesses(bag) { return guess(bag.clubs, known(bag)); }
  // A chart with its guesses worked out again from what's known now (range: { club: yds }, his range
  // numbers), so they move with his swing: after a session with his 7 iron, the clubs he hasn't hit follow.
  function live(chart, range) {
    if (!chart || !Object.keys(chart.clubs).some(function (c) { return chart.clubs[c].guess; })) return chart;
    var had = chart.clubs, list = Object.keys(had), sure = {}, clubs = {};
    list.forEach(function (c) { if (!had[c].guess) sure[c] = Math.round(C.chartMid(had[c].carry_yds)); });
    Object.keys(range || {}).forEach(function (c) { if (carry(range[c]) != null) sure[c] = carry(range[c]); });
    var now = guess(list, sure);
    list.forEach(function (c) { clubs[c] = had[c].guess && now[c] ? { carry_yds: now[c], guess: true } : had[c]; });
    return Object.assign({}, chart, { clubs: clubs });
  }
  // Where a chart of his own comes from, for his page.
  function source(clubs) {
    var g = Object.keys(clubs).filter(function (c) { return clubs[c].guess; }).length, n = Object.keys(clubs).length;
    return !g ? 'The carries you typed in.' : g < n ? 'The carries you typed in, and a guess for the rest.' : 'Guessed from your range numbers.';
  }
  // The clubs in the order the file has them, then the new ones, longest first.
  function order(clubs, had) {
    var were = Object.keys(had || {}).filter(function (c) { return clubs.indexOf(c) >= 0; });
    return were.concat(clubs.slice().reverse().filter(function (c) { return were.indexOf(c) < 0; }));
  }
  // What saving the bag changes in his data file: { equipment, yardage_chart }, only the ones that change
  // (yardage_chart: null takes the chart out). A club he's taken out of the bag comes off the chart too. A
  // chart that isn't his own typing (from a fitting, say) keeps its date, its source and every number he
  // hasn't changed; a carry he changes moves its total with it, and its speeds go, because they were the
  // old carry's.
  function toFile(bag, equipment, chart, today) {
    var was = (equipment && equipment.bag) || {}, had = (chart && chart.clubs) || {}, own = !chart || chart.typed === true, fill = bag.guess ? guesses(bag) : {}, out = {}, clubs = {}, eq = Object.assign({}, equipment || {}, { hand: bag.hand, bag: {} });
    order(bag.clubs, was).forEach(function (c) { var r = bag.rows[c]; eq.bag[c] = Object.assign({}, was[c] || {}, { model: String(r.model || '').trim() || null, loft_deg: C.isNum(r.loft) ? r.loft : null }); });
    order(bag.clubs, had).forEach(function (c) {
      var v = carry(bag.rows[c].typed), x = had[c];
      if (v != null && x && !x.guess && Math.round(C.chartMid(x.carry_yds)) === v) clubs[c] = x;
      else if (v != null) {
        clubs[c] = { carry_yds: v };
        if (x && x.total_yds && !x.guess) clubs[c].total_yds = v + Math.round(C.chartMid(x.total_yds) - C.chartMid(x.carry_yds));
      } else if (fill[c]) clubs[c] = { carry_yds: fill[c], guess: true };
    });
    if (eq.note) { eq.note = noteLeft(eq.note, bag.sets); if (!eq.note) delete eq.note; }
    // (which hand isn't in every file: without one it's the right)
    if (!equipment || !same(Object.assign({ hand: 'R' }, equipment, { bag: was }), eq)) out.equipment = eq;
    if (!same(had, clubs)) out.yardage_chart = !Object.keys(clubs).length ? null : own ? { date: today, typed: true, source: source(clubs), clubs: clubs } : Object.assign({}, chart, { clubs: clubs });
    return out;
  }
  function same(a, b) { return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b)); }
  // an object with its keys in order all the way down, so two that say the same compare the same
  function sorted(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
    var out = {};
    Object.keys(o).sort().forEach(function (k) { out[k] = sorted(o[k]); });
    return out;
  }

  // ----- A set he bought whole -----
  // Each club's published loft in sets lots of people buy (README, "Your clubs", has where each is from). A club whose loft
  // isn't published for sure stays out of it: a wrong loft is worse than none.
  var SETS = [
    { id: 'callaway-edge', name: 'Callaway Edge (men’s)', model: 'Callaway Edge', lofts: { Driver: 10.5, '3w': 15, '5hy': 25, '6i': 26, '7i': 30, '8i': 34.5, '9i': 39, PW: 44, SW: 54 } },
    { id: 'kirkland-gen3', name: 'Kirkland Gen 3 Forged wedges', model: 'Kirkland Signature Gen 3 Forged', lofts: { GW: 52, SW: 56, LW: 60 } }
  ];
  function setOf(id) { return SETS.filter(function (s) { return s.id === id; })[0] || null; }
  function modelOf(r) { return String((r && r.model) || '').trim(); }
  function size(set) { return Object.keys(set.lofts).length; }
  // How a set sits with the bag (bagOf's): { fill: the clubs it can fill in, has: the ones that say they're from it, kept: the
  // ones he has something else for, rest: clubs in the bag that aren't in it and have nothing said of them, on: whether
  // everything it can say is in }. What he's typed himself always stays. So does a club from a smaller set: his sand wedge is
  // the one from the three wedges he bought, not the one that came with the irons, whichever he taps first.
  function setIn(bag, set) {
    var out = { fill: [], has: [], kept: [], rest: [] };
    Object.keys(set.lofts).forEach(function (c) {
      var r = bag.rows[c] || {}, model = modelOf(r), typed = C.isNum(r.loft) || r.rawLoft != null;
      var from = SETS.filter(function (s) { return s.model.toLowerCase() === model.toLowerCase(); })[0] || null;
      if (bag.clubs.indexOf(c) < 0 || (!model && (!typed || r.loft === set.lofts[c])) || (from === set && !typed) || (from && from !== set && size(from) > size(set))) out.fill.push(c);
      else if (from === set) out.has.push(c);
      else out.kept.push(c);
    });
    bag.clubs.forEach(function (c) { var r = bag.rows[c] || {}; if (!(c in set.lofts) && !modelOf(r) && !C.isNum(r.loft)) out.rest.push(c); });
    out.on = !out.fill.length && out.has.length > 0;
    return out;
  }
  // Fills a set in, and takes it out again. → what setIn said before.
  function useSet(bag, set) {
    var was = setIn(bag, set);
    was.fill.forEach(function (c) { bag.rows[c] = Object.assign({}, bag.rows[c], { model: set.model, loft: set.lofts[c], rawLoft: null }); });
    bag.clubs = bag.list.filter(function (c) { return bag.clubs.indexOf(c) >= 0 || was.fill.indexOf(c) >= 0; });
    bag.sets = (bag.sets || []).concat(set.model);
    return was;
  }
  function dropSet(bag, set) {
    var was = setIn(bag, set);
    was.has.forEach(function (c) { var r = bag.rows[c]; bag.rows[c] = Object.assign({}, r, { model: '', loft: r.loft === set.lofts[c] ? null : r.loft }); });
    bag.sets = (bag.sets || []).filter(function (m) { return m !== set.model; });
    return was;
  }
  // What filling one in did, in words (was: what useSet gave back; names: his own names for clubs).
  function setSays(was, set, names) {
    var n = was.fill.length, list = function (a) { a = a.slice().reverse().map(function (c) { var t = C.clubName(c, names); return t.charAt(0).toLowerCase() + t.slice(1); }); return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0]; };
    var k = C.sortClubs(was.kept), out = [C.plural(n, 'club') + ' filled in.'];
    if (k.length) out.push(k.length > 1 ? 'Your ' + list(k) + ' stay as you had them.' : 'Your ' + list(k) + ' stays as you had it.');
    if (size(set) > 6 && was.rest.length) out.push(was.rest.length > 1 ? 'The ' + list(was.rest) + ' aren’t in this set, so tap off any you don’t carry.' : 'The ' + list(was.rest) + ' isn’t in this set, so tap it off if you don’t carry it.');
    return out.join(' ');
  }
  // A note about his clubs, without what it says of a set he's since filled in himself.
  function noteLeft(note, sets) {
    if (!note || !(sets || []).length) return note;
    return (String(note).match(/[^]*?[.!?](?=\s|$)\s*|[^]+$/g) || []).filter(function (t) { return !sets.some(function (m) { return t.toLowerCase().indexOf(m.toLowerCase()) >= 0; }); }).join('').trim();
  }

  // ----- His courses -----
  // The ids he picked, in his order, that there are courses for, and none twice.
  function mine(ids, courses) {
    var out = [];
    (Array.isArray(ids) ? ids : []).forEach(function (id) { var c = courses.filter(function (x) { return x.id === id; })[0]; if (c && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  // Letters only, small, without accents or apostrophes, so "st andrews" finds "St. Andrews".
  function plain(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  // The courses that match what he's typed (every word of it, anywhere in the name, town or area); all of
  // them for nothing typed.
  function find(q, courses) {
    var words = plain(q).split(' ').filter(Boolean);
    return courses.filter(function (c) { var t = ' ' + plain([c.name, c.place, c.area].join(' ')); return words.every(function (w) { return t.indexOf(' ' + w) >= 0; }); });
  }
  // The courses by area, the area with most of his first, then the one with most courses, then in the
  // order the areas first come up: [{ area, courses }].
  function areas(courses, ids) {
    var out = [], by = {};
    courses.forEach(function (c, i) {
      var a = c.area || 'Other courses';
      if (!by[a]) out.push(by[a] = { area: a, courses: [], n: 0, i: i });
      by[a].courses.push(c);
      if ((ids || []).indexOf(c.id) >= 0) by[a].n++;
    });
    return out.sort(function (a, b) { return b.n - a.n || b.courses.length - a.courses.length || a.i - b.i; }).map(function (g) { return { area: g.area, courses: g.courses }; });
  }

  // ----- The first steps: his clubs, his courses, his first range session -----
  // x: { clubs, courses, session }: whether each is done. → [{ id, done, title, text }]
  function steps(x) {
    return [
      { id: 'clubs', title: 'Your clubs', text: 'Pick the ones you carry, and how far they go.' },
      { id: 'courses', title: 'Your courses', text: 'Pick the ones you play, so they’re always first.' },
      { id: 'session', title: 'Your first range session', text: 'Photos of the screen, a launch monitor’s file, or typed in.' }
    ].map(function (s) { return Object.assign({ done: !!(x || {})[s.id] }, s); });
  }

  return { CLUBS: CLUBS, USUAL: USUAL, REACH: REACH, carry: carry, guess: guess, bagOf: bagOf, known: known, guesses: guesses, live: live, toFile: toFile, SETS: SETS, setOf: setOf, setIn: setIn, useSet: useSet, dropSet: dropSet, setSays: setSays, mine: mine, find: find, areas: areas, steps: steps };
});
