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
  const meant = B.read(B.pack([Object.assign(ball('a', T0), { part: true }), Object.assign(ball('b', T0), { aim: 125 }), ball('c', T0)], T0, true), 0).balls;
  eq(meant.map((b) => [b.part, b.aim]), [[true, null], [false, 125], [false, null]], 'one that was meant to go short says so, and one at a target says how far off it was');
}
{
  const r = (o) => B.read(JSON.stringify(Object.assign({ v: 1, on: true, balls: [] }, o)), 0), one = (o) => { const q = r({ balls: [Object.assign({ i: 'a', ago: 5, r: shot() }, o)] }); return q && q.balls.length; };
  eq([B.read('', 0), B.read('nonsense', 0), B.read('[]', 0), B.read('null', 0), r({ v: 2 }), r({ balls: 'x' })], [null, null, null, null, null, null], 'anything that isn’t a note is nothing');
  eq([one({}), one({ i: '' }), one({ i: 'x'.repeat(41) }), one({ i: 7 }), one({ ago: -1 }), one({ ago: '5' }), one({ r: null }), one({ r: shot({ club: '<b>' }) }), one({ r: shot({ club: 'Putter' }) }), one({ r: shot({ time: '9' }) }), one({ r: shot({ carry_yds: null }) }), one({ r: shot({ carry_yds: 900 }) })], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'and a ball in one with no name, no time, no club there is, or no carry it could have had is left out');
  const odd = r({ balls: [{ i: 'a', ago: 5, r: shot({ offline_ft: 99999, ball_speed_mph: '98', evil: '<script>', spin_rpm: -4 }) }] }).balls[0].r;
  eq([odd.offline_ft, odd.ball_speed_mph, 'evil' in odd, odd.spin_rpm, odd.total_yds], [null, null, false, null, 139], 'a number it couldn’t be is left out, and the rest stay');
  eq([{ part: 'yes', aim: 9999 }, { part: 1, aim: '125' }, { aim: -5 }].map((o) => { const q = r({ balls: [Object.assign({ i: 'a', ago: 5, r: shot() }, o)] }).balls[0]; return [q.part, q.aim]; }), [[false, null], [false, null], [false, null]], 'nor is anything else taken for what it was meant to do');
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
  const s = (sec, more) => Object.assign({ at: T0 + sec * 1000, ball: false, gone: false }, more), of = (sec, list, lags) => B.swingOf(T0 + sec * 1000, list, lags);
  const went = { gone: true }, looking = { gone: null };
  eq([of(5, [s(0)]), of(0.5, [s(0)]), of(14, [s(0)]), of(40, [s(0)]), of(5, [])], [0, -1, 0, -1, -1], 'one a few seconds before it; none when it’s too soon after, too long after, or nobody’s swung');
  eq(of(25, [s(0), s(20)]), 1, 'of two, the one it’s a few seconds behind');
  eq([of(9.5, [s(0), s(5)]), of(5, [s(0), s(4)])], [1, 0], 'with a practice swing just before, or just after, the one that took the usual time');
  eq([of(6.5, [s(0, went), s(3.5)]), of(6.5, [s(0), s(3.5, went)])], [0, 1], 'and of two that might have, the one the camera saw a ball go from');
  eq([of(10.2, [s(0, went), s(6.9)]), of(10.2, [s(0, went), s(6.9, looking)]), of(10.2, [s(0, went), s(6.9, went)])], [1, 1, 1], 'but never the last one’s ball on the swing before it, whose own the launch monitor missed');
  eq([of(8, [s(0, went), s(4)]), of(6.5, [s(0), s(3)])], [-1, -1], 'none when there’s no telling which');
  eq([of(7, [s(0, went), s(3.5, looking)]), of(7, [s(0, went), s(3.5)]), of(7, [s(0, went), s(3.5, went)])], [-1, 0, 1], 'or not until the camera’s been gone over for the later one’s ball');
  eq(of(9, [s(0), s(4, { ball: true })]), -1, 'never one before a swing that has its ball: they come in the order they were hit');
  eq([of(9, [s(0), s(4.5)]), of(9, [s(0), s(4.5)], [8000, 8300]), of(9, [s(0), s(4.5)], [8000, 8300, 7900])], [1, -1, 0], 'once it’s known how long this launch monitor takes, it goes by that');
  eq(of(12.5, [s(0), s(8)], [12000]), 1, 'and one that took an odd time doesn’t change it');
  eq([of(11, [s(0)]), of(11, [s(0)], [4000]), of(11, [s(0)], [4000, 4600]), of(8.4, [s(0)], [4000]), of(11, [s(0)], [8000]), of(4.5, [s(0)], [12000])], [0, -1, -1, 0, 0, 0], 'and from the first one on, not one that’s far too long after: the camera may have missed a swing since');
  eq([of(3.9, [s(0)], [8000, 8300, 7900]), of(4.1, [s(0)], [8000, 8300, 7900]), of(12.1, [s(0)], [8000, 8300, 7900]), of(19, [s(0)], [17000, 18500, 18000]), of(21, [s(0)], [19500, 19000, 19800])], [-1, 0, -1, 0, -1], 'within a few seconds of it, and never 20 behind');
}
{
  // buckets, half a second at a time as the phone does it: a swing's known once it's been read, and what the camera saw of its ball a
  // little after that; and nothing's looked for or put anywhere while one's being read
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, among = (a, b) => 1000 * (a + (b - a) * rnd());
  const bucket = (o, takes, sees, sum) => {
    const swings = [], balls = [], lags = []; let t = 0, loose = [], got = 0, of = null, last = -1;
    const swing = (at, n, ball) => swings.push({ at, n, ball: false, sees: ball && rnd() < sees, known: at + among(2.5, 4), told: among(0.8, 3.3) });
    for (let n = 0; n < 25; n++, t += among(...o.every)) {
      if (rnd() < o.practice) { swing(t, -1, false); t += among(4, 12); }
      const seen = rnd() >= (o.blind || 0.05);
      if (seen) swing(t, n, true);
      if (rnd() > o.missed) balls.push({ n, at: t + takes + among(-1, 1), seen });
      if (rnd() < (o.again || 0)) swing(t + among(2.5, 6.5), -1, false);
    }
    swings.sort((a, b) => a.at - b.at);
    for (let now = 0; now < t + 40000; now += 500) {
      const list = swings.filter((s) => s.known <= now), s = list[list.length - 1];
      if (!s || swings.some((x) => x.known > now && x.at + 900 <= now)) continue;
      if (of !== s) { of = s; last = -1; }
      if (B.due(now - s.at, last, true)) { last = now - s.at; while (got < balls.length && balls[got].at + 400 <= now) loose.push(balls[got++]); }
      loose = loose.filter((b) => {
        const i = B.swingOf(b.at, list.map((x) => ({ at: x.at, ball: x.ball, gone: x.known + x.told > now ? null : x.sees })), lags);
        if (i < 0) return now - b.at < 30000;
        list[i].ball = b.put = true;
        lags.push(b.at - list[i].at);
        sum[list[i].n === b.n ? 'right' : 'wrong']++;
        return false;
      });
    }
    sum.none += balls.filter((b) => b.seen && !b.put).length;
  };
  const DAYS = [
    ['35 seconds apart, with practice swings', { every: [18, 40], practice: 0.35, missed: 0.05 }, 0.004],
    ['a practice swing every time', { every: [20, 40], practice: 1, missed: 0.05 }, 0.015],
    ['one after another, and the launch monitor missing some', { every: [7, 14], practice: 0.1, missed: 0.15 }, 0.003],
    ['a swing again after the ball’s gone', { every: [18, 40], practice: 0.1, missed: 0.05, again: 0.4 }, 0.02],
    ['the camera missing one swing in four', { every: [18, 40], practice: 0.35, missed: 0.05, blind: 0.25 }, 0.025],
  ];
  DAYS.forEach(([name, o, most]) => {
    const sum = { right: 0, wrong: 0, none: 0 };
    for (let d = 0; d < 204; d++) bucket(o, [2500, 3500, 5000, 7500][d % 4], [0, 0.5, 0.9][d % 3], sum);
    ok(sum.right > 3300 && sum.wrong <= most * sum.right && sum.none <= 0.03 * sum.right, `204 made-up buckets, ${name}: ${sum.right} put with their swings, ${sum.wrong} with another, ${sum.none} with none`);
  });
}

section('a ball on its way: in words');
{
  eq([B.line(shot()), B.line(shot({ offline_ft: -4 })), B.line(shot({ offline_ft: 1 })), B.line(shot({ offline_ft: null, club: 'PW', carry_yds: 1 }))], ['7 iron · 131 yds · 18 right', '7 iron · 131 yds · 1 left', '7 iron · 131 yds · straight', 'Pitching wedge · 1 yd'], 'in a line: the club, how far, and how far left or right, when that’s known');
  eq(B.line(shot(), { '7i': 'Seven' }), 'Seven · 131 yds · 18 right', 'with his own names for his clubs');
  eq([B.speak(shot()), B.speak(shot({ offline_ft: 0 })), B.speak(shot({ offline_ft: null, carry_yds: 1.2 }))], ['131 yards, 18 right.', '131 yards, straight.', '1 yard.'], 'and out loud');
  eq(B.numbers(shot({ spin_rpm: 6120 })).map((x) => `${x.name} ${x.say}`), ['Carry 131 yds', 'Total 139 yds', 'Side 18 yds right', 'Ball speed 98.4 mph', 'Club speed 74.1 mph', 'Smash factor 1.33', 'Launch angle 18.2°', 'Launch direction 2.1° left', 'Height 74 ft', 'Landing angle 41.3°', 'Spin 6,120 rpm'], 'every number it has, and none it hasn’t');
  eq([-4, 4, 0, 72].map((v) => B.numbers(shot({ offline_ft: v })).find((x) => x.id === 'offline_ft').say), ['1 yd left', '1 yd right', 'straight', '24 yds right'], 'one yard’s a yd');
}

section('a ball on its way: the same one in a session');
{
  const day = [shot({ time: '14:07', carry_yds: 120 }), shot({ club: '8i' }), shot({ time: '14:08' }), shot({ offline_ft: -30 })];
  eq([C.ballIn(shot(), day) === day[1], C.ballIn(shot({ offline_ft: -30 }), day) === day[3], C.ballIn(shot({ time: '14:09' }), day), C.ballIn(shot({ time: null }), day), C.ballIn(null, day), C.ballIn(shot(), null)], [true, true, null, null, null, null], 'by its minute, its carry, its side and its speed; its club can have been put right since');
  eq(C.ballIn({ time: '9:05', carry_yds: 131.2 }, [shot({ time: '09:05' })]).carry_yds, 131.2, 'however its time’s written');
}
