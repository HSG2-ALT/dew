// Subtitles on their own piece of glass. They can be moved, resized and restyled while they
// play, and every choice is remembered. Sizes follow the picture, so they read the same in a
// small window and in full screen: two lines at most, about 42 characters each.
const Captions = (() => {
  const box = $('#caps'), pane = $('#caps .cap'), FONTS = { clean: 'Clean', easy: 'Easy read', serif: 'Bookish', mono: 'Typewriter', round: 'Handwritten' };
  const LOOKS = { glass: 'Glass', solid: 'Solid', outline: 'Outline', plain: 'Shadow' }, INKS = ['#ffffff', '#ffe27a', '#9ff0ff', '#b8f5b0', '#ffc2dd', '#0f2a33'];
  const BASE = { on: false, lang: '', look: 'glass', font: 'clean', ink: '#ffffff', size: 100, back: 45, x: 50, y: 90, delay: 0, follow: true };
  const set = () => mem.caps = { ...BASE, ...(mem.caps || { on: !!mem.subs }) };
  let lines = [], list = [], track = null, shown = '', turnN = 0, sample = 0, ends = 0, rolling = false;

  /* ----- reading the files ----- */
  const time = t => t.split(':').reduce((a, b) => a * 60 + parseFloat(b), 0);
  const plain = s => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[\u200b\u200e\u200f]/g, '').trim();
  function parse(text) {
    const out = [], auto = /<\d\d:\d\d:\d\d\.\d{3}>/.test(text);
    for (const part of text.replace(/\r/g, '').split(/\n\n+/)) {
      const rows = part.split('\n'), i = rows.findIndex(r => r.includes('-->')); if (i < 0) continue;
      const [s, e] = rows[i].split('-->').map(x => time(x.trim().split(' ')[0])), body = rows.slice(i + 1).filter(r => r.trim());
      if (!auto) { const t = plain(body.join('\n')); if (t) out.push({ s, e, t }); continue; }
      // Automatic captions repeat the line before; only the row with word times is new.
      const row = body.find(r => /<\d\d:/.test(r)); if (!row) continue; const words = []; let at = s;
      for (const m of row.matchAll(/<(\d\d:\d\d:\d\d\.\d{3})>|([^<]+)|<[^>]*>/g)) { if (m[1]) at = time(m[1]); else if (m[2]?.trim()) words.push([at, plain(m[2])]); }
      if (words.length) out.push({ s, e, t: words.map(w => w[1]).join(' '), words });
    }
    rolling = auto; return out;
  }

  /* ----- drawing ----- */
  function dress() {
    const c = set();
    for (const b of $$('.caps')) { b.dataset.look = c.look; b.dataset.font = c.font; b.dataset.dark = c.ink === '#0f2a33'; b.style.setProperty('--ink-c', c.ink); b.style.setProperty('--back', c.back / 100); b.style.setProperty('--size', c.size / 100); }
    box.style.left = c.x + '%'; box.style.top = c.y + '%'; rise(); fit();
  }
  // How far they step up when the buttons appear, so nothing covers them.
  const rise = () => { const H = stage.clientHeight; box.style.setProperty('--rise', Math.max(0, set().y / 100 * H - (H - $('#controls').offsetHeight - 34)) + 'px'); };
  function demo() {
    const v = mem.history[0], cap = h('div', { class: 'cap glass', 'data-lens': 20, 'data-bezel': 15, 'data-thick': 26, 'data-frost': 2.4 }, h('span', { class: 'ln' }, 'This is how your subtitles look')), b = h('div', { class: 'caps' }, cap);
    Glass.add(cap); setTimeout(dress); return h('div', { class: 'capdemo', style: v ? `background-image:url(${thumb(v.id, true)})` : '' }, b);
  }
  let wait = 0; const fit = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(() => { if (set().look === 'glass' && !box.hidden) { pane.style.minWidth = ''; pane.style.minWidth = Math.ceil(pane.offsetWidth / 48) * 48 + 'px'; Glass.fit(pane); } else { pane.style.minWidth = ''; pane.style.backdropFilter = ''; Glass.forget(pane); } }); };
  function draw() {
    const c = set(), t = video.currentTime - c.delay; let now = track ? lines.filter(l => t >= l.s && t < l.e) : [];
    if (rolling) now = now.slice(-2);
    if (!now.length && sample > Date.now()) now = [{ t: 'This is how your subtitles look' }];
    const key = now.map(l => l.t).join('\n');
    if (key !== shown) {
      shown = key; box.hidden = !key;
      if (key) { pane.replaceChildren(...now.flatMap(l => l.words ? [h('span', { class: 'ln' }, l.words.map(w => { const s = h('span', { class: 'w' }, w[1] + ' '); s.at = w[0]; return s; }))] : l.t.split('\n').slice(0, 3).map(r => h('span', { class: 'ln' }, r)))); fit(); }
    }
    if (key && rolling) for (const w of pane.querySelectorAll('.w')) w.classList.toggle('later', c.follow && w.at > t);
  }
  // Checked with every picture, so words land with the voice.
  const tick = () => { if (track || sample > Date.now()) draw(); video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : setTimeout(tick, 80); };
  video.addEventListener('seeked', draw); video.addEventListener('pause', draw); tick();

  /* ----- choosing ----- */
  async function use(s) {
    const c = set(), my = ++turnN; track = null; lines = []; shown = ''; box.hidden = true; c.on = !!s; if (s) c.lang = s.lang; keep(); button();
    if (!s) return;
    try { const r = await fetch(`/subs/${now_playing.id}/${encodeURIComponent(s.lang)}`); if (!r.ok) throw 0; const t = await r.text(); if (my !== turnN) return; lines = parse(t); track = s; draw(); }
    catch { if (my === turnN) toast("Those subtitles couldn't be loaded"); }
  }
  const button = () => { const b = $('[data-do=subs]'); b.disabled = !list.length; b.setAttribute('aria-pressed', !!track || (set().on && list.length > 0)); };
  function start(info) {
    list = info.subs || []; track = null; lines = []; shown = ''; box.hidden = true; const c = set(); button(); dress();
    if (c.on && list.length) use(best());
  }
  const best = () => { const c = set(); return list.find(s => s.lang === c.lang) || list.find(s => c.lang && s.lang.split('-')[0] === c.lang.split('-')[0]) || list.find(s => /^en/.test(s.lang)) || list[0]; };
  const toggle = () => use(track ? null : best());

  /* ----- the settings, with the real subtitle as the preview ----- */
  function change(k, v) { set()[k] = v; keep(); sample = Date.now() + 6000; clearTimeout(ends); ends = setTimeout(draw, 6100); dress(); shown = '\0'; draw(); }
  function controls(redraw) {
    const c = set(), pick = (label, key, opts) => h('div', { class: 'opt' }, h('span', {}, label), h('div', { class: 'seg', role: 'group', 'aria-label': label }, Object.entries(opts).map(([v, n]) => h('button', { 'aria-pressed': String(c[key] === v), 'data-v': v, onclick: e => { change(key, v); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', b === e.currentTarget); } }, n))));
    const slide = (label, key, min, max, step, say) => { const out = h('output', {}, say(c[key])), i = h('input', { type: 'range', min, max, step, value: c[key], 'aria-label': label, oninput: () => { change(key, +i.value); out.textContent = say(+i.value); i.style.setProperty('--v', (i.value - min) / (max - min)); } }); i.style.setProperty('--v', (c[key] - min) / (max - min)); return h('label', { class: 'opt' }, h('span', {}, label), i, out); };
    return [pick('Look', 'look', LOOKS), pick('Letters', 'font', FONTS),
      h('div', { class: 'opt' }, h('span', {}, 'Colour'), h('div', { class: 'inks', role: 'group', 'aria-label': 'Colour' }, INKS.map((k, i) => h('button', { style: '--k:' + k, 'aria-label': ['White', 'Yellow', 'Light blue', 'Light green', 'Pink', 'Dark'][i], 'aria-pressed': String(c.ink === k), onclick: e => { change('ink', k); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', b === e.currentTarget); } })))),
      slide('Size', 'size', 60, 220, 5, v => v + '%'), slide('Background', 'back', 0, 100, 5, v => v + '%'), slide('Timing', 'delay', -5, 5, .1, v => v ? (v > 0 ? '+' : '') + v.toFixed(1) + ' s' : 'On time'),
      h('div', { class: 'opt' }, h('span', {}, 'Light up words as they are said'), h('button', { class: 'switch', role: 'switch', 'aria-checked': String(c.follow), 'aria-label': 'Light up words as they are said', onclick: e => { change('follow', !set().follow); e.currentTarget.setAttribute('aria-checked', set().follow); } })),
      h('button', { class: 'plainbtn', onclick: () => { const { on, lang } = set(); mem.caps = { ...BASE, on, lang }; change('x', 50); redraw(); } }, 'Back to the original look')];
  }
  function open(b) {
    if (!$('#sheet').hidden && $('#sheet').anchor === b) return closeSheet();
    const paint = () => openSheet(b, h('h3', {}, 'Subtitles'), h('div', { class: 'langs' }, [null, ...(track ? [track] : []), ...list.filter(s => s !== track)].map(s => h('button', { 'aria-pressed': String((s?.lang || '') === (track?.lang || '')), onclick: e => { use(s); for (const x of e.currentTarget.parentNode.children) x.setAttribute('aria-pressed', x === e.currentTarget); } }, s ? s.name + (s.auto ? ' (automatic)' : '') : 'Off'))), h('div', { class: 'tuner' }, controls(paint)), h('p', { class: 'small' }, 'Drag the subtitles to move them. Double-click to put them back.'));
    paint();
  }

  /* ----- moving them by hand ----- */
  let held = null;
  pane.addEventListener('pointerdown', e => { if (e.button) return; e.stopPropagation(); const s = stage.getBoundingClientRect(), c = set(); held = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, w: s.width, h: s.height }; pane.setPointerCapture(e.pointerId); box.classList.add('held'); });
  pane.addEventListener('pointermove', e => { if (!held) return; const c = set(), half = pane.offsetWidth / held.w * 50, tall = pane.offsetHeight / held.h * 100; let x = held.cx + (e.clientX - held.x) / held.w * 100; if (Math.abs(x - 50) < 2) x = 50; c.x = Math.max(half + 1, Math.min(99 - half, x)); c.y = Math.max(tall + 2, Math.min(97, held.cy + (e.clientY - held.y) / held.h * 100)); box.style.left = c.x + '%'; box.style.top = c.y + '%'; });
  const drop = () => { if (held) { held = null; box.classList.remove('held'); keep(); } }; pane.addEventListener('pointerup', drop); pane.addEventListener('pointercancel', drop);
  pane.addEventListener('click', e => e.stopPropagation()); pane.addEventListener('dblclick', e => { e.stopPropagation(); Object.assign(set(), { x: 50, y: 90 }); keep(); dress(); });
  new ResizeObserver(() => { rise(); shown = '\0'; draw(); }).observe(stage);

  return { start, toggle, open, controls, demo, stop() { track = null; lines = []; list = []; shown = ''; box.hidden = true; } };
})();
