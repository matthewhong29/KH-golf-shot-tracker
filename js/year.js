// GolfYear: a player's year, as one picture to text (Progress, "Your 2026"): the shots he hit, a map
// of where every ball finished, his best run, his longest shot, and his best contact, best round or
// the club he hit most. The numbers go by the same rules as the rest of the page: a run is C.bestRun's,
// the longest shot and best contact count solid, full swings only, as the personal bests do, and a
// round is a finished one from the Rounds tab. draw is handed a canvas; nothing else needs a page, so
// the tests load it, and hand draw a pretend one.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./goals.js'), require('./book.js'));
  else root.GolfYear = factory(root.GolfCore, root.GolfGoals, root.GolfBook);
})(typeof self !== 'undefined' ? self : this, function (C, GG, BK) {
  'use strict';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var LINE = C.GOALS.lineFt / 3;  // on line: this many yards either side
  var MAP_MIN = 5;                // balls it takes to be worth a map
  var TILES = 4;                  // numbers beside the map

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function shotsOf(s) { return s && Array.isArray(s.shots) ? s.shots.filter(Boolean) : []; }
  function yearOf(x) { var m = /^(\d{4})-\d{2}/.exec((x && x.date) || ''); return m ? +m[1] : null; }
  // "Nov 22", or only the month for a session with a rough date.
  function day(x) { return C.dateApprox(x) ? MONTHS[+x.date.slice(5, 7) - 1] : C.fmtDate(x.date, { short: true }); }
  function count(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  // The years with a shot in them, newest first.
  function years(sessions) {
    var out = [];
    (sessions || []).forEach(function (s) { var y = yearOf(s); if (y && shotsOf(s).length && out.indexOf(y) < 0) out.push(y); });
    return out.sort(function (a, b) { return b - a; });
  }
  // The one to show first: the newest, or in January the year that's just over. today: 'YYYY-MM-DD'.
  function pick(list, today) {
    var y = +String(today).slice(0, 4), jan = String(today).slice(5, 7) === '01';
    return jan && list.indexOf(y - 1) >= 0 ? y - 1 : list.length ? list[0] : null;
  }

  // His year: { year, shots, sessions, bare (the sessions whose shots weren't saved one by one), rounds,
  // first, last (its months, 0 to 11), map: [{ x (yds right of the line), y (yds out, with the roll),
  // run, long }], off (shots with no place on the map), run, long, solid, club, round }, or null with no
  // shots in it. rounds: his finished ones.
  function of(sessions, year, rounds) {
    var own = (sessions || []).filter(function (s) { return yearOf(s) === year && (shotsOf(s).length || C.hasSummary(s)); }).sort(C.compareSessions);
    var shots = own.reduce(function (n, s) { return n + shotsOf(s).length; }, 0), hit = {}, map = [], long = null;
    if (!shots) return null;
    var run = C.bestRun(own), best = GG.bests(own), balls = run ? run.balls : [];
    own.forEach(function (s) {
      var e = C.clubData([s]);
      Object.keys(e).forEach(function (c) {
        e[c].solid.forEach(function (x) {
          var v = isNum(x.total_yds) ? x.total_yds : x.carry_yds;
          if (isNum(v) && (!long || v > long.v || (v === long.v && (x.carry_yds || 0) > (long.shot.carry_yds || 0)))) long = { v: v, shot: x, club: c, session: s };
        });
      });
      shotsOf(s).forEach(function (x) { hit[x.club] = (hit[x.club] || 0) + 1; });
    });
    own.forEach(function (s) {
      shotsOf(s).forEach(function (x) { if (isNum(x.total_yds) && isNum(x.offline_ft)) map.push({ x: x.offline_ft / 3, y: x.total_yds, run: balls.indexOf(x) >= 0, long: !!long && x === long.shot }); });
    });
    var most = C.sortClubs(Object.keys(hit)).reduce(function (a, c) { return !a || hit[c] > hit[a] ? c : a; }, null);
    // his best 18 holes, or with none, his best nine
    var played = (rounds || []).filter(function (r) { return yearOf(r) === year && BK.stats([r]).holes; });
    var full = played.map(function (r) { var h = BK.hcpHoles(r); return h && { r: r, holes: h.holes, v: BK.stats([{ cards: h.cards }]).score }; }).filter(Boolean);
    var low = [18, 9].map(function (n) { return full.filter(function (x) { return x.holes === n; }).reduce(function (a, x) { return !a || x.v < a.v ? x : a; }, null); }).filter(Boolean)[0] || null;
    var dates = own.concat(played).map(function (x) { return x.date; }).sort();
    return {
      year: year, shots: shots, sessions: own.length, bare: own.filter(function (s) { return !shotsOf(s).length; }), rounds: played.length, first: +dates[0].slice(5, 7) - 1, last: +dates[dates.length - 1].slice(5, 7) - 1,
      map: map, off: shots - map.length, run: run && run.n > 1 ? run : null, long: long, solid: best.solid, club: most ? { id: most, n: hit[most] } : null,
      round: low
    };
  }

  // ----- In words -----
  // "7 range sessions, August to December"; with "and 3 rounds" once he's played some.
  function when(R) {
    return count(R.sessions, 'range session') + (R.rounds ? ' and ' + count(R.rounds, 'round') : '') + ', ' + (R.first === R.last ? 'in ' + MONTHS[R.first] : MONTHS[R.first] + ' to ' + MONTHS[R.last]);
  }
  // The numbers beside the map, the ones that say most first: { mark (its sign on the map), label,
  // value, sub, when (its day) }. names: the player's names for his clubs.
  function tiles(R, names) {
    var club = function (c) { var n = C.clubName(c, names); return n.charAt(0).toUpperCase() + n.slice(1); }, low = function (t) { return t.charAt(0).toLowerCase() + t.slice(1); };
    return [
      R.run ? { mark: 'run', label: 'Best run', value: R.run.n + ' in a row', sub: 'solid and on line', when: day(R.run.session) } : null,
      R.long ? { mark: 'long', label: 'Longest shot', value: C.roundHalfEven(R.long.v, 0) + ' yds', sub: low(club(R.long.club)), when: day(R.long.session) } : null,
      R.round ? { label: 'Best round', value: R.round.v + (R.round.holes === 9 ? ' for 9 holes' : ''), sub: R.round.r.name || 'on the course', when: day(R.round.r) } : null,
      R.solid ? { label: 'Best contact', value: C.roundHalfEven(R.solid.v, 0) + '% solid', sub: R.solid.n + ' of ' + R.solid.of + ' balls', when: day(R.solid.session) } : null,
      R.club ? { label: 'Most-hit club', value: club(R.club.id), sub: count(R.club.n, 'shot') } : null
    ].filter(Boolean).slice(0, TILES);
  }
  function onDay(t) { return t.when ? ', ' + t.when : ''; }
  function title(R, who) { return who + '’s ' + R.year; }
  // What the map is, under it.
  function caption(R) { return [R.off ? 'Where ' + R.map.length + ' of them finished.' : 'Where every ball finished.', 'The strip is ' + LINE + ' yds each side.']; }
  // The picture in a sentence, for a screen reader.
  function alt(R, who, names) {
    return title(R, who) + ': ' + count(R.shots, 'shot') + ' hit in ' + when(R) + '. ' + tiles(R, names).map(function (t) { return t.label + ': ' + t.value + ', ' + t.sub + onDay(t); }).join('. ') + '.'
      + (R.map.length >= MAP_MIN ? ' A map of where ' + (R.off ? R.map.length + ' of the balls' : 'every ball') + ' finished.' : '');
  }

  // ----- The picture -----
  var W = 1080, P = 64, TOP = 524, INK = '#0d1117', INK2 = '#363e48', MUTED = '#5b6470', GREEN = '#0b7a4b', DEEP = '#093b27', LEAST = 28;
  // A picture this wide (W) and H tall on this canvas: white, with the mark at its top and a few words on
  // the right there (corner), and what to draw the rest with. js/day.js's picture starts here too.
  function pen(canvas, H, corner) {
    canvas.width = W; canvas.height = H;
    var x = canvas.getContext('2d');
    var font = function (w, s) { x.font = w + ' ' + s + 'px Inter, system-ui, sans-serif'; };
    // words that shrink to fit their space (max) rather than run past it, and at their smallest lose the
    // end instead, though never the tail (a day); gives back how wide they came out
    var text = function (t, X, Y, w, s, fill, max, tail) {
      var end = tail || '', long = function () { return max && x.measureText(t + end).width > max; };
      font(w, s);
      while (s > LEAST && long()) font(w, --s);
      if (long()) { end = '…' + end; while (t && long()) t = t.slice(0, -1).replace(/[\s,]+$/, ''); }
      x.fillStyle = fill; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
      x.fillText(t + end, X, Y);
      return x.measureText(t + end).width;
    };
    var round = function (X, Y, w, h, r) { x.beginPath(); if (x.roundRect) x.roundRect(X, Y, w, h, r); else x.rect(X, Y, w, h); };
    var disc = function (X, Y, r, fill, line, lw) { x.beginPath(); x.arc(X, Y, r, 0, 2 * Math.PI); if (fill) { x.fillStyle = fill; x.fill(); } if (line) { x.strokeStyle = line; x.lineWidth = lw; x.stroke(); } };

    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    // the mark, as in favicon.svg
    x.save(); x.translate(P, P); x.scale(64 / 48, 64 / 48);
    x.fillStyle = GREEN; round(0, 0, 48, 48, 12); x.fill();
    x.fillStyle = '#fff'; x.fillRect(12.5, 14, 5.2, 21); x.fillRect(26.9, 14, 5.2, 21); x.fillRect(17.7, 22.3, 9.2, 4.5);
    x.beginPath(); x.moveTo(32, 5.6); x.lineTo(39.4, 8.6); x.lineTo(32, 11.6); x.closePath(); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 2; x.lineCap = 'round'; x.beginPath(); x.moveTo(31.2, 14.6); x.lineTo(31.2, 6.2); x.stroke();
    x.restore();
    text('The H Golf', P + 82, P + 45, 750, 38, INK);
    if (corner) { font(550, 32); text(corner, W - P - x.measureText(corner).width, P + 44, 550, 32, MUTED); }
    return { x: x, font: font, text: text, round: round, disc: disc };
  }
  // Draws it on this canvas, which it sizes. o: { who, names, asOf: 'YYYY-MM-DD' while the year's still
  // going }.
  function draw(canvas, R, o) {
    var list = tiles(R, o.names), mapped = R.map.length >= MAP_MIN, rows = Math.ceil(list.length / 2), H = mapped ? 1350 : TOP + rows * 200 + P - 20;
    var pn = pen(canvas, H, o.asOf ? 'As of ' + C.fmtDate(o.asOf, { short: true }) : ''), x = pn.x, font = pn.font, text = pn.text, round = pn.round, disc = pn.disc;
    // the signs for the best run's balls and the longest shot, on the map and beside their numbers
    var sign = { run: function (X, Y, r) { disc(X, Y, r, DEEP, '#fff', 2.5); }, long: function (X, Y, r) { disc(X, Y, r * 1.9, null, INK, 4); disc(X, Y, r * 0.8, INK); } };
    text(title(R, o.who), P, 240, 800, 96, INK, W - 2 * P);
    var hit = R.shots === 1 ? 'shot hit' : 'shots hit';
    font(750, 52);
    var wide = text(R.shots.toLocaleString('en-US'), P - 6, 420, 800, 190, GREEN, W - 2 * P - 18 - x.measureText(hit).width);
    text(hit, P + wide + 18, 420, 750, 52, INK);
    text(when(R), P, 478, 550, 34, INK2, W - 2 * P);

    var mw = 500, mh = H - P - TOP - 92, tx = P + mw + 48;
    if (mapped) {
      var ys = R.map.map(function (q) { return q.y; }), xs = R.map.map(function (q) { return q.x; });
      var top = Math.max.apply(null, ys), lo = Math.min.apply(null, xs.concat([-LINE - 4])), hi = Math.max.apply(null, xs.concat([LINE + 4]));
      // the same scale both ways, with room for a dot at the edges and the longest shot's ring
      var s = Math.min((mw - 64) / (hi - lo), (mh - 96) / Math.max(40, top)), X = function (v) { return P + mw / 2 + (v - (lo + hi) / 2) * s; }, Y = function (v) { return TOP + mh - 46 - v * s; };
      x.save(); round(P, TOP, mw, mh, 36); x.clip();
      x.fillStyle = '#eef7f1'; x.fillRect(P, TOP, mw, mh);
      x.fillStyle = '#dcefe4'; x.fillRect(X(-LINE), TOP, 2 * LINE * s, mh);
      // a line every 50 yds, or 25 when he hits it short of 100
      for (var step = top > 100 ? 50 : 25, v = step; Y(v) > TOP + 46; v += step) {
        x.fillStyle = '#fff'; x.fillRect(P, Y(v) - 1.5, mw, 3);
        text(String(v), P + 18, Y(v) - 10, 650, 28, MUTED);
      }
      R.map.forEach(function (q) { if (!q.run && !q.long) disc(X(q.x), Y(q.y), 6.5, 'rgba(29,168,108,.5)'); });
      R.map.forEach(function (q) { if (q.run) sign.run(X(q.x), Y(q.y), 9); });
      R.map.forEach(function (q) { if (q.long) sign.long(X(q.x), Y(q.y), 9.5); });
      x.fillStyle = INK2; x.beginPath(); x.moveTo(X(0) - 12, Y(0) + 24); x.lineTo(X(0) + 12, Y(0) + 24); x.lineTo(X(0), Y(0) + 2); x.closePath(); x.fill();
      x.restore();
      caption(R).forEach(function (t, i) { text(t, P, TOP + mh + 44 + i * 40, 550, 30, MUTED, mw); });
    }
    // the numbers: beside the map, or two across without one
    list.forEach(function (t, i) {
      var h = mapped ? Math.min(220, (H - P - TOP) / list.length) : 200, w = mapped ? W - P - tx : (W - 2 * P - 48) / 2;
      var X0 = mapped ? tx : P + (i % 2) * (w + 48), Y0 = TOP + (mapped ? i : Math.floor(i / 2)) * h, y = Y0 + (h - 150) / 2, on = 0;
      if (mapped ? i : i > 1) { x.fillStyle = '#e3e6ea'; x.fillRect(X0, Y0 - 1, w, 2); }
      if (t.mark && mapped) { sign[t.mark](X0 + 16, y + 20, t.mark === 'run' ? 11 : 7.5); on = 44; }
      text(t.label, X0 + on, y + 32, 650, 34, MUTED, w - on);
      text(t.value, X0, y + 98, 800, 62, INK, w);
      text(t.sub, X0, y + 142, 550, 32, INK2, w, onDay(t));
    });
    return canvas;
  }

  return { W: W, MAP_MIN: MAP_MIN, MONTHS: MONTHS, pen: pen, years: years, pick: pick, of: of, when: when, tiles: tiles, title: title, caption: caption, alt: alt, draw: draw };
});
