/**
 * Fonts Fontsketch can't search (paid, or bundled with an operating system)
 * that a Google Font is known to resemble closely. Only pairs with a real
 * connection are listed: a metric-compatible clone, a revival of the same
 * historical design, or a font drawn from the other's design. The paid fonts'
 * files are never used; this is a list of names.
 */
export interface Lookalike {
  name: string;
  /** paid: sold by a foundry. system: comes with Windows or macOS. */
  kind: 'paid' | 'system';
  url: string;
}

const wiki = (page: string) => `https://en.wikipedia.org/wiki/${page}`;

const ARIAL: Lookalike = { name: 'Arial', kind: 'system', url: wiki('Arial') };
const HELVETICA: Lookalike = { name: 'Helvetica', kind: 'paid', url: wiki('Helvetica') };
const FUTURA: Lookalike = { name: 'Futura', kind: 'paid', url: wiki('Futura_(typeface)') };
const BODONI: Lookalike = { name: 'Bodoni', kind: 'paid', url: wiki('Bodoni') };

/** Google Fonts family → the fonts it stands in for. */
export const LOOKALIKES: Record<string, Lookalike[]> = {
  // Metric-compatible: same widths, made to replace them.
  Arimo: [ARIAL, HELVETICA],
  Tinos: [{ name: 'Times New Roman', kind: 'system', url: wiki('Times_New_Roman') }],
  Cousine: [{ name: 'Courier New', kind: 'system', url: wiki('Courier_(typeface)') }],
  Carlito: [{ name: 'Calibri', kind: 'system', url: wiki('Calibri') }],
  Caladea: [{ name: 'Cambria', kind: 'system', url: wiki('Cambria_(typeface)') }],
  Gelasio: [{ name: 'Georgia', kind: 'system', url: wiki('Georgia_(typeface)') }],

  // Drawn after, or reviving, the same design.
  Jost: [FUTURA],
  'League Spartan': [FUTURA],
  'Libre Franklin': [{ name: 'Franklin Gothic', kind: 'paid', url: wiki('Franklin_Gothic') }],
  'Libre Baskerville': [{ name: 'Baskerville', kind: 'paid', url: wiki('Baskerville') }],
  'Libre Bodoni': [BODONI],
  'Bodoni Moda': [BODONI],
  'GFS Didot': [{ name: 'Didot', kind: 'paid', url: wiki('Didot_(typeface)') }],
  'EB Garamond': [{ name: 'Adobe Garamond', kind: 'paid', url: wiki('Garamond') }],
  Cinzel: [{ name: 'Trajan', kind: 'paid', url: wiki('Trajan_(typeface)') }],
  Michroma: [{ name: 'Eurostile', kind: 'paid', url: wiki('Eurostile') }],
  'Courier Prime': [{ name: 'Courier', kind: 'system', url: wiki('Courier_(typeface)') }],
  'Comic Neue': [{ name: 'Comic Sans', kind: 'system', url: wiki('Comic_Sans') }],
  Oswald: [{ name: 'Alternate Gothic', kind: 'paid', url: wiki('Franklin_Gothic#Alternate_Gothic') }],
  'Fira Sans': [{ name: 'FF Meta', kind: 'paid', url: wiki('FF_Meta') }],
  Cabin: [{ name: 'Gill Sans', kind: 'paid', url: wiki('Gill_Sans') }],

  // The usual free substitutes.
  Montserrat: [
    { name: 'Gotham', kind: 'paid', url: wiki('Gotham_(typeface)') },
    { name: 'Proxima Nova', kind: 'paid', url: 'https://www.marksimonson.com/fonts/view/proxima-nova' },
  ],
  Inter: [{ name: 'SF Pro', kind: 'system', url: wiki('San_Francisco_(sans-serif_typeface)') }],
  'Nunito Sans': [{ name: 'Avenir', kind: 'paid', url: wiki('Avenir_(typeface)') }],
  'Source Sans 3': [{ name: 'Myriad', kind: 'paid', url: wiki('Myriad_(typeface)') }],
  Arvo: [{ name: 'Rockwell', kind: 'paid', url: wiki('Rockwell_(typeface)') }],
  Anton: [{ name: 'Impact', kind: 'system', url: wiki('Impact_(typeface)') }],
};

/** Lookalikes for a card: its own family's, then those of the families grouped under it. */
export function lookalikesFor(families: string[]): Lookalike[] {
  const seen = new Set<string>();
  const out: Lookalike[] = [];
  for (const fam of families) {
    for (const l of LOOKALIKES[fam] ?? []) {
      if (seen.has(l.name)) continue;
      seen.add(l.name);
      out.push(l);
    }
  }
  return out;
}
