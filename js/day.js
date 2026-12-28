// GolfDay: a day at the range as one picture to text ("Dad at the range"): how many he hit, how many
// were solid and on line, his longest, each club's balls by how far they carried, and what was new that
// day. The numbers are the ones the session's own page shows. It's read by whoever he sends it to, so
// its words never say "you". draw is handed a canvas (js/year.js's pen draws on it); nothing else needs a
// page, so the tests load it, and hand draw a pretend one. js/app.js loads it when he asks for one.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./goals.js'), require('./year.js'));
  else root.GolfDay = factory(root.GolfCore, root.GolfGoals, root.GolfYear);
})(typeof self !== 'undefined' ? self : this, function (C, GG, YR) {
  'use strict';
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var NEWS = 3, RUN = 5;   // lines of news at most (and one for the week's challenge); a run worth telling, when there's nothing newer

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function whole(v) { return C.roundHalfEven(v, 0); }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function count(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function month(iso) { return YR.MONTHS[+iso.slice(5, 7) - 1]; }

  // The day: { id, date, rough (only its month is known), device, balls, clubs: [{ club, n (balls), avg
  // (its average carry, or null), dots: [{ v (yds it carried), ok (it's in the average) }] }], left (whether
  // any isn't), solid, line (each { n, of, pct } or null), best (the longest solid one, or null), news:
  // [{ kind: 'goal' | 'week' | 'best' | 'up' | 'combine' | 'run', text }] }, or null with no such session.
  // o: { names (his names for his clubs), goals (the words of any goal he reached that day), prev (the
  // session to set it against, or null), week (his score in this week's challenge that day, or null) }.
  function of(sessions, id, o) {
    var s = (sessions || []).filter(function (x) { return x && x.id === id; })[0];
    if (!s) return null;
    o = o || {};
    var N = C.sessionNumbers([s]), e = C.clubData([s]), left = false;
    var clubs = C.sortClubs(Object.keys(e)).map(function (c) {
      var x = e[c], all = C.sessionShots(s).filter(function (b) { return b.club === c; }), a = C.summarize(x.solid, 'carry_yds');
      return { club: c, n: all.length, avg: a.n ? a.avg : null, dots: all.filter(function (b) { return isNum(b.carry_yds); }).map(function (b) {
        var ok = x.solid.indexOf(b) >= 0;
        if (!ok) left = true;
        return { v: b.carry_yds, ok: ok };
      }) };
    }).filter(function (c) { return c.n; });
    var D = { id: s.id, date: s.date, rough: C.dateApprox(s), device: s.device ? C.shortDevice(s.device) : '', balls: N.balls, clubs: clubs, left: left, solid: N.solid, line: N.line, best: N.best };
    D.news = news(sessions, s, o);
    return D;
  }
  function news(sessions, s, o) {
    var out = (o.goals || []).map(function (t) { return { kind: 'goal', text: 'Goal reached: ' + t }; }), names = function (c) { var t = C.clubName(c, o.names); return t.charAt(0).toLowerCase() + t.slice(1); };
    var week = isNum(o.week) && o.week > 50, most = NEWS + (week ? 1 : 0);
    if (week) out.push({ kind: 'week', text: 'This week’s challenge: ' + o.week + ' (50 is a usual day)' });
    var bests = GG.newBests(sessions, s.id).map(function (b) {
      if (b.kind === 'run') return 'Longest run yet: ' + b.v + ' solid and on line in a row';
      if (b.kind === 'combine') return 'Best combine yet: ' + b.v + ' of 100';
      if (b.kind === 'line') return 'Straightest day yet: ' + b.v + '% on line';
      if (b.kind === 'solid') return 'Best contact yet: ' + b.v + '% solid';
      return b.carry ? 'Longest ' + names(b.club) + ' yet: ' + b.carry.v + ' yds' : 'Fastest ' + names(b.club) + ' yet: ' + b.speed.v + ' mph';
    }), room = most - out.length, combine = C.combineScore(s);
    // as many as there's room for, the last line saying how many more there are
    if (bests.length > room) bests = room < 1 ? [] : bests.slice(0, room - 1).concat(count(bests.length - room + 1, (room > 1 ? 'more ' : '') + 'new best'));
    bests.forEach(function (t) { out.push({ kind: 'best', text: t }); });
    if (combine && !out.some(function (x) { return /combine/.test(x.text); })) out.push({ kind: 'combine', text: 'Combine: ' + combine.score + ' of 100' });
    // up on last time, when it's more than luck (the page's own rule, C.rateChange)
    if (o.prev) {
      [['solid', 'Solid contact'], ['line', 'On line']].forEach(function (k) {
        var d = C.rateChange(C.rateShots(o.prev, k[0]), C.rateShots(s, k[0]));
        if (d && d.sig && d.d > 0 && o.prev.date !== s.date) out.push({ kind: 'up', text: k[1] + ' up ' + count(Math.round(d.d), 'point') + ' since ' + (C.dateApprox(o.prev) ? month(o.prev.date) : C.fmtDate(o.prev.date, { short: true })) });
      });
    }
    var run = C.bestRun([s]);
    if (!out.length && run && run.n >= RUN) out.push({ kind: 'run', text: 'Best run: ' + run.n + ' solid and on line in a row' });
    return out.slice(0, most);
  }

  // ----- In words -----
  function title(who) { return who + ' at the range'; }
  // "Sunday, December 6, on Toptracer"; a day only roughly known goes by its month.
  function when(D) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(D.date || ''), mo = m ? month(D.date) : '';
    return (!m ? '' : D.rough ? mo + ' ' + m[1] : DAYS[new Date(+m[1], m[2] - 1, +m[3]).getDay()] + ', ' + mo + ' ' + +m[3]) + (D.device ? (m ? ', on ' : 'On ') + D.device : '');
  }
  // The numbers across the top: { label, value, unit, sub }.
  function tiles(D, names) {
    return [
      { label: D.balls === 1 ? 'Shot' : 'Shots', value: String(D.balls), sub: count(D.clubs.length, 'club') },
      D.solid && { label: 'Solid', value: whole(D.solid.pct) + '%', sub: D.solid.n + ' of ' + D.solid.of },
      D.line && { label: 'On line', value: whole(D.line.pct) + '%', sub: D.line.n + ' of ' + D.line.of },
      D.best && { label: 'Longest', value: String(whole(D.best.carry_yds)), unit: 'yds', sub: C.clubName(D.best.club, names) }
    ].filter(Boolean);
  }
  // The clubs it has a carry for, shortest first.
  function rows(D) { return D.clubs.filter(function (c) { return c.dots.length; }); }
  // What the dots are, under them.
  function caption(D) {
    return ['Each dot is a ball, by how far it carried.', 'The number is the average' + (D.left ? ', without the hollow ones' : ' carry in yards') + '.'];
  }
  // The picture in words, for a screen reader.
  function alt(D, who, names) {
    var r = rows(D).filter(function (c) { return c.avg != null; });
    return title(who) + ', ' + when(D) + ': ' + tiles(D, names).map(function (t) { return t.label.toLowerCase() + ' ' + t.value + (t.unit ? ' ' + t.unit : '') + ' (' + t.sub + ')'; }).join(', ') + '.'
      + (r.length ? ' Average carry: ' + r.map(function (c) { return C.clubName(c.club, names) + ' ' + whole(c.avg); }).join(', ') + ' yds.' : '')
      + D.news.map(function (x) { return ' ' + x.text + '.'; }).join('');
  }

  // ----- The picture -----
  var P = 64, INK = '#0d1117', INK2 = '#363e48', MUTED = '#5b6470', GREEN = '#0b7a4b', DEEP = '#093b27';
  // Where each dot goes up and down its row, so that balls that carried the same don't hide each other:
  // the nearest place to the middle that's free, or the one with the most room when none is. → [y offset],
  // in the dots' order. X: how far along each is, in pixels; r: a dot's; half: how far off the middle it can go.
  function spread(X, r, half) {
    var put = [], order = X.map(function (v, i) { return i; }).sort(function (a, b) { return X[a] - X[b] || a - b; }), out = [];
    order.forEach(function (i) {
      var y = 0, most = -1, tryAt = function (t) {
        var gap = put.reduce(function (m, q) { return Math.min(m, Math.sqrt(Math.pow(q.x - X[i], 2) + Math.pow(q.y - t, 2))); }, 1.7 * r);
        if (gap > most + 1e-6) { most = gap; y = t; }
      };
      for (var k = 0; k * r <= half; k++) { tryAt(k * r); tryAt(-k * r); }
      put.push({ x: X[i], y: y }); out[i] = y;
    });
    return out;
  }
  // Draws it on this canvas, which it sizes. o: { who, names }.
  function draw(canvas, D, o) {
    var W = YR.W, list = tiles(D, o.names), R = rows(D), h = R.length > 11 ? 50 : R.length > 8 ? 58 : 68, top = 548, foot = 62;
    var ph = R.length ? 26 + R.length * h + foot : 0, news = top + (R.length ? ph + 118 : -20), H = news + (D.news.length ? 24 + D.news.length * 64 : 0) + P - 22;
    var pen = YR.pen(canvas, H, D.rough ? '' : C.fmtDate(D.date)), x = pen.x, text = pen.text;
    text(title(o.who), P, 240, 800, 96, INK, W - 2 * P);
    text(when(D), P, 298, 550, 36, INK2, W - 2 * P);
    // the numbers, side by side, all as big as the one with the least room
    var tw = (W - 2 * P) / list.length, room = function (i) { return tw - (i ? 30 : 0) - 14; }, size = 83, unit;
    pen.font(700, 34);
    unit = list.map(function (t) { return t.unit ? x.measureText(t.unit).width + 8 : 0; });
    do pen.font(800, --size); while (size > 40 && list.some(function (t, i) { return x.measureText(t.value).width + unit[i] > room(i); }));
    list.forEach(function (t, i) {
      var X = P + i * tw + (i ? 30 : 0), w = room(i), n;
      if (i) { x.fillStyle = '#e3e6ea'; x.fillRect(P + i * tw, 358, 2, 146); }
      text(t.label, X, 386, 650, 34, MUTED, w);
      n = text(t.value, X - 3, 462, 800, size, i ? INK : GREEN, w - unit[i]);
      if (t.unit) text(t.unit, X + n + 5, 462, 700, 34, INK2);
      text(t.sub, X, 504, 550, 32, INK2, w);
    });
    if (R.length) {
      // each club's balls, from the tee out to the right
      var far = Math.max.apply(null, [60].concat([].concat.apply([], R.map(function (c) { return c.dots.map(function (d) { return d.v; }); })))), name = 232, num = 104;
      var L = P + 26 + name + 14, Q = W - P - 26 - num - 8, r = 8.5, s = (Q - L - 2 * r) / far, X0 = function (v) { return L + r + Math.max(0, v) * s; };
      pen.round(P, top, W - 2 * P, ph, 36); x.fillStyle = '#eef7f1'; x.fill();
      for (var step = far > 260 ? 100 : 50, v = step; v <= far; v += step) {
        x.fillStyle = '#fff'; x.fillRect(X0(v) - 1.5, top + 20, 3, ph - 20 - foot + 6);
        pen.font(600, 28);
        text(String(v), X0(v) - x.measureText(String(v)).width / 2, top + ph - 20, 600, 28, MUTED);
      }
      pen.font(600, 28);
      text('yds', L - 12 - x.measureText('yds').width, top + ph - 20, 600, 28, MUTED);
      R.forEach(function (c, i) {
        var y = top + 26 + i * h + h / 2, xs = c.dots.map(function (d) { return X0(d.v); }), ys = spread(xs, r, h / 2 - r - 3);
        text(cap(C.clubName(c.club, o.names)), P + 26, y + 12, 650, 34, INK, name);
        // the average, under the balls so that it hides none of them
        if (c.avg != null) { pen.round(X0(c.avg) - 3, y - h / 2 + 5, 6, h - 10, 3); x.fillStyle = DEEP; x.fill(); }
        c.dots.forEach(function (d, k) { if (!d.ok) pen.disc(xs[k], y + ys[k], r - 1.5, null, MUTED, 2.5); });
        c.dots.forEach(function (d, k) { if (d.ok) pen.disc(xs[k], y + ys[k], r, 'rgba(29,168,108,.62)'); });
        if (c.avg == null) return;
        var t = String(whole(c.avg));
        pen.font(800, 44);
        text(t, W - P - 26 - x.measureText(t).width, y + 16, 800, 44, INK);
      });
      caption(D).forEach(function (t, i) { text(t, P, top + ph + 46 + i * 40, 550, 30, MUTED, W - 2 * P); });
    }
    // what was new
    D.news.forEach(function (n, i) {
      var y = news + 24 + i * 64 + 22;
      pen.disc(P + 21, y - 12, 21, big(n.kind) ? GREEN : '#dcefe4');
      sign(x, n.kind, P + 21, y - 12, big(n.kind) ? '#fff' : GREEN);
      text(n.text, P + 60, y, 700, 38, INK, W - 2 * P - 60);
    });
    return canvas;
  }
  function big(kind) { return kind === 'goal' || kind === 'best' || kind === 'week'; }
  // A line's sign, in its disc: a tick for a goal, a cup for the challenge, a star for a best, an arrow for up, a dot for anything else.
  function sign(x, kind, X, Y, fill) {
    x.fillStyle = fill; x.strokeStyle = fill; x.lineWidth = 4; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath();
    if (kind === 'goal') { x.moveTo(X - 9, Y + 1); x.lineTo(X - 2.5, Y + 7.5); x.lineTo(X + 9.5, Y - 6.5); x.stroke(); return; }
    if (kind === 'week') {
      x.moveTo(X - 6.5, Y - 10); x.lineTo(X + 6.5, Y - 10); x.lineTo(X + 6.5, Y - 4); x.quadraticCurveTo(X + 6, Y + 2.5, X, Y + 3.5); x.quadraticCurveTo(X - 6, Y + 2.5, X - 6.5, Y - 4); x.closePath(); x.fill();
      x.moveTo(X, Y + 3); x.lineTo(X, Y + 9); x.moveTo(X - 5.5, Y + 10); x.lineTo(X + 5.5, Y + 10); x.stroke(); return;
    }
    if (kind === 'up') { x.moveTo(X, Y + 9); x.lineTo(X, Y - 8); x.moveTo(X - 7.5, Y - 1); x.lineTo(X, Y - 9); x.lineTo(X + 7.5, Y - 1); x.stroke(); return; }
    if (kind === 'best') {
      for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? 5.2 : 12.5; x[i ? 'lineTo' : 'moveTo'](X + k * Math.cos(a), Y + k * Math.sin(a)); }
      x.closePath(); x.fill(); return;
    }
    x.arc(X, Y, 6, 0, 2 * Math.PI); x.fill();
  }

  return { of: of, title: title, when: when, tiles: tiles, rows: rows, caption: caption, alt: alt, spread: spread, draw: draw, NEWS: NEWS };
});
