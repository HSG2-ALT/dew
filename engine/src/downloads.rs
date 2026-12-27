use crate::{mp4, net, os, resolver::check_id, App, Fail, Paths, Res};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::{atomic::{AtomicBool, AtomicU64, Ordering::Relaxed}, Arc, Condvar, Mutex}, thread, time::{SystemTime, UNIX_EPOCH}};

const CHUNK: u64 = 4 << 20;
const LANES: usize = 4;
const AT_ONCE: usize = 2;

#[derive(Clone, Copy, PartialEq)]
enum State { Waiting, Downloading, Finishing, Done, Failed }

struct Item {
    key: String, id: String, title: String, channel: String, label: String, duration: f64, at: u64,
    state: Mutex<(State, String)>, file: Mutex<Option<PathBuf>>, size: AtomicU64, done: AtomicU64, total: AtomicU64, stop: AtomicBool,
}

pub struct Downloads { items: Mutex<Vec<Arc<Item>>>, busy: (Mutex<usize>, Condvar), index: PathBuf, thumbs: PathBuf, partial: PathBuf, videos: PathBuf }

impl Downloads {
    pub fn new(p: &Paths) -> Downloads {
        let index = p.data.join("downloads.json");
        let saved: Value = fs::read(&index).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        let s = |v: &Value, k: &str| v[k].as_str().unwrap_or("").to_string();
        let items = saved.as_array().into_iter().flatten().map(|v| Arc::new(Item {
            key: s(v, "key"), id: s(v, "id"), title: s(v, "title"), channel: s(v, "channel"), label: s(v, "label"), duration: v["duration"].as_f64().unwrap_or(0.0), at: v["at"].as_u64().unwrap_or(0),
            state: Mutex::new((State::Done, String::new())), file: Mutex::new(v["file"].as_str().map(PathBuf::from)), size: AtomicU64::new(v["size"].as_u64().unwrap_or(0)),
            done: AtomicU64::new(0), total: AtomicU64::new(0), stop: AtomicBool::new(false),
        })).collect();
        let _ = fs::remove_dir_all(p.data.join("partial")); // left over if Dew was closed mid-download
        Downloads { items: Mutex::new(items), busy: Default::default(), index, thumbs: p.data.join("thumbs"), partial: p.data.join("partial"), videos: p.videos.clone() }
    }

    fn save(&self) {
        let items = self.items.lock().unwrap();
        let all: Vec<Value> = items.iter().filter(|i| i.state.lock().unwrap().0 == State::Done).map(|i| json!({ "key": i.key, "id": i.id, "title": i.title, "channel": i.channel, "label": i.label,
            "duration": i.duration, "at": i.at, "size": i.size.load(Relaxed), "file": *i.file.lock().unwrap() })).collect();
        let tmp = self.index.with_extension("tmp");
        if fs::write(&tmp, Value::from(all).to_string()).is_ok() { let _ = fs::rename(&tmp, &self.index); }
    }

    fn find(&self, key: &str) -> Option<Arc<Item>> { self.items.lock().unwrap().iter().find(|i| i.key == key).cloned() }
    pub fn file_of(&self, key: &str) -> Option<PathBuf> { self.find(key)?.file.lock().unwrap().clone() }
    pub fn thumb_of(&self, key: &str) -> Option<PathBuf> { Some(self.thumbs.join(format!("{}.jpg", self.find(key)?.id))) }

    pub fn list(&self) -> String {
        let items = self.items.lock().unwrap();
        Value::from(items.iter().rev().map(|i| {
            let (state, error) = i.state.lock().unwrap().clone(); let file = i.file.lock().unwrap().clone();
            json!({ "key": i.key, "id": i.id, "title": i.title, "channel": i.channel, "label": i.label, "duration": i.duration, "at": i.at, "error": error,
                "state": match state { State::Waiting => "waiting", State::Downloading => "downloading", State::Finishing => "finishing", State::Done => "done", State::Failed => "failed" },
                "done": i.done.load(Relaxed), "total": i.total.load(Relaxed), "size": i.size.load(Relaxed),
                "missing": state == State::Done && !file.as_ref().is_some_and(|f| f.exists()), "name": file.as_ref().and_then(|f| f.file_name()).map(|n| n.to_string_lossy().into_owned()) })
        }).collect::<Vec<_>>()).to_string()
    }

    pub fn cancel(&self, key: &str) { if let Some(i) = self.find(key) { i.stop.store(true, Relaxed); self.busy.1.notify_all(); } }
    pub fn stop_all(&self) { for i in self.items.lock().unwrap().iter() { i.stop.store(true, Relaxed); } self.busy.1.notify_all(); }

    /// Goes to the Recycle Bin, so a mistaken click can be undone.
    pub fn remove(&self, key: &str) -> Res<()> {
        let Some(i) = self.find(key) else { return Ok(()) };
        if !matches!(i.state.lock().unwrap().0, State::Done | State::Failed) { return Ok(()); }
        if let Some(f) = i.file.lock().unwrap().as_ref().filter(|f| f.exists()) { trash::delete(f).map_err(|_| Fail::new(500, "Couldn't delete the file. Close anything that's playing it, then try again."))?; }
        self.items.lock().unwrap().retain(|x| x.key != key);
        self.save();
        Ok(())
    }

    pub fn reveal(&self, key: &str) {
        let _ = fs::create_dir_all(&self.videos);
        os::reveal(self.file_of(key).filter(|f| f.exists()).as_deref(), &self.videos);
    }

    fn free_name(&self, title: &str, ext: &str) -> PathBuf {
        let clean: String = title.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
        let mut n: String = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect();
        n = n.trim_matches([' ', '.']).to_string();
        let stem = n.split('.').next().unwrap_or("").to_ascii_lowercase();
        let reserved = ["con", "prn", "aux", "nul"].contains(&stem.as_str()) || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) && stem.ends_with(|c: char| c.is_ascii_digit()));
        if n.is_empty() || reserved { n = format!("Video {n}").trim().into(); }
        (1..).map(|k| self.videos.join(if k == 1 { format!("{n}{ext}") } else { format!("{n} {k}{ext}") })).find(|p| !p.exists()).unwrap()
    }
}

pub fn start(app: &Arc<App>, d: &Value) -> Res<()> {
    let s = |k: &str| d[k].as_str().unwrap_or("").to_string();
    check_id(&s("id"))?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let it = Arc::new(Item {
        key: format!("{:x}", now.as_nanos()), id: s("id"), title: s("title"), channel: s("channel"), label: s("label"), duration: d["duration"].as_f64().unwrap_or(0.0), at: now.as_secs(),
        state: Mutex::new((State::Waiting, String::new())), file: Mutex::new(None), size: AtomicU64::new(0), done: AtomicU64::new(0), total: AtomicU64::new(0), stop: AtomicBool::new(false),
    });
    {
        let mut items = app.downloads.items.lock().unwrap();
        items.retain(|i| !(i.id == it.id && i.label == it.label && i.state.lock().unwrap().0 == State::Failed));
        items.push(it.clone());
    }
    let (app, video, audio) = (app.clone(), s("video"), s("audio"));
    thread::spawn(move || {
        let dl = &app.downloads;
        {
            let mut n = dl.busy.0.lock().unwrap();
            while *n >= AT_ONCE && !it.stop.load(Relaxed) { n = dl.busy.1.wait(n).unwrap(); }
            *n += 1;
        }
        let work = dl.partial.join(&it.key);
        let r = run(&app, &it, &video, &audio, &work);
        let _ = fs::remove_dir_all(&work);
        *dl.busy.0.lock().unwrap() -= 1;
        dl.busy.1.notify_all();
        match r {
            Ok(()) => { it.state.lock().unwrap().0 = State::Done; dl.save(); }
            Err(_) if it.stop.load(Relaxed) => dl.items.lock().unwrap().retain(|x| x.key != it.key),
            Err(e) => *it.state.lock().unwrap() = (State::Failed, e.text),
        }
    });
    Ok(())
}

fn run(app: &Arc<App>, it: &Item, video: &str, audio: &str, work: &PathBuf) -> Res<()> {
    let dl = &app.downloads;
    let stop = || it.stop.load(Relaxed);
    if stop() { return Err(Fail::new(499, "Stopped")); }
    it.state.lock().unwrap().0 = State::Downloading;
    fs::create_dir_all(work)?;
    fs::create_dir_all(&dl.videos)?;
    let tracks: Vec<&str> = [video, audio].into_iter().filter(|t| !t.is_empty()).collect();
    let sizes = tracks.iter().map(|t| app.resolver.size(&it.id, t, &stop)).collect::<Res<Vec<u64>>>()?;
    if sizes.contains(&0) { return Err(Fail::new(502, "YouTube didn't say how big this video is. Try another quality.")); }
    it.total.store(sizes.iter().sum(), Relaxed);
    let mut files = vec![];
    for (n, (tag, size)) in tracks.iter().zip(sizes).enumerate() {
        let path = work.join(format!("{n}.mp4"));
        let out = fs::File::create(&path)?;
        out.set_len(size)?;
        let (next, broken) = (AtomicU64::new(0), Mutex::new(None::<Fail>));
        thread::scope(|s| for _ in 0..LANES {
            s.spawn(|| loop {
                let halt = || stop() || broken.lock().unwrap().is_some();
                let from = next.fetch_add(CHUNK, Relaxed);
                if from >= size || halt() { return; }
                let to = (from + CHUNK).min(size) - 1;
                let r = app.resolver.bytes(&it.id, tag, from, to, &halt).and_then(|b| {
                    if b.len() as u64 != to - from + 1 { return Err(Fail::new(502, "The download came back incomplete. Try it again.")); }
                    let mut at = 0;
                    while at < b.len() { at += os::write_at(&out, &b[at..], from + at as u64)?; }
                    it.done.fetch_add(b.len() as u64, Relaxed);
                    Ok(())
                });
                if let Err(e) = r { broken.lock().unwrap().get_or_insert(e); return; }
            });
        });
        if let Some(e) = broken.into_inner().unwrap() { return Err(e); }
        if stop() { return Err(Fail::new(499, "Stopped")); }
        files.push(path);
    }
    if let Ok(b) = net::get(&format!("https://i.ytimg.com/vi/{}/mqdefault.jpg", it.id)) { let _ = fs::create_dir_all(&dl.thumbs); let _ = fs::write(dl.thumbs.join(format!("{}.jpg", it.id)), b); }
    it.state.lock().unwrap().0 = State::Finishing;
    let made = work.join("out.mp4");
    mp4::join(&files, &made, &stop)?;
    let name = if video.is_empty() { it.title.clone() } else { format!("{} ({})", it.title, it.label) };
    let dest = { let _one = dl.items.lock().unwrap(); let d = dl.free_name(&name, if video.is_empty() { ".m4a" } else { ".mp4" }); os::move_file(&made, &d)?; d };
    it.size.store(fs::metadata(&dest)?.len(), Relaxed);
    *it.file.lock().unwrap() = Some(dest);
    Ok(())
}
