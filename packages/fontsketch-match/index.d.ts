export type Category = 'sans-serif' | 'serif' | 'display' | 'handwriting' | 'monospace';
export type FontStyle = 'normal' | 'italic';
export type WeightBucket = 'light' | 'regular' | 'bold';

export interface FontInfo {
  /** Fontsource id, e.g. "eb-garamond". Upright and italic share it. */
  id: string;
  /** Google Fonts family name, e.g. "EB Garamond". */
  family: string;
  /** Family name plus " Italic" for italics. */
  name: string;
  category: Category;
  style: FontStyle;
  /** The weight the glyph data was built from (closest to 400). */
  weight: number;
  /** Google Fonts popularity rank (1 = most used). */
  popularity: number;
  /** Stroke thickness relative to letter size. */
  stroke: number;
  /** Position in `Matcher.fonts`. */
  index: number;
}

/** A point as [x, y] or {x, y}, in any units with y pointing down. */
export type Point = readonly [number, number] | { readonly x: number; readonly y: number };
/**
 * A drawing: a list of strokes, each a list of points, or flat (x, y) pairs
 * with a NaN pair between strokes. Size and position don't matter.
 */
export type Strokes = readonly (readonly Point[])[] | Float32Array;

export interface MatcherOptions {
  /**
   * Where the glyph data lives: an http(s) base URL, a directory path or file:
   * URL (Node), or a function that returns a file's bytes by name. Defaults to
   * the installed fontsketch-match-data package in Node, else jsDelivr.
   */
  data?: string | URL | ((name: string) => Promise<ArrayBuffer | Uint8Array>);
  /** Your own build of matcher.wasm (bytes, module or URL); the package's is inlined. */
  wasm?: string | URL | ArrayBuffer | Uint8Array | WebAssembly.Module;
}

export interface MatchOptions {
  category?: Category | 'all';
  /** Thirds of the stroke-thickness range. */
  weight?: WeightBucket | 'all';
  /** Default "normal": upright fonts only. */
  style?: FontStyle | 'all';
  /** Results to return. Default 20. */
  limit?: number;
  /** Show one family per design, with its variants in `similar`. Default true. */
  groupSimilar?: boolean;
}

export interface MatchResult {
  font: FontInfo;
  /** Distance relative to a typical font; lower is closer. */
  score: number;
  /** Variants of the same design that ranked lower (e.g. "Playwrite GB"). */
  similar: FontInfo[];
}

export interface Guess {
  char: string;
  /** Mean distance to the closest reference fonts; lower is closer. */
  score: number;
}

export declare const DATA_VERSION: string;

export declare function createMatcher(options?: MatcherOptions): Promise<Matcher>;

export declare class Matcher {
  private constructor();
  /** Characters with glyph data: a–z, A–Z, 0–9 and &. */
  readonly chars: string;
  /** Points per glyph centre line. */
  readonly points: number;
  readonly fonts: readonly FontInfo[];
  /** Ranks fonts by how well they fit the drawn letters, closest first. */
  match(letters: Readonly<Record<string, Strokes>>, options?: MatchOptions): Promise<MatchResult[]>;
  /** Guesses which character a drawing is, closest first. */
  recognize(strokes: Strokes, options?: { limit?: number }): Promise<Guess[]>;
  /** A font's centre line for a character as [x, y] points in 0..1, or null. */
  glyph(font: number | string | FontInfo, char: string): Promise<[number, number][] | null>;
  /** Fetches glyph data for these characters ahead of time. */
  preload(chars: Iterable<string>): Promise<void>;
  weightOf(font: number | string | FontInfo): WeightBucket;
}
