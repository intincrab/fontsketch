// The writing system the page searches, chosen by the link: `?script=deva`
// for Devanagari, Latin otherwise. Each has its own glyph data folder, built
// by `fontsketch-prep` with the same script name.

export interface Script {
  id: 'latin' | 'deva';
  /** Folder under data/ with fonts.json, refs.bin and the u*.bin files ('' for Latin). */
  dir: string;
  /** Fontsource subset whose font files the result cards load. */
  subset: string;
  /** Language of the script's own text, for the keys and the cards. */
  lang: string;
  /** Shown on each card in the font. */
  sample: string;
  /** Shown big on each card before anything is drawn. */
  starter: string;
  /** Rows of the letter picker; Latin's are written in index.html. */
  keys?: string[];
  /** Text measured to find fonts whose letters stand taller than usual, and
      the ink height (in em) above which a font is shrunk. */
  fitText: string;
  fitInk: number;
}

const LATIN: Script = {
  id: 'latin',
  dir: '',
  subset: 'latin',
  lang: 'en',
  sample: 'Sphinx of black quartz, judge my vow',
  starter: 'Ag',
  fitText: 'Hgjpy',
  fitInk: 1.05,
};

const DEVA: Script = {
  id: 'deva',
  dir: 'deva/',
  subset: 'devanagari',
  lang: 'hi',
  sample: 'देवनागरी लिपि में सुंदर अक्षर',
  starter: 'क',
  // Vowels, consonants, digits: the same characters as DEVA in rust/prep.
  keys: ['अआइईउऊऋएऐओऔ', 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह', '०१२३४५६७८९'],
  // The sample itself: Devanagari fonts here have no Latin letters to measure.
  fitText: 'देवनागरी लिपि में सुंदर अक्षर',
  fitInk: 1.5,
};

export const SCRIPT: Script = new URLSearchParams(location.search).get('script') === 'deva' ? DEVA : LATIN;
