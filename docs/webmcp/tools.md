# WebMCP Tools & Shared Operations Reference

`@f12o/bpmn/webmcp` exposes 13 structured tools: 8 read-only tools and 5 editing tools.

## Read-Only Tools (`annotations.readOnlyHint: true`)

| Tool | Purpose | Key Inputs |
|---|---|---|
| `bpmn_get_capabilities` | Discover toolkit version, mode, tools, supported operations, element types, presets, export formats, and host custom palette. | `{}` |
| `bpmn_get_operation_schema` | Retrieve JSON schemas for shared operations (`command`, `editorMethod`, `helper`, or `all`). | `{ kind?, includeHelpers?, types? }` |
| `bpmn_inspect` | Inspect active document revision, processes, collaborations, lanes, nodes, flows, and diagnostics. | `{ detail?: 'summary' \| 'full', diagramId?, diagramKey? }` |
| `bpmn_get_selection` | Read currently selected element IDs from the host application. | `{}` |
| `bpmn_validate` | Validate semantics, diagram DI, appearance, and optional lint preset (`recommended`, `correctness`, `business-flow`, `none`). | `{ preset?, strict?, semantics?, diagram?, appearance? }` |
| `bpmn_analyze` | Run static process analysis (counts, validation summary, reachability/structural metrics). | `{ preset?, diagramId? }` |
| `bpmn_diff` | Compare two BPMN revisions (or session baseline vs current) in `summary`, `semantic`, `di-identity`, `xml`, or `standard` mode. | `{ beforeXml?, afterXml?, mode? }` |
| `bpmn_export` | Export active document as BPMN 2.0 XML (`bpmn`), rendered SVG (`svg`), or structured model (`json`). | `{ format: 'bpmn' \| 'svg' \| 'json', diagramId?, diagramKey? }` |

## Editing Tools (`annotations.readOnlyHint: false`)

Editing tools are omitted in `mode: 'read-only'` unless `includeWriteTools: true` is set (in which case calls return `{ ok: false, error: { code: 'read-only', ... } }`).

| Tool | Purpose | Key Inputs |
|---|---|---|
| `bpmn_create_diagram` | Initialize a new `process` or `collaboration` diagram atomically. | `{ kind?, processId?, name?, direction?, lanes?, expectedRevision?, dryRun? }` |
| `bpmn_apply` | Execute a batch of shared operations atomically with optimistic concurrency (`expectedRevision`), optional `dryRun`, optional incremental `layout`, and validation. Commits as one Undo/Redo entry. | `{ operations, expectedRevision?, dryRun?, layout?, regenerateRootId?, direction?, validate?, preset?, strict? }` |
| `bpmn_layout` | Run incremental auto-layout (preserving human-adjusted DI coordinates) or explicit regeneration (`regenerateRootId`). | `{ direction?, regenerateRootId?, expectedRevision?, dryRun? }` |
| `bpmn_undo` | Undo the most recent committed edit on the shared `Editor` stack. | `{ expectedRevision? }` |
| `bpmn_redo` | Redo the most recently undone edit on the shared `Editor` stack. | `{ expectedRevision? }` |

## Shared Operations (`@f12o/bpmn/operations`)

All operations are defined once in `shared/operations.mjs` and shared by both the Node CLI and WebMCP:

- **44 Standard `Command[]` operations**: `create`, `createPool`, `append`, `appendAuto`, `connect`, `reconnect`, `delete`, `setName`, `renameId`, `move`, `resize`, `moveDi`, `resizeDi`, `updateWaypoints`, `replaceElement`, `replaceTask`, `setGatewayDefault`, `setUserTaskDefault`, `setProperty`, `setEventDefinition`, `editEventDefinition`, `addBoundaryTimer`, `updateBoundaryTimer`, `bindMessage`, `rebindMessage`, `createDataObjectReference`, `bindDataObject`, `createDataStoreReference`, `bindDataStore`, `setDataSource`, `reconnectDataSource`, `createChoreographyParticipant`, `createChoreographyActivity`, `configureChoreographyActivity`, `setExtensionElement`, `removeExtensionElement`, `applyTemplate`, `unlinkTemplate`, `removeTemplate`, `setTemplateField`, `createModelElement`, `updateModelElement`, `moveModelElement`, `removeModelElement`.
- **4 Extended `Editor` methods**: `editor.moveSelection`, `editor.moveTaskGrowingSubprocess`, `editor.moveTaskToLane`, `editor.arrangeSelection`.
- **6 High-Level Semantic Helpers**: `insertAfter` (supports `reconnectFlowId` splicing and lane placement), `insertBefore`, `assignToLane`, `createBranch`, `createSubprocess`, `createFromPalette`.

## Structured Error Codes

Tools return structured JSON error envelopes (`{ ok: false, tool, error: { code, message, revision?, diagnostics? } }`) instead of throwing (except `AbortError` when an `AbortSignal` is cancelled):

- `read-only` — write tool called while mode or host permissions disallow edits.
- `revision-mismatch` — `expectedRevision` does not match the active document's `sha256:...` revision.
- `host-rejected` — host `beforeCommit` hook rejected the change.
- `validation-failed` — validation failed (or warnings failed under `strict: true`); document rolled back.
- `unknown-operation` / `missing-operation-field` / `unexpected-operation-field` — schema validation failure before execution.
- `no-editor` — host `getEditor()` returned `null`/`undefined`.
