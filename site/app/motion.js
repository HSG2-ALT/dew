// Motion that follows the hand. Every moving thing here is a live spring: it can be grabbed
// or sent somewhere new at any moment and carries on from the speed it already has.
function Springy(start, paint) {
  const x = { ...start }, v = {}, to = { ...start }; let w = 15, z = 1, last = 0, on = false, done = null;
  for (const k in x) v[k] = 0;
  const step = now => {
    let left = Math.min(.05, (now - last) / 1000 || .008), rest = true; last = now;
    for (; left > 0; left -= .004) { const h = Math.min(left, .004); for (const k in x) { v[k] += ((to[k] - x[k]) * w * w - v[k] * 2 * z * w) * h; x[k] += v[k] * h; } }
    for (const k in x) { const near = Math.abs(to[k] - x[k]), big = Math.abs(to[k]) > 3 || Math.abs(x[k]) > 3; if (near > (big ? .15 : .002) || Math.abs(v[k]) > (big ? 4 : .03)) rest = false; }
    if (rest) for (const k in x) { x[k] = to[k]; v[k] = 0; }
    paint(x, v);
    if (rest) { on = false; const f = done; done = null; f?.(); } else requestAnimationFrame(step);
  };
  return {
    x, v, to,
    go(next, { feel = .42, bounce = 0, speed, then } = {}) {
      Object.assign(to, next); Object.assign(v, speed); w = 2 * Math.PI / feel; z = 1 - bounce; done = then || null;
      if (Glass.calm()) return this.set(next, then);
      if (!on) { on = true; last = performance.now(); requestAnimationFrame(step); }
    },
    set(next, then) { for (const k in next) { x[k] = to[k] = next[k]; v[k] = 0; } done = null; paint(x, v); then?.(); },
  };
}
// Past an edge, things resist more the further you pull.
const rubber = (d, room) => Math.sign(d) * (1 - 1 / (Math.abs(d) * .55 / room + 1)) * room;

// Recent pointer speed, in pixels a second.
function Tracker() {
  let p = [];
  return {
    add(e) { p.push([e.timeStamp, e.clientX, e.clientY]); while (p.length > 2 && e.timeStamp - p[0][0] > 90) p.shift(); },
    speed(e) { const a = p[0], b = p.at(-1), t = b[0] - a[0]; return t < 8 || e.timeStamp - b[0] > 60 ? { x: 0, y: 0 } : { x: (b[1] - a[1]) / t * 1000, y: (b[2] - a[2]) / t * 1000 }; },
  };
}
const eatClick = () => { const f = e => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', f, { capture: true, once: true }); setTimeout(() => removeEventListener('click', f, true), 60); };

/* ---------- dock: the highlight lifts into a lens and goes where you drag it ---------- */
const Dock = (() => {
  const dock = document.getElementById('dock'), bead = document.getElementById('bead'), tabs = [...dock.querySelectorAll('a')];
  let known = false, held = null, moved = false, track, drop;
  const s = Springy({ x: 0, lift: 0 }, (x, v) => {
    const run = Math.min(.1, Math.abs(v.x) / 9000), l = Math.max(0, x.lift);
    bead.style.transform = `translateX(${x.x.toFixed(2)}px) scale(${(1 + l * .2 + run).toFixed(4)},${(1 + l * .2 - run * .6).toFixed(4)})`;
    bead.style.setProperty('--lift', Math.min(1, l).toFixed(3)); dock.classList.toggle('lifted', l > .35);
  });
  const now = () => tabs.find(a => a.hasAttribute('aria-current'));
  const closest = x => tabs.reduce((a, b) => Math.abs(b.offsetLeft - x) < Math.abs(a.offsetLeft - x) ? b : a);
  const near = t => tabs.forEach(a => a.classList.toggle('near', a === t));
  function settle(jump) {
    const a = now(); bead.style.opacity = a ? 1 : 0; if (a) bead.style.width = a.offsetWidth + 'px'; if (!a) { known = false; return; }
    if (!known || jump) { known = true; return s.set({ x: a.offsetLeft, lift: 0 }); }
    if (Math.abs(a.offsetLeft - s.x.x) > 2) { s.go({ x: a.offsetLeft, lift: .8 }, { feel: .4, bounce: .12 }); clearTimeout(drop); drop = setTimeout(() => s.go({ lift: 0 }, { feel: .4, bounce: .12 }), 170); }
    else s.go({ x: a.offsetLeft, lift: 0 }, { feel: .36, bounce: .12 });
  }
  addEventListener('load', () => settle(true));
  dock.addEventListener('dragstart', e => e.preventDefault());
  dock.addEventListener('pointerdown', e => {
    const a = e.target.closest('a'); if (!a || e.button || !now()) return;
    held = { x: e.clientX, from: a.offsetLeft, id: e.pointerId }; moved = false; track = Tracker(); track.add(e);
    if (a === now()) { clearTimeout(drop); s.go({ lift: .7 }, { feel: .25 }); }
  });
  dock.addEventListener('pointermove', e => {
    if (!held) return; track.add(e); const d = e.clientX - held.x;
    if (!moved) { if (Math.abs(d) < 5) return; moved = true; dock.setPointerCapture(held.id); clearTimeout(drop); }
    const lo = tabs[0].offsetLeft, hi = tabs.at(-1).offsetLeft; let x = held.from + d;
    if (x < lo) x = lo + rubber(x - lo, 26); if (x > hi) x = hi + rubber(x - hi, 26);
    s.go({ x, lift: 1 }, { feel: .16 }); near(closest(x));
  });
  const end = e => {
    if (!held) return; held = null; near(null);
    if (!moved) return settle();
    eatClick(); const sp = track.speed(e).x, t = closest(s.x.x + sp * .12);
    s.go({ x: t.offsetLeft, lift: 0 }, { feel: .42, bounce: .14, speed: { x: sp } });
    if (t !== now() && e.type === 'pointerup') location.hash = t.getAttribute('href'); else settle();
  };
  dock.addEventListener('pointerup', end); dock.addEventListener('pointercancel', end);
  addEventListener('pointerup', e => { if (held && !dock.contains(e.target)) end(e); });
  return { settle };
})();

/* ---------- mini player: throw it to any corner ---------- */
const Mini = (() => {
  const stage = document.getElementById('stage'); let held = null, moved = false, track;
  const s = Springy({ x: 0, y: 0 }, p => { stage.style.translate = active() ? `${p.x.toFixed(2)}px ${p.y.toFixed(2)}px` : ''; });
  const active = () => document.body.dataset.view !== 'watch' && document.body.classList.contains('playing');
  // Offsets from the resting place in the bottom right.
  const far = () => { const c = getComputedStyle(stage); return { x: -(document.documentElement.clientWidth - 48 - stage.offsetWidth), y: -(innerHeight - parseFloat(c.bottom) - 56 - stage.offsetHeight) }; };
  const spot = () => { const f = far(), c = mem.corner || 'br'; return { x: c[1] === 'l' ? f.x : 0, y: c[0] === 't' ? f.y : 0 }; };
  const place = () => active() ? s.set(spot()) : stage.style.translate = '';
  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.addEventListener('pointerdown', e => {
    if (!active() || e.button) return; held = { x: e.clientX - s.x.x, y: e.clientY - s.x.y, sx: e.clientX, sy: e.clientY }; moved = false; track = Tracker(); track.add(e);
  });
  addEventListener('pointermove', e => {
    if (!held) return; track.add(e);
    if (!moved) { if (Math.hypot(e.clientX - held.sx, e.clientY - held.sy) < 6) return; moved = true; stage.setPointerCapture(e.pointerId); stage.classList.add('held'); }
    const f = far(), soft = (p, lo) => p > 0 ? rubber(p, 70) : p < lo ? lo + rubber(p - lo, 70) : p;
    s.set({ x: soft(e.clientX - held.x, f.x), y: soft(e.clientY - held.y, f.y) });
  });
  const end = e => {
    if (!held) return; held = null; if (!moved) return; stage.classList.remove('held'); eatClick();
    const v = track.speed(e), f = far(), px = s.x.x + v.x * .18, py = s.x.y + v.y * .18; // where the throw would have carried it
    mem.corner = (py < f.y / 2 ? 't' : 'b') + (px < f.x / 2 ? 'l' : 'r'); keep();
    s.go(spot(), { feel: .46, bounce: .13, speed: v });
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  addEventListener('resize', () => { if (!held) place(); });
  return { place };
})();

/* ---------- menus: the glass itself grows out of the button, and goes back into it ---------- */
const Morph = (() => {
  const live = new WeakMap(), px = n => n.toFixed(2) + 'px';
  function paint(el, inner, target) {
    return p => {
      el.style.left = px(p.x); el.style.top = px(p.y); el.style.width = px(Math.max(1, p.w)); el.style.height = px(Math.max(1, p.h)); el.style.borderRadius = px(p.r);
      if (inner) { const k = Math.min(1, Math.max(0, (p.w / target.w - .55) / .4)); inner.style.opacity = k.toFixed(3); inner.style.transform = `scale(${(.9 + .1 * k).toFixed(4)})`; }
    };
  }
  const box = b => ({ x: b.left, y: b.top, w: b.width, h: b.height, r: Math.min(b.width, b.height) / 2 });
  function open(el, inner, target, from) {
    const old = live.get(el), start = old && !from ? { ...old.x } : box(from);
    inner.style.width = px(target.w); inner.style.transformOrigin = '50% ' + (start.y > target.y ? '100%' : '0%');
    el.style.backdropFilter = ''; Glass.forget(el);
    const s = Springy(start, paint(el, inner, target)); live.set(el, s); s.set(start);
    if (old && !from) inner.style.opacity = 1;
    s.go(target, { feel: .4, bounce: .1, then: () => { if (live.get(el) === s && !el.hidden) Glass.fit(el); } });
  }
  // The menu is already closed as far as the app is concerned; an empty pane plays the return.
  function close(el, anchor) {
    const b = el.getBoundingClientRect(), a = anchor?.isConnected && anchor.getBoundingClientRect(); live.delete(el);
    if (!b.width || !a?.width || Glass.calm()) return;
    const g = document.createElement('div'); g.className = 'sheet glass going'; g.style.colorScheme = el.style.colorScheme; el.parentNode.append(g);
    const s = Springy({ ...box(b), r: 28 }, paint(g)); s.set({ ...box(b), r: 28 });
    s.go(box(a), { feel: .3, then: () => g.remove() }); g.animate([{ opacity: 1 }, { opacity: .9, offset: .4 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
    setTimeout(() => g.remove(), 700);
  }
  return { open, close };
})();
