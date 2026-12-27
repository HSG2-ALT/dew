// What you like, worked out on this device from what you actually do. Finishing or replaying
// a video counts for it, leaving early counts against, and everything fades over a few weeks,
// so Dew follows you when your interests move on.
const Taste = (() => {
  const FADE = 18 * 864e5; // half as strong after 18 days
  const COMMON = new Set(('about after again also because been before being best better come could days does doing done down each even ever every first from full gets give goes going good have here into just know last like little look made make making many more most much must need never next only other over people really right same should show some still such take than that their them then there these they thing things this those through time today under until very video videos want watch well were what when where which while will with work would year years your youre official short shorts viral trending subscribe episode part feat trailer clip clips reels fypシ foryou').split(' '));
  const now = () => Date.now(), t = () => mem.taste ||= { words: {}, chans: {}, n: 0 };
  const strength = e => e ? e.w * 2 ** ((e.at - now()) / FADE) : 0;

  function words(title) {
    const tags = [...(title || '').toLowerCase().matchAll(/#([\p{L}\p{N}_]{3,30})/gu)].map(m => m[1]);
    const plain = (title || '').toLowerCase().replace(/#\S+/g, ' ').match(/[\p{L}][\p{L}\p{N}'’]{3,}/gu) || [];
    const out = new Map();
    for (const w of plain) { const k = w.replace(/['’]s?$/, ''); if (k.length > 3 && !COMMON.has(k)) out.set(k, 1); }
    for (const w of tags) if (!COMMON.has(w)) out.set(w, 1.4);
    return [...out].slice(0, 14);
  }
  function bump(box, key, by, extra) {
    const e = box[key]; box[key] = { ...e, ...extra, w: Math.max(-6, Math.min(24, strength(e) + by)), at: now() };
  }
  function trim(box, max) {
    const all = Object.entries(box); if (all.length <= max * 1.3) return;
    for (const [k] of all.sort((a, b) => Math.abs(strength(b[1])) - Math.abs(strength(a[1]))).slice(max)) delete box[k];
  }
  function learn(v, by) {
    if (!v || !by) return; const m = t(), ws = words(v.title);
    for (const [w, k] of ws) bump(m.words, w, by * k / Math.sqrt(ws.length));
    if (v.channelId) bump(m.chans, v.channelId, by * .8, { name: v.channel || m.chans[v.channelId]?.name || '' });
    if (by > 0) m.n++;
    trim(m.words, 260); trim(m.chans, 120); keep();
  }
  // Turns how a video was watched into a number: leaving at once is a no, a replay is a strong yes.
  function watched(v, seconds, total) {
    if (!total || seconds < .6) return; const f = seconds / total, short = total < 200;
    learn(v, short ? (f < .18 ? -.9 : f < .5 ? 0 : f < 1.1 ? 1 : Math.min(2.6, 1 + f * .5)) : (seconds < 15 ? -.25 : Math.min(2.2, .4 + f * 1.6)));
  }
  function score(v) {
    const m = t(), ws = words(v.title); let s = 0;
    for (const [w, k] of ws) s += strength(m.words[w]) * k;
    return s / Math.sqrt(ws.length || 1) + strength(m.chans[v.channelId]) * 1.3;
  }
  const top = (box, n) => Object.entries(box).map(([k, e]) => ({ key: k, name: e.name || k, w: strength(e) })).filter(x => x.w > .35).sort((a, b) => b.w - a.w).slice(0, n);
  function why(v) {
    const m = t(), c = m.chans[v.channelId]; if (strength(c) > .6 && c.name) return 'Because you watch ' + c.name;
    const w = words(v.title).map(([k]) => [k, strength(m.words[k])]).sort((a, b) => b[1] - a[1])[0];
    if (w?.[1] > .5) return 'Because you like ' + w[0];
    return v.from ? 'From your pick: ' + v.from : 'Something new to try';
  }
  // Best first, but never two in a row from one channel, and every fifth one a surprise.
  function order(list) {
    const pool = list.map(v => ({ v, s: score(v) + Math.random() * .9 })).sort((a, b) => b.s - a.s).map(x => x.v), out = [];
    while (pool.length) {
      const recent = new Set(out.slice(-3).map(v => v.channelId || v.from)), wild = out.length % 5 === 4;
      let i = wild ? Math.floor(pool.length * (.4 + Math.random() * .5)) : pool.findIndex(v => !recent.has(v.channelId || v.from)); if (i < 0 || i >= pool.length) i = 0;
      out.push(...pool.splice(i, 1));
    }
    return out;
  }
  return { learn, watched, score, why, order, words: n => top(t().words, n), chans: n => top(t().chans, n), forget: () => { mem.taste = null; keep(); }, count: () => t().n };
})();
