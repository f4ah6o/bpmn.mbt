# Viewer notation coverage

The SVG renderer reads semantic elements through their BPMN DI references. Authored diagram bounds, label bounds and waypoints supply the coordinates. The following inventory groups visible notation by BPMN family. The glyphs are original drawings. The normative source is the [OMG BPMN 2.0.2 specification](https://www.omg.org/spec/BPMN/2.0.2/).

| Notation | Rendering and identifying properties | Verification input |
| --- | --- | --- |
| Start, intermediate catch/throw, boundary and end events | Single, double or heavy outer ring. `isInterrupting` and `cancelActivity` control dashed outlines. Catch and throw use open and filled symbols. | `notation.bpmn`, `intake.bpmn`, `collaboration.bpmn` |
| Event definitions | Message, timer, signal, error, escalation, cancel, compensation, conditional, terminate and link. Multiple definitions use a pentagon or the parallel-multiple cross. Local event definition references use the QName scope of the reference. | `notation.bpmn`, `parallel.bpmn` |
| Tasks | Generic, user, manual, service, send, receive, instantiating receive, script and business rule. | `notation.bpmn` |
| Activity markers | Standard loop, sequential and parallel multi-instance, compensation, ad hoc and collapsed subprocess. Multiple markers are positioned together. | `notation.bpmn` |
| Subprocesses and calls | Expanded and collapsed subprocesses, dashed event subprocess, transaction double border, thick call activity. | `notation.bpmn`, `parallel.bpmn` |
| Gateways | Exclusive with optional X, parallel, inclusive, complex, event-based, instantiating exclusive and parallel event gateways. | `notation.bpmn`, `intake.bpmn`, `parallel.bpmn` |
| Data | Folded document, collection marker, input and output arrows, data store cylinder, directed data association. | `notation.bpmn` and the upstream data-element corpus |
| Participants, lanes and artifacts | Participant/pool, participant multiplicity, horizontal and vertical lanes, text annotation bracket, group outline. | `collaboration.bpmn`, `notation.bpmn` |
| Connections | Sequence flow with default slash or conditional diamond, message flow with open endpoints and optional envelope, undirected and directed associations on dotted lines. | `intake.bpmn`, `collaboration.bpmn`, upstream DI corpus |
| Conversation | Conversation hexagon, call border, collapsed sub-conversation marker and double-line conversation link. | `notation.bpmn`, diagram `Diagram_C` |
| Choreography | Task, call and sub-choreography outlines, loop markers, initiating and non-initiating DI participant bands and attached message markers. | `notation.bpmn`, diagram `Diagram_Ch` |
| Labels and colors | Background, border and label color, font family, size, weight, slant and decoration. | Style-only and label-style cases in `differential.test.mjs` |
| Missing or unsupported notation | Located diagnostics for unresolved DI targets, unknown shapes or edges, unresolved event definitions or label styles, invalid dimensions and missing waypoints. | `draw` diagnostics and parsed XML diagnostics |

The same-DI browser comparison verifies semantic IDs, shape coordinates and waypoints in the intake diagram. It saves both rendered images, a pixel difference image and the differing-pixel count under Playwright's test output. The pixel count measures visual differences between the two implementations on this fixture.
