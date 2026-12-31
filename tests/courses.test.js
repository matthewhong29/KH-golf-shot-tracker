// Tests for the four courses near home (js/courses.js; their maps, heights and trees are in js/courses/,
// written by scripts/build-surveyed-course.py): the holes against the card, the notes against the ground,
// the real trees, the marsh, the ponds and the sea, and what the page says of them. Loaded by
// tests/core.test.js, which runs them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section } = global.T;
const CO = require('../js/courses.js');
const GM = require('../js/game.js');
const FL = require('../js/flight.js');

const FOUR = ['sharp-park', 'lincoln-park', 'poplar-creek', 'crystal-springs'].map((id) => CO.get(id));
const ft = (H, p) => GM.heightAt(H.ground, p.x, p.z);
// A tee's yardage as a card has it: along the hole's line, from beside it when the box is off to a side.
const teeYds = (H) => { const st = GM.toHole(H, H.start.x, H.start.z), s1 = Math.min(H.L, st.s + 200); return Math.abs(st.lat) > 14 ? GM.dist(H.start, H.at(s1)) + H.L - s1 : st.g; };
const hole = (c, n, tee) => GM.buildHole(c, n, tee || c.tees[0].id);
// How far a hole turns, in degrees (+ right).
const turn = (H) => { const t = GM.toHole(H, H.start.x, H.start.z); return (((H.at(H.L - 10).h - H.at(t.s + 15).h) * 180 / Math.PI + 540) % 360 + 360) % 360 - 180; };
const climb = (H) => Math.round(ft(H, H.green) - ft(H, H.start));

section('The four courses near home: every hole on its map');
FOUR.forEach((c) => {
  const M = c.map, off = [], bad = [], trees = [];
  c.holes.forEach((h) => c.tees.forEach((t) => {
    const H = GM.buildHole(c, h.n, t.id), id = `${h.n} ${t.id}`, d = teeYds(H) - h.yds[t.id];
    if (Math.abs(d) > 15) off.push(`${id} ${Math.round(d)}`);
    if (GM.lieAt(H, H.start.x, H.start.z) !== 'fairway' || GM.lieAt(H, H.green.x, H.green.z) !== 'green') bad.push(id);
    for (let k = 0; k < 12; k++) { const p = GM.pinFor(H, k); if (GM.lieAt(H, p.x, p.z) !== 'green') { bad.push(`${id}: pin ${k}`); break; } }
    if (h.par > 3) [110, 140, 170, 200].forEach((yds) => {
      const shot = { club: '7i', carry_yds: yds * 0.94, total_yds: yds, offline_ft: 0, landing_deg: 42, launch_deg: 18 };
      if (GM.playShot(H, { x: H.start.x, z: H.start.z, lie: 'tee' }, GM.planAim(H, yds, 0), shot, { rnd: () => 0.5 }).result === 'tree') trees.push(h.n);
    });
  }));
  eq([off, bad], [[], []], `${c.name}: every set of tees within 15 yds of the card, every tee, green and pin on its own ground`);
  eq([new Set(c.holes.map((h) => M.holes[h.n].green)).size, M.fairwaysBuilt, M.greensBuilt, c.holes.filter((h) => h.par > 3 && !(M.holes[h.n].line.length > 1)).length], [18, [], [], 0],
    `${c.name}: each hole its own mapped green, and nothing made up`);
  // the trees are real, so some do stand where a straight drive goes: only on the holes that turn there
  eq([...new Set(trees)], { 'sharp-park': [], 'lincoln-park': [10, 14], 'poplar-creek': [2, 8, 13, 18], 'crystal-springs': [] }[c.id], `${c.name}: a straight drive finds a tree only where the hole turns round one`);
  const G = hole(c, 1).ground, hs = G.trees.map((t) => t.h), kinds = new Set(G.trees.map((t) => t.kind || G.treeKind));
  ok(G.trees.length > 500 && Math.min(...hs) >= 3 && Math.max(...hs) > 25 && Math.max(...hs) < 60 && kinds.size >= 2 && [...kinds].every((k) => ['cypress', 'pine', 'oak'].includes(k)),
    `${c.name}: its ${G.trees.length} trees, ${Math.min(...hs)} to ${Math.max(...hs)} yds tall, of ${[...kinds].join(', ')}`);
  const H1 = hole(c, 1), edge = (poly, x, z) => Math.min(...poly.map((a, i) => { const b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(x - a[0] - ex * u, z - a[1] - ez * u); }));
  const lies = G.trees.map((t) => ({ t, lie: GM.lieAt(H1, t.x, t.z) })), pond = (t) => G.ponds.find((p) => GM.inPoly(p.poly, t.x, t.z));
  const stray = lies.filter(({ t, lie }) => !(lie === 'trees' || (lie === 'water' && (pond(t).marsh || edge(pond(t).poly, t.x, t.z) < 4)) || (lie === 'ob' && edge(G.boundary, t.x, t.z) < 0.2)));
  eq(stray, [], `${c.name}: every tree stands in the rough, or in the marsh or on a bank: none on a green or a tee, in the sand or out in a pond`);
  const inFair = G.trees.filter((t) => t.inFair);
  ok(inFair.every((t) => GM.lieAt(H1, t.x, t.z) !== 'fairway' && GM.lieAt(H1, t.x + t.r * 0.9, t.z) !== 'fairway') && inFair.length === { 'sharp-park': 107, 'lincoln-park': 7, 'poplar-creek': 1, 'crystal-springs': 11 }[c.id],
    `${c.name}: under the ${inFair.length} that stand in a fairway it’s trees, not fairway`);
  ok(M.belt && M.belt.t.length % 6 === 0 && M.belt.t.length / 6 > 600 && c.surveyed === 2023, `${c.name}: and ${M.belt.t.length / 6} more just past the fence, from the 2023 survey`);
  ok(c.holes.every((h) => h.note && h.note.length <= 140 && /[.]$/.test(h.note)) && c.sources.some((s) => /OpenStreetMap/.test(s.title)) && c.sources.some((s) => /Overture/.test(s.title)) && c.sources.some((s) => /USGS/.test(s.title)),
    `${c.name}: a short note on every hole, and where the map, the heights and the trees come from`);
});

section('The four courses near home: the notes say what the ground does');
{
  const [SP, LP, PC, CS] = FOUR;
  // the climbs and drops in feet, tee to green, from the back tees
  eq([[LP, 9, 80], [LP, 11, -44], [LP, 13, -112], [LP, 14, 50], [CS, 5, 58], [CS, 6, -130], [CS, 10, -65], [CS, 11, 38], [CS, 13, -30]].filter(([c, n, says]) => Math.abs(climb(hole(c, n)) - says) > 4).map(([c, n]) => `${c.name} ${n}: ${climb(hole(c, n))} ft`), [],
    'how far a hole climbs or drops, where its note gives the feet');
  ok(climb(hole(SP, 4)) > 40 && climb(hole(SP, 5)) > 30 && climb(hole(SP, 6)) < -50 && climb(hole(SP, 7)) < -40 && PC.holes.every((h) => Math.abs(climb(hole(PC, h.n))) <= 6),
    'Sharp Park goes up the hill on the 4th and 5th and comes down it on the 6th and 7th; Poplar Creek is flat');
  const t = (c, n) => turn(hole(c, n));
  ok(t(LP, 11) < -40 && t(LP, 14) < -30 && t(LP, 6) > 20 && t(PC, 2) > 30 && t(PC, 8) < -50 && t(CS, 10) < -50 && t(SP, 10) < -35 && t(SP, 18) > 20 && Math.abs(t(LP, 18)) < 6 && Math.abs(t(PC, 4)) < 3,
    'the doglegs turn the way the notes say, and the straight ones are straight');
  // the par 3 yardages add up to a hole a player can reach: each par 3's green is in line from its tee
  ok(FOUR.every((c) => c.holes.filter((h) => h.par === 3).every((h) => Math.abs(turn(hole(c, h.n))) < 1)), 'every par 3 is straight at its green');
}

section('The four courses near home: the marsh, the creeks and the sea');
{
  const [SP, , PC, CS] = FOUR, H = hole(SP, 17), G = H.ground;
  const marsh = G.ponds.filter((p) => p.marsh), mid = (p) => { const b = p.bb; for (let k = 0; k < 400; k++) { const x = b[0] + (b[2] - b[0]) * ((k * 7) % 20 + 0.5) / 20, z = b[1] + (b[3] - b[1]) * (Math.floor(k / 20) + 0.5) / 20; if (GM.inPoly(p.poly, x, z)) return { x, z }; } return null; };
  eq([marsh.length, GM.lieAt(H, mid(marsh[0]).x, mid(marsh[0]).z), G.lakeStakes.length > 20], [1, 'water', true], 'Sharp Park’s marsh is a penalty area, with red stakes round it');
  // the 17th's drive carries the edge of it: into the marsh, a stroke and a drop back where it went in
  const tee = { x: H.start.x, z: H.start.z, lie: 'tee' }, s0 = GM.toHole(H, tee.x, tee.z).s;
  let wet = null;
  for (let c = 40; c <= 160 && !wet; c += 5) { const r = GM.playShot(H, tee, H.at(s0 + c), { club: '7i', carry_yds: c, total_yds: c, apex_ft: 60, launch_deg: 17, landing_deg: 48, offline_ft: 0, curve_ft: 0 }, { pin: GM.pinFor(H, 1), rnd: FL.rng(2) }); if (r.result === 'water') wet = r; }
  ok(wet && wet.penalty === 1 && !/water|ob/.test(wet.next.lie), 'a short drive on its 17th goes in: a penalty stroke, and a drop back on dry land');
  // the sea is past the beach and out of bounds: only to look at
  const sea = G.lake, west = sea.reduce((a, p) => (p[0] < a[0] ? p : a));
  ok(sea && !G.lakePlays && G.beach && !GM.inPoly(G.boundary, west[0], west[1]) && GM.lieAt(H, west[0] + 5, west[1]) === 'ob', 'the Pacific is past the fence, and out of bounds');
  // each pond stands at its own height, and never over the ground round it
  const over = [];
  [PC, CS].forEach((c) => { const g = hole(c, 1).ground; g.ponds.forEach((p, i) => { const low = Math.min(...p.poly.map((q) => GM.heightAt(g, q[0], q[1]) / 3)); if (!(typeof p.y === 'number' && p.y < low + 1.5)) over.push(`${c.name} ${i}: ${p.y} yds, its bank ${low.toFixed(1)}`); }); });
  eq(over, [], 'the ponds and creeks lie at the height the survey found them, below their banks');
}

section('The four courses near home: on the page');
{
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const credit = new Function((/  function gmCredit\(course\) \{[\s\S]*?\n {2}\}\n/.exec(app) || [''])[0] + 'return gmCredit;')(), plain = (c) => credit(c).replace(/<[^>]+>/g, '');
  eq([plain(CO.HARDING), plain(FOUR[0])], ['Course map © OpenStreetMap contributors · Elevation: USGS 3DEP', 'Course map © OpenStreetMap contributors, Overture Maps Foundation · Elevation and trees: USGS 3DEP'],
    'each map says whose it is');
  ok((credit(FOUR[0]).match(/<a href="https:\/\/[^"]+" target="_blank" rel="noopener">/g) || []).length === 3 && (app.match(/gmCredit\(course\)/g) || []).length === 6 && !/GM_MAP_CREDIT/.test(app), 'wherever a map shows: the setup, the planner, a round, the game plan and a hole’s page');
  // the tees he starts on when he picks another course: as far back as he plays now
  const like = (from, to, tee) => CO.teeLike(CO.get(from), CO.get(to), tee);
  eq([like('harding-park', 'poplar-creek', 'white'), like('poplar-creek', 'harding-park', 'gold'), like('harding-park', 'lincoln-park', 'gold'), like('crystal-springs', 'sharp-park', 'red'), like('harding-park', 'edgewood-tahoe', 'blue'), like('harding-park', 'sharp-park', 'silver')],
    ['gold', 'white', 'red', 'gold', 'blue', null], 'Gold at Poplar Creek is the second longest, like White at Harding Park');
  ok(CO.list.every((c) => c.tees.every((t, i) => !i || t.yds < c.tees[i - 1].yds)), 'every course lists its tees from the longest');
}
