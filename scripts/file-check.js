#!/usr/bin/env node
// Checks adding shots from a file (README, "Shots from a file") end to end in a browser, with made-up files laid out the way each
// launch monitor's app does (tests/shotfiles.js), a pretend GitHub (hub.js) and a pretend Firebase (tests/cloud.js): a day's file
// saved for every phone, and the same one again; days to tick; a club, a unit and a day the file doesn't say; two people's shots;
// files that can't be read, and photos picked by mistake; a column read wrong; a range plan marking the balls; no signal, no key;
// somebody new with an account; a long history; and every page of it at three sizes, against ui-check.js's rules. Needs Playwright
// (preinstalled in Claude's cloud sessions). Usage: node scripts/file-check.js [dir for screenshots]
//        (PORT=8876 to choose the port, ONLY=part of a check's name for just those)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js'), F = require('../js/files.js');
const { SHOTS, LAY, NAME, excel, zip } = require('../tests/shotfiles.js'), { cloud } = require('../tests/cloud.js'), { audit } = require('./ui-check.js');
const { hub, until, ours, firebase, person, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', LS = 'golfTracker.v3';
const DAY = '2026-11-15';   // the day in the made-up files
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 600)}`}`); } }

// A phone: its own storage, looking at this pretend GitHub. x: somebody with an account (person), on the pretend Firebase g;
// without one it's Dad's, or player's.
async function phone(browser, h, { player = 'dad', key = true, width = 390, height = 844, g = null, x = null, tab = '#sessions' } = {}) {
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
  if (key && !x) await ctx.addInitScript((k) => localStorage.setItem(k, 'test-key-not-real'), LS + '.githubToken'); // (not a key: the pretend GitHub takes anything)
  await p.goto(`${BASE}${x ? '' : `?player=${player}`}${tab}`);
  await p.waitForFunction(() => document.querySelector('main') && document.body.innerText.length > 40);
  if (tab === '#sessions') await p.waitForSelector('.pic-start');
  return Object.assign(p, { errors, sent, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const flat = (t) => t.replace(/\s+/g, ' ').trim();
const text = (p, q) => p.locator(q).first().textContent({ timeout: 3000 }).then(flat).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map(flat));
const view = (p) => text(p, '#view-sessions');
const button = (p) => text(p, '.pic-save button');
// A file as the phone hands it over. t: its words, or its bytes.
const file = (name, t, utf16) => ({ name, mimeType: 'application/octet-stream', buffer: typeof t === 'string' ? Buffer.from(utf16 ? '\ufeff' + t : t, utf16 ? 'utf16le' : 'utf8') : Buffer.from(t) });
const laid = (kind) => { const f = LAY[kind](); return file(f.name, f.text, f.utf16); };
const pick = async (p, ...files) => { await p.setInputFiles('#filFile', files); await p.waitForFunction(() => { const v = document.querySelector('#view-sessions'); return v && !/Reading the file|Getting the file reader/.test(v.textContent); }); await p.waitForTimeout(30); };
const set = async (p, q, v) => { await p.fill(q, v); await p.dispatchEvent(q, 'change'); };
const choose = (p, q, v) => p.selectOption(q, v);
const save = async (p) => { await p.click(A('fil-save')); await p.waitForFunction(() => !document.querySelector('[data-action="fil-save"]')); };
const session = (h, id, pid = 'dad') => h.file(pid).sessions.find((s) => s.id === id) || { shots: [], notes: [] };
const nums = (s) => s.shots.map((x) => [x.time, x.club, x.carry_yds, x.total_yds, x.ball_speed_mph, x.offline_ft].join(' '));
const picture = async (p, name) => { if (OUT) { await p.waitForTimeout(60); await p.screenshot({ path: path.join(OUT, `file-${name}.png`), fullPage: true }); } };
// (what the made-up shots come to: the side in feet, as the tracker keeps it)
const WANT = SHOTS.map((x) => [x.t.slice(0, 5), x.club, x.carry, x.total, x.ball, C.roundHalfEven(x.side * 3, 1)].join(' '));

const CHECKS = {
  async 'a day’s file, to every phone'(b) {
    const h = hub(), p = await phone(b, h);
    ok((await all(p, '.pic-start .set-title')).join() === 'Add shots from photos,Add shots from a file', 'Sessions has a row for photos and one for a file', await all(p, '.pic-start .set-title'));
    await pick(p, laid('garmin'));
    ok(await text(p, '#view-sessions h3') === '10 shots read' && /From a Garmin Approach R10 file, 10:02 AM to 10:34 AM/.test(await view(p)), 'every shot, and whose file it is', (await view(p)).slice(0, 300));
    ok(await p.inputValue('#filDate') === DAY && /From the file\./.test(await view(p)) && await p.inputValue('#filDev') === 'Garmin Approach R10', 'the day and the launch monitor come from the file', [await p.inputValue('#filDate'), await p.inputValue('#filDev')]);
    ok(!(await p.locator('#filAsks').count()) && await button(p) === 'Add 10 shots to Dad’s', 'nothing to ask, so it’s ready', await button(p));
    ok(!(await p.locator(A('pic-who')).count()), 'and it doesn’t ask whose they are: they’re whoever’s signed in');
    await picture(p, 'ready');
    await set(p, '#filBay', 'Bay 12'); await set(p, '#filTemp', '61');
    await save(p);
    ok(await until(() => h.puts.length === 1) && h.puts[0].message === `Add 10 shots for Dad from ${DAY} (PW, 7i, 5hy, Driver) from the tracker`, 'one save to GitHub, with a clear message', h.puts);
    const s = session(h, `${DAY}-garmin`);
    ok(JSON.stringify(nums(s)) === JSON.stringify(WANT), 'every number as the file has it, in the order they were hit (the file has the newest first)', nums(s));
    ok(s.device === 'Garmin Approach R10' && s.bay === 12 && s.temp_f === 61 && s.shot_level_data === true && !C.fileTrouble(s) && s.shots.every((x, i) => x.id === `${DAY}-garmin-${String(i + 1).padStart(3, '0')}`), 'a session like the others', { ...s, shots: s.shots[0] });
    ok(/From a file/.test(s.notes[0]) && /Date from the file/.test(s.date_note) && !/Someone|DrivingRange|\.csv/.test(JSON.stringify(h.file('dad').sessions)), 'it says it came from a file, and nothing of the file’s name or the name in it is kept', [s.notes, s.date_note]);
    ok(s.shots.every((x) => C.isNum(x.launch_dir_deg) && C.isNum(x.club_speed_mph) && C.isNum(x.spin_rpm) && x.curve_ft === null) && !('partial' in s.shots[2]) && s.metrics_not_available.indexOf('curve_ft') >= 0, 'what it measures that Toptracer doesn’t is kept, and what it doesn’t is blank', s.shots[3]);
    ok(!p.sent.some((q) => /Someone|DrivingRange/.test(q)), 'and the file itself went nowhere');
    ok(/Garmin Approach R10/.test(await view(p)) && /10 shots/.test(await view(p)) && await until(() => p.evaluate((k) => { const l = JSON.parse(localStorage.getItem(k) || '{}'); return !(l.sessions || []).length && !Object.keys(l.outbox || {}).length; }, `${LS}.dad.local`)), 'it opens on the session, with nothing left waiting', (await view(p)).slice(0, 200));
    await p.click(A('close-session'));
    // the same one again, and Home, which knows how his shots get here now
    await pick(p, laid('garmin'));
    ok(/already have every one of these shots/.test(await text(p, '.pic-save')) && !(await p.locator(A('fil-save')).count()), 'the same file again: nothing to add', await text(p, '.pic-save'));
    await p.click('nav.tabs [data-tab="home"]');
    ok(/After the range ?A file to check/.test(await text(p, A('hm-after'))), 'left half checked, Home says so', await text(p, A('hm-after')));
    await p.click(A('hm-after'));
    ok(/Shots from a file/.test(await view(p)), 'and goes back to it');
    await p.click(A('fil-close'));
    await p.click('nav.tabs [data-tab="home"]');
    const was = await text(p, A('hm-after')), dates = h.file('dad').sessions.map((x) => x.date).sort().pop();
    ok(/Add your photos/.test(was) && dates > DAY, 'his last session was Toptracer’s, so After the range is for photos', [was, dates]);
    // it gives the direction a ball starts in and no curve: Stats works the shape out from that, and says so
    await p.click('nav.tabs [data-tab="stats"]');
    await p.selectOption('#scope', `${DAY}-garmin`);
    await p.click('#fold-shape > summary');
    ok(await until(async () => /7 iron/.test(await text(p, '#shapeCard'))) && /finishes? \d+ yds? (left|right)/.test(await text(p, '#shapeCard')) && /the curve is worked out from that and where it finished/.test(await text(p, '#shapeCard')), 'Stats has its shot shape, from the direction each one started in', await text(p, '#shapeCard'));
    await picture(p, 'shape');
    await p.close();
  },
  async 'days to tick'(b) {
    // four days in one file, and one of them there already
    const day = (d) => SHOTS.map((x, i) => [`2026-11-${d}T${x.t}`, NAME[x.club], x.carry + (d % 7), x.total + (d % 7), x.ball, x.side, i + 1].join(','));
    const t = ['DateTime,Club,Carry (yds),Total (yds),BallSpeed (mph),Offline (yds),ShotNo'].concat(...[21, 18, 16, 15].map(day)).join('\n'), h = hub(), p = await phone(b, h);
    await pick(p, file('GSPro_range.csv', t));
    ok(await text(p, '#view-sessions h3') === '40 shots read' && (await all(p, '.fil-day strong')).join() === 'Nov 21, 2026,Nov 18, 2026,Nov 16, 2026,Nov 15, 2026', 'four days, the newest first', await all(p, '.fil-day'));
    ok(await button(p) === 'Add 40 shots to Dad’s' && !(await p.locator('#filDate, #filBay').count()), 'all of them ticked, with no one day to change', await button(p));
    await p.click('.fil-day >> nth=1');
    ok(await button(p) === 'Add 30 shots to Dad’s' && !/Nov 18, 2026/.test((await all(p, '.fil-dayh')).join()) && (await all(p, '.fil-dayh'))[0] === 'Nov 15, 2026', 'one unticked, and its shots aren’t listed', [await button(p), await all(p, '.fil-dayh')]);
    await picture(p, 'days');
    await p.click(A('fil-days'));
    ok(await button(p) === 'Add 40 shots to Dad’s', 'all of them again');
    await p.click(A('fil-days'));
    ok(/Tick a day to add its shots/.test(await text(p, '.pic-save')), 'none of them', await text(p, '.pic-save'));
    for (const n of [0, 3]) await p.click(`.fil-day >> nth=${n}`);
    await save(p);
    ok(await until(() => h.puts.length === 1) && h.puts[0].message === 'Add 20 shots for Dad from 2 sessions (2026-11-15 to 2026-11-21) from the tracker', 'two days in one save', h.puts);
    ok(session(h, '2026-11-15-gspro').shots.length === 10 && session(h, '2026-11-21-gspro').shots.length === 10 && !session(h, '2026-11-18-gspro').shots.length, 'a session each, and not the ones he left', h.file('dad').sessions.map((s) => s.id));
    ok(/Sessions/.test(await text(p, '#view-sessions h2')) && await p.locator('.session-card').count() > 2, 'and back to the list');
    // the same file later on: only what isn't there
    await pick(p, file('GSPro_range.csv', t));
    ok((await all(p, '.fil-sub')).map((x) => /all here already/.test(x)).join() === 'true,false,false,true' && await button(p) === 'Add 20 shots to Dad’s', 'the same history later: it says which days are here', await all(p, '.fil-sub'));
    await p.close();
  },
  async 'a club, a unit and a day it doesn’t say'(b) {
    const h = hub(), p = await phone(b, h), side = (x, i) => C.roundHalfEven(x.carry * 0.155 * (i % 3 === 1 ? -1.1 : 0.95), 1);
    const t = ['Club,Carry,Total,Ball Speed,Side'].concat(SHOTS.map((x, i) => [x.club === 'Driver' ? 'The Big Dog' : x.club === 'PW' ? 'Chipper' : NAME[x.club], x.carry, x.total, x.ball, side(x, i)].join(',')), ['7 Iron,139.2,150.1,105.2,8.8']).join('\n');
    await pick(p, file('range.csv', t));
    ok(await button(p) === 'Check 3 things first' && await p.locator(A('fil-save')).isDisabled() && /Check 3 things/.test(await text(p, '#filAsks h3')), 'three things to say first', [await button(p), await text(p, '#filAsks')]);
    ok(/Which club is “Chipper”\? \(3 shots\)/.test(await text(p, '#filAsks')) && /Which club is “The Big Dog”\? \(2 shots\)/.test(await text(p, '#filAsks')) && /that carried [\d.]+ yds finished [\d.]+ to the (left|right)\. Is that yards or feet\?/.test(await text(p, '#filAsks')), 'the two names it doesn’t know, and what the side is in, with one of his own shots', await text(p, '#filAsks'));
    await picture(p, 'asks');
    await choose(p, '#filAsks select[data-words="The Big Dog"]', 'Driver');
    await choose(p, '#filAsks select[data-words="Chipper"]', 'out');
    ok(await button(p) === 'Check 1 thing first' && /“The Big Dog”: driver/.test(await text(p, '#filAsks')) && /“Chipper”: left out/.test(await text(p, '#filAsks')) && await text(p, '#view-sessions h3') === '8 shots read', 'one’s the driver, and the other’s left out', await text(p, '#filAsks'));
    await p.click(A('fil-unit', { u: 'yd' }));
    ok(await text(p, '#filAsks h3') === 'All checked' && await button(p) === 'Pick the day first' && await p.inputValue('#filDev') === 'Rapsodo MLM2PRO' && /The file doesn’t say, so make sure it’s right/.test(await view(p)), 'all checked, and then the day; the launch monitor’s the one he had last, and it says that’s a guess', await button(p));
    // he can change his mind about any of them
    await p.click(A('fil-again', { id: 'club:Chipper' }));
    ok(await button(p) === 'Check 1 thing first' && await text(p, '#view-sessions h3') === '11 shots read', 'a second thought about one', await text(p, '#filAsks'));
    await choose(p, '#filAsks select[data-words="Chipper"]', 'PW');
    ok(/The file doesn’t say which day/.test(await view(p)) && /when the file was saved/.test(await text(p, A('fil-saved'))), 'it says the day isn’t in it, with the day it was saved to tap', await view(p));
    await p.click(A('fil-saved'));
    const day = await p.inputValue('#filDate');
    ok(/^20\d\d-\d\d-\d\d$/.test(day) && await button(p) === 'Add 11 shots to Dad’s', 'tapped', [day, await button(p)]);
    await set(p, '#filDate', '2026-11-20');
    await choose(p, '#filDev', 'SkyTrak');
    await save(p);
    ok(await until(() => h.puts.length === 1), 'saved', h.puts);
    const s = session(h, '2026-11-20-skytrak');
    ok(s.shots.length === 11 && s.device === 'SkyTrak' && s.shots.map((x) => x.club).join() === 'PW,PW,PW,7i,7i,7i,5hy,5hy,Driver,Driver,7i' && s.shots[0].offline_ft === C.roundHalfEven(side(SHOTS[0], 0) * 3, 1) && s.shots[0].time === null, 'with everything he said, in the file’s order', [s.device, nums(s)]);
    ok(/Date picked on the phone/.test(s.date_note) && !/clock|times/.test(s.date_note) && /were read as/.test(s.notes[1] || '') && /yards/.test(s.notes[1]), 'and the session says what was read into it', [s.date_note, s.notes]);
    await p.close();
  },
  async 'two people’s shots'(b) {
    const h = hub(), p = await phone(b, h), t = ['Date,Time,Player,Club,Carry (yds),Total (yds),Offline (yds)'].concat(SHOTS.map((x, i) => [DAY, x.t, i % 5 ? 'Somebody' : 'Another One', NAME[x.club], x.carry, x.total, x.side].join(','))).join('\n');
    await pick(p, file('trackman.csv', t));
    ok(/There are 2 people’s shots in it\. Which are Dad’s\?/.test(await text(p, '#filAsks')) && await button(p) === 'Check 1 thing first', 'it asks which are his', await text(p, '#filAsks'));
    await picture(p, 'who');
    await p.click(`${A('fil-who')}:has-text("Somebody")`);
    ok(await text(p, '#view-sessions h3') === '8 shots read' && /2 shots by somebody else were left out/.test(await view(p)) && /Only Somebody’s shots/.test(await text(p, '#filAsks')), 'and only those are left', (await view(p)).slice(0, 300));
    await save(p);
    ok(await until(() => h.puts.length === 1) && session(h, `${DAY}-trackman`).shots.length === 8 && !/Somebody|Another One/.test(h.files['data/dad_golf_data.json'].text), 'eight saved, and neither name', h.puts);
    await p.close();
  },
  async 'files that can’t be read, and pictures'(b) {
    const h = hub(), p = await phone(b, h);
    await pick(p, file('report.pdf', '%PDF-1.7 something'), file('notes.txt', 'Hit it well today\nLess so on Sunday'), file('empty.csv', ''));
    ok(/No shots found/.test(await view(p)) && /report\.pdf: it’s a PDF/.test(await view(p)) && /notes\.txt: the top of the list has to say/.test(await view(p)) && /empty\.csv: there’s nothing in it/.test(await view(p)), 'it says what’s wrong with each', await view(p));
    await picture(p, 'none');
    await pick(p, laid('rapsodo'));
    ok(await text(p, '#view-sessions h3') === '10 shots read' && await p.inputValue('#filDev') === 'Rapsodo MLM2PRO', 'the right one with them, and it’s read', (await view(p)).slice(0, 300));
    // the files, and what's in each: any can go
    await p.click('.fil-how summary');
    ok((await all(p, '.fil-files .fil-n')).join() === 'Not read,Not read,Not read,10 shots', 'each file with its shots', await all(p, '.fil-files li'));
    for (let i = 0; i < 3; i++) { await p.evaluate(() => { document.querySelector('.fil-how').open = true; }); await p.click(`${A('fil-drop')} >> nth=0`); }
    ok(!/report\.pdf/.test(await view(p)) && await p.locator('.fil-files li').count() === 1, 'the others taken out');
    await p.evaluate(() => { document.querySelector('.fil-how').open = true; });
    await p.click(A('fil-drop'));
    ok(/Sessions/.test(await text(p, '#view-sessions h2')) && await p.locator('.session-card').count() > 1, 'and with none left, back to the list', (await view(p)).slice(0, 100));
    // photos picked here by mistake go to the photo reader
    await p.setInputFiles('#filFile', [path.join(ROOT, 'tests', 'fixtures', 'range-screen-1.png')]);
    await p.waitForSelector('.pic-row', { timeout: 60000 });
    ok(/Shots from photos/.test(await view(p)) && /9 shots read/.test(await view(p)), 'a photo goes to the photo reader', (await view(p)).slice(0, 200));
    await p.click(A('pic-close'));
    // an Excel file with a sheet a club, one of them hidden, and one that's been cut short
    const rows = (c) => [['Date', 'Time', 'Carry (yds)', 'Total (yds)', 'Ball Speed (mph)', 'Offline (yds)']].concat(SHOTS.filter((x) => x.club === c).map((x) => [46341, x.t, x.carry, x.total, x.ball, x.side])), xl = excel(['PW', '7i', '5hy', 'Driver'].map((c) => ({ name: NAME[c], rows: rows(c), hidden: c === 'Driver' })));
    await pick(p, file('range.xlsx', xl), file('half.xlsx', xl.slice(0, 900)), file('all.zip', zip({ 'range.csv': 'Club,Carry\n7i,140' })));
    ok(await text(p, '#view-sessions h3') === '8 shots read' && (await all(p, '.pic-clubs .chip')).join() === 'PW 3,7i 3,5hy 2' && await p.inputValue('#filDate') === '2026-11-15', 'an Excel file, a sheet for each club', [await all(p, '.pic-clubs .chip'), await p.inputValue('#filDate').catch(() => '')]);
    ok(/half\.xlsx: it’s an Excel file this can’t open/.test(await view(p)) && /all\.zip: it’s a zip file/.test(await view(p)), 'and what’s wrong with the other two', await text(p, '.pic-warn'));
    ok(!h.puts.length, 'nothing saved by any of it');
    await p.close();
  },
  async 'put right by hand'(b) {
    // the total's called something odd, and the side's the other way round
    const h = hub(), p = await phone(b, h), t = ['Date,Time,Club,Carry (yds),Finish (yds),Offline (yds)'].concat(SHOTS.map((x) => [DAY, x.t, NAME[x.club], x.carry, x.total, -x.side].join(','))).join('\n');
    await pick(p, file('mevo.csv', t));
    await p.evaluate(() => { document.querySelector('.fil-how').open = true; });
    ok(/^What it didn’t find \(\d+\)$/.test(await text(p, '.fil-miss summary')) && !(await p.locator('#fc_total_yds').isVisible()) && await p.locator('#fc_carry_yds').isVisible(), 'what it found, then what it didn’t', await text(p, '.fil-miss summary'));
    await p.click('.fil-miss summary');
    ok(await p.inputValue('#fc_total_yds') === '' && /Finish \(yds\)/.test(await text(p, '#fc_total_yds')), 'a column it didn’t know is there to pick', await text(p, '#fc_total_yds'));
    await picture(p, 'columns');
    await choose(p, '#fc_total_yds', { label: 'Finish (yds)' });
    await p.check('#filFlip');
    ok(await p.locator('.fil-how').evaluate((d) => d.open), 'the list of columns stays open while he’s at it');
    const row = () => text(p, '.pic-row:nth-of-type(4)');
    ok(/10:09 AM · 7i ?137\.6 carry · 146\.9 total/.test(await row()) && /9\.8 yds left/.test(await row()), 'the total, and left and right the right way round', await row());
    // one club for all its shots, one shot's club, and one left out
    await p.click(A('fil-club', { club: '5hy' }));
    await choose(p, '#filReclub', '4hy');
    await p.click('.pic-row:nth-of-type(4) .pic-rowbtn');
    await choose(p, '.pic-row:nth-of-type(4) select[data-change="fil-shotclub"]', '8i');
    ok(/· 8i/.test(await row()) && (await all(p, '.pic-clubs .chip')).join() === 'PW 3,8i 1,7i 2,4hy 2,Driver 2', 'clubs changed, one shot’s and all of one', await all(p, '.pic-clubs .chip'));
    await choose(p, '.pic-row:nth-of-type(4) .pic-ball select', 'half').catch(() => {});
    await picture(p, 'shot');
    await p.click('.pic-row:nth-of-type(3) .pic-rowbtn');
    await p.click(A('fil-out'));
    ok(await button(p) === 'Add 9 shots to Dad’s' && /Left out/.test(await text(p, '.pic-row:nth-of-type(3)')), 'and one left out', await button(p));
    await save(p);
    await until(() => h.puts.length === 1);
    const s = session(h, `${DAY}-flightscope-mevo`);
    ok(s.shots.map((x) => x.club).join() === 'PW,PW,8i,7i,7i,4hy,4hy,Driver,Driver' && s.shots[2].total_yds === 146.9 && s.shots[2].offline_ft === -29.4, 'saved as he said', [h.puts, nums(s)]);
    await p.close();
  },
  async 'a range plan marks the balls'(b) {
    const h = hub(), at = (from, to) => ({ from, to });
    h.change('dad', (f) => { (f.range_plans = f.range_plans || []).push({ id: `plan-${DAY}-100100`, date: DAY, steps: [{ kind: 'wedge', club: 'PW', balls: 3, partial: true, swing: '9:00', ...at('10:01:00', '10:05:00') }, { kind: 'full', club: '7i', balls: 3, ...at('10:05:00', '10:15:00') }, { kind: 'full', club: '5hy', balls: 2, ...at('10:15:00', '10:25:00') }, { kind: 'target', club: 'Driver', balls: 2, target_yds: 200, ...at('10:25:00', '10:36:00') }] }); });
    const p = await phone(b, h);
    await pick(p, laid('garmin'));
    ok(await p.locator('#picUse').isChecked() && /3wedge swings/.test(await text(p, '#picPlan')) && /2combine balls/.test(await text(p, '#picPlan')) && /5full swings/.test(await text(p, '#picPlan')), 'the file’s times say which balls were which', await text(p, '#picPlan'));
    await picture(p, 'plan');
    await p.click('.pic-row:nth-of-type(1) .pic-rowbtn');
    await choose(p, '.pic-row:nth-of-type(1) .pic-ball select', 'full');
    ok(/6full swings/.test(await text(p, '#picPlan')), 'and one can be put right', await text(p, '#picPlan'));
    await save(p);
    await until(() => h.puts.length === 1);
    ok(session(h, `${DAY}-garmin`).shots.map((x) => x.swing || (x.target_yds ? 't' + x.target_yds : '-')).join(' ') === '- 9:00 9:00 - - - - - t200 t200' && session(h, `${DAY}-garmin`).notes.some((n) => /range plan/.test(n)), 'saved with their marks', session(h, `${DAY}-garmin`).shots.map((x) => [x.club, x.swing, x.target_yds]));
    await p.close();
  },
  async 'no signal, and no key'(b) {
    const h = hub(), p = await phone(b, h);
    await pick(p, laid('foresight'));
    ok(await p.inputValue('#filDate') === DAY && await p.inputValue('#filDev') === 'Foresight', 'a file with its day over the clubs');
    h.down = true;
    await save(p);
    ok(await until(async () => /Not on other phones yet/.test(await text(p, '#seSync'))) && !h.puts.length, 'no signal: it’s on this phone, and says so', await text(p, '#seSync'));
    h.down = false;
    await p.click(A('session-sync'));
    ok(await until(() => h.puts.length === 1) && session(h, `${DAY}-foresight`).shots.length === 10, '“Try again” saves it', h.puts);
    await p.close();
    const q = await phone(b, h, { key: false, player: 'brother' });
    await pick(q, laid('skytrak'));
    ok(/saved on this phone only/.test(await text(q, '.pic-save')), 'without the key it says so first', await text(q, '.pic-save'));
    ok(await until(async () => /Dad’s Nov 15 session already has \d+ of these 10 shots, so check whose they are/.test(await view(q))), 'and somebody else’s shots are noticed', await all(q, '.pic-warn'));
    await save(q);
    ok(/Saved on this phone only/.test(await text(q, '#seSync')) && h.puts.length === 1, 'and after', await text(q, '#seSync'));
    await q.close();
  },
  async 'somebody new, with an account'(b) {
    const h = hub(), g = cloud(), x = await person(g, { name: 'Uncle Ray', email: 'ray@example.com', password: 'fairway-nine', family: null }), p = await phone(b, h, { g, x, tab: '' });
    await p.waitForSelector(A('hm-after'));
    ok(/After the range ?Add your shots/.test(await text(p, A('hm-after'))), 'Home asks for his shots', await text(p, A('hm-after')));
    await p.click(A('hm-after'));
    ok((await all(p, '.pic-start .set-title')).join() === 'Add shots from photos,Add shots from a file' && /launch monitor’s app can save a file/.test(await text(p, '.empty-card')), 'and shows him both ways', await text(p, '.empty-card'));
    await pick(p, laid('europe'));
    const page = await view(p);
    ok(/10 shots read/.test(page) && await p.inputValue('#filDate') === DAY && await p.inputValue('#filDev') === '' && await button(p) === 'Pick the launch monitor first', 'a file from abroad, with the day first and commas for points: only the launch monitor to say', [await p.inputValue('#filDate'), await button(p)]);
    await choose(p, '#filDev', 'Inrange');
    ok(/They go in your account/.test(await text(p, '.pic-save')) && !/\bDad\b|\bM[23]\b|GitHub|Matthew|data file/.test(await view(p)), 'in his own words', await view(p));
    await picture(p, 'account');
    await save(p);
    const his = () => x.acc.getFile().then((f) => JSON.parse(f.text) || {}, () => ({}));   // (nothing there until his first save lands)
    ok(await until(async () => ((await his()).sessions || []).length === 1), 'they’re in his account');
    const s = ((await his()).sessions || [])[0] || { shots: [] };
    ok(s.id === `${DAY}-inrange` && s.shots.length === 10 && s.shots.every((q, i) => Math.abs(q.carry_yds - SHOTS[i].carry) < 0.11 && Math.abs(q.ball_speed_mph - SHOTS[i].ball) < 0.11 && Math.abs(q.offline_ft - SHOTS[i].side * 3) < 0.31), 'in yards, feet and mph', nums(s));
    await p.click('nav.tabs [data-tab="home"]');
    ok(/After the range ?Add your file/.test(await text(p, A('hm-after'))), 'and After the range asks for a file from now on', await text(p, A('hm-after')));
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click(A('hm-after'))]);
    ok(chooser.isMultiple(), 'straight to picking it');
    ok(!h.puts.length, 'nothing went to the family’s files');
    await p.close();
  },
  async 'a long history'(b) {
    // 60 days of 60 shots: more than it takes at once
    const t = ['Date,Time,Club,Carry (yds),Total (yds),Ball Speed (mph),Offline (yds)'];
    for (let d = 0; d < 60; d++) for (let i = 0; i < 60; i++) { const x = SHOTS[i % 10]; t.push([new Date(Date.UTC(2026, 8, 20 + d)).toISOString().slice(0, 10), `1${i < 30 ? 0 : 1}:${String((i % 30) * 2).padStart(2, '0')}:0${i % 10}`, NAME[x.club], (x.carry + ((d * 7 + i * 3) % 13) - 6).toFixed(1), (x.total + ((d * 7 + i * 3) % 13) - 6).toFixed(1), x.ball, (x.side + (i % 7) - 3).toFixed(1)].join(',')); }
    const h = hub(), p = await phone(b, h), t0 = Date.now();
    await pick(p, file('ShotsHistory.csv', t.join('\n')));
    const took = Date.now() - t0;
    ok(/^3,000 shots read$/.test(await text(p, '#view-sessions h3')) && /These are the newest 3,000: 600 older shots were left out/.test(await view(p)), 'the newest 3,000, and it says so', [await text(p, '#view-sessions h3'), await all(p, '.card ul.plain')]);
    ok(took < 6000, 'read in a few seconds', took);
    ok(await p.locator('.fil-day').count() === 8 && /Show all 50/.test(await text(p, A('fil-alldays'))) && await p.locator('.pic-row').count() < 20, 'without a list a mile long', [await p.locator('.fil-day').count(), await p.locator('.pic-row').count()]);
    await picture(p, 'history');
    const slow = async (go) => { const s = Date.now(); await go(); return Date.now() - s; }, tap = await slow(() => p.click('.fil-day >> nth=2'));
    ok(tap < 2500 && /^Add 2,940 shots/.test(await button(p)), 'and a tap doesn’t hang it', [tap, await button(p)]);
    await p.click(A('fil-days')); await p.click(A('fil-days'));
    await p.click('.fil-day >> nth=0');
    await save(p);
    ok(await until(() => h.puts.length === 1) && /^Add 60 shots for Dad from 2026-11-18/.test(h.puts[0].message), 'just the newest day saved', h.puts);
    await p.close();
  },
  async 'every page of it, at three sizes'(b) {
    for (const [width, height] of [[320, 640], [390, 844], [1280, 900]]) {
      const h = hub(), p = await phone(b, h, { width, height }), look = async (what) => {
        await p.waitForTimeout(60);
        const r = await p.evaluate(audit, width), found = r.scroll > 1 ? [`${r.scroll}px too wide (${r.overflow.slice(0, 2).join(', ')})`] : [];
        ['small', 'taps', 'contrast'].forEach((k) => r[k].forEach((x) => found.push(`${k} ${x[0]} ${x[1]}`)));
        ok(!found.length, `${what} at ${width}`, found.slice(0, 6));
        await picture(p, `${width}-${what.replace(/\W+/g, '-')}`);
      };
      const open = () => p.evaluate(() => { document.querySelectorAll('#view-sessions details').forEach((d) => { d.open = true; }); });
      await look('the list of sessions');
      await pick(p, file('notes.txt', 'nothing in it'), file('a-file-with-a-very-long-name-from-some-app-2026-11-15_103500_export_final_v2.pdf', '%PDF-1.7'));
      await look('nothing found');
      await p.click(A('fil-close'));
      const t = ['Player,Club,Carry,Total,Ball Speed,Side'].concat(SHOTS.map((x, i) => [i % 4 ? 'Somebody' : 'Another', x.club === 'Driver' ? 'The Big Dog With The Very Long Name' : NAME[x.club], x.carry, x.total, x.ball, (x.carry * 0.155 * (i % 3 === 1 ? -1.1 : 0.95)).toFixed(1)].join(','))).join('\n');
      await pick(p, file('range.csv', t));
      await open();
      await look('questions');
      await p.click(`${A('fil-who')}:has-text("Somebody")`);
      await choose(p, '#filAsks select', 'Driver');
      if (await p.locator(A('fil-unit')).count()) await p.click(`${A('fil-unit')} >> nth=0`);
      await p.click('.pic-clubs .chip >> nth=0');
      await p.click('.pic-row:nth-of-type(2) .pic-rowbtn');
      await open();
      await look('all checked, a shot open');
      await p.click(A('fil-close'));
      const two = ['Date,Time,Club,Carry (yds),Offline (yds)'].concat(...['2026-11-15', '2026-11-16', ''].map((d) => SHOTS.map((x) => [d, x.t, NAME[x.club], x.carry, x.side].join(',')))).join('\n');
      await pick(p, file('trackman.csv', two), laid('garmin'));
      await open();
      await look('days, some with none');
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
