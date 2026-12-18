# Changes

## Unreleased

### Added

- Add the opt-in Business Flow View, profile diagnostics, JSON formatter and SVG renderer to MoonBit, JS, Wasm GC, CLI and Workbench.

- Evaluate FEEL contexts and multi-variable iterations, and UEL collection literals.
- Check vendor child counts, conditional requirements and scoped references.
- Compare MIWG roundtrips with external readers and export review artifacts.
- Preview dynamic XPath, FEEL and UEL expressions with JSON samples and inspect local gateway matches.
- Validate selected vendor declarations and custom profiles on root and imported BPMN documents.
- Compare the remaining notation gallery regions against separately drawn SVG references and check call and band interiors.

- Compile linked schemas offline, check WSDL 1.1 and 2.0 protocol declarations and resolve XML Base in external declarations.
- Check process and collaboration constraints with paired evidence, independent landmark checks and test-only viewer comparisons.
- Report explicitly deferred sequence flows in executable processes as errors under §10.9. Existing models may require correction.

- Validate linked BPMN contracts, scoped XSD and WSDL references, process expressions and collaboration mappings.
- Add optional diagram appearance diagnostics, revise call markers and participant bands and compare notation sheets in Chromium.
- Edit model opens a schema-driven inspector with attributes, child insertion, same-tag ordering and reference-aware removal.
- Resolve external BPMN, XSD and WSDL declarations offline. Inspect diagram scope and process, interaction and resource diagnostics.
- Protect vendor attributes and audit expected renames on exchange. Exercise marker combinations in Chromium and distinguish called global tasks and event subprocess triggers.

- Inspect model and diagram diagnostics together with validateModel. See [coverage by modeling clause](compat/process-modeling.md).
- Create and update semantic elements by XML path, edit event definitions, bind data stores, and configure multi-party choreography activities.
- Protect vendor extension subtrees during a browser editing session with [prepareModelerExchange](compat/miwg.md).
- Improve automatic placement in nested diagrams and routing on large graphs.

- Delete an eligible single task and its attached sequence flows directly from the Modeler canvas. One Undo restores the task and its connections. [Issue](issues/open/20261202-modeler-context-replace.md)

- Step through a plain none intermediate throw as a milestone in Modeler or Viewer simulation. It records the transition without waiting for an external trigger or changing the BPMN.

- Use **Save BPMN with preview layout** in the Modeler to download a BPMN file with the displayed layout for an eligible single process without diagram information. The open document keeps its original layout state.

- Update a supported interrupting boundary timer in the Modeler Inspector, including after reopening a BPMN file. The Inspector shows the current whole-minute duration and a change takes one Undo step.

- Add a one-shot interrupting timer to a plain Boundary Event attached to a User Task from the Modeler Inspector. Enter 1–1440 whole minutes and use Undo to restore the original event and its connections.

- Open **Process settings** in the Modeler when the active diagram directly identifies a top-level BPMN Process. Set or clear its executable flag in the Inspector and undo the edit in one step.

- Workbench Lint warns when an earlier unconditional flow can take precedence over a later conditional flow at an Exclusive Gateway. Activate the warning to select the affected flow and focus its properties. Exports remain available.

- Set, change, or clear an exclusive gateway’s default outgoing sequence flow in the Modeler Inspector and the MoonBit, JS, and Wasm GC editor APIs. Assignments require an outgoing flow without a condition expression and preserve the diagram layout.

- Change a selected task’s type directly on the Modeler canvas. Compatible changes keep connections and layout and undo in one step.

- Change the lane of an existing task without changing its sequence flows. The workbench moves the task and updates lane membership in one undoable edit.

- Move a task and expand its subprocess to the right or bottom in one undoable Modeler edit. Plain moves and lane sizes are unchanged.

- Opt into grid and edge/center guides when dragging shapes in the Modeler. Snapping preserves group offsets and does not change numeric positioning.

- Align selected Modeler shapes to the left or top and distribute them with equal horizontal or vertical gaps. Each arrangement is one undoable edit.

- Auto-place a connected task near its source without overlapping diagram shapes or leaving the source lane. Manual coordinate entry is still available.

- Copy, cut, and paste flow-node selections in unpartitioned process diagrams. Internal connections and authored extensions follow the selection. Cut and paste each create one undo step.

- Select multiple diagram elements with a modifier or selection rectangle. Move or delete the selection in one undo step.

- Commit a batch of ordered edits as one atomic undo step with the MoonBit, JS and Wasm GC editor APIs.

- Load an exact-version template catalog, update reopened BPMN, unlink template metadata, or remove template-owned fields. Typed conditions and host-generated UUIDs are committed with the edit.
- Manually trigger a boundary timer against an active token or subprocess frame. Select multiple outgoing flows at inclusive gateways and join the arrivals within the current execution scope.

- Append a connected task, replace a compatible task type, edit one DI edge’s waypoints, and edit sequence flow conditions in the APIs and workbench.

- Choose which data association source reference to edit. Input association edges honor a valid explicit DI source and reroute when that occurrence changes. [Issue](issues/done/20261202-multi-reference-data-associations.md)

- Select, move and resize an individual DI shape when a BPMN element has multiple representations. The detailed drawing API and SVG expose the same keys as the geometry diff. [Issue](issues/done/20261202-di-specific-modeling-operations.md)

- Export resolved qualified BPMN and DI references as bare IDs with the opt-in interoperable export in MoonBit, JS, Wasm GC, the CLI and the workbench. [Issue](issues/done/20261202-qname-interoperable-export.md)

- Detailed geometry diffs identify the specific DI representation in MoonBit, JS, Wasm GC, the CLI and the workbench.

### Changed

### Fixed

- Render directed BPMN Associations and Data Associations with open chevrons at their directed endpoints.

- When a BPMN edge has both a valid `color:border-color` and a valid `bioc:stroke`, the standard border color takes precedence regardless of XML attribute order.

- When a BPMN shape has both a valid `color:border-color` and a valid `bioc:stroke`, the standard border color takes precedence regardless of XML attribute order.

- When a BPMN shape has both a valid `color:background-color` and a valid `bioc:fill`, the standard background color takes precedence regardless of XML attribute order.

- Show BPMN Group captions from the referenced category value.

- Show the boxed plus marker on BPMN Call Activities even when the diagram sets `isExpanded="true"`.

- Center Message Flow envelopes halfway along the drawn line, including when waypoints are unevenly spaced.

- Standard BPMN exclusive gateways display the X marker when the standard BPMN DI `isMarkerVisible` attribute contains `true` or `1` with surrounding XML whitespace.

- Moving selected tasks together with the keyboard or pointer preserves the waypoints and explicit label positions of unambiguous sequence flows between them. [Issue](issues/open/20261202-modeler-bulk-edit.md)

- Manually triggering a standard inline boundary timer in the Simulator keeps the host active when an unqualified `cancelActivity` value of `false` or `0` has surrounding XML whitespace (space, tab, line feed, or carriage return). Use **Interoperable BPMN ↓** to export canonical Boolean spellings for interchange.

- Prevent adding or changing a condition on an Exclusive Gateway’s current default flow. The Modeler explains how to change or clear the default first.

- Paste selections with small BPMN labels without changing extension geometry or process child order. Cut refuses edits that would remove geometry from another diagram or capture geometry that cannot be pasted back.

- Interoperable BPMN export trims whitespace around resolved references so other readers can resolve their IDs.

- Waypoint edits accept endpoints on event, gateway, conversation and activity outlines. New or moved endpoints at empty bounding-box corners receive a docking diagnostic. Middle edits may retain previously accepted endpoints.

- Generated diagrams use a bounded routing pass to reduce proper edge crossings while preserving docking and containment.

- SVG viewports include multiline and rotated label extents. Unicode 17.0 widths distinguish half-width kana and wrap long runs at grapheme boundaries.

- Conversation links follow endpoint move, resize and reconnect operations in their collaboration. Automatic rerouting preserves authored waypoint extensions and DI labels. [Issue](issues/done/20261202-remaining-edge-family-routing.md)

- Data associations reroute when their visual endpoints move or resize. Reconnect updates all diagram representations and preserves the association’s authored content.

- SVG labels wrap to the available width at the configured font size, including Japanese text, explicit line breaks and authored edge labels.

### Deprecated

### Removed

### Security

### Migration
