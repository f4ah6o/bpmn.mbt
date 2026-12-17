# Process modeling evidence

Scope follows [BPMN 2.0.2 §2.2](https://www.omg.org/spec/BPMN/2.0.2/PDF).
These are implementation and regression checks. A passing test run cannot
establish complete Process Modeling Conformance.

| Clause | What can be checked | Remaining evidence or limitation |
| --- | --- | --- |
| 2.2.1 Modeling packages | [Declaration tests](model-schema-coverage.test.mjs) exercise 170 XML names, 121 concrete XSD complex types and two primitive roles. | Synthetic graphs exercise serialization. The examples do not represent all valid business models. |
| 2.2.2 Elements | [Edit model](model-editor.spec.mjs) offers a structured inspector for semantic elements, nested children, anonymous siblings, IDs and typed roles. | Semantic creation does not add diagram shapes. Use the canvas for placement. Mixed XML and opaque extensions can still require source editing. |
| 2.2.3 Visual appearance | [Notation cases](notation-cases.mjs) exercise 327 regions on 11 sheets. [Chromium](notation-raster.spec.mjs) compares pixels. [Appearance warnings](appearance.test.mjs) check placement and flags. | See [independent evidence](#visual-checks) for geometry probes, reference coverage and exclusions. |
| 2.2.4 Structure | [Import checks](imports.test.mjs) cover scoped declarations, chameleon includes and WSDL references. [Linked validation](linked-model.test.mjs) checks reachable BPMN documents and contracts offline. | [Schema compilation](schema-compile.test.mjs) and [WSDL bindings](wsdl-protocol.test.mjs) cover additional constraints. [WS-Policy checks](wsdl-policy.test.mjs) cover declarations and references. Vendor extensions and actual policy enforcement require review. |
| 2.2.5 Semantics | [Process rule inventory](semantic-inventory.test.mjs) pairs each implemented process diagnostic with a clause, control and violation. See also [interaction checks](interaction-semantics.test.mjs) and [collaboration rules](collaboration-rules.test.mjs). | See [chapter review](process-clause-review.md) for coverage limits. Ambiguous participant ownership, imported process behavior and expression equivalence require further review. |
| 2.2.6 Attributes and associations | [Catalog](catalog.test.mjs), inherited attribute tests across 380 placements, [reorder and removal](edit-siblings.test.mjs), and reference type checks. | Test coverage by declaration does not cover every value, pair of references or context. |
| 2.2.7 Optional and extended content | [Protected exchange](miwg.md) guards opaque subtrees and foreign attributes. An optional rename audit compares the restored tree against declared changes. | The adapter cannot infer the intent of arbitrary edits or interpret references inside opaque content. |
| 2.2.8 Visual interchange | [DI validation](diagram-validation.test.mjs) checks scope, explicit and implicit endpoints, projections and bands. [MIWG](miwg.md) exercises 22 pinned documents. | The external Modeler loses an edge and label in C.7.0. Default protected restoration rejects this loss. A successful test includes that expected rejection. |

Process execution, BPEL mapping and choreography conformance are separate.
Additional choreography authoring tests exercise participants, message flows
and changes of initiator. Automatic placement quality is measured separately
from interchange of authored diagrams.

## Visual checks

[Landmark tests](notation-oracle.spec.mjs) derive expectations from semantic XML
and DI independently of the renderer and raster baselines. They inspect 331
examples across Tables 12.8–12.35 on each backend. Five use fallback rendering.
[External comparisons](notation-external.spec.mjs) use a test-only bpmn-js
viewer on 300 of the 327 gallery regions. They compare internal markings
on 242 and silhouettes on the remaining 58 call and band cases.
[Independent interior checks](notation-interiors.spec.mjs) cover those 58
with a separate Canvas drawing and localized mutation tests.
[Independent SVG references](notation-reference.mjs) cover all 27 regions
that the external viewer cannot import, including choreography, direct data
objects, conversations, a standalone message and a conversation link.
The two reference implementations are maintained here. They have separate
drawing logic but do not constitute independent certification. Pixel
tolerances, sampled geometry, fonts and a finite set of combinations limit
what these tests establish.

## Data-dependent checks

[Expression probes](expression-model.test.mjs) evaluate a supplied input
on each reachable schema-valid document. [XPath comparisons](expression-reference.spec.mjs)
use Chromium as a second implementation for scalar conditions.
These probes cover individual evaluations and local branch decisions.
They cannot establish all reachable states, scheduling or arbitrary
expression-language semantics. See [sample evaluation](../README.md#sample-evaluation).

[Vendor declarations](vendor-declarations.test.mjs) check known and
caller-declared attributes and extension elements by namespace. Unknown
extensions can be reported. No vendor libraries or extension code run.
Preserving an opaque extension does not establish its business meaning.

## Reproduce

Run npm ci, npm run build, npm run test:core, npm run test:compat and
npm run test:browser. Run npm run test:coverage to detect schema inventory
drift, npm run test:miwg for reference interchange and npm run test:inventory
for layout metrics. See the verification workflow for toolchain and corpus
versions. Retain warnings alongside errors when assessing a model.
