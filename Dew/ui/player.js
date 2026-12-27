// A small streaming player. Picture and sound arrive as separate MP4 tracks; each file
// starts with an index of its segments, so we fetch just the pieces around the playhead.
const AHEAD = 45, BEHIND = 30;

// The opening bytes of a stream, fetched before anyone asks for it.
const early = new Map();
function plan(info, quality) {
  const ok = info.formats.filter(f => MediaSource.isTypeSupported(`${f.video ? 'video' : 'audio'}/mp4; codecs="${f.codec}"`)), all = levels(ok);
  const want = quality || Math.min(1080, Math.max(480, screen.height * devicePixelRatio));
  return { levels: all, level: all.find(l => l.p <= want) || all.at(-1), audio: ok.filter(f => !f.video).sort((a, b) => b.lang - a.lang || b.abr - a.abr)[0] };
}
function fetchEarly(info, quality) {
  if (info.live) return; const p = plan(info, quality);
  for (const f of [p.level?.fmt, p.audio]) {
    const k = f && info.id + '/' + f.itag; if (!k || early.has(k)) continue;
    early.set(k, fetch(`/stream/${k}?r=0-65535`).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).catch(() => { early.delete(k); return null; }));
    if (early.size > 24) early.delete(early.keys().next().value);
  }
}

class Track {
  constructor(player, kind, fmt) { Object.assign(this, { player, kind, fmt, gen: 0, last: -1 }); }
  get type() { return `${this.kind}/mp4; codecs="${this.fmt.codec}"`; }

  async bytes(a, b, signal) {
    const r = await fetch(`/stream/${this.player.id}/${this.fmt.itag}?r=${a}-${b}`, { signal });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The stream stopped. Try again.');
    return r.arrayBuffer();
  }

  async index() {
    let size = 65536, buf = await early.get(this.player.id + '/' + this.fmt.itag) || await this.bytes(0, size - 1), out;
    while (!(out = parseIndex(buf))) {
      if (size > 4e6 || buf.byteLength < size) throw new Error("This video's stream can't be read. Try another quality.");
      size *= 4; buf = await this.bytes(0, size - 1);
    }
    this.segs = out.segs; this.init = out.init;
  }

  op(fn) {
    return new Promise((ok, no) => {
      const sb = this.sb, end = e => { sb.removeEventListener('updateend', end); sb.removeEventListener('error', end); e.type === 'error' ? no(new Error('This quality could not be decoded. Try another one.')) : ok(); };
      sb.addEventListener('updateend', end); sb.addEventListener('error', end);
      try { fn(sb); } catch (e) { sb.removeEventListener('updateend', end); sb.removeEventListener('error', end); no(e); }
    });
  }

  end(t) { // how far this track is buffered from time t, or t itself
    const b = this.sb.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + .3 && b.end(i) > t) return b.end(i);
    return t;
  }

  async run() {
    const p = this.player, v = p.video;
    while (!p.dead) {
      if (this.held) { await p.tick(); continue; }
      const gen = this.gen, now = v.currentTime, upto = this.end(now);
      let i = this.segs.findIndex(s => upto + .06 < s.t + s.d);
      if (i >= 0 && i === this.last) i++;
      if (i < 0 || i >= this.segs.length) { this.finished = true; p.maybeEnd(); await p.tick(); continue; }
      this.finished = false;
      if (upto - now > AHEAD) { await p.tick(); continue; }
      const s = this.segs[i];
      this.abort = new AbortController();
      let data, t0 = performance.now();
      try { data = await this.bytes(s.from, s.to, this.abort.signal); }
      catch (e) {
        if (e.name === 'AbortError' || gen !== this.gen) continue;
        if ((this.fails = (this.fails || 0) + 1) > 3) return p.fail(e);
        await new Promise(r => setTimeout(r, 800 * this.fails)); continue;
      }
      this.fails = 0;
      if (this.kind === 'video') p.speed = data.byteLength * 8 / Math.max(1, performance.now() - t0) * 1000;
      if (p.dead) return;
      if (gen !== this.gen) continue;
      try {
        await this.op(sb => sb.appendBuffer(data));
        this.last = i;
        if (this.sb.buffered.length && this.sb.buffered.start(0) < now - BEHIND * 2) await this.op(sb => sb.remove(0, now - BEHIND));
      } catch (e) {
        if (p.dead) return;
        if (e.name === 'QuotaExceededError' && now > 12) { await this.op(sb => sb.remove(0, now - 10)); await p.tick(); }
        else if (e.name === 'QuotaExceededError') await p.tick();
        else return p.fail(e);
      }
    }
  }

  jump() { this.gen++; this.last = -1; this.abort?.abort(); }

  async swap(fmt) {
    const old = this.fmt, next = new Track(this.player, this.kind, fmt);
    await next.index();
    this.held = true; this.gen++; this.abort?.abort();
    while (this.sb.updating) await new Promise(r => setTimeout(r, 15));
    this.fmt = fmt; this.segs = next.segs; this.init = next.init; this.last = -1;
    try {
      if (old.codec !== fmt.codec) this.sb.changeType(this.type);
      await this.op(sb => sb.remove(0, Infinity));
      await this.op(sb => sb.appendBuffer(this.init));
    } catch (e) { this.player.fail(e); } finally { this.held = false; this.gen++; this.player.wake(); }
  }
}

function parseIndex(buf) {
  const d = new DataView(buf); let p = 0, init = 0;
  while (p + 8 <= buf.byteLength) {
    const size = d.getUint32(p), type = String.fromCharCode(d.getUint8(p + 4), d.getUint8(p + 5), d.getUint8(p + 6), d.getUint8(p + 7));
    if (size < 8) return null;
    if (type === 'moov') init = p + size;
    if (type === 'sidx') {
      if (!init || p + size > buf.byteLength) return null;
      const v1 = d.getUint8(p + 8) === 1, scale = d.getUint32(p + 16);
      let o = p + 20, t, first;
      if (v1) { t = Number(d.getBigUint64(o)); first = Number(d.getBigUint64(o + 8)); o += 16; } else { t = d.getUint32(o); first = d.getUint32(o + 4); o += 8; }
      let at = p + size + first; const n = d.getUint16(o + 2), segs = []; o += 4;
      for (let i = 0; i < n; i++, o += 12) {
        const len = d.getUint32(o) & 0x7fffffff, dur = d.getUint32(o + 4);
        segs.push({ t: t / scale, d: dur / scale, from: at, to: at + len - 1 });
        at += len; t += dur;
      }
      return { init: buf.slice(0, init), segs };
    }
    p += size;
  }
  return null;
}

class Stream {
  constructor(video, info, start, quality, onfail) {
    Object.assign(this, { video, id: info.id, info, onfail, speed: 0, waiters: [] });
    const p = plan(info, quality); this.audio = p.audio; this.levels = p.levels; this.level = p.level; this.auto = !quality;
    this.on = [];
    this.listen('timeupdate', () => this.wake());
    this.listen('seeking', () => this.seek());
    this.listen('waiting', () => this.stall());
    this.ready = this.open(start).catch(e => this.fail(e));
  }
  listen(n, f) { this.video.addEventListener(n, f); this.on.push([n, f]); }
  choose(q) { return plan(this.info, q).level; }

  async open(start) {
    if (!this.level || !this.audio) throw new Error("This video has no version that can play here.");
    const ms = this.ms = new MediaSource();
    this.url = URL.createObjectURL(ms); this.video.src = this.url;
    const v = this.v = new Track(this, 'video', this.level.fmt), a = this.a = new Track(this, 'audio', this.audio);
    await Promise.all([v.index(), a.index(), new Promise(r => ms.addEventListener('sourceopen', r, { once: true }))]);
    if (this.dead) return;
    const last = v.segs.at(-1); ms.duration = last.t + last.d;
    for (const t of [v, a]) { t.sb = ms.addSourceBuffer(t.type); }
    await Promise.all([v, a].map(t => t.op(sb => sb.appendBuffer(t.init))));
    if (this.dead) return;
    if (start > 0 && start < ms.duration - 5) this.video.currentTime = start;
    v.run(); a.run();
  }

  tick() { return new Promise(r => { this.waiters.push(r); setTimeout(r, 1000); }); }
  wake() { this.waiters.splice(0).forEach(f => f()); }
  seek() {
    if (!this.v?.sb || !this.a?.sb) return;
    for (const t of [this.v, this.a]) if (t.end(this.video.currentTime) - this.video.currentTime < .2) t.jump(); else t.last = -1;
    this.wake();
  }
  stall() {
    const b = this.video.buffered, t = this.video.currentTime;
    for (let i = 0; i < b.length; i++) if (b.start(i) > t && b.start(i) < t + .5) { this.video.currentTime = b.start(i) + .01; return; }
    // On automatic quality, step down when the connection can't keep up.
    if (this.auto && !this.swapping && t > 5 && this.speed) {
      const i = this.levels.indexOf(this.level), rate = this.level.fmt.size * 8 / this.ms.duration;
      if (this.speed < rate * 1.3 && i < this.levels.length - 1) this.use(this.levels[i + 1], true);
    }
  }
  async use(level, auto = false) {
    this.auto = auto;
    if (level === this.level || this.swapping) return;
    this.swapping = true; const before = this.level; this.level = level;
    try { await this.ready; await this.v.swap(level.fmt); } catch (e) { this.level = before; throw e; } finally { this.swapping = false; this.wake(); }
  }
  maybeEnd() {
    if (this.v.finished && this.a.finished && !this.v.held && this.ms.readyState === 'open' && !this.v.sb.updating && !this.a.sb.updating) this.ms.endOfStream();
  }
  fail(e) { if (!this.dead) { this.close(); this.onfail(e); } }
  close() {
    this.dead = true; this.on.forEach(([n, f]) => this.video.removeEventListener(n, f));
    this.v?.abort?.abort(); this.a?.abort?.abort(); this.wake();
    this.video.removeAttribute('src'); this.video.load(); URL.revokeObjectURL(this.url);
  }
}

// One entry per resolution, best first. H.264 up to 1080p (every PC decodes it in
// hardware and every player opens it), AV1 above that.
function levels(formats) {
  const by = new Map();
  for (const f of formats) {
    if (!f.video) continue;
    const p = parseInt(f.note) || f.height, key = p, avc = f.codec.startsWith('avc1');
    const cur = by.get(key);
    if (!cur || (avc && !cur.avc) || (avc === cur.avc && f.fps > cur.fmt.fps)) by.set(key, { p, avc, fmt: f, name: p + 'p' + (f.fps > 32 ? Math.round(f.fps) : '') });
  }
  return [...by.values()].sort((a, b) => b.p - a.p);
}
