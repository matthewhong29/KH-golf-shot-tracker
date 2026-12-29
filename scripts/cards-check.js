#!/usr/bin/env node
// Checks one phone keeping everyone's cards for a round (the Rounds tab), end to end in a browser
// with a pretend GitHub: everyone's page, a player's own page, a card added or stopped once the
// round's going, finishing (each card in its own player's data file), no signal, a finished round
// changed meanwhile, deleting, a course typed in, and a round alone as before. Needs Playwright
// (preinstalled in Claude's cloud sessions). Usage: node scripts/cards-check.js [dir for
// screenshots]   (PORT=8816 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const BK = require('../js/book.js'), COURSES = require('../js/courses.js');
const { hub, until, ours, FILES } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', DAY = '2026-12-27';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); } }

// A phone with its own storage, on a player's Rounds tab, looking at this pretend GitHub. says: what
// its confirm boxes asked (all answered OK).
async function phone(browser, h, { player = 'dad', key = true, width = 390, at = DAY + 'T10:00:00' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024 });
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
  await p.goto(`${BASE}?player=${player}#rounds`);
  await p.waitForSelector('[data-action="bk-new"]');
  return Object.assign(p, { errors, says, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const pressed = (p, q) => p.locator(q).first().getAttribute('aria-pressed');
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `cards-${name}.png`), fullPage: true }); };
// Starts a round: who else is playing, the course, each player's tees, the holes.
async function start(p, { who = [], course = 'sharp-park', tees = {}, holes = 'front', name } = {}) {
  await p.click(A('bk-new'));
  for (const id of who) await p.click(A('bk-pick', { v: id }));
  await p.click(A('bk-set', { k: 'course', v: course }));
  if (name) await p.fill('#bkName', name);
  for (const id of Object.keys(tees)) { if (who.length) await p.selectOption(`select[data-id="${id}"]`, tees[id]); else await p.click(A('bk-set', { k: 'tee', v: tees[id] })); }
  await p.click(A('bk-set', { k: 'holes', v: holes }));
  await p.click(A('bk-start'));
  await p.waitForSelector('.bk-page');
}
// A score and its putts on everyone's page.
async function mark(p, id, score, putts) {
  await p.click(A('bk-said', { id, v: score }));
  if (putts !== undefined) await p.click(A('bk-sput', { id, v: putts }));
}
const next = (p) => p.click('.bk-nav .btn.primary');
const famRow = (p, name) => text(p, `.bk-fam-r:has(.bk-fam-n:text-is("${name}"))`); // his line on everyone's card
const block = (p, name) => text(p, `.bk-said[aria-label="${name}"] .bk-said-t`);
const book = (p, id) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{"rounds":[]}'), `golfTracker.v3.${id}.book`);
const rounds = (h, id) => h.file(id).stat_book_rounds || [];
const NAMES = { dad: 'Dad', matthew: 'M2', brother: 'M3' }, SP = COURSES.card('sharp-park');

const CHECKS = {
  async 'three cards, two taps each'(b) {
    const h = hub(), p = await phone(b, h);
    await p.click(A('bk-new'));
    await p.click(A('bk-pick', { v: 'dad' }));
    ok(await pressed(p, A('bk-pick', { v: 'dad' })) === 'true' && /you’re always in the round/.test(await text(p, '#toast')), 'whoever’s signed in is always one of them', await text(p, '#toast'));
    await p.click(A('bk-cancel'));
    await start(p, { who: ['matthew', 'brother'], tees: { brother: 'red' } });
    ok(/White 353 · Red 334 yds · Hcp 6/.test(await text(p, '.bk-ph')), 'everyone’s page: the yards from each set of tees, and the handicap', await text(p, '.bk-ph'));
    ok(await p.locator('.bk-said').count() === 3 && await p.locator('.bk-cells.putts button:not(:disabled)').count() === 0, 'a row of scores each, and no putts before a score');
    await p.click(A('bk-said', { id: 'dad', v: 5 }));
    ok(await block(p, 'Dad') === 'How many putts?' && await p.locator('.bk-said[aria-label="Dad"] .putts button:not(:disabled)').count() === 5, 'then it asks for the putts', await block(p, 'Dad'));
    await p.click(A('bk-sput', { id: 'dad', v: 2 }));
    ok(await block(p, 'Dad') === '+1 after 1 hole' && await text(p, '.bk-strip [data-i="0"] .bk-ss') === '1/3', 'two taps and the hole’s marked; the strip says one of three', [await block(p, 'Dad'), await text(p, '.bk-strip [data-i="0"] .bk-ss')]);
    // a slip put right: the same tap takes it off, another moves it
    await p.click(A('bk-said', { id: 'dad', v: 5 }));
    ok(await pressed(p, A('bk-said', { id: 'dad', v: 5 })) === 'false' && await block(p, 'Dad') === '', 'the score tapped again comes off');
    await mark(p, 'dad', 6, 2);
    await p.click(A('bk-said', { id: 'dad', v: 5 }));
    ok(await pressed(p, A('bk-sput', { id: 'dad', v: 2 })) === 'true' && await block(p, 'Dad') === '+1 after 1 hole', 'a different score keeps the putts');
    // the last buttons count up
    for (let i = 0; i < 3; i++) await p.click(A('bk-said', { id: 'brother', v: 'more' }));
    ok(await text(p, A('bk-said', { id: 'brother', v: 'more' })) === '10', 'the last score button counts up: 8, 9, 10', await text(p, A('bk-said', { id: 'brother', v: 'more' })));
    for (let i = 0; i < 2; i++) await p.click(A('bk-sput', { id: 'brother', v: 'more' }));
    ok(await text(p, A('bk-sput', { id: 'brother', v: 'more' })) === '5', 'and so does the last putts button');
    await next(p);
    ok(/Hole 1 still needs M2’s putts/.test(await text(p, '#toast')) === false, 'a hole nobody scored isn’t nagged about');
    await p.click(A('bk-said', { id: 'matthew', v: 4 }));
    await next(p);
    ok(await text(p, '#toast') === 'Hole 2 still needs M2’s putts', 'moving on, it says whose putts are missing', await text(p, '#toast'));
    // the rest of the nine
    const want = { dad: [[5, 2], [4, 2], [5, 2], [6, 2], [4, 2], [5, 3], [4, 1], [3, 2], [7, 2]], matthew: [[4, 2], [4, 1], [3, 1], [5, 2], [3, 2], [6, 2], [5, 2], [4, 2], [5, 2]], brother: [[10, 5], [5, 2], [6, 2], [7, 3], [4, 2], [6, 2], [5, 1], [5, 3], [6, 2]] };
    for (let i = 0; i < 9; i++) {
      await p.click(A('bk-hole', { i }));
      for (const id of Object.keys(want)) if (!(i === 0 && id !== 'matthew')) { const [s, n] = want[id][i]; if (!(id === 'matthew' && i === 1)) await p.click(A('bk-said', { id, v: s })); await p.click(A('bk-sput', { id, v: n })); }
    }
    const total = (id) => want[id].reduce((t, x) => t + x[0], 0), putts = (id) => want[id].reduce((t, x) => t + x[1], 0), par = SP.holes.slice(0, 9).reduce((t, x) => t + x.par, 0);
    ok(await p.locator('.bk-strip .bk-ss.under').count() === 9 && /All 9 holes marked/.test(await text(p, '.bk-banner')), 'nine ticks, and it offers to finish', await text(p, '.bk-banner'));
    await picture(p, 'everyone');
    await p.click(A('bk-card'));
    ok((await text(p, '.bk-fam-l')).includes(String(total('dad'))) && /The cards go up for every phone when you finish/.test(await text(p, '#bkSync')), 'the scorecard has everyone on it, and says when it goes up', await text(p, '#bkSync'));
    await p.click(A('bk-fam-back'));
    await p.click('.bk-banner [data-action="bk-finish"]');
    ok(await until(() => h.puts.length === 3), 'finished once, saved to three files', h.puts);
    ok(Object.keys(want).every((id) => h.puts.some((x) => x.file === FILES[id] && x.message === `Add ${NAMES[id]}’s round at Sharp Park (${DAY}) from the tracker`)), 'each in its own player’s file, with a clear message', h.puts);
    ok(await until(async () => /Everyone’s cards will show on every phone/.test(await text(p, '#toast'))), 'and it says so once they’re all there', await text(p, '#toast'));
    ok(!p.says.length, 'with nothing to confirm when every hole is marked', p.says);
    const mine = Object.keys(want).map((id) => ({ id, r: rounds(h, id)[0] || { cards: [] } }));
    ok(new Set(mine.map((x) => x.r.group)).size === 1 && BK.okGroup(mine[0].r.group), 'the three share the round', mine.map((x) => x.r.group));
    ok(mine.every((x) => JSON.stringify(x.r.cards.map((c) => [BK.scoreOf(c), c.putts])) === JSON.stringify(want[x.id])), 'every score and putt as tapped', mine.map((x) => x.r.cards.map((c) => [BK.scoreOf(c), c.putts])));
    ok(mine.every((x) => !BK.check(x.r).length && !('done' in x.r) && !('idx' in x.r)) && mine.map((x) => x.r.teeName).join() === 'White,White,Red' && mine[2].r.cards[0].yds === SP.holes[0].yds.red, 'sound cards, each from its own tees', mine.map((x) => [x.r.teeName, BK.check(x.r)]));
    ok(await until(async () => /Saved for every phone/.test(await text(p, '#bkSync'))), 'the card with all of them says they’re saved', await text(p, '#bkSync'));
    for (const id of Object.keys(want)) { const row = await famRow(p, NAMES[id]); ok(row.includes(String(total(id))) && row.includes(`${putts(id)} putts`), `${NAMES[id]}’s total and putts on it`, [row, total(id), putts(id), total(id) - par]); }
    await picture(p, 'finished');
    // his own name opens his own card; the others' are on their own pages, signed in as them
    ok(await p.locator('.bk-fam-r').count() === 3 && await p.locator('.bk-fam ' + A('bk-card-of')).count() === 1, 'only his own opens from here', await p.locator('.bk-fam ' + A('bk-card-of')).count());
    await p.click(A('bk-card-of', { id: 'dad' }));
    ok(/With M2 and M3/.test(await text(p, '.bk-with')) && (await text(p, '.bk-sum-score')) === String(total('dad')), 'with where his strokes went', await text(p, '.bk-sum-top'));
    await p.click(A('bk-back'));
    ok((await text(p, '.bk-fam-l')).includes(String(total('matthew'))), 'and back to everyone’s');
    await p.close();
    // another phone, with no key at all
    const q = await phone(b, h, { player: 'brother', key: false });
    ok(await until(async () => /with Dad and M2/.test(await text(q, '.bk-row'))), 'another phone lists it, and who it was with', await text(q, '.bk-row'));
    await q.click('.bk-row');
    await q.click('.bk-with [data-action="bk-fam"]');
    ok(['dad', 'matthew', 'brother'].every((id) => true) && (await text(q, '.bk-fam-l')).includes(String(total('dad'))) && (await text(q, '.bk-fam-l')).includes(String(total('matthew'))), 'with everyone’s card', await text(q, '.bk-fam-l'));
    await q.click(A('bk-fam-back'));
    ok((await text(q, '.bk-sum-score')) === String(total('brother')), 'and back to his own');
    await q.close();
  },

  async 'a player’s own page of a hole'(b) {
    const h = hub(), p = await phone(b, h, { player: 'matthew' });
    await start(p, { who: ['brother'] });
    await mark(p, 'brother', 6, 2);
    await p.click('.bk-said-n[data-v="brother"]');
    ok(await pressed(p, '.bk-tabs [data-v="brother"]') === 'true' && /Tap the club M3 hit/.test(await text(p, '.bk-page')), 'his name opens his own page, and speaks of him', await text(p, '.bk-page .bk-hint'));
    const his = Object.keys(Object.assign({}, h.file('brother').clubs)).length;
    ok(await p.locator('[data-action="bk-tclub"]').count() >= his - 1 && await p.locator(A('bk-tclub', { v: '3w' })).count() === 1, 'with his clubs, not the page’s player’s', his);
    ok(/6/.test(await text(p, '.bk-two output[aria-label="Score"]')) && /2 shots not marked yet/.test(await text(p, '.bk-page')), 'the 6 he said, and two shots nobody’s marked');
    await p.click(A('bk-tclub', { v: '3w' }));
    await p.click(A('bk-tzone', { v: 'left' }));
    await p.click(A('bk-gside', { v: 'short' }));
    ok(/1 shot not marked yet/.test(await text(p, '.bk-page')) && await text(p, 'output[aria-label="Score"]') === '6', 'a missed green explains one; still a 6', await text(p, 'output[aria-label="Score"]'));
    await p.click(A('bk-step', { f: 'chips', d: '1' }));
    ok(!/not marked yet/.test(await text(p, '.bk-page')) && await text(p, 'output[aria-label="Score"]') === '6', 'and a second chip the other');
    await p.click(A('bk-step', { f: 'chips', d: '1' }));
    ok(await text(p, 'output[aria-label="Score"]') === '7', 'a third chip is one more than he said, so it’s a 7', await text(p, 'output[aria-label="Score"]'));
    await p.fill('#bkNote', 'Two from the rough');
    await picture(p, 'own-page');
    await p.click('.bk-tabs [data-v=""]');
    ok(await pressed(p, A('bk-said', { id: 'brother', v: 7 })) === 'true' && await pressed(p, A('bk-sput', { id: 'brother', v: 2 })) === 'true', 'everyone’s page has the 7');
    await p.click(A('bk-said', { id: 'brother', v: 3 }));
    ok(/M3’s own page has 4 strokes marked on this hole already/.test(await text(p, '#toast')) && await pressed(p, A('bk-said', { id: 'brother', v: 7 })) === 'true', 'and won’t make it a 3 with three chips on the card', await text(p, '#toast'));
    const st = await book(p, 'brother'), me = await book(p, 'matthew');
    ok(st.rounds[0].cards[0].note === 'Two from the rough' && st.rounds[0].cards[0].tee.club === '3w' && !me.rounds[0].cards[0].note && !me.rounds[0].cards[0].tee, 'all of it on his card, none on the page’s player’s', [st.rounds[0].cards[0], me.rounds[0].cards[0]]);
    // everyone moves on together, whoever's page it's from
    await p.click('.bk-tabs [data-v="brother"]');
    await next(p);
    ok(await text(p, '.bk-hn') === '2' && await pressed(p, '.bk-tabs [data-v="brother"]') === 'true', 'the next hole, still on his page');
    await p.click('.bk-tabs [data-v="matthew"]');
    ok(await text(p, '.bk-hn') === '2' && /Tap the club you hit/.test(await text(p, '.bk-page')), 'and the page’s player’s own is on it too, and says “you”', await text(p, '.bk-page .bk-hint'));
    await p.close();
  },

  async 'a card added and one stopped once it’s going'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p);
    ok(await p.locator('.bk-tabs').count() === 0 && await p.locator('.bk-all').count() === 0, 'alone, the pages are as they were');
    for (let i = 0; i < 2; i++) { await p.click(A('bk-putts', { v: 2 })); await next(p); }
    await p.click(A('bk-who'));
    await p.click(A('bk-join', { v: 'matthew' }));
    ok(await p.locator('.bk-said').count() === 2 && await text(p, '.bk-hn') === '3' && /M2’s card is on this phone too, from the White tees/.test(await text(p, '#toast')), 'M2 joins at the third', await text(p, '#toast'));
    await p.click(A('bk-join', { v: 'brother' }));
    await p.selectOption('.bk-whos select[data-id="brother"]', 'gold');
    ok(/Gold/.test(await text(p, '.bk-ph')), 'M3 too, moved to the Gold tees', await text(p, '.bk-ph'));
    for (const id of ['dad', 'matthew', 'brother']) await mark(p, id, 5, 2);
    ok(await block(p, 'Dad') !== '' && /after 3 holes/.test(await block(p, 'Dad')) && /after 1 hole$/.test(await block(p, 'M2')), 'each card counts its own holes', [await block(p, 'Dad'), await block(p, 'M2')]);
    // M2 leaves: his holes are kept, and it's his already
    await p.click(A('bk-join', { v: 'matthew' }));
    ok(/Stop keeping M2’s card\? The 1 hole marked is kept/.test(p.says[0] || ''), 'stopping asks first', p.says);
    ok(await p.locator('.bk-said').count() === 2 && await until(() => rounds(h, 'matthew').length === 1), 'M2’s card is his own round now, saved', h.puts);
    // and comes back: the same card goes on
    await p.click(A('bk-join', { v: 'matthew' }));
    ok(await pressed(p, A('bk-said', { id: 'matthew', v: 5 })) === 'true', 'back again, the card he left goes on');
    // whoever's signed in stays: the others' cards couldn't be reached from his page without him
    await p.click(A('bk-join', { v: 'dad' }));
    ok(/your card stays/.test(await text(p, '#toast')) && await p.locator('.bk-said').count() === 3 && await text(p, '.bk-hn') === '3', 'his own card stays', await text(p, '#toast'));
    await next(p); await mark(p, 'dad', 5, 2); await mark(p, 'matthew', 4, 2); await mark(p, 'brother', 4, 1);
    await p.click(A('bk-quit'));
    ok(/for everyone\? Holes marked, of 9: Dad 4, M2 2 and M3 2\./.test(p.says[p.says.length - 1]), 'ending it early says how much of each card is marked', p.says[p.says.length - 1]);
    ok(await until(() => rounds(h, 'brother').length === 1 && (rounds(h, 'matthew')[0] || { cards: [] }).cards.filter((c) => c.putts != null).length === 2), 'and both are saved', h.puts);
    ok(rounds(h, 'dad').length === 1 && rounds(h, 'matthew').length === 1 && rounds(h, 'dad')[0].group === rounds(h, 'brother')[0].group && rounds(h, 'brother')[0].tee === 'gold', 'one round each, together, no card twice', ['dad', 'matthew', 'brother'].map((id) => rounds(h, id).length));
    await p.close();
  },

  async 'no signal at the last hole'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p, { who: ['brother'] });
    for (let i = 0; i < 9; i++) { await mark(p, 'dad', 5, 2); await mark(p, 'brother', 6, 2); if (i < 8) await next(p); }
    h.down = true;
    await p.click('.bk-banner [data-action="bk-finish"]');
    ok(await until(async () => /Dad’s and M3’s cards aren’t on other phones yet/.test(await text(p, '#bkSync'))), 'no signal: the cards are here, and it says the others don’t have them', await text(p, '#bkSync'));
    ok(/54/.test(await text(p, '.bk-fam-l')) && /45/.test(await text(p, '.bk-fam-l')), 'with both totals', await text(p, '.bk-fam-l'));
    h.down = false;
    // another phone saves something to Dad's file meanwhile: it's kept, and this goes on top
    h.conflicts = 1;
    h.meanwhile = (f) => { const o = JSON.parse(f.text); o.personal_goals = (o.personal_goals || []).concat([{ id: 'goal-other-phone', text: 'Meanwhile', source: 'me', added: DAY, done: false }]); f.text = JSON.stringify(o, null, 2); };
    await p.click(A('bk-sync'));
    ok(await until(() => h.puts.length === 2) && rounds(h, 'dad').length === 1 && rounds(h, 'brother').length === 1, '“Try again” saves both', h.puts);
    ok(h.file('dad').personal_goals.some((g) => g.id === 'goal-other-phone'), 'and what another phone saved meanwhile is still there');
    ok(await until(async () => /Saved for every phone/.test(await text(p, '#bkSync'))), 'then it says so', await text(p, '#bkSync'));
    await p.close();
    // with the signal back by itself, they go up without a tap
    const h2 = hub(), q = await phone(b, h2);
    await start(q, { who: ['brother'] });
    await mark(q, 'dad', 5, 2); await mark(q, 'brother', 6, 2);
    h2.down = true;
    await q.click(A('bk-quit'));
    await until(async () => /aren’t on other phones yet/.test(await text(q, '#bkSync')));
    h2.down = false;
    await q.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await until(() => h2.puts.length === 2), 'back in signal, both go up by themselves', h2.puts);
    await q.close();
  },

  async 'an old round changed while one is being played'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p);
    for (let i = 0; i < 9; i++) { await p.click(A('bk-putts', { v: 2 })); if (i < 8) await next(p); }
    await p.click('.bk-banner [data-action="bk-finish"]');
    ok(await until(() => h.puts.length === 1), 'a round alone is saved as before', h.puts);
    ok(await until(async () => /The round will show on every phone/.test(await text(p, '#toast'))) && await p.locator('.bk-with').count() === 0, 'and says so, with nobody else on it', await text(p, '#toast'));
    await p.click(A('bk-back'));
    await start(p, { who: ['matthew'], course: 'lincoln-park' });
    await mark(p, 'dad', 4, 2); await next(p);
    await p.click(A('bk-home'));
    ok(/Cards for Dad and M2/.test(await text(p, '.bk-cur')), 'the round being played is at the top of the tab', await text(p, '.bk-cur'));
    await p.click('.bk-row');
    await p.click(A('bk-edit'));
    ok(await p.locator('.bk-tabs').count() === 0 && /Changing your Dec 27 round/.test(await text(p, '.bk-banner')), 'the old one opens alone to change a hole');
    await p.click(A('bk-hole', { i: 0 }));
    await p.click(A('bk-putts', { v: 3 }));
    await p.click(A('bk-done'));
    ok(await until(() => h.puts.length === 2) && /^Update Dad’s round at Sharp Park/.test(h.puts[1].message) && rounds(h, 'dad').length === 1, 'and goes up as a change; the one being played doesn’t', h.puts);
    await p.click(A('bk-back'));
    await p.click(A('bk-resume'));
    ok(await p.locator('.bk-said').count() === 2 && await text(p, '.bk-hn') === '2' && /Lincoln Park/.test(await text(p, '.bk-rh')), 'which goes on where it was, for both', await text(p, '.bk-rh'));
    await p.close();
  },

  async 'deleted for everyone'(b) {
    const h = hub(), p = await phone(b, h), gone = () => (h.file('matthew').stat_book_deleted || []).length, had = gone();   // (he's really deleted some)
    await start(p, { who: ['matthew'] });
    await mark(p, 'dad', 5, 2); await mark(p, 'matthew', 4, 2);
    await p.click(A('bk-quit'));
    await until(() => h.puts.length === 2);
    await until(async () => /Saved for every phone/.test(await text(p, '#bkSync')));
    await p.click(A('bk-fam-del'));
    ok(/for Dad and M2\? It’s deleted on every phone/.test(p.says[p.says.length - 1]), 'it says whose cards go', p.says[p.says.length - 1]);
    ok(await until(() => h.puts.length === 4) && !rounds(h, 'dad').length && !rounds(h, 'matthew').length && gone() === had + 1, 'and both files lose them', h.puts);
    const q = await phone(b, h, { player: 'matthew' });
    ok(await q.locator('.bk-row').count() === 0, 'gone on another phone');
    await q.close();
    await p.close();
  },

  async 'a course typed in'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p, { who: ['brother'], course: '', name: 'Sunset Nine' });
    await p.click(A('bk-par', { v: 5 }));
    await p.fill('[data-input="bk-hyds"]', '480');
    await p.fill('[data-input="bk-hhcp"]', '3');
    ok(/Par 5/.test(await text(p, '.bk-ph')) && /480 yds · Hcp 3/.test(await text(p, '.bk-ph')), 'the par, yardage and handicap show as they’re typed', await text(p, '.bk-ph'));
    let a = (await book(p, 'dad')).rounds[0].cards[0], c = (await book(p, 'brother')).rounds[0].cards[0];
    ok(a.par === 5 && c.par === 5 && a.yds === 480 && c.yds === 480 && a.hcp === 3 && c.hcp === 3, 'on both cards', [a, c]);
    await mark(p, 'brother', 7, 3);
    ok(await pressed(p, A('bk-said', { id: 'brother', v: 7 })) === 'true' && /\+2 after 1 hole/.test(await block(p, 'M3')), 'and the score is by that par', await block(p, 'M3'));
    await p.click('.bk-tabs [data-v="brother"]');
    await p.fill('[data-input="bk-hyds"]', '430');
    await p.click(A('bk-par', { v: 4 }));
    a = (await book(p, 'dad')).rounds[0].cards[0]; c = (await book(p, 'brother')).rounds[0].cards[0];
    ok(c.yds === 430 && a.yds === 480 && a.par === 4 && c.par === 4 && BK.scoreOf(c) === 7, 'on his own page the yardage is his (forward tees), the par everyone’s, and his 7 is still a 7', [a, c]);
    // a listed course's hole, different on the card in their hands: on everyone's, for next time
    await p.click(A('bk-quit'));
    await until(() => h.puts.length === 1);
    ok(h.puts.length === 1 && h.puts[0].file === FILES.brother, 'only a card with a hole marked is kept', h.puts);
    await p.close();
  },

  async 'the rating and slope'(b) {
    const h = hub(), p = await phone(b, h);
    // alone, the setup's numbers, with each nine's own
    await p.click(A('bk-new'));
    await p.click(A('bk-set', { k: 'course', v: 'harding-park' }));
    await p.click(A('bk-set', { k: 'tee', v: 'white' }));
    await p.click(A('bk-start'));
    await p.click(A('bk-putts', { v: 2 }));
    await p.click(A('bk-quit'));
    await until(() => h.puts.length === 1);
    const HP = COURSES.get('harding-park'), W = HP.tees.find((t) => t.id === 'white'), R = HP.tees.find((t) => t.id === 'red'), r = rounds(h, 'dad')[0] || {};
    ok(r.rating === W.rating && r.slope === W.slope && r.nines && r.nines.front.rating === W.nines.front.rating, 'alone: the course list’s rating, slope and nines', [r.rating, r.slope, r.nines]);
    await p.click(A('bk-back'));
    // together, each from his own tees; and the yards to the green on everyone's page
    await start(p, { who: ['brother'], course: 'harding-park', tees: { brother: 'red' } });
    ok(await p.locator('.bk-all [data-action="bk-gps"]').count() === 1 && /which|never kept/.test(await text(p, '.bk-gps-off')), 'a course with a map has the GPS yards on everyone’s page', await text(p, '.bk-gps-off'));
    const st = (await book(p, 'brother')).rounds.pop();
    ok(st.rating === R.rating && st.slope === R.slope && st.nines && st.nines.back.slope === R.nines.back.slope, 'M3 from the Red tees: theirs', [st.rating, st.slope]);
    await p.click(A('bk-who'));
    await p.selectOption('.bk-whos select[data-id="brother"]', 'gold');
    const G = HP.tees.find((t) => t.id === 'gold'), g = (await book(p, 'brother')).rounds.pop();
    ok(g.rating === G.rating && g.slope === G.slope && g.cards[0].yds === HP.holes[0].yds.gold, 'moved to the Gold ones: their numbers and yards', [g.rating, g.cards[0].yds]);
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
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`${bad > was ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
