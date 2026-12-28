const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const page = $('#page'), video = $('#video'), stage = $('#stage');

/* ---------- small helpers ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
function icon(n) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 256 256'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[n]); s.append(p);
  if (n === 'rewind' || n === 'skip') { const t = document.createElementNS(NS, 'text'); t.setAttribute('x', 128); t.setAttribute('y', 156); t.textContent = '10'; s.append(t); }
  return s;
}
// Things settle into place on one spring, nearest first.
function arrive(els, { x = 0, y = 20, step = 26, max = 14 } = {}) {
  if (Glass.calm()) return;
  els.slice(0, max).forEach((e, i) => e.animate([{ opacity: 0, transform: 'translate(' + x + 'px,' + y + 'px) scale(.965)' }, { opacity: 1, offset: .35 }, { opacity: 1, transform: 'none' }], { duration: Glass.smooth.ms, easing: Glass.smooth.ease, delay: i * step, fill: 'backwards' }));
}
const pour = (grid, tiles) => { grid.replaceChildren(...tiles); arrive(tiles); };
const face = (el, ic, label) => { el.replaceChildren(icon(ic)); el.title = label; el.setAttribute('aria-label', label); };
const clock = s => { s = Math.max(0, Math.floor(s || 0)); const p = n => String(n).padStart(2, '0'), H = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (H ? H + ':' + p(m) : m) + ':' + p(s % 60); };
const secs = t => t ? t.split(':').reduce((a, b) => a * 60 + +b, 0) : 0;
const size = b => b > 1e9 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB';
const count = n => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const thumb = (id, big) => `https://i.ytimg.com/vi/${id}/${big ? 'hq720' : 'mqdefault'}.jpg`;

let toastWait;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toastWait); toastWait = setTimeout(() => e.classList.remove('show'), 3200); }

const shell = m => window.ipc?.postMessage(m);
async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}

/* ---------- what Dew remembers, on this PC only ---------- */
const mem = Object.assign({ history: [], follows: [], saved: [], topics: [], feed: [], volume: 1, quality: 0, speed: 1, subs: false, glass: 'clear', theme: 'auto' }, JSON.parse(localStorage.dew || '{}'));
let keepWait;
const keepNow = () => { clearTimeout(keepWait); keepWait = 0; localStorage.dew = JSON.stringify(mem); };
const keep = () => { keepWait = keepWait || setTimeout(keepNow, 400); };
addEventListener('pagehide', keepNow);
for (const v of [...mem.history, ...mem.feed]) if (typeof v.views === 'number') v.views = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v.views) + ' views';
const seen = id => mem.history.find(x => x.id === id);
const slim = v => ({ id: v.id, title: v.title, channel: v.channel, channelId: v.channelId, len: v.len, views: v.views, age: v.age });
function toggleSaved(v) {
  const i = mem.saved.findIndex(x => x.id === v.id); Taste.learn(v, i < 0 ? 2 : -2);
  if (i < 0) mem.saved.unshift(slim(v)); else mem.saved.splice(i, 1);
  keep(); toast(i < 0 ? 'Saved' : 'Removed from Saved'); return i < 0;
}
function toggleFollow(c) {
  const i = mem.follows.findIndex(x => x.id === c.id);
  if (i < 0) mem.follows.push(c); else mem.follows.splice(i, 1); Taste.learn({ title: '', channel: c.name, channelId: c.id }, i < 0 ? 3 : -3);
  keep(); return i < 0;
}
const follows = id => mem.follows.some(x => x.id === id);

/* ---------- reading YouTube's lists ---------- */
const text = t => t?.simpleText ?? t?.content ?? t?.runs?.map(r => r.text).join('') ?? '';
const cached = new Map();
async function tube(ep, body) {
  const k = ep + JSON.stringify(body), c = cached.get(k);
  if (c && Date.now() - c.at < 6e5) return c.p;
  const p = api('tube/' + ep, body);
  cached.set(k, { at: Date.now(), p }); p.catch(() => cached.delete(k));
  if (cached.size > 60) cached.delete(cached.keys().next().value);
  return p;
}

/* ---------- getting a video ready before the click ---------- */
const ready = new Map();
function resolve(id) {
  if (!ready.has(id)) {
    const p = api('resolve/' + id); ready.set(id, p);
    p.catch(() => ready.delete(id)); setTimeout(() => ready.delete(id), 3 * 36e5);
  }
  return ready.get(id);
}
// Finding a video's streams takes YouTube a few seconds, so Dew starts before you click.
const prime = id => resolve(id).then(i => fetchEarly(i, mem.quality)).catch(() => { });
let queue = [], priming = false, hoverWait, hovering = false;
async function primeSoon(ids) {
  queue = ids; if (priming) return; priming = true;
  await new Promise(r => setTimeout(r, 500));
  while (queue.length) { const id = queue.shift(); if (!ready.has(id)) await prime(id); }
  priming = false;
}
document.addEventListener('pointerover', e => {
  const id = e.target.closest?.('[data-id]')?.dataset.id;
  clearTimeout(hoverWait);
  if (id && !ready.has(id)) hoverWait = setTimeout(() => { if (hovering) return; hovering = true; queue = []; prime(id).finally(() => { hovering = false; }); }, 160);
});
document.addEventListener('pointerdown', e => { const id = e.button === 0 && e.target.closest?.('a[data-id]')?.dataset.id; if (id) resolve(id).catch(() => { }); });

/* ---------- tiles ---------- */
function focusIn(img) { if (img.complete && img.naturalWidth) img.classList.add('in'); else img.addEventListener('load', () => img.classList.add('in')); return img; }
function tile(v, big) {
  const past = seen(v.id), total = secs(v.len), part = past && total ? Math.min(1, past.pos / total) : 0;
  const saved = mem.saved.some(x => x.id === v.id);
  const img = h('img', { src: thumb(v.id, big), alt: '', loading: big ? 'eager' : 'lazy', decoding: 'async' });
  focusIn(img);
  if (big) img.addEventListener('error', () => { img.src = thumb(v.id); }, { once: true });
  const save = h('button', { class: saved ? 'on' : '', title: 'Save', 'aria-label': 'Save', onclick: () => save.classList.toggle('on', toggleSaved(v)) }, icon('save'));
  return h('article', { class: 'tile' },
    h('a', { class: 'pic', href: '#/watch/' + v.id, 'data-id': v.id, tabindex: -1, 'aria-hidden': 'true' }, img,
      (v.len || v.live) && h('span', { class: 'len' }, v.len || 'Live'), part > .02 && h('span', { class: 'seen', style: `width:${part * 100}%` })),
    h('div', {}, h('a', { class: 'name', href: '#/watch/' + v.id, 'data-id': v.id, title: v.title }, v.title),
      h('div', { class: 'by' }, v.channel && (v.channelId ? h('a', { href: '#/channel/' + v.channelId }, v.channel) : h('span', {}, v.channel)), v.views && h('span', {}, v.views), v.age && h('span', {}, v.age))),
    h('div', { class: 'acts' }, !v.live && h('button', { title: 'Download', 'aria-label': 'Download', onclick: e => downloadSheet(v.id, e.currentTarget) }, icon('get')), save));
}
const ghosts = n => Array.from({ length: n }, () => h('div', { class: 'tile ghost' }, h('span', { class: 'pic' }), h('div', {}, h('i'), h('i'))));
const empty = (title, line, ...kids) => h('div', { class: 'empty' }, h('h1', {}, title), h('p', {}, line), ...kids);
const trouble = (e, again) => empty("Couldn't load this", e.message, h('button', { class: 'btn main', onclick: again }, 'Try again'));

let watcher;
function endless(grid, more, load) {
  watcher?.disconnect(); if (!more) return;
  const mark = h('div'); grid.after(mark); const have = new Set([...grid.querySelectorAll('[data-id]')].map(a => a.dataset.id));
  let busy = false;
  watcher = new IntersectionObserver(async ([x]) => {
    if (!x.isIntersecting || busy || !more) return; busy = true;
    try {
      const r = await load(more); more = r.more;
      grid.append(...r.vids.filter(v => !have.has(v.id) && have.add(v.id)).map(v => tile(v)));
    } catch { more = null; }
    busy = false; watcher.unobserve(mark); if (more) watcher.observe(mark); else mark.remove();
  }, { rootMargin: '1200px' });
  watcher.observe(mark);
}

/* ---------- pages ---------- */
let turn = 0; // pages that finish loading after you've moved on are dropped
const TOPICS = ['Music', 'Science', 'Gaming', 'Cooking', 'Film', 'Travel', 'Technology', 'Sports', 'Nature', 'History', 'Comedy', 'Design', 'Space', 'Cars', 'Fitness', 'Animation'];

function weave(lists) {
  const out = [], got = new Set();
  for (let i = 0; lists.some(l => i < l.length); i++) for (const l of lists) if (l[i] && !got.has(l[i].id)) { got.add(l[i].id); out.push(l[i]); }
  return out;
}

let kept = null;
async function home(my) {
  if (kept && kept.at === mem.feedAt && Date.now() - mem.feedAt < 18e5) { ambient(mem.feed[0]?.id); return page.replaceChildren(kept.grid); }
  if (!mem.history.length && !mem.topics.length) return welcome();
  const grid = h('div', { class: 'grid home' }), whole = h('div', {}, hello(), grid), draw = l => { ambient(l[0]?.id); pour(grid, l.map((v, i) => tile(v, i === 0))); primeSoon(l.slice(0, 2).map(v => v.id)); if (l === mem.feed) kept = { grid: whole, at: mem.feedAt }; };
  mem.feed.length ? draw(mem.feed) : grid.append(...ghosts(12));
  page.replaceChildren(whole);
  if (mem.feed.length && Date.now() - mem.feedAt < 18e5) return;
  const recent = mem.history.slice(0, 4), jobs = recent.map(v => tube('next', { videoId: v.id })), loved = Taste.words(3);
  if (loved.length > 1) jobs.push(tube('search', { query: loved[0].name + ' ' + loved[1].name })); for (const c of Taste.chans(2)) jobs.push(uploads(c.key).then(r => ({ vids: owned(r.vids.slice(0, 5), c) })));
  if (jobs.length < 4) jobs.push(...[...mem.topics].sort(() => Math.random() - .5).slice(0, 4 - jobs.length).map(t => tube('search', { query: t + ' videos' })));
  const got = await Promise.allSettled(jobs), ok = got.filter(r => r.status === 'fulfilled').map(r => r.value.vids);
  if (!ok.length) { if (my === turn && !mem.feed.length) throw got[0].reason; return; }
  const feed = Taste.order(weave(ok).filter(v => !v.live && !seen(v.id)).slice(0, 80)).slice(0, 48).map(slim);
  const half = mem.history.find(x => x.pos > 30 && x.pos < secs(x.len) * .92);
  if (half) feed.unshift(slim(half));
  const shown = mem.feed.length; mem.feed = feed; mem.feedAt = Date.now(); keep();
  if (my === turn && (!shown || scrollY < 50)) draw(mem.feed);
}
function hello() {
  const n = new Date().getHours(), hi = n < 5 ? 'Still up?' : n < 12 ? 'Good morning' : n < 18 ? 'Good afternoon' : 'Good evening';
  const picks = [...Taste.chans(3).map(c => [c.name, '#/channel/' + c.key]), ...Taste.words(5).map(w => [w.name[0].toUpperCase() + w.name.slice(1), '#/search/' + encodeURIComponent(w.name)]), ...mem.topics.map(t => [t, '#/search/' + encodeURIComponent(t)])];
  const got = new Set(), chips = picks.filter(([n]) => n && !got.has(n.toLowerCase()) && got.add(n.toLowerCase())).slice(0, 8);
  return h('div', { class: 'hello' }, h('h1', {}, hi), h('div', { class: 'chips' }, h('a', { class: 'btn main', href: '#/drops' }, icon('drops'), 'Short videos'), chips.map(([n, to]) => h('a', { class: 'btn', href: to }, n))));
}
function welcome() {
  const go = h('button', { class: 'btn main', disabled: true, onclick: () => { keep(); route(); } }, 'Show me videos');
  page.replaceChildren(empty('What do you like watching?', 'Pick a few to get started. Dew then learns from what you watch, and only on this device.',
    h('div', { class: 'picks' }, TOPICS.map(t => h('button', { class: 'btn', 'aria-pressed': 'false', onclick: e => {
      const i = mem.topics.indexOf(t); i < 0 ? mem.topics.push(t) : mem.topics.splice(i, 1);
      e.currentTarget.setAttribute('aria-pressed', i < 0); go.disabled = !mem.topics.length;
    } }, t))), go));
  mem.topics = [];
}

async function search(my, q) {
  $('#q').value = q;
  const grid = h('div', { class: 'grid' }, ghosts(12)); page.replaceChildren(h('div', { class: 'head' }, h('h1', {}, q)), grid);
  const r = await tube('search', { query: q }); if (my !== turn) return;
  if (!r.vids.length && !r.chans.length) return page.replaceChildren(empty('No videos found', 'Try fewer words, or check the spelling.'));
  ambient(r.vids[0]?.id);
  const c = r.chans[0];
  if (c) grid.before(h('a', { class: 'head', href: '#/channel/' + c.id }, h('img', { src: c.avatar, alt: '' }), h('div', {}, h('h2', {}, c.name), h('p', {}, c.note))));
  pour(grid, r.vids.map(v => tile(v))); primeSoon(r.vids.filter(v => !v.live).slice(0, 3).map(v => v.id));
  endless(grid, r.more, t => tube('search', { continuation: t }));
}

const uploads = id => tube('browse', { browseId: id, params: 'EgZ2aWRlb3PyBgQKAjoA' });
const owned = (vids, c) => vids.map(v => ({ ...v, channel: c.name, channelId: c.id }));
async function channel(my, id) {
  const grid = h('div', { class: 'grid' }, ghosts(12)); page.replaceChildren(grid);
  const r = await uploads(id); if (my !== turn) return;
  const c = { id, name: r.name || r.vids[0]?.channel || 'Channel', avatar: r.avatar || '' };
  const b = h('button', { class: 'btn push' + (follows(id) ? '' : ' main'), onclick: () => { const on = toggleFollow(c); b.textContent = on ? 'Following' : 'Follow'; b.classList.toggle('main', !on); } }, follows(id) ? 'Following' : 'Follow');
  ambient(r.vids[0]?.id);
  grid.before(h('div', { class: 'head' }, c.avatar && h('img', { src: c.avatar, alt: '' }), h('h1', {}, c.name), b));
  pour(grid, owned(r.vids, c).map(v => tile(v))); primeSoon(r.vids.slice(0, 2).map(v => v.id));
  if (!r.vids.length) grid.replaceWith(empty('No videos yet', "This channel hasn't posted any regular videos."));
  else endless(grid, r.more, async t => { const n = await tube('browse', { continuation: t }); return { more: n.more, vids: owned(n.vids, c) }; });
}

const UNIT = { s: 1, m: 60, h: 3600, d: 86400, w: 604800, mo: 2592000, y: 31536000 };
const age = t => { const m = (t || '').match(/(\d+)\s*(mo|[smhdwy])/i); return m ? m[1] * UNIT[m[2].toLowerCase()] : 1e12; };
async function following(my) {
  if (!mem.follows.length) return page.replaceChildren(empty('Follow a channel', 'New videos from the channels you follow show up here. Open any channel and choose Follow, or bring your subscriptions from YouTube.', h('a', { class: 'btn main', href: '#/signin' }, 'Sign in to YouTube')));
  const grid = h('div', { class: 'grid' }, ghosts(12)); page.replaceChildren(h('div', { class: 'head' }, h('h1', {}, 'Following')), grid);
  // A few at a time, so a long list of subscriptions doesn't flood the connection.
  const line = mem.follows.slice(0, 150), got = []; await Promise.all(Array.from({ length: 8 }, async () => { while (line.length && my === turn) { const c = line.shift(); try { got.push({ status: 'fulfilled', value: owned((await uploads(c.id)).vids.slice(0, 12), c) }); } catch (reason) { got.push({ status: 'rejected', reason }); } } })); if (my !== turn) return;
  const ok = got.filter(r => r.status === 'fulfilled').flatMap(r => r.value); if (!ok.length) throw got[0].reason || new Error('No videos came back. Try again.');
  ok.sort((a, b) => age(a.age) - age(b.age)); ambient(ok[0].id);
  pour(grid, ok.slice(0, 90).map(v => tile(v)));
}

async function library(my, tab) {
  const names = { downloads: 'Downloads', saved: 'Saved', history: 'History', look: 'Settings' };
  const head = h('div', { class: 'head' }, h('div', { class: 'tabs' }, Object.entries(names).map(([k, n]) => h('a', { href: '#/library/' + k, 'aria-current': k === tab && 'page' }, n))));
  const body = h('div', { id: 'list' }); page.replaceChildren(head, body);
  if (tab === 'downloads') {
    head.append(h('button', { class: 'btn push', onclick: () => api('download/reveal', {}) }, icon('folder'), 'Open folder'));
    body.className = 'rows'; await poll(); return;
  }
  if (tab === 'look') return looks(body);
  const list = tab === 'saved' ? mem.saved : mem.history;
  if (!list.length) return body.append(tab === 'saved' ? empty('Nothing saved', 'Point at any video and choose the bookmark to keep it here.') : empty('No history yet', 'Videos you watch are listed here, on this device only.'));
  if (tab === 'history') head.append(h('button', { class: 'btn push', onclick: () => { mem.history = []; mem.feed = []; keepNow(); toast('History cleared'); route(); } }, 'Clear history'));
  body.className = 'grid'; body.append(...list.map(v => tile(v)));
}

function looks(body) {
  const group = (title, key, opts) => {
    const box = h('div', { class: 'choice' }, opts.map(([v, name, note, cls]) => h('button', { 'aria-pressed': String(mem[key] === v), onclick: e => {
      mem[key] = v; keep(); dress(); for (const b of box.children) b.setAttribute('aria-pressed', b === e.currentTarget);
    } }, h('span', { class: 'demo ' + cls }, h('i')), h('b', {}, name), h('small', {}, note))));
    return h('section', { class: 'set' }, h('h2', {}, title), box);
  };
  body.append(group('Glass', 'glass', [['clear', 'Clear', 'Bends what is behind it', ''], ['frosted', 'Frosted', 'Easier to read over pictures', 'mist']]),
    group('Theme', 'theme', [['auto', 'Match system', 'Follows your PC', 'both'], ['light', 'Light', 'Always light', 'day'], ['dark', 'Dark', 'Always dark', 'night']]));
  body.append(h('section', { class: 'set' }, h('h2', {}, 'Subtitles'), Captions.demo(), h('div', { class: 'tuner' }, Captions.controls(route))),
    h('section', { class: 'set' }, h('h2', {}, 'YouTube account'), h('p', { class: 'lead' }, 'Bring in the channels you subscribe to, by scanning a code with your phone.'), h('a', { class: 'btn', href: '#/signin' }, 'YouTube sign-in')));
  const ws = Taste.words(12), cs = Taste.chans(6);
  body.append(h('section', { class: 'set' }, h('h2', {}, 'What Dew thinks you like'), h('p', { class: 'lead' }, ws.length ? 'Worked out from what you finish, like and skip. It stays on this device.' : 'Nothing yet. Watch a few videos and your favourites show up here.'),
    ws.length > 0 && h('div', { class: 'chips likes' }, [...cs, ...ws].map(x => h('span', { class: 'like', style: `--w:${Math.min(1, x.w / 8).toFixed(2)}` }, x.name))),
    ws.length > 0 && h('button', { class: 'btn', onclick: () => { Taste.forget(); mem.feedAt = 0; kept = null; toast('Dew starts learning again from scratch'); route(); } }, 'Start over')));
  body.append(h('section', { class: 'set' }, h('h2', {}, 'Keyboard shortcuts'), h('dl', { class: 'keys' }, [['Space', 'Play or pause'], ['Left and right arrows', 'Back or forward 5 seconds'], ['Up and down arrows', 'Volume, or the next short video'], ['F', 'Full screen'], ['M', 'Mute'], ['C', 'Subtitles on or off'], ['/', 'Search']].flatMap(([k, d]) => [h('dt', {}, k), h('dd', {}, d)]))));
}
function dress() { document.documentElement.style.colorScheme = mem.theme === 'auto' ? '' : mem.theme; Glass.look(mem.glass === 'frosted'); tones(); }

/* ---------- downloads ---------- */
let jobs = [], pollWait, names = '';
async function poll() {
  clearTimeout(pollWait);
  const old = jobs; try { jobs = await api('downloads'); } catch { return; }
  for (const j of jobs) { const was = old.find(o => o.key === j.key); if (was && was.state !== j.state) { if (j.state === 'done') toast('Downloaded ' + j.title); if (j.state === 'failed') toast('Download failed: ' + j.error); } }
  drawJobs();
  const live = jobs.filter(j => !['done', 'failed'].includes(j.state)), sum = k => live.reduce((a, j) => a + (j[k] || 0), 0);
  $('#ring').classList.toggle('on', live.length > 0); if (live.length) $('#ring').style.setProperty('--done', sum('total') ? sum('done') / sum('total') : 0);
  if (jobs.some(j => !['done', 'failed'].includes(j.state))) pollWait = setTimeout(poll, 500);
}
const STATE = { waiting: () => 'Getting ready', finishing: () => 'Finishing', downloading: j => j.total ? `${size(j.done)} of ${size(j.total)}` : 'Starting', failed: j => j.error };
function drawJobs() {
  const list = $('#list.rows'); if (!list) return;
  if (!jobs.length) { names = ''; return list.replaceChildren(empty('No downloads yet', 'Open a video and choose Download. It will play from here, even offline.')); }
  const now = jobs.map(j => j.key + j.state + j.missing).join();
  if (names !== now || !list.children.length) {
    names = now;
    list.replaceChildren(...jobs.map(j => {
      const done = j.state === 'done', href = done && !j.missing ? '#/file/' + j.key : '#/watch/' + j.id;
      return h('div', { class: 'row', 'data-key': j.key },
        h('a', { class: 'pic', href, tabindex: -1, 'aria-hidden': 'true' }, focusIn(h('img', { src: done ? '/thumb/' + j.key : thumb(j.id), alt: '' })), j.duration > 0 && h('span', { class: 'len' }, clock(j.duration))),
        h('div', {}, h('a', { class: 'name', href }, j.title), h('div', { class: 'by' }, h('span', {}, j.channel), h('span', {}, j.label), h('span', { class: 'how' + (j.state === 'failed' || j.missing ? ' bad' : '') }, done ? (j.missing ? 'File was moved or deleted' : size(j.size)) : '')),
          !done && j.state !== 'failed' && h('div', { class: 'meter' }, h('i'))),
        h('div', { class: 'tools' }, done && !j.missing && h('button', { class: 'icon', title: 'Show in folder', 'aria-label': 'Show in folder', onclick: () => api('download/reveal', { key: j.key }) }, icon('folder')),
          done || j.state === 'failed' ? h('button', { class: 'icon', title: done && !j.missing ? 'Move to Recycle Bin' : 'Remove from list', 'aria-label': 'Remove', onclick: async () => { if (now_playing.key === j.key) stop(); try { await api('download/remove', { key: j.key }); if (done && !j.missing) toast('Moved to Recycle Bin'); } catch (e) { toast(e.message); } poll(); } }, icon('trash'))
            : h('button', { class: 'icon', title: 'Cancel', 'aria-label': 'Cancel download', onclick: async () => { await api('download/cancel', { key: j.key }); poll(); } }, icon('close'))));
    }));
  }
  for (const j of jobs) if (STATE[j.state]) {
    const r = list.querySelector(`[data-key="${j.key}"]`); r.querySelector('.how').textContent = STATE[j.state](j);
    const m = r.querySelector('.meter i'); if (m) m.style.transform = `scaleX(${j.total ? j.done / j.total : 0})`;
  }
}

function openSheet(anchor, ...kids) {
  const s = $('#sheet'), again = !s.hidden && s.anchor === anchor, inner = h('div', { class: 'scroll' }, ...kids);
  if (!s.hidden && !again) Morph.close(s, s.anchor);
  s.style.width = s.style.height = ''; s.replaceChildren(inner); s.hidden = false; s.anchor = anchor;
  document.body.append(s);
  const a = anchor.getBoundingClientRect(), w = s.offsetWidth, t = s.offsetHeight;
  const to = { x: Math.max(12, Math.min(innerWidth - w - 12, a.right - w)), y: a.top - t - 10 > 50 ? a.top - t - 10 : Math.max(12, Math.min(innerHeight - t - 12, a.bottom + 10)), w, h: t, r: 28 };
  // Subtitle settings open beside the picture, so you can see what you change.
  if (inner.querySelector('.tuner')) { const q = stage.getBoundingClientRect(); to.x = Math.min(innerWidth - w - 12, q.right + 12); to.y = Math.max(12, Math.min(innerHeight - t - 12, q.top)); $('#caps').style.setProperty('--shove', Math.max(0, q.right - to.x) + 'px'); }
  s.style.colorScheme = stage.contains(anchor) ? 'dark' : '';
  Morph.open(s, inner, to, again ? null : a);
  s.querySelector('button')?.focus({ focusVisible: false, preventScroll: true });
}
const closeSheet = () => { const s = $('#sheet'); if (s.hidden) return; Morph.close(s, s.anchor); s.hidden = true; };
document.addEventListener('pointerdown', e => { const s = $('#sheet'); if (!s.hidden && !s.contains(e.target) && !s.anchor.contains(e.target)) closeSheet(); if (!e.target.closest('#find, #hints')) $('#hints').hidden = true; });

async function downloadSheet(id, anchor) {
  if (!$('#sheet').hidden && $('#sheet').anchor === anchor) return closeSheet();
  openSheet(anchor, h('h3', {}, 'Download'), h('p', {}, 'Checking which qualities are available'));
  let info; try { info = await resolve(id); } catch (e) { return openSheet(anchor, h('h3', {}, "Can't download this"), h('p', {}, e.message)); }
  if ($('#sheet').hidden || $('#sheet').anchor !== anchor) return;
  if (info.live) return openSheet(anchor, h('h3', {}, "Can't download this yet"), h('p', {}, 'Live videos can be downloaded once the stream has ended.'));
  const audio = info.formats.filter(f => !f.video).sort((a, b) => b.lang - a.lang || b.abr - a.abr)[0];
  if (!audio) return openSheet(anchor, h('h3', {}, "Can't download this"), h('p', {}, 'No sound track was found for this video.'));
  const start = async (label, v) => {
    closeSheet();
    Taste.learn(info, 2); try { await api('download/start', { id, title: info.title, channel: info.channel || '', duration: info.duration || 0, label, video: v?.itag || '', audio: audio.itag }); toast('Downloading ' + info.title); poll(); } catch (e) { toast(e.message); }
  };
  openSheet(anchor, h('h3', {}, 'Download'), ...levels(info.formats).map(l => h('button', { onclick: () => start(l.name, l.fmt) }, h('span', {}, l.name), h('span', {}, l.fmt.size ? size(l.fmt.size + audio.size) : ''))),
    h('button', { onclick: () => start('Audio', null) }, h('span', {}, 'Audio only'), h('span', {}, audio.size ? size(audio.size) : '')));
}

/* ---------- watching ---------- */
let now_playing = {}, stream, opening = '';
function ambient(id) {
  const box = $('#ambient'); if (!id || box.dataset.id === id) return; box.dataset.id = id;
  setTimeout(() => { if (box.dataset.id === id) glow(box, id); }, 460); // once the opening move has landed
}
function glow(box, id) {
  for (const o of box.children) { o.classList.add('out'); setTimeout(() => o.remove(), 1200); }
  box.append(h('i', { style: `background-image:url(${thumb(id)})` }));
}
function stop() {
  learned(); remember(); stream?.close(); stream = null; now_playing = {}; video.removeAttribute('src'); video.load();
  Captions.stop(); Comments.stop();
  document.body.classList.remove('playing'); stage.className = '';
  if (document.pictureInPictureElement) document.exitPictureInPicture();
  document.title = 'Dew';
}
// Tells Taste how much of the video was really watched, once, when you leave it.
let spent = 0, lastT = 0;
video.addEventListener('timeupdate', () => { const d = video.currentTime - lastT; if (d > 0 && d < 2.5) spent += d; lastT = video.currentTime; });
function learned() { if (now_playing.info && spent > 0) Taste.watched(now_playing.info, spent, video.duration || now_playing.info.duration); spent = 0; }
function remember() {
  const n = now_playing; if (!n.id || !n.info || !video.duration || !isFinite(video.duration)) return;
  mem.history = mem.history.filter(x => x.id !== n.id);
  mem.history.unshift({ ...slim(n.info), views: typeof n.info.views === 'number' ? count(n.info.views) + ' views' : n.info.views, len: clock(video.duration), pos: video.ended ? 0 : video.currentTime, at: Date.now() });
  mem.history.length = Math.min(mem.history.length, 400); keep();
}
function begin(id, key) {
  const small = opening; opening = ''; stop(); now_playing = { id, key }; document.body.classList.add('playing'); stage.className = 'busy';
  const p = $('#poster'), big = key ? '/thumb/' + key : thumb(id, true); p.src = small || big; ambient(id);
  // Start from the picture already on screen, then sharpen it once the large one is ready.
  if (small && !key) { const i = new Image(); i.src = big; setTimeout(() => i.decode().then(() => { if (now_playing.id === id && i.naturalWidth > 200) p.src = big; }).catch(() => { }), 460); }
}
$('#poster').addEventListener('error', e => { const s = thumb(now_playing.id); if (now_playing.id && e.target.src !== s) e.target.src = s; });
function broke(e) {
  stage.classList.remove('busy'); stage.classList.add('failed');
  const { id, key } = now_playing;
  $('#note').replaceChildren(h('div', {}, e.message), h('div', { class: 'line' }, h('button', { class: 'btn', onclick: () => { ready.delete(id); now_playing = {}; route(); } }, 'Try again'), !key && h('button', { class: 'btn', onclick: () => api('web/' + id, {}) }, 'Open on YouTube')));
}

async function watch(my, id) {
  if (now_playing.id === id && !now_playing.key) return;
  begin(id); $('#about').replaceChildren(); $('#next').replaceChildren(...ghosts(8));
  const settled = new Promise(r => setTimeout(r, 420));
  tube('next', { videoId: id }).then(async r => {
    await settled;
    if (now_playing.id !== id) return;
    now_playing.next = r.vids.filter(v => v.id !== id); const up = now_playing.next.map(v => tile(v)); $('#next').replaceChildren(...up); arrive(up, { x: 26, y: 0, max: 8 }); setTimeout(() => { if (now_playing.id === id) primeSoon(now_playing.next.filter(v => !v.live).slice(0, 2).map(v => v.id)); }, 4000);
  }).catch(() => $('#next').replaceChildren());
  let info; try { info = await resolve(id); } catch (e) { if (now_playing.id === id) broke(e); return; }
  if (now_playing.id !== id) return;
  now_playing.info = info; about(info); arrive([...$('#about').children], { y: 16, step: 45 }); document.title = info.title + ' - Dew';
  const pos = seen(id)?.pos || 0;
  if (info.live) video.src = info.live; else stream = new Stream(video, info, pos, mem.quality, broke);
  Captions.start(info); video.playbackRate = mem.speed; video.play().catch(() => { });
}
async function playFile(my, key) {
  if (now_playing.key === key) return;
  if (!jobs.length) await poll(); const j = jobs.find(x => x.key === key); if (my !== turn) return;
  if (!j) return location.replace('#/library/downloads');
  begin(j.id, key); now_playing.info = { id: j.id, title: j.title, channel: j.channel };
  document.title = j.title + ' - Dew';
  $('#about').replaceChildren(h('h1', {}, j.title), h('div', { class: 'line' }, h('div', { class: 'chan' }, h('p', {}, j.channel), h('p', {}, 'Playing from your downloads')), h('button', { class: 'btn', onclick: () => api('download/reveal', { key }) }, icon('folder'), 'Show in folder')));
  $('#next').replaceChildren(...jobs.filter(x => x.state === 'done' && !x.missing && x.key !== key).map(x => h('article', { class: 'tile' }, h('a', { class: 'pic', href: '#/file/' + x.key }, focusIn(h('img', { src: '/thumb/' + x.key, alt: '' }))), h('div', {}, h('a', { class: 'name', href: '#/file/' + x.key }, x.title), h('div', { class: 'by' }, x.channel)))));
  video.src = '/media/' + key; const pos = seen(j.id)?.pos || 0;
  if (pos) video.currentTime = pos; video.playbackRate = mem.speed; video.play().catch(() => { });
}

function about(i) {
  const c = { id: i.channelId, name: i.channel, avatar: '' };
  const saved = () => mem.saved.some(x => x.id === i.id);
  const mine = { id: i.id, title: i.title, channel: i.channel, channelId: i.channelId, len: clock(i.duration), views: i.views ? count(i.views) + ' views' : '' };
  const f = h('button', { class: 'btn', onclick: () => { f.textContent = toggleFollow(c) ? 'Following' : 'Follow'; } }, follows(c.id) ? 'Following' : 'Follow');
  const lab = h('span', {}, saved() ? 'Saved' : 'Save'), s = h('button', { class: 'btn', onclick: () => { lab.textContent = toggleSaved(mine) ? 'Saved' : 'Save'; } }, icon('save'), lab);
  const d = h('button', { class: 'btn main', onclick: () => downloadSheet(i.id, d) }, icon('get'), 'Download');
  const desc = h('p'); let last = 0; const src = i.description || '';
  for (const m of src.matchAll(/https?:\/\/[^\s<>"]+|(?<![\d:])(?:\d{1,2}:)?\d{1,2}:\d\d(?![\d:])/g)) {
    desc.append(src.slice(last, m.index), m[0].startsWith('http') ? h('a', { href: m[0], target: '_blank', rel: 'noreferrer' }, m[0]) : h('a', { href: location.hash, onclick: e => { e.preventDefault(); video.currentTime = secs(m[0]); scrollTo({ top: 0, behavior: 'smooth' }); } }, m[0]));
    last = m.index + m[0].length;
  }
  desc.append(src.slice(last));
  const when = i.date && new Date(`${i.date.slice(0, 4)}-${i.date.slice(4, 6)}-${i.date.slice(6)}T12:00`).toLocaleDateString('en', { dateStyle: 'medium' });
  const box = h('div', { class: 'desc' }, h('div', { class: 'facts' }, i.views != null && h('span', {}, count(i.views) + (i.live ? ' watching' : ' views')), when && h('span', {}, when)), desc);
  if (src.length > 160 || src.split('\n').length > 3) { const b = h('button', { onclick: () => { b.textContent = box.classList.toggle('open') ? 'Show less' : 'Show more'; } }, 'Show more'); box.append(b); } else box.classList.add('open');
  $('#about').replaceChildren(h('h1', {}, i.title), h('div', { class: 'line' }, h('div', { class: 'chan' }, h('a', { href: '#/channel/' + c.id }, i.channel || ''), i.subscribers && h('p', {}, count(i.subscribers) + ' subscribers')), f, s, !i.live && d), box); Comments.show(i.id, $('#about'));
}

/* ---------- controls ---------- */
const DO = {
  play: () => video.paused ? video.play().catch(() => { }) : video.pause(),
  rewind: b => { lean(b, -1); jump(-10); }, skip: b => { lean(b, 1); jump(10); },
  mute: () => { video.muted = !video.muted; },
  subs: b => Captions.open(b),

  tune: b => {
    if (!$('#sheet').hidden && $('#sheet').anchor === b) return closeSheet();
    const q = (label, on, go) => h('button', { 'aria-pressed': on, onclick: () => { closeSheet(); go(); } }, h('span', {}, label), h('span', {}, on ? 'On' : ''));
    const set = (l, auto) => { mem.quality = auto ? 0 : l.p; keep(); stage.classList.add('busy'); stream.use(l, auto).catch(e => toast(e.message)).finally(() => { if (video.readyState > 2) stage.classList.remove('busy'); }); };
    openSheet(b, h('h3', {}, 'Speed'), h('div', { class: 'pair' }, [.75, 1, 1.25, 1.5, 2].map(r => h('button', { 'aria-pressed': video.playbackRate === r, onclick: () => { video.playbackRate = mem.speed = r; keep(); closeSheet(); } }, r + 'x'))),
      ...(stream ? [h('h3', {}, 'Quality'), q(stream.auto ? `Automatic (${stream.level.name})` : 'Automatic', stream.auto, () => set(stream.choose(0), true)), ...stream.levels.map(l => q(l.name, !stream.auto && l === stream.level, () => set(l)))] : []));
  },
  pip: () => document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture().catch(() => toast('Start the video first')),
  full: () => setFull(!isFull()),
  open: () => { location.hash = now_playing.key ? '#/file/' + now_playing.key : '#/watch/' + now_playing.id; }, stop,
};
stage.addEventListener('click', e => {
  const b = e.target.closest('[data-do]'); if (b) return DO[b.dataset.do](b);
  if (e.target === video) DO.play();
});
video.addEventListener('dblclick', () => DO.full());
let idle;
const awake = () => {
  stage.classList.add('show'); clearTimeout(idle);
  idle = setTimeout(() => { if (!video.paused && !dragging && $('#sheet').hidden && !stage.querySelector('#controls:hover')) stage.classList.remove('show'); }, 2400);
};
const lean = (b, way) => { if (b && !Glass.calm()) b.querySelector('path').animate([{ rotate: '0deg' }, { rotate: way * 40 + 'deg', offset: .2, easing: 'ease-out' }, { rotate: '0deg' }], { duration: Glass.snap.ms, easing: Glass.snap.ease }); };
const jump = s => { if (len()) { video.currentTime = Math.min(len() - .1, Math.max(0, video.currentTime + s)); drawTime(); } };
stage.addEventListener('pointermove', awake); stage.addEventListener('pointerleave', () => { if (!video.paused && $('#sheet').hidden) stage.classList.remove('show'); });

const faces = () => { for (const b of $$('[data-do=play]')) { if (!b.firstChild) { b.classList.add('pp'); b.append(icon('pause'), icon('play')); } b.classList.toggle('on', !video.paused); b.title = video.paused ? 'Play' : 'Pause'; b.setAttribute('aria-label', b.title); } };
for (const e of ['play', 'pause', 'ended']) video.addEventListener(e, () => { faces(); awake(); remember(); stage.classList.toggle('idle', video.paused); });
video.addEventListener('playing', () => { stage.classList.add('started'); stage.classList.remove('busy'); });
video.addEventListener('waiting', () => stage.classList.add('busy'));
video.addEventListener('canplay', () => stage.classList.remove('busy'));
video.addEventListener('error', () => { if (video.getAttribute('src') && now_playing.id) broke(new Error(now_playing.key ? "This file can't be played. It may have been moved or deleted." : now_playing.info?.live ? "This live stream can't be played here." : 'The video stopped unexpectedly.')); });
video.addEventListener('ended', () => { const n = now_playing.next?.find(v => !v.live); if (n && !now_playing.key && document.body.dataset.view === 'watch') location.hash = '#/watch/' + n.id; });
const drawVol = () => {
  const v = video.muted ? 0 : video.volume, b = $('[data-do=mute]'); $('#vol').value = v; $('#vol').style.setProperty('--v', v);
  const n = v === 0 ? 'muted' : v < .5 ? 'quiet' : 'loud'; if (b.dataset.icon !== n) { b.dataset.icon = n; b.replaceChildren(icon(n)); } b.title = v ? 'Mute' : 'Unmute'; b.setAttribute('aria-label', b.title);
};
video.addEventListener('volumechange', () => { mem.volume = video.volume; keep(); drawVol(); });
$('#vol').addEventListener('input', e => { video.muted = false; video.volume = +e.target.value; });
video.volume = mem.volume;

const scrub = $('#scrub'), pos = $('.pos'), buf = $('.buf'), tip = $('#scrub output');
const knob = $('#knob'), place = x => { pos.style.transform = `scaleX(${x})`; knob.style.left = x * 100 + '%'; };
let dragging = false, tock = 0;
const len = () => isFinite(video.duration) ? video.duration : 0;
function drawTime() {
  if (!stage.classList.contains('show')) return;
  const d = len(), t = video.currentTime; let e = 0;
  for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= t + .3) e = video.buffered.end(i);
  if (!dragging) place(d ? t / d : 0);
  buf.style.transform = `scaleX(${d ? Math.min(1, e / d) : 0})`;
  $('#t0').textContent = clock(t); $('#t1').textContent = d ? '-' + clock(d - t) : now_playing.info?.live ? 'Live' : '';
  scrub.setAttribute('aria-valuemax', Math.floor(d)); scrub.setAttribute('aria-valuenow', Math.floor(t)); scrub.setAttribute('aria-valuetext', clock(t));
}
video.addEventListener('timeupdate', () => { drawTime(); if (++tock % 20 === 0) remember(); });
for (const e of ['progress', 'durationchange', 'seeking']) video.addEventListener(e, drawTime);
stage.addEventListener('pointerenter', () => { awake(); drawTime(); });
const at = e => { const r = scrub.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
scrub.addEventListener('pointermove', e => {
  const x = at(e), t = x * len(), ch = now_playing.info?.chapters?.findLast(c => c.start_time <= t);
  tip.textContent = clock(t) + (ch ? '  ' + ch.title : ''); tip.style.left = x * 100 + '%'; if (dragging) place(x);
});
scrub.addEventListener('pointerdown', e => { dragging = true; scrub.classList.add('drag'); scrub.setPointerCapture(e.pointerId); place(at(e)); });
scrub.addEventListener('pointerup', e => { if (dragging && len()) video.currentTime = at(e) * len(); dragging = false; scrub.classList.remove('drag'); });
scrub.addEventListener('pointercancel', () => { dragging = false; scrub.classList.remove('drag'); });

addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (isFull() && $('#sheet').hidden) return setFull(false); closeSheet(); $('#hints').hidden = true; if (document.activeElement === $('#q')) $('#q').blur(); return; }
  if (e.ctrlKey && e.key === 'l' || e.key === '/' && !e.target.matches?.('input')) { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
  if (e.altKey && e.key === 'ArrowLeft') return history.back();
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.matches?.('#q') || !now_playing.id || !$('#sheet').hidden) return;
  if (e.target.matches?.('button, a') && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.target.matches?.('#vol') && e.key.startsWith('Arrow')) return;
  const go = jump, k = e.key.toLowerCase();
  const act = { ' ': DO.play, k: DO.play, f: DO.full, m: DO.mute, c: () => Captions.toggle(), i: DO.pip, j: () => go(-10), l: () => go(10), arrowleft: () => go(-5), arrowright: () => go(5),
    arrowup: () => { video.volume = Math.min(1, video.volume + .05); }, arrowdown: () => { video.volume = Math.max(0, video.volume - .05); } }[k];
  if (!act || (document.body.dataset.view !== 'watch' && k !== 'k' && k !== 'm')) return;
  if (k === 'c' && $('[data-do=subs]').disabled) return;
  e.preventDefault(); act(); awake(); drawTime();
});
// Dew fills the screen itself: Windows grows the window while the player glides to meet it.
// A maximized window has to be let go first, or Windows leaves a strip uncovered.
const isMax = () => outerWidth >= screen.availWidth - 1 && outerHeight >= screen.availHeight - 1;
let wasMax = false;
const isFull = () => document.body.classList.contains('full');
function setFull(on) {
  if (on === isFull() || (on && document.body.dataset.view !== 'watch')) return;
  closeSheet(); const a = stage.getBoundingClientRect(); document.body.classList.toggle('full', on); if (on) { wasMax = isMax(); if (wasMax) shell('max'); shell('full'); } else { shell('window'); if (wasMax) shell('max'); }
  face($('[data-do=full]'), on ? 'unfull' : 'full', on ? 'Exit full screen' : 'Full screen'); awake();
  const b = stage.getBoundingClientRect(); if (Glass.calm() || !b.width) return;
  stage.animate([{ transformOrigin: '0 0', transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px) scale(' + a.width / b.width + ',' + a.height / b.height + ')' }, { transformOrigin: '0 0', transform: 'none' }], { duration: Glass.smooth.ms, easing: Glass.smooth.ease });
}
/* ---------- search box ---------- */
const linkId = t => t.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/)?.[1];
function goSearch(t) {
  t = t.trim(); if (!t) return; $('#hints').hidden = true; $('#q').blur();
  const id = linkId(t); if (id) { $('#q').value = ''; location.hash = '#/watch/' + id; } else location.hash = '#/search/' + encodeURIComponent(t);
}
let hintWait, pick = -1;
$('#find').addEventListener('submit', e => { e.preventDefault(); goSearch(pick >= 0 && !$('#hints').hidden ? $('#hints').children[pick].textContent : $('#q').value); });
$('#q').addEventListener('input', () => {
  clearTimeout(hintWait); pick = -1; const t = $('#q').value.trim(), box = $('#hints');
  if (!t || linkId(t)) { box.hidden = true; return; }
  hintWait = setTimeout(async () => {
    try {
      const l = (await api('suggest?q=' + encodeURIComponent(t)))[1].slice(0, 7);
      if ($('#q').value.trim() !== t || document.activeElement !== $('#q')) return;
      box.replaceChildren(...l.map(s => h('button', { tabindex: -1, onclick: () => { $('#q').value = s; goSearch(s); } }, h('span', {}, s)))); box.hidden = !l.length; Glass.fit(box);
    } catch { box.hidden = true; }
  }, 110);
});
$('#q').addEventListener('keydown', e => {
  const l = [...$('#hints').children]; if ($('#hints').hidden || !/^Arrow(Up|Down)$/.test(e.key)) return;
  e.preventDefault(); pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + l.length + 1) % (l.length + 1); if (pick === l.length) pick = -1;
  l.forEach((b, i) => b.classList.toggle('at', i === pick));
});

/* ---------- the dock ---------- */
// Light glass over dark pictures is hard to read, so the dock takes its tone from what's under it.
const lum = new Map();
function brightness(id) {
  if (!lum.has(id)) lum.set(id, new Promise(ok => {
    const i = new Image(); i.crossOrigin = 'anonymous'; i.onerror = () => ok(null);
    i.onload = () => { const c = document.createElement('canvas'); c.width = 8; c.height = 5; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 8, 5); const d = g.getImageData(0, 0, 8, 5).data; let s = 0; for (let k = 0; k < d.length; k += 4) s += d[k] * .2126 + d[k + 1] * .7152 + d[k + 2] * .0722; ok(s / 40 / 255); };
    i.src = `https://i.ytimg.com/vi/${id}/default.jpg`;
  }));
  return lum.get(id);
}
const isDark = () => mem.theme === 'dark' || mem.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches;
let toneTurn = 0;
async function tones() {
  const my = ++toneTurn, dock = $('#dock'), b = dock.getBoundingClientRect(), base = isDark() ? .1 : .88;
  const at = [.1, .3, .5, .7, .9].map(f => document.elementsFromPoint(b.left + b.width * f, b.top + b.height / 2).find(e => e.closest('.pic, #stage'))?.closest('.pic, #stage'));
  const got = await Promise.all(at.map(e => e ? brightness(e.dataset.id || now_playing.id) : base)); if (my !== toneTurn) return;
  const v = got.reduce((s, x) => s + (x ?? base), 0) / got.length, now = dock.style.colorScheme === 'dark' ? 'dark' : dock.style.colorScheme === 'light' ? 'light' : isDark() ? 'dark' : 'light';
  dock.style.colorScheme = v < (now === 'dark' ? .58 : .34) ? 'dark' : 'light';
  dock.style.setProperty('--shade', at.some(Boolean) ? .5 : .28);
}
// Only once things settle, so the dock never flickers while you scroll.
let toneWait; const settle = () => { clearTimeout(toneWait); toneWait = setTimeout(tones, 260); };
addEventListener('scroll', () => { document.body.classList.toggle('scrolled', scrollY > 8); settle(); }, { passive: true });
addEventListener('resize', () => { Dock.settle(true); settle(); });
new MutationObserver(settle).observe(page, { childList: true, subtree: true });
/* ---------- getting around ---------- */
const PLACE = { home: 0, drops: 1, following: 2, library: 3, search: 4, channel: 5, signin: 3.5 }, TABS = ['downloads', 'saved', 'history', 'look'];
let placed = 0;
const spots = new Map(); let here = '', hero = null, back = false;
if (window.navigation) navigation.addEventListener('navigate', e => { back = e.navigationType === 'traverse'; });
// Linux's web engine doesn't say which way you're going, so remember the way you came.
else { const trail = [location.hash]; addEventListener('hashchange', () => { back = trail.at(-2) === location.hash; if (back) trail.pop(); else trail.push(location.hash); }, true); }
document.addEventListener('click', e => { const a = e.target.closest('a[data-id], a[href^="#/file/"]'); hero = a && (a.classList.contains('pic') ? a : a.closest('.tile, .row')?.querySelector('.pic')); }, true);
// The player glides from wherever it was, or from the thumbnail you chose, to its new place.
function route() {
  const next = /^#\/(watch|file)\//.test(location.hash), was = document.body.dataset.view === 'watch', playing = !!now_playing.id;
  const from = playing ? (was !== next ? stage : null) : next && hero?.isConnected ? hero : null; hero = null;
  const a = from?.getBoundingClientRect(), full = isFull(); opening = from && from !== stage ? from.querySelector('img')?.currentSrc || '' : '';
  enter(); Mini.place();
  if (!a?.width || full || Glass.calm()) return;
  const b = stage.getBoundingClientRect(); if (!b.width) return;
  stage.getAnimations().forEach(x => x.id === 'glide' && x.cancel());
  stage.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width},${a.height / b.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: Glass.smooth.ms, easing: Glass.smooth.ease, id: 'glide' });
}
async function enter() {
  const returning = back; if (here) spots.set(here, scrollY); here = location.hash || '#/';
  const [, name, ...rest] = here.split('/'), arg = decodeURIComponent(rest.join('/')), my = ++turn;
  watcher?.disconnect(); closeSheet();
  const view = name === 'watch' || name === 'file' ? 'watch' : name || 'home'; if (view !== 'drops') Drops.hide();
  if (view !== 'watch') setFull(false);
  document.body.dataset.view = view; document.body.classList.toggle('deep', view !== 'home');
  $$('#dock a').forEach(a => a.dataset.tab === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  Dock.settle(); if (view !== 'search') $('#q').value = '';
  scrollTo(0, 0);
  // Pages come in from the side you're heading toward, and leave you going back the other way.
  const spot = (PLACE[view] ?? 6) + (view === 'library' ? TABS.indexOf(arg) / 10 : 0), way = returning ? -1 : Math.sign(spot - placed) || 1; placed = spot;
  if (view !== 'watch' && !Glass.calm()) page.animate([{ opacity: 0, transform: 'translateX(' + way * 44 + 'px)' }, { opacity: 1, offset: .4 }, { opacity: 1, transform: 'none' }], { duration: Glass.smooth.ms, easing: Glass.smooth.ease });
  try {
    await ({ home, search, channel, following, library, watch, signin: Account.page, file: playFile, drops: Drops.show }[name || 'home'] || home)(my, arg);
    if (my === turn && returning) { scrollTo(0, spots.get(here) || 0); }
  } catch (e) { if (my === turn) page.replaceChildren(trouble(e, route)); }
}
addEventListener('hashchange', route);

// Window strip: Windows itself does the moving, so snapping works as usual.
$('.drag').addEventListener('pointerdown', e => { if (e.button === 0) window.ipc?.postMessage('drag'); });
$('.drag').addEventListener('dblclick', () => window.ipc?.postMessage('max'));
document.addEventListener('contextmenu', e => { if (!e.target.closest('input')) e.preventDefault(); });
document.addEventListener('click', e => { const a = e.target.closest('a[target=_blank]'); if (a) { e.preventDefault(); api('open/link', { url: a.href }); } });
face($('#back'), 'back', 'Back'); $('#back').onclick = () => history.length > 1 ? history.back() : location.hash = '#/';
for (const [k, n, d] of [['home', 'Home', 'Videos picked for you'], ['drops', 'Drops', 'Short videos'], ['following', 'Following', 'New from channels you follow'], ['library', 'Library', 'Downloads, saved and settings']]) { const a = $(`[data-tab=${k}]`); face(a, k, n); a.title = d; a.append(h('small', {}, n)); }
$('#find').prepend(icon('search'));
for (const b of $$('[data-win]')) { b.append(icon(b.dataset.win)); b.onclick = () => api('window/' + b.dataset.win, {}); }
face($('[data-do=subs]'), 'subs', 'Subtitles'); face($('[data-do=tune]'), 'tune', 'Quality and speed'); face($('[data-do=pip]'), 'pip', 'Picture in picture'); face($('[data-do=full]'), 'full', 'Full screen'); face($('[data-do=open]'), 'open', 'Back to video'); face($('[data-do=stop]'), 'close', 'Close player'); face($('[data-do=rewind]'), 'rewind', 'Back 10 seconds'); face($('[data-do=skip]'), 'skip', 'Forward 10 seconds');
$('[data-tab=library]').append(h('span', { id: 'ring' }));
addEventListener('DOMContentLoaded', () => { dress(); faces(); drawVol(); poll(); route(); setTimeout(() => Drops.ready(), 9000); });
// Lay the player out once, unseen, while nothing else is happening, so the first video opens smoothly.
window.requestIdleCallback ||= f => setTimeout(f, 60);
setTimeout(() => requestIdleCallback(() => { if (document.body.dataset.view === 'watch' || now_playing.id) return; document.body.classList.add('warm'); setTimeout(() => document.body.classList.remove('warm'), 1300); }), 1200);
