//! Builds the glyph data the web app searches, then measures accuracy.
//!
//! usage: fontsketch-prep <fonts-cache dir> <output dir> [latin|deva]
//!
//! For every family in fonts-cache/manifest.json and every character of the
//! script (`LATIN` unless `deva` is given): render the glyph, thin it to a one-pixel skeleton, trim short
//! thinning spurs, sample `N_POINTS` points along it and write one file per
//! character (layout in `fontsketch_core::GlyphFile`) plus fonts.json.

use ab_glyph::{Font, FontRef, PxScale};
use fontsketch_core::{
    encode, farthest_point_sample, normalize, score_all, GlyphFile, Pt, GLYPH_BYTES, N_POINTS,
};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use std::time::Instant;

/// The characters of one writing system and what the build needs to know
/// about them.
struct Script {
    chars: &'static str,
    /// Characters whose full skeletons are kept for the accuracy test.
    eval: &'static str,
    /// Telling characters: fonts with the same skeletons for all of them are duplicates.
    sig: &'static str,
    /// Where stroke thickness is measured, first one the font has.
    stroke: &'static [char],
    /// A font needs at least `min_core` of the characters in `core` (char
    /// positions) to be useful.
    core: std::ops::Range<usize>,
    min_core: usize,
}

const LATIN: Script = Script {
    chars: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&",
    eval: "agRekyQf&3",
    sig: "aegRQ&",
    stroke: &['n', 'o', 'H'],
    core: 0..26,
    min_core: 20,
};

/// Devanagari: the eleven vowels, thirty-three consonants and ten digits that
/// stand alone (conjuncts need text shaping, which this build does not do).
const DEVA: Script = Script {
    chars: "अआइईउऊऋएऐओऔकखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह०१२३४५६७८९",
    eval: "अकघझणधभशह५",
    sig: "अकगझणह",
    stroke: &['न', 'क', 'ब'],
    core: 11..44,
    min_core: 30,
};

/// Position of a character in a script's list (not its byte offset).
fn char_pos(chars: &str, c: char) -> usize {
    chars.chars().position(|x| x == c).unwrap()
}
/// Longest side of a rendered glyph, in pixels.
const RENDER_PX: f32 = 128.0;
const PAD: usize = 2;

#[derive(Deserialize)]
struct ManifestEntry {
    id: String,
    family: String,
    category: String,
    weight: u32,
    /// "normal" or "italic"; manifests from before italics have none.
    #[serde(default = "upright")]
    style: String,
    popularity: u32,
    file: String,
    /// Where a font outside Google Fonts comes from ("codeberg"), with its
    /// project page and a download link. Absent for Google Fonts.
    #[serde(default)]
    source: Option<String>,
    #[serde(default)]
    link: Option<String>,
    #[serde(default)]
    download: Option<String>,
}

fn upright() -> String {
    "normal".to_string()
}

#[derive(Serialize)]
struct FontOut {
    id: String,
    family: String,
    category: String,
    weight: u32,
    style: String,
    popularity: u32,
    /// Stroke thickness relative to letter size (from "n", else "o"/"H").
    stroke: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    link: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    download: Option<String>,
}

#[derive(Serialize)]
struct Index {
    chars: String,
    points: usize,
    fonts: Vec<FontOut>,
}

struct Rendered {
    /// Encoded sample per char (None when the font lacks it).
    glyphs: Vec<Option<Vec<u8>>>,
    /// Normalised full skeleton clouds for the script's eval characters.
    eval: Vec<Option<Vec<Pt>>>,
    stroke: f32,
}

struct Bitmap {
    w: usize,
    h: usize,
    px: Vec<u8>,
}

impl Bitmap {
    #[inline]
    fn get(&self, x: usize, y: usize) -> u8 {
        self.px[y * self.w + x]
    }
    fn count(&self) -> usize {
        self.px.iter().filter(|&&p| p != 0).count()
    }
}

fn render(font: &FontRef, c: char) -> Option<Bitmap> {
    let id = font.glyph_id(c);
    if id.0 == 0 {
        return None;
    }
    let probe = font.outline_glyph(id.with_scale(PxScale::from(100.0)))?;
    let b = probe.px_bounds();
    let side = b.width().max(b.height());
    if side < 1.0 {
        return None;
    }
    let scale = 100.0 * RENDER_PX / side;
    let og = font.outline_glyph(id.with_scale(PxScale::from(scale)))?;
    let b = og.px_bounds();
    let w = b.width().ceil() as usize + 2 * PAD + 1;
    let h = b.height().ceil() as usize + 2 * PAD + 1;
    let mut px = vec![0u8; w * h];
    og.draw(|x, y, cov| {
        if cov > 0.35 {
            let (x, y) = (x as usize + PAD, y as usize + PAD);
            if x < w - 1 && y < h - 1 {
                px[y * w + x] = 1;
            }
        }
    });
    let bm = Bitmap { w, h, px };
    if bm.count() < 4 {
        return None;
    }
    Some(bm)
}

/// Neighbours in Zhang-Suen order: N, NE, E, SE, S, SW, W, NW.
const NB: [(isize, isize); 8] = [(0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1)];

fn thin(bm: &mut Bitmap) {
    let (w, h) = (bm.w, bm.h);
    let mut remove = Vec::new();
    loop {
        let mut changed = false;
        for step in 0..2 {
            remove.clear();
            for y in 1..h - 1 {
                for x in 1..w - 1 {
                    if bm.get(x, y) == 0 {
                        continue;
                    }
                    let p: [u8; 8] = NB.map(|(dx, dy)| {
                        bm.get((x as isize + dx) as usize, (y as isize + dy) as usize)
                    });
                    let b: u8 = p.iter().sum();
                    if !(2..=6).contains(&b) {
                        continue;
                    }
                    let a = (0..8).filter(|&i| p[i] == 0 && p[(i + 1) % 8] == 1).count();
                    if a != 1 {
                        continue;
                    }
                    let (n, e, s, wv) = (p[0], p[2], p[4], p[6]);
                    let ok = if step == 0 {
                        n * e * s == 0 && e * s * wv == 0
                    } else {
                        n * e * wv == 0 && n * s * wv == 0
                    };
                    if ok {
                        remove.push(y * w + x);
                    }
                }
            }
            for &i in &remove {
                bm.px[i] = 0;
            }
            changed |= !remove.is_empty();
        }
        if !changed {
            break;
        }
    }
}

fn neighbours(bm: &Bitmap, i: usize) -> impl Iterator<Item = usize> + '_ {
    let (x, y) = ((i % bm.w) as isize, (i / bm.w) as isize);
    NB.iter().filter_map(move |&(dx, dy)| {
        let (nx, ny) = (x + dx, y + dy);
        if nx < 0 || ny < 0 || nx >= bm.w as isize || ny >= bm.h as isize {
            return None;
        }
        let j = ny as usize * bm.w + nx as usize;
        (bm.px[j] != 0).then_some(j)
    })
}

/// Removes branches of at most `max_len` pixels that run from an end point to
/// a junction: the stubs thinning leaves at the corners of thick strokes.
fn prune_spurs(bm: &mut Bitmap, max_len: usize) {
    let ends: Vec<usize> = (0..bm.px.len())
        .filter(|&i| bm.px[i] != 0 && neighbours(bm, i).count() == 1)
        .collect();
    for end in ends {
        if bm.px[end] == 0 {
            continue;
        }
        let mut path = vec![end];
        let mut cur = end;
        loop {
            let next: Vec<usize> = neighbours(bm, cur).filter(|j| !path.contains(j)).collect();
            if next.len() != 1 {
                break;
            }
            let nx = next[0];
            if neighbours(bm, nx).count() >= 3 {
                if path.len() <= max_len {
                    for &p in &path {
                        bm.px[p] = 0;
                    }
                }
                break;
            }
            path.push(nx);
            cur = nx;
            if path.len() > max_len {
                break;
            }
        }
    }
}

/// Skeleton of a glyph as a normalised cloud, plus stroke width in pixels.
fn skeleton(font: &FontRef, c: char) -> Option<(Vec<Pt>, f32, f32)> {
    let mut bm = render(font, c)?;
    let ink = bm.count() as f32;
    let side = bm.w.max(bm.h) as f32;
    thin(&mut bm);
    let bones = bm.count().max(1) as f32;
    let stroke_px = ink / bones;
    prune_spurs(&mut bm, (stroke_px.round() as usize).clamp(2, 14));
    let mut cloud: Vec<Pt> = (0..bm.px.len())
        .filter(|&i| bm.px[i] != 0)
        .map(|i| ((i % bm.w) as f32 + 0.5, (i / bm.w) as f32 + 0.5))
        .collect();
    if cloud.len() < 3 {
        return None;
    }
    normalize(&mut cloud);
    Some((cloud, stroke_px, stroke_px / side))
}

fn sample(cloud: &[Pt]) -> Vec<u8> {
    let mut pts = farthest_point_sample(cloud, N_POINTS);
    normalize(&mut pts);
    let mut out = Vec::with_capacity(GLYPH_BYTES);
    encode(&pts, &mut out);
    out
}

fn process(path: &Path, script: &Script) -> Option<Rendered> {
    let bytes = std::fs::read(path).ok()?;
    let font = FontRef::try_from_slice(&bytes).ok()?;
    let mut glyphs = Vec::new();
    let mut clouds = std::collections::HashMap::new();
    let mut strokes = std::collections::HashMap::new();
    for c in script.chars.chars() {
        match skeleton(&font, c) {
            Some((cloud, _, rel)) => {
                glyphs.push(Some(sample(&cloud)));
                strokes.insert(c, rel);
                if script.eval.contains(c) {
                    clouds.insert(c, cloud);
                }
            }
            None => glyphs.push(None),
        }
    }
    // Indexed in script.eval order.
    let eval = script.eval.chars().map(|c| clouds.remove(&c)).collect();
    // A font missing most of the script's letters is not useful here.
    if glyphs[script.core.clone()].iter().filter(|g| g.is_some()).count() < script.min_core {
        return None;
    }
    let stroke = script
        .stroke
        .iter()
        .find_map(|c| strokes.get(c).copied())
        .unwrap_or(0.0);
    Some(Rendered { glyphs, eval, stroke })
}

/// Small deterministic PRNG for the accuracy test.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 40) as f32 / (1u64 << 24) as f32
    }
    fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.next()
    }
    fn gauss(&mut self) -> f32 {
        let u = self.next().max(1e-7);
        let v = self.next();
        (-2.0 * u.ln()).sqrt() * (std::f32::consts::TAU * v).cos()
    }
}

/// A rough, hand-drawn-like version of a glyph skeleton: skewed, stretched,
/// rotated, jittered, and sometimes with a bit left out.
fn fake_sketch(cloud: &[Pt], rng: &mut Rng) -> Vec<Pt> {
    let sx = rng.range(0.9, 1.1);
    let sy = rng.range(0.94, 1.06);
    let rot = rng.range(-5.0, 5.0).to_radians();
    let shear = rng.range(-0.08, 0.08);
    let (sin, cos) = rot.sin_cos();
    let hole = (rng.next() < 0.5).then(|| cloud[(rng.next() * cloud.len() as f32) as usize % cloud.len()]);
    let mut out: Vec<Pt> = cloud
        .iter()
        .filter(|p| hole.map_or(true, |h| ((p.0 - h.0).powi(2) + (p.1 - h.1).powi(2)).sqrt() > 0.07))
        .map(|&(x, y)| {
            let (x, y) = ((x - 0.5) * sx + (y - 0.5) * shear, (y - 0.5) * sy);
            let (x, y) = (x * cos - y * sin, x * sin + y * cos);
            (x + 0.5 + rng.gauss() * 0.01, y + 0.5 + rng.gauss() * 0.01)
        })
        .collect();
    out = farthest_point_sample(&out, N_POINTS);
    out
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let script = match args.get(3).map(String::as_str) {
        None | Some("latin") => &LATIN,
        Some("deva") => &DEVA,
        Some(_) => {
            eprintln!("unknown script: use latin or deva");
            std::process::exit(2);
        }
    };
    if args.len() < 3 || args.len() > 4 {
        eprintln!("usage: fontsketch-prep <fonts-cache dir> <output dir> [latin|deva]");
        std::process::exit(2);
    }
    let fonts_dir = Path::new(&args[1]);
    let out_dir = Path::new(&args[2]);
    std::fs::create_dir_all(out_dir).expect("output dir");

    let manifest: Vec<ManifestEntry> = serde_json::from_slice(
        &std::fs::read(fonts_dir.join("manifest.json")).expect("manifest.json"),
    )
    .expect("manifest json");

    let t = Instant::now();
    let rendered: Vec<Option<Rendered>> = manifest
        .par_iter()
        .map(|m| process(&fonts_dir.join(&m.file), script))
        .collect();
    println!("rendered {} families in {:.1}s", manifest.len(), t.elapsed().as_secs_f32());

    // Keep usable fonts, dropping exact duplicates (same skeleton for a set of
    // telling letters) in favour of the more popular family listed first.
    let sig_idx: Vec<usize> = script.sig.chars().map(|c| char_pos(script.chars, c)).collect();
    let mut seen = HashSet::new();
    let mut kept: Vec<(&ManifestEntry, Rendered)> = Vec::new();
    let (mut unusable, mut dupes) = (0, 0);
    for (m, r) in manifest.iter().zip(rendered) {
        let Some(r) = r else {
            unusable += 1;
            continue;
        };
        let sig: Vec<u8> = sig_idx
            .iter()
            .flat_map(|&i| r.glyphs[i].clone().unwrap_or_default())
            .collect();
        if !seen.insert(sig) {
            dupes += 1;
            continue;
        }
        kept.push((m, r));
    }
    println!("kept {} (unusable {unusable}, duplicates {dupes})", kept.len());

    let count = kept.len();
    let mut files: Vec<Vec<u8>> = Vec::new();
    for (ci, c) in script.chars.chars().enumerate() {
        let mut buf = Vec::with_capacity(8 + count * (1 + GLYPH_BYTES));
        buf.extend_from_slice(&(count as u32).to_le_bytes());
        buf.extend_from_slice(&(N_POINTS as u32).to_le_bytes());
        for (_, r) in &kept {
            buf.push(r.glyphs[ci].is_some() as u8);
        }
        for (_, r) in &kept {
            match &r.glyphs[ci] {
                Some(g) => buf.extend_from_slice(g),
                None => buf.extend(std::iter::repeat(0).take(GLYPH_BYTES)),
            }
        }
        std::fs::write(out_dir.join(format!("u{:04x}.bin", c as u32)), &buf).expect("write");
        files.push(buf);
    }
    let index = Index {
        chars: script.chars.to_string(),
        points: N_POINTS,
        fonts: kept
            .iter()
            .map(|(m, r)| FontOut {
                id: m.id.clone(),
                family: m.family.clone(),
                category: m.category.clone(),
                weight: m.weight,
                style: m.style.clone(),
                popularity: m.popularity,
                stroke: (r.stroke * 1000.0).round() / 1000.0,
                source: m.source.clone(),
                link: m.link.clone(),
                download: m.download.clone(),
            })
            .collect(),
    };
    std::fs::write(out_dir.join("fonts.json"), serde_json::to_vec(&index).unwrap()).unwrap();
    println!("wrote {} files of {} KB", script.chars.chars().count(), files[0].len() / 1024);

    // Accuracy: sketch-like versions of real glyphs, searched against all.
    let mut rng = Rng(0x9e3779b97f4a7c15);
    let mut ranks = Vec::new();
    let t = Instant::now();
    let mut queries = 0;
    for (ei, c) in script.eval.chars().enumerate() {
        let file = GlyphFile::parse(&files[char_pos(script.chars, c)]).unwrap();
        let mut char_ranks = Vec::new();
        for _ in 0..60 {
            let fi = (rng.next() * count as f32) as usize % count;
            let Some(cloud) = &kept[fi].1.eval[ei] else { continue };
            let sketch = fake_sketch(cloud, &mut rng);
            let scores = score_all(&file, &sketch);
            queries += 1;
            let mine = scores[fi];
            let rank = scores.iter().filter(|&&s| s < mine).count() + 1;
            char_ranks.push(rank);
        }
        char_ranks.sort();
        println!(
            "  {c}: median rank {:>3}, top-10 {:>3.0}%",
            char_ranks[char_ranks.len() / 2],
            100.0 * char_ranks.iter().filter(|&&r| r <= 10).count() as f32 / char_ranks.len() as f32
        );
        ranks.extend(char_ranks);
    }
    let per_query = t.elapsed().as_secs_f32() * 1000.0 / queries as f32;
    ranks.sort();
    let pct = |k: usize| 100.0 * ranks.iter().filter(|&&r| r <= k).count() as f32 / ranks.len() as f32;
    println!(
        "accuracy over {} sketches of {} fonts: top-1 {:.0}%  top-5 {:.0}%  top-20 {:.0}%  median rank {}  ({:.1} ms/search)",
        ranks.len(),
        count,
        pct(1),
        pct(5),
        pct(20),
        ranks[ranks.len() / 2],
        per_query
    );
}
