//! Finds streams with yt-dlp. Starting yt-dlp takes seconds, so a couple of copies are
//! always kept started, waiting on their input for the next video address.
use crate::{net, os, Fail, Paths, Res};
use serde_json::{json, Value};
use std::{collections::HashMap, io::{Read, Write}, path::PathBuf, process::{Child, Command, Stdio}, sync::{atomic::{AtomicU64, Ordering}, mpsc, Arc, Mutex, OnceLock}, thread, time::{Duration, Instant}};

const QUICK: &str = "youtube:player_client=visionos;skip=hls,dash,translated_subs";
const THOROUGH: &str = "youtube:skip=dash,translated_subs";
const SPARES: usize = 3;

pub struct Format { url: String, agent: String, size: AtomicU64 }
pub struct Video { at: Instant, pub public: String, pub formats: HashMap<String, Format>, pub subs: HashMap<String, String> }
type Slot = Arc<OnceLock<Res<Arc<Video>>>>;

struct Inner { tools: PathBuf, cache_dir: PathBuf, spares: Mutex<Option<Vec<Child>>>, cache: Mutex<HashMap<String, Slot>>, refused: Mutex<HashMap<String, u32>> }
#[derive(Clone)]
pub struct Resolver(Arc<Inner>);

pub fn check_id(id: &str) -> Res<&str> {
    if id.len() == 11 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') { Ok(id) } else { Err(Fail::new(400, "That isn't a YouTube video link.")) }
}

impl Resolver {
    pub fn new(p: &Paths) -> Resolver {
        Resolver(Arc::new(Inner { tools: p.app.join("tools"), cache_dir: p.data.join("yt-dlp"), spares: Mutex::new(Some(vec![])), cache: Default::default(), refused: Default::default() }))
    }

    pub fn warm_up(&self) {
        let me = self.clone();
        thread::spawn(move || {
            let mut s = me.0.spares.lock().unwrap();
            if let Some(list) = s.as_mut() { while list.len() < SPARES { match me.launch(QUICK) { Ok(c) => list.push(c), Err(_) => break } } }
        });
    }

    fn launch(&self, profile: &str) -> Res<Child> {
        let path = format!("{}{}{}", self.0.tools.join("deno").display(), os::PATH_GAP, std::env::var("PATH").unwrap_or_default());
        let mut c = Command::new(self.0.tools.join("yt-dlp").join(os::HELPER));
        c.args(["--ignore-config", "-J", "--no-playlist", "--no-warnings", "--socket-timeout", "15", "--cache-dir"]).arg(&self.0.cache_dir)
            .args(["--extractor-args", profile, "-a", "-"]).env("PATH", path).env("PYTHONIOENCODING", "utf-8")
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let c = os::quiet(&mut c).spawn()
            .map_err(|_| Fail::new(500, "Dew's video finder is missing. Keep the tools folder next to Dew.exe."))?;
        os::tie(&c);
        Ok(c)
    }

    pub fn get(&self, id: &str) -> Res<Arc<Video>> {
        check_id(id)?;
        let slot = {
            let mut cache = self.0.cache.lock().unwrap();
            let stale = cache.get(id).and_then(|s| s.get()).is_some_and(|r| match r { Ok(v) => v.at.elapsed() > Duration::from_secs(4 * 3600), Err(_) => true });
            if stale { cache.remove(id); }
            if cache.len() > 60 { cache.retain(|_, s| s.get().is_none_or(|r| r.as_ref().is_ok_and(|v| v.at.elapsed() < Duration::from_secs(900)))); }
            cache.entry(id.into()).or_default().clone()
        };
        // Everyone asking for the same video shares one look-up.
        slot.get_or_init(|| self.find(id).map(Arc::new)).clone()
    }

    fn find(&self, id: &str) -> Res<Video> {
        let refused = self.0.refused.lock().unwrap().get(id).copied().unwrap_or(0);
        if refused < 2 {
            let spare = loop {
                let c = self.0.spares.lock().unwrap().as_mut().and_then(|l| (!l.is_empty()).then(|| l.remove(0)));
                match c { Some(mut c) => if matches!(c.try_wait(), Ok(None)) { break Some(c); }, None => break None }
            };
            let got = match spare { Some(c) => Ok(c), None => self.launch(QUICK) }.and_then(|c| ask(c, id)).and_then(|s| read(&s));
            self.warm_up();
            if let Ok(v) = got { if v.formats.len() > 1 { return Ok(v); } }
        }
        read(&ask(self.launch(THOROUGH)?, id)?)
    }

    /// YouTube sometimes hands out a link and then refuses it. Drop that link so the next
    /// look-up gets a fresh one. Many threads may report the same link; it counts once.
    fn refuse(&self, id: &str, bad: &Arc<Video>) {
        let mut cache = self.0.cache.lock().unwrap();
        let same = cache.get(id).and_then(|s| s.get()).is_some_and(|r| r.as_ref().is_ok_and(|v| Arc::ptr_eq(v, bad)));
        if same { cache.remove(id); *self.0.refused.lock().unwrap().entry(id.into()).or_default() += 1; }
    }

    /// Part of a stream. Playing and downloading both come through here, so both recover the same way.
    pub fn bytes(&self, id: &str, itag: &str, from: u64, to: u64, stop: &dyn Fn() -> bool) -> Res<Vec<u8>> {
        let mut tries = 0;
        loop {
            if stop() { return Err(Fail::new(499, "Stopped")); }
            let v = self.get(id)?;
            let f = v.formats.get(itag).ok_or_else(|| Fail::new(404, "That quality isn't available any more. Pick another one."))?;
            let e = match net::range(&f.url, &f.agent, from, to) {
                Ok((b, total)) => {
                    if total > 0 { f.size.store(total, Ordering::Relaxed); }
                    if b.len() as u64 == (to - from + 1).min(total.saturating_sub(from)) || total == 0 { return Ok(b); }
                    Fail::new(502, "The connection dropped. Try again.")
                }
                Err(e) if e.code == 416 || e.code == 400 => return Err(e),
                Err(e) => { if matches!(e.code, 403 | 404 | 410) { self.refuse(id, &v); } e }
            };
            tries += 1;
            if tries > 5 { return Err(e); }
            for _ in 0..tries * 4 { if stop() { break; } thread::sleep(Duration::from_millis(100)); }
        }
    }

    pub fn size(&self, id: &str, itag: &str, stop: &dyn Fn() -> bool) -> Res<u64> {
        let read = |r: &Resolver| r.get(id).map(|v| v.formats.get(itag).map(|f| f.size.load(Ordering::Relaxed)).unwrap_or(0));
        let n = read(self)?;
        if n > 0 { return Ok(n); }
        self.bytes(id, itag, 0, 1, stop)?;
        read(self)
    }

    pub fn close(&self) { if let Some(l) = self.0.spares.lock().unwrap().take() { for mut c in l { let _ = c.kill(); } } }
}

fn ask(mut c: Child, id: &str) -> Res<String> {
    if let Some(mut i) = c.stdin.take() { let _ = writeln!(i, "https://www.youtube.com/watch?v={id}"); }
    let (tx, rx) = mpsc::channel();
    let (mut o, mut e) = (c.stdout.take().unwrap(), c.stderr.take().unwrap());
    let err = thread::spawn(move || { let mut b = vec![]; let _ = e.read_to_end(&mut b); String::from_utf8_lossy(&b).into_owned() });
    thread::spawn(move || { let mut b = vec![]; let _ = o.read_to_end(&mut b); let _ = tx.send(b); });
    let out = rx.recv_timeout(Duration::from_secs(45));
    if out.is_err() { let _ = c.kill(); }
    let _ = c.wait();
    match out {
        Ok(b) if b.len() > 100 => Ok(String::from_utf8_lossy(&b).into_owned()),
        Ok(_) => Err(Fail::new(502, explain(&err.join().unwrap_or_default()))),
        Err(_) => Err(Fail::new(504, "YouTube took too long to answer. Try again.")),
    }
}

fn explain(e: &str) -> String {
    for (sign, say) in [
        ("not a bot", "YouTube is asking for a sign-in check on this connection. Wait a while, then try again."),
        ("Private video", "This video is private."), ("confirm your age", "This video is age-restricted, so it needs a YouTube sign-in."),
        ("channel's members", "This video is for channel members only."), ("DRM", "This video is copy-protected and can't be played here."),
        ("live event will begin", "This video hasn't started yet."), ("Premieres in", "This video hasn't started yet."),
        ("getaddrinfo", "Can't reach YouTube. Check your internet connection, then try again."), ("Unable to download", "Can't reach YouTube. Check your internet connection, then try again."),
    ] { if e.contains(sign) { return say.into(); } }
    e.lines().find_map(|l| l.strip_prefix("ERROR: [youtube] ").and_then(|l| l.get(13..))).unwrap_or("This video can't be played.").into()
}

fn read(s: &str) -> Res<Video> {
    let d: Value = serde_json::from_str(s).map_err(|_| Fail::new(502, "YouTube sent an answer Dew couldn't read. Try again."))?;
    let text = |v: &Value, k: &str| v[k].as_str().unwrap_or("").to_string();
    let (mut formats, mut list, mut live) = (HashMap::new(), vec![], String::new());
    for f in d["formats"].as_array().into_iter().flatten() {
        let (id, vc, ac, bx) = (text(f, "format_id"), text(f, "vcodec"), text(f, "acodec"), text(f, "container"));
        if f["protocol"].as_str().is_some_and(|p| p.starts_with("m3u8")) && d["is_live"] == json!(true) { live = text(f, "manifest_url"); }
        // The player and the file writer both work on MP4 with separate tracks.
        if f["protocol"] != "https" || (bx != "mp4_dash" && bx != "m4a_dash") || id.ends_with("-drc") || (vc == "none" && ac != "mp4a.40.2") { continue; }
        let (video, size) = (vc != "none", f["filesize"].as_u64().unwrap_or(0));
        list.push(json!({ "itag": id, "video": video, "codec": if video { &vc } else { &ac }, "note": f["format_note"].as_str().unwrap_or(""), "height": f["height"], "fps": f["fps"],
            "size": size, "lang": f["language_preference"].as_f64().unwrap_or(0.0), "abr": f["abr"].as_f64().unwrap_or(0.0) }));
        formats.insert(id, Format { url: text(f, "url"), agent: text(&f["http_headers"], "User-Agent"), size: AtomicU64::new(size) });
    }
    if formats.is_empty() && live.is_empty() { return Err(Fail::new(502, "No playable version of this video was found.")); }
    let (mut subs, mut names) = (HashMap::new(), vec![]);
    for (key, auto) in [("subtitles", false), ("automatic_captions", true)] {
        if !subs.is_empty() { break; }
        for (lang, l) in d[key].as_object().into_iter().flatten() {
            if lang == "live_chat" || (auto && !lang.ends_with("-orig")) { continue; }
            if let Some(v) = l.as_array().into_iter().flatten().find(|v| v["ext"] == "vtt") {
                names.push(json!({ "lang": lang, "name": v["name"].as_str().unwrap_or(lang), "auto": auto }));
                subs.insert(lang.clone(), text(v, "url"));
            }
        }
    }
    let public = json!({ "id": d["id"], "title": d["title"], "channel": d["channel"], "channelId": d["channel_id"], "subscribers": d["channel_follower_count"], "views": d["view_count"], "likes": d["like_count"],
        "date": d["upload_date"], "duration": d["duration"], "description": d["description"], "chapters": d["chapters"], "live": live, "formats": list, "subs": names }).to_string();
    Ok(Video { at: Instant::now(), public, formats, subs })
}
