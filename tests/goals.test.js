// Tests for goals that check themselves and personal bests (js/goals.js): what a goal's words
// measure, how it's going, the next steps to pick from, and the records. Loaded by
// tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const { eq, ok, section, C } = global.T;
const G = require('../js/goals.js');

section('goals: reading them');

// a measure in a few words: its kind, its number, how wide, and the clubs
const say = (m) => (!m ? '' : [m.kind, m.kind === 'run' ? m.n + (m.ft == null ? ' solid' : ' within ' + m.ft) : m.kind === 'line' ? m.pct + ' within ' + m.ft : m.pct != null ? Math.round(m.pct) + '%' : m.n != null ? m.n : '',
  m.what || '', m.holes ? 'over ' + m.holes : '', m.per ? 'a ' + m.per + (m.balls ? ', balls' : '') + (m.run ? ', ' + m.run + ' running' : '') : '', m.side ? (m.side > 0 ? 'slice' : 'hook') : '',
  m.key ? m.key.split('_')[0] : m.keys ? m.keys.map((k) => k.split('_')[0]).join('+') : '', m.round ? 'a round' : '', m.under ? 'under' : '', m.swing ? '(club speed)' : '',
  m.clubs ? '[' + (Array.isArray(m.clubs) ? m.clubs.join(' ') : m.clubs) + ']' : ''].filter((x) => x !== '').join(' '));
[
  // a run of good ones
  ['Hit 10 consistent shots in a row', 'run 10 within 30'],
  ['Hit ten solid 7 irons in a row', 'run 10 solid [7i]'],
  ['5 straight drives in a row', 'run 5 within 30 [Driver]'],
  ['Hit 20 balls in a row without a mis-hit', 'run 20 solid'],
  ['Hit 8 in a row within 15 yds of the line', 'run 8 within 45'],
  ['40 good shots in a row', 'run 40 within 30'],
  // how often they're good
  ['90% solid contact', 'solid 90%'],
  ['Solid contact 9 out of 10', 'solid 90%'],
  ['Hit 9 out of 10 solid with my 7 iron', 'solid 90% [7i]'],
  ['Fewer mis-hits', 'solid 90%'],
  ['Stop topping the ball', 'solid 90%'],
  ['No shanks', 'solid 90%'],
  ['Better contact with my hybrid', 'solid 90% [hybrids]'],
  ['8 of 10 on line', 'line 80 within 30'],
  ['80% within 10 yds', 'line 80 within 30'],
  ['Finish 8 of 10 within 10 yds of the line', 'line 80 within 30'],
  ['Hit it straighter', 'line 80 within 30'],
  ['Hit my 7 and 8 iron straighter', 'line 80 within 30 [7i 8i]'],
  ['More accurate with my wedges', 'line 80 within 30 [wedges]'],
  ['Keep the driver in the fairway', 'line 80 within 30 [Driver]'],
  ['Stop slicing my driver', 'bend slice [Driver]'],
  ['Fix my slice', 'bend slice'],
  ['Stop hooking it', 'bend hook'],
  ['Fix my hook with the 7 iron', 'bend hook [7i]'],
  // how far and how fast
  ['Carry my 7 iron 120 yds', 'typical 120 carry [7i]'],
  ['7i 150 yards', 'typical 150 carry [7i]'],
  ['Get my PW to 100', 'typical 100 carry [PW]'],
  ['100 yards with my pitching wedge', 'typical 100 carry [PW]'],
  ['Consistently hit my 7 iron 130', 'typical 130 carry [7i]'],
  ['Hit my driver 200 yards', 'typical 200 total [Driver]'],
  ['Hit two hundred yards with my driver', 'typical 200 total [Driver]'],
  ['Drive it 220', 'typical 220 total [Driver]'],
  ['Carry the driver 180', 'typical 180 carry [Driver]'],
  ['Hit a 200 yard drive', 'best 200 total [Driver]'],
  ['Hit it 200 yards', 'best 200 carry'],
  ['Hit one 7 iron 150', 'best 150 carry [7i]'],
  ['Hit the 150 yard sign', 'best 150 carry'],
  ['Hit my irons 150 yards', 'best 150 carry [irons]'],
  ['100 mph ball speed', 'best 100 ball'],
  ['Get my 7 iron ball speed to 105 mph', 'typical 105 ball [7i]'],
  ['Gain 10 yards with my driver', 'gain 10 carry [Driver]'],
  ['Add 15 yards to my 7 iron', 'gain 15 carry [7i]'],
  ['+10 yds on my driver', 'gain 10 carry [Driver]'],
  ['10 more yards', 'gain 10 carry'],
  ['Hit my irons 10 yards farther', 'gain 10 carry [irons]'],
  ['Gain 5 mph ball speed', 'gain 5 ball'],
  ['Increase club speed and distance', 'far carry+ball (club speed)'],
  ['Get more distance', 'far carry'],
  ['Hit it farther', 'far carry'],
  ['Swing faster', 'far ball'],
  ['More distance with my irons', 'far carry [irons]'],
  // how often he goes
  ['Practice twice a week', 'often 2 a week'],
  ['Go to the range every week', 'often 1 a week'],
  ['2x a week at the range', 'often 2 a week'],
  ['Go to the range 2x a month', 'often 2 a month'],
  ['4 weeks in a row at the range', 'often 1 a week, 4 running'],
  ['Hit 100 balls a week', 'often 100 a week, balls'],
  // the combine and rounds
  ['Score 60 on the combine', 'combine 60'],
  ['Break 100', 'score 99 over 18'],
  ['Shoot 95', 'score 95 over 18'],
  ['Shoot in the 90s', 'score 99 over 18'],
  ['Break 50', 'score 49 over 9'],
  ['Shoot under 50 for nine', 'score 49 over 9'],
  ['Get to a 20 handicap', 'hcp 20'],
  ['Handicap under 15', 'hcp 15 under'],
  ['Under 36 putts a round', 'putts 35'],
  ['No three-putts', 'three'],
  ['Hit 7 fairways', 'hits 7 fairways'],
  ['Hit 50% of fairways', 'hits 50% fairways'],
  ['Hit 6 greens in a round', 'hits 6 greens'],
  ['Make a birdie', 'made 1 birdie'],
  ['Make 5 pars in a round', 'made 5 par a round'],
  ['Make 5 birdies this year', 'made 5 birdie']
].forEach(([t, want]) => eq(say(G.read(t)), want, `“${t}”`));

// Swing thoughts, the short game and anything it isn't sure of stay plain reminders.
['', 'Test', 'Keep your head still through impact', 'Hold your finish for 3 seconds', 'Hold my finish 10 times in a row', 'Keep my head still 10 swings in a row', 'Keep my head down for better contact',
  'Stop coming over the top', 'Pause at the top', 'Swing straight back and through', 'Keep my weight on my left foot', 'Don’t rush the backswing', 'Swing easy', 'Have fun', 'Beat Dad', 'Keep up with my friends on the team',
  'Make 10 putts in a row', 'Make a 10 foot putt', 'Hit 10 chips in a row to 6 feet', 'Make 5 up and downs in a row', 'Work on my short game', '3 pars in a row', 'Practice 5 days in a row', 'Practice putting every day',
  'Play 9 holes a week', 'One lesson a month', 'Get better every week', 'Practice harder', 'Play faster', 'Get better', 'Be more consistent', 'Distance control', 'Consistent distance with wedges', 'Land it on the green from 100 yards',
  'Get to even par', 'Shoot 3 over par', 'Swing speed 90 mph', 'Hit 50 balls with my 7 iron', 'Hit 5 good shots with every club', 'Hit the ball first, then the ground', 'Learn to hit a draw', 'Lower my scores']
  .forEach((t) => eq(say(G.read(t)), '', `“${t}” isn't measured`));

section('goals: measuring them');

// ----- A made-up golfer -----
let clock = 0;
const at = () => { const m = 600 + Math.floor(clock++ / 2); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
// n solid shots with a club: at its carry (one in three 1 yd under or over), off ft from the line
const hit = (club, n, carry, o = {}) => Array.from({ length: n }, (_, i) => Object.assign({ club, time: at(), carry_yds: carry + (i % 3) - 1, total_yds: carry + 8 + (i % 3) - 1, ball_speed_mph: (o.mph || Math.round(carry * 0.75)) + (i % 3) - 1,
  launch_deg: 20, apex_ft: 60, landing_deg: 42, curve_ft: o.curve || 0, offline_ft: o.off || 3 }, o.more));
// a topped one: solid contact's opposite
const top = (club) => ({ club, time: at(), carry_yds: 20, total_yds: 60, ball_speed_mph: 50, launch_deg: 3, apex_ft: 3, landing_deg: 5, curve_ft: 0, offline_ft: 0 });
const day = (date, ...lists) => { const shots = [].concat(...lists); clock = 0; shots.forEach((s, i) => { s.id = `${date}-${i}`; }); return { id: date + '-toptracer', date, device: 'Toptracer Range', shots }; };
const names = (c) => { const n = C.clubName(c); return n[0].toLowerCase() + n.slice(1); };
const golfer = (sessions, o = {}) => ({ sessions, names, rounds: () => o.rounds || [], hcp: () => (o.hcp == null ? null : o.hcp), today: o.today || '2026-06-24' });
const how = (text, added, me) => { const g = { id: 'g', text, added, done: false }; return G.check(g, G.read(text), me); };
const line = (text, added, me) => { const r = how(text, added, me); return (r.state ? r.state + ': ' : '') + r.line; };

// Three days: May 10, a run of 7 that a topped one ends, then 13 solid but wide; Jun 7, a run of 12
// that a wide one ends; Jun 14, 7 irons that all bend left and drives that all bend right
const D1 = day('2026-05-10', hit('7i', 7, 120), [top('7i')], hit('7i', 5, 120, { off: 60 }), hit('PW', 8, 90, { off: -60 }));
const D2 = day('2026-06-07', hit('7i', 6, 124), hit('PW', 6, 92), hit('PW', 3, 92, { off: 45 }), hit('7i', 4, 124), [top('7i')], hit('7i', 3, 124));
const D3 = day('2026-06-14', hit('7i', 10, 131, { curve: -30, off: -6 }), hit('Driver', 6, 190, { mph: 125, curve: 60, off: 45 }));
const me = golfer([D3, D1, D2]);

eq(line('Hit 10 consistent shots in a row', '2026-06-01', me), 'done: 12 in a row on Jun 7', 'a run reached since he set it');
eq(how('Hit 10 consistent shots in a row', '2026-06-01', me).frac, 1, 'a full bar');
eq(how('Hit 10 consistent shots in a row', '2026-06-01', me).go, { tab: 'stats', session: D2.id }, 'and it opens that day');
eq(line('Hit 15 in a row', '2026-06-01', me), 'Best so far: 12 in a row, Jun 7', 'not there yet');
eq(how('Hit 15 in a row', '2026-06-01', me).frac, 12 / 15, 'a bar part way');
eq(line('Hit 10 in a row', '2026-06-20', me), 'wait: No range day since you set it. Your best before that: 12, Jun 7', 'only days since he set it count');
eq(line('Hit 10 in a row', '2026-06-20', golfer([])), 'wait: No range day since you set it', 'no shots at all');
eq(line('Hit 9 solid shots in a row', '2026-05-01', golfer([D1])), 'done: 13 in a row on May 10', 'solid is enough when he says solid: the wide ones count, the topped one ends it');
eq(line('Hit 9 good shots in a row', '2026-05-01', golfer([D1])), 'Best so far: 7 in a row, May 10', 'and otherwise they have to be on line too');
eq(line('Hit 9 7 irons in a row', '2026-06-01', me), 'done: 10 in a row on Jun 7', 'one club’s run skips the balls hit with others');
eq(line('5 straight drives in a row', '2026-06-01', me), 'wait: None yet with your driver', 'drives, but none on line');

eq(line('90% solid contact', '2026-06-01', me), 'done: 96% solid on Jun 7 (22 of 23)', 'his latest day with enough shots (Jun 14 has under 20)');
eq(line('90% solid contact', '2026-06-20', me), '96% solid on Jun 7 (22 of 23), before you set it. Once more and it’s done', 'a day from before he set it doesn’t tick it');
eq(how('90% solid contact', '2026-06-20', me).frac, null, 'and shows no full bar');
eq(line('Finish 9 of 10 within 10 yds of the line', '2026-06-01', me), '86% on line on Jun 7 (19 of 22)', 'on line, of the solid ones');
eq(line('Finish 8 of 10 within 15 yds of the line', '2026-06-01', me), 'done: 100% on line on Jun 7 (22 of 22)', 'a width of his own');
eq(line('Stop hooking my 7 iron', '2026-06-01', me), '10 of 10 bent left on Jun 14', 'every 7 iron bent left more than 5% of its carry');
eq(line('Stop slicing my 7 iron', '2026-06-01', me), 'done: 0 of 10 bent right on Jun 14', 'and none right');
eq(line('Stop slicing my driver', '2026-06-01', me), '6 of 6 bent right on Jun 14', 'the driver');
{ // the same day off a launch monitor that gives the direction it started in, not the curve
  const F = require('../js/flight.js'), d = JSON.parse(JSON.stringify(D3)), him = golfer([d, D1, D2]);
  d.shots.forEach((s) => { s.launch_dir_deg = Math.round(Math.atan(F.trajectory(s, { kind: C.clubKind(s.club) }).start) * 1800 / Math.PI) / 10; s.curve_ft = null; });
  eq([line('Stop hooking my 7 iron', '2026-06-01', him), line('Stop slicing my driver', '2026-06-01', him)], ['10 of 10 bent left on Jun 14', '6 of 6 bent right on Jun 14'], 'bent the same way from the direction it started in');
  d.shots.forEach((s) => { delete s.launch_dir_deg; });
  eq(line('Stop slicing my driver', '2026-06-01', him), 'wait: Not enough shots with your driver in one range day yet', 'and with neither, there’s nothing to count');
}
eq(how('Stop slicing my driver', '2026-06-01', me).go, { tab: 'stats', session: D3.id, club: 'Driver' }, 'opens that club in Stats');
eq(line('Hit my 5 iron straighter', '2026-06-01', me), 'wait: Not enough shots with your 5 iron in one range day yet', 'a club he hasn’t hit');

// 7 irons: 12 solid at 120, 13 at 124, 10 at 131 → a typical 124 over the 3 days
eq(G.typicalOf([D1, D2, D3], '7i'), 124, 'the typical carry, as Practice has it');
eq(G.typicalOf([day('2026-04-20', hit('7i', 40, 100)), D1, D2, D3], '7i'), 124, 'from its last 3 sessions, not the ones before');
eq(line('Carry my 7 iron 130 yds', '2026-06-01', me), 'Typical 7 iron: 124 of 130 yds', 'the typical carry against the goal');
eq(line('Carry my 7 iron 120 yds', '2026-06-01', me), 'done: your typical 7 iron is 124 yds', 'reached');
eq(line('Hit my driver 210 yards', '2026-06-01', me), 'Typical driver: 198 of 210 yds, with the roll', 'the driver counts its roll');
eq(line('Get my 7 iron ball speed to 105 mph', '2026-06-01', me), 'Typical 7 iron ball speed: 93 of 105 mph', 'ball speed');
eq(line('Carry my 5 iron 150', '2026-06-01', me), 'wait: Not enough 5 iron shots yet', 'no shots with it');
eq(how('Carry my 7 iron 130 yds', '2026-06-01', me).go, { tab: 'progress', club: '7i', metric: 'carry_yds' }, 'opens its Progress');
eq(line('Hit a 200 yard drive', '2026-06-01', me), 'Longest so far: 199 of 200 yds, Jun 14', 'one good drive');
eq(line('Hit it 180 yards', '2026-06-01', me), 'done: 191 yds with your driver on Jun 14', 'one shot with any club');
eq(line('Hit it 180 yards', '2026-06-20', me), 'wait: No range day since you set it. Longest before that: 191 yds, Jun 14', 'nothing since');
eq(line('130 mph ball speed', '2026-06-01', me), 'Fastest so far: 126 of 130 mph with your driver, Jun 14', 'the fastest ball');
eq(line('Gain 10 yards with my 7 iron', '2026-06-01', me), 'up: +5 of 10 yds with your 7 iron since Jun 1', 'the middle of the days since, against the days before');
eq(line('Gain 3 yards with my 7 iron', '2026-06-01', me), 'done: +5 of 3 yds with your 7 iron since Jun 1', 'and reached');
eq(line('Gain 5 yards', '2026-06-01', me), 'up: +4 of 5 yds on average over 2 clubs since Jun 1', 'every club he hit before and since, averaged');
eq(line('Gain 10 yards with my 7 iron', '2026-06-20', me), 'wait: Starts from 124 yds with your 7 iron. Nothing hit since yet', 'where he starts from');

// More distance, with no number: the trends
const flat = golfer([day('2026-05-10', hit('7i', 10, 120), hit('PW', 10, 90)), day('2026-05-24', hit('7i', 10, 120), hit('PW', 10, 90)), day('2026-06-07', hit('7i', 10, 120), hit('PW', 10, 90)), day('2026-06-14', hit('7i', 10, 120), hit('PW', 10, 90))]);
eq(line('Increase club speed and distance', '2026-06-01', flat), 'Carry and ball speed: flat with both your regular clubs, since May 10', 'flat both ways, said once');
const up = golfer([day('2026-05-10', hit('7i', 10, 110), hit('PW', 10, 90)), day('2026-05-24', hit('7i', 10, 118), hit('PW', 10, 90)), day('2026-06-07', hit('7i', 10, 126), hit('PW', 10, 90)), day('2026-06-14', hit('7i', 10, 130), hit('PW', 10, 90))]);
eq(line('Hit it farther', '2026-06-01', up), 'up: Carry: up with your 7 iron (+20 yds), flat with 1 other club, since May 10', 'one club going up');
eq(how('Hit it farther', '2026-06-01', up).go, { tab: 'progress', club: '7i', metric: 'carry_yds', at: 'all' }, 'opens every club’s trend, with that one picked');
eq(how('Hit it farther', '2026-06-01', flat).go, { tab: 'progress', club: null, metric: 'carry_yds', at: 'all' }, 'with none of them moving, no club is picked');
eq(how('Hit my 7 iron farther', '2026-06-01', up).go, { tab: 'progress', club: '7i', metric: 'carry_yds', at: '' }, 'one club’s goal opens its own');
eq(line('Hit it farther', '2026-06-01', golfer([D1])), 'wait: Shows after two range days with the same club, 5 shots or more each', 'one day has no trend');

// How often he goes: today is Wednesday, Jun 24, and his weeks run Monday to Sunday
eq(line('Go to the range every week', '2026-06-01', me), 'Not yet this week', 'not yet this week, and last week’s streak is over');
const weekly = golfer([day('2026-06-07', hit('7i', 60, 120)), day('2026-06-10', hit('7i', 30, 120)), day('2026-06-17', hit('7i', 30, 120)), day('2026-06-23', hit('7i', 30, 120)), day('2026-06-24', hit('7i', 30, 120))]);
eq(line('Go to the range every week', '2026-06-01', weekly), 'up: Done this week, 4 weeks in a row', 'this week, and the weeks running');
eq(line('Practice twice a week', '2026-06-01', weekly), 'up: Done this week: 2 of 2', 'twice this week');
eq(line('Hit 100 balls a week', '2026-06-01', weekly), '60 of 100 balls this week', 'balls');
eq(line('Hit 150 balls a month', '2026-06-01', weekly), 'up: Done this month: 180 of 150 balls', 'a month’s balls');
eq(line('4 weeks in a row at the range', '2026-06-01', weekly), 'done: 4 weeks in a row', 'weeks in a row, reached');
eq(line('6 weeks in a row at the range', '2026-06-01', weekly), '4 of 6 weeks in a row', 'and on the way');
eq(how('Go to the range every week', '2026-06-01', weekly).go, { tab: 'progress', at: 'log' }, 'opens the practice log');

// The combine: 2 targets, 3 balls each
const combine = (date, miss) => day(date, [80, 80, 80, 100, 100, 100].map((t) => ({ club: 'PW', time: at(), carry_yds: t + miss, total_yds: t + miss, ball_speed_mph: 80, launch_deg: 28, apex_ft: 60, landing_deg: 45, curve_ft: 0, offline_ft: 0, target_yds: t })));
const C1 = combine('2026-06-02', 9), C2 = combine('2026-06-16', 4), scores = C.combines([C1, C2]).map((c) => c.score);
ok(scores.length === 2 && scores[1] > scores[0], 'two made-up combines, the second better');
eq(line('Score 95 on the combine', '2026-06-01', golfer([C1, C2])), `Best so far: ${scores[1]} of 95, Jun 16`, 'the best combine');
eq(line(`Score ${scores[1]} on the combine`, '2026-06-01', golfer([C1, C2])), `done: ${scores[1]} on Jun 16`, 'reached');
eq(line('Score 95 on the combine', '2026-06-20', golfer([C1, C2])), `wait: None since you set it. Last one: ${scores[1]}, Jun 16`, 'none since');
eq(line('Score 95 on the combine', '2026-06-20', golfer([])), 'wait: No combine yet: it’s at the end of your range plan', 'none at all');

// Rounds: 18 par 4s, fives with a missed green (2 drives in 3 in the fairway), but for a few
const round = (id, date, n, make) => ({ v: 1, id, date, course: 'x', name: 'Pine Hill', updated: 1, done: true, cards: Array.from({ length: n }, (_, i) => Object.assign({ n: i + 1, par: 4, yds: 350, tee: { to: i % 3 ? 'fairway' : 'left' }, app: { to: 'short' }, chips: 1, putts: 2 }, make ? make(i + 1) : {})) });
const BK = require('../js/book.js');
const R1 = round('a', '2026-06-05', 18), R2 = round('b', '2026-06-12', 18, (n) => (n <= 3 ? { chips: 0, app: { to: 'green' } } : n === 4 ? { putts: 3 } : {})), R3 = round('c', '2026-06-13', 9);
const sc = (r) => BK.stats([r]).score, rs = golfer([], { rounds: [R3, R2, R1], hcp: 24.3 });
eq([sc(R1), sc(R2), sc(R3)], [90, 88, 45], 'the made-up rounds add up: all fives, then three pars and a three-putt, then nine fives');
eq(line('Break 90', '2026-06-01', rs), 'done: 88 at Pine Hill, Jun 12', 'the best 18');
eq(line('Break 85', '2026-06-01', rs), 'Best so far: 88 at Pine Hill, Jun 12', 'not yet');
eq(line('Break 85', '2026-06-20', rs), 'wait: No 18-hole round on the Rounds tab since you set it', 'only since he set it');
eq(line('Shoot 43 for nine', '2026-06-01', rs), 'done: 43 at Pine Hill, Jun 12', 'the front nine of an 18 counts as a nine');
eq(line('Under 36 putts', '2026-06-01', rs), 'Fewest so far: 36 putts at Pine Hill, Jun 5', 'putts');
eq(line('No three-putts', '2026-06-01', rs), '1 three-putt at Pine Hill, Jun 12', 'three-putts in his last 18');
eq(line('No three-putts', '2026-06-01', golfer([], { rounds: [R1] })), 'done: no three-putts at Pine Hill, Jun 5', 'none');
eq(line('Get to a 20 handicap', '2026-06-01', rs), 'Your index is 24.3', 'his index');
eq(line('Get to a 25 handicap', '2026-06-01', rs), 'done: your index is 24.3', 'there');
eq(line('Get to a 25 handicap', '2026-06-01', golfer([])), 'wait: No index yet: it takes 54 holes with the tees’ rating and slope', 'no index yet');
eq(line('Make 5 pars in a round', '2026-06-01', rs), 'Most in a round: 3 at Pine Hill, Jun 12', 'pars in a round');
eq(line('Make my first par', '2026-06-01', rs), 'done: 3 so far, the first at Pine Hill, Jun 12', 'his first par');
eq(line('Make a birdie', '2026-06-01', rs), 'None yet, in 3 rounds', 'no birdie');
eq(line('Hit 14 fairways', '2026-06-01', rs), 'Best so far: 12 of 18 fairways at Pine Hill, Jun 5', 'fairways');
eq(line('Hit 60% of fairways', '2026-06-01', rs), 'done: 12 of 18 fairways at Pine Hill, Jun 5', 'fairways as a share');
eq(line('Hit 3 greens', '2026-06-01', rs), 'done: 3 of 18 greens at Pine Hill, Jun 12', 'greens');

// The day he reached one (for that day's picture): the first since he set it, ticked off or not
const won = (text, added, who, o) => { const g = Object.assign({ id: 'g', text, added, done: false }, o); return who.sessions.filter((s) => G.reachedIn(g, G.read(text), who, s.id)).map((s) => s.date); };
eq(won('Hit 10 consistent shots in a row', '2026-06-01', me), ['2026-06-07'], 'the day he hit his 10 in a row');
eq(won('Hit 10 consistent shots in a row', '2026-06-01', me, { done: true }), ['2026-06-07'], 'and it’s still that day once he’s ticked it off');
eq([won('Hit 15 in a row', '2026-06-01', me), won('Hit 10 in a row', '2026-06-20', me)], [[], []], 'no day when he isn’t there, or was before he set it');
eq(won('90% solid contact', '2026-05-01', golfer([day('2026-05-10', hit('7i', 30, 120)), day('2026-05-17', hit('7i', 20, 120), Array.from({ length: 10 }, () => top('7i'))), day('2026-05-24', hit('7i', 30, 120))])), ['2026-05-10'], 'the first time, not every time he’s back there');
eq(won('Carry my 7 iron 120 yds', '2026-05-15', golfer([day('2026-05-10', hit('7i', 10, 110)), day('2026-05-24', hit('7i', 10, 118)), day('2026-06-07', hit('7i', 40, 126)), day('2026-06-14', hit('7i', 10, 130))])), ['2026-06-07'], 'the day its typical carry got there');
eq(won('3 weeks in a row at the range', '2026-05-01', golfer([day('2026-05-10', hit('7i', 5, 120)), day('2026-05-12', hit('7i', 5, 120)), day('2026-05-20', hit('7i', 5, 120)), day('2026-05-26', hit('7i', 5, 120))])), ['2026-05-20'], 'weeks in a row, as they stood that day');
eq(won('Break 90', '2026-06-01', golfer([D1, D2, D3], { rounds: [R1, R2] })), [], 'one he reaches on the course isn’t a day at the range');
eq([G.reachedIn({ text: 'Keep my head still' }, null, me, D2.id), G.reachedIn({ text: 'Hit 10 in a row', added: '2026-06-01' }, G.read('Hit 10 in a row'), me, 'nope')], [false, false], 'nor is a plain reminder, or a day that isn’t there');

// Every kind says how it's measured, in one sentence with no gaps in it
['Hit 10 in a row', '90% solid contact', 'Hit my 7 iron straighter', 'Fix my slice', 'Carry my 7 iron 120', 'Hit my driver 200 yards', 'Hit a 200 yard drive', '100 mph ball speed', 'Gain 10 yards', 'Increase club speed and distance', 'Go to the range every week', 'Hit 100 balls a week',
  'Score 60 on the combine', 'Break 100', 'Get to a 20 handicap', 'Under 36 putts', 'No three-putts', 'Hit 7 fairways', 'Make a birdie'].forEach((t) => {
  const w = G.what(G.read(t), names);
  ok(/^(your|how many|whether|the) /.test(w) && !/undefined|null|NaN|  /.test(w) && !/\.$/.test(w), `how “${t}” is measured: ${w}`);
});
ok(/club speed/.test(G.what(G.read('Increase club speed and distance'), names)), 'a club speed goal says it goes by ball speed');

section('goals: next steps');

const steps = G.ideas(me, []);
ok(steps.length >= 2 && steps.length <= 4, 'a few to pick from');
[me, flat, up, weekly, golfer([]), golfer([C1, C2]), golfer([D1, D2], { rounds: [R1, R2] })].forEach((p, i) => G.ideas(p, []).forEach((t) => {
  const m = G.read(t);
  ok(!!m, `idea ${i} “${t}” is one the tracker can check`);
  if (m) ok(how(t, '2026-06-24', p).state !== 'done', `and one he hasn’t reached: “${t}”`);
}));
eq(G.ideas(me, []).filter((t) => /in a row/.test(t)), ['Hit 15 solid, on-line shots in a row'], 'a longer run than his best (12)');
ok(!G.ideas(me, [{ text: 'Hit 20 in a row', done: false }]).some((t) => /in a row/.test(t)), 'not the kind he already has');
ok(G.ideas(me, [{ text: 'Hit 20 in a row', done: true }]).some((t) => /in a row/.test(t)), 'unless that one’s done');
ok(G.ideas(golfer([D1, D2], { rounds: [R1, R2] }), []).indexOf('Break 85') >= 0, 'a score below his best');

section('personal bests');

const B = G.bests([D3, D1, D2]);
eq([B.run.v, B.run.session.id], [12, D2.id], 'the longest run');
eq([B.clubs['7i'].carry.v, B.clubs['7i'].carry.session.id], [132, D3.id], 'the longest 7 iron');
eq(B.clubs.Driver.speed.v, 126, 'the fastest driver');
eq([B.line, B.solid], [null, null], 'no day has 40 full swings yet');
eq(G.newBests([D1, D2, D3], D1.id), [], 'the first session has nothing to beat');
const n2 = G.newBests([D1, D2, D3], D2.id), n3 = G.newBests([D1, D2, D3], D3.id);
eq(n2.map((b) => b.kind + (b.club || '')), ['run', 'clubPW', 'club7i'], 'the second day: a longer run, then the clubs that went farther');
eq(G.bestWords(n2[0], names), { head: '12 in a row', text: 'solid and on line, your longest run', was: 'Was 7, May 10' }, 'a run in words');
eq(G.bestWords(n2[2], names), { head: '7 iron', text: '125 yds, your longest, and 94 mph, your fastest ball', was: 'Was 121 yds and 91 mph, May 10' }, 'a club in words');
eq(n3.map((b) => b.kind + (b.club || '')), ['club7i'], 'a club’s first day (the driver) sets no record');
ok(!G.newBests([D1, day('2026-06-07', hit('7i', 8, 120, { off: 60 }))], '2026-06-07-toptracer').length, 'a tie isn’t a record');
eq(G.newBests([D1, day('2026-06-07', hit('PW', 8, 110, { off: 60, more: { partial: true } }))], '2026-06-07-toptracer'), [], 'half swings don’t count');
eq(G.newBests([day('2026-05-10', hit('7i', 4, 120, { off: 60 })), day('2026-06-07', hit('7i', 8, 140, { off: 60 }))], '2026-06-07-toptracer').filter((b) => b.club), [], 'a club needs 5 shots before that to beat');
const ranges = { id: '2026-04-01-rapsodo', date: '2026-04-01', device: 'Rapsodo', shots: [], summary: { '7i': { carry_yds: { min: 90, max: 140 } } } };
eq(G.newBests([ranges, D1, D2], D2.id).filter((b) => b.club === '7i').map((b) => [b.carry, b.speed && b.speed.v]), [[null, 94]], 'a session that kept only ranges still has its longest to beat');
const wide = (date, n, off) => day(date, hit('7i', n, 120), hit('7i', off, 120, { off: 60 }));
const n4 = G.newBests([wide('2026-05-10', 30, 20), wide('2026-06-07', 40, 10)], '2026-06-07-toptracer');
eq(n4.filter((b) => b.kind === 'line').map((b) => G.bestWords(b, names)), [{ head: '80% on line', text: 'your straightest day (40 of 50)', was: 'Was 60%, May 10' }], 'the straightest day');
eq(G.bestWords({ kind: 'club', club: '6i', carry: { v: 138, was: 137, on: '2026-05-12' }, speed: { v: 102, was: 100, on: '2026-05-29' } }, names).was, 'Was 137 yds, May 12, and 100 mph, May 29', 'two old records from two days');
eq(G.bestWords({ kind: 'club', club: 'Driver', carry: null, speed: { v: 157, was: 144, on: '2026-05-01' } }, names), { head: 'Driver', text: '157 mph, your fastest ball', was: 'Was 144 mph, May 1' }, 'only the speed');

section('goals: turned off, and kept with the goal');

const list = [{ id: 'g1', text: 'Hit 10 in a row', source: 'me', added: '2026-06-01', done: false }];
eq(C.mergeGoals(list)[0], list[0], 'a goal the tracker checks looks as it always did');
eq(C.mergeGoals(list, { edits: { g1: { check: false } } })[0].check, false, 'turned off on this phone');
const off = C.applyGoals({ player: {}, personal_goals: list, sessions: [] }, { added: [], edits: { g1: { check: false } }, removed: [] });
eq(off.personal_goals, [{ id: 'g1', text: 'Hit 10 in a row', source: 'me', added: '2026-06-01', done: false, check: false }], 'and saved with the goal');
eq(C.applyGoals(off, { added: [], edits: { g1: { done: true } }, removed: [] }).personal_goals[0].check, false, 'another change keeps it');
eq(C.applyGoals(off, { added: [], edits: { g1: { check: true } }, removed: [] }).personal_goals, list, 'turned back on');
