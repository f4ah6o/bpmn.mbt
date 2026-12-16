# Events, gateways, compensation, lanes and process instances

This matrix follows [OMG BPMN 2.0.2, §§10.5–10.12, pp. 232–313](https://www.omg.org/spec/BPMN/2.0.2/PDF). Rows group closely related requirements. They identify checks, portability warnings, behavior requiring runtime information and gaps. A successful check on a model does not establish full conformance.

## Evidence

* **P** refers to paired clean and violating models in the [process inventory](semantic-inventory.test.mjs). Search by diagnostic code. The suite requires every diagnostic in the enumerated process rule files to have paired evidence on JS and Wasm GC.
* **E** refers to [event and scope cases](semantic-event-contracts.test.mjs). **C** refers to the [collaboration checks](collaboration-rules.test.mjs) and [collaboration inventory](collaboration-inventory.test.mjs). **F** refers to [foundation tests](foundation-rules.test.mjs).
* **X** refers to the [offline schema tests](schema.test.mjs) and [descriptor inventory](model-schema-coverage.test.mjs). These check structure and types. They do not evaluate arbitrary business expressions.
* **V** refers to [notation tests](notation-matrix.test.mjs), [browser raster checks](notation-raster.spec.mjs) and [diagram validation](diagram-validation.test.mjs). **R** refers to the [simulation inventory](simulation-inventory.test.mjs) and [selected runtime cases](advanced-simulation.test.mjs). These suites sample behavior and do not exhaust every rendering or execution path.

The main implementations are [topology](../internal/lint/semantics.mbt), [event and partition contracts](../internal/lint/advanced.mbt), [references and payloads](../internal/lint/process_references.mbt), [XPath](../internal/lint/process_expressions.mbt), [interactions](../internal/lint/collaboration_rules.mbt) and [foundation rules](../internal/lint/foundation_rules.mbt).

## 10.5 Events

| Clause | Condition or behavior | Evidence and boundary |
| --- | --- | --- |
| 10.5.1 | Catch and throw roles, permitted triggers, global or inline definitions | P `event-trigger`, `event-definition-ref`, `event-definition-external`. Unresolved imported declarations require a supplied model. V checks event rings and trigger symbols. |
| 10.5.1 | Multiple catches and payload order | P `parallel-multiple`, `event-port-count`, `event-port-type`. Port comparisons require resolvable payload types. Multiple untyped definitions without ports remain accepted. R covers selected triggers. |
| 10.5.2 | Starts and implicit entry, start/end coexistence, outgoing flow without conditions | P `process-start`, `process-end`, `start-incoming`, `start-outgoing`, `conditional-flow-source`. See [expanded border events](semantic-context.test.mjs). Implicit instantiation and races are runtime behavior. |
| 10.5.2 | Normal subprocess versus triggered subprocess starts | P `subprocess-start`, `event-subprocess-start`, `event-subprocess-flow`, `error-start-interrupting`. P `start-interruption` warns when a non-interrupting declaration has no effect. |
| 10.5.2 | Conditional start must not read data from the instance being created | P `start-instance-data` and `xpath-arguments`. Only recognized XPath calls are inspected. Indirect access and other languages remain unresolved. |
| 10.5.2–4 | Message directions, participants and end results | P `message-endpoint`, `message-participant`, `message-same-participant`, `end-message-multiple`. C checks message declarations. Delivery and actual recipients require runtime observations. |
| 10.5.3 | End topology, terminal results, error, escalation, cancel and compensation | P `end-incoming`, `end-outgoing`, `event-trigger`, `throw-code`, `cancel-scope` and §10.7 below. Eventual token consumption for arbitrary loops is unproved. |
| 10.5.4 | Intermediate events in flow and attached to activities | P `intermediate-flow`, `intermediate-catch-trigger`, `boundary-incoming`, `boundary-outgoing`, `boundary-host`, `boundary-interrupting`. A triggerless intermediate event is a throw. Compensation catches have no outgoing flow. |
| 10.5.5 | Cancel, error, escalation, compensation and terminate definitions | P `cancel-scope`, `event-trigger`, `throw-code`, §10.7. V checks the distinct symbols. Runtime propagation, termination across concurrent branches and transaction protocols require separate execution tests. |
| 10.5.5 | Conditional expression and result | P `conditional-formal`, `activation-boolean`. Executable conditions require a formal expression. Known scalar XML Schema types can be checked without evaluating the expression. |
| 10.5.5 | Links remain at one process level and pair by name and direction | P `link-name`, `link-pair`, `link-reference`, `link-direction`. Matching permits multiple throw sites for one catch. |
| 10.5.5 | Message, operation and signal binding | P `event-operation-message` rejects mismatch with known operation messages. P `executable-message`, `executable-event-operation`, `executable-event-signal` are warnings for incomplete executable declarations. Missing required execution bindings still need correction before execution. |
| 10.5.5 | Timer field choices and ISO 8601 values | P `timer-choice`, `timer-expression` (warning), `timer-literal`. E tests extended dates, leap years, duration unit order, fractions and recurrence fields including a global definition. The literal checker covers a subset. Time zones, alternate formats and expressions evaluated by an engine are outside its verdict. |
| 10.5.6 | Handler uniqueness and interruption | P `event-handler-conflict` and [reordered multiple triggers](semantic-advanced.test.mjs). Matching uses declaration identity or error and escalation codes within the same handler scope. Dynamic matches, boundary versus inline precedence and concurrency are runtime concerns. |
| 10.5.7 | Process and nested scope visibility | P `sequence-scope`, `compensation-scope`, `lane-scope`, `link-pair`. C checks association visibility. Execution snapshots, token lifecycle and correlation state require R or an engine. |
| 10.5.8 | XML structures for event elements, definitions, ports and references | X plus P for reference targets and trigger-specific constraints. |

## 10.6 Gateways

| Clause | Condition or behavior | Evidence and boundary |
| --- | --- | --- |
| 10.6.1 | Split or join, mixed, converging and diverging cardinalities | P `gateway-direction`, `sequence-endpoint`, `sequence-reference`. V checks gateway symbols. |
| 10.6.2 | Exclusive branch conditions, default and branch order | P `default-source`, `default-flow`, `default-condition` (ignored condition warning). [XOR comparison](compare-xor-order.test.mjs) checks order changes. R exercises branch selection. |
| 10.6.3 | Inclusive split and synchronization | Same default checks and F for condition type. R exercises selected joins. Determining the status of every reachable branch is outside the static checker. |
| 10.6.4 | Parallel gateway has no default or flow condition | P `conditional-flow-source`, `default-source`, `gateway-direction`. R samples synchronization. |
| 10.6.5 | Complex activation and reset | P `activation-boolean` rejects a known collection or non-Boolean declared type. Result values, activation counts, waiting state and reset schedules require execution. |
| 10.6.6 | Event-based alternatives, topology, targets and trigger types | P `event-gateway-branches`, `event-gateway-target`, `event-gateway-trigger`, `event-gateway-mixed`, `event-gateway-boundary`, `event-gateway-join`, `conditional-flow-source`. |
| 10.6.6 | Instantiation and parallel correlation | P `event-gateway-incoming`, `event-gateway-type`. C checks declared correlation bindings. Equality of correlation values across messages and race outcomes require runtime data. |
| 10.6.7 | Gateway schema and defaults | X. See also [gateway editing](gateway-default.test.mjs). |

## 10.7–10.12 Compensation, partitions and process policy

| Clause | Condition or behavior | Evidence and boundary |
| --- | --- | --- |
| 10.7.1 | Detached compensation handlers and boundary association | P `compensation-association`, `compensation-association-scope`, `compensation-direction`, `compensation-target`, `compensation-flow`, `compensation-orphan`. P `compensation-interruption` warns on an inapplicable interrupt flag. |
| 10.7.2 | Target visibility and compensation support | P `compensation-scope`, `compensation-handler`. Successful completion, broadcast order, retained state and waiting for completion require runtime state. |
| 10.7.3 | Error versus compensation handling | P checks handler structure separately from error propagation. No general rollback, snapshot or automatic compensation guarantee. |
| 10.8 | Lane ownership, independent sets and hierarchy | P `lane-scope`, C `lane-duplicate`, E independent and nested sets. [Lane transfer](lane-transfer.test.mjs) covers editing. |
| 10.8 | Common partition type and values | P `lane-partition-type`, `lane-partition-incomplete`. All-unpartitioned lanes are accepted. P `lane-partition-instance` and `lane-partition-source` warn on repeated partition values or competing definitions. |
| 10.9 | Closed processes, immediate flows and public descriptions | F `sequence-immediate`, P `public-executable`. E checks open and closed round trips. Unmodeled interactions and equivalence to a private process require observations or a refinement proof. |
| 10.10 | Auditing | E preserves extension data on process and task. Vendor audit policy execution is unspecified by BPMN. |
| 10.11 | Monitoring | E preserves monitoring extensions. No vendor-specific interpretation is assumed. |
| 10.12 | Process package XML schemas | X plus E serialization and reparse. Schema validity alone cannot establish process behavior. |
