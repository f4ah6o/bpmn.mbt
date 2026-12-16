# Process modeling evidence

Scope follows [BPMN 2.0.2 §2.2](https://www.omg.org/spec/BPMN/2.0.2/PDF).
These are implementation and regression checks. A passing test run cannot
establish complete Process Modeling Conformance.

| Clause | What can be checked | Remaining evidence or limitation |
| --- | --- | --- |
| 2.2.1 Modeling packages | [Schema inventory](model-schema.md), parse and edit BPMN common, foundation, service, process, collaboration, interaction, data and conversation content | A declaration mapping alone does not exercise each legal context, imported model or combination of types. |
| 2.2.2 Elements | Typed commands for event definitions, data stores, I/O, conversation links and activities, plus XML path commands for nonvisual elements | The graphical palette does not expose every construct. Some edits require a path or XML. |
| 2.2.3 Visual appearance | Viewer snapshots, marker tests and multi-diagram fixtures | Pixel comparisons cover selected samples. Review every symbol, decoration, combination and label against the specification before claiming visual conformance. |
| 2.2.4 Structure | Offline XSD validation, reference diagnostics and semantic checks on scope, lanes, collaboration, I/O and event definitions | The editor permits incomplete intermediate states. External declarations can require additional resolution. |
| 2.2.5 Semantics | JS and Wasm cases for branch conditions, event pairing, compensation, gateway and subprocess constraints | The rule set has no exhaustive clause-by-clause positive and negative oracle. Warnings require review. |
| 2.2.6 Attributes and associations | Inspect the parsed model and XML, use createModelElement and updateModelElement with paths to repeated, anonymous children | Changing identity, association endpoints and diagram geometry requires coordinated edits. Check both XML and DI afterwards. |
| 2.2.7 Optional and extended content | Descriptor tests, extension preservation, [protected exchange](miwg.md) | The exchange session requires stable owners and treats protected content as opaque. |
| 2.2.8 Visual interchange | validateDiagram, [MIWG](miwg.md), authored planes, waypoints, participant bands and label styles | Passing DI checks cannot guarantee identical placement or lossless interchange with arbitrary editors. |

Process execution, BPEL mapping and choreography conformance are separate.
Additional choreography authoring tests exercise participants, message flows
and changes of initiator. Automatic placement quality is measured separately
from interchange of authored diagrams.

## Reproduce

Run npm ci, npm run build, npm run test:core, npm run test:compat and
npm run test:browser. Run npm run test:coverage to detect schema inventory
drift, npm run test:miwg for reference interchange and npm run test:inventory
for layout metrics. See the verification workflow for toolchain and corpus
versions. Retain warnings alongside errors when assessing a model.
