// Measures character recognition against the reference set, using glyphs of
// fonts that are not in it as stand-in drawings, clean and roughened.
// Run after `node scripts/build-refs.mjs`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detect, loadRefs } from '../src/detect-core.ts';

const root = join(import.meta.dirname, '..');
const data = join(root, 'public', 'data');
const index = JSON.parse(readFileSync(join(data, 'fonts.json'), 'utf8'));
const { instance } = await WebAssembly.instantiate(readFileSync(join(root, 'public', 'matcher.wasm')));
const wasm = instance.exports;
const refs = loadRefs(wasm, new Uint8Array(readFileSync(join(data, 'refs.bin'))));

// Deterministic noise.
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());

function roughen(pts) {
  const a = (rand() - 0.5) * 0.2; // about ±6 degrees
  const shear = (rand() - 0.5) * 0.2;
  const sx = 0.85 + rand() * 0.3;
  const out = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i] - 0.5;
    const y = pts[i + 1] - 0.5;
    const xs = (x + shear * y) * sx;
    out.push(0.5 + xs * Math.cos(a) - y * Math.sin(a) + gauss() * 0.015);
    out.push(0.5 + xs * Math.sin(a) + y * Math.cos(a) + gauss() * 0.015);
  }
  return out;
}

/** Glyph points as single-point strokes, so the matcher keeps them as they are. */
function asStrokes(pts) {
  const out = new Float32Array((pts.length / 2) * 4);
  for (let i = 0, j = 0; i < pts.length; i += 2) {
    out[j++] = pts[i];
    out[j++] = pts[i + 1];
    out[j++] = NaN;
    out[j++] = NaN;
  }
  return out;
}

const refSet = new Set(refs.fonts);
const pool = index.fonts.map((_, i) => i).filter((i) => !refSet.has(i));
const TEST_FONTS = Number(process.env.TEST_FONTS ?? 40);
const testFonts = pool.filter((_, k) => k % Math.floor(pool.length / TEST_FONTS) === 0).slice(0, TEST_FONTS);
// Shapes that no drawing can tell apart once size and position are removed.
const SAME = ['oO0', 'cC', 'sS', 'vV', 'wW', 'xX', 'zZ', 'lI1', 'uU', 'pP'];
const same = (a, b) => a === b || SAME.some((g) => g.includes(a) && g.includes(b));

for (const mode of ['clean', 'rough']) {
  let n = 0, top1 = 0, top1same = 0, top3 = 0, ms = 0;
  const misses = new Map();
  for (const char of index.chars) {
    const hex = char.codePointAt(0).toString(16).padStart(4, '0');
    const file = readFileSync(join(data, `u${hex}.bin`));
    const count = file.readUInt32LE(0);
    for (const font of testFonts) {
      if (!file[8 + font]) continue;
      const start = 8 + count + font * index.points * 2;
      let pts = Array.from(file.subarray(start, start + index.points * 2), (b) => b / 255);
      if (mode === 'rough') pts = roughen(pts);
      const t0 = performance.now();
      const guesses = detect(wasm, refs, index.chars, asStrokes(pts));
      ms += performance.now() - t0;
      n++;
      if (guesses[0].char === char) top1++;
      if (same(guesses[0].char, char)) top1same++;
      else misses.set(`${char}→${guesses[0].char}`, (misses.get(`${char}→${guesses[0].char}`) ?? 0) + 1);
      if (guesses.slice(0, 3).some((g) => g.char === char)) top3++;
    }
  }
  const pct = (v) => `${((100 * v) / n).toFixed(1)}%`;
  const worst = [...misses].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(
    `${mode}: ${n} drawings, top-1 ${pct(top1)}, top-1 allowing look-alikes ${pct(top1same)}, top-3 ${pct(top3)}, ${(ms / n).toFixed(1)} ms each\n  commonest mistakes: ${worst}`,
  );
}
