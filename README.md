# Fontsketch

Draw a letter the way you remember it and find the Google Font with that shape.
Draw more letters (say a `g` and an `R`) to narrow it down. Matching runs in your
browser; nothing you draw is sent anywhere.

## How it works

1. **Fonts.** `scripts/fetch-fonts.mjs` downloads one upright Latin TTF per Google
   Fonts family (the weight closest to 400) from Fontsource, with popularity from
   Google Fonts' metadata. Icon, barcode and redaction fonts and the Noto script
   families are skipped: about 1,750 families.
2. **Preprocessing (Rust, `rust/prep`).** Each of `a–z A–Z 0–9 &` is rendered at
   128 px, thinned to a one-pixel centre line (Zhang–Suen), cleared of the short
   spurs thinning leaves at stroke corners, and sampled to 96 well-spread points
   normalised to a unit box. Exact duplicate families are dropped, leaving 1,676.
   Output: `public/data/u{codepoint}.bin` (~315 KB per character) and `fonts.json`.
3. **Matching (Rust → WebAssembly, `rust/wasm`, 37 KB).** The drawing is
   resampled to 96 points along its strokes, normalised the same way, and compared
   with every font by symmetric root-mean-square chamfer distance, trying three
   horizontal stretches. It runs in a Web Worker (`src/matcher.worker.ts`), about
   30–50 ms per letter for all fonts, so results update while you draw.
4. **Ranking.** Each letter's distances are divided by that letter's median, so
   letters count equally, then averaged across the letters drawn. A nudge of up to
   2% favours widely used families, and variants of one design (Playwrite's
   countries, "Infant", "SC", numbered sizes) collapse into one card.

`rust/core` holds the shared code, so the accuracy test measures exactly what
the browser runs.

## Accuracy

The preprocessor ends with a synthetic test: 600 glyph skeletons, skewed,
stretched, rotated ±5°, jittered and sometimes with a piece cut out, searched
against all 1,676 fonts.

| top-1 | top-5 | top-20 | median rank |
| ----- | ----- | ------ | ----------- |
| 52%   | 71%   | 85%    | 1           |

Real hand drawings are rougher than this, so read it as a ceiling. In practice
the method reliably sorts structure (one- vs two-story `g`, straight vs curved
`R` leg, `&` styles); drawing a second letter helps more than drawing carefully.
It ignores stroke weight (use the weight filter) and fine serif detail.

## Running it

Rust runs in Docker (`scripts/rust.sh`), so no local toolchain is needed.

```sh
npm install
npm run fonts   # download the fonts into fonts-cache/ (~125 MB, gitignored)
npm run data    # build public/data and print the accuracy report (~30 s)
npm run wasm    # build public/matcher.wasm
npm run dev     # http://localhost:5173
npm run build   # static site in dist/ (~20 MB, mostly glyph data)
npm run test:rust
```

`public/data` and `public/matcher.wasm` are committed, so `npm run dev` and
`npm run build` work without the first three steps.

## Layout

```
scripts/fetch-fonts.mjs   font download + manifest
scripts/rust.sh           runs cargo in the rust:1-slim container
rust/core                 normalise, sample, chamfer distance, data format
rust/prep                 render, skeletonise, write data, accuracy test
rust/wasm                 extern "C" exports for the worker
src/pad.ts                drawing canvas (perfect-freehand)
src/matcher.worker.ts     loads data on demand, scores, ranks, groups
src/main.ts               letters, filters, results
```

Fonts are licensed by their authors under the SIL Open Font License or Apache
2.0, and served to the page by Fontsource's CDN.
