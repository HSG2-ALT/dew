use crate::{Fail, Res};
use std::{sync::OnceLock, time::Duration};
use ureq::{tls::{TlsConfig, TlsProvider}, Agent};

fn agent() -> &'static Agent {
    static A: OnceLock<Agent> = OnceLock::new();
    A.get_or_init(|| Agent::config_builder()
        .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .http_status_as_error(false).max_idle_connections(24).max_idle_connections_per_host(8)
        .timeout_connect(Some(Duration::from_secs(10))).timeout_global(Some(Duration::from_secs(40))).build().into())
}

fn offline(_: ureq::Error) -> Fail { Fail::new(502, "Can't reach YouTube. Check your internet connection, then try again.") }

fn finish(mut r: ureq::http::Response<ureq::Body>) -> Res<Vec<u8>> {
    let code = r.status().as_u16();
    if code >= 300 { return Err(Fail::new(502, format!("YouTube returned an error ({code}). Try again in a moment."))); }
    r.body_mut().with_config().limit(80 << 20).read_to_vec().map_err(offline)
}

pub fn get(url: &str) -> Res<Vec<u8>> { finish(agent().get(url).call().map_err(offline)?) }
pub fn post(url: &str, body: String) -> Res<Vec<u8>> { finish(agent().post(url).header("Content-Type", "application/json").send(body).map_err(offline)?) }

/// For Google's sign-in and account pages, where an error answer still says something useful.
pub fn send(url: &str, kind: &str, body: String) -> Res<(u16, Vec<u8>)> { both(agent().post(url).header("Content-Type", kind).send(body).map_err(offline)?) }
pub fn get_as(url: &str, key: &str) -> Res<(u16, Vec<u8>)> { both(agent().get(url).header("Authorization", format!("Bearer {key}")).call().map_err(offline)?) }
fn both(mut r: ureq::http::Response<ureq::Body>) -> Res<(u16, Vec<u8>)> { Ok((r.status().as_u16(), r.body_mut().read_to_vec().map_err(offline)?)) }

/// One piece of a stream, with the stream's full size. Only ever talks to YouTube's video servers.
pub fn range(url: &str, agent_name: &str, from: u64, to: u64) -> Res<(Vec<u8>, u64)> {
    let host = url.strip_prefix("https://").and_then(|u| u.split(['/', '?', ':']).next()).unwrap_or("");
    if !host.ends_with(".googlevideo.com") { return Err(Fail::new(400, "Unexpected stream address")); }
    let mut q = agent().get(url).header("Range", format!("bytes={from}-{to}")).header("Accept-Encoding", "identity");
    if !agent_name.is_empty() { q = q.header("User-Agent", agent_name); }
    let mut r = q.call().map_err(offline)?;
    let code = r.status().as_u16();
    if code != 206 { return Err(Fail::new(if code < 400 { 502 } else { code }, format!("YouTube stopped the stream ({code}). Try again."))); }
    let total = r.headers().get("content-range").and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit('/').next()).and_then(|v| v.parse().ok()).unwrap_or(0);
    Ok((r.body_mut().with_config().limit(80 << 20).read_to_vec().map_err(offline)?, total))
}

pub fn unescape(s: &str) -> String {
    let b = s.as_bytes(); let mut out = Vec::with_capacity(b.len()); let mut i = 0;
    while i < b.len() {
        let hex = if b[i] == b'%' { s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) } else { None };
        match hex { Some(c) => { out.push(c); i += 3; } None => { out.push(b[i]); i += 1; } }
    }
    String::from_utf8_lossy(&out).into_owned()
}
