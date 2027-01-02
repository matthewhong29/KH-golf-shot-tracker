// Tests for the Stats, Progress and Sessions tabs. Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
const PEOPLE = require('./people.js');
const { eq, ok, section, C } = global.T;

section('stats');

// ----- Item 25: a phone keeps only its changes to a file session, so the file's fixes still show -----
{
  const { fileData } = global.T;
  const nov22 = fileData.sessions.find((s) => s.id === '2026-11-22-toptracer');
  const ids = (s) => C.sessionShots(s).map((x) => x.id);
  const shown = (file, local) => C.mergeLocalSessions(file, Object.assign({ sessions: [], edits: {}, hidden: [] }, local));
  const n = nov22.shots.length;
  // The file later gains a shot at the end and a corrected number.
  const extra = Object.assign({}, nov22.shots[n - 1], { id: '2026-11-22-toptracer-999', time: '14:59', carry_yds: 101 });
  const fixed = Object.assign({}, nov22, { shots: nov22.shots.map((x, i) => (i === 3 ? Object.assign({}, x, { carry_yds: x.carry_yds + 5 }) : x)).concat([extra]) });
  const phoneShot = { id: '2026-11-22-toptracer-094', time: '15:10', club: '7i', carry_yds: 120, total_yds: null };
  const edit = { notes: ['Head still'], gone: [nov22.shots[10].id], added: [phoneShot] };
  let m = shown([fixed], { edits: { [nov22.id]: edit } });
  const s = m[0].s;
  eq([m.length, m[0].source, s.coaching_notes, ids(s).indexOf(nov22.shots[10].id), ids(s).slice(-2), s.shots[3].carry_yds],
    [1, 'edited', ['Head still'], -1, ['2026-11-22-toptracer-999', '2026-11-22-toptracer-094'], nov22.shots[3].carry_yds + 5],
    'an edited note and a deleted shot survive, while a shot added to the file and a number fixed in it still show');
  eq(C.applyEdits(nov22, null), nov22, 'no edit: the file’s session as it is');
  eq(C.nextShotId(s), '2026-11-22-toptracer-1000', 'a shot added here continues the session’s numbering');

  // The old way: a whole copy of the session from an older file (without its last 3 shots), with a
  // note changed, a shot in the middle deleted and one added on the phone.
  const older = nov22.shots.slice(0, n - 3);
  const copy = Object.assign({}, nov22, { coaching_notes: ['Old note'], shots: older.filter((x, i) => i !== 20).concat([phoneShot]) });
  const d = C.sessionDiff(fixed, copy);
  eq([d.notes, d.gone, d.added.map((x) => x.id)], [['Old note'], [nov22.shots[20].id], [phoneShot.id]],
    'an old whole copy becomes its changes: the note, the deleted shot (in among the shots it had) and the added one');
  const rec = C.reconcileLocal([fixed], { sessions: [copy], edits: {}, hidden: [] });
  m = shown([fixed], rec.local);
  eq([rec.changed, rec.local.sessions.length, Object.keys(rec.local.edits), m[0].source, ids(m[0].s).length, ids(m[0].s).indexOf(nov22.shots[n - 1].id) > 0, ids(m[0].s).indexOf(extra.id) > 0],
    [true, 0, [nov22.id], 'edited', n + 1, true, true],
    'after the move, the shots the file gained since the copy was made show (they come after the last one it had)');
  eq(shown([fixed], { sessions: [copy] })[0].s.coaching_notes, ['Old note'], 'a whole copy is shown the same way before it’s moved');

  // The file catches up: the phone's note and shot were put in the file; a deleted shot was taken out.
  const caught = Object.assign({}, nov22, { coaching_notes: ['Head still'], shots: nov22.shots.filter((x) => x.id !== nov22.shots[10].id).concat([phoneShot]) });
  const r2 = C.reconcileLocal([caught], { sessions: [], edits: { [nov22.id]: edit }, hidden: [] });
  eq([r2.changed, r2.local.edits], [true, {}], 'changes the file has caught up with go, and the session is no longer marked edited');
  // A shot added here that only shares its id with a different shot in the file gets a new id.
  const clash = Object.assign({}, nov22, { shots: nov22.shots.concat([Object.assign({}, phoneShot, { carry_yds: 150 })]) });
  const r3 = C.reconcileLocal([clash], { sessions: [], edits: { [nov22.id]: { added: [phoneShot] } }, hidden: [] });
  eq(r3.local.edits[nov22.id].added.map((x) => [x.id, x.carry_yds]), [['2026-11-22-toptracer-095', 120]], 'an added shot whose id the file now uses for another shot is renumbered');
  // Two phones that each start a session the same day, on the same launch monitor, give it the same name and number its shots the same.
  const own = (id, list) => ({ id, date: '2026-12-31', device: 'Rapsodo MLM2PRO', metrics_not_available: ['curve_ft', 'spin_rpm'], shots: list.map(([time, carry, speed], i) => ({ id: `${id}-00${i + 1}`, time, club: '7i', carry_yds: carry, total_yds: carry + 8, ball_speed_mph: speed, launch_deg: 17 + i, offline_ft: 3 * i })) });
  const id31 = '2026-12-31-rapsodo-mlm2pro', theirs = own(id31, [['18:01', 118.2, 96.1], ['18:02', 121.4, 97.3], ['18:03', 109.9, 91.2], ['18:04', 124.6, 99.9]]), here = own(id31, [['10:00', 131.1, 101.5], ['10:01', 127.7, 100.4]]);
  const r4 = C.reconcileLocal([theirs], { sessions: [here], edits: {}, hidden: [] });
  eq([r4.local.sessions.length, r4.local.edits[id31].gone, r4.local.edits[id31].added.map((x) => [x.id, x.carry_yds])], [0, undefined, [[id31 + '-005', 131.1], [id31 + '-006', 127.7]]], 'neither phone’s shots are taken for the other’s');
  m = shown([theirs], { sessions: [here] });
  eq(m[0].s.shots.map((x) => x.time), ['10:00', '10:01', '18:01', '18:02', '18:03', '18:04'], 'and they’re all there, in the order they were hit');
  eq(C.putSessions({ sessions: [theirs] }, [{ id: id31, edit: r4.local.edits[id31] }]).sessions[0].shots.length, 6, 'and all go in the file');
  const sent = C.putSessions({ sessions: [theirs] }, [{ id: id31, session: here }]), again = (local) => C.reconcileLocal(sent.sessions, Object.assign({ sessions: [], edits: {}, hidden: [] }, local)).local;
  eq([again({ sessions: [here] }), again({ edits: { [id31]: { added: here.shots } } })].map((l) => [l.sessions.length, l.edits]), [[0, {}], [0, {}]], 'gone up, but the answer never came back: they aren’t there twice');
  eq(C.putSessions(sent, [{ id: id31, edit: { added: here.shots } }]), null, 'nor if they’re sent again');
  // A shot put right here (its club, or what it was) is the old one taken out and one put in, and stays where it was.
  const fixedShot = Object.assign({}, theirs.shots[1], { id: id31 + '-005', club: '8i' }), change = { [id31]: { gone: [theirs.shots[1].id], added: [fixedShot] } };
  m = shown([theirs], { edits: change });
  eq([m[0].s.shots.map((x) => x.club), C.putSessions({ sessions: [theirs] }, [{ id: id31, edit: change[id31] }]).sessions[0].shots.map((x) => [x.club, x.carry_yds])], [['7i', '8i', '7i', '7i'], [['7i', 118.2], ['8i', 121.4], ['7i', 109.9], ['7i', 124.6]]], 'a shot put right stays in its place, here and in the file');
  eq(C.reconcileLocal([theirs], { sessions: [], edits: change, hidden: [] }).local.edits, change, 'and waits here until it’s gone up');
  const quick = own(id31, [['18:01', 118.2, 96.1], ['18:01', 121.4, 97.3], ['18:01', 109.9, 91.2]]), first = { gone: [quick.shots[0].id], added: [Object.assign({}, quick.shots[0], { id: id31 + '-004', club: 'PW' }), Object.assign({}, quick.shots[2], { id: id31 + '-005', carry_yds: 101.1, ball_speed_mph: 88 })] };
  eq([C.applyEdits(quick, first), C.putSessions({ sessions: [quick] }, [{ id: id31, edit: first }]).sessions[0]].map((s) => s.shots.map((x) => x.club + x.carry_yds).join()), Array(2).fill('PW118.2,7i121.4,7i109.9,7i101.1'), 'even in a minute with a few in it, here and in the file, and one that’s only been added is the last of them');
  eq(C.reconcileLocal(C.putSessions({ sessions: [theirs] }, [{ id: id31, edit: change[id31] }]).sessions, { sessions: [], edits: change, hidden: [] }).local.edits, {}, 'and not after');
  // What a session’s said to have none of, until a shot with it is added.
  const spun = { added: [Object.assign({}, theirs.shots[3], { id: id31 + '-005', time: '18:05', carry_yds: 120, ball_speed_mph: 98, spin_rpm: 6100 })] };
  eq([C.applyEdits(theirs, spun).metrics_not_available, C.putSessions({ sessions: [theirs] }, [{ id: id31, edit: spun }]).sessions[0].metrics_not_available, theirs.metrics_not_available], [['curve_ft'], ['curve_ft'], ['curve_ft', 'spin_rpm']], 'a number that one of the shots added has isn’t missing any more');
  // Sessions added on the phone stay whole; deleted ones stay hidden; a session added here and since put in the file is just the file's.
  const mine = { id: '2026-11-30-toptracer', date: '2026-11-30', device: 'Toptracer Range', shots: [phoneShot] };
  m = shown([fixed], { sessions: [mine], hidden: [nov22.id] });
  eq(m.map((x) => [x.s.id, x.source]), [['2026-11-30-toptracer', 'local']], 'a session added here shows whole; one deleted here stays hidden');
  eq(shown([fixed, mine], { sessions: [mine] }).map((x) => x.source), ['file', 'file'], 'once the file has a session added here, it’s the file’s');
  ok(C.sameShot(phoneShot, Object.assign({}, phoneShot, { id: 'x', time: '3:10 PM' })) && !C.sameShot(phoneShot, Object.assign({}, phoneShot, { carry_yds: 121 })),
    'the same shot: time, club and every number (ids aside)');
}

// ----- Item 17: Stats measures a session against his usual numbers (Practice's), not a second set -----
{
  const { fileData } = global.T;
  const nov22 = C.clubData([fileData.sessions.find((s) => s.id === '2026-11-22-toptracer')])['5hy'];
  const usualRef = { club: '5hy', n: 5, solid: 40, by: 'ball_speed_mph', carry: 151, metrics: {} };
  const G = C.clubGoals(nov22, '5hy', fileData.equipment, { typical: 136, ref: usualRef });
  const zone = G.goals.find((g) => g.id === 'carry');
  eq([zone.lo, zone.hi, zone.typical, zone.pureCarry, G.ref.carry], [128, 144, 136, 151, 151], 'the zone sits on his usual typical carry, with his usual pure strike beside it');
  const own = C.bestShots(nov22, '5hy', fileData.equipment, 10), usual = C.bestShots(nov22, '5hy', fileData.equipment, 10, 151);
  const score = (s) => Math.max(0, 151 - s.carry_yds) + (C.isNum(s.offline_ft) ? Math.abs(s.offline_ft) / 3 : 0);
  ok(usual.length === 10 && usual.every((s, i, a) => !i || score(a[i - 1]) <= score(s)), 'Best 10 ranks against his usual pure strike (151) when given it');
  eq(C.bestShots(nov22, '5hy', fileData.equipment, 10, null).map((s) => s.id), own.map((s) => s.id), 'with no usual one, Best 10 ranks against the session’s own pure strike as before');
}

// ----- Items 20 and 21: no arrow with under 5 shots either side; Latest needs 5 or more -----
{
  const { fileData } = global.T;
  const sum = (vals) => C.summarize(vals.map((v) => ({ carry_yds: v })), 'carry_yds');
  const t = C.trend('carry_yds', sum([140, 141, 139, 142]), sum([110, 112, 109, 111, 113, 110, 112, 108]));
  eq([t.dir, t.level, t.few, t.counts], ['same', 0, true, [4, 8]], 'a 4-shot baseline 30 yds longer: no arrow (too few to tell), and the counts are given');
  const nate = C.progressFor(PEOPLE.file('nate').sessions, 'Driver', null);
  ok(nate.latest && nate.latest.entry.shots.length >= 5 && nate.rows.some((r) => r.few), 'Nate’s Driver: Latest is a session with 5 or more shots, not his one Aug 16 best shot (marked few)');
  // his sessions through Nov 22, so a new session doesn't move the answer
  const d5 = C.progressFor(fileData.sessions.filter((s) => (s.date || '') <= '2026-11-22'), '5hy', fileData.baseline_session_id);
  eq([d5.latest.session.id, d5.first.session.id, d5.prev && d5.prev.session.id], ['2026-11-22-toptracer', '2026-11-10-toptracer', '2026-11-12-toptracer'], 'Gus’s 5 hybrid: the first session with 5 or more (Nov 1 had 4) and the previous one, to compare with');
}

// ----- Progress's trend over time (C.trendOver): improving, slipping, flat or unclear -----
{
  // a 7 iron's sessions, 8 solid shots each, spread ±3 yds round each session's average
  const shot = (carry, extra) => Object.assign({ club: '7i', carry_yds: carry, total_yds: carry + 6, ball_speed_mph: 100 + (carry - 140) / 2, launch_deg: 18,
    apex_ft: 70, landing_deg: 45, hang_time_s: 5.5, curve_ft: 0, offline_ft: 0 }, extra || {});
  const sess = (date, shots) => ({ id: date + '-toptracer', date, device: 'Toptracer Range', shot_level_data: true,
    shots: shots.map((s, i) => Object.assign({ id: `${date}-toptracer-${String(i + 1).padStart(3, '0')}`, time: '12:' + String(i).padStart(2, '0') }, s)) });
  const wig = [0, 2, -2, 1, -1, 3, -3, 0];
  const weeks = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29'];
  const series = (means, dates) => (dates || weeks).map((d, i) => sess(d, wig.map((w) => shot(means[i] + w))));
  const over = (sessions, key, opts) => C.trendOver(C.progressFor(sessions, '7i', null).rows, key || 'carry_yds', opts);
  const v = (T) => [T.dir, T.level, T.unclear];

  const up = over(series([130, 133, 136, 139, 142]));
  eq([up.points.length, v(up), Math.round(up.change), up.days], [5, ['better', 3, false], 12, 28], 'carry up 3 yds a week for a month: improving a lot, 12 yds along the line');
  eq(v(over(series([142, 139, 136, 133, 130]))), ['worse', 3, false], 'down 3 yds a week: slipping');
  eq(v(over(series([136, 137, 135, 136, 136]))), ['same', 0, false], 'within a yard or so each week: flat');
  // one good day, however tight its shots, isn't a trend: his ups and downs from day to day count
  eq(v(over(series([135, 136, 134, 150, 135]))), ['same', 0, true], 'one 15-yd better day in the middle: no trend (unclear, not improving)');
  eq(v(over(series([135, 136, 134, 135, 150]))), ['same', 0, true], 'even when the good day is the latest');
  // two sessions: the same test as the side-by-side arrows
  const two = series([130, 136], weeks.slice(0, 2)), st = C.progressFor(two, '7i', null).rows.map((r) => C.metricStat(r.entry, 'carry_yds'));
  const t2 = C.trend('carry_yds', st[0], st[1]), o2 = over(two);
  eq([o2.dir, o2.level, Math.round(o2.change)], [t2.dir, t2.level, 6], 'two sessions: the line’s verdict is the arrows’ (Better, +6 yds)');
  eq([over(series([130], weeks.slice(0, 1))).line, over(series([130, 140], ['2026-11-01', '2026-11-01'])).line], [null, null], 'one session, or two on the same day: no line');

  // offline: closer to the line is better (how far off, either side)
  const off = weeks.map((d, i) => sess(d, wig.map((w, j) => shot(140 + w, { offline_ft: (j % 2 ? -1 : 1) * (30 - i * 5 + w) }))));
  const o = over(off, 'offline_ft');
  eq([v(o), Math.round(o.points[0].y), Math.round(o.points[4].y)], [['better', 3, false], 30, 10], 'offline from 30 ft either side to 10: improving (the distance off, not the side)');
  // launch: toward the club's window is better; staying inside it is fine; no window, no verdict
  const la = (start, step) => weeks.map((d, i) => sess(d, wig.map((w) => shot(140 + w, { launch_deg: start + i * step + w / 4 }))));
  eq(v(over(la(24, -1.2), 'launch_deg', { window: [16, 20] })), ['better', 3, false], 'launch 24° down to 19° with a 16–20° window: improving');
  eq(v(over(la(17, 0.6), 'launch_deg', { window: [16, 20] })), ['same', 0, false], 'launch 17° to 19°, inside the window throughout: flat');
  eq(over(la(24, -1.2), 'launch_deg', {}).dir, null, 'launch with no window: no verdict');
  eq(over(series([130, 133, 136, 139, 142]), 'apex_ft').dir, null, 'apex: higher isn’t always better, so no verdict');
  // solid contact: the share of shots that weren't likely mis-hits (topped: 4° launch, 60 yds)
  const so = weeks.map((d, i) => sess(d, Array.from({ length: 10 }, (_, j) => (j < 5 - i ? shot(60 + j, { launch_deg: 4 }) : shot(140 + (j % 3))))));
  const s = over(so, 'solid_pct');
  eq([s.points.map((p) => p.y), v(s)], [[50, 60, 70, 80, 90], ['better', 3, false]], 'solid contact 50% to 90% over five sessions of 10: improving a lot');

  // left off: a session with under 5 shots, one that kept only ranges, and all but the last 6
  const few = series([130, 133, 136, 139, 142]);
  few.splice(2, 1, sess('2026-11-15', [shot(136), shot(137)]));
  const f = over(few);
  eq([f.points.length, f.few, f.left.map((x) => [x.session.date, x.why])], [4, 1, [['2026-11-15', 'few']]], 'a 2-shot session isn’t on the line, and is named');
  const rng = [{ id: '2026-10-20-rapsodo', date: '2026-10-20', device: 'Rapsodo', summary: { '7i': { carry_yds: { min: 120, max: 140 } } } }].concat(series([130, 133, 136, 139, 142]));
  const r = over(rng);
  eq([r.points.length, r.ranges, r.points[0].session.date], [5, 1, '2026-11-01'], 'a session that kept only ranges isn’t on the line');
  const eight = series([130, 131, 132, 133, 134, 135, 136, 137], ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29', '2026-11-05', '2026-11-12', '2026-11-19']);
  const e = over(eight);
  eq([e.points.length, e.older, e.points[0].session.date, Math.round(e.change)], [C.TREND_SPAN, 2, '2026-10-15', 5], 'eight sessions: the line uses the last 6');
}

// ----- Carry gapping, seen from above (C.landingArea): each club's oval where about 2 of 3 land -----
{
  const { fileData } = global.T;
  const shot = (carry, offFt, extra) => Object.assign({ club: '7i', carry_yds: carry, total_yds: carry + 6, ball_speed_mph: 100, launch_deg: 18, offline_ft: offFt }, extra || {});
  // a 3 × 3 grid of shots: 100, 110 and 120 yds; 10 yds left, on the line, 10 yds right
  const grid = [];
  [100, 110, 120].forEach((c) => [-30, 0, 30].forEach((o) => grid.push(shot(c, o))));
  const a = C.landingArea({ solid: grid, mis: [], outliers: [] });
  const sd = Math.sqrt(600 / 8); // each way: three at −10, three at 0, three at +10
  eq([a.n, a.cx, a.cy, +a.rx.toFixed(3), +a.ry.toFixed(3), a.inside], [9, 0, 110, +(1.5 * sd).toFixed(3), +(1.5 * sd).toFixed(3), 5],
    'nine shots in a grid: the oval is centred on their average, 1.5 standard deviations each way, and holds the middle five');
  const few = C.landingArea({ solid: grid.slice(0, 4), mis: [], outliers: [] });
  eq([few.n, few.rx, few.ry, few.inside, Math.round(few.cy)], [4, null, null, null, 103], 'under 5 shots: dots and an average, no oval');
  // Then vs now (C.landingChange): the same grid 8 yds longer, 2 yds further right and squeezed to
  // half its spread across.
  const later = C.landingArea({ solid: grid.map((x) => shot(x.carry_yds + 8, x.offline_ft / 2 + 6)), mis: [], outliers: [] });
  const ch = C.landingChange(later, a);
  eq([+ch.carry.toFixed(6), +ch.side.toFixed(6), +ch.wide.toFixed(6), +ch.deep.toFixed(6)], [8, 2, +(-a.rx).toFixed(6), 0],
    'then vs now: 8 yds longer, 2 yds right, half as wide (the width across shrinks by half the old one), as deep');
  eq([C.landingChange(later, few), C.landingChange(few, a), C.landingChange(null, a)], [null, null, null], 'no change without an oval on both sides');
  eq(C.landingArea({ solid: [shot(110, null), shot(112, null)], mis: [], outliers: [] }), null, 'shots with no left or right number aren’t on the map');
  const tight = C.landingArea({ solid: [110, 110.2, 110.1, 109.9, 110].map((c) => shot(c, 0)), mis: [], outliers: [] });
  eq([tight.rx, tight.ry], [2, 2], 'a very tight group still gets an oval of at least 2 yds each way, as in the game');
  // a club's mis-hits and outliers aren't in it (clubData keeps them out of `solid`)
  const nov29 = C.clubData([fileData.sessions.find((s) => s.id === '2026-11-29-toptracer')]);
  Object.keys(nov29).forEach((c) => {
    const e = nov29[c], l = C.landingArea(e);
    if (!l || !l.rx) return;
    ok(l.pts.every((p) => e.solid.indexOf(p.shot) >= 0) && l.inside / l.n >= 0.5 && l.inside / l.n <= 0.9,
      `Gus’s ${c} on Nov 29: solid shots only, and its oval holds ${l.inside} of ${l.n} (about 2 of every 3)`);
  });
}

// ----- The pooled numbers (Stats' Recent, the game's clubs) come from about his last 250 shots -----
{
  const { fileData } = global.T;
  const GG = require('../js/game.js');
  const mk = (date, n, club, carry) => ({ id: date + '-toptracer', date, device: 'Toptracer Range',
    shots: Array.from({ length: n }, (_, i) => ({ id: `${date}-toptracer-${String(i + 1).padStart(3, '0')}`, time: null, club: club || '7i',
      carry_yds: (carry || 140) + (i % 3), total_yds: (carry || 140) + 6 + (i % 3), offline_ft: 0, launch_deg: 18, ball_speed_mph: 105 })) });
  const days = (list) => list.map((s) => s.date);
  eq(days(C.recentSessions([mk('2026-11-01', 100), mk('2026-11-08', 100), mk('2026-11-15', 120)])), ['2026-11-08', '2026-11-15'],
    '120 + 100 = 220 shots; the next 100 would make 320, farther from 250, so it stops at two sessions');
  eq(days(C.recentSessions([mk('2026-11-01', 100), mk('2026-11-08', 100), mk('2026-11-15', 60)])), ['2026-11-01', '2026-11-08', '2026-11-15'],
    '60 + 100 = 160; the next 100 makes 260, nearer 250, so it comes in');
  eq(days(C.recentSessions([mk('2026-11-15', 100), mk('2026-11-01', 100), mk('2026-11-08', 130)])), ['2026-11-08', '2026-11-15'], 'in any order: the latest, oldest first');
  eq(days(C.recentSessions([mk('2026-11-01', 50), mk('2026-11-29', 400)])), ['2026-11-29'], 'one session of 400: just that one');
  const ranges = { id: '2026-11-20-rapsodo', date: '2026-11-20', device: 'Rapsodo', summary: { '7i': { carry_yds: { min: 120, max: 140 } } } };
  eq(days(C.recentSessions([mk('2026-11-01', 100), ranges, mk('2026-11-29', 100)])), ['2026-11-01', '2026-11-29'], 'a session with ranges only isn’t in it');
  eq(days(C.recentSessions(fileData.sessions.filter((s) => (s.date || '') <= '2026-11-29'))), ['2026-11-10', '2026-11-12', '2026-11-22', '2026-11-29'],
    'Gus through Nov 29: Nov 10 to Nov 29, 271 shots (196 without Nov 10 is farther from 250; Nov 1 would make 319)');

  // the game: a club hit lately plays those shots; one he hasn't hit lately still plays, from all of them
  const old = mk('2026-10-01', 300, '7i', 120);
  old.shots.push(...mk('2026-10-01', 10, 'SW', 70).shots.map((x, i) => Object.assign(x, { id: `2026-10-01-toptracer-${301 + i}`, launch_deg: 30 })));
  const now = mk('2026-11-29', 250, '7i', 140), sessions = [old, now];
  const before = GG.playPools(sessions, null, null), after = GG.playPools(sessions, null, null, (list) => C.recentSessions(list));
  ok(before['7i'].ranked.length === 550 && after['7i'].ranked.length === 250 && after['7i'].ranked.every((x) => x.carry_yds >= 140),
    'the 7 iron plays only its 250 latest shots (140 yds), not the 300 older ones (120)');
  eq([!!after.SW, after.SW && after.SW.ranked.length], [true, 10], 'the sand wedge, not hit lately, still plays its shots');
  // with a yardage chart, a club stays on the chart until a range session from its date on has it
  const chart = { date: '2026-11-15', clubs: { '7i': { carry_yds: 150, total_yds: 158 }, PW: { carry_yds: 110, total_yds: 116 } } };
  const ch = GG.playPools(sessions, null, chart, (list) => C.recentSessions(list));
  eq([ch['7i'].chart || false, ch['7i'].ranked.length, !!ch.PW.chart, !!ch.SW && !ch.SW.chart], [false, 250, true, true],
    'with a chart: the 7 iron (hit since) plays its recent shots, the PW its chart numbers, the SW (not on it) its shots');
}

// ----- The practice log: the best run of solid, on-line shots, and weeks in a row at the range -----
{
  const at = (i) => `14:${String(10 + i).padStart(2, '0')}`;
  const good = (i, off) => ({ id: 'r-' + i, time: at(i), club: '7i', carry_yds: 150 + (i % 3), total_yds: 158, ball_speed_mph: 112, launch_deg: 17, apex_ft: 80, landing_deg: 44, offline_ft: off == null ? 6 : off });
  const topped = (i) => ({ id: 'r-' + i, time: at(i), club: '7i', carry_yds: 22, total_yds: 60, ball_speed_mph: 60, launch_deg: 2, apex_ft: 3, landing_deg: 5, offline_ft: 0 });
  // 3 good, a topped one (breaks), 4 good with a no-direction shot and a half swing among them
  // (passed over), one 40 yds right (breaks), then 2 good
  const shots = [good(0), good(1), good(2), topped(3), good(4), good(5), Object.assign(good(6), { offline_ft: null }), Object.assign(good(7), { partial: true, carry_yds: 80 }),
    good(8), good(9), good(10, 120), good(11), good(12), good(13), good(14), good(15), good(16)];
  const sess = { id: 'run-1', date: '2026-11-01', shots };
  const r = C.bestRun([sess]);
  ok(C.sessionMishits([sess]).has(shots[3]), 'the topped shot is a likely mis-hit');
  eq([r.n, r.from.id, r.to.id], [6, 'r-11', 'r-16'], 'the best run: 6 in a row after the one 40 yds right');
  eq(r.balls.map((x) => x.id), ['r-11', 'r-12', 'r-13', 'r-14', 'r-15', 'r-16'], 'and every ball in it');
  const r2 = C.bestRun([{ id: 'run-2', date: '2026-11-01', shots: shots.slice(0, 10) }]);
  eq([r2.n, r2.from.id, r2.to.id], [4, 'r-4', 'r-9'], 'a shot with no left or right number and a half swing neither count nor break the run');
  eq(r2.balls.map((x) => x.id), ['r-4', 'r-5', 'r-8', 'r-9'], 'nor are they in its balls');
  const two = C.bestRun([{ id: 'a', date: '2026-11-01', shots: [good(0), good(1)] }, { id: 'b', date: '2026-11-02', shots: [good(2), good(3), good(4)] }]);
  eq([two.n, two.session.id], [3, 'b'], 'a run never crosses from one session into the next');
  eq(C.bestRun([{ id: 'c', date: '2026-11-01', shots: [topped(0)] }]), null, 'no solid, on-line shot, no run');
  // weeks run Monday to Sunday: Nov 2, 9 (and 15, a Sunday), 16, then Dec 1
  const days = ['2026-11-02', '2026-11-09', '2026-11-15', '2026-11-16', '2026-12-01'].map((d, i) => ({ id: 'w' + i, date: d }));
  eq(C.weekStreak(days, '2026-12-04'), { current: 1, best: 3, bestFrom: '2026-11-02', bestTo: '2026-11-22', thisWeek: true }, 'three weeks in a row in November, and one now');
  eq(C.weekStreak(days.slice(0, 4), '2026-11-27').thisWeek, false, 'no session yet this week');
  eq(C.weekStreak(days.concat([{ id: 'r', date: '2026-11-30', date_note: 'Exact date not stated: on or before Nov 30.' }]), '2026-12-04').best, 3,
    'a session with a rough date doesn’t count toward the weeks');
  eq(C.weekStreak(days.slice(0, 4), '2026-11-27').current, 3, 'a week without a session yet keeps the run alive');
  eq(C.weekStreak(days.slice(0, 4), '2026-12-01').current, 0, 'a whole week without one ends it');
  eq(C.weekStreak([], '2026-12-01'), { current: 0, best: 0, bestFrom: null, bestTo: null, thisWeek: false }, 'no sessions, no streak');
  const leo = PEOPLE.file('leo');
  const nov12 = leo.sessions.find((s) => s.date === '2026-11-12');
  eq(C.bestRun([nov12]).n, 21, 'Leo’s Nov 12: 21 solid, on-line shots in a row');
  eq(C.buildHighlights([nov12], null).find((h) => h.id === 'run').text, 'Best run: 21 solid shots in a row within 10 yds of the line (15:28–15:39).', 'the session’s highlights give the run, with its times');
  eq(C.buildHighlights(leo.sessions, null).find((h) => h.id === 'run').text, 'Best run: 21 solid shots in a row within 10 yds of the line (Nov 12, 15:28–15:39).', 'over several sessions it names the day');
  eq(C.runText({ n: 4, session: sess, from: { time: null }, to: { time: null } }, false), 'Best run: 4 solid shots in a row within 10 yds of the line.', 'no times, no times in the text');
  ok(!C.buildHighlights([{ id: 'two', date: '2026-11-01', shots: [good(0), good(1)] }], null).some((h) => h.id === 'run'), 'a run of 2 is too short for a highlight');
  const nate = PEOPLE.file('nate');
  eq([C.weekStreak(nate.sessions, '2026-12-04').best, C.dateApprox(nate.sessions.find((s) => s.id === '2026-08-d-9i-12-shots'))], [1, true], 'Nate’s “on or before Aug 16” sessions don’t count as a week');
}

// ----- The weather: a session's temperature (temp_f) -----
{
  const { eq, ok, section, C } = global.T;
  section('Stats: the weather on a session (temp_f)');
  eq([C.tempEffect(52), C.tempEffect(75), C.tempEffect(92), C.tempEffect(null)], [-5, 0, 3, null], 'about 2 yds of carry for every 10°F from 75°F');
  eq(C.tempText({ temp_f: 52 }), 'It was 52°F: in the cold a ball carries about 5 yds less than on a 75°F day (about 2 yds for every 10°F), so these carries are a little short of a warm day’s.', 'a cold day says what it cost');
  eq(C.tempText({ temp_f: 92 }), 'It was 92°F: in the heat a ball carries about 3 yds farther than on a 75°F day (about 2 yds for every 10°F).', 'a hot day too');
  eq([C.tempText({ temp_f: 68 }), C.tempText({ temp_f: 84 }), C.tempText({})], ['', '', ''], 'within 10°F of 75, or no temperature: nothing to say');
  const cold = { id: 'cold', date: '2026-12-03', temp_f: 48, shots: [{ id: 'x1', club: '7i', carry_yds: 120, launch_deg: 18, offline_ft: 0 }] };
  eq(C.buildHighlights([cold], null).find((h) => h.id === 'weather').text.slice(0, 18), 'It was 48°F: in th', 'Stats’ highlights give it for one session');
  ok(!C.buildHighlights([cold, Object.assign({}, cold, { id: 'c2' })], null).some((h) => h.id === 'weather'), 'not when sessions are pooled');
  eq(C.tempGap({ temp_f: 68 }, { temp_f: 48 }, 'Nov 22', 'Dec 3'), 'Dec 3 (48°F) was 20°F colder than Nov 22 (68°F): that’s about 4 yds of carry, so some of the change is the weather.', 'Progress says when two sessions were far apart in temperature');
  eq([C.tempGap({ temp_f: 68 }, { temp_f: 58 }, 'a', 'b'), C.tempGap({ temp_f: 68 }, {}, 'a', 'b')], ['', ''], 'under 15°F apart, or one without a temperature: nothing');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/if \(isFinite\(t\) && t >= -20 && t <= 120\) s\.temp_f = Math\.round\(t\);/.test(app) && (app.match(/sessionPlace\(s, /g) || []).length >= 2, 'a session made on the phone, typed in or from photos, keeps its temperature');
  const check = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'check-data.js'), 'utf8');
  ok(/"temp_f" must be the temperature in °F/.test(check), 'the data check takes a temperature in °F');
}

section('Stats: solid contact from the shots it can judge; launch past its window; sessions on one day');
{
  const e = { shots: [{ carry_yds: 100 }, { launch_deg: 20 }, { total_yds: 150 }, { total_yds: 150 }], mis: [] };
  eq([C.judged(e), C.solidCount(e), C.solidPct(e)], [2, 2, 100], 'a shot with only a total can’t be judged: 2 of 2, not 4 of 4');
  eq([C.solidPct({ shots: [{ total_yds: 150 }], mis: [] }), C.judgeable({ carry_yds: 0 }), C.judgeable({ total_yds: 140 })], [null, true, false], 'nothing to judge, no rate');
  const nate = global.T.loadPlayer ? null : null;
  const fs = require('fs'), path = require('path');
  const natedata = PEOPLE.file('nate');
  const aug5 = natedata.sessions.find((s) => s.id === '2026-08-05-rapsodo-7i'), a5 = C.clubData([aug5])['7i'];
  eq([a5.shots.length, C.judged(a5), C.solidPct(a5)], [6, 0, null], 'Nate’s Aug 5 7 iron gave only totals, so its solid contact is unknown (not 100%)');
  const tr = C.trendOver(C.progressFor(natedata.sessions, '7i', null).rows, 'solid_pct');
  ok(tr.left.some((x) => x.session.id === '2026-08-05-rapsodo-7i' && x.why === 'blind'), 'and the trend leaves it off, saying why');
  // launch: right past the window, from above it to below
  const shot = (launch, w) => ({ club: 'PW', carry_yds: 110 + w, total_yds: 115, ball_speed_mph: 85, launch_deg: launch + w / 10, apex_ft: 70, landing_deg: 48, hang_time_s: null, curve_ft: 0, offline_ft: 0 });
  const sess = (date, launch) => ({ id: date + '-toptracer', date, device: 'Toptracer Range', shot_level_data: true,
    shots: [0, 2, -2, 1, -1, 3, -3, 0].map((w, i) => Object.assign({ id: `${date}-${i}`, time: '12:0' + i }, shot(launch, w))) });
  const T = C.trendOver(C.progressFor([sess('2026-11-01', 31), sess('2026-11-15', 25)], 'PW', null).rows, 'launch_deg', { window: [26, 30] });
  eq([T.crossed, T.dir, T.level], ['down', 'same', 0], 'PW launch 31° to 25° with a 26–30° window: overshot, not flat');
  const T2 = C.trendOver(C.progressFor([sess('2026-11-01', 32), sess('2026-11-15', 31)], 'PW', null).rows, 'launch_deg', { window: [26, 30] });
  eq(T2.crossed, null, 'staying above it isn’t overshooting');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  ok(/const word = T\.crossed \? 'Overshot'/.test(app), 'the badge says Overshot');
  ok(/const shownLine = \(T, key\) => \(key === C\.SOLID_METRIC\.key \? clipLine\(T\.line, 0, 100\) : T\.line\)/.test(app) && (app.match(/shownLine\(T, /g) || []).length === 2,
    'solid contact’s trend line is kept between 0 and 100% on both charts');
  ok(/\$\{n\} sessions, 1 day/.test(app) && /all on \$\{whenOf\(T\.points\[0\]\.session\)\}/.test(app), 'two sessions on one day aren’t “1 session”');
  ok(/C\.dayOf\(s\.date\) != null && \(shotCount\(s\) \|\| C\.hasSummary\(s\)\)/.test(app), 'a session with no shots yet isn’t a range day on the practice log');
  ok(/const clubs = hit\.filter\(\(c\) => progMetrics\(PF\[c\]\)\.length\)/.test(app), 'Progress lists only clubs with something to follow (not one hit only with half swings)');
  ok(/unit === 'yds' && m\[1\] === '1' \? 'yd' : unit/.test(app) && /t === '1' \? 'yd' : 'yds'/.test(app), '“1 yd”, not “1 yds”');
}
