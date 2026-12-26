// Tests for the range plan (js/plan.js): the bucket it builds, telling a trip's balls apart by the
// times of its steps, and keeping plans in the data file. Loaded by tests/core.test.js, which runs
// them all: node tests/core.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { eq, ok, section, C } = global.T;
const P = require('../js/plan.js');
const TIPS = require('../js/tips.js');

section('range plan');

// ----- A made-up golfer -----
const TODAY = '2026-06-20';
// n shots with a club: solid and at its usual carry, `off` of them wide of the line
function shots(club, n, carry, off = 0, more) {
  return Array.from({ length: n }, (_, i) => Object.assign({ id: `${club}-${i}`, time: '10:00', club, carry_yds: carry + (i % 3) - 1, total_yds: carry + 5, ball_speed_mph: Math.round(carry * 0.72), launch_deg: 20, apex_ft: 60, landing_deg: 42, curve_ft: 0, offline_ft: i < off ? (i % 2 ? 60 : -60) : 5 }, more));
}
const session = (date, list) => ({ id: date + '-toptracer', date, device: 'Toptracer Range', shots: list });
// what the page knows about him (plInfo in js/app.js), from his sessions
function golfer(sessions, o = {}) {
  const clubs = {}, plays = {}, last = (has) => sessions.reduce((m, s) => (s.date > m && C.sessionShots(s).some(has) ? s.date : m), '');
  sessions.slice().sort(C.compareSessions).forEach((s) => {
    const e = C.clubData([s]);
    Object.keys(e).forEach((c) => { const car = e[c].solid.map((x) => x.carry_yds).filter(C.isNum); clubs[c] = { entry: e[c], typical: car.length ? Math.round(C.median(car)) : null, last: s.date, date: s.date }; });
  });
  const bag = Object.keys((o.equipment || {}).bag || {}), have = bag.length ? bag : Object.keys(clubs), focus = ((TIPS[o.tips || 'dad'] || {}).focus) || [];
  have.forEach((c) => { if (clubs[c] && C.isNum(clubs[c].typical)) plays[c] = clubs[c].typical; });
  return Object.assign({ clubs, have, matrix: C.wedgeMatrix(sessions, 3), combine: C.combinePlan(plays, sessions, null, null), lastCombine: last((x) => C.isNum(x.target_yds)), lastWedges: last((x) => !!x.swing), equipment: o.equipment || null, today: o.today || TODAY,
    drill: (f, c) => C.focusDrills(f, c).find((k) => { const [id, i] = k.split(':'), d = focus.find((x) => x.id === id); return d && d.drills[+i]; }) || null }, o.me);
}
const base = [].concat(shots('PW', 12, 95), shots('9i', 12, 108), shots('8i', 12, 120), shots('7i', 13, 132, 8), shots('5hy', 12, 160, 4), shots('Driver', 10, 200));
const he = golfer([session('2026-06-10', base)]);
const ids = (p) => p.blocks.map((b) => b.id).join(' ');
const words = (p) => P.stepsOf(p).map((s) => `${s.kind} ${s.club}${s.swing ? ' ' + s.swing : ''}${s.target_yds ? ' ' + s.target_yds : ''} ×${s.balls}`);
const count = (steps) => steps.reduce((n, s) => n + s.balls, 0);

// ----- Building it -----
{
  const p = P.build(he, 100, {});
  eq(ids(p), 'warm work more more2 wedges combine', 'a full bucket: warm-up, the clubs that need work, wedge swings and the combine, in the order they’re hit');
  eq(words(p).slice(0, 3), ['warm PW ×10', 'drill 7i ×10', 'full 7i ×10'], 'the club that needs work most first: its drill, then full swings');
  eq(P.stepsOf(p)[1].drill, 'straight:2', 'the drill Practice gives for what’s wrong with it (wide of the line: the gate drill)');
  ok(P.stepsOf(p)[0].partial === true && !P.stepsOf(p)[1].partial && !P.stepsOf(p)[2].partial, 'the warm-up stays out of his full-swing numbers, and full swings with a drill count');
  eq(P.stepsOf(p).filter((s) => s.kind === 'wedge').map((s) => [s.club, s.swing, s.balls, s.partial]), [['PW', '7:30', 5, true], ['PW', '9:00', 5, true], ['PW', '10:30', 5, true]], 'his wedge at each length on the wedge matrix');
  const t = P.stepsOf(p).filter((s) => s.kind === 'target');
  ok(t.length === he.combine.targets.length + 1 && t.every((s) => s.balls === C.COMBINE.balls && s.target_yds > 0) && t[t.length - 1].club === 'Driver', 'the combine: every target, then the drives', t);
  eq(p.balls, count(P.stepsOf(p)), 'the balls add up');
}
P.SIZES.forEach((size) => {
  const p = P.build(he, size, {});
  ok(p.balls <= size + 4 && p.balls >= 0.7 * size, `a bucket of ${size}: ${p.balls} balls, and never far over`);
  ok(P.stepsOf(p).every((s) => he.have.indexOf(s.club) >= 0), `and only clubs he has (${size})`);
});
{
  const p = P.build(he, 100, { off: { combine: true, more: true } }), all = P.build(he, 100, {});
  eq(ids(p), ids(all), 'a part he leaves out still shows, to put back');
  eq(p.balls, all.balls - all.blocks.filter((b) => b.id === 'combine' || b.id === 'more').reduce((n, b) => n + b.balls, 0), 'and its balls come off the count');
  ok(!P.stepsOf(p).some((s) => s.kind === 'target'), 'and its steps aren’t hit');
  const q = P.build(he, 60, { club: '8i' });
  ok(q.blocks[1].id === 'work' && q.blocks[1].club === '8i', 'the club he picks to work on comes first', ids(q));
  ok(P.build(he, 60, { club: '3w' }).blocks[1].club === '7i', 'a pick he doesn’t have any more is passed over');
}
{
  // a club he carries with no numbers gets some, and one he doesn't carry never comes up
  const equipment = { bag: { PW: {}, '9i': {}, '8i': {}, '7i': {}, '5hy': {}, '4i': {} } }, me = golfer([session('2026-06-10', base.concat(shots('SW', 12, 70, 9)))], { equipment }), p = P.build(me, 100, {});
  const fresh = p.blocks.find((b) => b.id === 'fresh');
  ok(fresh && fresh.clubs.join() === '4i' && fresh.steps[0].balls === 5, 'a club in his bag with no range numbers gets some', ids(p));
  ok(!P.stepsOf(p).some((s) => s.club === 'SW' || s.club === 'Driver'), 'clubs that aren’t in his bag never come up', words(p));
}
{
  // everything's old: fresh numbers for the whole bag come before anything else
  const old = golfer([session('2026-03-01', base)]), p = P.build(old, 60, {});
  ok(ids(p) === 'warm fresh wedges' || ids(p) === 'warm fresh combine', 'numbers from months ago: the bag is brought up to date first', ids(p));
  eq(p.blocks[1].clubs, C.sortClubs(old.have), 'every club, short to long');
  eq(P.staleClubs(old).length, 6, 'all six are old');
  eq(P.staleClubs(he), [], 'and none 10 days on');
  eq(P.needs(old).map((x) => x.stale), P.needs(old).map(() => true), 'needs marks the old ones');
}
{
  // the drill for a wedge that won't go the same distance is the wedge ladder: the wedge swings
  const pw = [60, 95, 70, 100, 82, 64, 101, 90, 72, 99, 68, 88].map((c, i) => Object.assign(shots('PW', 1, c)[0], { id: 'v' + i, ball_speed_mph: Math.round(c * 0.8), launch_deg: 30 }));
  const me = golfer([session('2026-06-10', pw.concat(shots('8i', 12, 120), shots('7i', 12, 132)))], { tips: 'brother', equipment: { bag: { PW: {}, SW: {}, '8i': {}, '7i': {} } } }), p = P.build(me, 40, {}), need = P.needs(me)[0];
  ok(need.club === 'PW' && need.focus.kind === 'distance', 'the wedge needs it most', need && [need.club, need.focus.kind]);
  ok(p.blocks.some((b) => b.id === 'wedges' && b.club === 'PW'), 'so the wedge swings go in, with that wedge, even in a small bucket', ids(p));
}
{
  // the wedge the matrix knows least about, and the test done longest ago first when only one fits
  const swings = (club, date) => session(date, C.SWING_LENGTHS.reduce((a, l) => a.concat(shots(club, 4, 60, 0, { partial: true, swing: l })), []));
  const bag = { bag: { SW: {}, GW: {}, PW: {}, '9i': {}, '8i': {}, '7i': {} } };
  eq(P.wedgeFor(golfer([session('2026-06-10', base)], { equipment: bag })), 'SW', 'nothing in the matrix: the sand wedge first');
  eq(P.wedgeFor(golfer([session('2026-06-10', base), swings('SW', '2026-06-12')], { equipment: bag })), 'GW', 'then the next one');
  eq(P.wedgeFor(golfer([session('2026-06-10', base), swings('SW', '2026-06-01'), swings('GW', '2026-06-12'), swings('PW', '2026-06-14')], { equipment: bag })), 'SW', 'and once all are in, the one hit longest ago');
  const done = golfer([session('2026-06-10', base), swings('PW', '2026-06-15')]);
  ok(!/wedges/.test(ids(P.build(done, 40, {}))) || /combine/.test(ids(P.build(done, 40, {}))), 'wedge swings five days ago and no combine yet: the combine has first call', ids(P.build(done, 40, {})));
}
eq(P.build(golfer([]), 60, {}).blocks, [], 'nobody’s clubs, no plan');
// the family's own numbers, whatever they are today: a plan that fits the bucket, with their clubs
const repo = path.join(__dirname, '..'), read = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), 'utf8'));
read('data/players.json').players.forEach(({ id: pid, file }) => {
  const d = read(file), me = golfer(d.sessions, { equipment: d.equipment, today: '2026-12-26', tips: pid });
  P.SIZES.forEach((size) => {
    const p = P.build(me, size, {}), steps = P.stepsOf(p);
    ok(p.balls > 0 && p.balls <= size + 4 && steps.every((s) => P.KINDS.indexOf(s.kind) >= 0 && me.have.indexOf(s.club) >= 0 && s.balls > 0), `${pid}: a plan for ${size} balls`, words(p));
    ok(!P.trouble({ id: 'x', date: TODAY, steps: steps.map((s) => Object.assign({ from: '10:00:00', to: '10:05:00' }, s)) }), `${pid}, ${size}: one the data check takes`);
    ok(steps.every((s) => s.kind !== 'drill' || !(TIPS[pid]) || TIPS[pid].focus.some((f) => s.drill.split(':')[0] === f.id)), `${pid}, ${size}: its drills are his`);
  });
});

// ----- His usual bucket and pace -----
const timed = (date, n, secs) => session(date, shots('7i', n, 130).map((s, i) => { const t = 600 + i * secs / 60; return Object.assign(s, { time: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}` }); }));
eq(P.usualSize([timed('2026-06-01', 95, 40), timed('2026-06-05', 90, 40), timed('2026-06-08', 12, 40)]), 100, 'the bucket nearest his last trips (a few shots don’t count as one)');
eq(P.usualSize([timed('2026-06-01', 43, 40), timed('2026-06-05', 61, 40), timed('2026-06-08', 67, 40)]), 60, 'the middle one of three');
eq(P.usualSize([]), 60, '60 to start with');
ok(Math.abs(P.pace([timed('2026-06-01', 60, 40)]) - 40) < 1.5, 'his pace, from the times', P.pace([timed('2026-06-01', 60, 40)]));
eq(P.pace([]), 45, '45 seconds a ball to start with');

// ----- In words, and what a ball is marked with -----
{
  const club = (c) => C.clubName(c), drill = (k) => ({ 'straight:2': 'Gate drill' }[k]);
  eq(P.stepsOf(P.build(he, 100, {})).slice(0, 4).map((s) => P.name(s, (c) => club(c).toLowerCase(), drill)), ['Warm-up, pitching wedge', 'Gate drill, 7 iron', 'Full swings, 7 iron', P.name(P.stepsOf(P.build(he, 100, {}))[3], (c) => club(c).toLowerCase(), drill)], 'a step in words');
  eq([P.name({ kind: 'wedge', club: 'PW', swing: '9:00' }, club, drill), P.name({ kind: 'target', target_yds: 110, club: '9i' }, club, drill), P.name({ kind: 'target', target_yds: 165, club: 'Driver' }, club, drill)], ['Pitching wedge to 9:00', 'Combine, 110 yds', 'Combine, driver'], 'a wedge swing and the combine');
  eq(P.label({ kind: 'wedge', club: 'PW', swing: '9:00', partial: true }, 'PW'), { partial: true, swing: '9:00' }, 'a wedge swing’s marks');
  eq(P.label({ kind: 'wedge', club: 'PW', swing: '9:00', partial: true }, '8i'), { partial: true }, 'hit with another club, it’s only a half swing');
  eq([P.label({ kind: 'warm', club: 'PW', partial: true }, 'PW'), P.label({ kind: 'full', club: '7i' }, '7i'), P.label({ kind: 'target', club: '9i', target_yds: 110 }, '8i'), P.label(undefined, '7i')], [{ partial: true }, {}, { target_yds: 110 }, {}], 'the warm-up, a full swing, a combine ball, and a ball in no step');
  eq([P.ballWords({ partial: true, swing: '9:00' }, 'PW'), P.ballWords({ target_yds: 110 }, '9i'), P.ballWords({ target_yds: 165 }, 'Driver'), P.ballWords({ partial: true }, 'PW', { kind: 'warm' }), P.ballWords({ partial: true }, '9i'), P.ballWords({}, '7i')], ['9:00 swing', '110 yd target', 'Combine drive', 'Warm-up', 'Half swing', ''], 'and each in words');
}

// ----- Which ball was which -----
const st = (kind, club, balls, from, to, more) => Object.assign({ kind, club, balls, from, to }, more);
const at = (club, ...times) => times.map((time) => ({ time, club }));
{
  const steps = [st('warm', 'PW', 3, '10:00:10', '10:02:50', { partial: true }), st('wedge', 'PW', 3, '10:02:50', '10:05:40', { swing: '7:30', partial: true }), st('wedge', 'PW', 3, '10:05:40', '10:08:30', { swing: '9:00', partial: true }), st('full', '7i', 3, '10:08:30', '10:11:20')];
  const list = at('PW', '10:00', '10:01', '10:02', '10:03', '10:04', '10:05', '10:06', '10:07', '10:08').concat(at('7i', '10:09', '10:10', '10:11'));
  const m = P.marks(steps, list);
  eq(m.at, [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3], 'one wedge, three steps: the times tell them apart');
  ok(m.fits && m.got.join() === '3,3,3,3', 'and it’s a good fit', m);
  // the range's clock three minutes fast
  const fast = P.marks(steps, list.map((s) => ({ club: s.club, time: s.time.replace(/:(\d\d)$/, (_, x) => ':' + String(+x + 3).padStart(2, '0')) })));
  eq(fast.at, m.at, 'a range clock three minutes ahead of the phone’s changes nothing');
  ok(Math.abs(fast.clock - 3) <= 0.5, 'and it’s noticed', fast.clock);
  // balls before he started and after he finished
  const more = P.marks(steps, at('PW', '09:52', '09:53').concat(list, at('7i', '10:15', '10:16', '10:17')));
  eq([more.at.slice(0, 2), more.at.slice(-3)], [[-1, -1], [-1, -1, -1]], 'balls hit before the plan or after it are in no step', more.at);
  // a shot with no time goes with the ones around it, and one more or fewer ball is fine
  const holes = P.marks(steps, list.slice(0, 4).concat([{ time: null, club: 'PW' }], list.slice(5, 11)));
  eq(holes.at, [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3], 'a shot with no time, and one ball short');
  // the driver's target is only ever drives
  const comb = [st('target', '8i', 3, '10:00:00', '10:03:00', { target_yds: 120 }), st('target', 'Driver', 3, '10:03:00', '10:06:00', { target_yds: 200 })];
  eq(P.marks(comb, at('7i', '10:00', '10:01', '10:02').concat(at('Driver', '10:03', '10:04', '10:05'))).at, [0, 0, 0, 1, 1, 1], 'a target hit with another club than suggested is still that target');
  // forgetting to tap, then catching up: the clubs and counts tell the steps apart
  const late = [st('full', '7i', 4, '10:00:00', '10:08:00'), st('full', '9i', 4, '10:08:00', '10:08:02'), st('full', '5hy', 4, '10:08:02', '10:12:00')];
  eq(P.marks(late, at('7i', '10:00', '10:01', '10:02', '10:03').concat(at('9i', '10:04', '10:05', '10:06', '10:07'), at('5hy', '10:08', '10:09', '10:10', '10:11'))).at, [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2], 'a step tapped through late still gets its balls');
  // another day's shots
  const other = P.marks(steps, at('Driver', '15:00', '15:01', '15:02', '15:03', '15:04', '15:05', '15:06', '15:07'));
  ok(!other.fits, 'shots from some other time don’t fit, and it says so', other);
  ok(!P.marks([], list).fits && !P.marks(steps, []).fits && P.marks(steps, [{ time: null, club: 'PW' }]).at[0] === -1, 'nothing to go by: no marks');
}
{
  // Made-up trips, each with its own pace: late and forgotten taps, extra and missing balls, a club
  // left wrong on the screen, balls before and after, and clocks up to 3 minutes apart.
  let seed = 7;
  const R = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const U = (a, b) => a + (b - a) * R(), hms = (s) => [s / 3600, s / 60 % 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
  const trip = (steps, slips) => {
    const odd = (p) => R() < p * slips, gap = U(25, 60), clock = slips && R() < 0.3 ? U(-180, 180) : U(-25, 25), list = [], out = steps.map((s) => Object.assign({}, s));
    let t = 39600, screen = null, held = -1;
    const ball = (club, j) => { t += gap * Math.exp(0.35 * (R() + R() + R() - 1.5) * 2); list.push({ time: t, club, j }); };
    if (odd(0.2)) for (let i = 0; i < 3; i++) ball(steps[0].club, -1);
    t += 15;
    let from = t;
    steps.forEach((s, j) => {
      const n = Math.max(1, s.balls + (odd(0.12) ? 1 : odd(0.1) ? -1 : 0)), wrong = screen && screen !== s.club && odd(0.04) ? n : 0;
      if (screen !== s.club) t += U(8, 40);
      out[j].from = hms(from);
      for (let i = 0; i < n; i++) ball(i < wrong ? screen : s.club, j);
      if (!wrong) screen = s.club;
      if (held < 0 && j + 1 < steps.length && odd(0.04)) { held = j; return; }          // forgets to tap
      const end = t + U(2, 25);
      if (held >= 0) { for (let k = held; k < j; k++) { out[k].to = hms(end); out[k + 1].from = hms(end); } held = -1; } // and catches up
      out[j].to = hms(end); t = end; from = end;
    });
    if (odd(0.2)) for (let i = 0; i < 4; i++) ball(screen, -1);
    return { steps: out, shots: list.map((x) => ({ time: hms(x.time + clock).slice(0, 5), club: x.club })), j: list.map((x) => x.j) };
  };
  const plans = [40, 60, 80, 100].map((n) => P.stepsOf(P.build(he, n, {})));
  const run = (trips, slips) => {
    let balls = 0, wrong = 0, fits = 0;
    for (let i = 0; i < trips; i++) {
      const x = trip(plans[i % 4], slips), m = P.marks(x.steps, x.shots);
      if (m.fits) fits++;
      x.shots.forEach((s, k) => { balls++; if (JSON.stringify(P.label(x.steps[x.j[k]], s.club)) !== JSON.stringify(P.label(x.steps[m.at[k]], s.club))) wrong++; });
    }
    return { trips, balls, wrong, share: wrong / balls, fits };
  };
  const careful = run(32, 0), usual = run(64, 1);
  ok(careful.share < 0.005 && careful.fits === careful.trips, `careful trips: ${careful.wrong} of ${careful.balls} balls marked wrong`, careful);
  ok(usual.share < 0.03, `trips with slips: ${usual.wrong} of ${usual.balls} balls marked wrong`, usual);
  ok(usual.fits >= usual.trips - 3, `and nearly all are a good enough fit to go by (${usual.fits} of ${usual.trips}; the page asks about the rest)`, usual);
}

// ----- In the data file -----
{
  const plan = (id, date, from = '10:00:00') => ({ id, date, steps: [st('full', '7i', 10, from, '10:20:00')] });
  const done = P.forFile({ id: 'plan-1', date: TODAY, at: 2, tapped: 5, steps: [st('warm', 'PW', 5, '10:00:00', '10:04:00', { partial: true }), Object.assign(st('drill', '7i', 5), { skipped: true }), { kind: 'full', club: '7i', balls: 10, from: '10:04:00' }] });
  eq(done, { id: 'plan-1', date: TODAY, steps: [{ kind: 'warm', club: 'PW', balls: 5, partial: true, from: '10:00:00', to: '10:04:00' }] }, 'only the steps he hit go in the file, with their times');
  const file = { player: { name: 'Dad' }, personal_goals: [], sessions: [] }, one = P.put(file, [plan('a', '2026-06-01')]);
  eq(Object.keys(one), ['player', 'personal_goals', 'range_plans', 'sessions'], 'before the sessions, so they’re easy to find');
  ok(!file.range_plans && one.range_plans.length === 1, 'as a new file, the old one left alone');
  eq(P.put(one, [plan('a', '2026-06-01')]), null, 'one it has already: nothing to save');
  const two = P.put(one, [plan('c', '2026-06-09'), plan('b', '2026-06-05')]);
  eq(two.range_plans.map((p) => p.id), ['a', 'b', 'c'], 'in date order');
  const many = P.put(two, Array.from({ length: P.KEEP }, (_, i) => plan('n' + i, '2026-07-' + String(i + 1).padStart(2, '0'))));
  eq([many.range_plans.length, many.range_plans[0].id], [P.KEEP, 'n0'], `only the last ${P.KEEP} are kept`);
  eq(P.put(many, [plan('late', '2026-01-01')]), null, 'one older than all of them isn’t added over and over');
  eq(P.merge([plan('a', '2026-06-01')], [plan('a', '2026-06-01'), plan('b', '2026-05-01'), { id: 'junk' }, null]).map((p) => p.id), ['b', 'a'], 'the file’s and the phone’s together: each once, oldest first, nothing broken');
  eq(P.onDay([plan('a', TODAY, '15:00:00'), plan('b', TODAY, '09:00:00'), plan('c', '2026-06-01')], TODAY).map((s) => s.from), ['09:00:00', '15:00:00'], 'two plans on one day: all their steps, in time order');
  eq(P.trouble(plan('a', '2026-06-01')), '', 'a plan with nothing wrong');
  [[{ date: TODAY, steps: [] }, 'id'], [{ id: 'a', date: 'June', steps: [] }, 'date'], [{ id: 'a', date: TODAY, steps: [] }, 'steps'], [{ id: 'a', date: TODAY, steps: [st('jog', '7i', 5, '10:00:00', '10:01:00')] }, 'kind'], [{ id: 'a', date: TODAY, steps: [st('full', '7-iron', 5, '10:00:00', '10:01:00')] }, 'club'],
    [{ id: 'a', date: TODAY, steps: [st('full', '7i', 0, '10:00:00', '10:01:00')] }, 'balls'], [{ id: 'a', date: TODAY, steps: [st('full', '7i', 5, '10:00:00')] }, 'times'], [{ id: 'a', date: TODAY, steps: [st('wedge', 'PW', 5, '10:00:00', '10:01:00', { swing: '8:15' })] }, 'swing'], [{ id: 'a', date: TODAY, steps: [st('target', '7i', 3, '10:00:00', '10:01:00', { target_yds: 900 })] }, 'target']]
    .forEach(([p, word]) => ok(P.trouble(p).indexOf(word) >= 0, `the check says what’s wrong (${word})`, P.trouble(p)));
}
