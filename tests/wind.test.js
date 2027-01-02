// Tests for the wind (js/wind.js): the ball's flight against TrackMan's tour averages and published
// wind tests, matching a club from what the range screen shows, the roll, and the yards the page
// adds up. Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const { eq, ok, section } = global.T;
const PEOPLE = require('./people.js');
const W = require('../js/wind.js');

const near = (got, want, by, label) => ok(Math.abs(got - want) <= by, `${label}: ${Math.round(got * 10) / 10}, not within ${by} of ${want}`);

section('wind: the flight in still air');

// TrackMan's averages: ball speed (mph), launch (deg), spin (rpm) → carry (yds), height (ft), landing (deg)
const TOUR = {
  'PGA Tour driver': [167, 10.9, 2686, 275, 96, 38], 'PGA Tour 6 iron': [127, 14.1, 6231, 183, 90, 50], 'PGA Tour 7 iron': [120, 16.3, 7097, 172, 96, 50],
  'LPGA Tour driver': [140, 13.2, 2611, 218, 75, 37], 'LPGA Tour 5 iron': [112, 14.8, 5081, 161], 'LPGA Tour 6 iron': [109, 17.1, 5943, 152], 'LPGA Tour 7 iron': [104, 19, 6699, 141],
  'LPGA Tour 8 iron': [100, 20.8, 7494, 130], 'LPGA Tour 9 iron': [93, 23.9, 7589, 119], 'LPGA Tour pitching wedge': [86, 25.7, 8403, 107, 69, 48]
};
const ball = (name) => { const t = TOUR[name]; return { ball: t[0], launch: t[1], spin: t[2], drag: 1 }; };
Object.keys(TOUR).forEach((name) => {
  const t = TOUR[name], z = W.fly(ball(name));
  near(z.carry, t[3], 4.5, `${name} carries`);
  if (t[4]) { near(z.apex, t[4], 5, `${name} climbs`); near(z.land, t[5], 5.5, `${name} lands at`); }
});
const still = W.fly(ball('PGA Tour 7 iron'));
eq([still.side, W.fly(ball('PGA Tour 7 iron'), {}).carry], [0, still.carry], 'no wind is still air, dead straight');
// it lands between two steps of the sums, so a little more speed is always a little more carry
const creep = Array.from({ length: 20 }, (x, i) => W.fly({ ball: 90 + (i + 1) / 20, launch: 22, spin: 5200 }).carry - W.fly({ ball: 90 + i / 20, launch: 22, spin: 5200 }).carry);
ok(creep.every((d) => d > 0 && d < 0.2), 'the carry grows evenly with the ball speed');

// a spin leaning over bends it: TrackMan has a 200-yd shot curving about 15 yds at 10° and 3 yds at 2°, and a 150-yd one
// 2.2 yds left at -2°
[['a 200-yd drive', { club: 'Driver', carry: 200, ball: 128, launch: 14 }], ['a 200-yd iron', { club: '4i', carry: 200, ball: 134, launch: 14 }]].forEach(([name, n]) => {
  near(W.bend(n, 10), 15, 4, `${name} with its spin tilted 10° right curves right`);
  near(W.bend(n, 2), 3, 0.8, `${name} at 2°`);
});
near(W.bend({ club: '7i', carry: 150, ball: 108, launch: 18 }, -2), -2.2, 0.6, 'a 150-yd iron at 2° left curves left');
eq([W.bend({ club: '7i', carry: 150 }, 0), W.bend({ club: '7i', carry: 150 }, null), W.bend({ club: '7i' }, 5)], [0, 0, 0], 'level, or with nothing to go by, it doesn’t');
eq(W.fly(Object.assign({ tilt: 0 }, ball('PGA Tour 7 iron'))).carry, still.carry, 'and a level one flies as it always did');
near(W.match({ club: '7i', carry: 150, ball: 108, launch: 18, spin: 5200, apex: 80 }).spin, 5200, 0.1, 'a spin that was measured is the one it’s flown with');

section('wind: against published tests');

const carry = (name, along) => W.effect(ball(name), { along }).carry;
near(carry('PGA Tour 7 iron', -10), -17, 1.5, 'a tour 7 iron into 10 mph');
near(carry('PGA Tour 7 iron', 10), 13, 1.5, 'and with it behind');
near(carry('PGA Tour 6 iron', -20), -39, 2, 'a tour 6 iron into 20 mph');
near(carry('PGA Tour 6 iron', 20), 23, 5, 'and with it behind');
near(carry('PGA Tour driver', -10), -17, 3, 'a tour driver into 10 mph');
near(carry('PGA Tour driver', 10), 12, 3, 'and with it behind');
near(carry('LPGA Tour 6 iron', -10), -12, 1.5, 'a 153-yd 6 iron into 10 mph');
near(carry('LPGA Tour 6 iron', 10), 8, 1.5, 'and with it behind');
near(carry('LPGA Tour 6 iron', -15), -20, 2, 'a 153-yd 6 iron into 15 mph');
near(carry('LPGA Tour 6 iron', 15), 12, 3, 'and with it behind');
near(W.effect(ball('LPGA Tour 6 iron'), { across: 20 }).side, 26, 4, 'a 153-yd 6 iron across 20 mph is pushed');
near(W.effect(ball('PGA Tour driver'), { across: 10 }).side, 14, 3, 'a tour driver across 10 mph is pushed');
// the total too: a tour drive in 30 mph, -91 yds in all into it and +84 with it
const all = (along) => { const e = W.effect(ball('PGA Tour driver'), { along }); return e.carry + e.roll; };
near(all(-30), -91, 20, 'a tour drive’s total into 30 mph');
near(all(30), 84, 15, 'and with it behind');

section('wind: what it does, club by club');

Object.keys(TOUR).forEach((name) => {
  const f = ball(name), e = (w) => W.effect(f, w), into = e({ along: -10 }), with10 = e({ along: 10 });
  ok(into.carry < 0 && with10.carry > 0 && -into.carry > with10.carry, `${name}: into the wind costs more carry than the same wind behind gives back`);
  ok(into.roll < 0 && with10.roll > 0, `${name}: less roll into it, more with it`);
  ok(into.blown.land > into.still.land && into.blown.speed < into.still.speed && into.blown.apex > into.still.apex, `${name}: into it the ball climbs, and drops steeper and slower`);
  ok(with10.blown.land < with10.still.land && with10.blown.speed > with10.still.speed, `${name}: with it the ball comes in flatter and faster`);
  ok(e({ along: -20 }).carry < 2 * into.carry, `${name}: twice the wind in the face costs more than twice as much`);
  ok(e({ across: 10 }).side > 0 && Math.abs(e({ across: 10 }).carry) < 1.5, `${name}: a crosswind pushes it and leaves the carry alone`);
  near(e({ across: 20 }).side, 2 * e({ across: 10 }).side, 0.5, `${name}: twice the crosswind, twice the push`);
  near(e({ across: -10 }).side, -e({ across: 10 }).side, 1e-6, `${name}: the other way, the same`);
});
ok(-carry('PGA Tour driver', -10) > -carry('LPGA Tour driver', -10), 'a faster drive is up in the wind longer, and loses more');

section('wind: matching a club from the range screen');

// made-up clubs: their numbers in still air, then back to the spin and the drag they came from
[['7i', 90, 22, 5200, 1.12], ['PW', 72, 31, 4600, 1.05], ['5hy', 104, 17, 4900, 1.1], ['Driver', 130, 13, 2300, 0.97], ['3w', 112, 11, 3900, 1.2], ['SW', 60, 40, 3000, 1.3]].forEach(([club, speed, launch, spin, drag]) => {
  const z = W.fly({ ball: speed, launch, spin, drag }), f = W.match({ club, carry: z.carry, ball: speed, launch, apex: z.apex }), back = W.fly(f);
  near(f.spin, spin, spin * 0.06, `${club}: its spin`);
  near(f.drag, drag, 0.02, `${club}: its drag`);
  near(back.carry, z.carry, 0.2, `${club}: its carry`);
  near(back.apex, z.apex, 0.2, `${club}: its height`);
});
// whole numbers, as the screen shows them
const seven = W.match({ club: '7i', carry: 111, ball: 88, launch: 23, apex: 60 }), z7 = W.fly(seven);
near(z7.carry, 111, 0.6, 'a 7 iron from the screen: its carry');
near(z7.apex, 60, 0.6, 'and its height');
eq([seven.ball, seven.launch], [88, 23], 'with the ball speed and the launch it showed');
// without the height, or the ball speed too: the club's usual flight, to the same carry
const chart = W.match({ club: '7i', carry: 153, ball: 107 }), bare = W.match({ club: '7i', carry: 153 });
near(W.fly(chart).carry, 153, 0.3, 'a yardage chart’s 7 iron');
eq([chart.ball, chart.launch, Math.round(chart.spin)], [107, 19, Math.round(6700 * 107 / 120)], 'at its ball speed, with a usual launch, and the spin a 7 iron hit that hard has (a tour player’s is 120 mph)');
near(W.fly(bare).carry, 153, 0.3, 'a carry and nothing else');
near(bare.ball, 110, 4, 'takes a believable ball speed');
near(W.effect(chart, { along: -10 }).carry, W.effect(bare, { along: -10 }).carry, 2, 'and the wind does about the same to both');
near(W.fly(W.match({ club: 'PW', carry: 100, ball: 85, launch: 27 })).carry, 100, 0.3, 'a launch but no height');
near(W.fly(W.match({ club: '7i', carry: 130, ball: 40, launch: 20, apex: 60 })).carry, 130, 0.6, 'a ball speed that can’t be right doesn’t stop it');
near(W.fly(W.match({ club: '7i', carry: 110, ball: 90, launch: 20, apex: 400 })).carry, 110, 0.6, 'nor does a height');
eq([W.match(null), W.match({}), W.match({ club: '7i', carry: 0 }), W.match({ club: '7i', carry: null, ball: 90 }), W.match({ club: '7i', carry: 900 })], [null, null, null, null, null], 'nothing to go on, or nonsense: null');
eq([W.usual('5w')[0], W.usual('4hy')[0], W.usual('2i'), W.usual('AW'), W.usual('?')], [W.usual('3w')[0], W.usual('5hy')[0], W.usual('3i'), W.usual('GW'), W.usual('7i')], 'every club has a usual flight');
ok(['Driver', '3w', '5hy', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'].every((c, i, a) => !i || W.usual(c)[1] > W.usual(a[i - 1])[1] || c === '4i'), 'shorter clubs spin more');

section('wind: the roll');

// how a ball that lands like this runs on, on the range's flat ground
[[54, 25, 25], [52, 30, 18], [50, 35, 11], [50, 40, 6], [47, 45, 3], [46, 50, 1], [44, 60, 0]].forEach(([speed, land, yds]) => near(W.rolls(speed, land), yds, 1.6, `landing at ${land}° and ${speed} mph`));
ok([10, 20, 30, 40, 50, 60].every((a) => W.rolls(50, a) > W.rolls(50, a + 5) && W.rolls(60, a) > W.rolls(50, a)), 'flatter or faster always rolls more');
ok(W.rolls(0, 45) === 0 && W.rolls(-5, 45) === 0 && isFinite(W.rolls(50, -10)), 'and never breaks');

section('wind: the yards on the page');

const club = { carry: 153, roll: 7, flight: chart };
const calm = W.play(club, W.windOf('calm', 10));
eq(calm, { carry: 153, roll: 7, total: 160, dCarry: 0, dRoll: 0, dTotal: 0, side: 0 }, 'no wind: his own numbers');
eq([W.play(club, null), W.play(club, W.windOf('into', 0))], [calm, calm], 'no wind picked, or none blowing');
['into', 'behind', 'across'].forEach((dir) => [5, 10, 15, 20, 25].forEach((mph) => {
  const p = W.play(club, W.windOf(dir, mph));
  eq([p.total, p.dTotal, p.carry - p.dCarry, p.roll - p.dRoll], [p.carry + p.roll, p.dCarry + p.dRoll, 153, 7], `${dir} ${mph}: the numbers add up`);
  ok([p.carry, p.roll, p.total, p.side].every((v) => Number.isInteger(v) && v >= 0), `${dir} ${mph}: whole yards, none under nought`);
}));
const at = (dir, mph) => W.play(club, W.windOf(dir, mph));
ok(at('into', 10).carry < 145 && at('into', 10).roll < 7 && at('into', 20).carry < at('into', 10).carry, 'into it: shorter, with less roll');
ok(at('behind', 5).carry > 153 && at('behind', 5).roll > 7 && at('behind', 5).dCarry < -at('into', 5).dCarry + 1, 'behind: longer, with more roll');
ok(at('across', 10).side > 5 && at('into', 10).side === 0, 'only a crosswind pushes it');
eq(W.play({ carry: 153, roll: null, flight: chart }, W.windOf('into', 10)), Object.assign({}, at('into', 10), { roll: null, total: null, dRoll: null, dTotal: null }), 'a screen with no total: the carry alone');
eq(W.play({ carry: 153, roll: 7, flight: null }, W.windOf('into', 10)), calm, 'no flight to blow about: the numbers as they are');
eq(W.play({ carry: 12, roll: 1, flight: W.match({ club: 'LW', carry: 12 }) }, W.windOf('into', 25)).roll, 0, 'a roll can’t go under nought');
eq([W.windOf('into', 10), W.windOf('behind', 5), W.windOf('across', 15, 0.8), W.windOf('calm', 20), W.windOf('into', -3), W.windOf('into', 'x')],
  [{ along: -10, across: 0, air: 1 }, { along: 5, across: 0, air: 1 }, { along: 0, across: 15, air: 0.8 }, { along: 0, across: 0, air: 1 }, { along: 0, across: 0, air: 1 }, { along: 0, across: 0, air: 1 }].map((w) => ({ along: w.along + 0, across: w.across, air: w.air })), 'the wind he picks');

section('wind: thin air');

near(W.thinAt(6250), 0.83, 0.01, 'the air at 6,250 ft');
eq([W.thinAt(0), W.thinAt(null), W.thinAt(undefined)], [1, 1, 1], 'by the sea');
near(W.fly(ball('PGA Tour driver'), { air: W.thinAt(6250) }).carry / W.fly(ball('PGA Tour driver')).carry, 1.07, 0.02, 'a drive carries about 7% farther up there');
const high = W.play(club, W.windOf('into', 10, W.thinAt(6250)), 1.0725);
eq(high.carry - high.dCarry, 164, 'his carry up there');
ok(high.dCarry < 0 && high.dCarry >= at('into', 10).dCarry, 'where the wind has less air to push with');

section('wind: landing on higher or lower ground');

const iron7 = W.match({ club: '7i', carry: 150, ball: 108, launch: 18, apex: 82 }), flat = W.fly(iron7), up20 = W.fly(iron7, null, 20), down20 = W.fly(iron7, null, -20);
eq([W.fly(iron7, null, 0), W.fly(iron7, {}, undefined)], [flat, flat], 'level ground: as it always flew');
const slope = (deg) => 20 / 3 / Math.tan(deg * Math.PI / 180); // 20 ft, by the angle it comes down at
near(flat.carry - up20.carry, slope((flat.land + up20.land) / 2), 0.4, '20 ft up costs what its way down says');
near(down20.carry - flat.carry, slope((flat.land + down20.land) / 2), 0.4, 'and 20 ft down gives it');
ok(flat.carry - up20.carry > down20.carry - flat.carry && up20.land < flat.land && flat.land < down20.land, 'it’s steeper the lower it gets, so a climb costs more than a drop gives');
ok(up20.time < flat.time && flat.time < down20.time && up20.apex === flat.apex && down20.apex === flat.apex, 'on the same way through the air');
const wall = W.fly(iron7, null, 400);
ok(wall.carry > 60 && wall.carry < up20.carry && [wall.side, wall.land, wall.speed, wall.time].every(isFinite), 'ground higher than it climbs stops it at its top');

section('wind: which way it blows on a hole');

const round = (w) => [Math.round(w.along * 10) / 10 + 0, Math.round(w.across * 10) / 10 + 0];
eq([[0, 0], [180, 0], [270, 0], [90, 0], [90, 90], [45, 225], [0, 90], [315, 45]].map(([from, head]) => round(W.blowing(from, head, 10))),
  [[-10, 0], [10, 0], [0, 10], [0, -10], [-10, 0], [10, 0], [0, 10], [0, 10]], 'from in front, behind, the left (it pushes right) and the right, whichever way the hole runs');
eq(round(W.blowing(330, 0, 10)), [-8.7, 5], 'at a slant, some of each');
eq([[0, 0], [20, 0], [30, 0], [330, 0], [90, 0], [270, 0], [150, 0], [210, 0], [180, 0], [10, 350], [0, 180], [270, 100]].map(([from, head]) => { const x = W.wayOf(from, head); return [x.way, x.off].join(' ').trim(); }),
  ['into', 'into', 'into right', 'into left', 'across right', 'across left', 'behind right', 'behind left', 'behind', 'into', 'behind', 'behind'], 'and in words');
let odd = 0;
for (let from = 0; from < 360; from += 45) for (let head = -170; head < 370; head += 7) {
  const b = W.blowing(from, head, 10), x = W.wayOf(from, head), way = b.along < -3.83 ? 'into' : b.along > 3.83 ? 'behind' : 'across';
  if (x.way !== way || (x.off === 'left' && b.across < 3.8) || (x.off === 'right' && b.across > -3.8) || (!x.off && Math.abs(b.across) > 3.83)) odd++;
}
eq(odd, 0, 'the words and the numbers never disagree');

section('wind: what a shot plays on a hole');

// Three golfers' clubs, as the page has them: their usual carries, and each one's flight from what the range showed.
const CORE = require('../js/core.js'), fs = require('fs'), path = require('path');
const THREE = ['gus', 'nate', 'leo'].map((id) => {
  const d = PEOPLE.file(id), out = {}, lately = CORE.clubsLately(d.sessions), chart = (d.yardage_chart || {}).clubs || {};
  Object.keys(lately).forEach((c) => {
    const s = lately[c], mid = (k) => { const xs = s.pooled.solid.map((x) => x[k]).filter(CORE.isNum); return xs.length ? CORE.median(xs) : null; };
    if (s.typical > 0) out[c] = { carry: s.typical, flight: W.match({ club: c, carry: s.typical, ball: mid('ball_speed_mph'), launch: mid('launch_deg'), apex: mid('apex_ft') }) };
  });
  Object.keys(chart).forEach((c) => { const m = CORE.chartMid(chart[c].carry_yds); if (m > 0) out[c] = { carry: m, flight: W.match({ club: c, carry: m, ball: CORE.chartMid(chart[c].ball_speed_mph) }) }; });
  return { id, clubs: Object.values(out).filter((c) => c.flight), d };
});
ok(THREE.every((p) => p.clubs.length > 6), 'every one of them has clubs to fly');

// how steeply those flights come down, which is what a hill goes by, against what Toptracer measured
const off = [];
THREE.forEach((p) => p.d.sessions.forEach((s) => (s.shots || []).filter((x) => x.carry_yds > 60 && x.landing_deg > 0 && x.apex_ft > 0 && x.ball_speed_mph > 0 && x.launch_deg > 0).forEach((x, i) => {
  if (i % 7) return;
  const f = W.match({ club: x.club, carry: x.carry_yds, ball: x.ball_speed_mph, launch: x.launch_deg, apex: x.apex_ft });
  if (f) off.push(W.fly(f).land - x.landing_deg);
})));
off.sort((a, b) => a - b);
ok(off.length > 60, `real shots to set it against (${off.length})`);
near(off[Math.floor(off.length / 2)], 0, 1.6, 'they come down as steeply as real ones do, give or take a degree and a half');
ok(off[Math.floor(off.length * 0.1)] > -2 && off[Math.floor(off.length * 0.9)] < 3.5, `and hardly one is far off (${off[Math.floor(off.length * 0.1)].toFixed(1)}° to ${off[Math.floor(off.length * 0.9)].toFixed(1)}°)`);

const level = W.playing(THREE[0].clubs, { up: 0, along: 0, across: 0, air: 1, more: 1 });
eq([20, 95.5, 148, 260].map((d) => level(d)), [20, 95.5, 148, 260].map((d) => ({ yds: d, hill: 0, wind: 0, air: 0, side: 0 })), 'level, with no wind: it plays what it is');
eq(W.playing([], {})(150).yds, 150, 'and with nothing to go on');
// one club alone: the yards it really carries there play its own carry
[{ up: 30 }, { up: -30 }, { along: -10 }, { along: 10 }, { up: 25, along: -12, across: 6 }, { up: -40, along: 8, across: -8 }].forEach((h) => {
  const f = iron7, got = 150 + W.fly(f, h, h.up).carry - W.fly(f, { air: h.air }).carry;
  near(W.playing([{ carry: 150, flight: f }], h)(got).yds, 150, 0.01, `a 7 iron that goes ${Math.round(got)} there (${JSON.stringify(h)}) plays its 150`);
});
// and with a bag of them, each one's own yards still play about its own carry
THREE.forEach((p) => {
  const h = { up: 18, along: -8, across: 5 }, f = W.playing(p.clubs, h), miss = p.clubs.map((c) => f(c.carry + W.fly(c.flight, h, h.up).carry - W.fly(c.flight).carry).yds - c.carry);
  ok(miss.every((m) => Math.abs(m) < 6) && Math.abs(CORE.median(miss)) < 1.5, `${p.id}: a club’s yards in the wind and up a hill play its own carry (${miss.map((m) => m.toFixed(1)).join(' ')})`);
});
// whatever the hill and the wind: the parts add up, more yards always play more, a climb or a wind into him never plays shorter,
// a drop or a wind behind never longer, and the harder it blows the more it does
const wrong = { sum: 0, order: 0, hill: 0, into: 0, behind: 0, more: 0, wild: 0 }, UPS = [-60, -30, -10, 0, 10, 30, 60];
THREE.concat({ id: 'nobody', clubs: [] }).forEach((p) => UPS.forEach((up) => [-20, -10, 0, 10, 20].forEach((along) => {
  const h = { up, along, across: 4, air: 1, more: 1 }, f = W.playing(p.clubs, h);
  let last = -1;
  for (let d = 30; d <= 260; d += 5) {
    const x = f(d);
    if (Math.abs(x.yds - (d + x.hill + x.wind + x.air)) > 1e-6) wrong.sum++;
    if (!(x.yds > last)) wrong.order++;
    if (x.hill * up < 0 || (!up && x.hill)) wrong.hill++;
    if (along < 0 && x.wind < 0) wrong.into++;
    if (along > 0 && x.wind > 0) wrong.behind++;
    if (!isFinite(x.yds) || Math.abs(x.yds - d) > 0.45 * d + 25) wrong.wild++;
    last = x.yds;
  }
})));
THREE.forEach((p) => [-10, 0, 25].forEach((up) => [100, 140, 180].forEach((d) => { const by = [5, 10, 15, 20, 25].map((m) => W.playing(p.clubs, { up, along: -m })(d).yds); if (by.some((v, i) => i && v <= by[i - 1])) wrong.more++; })));
eq(wrong, { sum: 0, order: 0, hill: 0, into: 0, behind: 0, more: 0, wild: 0 }, 'it always makes sense, with anybody’s clubs or none');
// a low hitter and a high one, up the same hill
const low = W.playing([{ carry: 141, flight: W.match({ club: '4i', carry: 141, ball: 101, launch: 17, apex: 57 }) }], { up: 30 })(125), high2 = W.playing([{ carry: 140, flight: W.match({ club: '8i', carry: 140, ball: 100, launch: 21, apex: 83 }) }], { up: 30 })(125);
ok(low.hill > high2.hill + 3, `a low ball loses more up a hill than a high one (${low.hill.toFixed(1)} and ${high2.hill.toFixed(1)} yds)`);
const none = W.playing(null, { up: 30 })(150);
ok(none.hill > 10 && none.hill < 21, `with no clubs yet, an average golfer’s (${none.hill.toFixed(1)} yds for 30 ft up)`);
// a club that can’t get up there has no say, unless none can
const tall = { carry: 130, flight: W.match({ club: '8i', carry: 130, ball: 98, launch: 24, apex: 80 }) }, squat = { carry: 137, flight: W.match({ club: '5w', carry: 137, ball: 107, launch: 10, apex: 38 }) };
eq(W.playing([tall, squat], { up: 45 })(110).yds, W.playing([tall], { up: 45 })(110).yds, 'a 5 wood that never gets 45 ft up isn’t counted up a 45 ft hill');
ok(W.playing([squat], { up: 45 })(110).yds > 125, 'but it’s all he has if that’s the only club');
ok(W.middling().length > 8 && W.middling().every((c, i, a) => c.flight && (!i || c.carry > a[i - 1].carry)), 'who has a full bag');
// a wind pushes it the way it's blowing, a short shot less than a long one, and past his longest club as much again for the time
const push = W.playing(THREE[2].clubs, { across: 10 });
ok(push(140).side > 3 && W.playing(THREE[2].clubs, { across: -10 })(140).side < -3 && push(20).side < push(100).side && push(100).side < push(300).side, 'a crosswind’s push has a side, and grows with the shot');
ok(Math.abs(push(140).wind) < 3, 'and hardly changes how far it plays');
// thin air: the ball goes farther, so it plays shorter, before any hill or wind
const thin = W.playing(THREE[1].clubs, { air: W.thinAt(6250), more: 1.0725 })(150);
near(thin.yds, 150 / 1.0725, 0.01, '150 yds at 6,250 ft');
eq([Math.round(thin.air), thin.hill, thin.wind], [-10, 0, 0], 'and it’s the air’s doing');
