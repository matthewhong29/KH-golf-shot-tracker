// Tests for the Rounds tab (js/book.js and the stat book pages). Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const { eq, ok, section, C } = global.T;

section('rounds');
const B = require('../js/book.js');
const hole = (o) => Object.assign({ n: 1, par: 4 }, o);
const rnd = (cards, o) => Object.assign({ v: 2, id: 'r-t', date: '2026-11-29', name: 'Test', cards: cards.map((c, i) => Object.assign({ n: i + 1 }, c)) }, o || {});

// Item 25: the yardage and first-putt bands take decimals (a 5.5 ft putt, a 99.5 yd approach).
{
  const S = B.stats([rnd([
    hole({ par: 3, app: { to: 'green', yds: 99.5 }, putts: 1, first: 5.5 }),
    hole({ par: 3, app: { to: 'green', yds: 149.5 }, putts: 2, first: 15.5 }),
    hole({ par: 3, app: { to: 'green', yds: 100 }, putts: 2, first: 6 })
  ])]);
  eq([S.approaches.map((b) => b.n), S.firstPutts.map((b) => b.n)], [[1, 2, 0, 0], [1, 2, 0]], 'bands: 99.5 yds is under 100, 149.5 in 100–149; a 5.5 ft putt is inside 6 ft, 15.5 ft in 6–15');
}

// Item 17: putts per green in regulation leaves out hole-outs (a holed tee shot isn't a green with 0 putts).
{
  const S = B.stats([rnd([hole({ par: 3, app: { to: 'green', holed: true }, putts: 0 }), hole({ app: { to: 'green' }, tee: { to: 'fairway' }, putts: 2 })])]);
  eq([S.greens.hit, S.puttsPerGir], [2, 2], 'a hole-in-one is a green hit but not a green putted on: 2.0 putts a green, not 1.0');
  eq(B.stats([rnd([hole({ par: 3, app: { to: 'green', holed: true }, putts: 0 })])]).puttsPerGir, null, 'only a hole-out: no putts-per-green number at all (not “0.0 a green hit”)');
}

// Item 28: two phones starting the same player's round the same day don't make the same id.
{
  const a = B.newRound({ date: '2026-11-29', name: 'X', holes: [{ n: 1, par: 4 }] }), b = B.newRound({ date: '2026-11-29', name: 'X', holes: [{ n: 1, par: 4 }] });
  ok(/^r-20261129-1-[a-z0-9]{4}$/.test(a.id) && a.id !== b.id, `new round ids have a random part: ${a.id}, ${b.id}`);
  eq(B.newRound({ date: '2026-11-29', seq: 2, salt: 'ab12', holes: [] }).id, 'r-20261129-2-ab12', 'the id: the date, that day’s count on this phone, the random part');
  ok(B.okRound({ id: 'r-20261129-1', date: '2026-11-29', cards: [{ n: 1, par: 4 }] }), 'an id made before (no random part) still works');
}
