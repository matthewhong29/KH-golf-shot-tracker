// GolfWeek: the challenge each week (Home), for the family and everybody they play with: the same one for all
// of them, Monday to Sunday, each scored against his own usual, so it's won by whoever has the best week for
// him, not by the best golfer. It's worked out from the data files alone, so every phone shows the same,
// photos added late still count, and nothing about it is saved. Somebody outside the family has his worked out
// on his own page, and it goes with the copy of his shots the others have (weeksOf). No DOM: the tests load it.
// The page's part is "Home: this week's challenge" in js/app.js.
//
// A score is where a go comes among his usual ones, 1 to 99: 50 is a usual day, 75 beats 3 of them in 4.
// It's his count (balls on line, putts holed…) against what he'd usually have with the same clubs and as
// many balls, over how much chance alone moves that, so more balls, or easier clubs, win nobody anything.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./short.js'));
  else root.GolfWeek = factory(root.GolfCore, root.GolfShort);
})(typeof self !== 'undefined' ? self : this, function (C, SG) {
  'use strict';
  var FIRST = '2026-12-28';   // the first week's Monday
  var BALLS = 20;             // it takes this many to go by at the range
  var NEAR = 10;              // yds from his usual carry, for Hit your number
  var FIVE = 5;               // solid shots before a club has a usual carry
  var EVEN = 6;               // a club's own share is evened out with this many balls at his overall one: about
                              // what tells the family's next session best from the ones before it
  var LAST = 5;               // his usual on a short-game test: his last few before the week
  var MOST = 4;               // with more people than this, only the ones who've been are listed

  // What counts at the range, a different one each week: of these shots, how many are good. (At home it's
  // either short-game test, any week.) what: the rule; did: how a count of them reads. His best day of the
  // week is his score, with everything he did that day together, so doing a test over and over until one
  // goes well gains nothing.
  var KINDS = [
    { id: 'line', name: 'Keep it on line', what: 'how many of your solid shots finish within 10 yds of the line', did: 'on line' },
    { id: 'number', name: 'Hit your number', what: 'how many of your solid shots carry within 10 yds of the club’s number', did: 'on the number' },
    { id: 'solid', name: 'Solid contact', what: 'how many of your shots are solid, not topped or fat', did: 'solid' }
  ];
  var HOME = { putt: 'putts made', chip: 'chips within 5 ft' };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function count(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function and(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }

  // ----- Weeks, each by its Monday ('2026-12-28') -----
  function iso(day) { return new Date(day * 864e5).toISOString().slice(0, 10); }
  function weekNo(date) { var d = C.dayOf(date); return d == null ? null : Math.floor((d + 3) / 7); }
  function monday(no) { return iso(7 * no - 3); }
  function mondayOf(date) { var w = weekNo(date); return w == null ? null : monday(w); }
  function sundayOf(m) { return iso(C.dayOf(m) + 6); }
  // The year a week counts in is its Sunday's, so the weeks won start again with the first one of a year.
  function yearOf(m) { return sundayOf(m).slice(0, 4); }
  function on(m) { return !!m && m >= FIRST; }
  function kindOf(m) { var n = weekNo(m) - weekNo(FIRST); return KINDS[((n % KINDS.length) + KINDS.length) % KINDS.length]; }

  // ----- A day's balls -----
  // What a session's shots say, worked out once however many weeks ask: read(s, 'line' or 'solid') →
  // [{ club, ok }], the ones it can judge; read(s, 'carry') → { club: [each solid shot's carry] }.
  function reader() {
    var had = new Map();
    return function (s, what) {
      var m = had.get(s);
      if (!m) had.set(s, m = {});
      if (!m[what]) m[what] = what === 'carry' ? carries(s) : C.rateShots(s, what).filter(function (x) { return x.ok != null; });
      return m[what];
    };
  }
  function carries(s) {
    var e = C.clubData([s]), out = {};
    Object.keys(e).forEach(function (c) { var v = e[c].solid.map(function (x) { return x.carry_yds; }).filter(isNum); if (v.length) out[c] = v; });
    return out;
  }
  // His usual carry with each club, from these sessions.
  function numbers(sessions, read) {
    var all = {}, out = {};
    sessions.forEach(function (s) { var v = read(s, 'carry'); Object.keys(v).forEach(function (c) { all[c] = (all[c] || []).concat(v[c]); }); });
    Object.keys(all).forEach(function (c) { if (all[c].length >= FIVE) out[c] = C.median(all[c]); });
    return out;
  }
  // The balls a challenge judges in a session: [{ club, ok }]. own: his usual carries, for Hit your number.
  function ballsOf(s, kind, own, read) {
    if (kind !== 'number') return read(s, kind);
    var v = read(s, 'carry'), out = [];
    Object.keys(v).forEach(function (c) { if (own[c] != null) v[c].forEach(function (y) { out.push({ club: c, ok: Math.abs(y - own[c]) <= NEAR }); }); });
    return out;
  }
  // A short-game test's balls from these spots (all it did, unless told), each spot standing for a club.
  function spotsOf(t) { return SG.testOf(t.test).spots.filter(function (s) { return isNum(t.got[s]); }); }
  function ballsAt(t, spots) {
    var out = [];
    (spots || spotsOf(t)).forEach(function (s) { for (var i = 0; i < SG.BALLS; i++) out.push({ club: String(s), ok: i < t.got[s] }); });
    return out;
  }
  function flat(lists) { return [].concat.apply([], lists); }

  // ----- A go, against his usual -----
  function good(balls) { return balls.filter(function (b) { return b.ok; }).length; }
  // How often he usually does it, from these balls: { n (how many), p (overall), of: (club) → { p, n } }.
  function usualOf(balls) {
    var by = {}, n = balls.length, p = (good(balls) + 1) / (n + 2);
    balls.forEach(function (b) { var c = by[b.club] || (by[b.club] = { good: 0, n: 0 }); c.n++; if (b.ok) c.good++; });
    return { n: n, p: p, of: function (club) { var c = by[club] || { good: 0, n: 0 }; return { p: (c.good + EVEN * p) / (c.n + EVEN), n: c.n + EVEN }; } };
  }
  // Where a count comes among his usual ones: expect, what he'd usually have; vary, how much that moves
  // about (its variance).
  function score(made, expect, vary) { return Math.min(99, Math.max(1, Math.round(100 * normal((made - expect) / Math.sqrt(Math.max(vary, 1e-9)))))); }
  // The share of a normal curve below z (Abramowitz and Stegun 26.2.17, good to 7 places).
  function normal(z) {
    var t = 1 / (1 + 0.2316419 * Math.abs(z)), up = 0.3989422804 * Math.exp(-z * z / 2) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - up : up;
  }
  // { made, of, score, usual (what he'd usually have; null with nothing to go by, which counts as a usual day) }
  function against(balls, U) {
    var made = good(balls), by = {}, expect = 0, vary = 0;
    if (!U) return { made: made, of: balls.length, score: 50, usual: null };
    balls.forEach(function (b) { by[b.club] = (by[b.club] || 0) + 1; });
    Object.keys(by).forEach(function (c) { var u = U.of(c); expect += by[c] * u.p; vary += by[c] * u.p * (1 - u.p) * (1 + by[c] / u.n); });
    return { made: made, of: balls.length, score: score(made, expect, vary), usual: Math.round(expect) };
  }

  // ----- One player's week -----
  // His range sessions before this week that say what's usual: the recent ones, whole.
  function before(who, m) { return C.recentSessions((who.sessions || []).filter(function (s) { return s && typeof s.date === 'string' && s.date < m; })); }
  // His usual at the range, or null with under 20 balls to go by. For his own number, each session is held
  // to the others', or a day would be judged by itself.
  function usualAt(had, kind, read) {
    var balls = flat(had.map(function (s) { return ballsOf(s, kind, kind === 'number' ? numbers(had.filter(function (x) { return x !== s; }), read) : null, read); }));
    return balls.length < BALLS ? null : usualOf(balls);
  }
  // His usual on a test from these spots, from his last few before the week that did them all, in the same
  // kind of place (a mat's easier than a green); null with none.
  function usualTest(who, t, spots, m) {
    var had = (who.tests || []).filter(function (x) { return x.date < m && x.test === t.test && x.where === t.where && spots.every(function (s) { return isNum(x.got[s]); }); }).slice(-LAST);
    return had.length ? usualOf(flat(had.map(function (x) { return ballsAt(x, spots); }))) : null;
  }
  // The things in a list that share a key, together, in the order they come.
  function groups(list, key) {
    var by = new Map();
    list.forEach(function (x) { var k = key(x); if (!by.has(k)) by.set(k, []); by.get(k).push(x); });
    return Array.from(by.values());
  }
  // Each day of his in the week of this Monday, at the range or at home: { kind ('line', … or 'putt', 'chip'),
  // made, of, score, usual, date }, or { kind, of, date, few: true } for one with under 20 balls to go by.
  function goes(who, m, read) {
    var end = sundayOf(m), kind = kindOf(m).id, inIt = function (x) { return !!x && typeof x.date === 'string' && x.date >= m && x.date <= end; }, out = [];
    var range = (who.sessions || []).filter(function (s) { return inIt(s) && !C.dateApprox(s) && C.sessionShots(s).length; });
    var go = function (k, date, balls, U) { if (balls.length) out.push(Object.assign({ kind: k, date: date }, balls.length < BALLS ? { of: balls.length, few: true } : against(balls, U))); };
    read = read || reader();
    if (range.length) {
      var had = before(who, m), own = kind === 'number' ? numbers(had, read) : null, U = usualAt(had, kind, read);
      groups(range, function (s) { return s.date; }).forEach(function (day) {
        // (a first day at Hit your number is held to its own carries: there are no others)
        var held = own && !Object.keys(own).length ? numbers(day, read) : own;
        go(kind, day[0].date, flat(day.map(function (s) { return ballsOf(s, kind, held, read); })), U);
      });
    }
    groups((who.tests || []).filter(inIt), function (t) { return t.date + t.test + t.where; }).forEach(function (day) {
      var spots = SG.testOf(day[0].test).spots.filter(function (s) { return day.some(function (t) { return isNum(t.got[s]); }); });
      go(day[0].test, day[0].date, flat(day.map(function (t) { return ballsAt(t); })), usualTest(who, day[0], spots, m));
    });
    return out;
  }
  // His best of them: null with none. (Somebody whose own page worked it out: what that says.)
  function best(who, m, read) { return who.weeks ? who.weeks[m] || null : goes(who, m, read).reduce(function (a, g) { return !a || (a.few ? !g.few || g.of > a.of : !g.few && g.score > a.score) ? g : a; }, null); }

  // ----- Everyone's -----
  // people: [{ id, name, sessions, tests }], each in the players' order. For somebody who joined them later,
  // from: the first week he's in it, so nobody's past weeks change when somebody joins; and weeks (readWeeks)
  // when his scores were worked out on his own page. → [{ who, go, place }], best first: place 1 leads (a tie
  // shares it), and it's null without a score.
  function table(people, m, read) {
    read = read || reader();
    var rows = people.filter(function (p) { return !p.from || p.from <= m; }).map(function (p, i) { return { who: p, go: best(p, m, read), i: i }; });
    var pts = function (r) { return r.go ? r.go.few ? 0 : r.go.score : -1; };
    rows.sort(function (a, b) { return pts(b) - pts(a) || a.i - b.i; });
    return rows.map(function (r) { return { who: r.who, go: r.go, place: pts(r) < 1 ? null : 1 + rows.filter(function (x) { return pts(x) > pts(r); }).length }; });
  }
  function leaders(rows) { return rows.filter(function (r) { return r.place === 1; }); }
  // The weeks before this one to look back over, newest first: this year's, and always last week.
  function back(m) {
    var out = [], w = weekNo(m) - 1;
    for (var i = 0; on(monday(w - i)) && (!i || yearOf(monday(w - i)) === yearOf(m)); i++) out.push(monday(w - i));
    return out;
  }
  // How they went: { weeks: [{ monday, kind, rows }] (the ones somebody had a score in), won: { id: how many
  // this year }, year, since }. A tie counts for both, and a week he was the only one in is nobody's to win:
  // since is the first one this year that wasn't, when he had some to himself before it. tables: each one's
  // table, in back's order, for a page that works them out a few at a time; or they're worked out here.
  function past(people, m, tables) {
    var weeks = [], won = {}, year = yearOf(m), read = reader(), first = null, alone = false;
    people.forEach(function (p) { won[p.id] = 0; });
    back(m).forEach(function (at, i) {
      var rows = tables ? tables[i] : table(people, at, read), top = leaders(rows), now = yearOf(at) === year, two = rows.length > 1;
      if (now && two) first = at; else if (now) alone = true;
      if (!top.length) return;
      if (now && two) top.forEach(function (r) { won[r.who.id]++; });
      weeks.push({ monday: at, kind: kindOf(at), rows: rows });
    });
    return { weeks: weeks, won: won, year: year, since: alone ? first : null };
  }

  // ----- His weeks, for the people he plays with -----
  // His score this week and in each one before it (back), from the week he joined them (who.from), as his own page
  // works them out, with everything he has: [Monday, what it was at, how many good ones, of how many, his score,
  // what he'd usually have (null with nothing to go by)], or [Monday, what, of how many] with too few to go by.
  function weeksOf(who, m, read) {
    read = read || reader();
    return [m].concat(back(m)).filter(function (at) { return !who.from || who.from <= at; }).map(function (at) {
      var g = best(who, at, read);
      return !g ? null : g.few ? [at, g.kind, g.of] : [at, g.kind, g.made, g.of, g.score, g.usual];
    }).filter(Boolean);
  }
  // Read back: { Monday: his best that week }. Somebody else's page wrote them, so one with anything on it that
  // can't be is left out: another week's challenge, or more good ones than balls.
  function whole(v, a, b) { return isNum(v) && Math.floor(v) === v && v >= a && v <= b; }
  function readWeeks(list) {
    var out = {};
    (Array.isArray(list) ? list : []).slice(0, 60).forEach(function (x) {
      var at = Array.isArray(x) && typeof x[0] === 'string' && mondayOf(x[0]) === x[0] && on(x[0]) ? x[0] : null;
      if (!at || out[at] || [kindOf(at).id].concat(Object.keys(HOME)).indexOf(x[1]) < 0) return;
      if (x.length === 3 && whole(x[2], 1, BALLS - 1)) out[at] = { kind: x[1], of: x[2], few: true };
      else if (whole(x[3], BALLS, 5000) && whole(x[2], 0, x[3]) && whole(x[4], 1, 99) && (x[5] === null || whole(x[5], 0, x[3]))) out[at] = { kind: x[1], made: x[2], of: x[3], score: x[4], usual: x[5] };
    });
    return out;
  }
  // What to aim for: { of (as many balls as he usually has), kind, usual (what he'd usually have), need
  // (about how many it takes to beat this score; null when no count would, or with none to beat) }, or null
  // with nothing of his to go by. At the range; or on his last short-game test, for someone who only does those.
  function aim(who, m, beat) {
    var kind = kindOf(m).id, read = reader(), had = before(who, m), U = usualAt(had, kind, read), of;
    if (U) {
      var own = kind === 'number' ? numbers(had, read) : null, each = had.map(function (s) { return ballsOf(s, kind, own, read).length; }).filter(function (n) { return n >= BALLS; });
      of = Math.min(100, Math.max(BALLS, 10 * Math.round((each.length ? C.median(each) : BALLS) / 10)));
    } else {
      var t = (who.tests || []).filter(function (x) { return x.date < m && ballsAt(x).length >= BALLS; }).pop();
      if (!t) return null;
      U = usualTest(who, t, spotsOf(t), m); kind = t.test; of = ballsAt(t).length;
    }
    var expect = of * U.p, vary = expect * (1 - U.p) * (1 + of / U.n), need = null;
    for (var k = Math.ceil(expect); isNum(beat) && need == null && k <= of; k++) if (score(k, expect, vary) > beat) need = k;
    return { kind: kind, of: of, usual: Math.round(expect), need: need };
  }

  // ----- In words -----
  function didWord(kind) { return HOME[kind] || KINDS.filter(function (k) { return k.id === kind; })[0].did; }
  // Under a player's name: "52 of 88 on line, usually 44".
  function says(go) {
    if (!go) return 'Not yet';
    if (go.few) return 'Only ' + count(go.of, 'shot') + ' to go by: it takes ' + BALLS;
    return go.made + ' of ' + go.of + ' ' + didWord(go.kind) + (go.usual == null ? '. No usual to go by yet, so it counts as 50' : ', usually ' + go.usual);
  }
  // Who's ahead, or won: "M3", "Dad and M3".
  function names(rows) { return and(rows.map(function (r) { return r.who.name; })); }
  // For him, under the table: what's usual, and about how many it takes to lead. '' when he leads, or with
  // nothing to say.
  function aimSays(people, rows, m, id) {
    var me = people.filter(function (p) { return p.id === id; })[0], mine = rows.filter(function (r) { return r.who.id === id; })[0], top = leaders(rows);
    if (!me || !mine || mine.place === 1) return '';
    var a = aim(me, m, top.length ? top[0].go.score : null), went = !!mine.go && !mine.go.few;
    if (!a) return went ? '' : 'There’s no usual to go by for you yet, so your first go counts as 50.';
    if (people.length < 2) return 'You usually have ' + a.usual + ' of ' + a.of + ' ' + didWord(a.kind) + '. More than that scores over 50.';
    var lead = a.need == null ? '' : 'About ' + a.need + ' of ' + a.of + ' ' + didWord(a.kind) + ' would take the lead';
    if (went) return lead ? lead + '.' : '';
    return 'You usually have ' + a.usual + ' of ' + a.of + ' ' + didWord(a.kind) + '.' + (lead ? ' About ' + a.need + ' would take the lead.' : '');
  }
  // The last week: "M3 won last week with 71." '' when nobody had a go.
  function lastSays(P, m) {
    var w = P.weeks[0];
    if (!w || w.monday !== monday(weekNo(m) - 1)) return '';
    var top = leaders(w.rows);
    if (w.rows.length < 2) return 'You scored ' + top[0].go.score + ' last week.';
    return names(top) + (top.length > 1 ? ' shared last week with ' : ' won last week with ') + top[0].go.score + '.';
  }
  // "Weeks won in 2027: Dad 2, M3 1, M2 0", most first; '' before anybody has. With more than four of them, only
  // the ones who've won. "since Jan 18" for somebody who was on his own till then.
  function wonSays(people, P) {
    if (people.length < 2) return '';   // on his own there's nobody to beat
    var list = people.filter(function (p) { return isNum(P.won[p.id]); }).map(function (p, i) { return { p: p, n: P.won[p.id], i: i }; }).sort(function (a, b) { return b.n - a.n || a.i - b.i; });
    if (list.length > MOST) list = list.filter(function (x) { return x.n; });
    return list.length && list[0].n ? 'Weeks won ' + (P.since ? 'since ' + C.fmtDate(P.since, { short: true }) : 'in ' + P.year) + ': ' + list.map(function (x) { return x.p.name + ' ' + x.n; }).join(', ') + '.' : '';
  }
  // A past week's scores: "M3 71, Dad 58"; just the number for someone on his own.
  function scores(rows) { return rows.length === 1 && rows[0].place ? 'You scored ' + rows[0].go.score : rows.filter(function (r) { return r.place; }).map(function (r) { return r.who.name + ' ' + r.go.score; }).join(', '); }
  // For a text to the family.
  function text(rows, m, until) {
    var k = kindOf(m), had = rows.some(function (r) { return r.place; }), rest = rows.filter(function (r) { return !r.place; }).map(function (r) { return r.who.name; });
    return 'This week’s golf challenge: ' + k.name + ' (' + k.what + ', compared with your usual). ' + (had ? scores(rows) + (rest.length ? '. ' + and(rest) + (rest.length > 1 ? ' haven’t' : ' hasn’t') + ' been yet' : '') : 'Nobody’s been yet') + '. ' + until + '.';
  }

  return {
    FIRST: FIRST, BALLS: BALLS, MOST: MOST, KINDS: KINDS, mondayOf: mondayOf, sundayOf: sundayOf, yearOf: yearOf, on: on, kindOf: kindOf, normal: normal, reader: reader,
    goes: goes, best: best, table: table, leaders: leaders, back: back, past: past, weeksOf: weeksOf, readWeeks: readWeeks, aim: aim, says: says, names: names, aimSays: aimSays, lastSays: lastSays, wonSays: wonSays, scores: scores, text: text
  };
});
