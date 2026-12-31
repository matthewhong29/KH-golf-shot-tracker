// GolfMovie: a swing as a video file, made on the phone. make() puts a run of pictures, each with its own time, through
// the browser's own video encoder (WebCodecs: an iPhone from iOS 16.4, Chrome, Firefox on a computer), and mp4() writes
// the file round what comes out: H.264 where the browser has it, which every phone and computer plays, or else VP9.
// plan() is a film of a swing with its lines in it: once at real speed, then slowly. There's no sound in one, and nothing
// here goes near the network.
// No DOM: the pictures are handed to it (canvases, by the page), so the node tests use this file too, with a pretend
// encoder. The page's part is in js/app.js ("Practice: a swing as a video").
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfMovie = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ----- The encoder -----
  function can() { return typeof VideoEncoder === 'function' && typeof VideoFrame === 'function' && typeof VideoEncoder.isConfigSupported === 'function'; }

  // What each of H.264's levels is good for: [its number, blocks of 16 by 16 in a picture, and in a second]; and VP9's, in
  // dots: a file says which it needs, and a player that can't keep up with that says so.
  var H264 = [[30, 1620, 40500], [31, 3600, 108000], [32, 5120, 216000], [40, 8192, 245760], [42, 8704, 522240], [50, 22080, 589824], [51, 36864, 983040]];
  var VP9 = [[20, 122880, 4608000], [21, 245760, 9216000], [30, 552960, 20736000], [31, 983040, 36864000], [40, 2228224, 83558400], [41, 2228224, 160432128], [50, 8912896, 311951360]];
  function level(list, one, fps) {
    for (var i = 0; i < list.length - 1; i++) if (one <= list[i][1] && one * fps <= list[i][2]) return list[i][0];
    return list[list.length - 1][0];
  }
  // The ways to try, best first. o: { w, h (both even), fps, bits (a second) }
  function ways(o) {
    var a = level(H264, Math.ceil(o.w / 16) * Math.ceil(o.h / 16), o.fps).toString(16), v = level(VP9, o.w * o.h, o.fps);
    function way(codec, more) { return Object.assign({ codec: codec, width: o.w, height: o.h, bitrate: Math.round(o.bits), framerate: o.fps }, more); }
    return ['avc1.6400', 'avc1.4d00', 'avc1.42e0'].map(function (c) { return way(c + a, { avc: { format: 'avc' } }); }).concat(way('vp09.00.' + v + '.08'));
  }

  // A film of n pictures. o: { w, h, fps (about how many a second there are), bits (a second), every (how many from one
  // whole picture to the next), n, pic(k) (→ { c: the picture, a canvas say, t: when it shows, d: for how long; seconds },
  // or a promise of it), went(f) (how far it's got, 0 to 1), off() (true to stop), made (when it was filmed, ms) }
  // → a promise of { parts: the file's bytes, for a Blob, codec, dur, n }. It says no with 'stopped', with 'cant' when
  // this browser can't make one, or with whatever pic() came to.
  var STUCK = 15000, AHEAD = 3, TURN = 30; // ms to wait for an encoder that's gone quiet; pictures it can be behind; ms at a go before the page gets a turn
  function make(o) {
    if (!can()) return Promise.reject(new Error('cant'));
    var list = ways(o), i = 0;
    return (function next() {
      if (i >= list.length) return Promise.reject(new Error('cant'));
      var way = list[i++];
      return VideoEncoder.isConfigSupported(way).then(function (r) { return !!r.supported; }, function () { return false; })
        .then(function (yes) { return yes ? run(way, o) : null; })
        .then(function (r) { return r || next(); }, function (e) { if (e && e.message === 'encoder') return next(); throw e; });
    })().then(function (r) {
      var end = r.chunks.reduce(function (m, c) { return Math.max(m, c.t); }, 0) / 1e6 + r.last;
      return { parts: mp4({ w: o.w, h: o.h, codec: r.codec, desc: r.desc, color: r.color, chunks: r.chunks, last: r.last, made: o.made }), codec: r.codec, dur: end, n: r.chunks.length };
    });
  }
  // The same with one of the ways. An encoder that can say it's able to and then isn't says 'encoder', and the next is tried.
  function run(way, o) {
    return new Promise(function (yes, no) {
      var chunks = [], desc = null, color = null, enc = null, k = 0, last = 0, heard = Date.now(), turn = Date.now(), over = false;
      function end(why, v) {
        if (over) return;
        over = true;
        clearInterval(dog);
        try { if (enc && enc.state !== 'closed') enc.close(); } catch (e) { /* it's shut itself */ }
        if (why) no(why); else yes(v);
      }
      function broke() { end(new Error('encoder')); }
      function next() {
        if (over) return;
        if (o.off && o.off()) { end(new Error('stopped')); return; }
        if (k >= o.n) {
          enc.flush().then(function () { if (chunks.length < o.n) broke(); else end(null, { chunks: chunks, desc: desc, color: color, last: last, codec: way.codec }); }, broke);
          return;
        }
        if (enc.encodeQueueSize > AHEAD || Date.now() - turn > TURN) { setTimeout(function () { turn = Date.now(); next(); }, enc.encodeQueueSize > AHEAD ? 4 : 0); return; }
        Promise.resolve().then(function () { return o.pic(k); }).then(function (p) {
          if (over) return;
          try {
            var f = new VideoFrame(p.c, { timestamp: Math.round(p.t * 1e6), duration: Math.round(p.d * 1e6) });
            enc.encode(f, { keyFrame: k % (o.every || 30) === 0 });
            f.close();
          } catch (e) { broke(); return; }
          last = p.d;
          heard = Date.now();
          k++;
          if (o.went) o.went(k / o.n);
          next();
        }).catch(function (e) { end(e); });
      }
      var dog = setInterval(function () { if (Date.now() - heard > STUCK) broke(); }, 1000);
      try {
        enc = new VideoEncoder({
          output: function (c, m) {
            var b = new Uint8Array(c.byteLength), d = m && m.decoderConfig;
            c.copyTo(b);
            heard = Date.now();
            if (d && !desc) { desc = d.description ? bytesOf(d.description) : null; color = d.colorSpace || null; }
            chunks.push({ t: c.timestamp, key: c.type === 'key', data: b });
          },
          error: broke
        });
        enc.configure(way);
      } catch (e) { broke(); return; }
      next();
    });
  }
  function bytesOf(b) { return ArrayBuffer.isView(b) ? new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) : new Uint8Array(b.slice(0)); }

  // ----- The file -----
  // An MP4 is boxes in boxes, each with its size and its name: what's in it first (moov), so it plays before it's all
  // come, then the pictures (mdat).
  var TICKS = 90000; // to a second: 25, 30, 50 and 60 pictures a second all come out whole
  var FLAT = [].concat(n4(65536), n4(0), n4(0), n4(0), n4(65536), n4(0), n4(0), n4(0), n4(1073741824)); // (not turned or stretched)
  function n2(v) { return [v >> 8 & 255, v & 255]; }
  function n4(v) { return [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255]; }
  function name(s) { return s.split('').map(function (c) { return c.charCodeAt(0); }); }
  function zeros(n) { var a = []; while (n-- > 0) a.push(0); return a; }
  function box(type) {
    var body = [], i, j;
    for (i = 1; i < arguments.length; i++) for (j = 0; j < arguments[i].length; j++) body.push(arguments[i][j]);
    return n4(body.length + 8).concat(name(type), body);
  }
  // The same thing over and over, said once with how many: [how many, what] …
  function runs(list) {
    var out = [], n = 0;
    list.forEach(function (v) { var r = out[out.length - 1]; if (r && r[1] === v) r[0]++; else { out.push([1, v]); n++; } });
    return n4(n).concat.apply(n4(n), out.map(function (r) { return n4(r[0]).concat(n4(r[1])); }));
  }

  // o: { w, h, codec, desc (what the encoder says a player needs, for H.264), color, chunks: [{ t (microseconds), key,
  // data }] in the order they came out, last (how long the last one shows, seconds), made (ms) } → the file's bytes, in
  // pieces
  function mp4(o) {
    var c = o.chunks, n = c.length, base = c.reduce(function (m, x) { return Math.min(m, x.t); }, Infinity);
    // Pictures can come out in another order than they're shown in (one that's made from the next needs it first), so each
    // has when it's read, one after another, and how long after that it's shown.
    var shown = c.map(function (x) { return Math.round((x.t - base) * TICKS / 1e6); }), read = shown.slice().sort(function (a, b) { return a - b; }), late = 0;
    shown.forEach(function (t, i) { late = Math.max(late, read[i] - t); });
    var len = Math.max(1, Math.round((o.last || 0) * TICKS)), gaps = read.map(function (t, i) { return i + 1 < n ? read[i + 1] - t : len; }), dur = (n ? read[n - 1] : 0) + len;
    // the pictures a second or so at a time, each piece from its place in the file
    var pieces = [], from = 0;
    c.forEach(function (x, i) { var p = pieces[pieces.length - 1]; if (!p || read[i] - read[p.at] >= TICKS) { p = { at: i, n: 0, off: from }; pieces.push(p); } p.n++; from += x.data.length; });
    var per = [], secs = Math.max(0, Math.floor((o.made || 0) / 1000)) + 2082844800; // (since 1904)
    pieces.forEach(function (p, i) { if (!per.length || per[per.length - 1][1] !== p.n) per.push([i + 1, p.n]); });
    var keys = []; c.forEach(function (x, i) { if (x.key) keys.push(i + 1); });
    function moov(start) {
      var stbl = box('stbl',
        box('stsd', n4(0), n4(1), look(o)),
        box('stts', n4(0), runs(gaps)),
        late ? box('ctts', n4(0), runs(shown.map(function (t, i) { return t - read[i] + late; }))) : [],
        keys.length < n ? box('stss', n4(0), n4(keys.length), flat(keys.map(n4))) : [],
        box('stsc', n4(0), n4(per.length), flat(per.map(function (p) { return n4(p[0]).concat(n4(p[1]), n4(1)); }))),
        box('stsz', n4(0), n4(0), n4(n), flat(c.map(function (x) { return n4(x.data.length); }))),
        box('stco', n4(0), n4(pieces.length), flat(pieces.map(function (p) { return n4(start + p.off); }))));
      return box('moov',
        box('mvhd', n4(0), n4(secs), n4(secs), n4(TICKS), n4(dur), n4(65536), n2(256), zeros(10), FLAT, zeros(24), n4(2)),
        box('trak',
          box('tkhd', n4(7), n4(secs), n4(secs), n4(1), n4(0), n4(dur), zeros(8), n2(0), n2(0), n2(0), n2(0), FLAT, n4(o.w * 65536), n4(o.h * 65536)),
          late ? box('edts', box('elst', n4(0), n4(1), n4(dur), n4(late), n4(65536))) : [],
          box('mdia',
            box('mdhd', n4(0), n4(secs), n4(secs), n4(TICKS), n4(dur), n2(0x55c4), n2(0)),
            box('hdlr', n4(0), n4(0), name('vide'), zeros(12), name('VideoHandler'), [0]),
            box('minf', box('vmhd', n4(1), zeros(8)), box('dinf', box('dref', n4(0), n4(1), box('url ', n4(1)))), stbl))));
    }
    var brand = box('ftyp', name('isom'), n4(512), name('isom'), name('iso2'), name(/^avc/.test(o.codec) ? 'avc1' : 'iso6'), name('mp41')), at = brand.length + moov(0).length + 8;
    return [new Uint8Array(brand.concat(moov(at), n4(from + 8), name('mdat')))].concat(c.map(function (x) { return x.data; }));
  }
  function flat(l) { return [].concat.apply([], l); }
  // What the pictures are, and what a player needs to know to show them.
  var PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }, TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 }, MATRIX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
  function look(o) {
    var s = o.color || {}, known = s.primaries in PRIMARIES && s.transfer in TRANSFER && s.matrix in MATRIX, p = known ? PRIMARIES[s.primaries] : 1, t = known ? TRANSFER[s.transfer] : 1, m = known ? MATRIX[s.matrix] : 1, full = known && s.fullRange ? 1 : 0;
    var v = /^vp09\.(\d\d)\.(\d\d)\.(\d\d)/.exec(o.codec);
    return box(v ? 'vp09' : 'avc1', zeros(6), n2(1), zeros(16), n2(o.w), n2(o.h), n4(0x480000), n4(0x480000), n4(0), n2(1), zeros(32), n2(24), n2(65535),
      v ? box('vpcC', n4(0x1000000), [+v[1], +v[2], +v[3] << 4 | 1 << 1 | full, p, t, m], n2(0)) : box('avcC', o.desc || []),
      known ? box('colr', name('nclx'), n2(p), n2(t), n2(m), [full << 7]) : []);
  }

  // ----- A film of a swing -----
  // Once through at real speed, then slowly, the way the live tracker plays one back, stopping at the top, at impact and at
  // the end. sw: its moments { start, top, hit, end }, in the pictures' own seconds; reel: GolfTrack.reel(sw); times: when
  // each picture was taken; slow: how many times slower than real they play (1: not at all).
  // → [{ i: which picture, t: the moment (that picture's own time), real: at real speed, done: it's over, so his tempo can
  // go up }], one for each of the film's pictures, FPS a second
  var FPS = 30, BEFORE = 0.6, AFTER = 0.25, REST = 0.5, SHOWN = 1.6; // seconds: before he starts, after he's done, between the two, and at the end
  function plan(sw, reel, times, slow) {
    var k = slow || 1, out = [], i = 0, a = Math.max(times[0], sw.start - BEFORE * k), b = Math.min(times[times.length - 1], sw.end + AFTER * k), z = reel.at(reel.len), u;
    function to(t) {
      if (t < times[i]) i = 0;
      while (i < times.length - 1 && times[i + 1] + times[i] <= 2 * t) i++;
      return i;
    }
    function put(t, real, done) { var j = to(t); out.push({ i: j, t: times[j], real: real, done: done }); }
    for (u = 0; a + u * k <= b + 1e-9; u += 1 / FPS) put(a + u * k, true, false);
    for (u = 0; u < REST; u += 1 / FPS) put(b, true, false);
    for (u = 0; u < reel.len; u += 1 / FPS) put(reel.at(u), false, reel.at(u) >= z);
    for (u = 0; u < SHOWN; u += 1 / FPS) put(z, false, true);
    return out;
  }

  // A picture's size for a film: the same shape, its short side at most `most` and at least `least`, both sides even.
  function size(w, h, least, most) {
    var short = Math.min(w, h), k = Math.max(least, Math.min(most, short)) / short;
    return { w: 2 * Math.round(w * k / 2), h: 2 * Math.round(h * k / 2) };
  }

  return { can: can, ways: ways, make: make, mp4: mp4, plan: plan, size: size, FPS: FPS };
});
