#!/usr/bin/env node
// Checks what a shot plays on a real hole (README, "What it plays"), end to end in a browser with a pretend position and a
// pretend GitHub: the yards by GPS and what they play against the course's map, the wind's dial and the same wind on every
// hole, walking up a fairway, plain yards for a tournament, everyone's page, the clubs in the hole's wind, a course with no
// map, a map that comes late, an old wind, the page at three sizes, and that where he stood is never kept or sent. Needs
// Playwright (preinstalled in Claude's cloud sessions). Usage: node scripts/yards-check.js [dir for screenshots]
// (PORT=8878 to choose the port, ONLY=part of a check's name for just that one)
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const BK = require('../js/book.js'), COURSES = require('../js/courses.js'), GM = require('../js/game.js'), WIND = require('../js/wind.js');
const { hub, until, ours } = require('./hub.js'), { audit } = require('./ui-check.js');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/`, OUT = process.argv[2] || '';
let bad = 0, good = 0;
function ok(cond, msg, more) { if (cond) good++; else { bad++; console.error(`  ✗ ${msg}${more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 600)}`}`); } }
const near = (a, b, d) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= d;
const DEG = Math.PI / 180, ALL = [[0, 'N', 'north'], [45, 'NE', 'northeast'], [90, 'E', 'east'], [135, 'SE', 'southeast'], [180, 'S', 'south'], [225, 'SW', 'southwest'], [270, 'W', 'west'], [315, 'NW', 'northwest']];

// A hole as the map has it, and a spot on it as a phone's position.
function hole(id, n, tee = 'white') {
  const course = COURSES.get(id), H = GM.buildHole(course, n, tee), mid = { x: H.green.x, z: H.green.z };
  const up = (p) => GM.heightAt(H.ground, mid.x, mid.z) - GM.heightAt(H.ground, p.x, p.z), head = (p) => (GM.headingTo(p, mid) / DEG + 360) % 360;
  return { id, n, tee, H, mid, up, head, start: H.start, course, yds: (p) => BK.greenYds(H.green.poly, mid, p), at: (p, acc = 4) => {
    const o = course.map.origin;
    return { latitude: o.lat + p.z * 0.9144 / 110540, longitude: o.lon + p.x * 0.9144 / (111320 * Math.cos(o.lat * DEG)), accuracy: acc };
  } };
}
// The words for a wind on a hole, said again from its angle alone.
function words(from, head) {
  let a = ((from - head) % 360 + 360) % 360; // where it comes from, clockwise from the way he's hitting
  const side = a > 22.5 && a < 157.5 ? 'right' : a > 202.5 && a < 337.5 ? 'left' : '';
  a = Math.min(a, 360 - a);
  return [a < 67.5 ? 'into you' : a > 112.5 ? 'behind you' : '', side ? `from the ${side}` : ''].filter(Boolean).join(' ');
}

// A phone stood at a spot, on a player's Rounds tab. spy: what the page asked GolfWind.playing, so its hill, wind and air
// can be set against the map's here. says: what its confirm boxes asked (all answered OK). asked: every address it wanted.
async function phone(browser, h, spot, { player = 'dad', key = false, width = 390, hold } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', isMobile: width < 1024, hasTouch: width < 1024, permissions: ['geolocation'], geolocation: spot });
  const p = await ctx.newPage(), errors = [], says = [], asked = [];
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { says.push(d.message()); d.accept(); });
  p.on('request', (q) => asked.push(q.url() + ' ' + (q.postData() || '')));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|ytimg/, (r) => r.abort());
  await ctx.route(/api\.github\.com/, h.route);
  await ctx.route(new RegExp(`localhost:${PORT}/data/\\w+_golf_data\\.json`), h.site);
  if (hold) { let on = !hold.first; hold.until.then(() => { on = true; }); await ctx.route(hold.what, async (r) => { if (!on) return r.abort('internetdisconnected'); await hold.until; return r.continue(); }); } // first: no signal till then
  await ours(ctx);
  if (key) await ctx.addInitScript(() => localStorage.setItem('golfTracker.v3.githubToken', 'test-key-not-real')); // not a key: the pretend GitHub takes anything
  await p.goto(`${BASE}?player=${player}#rounds`);
  await p.waitForSelector('[data-action="bk-new"]');
  await p.evaluate(() => {
    const W = window.GolfWind, was = W.playing;
    window.spy = [];
    W.playing = (clubs, x) => { const f = was(clubs, x); window.spy.push({ clubs, x }); return f; };
  });
  return Object.assign(p, { errors, says, asked, move: (at) => ctx.setGeolocation(at), close: async () => { ok(!errors.length, 'no errors on the page', errors); await ctx.close(); } });
}
const text = (p, q) => p.locator(q).first().textContent({ timeout: 2500 }).then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '');
const A = (a, o = {}) => `[data-action="${a}"]` + Object.keys(o).map((k) => `[data-${k}="${o[k]}"]`).join('');
const pressed = (p, q) => p.locator(q).first().getAttribute('aria-pressed');
const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, `yards-${name}.png`), fullPage: true }); };
async function start(p, { who = [], course, tee = 'white', holes = 'all', name, n } = {}) {
  await p.click(A('bk-new'));
  for (const id of who) await p.click(A('bk-pick', { v: id }));
  await p.click(A('bk-set', { k: 'course', v: course }));
  if (name) await p.fill('#bkName', name);
  else for (const id of who.length ? ['dad'].concat(who) : ['']) { if (id) await p.selectOption(`select[data-id="${id}"]`, tee); else await p.click(A('bk-set', { k: 'tee', v: tee })); }
  await p.click(A('bk-set', { k: 'holes', v: holes }));
  await p.click(A('bk-start'));
  await p.waitForSelector('.bk-page');
  if (n) await go(p, n);
}
async function go(p, n) { await p.click(A('bk-hole', { i: n - 1 })); ok(await until(async () => new RegExp(`Hole ?${n} `).test(await text(p, '.bk-ph'))), `on hole ${n}`, await text(p, '.bk-ph')); }
const row = (p) => text(p, '.wd-box'), hint = (p) => text(p, '[data-live="sug"]');
// The GPS card: each number and what it plays.
async function card(p) {
  const n = async (k) => { const t = await text(p, `[data-gps="${k}"]`); return /\d/.test(t) ? +t.replace(/\D/g, '') : null; };
  const c = { why: await text(p, '[data-gps="why"]:not([hidden])'), status: await text(p, '[data-gps="status"]') };
  for (const k of ['front', 'middle', 'back']) c[k] = [await n(k), await n(k + '-p')];
  return c;
}
async function gps(p, y) { await until(async () => (await card(p)).middle[0] === Math.round(y.middle), 5000); return card(p); }
const spied = (p) => p.evaluate(() => window.spy[window.spy.length - 1]);
// The wind set by its dial, which it opens and shuts again.
async function wind(p, from, mph) {
  await p.click(A('bk-wind'));
  if (from === null) { if (await p.locator(A('wd-calm')).count()) await p.click(A('wd-calm')); } else {
    if (await pressed(p, A('wd-from', { v: from })) !== 'true') await p.click(A('wd-from', { v: from }));
    await p.click(A('wy-mph', { v: mph }));
  }
  await p.click(A('bk-wind'));
}
// The GPS card and the approach's hint against what GolfWind says of this spot, from the map here.
async function same(p, g, at, w, say, air = 1, more = 1) {
  const y = g.yds(at), c = await gps(p, y), s = await spied(p), up = g.up(at), blow = w ? WIND.blowing(w[0], g.head(at), w[1]) : { along: 0, across: 0 };
  ok(near(s.x.up, up, 0.3) && near(s.x.along || 0, blow.along, 0.1) && near(s.x.across || 0, blow.across, 0.1) && near(s.x.air, air, 0.001) && near(s.x.more, more, 0.001), `${say}: the hill, the wind and the air are the map’s and his`, [s.x, { up, ...blow, air, more }]);
  const f = WIND.playing(s.clubs, { up, air, more, along: blow.along, across: blow.across }), three = ['front', 'middle', 'back'];
  ok(s.clubs.length > 5 && three.every((k) => c[k][0] === Math.round(y[k]) && near(c[k][1], f(c[k][0]).yds, 0.6)), `${say}: the yards to the front, middle and back, and what each plays`, [c, three.map((k) => [y[k], f(c[k][0]).yds])]);
  const ft = Math.abs(Math.round(up)), hill = ft >= 3 ? `${ft} ft ${up > 0 ? 'uphill' : 'downhill'}` : '', wd = w ? `${w[1]} mph ${words(w[0], g.head(at))}` : '';
  ok(hill || wd ? c.why.includes(hill) && c.why.includes(wd) : c.why.startsWith(more > 1.005 ? 'About level, in the thin air.' : 'About level, and no wind set.'), `${say}: why, in words`, [c.why, hill, wd]);
  return Object.assign(c, { f, y, up });
}

const CHECKS = {
  async 'a par 3 from its tee'(b) {
    const g = hole('crystal-springs', 11), p = await phone(b, hub(), g.at(g.start));
    await start(p, { course: g.id, n: g.n });
    ok(/^No wind set ?Set the wind$/.test(await row(p)), 'a line for the wind, with none set', await row(p));
    const say = await hint(p), n = +(/Plays (\d+)/.exec(say) || [])[1], yds = g.course.holes[10].yds.white;
    ok(n > yds + 8 && /: 37 ft uphill\. Suggested: /.test(say), 'the tee shot’s hint says what the card’s yards play, before any GPS', [say, yds]);
    ok(/what they play/.test(await text(p, '.bk-gps-off')), 'and the GPS button says it’ll do the same');
    await p.click(A('bk-gps'));
    const c = await same(p, g, g.start, null, 'from the tee');
    ok(Math.round(c.up) === 37 && c.middle[1] - c.middle[0] > 9 && c.middle[1] - c.middle[0] < 26, 'up a steep hill it plays longer', c.middle);
    const club = (/Suggested: ([\w]+)/.exec(c.why) || [])[1];
    ok(!!club && await p.locator(`.bk-clubs [data-sug][data-v="${club}"]`).count() === 1, 'with the club for what it plays, the one marked below', [c.why, club]);
    await picture(p, 'tee');
    await p.click(A('bk-gps-use'));
    const used = await hint(p);
    ok(+(/Plays (\d+)/.exec(used) || [])[1] === c.middle[1] && await p.inputValue('[data-input="bk-ayds"]') === String(c.middle[0]) && used.includes(`Suggested: ${club}`), 'using those yards says the same thing in the hint', [used, c.middle]);
    // no club can carry a shot he isn't near
    await p.move(g.at({ x: g.start.x + 6000, z: g.start.z }));
    await until(async () => /miles from this green/.test(await text(p, '[data-gps="status"]')), 5000);
    const far = await card(p);
    ok(far.middle[1] === null && !far.why, 'miles away: no yards, and nothing about what they play', far);
    // a poor fix is no use either
    await p.move(g.at(g.start, 60));
    ok(await until(async () => /better fix/.test(await text(p, '[data-gps="status"]')), 5000) && (await card(p)).middle[1] === null, 'nor from a poor fix', await card(p));
    await p.close();
  },

  async 'downhill, and the thin air'(b) {
    const g = hole('lincoln-park', 8), p = await phone(b, hub(), g.at(g.start), { player: 'brother' });
    await start(p, { course: g.id, n: g.n });
    await p.click(A('bk-gps'));
    const c = await same(p, g, g.start, null, 'downhill');
    ok(c.up < -30 && c.middle[1] < c.middle[0] - 8, 'down a steep hill it plays shorter', [c.up, c.middle]);
    await p.close();
    const e = hole('edgewood-tahoe', 5), q = await phone(b, hub(), e.at(e.start), { player: 'matthew' });
    await start(q, { course: e.id, n: e.n });
    await q.click(A('bk-gps'));
    const air = WIND.thinAt(e.course.altitudeFt), more = 1 + GM.AIR_K * e.course.altitudeFt, d = await same(q, e, e.start, null, 'at 6,250 ft', air, more);
    ok(more > 1.05 && d.middle[1] < d.middle[0] - 5 && /the thin air/.test(d.why), 'the thin air shortens it, and it says so', [more, d]);
    ok(/Suggested: \w+, your (yardage chart says|typical carry) \d+ yds\. Tap/.test(await hint(q)), 'with the club’s own yards, because the thin air’s in what it plays', await hint(q));
    await q.close();
  },

  async 'the wind’s dial'(b) {
    const g = hole('crystal-springs', 11), p = await phone(b, hub(), g.at(g.start));
    await start(p, { course: g.id, n: g.n });
    await p.click(A('bk-gps'));
    const calm = (await gps(p, g.yds(g.start))).middle[1], head = g.head(g.start);
    await p.click(A('bk-wind'));
    ok(/Tap the side it’s blowing from/.test(await text(p, '.wd-tip')) && !(await p.locator('.wd-blow, .wd-mph').count()), 'open, it asks which side, with no strength to pick yet');
    // each button stands where the compass says, with the green at the top
    const at = await p.evaluate(() => { const o = document.querySelector('.wd').getBoundingClientRect(); return [...document.querySelectorAll('.wd-p')].map((x) => { const r = x.getBoundingClientRect(); return { v: +x.dataset.v, t: x.textContent, x: (r.x + r.width / 2 - o.x - o.width / 2) / o.width, y: (r.y + r.height / 2 - o.y - o.height / 2) / o.height, label: x.getAttribute('aria-label') }; }); });
    ok(at.length === 8 && at.every((q, i) => q.v === ALL[i][0] && q.t === ALL[i][1] && near(q.x, 0.42 * Math.sin((q.v - head) * DEG), 0.012) && near(q.y, -0.42 * Math.cos((q.v - head) * DEG), 0.012)), 'eight sides, turned so the way he plays the hole is up', at);
    ok(at.every((q, i) => q.label === `From the ${ALL[i][2]}: ${words(q.v, head)}`), 'each says where that is on this hole', at.map((q) => q.label));
    ok(await p.evaluate(() => { const c = document.querySelector('.wd-map'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let on = 0; for (let i = 3; i < d.length; i += 4) on += d[i] > 200; return on / (d.length / 4) > 0.5; }), 'the hole’s drawn in the middle');
    const got = [];
    for (const [v, , full] of ALL) {
      await p.click(A('wd-from', { v }));
      const turn = await p.evaluate(() => /rotate\((-?\d+)deg\)/.exec(document.querySelector('.wd-blow').getAttribute('style'))[1]), tip = await text(p, '.wd-tip');
      got.push({ v, turn: ((+turn - (v - head + 180)) % 360 + 540) % 360 - 180, tip, on: await pressed(p, A('wd-from', { v })), focus: await p.evaluate(() => document.activeElement.dataset.v), want: `10 mph from the ${full}: on this hole that’s ${words(v, head)}.` });
    }
    ok(got.every((x) => Math.abs(x.turn) <= 1), 'the arrows blow away from the side he taps', got);
    ok(got.every((x) => x.tip.startsWith(x.want) && x.on === 'true' && x.focus === String(x.v)), 'it’s said in words, and the button keeps the keyboard', got);
    // stronger; the same side again, and Calm, both take it off
    await p.click(A('wy-mph', { v: 25 }));
    ok(/^25 mph from the northwest/.test(await text(p, '.wd-tip')) && await pressed(p, A('wy-mph', { v: 25 })) === 'true', 'how strong it is');
    await picture(p, 'dial');
    await p.click(A('wd-from', { v: 315 }));
    ok(!(await p.locator('.wd-blow').count()), 'the same side again: no wind');
    await p.click(A('wd-from', { v: 90 }));
    await p.click(A('wd-calm'));
    ok(!(await p.locator('.wd-blow').count()), 'and Calm');
    await p.click(A('bk-wind'));
    ok(/^No wind set/.test(await row(p)) && (await gps(p, g.yds(g.start))).middle[1] === calm, 'back to a line, and to what it played', await row(p));
    // into it and with it
    const into = ALL.map((x) => x[0]).sort((x, y) => Math.cos((y - head) * DEG) - Math.cos((x - head) * DEG)), hard = into[0], easy = into[7];
    await wind(p, hard, 15);
    const a = await same(p, g, g.start, [hard, 15], 'into 15 mph');
    await wind(p, easy, 15);
    const z = await same(p, g, g.start, [easy, 15], '15 mph behind');
    ok(a.middle[1] > calm + 4 && z.middle[1] <= calm && a.middle[1] - calm > calm - z.middle[1], 'into it plays longer, with it never does, and into it costs more than with it gives', [a.middle, calm, z.middle]);
    await p.close();
  },

  async 'the same wind on every hole'(b) {
    const g = hole('sharp-park', 5), p = await phone(b, hub(), g.at(g.start));
    await start(p, { course: g.id, n: 5 });
    await wind(p, 270, 10);
    const said = [];
    for (const n of [5, 6, 7, 8, 12]) {
      await go(p, n);
      const x = hole(g.id, n), head = x.head(x.start), arrow = await p.evaluate(() => +/rotate\((-?\d+)deg\)/.exec(document.querySelector('.wd-i').getAttribute('style'))[1]);
      said.push({ n, row: (await row(p)).replace(/ ?Change$/, ''), want: `10 mph ${words(270, head)}`, arrow: ((arrow - (270 - head + 180)) % 360 + 540) % 360 - 180 });
    }
    ok(said.every((x) => x.row === x.want && Math.abs(x.arrow) <= 1) && new Set(said.map((x) => x.want)).size > 1, 'set once, it’s turned to each hole he goes to', said);
    await go(p, 5);
    await p.click(A('bk-wind'));
    await go(p, 6);
    ok(await p.locator('.wd').count() === 0, 'the dial shuts when he goes to the next hole');
    // his phone locked, and the page opened again
    await p.reload();
    ok(await until(async () => /^10 mph /.test(await row(p))), 'it’s still set when the page comes back', await row(p));
    // six hours on, that wind's gone
    await p.evaluate(() => { const k = 'golfTracker.v3.wind', w = JSON.parse(localStorage.getItem(k)); w.at -= 6 * 3600 * 1000 + 60000; localStorage.setItem(k, JSON.stringify(w)); });
    await p.reload();
    ok(await until(async () => /^No wind set/.test(await row(p))), 'an old wind isn’t still blowing', await row(p));
    await p.close();
  },

  async 'walking up a par 4'(b) {
    const g = hole('crystal-springs', 9), H = g.H; // any par 4 or 5: its approach is from out on the line of play
    const def = g.course.holes[8], out = (yds) => { for (let k = H.path.length - 1; k > 0; k--) if (GM.dist(H.path[k], g.mid) >= yds) return H.path[k]; return null; };
    ok(def.par > 3, 'a hole with an approach', def.par);
    const p = await phone(b, hub(), g.at(g.start));
    await start(p, { course: g.id, n: g.n });
    await wind(p, 180, 15);
    await p.fill('[data-input="bk-ayds"]', '140');
    ok(await until(async () => /^Plays \d+/.test(await hint(p))), 'yards typed in: what they play from that far out', await hint(p));
    let s = await spied(p);
    ok(near(s.x.up, g.up(out(140)), 0.3), 'by the ground on the hole’s line of play', [s.x.up, g.up(out(140))]);
    const typed = +(/Plays (\d+)/.exec(await hint(p)) || [])[1], f = WIND.playing(s.clubs, { up: g.up(out(140)), air: 1, more: 1, ...WIND.blowing(180, g.head(out(140)), 15) });
    ok(near(typed, f(140).yds, 0.6), 'and the wind there', [typed, f(140)]);
    // out in the rough, 25 yds off that line
    const q = out(150), a = g.head(q) * DEG, spot = { x: q.x + 25 * Math.cos(a), z: q.z - 25 * Math.sin(a) };
    await p.move(g.at(spot));
    await p.click(A('bk-gps'));
    const c = await same(p, g, spot, [180, 15], 'from the rough');
    await p.click(A('bk-gps-use'));
    ok(+(/Plays (\d+)/.exec(await hint(p)) || [])[1] === c.middle[1], 'the hint goes by where he stood', [await hint(p), c.middle]);
    await p.move(g.at(g.start));
    await until(async () => (await card(p)).middle[0] === Math.round(g.yds(g.start).middle), 5000);
    ok(+(/Plays (\d+)/.exec(await hint(p)) || [])[1] === c.middle[1], 'and still does once he’s walked on', await hint(p));
    await p.click(A('bk-ayds', { d: 5 }));
    s = await p.evaluate(() => window.spy.map((x) => x.x.up));
    ok(near(s[s.length - 1], g.up(out(c.middle[0] + 5)), 0.3) || s.slice(-4).some((u) => near(u, g.up(out(c.middle[0] + 5)), 0.3)), 'different yards are from the line of play again', [s.slice(-4), g.up(out(c.middle[0] + 5))]);
    await picture(p, 'par4');
    await p.close();
  },

  async 'plain yards for a tournament'(b) {
    const h = hub(), g = hole('crystal-springs', 11), p = await phone(b, h, g.at(g.start), { key: true });
    await start(p, { course: g.id, n: g.n });
    await p.click(A('bk-gps'));
    await wind(p, 225, 10);
    const was = await gps(p, g.yds(g.start));
    await p.click(A('bk-wind'));
    ok(/Rules of Golf/.test(await text(p, '.wd-plain')), 'it says when to tick it');
    await p.click('.wd-plain');
    ok(await p.locator('.wd').count() === 0 && await p.locator('.wd-plain input').isChecked(), 'ticked, the dial goes');
    await p.click(A('bk-wind'));
    const c = await card(p);
    ok(/^Plain yards for this round ?Change$/.test(await row(p)) && c.middle[0] === was.middle[0] && c.middle[1] === null && !c.why, 'the yards alone, with nothing about the hill or the wind', [await row(p), c]);
    ok(/^Tap the club you hit\.$/.test(await hint(p)) && !(await p.locator('.bk-clubs [data-sug]').count()), 'and no club suggested, by the hint or the buttons', await hint(p));
    await picture(p, 'plain');
    await p.click(A('bk-gps-use'));
    ok(/^Tap the club you hit\.$/.test(await hint(p)), 'nor when he uses them', await hint(p));
    await go(p, 13);
    ok(/^Plain yards/.test(await row(p)) && !/Plays|Suggested/.test(await hint(p)), 'the whole round’s that way', [await row(p), await hint(p)]);
    await go(p, 14);
    ok(!(await p.locator('.bk-clubs [data-sug]').count()) && !/\?\)/.test(await text(p, '.bk-page')), 'nor off a par 4’s tee', await p.locator('.bk-clubs [data-sug]').count());
    await go(p, 13);
    await p.reload();
    ok(await until(async () => /^Plain yards/.test(await row(p))), 'and still is when the page comes back');
    // unticked, it all comes back; and the next round's never plain
    await p.click(A('bk-wind'));
    await p.click('.wd-plain');
    ok(await p.locator('.wd').count() === 1 && /Plays|Suggested/.test(await hint(p)), 'unticked: back as it was', await hint(p));
    await p.click('.wd-plain');
    await p.click(A('bk-wind'));
    await go(p, 11);
    await p.click(A('bk-putts', { v: 2 }));
    await p.locator(A('bk-quit')).first().click();
    await until(() => h.puts.length === 1, 5000);
    await p.locator(A('bk-back')).first().click();
    await start(p, { course: g.id, n: 11 });
    ok(/^10 mph /.test(await row(p)) && /^Plays/.test(await hint(p)), 'the next round isn’t', [await row(p), await hint(p)]);
    await p.close();
  },

  async 'everyone’s page'(b) {
    const g = hole('sharp-park', 5), p = await phone(b, hub(), g.at(g.start));
    await start(p, { who: ['brother'], course: g.id, n: g.n });
    ok(/^No wind set/.test(await row(p)) && await p.locator('.bk-all').count() === 1, 'the wind’s line is on it', await row(p));
    await p.click(A('bk-gps'));
    await wind(p, 270, 10);
    const c = await same(p, g, g.start, [270, 10], 'on everyone’s page');
    ok(!/Suggested/.test(c.why), 'what it plays, and no club: it isn’t one player’s shot', c.why);
    await p.click(A('bk-wind'));
    await p.click('.wd-plain');
    await p.click(A('bk-wind'));
    await p.locator(A('bk-as', { v: 'brother' })).first().click();
    ok(/^Plain yards/.test(await row(p)) && !/Plays|Suggested/.test(await hint(p)), 'plain yards are for everybody in the round', [await row(p), await hint(p)]);
    await p.close();
  },

  async 'his clubs in the hole’s wind'(b) {
    const g = hole('crystal-springs', 11), p = await phone(b, hub(), g.at(g.start)), head = g.head(g.start);
    await start(p, { course: g.id, n: g.n });
    const slant = ALL.map((x) => x[0]).find((v) => /^into you from the/.test(words(v, head))), cross = ALL.map((x) => x[0]).find((v) => /^from the/.test(words(v, head)));
    await wind(p, slant, 10);
    await p.click('.bk-yards');
    ok(await text(p, '.wy-wind .card-title') === 'The wind on hole 11' && await p.locator('.wy .wd-p').count() === 8 && !(await p.locator(A('wy-dir')).count()), 'Yardages from a hole has that hole’s dial', await text(p, '.wy-wind .card-title'));
    ok(await text(p, '.wy-yards .card-title') === `10 mph ${words(slant, head)}`, 'and its wind over the table', await text(p, '.wy-yards .card-title'));
    await p.click(A('wy-who', { v: 'dad' }));
    const cols = (await p.locator('.wy-yards thead th').allTextContents()).map((t) => t.trim()), side = /left$/.test(words(slant, head)) ? 'right' : 'left';
    ok(cols.slice(-3).join() === 'Carry,Total,Push' && new RegExp(`pushed about \\d+ yds? ${side} too`).test(await text(p, '.wy-say')), 'at a slant: carry, total and push, and the sentence says both', [cols, await text(p, '.wy-say')]);
    // a row against the sums: across the hole and into it at once
    const says = await p.evaluate(() => [...document.querySelectorAll('.wy-yards tbody tr')].map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())));
    ok(says.length > 6 && says.every((r) => /−\d+/.test(r[1]) && /^\d+$/.test(r[3])), 'every club loses yards and is pushed', says);
    await picture(p, 'yardages');
    await p.click(A('wd-from', { v: cross }));
    ok(new RegExp(`10 mph across pushes your .+ sideways`).test(await text(p, '.wy-say')), 'straight across: the push alone', await text(p, '.wy-say'));
    await p.click(A('wd-calm'));
    ok(await text(p, '.wy-yards .card-title') === 'How far each club goes', 'calm: how far each goes', await text(p, '.wy-yards .card-title'));
    await p.click(A('wd-from', { v: slant }));
    await p.click(A('wy-close'));
    ok((await row(p)).startsWith(`10 mph ${words(slant, head)}`), 'the wind he set there is the hole’s', await row(p));
    // from the Rounds tab itself there's no hole to turn it to
    await p.locator(A('bk-home')).first().click();
    await p.locator(A('wy-open')).first().click();
    ok(await p.locator(A('wy-dir')).count() === 4 && !(await p.locator('.wd').count()), 'from the Rounds tab: into, behind and across, as before');
    await p.close();
  },

  async 'no map, and a map that comes late'(b) {
    const g = hole('crystal-springs', 11), p = await phone(b, hub(), g.at(g.start));
    await start(p, { course: '', name: 'Sunset Nine' });
    ok(await row(p) === '' && !/Plays/.test(await hint(p)) && /How far your drives go/.test(await text(p, '.bk-gps-off')), 'a course typed in: no hills, no wind, and GPS just measures', [await row(p), await hint(p)]);
    await p.close();
    let free;
    const hold = { what: /js\/courses\/crystal-springs(-elev)?\.js/, until: new Promise((r) => { free = r; }) };
    const q = await phone(b, hub(), g.at(g.start), { hold });
    await start(q, { course: g.id, n: 11 });
    ok(await row(q) === '' && /^Suggested|^Tap/.test(await hint(q)), 'while the map’s on its way: the plain hint', [await row(q), await hint(q)]);
    await q.click('[data-input="bk-ayds"]');
    await q.keyboard.press('ControlOrMeta+a');
    await q.keyboard.type('12');
    free();
    ok(await until(async () => /^No wind set/.test(await row(q)), 6000), 'then it’s in', await row(q));
    await q.keyboard.type('5');
    ok(await q.inputValue('[data-input="bk-ayds"]') === '125' && /^Plays \d+/.test(await hint(q)), 'and what he was typing is as he left it', [await q.inputValue('[data-input="bk-ayds"]'), await hint(q)]);
    await q.close();
    // no signal for the map, and then there is
    let signal;
    const back = { what: hold.what, until: new Promise((r) => { signal = r; }), first: true }, z = await phone(b, hub(), g.at(g.start), { hold: back });
    await start(z, { course: g.id, n: 11 });
    ok(await row(z) === '' && /^Suggested|^Tap/.test(await hint(z)), 'a map that won’t load: the page without it', [await row(z), await hint(z)]);
    signal();
    await z.waitForTimeout(150);
    await z.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await until(async () => /^No wind set/.test(await row(z)), 6000) && /^Plays \d+/.test(await hint(z)), 'back online, it comes by itself', [await row(z), await hint(z)]);
    await z.close();
  },

  async 'where he stood is never kept or sent'(b) {
    const h = hub(), g = hole('crystal-springs', 11), at = g.at(g.start), p = await phone(b, h, at, { key: true });
    await start(p, { course: g.id, n: g.n });
    await p.click(A('bk-gps'));
    await wind(p, 270, 10);
    const c = await gps(p, g.yds(g.start));
    await p.click(A('bk-gps-use'));
    await p.locator(A('bk-aclub')).nth(4).click();
    await p.click(A('bk-putts', { v: 2 }));
    await p.locator(A('bk-quit')).first().click();
    ok(await until(() => h.puts.length === 1, 6000), 'the round’s saved', [h.puts, p.says]);
    const r = (h.file('dad').stat_book_rounds || [])[0] || { cards: [] }, kept = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)));
    ok(r.cards.some((x) => x.app && x.app.yds === c.middle[0]), 'with the yards he used', r.cards.map((x) => x.app));
    const digits = [at.latitude, -at.longitude].map((v) => v.toFixed(4).slice(0, -1)), all = JSON.stringify(r) + kept + p.asked.join('\n');
    ok(!digits.some((d) => all.includes(d)) && !/"(wind|from|plays|mph|lat|lon|latitude|longitude)"/.test(JSON.stringify(r)), 'and nothing of where he was, the wind or what it played', [digits, JSON.stringify(r).slice(0, 300)]);
    await p.close();
  },

  async 'every size'(b) {
    for (const [w, id, n] of [[320, 'crystal-springs', 11], [390, 'sharp-park', 5], [1280, 'crystal-springs', 13]]) {
      const g = hole(id, n), p = await phone(b, hub(), g.at(g.start), { width: w });
      await start(p, { course: id, n });
      const look = async (name) => {
        await p.waitForTimeout(120);
        const r = await p.evaluate(audit, w);
        ok(r.scroll <= 1 && !r.off.length && !r.small.length && !r.taps.length && !r.contrast.length, `${name} at ${w} px: everything fits, is big enough to read and tap, and stands out`, r);
        await picture(p, `${name.replace(/\W+/g, '-')}-${w}`);
      };
      await look('no wind set');
      await p.click(A('bk-gps'));
      await gps(p, g.yds(g.start));
      await p.click(A('bk-wind'));
      await look('the dial');
      await p.click(A('wd-from', { v: 225 }));
      await p.click(A('wy-mph', { v: 25 }));
      await p.click('.wd-open summary');
      await look('the dial set');
      const box = await p.evaluate(() => { const o = document.querySelector('.wd').getBoundingClientRect(); return [...document.querySelectorAll('.wd-p')].map((x) => x.getBoundingClientRect()).every((r, i, all) => r.x >= o.x - 24 && r.right <= o.right + 24 && all.every((q, j) => j === i || Math.hypot(q.x - r.x, q.y - r.y) >= 48)); });
      ok(box, `the dial’s buttons don’t touch at ${w} px`);
      await p.click(A('bk-wind'));
      await look('set');
      await p.click('.bk-yards');
      await p.click(A('wy-who', { v: 'dad' }));
      await look('the yardages');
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
  // three phones at a time: enough to finish quickly without slowing each other into time-outs
  await Promise.all([1, 2, 3].map(async () => { for (let n; (n = queue.shift());) { const t0 = Date.now(), was = bad; try { await CHECKS[n](b); } catch (e) { ok(false, `${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } console.log(`${bad === was ? '✓' : '✗'} ${n} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } }));
  await b.close();
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
