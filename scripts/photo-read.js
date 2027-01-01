#!/usr/bin/env node
// Reads photos of Toptracer's All shots list the way the page does (js/photo.js), for photos sent to Claude to check, or that the
// page couldn't read:
//   node scripts/photo-read.js --date 2026-12-06 [--of COPY.json] --out DIR PHOTO…
// It prints every shot, oldest first, and what it isn't sure of. DIR gets flat-1.png, flat-2.png… (each photo's list, laid flat, to
// check against), ask.png (only the numbers to check, up close) and toptracer-2026-12-06.csv, the shots with a ? after each number
// it isn't sure of. Put anything wrong right in that, and take the ?s out: then whoever's shots they are adds it on his own page
// (Stats → Sessions → Add shots from a file), which marks the balls of a range plan by itself. Nothing here can reach his page.
// --of: a copy of his page (Data & backup, Save a copy), when he's sent one, for which clubs he has.
// It never guesses the date. DIR is best outside the repo, which is public: never commit a photo.
// Needs Playwright (preinstalled in Claude's cloud sessions) to open the photos.
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');
const P = require('../js/photo.js');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const stop = (msg) => { console.error(msg); process.exit(1); };
const dayOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') || stop('--date YYYY-MM-DD: the day at the range (the screen doesn’t show it, so ask)');
const say = (s) => `${(C.clockTime(s.time) || 'no time').padStart(8)}  ${String(s.club).padEnd(6)} ${P.COLS.slice(2).map((c) => String(s[c.key] == null ? '–' : s[c.key]).padStart(6)).join('')}`;
// The shots as a file js/files.js reads: each column named with its unit, and a side said with its letter.
const HEADS = { time: 'Time', club: 'Club', carry_yds: 'Carry (yds)', total_yds: 'Total (yds)', ball_speed_mph: 'Ball speed (mph)', launch_deg: 'Launch angle (deg)', apex_ft: 'Apex (ft)', landing_deg: 'Landing angle (deg)', curve_ft: 'Curve (ft)', offline_ft: 'Offline (ft)' };
const cell = (k, v) => (v == null ? '' : /^(?:curve|offline)_ft$/.test(k) && v ? `${Math.abs(v)} ${v < 0 ? 'L' : 'R'}` : String(v));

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

async function read(photos, page0, date, out) {
  if (!photos.length || photos.some((f) => f.startsWith('--'))) stop(`Which photos? node scripts/photo-read.js --date 2026-12-06 --out DIR PHOTO…${photos.length ? ` (it doesn’t know ${photos.find((f) => f.startsWith('--'))})` : ''}`);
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
  const list = P.readList(pages, page0 && Object.assign({}, page0.clubs, (page0.equipment || {}).bag)), rows = list.rows.slice().reverse(), kept = rows.filter((r) => !P.leftOut(r)), ask = [], crops = [];
  kept.forEach((r) => r.cells.forEach((c, i) => {
    if (c.ok) return;
    const col = P.COLS[i], who = `${C.clockTime(r.cells[0].v)} ${r.cells[1].v}`, odd = c.why === 'odd' || c.why === 'short', f = r.from[0], [img, t] = imgs[f.page];
    const text = odd ? `${who}: do the numbers match the photo? ${say(P.toShots([r])[0]).trim().replace(/\s+/g, ' ')}` : `${who} ${col.key}: ${[c].concat(c.alts.filter((o) => o.p > 0.01)).slice(0, 4).map((o) => o.v).join(' or ')}?${c.why === 'digit' ? ' (a digit may be hidden)' : c.why === 'arrow' ? ' (the arrow isn’t clear)' : c.why === 'order' ? ' (doesn’t fit the times around it)' : ''}`;
    ask.push(text);
    crops.push(odd ? strip(img, t, 0.5, f.k + 0.5, Math.round(P.PX * 1.4), Math.round(P.PY * 1.4), 1.4, text) : strip(img, t, col.x, f.k + 0.5, Math.round(P.CW * 4), Math.round(P.PY * 3), 3, text));
  }));
  if (crops.length) await save('ask.png', crops);
  await browser.close();
  const shots = P.toShots(list.rows.filter((r) => !P.leftOut(r))); // (oldest first, as kept is)
  console.log(`\n${' '.repeat(17)}${['carry', 'total', 'mph', 'lnch', 'apex', 'land', 'curve', 'offl'].map((x) => x.padStart(6)).join('')}`);
  const notes = P.sessionNotes(list, pages.filter((p) => p.rows.length).length);
  shots.forEach((s) => console.log(say(s)));
  console.log(`\n${C.plural(shots.length, 'shot')}.\n${notes.map((n) => '  ' + n).join('\n')}`);
  list.mixed.forEach((m) => console.log(`  ✗ photos ${m.map((i) => i + 1).join(' and ')} cover the same minutes with different shots: two people’s?`));
  console.log(ask.length ? `\nTo check (ask.png):\n${ask.map((a) => '  ' + a).join('\n')}` : '\nSure of every number.');
  if (!shots.length) process.exit(1);
  const csv = path.join(out, `toptracer-${date}.csv`), keys = Object.keys(HEADS), unsure = (r, k) => { const c = r.cells[P.COLS.findIndex((q) => q.key === k)]; return c && !c.ok ? '?' : ''; };
  fs.writeFileSync(csv, [['Date'].concat(keys.map((k) => HEADS[k]))].concat(shots.map((s, i) => [date].concat(keys.map((k) => cell(k, s[k]) + unsure(kept[i], k))))).map((l) => l.join(',')).join('\n') + '\n');
  console.log(`\nWrote ${csv}. Check it against flat-1.png and the rest and take the ?s out, then: node scripts/file-read.js ${csv}`);
}

const date = opt('date'), of = opt('of'), out = opt('out') || path.join(require('os').tmpdir(), 'photo-read');
dayOk(date);
read(args, of ? JSON.parse(fs.readFileSync(of, 'utf8')) : null, date, out).catch((e) => stop(e.stack));
