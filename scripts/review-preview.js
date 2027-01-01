#!/usr/bin/env node
// Draws each frame of a swing review as the page would (js/review.js), to check the markup lands in the right place, and as
// pictures to send to whoever asked. The review and its frames stay in a folder outside the repo, which is public: DIR/review.json
// (README, "Data format", swing_reviews) and DIR/media/1-address.jpg and so on, from scripts/swing-frames.py extract --out DIR/media.
// Needs Playwright (preinstalled in Claude's cloud sessions).
// Usage: node scripts/review-preview.js DIR/review.json [out dir: DIR/drawn unless said]
'use strict';
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { hub, ours } = require('./hub.js');
const REVIEW = require('../js/review.js');

const file = process.argv[2];
if (!file) { console.log('Usage: node scripts/review-preview.js DIR/review.json [out dir]'); process.exit(1); }
const dir = path.dirname(path.resolve(file)), outDir = process.argv[3] || path.join(dir, 'drawn'), review = JSON.parse(fs.readFileSync(file, 'utf8'));
const ROOT = path.join(__dirname, '..');
const PORT = +process.env.PORT || 8900 + Math.floor(Math.random() * 90);

(async () => {
  const wrong = REVIEW.validate(review, { fileExists: (src) => fs.existsSync(path.join(dir, src)) });
  wrong.warnings.forEach((w) => console.log(`⚠ ${w}`));
  if (wrong.errors.length) throw new Error(wrong.errors.map((e) => `✗ ${e}`).join('\n'));
  const { chromium } = require('playwright');
  fs.mkdirSync(outDir, { recursive: true });
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  try {
    // on a made-up golfer's page, with the frames from the review's own folder
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' }), h = hub();
    await h.change('gus', (f) => { f.swing_reviews = [review]; });
    await ours(ctx, h);
    await ctx.route(new RegExp(`localhost:${PORT}/media/`), (r) => r.fulfill({ body: fs.readFileSync(path.join(dir, decodeURIComponent(new URL(r.request().url()).pathname))), contentType: 'image/jpeg' }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/?player=gus`);
    await page.waitForTimeout(1200);
    await page.addStyleTag({ content: 'nav.tabs{display:none!important}' });
    await page.evaluate(() => document.querySelector('[data-tab="tips"]').click());
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('[data-action="practice-view"][data-view="swing"]').click());
    await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelectorAll('#view-tips .fold:not([open])>summary').forEach((s) => s.click())); // (only the newest review is open to start with)
    await page.waitForTimeout(200);
    const sel = `.rv-viewer[data-review="${review.id}"]`;
    if (!(await page.$(sel))) throw new Error('the page doesn’t show the review');
    const n = await page.$$eval(`${sel} .rv-thumb`, (t) => t.length);
    for (let i = 0; i < n; i++) {
      await page.evaluate(([s, k]) => document.querySelector(`${s} .rv-thumb[data-i="${k}"]`).click(), [sel, i]);
      await page.waitForTimeout(250);
      const to = path.join(outDir, `${review.id}-${i + 1}.png`);
      await (await page.$(`${sel}`)).screenshot({ path: to });
      console.log('wrote', to);
    }
    if (errors.length) console.log('page errors:', errors.join(' / '));
  } finally {
    await browser.close();
    srv.kill();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
