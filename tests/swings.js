// Made-up swings behind real shots, as the live swing tracker would have kept them (js/pairs.js, keep()), for the tests and
// the browser checks: which ball each of them hit is known, and so is what's different about the ones behind his misses.
// The shots are real ones (tests/people), at the pace they were hit, and are never changed.
'use strict';
const C = require('../js/core.js'), P = require('../js/pairs.js'), K = require('../js/track.js');

// sessions: some of a player's, oldest first. o: { seed, view(day) ('line' or 'face'), off (how far the range's clock is ahead
// of the phone's, seconds), practice (how often he has a swing at nothing first), missed (how often the camera misses one),
// goes (how often it sees the ball go, or null when it can't tell), more: { right, left, miss, good } (what's added to each
// number of the swings behind those balls: { up: 1.8 } is his head 1.8″ higher at impact), tall }
// → { runs (what's kept of them), of: for each run, the ball each swing hit (its place in the day's, or -1), track (each
//   day as the tracker's card keeps it) }
function behind(sessions, o) {
  o = Object.assign({ seed: 42, view: () => 'line', off: 3, practice: 0.5, missed: 0.07, goes: 0.95, more: {}, tall: 73 }, o);
  let seed = o.seed;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, bell = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const out = { runs: [], of: [], track: [] };
  sessions.forEach((s, day) => {
    const balls = P.ballsOf([s]), kind = P.kinds([s]), view = o.view(day), when = [], list = [], of = [], full = [];
    // a second in each ball's minute, at least 13 after the ball before (or 8, when he was quick)
    for (let i = 0; i < balls.length;) {
      let k = i, l, tries = 0;
      while (k < balls.length && balls[k].from === balls[i].from) k++;
      const last = when.length ? when[when.length - 1] : -Infinity;
      do l = Array.from({ length: k - i }, () => balls[i].from + 60 * rnd()).sort((a, b) => a - b); while (++tries < 600 && l.some((t, j) => t - (j ? l[j - 1] : last) < (tries < 400 ? 13 : 8)));
      when.push(...l);
      i = k;
    }
    const swing = (at, ball, more) => {
      const m = { view, slow: false, short: false, address: { height: o.tall }, tempo: { back: 0.82 + 0.05 * bell() + (more.back || 0), down: 0.28 + 0.015 * bell() } };
      m.tempo.ratio = m.tempo.back / m.tempo.down;
      m.head = { top: -1.6 + 0.8 * bell(), hit: 0.2 + 0.7 * bell(), up: 0.6 + 0.8 * bell() + (more.up || 0), upTop: 0 };
      if (view === 'face') m.hips = { back: 1.6 + 0.7 * bell(), top: 0, hit: 3 + 0.9 * bell(), end: 5, feet: 2.6 + bell() + (more.feet || 0) };
      else {
        const over = -0.5 + 1.8 * bell() + (more.over || 0);
        m.lean = { top: 2 + 2 * bell(), hit: 3 + 2.2 * bell() }; m.seat = 1.1 + 0.8 * bell(); m.plane = { back: 2 + bell(), down: 1.5 + over, over };
      }
      const checks = K.checks(m);
      full.push({ m, checks, fixes: K.toFix(checks) });
      list.push(P.keep(m, at - o.off, o.goes === null ? null : rnd() < (ball < 0 ? 0.01 : o.goes)));
      of.push(ball);
    };
    balls.forEach((b, i) => {
      if (rnd() < o.practice && when[i] - 14 > (i ? when[i - 1] : -Infinity)) swing(when[i] - 6 - 4 * rnd(), -1, {});
      if (rnd() >= o.missed) swing(when[i], i, o.more[kind.get(b.shot)] || {});
    });
    const r = K.session(full), id = 1700000000000 + day;
    out.runs.push({ id, date: s.date, tall: o.tall, list });
    out.of.push(of);
    out.track.push({ id, date: s.date, n: r.n, timed: r.timed, tempo: r.tempo && { mean: r.tempo.mean, low: r.tempo.low, high: r.tempo.high }, most: r.most, rows: r.rows });
  });
  return out;
}
module.exports = { behind };
