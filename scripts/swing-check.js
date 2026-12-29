#!/usr/bin/env node
// Checks swing videos (Practice → Swing) end to end in a browser, with the made-up video in
// tests/fixtures (two swings drawn by a program): stepping, holding, dragging and playing it, marking
// the moments and the tempo they give, drawing and zooming, keeping it on this phone and finding it
// again, two side by side, the shot it was, and what happens with no sound, slow motion, a video that
// won't open, a private window, a full phone, Back with a swing not kept, and another player. In every
// one: nothing is ever sent anywhere. Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/swing-check.js [dir for screenshots]   (PORT=8815 to choose the port, ONLY=back
// for the checks with that in their name)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const S = require('../js/swing.js'), { ours, asking } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`;
const OUT = process.argv[2] || '';
const FILM = path.join(ROOT, 'tests', 'fixtures', 'swing.mp4');
// What's in it, by frame (30 a second): filmed 2026-12-20 at 11:57:02, 8.6 s apart.
const TRUE = [{ start: 33, top: 57, hit: 64.5 }, { start: 162, top: 190.5, hit: 199.5 }];
// The frames marked on each, and the tempo they come to.
const MARKS = [{ start: 33, top: 57, hit: 65, says: '3 to 1', times: '0.80 s back, 0.27 s down' }, { start: 162, top: 190, hit: 200, says: '2.8 to 1', times: '0.93 s back, 0.33 s down' }];
const DAY = '2026-12-20', SESSION = `${DAY}-toptracer`;
const KEYS = ['time', 'club', 'carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'curve_ft', 'offline_ft'];
const SHOTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'range-screen.json'), 'utf8')).shots.map((line, i) => {
  const x = { id: `${SESSION}-${String(i + 1).padStart(3, '0')}` };
  line.split(' ').forEach((v, k) => { x[KEYS[k]] = k < 2 ? v : +v; });
  return x;
});
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 400)}`}`); } }
async function until(fn, ms = 6000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 40))) if (await fn()) return true; return false; }

// The same film with its sound taken out, and played four times slower as a phone's slow motion is.
function mute() { const b = fs.readFileSync(FILM), at = b.lastIndexOf('trak', b.indexOf('soun')); b.write('free', at, 'latin1'); return b; }
function slowed() {
  const b = mute(), scale = (type) => { const at = b.indexOf(type) + 4, o = at + (b[at] ? 20 : 12); b.writeUInt32BE(b.readUInt32BE(o) / 4, o); };
  scale('mvhd'); scale('mdhd'); // (the picture's own track comes first)
  return b;
}
const file = (name, buffer) => ({ name, mimeType: 'video/mp4', buffer });

// A phone: its own storage, with a range session of made-up shots from the day it was filmed.
async function phone(browser, { player = 'dad', width = 390, height = 844, init = null, ctx = null } = {}) {
  const touch = width < 1000;
  const c = ctx || await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: touch, hasTouch: touch });
  const p = await c.newPage(), errors = [], sent = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|ERR_ABORTED/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => d.accept());
  p.on('request', (r) => { if (asking(r)) return; if (r.method() !== 'GET' || r.postData() || !/^(blob:|data:)/.test(r.url()) && r.url().indexOf(BASE) !== 0 && !/fonts\.(googleapis|gstatic)\.com/.test(r.url())) sent.push(r.method() + ' ' + r.url().slice(0, 120)); });
  if (!ctx) {
    await c.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
    await c.route(new RegExp(`localhost:${PORT}/data/dad_golf_data\\.json`), (r) => {
      const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'dad_golf_data.json'), 'utf8'));
      d.sessions = d.sessions.filter((s) => s.date !== DAY).concat({ id: SESSION, date: DAY, device: 'Toptracer Range', shot_level_data: true, metrics_not_available: [], notes: [], shots: SHOTS });
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) });
    });
    await ours(c);
    if (init) await c.addInitScript(init);
  }
  await p.goto(`${BASE}?player=${player}#tips`);
  await p.click('[data-action="practice-view"][data-view="swing"]');
  await p.waitForSelector('#fvCard');
  // done: with it closed, or left as it is (keep) for the next page on the same phone
  p.done = async (keep) => { ok(!errors.length, 'no errors on the page', errors); ok(!sent.length, 'nothing was sent anywhere', sent); await p.close(); if (!keep) await c.close(); };
  p.phone = c;
  return p;
}
const text = (p, q) => p.locator(q).first().textContent({ timeout: 3000 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const act = (p, name, v) => p.click(`#fv [data-action="${name}"]${v === undefined ? '' : `[data-v="${v}"]`}`);
const at = async (p) => +(await p.getAttribute('#fvBar', 'aria-valuenow'));
// Opens a video and waits until it's been listened to (and what it's looking for has been found).
async function open(p, f = FILM) {
  await p.setInputFiles('#fvFile', f);
  await p.waitForSelector('#fvWait', { state: 'hidden' });
  await p.waitForFunction(() => !/Listening/.test(document.querySelector('#fvSay').textContent));
}
// To a frame, by the step buttons.
async function to(p, frame) {
  await p.evaluate((n) => { const d = n - document.querySelector('#fvBar').getAttribute('aria-valuenow'); for (let i = 0; i < Math.abs(d); i++) document.querySelector(`#fv [data-action="fv-step"][data-v="${d < 0 ? -1 : 1}"]`).click(); }, frame);
}
async function mark(p, k, frame) { await p.waitForFunction(() => !/Looking for/.test(document.querySelector('#fvSay').textContent)); await to(p, frame); await act(p, 'fv-mom', k); }
async function markAll(p, m) { for (const k of ['hit', 'top', 'start']) await mark(p, k, m[k]); }
async function keep(p, { club, view, note } = {}) {
  await p.click('#fvKeepBtn');
  if (club) await p.selectOption('#fvClub', club);
  if (view && !(await p.locator(`[data-action="fv-view"][data-v="${view}"][aria-pressed="true"]`).count())) await act(p, 'fv-view', view); // (chosen already for a second swing in the same video)
  if (note) await p.fill('#fvNote', note);
  await act(p, 'fv-save');
  return until(async () => /Kept/.test(await text(p, '#fvKeepBtn')) && !(await p.locator('.fv-sheet').count()));
}
const shut = async (p) => { await act(p, 'fv-close'); await p.waitForSelector('#fv', { state: 'detached' }); };
// What's in the phone's store.
const store = (p) => p.evaluate(() => new Promise((yes) => {
  const r = indexedDB.open('golfTracker.swings');
  r.onerror = () => yes(null);
  r.onsuccess = () => {
    const d = r.result, t = d.transaction(['swings', 'videos'], 'readonly'), a = t.objectStore('swings').getAll(), b = t.objectStore('videos').getAll();
    t.oncomplete = () => { d.close(); yes({ swings: a.result, videos: b.result.map((v) => ({ id: v.id, size: v.blob.size })) }); };
  };
}));
const snap = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png') }); };
const near = (a, b, by) => Math.abs(a - b) <= by;

const CHECKS = {
  async 'stepping, moments and tempo'(b) {
    const p = await phone(b), t = TRUE[0];
    ok(/Your videos stay on this phone/.test(await text(p, '#fvCard')) && await p.locator('.fv-item').count() === 0, 'the card says where they stay, with none yet');
    await open(p);
    const i = await at(p), first = near(i, t.hit, 1.6);
    ok(first || near(i, TRUE[1].hit, 1.6), 'it goes to a strike it hears', i);
    ok(/^Strike [12] of 2/.test(await text(p, '#fvNext')), 'and says there are two', await text(p, '#fvNext'));
    if (!first) await p.click('#fvNext');
    ok(await until(async () => near(await at(p), t.hit, 1.6)) && /^Strike 1 of 2/.test(await text(p, '#fvNext')), 'the button goes to the other one', [await at(p), await text(p, '#fvNext')]);
    await to(p, 185);
    ok(/^Strike 2 of 2/.test(await text(p, '#fvNext')), 'and which one it says follows him', await text(p, '#fvNext'));
    await to(p, 65);
    await snap(p, 'swing-open');
    // every way of moving it
    await to(p, 60);
    ok(await at(p) === 60, 'one frame a tap', await at(p));
    const step = await p.locator('#fv [data-action="fv-step"][data-v="1"]').boundingBox(), view = await p.locator('#fvView').boundingBox();
    await p.mouse.move(step.x + 20, step.y + 20); await p.mouse.down(); await p.waitForTimeout(1100); await p.mouse.up();
    const held = await at(p); await p.waitForTimeout(200);
    ok(held > 63 && await at(p) === held, 'held down, the button keeps stepping, and stops when it’s let go', [held, await at(p)]);
    await to(p, 60);
    await p.mouse.move(view.x + 200, view.y + 200); await p.mouse.down(); await p.mouse.move(view.x + 165, view.y + 204, { steps: 4 }); await p.mouse.move(view.x + 130, view.y + 204, { steps: 4 }); await p.mouse.up();
    ok(await at(p) === 50, 'a finger across the picture moves it a frame every 7 pixels', await at(p));
    await p.focus('#fvBar'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('PageUp'); await p.keyboard.press('ArrowLeft');
    ok(await at(p) === 60, 'and so do the arrow keys', await at(p));
    const bar = await p.locator('#fvBar').boundingBox();
    await p.mouse.click(bar.x + 14 + (bar.width - 28) / 2, bar.y + bar.height / 2);
    ok(near(await at(p), 135, 2), 'the middle of the bar is the middle of the film', await at(p));
    ok(await until(async () => near(await p.evaluate(() => document.querySelector('#fvView video').currentTime) * 30, await at(p) + 0.5, 0.6)), 'and the picture is the frame it says');
    // impact by its sound, then where the look at the picture takes him
    await p.click('#fvNext'); await p.click('#fvNext');
    if (!near(await at(p), t.hit, 2)) await p.click('#fvNext');
    await act(p, 'fv-mom', 'hit');
    await p.waitForFunction(() => /tap Top/.test(document.querySelector('#fvSay').textContent));
    ok(near(await at(p), t.top, 3), 'after Impact it takes him to about the top', await at(p));
    await act(p, 'fv-mom', 'top');
    await p.waitForFunction(() => /tap Start/.test(document.querySelector('#fvSay').textContent));
    ok(near(await at(p), t.start, 6), 'and after the top, to about the start', await at(p));
    await to(p, 80); await act(p, 'fv-mom', 'start');
    ok(/The start comes before/.test(await text(p, '#toast')) && !(await p.locator('.fv-tempo').count()), 'a start after impact is refused, and it says why', await text(p, '#toast'));
    await to(p, MARKS[0].start); await act(p, 'fv-mom', 'start');
    // each put exactly where it was, and the tempo
    for (const k of ['hit', 'top', 'start']) {
      await act(p, 'fv-mom', k);
      if (await at(p) !== MARKS[0][k]) { await to(p, MARKS[0][k]); ok(await p.locator('#fvMove').isVisible(), 'a moment he goes to and steps off can be moved'); await p.click('#fvMove'); }
    }
    ok((await text(p, '.fv-tempo')) === MARKS[0].says + MARKS[0].times, 'the tempo is the film’s', await text(p, '.fv-tempo'));
    ok(/−1\.07 s/.test(await text(p, '.fv-mom[data-v="start"]')) && /−0\.27 s/.test(await text(p, '.fv-mom[data-v="top"]')), 'the times count from impact', await text(p, '#fvRow'));
    await snap(p, 'swing-tempo');
    // playing: this swing goes round; stopped, it's on the frame that shows
    await act(p, 'fv-speed'); await act(p, 'fv-play');
    ok(/^½×/.test(await text(p, '#fvSpeed')) && await p.evaluate(() => document.querySelector('#fvView video').playbackRate) === 0.5, 'half speed');
    const seen = [];
    for (let k = 0; k < 22; k++) { seen.push(await p.evaluate(() => document.querySelector('#fvView video').currentTime)); await p.waitForTimeout(130); }
    ok(Math.min(...seen) > 0.6 && Math.max(...seen) < 3.6 && new Set(seen.map((x) => x.toFixed(2))).size > 8, 'it plays just this swing', seen);
    await act(p, 'fv-play');
    const stop = await at(p);
    ok(await until(async () => near(await p.evaluate(() => document.querySelector('#fvView video').currentTime) * 30, stop + 0.5, 0.6)), 'and stops on the frame it says', stop);
    await act(p, 'fv-speed'); await act(p, 'fv-speed'); await act(p, 'fv-speed');
    // the sheet, and a picture of it
    await p.click('.fv-tempo');
    ok(/3 to 1/.test(await text(p, '.fv-sheet')) && /a frame either way/.test(await text(p, '.fv-sheet')) && await p.locator('[data-action="fv-slow"][data-v="1"][aria-pressed="true"]').count() === 1, 'its sheet says how far to trust it, and that it’s at normal speed');
    await act(p, 'fv-pic');
    await p.waitForSelector('.fv-made');
    const size = await p.evaluate(() => { const i = document.querySelector('.fv-made'); return [i.naturalWidth, i.naturalHeight]; });
    ok(size[0] === 1200 && size[1] > 500, 'a picture of the four moments', size);
    const [dl] = await Promise.all([p.waitForEvent('download'), act(p, 'fv-savepic')]);
    ok(dl.suggestedFilename() === `swing-dad-${DAY}.jpg`, 'saved under his name and the day', dl.suggestedFilename());
    if (OUT) await dl.saveAs(path.join(OUT, 'swing-picture.jpg'));
    await p.done();
  },

  async 'drawing and zooming'(b) {
    const p = await phone(b);
    await open(p);
    await act(p, 'fv-mode', 'lines');
    const v = await p.locator('#fvView').boundingBox(), kept = async () => (await store(p)).swings[0].lines;
    // the video's own pixels at a place on the screen (270 × 480, fitted to its room)
    const k0 = Math.min(v.width / 270, v.height / 480), px = (x, y) => [(x - v.x - (v.width - 270 * k0) / 2) / k0, (y - v.y - (v.height - 480 * k0) / 2) / k0];
    const drag = async (a, c) => { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, { steps: 3 }); await p.mouse.move(...c, { steps: 3 }); await p.mouse.up(); };
    const mid = [v.x + v.width / 2, v.y + v.height / 2], frame = await at(p);
    await act(p, 'fv-tool', 'line');
    await drag([mid[0] - 60, mid[1] + 80], [mid[0] + 40, mid[1] - 60]);
    ok(await p.locator('.fv-ink .m-line, .fv-ink line').count() > 0 && await at(p) === frame, 'a line where he drew it, on the frame he was on');
    ok(await keep(p), 'kept');
    let got = await kept(), a = px(mid[0] - 60, mid[1] + 80), c = px(mid[0] + 40, mid[1] - 60);
    ok(got.length === 1 && got[0].type === 'line' && near(got[0].from[0], a[0], 1) && near(got[0].from[1], a[1], 1) && near(got[0].to[0], c[0], 1) && near(got[0].to[1], c[1], 1), 'in the video’s own pixels', got);
    // its end moved, then all of it, then its colour; each saved by itself
    await drag([mid[0] + 40, mid[1] - 60], [mid[0] + 60, mid[1] - 90]);
    ok(await until(async () => { const l = (await kept())[0], e = px(mid[0] + 60, mid[1] - 90); return near(l.to[0], e[0], 1) && near(l.to[1], e[1], 1) && near(l.from[0], a[0], 1); }), 'one end pulled somewhere else', await kept());
    await drag([mid[0], mid[1] - 5], [mid[0] + 21, mid[1] - 5]);
    ok(await until(async () => near((await kept())[0].from[0], a[0] + 21 / k0, 1)), 'the whole line moved', await kept());
    await act(p, 'fv-kind', 'fix');
    ok(await until(async () => (await kept())[0].kind === 'fix'), 'and turned green');
    await act(p, 'fv-undo'); await act(p, 'fv-undo');
    ok(await until(async () => { const l = (await kept())[0]; return l.kind === 'ref' && near(l.from[0], a[0], 1); }), 'undo goes back a step at a time', await kept());
    // two fingers: closer in, about where they are, and a circle drawn there lands where it's drawn
    const cdp = await p.phone.newCDPSession(p), fingers = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await fingers('touchStart', [[mid[0] - 30, mid[1]], [mid[0] + 30, mid[1]]]);
    for (let i = 1; i <= 6; i++) await fingers('touchMove', [[mid[0] - 30 - i * 10, mid[1]], [mid[0] + 30 + i * 10, mid[1]]]);
    await fingers('touchEnd', []);
    const z = await p.evaluate(() => +/scale\(([\d.]+)\)/.exec(document.querySelector('.fv-pic').style.transform)[1]);
    ok(near(z, 3, 0.05) && await p.locator('#fvFit').isVisible() && await at(p) === frame, 'three times closer, still on the same frame', z);
    await act(p, 'fv-tool', 'circle');
    await drag(mid, [mid[0] + 60, mid[1]]);
    ok(await until(async () => { const m = (await kept())[1], o = px(...mid); return m && m.type === 'circle' && near(m.at[0], o[0], 1) && near(m.at[1], o[1], 1) && near(m.r, 60 / k0 / z, 1); }), 'a circle drawn while it’s zoomed', await kept());
    await snap(p, 'swing-zoomed');
    // zoomed in, one finger moves the picture instead
    const was = await p.evaluate(() => document.querySelector('.fv-pic').style.transform);
    await p.mouse.click(v.x + 12, v.y + 12); // (lets go of the circle)
    await drag([v.x + 40, v.y + 300], [v.x + 90, v.y + 330]);
    ok(await at(p) === frame && was !== await p.evaluate(() => document.querySelector('.fv-pic').style.transform), 'one finger moves a zoomed picture');
    await p.click('#fvFit');
    ok(await p.evaluate(() => /scale\(1\)/.test(document.querySelector('.fv-pic').style.transform)) && !(await p.locator('#fvFit').isVisible()), 'Whole picture puts it back');
    // an angle, a coach's check, one deleted, then the rest
    await act(p, 'fv-tool', 'angle');
    await drag([mid[0], mid[1] + 60], [mid[0] + 80, mid[1] + 60]);
    ok((await text(p, '.fv-deg')) === '90°', 'an angle with its degrees', await text(p, '.fv-deg'));
    await act(p, 'fv-sheet', 'check');
    ok(await p.locator('.fv-chk').count() === S.CHECKS.length, 'the checks');
    await act(p, 'fv-check', 'hips');
    ok(/outside of each hip/.test(await text(p, '#fvCap')) && await until(async () => (await kept()).filter((m) => m.check === 'hips').length === 2), 'a check puts its lines on and says what to look for', await text(p, '#fvCap'));
    await snap(p, 'swing-lines');
    await act(p, 'fv-del');
    ok(await until(async () => (await kept()).length === 4), 'the chosen line deleted', (await kept()).length);
    await p.mouse.click(v.x + 12, v.y + v.height - 12);
    await act(p, 'fv-del');
    ok(await until(async () => (await kept()).length === 0), 'with none chosen, all of them');
    await act(p, 'fv-undo');
    ok(await until(async () => (await kept()).length === 4), 'and undo brings them back');
    await p.done();
  },

  async 'kept on this phone, and found again'(b) {
    const p = await phone(b);
    await open(p);
    await markAll(p, MARKS[0]);
    await p.click('#fvKeepBtn');
    ok(await p.inputValue('#fvDate') === DAY, 'the day comes from the video', await p.inputValue('#fvDate'));
    const near2 = await p.locator('#fvShot optgroup').first().locator('option').allTextContents();
    ok(near2.length > 1 && near2.every((x) => /^11:5[5-9]/.test(x)) && /11:5[68]/.test(near2[0]), 'the shots hit about then come first', near2);
    await p.selectOption('#fvShot', `${SESSION}|${SHOTS[5].id}`);
    ok(await p.inputValue('#fvClub') === SHOTS[5].club, 'picking the shot picks its club', await p.inputValue('#fvClub'));
    await act(p, 'fv-view', 'face-on');
    await p.fill('#fvNote', 'Weight back at the top');
    await p.waitForTimeout(OUT ? 300 : 0);
    await snap(p, 'swing-keep');
    await act(p, 'fv-save');
    ok(await until(async () => /Kept/.test(await text(p, '#fvKeepBtn'))), 'kept');
    let s = await store(p);
    ok(s.swings.length === 1 && s.videos.length === 1 && s.videos[0].size === fs.statSync(FILM).size && s.swings[0].video === s.videos[0].id, 'the swing and its whole video are in the phone’s store', s.videos);
    ok(s.swings[0].player === 'dad' && s.swings[0].shot.id === SHOTS[5].id && /^data:image\/jpeg/.test(s.swings[0].still), 'with whose it is, its shot and a small still');
    await shut(p);
    const item = await text(p, '.fv-item');
    ok(item.includes('Dec 20') && item.includes('Face-on') && item.includes(MARKS[0].says) && item.includes(`${SHOTS[5].carry_yds} carry`) && item.includes('Weight back at the top'), 'the card lists it', item);
    ok(/Kept on this phone only/.test(await text(p, '#fvCard')), 'and says where it is');
    await p.done(true);
    // the page opened again, tomorrow
    const q = await phone(b, { ctx: p.phone });
    ok(await until(async () => await q.locator('.fv-item').count() === 1), 'it’s there when the page is opened again');
    await q.click('.fv-item');
    await q.waitForSelector('#fvWait', { state: 'hidden' });
    ok(await until(async () => (await text(q, '.fv-tempo')) === MARKS[0].says + MARKS[0].times) && await at(q) === MARKS[0].start, 'with its moments, at the start of the swing', [await text(q, '.fv-tempo'), await at(q)]);
    // a change saves itself, even when he leaves straight away
    await act(q, 'fv-mom', 'top'); await to(q, 58); await q.click('#fvMove');
    await shut(q);
    s = await store(q);
    ok(near(s.swings[0].marks.top, 58 / 30, 0.001) && s.videos.length === 1, 'a change to a kept swing saves itself', s.swings[0].marks);
    // the same file picked again opens what he kept from it, not a second copy
    await open(q);
    ok(/Kept/.test(await text(q, '#fvKeepBtn')) && await q.locator('.fv-tempo').count() === 1, 'the same video picked again opens with what he kept');
    await shut(q);
    // on the session's own page, the shot it was has a button
    await q.click('nav.tabs button[data-tab="stats"]'); await q.click('#subTabs button[data-tab="sessions"]');
    await q.click(`[data-action="open-session"][data-id="${SESSION}"]`);
    ok(await until(async () => await q.locator('.shot-film').count() === 1) && (await text(q, '.shot:has(.shot-film)')).includes(`${SHOTS[5].carry_yds} carry`), 'the session’s page has a button on that shot', await text(q, '.shot:has(.shot-film)'));
    await q.click('.shot-film');
    ok(await until(async () => (await q.locator('.fv-tempo').count()) === 1), 'which opens it');
    await q.goBack();
    ok(await until(async () => !(await q.locator('#fv').count())) && await q.locator('.shot-film').count() === 1, 'and Back goes back to the session', await q.evaluate(() => location.hash));
    // deleted, from there: the video goes too, and so does the button
    await q.click('.shot-film');
    await q.waitForSelector('#fvWait', { state: 'hidden' });
    await q.click('#fvKeepBtn');
    await act(q, 'fv-delete');
    ok(await until(async () => !(await q.locator('#fv').count()) && !(await q.locator('.shot-film').count())), 'deleted: the window closes and the button’s gone');
    s = await store(q);
    ok(s.swings.length === 0 && s.videos.length === 0, 'and so is the video', s);
    await q.done();
  },

  async 'two side by side'(b) {
    const p = await phone(b);
    await open(p);
    if (!near(await at(p), TRUE[0].hit, 1.6)) await p.click('#fvNext');
    await markAll(p, MARKS[0]);
    ok(await keep(p, { club: 'PW', view: 'face-on' }), 'the first swing kept');
    // the other strike in the same video is a swing of its own
    await p.click('.fv-tempo');
    await act(p, 'fv-another');
    ok(await until(async () => near(await at(p), TRUE[1].hit, 1.6)) && (await text(p, '#fvKeepBtn')) === 'Keep' && !(await p.locator('.fv-tempo').count()), 'another swing in this video: on to the other strike, with nothing marked', await at(p));
    await markAll(p, MARKS[1]);
    ok((await text(p, '.fv-tempo')) === MARKS[1].says + MARKS[1].times, 'with a tempo of its own', await text(p, '.fv-tempo'));
    ok(await keep(p, { club: '7i', view: 'face-on', note: 'A very long note that goes on and on about what he was working on that day at the range' }), 'and kept');
    let s = await store(p);
    ok(s.swings.length === 2 && s.videos.length === 1, 'two swings, one video', s.videos);
    await p.click('#fvNext');
    ok(await until(async () => (await text(p, '.fv-tempo')) === MARKS[0].says + MARKS[0].times), 'the strike button goes from one to the other');
    await shut(p);
    ok(/averages 2\.9 to 1 over 2 swings, from 2\.8 to 3/.test(await text(p, '.fv-avg')), 'the card averages his tempo', await text(p, '.fv-avg'));
    ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'a long note doesn’t stretch the page');
    // side by side
    await p.click('[data-action="duo-open"]');
    await p.waitForFunction(() => [...document.querySelectorAll('#fv .fv-wait')].every((x) => x.hidden));
    const picks = await Promise.all([0, 1].map((n) => p.evaluate((i) => document.querySelector(`#duoPick${i}`).value, n))), side = picks.map((id) => MARKS[s.swings.find((x) => x.id === id).club === 'PW' ? 0 : 1]);
    ok(picks[0] !== picks[1], 'one on each side');
    const m = side.map((x) => S.whole({ start: x.start / 30, top: x.top / 30, hit: x.hit / 30 }, 1, 9)), clocks = () => p.evaluate(() => [...document.querySelectorAll('#fv .fv-pic video')].map((v) => v.currentTime));
    const bar = await p.locator('#duoBar').boundingBox(), go = async (f) => { await p.mouse.click(bar.x + 14 + (bar.width - 28) * f, bar.y + bar.height / 2); await p.waitForTimeout(250); };
    for (const f of [0.2, 0.45, 0.55, 0.9]) {
      await go(f);
      const [x, y] = await clocks();
      ok(near(y, S.across(m[0], m[1], x, 'moments'), 0.05), `the same moment on both, ${f * 100}% of the way along`, [x, y]);
    }
    await snap(p, 'swing-compare');
    await go(0); await act(p, 'duo-play');
    const drift = [];
    for (let k = 0; k < 16; k++) { await p.waitForTimeout(100); const [x, y] = await clocks(); drift.push(Math.abs(y - S.across(m[0], m[1], x, 'moments'))); }
    await act(p, 'duo-play');
    drift.sort((x, y) => x - y);
    ok(drift[12] < 0.12, 'playing, they keep in step', drift.map((x) => +x.toFixed(3)));
    await act(p, 'duo-how', 'real');
    await go(0.5);
    const [x, y] = await clocks();
    ok(near(y - m[1].hit, x - m[0].hit, 0.05), 'at real speed they’re together at impact', [x, y]);
    await act(p, 'duo-flip');
    ok(await p.locator('#duoView1.flip').count() === 1 && await p.locator('#duoView0.flip').count() === 0, 'the right one turned round like a mirror');
    // the swing on the other side picked: they change places
    await p.selectOption('#duoPick0', picks[1]);
    await p.waitForFunction(() => [...document.querySelectorAll('#fv .fv-wait')].every((e) => e.hidden));
    ok(await p.inputValue('#duoPick0') === picks[1] && await p.inputValue('#duoPick1') === picks[0], 'picking the one on the other side swaps them');
    await act(p, 'duo-pic');
    await p.waitForSelector('.fv-made', { timeout: 15000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), act(p, 'fv-savepic')]);
    ok(dl.suggestedFilename() === 'swings-dad.jpg', 'a picture of the two', dl.suggestedFilename());
    if (OUT) await dl.saveAs(path.join(OUT, 'swing-two.jpg'));
    await p.keyboard.press('Escape');
    ok(await p.locator('#fv').count() === 1 && !(await p.locator('.fv-sheet').count()), 'Escape closes the picture');
    await p.keyboard.press('Escape');
    ok(await until(async () => !(await p.locator('#fv').count())), 'then the window');
    // one deleted: the other's video stays
    await p.click('.fv-item');
    await p.waitForSelector('#fvWait', { state: 'hidden' });
    await p.click('#fvKeepBtn'); await act(p, 'fv-delete');
    await until(async () => !(await p.locator('#fv').count()));
    s = await store(p);
    ok(s.swings.length === 1 && s.videos.length === 1 && await p.locator('[data-action="duo-open"]').count() === 0, 'one deleted: the video stays for the other, and there’s nothing to compare');
    await p.click('.fv-item');
    ok(await until(async () => (await p.locator('.fv-tempo').count()) === 1), 'which still opens');
    await p.done(true);
    // another player's page has none of them
    const q = await phone(b, { ctx: p.phone, player: 'brother' });
    await q.waitForTimeout(400);
    ok(await q.locator('.fv-item').count() === 0, 'another player’s page doesn’t show Dad’s');
    await q.done();
  },

  async 'back, with a swing he hasn’t kept'(b) {
    const p = await phone(b);
    await open(p);
    await p.goBack();
    ok(await until(async () => !(await p.locator('#fv').count())) && await p.locator('#fvCard').count() === 1, 'nothing marked: Back just closes it', await p.evaluate(() => location.hash));
    await open(p);
    await mark(p, 'hit', 65);
    await p.goBack();
    ok(await until(async () => /Keep this swing\?/.test(await text(p, '.fv-sheet'))), 'something marked: he’s asked first', await text(p, '.fv-sheet'));
    await snap(p, 'swing-leave');
    await p.click('.fv-sheet .fv-x');
    ok(await p.locator('#fv').count() === 1 && (await p.getAttribute('.fv-mom[data-v="hit"]', 'class')).includes('set'), 'closing the question goes on with it');
    await p.goBack(); await p.waitForSelector('.fv-sheet');
    await p.click('.fv-sheet [data-action="fv-drop"]');
    ok(await until(async () => !(await p.locator('#fv').count())) && (await store(p)).swings.length === 0, 'closed without keeping: nothing’s stored');
    ok(await p.locator('#fvCard').count() === 1 && await p.evaluate(() => !document.body.classList.contains('fv-on') && !document.querySelector('main').inert && !document.querySelector('.fv-eyes')), 'and the page is as it was');
    // the sheet's own Back, then keeping it from the question
    await open(p);
    await mark(p, 'hit', 65);
    await p.click('#fvKeepBtn'); await p.goBack();
    ok(await until(async () => !(await p.locator('.fv-sheet').count())) && await p.locator('#fv').count() === 1, 'Back with a sheet open closes only the sheet');
    await act(p, 'fv-close');
    await p.click('.fv-sheet [data-action="fv-sheet"][data-v="keep"]'); await act(p, 'fv-save');
    ok(await until(async () => /Kept/.test(await text(p, '#fvKeepBtn'))), 'Keep it, from the question');
    await shut(p);
    ok((await store(p)).swings.length === 1, 'and then it closes without asking');
    await p.done();
  },

  async 'no sound, slow motion, and a video that won’t open'(b) {
    const p = await phone(b);
    await open(p, file('mute.mp4', mute()));
    ok(await at(p) === 0 && /Step to where the club meets the ball/.test(await text(p, '#fvSay')) && !(await p.locator('#fvNext').isVisible()), 'no sound: it starts at the beginning and says what to do', await text(p, '#fvSay'));
    await p.goBack();
    await p.waitForSelector('#fv', { state: 'detached' });
    await open(p, file('slow.mp4', slowed()));
    await markAll(p, MARKS[0]);
    ok((await text(p, '.fv-tempo')) === MARKS[0].says + MARKS[0].times, 'slow motion: the same tempo, in real seconds', await text(p, '.fv-tempo'));
    await p.click('.fv-tempo');
    ok(await p.locator('[data-action="fv-slow"][data-v="4"][aria-pressed="true"]').count() === 1, 'it worked out that it’s 4 times slower');
    await act(p, 'fv-slow', '8');
    ok(/0\.40 s back, 0\.13 s down/.test(await text(p, '.fv-sheet')), 'and he can say otherwise', await text(p, '.fv-sheet .note'));
    await p.click('.fv-sheet .fv-x'); await act(p, 'fv-close');
    await p.click('.fv-sheet [data-action="fv-drop"]'); await p.waitForSelector('#fv', { state: 'detached' });
    await p.setInputFiles('#fvFile', { name: 'IMG_0001.MOV', mimeType: 'video/quicktime', buffer: Buffer.from('this is not a film at all, whatever its name says') });
    ok(await until(async () => /can’t play that video/.test(await text(p, '#fvWait'))) && /Safari/.test(await text(p, '#fvWait')), 'one that won’t open: it says so, and what to do', await text(p, '#fvWait'));
    ok(!(await p.locator('#fvKeepBtn').isVisible()) && !(await p.locator('.fv-panel').isVisible()), 'with nothing else on the screen');
    await snap(p, 'swing-cannot');
    await shut(p);
    await p.done();
  },

  async 'an iPhone’s Safari, a private window, and a phone with no room'(b) {
    const i = await phone(b, { init: () => Object.defineProperty(navigator, 'standalone', { value: false }) });
    await open(i);
    await mark(i, 'hit', 65);
    await i.click('#fvKeepBtn');
    ok(/Safari clears it if you don’t open this page for a week/.test(await text(i, '.fv-sheet')) && /Add to Home Screen/.test(await text(i, '.fv-sheet')), 'in Safari on an iPhone, it says how to hold on to them', await text(i, '.fv-sheet'));
    await i.waitForTimeout(OUT ? 300 : 0);
    await snap(i, 'swing-safari');
    await act(i, 'fv-save');
    await until(async () => /Kept/.test(await text(i, '#fvKeepBtn')));
    await shut(i);
    ok(/Safari clears them/.test(await text(i, '#fvCard')), 'and so does the card, once there’s something to lose', await text(i, '#fvCard'));
    await i.done();
    const p = await phone(b, { init: () => { IDBFactory.prototype.open = () => { const r = { error: new DOMException('no', 'InvalidStateError') }; setTimeout(() => r.onerror && r.onerror(), 0); return r; }; } });
    ok(await until(async () => /won’t keep them/.test(await text(p, '#fvCard'))), 'a browser that keeps nothing: the card says so', await text(p, '#fvCard'));
    await open(p);
    await markAll(p, MARKS[0]);
    ok((await text(p, '.fv-tempo')) === MARKS[0].says + MARKS[0].times, 'it still opens, and times the tempo');
    await p.click('#fvKeepBtn'); await act(p, 'fv-save');
    ok(await until(async () => /won’t keep videos/.test(await text(p, '#toast'))) && (await text(p, '#fvKeepBtn')) === 'Keep', 'and it doesn’t say it’s kept', await text(p, '#toast'));
    await p.done();
    const q = await phone(b, { init: () => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v) { if (this.name === 'videos') throw new DOMException('full', 'QuotaExceededError'); return put.call(this, v); }; } });
    await open(q);
    await mark(q, 'hit', 65);
    await q.click('#fvKeepBtn'); await act(q, 'fv-save');
    ok(await until(async () => /hasn’t the room/.test(await text(q, '#toast'))) && (await text(q, '#fvKeepBtn')) === 'Keep', 'a full phone: it says there’s no room', await text(q, '#toast'));
    const s = await store(q);
    ok(s.swings.length === 0 && s.videos.length === 0, 'and nothing’s left half kept', s);
    await q.done();
  }
};

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, names = Object.keys(CHECKS).filter((n) => !only || n.includes(only)), queue = names.slice();
  // three phones at a time: enough to finish quickly without slowing each other's video
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')} ${(/swing-check\.js:\d+/.exec(e.stack.split('\n').filter((l) => /CHECKS|Object\./.test(l)).join()) || [''])[0]}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
