// Tests for the shot shape (js/shape.js): splitting a shot into its start line and its curve, what
// a club usually does and which of the two costs it more, and the words the page says it in.
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section } = global.T;
const SH = require('../js/shape.js');
const C = require('../js/core.js');
const FL = require('../js/flight.js');
const GM = require('../js/game.js');

// A shot that would finish `start` yds off line with no curve, and curves `curve` yds more. With no
// roll the curve in the air is all of it, so these are the screen's own numbers.
const ball = (start, curve, carry, club) => ({ club: club || '7i', carry_yds: carry || 120, total_yds: carry || 120, curve_ft: curve * 3, offline_ft: (start + curve) * 3 });
const balls = (list, carry, club) => list.map(([s, k]) => ball(s, k, carry, club));
const times = (n, s, k) => Array.from({ length: n }, () => [s, k]);
const club = (list, carry, name) => SH.ofClub(name || '7i', balls(list, carry, name));
const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${got}, not within ${by} of ${want}`);

section('shot shape: one shot, split in two');

const one = SH.split(ball(7, -8));
eq([one.start, one.curve, one.finish].map((v) => Math.round(v * 1e6) / 1e6), [7, -8, -1], '7 right with 8 of curve back to the left finishes 1 left');
eq([one.side.start, one.side.curve], [1, -1], 'started right, curved left');
eq(SH.split({ club: '7i', carry_yds: 120, total_yds: 131, curve_ft: 0, offline_ft: 21 }).curve, 0, 'a dead straight ball has no curve, however far it rolls');
near(SH.split({ club: '7i', carry_yds: 120, total_yds: 131, curve_ft: 0, offline_ft: 21 }).start, 7, 1e-9, '...so its start line is the whole of its miss');
// 10 yds of curve in the air and 20 of roll after 100 of carry: the roll carries on the way it was going
const roll = SH.split({ club: 'Driver', carry_yds: 100, total_yds: 120, curve_ft: 30, offline_ft: 37.2 });
near(roll.start, 0, 1e-9, 'started on line'); near(roll.curve, 12.4, 1e-9, 'the curve’s share of the roll is the curve’s');
['carry_yds', 'curve_ft', 'offline_ft'].forEach((k) => eq(SH.split(Object.assign(ball(3, 3), { [k]: null })), null, `nothing to split without ${k}`));
eq([SH.split(null), SH.split({}), SH.split(ball(1, 1, 1))], [null, null, null], 'no shot, an empty one, or one that never left the ground');
ok(SH.split(Object.assign(ball(3, 3), { total_yds: null })) != null, 'a shot with no total still splits');
near(FL.trajectory(ball(5, 4), { kind: 'iron', club: '7i' }).straight, 5, 1e-9, 'the flight says where it would finish with no curve');

// every shot the family has hit
const files = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'players.json'), 'utf8')).players.map((p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', p.file), 'utf8')));
let seen = 0, off = 0, angle = 0;
files.forEach((d) => d.sessions.forEach((s) => C.sessionShots(s).forEach((x) => {
  const r = SH.split(x);
  if (!r) return;
  seen++;
  off = Math.max(off, Math.abs(r.start + r.curve - x.offline_ft / 3));
  angle = Math.max(angle, Math.abs(r.deg - GM.facePathOf(x).start));
})));
ok(seen > 700, `splits the family’s shots (${seen})`);
ok(off < 1e-9, 'start and curve add up to the offline for every one');
ok(angle < 1e-9, 'the start line is the one the game and the replay use');

section('shot shape: from the direction it started in');

// A launch monitor that gives the direction a ball starts in, not how much it curves, says the same thing the other way
// round. inDir: one of theirs as such a one would have it, to a tenth of a degree.
const inDir = (x) => { const r = SH.split(x); return r ? Object.assign({}, x, { curve_ft: null, launch_dir_deg: Math.round(r.deg * 10) / 10 }) : x; };
near(FL.curveOf({ carry_yds: 100, total_yds: 120, offline_ft: 37.2, launch_dir_deg: 0 }), 30, 1e-9, 'started on line and finished 37.2 ft right after 20 of roll: 30 ft of curve in the air');
near(FL.curveOf({ carry_yds: 100, total_yds: 100, offline_ft: 0, launch_dir_deg: 5 }), -300 * Math.tan(5 * Math.PI / 180), 1e-9, 'started 5° right and came all the way back: a draw');
eq([FL.curveOf({ carry_yds: 100, curve_ft: -12, offline_ft: 30, launch_dir_deg: 9 }), FL.curveOf({ carry_yds: 100, curve_ft: 0, offline_ft: 30, launch_dir_deg: 9 })], [-12, 0], 'a curve that was measured is what counts');
eq([{ carry_yds: 100, offline_ft: 30 }, { carry_yds: 100, launch_dir_deg: 3 }, { offline_ft: 30, launch_dir_deg: 3 }, { carry_yds: 0, offline_ft: 30, launch_dir_deg: 3 }, {}, null].map((x) => FL.curveOf(x)), Array(6).fill(null), 'and with only half of it there’s nothing to say');
let yds = 0, both = 0;
files.forEach((d) => d.sessions.forEach((s) => C.sessionShots(s).forEach((x) => {
  const a = SH.split(x), b = a && SH.split(inDir(x));
  if (!a) return;
  both++;
  yds = Math.max(yds, Math.abs(a.start - b.start), Math.abs(a.curve - b.curve));
  if (a.finish !== b.finish) ok(false, `${x.id} finishes somewhere else`);
})));
ok(both > 700 && yds < 0.25, `every one of the family’s ${both} shots splits the same from its direction, to ${yds.toFixed(2)} yds`);
let told = 0, alike = 0;
files.forEach((d) => { const e = C.clubData(d.sessions); Object.keys(e).forEach((c) => { const p = SH.ofClub(c, e[c].solid), q = SH.ofClub(c, e[c].solid.map(inDir)); if (!p) return; told++; if (SH.title(p) === SH.title(q)) alike++; if (SH.workedOut(p) || !SH.workedOut(q)) ok(false, `${c}: says wrongly where its curve came from`); }); });
ok(told >= 20 && alike >= told - 1, `and ${alike} of their ${told} clubs are called the same (one that’s right on a line can go either way)`);
{
  const t = FL.trajectory(inDir(ball(5, -9)), { kind: 'iron', club: '7i' }), u = FL.trajectory(ball(5, -9), { kind: 'iron', club: '7i' }), bare = FL.trajectory(Object.assign(ball(5, -9), { curve_ft: null }), { kind: 'iron', club: '7i' });
  near(t.rest.x, u.rest.x, 1e-9, 'its flight finishes in the same place'); near(t.start, u.start, 1e-3, 'and starts on the same line');
  eq([t.estimated.indexOf('curve'), bare.estimated.indexOf('curve') >= 0], [-1, true], 'its curve isn’t a guess; one with no direction is');
}

section('shot shape: which way a club goes');

const sides = (p) => [p.side.start, p.side.curve];
eq(sides(club(times(10, 7, -8))), ['right', 'left'], 'starts right, curves left');
eq(sides(club(times(10, 1, 1))), ['line', 'straight'], 'a yard either way is on line and straight');
eq(sides(club([[7, 0], [-7, 0], [7, 0], [-7, 0], [6, 0]])), ['both', 'straight'], 'two left and three right goes both ways');
eq(sides(club([[7, 0], [-7, 0], [0, 0], [0, 0], [0, 0]])), ['line', 'straight'], 'one each way among the straight ones doesn’t');
eq(sides(club(times(6, 0, 0).concat(times(2, 7, 7), times(2, -7, -7)))), ['line', 'straight'], '...nor two each way when most fly straight');
eq(sides(club(times(9, 7, 0).concat(times(2, -7, 0)))), ['right', 'straight'], 'two left of eleven isn’t both ways');
eq(sides(club(times(8, 7, 0).concat(times(3, -7, 0)))), ['right', 'straight'], '...nor three left against eight right');
eq(sides(club(times(6, 7, 0).concat(times(3, -7, 0)))), ['both', 'straight'], 'three left against six right is');
const mix = club([[7, -8], [7, -8], [0, 0], [-7, 8], [7, 0]]);
eq([mix.starts, mix.curves], [{ left: 1, mid: 1, right: 3 }, { left: 2, mid: 2, right: 1 }], 'counts every shot’s start and curve');
eq([SH.ofClub('7i', []), SH.ofClub('7i', null), SH.ofClub('7i', [{ club: '7i', carry_yds: 120 }])], [null, null, null], 'a club with no curve or offline numbers has no shape');
const part = SH.ofClub('7i', balls(times(3, 7, -8)).concat({ club: '7i', carry_yds: 120, offline_ft: 90 }));
eq([part.n, part.of], [3, 4], 'a shot without a curve isn’t counted');

eq(SH.title(club(times(5, 7, -8))), 'Starts right, curves left', 'the title');
eq(SH.title(club(times(5, 0, 0))), 'Starts near the line, flies nearly straight', 'a straight one');
eq(SH.title(club(balls([]).concat([[7, 8], [-7, -8], [7, 8], [-7, -8]]))), 'Starts and curves both ways', 'both both ways');
eq(SH.title(club([[7, 8], [-7, 8], [7, 8], [-7, 8]])), 'Starts both ways, curves right', 'one of them both ways');
eq([SH.golfName(club(times(5, 7, -8)), 1), SH.golfName(club(times(5, 7, -8)), -1)], ['Push-draw', 'Pull-fade'], 'golf’s name for it, for either hand');
eq([SH.golfName(club(times(5, 0, 12)), 1), SH.golfName(club(times(5, 0, 0)), 1), SH.golfName(club([[7, 8], [-7, 8], [7, 8], [-7, 8]]), 1)], ['Slice', 'Straight', ''], 'a slice, a straight one, and no name for both ways');
// the page and the game say the same of the same shot
for (let s = -9; s <= 9; s += 1.5) for (let k = -14; k <= 14; k += 1.75) for (const h of [1, -1]) {
  const p = club(times(1, s, k));
  eq(SH.golfName(p, h), GM.shapeOf(p.deg, p.bend, p.carry, h), `the game’s name for ${s} and ${k}`);
}

section('shot shape: whole yards that add up');

eq(SH.yards({ start: 7.4, curve: -8.4, finish: -1 }), { start: 7, curve: -8, finish: -1 }, 'they add up as they are');
eq(SH.yards({ start: 8.6, curve: 3.8, finish: 12.4 }), { start: 8, curve: 4, finish: 12 }, '9 and 4 don’t make 12, so the start gives a little');
eq(SH.yards({ start: 0.4, curve: 0.4, finish: 0.8 }), { start: 0, curve: 1, finish: 1 }, 'two small ones that make a yard');
eq(SH.yards({ start: -0.2, curve: 0.1, finish: -0.1 }), { start: 0, curve: 0, finish: 0 }, 'no minus zero');
let sum = 0, gap = 0;
for (let i = 0; i < 4000; i++) {
  const s = Math.sin(i * 1.7) * 25, k = Math.cos(i * 2.3) * 40, y = SH.yards({ start: s, curve: k, finish: s + k });
  sum = Math.max(sum, Math.abs(y.start + y.curve - y.finish)); gap = Math.max(gap, Math.abs(y.start - s), Math.abs(y.curve - k), Math.abs(y.finish - s - k));
}
ok(sum === 0 && gap <= 1, `always add up, none more than a yard out (${gap})`);

section('shot shape: in words');

const say = (s, k, n) => SH.sentence(club(times(n || 5, s, k)), '7 iron');
eq(say(7, -8), 'On average your 7 iron starts 7 yds right and curves 8 yds back to the left, so it finishes 1 yd left.', 'back across the line');
eq(say(10, 13), 'On average your 7 iron starts 10 yds right and curves 13 yds more to the right, so it finishes 23 yds right.', 'farther the same way');
eq(say(-4, -11), 'On average your 7 iron starts 4 yds left and curves 11 yds more to the left, so it finishes 15 yds left.', 'the same to the left');
eq(say(0, 9), 'On average your 7 iron starts on line and curves 9 yds right, so it finishes 9 yds right.', 'only the curve');
eq(say(-1, 0), 'On average your 7 iron starts 1 yd left and flies straight, so it finishes 1 yd left.', 'only the start, and one yard');
eq(say(7, -7), 'On average your 7 iron starts 7 yds right and curves 7 yds back to the left, so it finishes on line.', 'back to the line');
eq(say(0, 0), 'On average your 7 iron starts on line, flies straight and finishes on line.', 'dead straight');
eq(SH.sentence(club([[7, 8], [-7, -8], [7, 8], [-7, -8]]), '7 iron'), 'On average your 7 iron starts on line, flies straight and finishes on line. But it starts and curves both ways, so the average hides the misses.', 'an average that hides misses both ways says so');
ok(/ But it curves both ways, so the average hides the misses\.$/.test(SH.sentence(club([[3, 12], [3, -14], [3, 12], [3, -14]]), 'driver')), 'just the curve');
ok(/ But it starts both ways, so the average hides the misses\.$/.test(SH.sentence(club([[12, 3], [-14, 3], [12, 3], [-14, 3]]), 'driver')), 'just the start');
ok(/finishes 44 yds right\. It starts both ways, though\.$/.test(SH.sentence(club([[20, 39], [-10, 39], [20, 39], [-10, 39]], 230, 'Driver'), 'driver')), 'an average far off line hides nothing, so it doesn’t say so');
eq(SH.how(club(times(5, -4, -11))), 'starts 4 yds left and curves 11 yds more to the left', 'how it got there');

section('shot shape: which of the two costs more');

const spread = (f) => club(Array.from({ length: 12 }, (x, i) => f((i - 5.5) * 3)));
const st = spread((v) => [v, 0]), cv = spread((v) => [0, v]), ev = spread((v) => [v / 2, v / 2]);
eq([st.share, st.cause], [1, 'start'], 'only the start line moves');
eq([cv.share, cv.cause], [0, 'curve'], 'only the curve moves');
near(ev.share, 0.5, 1e-9, 'half and half'); eq(ev.cause, 'even', '...is about equal');
const lop = club(times(12, 5, 39), 230, 'Driver');
near(lop.share, 5 / 44, 1e-9, 'a miss that’s always the same way counts too'); eq(lop.cause, 'curve', '...and it’s the curve');
const back = spread((v) => [v, -1.5 * v]);
eq([back.share, back.cause], [0, 'curve'], 'a start line the curve more than undoes: the curve, and never under 0%');
eq(club(times(9, 5, 39), 230, 'Driver').cause, null, 'under 10 shots is too few to say');
eq(club(times(12, 0, 0)).share, null, 'nothing missed, nothing to share');

eq([SH.advice(st).kind, SH.advice(cv).kind, SH.advice(ev).kind], ['start', 'curve', 'start'], 'the drill for each');
ok(/^Mostly the start line\./.test(SH.advice(st).text) && /^Mostly the curve\./.test(SH.advice(cv).text) && /about equally/.test(SH.advice(ev).text), 'and why');
eq(SH.advice(club(times(9, 5, 39), 230, 'Driver')), null, 'nothing to say from a few shots off line');
eq(SH.advice(club(times(12, 7, -8))), { kind: null, text: '12 of 12 finished within 10 yds of the line, so this shape works: keep it.' }, 'a shape that comes back to the line is one to keep');
eq(SH.advice(club([[7, -8], [-7, 8], [7, -8], [-7, 8], [7, 9]])), { kind: null, text: '4 of 5 finished within 10 yds of the line, so there’s nothing to fix here.' }, '...and with no one shape, nothing to fix');
eq(SH.advice(club(times(4, 0, 0))), null, 'four good ones are too few to call it');
// after a "needs work" line: how an average miss came about, or which of the two spreads them
eq(SH.why(club(times(5, -4, -11)), false), 'It starts 4 yds left and curves 11 yds more to the left.', 'why a club misses to one side');
eq([SH.why(st, true), SH.why(cv, true), SH.why(ev, true)], ['That’s mostly the line it starts on.', 'That’s mostly how much it curves.', 'That’s where it starts and how much it curves, about equally.'], 'why a club misses all over');
eq([SH.why(club(times(9, 5, 39)), true), SH.why(club(times(2, 5, 39)), false)], ['', ''], '...said only with enough shots');
// the drill each gets: the first of C.focusDrills' that he has (Dad's, M3's, and everybody else's)
const TIPS = require('../js/tips.js');
const drill = (who, kind) => C.focusDrills({ kind }, '7i').map((k) => k.split(':')).map(([f, d]) => (TIPS[who].focus.find((x) => x.id === f) || { drills: [] }).drills[+d]).filter(Boolean).map((d) => d.name)[0];
eq([drill('dad', 'start'), drill('dad', 'curve')], ['Gate drill for start line', 'Toe up to toe up'], 'Dad’s drills for the start line and the curve');
eq([drill('anyone', 'start'), drill('anyone', 'curve')], ['Gate drill for start line', 'Toe up to toe up'], 'and anyone else’s');
eq([drill('brother', 'start'), drill('brother', 'curve')], ['Gate drill for start line', 'Gate drill for start line'], 'M3’s: the gate, which has a step for a hook');

section('shot shape: the face and the path');

const fp = SH.swing(club(times(5, 7, -8)), 1), fl = SH.swing(club(times(5, -7, 8)), -1);
ok(fp.face > 0 && fp.path > fp.face, 'a push-draw: the face open, the path farther in-to-out');
ok(/^the clubface comes in [\d.]+° open and the swing path [\d.]+° in-to-out\. The face points [\d.]+° left of the path, and that’s what curves it left\.$/.test(fp.text), fp.text);
ok(/° open and the swing path [\d.]+° in-to-out\. The face points [\d.]+° right of the path, and that’s what curves it right\.$/.test(fl.text), 'the mirror image for a left-hander: ' + fl.text);
const nums = fp.text.match(/[\d.]+(?=°)/g).map(Number);
near(nums[1] - nums[0], nums[2], 1e-9, 'its three numbers add up as printed');
ok(/The two match, so it flies nearly straight\.$/.test(SH.swing(club(times(5, 7, 0)), 1).text), 'a push flies straight');
eq(SH.swing(club([[7, 8], [-7, -8], [7, 8], [-7, -8]]), 1), null, 'no one swing for a club that goes both ways');

section('shot shape: through the bag');

const name = (c) => C.clubName(c).toLowerCase();
const bag = (rows, h) => SH.bag(rows.map(([c, s, k, n]) => club(times(n || 6, s, k), 120, c)), name, h || 1);
eq(bag([['9i', 7, -8], ['8i', 7, -8], ['7i', 7, -8]]), ['All 3 of your clubs start right and curve left: a push-draw is your usual shape.', 'Every one of them averages within 5 yds of the line.'], 'one shape through the bag');
eq(bag([['9i', 7, -8], ['8i', 7, -8]], -1)[0], 'Both of your clubs start right and curve left: a pull-fade is your usual shape.', 'two clubs, left-handed');
eq(bag([['9i', 7, -8], ['8i', 7, 0], ['7i', 7, 8], ['5hy', 0, 0]]), ['3 of your 4 clubs start right. How they curve changes from club to club.', 'Farthest off line is your 7 iron: it starts 7 yds right and curves 8 yds more to the right, so it finishes 15 yds right.'], 'only the start is shared');
eq(bag([['9i', 7, -8], ['8i', 0, -8], ['7i', -7, -8]])[0], 'All 3 of your clubs curve left. Where they start changes from club to club.', 'only the curve is shared');
eq(bag([['9i', 7, 8], ['8i', -7, -8]])[0], 'No one shape through the bag: where they start and how they curve change from club to club.', 'nothing shared');
eq(bag([['9i', 7, 0], ['8i', 7, -8], ['7i', 7, -8], ['6i', -7, -8]])[0], '3 of your 4 clubs start right, and 3 curve left.', 'both shared, but not by the same clubs often enough to name it');
eq(bag([['9i', 7, 0], ['8i', 7, -8], ['7i', 0, -8]])[0], '2 of your 3 clubs start right, and 2 curve left.', '...for three clubs too');
eq(bag([['9i', 7, -8], ['8i', 7, -8, 4]]), [], 'one club with enough shots is no pattern');
eq([bag([]), bag([['9i', 7, -8]])], [[], []], 'nor is none, or one');

// what the page says about the family’s own clubs, whatever they hit next
files.forEach((d) => {
  const by = d.sessions.filter((s) => C.sessionShots(s).length).map((s) => [s.date, [s]]).concat([['recent', C.recentSessions(d.sessions)]]);
  by.forEach(([when, ss]) => {
    const e = C.clubData(ss), who = `${d.player && d.player.name} ${when}`;
    const L = C.sortClubs(Object.keys(e)).map((c) => SH.ofClub(c, e[c].solid)).filter(Boolean);
    L.forEach((p) => {
      const y = SH.yards(p), txt = [SH.title(p), SH.sentence(p, name(p.club)), (SH.advice(p) || {}).text, (SH.swing(p, 1) || {}).text].join(' ');
      if (y.start + y.curve !== y.finish) ok(false, `${who} ${p.club}: ${JSON.stringify(y)} doesn’t add up`);
      if (/undefined|NaN|null|-\d/.test(txt.replace(/^null|null$/g, ''))) ok(false, `${who} ${p.club}: ${txt}`);
      if (p.n === C.summarize(e[p.club].solid, 'offline_ft').n && Math.abs(p.finish - C.summarize(e[p.club].solid, 'offline_ft').avg / 3) > 1e-9) ok(false, `${who} ${p.club}: its finish isn’t the average miss`);
      if (p.starts.left + p.starts.mid + p.starts.right !== p.n || p.curves.left + p.curves.mid + p.curves.right !== p.n) ok(false, `${who} ${p.club}: the counts don’t add up`);
    });
    SH.bag(L, name, 1).forEach((t) => { if (/undefined|NaN|null/.test(t)) ok(false, `${who}: ${t}`); });
  });
});
ok(true, 'every club of every session reads right and adds up');
