# Contributing to Fontsketch

Thanks for helping. Fontsketch is small on purpose: one static page, a Rust
matcher compiled to WebAssembly, and glyph data built from Google Fonts.
Everything runs in the visitor's browser, and nothing they draw leaves it.
Contributions that keep it that way are the easiest to merge.

Good things to send:

- **Better matching**: a change to how drawings and fonts are compared, with
  the accuracy numbers before and after (see below).
- **Fewer recognition mix-ups**: the commonest today are `B`→`8`, `Y`→`y` and a
  one-storey `g`→`9`.
- **A fix** to the page, the drawing pad, the worker, the data scripts or the
  npm package.
- **Accessibility**: keyboard use, screen readers, reduced motion, small screens.
- **Docs**: a clearer sentence in the README or the package README.
- **A bug report** with the letter you drew (a screenshot helps), the font you
  expected, what came up instead, and your browser and OS.

For anything bigger (a new feature, more fonts, a change to the data format),
open an issue first, so we can agree on the shape before you write it.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report
security problems privately, as [SECURITY.md](SECURITY.md) describes, not in an
issue.

## Set up

You need Node 22 or later. `public/data` and `public/matcher.wasm` are
committed, so the site runs without anything else:

```bash
git clone https://github.com/intincrab/fontsketch.git
cd fontsketch
npm install
npm run dev           # http://localhost:5173
```

To change the Rust code or rebuild the data you also need Docker:
`scripts/rust.sh` runs cargo in a `rust:1-slim` container, so you don't need a
local toolchain (if you have one, the same cargo commands work directly).

```bash
npm run fonts         # download the fonts into fonts-cache/ (~145 MB, gitignored)
npm run data          # build public/data and print the accuracy report (~40 s)
npm run wasm          # build public/matcher.wasm
```

## Where things are

| Path | What it is |
|---|---|
| `src/main.ts` | The page: letters, recognition, filters, result cards |
| `src/pad.ts` | The drawing canvas |
| `src/matcher.worker.ts` | Loads glyph data on demand, scores, ranks and groups results |
| `src/detect-core.ts` | Letter recognition, shared by the worker and the test |
| `rust/core` | Normalising, resampling, the distance, the data format |
| `rust/prep` | Renders and thins every glyph, writes `public/data`, reports accuracy |
| `rust/wasm` | The `extern "C"` exports the worker and the package call |
| `scripts/fetch-fonts.mjs` | Downloads the fonts and writes their manifest |
| `scripts/build-refs.mjs` | Builds `refs.bin`, the reference set for recognition |
| `packages/fontsketch-match` | The npm package: the matcher, its types and its test |
| `packages/fontsketch-match-data` | The glyph data, packed for npm |

## Check your work

Every pull request should pass these:

```bash
npm run build         # type-check and build the site
npm run test:rust
```

- **If you changed matching** (anything in `rust/`, or how the worker ranks),
  run `npm run data` before and after and put both accuracy reports in the pull
  request. Run `npm run test:detect` (~5 min) too if recognition could change.
- **If you changed the page,** open it in a browser, draw a few letters and
  look at the results. Try a phone-sized window and the keyboard.
- **If you changed the package,** build its files and run its test:

  ```bash
  (cd packages/fontsketch-match-data && npm run prepack)
  (cd packages/fontsketch-match && npm run prepack && npm test)
  ```

## Rules

- **Drawings stay in the browser.** Never send a drawing, or anything derived
  from it, over the network, and don't add analytics that would.
- **Generated files are never edited by hand.** `public/data/*` and
  `public/matcher.wasm` come from the scripts above; commit them together with
  the change that produced them.
- **The site and the package rank the same way.** `src/matcher.worker.ts` and
  `packages/fontsketch-match/index.js` share the scoring, filters and grouping.
  Change one, change both.
- **The wasm exports are an interface.** The worker and the package both call
  them. Keep them backward compatible or update both callers.
- **Font names are data.** They reach the page through `textContent`, never
  `innerHTML`; keep it that way for anything that comes from `fonts.json`.
- **Fonts must be free to use.** Only add font sources whose licences allow it
  (OFL, Apache 2.0 and the like).

## Pull requests

- One change per pull request, with a short description: what was wrong, what
  you changed, and how you checked it (commands, browser, OS). Screenshots help
  a lot for anything visual.
- Say what you didn't test. "Ran on macOS only" is useful to know.
- **To show up as a contributor**, commit with an email linked to your GitHub
  account. GitHub credits commits by email, so an email it doesn't know makes
  the commit anonymous. Your private noreply address works:
  `git config user.email "<id>+<username>@users.noreply.github.com"` (find it
  under GitHub → Settings → Emails).

## License

By contributing, you agree that your contribution is licensed under the
[MIT License](LICENSE), like the rest of the project.
