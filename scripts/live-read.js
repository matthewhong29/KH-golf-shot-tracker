#!/usr/bin/env node
// Reads a screenshot (or a photo) of a launch monitor's screen the way the Game tab does, to check the reader
// against a real one (say, a Rapsodo screenshot Matthew sends). It finds the numbers by the names beside them
// and prints each with how sure it is, the shot they make, and the words it saw but has no use for: a name it
// should know goes in NAMES in js/live.js. A list of balls gets a line a row, with the one whose numbers those are:
// the last ball, when it's on the big tiles too or it's the only one there. (Otherwise one picture can't say which is
// the last, and those are the top row's: a round goes by which one comes in.) --out PICTURE.png draws what it found.
// Where it can't find a number, give its box in the picture's pixels (python3 scripts/swing-frames.py grid
// IMAGE shows them), as if he'd marked it by hand: carry=X,Y,W,H side=X,Y,W,H …, and units=side:ft,apex:yds.
// Needs Playwright. Usage: node scripts/live-read.js IMAGE [--out PICTURE.png] [carry=X,Y,W,H …] [units=side:ft,…]
'use strict';
const path = require('path');
const fs = require('fs');
const LV = require('../js/live.js');

const args = process.argv.slice(2), boxes = {}, units = {};
let file = '', out = '';
for (let i = 0; i < args.length; i++) {
  const m = /^(\w+)=(\d+),(\d+),(\d+),(\d+)$/.exec(args[i]), u = /^units=(.+)$/.exec(args[i]);
  if (args[i] === '--out') out = args[++i] || '';
  else if (m && LV.FIELD[m[1]]) boxes[m[1]] = m.slice(2).map(Number);
  else if (u) u[1].split(',').forEach((p) => { const [k, v] = p.split(':'); if (LV.FIELD[k]) units[k] = v; });
  else if (!file && fs.existsSync(args[i])) file = args[i];
  else { console.log(`Not understood: ${args[i]}`); process.exit(1); }
}
if (!file) { console.log('Usage: node scripts/live-read.js IMAGE [--out PICTURE.png] [carry=X,Y,W,H …] [units=side:ft,…]'); process.exit(1); }

(async () => {
  const { chromium } = require('playwright'), browser = await chromium.launch();
  try {
    const page = await browser.newPage(), js = (f) => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
    await page.setContent('<canvas></canvas>');
    for (const f of ['photo-net.js', 'photo.js', 'live-net.js', 'live.js']) await page.addScriptTag({ content: js(f) });
    const got = await page.evaluate(async ({ src, boxes, units }) => {
      const img = new Image();
      await new Promise((res, no) => { img.onload = res; img.onerror = () => no(new Error('the picture didn’t open: it has to be a PNG or a JPEG')); img.src = src; });
      const L = window.GolfLive, c = document.querySelector('canvas'), W = c.width = img.naturalWidth, H = c.height = img.naturalHeight, x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      const g = L.grey(x.getImageData(0, 0, W, H).data), f = L.find(g, W, H), at = L.placesFrom(f, g), rows = [], sure = {}, used = [], marks = [];
      const read = (id, p, u, hand) => {
        const q = L.cut(c, p), r = L.readPlace(q.g, q.w, q.h, q.p, W, H, q.s, id), v = r && r.v ? L.fieldValue(id, r.v, u, r.v.plus) : null, b = hand || (p.dw ? { x: (p.dx - p.dw / 2) * W, y: (p.dy - p.dh / 2) * H, w: p.dw * W, h: p.dh * H } : L.rectOf(p, W, H));
        if (v != null && r.p >= L.SURE) sure[id] = v;
        rows.push({ id, v, u, t: r ? r.t : '', p: r ? r.p : 0, sure: !!r && r.p >= L.SURE, box: [b.x, b.y, b.w, b.h], hand: !!hand });
        marks.push([b, r && r.p >= L.SURE ? '#22c17a' : '#ff9d2e', id]);
      };
      Object.keys(at.places).forEach((id) => { if (!at.places[id].guess && !boxes[id]) read(id, at.places[id], units[id] || at.units[id]); });
      Object.keys(boxes).forEach((id) => { const [bx, by, w, h] = boxes[id]; read(id, { x: bx / W, y: by / H, w: w / W, h: h / H }, units[id] || L.unitOf(id, ''), { x: bx, y: by, w, h }); });
      Object.keys(f.labels).forEach((id) => { f.labels[id].words.forEach((w) => used.push(w.t)); });
      const rest = f.pieces.filter((q) => (q.kind === 'word' || q.kind === 'other') && used.indexOf(q.t) < 0 && !L.nameOf(q.t) && /[A-Z]{3}/i.test(q.t)).map((q) => q.t);
      x.lineWidth = Math.max(2, W / 500); x.font = `700 ${Math.max(14, Math.round(W / 70))}px sans-serif`;
      marks.forEach(([b, col, id]) => { x.strokeStyle = x.fillStyle = col; x.strokeRect(b.x, b.y, b.w, b.h); x.fillText(id, b.x, b.y - 5); });
      const l = f.list, one = l && (l.last || l.rows.filter((r) => !r.not)[0]), list = l && {
        cols: l.cols.map((c) => c.id), tiles: Object.keys(L.listParts(f).tiles), last: !!l.last,
        rows: l.rows.map((r) => ({ not: !!r.not, one: r === one, of: l.cols.map((c) => { const v = r.of[c.id]; return !v ? '' : v.dash ? '–' : `${v.val.minus ? '-' : ''}${v.val.v.toFixed(v.val.dec)}${v.dir || v.val.dir || ''}${v.p >= L.SURE ? '' : '?'}`; }) }))
      };
      return { W, H, rows, sure, list, tall: f.tall, enough: L.enough(f), expecting: L.expecting(f), empty: Object.keys(f.labels).filter((id) => L.FIELD[id] && !f.at[id] && !boxes[id]), rest };
    }, { src: `data:${/\.png$/i.test(file) ? 'image/png' : 'image/jpeg'};base64,${fs.readFileSync(file).toString('base64')}`, boxes, units });
    const name = (id) => LV.FIELD[id].name, order = LV.FIELDS.map((f) => f.id), shown = {};
    got.rows.forEach((r) => { shown[r.id] = r.u; });
    console.log(`${path.basename(file)}: ${got.W}×${got.H}. ${got.enough ? 'A launch monitor’s screen, with a shot on it' : got.expecting ? 'The names are there, with no shot yet' : 'It doesn’t see a launch monitor’s numbers here'}`);
    got.rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).forEach((r) => {
      const sided = LV.FIELD[r.id].dir && r.v, n = r.v == null ? 0 : Math.round(Math.abs(r.v) / LV.factor(r.id, r.u) * 100) / 100;
      const v = r.v == null ? (LV.FIELD[r.id].dir && /\d/.test(r.t) ? 'no L or R' : 'not read') : `${!sided && r.v < 0 ? '-' : ''}${n}${r.u === '°' ? '' : ' '}${r.u}${sided ? (r.v < 0 ? ' left' : ' right') : ''}`;
      console.log(`  ${name(r.id).padEnd(17)} ${v.padEnd(14)} ${(r.sure ? 'sure' : 'NOT SURE') + ` ${Math.round(r.p * 100)}%`}  “${r.t}” at ${r.box.map(Math.round).join(',')}${r.hand ? ' (your box)' : ''}`);
    });
    if (got.list) {
      const l = got.list, cols = l.cols.map((id) => (LV.FIELD[id] ? name(id) : `(${id.slice(1)})`)), wide = cols.map((c, i) => Math.max(c.length, ...l.rows.map((r) => r.of[i].length)) + 2), line = (cells) => cells.map((c, i) => c.padStart(wide[i])).join('');
      console.log(`  a list${l.rows.length ? '' : ' with nothing on it yet'}${l.tiles.length ? `, with ${l.tiles.map((id) => name(id).toLowerCase()).join(', ')} on tiles` : ''}:`);
      console.log(`    ${line(cols)}`);
      l.rows.forEach((r) => console.log(`    ${line(r.of)}${r.not ? '   (not a ball)' : r.one ? `   ← read above${l.last ? ': the last ball' : ''}` : ''}`));
      if (l.rows.length && !l.last) console.log('    (which one’s the last can’t be told from one picture)');
    }
    if (got.tall && got.tall < 9) console.log(`  the words are only ${Math.round(got.tall)} pixels tall: too small to be sure of`);
    if (got.empty.length) console.log(`  named, but no number found: ${got.empty.map(name).join(', ')}`);
    if (got.rest.length) console.log(`  words it has no use for: ${got.rest.slice(0, 40).map((t) => `“${t}”`).join(', ')}`);
    const shot = LV.checkReading(got.sure);
    console.log(shot ? `  as a shot: ${LV.readingText(shot, shown)}${shot.left.length ? ` (left out, because they don’t go with the carry: ${shot.left.map(name).join(', ')})` : ''}` : '  no carry it’s sure of, so no shot');
    if (out) { fs.writeFileSync(out, Buffer.from((await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'))).split(',')[1], 'base64')); console.log(`  drawn on ${out}`); }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e.message.split('\n')[0]); process.exit(1); });
