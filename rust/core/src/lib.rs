//! Shape matching shared by the preprocessor (native) and the browser (wasm).
//!
//! Every letter, whether a font's glyph or a user's drawing, becomes a cloud of
//! `N_POINTS` points along its centre line, normalised so the longest side of
//! its bounding box spans 0..1 and the shorter side is centred. Two clouds are
//! compared with a symmetric chamfer distance: the root-mean-square distance from each
//! point to the nearest point of the other cloud, averaged both ways.

pub const N_POINTS: usize = 96;

/// Horizontal stretches tried for each drawing, so a sketch drawn a little
/// wider or narrower than the font still finds it. The best one counts.
pub const X_STRETCHES: [f32; 3] = [0.88, 1.0, 1.14];

/// Bytes per font per glyph in the data files: `N_POINTS` (x, y) pairs as u8.
pub const GLYPH_BYTES: usize = N_POINTS * 2;

pub type Pt = (f32, f32);

/// Scales and centres points in place: longest bbox side -> 1, centred at 0.5.
pub fn normalize(points: &mut [Pt]) {
    if points.is_empty() {
        return;
    }
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for &(x, y) in points.iter() {
        x0 = x0.min(x);
        y0 = y0.min(y);
        x1 = x1.max(x);
        y1 = y1.max(y);
    }
    let side = (x1 - x0).max(y1 - y0);
    let scale = if side > 1e-6 { 1.0 / side } else { 1.0 };
    let cx = (x0 + x1) * 0.5;
    let cy = (y0 + y1) * 0.5;
    for p in points.iter_mut() {
        p.0 = (p.0 - cx) * scale + 0.5;
        p.1 = (p.1 - cy) * scale + 0.5;
    }
}

/// Picks `n` well-spread points from a cloud (farthest-point sampling),
/// starting from the point nearest the top-left so the result is deterministic.
pub fn farthest_point_sample(cloud: &[Pt], n: usize) -> Vec<Pt> {
    if cloud.is_empty() {
        return Vec::new();
    }
    if cloud.len() <= n {
        let mut out = cloud.to_vec();
        // Repeat points so every glyph has exactly n entries.
        let mut i = 0;
        while out.len() < n {
            out.push(cloud[i % cloud.len()]);
            i += 1;
        }
        return out;
    }
    let start = (0..cloud.len())
        .min_by(|&a, &b| {
            let ka = cloud[a].0 + cloud[a].1;
            let kb = cloud[b].0 + cloud[b].1;
            ka.partial_cmp(&kb).unwrap()
        })
        .unwrap();
    let mut out = Vec::with_capacity(n);
    let mut nearest = vec![f32::MAX; cloud.len()];
    let mut current = start;
    for _ in 0..n {
        out.push(cloud[current]);
        let (cx, cy) = cloud[current];
        let mut best = 0;
        let mut best_d = -1.0;
        for (i, p) in cloud.iter().enumerate() {
            let d = (p.0 - cx) * (p.0 - cx) + (p.1 - cy) * (p.1 - cy);
            if d < nearest[i] {
                nearest[i] = d;
            }
            if nearest[i] > best_d {
                best_d = nearest[i];
                best = i;
            }
        }
        current = best;
    }
    out
}

/// Spreads `n` points evenly by length along a set of strokes (polylines).
/// A stroke that is a single tap still gets one point.
pub fn resample_strokes(strokes: &[Vec<Pt>], n: usize) -> Vec<Pt> {
    let lengths: Vec<f32> = strokes
        .iter()
        .map(|s| s.windows(2).map(|w| dist(w[0], w[1])).sum())
        .collect();
    let total: f32 = lengths.iter().sum();
    let mut out = Vec::with_capacity(n);
    if total < 1e-6 {
        for s in strokes {
            if let Some(&p) = s.first() {
                out.push(p);
            }
        }
        if out.is_empty() {
            return out;
        }
        let first = out.clone();
        while out.len() < n {
            out.push(first[out.len() % first.len()]);
        }
        out.truncate(n);
        return out;
    }
    let step = total / n as f32;
    // Walk all strokes as one path, emitting a point every `step`, starting
    // half a step in so both ends are covered symmetrically.
    let mut next = step * 0.5;
    let mut walked = 0.0;
    for (s, &len) in strokes.iter().zip(&lengths) {
        if s.len() == 1 || len < 1e-6 {
            continue;
        }
        for w in s.windows(2) {
            let seg = dist(w[0], w[1]);
            while next <= walked + seg && out.len() < n {
                let t = if seg > 0.0 { (next - walked) / seg } else { 0.0 };
                out.push((w[0].0 + (w[1].0 - w[0].0) * t, w[0].1 + (w[1].1 - w[0].1) * t));
                next += step;
            }
            walked += seg;
        }
    }
    while out.len() < n {
        let last = *strokes.iter().rev().find_map(|s| s.last()).unwrap();
        out.push(last);
    }
    out
}

#[inline]
fn dist(a: Pt, b: Pt) -> f32 {
    ((a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1)).sqrt()
}

/// Root-mean-square distance from each point of `a` to its nearest point in `b`.
#[inline]
fn directed(a: &[Pt], b: &[Pt]) -> f32 {
    let mut sum = 0.0;
    for &(ax, ay) in a {
        let mut best = f32::MAX;
        for &(bx, by) in b {
            let d = (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
            if d < best {
                best = d;
            }
        }
        sum += best;
    }
    (sum / a.len() as f32).sqrt()
}

/// Symmetric chamfer distance between two normalised clouds (lower = closer).
pub fn chamfer(a: &[Pt], b: &[Pt]) -> f32 {
    (directed(a, b) + directed(b, a)) * 0.5
}

/// The drawing, normalised, in each of the `X_STRETCHES`.
pub fn query_variants(points: &[Pt]) -> Vec<Vec<Pt>> {
    let mut base = points.to_vec();
    normalize(&mut base);
    X_STRETCHES
        .iter()
        .map(|&sx| {
            let mut v: Vec<Pt> = base.iter().map(|&(x, y)| ((x - 0.5) * sx + 0.5, y)).collect();
            normalize(&mut v);
            v
        })
        .collect()
}

/// Best (lowest) distance between a font glyph and any variant of the drawing.
pub fn best_score(variants: &[Vec<Pt>], glyph: &[Pt]) -> f32 {
    variants
        .iter()
        .map(|v| chamfer(v, glyph))
        .fold(f32::MAX, f32::min)
}

pub fn encode(points: &[Pt], out: &mut Vec<u8>) {
    for &(x, y) in points {
        out.push((x.clamp(0.0, 1.0) * 255.0).round() as u8);
        out.push((y.clamp(0.0, 1.0) * 255.0).round() as u8);
    }
}

pub fn decode(bytes: &[u8]) -> Vec<Pt> {
    bytes
        .chunks_exact(2)
        .map(|c| (c[0] as f32 / 255.0, c[1] as f32 / 255.0))
        .collect()
}

/// Data file layout for one character:
///   u32 LE font count, u32 LE points per glyph,
///   one presence byte per font (1 = the font has this glyph),
///   then `GLYPH_BYTES` per font (zeros when absent).
pub struct GlyphFile<'a> {
    pub count: usize,
    pub present: &'a [u8],
    pub glyphs: &'a [u8],
}

impl<'a> GlyphFile<'a> {
    pub fn parse(bytes: &'a [u8]) -> Option<Self> {
        if bytes.len() < 8 {
            return None;
        }
        let count = u32::from_le_bytes(bytes[0..4].try_into().ok()?) as usize;
        let npts = u32::from_le_bytes(bytes[4..8].try_into().ok()?) as usize;
        if npts != N_POINTS || bytes.len() != 8 + count + count * GLYPH_BYTES {
            return None;
        }
        Some(Self {
            count,
            present: &bytes[8..8 + count],
            glyphs: &bytes[8 + count..],
        })
    }

    pub fn glyph(&self, i: usize) -> Option<Vec<Pt>> {
        if self.present[i] == 0 {
            return None;
        }
        Some(decode(&self.glyphs[i * GLYPH_BYTES..(i + 1) * GLYPH_BYTES]))
    }
}

/// Scores every font in a glyph file against a drawing. Absent glyphs get
/// `f32::INFINITY`.
pub fn score_all(file: &GlyphFile, drawing: &[Pt]) -> Vec<f32> {
    let variants = query_variants(drawing);
    let mut glyph = vec![(0.0f32, 0.0f32); N_POINTS];
    (0..file.count)
        .map(|i| {
            if file.present[i] == 0 {
                return f32::INFINITY;
            }
            let raw = &file.glyphs[i * GLYPH_BYTES..(i + 1) * GLYPH_BYTES];
            for (p, c) in glyph.iter_mut().zip(raw.chunks_exact(2)) {
                *p = (c[0] as f32 / 255.0, c[1] as f32 / 255.0);
            }
            best_score(&variants, &glyph)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identical_clouds_score_zero() {
        let pts: Vec<Pt> = (0..N_POINTS).map(|i| (i as f32 / 95.0, (i % 7) as f32 / 6.0)).collect();
        let v = query_variants(&pts);
        let mut g = pts.clone();
        normalize(&mut g);
        assert!(best_score(&v, &g) < 1e-4);
    }

    #[test]
    fn resample_gives_n_points_across_strokes() {
        let strokes = vec![vec![(0.0, 0.0), (1.0, 0.0)], vec![(0.5, 1.0)], vec![(0.0, 1.0), (0.0, 3.0)]];
        let pts = resample_strokes(&strokes, N_POINTS);
        assert_eq!(pts.len(), N_POINTS);
        // Two thirds of the length lies on the third stroke.
        let on_third = pts.iter().filter(|p| p.0 == 0.0 && p.1 >= 1.0).count();
        assert!((60..=68).contains(&on_third), "{on_third}");
    }

    #[test]
    fn normalize_fits_longest_side() {
        let mut pts = vec![(10.0, 10.0), (30.0, 50.0)];
        normalize(&mut pts);
        assert_eq!(pts[0], (0.25, 0.0));
        assert_eq!(pts[1], (0.75, 1.0));
    }
}
