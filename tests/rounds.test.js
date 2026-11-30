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
