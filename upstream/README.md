# Upstream provenance

The package lock pins the JavaScript comparison tools. `moon.mod` pins the MoonBit dependencies. Run `npm run generate` after `npm ci` to regenerate the vendored descriptors and the compiled registry input.

| Source | Pin | License | Use |
| --- | --- | --- | --- |
| [bpmn-moddle](https://github.com/bpmn-io/bpmn-moddle/tree/f35959afc443444b706a4f39542530134233db07) | 10.3.1 | MIT | BPMN, BPMNDI, DC, DI, and bioc JSON descriptors, BPMN-in-Color descriptor from the compiled module, XML comparison |
| [xml-mbt](https://github.com/moonbit-community/xml-mbt) | Milky2018/xml 0.6.1 | Apache-2.0 | Namespace-aware reader and XML writer |
| [bpmnlint](https://github.com/bpmn-io/bpmnlint/tree/2d3f24b146d85f926cda884eb000c7520341e3ff) | 12.2.0 | MIT | Rule and preset reference, differential lint |
| [bpmn-auto-layout](https://github.com/bpmn-io/bpmn-auto-layout/tree/50b69fe91732a64916fd09a90d24f749430d5858) | 1.3.0 | MIT per pinned README and npm metadata | Coverage oracle |
| [bpmn-js](https://github.com/bpmn-io/bpmn-js) | 18.33.1 | bpmn.io License | Navigation and import in the browser comparison harness |
| [bpmn-js-differ](https://github.com/bpmn-io/bpmn-js-differ/tree/70a1d81b04acef8d39179495816b91fff68c8970) | 4.0.0 | MIT | Semantic and geometry diff comparison |
| [bpmn-js-token-simulation](https://github.com/bpmn-io/bpmn-js-token-simulation/tree/b1ce5a9bc7836c2a57bd0900cedd297299324643) | 1.1.0 | MIT | Token trace comparison |
| [camunda-bpmn-moddle](https://github.com/camunda/camunda-bpmn-moddle) | 8.0.2 | MIT | Camunda 7 JSON descriptor |
| [zeebe-bpmn-moddle](https://github.com/camunda/zeebe-bpmn-moddle) | 2.0.1 | MIT | Zeebe JSON descriptor |
| [Zeebe element templates JSON schema](https://github.com/camunda/element-templates-json-schema) | 0.47.0 | MIT | Camunda 8 template fixture validation |

The descriptor generator normalizes line endings to LF. License notices supplied with the source packages are in [licenses](licenses/). The bpmn-js viewer and its visible watermark appear in the development-only `/compat.html` harness. The production entry point uses an original Preact interface and SVG renderer.

## Fixture provenance

All [BPMN and template fixtures](../compat/fixtures/) were written for this project. They contain synthetic workflow names, IDs, and extension values. The browser opens the intake fixture as its local example. Tests derive edited variants in memory and compare them with the pinned upstream implementations. The XML reader's depth limit of 512 elements bounds recursive model indexing and writing on all supported targets.

## Review corpus

The source pins for the nine JavaScript oracle and descriptor projects are recorded in [revisions.json](revisions.json). Each [inventory record](../compat/results/upstream-inventory.jsonl) identifies the source file at its commit, the repository's declared license, and the comparison or exclusion. The inventory includes every file ending in `.bpmn` or `.xml`, including fragments, snapshots, examples and negative tests. The inventory runner reads the original files from temporary source checkouts. The repository stores measurements and paths. The focused regression fixtures, benchmark generator, MoonBit editor, simulator and SVG renderer were written for this project. The project-specific license decision is pending.

The development harness loads bpmn-js NavigatedViewer for render and simulator comparisons and bpmn-js Modeler for editing comparisons. Its bpmn.io attribution remains visible in the reference images. Pixel comparisons use pngjs and pixelmatch as development dependencies.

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
