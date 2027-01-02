#!/usr/bin/env node
// Checks one phone keeping everyone's cards for a round (the Rounds tab), end to end in a browser
// with a pretend Firebase, for people who've shared their pages with him: everyone's page, a player's
// own page, a card added or stopped once the round's going, finishing (each card in its own player's
// account), no signal, a finished round changed meanwhile, deleting, a course typed in, a round
// alone as before, and how his rounds compare with golfers of his handicap. Needs Playwright
// (preinstalled in Claude's cloud sessions). Usage: node scripts/cards-check.js [dir for
// screenshots]   (PORT=8816 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const BK = require('../js/book.js'), COURSES = require('../js/courses.js');
const { hub: world, until, ours } = require('./hub.js'), { audit } = require('./ui-check.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '', DAY = '2026-12-27';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 500)}`}`); } }

// The three of them, each of whom can change the others' pages.
const hub = () => world({ share: 'change' });
// A phone with its own storage, on a player's Rounds tab. says: what its confirm boxes asked (all
// answered OK).
async function phone(browser, h, { player = 'gus', width = 390, at = DAY + 'T10:00:00' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024 });
  const p = await ctx.newPage(), errors = [], says = [];
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { says.push(d.message()); d.accept(); });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ours(ctx, h);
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
  await p.click(A('bk-said', { id: 'u-' + id, v: score }));
  if (putts !== undefined) await p.click(A('bk-sput', { id: 'u-' + id, v: putts }));
}
const next = (p) => p.click('.bk-nav .btn.primary');
const famRow = (p, name) => text(p, `.bk-fam-r:has(.bk-fam-n:text-is("${name}"))`); // his line on everyone's card
const block = (p, name) => text(p, `.bk-said[aria-label="${name}"] .bk-said-t`);
const book = (p, id) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{"rounds":[]}'), `golfTracker.v3.u-${id}.book`);
const rounds = (h, id) => h.file(id).stat_book_rounds || [];
const NAMES = { gus: 'Gus', nate: 'Nate', leo: 'Leo' }, SP = COURSES.card('sharp-park');

const CHECKS = {
  async 'three cards, two taps each'(b) {
    const h = hub(), p = await phone(b, h);
    await p.click(A('bk-new'));
    await p.click(A('bk-pick', { v: 'u-gus' }));
    ok(await pressed(p, A('bk-pick', { v: 'u-gus' })) === 'true' && /you’re always in the round/.test(await text(p, '#toast')), 'whoever’s signed in is always one of them', await text(p, '#toast'));
    await p.click(A('bk-cancel'));
    await start(p, { who: ['u-nate', 'u-leo'], tees: { 'u-leo': 'red' } });
    ok(/White 353 · Red 334 yds · Hcp 6/.test(await text(p, '.bk-ph')), 'everyone’s page: the yards from each set of tees, and the handicap', await text(p, '.bk-ph'));
    ok(await p.locator('.bk-said').count() === 3 && await p.locator('.bk-cells.putts button:not(:disabled)').count() === 0, 'a row of scores each, and no putts before a score');
    await p.click(A('bk-said', { id: 'u-gus', v: 5 }));
    ok(await block(p, 'Gus') === 'How many putts?' && await p.locator('.bk-said[aria-label="Gus"] .putts button:not(:disabled)').count() === 5, 'then it asks for the putts', await block(p, 'Gus'));
    await p.click(A('bk-sput', { id: 'u-gus', v: 2 }));
    ok(await block(p, 'Gus') === '+1 after 1 hole' && await text(p, '.bk-strip [data-i="0"] .bk-ss') === '1/3', 'two taps and the hole’s marked; the strip says one of three', [await block(p, 'Gus'), await text(p, '.bk-strip [data-i="0"] .bk-ss')]);
    // a slip put right: the same tap takes it off, another moves it
    await p.click(A('bk-said', { id: 'u-gus', v: 5 }));
    ok(await pressed(p, A('bk-said', { id: 'u-gus', v: 5 })) === 'false' && await block(p, 'Gus') === '', 'the score tapped again comes off');
    await mark(p, 'gus', 6, 2);
    await p.click(A('bk-said', { id: 'u-gus', v: 5 }));
    ok(await pressed(p, A('bk-sput', { id: 'u-gus', v: 2 })) === 'true' && await block(p, 'Gus') === '+1 after 1 hole', 'a different score keeps the putts');
    // the last buttons count up
    for (let i = 0; i < 3; i++) await p.click(A('bk-said', { id: 'u-leo', v: 'more' }));
    ok(await text(p, A('bk-said', { id: 'u-leo', v: 'more' })) === '10', 'the last score button counts up: 8, 9, 10', await text(p, A('bk-said', { id: 'u-leo', v: 'more' })));
    for (let i = 0; i < 2; i++) await p.click(A('bk-sput', { id: 'u-leo', v: 'more' }));
    ok(await text(p, A('bk-sput', { id: 'u-leo', v: 'more' })) === '5', 'and so does the last putts button');
    await next(p);
    ok(/Hole 1 still needs Nate’s putts/.test(await text(p, '#toast')) === false, 'a hole nobody scored isn’t nagged about');
    await p.click(A('bk-said', { id: 'u-nate', v: 4 }));
    await next(p);
    ok(await text(p, '#toast') === 'Hole 2 still needs Nate’s putts', 'moving on, it says whose putts are missing', await text(p, '#toast'));
    // the rest of the nine
    const want = { gus: [[5, 2], [4, 2], [5, 2], [6, 2], [4, 2], [5, 3], [4, 1], [3, 2], [7, 2]], nate: [[4, 2], [4, 1], [3, 1], [5, 2], [3, 2], [6, 2], [5, 2], [4, 2], [5, 2]], leo: [[10, 5], [5, 2], [6, 2], [7, 3], [4, 2], [6, 2], [5, 1], [5, 3], [6, 2]] };
    for (let i = 0; i < 9; i++) {
      await p.click(A('bk-hole', { i }));
      for (const id of Object.keys(want)) if (!(i === 0 && id !== 'nate')) { const [s, n] = want[id][i]; if (!(id === 'nate' && i === 1)) await p.click(A('bk-said', { id: 'u-' + id, v: s })); await p.click(A('bk-sput', { id: 'u-' + id, v: n })); }
    }
    const total = (id) => want[id].reduce((t, x) => t + x[0], 0), putts = (id) => want[id].reduce((t, x) => t + x[1], 0), par = SP.holes.slice(0, 9).reduce((t, x) => t + x.par, 0);
    ok(await p.locator('.bk-strip .bk-ss.under').count() === 9 && /All 9 holes marked/.test(await text(p, '.bk-banner')), 'nine ticks, and it offers to finish', await text(p, '.bk-banner'));
    await picture(p, 'everyone');
    await p.click(A('bk-card'));
    ok((await text(p, '.bk-fam-l')).includes(String(total('gus'))) && /^Gus’s, Leo’s and Nate’s cards go up when you finish the round\.$/.test(await text(p, '#bkSync')), 'the scorecard has everyone on it, and says when it goes up', await text(p, '#bkSync'));
    await p.click(A('bk-fam-back'));
    await p.click('.bk-banner [data-action="bk-finish"]');
    ok(await until(() => h.puts.length === 3), 'finished once, saved to three accounts', h.puts);
    ok(Object.keys(want).every((id) => h.puts.some((x) => x.id === id && x.by === 'gus') && rounds(h, id).length === 1 && rounds(h, id)[0].date === DAY), 'each in its own player’s, by the one who kept them', h.puts);
    ok(await until(async () => /^Everyone’s cards are saved$/.test(await text(p, '#toast'))), 'and it says so once they’re all there', await text(p, '#toast'));
    ok(!p.says.length, 'with nothing to confirm when every hole is marked', p.says);
    const mine = Object.keys(want).map((id) => ({ id, r: rounds(h, id)[0] || { cards: [] } }));
    ok(new Set(mine.map((x) => x.r.group)).size === 1 && BK.okGroup(mine[0].r.group), 'the three share the round', mine.map((x) => x.r.group));
    ok(mine.every((x) => JSON.stringify(x.r.cards.map((c) => [BK.scoreOf(c), c.putts])) === JSON.stringify(want[x.id])), 'every score and putt as tapped', mine.map((x) => x.r.cards.map((c) => [BK.scoreOf(c), c.putts])));
    ok(mine.every((x) => !BK.check(x.r).length && !('done' in x.r) && !('idx' in x.r)) && mine.map((x) => x.r.teeName).join() === 'White,White,Red' && mine[2].r.cards[0].yds === SP.holes[0].yds.red, 'sound cards, each from its own tees', mine.map((x) => [x.r.teeName, BK.check(x.r)]));
    ok(await until(async () => /Gus’s, Leo’s and Nate’s cards are saved/.test(await text(p, '#bkSync'))), 'the card with all of them says they’re saved', await text(p, '#bkSync'));
    for (const id of Object.keys(want)) { const row = await famRow(p, NAMES[id]); ok(row.includes(String(total(id))) && row.includes(`${putts(id)} putts`), `${NAMES[id]}’s total and putts on it`, [row, total(id), putts(id), total(id) - par]); }
    await picture(p, 'finished');
    // a name opens that card: his own here, and another's on that player's own page, which he can see
    await p.click(A('bk-card-of', { id: 'u-gus' }));
    ok(/With Leo and Nate/.test(await text(p, '.bk-with')) && (await text(p, '.bk-sum-score')) === String(total('gus')), 'with where his strokes went', [await text(p, '.bk-with'), await text(p, '.bk-sum-top')]);
    await p.click(A('bk-back'));
    ok((await text(p, '.bk-fam-l')).includes(String(total('nate'))), 'and back to everyone’s');
    await p.click(A('bk-card-of', { id: 'u-leo' }));
    ok(/^You’re on Leo’s page/.test(await text(p, '#whose')) && (await text(p, '.bk-sum-score')) === String(total('leo')) && await text(p, '#view-rounds .back') === 'Rounds', 'Leo’s opens on his own page, and it says so', [await text(p, '#whose'), await text(p, '.bk-sum-top'), await text(p, '#view-rounds .back')]);
    ok(!(await p.locator('.bk-with').count()), 'which doesn’t say how the others did');
    await p.close();
    // another phone: his own
    const q = await phone(b, h, { player: 'leo' });
    ok(await until(async () => /with Gus and Nate/.test(await text(q, '.bk-row'))), 'another phone lists it, and who it was with', await text(q, '.bk-row'));
    await q.click('.bk-row');
    await q.click('.bk-with [data-action="bk-fam"]');
    ok(['gus', 'nate', 'leo'].every((id) => true) && (await text(q, '.bk-fam-l')).includes(String(total('gus'))) && (await text(q, '.bk-fam-l')).includes(String(total('nate'))), 'with everyone’s card', await text(q, '.bk-fam-l'));
    await q.click(A('bk-fam-back'));
    ok((await text(q, '.bk-sum-score')) === String(total('leo')), 'and back to his own');
    await q.close();
  },

  async 'a player’s own page of a hole'(b) {
    const h = hub(), p = await phone(b, h, { player: 'nate' });
    await start(p, { who: ['u-leo'] });
    await mark(p, 'leo', 6, 2);
    await p.click('.bk-said-n[data-v="u-leo"]');
    ok(await pressed(p, '.bk-tabs [data-v="u-leo"]') === 'true' && /Tap the club Leo hit/.test(await text(p, '.bk-page')), 'his name opens his own page, and speaks of him', await text(p, '.bk-page .bk-hint'));
    const his = Object.keys(Object.assign({}, h.file('leo').clubs)).length;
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
    ok(await pressed(p, A('bk-said', { id: 'u-leo', v: 7 })) === 'true' && await pressed(p, A('bk-sput', { id: 'u-leo', v: 2 })) === 'true', 'everyone’s page has the 7');
    await p.click(A('bk-said', { id: 'u-leo', v: 3 }));
    ok(/Leo’s own page has 4 strokes marked on this hole already/.test(await text(p, '#toast')) && await pressed(p, A('bk-said', { id: 'u-leo', v: 7 })) === 'true', 'and won’t make it a 3 with three chips on the card', await text(p, '#toast'));
    const st = await book(p, 'leo'), me = await book(p, 'nate');
    ok(st.rounds[0].cards[0].note === 'Two from the rough' && st.rounds[0].cards[0].tee.club === '3w' && !me.rounds[0].cards[0].note && !me.rounds[0].cards[0].tee, 'all of it on his card, none on the page’s player’s', [st.rounds[0].cards[0], me.rounds[0].cards[0]]);
    // everyone moves on together, whoever's page it's from
    await p.click('.bk-tabs [data-v="u-leo"]');
    await next(p);
    ok(await text(p, '.bk-hn') === '2' && await pressed(p, '.bk-tabs [data-v="u-leo"]') === 'true', 'the next hole, still on his page');
    await p.click('.bk-tabs [data-v="u-nate"]');
    ok(await text(p, '.bk-hn') === '2' && /Tap the club you hit/.test(await text(p, '.bk-page')), 'and the page’s player’s own is on it too, and says “you”', await text(p, '.bk-page .bk-hint'));
    await p.close();
  },

  async 'a card added and one stopped once it’s going'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p);
    ok(await p.locator('.bk-tabs').count() === 0 && await p.locator('.bk-all').count() === 0, 'alone, the pages are as they were');
    for (let i = 0; i < 2; i++) { await p.click(A('bk-putts', { v: 2 })); await next(p); }
    await p.click(A('bk-who'));
    await p.click(A('bk-join', { v: 'u-nate' }));
    ok(await p.locator('.bk-said').count() === 2 && await text(p, '.bk-hn') === '3' && /Nate’s card is on this phone too, from the White tees/.test(await text(p, '#toast')), 'Nate joins at the third', await text(p, '#toast'));
    await p.click(A('bk-join', { v: 'u-leo' }));
    await p.selectOption('.bk-whos select[data-id="u-leo"]', 'gold');
    ok(/Gold/.test(await text(p, '.bk-ph')), 'Leo too, moved to the Gold tees', await text(p, '.bk-ph'));
    for (const id of ['gus', 'nate', 'leo']) await mark(p, id, 5, 2);
    ok(await block(p, 'Gus') !== '' && /after 3 holes/.test(await block(p, 'Gus')) && /after 1 hole$/.test(await block(p, 'Nate')), 'each card counts its own holes', [await block(p, 'Gus'), await block(p, 'Nate')]);
    // Nate leaves: his holes are kept, and it's his already
    await p.click(A('bk-join', { v: 'u-nate' }));
    ok(/Stop keeping Nate’s card\? The 1 hole marked is kept/.test(p.says[0] || ''), 'stopping asks first', p.says);
    ok(await p.locator('.bk-said').count() === 2 && await until(() => rounds(h, 'nate').length === 1), 'Nate’s card is his own round now, saved', h.puts);
    // and comes back: the same card goes on
    await p.click(A('bk-join', { v: 'u-nate' }));
    ok(await pressed(p, A('bk-said', { id: 'u-nate', v: 5 })) === 'true', 'back again, the card he left goes on');
    // whoever's signed in stays: the others' cards couldn't be reached from his page without him
    await p.click(A('bk-join', { v: 'u-gus' }));
    ok(/your card stays/.test(await text(p, '#toast')) && await p.locator('.bk-said').count() === 3 && await text(p, '.bk-hn') === '3', 'his own card stays', await text(p, '#toast'));
    await next(p); await mark(p, 'gus', 5, 2); await mark(p, 'nate', 4, 2); await mark(p, 'leo', 4, 1);
    await p.click(A('bk-quit'));
    ok(/for everyone\? Holes marked, of 9: Gus 4, Leo 2 and Nate 2\./.test(p.says[p.says.length - 1]), 'ending it early says how much of each card is marked', p.says[p.says.length - 1]);
    ok(await until(() => rounds(h, 'leo').length === 1 && (rounds(h, 'nate')[0] || { cards: [] }).cards.filter((c) => c.putts != null).length === 2), 'and both are saved', h.puts);
    ok(rounds(h, 'gus').length === 1 && rounds(h, 'nate').length === 1 && rounds(h, 'gus')[0].group === rounds(h, 'leo')[0].group && rounds(h, 'leo')[0].tee === 'gold', 'one round each, together, no card twice', ['gus', 'nate', 'leo'].map((id) => rounds(h, id).length));
    await p.close();
  },

  async 'no signal at the last hole'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p, { who: ['u-leo'] });
    for (let i = 0; i < 9; i++) { await mark(p, 'gus', 5, 2); await mark(p, 'leo', 6, 2); if (i < 8) await next(p); }
    h.down = true;
    await p.click('.bk-banner [data-action="bk-finish"]');
    ok(await until(async () => /Gus’s and Leo’s cards haven’t been saved yet/.test(await text(p, '#bkSync'))), 'no signal: the cards are here, and it says they haven’t been saved', await text(p, '#bkSync'));
    ok(/54/.test(await text(p, '.bk-fam-l')) && /45/.test(await text(p, '.bk-fam-l')), 'with both totals', await text(p, '.bk-fam-l'));
    h.down = false;
    // another phone saves something for Gus meanwhile: it's kept, and this goes on top
    h.conflicts = 1;
    h.meanwhile = (o) => { o.personal_goals = (o.personal_goals || []).concat([{ id: 'goal-other-phone', text: 'Meanwhile', source: 'me', added: DAY, done: false }]); };
    await p.click(A('bk-sync'));
    ok(await until(() => h.puts.length === 2) && rounds(h, 'gus').length === 1 && rounds(h, 'leo').length === 1, '“Try again” saves both', h.puts);
    ok(h.file('gus').personal_goals.some((g) => g.id === 'goal-other-phone'), 'and what another phone saved meanwhile is still there');
    ok(await until(async () => /Gus’s and Leo’s cards are saved/.test(await text(p, '#bkSync'))), 'then it says so', await text(p, '#bkSync'));
    await p.close();
    // with the signal back by itself, they go up without a tap
    const h2 = hub(), q = await phone(b, h2);
    await start(q, { who: ['u-leo'] });
    await mark(q, 'gus', 5, 2); await mark(q, 'leo', 6, 2);
    h2.down = true;
    await q.click(A('bk-quit'));
    await until(async () => /haven’t been saved yet/.test(await text(q, '#bkSync')));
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
    ok(await until(async () => /^Saved to your account$/.test(await text(p, '#toast'))) && await p.locator('.bk-with').count() === 0, 'and says so, with nobody else on it', await text(p, '#toast'));
    await p.click(A('bk-back'));
    await start(p, { who: ['u-nate'], course: 'lincoln-park' });
    await mark(p, 'gus', 4, 2); await next(p);
    await p.click(A('bk-home'));
    ok(/Cards for Gus and Nate/.test(await text(p, '.bk-cur')), 'the round being played is at the top of the tab', await text(p, '.bk-cur'));
    await p.click('.bk-row');
    await p.click(A('bk-edit'));
    ok(await p.locator('.bk-tabs').count() === 0 && /Changing your Dec 27 round/.test(await text(p, '.bk-banner')), 'the old one opens alone to change a hole');
    await p.click(A('bk-hole', { i: 0 }));
    await p.click(A('bk-putts', { v: 3 }));
    await p.click(A('bk-done'));
    ok(await until(() => h.puts.length === 2) && h.puts[1].id === 'gus' && rounds(h, 'gus').length === 1 && rounds(h, 'gus')[0].cards[0].putts === 3, 'and goes up as a change; the one being played doesn’t', h.puts);
    await p.click(A('bk-back'));
    await p.click(A('bk-resume'));
    ok(await p.locator('.bk-said').count() === 2 && await text(p, '.bk-hn') === '2' && /Lincoln Park/.test(await text(p, '.bk-rh')), 'which goes on where it was, for both', await text(p, '.bk-rh'));
    await p.close();
  },

  async 'deleted for everyone'(b) {
    const h = hub(), p = await phone(b, h), gone = () => (h.file('nate').stat_book_deleted || []).length, had = gone();
    await start(p, { who: ['u-nate'] });
    await mark(p, 'gus', 5, 2); await mark(p, 'nate', 4, 2);
    await p.click(A('bk-quit'));
    await until(() => h.puts.length === 2);
    await until(async () => /cards are saved/.test(await text(p, '#bkSync')));
    await p.click(A('bk-fam-del'));
    ok(/for you and Nate\? It’s deleted on every phone/.test(p.says[p.says.length - 1]), 'it says whose cards go', p.says[p.says.length - 1]);
    ok(await until(() => h.puts.length === 4) && !rounds(h, 'gus').length && !rounds(h, 'nate').length && gone() === had + 1, 'and both lose them', h.puts);
    const q = await phone(b, h, { player: 'nate' });
    ok(await q.locator('.bk-row').count() === 0, 'gone on another phone');
    await q.close();
    await p.close();
  },

  async 'a course typed in'(b) {
    const h = hub(), p = await phone(b, h);
    await start(p, { who: ['u-leo'], course: '', name: 'Sunset Nine' });
    await p.click(A('bk-par', { v: 5 }));
    await p.fill('[data-input="bk-hyds"]', '480');
    await p.fill('[data-input="bk-hhcp"]', '3');
    ok(/Par 5/.test(await text(p, '.bk-ph')) && /480 yds · Hcp 3/.test(await text(p, '.bk-ph')), 'the par, yardage and handicap show as they’re typed', await text(p, '.bk-ph'));
    let a = (await book(p, 'gus')).rounds[0].cards[0], c = (await book(p, 'leo')).rounds[0].cards[0];
    ok(a.par === 5 && c.par === 5 && a.yds === 480 && c.yds === 480 && a.hcp === 3 && c.hcp === 3, 'on both cards', [a, c]);
    await mark(p, 'leo', 7, 3);
    ok(await pressed(p, A('bk-said', { id: 'u-leo', v: 7 })) === 'true' && /\+2 after 1 hole/.test(await block(p, 'Leo')), 'and the score is by that par', await block(p, 'Leo'));
    await p.click('.bk-tabs [data-v="u-leo"]');
    await p.fill('[data-input="bk-hyds"]', '430');
    await p.click(A('bk-par', { v: 4 }));
    a = (await book(p, 'gus')).rounds[0].cards[0]; c = (await book(p, 'leo')).rounds[0].cards[0];
    ok(c.yds === 430 && a.yds === 480 && a.par === 4 && c.par === 4 && BK.scoreOf(c) === 7, 'on his own page the yardage is his (forward tees), the par everyone’s, and his 7 is still a 7', [a, c]);
    // a listed course's hole, different on the card in their hands: on everyone's, for next time
    await p.click(A('bk-quit'));
    await until(() => h.puts.length === 1);
    ok(h.puts.length === 1 && h.puts[0].id === 'leo', 'only a card with a hole marked is kept', h.puts);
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
    const HP = COURSES.get('harding-park'), W = HP.tees.find((t) => t.id === 'white'), R = HP.tees.find((t) => t.id === 'red'), r = rounds(h, 'gus')[0] || {};
    ok(r.rating === W.rating && r.slope === W.slope && r.nines && r.nines.front.rating === W.nines.front.rating, 'alone: the course list’s rating, slope and nines', [r.rating, r.slope, r.nines]);
    await p.click(A('bk-back'));
    // together, each from his own tees; and the yards to the green on everyone's page
    await start(p, { who: ['u-leo'], course: 'harding-park', tees: { 'u-leo': 'red' } });
    ok(await p.locator('.bk-all [data-action="bk-gps"]').count() === 1 && /which|never kept/.test(await text(p, '.bk-gps-off')), 'a course with a map has the GPS yards on everyone’s page', await text(p, '.bk-gps-off'));
    const st = (await book(p, 'leo')).rounds.pop();
    ok(st.rating === R.rating && st.slope === R.slope && st.nines && st.nines.back.slope === R.nines.back.slope, 'Leo from the Red tees: theirs', [st.rating, st.slope]);
    await p.click(A('bk-who'));
    await p.selectOption('.bk-whos select[data-id="u-leo"]', 'gold');
    const G = HP.tees.find((t) => t.id === 'gold'), g = (await book(p, 'leo')).rounds.pop();
    ok(g.rating === G.rating && g.slope === G.slope && g.cards[0].yds === HP.holes[0].yds.gold, 'moved to the Gold ones: their numbers and yards', [g.rating, g.cards[0].yds]);
    await p.close();
  },

  // his own numbers beside what golfers of a handicap average: after one round, after four, and for somebody who can only look
  async 'how he compares'(b) {
    // (a golfer who hits one green a round, gets up and down a third of the time, and never makes worse than a double)
    const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], round = (r) => ({
      v: 2, id: `r-2026120${r + 1}-1-cmp${r}`, date: `2026-12-0${r + 1}`, course: 'sharp-park', name: 'Sharp Park', tee: 'white', teeName: 'White', holes: 'all', updated: 1, rating: 70.6, slope: 120,
      cards: PARS.map((par, i) => { const hit = (i + r) % 18 === 4, up = (i + r) % 3 === 0; return Object.assign({ n: i + 1, par, hcp: i + 1, yds: par === 3 ? 150 : par === 4 ? 350 : 480, app: { to: hit ? 'green' : 'short' }, chips: hit ? 0 : 1, set: { chips: 1 }, putts: hit || !up ? 2 : 1 }, par > 3 ? { tee: { to: i % 2 ? 'left' : 'fairway' } } : {}); })
    });
    const rows = (p) => p.evaluate(() => Array.from(document.querySelectorAll('#bkVs .vs-row'), (x) => x.innerText.replace(/\s+/g, ' ').trim())), line = (p) => p.evaluate(() => document.querySelector('#bkVs .vs-t .l').style.left), squash = (x) => x.replace(/\s+/g, ' ');
    const h = hub(), a = [round(0)];
    h.change('gus', (f) => { f.stat_book_rounds = a; });
    let p = await phone(b, h);
    ok(await until(async () => /^How you compare ?18 of the 54 holes it takes$/.test(await text(p, '#fold-peers summary'))), 'after one round its row says how many holes it takes', await text(p, '#fold-peers summary'));
    await p.click('#fold-peers summary');
    ok(/^After 54 holes it says where you’re ahead of an? \d+ and where you’re behind\. You’ve 18 so far/.test(await text(p, '#bkVs .bk-lead')) && (await rows(p)).length === 7 && (await rows(p)).every((x) => /Too early to say/.test(x)) && /You haven’t got a handicap index yet/.test(await text(p, '#bkVs')) && /^Scores like yours \(\d+\)$/.test(await text(p, '#bkVs [aria-pressed="true"]')), 'and nobody’s ahead or behind: his numbers and theirs, from golfers who score like him', [await text(p, '#bkVs .bk-lead'), await rows(p)]);
    await p.close();
    for (let i = 1; i < 4; i++) a.push(round(i));
    h.change('gus', (f) => { f.stat_book_rounds = a; });
    p = await phone(b, h);
    const S = BK.stats(BK.peerRounds(a)), at = BK.peerOf(S, BK.handicap(a).index), now = BK.against(S, at.h), who = BK.peerName(at.h);
    ok(at.own && now.find((x) => x.id === 'greens').is === 'worse' && now.some((x) => x.is !== 'worse'), '(he has an index, and hits fewer greens than his handicap does)', [at, now]);
    ok(await until(async () => await text(p, '#fold-peers summary') === 'How you compare' + BK.peerBrief(now, at.h, S)) && /like a 2\d/.test(await text(p, '#fold-peers summary')), 'after four it says what stands out', await text(p, '#fold-peers summary'));
    await p.click('#fold-peers summary');
    const own = await rows(p), g = now.find((x) => x.id === 'greens');
    ok(await text(p, '#bkVs .bk-lead') === BK.peerLead(now, at.h, S) && await text(p, '#bkVs [aria-pressed="true"]') === `Your handicap (${at.h})`, 'in a sentence, against his own handicap', [await text(p, '#bkVs .bk-lead'), await text(p, '#bkVs .chips')]);
    ok(own[0] === `Greens hit Behind, ${BK.peerIs(g)} You: ${BK.peerNum('greens', g.you)} (${g.k} of 72) ${who[0].toUpperCase() + who.slice(1)}: ${BK.peerNum('greens', g.avg)} See the drills` && own.every((x, i) => x.startsWith(BK.PEER_SAYS[now[i].id].name)), 'a row for each number: his, theirs, and the drills for one he’s behind at', own);
    ok(/every handicap hits about 47% of them\. You’ve hit \d+%/.test(await text(p, '#bkVs')) && /Shot Scope’s golfers/.test(await text(p, '#bkVs details')), 'why fairways aren’t there, and where the averages are from', await text(p, '#bkVs'));
    for (const w of [320, 390, 1280]) {
      await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(150);
      const x = await p.evaluate(audit, w), off = await p.evaluate(() => Array.from(document.querySelectorAll('#bkVs .vs-t, #bkVs .vs-ax p'), (t) => { const r = t.getBoundingClientRect(); return Array.from(t.children, (c) => { const q = c.getBoundingClientRect(); return q.left < r.left - 9 || q.right > r.right + 9; }).some(Boolean); }).some(Boolean));
      ok(x.scroll <= 1 && !x.overflow.length && !x.small.length && !x.taps.length && !x.contrast.length && !off, `it fits at ${w} px, is big enough to read and tap, and every mark’s on its line`, [x, off]);
      await picture(p, 'compare-' + w);
    }
    const was = await line(p);
    await p.click(A('bk-vs', { v: 10 }));
    ok(await pressed(p, A('bk-vs', { v: 10 })) === 'true' && await p.evaluate(() => document.activeElement.dataset.v === '10') && (await rows(p))[0].includes(' A 10: 32%') && await line(p) !== was && await text(p, '#bkVs .bk-lead') === BK.peerLead(BK.against(S, 10), 10, S), 'against any other handicap with a tap, and the keyboard stays on it', [await rows(p), was, await line(p)]);
    await p.click(A('bk-vs', { v: '' }));
    ok(squash((await rows(p)).join()) === squash(own.join()), 'and back to his own');
    await p.click('#bkVs .vs-row [data-action="goto-tip"]');
    ok(await until(() => p.evaluate(() => !document.querySelector('#view-tips').hidden && document.querySelector('#view-rounds').hidden)), 'the drills are a tap away');
    await p.close();
    // somebody he's only let look
    const l = world({ share: 'look' });
    l.change('gus', (f) => { f.stat_book_rounds = a; });
    p = await phone(b, l, { player: 'nate' });
    await p.click(A('player', { id: 'u-gus' }));
    ok(await until(() => p.locator('#fold-peers').count()), 'it’s on a page that’s only to look at too');
    await p.click('#fold-peers summary'); await p.click(A('bk-vs', { v: 20 }));
    ok(await pressed(p, A('bk-vs', { v: 20 })) === 'true' && (await rows(p))[0].includes(' A 20: 14%'), 'with every handicap to tap', await rows(p));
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
