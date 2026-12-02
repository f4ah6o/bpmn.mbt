# Functional coverage audit

Audited after the three compatibility changes merged on 2026-12-02.
The baseline is [main at `eff75762c41dd88e84517a55a62ea36368b285f0`](https://github.com/f4ah6o/bpmn.mbt/commit/eff75762c41dd88e84517a55a62ea36368b285f0).
The review accepted heads `6c6d43d`, `fc52142`, and `6bde0ee`. Five follow-up issues below record the remaining rendering and editing cases.

`implemented` means the stated behavior passed the cited checks.
`partially implemented` means the checks establish a subset and identify a boundary.
`unsupported` means the local entry point lacks or rejects the stated operation.
`intentionally different` means the local implementation has its own tested contract for that behavior.
`unverified` means the available evidence is insufficient for a decision.

## Oracle pins and licenses

The six existing source pins are recorded with their license files in [upstream provenance](../upstream/README.md) and [the source revision manifest](../upstream/revisions.json).
The three transitive versions below are from the root [npm lockfile](../package-lock.json).
The properties panel and element templates were inspected from temporary source archives at the commits below. Their npm metadata reports those commits as `gitHead`. The source archives are used only for this audit.

| Oracle | Version | Source commit and license |
| --- | --- | --- |
| bpmn-moddle | 10.3.1 | [`f35959a` · MIT](https://github.com/bpmn-io/bpmn-moddle/blob/f35959afc443444b706a4f39542530134233db07/LICENSE) |
| bpmnlint | 12.2.0 | [`2d3f24b` · MIT](https://github.com/bpmn-io/bpmnlint/blob/2d3f24b146d85f926cda884eb000c7520341e3ff/LICENSE) |
| bpmn-auto-layout | 1.3.0 | [`50b69fe` · MIT](https://github.com/bpmn-io/bpmn-auto-layout/blob/50b69fe91732a64916fd09a90d24f749430d5858/LICENSE) |
| bpmn-js | 18.33.1 | [`b912431` · bpmn.io license with watermark requirement](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/LICENSE) |
| bpmn-js-differ | 4.0.0 | [`70a1d81` · MIT](https://github.com/bpmn-io/bpmn-js-differ/blob/70a1d81b04acef8d39179495816b91fff68c8970/LICENSE) |
| bpmn-js-token-simulation | 1.1.0 | [`b1ce5a9` · MIT](https://github.com/bpmn-io/bpmn-js-token-simulation/blob/b1ce5a9bc7836c2a57bd0900cedd297299324643/LICENSE) |
| moddle | 8.2.1 | [`3124e6a` · MIT](https://github.com/bpmn-io/moddle/blob/3124e6ac3d5c06330e2e650973058c02b610df40/LICENSE) |
| moddle-xml | 12.3.2 | [`80de2ff` · MIT](https://github.com/bpmn-io/moddle-xml/blob/80de2ff167c120dc80327addb82e366a6511ef95/LICENSE) |
| diagram-js | 15.30.1 | [`a6c16f8` · MIT](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/LICENSE) |
| bpmn-js-properties-panel | 5.65.4 | [`01026a4` · MIT](https://github.com/bpmn-io/bpmn-js-properties-panel/blob/01026a41fc86750bc0d25e9ec279684f50d26aa2/LICENSE) |
| bpmn-js-element-templates | 2.41.0 | [`03a26c1` · MIT](https://github.com/bpmn-io/bpmn-js-element-templates/blob/03a26c16112a47bf6e912cf52276cb368a7417a6/LICENSE) |

## Reproduction

Run the following commands from the repository root after `npm ci` and `npx playwright install chromium`.

```sh
npm test
npm run test:inventory
node compat/functional-probes.mjs
VERIFY_VIEWER_DIFF=1 npx playwright test compat/viewer-snapshots.spec.mjs --output test-results/viewer-recheck --update-snapshots=none
```

`npm test` backs the MoonBit, Node and Playwright evidence below. The [audit probes](functional-probes.mjs) reproduce specific gaps and can be run independently with `commands`, `qnames`, `properties`, `templates`, `simulation`, `reviewLabels`, or `reviewRouting` as an argument. A probe passes when it reproduces the recorded behavior. The last command requires the pinned Ubuntu 24.04 x64 Viewer baseline environment. The bpmn.io watermark is checked in the browser harness.

The inventory compares identified elements, owner IDs, names and resolved references in each direction. Agreement on that projection does not establish equality of DI, anonymous content, mixed XML, unresolved references or vendor extensions.
Separate tests cover the stated behavior for those fields. For example, same-DI browser checks compare IDs, shape bounds and edge waypoints. The independent Viewer baselines check the local rendered pixels. See [inventory and browser evidence](README.md).

For source inspection of the two investigation-only packages, reproduce the pinned archives as follows. The release package manifests and license texts are at the archive roots.

```sh
audit_dir=$(mktemp -d)
mkdir "$audit_dir/properties-panel" "$audit_dir/element-templates"
curl -fsSL https://codeload.github.com/bpmn-io/bpmn-js-properties-panel/tar.gz/01026a41fc86750bc0d25e9ec279684f50d26aa2 |
  tar xz --strip-components=1 -C "$audit_dir/properties-panel"
curl -fsSL https://codeload.github.com/bpmn-io/bpmn-js-element-templates/tar.gz/03a26c16112a47bf6e912cf52276cb368a7417a6 |
  tar xz --strip-components=1 -C "$audit_dir/element-templates"
```

## Notation, DI and file interoperability

| Capability | Upstream behavior | Local entry point and behavior | Status | Evidence |
| --- | --- | --- | --- | --- |
| Process and collaboration DI import | bpmn-js imports semantic shapes and connections using BPMN DI. | `draw`, `render_svg`, `bpmn render` and Viewer consume authored bounds and waypoints. | implemented | Same-DI `intake.bpmn` compares IDs, bounds and points in [upstream-browser.spec.mjs](upstream-browser.spec.mjs). |
| Events, tasks, gateways and activity markers | The bpmn-js renderer draws task and event glyphs, gateway decorations and activity markers. | The local SVG renderer draws the glyphs catalogued for the notation fixture. | implemented | [Notation inventory](notation.md), “DI glyph variants” and “notation distinguishes” in [differential.test.mjs](differential.test.mjs), and the process [Viewer snapshot](viewer-snapshots.spec.mjs). |
| Subprocesses, pools, lanes and artifacts | bpmn-js imports authored containment, visible lane and pool shapes, annotations and groups. | Viewer renders these families from authored or locally laid out DI. | implemented | Collaboration and process [Viewer snapshots](viewer-snapshots.spec.mjs), containment and waypoint assertions in [differential.test.mjs](differential.test.mjs). |
| Data input and output visual endpoints | bpmn-js docks the data side at the first input source or output target, and the other side at the association owner. | `draw` reports `source_id` and `target_id` using the child reference scope. | implemented | [BpmnImporter.js](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnImporter.js) and the two-plane before/after [Viewer oracle](upstream-browser.spec.mjs). |
| Conversation and choreography rendering | bpmn-js selects Process or Collaboration as its plane root. | `draw` additionally renders the authored conversation, conversation links, choreography shapes and participant bands in `notation.bpmn`. | intentionally different | [BpmnTreeWalker.js](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnTreeWalker.js) and the conversation/choreography [Viewer snapshots](viewer-snapshots.spec.mjs). |
| Exact glyphs and label geometry | bpmn-js uses its own SVG and text layout. | Local SVG uses authored bounds and style with deterministic font-size-based wrapping for Japanese and Latin. | intentionally different | [SVG assertions](../core_wbtest.mbt), [Viewer snapshots](viewer-snapshots.spec.mjs) and the separate same-DI pixel comparison in [upstream-browser.spec.mjs](upstream-browser.spec.mjs). |
| Rendered label extents in the viewport | The SVG viewBox defines the visible area of the drawing. | [`drawing_viewport`](../internal/render/render.mbt#L173) includes authored label boxes. Computed multiline baselines can fall below the result. | partially implemented | `node compat/functional-probes.mjs reviewLabels` reproduces the 18-line clipping case. [R3-P2-01](../issues/open/20261202-label-extents-viewport.md). |
| Text advances and Unicode boundaries | Unicode distinguishes East Asian width, wrapping opportunities, and grapheme boundaries. | [`label_char_width` and `label_lines`](../internal/render/render.mbt#L548) use deterministic estimates. Long Latin runs remain intact and the probe finds equal wrapping for half- and full-width kana. | partially implemented | `node compat/functional-probes.mjs reviewLabels`. Platform font comparison and broader Unicode sequences are unverified. [UAX #11](https://www.unicode.org/reports/tr11/) · [UAX #14](https://www.unicode.org/reports/tr14/) · [UAX #29](https://www.unicode.org/reports/tr29/) · [R3-P2-02](../issues/open/20261202-unicode-text-measurement.md). |
| Descriptor-backed model access | moddle loads packages and inherited properties. bpmn-moddle resolves the BPMN types. | `parse`, generated `Document::bpmn_…` accessors, `Document::attribute` and registered descriptors cover typed access in all backends. | implemented | Inheritance, default values, `xsi:type`, per-document descriptors and vendor cases in [core_wbtest.mbt](../core_wbtest.mbt) and [differential.test.mjs](differential.test.mjs). |
| Identified semantics in both round-trip directions | bpmn-moddle parses and writes model graphs. | `parse`, `stringify`, CLI `normalize` and workbench BPMN download exchange the checked subset. | partially implemented | Of 1,023 documents both systems parsed, all three identified-element projections agreed for 1,006. The other 17 retain individual outcomes in the [pinned inventory](results/upstream-inventory.jsonl). |
| QName-qualified local references | moddle-xml 12.3.2 looks up reference text as an ID. A scoped `tns:A` produces an unresolved warning and is dropped on rewrite in the probe. | Local parse resolves names in scope and preserves their spelling. The probe also resolves the same reference in the pinned parser when given the unqualified ID. | partially implemented | `node compat/functional-probes.mjs qnames`. [Follow-up](../issues/open/20261202-qname-interoperable-export.md). |
| Unknown XML, mixed content and unresolved references | bpmn-moddle/moddle-xml handle registered descriptors and report unresolved references. Their writes can omit unresolved references. | The tree preserves unknown attributes and mixed content, and diagnostics accompany preserved unresolved references. Camunda and Zeebe can be loaded together. | intentionally different | “XML vendor and unresolved references” and extension reparse checks in [differential.test.mjs](differential.test.mjs), with exact retained XML checks in [core_wbtest.mbt](../core_wbtest.mbt). |
| DTD and invalid input handling | bpmn-moddle has a different DTD policy. | `parse` rejects DTDs and reports malformed XML locations. The file picker retains the open model after a failed import. | intentionally different | [invalid and DTD fixtures](fixtures), [differential.test.mjs](differential.test.mjs) and the import recovery [browser spec](browser.spec.mjs). |
| Full XML interchange with third-party execution engines | The pinned libraries cover XML and modeling. Engine execution and semantic validation need separate oracles. | BPMN export is available through the CLI, APIs and workbench. | unverified | The file reparse suite and inventory cover the assertions listed above. Engine acceptance was outside this audit. |

## Modeling

| Capability | Upstream behavior | Local entry point and behavior | Status | Evidence |
| --- | --- | --- | --- | --- |
| Create, move, reconnect and delete a task and its flows | bpmn-js modeling commands update the business object and DI through the diagram-js command stack. | `Editor.apply` and the workbench implement the tested operations for an intake process. | implemented | “compares modeler command, undo and redo” in [upstream-browser.spec.mjs](upstream-browser.spec.mjs) checks model references, bounds, edge identities and unchanged routes. The changed route is recorded for each renderer. |
| Move and resize with containment | bpmn-js moves parts within parents and updates boundary docking and waypoints. | `Move` and `Resize` enforce local pool, lane and subprocess containment and reroute affected edges on the edited plane. | implemented | Lane-member subprocess movement, boundary docking and rejected containment edits in [core_wbtest.mbt](../core_wbtest.mbt) and [differential.test.mjs](differential.test.mjs). |
| Reconnect data associations and repeated DI | bpmn-js visual import derives the data and activity/event endpoints. | `Reconnect` handles both directions, scoped ports, DI repair on every plane and failed-command rollback. Explicit DI references and original docking choose the shape. | implemented | [Local and bpmn-moddle reconnect tests](data-associations.test.mjs), [workbench form](data-associations.spec.mjs) and [bpmn-js visual endpoint comparison](upstream-browser.spec.mjs). The oracle comparison covers endpoint IDs. |
| Select a reference in a multi-reference data association | The pinned bpmn-moddle retains both input sources. bpmn-js selects the first source when drawing the input association. | [`reconnect_data_association`](../internal/modeling/modeling.mbt#L849) updates the first input source and reroutes the edge on both planes. Editing a specific later reference is unsupported. | partially implemented | `node compat/functional-probes.mjs reviewRouting` confirms ordered round-trip preservation. Upstream editing with repeated DI is unverified. [Pinned importer](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnImporter.js#L311) · [R5-P2-01](../issues/open/20261202-multi-reference-data-associations.md). |
| Route a ConversationLink after an endpoint edit | BPMN specifies ConversationLink endpoints. Editing parity with the pinned bpmn-js is unverified. | [`edge_endpoints`](../internal/graph/graph.mbt#L34) excludes ConversationLink. Moving the rendered participant leaves the connection waypoints at their original coordinates. | unsupported | `node compat/functional-probes.mjs reviewRouting` exercises `notation.bpmn` in `Diagram_C`. Other rendered edge families require individual evaluation. [BPMN 2.0.2](https://www.omg.org/spec/BPMN/2.0.2/) · [R5-P2-02](../issues/open/20261202-remaining-edge-family-routing.md). |
| Address a specific DI representation for modeling | The pinned bpmn-js importer warns about multiple DI declarations for the same semantic element on a plane. | [`Move` and `Resize`](../editor.mbt#L14) take a semantic ID and modeler selection uses that ID. A move of a repeated shape affects the first representation in document order. | unsupported | `node compat/functional-probes.mjs reviewRouting`. [Pinned DI registration](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnTreeWalker.js#L103) · [R5-P2-03](../issues/open/20261202-di-specific-modeling-operations.md). |
| Undo, redo and failed transactions | diagram-js history records modeling operations and can replay them. | `Editor.undo` and `Editor.redo` restore exact serialized states. Failed commands keep both stacks. | implemented | [core_wbtest.mbt](../core_wbtest.mbt), native/JS/Wasm GC [consumer tests](public_api/consumer_test.mbt), and later-plane rollback in [data-associations.test.mjs](data-associations.test.mjs). |
| Append an already-connected element | bpmn-js context pad appends and connects a shape in one modeling action. | `Create` and `Connect` are individual operations. | unsupported | `node compat/functional-probes.mjs commands`. [Follow-up](../issues/open/20261202-append-connected-shape.md). |
| Change the BPMN type of an existing node | bpmn-js `BpmnReplace` replaces compatible shapes and carries model data across types. | Template application supports task morphing for its supported bindings. The ordinary editor has no standalone replacement command. | unsupported | `node compat/functional-probes.mjs commands`. [Follow-up](../issues/open/20261202-replace-bpmn-element-type.md). |
| Edit individual bendpoints | diagram-js provides `connection.updateWaypoints` through bendpoint and segment interactions. | The drawing exposes waypoints and rerouting follows Move/Resize/Reconnect. Direct editing returns an invalid command. | unsupported | `node compat/functional-probes.mjs commands`. [Follow-up](../issues/open/20261202-edit-edge-waypoints.md). |
| Bulk alignment, distribution and clipboard workflows | diagram-js supplies group alignment, distribution and copy/paste facilities. | Existing coverage exercises individual document edits and lane/subprocess moves. | unverified | The audit ran the single-element command oracle. Equivalent group interaction and interchange scenarios were not exercised. |

## Lint, layout and diff

| Capability | Upstream behavior | Local entry point and behavior | Status | Evidence |
| --- | --- | --- | --- | --- |
| Recommended and correctness lint rules | bpmnlint loads rules and severities for the two presets. | `lint`, `bpmn lint` and the workbench provide the presets and overrides. | implemented | All 203 parsed rule fixtures agree on diagnostic ID and message under default rule configuration. Focused tests compare rule, ID, severity and message, including CLI exit codes. [Inventory](results/upstream-inventory.jsonl) · [Differential tests](differential.test.mjs). |
| External lint rule plugins | bpmnlint loads custom packages with its host resolver. | The MoonBit API accepts preset and severity configuration for its built-in rules. | intentionally different | Pinned [bpmnlint resolver](https://github.com/bpmn-io/bpmnlint/blob/2d3f24b146d85f926cda884eb000c7520341e3ff/lib/resolver/node-resolver.js) and local [LintConfig](../pkg.generated.mbti). |
| Process layout and quality | bpmn-auto-layout produces DI for its supported process notation. | `layout`, `bpmn layout` and the workbench generate deterministic DI. Routing has crossings on some equally covered fixtures. | partially implemented | [Layout metrics](layout-metrics.mjs) and [inventory](results/upstream-inventory.jsonl). For `gateway.multiple.bpmn` both lay out 9 shapes and 9 edges, with crossings 2 locally and 0 upstream. [Follow-up](../issues/open/20261202-reduce-layout-edge-crossings.md). |
| Layout coverage for collaboration and expanded subprocesses | The pinned auto-layout covers fewer elements on these fixtures. | Local layout places pool, lane and subprocess contents with message flows and annotations in the tested inputs. | intentionally different | “layout coverage, CLI and deterministic JS/Wasm GC” for `collaboration.bpmn` and `parallel.bpmn` in [differential.test.mjs](differential.test.mjs). |
| Semantic changes by BPMN ID | bpmn-js-differ reports additions, removals and changed semantic IDs. | `diff`, bindings, CLI and Compare report corresponding changes on the identified fixture. | implemented | “semantic and layout diff agree with upstream on identified edits” in [differential.test.mjs](differential.test.mjs). Assertions compare change ID sets for that fixture. |
| Geometry identity and lexical XML diff | The pinned differ reports layout changes grouped by semantic ID. | Local detailed diff includes DI key/kind and optional authored ID. The XML mode compares input lines directly. | intentionally different | [Cross-backend DI identity and legacy JSON](di-identity.test.mjs), “line diff preserves” in [differential.test.mjs](differential.test.mjs) and [Compare browser cases](browser.spec.mjs). |

## Properties, templates and simulation

| Capability | Upstream behavior | Local entry point and behavior | Status | Evidence |
| --- | --- | --- | --- | --- |
| Common properties and vendor fields | The properties panel selects context-sensitive groups and applies modeling commands to BPMN and vendor fields. | `properties`, `SetProperty` and workbench forms expose the supported common attributes and job fields. | partially implemented | See [provider source](https://github.com/bpmn-io/bpmn-js-properties-panel/blob/01026a41fc86750bc0d25e9ec279684f50d26aa2/src/provider/bpmn/BpmnPropertiesProvider.js), [local field list](../internal/extensions/extensions.mbt) and the extensions [browser case](browser.spec.mjs). Form coverage for every provider group remains unverified. |
| Sequence flow condition editing | Properties-panel providers support an authored conditional expression. | Local XML preserves the child. `properties` omits it and `SetProperty` rejects that field. | unsupported | `node compat/functional-probes.mjs properties`. [Follow-up](../issues/open/20261202-edit-sequence-flow-condition.md). |
| Validate and apply a fixed-value template | Element templates load templates and apply supported binding values. | `validate_template`, `ApplyTemplate` and the workbench apply the supported Camunda 8 fields. | implemented | [Template schema and application tests](differential.test.mjs), extension preservation and exact undo. |
| Template catalog and version update | Element templates can resolve an existing template version from a catalog and offer an applicable update. | Local apply can upgrade with an explicit matching `previous` definition. The workbench only retains definitions seen in the current session. | partially implemented | `node compat/functional-probes.mjs templates`. [Follow-up](../issues/open/20261202-template-version-catalog.md). |
| Unlink a template | Element templates remove template metadata while retaining bound values. | The local editor has no unlink command. | unsupported | `node compat/functional-probes.mjs templates`. [Follow-up](../issues/open/20261202-unlink-element-template.md). |
| Remove a template and its owned values | Element templates provide a separate removal operation. | The local editor has no removal command. | unsupported | `node compat/functional-probes.mjs templates`. [Follow-up](../issues/open/20261202-remove-element-template.md). |
| Conditional template fields | Element templates evaluate property conditions against the other template fields. | Local validation rejects conditional fields. | unsupported | `node compat/functional-probes.mjs templates`. [Follow-up](../issues/open/20261202-conditional-template-properties.md). |
| Generated template values | Element templates can generate values during application. | Local validation rejects `generatedValue`. | unsupported | `node compat/functional-probes.mjs templates`. [Follow-up](../issues/open/20261202-generated-template-values.md). |
| Step, reset, exclusive choice and parallel execution | Token simulation follows sequence flows and tracks tokens at splits and joins. | `validate_simulation`, `Simulator` and the workbench cover the tested starts, ends, ordinary tasks, explicit XOR choices and parallel split/join. | implemented | [Browser trace oracle](upstream-browser.spec.mjs) compares exact exclusive transition order and parallel branch coverage with a shared prefix and suffix. |
| Expanded subprocess and manual intermediate catch | Token simulation can enter scopes and manually trigger supported catches. | The local simulator steps a subprocess and resumes on a manual trigger. | implemented | “step/reset parallel split, join, subprocess and manual catch” in [differential.test.mjs](differential.test.mjs). |
| Boundary events | Token simulation handles boundary subscriptions, interrupting and non-interrupting execution. | Local preflight rejects the fixture containing a boundary timer before a token can start. | unsupported | `node compat/functional-probes.mjs simulation` and [browser preflight](browser.spec.mjs). [Follow-up](../issues/open/20261202-simulate-boundary-events.md). |
| Inclusive split and join | Token simulation enables several outgoing paths and waits for active paths to reach an inclusive join. | Local preflight rejects an inclusive gateway. | unsupported | `node compat/functional-probes.mjs simulation`. [Follow-up](../issues/open/20261202-simulate-inclusive-gateway.md). |

The three implementation PRs and their checks are [Viewer wrapping and local snapshots](https://github.com/f4ah6o/bpmn.mbt/pull/3), [DI identity](https://github.com/f4ah6o/bpmn.mbt/pull/4) and [data association routing](https://github.com/f4ah6o/bpmn.mbt/pull/5).
