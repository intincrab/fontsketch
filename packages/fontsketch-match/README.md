# fontsketch-match

Find the Google Font closest to a hand-drawn letter. This is the matcher behind
[Fontsketch](https://fontsketch.intincrab.com): Rust compiled to WebAssembly,
comparing a drawing with the centre lines of 1,676 Google Fonts families and 346
italics in a few milliseconds. It runs in the browser and in Node, with no
dependencies and no server.

```sh
npm install fontsketch-match
```

```js
import { createMatcher } from 'fontsketch-match';

const matcher = await createMatcher();

// A drawing is a list of strokes; each stroke is a list of [x, y] points
// (or {x, y}) in any units, y pointing down. Size and position don't matter.
const g = [
  [[120, 40], [90, 38], [70, 60], [72, 90], [100, 104], [128, 88], [130, 60], [120, 40]],
  [[128, 50], [130, 140], [110, 170], [80, 172], [60, 160]],
];

const results = await matcher.match({ g }, { limit: 5 });
for (const { font, score } of results) console.log(font.name, font.category, score.toFixed(2));
```

Draw more than one letter to narrow it down: `matcher.match({ g, R, a })` ranks
the fonts that fit all of them.

## Where the glyph data comes from

The glyph data is 25 MB, so it lives in a separate package,
[`fontsketch-match-data`](https://www.npmjs.com/package/fontsketch-match-data),
and each character's file (about 380 KB) is read only when that character is
first matched.

- **Browser:** loaded from jsDelivr by default. To host it yourself, copy the
  files of `fontsketch-match-data` into your site and pass their URL:
  `createMatcher({ data: '/fontsketch-data/' })`.
- **Node:** `npm install fontsketch-match-data` and it is found on disk;
  without it, the CDN is used. A directory path also works:
  `createMatcher({ data: './data' })`.
- **Anything else:** pass a function, `data: (name) => myStore.get(name)`,
  that returns a file's bytes.

## API

### `createMatcher(options?) → Promise<Matcher>`

| Option | |
| --- | --- |
| `data` | Base URL, directory path, or `(name) => bytes`. See above. |
| `wasm` | Your own build of the matcher (bytes, module or URL). The package's is inlined. |

### `matcher.match(letters, options?) → Promise<MatchResult[]>`

`letters` maps characters to drawings: `{ a: strokes, R: strokes }`. Results are
closest first: `{ font, score, similar }`, where `score` is the distance relative
to a typical font (lower is closer) and `similar` lists lower-ranked variants of
the same design.

| Option | Default | |
| --- | --- | --- |
| `category` | `'all'` | `'sans-serif'`, `'serif'`, `'display'`, `'handwriting'` or `'monospace'` |
| `weight` | `'all'` | `'light'`, `'regular'` or `'bold'`: thirds of the stroke-thickness range |
| `style` | `'normal'` | `'italic'`, or `'all'` for both |
| `limit` | `20` | results to return |
| `groupSimilar` | `true` | one family per design, its variants in `similar` |

With no letters drawn, `match({})` lists the most used fonts.

### `matcher.recognize(strokes, { limit = 5 }?) → Promise<{ char, score }[]>`

Guesses which character a drawing is, closest first. Some shapes can't be told
apart once size is removed (`o O 0`, `c C`, `l I 1`), so check the first few.

### `matcher.glyph(font, char) → Promise<[x, y][] | null>`

A font's centre line for a character: 96 points in 0..1, y down. This is what
drawings are compared with, so it is useful for drawing an overlay. `font` is an
index, a `FontInfo` or a Fontsource id (`'eb-garamond'`, the upright style).

### `matcher.fonts`, `matcher.chars`

Every font as `{ id, family, name, category, style, weight, popularity, stroke, index }`,
and the characters with data: `a–z`, `A–Z`, `0–9` and `&`.

`matcher.preload(chars)` fetches glyph data ahead of time.

## Notes

- Matching runs on the calling thread and takes 10–50 ms per letter against all
  fonts. In a page, run it in a Web Worker to keep drawing smooth.
- It compares shape, not stroke thickness or fine serif detail: use the `weight`
  filter for weight, and a second letter rather than a more careful drawing.
- Only Google Fonts are included, so a paid font such as Helvetica gets its
  closest free alternative.
- `font.id` is the [Fontsource](https://fontsource.org) id. Load a result with
  `https://cdn.jsdelivr.net/fontsource/fonts/${id}@latest/latin-${weight}-${style}.woff2`,
  or link `https://fonts.google.com/specimen/${family}`.

## How it works

Each character of every font is rendered, thinned to a one-pixel centre line
and sampled to 96 points. A drawing is resampled the same way and compared with
every font's points. The full write-up is in the
[Fontsketch repository](https://github.com/intincrab/fontsketch#how-it-works).

## License

MIT for the code. The glyph data is derived from fonts by their authors, under
the SIL Open Font License or Apache 2.0.
