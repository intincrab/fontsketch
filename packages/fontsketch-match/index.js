// fontsketch-match: find the Google Font closest to a hand-drawn letter.
// The matcher is the Rust/WebAssembly core of https://fontsketch.intincrab.com;
// the glyph data (centre lines of ~2,000 fonts) comes from fontsketch-match-data.
import WASM_BASE64 from './wasm.js';

/** The fontsketch-match-data version this release was built against. */
export const DATA_VERSION = '0.1.0';
const CDN = `https://cdn.jsdelivr.net/npm/fontsketch-match-data@${DATA_VERSION}/`;

const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
/** Reference glyph files sit in wasm slots from here on, one per character. */
const REF_SLOT = 100;
/** A character's recognition score is the mean of its closest few reference fonts. */
const BEST_OF = 3;

// Kept out of static imports so bundlers leave Node built-ins alone.
const nodeModule = (name) => import(/* @vite-ignore */ /* webpackIgnore: true */ name);

async function readFile(pathOrUrl) {
  const fs = await nodeModule('node:fs/promises');
  return new Uint8Array(await fs.readFile(pathOrUrl));
}

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fontsketch-match: ${res.status} fetching ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Turns the `data` option into a function that reads one data file by name. */
async function dataReader(data) {
  if (typeof data === 'function') return async (name) => new Uint8Array(await data(name));
  let base = data;
  if (base == null && isNode) {
    try {
      base = new URL('.', import.meta.resolve('fontsketch-match-data/fonts.json'));
    } catch {
      // Not installed: fall back to the CDN.
    }
  }
  base ??= CDN;
  if (base instanceof URL) base = base.href;
  if (/^https?:/.test(base)) {
    const root = base.endsWith('/') ? base : `${base}/`;
    return (name) => fetchBytes(root + name);
  }
  // A directory: a file: URL or a filesystem path.
  const { join } = await nodeModule('node:path');
  const { fileURLToPath } = await nodeModule('node:url');
  const dir = base.startsWith('file:') ? fileURLToPath(base) : base;
  return (name) => readFile(join(dir, name));
}

// The matcher (about 37 KB) is inlined as base64, so it loads the same way in
// Node, every bundler and plain <script type=module>, with no asset to copy.
function inlineWasm() {
  const bin = atob(WASM_BASE64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function loadWasm(wasm) {
  if (wasm instanceof WebAssembly.Module) return WebAssembly.instantiate(wasm);
  let bytes = wasm ?? inlineWasm();
  if (typeof bytes === 'string' || bytes instanceof URL) {
    const url = new URL(bytes, import.meta.url);
    bytes = url.protocol === 'file:' ? await readFile(url) : await fetchBytes(url.href);
  }
  return (await WebAssembly.instantiate(bytes)).instance;
}

/** Accepts [[x, y], ...] strokes, {x, y} points, or flat (x, y) pairs with NaN pairs between strokes. */
function packStrokes(strokes) {
  if (strokes instanceof Float32Array) return strokes;
  if (!Array.isArray(strokes)) throw new TypeError('fontsketch-match: strokes must be an array or a Float32Array');
  const out = [];
  for (const stroke of strokes) {
    if (out.length) out.push(NaN, NaN);
    for (const p of stroke) {
      if (Array.isArray(p)) out.push(p[0], p[1]);
      else out.push(p.x, p.y);
    }
  }
  return Float32Array.from(out);
}

/**
 * Families that are variants of one design share a key, so results show the
 * best of them with the others listed as similar.
 */
function groupKey(family) {
  if (family.startsWith('Playwrite ')) return 'Playwrite';
  return family
    .replace(/\s+(SC|Infant|Display|Text|Caption|Subhead|Heading|Title|Unicase|Book|Plus|Basic|Pro|One|Two)\b/g, '')
    .replace(/\s+[A-Z]?\d+(pt)?$/, '')
    .trim();
}

function median(values) {
  const finite = values.filter(Number.isFinite).sort();
  return finite.length ? finite[finite.length >> 1] : 1;
}

/**
 * Loads the matcher and the font list. Glyph data for each character is read
 * the first time that character is matched.
 */
export async function createMatcher(options = {}) {
  const read = await dataReader(options.data);
  const [instance, indexBytes] = await Promise.all([loadWasm(options.wasm), read('fonts.json')]);
  return new Matcher(instance.exports, JSON.parse(new TextDecoder().decode(indexBytes)), read);
}

export class Matcher {
  #wasm;
  #read;
  #files = new Map();
  #refs = null;
  #bias;
  #bucket;
  #group;

  constructor(wasm, index, read) {
    this.#wasm = wasm;
    this.#read = read;
    /** Characters with glyph data, e.g. "abc…XYZ0123456789&". */
    this.chars = index.chars;
    /** Points per glyph centre line. */
    this.points = index.points;
    /** Every font, in data order, with a display name ("Lora Italic"). */
    this.fonts = index.fonts.map((f, i) => ({
      ...f,
      index: i,
      name: f.style === 'italic' ? `${f.family} Italic` : f.family,
    }));

    // Light / regular / bold are the thirds of the upright fonts' stroke range.
    const strokes = this.fonts.filter((f) => f.style !== 'italic').map((f) => f.stroke).sort((a, b) => a - b);
    const q1 = strokes[Math.floor(strokes.length / 3)];
    const q2 = strokes[Math.floor((2 * strokes.length) / 3)];
    this.#bucket = this.fonts.map((f) => (f.stroke < q1 ? 'light' : f.stroke < q2 ? 'regular' : 'bold'));
    this.#group = this.fonts.map((f) => groupKey(f.family));
    // A nudge of up to 2% toward widely used families, so among near-identical
    // shapes the familiar one comes first.
    const maxLog = Math.log(this.fonts.reduce((m, f) => Math.max(m, f.popularity), 1) + 1);
    this.#bias = Float32Array.from(this.fonts, (f) => 1 + 0.02 * (Math.log(f.popularity + 1) / maxLog));
  }

  /** The weight bucket ("light", "regular" or "bold") of a font. */
  weightOf(font) {
    return this.#bucket[this.#font(font).index];
  }

  #font(font) {
    const f =
      typeof font === 'number'
        ? this.fonts[font]
        : typeof font === 'object' && font !== null
          ? this.fonts[font.index]
          : this.fonts.find((x) => x.id === font && x.style === 'normal');
    if (!f) throw new RangeError(`fontsketch-match: no font ${JSON.stringify(font)}`);
    return f;
  }

  #slot(char) {
    const slot = this.chars.indexOf(char);
    if (slot < 0 || char.length !== 1) throw new RangeError(`fontsketch-match: no glyph data for ${JSON.stringify(char)}`);
    return slot;
  }

  /** Copies bytes into wasm memory and returns the pointer. */
  #put(bytes) {
    const ptr = this.#wasm.alloc_bytes(bytes.byteLength);
    new Uint8Array(this.#wasm.memory.buffer, ptr, bytes.byteLength).set(
      new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    return ptr;
  }

  /** Reads a character's glyph file and hands it to wasm (once). */
  #load(char) {
    const slot = this.#slot(char);
    let p = this.#files.get(char);
    if (!p) {
      const hex = char.codePointAt(0).toString(16).padStart(4, '0');
      p = this.#read(`u${hex}.bin`).then((bytes) => {
        this.#wasm.set_glyphs(slot, this.#put(bytes), bytes.byteLength);
        return bytes;
      });
      p.catch(() => this.#files.delete(char));
      this.#files.set(char, p);
    }
    return p;
  }

  /** Fetches glyph data ahead of time, e.g. for the letters a page offers. */
  async preload(chars) {
    await Promise.all([...chars].map((c) => this.#load(c)));
  }

  /** Scores one drawing against every font for `slot`; lower is closer. */
  #score(slot, flat) {
    const w = this.#wasm;
    const ptr = this.#put(flat);
    const out = w.alloc_bytes(this.fonts.length * 4);
    const n = w.score(slot, ptr, flat.length, out);
    const scores = new Float32Array(w.memory.buffer, out, n).slice();
    w.free_bytes(ptr, flat.byteLength);
    w.free_bytes(out, this.fonts.length * 4);
    return scores;
  }

  /**
   * Ranks fonts by how well they fit the drawn letters, closest first.
   * `letters` maps each character to its drawing, e.g. { g: strokes, R: strokes }.
   */
  async match(letters, options = {}) {
    const { category = 'all', weight = 'all', style = 'normal', limit = 20, groupSimilar = true } = options;
    const entries = Object.entries(letters).map(([char, strokes]) => [char, packStrokes(strokes)]);
    const drawn = entries.filter(([, flat]) => flat.length >= 2);
    await Promise.all(drawn.map(([char]) => this.#load(char)));

    // Each letter's distances are divided by that letter's median, so easy and
    // hard letters count equally; a font missing the letter counts as 3.
    const count = this.fonts.length;
    const combined = new Float32Array(count);
    let used = 0;
    for (const [char, flat] of drawn) {
      const scores = this.#score(this.#slot(char), flat);
      if (scores.length !== count) continue; // nothing usable in this drawing
      const med = median(scores) || 1;
      for (let i = 0; i < count; i++) combined[i] += Number.isFinite(scores[i]) ? scores[i] / med : 3;
      used++;
    }

    const order = [];
    for (let i = 0; i < count; i++) {
      const f = this.fonts[i];
      if (category !== 'all' && f.category !== category) continue;
      if (weight !== 'all' && this.#bucket[i] !== weight) continue;
      if (style !== 'all' && f.style !== style) continue;
      combined[i] = used ? (combined[i] / used) * this.#bias[i] : this.#bias[i];
      order.push(i);
    }
    order.sort((a, b) => combined[a] - combined[b]);

    const results = [];
    const leaders = new Map();
    for (const i of order) {
      const leader = groupSimilar ? leaders.get(this.#group[i]) : undefined;
      if (leader) {
        leader.similar.push(this.fonts[i]);
        continue;
      }
      if (results.length === limit) {
        if (!groupSimilar) break;
        continue; // keep collecting similar fonts for the results already chosen
      }
      const r = { font: this.fonts[i], score: combined[i], similar: [] };
      leaders.set(this.#group[i], r);
      results.push(r);
    }
    return results;
  }

  /** Guesses which character a drawing is, closest first. */
  async recognize(strokes, options = {}) {
    const { limit = 5 } = options;
    if (!this.#refs) {
      this.#refs = this.#read('refs.bin').then((bytes) => {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const chars = view.getUint32(0, true);
        const n = view.getUint32(4, true);
        let off = 8 + 4 * n;
        for (let c = 0; c < chars; c++) {
          const len = 8 + n + n * view.getUint32(off + 4, true) * 2;
          this.#wasm.set_glyphs(REF_SLOT + c, this.#put(bytes.subarray(off, off + len)), len);
          off += len;
        }
        return n;
      });
      this.#refs.catch(() => (this.#refs = null));
    }
    await this.#refs;
    const flat = packStrokes(strokes);
    if (flat.length < 2) return [];
    const ranked = [];
    for (let c = 0; c < this.chars.length; c++) {
      const best = Array.from(this.#score(REF_SLOT + c, flat))
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
        .slice(0, BEST_OF);
      if (best.length) ranked.push({ char: this.chars[c], score: best.reduce((a, b) => a + b, 0) / best.length });
    }
    return ranked.sort((a, b) => a.score - b.score).slice(0, limit);
  }

  /**
   * A font's centre line for a character, as [x, y] points in 0..1 (y down),
   * the shape the matcher compares drawings with. Null when the font lacks it.
   */
  async glyph(font, char) {
    const f = this.#font(font);
    const bytes = await this.#load(char);
    const count = this.fonts.length;
    if (!bytes[8 + f.index]) return null;
    const start = 8 + count + f.index * this.points * 2;
    const pts = [];
    for (let k = 0; k < this.points; k++) pts.push([bytes[start + 2 * k] / 255, bytes[start + 2 * k + 1] / 255]);
    return pts;
  }
}
