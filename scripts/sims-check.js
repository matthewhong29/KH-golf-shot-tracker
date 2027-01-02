#!/usr/bin/env node
// Checks the Game's rounds in everybody's own account, and a course's records, end to end in a browser with made-up golfers and a
// pretend Firebase (scripts/hub.js): one finished on a computer and opened on a phone, deleted there and gone from both, the next one
// started while it's going up, the lists each phone kept before, a game on one screen whose rounds go on each player's own page (or
// nowhere, when it isn't one he can change), one ended early with no signal, all of them erased, and a copy brought back. Needs
// Playwright (preinstalled in Claude's cloud sessions). Usage: node scripts/sims-check.js [dir for screenshots]   (PORT=8818 to choose
// the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const RC = require('../js/records.js'), { FRONT, ALL, par, round, listed } = require('../tests/sims.js');
const { hub, until, ours } = require('./hub.js'), { audit } = require('./ui-check.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3', DAY = '2027-01-02';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 600)}`}`); } }

// A device with its own storage, on one of his tabs. store: what's in it already. says: what its boxes asked (all answered OK).
async function phone(browser, h, { player = 'gus', width = 390, tab = 'game', store = {}, at = DAY + 'T19:30:00' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, acceptDownloads: true, reducedMotion: 'reduce' });
  const p = await ctx.newPage(), errors = [], says = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { says.push(d.message()); d.accept(); });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ours(ctx, h);
  await ctx.addInitScript((all) => { if (localStorage.getItem('put')) return; localStorage.setItem('put', '1'); Object.keys(all).forEach((k) => localStorage.setItem(k, JSON.stringify(all[k]))); }, store);
  await p.clock.install({ time: new Date(at) });
  await p.goto(`${BASE}?player=${player}#${tab}`);
  await p.waitForSelector(tab === 'game' ? '#view-game h2, #game' : '.view:not([hidden])');
  return Object.assign(p, { errors, says, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const kept = (p, k) => p.evaluate((at) => JSON.parse(localStorage.getItem(at)), LS + '.' + k);
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `sims-${name}.png`), fullPage: true }); };
const mine = (h, id = 'gus') => h.file(id).game_rounds || [];   // what's in somebody's account
const row = (p, id) => text(p, `#fold-${id} > summary`);        // a closed part's line
const open = async (p, id) => { if (!(await p.locator(`#fold-${id}[open]`).count())) await p.click(`#fold-${id} > summary`); };
const recs = (p) => all(p, '#fold-gm-rec .gm-rec li');
// A round that's going, as the phone keeps it: real balls, unless o says how else.
const going = (holes, scores, tee, o) => ({ v: 1, last: { course: 'harding-park', tee: 'white', holes: 'front', mode: 'live', v: 2 }, round: round(holes, scores, tee, o) });
// The hole that's up picked up, and on: to what the round came to, or whoever's next.
async function pickUp(p) {
  await p.waitForSelector(A('gm-pickup') + ':not([disabled])', { timeout: 15000 });
  await p.evaluate(() => { const s = document.querySelector('.gm-skip:not([hidden])'); if (s) s.click(); });
  await p.click(A('gm-pickup')); await p.click(A('gm-next'));
}
// Everything's big enough to read and tap, and nothing runs off the side, at a phone's width and a small one's.
async function looks(p, what) {
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    const r = await p.evaluate(audit, width);
    ok(!r.scroll && !r.overflow.length && !r.off.length && !r.small.length && !r.taps.length && !r.contrast.length, `${what}, at ${width} px`, r);
  }
  await p.setViewportSize({ width: 390, height: 844 });
}
const EIGHT = par(FRONT).slice(0, 8);

const CHECKS = {
  async 'one finished on the computer, and seen on his phone'(b) {
    const h = hub(), mac = await phone(b, h, { width: 1280, store: { [LS + '.u-gus.game']: going(FRONT, EIGHT, { 1: 262, 3: 5, 4: 230 }) } });
    await pickUp(mac);
    ok(/Round over ?41 ?\+5 · Front 9 at TPC Harding Park, White tees/.test(await text(mac, '#view-game')), 'the round’s over', await text(mac, '#view-game'));
    ok((await all(mac, '#view-game .pb li')).join('|') === 'Best front 9, White tees: 41 (+5)The first one here to beat|Longest drive: 262 yds on hole 1The first one here to beat|Closest to the pin: 5 ft on hole 3The first one here to beat' && await text(mac, '#view-game .sum-h') === 'New course records with real balls', 'with the records it set, and nobody’s name when there’s only him', [await text(mac, '#view-game .sum-h'), await all(mac, '#view-game .pb li')]);
    await picture(mac, 'over');
    // the next one's started before it's gone up, and isn't touched when it does
    ok(!mine(h).length, 'it waits a moment before it goes up');
    await mac.click(A('gm-new'));
    ok(/^Your rounds ?Last one 41 \(\+5\), Jan 2$/.test(await row(mac, 'gm-past')), 'it’s in his rounds already', await row(mac, 'gm-past'));
    await mac.click(A('gm-start'));
    await mac.waitForSelector('#game .gm-canvas', { timeout: 15000 });
    const early = !mine(h).length;
    await mac.evaluate(() => { document.querySelector('#game .gm-canvas').dataset.same = 'yes'; });
    ok(await until(() => mine(h).length === 1) && early, 'then it’s in his account', [early, mine(h)]);
    await mac.waitForTimeout(400);
    ok(await mac.locator('#game .gm-canvas[data-same="yes"]').count() === 1, 'and the hole he’s on is left alone');
    const r = mine(h)[0];
    ok(r.date === DAY && r.holes.join() === FRONT.join() && r.scores.join() === EIGHT.concat(10).join() && r.how.join() === 'live' && r.drives[1] === 262 && r.pins[3] === 5 && !RC.trouble(r), 'his scores, and where his tee shots went', r);
    ok(!(await kept(mac, 'u-gus.local')).sims.length && !('history' in (await kept(mac, 'u-gus.game'))), 'with nothing left waiting on the computer, and no list of its own', await kept(mac, 'u-gus.local'));
    // his phone
    const p = await phone(b, h);
    ok(/^Course records ?Best front 9: 41 \(\+5\)$/.test(await row(p, 'gm-rec')) && /^Your rounds ?Last one 41 \(\+5\), Jan 2$/.test(await row(p, 'gm-past')), 'both are on his phone', [await row(p, 'gm-rec'), await row(p, 'gm-past')]);
    await open(p, 'gm-rec');
    ok((await recs(p)).join('|') === 'Best front 941 (+5)White tees · Jan 2|Longest drive262 ydsHole 1 · Jan 2|Closest to the pin5 ftHole 3 · Jan 2' && (await all(p, '#fold-gm-rec .tg-h')).join() === 'With real balls', 'the course’s records', await recs(p));
    await open(p, 'gm-past');
    ok(await text(p, '#gmSync') === '✓ Saved in your account.' && await p.locator(A('gm-past')).count() === 1 && /TPC Harding Park.*Front 9 · White tees ?Real balls ?41\+5$/.test(await text(p, A('gm-past'))), 'his round', [await text(p, '#gmSync'), await text(p, A('gm-past'))]);
    await p.click(A('gm-past'));
    ok(await p.getAttribute(A('gm-past'), 'aria-expanded') === 'true' && await p.evaluate(() => document.activeElement.dataset.action) === 'gm-past' && await p.locator('.gm-past-in .gm-sc .h').count() === 9 && await text(p, '.gm-past-in .note') === 'Longest drive 262 yds, on hole 1. Closest to the pin 5 ft, on hole 3.', 'a tap opens its card, with the tee shots that count', [await text(p, '.gm-past-in')]);
    await looks(p, 'a round and the records, open');
    await picture(p, 'phone');
    // deleted there: a ball that was read wrong, say
    await p.click(A('gm-past-del'));
    ok(/^Delete this round\?\n\nFront 9 at TPC Harding Park, Jan 2, 2027: 41 \(\+5\)\.\n\nIt goes from all your devices, and so does any record it holds\.$/.test(p.says.pop()), 'it asks first', p.says);
    ok(!(await p.locator('#fold-gm-past').count()) && /None here yet/.test(await row(p, 'gm-rec')) && await text(p, '#toast') === 'Round deleted', 'it’s gone, and its records with it', [await row(p, 'gm-rec'), await text(p, '#toast')]);
    ok(await until(() => Array.isArray(h.file('gus').game_rounds) && !mine(h).length), 'from his account', mine(h));
    // and the computer, which still has it, next time he's there
    await pickUp(mac).catch(() => {});
    await mac.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await until(async () => !((await kept(mac, 'u-gus.bundle')).game_rounds || []).some((x) => x.id === r.id)), 'and from the computer', (await kept(mac, 'u-gus.bundle')).game_rounds);
    await mac.reload(); await mac.waitForSelector('#game, #view-game h2');
    ok(!mine(h).some((x) => x.id === r.id), 'which doesn’t bring it back', mine(h));
    await p.close(); await mac.close();
  },

  async 'the list each phone kept before'(b) {
    const h = hub(), scores = [5, 4, 2, 6, 5, 4, 5, 3, 6], last = round(FRONT, scores, { 1: 244, 3: 14 }, { started: '2026-12-31', seed: 77 });
    Object.assign(last, { finished: true });
    const was = { v: 1, last: { course: 'harding-park', tee: 'white', holes: 'front', mode: 'live', v: 2 }, round: last, history: [listed('2026-12-31', 'Front 9', scores, { mode: 'live', modes: ['live'] }), listed('2026-12-29', 'Front 9', par(FRONT), { with: ['Leo'] }), listed('2026-12-29', '4 of 18 holes', [5, 4, 4, 6])] };
    const mac = await phone(b, h, { width: 1280, tab: 'home', store: { [LS + '.u-gus.game']: was } });
    ok(await until(() => mine(h).length === 3), 'they’re in his account as soon as the site’s open', mine(h));
    ok(mine(h).map((r) => `${r.date} ${RC.label(r)} ${RC.strokes(r)} ${r.how}`).join('|') === '2026-12-29 4 of 18 holes 19 swing|2026-12-29 Front 9 36 swing|2026-12-31 Front 9 40 live' && mine(h)[1].with.join() === 'Leo', 'all of them, oldest first', mine(h));
    ok(mine(h)[2].id === RC.idOf(last) && mine(h)[2].drives[1] === 244 && mine(h)[2].pins[3] === 14 && !mine(h)[1].drives, 'the one it still had whole with its tee shots', mine(h));
    ok(!('history' in (await kept(mac, 'u-gus.game'))) && (await kept(mac, 'u-gus.game')).round.finished, 'the list’s gone from the computer, and nothing else is', await kept(mac, 'u-gus.game'));
    const n = h.puts.length;
    await mac.reload(); await mac.waitForSelector('.view:not([hidden])'); await mac.waitForTimeout(3600);
    ok(mine(h).length === 3 && h.puts.length === n, 'once is enough', [mine(h).length, h.puts.length - n]);
    // his phone has one of its own, and some that can't be read
    const p = await phone(b, h, { store: { [LS + '.u-gus.game']: { v: 1, history: [listed('2026-12-29', 'Front 9', par(FRONT).map((x) => x + 1)), { date: 'yesterday' }, null] } } });
    ok(await until(() => mine(h).length === 4) && RC.strokes(mine(h).find((r) => r.scores[0] === 5 && r.scores.length === 9 && r.date === '2026-12-29')) === 45, 'the phone’s go with them, and none is lost', mine(h).map((r) => r.id));
    ok(/^Your rounds ?Last one 40 \(\+4\), Dec 31, 2026$/.test(await row(p, 'gm-past')), 'and it has them all', await row(p, 'gm-past'));
    await p.close(); await mac.close();
  },

  async 'a game on one screen, each on his own page'(b) {
    const h = hub();
    h.share('leo', 'gus', 'change'); h.share('nate', 'gus', 'look');
    // Nate's own, which Gus can look at and not change
    h.change('nate', (f) => { f.game_rounds = [RC.keep(round(ALL, par(ALL).map((x) => x + 1), { 8: 2, 2: 199 }, { seed: 5, started: '2026-12-20' }), { date: '2026-12-20', time: '10:00' })]; });
    const p = await phone(b, h, { store: { [LS + '.u-gus.game']: { v: 1, last: { course: 'harding-park', tee: 'white', holes: 'front', mode: 'live', v: 2 } } } });
    ok(await until(async () => /^Course records ?Best 18 holes: 90 \(\+18\)$/.test(await row(p, 'gm-rec'))), 'a record of somebody’s whose page he can open', await row(p, 'gm-rec'));
    ok(!(await p.locator('#fold-gm-past').count()), 'and none of his own rounds yet');
    for (const v of ['u-leo', 'u-nate']) await p.click(A('tg-who', { v }));
    await p.click(A('tg-start'));
    await p.waitForSelector('#game .gm-canvas', { timeout: 15000 });
    // eight holes played, by all three
    const cards = [round(FRONT, EIGHT.map((x) => x + 1), { 1: 250 }), round(FRONT, EIGHT, { 2: 262, 8: 6 }), round(FRONT, EIGHT.map((x) => x + 2), { 1: 300 })].map((r) => r.cards);
    await p.evaluate(([at, list]) => { const t = JSON.parse(localStorage.getItem(at)), m = t.match; m.players.forEach((q, i) => { q.round.cards = list[i]; q.round.idx = 8; q.round.ball = null; }); Object.assign(m, { hole: 8, ready: null, up: null }); localStorage.setItem(at, JSON.stringify(t)); }, [LS + '.together', cards]);
    await p.reload();
    for (let i = 0; i < 3; i++) await pickUp(p);
    await p.click(A('tg-next'));
    ok(await until(async () => /Leo wins/.test(await text(p, '#view-game'))), 'it’s over', await text(p, '#view-game'));
    ok((await all(p, '#view-game .pb li')).join('|') === 'Best front 9, White tees: Leo, 41 (+5)The first one here to beat|Longest drive: Leo, 262 yds on hole 2It was 199 yds, Nate, Dec 20, 2026', 'whose records there are, and what they beat (Nate’s page isn’t one this screen can write on, so his count for nothing)', await all(p, '#view-game .pb li'));
    await picture(p, 'together');
    ok(await until(() => mine(h).length === 1 && mine(h, 'leo').length === 1, 9000), 'Gus’s is in his account and Leo’s in Leo’s', [mine(h), mine(h, 'leo')]);
    const g = mine(h)[0], l = mine(h, 'leo')[0];
    ok(g.id === l.id && g.with.join() === 'Leo,Nate' && l.with.join() === 'Gus,Nate' && RC.strokes(g) === RC.strokes(l) + 8 && l.pins[8] === 6, 'each with his own scores, and who he played with', [g, l]);
    ok(mine(h, 'nate').length === 1 && h.puts.every((x) => x.id !== 'nate' && x.by === 'gus'), 'and nothing of it’s on Nate’s, which is only his to look at', h.puts);
    await p.click(A('tg-again'));
    await open(p, 'gm-past'); await p.click(A('gm-past'));
    ok(/^Hole ?Par ?Gus ?Leo/.test(await text(p, '.gm-past-in .tg-card')) && /with Leo and Nate/.test(await text(p, A('gm-past'))), 'opened, it has the card of everybody whose page he can open', [await text(p, '.gm-past-in .tg-card'), await text(p, A('gm-past'))]);
    await open(p, 'gm-rec');
    ok((await recs(p)).join('|') === 'Best 18 holes90 (+18)White tees · Nate · Dec 20, 2026|Best front 941 (+5)White tees · Leo · Jan 2|Longest drive262 ydsHole 2 · Leo · Jan 2|Closest to the pin2 ftHole 8 · Nate · Dec 20, 2026' && /Everybody whose page you can open is in it\./.test(await text(p, '#fold-gm-rec .hint')), 'the course’s records, with whose they are', await recs(p));
    await looks(p, 'a game and the records, open');
    await picture(p, 'records');
    ok(/Leo won/.test(await text(p, '#fold-tg-past > summary')), 'and the game’s among the games together, as ever', await text(p, '#fold-tg-past > summary'));
    // one of the others by himself, his page one this screen can change
    await p.click(A('tg-who', { v: 'u-gus' })); await p.click(A('tg-who', { v: 'u-nate' }));
    await p.click(A('gm-set', { k: 'holes', v: 'one' }));
    await p.click(A('tg-start'));
    await pickUp(p);
    ok(await until(() => mine(h, 'leo').length === 2, 9000) && mine(h).length === 1 && !mine(h, 'leo').find((r) => r.id !== l.id).with, 'one he plays by himself goes on his own page too, and not on Gus’s', [mine(h), mine(h, 'leo')]);
    await p.close();
  },

  async 'ended early with no signal, all of them erased, and a copy'(b) {
    const h = hub(), p = await phone(b, h, { store: { [LS + '.u-gus.game']: going(ALL, par(ALL).slice(0, 4), { 1: 240, 3: 0 }) } });
    await p.waitForSelector(A('gm-pickup'), { timeout: 15000 });
    h.down = true;
    await p.click(A('gm-quit'));
    ok(/^End this round\? Your 4 holes so far go in Your rounds\.$/.test(p.says.pop()) && await until(async () => await text(p, '#toast') === 'New course records: longest drive 240 yds and closest to the pin Hole in one'), 'a round he ends early says what it set', [p.says, await text(p, '#toast')]);
    await open(p, 'gm-past');
    ok(await until(async () => /Try again/.test(await text(p, '#gmSync'))) && /^Not in your account yet\./.test(await text(p, '#gmSync')) && /4 of 18 holes/.test(await text(p, A('gm-past'))), 'with no signal it waits on the phone, and says so', [await text(p, '#gmSync'), await text(p, A('gm-past'))]);
    await p.click(A('gm-past'));
    ok(await text(p, '.gm-past-in .note') === 'Longest drive 240 yds, on hole 1. A hole in one on hole 3.', 'its card opens all the same', await text(p, '.gm-past-in .note'));
    await p.reload(); await p.waitForSelector('#fold-gm-past');
    ok(/Last one 16 \(Even\), Jan 2/.test(await row(p, 'gm-past')) && !mine(h).length, 'and it’s there when the page is opened again', await row(p, 'gm-past'));
    h.down = false;
    await open(p, 'gm-past');
    if (await p.locator('#gmSync ' + A('sg-sync')).count()) await p.click('#gmSync ' + A('sg-sync')); else await p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await until(() => mine(h).length === 1) && await until(async () => await text(p, '#gmSync') === '✓ Saved in your account.'), 'then it goes up', [mine(h), await text(p, '#gmSync')]);
    // eleven more from another device, and the list a few at a time
    h.change('gus', (f) => { f.game_rounds = Array.from({ length: 11 }, (_, i) => RC.keep(round(FRONT, par(FRONT).map((x) => x + 1), {}, { seed: 500 + i, started: `2026-12-${10 + i}` }), { date: `2026-12-${10 + i}`, time: '10:00' })).concat(f.game_rounds); });
    await p.reload(); await p.waitForSelector('#fold-gm-past');
    ok(await until(async () => { await open(p, 'gm-past'); return await p.locator(A('gm-past')).count() === 8; }) && await text(p, A('gm-past-more')) === 'Show 4 more', 'the latest eight, with the rest a tap away', [await p.locator(A('gm-past')).count(), await text(p, A('gm-past-more'))]);
    await p.click(A('gm-past-more'));
    ok(await p.locator(A('gm-past')).count() === 12 && !(await p.locator(A('gm-past-more')).count()), 'all twelve', await p.locator(A('gm-past')).count());
    // a copy of his page has them
    await p.click('#acBtn'); await open(p, 'ac-data'); await p.click('#fold-ac-data ' + A('open-data'));
    const [file] = await Promise.all([p.waitForEvent('download'), p.click(A('export-json'))]), copy = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'sims-')), 'copy.json');
    await file.saveAs(copy);
    ok(JSON.parse(fs.readFileSync(copy, 'utf8')).game_rounds.length === 12, 'a copy of his page has them', Object.keys(JSON.parse(fs.readFileSync(copy, 'utf8'))));
    // erased
    await p.evaluate(() => { window.location.hash = '#game'; }); await p.reload(); await p.waitForSelector('#fold-gm-past'); await open(p, 'gm-past');
    await p.click(A('gm-erase'));
    ok(p.says.pop() === 'Erase all of your rounds in the Game? All 12 go from all your devices, and so do any course records in them.' && !(await p.locator('#fold-gm-past').count()) && /None here yet/.test(await row(p, 'gm-rec')), 'all of them erased, after asking', [p.says, await row(p, 'gm-rec')]);
    ok(await until(() => !mine(h).length), 'from his account too', mine(h).length);
    // and brought back from the copy
    await p.click('#acBtn'); await open(p, 'ac-data'); await p.click('#fold-ac-data ' + A('open-data'));
    const [pick] = await Promise.all([p.waitForEvent('filechooser'), p.click(A('import-json'))]);
    await pick.setFiles(copy);
    ok(await until(() => mine(h).length === 12, 9000), 'and back again from the copy', [mine(h).length, await text(p, '#toast')]);
    fs.unlinkSync(copy); fs.rmdirSync(path.dirname(copy));
    await p.close();
  }
};

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  // two at a time: a hole takes a while to draw with no graphics chip
  await Promise.all([1, 2].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
