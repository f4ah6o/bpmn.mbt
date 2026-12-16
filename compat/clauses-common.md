# Common elements and collaboration semantics

This review maps [OMG BPMN 2.0.2, chapters 7–9](https://www.omg.org/spec/BPMN/2.0.2/PDF#page=49) to executable checks. A row describes the behavior exercised and the limits of that evidence. An example, a schema-valid document or a diagnostic count alone cannot establish Process Modeling Conformance.

## Reading the evidence

- **F** links [foundation rules](../internal/lint/foundation_rules.mbt) to [foundation pairs](foundation-rules.test.mjs).
- **C** links [collaboration rules](../internal/lint/collaboration_rules.mbt) to [collaboration pairs](collaboration-inventory.test.mjs), [interaction cases](interaction-semantics.test.mjs) and [reference tests](collaboration-rules.test.mjs).
- **P** links [graph checks](../internal/lint/semantics.mbt), [process checks](../internal/lint/advanced.mbt) and [typed references](../internal/lint/process_references.mbt) to the [process inventory](semantic-inventory.test.mjs).
- **X** uses the [offline schema validator](schema.test.mjs), [declaration inventory](model-schema-coverage.test.mjs) and [specific cardinality cases](common-clauses.test.mjs). **L** uses [scoped imports](imports.test.mjs), [foreign declarations](foreign-imports.test.mjs) and [linked models](linked-model.test.mjs). Supply referenced documents to check imports.
- **V** identifies [notation cases](notation-matrix.test.mjs), [raster checks](notation-raster.spec.mjs) or a more specific visual test. A semantic role can be valid even if its rendering needs inspection.

For F, C and P, search the linked inventory for the diagnostic code. Paired tests run a control and a counterexample in JavaScript and Wasm GC. F and C also check both sides against BPMN20.xsd. Warnings indicate unresolved, ambiguous or deployment-dependent behavior. A missing warning does not prove runtime behavior.

## Chapter 7 — Modeling and connection rules

| Clause | Condition or behavior | Evidence and boundary |
| --- | --- | --- |
| 7.1–7.2.1 | Process, interaction and collaboration views have different purposes. | [Model families](model-family.test.mjs) and [interchange](miwg.md) exercise selected views. Business intent and execution are outside the static checks. |
| 7.3–7.4 | Basic and extended elements have distinct roles and diagram contexts. | X and V cover declarations and examples. See C `flow-container-member` for process versus choreography content. |
| 7.5 | Text, outline and marker conventions distinguish elements. | V, [appearance tests](appearance.test.mjs) and [label layout](label-layout.test.mjs). Human readability, all style combinations and arbitrary zoom levels need visual review. |
| 7.6.1 (7.3) | Sequence flow connects compatible flow nodes within its container. Ordinary flow cannot cross subprocess boundaries. | P `sequence-endpoint`, `sequence-scope`, `sequence-reference`, `event-subprocess-flow`, `start-incoming`, `end-outgoing`. [Context cases](semantic-context.test.mjs) include explicit border events. |
| 7.6.2 (7.4) | Message flow connects distinct pools using participant, activity or suitable event endpoints. | P `message-endpoint`, `message-participant`, `message-same-participant`. C `message-ownership-conflict` rejects impossible assignments. C `message-ownership-ambiguous` warns on multiple remaining assignments. |
| 7.7 | Extensions retain the meaning of standard elements. Required extensions demand adopter support. | F `extension-definition`, `extension-understanding` (warning), C `reference-type`. [XML tests](xml-interoperability.test.mjs) cover preservation. Extension behavior and compatibility with the adopter require separate review. |
| 7.8 | Illustrative diagram. | [MIWG corpus](miwg.md) supplies independent examples. The illustration is not an executable test oracle. |

## Chapter 8 — Infrastructure, foundation, common elements and services

| Clause | Condition or behavior | Evidence and boundary |
| --- | --- | --- |
| 8.1–8.2.1 (8.1) | Definitions own root elements and set default languages. | X, F `language-uri`. URI syntax does not imply implementation of a language. |
| 8.2.2–8.2.3 (8.2–8.4) | Import type identifies a document language by absolute URI. Relative locations resolve in the declaring document. | F `import-type-uri`, X and L. Offline resolution uses supplied documents. External systems and remote locations are not contacted. |
| 8.3.1–8.3.2 (8.5–8.6) | Referenced elements need unique IDs. Documentation has a media type. | [XML diagnostics](xml-interoperability.test.mjs), X, F `text-format`. Future intent to reference anonymous nodes is unknowable. |
| 8.3.3 (8.7–8.14) | Mandatory extensions identify a definition. BPMN-looking elements inside extension payloads do not declare model interfaces. | F `extension-definition`, `extension-understanding`, C `reference-type`. Vendor interpretation remains external. |
| 8.3.4–8.3.6 (8.15–8.19) | Relationships have sources and targets. Root elements belong to definitions. | X verifies cardinality and placement. L checks addressable names where supported. Arbitrary external relationship semantics remain opaque. |
| 8.4.1 (8.20–8.24) | Associations reference model elements. Groups can reference category values. Text annotations use media types. | F `association-endpoint`, `category-owner`, `text-format`. [Association markers](association-marker.test.mjs). Geometric enclosure alone does not validate business classification. |
| 8.4.2 (8.31–8.35) | A subscription binds properties of its selected correlation key. Retrieval expressions reference messages. | C `correlation-binding`, `reference-type`, `message-reference`. Evaluation of extraction paths and runtime matching needs actual message data. |
| 8.4.3–8.4.5 | Error, escalation and event definitions have typed references and context-sensitive triggers. | C `reference-type`, F `item-definition-target`, P `event-trigger`, `event-handler-conflict`. Runtime propagation and handler execution require execution evidence. |
| 8.4.6–8.4.7 (8.43–8.44) | Formal expressions identify their language and optional result type. Flow elements may reference categories. | F `language-uri`, `item-definition-target`, C `reference-type`. [XPath checks](../internal/lint/process_expressions.mbt) cover selected forms. General expression equivalence is unverified. |
| 8.4.8–8.4.9 (8.45–8.46) | Process and choreography containers have different member types. Gateway direction constrains edge counts. | C `flow-container-member`, P `gateway-direction` and event-gateway cases. Choreography execution is out of scope. |
| 8.4.10 (8.47) | A collection cannot be declared with an atomic XML Schema structure. Item references target item definitions. | F `item-collection-type`, `item-definition-target`, C `data-reference`, `data-collection` (warning), P `multi-instance-item-type`. Built-in XSD 1.0 atomic types are distinguished from list types. Custom type semantics require a supplied type system. |
| 8.4.11 (8.48) | Message payloads have item references. Message identity constrains an exchange. | C `data-reference`, `message-reference`, `message-flow-contract`, L. Unknown message definitions do not establish a contradiction. |
| 8.4.12 (8.49–8.50) | Resource parameters are typed and refer to the selected resource. | F `resource-required-parameter` (warning), P `resource-binding`. Deployment may supply values. |
| 8.4.13 (8.51–8.52) | Executable processes forbid explicitly non-immediate sequence flows. Conditions have scalar boolean results. Conditional activity branches need alternatives. | F `sequence-immediate`, `sequence-condition-type`, `conditional-activity-flow`. P `conditional-flow-source`, `default-flow`, `default-source`, `default-condition`. The checker reads the declared result type. It does not run the expression. |
| 8.4.14 | Common XML types use declared element order and cardinalities. | X. See [activities and data](clauses-activities.md) for C `data-scope`, `data-port`, `io-set`, `io-member`, `data-transformation` and F `data-source`. |
| 8.5.1–8.5.4 (8.65–8.69) | Interfaces have operations. Operations consume one message, may produce one and may declare errors. Participants may expose endpoints. | X, C `message-reference`, `reference-type`, P `binding-interface`, L. Actual service addresses, availability and invocation remain external. |

## Chapter 9 — Collaboration and conversations

| Clause | Condition or behavior | Evidence and boundary |
| --- | --- | --- |
| 9.1–9.2.1 (9.1) | A collaboration can include a choreography. Choreographies and global conversations cannot themselves include one. | C `collaboration-choreography`, `collaboration-reference`, X. A call to a choreography is a separate construct. |
| 9.3–9.3.1 (9.2–9.7) | Pools can be black boxes or reference processes. Participant mappings respect the two scopes. Multiplicity bounds govern the marker. | C `participant-process`, `participant-mapping`, `participant-multiplicity`, `reference-type`. [Pool and band tests](participant-multiplicity.test.mjs) check maximum one, multiple and unspecified. Actual instance counts are runtime data. |
| 9.3.2 | Lane members belong to the flow container and are unique within their set. | C `lane-duplicate`, P `lane-scope`, `lane-partition-type`. Lane placement is a separate DI concern. |
| 9.4–9.4.1 (9.8) | Message source and destination have compatible roles. Shared process definitions can represent several pools. | P endpoint checks under 7.6.2, C `message-flow-contract`, `message-ownership-conflict`, `message-ownership-ambiguous` (warning). A single unpooled internal process is allowed. |
| 9.4.2 (9.9) | Mappings preserve message direction and use consistent participants from a single call. | C `message-flow-mapping`, `collaboration-mapping`. Repeated calls cannot combine the sender of one with the receiver of another. Missing external roles remain unknown. |
| 9.5–9.5.3 (9.10–9.11) | Conversations involve at least two parties and may overlap. Nested parties stay within parent membership. | C `conversation-scope`, `conversation-participants`, `conversation-membership`. A missing explicit list can be supplemented by links or flows. Unresolved links limit inference. |
| 9.5.4–9.5.5 (9.12) | Calls use collaborations or global conversations. Calls obtain flows from the called model. A global conversation contains no conversation nodes. | C `collaboration-reference`, `call-conversation-message`, `global-conversation-member`, `participant-mapping`. |
| 9.5.6–9.5.7 (9.13–9.14) | A link has exactly one conversation endpoint. Associations distinguish inner and outer models. | C `conversation-link`, `conversation-scope`, `conversation-ownership-ambiguous` (warning), `collaboration-mapping`. A shared process alone cannot identify its pool. |
| 9.5.8 | Included choreography and collaboration agree on closure. Correlation keys constrain message matching. | C `collaboration-closed`, `correlation-binding`. Static checks cannot detect actual extra messages or prove correlation uniqueness. |
| 9.6 | A conversation lane constrains exchanges in its child lanes, subprocesses and resolved calls. | C `conversation-lane`, `conversation-lane-unresolved` (warning). Missing mappings do not prove a violation. |
| 9.7–9.8 | Embedded choreography participant and flow mappings refer to the correct diagrams. Collaboration XML has defined order and multiplicity. | C `participant-mapping`, `message-flow-mapping`, `collaboration-mapping`, X. Inference from matching partner names or identical message names is not assumed. |

## Reproduction

After installing dependencies, run `npm run build:bindings` and
`node --test compat/common-clauses.test.mjs compat/foundation-rules.test.mjs compat/collaboration-inventory.test.mjs compat/interaction-semantics.test.mjs compat/semantic-inventory.test.mjs compat/participant-multiplicity.test.mjs`.
Run the import, notation and browser suites separately when reviewing linked or visual evidence.
