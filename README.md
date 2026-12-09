# Fontsketch

Draw a letter the way you remember it and find the Google Font with that shape.
You don't have to say which letter it is: the page recognises it, and you can
correct it with one tap. Draw more letters (say a `g` and an `R`) to narrow it down. Matching runs in your
browser; nothing you draw is sent anywhere.

**Try it: [fontsketch.vercel.app](https://fontsketch.vercel.app)**

![Drawing a g and then an R: the page recognises each letter and the closest fonts re-sort as you draw](docs/demo.webp)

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

5. **Recognising the letter.** `scripts/build-refs.mjs` cuts a reference set out
   of the glyph data: all 63 characters in 50 widely used fonts spread across
   sans, serif, script, display and mono (`public/data/refs.bin`, 594 KB). When
   the pen lifts, the drawing is scored against each character's references with
   the same wasm matcher, and a character's score is the mean of its three
   closest fonts (`src/detect-core.ts`, about 60 ms). The best guess becomes the
   letter; the next three are offered as corrections. Picking a letter or typing
   one names the drawing outright.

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

Letter recognition is tested the same way by `npm run test:detect`: glyphs of 40
fonts outside the reference set, as drawn and roughened, against all 63
characters (2,520 drawings).

|           | right first | first, counting look-alikes | in top 3 (the guess or a correction) |
| --------- | ----------- | --------------------------- | ------------------------------------ |
| clean     | 76%         | 87%                         | 92%                                  |
| roughened | 71%         | 85%                         | 91%                                  |

Look-alikes are shapes no drawing can separate once size is removed (`o O 0`,
`c C`, `s S`, `l I 1` …). The commonest real mistakes are `g`/`9`, `t`/`f`,
`B`/`8` and `j`/`J`.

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
npm run test:detect   # letter recognition accuracy (~5 min)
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
scripts/build-refs.mjs    reference set for letter recognition
src/detect-core.ts        letter recognition (worker and test)
src/main.ts               letters, recognition, filters, results
```

Fonts are licensed by their authors under the SIL Open Font License or Apache
2.0, and served to the page by Fontsource's CDN.
