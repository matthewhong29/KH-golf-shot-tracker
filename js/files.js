/* The H Golf: shots from a file a launch monitor's app saved (README, "Shots from a file"). Every app lays its
   own out: a title or two at the top or none, the clubs in a column or a block each, units in the names or in a
   row under them, left and right as a letter or a minus. So nothing goes by which app it came from: each column's
   found by the name at its head (C.columnsOf, the same as pasted rows), and what the file doesn't say, like the
   unit, is worked out from the shots themselves and shown to him before they're added. What it can't tell, it
   asks or leaves out; it never makes a number up.
   open() gets a file's rows, a CSV's or an Excel sheet's, and read() the shots in them. No DOM, so the tests
   load it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GolfFiles = factory(root.GolfCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  var MOST = 3000;          // shots at once: the newest ones, when a file has more
  var ROWS = 12000;         // rows looked at in a file
  var BIG = 8e6;            // bytes: a file of shots is a few KB
  var ROOM = 4e7;           // and the most any piece of an Excel file can open out to
  var RAD = Math.PI / 180;

  // ----- The file itself -----
  // What kind of file its first bytes say it is: 'text' or 'zip' (what Excel's are), or one that can't be read.
  function kindOf(b) {
    function starts() { return Array.prototype.every.call(arguments, function (x, i) { return b[i] === x; }); }
    if (!b || !b.length) return 'empty';
    if (b.length > BIG) return 'big';
    if (starts(0x50, 0x4b, 3, 4)) return 'zip';
    if (starts(0xd0, 0xcf, 0x11, 0xe0)) return 'excel';
    if (starts(0x25, 0x50, 0x44, 0x46)) return 'pdf';
    if (starts(0xff, 0xd8, 0xff) || starts(0x89, 0x50, 0x4e, 0x47) || starts(0x47, 0x49, 0x46, 0x38) || /^(?:RIFF.{4}WEBP|.{4}ftyp(?:hei|hev|mif1|msf1|avif))/.test(String.fromCharCode.apply(null, b.subarray(0, 12)))) return 'pic';
    var t = decode(b), odd = 0, n = Math.min(t.length, 4000);
    for (var i = 0; i < n; i++) { var c = t.charCodeAt(i); if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 0xfffd) odd++; }
    if (odd > n * 0.02) return 'other';
    if (!t.trim()) return 'empty';
    return /^\s*[{[]\s*["{[]/.test(t) ? 'json' : 'text';
  }
  // Its words: most are UTF-8, but Windows programs still write the older two.
  function decode(b) {
    function as(name, strict) { return new TextDecoder(name, { fatal: !!strict }).decode(b); }
    if (b[0] === 0xff && b[1] === 0xfe) return as('utf-16le');
    if (b[0] === 0xfe && b[1] === 0xff) return as('utf-16be');
    var n = Math.min(b.length, 400), z = [0, 0];
    for (var i = 0; i < n; i++) if (!b[i]) z[i % 2]++;
    if (z[1] > n * 0.3) return as('utf-16le');
    if (z[0] > n * 0.3) return as('utf-16be');
    try { return as('utf-8', true); } catch (e) { return as('windows-1252'); }
  }
  // Why one can't be read, for him.
  var CANT = {
    empty: 'There’s nothing in it.',
    excel: 'It’s an Excel file this can’t open. Save it as a CSV and pick that one.',
    zip: 'It’s a zip file. Open it, and pick the CSV that’s inside.',
    numbers: 'It’s a Numbers file, which this can’t open. In Numbers, export it as a CSV and pick that one.',
    pdf: 'It’s a PDF, and those can’t be read. If the app can save a CSV, pick that one.',
    pic: 'It’s a picture. Photos and screenshots go in with “Add shots from photos”.',
    shut: 'It wouldn’t open. If it’s in an email or online, save it on this device first.',
    big: 'It’s too big to be a list of shots.',
    other: 'It isn’t a list of shots. Look for a CSV: most launch monitor apps can save one.',
    json: 'It isn’t a list of shots. If it’s a copy of this tracker, it goes in Data & backup.',
    nohead: 'The top of the list has to say what each column is, like Club, Carry and Ball speed, and this one doesn’t.',
    noshots: 'It has the names of the columns, but no shots under them with a carry.'
  };
  // A file's rows of cells: { rows }, or { cant: why }.
  function open(b, name) {
    var kind = kindOf(b);
    if (kind === 'text') return Promise.resolve({ rows: rowsOf(decode(b)) });
    if (kind !== 'zip') return Promise.resolve({ cant: kind });
    return Promise.resolve(b).then(sheets).catch(function () { return { cant: 'excel' }; }).then(function (x) { return x.cant === 'zip' && /\.numbers$/i.test(name || '') ? { cant: 'numbers' } : x; });
  }

  // Text as rows of cells. A cell in quotes can hold the comma, and even a new line.
  function split(t, delim) {
    var rows = [], row = [], cur = '', q = false, i, c;
    for (i = 0; i < t.length; i++) {
      c = t[i];
      if (q) { if (c !== '"') cur += c === '\n' ? ' ' : c; else if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else if (c === '"' && !cur.trim()) { q = true; cur = ''; }
      else if (c === delim || c === '\n') { row.push(cur.trim()); cur = ''; if (c === '\n') { rows.push(row); row = []; } }
      else cur += c;
    }
    row.push(cur.trim());
    rows.push(row);
    return rows.filter(filled);
  }
  function filled(r) { return r.some(function (x) { return x; }); }
  // What's between the cells is whatever makes a row of names out of the lines at the top.
  function rowsOf(text) {
    var t = String(text).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' '), said = /^\s*sep=(.)[ \t]*\n/i.exec(t), top, best = 0, delim = ',';
    if (said) return split(t.slice(said[0].length), said[1]);
    top = t.split('\n').slice(0, 80).join('\n');
    [',', '\t', ';', '|'].forEach(function (d) {
      split(top, d).forEach(function (r) { var h = C.columnsOf(r), n = h ? h.filter(function (c) { return c.field; }).length : 0; if (n > best) { best = n; delim = d; } });
    });
    return split(t, delim);
  }

  // ----- Excel's own files (.xlsx): a zip, with a little XML for each sheet -----
  function sheets(b) {
    var view = new DataView(b.buffer, b.byteOffset, b.byteLength), has = {}, i = b.length - 22, n, p, name, strings = [];
    while (i > 0 && view.getUint32(i, true) !== 0x06054b50) i--;
    if (i <= 0) return Promise.reject(new Error('cut short'));
    for (n = view.getUint16(i + 10, true), p = view.getUint32(i + 16, true); n-- && view.getUint32(p, true) === 0x02014b50;) {
      name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + view.getUint16(p + 28, true)));
      has[name] = { packed: view.getUint16(p + 10, true), size: view.getUint32(p + 20, true), at: view.getUint32(p + 42, true) };
      p += 46 + view.getUint16(p + 28, true) + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    }
    // one of its pieces, as words, with no prefixes on its tags (some programs put one on every tag)
    function piece(file) {
      var e = has[file], from = e && e.at + 30 + view.getUint16(e.at + 26, true) + view.getUint16(e.at + 28, true), bytes = e && b.subarray(from, from + e.size);
      if (!e) return Promise.resolve('');
      if (!e.packed) return Promise.resolve(bare(new TextDecoder().decode(bytes)));
      var from2 = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), words = new TextDecoder(), t = '';
      return (function more() {
        return from2.read().then(function (x) {
          if (x.done) return bare(t + words.decode());
          t += words.decode(x.value, { stream: true });
          if (t.length > ROOM) throw new Error('big');
          return more();
        });
      })();
    }
    function bare(x) { return x.replace(/<(\/?)[a-z]\w*:/gi, '<$1'); }
    if (!has['xl/workbook.xml']) return Promise.resolve({ cant: 'zip' });
    return Promise.all(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].map(piece)).then(function (x) {
      var where = {}, list = [];
      (x[1].match(/<Relationship\s[^>]*>/g) || []).forEach(function (r) { where[attr(r, 'Id')] = attr(r, 'Target').replace(/^\/?(?:xl\/)?/, 'xl/'); });
      (x[0].match(/<sheet\s[^>]*>/g) || []).forEach(function (s) { var to = where[attr(s, 'id')]; if (has[to] && !/hidden/i.test(attr(s, 'state'))) list.push({ name: attr(s, 'name'), file: to }); });
      strings = (x[2].match(/<si(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/si>)/g) || []).map(inside);
      return Promise.all(list.map(function (s) { return piece(s.file); })).then(function (xml) {
        // (a sheet's name can be its club, so it's a line over its rows)
        return { rows: [].concat.apply([], xml.map(function (t, k) { var r = sheet(t, strings); return r.length && list.length > 1 ? [[list[k].name]].concat(r) : r; })) };
      });
    });
  }
  function attr(tag, name) { var m = new RegExp('\\s(?:\\w+:)?' + name + '="([^"]*)"').exec(tag); return m ? plain(m[1]) : ''; }
  function plain(x) {
    var KNOWN = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' };
    return x.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, function (all, d, h, w) { return d || h ? String.fromCodePoint(parseInt(d || h, d ? 10 : 16)) : KNOWN[w] || all; });
  }
  // The words in a cell, whose letters can be in several pieces.
  function inside(x) { return (x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(function (t) { return plain(t.replace(/<[^>]*>/g, '')); }).join(''); }
  function sheet(xml, strings) {
    return (xml.match(/<row(?:\s[^>]*)?>[\s\S]*?<\/row>/g) || []).map(function (r) {
      var row = [], m, rx = /<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g;
      while ((m = rx.exec(r))) {
        var at = /^[A-Z]+/.exec(attr(m[1] || '', 'r')), type = attr(m[1] || '', 't'), v = (/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(m[2] || '') || ['', ''])[1];
        var i = at ? at[0].split('').reduce(function (n, l) { return n * 26 + l.charCodeAt(0) - 64; }, 0) - 1 : row.length;
        if (i > 400) continue;
        while (row.length < i) row.push('');
        row[i] = (type === 's' ? strings[+v] || '' : type === 'inlineStr' ? inside(m[2] || '') : type === 'e' ? '' : type || !isFinite(+v) || v === '' ? plain(v) : String(+(+v).toFixed(6))).replace(/\s+/g, ' ').trim();
      }
      return row;
    }).filter(filled);
  }

  // ----- When -----
  var MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function day(y, m, d) {
    if (y < 100) y += 2000;
    var t = new Date(y, m - 1, d);
    return y >= 2000 && y < 2100 && t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? y + '-' + two(m) + '-' + two(d) : '';
  }
  // The day and the time in some words: { date, time (HH:MM), at (HHMMSS, for the order they were hit) }, each ''
  // when it isn't there. order: 'dm' when the file writes the day before the month (dayFirst).
  function whenIn(text, order) {
    var s = ' ' + String(text == null ? '' : text).trim() + ' ', m, t, date = '', out = { date: '', time: '', at: '' };
    function month(x) { return MON.split('|').indexOf(x.toLowerCase()) + 1; }
    function clock(h, mi, sec) { return { date: out.date, time: two(h) + ':' + two(mi), at: two(h) + two(mi) + two(sec) }; }
    // a number of its own: how Excel keeps a day (since 1900) or a time (part of one), or the seconds since 1970, or thousandths
    if ((m = /^\s(\d{5}(?:\.\d+)?|0?\.\d+)\s$/.exec(s)) && (+m[1] < 1 || (+m[1] >= 36526 && +m[1] < 73051))) {
      t = new Date(Math.round((+m[1] - 25569) * 86400) * 1000);
      if (+m[1] >= 1) out.date = day(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
      return /\./.test(m[1]) ? clock(t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()) : out;
    }
    if ((m = /^\s(1[5-9]\d{8})(\d{3})?\s$/.exec(s))) s = ' ' + new Date(+m[1] * 1000).toISOString() + ' ';
    // a moment with its time zone: his own, once it's in this phone's
    if ((m = /\s(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?\s?(Z|UTC|[+-]\d{2}:?\d{2})\s/i.exec(s))) {
      t = new Date(m[1] + 'T' + m[2] + (m[3] || ':00') + (/^[zu]/i.test(m[4]) ? 'Z' : m[4].replace(/^(...)(\d\d)$/, '$1:$2')));
      if (isFinite(t)) { out.date = day(t.getFullYear(), t.getMonth() + 1, t.getDate()); return clock(t.getHours(), t.getMinutes(), t.getSeconds()); }
    }
    if ((m = /[^\d](\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s) || /[^\d](20\d\d)(0[1-9]|1[0-2])([0-2]\d|3[01])(?!\d)/.exec(s))) date = day(+m[1], +m[2], +m[3]);
    else if ((m = /[^\d.](\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?![\d.])/.exec(s))) date = day(+m[3], +m[2], +m[1]);
    else if ((m = /[^\d/-](\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/-])/.exec(s))) date = order === 'dm' ? day(+m[4], +m[3], +m[1]) : day(+m[4], +m[1], +m[3]) || day(+m[4], +m[3], +m[1]);
    else if ((m = new RegExp('\\b(' + MON + ')[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})', 'i').exec(s))) date = day(+m[3], month(m[1]), +m[2]);
    else if ((m = new RegExp('(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+(' + MON + ')[a-z]*\\.?,?[\\s-]+(\\d{4}|\\d{2})\\b', 'i').exec(s))) date = day(+m[3], month(m[2]), +m[1]);
    out.date = date;
    if ((m = /(?:^|[^\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,]\d+)?\s?([ap]\.?\s?m\b\.?)?(?![\d:])/i.exec(s)) && (t = C.normTime(m[1] + ':' + m[2] + (m[4] ? ' ' + m[4] : '')))) return clock(+t.slice(0, 2), +t.slice(3), +(m[3] || 0));
    return out;
  }
  // 'dm' when the file writes the day first (15/11/2026): a number that can't be a month says so, or else a day
  // that hasn't come yet the other way round.
  function dayFirst(cells, today) {
    var dm = 0, md = 0, late = [0, 0];
    cells.forEach(function (c) {
      var m = /(?:^|\s)(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/.exec(String(c || ''));
      if (!m) return;
      if (+m[1] > 12) dm++; else if (+m[3] > 12) md++;
      else if (today) { if (day(+m[4], +m[1], +m[3]) > today) late[0]++; if (day(+m[4], +m[3], +m[1]) > today) late[1]++; }
    });
    return dm > md || (dm === md && late[0] && !late[1]) ? 'dm' : 'md';
  }

  // ----- Which launch monitor -----
  // What it goes by in its files, and the name the tracker gives it.
  var MAKERS = [
    [/rapsodo|mlm\s?2|\bmlm\b/i, 'Rapsodo MLM2PRO'], [/garmin|approach\s?r10|driving\s?range-\d{4}/i, 'Garmin Approach R10'], [/track\s?man/i, 'TrackMan'], [/sky\s?trak/i, 'SkyTrak'],
    [/flight\s?scope|\bmevo\b/i, 'FlightScope Mevo'], [/bushnell|launch\s?pro\b/i, 'Bushnell Launch Pro'], [/foresight|gc\s?quad|\bgc[23]s?\b|\bfsx\b/i, 'Foresight'], [/top\s?tracer/i, 'Toptracer Range'],
    [/full\s?swing/i, 'Full Swing KIT'], [/uneekor/i, 'Uneekor'], [/square\s?golf/i, 'Square Golf'], [/awesome\s?golf/i, 'Awesome Golf'], [/gs\s?pro(?![a-z])/i, 'GSPro'], [/in\s?range(?![a-z])/i, 'Inrange'],
    [/swing\s?caddie|voice\s?caddie/i, 'Swing Caddie'], [/shot\s?scope/i, 'Shot Scope LM1'], [/\bprgr\b/i, 'PRGR']
  ];
  // Garmin's says so nowhere in the file, but no other has these columns.
  function makerOf(name, lines, heads) {
    var said = [name].concat(lines).join(' \n ').replace(/_/g, ' '), hit = MAKERS.find(function (x) { return x[0].test(said); }), h = heads.join('|');
    return hit ? hit[1] : /carry deviation distance/i.test(h) && /air density|apex height/i.test(h) ? 'Garmin Approach R10' : '';
  }

  // ----- Which club -----
  // A loft by itself (56°) is the wedge in his bag with that loft, or the one that usually has it.
  function wedgeOf(deg, bag) {
    var own = Object.keys(bag || {}).find(function (c) { return C.isNum(bag[c].loft_deg) && Math.abs(bag[c].loft_deg - deg) < 0.6 && C.WEDGES.test(c); });
    return own || (deg < 49 ? 'PW' : deg < 54 ? 'GW' : deg < 58 ? 'SW' : 'LW');
  }
  var LETTER = { d: 'Driver', p: 'PW', a: 'GW', g: 'GW', s: 'SW', l: 'LW' };
  var CLUB_IN = /(?:^|[^a-z0-9])(driver|pitching wedge|gap wedge|approach wedge|sand wedge|lob wedge|pw|gw|aw|sw|lw|[2-9]\s?-?\s?(?:fairway wood|fairway|wood|w)|[1-9]\s?-?\s?(?:hybrid|hyb|hy|h|utility|ut)|[1-9]\s?-?\s?(?:iron|i)|(?:iron|hybrid|wood)\s?-?\s?[1-9]|(?:4[6-9]|5\d|6[0-4])\s?(?:°|º|deg(?:rees?)?)(?:\s?wedge)?|(?:4[6-9]|5\d|6[0-4])\s?wedge)(?=$|[^a-z0-9])/gi;
  // The club some words mean ("7 Iron", "I7", "PitchingWedge", "Mizuno JPX 7-Iron", "56°", "Vokey 56.10"), 'putter',
  // or null when it's not one the tracker has, or they don't say. named: only when they name it (a file's name can
  // have any number in it).
  function clubOf(words, bag, named) {
    var t = String(words == null ? '' : words).replace(/[‐‑‒–—_]/g, '-').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\brescue\b/gi, 'hybrid').replace(/\s+/g, ' ').trim(), m, c, found = [];
    function own(x) { var w = /^(\d+)°$/.exec(x || ''); return w ? wedgeOf(+w[1], bag) : x && !C.fileTrouble({ date: '2026-01-01', shots: [{ club: x }] }) ? x : null; }
    if (!t || /^(?:-+|n\/?a|none|null|unknown|undefined|unassigned|no club|other|club)$/i.test(t)) return null;
    if (/\bputter\b|^put+$|^pt$/i.test(t)) return 'putter';
    if (!named && LETTER[t.toLowerCase()]) return LETTER[t.toLowerCase()];
    if ((c = C.normClub(t))) return own(c);
    // the letter or the word first: I7, H4, W3, Iron 7, Hybrid-4
    if ((m = /^(i|iron|h|hy|hyb|hybrid|u|ut|utility|w|wood|fw|fairway(?: wood)?)\s?-?\s?([1-9])$/i.exec(t))) return own(C.normClub(m[2] + (/^i/i.test(m[1]) ? ' iron' : /^[hu]/i.test(m[1]) ? ' hybrid' : ' wood')));
    if (!named && (m = /^(?:w|wedge)?\s?-?\s?(4[6-9]|5\d|6[0-4])(?:\.\d+)?\s?(?:°|º|deg(?:rees?)?)?$/i.exec(t))) return wedgeOf(+m[1], bag);
    // a make or a model with it: the one club that's named in there
    CLUB_IN.lastIndex = 0;
    while ((m = CLUB_IN.exec(t))) { c = clubOf(m[1], bag); if (c && found.indexOf(c) < 0) found.push(c); }
    if (found.length || named) return found.length === 1 ? found[0] : null;
    // or a wedge that goes by its loft, with or without its bounce (Vokey SM9 56.10, SW56)
    m = t.match(/(?:4[6-9]|5\d|6[0-4])(?:[./-]\d{1,2})?(?!\d)/g);
    return m && m.length === 1 && !new RegExp('\\d' + m[0].replace(/[./-]/g, '\\$&')).test(t) ? wedgeOf(parseInt(m[0], 10), bag) : null;
  }

  // ----- Units nobody said -----
  // What a golf ball does says what its numbers are in. How fast it left goes with how far it carried, much the same
  // for every club: 3.31 × the carry to the 0.7, in mph and yards (every club each golfer in the tests has hit, sand wedge to
  // driver, comes within a tenth of that), so km/h is 1.6 times it and m/s under half. How high it went goes with how
  // far and how steeply it left, and a side in feet is 3 times one in yards, against how far it went and the way it
  // started. A straight hitter's feet can look like a wild one's yards, though, so when it's close he's asked.
  function metric(u) { return u === 'km/h' || u === 'm/s'; }
  // said: { field: unit } for the ones the file says; vals: the shots' numbers as they stand. → { units: { field: unit },
  // unsure: [field] }: the ones to ask him about.
  function unitsFrom(said, vals) {
    var out = Object.assign({}, said), unsure = [], yds = 1, start, side, high, z;
    function mid(list, q) { return C.quantile(list, q == null ? 0.5 : q); }
    function of(keys, f, least) { return vals.filter(function (x) { return x.carry_yds * yds >= (least || 30) && keys.every(function (k) { return C.isNum(x[k]); }); }).map(f); }
    function rms(list) { return Math.sqrt(list.reduce(function (t, v) { return t + v * v; }, 0)); }
    function set(k, unit, sure) { out[k] = unit; if (!sure && vals.some(function (x) { return x[k]; })) unsure.push(k); }
    // how many times what it would be in mph (the better half of them: a topped one's fast for how far it carries)
    function speed(k) {
      var ball = k === 'ball_speed_mph', r = mid(of([k], function (x) { return x[k] / (ball ? 3.31 * Math.pow(x.carry_yds * yds, 0.697) : 8.33 * Math.pow(x.carry_yds * yds, 0.459)); }), ball ? 0.25 : 0.5);
      return C.isNum(r) ? { unit: r < 0.67 ? 'm/s' : r > 1.27 ? 'km/h' : 'mph', sure: r < 0.58 || (r > 0.78 && r < 1.17) || r > 1.38 } : null;
    }
    var fast = speed('ball_speed_mph') || speed('club_speed_mph');
    if (!out.carry_yds) {
      if (out.total_yds) out.carry_yds = out.total_yds;
      else if (out.offline_ft === 'm' || out.apex_ft === 'm' || out.curve_ft === 'm') out.carry_yds = 'm';
      else if (metric(out.ball_speed_mph || out.club_speed_mph || (fast && fast.unit))) set('carry_yds', 'm', false);
      else out.carry_yds = 'yd';
    }
    if (!out.total_yds) out.total_yds = out.carry_yds;
    yds = out.carry_yds === 'm' ? 1.09361 : out.carry_yds === 'ft' ? 1 / 3 : 1;
    ['ball_speed_mph', 'club_speed_mph'].forEach(function (k, i, both) {
      var r = speed(k), as = out[both[1 - i]];
      if (!out[k]) { if (as) out[k] = as; else if (r) set(k, r.unit, r.sure); else set(k, out.carry_yds === 'm' ? 'km/h' : 'mph', out.carry_yds !== 'm'); }
    });
    if (!out.offline_ft) {
      side = of(['offline_ft'], function (x) { return Math.abs(x.offline_ft) / (x.carry_yds * yds); }, 40);
      start = of(['offline_ft', 'launch_dir_deg'], function (x) { return [x.offline_ft, x.carry_yds * yds * Math.tan(x.launch_dir_deg * RAD)]; }, 40);
      if (out.carry_yds === 'm') out.offline_ft = 'm';
      else if (!side.length) out.offline_ft = 'yd';
      else {
        z = Math.log(Math.max(0.001, mid(side)) / 0.155);
        if (start.length >= 0.8 * side.length) z = (z + Math.log(Math.max(0.01, rms(start.map(function (x) { return x[0]; })) / (rms(start.map(function (x) { return x[1]; })) || 1)) / 2.68)) / 2;
        set('offline_ft', z > 0 ? 'ft' : 'yd', side.length >= 10 && Math.abs(z) > (start.length ? 0.35 : 0.45));
      }
    }
    // (with no offline to go by, a curve's is anybody's guess)
    if (!out.curve_ft) set('curve_ft', out.offline_ft, unsure.indexOf('offline_ft') < 0 && !!(said.offline_ft || out.carry_yds === 'm' || (side && side.length)));
    if (!out.apex_ft) {
      high = mid(of(['apex_ft', 'launch_deg'], function (x) { return x.launch_deg >= 8 && x.launch_deg <= 50 ? x.apex_ft / (0.75 * x.carry_yds * yds * Math.tan(x.launch_deg * RAD)) : null; }).filter(C.isNum));
      set('apex_ft', (C.isNum(high) ? high > 0.92 : out.carry_yds !== 'm') ? 'ft' : out.carry_yds === 'm' ? 'm' : 'yd', C.isNum(high) ? high < 0.8 || high > 1.06 : false);
    }
    return { units: out, unsure: unsure };
  }

  // ----- A file's shots -----
  var WORDS = /^(?:club|time|date|nth|ignore)$/;             // columns that aren't one of the shot's numbers
  var SIDED = /^(?:offline_ft|curve_ft|launch_dir_deg)$/;    // and the ones that go left or right
  var NEVER0 = /^(?:ball_speed_mph|club_speed_mph|smash_factor|spin_rpm|hang_time_s)$/;   // a 0 in these is one it didn't measure
  // A row that adds the others up, and the title of a whole table of them.
  var SUMS = /^(?:avg|averages?|mean|median|std|st\.?\s?dev|stdev|standard deviation|consistency|summary)\b|^(?:totals?|deviation|min|minimum|max|maximum)\.?:?$|\((?:avg|average|mean|median)\)$/i;
  var SUMMED = /\b(?:averages?|avg|summary|gapping|consistency|statistics)\b/i;
  var SAVED = /\b(?:export|print|generat|creat|download|saved)/i;   // a day it was saved, not hit
  var WHO = /^\s*(?:player|golfer|user)(?:\s*name)?\s*:?\s*$/i, WHOSE = /^\s*(?:player|golfer|user)(?:\s*name)?\s*(?::|\s)\s*(\S.*?)\s*$/i;   // whose shots: a column, or a line over them
  var SHARED = 6;            // more shots than this at one moment, and it's when the session started, not when each was hit
  // Whether a number says which side in words ("3.1 L", "R 3.1", "◀ 12").
  function lettered(x) { return /(?:^|[^a-z])(?:l|r|left|right)(?![a-z])|[◀◄←⬅▶►→➡]/i.test(x); }

  // A file taken apart: its columns, its rows of shots with the club over them (block), and its other lines.
  // Blocks can be laid out differently from each other, so each row goes by the names over it.
  function parse(f, bag) {
    var out = { name: f.name || '', id: f.id == null ? '' : f.id, cols: null, rows: [], lines: [], sums: 0, over: 0 }, sums = [], map = null, block = '', title = '', summed = false;
    function place(h) {
      if (!out.cols) out.cols = h;
      var cols = out.cols, used = {};
      if (h.length === cols.length && h.every(function (c, i) { return c.raw === cols[i].raw; })) return h.map(function (c, i) { return i; });
      return h.map(function (c) {
        function find(ok) { return cols.findIndex(function (k, j) { return !used[j] && ok(k); }); }
        var j = find(function (k) { return k.raw === c.raw; });
        if (j < 0 && c.field && c.field !== 'ignore') j = find(function (k) { return k.field === c.field && (!k.unit || !c.unit || k.unit === c.unit); });
        if (j < 0) { j = cols.length; cols.push(!WORDS.test(c.field) && cols.some(function (k) { return k.field === c.field; }) ? Object.assign({}, c, { field: 'ignore' }) : c); }
        used[j] = true;
        return j;
      });
    }
    for (var i = 0; i < f.rows.length; i++) {
      var cells = f.rows[i], full = cells.filter(function (c) { return c; }), h = C.columnsOf(cells);
      if (h) {
        if (f.rows[i + 1] && C.unitsRow(f.rows[i + 1])) h = C.columnsOf(C.withUnits(cells, f.rows[++i])) || h;
        map = place(h);
        summed = SUMMED.test(title);
        title = '';
        continue;
      }
      // a line by itself: the club for the rows under it, a title, a day (a row of a picture's list is always a shot)
      if (cells.from == null && full.length === 1 || (full.length === 2 && /^club(?:s| (?:name|type|used))?\s*:?$/i.test(full[0]))) {
        var w = full[full.length - 1].replace(/^club(?:s| (?:name|type|used))?\s*:\s*/i, '');
        if (clubOf(w, bag, true) || (map && !SUMS.test(w) && !SUMMED.test(w) && !/\d{3}|^\w[\w ]*:/.test(w) && !whenIn(w).date)) block = w; else out.lines.push({ at: out.rows.length, text: w });
        title = w;
        continue;
      }
      if (!map) { out.lines.push({ at: out.rows.length, text: cells.join(' ') }); continue; }
      if (full.slice(0, 2).some(function (c) { return SUMS.test(c); })) { out.sums++; continue; }
      var row = [], num = false;
      cells.forEach(function (c, k) { if (map[k] == null) return; row[map[k]] = c; if (/\d/.test(c) && !WORDS.test(out.cols[map[k]].field || 'ignore')) num = true; });
      if (!num) { out.lines.push({ at: out.rows.length, text: cells.join(' ') }); continue; }
      title = '';
      if (summed) sums.push({ cells: row, block: block, from: cells.from });
      else if (out.rows.length < ROWS) out.rows.push({ cells: row, block: block, from: cells.from });
      else out.over++;
    }
    // (a table headed "Summary" with nothing else in the file is the shots, after all)
    if (out.rows.length) out.sums += sums.length; else out.rows = sums;
    out.sig = out.cols ? out.cols.map(function (c) { return c.raw; }).join('|') : '';
    return out;
  }

  // What's in some files, picked together: { ok, shots: [{ key (its file and row), club (null: which isn't known), words
  // (what the file calls it), date ('' when it doesn't say), time, device ('' the same), at, nth, and the tracker's numbers }],
  // cols: [{ raw, field, unit, said (the file says the unit) }], clubs: [{ words, club ('out': he's said to leave them
  // out), n }], left: { sums, carry, putts, odd, twice, over, others (somebody else's) }, sides: 'letters', 'signs', 'none' (it
  // doesn't say which side) or '' (no numbers to a side), asks: [field] (whose unit's only a guess), eg: { field: { club, time,
  // carry, n } } (a shot to ask about it with), who: [{ name, n }] (whose they are, when it's more than one person's), bad:
  // [{ name, why (a CANT) }], averages (one row for each club, so they mightn't be shots at all) }.
  // files: [{ id, name, rows }] or [{ id, name, cant }] (open). A row out of a picture's list (js/list.js) says which it is
  // (from), and so does its shot. about: { bag (his, for wedges that go by their loft), today, fix: what he's put right:
  // { cols: { name: field }, units: { field: unit }, clubs: { words: club or 'out' }, flip, who } }.
  function read(files, about) {
    about = about || {};
    var fix = about.fix || {}, bag = about.bag, today = about.today || '', names = {}, saidOut = {}, egs = {};
    var out = { ok: false, shots: [], cols: [], clubs: [], left: { sums: 0, carry: 0, putts: 0, odd: 0, twice: 0, over: 0, others: 0 }, sides: '', asks: [], eg: {}, who: [], bad: [], averages: false };
    var parts = files.map(function (f, i) { var p = f.cant ? { name: f.name || '', cant: f.cant } : parse(f, bag); if (!p.cant && p.id === '') p.id = i; return p; }), alike = {};
    parts.forEach(function (p) {
      if (p.cant || !p.cols) { out.bad.push({ name: p.name, why: p.cant || 'nohead' }); return; }
      p.shots = [];
      (alike[p.sig] = alike[p.sig] || []).push(p);
    });
    // files laid out the same are one table: what one of them says (a minus, a unit) goes for them all
    Object.keys(alike).forEach(function (sig) { table(alike[sig]); });

    function table(list) {
      var cols = list[0].cols, said = {}, sign = false, letter = false, some = false, all = [], vals;
      Object.keys(fix.cols || {}).forEach(function (raw) {
        var f = fix.cols[raw], k = cols.findIndex(function (c) { return c.raw === raw; });
        if (k < 0) return;
        cols.forEach(function (c, j) { if (j !== k && c.field === f && !WORDS.test(f)) c.field = 'ignore'; });
        cols[k].field = f;
      });
      cols.forEach(function (c) { if (c.unit && c.field && c.field !== 'ignore') said[c.field] = c.unit; });
      list.forEach(function (p) { p.rows.forEach(function (r) { all.push({ p: p, cells: r.cells, block: r.block, from: r.from }); }); });
      // the numbers as they stand, then what they're in
      vals = all.map(function (r) {
        var v = {};
        cols.forEach(function (c, i) {
          var x = r.cells[i], n, u;
          if (!c.field || WORDS.test(c.field) || !x) return;
          n = C.parseCell(x, c.field, 'as it is');
          u = C.unitOf(x.replace(/[\d.,\s+-]+/g, ' '));
          if (u && !said[c.field]) said[c.field] = u;
          if (!C.isNum(n)) return;
          v[c.field] = n;
          if (SIDED.test(c.field) && n) { some = true; if (lettered(x)) letter = true; else if (n < 0) sign = true; }
        });
        return v;
      });
      var guess = unitsFrom(Object.assign({}, said, fix.units || {}), vals), units = guess.units, sides = letter ? 'letters' : sign ? 'signs' : some ? 'none' : '';
      guess.unsure.forEach(function (k) { if (out.asks.indexOf(k) < 0 && !(SIDED.test(k) && sides === 'none')) out.asks.push(k); });
      if (sides && out.sides !== 'none') out.sides = sides;
      cols.forEach(function (c) { if (!out.cols.some(function (k) { return k.raw === c.raw; })) out.cols.push({ raw: c.raw, field: c.field || 'ignore', unit: units[c.field] || null, said: !!said[c.field] }); });

      // when: its own columns, or the lines over them, or the file's name
      var dated = cols.map(function (c, i) { return c.field === 'date' || c.field === 'time' ? i : -1; }).filter(function (i) { return i >= 0; }), cells = [], order;
      all.forEach(function (r) { dated.forEach(function (i) { cells.push(r.cells[i]); }); });
      list.forEach(function (p) { p.lines.forEach(function (l) { cells.push(l.text); }); cells.push(p.name); });
      order = dayFirst(cells, today);
      list.forEach(function (p) {
        p.device = makerOf(p.name, p.lines.map(function (l) { return l.text; }), cols.map(function (c) { return c.raw; }));
        p.named = whenIn(p.name.replace(/\.\w{2,4}$/, '').replace(/_/g, ' '), order).date;
        p.club = cols.some(function (c) { return c.field === 'club'; }) ? null : clubOf(p.name.replace(/\.\w{2,4}$/, ''), bag, true);
        p.days = [];
        p.who = [];
        p.lines.forEach(function (l) { var w = WHOSE.exec(l.text); if (w) p.who.push({ at: l.at, name: w[1] }); });
        p.lines.forEach(function (l) { var d = SAVED.test(l.text) ? '' : whenIn(l.text, order).date, last = p.days[p.days.length - 1]; if (d && !(last && last.at === l.at)) p.days.push({ at: l.at, date: d }); });
        p.n = 0;
      });
      var clubs = cols.map(function (c, i) { return c.field === 'club' ? i : -1; }).filter(function (i) { return i >= 0; }), nth = cols.findIndex(function (c) { return c.field === 'nth'; }), whose = cols.findIndex(function (c) { return WHO.test(c.raw) && (!c.field || c.field === 'ignore'); });

      all.forEach(function (r, k) {
        var p = r.p, v = vals[k], at = p.n++, words = '', club = null, when = { date: '', time: '', at: '' }, over = p.days.filter(function (d) { return d.at <= at; }).pop();
        clubs.map(function (i) { return r.cells[i] || ''; }).concat(r.block).forEach(function (w) {
          if (!w || club) return;
          club = clubOf(w, bag);
          if (club || !words) words = w;
        });
        if (!words) club = p.club;
        if (fix.clubs && Object.prototype.hasOwnProperty.call(fix.clubs, words)) club = fix.clubs[words];
        var name = whose >= 0 ? r.cells[whose] || '' : (p.who.filter(function (w) { return w.at <= at; }).pop() || { name: '' }).name;
        dated.forEach(function (i) { var w = whenIn(r.cells[i], order); ['date', 'time', 'at'].forEach(function (x) { when[x] = when[x] || w[x]; }); });
        var odd = 0, x = { key: p.id + ':' + at, club: club, words: words, device: p.device, date: when.date || (over ? over.date : p.named), time: when.time || null, at: when.at, nth: nth < 0 ? null : parseFloat(r.cells[nth]) };
        if (r.from != null) { x.key = 'p:' + r.from; x.from = r.from; }
        cols.forEach(function (c, i) {
          if (!c.field || WORDS.test(c.field) || !C.isNum(v[c.field])) return;
          var n = C.parseCell(r.cells[i], c.field, units[c.field]), side = SIDED.test(c.field), s = C.SANE[c.field];
          if (!n && NEVER0.test(c.field)) return;
          // a number to one side that doesn't say which: nobody can tell, so it's left out
          if (side && n && (sides === 'none' || (sides === 'letters' && !lettered(r.cells[i])))) { if (sides === 'letters') odd++; return; }
          if (n < s[0] || n > s[1]) { odd++; return; }
          x[c.field] = side && fix.flip && n ? -n : n;
        });
        if (today && x.date > today) x.date = '';   // (a day that hasn't come yet isn't when they were hit)
        if (club === 'putter') { out.left.putts++; return; }
        if (!(x.carry_yds >= 1)) { out.left.carry++; return; }
        if (name) (names[name.toLowerCase()] = names[name.toLowerCase()] || { name: name, n: 0 }).n++;
        if (fix.who && name && name.toLowerCase() !== fix.who.toLowerCase()) { out.left.others++; return; }
        if (club === 'out') { saidOut[words] = (saidOut[words] || 0) + 1; return; }
        out.left.odd += odd;
        p.shots.push(x);
        guess.unsure.forEach(function (f) { if (v[f] && x.carry_yds >= 30) (egs[f] = egs[f] || []).push({ club: club, words: words, time: x.time, carry: x.carry_yds, n: v[f] }); });
      });
      // a moment that a lot of them share is when the session started
      list.forEach(function (p) {
        var n = {};
        p.shots.forEach(function (x) { if (x.at) n[x.date + x.at] = (n[x.date + x.at] || 0) + 1; });
        p.shots.forEach(function (x) { if (x.at && n[x.date + x.at] > SHARED) { x.time = null; x.at = ''; } });
      });
    }

    // together: a shot in two of the files is one shot (an app can save a session on its own, and in its history too)
    parts.forEach(function (p) {
      if (!p.shots) return;
      out.left.sums += p.sums; out.left.over += p.over;
      if (!p.shots.length) { out.bad.push({ name: p.name, why: 'noshots' }); return; }
      var fresh = C.newRows(out.shots, p.shots, true);
      out.left.twice += p.shots.length - fresh.length;
      out.shots = out.shots.concat(fresh);
    });
    out.shots = inOrder(out.shots);
    if (out.shots.length > MOST) { out.left.over += out.shots.length - MOST; out.shots = out.shots.slice(-MOST); }
    out.shots.forEach(function (x) { var c = out.clubs.find(function (k) { return k.words === x.words; }); if (c) c.n++; else out.clubs.push({ words: x.words, club: x.club, n: 1 }); });
    Object.keys(saidOut).forEach(function (w) { out.clubs.push({ words: w, club: 'out', n: saidOut[w] }); });
    if (Object.keys(names).length > 1) out.who = Object.keys(names).map(function (k) { return names[k]; }).sort(function (a, b) { return b.n - a.n; });
    // the shot to ask about a unit with: one well off line, or high, or fast, but not the most of them
    out.asks.forEach(function (f) { var l = (egs[f] || []).sort(function (a, b) { return Math.abs(a.n) - Math.abs(b.n); }); if (l.length) out.eg[f] = l[Math.floor(0.75 * (l.length - 1))]; });
    out.averages = out.shots.length > 3 && out.clubs.length === out.shots.length && !out.shots.some(function (x) { return x.time; });
    out.ok = out.shots.length > 0;
    return out;
  }
  // What he's asked about a unit nobody said, with one of his own shots (eg), and the units it could be, each with what
  // the number comes to: { say, opts: [{ unit, name, is }] }.
  var UNITS = { carry_yds: ['yd', 'm'], total_yds: ['yd', 'm'], ball_speed_mph: ['mph', 'km/h', 'm/s'], club_speed_mph: ['mph', 'km/h', 'm/s'], apex_ft: ['ft', 'yd', 'm'], curve_ft: ['yd', 'ft'], offline_ft: ['yd', 'ft'] };
  var NAMES = { yd: 'Yards', ft: 'Feet', m: 'Meters', mph: 'mph', 'km/h': 'km/h', 'm/s': 'm/s' };
  function ask(field, eg) {
    var units = UNITS[field] || [], n = eg ? C.fmtRaw(Math.abs(eg.n)) : '', side = eg && eg.n < 0 ? 'left' : 'right', low = units.map(function (u) { return /^m/.test(u) && u !== 'm' || u === 'km/h' ? u : NAMES[u].toLowerCase(); });
    var it = !eg ? '' : 'The ' + (eg.time ? C.clockTime(eg.time) + ' ' : '') + (eg.club ? C.clubName(eg.club).replace(/^./, function (c) { return c.toLowerCase(); }) : 'shot'), far = eg ? ' that carried ' + C.fmtRaw(eg.carry) + ' yds' : '';
    var what = !eg ? '' : field === 'offline_ft' ? it + far + ' finished ' + n + ' to the ' + side : field === 'curve_ft' ? it + far + ' curved ' + n + ' to the ' + side : field === 'apex_ft' ? it + far + ' went ' + n + ' high'
      : field === 'carry_yds' ? it + ' carried ' + n : field === 'total_yds' ? it + ' finished ' + n + ' away' : it + '’s ' + (field === 'club_speed_mph' ? 'club' : 'ball') + ' speed was ' + n;
    return { say: (what ? what + '. ' : '') + 'Is that ' + low.slice(0, -1).join(', ') + ' or ' + low[low.length - 1] + '?', opts: units.map(function (u) {
      var v = eg ? C.parseCell(String(Math.abs(eg.n)), field, u) : null, own = C.METRIC[field].unit;
      if (field === 'offline_ft' || field === 'curve_ft') { v = C.isNum(v) ? v / 3 : null; own = 'yds'; }
      return { unit: u, name: NAMES[u], is: C.isNum(v) && NAMES[u].toLowerCase() !== { yds: 'yards', ft: 'feet' }[own] && u !== own ? C.fmtNum(v, v < 100 && v % 1 ? 1 : 0) + ' ' + own : '' };
    }) };
  }
  function unitName(u) { var n = NAMES[u] || ''; return u === 'yd' || u === 'ft' || u === 'm' ? n.toLowerCase() : n; }
  // What a session says about shots that came from a file, or from photos of a screen (photos: how many): units it didn't
  // give, and sides nobody can tell.
  function sessionNotes(got, shots, photos) {
    var out = shots.some(function (x) { return !x.from; }) ? [C.FROM_FILE] : [], says = !photos ? 'The file doesn’t' : out.length ? 'They don’t' : 'The screen doesn’t', mute = got.cols.filter(function (c) { return c.unit && !c.said && shots.some(function (x) { return C.isNum(x[c.field]); }); }).map(function (c) { return C.METRIC[c.field].label.toLowerCase() + ' in ' + unitName(c.unit); });
    mute = mute.filter(function (t, i) { return mute.indexOf(t) === i; });
    if (photos) out.push('From ' + (photos > 1 ? photos + ' photos' : 'a photo') + ' of the launch monitor’s screen, read by the tracker.');
    if (mute.length) out.push(says + ' give these units, so they were read as: ' + (mute.length > 1 ? mute.slice(0, -1).join(', ') + ' and ' : '') + mute[mute.length - 1] + '.');
    if (got.sides === 'none') out.push(says + ' say which side the sideways numbers are to, so they were left out.');
    return out;
  }
  // As they were hit, a day at a time: by their times, or by a number each has to itself (which turns round a list
  // with the newest first), or as they come.
  function inOrder(shots) {
    var days = {};
    shots.forEach(function (x) { (days[x.date] = days[x.date] || []).push(x); });
    return [].concat.apply([], Object.keys(days).sort().map(function (d) {
      var list = days[d], timed = list.every(function (x) { return x.at; }), counted = !timed && list.every(function (x) { return C.isNum(x.nth); }) && new Set(list.map(function (x) { return x.nth; })).size === list.length;
      // (ones in the same second, or minute, stay in the file's order: which starts with the newest in some)
      if (timed && list.length > 1 && list[0].at > list[list.length - 1].at) list.reverse();
      return list.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return (timed ? (a[0].at < b[0].at ? -1 : a[0].at > b[0].at ? 1 : 0) : counted ? a[0].nth - b[0].nth : 0) || a[1] - b[1]; }).map(function (x) { return x[0]; });
    }));
  }
  // The sessions they make: [{ date, device, shots }], one for each day on each launch monitor. date, device: what he's
  // said for the ones whose file doesn't say.
  function sessions(shots, date, device) {
    var out = [];
    shots.forEach(function (x) {
      var d = x.date || date || '', m = x.device || device || '', s = out.find(function (o) { return o.date === d && C.shortDevice(o.device) === C.shortDevice(m); });
      if (s) s.shots.push(x); else out.push({ date: d, device: m, shots: [x] });
    });
    return out;
  }

  return { MOST: MOST, BIG: BIG, UNITS: UNITS, NAMES: NAMES, CANT: CANT, MAKERS: MAKERS, kindOf: kindOf, decode: decode, open: open, rowsOf: rowsOf, whenIn: whenIn, dayFirst: dayFirst, makerOf: makerOf, clubOf: clubOf, unitsFrom: unitsFrom, read: read, ask: ask, unitName: unitName, sessionNotes: sessionNotes, sessions: sessions };
});
