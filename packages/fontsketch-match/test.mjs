// Checks the package end to end against the data in ../fontsketch-match-data
// (copied there by its prepack script) or DATA, if set.
import assert from 'node:assert/strict';
import { createMatcher } from './index.js';

const data = process.env.DATA ?? new URL('../fontsketch-match-data/', import.meta.url);
const m = await createMatcher({ data });
assert.equal(m.chars.length, 63);
assert.ok(m.fonts.length > 1900, `fonts: ${m.fonts.length}`);
const italics = m.fonts.filter((f) => f.style === 'italic');
assert.ok(italics.length > 300 && italics.every((f) => f.name.endsWith(' Italic')));

// A font's own centre line, slightly distorted, should find that font.
let seed = 3;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
const asDrawing = (pts) => pts.map(([x, y]) => [[x * 300 + 40 + rand() * 4, y * 300 + 60 + rand() * 4]]);

for (const [id, char] of [['david-libre', 'g'], ['montserrat', 'R'], ['lobster', 'a']]) {
  const glyph = await m.glyph(id, char);
  assert.equal(glyph.length, m.points);
  const [best] = await m.match({ [char]: asDrawing(glyph) }, { limit: 5 });
  assert.equal(best.font.id, id, `${char} drawn from ${id} matched ${best.font.id}`);
}

// Two letters from one font narrow it down further.
const two = await m.match({ g: asDrawing(await m.glyph('lora', 'g')), R: asDrawing(await m.glyph('lora', 'R')) });
assert.equal(two[0].font.id, 'lora');

// Filters.
const serif = await m.match({ g: asDrawing(await m.glyph('lora', 'g')) }, { category: 'serif', limit: 10 });
assert.ok(serif.every((r) => r.font.category === 'serif') && serif.length === 10);
const it = await m.match({ a: asDrawing(await m.glyph(italics[0].index, 'a')) }, { style: 'italic', limit: 3 });
assert.ok(it.every((r) => r.font.style === 'italic'));
assert.equal(it[0].font.index, italics[0].index);
const ungrouped = await m.match({}, { limit: 3, groupSimilar: false });
assert.equal(ungrouped.length, 3);

// A plain hand-drawn ring, in {x, y} points: recognised as an o.
const ring = [Array.from({ length: 40 }, (_, k) => ({ x: 100 + 50 * Math.cos(k / 6.2), y: 100 + 60 * Math.sin(k / 6.2) }))];
const guesses = await m.recognize(ring);
assert.ok(['o', 'O', '0'].includes(guesses[0].char), `ring read as ${guesses.map((g) => g.char)}`);
// The same drawing as flat NaN-separated pairs gives the same answer.
const flat = Float32Array.from(ring[0].flatMap((p) => [p.x, p.y]));
assert.equal((await m.recognize(flat))[0].char, guesses[0].char);

await assert.rejects(m.match({ '€': ring }), /no glyph data/);
assert.equal(await m.recognize([]).then((g) => g.length), 0);

const t0 = performance.now();
for (let i = 0; i < 20; i++) await m.match({ g: asDrawing(await m.glyph('lora', 'g')) });
console.log(`ok: ${m.fonts.length} fonts, ${((performance.now() - t0) / 20).toFixed(1)} ms per match`);
