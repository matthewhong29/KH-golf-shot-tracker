// Tests for a ball's way from the launch monitor's screen to the swing that hit it (js/balls.js): the note it goes in, when
// the phone looks for it, which swing it goes with, and its numbers in words; and finding it again in a session (js/core.js).
// Loaded by tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const { eq, ok, section } = global.T;
const B = require('../js/balls.js');
const C = require('../js/core.js');
const L = require('../js/live.js');

const T0 = 1798000000000, shot = (more) => Object.assign({ time: '14:07', club: '7i', carry_yds: 131.2, total_yds: 139, ball_speed_mph: 98.4, launch_deg: 18.2, apex_ft: 74, landing_deg: 41.3, hang_time_s: null, curve_ft: null, offline_ft: 54, club_speed_mph: 74.1, smash_factor: 1.328, launch_dir_deg: -2.1 }, more);
const ball = (i, at, more) => ({ i, at, r: shot(more) });

section('a ball on its way: the note it goes in');
{
  const list = [1, 2, 3, 4, 5, 6].map((n) => ball('b' + n, T0 + n * 20000, { carry_yds: 130 + n }));
  const note = B.pack(list, T0 + 121000, true), got = B.read(note, 2500);
  eq([got.on, got.balls.map((b) => b.i), got.balls.map((b) => b.ago), got.balls.map((b) => b.r.carry_yds)], [true, ['b3', 'b4', 'b5', 'b6'], [63500, 43500, 23500, 3500], [133, 134, 135, 136]], 'the last four go, each with how long ago it was: the time there, and the time since');
  const row = (r) => Object.keys(r).sort().map((k) => `${k} ${r[k]}`);
  eq(row(B.read(B.pack([ball('a', T0)], T0, true), 0).balls[0].r), row(shot()), 'with all its numbers, as a session keeps them');
  ok(note.length < 1500, `and it’s small: ${note.length} letters`);
  const rd = { carry: 131.2, total: 139, side: 54, speed: 98.4, launch: 18.2, start: -2.1, apex: 74, descent: 41.3, club: 74.1, smash: 1.328 };
  eq(B.read(B.pack([{ i: 'a', at: T0, r: L.toRecord(rd, '7i', '14:07') }], T0, true), 0).balls[0].r.carry_yds, 131.2, 'just as the reader makes one');
  eq([B.read(B.pack([], T0, true), 1000), B.read(B.pack([], T0, false), 1000).on], [{ on: true, balls: [] }, false], 'there’s one to say it’s started, and one to say it’s stopped');
  eq([B.read(note, B.LATELY - 1).on, B.read(note, B.LATELY).on], [true, false], 'one that stopped with no word is taken as gone');
  ok(B.EVERY < B.LATELY - 60e3 && B.LATELY <= 10 * 60e3, 'and while it’s reading it says so often enough, ball or no ball', [B.EVERY, B.LATELY]);
  const his = B.read(B.pack([Object.assign(ball('a', T0), { who: 'u-leo', name: 'Leo' }), ball('b', T0)], T0, true), 0).balls;
  eq(his.map((b) => [b.who, b.name]), [['u-leo', 'Leo'], ['', '']], 'somebody else’s has whose it is');
}
{
  const r = (o) => B.read(JSON.stringify(Object.assign({ v: 1, on: true, balls: [] }, o)), 0), one = (o) => { const q = r({ balls: [Object.assign({ i: 'a', ago: 5, r: shot() }, o)] }); return q && q.balls.length; };
  eq([B.read('', 0), B.read('nonsense', 0), B.read('[]', 0), B.read('null', 0), r({ v: 2 }), r({ balls: 'x' })], [null, null, null, null, null, null], 'anything that isn’t a note is nothing');
  eq([one({}), one({ i: '' }), one({ i: 'x'.repeat(41) }), one({ i: 7 }), one({ ago: -1 }), one({ ago: '5' }), one({ r: null }), one({ r: shot({ club: '<b>' }) }), one({ r: shot({ club: 'Putter' }) }), one({ r: shot({ time: '9' }) }), one({ r: shot({ carry_yds: null }) }), one({ r: shot({ carry_yds: 900 }) })], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'and a ball in one with no name, no time, no club there is, or no carry it could have had is left out');
  const odd = r({ balls: [{ i: 'a', ago: 5, r: shot({ offline_ft: 99999, ball_speed_mph: '98', evil: '<script>', spin_rpm: -4 }) }] }).balls[0].r;
  eq([odd.offline_ft, odd.ball_speed_mph, 'evil' in odd, odd.spin_rpm, odd.total_yds], [null, null, false, null, 139], 'a number it couldn’t be is left out, and the rest stay');
  eq([r({ on: 'yes' }).on, B.read(JSON.stringify({ v: 1, on: true, balls: [] }), 'x').on], [false, true], 'whoever wrote it');
  ok(['Driver', '3w', '4hy', '2i', '9i', 'PW', 'GW', 'SW', 'LW', '56°'].every((c) => B.CLUB.test(c)) && C.STANDARD_CLUBS.every((c) => B.CLUB.test(c)), 'every club there is can come');
}

section('a ball on its way: when the phone looks');
{
  // every quarter of a second after a swing, with each look taking a second
  const looks = (on, took) => { const at = []; let last = -1, busy = -1; for (let t = 0; t <= 40000; t += 250) if (t >= busy && B.due(t, last, on)) { at.push(t); last = t; busy = t + took; } return at; };
  eq(looks(true, 1000), [3500, 5500, 7500, 9500, 12000, 15000, 19000, 24000], 'while somebody’s reading: soon after the swing, then less and less often, and then not');
  eq(looks(false, 1000), [8000], 'and once after each swing when nobody is, in case they’ve started');
  const slow = looks(true, 6000);
  ok(slow.length < 6 && slow.every((t, i) => !i || t - slow[i - 1] >= 6000), 'a slow signal isn’t asked again before it’s answered');
}

section('a ball on its way: which swing hit it');
{
  const s = (sec, more) => Object.assign({ at: T0 + sec * 1000, ball: false, gone: null }, more), of = (sec, list, lags) => B.swingOf(T0 + sec * 1000, list, lags);
  eq([of(5, [s(0)]), of(0.5, [s(0)]), of(14, [s(0)]), of(40, [s(0)]), of(5, [])], [0, -1, 0, -1, -1], 'one a few seconds before it; none when it’s too soon after, too long after, or nobody’s swung');
  eq(of(25, [s(0), s(20)]), 1, 'of two, the one it’s a few seconds behind');
  eq([of(9.5, [s(0), s(5)]), of(5, [s(0), s(4)])], [1, 0], 'with a practice swing just before, or just after, the one that took the usual time');
  eq([of(9.5, [s(0, { gone: true }), s(5)]), of(9.5, [s(0), s(5, { gone: false })])], [0, 0], 'but the one the camera saw a ball go from, and not one it saw none go from');
  eq(of(9, [s(0), s(4, { ball: true })]), -1, 'never one before a swing that has its ball: they come in the order they were hit');
  eq([of(9, [s(0), s(4.5)]), of(9, [s(0), s(4.5)], [8000, 8300]), of(9, [s(0), s(4.5)], [8000, 8300, 7900])], [1, 1, 0], 'once it’s known how long this launch monitor takes, it goes by that');
  eq([of(3.9, [s(0)], [8000, 8300, 7900]), of(4.1, [s(0)], [8000, 8300, 7900]), of(12.1, [s(0)], [8000, 8300, 7900]), of(19, [s(0)], [17000, 18500, 18000]), of(21, [s(0)], [19500, 19000, 19800])], [-1, 0, -1, 0, -1], 'within a few seconds of it, and never 20 behind');
}
{
  // a bucket: each ball read a few seconds after its swing, practice swings in among them, every note looked at late
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let right = 0, wrong = 0, none = 0;
  for (let day = 0; day < 60; day++) {
    const swings = [], balls = [], lags = [], takes = 3000 + 3500 * rnd();
    for (let t = 0, n = 0; n < 40; n++) {
      if (rnd() < 0.35) { swings.push({ at: T0 + t, ball: false, gone: rnd() < 0.6 ? false : null, hit: -1 }); t += 4000 + 9000 * rnd(); }
      const seen = rnd() < 0.93;
      if (seen) swings.push({ at: T0 + t, ball: false, gone: rnd() < 0.75 ? true : null, hit: n });
      balls.push({ n, at: T0 + t + takes + 1600 * (rnd() - 0.5), seen });
      t += 16000 + 20000 * rnd();
    }
    balls.forEach((b) => {
      const list = swings.filter((x) => x.at < b.at), i = B.swingOf(b.at, list, lags);
      if (i < 0) { if (b.seen) none++; return; }
      list[i].ball = true; lags.push(b.at - list[i].at);
      if (list[i].hit === b.n) right++; else wrong++;
    });
  }
  ok(wrong <= 0.01 * right && none <= 0.01 * right, `60 made-up buckets, with practice swings and balls it didn’t see swung: ${right} put with their swings, ${wrong} with another, ${none} with none`);
}

section('a ball on its way: in words');
{
  eq([B.line(shot()), B.line(shot({ offline_ft: -4 })), B.line(shot({ offline_ft: 1 })), B.line(shot({ offline_ft: null, club: 'PW', carry_yds: 1 }))], ['7 iron · 131 yds · 18 right', '7 iron · 131 yds · 1 left', '7 iron · 131 yds · straight', 'Pitching wedge · 1 yd'], 'in a line: the club, how far, and how far left or right, when that’s known');
  eq(B.line(shot(), { '7i': 'Seven' }), 'Seven · 131 yds · 18 right', 'with his own names for his clubs');
  eq([B.speak(shot()), B.speak(shot({ offline_ft: 0 })), B.speak(shot({ offline_ft: null, carry_yds: 1.2 }))], ['131 yards, 18 right.', '131 yards, straight.', '1 yard.'], 'and out loud');
  eq(B.numbers(shot({ spin_rpm: 6120 })).map((x) => `${x.name} ${x.say}`), ['Carry 131 yds', 'Total 139 yds', 'Side 18 yds right', 'Ball speed 98.4 mph', 'Club speed 74.1 mph', 'Smash factor 1.33', 'Launch angle 18.2°', 'Launch direction 2.1° left', 'Height 74 ft', 'Landing angle 41.3°', 'Spin 6,120 rpm'], 'every number it has, and none it hasn’t');
}

section('a ball on its way: the same one in a session');
{
  const day = [shot({ time: '14:07', carry_yds: 120 }), shot({ club: '8i' }), shot({ time: '14:08' }), shot({ offline_ft: -30 })];
  eq([C.ballIn(shot(), day) === day[1], C.ballIn(shot({ offline_ft: -30 }), day) === day[3], C.ballIn(shot({ time: '14:09' }), day), C.ballIn(shot({ time: null }), day), C.ballIn(null, day), C.ballIn(shot(), null)], [true, true, null, null, null, null], 'by its minute, its carry, its side and its speed; its club can have been put right since');
  eq(C.ballIn({ time: '9:05', carry_yds: 131.2 }, [shot({ time: '09:05' })]).carry_yds, 131.2, 'however its time’s written');
}
