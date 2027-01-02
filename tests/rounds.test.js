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

// Item 23: putting from the fringe (marked just off the green, no chip, two putts) counts the green as hit everywhere.
{
  const c = hole({ par: 3, app: { to: 'long', x: 0, y: 1.1 }, chips: 0, set: { chips: 1 }, putts: 2 }), p = B.holeParts(c);
  eq([p.score, p.gir, p.missedGreen, p.fringe, JSON.stringify(p.parts)], [3, true, false, true, '{"tee":0,"approach":0,"short":0,"putting":0}'],
    'a putt from the fringe: par, green hit, not a missed green, and no −1 around the green for a chip that never happened');
  const S = B.stats([rnd([c, hole({ par: 3, app: { to: 'long' }, chips: 1, putts: 1 })])]);
  eq([S.greens.hit, S.misses.n, S.misses.long], [1, 1, 1], 'only the real miss (a chip followed) counts in the missed greens');
}

// Items 2, 6, 7: penalties off the tee. The hole's penalty strokes (pen) are the one count the score and the stats use;
// out of bounds and a lost ball add the penalty and the tee shot played again together (+2), and take both off when untapped.
{
  const tap = (c, v) => B.setTeePen(c, v);
  const ob = tap(hole({ tee: { to: 'right' }, app: { to: 'green' }, putts: 2 }), 'ob'), p = B.holeParts(ob);
  eq([ob.pen, ob.extra, ob.tee.re, p.score, JSON.stringify(p.parts)], [1, 1, 1, 6, '{"tee":2,"approach":0,"short":0,"putting":0}'], 'out of bounds: +2 (the penalty and the tee shot again), both off the tee');
  const lost = tap(hole({ tee: { to: 'left' }, putts: 2 }), 'lost');
  eq([B.autoScore(lost), lost.tee.pen], [6, 'lost'], 'a lost ball is +2 as well');
  tap(ob, 'ob');
  eq([ob.pen, ob.extra, ob.tee.pen, 're' in ob.tee, B.autoScore(ob)], [0, 0, null, false, 4], 'tapped again: both strokes come off');
  const sw = tap(tap(hole({ putts: 2 }), 'water'), 'ob');
  eq([sw.pen, sw.extra, B.autoScore(sw)], [1, 1, 6], 'water changed to out of bounds: still one penalty, now the shot again too');
  tap(sw, 'water');
  eq([sw.pen, sw.extra, B.autoScore(sw)], [1, 0, 5], 'and back to water: the shot again comes off');
  // the counter first, then Water: one penalty, not two
  const cw = tap(hole({ pen: 1, putts: 2, app: { to: 'green' } }), 'water');
  eq([cw.pen, B.teePen(cw), B.autoScore(cw), B.holeParts(cw).parts.tee], [1, 1, 5, 1], 'a penalty stroke on the counter, then Water: it’s the same stroke, counted once');
  // an old card marked Water and then taken back to 0 on the counter: no penalty anywhere
  const old = hole({ tee: { to: 'right', pen: 'water' }, pen: 0, app: { to: 'green' }, putts: 2 }), po = B.holeParts(old);
  eq([po.score, po.pen, po.teePen, JSON.stringify(po.parts)], [4, 0, 0, '{"tee":0,"approach":0,"short":0,"putting":0}'], 'Water then 0 penalty strokes (an old card): par, and no +1 off the tee and −1 approach');
  // a par 3 has no drive: changing the par to 3 clears it, its penalty and its shot again
  const p3 = B.setPar(tap(hole({ tee: { to: 'left' }, putts: 2 }), 'ob'), 3);
  eq([p3.par, 'tee' in p3, p3.pen, p3.extra, B.autoScore(p3)], [3, false, 0, 0, 3], 'out of bounds, then par 3: the drive, its penalty and its shot again all go');
  eq(B.teePen(hole({ par: 3, tee: { pen: 'ob' }, pen: 1 })), 0, 'an old par 3 card with a drive’s penalty: the stroke counts, but not off the tee');
}

// Item 24: check() flags the cards that don't add up (as warnings for the data check), and a bad penalty name.
{
  const warns = [], r = rnd([hole({ tee: { to: 'right', pen: 'water' }, pen: 0, putts: 2 }), hole({ par: 3, tee: { to: 'left' }, putts: 2 }),
    hole({ par: 3, app: { to: 'short' }, putts: 0 }), hole({ tee: { pen: 'sideways' }, pen: 1, putts: 2 })]);
  const errs = B.check(r, warns);
  eq([errs.length, warns.length, /no penalty stroke/.test(warns[0]), /par 3/.test(warns[1]), /nothing was played after it/.test(warns[2]), /penalty off the tee is sideways/.test(errs[0])],
    [1, 3, true, true, true, true], 'a tee penalty with no stroke, a drive on a par 3 and a miss with nothing after it are warnings; a penalty that isn’t one is an error');
  eq(B.check(r).length, 4, 'without a list for warnings, they come back with the errors');
  eq(B.check(rnd([B.setTeePen(hole({ tee: { to: 'left' }, putts: 2 }), 'lost'), hole({ par: 3, app: { to: 'long' }, putts: 2 })]), []), [], 'a lost ball marked on the page, and a putt from the fringe, check out');
}

// Item 20: the lead and the drills only when a part stands out; the hardest par only from 4 holes or more of each.
{
  const S1 = B.stats([rnd([hole({ tee: { to: 'left' }, app: { to: 'green' }, putts: 2, extra: 1 }), hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 1, putts: 2 })])]);
  eq([B.weakness(S1).strokes, B.weakness(S1).clear], [1, false], 'a 1-stroke edge doesn’t stand out (no “cost the most”, no drills)');
  const S2 = B.stats([rnd([hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 1, putts: 2 }), hole({ tee: { to: 'fairway' }, app: { to: 'long' }, chips: 1, putts: 2 }), hole({ tee: { to: 'fairway' }, app: { to: 'green' }, putts: 3 })])]);
  eq([B.weakness(S2).key, B.weakness(S2).clear], ['approach', true], 'approach shots 2, putting 1: approach shots stand out');
  const nine = rnd([5, 5, 4, 4, 4, 4, 4, 3, 3].map((par) => hole({ par, tee: par > 3 ? { to: 'fairway' } : undefined, app: { to: 'green' }, putts: par === 5 ? 4 : 2 })));
  ok(!B.callouts(B.stats([nine])).some((c) => /^par-/.test(c.key)), 'two par 5s at +2 aren’t enough to call par 5s the hardest');
  const eighteen = rnd([].concat(...[0, 1].map(() => [5, 5, 4, 4, 4, 4, 4, 3, 3])).map((par) => hole({ par, tee: par > 3 ? { to: 'fairway' } : undefined, app: { to: 'green' }, putts: par === 5 ? 4 : 2 })));
  ok(B.callouts(B.stats([eighteen])).some((c) => c.key === 'par-5'), 'four par 5s at +2 against par everywhere else: par 5s are the hardest');
}

// Item 16: several rounds are averaged per 18 holes played, so a 9-hole round mixes in fairly.
{
  const nineOver = (k) => rnd(Array.from({ length: 9 }, (x, i) => hole({ tee: { to: 'fairway' }, app: { to: i < k ? 'short' : 'green' }, chips: i < k ? 1 : 0, putts: 2 })));
  const S = B.stats([nineOver(2), rnd([].concat(nineOver(4).cards, nineOver(4).cards.map((c) => Object.assign({}, c, { n: c.n + 9 }))))]);
  eq([S.holes, S.over, B.weakness(S).per18], [27, 10, 10 * 18 / 27], 'a 9-hole round 2 over and an 18-hole round 8 over: 6.7 over per 18 holes from the approach, not 5 “a round”');
}

// Item 18: par saves count every hole without a green in regulation, and say so (“missed green” is kept for approaches that missed).
{
  const cards = [hole({ tee: { to: 'left' }, app: { to: 'green' }, putts: 2, extra: 1 }), hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 1, putts: 1 }),
    hole({ tee: { to: 'fairway' }, app: { to: 'long' }, chips: 1, putts: 1 }), hole({ tee: { to: 'fairway' }, app: { to: 'left' }, chips: 1, putts: 2 })];
  const S = B.stats([rnd(cards)]), c = B.callouts(S).find((x) => x.key === 'scramble');
  eq([S.scramble.of, S.misses.n, c && c.text], [4, 3, 'Saved par without a green in regulation 2 of 4 times.'], 'par saves: 4 holes without a green in regulation (one reached in 3 after a punch-out), of which 3 approaches missed the green');
}

// Item 4: the approach's yardage is worked out from the drive until he sets it, and left blank when it can't be known.
{
  const c = hole({ yds: 375, tee: { to: 'fairway', yds: 250 } });
  eq(B.appYds(c), 125, 'the hole’s yardage less the drive’s');
  c.tee.yds = 230;
  eq(B.appYds(c), 145, 'worked out again when the drive is changed');
  c.app = { to: 'green', yds: 150 };
  eq(B.appYds(c), 150, 'his own number stays');
  eq([B.appYds(B.setTeePen(hole({ yds: 375, tee: { to: 'right', yds: 230 } }), 'ob')), B.appYds(hole({ yds: 400, tee: { to: 'left', yds: 150 }, extra: 1 })), B.appYds(hole({ yds: 400, tee: { to: 'short', yds: 90 } })), B.appYds(hole({ par: 3, yds: 160 }))],
    [null, null, null, 160], 'blank after out of bounds, a punch-out or a topped drive; a par 3 is the hole’s yardage');
  // the bands: a version 1 card’s saved guess after a penalty isn’t counted; his own numbers and version 2’s sums are
  const S1 = B.stats([rnd([hole({ yds: 375, tee: { to: 'right', yds: 230, pen: 'ob' }, pen: 1, extra: 1, app: { to: 'green', yds: 145 }, putts: 2 }),
    hole({ yds: 375, tee: { to: 'right', yds: 230 }, app: { to: 'green', yds: 150 }, putts: 2 })], { v: 1 })]);
  const S2 = B.stats([rnd([hole({ yds: 375, tee: { to: 'fairway', yds: 250 }, app: { to: 'green' }, putts: 2 })])]);
  eq([S1.approaches.map((b) => b.n), S2.approaches.map((b) => b.n)], [[0, 0, 1, 0], [0, 1, 0, 0]], 'bands: an old saved guess after out of bounds is left out; a new card’s worked-out 125 yds counts');
}

// Item 3: a par 5's second shot. The approach is the shot into the green, its yardage what's left; reached in 2, 3 or 4 adds up.
{
  const p5 = (o) => hole(Object.assign({ par: 5, yds: 520, tee: { to: 'fairway', yds: 250 } }, o));
  const lay = B.setSec(p5({ app: { to: 'green' }, putts: 2 }), { to: 'fairway', x: 0, yds: 180 });
  const pl = B.holeParts(lay);
  eq([B.appYds(lay), pl.score, pl.gir, lay.extra || 0], [90, 5, true, 0], 'reached in 3: drive 250, lay-up 180, the approach from 90 yds; par and a green in regulation');
  eq(B.appYds(p5({})), null, 'the second shot not marked: the approach’s yardage isn’t guessed (it was the lay-up’s 270 before)');
  const go = B.setSec(p5({ app: { to: 'green' }, putts: 2 }), { go: true }), pg = B.holeParts(go);
  eq([B.appYds(go), go.extra, pg.score, pg.gir, pg.parts.approach], [270, -1, 4, true, -1], 'went for the green in two and found it: the approach from 270, a birdie, counted back to the approach');
  const goMiss = B.setSec(p5({ app: { to: 'short-left' }, chips: 1, putts: 2 }), { go: true }), pm = B.holeParts(goMiss);
  eq([pm.score, pm.gir, pm.missedGreen, JSON.stringify(pm.parts)], [5, true, true, '{"tee":0,"approach":0,"short":0,"putting":0}'], 'went for it and missed, chipped on in 3: par, a green in regulation by the count, the miss and the chip even out');
  B.setSec(go, { to: 'right', x: 0.6, yds: 170 });
  eq([go.extra, go.sec.go, B.appYds(go)], [0, false, 100], 'changed back to a lay-up: the shot comes back, and the approach is from what’s left');
  const in4 = B.setSec(p5({ app: { to: 'green' }, putts: 2, extra: 1 }), { to: 'short' }), p4 = B.holeParts(in4);
  eq([p4.score, p4.gir, B.appYds(in4)], [6, false, null], 'reached in 4 (a topped second shot, then another): bogey, no green in regulation, the approach’s yardage unknown');
  const back = B.setPar(B.setSec(p5({ putts: 2 }), { go: true }), 4);
  eq([back.par, 'sec' in back, back.extra], [4, false, 0], 'a par 5 gone for in two changed to a par 4: the second shot goes, and its −1 with it');
  const S = B.stats([rnd([lay])]);
  eq(S.approaches.map((b) => b.n), [1, 0, 0, 0], 'the band is the shot into the green (90 yds), not the lay-up');
  eq(B.check(rnd([lay, go, goMiss]), []), [], 'second shots marked on the page check out');
}

// Item 19: “take one more club” only when the clubs’ typical carries were shorter than the yardages; otherwise the strike.
{
  const short = (club, yds) => hole({ tee: { to: 'fairway' }, app: { to: 'short', club, yds }, chips: 1, putts: 2 });
  const carries = { '7i': 113, '8i': 104, '9i': 95 }, carry = (c) => carries[c] || null;
  const under = B.stats([rnd([short('9i', 110), short('8i', 120), short('7i', 125), hole({ tee: { to: 'fairway' }, app: { to: 'long', club: '9i', yds: 90 }, chips: 1, putts: 2 })])]);
  const c1 = B.callouts(under, { carry }).find((c) => c.key === 'miss-short');
  ok(c1 && /typical carry was shorter than the yardage 3 of 3 times: next time, take one more club/.test(c1.text), `clubs that carry short of the yardage: take one more club (${c1 && c1.text})`);
  const struck = B.stats([rnd([short('7i', 105), short('8i', 100), short('9i', 90)])]);
  const c2 = B.callouts(struck, { carry }).find((c) => c.key === 'miss-short');
  ok(c2 && !/one more club/.test(c2.text) && /the strike/.test(c2.text) && c2.focus === 'contact', `clubs that carry that far, still short: the strike (${c2 && c2.text})`);
  const old = B.stats([rnd([short('9i', 110), short('8i', 120), short('7i', 125)], { v: 1 })]);
  ok(!/one more club|strike/.test(B.callouts(old, { carry }).find((c) => c.key === 'miss-short').text), 'a version 1 round’s clubs may be the page’s suggestion: no advice from them');
  const thin = B.stats([rnd([short('9i', 110), short('8i', 120), short('7i', 125)])]);
  eq([thin.missClubs.length, B.callouts(thin, { carry: (c, course) => (course ? null : carry(c)) }).length > 0], [3, true], 'the misses keep their club, yardage and course (for the thin air)');
}

// Item 10: “In a bunker” with no side tapped leaves the side unknown (it used to say short, feeding “take one more club”).
{
  const b = (o) => hole(Object.assign({ tee: { to: 'fairway' }, app: { to: 'miss', sand: true, club: '9i', yds: 110 }, sand: 1, putts: 2 }, o));
  const S = B.stats([rnd([b(), b(), b(), hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 1, putts: 2 })])]);
  eq([S.misses.n, S.misses.short, S.missClubs.length, B.callouts(S, { carry: () => 100 }).some((c) => /^miss-/.test(c.key)), B.check(rnd([b()]))], [4, 1, 0, false, []],
    'three bunker misses with no side: missed greens, but not short, and no “take one more club”; the card checks out');
  eq(B.missParts('miss'), { short: 0, long: 0, left: 0, right: 0 }, 'a miss with no side has no parts');
}

// Item 8: a chip-in after a missed green is a birdie, not an eagle (the chip stays, 0 putts).
{
  const p = B.holeParts(hole({ tee: { to: 'fairway' }, app: { to: 'short' }, chips: 1, putts: 0 }));
  eq([p.score, p.parts.approach, p.parts.short, p.missedGreen], [3, 1, -2, true], 'missed short, chipped in: 3 (a birdie), the miss +1 to the approach, the chip-in −2 around the green');
}

// Item 13: the buttons round the green put the ball where greenZone reads the same side.
{
  const at = B.SIDE_AT;
  ok(Object.keys(at).every((k) => B.greenZone(at[k][0], at[k][1]) === k) && B.MISS.every((k) => at[k]), 'each of the eight side buttons puts the ball in its own side of the drawing');
}

// Item 14: the green drawing's corner lines lie on greenZone's own boundaries (the drawing's units: 58 across, 46 deep).
{
  const G = { cx: 120, cy: 105, rx: 58, ry: 46 }, deg = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5];
  // two points on each line, as the page draws it, either side of it by a hair: they read as the two neighbouring sides
  const sideOf = (px, py) => B.greenZone((px - G.cx) / G.rx, (G.cy - py) / G.ry);
  ok(deg.every((d) => {
    const r = d * Math.PI / 180, far = [G.cx + Math.cos(r) * G.rx * 6, G.cy - Math.sin(r) * G.ry * 6], near = [G.cx + Math.cos(r) * G.rx * 1.32, G.cy - Math.sin(r) * G.ry * 1.32];
    const n = [-(far[1] - near[1]), far[0] - near[0]], len = Math.hypot(n[0], n[1]), e = 0.3 / len;
    return [0.1, 0.5, 0.9].every((t) => { const p = [near[0] + (far[0] - near[0]) * t, near[1] + (far[1] - near[1]) * t]; return sideOf(p[0] + n[0] * e, p[1] + n[1] * e) !== sideOf(p[0] - n[0] * e, p[1] - n[1] * e); });
  }), 'every corner line divides two of greenZone’s sides all along its length');
}

// Item 30: deletes carry their time, so a delete and a change on two phones are settled by which came later.
{
  const mk = (id, updated, o) => Object.assign({ v: 2, id, date: '2026-11-20', name: 'Sharp Park', updated, cards: [{ n: 1, par: 4, putts: 2 }] }, o || {});
  const T1 = '2026-11-21T10:00:00.000Z', T2 = '2026-11-21T11:00:00.000Z', T3 = '2026-11-21T12:00:00.000Z';
  const file = { personal_goals: [], stat_book_rounds: [mk('R', T2)], sessions: [] };
  // phone A deleted R at T1; phone B changed it at T2, later: the change stays
  eq(B.applyRounds(file, [], [{ id: 'R', at: T1 }]), null, 'a delete older than the file’s change leaves the round');
  // phone A deleted R at T3, after B's change: it goes, and the file keeps when
  const f1 = B.applyRounds(file, [], [{ id: 'R', at: T3 }]);
  eq([f1.stat_book_rounds, f1.stat_book_deleted, Object.keys(f1)], [[], [{ id: 'R', at: T3 }], ['personal_goals', 'stat_book_rounds', 'stat_book_deleted', 'sessions']], 'a later delete removes it and is kept with its time, after the rounds');
  // phone C had changed R at T2 (not sent yet) and reads the file: R was deleted later, so it doesn't come back
  const mC = B.mergeRounds({ rounds: [mk('R', T2, { done: true })], pending: { R: 1 }, gone: [] }, f1.stat_book_rounds, f1.stat_book_deleted);
  eq([mC.rounds.length, mC.pending], [0, {}], 'a change made before the delete doesn’t bring the round back');
  eq(B.applyRounds(f1, [mk('R', T2)], []), null, 'and isn’t written back either');
  // a change after the delete wins: kept on the phone, written back, and the delete forgotten
  const mD = B.mergeRounds({ rounds: [mk('R', '2026-11-22T09:00:00.000Z', { done: true })], pending: { R: 1 }, gone: [] }, f1.stat_book_rounds, f1.stat_book_deleted);
  const f2 = B.applyRounds(f1, mD.rounds, []);
  eq([mD.rounds.length, f2.stat_book_rounds.map((r) => r.id), f2.stat_book_deleted], [1, ['R'], []], 'a change after the delete puts it back');
  eq(B.applyRounds(file, [], ['R']).stat_book_rounds, [], 'a delete from before deletes were timed still deletes');
}

// ----- The handicap index (unofficial): the World Handicap System's sums on his rounds -----
{
  section('Rounds: the handicap index (unofficial, the World Handicap System’s way)');
  // an 18-hole round of par 4s, `over` strokes over par, never more than a double bogey on a hole
  const spread = (over, n) => Array.from({ length: n }, (x, i) => 4 + Math.min(2, Math.floor(over / n) + (i < over % n ? 1 : 0)));
  const day = (d) => new Date(Date.UTC(2025, 0, 1) + d * 864e5).toISOString().slice(0, 10);
  let k = 0;
  const round = (scores, o) => Object.assign({ v: 2, id: 'h-' + String(++k).padStart(3, '0'), date: day(k), name: 'Test', rating: 72, slope: 113, done: true,
    cards: scores.map((sc, i) => ({ n: i + 1, par: 4, putts: 2, score: sc })) }, o || {});
  // the sums
  eq([B.courseHandicap(18.4, 123, 70.6, 72), B.courseHandicap(18.4, 123, 35.3, 36, 9), B.courseHandicap(null, 123, 70.6, 72)], [19, 9, null],
    'a course handicap: index × slope ÷ 113 + (rating − par), to a whole stroke; for 9 holes at half the index');
  eq([B.differential(90, 70.6, 123), B.differential(95, 72, 113)], [17.8, 23], 'a differential: (113 ÷ slope) × (adjusted score − rating), to a tenth');
  const eighteen = Array.from({ length: 18 }, (x, i) => ({ n: i + 1, par: 4, hcp: i + 1 }));
  eq([B.strokesOn(eighteen, 20).slice(0, 3), B.strokesOn(eighteen, 20).slice(-1)[0], B.strokesOn(eighteen, 5).filter((x) => x === 1).length], [[2, 2, 1], 1, 5],
    'a course handicap of 20: a stroke on every hole and two on the 2 hardest; of 5, a stroke on the 5 hardest');
  const front = [13, 3, 9, 1, 15, 5, 11, 7, 17].map((h, i) => ({ n: i + 1, par: 4, hcp: h }));
  eq(B.strokesOn(front, 4), [0, 1, 0, 1, 0, 1, 0, 1, 0], 'a nine ranks its own holes: 4 strokes go on its 1, 3, 5 and 7');
  eq(B.strokesOn([{ n: 1, par: 4, hcp: 1 }, { n: 2, par: 4 }, { n: 3, par: 4, hcp: 9 }], 1), [1, 1, 0], 'a hole with no handicap on the card gets the most it could, so it’s never capped lower than the card would');
  const big = [{ n: 1, par: 4, putts: 2, score: 11 }, { n: 2, par: 5, putts: 2, score: 9 }, { n: 3, par: 3, putts: 1, score: 4 }];
  eq(B.adjustedScore(big, null), { gross: 24, adjusted: 22, capped: [{ n: 1, score: 11, max: 9 }] }, 'before an index a hole counts at most par + 5');
  eq(B.adjustedScore(big.map((c, i) => Object.assign({ hcp: i + 1 }, c)), 2).capped, [{ n: 1, score: 11, max: 7 }, { n: 2, score: 9, max: 8 }], 'after, a net double bogey: par + 2 and the hole’s strokes');

  // the index: none before 54 holes, then the table
  const a = round(spread(20, 18)), b2 = round(spread(24, 18)), c3 = round(spread(22, 18));
  let H = B.handicap([a]);
  eq([H.index, H.holes, H.need, H.scores[0].diff], [null, 18, 36, 20], 'one round: a differential, no index yet, 36 holes to go');
  H = B.handicap([a, b2, c3]);
  eq([H.index, H.n, H.of, H.adj, H.used.map((x) => x.diff)], [18, 1, 3, -2, [20]], '3 scores: the lowest less 2.0');
  const d4 = round(spread(18, 18)), e5 = round(spread(26, 18)), f6 = round(spread(21, 18));
  eq([B.handicap([a, b2, c3, d4]).index, B.handicap([a, b2, c3, d4, e5]).index, B.handicap([a, b2, c3, d4, e5, f6]).index], [17, 18, 18],
    '4 scores: the lowest less 1.0; 5: the lowest; 6: the lowest two’s average (18, 20) less 1.0');
  eq(B.handicap([f6, d4, c3, e5, b2, a]).index, 18, 'the rounds’ order in the list doesn’t matter: they go by date');
  // four good old rounds, then 20 a year later: the old ones drop out of the latest 20
  const old = Array.from({ length: 4 }, (x, i) => round(spread(10, 18), { date: day(i) }));
  const recent = Array.from({ length: 20 }, (x, i) => round(spread(12, 18), { date: day(400 + i) }));
  H = B.handicap(old.concat(recent));
  eq([H.of, H.n, H.used.map((x) => x.diff), H.index], [20, 8, [12, 12, 12, 12, 12, 12, 12, 12], 12], 'from 20 scores: the best 8 of the latest 20 (older ones drop out)');
  ok(Object.keys(B.HCP_TABLE).length === 18 && B.HCP_TABLE[20][0] === 8 && B.HCP_TABLE[9][0] === 3 && B.HCP_TABLE[6][1] === -1, 'the table runs from 3 scores to 20');

  // the caps: par + 5 before the index, net double bogey after, by the card's handicap row
  const wild = round([10].concat(spread(14, 17)));
  H = B.handicap([wild]);
  eq([H.scores[0].gross, H.scores[0].adjusted, H.scores[0].capped], [92, 91, [{ id: wild.id, n: 1, score: 10, max: 9 }]], 'before an index, a 10 on a par 4 counts as 9');
  const withIdx = [a, b2, c3].map((r) => Object.assign({}, r, { cards: r.cards.map((c) => Object.assign({ hcp: c.n }, c)) }));
  const after = round([]);
  after.cards = [9, 9].concat(spread(14, 16)).map((sc, i) => ({ n: i + 1, par: 4, putts: 2, score: sc, hcp: i + 1 }));
  H = B.handicap(withIdx.concat(after));
  const last = H.scores[3];
  eq([last.before, last.parts[0].ch, last.capped.map((q) => [q.n, q.max])], [18, 18, [[1, 7], [2, 7]]],
    'with an index of 18.0 (a course handicap of 18 here: a stroke a hole), a 9 on a par 4 counts as 7');

  // 9-hole scores pair up
  const nine = (over, o) => round(spread(over, 9), Object.assign({ rating: 72, slope: 113 }, o));
  const n1 = nine(9), n2 = nine(11, { slope: 120 }), n3 = nine(10);
  H = B.handicap([n1]);
  eq([H.scores.length, H.waiting && H.waiting.id, H.holes, H.need], [0, n1.id, 9, 45], 'a 9-hole score waits for its pair');
  H = B.handicap([n1, n2, n3]);
  const pair = H.scores[0];
  eq([pair.ids, pair.adjusted, pair.rating, pair.slope, pair.diff, H.waiting.id], [[n1.id, n2.id], 92, 72, 117, 19.3, n3.id],
    'two nines make an 18-hole score: the scores and ratings (half the 18 holes’ each) added, the slopes averaged');
  const stopped = round(spread(9, 18));
  stopped.cards = stopped.cards.map((c) => (c.n >= 13 ? { n: c.n, par: 4 } : c));
  eq([B.hcpWhy(stopped), B.hcpHoles(stopped).nine, B.handicap([stopped]).waiting.id], [null, 'front', stopped.id], 'a round stopped after 12 holes gives its front nine as a 9-hole score');
  const short = round(spread(4, 6));
  eq([B.hcpWhy(short), B.hcpWhy(Object.assign({}, a, { rating: null })), B.hcpWhy(Object.assign({}, a, { slope: 160 })), B.hcpWhy(a)], ['holes', 'rating', 'rating', null],
    'why a round doesn’t count: too few holes, or no rating and slope (or one out of range)');
  eq(B.handicap([Object.assign({}, a, { rating: null }), b2]).scores.map((x) => x.ids[0]), [b2.id], 'a round without its rating and slope isn’t in it');

  // an exceptional score: 7 or more below the index before it takes 1 off the latest 20
  const ex = round(spread(8, 18));
  H = B.handicap([a, b2, c3, ex]);
  eq([H.scores[3].before, H.scores[3].diff, H.scores[3].exceptional, H.scores.map((x) => x.esr), H.index], [18, 8, 2, [2, 2, 2, 2], 5],
    '8 against an index of 18.0 is 10 below: 2 off every differential; then the lowest (8 − 2) less 1.0');
  const ex7 = round(spread(11, 18));
  eq(B.handicap([a, b2, c3, ex7]).scores[3].exceptional, 1, '7 below the index: 1 off');

  // the caps on a rising index, from 20 scores: half as fast past 3 above the year's lowest, never past 5
  const steady = Array.from({ length: 20 }, (x, i) => round(spread(10, 18), { date: day(14 * i), id: 's-' + String(i).padStart(2, '0') }));
  const bad = Array.from({ length: 15 }, (x, i) => round(spread(30, 18), { date: day(400 + 7 * i), id: 't-' + String(i).padStart(2, '0') }));
  H = B.handicap(steady.concat(bad.slice(0, 13)));
  eq([H.index, H.scores[H.scores.length - 1].cap], [12.5, undefined], '2.5 above his lowest (10.0): no cap');
  H = B.handicap(steady.concat(bad.slice(0, 14)));
  eq([H.index, H.scores[H.scores.length - 1].cap], [14, 'soft'], '15.0 is 5.0 above: the 2.0 past 3 counts half, 14.0');
  H = B.handicap(steady.concat(bad));
  eq([H.index, H.scores[H.scores.length - 1].cap], [15, 'hard'], '17.5 would be 5.3 above even after the soft cap: never past 5.0, so 15.0');

  // a round keeps its rating, slope and the card's handicap row, and the file keeps them
  const nr = B.newRound({ date: '2026-12-04', name: 'X', rating: 70.6, slope: 123, holes: [{ n: 1, par: 4, hcp: 13 }, { n: 2, par: 4, hcp: 25 }] });
  eq([nr.rating, nr.slope, nr.cards[0].hcp, 'hcp' in nr.cards[1]], [70.6, 123, 13, false], 'a new round keeps the rating, the slope and each hole’s handicap (1 to 18)');
  eq(['rating' in B.newRound({ date: '2026-12-04', rating: 70.6, holes: [] }), 'slope' in B.newRound({ date: '2026-12-04', rating: 70.6, slope: 300, holes: [] })], [false, false], 'a rating without a slope (or a slope out of range): neither');
  const cl = B.cleanRound(Object.assign({}, nr, { updated: '2026-12-04T10:00:00Z' }));
  eq([cl.rating, cl.slope, cl.cards[0].hcp], [70.6, 123, 13], 'the data file keeps them');
  const w = [];
  eq(B.check(Object.assign({}, nr, { rating: 20, slope: 123.5, cards: [{ n: 1, par: 4, hcp: 19 }] }), w).length, 3, 'the check takes a rating of 40 to 85, a whole-number slope of 55 to 155 and a handicap of 1 to 18');
  B.check(Object.assign({}, nr, { slope: null }), w);
  ok(w.some((m) => /without a slope/.test(m)), 'and warns about a rating without a slope');

  // the courses' cards: the handicap row, 1 to 18, odd on one nine and even on the other (the front has the
  // even ones at Sharp Park)
  const GC = require('../js/courses.js');
  GC.list.forEach((c) => {
    const row = c.holes.map((h) => h.hcp), odd = c.id === 'sharp-park' ? 0 : 1;
    eq([row.slice().sort((x, y) => x - y).join(), row.slice(0, 9).every((x) => x % 2 === odd), row.slice(9).every((x) => x % 2 !== odd)], [Array.from({ length: 18 }, (x, i) => i + 1).join(), true, true],
      c.name + ': the card’s handicap row, every number from 1 to 18 once, odd on one nine and even on the other');
  });
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/BK\.courseHoles\(course, tee, past, want\)/.test(app) && B.courseHoles(require('../js/courses.js').get('harding-park'), 'white', [])[0].hcp === 13 && /rating: o\.rate\.rating, slope: o\.rate\.slope/.test(app), 'a round on a listed course starts with its handicap row, and with the rating and slope from the setup');
}

// ----- The courses' ratings: the USGA's numbers on the course list, and each nine's own -----
{
  section('Rounds: the courses’ course ratings and slopes (the USGA’s), and each nine’s own');
  const GC = require('../js/courses.js'), HP = GC.get('harding-park'), blue = HP.tees.find((t) => t.id === 'blue'), white = HP.tees.find((t) => t.id === 'white');
  const nums = (t) => [t.id, t.rating, t.slope, t.nines.front.rating, t.nines.front.slope, t.nines.back.rating, t.nines.back.slope];
  eq(HP.tees.map(nums), [['blue', 73.5, 131, 36.6, 131, 36.9, 131], ['white', 71.2, 127, 35.6, 126, 35.6, 128], ['red', 67.7, 122, 34.2, 123, 33.5, 121], ['gold', 65.5, 116, 32.8, 116, 32.7, 116]],
    'Harding Park: the USGA’s men’s numbers for every set of tees, for the 18 holes and each nine (as Nate sent them on Dec 5, 2026)');
  GC.list.forEach((c) => c.tees.filter((t) => t.rating != null || t.slope != null || t.nines != null).forEach((t) => {
    ok(B.okRating(t.rating) && B.okSlope(t.slope) && (!t.nines || B.ninesAddUp(t.rating, t.slope, t.nines)),
      `${c.name}, ${t.name} tees: a rating and slope that make sense, and nines that add up to them (the ratings to the rating, the slopes’ average to the slope)`);
  }));
  ok(HP.sources.some((x) => /USGA Course Rating and Slope Database/.test(x.title) && x.url === 'https://ncrdb.usga.org/'), 'the USGA’s database is among Harding Park’s sources');
  eq([B.ninesAddUp(73.5, 131, { front: { rating: 36.6, slope: 131 }, back: { rating: 36.7, slope: 131 } }), B.ninesAddUp(71.2, 127, { front: { rating: 35.6, slope: 126 }, back: { rating: 35.6, slope: 126 } }),
    B.ninesAddUp(69.2, 125, { front: { rating: 34.7, slope: 124 }, back: { rating: 34.5, slope: 126 } }), B.ninesAddUp(73.5, 131, { front: { rating: 36.6, slope: 131 }, back: { rating: 36.8, slope: 131 } }),
    B.ninesAddUp(61.4, 96, { front: { rating: 30.7, slope: 96 } })], [false, false, true, true, false],
    'nines that don’t add up: ratings 0.2 short, slopes averaging 126 for a 127; ones that do: the White/Red combination’s, and ratings a tenth out (each nine rounded on its own); one nine alone can’t');

  // the tees' numbers come with a round only when its rating and slope are theirs
  eq(B.teeRate(blue, 73.5, 131), { rating: 73.5, slope: 131, nines: { front: { rating: 36.6, slope: 131 }, back: { rating: 36.9, slope: 131 } } }, 'a round on the Blue tees with their rating and slope: the nines’ own numbers too');
  eq([B.teeRate(blue, 73.4, 131), B.teeRate(blue, 73.5, 130), B.teeRate(blue, null, null), B.teeRate({ id: 'x', name: 'X', yds: 6000 }, 73.5, 131), B.teeRate(null, 73.5, 131)], [null, null, null, null, null],
    'other numbers (from another card, or before a course was re-rated), none, or tees without numbers: nothing');
  eq(B.teeRate({ rating: 70, slope: 120 }, 70, 120), { rating: 70, slope: 120, nines: null }, 'tees with only the 18 holes’ numbers: no nines');

  // a round keeps its nines with the 18 holes' numbers, and the data file keeps them
  const nr = B.newRound({ date: '2026-12-05', name: 'TPC Harding Park', course: 'harding-park', tee: 'blue', rating: 73.5, slope: 131, nines: blue.nines, holes: Array.from({ length: 9 }, (x, i) => ({ n: i + 1, par: 4 })) });
  eq(nr.nines, { front: { rating: 36.6, slope: 131 }, back: { rating: 36.9, slope: 131 } }, 'a new round keeps each nine’s own numbers');
  ok(nr.nines !== blue.nines && nr.nines.front !== blue.nines.front, 'as a copy, so nothing done to a round reaches the course list');
  eq(['nines' in B.newRound({ date: '2026-12-05', nines: blue.nines, holes: [] }), 'nines' in B.newRound({ date: '2026-12-05', rating: 73.5, slope: 131, nines: { front: { rating: 73.5, slope: 131 }, back: { rating: 36.9, slope: 200 } }, holes: [] })],
    [false, false], 'not without the 18 holes’ numbers, nor ones that make no sense (a nine’s rating is 20 to 42.5, its slope 55 to 155)');
  eq(B.newRound({ date: '2026-12-05', rating: 73.5, slope: 131, nines: { back: { rating: 36.9, slope: 131 }, middle: { rating: 30, slope: 100 } }, holes: [] }).nines, { back: { rating: 36.9, slope: 131 } },
    'one nine alone is kept, anything but the front and back dropped');
  const cl = B.cleanRound(Object.assign({}, nr, { updated: '2026-12-05T10:00:00Z' })), ks = Object.keys(cl);
  eq([ks.slice(ks.indexOf('rating'), ks.indexOf('rating') + 4), cl.nines], [['rating', 'slope', 'nines', 'updated'], nr.nines], 'the data file keeps them, after the rating and slope');
  const w = [];
  eq([B.check(Object.assign({}, nr, { nines: { front: { rating: 73.5, slope: 131 } } }), w).length, B.check(Object.assign({}, nr, { nines: { front: { rating: 36.6, slope: 131 }, middle: {} } }), w).length,
    B.check(Object.assign({}, nr, { nines: [36.6, 131] }), w).length, B.check(nr, w).length], [1, 1, 1, 0], 'the check takes a front and a back nine, each with a rating of 20 to 42.5 and a whole-number slope');
  eq(w, [], 'Harding Park’s Blue nines add up: no warning');
  B.check(Object.assign({}, nr, { nines: { front: { rating: 36.6, slope: 131 }, back: { rating: 36.2, slope: 131 } } }), w);
  B.check(Object.assign({}, nr, { rating: null, slope: null }), w);
  ok(w.length === 2 && /don’t add up/.test(w[0]) && /without the 18 holes’ rating/.test(w[1]), 'and warns about nines that don’t add up to the 18 holes’ numbers, or nines without them');

  // the handicap: a nine counts with its own numbers, else half the 18 holes' rating and the same slope
  let k = 0;
  const day = (d) => new Date(Date.UTC(2026, 0, 1) + d * 864e5).toISOString().slice(0, 10);
  const nine = (lo, scores, o) => Object.assign({ v: 2, id: 'n9-' + String(++k).padStart(2, '0'), date: day(k), name: 'TPC Harding Park', course: 'harding-park', tee: 'blue', rating: 73.5, slope: 131, done: true,
    cards: scores.map((sc, i) => ({ n: lo + i, par: 4, putts: 2, score: sc })) }, o || {});
  const f1 = nine(1, [5, 5, 5, 5, 5, 4, 4, 4, 4], { nines: blue.nines }), f2 = nine(1, [5, 5, 5, 5, 5, 5, 4, 4, 4], { nines: blue.nines });
  let sc = B.handicap([f1, f2]).scores[0];
  eq([sc.adjusted, sc.rating, sc.slope, sc.diff, sc.parts.map((p) => [p.rating, p.slope, p.own])], [83, 73.2, 131, 8.5, [[36.6, 131, true], [36.6, 131, true]]],
    'two front nines at Harding Park from the Blue tees: 36.6 each, the front nine’s own, so (113 ÷ 131) × (83 − 73.2) = 8.5');
  const bare = (r) => { const x = Object.assign({}, r); delete x.nines; return x; };
  sc = B.handicap([bare(f1), bare(f2)]).scores[0];
  eq([sc.rating, sc.slope, sc.diff, sc.parts.map((p) => [p.rating, p.own])], [73.5, 131, 8.2, [[36.75, false], [36.75, false]]], 'without the nines’ own numbers: half the 18 holes’ rating each (8.2)');
  const wf = nine(1, [5, 5, 5, 5, 5, 4, 4, 4, 4], { tee: 'white', rating: 71.2, slope: 127, nines: white.nines }), typed = nine(10, [5, 5, 5, 5, 5, 5, 4, 4, 4], { course: null, tee: null, name: 'Elsewhere', rating: 72, slope: 113 });
  sc = B.handicap([wf, typed]).scores[0];
  eq([sc.rating, sc.slope, sc.diff, sc.parts.map((p) => [p.rating, p.slope, p.own])], [71.6, 120, 10.7, [[35.6, 126, true], [36, 113, false]]],
    'the White front nine’s own (35.6, 126) paired with a nine typed in elsewhere (half of 72, 113): 71.6, the slopes averaged to 120');
  const back = nine(10, [5, 5, 5, 5, 5, 4, 4, 4, 4], { nines: { front: blue.nines.front } });
  eq(B.handicap([f1, back]).scores[0].parts.map((p) => [p.nine, p.rating, p.own]), [['front', 36.6, true], ['back', 36.75, false]], 'a back nine counts with the back nine’s own numbers only: without them, half');
  const stopped = nine(1, [5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4], { nines: blue.nines });
  stopped.cards = stopped.cards.concat([13, 14, 15, 16, 17, 18].map((n) => ({ n, par: 4 })));
  eq([B.hcpHoles(stopped).nine, B.nineRate(stopped, 'front'), B.nineRate(stopped, 'middle'), B.nineRate(bare(stopped), 'front')], ['front', { rating: 36.6, slope: 131 }, null, null],
    'a round stopped after 12 holes gives its front nine, with the front nine’s own numbers');
  const full = nine(1, [5, 5, 5, 5, 5, 4, 4, 4, 4, 5, 5, 5, 5, 5, 4, 4, 4, 4], { nines: blue.nines });
  eq([B.handicap([full]).scores[0].rating, B.handicap([full]).scores[0].slope], [73.5, 131], 'all 18 holes: the 18 holes’ rating and slope');

  // a course handicap on the holes played of a listed course: the game together's strokes
  const all = HP.holes.map((h) => h.n), front = all.filter((n) => n <= 9), backN = all.filter((n) => n >= 10), none = { id: 'x', name: 'X', yds: 6000 };
  eq([20, 30].map((i) => [B.playedHcp(i, blue, HP.holes, all), B.playedHcp(i, blue, HP.holes, front), B.playedHcp(i, blue, HP.holes, backN), B.playedHcp(i, blue, HP.holes, [4])]), [[25, 12, 12, 1], [36, 18, 18, 2]],
    'from the Blue tees an index of 20 is 25 for 18 holes (20 × 131 ÷ 113 + 73.5 − 72), 12 over either nine (from its own numbers), 1 on one hole; 30 is 36');
  eq([B.playedHcp(20, white, HP.holes, all), B.playedHcp(20, white, HP.holes, front), B.playedHcp(30, white, HP.holes, backN)], [22, 11, 17], 'from the White tees: 22, 11 over the front nine (35.6, 126), 17 for 30 over the back (35.6, 128)');
  eq([B.playedHcp(20, none, HP.holes, all), B.playedHcp(20, none, HP.holes, front), B.playedHcp(20, null, HP.holes, [4]), B.playedHcp(null, blue, HP.holes, all), B.playedHcp(20, blue, HP.holes, [])], [20, 10, 1, null, null],
    'tees without numbers: the index as it is, in proportion to the holes; no index, or no holes: none');
  eq(B.playedHcp(30, blue, HP.holes, all) - B.playedHcp(20, blue, HP.holes, all), 11, 'so between indexes of 20 and 30, 11 strokes from the Blue tees (10 with the indexes as they are)');

  // the page: a round starts with the nines when its numbers are the course list's, and its card keeps them in step
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/const card = rate && course && rate\.rating !== null \? bkCardRate\(course\.id, tee, rate\.rating, rate\.slope\) : null;/.test(app) && /Object\.assign\(\{ nines: card \? card\.nines : null \}, rate\)/.test(app) && /slope: o\.rate\.slope, nines: o\.rate\.nines/.test(app),
    'a round on a listed course starts with each nine’s own numbers when its rating and slope are the course list’s');
  ok(/delete r\.rating; delete r\.slope; delete r\.nines;/.test(app) && /if \(card && card\.nines\) r\.nines = card\.nines; else if \(!same\) delete r\.nines;/.test(app),
    'changed on its card: the nines follow the rating and slope (taken off with them, kept when they’re saved again as they were)');
  ok(/own \? own\.rating : nine \? v\.rating \/ 2 : v\.rating/.test(app) && /The USGA’s numbers for the men’s/.test(app), 'the setup’s course handicap over a nine is from its own numbers, and says where the numbers are from');
  ok(/const t = bkTeeRate\(courseId, tee\);\n    return t \? \{ rating: t\.rating, slope: t\.slope \}/.test(app) && /bkRateFormHtml\(r, false, fill\)/.test(app),
    'the course list’s numbers fill in the setup (after his last round on the tees) and a round’s card that has none');
}

// ----- GPS on the course: yards from the phone's position, which is never kept -----
{
  section('Rounds: GPS yardages and shots measured on the course');
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  ok(near(B.gpsYds({ lat: 37.7, lon: -122.5 }, { lat: 37.701, lon: -122.5 }), 121.6, 0.1) && near(B.gpsYds({ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }), 121.6, 0.1),
    'a thousandth of a degree north, or east on the equator, is about 121.6 yds');
  const o = { lat: 37.722938, lon: -122.491412 }, p = B.gpsLocal(o, { lat: o.lat + 0.001, lon: o.lon + 0.001 });
  eq([Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10], [96.3, 120.9], 'a fix in the map’s yards: east (x) and north (z) of its origin, as the map’s build script puts OSM’s points');
  ok(near(Math.hypot(p.x, p.z), B.gpsYds(o, { lat: o.lat + 0.001, lon: o.lon + 0.001 }), 1.5), 'and the map’s yards agree with the distance between the fixes to within a yard or so');
  // a green 20 yds square, its middle 100 yds north
  const sq = [[-10, 90], [10, 90], [10, 110], [-10, 110]], mid = { x: 0, z: 100 };
  eq(B.greenYds(sq, mid, { x: 0, z: 0 }), { front: 90, middle: 100, back: 110 }, 'front, middle and back along the line to the middle of the green');
  const diag = B.greenYds(sq, mid, { x: -100, z: 0 });
  ok(near(diag.front, Math.hypot(100, 100) - Math.hypot(10, 10), 1e-9) && near(diag.back, Math.hypot(100, 100) + Math.hypot(10, 10), 1e-9), 'from off to the side, it crosses the green corner to corner');
  eq([B.greenYds(sq, mid, { x: 3, z: 104 }), B.greenYds(null, mid, { x: 0, z: 0 })], [null, null], 'on the green (or with no green to measure) there are none');
  // the real courses: their maps say where they are, and the 1st green from the White tee is about its yardage
  const CO = require('../js/courses.js'), GG = require('../js/game.js');
  CO.list.forEach((c) => ok(c.map && c.map.origin && Math.abs(c.map.origin.lat) > 30 && Math.abs(c.map.origin.lon) > 100, c.name + ': the map keeps its origin, for GPS'));
  const HP = CO.get('harding-park'), H1 = GG.buildHole(HP, 1, 'white'), y1 = B.greenYds(H1.green.poly, { x: H1.green.x, z: H1.green.z }, H1.start);
  ok(y1.front < y1.middle && y1.middle < y1.back && near(y1.middle, 375, 12) && y1.back - y1.front > 15 && y1.back - y1.front < 50,
    `Harding Park’s 1st from the White tee (375 yds): ${Math.round(y1.front)}, ${Math.round(y1.middle)} and ${Math.round(y1.back)} to the front, middle and back`);
  // how far each club went: only shots measured with GPS, not a topped one, nor a drive with a penalty
  const card = (n, par, tee, sec) => Object.assign({ n, par, putts: 2 }, tee ? { tee } : {}, sec ? { sec } : {});
  const rounds = [{ id: 'r1', course: 'harding-park', cards: [
    card(1, 4, { club: 'Driver', yds: 231, gps: 1, to: 'fairway' }), card(2, 4, { club: 'Driver', yds: 245, gps: 1, to: 'right' }),
    card(3, 4, { club: 'Driver', yds: 280, to: 'fairway' }), card(4, 5, { club: '3w', yds: 205, gps: 1, to: 'left' }, { club: '5hy', yds: 172, gps: 1, to: 'fairway' }),
    card(5, 4, { club: 'Driver', yds: 60, gps: 1, to: 'short' }), Object.assign(card(6, 4, { club: 'Driver', yds: 200, gps: 1, to: 'left', pen: 'water' }), { pen: 1 }),
    card(7, 5, { club: 'Driver', yds: 238, gps: 1, to: 'fairway' }, { go: true, yds: 220, gps: 1 }), card(8, 3, { club: '7i', yds: 150, gps: 1 })] }];
  const cy = B.clubYds(rounds);
  eq(cy.map((x) => [x.club, x.n, Math.round(x.avg * 10) / 10, x.best]), [['Driver', 3, 238, 245], ['3w', 1, 205, 205], ['5hy', 1, 172, 172]],
    'how far each club went on the course: the drives and lay-ups measured with GPS, longest first; not one tapped on the drawing, a topped one, one in the water or a par 3’s');
  eq(B.clubYds([]), [], 'and nothing when nothing’s measured');
  // the page keeps no position: the fix and the mark live in memory, and only yards are saved
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const gps = app.slice(app.indexOf('// ----- GPS on the hole page'), app.indexOf('// ----- How far each club goes on the course'));
  ok(gps.length > 1000 && !/saveJSON|localStorage|sessionStorage|bkStore/.test(gps), 'the GPS part of the page never stores the phone’s position');
  ok(/BK\.setSec\(c, \{ yds: d, gps: 1 \}\); else c\.tee = Object\.assign\(\{\}, c\.tee, \{ yds: d, gps: 1 \}, tc \? \{ club: tc\.c \} : \{\}\);/.test(app), 'a shot measured with GPS saves its yards (and a drive its club), never where he was');
  ok(/c\.tee && c\.tee\.gps \? undefined : yds/.test(app), 'a tap on the fairway drawing keeps a drive’s GPS yards');
}

section('Rounds: review fixes (the index’s caps, paired nines, saved rounds, GPS)');
{
  const B = require('../js/book.js');
  const spread = (over, n) => Array.from({ length: n }, (x, i) => 4 + Math.min(2, Math.floor(over / n) + (i < over % n ? 1 : 0)));
  const day = (d) => new Date(Date.UTC(2025, 0, 1) + d * 864e5).toISOString().slice(0, 10);
  let k = 0;
  const round = (scores, o) => Object.assign({ v: 2, id: 'rv-' + String(++k).padStart(3, '0'), date: day(k), name: 'Test', rating: 72, slope: 113, done: true,
    cards: scores.map((sc, i) => ({ n: i + 1, par: 4, putts: 2, score: sc })) }, o || {});
  // the low index counts the one he carried into the year: 20 rounds at 10, 20 at 20 (held to
  // 15.0 by the hard cap), a break of more than a year, then a round at 20
  const tens = Array.from({ length: 20 }, (x, i) => round(spread(10, 18), { date: day(i) }));
  const twenties = Array.from({ length: 20 }, (x, i) => round(spread(20, 18), { date: day(20 + i) }));
  let H = B.handicap(tens.concat(twenties));
  eq([H.index, H.cap], [13, { kind: 'hard', low: 8, raw: 20 }], 'a climb to 20.0 within a year is held to 5 above his lowest (8.0, after his first 3 rounds) by the hard cap, and says so');
  H = B.handicap(tens.concat(twenties, [round(spread(20, 18), { date: day(440) })]));
  eq([H.index, H.cap], [18, { kind: 'soft', low: 13, raw: 20 }], 'after a break of more than a year, the 13.0 he carried in is still his lowest of the year before: the soft cap holds 20.0 to 18.0 (not 20.0)');
  eq(B.handicap(tens).cap, null, 'no cap, nothing said');
  // a nine waiting for its pair is capped with the index of its own day: before he had one, par + 5
  const first = round([10, 4, 4, 4, 4, 4, 4, 4, 4], { date: day(1) });
  const three = [20, 24, 22].map((o, i) => round(spread(o, 18), { date: day(2 + i) }));
  H = B.handicap([first].concat(three, [round(spread(9, 9), { date: day(5) })]));
  const pair = H.scores.find((x) => x.ids.length === 2);
  eq([pair.parts[0].ch, pair.parts[1].ch, pair.capped.map((q) => [q.n, q.max])], [null, 9, [[1, 9]]], 'the first nine, played before he had an index, counts its 10 as 9 (par + 5), not 7');
  // a saved round keeps every field but the page's own state
  eq(B.cleanRound({ v: 2, id: 'r', date: '2026-12-01', cards: [], idx: 3, done: true, reopened: true, wx: { wind: 'strong', rain: null }, note: 'windy', _tmp: 1 }),
    { v: 2, id: 'r', date: '2026-12-01', cards: [], wx: { wind: 'strong' }, note: 'windy' }, 'a field added later survives a save (not just the ones listed)');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/if \(ui\.book\.setup\) \{ bkGpsStop\(\);/.test(app) && /if \(r\) \{ ui\.book\.as = null; bkGpsStop\(\); el\.innerHTML = bkSummaryHtml\(r\)/.test(app) && /if \(F\) \{ bkGpsStop\(\); el\.innerHTML = bkFamHtml\(F/.test(app), 'GPS stops on the setup and on a round’s card (his or everyone’s), not just off the tab');
  ok(/function bkGpsFresh\(\) \{ const f = bkG\.fix; return f && Date\.now\(\) - f\.at <= BK_GPS_STALE \? f : null; \}/.test(app)
    && (app.match(/bkGpsFresh\(\)/g) || []).length >= 5 && !/BK_GPS_ROUGH/.test(app), 'the yards, a mark and a measured shot use only a fresh fix (under 10 s old)');
  ok(/'bk-gps-save'\(b\) \{[\s\S]{0,300}if \(!f \|\| f\.acc > BK_GPS_GOOD\)/.test(app), 'a measured shot needs a close fix, as a mark does');
  ok(/if \(e && e\.code === 1\) \{ bkG\.denied = true;/.test(app) && /bkG\.watch != null \|\| !bkGpsOk\(\) \|\| bkG\.denied/.test(app) && /'bk-gps-retry'\(\)/.test(app), 'location turned off: GPS waits for Try again instead of asking on every tap');
  ok(/bkG\.failed = r\.course; bkMapIn\(\);/.test(app) && /addEventListener\('online', \(\) => \{ if \(bkG\.failed\) \{ bkG\.failed = null; bkMapIn\(\);/.test(app), 'a map that didn’t load says so, and is tried again back online');
  ok(/tc \? \{ club: tc\.c \} : \{\}/.test(app) && /Save as the drive\$\{tc \? ` \(\$\{tc\.c\}\)` : ''\}/.test(app), 'a measured drive is saved with the club named on its button, so it shows in Your clubs on the course');
  ok(/Math\.min\(C\.isNum\(t\.yds\) \? t\.yds : 230, F\.yds\)/.test(app), 'a drive past the drawing’s 320 yds sits at its top');
  ok(/p\.chart \? '<span class="bk-cy-c">chart<\/span>' : ''/.test(app), 'Range says when the number is the yardage chart’s');
  ok(/held to \$\{bkIdx\(H\.index\)\} by the \$\{H\.cap\.kind\} cap/.test(app), 'a capped index says what it would have been and why');
}

// ----- The courses with only a scorecard, for the stat book -----
{
  section('Rounds: Sharp Park, Lincoln Park, Poplar Creek and Crystal Springs, from their scorecards');
  const GC = require('../js/courses.js'), sum = (xs) => xs.reduce((a, v) => a + v, 0);
  // what each card says its nines and its total are, for every set of tees, and its par
  const SAYS = {
    'sharp-park': [72, { Blue: [3083, 3307, 6390], White: [2955, 3170, 6125], Red: [2743, 2900, 5643], Gold: [2484, 2603, 5087] }],
    'lincoln-park': [68, { Blue: [2507, 2639, 5146], White: [2390, 2558, 4948], Red: [2279, 2453, 4732] }],
    'poplar-creek': [70, { Black: [2988, 3081, 6069], Gold: [2749, 2825, 5574], Silver: [2577, 2579, 5156], Yellow: [2348, 2345, 4693] }],
    'crystal-springs': [72, { Blue: [3396, 3154, 6550], White: [3203, 2980, 6183], Gold: [2948, 2718, 5666], Red: [2802, 2494, 5296] }]
  };
  Object.keys(SAYS).map((id) => GC.card(id)).forEach((c) => {
    const [par, tees] = SAYS[c.id], out = {};
    c.tees.forEach((t) => { const y = c.holes.map((h) => h.yds[t.id]); out[t.name] = [sum(y.slice(0, 9)), sum(y.slice(9)), t.yds]; });
    eq([GC.par(c), out], [par, tees], `${c.name}: par ${par}, and every set of tees adds up to the card’s nines and total`);
    eq([c.holes.map((h) => h.n), c.holes.map((h) => h.hcp).sort((a, b) => a - b), c.holes.every((h) => h.par >= 3 && h.par <= 5)], [Array.from({ length: 18 }, (x, i) => i + 1), Array.from({ length: 18 }, (x, i) => i + 1), true],
      `${c.name}: holes 1 to 18, a handicap row that uses 1 to 18 once each, and pars of 3 to 5`);
    ok(c.holes.every((h) => c.tees.every((t) => h.yds[t.id] >= 70 && h.yds[t.id] <= 600)) && c.tees.every((t, i) => !i || t.yds < c.tees[i - 1].yds), `${c.name}: every hole 70 to 600 yds, the longest tees first`);
    ok(c.by && c.place && c.sources.length >= 2 && c.sources.every((x) => x.title && /^https:\/\//.test(x.url)), `${c.name}: says whose card it is, and lists its sources`);
    eq(c.tees.filter((t) => t.rating != null || t.slope != null || t.nines).length, 0, `${c.name}: no course rating or slope (those come only from the USGA’s database)`);
  });
  eq([GC.list.length, GC.cards, GC.card('sharp-park') === GC.get('sharp-park'), GC.card('nowhere')], [6, [], true, null],
    'all four are on the map now, so none is left with only a card');

  // a round there starts with the card's numbers, and with what he changed on his last one
  const SP = GC.card('sharp-park');
  const start = (tee, rounds, want) => B.courseHoles(SP, tee, rounds, want);
  eq([start('white', []).map((h) => h.yds), start('white', [], (n) => n >= 17)], [SP.holes.map((h) => h.yds.white), [{ n: 17, par: 4, yds: 319, hcp: 15 }, { n: 18, par: 5, yds: 483, hcp: 13 }]], 'a first round: the card’s numbers, on the holes he’s playing');
  const mk = (date, tee, change) => { const r = B.newRound({ date, seq: 1, salt: 'aaaa', course: 'sharp-park', name: 'Sharp Park', tee, holes: start(tee, []) }); change && change((n) => r.cards[n - 1]); return r; };
  const def = (n, tee) => { const h = SP.holes[n - 1]; return { par: h.par, yds: h.yds[tee], hcp: h.hcp }; };
  const w1 = mk('2026-12-01', 'white', (c) => { c(1).yds = 345; B.fixHole(c(1), def(1, 'white')); B.setPar(c(9), 4); c(9).hcp = 12; B.fixHole(c(9), def(9, 'white')); });
  eq([w1.cards[0].fix, w1.cards[8].fix, 'fix' in w1.cards[1]], [['yds'], ['par', 'hcp'], false], 'a hole remembers which of its numbers he changed');
  const w2 = start('white', [w1]), b2 = start('blue', [w1]);
  eq([w2[0], w2[8], w2[1]], [{ n: 1, par: 4, yds: 345, hcp: 6, fix: ['yds'] }, { n: 9, par: 4, yds: 455, hcp: 12, fix: ['par', 'hcp'] }, { n: 2, par: 4, yds: 319, hcp: 16 }], 'his next round from the same tees starts with them');
  eq([b2[0], b2[8]], [{ n: 1, par: 4, yds: 362, hcp: 6 }, { n: 9, par: 4, yds: 471, hcp: 12, fix: ['par', 'hcp'] }], 'from other tees, his par and handicap but the card’s yardage');
  const nr = B.newRound({ date: '2026-12-08', course: 'sharp-park', name: 'Sharp Park', tee: 'white', holes: w2 });
  nr.cards[0].yds = 353; B.fixHole(nr.cards[0], def(1, 'white'));
  eq([nr.cards[8].fix, 'fix' in nr.cards[0], start('white', [w1, nr])[0]], [['par', 'hcp'], false, { n: 1, par: 4, yds: 353, hcp: 6 }], 'the new round keeps them; changed back to the card’s, it follows the card again');
  const w = [], bad = Object.assign({}, nr, { cards: [Object.assign({}, nr.cards[0], { fix: ['length'] })] });
  eq([B.check(nr, w), w, B.check(bad).length, B.cleanRound(nr).cards[8].fix], [[], [], 1, ['par', 'hcp']], 'the data file keeps them, and the check knows them');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/COURSES\.list\.concat\(COURSES\.cards\)/.test(app) && /holes: course \? BK\.courseHoles\(course, tee, past, want\) : typed/.test(app) && (app.match(/'bk-(?:par|hyds|hhcp)'\([a-z]+\) \{[^\n]*bkHoleFact\(/g) || []).length === 3 && /function bkHoleFact\([\s\S]{0,400}bkFixed\(c, x\.r\)/.test(app),
    'the setup lists both kinds of course, and a change to a hole’s par, yardage or handicap is remembered');
  ok(/\$\{course && !course\.by \? '' : bkSetParHtml\(c, bkCourse\(r\.course\)\)\}/.test(app) && /\$\{listed && !listed\.by \? '' : bkSetParHtml\(c, listed, true\)\}/.test(app),
    'a hole can be changed to what his own card says wherever nobody has checked the card yet, map or no map');
}

// ----- One phone keeping everyone's cards -----
section('Rounds: a score said outright (one phone keeping everyone’s cards)');
{
  const P = B.holeParts, card = (o) => hole(Object.assign({ yds: 380 }, o));
  const said = (c, score, putts) => [B.setScore(c, score), putts === undefined ? null : B.setPutts(c, putts)];
  const tot = (c) => { const p = P(c); return [p.score, p.parts.tee, p.parts.approach, p.parts.short, p.parts.putting, p.unsaid]; };

  // two taps: the score, then the putts
  const c = card();
  eq([said(c, 6), B.scoreOf(c), P(c).done], [[true, null], 6, false], 'a score without its putts isn’t a finished hole');
  B.setPutts(c, 2);
  eq([P(c).done, tot(c), P(c).bare, P(c).gir], [true, [6, 0, 0, 0, 0, 2], true, false], 'a 6 with two putts: two strokes to the green nobody marked, put down to no part of the game');
  B.setPutts(c, 3);
  eq(tot(c), [6, 0, 0, 0, 1, 1], 'three putts: the score stays, one of the strokes over par was the putter');
  B.setPutts(c, 3);
  eq([c.putts, B.scoreOf(c), P(c).done], [null, 6, false], 'the same putts again come off, and the score waits for them');
  eq([P(card({ par: 4, score: 4, putts: 2 })).gir, P(card({ par: 4, score: 5, putts: 2 })).gir, P(card({ par: 4, score: 5, putts: 3 })).gir, P(card({ par: 5, score: 4, putts: 1 })).gir], [true, false, true, true], 'greens in regulation come from the score and the putts');

  // marking the shots after: each one explains a stroke, and the score stays what he said
  const m = card(); said(m, 6, 2);
  m.tee = { to: 'left' };
  eq(tot(m), [6, 0, 0, 0, 0, 2], 'a drive in the rough costs nothing by itself: still two not marked');
  B.setGreen(m, 'short', 0, -1.4); B.settle(m);
  eq([m.chips, tot(m)], [1, [6, 0, 1, 0, 0, 1]], 'a missed green and its chip explain one');
  m.chips = 2; m.set = { chips: 1 }; B.settle(m);
  eq([tot(m), m.score], [[6, 0, 1, 1, 0, 0], 6], 'a second chip explains the other');
  m.chips = 3; B.settle(m);
  eq([tot(m), m.score], [[7, 0, 1, 2, 0, 0], null], 'a third is one more than he said: his marks are right, and it’s a 7');

  // + and − on his own page
  const s = card(); said(s, 6, 2);
  B.stepScore(s, -1);
  eq([tot(s), s.score, s.extra | 0], [[5, 0, 0, 0, 0, 1], 5, 0], '− takes a stroke nobody marked first');
  B.stepScore(s, 1); B.settle(s);
  eq([B.scoreOf(s), s.extra, B.unsaid(s)], [6, 1, 1], '+ is a full shot he adds');
  B.stepScore(s, -1); B.stepScore(s, -1); B.stepScore(s, -1); B.settle(s);
  eq([B.scoreOf(s), s.extra], [3, -1], 'and down to a green reached in one');
  B.stepScore(s, -1); B.settle(s);
  eq(B.scoreOf(s), 3, 'but no further');

  // a score with no room for the marks
  const o = card({ tee: { to: 'right', pen: 'ob', re: 1 }, pen: 1, extra: 1 });
  eq([B.leastScore(o), B.setScore(o, 2), B.scoreOf(o), B.setScore(o, 3), o.score], [3, false, null, true, 3], 'out of bounds and played again is three strokes at least, so it can’t be a 2');
  const k = card({ chips: 2, set: { chips: 1 } });
  eq([B.setScore(k, 2), B.setScore(k, 3), B.setPutts(k, 1), B.setPutts(k, 0)], [false, true, false, true], 'his two chips leave a 3 no room for a putt');
  const f = card(); B.setGreen(f, 'left', -1.4, 0);
  eq([f.chips, B.setScore(f, 4), B.setPutts(f, 2), f.chips, tot(f)], [1, true, true, 0, [4, 0, 0, 0, 0, 0]], 'a missed green, a 4 and two putts: putted from the fringe, so the chip the page added goes');
  const f2 = card(); said(f2, 4, 2); B.setGreen(f2, 'left', -1.4, 0); B.settle(f2);
  eq([f2.chips, f2.score, B.scoreOf(f2)], [0, 4, 4], 'the same the other way round: the score has no room for a chip');

  // a par 5 in two
  const five = card({ par: 5 }); said(five, 5, 3);
  eq([five.extra, tot(five)], [-1, [5, 0, 0, 0, 1, -1]], 'a par 5 in 5 with three putts was reached in two: one back before the green, one lost on it');
  B.setPutts(five, 2);
  eq([five.extra | 0, tot(five)], [0, [5, 0, 0, 0, 0, 0]], 'and with two putts, in three');
  // taking it back
  const x = card({ tee: { to: 'left', yds: 210 }, note: 'into the wind' }); said(x, 7, 2); B.stepScore(x, 1); B.clearScore(x);
  eq([B.scoreOf(x), x.putts, x.extra | 0, x.tee, x.note], [null, null, 0, { to: 'left', yds: 210 }, 'into the wind'], 'the score comes off with its putts; the drive and the note stay');
  // a hole-out, and more putts than it leaves room for
  const h = card(); said(h, 3, 0);
  eq([P(h).done, tot(h)], [true, [3, 0, 0, 0, 0, -1]], 'a 3 with no putts');
  eq([B.setScore(h, 5), B.setPutts(h, 4), B.setPutts(h, 5), B.setScore(h, 3), h.putts, h.first], [true, true, false, true, null, null], 'a lower score than the putts leave room for asks for them again');
  // changing the par keeps the score he said
  const pr = card(); said(pr, 5, 2); B.setPar(pr, 5);
  eq([B.scoreOf(pr), tot(pr)], [5, [5, 0, 0, 0, 0, 0]], 'par 4 to par 5: still a 5');
  const pr2 = card(); said(pr2, 4, 2); B.setPar(pr2, 5); B.settle(pr2);
  eq([B.scoreOf(pr2), P(pr2).over], [4, -1], 'and a 4 is a birdie');

  // the approach's yardage can't be known with strokes nobody marked
  const y = card({ yds: 400, tee: { to: 'fairway', yds: 230 } });
  eq([B.appYds(y), (said(y, 6, 2), B.appYds(y)), (B.setScore(y, 4), B.appYds(y))], [170, null, 170], 'the approach’s yardage is blank while strokes are unexplained');
}

// Whatever is tapped, in any order: the parts and the strokes nobody marked add up to the score.
{
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  const sides = Object.keys(B.SIDE_AT);
  let holes = 0, wrong = [], lost = 0;
  for (let t = 0; t < 4000; t++) {
    const c = hole({ par: 3 + rand(3), yds: 400 }), log = [];
    for (let i = 0; i < 12; i++) {
      const before = B.scoreOf(c), had = typeof c.score === 'number', a = rand(11), v = rand(9);
      if (a === 0) { const ok1 = B.setScore(c, v + 1); if (ok1 && B.scoreOf(c) !== v + 1) wrong.push([log, 'setScore']); }
      else if (a === 1) { const sc = B.scoreOf(c); if (B.setPutts(c, v % 5) && B.scoreOf(c) !== sc) wrong.push([log, 'setPutts']); }
      else if (a === 2) B.clearScore(c);
      else {
        if (a === 3) B.stepScore(c, rand(2) ? 1 : -1);
        else if (a === 4) B.setGreen(c, rand(3) ? sides[rand(sides.length)] : 'green', 0.5, 0.5);
        else if (a === 5 && c.par > 3) B.setTeePen(c, ['water', 'ob', 'lost'][rand(3)]);
        else if (a === 6) { c.chips = rand(4); c.set = Object.assign({}, c.set, { chips: 1 }); }
        else if (a === 7) { c.sand = rand(3); c.set = Object.assign({}, c.set, { sand: 1 }); }
        else if (a === 8) c.pen = Math.max(B.teePen(c), rand(4));
        else if (a === 9 && c.par === 5) B.setSec(c, { go: rand(2) === 0 });
        else if (a === 10) c.putts = rand(5);
        B.settle(c);
        // his own page: a score he said never drops by itself, but − takes a stroke off
        if (a !== 3 && had && c.putts != null && before != null && B.scoreOf(c) < before) lost++;
      }
      log.push([a, v]);
      const p = B.holeParts(c);
      if (!p.done) continue;
      holes++;
      const sum = p.parts.tee + p.parts.approach + p.parts.short + p.parts.putting + p.unsaid;
      if (sum !== p.score - c.par || p.unsaid !== Math.round(p.unsaid) || (!p.bare && p.unsaid < 0) || c.chips < 0 || c.sand < 0 || (c.extra | 0) < 3 - c.par || p.score < 1) wrong.push([c, p, log]);
    }
  }
  eq([holes > 10000, wrong.slice(0, 2), lost], [true, [], 0], `${holes} holes marked at random: every stroke is accounted for once, and no score he said drops by itself`);
}

section('Rounds: everyone’s cards for one round');
{
  const g = B.newGroup('2026-12-27', 'ab12'), GC = require('../js/courses.js'), SP = GC.card('sharp-park');
  eq([g, B.okGroup(g), B.okGroup(B.newGroup('2026-12-27')), B.okGroup('g-1'), B.okGroup(null)], ['g-20261227-ab12', true, true, false, false], 'a round played together has an id of its own');
  const mk = (tee, scores, o) => { const r = B.newRound(Object.assign({ date: '2026-12-27', course: 'sharp-park', name: 'Sharp Park', tee, teeName: tee, group: g, holes: B.courseHoles(SP, tee, [], (n) => n <= 9) }, o)); scores.forEach(([sc, p], i) => { if (sc) { B.setScore(r.cards[i], sc); if (p != null) B.setPutts(r.cards[i], p); } }); return r; };
  const gus = mk('white', [[5, 2], [4, 2], [6, 3]]), leo = mk('red', [[4, 1], [7, 2], [5, null]]), gone = mk('white', [], { group: 'g-20261226-zzzz' });
  const F = B.together(g, [{ id: 'gus', name: 'Gus', rounds: [gone, gus] }, { id: 'nate', name: 'Nate', rounds: [gone] }, { id: 'leo', name: 'Leo', rounds: [leo] }]);
  eq([F.name, F.date, F.holes.length, F.holes[0], F.cards.map((x) => [x.name, x.holes, x.score, x.over, x.putts, x.scores])],
    ['Sharp Park', '2026-12-27', 9, { n: 1, par: SP.holes[0].par, hcp: SP.holes[0].hcp }, [['Gus', 3, 15, 15 - SP.holes.slice(0, 3).reduce((t, h) => t + h.par, 0), 7, { 1: 5, 2: 4, 3: 6 }], ['Leo', 2, 11, 11 - SP.holes.slice(0, 2).reduce((t, h) => t + h.par, 0), 3, { 1: 4, 2: 7 }]]],
    'side by side: only who played, only the holes finished (a score still waiting for its putts isn’t)');
  eq([B.together(g, []), B.together('nope', [{ id: 'gus', rounds: [gus] }]), B.together(g, [{ id: 'gus', name: 'Gus', rounds: [gone] }])], [null, null, null], 'and nothing when nobody has a card in it');
  // it's saved with each round, and a phone reads it back
  const file = B.applyRounds({ sessions: [] }, [gus], []), back = B.mergeRounds({ rounds: [], pending: {}, gone: [] }, file.stat_book_rounds, []);
  eq([file.stat_book_rounds[0].group, back.rounds[0].group, B.check(file.stat_book_rounds[0]), B.together(g, [{ id: 'gus', name: 'Gus', rounds: back.rounds }]).cards[0].score], [g, g, [], 15], 'the group goes up with each card, and another phone puts them side by side');
  const w = [];
  eq([B.check(Object.assign({}, gus, { group: 'x' })).length, B.check(leo, w), w.length], [1, [], 1], 'the check knows a bad one, and mentions a score with no putts');
  // other tees, once it's going
  leo.cards[1].yds = 300; B.fixHole(leo.cards[1], { par: SP.holes[1].par, yds: SP.holes[1].yds.red, hcp: SP.holes[1].hcp });
  B.setTees(leo, SP, 'gold');
  eq([leo.tee, leo.teeName, leo.cards.map((c) => c.yds), B.scoreOf(leo.cards[0])], ['gold', 'Gold', SP.holes.slice(0, 9).map((h, i) => (i === 1 ? 300 : h.yds.gold)), 4], 'moved to other tees: their yardages (but the one he changed himself stays), and the scores as they were');
  eq(B.setTees(leo, SP, 'plaid').tee, 'gold', 'and only to tees the course has');
}

// It goes to their own page (js/group.js's roundText), which reads it as if anybody had written it.
section('Rounds: a card one phone kept for somebody else');
{
  const GC = require('../js/courses.js'), at = (id) => GC.card(id), SP = at('sharp-park'), g = B.newGroup('2026-12-27', 'ab12'), copy = (x) => JSON.parse(JSON.stringify(x));
  const start = (o) => B.newRound(Object.assign({ date: '2026-12-27', course: 'sharp-park', name: 'Sharp Park', tee: 'white', teeName: 'White', group: g, salt: 'cd34', rating: 70.1, slope: 120, holes: B.courseHoles(SP, 'white', [], (n) => n <= 9) }, o));
  const of = (x) => B.cardOf(B.cleanRound(x), at), sent = (x) => B.cardOf(copy(of(x)), at);
  // a card with a bit of everything on it
  const r = start(), by = (par) => r.cards.find((c) => c.par === par && c.putts == null);
  Object.assign(by(4), { tee: { to: 'right', x: 0.82, yds: 214, gps: 1, club: 'Driver' }, app: { to: 'short', x: 0.12, y: -1.4, yds: 146, club: '8i', sand: true }, sand: 1, set: { sand: 1 }, chips: 1, putts: 1, first: 5.5 });
  Object.assign(by(3), { app: { to: 'green', x: -0.31, y: 0.2, club: '56°' }, putts: 2, first: 22 });
  Object.assign(by(5), { tee: { to: 'left', pen: 'ob', re: 1, club: '3w' }, pen: 1, extra: 1, sec: { to: 'fairway', yds: 188, club: '5hy' }, app: { to: 'green' }, putts: 3 });
  { const c = by(4); B.setScore(c, 6); B.setPutts(c, 2); }
  { const c = by(4); c.yds = 301; B.fixHole(c, { par: c.par, yds: SP.holes[c.n - 1].yds.white, hcp: c.hcp }); B.setScore(c, 5); B.setPutts(c, 2); }
  Object.assign(r, { done: true, idx: 6, updated: '2026-12-27T23:41:07.123Z' });
  r.cards[0].note = 'He said it’s his back';
  const out = of(r), had = B.stats([r]), got = B.stats([out]), tidy = (v) => JSON.stringify(v, v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort() : null);
  const plain = B.cleanRound(r); plain.cards.forEach((c) => { delete c.note; });
  eq(copy(out), copy(Object.assign({}, plain, { cards: out.cards })), 'everything a round has goes with it: the day, the course, the tees, their rating, whose round it was');
  eq(out.cards.map((c, i) => Object.keys(plain.cards[i]).filter((k) => tidy(c[k]) !== tidy(plain.cards[i][k]))), Array(9).fill([]), 'and every hole, number for number');
  eq([got.score, got.putts, got.greens.hit, got.parts, got.unsaid], [had.score, had.putts, had.greens.hit, had.parts, had.unsaid], 'so it says the same on their page');
  ok(!/back|note|idx|done/.test(JSON.stringify(out)), 'but not the notes typed here, or where he’d got to');
  eq(JSON.stringify(sent(r)), JSON.stringify(out), 'read back, it’s the same card');
  ok(JSON.stringify(out).length < 1500, 'a nine is small', JSON.stringify(out).length);
  eq([B.check(sent(r)), B.okRound(sent(r))], [[], true], 'and it’s a round the page can keep');

  // what can't be a card
  const bad = (f) => { const x = copy(out); f(x); return B.cardOf(x, at); };
  const no = { 'no id': (x) => { delete x.id; }, 'an id with a tag in it': (x) => { x.id = 'r-20261227-1-<b>'; }, 'a day that isn’t one': (x) => { x.date = '2026-02-30'; }, 'no holes': (x) => { x.cards = []; }, 'holes that aren’t a list': (x) => { x.cards = { 0: x.cards[0] }; },
    'nineteen holes': (x) => { x.cards = Array.from({ length: 19 }, (_, i) => ({ n: i + 1, par: 4, putts: 2 })); }, 'a hole twice': (x) => { x.cards[1].n = 1; }, 'holes out of order': (x) => { x.cards.reverse(); }, 'a par 2': (x) => { x.cards[0].par = 2; }, 'a hole that’s nothing': (x) => { x.cards[2] = null; },
    'twelve putts': (x) => { x.cards[0].putts = 12; }, 'half a chip': (x) => { x.cards[0].chips = 0.5; }, 'putts in words': (x) => { x.cards[0].putts = '2'; }, 'a 25': (x) => { x.cards[3].score = 25; }, 'a score below its putts': (x) => { x.cards[0].score = 1; }, 'minus four full shots': (x) => { x.cards[0].extra = -4; },
    'no hole finished': (x) => { x.cards.forEach((c) => { delete c.putts; }); } };
  eq(Object.keys(no).filter((k) => bad(no[k])), [], 'a card that can’t be isn’t read at all: a wrong score is worse than none');
  eq([null, 5, 'x', [], {}, { cards: 'x' }, { id: out.id, date: out.date }].map((x) => B.cardOf(x, at)), Array(7).fill(null), 'and neither is anything else');
  // what's left out of one
  const odd = bad((x) => { Object.assign(x, { extra: '<img>', rating: 12, note: 'hello', group: 'me', updated: 'soon' }); Object.assign(x.cards[0], { name: 'x', tee: { to: 'moon', x: 40, yds: 9000, club: '<b>', gps: 'yes' }, app: { to: 'short', y: 'far', yds: -5, why: 1 }, first: 999, yds: 5000, hcp: 40, fix: ['par', 'x'] }); });
  eq([Object.keys(odd), odd.cards[0]], [['v', 'id', 'date', 'course', 'name', 'tee', 'teeName', 'cards'], { n: 1, par: out.cards[0].par, fix: ['par'], putts: out.cards[0].putts, ...(out.cards[0].chips != null ? { chips: out.cards[0].chips } : {}), ...(out.cards[0].sand != null ? { sand: out.cards[0].sand } : {}), ...(out.cards[0].pen != null ? { pen: out.cards[0].pen } : {}), ...(out.cards[0].extra != null ? { extra: out.cards[0].extra } : {}), ...(out.cards[0].score != null ? { score: out.cards[0].score } : {}), ...(out.cards[0].set ? { set: out.cards[0].set } : {}), ...(out.cards[0].par >= 4 ? { tee: { gps: 1 } } : {}), app: { to: 'short' } }], 'details nobody makes, and anything it doesn’t know, are left out of it');
  // the course
  eq([bad((x) => { x.name = 'Pebble <b>Beach</b>'; x.teeName = 'Tips'; }).name, bad((x) => { x.teeName = 'Tips'; }).teeName], ['Sharp Park', 'White'], 'a course on the list goes by its own name, and so do its tees');
  const far = bad((x) => { x.course = 'corica-park'; x.name = '  Corica   Park ' + 'x'.repeat(90); x.tee = 'black'; x.teeName = 'Black'; });
  eq([far.course, far.name, far.name.length, far.tee, far.teeName], [undefined, 'Corica Park ' + 'x'.repeat(48), 60, undefined, 'Black'], 'one this page hasn’t got is a round there by name');

  // the same card, or not
  const same = (f) => { const x = copy(r); f(x); return B.sameCard(r, x, at); };
  eq([same(() => {}), same((x) => { x.updated = '2026-12-28T01:00:00Z'; x.idx = 2; x.cards[0].note = 'other'; x.rating = 71; delete x.done; }), same((x) => { x.cards[0].putts = 2; }), same((x) => { x.tee = 'red'; }), same((x) => { x.date = '2026-12-26'; }), B.sameCard(r, null, at), B.sameCard(null, null, at)],
    [true, true, false, false, false, false, false], 'the same day, tees and holes are the same card, whenever each was changed and whatever’s noted on it');

  // nothing he can tap makes a card that's turned away, or that says something else when it gets there
  let seed = 11, tried = 0;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }, sides = Object.keys(B.SIDE_AT), wrong = [];
  for (let t = 0; t < 1500; t++) {
    const x = start({ holes: Array.from({ length: 3 }, (_, i) => ({ n: i + 1, par: 3 + rand(3), yds: 120 + rand(400), hcp: i + 1 })) });
    x.cards.forEach((c) => {
      for (let i = 0; i < 9; i++) {
        const a = rand(11), v = rand(9);
        if (a === 0) B.setScore(c, v + 1); else if (a === 1) B.setPutts(c, v % 5); else if (a === 2 && !rand(4)) B.clearScore(c); else if (a === 3 && c.putts != null) B.stepScore(c, rand(2) ? 1 : -1);   // (the page asks for the putts first)
        else if (a === 4) B.setGreen(c, rand(3) ? sides[rand(sides.length)] : 'green', (rand(400) - 200) / 100, (rand(400) - 200) / 100); else if (a === 5 && c.par > 3) B.setTeePen(c, ['water', 'ob', 'lost'][rand(3)]);
        else if (a === 6) { c.chips = rand(4); c.set = Object.assign({}, c.set, { chips: 1 }); } else if (a === 7) { c.sand = rand(3); c.set = Object.assign({}, c.set, { sand: 1 }); } else if (a === 8) c.pen = Math.max(B.teePen(c), rand(4)); else if (a === 9 && c.par === 5) B.setSec(c, { go: rand(2) === 0 }); else if (a === 10) c.putts = rand(5);
        B.settle(c);
      }
    });
    if (!x.cards.some((c) => B.holeParts(c).done)) continue;
    tried++;
    const y = sent(x), s = (q) => { const S2 = B.stats([q]); return JSON.stringify([S2.holes, S2.score, S2.over, S2.putts, S2.parts, S2.unsaid, S2.greens, S2.fairways, S2.misses]); };
    if (!y || s(y) !== s(x) || !B.sameCard(x, y, at)) wrong.push([copy(x.cards), y && copy(y.cards)]);
  }
  eq([tried > 1200, wrong.slice(0, 1)], [true, []], `${tried} cards marked at random: every one goes through, and says the same at the other end`);
}

section('Rounds: strokes nobody marked, in the stats');
{
  const bare = (list) => rnd(list.map(([par, s, p]) => { const c = hole({ par }); B.setScore(c, s); B.setPutts(c, p); return c; }));
  const S = B.stats([bare([[4, 6, 2], [4, 5, 3], [3, 4, 2], [5, 7, 2]])]);
  eq([S.over, S.parts, S.unsaid, S.bare], [6, { tee: 0, approach: 0, short: 0, putting: 1 }, 5, 4], 'only scores and putts: the putting is known, the rest is apart');
  eq((B.weakness(S) || {}).clear, false, 'so nothing “cost the most”: five strokes could be anyone’s');
  const P = B.stats([bare([[4, 6, 4], [4, 6, 4], [4, 6, 4], [4, 5, 3]])]);
  eq([P.parts.putting, P.unsaid, B.weakness(P).key, B.weakness(P).clear], [7, 0, 'putting', true], 'three- and four-putts are the putter’s whatever else is marked');
  const mix = B.stats([rnd([hole({ tee: { to: 'left', pen: 'ob', re: 1 }, pen: 1, extra: 1, app: { to: 'green' }, putts: 2 }), hole({ tee: { to: 'left', pen: 'ob', re: 1 }, pen: 1, extra: 1, app: { to: 'green' }, putts: 2 })].concat(bare([[4, 5, 2]]).cards))]);
  eq([mix.parts.tee, mix.unsaid, B.weakness(mix).clear], [4, 1, true], 'four off the tee stand out even if the one nobody marked was an approach');
  const near = B.stats([rnd([hole({ tee: { to: 'left', pen: 'ob', re: 1 }, pen: 1, extra: 1, app: { to: 'green' }, putts: 2 })].concat(bare([[4, 6, 2]]).cards))]);
  eq([near.parts.tee, near.unsaid, B.weakness(near).clear], [2, 2, false], 'two off the tee don’t, with two more unexplained');
}

section('Rounds: how he’s been playing lately');
{
  const on = (date, n) => Object.assign(rnd(Array.from({ length: n }, () => hole({ putts: 2, app: { to: 'green' } }))), { id: 'r-' + date, date }), dates = (list) => B.lately(list).map((x) => x.date);
  const six = ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'].map((d) => on(d, 9));
  eq(dates([six[2], six[0], six[5], six[1], six[4], six[3]]), ['2026-10-01', '2026-09-01', '2026-08-01', '2026-07-01', '2026-06-01'], 'the last five, newest first');
  eq(dates(six.slice(0, 2).concat(on('2026-11-01', 3))), ['2026-06-01', '2026-05-01'], 'one he gave up after three holes doesn’t count while there are longer ones');
  eq([dates([on('2026-11-01', 3), on('2026-11-08', 4)]), dates([on('2026-11-08', 0)]), dates([]), dates(null)], [['2026-11-08'], [], [], []], 'with none that long, just the newest; with nothing on a card, nothing');
}

// How he compares: his numbers against golfers of a handicap.
section('how he compares');
{
  // the published averages, as they were published (README, "How you compare"): a changed one has to come with its source
  eq(B.PEERS, { greens: [59, 41, 32, 21, 14, 9], upDowns: [54, 47, 39, 34, 31, 25], putts: [29.9, 30.3, 31.2, 32.1, 33.4, 34.3], par3: [3.2, 3.4, 3.7, 3.9, 4, 4.2], par4: [4.2, 4.5, 4.8, 5.1, 5.4, 5.9], par5: [4.8, 5.3, 5.6, 6, 6.3, 7], doubles: [0.27, 1.44, 2.88, 4.68, 6.66, 9.18] }, 'the averages are the published ones');
  const doc = require('fs').readFileSync(require('path').join(__dirname, '../README.md'), 'utf8').split('### How you compare')[1].split('\n### ')[0], ROWS = { greens: 'Greens hit in regulation', upDowns: 'Up and down', putts: 'Putts a round', par3: 'Average score on a par 3', par4: 'On a par 4', par5: 'On a par 5', doubles: 'Doubles or worse' };
  Object.keys(ROWS).forEach((id) => { const line = doc.split('\n').find((x) => x.startsWith('| ' + ROWS[id])) || ''; eq(line.split('|').slice(2, 8).map(parseFloat), B.PEERS[id], `and so are the README's: ${id}`); });
  const way = (id) => (B.PEERS[id][5] > B.PEERS[id][0] ? 1 : -1);
  ok(Object.keys(B.PEERS).every((id) => B.PEERS[id].length === B.PEER_AT.length && B.PEERS[id].every((v, i, l) => !i || (v - l[i - 1]) * way(id) > 0)), 'each gets worse the higher the handicap, so a number has one handicap');
  eq([B.peerAvg('greens', 15), B.peerAvg('greens', 12.5), B.peerAvg('putts', 0), B.peerAvg('putts', 40)], [21, 26.5, 29.9, 34.3], 'between two it’s along a line, and past 25 it stays there');
  ok(Object.keys(B.PEERS).every((id) => [0, 3, 7.5, 12, 18, 24, 25].every((h) => Math.abs(B.peerLike(id, B.peerAvg(id, h)) - h) < 1e-9)), 'and back again: the handicap that averages a number');
  eq([B.peerLike('greens', 80), B.peerLike('greens', 2), B.peerLike('doubles', 0), B.peerLike('doubles', 12)], [0, 25, 0, 25], 'a number past the ends is the end’s');
  // a 15 handicap's averages come to what 15s shoot on a par 72, 18 or 19 over
  const shoots = (h) => 4 * B.peerAvg('par3', h) + 10 * B.peerAvg('par4', h) + 4 * B.peerAvg('par5', h) - 72;
  ok(shoots(15) > 18 && shoots(15) < 19 && B.PEER_AT.every((h) => shoots(h) >= h), `the scores add up to what each handicap shoots: ${B.PEER_AT.map((h) => shoots(h).toFixed(1))}`);

  // an up and down: in two from the first chip or bunker shot, whether or not it saved par
  const ud = (o) => B.holeParts(hole(Object.assign({ app: { to: 'short' } }, o))).upDown;
  eq([ud({ chips: 1, putts: 1 }), ud({ chips: 1, putts: 2 }), ud({ chips: 1, putts: 0 }), ud({ chips: 2, putts: 0 }), ud({ chips: 2, putts: 1 }), ud({ chips: 0, sand: 1, putts: 1 }), ud({ chips: 1, sand: 1, putts: 1 }), ud({ chips: 1, putts: 1, extra: 1 })], [true, false, true, true, false, true, false, true], 'up and downs');
  eq(B.holeParts(hole({ app: { to: 'green' }, chips: 0, putts: 2 })).upDown, null, 'with no chip there wasn’t one to make');

  // made-up golfers: one who does what h's average, hole after hole
  const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], of = (n, o) => Object.assign({ holes: 18 * n, rounds: n, putts: 0, byPar: {}, kinds: { double: 0, worse: 0 }, greens: { hit: 0, of: 18 * n }, upDowns: { made: 0, of: 0 }, fairways: { hit: 0, of: 0 } }, o);
  const like = (h, n, but) => { const a = Object.assign({ greens: h, upDowns: h, putts: h, par3: h, par4: h, par5: h, doubles: h }, but), k = Math.round(12 * n), d = Math.round(B.peerAvg('doubles', a.doubles) * n); return of(n, { putts: B.peerAvg('putts', a.putts) * n, greens: { hit: Math.round(B.peerAvg('greens', a.greens) * 0.18 * n), of: 18 * n }, upDowns: { made: Math.round(B.peerAvg('upDowns', a.upDowns) / 100 * k), of: k }, kinds: { double: d, worse: 0 }, byPar: { 3: { n: 4 * n, avg: B.peerAvg('par3', a.par3) }, 4: { n: 10 * n, avg: B.peerAvg('par4', a.par4) }, 5: { n: 4 * n, avg: B.peerAvg('par5', a.par5) } } }); };
  const is = (rows) => rows.map((x) => `${x.id} ${x.is}`).join();
  ok([2, 8, 14, 20, 24].every((h) => [3, 20].every((n) => B.against(like(h, n), h).every((x) => x.is === 'same' || (n === 3 && x.is === 'early')))), 'a golfer who does just what his handicap’s do is never ahead or behind: ' + [3, 20].map((n) => is(B.against(like(14, n), 14))).join(' · '));
  eq(B.against(like(14, 20, { greens: 24 }), 14).filter((x) => x.is !== 'same').map((x) => [x.id, x.is, Math.round(x.like)]), [['greens', 'worse', 24]], 'over 20 rounds a 14 who hits greens like a 24 is behind at that, and only that');
  eq(B.against(like(14, 20, { putts: 4 }), 14).filter((x) => x.is !== 'same').map((x) => [x.id, x.is]), [['putts', 'better']], 'and one who putts like a 4 is ahead at that');
  eq(B.against(like(14, 20), 5).map((x) => x.is), Array(7).fill('worse'), 'set against a 5 he’s behind at everything');
  eq(B.against(like(14, 20), 24).filter((x) => x.is !== 'better').map((x) => x.id), [], 'and ahead of a 24 at everything');
  ok([1, 2].every((n) => B.against(like(14, n, { greens: 25, putts: 0 }), 5).every((x) => x.is === 'early')) && B.against(like(14, 3, { greens: 25 }), 5).some((x) => x.is === 'worse'), 'nobody’s called ahead or behind before 54 holes, however far off he is');
  eq(B.against(of(3, { greens: { hit: 7, of: 54 }, putts: 95 }), 14).find((x) => x.id === 'greens').is, 'early', 'and 13% against 23% isn’t much the same, only not sure yet');
  const wide = (n) => B.against(like(14, n), 14).map((x) => x.hi - x.lo), w = [1, 3, 10, 20].map(wide);
  ok(w[0].every((x, i) => x >= w[1][i] && w[1][i] >= w[2][i] && w[2][i] >= w[3][i]), 'the more rounds, the less luck can move it');
  ok(B.against(like(14, 5), 14).every((x) => x.lo <= x.like && x.like <= x.hi && x.lo >= 0 && x.hi <= 25), 'and his own number is always inside where luck could put it');
  eq([B.against(like(14, 0.25), 14).length, B.against({ holes: 0 }, 14).length, B.against(of(1, { greens: { hit: 3, of: 18 }, putts: 33, upDowns: { made: 1, of: 2 }, byPar: { 4: { n: 17, avg: 5 }, 3: { n: 1, avg: 4 } } }), 14).map((x) => x.id).join()], [0, 0, 'greens,putts,par4,doubles'], 'nine holes before it says anything, three chips or bunker shots, and two holes of a par');

  // luck, played out: of the times it calls him ahead or behind, how often it’s the wrong way round
  let seed = 11; const rnd01 = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }, norm = () => Math.sqrt(-2 * Math.log(1 - rnd01())) * Math.cos(2 * Math.PI * rnd01());
  let said = 0, wrong = 0, held = 0, all = 0;
  for (let i = 0; i < 2400; i++) {
    const n = [1, 3, 5, 10, 20, 6, 4, 8][i % 8], h = 4 + 18 * rnd01(), real = Math.max(0, Math.min(25, h + 4 * norm())), g = B.peerAvg('greens', real) / 100, u = B.peerAvg('upDowns', real) / 100;
    const S = of(n, { putts: 32 * n }); for (let k = 0; k < 18 * n; k++) { const hit = rnd01() < g; S.greens.hit += hit; if (!hit) { S.upDowns.of++; S.upDowns.made += rnd01() < u; } }
    B.against(S, h).filter((x) => x.id === 'greens' || x.id === 'upDowns').forEach((x) => { all++; if (real >= x.lo - 0.01 && real <= x.hi + 0.01) held++; if (x.is === 'better' || x.is === 'worse') { said++; if ((x.is === 'better') !== (real < h)) wrong++; } });
  }
  ok(said > 200 && wrong / said < 0.05, `when it says he’s ahead or behind it’s right at least 19 times in 20: ${said} times, ${wrong} wrong`);
  ok(held / all > 0.93 && held / all < 0.985, `and the bar holds his real number about 19 times in 20: ${(100 * held / all).toFixed(1)}%`);

  // whose numbers to start from
  eq([B.peerOf(like(14, 3), 13.6), B.peerOf(like(14, 3), 31.2), B.peerOf(like(14, 3), -1.4)], [{ h: 14, own: true, over: false }, { h: 25, own: true, over: true }, { h: 0, own: true, over: false }], 'his own index, to a whole number, as far as the averages go');
  eq([5, 12, 21].map((h) => B.peerOf(like(h, 3), null)), [5, 12, 21].map((h) => ({ h, own: false, over: false })), 'with no index, whoever takes as many strokes on the same holes');
  eq(B.peerOf(of(2, { byPar: { 4: { n: 36, avg: 8 } } }), null), { h: 25, own: false, over: true }, 'as far as 25');
  eq([B.peerOf(of(0.25, { byPar: { 4: { n: 4, avg: 5 } } }), null), B.peerOf({ holes: 0, byPar: {} }, null)], [null, null], 'and nobody before nine holes');

  // from his own cards, and only the rounds his index goes by
  const card = (par, app, putts, chips) => ({ par, app: { to: app }, putts, chips: chips || 0, set: { chips: 1 } });
  const nine = [card(4, 'green', 2), card(4, 'short', 2, 1), card(3, 'green', 2), card(5, 'left', 1, 1), card(4, 'green', 3), card(4, 'right', 2, 2), card(3, 'short', 1, 1), card(4, 'green', 2), card(5, 'green', 2)];
  const S9 = B.stats([rnd(nine)]), rows9 = B.against(S9, 14);
  eq(rows9.map((x) => [x.id, x.k, x.n, Math.round(10 * x.you) / 10]), [['greens', 5, 9, 55.6], ['upDowns', 2, 4, 50], ['putts', null, 9, 34], ['par3', null, 2, 3], ['par4', null, 5, 4.8], ['par5', null, 2, 5], ['doubles', 1, 9, 2]], 'nine holes off a card');
  const many = Array.from({ length: 24 }, (q, i) => rnd(nine, { id: 'r-' + i, date: `2026-${String(1 + Math.floor(i / 2)).padStart(2, '0')}-${i % 2 ? '20' : '10'}` })).concat([rnd(nine.slice(0, 5), { id: 'short', date: '2026-12-25' })]);
  const last = B.peerRounds(many);
  ok(last.length === 20 && last[0].id === 'r-23' && last[19].id === 'r-4' && !last.some((x) => x.id === 'short'), 'his last 20 of nine holes or more, newest first');

  // every sentence there can be
  const SAID = [], say = (S, h) => { const rows = B.against(S, h); SAID.push(B.peerLead(rows, h, S), B.peerBrief(rows, h, S)); rows.forEach((x) => SAID.push(B.peerIs(x), B.peerNum(x.id, x.you))); return B.peerLead(rows, h, S); };
  eq(say(like(14, 20, { greens: 24, putts: 4 }), 14), 'Over your last 20 rounds you’re behind a 14 at hitting greens (10% to their 23%), and ahead at putting (30.2 a round to their 31.9).', 'behind at one thing, ahead at another');
  eq(say(like(8, 20, { par5: 22 }), 8), 'Over your last 20 rounds you’re behind an 8 on the par 5s (6.6 to their 5.5).', 'behind');
  eq(say(like(18, 20, { upDowns: 2 }), 18), 'Over your last 20 rounds you’re ahead of an 18 at getting up and down (51% to their 32%).', 'ahead');
  eq(say(like(14, 20), 14), 'Over your last 20 rounds you’ve played like a 14 all round: nothing’s clearly better or worse.', 'much the same');
  eq(say(like(14, 1), 14), 'After 54 holes it says where you’re ahead of a 14 and where you’re behind. You’ve 18 so far, and luck still moves every one of these a long way.', 'one round');
  ok(/^Over your last 3 rounds nothing’s clearly better or worse than a 14’s yet\.$/.test(say(like(14, 3), 14)), 'three');
  [0, 5, 8, 11, 14, 18, 25].forEach((h) => [1, 3, 20].forEach((n) => [{}, { greens: 25 }, { greens: 0, putts: 25 }, { doubles: 25, par4: 2 }, { upDowns: 0 }].forEach((but) => say(like(h, n, but), h))));
  say(of(20, { greens: { hit: 340, of: 360 }, putts: 500, kinds: { double: 0, worse: 0 } }), 3); say(of(20, { greens: { hit: 0, of: 360 }, putts: 800, kinds: { double: 300, worse: 0 } }), 20);
  const bad = SAID.filter((x) => typeof x !== 'string' || /undefined|NaN|null|\ba (8|11|18)\b|\ban (?!8|11|18|easy)|  |\.\.|'/.test(x) || x.length > 190);
  eq(bad, [], `all ${SAID.length} of its sentences read right`);
  ok(SAID.includes('like scratch or better') && SAID.includes('like a 25 or higher') && SAID.every((x) => !/scratch golfer or|25 or 26/.test(x)), 'past the ends it says so');
  eq([[14, 20, { greens: 24 }], [14, 20], [14, 20, { putts: 0 }], [14, 2]].map(([h, n, but]) => { const S = like(h, n, but); return B.peerBrief(B.against(S, h), h, S); }), ['Greens like a 24', 'Much like a 14', 'Putting like a scratch golfer', '36 of the 54 holes it takes'], 'and in a few words, for its row');
  ok(Object.keys(B.PEERS).every((id) => B.PEER_SAYS[id] && B.PEER_SAYS[id].name && B.PEER_SAYS[id].at) && PARS.length === 18, 'each has its words');
}
