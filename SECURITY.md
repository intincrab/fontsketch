# Security policy

## Supported versions

The website at [fontsketch.intincrab.com](https://fontsketch.intincrab.com)
always runs the latest code. For the npm packages, fixes go into the latest
release only; upgrade to get a fix.

| Package | Supported |
|---|---|
| `fontsketch-match` 0.1.x | Yes |
| `fontsketch-match-data` 0.1.x | Yes |

## What counts

Fontsketch promises that what you draw never leaves your browser. Please report
anything that breaks that promise or lets data do more than be data, for
example:

- the page sending a drawing, or anything derived from it, to any server;
- script or markup injected into the page through font names, glyph data, the
  URL or anything else the page reads;
- a glyph data file (`fonts.json`, `u*.bin`, `refs.bin`) that makes the
  WebAssembly matcher read or write out of bounds, or makes the page or the
  package do anything but fail cleanly;
- a published npm package whose contents differ from what this repository
  builds.

A wrong match, a letter recognised as the wrong one, or a crash with an error
message is an ordinary bug: open an issue for it.

## Reporting a vulnerability

Please don't open a public issue. Report it privately:

1. On GitHub, go to the repository's **Security** tab and choose **Report a
   vulnerability**.
2. If that option isn't there, send a direct message to the maintainer on X
   ([@arcticlangoor](https://x.com/arcticlangoor)) and ask for a private
   channel.

Include the steps or file that show the problem, the browser or Node version
you used, and what happens. You'll get a reply within a week. Once a fix is
released, the report can be made public, with credit to you if you'd like it.
