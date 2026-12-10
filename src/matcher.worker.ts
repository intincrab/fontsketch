/// <reference lib="webworker" />
// Runs the Rust/WebAssembly matcher off the main thread. Each letter's data
// file is fetched the first time that letter is drawn, copied into wasm
// memory, and scored there on every change to its drawing.
import { detect, loadRefs, type Refs } from './detect-core';
import { STYLE_TAGS } from './style-tags';
import type {
  Category,
  DetectRequest,
  InitRequest,
  FontIndex,
  LetterQuery,
  Match,
  StyleTag,
  SearchRequest,
  WeightBucket,
  WorkerMessage,
} from './types';

interface MatcherExports {
  memory: WebAssembly.Memory;
  alloc_bytes(len: number): number;
  free_bytes(ptr: number, len: number): void;
  points_per_glyph(): number;
  set_glyphs(slot: number, ptr: number, len: number): number;
  score(slot: number, strokes: number, len: number, out: number): number;
  last_query(out: number): number;
}

const base = import.meta.env.BASE_URL;
/** Data folder of the page's script, sent by the page before anything else. */
let dataDir = '';
let gotDir: () => void;
const dirSet = new Promise<void>((resolve) => (gotDir = resolve));
const post = (m: WorkerMessage) => self.postMessage(m);

let wasm: MatcherExports;
let index: FontIndex;
let refs: Refs;
let outPtr = 0;
let queryOutPtr = 0;
let points = 96;
/** Glyph data per character, kept in JS too for the overlays. */
const files = new Map<string, Promise<Uint8Array>>();
/** Last scores per character, reused while its drawing is unchanged. */
const cache = new Map<string, { version: number; scores: Float32Array; query: number[] }>();
let weightBucket: WeightBucket[] = [];
/** Each font's Google Fonts style tags, for leaving styles out. */
let tagsOf: StyleTag[][] = [];
let groupOf: string[] = [];

/**
 * Families that are variants of one design share a key, so results show the
 * best of them with "+N similar" instead of a page of near-copies.
 */
function groupKey(family: string): string {
  if (family.startsWith('Playwrite ')) return 'Playwrite';
  // One design cut for several scripts, with the same Latin letters: Anek
  // Bangla … Anek Telugu, IBM Plex Sans JP, Playpen Sans Deva; Baloo and Hind
  // name theirs after regions and words instead (Baloo Bhai 2, Hind Siliguri).
  if (/^(Baloo|Hind)( |$)/.test(family)) return family.split(' ')[0];
  family = family.replace(
    /\s+(Bangla|Devanagari|Deva|Gujarati|Gurmukhi|Kannada|Malayalam|Odia|Tamil|Telugu|Latin|Arabic|Hebrew|Thai|JP)$/,
    '',
  );
  return family
    .replace(/\s+(SC|Infant|Display|Text|Caption|Subhead|Heading|Title|Unicase|Book|Plus|Basic|Pro|One|Two)\b/g, '')
    .replace(/\s+[A-Z]?\d+(pt)?$/, '')
    .trim();
}
let popularityBias: Float32Array;

const fontName = (f: FontIndex['fonts'][number]) => (f.style === 'italic' ? `${f.family} Italic` : f.family);

const ready = (async () => {
  await dirSet;
  const [module, idx, refBytes] = await Promise.all([
    WebAssembly.instantiateStreaming(fetch(`${base}matcher.wasm?v=${__DATA_VERSION__}`)),
    fetch(`${base}data/${dataDir}fonts.json?v=${__DATA_VERSION__}`).then((r) => r.json() as Promise<FontIndex>),
    fetch(`${base}data/${dataDir}refs.bin?v=${__DATA_VERSION__}`).then((r) => {
      if (!r.ok) throw new Error(`reference letters: ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  wasm = module.instance.exports as unknown as MatcherExports;
  index = idx;
  refs = loadRefs(wasm, new Uint8Array(refBytes));
  points = wasm.points_per_glyph();
  outPtr = wasm.alloc_bytes(index.fonts.length * 4);
  queryOutPtr = wasm.alloc_bytes(points * 2 * 4);

  // Light / regular / bold are the thirds of the stroke-thickness range.
  // Measured on the upright fonts, so adding italics leaves the buckets as they were.
  const strokes = index.fonts.filter((f) => f.style !== 'italic').map((f) => f.stroke).sort((a, b) => a - b);
  const q1 = strokes[Math.floor(strokes.length / 3)];
  const q2 = strokes[Math.floor((2 * strokes.length) / 3)];
  groupOf = index.fonts.map((f) => groupKey(f.family));
  weightBucket = index.fonts.map((f) => (f.stroke < q1 ? 'light' : f.stroke < q2 ? 'regular' : 'bold'));
  const tagged = Object.entries(STYLE_TAGS).map(([tag, families]) => [tag as StyleTag, new Set(families)] as const);
  tagsOf = index.fonts.map((f) => tagged.filter(([, families]) => families.has(f.family)).map(([tag]) => tag));

  // A nudge of up to 2% toward widely used families, so that among
  // near-identical shapes the familiar one comes first.
  const maxLog = Math.log(index.fonts.reduce((m, f) => Math.max(m, f.popularity), 1) + 1);
  popularityBias = Float32Array.from(index.fonts, (f) => 1 + 0.02 * (Math.log(f.popularity + 1) / maxLog));

  post({ type: 'ready', index });
})().catch((e: unknown) => {
  post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
});

function loadChar(char: string): Promise<Uint8Array> {
  let p = files.get(char);
  if (!p) {
    const slot = index.chars.indexOf(char);
    const hex = char.codePointAt(0)!.toString(16).padStart(4, '0');
    p = fetch(`${base}data/${dataDir}u${hex}.bin?v=${__DATA_VERSION__}`)
      .then((r) => {
        if (!r.ok) throw new Error(`glyph data for "${char}": ${r.status}`);
        return r.arrayBuffer();
      })
      .then((buf) => {
        const bytes = new Uint8Array(buf);
        const ptr = wasm.alloc_bytes(bytes.length);
        new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
        wasm.set_glyphs(slot, ptr, bytes.length);
        return bytes;
      });
    p.catch(() => files.delete(char));
    files.set(char, p);
  }
  return p;
}

async function scoreLetter(letter: LetterQuery) {
  const hit = cache.get(letter.char);
  if (hit && hit.version === letter.version) return hit;
  await loadChar(letter.char);
  const n = letter.strokes.length;
  const ptr = wasm.alloc_bytes(n * 4);
  new Float32Array(wasm.memory.buffer, ptr, n).set(letter.strokes);
  const count = wasm.score(index.chars.indexOf(letter.char), ptr, n, outPtr);
  wasm.free_bytes(ptr, n * 4);
  const scores = new Float32Array(wasm.memory.buffer, outPtr, count).slice();
  const qn = wasm.last_query(queryOutPtr);
  const query = Array.from(new Float32Array(wasm.memory.buffer, queryOutPtr, qn * 2));
  const entry = { version: letter.version, scores, query };
  cache.set(letter.char, entry);
  return entry;
}

function median(values: Float32Array): number {
  const finite = values.filter((v) => Number.isFinite(v)).sort();
  return finite.length ? finite[finite.length >> 1] : 1;
}

/** Points of one font's glyph, normalised 0..1. */
function glyphPoints(bytes: Uint8Array, font: number): number[] | null {
  const count = index.fonts.length;
  if (bytes[8 + font] === 0) return null;
  const start = 8 + count + font * points * 2;
  return Array.from(bytes.subarray(start, start + points * 2), (b) => b / 255);
}

let latest = 0;

async function search(req: SearchRequest) {
  await ready;
  const t0 = performance.now();
  const letters = req.letters.filter((l) => l.strokes.length >= 2);
  const scored = await Promise.all(letters.map(scoreLetter));
  if (req.id < latest) return; // a newer request has started
  const count = index.fonts.length;

  // Each letter's distances are divided by that letter's median, so letters
  // that are easy or hard to match count equally; a missing glyph counts as 3.
  const combined = new Float32Array(count);
  for (const { scores } of scored) {
    const med = median(scores) || 1;
    for (let i = 0; i < count; i++) {
      const s = scores[i];
      combined[i] += Number.isFinite(s) ? s / med : 3;
    }
  }
  const order: number[] = [];
  for (let i = 0; i < count; i++) {
    const f = index.fonts[i];
    if (req.category !== 'all' && f.category !== (req.category as Category)) continue;
    if (req.weight !== 'all' && weightBucket[i] !== req.weight) continue;
    if (req.style !== 'all' && f.style !== req.style) continue;
    if (req.hide.length && tagsOf[i].some((t) => req.hide.includes(t))) continue;
    combined[i] = scored.length ? (combined[i] / scored.length) * popularityBias[i] : popularityBias[i];
    order.push(i);
  }
  // With nothing drawn yet, list the most used families.
  order.sort((a, b) => combined[a] - combined[b]);

  const focusIdx = letters.findIndex((l) => l.char === req.focus);
  const focusBytes = focusIdx >= 0 ? await files.get(req.focus) : undefined;
  const matches: Match[] = [];
  const byGroup = new Map<string, Match>();
  let next = 0;
  for (; next < order.length; next++) {
    const font = order[next];
    const leader = byGroup.get(groupOf[font]);
    if (leader) {
      leader.similar.push(fontName(index.fonts[font]));
      continue;
    }
    if (matches.length === req.limit) break;
    const m: Match = {
      font,
      score: combined[font],
      glyph: focusBytes ? glyphPoints(focusBytes, font) : null,
      similar: [],
    };
    byGroup.set(groupOf[font], m);
    matches.push(m);
  }
  post({
    type: 'results',
    id: req.id,
    matches,
    total: order.length,
    complete: next >= order.length,
    query: focusIdx >= 0 ? scored[focusIdx].query : null,
    ms: performance.now() - t0,
  });
}

// Requests are handled one at a time; while one runs, only the newest
// waiting request is kept, so fast drawing never builds up a queue.
let running = false;
let waiting: SearchRequest | null = null;

async function pump() {
  if (running) return;
  running = true;
  while (waiting) {
    const req = waiting;
    waiting = null;
    latest = req.id;
    try {
      await search(req);
    } catch (e) {
      post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }
  running = false;
}

self.onmessage = async (e: MessageEvent<InitRequest | SearchRequest | DetectRequest>) => {
  if (e.data.type === 'init') {
    dataDir = e.data.dir;
    gotDir();
  } else if (e.data.type === 'search') {
    waiting = e.data;
    void pump();
  } else if (e.data.type === 'detect') {
    const { id, strokes } = e.data;
    await ready;
    const guesses = detect(wasm, refs, index.chars, strokes).slice(0, 6);
    post({ type: 'guesses', id, guesses });
  }
};
