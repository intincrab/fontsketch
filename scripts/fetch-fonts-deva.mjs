// Downloads the Devanagari cut (the weight closest to 400, upright) of every
// Google Fonts family that has one into fonts-cache/deva/, plus a manifest the
// Rust preprocessor reads with `deva` as its script.
// Source: the Fontsource API (file list and CDN) and Google Fonts metadata
// (popularity rank), as in fetch-fonts.mjs.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = new URL('../fonts-cache/deva/', import.meta.url).pathname;
const CONCURRENCY = 8;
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
  const picked = list.filter(
    (f) => categories.has(f.category) && f.subsets.includes('devanagari') && f.styles.includes('normal'),
  );

  const manifest = [];
  let failed = 0;
  const queue = [...picked];
  async function worker() {
    while (queue.length) {
      const f = queue.shift();
      const weight = nearest400(f.weights);
      const file = `${f.id}.ttf`;
      const dest = join(OUT, file);
      try {
        if (!(await exists(dest))) {
          const url = `https://cdn.jsdelivr.net/fontsource/fonts/${f.id}@latest/devanagari-${weight}-normal.ttf`;
          const res = await fetch(url);
          if (!res.ok) throw new Error(`${res.status}`);
          await writeFile(dest, Buffer.from(await res.arrayBuffer()));
        }
        manifest.push({
          id: f.id,
          family: f.family,
          category: f.category,
          weight,
          style: 'normal',
          popularity: byFamily.get(f.family)?.popularity ?? 9999,
          file,
        });
      } catch (e) {
        failed++;
        console.warn(`skip ${f.id}: ${e.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  manifest.sort((a, b) => a.popularity - b.popularity || a.id.localeCompare(b.id));
  await writeFile(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log(`devanagari fonts: ${manifest.length} (failed ${failed})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
