// Made-up rounds of the Game, for tests/records.test.js and scripts/sims-check.js: one as the Game has it while it's played
// (js/game.js), and one that's over as each phone used to list it, before his account kept them (js/records.js).
'use strict';
const GG = require('../js/game.js');
const COURSES = require('../js/courses.js');

const FRONT = [1, 2, 3, 4, 5, 6, 7, 8, 9], BACK = [10, 11, 12, 13, 14, 15, 16, 17, 18], ALL = FRONT.concat(BACK);
const LABEL = new Map([[ALL, '18 holes'], [FRONT, 'Front 9'], [BACK, 'Back 9']]);
const at = (id) => COURSES.get(id || 'harding-park');
const par = (holes, id) => holes.map((n) => at(id).holes.find((h) => h.n === n).par);

// What he made on the first of its holes, and how his tee shots went there: { hole: yards in the fairway on a par 4 or 5, feet
// from the pin on a par 3 }. Anywhere else they're in the rough. o: { course, tee, mode, easy, started, seed }, and how each
// shot was hit, kind for all of them or kinds by the hole ('live' real balls, 'real' a swipe, 'meter').
function round(holes, scores, tee = {}, o = {}) {
  const r = Object.assign(GG.newRound(at(o.course), { tee: o.tee || 'white', holes, mode: o.mode || 'live', easy: !!o.easy, date: o.started || '2027-01-02', seed: o.seed == null ? 123456 : o.seed }), { v2: 2, label: LABEL.get(holes) || `Hole ${holes[0]}` });
  scores.forEach((s, i) => {
    const c = r.cards[i], v = tee[c.n], kind = (o.kinds || {})[c.n] || o.kind || 'live', three = c.par === 3;
    const first = { kind, club: three ? '8i' : 'Driver', from: [0, 0], to: three ? [3, c.yds] : [0, v == null ? 210 : v], lie0: 'tee', result: v === 0 ? 'holed' : 'ok', lie: v == null ? 'rough' : three ? 'green' : 'fairway' };
    if (three && v != null) first.pinFt = v;
    Object.assign(c, { done: true, score: s, strokes: s, shots: [first].concat(Array.from({ length: Math.max(0, s - 1) }, (_, k) => ({ kind: k > s - 4 ? 'putt' : kind, club: '9i', from: [0, 0], to: [0, 9], lie: 'green', result: 'ok' }))) });
  });
  r.idx = Math.min(scores.length, r.cards.length - 1);
  return r;
}
// One that's over, in the list each phone kept: its scores, and nothing of where his shots went.
function listed(date, label, scores, o = {}) {
  return Object.assign({ date, course: 'harding-park', tee: 'white', holes: scores.length, label, strokes: scores.reduce((a, b) => a + b, 0), par: par(FRONT).slice(0, scores.length).reduce((a, b) => a + b, 0), toPar: 0, mode: 'swing', modes: ['swing'], scores }, o);
}

module.exports = { FRONT, BACK, ALL, par, round, listed };
