//! The few things Dew asks Windows for directly.
use std::{collections::hash_map::DefaultHasher, fs, hash::{Hash, Hasher}, io, os::windows::{fs::FileExt, io::AsRawHandle, process::CommandExt}, path::Path, process::{Child, Command}, ptr::null, sync::OnceLock};
use windows_sys::Win32::{Foundation::*, Security::Cryptography::*, Globalization::GetUserDefaultGeoName, System::{JobObjects::*, Threading::CreateMutexW}, UI::WindowsAndMessaging::*};

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }

pub fn first_instance(home: Option<&Path>) -> bool {
    let mut name = "Dew.SingleInstance".to_string();
    if let Some(h) = home { let mut d = DefaultHasher::new(); h.hash(&mut d); name += &format!(".{:x}", d.finish()); }
    unsafe {
        CreateMutexW(null(), 1, wide(&name).as_ptr());
        if GetLastError() != ERROR_ALREADY_EXISTS { return true; }
        let w = FindWindowW(null(), wide("Dew").as_ptr());
        if !w.is_null() { if IsIconic(w) != 0 { ShowWindow(w, SW_RESTORE); } SetForegroundWindow(w); }
    }
    false
}

pub fn alert(text: &str) { unsafe { MessageBoxW(null::<u8>() as _, wide(text).as_ptr(), wide("Dew").as_ptr(), MB_ICONERROR); } }

pub fn region() -> &'static str {
    static R: OnceLock<String> = OnceLock::new();
    R.get_or_init(|| {
        let mut b = [0u16; 8];
        let n = unsafe { GetUserDefaultGeoName(b.as_mut_ptr(), b.len() as i32) };
        let s = String::from_utf16_lossy(&b[..(n.max(1) - 1) as usize]);
        if s.len() == 2 && s.bytes().all(|c| c.is_ascii_uppercase()) { s } else { "US".into() }
    })
}

/// Helper processes join a job that Windows ends together with Dew.
pub fn tie(c: &Child) {
    static JOB: OnceLock<usize> = OnceLock::new();
    unsafe {
        let job = *JOB.get_or_init(|| {
            let j = CreateJobObjectW(null(), null());
            let mut i: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            i.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(j, JobObjectExtendedLimitInformation, &i as *const _ as _, size_of_val(&i) as u32);
            j as usize
        });
        AssignProcessToJobObject(job as HANDLE, c.as_raw_handle() as HANDLE);
    }
}

pub fn dark_mode() -> bool {
    Command::new("reg").args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "/v", "AppsUseLightTheme"]).creation_flags(0x0800_0000).output()
        .is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim_end().ends_with("0x0"))
}

pub fn open_web(url: &str) {
    if (url.starts_with("https://") || url.starts_with("http://")) && !url.contains(['"', ' ', '\r', '\n']) { let _ = Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", url]).spawn(); }
}

/// Moving between drives isn't a rename, so fall back to copying.
pub fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    if fs::rename(from, to).is_ok() { return Ok(()); }
    fs::copy(from, to).inspect_err(|_| { let _ = fs::remove_file(to); })?;
    fs::remove_file(from)
}

/// Locks a secret so only this Windows account can read it.
pub fn put_secret(to: &Path, b: &[u8]) -> io::Result<()> { fs::write(to, crypt(b, true).ok_or_else(io::Error::last_os_error)?) }
pub fn take_secret(from: &Path) -> Option<String> { String::from_utf8(crypt(&fs::read(from).ok()?, false)?).ok() }
fn crypt(b: &[u8], lock: bool) -> Option<Vec<u8>> {
    let i = CRYPT_INTEGER_BLOB { cbData: b.len() as u32, pbData: b.as_ptr() as *mut u8 };
    let mut o = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    unsafe {
        let ok = if lock { CryptProtectData(&i, null(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut o) } else { CryptUnprotectData(&i, std::ptr::null_mut(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut o) };
        if ok == 0 { return None; }
        let out = std::slice::from_raw_parts(o.pbData, o.cbData as usize).to_vec();
        LocalFree(o.pbData as _);
        Some(out)
    }
}

pub fn use_exe_icon(w: &tao::window::Window) {
    use tao::platform::windows::IconExtWindows;
    if let Ok(i) = tao::window::Icon::from_resource(1, None) { w.set_window_icon(Some(i)); }
}

pub fn reveal(file: Option<&Path>, folder: &Path) {
    let mut c = Command::new("explorer.exe");
    match file { Some(f) => c.raw_arg(format!("/select,\"{}\"", f.display())), None => c.arg(folder) };
    let _ = c.spawn();
}
pub fn write_at(f: &fs::File, b: &[u8], at: u64) -> io::Result<usize> { f.seek_write(b, at) }
/// Helpers run without a console window, and give way to the interface so it never stutters.
pub fn quiet(c: &mut Command) -> &mut Command { c.creation_flags(0x0800_4000) }
pub const HELPER: &str = "yt-dlp.exe";
pub const PATH_GAP: char = ';';