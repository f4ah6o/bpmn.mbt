# Upstream provenance

The [source revisions](revisions.json), [npm lockfile](../package-lock.json) and [MoonBit manifest](../moon.mod) identify the comparison tools and descriptor dependencies. Third-party notices are in [licenses](licenses/), including the [bpmn.io license](licenses/bpmn-js.txt) and the [Apache-2.0 notice for Milky2018/xml](licenses/xml-mbt.txt). The bpmn-auto-layout pin declares MIT in its README and npm metadata. Run `npm ci` and `npm run generate` to rebuild the descriptors and MoonBit registry.

The BPMN fixtures, benchmark generator, editor, simulator and SVG glyphs were authored for this project. The [inventory](../compat/results/upstream-inventory.jsonl) identifies third-party fixtures by source revision and path. The bpmn-js comparison harness retains the bpmn.io watermark. The [project license decision](../issues/open/20261202-project-license.md) is pending.

## Unicode text layout

The MoonBit renderer uses Unicode 17.0.0 East Asian Width and extended grapheme cluster data.
The versioned [Unicode Character Database](https://www.unicode.org/Public/17.0.0/ucd/) is distributed under the [Unicode License V3](licenses/unicode.txt).
The [generator](../scripts/unicode-layout-data.mjs) embeds the SHA-256 of each input and merges adjacent ranges with the same property.
Place `EastAsianWidth.txt`, `auxiliary/GraphemeBreakProperty.txt`, `emoji/emoji-data.txt`, and `DerivedCoreProperties.txt` in a temporary directory using their base filenames.
Run `node scripts/unicode-layout-data.mjs DIRECTORY` to regenerate the MoonBit tables.
The grapheme rules follow [UAX #29, revision 47](https://www.unicode.org/reports/tr29/tr29-47.html).

The regular MoonBit tests run all 766 cases from [Unicode 17.0.0 GraphemeBreakTest.txt](https://www.unicode.org/Public/17.0.0/ucd/auxiliary/GraphemeBreakTest.txt) on Native, JS, and Wasm GC.
To regenerate the test vectors, download that file and run
`node scripts/unicode-grapheme-conformance.mjs GraphemeBreakTest.txt > internal/render/unicode_grapheme_cases_wbtest.mbt`, then run `moon fmt`.
The generator verifies the source SHA-256 before emitting any cases.
