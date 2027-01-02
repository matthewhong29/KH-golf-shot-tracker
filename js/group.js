/*
 * GolfGroup: people who play together (README, "Playing with other people"). Somebody sends a link, and whoever
 * joins with it can be picked in the game with their own clubs and shots, on one phone or each on their own.
 *
 * js/account.js keeps the group in the database, and firestore.rules says who may do what there. What's inside
 * its records is worked out here:
 *   the link      copyOf, readCopy  the copy of someone's clubs and range shots that the others' phones play
 *   linkTo        cardText, fill    a player's card in a game on several phones, as it goes up after every shot
 *   joinFrom      setupText, readGame, toMatch, merge   the game itself, as the game together on one phone has it
 *                 shotsText, readShots   shots somebody hit on another person's phone
 *                 roundText, readRound   a real round's card somebody else's phone kept for them (js/book.js)
 *
 * Everything that comes from the database was written by somebody else's phone, so nothing in it is taken as it
 * is: only what's known is read, each piece checked, and anything else is left out. There's no DOM in here, so
 * the tests load it (tests/group.test.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./game.js'), require('./week.js'));
  else root.GolfGroup = factory(root.GolfCore, root.GolfGame, root.GolfWeek);
})(typeof self !== 'undefined' ? self : this, function (C, GM, W) {
  'use strict';
  var CLUB = /^(Driver|[2-9]w|[1-7]hy|[1-9]i|PW|GW|AW|SW|LW|\d{2}°)$/;
  var DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{1,2}:\d{2}$/;
  // A shot's numbers, in the order the copy keeps them, so each one is only its value.
  var NUMS = ['carry_yds', 'total_yds', 'ball_speed_mph', 'launch_deg', 'apex_ft', 'landing_deg', 'hang_time_s', 'curve_ft', 'offline_ft', 'club_speed_mph', 'smash_factor', 'spin_rpm', 'launch_dir_deg'];
  // A ball that's sent home to whoever hit it has these after the rest: why it went where it did. Nobody else is sent them.
  var HIS = NUMS.concat(['spin_axis_deg', 'club_path_deg', 'attack_angle_deg']);
  var SHOTS = 1200, TEXT = 240000, NAME = 40;   // the most a copy holds (firestore.rules: 250,000 characters)
  var SEATS = 4, CARD = 20000;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function obj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function parse(text) { try { return JSON.parse(text); } catch (e) { return null; } }
  function words(v, most) { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : ''; }
  function whole(v, a, b) { return isNum(v) && Math.floor(v) === v && v >= a && v <= b; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  // ----- The link -----
  // The group's name goes in the address's # part, which never reaches the site.
  var GID = /^[A-Za-z0-9]{24}$/;
  function linkTo(base, gid) { return String(base).replace(/[?#].*$/, '') + '#join=' + gid; }
  // { gid ('' when the link was cut short), rest: what else was in there }, or null when it isn't one.
  function joinFrom(hash) {
    var gid = null;
    var rest = String(hash || '').replace(/^#/, '').split('&').filter(function (p) {
      var m = /^join=(.*)$/.exec(p);
      if (!m) return true;
      gid = GID.test(m[1]) ? m[1] : '';
      return false;
    }).filter(Boolean).join('&');
    return gid === null ? null : { gid: gid, rest: rest };
  }

  // ----- The copy of someone's clubs and shots -----
  // d: { clubs (their names), hand ('L' or 'R'), equipment, chart (the yardage chart, as his file has it), index
  // (his handicap index), sessions, weeks (his scores in the week's challenge: js/week.js, weeksOf) }. Only what the
  // game plays with, and how his weeks went: not his goals, his notes, his rounds or what makes of clubs they are.
  // The newest sessions first, back to about 1,200 balls: the game goes by his latest 250, and further back only
  // for a club he hasn't hit lately.
  function copyOf(d) {
    var clubs = {}, loft = {}, bag = (d.equipment && d.equipment.bag) || {}, out = [], n = 0;
    Object.keys(d.clubs || {}).forEach(function (c) { if (CLUB.test(c)) clubs[c] = words(d.clubs[c], NAME); });
    Object.keys(obj(bag) ? bag : {}).forEach(function (c) { if (CLUB.test(c)) loft[c] = bag[c] && isNum(bag[c].loft_deg) ? bag[c].loft_deg : null; });
    var all = list(d.sessions).filter(function (s) { return s && DAY.test(s.date || '') && C.sessionShots(s).length; }).sort(C.compareSessions).reverse();
    for (var i = 0; i < all.length && n < SHOTS; i++) {
      var rows = C.sessionShots(all[i]).filter(function (x) { return CLUB.test(x.club || ''); }).slice(0, SHOTS - n).map(function (x) { return rowOf(x); });
      if (!rows.length) continue;
      n += rows.length;
      out.push([all[i].date, words(C.shortDevice(all[i].device), 30), rows]);
    }
    var body = { v: 1, hand: d.hand === 'L' ? 'L' : 'R', index: isNum(d.index) ? d.index : null, clubs: clubs, loft: loft, chart: chartFor(d.chart), weeks: list(d.weeks), sessions: out }, text = JSON.stringify(body);
    while (text.length > TEXT && out.length > 1) { out.pop(); text = JSON.stringify(body); }
    return text;
  }
  // [time, club, 0 for a full swing (1 for a part one, or how long: "9:00"), its numbers…], with no empty ones at the end. keys: NUMS, or HIS
  function rowOf(x, keys) {
    var row = [TIME.test(x.time || '') ? x.time : 0, x.club, C.SWING_LENGTHS.indexOf(x.swing) >= 0 ? x.swing : x.partial === true ? 1 : 0].concat((keys || NUMS).map(function (k) { return isNum(x[k]) ? x[k] : null; }));
    while (row[row.length - 1] === null) row.pop();
    return row;
  }
  function shotOf(row, id, keys) {
    if (!Array.isArray(row) || !CLUB.test(row[1])) return null;
    var x = { id: id, time: TIME.test(row[0] || '') ? row[0] : null, club: row[1] };
    (keys || NUMS).forEach(function (k, i) { x[k] = isNum(row[3 + i]) ? row[3 + i] : null; });
    if (C.SWING_LENGTHS.indexOf(row[2]) >= 0) { x.swing = row[2]; x.partial = true; } else if (row[2]) x.partial = true;
    return x;
  }
  function chartFor(raw) {
    var c = C.yardageChart(raw);
    if (c) delete c.source;   // (written to him: "your clubs")
    return c;
  }
  // Read back: { clubs, equipment, yardage_chart, index, sessions }, shaped like a data file, with weeks (js/week.js,
  // readWeeks; null from a page that didn't send them), or null when it isn't one.
  function readCopy(text) {
    var d = typeof text === 'string' ? parse(text) : null, clubs = {}, bag = {}, n = 0;
    if (!obj(d) || d.v !== 1) return null;
    Object.keys(obj(d.clubs) ? d.clubs : {}).forEach(function (c) { if (CLUB.test(c) && words(d.clubs[c], NAME)) clubs[c] = words(d.clubs[c], NAME); });
    Object.keys(obj(d.loft) ? d.loft : {}).forEach(function (c) { if (CLUB.test(c)) bag[c] = { model: '', loft_deg: isNum(d.loft[c]) && d.loft[c] > 0 && d.loft[c] < 80 ? d.loft[c] : null }; });
    var sessions = list(d.sessions).filter(function (s) { return Array.isArray(s) && DAY.test(s[0] || ''); }).map(function (s, i) {
      var id = s[0] + '-copy-' + ('00' + (999 - i)).slice(-3);   // (two on one day stay in the order he hit them)
      var shots = list(s[2]).map(function (r, k) { return shotOf(r, id + '-' + k); }).filter(function (x) { return x && n++ < SHOTS; });
      return { id: id, date: s[0], device: words(s[1], 30), shot_level_data: true, shots: shots };
    }).filter(function (s) { return s.shots.length; }).sort(C.compareSessions);
    return { clubs: clubs, equipment: { hand: d.hand === 'L' ? 'L' : 'R', bag: bag }, yardage_chart: chartFor(d.chart), index: isNum(d.index) && d.index > -20 && d.index < 60 ? d.index : null, sessions: sessions, weeks: Array.isArray(d.weeks) ? W.readWeeks(d.weeks) : null };
  }
  // A short name for a text, so a copy is only sent, or fetched, when it's changed.
  function stampOf(text) {
    var a = 0xdeadbeef, b = 0x41c6ce57, s = String(text);
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  // ----- A player's card in a game on several phones -----
  // Only what the others' pages show: each hole's strokes, whether it's finished, and the two contests' numbers
  // (closest to the pin, the longest drive). { t: when, on: the hole he's on, h: [{ n, s: strokes, d: done, k:
  // picked up, p: penalty strokes, pin: ft, far: yds, to: yds from the ball to the pin, at: where the ball is }] }
  function holesOf(round) {
    return round.cards.filter(function (c) { return c.done || c.strokes; }).map(function (c) {
      var h = { n: c.n, s: c.done ? c.score : c.strokes }, pin = GM.pinOf(c), far = GM.driveOf(c), last = c.shots[c.shots.length - 1];
      if (c.done) h.d = 1;
      if (c.picked) h.k = 1;
      if (c.penalties) h.p = c.penalties;
      if (isNum(pin)) h.pin = Math.round(pin * 10) / 10;
      if (isNum(far)) h.far = Math.round(far * 10) / 10;
      if (!c.done && last && isNum(last.left)) { h.to = Math.round(last.left); h.at = last.at || last.lie; }
      return h;
    });
  }
  function cardText(round, on, now) { return JSON.stringify({ t: now || 0, on: on || 0, h: holesOf(round) }); }
  function readCard(text) {
    var d = typeof text === 'string' && text.length <= CARD ? parse(text) : null, seen = {};
    if (!obj(d)) return { t: 0, on: 0, h: [] };
    return { t: isNum(d.t) && d.t > 0 ? d.t : 0, on: whole(d.on, 1, 18) ? d.on : 0, h: list(d.h).filter(function (h) {
      var good = obj(h) && whole(h.n, 1, 18) && !seen[h.n] && whole(h.s, h.d ? 1 : 0, 20);
      if (good) seen[h.n] = true;
      return good;
    }).map(function (h) {
      var o = { n: h.n, s: h.s };
      if (h.d) o.d = 1;
      if (h.k) o.k = 1;
      if (whole(h.p, 1, 20)) o.p = h.p;
      if (isNum(h.pin) && h.pin >= 0 && h.pin < 400) o.pin = h.pin;
      if (isNum(h.far) && h.far > 0 && h.far < 500) o.far = h.far;
      if (!h.d && isNum(h.to) && h.to >= 0 && h.to < 1000) o.to = h.to;
      if (!h.d && typeof h.at === 'string' && Object.prototype.hasOwnProperty.call(GM.LIE_WORDS, h.at)) o.at = h.at;
      return o;
    }) };
  }
  function finished(round) { return round.cards.filter(function (c) { return c.done; }).length; }
  // A card written on his round here (another phone's): the holes, with a first shot that says the same about the
  // two contests as the one he hit. mine: this phone plays him too, so only holes he's finished elsewhere are taken
  // (where the ball is on one he hasn't isn't on a card, so that's played from its tee). True when it changed anything.
  function fill(round, text, mine) {
    var c = readCard(text), was = JSON.stringify(holesOf(round)), by = {};
    c.h.forEach(function (h) { by[h.n] = h; });
    round.cards.forEach(function (card) {
      var h = by[card.n] || (mine ? null : { s: 0 });   // (a hole that isn't on it: not begun, or a shot he took back)
      if (!h || (mine && (card.done || !h.d))) return;
      var done = !!h.d && h.s <= GM.MAX_OVER * card.par, x = null;
      if (mine && card === round.cards[round.idx]) round.ball = null;   // (the ball he was playing here was on this one)
      Object.assign(card, { strokes: h.s, penalties: h.p || 0, done: done, score: done ? h.s : null, picked: done && !!h.k, shots: [] });
      if (card.par === 3 && isNum(h.pin)) x = { made: 1, lie: 'green', result: h.pin === 0 ? 'holed' : 'ok', pinFt: h.pin, penalty: 0 };
      else if (card.par > 3 && isNum(h.far)) x = { made: 1, lie: 'fairway', result: 'ok', from: [0, 0], to: [h.far, 0], penalty: 0 };
      else if (h.s) x = { made: 1, lie: h.at || 'rough', result: 'ok', penalty: 0 };
      if (x) card.shots.push(x);
      if (x && !done && isNum(h.to)) Object.assign(x, { left: h.to, at: h.at || '' });
    });
    return JSON.stringify(holesOf(round)) !== was;
  }
  // Where a player is: { kind: 'none' (not started), 'tee' (on hole n's), 'on' (part way through it), 'next'
  // (finished n, and not on the next yet), 'done' or 'out' (stopped), n, s: strokes on it, to, at, played, toPar }.
  function where(p) {
    var cards = p.round.cards, done = cards.filter(function (c) { return c.done; }), base = { played: done.length, toPar: done.reduce(function (t, c) { return t + c.score - c.par; }, 0) };
    var by = function (n) { return cards.filter(function (c) { return c.n === n; })[0]; }, cur = by(p.at), going = cards.filter(function (c) { return !c.done && c.strokes; })[0];
    if (p.out) return Object.assign({ kind: 'out' }, base);
    if (done.length === cards.length) return Object.assign({ kind: 'done' }, base);
    if (going) { var last = going.shots[going.shots.length - 1] || {}; return Object.assign({ kind: 'on', n: going.n, s: going.strokes, to: isNum(last.left) ? Math.round(last.left) : null, at: last.at || last.lie || '' }, base); }
    if (cur && !cur.done) return Object.assign({ kind: 'tee', n: cur.n }, base);
    if (done.length) return Object.assign({ kind: 'next', n: done[done.length - 1].n }, base);
    return Object.assign({ kind: 'none' }, base);
  }
  function whereSays(w) {
    if (w.kind === 'none') return 'Hasn’t started yet';
    if (w.kind === 'done') return 'Finished';
    if (w.kind === 'out') return w.played ? 'Stopped after ' + plural(w.played, 'hole') : 'Isn’t playing';
    if (w.kind === 'tee') return 'On the tee at hole ' + w.n;
    if (w.kind === 'next') return 'Finished hole ' + w.n;
    var left = w.at === 'green' ? 'on the green' : isNum(w.to) ? plural(w.to, 'yd') + ' to go' : '';
    return 'Hole ' + w.n + ', ' + plural(w.s, 'stroke') + (left ? ', ' + left : '');
  }
  // How long since his phone last said anything, once it's long enough to wonder: '' or "20 min ago".
  function agoSays(then, now) {
    var min = Math.round((now - then) / 60000);
    if (!then || min < 5) return '';
    if (min < 60) return min + ' min ago';
    if (min < 1440) { var h = Math.round(min / 60); return h === 1 ? 'an hour ago' : h + ' hours ago'; }
    var d = Math.round(min / 1440);
    return d === 1 ? 'a day ago' : d + ' days ago';
  }

  // ----- A game on several phones -----
  // Its record has whose phone plays each player, their names and their cards (firestore.rules), and the rest of it
  // as one text: the course, the tees, the holes, the pins, the strokes given, and who each player is on the page
  // that started it ('u-' and their uid), because one phone can play two of them.
  function setupText(o) {
    return JSON.stringify({ course: o.course, tee: o.tee, label: o.label || '', game: o.game === 'skins' ? 'skins' : 'stroke', holes: o.holes, seed: o.seed, easy: !!o.easy, strokes: o.strokes, who: o.who });
  }
  // The record to start one. players: [{ uid (whose phone plays them), id (who they are), name, strokes }], in the
  // order they tee off.
  function startOf(o) {
    var d = { setup: setupText(Object.assign({}, o, { strokes: o.players.map(function (p) { return p.strokes; }), who: o.players.map(function (p) { return p.id; }) })) };
    o.players.forEach(function (p, i) { d['p' + i] = p.uid; d['n' + i] = words(p.name, NAME); d['c' + i] = ''; d['x' + i] = false; });
    return d;
  }
  // A record, checked over: { id, by, made, over, course, tee, label, game, holes, seed, easy, seats: [{ i, uid,
  // who, name, strokes, card, out }] }, or null when this page can't play it. course(id) gives a scorecard.
  var WHO = /^[\w-]{1,140}$/;
  function readGame(rec, course) {
    var s = rec && typeof rec.setup === 'string' ? parse(rec.setup) : null, c = obj(s) && typeof s.course === 'string' ? course(s.course) : null, seats = [], seen = {};
    if (!c || typeof rec.id !== 'string' || !c.tees.some(function (t) { return t.id === s.tee; }) || !isNum(s.seed)) return null;
    var holes = list(s.holes).filter(function (n) { var good = c.holes.some(function (h) { return h.n === n; }) && !seen[n]; seen[n] = true; return good; });
    if (!holes.length || holes.length !== list(s.holes).length) return null;
    for (var i = 0; i < SEATS; i++) {
      if (typeof rec['p' + i] !== 'string' || !rec['p' + i]) continue;
      seats.push({ i: i, uid: rec['p' + i], who: WHO.test(list(s.who)[i] || '') ? s.who[i] : 'u-' + rec['p' + i], name: words(rec['n' + i], NAME),
        strokes: whole(list(s.strokes)[i], 0, 108) ? s.strokes[i] : 0, card: typeof rec['c' + i] === 'string' ? rec['c' + i] : '', out: rec['x' + i] === true });
    }
    if (seats.length < 2) return null;
    return { id: rec.id, by: String(rec.by || ''), made: typeof rec.made === 'string' && DAY.test(rec.made.slice(0, 10)) ? rec.made : '', over: rec.over === true, course: c.id, tee: s.tee, label: words(s.label, 24),
      game: s.game === 'skins' ? 'skins' : 'stroke', holes: holes, seed: s.seed, easy: s.easy === true, seats: seats };
  }
  // The game as a game together on one phone has it (js/app.js, "Playing together"), so the same sums and pages
  // work for both. on: what makes it one on several phones. Each player also has: i, his place in the record; uid;
  // here: this phone plays him (his place has this account's uid); out: he's stopped; at: the hole he's on; t: when
  // his phone last said so; sent: his card as the record last had it; and for one played here, was: his card when
  // it was last looked at, and due: it's changed since, so it has to go up. who(seat) gives { id, name, hand } as
  // this page knows him.
  function toMatch(g, uid, course, who) {
    var day = g.made.slice(0, 10) || null;
    var m = { v: 1, on: { id: g.id, by: g.by, made: g.made, begun: false }, started: day, course: g.course, tee: g.tee, label: g.label, game: g.game, hole: 0, ready: null, over: false };
    m.players = g.seats.map(function (s) {
      var w = who(s), here = s.uid === uid, p = { id: w.id, name: w.name, hand: w.hand === 'L' ? 'L' : 'R', strokes: s.strokes, i: s.i, uid: s.uid, here: here, out: s.out, at: 0, t: 0, sent: '', was: '', due: false };
      p.round = Object.assign(GM.newRound(course, { tee: g.tee, holes: g.holes, mode: 'swing', easy: g.easy, date: day, seed: g.seed }), { v2: 2, label: g.label });
      return p;
    });
    m.order = m.players.map(function (p, i) { return i; }).sort(function (a, b) { return (m.players[b].here ? 1 : 0) - (m.players[a].here ? 1 : 0) || a - b; });
    m.players.forEach(function (p) { if (p.here) p.was = here(p); });
    merge(m, g);
    m.hole = holeNow(m);
    return m;
  }
  // The first hole somebody on this phone still has to finish (the last, once they all have).
  function holeNow(m) {
    var n = m.players[0].round.cards.length, mine = m.players.filter(function (p) { return p.here && !p.out; });
    for (var i = 0; i < n; i++) if (mine.some(function (p) { return !p.round.cards[i].done; })) return i;
    return n - 1;
  }
  // What's new in the record, taken into the game. A player on another phone is as his card says. One on this phone
  // is as he is here, unless he's played on somewhere else (his computer, say): then holes finished there are taken,
  // and the hole he was on here goes on from there. → { news: anything the page shows, mine: a card of this phone's }
  function merge(m, g) {
    var out = { news: false, mine: false };
    g.seats.forEach(function (s) {
      var p = m.players.filter(function (q) { return q.i === s.i; })[0];
      if (!p || p.uid !== s.uid) return;
      if (p.out !== s.out) { p.out = s.out; out.news = true; }
      if (s.card === p.sent) return;
      var c = readCard(s.card), done = c.h.filter(function (h) { return h.d; }).length;
      if (p.here) {
        // (something he's done here hasn't gone up yet: his card here stands, unless the other phone's is further on.
        // It may be since the last look, when what's come in was asked for before his last card went up)
        note(p);
        if (p.due && done <= finished(p.round)) return;
        if (fill(p.round, s.card, true)) out.news = out.mine = true;
        if (!p.due) p.at = c.on || p.at;
        p.sent = s.card;
        p.was = here(p);
        return;
      }
      if (fill(p.round, s.card) || p.at !== c.on) out.news = true;
      Object.assign(p, { at: c.on, t: c.t, sent: s.card });
    });
    if (g.over && !m.over) { m.over = m.ended = true; out.news = true; }
    if (!m.over && allDone(m)) { m.over = true; out.news = true; }
    if (out.mine && !m.over) { m.hole = Math.max(m.hole, holeNow(m)); m.ready = null; }
    return out;
  }
  // This phone's own cards, on their way up. They're sent when something's done here, never because the record's
  // different: two phones of his with the game open would go on writing over each other.
  function here(p) { return JSON.stringify([p.at || 0, holesOf(p.round)]); }
  // Notes what's changed on them since the last look. True when there's something to send.
  function note(p) { var now = here(p); if (now !== p.was) { p.was = now; p.due = true; } }
  function touch(m) {
    m.players.forEach(function (p) { if (p.here) note(p); });
    return m.players.some(function (p) { return p.here && p.due; });
  }
  // What to send: [{ i: his place, text: his card, was }], each on its own (firestore.rules), and one that's gone.
  function outbox(m, now) { return m.players.filter(function (p) { return p.here && p.due; }).map(function (p) { return { i: p.i, text: cardText(p.round, p.at, now), was: p.was }; }); }
  function wentUp(m, x) { m.players.forEach(function (p) { if (p.i !== x.i) return; p.sent = x.text; if (p.was === x.was) p.due = false; }); }
  // Everyone still in it has finished every hole.
  function allDone(m) { var live = m.players.filter(function (p) { return !p.out; }); return live.length > 0 && live.every(function (p) { return p.round.cards.every(function (c) { return c.done; }); }); }
  // The game without anyone who's stopped, for the sums (the same players, and the order they play in).
  function live(m) {
    if (!m.players.some(function (p) { return p.out; })) return m;
    var keep = m.players.map(function (p, i) { return i; }).filter(function (i) { return !m.players[i].out; });
    return Object.assign({}, m, { players: keep.map(function (i) { return m.players[i]; }), order: m.order.filter(function (i) { return keep.indexOf(i) >= 0; }).map(function (i) { return keep.indexOf(i); }) });
  }
  // How long until the next look at a game he's watching, by how long he's been waiting for something new (ms).
  function wait(ms, playing) { return playing ? 15000 : ms < 180000 ? 6000 : ms < 900000 ? 15000 : 60000; }

  // ----- Shots somebody hit on this phone, sent to them -----
  // shots: as the page keeps the ones it's read off a launch monitor: [{ date, r: the numbers, part }]
  function shotsText(shots) { return JSON.stringify({ v: 1, shots: shots.map(function (x) { return [x.date].concat(rowOf(Object.assign({}, x.r, x.part ? { partial: true } : {}), HIS)); }) }); }
  function readShots(text) {
    var d = typeof text === 'string' ? parse(text) : null;
    return !obj(d) || d.v !== 1 ? [] : list(d.shots).slice(0, 600).map(function (row) {
      var x = Array.isArray(row) && DAY.test(row[0] || '') ? shotOf(row.slice(1), '', HIS) : null;
      if (!x || !(x.carry_yds > 0)) return null;
      var r = { time: x.time, club: x.club };
      HIS.forEach(function (k) { if (x[k] !== null) r[k] = x[k]; });
      return { date: row[0], r: r, part: !!x.partial };
    }).filter(Boolean);
  }

  // ----- A real round's card kept on this phone for them, sent the same way -----
  // What a round is, is js/book.js's to say: round is its cardOf's, and so is read, which takes nothing as it is.
  var ROUND = 60000;
  function roundText(round) { return JSON.stringify({ v: 1, round: round }); }
  function readRound(text, read) {
    var d = typeof text === 'string' && text.length <= ROUND ? parse(text) : null;
    return obj(d) && d.v === 1 && obj(d.round) ? read(d.round) : null;
  }
  // What it is that somebody's sent: 'shots', 'round', or '' for anything else (from a newer page than this, say).
  function kindOf(text) {
    var d = typeof text === 'string' ? parse(text) : null;
    return !obj(d) || d.v !== 1 ? '' : Array.isArray(d.shots) ? 'shots' : obj(d.round) ? 'round' : '';
  }

  return { linkTo: linkTo, joinFrom: joinFrom, copyOf: copyOf, readCopy: readCopy, stampOf: stampOf, cardText: cardText, readCard: readCard, fill: fill, where: where, whereSays: whereSays, agoSays: agoSays,
    setupText: setupText, startOf: startOf, readGame: readGame, toMatch: toMatch, merge: merge, holeNow: holeNow, touch: touch, outbox: outbox, wentUp: wentUp, allDone: allDone, live: live, wait: wait, shotsText: shotsText, readShots: readShots, roundText: roundText, readRound: readRound, kindOf: kindOf, SEATS: SEATS, NUMS: NUMS };
});
