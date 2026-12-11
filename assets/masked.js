/* Shared helpers for the Masked Search Area prototype.
   One sample scene (synthetic, no client data) used by every screen, so Vision and Edge show the same pixels.
   Exposes window.MaskedProto = { STATE_KEY, defaults, readState, writeState, onState, loadScene,
   areaCanvas, fitCircle, inShell, nav }. */
(function () {
  var STATE_KEY = 'maskedSaProto';
  var defaults = {
    baseArea: 'msa1',
    areas: {
      msa1: { name: 'Masked Search Area 1', mode: 'Internal', cls: 'Boss', index: 0 },
      msa2: { name: 'Masked Search Area 2', mode: 'External', cls: 'Boss', index: 0 }
    },
    searchArea: 'SA_1',
    shapeName: 'Circle_1',
    generatedVision: false,
    generatedEdge: false
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function readState() {
    try {
      var s = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
      if (!s) return clone(defaults);
      var out = clone(defaults);
      Object.keys(s).forEach(function (k) { out[k] = s[k]; });
      out.areas = Object.assign(clone(defaults.areas), s.areas || {});
      return out;
    } catch (e) { return clone(defaults); }
  }
  function writeState(patch) {
    var s = readState();
    Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
    try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }
  function onState(cb) {
    window.addEventListener('storage', function (e) { if (e.key === STATE_KEY) cb(readState()); });
  }

  function baseUrl() {
    var scripts = document.getElementsByTagName('script');
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].getAttribute('src') || '';
      if (/masked\.js(\?|$)/.test(src)) return src.replace(/masked\.js.*$/, '');
    }
    return 'assets/';
  }
  var BASE = baseUrl();

  var scenePromise = null;
  function loadImg(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = rej;
      im.src = src;
    });
  }
  /* Scene: master 1600x1200; SA_1 = x560 y330 w520 h520; segmented class "Boss" instance 0 (blob-boss.png alpha). */
  function loadScene() {
    if (!scenePromise) {
      scenePromise = Promise.all([loadImg(BASE + 'master.jpg'), loadImg(BASE + 'blob-boss.png')]).then(function (r) {
        return {
          master: r[0], blob: r[1],
          W: 1600, H: 1200,
          sa: { x: 560, y: 330, w: 520, h: 520 },
          boss: { cx: 800, cy: 600, r: 170 },
          // Circle 1 caliper region, in master pixels
          region: { cx: 800, cy: 600, rInner: 125, rOuter: 215 }
        };
      });
    }
    return scenePromise;
  }

  /* Pixels of one area.
     opts.mode: 'Internal' (keep the blob, black elsewhere) | 'External' (blob black) | null (no mask)
     opts.crop: true -> canvas of the search-area size; false -> full master size.
     opts.outsideBlack: with crop=false, paint everything outside the search area black (what the line sees). */
  function areaCanvas(scene, opts) {
    opts = opts || {};
    var full = document.createElement('canvas');
    full.width = scene.W; full.height = scene.H;
    var g = full.getContext('2d');
    g.drawImage(scene.master, 0, 0);
    if (opts.mode === 'Internal' || opts.mode === 'External') {
      var m = document.createElement('canvas');
      m.width = scene.W; m.height = scene.H;
      var mg = m.getContext('2d');
      if (opts.mode === 'Internal') {
        // black everywhere except the blob
        mg.fillStyle = '#000'; mg.fillRect(0, 0, scene.W, scene.H);
        mg.globalCompositeOperation = 'destination-out';
        mg.drawImage(scene.blob, 0, 0);
      } else {
        // black only on the blob
        mg.drawImage(scene.blob, 0, 0);
        mg.globalCompositeOperation = 'source-in';
        mg.fillStyle = '#000'; mg.fillRect(0, 0, scene.W, scene.H);
      }
      if (opts.limitToArea !== false) {
        // the mask only acts inside the base search area
        var clip = document.createElement('canvas');
        clip.width = scene.W; clip.height = scene.H;
        var cg = clip.getContext('2d');
        cg.drawImage(m, scene.sa.x, scene.sa.y, scene.sa.w, scene.sa.h, scene.sa.x, scene.sa.y, scene.sa.w, scene.sa.h);
        m = clip;
      }
      g.drawImage(m, 0, 0);
    }
    if (opts.outsideBlack) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, scene.W, scene.sa.y);
      g.fillRect(0, scene.sa.y + scene.sa.h, scene.W, scene.H - scene.sa.y - scene.sa.h);
      g.fillRect(0, scene.sa.y, scene.sa.x, scene.sa.h);
      g.fillRect(scene.sa.x + scene.sa.w, scene.sa.y, scene.W - scene.sa.x - scene.sa.w, scene.sa.h);
    }
    if (!opts.crop) return full;
    var c = document.createElement('canvas');
    c.width = scene.sa.w; c.height = scene.sa.h;
    c.getContext('2d').drawImage(full, scene.sa.x, scene.sa.y, scene.sa.w, scene.sa.h, 0, 0, scene.sa.w, scene.sa.h);
    return c;
  }

  /* Radial caliper circle fit on a canvas (master pixels).
     region {cx, cy, rInner, rOuter}; opts {calipers=12, width=10, threshold=5, filter=3, polarity='both'}.
     Returns {ok, points:[{x,y,found}], circle:{cx,cy,r}, errorPct, message}. */
  function fitCircle(canvas, region, opts) {
    opts = opts || {};
    var N = opts.calipers || 12, width = opts.width || 10, thr = opts.threshold == null ? 5 : opts.threshold;
    var filt = opts.filter || 3;
    var g = canvas.getContext('2d');
    var x0 = Math.max(0, Math.floor(region.cx - region.rOuter - width)), y0 = Math.max(0, Math.floor(region.cy - region.rOuter - width));
    var x1 = Math.min(canvas.width, Math.ceil(region.cx + region.rOuter + width)), y1 = Math.min(canvas.height, Math.ceil(region.cy + region.rOuter + width));
    var data = g.getImageData(x0, y0, x1 - x0, y1 - y0);
    var w = data.width, d = data.data;
    function grey(x, y) {
      x = Math.round(x) - x0; y = Math.round(y) - y0;
      if (x < 0 || y < 0 || x >= w || y >= data.height) return 0;
      var i = (y * w + x) * 4;
      return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    var pts = [];
    for (var k = 0; k < N; k++) {
      var a = (2 * Math.PI * k) / N, ca = Math.cos(a), sa = Math.sin(a);
      var prof = [];
      for (var r = region.rInner; r <= region.rOuter; r++) {
        var s = 0, n = 0;
        for (var t = -width / 2; t <= width / 2; t++) {
          s += grey(region.cx + r * ca - t * sa, region.cy + r * sa + t * ca); n++;
        }
        prof.push(s / n);
      }
      var half = Math.floor(filt / 2), best = -1, bestR = null;
      for (var i = half; i < prof.length - half - 1; i++) {
        var gsum = 0;
        for (var j = 0; j <= half; j++) gsum += prof[i + 1 + j] - prof[i - j];
        var grad = gsum / (half + 1);
        var mag = opts.polarity === 'lightToDark' ? -grad : opts.polarity === 'darkToLight' ? grad : Math.abs(grad);
        if (mag > thr && mag > best) { best = mag; bestR = region.rInner + i + 0.5; }
      }
      if (bestR != null) pts.push({ x: region.cx + bestR * ca, y: region.cy + bestR * sa, found: true });
    }
    if (pts.length < 3) return { ok: false, points: pts, message: 'Not enough edge points found' };
    // algebraic (Kasa) circle fit
    var sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0, m = pts.length;
    pts.forEach(function (p) { var z = p.x * p.x + p.y * p.y; sx += p.x; sy += p.y; sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; sxz += p.x * z; syz += p.y * z; sz += z; });
    var A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, m]], B = [sxz, syz, sz];
    function det3(M) { return M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]); }
    var D = det3(A);
    if (Math.abs(D) < 1e-9) return { ok: false, points: pts, message: 'Points do not form a circle' };
    function col(M, c, v) { return M.map(function (row, ri) { return row.map(function (val, ci) { return ci === c ? v[ri] : val; }); }); }
    var a1 = det3(col(A, 0, B)) / D, b1 = det3(col(A, 1, B)) / D, c1 = det3(col(A, 2, B)) / D;
    var cx = a1 / 2, cy = b1 / 2, rr = Math.sqrt(Math.max(0, c1 + cx * cx + cy * cy));
    var err = 0;
    pts.forEach(function (p) { err += Math.abs(Math.hypot(p.x - cx, p.y - cy) - rr); });
    var errorPct = rr > 0 ? (100 * err) / m / rr : 100;
    return { ok: true, points: pts, circle: { cx: cx, cy: cy, r: rr }, errorPct: errorPct };
  }

  function inShell() { try { return window.self !== window.top; } catch (e) { return true; } }
  function nav(to) { if (inShell()) window.parent.postMessage({ type: 'masked-sa-nav', to: to }, '*'); }

  window.MaskedProto = { STATE_KEY: STATE_KEY, defaults: defaults, readState: readState, writeState: writeState, onState: onState,
    loadScene: loadScene, areaCanvas: areaCanvas, fitCircle: fitCircle, inShell: inShell, nav: nav };
})();
