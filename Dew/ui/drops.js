// Drops: short videos as a stack of tall cards. The stack is one live spring, so a flick, the
// wheel and the arrow keys all move the same thing, and it can be caught at any point.
const Drops = (() => {
  let root, list = [], at = 0, cards = new Map(), high = 1, filling = null, dry = 0, open = false, sound = true;
  const s = Springy({ y: 0 }, p => { for (const [i, c] of cards) pose(c, i - p.y); });
  const tall = id => `https://i.ytimg.com/vi/${id}/oardefault.jpg`;

  function pose(c, d) {
    const a = Math.min(1, Math.abs(d));
    c.el.style.transform = `translate3d(0,${(d * high).toFixed(2)}px,0) scale(${(1 - a * .07).toFixed(4)})`;
    c.el.style.opacity = (1 - a * .5).toFixed(3); c.el.style.visibility = Math.abs(d) > 1.6 ? 'hidden' : '';
  }

  /* ----- finding things to show ----- */
  function sources() {
    const pick = (l, n) => [...l].sort(() => Math.random() - .5).slice(0, n), out = [];
    const words = Taste.words(14), chans = [...Taste.chans(8), ...mem.follows.map(f => ({ key: f.id, name: f.name }))];
    for (const w of pick(words, 3)) out.push([w.name, () => tube('search', { query: w.name + ' #shorts', fresh: undefined })]);
    if (words.length > 3) { const [a, b] = pick(words.slice(0, 6), 2); out.push([a.name, () => tube('search', { query: a.name + ' ' + b.name + ' #shorts' })]); }
    for (const c of pick(chans, 2)) out.push([c.name, () => tube('browse', { browseId: c.key, params: 'EgZzaG9ydHPyBgUKA5oBAA==' }).then(r => ({ ...r, shorts: r.shorts.map(v => ({ ...v, channel: c.name, channelId: c.key })) }))]);
    for (const x of pick(mem.topics.length ? mem.topics : TOPICS, words.length > 5 ? 1 : 3)) out.push([x, () => tube('search', { query: x.toLowerCase() + ' #shorts' })]);
    return out;
  }
  function fill() {
    return filling ||= (async () => {
      const src = sources(), got = await Promise.allSettled(src.map(x => x[1]())), had = new Set([...(mem.dropped || []), ...list.map(v => v.id)]), fresh = [];
      got.forEach((r, i) => { if (r.status === 'fulfilled') for (const v of r.value.shorts || []) if (!had.has(v.id)) { had.add(v.id); fresh.push({ ...v, from: src[i][0] }); } });
      if (!list.length && !fresh.length) { const bad = got.find(r => r.status === 'rejected'); if (bad) throw bad.reason; }
      dry = fresh.length ? 0 : dry + 1; list.push(...Taste.order(fresh).slice(0, 40));
    })().finally(() => { filling = null; });
  }

  /* ----- cards ----- */
  function card(i) {
    const v = list[i], vid = h('video', { playsinline: true, loop: true, poster: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }), bar = h('i'), c = { v, vid, spent: 0, last: 0 };
    const img = h('img', { class: 'still', src: tall(v.id), alt: '' }); img.addEventListener('error', () => { img.src = thumb(v.id, true); }, { once: true });
    const act = (ic, label, fn, on) => { const b = h('button', { class: 'act' + (on ? ' on' : ''), 'aria-label': label, onclick: e => { e.stopPropagation(); fn(b); } }, h('span', { class: 'glassy' }, icon(ic)), h('small', {}, label)); return b; };
    c.like = act('heart', 'Like', b => { const on = b.classList.toggle('on'); mem.liked = (mem.liked || []).filter(x => x !== v.id); if (on) mem.liked.unshift(v.id); Taste.learn(v, on ? 3 : -3); }, mem.liked?.includes(v.id));
    c.by = h('a', { class: 'who', href: v.channelId ? '#/channel/' + v.channelId : null }, v.channel || '');
    c.el = h('article', { class: 'drop-card', 'aria-label': v.title }, vid, img,
      h('div', { class: 'told' }, h('span', { class: 'why' }, Taste.why(v)), h('h2', {}, v.title), c.by, h('div', { class: 'ran' }, bar)),
      h('div', { class: 'acts-col' }, c.like,
        act('save', 'Save', b => b.classList.toggle('on', toggleSaved(c.v)), mem.saved.some(x => x.id === v.id)),
        act('get', 'Download', b => downloadSheet(v.id, b)),
        act('less', 'Less like this', () => { Taste.learn(v, -5); c.told = true; toast("Got it. You'll see less like that."); go(at + 1); })),
      h('span', { class: 'big-play' }, icon('play')));
    vid.volume = mem.volume; vid.muted = !sound;
    vid.addEventListener('timeupdate', () => { const n = vid.currentTime, d = n - c.last; if (d > 0 && d < 1.5) c.spent += d; c.last = n; bar.style.transform = `scaleX(${vid.duration ? n / vid.duration : 0})`; });
    vid.addEventListener('playing', () => c.el.classList.add('on')); vid.addEventListener('waiting', () => c.el.classList.add('slow')); vid.addEventListener('canplay', () => c.el.classList.remove('slow'));
    vid.addEventListener('pause', () => c.el.classList.add('held')); vid.addEventListener('play', () => c.el.classList.remove('held'));
    return c;
  }
  async function load(c, i) {
    if (c.loading) return c.loading;
    return c.loading = resolve(c.v.id).then(info => {
      if (cards.get(i) !== c) return; c.info = info; Object.assign(c.v, { channel: info.channel, channelId: info.channelId, len: clock(info.duration) });
      c.by.textContent = info.channel || ''; c.by.href = '#/channel/' + info.channelId;
      if (info.live) throw new Error('live'); c.stream = new Stream(c.vid, info, 0, 720, () => miss(c, i));
      if (i === at && open) play(c);
    }).catch(() => miss(c, i));
  }
  // A video that can't play is quietly taken out of the stack.
  function miss(c, i) { if (cards.get(i) !== c) return; c.dead = true; if (i === at && open) { toast("That one wouldn't play, so here's the next"); go(at + 1); } }
  const play = c => { c.vid.muted = !sound; c.vid.play().catch(() => { }); };
  function drop(i) { const c = cards.get(i); if (!c) return; cards.delete(i); c.stream?.close(); c.el.remove(); }

  function around() {
    for (const i of [...cards.keys()]) if (i < at - 1 || i > at + 2) drop(i);
    for (let i = Math.max(0, at - 1); i <= Math.min(list.length - 1, at + 2); i++) if (!cards.has(i)) { const c = card(i); cards.set(i, c); pose(c, i - s.x.y); root.querySelector('.stack').append(c.el); }
    // The one you're on first, then the next two, so a flick lands on something ready.
    const c = cards.get(at); c && load(c, at); setTimeout(() => { for (const i of [at + 1, at + 2]) { const n = cards.get(i); if (n) load(n, i); } }, c?.info ? 60 : 500);
    if (list.length - at < 8 && dry < 3) fill().then(() => { if (open) around(); }).catch(() => { });
  }
  function leave(c) {
    if (!c) return; c.vid.pause(); if (!c.told && c.info) Taste.watched(c.v, c.spent, c.info.duration); c.spent = 0;
    mem.dropped = [c.v.id, ...(mem.dropped || []).filter(x => x !== c.v.id)].slice(0, 600); keep();
  }
  function go(i, speed = 0) {
    i = Math.max(0, Math.min(list.length - 1, i)); if (closest() !== i || at !== i) closeSheet();
    if (i !== at) { leave(cards.get(at)); at = i; around(); const c = cards.get(at); if (c?.stream) { if (c.vid.currentTime > 1) c.vid.currentTime = 0; play(c); } ambient(list[at].id); root.querySelector('.stack').dataset.at = at; tip(); }
    s.go({ y: at }, { feel: .44, bounce: speed ? .06 : 0, speed: { y: speed } });
  }
  const closest = () => Math.round(s.x.y);
  const tip = () => { if (at > 1) { root.querySelector('.tip')?.remove(); mem.dropsKnown = true; } };
  function toggle() { const c = cards.get(at); if (c) c.vid.paused ? play(c) : c.vid.pause(); }

  /* ----- hands ----- */
  function listen(stack) {
    let held = null, moved = false, track, wheel = 0, rest = 0;
    stack.addEventListener('dragstart', e => e.preventDefault());
    stack.addEventListener('pointerdown', e => { if (e.button || e.target.closest('button')) return; held = { y: e.clientY, from: s.x.y, t: performance.now() }; moved = false; track = Tracker(); track.add(e); });
    stack.addEventListener('pointermove', e => {
      if (!held) return; track.add(e); const d = held.y - e.clientY; if (!moved) { if (Math.abs(d) < 7) return; moved = true; stack.setPointerCapture(e.pointerId); }
      let y = held.from + d / high; const end = list.length - 1; if (y < 0) y = rubber(y, .35); if (y > end) y = end + rubber(y - end, .35); s.set({ y });
    });
    const up = e => {
      if (!held) return; const h0 = held; held = null; if (!moved) { if (e.type === 'pointerup' && !e.target.closest('a')) toggle(); return; } eatClick();
      const v = -track.speed(e).y / high, aim = s.x.y + v * .16; go(Math.max(Math.round(h0.from) - 1, Math.min(Math.round(h0.from) + 1, Math.round(aim))), v);
    };
    stack.addEventListener('pointerup', up); stack.addEventListener('pointercancel', up);
    root.addEventListener('wheel', e => {
      e.preventDefault(); const n = performance.now(); if (n < rest) return; wheel = n - (wheel.t || 0) > 200 ? { t: n, d: e.deltaY } : { t: n, d: wheel.d + e.deltaY };
      if (Math.abs(wheel.d) > 40) { rest = n + 420; go(at + Math.sign(wheel.d)); wheel = 0; }
    }, { passive: false });
  }
  const measure = () => { const st = root?.querySelector('.stack'); if (!st) return; high = st.offsetHeight + 26; s.set({ y: at }); };
  addEventListener('resize', () => { if (open) measure(); });
  addEventListener('keydown', e => {
    if (!open || e.target.matches?.('input') || !$('#sheet').hidden || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase();
    const f = { arrowdown: () => go(at + 1), arrowup: () => go(at - 1), pagedown: () => go(at + 1), pageup: () => go(at - 1), ' ': toggle, k: toggle, l: () => cards.get(at)?.like.click(), m: mute }[k];
    if (!f || (k === ' ' && e.target.matches?.('button, a'))) return; e.preventDefault(); e.stopImmediatePropagation(); f();
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden && open) cards.get(at)?.vid.pause(); });
  function mute() { sound = !sound; for (const c of cards.values()) c.vid.muted = !sound; const b = root.querySelector('.hush'); b.replaceChildren(icon(sound ? 'loud' : 'muted')); b.setAttribute('aria-label', sound ? 'Mute' : 'Turn sound on'); }

  async function show(my) {
    stop(); open = true; for (const i of [...cards.keys()]) drop(i);
    root = h('section', { class: 'drops' }, h('div', { class: 'stack' }),
      h('div', { class: 'steps' }, h('button', { 'aria-label': 'Previous', title: 'Previous', onclick: () => go(at - 1) }, icon('up')), h('button', { 'aria-label': 'Next', title: 'Next', onclick: () => go(at + 1) }, icon('down')), h('button', { class: 'hush', 'aria-label': 'Mute', title: 'Sound', onclick: mute }, icon(sound ? 'loud' : 'muted'))),
      !mem.dropsKnown && h('p', { class: 'tip' }, 'Scroll, or press the down arrow, for the next one'));
    page.replaceChildren(root); listen(root.querySelector('.stack')); measure();
    // Start fresh after a while away; otherwise carry on where you were.
    if (list.length && at) { list = list.slice(at); } at = 0; s.set({ y: 0 });
    if (list.length < 3) { root.classList.add('finding'); await fill(); root.classList.remove('finding'); }
    if (my !== turn || !open) return;
    if (!list.length) { open = false; return page.replaceChildren(empty('No short videos right now', 'Watch or search for a few things you like, then come back.', h('a', { class: 'btn main', href: '#/' }, 'Go to Home'))); }
    around(); ambient(list[0].id); measure();
  }
  function hide() { if (!open) return; open = false; leave(cards.get(at)); for (const i of [...cards.keys()]) drop(i); }
  // While you're on Home, find the first few so opening Drops is quick.
  async function ready() { if (open || list.length > 4) return; try { await fill(); for (const v of list.slice(0, 2)) if (!open) await prime(v.id); } catch { } }
  return { show, hide, ready, get open() { return open; } };
})();
