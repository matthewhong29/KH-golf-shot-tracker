#!/usr/bin/env node
// The weekly email (README, "The weekly email"): how last week went, Monday to Sunday, to everyone who's asked for it on
// the site and confirmed that the address is theirs. .github/workflows/weekly.yml runs it on Monday evenings:
//
//   node scripts/weekly-email.js --send
//       with the job's settings (WHO, and the secrets FIREBASE_KEY, GMAIL_ADDRESS and GMAIL_APP_PASSWORD) in its environment.
//   node scripts/weekly-email.js --look DIR [--player dad] [--monday 2026-11-30]
//       sends nothing: it writes one of the family's weeks to DIR, to look at (everyone's latest with golf in it, to start with).
//
// This repository is public, and so is everything the job prints. So it prints only the sentences in SAYS and DONE: no names, no
// addresses, no numbers of anybody's, not even how many went out.
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');
const WEEK = require('../js/week.js');
const ACCOUNT = require('../js/account.js');
const LETTER = require('./weekly/letter.js');
const POST = require('./weekly/post.js');
const PEOPLE = require('./weekly/people.js');

const ROOT = path.join(__dirname, '..');
const NEEDS = ['FIREBASE_KEY', 'GMAIL_ADDRESS', 'GMAIL_APP_PASSWORD'];
const FROM = 'The H Golf Shot Tracker';
const EVERYONE = 'Everyone who asked for it';     // what weekly.yml calls it (the other choice is a test, to Matthew alone)
const GONE = 'This week’s emails have gone';      // the step of weekly.yml that only runs once they have
const MOST = 100;                                 // more than this at once isn't what a Gmail address is for

const DONE = {
  everyone: 'Everyone who asked for it and played golf last week has their email.',
  before: 'This week’s emails had already gone, so there was nothing to do.',
  test: 'The test is on its way to your Gmail. Nobody else gets it.',
  unset: 'The weekly email isn’t set up yet, so nothing was sent.'
};
const SAYS = {
  MISSING: 'It isn’t set up yet. This repository’s settings still need these secrets:',
  KEY_JSON: 'FIREBASE_KEY isn’t a Google key. Paste in the whole of the file Google gave you, from the first { to the last }.',
  KEY_PROJECT: 'FIREBASE_KEY is for another project. It has to be made in ' + ACCOUNT.CONFIG.projectId + '.',
  KEY: 'Google wouldn’t take FIREBASE_KEY. Make a new key and paste it in its place.',
  KEY_ROLE: 'The key can’t read the database. Its service account needs the role Cloud Datastore Viewer.',
  FULL: 'The database has used up what it can do in a day for free. The next run will try again.',
  NO_GOOGLE: 'Google’s database couldn’t be reached. The next run will try again.',
  NO_GITHUB: 'GitHub couldn’t say whether this week’s emails had already gone, so none were sent. The next run will try again.',
  ADDRESS_OURS: 'GMAIL_ADDRESS isn’t an email address.',
  SIGN_IN: 'Gmail wouldn’t take GMAIL_ADDRESS and GMAIL_APP_PASSWORD. Make a new app password (a new Google password cancels the old ones) and paste it in.',
  NO_GMAIL: 'Gmail couldn’t be reached.',
  BUSY: 'Gmail said to try again later.',
  ADDRESS: 'Gmail wouldn’t take one of the addresses.',
  REFUSED: 'Gmail wouldn’t send one of the emails.',
  MAYBE: 'The line to Gmail dropped just as an email was going, so it may not have arrived.',
  TOO_MANY: 'More people have asked for it than a Gmail address should send to at once. Only some got theirs.',
  OTHER: 'Something went wrong while it was working out an email.'
};
const fault = (code) => Object.assign(new Error(code), { code });
const codeOf = (e) => (e && SAYS[e.code] ? e.code : 'OTHER');
const said = (e) => SAYS[codeOf(e)] + (e && e.said ? ` (It said ${Number(e.said)}.)` : '');

// ----- The days, by California's clock -----
const dayThere = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
// When a day starts there: 7 or 8 hours after it does in Greenwich, by the time of year.
function startThere(iso) { const at = Date.parse(iso + 'T07:00:00Z'); return new Date(dayThere(at) === iso ? at : at + 36e5).toISOString(); }
// The last whole week, by its Monday.
const lastWeek = (today) => WEEK.mondayOf(new Date(Date.parse(WEEK.mondayOf(today)) - 7 * 864e5).toISOString().slice(0, 10));

// ----- The family, whose data are files here -----
function family(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'data', 'players.json'), 'utf8')).players
    .map((p) => { const file = JSON.parse(fs.readFileSync(path.join(root, p.file), 'utf8')); return { id: p.id, name: p.name, file, sessions: file.sessions, tests: file.short_game_tests || [] }; });
}
const forOne = (F, id, file) => { const p = F.find((x) => x.id === id); return p ? { id, file: p.file, family: F } : { id: null, file, family: null }; };

// Whether this week's have gone already: an earlier run since Monday got as far as the step called GONE.
async function gone(o, since) {
  const at = `https://api.github.com/repos/${o.env.GITHUB_REPOSITORY}/actions/`, headers = { Authorization: 'Bearer ' + o.env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'weekly-email' };
  const get = async (what) => { const r = await o.fetch(at + what, { headers }); if (!r.ok) throw fault('NO_GITHUB'); return r.json(); };
  try {
    const runs = (await get('workflows/weekly.yml/runs?per_page=50&created=' + encodeURIComponent('>=' + since))).workflow_runs;
    for (const r of runs) {
      if (Date.parse(r.created_at) < Date.parse(since)) continue;
      const jobs = (await get(`runs/${Number(r.id)}/jobs?filter=all&per_page=50`)).jobs;
      if (jobs.some((j) => (j.steps || []).some((s) => s.name === GONE && s.conclusion === 'success'))) return true;
    }
    return false;
  } catch (e) { throw fault('NO_GITHUB'); }
}

// ----- To everyone -----
// → { went (some did, or there was nobody for one to go to), not: [what stopped the others] }
async function everyone(o, F, people, mail, today) {
  const monday = lastWeek(today), asked = (await people.people()).filter((p) => p.sure && POST.okAddress(p.email)), not = [];
  let went = 0;
  for (const p of asked.slice(0, MOST)) {
    try {
      const ours = F.some((x) => x.id === p.family), letter = LETTER.letter(forOne(F, ours ? p.family : null, ours ? null : await people.file(p.uid)), monday, today, { stop: p.uid.slice(0, 8) });
      if (!letter) continue;   // (no golf that week)
      await mail.send(p.email, compose(o, p.email, letter, p.uid.slice(0, 8)));
      went++;
    } catch (e) {
      not.push(e);
      if (e.code === 'MAYBE') went++;
      if (e.code === 'SIGN_IN') break;   // (it'd be the same for them all)
    }
  }
  if (asked.length > MOST) not.push(fault('TOO_MANY'));
  return { went: went > 0 || !not.length, not };
}
function compose(o, to, letter, stop) {
  return POST.compose({ from: { name: FROM, at: o.env.GMAIL_ADDRESS.trim() }, to, subject: letter.subject, html: letter.html, text: letter.text, stop: LETTER.stopAt({ stop }), now: o.now });
}

// ----- A test, to Matthew alone -----
// The family's latest week with golf in it (the one with more balls, when two have the same), with a note over it. Who's asked
// for the emails is in the note, where only he sees it.
async function test(o, F, people, mail, today) {
  const asked = await people.people(), balls = (p, monday) => p.sessions.filter((s) => WEEK.mondayOf(s.date) === monday).reduce((n, s) => n + C.sessionShots(s).length, 0);
  const latest = F.map((p) => ({ p, monday: LETTER.lastWeek(p.file, today) })).filter((x) => x.monday).sort((a, b) => (a.monday === b.monday ? balls(b.p, b.monday) - balls(a.p, a.monday) : a.monday < b.monday ? 1 : -1))[0];
  const who = asked.map((p) => p.name + (p.sure ? '' : ' (hasn’t confirmed the address yet)'));
  const note = `This is a test, and it only came to you. It’s ${latest.p.name}’s week, the family’s latest with golf in it.\n${who.length ? 'Asked for it so far: ' + who.slice(0, 30).join(', ') + (who.length > 30 ? ' and more' : '') + '.' : 'Nobody has asked for it yet. It’s a box to tick, on Account.'}`;
  const letter = LETTER.letter(forOne(F, latest.p.id), latest.monday, today, { stop: 'test', note }), to = o.env.GMAIL_ADDRESS.trim();
  await mail.send(to, compose(o, to, Object.assign({}, letter, { subject: 'Test: ' + letter.subject }), 'test'));
}

// The job. o: { env, fetch, now, root, say (prints a line), and for the tests mail (o for post.js's mailer) and waits }.
// → what it ends with: 0, or 1 when something needs looking at (GitHub then shows the run as failed).
async function run(o) {
  const env = o.env, tell = (line, bad) => {
    o.say((bad ? '::error::' : '') + line);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, line + '\n\n');
    return bad ? 1 : 0;
  };
  const byItself = env.GITHUB_EVENT_NAME === 'schedule', all = byItself || env.WHO === EVERYONE, missing = NEEDS.filter((k) => !String(env[k] || '').trim());
  let mail = null;
  try {
    if (missing.length) return byItself ? tell(DONE.unset) : tell(`${SAYS.MISSING} ${missing.join(', ')}.`, true);
    if (!POST.okAddress(env.GMAIL_ADDRESS.trim())) throw fault('ADDRESS_OURS');
    const today = dayThere(o.now), F = family(o.root);
    const people = PEOPLE.reader({ key: env.FIREBASE_KEY, project: ACCOUNT.CONFIG.projectId, fetch: o.fetch, now: o.now, waits: o.waits });
    // (Google shows an app password in fours, with spaces)
    mail = POST.mailer(Object.assign({ user: env.GMAIL_ADDRESS.trim(), pass: env.GMAIL_APP_PASSWORD.replace(/\s+/g, ''), waits: o.waits }, o.mail));
    if (!all) { await test(o, F, people, mail, today); return tell(DONE.test); }
    if (await gone(o, startThere(WEEK.mondayOf(today)))) return tell(DONE.before);
    const r = await everyone(o, F, people, mail, today);
    if (r.went && env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, 'gone=yes\n');
    if (!r.not.length) return tell(DONE.everyone);
    return Array.from(new Set(r.not.map(said))).map((line) => tell(line, true))[0];
  } catch (e) {
    return tell(said(e), true);
  } finally {
    if (mail) mail.done();
  }
}

// ----- To look at, without sending -----
function look(dir, player, monday, now) {
  const today = dayThere(now), F = family(ROOT);
  fs.mkdirSync(dir, { recursive: true });
  F.filter((p) => !player || p.id === player).forEach((p) => {
    const week = monday ? WEEK.mondayOf(monday) : LETTER.lastWeek(p.file, today), letter = week && LETTER.letter(forOne(F, p.id), week, today, { stop: 'test' });
    if (!letter) { console.log(`${p.name}: no golf in that week.`); return; }
    const at = path.join(dir, `${p.id}-${week}`);
    fs.writeFileSync(at + '.html', letter.html); fs.writeFileSync(at + '.txt', letter.text);
    console.log(`${p.name}: ${letter.subject} → ${at}.html and .txt`);
  });
}

if (require.main === module) {
  const args = process.argv.slice(2), after = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1] || null; };
  if (after('--look')) look(after('--look'), after('--player'), after('--monday'), Date.now());
  else if (args.indexOf('--send') >= 0) {
    // (anything unforeseen: only that it happened, because what went wrong can have somebody's data in it)
    const lost = () => { console.log('::error::' + SAYS.OTHER); process.exit(1); };
    process.on('uncaughtException', lost); process.on('unhandledRejection', lost);
    run({ env: process.env, fetch, now: Date.now(), root: ROOT, say: (line) => console.log(line) }).then((n) => { process.exitCode = n; });
  } else { console.log('node scripts/weekly-email.js --look DIR [--player dad] [--monday 2026-11-30], or --send (.github/workflows/weekly.yml does)'); process.exitCode = 1; }
}

module.exports = { run, lastWeek, dayThere, startThere, NEEDS, EVERYONE, GONE, DONE, SAYS };
