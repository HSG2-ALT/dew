// Dew's glass. Each piece is treated as a slab with a rounded bead for an edge: light
// entering the bead is bent by Snell's law, and that bend becomes a displacement map
// shaped to the element. Maps are rebuilt only when a size changes; motion only ever
// touches the bend strength, which is cheap.
const Glass = (() => {
  const NS = 'http://www.w3.org/2000/svg', defs = document.getElementById('lenses');
  const make = (n, a, ...kids) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const solid = matchMedia('(prefers-reduced-transparency: reduce)');
  const all = new Map(); let n = 0, frosted = false;

  // Sideways shift, in pixels, for light landing at each depth across the bead.
  const STEPS = 256, INDEX = 1.5;
  function profile(bezel, thick) {
    const out = new Float32Array(STEPS + 1), height = x => (1 - (1 - x) ** 4) ** .25;
    let max = 0;
    for (let i = 0; i <= STEPS; i++) {
      const x = Math.max(i / STEPS, .002), e = .001;
      const slope = (height(Math.min(1, x + e)) - height(x - e)) / (2 * e) * .55;
      const a = Math.atan(slope), b = Math.asin(Math.sin(a) / INDEX);
      out[i] = Math.tan(a - b) * (thick + height(x) * bezel * .55);
      max = Math.max(max, out[i]);
    }
    return { out, max };
  }

  // Drawn at half size and remembered: the bend is smooth, so nothing is lost.
  const maps = new Map();
  function map(W, H, R0, B0, p) {
    const key = [W, H, R0, B0, p.max].join();
    if (maps.has(key)) return maps.get(key);
    if (maps.size > 24) maps.delete(maps.keys().next().value);
    const w = Math.round(W / 2), h = Math.round(H / 2), r = R0 / 2, bezel = B0 / 2;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), im = g.createImageData(w, h), d = new Uint32Array(im.data.buffer);
    const flat = 0xff808080, hx = w / 2, hy = h / 2;
    d.fill(flat);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // The middle is flat glass: skip straight over it.
      if (y > bezel + r && y < h - bezel - r && x > bezel && x < w - bezel) { x = Math.max(x, w - Math.floor(bezel) - 1); continue; }
      const px = x + .5 - hx, py = y + .5 - hy, qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r);
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.hypot(ox, oy);
      const depth = r - len - Math.min(Math.max(qx, qy), 0);
      if (depth < 0 || depth >= bezel) continue;
      let nx = 0, ny = 0;
      if (len > 0) { nx = ox / len; ny = oy / len; } else if (qx > qy) nx = 1; else ny = 1;
      const m = p.out[Math.round(depth / bezel * STEPS)] / p.max * 127;
      const R = Math.round(128 - Math.sign(px) * nx * m), G = Math.round(128 - Math.sign(py) * ny * m);
      d[y * w + x] = 0xff800000 | G << 8 | R;
    }
    g.putImageData(im, 0, 0);
    const url = c.toDataURL(); maps.set(key, url); return url;
  }

  // Light from the upper left catches the bead where it faces it, with a weaker glint where it leaves.
  function shine(W, H, R0, B0) {
    const key = ['s', W, H, R0, B0].join(); if (maps.has(key)) return maps.get(key);
    const w = W, h = H, r = R0, bezel = Math.min(9, B0), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), im = g.createImageData(w, h), d = im.data, hx = w / 2, hy = h / 2, lx = -.5, ly = -.866;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (y > bezel + r && y < h - bezel - r && x > bezel && x < w - bezel) { x = Math.max(x, w - Math.floor(bezel) - 1); continue; }
      const px = x + .5 - hx, py = y + .5 - hy, qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r), ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.hypot(ox, oy);
      const depth = r - len - Math.min(Math.max(qx, qy), 0); if (depth < 0 || depth >= bezel) continue;
      let nx = 0, ny = 0; if (len > 0) { nx = ox / len * Math.sign(px); ny = oy / len * Math.sign(py); } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
      const t = 1 - depth / bezel, f = nx * lx + ny * ly, lit = f > 0 ? f ** 2 : (-f) ** 3 * .6;
      const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255 * Math.min(1, lit * t ** 2.2 * .85);
    }
    g.putImageData(im, 0, 0); const url = c.toDataURL(); maps.set(key, url); return url;
  }

  const softness = g => frosted ? Math.max(9, g.frost * 1.6) : g.frost;

  function fit(el) {
    const g = all.get(el); if (!g || solid.matches) return;
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight), key = w + 'x' + h;
    if (!w || !h || g.key === key) return;
    g.key = key;
    const r = Math.min(g.radius, h / 2, w / 2), bezel = Math.min(g.bezel, h / 2, w / 2), p = profile(bezel, g.thick);
    g.scale = p.max * 2;
    const box = { x: 0, y: 0, width: w, height: h };
    const bend = (k, res) => make('feDisplacementMap', { in: 'soft', in2: 'map', scale: g.scale * k, xChannelSelector: 'R', yChannelSelector: 'G', result: res });
    const only = (from, row, res) => make('feColorMatrix', { in: from, values: row, result: res });
    g.blur = make('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: softness(g), result: 'soft' });
    const f = make('filter', { id: g.id, ...box, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, g.blur,
      make('feImage', { href: map(w, h, r, bezel, p), ...box, preserveAspectRatio: 'none', result: 'map' }));
    if (g.prism) {
      // Red bends a little less than blue, so bright edges split into faint colour.
      g.bends = [[bend(.9, 'r'), .9], [bend(1, 'g'), 1], [bend(1.1, 'b'), 1.1]];
      f.append(...g.bends.map(b => b[0]),
        only('r', '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'R'), only('g', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'G'), only('b', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'B'),
        make('feBlend', { in: 'R', in2: 'G', mode: 'screen', result: 'RG' }), make('feBlend', { in: 'RG', in2: 'B', mode: 'screen', result: 'out' }));
    } else { g.bends = [[bend(1, 'out'), 1]]; f.append(g.bends[0][0]); }
    f.append(make('feImage', { href: shine(w, h, r, bezel), ...box, preserveAspectRatio: 'none', result: 'shine' }), make('feComposite', { in: 'shine', in2: 'out', operator: 'over' }));
    document.getElementById(g.id)?.remove(); defs.append(f);
    el.style.backdropFilter = `url(#${g.id}) saturate(1.6)`;
  }

  function add(el) {
    const d = el.dataset;
    const g = { id: 'lens' + n++, radius: +d.lens, bezel: +d.bezel || 22, thick: +d.thick || 20, frost: +d.frost || 1.6, prism: 'prism' in d, bends: [] };
    const order = all.size; all.set(el, g);
    let wait; new ResizeObserver(() => { clearTimeout(wait); if (el.classList.contains('sheet')) return; wait = setTimeout(() => fit(el), g.key ? 80 : el.closest('#stage') ? 480 + 60 * order : 0); }).observe(el);
  }

  const forget = el => { const g = all.get(el); if (g) g.key = ''; };
  function look(f) {
    frosted = f; document.documentElement.classList.toggle('frosted', f);
    for (const g of all.values()) g.blur?.setAttribute('stdDeviation', softness(g));
  }

  // Apple describes a spring by how long it feels and how much it bounces. This solves that
  // spring exactly and hands CSS the curve, so motion runs off the main thread.
  function spring(feel, bounce) {
    const w0 = 2 * Math.PI / feel, z = 1 - bounce, T = feel * (1.25 + bounce), pts = [];
    for (let i = 0; i <= 48; i++) {
      const t = T * i / 48, wd = w0 * Math.sqrt(Math.max(1e-9, 1 - z * z));
      const y = z < 1 ? 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + z * w0 / wd * Math.sin(wd * t)) : 1 - Math.exp(-w0 * t) * (1 + w0 * t);
      pts.push(i === 48 ? 1 : +y.toFixed(4));
    }
    return { ease: `linear(${pts.join()})`, ms: T * 1000 };
  }
  const smooth = spring(.42, 0), snap = spring(.38, .16), root = document.documentElement.style;
  root.setProperty('--smooth', smooth.ease); root.setProperty('--smooth-t', smooth.ms + 'ms'); root.setProperty('--snap', snap.ease); root.setProperty('--snap-t', snap.ms + 'ms');

  document.querySelectorAll('[data-lens]').forEach(add);
  return { add, fit, forget, look, smooth, snap, calm: () => calm.matches };
})();
