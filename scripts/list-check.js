#!/usr/bin/env node
// Checks adding shots from pictures of any launch monitor's screen (README, "Shots from photos") end to end in a browser, with
// made-up lists (tests/screens.js), a pretend GitHub (hub.js) and a pretend Firebase (tests/cloud.js): a list saved for every phone,
// and the same one again; one scrolled down, and one scrolled across, added a screenshot at a time and all at once; numbers it isn't
// sure of, answered every way there is; a photo off a camera; photos and a file together; one shot, none, and a column whose name
// can't be read; the same from the command line (list-read.js, then file-read.js); the reader that doesn't come, and one stopped
// halfway; somebody new with an account; and every page of it at three sizes, against ui-check.js's rules. Needs Playwright
// (preinstalled in Claude's cloud sessions). Usage: node scripts/list-check.js [dir for screenshots]
//        (PORT=8877 to choose the port, ONLY=part of a check's name for just those)
'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js'), LIST = require('../js/list.js');
const { SHOTS, png, pngOf, photo, wiped } = require('../tests/screens.js'), { LAY } = require('../tests/shotfiles.js'), { cloud } = require('../tests/cloud.js'), { audit } = require('./ui-check.js');
const { hub, until, jpeg, ours, firebase, person, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3';
const DAY = '2026-12-20';   // the day on the made-up screens
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 700)}`}`); } }

// A phone: its own storage, looking at this pretend GitHub. x: somebody with an account (person), on the pretend Firebase g;
// without one it's Dad's.
async function phone(browser, h, { width = 390, height = 844, g = null, x = null, tab = '#sessions' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: OUT ? 2 : 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, reducedMotion: 'reduce' });
  const p = await ctx.newPage(), errors = [], sent = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => d.accept());
  ctx.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.url()} ${r.postData() || ''}`); });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ctx.route(/api\.github\.com/, h.route);
  await ctx.route(new RegExp(`localhost:${PORT}/data/\\w+_golf_data\\.json`), h.site);
  if (x) {
    await firebase(ctx, g, p);
    await ctx.addInitScript(([c, k, v]) => { window.GOLF_ACCOUNTS = c; if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [CONFIG, LS + '.account', JSON.stringify(x.box)]);
  } else await ours(ctx);
  if (!x) await ctx.addInitScript((k) => localStorage.setItem(k, 'test-key-not-real'), LS + '.githubToken'); // (not a key: the pretend GitHub takes anything)
  await p.goto(`${BASE}${tab}`);
  await p.waitForFunction(() => document.querySelector('main') && document.body.innerText.length > 40);
  if (tab === '#sessions') await p.waitForSelector('.pic-start');
  return Object.assign(p, { errors, sent, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const flat = (t) => t.replace(/\s+/g, ' ').trim();
const text = (p, q) => p.locator(q).first().textContent({ timeout: 3000 }).then(flat).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map(flat));
const view = (p) => text(p, '#view-sessions');
const title = (p) => text(p, '#view-sessions h3');
const button = (p) => text(p, '.pic-save button');
// One of the made-up pictures as a phone hands it over: the file itself, or one made from it.
const shot = (name) => ({ name: name + '.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', name + '.png')) });
const made = (name, f) => ({ name: name + '.png', mimeType: 'image/png', buffer: pngOf(f) });
const read = (p) => p.waitForFunction(() => { const v = document.querySelector('#view-sessions'); return v && !document.querySelector('#picBar') && !/Reading the file|Getting the file reader/.test(v.textContent); }, null, { timeout: 90000 }).then(() => p.waitForTimeout(30));
const pick = async (p, ...files) => { await p.setInputFiles('#picFile', files); await read(p); };
// and more of them, from a button that asks for some (in with the photos, when nothing's asked him to)
const more = async (p, q, ...files) => {
  if (!(await p.locator(q).first().isVisible())) await p.click('.fil-how > summary');
  const [c] = await Promise.all([p.waitForEvent('filechooser'), p.locator(`${q}:visible`).first().click()]);
  await c.setFiles(files);
  await read(p);
};
const set = async (p, q, v) => { await p.fill(q, v); await p.dispatchEvent(q, 'change'); };
const choose = (p, q, v) => p.selectOption(q, v);
const save = async (p) => { await p.click(A('fil-save')); await p.waitForFunction(() => !document.querySelector('[data-action="fil-save"]')); };
const session = (h, id, pid = 'dad') => h.file(pid).sessions.find((s) => s.id === id) || { shots: [], notes: [] };
const picture = async (p, name) => { if (OUT) { await p.waitForTimeout(60); await p.screenshot({ path: path.join(OUT, `list-${name}.png`), fullPage: true }); } };
// a session's numbers, and what the made-up ones come to (a side in feet, as the tracker keeps it)
const nums = (s, keys) => s.shots.map((x) => [x.club].concat(keys.map((k) => x[k])).join(' '));
const K1 = ['carry_yds', 'total_yds', 'ball_speed_mph', 'club_speed_mph', 'launch_deg', 'spin_rpm', 'offline_ft'], W1 = SHOTS.map((x) => [x[0], x[2], x[3], x[4], x[5], x[6], x[7], C.roundHalfEven(x[8] * 3, 1)].join(' '));
const K2 = ['time', 'carry_yds', 'ball_speed_mph', 'launch_deg', 'offline_ft'], W2 = SHOTS.map((x) => [x[0], x[1], x[2], x[4], x[6], 3 * Math.round(x[8])].join(' '));
const K3 = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'offline_ft'], W3 = SHOTS.slice(3, 8).map((x) => [x[0]].concat([x[2], x[3], x[4], x[6], x[9], 3 * x[8]].map(Math.round)).join(' '));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// where each number is on the tablet's list, newest first, as the reader finds it: { x0, y0, x1, y1 } by row and column
let boxes = null;
function where(i, k) {
  if (!boxes) { const f = png('shot-list-1.png'), o = LIST.read(f.g, f.W, f.H, { room: 1 }); o.id = 1; boxes = LIST.settle(LIST.join([o])[0], {}).rows; }
  return boxes[i].cells[k].ln;
}

const CHECKS = {
  async 'a list, to every phone'(b) {
    const h = hub(), p = await phone(b, h);
    ok((await all(p, '.pic-start .set-title')).join() === 'Add shots from photos,Add shots from a file', 'Sessions has a row for photos and one for a file', await all(p, '.pic-start .set-title'));
    await pick(p, shot('shot-list-1'));
    ok(await title(p) === '12 shots read' && /From 1 photo\./.test(await view(p)) && (await all(p, '.pic-clubs .chip')).join() === '9i 4,7i 5,5hy 3', 'every shot on it, by club', (await view(p)).slice(0, 300));
    ok(!(await p.locator('#filAsks').count()) && await button(p) === 'Pick the day first' && /The photo doesn’t say which day, so pick it\./.test(await view(p)) && await p.inputValue('#filDev') === 'Rapsodo MLM2PRO', 'nothing to ask but the day, which isn’t on it; the launch monitor’s the one he had last', [await button(p), await p.inputValue('#filDev')]);
    await picture(p, 'read');
    await set(p, '#filDate', DAY); await set(p, '#filBay', 'Bay 12'); await set(p, '#filTemp', '58');
    ok(await button(p) === 'Add 12 shots to Dad’s', 'and it’s ready', await button(p));
    await p.click(A('fil-more')).catch(() => {});
    ok(/Shot 7 · 7i ?61\.2 carry · 88\.5 total/.test((await all(p, '.pic-row'))[6] || ''), 'in the order they were hit, from the first', await all(p, '.pic-row'));
    await save(p);
    ok(await until(() => h.puts.length === 1) && h.puts[0].message === `Add 12 shots for Dad from ${DAY} (9i, 7i, 5hy) from the tracker`, 'one save to GitHub, with a clear message', h.puts);
    const s = session(h, `${DAY}-rapsodo`);
    ok(same(nums(s, K1), W1), 'every number as the screen has it, the dash left empty', nums(s, K1));
    ok(s.device === 'Rapsodo MLM2PRO' && s.bay === 12 && s.temp_f === 58 && s.shot_level_data === true && !C.fileTrouble(s) && s.shots.every((x, i) => x.id === `${DAY}-rapsodo-${String(i + 1).padStart(3, '0')}` && x.time === null), 'a session like the others', { ...s, shots: s.shots[0] });
    ok(s.notes[0] === 'From a photo of the launch monitor’s screen, read by the tracker.' && s.date_note === 'Date picked on the phone.', 'it says where it came from', [s.notes, s.date_note]);
    ok(p.sent.every((q) => /^https:\/\/(api\.github\.com|(identitytoolkit|securetoken|firestore)\.googleapis\.com)\//.test(q)) && !/data:image|shot-list/.test(p.sent.join(' ') + h.files['data/dad_golf_data.json'].text), 'and the photo itself went nowhere', p.sent.map((q) => q.slice(0, 90)));
    // the same one again, and After the range, which asks for a photo as before
    await p.click(A('close-session'));
    await pick(p, shot('shot-list-1'));
    await set(p, '#filDate', DAY);
    ok(/already have every one of these shots/.test(await text(p, '.pic-save')) && !(await p.locator(A('fil-save')).count()), 'the same photo again: nothing to add', await text(p, '.pic-save'));
    await p.click('nav.tabs [data-tab="home"]');
    ok(/After the range/.test(await text(p, A('hm-after'))), 'left half checked, Home says so', await text(p, A('hm-after')));
    await p.click(A('hm-after'));
    ok(/Shots from photos/.test(await view(p)), 'and goes back to it');
    await p.click(A('fil-close'));
    await p.click('nav.tabs [data-tab="home"]');
    ok(/Add your photos/.test(await text(p, A('hm-after'))), 'and next time After the range asks for photos', await text(p, A('hm-after')));
    await p.close();
  },
  async 'a list scrolled down'(b) {
    const h = hub(), p = await phone(b, h);
    // one at a time: the top of it, then the rest, whose names are off the top
    await pick(p, shot('shot-list-2a'));
    ok(await title(p) === '8 shots read' && await p.inputValue('#filDate') === DAY && /From the photo\./.test(await view(p)), 'the top of the list, with its day', [await title(p), await p.inputValue('#filDate')]);
    await more(p, A('fil-photos'), shot('shot-list-2b'));
    ok(await title(p) === '12 shots read' && /From 2 photos/.test(await view(p)) && /3 shots in two photos were counted once\./.test(await view(p)), 'then the rest of it, read by the first one’s names', (await view(p)).slice(0, 400));
    await picture(p, 'scrolled');
    await p.click(A('fil-close'));
    // the other way round: the second one can't be read by itself, until the first is there
    await pick(p, shot('shot-list-2b'));
    ok(await title(p) === 'No shots found' && /Photo 1 has no names over its numbers, like Carry, so there’s no telling which is which\. If it’s from farther down a list, add a screenshot of the top of it too\./.test(await view(p)) && !/straight on/.test(await view(p)), 'the second one by itself has no names over its numbers, and it says what to add', await view(p));
    await picture(p, 'no-names');
    await more(p, A('pic-pick'), shot('shot-list-2a'));
    ok(await title(p) === '12 shots read' && !/No shots found/.test(await view(p)), 'and with the first, both are read', (await view(p)).slice(0, 400));
    await p.click(A('fil-close'));
    // and when it was let by as one with no shots, beside another list
    await pick(p, shot('shot-list-3a'), shot('shot-list-2b'));
    ok(await title(p) === '5 shots read' && /Photo 2 has no names over its numbers/.test(await view(p)), 'beside another list it’s left, and it says which', (await view(p)).slice(0, 500));
    await more(p, A('fil-photos'), shot('shot-list-2a'));
    ok(await title(p) === '17 shots read' && !/no names over/.test(await view(p)), 'until its names come', (await view(p)).slice(0, 500));
    await p.click(A('fil-close'));
    // both at once, to every phone
    await pick(p, shot('shot-list-2b'), shot('shot-list-2a'));
    ok(await title(p) === '12 shots read' && /10:02 AM to 10:15 AM/.test(await view(p)) && await button(p) === 'Add 12 shots to Dad’s', 'both at once, in either order', [await title(p), await button(p)]);
    await save(p);
    ok(await until(() => h.puts.length === 1), 'saved', h.puts);
    const s = session(h, `${DAY}-rapsodo`);
    ok(same(nums(s, K2), W2), 'every number, with the times and the club over each part of the list', nums(s, K2));
    ok(s.notes[0] === 'From 2 photos of the launch monitor’s screen, read by the tracker.' && s.date_note === 'Date from the photos; times are the launch monitor’s.', 'and where the day’s from', [s.notes, s.date_note]);
    await p.close();
  },
  async 'a list scrolled across'(b) {
    const h = hub(), p = await phone(b, h);
    await pick(p, shot('shot-list-3a'));
    ok(await title(p) === '5 shots read' && /The list goes on past the right side of photo 1, through Launch\. If you want those numbers too, scroll across and add a screenshot of the rest\./.test(await view(p)), 'a list wider than the phone: it says where it goes on', (await view(p)).slice(0, 500));
    await picture(p, 'across');
    await more(p, A('fil-photos'), shot('shot-list-3b'));
    ok(await title(p) === '5 shots read' && !/goes on past/.test(await view(p)) && /142 carry · 150 total/.test(await text(p, '.pic-row')) && /20° launch/.test(await text(p, '.pic-row')) && /76 ft apex/.test(await text(p, '.pic-row')), 'the rest of it, put beside the shots it belongs to', (await view(p)).slice(0, 700));
    await p.click(A('fil-close'));
    await pick(p, shot('shot-list-3b'));
    ok(/Photo 1 doesn’t say how far the shots carried, so there’s nothing to add from it\. If it’s farther along the list, scroll across to it and add a screenshot of that too\./.test(await view(p)), 'the far side by itself has no carry, and it says so', await view(p));
    await picture(p, 'no-carry');
    await more(p, A('fil-photos'), shot('shot-list-3a'));
    await set(p, '#filDate', DAY);
    ok(await title(p) === '5 shots read' && await button(p) === 'Add 5 shots to Dad’s', 'until the near side’s there', [await title(p), await button(p)]);
    ok(await p.inputValue('#filDev') === 'Toptracer Range', 'a list with a flat carry is Toptracer’s own app, whatever he had last', await p.inputValue('#filDev'));
    await save(p);
    ok(await until(() => h.puts.length === 1) && same(nums(session(h, `${DAY}-toptracer`), K3), W3), 'saved, every number', nums(session(h, `${DAY}-toptracer`), K3));
    await p.close();
    // the same shots, there already from photos of the bay's own screen: the app rounds them, and gives no times
    const g = hub();
    g.change('dad', (f) => f.sessions.push({ id: `${DAY}-toptracer`, date: DAY, device: 'Toptracer Range', shot_level_data: true, metrics_not_available: [], notes: [], shots: SHOTS.slice(3, 8).map((x, i) => ({ id: `${DAY}-toptracer-00${i + 1}`, time: x[1], club: x[0], carry_yds: x[2], total_yds: x[3], ball_speed_mph: x[4], launch_deg: x[6], apex_ft: x[9], landing_deg: null, hang_time_s: null, curve_ft: null, offline_ft: C.roundHalfEven(3 * x[8], 1) })) }));
    const q = await phone(b, g);
    await pick(q, shot('shot-list-3a'), shot('shot-list-3b'));
    await set(q, '#filDate', DAY);
    ok(await title(q) === '5 shots read' && /already have every one of these shots/.test(await text(q, '.pic-save')) && !(await q.locator(A('fil-save')).count()) && !g.puts.length, 'a day he has already, rounded and with no times: nothing to add twice', [await title(q), await text(q, '.pic-save')]);
    await q.close();
  },
  async 'what it wasn’t sure of'(b) {
    // the first digit gone from seven numbers, each in a shot of its own: [row from the top, column]
    const h = hub(), p = await phone(b, h), at = [[0, 2], [2, 6], [3, 2], [5, 3], [6, 7], [8, 4], [10, 2]], one = png('shot-list-1.png');
    await pick(p, made('IMG_0412', wiped(one, at.map(([i, k]) => where(i, k)))));
    await set(p, '#filDate', DAY);
    const asks = () => all(p, '#filAsks .pic-ask'), n = async () => +((/\d+/.exec(await text(p, '#filAsks h3')) || [0])[0]);
    ok(await title(p) === '12 shots read' && await n() === 7 && await button(p) === 'Check 7 things first' && await p.locator(A('fil-save')).isDisabled(), 'seven things to check first', [await button(p), await asks()]);
    ok(await p.locator('#filAsks canvas').count() >= 7 && await p.evaluate(() => Array.from(document.querySelectorAll('#filAsks canvas')).every((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } return hi - lo > 90; })), 'each with the bit of the photo it’s about', await p.locator('#filAsks canvas').count());
    await picture(p, 'asks');
    // every way to answer: a number put right, one typed in, one left blank, a shot left out, one that's as the photo has it
    const ask = (n) => `#filAsks .pic-ask:has(h4:text-matches("^Shot ${n} "))`, left = async (n, msg) => ok(await button(p) === (n ? `Check ${n} thing${n > 1 ? 's' : ''} first` : 'Add 11 shots to Dad’s'), msg, [await button(p), await asks()]);
    ok(/don’t usually go together/.test(await text(p, ask(12))) && await p.locator(`${ask(12)} .pic-tile.odd`).count() > 1 && /Carry \(yards\) ?20\.2/.test(await text(p, ask(12))), 'a carry its ball speed and its total can’t have: the shot’s numbers, with the ones that don’t go together marked', await text(p, ask(12)));
    await p.click(`${ask(12)} ${A('lst-fix')}`);
    await set(p, `${ask(12)} .pic-tile:has-text("Carry") input`, '120.2');
    await p.click(`${ask(12)} ${A('lst-match')}`);
    await left(6, 'the carry put right');
    ok(/What does Launch angle say\?/.test(await text(p, ask(10))) && (await all(p, `${ask(10)} .chip`)).join() === '4.8,Something else', 'a launch that can’t be made out: its best guess to tap, or something else', await text(p, ask(10)));
    await p.click(`${ask(10)} ${A('lst-other')}`);
    ok(await p.evaluate(() => /^pq_/.test(document.activeElement.id)), 'something else: ready to type in');
    await p.keyboard.type('24.8');
    await p.click(`${ask(10)} ${A('lst-typed')}`);
    await left(5, 'and typed in');
    await p.click(`${ask(9)} ${A('lst-out')}`);
    await left(4, 'a shot left out');
    await p.click(`${ask(7)} ${A('lst-match')}`);
    await left(3, 'one that’s as the photo has it');
    await picture(p, 'some-answered');
    // a number that can't be, and one nobody can read
    await p.fill(`${ask(6)} .pic-other input`, '99999');
    await p.click(`${ask(6)} ${A('lst-typed')}`);
    ok(/That number can’t be right/.test(await text(p, '#toast')), 'a spin of 99,999 isn’t taken', await text(p, '#toast'));
    await p.click(`${ask(6)} ${A('lst-blank')}`);
    await p.fill(`${ask(4)} .pic-other input`, '104.7');
    await p.click(`${ask(4)} ${A('lst-typed')}`);
    await left(1, 'a spin left blank, and a ball speed typed in');
    await p.click(`${ask(2)} ${A('lst-fix')}`);
    await set(p, `${ask(2)} .pic-tile:has-text("Carry") input`, '171.9');
    await p.click(`${ask(2)} ${A('lst-match')}`);
    await left(0, 'the last of them');
    ok(await text(p, '#filAsks h3') === 'All checked' && await title(p) === '11 shots read', 'all checked', await text(p, '#filAsks'));
    // a second thought: the total was wrong after all
    if (await p.locator('#more-filDone > summary, #filAsks details > summary').count()) await p.locator('#more-filDone > summary, #filAsks details > summary').first().click();
    ok(/Shot 10 · 9i: launch 24\.8/.test(await text(p, '#filAsks')) && /Shot 6 · 7i: spin blank/.test(await text(p, '#filAsks')) && /Shot 7 · 7i: the numbers match the photo/.test(await text(p, '#filAsks')), 'what he said, to look back at', await text(p, '#filAsks'));
    await picture(p, 'answered');
    await p.click(`#filAsks .pic-ask.done:has-text("Shot 7") ${A('lst-again')}`);
    await left(1, 'one taken back is asked again');
    await p.click(`${ask(7)} ${A('lst-fix')}`);
    await set(p, `${ask(7)} .pic-tile:has-text("Total") input`, '88.5');
    await p.click(`${ask(7)} ${A('lst-match')}`);
    await left(0, 'and put right');
    // in Every shot, one it was sure of: a side the other way, and back again; a club; and the one that was left out, put back
    await p.click(A('fil-more'));
    const row = (n) => `.pic-row:nth-of-type(${n})`;
    await p.click(`${row(1)} .pic-rowbtn`);
    ok(await p.locator(`${row(1)} canvas`).count() === 7 && await p.inputValue(`${row(1)} .pic-tile:has-text("Offline") input`) === '8.3', 'a shot opened: each number under its bit of the photo', await p.locator(`${row(1)} canvas`).count());
    await picture(p, 'shot');
    await p.click(`${row(1)} ${A('lst-side', { side: 'L' })}`);
    await p.click(`${row(1)} .btn${A('fil-open')}`);
    ok(/8\.3 yds left/.test(await text(p, row(1))), 'its side put the other way', await text(p, row(1)));
    await p.click(`${row(1)} .pic-rowbtn`);
    await p.click(`${row(1)} ${A('lst-side', { side: 'R' })}`);
    await choose(p, `${row(1)} select[data-change="fil-shotclub"]`, '4hy');
    await p.click(`${row(1)} .btn${A('fil-open')}`);
    ok(/8\.3 yds right/.test(await text(p, row(1))) && /· 4hy/.test(await text(p, row(1))), 'and back, with another club', await text(p, row(1)));
    await p.click(`${row(9)} .pic-rowbtn`);
    await p.click(`${row(9)} ${A('fil-in')}`);
    ok(await button(p) === 'Check 1 thing first' && await title(p) === '12 shots read', 'the one left out, put back, has its question back too', await button(p));
    await p.click(`${ask(9)} ${A('lst-out')}`);
    await save(p);
    await until(() => h.puts.length === 1);
    const want = W1.slice();
    want[0] = want[0].replace('5hy', '4hy'); want[5] = want[5].replace(' 6058 ', '  '); want.splice(8, 1);
    ok(same(nums(session(h, `${DAY}-rapsodo`), K1), want), 'saved as he said', nums(session(h, `${DAY}-rapsodo`), K1));
    await p.close();
  },
  async 'a photo off a camera'(b) {
    const h = hub(), p = await phone(b, h), f = await jpeg(p, pngOf(photo(png('shot-list-1.png'), { turn: 0.05, lean: 0.12, lamp: 30, seed: 8 })), 'IMG_0413', `${DAY.replace(/-/g, ':')} 10:20:00`);
    // stopped halfway, and again
    await p.setInputFiles('#picFile', [f]);
    await p.waitForFunction(() => /Not a Toptracer bay’s list, so reading it another way/.test((document.querySelector('#picNow') || {}).textContent), null, { timeout: 60000 });
    await picture(p, 'reading');
    await p.click(A('pic-close'));
    ok(await until(async () => /Sessions/.test(await text(p, '#view-sessions h2')) && await p.locator('.pic-start').count() > 0), 'stopped halfway: back to the list', (await view(p)).slice(0, 100));
    await p.waitForTimeout(1500);
    ok(await p.locator('.pic-start').count() > 0, 'and it stays there');
    await pick(p, f);
    ok(await title(p) === '12 shots read' && await p.inputValue('#filDate') === DAY && /The day the photo was taken, so make sure it’s right\./.test(await view(p)), 'a photo of the screen: every shot, and the day it was taken', [await title(p), await p.inputValue('#filDate')]);
    // whatever it asks, answered from the screen
    const F = { Carry: 2, Total: 3, 'Ball speed': 4, 'Club speed': 5, 'Launch angle': 6, 'Spin rate': 7 };
    let asked = 0;
    for (let k = 0; k < 20 && await p.locator('#filAsks .pic-ask:not(.done)').count(); k++) {
      const q = '#filAsks .pic-ask:not(.done)', t = await text(p, q), n = +(/^Shot (\d+)/.exec(t) || [0, 0])[1], what = await text(p, `${q} strong`), x = SHOTS[n - 1];
      asked++;
      if (await p.locator(q).first().locator(A('lst-match')).count()) { await p.locator(q).first().locator(A('lst-match')).click(); continue; }
      const say = what === 'Side' ? (x[8] ? `${Math.abs(x[8]).toFixed(1)} ${x[8] < 0 ? 'left' : 'right'}` : '0.0') : what === 'Spin rate' ? String(x[7]) : F[what] ? x[F[what]].toFixed(1) : '', chip = p.locator(q).first().locator(`.chip:text-is("${say}")`);
      if (await chip.count()) { await chip.first().click(); continue; }
      if (await p.locator(q).first().locator(A('lst-other')).count()) await p.locator(q).first().locator(A('lst-other')).click();
      if (what === 'Side' && x[8]) await p.locator(q).first().locator(A('lst-side', { side: x[8] < 0 ? 'L' : 'R' })).click();
      await p.locator(q).first().locator('.pic-other input').fill(say.replace(/ .*/, ''));
      await p.locator(q).first().locator(A('lst-typed')).click();
    }
    ok(asked < 8 && await button(p) === 'Add 12 shots to Dad’s', `${asked} things to check, and then it’s ready`, [await button(p), await all(p, '#filAsks .pic-ask')]);
    await picture(p, 'camera');
    await save(p);
    await until(() => h.puts.length === 1);
    const s = session(h, `${DAY}-rapsodo`);
    ok(same(nums(s, K1), W1) && s.date_note === 'Date from the photo.', 'saved, every number as the screen has it', [s.date_note, nums(s, K1)]);
    // a screenshot can be taken any day after, so its day is only offered
    await p.click(A('close-session'));
    await pick(p, await jpeg(p, shot('shot-list-3a').buffer, 'IMG_0500', '2026:12:23 19:04:00'));
    ok(await p.inputValue('#filDate') === '' && /Dec 23, when the screenshot was taken/.test(await text(p, A('fil-saved'))), 'a screenshot’s own day is one to tap', [await p.inputValue('#filDate'), await text(p, A('fil-saved'))]);
    await p.click(A('fil-saved'));
    ok(await p.inputValue('#filDate') === '2026-12-23' && await button(p) === 'Add 5 shots to Dad’s', 'and tapped', await p.inputValue('#filDate'));
    await p.close();
  },
  async 'photos and a file together'(b) {
    const h = hub(), p = await phone(b, h), f = LAY.garmin();
    await p.setInputFiles('#filFile', [{ name: f.name, mimeType: 'text/csv', buffer: Buffer.from(f.text) }]);
    await read(p);
    ok(await title(p) === '10 shots read', 'a file first', await title(p));
    await more(p, `.fil-how ${A('fil-pick')}`, shot('shot-list-2a'), shot('shot-list-2b'));
    ok(await title(p) === '22 shots read' && /From 2 photos and 1 file/.test(await view(p)) && /Shots from photos and a file/.test(await view(p)), 'then photos, in the same place', (await view(p)).slice(0, 300));
    ok((await all(p, '.fil-day strong')).join() === 'Dec 20, 2026,Nov 15, 2026' && /The photos don’t say, so make sure it’s right\./.test(await view(p)), 'a day each, both ticked, and only the photos don’t say which launch monitor it was', [await all(p, '.fil-day'), await view(p)]);
    await picture(p, 'with-a-file');
    await save(p);
    ok(await until(() => h.puts.length === 1) && h.puts[0].message === 'Add 22 shots for Dad from 2 sessions (2026-11-15 to 2026-12-20) from the tracker', 'both in one save', h.puts);
    ok(session(h, '2026-11-15-garmin').shots.length === 10 && same(nums(session(h, `${DAY}-rapsodo`), K2), W2) && /From a file/.test(session(h, '2026-11-15-garmin').notes[0]) && /From 2 photos/.test(session(h, `${DAY}-rapsodo`).notes[0]), 'a session each, and each says where it came from', [session(h, '2026-11-15-garmin').notes, session(h, `${DAY}-rapsodo`).notes]);
    await p.close();
  },
  async 'one shot, none, and a name that can’t be read'(b) {
    const h = hub(), p = await phone(b, h);
    await pick(p, shot('live-tiles-0'));
    ok(await title(p) === 'No shots found' && /No shots found in photo 1\./.test(await view(p)) && /straight on, close enough that the shots fill it/.test(await view(p)), 'a screen with no shot on it yet', await view(p));
    await more(p, A('pic-pick'), shot('live-tiles-1'));
    ok(await title(p) === '1 shot read' && /doesn’t say the club\. Which was it\?|don’t say the club\. Which was it\?/.test(await text(p, '#filAsks')) && await button(p) === 'Check 1 thing first', 'one with a shot on it: only its club to say', [await title(p), await text(p, '#filAsks')]);
    await picture(p, 'one-shot');
    await choose(p, '#filAsks select', '7i');
    await set(p, '#filDate', DAY);
    await save(p);
    await until(() => h.puts.length === 1);
    ok(same(nums(session(h, `${DAY}-rapsodo`), K1.concat('smash_factor', 'launch_dir_deg', 'apex_ft', 'landing_deg')), ['7i 152.3 160.1 112.4 84.5 18.7  12.6 1.33 1.6 82 44.1']), 'and all ten of its numbers are saved', nums(session(h, `${DAY}-rapsodo`), K1.concat('smash_factor', 'launch_dir_deg', 'apex_ft', 'landing_deg')));
    await p.click(A('close-session'));
    // the name over the spins rubbed out
    const f = png('shot-list-1.png'), g = new Uint8ClampedArray(f.g);
    for (let y = 60; y < 138; y++) g.fill(f.g[y * f.W + 1200], y * f.W + 1200, y * f.W + 1370);
    await pick(p, made('IMG_0414', { g, W: f.W, H: f.H }));
    ok(/There’s no telling what column 8 is, so its numbers are left out\. To keep them, say what it is under “The photo, and how it was read”\./.test(await view(p)), 'a column whose name can’t be read: it says so', (await view(p)).slice(0, 500));
    await picture(p, 'no-name');
    await p.click('.fil-how > summary');
    await p.click('.fil-miss > summary');
    await choose(p, '#fc_spin_rpm', { label: 'Column 8' });
    ok(!/no telling what/.test(await view(p)) && /4125 rpm/.test(await text(p, '.pic-row')), 'he says what it is, and its numbers are there', await text(p, '.pic-row'));
    await p.close();
  },
  async 'from the command line'() {
    // on a copy of the site, because adding them writes to a player's file
    const at = fs.mkdtempSync(path.join(os.tmpdir(), 'list-read-')), run = (...a) => spawnSync('node', a, { cwd: at, encoding: 'utf8', env: Object.assign({}, process.env, { NODE_PATH: process.env.NODE_PATH || '' }) });
    ['js', 'scripts', 'data', 'package.json'].filter((f) => fs.existsSync(path.join(ROOT, f))).forEach((f) => fs.cpSync(path.join(ROOT, f), path.join(at, f), { recursive: true }));
    const one = png('shot-list-1.png'), file = path.join(at, 'out', 'shots.csv');
    fs.writeFileSync(path.join(at, 'one.png'), pngOf(wiped(one, [[0, 2], [3, 2]].map(([i, k]) => where(i, k)))));
    let r = run('scripts/list-read.js', '--player', 'dad', '--out', 'out', 'one.png');
    const csv = r.status === 0 ? fs.readFileSync(file, 'utf8') : '', add = ['scripts/file-read.js', '--player', 'dad', '--add', '--photos', '1', '--date', DAY, '--device', 'Rapsodo MLM2PRO', file];
    ok(/12 shots in a screenshot/.test(r.stdout) && /Not sure of:/.test(r.stdout) && fs.existsSync(path.join(at, 'out', 'ask.png')) && csv.split('\n').filter((l) => /\?/.test(l)).length === 2, 'list-read.js reads a screenshot sent to Claude, with a ? after what it isn’t sure of', [r.stdout.slice(-900), r.stderr.slice(0, 300)]);
    r = run(...add);
    ok(r.status === 1 && /Still to check against the pictures/.test(r.stderr), 'and nothing’s added while one’s left', [r.stdout.slice(-300), r.stderr.slice(0, 300)]);
    // put right by hand: the first digits that are gone, and the ?s out
    const right = SHOTS.slice().map((x) => x[2]), lines = csv.split('\n').map((l) => { const c = l.split(','), n = +c[0]; if (n && /\?/.test(l)) c[2] = String(right[n - 1]); return c.join(',').replace(/\?/g, ''); });
    fs.writeFileSync(file, lines.join('\n'));
    r = run(...add);
    const s = JSON.parse(fs.readFileSync(path.join(at, 'data', 'dad_golf_data.json'), 'utf8')).sessions.find((x) => x.id === `${DAY}-rapsodo`) || { shots: [], notes: [] };
    ok(r.status === 0 && same(nums(s, K1), W1) && s.notes[0] === 'From a photo of the launch monitor’s screen, read by the tracker.', 'then file-read.js adds them as the page would', [nums(s, K1), s.notes, r.stderr.slice(0, 400)]);
    fs.rmSync(at, { recursive: true, force: true });
  },
  async 'a reader that doesn’t come'(b) {
    const h = hub(), p = await phone(b, h), gone = /\/js\/list\.js/;
    await p.context().route(gone, (r) => r.abort());
    await pick(p, shot('shot-list-1'));
    ok(await title(p) === 'Not read yet' && await p.locator(A('pic-reread')).count() === 1, 'no signal for it: it says so', await view(p));
    await p.context().unroute(gone);
    await p.click(A('pic-reread'));
    await read(p);
    ok(await title(p) === '12 shots read', 'and “Try again” reads them', await title(p));
    await p.close();
  },
  async 'somebody new, with an account'(b) {
    const h = hub(), g = cloud(), x = await person(g, { name: 'Uncle Ray', email: 'ray@example.com', password: 'fairway-nine', family: null }), p = await phone(b, h, { g, x, tab: '' });
    await p.waitForSelector(A('hm-after'));
    await p.click(A('hm-after'));
    ok((await all(p, '.pic-start .set-title')).join() === 'Add shots from photos,Add shots from a file' && !/only Toptracer|Toptracer’s list/.test(await view(p)), 'After the range shows him both ways', await view(p));
    await pick(p, shot('shot-list-2a'), shot('shot-list-2b'));
    ok(await title(p) === '12 shots read' && await p.inputValue('#filDate') === DAY && await p.inputValue('#filDev') === '' && await button(p) === 'Pick the launch monitor first', 'his photos, with only the launch monitor to say', [await title(p), await button(p)]);
    await choose(p, '#filDev', 'Inrange');
    ok(/They go in your account/.test(await text(p, '.pic-save')) && !/\bDad\b|\bM[23]\b|GitHub|Matthew|data file/.test(await view(p)), 'in his own words', await view(p));
    await save(p);
    const his = () => x.acc.getFile().then((f) => JSON.parse(f.text) || {}, () => ({}));   // (nothing there until his first save lands)
    ok(await until(async () => ((await his()).sessions || []).length === 1), 'they’re in his account');
    const s = ((await his()).sessions || [])[0] || { shots: [] };
    ok(s.id === `${DAY}-inrange` && same(nums(s, K2), W2), 'every number', nums(s, K2));
    await p.click('nav.tabs [data-tab="home"]');
    ok(/After the range ?Add your photos/.test(await text(p, A('hm-after'))), 'and After the range asks for photos from now on', await text(p, A('hm-after')));
    ok(!h.puts.length, 'nothing went to the family’s files');
    await p.close();
  },
  async 'every page of it, at three sizes'(b) {
    const at = [[0, 2], [2, 6], [3, 2], [5, 3], [6, 7], [8, 4], [10, 2]], one = png('shot-list-1.png'), rough = made('IMG_0412', wiped(one, at.map(([i, k]) => where(i, k))));
    for (const [width, height] of [[320, 640], [390, 844], [1280, 900]]) {
      const h = hub(), p = await phone(b, h, { width, height }), look = async (what) => {
        await p.waitForTimeout(60);
        const r = await p.evaluate(audit, width), found = r.scroll > 1 ? [`${r.scroll}px too wide (${r.overflow.slice(0, 2).join(', ')})`] : [];
        ['small', 'taps', 'contrast'].forEach((k) => r[k].forEach((x) => found.push(`${k} ${x[0]} ${x[1]}`)));
        ok(!found.length, `${what} at ${width}`, found.slice(0, 6));
        await picture(p, `${width}-${what.replace(/\W+/g, '-')}`);
      };
      const open = () => p.evaluate(() => { document.querySelectorAll('#view-sessions details').forEach((d) => { d.open = true; }); });
      await pick(p, shot('shot-list-2b'), shot('live-tiles-0'));
      await look('nothing found');
      await p.click(A('pic-close'));
      await pick(p, shot('shot-list-3b'));
      await open();
      await look('no carry');
      await p.click(A('fil-close'));
      await pick(p, rough, shot('shot-list-3a'));
      await open();
      await look('questions');
      await p.click(`${A('lst-other')} >> nth=0`);
      await p.click(`${A('lst-fix')} >> nth=0`);
      await p.click('.pic-clubs .chip >> nth=0');
      await p.click('.pic-row:nth-of-type(2) .pic-rowbtn');
      await open();
      await look('answering, a shot open');
      for (let k = 0; k < 30 && await p.locator('#filAsks .pic-ask:not(.done)').count(); k++) await p.locator(`#filAsks .pic-ask:not(.done) ${A('lst-match')}, #filAsks .pic-ask:not(.done) ${A('lst-blank')}, #filAsks .pic-ask:not(.done) ${A('lst-say')}`).first().click();
      await open();
      await look('all checked');
      await p.close();
    }
  }
};

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 4).join(' ')}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
