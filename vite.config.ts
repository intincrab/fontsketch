import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// One version for the glyph data and the matcher, added to their URLs so the
// browser can keep them for a year: a rebuild changes every URL at once, and a
// cached letter file can never be paired with a newer font list.
function dataVersion(): string {
  const hash = createHash('sha256');
  const files = readdirSync('public/data').sort().map((f) => `public/data/${f}`);
  for (const file of [...files, 'public/matcher.wasm']) hash.update(file).update(readFileSync(file));
  return hash.digest('hex').slice(0, 10);
}

export default defineConfig({
  worker: { format: 'es' },
  define: { __DATA_VERSION__: JSON.stringify(dataVersion()) },
});
