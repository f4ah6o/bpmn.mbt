# bpmn.mbt

A Pure MoonBit toolkit for parsing, linting, laying out, editing, diffing, simulating, and rendering BPMN 2.0 diagrams as SVG. The same core runs natively, in Node.js, and in the browser via JavaScript ESM and Wasm-GC bindings, plus a local browser workbench (Modeler, Viewer, and two-file Compare).

## Ways to Use It

| Surface | Package / Install | Best For |
| --- | --- | --- |
| **JavaScript / TypeScript** | `npm install @f12o/bpmn` | Node.js (>= 24) and browser apps using JS ESM (`@f12o/bpmn`) or Wasm-GC (`@f12o/bpmn/wasm`) |
| **Native CLI** | `moon binstall f4ah6o/bpmn.mbt` | CI linting, normalization, auto-layout, SVG export, and semantic/DI/XML diffing |
| **MoonBit Library** | `moon add f4ah6o/bpmn` | Embedding BPMN 2.0 tooling in MoonBit (`native`, `js`, `wasm-gc`) |
| **Local Browser Workbench** | `npm ci && npm run build && npm run dev` | Interactive local Modeler, Viewer, and two-file Compare without uploading files |

> The npm package uses calendar versions (such as `2027.1.0`), while the MoonBit module maintains its own version (`0.1.0`).

## Business Flow View

In Viewer or Compare, choose **Business Flow** in the display profile menu.
Use **Expand** to see the individual steps. Returning to **Standard** restores
the BPMN notation. The alternate view is a projection and never edits the
source, lane ownership, subprocess scope or DI. A shortened path describes
the visible steps, not the elapsed time.

![Business Flow example](compat/fixtures/BFV-001.svg)

[BFV-001](compat/fixtures/BFV-001.bpmn) is an original, synthetic regression
fixture inspired by the structure of [BPMN MIWG interchange tests](https://github.com/bpmn-miwg/bpmn-miwg-test-suite).
It is independent of that suite and carries no endorsement.

```js
import { bpmn } from '@f12o/bpmn';
const doc = bpmn.parse(xml);
const options = { profile: 'business-flow', direction: 'vertical',
  systemLane: 'right', collapseProcedures: true, optimizeServicePlacement: true };
const findings = bpmn.lintView(doc, options);
const view = bpmn.formatView(doc, options);
const svg = bpmn.renderView(doc, options);
```

MoonBit exposes `lint_view`, `format_view` and `render_view` with a JSON
`options` argument. The JS and Wasm APIs accept the same options. Use
`bpmn.lint(doc, {preset:'business-flow'})` for default profile diagnostics.
Standard lint and semantic validation remain separate checks.

```sh
dist/bin/bpmn lint compat/fixtures/BFV-001.bpmn --profile business-flow --strict
dist/bin/bpmn fmt compat/fixtures/BFV-001.bpmn --profile business-flow > view.json
dist/bin/bpmn render compat/fixtures/BFV-001.bpmn --profile business-flow > view.svg
```

The CLI accepts `--view-config FILE`. Errors fail the command, warnings
fail with `--strict`, and informational findings do not affect status.
For JS pass the same JSON as `options.config`. The [profile schema](bindings/business-flow.schema.json)
ships as `@f12o/bpmn/business-flow.schema.json`.

```json
{"version":"1.0","profile":"business-flow","elements":{
  "L1":{"role":"system"},"T6":{"operation":"share"}
}}
```

For embedded metadata add a child such as
`<bf:view xmlns:bf="https://github.com/f4ah6o/bpmn.mbt/business-flow/1" medium="paper"/>`
inside the element's BPMN extensionElements. External fields take priority
over embedded attributes; conflicts generate diagnostics. Defaults use
structure only. Labels never drive classification.

- Regular tasks on a single linear path in one lane form virtual groups.
  A group's ID is its first member. Pass `expanded: ['T1']` to reveal its
  steps. Authored subprocesses retain their kind and scope. Counts include
  the underlying tasks once. Service tasks and tasks in system lanes count as automatic.
- Data object inputs and outputs, messages, branches, joins, events,
  service work, explicit operations and `collapse: "never"` stop grouping.
  Use `system` IDs to detect possible reentry. Unknown transfers keep
  steps separate. A data store can participate in a group.
- A unique direct object handoff can replace the visible sequence line.
  A sequence's `handoff` field selects a shared object by ID. Conditions
  and defaults keep their line. Store access keeps both sequence and data
  paths. Missing medium uses a neutral symbol.
- Coordinates are top left in SVG units. Lanes are 320 units wide with an
  18-unit system gap. Nodes use a 220 by 100 box on a 146-unit row pitch.
  The formatter uses stable document order, reserves free rows and scores
  candidate columns by intersections, bends and length. It makes local
  choices and does not guarantee a globally minimal routing.
- `nodes[].lane` records ownership and `column` records display placement.
  `members` links grouped nodes to source IDs. Edges retain the original
  endpoints and an `omitted` reason for hidden paths. A diagnostic includes
  a code, severity, element ID and corrective hint. Check unresolved references
  before relying on a projection of an incomplete model.

## Quick Start

### JavaScript / TypeScript (`@f12o/bpmn`)

```sh
npm install @f12o/bpmn
```

```js
import { bpmn } from '@f12o/bpmn';

const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  targetNamespace="urn:example"><process id="Process_1"><task id="Task_1" name="Draft"/></process></definitions>`;

const before = bpmn.parse(xml);
const withDi = bpmn.layout(before);
const editor = bpmn.createEditor(withDi);
const after = editor.apply({ type: 'setName', id: 'Task_1', name: 'Review request' });

const changes = bpmn.diff(before, after);
const svg = editor.renderSvg();
editor.dispose();
```

Both JS ESM and Wasm-GC bindings expose the same API with TypeScript declarations (`bindings/api.d.mts`) and throw `BpmnError` with structured diagnostics on failure. To use the Wasm-GC binding in a host with Wasm-GC and JS string builtins:

```js
import { readFile } from 'node:fs/promises';
import { loadBpmn } from '@f12o/bpmn/wasm';

const bytes = await readFile(new URL(import.meta.resolve('@f12o/bpmn/core.wasm')));
const wasm = await loadBpmn(bytes);
console.log(wasm.stringify(wasm.parse(xml)));
```

### Edit vendor extensions

Match a direct child of `extensionElements` by namespace URI and local name. Set unqualified attributes without replacing sibling extensions, nested content, or unrelated attributes. Duplicate matches raise `ambiguous-extension`. Both commands participate in normal undo and redo history.

```js
const target = { id: 'Task_1', namespace: 'urn:example:workflow', element: 'details' };
editor.apply({ type: 'setExtensionElement', ...target,
  prefix: 'workflow', attributes: { category: 'review' } });
editor.apply({ type: 'removeExtensionElement', ...target });
```

### Optional BPMN 2.0 XML Schema validation

Install `xmllint-wasm@^5.3.0` alongside `@f12o/bpmn` to use this subpath. The core JS and Wasm-GC imports work without that peer.

```js
import { validateSchema } from '@f12o/bpmn/schema';

const result = await validateSchema({ xml }); // also accepts bpmn.parse(xml) and editor.state()
if (!result.valid) console.error(result.errors); // [{ message, line? }], one-based lines
```

This checks UTF-8 XML strings against BPMN20.xsd and its four local dependencies, bundled from the pinned bpmn-moddle development package. The validator runs in a worker with network schema resolution disabled. Input containing `<!DOCTYPE` is rejected. Worker startup and runtime failures reject the promise. Browser builds must serve the xmllint-wasm browser entry, module worker, and Wasm asset. Use `lint` separately for modeling rules and reference checks. Schema validation alone does not guarantee engine support.

### Native CLI

Install the prebuilt binary with [`moon-binstall`](https://github.com/f4ah6o/moon-binstall):

```sh
moon binstall f4ah6o/bpmn.mbt
```

| Command | Description |
| --- | --- |
| `bpmn normalize FILE` | Re-serialize BPMN preserving authored references and attributes |
| `bpmn normalize --interoperable FILE` | Export bare IDs and canonical `cancelActivity` booleans for runtime interchange |
| `bpmn lint FILE [recommended\|correctness]` | Validate BPMN against a rule preset and print JSON diagnostics |
| `bpmn layout FILE [--regenerate ROOT_ID]` | Generate missing DI layout (or regenerate a specific process/collaboration) |
| `bpmn render FILE [DIAGRAM_ID]` | Render the diagram to SVG |
| `bpmn diff [--di-identity\|--xml] BEFORE AFTER` | Semantic/geometry diff, DI-keyed geometry diff, or lexical XML diff |
| `bpmn inspect FILE` | Dump the indexed model snapshot and references as JSON |

Commands read named files, write results to stdout, and emit diagnostic JSON records to stderr. Exit codes: `0` on success, `1` on lint errors or failed operations, `2` on invalid usage.

### MoonBit (`f4ah6o/bpmn`)

```sh
moon add f4ah6o/bpmn
```

See [pkg.generated.mbti](pkg.generated.mbti) for the full MoonBit API (`parse`, `stringify`, `stringify_interoperable`, `lint`, `layout`, `draw`, `draw_detailed`, `render_svg_detailed`, `diff`, `diff_detailed`, `diff_xml`, `Editor`, `Simulator`, and `validate_simulation`).

## Current Capabilities & Limitations

### Parsing, Encodings & Interchange Export

- **XML encodings**: Defaults to UTF-8 (with optional BOM) and supports `UTF-8`, `US-ASCII` (7-bit with XML character references such as `&#x5DE5;`), `Shift_JIS` (standard JIS mappings; Windows extensions rejected), `UTF-16`, `UTF-16LE`, and `UTF-16BE` (UTF-16 requires a matching BOM).
- **Round-trip vs. interoperable export**:
  - `stringify` (and workbench **BPMN ↓**) preserves authored QName references and attribute spellings.
  - `stringify_interoperable` / `stringifyInteroperable` / `normalize --interoperable` (and workbench **Interoperable BPMN ↓**) exports resolved unambiguous BPMN/DI references as bare IDs and normalizes explicit `cancelActivity` values (`true`/`1`/`false`/`0`) to `true`/`false`.
  - `stringify_interoperable_preserving_documentation` / `stringifyInteroperable(doc, { preserveDocumentation: true })` (and **Save BPMN with preview layout**) writes a `.preview-layout.bpmn` with generated layout geometry while preserving authored documentation and `cancelActivity` values.
- **Engine interchange note**: Executable exports (including XOR gateways, message catches, and boundary timers) are verified in CI against Camunda 7.24.0 and Flowable 7.2.0. Schema-valid `<event xsi:type="tBoundaryEvent">` elements are recognized during normalization and retained as-is, though Camunda 7.24.0 and Flowable 7.2.0 reject that element form.

### Headless Editing (`Editor`) & Browser Modeler

- **History & batching**: `Editor` owns its document and keeps up to 50 undo/redo snapshots by default (configurable via `history_limit` / `historyLimit`; `0` disables history). Failed edits preserve the document and history. `apply_batch` / `applyBatch` (and `apply_batch_on_diagram` / `applyBatchOnDiagram`) commits multiple edits as one atomic undo step.
- **Modeling operations**:
  - Rename (`setName`), append connected tasks (`Append`, `AppendAuto` for non-overlapping placement), replace compatible task types (`ReplaceTask`), delete single or multi-selected elements, and edit waypoints (`UpdateWaypoints`).
  - Create a data object and its displayed reference atomically with `editor.apply({ type: "createDataObjectReference", parent: "Process", id: "FileRef", dataObjectId: "File", name: "Report", x: 100, y: 200 })`. The command reuses a DataObject with the requested ID in the same container. Rebind a reference without moving it with `editor.apply({ type: "bindDataObject", id: "FileRef", dataObjectId: "OtherFile" })`. Rebinding requires an existing DataObject in the same container and leaves the previous object intact.
  - Pass an optional `laneId` to `create` (`CreateInLane` in MoonBit) to assign a new flow node to a leaf lane of its flow container, including a nested lane. The new shape must fit inside that lane in the selected diagram. Omitting `laneId` leaves membership unspecified.
  - Move activities across leaf lanes (`move_task_to_lane` / `moveTaskToLane`), grow an expanded subprocess when moving a child task (`move_task_growing_subprocess` / `moveTaskGrowingSubprocess`), and align/distribute selections (`arrange_selection` / `arrangeSelection`).
  - Edit Exclusive Gateway default flows (`setGatewayDefault` / `gatewayDefaultOptions`), sequence flow `conditionExpression`, Process `isExecutable` (top-level process or uniquely referenced white-box pool), User Task multiline documentation (**Work instructions**), and interrupting boundary timers (`addBoundaryTimer` / `updateBoundaryTimer`, 1–1440 whole minutes).
  - Target specific DI representations when an element appears multiple times (`MoveDi`, `ResizeDi`, `draw_detailed`, `render_svg_detailed` with `data-di-key`) and edit multi-source data associations (`SetDataSource`, `ReconnectDataSource`).
  - Apply, update, unlink, or remove element templates from a versioned catalog (`ApplyTemplateValues`, `SetTemplateField`).
- **Known editing boundaries**:
  - Lane transfer includes nested lanes, attached boundary events and subprocess content. Moving across pools requires a safe change of process ownership. Disconnect references that would become invalid first. Moving into another pool never converts sequence flows into message flows.
  - Create participants with `createChoreographyParticipant`. Pass `initiator` and `receiver` to `createChoreographyActivity`, plus `additionalParticipants` for SubChoreography and CallChoreography. Tasks accept `requestMessageId` and `responseMessageId` for existing messages. Use `configureChoreographyActivity` to change the ordered participants (initiator first) or message IDs. Nested activities use parties from the enclosing sub-choreography.
  - `setEventDefinition` handles one compatible inline definition. It rejects ambiguous or incompatible replacements. `replaceElement` changes compatible elements within supported families.
  - Session clipboard copy/cut/paste supports flow nodes and internal sequence flows in unpartitioned process diagrams where each selected element has one DI representation in the active diagram.
  - Boundary timer editing in the Inspector requires an inline standard timer definition with a plain `timeDuration` (`PT1M`–`PT1440M`) attached to a local User Task.

### Semantic checks and exchange

For one report covering XSD, references, semantic rules and authored diagram information, install the optional `xmllint-wasm` peer and use the schema entry point.

```js
import { bpmn } from '@f12o/bpmn';
import { validateModel } from '@f12o/bpmn/schema';

const report = await validateModel(bpmn, { xml });
if (!report.checked) console.log(report.schema.errors);
else console.log(report.valid, report.diagnostics);
```

Use `await validateModel(bpmn, { xml }, { imports, appearance: true })` for offline validation including reachable BPMN documents and advisory diagram checks. Diagnostics can include `location`, `targetLocation` and `targetId`. Provide an object keyed by relative location or namespace, with XML strings as values. The async check compiles reachable XML Schema 1.0 declarations in memory, including embedded schemas in WSDL 1.1 and 2.0. XML Base on schema and WSDL declarations affects catalog lookup only. SOAP, HTTP and message patterns receive static checks. WS-Policy references and selected WCF assertions are checked offline. No endpoints are called and no policy enforcement or runtime payload checks are performed. See the [paired rule index](compat/paired-evidence.md).

Use `bpmn.validateAppearance(doc)` for those diagram warnings alone.

`validateDiagram(doc)` also works independently without the schema peer. It checks authored DI and accepts documents without diagrams. See [process modeling evidence and limits](compat/process-modeling.md) and the [semantic command inventory](compat/model-schema.md).

### Inspect and edit a model

In the Workbench, choose **Edit model** to find semantic elements, edit attributes or child content, and reorder or remove siblings. Existing IDs use a rename command to update references. Use the canvas to place shapes.

The `@f12o/bpmn/catalog` entry point exposes `modelType(tag, parentKind, xsiType)` and `availableChildren(parentKind, existingTags)`. Paths start at definitions and count siblings with the same XML tag from zero.

```js
const editor = bpmn.createEditor(bpmn.parse(xml));
try {
  const path = [{ tag: 'process', index: 0 }];
  const state = editor.apply({
    type: 'createModelElement', path,
    element: { tag: 'documentation', text: 'Reviewed by operations' }
  });
  console.log(state.xml);
} finally {
  editor.dispose();
}
```

### Check external references offline

Pass the files you trust to the validator. Locations and namespaces are keys. No URL is fetched. Passing an empty catalog enables missing import diagnostics. Omitting the option retains single-document checks.

```js
const imports = { 'lib.bpmn': libraryXml, 'items.xsd': schemaXml };
const report = await validateModel(bpmn, { xml }, { imports, baseURI: 'main.bpmn' });
```

Use `validateImports` from `@f12o/bpmn/imports` for linking alone. The catalog supports BPMN definitions, XML Schema 1.0 symbols and WSDL 1.1 and 2.0 symbols. Use validateModel with a catalog for contextual checks on reachable BPMN documents. Review warnings and validate each external resource in its own environment. See [exchange sessions](compat/miwg.md) for third-party editing and change auditing.

Use `validateSemantics(doc)` or `editor.validateSemantics()` to check graph constraints after editing. Diagnostics include an element ID when available. A draft may be incomplete, so the editor does not reject every intermediate violation. Check parse diagnostics for unresolved references, `@f12o/bpmn/schema` for XSD constraints, and `lint` for configurable modeling recommendations.

```js
import { parse, validateSemantics } from '@f12o/bpmn';
const doc = parse(xml);
const errors = [...doc.diagnostics, ...validateSemantics(doc)]
  .filter(d => d.severity === 'error' || d.code === 'unresolved-reference');
```

Rules cover sequence and message endpoints, scopes, event direction, gateway branches, default flows, boundary attachment, compensation, lane membership and event subprocesses. See [BPMN 2.0.2](https://www.omg.org/spec/BPMN/2.0.2/PDF), clauses 7, 9 and 10. This is a tested subset of the modeling constraints. The project makes no claim of complete OMG conformance.

Use `createPool` with a new `processId` for a participant with a process. Use `create` with `elementType: 'Participant'` for an opaque participant. A `connect` command with `elementType: 'DataInputAssociation'` takes a data item as source and an activity or throw event as target. Reverse the direction with `DataOutputAssociation` for an activity or catch event. The editor creates missing IO ports and sets, reuses a single unambiguous port and rejects ambiguous choices. Undo restores the entire edit.

After `npm ci`, `npm run build:bindings` and `npx playwright install chromium`, run `npm run test:miwg` for the [pinned exchange corpus](compat/miwg.json). Set `MIWG_REFERENCE_DIR` to an offline copy of its Reference directory to avoid network downloads. The suite verifies checksums and compares the independent bpmn-js Modeler round trip against its own direct import of each reference. Differences introduced by the external editor are reported separately.

### Linting, Diffing & Token Simulation

- **Linting**: Supports `recommended` and `correctness` presets plus opt-in `xor-unconditional-flow-order` (enabled in the workbench to warn when an earlier unconditional flow can shadow a later conditional flow at an Exclusive Gateway in an executable process).
- **Diffing**: Semantic and geometry diff (`diff`), DI-keyed geometry diff (`diff_detailed` / `diffDetailed`), and line-based lexical XML diff (`diff_xml` / `diffXml`). Compare also flags Exclusive Gateway branch-order changes when conditions share namespace bindings.
- **Simulation**: Run `validate_simulation` / `validateSimulation` before starting tokens. Supports stepping through flows, plain none intermediate throw milestones, inclusive gateway splits/joins (`step_inclusive` / `step({ choices })`), and manual boundary timer triggering (`boundary_targets` / `trigger_boundary`, including one-shot ISO-8601 duration timers such as `P1D`, `PT0H15M`, `PT0.5S`).

### Layout & SVG Rendering

- `layout` preserves authored DI by default and supports explicit regeneration by process or collaboration ID. For example, `bpmn.layout(doc, { direction: 'TB', rootId: 'Process', regenerate: true })` regenerates the selected diagram from top to bottom. Use `LR` (default), `RL`, `TB`, or `BT` in JavaScript or the MoonBit named argument `direction="TB"`. Vertical flow places lanes and pools side by side. Direction applies only to generated DI.
- `draw` / `renderSvg` renders temporary DI when a file has no diagram, supports Unicode/Japanese multiline label wrapping and rotated label extents, and respects `color:border-color` / `color:background-color` precedence over `bioc:*` attributes.

### Sample evaluation

```js
import { bpmn } from '@f12o/bpmn';
import { evaluateExpressions } from '@f12o/bpmn/expressions';
import { validateModel } from '@f12o/bpmn/schema';

const variables = { amount: 12000 };
const rows = evaluateExpressions({ xml }, variables);
const report = await validateModel(bpmn, { xml }, {
  variables,
  imports: { 'approval.bpmn': approvalXml },
  vendors: {
    warnUnknown: true,
    namespaces: {
      'urn:example': { elements: {
        policy: { owners: ['serviceTask'], required: ['id'], attributes: { level: 'positiveInteger' } }
      } }
    }
  }
});
```

Use plain JSON samples. A condition such as `$amount > 10000` returns
a boolean. The standalone API needs no schema peer. It returns one row
per expression with its role, owner or expression ID, language and status.
The combined report includes source locations and local exclusive and inclusive
gateway decisions. An overlap reports multiple matching exclusive paths
without choosing an engine-specific order. Unresolved conditions prevent
a default selection. No token is advanced and no assignment is committed.
A sample failure does not make a model structurally invalid.

Expression support is bounded to interpreted subsets of XPath 1.0, FEEL
and UEL/JUEL. An explicit language takes precedence. Without a declaration,
leading `=` and `${...}` or `#{...}` wrappers select FEEL and UEL respectively.
Other expressions default to XPath. Unsupported expression forms, invalid
inputs and limit violations are reported separately from a false condition.
FEEL supports sequential context entries and nested iterators over bounded
integer ranges. UEL lists, sets and maps can be used inside a decision.
The public result must still be scalar.
The evaluators do not load scripts, invoke Java beans or contact services.

Set `vendors: true` for the built-in Camunda, Zeebe, Activiti and Flowable
checks, or provide an object as above for custom namespaces. The catalog
applies to reachable BPMN documents. Configure `warnUnknown` to surface
unrecognized declarations. Vendor checks are off by default. See [vendor profiles](compat/vendor-declarations.md) for details.

## Local Browser Workbench

Prerequisites: MoonBit (`1.0.0-rc1+3c0520448` in CI), Node.js (`>= 24`; `26.14.0` in CI), and a native C toolchain.

```sh
npm ci
npm run build
npm run dev
```

`npm run build` outputs `dist/bin/bpmn`, the JS/Wasm-GC bindings in `dist/bindings/`, and the static workbench in `site/dist/`. Run `npm run package:local` to build both the MoonBit archive under `_build/` and an installable npm tarball under `dist/`.

- **Views**: **Modeler** (edit with canvas, Inspector, Lint, and Simulate), **Viewer**, and **Compare** (Semantic, Geometry, and XML views for two local files).
- **Shortcuts & canvas**: **F2** renames, **Delete** removes the selection, arrow keys nudge shapes, **Shift-click** or **Select area** multi-selects, and **Ctrl/Cmd+Z** undoes. Optional **Snap to grid** (20-unit) and **Snap to shapes** guides are available for pointer drags.
- **Saving**: **BPMN ↓** downloads UTF-8 BPMN and clears the unsaved-edits state; SVG, Interoperable BPMN, and preview-layout downloads leave pending edits open.

## Further Documentation

- [compat/functional-coverage.md](compat/functional-coverage.md) — detailed feature matrix, limitations, and test evidence
- [compat/README.md](compat/README.md) — local verification and test suites
- [CHANGES.md](CHANGES.md) — unreleased and recent changes
- [upstream/README.md](upstream/README.md) — third-party provenance and license notices
