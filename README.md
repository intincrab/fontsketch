<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.png">
    <img src="docs/wordmark-light.png" alt="Fontsketch" width="300">
  </picture>
</p>

<p align="center">
  <b>Draw a letter the way you remember it. Find the font.</b><br>
  1,676 Google Fonts and 30 open-licensed fonts from Codeberg, matched in your browser while you draw.
</p>

<p align="center">
  <a href="https://fontsketch.intincrab.com"><b>Open Fontsketch</b></a>
</p>

<p align="center">
  <img src="docs/demo.webp" alt="Drawing a g and then an R: the page recognises each letter and the closest fonts re-sort as you draw" width="100%">
</p>

## What it does

- **Just draw.** There's no letter to pick first. When you lift the pen, Fontsketch
  recognises the letter and offers three one-tap corrections in case it guessed wrong.
- **Narrow it down.** Draw a second letter (a `g`, then an `R`) and the list
  reorders to the fonts that fit both.
- **Italics too.** Switch the filter from Upright to Italic (or Both) to search the
  349 italic styles.
- **Free fonts beyond Google.** 30 families from Codeberg, all under the SIL Open
  Font License, are searched alongside Google Fonts. Their cards link to the project
  and its download instead. The list, with where each file comes from, is
  `scripts/codeberg-fonts.json`.
- **Paid fonts, by name.** Fontsketch only searches free fonts, but when a result is
  a known stand-in for a paid or system font (Jost for Futura, Montserrat for Gotham,
  Arimo for Arial), its card says so. The list is in `src/lookalikes.ts`; only the names
  are used, never the paid fonts themselves.
- **Take it with you.** Filter by style and weight, open any result on Google Fonts,
  or copy its CSS.
- **Private.** Matching runs in your browser. Nothing you draw is sent anywhere.

## How it matches

<p align="center">
  <img src="docs/how-it-matches.png" alt="A g from David Libre, its centre line as 96 points, a hand-drawn g laid over it at distance 0.019 (closest of 1,676), and the same drawing over Montserrat's one-storey g at distance 0.093 (1,444th)" width="100%">
</p>

Every font's letter is reduced to its centre line, 96 points in a unit box. Your
drawing gets the same treatment and is compared with all of them at once; the
closer the dots sit, the smaller the distance and the higher the font ranks. The
figure is real output for the `g` in the demo above: David Libre is the closest of
all 1,676, and Montserrat's one-storey `g` comes 1,444th.

1. **Fonts.** `scripts/fetch-fonts.mjs` downloads one Latin TTF per Google Fonts
   family (the weight closest to 400) from Fontsource, plus its italic where it has one, with popularity from
   Google Fonts' metadata. Icon, barcode and redaction fonts and the Noto script
   families are skipped. `scripts/codeberg.mjs` then fetches the Codeberg fonts
   listed in `scripts/codeberg-fonts.json` (from each repository or release) and
   makes a small Latin WOFF2 of each for the result cards, which this site serves
   itself.
2. **Centre lines (Rust, `rust/prep`).** Each of `a–z A–Z 0–9 &` is rendered at
   128 px, thinned to a one-pixel line (Zhang–Suen), cleaned of the short spurs
   thinning leaves at corners, and sampled to 96 evenly spread points. Exact
   duplicate families are dropped, leaving 1,706 upright fonts and 349 italics. The
   output is one file per character in `public/data` (about 380 KB each) plus
   `fonts.json`.
3. **Matching (Rust → WebAssembly, `rust/wasm`, 37 KB).** Your strokes are
   resampled to 96 points, normalised the same way, and scored against every font
   by symmetric chamfer distance, trying three horizontal stretches. It runs in a
   Web Worker in 30–50 ms per letter, so results move while you draw.
4. **Ranking.** Each letter's distances are divided by that letter's median so
   letters count equally, then averaged. A nudge of up to 2% favours widely used
   families, and variants of one design (Playwrite's countries, "SC", numbered
   sizes) fold into one card.
5. **Recognising the letter.** `scripts/build-refs.mjs` cuts a reference set from
   the same data: every character in 50 widely used fonts across sans, serif,
   script, display and mono (`refs.bin`, 594 KB). When the pen lifts, the drawing
   is scored against each character's references (`src/detect-core.ts`, about
   60 ms); the closest becomes the letter and the next three become corrections.

`rust/core` holds the code the browser and the tests share, so the accuracy
numbers below measure exactly what the site runs.

## How well it works

**Finding the font.** The preprocessor ends with a synthetic test: 600 glyph
centre lines, skewed, stretched, rotated by up to 5°, jittered and sometimes with a
piece cut out, searched against all 2,055 upright and italic fonts.

| Right font first | In the top 5 | In the top 20 | Median rank |
| :--------------: | :----------: | :-----------: | :---------: |
|       51%        |     71%      |      84%      |      1      |

Real drawings are rougher, so read this as a ceiling. The method reliably sorts
structure (one- or two-storey `g`, straight or curved `R` leg, `&` styles), and a
second letter helps more than drawing carefully. It ignores stroke weight (use the
weight filter) and fine serif detail.

**Recognising the letter.** `npm run test:detect` draws the glyphs of 40 fonts
outside the reference set, clean and roughened, and asks for all 63 characters:
2,520 drawings in all.

|           | Right first | Right first, counting look-alikes | Right within the 3 corrections |
| --------- | :---------: | :-------------------------------: | :----------------------------: |
| Clean     |     76%     |                87%                |              92%               |
| Roughened |     71%     |                85%                |              91%               |

Look-alikes are shapes no drawing can separate once size is removed: `o O 0`,
`c C`, `s S`, `l I 1` and so on. The commonest real mistakes are `g`/`9`, `t`/`f`,
`B`/`8` and `j`/`J`.

## Run it

Rust runs in Docker (`scripts/rust.sh`), so you don't need a local toolchain.
`public/data` and `public/matcher.wasm` are committed, so `npm install` and
`npm run dev` are enough to start.

```sh
npm install
npm run dev           # http://localhost:5173
npm run build         # static site in dist/ (~20 MB, mostly glyph data)
```

To rebuild the data and the matcher from the fonts:

```sh
npm run fonts         # download the fonts into fonts-cache/ (~145 MB, gitignored)
npm run fonts:codeberg  # refresh only the Codeberg fonts (needs fontTools for the previews)
npm run data          # build public/data and print the accuracy report (~30 s)
npm run wasm          # build public/matcher.wasm
npm run test:rust
npm run test:detect   # letter recognition accuracy (~5 min)
```

## Use it in your own code

The matcher is on npm as [`fontsketch-match`](packages/fontsketch-match), for
the browser and Node:

```js
import { createMatcher } from 'fontsketch-match';

const matcher = await createMatcher();
const results = await matcher.match({ g: strokes }); // strokes: [[[x, y], ...], ...]
console.log(results[0].font.name);
```

The glyph data is published separately as `fontsketch-match-data`. To release
both, rebuild the data and wasm, then run `npm publish` in each folder under
`packages/`; their `prepack` scripts copy in `public/data` and
`public/matcher.wasm`.

## Project map

```
scripts/fetch-fonts.mjs   font download and manifest
scripts/build-refs.mjs    reference set for letter recognition
scripts/rust.sh           runs cargo in the rust:1-slim container
rust/core                 normalise, sample, chamfer distance, data format
rust/prep                 render, thin, write data, accuracy test
rust/wasm                 extern "C" exports for the worker
src/pad.ts                drawing canvas
src/matcher.worker.ts     loads data on demand, scores, ranks, groups
src/detect-core.ts        letter recognition (worker and test)
src/main.ts               letters, recognition, filters, results
packages/fontsketch-match  the npm package (matcher, types, tests)
packages/fontsketch-match-data  the glyph data, packed for npm
```

## Credits

- **Fonts** belong to their authors, under the SIL Open Font License or Apache 2.0.
  Google Fonts are served to the page by [Fontsource](https://fontsource.org). The
  Codeberg fonts are by Ariel Martín Pérez, Michele Casanova, pprmint., Onno van den
  Dungen (Arcticons), Joseph Steck, Charles Nix for Datto (D-DIN, which FOSS DIN builds
  on), Ben Busby, Gary Hammock, Idrees Hassan (Monocraft), Nikita Volchenkov and
  Akimons; each card links to its project.
- **Colours** are combination no. 340 from Sanzo Wada's _A Dictionary of Color
  Combinations_: neutral grey, black, peach red and sea green.
- **Type** is [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif)
  and [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono).
- **Strokes** are drawn with [perfect-freehand](https://github.com/steveruiz/perfect-freehand).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md)
covers setting up, where things are, the checks to run and the rules (drawings
never leave the browser). Everyone taking part follows the
[Code of Conduct](CODE_OF_CONDUCT.md), and security problems are reported
privately, as [SECURITY.md](SECURITY.md) describes.

## License

MIT. The fonts and the glyph data derived from them are under their own licences (see Credits).
