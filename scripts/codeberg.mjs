// Downloads the open-licensed Codeberg fonts listed in codeberg-fonts.json into
// fonts-cache/ and returns their manifest entries. Each also gets a small
// Latin WOFF2 in public/fonts/ for the result cards, since these fonts are not
// on a font CDN; the Open Font License allows serving them.
//
// Making the WOFF2 needs fontTools with brotli (`pip install fonttools brotli`).
// Without it the font files are still fetched and matched, and an existing
// preview is kept; set FONTTOOLS_PYTHON to a python that has them, or put
// pyftsubset on PATH.
import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const LIST = new URL('./codeberg-fonts.json', import.meta.url);
const PREVIEWS = new URL('../public/fonts/', import.meta.url).pathname;
const CODEBERG = 'https://codeberg.org';
/** After every Google font, which have popularity ranks below 10000. */
const POPULARITY = 10000;
/** Basic Latin, Latin-1 and curly quotes: what a card shows. */
const PREVIEW_UNICODES = 'U+0020-007E,U+00A0-00FF,U+2018-201F,U+2026';

const quotePath = (p) => p.split('/').map(encodeURIComponent).join('/');

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
}

function subsetter() {
  const candidates = [
    process.env.FONTTOOLS_PYTHON && [process.env.FONTTOOLS_PYTHON, ['-m', 'fontTools.subset']],
    ['pyftsubset', []],
    ['python3', ['-m', 'fontTools.subset']],
  ].filter(Boolean);
  for (const [cmd, pre] of candidates) {
    try {
      execFileSync(cmd, [...pre, '--help'], { stdio: 'ignore' });
      return (src, dest) =>
        execFileSync(cmd, [
          ...pre,
          src,
          `--output-file=${dest}`,
          '--flavor=woff2',
          `--unicodes=${PREVIEW_UNICODES}`,
          '--layout-features=*',
          '--no-hinting',
          '--desubroutinize',
        ]);
    } catch {
      // try the next one
    }
  }
  return null;
}

/** Fetches one style's file into `dest`, from the repository or a release. */
async function fetchStyle(font, style, dest, tmp) {
  const path = font.release ? font.release[style] : font[style];
  if (font.release) {
    const { tag, asset } = font.release;
    const assetUrl = `${CODEBERG}/${font.repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(asset)}`;
    if (!path) {
      // The asset is the font itself.
      await download(assetUrl, dest);
      return `${CODEBERG}/${font.repo}/releases/tag/${encodeURIComponent(tag)}`;
    }
    const dir = join(tmp, font.id);
    await mkdir(dir, { recursive: true });
    const archive = join(dir, asset);
    if (!(await exists(archive))) await download(assetUrl, archive);
    if (/\.zip$/i.test(asset)) execFileSync('unzip', ['-q', '-o', archive, path, '-d', dir]);
    else execFileSync('tar', ['-xf', archive, '-C', dir, path]);
    await writeFile(dest, await readFile(join(dir, path)));
    return `${CODEBERG}/${font.repo}/releases/tag/${encodeURIComponent(tag)}`;
  }
  const raw = `${CODEBERG}/${font.repo}/raw/branch/${font.branch}/${quotePath(path)}`;
  await download(raw, dest);
  return raw;
}

/** Downloads every listed font into `out` and returns manifest entries for them. */
export async function fetchCodeberg(out) {
  const { fonts } = JSON.parse(await readFile(LIST, 'utf8'));
  const tmp = join(out, '.codeberg-tmp');
  await mkdir(PREVIEWS, { recursive: true });
  const subset = subsetter();
  if (!subset) console.warn('codeberg: fontTools not found, keeping existing previews');

  const manifest = [];
  let failed = 0;
  for (const font of fonts) {
    const styles = (font.release ?? font).italic ? ['normal', 'italic'] : ['normal'];
    for (const style of styles) {
      const source = font.release ? (font.release[style] ?? font.release.asset) : font[style];
      const id = `codeberg-${font.id}`;
      const key = style === 'italic' ? `${id}-italic` : id;
      const file = `${key}${extname(source).toLowerCase()}`;
      const dest = join(out, file);
      try {
        const downloadUrl = await fetchStyle(font, style, dest, tmp);
        const preview = join(PREVIEWS, `${key}.woff2`);
        if (subset) subset(dest, preview);
        else if (!(await exists(preview))) throw new Error('no preview and no fontTools to make one');
        manifest.push({
          id,
          family: font.family,
          category: font.category,
          weight: font.weight,
          style,
          popularity: POPULARITY,
          file,
          source: 'codeberg',
          link: `${CODEBERG}/${font.repo}`,
          download: downloadUrl,
        });
      } catch (e) {
        failed++;
        console.warn(`skip codeberg ${font.id} ${style}: ${e.message}`);
      }
    }
  }
  await rm(tmp, { recursive: true, force: true });
  console.log(`codeberg: ${manifest.length} files (failed ${failed})`);
  return manifest;
}
