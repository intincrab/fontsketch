// Refreshes only the Codeberg fonts in fonts-cache/manifest.json, leaving the
// Google fonts (and their popularity order) as `npm run fonts` last left them.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchCodeberg } from './codeberg.mjs';

const OUT = new URL('../fonts-cache/', import.meta.url).pathname;
const path = join(OUT, 'manifest.json');
const manifest = JSON.parse(await readFile(path, 'utf8')).filter((m) => m.source !== 'codeberg');
manifest.push(...(await fetchCodeberg(OUT)));
await writeFile(path, JSON.stringify(manifest, null, 1));
console.log(`manifest: ${manifest.length} files`);
