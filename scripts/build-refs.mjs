// Cuts the reference set used to recognise which character was drawn:
// every character in about fifty widely used fonts, mixed across styles so
// both storeys of a g, both forms of an a, script and print all appear.
//
// Reads public/data, or the script folder given as an argument (for example
// `deva` for public/data/deva), with its fonts.json and per-character u*.bin
// files, and writes refs.bin there:
//   u32 LE character count, u32 LE font count, u32 LE index of each font,
//   then, per character in fonts.json `chars` order, a glyph file of just
//   those fonts (u32 count, u32 points, presence bytes, glyphs).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'public', 'data', process.argv[2] ?? '');
const index = JSON.parse(readFileSync(join(dir, 'fonts.json'), 'utf8'));
const GLYPH_BYTES = index.points * 2;

const PER_CATEGORY = { 'sans-serif': 22, serif: 12, handwriting: 8, display: 6, monospace: 2 };

/** Same idea as the worker's grouping: variants of one design count once. */
const groupKey = (family) =>
  family
    .replace(/\s+(SC|Infant|Display|Text|Caption|Subhead|Heading|Title|Unicase|Book|Plus|Basic|Pro|One|Two)\b/g, '')
    .replace(/\s+[A-Z]?\d+(pt)?$/, '')
    .trim();

// Lower popularity numbers are more used.
const byPopularity = index.fonts.map((f, i) => ({ ...f, i })).sort((a, b) => a.popularity - b.popularity);
const picked = [];
const seen = new Set();
for (const [category, n] of Object.entries(PER_CATEGORY)) {
  let taken = 0;
  for (const f of byPopularity) {
    if (taken === n) break;
    if (f.style === 'italic' || f.category !== category || seen.has(groupKey(f.family))) continue;
    seen.add(groupKey(f.family));
    picked.push(f.i);
    taken++;
  }
}
picked.sort((a, b) => a - b);

const parts = [];
const head = Buffer.alloc(8 + 4 * picked.length);
head.writeUInt32LE(index.chars.length, 0);
head.writeUInt32LE(picked.length, 4);
picked.forEach((font, k) => head.writeUInt32LE(font, 8 + 4 * k));
parts.push(head);

for (const char of index.chars) {
  const hex = char.codePointAt(0).toString(16).padStart(4, '0');
  const src = readFileSync(join(dir, `u${hex}.bin`));
  const count = src.readUInt32LE(0);
  const out = Buffer.alloc(8 + picked.length + picked.length * GLYPH_BYTES);
  out.writeUInt32LE(picked.length, 0);
  out.writeUInt32LE(index.points, 4);
  picked.forEach((font, k) => {
    out[8 + k] = src[8 + font];
    src.copy(
      out,
      8 + picked.length + k * GLYPH_BYTES,
      8 + count + font * GLYPH_BYTES,
      8 + count + (font + 1) * GLYPH_BYTES,
    );
  });
  parts.push(out);
}

const file = Buffer.concat(parts);
writeFileSync(join(dir, 'refs.bin'), file);
console.log(
  `refs.bin: ${index.chars.length} characters x ${picked.length} fonts, ${(file.length / 1024).toFixed(0)} KB\n` +
    picked.map((i) => index.fonts[i].family).join(', '),
);
