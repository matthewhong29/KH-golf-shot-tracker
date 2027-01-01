#!/usr/bin/env node
// Reads a launch monitor's file the way the page does (js/files.js), for one sent to Claude to check or to put right:
//   node scripts/file-read.js [--of COPY.json] [what he's said] FILE…
// It prints which column each number came from and what it's in, the days, every shot, what was left out, and what the page would
// ask him. It changes nothing: whoever's shots they are adds them on his own page (Stats → Sessions → Add shots from a file).
// --of: a copy of his page (Data & backup, Save a copy), when he's sent one, for which clubs and wedge lofts he has.
// What he's said, to see what it makes of it: --date 2026-11-15 and --device "SkyTrak" (for a file that doesn't say), --days
// 2026-11-15,2026-11-21 (only these), --club "Big Bertha=Driver" (or =out, to leave them out), --unit offline_ft=yd,
// --col "Dist=carry_yds", --who "Name" (whose, when it has two people's), --flip (left and right the other way round).
// It never guesses the day. Keep the file out of the repo, which is public.
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');
const F = require('../js/files.js');
const args = process.argv.slice(2), main = require.main === module;
const take = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const all = (name) => { const out = []; for (let v; (v = take(name)) !== undefined;) out.push(v); return out; };
const flag = (name) => { const i = args.indexOf('--' + name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const stop = (msg) => { console.error(msg); process.exit(1); };
const pairs = (list) => Object.fromEntries(list.map((x) => { const i = x.lastIndexOf('='); return i < 0 ? stop(`“${x}” needs an =`) : [x.slice(0, i), x.slice(i + 1)]; }));
const KEYS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft', 'club_speed_mph', 'spin_rpm', 'launch_dir_deg'];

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
  const of = take('of'), date = take('date'), device = take('device'), days = (take('days') || '').split(',').filter(Boolean);
  const fix = { clubs: pairs(all('club')), units: pairs(all('unit')), cols: pairs(all('col')), who: take('who'), flip: flag('flip') };
  [date].concat(days).forEach((d) => { if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) stop('A day is YYYY-MM-DD'); });
  if (!args.length || args.some((x) => x.startsWith('--'))) stop(`Which file? node scripts/file-read.js FILE…${args.length ? ` (it doesn’t know ${args.find((x) => x.startsWith('--'))})` : ''}`);
  if (args.some((f) => /\.(?:png|jpe?g|webp|heic|heif)$/i.test(f))) stop('That’s a picture: node scripts/list-read.js --out DIR reads those, and makes a shots.csv for this.');
  // (list-read.js and photo-read.js leave a ? after whatever they weren't sure of, for somebody to check against the picture)
  const left = [].concat(...args.filter((f) => /^(?:shots|toptracer)(?:-\d+)*\.csv$/.test(path.basename(f))).map((f) => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => (/\?\s*(?:,|"|$)/.test(l) ? `  ${path.basename(f)}, line ${i + 1}: ${l}` : '')).filter(Boolean)));
  if (left.length) stop(`Still to check against the pictures:\n${left.join('\n')}`);
  const bag = of ? (JSON.parse(fs.readFileSync(of, 'utf8')).equipment || {}).bag || {} : {}, now = new Date(), files = [];
  for (const f of args) { const name = path.basename(f), b = fs.statSync(f).size > F.BIG ? null : new Uint8Array(fs.readFileSync(f)); files.push(Object.assign({ id: files.length, name }, b ? await F.open(b, name) : { cant: 'big' })); }
  const got = F.read(files, { bag, today: [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-'), fix });

  got.bad.forEach((b) => console.log(`✗ ${b.name}: ${F.CANT[b.why]}`));
  const list = F.sessions(got.shots, date, device).filter((s) => !days.length || days.indexOf(s.date) >= 0), n = show(got, list);

  const ask = got.asks.map((f) => `${F.ask(f, got.eg[f]).say} (--unit ${f}=${F.UNITS[f].join('|')})`).concat(got.clubs.filter((c) => !c.club).map((c) => `Which club is “${c.words}”, ${C.plural(c.n, 'shot')}? (--club "${c.words}=7i")`));
  if (got.who.length && !fix.who) ask.push(`Whose? ${got.who.map((w) => `${w.name} has ${w.n}`).join(', ')} (--who "Name")`);
  if (list.some((s) => !s.date)) ask.push('Which day? (--date YYYY-MM-DD)');
  if (list.some((s) => !s.device)) ask.push('Which launch monitor? (--device "SkyTrak")');
  console.log(ask.length ? `\nThe page will ask:\n${ask.map((a) => '  ' + a).join('\n')}` : '\nNothing for the page to ask.');
  if (!n) process.exit(1);
})().catch((e) => stop(e.stack));
