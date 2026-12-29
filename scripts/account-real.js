#!/usr/bin/env node
// Tries accounts (README, "Accounts") on the site's real Firebase project: whether signing in is switched on, the
// database is there and its rules (firestore.rules) are published, the newest ones too, which let people play together.
// It makes two throwaway accounts with js/account.js, as the page does, saves and reads with them, has one try to get at
// the other's, has them play a game together, and deletes all of it. No email's sent, and nobody else's account is
// touched. For when someone says that signing in, saving or playing together isn't working, or new rules have been
// published; every other check uses a pretend Firebase and never gets this far.
// Usage: node scripts/account-real.js        (behind a proxy: NODE_USE_ENV_PROXY=1 node scripts/account-real.js)
'use strict';
const crypto = require('crypto');
const ACC = require('../js/account.js'), GROUP = require('../js/group.js'), CONFIG = ACC.CONFIG;
if (!CONFIG) { console.log('Accounts are switched off: CONFIG in js/account.js is null.'); process.exit(1); }
const odd = () => crypto.randomBytes(9).toString('hex'), password = odd();
let good = 0, bad = 0;
const ok = (cond, msg, more) => { if (cond) good++; else bad++; console.log(`${cond ? '✓' : '✗'} ${msg}${cond || more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 400)}`}`); };
const says = (p) => p.then(() => 'it worked', (e) => e.code || e.message);

// A phone, with what it's kept. edit(q, u): changes what it asks, on the way out.
function phone(kept = null, edit = null) {
  const me = { kept };
  // (the confirming email's answered here, so none is sent to an address that isn't there)
  const ask = (u, q) => (/:sendOobCode/.test(u) ? Promise.resolve(new Response('{}')) : fetch(u, edit ? edit(q, u) : q));
  me.acc = ACC.make({ config: CONFIG, fetch: ask, keep: { get: () => me.kept, set: (v) => { me.kept = v; } } });
  return me;
}
// The database, asked without the engine, with this person's pass.
const FIRE = `https://firestore.googleapis.com/v1/projects/${CONFIG.projectId}/databases/(default)/documents`;
const pass = async (p) => (await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${CONFIG.apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: p.kept.email, password, returnSecureToken: true }) })).json()).idToken;
const get = (id, path) => fetch(`${FIRE}/${path}`, { headers: { authorization: 'Bearer ' + id } }).then((x) => x.status);
async function join(name) { const p = phone(); await p.acc.create({ name, email: `site-test-${odd()}@example.com`, password, weekly: false }); return p; }

(async () => {
  const made = [];
  let group = null;
  try {
    const one = await join('Test One'); made.push(one);
    ok(true, 'an account can be made');
    ok(!one.kept.due, 'and its record saves, so the rules are published', one.kept.due);
    const text = JSON.stringify({ player: { name: 'Test One' }, sessions: [], personal_goals: [{ id: 'goal-1', text: 'A test', source: 'me', added: '2026-12-28', done: false }] });
    const saved = await says(one.acc.putFile(text, null));
    ok(saved === 'it worked', 'a goal saves', saved);
    const again = phone(); await again.acc.signIn(one.kept.email, password);
    const back = await again.acc.getFile();
    ok(back.text === text, 'and another phone that signs in has it', back);
    const old = await says(again.acc.putFile(text + ' ', null));
    ok(old === 'CONFLICT', 'a save made from an older copy is turned away', old);

    const two = await join('Test Two'); made.push(two);
    const uid = (p) => 'people/' + p.kept.uid;
    const spy = phone({ ...two.kept, n: 1 }, (q) => ({ ...q, body: String(q.body).split(uid(two)).join(uid(one)) })).acc;
    const tries = [await says(spy.getFile()), await says(spy.look()), await says(spy.putFile('mine now', null)), await says(spy.change({ name: 'Not One' }))];
    ok(tries.every((x) => x === 'PERMISSION_DENIED'), 'one person can’t read, look at, write over or rename another', tries);
    const field = (k, v) => says(phone(one.kept, (q, u) => { if (!/:commit/.test(u)) return q; const b = JSON.parse(q.body), w = b.writes[0]; w.update.fields[k] = v; if (w.updateMask && !w.updateMask.fieldPaths.includes(k)) w.updateMask.fieldPaths.push(k); return { ...q, body: JSON.stringify(b) }; }).acc.change({ name: 'Test One' }));
    const turned = [await field('admin', { booleanValue: true }), await field('sure', { booleanValue: true }), await field('email', { stringValue: 'someone@example.com' })];
    ok(turned.every((x) => x === 'PERMISSION_DENIED'), 'nor say his email’s confirmed when it isn’t, or somebody else’s, or anything there’s no place for', turned);
    const his = await pass(two), list = await get(his, 'people');
    ok(list === 403, 'and nobody can list who has an account', list);

    // Playing with other people (README, "Playing with other people"): newer rules than the accounts', so they may not be in yet
    const copy = (name) => { const text = GROUP.copyOf({ clubs: { '7i': '7 Iron' }, hand: 'R', equipment: null, chart: null, index: null, sessions: [] }); return { name, family: null, stamp: GROUP.stampOf(text), text }; };
    const link = await says(one.acc.makeGroup(copy('Test One')).then((id) => { group = id; }));
    ok(link === 'it worked', link === 'PERMISSION_DENIED' ? 'people can’t play together yet: the rules that are published are the ones from before. Paste firestore.rules in again (README, "Switching it on")' : 'people can make a link to play together', link);
    if (group) {
      const uids = [one.kept.uid, two.kept.uid], out = [await get(his, `groups/${group}/people`), await get(his, `groups/${group}/games`), await get(his, `groups/${group}/people/${uids[0]}`)];
      ok(out.every((x) => x === 403), 'nobody outside it sees who’s in it, their shots or their games', out);
      const from = await two.acc.seeGroup(group), joined = await says(two.acc.joinGroup(group, copy('Test Two'))), both = await one.acc.friends(), clubs = await two.acc.copies([uids[0]]);
      ok(from && from.from === 'Test One' && joined === 'it worked' && both.length === 2 && (clubs[uids[0]] || {}).text === copy('Test One').text, 'whoever has the link can join, and they see each other’s clubs and shots', [from, joined, both, clubs]);
      const game = await one.acc.startGame(GROUP.startOf({ course: 'harding-park', tee: 'white', label: 'Hole 3', game: 'stroke', holes: [3], seed: 1, easy: false, players: uids.map((uid, i) => ({ uid, id: 'u-' + uid, name: ['Test One', 'Test Two'][i], strokes: 0 })) }), []);
      const card = JSON.stringify({ t: 1, on: 3, h: [{ n: 3, s: 4, d: 1 }] }), plays = await says(two.acc.play(game, { c1: card })), cheat = await says(two.acc.play(game, { c0: card })), ends = await says(two.acc.play(game, { over: true })), got = await one.acc.game(game), games = (await two.acc.games(6)).map((x) => x.id);
      ok(plays === 'it worked' && got.c1 === card && games.join() === game, 'a game goes between two phones', [plays, got, games]);
      ok(cheat === 'PERMISSION_DENIED' && ends === 'PERMISSION_DENIED' && got.c0 === '' && got.over === false, 'and nobody writes another’s card, or ends a game he didn’t start', [cheat, ends]);
      await one.acc.give(uids[1], GROUP.shotsText([{ date: '2026-12-28', r: { time: '13:00', club: '7i', carry_yds: 140 } }]));
      const peek = await get(await pass(one), `groups/${group}/people/${uids[1]}/shots`), shots = await two.acc.given();
      await two.acc.taken(shots.map((x) => x.id));
      ok(shots.length === 1 && GROUP.readShots(shots[0].text)[0].r.carry_yds === 140 && peek === 403 && !(await two.acc.given()).length, 'shots he hit on somebody else’s phone get to him, and to nobody else', [shots, peek]);
      const taken = await says(one.acc.takeOut(uids[1], '')), back = await says(two.acc.joinGroup(group, copy('Test Two')));
      ok(taken === 'it worked' && back === 'PERMISSION_DENIED' && (await get(his, `groups/${group}/people`)) === 403, 'and somebody taken out stays out', [taken, back]);
    }
  } catch (e) { ok(false, 'it got to the end', { code: e.code, message: e.message, status: e.status }); }
  const key = group ? await pass(made[0]) : '';   // (it's good for an hour, whether the account's there or not)
  for (const p of made.reverse()) {
    const email = p.kept.email, gone = await says(p.acc.remove(password)), after = await says(phone().acc.signIn(email, password));
    ok(gone === 'it worked' && after === 'INVALID_LOGIN_CREDENTIALS', 'the test account’s deleted', [email, gone, after]);
  }
  if (group) { const left = await get(key, 'groups/' + group); ok(left === 404, 'and nothing’s left of the group or its game', left); }
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})();
