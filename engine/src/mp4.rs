//! Joins separate fragmented MP4 tracks into one ordinary MP4 that any player can open.
//! Samples are copied untouched: nothing is re-encoded.
use crate::{Fail, Res};
use std::{fs::File, io::{BufWriter, Read, Seek, SeekFrom, Write}, path::{Path, PathBuf}};

fn damaged() -> Fail { Fail::new(502, "The downloaded video is damaged. Try it again.") }

#[derive(Clone, Copy)]
struct Bx { kind: [u8; 4], start: usize, body: usize, end: usize }
struct Chunk { pos: u64, bytes: u64, count: u32, time: f64, track: usize, out: u64 }
struct Sample { dur: u32, size: u32, cto: i32, sync: bool }
struct Track { file: File, moov: Vec<u8>, scale: u32, def: [u32; 3], video: bool, samples: Vec<Sample>, chunks: Vec<Chunk>, total: u64 }

fn u32_at(b: &[u8], i: usize) -> Res<u32> { b.get(i..i + 4).map(|s| u32::from_be_bytes(s.try_into().unwrap())).ok_or_else(damaged) }
fn u64_at(b: &[u8], i: usize) -> Res<u64> { Ok((u32_at(b, i)? as u64) << 32 | u32_at(b, i + 4)? as u64) }

fn boxes(b: &[u8], mut from: usize, to: usize) -> Res<Vec<Bx>> {
    let mut l = vec![];
    while from + 8 <= to {
        let (mut size, mut head) = (u32_at(b, from)? as usize, 8);
        if size == 1 { size = u64_at(b, from + 8)? as usize; head = 16; }
        if size == 0 { size = to - from; }
        if size < head || size > to - from { return Err(damaged()); }
        l.push(Bx { kind: b[from + 4..from + 8].try_into().unwrap(), start: from, body: from + head, end: from + size });
        from += size;
    }
    Ok(l)
}

fn find(b: &[u8], path: &[&[u8; 4]]) -> Res<Bx> {
    let (mut from, mut to, mut at) = (0, b.len(), None);
    for p in path { let x = boxes(b, from, to)?.into_iter().find(|x| &x.kind == *p).ok_or_else(damaged)?; from = x.body; to = x.end; at = Some(x); }
    at.ok_or_else(damaged)
}
const MDIA: [&[u8; 4]; 3] = [b"moov", b"trak", b"mdia"];
const MINF: [&[u8; 4]; 4] = [b"moov", b"trak", b"mdia", b"minf"];
fn copy(b: &[u8], x: Bx) -> Vec<u8> { b[x.start..x.end].to_vec() }

fn read_at(f: &mut File, pos: u64, len: u64) -> Res<Vec<u8>> {
    let mut b = vec![0; len as usize];
    f.seek(SeekFrom::Start(pos))?;
    f.read_exact(&mut b).map_err(|_| damaged())?;
    Ok(b)
}

fn open(path: &Path, track: usize, stop: &dyn Fn() -> bool) -> Res<Track> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    let mut t = Track { file: file.try_clone()?, moov: vec![], scale: 1, def: [0; 3], video: false, samples: vec![], chunks: vec![], total: 0 };
    let mut pos = 0;
    while pos + 8 <= len {
        if stop() { return Err(Fail::new(499, "Stopped")); }
        let h = read_at(&mut file, pos, 16.min(len - pos))?;
        let size = match u32_at(&h, 0)? { 0 => len - pos, 1 => u64_at(&h, 8)?, n => n as u64 };
        if size < 8 || size > len - pos { return Err(damaged()); }
        match &h[4..8] { b"moov" => header(&mut t, read_at(&mut file, pos, size)?)?, b"moof" => fragment(&mut t, &read_at(&mut file, pos, size)?, pos, track)?, _ => {} }
        pos += size;
    }
    if t.moov.is_empty() || t.samples.is_empty() { return Err(damaged()); }
    Ok(t)
}

fn header(t: &mut Track, m: Vec<u8>) -> Res<()> {
    let md = find(&m, &[MDIA[0], MDIA[1], MDIA[2], b"mdhd"])?;
    t.scale = u32_at(&m, md.body + if m[md.body] == 1 { 20 } else { 12 })?.max(1);
    let hd = find(&m, &[MDIA[0], MDIA[1], MDIA[2], b"hdlr"])?;
    t.video = m.get(hd.body + 8..hd.body + 12) == Some(b"vide");
    if let Ok(x) = find(&m, &[b"moov", b"mvex", b"trex"]) { for i in 0..3 { t.def[i] = u32_at(&m, x.body + 12 + i * 4)?; } }
    t.moov = m;
    Ok(())
}

fn fragment(t: &mut Track, m: &[u8], moof: u64, track: usize) -> Res<()> {
    if t.moov.is_empty() { return Err(damaged()); }
    for traf in boxes(m, 8, m.len())?.into_iter().filter(|x| &x.kind == b"traf") {
        let ([mut dur, mut size, mut flags], mut start, mut next) = (t.def, moof, None);
        for x in boxes(m, traf.body, traf.end)? {
            let mut p = x.body;
            let take = |p: &mut usize| -> Res<u32> { let v = u32_at(m, *p)?; *p += 4; Ok(v) };
            if &x.kind == b"tfhd" {
                let f = take(&mut p)?; p += 4;
                if f & 1 != 0 { start = u64_at(m, p)?; p += 8; }
                if f & 2 != 0 { p += 4; }
                if f & 8 != 0 { dur = take(&mut p)?; }
                if f & 16 != 0 { size = take(&mut p)?; }
                if f & 32 != 0 { flags = take(&mut p)?; }
            } else if &x.kind == b"trun" {
                let f = take(&mut p)?; let n = take(&mut p)?;
                let mut data = next.unwrap_or(start);
                if f & 1 != 0 { data = start.wrapping_add_signed(take(&mut p)? as i32 as i64); }
                let first = if f & 4 != 0 { Some(take(&mut p)?) } else { None };
                let mut c = Chunk { pos: data, bytes: 0, count: n, time: t.total as f64 / t.scale as f64, track, out: 0 };
                for i in 0..n {
                    let d = if f & 0x100 != 0 { take(&mut p)? } else { dur };
                    let s = if f & 0x200 != 0 { take(&mut p)? } else { size };
                    let g = if f & 0x400 != 0 { take(&mut p)? } else if let (0, Some(g)) = (i, first) { g } else { flags };
                    let o = if f & 0x800 != 0 { take(&mut p)? as i32 } else { 0 };
                    t.samples.push(Sample { dur: d, size: s, cto: o, sync: g & 0x10000 == 0 });
                    t.total += d as u64; c.bytes += s as u64;
                }
                next = Some(data + c.bytes);
                if n > 0 { t.chunks.push(c); }
            }
        }
    }
    Ok(())
}

fn ints(v: &[u32]) -> Vec<u8> { v.iter().flat_map(|x| x.to_be_bytes()).collect() }
fn make(kind: &[u8; 4], parts: &[Vec<u8>]) -> Vec<u8> {
    let mut w = ints(&[8 + parts.iter().map(|p| p.len() as u32).sum::<u32>()]); w.extend(kind);
    for p in parts { w.extend(p); }
    w
}
fn runs(kind: &[u8; 4], version: u32, v: impl Iterator<Item = u32>) -> Vec<u8> {
    let mut l: Vec<(u32, u32)> = vec![];
    for x in v { match l.last_mut() { Some(r) if r.1 == x => r.0 += 1, _ => l.push((1, x)) } }
    make(kind, &[ints(&[version << 24, l.len() as u32]), l.iter().flat_map(|r| ints(&[r.0, r.1])).collect()])
}
fn put(b: &mut [u8], i: usize, v: u32) -> Res<()> { b.get_mut(i..i + 4).ok_or_else(damaged)?.copy_from_slice(&v.to_be_bytes()); Ok(()) }

const SCALE: u64 = 1000;
fn length(t: &Track) -> u32 { (t.total * SCALE / t.scale as u64) as u32 }

fn trak(t: &Track, id: u32) -> Res<Vec<u8>> {
    let m = &t.moov;
    let mut tk = copy(m, find(m, &[b"moov", b"trak", b"tkhd"])?);
    let v1 = tk[8] == 1;
    put(&mut tk, if v1 { 28 } else { 20 }, id)?;
    if v1 { put(&mut tk, 36, 0)?; put(&mut tk, 40, length(t))?; } else { put(&mut tk, 28, length(t))?; }
    tk[11] |= 3;
    let mut md = copy(m, find(m, &[MDIA[0], MDIA[1], MDIA[2], b"mdhd"])?);
    if md[8] == 1 { put(&mut md, 32, (t.total >> 32) as u32)?; put(&mut md, 36, t.total as u32)?; } else { put(&mut md, 24, t.total as u32)?; }

    let s = &t.samples;
    let mut stbl = vec![copy(m, find(m, &[MINF[0], MINF[1], MINF[2], MINF[3], b"stbl", b"stsd"])?), runs(b"stts", 0, s.iter().map(|x| x.dur))];
    if s.iter().any(|x| x.cto != 0) { stbl.push(runs(b"ctts", s.iter().any(|x| x.cto < 0) as u32, s.iter().map(|x| x.cto as u32))); }
    if t.video && s.iter().any(|x| !x.sync) {
        let keys: Vec<u32> = s.iter().enumerate().filter(|(_, x)| x.sync).map(|(i, _)| i as u32 + 1).collect();
        stbl.push(make(b"stss", &[ints(&[0, keys.len() as u32]), ints(&keys)]));
    }
    let (mut sc, mut last) = (vec![], 0);
    for (i, c) in t.chunks.iter().enumerate() { if c.count != last { last = c.count; sc.push([i as u32 + 1, last, 1]); } }
    stbl.push(make(b"stsc", &[ints(&[0, sc.len() as u32]), ints(sc.as_flattened())]));
    stbl.push(make(b"stsz", &[ints(&[0, 0, s.len() as u32]), s.iter().flat_map(|x| x.size.to_be_bytes()).collect()]));
    stbl.push(make(b"co64", &[ints(&[0, t.chunks.len() as u32]), t.chunks.iter().flat_map(|c| c.out.to_be_bytes()).collect()]));

    let mi = find(m, &MINF)?;
    let mut minf: Vec<Vec<u8>> = boxes(m, mi.body, mi.end)?.into_iter().filter(|x| &x.kind != b"stbl").map(|x| copy(m, x)).collect();
    minf.push(make(b"stbl", &stbl));
    let mut parts = vec![tk];
    let shift = if t.video { s[0].cto.max(0) as u32 } else { 0 };
    if shift > 0 { parts.push(make(b"edts", &[make(b"elst", &[ints(&[0, 1, length(t), shift, 0x10000])])])); }
    parts.push(make(b"mdia", &[md, copy(m, find(m, &[MDIA[0], MDIA[1], MDIA[2], b"hdlr"])?), make(b"minf", &minf)]));
    Ok(make(b"trak", &parts))
}

fn moov(ts: &[Track]) -> Res<Vec<u8>> {
    let dur = ts.iter().map(length).max().unwrap_or(0);
    let mut parts = vec![make(b"mvhd", &[ints(&[0, 0, 0, SCALE as u32, dur, 0x10000, 0x0100_0000, 0, 0, 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x4000_0000, 0, 0, 0, 0, 0, 0, ts.len() as u32 + 1])])];
    for (i, t) in ts.iter().enumerate() { parts.push(trak(t, i as u32 + 1)?); }
    Ok(make(b"moov", &parts))
}

pub fn join(inputs: &[PathBuf], output: &Path, stop: &dyn Fn() -> bool) -> Res<()> {
    let mut ts = inputs.iter().enumerate().map(|(i, p)| open(p, i, stop)).collect::<Res<Vec<_>>>()?;
    let mut order: Vec<(usize, usize, f64)> = ts.iter().flat_map(|t| t.chunks.iter().enumerate().map(|(i, c)| (c.track, i, c.time))).collect();
    order.sort_by(|a, b| a.2.total_cmp(&b.2));
    let brand: &[u8] = if ts.iter().any(|t| t.video) { b"isom" } else { b"M4A " };
    let ftyp = make(b"ftyp", &[brand.to_vec(), ints(&[512]), b"isomiso2mp41".to_vec()]);
    // Offsets are fixed-width, so the header's size is known before they are.
    let mut at = (ftyp.len() + moov(&ts)?.len() + 16) as u64;
    let begin = at;
    for &(t, c, _) in &order { let c = &mut ts[t].chunks[c]; c.out = at; at += c.bytes; }
    let mut o = BufWriter::with_capacity(1 << 20, File::create(output)?);
    o.write_all(&ftyp)?; o.write_all(&moov(&ts)?)?;
    o.write_all(&ints(&[1]))?; o.write_all(b"mdat")?; o.write_all(&(at - begin + 16).to_be_bytes())?;
    for (t, c, _) in order {
        if stop() { return Err(Fail::new(499, "Stopped")); }
        let (pos, bytes) = (ts[t].chunks[c].pos, ts[t].chunks[c].bytes);
        ts[t].file.seek(SeekFrom::Start(pos))?;
        if std::io::copy(&mut (&mut ts[t].file).take(bytes), &mut o)? != bytes { return Err(damaged()); }
    }
    o.flush()?;
    Ok(())
}
