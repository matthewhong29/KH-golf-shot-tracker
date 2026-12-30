/* The H Golf: swing videos, opened on the phone and never sent anywhere (Practice → Swing).
   What the page needs to know about one: where each frame falls (from the video file itself), when it
   was filmed, where a strike is heard, how slowed down it is, the tempo between the moments he marks,
   how two swings line up, the lines he draws, and which of his range shots it was.
   No DOM here, so the node tests use this file too. The page's part is in js/app.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfSwing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The moments of a swing, in order: the club starts back, the top, impact and the finish.
  var MOMENTS = ['start', 'top', 'hit', 'end'];
  var NAMES = { start: 'Start', top: 'Top', hit: 'Impact', end: 'Finish' };
  // A usual swing in seconds: TPI's tour average back is 0.85 (give or take 0.11), and nearly
  // everyone's downswing is about a quarter of a second. Used to guess where a moment is, before he
  // finds it himself, and how slowed down a video is.
  var BACK = 0.85, DOWN = 0.26, AFTER = 0.9;
  var SLOWS = [1, 4, 8]; // normal speed, and slow motion filmed at 120 and 240 frames, played at 30

  // ----- The video file (MP4 or MOV): when each frame shows, when it was filmed, and its sound -----
  function u16(b, o) { return (b[o] << 8) | b[o + 1]; }
  function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
  function i32(b, o) { return u32(b, o) | 0; }
  function u64(b, o) { return u32(b, o) * 4294967296 + u32(b, o + 4); }
  function tag(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }
  // The box that starts with these bytes (16 are enough): its type, its size and its header's.
  // left: how much of the file is left, for a box that runs to the end. null when it isn't one.
  function boxHead(b, left) {
    if (!b || b.length < 8) return null;
    var size = u32(b, 0), type = tag(b, 4), head = 8;
    if (size === 1) { if (b.length < 16) return null; size = u64(b, 8); head = 16; } else if (size === 0) size = left;
    return size >= head && size <= left && /^[\x20-\x7e\xa9]{4}$/.test(type) ? { type: type, size: size, head: head } : null;
  }
  function kids(b, from, to) {
    var out = [], at = from;
    while (at + 8 <= to) {
      var h = boxHead(b.subarray(at, Math.min(at + 16, to)), to - at);
      if (!h) break;
      out.push({ type: h.type, at: at + h.head, end: at + h.size });
      at += h.size;
    }
    return out;
  }
  function kid(b, box, type) { return box ? kids(b, box.at, box.end).filter(function (k) { return k.type === type; })[0] || null : null; }
  function path(b, box, types) { return types.reduce(function (at, t) { return kid(b, at, t); }, box); }

  // Where a track's own clock starts on the film's (its edit list): { from: its time that shows first,
  // wait: how long before that, len: how much of it shows, or Infinity }, in seconds.
  function edit(b, trak, scale, movieScale) {
    var e = path(b, trak, ['edts', 'elst']), out = { from: 0, wait: 0, len: Infinity };
    if (!e) return out;
    var v = b[e.at], n = u32(b, e.at + 4), o = e.at + 8, step = v ? 20 : 12;
    for (var i = 0; i < n && o + step <= e.end; i++, o += step) {
      var dur = v ? u64(b, o) : u32(b, o), from = v ? (i32(b, o + 8) < 0 ? -1 : u64(b, o + 8)) : i32(b, o + 4);
      if (from < 0) { out.wait += dur / movieScale; continue; }
      out.from = from / scale;
      if (dur > 0) out.len = dur / movieScale;
      break;
    }
    return out;
  }
  // Each sample's own time, in the track's units: [count, step] runs, plus the shift a phone's
  // reordered frames carry.
  function sampleTimes(b, stbl) {
    var tt = kid(b, stbl, 'stts'), ct = kid(b, stbl, 'ctts'), out = [], t = 0, i, j, n, o;
    if (!tt) return out;
    for (i = 0, n = u32(b, tt.at + 4), o = tt.at + 8; i < n && o + 8 <= tt.end; i++, o += 8) {
      var c = u32(b, o), d = u32(b, o + 4);
      if (out.length + c > 200000) return [];
      for (j = 0; j < c; j++) { out.push(t); t += d; }
    }
    if (ct) {
      var k = 0;
      for (i = 0, n = u32(b, ct.at + 4), o = ct.at + 8; i < n && o + 8 <= ct.end; i++, o += 8) {
        var shift = i32(b, o + 4);
        for (j = u32(b, o); j > 0 && k < out.length; j--, k++) out[k] += shift;
      }
    }
    return out;
  }
  // Where each sample sits in the file: { off, size }.
  function sampleSpots(b, stbl) {
    var sz = kid(b, stbl, 'stsz'), sc = kid(b, stbl, 'stsc'), co = kid(b, stbl, 'stco'), co64 = co ? null : kid(b, stbl, 'co64'), box = co || co64;
    if (!sz || !sc || !box) return [];
    var same = u32(b, sz.at + 4), count = u32(b, sz.at + 8), chunks = u32(b, box.at + 4), runs = u32(b, sc.at + 4), out = [], run = 0;
    for (var c = 0; c < chunks && out.length < count; c++) {
      while (run + 1 < runs && u32(b, sc.at + 8 + (run + 1) * 12) <= c + 1) run++;
      var off = co ? u32(b, box.at + 8 + c * 4) : u64(b, box.at + 8 + c * 8), per = u32(b, sc.at + 8 + run * 12 + 4);
      for (var k = 0; k < per && out.length < count; k++) {
        var size = same || u32(b, sz.at + 12 + out.length * 4);
        out.push({ off: off, size: size });
        off += size;
      }
    }
    return out;
  }
  // An AAC track's settings, from its esds box: { rate: its rate's number, channels }, or null.
  function aacConfig(b, stsd) {
    for (var o = stsd.at; o + 8 < stsd.end; o++) {
      if (b[o] !== 0x65 || tag(b, o) !== 'esds') continue;
      // its descriptors are nested (3 holds 4 holds 5); 5 is the decoder's own settings
      for (var p = o + 8; p + 3 < stsd.end;) {
        var t = b[p++], len = 0, c;
        do { c = b[p++]; len = (len << 7) | (c & 127); } while (c & 128);
        if (t === 3) { var f = b[p + 2]; p += 3 + (f & 128 ? 2 : 0) + (f & 64 ? 1 + b[p + 3] : 0) + (f & 32 ? 2 : 0); }
        else if (t === 4) p += 13;
        else if (t === 5) {
          var rate = ((b[p] & 7) << 1) | (b[p + 1] >> 7), channels = (b[p + 1] >> 3) & 15;
          return rate < 13 && channels > 0 && channels < 8 ? { rate: rate, channels: channels } : null;
        } else p += len;
      }
      return null;
    }
    return null;
  }
  // When it was filmed: an iPhone writes its own clock's day and time; otherwise the file's, in
  // seconds since 1904 (→ utc, for the page to put on this phone's clock).
  function filmed(b, all, mvhd) {
    // (an iPhone keeps its notes straight in the film's box, some other apps one box further in)
    var udta = all.filter(function (k) { return k.type === 'udta'; })[0], meta = all.filter(function (k) { return k.type === 'meta'; })[0] || kid(b, udta, 'meta');
    if (meta) {
      var from = kids(b, meta.at, meta.end).length ? meta : { at: meta.at + 4, end: meta.end }; // MP4's has 4 bytes more
      var keys = kid(b, from, 'keys'), list = kid(b, from, 'ilst');
      if (keys && list) {
        var n = u32(b, keys.at + 4), o = keys.at + 8, want = 0, i;
        for (i = 1; i <= n && o + 8 <= keys.end; i++) {
          var len = u32(b, o);
          if (/quicktime\.creationdate$/.test(ascii(b, o + 8, o + len))) want = i;
          o += Math.max(8, len);
        }
        for (var at = list.at; want && at + 24 <= list.end;) {
          var size = u32(b, at);
          if (u32(b, at + 4) === want) {
            var m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(ascii(b, at + 24, at + size));
            if (m) return { date: m[1], time: m[2] };
          }
          at += Math.max(8, size);
        }
      }
    }
    var secs = mvhd ? (b[mvhd.at] ? u64(b, mvhd.at + 4) : u32(b, mvhd.at + 4)) : 0, utc = (secs - 2082844800) * 1000;
    return secs > 2082844800 + 946684800 ? { utc: utc } : null; // 2000 on: a phone that never set it says 0
  }
  function ascii(b, from, to) { var s = ''; for (var i = from; i < to; i++) s += String.fromCharCode(b[i]); return s; }

  // What the film says about itself, from its moov box's insides: { times: when each frame shows, in
  // seconds from the start, w, h, filmed, sound: { rate, channels, spots, at: when its first sample
  // plays } or null, silent: it has no sound at all }. null when it isn't one this can read (the page then counts 30 frames a second).
  function readFilm(b) {
    try {
      var all = kids(b, 0, b.length), mvhd = all.filter(function (k) { return k.type === 'mvhd'; })[0];
      if (!mvhd) return null;
      var movieScale = u32(b, mvhd.at + (b[mvhd.at] ? 20 : 12)) || 1000, film = null, sound = null, silent = true;
      all.filter(function (k) { return k.type === 'trak'; }).forEach(function (trak) {
        var mdia = kid(b, trak, 'mdia'), mdhd = kid(b, mdia, 'mdhd'), hdlr = kid(b, mdia, 'hdlr'), stbl = path(b, mdia, ['minf', 'stbl']);
        if (!mdhd || !hdlr || !stbl) return;
        var kind = tag(b, hdlr.at + 8);
        if (kind === 'soun') silent = false;
        var scale = u32(b, mdhd.at + (b[mdhd.at] ? 20 : 12)) || 1, ed = edit(b, trak, scale, movieScale);
        if (kind === 'vide' && !film) {
          var times = sampleTimes(b, stbl).map(function (t) { return t / scale - ed.from + ed.wait; })
            .filter(function (t) { return t >= -0.0005 && t < ed.wait + ed.len - 0.0005; }).sort(function (x, y) { return x - y; })
            .map(function (t) { return Math.max(0, t); });
          var stsd = kid(b, stbl, 'stsd');
          if (times.length > 1) film = { times: times, w: stsd ? u16(b, stsd.at + 8 + 32) : 0, h: stsd ? u16(b, stsd.at + 8 + 34) : 0 };
        } else if (kind === 'soun' && !sound) {
          var sd = kid(b, stbl, 'stsd'), cfg = sd ? aacConfig(b, sd) : null, spots = cfg ? sampleSpots(b, stbl) : [];
          if (spots.length) sound = { rate: cfg.rate, channels: cfg.channels, spots: spots, at: ed.wait - ed.from };
        }
      });
      if (!film) return null;
      film.sound = sound;
      film.silent = silent;
      film.filmed = filmed(b, all, mvhd);
      return film;
    } catch (e) { return null; }
  }
  // An AAC frame's own little header, so the browser can open the sound without the picture (a slow
  // motion video can be 200 MB, and its sound under one).
  function aacHeader(sound, size) {
    var n = size + 7;
    return [0xff, 0xf1, (1 << 6) | (sound.rate << 2) | (sound.channels >> 2), ((sound.channels & 3) << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 31, 0xfc];
  }

  // Frames shown at an even rate, for a video whose file can't be read.
  function evenFrames(dur, fps) {
    var n = Math.max(1, Math.round(dur * fps)), out = [];
    for (var i = 0; i < n; i++) out.push(i / fps);
    return out;
  }
  // The usual frames a second: the middle gap between frames (a phone's gaps wander).
  function fpsOf(times) {
    if (times.length < 2) return 30;
    var g = [];
    for (var i = 1; i < times.length; i++) if (times[i] > times[i - 1]) g.push(times[i] - times[i - 1]);
    g.sort(function (a, b) { return a - b; });
    var m = g[Math.floor(g.length / 2)];
    return m > 0 ? 1 / m : 30;
  }
  // The frame showing at a time, and a time in the middle of a frame (a browser asked for a frame's
  // exact start can land on the one before).
  function frameAt(times, t) {
    var lo = 0, hi = times.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (times[mid] <= t + 1e-6) lo = mid; else hi = mid - 1; }
    return lo;
  }
  function inFrame(times, i, dur) {
    var a = times[i], b = i + 1 < times.length ? times[i + 1] : Math.max(a, dur || a);
    return a + Math.min((b - a) / 2, 0.05);
  }

  // ----- The strike, by its sound -----
  // A ball being hit is a sharp crack: a jump over the noise just before it. pcm: the sound, one
  // number a sample; rate: samples a second. → [{ t, loud: 0 to 1 of the loudest }] in time order: the
  // cracks at least a third as loud as the loudest and most of a second apart.
  function strikes(pcm, rate) {
    var hop = Math.max(8, Math.round(rate * 0.002)), n = Math.floor(pcm.length / hop), e = new Float32Array(n), i, j;
    for (i = 0; i < n; i++) {
      var top = 0;
      // the change from one sample to the next: loud for a crack, small for wind and voices
      for (j = Math.max(1, i * hop); j < (i + 1) * hop; j++) { var d = Math.abs(pcm[j] - pcm[j - 1]); if (d > top) top = d; }
      e[i] = top;
    }
    if (n < 60) return [];
    var sorted = Array.prototype.slice.call(e).sort(function (a, b) { return a - b; }), quiet = sorted[Math.floor(n / 2)] || 0, loudest = sorted[n - 1];
    if (!(loudest > 0.002)) return []; // silence
    var before = 50, sum = 0, hits = [];
    for (i = 0; i < n; i++) {
      var base = Math.max(quiet, i ? sum / Math.min(i, before) : 0, loudest * 0.01);
      if (i >= 5 && e[i] > loudest * 0.33 && e[i] > base * 5) hits.push({ i: i, e: e[i] });
      sum += e[i];
      if (i >= before) sum -= e[i - before];
    }
    // one strike rings on and echoes: the start of each burst is the strike
    var gap = Math.round(0.8 * rate / hop), out = [];
    hits.forEach(function (h) {
      var last = out[out.length - 1];
      if (last && h.i - last.i < gap) { if (h.e > last.e) { if (h.i - last.i > 10) last.i = h.i; last.e = h.e; } return; }
      out.push({ i: h.i, e: h.e });
    });
    return out.map(function (h) { return { t: h.i * hop / rate, loud: h.e / loudest }; });
  }

  // ----- The moments, and the tempo between them -----
  // How slowed down it is, from how long the swing takes on the film: a real downswing is a fifth to
  // two fifths of a second and the whole swing down to impact about 1.1, so slow motion shows. With all
  // three marked the way down tells most: people differ less in it than in how long they take going back.
  // A file that itself has over 100 frames a second plays at real speed.
  function slowOf(marks, fps) {
    if (fps > 100) return 1;
    var t = null, usual = 0, down = marks.hit - marks.top, back = marks.top - marks.start;
    if (down > 0 && back > 0) {
      var odd = function (s) { var a = Math.log(down / s / (DOWN + 0.04)) / 0.18, b = Math.log(back / s / BACK) / 0.3; return a * a + b * b; };
      return SLOWS.reduce(function (best, s) { return odd(s) < odd(best) ? s : best; }, 1);
    }
    if (has(marks, 'start') && has(marks, 'hit')) { t = marks.hit - marks.start; usual = BACK + DOWN; }
    else if (has(marks, 'top') && has(marks, 'hit')) { t = marks.hit - marks.top; usual = DOWN + 0.04; }
    if (!(t > 0)) return 1;
    return SLOWS.reduce(function (best, s) { return Math.abs(Math.log(t / s / usual)) < Math.abs(Math.log(t / best / usual)) ? s : best; }, 1);
  }
  function has(m, k) { return !!m && typeof m[k] === 'number' && isFinite(m[k]); }
  // The one to find next: impact first (its sound gives it away), then back to the top, then the start.
  function nextMoment(m) { return !has(m, 'hit') ? 'hit' : !has(m, 'top') ? 'top' : !has(m, 'start') ? 'start' : null; }
  // About where a moment should be, from the ones he's found: a place to start looking, never a mark.
  function guess(m, k, slow, dur) {
    var t = null;
    if (k === 'hit') t = has(m, 'top') ? m.top + DOWN * slow : has(m, 'start') ? m.start + (BACK + DOWN) * slow : null;
    else if (k === 'top') t = has(m, 'hit') ? m.hit - DOWN * slow : has(m, 'start') ? m.start + BACK * slow : null;
    else if (k === 'start') t = has(m, 'top') ? m.top - BACK * slow : has(m, 'hit') ? m.hit - (BACK + DOWN) * slow : null;
    else if (k === 'end') t = has(m, 'hit') ? m.hit + AFTER * slow : null;
    return t == null ? null : Math.max(0, Math.min(dur, t));
  }
  // ----- The top and the start, by how the picture changes -----
  // How different two small grey pictures are (w dots across): the share of their dots that differ, once
  // a small drift of the whole picture, as from a phone held in the hand, is taken out. Only the middle
  // of the picture counts: that's where he is, and other people are at its sides.
  function change(a, b, w) {
    var h = Math.floor(a.length / w), side = Math.round(w * 0.14), all = 0, xx = 0, xy = 0, yy = 0, xt = 0, yt = 0, n = 0, x, y, i, gx, gy, d;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x; gx = (a[i + 1] - a[i - 1]) / 2; gy = (a[i + w] - a[i - w]) / 2; d = b[i] - a[i];
      if (d > 60 || d < -60) continue; // something passing, not the drift
      xx += gx * gx; xy += gx * gy; yy += gy * gy; xt += gx * d; yt += gy * d;
    }
    var det = xx * yy - xy * xy, dx = det > 1 ? (xt * yy - yt * xy) / det : 0, dy = det > 1 ? (yt * xx - xt * xy) / det : 0;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dx = dy = 0;
    for (y = 1; y < h - 1; y++) for (x = side; x < w - side; x++) {
      i = y * w + x; d = b[i] - a[i] - dx * (a[i + 1] - a[i - 1]) / 2 - dy * (a[i + w] - a[i - w]) / 2;
      all++;
      if (d > 14 || d < -14) n++;
    }
    return all ? n / all : 0;
  }
  // Pictures of the film at times before impact, each looked at once. look(t) → a promise of the picture
  // at t, small and grey: { g: its dots, 0 to 255, w: how many across }.
  function looker(look, hit) {
    var kept = {};
    var get = function (d) { var k = Math.round(Math.max(0, hit - d) * 1000); return kept[k] ? Promise.resolve(kept[k]) : look(k / 1000).then(function (p) { kept[k] = p; return p; }); };
    // how much it's changing around each time: from the one before to the one after. enough: whether to
    // stop there. → [{ d, m }]
    return function (ds, enough) {
      var pics = [], out = [];
      return ds.reduce(function (p, d) {
        return p.then(function (done) {
          return done || get(d).then(function (g) {
            pics.push(g);
            var i = pics.length - 1;
            if (i > 1) out.push({ d: ds[i - 1], m: change(pics[i - 2].g, g.g, g.w) });
            return !!enough && enough(out);
          });
        });
      }, Promise.resolve(false)).then(function () {
        // each with a little of its neighbours, so one odd picture doesn't count for much
        return smooth(out);
      });
    };
  }
  function smooth(list) { return list.map(function (x, i) { var a = list[i - 1] || x, b = list[i + 1] || x; return { d: x.d, m: (a.m + 2 * x.m + b.m) / 4 }; }); }
  function most(list, from, to) { return list.reduce(function (v, x) { return x.d >= from && x.d <= to ? Math.max(v, x.m) : v; }, 0); }
  // The still moment nearest impact with plenty of movement on both sides of it, or null. (ended: there's
  // no more of the film to look at.)
  function stillest(list, ended) {
    for (var i = 1; i + 1 < list.length; i++) {
      var x = list[i], k = speedOf(x.d);
      if (!k || x.m > list[i + 1].m || list[list.length - 1].d < x.d * (ended ? 1.5 : 2.3)) continue;
      if (Math.min(most(list, x.d / 3.5, x.d), most(list, x.d, x.d * 2.6)) > x.m * 1.6 + 0.001) return { d: x.d, slow: k };
    }
    return null;
  }
  // How slowed down a film is when the top's d seconds before impact, or 0 when that's no downswing.
  function speedOf(d) { return SLOWS.reduce(function (best, s) { return d > 0.6 * DOWN * s && d < 1.6 * DOWN * s && (!best || Math.abs(Math.log(d / s / DOWN)) < Math.abs(Math.log(d / best / DOWN))) ? s : best; }, 0); }
  // Where the top of the swing struck at `hit` is likely to be: a place for him to start looking, never
  // a mark. Going back from impact the picture changes a lot (the downswing), hardly at all (the top),
  // then a lot again (the backswing); how far back that still moment is says how slowed down the film is
  // too. → { hit, top, slow }, or null when it can't tell.
  function findTop(look, hit, fps) {
    var frame = 1 / Math.min(60, fps || 30), see = looker(look, hit), ds = [], d;
    // steps that grow the further back they are, as far as a swing slowed down 8 times goes
    for (d = frame; d <= Math.min(7.5, hit); d = Math.max(d * 1.12, d + frame)) ds.push(d);
    return see(ds, function (out) { return !!stillest(smooth(out)); }).then(function (list) {
      var low = stillest(list, true), k = low && low.slow, step = k && Math.max(frame, 0.02 * k);
      if (!low) return null;
      // closer: the middle of the stillest spell there
      for (ds = [], d = Math.max(frame, low.d - 6 * step); d <= Math.min(hit, low.d + 6 * step); d += step) ds.push(d);
      return see(ds).then(function (near) {
        var least = near.reduce(function (v, x) { return Math.min(v, x.m); }, 1), line = least + (most(near, 0, 1e9) - least) * 0.12;
        var quiet = near.filter(function (x) { return x.m <= line; });
        return { hit: hit, top: hit - (quiet.length ? (quiet[0].d + quiet[quiet.length - 1].d) / 2 : low.d), slow: k };
      });
    });
  }
  // And the start: going back from the top, where the picture first goes quiet. at: findTop's answer.
  // → its time, or null.
  function findStart(look, at, fps) {
    var k = at.slow, top = at.hit - at.top, step = Math.max(1 / Math.min(60, fps || 30), 0.055 * k), ds = [], d;
    for (d = top + 0.3 * k; d <= Math.min(at.hit, top + 1.5 * k); d += step) ds.push(d);
    if (ds.length < 8) return Promise.resolve(null);
    return looker(look, at.hit)(ds).then(function (list) {
      var least = list.reduce(function (v, x) { return Math.min(v, x.m); }, 1), line = least + (most(list, 0, top + 0.75 * k) - least) * 0.18;
      for (var i = 1; i + 1 < list.length; i++) if (list[i].m <= line && list[i + 1].m <= line) return at.hit - list[i].d + 0.02 * k;
      return null;
    });
  }

  // Why a moment can't go at t: it'd be out of order with the others. '' when it can.
  function outOfOrder(m, k, t) {
    var i = MOMENTS.indexOf(k), bad = MOMENTS.filter(function (o, j) { return j !== i && has(m, o) && (j < i ? m[o] >= t - 1e-6 : m[o] <= t + 1e-6); })[0];
    if (!bad) return '';
    var WORDS = { start: 'the start', top: 'the top', hit: 'impact', end: 'the finish' };
    return cap(WORDS[k]) + ' comes ' + (MOMENTS.indexOf(bad) < i ? 'after ' : 'before ') + WORDS[bad] + '.';
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // The tempo, once he's marked the start, the top and impact: { back, down (real seconds), ratio, lo,
  // hi: what it could be with every moment half a frame out }, or null.
  function tempo(m, slow, fps) {
    if (!has(m, 'start') || !has(m, 'top') || !has(m, 'hit')) return null;
    var k = slow || 1, back = (m.top - m.start) / k, down = (m.hit - m.top) / k, f = 1 / (fps || 30) / k;
    if (!(back > 0) || !(down > 0)) return null;
    return { back: back, down: down, ratio: back / down, lo: Math.max(0, back - f) / (down + f), hi: down > f ? (back + f) / (down - f) : Infinity, fps: (fps || 30) * k };
  }
  function ratio(v) { return (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, ''); }
  function secs(v) { return v.toFixed(2) + ' s'; }
  function tempoTitle(t) { return ratio(t.ratio) + ' to 1'; }
  function tempoTimes(t) { return secs(t.back) + ' back, ' + secs(t.down) + ' down'; }
  // How far to trust it: a downswing is only 8 frames of an ordinary video.
  function tempoTrust(t) {
    var f = Math.round(t.fps), lo = ratio(t.lo), hi = isFinite(t.hi) ? ratio(t.hi) : '';
    if (!hi || t.hi - t.lo >= 0.45) return 'At ' + f + ' frames a second, a frame either way makes it anything from ' + lo + (hi ? ' to ' + hi : ' up') + '. ' +
      (f < 50 ? 'Filmed at 60, or in slow motion, it’s much closer.' : 'Slow motion gets it closer.');
    return lo === hi ? 'At ' + f + ' frames a second, that’s as close as it gets.' : 'At ' + f + ' frames a second, it’s between ' + lo + ' and ' + hi + '.';
  }
  var TOUR = 'Tour players average from 3 to 1 up to almost 4 to 1, depending on who measures them: about 0.85 s back and a quarter of a second down. The one to watch is your own, and whether it stays the same from swing to swing.';
  // The tempos of several swings: { n, mean, lo, hi }, or null with under two.
  function tempos(list) {
    var r = list.filter(Boolean).map(function (t) { return t.ratio; });
    return r.length < 2 ? null : { n: r.length, mean: r.reduce(function (a, b) { return a + b; }, 0) / r.length, lo: Math.min.apply(null, r), hi: Math.max.apply(null, r) };
  }
  function temposSay(s) {
    return 'Your tempo averages ' + ratio(s.mean) + ' to 1 over ' + s.n + ' swings' + (ratio(s.lo) === ratio(s.hi) ? ', the same every time.' : ', from ' + ratio(s.lo) + ' to ' + ratio(s.hi) + '.');
  }

  // ----- Two swings side by side -----
  // A swing's moments with its finish filled in, or null when it hasn't the three that line it up.
  function whole(m, slow, dur) {
    if (!has(m, 'start') || !has(m, 'top') || !has(m, 'hit')) return null;
    return { start: m.start, top: m.top, hit: m.hit, end: has(m, 'end') ? m.end : Math.max(m.hit + 0.001, Math.min(dur, m.hit + AFTER * slow)), slow: slow };
  }
  // The moment of swing b that goes with time t of swing a. how 'moments': start, top, impact and
  // finish together, however fast each is; 'real': both at real speed, together at impact.
  function across(a, b, t, how) {
    if (how === 'real') return b.hit + (t - a.hit) * b.slow / a.slow;
    for (var i = 0; i < 3; i++) {
      var p = MOMENTS[i], q = MOMENTS[i + 1];
      if (i === 0 && t < a.start) return b.start + (t - a.start) * b.slow / a.slow;
      if (t <= a[q]) return b[p] + (t - a[p]) / (a[q] - a[p]) * (b[q] - b[p]);
    }
    return b.end + (t - a.end) * b.slow / a.slow;
  }
  // How fast b must run against a at that moment to stay in step.
  function paceAt(a, b, t, how) { var d = 0.002 * a.slow; return (across(a, b, t + d, how) - across(a, b, t, how)) / d; }

  // ----- The lines he draws. They're the marks js/review.js draws: { type: line, circle or angle, kind
  // (its colour), dash, … } with points in the video's own pixels, so they stay put as it plays. -----
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function toLine(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return dist(p, [a[0] + t * dx, a[1] + t * dy]);
  }
  // The points he can drag to change a mark.
  function handles(m) {
    if (m.type === 'line') return [m.from, m.to];
    if (m.type === 'circle') return [[m.at[0] + m.r, m.at[1]]];
    if (m.type === 'angle') return [m.vertex, m.a, m.b];
    return [];
  }
  function moved(m, dx, dy) {
    var o = JSON.parse(JSON.stringify(m)), go = function (p) { return [p[0] + dx, p[1] + dy]; };
    ['from', 'to', 'at', 'vertex', 'a', 'b'].forEach(function (k) { if (o[k]) o[k] = go(o[k]); });
    return o;
  }
  function reshaped(m, i, p) {
    var o = JSON.parse(JSON.stringify(m));
    if (m.type === 'line') o[i ? 'to' : 'from'] = p;
    else if (m.type === 'circle') o.r = Math.max(4, dist(m.at, p));
    else if (m.type === 'angle') o[['vertex', 'a', 'b'][i]] = p;
    return o;
  }
  // How far a point is from a mark's ink.
  function off(m, p) {
    if (m.type === 'line') return toLine(p, m.from, m.to);
    if (m.type === 'circle') return Math.abs(dist(p, m.at) - m.r);
    if (m.type === 'angle') return Math.min(toLine(p, m.vertex, m.a), toLine(p, m.vertex, m.b));
    return Infinity;
  }
  // What a press at p takes hold of, within reach (in the video's pixels): a handle of the chosen mark
  // first, then the nearest mark. → { mark, handle: its number, or -1 for the whole mark } or null.
  function grab(marks, sel, p, reach) {
    if (marks[sel]) {
      var hs = handles(marks[sel]), near = -1;
      hs.forEach(function (h, i) { if (dist(h, p) <= reach * 1.5 && (near < 0 || dist(h, p) < dist(hs[near], p))) near = i; });
      if (near >= 0) return { mark: sel, handle: near };
    }
    var best = -1, far = reach;
    marks.forEach(function (m, i) { var d = off(m, p); if (d <= far) { far = d; best = i; } });
    return best < 0 ? null : { mark: best, handle: -1 };
  }
  // Where an angle's degrees go: d from its corner, down the middle of its open side (farther out when
  // it's a narrow one, so they don't sit on its lines).
  function inside(m, d) {
    var one = function (p) { var l = dist(p, m.vertex) || 1; return [(p[0] - m.vertex[0]) / l, (p[1] - m.vertex[1]) / l]; };
    var a = one(m.a), b = one(m.b), x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y);
    if (l < 0.02) { x = -a[1]; y = a[0]; l = Math.hypot(x, y) || 1; } // straight across: either side will do
    var half = Math.sqrt(Math.max(0, 1 - Math.min(1, l * l / 4))), far = Math.min(3, Math.max(1, 0.75 / Math.max(0.01, half)));
    return [m.vertex[0] + x / l * d * far, m.vertex[1] + y / l * d * far];
  }
  // A mark drawn from one point to another. An angle's second side starts upright, for him to move.
  function drawn(type, a, b, kind) {
    if (type === 'circle') return { type: 'circle', at: a, r: Math.max(4, dist(a, b)), kind: kind };
    if (type === 'angle') { var l = dist(a, b); return { type: 'angle', vertex: a, a: b, b: [a[0], a[1] - l * 0.9], kind: kind }; }
    return { type: 'line', from: a, to: b, kind: kind };
  }

  // What to check, and what coaches read off it: TPI's names for a sway, a slide, early extension and
  // loss of posture, and the shaft's line at setup for coming over the top. at: a rough place to start,
  // for a right-hander in the middle of the picture (as parts of its width and height); he moves it.
  var CHECKS = [
    { id: 'head', view: 'face-on', name: 'Head', marks: [{ type: 'circle', at: [0.5, 0.27], r: 0.09 }],
      put: 'Put the circle round your head at the start.', look: 'A little drift back is fine. By impact your head should be back in it.' },
    { id: 'hips', view: 'face-on', name: 'Hips', marks: [{ type: 'line', from: [0.4, 0.42], to: [0.4, 0.86], dash: true }, { type: 'line', from: [0.6, 0.42], to: [0.6, 0.86], dash: true }],
      put: 'Put a line at the outside of each hip at the start.', look: 'Well past the back line going back is a sway. Well past the front line coming down is a slide.' },
    { id: 'club', view: 'down-the-line', name: 'Club', marks: [{ type: 'line', from: [0.66, 0.82], to: [0.24, 0.26], dash: true }],
      put: 'Put the line along the shaft at the start, and on up past your head.', look: 'Coming down with the club well above it is over the top.' },
    { id: 'seat', view: 'down-the-line', name: 'Backside', marks: [{ type: 'line', from: [0.34, 0.3], to: [0.34, 0.86], dash: true }],
      put: 'Put the line against your backside at the start.', look: 'Stay on it until impact. Coming off it is early extension: your hips have moved in toward the ball.' },
    { id: 'back', view: 'down-the-line', name: 'Back angle', marks: [{ type: 'line', from: [0.4, 0.52], to: [0.54, 0.28], dash: true }],
      put: 'Put the line along your back at the start.', look: 'The tilt should be much the same at the top and at impact. Standing up out of it is loss of posture.' }
  ];
  function check(id) { return CHECKS.filter(function (c) { return c.id === id; })[0] || null; }
  // Its marks on a w × h picture, turned round for a left-hander's view from down the line.
  function checkMarks(id, w, h, left) {
    var c = check(id), flip = left && c && c.view === 'down-the-line';
    var pt = function (p) { return [(flip ? 1 - p[0] : p[0]) * w, p[1] * h]; };
    return !c ? [] : c.marks.map(function (m) {
      var o = { type: m.type, kind: 'ref', check: id };
      if (m.dash) o.dash = true;
      if (m.at) { o.at = pt(m.at); o.r = m.r * Math.min(w, h * 0.7); } else { o.from = pt(m.from); o.to = pt(m.to); }
      return o;
    });
  }

  // ----- Which range shot it was -----
  // The shots hit within two minutes of when the ball on the film was, nearest first (the range's
  // clock shows only minutes, and runs its own). at: { date, time: "13:07:44" }.
  function shotsNear(sessions, at) {
    if (!at || !at.date || !/^\d\d:\d\d/.test(at.time || '')) return [];
    var mins = function (t) { return +t.slice(0, 2) * 60 + +t.slice(3, 5) + (t.length > 5 ? +t.slice(6, 8) / 60 : 0); }, now = mins(at.time), out = [];
    (sessions || []).forEach(function (s) {
      if (s.date !== at.date) return;
      (s.shots || []).forEach(function (x) {
        if (!x || !/^\d\d:\d\d$/.test(x.time || '')) return;
        // a shot timed 13:07 was hit some time in that minute
        var m = mins(x.time), d = now < m ? m - now : Math.max(0, now - m - 1);
        if (d <= 2) out.push({ session: s, shot: x, gap: d });
      });
    });
    return out.sort(function (a, b) { return a.gap - b.gap || (a.shot.time < b.shot.time ? -1 : a.shot.time > b.shot.time ? 1 : 0); });
  }
  // A time of day some seconds on: "13:07:41", 3.2 → "13:07:44".
  function later(time, s) {
    var m = /^(\d\d):(\d\d)(?::(\d\d))?/.exec(time || '');
    if (!m) return '';
    var t = (+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0) + Math.round(s) + 86400) % 86400, two = function (v) { return (v < 10 ? '0' : '') + v; };
    return two(Math.floor(t / 3600)) + ':' + two(Math.floor(t / 60) % 60) + ':' + two(t % 60);
  }

  return {
    MOMENTS: MOMENTS, NAMES: NAMES, SLOWS: SLOWS, BACK: BACK, DOWN: DOWN, AFTER: AFTER, CHECKS: CHECKS, TOUR: TOUR,
    boxHead: boxHead, readFilm: readFilm, aacHeader: aacHeader, evenFrames: evenFrames, fpsOf: fpsOf, frameAt: frameAt, inFrame: inFrame,
    strikes: strikes, slowOf: slowOf, has: has, nextMoment: nextMoment, guess: guess, findTop: findTop, findStart: findStart, outOfOrder: outOfOrder,
    tempo: tempo, tempoTitle: tempoTitle, tempoTimes: tempoTimes, tempoTrust: tempoTrust, tempos: tempos, temposSay: temposSay, ratio: ratio,
    whole: whole, across: across, paceAt: paceAt,
    handles: handles, moved: moved, reshaped: reshaped, off: off, grab: grab, inside: inside, drawn: drawn, check: check, checkMarks: checkMarks,
    shotsNear: shotsNear, later: later
  };
});
