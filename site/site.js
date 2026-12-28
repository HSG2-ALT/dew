{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- the clips: small scenes drawn here, so they belong to nobody else ---------- */
const TAU = Math.PI * 2, rnd = n => { const x = Math.sin(n * 127.1) * 43758.5; return x - Math.floor(x); };
const sky = (g, w, h, ...c) => { const f = g.createLinearGradient(0, 0, 0, h); c.forEach((k, i) => f.addColorStop(i / (c.length - 1), k)); g.fillStyle = f; g.fillRect(0, 0, w, h); };
const land = (g, w, h, base, amp, k, t, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 6) g.lineTo(x, base + Math.sin(x / w * k + t) * amp + Math.sin(x / w * k * 2.3 + t * 1.6) * amp * .4); g.lineTo(w, h); g.fill(); };
const disc = (g, x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const SCENES = {
  tide(g, w, h, t) { sky(g, w, h, '#f7a35c', '#f9c98a', '#f4dcc0'); disc(g, w * .68, h * .42, Math.min(w, h) * .15, '#fff3d6'); ['#4d93a3', '#2f7485', '#1c5568', '#0f3b4b'].forEach((c, i) => land(g, w, h, h * (.56 + i * .1), h * .022, 7 + i * 2, t * (.5 + i * .22) + i, c)); g.fillStyle = '#fff3d655'; for (let i = 0; i < 9; i++) g.fillRect(w * .68 - w * .06 + Math.sin(t + i) * w * .02, h * (.58 + i * .035), w * .12 * (1 - i * .06), h * .006); },
  lanterns(g, w, h, t) { sky(g, w, h, '#0c1c3a', '#3a3564', '#a35d6a'); land(g, w, h, h * .84, h * .05, 5, 1, '#1b1b38'); for (let i = 0; i < 26; i++) { const z = .4 + rnd(i) * .8, y = h - ((t * 16 * z + rnd(i + 9) * h * 1.2) % (h * 1.2)), x = w * rnd(i + 40) + Math.sin(t * .6 + i) * 8, r = Math.min(w, h) * .026 * z; disc(g, x, y, r * 3, '#ffb22418'); disc(g, x, y, r, '#ffcf78'); g.fillStyle = '#e8793b'; g.fillRect(x - r * .5, y + r * .75, r, r * .35); } },
  rain(g, w, h, t) { sky(g, w, h, '#23404a', '#4f7f86', '#a9c4b4'); for (let i = 0; i < 9; i++) disc(g, w * rnd(i + 3), h * (.35 + rnd(i) * .5), Math.min(w, h) * (.06 + rnd(i + 7) * .1), ['#ffb22433', '#e2705a30', '#f4fafa26'][i % 3]); g.strokeStyle = '#eaf6f655'; g.lineWidth = Math.max(1, w / 420); g.beginPath(); for (let i = 0; i < 70; i++) { const y = (t * 340 * (.7 + rnd(i) * .6) + rnd(i + 5) * h * 1.2) % (h * 1.2) - h * .1, x = w * rnd(i + 21); g.moveTo(x, y); g.lineTo(x - 3, y + h * .05); } g.stroke(); for (let i = 0; i < 34; i++) { const x = w * rnd(i + 60), y = (h * rnd(i + 80) + t * 5 * rnd(i)) % h, r = Math.min(w, h) * (.008 + rnd(i + 2) * .018); disc(g, x, y, r, '#eaf6f666'); disc(g, x - r * .3, y - r * .35, r * .3, '#ffffffcc'); } },
  boats(g, w, h, t) { sky(g, w, h, '#9fd0d8', '#6fb1bd', '#3d8796'); for (let i = 0; i < 7; i++) { const x = ((t * (12 + i * 3) + rnd(i) * w * 1.4) % (w * 1.4)) - w * .2, y = h * (.24 + i * .11) + Math.sin(t * 1.3 + i) * h * .012, s = Math.min(w, h) * (.05 + i * .014); g.save(); g.translate(x, y); g.rotate(Math.sin(t + i) * .07); g.fillStyle = ['#fffaf0', '#ffd99a', '#f7b7a3'][i % 3]; g.beginPath(); g.moveTo(-s, 0); g.lineTo(s, 0); g.lineTo(s * .6, s * .5); g.lineTo(-s * .6, s * .5); g.fill(); g.fillStyle = '#ffffffd9'; g.beginPath(); g.moveTo(0, -s); g.lineTo(s * .7, -s * .08); g.lineTo(-s * .5, -s * .08); g.fill(); g.restore(); g.fillStyle = '#ffffff30'; g.fillRect(x - s * 1.6, y + s * .58, s * 3.2, h * .004); } },
  meadow(g, w, h, t) { sky(g, w, h, '#bfe3ea', '#eef3d8'); disc(g, w * .24, h * .24, Math.min(w, h) * .09, '#ffd36e'); land(g, w, h, h * .6, h * .05, 4, .4, '#9cc58a'); land(g, w, h, h * .72, h * .04, 6, 2, '#6fa668'); g.lineWidth = Math.max(1.4, w / 300); for (let i = 0; i < 90; i++) { const x = w * i / 90 + rnd(i) * 6, b = h * (.8 + rnd(i + 3) * .2), l = h * (.1 + rnd(i + 5) * .12), s = Math.sin(t * 1.6 + x / w * 7) * l * .3; g.strokeStyle = i % 3 ? '#3f7a4c' : '#5b9457'; g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x, b - l * .4, x + s, b - l); g.stroke(); if (i % 6 === 0) disc(g, x + s, b - l, Math.min(w, h) * .014, i % 4 ? '#fff' : '#f0795e'); } },
  orbit(g, w, h, t) { sky(g, w, h, '#0a1026', '#1c2148', '#47305e'); for (let i = 0; i < 70; i++) disc(g, w * rnd(i), h * rnd(i + 11), Math.max(.6, w / 500 * (.6 + rnd(i + 3))), `rgba(255,255,255,${.35 + .4 * Math.sin(t * 1.5 + i) ** 2})`); const x = w / 2, y = h * .52, R = Math.min(w, h) * .17; const f = g.createRadialGradient(x - R * .4, y - R * .4, R * .1, x, y, R); f.addColorStop(0, '#ffe3ad'); f.addColorStop(.6, '#ef8f5b'); f.addColorStop(1, '#8b3b5a'); g.fillStyle = f; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill(); g.strokeStyle = '#ffd99a99'; g.lineWidth = R * .07; g.beginPath(); g.ellipse(x, y, R * 1.8, R * .45, -.35, .12, Math.PI - .12); g.stroke(); const a = t * .8; disc(g, x + Math.cos(a) * R * 2.2, y + Math.sin(a) * R * .8, R * .16, '#bfe3ea'); },
};
const CLIPS = [['tide', 'Evening tide', 'Slow Water', 'calm'], ['lanterns', 'A thousand lanterns', 'Night Walks', 'night'], ['rain', 'Rain on the window', 'Slow Water', 'calm'], ['boats', 'Paper boat regatta', 'Small Hands', 'making'], ['meadow', 'Wind over the meadow', 'Out There', 'nature'], ['orbit', 'One small moon', 'Night Walks', 'space']].map(([k, title, who, tag]) => ({ k, title, who, tag }));

const live = new Set(), seenBy = new IntersectionObserver(l => l.forEach(e => { e.target.on = e.isIntersecting; }));
function show(cv, k) { cv.k = k; cv.off = rnd(k.length + live.size) * 20; live.add(cv); seenBy.observe(cv); return cv; }
let still = false;
(function draw(now) {
  for (const c of live) {
    if (!c.isConnected) { live.delete(c); seenBy.unobserve(c); continue; } if (!c.on || !c.clientWidth || (still && c.done)) continue;
    const s = Math.min(1.5, devicePixelRatio), w = Math.round(c.clientWidth * s), h = Math.round(c.clientHeight * s); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    SCENES[c.k](c.getContext('2d'), w, h, still ? 6 : now / 1000 + c.off); c.done = true;
  }
  still = calm.matches; requestAnimationFrame(draw);
})(performance.now());

/* ---------- how it learns ---------- */
const likes = new Map(), TAGS = ['calm', 'night', 'making', 'nature', 'space'], rows = CLIPS.slice(0, 5).concat(CLIPS[5]).filter((c, i, a) => a.indexOf(c) === i).slice(1);
const list = rows.map(c => { const li = el('li'); li.append(show(el('canvas'), c.k), el('div', '', `<b>${c.title}</b><span></span>`)); li.c = c; return li; }); $('.rank').append(...list);
function sort() { [...list].sort((a, b) => (likes.get(b.c.tag) || 0) - (likes.get(a.c.tag) || 0) || list.indexOf(a) - list.indexOf(b)).forEach((li, i) => { li.style.transform = `translateY(${i * 86}px)`; $('span', li).textContent = likes.has(li.c.tag) ? 'Because you like ' + li.c.tag : 'Something new to try'; }); }
$('.likes').append(...TAGS.map(t => { const b = el('button', '', t[0].toUpperCase() + t.slice(1)); b.setAttribute('aria-pressed', 'false'); b.onclick = () => { likes.has(t) ? likes.delete(t) : likes.set(t, 1 + likes.size + performance.now() / 1e6); b.setAttribute('aria-pressed', likes.has(t)); sort(); }; return b; })); sort();

/* ---------- downloads ---------- */
const ua = navigator.userAgent, mine = /Android/.test(ua) ? '' : /Windows/.test(ua) ? 'Windows' : /Linux|X11/.test(ua) ? 'Linux' : '';
const WAYS = [['Windows', 'Windows 10 and 11. Open the file and Dew installs itself.', 'Dew-Setup.exe'], ['Linux', 'One file, for 64-bit Linux with WebKitGTK 4.1. Experimental.', 'Dew.AppImage'], ['GitHub', 'Read the code, report a problem or build it yourself.', '']];
$('.ways').append(...WAYS.map(([n, d, f]) => { const r = el('div', 'way' + (n === mine ? ' yours' : ''), `<b>${n}</b><span>${d}</span>`), a = el('a', 'btn', REPO ? (f ? 'Download' : 'Open GitHub') : 'Coming soon'); if (REPO) a.href = `https://github.com/${REPO}` + (f ? `/releases/latest/download/${f}` : ''); else a.setAttribute('aria-disabled', 'true'); r.append(a); return r; }));
if (mine) $('#best').textContent = 'Download for ' + mine; if (REPO) { $('.repo').href = `https://github.com/${REPO}`; if (mine) $('#best').href = `https://github.com/${REPO}/releases/latest/download/` + WAYS.find(w => w[0] === mine)[2]; }
$('.note').textContent = REPO ? 'Windows may warn about an app it hasn’t seen before, because Dew isn’t signed.' : 'Dew isn’t public yet. The downloads appear here once it is.';
}
