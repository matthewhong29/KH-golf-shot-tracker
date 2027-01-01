#!/usr/bin/env node
// Tries accounts (README, "Accounts") on the site's real Firebase project. By itself it tries the lock: whether signing in is switched
// on, the newest rules (firestore.rules) are published, and somebody with an email and a password but no code can see and save nothing.
// It makes one throwaway sign-in for that, and deletes it. Given two codes that whoever runs the site has made (Account, Let somebody
// in), it tries everything else too: it makes two throwaway accounts with js/account.js, as the page does, saves and reads with them,
// has one try to get at the other's, has them share a page and play a game together, and deletes all of it. No email's sent, and
// nobody else's account is touched. For when someone says that signing in, saving, sharing or playing together isn't working, or new
// rules have been published; every other check uses a pretend Firebase and never gets this far.
// Usage: node scripts/account-real.js [CODE CODE]        (behind a proxy: NODE_USE_ENV_PROXY=1 node scripts/account-real.js)
'use strict';
const crypto = require('crypto');
const ACC = require('../js/account.js'), GROUP = require('../js/group.js'), CONFIG = ACC.CONFIG;
const odd = () => crypto.randomBytes(9).toString('hex'), password = odd(), codes = process.argv.slice(2);
let good = 0, bad = 0;
const ok = (cond, msg, more) => { if (cond) good++; else bad++; console.log(`${cond ? '✓' : '✗'} ${msg}${cond || more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 400)}`}`); return cond; };
const says = (p) => p.then(() => 'it worked', (e) => e.code || e.message);

// A phone, with what it's kept. edit(q, u): changes what it asks, on the way out.
function phone(kept = null, edit = null) {
  const me = { kept };
  // (the confirming email's answered here, so none is sent to an address that isn't there)
  const ask = (u, q) => (/:sendOobCode/.test(u) ? Promise.resolve(new Response('{}')) : fetch(u, edit ? edit(q, u) : q));
  me.acc = ACC.make({ config: CONFIG, fetch: ask, keep: { get: () => me.kept, set: (v) => { me.kept = v; } } });
  return me;
}
// The database and the sign-ins, asked without the engine.
const AT = `projects/${CONFIG.projectId}/databases/(default)/documents`, FIRE = 'https://firestore.googleapis.com/v1/' + AT, JSON_HEAD = { 'content-type': 'application/json' };
const auth = async (what, body) => (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${what}?key=${CONFIG.apiKey}`, { method: 'POST', headers: JSON_HEAD, body: JSON.stringify(body) })).json();
const pass = async (p) => (await auth('signInWithPassword', { email: p.kept.email, password, returnSecureToken: true })).idToken;
const get = (id, path) => fetch(`${FIRE}/${path}`, { headers: { authorization: 'Bearer ' + id } }).then((x) => x.status);
const put = (id, path, o) => fetch(`${FIRE}:commit`, { method: 'POST', headers: { ...JSON_HEAD, authorization: 'Bearer ' + id }, body: JSON.stringify({ writes: [{ update: { name: `${AT}/${path}`, fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) } }] }) }).then((x) => x.status);
const email = () => `site-test-${odd()}@example.com`;
const OLD_RULES = 'the rules that are published are the ones from before codes, so anybody who knows how can still make an account. Paste firestore.rules in again (README, "Switching it on")';

// Somebody with no code: in by Google's own address, which is open to anybody, and no further.
async function locked() {
  const tried = await says(phone().acc.create({ name: 'Test None', email: email(), password, weekly: false, code: 'ABCD-EFGH' }));
  const rules = ok(tried === 'WRONG_CODE', tried === 'USED_CODE' ? OLD_RULES : 'the newest rules are published, and a code that isn’t one is turned away', tried === 'USED_CODE' ? undefined : tried);
  const at = email(), made = await auth('signUp', { email: at, password, returnSecureToken: true });
  if (!ok(!!made.idToken, 'signing in with an email and a password is switched on', made.error && made.error.message)) return false;
  try {
    const id = made.idToken, uid = made.localId, now = new Date().toISOString(), me = { v: 1, name: 'Test None', email: at, sure: false, weekly: false, family: null, made: now };
    if (rules) {
      const saves = [await put(id, 'people/' + uid, me), await put(id, 'people/' + uid, { ...me, code: 'ABCDEFGH' }), await put(id, 'people/' + uid, { ...me, family: 'matthew' }), await put(id, `people/${uid}/file/0`, { n: 1, stamp: 'x', text: '{}' })];
      ok(saves.every((x) => x === 403), 'an email and a password with no code: no page of their own, by any way in', saves);
      const more = [await put(id, 'codes/ABCDEFGH', { v: 1, kind: 'join', by: uid, from: 'x', can: '', made: now, until: Date.now() + 864e5, used: '', who: '', at: '' }), await put(id, 'site/owner', { uid, made: now }), await put(id, 'groups/abcdefghijklmnopqrstuvwx', { v: 1, by: uid, from: 'x', made: now, out: '' })];
      ok(more.every((x) => x === 403), 'and they can’t make a code, say that they run the site, or start a group', more);
      const looks = [await get(id, 'people'), await get(id, 'codes'), await get(id, 'groups'), await get(id, 'people/somebody'), await get(id, 'people/somebody/file/0'), await get(id, 'people/somebody/viewers')];
      ok(looks.every((x) => x === 403), 'nor see who has an account, or anything of theirs', looks);
      const owner = await get(id, 'site/owner');
      ok(owner === 200, 'somebody runs the site, so there’s somebody who can let people in', owner === 404 ? 'nobody yet: whoever does has to open their Account page once, signed in' : owner);
    }
  } finally { await auth('delete', { idToken: made.idToken }); }
  const left = await auth('signInWithPassword', { email: at, password, returnSecureToken: true });
  ok(!left.idToken, 'the test sign-in’s deleted', left.error);
  return rules;
}

// Two people with a code each.
async function everything() {
  const made = [];
  let group = null;
  const join = async (name, code) => { const p = phone(); await p.acc.create({ name, email: email(), password, weekly: false, code }); made.push(p); return p; };
  try {
    const one = await join('Test One', codes[0]);
    ok(!one.kept.shut && !one.kept.due, 'an account can be made with a code', one.kept.shut);
    const used = await says(phone().acc.create({ name: 'Test Three', email: email(), password, weekly: false, code: codes[0] }));
    ok(used === 'USED_CODE', 'and the code works once', used);
    const text = JSON.stringify({ player: { name: 'Test One' }, sessions: [], personal_goals: [{ id: 'goal-1', text: 'A test', source: 'me', added: '2026-12-28', done: false }] });
    const saved = await says(one.acc.putFile(text, null));
    ok(saved === 'it worked', 'a goal saves', saved);
    const again = phone(); await again.acc.signIn(one.kept.email, password);
    const back = await again.acc.getFile();
    ok(back.text === text, 'and another phone that signs in has it', back);
    const old = await says(again.acc.putFile(text + ' ', null));
    ok(old === 'CONFLICT', 'a save made from an older copy is turned away', old);

    const two = await join('Test Two', codes[1]);
    const uid = (p) => 'people/' + p.kept.uid;
    const spy = phone({ ...two.kept, n: 1 }, (q) => ({ ...q, body: String(q.body).split(uid(two)).join(uid(one)) })).acc;
    const tries = [await says(spy.getFile()), await says(spy.look()), await says(spy.putFile('mine now', null)), await says(spy.change({ name: 'Not One' }))];
    ok(tries.every((x) => x === 'PERMISSION_DENIED'), 'one person can’t read, look at, write over or rename another', tries);
    const field = (k, v) => says(phone(one.kept, (q, u) => { if (!/:commit/.test(u)) return q; const b = JSON.parse(q.body), w = b.writes[0]; w.update.fields[k] = v; if (w.updateMask && !w.updateMask.fieldPaths.includes(k)) w.updateMask.fieldPaths.push(k); return { ...q, body: JSON.stringify(b) }; }).acc.change({ name: 'Test One' }));
    const turned = [await field('admin', { booleanValue: true }), await field('sure', { booleanValue: true }), await field('email', { stringValue: 'someone@example.com' }), await field('family', { stringValue: 'matthew' })];
    ok(turned.every((x) => x === 'PERMISSION_DENIED'), 'nor say his email’s confirmed when it isn’t, or somebody else’s, or anything there’s no place for', turned);
    const his = await pass(two), list = [await get(his, 'people'), await get(his, 'codes')], lets = await says(two.acc.makeCode('join'));
    ok(list.every((x) => x === 403) && lets === 'PERMISSION_DENIED', 'nobody can list who has an account, or let anybody in but whoever runs the site', [list, lets]);

    // A page shared (README, "Codes"): to look at, then to change, then stopped
    const look = await one.acc.makeCode('share', 'look'), sees = await two.acc.openPage(look.code), theirs = await two.acc.getFile(one.kept.uid), write = await says(two.acc.putFile(text + '  ', theirs.sha, one.kept.uid));
    ok(sees.can === 'look' && theirs.text === text && write === 'NOT_SHARED', 'a page shared to look at can be looked at, and not changed', [sees, write]);
    await two.acc.closePage(one.kept.uid);
    const change = await one.acc.makeCode('share', 'change'); await two.acc.openPage(change.code);
    const wrote = await says(two.acc.putFile(text + '  ', theirs.sha, one.kept.uid)), who = await one.acc.viewers();
    ok(wrote === 'it worked' && (await one.acc.getFile()).text === text + '  ' && who.length === 1 && who[0].can === 'change', 'one shared to change can be changed, and whose it is can see who by', [wrote, who]);
    await one.acc.stopViewer(two.kept.uid);
    const after = [await says(two.acc.getFile(one.kept.uid)), (await two.acc.pages()).length];
    ok(after[0] === 'NOT_SHARED' && after[1] === 0, 'and stopped, it can’t be seen', after);

    // Playing with other people (README, "Playing with other people")
    const copy = (name) => { const t = GROUP.copyOf({ clubs: { '7i': '7 Iron' }, hand: 'R', equipment: null, chart: null, index: null, sessions: [] }); return { name, stamp: GROUP.stampOf(t), text: t }; };
    const link = await says(one.acc.makeGroup(copy('Test One')).then((id) => { group = id; }));
    ok(link === 'it worked', 'people can make a link to play together', link);
    if (group) {
      const uids = [one.kept.uid, two.kept.uid], out = [await get(his, `groups/${group}/people`), await get(his, `groups/${group}/games`), await get(his, `groups/${group}/people/${uids[0]}`)];
      ok(out.every((x) => x === 403), 'nobody outside it sees who’s in it, their shots or their games', out);
      const from = await two.acc.seeGroup(group), joined = await says(two.acc.joinGroup(group, copy('Test Two'))), both = await one.acc.friends(), clubs = await two.acc.copies([uids[0]]);
      ok(from && from.from === 'Test One' && joined === 'it worked' && both.length === 2 && (clubs[uids[0]] || {}).text === copy('Test One').text, 'whoever has the link can join, and they see each other’s clubs and shots', [from, joined, both, clubs]);
      const game = await one.acc.startGame(GROUP.startOf({ course: 'harding-park', tee: 'white', label: 'Hole 3', game: 'stroke', holes: [3], seed: 1, easy: false, players: uids.map((u, i) => ({ uid: u, id: 'u-' + u, name: ['Test One', 'Test Two'][i], strokes: 0 })) }), []);
      const card = JSON.stringify({ t: 1, on: 3, h: [{ n: 3, s: 4, d: 1 }] }), plays = await says(two.acc.play(game, { c1: card })), cheat = await says(two.acc.play(game, { c0: card })), ends = await says(two.acc.play(game, { over: true })), got = await one.acc.game(game), games = (await two.acc.games(6)).map((x) => x.id);
      ok(plays === 'it worked' && got.c1 === card && games.join() === game, 'a game goes between two phones', [plays, got, games]);
      ok(cheat === 'PERMISSION_DENIED' && ends === 'PERMISSION_DENIED' && got.c0 === '' && got.over === false, 'and nobody writes another’s card, or ends a game he didn’t start', [cheat, ends]);
      await one.acc.give(uids[1], GROUP.shotsText([{ date: '2026-12-28', r: { time: '13:00', club: '7i', carry_yds: 140 } }]));
      const peek = await get(await pass(one), `groups/${group}/people/${uids[1]}/shots`), shots = await two.acc.given();
      await two.acc.taken(shots.map((x) => x.id));
      ok(shots.length === 1 && GROUP.readShots(shots[0].text)[0].r.carry_yds === 140 && peek === 403 && !(await two.acc.given()).length, 'shots he hit on somebody else’s phone get to him, and to nobody else', [shots, peek]);
      const taken = await says(one.acc.takeOut(uids[1], '')), rejoined = await says(two.acc.joinGroup(group, copy('Test Two')));
      ok(taken === 'it worked' && rejoined === 'PERMISSION_DENIED' && (await get(his, `groups/${group}/people`)) === 403, 'and somebody taken out stays out', [taken, rejoined]);
    }
  } catch (e) { ok(false, 'it got to the end', { code: e.code, message: e.message, status: e.status }); }
  const key = group ? await pass(made[0]) : '';   // (it's good for an hour, whether the account's there or not)
  for (const p of made.reverse()) {
    const at = p.kept.email, gone = await says(p.acc.remove(password)), then = await says(phone().acc.signIn(at, password));
    ok(gone === 'it worked' && /^(INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND)$/.test(then), 'the test account’s deleted', [at, gone, then]);
  }
  if (group) { const left = await get(key, 'groups/' + group); ok(left === 403 || left === 404, 'and nothing’s left of the group or its game', left); }
}

(async () => {
  try {
    const open = await locked();
    if (codes.length >= 2 && open) await everything();
    else if (open) console.log('\nThat’s the lock. To try the rest too, give it two codes from Account, Let somebody in: node scripts/account-real.js CODE CODE');
  } catch (e) { ok(false, 'it got to the end', { code: e.code, message: e.message, status: e.status }); }
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})();
