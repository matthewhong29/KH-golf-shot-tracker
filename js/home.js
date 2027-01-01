// GolfHome: what Home says (README, "Home"): how long ago a session was, the news from it, the one
// thing to work on next, and something on the site he hasn't tried. Which session it is and its
// numbers are C.mainSession and C.sessionNumbers, which Stats uses too, and the club to work on is
// the range plan's first (js/plan.js), so the pages always agree. No DOM, so the tests load it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./plan.js'));
  else root.GolfHome = factory(root.GolfPlan);
})(typeof self !== 'undefined' ? self : this, function (PLAN) {
  'use strict';
  // Days from one YYYY-MM-DD to another, or null when either isn't one.
  function days(a, b) {
    var at = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? Date.parse(d) : NaN; }, n = Math.round((at(b) - at(a)) / 864e5);
    return isFinite(n) ? n : null;
  }
  // "today", "yesterday", "5 days ago", "3 weeks ago", "4 months ago"; '' for a day it can't read or
  // one still to come. today: YYYY-MM-DD.
  function ago(iso, today) {
    var d = days(iso, today), many = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's') + ' ago'; };
    if (d == null || d < 0) return '';
    if (d < 2) return d ? 'yesterday' : 'today';
    return d < 14 ? many(d, 'day') : d < 60 ? many(Math.round(d / 7), 'week') : d < 700 ? many(Math.round(d / 30.4), 'month') : many(Math.round(d / 365), 'year');
  }

  // ----- The news from his last session: two lines at most, what says most first -----
  // x: { bests: GolfGoals.bestWords' ({ head, text }) for each record it set, solid and line: how each
  // changed since the session before ({ dir: 'up' | 'down', text: '12 points vs Nov 29' }, or { text:
  // 'About the same as Nov 29' }, or null), run: the most solid, on-line shots in a row }
  // → [{ kind: 'best' | 'up' | 'down' | 'same' | 'run', lead, text }]
  function news(x) {
    var out = [], b = x.bests || [], n = b.length, parts = [['Solid contact', x.solid], ['On line', x.line]].filter(function (p) { return p[1]; });
    if (n) out.push({ kind: 'best', lead: n === 1 ? 'New personal best' : n + ' new personal bests', text: b[0].head + ', ' + b[0].text + (n > 1 ? ', and ' + (n - 1) + ' more' : '') });
    ['up', 'down'].forEach(function (dir) {
      parts.forEach(function (p) { if (p[1].dir === dir) out.push({ kind: dir, lead: p[0] + ' ' + dir, text: p[1].text }); });
    });
    if (!out.length && parts.length) out.push({ kind: 'same', lead: parts.map(function (p, i) { return i ? p[0].toLowerCase() : p[0]; }).join(' and '), text: parts[0][1].text.charAt(0).toLowerCase() + parts[0][1].text.slice(1) });
    if (out.length < 2 && x.run >= 5) out.push({ kind: 'run', lead: 'Best run', text: x.run + ' solid, on-line shots in a row' });
    return out.slice(0, 2);
  }

  // ----- The one thing to work on -----
  // me: what the page builds a range plan from (GolfPlan.build's), or null before he has any clubs.
  // course: how his latest rounds went, or null: { w (BK.weakness's), date (the last one's), rounds }.
  // What cost him most on the course comes first when it's putting or the shots round the green, which
  // the range can't see; then the clubs with no recent numbers, when that's most of the bag; then the
  // club that needs it most.
  // → { kind: 'course', w, rounds } | { kind: 'fresh', clubs, of, last } | { kind: 'club', club, focus,
  //   date } | { kind: 'ok' } (every club it can judge is on target), or null: nothing to go on yet
  function work(me, course) {
    var today = me && me.today, w = course && course.w, d = course ? days(course.date, course.today || today) : null;
    if (w && w.clear && w.tied.length === 1 && (w.key === 'putting' || w.key === 'short') && d != null && d <= PLAN.STALE_DAYS) return { kind: 'course', w: w, rounds: course.rounds };
    if (!me || !me.have.length) return null;
    if (PLAN.bagCheck(me)) {
      var old = PLAN.staleClubs(me);
      return { kind: 'fresh', clubs: old, of: me.have.length, last: old.reduce(function (m, c) { var l = (me.clubs[c] && me.clubs[c].last) || ''; return l > m ? l : m; }, '') };
    }
    var need = PLAN.needs(me)[0];
    if (!need) return null;
    return need.focus.kind ? { kind: 'club', club: need.club, focus: need.focus, date: need.date } : { kind: 'ok' };
  }

  // It in words, for Home's card and the weekly email: { title, text, sub }. club(c): a club's name in the middle of
  // a sentence; day(iso): "Dec 6".
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function says(w, club, day) {
    if (w.kind === 'course') {
      var many = w.rounds > 1, n = Math.round(10 * (many ? w.w.per18 : w.w.strokes)) / 10;
      return { title: 'Work on your ' + (w.w.key === 'putting' ? 'putting' : 'short game'), text: 'It cost you the most on the course: ' + n + ' strokes ' + (many ? 'a round over your last ' + w.rounds : 'in your last round') + '.', sub: '' };
    }
    if (w.kind === 'fresh') {
      var m = /^\d{4}-(\d{2})/.exec(w.last), when = m ? MONTHS[+m[1] - 1] : '';
      return { title: 'Get fresh numbers', text: (w.clubs.length === w.of ? 'None of your clubs has' : w.clubs.length + ' of your ' + w.of + ' clubs don’t have') + ' range numbers from the last 6 weeks' + (when ? ': the newest are from ' + when : '') + '. The plan for your next trip starts with them.', sub: '' };
    }
    if (w.kind === 'ok') return { title: 'Every club’s on target', text: 'Every club with enough shots to judge is hitting its goals. The range plan keeps them all going.', sub: '' };
    return { title: 'Work on your ' + club(w.club), text: w.focus.text, sub: w.focus.why ? (w.date ? day(w.date) + ': ' : '') + w.focus.why : '' };
  }

  // ----- Something to try -----
  // What's on the site that he hasn't used yet, one a day in turn, so it's never the same nudge twice
  // running. used: { id: true }; at: { month: 1 to 12, year }, for the ones with a season.
  // fresh: what it says to someone with no range sessions yet.
  var TRIES = [
    { id: 'putt', icon: 'flag', title: 'Take the putting test', text: '35 putts from 3 to 9 ft, on a mat or a green, and it says which golfers putt like you.' },
    { id: 'tracker', icon: 'body', title: 'Track your swing live', text: 'It times each swing, watches your body and club, and finds what your good ones share.' },
    { id: 'net', icon: 'launch', title: 'Practice with a launch monitor', text: 'It reads the screen: each ball’s numbers, big, and what to hit next, out loud.' },
    { id: 'targets', icon: 'target', title: 'Hit at targets', text: 'Points for how close you land, from 50 to 250 yards. On your own, or up to four of you.' },
    { id: 'wind', icon: 'wind', title: 'See what the wind does', text: 'How far each of your clubs goes into a wind, or with one behind you.' },
    { id: 'plan', icon: 'target', title: 'Make a game plan', text: 'For a real course: the club to hit off each tee, and where to aim it.' },
    { id: 'game', icon: 'flag', title: 'Play a real course', text: 'Harding Park, Sharp Park or four more, with your own shots from the range.', fresh: 'Harding Park, Sharp Park or four more, with clubs that go as far as yours.' },
    { id: 'clubs', icon: 'club', title: 'Fill in your clubs', text: 'What’s in your bag, and its lofts: they set the launch to aim for.' },
    { id: 'video', icon: 'play', title: 'Step through a swing video', text: 'Frame by frame, with your tempo, and the way your club went.' },
    { id: 'combine', icon: 'target', title: 'Score a range trip', text: 'The combine: 3 balls at each of your targets, scored out of 100.' },
    { id: 'courses', icon: 'flag', title: 'Pick the courses you play', text: 'They come first in Rounds and the Game, with the rest a tap away.' },
    { id: 'chip', icon: 'target', title: 'Take the chipping test', text: '20 chips from 5 to 20 yds: how many stop within 5 ft?' },
    { id: 'cards', icon: 'people', title: 'Keep everyone’s card', text: 'On a real course, one phone can keep a card for each of you.' },
    { id: 'year', icon: 'trend', title: 'Your year in one picture', text: 'Your best numbers of the year, ready to text.', season: true }
  ];
  function tries(used, at) {
    return TRIES.filter(function (t) { return !(used || {})[t.id] && (!t.season || !at || at.month === 12 || at.month === 1); });
  }
  // The one for a day (YYYY-MM-DD), or null when he's used everything.
  function tryFor(used, today) {
    var m = /^(\d{4})-(\d{2})/.exec(today || ''), list = tries(used, m ? { month: +m[2] } : null), d = days('2026-01-01', today) || 0;
    return list.length ? list[((d % list.length) + list.length) % list.length] : null;
  }

  return { ago: ago, news: news, work: work, says: says, tries: tries, tryFor: tryFor, TRIES: TRIES };
});
