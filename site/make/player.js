// The website's stand-in for player.js: clips are ordinary files here, so nothing needs piecing together.
const levels = formats => formats.filter(f => f.video).map(f => ({ p: f.height, name: f.note, fmt: f }));
const plan = info => { const l = levels(info.formats); return { levels: l, level: l[0], audio: info.formats.find(f => !f.video) }; };
const early = new Map();
function fetchEarly(info) { if (info.yt || early.has(info.id)) return; const v = document.createElement('video'); v.preload = 'auto'; v.muted = true; v.src = `clips/${info.id}.mp4`; early.set(info.id, v); if (early.size > 6) early.delete(early.keys().next().value); }

class Stream {
  constructor(video, info, start) {
    Object.assign(this, { video, info, ...plan(info), auto: true });
    if (info.yt) {
      // YouTube's own player, in Dew's frame.
      const f = this.frame = document.createElement('iframe'); f.className = 'theirs'; f.title = 'YouTube player'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.src = `https://www.youtube-nocookie.com/embed/${info.id}?autoplay=1&playsinline=1&rel=0`; video.after(f); video.parentNode.classList.add('has-theirs', 'started', 'on'); video.parentNode.classList.remove('busy'); return;
    }
    video.src = `clips/${info.id}.mp4`; if (start > 0 && start < WEB.SECONDS - 2) video.currentTime = start;
  }
  choose() { return this.level; }
  async use(level, auto) { this.level = level; this.auto = auto; }
  close() { if (this.frame) { this.video.parentNode?.classList.remove('has-theirs'); this.frame.remove(); } else { this.video.removeAttribute('src'); this.video.load(); } }
}
