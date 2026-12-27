/* The H Golf: the body tracker behind "Track your swing live" (js/track.js makes a swing of what it sees).
   It finds 33 points of one person in a picture: his ears, shoulders, elbows, wrists, hips, knees, ankles
   and the rest. The tracker itself is Google's MediaPipe (Apache 2.0), kept in vendor/mediapipe and run on
   this phone: the pictures go from the camera to here and no farther.
   It runs as a worker, so the page stays smooth; this same file is the worker. A phone whose workers can't
   draw (an iPhone before iOS 17) runs it in the page instead, a little less smoothly.
   Once its files are in, the worker shuts its own ways out (fetch and the rest): the page's Content
   Security Policy doesn't reach into a worker, and the promise is that no picture leaves the phone. */
(function () {
  'use strict';
  var WORKER = typeof document === 'undefined' && typeof importScripts === 'function';
  var VERSION = '0.10.35'; // of @mediapipe/tasks-vision: the last that sends Google nothing (CLAUDE.md)
  var BASE = 'vendor/mediapipe/', FILES = { bundle: 'vision_bundle.js', loader: 'vision_wasm_internal.js', wasm: 'vision_wasm_internal.wasm.gz', model: 'pose_landmarker_full.task' };
  var MB = { wasm: 3277445, model: 9398198 }, SIZE = MB.wasm + MB.model;

  // ----- Getting it ready, in either place -----
  // One of its files, saying how much has come.
  function get(url, on) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('net');
      if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { on(b.byteLength); return new Uint8Array(b); });
      var rd = r.body.getReader(), parts = [], n = 0;
      return (function next() {
        return rd.read().then(function (x) {
          if (x.done) { var out = new Uint8Array(n), at = 0; parts.forEach(function (p) { out.set(p, at); at += p.length; }); return out; }
          parts.push(x.value); n += x.value.length; on(x.value.length);
          return next();
        });
      })();
    });
  }
  // (a server may have unpacked it already)
  function unzip(b) {
    if (b[0] !== 0x1f || b[1] !== 0x8b) return Promise.resolve(b.buffer);
    return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  function script(url) {
    if (WORKER) { importScripts(url); return Promise.resolve(); }
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = url; s.onload = function () { ok(); }; s.onerror = function () { no(new Error('net')); };
      document.head.appendChild(s);
    });
  }
  // The tracker, with its files in and its first picture behind it. tell(how much of it has come, 0 to 1).
  function ready(base, tell) {
    var g = self, got = 0, on = function (n) { got += n; tell(Math.min(1, got / SIZE)); }, at = function (f) { return base + f + '?v=' + VERSION; };
    // it asks the browser's name whether a worker can draw, and gets some iPhones wrong: this asks the worker
    var c = WORKER ? (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null) : document.createElement('canvas');
    if (!c || !c.getContext('webgl2')) return Promise.reject(new Error('draw'));
    return Promise.all([get(at(FILES.wasm), on).then(unzip), get(at(FILES.model), on)]).then(function (f) {
      var had = g.exports;
      g.exports = {};
      return script(at(FILES.bundle)).then(function () {
        var lib = g.exports;
        g.exports = had;
        // (it says which of its parts it's using as if that were an error)
        g.Module = { wasmBinary: f[0], printErr: function (s) { if (!/^INFO:/.test(s)) console.error(s); } };
        return lib.PoseLandmarker.createFromOptions({ wasmLoaderPath: at(FILES.loader), wasmBinaryPath: at(FILES.wasm) },
          { canvas: c, baseOptions: { modelAssetBuffer: f[1], delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1 });
      });
    }).then(function (lm) {
      look(lm, new ImageData(64, 64)); // (its first is slow)
      return lm;
    });
  }
  // One picture: { p: [[x, y, how sure]] in its dots, w: [[x, y, z]] in metres }, or null with nobody in it.
  function look(lm, im) {
    var r = lm.detect(im), a = r.landmarks && r.landmarks[0], b = r.worldLandmarks && r.worldLandmarks[0], out = null;
    if (a && b) out = { p: a.map(function (m) { return [m.x * im.width, m.y * im.height, m.visibility == null ? 1 : m.visibility]; }), w: b.map(function (m) { return [m.x, m.y, m.z]; }) };
    if (r.close) r.close();
    return out;
  }

  // ----- As the worker -----
  if (WORKER) {
    var lm = null;
    var shut = function () {
      ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'BroadcastChannel', 'Worker', 'SharedWorker', 'importScripts', 'indexedDB', 'caches'].forEach(function (k) {
        for (var o = self; o; o = Object.getPrototypeOf(o)) if (Object.prototype.hasOwnProperty.call(o, k)) try { delete o[k]; } catch (e) { /* not one it lets go of */ }
        try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch (e) { /* the same */ }
      });
    };
    self.onmessage = function (e) {
      var d = e.data;
      if (d.base) {
        ready(d.base, function (k) { self.postMessage({ got: k }); }).then(function (x) { lm = x; shut(); self.postMessage({ ready: true, open: ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts'].filter(function (k) { return self[k] !== undefined; }) }); },
          function (err) { self.postMessage({ bad: String(err && err.message || err) }); });
        return;
      }
      var out = null, bad = null;
      try { out = look(lm, new ImageData(new Uint8ClampedArray(d.buf), d.w, d.h)); } catch (err) { bad = String(err && err.message || err); }
      self.postMessage({ id: d.id, out: out, bad: bad });
    };
    return;
  }

  // ----- In the page -----
  var SRC = document.currentScript && document.currentScript.src;
  // Why this browser can't: 'camera' (it won't share one: a page that isn't https, or a very old browser),
  // 'old' (no WebAssembly with SIMD, which iPhones have from iOS 16.4), or '' when it can.
  function can() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'camera';
    try {
      if (typeof DecompressionStream !== 'function' || !WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]))) return 'old';
    } catch (e) { return 'old'; } // (Lockdown Mode turns WebAssembly off)
    return '';
  }
  // Starts it. tell(0 to 1) as its files come. → { where: 'worker' or 'page', read(ImageData) → a promise of
  // what look() says, stop() }. Fails with 'net' (its files didn't come) or 'broken'.
  function start(tell) {
    var base = new URL(BASE, document.baseURI).href;
    tell = tell || function () {};
    return inWorker(base, tell).catch(function (e) { if (e.message === 'net') throw e; return inPage(base, tell); }).catch(function (e) { throw new Error(e && e.message === 'net' || e instanceof TypeError && !navigator.onLine ? 'net' : 'broken'); });
  }
  function inWorker(base, tell) {
    return new Promise(function (ok, no) {
      var w, n = 0, wait = {}, up = false, gone = false, got = 0, since = Date.now(), timer = 0;
      try { w = new Worker(SRC); } catch (e) { no(new Error('broken')); return; }
      var end = function (why) { gone = true; w.terminate(); Object.keys(wait).forEach(function (k) { wait[k].no(new Error(why)); }); wait = {}; no(new Error(why)); };
      w.onerror = function () { end('broken'); };
      w.onmessage = function (e) {
        var d = e.data, t;
        if (d.got != null) { got = d.got; since = Date.now(); tell(got); return; }
        if (d.bad != null && d.id == null) { end(/^(net|Failed to fetch|Load failed|NetworkError)/.test(d.bad) ? 'net' : d.bad); return; }
        if (d.ready) {
          up = true;
          ok({ where: 'worker', open: d.open, stop: function () { end('stopped'); }, read: function (im) {
            if (gone) return Promise.reject(new Error('stopped'));
            return new Promise(function (yes, not) { n++; wait[n] = { ok: yes, no: not }; w.postMessage({ id: n, buf: im.data.buffer, w: im.width, h: im.height }, [im.data.buffer]); });
          } });
          return;
        }
        t = wait[d.id];
        if (!t) return;
        delete wait[d.id];
        if (d.bad != null) t.no(new Error(d.bad)); else t.ok(d.out);
      };
      w.postMessage({ base: base });
      // one that goes quiet: its files are in, and it still isn't ready
      timer = setInterval(function () { if (up || gone) clearInterval(timer); else if (got >= 1 && Date.now() - since > 45000) { clearInterval(timer); end('broken'); } }, 1000);
    });
  }
  function inPage(base, tell) {
    return ready(base, tell).then(function (lm) {
      var live = true;
      return { where: 'page', stop: function () { if (live) { live = false; try { lm.close(); } catch (e) { /* gone already */ } } },
        read: function (im) { return new Promise(function (yes, no) { setTimeout(function () { if (!live) { no(new Error('stopped')); return; } try { yes(look(lm, im)); } catch (e) { no(e); } }, 0); }); } };
    });
  }
  window.GolfTracker = { can: can, start: start, SIZE: SIZE, VERSION: VERSION, FILES: FILES };
})();
