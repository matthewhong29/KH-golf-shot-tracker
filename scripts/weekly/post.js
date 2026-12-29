// An email the way mail servers take it, and the talk with Gmail that hands it over (README, "The weekly email").
// Node only, no packages. The job's log is public, so a fault here is only ever a code and the server's
// three-figure number: its words, which can have somebody's address in them, are never kept.
'use strict';
const tls = require('tls');
const crypto = require('crypto');

const GMAIL = { host: 'smtp.gmail.com', port: 465 };
const SLOW = 30000, SLOWER = 120000;       // ms to wait for an answer, and for the one after a whole email has gone over
const WAITS = [5000, 20000, 60000];        // ms before each try again, when it's worth trying again

// code: NO_GMAIL (it couldn't be reached, or the line dropped), SIGN_IN (it won't take the address and the app password),
// BUSY (not now), ADDRESS (not to that address), REFUSED (not this email), MAYBE (the line dropped once the whole email had
// gone over, so it may have been taken). said: the server's number, or 0. again: whether another try could work.
function fault(code, said, again) { return Object.assign(new Error(code), { code, said: said || 0, again: !!again }); }

// Only plain addresses, so nothing typed on the site can add a line to an email or a word to the talk.
const okAddress = (a) => typeof a === 'string' && a.length <= 254 && /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(a);

// ----- The email -----
// Any text at all, in plain letters and lines of up to 76 (quoted-printable).
function plain(text) {
  return String(text).replace(/\r\n?/g, '\n').split('\n').map((line) => {
    const rows = [], bytes = Buffer.from(line, 'utf8');
    let row = '';
    bytes.forEach((b, i) => {
      const as = (b >= 33 && b <= 126 && b !== 61) || (b === 32 && i < bytes.length - 1) ? String.fromCharCode(b) : '=' + b.toString(16).toUpperCase().padStart(2, '0');
      if (row.length + as.length > 75) { rows.push(row + '='); row = ''; }
      row += as;
    });
    return rows.concat(row).join('\r\n');
  }).join('\r\n');
}
// m: { from ({ name, at }), to, subject, html, text, stop (the link that stops them), now }. Both copies are in it, and the
// mail app shows the best one it can.
function compose(m) {
  const line = (k, v) => `${k}: ${String(v).replace(/[^\x20-\x7e]+/g, ' ')}`, edge = 'part-' + crypto.randomUUID();
  const copy = (type, body) => [`--${edge}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: quoted-printable', '', plain(body)];
  return [
    line('From', `"${m.from.name}" <${m.from.at}>`), line('To', m.to), line('Subject', m.subject),
    line('Date', new Date(m.now).toUTCString().replace('GMT', '+0000')), line('Message-ID', `<${crypto.randomUUID()}@${m.from.at.split('@')[1]}>`),
    line('List-Unsubscribe', `<${m.stop}>`), line('Auto-Submitted', 'auto-generated'), line('MIME-Version', '1.0'),
    line('Content-Type', `multipart/alternative; boundary="${edge}"`), '',
    ...copy('text/plain', m.text), ...copy('text/html', m.html), `--${edge}--`, ''
  ].join('\r\n');
}

// ----- The talk with the mail server (SMTP) -----
// One line open at a time. Its answers are numbers ("250-…" lines, then "250 …"), taken in turn.
function dial(sock) {
  const got = [];
  let text = '', wait = null, over = false;
  const give = () => {
    if (!wait || (!got.length && !over)) return;
    const w = wait;
    wait = null; clearTimeout(w.timer);
    if (got.length) w.yes(got.shift()); else w.no(fault('NO_GMAIL', 0, true));
  };
  const end = () => { over = true; give(); };
  sock.on('data', (d) => {
    text += d.toString('latin1');
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n')) {
      const m = /^(\d{3})(?: |\r?$)/.exec(text.slice(0, i));
      if (m) got.push(Number(m[1]));
      text = text.slice(i + 1);
    }
    give();
  });
  sock.on('error', end);
  sock.on('close', end);
  return {
    over: () => over,
    say: (line) => { sock.write(line + '\r\n'); },
    hear: (ms) => new Promise((yes, no) => { wait = { yes, no, timer: setTimeout(() => { wait = null; no(fault('NO_GMAIL', 0, true)); }, ms) }; give(); }),
    hangUp: () => { over = true; sock.destroy(); }
  };
}

// o: { user (the Gmail address it's from), pass (its app password), and for the tests connect (a socket of their own),
// slow, slower and waits }. send(to, email) gives a promise that fails with a fault; done() says goodbye.
function mailer(o) {
  const slow = o.slow || SLOW, slower = o.slower || SLOWER, waits = o.waits || WAITS;
  const connect = o.connect || (() => tls.connect({ host: GMAIL.host, port: GMAIL.port, servername: GMAIL.host }));
  let line = null;

  // Says a line and hears the answer. want: the figure a yes starts with; no: what a flat no means here.
  async function ask(words, want, no) {
    if (words) line.say(words);
    const n = await line.hear(slow);
    if (Math.floor(n / 100) !== want) throw fault(n >= 500 ? no : 'BUSY', n, n < 500);
  }
  async function signIn() {
    line = dial(connect());
    await ask('', 2, 'REFUSED');
    await ask('EHLO [127.0.0.1]', 2, 'REFUSED');
    await ask('AUTH PLAIN ' + Buffer.from(`\0${o.user}\0${o.pass}`, 'utf8').toString('base64'), 2, 'SIGN_IN');
  }
  async function hand(to, email) {
    if (!line || line.over()) await signIn();
    await ask(`MAIL FROM:<${o.user}>`, 2, 'REFUSED');
    await ask(`RCPT TO:<${to}>`, 2, 'ADDRESS');
    await ask('DATA', 3, 'REFUSED');
    line.say(email.replace(/\r\n$/, '').replace(/^\./gm, '..') + '\r\n.');   // (a line with only a dot ends it)
    let n = 0;
    try { n = await line.hear(slower); } catch (e) { throw fault('MAYBE'); }
    if (Math.floor(n / 100) !== 2) throw fault(n >= 500 ? 'REFUSED' : 'BUSY', n, n < 500);
  }
  return {
    async send(to, email) {
      if (!okAddress(to)) throw fault('ADDRESS');
      for (let i = 0; ; i++) {
        try { await hand(to, email); return; } catch (e) {
          if (line) line.hangUp();   // (whatever it was in the middle of, the next one starts afresh)
          line = null;
          if (!e.again || i >= waits.length) throw e;
        }
        await new Promise((go) => setTimeout(go, waits[i]));
      }
    },
    done() { if (line && !line.over()) { line.say('QUIT'); line.hangUp(); } line = null; }
  };
}

module.exports = { GMAIL, okAddress, plain, compose, mailer };
