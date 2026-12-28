//! Signing in the official way for TVs and small screens: Dew shows a code, you approve it on
//! google.com with any device, and Dew gets read-only access. It never sees your password.
//! https://developers.google.com/youtube/v3/guides/auth/devices
use crate::{net, os, Fail, Paths, Res};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::Mutex, time::{Duration, Instant}};

const SCOPE: &str = "https://www.googleapis.com/auth/youtube.readonly";
const API: &str = "https://www.googleapis.com/youtube/v3/";

#[derive(Default)]
struct Now { waiting: Option<(String, Instant)>, access: Option<(String, Instant)> }
pub struct Google { app: PathBuf, key: PathBuf, now: Mutex<Now> }

fn pct(s: &str) -> String { s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }
fn form(p: &[(&str, &str)]) -> String { p.iter().map(|(k, v)| format!("{k}={}", pct(v))).collect::<Vec<_>>().join("&") }
fn ask(url: &str, p: &[(&str, &str)]) -> Res<(u16, Value)> {
    let (code, b) = net::send(url, "application/x-www-form-urlencoded", form(p))?;
    Ok((code, serde_json::from_slice(&b).unwrap_or(Value::Null)))
}

impl Google {
    pub fn new(p: &Paths) -> Google { Google { app: p.data.join("google-app.json"), key: p.data.join("google-key.bin"), now: Default::default() } }

    fn id(&self) -> Option<(String, String)> {
        let v: Value = serde_json::from_str(&os::take_secret(&self.app)?).ok()?;
        Some((v["id"].as_str()?.to_string(), v["secret"].as_str().unwrap_or("").to_string()))
    }
    fn need_id(&self) -> Res<(String, String)> { self.id().ok_or_else(|| Fail::new(400, "Add your Google app ID first.")) }
    fn refresh_key(&self) -> Option<String> { os::take_secret(&self.key) }

    pub fn status(&self) -> String { json!({ "ready": self.id().is_some(), "in": self.key.exists() }).to_string() }

    pub fn setup(&self, v: &Value) -> Res<()> {
        let (id, secret) = (v["id"].as_str().unwrap_or("").trim(), v["secret"].as_str().unwrap_or("").trim());
        if !id.ends_with(".apps.googleusercontent.com") { return Err(Fail::new(400, "That doesn't look like a client ID. It ends with .apps.googleusercontent.com")); }
        os::put_secret(&self.app, json!({ "id": id, "secret": secret }).to_string().as_bytes())?;
        Ok(())
    }

    pub fn begin(&self) -> Res<String> {
        let (id, _) = self.need_id()?;
        let (code, v) = ask("https://oauth2.googleapis.com/device/code", &[("client_id", &id), ("scope", SCOPE)])?;
        let Some(device) = v["device_code"].as_str().filter(|_| code == 200) else {
            return Err(Fail::new(502, match v["error"].as_str().unwrap_or("") {
                "invalid_client" | "unauthorized_client" => "Google doesn't accept this app ID. Check that its type is \"TVs and Limited Input devices\".".into(),
                e => format!("Google didn't give out a code ({}). Try again in a minute.", if e.is_empty() { code.to_string() } else { e.into() }),
            }));
        };
        let left = v["expires_in"].as_u64().unwrap_or(1800);
        self.now.lock().unwrap().waiting = Some((device.into(), Instant::now() + Duration::from_secs(left)));
        let url = v["verification_url"].as_str().or(v["verification_uri"].as_str()).unwrap_or("https://www.google.com/device");
        Ok(json!({ "code": v["user_code"], "url": url, "every": v["interval"].as_u64().unwrap_or(5), "left": left, "qr": qr(url)? }).to_string())
    }

    /// Asked every few seconds while the code is on screen.
    pub fn poll(&self) -> Res<String> {
        let (id, secret) = self.need_id()?;
        let Some((device, until)) = self.now.lock().unwrap().waiting.clone() else { return Ok(json!({ "state": "none" }).to_string()) };
        if Instant::now() > until { self.now.lock().unwrap().waiting = None; return Ok(json!({ "state": "expired" }).to_string()); }
        let (_, v) = ask("https://oauth2.googleapis.com/token", &[("client_id", &id), ("client_secret", &secret), ("device_code", &device), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")])?;
        let state = match v["error"].as_str() {
            None if v["access_token"].is_string() => {
                os::put_secret(&self.key, v["refresh_token"].as_str().unwrap_or("").as_bytes()).map_err(|_| Fail::new(500, "This computer couldn't store the sign-in safely."))?;
                self.keep(&v); self.now.lock().unwrap().waiting = None; "in"
            }
            Some("authorization_pending") => "waiting",
            Some("slow_down") => "slower",
            Some("access_denied") => { self.now.lock().unwrap().waiting = None; "refused" }
            Some("expired_token") => { self.now.lock().unwrap().waiting = None; "expired" }
            Some("invalid_client") => return Err(Fail::new(400, "Google doesn't accept the client secret. Check it in Settings.")),
            _ => "waiting",
        };
        Ok(json!({ "state": state }).to_string())
    }

    fn keep(&self, v: &Value) {
        let secs = v["expires_in"].as_u64().unwrap_or(3600).saturating_sub(90);
        self.now.lock().unwrap().access = v["access_token"].as_str().map(|t| (t.into(), Instant::now() + Duration::from_secs(secs)));
    }
    fn access(&self) -> Res<String> {
        if let Some((t, until)) = &self.now.lock().unwrap().access { if Instant::now() < *until { return Ok(t.clone()); } }
        let (id, secret) = self.need_id()?;
        let key = self.refresh_key().ok_or_else(|| Fail::new(401, "You're not signed in to YouTube."))?;
        let (code, v) = ask("https://oauth2.googleapis.com/token", &[("client_id", &id), ("client_secret", &secret), ("refresh_token", &key), ("grant_type", "refresh_token")])?;
        if code != 200 {
            if v["error"] == "invalid_grant" { let _ = fs::remove_file(&self.key); return Err(Fail::new(401, "Your YouTube sign-in has ended. Sign in again.")); }
            return Err(Fail::new(502, "Google didn't answer. Try again in a moment."));
        }
        self.keep(&v);
        Ok(v["access_token"].as_str().unwrap_or("").into())
    }
    fn read(&self, what: &str) -> Res<Value> {
        let (code, b) = net::get_as(&format!("{API}{what}"), &self.access()?)?;
        let v: Value = serde_json::from_slice(&b).unwrap_or(Value::Null);
        if code == 200 { return Ok(v); }
        Err(Fail::new(502, match v["error"]["errors"][0]["reason"].as_str().unwrap_or("") {
            "quotaExceeded" => "Google's daily limit for your app ID is used up. It resets tomorrow.",
            "accessNotConfigured" => "Turn on \"YouTube Data API v3\" for your Google project, then try again.",
            _ => "YouTube didn't answer. Try again in a moment.",
        }))
    }

    /// The channels you're subscribed to, and videos you've liked.
    pub fn subscriptions(&self) -> Res<String> {
        let (mut out, mut page) = (vec![], String::new());
        for _ in 0..20 {
            let v = self.read(&format!("subscriptions?part=snippet&mine=true&maxResults=50&order=alphabetical{page}"))?;
            for i in v["items"].as_array().into_iter().flatten() { let s = &i["snippet"]; out.push(json!({ "id": s["resourceId"]["channelId"], "name": s["title"], "avatar": s["thumbnails"]["default"]["url"] })); }
            match v["nextPageToken"].as_str() { Some(t) => page = format!("&pageToken={}", pct(t)), None => break }
        }
        Ok(Value::from(out).to_string())
    }
    pub fn liked(&self) -> Res<String> {
        let v = self.read("videos?part=snippet,contentDetails&myRating=like&maxResults=50")?;
        Ok(Value::from(v["items"].as_array().into_iter().flatten().map(|i| json!({ "id": i["id"], "title": i["snippet"]["title"], "channel": i["snippet"]["channelTitle"], "channelId": i["snippet"]["channelId"], "len": clock(i["contentDetails"]["duration"].as_str().unwrap_or("")) })).collect::<Vec<_>>()).to_string())
    }

    /// Tells Google to forget this sign-in, then forgets it here.
    pub fn sign_out(&self) {
        if let Some(k) = self.refresh_key() { let _ = ask("https://oauth2.googleapis.com/revoke", &[("token", &k)]); }
        let _ = fs::remove_file(&self.key);
        *self.now.lock().unwrap() = Now::default();
    }
}

/// "PT1H2M3S" as "1:02:03"
fn clock(iso: &str) -> String {
    let (mut n, mut t) = (0u64, [0u64; 3]);
    for c in iso.trim_start_matches("PT").chars() { match c { '0'..='9' => n = n * 10 + c as u64 - 48, 'H' => { t[0] = n; n = 0 } 'M' => { t[1] = n; n = 0 } 'S' => { t[2] = n; n = 0 } _ => {} } }
    if t[0] > 0 { format!("{}:{:02}:{:02}", t[0], t[1], t[2]) } else { format!("{}:{:02}", t[1], t[2]) }
}

/// A QR code as one SVG path on a square grid.
fn qr(text: &str) -> Res<Value> {
    let c = qrcode::QrCode::new(text).map_err(|_| Fail::new(500, "The QR code couldn't be made."))?;
    let (w, dots) = (c.width(), c.to_colors());
    let d: String = dots.iter().enumerate().filter(|(_, c)| **c == qrcode::Color::Dark).map(|(i, _)| format!("M{} {}h1v1h-1z", i % w, i / w)).collect();
    Ok(json!({ "size": w, "path": d }))
}
