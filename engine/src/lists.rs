//! Boils YouTube's very large list answers down to the few fields Dew shows.
use serde_json::{json, Value};
use std::collections::HashSet;

fn text(v: &Value) -> String {
    if let Some(s) = v["simpleText"].as_str().or_else(|| v["content"].as_str()) { return s.into(); }
    v["runs"].as_array().into_iter().flatten().filter_map(|r| r["text"].as_str()).collect()
}
fn or(a: String, b: impl FnOnce() -> String) -> String { if a.is_empty() { b() } else { a } }

/// The first string under `key`, at any depth, that passes the test.
fn seek<'a>(v: &'a Value, key: &str, ok: &dyn Fn(&str) -> bool) -> Option<&'a str> {
    match v {
        Value::Object(o) => o.get(key).and_then(Value::as_str).filter(|s| ok(s)).or_else(|| o.values().find_map(|x| seek(x, key, ok))),
        Value::Array(a) => a.iter().find_map(|x| seek(x, key, ok)),
        _ => None,
    }
}
fn is_clock(s: &str) -> bool { s.contains(':') && s.bytes().all(|c| c.is_ascii_digit() || c == b':') }
fn is_channel(s: &str) -> bool { s.len() == 24 && s.starts_with("UC") }

#[derive(Default)]
struct Found { seen: HashSet<String>, vids: Vec<Value>, shorts: Vec<Value>, chans: Vec<Value>, more: Option<String> }

impl Found {
    fn add(&mut self, v: Value) {
        let (id, title) = (v["id"].as_str().unwrap_or(""), v["title"].as_str().unwrap_or(""));
        if !id.is_empty() && !title.is_empty() && self.seen.insert(id.to_string()) { self.vids.push(v); }
    }

    fn walk(&mut self, v: &Value) {
        let o = match v { Value::Array(a) => { a.iter().for_each(|x| self.walk(x)); return; } Value::Object(o) => o, _ => return };
        if let Some(v) = o.get("videoRenderer") {
            let by = if v["ownerText"].is_object() { &v["ownerText"] } else { &v["longBylineText"] };
            let by = &by["runs"][0];
            self.add(json!({ "id": v["videoId"], "title": text(&v["title"]), "channel": by["text"].as_str().unwrap_or(""), "channelId": by["navigationEndpoint"]["browseEndpoint"]["browseId"],
                "len": text(&v["lengthText"]), "live": v["lengthText"].is_null(), "views": or(text(&v["shortViewCountText"]), || text(&v["viewCountText"])), "age": text(&v["publishedTimeText"]) }));
        } else if let Some(l) = o.get("lockupViewModel") {
            if l["contentType"] != "LOCKUP_CONTENT_TYPE_VIDEO" { return; }
            let m = &l["metadata"]["lockupMetadataViewModel"];
            let (mut channel, mut views, mut age) = (String::new(), String::new(), String::new());
            for p in m["metadata"]["contentMetadataViewModel"]["metadataRows"].as_array().into_iter().flatten().flat_map(|r| r["metadataParts"].as_array().into_iter().flatten()) {
                let (t, a) = (text(&p["text"]), p["accessibilityLabel"].as_str().unwrap_or(""));
                let counts = |s: &str| s.contains("view") || s.contains("watching");
                if t.is_empty() { continue; }
                if counts(&t) || counts(a) { if views.is_empty() { views = if counts(&t) { t } else { t + " views" }; } }
                else if t.ends_with(" ago") { if age.is_empty() { age = t; } }
                else if channel.is_empty() { channel = t; }
            }
            let pic = &l["contentImage"];
            self.add(json!({ "id": l["contentId"], "title": text(&m["title"]), "channel": channel, "channelId": seek(&m["image"], "browseId", &is_channel), "len": seek(pic, "text", &is_clock).unwrap_or(""),
                "live": seek(pic, "badgeStyle", &|s| s.contains("LIVE")).is_some(), "views": views, "age": age }));
        } else if let Some(l) = o.get("shortsLockupViewModel") {
            let id = seek(&l["onTap"], "videoId", &|s| s.len() == 11).unwrap_or("");
            let title = text(&l["overlayMetadata"]["primaryText"]);
            if !id.is_empty() && !title.is_empty() && self.seen.insert(id.to_string()) { self.shorts.push(json!({ "id": id, "title": title, "views": text(&l["overlayMetadata"]["secondaryText"]) })); }
        } else if let Some(c) = o.get("channelRenderer") {
            let pic = c["thumbnail"]["thumbnails"].as_array().and_then(|a| a.last()).and_then(|t| t["url"].as_str()).unwrap_or("");
            self.chans.push(json!({ "id": c["channelId"], "name": text(&c["title"]), "avatar": if pic.starts_with("//") { format!("https:{pic}") } else { pic.into() }, "note": text(&c["videoCountText"]) }));
        } else if let Some(c) = o.get("continuationItemRenderer") {
            if self.more.is_none() { self.more = seek(c, "token", &|s| s.len() > 10).map(String::from); }
        } else {
            for (k, x) in o { if k != "topbar" && k != "frameworkUpdates" && k != "engagementPanels" { self.walk(x); } }
        }
    }
}

pub fn read(body: &[u8]) -> Option<String> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let mut f = Found::default();
    f.walk(&v);
    let c = &v["metadata"]["channelMetadataRenderer"];
    let avatar = c["avatar"]["thumbnails"].as_array().and_then(|a| a.last()).map(|t| t["url"].clone());
    Some(json!({ "vids": f.vids, "shorts": f.shorts, "chans": f.chans, "more": f.more, "name": c["title"], "avatar": avatar }).to_string())
}
