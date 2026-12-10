export type Category = 'sans-serif' | 'serif' | 'display' | 'handwriting' | 'monospace';
export type WeightBucket = 'light' | 'regular' | 'bold';
export type FontStyle = 'normal' | 'italic';

export interface FontInfo {
  id: string;
  family: string;
  category: Category;
  /** The weight the glyph data was built from (and that results load). */
  weight: number;
  /** Upright or italic; a family with both has an entry for each. */
  style: FontStyle;
  /** Google Fonts popularity rank (1 = most used); fonts from elsewhere follow all of them. */
  popularity: number;
  /** Stroke thickness relative to letter size. */
  stroke: number;
  /** Set for fonts that are not on Google Fonts, with their project page and a download link. */
  source?: 'codeberg';
  link?: string;
  download?: string;
}

export interface FontIndex {
  chars: string;
  points: number;
  fonts: FontInfo[];
}

export interface LetterQuery {
  char: string;
  /** Bumped by the page whenever this letter's drawing changes. */
  version: number;
  /** x, y pairs in canvas units with a NaN pair between strokes. */
  strokes: Float32Array;
}

export interface SearchRequest {
  type: 'search';
  id: number;
  letters: LetterQuery[];
  /** The letter whose comparison overlay to return. */
  focus: string;
  category: Category | 'all';
  weight: WeightBucket | 'all';
  style: FontStyle | 'all';
  /** Styles to leave out, by Google Fonts' own tags. */
  hide: StyleTag[];
  limit: number;
}

/** Google Fonts style tags a visitor can leave out of the results. */
export type StyleTag = 'pixel' | 'techno' | 'geometric';

/** Tells the worker which script's data folder to read (`''` or `deva/`). */
export interface InitRequest {
  type: 'init';
  dir: string;
}

/** Asks which character a drawing is. */
export interface DetectRequest {
  type: 'detect';
  id: number;
  /** x, y pairs in canvas units with a NaN pair between strokes. */
  strokes: Float32Array;
}

export interface Match {
  font: number;
  /** Combined distance relative to a typical font (lower = closer). */
  score: number;
  /** Font skeleton points for the focus letter, normalised 0..1 (x, y, ...). */
  glyph: number[] | null;
  /** Lower-ranked families of the same design (e.g. Playwrite variants). */
  similar: string[];
}

export type WorkerMessage =
  | { type: 'ready'; index: FontIndex }
  | { type: 'error'; message: string }
  | { type: 'guesses'; id: number; guesses: { char: string; score: number }[] }
  | {
      type: 'results';
      id: number;
      matches: Match[];
      /** Fonts passing the filters. */
      total: number;
      /** True when every font passing the filters is in `matches`. */
      complete: boolean;
      /** The focus drawing as the matcher saw it, normalised 0..1. */
      query: number[] | null;
      ms: number;
    };
