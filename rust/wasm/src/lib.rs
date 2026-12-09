//! WebAssembly entry points for the browser worker. Plain `extern "C"`
//! exports over linear memory, so no bindgen step is needed:
//!
//! 1. `alloc_bytes(len)` a buffer, copy a character's data file into it and pass it
//!    to `set_glyphs(slot, ptr, len)`, which takes ownership.
//! 2. Write the drawing as f32 (x, y) pairs, with a NaN pair between strokes,
//!    and call `score(slot, ptr, len, out)` to fill one f32 per font.

use fontsketch_core::{normalize, resample_strokes, score_all, GlyphFile, Pt, N_POINTS};
use std::cell::RefCell;

thread_local! {
    static FILES: RefCell<Vec<Option<Vec<u8>>>> = const { RefCell::new(Vec::new()) };
    static LAST_QUERY: RefCell<Vec<Pt>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn alloc_bytes(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len);
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` must come from `alloc_bytes(len)` and not have been handed to `set_glyphs`.
#[no_mangle]
pub unsafe extern "C" fn free_bytes(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

#[no_mangle]
pub extern "C" fn points_per_glyph() -> u32 {
    N_POINTS as u32
}

/// Stores a character's data file in `slot`. Returns its font count, or 0 when
/// the file is malformed (it is still stored, and scores as all-absent).
///
/// # Safety
/// `ptr` must come from `alloc_bytes(len)` with all `len` bytes written.
#[no_mangle]
pub unsafe extern "C" fn set_glyphs(slot: u32, ptr: *mut u8, len: usize) -> u32 {
    let bytes = Vec::from_raw_parts(ptr, len, len);
    let count = GlyphFile::parse(&bytes).map_or(0, |f| f.count);
    FILES.with(|files| {
        let mut files = files.borrow_mut();
        let slot = slot as usize;
        if files.len() <= slot {
            files.resize_with(slot + 1, || None);
        }
        files[slot] = Some(bytes);
    });
    count as u32
}

fn read_strokes(data: &[f32]) -> Vec<Vec<Pt>> {
    let mut strokes = vec![Vec::new()];
    for pair in data.chunks_exact(2) {
        if pair[0].is_nan() {
            if !strokes.last().unwrap().is_empty() {
                strokes.push(Vec::new());
            }
        } else {
            strokes.last_mut().unwrap().push((pair[0], pair[1]));
        }
    }
    strokes.retain(|s| !s.is_empty());
    strokes
}

/// Scores the drawing against every font for the character in `slot`, writing
/// one f32 per font to `out` (lower is closer; absent glyphs are +inf).
/// Returns the font count, or 0 when the slot is empty or there is no drawing.
///
/// # Safety
/// `strokes` must point to `len` f32s and `out` to room for the font count.
#[no_mangle]
pub unsafe extern "C" fn score(slot: u32, strokes: *const f32, len: usize, out: *mut f32) -> u32 {
    let strokes = read_strokes(std::slice::from_raw_parts(strokes, len));
    if strokes.is_empty() {
        return 0;
    }
    let points = resample_strokes(&strokes, N_POINTS);
    let mut shown = points.clone();
    normalize(&mut shown);
    LAST_QUERY.with(|q| *q.borrow_mut() = shown);
    FILES.with(|files| {
        let files = files.borrow();
        let Some(Some(bytes)) = files.get(slot as usize) else { return 0 };
        let Some(file) = GlyphFile::parse(bytes) else { return 0 };
        let scores = score_all(&file, &points);
        std::slice::from_raw_parts_mut(out, scores.len()).copy_from_slice(&scores);
        scores.len() as u32
    })
}

/// Writes the last scored drawing, resampled and normalised, as `N_POINTS`
/// (x, y) f32 pairs, for drawing the comparison overlay.
///
/// # Safety
/// `out` must have room for `2 * N_POINTS` f32s.
#[no_mangle]
pub unsafe extern "C" fn last_query(out: *mut f32) -> u32 {
    LAST_QUERY.with(|q| {
        let q = q.borrow();
        let out = std::slice::from_raw_parts_mut(out, q.len() * 2);
        for (i, &(x, y)) in q.iter().enumerate() {
            out[2 * i] = x;
            out[2 * i + 1] = y;
        }
        q.len() as u32
    })
}
