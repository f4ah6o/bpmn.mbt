# Verification

See the [functional coverage audit](functional-coverage.md) for capability-level evidence and follow-up issues.

```sh
npm ci
npx playwright install chromium
npm test
```

| Phase | Checks |
| --- | --- |
| 0 · XML and metamodel | Core tests on Native, JS and Wasm GC. Bidirectional reparse with bpmn-moddle, typed accessors, vendor and per-document descriptors, QName and ID edits, mixed content, unresolved references and located XML errors. |
| 1 · Headless toolkit | Pinned lint preset comparison by rule, ID, severity and message. Native CLI status and diagnostic checks. Layout structure, lane and subprocess containment, orthogonal waypoints and identical serialization on all three targets. |
| 2 · Viewer and diff | Standalone SVG structure, deterministic SVG on JS and Wasm GC, semantic and geometry comparisons with bpmn-js-differ, browser import, fit, zoom, pan, downloads and representative screenshots. |
| 3 · Modeler core | Invalid-edit rollback, dependent edge deletion, edit/reparse, movement, exact undo and redo, and preservation of unrelated authored diagrams. |
| 4 · Modeler site | Playwright import and recovery, selection, focus, keyboard rename and history, drag, connection creation, exports, and mobile overflow. Run `scripts/check-site.sh` while the dev server listens on port 4173 for vlmkit integrity, copy, scroll, handler, interaction, focus, and breakpoint gates. |
| 5 · Extensions | Template schema fixtures, extension preservation and exact undo, lint panel, step/reset, exclusive and parallel paths, expanded subprocess and manual catch. The upstream browser harness compares flow traces with its watermark visible. |

## Oracle coverage

- `intake.bpmn` compares model structure, references, lint, and auto-layout shape and edge coverage. It also compares exclusive-choice traces against the upstream simulator.
- `collaboration.bpmn` and `parallel.bpmn` verify pools, lanes, bounds, expanded subprocess contents, message flows, annotations, and waypoints. The upstream layout oracle covers a narrower notation subset. The tests report those gaps at fixture level.
- `extensions.bpmn` uses the Camunda and Zeebe upstream registries separately because they collide when combined in the pinned upstream moddle implementation. The local registry keys properties by namespace. The local fixture also checks mixed content and unresolved references that upstream XML writing may lose.
- `dtd.bpmn` verifies the local DTD prohibition. Upstream XML parsing has a different DTD policy.
- `lint.bpmn` and an authored-DI variant of the intake fixture exercise findings from the two rule presets. The differential suite compares the emitted reports, including the rule versions' defaults for unnamed links and executable processes.
- The opt-in Exclusive Gateway order warning has separate Native, JS, and Wasm GC tests for XML order, reference ambiguity, and repairs. The Workbench regression checks the warning after clearing a default, keyboard navigation to the affected edge, export, and both repairs.
- The simulation suite compares ordered sequence-flow traces for exclusive choice and shared prefix, suffix, and branch coverage for parallel execution. Branch scheduling can differ.

Playwright writes screenshots to `test-results/`. The comparison harness is available through the development server.

## Benchmarks

Run `npm run build` then `npm run benchmark`. The script uses the same four fixtures on JS, Wasm GC, and the native CLI. Durations include binding marshaling or process startup, input reading, and stdout capture for the CLI.

Recorded on 2026-12-02 with Node v26.14.0 on Linux x64. Each cell is median / p95 in milliseconds over 30 samples after warm-up.

| Target | Parse | Layout | Render |
| --- | ---: | ---: | ---: |
| JS | 0.754 / 1.113 | 2.294 / 4.372 | 1.491 / 2.322 |
| Wasm GC | 0.501 / 0.922 | 1.244 / 1.899 | 0.838 / 1.391 |
| Native CLI | 4.627 / 5.671 | 4.771 / 6.802 | 6.026 / 12.345 |

## Review verification

| Review item | Evidence and reproduction |
| --- | --- |
| QName and atomic editing | Core and JS regressions use identical child text in two namespace scopes, including delete and reconnect. Tests check inverse references, DI endpoint references, and exact undo. |
| Viewer | The [notation inventory](notation.md) links each family to its fixtures. The browser oracle imports the actual `intake.preview-layout.bpmn` download in pinned bpmn-js and compares IDs, bounds, waypoints and endpoints. Install `xmllint` (`libxml2-utils` on Ubuntu) to validate the original and downloaded BPMN against the BPMN 2.0 schema. Playwright saves the download, `upstream.png`, `local.png`, `viewer-difference.png` and `viewer-metrics.json` in the test's directory under `test-results/`. |
| Simulator | Preflight, start and the browser share the validation rules. Tests cover boundary events, unsupported activities, missing and cross-scope endpoints, subprocess start selection, XOR choice, parallel join and manual catch. |
| Diff and history | Dedicated tests cover color-only changes, style references, repeated DI shapes with and without IDs, line-level XML reconstruction, the 50-entry default, zero history, failed commands and redo branching. |
| Package split | The public facade imports the internal modeling, render, layout, lint, diff, simulation and extension packages. Shared model/reference operations, graph indexing and DI helpers live in separate internal packages. The facade defines the public records and enum constructors. A consumer in `compat/public_api` imports only the public package and exercises the editor, simulator, drawing, options and diff on all three backends. |
| Generated tests | `compat/generated.test.mjs` replays fixed seeds across XML, QName references, graph endpoints and edit sequences. Failures print the seed, reduced node list and edits. |
| Modeler oracle | bpmn-js and the local editor create, move, reconnect and delete the same element, then undo and redo. The test compares semantic diffs, references, shape bounds, edge identities and unchanged routes at each step. The attachment records both reroutes for the changed edge. |
| CI and local artifacts | PRs and pushes to main run the three MoonBit backends, Node suites, browser comparisons, corpus gate and vlmkit. Manual dispatch adds the scale benchmarks. `npm run package:local` builds both distribution archives. |

The local acceptance run passed 17 MoonBit tests on each of Native, JS and Wasm GC, 38 Node tests, and 12 Playwright tests. The packaged MoonBit consumer exercised the public API, and the installed npm tarball ran the same XML diff on JS and Wasm GC. The vlmkit commands exited successfully. The interaction probe reported seven warnings on the selected Modeler tab, empty history and download controls. The focus scan had no findings and the width sweep passed at 39 widths.

### User Task work instructions

With the lockfile dependencies, pinned Chromium and current bindings in
`dist/bindings/`, run the two focused regressions.

```sh
node --test --test-reporter=spec compat/user-task-documentation.test.mjs
npm run test:browser -- compat/user-task-documentation.spec.mjs --workers=1
```

The API regression exercises the same XML edits on JS and Wasm GC, checks
unchanged drawing geometry and markup, and checks the exact undo and redo
states. The Chromium test saves its exact `intake-input.bpmn`,
`intake-added.bpmn` and `intake-updated.bpmn` downloads under the test output
directory. It validates those files with the BPMN 2.0 XSD from the pinned
`bpmn-moddle` package via Java 11+ or `xmllint`, and checks the documentation text
and warnings via `bpmn-moddle` itself. The [fixture and input strings](fixtures/user-task-documentation.mjs)
include Japanese text, multiline input and literal XML metacharacters. The only
serialized change between downloads is the documentation element or its text.

### Upstream fixtures

Run `npm run build` then `npm run test:inventory`. It downloads the nine pinned source archives into a temporary directory, evaluates their XML and BPMN fixtures, and compares every record to the checked-in [inventory](results/upstream-inventory.jsonl). Each row carries the upstream path, commit URL and repository license. The two projections compare identified model elements, owners, names and resolved references. Unknown vendor content and mixed XML receive separate focused tests.

Of 1,194 files, 39 omit the BPMN model namespace. Both parsers reject 120, including XML fragments, and bpmn-moddle alone accepts 12. Both parse 1,023 documents. All three projection comparisons agree for 1,006. The remaining 17 rows retain the direction of disagreement. Examples include duplicate IDs, out-of-schema containment, whitespace normalization and references that upstream serialization drops. For example, the inventory preserves the parser's reason for rejecting an undeclared namespace prefix even when bpmn-moddle accepts the file.

All 203 parsed rule fixtures agree on diagnostic ID and message using the default rule configuration. Each of the 29 rules has both positive and negative fixtures. Layout entries record containment violations, overlaps, undocked endpoints, proper segment crossings and repeated-run determinism for both implementations. Empty definitions and differing collaboration or subprocess coverage remain visible in the results. For 93 layout fixtures, the local implementation produced 91 layouts, all deterministic, and reported `layout-root-required` twice. The metrics found crossings in 22 of those layouts and no overlaps, containment violations or undocked endpoints. Upstream produced 93 deterministic layouts with crossings in six and containment violations in four. The project-authored branching fixture also gates the expected counts directly.

### Scale measurements

`npm run benchmark:scale` builds the native measurement executable and measures 100, 1,000 and 10,000 flow nodes. Inputs contain repeated ten-node chains with explicit incoming and outgoing references. Each operation runs once in a fresh process at each size. JS and Wasm use their public bindings. Native core timing begins after reading the XML and includes parsing and the selected operation. Native CLI timing also includes startup, I/O and output serialization. Peak RSS includes the process runtime. Size records use uncompressed bytes and gzip bytes.

`node scripts/browser-benchmark.mjs` runs the browser viewer comparison on Linux after the build. Each viewer receives the same pre-laid-out XML at each size. Render time ends when SVG insertion or upstream import and zoom complete. First frame is measured after two animation-frame callbacks. Timing starts after module initialization. Renderer RSS is a process high-water mark. For the native row the browser requests SVG from the native CLI through a Playwright binding. Its time includes process startup and transferring the SVG back to Chromium.

The [baseline](results/scale-before.jsonl), [current timings and sizes](results/scale.jsonl), and [browser measurements](results/browser-scale.jsonl) are machine-readable. The 10,000-node JS CPU profile of the original layout showed repeated string-key map lookup in node ranking. A priority queue now preserves the minimum in-degree and document-order tie break. Lint shares one reference traversal across its graph, DI and global checks. Measurements are single cold observations on Linux x64 with Node 26.14.0, so timing and RSS will vary between runs.

At 10,000 flow nodes, the before/after layout times were 4,078 / 3,290 ms on JS, 2,598 / 1,739 ms on Wasm GC and 1,696 / 951 ms for the native CLI. The final native process measured 739 ms inside the benchmark. Upstream layout took 904 ms in the final run.

## Local Viewer snapshots

The Viewer diagram-region baselines use Ubuntu 24.04 x64, the lockfile's
Playwright Chromium (revision 1255) and Noto Sans JP 5.3.1. The font is loaded
by the tests. Comparisons allow a 0.05 per-pixel color distance for
anti-aliasing variation.
The existing upstream differential snapshots measure a separate comparison
and use their own artifact paths.

To update the Viewer baselines after an intentional rendering change, run
the **Verify** workflow on the change branch with
`update-viewer-snapshots=true`. Download `verification-results`, review the
five PNGs under `viewer-baselines`, and copy them to
`compat/viewer-snapshots.spec.mjs-snapshots/`. Commit the reviewed images
and confirm the regular PR Verify run. On the matching environment,
`npx playwright test compat/viewer-snapshots.spec.mjs --update-snapshots=all`
previews a baseline update locally.

Verify runs the snapshots in the browser suite and repeats them separately
with the line-break mutation enabled. This run checks that the mismatch
produces all three PNGs under `test-results/viewer-recheck` in the
`verification-results` artifact.

### Layout quality metrics

The pinned inventory records proper crossings, pairs of segments sharing a positive collinear length, and pairs meeting at an endpoint without overlapping.
The segment counts compare different edge representations and ignore zero-length segments.
Route length is the sum of Euclidean segment lengths, bends count non-collinear consecutive segments, and area is the bounding rectangle of all shapes and route points.
Lengths and area are rounded to three decimals.
Run `node scripts/inventory.mjs DIRECTORY --measure-layout` on the extracted pinned sources to include wall-clock runtime in milliseconds for each layout.
The timed interval covers layout generation and any parsing needed to load the generated BPMN.
Runtime depends on the environment and is omitted from the checked-in diff gate.

### XML inventory differences

The complete 1,194-row pinned inventory contains 12 parser acceptance differences and 17 semantic projection mismatches.
[XML difference classifications](xml-differences.json) identify each affected fixture, comparison direction, and supporting observation.
The analysis treats XML acceptance separately from BPMN schema validity and from preservation of authored data.
Examples include invalid input accepted by the upstream reader and upstream loss of numeric carriage returns or whitespace-delimited references.
The [XML attribute normalization rules](https://www.w3.org/TR/xml/#AVNormalize) and [BPMN 2.0.2 schemas](https://www.omg.org/spec/BPMN/machine-readable) inform the classifications.
`npm run test:inventory` checks that all observed differences have a matching classification.
