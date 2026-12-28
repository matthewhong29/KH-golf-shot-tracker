// A pretend canvas for the tests of the pictures he texts (tests/year.test.js and tests/day.test.js), and
// what's wrong with one drawn on it. It notes the words, the rectangles, the rounded boxes and the dots. Its
// letters are as wide as the widest of their kind in Inter at its boldest (a share of their size), so what
// fits here fits there.
'use strict';
const WIDE = [[/ /, 0.27], [/[ijlI]/, 0.29], [/[’',.:;!]/, 0.36], [/[()t|/f]/, 0.41], [/[r1-]/, 0.47], [/[mM]/, 0.94], [/w/, 0.86], [/[W%@…]/, 1.06], [/[a-z]/, 0.65], [/\d/, 0.69], [/./, 0.78]];
const wideOf = (t) => Array.from(String(t)).reduce((n, ch) => n + WIDE.find((w) => w[0].test(ch))[1], 0);
function canvas() {
  const c = { words: [], dots: [], rects: [], boxes: [], bad: [], width: 0, height: 0 };
  const num = (what, a) => { if (!a.every((v) => typeof v === 'number' && isFinite(v))) c.bad.push(what + ' ' + a.join(', ')); };
  let base = [0, 0, 1], stack = [], arc = null, box = null;
  const at = (X, Y) => [base[0] + X * base[2], base[1] + Y * base[2]];
  const ctx = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', textAlign: 'left', textBaseline: '',
    save() { stack.push(base.slice()); }, restore() { base = stack.pop(); }, translate(X, Y) { num('translate', [X, Y]); base = [...at(X, Y), base[2]]; }, scale(a) { num('scale', [a]); base[2] *= a; }, clip() {},
    beginPath() { arc = box = null; }, closePath() {}, moveTo(...a) { num('moveTo', a); }, lineTo(...a) { num('lineTo', a); }, rect(...a) { num('rect', a); }, roundRect(...a) { num('roundRect', a); box = { X: at(a[0], a[1])[0], Y: at(a[0], a[1])[1], w: a[2] * base[2], h: a[3] * base[2] }; },
    arc(X, Y, r) { num('arc', [X, Y, r]); arc = { X, Y, r }; }, fill() { if (arc) c.dots.push({ ...arc, fill: ctx.fillStyle }); if (box) c.boxes.push({ ...box, fill: ctx.fillStyle }); }, stroke() { if (arc) c.dots.push({ ...arc, line: ctx.strokeStyle }); },
    fillRect(X, Y, w, h) { num('fillRect', [X, Y, w, h]); c.rects.push({ X: at(X, Y)[0], Y: at(X, Y)[1], w: w * base[2], h: h * base[2] }); },
    size() { return +/ (\d+(?:\.\d+)?)px /.exec(ctx.font)[1]; },
    measureText(t) { return { width: wideOf(t) * ctx.size() }; },
    fillText(t, X, Y) { num('fillText', [X, Y]); c.words.push({ t, X, Y, w: ctx.measureText(t).width, s: ctx.size(), fill: ctx.fillStyle }); }
  };
  c.getContext = (kind) => (kind === '2d' ? ctx : null);
  return c;
}
// What no picture may do: a number that isn't one, words outside it, too small, or over other words.
const wrong = (c) => c.bad.concat(c.words.filter((w) => w.X < 0 || w.X + w.w > c.width - 40 || w.Y - w.s < 0 || w.Y > c.height - 30).map((w) => 'outside: ' + w.t), c.words.filter((w) => w.s < 28).map((w) => 'small: ' + w.t),
  c.words.filter((w, i) => c.words.some((v, j) => j > i && w.X < v.X + v.w && v.X < w.X + w.w && w.Y - w.s * 0.7 < v.Y && v.Y - v.s * 0.7 < w.Y)).map((w) => 'over another: ' + w.t));

module.exports = { canvas, wrong };
