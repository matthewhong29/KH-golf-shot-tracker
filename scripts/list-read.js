#!/usr/bin/env node
// Reads photos or screenshots of any launch monitor's shot list the way the page does (js/list.js), for ones sent to Claude
// instead of added on a phone. (Toptracer's All shots list on a range's own screen is photo-read.js's.) Two steps, with a look
// at the pictures between them:
//   node scripts/list-read.js [--player dad] [--out DIR] PHOTO…
//     prints what's in each picture, which column each number came from, every shot, and what it isn't sure of. DIR gets
//     shots.csv, the list as the screen has it with a ? after each of those (shots-2.csv and on, for lists laid out
//     another way), and ask.png, each of them up close. Put anything wrong right in shots.csv, and take the ?s out.
//   node scripts/file-read.js --player dad --add --photos 3 --date 2026-12-20 --device "SkyTrak" DIR/shots.csv
//     adds them as the page would, and asks what it asks of a file (--photos: how many pictures they came from).
// It never guesses and changes nothing. DIR is best outside the repo, which is public: never commit a picture.
// Needs Playwright (preinstalled in Claude's cloud sessions) to open them.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js'), LIVE = require('../js/live.js'), LIST = require('../js/list.js'), F = require('../js/files.js'), PHOTO = require('../js/photo.js');
const { show } = require('./file-read.js');
const args = process.argv.slice(2);
const take = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const stop = (msg) => { console.error(msg); process.exit(1); };

// Runs in the browser: opens picture i, and says how big it is.
async function opened([i, url]) {
  const im = new Image();
  im.src = url;
  await im.decode();
  (window.ims = window.ims || [])[i] = im;
  return { W: im.naturalWidth, H: im.naturalHeight };
}
// Runs in the browser: picture i's pixels as the page takes them, or a part of it closer up (near: js/list.js's closer).
function pixels([i, near]) {
  const im = window.ims[i], W = im.naturalWidth, H = im.naturalHeight, q = near || { k: 1, x0: 0, y0: 0, x1: 1, y1: 1 }, k = Math.min(1, q.k * Math.min(1, 2000 / Math.max(W, H)));
  const x0 = Math.floor(q.x0 * W), y0 = Math.floor(q.y0 * H), sw = Math.ceil(q.x1 * W) - x0, sh = Math.ceil(q.y1 * H) - y0, c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(im, x0, y0, sw, sh, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let s = '';
  for (let j = 0; j < d.length; j += 32768) s += String.fromCharCode.apply(null, d.subarray(j, j + 32768));
  return { w: c.width, h: c.height, k, x: x0, y: y0, b64: btoa(s) };
}
// Runs in the browser: bits of the pictures one under another, each with a line of text, as a PNG.
function sheet(items) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), Z = 40;
  const at = items.map((q) => { const l = q.x1 - q.x0, t = Math.max(8, q.y1 - q.y0), z = Math.min(Z / t, 880 / (l + 2 * t)); return { z, w: Math.min(900, l * z + 9 * Z), h: 2.2 * Z }; });
  c.width = Math.max(560, ...at.map((q) => q.w + 20)); c.height = at.reduce((t, q) => t + q.h + 36, 10);
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.font = '18px sans-serif'; x.imageSmoothingQuality = 'high';
  let y = 10;
  items.forEach((q, i) => {
    const { z, w, h } = at[i], im = window.ims[q.i], cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, a = Math.max(0, cx - w / z / 2), b = Math.max(0, cy - h / z / 2), A = Math.min(im.naturalWidth, cx + w / z / 2), B = Math.min(im.naturalHeight, cy + h / z / 2);
    x.fillStyle = '#111'; x.fillText(q.text, 10, y + 18);
    x.drawImage(im, a, b, A - a, B - b, 10 + (a - cx) * z + w / 2, y + 26 + (b - cy) * z + h / 2, (A - a) * z, (B - b) * z);
    x.strokeStyle = '#0b7a4b'; x.lineWidth = 3;
    x.strokeRect(10 + w / 2 - ((q.x1 - q.x0) / 2) * z - 8, y + 26 + h / 2 - ((q.y1 - q.y0) / 2) * z - 8, (q.x1 - q.x0) * z + 16, (q.y1 - q.y0) * z + 16);
    y += h + 36;
  });
  return c.toDataURL('image/png').split(',')[1];
}

(async () => {
  const id = take('player'), out = take('out'), players = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'players.json'), 'utf8')).players, p = players.find((q) => q.id === id);
  if (id && !p) stop(`--player: one of ${players.map((q) => q.id).join(', ')}`);
  if (!args.length || args.some((q) => q.startsWith('--'))) stop(`Which pictures? node scripts/list-read.js --out DIR PHOTO…${args.length ? ` (it doesn’t know ${args.find((q) => q.startsWith('--'))})` : ''}`);
  const data = p ? JSON.parse(fs.readFileSync(path.join(ROOT, p.file), 'utf8')) : {}, bag = (data.equipment || {}).bag || {}, known = {};
  Object.keys(data.clubs || {}).concat(Object.keys(bag)).forEach((c) => { known[c] = true; });
  const browser = await require('playwright').chromium.launch(), page = await browser.newPage(), pics = [], likes = [];
  await page.setContent('<p>pictures</p>');
  // each picture by itself, then any with no names over its numbers again, by the others' (a list scrolled on)
  const look = async (q, i) => {
    const bits = async (near) => { const d = await page.evaluate(pixels, [i, near || null]); return Object.assign(d, { g: LIVE.grey(Buffer.from(d.b64, 'base64')) }); }, a = await bits();
    q.k = a.k;
    q.likes = likes.length;
    let o = LIST.read(a.g, a.w, a.h, { room: 1 / a.k, like: likes });
    if (o.closer) { const b = await bits(o.closer); o = LIST.read(b.g, b.w, b.h, { part: { x: b.x * a.k, y: b.y * a.k, k: b.k / a.k, W: a.w, H: a.h }, like: likes }); }
    q.out = Object.assign(o, { id: i + 1 });
    if (o.ok && o.like) likes.push(o.like);
  };
  for (const [i, f] of args.entries()) {
    const bytes = fs.readFileSync(f), type = { '.png': 'png', '.webp': 'webp' }[path.extname(f).toLowerCase()] || 'jpeg', q = { name: path.basename(f), taken: PHOTO.takenAt(new Uint8Array(bytes)) };
    await page.evaluate(opened, [i, `data:image/${type};base64,${bytes.toString('base64')}`]).catch(() => stop(`${f} won’t open here (an iPhone HEIC needs changing to JPEG first)`));
    pics.push(q);
    await look(q, i);
  }
  for (const [i, q] of pics.entries()) if (!q.out.ok && q.likes < likes.length) await look(q, i);
  pics.forEach((q, i) => console.log(`picture ${i + 1}: ${q.name}, ${q.out.ok ? `${C.plural(q.out.rows.filter((r) => !r.sum).length, 'shot')} ${q.out.one ? 'on a screen with one shot on it' : q.out.level ? 'in a screenshot' : 'in a photo'}${q.out.part ? ', without their carry' : ''}` : q.out.bare ? 'NOT READ: numbers with no names over them (the rest of a list, scrolled down? It needs the top of it too)' : 'NOT READ: no list with names it knows over its numbers'}${q.taken ? `, taken ${q.taken.date} ${q.taken.time}` : ''}`));

  const lists = LIST.join(pics.map((q) => q.out).filter((o) => o.ok)).map((j) => LIST.settle(j, known)), now = new Date();
  const tables = lists.map((l) => LIST.table(l)), got = F.read(tables.map((rows, i) => ({ id: `l${i}`, name: '', rows })), { bag, today: [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-'), fix: {} });
  lists.forEach((l) => LIST.check(l, got));
  // what each column of a list was taken for ('' when it isn't used), and what isn't sure in a row: { q, k (which field), say }
  const fields = (l) => l.cols.map((c) => { const q = got.cols.find((x) => x.raw === c.raw); return !q || q.field === 'ignore' ? '' : q.field; });
  const unsure = (l, r) => { const f = fields(l); return (r.club && !r.club.ok ? [{ q: r.club, k: 'club', say: 'club' }] : []).concat(r.cells.map((q, j) => ({ q, k: f[j], say: l.cols[j].raw, j })).filter((x) => x.k && !/^(?:club|date|nth)$/.test(x.k) && !x.q.ok)); };
  const rowOf = new Map(), ask = [], crops = [];
  const crop = (q, b, text) => { const k = pics[q.pg - 1].k; crops.push({ i: q.pg - 1, x0: b.x0 / k, x1: b.x1 / k, y0: b.y0 / k, y1: b.y1 / k, text: `${text}${pics.length > 1 ? ` · picture ${q.pg}` : ''}` }); };
  lists.forEach((l) => l.rows.forEach((r) => rowOf.set(r.key, { l, r })));
  show(got, F.sessions(got.shots, '', ''), { mark: (x, k) => { const at = rowOf.get(x.from); return !!at && unsure(at.l, at.r).some((u) => u.k === k); } });
  lists.forEach((l) => {
    l.lost.forEach((q) => console.log(`✗ picture ${q.pg}: a column goes off its ${q.side > 0 ? 'right' : 'left'} side${q.name ? ` (${q.name})` : ''}, so it’s left out`));
    if (l.cut) console.log(`✗ ${C.plural(l.cut, 'row')} cut off by a picture’s edge, so left out`);
    if (l.twice) console.log(`${C.plural(l.twice, 'shot')} in more than one picture, counted once`);
    l.rows.filter((r) => !r.sum).forEach((r, n) => {
      const x = got.shots.find((q) => q.from === r.key), name = `${x && C.isNum(x.nth) ? `shot ${x.nth}` : `row ${n + 1}`}${x && x.time ? ` ${C.clockTime(x.time)}` : ''}${x && x.club ? ` ${x.club}` : ''}`, all = unsure(l, r);
      all.forEach((u) => {
        const on = u.q.ln ? u.q : r.cells.find((c) => c.ln), text = `${name}, ${u.say}: ${[u.q].concat((u.q.alts || []).filter((o) => o.p > 0.01)).slice(0, 4).map((o) => o.t || 'blank').join(' or ')}?${u.q.why === 'range' ? ' (it can’t be that)' : u.q.why === 'short' ? ' (part of it may be hidden)' : ''}`;
        ask.push(text);
        if (on) crop(on, on.ln, text);
      });
      if (!r.odd || all.length) return;
      const seen = r.odd.map((j) => r.cells[j]).filter((q) => q.ln && q.pg === r.cells[r.odd[0]].pg), text = `${name}: these don’t usually go together (${r.odd.map((j) => `${l.cols[j].raw} ${r.cells[j].t}`).join(', ')}). Do they match the picture?`;
      ask.push(text);
      if (seen.length) crop(seen[0], { x0: Math.min(...seen.map((q) => q.ln.x0)), x1: Math.max(...seen.map((q) => q.ln.x1)), y0: Math.min(...seen.map((q) => q.ln.y0)), y1: Math.max(...seen.map((q) => q.ln.y1)) }, `${name}: do they match?`);
    });
  });
  console.log(ask.length ? `\nNot sure of:\n${ask.map((a) => '  ' + a).join('\n')}` : lists.length ? '\nSure of every number.' : '');
  if (out && lists.length) {
    const cell = (t) => (/[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t), files = lists.map((l, i) => path.join(out, `shots${i ? `-${i + 1}` : ''}.csv`));
    fs.mkdirSync(out, { recursive: true });
    lists.forEach((l, i) => {
      const head = tables[i][tables[i].findIndex((t) => t.from) - 1], off = head.length - l.cols.length;
      const say = (t) => {
        const r = t.from && rowOf.get(t.from).r, open = r && !r.sum ? unsure(l, r) : [], odd = (r && !open.length && r.odd) || [];
        return t.map((v, j) => {
          const k = j - off, club = k < 0 ? head[j] === 'Club' : l.cols[k].kind === 'club';
          return cell(String(v)) + (open.some((u) => (club ? u.k === 'club' : u.j === k && k >= 0)) || odd.indexOf(k) >= 0 ? '?' : '');
        });
      };
      fs.writeFileSync(files[i], tables[i].map((t) => say(t).join(',')).join('\n') + '\n');
    });
    if (crops.length) fs.writeFileSync(path.join(out, 'ask.png'), Buffer.from(await page.evaluate(sheet, crops), 'base64'));
    console.log(`\nWrote ${files.join(', ')}${crops.length ? ` and ${path.join(out, 'ask.png')}` : ''}. Check every row against the pictures and take the ?s out, then:\n  node scripts/file-read.js --player ${id || 'dad'} --add --photos ${pics.filter((q) => q.out.ok).length} --date YYYY-MM-DD --device "…" ${files.join(' ')}`);
  }
  await browser.close();
  if (!lists.length) process.exit(1);
})().catch((e) => stop(e.stack));
