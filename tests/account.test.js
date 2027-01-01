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
const { cloud, emulators, already } = require('./cloud.js');
const REAL = !!process.env.EMULATORS, CFG = { apiKey: 'a-key', projectId: 'demo-golf' };

section('Accounts: what’s typed, and what goes wrong, in words');
{
  const t = (o) => A.trouble(o);
  eq([t({ name: ' ' }), t({ name: 'x'.repeat(41) }), t({ name: ' Sam  Lee ' }), t({ email: 'sam@example' }), t({ email: ' sam@example.com ' }), t({ email: 'sam example.com' }), t({ email: 'a@b@c.com' }), t({ password: '' }), t({ password: 'x' }), t({ fresh: '1234567' }), t({ fresh: '12345678' }), t({})],
    ['NO_NAME', 'LONG_NAME', '', 'INVALID_EMAIL', '', 'INVALID_EMAIL', 'INVALID_EMAIL', 'NO_PASSWORD', '', 'WEAK_PASSWORD', '', ''], 'what’s wrong with what’s typed is found before anything’s sent');
  eq([t({ code: '' }), t({ code: ' - ' }), t({ code: undefined }), t({ code: 'K7QM-4XT' }), t({ code: 'K7QM-4XTPP' }), t({ code: 'K7QM-4XT0' }), t({ code: 'K7QM-4XTP' }), t({ code: ' k7qm 4xtp ' })],
    ['NO_CODE', 'NO_CODE', 'NO_CODE', 'BAD_CODE', 'BAD_CODE', 'BAD_CODE', '', ''], 'and so is a code that can’t be one');
  eq([A.cleanCode('k7qm–4xtp'), A.cleanCode('K7QM4XTP'), A.cleanCode('K7QM-4XTO'), A.cleanCode(null)], ['K7QM4XTP', 'K7QM4XTP', '', ''], 'a code can be typed small, with a space or with its dash; O, 0, I, 1 and L are never in one');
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
  eq([rules.includes(`d.text.size() <= ${A.PIECE}`), rules.includes(`s.size() <= ${A.LONGEST_NAME}`), A.PIECES, A.BALLS, /matches\('\[0-9\]\|\[1-3\]\[0-9\]'\)/.test(rules)], [true, true, 39, 39, true], 'the database’s rules have the same limits, with room after the file’s pieces for the one the balls go in');
  // The codes' letters: the same ones in both, and each as likely.
  const cls = [...new Set([...rules.matchAll(/matches\('(\[[A-Z0-9-]+\])\{(\d)\}'\)/g)].map((m) => m[1] + m[2]))], all = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].filter((c2) => new RegExp(cls[0].slice(0, -1)).test(c2)).join('');
  eq([cls.length, cls[0].slice(-1), all, 248 % A.LETTERS.length, /[ILO01]/.test(A.LETTERS)], [1, String(A.CODE), A.LETTERS, 0, false], 'and the same letters in a code');
  const lines = (rules.replace(/\/\/.*/g, '').match(/\ballow\b[^;]*;/g) || []), lists = lines.filter((l) => /\blist\b/.test(l)), open = lines.filter((l) => !/if \(*(signed|mine|made|member|here)\(/.test(l));
  eq([lines.length, lines.filter((l) => /\b(read|write)\b/.test(l)), open.map((l) => l.replace(/\s+/g, ' ')), lists.map((l) => /if (\w+\(\w*\));/.exec(l)[1])], [34, [], ["allow get: if resource == null || resource.data.used == '' || (signed() && request.auth.uid in [resource.data.by, resource.data.used]);"], ['mine(uid)', 'mine(uid)', 'made()', 'member(gid)', 'mine(uid)', 'member(gid)']],
    'every line of them asks who it is, but for looking at a code he’s been given; and the only lists are of who can see your page, whose you can, your codes, the people in your group, its games, and shots left for you');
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
// Whoever runs the site, whose account's from before there were codes: he makes one for each new person.
let boss = null;
async function starts() {
  await g.wipe();
  boss = phone();
  await already(g, { name: 'Pat', email: 'pat@example.com', password: 'runs-the-site', more: { family: 'matthew' } });
  await boss.acc.signIn('pat@example.com', 'runs-the-site');
  await boss.acc.runsIt();
}
const ticket = async () => (await boss.acc.makeCode('join')).code;

async function run() {
  await starts();
  section('Accounts: a new one, and its data' + (REAL ? ' (on Google’s emulators)' : ''));
  const a = phone(), b = phone();
  eq([a.acc.me(), await fails(a.acc.getFile()), await fails(a.acc.putFile('{}', null)), await fails(a.acc.look())], [null, 'SIGNED_OUT', 'SIGNED_OUT', 'SIGNED_OUT'], 'nobody’s signed in on a new phone, and nothing’s sent');
  const code1 = await ticket(), me = await a.acc.create({ name: ' Uncle  Ray ', email: ' Ray@Example.com ', password: 'fairway-1', weekly: true, code: ' ' + code1.toLowerCase().replace('-', ' ') });
  eq([me.name, me.email, me.sure, me.weekly, me.was, me.out, me.shut, /^\w{20,}$/.test(me.uid)], ['Uncle Ray', 'ray@example.com', false, true, null, false, false, true], 'a new account, with the code he was given: the name tidied, the email not confirmed yet');
  eq([a.kept.due, 'password' in a.kept, JSON.stringify(a.kept).includes('fairway-1')], [false, false, false], 'the person’s record went up, and the password is nowhere on the phone');
  const rec = await g.person(me.uid);
  eq([rec.name, rec.email, rec.sure, rec.weekly, 'family' in rec, rec.code, /^20\d\d-/.test(rec.made)], ['Uncle Ray', 'ray@example.com', false, true, false, code1.replace('-', ''), true], 'whoever runs the site can see who it is, the email and that they want emails, and which code let them in');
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
  const spare = await ticket();
  eq(await fails(phone().acc.create({ name: 'Ray 2', email: 'ray@example.com', password: 'fairway-1', code: spare })), 'EMAIL_EXISTS', 'one account to an email');
  eq([await fails(phone().acc.create({ name: 'Ray', email: 'r@example.com', password: 'short', code: spare })), await fails(phone().acc.create({ name: '', email: 'r@example.com', password: 'long enough', code: spare }))], ['WEAK_PASSWORD', 'NO_NAME'], 'and a short password or no name doesn’t make one');
  eq((await boss.acc.codes()).find((x) => x.code === spare).used, false, 'none of which uses up the code');

  section('Accounts: two phones saving');
  const two = await b.acc.putFile('from b', one);
  ok(two !== one && (await a.acc.look()) === two, 'a save gives the version a new name, which the other phone sees');
  const clash = await a.acc.putFile('from a', one).catch((e) => e);
  eq([clash.code, clash.status, (await a.acc.getFile()).text], ['CONFLICT', 409, 'from b'], 'a save made from an old version is refused, and nothing’s written over');
  const three = await a.acc.putFile('from b, then a', two);
  eq(await b.acc.getFile(), { text: 'from b, then a', sha: three }, 'read it again, and it saves');
  const c = phone(), d = phone();
  await c.acc.create({ name: 'Cam', email: 'cam@example.com', password: 'bunker-shot', code: spare });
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

  section('Accounts: a ball on its way to the phone that films');
  const nap = (ms) => new Promise((done) => setTimeout(done, ms)), none = await b.acc.balls();
  await a.acc.sendBalls('the first');
  await nap(250);
  b.ahead = 600e3;
  const first = await b.acc.balls();
  await a.acc.sendBalls('the second');
  const second = await b.acc.balls(), still = await b.acc.getFile();
  b.ahead = 0;
  eq([none, first.text, second.text, first.stamp !== second.stamp, still.text, still.sha, (await g.records()).filter((n) => n.startsWith(`people/${me.uid}/`))], [null, 'the first', 'the second', true, 'small again', small, [`people/${me.uid}/file/0`, `people/${me.uid}/file/39`]], 'what one sends, the other has; each goes over the one before, and his data are as they were');
  ok(first.age >= 200 && first.age < 5000 && second.age < first.age + 1000, `and it says how long ago each was sent, though that phone’s clock is ten minutes out (${Math.round(first.age)} and ${Math.round(second.age)} ms)`);
  g.down = true;
  eq([await fails(a.acc.sendBalls('x')), await fails(b.acc.balls())], ['OFFLINE', 'OFFLINE'], 'with no signal it says so');
  g.down = false;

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
  eq([await odd(field('name', { stringValue: '' }), who), await odd(field('name', { stringValue: 'x'.repeat(41) }), who), await odd(field('weekly', { stringValue: 'yes' }), who), await odd(field('admin', { booleanValue: true }), who), await odd(field('family', { stringValue: 'matthew' }), who), await odd(name((n) => n.replace(/people\/.*/, 'people/somebody')), who), await odd(name((n) => n.replace(/people\/.*/, 'settings/all')), who),
    await odd(field('email', { stringValue: 'ray@example.com' }), who), await odd(field('sure', { booleanValue: true }), who), await odd(field('email'), who), await odd(field('code', { stringValue: 'K7QM4XTP' }), who)],
    Array(11).fill('PERMISSION_DENIED'), 'and so is a person’s record with no name, a long one, more in it than there should be, somebody else’s, another’s email, one that says it’s confirmed when it isn’t, or that it’s one of the first of the site’s own, or that another code let him in');

  section('Accounts: changes to the person');
  await a.acc.change({ name: 'Ray', weekly: false });
  await b.acc.getFile();
  eq([b.acc.me().name, b.acc.me().weekly, a.kept.due], ['Ray', false, false], 'a new name and the weekly email reach the other phone with the data');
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
  let gone = false;
  const born = phone((u, q) => (gone && /:commit/.test(u) ? Promise.reject(new TypeError('gone')) : g.fetch(u, q))), code2 = await ticket();
  gone = true;
  const bm = await born.acc.create({ name: 'Bo', email: 'bo@example.com', password: 'nine-iron', code: code2 });
  eq([bm.name, bm.shut, born.acc.waiting(), (await g.records()).includes('people/' + bm.uid), (await boss.acc.codes()).find((x) => x.code === code2).used], ['Bo', true, code2, false, false], 'the signal goes before the code’s used: there’s an account, but nobody’s in it yet, and the code still works');
  eq([await fails(born.acc.getFile()), await fails(born.acc.putFile('x', null)), await fails(born.acc.enter())], ['NOT_IN', 'OFFLINE', 'OFFLINE'], 'and it says so');
  gone = false;
  eq([await fails(born.acc.putFile('x', null)), await fails(born.acc.enter('K7QM-4XTP')), (await born.acc.enter()).shut, born.acc.waiting(), (await g.person(bm.uid)).name, (await born.acc.getFile()).text], ['PERMISSION_DENIED', 'WRONG_CODE', false, '', 'Bo', null], 'with a signal again the same code lets him in');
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
    const made = await p.acc.create({ name: 'Lou', email: 'lou@example.com', password: 'nineteenth-hole', code: await ticket() });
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

// Codes (README, "Accounts"): nobody new gets in without one from whoever runs the site, and each works once.
async function codes() {
  const NO = 'PERMISSION_DENIED';
  await starts();
  section('Accounts: a code for a new person' + (REAL ? ' (on Google’s emulators)' : ''));
  const all = async () => (await boss.acc.codes()).map((x) => [x.kind, x.used, x.who, x.old]);
  const code = await ticket(), raw = code.replace('-', '');
  eq([/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(code), await all(), (await boss.acc.codes())[0].until > Date.now() + 6 * 864e5], [true, [['join', false, '', false]], true], 'whoever runs the site makes one, good for a week');
  const made = (o) => { const p = phone(); return p.acc.create(Object.assign({ name: 'Sam', email: 'sam@example.com', password: 'let-me-in-1', code }, o)).then((m) => { p.uid = m.uid; return p; }); };
  const before = (await g.records()).length;
  eq([await fails(made({ code: '' })), await fails(made({ code: 'nonsense' })), await fails(made({ code: 'K7QM-4XTP' }))], ['NO_CODE', 'BAD_CODE', 'WRONG_CODE'], 'with none, or one that isn’t right, there’s no account');
  eq([await fails(phone().acc.signIn('sam@example.com', 'let-me-in-1')) !== 'it worked', (await g.records()).length], [true, before], 'not even an email and a password');
  const sam = await made();
  eq([sam.acc.me().shut, await all(), await fails(made({ email: 'sam2@example.com' }))], [false, [['join', true, 'Sam', false]], 'USED_CODE'], 'with it he’s in, whoever made it sees who used it, and nobody else can');
  ok(/works once/.test(A.says({ code: 'USED_CODE' })), 'which is what it says');
  // An email and a password can be made without the page, by anybody. Nothing comes of them.
  const sneak = phone(), key = '?key=a-key', q = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'sneak@example.com', password: 'round-the-back', returnSecureToken: true }) };
  await g.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp' + key, q);
  const in1 = await sneak.acc.signIn('sneak@example.com', 'round-the-back');
  eq([in1.shut, sneak.acc.waiting(), await fails(sneak.acc.getFile())], [true, '', 'NOT_IN'], 'somebody who makes one round the back isn’t in');
  const gid = await sam.acc.makeGroup({ name: 'Sam', stamp: '', text: '' });
  sneak.kept = Object.assign({}, sneak.kept, { shut: false, name: 'Sneak' });
  eq([await fails(sneak.acc.putFile('mine', null)), await fails(sneak.acc.change({ name: 'Sneak' })) !== 'it worked', await fails(sneak.acc.makeCode('join')), await fails(sneak.acc.makeCode('share', 'look')), await fails(sneak.acc.seeGroup(gid)), await fails(sneak.acc.joinGroup(gid, { name: 'Sneak' })), await fails(sneak.acc.makeGroup({ name: 'Sneak' })), await fails(sneak.acc.runsIt())],
    [NO, true, NO, NO, NO, NO, NO, 'it worked'], 'and can’t save anything, make a code, or join anybody, whatever his phone says');
  eq([await sneak.acc.runsIt(), await sam.acc.runsIt(), await boss.acc.runsIt(), await fails(sam.acc.makeCode('join'))], [false, false, true, NO], 'nor can somebody who’s in let anyone else in: that’s only for whoever runs the site');
  eq(await fails(sam.acc.codes().then((x) => { if (x.length) throw new Error('he sees some'); })), 'it worked', 'or see the codes that have been made');
  const c3 = await ticket();
  eq([(await sneak.acc.enter(c3)).shut, (await sneak.acc.getFile()).text], [false, null], 'until he’s given a code of his own');

  section('Accounts: a code that’s been cancelled, or has run out');
  const c4 = await ticket(), c5 = await ticket();
  await boss.acc.dropCodes([c4]);
  eq(await fails(made({ email: 'm4@example.com', code: c4 })), 'WRONG_CODE', 'one that’s been cancelled doesn’t work');
  await g.put('codes/' + c5.replace('-', ''), { until: Date.now() - 60e3 });
  eq([await fails(made({ email: 'm5@example.com', code: c5 })), (await boss.acc.codes()).find((x) => x.code === c5).old], ['OLD_CODE', true], 'nor does one that’s run out');
  // The rules, not just the page: a phone that skips the page's own checks.
  const forge = async (p, writes) => fails(p.acc.look().then(() => g.fetch('https://firestore.googleapis.com/v1/projects/demo-golf/databases/(default)/documents:commit', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + p.pass }, body: JSON.stringify({ writes }) })).then(async (r) => { if (!r.ok) { const j = await r.json(), e = new Error('no'); e.code = (Array.isArray(j) ? j[0] : j).error.status; throw e; } }));
  const base = 'projects/demo-golf/databases/(default)/documents/', enc = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }]));
  const set = (path, o, mask) => Object.assign({ update: { name: base + path, fields: enc(o) } }, mask ? { updateMask: { fieldPaths: Object.keys(o) } } : {});
  // (their passes, as their phones have them)
  const passes = async (p, email, password) => { const r = await (await g.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword' + key, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json(); p.pass = r.idToken; p.uid = r.localId; return p; };
  await passes(sam, 'sam@example.com', 'let-me-in-1'); await passes(boss, 'pat@example.com', 'runs-the-site');
  await g.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp' + key, Object.assign({}, q, { body: JSON.stringify({ email: 'eve@example.com', password: 'round-the-back', returnSecureToken: true }) }));
  const eve = await passes(phone(), 'eve@example.com', 'round-the-back');
  await fails(eve.acc.signIn('eve@example.com', 'round-the-back'));
  const person = (o) => Object.assign({ v: 1, name: 'Eve', email: 'eve@example.com', sure: false, weekly: false, made: 'now' }, o), took = (c, o, u) => set('codes/' + c.replace('-', ''), Object.assign({ used: (u || eve).uid, who: 'Eve', at: 'now' }, o), true), ev = 'people/' + eve.uid;
  const share = (await sam.acc.makeCode('share', 'look')).code, good = await ticket();
  const past = async (p, w) => forge(p, w).then((x) => (x === 'it worked' ? x : NO === x ? 'no' : x));
  eq([await past(eve, [set(ev, person())]), await past(eve, [set(ev, person({ code: raw }))]), await past(eve, [set(ev, person({ code: raw })), took(raw)]), await past(eve, [set(ev, person({ code: good.replace('-', '') }))]), await past(eve, [set(ev, person({ code: c5.replace('-', '') })), took(c5)]), await past(eve, [set(ev, person({ code: share.replace('-', '') })), took(share)]), await past(eve, [set(ev, person({ code: 'K7QM4XTP' })), took('K7QM4XTP')]),
    await past(eve, [set(ev, person({ code: good.replace('-', ''), family: 'matthew' })), took(good)]), await past(eve, [set(ev, person({ code: good.replace('-', '') })), took(good, { used: sam.uid })]), await past(eve, [set(ev, person({ code: good.replace('-', '') })), took(good, { until: 9e12 })])],
  ['no', 'no', 'no', 'no', 'no', 'no', 'no', 'no', 'no', 'no'], 'the rules won’t make a person without a code, with a used one, without using it up, with one that’s run out, with one for a page, with one nobody made, as one of the site’s own, or while changing anything else about it');
  eq([await past(sam, [set('codes/' + 'A'.repeat(8), { v: 1, kind: 'join', by: sam.uid, from: 'Sam', can: '', made: 'now', until: Date.now() + 1e6, used: '', who: '', at: '' })]), await past(sam, [set('codes/' + 'A'.repeat(8), { v: 1, kind: 'share', by: boss.uid, from: 'Sam', can: 'look', made: 'now', until: Date.now() + 1e6, used: '', who: '', at: '' })]), await past(sam, [set('codes/aaaaaaaa', { v: 1, kind: 'share', by: sam.uid, from: 'Sam', can: 'look', made: 'now', until: Date.now() + 1e6, used: '', who: '', at: '' })]),
    await past(sam, [set('codes/' + 'A'.repeat(8), { v: 1, kind: 'share', by: sam.uid, from: 'Sam', can: 'look', made: 'now', until: Date.now() + 1e11, used: '', who: '', at: '' })]), await past(sam, [set('site/owner', { uid: sam.uid, made: 'now' })]), await past(boss, [set('site/owner', { uid: boss.uid, made: 'again' })]), await past(sam, [{ delete: base + 'site/owner' }]), await past(sam, [{ delete: base + 'codes/' + good.replace('-', '') }]), await past(sam, [set('codes/' + raw, { used: '' }, true)]), await past(boss, [set('codes/' + raw, { used: '' }, true)])],
  Array(10).fill('no'), 'nor let him make a code that lets people in, one in somebody else’s name, one that isn’t one, or one that lasts for years; say that he runs the site; or cancel or bring back somebody else’s');
  eq(await past(eve, [set(ev, person({ code: good.replace('-', '') })), took(good)]), 'it worked', 'and the same thing done properly goes through');
  if (!REAL) {
    g.old = true;
    eq([await fails(boss.acc.runsIt()), await fails(boss.acc.makeCode('join')), await fails(made({ email: 'm6@example.com', code: 'K7QM-4XTP' }))], [NO, NO, 'USED_CODE'], 'before the new rules are published there are no codes, so nobody new gets in from the page');
    eq([await fails(boss.acc.getFile()), await fails(boss.acc.putFile('ok', null)), await fails(boss.acc.change({ name: 'Patrick' })), await fails(sam.acc.friends())], Array(4).fill('it worked'), 'and everybody who’s in carries on');
    g.old = false;
  }
}

// A page shared with somebody else (README, "Sharing a page"), by a code its owner makes.
async function shares() {
  const NO = 'PERMISSION_DENIED';
  await starts();
  section('Accounts: a page shared with somebody else' + (REAL ? ' (on Google’s emulators)' : ''));
  const as = async (name) => { const p = phone(); await p.acc.create({ name, email: name.toLowerCase() + '@pages.example', password: 'play-golf-1', code: await ticket() }); p.uid = p.kept.uid; return p; };
  const ann = await as('Ann'), ben = await as('Ben'), cat = await as('Cat'), at = async (p) => (await p.acc.pages()).map((x) => [x.uid, x.name, x.can]), who = async (p) => (await p.acc.viewers()).map((x) => [x.uid, x.name, x.can]);
  let v = await ann.acc.putFile('ann’s', null);
  eq([await fails(ben.acc.getFile(ann.uid)), await fails(ben.acc.look(ann.uid)), await fails(ben.acc.putFile('x', v, ann.uid)), await at(ben), await who(ann)], ['NOT_SHARED', 'NOT_SHARED', 'NOT_SHARED', [], []], 'nobody sees anybody’s to start with');
  const one = (await ann.acc.makeCode('share', 'look')).code;
  eq([await fails(ann.acc.openPage(one)), await fails(ben.acc.openPage('')), await fails(ben.acc.openPage('K7QM-4XTP')), await fails(ben.acc.openPage(await ticket()))], ['OWN_CODE', 'NO_CODE', 'WRONG_CODE', 'JOIN_CODE'], 'her own code, none, a wrong one and one for a new account each say what’s wrong');
  eq([await ben.acc.openPage(one), await at(ben), await who(ann)], [{ uid: ann.uid, name: 'Ann', can: 'look' }, [[ann.uid, 'Ann', 'look']], [[ben.uid, 'Ben', 'look']]], 'with hers he has her page in his list, and she has him in hers');
  eq([await ben.acc.getFile(ann.uid), await ben.acc.look(ann.uid), (await ben.acc.getFile()).text], [{ text: 'ann’s', sha: v }, v, null], 'and sees it, with his own as it was');
  eq([await fails(ben.acc.putFile('ben was here', v, ann.uid)), (await ann.acc.getFile()).text], ['NOT_SHARED', 'ann’s'], 'but can’t change it, because she only said he could look');
  eq(await fails(ben.acc.sendBalls('x', ann.uid)), 'NOT_SHARED', 'nor send her a ball');
  eq([await fails(cat.acc.openPage(one)), await fails(cat.acc.getFile(ann.uid))], ['USED_CODE', 'NOT_SHARED'], 'the code’s no good to anybody else');
  const ben2 = phone(); await ben2.acc.signIn('ben@pages.example', 'play-golf-1');
  eq([await at(ben2), (await ben2.acc.getFile(ann.uid)).text], [[[ann.uid, 'Ann', 'look']], 'ann’s'], 'his other phone has it too');
  const two = (await ann.acc.makeCode('share', 'change')).code;
  eq([(await ben.acc.openPage(two)).can, await at(ben), await who(ann)], ['change', [[ann.uid, 'Ann', 'change']], [[ben.uid, 'Ben', 'change']]], 'another code lets him change it too');
  v = await ben.acc.putFile('ben helped', v, ann.uid);
  const big = 'x'.repeat(A.PIECE + 5), w = await ben.acc.putFile(big, v, ann.uid);
  eq([(await ann.acc.getFile()).text === big, (await ben.acc.getFile(ann.uid)).text === big, await fails(ann.acc.putFile('from an old one', v)), await ann.acc.look() === w], [true, true, 'CONFLICT', true], 'what he saves is there for her, a big one too, and two people saving at once can’t write over each other');
  v = await ben.acc.putFile('small', w, ann.uid);
  eq([(await g.records()).filter((n) => n.startsWith(`people/${ann.uid}/file/`)), 'n' in ben.kept], [[`people/${ann.uid}/file/0`], false], 'and when it shrinks, the pieces left over go');
  await ben.acc.sendBalls('ben read this', ann.uid);
  eq([(await ann.acc.balls()).text, await ben.acc.balls(), await fails(cat.acc.sendBalls('x', ann.uid)), (await ann.acc.balls()).text], ['ben read this', null, 'NOT_SHARED', 'ben read this'], 'and send her a ball he’s read for her, which nobody else can');

  section('Accounts: what a shared page doesn’t open');
  const peek = (p, from, to, go) => { const x = phone((u, q) => g.fetch(u.split(from).join(to), Object.assign({}, q, { body: String(q.body).split(from).join(to) }))); x.kept = p.kept; return fails(go(x.acc)); };
  eq([await peek(ben, `people/${ben.uid}"`, `people/${ann.uid}"`, (a) => a.fresh()), await peek(ben, `people/${ben.uid}"`, `people/${ann.uid}"`, (a) => a.change({ name: 'Not Ann' })), await peek(ben, `/people/${ben.uid}`, `/people/${ann.uid}`, (a) => a.viewers()), await peek(ben, `/people/${ben.uid}`, `/people/${ann.uid}`, (a) => a.pages()), await fails(cat.acc.stopViewer(ben.uid))], [NO, NO, NO, NO, NO].map((x, i) => (i === 4 ? 'it worked' : x)), 'not her record, with her email in it, nor who else can see hers');
  eq([await who(ann), (await ben.acc.getFile(ann.uid)).text], [[[ben.uid, 'Ben', 'change']], 'small'], 'and nobody else can stop him');
  // Straight past the page: letting himself in, or back in, or in for more than she said.
  const forge = (p, from, to, go) => peek(p, from, to, go);
  const look2 = (await cat.acc.makeCode('share', 'look')).code;
  eq([await forge(ben, '"stringValue":"look"', '"stringValue":"change"', (a) => a.openPage(look2)), await forge(ben, `people/${cat.uid}/viewers`, `people/${boss.kept.uid}/viewers`, (a) => a.openPage(look2)), await forge(ben, `/viewers/${ben.uid}`, `/viewers/${ann.uid}`, (a) => a.openPage(look2)), await fails(ben.acc.getFile(cat.uid))], [NO, NO, NO, 'NOT_SHARED'], 'a code that says look can’t be used for more, for somebody else’s page, or in somebody else’s name');
  eq([await forge(ben, `people/${ben.uid}/sees`, `people/${ann.uid}/sees`, (a) => a.openPage(look2)), await fails(ann.acc.pages().then((x) => { if (x.length) throw new Error('there’s one'); }))], [NO, 'it worked'], 'nor can he put a page in somebody else’s list');
  eq((await ben.acc.openPage(look2)).name, 'Cat', 'and used as it’s meant, it works');
  const cv = await cat.acc.putFile('cat’s', null), wipes = phone((u, q) => (/:commit/.test(u) ? g.fetch(u, Object.assign({}, q, { body: JSON.stringify({ writes: [{ delete: JSON.parse(q.body).writes[0].update.name }] }) })) : g.fetch(u, q)));
  wipes.kept = ben.kept;
  eq([await fails(wipes.acc.putFile('', cv, cat.uid)), (await cat.acc.getFile()).text], ['NOT_SHARED', 'cat’s'], 'somebody who can only look can’t delete it either');

  section('Accounts: stopping, from either side');
  await ann.acc.stopViewer(ben.uid);
  eq([await at(ben), await who(ann), await fails(ben.acc.getFile(ann.uid)), await fails(ben.acc.putFile('x', v, ann.uid)), await fails(ben.acc.openPage(two)), (await ann.acc.getFile()).text], [[[cat.uid, 'Cat', 'look']], [], 'NOT_SHARED', 'NOT_SHARED', 'it worked', 'small'], 'she stops, and he can’t see it any more');
  eq([await fails(ben.acc.getFile(ann.uid)), await forge(ben, '"used"', '"used"', (a) => a.openPage(two).then(() => a.getFile(ann.uid)))], ['NOT_SHARED', 'NOT_SHARED'], 'and the code he used doesn’t let him back in');
  await ben.acc.closePage(cat.uid);
  eq([await at(ben), await who(cat), await fails(ben.acc.getFile(cat.uid))], [[], [], 'NOT_SHARED'], 'he takes one off his own list, and it’s off hers too');

  section('Accounts: deleting one that’s shared');
  await ben.acc.openPage((await ann.acc.makeCode('share', 'change')).code); await ann.acc.openPage((await ben.acc.makeCode('share', 'look')).code); await ann.acc.makeCode('share', 'look');
  await ann.acc.remove('play-golf-1');
  eq([(await g.records()).filter((n) => n.includes(ann.uid)), (await g.records()).filter((n) => n.startsWith('codes/')).length, await at(ben), await who(ben), (await ben.acc.getFile()).text], [[], (await boss.acc.codes()).length + (await ben.acc.codes()).length + (await cat.acc.codes()).length, [], [], null], 'her page, who could see it, whose she could and every code she made go, off his lists too');
}

// People who play together (README, "Playing with other people"): the group, its copies, its games, and who can't.
async function friends() {
  section('Accounts: people who play together' + (REAL ? ' (on Google’s emulators)' : ''));
  await starts();
  const NO = 'PERMISSION_DENIED', as = async (name) => { const p = phone(); await p.acc.create({ name, email: name.toLowerCase() + '@friends.example', password: 'play-golf-1', code: await ticket() }); p.uid = p.kept.uid; return p; };
  const [ray, cam, mo, eve] = [await as('Ray'), await as('Cam'), await as('Mo'), await as('Eve')], copy = (name, text, stamp) => ({ name, stamp: stamp || 's1', text });
  const list = async (p) => (await p.acc.friends()).map((x) => [x.id, x.name, x.stamp]).sort((a, z) => (a[1] < z[1] ? -1 : 1));
  eq([await fails(phone().acc.friends()), await fails(ray.acc.friends()), await fails(ray.acc.games(3)), await fails(ray.acc.share(copy('Ray', 'x')))], ['SIGNED_OUT', 'NO_GROUP', 'NO_GROUP', 'NO_GROUP'], 'nobody’s in a group to start with');
  const gid = await ray.acc.makeGroup(copy('Ray', 'ray’s clubs'));
  eq([/^[A-Za-z0-9]{24}$/.test(gid), ray.acc.me().group === gid, (await g.person(ray.uid)).group === gid, await list(ray)], [true, true, true, [[ray.uid, 'Ray', 's1']]], 'one is made with him in it, and his own record says which');
  eq([await cam.acc.seeGroup(gid), await cam.acc.seeGroup('x'.repeat(24))].map((x) => x && [x.by, x.from, x.out]), [[ray.uid, 'Ray', ''], null], 'someone with the link sees who it’s from, and a wrong one finds nothing');
  const joined = async () => (await ray.acc.friends()).map((x) => x.since), first = await joined();
  await ray.acc.share(copy('Ray', 'ray’s new clubs'));
  eq([/^\d{4}-\d\d-\d\dT/.test(first[0]), await joined()], [true, first], 'when he joined comes with it, and a new copy of his clubs doesn’t change it');
  await ray.acc.share(copy('Ray', 'ray’s clubs'));
  // (not in it yet, but his phone says he is)
  const early = phone(); early.kept = Object.assign({}, cam.kept, { group: gid });
  const GAME = { setup: '{"course":"x"}', p0: ray.uid, n0: 'Ray', c0: '', p1: cam.uid, n1: 'Cam', c1: '' };
  eq([await fails(early.acc.friends()), await fails(early.acc.copies([ray.uid])), await fails(early.acc.games(3)), await fails(early.acc.startGame(Object.assign({}, GAME, { p0: cam.uid }))), await fails(early.acc.give(ray.uid, 'x')), await fails(early.acc.takeOut(ray.uid, ''))], Array(6).fill(NO), 'but until he joins, nobody in it, nothing of theirs and none of their games');
  await cam.acc.joinGroup(gid, copy('Cam', 'cam’s clubs'));
  eq([await list(cam), await cam.acc.copies([ray.uid, mo.uid]), cam.acc.me().group === gid], [[[cam.uid, 'Cam', 's1'], [ray.uid, 'Ray', 's1']], { [ray.uid]: { stamp: 's1', text: 'ray’s clubs' } }, true], 'once he has, he sees who’s in it and the copy of their clubs');
  const cam2 = phone(); await cam2.acc.signIn('cam@friends.example', 'play-golf-1');
  const cam3 = phone(); cam3.kept = Object.assign({}, cam2.kept, { group: null });
  await cam3.acc.change({ weekly: true });
  eq([cam2.acc.me().group === gid, (await g.person(cam.uid)).group === gid, (await cam3.acc.fresh()).group === gid], [true, true, true], 'his other phones know, and one that didn’t can’t take him out of it by changing something else');
  await cam.acc.share(copy('Cam L', 'cam’s new clubs', 's2'));
  eq([await list(ray), (await ray.acc.copies([cam.uid]))[cam.uid].text], [[[cam.uid, 'Cam L', 's2'], [ray.uid, 'Ray', 's1']], 'cam’s new clubs'], 'a new copy of his clubs is there for the rest');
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
}
global.T.wait.push(() => run().then(codes).then(shares).then(friends).catch((err) => ok(false, 'accounts: ' + (err && err.stack || err))));
