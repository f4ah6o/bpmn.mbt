# bpmn.mbt

A MoonBit toolkit for reading, verifying, laying out, comparing, and editing BPMN 2.0 diagrams. The browser workbench runs the same core through the JavaScript binding and reads local files in the browser.

## Run locally

CI uses MoonBit compiler `1.0.0-rc1+3c0520448` and Node.js `26.14.0` on Linux x64. Local builds also require a native C toolchain.

```sh
npm ci
npm run build
npm run dev
```

`npm run build` produces `dist/bin/bpmn`, the JavaScript and Wasm GC bindings in `dist/bindings/`, and the static workbench in `site/dist/`. Serve the static build over HTTP. Run `npm run package:local` to produce a MoonBit module archive under `_build/` and an installable npm archive under `dist/`.

The workbench has a Modeler, a Viewer, and a two-file Compare view. Open a BPMN file or start with the included example. Select elements from the canvas or the element list. In the Modeler, **F2** edits the selected name, **Delete** deletes the selection, arrow keys move a selected shape, and **Ctrl/Cmd+Z** undoes an edit. The inspector exposes connection, position, size, property, and template controls. Use the lint findings to locate elements and the simulation controls to step a token or trigger a waiting catch.

Select a User Task in the Modeler and enter multiline **Work instructions** in the Inspector. Choose **Save** to store the text as BPMN documentation. Each changed save takes one Undo step, and the text stays with the task when you download and reopen the BPMN file. An empty save on a task without documentation leaves it as is. Clearing existing instructions keeps the documentation element and its metadata. Tasks with HTML, multiple documentation elements, or embedded XML have no instructions field.

In the Modeler and Viewer, **Simulate** defaults to the displayed diagram's process while no simulation is active, including after an edit ends a session. The diagram plane must directly and uniquely identify a standard top-level Process. This includes generated previews whose owner can be resolved unambiguously. Collaboration planes and ambiguous or unresolved owners keep the first process as the default. An explicit **Process** or **Start event** choice takes priority across diagram and workspace switches. A running session keeps its starting process across those switches, and **Reset** restarts the session at its chosen start event. Opening another file or choosing **New** clears the choices.

**Open BPMN** and both **Compare** file pickers default to UTF-8 and accept a UTF-8 BOM. Supported XML encoding labels are `UTF-8`, `US-ASCII`, `Shift_JIS`, `UTF-16`, `UTF-16LE`, and `UTF-16BE`, matched case-insensitively. `US-ASCII` requires 7-bit bytes and supports XML character references such as `&#x5DE5;` for 工. `Shift_JIS` uses standard JIS character mappings and rejects Windows extension bytes. UTF-16 LE and BE require a BOM, and any BOM must agree with the encoding declaration. Invalid bytes or unsupported encoding declarations show an error and keep the current document or accepted comparison. The Compare XML view retains the decoded declaration and source text. The regular **BPMN ↓** download is UTF-8.

In the Modeler, open **Process settings** to set `isExecutable` to **Yes**, **No**, or **Unspecified**. The entry appears when the active diagram plane directly resolves to a single top-level BPMN Process. In an authored collaboration, select one visible white-box pool and use **Process settings for pool …** to edit only its uniquely referenced local process. Shared, unresolved, or ambiguous pools do not offer this action. A document without authored DI can use an unambiguous generated preview, as **New** does. Saving **Unspecified** removes the attribute. Engines may require additional deployment settings.

In the Modeler, select a User Task and choose **Boundary event** to dock the event to the task. Use **Connect elements** to route the event to the timeout path. Select the boundary event, enter **Timer duration (minutes)** as an ASCII integer from 1 to 1440 with no leading zeros, and choose **Add boundary timer**. The timer interrupts the attached task and stores one duration such as `PT1M`. The control requires an unambiguous local User Task attachment in the same flow scope. The `cancelActivity` attribute must be absent (the interrupting default) or written exactly as `cancelActivity="true"`.

Select an existing timer to see its duration and choose **Update boundary timer**, including after reopening a BPMN file. The Inspector offers updates for one inline standard timer definition containing one plain `timeDuration` with canonical text from `PT1M` to `PT1440M`. A changed duration takes one Undo step and preserves the attachment, connections and diagram geometry.

Use **Interoperable BPMN ↓**, CLI `normalize --interoperable`, MoonBit `stringify_interoperable`, or JS and Wasm GC `stringifyInteroperable` to export resolved, unambiguous BPMN and DI references as bare IDs. This export also writes explicit standard Boundary Event `cancelActivity` values as `true` or `false` when their XML-whitespace-trimmed spelling is `true`, `1`, `false`, or `0`. An omitted attribute stays omitted. The regular BPMN download and `stringify` preserve the authored reference and attribute values.

Normalization recognizes standard `subProcess` with `xsi:type` resolving to BPMN `tTransaction` or `tAdHocSubProcess`, and standard `event` with `xsi:type` resolving to BPMN `tBoundaryEvent`. The export retains these element names. Some runtime consumers, including Camunda 7.24.0 and Flowable 7.2.0 in the tested process, reject the schema-valid `event` form.

In the Modeler, **Save BPMN with preview layout** is available when a single process without authored diagram information has an unambiguous, drawable preview. It downloads a separate `.preview-layout.bpmn` file with the displayed geometry, normalized references, and the authored documentation and `cancelActivity` values. MoonBit's `stringify_interoperable_preserving_documentation` and JS and Wasm GC's `stringifyInteroperable(doc, { preserveDocumentation: true })` use the same serialization policy. The open document and its edit history are preserved.

Use **BPMN ↓** to save your edits. SVG, Interoperable BPMN, and preview-layout downloads leave pending edits unsaved. If you reload with unsaved edits, the browser can show its own confirmation after you have interacted with the page. Cancelling keeps your edits and Undo history. Confirming reload opens the included example again. The prompt depends on the browser and may be skipped, especially when a mobile browser is closed from the app switcher.

## Native CLI

```sh
dist/bin/bpmn normalize input.bpmn > normalized.bpmn
dist/bin/bpmn normalize --interoperable input.bpmn > interoperable.bpmn
dist/bin/bpmn lint input.bpmn correctness
dist/bin/bpmn layout input.bpmn > with-di.bpmn
dist/bin/bpmn layout with-di.bpmn --regenerate Process_1 > relaid.bpmn
dist/bin/bpmn render with-di.bpmn > diagram.svg
dist/bin/bpmn diff before.bpmn after.bpmn
dist/bin/bpmn diff --di-identity before.bpmn after.bpmn
dist/bin/bpmn diff --xml before.bpmn after.bpmn
```

Commands read named files and write results to stdout. Diagnostic records go to stderr. Exit codes are `0` for success, `1` for lint errors or a failed operation, and `2` for invalid usage. Use `inspect FILE` for the indexed model and its references.

## APIs

The MoonBit package `f4ah6o/bpmn` exports `parse`, `stringify`, `lint`, `layout`, `draw`, `render_svg`, and `diff`. `parse` returns a document and diagnostics or raises a located parse error. Use `Document::lookup`, generated `Document::bpmn_…` methods, `Document::attribute`, and `Document::references` to inspect it. Pass additional upstream-format descriptors through `extensions`. `Document::rename_id` updates known local references atomically.

Create an `Editor` to apply typed commands and use `undo` and `redo`. The editor owns its document, and `Editor::document` returns an independent copy. Both construction and retrieval can raise a document serialization failure. `layout` returns a new document. Authored diagrams are preserved by default. Explicit regeneration takes a process or collaboration ID. `draw` uses temporary DI when a document has no diagram.

```js
import { bpmn } from './dist/bindings/js.mjs';

const before = bpmn.parse(xml);
const withDi = bpmn.layout(before);
const editor = bpmn.createEditor(withDi);
const after = editor.apply({ type: 'setName', id: 'Task_1', name: 'Review request' });
const changes = bpmn.diff(before, after);
const details = bpmn.diffDetailed(before, after);
const svg = editor.renderSvg();
editor.dispose();
```

The editor retains up to 50 undo and redo snapshots in total. Set the limit with `Editor::new(doc, history_limit=20)` or `createEditor(doc, { historyLimit: 20 })`. A limit of zero disables history. A failed edit preserves the current document and both history stacks.

For an Exclusive Gateway, open **Default sequence flow** in the Modeler inspector to choose an outgoing flow or clear the current default. Eligible flows have resolved endpoints in the gateway’s immediate scope and no condition expression. The edit preserves diagram geometry and is undoable. Use MoonBit `SetGatewayDefault(id=..., flow_id=...)` or JS and Wasm GC `editor.apply({ type: 'setGatewayDefault', id, flowId })`. Pass `None` or `null` to clear. The corresponding `gateway_default_options` and `gatewayDefaultOptions` editor methods report the imported reference, its resolved choice when available, and eligible replacements.

Use MoonBit `Editor::can_add_boundary_timer(id)` or JS and Wasm GC `editor.canAddBoundaryTimer(id)` to check the same eligibility as the Inspector. Apply MoonBit `AddBoundaryTimer(id=..., minutes="1")` or JS and Wasm GC `editor.apply({ type: 'addBoundaryTimer', id, minutes: '1' })`. The string input follows the same minute syntax as the Inspector.

For an existing timer, MoonBit `Editor::boundary_timer_minutes(id)` and JS and Wasm GC `editor.boundaryTimerMinutes(id)` return the editable duration as a minute string or an absent result. Apply `UpdateBoundaryTimer(id=..., minutes="30")` or `editor.apply({ type: 'updateBoundaryTimer', id, minutes: '30' })`. Submitting the current duration preserves Undo and Redo history.

Change or clear an Exclusive Gateway’s default flow before adding or editing a condition on that flow. Imported expressions remain visible; plain conditions can be cleared without removing decorated expression content.

In executable processes, Workbench **Lint** warns when an Exclusive Gateway’s earlier unconditional flow can take precedence over a later conditional flow. Activate the finding to select the flow and focus its properties. Add a condition or set that flow as the default to resolve the warning. You can still export the diagram with the warning present.

The check follows the order of sequence flow elements in the XML and skips gateways with conflicting explicit outgoing order or uncertain references or conditions. It does not evaluate expressions. Enable `xor-unconditional-flow-order` with `rules` in the MoonBit, JS, or Wasm GC lint API to run the same check outside the Workbench.

Use `validate_simulation(doc, process_id, start_id?)` or `validateSimulation(doc, processId, startId?)` to get all preflight diagnostics for a process. The start API applies the same checks before creating the first token. The browser lists the affected elements and disables Start while diagnostics are present.

The Compare view accepts two source files and offers semantic, geometry, and XML views. Geometry includes DI bounds, waypoints and style properties. For a lexical comparison, pass the original strings to `diff_xml(before, after)` or `diffXml(before, after)`. Each returned line starts with a space for context, a minus for removal, or a plus for insertion.

Compare reports changes in conditional branch order at an Exclusive Gateway only when the conditions have matching in-scope namespace bindings. A change to an unused binding can also suppress the order row.

For a plain Exclusive Gateway in an explicitly executable top-level process with one conditional and one unconditional branch, no declared default, and no explicit outgoing list, Compare separately reports branch selection order. An unconditional branch placed first can shadow the conditional branch, as verified in Camunda 7.24 and Flowable 7.2.

Use MoonBit `diff_detailed`, JS or Wasm GC `diffDetailed`, or CLI
`diff --di-identity` for geometry rows with `di_kind`, `di_key` and optional
`di_id`. The workbench displays this identity in its Geometry view.

`draw_detailed` (`drawDetailed` in JS/Wasm GC) reuses those same diagram and DI keys.
Its shape and edge keys follow the order of the drawing arrays. `render_svg_detailed`
(`renderSvgDetailed` in JS/Wasm GC) adds a `data-di-key` to each selectable SVG group.
Use `MoveDi` or `ResizeDi` with both keys to edit one representation.
Anonymous keys beginning with `#` describe document order in the current drawing.
Refresh them after structural edits. The workbench uses the representation selected on the canvas or in the element list.

In the Modeler, Shift-click to toggle elements in the selection or use **Select area** to draw a selection rectangle. Drag a selected shape or use the arrow keys to move the group. Delete applies to the full selection in one step.

Use **Snap to grid** to round a dragged shape's top-left to a 20-unit grid. **Snap to shapes** shows guides at nearby shape edges and centers and takes precedence over the grid on each axis. Both are off by default; keyboard moves and the numeric inspector keep their existing precision. The dragged shape anchors a multi-selection's common offset. Container moves and boundary-event docking do not snap.

In **Size and position**, choose a **Destination lane**, adjust the suggested X/Y if needed, and select **Move to lane**. This moves one existing task between direct leaf lanes of the same process lane set, updates its lane membership, and preserves its task ID and sequence flows. The edit is undoable as one operation. Plain **Move** still stays within the task's current lane. Nested lanes, other pools, subprocess moves, tasks with attached boundary events, and ambiguous diagram representations are not supported. The operation is also available as MoonBit `Editor::move_task_to_lane` and JS/Wasm GC `editor.moveTaskToLane`.

For a task directly inside an expanded subprocess, **Size and position → Move and expand subprocess** can grow that subprocess to the right or down and leaves at least 24 diagram units to the right and bottom of the task. If the resized frame no longer fits its immediate expanded parent subprocess, that parent grows by the overflow plus 24 units on each overflowing side. The move and frame changes form one undo step. Lanes, pools, and further enclosing subprocesses retain their sizes. A growth that would overlap another shape, leave a container, or implicitly redock an attached boundary event is rejected. The same explicit operation is available in MoonBit as `Editor::move_task_growing_subprocess` and in JS/Wasm GC as `editor.moveTaskGrowingSubprocess`.

Open **Arrange selection** in the inspector to align the selected shapes by their left or top edges, or give three or more shapes equal horizontal or vertical gaps while keeping both outer shapes fixed. The shapes must share a flow container and lane. Use **Undo** once to restore their previous positions and connections. The public MoonBit `Editor::arrange_selection` and JS/Wasm GC `editor.arrangeSelection` take DI keys rather than BPMN IDs to target the chosen diagram representations.

The Modeler session clipboard copies flow nodes and the sequence flows between them in unpartitioned process diagrams. Cut and paste use one undo step. Paste assigns new IDs and shifts the copied DI. Copy requires exactly one DI representation per selected element in the active diagram. Cut is rejected if it would remove geometry from another diagram or if the captured geometry cannot be pasted back without movement. Use Copy rather than Cut for selections that span diagram representations. Unsupported references and attachments are rejected.

Use `Editor::apply_batch` or JS and Wasm GC `applyBatch` to commit several ordered edits as one undo step. Any failed edit rolls back the batch. Use `apply_batch_on_diagram` or `applyBatchOnDiagram` to address an anonymous diagram.

Use `SetDataSource` with a zero-based `sourceRef` occurrence to edit an association reference. For input associations, `ReconnectDataSource` can also change the owner. Legacy `Reconnect` targets occurrence 0 for input associations, preserving the remaining sources. Use `ReconnectDataSource` (JS and Wasm GC `reconnectDataSource`) to choose a different occurrence. The workbench prompts for an occurrence when an input association has several sources.

The editor supports `Append` for a task and its sequence flow in one undo step, `AppendAuto` (`appendAuto` in JS and Wasm GC) to search for a nearby non-overlapping position within the source's lane and container, `ReplaceTask` for compatible concrete task types, and `UpdateWaypoints` with a DI address and docked endpoints. Set `conditionExpression` on a sequence flow through `SetProperty` or the inspector. In the workbench, **Auto-place task** ignores the coordinate fields and does not resize containers; if the bounded search finds no position, use manual placement or make room.

Load a template catalog in the workbench to resolve the exact applied ID and version after opening a BPMN file. Updates require the applied definition and an applicable newer version. Unlink keeps the values and removes template metadata. Remove template values uses the exact definition to clear its owned fields.

Conditions compare typed values with `equals`. The native `ApplyTemplateValues` and `SetTemplateField` commands accept caller-provided UUID v4 strings indexed by property order. JS and Wasm GC request these from host crypto. Reapplication and compatible updates retain committed UUIDs for the same generated binding. Undo and redo restore the committed XML.
Use `Simulator::step_inclusive` or `step({ choices })` to supply an outgoing subset at an inclusive split. Inclusive joins consume one arrival per participating incoming flow and wait only when a live scope in the same execution frame can reach a missing incoming flow without also reaching one that already has a token. Use `boundary_targets` or `boundaryTargets()` to find active host tokens and frames, then trigger a timer with `trigger_boundary` or `triggerBoundary`. The timer fires on request and follows the boundary route.

A non-interrupting boundary timer with a single standard inline literal duration fires once per host activation. The duration starts with `P`. Date components, when present, use `Y`, `M`, `D` in that order. Time components follow `T` and use `H`, `M`, `S` in that order. Each value starts with ASCII integer digits, and seconds can include a period followed by fractional digits. At least one digit must be nonzero. Examples include `P1D`, `PT0H15M`, and `PT0.5S`. Supported timers with cycles, references, or duration text outside this syntax remain manually repeatable.

The key is the authored DI ID when available. Otherwise it has the form
`#<DI kind>/<semantic reference>/<zero-based occurrence>` within a diagram,
counting only anonymous peers of the same kind and reference in document
order. Inserting or reordering anonymous peers can change their keys.
The default diff API and CLI JSON retain their existing shape.

Load the Wasm GC binding with `loadBpmn(bytes)` from `dist/bindings/wasm.mjs` in a host that supports Wasm GC and JS string builtins. It returns the same API. Both bindings ship TypeScript declarations. Failed binding calls throw `BpmnError` with a structured diagnostic.

## Behavior supported

- The XML model retains ordered content, unknown attributes and subtrees, namespaces, and existing DI through edits. Known references resolve within the document. Unresolved references remain in XML and receive diagnostics.
- Both pinned lint presets are available. Per-rule severities can be set to `error`, `warning`, or `off`. As in the upstream lint rules, incoming and outgoing checks read the corresponding explicit BPMN reference properties.
- Automatic layout covers flow nodes, expanded subprocesses, boundary events, pools, lanes, sequence flows, message flows, annotations, and associations. It reports unsupported notation and missing endpoints. Routes use orthogonal segments. Dense diagrams may require manual rerouting.
- The editor supports the common activities, gateways, events, annotations, pools, and lanes exposed by the palette. Undo and redo restore the exact serialized document. Moving and resizing reroute affected edges on the selected diagram. Reconnecting updates all diagram representations of the edge. Input and output data associations use the visual owner and the data-side reference. Changing the owner requires one compatible authored port on the new owner in the same flow scope.
- Camunda 7 and Zeebe descriptors load together. The properties panel covers common BPMN fields, Camunda attributes, and Zeebe job settings. Template application supports fixed/default values for common Camunda 8 bindings. Replacing an imported template requires its previous definition to identify the fields it owns. Template fields support typed conditions and host-generated UUIDs for supported bindings. Task-type changes preserve compatible authored fields and reject incompatible retained data.
- Simulation steps ordinary tasks, start and end events, explicit exclusive choices, parallel splits and joins, expanded subprocesses, and manual catches. A plain none intermediate throw in a top-level process follows its sole unconditional sequence flow on **Step**, without a trigger or side effect. It must have one unconditional incoming sequence flow. Throws with event definitions, data mappings, extension behavior, or ambiguous routes remain unsupported. Simulation records transitions using a snapshot of the model. Unsupported BPMN execution behavior receives diagnostics.

See [verification and coverage](compat/README.md) for phase checks and upstream comparison boundaries. See [upstream provenance](upstream/README.md) for version and license records.
