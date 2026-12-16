# Process modeling evidence

Scope follows [BPMN 2.0.2 §2.2](https://www.omg.org/spec/BPMN/2.0.2/PDF).
These are implementation and regression checks. A passing test run cannot
establish complete Process Modeling Conformance.

| Clause | What can be checked | Remaining evidence or limitation |
| --- | --- | --- |
| 2.2.1 Modeling packages | [Declaration tests](model-schema-coverage.test.mjs) exercise 170 XML names, 121 concrete XSD complex types and two primitive roles. | Synthetic graphs exercise serialization. The examples do not represent all valid business models. |
| 2.2.2 Elements | [Edit model](model-editor.spec.mjs) offers a structured inspector for semantic elements, nested children, anonymous siblings, IDs and typed roles. | Semantic creation does not add diagram shapes. Use the canvas for placement. Mixed XML and opaque extensions can still require source editing. |
| 2.2.3 Visual appearance | [Notation cases](notation-cases.mjs) exercise 327 regions on 11 sheets. [Chromium](notation-raster.spec.mjs) compares pixels. [Appearance warnings](appearance.test.mjs) check placement and flags. | Baselines capture renderer behavior. Independent review of variants, fonts and arbitrary geometry is still needed. |
| 2.2.4 Structure | [Import checks](imports.test.mjs) cover scoped declarations, chameleon includes and WSDL references. [Linked validation](linked-model.test.mjs) checks reachable BPMN documents and contracts offline. | Full XSD restriction semantics, protocol extensions and runtime behavior need dedicated processors. |
| 2.2.5 Semantics | [Process rule inventory](semantic-inventory.test.mjs) pairs each implemented process diagnostic with a clause, control and violation. See also [interaction checks](interaction-semantics.test.mjs) and [collaboration rules](collaboration-rules.test.mjs). | See [chapter review](process-clause-review.md) for coverage limits. Ambiguous participant ownership, imported process behavior and expression equivalence require further review. |
| 2.2.6 Attributes and associations | [Catalog](catalog.test.mjs), inherited attribute tests across 380 placements, [reorder and removal](edit-siblings.test.mjs), and reference type checks. | Test coverage by declaration does not cover every value, pair of references or context. |
| 2.2.7 Optional and extended content | [Protected exchange](miwg.md) guards opaque subtrees and foreign attributes. An optional rename audit compares the restored tree against declared changes. | The adapter cannot infer the intent of arbitrary edits or interpret references inside opaque content. |
| 2.2.8 Visual interchange | [DI validation](diagram-validation.test.mjs) checks scope, explicit and implicit endpoints, projections and bands. [MIWG](miwg.md) exercises 22 pinned documents. | The external Modeler loses an edge and label in C.7.0. Default protected restoration rejects this loss. A successful test includes that expected rejection. |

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
