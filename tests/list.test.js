// Tests for reading a list of shots, or one shot, off any launch monitor's screen (js/list.js). Loaded by
// tests/core.test.js, which runs them all: node tests/core.test.js
// The pictures are made up (tests/screens.js): no picture of a real app belongs in this public repo.
'use strict';
const { eq, ok, section } = global.T;
const GL = require('../js/list.js');
const FILES = require('../js/files.js');
const { png, small, photo, wiped, along, SHOTS: A } = require('./screens.js');

section('Shots off any launch monitor’s screen (js/list.js)');

// Pictures read the way the page reads them: a copy 2000 pixels across at most, a bit at a time, a closer look at part of
// one when the reader asks for it, and where one's names are lent to the next, for a list that's been scrolled until
// they're off the top.
function read(g, W, H, about) { const r = GL.reader(g, W, H, about), at = []; while (!r.step()) at.push(r.at); r.out.went = at; return r.out; }
function look(pics) {
  const likes = [], outs = [], one = (f, i) => {
    const k = Math.min(1, 2000 / Math.max(f.W, f.H)), a = k < 1 ? small(f, k) : f;
    let o = read(a.g, a.W, a.H, { room: 1 / k, like: likes });
    if (o.closer) {
      const z = Math.min(1, k * o.closer.k), b = small(f, z, o.closer);
      o = read(b.g, b.W, b.H, { part: { x: b.x * k, y: b.y * k, k: z / k, W: a.W, H: a.H }, like: likes });
      o.near = true;
    }
    o.id = i + 1;
    if (o.ok && o.like) likes.push(o.like);
    outs[i] = o;
  };
  pics.forEach(one);
  outs.forEach((o, i) => { if (!o.ok && likes.length) one(pics[i], i); });
  return outs;
}
const lists = (outs) => GL.join(outs).map((j) => GL.settle(j, {}));
// what the file reader makes of them, and what doesn't go together in the shots
const shots = (ls) => { const g = FILES.read(ls.map((l, i) => ({ id: i + 1, name: '', rows: GL.table(l) })), { today: '2026-12-31' }); ls.forEach((l) => GL.check(l, g)); return g; };
const asks = (l) => l.rows.reduce((n, r) => n + r.cells.concat(r.club || []).filter((q) => !q.ok).length, 0);
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const made = (g, keys) => g.shots.map((x) => [x.club].concat(keys.map((k) => r1(x[k]))));

const K1 = ['carry_yds', 'total_yds', 'ball_speed_mph', 'club_speed_mph', 'launch_deg', 'spin_rpm', 'offline_ft'], W1 = A.map((x) => [x[0], x[2], x[3], x[4], x[5], x[6], x[7], r1(3 * x[8])]);
const K2 = ['carry_yds', 'ball_speed_mph', 'launch_deg', 'offline_ft'], W2 = A.map((x) => [x[0], x[2], x[4], x[6], 3 * Math.round(x[8])]);
const K3 = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'offline_ft'], W3 = A.slice(3, 8).map((x) => [x[0]].concat([x[2], x[3], x[4], x[6], x[9], 3 * x[8]].map(Math.round)));
const one = png('shot-list-1.png'), two = [png('shot-list-2a.png'), png('shot-list-2b.png')], three = [png('shot-list-3a.png'), png('shot-list-3b.png')];

// ----- the names over the columns -----
{
  const h = (t) => { const n = GL.headOf(t); return n.field && n.field + (n.unit ? ' ' + n.unit : ''); };
  eq(['CARRY(YDS)', 'CARRYDISTANCE', 'FLATCARRY(M)', 'EST.TOTAL', 'DISTANCETREND(YDS)', 'BALLSPEED(MPH)', 'CLUBHEADSPEED', 'LAUNCHANGLE(°)', 'VLA', 'HLA', 'SMASHFACTOR', 'SPINRATERPM', 'SIDE(FT)', 'APEXFT', 'DESCENTANGLE', 'HANGTIME(S)'].map(h),
    ['carry_yds yds', 'carry_yds', 'carry_yds m', 'total_yds', 'total_yds yds', 'ball_speed_mph mph', 'club_speed_mph', 'launch_deg', 'launch_deg', 'launch_dir_deg', 'smash_factor', 'spin_rpm rpm', 'offline_ft ft', 'apex_ft ft', 'landing_deg', 'hang_time_s s'],
    'a column’s name and its unit, as launch monitors print them (the names are the same ones a pasted list or a file goes by)');
  eq(['ATT.ANGLE', 'SPINAXIS', 'CLUBPATH', 'SIDECARRY', 'PRACTICESESSION', '#', 'HOME'].map(h), ['ignore', 'ignore', 'ignore', 'offline_ft', null, null, null], 'ones the tracker doesn’t keep are known too, so their numbers aren’t taken for another’s, and other words aren’t names');
  eq(['CARPY', 'T0TAL', 'BALL5PEED', 'LAUNCHANGIE', 'SIDF', 'SLDE'].map(h), ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'offline_ft', 'offline_ft'], 'a letter misread in one is let go');
}

// ----- a list on a tablet -----
const first = look([one]), L1 = lists(first);
{
  const g = shots(L1);
  eq(L1.map((l) => l.cols.map((c) => c.raw)), [['Shot', 'Club', 'Carry (yds)', 'Total (yds)', 'Ball speed (mph)', 'Club speed (mph)', 'Launch angle', 'Spin rate (rpm)', 'Side (yds)']], 'a list on a tablet: its columns by their names, two lines of them or one');
  eq(made(g, K1), W1, 'and its 12 shots, every number right, with the comma in the spin, the dash left empty and L for left; the newest is on top, so they come out in the order they were hit');
  eq([asks(L1[0]), L1[0].newest, L1[0].rows.filter((r) => r.sum).length, g.left.sums, g.sides], [0, true, 1, 1, 'letters'], 'nothing to ask, and the averages at its foot aren’t a shot');
  const at = first[0].went;
  ok(at.length > 20 && at.every((v, i) => v >= 0 && v <= 1 && (!i || v >= at[i - 1])), `it’s read a bit at a time (${at.length} steps), so the page can go on meanwhile, and says how far it’s got`);
}

// ----- a number that can't be read, and lines between the columns -----
{
  // a digit wiped off the front of seven of them, each in a row of its own, and a thin line down the page on both sides of
  // the ball speeds, close enough to be taken for part of a number
  const l = L1[0], at = [[0, 2], [2, 6], [3, 2], [5, 3], [6, 7], [8, 4], [10, 2]], was = (i, k) => l.rows[i].cells[k].t, { g, W } = wiped(one, at.map(([i, k]) => l.rows[i].cells[k].ln));
  const speeds = l.rows.map((r) => r.cells[4].ln), h = speeds[0].y1 - speeds[0].y0, sides = [Math.min(...speeds.map((b) => b.x0)) - 0.4 * h, Math.max(...speeds.map((b) => b.x1)) + 0.4 * h].map(Math.round);
  for (let y = Math.floor(speeds[0].y0 - 1.5 * h); y < speeds[speeds.length - 1].y1 + h; y++) sides.forEach((x) => { g[y * W + x] = 205; });
  const p = look([{ g, W, H: one.H }]), m = lists(p)[0], out = (r, k) => (r.odd || []).includes(k);
  shots([m]);
  eq(at.map(([i, k]) => { const q = m.rows[i].cells[k]; return q.t !== was(i, k) && (!q.ok || out(m.rows[i], k)); }), at.map(() => true), 'a number with its first digit gone reads as another, and every one of the seven is asked about: it isn’t clear, or it can’t go with the rest of its shot');
  eq(m.rows.map((r, i) => (r.cells.some((q, k) => q.t !== was(i, k) || !q.ok) || r.odd ? i : -1)).filter((i) => i >= 0), at.map((a) => a[0]), 'and only those: thin lines between the columns change nothing');
  // what he says it is
  let now = null, got = null;
  const redo = () => { now = lists(p)[0]; got = shots([now]); }, r = () => now.rows[3], shot = (i) => got.shots.find((x) => x.from === now.rows[i].key);
  redo();
  eq([r().cells[2].t, out(r(), 2)], ['18.9', true], '118.9 has come out as 18.9, with a ball speed and a launch no such shot has');
  GL.tell(r().cells[2], '118.9');
  redo();
  eq([r().cells[2].t, r().cells[2].mine, r().odd, shot(3).carry_yds], ['118.9', true, null, 118.9], 'he puts it right, and it’s his number from there on, with nothing more to ask');
  GL.tell(r().cells[2], null);
  redo();
  eq([r().cells[2].t, r().cells[2].mine], ['18.9', undefined], 'taken back, it’s what was read again');
  GL.pass(r(), true);
  redo();
  eq([r().fine, r().odd], [true, null], 'or he says the row’s what the screen has, and it’s let be');
  GL.tell(now.rows[6].cells[7], '');
  redo();
  eq([now.rows[6].cells[7].ok, shot(6).spin_rpm], [true, undefined], 'one he can’t read either is left blank');
}

// ----- a phone's list, scrolled down -----
{
  const p = look(two);
  [[0, 1], [1, 0]].forEach((order) => {
    const ls = lists(order.map((i) => p[i])), g = shots(ls), way = order[0] ? 'the second picture first' : 'two screenshots of a phone’s list, scrolled down between them';
    eq([p.map((o) => o.ok), ls.length, ls[0].rows.length, ls[0].twice], [[true, true], 1, 12, 3], `${way}: one list of 12, the three shots in both counted once`);
    eq(made(g, K2), W2, 'every number right, ◀ for left, and each shot with the club that’s over its part of the list');
    eq([g.shots.map((x) => x.time), g.shots.map((x) => x.date).filter((d, i, a) => a.indexOf(d) === i)], [A.map((x) => x[1]), ['2026-12-20']], 'the times, and the day off the top of it');
  });
  const alone = look([two[1]])[0];
  eq([alone.ok, alone.why], [false, 'nonames'], 'the second one by itself has no names over its columns, so there’s no telling what its numbers are, and it says so');
}

// ----- a list wider than the phone, scrolled across -----
const across = look(three);
{
  [[0, 1], [1, 0]].forEach((order) => {
    const ls = lists(order.map((i) => across[i])), g = shots(ls), way = order[0] ? 'the other way round' : 'two screenshots of a list wider than the phone, scrolled across between them';
    eq([ls.length, ls[0].cols.map((c) => c.raw), ls[0].lost], [1, ['Shot', 'Flat carry (yds)', 'Total (yds)', 'Ball speed (mph)', 'Launch angle (°)', 'Apex (ft)', 'Offline (ft)'], []], `${way}: put side by side by the shots’ own numbers, in the list’s order`);
    eq(made(g, K3), W3, 'five shots with all six numbers, and the club off the top of it');
  });
  eq(across.map((o) => lists([o])[0]).map((x) => [x.cols.map((c) => c.raw), x.lost.map((q) => [q.side, q.name])]), [[['Shot', 'Flat carry (yds)', 'Total (yds)', 'Ball speed (mph)'], [[1, 'launch']]], [['Shot', 'Launch angle (°)', 'Apex (ft)', 'Offline (ft)'], [[-1, '']]]],
    'either by itself: the column that’s half off the side, or half under the one that stays put, is left out, and it says which side the list goes on past');
}

// ----- the same list, stopped anywhere on its way across -----
{
  const K = K3.slice(0, 4), W4 = W3.map((x) => x.slice(0, 5)), carry = (l) => l.cols.findIndex((c) => /carry/i.test(c.raw));
  [[71, true], [84, true], [99, true], [81, false], [104, false]].forEach(([d, edge]) => {
    const o = look([along(three, d, edge)])[0], l = lists([o])[0], k = carry(l), how = `stopped ${d} dots across${edge ? '' : ', with nothing to show where the first column ends'}`;
    shots([l]);
    o.id = 3;
    ok(o.ok && l.rows.length === 5 && (k < 0 ? l.lost.some((q) => q.side < 0) : l.rows.every((r, i) => !r.cells[k].t || r.cells[k].t === String(W4[i][1]) || !r.cells[k].ok || (r.odd || []).includes(k))), `${how}: the carries are ${k < 0 ? 'left out, and it says the list goes on past that side' : 'all asked about'}`);
    eq([[across[0], o], [o, across[0]]].map((p) => { const ls = lists(p); return [ls.length, made(shots(ls), K)]; }), [[1, W4], [1, W4]], 'and with the one before it, every number’s right');
  });
}

// ----- one shot, and none -----
{
  const p = look([png('live-tiles-1.png'), png('live-tiles-0.png')]), l = lists(p), g = shots(l);
  eq([p.map((o) => [o.ok, o.why]), l[0].one], [[[true, ''], [false, 'nonumbers']], true], 'a screen with one shot on it, in tiles, is a list of one; one with no shot yet has no numbers to read');
  eq([made(g, ['carry_yds', 'total_yds', 'offline_ft', 'ball_speed_mph', 'club_speed_mph', 'smash_factor', 'launch_deg', 'launch_dir_deg', 'apex_ft', 'landing_deg'])], [[[null, 152.3, 160.1, 12.6, 112.4, 84.5, 1.3, 18.7, 1.6, 82, 44.1]]], 'all ten of its numbers, and no club made up where it doesn’t say one');
}

// ----- a photo of the screen -----
{
  [{ turn: 0.05, lean: 0.12, lamp: 30, seed: 8 }, { turn: -0.035, lean: -0.09, tip: 0.05, lamp: 50, seed: 5, W: 3400, H: 2550, k: 1.15 }].forEach((o, i) => {
    const f = photo(one, o), p = look([f]), l = lists(p)[0], g = shots([l]), right = made(g, K1), n = right.reduce((s, r, a) => s + r.filter((v, b) => W1[a] && v === W1[a][b]).length, 0);
    eq([p[0].ok, !!p[0].near, g.shots.length], [true, i === 1, 12], i ? 'a photo from farther back, its letters small: the part they’re in is looked at again, as big as the photo has it' : 'a photo of the screen, at an angle, with a lamp on the glass');
    ok(n >= 95 && !l.rows.some((r) => !r.sum && r.cells.some((q, k) => { const w = L1[0].rows[l.rows.indexOf(r)]; return q.ok && w && q.t !== w.cells[k].t && !(r.odd || []).includes(k); })), `${n} of its 96 numbers and clubs right, and nothing wrong that it’s sure of`);
  });
}
