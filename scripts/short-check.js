#!/usr/bin/env node
// Checks the short-game tests (Practice, "Short game") end to end in a browser with a pretend GitHub:
// a putting test from start to finish, on this phone and another, one against the last, a phone that
// loses its place, no signal, another phone's test arriving meanwhile, no key, a backup, a test cut
// short or thrown away, chips on a green, and the goals, bests and stat book that use them. Needs
// Playwright (preinstalled in Claude's cloud sessions). Usage: node scripts/short-check.js [dir for
// screenshots]   (PORT=8817 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SG = require('../js/short.js'), BK = require('../js/book.js');
const { hub, until, ours, FILES } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); } }

// A phone with its own storage, on a player's Practice tab in the Short game section, looking at this
// pretend GitHub. says: what its confirm boxes asked (all answered OK).
async function phone(browser, h, { player = 'dad', key = true, width = 390, at = '2026-12-20T15:00:00', tab = 'tips' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, acceptDownloads: true });
  const p = await ctx.newPage(), errors = [], says = [];
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { says.push(d.message()); d.accept(); });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ctx.route(/api\.github\.com/, h.route);
  await ctx.route(new RegExp(`localhost:${PORT}/data/\\w+_golf_data\\.json`), h.site);
  await ours(ctx);
  if (key) await ctx.addInitScript(() => localStorage.setItem('golfTracker.v3.githubToken', 'test-key-not-real')); // not a key: the pretend GitHub takes anything
  await p.clock.install({ time: new Date(at) });
  await p.goto(`${BASE}?player=${player}#${tab}`);
  if (tab === 'tips') { await p.waitForSelector(A('practice-view', { view: 'short' })); await p.click(A('practice-view', { view: 'short' })); await p.waitForSelector('#sg-putt'); }
  return Object.assign(p, { errors, says, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const pressed = (p, q) => p.locator(q).first().getAttribute('aria-pressed');
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `short-${name}.png`), fullPage: true }); };
const tests = (h, id) => h.file(id).short_game_tests || [];
// Taps in how many counted from each spot, then saves (unless told not to).
async function mark(p, test, got) { for (const s of Object.keys(got)) await p.click(A('sg-got', { test, spot: s, v: got[s] })); }
async function doTest(p, test, got) { await p.click(A('sg-start', { test })); await mark(p, test, got); await p.click(A('sg-save', { test })); }
const made = (id, test, date, time, where, got) => ({ id, test, date, time, where, got });
const PUTTS = { 3: 5, 4: 4, 5: 3, 6: 1, 7: 1, 8: 1, 9: 0 };

const CHECKS = {
  async 'a putting test, start to finish'(b) {
    const h = hub(), p = await phone(b, h);
    ok((await all(p, '#view-tips .pv button')).join() === 'Range,Swing,Short game,Drills' && await p.locator('.sg').count() === 2, 'Practice has the section, with both tests in it', await all(p, '#view-tips .pv button'));
    ok(await p.locator('#sg-putt details:not([open]) .sg-how li').count() === 3 && await text(p, '#sgSync') === '', 'how to do it is a tap away, and there’s nothing to say about saving');
    await p.click(A('sg-start', { test: 'putt' }));
    ok(await p.locator('#sg-putt details[open] .sg-how li').count() === 3, 'and it’s open while he does his first');
    ok(await text(p, '#sg-putt .sg-sofar') === 'Nothing marked yet.' && await p.locator(A('sg-save', { test: 'putt' })).isDisabled() && await p.locator('#sg-putt .sg-row').count() === 7, 'seven spots, and nothing to save yet');
    ok(await p.evaluate(() => document.activeElement.id) === 'sg-putt-h', 'a screen reader starts from the test’s heading');
    await mark(p, 'putt', { 3: 5, 4: 4, 5: 2 });
    ok(await text(p, '#sg-putt .sg-sofar') === '11 of 15 from 3 to 6 ft so far, 4 spots to go.' && /needs 6 ft too/.test(await text(p, '#sg-putt .hint')), 'the count so far, and what a score needs', [await text(p, '#sg-putt .sg-sofar'), await text(p, '#sg-putt .hint')]);
    // a slip put right: the same tap takes it off, another moves it
    await p.click(A('sg-got', { test: 'putt', spot: 5, v: 2 }));
    ok(await pressed(p, A('sg-got', { test: 'putt', spot: 5, v: 2 })) === 'false' && /^9 of 10/.test(await text(p, '#sg-putt .sg-sofar')), 'the marked number tapped again comes off', await text(p, '#sg-putt .sg-sofar'));
    await p.click(A('sg-got', { test: 'putt', spot: 5, v: 4 }));
    await p.click(A('sg-got', { test: 'putt', spot: 5, v: 3 }));
    await p.click(A('sg-where', { test: 'putt', v: 'green' }));
    // the phone locks, and the page is loaded afresh
    await p.reload();
    await p.waitForSelector('#sg-putt .sg-row');
    ok(await pressed(p, A('sg-got', { test: 'putt', spot: 5, v: 3 })) === 'true' && await pressed(p, A('sg-got', { test: 'putt', spot: 5, v: 4 })) === 'false' && await pressed(p, A('sg-where', { test: 'putt', v: 'green' })) === 'true', 'loaded again, it’s where he left it');
    ok(!h.puts.length, 'and nothing has gone up half done', h.puts);
    await p.click(A('sg-where', { test: 'putt', v: 'mat' }));
    await mark(p, 'putt', { 6: 1, 7: 1, 8: 1, 9: 0 });
    ok(await text(p, '#sg-putt .sg-sofar') === '13 of 20 from 3 to 6 ft and 3 of 20 from 6 to 9 ft.' && await text(p, A('sg-save', { test: 'putt' })) === 'Save the test', 'every spot marked', await text(p, '#sg-putt .sg-sofar'));
    await picture(p, 'marked');
    await p.click(A('sg-save', { test: 'putt' }));
    ok(await until(() => h.puts.length === 1) && h.puts[0].file === FILES.dad && h.puts[0].message === 'Add Dad’s putting test from 2026-12-20 from the tracker', 'saved to his data file, with a clear message', h.puts);
    const t = tests(h, 'dad')[0] || {};
    ok(tests(h, 'dad').length === 1 && !SG.trouble(t) && /^putt-2026-12-20-1500\d\d$/.test(t.id) && t.time === '15:00' && t.where === 'mat' && JSON.stringify(t.got) === JSON.stringify(PUTTS), 'as he tapped it', tests(h, 'dad'));
    ok(await until(async () => await text(p, '#sgSync') === '✓ Saved for every phone.') && await text(p, '#toast') === 'The test is saved for every phone.', 'and it says so', [await text(p, '#sgSync'), await text(p, '#toast')]);
    ok((await all(p, '#sg-putt .kpi .v, #sg-putt .kpi .kpi-value')).join().replace(/\s/g, '') === '65%,15%' || /65%.*15%/.test((await all(p, '#sg-putt .kpis')).join()), 'both scores', await all(p, '#sg-putt .kpis'));
    ok((await all(p, '#sg-putt .sg-say'))[0] === '13 of 20 from 3 to 6 ft matches a 10 handicap’s average on the course (65%). Next up: 14 of 20, a 5 handicap’s average (67%).', 'whose average that is, and what the next one takes', await all(p, '#sg-putt .sg-say'));
    ok(await p.locator('#sg-putt .sg-t .sg-ok').count() === 4 && (await all(p, '#sg-putt .sg-you td')).join() === '65%,15%', 'a tick by each average he reaches', await all(p, '#sg-putt .sg-t tr'));
    ok(/flat mat is easier/.test(await text(p, '#sg-putt .hint')) && await p.evaluate(() => document.activeElement.id) === 'sg-putt-h', 'what a mat’s worth, read from the heading again');
    // another phone, with no key, has it too
    const q = await phone(b, h, { key: false });
    ok(/Dec 20, 2026 · Mat or carpet/.test(await text(q, '.sg-when')) && await text(q, '#sg-putt details.more summary') === 'Every test (1)' && await text(q, '#sgSync') === '✓ Saved for every phone.', 'another phone shows it', [await text(q, '.sg-when'), await text(q, '#sgSync')]);
    // a week on: one half clearly better, the other no more than luck
    await p.clock.setSystemTime(new Date('2026-12-27T16:20:00'));
    await doTest(p, 'putt', { 3: 5, 4: 5, 5: 5, 6: 5, 7: 1, 8: 1, 9: 0 });
    ok(await until(() => h.puts.length === 2) && tests(h, 'dad').map((x) => x.date).join() === '2026-12-20,2026-12-27', 'a second goes after the first', tests(h, 'dad'));
    const tiles = await all(p, '#sg-putt .kpi');
    ok(tiles.length === 2 && /20 of 20, your best/.test(tiles[0]) && /7 more than Dec 20/.test(tiles[0]) && /About the same as Dec 20 \(\+4\)/.test(tiles[1]), 'against the last one: a real change, and one that could be luck', tiles);
    await picture(p, 'second');
    // one deleted goes from every phone
    await p.click('#sg-putt details.more summary');
    await p.click(A('sg-del', { id: t.id }));
    ok(p.says.length === 1 && /^Delete the putting test from Dec 20, 2026\?/.test(p.says[0]) && /13 of 20 from 3 to 6 ft/.test(p.says[0]), 'it asks first, and says what’s in it', p.says);
    ok(await until(() => h.puts.length === 3) && h.puts[2].message === 'Delete Dad’s putting test from 2026-12-20 from the tracker' && tests(h, 'dad').length === 1, 'and it’s off the file', h.puts);
    ok(await until(async () => await text(p, '#sgSync') === '✓ Saved for every phone.') && await p.locator('#sg-putt details.more[open] .sg-all li').count() === 1, 'the list stays open, one shorter');
    await q.reload();
    ok(await until(async () => await text(q, '#sg-putt details.more summary') === 'Every test (1)' && /Dec 27/.test(await text(q, '.sg-when'))), 'gone from the other phone too', await text(q, '#sg-putt details.more summary'));
    await q.close(); await p.close();
  },

  async 'no signal, and another phone’s test'(b) {
    const h = hub(), p = await phone(b, h, { player: 'brother' });
    h.down = true;
    await doTest(p, 'chip', { 5: 4, 10: 3, 15: 1, 20: 1 });
    ok(await until(async () => /^Not on other phones yet\./.test(await text(p, '#sgSync')) && await p.locator(A('sg-sync')).count() === 1) && !h.puts.length, 'with no signal it stays on this phone, and says so', await text(p, '#sgSync'));
    ok(/9 of 20 chips within 5 ft matches a 5 handicap’s average on the course \(45%\)\.$/.test(await text(p, '#sg-chip .sg-say')), 'scored all the same', await text(p, '#sg-chip .sg-say'));
    // another phone's test gets in first; the file ends up with both, in order
    h.down = false; h.conflicts = 1;
    h.meanwhile = (f) => { f.text = JSON.stringify(SG.put(JSON.parse(f.text), [made('putt-2026-12-19-100000', 'putt', '2026-12-19', '10:00', 'mat', PUTTS)], []), null, 2) + '\n'; };
    await p.click(A('sg-sync'));
    ok(await until(() => h.puts.length === 1) && h.puts[0].message === 'Add M3’s chipping test from 2026-12-20 from the tracker', 'Try again sends it', h.puts);
    ok(tests(h, 'brother').map((t) => t.test).join() === 'putt,chip', 'next to the one from another phone', tests(h, 'brother'));
    ok(await until(async () => await text(p, '#sg-putt details.more summary') === 'Every test (1)'), 'which shows here too', await text(p, '#sg-putt details.more summary'));
    // deleted before it ever went up: nothing to send
    h.down = true;
    await p.clock.setSystemTime(new Date('2026-12-21T10:00:00'));
    await doTest(p, 'chip', { 5: 1, 10: 1, 15: 0, 20: 0 });
    await until(async () => await p.locator(A('sg-sync')).count() === 1);
    await p.click('#sg-chip details.more summary');
    await p.locator('#sg-chip .sg-all ' + A('sg-del')).first().click();
    ok(await until(async () => await text(p, '#sgSync') === '✓ Saved for every phone.') && await text(p, '#sg-chip details.more summary') === 'Every test (1)', 'one never sent just goes', [await text(p, '#sgSync'), await text(p, '#sg-chip details.more summary')]);
    // one that was sent, deleted with no signal: it goes when there's signal
    await p.locator('#sg-chip .sg-all ' + A('sg-del')).first().click();
    ok(await until(async () => /^Not on other phones yet\./.test(await text(p, '#sgSync'))) && await p.locator(A('sg-start', { test: 'chip' })).count() === 1 && tests(h, 'brother').length === 2, 'deleted here, and still to come off the others', await text(p, '#sgSync'));
    await p.reload();
    await p.waitForSelector('#sg-chip');
    ok(/Start the chipping test/.test(await text(p, '#sg-chip')), 'it doesn’t come back meanwhile');
    h.down = false;
    if (await p.locator(A('sg-sync')).count()) await p.click(A('sg-sync'));
    ok(await until(() => tests(h, 'brother').map((t) => t.test).join() === 'putt') && h.puts[1].message === 'Delete M3’s chipping test from 2026-12-20 from the tracker', 'then it’s gone everywhere', h.puts);
    await p.close();
  },

  async 'no key, and a backup'(b) {
    const h = hub(), p = await phone(b, h, { player: 'matthew', key: false });
    await doTest(p, 'putt', PUTTS);
    ok(await text(p, '#toast') === 'Saved on this phone' && /^Saved on this phone only\. Save for every phone$/.test(await text(p, '#sgSync')) && !h.puts.length, 'with no key it’s kept on this phone, and says how to change that', [await text(p, '#toast'), await text(p, '#sgSync')]);
    ok(/^Drill: /.test(await text(p, '#sg-putt ' + A('goto-tip'))), 'a player with no drills of his own (M2) gets one of the ones for any golfer', await text(p, '#sg-putt ' + A('goto-tip')));
    await p.reload();
    ok(await until(async () => await text(p, '#sg-putt details.more summary') === 'Every test (1)'), 'still there after a reload');
    await p.click('#sgSync ' + A('open-gh'));
    ok(await until(() => p.locator('#ghTokenInput').isVisible()), 'the link opens the place for the key');
    // the backup has it, and gives it to another phone once
    ok(/one short-game test/.test(await text(p, '#view-sessions')), 'Data & backup counts it among what’s only here', await text(p, '#view-sessions'));
    const [file] = await Promise.all([p.waitForEvent('download'), p.locator(A('export-json')).first().click()]);
    const kept = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
    ok(SG.merge(kept.short_game_tests, []).length === 1 && JSON.stringify(kept.short_game_tests[0].got) === JSON.stringify(PUTTS), 'the backup has the test in it', kept.short_game_tests);
    const q = await phone(b, h, { player: 'matthew', key: false });
    for (let i = 0; i < 2; i++) {
      await q.setInputFiles('#importFile', { name: 'm2.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(kept)) });
      ok(await until(async () => await text(q, '#sg-putt details.more summary') === 'Every test (1)'), i ? 'and brought in twice, it’s still there once' : 'brought into another phone, it’s there', await text(q, '#sg-putt details.more summary'));
    }
    await q.close();
    // the key arrives: what waited goes up by itself
    await p.evaluate(() => localStorage.setItem('golfTracker.v3.githubToken', 'test-key-not-real'));
    await p.reload();
    ok(await until(() => h.puts.length === 1) && h.puts[0].message === 'Add M2’s putting test from 2026-12-20 from the tracker' && tests(h, 'matthew').length === 1, 'once there’s a key, it goes up by itself', h.puts);
    await p.close();
  },

  async 'cut short, thrown away, and on a green'(b) {
    const h = hub(), p = await phone(b, h);
    await p.click(A('sg-start', { test: 'putt' }));
    await p.click(A('sg-drop', { test: 'putt' }));
    ok(!p.says.length && /Start the putting test/.test(await text(p, '#sg-putt')), 'nothing marked: Cancel just goes back');
    await p.click(A('sg-start', { test: 'putt' }));
    await mark(p, 'putt', { 3: 1 });
    ok(await text(p, A('sg-drop', { test: 'putt' })) === 'Throw it away', 'with something marked, it says what it does');
    await p.click(A('sg-drop', { test: 'putt' }));
    ok(p.says.length === 1 && /isn’t kept/.test(p.says[0]) && /Start the putting test/.test(await text(p, '#sg-putt')), 'and asks first', p.says);
    // room for three spots only: kept, but there's no average to set it against
    await p.click(A('sg-start', { test: 'putt' }));
    await mark(p, 'putt', { 3: 3, 4: 2, 5: 1 });
    ok(await text(p, A('sg-save', { test: 'putt' })) === 'Save what’s marked', 'cut short, the button says so');
    await p.click(A('sg-save', { test: 'putt' }));
    ok(await until(() => h.puts.length === 1) && Object.keys(tests(h, 'dad')[0].got).join() === '3,4,5', 'only the spots he did are kept', tests(h, 'dad'));
    ok(/From 3, 4 and 5 ft/.test(await text(p, '#sg-putt .kpi')) && /40%/.test(await text(p, '#sg-putt .kpi')) && await p.locator('#sg-putt .sg-t').count() === 0 && await p.locator('#sg-putt .sg-say').count() === 0, 'its own score, and no one else’s to go with it', await text(p, '#sg-putt'));
    ok(/To see how it compares with other golfers, do every spot from 3 to 6 ft\./.test(await text(p, '#sg-putt .hint')), 'and what it would take', await text(p, '#sg-putt .hint'));
    await picture(p, 'cut-short');
    // the next one's set against the spots both have
    await p.clock.setSystemTime(new Date('2026-12-21T15:00:00'));
    await doTest(p, 'putt', { 3: 5, 4: 5, 5: 4, 6: 0, 7: 0, 8: 0, 9: 0 });
    ok(/14 of 20/.test(await text(p, '#sg-putt .kpi')) && /8 more than Dec 20/.test(await text(p, '#sg-putt .kpi')), 'a full one after it is set against the same three spots', await all(p, '#sg-putt .kpi'));
    // on a green: remembered for next time, and not set against one on a mat
    await p.clock.setSystemTime(new Date('2026-12-22T15:00:00'));
    await p.click(A('sg-start', { test: 'putt' }));
    ok(await pressed(p, A('sg-where', { test: 'putt', v: 'mat' })) === 'true', 'it starts where he was last time');
    await p.click(A('sg-where', { test: 'putt', v: 'green' }));
    await mark(p, 'putt', PUTTS);
    await p.click(A('sg-save', { test: 'putt' }));
    ok(/Practice green/.test(await text(p, '.sg-when')) && await p.locator('#sg-putt .kpi .kpi-delta, #sg-putt .kpi .delta').count() === 0 && !/flat mat/.test(await text(p, '#sg-putt')), 'the first on a green stands on its own', await text(p, '#sg-putt .kpis'));
    await p.click(A('sg-start', { test: 'putt' }));
    ok(await pressed(p, A('sg-where', { test: 'putt', v: 'green' })) === 'true', 'and the next starts on the green');
    await p.click(A('sg-drop', { test: 'putt' }));
    // the drill it links to is the player's own
    ok(/^Drill: /.test(await text(p, '#sg-putt ' + A('goto-tip'))), 'Dad’s own putting drill', await text(p, '#sg-putt ' + A('goto-tip')));
    await p.click('#sg-putt ' + A('goto-tip'));
    ok(await until(() => p.evaluate(() => { const v = document.querySelector('.pv [aria-pressed="true"]'); return v && v.textContent.trim() === 'Drills'; })), 'opens on Drills', await all(p, '.pv [aria-pressed="true"]'));
    await p.close();
  },

  async 'goals, bests and the stat book'(b) {
    const h = hub();
    // a finished round where the putting cost him the most
    const f = h.files[FILES.dad], j = JSON.parse(f.text);
    j.stat_book_rounds = [{ v: 1, id: 'made-up-round', date: '2026-12-18', course: 'sharp-park', name: 'Sharp Park', tee: 'white', teeName: 'White', holes: 'front', updated: 1, cards: Array.from({ length: 9 }, (q, i) => ({ n: i + 1, par: 4, yds: 350, hcp: i + 1, tee: { to: 'fairway' }, app: { to: 'green' }, putts: i < 6 ? 3 : 2 })) }];
    f.text = JSON.stringify(j, null, 2) + '\n';
    ok(!BK.check(j.stat_book_rounds[0]).length, 'the made-up round is a sound one', BK.check(j.stat_book_rounds[0]));
    const p = await phone(b, h, { tab: 'rounds' });
    await p.waitForSelector('.bk-row');
    await p.click('.bk-row');
    ok(await until(async () => /Putting cost the most/.test(await text(p, '.bk-strokes'))) && await text(p, '.bk-work ' + A('sg-open', { test: 'putt' })) === 'Putting test', 'when putting cost the most, the stat book offers the test', await text(p, '.bk-strokes'));
    await p.click('.bk-work ' + A('sg-open', { test: 'putt' }));
    ok(await until(async () => await p.locator('#sg-putt').count() === 1) && await p.evaluate(() => { const r = document.querySelector('#sg-putt').getBoundingClientRect(); return r.top >= -2 && r.top < 500; }), 'which opens on it');
    // a goal in his own words that the test measures, on Home
    await p.click('nav.tabs [data-tab="home"]');
    await p.click(A('goals-edit'));
    await p.fill('#goalText', 'Hole 15 of 20 from 3 to 6 ft');
    ok(/can check this one: .*putts from 3 to 6 ft/.test(await text(p, '#goalHint')), 'the tracker says how it’ll check it', await text(p, '#goalHint'));
    await p.click(A('goal-add'));
    await p.click(A('goals-close'));
    const goal = () => p.locator('.gb-item', { hasText: 'Hole 15 of 20' }).first().textContent().then((t) => t.replace(/\s+/g, ' ').trim());
    ok(/No putting test/.test(await goal()), 'with no test since, it says so', await goal());
    // Home's "At home" is where the tests are; a goal reached there shows on Practice's pinned line at once
    const pinned = () => text(p, '#goalsBar .gs').then((t) => t.replace(/^Dad’s goals: /, ''));   // (said to a screen reader)
    await p.click(A('hm-home'));
    ok(await until(async () => await p.locator('#sg-putt').count() === 1), 'Home’s “At home” opens the tests');
    await doTest(p, 'putt', PUTTS);
    ok(/13 of 20/.test(await goal()) && !/Reached/.test(await goal()) && !/^Reached/.test(await pinned()), 'not there yet', [await goal(), await pinned()]);
    await p.click('nav.tabs [data-tab="home"]');
    ok(await text(p, '.hm-tile.on') === '', 'a test that’s finished isn’t half done', await text(p, '.hm-tile.on'));
    await p.click(A('hm-home'));
    await p.clock.setSystemTime(new Date('2026-12-27T16:20:00'));
    await p.click(A('sg-start', { test: 'putt' }));
    await mark(p, 'putt', { 3: 5, 4: 5 });
    await p.click('nav.tabs [data-tab="home"]');
    ok(await text(p, '.hm-tile.on') === 'At homePutting test going', 'one he’s in the middle of is, on Home', await text(p, '.hm-tile.on'));
    await p.click(A('hm-home'));
    await mark(p, 'putt', { 5: 4, 6: 2, 7: 2, 8: 2, 9: 1 });
    await p.click(A('sg-save', { test: 'putt' }));
    ok(/Reached/.test(await goal()) && /16 of 20/.test(await goal()), 'reached, by the test alone', await goal());
    ok(/^Reached: Hole 15 of 20 from 3 to 6 ft/.test(await pinned()), 'and the pinned line says so', await pinned());
    ok(await until(() => h.puts.filter((x) => /putting test/.test(x.message)).length === 2), 'both tests saved', h.puts);
    // from another page, the pinned goal opens Home, and its number there opens the test
    await p.click('nav.tabs [data-tab="stats"]'); await p.click('#subTabs [data-tab="progress"]'); await p.click('#fold-bests>summary');
    await until(async () => /Best putting, 3 to 6 ft/.test(await text(p, '#view-progress')));
    const tile = (await all(p, '#view-progress .kpi')).filter((t) => /Best putting/.test(t));
    ok(tile.length === 2 && /80%/.test(tile[0]) && /16 of 20, Dec 27, mat or carpet/.test(tile[0]) && /35%/.test(tile[1]), 'the personal bests list them', tile);
    await p.click(A('goals-go'));
    await p.locator('.gb-item', { hasText: 'Hole 15 of 20' }).locator(A('goal-open')).click();
    ok(await until(async () => await p.locator('#sg-putt').count() === 1) && await p.evaluate(() => { const r = document.querySelector('#sg-putt').getBoundingClientRect(); return r.top >= -2 && r.top < 500; }), 'the goal’s number opens the test it’s from');
    await p.close();
  }
};

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch(), only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  // three phones at a time: enough to finish quickly without slowing each other into time-outs
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(); try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`  ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
