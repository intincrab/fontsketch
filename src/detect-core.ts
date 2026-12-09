// Recognises which character a drawing is, by scoring it against the
// reference set (refs.bin, built by scripts/build-refs.mjs) with the wasm
// matcher. Shared by the worker and scripts/test-detect.mjs, so the page and
// the test measure the same thing.

export interface DetectExports {
  memory: WebAssembly.Memory;
  alloc_bytes(len: number): number;
  free_bytes(ptr: number, len: number): void;
  set_glyphs(slot: number, ptr: number, len: number): number;
  score(slot: number, strokes: number, len: number, out: number): number;
}

export interface Refs {
  /** Indices (in fonts.json) of the reference fonts. */
  fonts: number[];
  /** Scratch space in wasm memory for one score per reference font. */
  out: number;
}

export interface Guess {
  char: string;
  /** Mean distance to the closest reference fonts; lower is closer. */
  score: number;
}

/** Reference glyph files live in wasm slots from here on, one per character. */
export const REF_SLOT = 100;
/** A character's score is the mean of its closest few reference fonts. */
const BEST_OF = 3;

/** Splits refs.bin into one glyph file per character and hands each to wasm. */
export function loadRefs(wasm: DetectExports, bytes: Uint8Array): Refs {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chars = view.getUint32(0, true);
  const count = view.getUint32(4, true);
  const fonts = Array.from({ length: count }, (_, k) => view.getUint32(8 + 4 * k, true));
  let off = 8 + 4 * count;
  for (let c = 0; c < chars; c++) {
    const npts = view.getUint32(off + 4, true);
    const len = 8 + count + count * npts * 2;
    const ptr = wasm.alloc_bytes(len);
    new Uint8Array(wasm.memory.buffer, ptr, len).set(bytes.subarray(off, off + len));
    wasm.set_glyphs(REF_SLOT + c, ptr, len);
    off += len;
  }
  return { fonts, out: wasm.alloc_bytes(count * 4) };
}

/**
 * Ranks every character by how close the drawing (f32 x, y pairs with NaN
 * pairs between strokes) is to it. Closest first.
 */
export function detect(wasm: DetectExports, refs: Refs, chars: string, strokes: Float32Array): Guess[] {
  const ptr = wasm.alloc_bytes(strokes.length * 4);
  new Float32Array(wasm.memory.buffer, ptr, strokes.length).set(strokes);
  const ranked: Guess[] = [];
  for (let c = 0; c < chars.length; c++) {
    const n = wasm.score(REF_SLOT + c, ptr, strokes.length, refs.out);
    const best = Array.from(new Float32Array(wasm.memory.buffer, refs.out, n))
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
      .slice(0, BEST_OF);
    if (best.length) ranked.push({ char: chars[c], score: best.reduce((a, b) => a + b, 0) / best.length });
  }
  wasm.free_bytes(ptr, strokes.length * 4);
  return ranked.sort((a, b) => a.score - b.score);
}
