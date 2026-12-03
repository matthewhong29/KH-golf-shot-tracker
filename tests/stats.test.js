// Tests for the Stats, Progress and Sessions tabs. Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
'use strict';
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
  const m2 = C.progressFor(require('../data/matthew_golf_data.json').sessions, 'Driver', null);
  ok(m2.latest && m2.latest.entry.shots.length >= 5 && m2.rows.some((r) => r.few), 'M2’s Driver: Latest is a session with 5 or more shots, not his one Aug 16 best shot (marked few)');
  // his sessions through Nov 22, so a new session doesn't move the answer
  const d5 = C.progressFor(fileData.sessions.filter((s) => (s.date || '') <= '2026-11-22'), '5hy', fileData.baseline_session_id);
  eq([d5.latest.session.id, d5.first.session.id, d5.prev && d5.prev.session.id], ['2026-11-22-toptracer', '2026-11-10-toptracer', '2026-11-12-toptracer'], 'Dad’s 5 hybrid: the first session with 5 or more (Nov 1 had 4) and the previous one, to compare with');
}
