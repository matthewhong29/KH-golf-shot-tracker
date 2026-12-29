#!/usr/bin/env node
// Reads photos of Toptracer's All shots list the way the page does (js/photo.js), for photos sent
// to Claude instead of added on a phone. Two steps, with a look at the photo between them:
//   node scripts/photo-read.js --player dad --date 2026-12-06 --out DIR PHOTO…
//     prints every shot, oldest first, and what it isn't sure of. DIR gets shots.json (put any
//     wrong number right there), flat-1.png, flat-2.png… (each photo's list, laid flat, to check
//     against) and ask.png (only the numbers to check, up close). When he hit a range plan that day
//     (range_plans in his file), it also says which step each ball was hit in and marks them in
//     shots.json: partial, swing and target_yds.
//   node scripts/photo-read.js --add DIR/shots.json [--bay 12] [--temp 64]
//     puts the shots in the player's data file as the page would: a new session, or the day's
//     Toptracer session when there is one, skipping any shot it has. Empty "ask" first, to say
//     each thing in it has been checked.
// It never guesses the date and never commits; DIR is best outside the repo (never commit a photo).
// Needs Playwright (preinstalled in Claude's cloud sessions) to open the photos.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js');
const P = require('../js/photo.js');
const PLAN = require('../js/plan.js');
const TIPS = require('../js/tips.js');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const stop = (msg) => { console.error(msg); process.exit(1); };
const players = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'players.json'), 'utf8')).players;
const fileOf = (id) => { const p = players.find((x) => x.id === id); return p ? path.join(ROOT, p.file) : stop(`--player: one of ${players.map((x) => x.id).join(', ')}`); };
const dayOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') || stop('--date YYYY-MM-DD: the day at the range (the screen doesn’t show it, so ask)');
const say = (s) => `${(C.clockTime(s.time) || 'no time').padStart(8)}  ${String(s.club).padEnd(6)} ${P.COLS.slice(2).map((c) => String(s[c.key] == null ? '–' : s[c.key]).padStart(6)).join('')}`;
const toptracer = (file, date) => file.sessions.find((s) => s.date === date && C.shortDevice(s.device) === 'Toptracer' && s.shots);

// Runs in the browser: one photo's pixels, at the size the reader was taught on.
async function pixels(url) {
  const im = new Image();
  im.src = url;
  await im.decode();
  const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(im, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let s = '';
  for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode.apply(null, d.subarray(i, i + 32768));
  return { w: c.width, h: c.height, b64: btoa(s) };
}
// Runs in the browser: pictures one under another, each with a line of text, as a PNG.
function sheet(items) {
  const W = Math.max(520, ...items.map((i) => i.w + 20)), c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = W; c.height = items.reduce((t, i) => t + i.h + 34, 10);
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.font = '18px sans-serif';
  let y = 10;
  items.forEach((i) => {
    const bin = atob(i.b64), d = x.createImageData(i.w, i.h);
    for (let p = 0, q = 0; p < d.data.length; p += 4, q += 3) { for (let k = 0; k < 3; k++) d.data[p + k] = bin.charCodeAt(q + k); d.data[p + 3] = 255; }
    x.fillStyle = '#111'; x.fillText(i.text, 10, y + 16); x.putImageData(d, 10, y + 22); y += i.h + 34;
  });
  return c.toDataURL('image/png').split(',')[1];
}

async function read(photos, player, date, out) {
  if (!photos.length) stop('Which photos? node scripts/photo-read.js --player dad --date 2026-12-06 --out DIR PHOTO…');
  const file = JSON.parse(fs.readFileSync(fileOf(player), 'utf8'));
  fs.mkdirSync(out, { recursive: true });
  const browser = await require('playwright').chromium.launch(), page = await browser.newPage();
  await page.setContent('<p>photos</p>');
  const save = async (name, items) => fs.writeFileSync(path.join(out, name), Buffer.from(await page.evaluate(sheet, items), 'base64'));
  const strip = (img, t, X, Y, w, h, zoom, text) => ({ text, w, h, b64: Buffer.from(Uint8Array.from(P.patch(img, t.H, X, Y, w, h, zoom), Math.round)).toString('base64') });
  const pages = [], imgs = [];
  for (let i = 0; i < photos.length; i++) {
    const bytes = fs.readFileSync(photos[i]), type = { '.png': 'png', '.webp': 'webp' }[path.extname(photos[i]).toLowerCase()] || 'jpeg';
    const px = await page.evaluate(pixels, `data:image/${type};base64,${bytes.toString('base64')}`).catch(() => stop(`${photos[i]} won’t open here (an iPhone HEIC needs changing to JPEG first)`));
    const img = { w: px.w, h: px.h, data: new Uint8ClampedArray(Buffer.from(px.b64, 'base64')) }, t = P.findTable(img), took = P.takenAt(new Uint8Array(bytes));
    const rows = P.rowsToTry(t).map((k) => P.readRow(img, t, k)).filter(Boolean), known = !rows.length || P.tenColumns(rows);
    rows.forEach((r) => { r.page = i; });
    console.log(`photo ${i + 1}: ${path.basename(photos[i])}, ${t && t.off ? `NOT READ: the photo cuts off the list’s ${t.off} side, so read it by eye` : !rows.length ? 'no list found' : known ? C.plural(rows.length, 'shot') : 'NOT READ: other columns than the ten it knows, or too much glare, so read it by eye'}${took ? `, taken ${took.date} ${took.time}${took.date === date ? '' : ` (not ${date}!)`}` : ''}`);
    if (rows.length) await save(`flat-${i + 1}.png`, [strip(img, t, 0.5, (rows[0].k + rows[rows.length - 1].k + 1) / 2, Math.round(P.PX * 1.4), Math.round(P.PY * 1.4 * (rows[rows.length - 1].k - rows[0].k + 1)), 1.4, `photo ${i + 1}`)]);
    pages.push({ rows: known ? rows : [] }); imgs.push([img, t]);
  }
  const list = P.readList(pages, Object.assign({}, file.clubs, (file.equipment || {}).bag)), rows = list.rows.slice().reverse(), kept = rows.filter((r) => !P.leftOut(r)), ask = [], crops = [];
  kept.forEach((r) => r.cells.forEach((c, i) => {
    if (c.ok) return;
    const col = P.COLS[i], who = `${C.clockTime(r.cells[0].v)} ${r.cells[1].v}`, odd = c.why === 'odd' || c.why === 'short', f = r.from[0], [img, t] = imgs[f.page];
    const text = odd ? `${who}: do the numbers match the photo? ${say(P.toShots([r])[0]).trim().replace(/\s+/g, ' ')}` : `${who} ${col.key}: ${[c].concat(c.alts.filter((o) => o.p > 0.01)).slice(0, 4).map((o) => o.v).join(' or ')}?${c.why === 'digit' ? ' (a digit may be hidden)' : c.why === 'arrow' ? ' (the arrow isn’t clear)' : c.why === 'order' ? ' (doesn’t fit the times around it)' : ''}`;
    ask.push(text);
    crops.push(odd ? strip(img, t, 0.5, f.k + 0.5, Math.round(P.PX * 1.4), Math.round(P.PY * 1.4), 1.4, text) : strip(img, t, col.x, f.k + 0.5, Math.round(P.CW * 4), Math.round(P.PY * 3), 3, text));
  }));
  if (crops.length) await save('ask.png', crops);
  await browser.close();
  const shots = P.toShots(list.rows.filter((r) => !P.leftOut(r)));
  console.log(`\n${' '.repeat(17)}${['carry', 'total', 'mph', 'lnch', 'apex', 'land', 'curve', 'offl'].map((x) => x.padStart(6)).join('')}`);
  const notes = P.sessionNotes(list, pages.filter((p) => p.rows.length).length), old = toptracer(file, date), plan = marked(file, player, date, old, shots);
  shots.forEach((s) => console.log(say(s) + (PLAN.ballWords(s, s.club) ? '   ' + PLAN.ballWords(s, s.club) : '')));
  if (plan) { console.log('\n' + plan.lines.join('\n')); if (plan.fits) notes.push('Which balls were the warm-up, half swings, wedge swings and combine balls comes from the range plan hit that day.'); }
  console.log(`\n${C.plural(shots.length, 'shot')}.\n${notes.map((n) => '  ' + n).join('\n')}`);
  list.mixed.forEach((m) => console.log(`  ✗ photos ${m.map((i) => i + 1).join(' and ')} cover the same minutes with different shots: two people’s?`));
  C.twinSessions(file.sessions.filter((s) => s !== old), shots).forEach((t) => console.log(`  ✗ the ${t.s.date} session already has ${t.same} of these`));
  if (old) console.log(`  The ${date} session has ${C.sessionShots(old).length} shots; ${C.newRows(C.sessionShots(old), shots, true).length} of these are new.`);
  console.log(ask.length ? `\nTo check (ask.png):\n${ask.map((a) => '  ' + a).join('\n')}` : '\nSure of every number.');
  const json = path.join(out, 'shots.json');
  fs.writeFileSync(json, `{\n  "player": ${JSON.stringify(player)}, "date": ${JSON.stringify(date)},\n  "ask": ${JSON.stringify(ask, null, 2).replace(/\n/g, '\n  ')},\n  "notes": ${JSON.stringify(notes, null, 2).replace(/\n/g, '\n  ')},\n  "shots": [\n${shots.map((s) => '    ' + JSON.stringify(s)).join(',\n')}\n  ]\n}\n`);
  console.log(`\nWrote ${json}. Check it against flat-1.png and the rest, then: node scripts/photo-read.js --add ${json}`);
}

// Marks the shots from the range plan he hit that day, when his file has one (js/plan.js, as the
// page's review does), and says how it was matched: { fits, lines }, or null when there's none.
function marked(file, player, date, old, shots) {
  const steps = PLAN.onDay(file.range_plans, date), had = old ? C.sessionShots(old) : [], fresh = C.newRows(had, shots, true), all = C.inTimeOrder(had.concat(fresh));
  if (!steps.length || !fresh.length) return null;
  const m = PLAN.marks(steps, all), drill = (k) => { const [id, i] = String(k).split(':'), f = ((TIPS[player] || TIPS.anyone).focus || []).find((x) => x.id === id); return f && f.drills[+i] ? f.drills[+i].name : ''; };
  const lines = [`The range plan he hit that day${m.fits ? '' : ' DOESN’T FIT these shots well, so none are marked: look at its steps against the times'}${m.clock ? ` (the range’s clock looks ${m.clock > 0 ? m.clock + ' min ahead' : -m.clock + ' min behind'})` : ''}:`];
  steps.forEach((s, j) => {
    const mine = all.filter((x, i) => m.at[i] === j), odd = Array.from(new Set(mine.map((x) => x.club))).filter((c) => s.kind !== 'target' && s.kind !== 'warm' && c !== s.club);
    lines.push(`  ${s.from}–${s.to}  ${PLAN.name(s, (c) => C.clubName(c), drill)}: ${C.plural(mine.length, 'ball')}${mine.length === s.balls ? '' : ` (planned ${s.balls})`}${odd.length ? `  ✗ the screen says ${odd.join(', ')}: ask` : ''}`);
  });
  const none = all.filter((x, i) => m.at[i] < 0 && fresh.indexOf(x) >= 0).length;
  if (none) lines.push(`  ${C.plural(none, 'ball')} in no step, left as full swings`);
  if (m.fits) all.forEach((x, i) => { if (fresh.indexOf(x) >= 0) Object.assign(x, PLAN.label(steps[m.at[i]], x.club)); });
  return { fits: m.fits, lines };
}

function add(json, bay, temp) {
  const j = JSON.parse(fs.readFileSync(json, 'utf8')), at = fileOf(j.player), text = fs.readFileSync(at, 'utf8'), file = JSON.parse(text);
  dayOk(j.date);
  if (j.ask.length) stop(`Still to check:\n${j.ask.map((a) => '  ' + a).join('\n')}\nPut any wrong number right in ${json}, then empty its "ask" list.`);
  const old = toptracer(file, j.date), full = (s) => Object.assign({ time: null, club: null, carry_yds: null, total_yds: null, ball_speed_mph: null, launch_deg: null, apex_ft: null, landing_deg: null, hang_time_s: null, curve_ft: null, offline_ft: null }, s);
  let id = old ? old.id : `${j.date}-toptracer`;
  for (let k = 2; !old && file.sessions.some((s) => s.id === id); k++) id = `${j.date}-toptracer-${k}`;
  const shots = j.shots.map(full), place = String(bay || '').trim(), n = /^\d{1,3}$/.test(place);
  const s = Object.assign({ id, date: j.date, date_note: 'Date given with the photos; times are the range screen’s local times.', device: 'Toptracer Range' }, place ? (n ? { bay: +place } : { location: place }) : {}, temp ? { temp_f: Math.round(+temp) } : {},
    { shot_level_data: true, metrics_not_available: ['club_speed_mph', 'smash_factor', 'spin_rpm'], notes: j.notes, coaching_notes: [], shots });
  const why = C.fileTrouble(s);
  if (why) stop(why);
  const next = C.putSessions(file, [old ? { id, edit: { added: shots } } : { id, session: s }]);
  if (!next) { console.log('The file has every one of these shots already.'); return; }
  fs.writeFileSync(at, JSON.stringify(next, null, 2) + (text.endsWith('\n') ? '\n' : ''));
  const was = old ? C.sessionShots(old).length : 0, now = C.sessionShots(next.sessions.find((x) => x.id === id)).length;
  console.log(`✓ ${now - was} shots added to ${path.basename(at)}, session ${id} (${now} in all). Now: node scripts/check-data.js && node tests/core.test.js`);
}

const json = opt('add');
if (json) add(json, opt('bay'), opt('temp'));
else {
  const player = opt('player'), date = opt('date'), out = opt('out') || path.join(require('os').tmpdir(), 'photo-read');
  fileOf(player); dayOk(date);
  read(args, player, date, out).catch((e) => stop(e.stack));
}
