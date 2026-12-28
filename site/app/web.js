// What stands in for Dew's engine on the website. The interface around it is the real one.
// It answers the same requests, from this site's own clips, and hands YouTube links to
// YouTube's own player, which is the way YouTube allows on other websites.
try { localStorage.getItem('dew'); } catch { const m = {}; Object.defineProperty(window, 'localStorage', { value: m }); }
window.navigation ||= { addEventListener() { } };
window.requestIdleCallback ||= f => setTimeout(f, 60);

const WEB = (() => {
  const C = [
    ['tide', 'Evening tide', 'Slow Water', 'calm water sea', 'Waves rolling in as the sun goes down.'],
    ['lanterns', 'A sky full of lanterns', 'Night Walks', 'night lights calm', 'Hundreds of paper lanterns drifting up over the hills.'],
    ['rain', 'Rain on the window', 'Slow Water', 'calm rain water', 'City lights gone soft behind the rain.'],
    ['boats', 'Paper boat regatta', 'Small Hands', 'making paper water', 'Eight folded boats and a light breeze.'],
    ['meadow', 'Wind over the meadow', 'Out There', 'nature grass summer', 'Long grass on a bright, windy morning.'],
    ['orbit', 'One small moon', 'Night Walks', 'space night planet', 'A quiet planet and the moon that keeps it company.'],
    ['aurora', 'Northern lights, no wind', 'Out There', 'night nature sky', 'Green light folding over dark hills.'],
    ['snow', 'First snow in the pines', 'Out There', 'winter nature snow', 'It started at noon and nobody minded.'],
    ['kites', 'Five kites on one beach', 'Small Hands', 'making sky summer', 'Five people, five strings, one afternoon.'],
    ['glow', 'Fireflies after dark', 'Night Walks', 'night nature forest', 'Stand still for a minute and they come back.'],
  ].map(([k, title, channel, tags, about], i) => ({ k, title, channel, tags: tags.split(' '), about, n: i, channelId: 'UC-dew-' + channel.toLowerCase().replace(' ', '-') }));
  const SECONDS = 14, wide = c => ({ id: c.k + '-w', title: c.title, channel: c.channel, channelId: c.channelId, len: '0:14', live: false, views: 'Dew sample', age: '' });
  const tall = c => ({ id: c.k + '-t', title: c.title + ' ' + c.tags.slice(0, 2).map(t => '#' + t).join(' '), channel: c.channel, channelId: c.channelId, views: 'Dew sample' });
  const clip = id => { const m = /^([a-z]+)-([wt])$/.exec(id || ''); return m && C.find(c => c.k === m[1]); }, isYT = id => /^[\w-]{11}$/.test(id) && !clip(id);
  const mix = l => [...l].sort(() => Math.random() - .5), list = (c, more) => ({ vids: c.map(wide), shorts: mix(C.length === c.length ? c : c).map(tall), chans: [], more: null, name: null, avatar: null, ...more });
  const find = q => { const w = q.toLowerCase().replace(/#shorts|\bvideos?\b/g, ' ').match(/[a-z]{3,}/g) || []; return C.map(c => [w.filter(x => (c.title + ' ' + c.channel + ' ' + c.tags.join(' ')).toLowerCase().includes(x)).length, c]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]); };
  const face = c => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><rect width="88" height="88" fill="${['#2f7485', '#3a3564', '#d9793f', '#4d8a57'][['Slow Water', 'Night Walks', 'Small Hands', 'Out There'].indexOf(c)]}"/><path d="M44 16c8 18 24 27 24 42 0 13-11 20-24 20S20 71 20 58c0-15 16-24 24-42Z" fill="#fff" fill-opacity=".9"/></svg>`);
  let jobs = [];
  async function api(path, body) {
    const [p, q] = path.split('?'), [a, b] = p.split('/');
    if (a === 'suggest') { const t = decodeURIComponent(q.slice(2)); return [t, find(t).map(c => c.title).slice(0, 6)]; }
    if (a === 'google') throw new Error('Signing in works in the Dew app for your computer. This website never asks for your account.');
    if (a === 'tube') {
      if (b === 'comments') return { comments: [], sorts: [], more: null };
      if (body.continuation) return list([]);
      if (b === 'search') { const r = find(body.query), l = /#shorts/.test(body.query) && r.length < 3 ? C : r; return list(l, { chans: [...new Set(r.map(c => c.channel))].slice(0, 1).filter(n => body.query.toLowerCase().includes(n.split(' ')[0].toLowerCase())).map(n => ({ id: C.find(c => c.channel === n).channelId, name: n, avatar: face(n), note: 'Dew samples' })) }); }
      if (b === 'next') { const c = clip(body.videoId); return list(mix(C.filter(x => x !== c)).sort((x, y) => c ? (y.channel === c.channel) - (x.channel === c.channel) : 0)); }
      const own = C.filter(c => c.channelId === body.browseId); return list(own, { name: own[0]?.channel, avatar: own[0] && face(own[0].channel) });
    }
    if (a === 'resolve') {
      const c = clip(b), base = { id: b, chapters: [], subs: [], live: '', formats: [] };
      if (isYT(b)) return { ...base, yt: true, title: 'YouTube video', channel: 'YouTube', channelId: '', description: 'Playing in YouTube\'s own player, so its buttons and ads are YouTube\'s. The app for your computer finds the title, picks the quality and can save videos.' };
      if (!c) throw new Error("That video isn't on this website. The app for your computer plays all of YouTube.");
      const t = b.endsWith('t'); return { ...base, subs: [{ lang: 'en', name: 'English', auto: false }], title: c.title, channel: c.channel, channelId: c.channelId, duration: SECONDS, description: c.about + '\n\nThis is a sample made for Dew\'s website. Every picture and sound in it was generated in code.', formats: [{ itag: 'v', video: true, codec: 'avc1', note: t ? '540p' : '540p', height: 540, fps: 30, size: 600000 }, { itag: 'a', video: false, codec: 'mp4a.40.2', lang: 0, abr: 64, size: 0 }] };
    }
    if (a === 'downloads') return jobs.map(j => ({ ...j })).reverse();
    if (a === 'download') {
      if (b === 'start') { const key = 'k' + Date.now(); jobs.push({ key, id: body.id, title: body.title, channel: body.channel, label: body.label, duration: body.duration, state: 'done', error: '', done: 1, total: 1, size: 600000, missing: false }); }
      if (b === 'remove') jobs = jobs.filter(j => j.key !== body.key);
      if (b === 'reveal' && body.key) { const j = jobs.find(x => x.key === body.key), l = document.createElement('a'); l.href = `clips/${j.id}.mp4`; l.download = j.title + '.mp4'; l.click(); }
      return { ok: true };
    }
    if (a === 'web') { window.open('https://www.youtube.com/watch?v=' + b, '_blank', 'noopener'); return { ok: true }; }
    if (a === 'open') { window.open(body.url, '_blank', 'noopener'); return { ok: true }; }
    return { ok: true };
  }
  const thumb = (id, big) => clip(id) ? `clips/${id}.jpg` : `https://i.ytimg.com/vi/${id}/${big ? 'hqdefault' : 'mqdefault'}.jpg`;
  // The samples' subtitles are their own descriptions, a line at a time.
  const subs = id => {
    const c = clip(id), at = s => '00:00:' + s.toFixed(3).padStart(6, '0');
    return new Response('WEBVTT\n\n' + [c.title, c.about, 'Drag these words anywhere you like', 'Press CC to change how they look'].map((t, i) => at(i * 3.5) + ' --> ' + at(i * 3.5 + 3.3) + '\n' + t).join('\n\n'));
  };
  const job = key => jobs.find(j => j.key === key)?.id;
  return { api, thumb, subs, still: key => thumb(job(key)), file: key => `clips/${job(key)}.mp4`, SECONDS, topics: ['Calm', 'Night', 'Nature', 'Water', 'Making', 'Space', 'Sky', 'Winter', 'Summer', 'Forest'] };
})();
