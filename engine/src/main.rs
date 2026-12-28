#![windows_subsystem = "windows"]
mod downloads;
mod google;
mod lists;
mod mp4;
mod net;
#[cfg_attr(not(windows), path = "os_linux.rs")]
mod os;
mod resolver;

use serde_json::{json, Value};
use std::{fs, io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}, sync::{Arc, Mutex}, thread};
use tao::{dpi::{LogicalSize, PhysicalPosition}, event::{Event, WindowEvent}, event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy}, window::{Fullscreen, WindowBuilder}};
#[cfg(windows)]
use {tao::platform::windows::WindowBuilderExtWindows, wry::WebViewBuilderExtWindows};
use wry::{http::{Request, Response}, WebContext, WebViewBuilder};

/// An error the interface can show as it is.
#[derive(Clone, Debug)]
pub struct Fail { pub code: u16, pub text: String }
impl Fail { pub fn new(code: u16, text: impl Into<String>) -> Fail { Fail { code, text: text.into() } } }
impl From<std::io::Error> for Fail { fn from(e: std::io::Error) -> Fail { Fail::new(500, format!("Couldn't write the file: {e}")) } }
pub type Res<T> = Result<T, Fail>;

pub struct Paths { pub app: PathBuf, pub data: PathBuf, pub videos: PathBuf }
pub struct App {
    pub paths: Paths,
    pub resolver: resolver::Resolver,
    pub downloads: downloads::Downloads,
    google: google::Google,
    window: Mutex<EventLoopProxy<Act>>,
}

#[derive(Debug, Clone)]
enum Act { Min, Max, Close, Drag, Full(bool) }

struct Reply { code: u16, kind: &'static str, body: Vec<u8>, range: Option<String> }
impl Reply {
    fn json(s: impl Into<Vec<u8>>) -> Reply { Reply { code: 200, kind: "application/json; charset=utf-8", body: s.into(), range: None } }
    fn ok() -> Reply { Reply::json("{\"ok\":true}") }
}

fn main() {
    // DEW_HOME keeps test runs away from real data.
    let home = std::env::var("DEW_HOME").ok().filter(|s| !s.is_empty()).map(PathBuf::from);
    if !os::first_instance(home.as_deref()) { return; }
    let exe = std::env::current_exe().unwrap_or_default();
    let paths = Paths {
        app: exe.parent().unwrap_or(Path::new(".")).to_path_buf(),
        data: home.as_ref().map(|h| h.join("data")).unwrap_or_else(|| dirs::data_local_dir().unwrap_or_default().join("Dew")),
        videos: home.map(|h| h.join("videos")).unwrap_or_else(|| dirs::video_dir().or_else(dirs::download_dir).unwrap_or_default().join("Dew")),
    };
    let _ = fs::create_dir_all(&paths.data);

    let events = EventLoopBuilder::<Act>::with_user_event().build();
    let screen = events.primary_monitor().map(|m| (m.size().to_logical::<f64>(m.scale_factor()), m.size(), m.scale_factor()));
    let (w, h) = screen.map(|(l, _, _)| ((l.width * 0.88).min(1480.0), (l.height * 0.86).min(940.0))).unwrap_or((1280.0, 820.0));
    let mut b = WindowBuilder::new().with_title("Dew").with_inner_size(LogicalSize::new(w, h)).with_min_inner_size(LogicalSize::new(560.0, 480.0))
        .with_decorations(false).with_visible(false);
    #[cfg(windows)]
    { b = b.with_undecorated_shadow(true); }
    if let Some((_, p, s)) = screen { b = b.with_position(PhysicalPosition::new((p.width as f64 - w * s) / 2.0, (p.height as f64 - h * s) / 2.4)); }
    let window = match b.build(&events) { Ok(w) => w, Err(_) => return };
    #[cfg(windows)]
    os::use_exe_icon(&window);

    let app = Arc::new(App {
        resolver: resolver::Resolver::new(&paths), downloads: downloads::Downloads::new(&paths), google: google::Google::new(&paths), paths, window: Mutex::new(events.create_proxy()),
    });
    app.resolver.warm_up();

    let (serve, ipc) = (app.clone(), events.create_proxy());
    let mut context = WebContext::new(Some(app.paths.data.join("web")));
    let view = WebViewBuilder::new_with_web_context(&mut context);
    #[cfg(windows)]
    let view = view.with_https_scheme(true).with_browser_accelerator_keys(false);
    let view = view
        .with_asynchronous_custom_protocol("dew".into(), move |_, req, out| {
            let app = serve.clone();
            thread::spawn(move || out.respond(answer(&app, req)));
        })
        .with_url("dew://localhost/index.html")
        .with_background_color(if os::dark_mode() { (12, 32, 38, 255) } else { (221, 231, 232, 255) })
        .with_autoplay(true).with_hotkeys_zoom(false)
        .with_navigation_handler(|u| u.starts_with("https://dew.localhost/") || u.starts_with("dew://localhost/"))
        .with_ipc_handler(move |m| {
            let act = match m.body().as_str() { "drag" => Act::Drag, "max" => Act::Max, "full" => Act::Full(true), "window" => Act::Full(false), _ => return };
            let _ = ipc.send_event(act);
        })
        ;
    #[cfg(windows)]
    let view = view.build(&window);
    #[cfg(not(windows))]
    let view = { use {tao::platform::unix::WindowExtUnix, wry::WebViewBuilderExtUnix}; view.build_gtk(window.default_vbox().expect("a window always has a box")) };
    let view = match view { Ok(v) => v, Err(e) => { os::alert(&format!("Dew couldn't open its window. Check that Microsoft Edge WebView2 Runtime is installed.\n\n{e}")); return; } };
    window.set_visible(true);
    window.set_focus();

    events.run(move |event, _, flow| {
        let _keep = (&view, &context);
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Act::Min) => window.set_minimized(true),
            Event::UserEvent(Act::Max) => window.set_maximized(!window.is_maximized()),
            Event::UserEvent(Act::Drag) => { let _ = window.drag_window(); }
            Event::UserEvent(Act::Full(on)) => window.set_fullscreen(on.then_some(Fullscreen::Borderless(None))),
            Event::UserEvent(Act::Close) | Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => { app.downloads.stop_all(); app.resolver.close(); *flow = ControlFlow::Exit; }
            _ => {}
        }
    });
}

fn answer(app: &Arc<App>, req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let r = route(app, &req).unwrap_or_else(|e| Reply { code: e.code, ..Reply::json(json!({ "error": e.text }).to_string()) });
    let mut b = Response::builder().status(r.code).header("Content-Type", r.kind).header("Cache-Control", "no-store");
    if let Some(range) = r.range { b = b.header("Accept-Ranges", "bytes").header("Content-Length", r.body.len()).header("Content-Range", range); }
    b.body(r.body).unwrap_or_default()
}

fn route(app: &Arc<App>, req: &Request<Vec<u8>>) -> Res<Reply> {
    let path = net::unescape(req.uri().path());
    let query = req.uri().query().unwrap_or("");
    let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
    let at = |i: usize| parts.get(i).copied().unwrap_or("");
    match at(0) {
        "stream" => {
            let bad = || Fail::new(400, "Bad range");
            let (a, b) = query.strip_prefix("r=").and_then(|r| r.split_once('-')).ok_or_else(bad)?;
            let (a, b): (u64, u64) = (a.parse().map_err(|_| bad())?, b.parse().map_err(|_| bad())?);
            if b < a || b - a > 64 << 20 { return Err(bad()); }
            let body = app.resolver.bytes(at(1), at(2), a, b, &|| false)?;
            Ok(Reply { kind: "application/octet-stream", ..Reply::json(body) })
        }
        "subs" => {
            let v = app.resolver.get(at(1))?;
            let url = v.subs.get(at(2)).ok_or_else(|| Fail::new(404, "Those captions aren't available."))?;
            Ok(Reply { kind: "text/vtt; charset=utf-8", ..Reply::json(net::get(url)?) })
        }
        "media" => media(&app.downloads.file_of(at(1)).ok_or_else(gone)?, req.headers().get("range").and_then(|v| v.to_str().ok()).unwrap_or("")),
        "thumb" => file(&app.downloads.thumb_of(at(1)).ok_or_else(gone)?),
        "api" => api(app, at(1), at(2), query, req.body()),
        _ => {
            if parts.iter().any(|p| p.is_empty() || p.contains("..") || p.contains(['\\', ':'])) { return Err(gone()); }
            file(&parts.iter().fold(app.paths.app.join("ui"), |p, s| p.join(s)))
        }
    }
}

fn gone() -> Fail { Fail::new(404, "This file was moved or deleted.") }

fn api(app: &Arc<App>, a: &str, b: &str, query: &str, body: &[u8]) -> Res<Reply> {
    let read = || -> Res<Value> { serde_json::from_slice(body).map_err(|_| Fail::new(400, "Bad request")) };
    let send = |act| { let _ = app.window.lock().unwrap().send_event(act); };
    match (a, b) {
        ("tube", "search" | "next" | "browse") => {
            return lists::read(&tube(b, read()?)?).map(Reply::json).ok_or_else(unreadable);
        }
        // Comments sit behind a ticket that comes with the video's own page.
        ("tube", "comments") => {
            let mut v = read()?;
            if v["continuation"].is_null() {
                match lists::comments_ticket(&tube("next", v)?) { Some(t) => v = json!({ "continuation": t }), None => return Ok(Reply::json("{\"comments\":[],\"off\":true}")) }
            }
            return lists::comments(&tube("next", v)?).map(Reply::json).ok_or_else(unreadable);
        }
        ("google", "status") => return Ok(Reply::json(app.google.status())),
        ("google", "setup") => app.google.setup(&read()?)?,
        ("google", "begin") => return app.google.begin().map(Reply::json),
        ("google", "poll") => return app.google.poll().map(Reply::json),
        ("google", "subs") => return app.google.subscriptions().map(Reply::json),
        ("google", "liked") => return app.google.liked().map(Reply::json),
        ("google", "out") => app.google.sign_out(),
        ("suggest", _) => return Ok(Reply::json(net::get(&format!("https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&{query}"))?)),
        ("resolve", id) => return Ok(Reply::json(app.resolver.get(id)?.public.clone())),
        ("downloads", _) => return Ok(Reply::json(app.downloads.list())),
        ("download", "start") => downloads::start(app, &read()?)?,
        ("download", what) => {
            let v = read()?; let key = v["key"].as_str().unwrap_or("");
            match what { "cancel" => app.downloads.cancel(key), "remove" => app.downloads.remove(key)?, "reveal" => app.downloads.reveal(key), _ => return Err(gone()) }
        }
        ("web", id) => os::open_web(&format!("https://www.youtube.com/watch?v={}", resolver::check_id(id)?)),
        ("open", _) => { let v = read()?; os::open_web(v["url"].as_str().unwrap_or("")) }
        ("window", "min") => send(Act::Min),
        ("window", "max") => send(Act::Max),
        ("window", "close") => send(Act::Close),
        _ => return Err(gone()),
    }
    Ok(Reply::ok())
}

fn unreadable() -> Fail { Fail::new(502, "YouTube sent an answer Dew couldn't read. Try again.") }
fn tube(what: &str, mut v: Value) -> Res<Vec<u8>> {
    v["context"] = json!({ "client": { "clientName": "WEB", "clientVersion": "2.20261201.00.00", "hl": "en", "gl": os::region() } });
    net::post(&format!("https://www.youtube.com/youtubei/v1/{what}?prettyPrint=false"), v.to_string())
}

fn file(p: &Path) -> Res<Reply> {
    let kind = match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8", "css" => "text/css; charset=utf-8", "js" => "text/javascript; charset=utf-8",
        "svg" => "image/svg+xml", "jpg" => "image/jpeg", "png" => "image/png", _ => "application/octet-stream",
    };
    Ok(Reply { kind, ..Reply::json(fs::read(p).map_err(|_| gone())?) })
}

fn media(p: &Path, range: &str) -> Res<Reply> {
    let mut f = fs::File::open(p).map_err(|_| gone())?;
    let len = f.metadata()?.len();
    let (a, b) = range.strip_prefix("bytes=").and_then(|r| r.split_once('-')).unwrap_or(("0", ""));
    let from: u64 = a.parse().unwrap_or(0);
    if from >= len { return Err(Fail::new(416, "Out of range")); }
    let to = b.parse().unwrap_or(len - 1).min(len - 1).min(from + (2 << 20) - 1);
    if to < from { return Err(Fail::new(416, "Out of range")); }
    let mut body = vec![0; (to - from + 1) as usize];
    f.seek(SeekFrom::Start(from))?;
    f.read_exact(&mut body)?;
    let kind = if p.extension().is_some_and(|e| e == "m4a") { "audio/mp4" } else { "video/mp4" };
    Ok(Reply { code: 206, kind, body, range: Some(format!("bytes {from}-{to}/{len}")) })
}
