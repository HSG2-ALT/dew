/* ---------- comments ---------- */
const Comments = (() => {
  let my = 0;
  const say = t => { // links and times become clickable, everything else stays plain text
    const p = h('p'); let last = 0;
    for (const m of t.matchAll(/https?:\/\/[^\s<>"]+|(?<![\d:])(?:\d{1,2}:)?\d{1,2}:\d\d(?![\d:])/g)) { p.append(t.slice(last, m.index), m[0].startsWith('http') ? h('a', { href: m[0], target: '_blank', rel: 'noreferrer' }, m[0]) : h('a', { href: location.hash, onclick: e => { e.preventDefault(); video.currentTime = secs(m[0]); scrollTo({ top: 0, behavior: 'smooth' }); } }, m[0])); last = m.index + m[0].length; }
    p.append(t.slice(last)); return p;
  };
  function fill(box, r) {
    const l = r.comments.map(x => one(x, true)); box.append(...l); arrive(l, { y: 8, step: 20 }); if (!r.more) return;
    const m = h('button', { class: 'more', onclick: async () => { m.disabled = true; try { const n = await api('tube/comments', { continuation: r.more }); m.remove(); fill(box, n); } catch (e) { m.disabled = false; toast(e.message); } } }, 'More replies'); box.append(m);
  }
  function one(c, reply) {
    const text = say(c.text), body = h('div', {}, h('div', { class: 'said' }, c.channelId ? h('a', { href: '#/channel/' + c.channelId, class: c.creator ? 'maker' : '' }, c.author) : h('b', {}, c.author), h('span', {}, c.when)), text);
    if (c.text.length > 320 || c.text.split('\n').length > 5) { text.classList.add('cut'); const b = h('button', { class: 'more', onclick: () => { b.textContent = text.classList.toggle('cut') ? 'Read more' : 'Show less'; } }, 'Read more'); body.append(b); }
    const foot = h('div', { class: 'foot' }, c.likes && h('span', {}, icon('heart'), c.likes)); body.append(foot);
    if (!reply && c.more) {
      const box = h('div', { class: 'replies' }), b = h('button', { class: 'more', onclick: async () => {
        if (box.childElementCount) { box.hidden = !box.hidden; b.textContent = box.hidden ? label : 'Hide replies'; return; }
        b.disabled = true; b.textContent = 'Getting replies'; try { const r = await api('tube/comments', { continuation: c.more }); fill(box, r); b.textContent = 'Hide replies'; } catch { b.textContent = "Couldn't get the replies. Try again"; } b.disabled = false;
      } }), label = c.replies ? `${c.replies} ${c.replies === '1' ? 'reply' : 'replies'}` : 'Replies'; b.textContent = label; foot.append(b); body.append(box);
    }
    return h('article', { class: 'comment' + (reply ? ' reply' : '') }, h('img', { src: c.avatar, alt: '', loading: 'lazy' }), body);
  }
  // Fetched only when you scroll down to them, so opening a video stays quick.
  function show(id, after) {
    const turn = ++my, list = h('div', { class: 'talk' }), head = h('div', { class: 'talkhead' }, h('h2', {}, 'Comments')), root = h('section', { class: 'comments', 'aria-label': 'Comments' }, head, list); let more = null, busy = false, first = true;
    after.append(root); const mark = h('div', { class: 'mark' }); root.append(mark);
    const draw = r => { const l = r.comments.map(c => one(c)); list.append(...l); if (first) arrive(l.slice(0, 6), { y: 12 }); more = r.more; first = false; if (!more) { eye.disconnect(); mark.remove(); } };
    const get = async body => {
      if (busy) return; busy = true; mark.textContent = first ? 'Getting comments' : '';
      try {
        const r = await api('tube/comments', body); if (turn !== my) return;
        if (first) {
          if (r.count) head.querySelector('h2').textContent = r.count + ' comments'; if (!r.comments.length) { eye.disconnect(); mark.textContent = r.off ? 'Comments are turned off for this video.' : 'No comments yet.'; return; }
          if (r.sorts?.length > 1 && !head.querySelector('.seg')) head.append(h('div', { class: 'seg', role: 'group', 'aria-label': 'Order' }, r.sorts.map((s, i) => h('button', { 'aria-pressed': String(i === 0), onclick: e => { for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', b === e.currentTarget); list.replaceChildren(); first = true; more = s.token; root.append(mark); eye.observe(mark); get({ continuation: s.token }); } }, s.name))));
        }
        mark.textContent = ''; draw(r);
      } catch (e) { if (turn === my) { eye.disconnect(); mark.replaceChildren(h('span', {}, e.message + ' '), h('button', { class: 'more', onclick: () => { mark.textContent = ''; eye.observe(mark); } }, 'Try again')); } } finally { busy = false; }
      if (turn === my && more && mark.isConnected) { eye.unobserve(mark); eye.observe(mark); }
    };
    const eye = new IntersectionObserver(([x]) => { if (!x.isIntersecting) return; if (turn !== my || !root.isConnected) return eye.disconnect(); if (first) get({ videoId: id }); else if (more) get({ continuation: more }); }, { rootMargin: '500px' }); eye.observe(mark);
  }
  return { show, stop: () => { my++; } };
})();

/* ---------- signing in to YouTube, with a code ---------- */
const Account = (() => {
  let polling = 0;
  const NS = 'http://www.w3.org/2000/svg';
  function qr(q) { const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', `-3 -3 ${q.size + 6} ${q.size + 6}`); s.setAttribute('class', 'qr'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'QR code for the sign-in page'); s.setAttribute('shape-rendering', 'crispEdges'); p.setAttribute('d', q.path); s.append(p); return s; }
  const link = (u, t) => h('a', { href: u, target: '_blank', rel: 'noreferrer' }, t);
  const stop = () => { polling++; };

  async function page(my) {
    const s = await api('google/status'); if (my !== turn) return; const box = h('div', { class: 'account' }); page_.replaceChildren(box);
    s.in ? signedIn(box) : s.ready ? code(box) : setup(box);
  }
  const page_ = $('#page');

  function setup(box) {
    const id = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Ends with .apps.googleusercontent.com' }), secret = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Starts with GOCSPX-' }), bad = h('p', { class: 'bad', role: 'alert' });
    box.replaceChildren(h('h1', {}, 'Sign in to YouTube'), h('p', { class: 'lead' }, 'Google asks every app to be registered once before people can sign in with a code. It is free, takes about five minutes, and you only do it one time.'),
      h('ol', { class: 'steps-list' }, h('li', {}, 'Open ', link('https://console.cloud.google.com/projectcreate', 'Google Cloud'), ' and make a project called Dew.'), h('li', {}, 'Turn on the ', link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3'), '.'), h('li', {}, 'Fill in the ', link('https://console.cloud.google.com/auth/overview', 'consent screen'), ', choose External, and add your own email under Test users.'), h('li', {}, 'Under ', link('https://console.cloud.google.com/auth/clients', 'Clients'), ', create one of the type "TVs and Limited Input devices".'), h('li', {}, 'Copy the two values it gives you into the boxes below.')),
      h('form', { class: 'keysform', onsubmit: async e => { e.preventDefault(); bad.textContent = ''; try { await api('google/setup', { id: id.value, secret: secret.value }); secret.value = ''; code(box); } catch (x) { bad.textContent = x.message; } } }, h('label', {}, 'Client ID', id), h('label', {}, 'Client secret', secret), bad, h('button', { class: 'btn main' }, 'Continue')),
      h('p', { class: 'small' }, 'They stay on this computer. Dew only asks to look at your account, never to change anything.'));
  }
  async function code(box) {
    stop(); const my = polling; box.replaceChildren(h('h1', {}, 'Sign in to YouTube'), h('p', { class: 'lead' }, 'Getting your code'));
    let c; try { c = await api('google/begin', {}); } catch (e) { box.replaceChildren(h('h1', {}, "Couldn't start the sign-in"), h('p', { class: 'lead' }, e.message), h('div', { class: 'chips' }, h('button', { class: 'btn main', onclick: () => code(box) }, 'Try again'), h('button', { class: 'btn', onclick: () => setup(box) }, 'Change the app ID'))); return; }
    if (my !== polling || !box.isConnected) return; const state = h('p', { class: 'state', role: 'status' }, h('i'), 'Waiting for you to approve'), ends = Date.now() + c.left * 1000;
    box.replaceChildren(h('h1', {}, 'Sign in to YouTube'), h('div', { class: 'join' }, h('div', { class: 'qrbox' }, qr(c.qr)), h('div', {}, h('ol', { class: 'steps-list' }, h('li', {}, 'Scan the square with your phone, or open ', link(c.url, c.url.replace(/^https?:\/\/(www\.)?/, '')), '.'), h('li', {}, 'Type this code:')), h('div', { class: 'code', 'aria-label': 'Code ' + c.code.split('').join(' ') }, c.code), h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(c.code).then(() => toast('Code copied'), () => toast("Couldn't copy it")) }, 'Copy code'), state)), h('p', { class: 'small' }, 'You approve on Google\'s own page. Dew never sees your password, and it can only look, not change anything.'));
    let every = Math.max(5, c.every);
    while (my === polling && box.isConnected) {
      await new Promise(r => setTimeout(r, every * 1000)); if (my !== polling || !box.isConnected) return;
      if (Date.now() > ends) break;
      try { const r = await api('google/poll', {}); if (r.state === 'in') { toast('Signed in'); return signedIn(box, true); } if (r.state === 'slower') every += 5; if (r.state === 'refused') { state.textContent = 'You said no on Google\'s page.'; state.after(h('button', { class: 'btn main', onclick: () => code(box) }, 'New code')); return; } if (r.state === 'expired' || r.state === 'none') break; } catch (e) { state.textContent = e.message; every += 5; }
    }
    if (my === polling && box.isConnected) code(box); // the old code ran out, so show a fresh one
  }
  async function signedIn(box, fresh) {
    stop(); const note = h('p', { class: 'lead' }, 'Getting your channels'), got = h('div');
    box.replaceChildren(h('h1', {}, "You're signed in"), note, h('div', { class: 'chips' }, h('button', { class: 'btn main', onclick: () => sync(note) }, 'Get my channels again'), h('button', { class: 'btn', onclick: async () => { await api('google/out', {}); mem.follows = mem.follows.filter(f => !f.yt); keep(); toast('Signed out'); route(); } }, 'Sign out')), h('h2', { class: 'liked' }, 'Videos you liked'), got);
    if (fresh || !mem.synced) sync(note); else note.textContent = said();
    try { const l = await api('google/liked', {}); got.className = 'grid'; l.length ? pour(got, l.map(v => tile({ ...v, live: false }))) : got.append(h('p', { class: 'small' }, 'Nothing here yet.')); if (!mem.synced2) { mem.synced2 = 1; for (const v of l.slice(0, 30)) Taste.learn(v, .6); } } catch (e) { got.append(h('p', { class: 'small' }, e.message)); }
  }
  const said = () => { const n = mem.follows.filter(f => f.yt).length; return n ? `${n} channels you're subscribed to are in Following.` : 'No subscriptions found on this account.'; };
  async function sync(note) {
    try { note.textContent = 'Getting your channels'; const l = await api('google/subs', {}), mine = mem.follows.filter(f => !f.yt); mem.follows = [...mine, ...l.filter(c => !mine.some(m => m.id === c.id)).map(c => ({ ...c, yt: true }))]; mem.synced = Date.now(); keep(); note.textContent = said(); }
    catch (e) { note.textContent = e.message; }
  }
  return { page, stop };
})();
