#!/usr/bin/env node
// Checks the game plan (README, "Game plan") end to end in a browser, with a pretend GitHub and a pretend Firebase: every row of
// it against the plan worked out here, a hole opened (why, its picture and its clubs), other courses and tees, from a round's
// set-up and back, the line on a hole's page, plain yards, everyone's cards, somebody who hasn't said how far his clubs go, no signal, the
// page at three sizes, and that nothing about it is kept or sent. Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/caddie-check.js [dir for screenshots] (PORT=8879 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');
const ROOT = path.join(__dirname, '..');
const C = require('../js/core.js'), GM = require('../js/game.js'), COURSES = require('../js/courses.js'), CD = require('../js/caddie.js');

// What the page should say: a player's plan for a course's tees, worked out here from his data file. Eighteen holes take a few
// seconds, so each is done by a copy of this script of its own, all at once: node caddie-check.js --plan ID COURSE TEE
if (process.argv[2] === '--plan') {
  const [id, cid, tee] = process.argv.slice(3), f = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', id + '_golf_data.json'), 'utf8')), course = COURSES.get(cid);
  const bag = CD.bag(GM.playPools(f.sessions, f.equipment, C.yardageChart(f.yardage_chart), (l) => C.recentSessions(l)), GM.clubPools(f.sessions, f.equipment), f.equipment), flat = CD.plain(bag);
  const name = (c) => { const n = C.clubName(c, f.clubs || {}); return n.charAt(0).toLowerCase() + n.slice(1); }, cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), hit = (x) => (x.p < 0.97 ? 'easy ' : '') + name(x.club), at = (x) => x.at.replace(/^the /, '');
  const plans = course.holes.map((h) => CD.hole(GM.buildHole(course, h.n, tee), bag, flat)), top = CD.headline(plans);
  process.stdout.write(JSON.stringify({ top: Object.assign(top, { name: cap(name(top.main)) }), holes: plans.map((p) => {
    const a = p.list[0], or = CD.level(p)[1];
    return { n: p.n, par: p.par, yds: p.yds, club: a.club, first: name(a.club), row: `${cap(hit(a))}${or ? ` or ${hit(or)}` : ''}|${cap(at(a))}`, line: `${hit(a)}, ${at(a)}`, why: CD.why(p, name).join(' '), clubs: p.list.map((x) => x.club) };
  }) }));
  return;
}

const { cloud } = require('../tests/cloud.js'), { audit } = require('./ui-check.js'), { hub, until, ours, firebase, person, CONFIG } = require('./hub.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 700)}`}`); } }
const wanted = {}, want = (id, course, tee) => { const k = [id, course, tee].join(); return wanted[k] || (wanted[k] = new Promise((res, rej) => execFile(process.execPath, [__filename, '--plan', id, course, tee], { maxBuffer: 1e7 }, (e, out) => (e ? rej(e) : res(JSON.parse(out)))))); };

// A phone (or a computer) on Rounds: one of the family's, or (who) somebody's with an account and nothing in it yet. off: what won't
// load on it (change off.what to let it through). asked: everything it asked for.
async function phone(browser, { player = 'matthew', width = 390, height = 844, who = null, off = { what: null } } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024 }), h = hub();
  const p = await ctx.newPage(), errors = [], asked = [];
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  p.on('request', (q) => asked.push([q.method(), q.url(), q.postData() || '']));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ctx.route(/api\.github\.com/, h.route);
  await ctx.route(new RegExp(`localhost:${PORT}/data/\\w+_golf_data\\.json`), h.site);
  await ctx.route(new RegExp(`localhost:${PORT}/js/`), (r) => (off.what && off.what.test(r.request().url()) ? r.abort('internetdisconnected') : r.continue()));
  if (who) {
    const g = cloud(), x = await person(g, who, null);
    await firebase(ctx, g, {});
    await ctx.addInitScript(([box, config]) => { window.GOLF_ACCOUNTS = config; if (!localStorage.getItem('golfTracker.v3.account')) localStorage.setItem('golfTracker.v3.account', JSON.stringify(box)); }, [x.box, CONFIG]);
  } else await ours(ctx);
  await p.goto(`${BASE}?player=${player}#rounds`);
  await p.waitForSelector('[data-action="bk-new"]');
  return Object.assign(p, { errors, asked, h, off, close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const all = (p, q) => p.locator(q).allTextContents().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const count = (p, q) => p.locator(q).count(), pressed = (p, q) => p.locator(q).first().getAttribute('aria-pressed');
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `caddie-${name}.png`), fullPage: true }); };
// Each hole of the plan on the page, as "club|where", and once they're all in.
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('.cp-h')].map((li) => ['.cp-c', '.cp-a'].map((q) => ((li.querySelector(q) || {}).textContent || '').replace(/\s+/g, ' ').trim()).join('|')));
const done = (p, ms = 25000) => until(async () => !(await count(p, '.cp-count')) && (await count(p, '.cp-h')) > 0, ms);
// What's drawn on the open hole's picture: how much of it (0 to 1), and a number that changes when it does.
const drawn = (p) => p.evaluate(() => { const c = document.querySelector('.cp-canvas'); if (!c || !c.width) return [0, 0, 0]; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let on = 0, h = 7; for (let i = 0; i < d.length; i += 4) { on += d[i + 3] > 200; h = (h * 31 + d[i] + 3 * d[i + 1] + 7 * d[i + 2]) | 0; } return [on / (d.length / 4), h, c.width]; });
const focus = (p) => p.evaluate(() => { const a = document.activeElement; return a && a.dataset ? [a.dataset.action, a.dataset.n || a.dataset.v || a.dataset.k || ''].join() : ''; });
const kept = (p) => p.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()) + JSON.stringify(Object.entries(sessionStorage)));
async function pick(p, course, tee) {
  if (!(await count(p, '.cp-pick'))) await p.click(A('cp-pick'));
  await p.click(A('cp-set', { k: 'course', v: course }));
  if (tee) await p.click(A('cp-set', { k: 'tee', v: tee }));
  await p.click(A('cp-pick'));
}
async function start(p, course, tee, { who = [], holes = 'all', n } = {}) {
  await p.click(A('bk-new'));
  for (const id of who) await p.click(A('bk-pick', { v: id }));
  await p.click(A('bk-set', { k: 'course', v: course }));
  if (who.length) for (const s of await p.locator('select[data-id]').all()) await s.selectOption(tee); else await p.click(A('bk-set', { k: 'tee', v: tee }));
  await p.click(A('bk-set', { k: 'holes', v: holes }));
  await p.click(A('bk-start'));
  await p.waitForSelector('.bk-page');
  if (n) await go(p, n);
}
async function go(p, n, i = n - 1) { await p.click(A('bk-hole', { i })); ok(await until(async () => new RegExp(`Hole ?${n} `).test(await text(p, '.bk-ph'))), `on hole ${n}`, await text(p, '.bk-ph')); }
const line = (p) => text(p, '[data-live="plan"]'), ready = (p) => until(async () => /: (?!working)/.test(await line(p)), 9000);

const CHECKS = {
  async 'the whole plan'(b) {
    const w = await want('matthew', 'poplar-creek', 'gold'), p = await phone(b), was = await kept(p);
    ok((await all(p, '.wy-tabs button')).join() === 'Stat book,Yardages & wind,Game plan' && await pressed(p, A('wy-close')) === 'true', 'the third of Rounds’ pages', await all(p, '.wy-tabs button'));
    await p.click('.wy-tabs ' + A('cp-open'));
    ok(await text(p, '.cp-for h3') === 'TPC Harding Park' && /^White tees · 6,405 yds$/.test(await text(p, '.cp-for p:last-child')) && await pressed(p, A('cp-open')) === 'true', 'it opens on a course and tees', await text(p, '.cp-for'));
    await p.click(A('cp-pick'));
    ok((await count(p, '#crsChips-plan .chip')) >= 6 && await pressed(p, A('cp-set', { k: 'course', v: 'harding-park' })) === 'true' && await focus(p) === 'cp-pick,', 'Change: every course on the map, and its tees', await all(p, '.cp-pick .chip'));
    await p.click(A('cp-set', { k: 'course', v: 'poplar-creek' }));
    await p.click(A('cp-set', { k: 'tee', v: 'gold' }));
    ok(await until(async () => /^Hole \d+ of 18$/.test(await text(p, '.cp-count'))) && await text(p, '.cp-top h4') === 'Working it out…', 'it says how far it’s got');
    const first = await until(async () => (await rows(p))[0] === w.holes[0].row, 5000), then = await rows(p);
    ok(first && then.some((x) => x === '|…'), 'each hole shows as soon as it’s worked out, from the first', then);
    await p.click(A('cp-pick'));
    ok(await done(p), 'then all of them are in');
    const got = await rows(p);
    ok(got.join('\n') === w.holes.map((x) => x.row).join('\n'), 'every hole says what the plan says: the club, one as good, and where to aim', got.map((x, i) => [x, w.holes[i].row]).filter(([x, y]) => x !== y));
    const said = await text(p, '.cp-top');
    ok(said.startsWith(`${w.top.name} off ${w.top.on} of the ${w.top.of} longer holes`) && w.top.not.every((n) => new RegExp(`\\b${n}\\b`).test(said)), 'the line at the top', [said, w.top]);
    const d = await all(p, '.cp-d');
    ok(d.every((x, i) => x === `Par ${w.holes[i].par}${w.holes[i].yds} yds`), 'with each hole’s par and yards from those tees', d);
    ok(/from your yardage chart, and how the shots spread is from the range\./.test(await text(p, '.cp-notes')) && /calm day/.test(await text(p, '.cp-notes')), 'and how sure it is', await text(p, '.cp-notes'));
    ok(/OpenStreetMap/.test(await text(p, '.cp')) && /USGS/.test(await text(p, '.cp')), 'the map’s credited');
    // it's kept while the page is open: back to it, it's all there at once
    await p.click(A('wy-close')); await p.click('.wy-tabs ' + A('cp-open'));
    ok((await rows(p)).join() === got.join() && !(await count(p, '.cp-count')), 'gone and back: still there');
    const now = await kept(p);
    ok(now.replace(/\["golfTracker\.v3\.\w+\.seen",[^\]]*\],?/g, '') === was.replace(/\["golfTracker\.v3\.\w+\.seen",[^\]]*\],?/g, ''), 'nothing about it’s kept on the phone', now.length - was.length);
    ok(!p.asked.some(([m, u, t]) => (m !== 'GET' && !/googleapis\.com/.test(u)) || /plan|caddie/.test(t)) && !p.h.puts.length, 'or sent anywhere', p.asked.filter(([m]) => m !== 'GET'));
    await picture(p, 'plan');
    await p.close();
  },

  async 'a hole of it'(b) {
    const w = await want('matthew', 'poplar-creek', 'gold'), p = await phone(b), h = w.holes[12];
    await p.click('.wy-tabs ' + A('cp-open'));
    await pick(p, 'poplar-creek', 'gold');
    await done(p);
    await p.click(A('cp-hole', { n: 13 }));
    ok(await p.locator(A('cp-hole', { n: 13 })).getAttribute('aria-expanded') === 'true' && await text(p, '#cp-h-13 .cp-why') === h.why && await focus(p) === 'cp-hole,13', 'tapped, it says why', [await text(p, '.cp-why'), h.why, await focus(p)]);
    const one = await drawn(p);
    ok(one[0] > 0.98 && new RegExp(`^Hole 13 from above, with where the ${h.first} finishes`).test(await p.getAttribute('.cp-canvas', 'aria-label')), 'it’s drawn from above, with where that club’s shots finish', one);
    const clubs = await all(p, '.cp-cmp tbody th'), best = await p.evaluate(() => [...document.querySelectorAll('.cp-cmp tbody tr')].map((r) => [r.className, r.lastElementChild.textContent]));
    ok(clubs.length === 5 && clubs[0] === 'Driver' && clubs.includes(h.club) && best.filter((x) => x[1] === 'Best').length === 1 && best[clubs.indexOf(h.club)].join() === 'cur,Best' && best.every(([, t]) => /^(Best|Same|\+\d\.\d)$/.test(t)), 'and the clubs side by side, longest first', [clubs, best]);
    await p.click(A('cp-club', { v: 'Driver' }));
    const two = await drawn(p);
    ok(await pressed(p, A('cp-club', { v: 'Driver' })) === 'true' && two[0] > 0.98 && two[1] !== one[1] && /with the driver:/.test(await text(p, '#cp-h-13 .hint')) && await focus(p) === 'cp-club,Driver', 'another club shows where its shots finish', [two, await text(p, '#cp-h-13 .hint'), await focus(p)]);
    await picture(p, 'hole');
    // drawn again whatever sends the page round again
    await p.click(A('cp-pick')); await p.click(A('cp-pick'));
    ok((await drawn(p))[0] > 0.98 && await text(p, '#cp-h-13 .cp-why') === h.why, 'the page drawn again: still open, and still drawn', await drawn(p));
    await p.setViewportSize({ width: 700, height: 844 });
    ok(await until(async () => (await drawn(p))[2] > two[2] + 100), 'and at another size', [two, await drawn(p)]);
    await p.setViewportSize({ width: 390, height: 844 });
    // the next one: it shuts the one above and stays where it was tapped
    await p.locator(A('cp-hole', { n: 14 })).scrollIntoViewIfNeeded();
    const y = (await p.locator(A('cp-hole', { n: 14 })).boundingBox()).y;
    await p.click(A('cp-hole', { n: 14 }));
    ok(Math.abs((await p.locator(A('cp-hole', { n: 14 })).boundingBox()).y - y) < 3 && await count(p, '.cp-why') === 1 && await text(p, '#cp-h-14 .cp-why') === w.holes[13].why, 'one open at a time, and the row stays under his thumb', [y, await p.locator(A('cp-hole', { n: 14 })).boundingBox()]);
    await p.click(A('cp-hole', { n: 14 }));
    ok(await count(p, '.cp-why') === 0 && await p.locator(A('cp-hole', { n: 14 })).getAttribute('aria-expanded') === 'false', 'and tapped again it shuts');
    // a par 3 says how often each one's on the green
    await p.click(A('cp-hole', { n: 3 }));
    ok((await all(p, '.cp-cmp thead th')).join() === 'Club,Green,Trouble,Strokes', 'a par 3: how often each finds the green', await all(p, '.cp-cmp thead th'));
    await p.close();
  },

  async 'from a round’s set-up, and back'(b) {
    const p = await phone(b, { player: 'brother' });
    await p.click(A('bk-new'));
    await p.click(A('bk-set', { k: 'course', v: 'crystal-springs' }));
    await p.click(A('bk-set', { k: 'tee', v: 'red' }));
    await p.fill('#bkRating', '69.5').catch(() => {});
    await p.click(A('cp-open', { from: 'setup' }));
    ok(await text(p, '.cp-for h3') === 'Crystal Springs' && /^Red tees/.test(await text(p, '.cp-for p:last-child')) && await text(p, '#view-rounds .back') === 'Start a round' && !(await count(p, '.wy-tabs')), 'See your game plan: the course and tees he’s picked, with the way back', [await text(p, '.cp-for'), await text(p, '#view-rounds .back')]);
    await p.click(A('cp-back'));
    ok(await text(p, '#view-rounds h2') === 'Start a round' && await pressed(p, A('bk-set', { k: 'course', v: 'crystal-springs' })) === 'true' && await pressed(p, A('bk-set', { k: 'tee', v: 'red' })) === 'true', 'back to it, as he left it');
    await p.click(A('cp-open', { from: 'setup' }));
    await pick(p, 'lincoln-park', 'white');
    ok(await done(p), 'another course’s from there');
    const top = (await rows(p))[0].split('|');
    await p.click(A('cp-start'));
    ok(await text(p, '#view-rounds h2') === 'Start a round' && await pressed(p, A('bk-set', { k: 'course', v: 'lincoln-park' })) === 'true' && await pressed(p, A('bk-set', { k: 'tee', v: 'white' })) === 'true', 'Start a round here: the set-up, with that one', await all(p, '.bk-setup [aria-pressed="true"]'));
    await p.click(A('bk-start'));
    ok(await ready(p) && (await line(p)).toLowerCase() === `game plan: ${top[0].replace(/ or .*/, '')}, ${top[1]}`.toLowerCase(), 'and hole 1 has the plan’s line', [await line(p), top]);
    await p.close();
  },

  async 'on a hole’s page'(b) {
    const w = await want('dad', 'sharp-park', 'white'), p = await phone(b, { player: 'dad' }), sug = () => p.evaluate(() => [...document.querySelectorAll('.bk-clubs [data-action="bk-tclub"][data-sug]')].map((x) => x.dataset.v).join());
    await start(p, 'sharp-park', 'white', { n: 14 });
    ok(/working it out/.test(await line(p)) || /^Game plan: \w/.test(await line(p)), 'it says it’s on its way', await line(p));
    const h = w.holes[13];
    ok(await ready(p) && await line(p) === `Game plan: ${h.line}`, 'the hole he’s on, worked out first', [await line(p), h.line]);
    ok(await sug() === h.club && await text(p, '[data-live="tsug"]') === 'Tap the club you hit.', 'and the plan’s club is the one marked', [await sug(), h.club, await text(p, '[data-live="tsug"]')]);
    await picture(p, 'line');
    for (const n of [13, 9]) { await go(p, n); ok(await ready(p) && await line(p) === `Game plan: ${w.holes[n - 1].line}` && await sug() === w.holes[n - 1].club, `hole ${n}’s too`, [await line(p), w.holes[n - 1].line]); }
    await go(p, 8);
    ok(await count(p, '.cp-l') === 0, 'a par 3 goes by what it plays, so it has none');
    // the line opens the plan there, and back
    await go(p, 14);
    await p.click('button.cp-l');
    ok(await text(p, '#view-rounds .back') === 'Hole 14' && await text(p, '#cp-h-14 .cp-why') === h.why && !(await count(p, A('cp-pick'))) && !(await count(p, A('cp-start'))), 'tapped, it opens the plan on that hole', [await text(p, '#view-rounds .back'), await text(p, '.cp-why')]);
    ok(await until(async () => (await drawn(p))[0] > 0.98) && await p.evaluate(() => { const r = document.querySelector('#cp-h-14').getBoundingClientRect(); return r.top > -2 && r.top < innerHeight / 2; }), 'drawn, and on the screen');
    await p.click(A('wy-close'));
    ok(await line(p) === `Game plan: ${h.line}` && /Hole ?14 /.test(await text(p, '.bk-ph')), 'and back to the hole', await line(p));
    // he hits something else: the line stays, the mark goes
    const other = await p.evaluate((c) => [...document.querySelectorAll('[data-action="bk-tclub"]')].map((x) => x.dataset.v).find((v) => v !== c), h.club);
    await p.click(A('bk-tclub', { v: other }));
    ok(await sug() === '' && await line(p) === `Game plan: ${h.line}`, 'once he’s said what he hit, nothing’s suggested', [await sug(), await line(p)]);
    // plain yards for a tournament: a plan's club goes with the rest
    await go(p, 11);
    await ready(p);
    await p.click(A('bk-wind')); await p.click('.wd-plain'); await p.click(A('bk-wind'));
    ok(await count(p, '.cp-l') === 0 && await sug() === '', 'plain yards takes it off the hole', [await line(p), await sug()]);
    await go(p, 13);
    ok(await count(p, '.cp-l') === 0, 'every hole');
    await p.click(A('bk-wind')); await p.click('.wd-plain'); await p.click(A('bk-wind'));
    ok(await ready(p) && await line(p) === `Game plan: ${w.holes[12].line}`, 'and unticked, it’s back');
    // a nine: the plan's for those holes
    await p.locator(A('bk-quit')).first().click();
    if (await count(p, A('bk-back'))) await p.locator(A('bk-back')).first().click();
    await start(p, 'sharp-park', 'white', { holes: 'back' });
    await ready(p);
    await p.click('button.cp-l');
    ok(await done(p) && (await all(p, '.cp-n')).join() === [10, 11, 12, 13, 14, 15, 16, 17, 18].map((n) => 'Hole ' + n).join() && /of the 7 longer holes|all 7 longer holes/.test(await text(p, '.cp-top h4')), 'the back nine’s has its nine holes', [await all(p, '.cp-n'), await text(p, '.cp-top h4')]);
    await p.close();
  },

  async 'everyone’s cards'(b) {
    const p = await phone(b, { player: 'dad' });
    await start(p, 'crystal-springs', 'white', { who: ['brother', 'matthew'], n: 2 });
    ok(await count(p, '.cp-l') === 0, 'everyone’s page has no one player’s plan on it');
    const said = {};
    for (const id of ['brother', 'dad', 'matthew']) {
      await p.locator(A('bk-as', { v: id })).first().click();
      ok(await ready(p), `${id}’s card has his`);
      said[id] = await line(p);
      await p.locator(A('bk-as', { v: '' })).first().click().catch(() => p.locator('.bk-page .back, ' + A('bk-as')).first().click());
    }
    ok(said.dad !== said.matthew && Object.values(said).every((x) => /^Game plan: /.test(x)), 'each by his own clubs', said);
    await p.locator(A('bk-as', { v: 'brother' })).first().click();
    await p.click('button.cp-l');
    ok(await text(p, '.cp .bk-kick') === 'M3’s game plan' && /from their own shots/.test(await text(p, '.cp-say')) && await done(p), 'and opened, it says whose it is', [await text(p, '.cp-for'), await text(p, '.cp-say')]);
    ok(/shots like M3’s with the/i.test(await text(p, '#cp-h-2 .hint')) && !/\byour?s?\b/i.test((await text(p, '#cp-h-2')) + (await text(p, '.cp-top')) + (await text(p, '.cp-notes > .hint:first-child'))), 'in words for somebody else’s', await text(p, '#cp-h-2 .hint'));
    await picture(p, 'theirs');
    await p.close();
  },

  async 'somebody who hasn’t said how far his clubs go'(b) {
    const p = await phone(b, { who: { name: 'Uncle Ray', email: 'ray@example.com', password: 'fairway-nine' } });
    await p.click('.wy-tabs ' + A('cp-open'));
    ok(await until(async () => /needs to know how far you hit each club/.test(await text(p, '.cp'))) && !(await count(p, '.cp-h')), 'it says what it needs', await text(p, '.cp'));
    await picture(p, 'nobody');
    await p.click('.cp ' + A('bag-open'));
    await p.fill('[data-input="bag-carry"][data-club="7i"]', '150');
    await p.click(A('bag-save'));
    ok(await until(async () => (await count(p, '.cp-h')) === 18) && await done(p), 'and once he’s said, it’s worked out where he left it', await text(p, '#view-rounds'));
    const got = await rows(p), t = await text(p, '#view-rounds');
    ok(got.every((x) => /^[A-Z\d][\w ]+\|[A-Z][\w ]+$/.test(x)) && /are the ones you typed in, and how the shots spread is an ordinary golfer’s/.test(await text(p, '.cp-notes')), 'every hole, and what it’s going by', [got, await text(p, '.cp-notes')]);
    await p.click(A('cp-hole', { n: 1 }));
    ok((await drawn(p))[0] > 0.98 && !/\b(Dad|M2|M3|GitHub|Matthew)\b/.test(t), 'with nothing on the page about anybody else');
    await p.close();
  },

  async 'no signal'(b) {
    const off = { what: /js\/caddie\.js/ }, p = await phone(b, { off });
    await p.click('.wy-tabs ' + A('cp-open'));
    ok(await until(async () => /^The game plan didn’t load\. Check the connection, then try again\.$/.test(await text(p, '.cp .empty'))), 'it says when it can’t load', await text(p, '.cp'));
    await p.click(A('cp-retry'));
    ok(await until(async () => (await count(p, '.cp .empty')) === 1), 'still none: it says so again');
    off.what = null;
    await p.click(A('cp-retry'));
    ok(await until(async () => /\w\|\w/.test((await rows(p))[0] || ''), 9000), 'Try again, and it comes', await text(p, '.cp'));
    // a course's map, and the signal back by itself
    off.what = /js\/courses\/lincoln-park/;
    await pick(p, 'lincoln-park');
    ok(await until(async () => /^Couldn’t load Lincoln Park\. Check the connection, then try again\.$/.test(await text(p, '.cp .empty'))), 'a map that won’t load says so too', await text(p, '.cp'));
    off.what = null;
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await until(async () => /\w\|\w/.test((await rows(p))[0] || ''), 9000), 'and back online it comes by itself', await text(p, '.cp'));
    await p.close();
  },

  async 'every size'(b) {
    for (const [width, player, course, n] of [[320, 'brother', 'poplar-creek', 13], [390, 'dad', 'edgewood-tahoe', 6], [1280, 'matthew', 'sharp-park', 5]]) {
      const p = await phone(b, { player, width, height: width < 1024 ? 844 : 900 });
      const look = async (name) => {
        await p.waitForTimeout(120);
        const r = await p.evaluate(audit, width);
        ok(r.scroll <= 1 && !r.off.length && !r.small.length && !r.taps.length && !r.contrast.length, `${name} at ${width} px: everything fits, is big enough to read and tap, and stands out`, r);
        await picture(p, `${name.replace(/\W+/g, '-')}-${width}`);
      };
      await p.click('.wy-tabs ' + A('cp-open'));
      await p.click(A('cp-pick'));
      await p.click(A('cp-set', { k: 'course', v: course }));
      await look('picking a course');
      await p.click(A('cp-pick'));
      await done(p);
      await look('the plan');
      await p.click(A('cp-hole', { n }));
      await p.click('.cp-notes summary');
      await look('a hole open');
      ok(await p.evaluate(() => { const t = document.querySelector('.cp-cmp').getBoundingClientRect(), c = document.querySelector('.cp-why').getBoundingClientRect(); return t.right <= c.right + 1; }), `the clubs’ table fits at ${width} px`);
      await p.click(A('cp-start'));
      await p.click(A('bk-start'));
      await ready(p);
      await look('a hole’s page');
      await p.close();
    }
  }
};

(async () => {
  const only = process.env.ONLY, queue = Object.keys(CHECKS).filter((n) => !only || n.includes(only));
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  process.on('exit', () => srv.kill());
  if (queue.some((n) => /whole plan|a hole of it/.test(n))) want('matthew', 'poplar-creek', 'gold');
  if (queue.some((n) => /hole’s page/.test(n))) want('dad', 'sharp-park', 'white');
  await until(() => new Promise((res) => http.get(BASE, (r) => { r.resume(); res(true); }).on('error', () => res(false))), 8000);
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const b = await require('playwright').chromium.launch();
  // three phones at a time: enough to finish quickly without slowing each other into time-outs
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(); try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`  ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
