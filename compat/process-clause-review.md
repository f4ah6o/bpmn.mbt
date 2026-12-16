# Process semantics review index

[OMG BPMN 2.0.2, chapter 10](https://www.omg.org/spec/BPMN/2.0.2/PDF#page=173)
is the starting point for the §2.2.5 review. Page numbers count from the PDF cover.
Each row counts extracted lines containing standalone uppercase MUST, SHALL or
REQUIRED before the next heading listed here. Parent counts exclude children.
Line wrapping, examples, tables, implicit constraints and repeated statements
prevent using these counts as a denominator for conformance.

| Clause | First PDF page | Candidate lines |
| --- | ---: | ---: |
| 10 | 173 | 0 |
| 10.1 | 173 | 3 |
| 10.2 | 177 | 0 |
| 10.2.1 | 177 | 0 |
| 10.2.2 | 178 | 0 |
| 10.3 | 179 | 8 |
| 10.3.1 | 182 | 2 |
| 10.3.2 | 184 | 0 |
| 10.3.3 | 184 | 22 |
| 10.3.4 | 193 | 3 |
| 10.3.5 | 201 | 26 |
| 10.3.6 | 212 | 7 |
| 10.3.7 | 216 | 0 |
| 10.3.8 | 218 | 8 |
| 10.4 | 232 | 0 |
| 10.4.1 | 232 | 38 |
| 10.4.2 | 254 | 1 |
| 10.4.3 | 255 | 12 |
| 10.5 | 262 | 0 |
| 10.5.1 | 263 | 4 |
| 10.5.2 | 267 | 36 |
| 10.5.3 | 275 | 19 |
| 10.5.4 | 278 | 34 |
| 10.5.5 | 289 | 24 |
| 10.5.6 | 304 | 5 |
| 10.5.7 | 310 | 0 |
| 10.5.8 | 311 | 0 |
| 10.6 | 316 | 2 |
| 10.6.1 | 318 | 9 |
| 10.6.2 | 319 | 1 |
| 10.6.3 | 321 | 2 |
| 10.6.4 | 322 | 2 |
| 10.6.5 | 324 | 3 |
| 10.6.6 | 326 | 12 |
| 10.6.7 | 330 | 0 |
| 10.7 | 331 | 0 |
| 10.7.1 | 332 | 0 |
| 10.7.2 | 333 | 0 |
| 10.7.3 | 334 | 0 |
| 10.8 | 334 | 3 |
| 10.9 | 338 | 2 |
| 10.10 | 340 | 0 |
| 10.11 | 340 | 0 |
| 10.12 | 341 | 0 |

## Follow a rule to a test

Start with the [line-by-line reading guide](process-candidates.md) for the
288 candidate lines. Read the complete provision including any exceptions.
Use the [common](clauses-common.md), [activity](clauses-activities.md)
and [event](clauses-events.md) matrices for the rule and its scope.
[Paired evidence](paired-evidence.md) identifies the specific test numbers.
Run `node scripts/process-evidence.mjs` after building the bindings to
regenerate this index. The coverage job checks it against actual test runs.

## Review against the implementation

- §§10.1–10.3. Cross-check [foundation](foundation-rules.test.mjs) and
  [process pairs](semantic-inventory.test.mjs) for performer, call, loop,
  subprocess and I/O constraints. Review dynamic staffing and task behavior by hand.
- §10.4. Check [linked contracts](linked-model.test.mjs) and the process pairs
  for item references, XPath literals and scope. Compare runtime expressions
  and application-specific type systems separately.
- §§10.5–10.7. Check event triggers, boundaries, gateways and compensation in
  the process pairs, [DI](appearance.test.mjs) and [collaboration pairs](collaboration-inventory.test.mjs).
  Inspect dynamic reachability and compensation ordering separately.
- §§10.8–10.12. Check lane references in collaboration pairs and schema
  structure via [declarations](model-schema-coverage.test.mjs). Review instance
  attributes and auditing or monitoring extensions in the consuming application.

An unpaired statement remains open until individually classified and tested or
justified as outside the modeling class. The diagnostic inventories start from
implementation code and cannot detect every missing rule.
