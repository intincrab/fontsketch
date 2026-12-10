/**
 * Fonts Fontsketch can't search (paid, or bundled with an operating system)
 * that a Google Font is known to resemble. Only pairs with a real connection
 * are listed, and each says which:
 *
 *   metric      made to the same letter widths, as a drop-in replacement
 *   revival     revives the same historical type the paid font does
 *   based       its designer says it is inspired by or reworks it
 *   substitute  the usual free stand-in, without a direct lineage
 *
 * "revival" and "based" are taken from each font's own description in the
 * google/fonts repository. The paid fonts' files are never used; this is a
 * list of names.
 */
export interface Lookalike {
  name: string;
  /** paid: sold by a foundry. system: comes with Windows or macOS. */
  kind: 'paid' | 'system';
  url: string;
}

export type Relation = 'metric' | 'revival' | 'based' | 'substitute';

export interface LookalikeEntry {
  relation: Relation;
  fonts: Lookalike[];
}

const wiki = (page: string) => `https://en.wikipedia.org/wiki/${page}`;
const paid = (name: string, page: string, url = wiki(page)): Lookalike => ({ name, kind: 'paid', url });
const system = (name: string, page: string): Lookalike => ({ name, kind: 'system', url: wiki(page) });

const ARIAL = system('Arial', 'Arial');
const HELVETICA = paid('Helvetica', 'Helvetica');
const COURIER = system('Courier New', 'Courier_(typeface)');
const FUTURA = paid('Futura', 'Futura_(typeface)');
const FRANKLIN = paid('Franklin Gothic', 'Franklin_Gothic');
const ALTERNATE_GOTHIC = paid('Alternate Gothic', 'Franklin_Gothic#Alternate_Gothic');
const BASKERVILLE = paid('Baskerville', 'Baskerville');
const BODONI = paid('Bodoni', 'Bodoni');
const CASLON = paid('Adobe Caslon', 'Caslon');
const GARAMOND = paid('Adobe Garamond', 'Garamond');
const MINION = paid('Minion', 'Minion_(typeface)');
const TRAJAN = paid('Trajan', 'Trajan_(typeface)');
const FF_META = paid('FF Meta', 'FF_Meta');

const entry = (relation: Relation, ...fonts: Lookalike[]): LookalikeEntry => ({ relation, fonts });

/** Free font family (Google Fonts or Codeberg) → the fonts it stands in for. */
export const LOOKALIKES: Record<string, LookalikeEntry> = {
  // Same widths: text set in one reflows identically in the other.
  Arimo: entry('metric', ARIAL, HELVETICA),
  Tinos: entry('metric', system('Times New Roman', 'Times_New_Roman')),
  Cousine: entry('metric', COURIER),
  Carlito: entry('metric', system('Calibri', 'Calibri')),
  Caladea: entry('metric', system('Cambria', 'Cambria_(typeface)')),
  Gelasio: entry('metric', system('Georgia', 'Georgia_(typeface)')),

  // Revivals of the same historical type.
  'Libre Franklin': entry('revival', FRANKLIN),
  'Libre Baskerville': entry('revival', BASKERVILLE),
  Baskervville: entry('revival', BASKERVILLE),
  'Libre Bodoni': entry('revival', BODONI),
  'Bodoni Moda': entry('revival', BODONI),
  'GFS Didot': entry('revival', paid('Didot', 'Didot_(typeface)')),
  'EB Garamond': entry('revival', GARAMOND),
  'Libre Caslon Text': entry('revival', CASLON),
  'Libre Caslon Display': entry('revival', CASLON),
  'League Gothic': entry('revival', ALTERNATE_GOTHIC),
  'News Cycle': entry('revival', paid('News Gothic', 'News_Gothic')),
  'Sorts Mill Goudy': entry('revival', paid('Goudy Old Style', 'Goudy_Old_Style')),
  'Goudy Bookletter 1911': entry('revival', paid('Kennerley Old Style', 'Kennerley_Old_Style')),
  'Linden Hill': entry('revival', paid('Deepdene', 'Deepdene_(typeface)')),
  'Fanwood Text': entry('revival', paid('Fairfield', 'Fairfield_(typeface)')),

  // Inspired by, or a reworking of, the other design; then near-twins without a lineage.
  Jost: entry('based', FUTURA),
  'League Spartan': entry('based', FUTURA),
  'Public Sans': entry('based', FRANKLIN),
  Oswald: entry('based', ALTERNATE_GOTHIC),
  Anton: entry('substitute', system('Impact', 'Impact_(typeface)')),
  'Bebas Neue': entry('substitute', paid('Knockout', '', 'https://www.typography.com/fonts/knockout/overview')),
  Michroma: entry('based', paid('Eurostile', 'Eurostile')),
  Balthazar: entry('based', paid('Copperplate Gothic', 'Copperplate_Gothic')),
  // Codeberg: built on Datto's D-DIN, an open version of the German road-sign letters.
  'FOSS DIN': entry('based', paid('DIN 1451', 'DIN_1451')),
  Cinzel: entry('substitute', TRAJAN),
  'Cinzel Decorative': entry('substitute', TRAJAN),
  'Marcellus SC': entry('based', TRAJAN),
  'Cormorant Garamond': entry('substitute', GARAMOND),
  Cormorant: entry('substitute', GARAMOND),
  'Crimson Text': entry('substitute', MINION),
  'Crimson Pro': entry('substitute', MINION),
  'Source Serif 4': entry('based', paid('Fournier', 'Fournier_MT')),
  'Fira Sans': entry('based', FF_META),
  'Fira Sans Condensed': entry('based', FF_META),
  'Fira Sans Extra Condensed': entry('based', FF_META),
  Cabin: entry('based', paid('Gill Sans', 'Gill_Sans')),
  Overpass: entry('substitute', paid('Interstate', 'Interstate_(typeface)')),
  Inconsolata: entry('based', system('Consolas', 'Consolas')),
  Fraunces: entry(
    'based',
    paid('Cooper Black', 'Cooper_Black'),
    paid('Souvenir', 'Souvenir_(typeface)'),
    paid('Windsor', 'Windsor_(typeface)'),
  ),
  'Courier Prime': entry('substitute', COURIER),
  'Comic Neue': entry('substitute', system('Comic Sans', 'Comic_Sans')),

  // The usual free stand-ins.
  Montserrat: entry(
    'substitute',
    paid('Gotham', 'Gotham_(typeface)'),
    paid('Proxima Nova', '', 'https://www.marksimonson.com/fonts/view/proxima-nova'),
  ),
  Roboto: entry('substitute', HELVETICA),
  Inter: entry('substitute', system('SF Pro', 'San_Francisco_(sans-serif_typeface)')),
  'Open Sans': entry('substitute', system('Segoe UI', 'Segoe')),
  'Nunito Sans': entry('substitute', paid('Avenir', 'Avenir_(typeface)')),
  'Source Sans 3': entry('substitute', paid('Myriad', 'Myriad_(typeface)')),
  Arvo: entry(
    'substitute',
    paid('Rockwell', 'Rockwell_(typeface)'),
    paid('Memphis', 'Memphis_(typeface)'),
    paid('Stymie', 'List_of_American_Type_Founders_typefaces'),
  ),
};

const RELATION_TEXT: Record<Relation, string> = {
  metric: 'has the same letter widths as',
  revival: 'revives the same historical type as',
  based: 'is inspired by',
  substitute: 'is a common free stand-in for',
};

/** One sentence on how a family relates to the fonts it stands in for, for a tooltip. */
export function relationText(family: string, entry: LookalikeEntry): string {
  const names = entry.fonts.map((f) => f.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${family} ${RELATION_TEXT[entry.relation]} ${list}.`;
}

/** Lookalikes for a card: its own family's, then those of the families grouped under it. */
export function lookalikesFor(families: string[]): { fonts: Lookalike[]; why: string[] } {
  const seen = new Set<string>();
  const fonts: Lookalike[] = [];
  const why: string[] = [];
  for (const fam of families) {
    const e = LOOKALIKES[fam];
    if (!e) continue;
    const fresh = e.fonts.filter((l) => !seen.has(l.name));
    if (!fresh.length) continue;
    for (const l of fresh) seen.add(l.name);
    fonts.push(...fresh);
    why.push(relationText(fam, e));
  }
  return { fonts, why };
}
