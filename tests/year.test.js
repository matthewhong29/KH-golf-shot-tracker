// Tests for the year in one picture (js/year.js): each player's year from the data files, the words on
// the picture, and the drawing itself, on a pretend canvas that says what was drawn where.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const Y = require('../js/year.js');
const BK = require('../js/book.js');

section('your year in one picture: the numbers');

// The three of them, with their sessions up to Dec 6, 2026 (their phones add new ones).
const file = (id) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', id + '_golf_data.json'), 'utf8'));
const family = Object.fromEntries(['dad', 'matthew', 'brother'].map((id) => { const d = file(id); return [id, { names: d.clubs, sessions: d.sessions.filter((s) => s.date >= '2026-01-01' && s.date <= '2026-12-06') }]; }));
const words = (R, names) => Y.tiles(R, names).map((t) => [t.label, t.value, t.sub].concat(t.when || []).join(' / '));
const year = (id, rounds) => Y.of(family[id].sessions, 2026, rounds);
const dad = year('dad'), m2 = year('matthew'), m3 = year('brother');
eq([dad, m2, m3].map((R) => [R.shots, Y.when(R)]), [[414, '7 range sessions, August to December'], [206, '8 range sessions, May to August'], [212, '3 range sessions, November to December']], 'how many balls, and when');
eq([dad, m2, m3].map((R) => R.shots), Object.keys(family).map((id) => family[id].sessions.reduce((n, s) => n + (s.shots || []).length, 0)), 'every shot in the file counts, warm-ups and mis-hits too');
eq(words(dad, family.dad.names), ['Best run / 10 in a row / solid and on line / Nov 22', 'Longest shot / 182 yds / 5 hybrid / Nov 10', 'Best contact / 98% solid / 42 of 43 balls / Nov 12', 'Most-hit club / 5 hybrid / 101 shots'], 'Dad’s');
eq(words(m2, family.matthew.names), ['Best run / 6 in a row / solid and on line / May 3', 'Longest shot / 273 yds / driver / May 1', 'Best contact / 82% solid / 119 of 146 balls / May 1', 'Most-hit club / 9 iron / 61 shots'], 'M2’s');
eq(words(m3, family.brother.names), ['Best run / 21 in a row / solid and on line / Nov 12', 'Longest shot / 191 yds / driver / Nov 29', 'Best contact / 98% solid / 45 of 46 balls / Nov 29', 'Most-hit club / Pitching wedge / 43 shots'], 'M3’s');
eq([dad.bare.map((s) => s.id), m2.bare, m3.bare], [['2026-08-rapsodo'], [], []], 'Dad’s August session kept only its ranges, so none of its shots are in his 414');
// checked another way: the longest solid, full swing in the whole file, roll and all
Object.keys(family).forEach((id) => {
  const e = C.clubData(family[id].sessions), all = [].concat(...Object.keys(e).map((c) => e[c].solid)).map((x) => (x.total_yds == null ? x.carry_yds : x.total_yds)).filter((v) => v != null);
  eq(year(id).long.v, Math.max(...all), `${id}: the longest shot is the longest of all the solid ones`);
});

section('your year in one picture: the map');

eq([dad, m2, m3].map((R) => [R.map.length, R.off]), [[414, 0], [184, 22], [212, 0]], 'every ball with a place on it (22 of M2’s have no left or right)');
[['Dad', dad], ['M2', m2], ['M3', m3]].forEach(([who, R]) => {
  const run = R.map.filter((q) => q.run), long = R.map.filter((q) => q.long);
  eq([run.length, run.every((q) => Math.abs(q.x) <= C.GOALS.lineFt / 3)], [R.run.n, true], `${who}: the best run’s balls are marked, and all of them are in the strip`);
  eq(long.map((q) => q.y), [R.long.v], `${who}: so is the longest shot`);
});
eq([Y.caption(dad), Y.caption(m2)], [['Where every ball finished.', 'The strip is 10 yds each side.'], ['Where 184 of them finished.', 'The strip is 10 yds each side.']], 'under it: how many are on it');

section('your year in one picture: which year, and a small one');

const shot = (i, o) => ({ id: 's' + i, time: `10:${String(10 + i).padStart(2, '0')}`, club: '7i', carry_yds: 140 + (i % 4), total_yds: 148 + (i % 4), ball_speed_mph: 108, launch_deg: 17, apex_ft: 75, landing_deg: 43, curve_ft: 0, offline_ft: 6, ...o });
const day = (id, date, shots, o) => ({ id, date, device: 'Toptracer', shots, ...o });
const some = (n, o) => Array.from({ length: n }, (x, i) => shot(i, o));
eq(Y.years([day('a', '2025-06-01', some(2)), day('b', '2027-01-03', some(1)), day('c', '2026-06-01', some(1)), day('d', '2026-07-01', some(1)), day('e', '2024-01-01', []), { id: 'f', shots: some(1) }]), [2027, 2026, 2025], 'years with a shot in them, newest first');
eq([Y.years([]), Y.years(null)], [[], []], 'and none without one');
eq([Y.pick([2027, 2026], '2027-03-01'), Y.pick([2027, 2026], '2027-01-31'), Y.pick([2026], '2027-01-05'), Y.pick([2026], '2027-05-01'), Y.pick([2025], '2027-01-05'), Y.pick([], '2027-01-05')], [2027, 2026, 2026, 2026, 2025, null], 'this year’s, and in January the one that’s just over');
eq([Y.of([], 2026, []), Y.of(family.dad.sessions, 2025, []), Y.of([day('x', '2026-05-01', [], { summary: { PW: { carry_yds: { min: 60, max: 90 } } } })], 2026)], [null, null, null], 'no picture of a year with no shots in it');
{
  const R = Y.of([day('one', '2026-07-04', [shot(0)])], 2026, []);
  eq([Y.when(R), words(R, {}), R.map.length < Y.MAP_MIN], ['1 range session, in July', ['Longest shot / 148 yds / 7 iron / Jul 4', 'Most-hit club / 7 iron / 1 shot'], true], 'one shot: no run of one, and no map');
  ok(!/map/i.test(Y.alt(R, 'Dad', {})) && /^Dad’s 2026: 1 shot hit in 1 range session, in July\./.test(Y.alt(R, 'Dad', {})), 'and none in its words');
  // a session with only a rough date goes by its month
  const rough = Y.of([day('r', '2026-08-16', some(3), { date_note: 'Exact date not stated: on or before Aug 16.' })], 2026, []);
  eq(Y.tiles(rough, {}).map((t) => t.when || null), ['August', 'August', null], 'a day that isn’t exact is only its month');
  // half swings, a warm-up and mis-hits count as shots, and never as the longest
  const mix = Y.of([day('m', '2026-09-01', some(12).concat(shot(20, { partial: true, total_yds: 300, carry_yds: 290 }), shot(21, { carry_yds: 20, total_yds: 175, launch_deg: 1, apex_ft: 2, landing_deg: 4, ball_speed_mph: 70 })))], 2026, []);
  eq([mix.shots, mix.long.v], [14, 151], 'a half swing and a topped ball count as shots, but not as the longest');
  const none = Y.of([day('n', '2026-09-01', some(6, { total_yds: null, offline_ft: null }))], 2026, []);
  eq([none.long.v, none.run, none.map.length, none.off], [143, null, 0, 6], 'no roll: the longest carry; no left or right: no run and no map');
}

section('your year in one picture: a best round');

// a finished round: this many over par on each hole, on a par 72's first holes
const round = (id, date, over, name) => ({ id, date, name: name || 'Sharp Park', done: true, cards: Array.from({ length: 18 }, (x, i) => (i < over.length ? { n: i + 1, par: 4, score: 4 + over[i], putts: 2 } : { n: i + 1, par: 4 })) });
{
  const full = (over) => Array.from({ length: 18 }, () => over), nine = (over) => Array.from({ length: 9 }, () => over);
  const r1 = round('r1', '2026-06-01', full(2)), r2 = round('r2', '2026-07-01', full(1)), r3 = round('r3', '2026-07-09', nine(0)), cut = round('r4', '2026-02-02', nine(1).concat([4, 4, 4]));
  ok([r1, r2, r3, cut].every((r) => BK.stats([r]).holes) && BK.hcpHoles(r2).holes === 18 && BK.hcpHoles(cut).holes === 9, 'made-up rounds the stat book reads: two of 18, a nine, and one stopped after 12');
  const best = (list) => { const t = Y.tiles(Y.of(family.dad.sessions, 2026, list), family.dad.names).find((x) => x.label === 'Best round'); return t ? [t.value, t.sub, t.when].join(' / ') : null; };
  eq(best([r1, r2, r3]), '90 / Sharp Park / Jul 1', 'his lowest 18, before any nine');
  eq(best([r3, cut]), '36 for 9 holes / Sharp Park / Jul 9', 'with none, his best nine');
  eq(best([cut]), '45 for 9 holes / Sharp Park / Feb 2', 'a round stopped after 12 counts as its front nine, not as 12');
  eq(best([round('r5', '2026-08-01', [1, 1, 1])]), null, 'three holes aren’t a round to boast about');
  eq([best([round('r6', '2025-08-01', full(0))]), best([])], [null, null], 'nor is last year’s');
  const R = Y.of(family.dad.sessions, 2026, [r1, cut]);
  eq([Y.when(R), words(R, family.dad.names).length, words(R, family.dad.names)[3]], ['7 range sessions and 2 rounds, February to December', 4, 'Best contact / 98% solid / 42 of 43 balls / Nov 12'], 'his rounds count in when, and the best one takes the club’s place');
}

section('your year in one picture: the drawing');

// A pretend canvas: it notes the words, the rectangles and the dots. Its letters are as wide as the
// widest of their kind in Inter at its boldest (a share of their size), so what fits here fits there.
const WIDE = [[/ /, 0.27], [/[ijlI]/, 0.29], [/[’',.:;!]/, 0.36], [/[()t|/f]/, 0.41], [/[r1-]/, 0.47], [/[mM]/, 0.94], [/w/, 0.86], [/[W%@…]/, 1.06], [/[a-z]/, 0.65], [/\d/, 0.69], [/./, 0.78]];
const wideOf = (t) => Array.from(String(t)).reduce((n, ch) => n + WIDE.find((w) => w[0].test(ch))[1], 0);
function canvas() {
  const c = { words: [], dots: [], rects: [], bad: [], width: 0, height: 0 };
  const num = (what, a) => { if (!a.every((v) => typeof v === 'number' && isFinite(v))) c.bad.push(what + ' ' + a.join(', ')); };
  let base = [0, 0, 1], stack = [], arc = null;
  const at = (X, Y) => [base[0] + X * base[2], base[1] + Y * base[2]];
  const ctx = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', textAlign: 'left', textBaseline: '',
    save() { stack.push(base.slice()); }, restore() { base = stack.pop(); }, translate(X, Y) { num('translate', [X, Y]); base = [...at(X, Y), base[2]]; }, scale(a) { num('scale', [a]); base[2] *= a; }, clip() {},
    beginPath() { arc = null; }, closePath() {}, moveTo(...a) { num('moveTo', a); }, lineTo(...a) { num('lineTo', a); }, rect(...a) { num('rect', a); }, roundRect(...a) { num('roundRect', a); },
    arc(X, Y, r) { num('arc', [X, Y, r]); arc = { X, Y, r }; }, fill() { if (arc) c.dots.push({ ...arc, fill: ctx.fillStyle }); }, stroke() { if (arc) c.dots.push({ ...arc, line: ctx.strokeStyle }); },
    fillRect(X, Y, w, h) { num('fillRect', [X, Y, w, h]); c.rects.push({ X: at(X, Y)[0], Y: at(X, Y)[1], w: w * base[2], h: h * base[2] }); },
    size() { return +/ (\d+(?:\.\d+)?)px /.exec(ctx.font)[1]; },
    measureText(t) { return { width: wideOf(t) * ctx.size() }; },
    fillText(t, X, Y) { num('fillText', [X, Y]); c.words.push({ t, X, Y, w: ctx.measureText(t).width, s: ctx.size(), fill: ctx.fillStyle }); }
  };
  c.getContext = (kind) => (kind === '2d' ? ctx : null);
  return c;
}
const drawn = (R, o) => { const c = canvas(); eq(Y.draw(c, R, o), c, 'it gives the canvas back'); return c; };
// what no picture may do: a number that isn't one, words outside it, too small, or over the next column
const wrong = (c) => c.bad.concat(c.words.filter((w) => w.X < 0 || w.X + w.w > Y.W - 40 || w.Y - w.s < 0 || w.Y > c.height - 30).map((w) => 'outside: ' + w.t), c.words.filter((w) => w.s < 28).map((w) => 'small: ' + w.t),
  c.words.filter((w, i) => c.words.some((v, j) => j > i && w.X < v.X + v.w && v.X < w.X + w.w && w.Y - w.s * 0.7 < v.Y && v.Y - v.s * 0.7 < w.Y)).map((w) => 'over another: ' + w.t));
[['Dad', dad, 'dad'], ['M2', m2, 'matthew'], ['M3', m3, 'brother']].forEach(([who, R, id]) => {
  const c = drawn(R, { who, names: family[id].names, asOf: '2026-12-27' });
  eq([c.width, c.height, wrong(c)], [1080, 1350, []], `${who}’s: 1080 by 1350, and every word has its own space`);
  const has = c.words.map((w) => w.t), need = ['The H Golf', 'As of Dec 27', `${who}’s 2026`, String(R.shots), 'shots hit', Y.when(R), ...Y.caption(R), ...Y.tiles(R, family[id].names).flatMap((t) => [t.label, t.value, t.sub + (t.when ? ', ' + t.when : '')])];
  eq(need.filter((t) => has.indexOf(t) < 0), [], `${who}’s: everything it should say, in full`);
  const dot = c.dots.filter((d) => d.fill && d.r === 6.5).length, run = c.dots.filter((d) => d.fill && d.r === 9).length;
  eq([dot + run + 1, run], [R.map.length + (R.map.some((q) => q.run && q.long) ? 1 : 0), R.run.n], `${who}’s: a dot for every ball, the best run’s in dark green, and the longest`);
  ok(c.dots.filter((d) => d.r === 6.5 || d.r === 9).every((d) => d.X > 64 + 8 && d.X < 64 + 500 - 8 && d.Y > 524 + 8 && d.Y < 524 + 670 - 8), `${who}’s: and all of them on the map`);
});
{
  const over = drawn(dad, { who: 'Dad', names: family.dad.names, asOf: '' });
  ok(!over.words.some((w) => /As of/.test(w.t)), 'a year that’s over has no “as of”');
  // no map: the numbers go two across, and it's shorter
  const few = Y.of([day('one', '2026-07-04', [shot(0), shot(1)])], 2026, []), s = drawn(few, { who: 'Dad', names: {}, asOf: '' });
  eq([s.width, s.height < 1000, wrong(s), s.dots.length], [1080, true, [], 0], 'two shots: a shorter picture, with no map');
  eq([s.words.some((w) => w.t === '2 in a row'), s.words.some((w) => /finished|strip/.test(w.t))], [true, false], 'and nothing about one');
  const one = drawn(Y.of([day('one', '2026-07-04', [shot(0)])], 2026, []), { who: 'Dad', names: {}, asOf: '' });
  ok(one.words.some((w) => w.t === 'shot hit') && !wrong(one).length, 'one shot is a shot, not shots');
  // the busiest year there could be, and the longest names
  const big = { ...dad, shots: 12345, rounds: 48, sessions: 112, first: 8, last: 11, round: { v: 101, holes: 18, r: { name: 'The Old Course at Somewhere-on-Sea Golf and Country Club', date: '2026-10-10' } } };
  const b = drawn(big, { who: 'Grandfather Maximilian', names: { '5hy': '5 hybrid (the one with the long, long name)' }, asOf: '2026-12-31' });
  eq(wrong(b), [], 'a year of 12,345 shots, long names and all: still nothing over anything else');
  ok(b.words.some((w) => w.t === '12,345') && b.words.some((w) => /^The Old Course .*…, Oct 10$/.test(w.t)), 'a name too long for its space loses its end, not its day');
  // every ball in one spot, and every ball short
  const dot = drawn(Y.of([day('p', '2026-07-04', some(8, { club: 'SW', carry_yds: 60, total_yds: 60, offline_ft: 0, ball_speed_mph: 60, launch_deg: 40, apex_ft: 50, landing_deg: 52 }))], 2026, []), { who: 'M3', names: {}, asOf: '' });
  eq([wrong(dot), dot.words.filter((w) => /^\d+$/.test(w.t) && w.s === 28).map((w) => w.t)], [[], ['25', '50']], 'eight wedges to one spot: a line every 25 yds, and nothing goes wrong');
}
