// Downloads one Latin TTF (the weight closest to 400) per Google Fonts family
// into fonts-cache/, upright and, where the family has one, italic, plus a
// manifest the Rust preprocessor reads.
// Sources: the Fontsource API (file list and CDN) and Google Fonts metadata
// (popularity rank and primary script), then the open-licensed Codeberg fonts
// in codeberg-fonts.json (see codeberg.mjs).
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchCodeberg } from './codeberg.mjs';

const OUT = new URL('../fonts-cache/', import.meta.url).pathname;
const CONCURRENCY = 16;

// Families whose letters are not letters (barcodes, redaction blocks,
// waveform/line glyphs), which would only add noise to the matches.
const NOT_LETTERS = /barcode|redacted|blokk|flow (block|circular|rounded)|linefont|wavefont|material|icons|symbols|noto (color )?emoji|bungee color|ballet|kumar one outline/i;

const categories = new Set(['sans-serif', 'serif', 'display', 'handwriting', 'monospace']);

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const text = await res.text();
  return JSON.parse(text.replace(/^\)\]\}'/, ''));
}

const nearest400 = (weights) =>
  [...weights].sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400) || a - b)[0];

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const [list, meta] = await Promise.all([
    json('https://api.fontsource.org/v1/fonts?type=google'),
    json('https://fonts.google.com/metadata/fonts'),
  ]);
  const byFamily = new Map(meta.familyMetadataList.map((f) => [f.family, f]));

  const picked = list.filter((f) => {
    if (!categories.has(f.category)) return false;
    if (!f.subsets.includes('latin') || !f.styles.includes('normal')) return false;
    if (NOT_LETTERS.test(f.family)) return false;
    const g = byFamily.get(f.family);
    // Noto script families repeat Noto Sans/Serif for Latin; keep the core ones.
    if (g?.isNoto && !/^Noto (Sans|Serif)( Mono| Display)?$/.test(f.family)) return false;
    return true;
  });

  const manifest = [];
  let done = 0;
  let failed = 0;
  const queue = [...picked];
  async function worker() {
    while (queue.length) {
      const f = queue.shift();
      const weight = nearest400(f.weights);
      const styles = f.styles.includes('italic') ? ['normal', 'italic'] : ['normal'];
      for (const style of styles) {
        const file = style === 'normal' ? `${f.id}.ttf` : `${f.id}-italic.ttf`;
        const dest = join(OUT, file);
        try {
          if (!(await exists(dest))) {
            const url = `https://cdn.jsdelivr.net/fontsource/fonts/${f.id}@latest/latin-${weight}-${style}.ttf`;
            const res = await fetch(url);
            if (!res.ok) throw new Error(`${res.status}`);
            await writeFile(dest, Buffer.from(await res.arrayBuffer()));
          }
          const g = byFamily.get(f.family);
          manifest.push({
            id: f.id,
            family: f.family,
            category: f.category,
            weight,
            style,
            popularity: g?.popularity ?? 9999,
            file,
          });
        } catch (e) {
          failed++;
          console.warn(`skip ${f.id} ${style}: ${e.message}`);
        }
      }
      done++;
      if (done % 200 === 0) console.log(`${done}/${picked.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  // Upright before italic within a family, so the upright one leads its group.
  manifest.sort((a, b) => a.popularity - b.popularity || a.id.localeCompare(b.id) || (a.style === 'italic') - (b.style === 'italic'));
  // Codeberg fonts have no popularity rank, so they follow every Google font.
  manifest.push(...(await fetchCodeberg(OUT)));
  await writeFile(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
  const italics = manifest.filter((m) => m.style === 'italic').length;
  console.log(`fonts: ${manifest.length} (${italics} italic, failed ${failed})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
