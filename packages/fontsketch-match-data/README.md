# fontsketch-match-data

Glyph data for [`fontsketch-match`](https://www.npmjs.com/package/fontsketch-match):
the centre lines of `a–z A–Z 0–9 &` in 1,676 Google Fonts families and 346
italics, as 96 points per glyph.

You don't use this package directly. Install it next to `fontsketch-match` in
Node to read the data from disk, or copy its files into your site to host them
yourself; otherwise `fontsketch-match` loads them from jsDelivr.

## Files

- `fonts.json`: the font list (`chars`, `points`, and per font its id, family,
  category, style, weight, popularity and stroke thickness).
- `u0061.bin` … one per character, named by code point: a `u32` font count, a
  `u32` point count, one presence byte per font, then each font's points as
  (x, y) bytes scaled 0..255.
- `refs.bin`: 50 popular fonts for every character, used for recognition.

## License

The data is derived from fonts by their authors, under the SIL Open Font License
or Apache 2.0, downloaded from [Fontsource](https://fontsource.org). The packaging
is MIT.
