#!/usr/bin/env node
// Reads a launch monitor's file the way the page does (js/files.js), for one sent to Claude instead of picked on a phone:
//   node scripts/file-read.js [what he's said] FILE…
//     prints which column each number came from and what it's in, the days, every shot, what was left out, and what
//     it would ask him. It changes nothing.
//   node scripts/file-read.js --player dad --add [what he's said] FILE…
//     puts the shots in the player's data file as the page would: a session for each day on each launch monitor, or
//     the one that's there already, skipping any shot it has. Not while there's something still to ask.
// What he's said, once he has: --date 2026-11-15 and --device "SkyTrak" (for a file that doesn't say), --days
// 2026-11-15,2026-11-21 (only these), --club "Big Bertha=Driver" (or =out, to leave them out), --unit offline_ft=yd,
// --col "Dist=carry_yds", --who "Name" (whose, when it has two people's), --flip (left and right the other way round),
// --bay 12 and --temp 64 (for one day), --photos 3 (it's the shots.csv that list-read.js made of that many pictures, once
// it's been checked against them).
// It never guesses the day and never commits. Keep the file out of the repo, which is public.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js');
const F = require('../js/files.js');
const args = process.argv.slice(2), main = require.main === module;
const take = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const all = (name) => { const out = []; for (let v; (v = take(name)) !== undefined;) out.push(v); return out; };
const flag = (name) => { const i = args.indexOf('--' + name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const stop = (msg) => { console.error(msg); process.exit(1); };
const pairs = (list) => Object.fromEntries(list.map((x) => { const i = x.lastIndexOf('='); return i < 0 ? stop(`“${x}” needs an =`) : [x.slice(0, i), x.slice(i + 1)]; }));
const KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft', 'club_speed_mph', 'spin_rpm', 'launch_dir_deg'];
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'session';

// Prints what was read (got, from js/files.js): the columns, every shot by its session (list), and what was left out.
// mark(shot, key): whether that number needs a ? after it.
function show(got, list, { mark = () => false } = {}) {
  const L = got.left, put = (x, k, v) => String(v) + (mark(x, k) ? '?' : '');
  if (got.cols.length) console.log(`Its columns:\n${got.cols.map((c) => `  ${c.raw} → ${c.field === 'ignore' ? '(not used)' : c.field}${c.unit ? `, in ${F.unitName(c.unit)}${c.said ? '' : got.asks.indexOf(c.field) >= 0 ? ' (a guess: ask)' : ' (worked out from the shots)'}` : ''}`).join('\n')}`);
  console.log(`\n${' '.repeat(17)}${['carry', 'total', 'mph', 'lnch', 'apex', 'land', 'hang', 'curve', 'offl', 'club', 'spin', 'dir'].map((x) => x.padStart(7)).join('')}`);
  list.forEach((s) => {
    console.log(`${s.date ? C.fmtDate(s.date) : 'WHICH DAY?'} · ${s.device || 'WHICH LAUNCH MONITOR?'} · ${C.plural(s.shots.length, 'shot')}`);
    s.shots.forEach((x) => console.log(`${put(x, 'time', C.clockTime(x.time) || '–').padStart(8)}  ${put(x, 'club', x.club || '?').padEnd(6)} ${KEYS.map((k) => put(x, k, x[k] == null ? '–' : x[k]).padStart(7)).join('')}${x.club && C.normClub(x.words) !== x.club ? `   “${x.words}”` : ''}`));
  });
  const n = list.reduce((t, s) => t + s.shots.length, 0), said = { sums: 'averages and totals', carry: 'with no carry', putts: 'putts', others: 'somebody else’s', odd: 'numbers that couldn’t be right, left blank', twice: 'in two of the files, counted once', over: 'older ones, past the most it takes' };
  console.log(`\n${C.plural(n, 'shot')}.${Object.keys(said).filter((k) => L[k]).map((k) => ` ${L[k]} ${said[k]}.`).join('')}${got.sides === 'none' ? ' It doesn’t say left or right, so the sides are blank.' : ''}${got.averages ? '\n✗ One row for each club: these look like averages, not shots.' : ''}`);
  return n;
}
module.exports = { show };

if (main) (async () => {
  const id = take('player'), date = take('date'), device = take('device'), days = (take('days') || '').split(',').filter(Boolean), bay = String(take('bay') || '').trim(), temp = take('temp'), add = flag('add'), photos = Math.max(0, Math.round(+take('photos') || 0));
  const fix = { clubs: pairs(all('club')), units: pairs(all('unit')), cols: pairs(all('col')), who: take('who'), flip: flag('flip') };
  const players = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'players.json'), 'utf8')).players, p = players.find((x) => x.id === id);
  if ((id || add) && !p) stop(`--player: one of ${players.map((x) => x.id).join(', ')}`);
  [date].concat(days).forEach((d) => { if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) stop('A day is YYYY-MM-DD'); });
  if (!args.length || args.some((x) => x.startsWith('--'))) stop(`Which file? node scripts/file-read.js FILE…${args.length ? ` (it doesn’t know ${args.find((x) => x.startsWith('--'))})` : ''}`);
  if (args.some((f) => /\.(?:png|jpe?g|webp|heic|heif)$/i.test(f))) stop('That’s a picture: node scripts/list-read.js --out DIR reads those, and makes a shots.csv for this.');
  // (list-read.js leaves a ? after whatever it wasn't sure of, for somebody to check against the picture)
  const left = [].concat(...(photos ? args : []).map((f) => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => (/\?\s*(?:,|"|$)/.test(l) ? `  ${path.basename(f)}, line ${i + 1}: ${l}` : '')).filter(Boolean)));
  if (left.length) stop(`Still to check against the pictures:\n${left.join('\n')}`);
  const at = p && path.join(ROOT, p.file), text = p && fs.readFileSync(at, 'utf8'), data = p ? JSON.parse(text) : { sessions: [] }, now = new Date();
  const files = [];
  for (const f of args) { const name = path.basename(f), b = fs.statSync(f).size > F.BIG ? null : new Uint8Array(fs.readFileSync(f)); files.push(Object.assign({ id: files.length, name }, b ? await F.open(b, name) : { cant: 'big' })); }
  const got = F.read(files, { bag: (data.equipment || {}).bag || {}, today: [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-'), fix });

  got.bad.forEach((b) => console.log(`✗ ${b.name}: ${F.CANT[b.why]}`));
  const list = F.sessions(got.shots, date, device).filter((s) => !days.length || days.indexOf(s.date) >= 0), n = show(got, list);

  const ask = got.asks.map((f) => `${F.ask(f, got.eg[f]).say} (--unit ${f}=${F.UNITS[f].join('|')})`).concat(got.clubs.filter((c) => !c.club).map((c) => `Which club is “${c.words}”, ${C.plural(c.n, 'shot')}? (--club "${c.words}=7i")`));
  if (got.who.length && !fix.who) ask.push(`Whose? ${got.who.map((w) => `${w.name} has ${w.n}`).join(', ')} (--who "Name")`);
  if (list.some((s) => !s.date)) ask.push('Which day? (--date YYYY-MM-DD)');
  if (list.some((s) => !s.device)) ask.push('Which launch monitor? (--device "SkyTrak")');
  console.log(ask.length ? `\nTo ask:\n${ask.map((a) => '  ' + a).join('\n')}` : '\nNothing to ask.');
  if (!add) return;
  if (!n || ask.length) stop(n ? 'Nothing added: ask those first.' : 'Nothing added: no shots.');

  const taken = (x) => data.sessions.some((s) => s.id === x) || sent.some((s) => s.id === x), sent = [];
  list.forEach((s) => {
    const shots = s.shots.map((x) => Object.assign({ time: x.time, club: x.club }, Object.fromEntries(C.CORE_KEYS.map((k) => [k, C.isNum(x[k]) ? x[k] : null])), Object.fromEntries(['club_speed_mph', 'smash_factor', 'spin_rpm', 'launch_dir_deg'].filter((k) => C.isNum(x[k])).map((k) => [k, x[k]]))));
    const old = data.sessions.find((o) => o.date === s.date && C.shortDevice(o.device) === C.shortDevice(s.device) && o.shot_level_data !== false), base = `${s.date}-${slug(C.shortDevice(s.device))}`;
    let sid = base;
    for (let k = 2; !old && taken(sid); k++) sid = `${base}-${k}`;
    if (old) { sent.push({ id: old.id, edit: { added: shots } }); return; }
    const made = Object.assign({ id: sid, date: s.date, date_note: `Date ${got.shots.some((x) => x.date === s.date) ? 'from' : 'given with'} the ${!photos ? 'file' : photos > 1 ? 'photos' : 'photo'}${shots.some((x) => x.time) ? '; times are the launch monitor’s.' : '.'}`, device: s.device }, bay && list.length === 1 ? (/^\d{1,3}$/.test(bay) ? { bay: +bay } : { location: bay }) : {}, temp && list.length === 1 ? { temp_f: Math.round(+temp) } : {},
      { shot_level_data: true, metrics_not_available: C.notGiven(shots), notes: F.sessionNotes(got, photos ? shots.map((x) => Object.assign({ from: 1 }, x)) : shots, photos), coaching_notes: [], shots });
    const why = C.fileTrouble(made);
    if (why) stop(why);
    sent.push({ id: sid, session: made });
  });
  const next = C.putSessions(data, sent), count = (f) => f.sessions.reduce((t, s) => t + C.sessionShots(s).length, 0);
  if (!next) { console.log(`\n${path.basename(at)} has every one of these shots already.`); return; }
  fs.writeFileSync(at, JSON.stringify(next, null, 2) + (text.endsWith('\n') ? '\n' : ''));
  console.log(`\n✓ ${count(next) - count(data)} shots added to ${path.basename(at)}: ${sent.map((s) => s.id).join(', ')}. Now: node scripts/check-data.js && node tests/core.test.js`);
})().catch((e) => stop(e.stack));
