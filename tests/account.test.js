// Tests for accounts (js/account.js): signing in, and each person's data kept in their account, with a pretend
// Firebase (tests/cloud.js). Loaded by tests/core.test.js, which runs them all:
//   node tests/core.test.js
// With Google's emulators running on this computer (README, "Accounts"), EMULATORS=1 puts the same questions
// to them, so the pretend one answers the way they do and firestore.rules is tried for real.
'use strict';
const { eq, ok, section } = global.T;
const fs = require('fs');
const path = require('path');
const A = require('../js/account.js');
const { cloud, emulators } = require('./cloud.js');
const REAL = !!process.env.EMULATORS, CFG = { apiKey: 'a-key', projectId: 'demo-golf' };

section('Accounts: what’s typed, and what goes wrong, in words');
{
  const t = (o) => A.trouble(o);
  eq([t({ name: ' ' }), t({ name: 'x'.repeat(41) }), t({ name: ' Sam  Lee ' }), t({ email: 'sam@example' }), t({ email: ' sam@example.com ' }), t({ email: 'sam example.com' }), t({ email: 'a@b@c.com' }), t({ password: '' }), t({ password: 'x' }), t({ fresh: '1234567' }), t({ fresh: '12345678' }), t({})],
    ['NO_NAME', 'LONG_NAME', '', 'INVALID_EMAIL', '', 'INVALID_EMAIL', 'INVALID_EMAIL', 'NO_PASSWORD', '', 'WEAK_PASSWORD', '', ''], 'what’s wrong with what’s typed is found before anything’s sent');
  const s = (code) => A.says({ code });
  eq([s('INVALID_LOGIN_CREDENTIALS') === s('EMAIL_NOT_FOUND') && s('EMAIL_NOT_FOUND') === s('INVALID_PASSWORD'), /Forgot/.test(s('INVALID_PASSWORD'))], [true, true], 'a wrong password and an email with no account read the same, so nobody can find out who has one');
  ok(/isn’t working on this site/.test(s('OPERATION_NOT_ALLOWED')) && /OPERATION_NOT_ALLOWED/.test(s('OPERATION_NOT_ALLOWED')) && /API_KEY/.test(s('API_KEY')), 'when the site’s settings are wrong it says so, with the code for whoever runs it');
  eq([s('SOMETHING_NEW'), A.says(new Error('x'))], ['Something went wrong. Try again in a minute (it said SOMETHING_NEW).', 'Something went wrong. Try again in a minute.'], 'and an answer it doesn’t know still reads as a sentence');
  const many = { code: 'TOO_MANY_ATTEMPTS_TRY_LATER' };
  eq([/set a new password/.test(A.says(many)), /only just gone out/.test(A.says(many, true)), /password/.test(A.says(many, true)), A.says({ code: 'OFFLINE' }, true) === s('OFFLINE')], [true, true, false, true], 'too many tries at a password, and an email asked for again too soon, are two different things to be told');
  const src = fs.readFileSync(path.join(__dirname, '../js/account.js'), 'utf8'), codes = [...src.matchAll(/fault\('([A-Z_]+)'/g)].map((m) => m[1]).filter((c) => c !== 'CONFLICT');
  eq(codes.filter((c) => /Something went wrong/.test(s(c))), [], 'every fault of its own has its words');
}
{
  // The site's own: the two every visitor's browser needs, and nothing that's a secret.
  const c = A.CONFIG, src = fs.readFileSync(path.join(__dirname, '../js/account.js'), 'utf8');
  ok(c === null || Object.keys(c).sort().join() === 'apiKey,projectId' && /^AIza[\w-]{35}$/.test(c.apiKey) && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(c.projectId), 'the site’s settings are the web app’s key and the project’s name');
  ok(!/private_key|client_secret|service_account|BEGIN [A-Z ]*KEY/.test(src), 'and there’s no key in there that’s a secret');
}
{
  const long = '⛳️'.repeat(150000) + 'end', at = A.cut(long);
  eq([at.length, at.join('') === long, at.every((p) => p.length <= A.PIECE), at.some((p) => /[\uD800-\uDBFF]$/.test(p)), A.cut(''), A.cut('x'.repeat(A.PIECE)).length, A.cut('x'.repeat(A.PIECE + 1)).map((p) => p.length)],
    [2, true, true, false, [''], 1, [A.PIECE, 1]], 'a file in pieces goes back together the same');
  const two = 'x'.repeat(A.PIECE - 1) + '🏌' + 'y';
  eq([A.cut(two).map((p) => p.length), A.cut(two).join('') === two], [[A.PIECE - 1, 3], true], 'and a picture character is never cut in two');
  const rules = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');
  eq([rules.includes(`d.text.size() <= ${A.PIECE}`), rules.includes(`d.name.size() <= ${A.LONGEST_NAME}`), A.PIECES, /matches\('\[0-9\]\|\[1-3\]\[0-9\]'\)/.test(rules)], [true, true, 40, true], 'the database’s rules have the same limits');
  const lines = (rules.replace(/\/\/.*/g, '').match(/\ballow\b[^;]*;/g) || []), people = lines.slice(0, 4), lists = lines.filter((l) => /\blist\b/.test(l));
  eq([lines.length, people.every((l) => /if mine\(uid\)/.test(l)), lines.filter((l) => !/if (signed|mine|made|member)\(/.test(l)), lines.filter((l) => /\b(read|write)\b/.test(l)), lists.map((l) => /if (\w+\(\w*\));/.exec(l)[1])], [18, true, [], [], ['member(gid)', 'mine(uid)', 'member(gid)']],
    'every line of them asks who it is, a person’s own are only theirs, and the only lists are of the people in your group, its games, and shots left for you');
  ok(A.claims('x.' + Buffer.from(JSON.stringify({ name: 'Zoë 🏌', email_verified: true })).toString('base64url') + '.y').name === 'Zoë 🏌' && JSON.stringify(A.claims('nonsense')) === '{}', 'a sign-in pass is read, whatever letters are in the name');
}

const g = REAL ? emulators() : cloud(), fails = (p) => p.then(() => 'it worked', (e) => e.code);
// A phone: what it keeps, and how far its clock has gone on.
function phone(net) {
  let kept = null;
  const p = { ahead: 0, get kept() { return kept && JSON.parse(kept); }, set kept(v) { kept = v && JSON.stringify(v); } };
  p.acc = A.make({ config: CFG, fetch: net || g.fetch, keep: { get: () => p.kept, set: (v) => { p.kept = v; } }, now: () => Date.now() + p.ahead, slow: REAL ? 5000 : 400 });
  return p;
}
const since = () => { const n = g.asked.length; return () => g.asked.slice(n); };

async function run() {
  if (REAL) await g.wipe();
  section('Accounts: a new one, and its data' + (REAL ? ' (on Google’s emulators)' : ''));
  const a = phone(), b = phone();
  eq([a.acc.me(), await fails(a.acc.getFile()), await fails(a.acc.putFile('{}', null)), await fails(a.acc.look())], [null, 'SIGNED_OUT', 'SIGNED_OUT', 'SIGNED_OUT'], 'nobody’s signed in on a new phone, and nothing’s sent');
  const me = await a.acc.create({ name: ' Uncle  Ray ', email: ' Ray@Example.com ', password: 'fairway-1', weekly: true });
  eq([me.name, me.email, me.sure, me.weekly, me.family, me.out, /^\w{20,}$/.test(me.uid)], ['Uncle Ray', 'ray@example.com', false, true, null, false, true], 'a new account: the name tidied, the email not confirmed yet');
  eq([a.kept.due, 'password' in a.kept, JSON.stringify(a.kept).includes('fairway-1')], [false, false, false], 'the person’s record went up, and the password is nowhere on the phone');
  const rec = await g.person(me.uid);
  eq([rec.name, rec.email, rec.sure, rec.weekly, rec.family, /^20\d\d-/.test(rec.made)], ['Uncle Ray', 'ray@example.com', false, true, null, true], 'whoever runs the site can see who it is, the email and that they want emails');
  eq((await g.inbox()).map((m) => [m.to, m.type]), [['ray@example.com', 'VERIFY_EMAIL']], 'and an email went out to confirm the address');
  eq([Math.abs(Date.now() - a.acc.mailed()) < 60e3, a.acc.mailFrom], [true, 'noreply@demo-golf.firebaseapp.com'], 'when it went is kept, for the page to say, and who it’s from');
  eq(await a.acc.getFile(), { text: null, sha: null }, 'there’s no data yet');
  const one = await a.acc.putFile('{"player":{"name":"Uncle Ray"}}', null);
  eq([await a.acc.getFile(), await a.acc.look()], [{ text: '{"player":{"name":"Uncle Ray"}}', sha: one }, one], 'saved, and read back with the same version');

  section('Accounts: another phone');
  eq([await fails(b.acc.signIn('ray@example.com', 'fairway-2')), await fails(b.acc.signIn('nobody@example.com', 'fairway-1'))].map((c) => A.says({ code: c }) === A.says({ code: 'INVALID_LOGIN_CREDENTIALS' })), [true, true], 'a wrong password and an unknown email are turned away, in the same words');
  eq([b.kept, await fails(b.acc.signIn('ray@example', 'x')), await fails(b.acc.signIn('ray@example.com', ''))], [null, 'INVALID_EMAIL', 'NO_PASSWORD'], 'and nothing’s kept of it');
  eq(await b.acc.signIn('RAY@example.com', 'fairway-1'), me, 'the right one opens the same account, with the name and the weekly email as they were');
  eq(await b.acc.getFile(), { text: '{"player":{"name":"Uncle Ray"}}', sha: one }, 'and the same data');
  eq(b.acc.mailed(), 0, 'this phone doesn’t know of any email, so it won’t say that one’s been sent');
  eq(await fails(phone().acc.create({ name: 'Ray 2', email: 'ray@example.com', password: 'fairway-1' })), 'EMAIL_EXISTS', 'one account to an email');
  eq([await fails(phone().acc.create({ name: 'Ray', email: 'r@example.com', password: 'short' })), await fails(phone().acc.create({ name: '', email: 'r@example.com', password: 'long enough' }))], ['WEAK_PASSWORD', 'NO_NAME'], 'and a short password or no name doesn’t make one');

  section('Accounts: two phones saving');
  const two = await b.acc.putFile('from b', one);
  ok(two !== one && (await a.acc.look()) === two, 'a save gives the version a new name, which the other phone sees');
  const clash = await a.acc.putFile('from a', one).catch((e) => e);
  eq([clash.code, clash.status, (await a.acc.getFile()).text], ['CONFLICT', 409, 'from b'], 'a save made from an old version is refused, and nothing’s written over');
  const three = await a.acc.putFile('from b, then a', two);
  eq(await b.acc.getFile(), { text: 'from b, then a', sha: three }, 'read it again, and it saves');
  const c = phone(), d = phone();
  await c.acc.create({ name: 'Cam', email: 'cam@example.com', password: 'bunker-shot' });
  await d.acc.signIn('cam@example.com', 'bunker-shot');
  await c.acc.putFile('first', null);
  eq([await fails(d.acc.putFile('also first', null)), (await d.acc.getFile()).text], ['CONFLICT', 'first'], 'two first saves: the second is told, not lost');

  section('Accounts: a lot of data');
  const big = JSON.stringify({ shots: Array.from({ length: 9000 }, (_, i) => ({ id: `2026-12-28-${i}`, club: '7i', carry_yds: i % 200, note: i % 50 ? '' : '🏌️ “pure” é' })) });
  const four = await a.acc.putFile(big, three);
  eq([big.length > 2 * A.PIECE, four.split('/')[1], (await a.acc.getFile()).text === big, (await b.acc.getFile()).text === big, b.kept.n], [true, String(A.cut(big).length), true, true, A.cut(big).length], 'a big file goes up in pieces and comes back whole, on both phones');
  const small = await b.acc.putFile('small again', four);
  eq([(await a.acc.getFile()).text, a.kept.n, (await g.records()).filter((n) => n.startsWith(`people/${me.uid}/`))], ['small again', 1, [`people/${me.uid}/file/0`]], 'and when it shrinks, the pieces left over go');
  eq(await fails(a.acc.putFile('x'.repeat(A.PIECE * A.PIECES + 1), small)), 'TOO_BIG', 'more than an account holds is refused before it’s sent');

  section('Accounts: only ever your own');
  // Cam's phone, asking for Ray's records with Cam's pass.
  const bad = phone((u, q) => g.fetch(u, Object.assign({}, q, { body: String(q.body).split('people/' + c.kept.uid).join('people/' + me.uid) })));
  bad.kept = Object.assign({}, c.kept, { n: 1 });
  eq([await fails(bad.acc.getFile()), await fails(bad.acc.look()), await fails(bad.acc.putFile('mine now', small)), await fails(bad.acc.putFile('mine now', null)), await fails(bad.acc.change({ name: 'Not Ray' }))], ['PERMISSION_DENIED', 'PERMISSION_DENIED', 'PERMISSION_DENIED', 'PERMISSION_DENIED', 'PERMISSION_DENIED'],
    'one person can’t read, look at, write over or rename another');
  eq([(await a.acc.getFile()).text, a.acc.me().name], ['small again', 'Uncle Ray'], 'and theirs is as it was');
  // Things the rules turn away, in his own place: each is one change to a save that's allowed.
  const odd = async (edit, go) => { const p = phone((u, q) => (/:commit/.test(u) ? g.fetch(u, Object.assign({}, q, { body: JSON.stringify(edit(JSON.parse(q.body))) })) : g.fetch(u, q))); p.kept = c.kept; return fails(go(p.acc)); };
  const field = (k, v) => (b) => { const w = b.writes[0], m = w.updateMask && w.updateMask.fieldPaths; if (v) w.update.fields[k] = v; else delete w.update.fields[k]; if (m && m.indexOf(k) < 0) m.push(k); return b; }, name = (n) => (b) => { b.writes[0].update.name = n(b.writes[0].update.name); delete b.writes[0].currentDocument; return b; };
  const save = (acc) => acc.getFile().then((f) => acc.putFile('ok', f.sha)), who = (acc) => acc.change({ name: 'Cam' });
  eq([await odd((b) => b, save), await odd((b) => b, who)], ['it worked', 'it worked'], 'his own saves go through');
  eq([await odd(field('extra', { stringValue: 'x' }), save), await odd(field('text', { stringValue: 'x'.repeat(A.PIECE + 1) }), save), await odd(field('text', { integerValue: '5' }), save), await odd(field('stamp'), save), await odd(name((n) => n.replace(/\d+$/, '40')), save), await odd(name((n) => n.replace(/\d+$/, '1x')), save), await odd(name((n) => n.replace('/file/', '/other/')), save)],
    Array(7).fill('PERMISSION_DENIED'), 'something extra, a piece too long, one that isn’t words or has no stamp, a 41st piece, or another place is refused');
  eq([await odd(field('name', { stringValue: '' }), who), await odd(field('name', { stringValue: 'x'.repeat(41) }), who), await odd(field('weekly', { stringValue: 'yes' }), who), await odd(field('admin', { booleanValue: true }), who), await odd(field('family', { stringValue: 'x'.repeat(21) }), who), await odd(name((n) => n.replace(/people\/.*/, 'people/somebody')), who), await odd(name((n) => n.replace(/people\/.*/, 'settings/all')), who),
    await odd(field('email', { stringValue: 'ray@example.com' }), who), await odd(field('sure', { booleanValue: true }), who), await odd(field('email'), who)],
    Array(10).fill('PERMISSION_DENIED'), 'and so is a person’s record with no name, a long one, more in it than there should be, somebody else’s, another’s email, or one that says it’s confirmed when it isn’t');

  section('Accounts: changes to the person');
  await a.acc.change({ name: 'Ray', weekly: false, family: 'dad' });
  await b.acc.getFile();
  eq([b.acc.me().name, b.acc.me().weekly, b.acc.me().family, a.kept.due], ['Ray', false, 'dad', false], 'a new name, the weekly email and whose page is theirs reach the other phone with the data');
  eq([await fails(a.acc.change({ name: ' ' })), a.acc.me().name], ['NO_NAME', 'Ray'], 'an empty name changes nothing');
  g.down = true;
  eq([await fails(a.acc.change({ weekly: true })), a.acc.me().weekly, a.kept.due, await fails(a.acc.getFile())], ['OFFLINE', true, true, 'OFFLINE'], 'with no signal it’s changed here and waits');
  g.down = false;
  await b.acc.getFile();
  const before = b.acc.me().weekly;
  await a.acc.getFile(); await b.acc.getFile();
  eq([before, a.kept.due, a.acc.me().weekly, b.acc.me().weekly], [false, false, true, true], 'and goes up with the next look, over what was there');

  section('Accounts: the hour’s pass');
  let asked = since();
  await a.acc.look(); await a.acc.look();
  eq(asked(), ['batchGet', 'batchGet'], 'a pass that’s still good is used again');
  a.ahead = 3590e3; asked = since();
  await Promise.all([a.acc.look(), a.acc.getFile(), a.acc.look()]);
  eq(asked().filter((x) => x === 'token').length, 1, 'about to run out, it’s renewed once, however many ask at a time');
  a.ahead = 0;
  let turned = 0;
  const e = phone((u, q) => (/firestore/.test(u) && !turned++ ? Promise.resolve(new Response('{"error":{"code":401,"message":"Missing or invalid authentication.","status":"UNAUTHENTICATED"}}', { status: 401 })) : g.fetch(u, q)));
  e.kept = a.kept; asked = since();
  eq([(await e.acc.getFile()).text, asked()], ['small again', ['token', 'token', 'batchGet']], 'one the database won’t take is renewed, and it asks again');
  const f = phone((u, q) => (/firestore/.test(u) ? Promise.resolve(new Response('{"error":{"code":401,"message":"No.","status":"UNAUTHENTICATED"}}', { status: 401 })) : g.fetch(u, q)));
  f.kept = a.kept;
  eq([await fails(f.acc.getFile()), f.acc.me().out], ['UNAUTHENTICATED', false], 'but only once');
  const h = phone();
  h.kept = Object.assign({}, a.kept, { refresh: 'nonsense' });
  eq([await fails(h.acc.getFile()), h.acc.me().out, h.acc.me().name, await fails(h.acc.look())], ['SIGNED_OUT', true, 'Ray', 'SIGNED_OUT'], 'a phone Google has signed out says so, and still knows whose it is');

  section('Accounts: when the answer doesn’t come');
  const slow = phone((u, q) => new Promise((ok2, no) => { q.signal.addEventListener('abort', () => no(new Error('aborted'))); }));
  if (!REAL) eq([await fails(slow.acc.signIn('ray@example.com', 'fairway-1')), slow.kept], ['SLOW', null], 'no answer: it gives up and says so');
  const cafe = phone(() => Promise.resolve(new Response('<html>Welcome to our wifi</html>')));
  eq([await fails(cafe.acc.signIn('ray@example.com', 'fairway-1')), cafe.kept], ['OFFLINE', null], 'a café’s own page in place of the answer counts as no signal');
  let only = 0;
  const half = phone((u, q) => (/firestore/.test(u) && only++ < 9 ? Promise.reject(new TypeError('gone')) : g.fetch(u, q)));
  eq([await fails(half.acc.signIn('ray@example.com', 'fairway-1')), half.kept], ['OFFLINE', null], 'signed in but whose page isn’t known yet: it’s as if he hadn’t, so he can try again');
  only = 0;
  const born = phone((u, q) => (/firestore/.test(u) && only++ < 1 ? Promise.reject(new TypeError('gone')) : g.fetch(u, q)));
  const bm = await born.acc.create({ name: 'Bo', email: 'bo@example.com', password: 'nine-iron' });
  eq([bm.name, born.kept.due, (await g.records()).includes('people/' + bm.uid)], ['Bo', true, false], 'a new account whose record didn’t get through is made all the same');
  await born.acc.getFile();
  eq([born.kept.due, (await g.records()).includes('people/' + bm.uid)], [false, true], 'and it goes up with the next look');
  let hold;
  const quick = phone(async (u, q) => { const r = await g.fetch(u, q); if (/token/.test(u)) await new Promise((go) => { hold = go; }); return r; });
  quick.kept = a.kept;
  const late = fails(quick.acc.getFile());
  while (!hold) await new Promise((go) => setTimeout(go, 5));
  quick.acc.signOut(); hold();
  eq([await late, quick.kept], ['SIGNED_OUT', null], 'signed out while it was asking: nothing of the answer is kept');
  if (!REAL) {
    g.full = true;
    ok(/tomorrow/.test(A.says({ code: await fails(a.acc.putFile('x', small)) })), 'when the day’s free use is spent it says it’s safe here and goes up tomorrow');
    g.full = false; g.unset = true;
    eq(await fails(phone().acc.signIn('ray@example.com', 'fairway-1')), 'OPERATION_NOT_ALLOWED', 'email and password not switched on in the console has its own code');
    g.unset = false;
    const k = A.make({ config: { apiKey: 'wrong', projectId: 'demo-golf' }, fetch: g.fetch, keep: { get: () => null, set() { /* nothing */ } } });
    eq(await fails(k.signIn('ray@example.com', 'fairway-1')), 'API_KEY', 'and so does a wrong key');
  }

  section('Accounts: the emails, and the password');
  eq(await a.acc.confirmed(), false, 'the address isn’t confirmed until the link’s been tapped');
  await g.tap((await g.inbox()).find((m) => m.to === 'ray@example.com' && m.type === 'VERIFY_EMAIL'));
  eq([await a.acc.confirmed(), a.acc.me().sure, (await g.person(me.uid)).sure], [true, true, true], 'then it is, and the record says so');
  await a.acc.confirm();
  eq((await g.inbox()).filter((m) => m.to === 'ray@example.com' && m.type === 'VERIFY_EMAIL').length, REAL ? 1 : 2, 'and it can be sent again');
  if (!REAL) {   // (the emulators send as many as they're asked for)
    const p = phone(), sent = a.acc.mailed(), had = g.mail.length;
    g.soon = true; a.ahead = 30e3;
    eq([await fails(a.acc.confirm()), a.acc.mailed() === sent], ['TOO_MANY_ATTEMPTS_TRY_LATER', true], 'not straight away, though: Google says no, and when the last one went stays as it was');
    const made = await p.acc.create({ name: 'Lou', email: 'lou@example.com', password: 'nineteenth-hole' });
    eq([made.name, p.acc.mailed(), g.mail.length - had], ['Lou', 0, 0], 'an account’s made even when the email to confirm it won’t go, and the page knows it hasn’t');
    g.soon = false; a.ahead = 0;
    await p.acc.confirm();
    eq([p.acc.mailed() > 0, g.mail.slice(had).map((m) => m.to)], [true, ['lou@example.com']], 'and it can be asked for later');
    await p.acc.remove('nineteenth-hole'); g.mail.length = had;
  }
  const n = (await g.inbox()).length;
  eq([await fails(phone().acc.forgot('nobody@example.com')), (await g.inbox()).length - n, await fails(phone().acc.forgot('nobody'))], ['it worked', 0, 'INVALID_EMAIL'], 'forgot, with an email nobody has: it says the same, and nothing’s sent');
  await phone().acc.forgot('Ray@example.com');
  const reset = (await g.inbox()).find((m) => m.type === 'PASSWORD_RESET');
  eq(reset && reset.to, 'ray@example.com', 'and with his, a link comes');
  await new Promise((go) => setTimeout(go, REAL ? 1100 : 0));   // (Google counts these in seconds)
  await g.tap(reset, 'new-fairway-1');
  a.ahead = 3590e3;
  // (The emulators leave out this one: a new password expires every other phone's sign-in.)
  eq([await fails(a.acc.look()), a.acc.me().out, await fails(phone().acc.signIn('ray@example.com', 'fairway-1')) !== 'it worked'], REAL ? ['it worked', false, true] : ['SIGNED_OUT', true, true], 'a new password signs the other phones out, and the old one’s no good');
  a.ahead = 0;
  eq([(await a.acc.signIn('ray@example.com', 'new-fairway-1')).out, (await a.acc.getFile()).text], [false, 'small again'], 'signed in again, everything’s there');
  await b.acc.signIn('ray@example.com', 'new-fairway-1');
  await new Promise((go) => setTimeout(go, REAL ? 1100 : 0));
  eq([await fails(a.acc.password('not it', 'even-newer-1')) !== 'it worked', await fails(a.acc.password('new-fairway-1', 'short')), await fails(a.acc.password('new-fairway-1', 'even-newer-1'))], [true, 'WEAK_PASSWORD', 'it worked'], 'changing it asks for the old one first');
  b.ahead = 3590e3;
  eq([await fails(b.acc.look()), (await a.acc.getFile()).text], [REAL ? 'it worked' : 'SIGNED_OUT', 'small again'], 'and this phone carries on while the others sign in again');

  section('Accounts: signing out, and deleting one');
  a.acc.signOut();
  eq([a.kept, a.acc.me(), await fails(a.acc.getFile())], [null, null, 'SIGNED_OUT'], 'signed out, nothing’s kept');
  await a.acc.signIn('ray@example.com', 'even-newer-1');
  const f5 = await a.acc.getFile();
  await a.acc.putFile(big, f5.sha);
  eq([await fails(a.acc.remove('')), await fails(a.acc.remove('not it')) !== 'it worked', (await a.acc.getFile()).text === big], ['NO_PASSWORD', true, true], 'deleting asks for the password, and a wrong one deletes nothing');
  await a.acc.remove('even-newer-1');
  eq([a.kept, (await g.records()).filter((x) => x.includes(me.uid)), await fails(a.acc.signIn('ray@example.com', 'even-newer-1')) !== 'it worked'], [null, [], true], 'then every piece of it goes, and the account with it');
  eq((await g.records()).filter((x) => x.includes(c.kept.uid)).length, 2, 'and nobody else’s');
}

// People who play together (README, "Playing with other people"): the group, its copies, its games, and who can't.
async function friends() {
  section('Accounts: people who play together' + (REAL ? ' (on Google’s emulators)' : ''));
  if (REAL) await g.wipe();
  const NO = 'PERMISSION_DENIED', as = async (name) => { const p = phone(); await p.acc.create({ name, email: name.toLowerCase() + '@friends.example', password: 'play-golf-1' }); p.uid = p.kept.uid; return p; };
  const [ray, cam, mo, eve] = [await as('Ray'), await as('Cam'), await as('Mo'), await as('Eve')], copy = (name, text, stamp) => ({ name, family: null, stamp: stamp || 's1', text });
  const list = async (p) => (await p.acc.friends()).map((x) => [x.id, x.name, x.family, x.stamp]).sort((a, z) => (a[1] < z[1] ? -1 : 1));
  eq([await fails(phone().acc.friends()), await fails(ray.acc.friends()), await fails(ray.acc.games(3)), await fails(ray.acc.share(copy('Ray', 'x')))], ['SIGNED_OUT', 'NO_GROUP', 'NO_GROUP', 'NO_GROUP'], 'nobody’s in a group to start with');
  const gid = await ray.acc.makeGroup(Object.assign(copy('Ray', 'ray’s clubs'), { family: 'dad' }));
  eq([/^[A-Za-z0-9]{24}$/.test(gid), ray.acc.me().group === gid, (await g.person(ray.uid)).group === gid, await list(ray)], [true, true, true, [[ray.uid, 'Ray', 'dad', 's1']]], 'one is made with him in it, and his own record says which');
  eq([await cam.acc.seeGroup(gid), await cam.acc.seeGroup('x'.repeat(24))].map((x) => x && [x.by, x.from, x.out]), [[ray.uid, 'Ray', ''], null], 'someone with the link sees who it’s from, and a wrong one finds nothing');
  const joined = async () => (await ray.acc.friends()).map((x) => x.since), first = await joined();
  await ray.acc.share(Object.assign(copy('Ray', 'ray’s new clubs'), { family: 'dad' }));
  eq([/^\d{4}-\d\d-\d\dT/.test(first[0]), await joined()], [true, first], 'when he joined comes with it, and a new copy of his clubs doesn’t change it');
  await ray.acc.share(Object.assign(copy('Ray', 'ray’s clubs'), { family: 'dad' }));
  // (not in it yet, but his phone says he is)
  const early = phone(); early.kept = Object.assign({}, cam.kept, { group: gid });
  const GAME = { setup: '{"course":"x"}', p0: ray.uid, n0: 'Ray', c0: '', p1: cam.uid, n1: 'Cam', c1: '' };
  eq([await fails(early.acc.friends()), await fails(early.acc.copies([ray.uid])), await fails(early.acc.games(3)), await fails(early.acc.startGame(Object.assign({}, GAME, { p0: cam.uid }))), await fails(early.acc.give(ray.uid, 'x')), await fails(early.acc.takeOut(ray.uid, ''))], Array(6).fill(NO), 'but until he joins, nobody in it, nothing of theirs and none of their games');
  await cam.acc.joinGroup(gid, copy('Cam', 'cam’s clubs'));
  eq([await list(cam), await cam.acc.copies([ray.uid, mo.uid]), cam.acc.me().group === gid], [[[cam.uid, 'Cam', null, 's1'], [ray.uid, 'Ray', 'dad', 's1']], { [ray.uid]: { stamp: 's1', text: 'ray’s clubs' } }, true], 'once he has, he sees who’s in it and the copy of their clubs');
  const cam2 = phone(); await cam2.acc.signIn('cam@friends.example', 'play-golf-1');
  const cam3 = phone(); cam3.kept = Object.assign({}, cam2.kept, { group: null });
  await cam3.acc.change({ weekly: true });
  eq([cam2.acc.me().group === gid, (await g.person(cam.uid)).group === gid, (await cam3.acc.fresh()).group === gid], [true, true, true], 'his other phones know, and one that didn’t can’t take him out of it by changing something else');
  await cam.acc.share(copy('Cam L', 'cam’s new clubs', 's2'));
  eq([await list(ray), (await ray.acc.copies([cam.uid]))[cam.uid].text], [[[cam.uid, 'Cam L', null, 's2'], [ray.uid, 'Ray', 'dad', 's1']], 'cam’s new clubs'], 'a new copy of his clubs is there for the rest');
  await mo.acc.joinGroup(gid, copy('Mo', 'mo’s clubs'));

  section('Accounts: a game each on their own phone');
  const beat = () => new Promise((r) => setTimeout(r, 5));   // so no two are made in the same instant
  const id = await ray.acc.startGame(GAME), seen = await cam.acc.games(3), now = async () => ray.acc.game(id);
  eq([/^[A-Za-z0-9]{20}$/.test(id), seen.length, seen[0].id === id, seen[0].by === ray.uid, seen[0].over, seen[0].n1, seen[0].setup, /^20/.test(seen[0].made), !!seen[0].at], [true, 1, true, true, false, 'Cam', GAME.setup, true, true], 'one started is there for the others');
  await cam.acc.play(id, { c1: '[4]' }); await ray.acc.play(id, { c0: '[5]' }); await cam.acc.play(id, { c1: '[4,3]' });
  eq([(await now()).c0, (await now()).c1, (await now()).setup], ['[5]', '[4,3]', GAME.setup], 'each writes his own card, and neither loses the other’s');
  eq([await fails(cam.acc.play(id, { c0: '[1]' })), await fails(cam.acc.play(id, { over: true })), await fails(cam.acc.play(id, { x0: true })), await fails(cam.acc.play(id, { p0: cam.uid })), await fails(cam.acc.play(id, { setup: '{}' })), await fails(cam.acc.play(id, { by: cam.uid })), await fails(cam.acc.play(id, { c1: 5 })), await fails(cam.acc.play(id, { c1: 'x'.repeat(20001) })), await fails(cam.acc.play(id, { c1: '[1]', extra: 'x' }))], Array(9).fill(NO), 'nobody can write another’s card, end somebody else’s game, take a player out of it, change what it is, or fill it with something else');
  eq([await fails(mo.acc.play(id, { c1: '[1]' })), await fails(mo.acc.play(id, { x1: true })), await fails(eve.acc.game(id)), await fails(ray.acc.play(id, { c1: '[9]' }))], [NO, NO, 'NO_GROUP', NO], 'nor can somebody who isn’t playing, and whoever started it can’t write the others’ cards either');
  await cam.acc.play(id, { x1: true }); await ray.acc.play(id, { x1: false }); await ray.acc.play(id, { over: true });
  eq([(await now()).x1, (await now()).over, (await now()).c1], [false, true, '[4,3]'], 'a player can stop, and whoever started it can end it');
  eq([await fails(ray.acc.play('nosuchgame', { c0: '' })) !== 'it worked', (await g.records()).filter((n) => /nosuchgame/.test(n)), await fails(cam.acc.startGame({ setup: 'x'.repeat(4001), p0: cam.uid }))], [true, [], NO], 'a card for a game that’s been cleared away doesn’t make a new one, and there’s a limit to what a game holds');
  await beat();
  const id2 = await cam.acc.startGame(Object.assign({}, GAME, { p0: cam.uid, p1: mo.uid, n0: 'Cam', n1: 'Mo' }));
  eq([await fails(cam.acc.startGame(GAME, [id])), (await cam.acc.games(5)).map((x) => x.id === id2 ? 2 : x.id === id ? 1 : 0), (await cam.acc.games(1)).length], [NO, [2, 1], 1], 'the newest come first, and nobody can clear away a game somebody else started');
  await beat();
  const id3 = await ray.acc.startGame(Object.assign({}, GAME, { p1: mo.uid, n1: 'Mo' }), [id]);
  eq([(await cam.acc.games(5)).map((x) => [id, id2, id3].indexOf(x.id)), await cam.acc.game(id)], [[2, 1], null], 'his own old one goes as he starts the next');

  section('Accounts: shots hit on somebody else’s phone');
  await ray.acc.give(cam.uid, '{"shots":[1]}');
  const got = await cam.acc.given(), peek = phone((u, q) => g.fetch(u.split('/people/' + ray.uid).join('/people/' + cam.uid), q)); peek.kept = ray.kept;
  eq([got.map((x) => [x.from, x.text, x.by === ray.uid]), await ray.acc.given(), await fails(peek.acc.given())], [[['Ray', '{"shots":[1]}', true]], [], NO], 'they wait for him, and only he can see them');
  await cam.acc.taken(got.map((x) => x.id));
  eq(await cam.acc.given(), [], 'and once he’s taken them, they go');

  section('Accounts: only ever your own place in a group');
  // Eve and Cam, trying one change each to a save that’s allowed: another’s name on it, or another place.
  const swap = async (p, from, to, go) => { const q = phone((u, x) => g.fetch(u, Object.assign({}, x, { body: String(x.body).split(from).join(to) }))); q.kept = p.kept; return fails(go(q.acc)); };
  eq([await swap(cam, `people/${cam.uid}`, `people/${ray.uid}`, (a) => a.share(copy('Not Ray', 'x'))), await swap(eve, `people/${eve.uid}`, `people/${mo.uid}`, (a) => a.joinGroup(gid, copy('Eve', 'x'))), await swap(cam, `"stringValue":"${cam.uid}"`, `"stringValue":"${ray.uid}"`, (a) => a.give(mo.uid, 'x')), await swap(cam, `"stringValue":"${cam.uid}"`, `"stringValue":"${ray.uid}"`, (a) => a.startGame(GAME))],
    Array(4).fill(NO), 'nobody can write somebody else’s copy, join as them, or say that shots or a game are from them');
  eq([await fails(cam.acc.share(copy('', 'x'))), await fails(cam.acc.share(copy('Cam', 'x'.repeat(250001)))), await fails(cam.acc.share(copy('x'.repeat(41), 'x'))), await fails(cam.acc.takeOut(ray.uid, '')), await swap(cam, `"stringValue":"${cam.uid}"`, `"stringValue":"${ray.uid}"`, (a) => a.makeGroup(copy('Cam', 'x')))], Array(5).fill(NO), 'nor leave out his name, fill his copy past its limit, take out whoever made the group, or make one as somebody else');

  section('Accounts: leaving a group, and being taken out');
  await mo.acc.leaveGroup();
  eq([mo.acc.me().group, (await g.person(mo.uid)).group, (await list(ray)).map((x) => x[1]), await fails(mo.acc.friends())], [null, null, ['Cam L', 'Ray'], 'NO_GROUP'], 'someone who leaves is gone from it, copy and all');
  await mo.acc.joinGroup(gid, copy('Mo', 'back')); await eve.acc.joinGroup(gid, copy('Eve', 'eve’s clubs'));
  await ray.acc.takeOut(eve.uid, (await ray.acc.seeGroup(gid)).out);
  eq([(await list(ray)).map((x) => x[1]), await fails(eve.acc.friends()), await fails(eve.acc.joinGroup(gid, copy('Eve', 'x'))), (await eve.acc.seeGroup(gid)).out === eve.uid], [['Cam L', 'Mo', 'Ray'], NO, NO, true], 'and can come back with the link, but not somebody who’s been taken out');
  const own = await eve.acc.makeGroup(copy('Eve', 'x'));
  eq([own !== gid, eve.acc.me().group === own, (await eve.acc.friends()).length], [true, true, 1], 'who can make one of her own');
  await cam.acc.joinGroup(own, copy('Cam', 'x'));
  eq([(await list(ray)).map((x) => x[1]), (await list(eve)).map((x) => x[1])], [['Mo', 'Ray'], ['Cam', 'Eve']], 'joining another leaves the one before');

  section('Accounts: deleting one that’s in a group');
  await cam.acc.joinGroup(gid, copy('Cam', 'cam’s clubs'));
  await ray.acc.give(mo.uid, 'x');
  await mo.acc.play(id3, { c1: '[3]' });
  const mine = await mo.acc.startGame(Object.assign({}, GAME, { p0: mo.uid, p1: ray.uid }));
  await mo.acc.remove('play-golf-1');
  const left = await ray.acc.game(id3), all = await g.records();
  eq([left.n1, left.c1, left.x1, left.n0, all.filter((n) => n.includes(mo.uid)), all.filter((n) => n.includes(mine)), (await list(ray)).map((x) => x[1])], ['', '', true, 'Ray', [], [], ['Cam', 'Ray']], 'his copy, his games and shots waiting for him go, and his name and card come off the others’ games');
  await ray.acc.remove('play-golf-1');
  eq([(await cam.acc.seeGroup(gid)).from, (await list(cam)).map((x) => x[1])], ['', ['Cam']], 'when whoever made it goes, the rest carry on without his name on it');
  await eve.acc.remove('play-golf-1');
  eq((await g.records()).filter((n) => n.includes(own)), [], 'and a group with nobody else in it goes too');
  if (!REAL) {
    g.old = true;
    eq([await fails(cam.acc.friends()), await fails(cam.acc.makeGroup(copy('Cam', 'x'))), await fails(cam.acc.seeGroup(gid))], [NO, NO, NO], 'before the new rules are published, none of it works');
    const old = await as('Oli'); await old.acc.putFile('ok', null); await old.acc.change({ name: 'Oliver' });
    eq([old.kept.due, (await g.person(old.uid)).name], [false, 'Oliver'], 'and everything else does');
    g.old = false;
  }
}
global.T.wait.push(() => run().then(friends).catch((err) => ok(false, 'accounts: ' + (err && err.stack || err))));
