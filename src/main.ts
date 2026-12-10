import { lookalikesFor } from './lookalikes';
import { Pad, packStrokes, type Stroke } from './pad';
import { SCRIPT } from './script';
import { STYLE_TAGS } from './style-tags';
import type { Category, DetectRequest, FontIndex, InitRequest, FontInfo, FontStyle, Match, SearchRequest, StyleTag, WeightBucket, WorkerMessage } from './types';

const PAGE = 48;
const CATEGORIES: [Category | 'all', string][] = [
  ['all', 'All'],
  ['sans-serif', 'Sans'],
  ['serif', 'Serif'],
  ['display', 'Display'],
  ['handwriting', 'Handwriting'],
  ['monospace', 'Mono'],
];
const WEIGHTS: [WeightBucket | 'all', string][] = [
  ['all', 'Any weight'],
  ['light', 'Light'],
  ['regular', 'Regular'],
  ['bold', 'Bold'],
];
const STYLES: [FontStyle | 'all', string][] = [
  ['normal', 'Upright'],
  ['italic', 'Italic'],
  ['all', 'Both'],
];
const HIDES: [StyleTag, string][] = [
  ['pixel', 'Pixel'],
  ['techno', 'Techno'],
  ['geometric', 'Geometric'],
];
const CATEGORY_LABEL: Record<Category, string> = {
  'sans-serif': 'Sans serif',
  serif: 'Serif',
  display: 'Display',
  handwriting: 'Handwriting',
  monospace: 'Monospace',
};
const CSS_FALLBACK: Record<Category, string> = {
  'sans-serif': 'sans-serif',
  serif: 'serif',
  display: 'system-ui',
  handwriting: 'cursive',
  monospace: 'monospace',
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---- state -----------------------------------------------------------------

interface Letter {
  strokes: Stroke[];
  version: number;
}

let index: FontIndex | null = null;
const letters = new Map<string, Letter>(); // in the order they were first drawn
/** The letter on the pad; '' while its drawing has not been recognised yet. */
let active = '';
/** True while the letter on the pad is the page's guess, not the visitor's choice. */
let auto = true;
/** Every change to a drawing gets a new number, so the worker never reuses old scores. */
let versionSeq = 0;
let detectId = 0;
let detectFor: { key: string; version: number } | null = null;
let category: Category | 'all' = 'all';
let weight: WeightBucket | 'all' = 'all';
let style: FontStyle | 'all' = 'normal';
const hide = new Set<StyleTag>();
let limit = PAGE;
let requestId = 0;
let lastShown = 0;

const worker = new Worker(new URL('./matcher.worker.ts', import.meta.url), { type: 'module' });
worker.postMessage({ type: 'init', dir: SCRIPT.dir } satisfies InitRequest);
const pad = new Pad($('pad'), onDraw);

function drawn(): [string, Letter][] {
  return [...letters].filter(([c, l]) => c !== '' && l.strokes.length > 0);
}

// ---- searching -------------------------------------------------------------

let throttle = 0;
function onDraw(strokes: Stroke[], done: boolean) {
  const letter = letters.get(active) ?? { strokes: [], version: 0 };
  letter.strokes = strokes;
  letter.version = ++versionSeq;
  letters.set(active, letter);
  syncLetterUi();
  // While a stroke is in progress, search at most every 60 ms. When the pen
  // lifts, a guessed letter is recognised again (an R starts out as a P).
  if (done) {
    clearTimeout(throttle);
    throttle = 0;
    if (auto && strokes.length) detectLetter();
    else search();
  } else if (!throttle && active !== '') {
    throttle = window.setTimeout(() => {
      throttle = 0;
      search();
    }, 60);
  }
}

function search() {
  if (!index) return;
  const req: SearchRequest = {
    type: 'search',
    id: ++requestId,
    letters: drawn().map(([char, l]) => ({ char, version: l.version, strokes: packStrokes(l.strokes) })),
    focus: active,
    category,
    weight,
    style,
    hide: [...hide],
    limit,
  };
  worker.postMessage(req);
}

function detectLetter() {
  const l = letters.get(active);
  if (!index || !l?.strokes.length) return;
  detectFor = { key: active, version: l.version };
  const req: DetectRequest = { type: 'detect', id: ++detectId, strokes: packStrokes(l.strokes) };
  worker.postMessage(req);
}

function onGuesses(id: number, guesses: { char: string }[]) {
  if (id !== detectId || !auto || !detectFor || detectFor.key !== active) return;
  if (letters.get(active)?.version !== detectFor.version) return; // drawn on since
  // A letter already drawn separately is not offered again.
  const free = guesses.map((g) => g.char).filter((c) => c === active || !(letters.get(c)?.strokes.length ?? 0));
  if (!free.length) return;
  moveDrawing(free[0], true);
  showGuess(free.slice(1, 4));
  search();
}

worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const msg = e.data;
  if (msg.type === 'ready') {
    index = msg.index;
    // Families, not files: an italic is a style of a family already counted.
    const families = index.fonts.filter((f) => f.style !== 'italic');
    const codeberg = families.filter((f) => f.source === 'codeberg').length;
    const google = (families.length - codeberg).toLocaleString();
    $('status').textContent =
      SCRIPT.id === 'deva'
        ? `${google} Google Fonts with Devanagari`
        : codeberg
          ? `${google} Google Fonts and ${codeberg} from Codeberg`
          : `${google} Google Fonts`;
    $('foot-count').textContent = google;
    $('foot-codeberg').textContent = String(codeberg);
    $('foot-codeberg-part').hidden = codeberg === 0;
    hideEmptyFilters(index);
    search();
    if (auto) detectLetter(); // drawn before the fonts were ready
  } else if (msg.type === 'error') {
    $('status').textContent = `Something went wrong: ${msg.message}`;
  } else if (msg.type === 'guesses') {
    onGuesses(msg.id, msg.guesses);
  } else if (msg.id > lastShown) {
    lastShown = msg.id;
    showResults(msg.matches, msg.total, msg.complete, msg.query, msg.ms);
  }
};

// ---- results ---------------------------------------------------------------

const cards = new Map<number, HTMLLIElement>();
const fontLoads = new Map<string, Promise<void>>();

/** The page's name for a font file: upright and italic load as separate faces. */
const faceKey = (f: FontInfo) => (f.style === 'italic' ? `${f.id}-italic` : f.id);
const WEIGHT_NAME: Record<number, string> = {
  100: 'Thin',
  200: 'Extra Light',
  300: 'Light',
  500: 'Medium',
  600: 'Semibold',
  700: 'Bold',
  800: 'Extra Bold',
  900: 'Black',
};
const fontName = (f: FontInfo) => (f.style === 'italic' ? `${f.family} Italic` : f.family);

function loadFont(f: FontInfo): Promise<void> {
  const key = faceKey(f);
  let p = fontLoads.get(key);
  if (!p) {
    // Google Fonts come from Fontsource's CDN; the rest are hosted here.
    const url = f.source
      ? `${import.meta.env.BASE_URL}fonts/${key}.woff2`
      : `https://cdn.jsdelivr.net/fontsource/fonts/${f.id}@latest/${SCRIPT.subset}-${f.weight}-${f.style}.woff2`;
    const face = new FontFace(
      `fs-${key}`,
      `url(${url}) format("woff2")`,
      { weight: String(f.weight), style: f.style, display: 'swap' },
    );
    p = face.load().then((loaded) => {
      document.fonts.add(loaded);
    });
    p.catch(() => fontLoads.delete(key));
    fontLoads.set(key, p);
  }
  return p;
}

// Some display fonts (Boldonse, for one) draw letters far taller than their
// size: a card's fixed line would cut them off. Measure how tall the letters
// stand once the font is in, and shrink only those fonts to a usual height.
// Devanagari's vowel signs reach well above and below the letters, and fonts
// place them in their line very differently, so there each font's sample
// also gets the line height that keeps all of it in view.
interface Fit {
  /** Scale for fonts whose letters stand taller than usual (1 = as set). */
  scale: number;
  /** Line height for the sample, in em; undefined keeps the stylesheet's. */
  line?: number;
}
const fits = new Map<string, Fit>();
let measureCtx: CanvasRenderingContext2D | null | undefined;

function fitFor(f: FontInfo): Fit {
  const key = faceKey(f);
  let fit = fits.get(key);
  if (!fit) {
    fit = { scale: 1 };
    measureCtx ??= document.createElement('canvas').getContext('2d');
    if (measureCtx) {
      measureCtx.font = `${f.style} ${f.weight} 100px "fs-${key}"`;
      const m = measureCtx.measureText(SCRIPT.fitText);
      const up = m.actualBoundingBoxAscent / 100;
      const down = m.actualBoundingBoxDescent / 100;
      if (up + down > SCRIPT.fitInk) fit.scale = Math.max(0.55, SCRIPT.fitInk / (up + down));
      if (SCRIPT.id === 'deva') {
        // A line box sits around the font's own ascent and descent: find the
        // height at which the ink clears both its top and its bottom.
        const skew = (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 100;
        fit.line = Math.min(2.4, Math.max(1.5, 2 * up - skew, 2 * down + skew) + 0.08);
      }
    }
    fits.set(key, fit);
  }
  return fit;
}

// The big letter sits on the same baseline in every card, whatever room the
// font keeps above and below its letters, and shrinks only when its ink
// would leave the box (a tall script capital would run into the label).
interface Ink {
  /** The font's line box above and below the baseline, in em. */
  up: number;
  down: number;
  /** The specimen's ink above and below the baseline, in em. */
  inkUp: number;
  inkDown: number;
}
const inks = new Map<string, Ink>();

function inkFor(f: FontInfo, text: string): Ink | null {
  const key = `${faceKey(f)}|${text}`;
  let ink = inks.get(key);
  if (!ink) {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    if (!measureCtx) return null;
    measureCtx.font = `${f.style} ${f.weight} 100px "fs-${faceKey(f)}"`;
    const m = measureCtx.measureText(text);
    ink = {
      up: m.fontBoundingBoxAscent / 100,
      down: m.fontBoundingBoxDescent / 100,
      inkUp: m.actualBoundingBoxAscent / 100,
      inkDown: m.actualBoundingBoxDescent / 100,
    };
    inks.set(key, ink);
  }
  return ink;
}

/** Baseline at three quarters of the box; a little air kept at both edges. */
const BASELINE = 0.76;
const AIR = 0.03;

function placeSpecimen(li: HTMLLIElement) {
  const f = cardFonts.get(li);
  const el = li.querySelector<HTMLElement>('.specimen');
  if (!f || !el || li.classList.contains('pending') || li.classList.contains('failed')) return;
  const ink = inkFor(f, el.textContent ?? '');
  const size = parseFloat(getComputedStyle(el).fontSize);
  if (!ink || !size || !el.clientHeight || !(ink.up + ink.down)) return;
  const box = el.clientHeight / size; // em
  const base = BASELINE * box;
  const air = AIR * box;
  let scale = 1;
  if (ink.inkUp > 0) scale = Math.min(scale, (base - air) / ink.inkUp);
  if (ink.inkDown > 0) scale = Math.min(scale, (box - air - base) / ink.inkDown);
  scale = Math.max(0.4, scale);
  // Where the line box puts the baseline on its own, then the shift to ours.
  const natural = (box - (ink.up + ink.down)) / 2 + ink.up;
  el.style.setProperty('--spec-s', scale.toFixed(3));
  el.style.setProperty('--spec-y', `${(base - scale * natural).toFixed(3)}em`);
}

let placeQueued = false;
addEventListener('resize', () => {
  if (placeQueued) return;
  placeQueued = true;
  requestAnimationFrame(() => {
    placeQueued = false;
    for (const li of $('grid').children) placeSpecimen(li as HTMLLIElement);
  });
});

function showFont(li: HTMLLIElement, f: FontInfo) {
  loadFont(f).then(
    () => {
      const fit = fitFor(f);
      if (fit.scale < 1) li.style.setProperty('--fit', fit.scale.toFixed(3));
      if (fit.line) li.style.setProperty('--line', fit.line.toFixed(2));
      li.classList.remove('pending');
      placeSpecimen(li);
    },
    () => li.classList.replace('pending', 'failed'),
  );
}

// A card's font downloads only when the card comes near the screen: the list
// holds 48 cards, and most phones show a handful of them.
const cardFonts = new WeakMap<HTMLLIElement, FontInfo>();
const fontObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries, observer) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            const li = e.target as HTMLLIElement;
            observer.unobserve(li);
            showFont(li, cardFonts.get(li)!);
          }
        },
        { rootMargin: '400px 0px' },
      )
    : null;

const SVG = 'http://www.w3.org/2000/svg';

function overlay(glyph: number[] | null, query: number[] | null): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-0.1 -0.1 1.2 1.2');
  svg.setAttribute('class', 'fit');
  svg.setAttribute('aria-hidden', 'true');
  const dots = (pts: number[], cls: string, r: number) => {
    for (let i = 0; i < pts.length; i += 2) {
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('cx', pts[i].toFixed(3));
      c.setAttribute('cy', pts[i + 1].toFixed(3));
      c.setAttribute('r', String(r));
      c.setAttribute('class', cls);
      svg.append(c);
    }
  };
  if (glyph) dots(glyph, 'g', 0.022);
  if (query) dots(query, 'q', 0.014);
  return svg;
}

function cssSnippet(f: FontInfo): string {
  const fam = f.family.replace(/ /g, '+');
  const axes = f.style === 'italic' ? `ital,wght@1,${f.weight}` : `wght@${f.weight}`;
  return (
    `@import url('https://fonts.googleapis.com/css2?family=${fam}:${axes}&display=swap');\n` +
    `font-family: '${f.family}', ${CSS_FALLBACK[f.category]};` +
    (f.style === 'italic' ? '\nfont-style: italic;' : '')
  );
}

function outLink(href: string, text: string, label: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  a.setAttribute('aria-label', label);
  return a;
}

/** Google Fonts page link and a Copy CSS button that imports from Google. */
function googleActions(f: FontInfo): HTMLElement[] {
  const link = outLink(
    `https://fonts.google.com/specimen/${f.family.replace(/ /g, '+')}`,
    'Google Fonts ↗',
    `${fontName(f)} on Google Fonts`,
  );
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy CSS';
  copy.setAttribute('aria-label', `Copy CSS for ${fontName(f)}`);
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(cssSnippet(f));
      copy.textContent = 'Copied';
      copy.classList.add('done');
    } catch {
      copy.textContent = 'Copy failed';
    }
    setTimeout(() => {
      copy.textContent = 'Copy CSS';
      copy.classList.remove('done');
    }, 1400);
  });
  return [link, copy];
}

function makeCard(font: number): HTMLLIElement {
  const f = index!.fonts[font];
  const li = document.createElement('li');
  li.className = 'card pending';

  const top = document.createElement('div');
  top.className = 'card-top';
  const rank = document.createElement('span');
  rank.className = 'rank';
  top.append(rank);

  const specimen = document.createElement('div');
  specimen.className = 'specimen';
  specimen.style.fontFamily = `"fs-${faceKey(f)}", ${CSS_FALLBACK[f.category]}`;
  specimen.style.fontStyle = f.style;

  const name = document.createElement('h3');
  name.className = 'name';
  name.textContent = fontName(f);

  const meta = document.createElement('p');
  meta.className = 'meta';
  // Every face is shown at its regular weight unless the filter chose another,
  // so the weight is worth saying only when it isn't Regular.
  meta.textContent = f.weight === 400 ? CATEGORY_LABEL[f.category] : `${CATEGORY_LABEL[f.category]} · ${WEIGHT_NAME[f.weight] ?? f.weight}`;
  const similar = document.createElement('span');
  similar.className = 'similar';
  similar.hidden = true;
  meta.append(' ', similar);

  const sample = document.createElement('p');
  sample.className = 'sample';
  sample.style.fontFamily = specimen.style.fontFamily;
  sample.style.fontStyle = f.style;
  sample.textContent = SCRIPT.sample;
  sample.lang = SCRIPT.lang;
  specimen.lang = SCRIPT.lang;

  const also = document.createElement('p');
  also.className = 'also';
  also.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'actions';
  if (f.source === 'codeberg') {
    actions.append(
      outLink(f.link!, 'Codeberg ↗', `${fontName(f)} on Codeberg`),
      outLink(f.download!, 'Download ↗', `Download ${fontName(f)}`),
    );
  } else {
    actions.append(...googleActions(f));
  }

  li.append(top, specimen, name, meta, sample, also, actions);
  cardFonts.set(li, f);
  if (fontObserver) fontObserver.observe(li);
  else showFont(li, f);
  return li;
}

/** "Also close to Futura (paid)": the fonts Fontsketch can't search that this one stands in for. */
function showLookalikes(el: HTMLElement, families: string[]) {
  // The lookalikes are Latin designs: a Devanagari card has none to name.
  if (SCRIPT.id !== 'latin') return;
  const { fonts: list, why } = lookalikesFor(families);
  const key = list.map((l) => l.name).join('|');
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.hidden = list.length === 0;
  el.title = why.join(' ');
  const parts: (string | Node)[] = ['Also close to '];
  list.forEach((l, i) => {
    if (i) parts.push(i === list.length - 1 ? ' and ' : ', ');
    const a = document.createElement('a');
    a.href = l.url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = l.name;
    const item = document.createElement('span');
    item.append(a, ` (${l.kind === 'paid' ? 'paid' : 'system font'})`);
    parts.push(item);
  });
  el.replaceChildren(...parts);
}

/** The page's ease-out (--ease-out in style.css), for motion run from script. */
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** Where each card on screen is now, so a re-sort can glide from there. */
function measure(): Map<HTMLElement, DOMRect> {
  const rects = new Map<HTMLElement, DOMRect>();
  if (reduceMotion.matches) return rects;
  for (const li of $('grid').children) rects.set(li as HTMLElement, li.getBoundingClientRect());
  return rects;
}

function glide(before: Map<HTMLElement, DOMRect>, items: HTMLElement[]) {
  if (reduceMotion.matches) return;
  const duration = pad.drawing ? 180 : 250;
  const bottom = innerHeight + 200;
  let entering = 0;
  for (const li of items) {
    const now = li.getBoundingClientRect();
    if (now.top > bottom) continue; // off screen: nothing to see
    const was = before.get(li);
    for (const a of li.getAnimations()) if (a.id === 'glide') a.cancel();
    let anim: Animation;
    if (was) {
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      const sx = was.width / now.width;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) continue;
      anim = li.animate(
        [
          { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${was.height / now.height})` },
          { transformOrigin: 'top left', transform: 'none' },
        ],
        { duration, easing: EASE_OUT },
      );
    } else {
      anim = li.animate(
        [
          { opacity: 0, transform: 'translateY(14px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 250, delay: Math.min(entering++, 10) * 30, easing: EASE_OUT, fill: 'backwards' },
      );
    }
    anim.id = 'glide';
  }
}

function showResults(matches: Match[], total: number, complete: boolean, query: number[] | null, ms: number) {
  const fonts = index!.fonts;
  const used = drawn().map(([c]) => c);
  const specimenText = used.length ? used.join('') : SCRIPT.starter;
  const before = measure();

  const items = matches.map((m, i) => {
    let li = cards.get(m.font);
    if (!li) {
      li = makeCard(m.font);
      cards.set(m.font, li);
    }
    const best = i === 0 && used.length > 0;
    li.classList.toggle('best', best);
    // The list order already says the rank; only the first card gets a label.
    li.querySelector('.rank')!.textContent = best ? 'Best match' : '';
    const specimen = li.querySelector<HTMLElement>('.specimen')!;
    if (specimen.textContent !== specimenText) specimen.textContent = specimenText;
    specimen.dataset.len = String(Math.min(specimenText.length, 3));
    const similar = li.querySelector<HTMLElement>('.similar')!;
    similar.hidden = m.similar.length === 0;
    if (m.similar.length) {
      similar.textContent = `+${m.similar.length} similar`;
      similar.title = m.similar.join(', ');
    }
    showLookalikes(li.querySelector<HTMLElement>('.also')!, [fonts[m.font].family, ...m.similar.map((n) => n.replace(/ Italic$/, ''))]);
    li.querySelector('.fit')?.remove();
    if (m.glyph && query) {
      const svg = overlay(m.glyph, query);
      const title = document.createElementNS(SVG, 'title');
      title.textContent = `Your ${active} (dots) over the centre line of ${fonts[m.font].family}'s`;
      svg.prepend(title);
      li.querySelector('.card-top')!.append(svg);
    }
    return li;
  });
  $('grid').replaceChildren(...items);
  // The best card's box is larger, and the letter may have changed.
  for (const li of items) placeSpecimen(li);
  glide(before, items);

  $('more').hidden = complete;

  // On narrow screens the results sit below the pad, so name the best one here.
  const peek = $('peek');
  peek.hidden = !used.length || !matches.length;
  if (matches.length) peek.textContent = `Best match: ${fonts[matches[0].font].family} · see all ↓`;

  const title = $('results-title');
  const sub = $('results-sub');
  if (!used.length) {
    title.textContent = 'Draw a letter to start';
    sub.textContent = 'Until then, here are the most used Google Fonts.';
  } else {
    title.textContent = `Closest to your ${used.map((c) => `“${c}”`).join(' + ')}`;
    const narrow = used.length === 1 ? ' Draw another letter to narrow it down.' : '';
    sub.textContent = `${total.toLocaleString()} fonts compared in ${Math.max(1, Math.round(ms))} ms.${narrow}`;
  }
}

// ---- letters, tools, filters ----------------------------------------------

/** `announce` animates the pad's letter, for a change the visitor did not
    make themselves (the page recognised the drawing). */
function setActive(char: string, announce = false) {
  if (char !== active) {
    const padLetter = $('pad-letter');
    padLetter.textContent = char;
    padLetter.classList.remove('swap');
    if (announce) {
      void padLetter.offsetWidth; // restart the animation
      padLetter.classList.add('swap');
    }
  }
  active = char;
  syncLetterUi();
}

/** Files the drawing on the pad under another letter. */
function moveDrawing(to: string, announce = false) {
  if (to === active) return;
  const l = letters.get(active);
  letters.delete(active);
  if (l) letters.set(to, { strokes: l.strokes, version: ++versionSeq });
  setActive(to, announce);
}

function showGuess(alternatives: string[]) {
  const guess = $('guess');
  const said = document.createElement('span');
  said.append('Looks like ', Object.assign(document.createElement('b'), { textContent: active }), '.');
  const parts: (string | Node)[] = [said];
  if (alternatives.length) {
    parts.push(' Not it?');
    for (const c of alternatives) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c;
      b.setAttribute('aria-label', `It is ${/[A-Z]/.test(c) ? `a capital ${c}` : c === '&' ? 'an ampersand' : c}`);
      b.addEventListener('click', () => {
        auto = false;
        moveDrawing(c);
        hideGuess();
        search();
      });
      parts.push(b);
    }
  }
  guess.replaceChildren(...parts);
  guess.hidden = false;
}

function hideGuess() {
  $('guess').hidden = true;
}

/** The visitor picks a letter (button or key): it is theirs, not a guess. */
function selectLetter(char: string) {
  if (!index || !index.chars.includes(char)) return;
  hideGuess();
  const guessed = auto && (letters.get(active)?.strokes.length ?? 0) > 0;
  auto = false;
  if (guessed && !(letters.get(char)?.strokes.length ?? 0)) {
    // The drawing on the pad was the page's guess: this names it.
    moveDrawing(char);
    syncLetterUi();
    search();
    return;
  }
  letters.delete(''); // a drawing still waiting to be recognised
  setActive(char);
  pad.set(letters.get(char)?.strokes ?? []);
  syncLetterUi();
  search();
}

/** Clears the pad for another letter, recognised once drawn. */
function nextLetter() {
  auto = true;
  hideGuess();
  letters.delete('');
  setActive('');
  pad.set([]);
  syncLetterUi();
}

function syncLetterUi() {
  for (const b of $('letters').querySelectorAll<HTMLButtonElement>('button')) {
    const c = b.dataset.char!;
    b.setAttribute('aria-pressed', String(c === active));
    b.classList.toggle('drawn', (letters.get(c)?.strokes.length ?? 0) > 0);
  }
  const empty = !(letters.get(active)?.strokes.length ?? 0) && pad.all.length === 0;
  const hint = $('pad-hint');
  hint.hidden = !empty;
  if (active) hint.replaceChildren('Draw a ', Object.assign(document.createElement('b'), { textContent: active }), ' here');
  else hint.textContent = 'Draw any letter here';
  $('pad').setAttribute('aria-label', active ? `Drawing pad for the letter ${active}` : 'Drawing pad: draw any letter');
  $<HTMLButtonElement>('next').disabled = empty;
  // Nothing on the pad: nothing to undo or clear.
  $<HTMLButtonElement>('undo').disabled = empty;
  $<HTMLButtonElement>('clear').disabled = empty;
}

// Latin's buttons are in index.html, so the picker has its height before this
// runs; another script's replace them here, before the first paint.
function wireLetters() {
  if (SCRIPT.keys) {
    const picker = $('letters');
    picker.lang = SCRIPT.lang;
    picker.replaceChildren(
      ...SCRIPT.keys.flatMap((row) =>
        [...row].map((c, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.char = c;
          b.textContent = c;
          if (i === 0) b.className = 'row-start';
          return b;
        }),
      ),
    );
  }
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.scripts a')) {
    if (a.dataset.script === SCRIPT.id) a.setAttribute('aria-current', 'page');
  }
  for (const b of $('letters').querySelectorAll<HTMLButtonElement>('button')) {
    b.addEventListener('click', () => selectLetter(b.dataset.char!));
  }
  syncLetterUi();
}

/** Devanagari has no monospaced or italic fonts here: hide filters that
    would only ever show an empty list. */
function hideEmptyFilters(idx: FontIndex) {
  const categories = new Set(idx.fonts.map((f) => f.category));
  CATEGORIES.forEach(([value], i) => {
    if (value !== 'all') ($('category').children[i] as HTMLElement).hidden = !categories.has(value);
  });
  $('style').hidden = !idx.fonts.some((f) => f.style === 'italic');
  // A style toggle shows only where some font here carries that style.
  const families = new Set(idx.fonts.map((f) => f.family));
  const present = HIDES.map(([tag]) => STYLE_TAGS[tag].some((f) => families.has(f)));
  for (const [i, b] of [...$('hide').querySelectorAll('button')].entries()) b.hidden = !present[i];
  $('hide').hidden = !present.some(Boolean);
}

function buildSeg<T extends string>(id: string, options: [T, string][], get: () => T, set: (v: T) => void) {
  const wrap = $(id);
  for (const [value, label] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.textContent = label;
    b.addEventListener('click', () => {
      set(value);
      for (const o of wrap.children) o.setAttribute('aria-checked', String(o === b));
      limit = PAGE;
      search();
    });
    b.setAttribute('aria-checked', String(value === get()));
    wrap.append(b);
  }
}

/** Style toggles: each one leaves a style out of the results while pressed. */
function buildHide() {
  const wrap = $('hide');
  for (const [value, label] of HIDES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => {
      if (hide.has(value)) hide.delete(value);
      else hide.add(value);
      b.setAttribute('aria-pressed', String(hide.has(value)));
      limit = PAGE;
      search();
    });
    wrap.append(b);
  }
}

function setStrokes(strokes: Stroke[]) {
  const l = letters.get(active) ?? { strokes: [], version: 0 };
  l.strokes = strokes;
  l.version = ++versionSeq;
  letters.set(active, l);
  pad.set(strokes);
  syncLetterUi();
  search();
}

function clearLetter() {
  if (!auto) return setStrokes([]);
  // A guessed letter goes back to waiting for a drawing.
  letters.delete(active);
  hideGuess();
  setActive('');
  pad.set([]);
  syncLetterUi();
  search();
}

function undo() {
  const left = (letters.get(active)?.strokes ?? []).slice(0, -1);
  if (auto && !left.length) return clearLetter();
  setStrokes(left);
  if (auto) detectLetter();
}

$('undo').addEventListener('click', undo);
$('clear').addEventListener('click', clearLetter);
$('next').addEventListener('click', nextLetter);
$('reset').addEventListener('click', () => {
  letters.clear();
  limit = PAGE;
  nextLetter();
  search();
});
$('more').addEventListener('click', () => {
  limit += PAGE;
  search();
});

window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (target.closest('input, textarea, [contenteditable]')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 'Escape') {
    clearLetter();
  } else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1 && index?.chars.includes(e.key)) {
    // Letter keys switch letters, but leave Space/Enter on a focused button alone.
    selectLetter(e.key);
  }
});

wireLetters();
setActive('');
buildSeg('category', CATEGORIES, () => category, (v) => (category = v));
buildSeg('weight', WEIGHTS, () => weight, (v) => (weight = v));
buildSeg('style', STYLES, () => style, (v) => (style = v));
buildHide();
