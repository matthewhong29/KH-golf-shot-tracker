#!/usr/bin/env node
// Tries accounts (README, "Accounts") on the site's real Firebase project: whether signing in is switched on, the
// database is there and its rules (firestore.rules) are published. It makes two throwaway accounts with js/account.js,
// as the page does, saves and reads with them, has one try to get at the other's, and deletes both. No email's sent, and
// nobody else's account is touched. For when someone says that signing in or saving isn't working, or new rules have been
// published; every other check uses a pretend Firebase and never gets this far.
// Usage: node scripts/account-real.js        (behind a proxy: NODE_USE_ENV_PROXY=1 node scripts/account-real.js)
'use strict';
const crypto = require('crypto');
const ACC = require('../js/account.js'), CONFIG = ACC.CONFIG;
if (!CONFIG) { console.log('Accounts are switched off: CONFIG in js/account.js is null.'); process.exit(1); }
const odd = () => crypto.randomBytes(9).toString('hex'), password = odd();
let good = 0, bad = 0;
const ok = (cond, msg, more) => { if (cond) good++; else bad++; console.log(`${cond ? '✓' : '✗'} ${msg}${cond || more === undefined ? '' : `: ${JSON.stringify(more).slice(0, 400)}`}`); };
const says = (p) => p.then(() => 'it worked', (e) => e.code || e.message);

// A phone, with what it's kept. edit(q, u): changes what it asks, on the way out.
function phone(kept = null, edit = null) {
  const me = { kept };
  // (the confirming email's answered here, so none is sent to an address that isn't there)
  const get = (u, q) => (/:sendOobCode/.test(u) ? Promise.resolve(new Response('{}')) : fetch(u, edit ? edit(q, u) : q));
  me.acc = ACC.make({ config: CONFIG, fetch: get, keep: { get: () => me.kept, set: (v) => { me.kept = v; } } });
  return me;
}
async function join(name) { const p = phone(); await p.acc.create({ name, email: `site-test-${odd()}@example.com`, password, weekly: false }); return p; }

(async () => {
  const made = [];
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
    const field = (k, v) => says(phone(one.kept, (q, u) => { if (!/:commit/.test(u)) return q; const b = JSON.parse(q.body); b.writes[0].update.fields[k] = v; return { ...q, body: JSON.stringify(b) }; }).acc.change({ name: 'Test One' }));
    const turned = [await field('admin', { booleanValue: true }), await field('sure', { booleanValue: true }), await field('email', { stringValue: 'someone@example.com' })];
    ok(turned.every((x) => x === 'PERMISSION_DENIED'), 'nor say his email’s confirmed when it isn’t, or somebody else’s, or anything there’s no place for', turned);
    const pass = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${CONFIG.apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: two.kept.email, password, returnSecureToken: true }) })).json();
    const list = await fetch(`https://firestore.googleapis.com/v1/projects/${CONFIG.projectId}/databases/(default)/documents/people`, { headers: { authorization: 'Bearer ' + pass.idToken } });
    ok(list.status === 403, 'and nobody can list who has an account', list.status);
  } catch (e) { ok(false, 'it got to the end', { code: e.code, message: e.message, status: e.status }); }
  for (const p of made) {
    const email = p.kept.email, gone = await says(p.acc.remove(password)), after = await says(phone().acc.signIn(email, password));
    ok(gone === 'it worked' && after === 'INVALID_LOGIN_CREDENTIALS', 'the test account’s deleted', [email, gone, after]);
  }
  console.log(`\n${good} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})();
