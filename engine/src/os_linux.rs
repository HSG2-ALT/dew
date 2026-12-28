//! The Linux side of what os.rs does on Windows.
use std::{fs, io, os::unix::fs::FileExt, path::Path, process::{Child, Command}, sync::OnceLock};

/// Holds a lock file for as long as Dew runs, so a second copy knows to leave.
pub fn first_instance(home: Option<&Path>) -> bool {
    static LOCK: OnceLock<fs::File> = OnceLock::new();
    let dir = home.map(Path::to_path_buf).or_else(dirs::runtime_dir).unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&dir);
    match fs::File::create(dir.join("dew.lock")) {
        Ok(f) => { let mine = f.try_lock().is_ok(); if mine { let _ = LOCK.set(f); } mine }
        Err(_) => true,
    }
}

pub fn alert(text: &str) {
    eprintln!("{text}");
    let _ = Command::new("zenity").args(["--error", "--title=Dew", "--text", text]).status();
}

pub fn region() -> &'static str {
    static R: OnceLock<String> = OnceLock::new();
    R.get_or_init(|| {
        let l = std::env::var("LC_ALL").or_else(|_| std::env::var("LANG")).unwrap_or_default();
        l.split('_').nth(1).and_then(|c| c.get(..2)).filter(|c| c.bytes().all(|b| b.is_ascii_uppercase())).unwrap_or("US").into()
    })
}

/// Helpers wait on a pipe from Dew, so they end by themselves when Dew does. (Asking Linux to end
/// them with their parent doesn't work here: it means the thread that started them, not Dew.)
pub fn quiet(c: &mut Command) -> &mut Command { c }
pub fn tie(_: &Child) {}

pub fn dark_mode() -> bool {
    Command::new("gsettings").args(["get", "org.gnome.desktop.interface", "color-scheme"]).output().is_ok_and(|o| String::from_utf8_lossy(&o.stdout).contains("dark"))
}
pub fn open_web(url: &str) {
    if url.starts_with("https://") || url.starts_with("http://") { let _ = Command::new("xdg-open").arg(url).spawn(); }
}
pub fn reveal(file: Option<&Path>, folder: &Path) {
    let _ = Command::new("xdg-open").arg(file.and_then(Path::parent).unwrap_or(folder)).spawn();
}
/// Kept in a file only this user can open.
pub fn put_secret(to: &Path, b: &[u8]) -> io::Result<()> {
    use std::{io::Write, os::unix::fs::OpenOptionsExt};
    let _ = fs::remove_file(to);
    fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(to)?.write_all(b)
}
pub fn take_secret(from: &Path) -> Option<String> { fs::read_to_string(from).ok() }
pub fn write_at(f: &fs::File, b: &[u8], at: u64) -> io::Result<usize> { f.write_at(b, at) }
pub fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    if fs::rename(from, to).is_ok() { return Ok(()); }
    fs::copy(from, to).inspect_err(|_| { let _ = fs::remove_file(to); })?;
    fs::remove_file(from)
}
pub const HELPER: &str = "yt-dlp";
pub const PATH_GAP: char = ':';
