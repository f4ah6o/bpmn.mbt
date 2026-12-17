# BPMN MIWG round-trip regression

Run `npm ci`, `npm run build:bindings`, `npx playwright install chromium` and
`npm run test:miwg` from the repository root. The runner fetches all 22 BPMN
documents from the pinned [BPMN MIWG Reference directory](https://github.com/bpmn-miwg/bpmn-miwg-test-suite/tree/4d7d9ffd33387613bf865d791c84c0c67ced03a3/Reference).
Credit to the BPMN Model Interchange Working Group contributors,
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Set
`MIWG_REFERENCE_DIR` to a local copy of that directory for offline runs.
Both paths verify each file against the SHA-256 digests in `miwg.json`.
The six ISO-8859-1 declarations are converted to UTF-8 for the string APIs.

C.8.1 declares an executable process with 16 explicitly deferred sequence
flows. BPMN §10.9 forbids that combination. The test requires one error per
affected ID and no other errors. A separate in-memory control sets the flags
to true and must validate cleanly. Interchange always uses the original XML.

The test checks parser errors, semantic diagnostics, schema validity, diagram
IDs, detailed semantic and geometric differences, and serialization stability.
Each model passes through a fresh bpmn-js Modeler in Chromium twice, directly
and after library serialization. The two paths must agree on Modeler warnings,
diagram counts, and detailed model differences. A third import exercises
an actual task rename in each editor and verifies the result back in the
library. Only the in-memory copy changes.

For each reference the runner also imports the original and the library export
with bpmn-moddle, comparing warnings, ID-to-type maps, serialized XML and the
complete bpmnlint correctness reports. The `baselineLint` column counts existing
findings in the source. Any discrepancy fails the test. To repeat this part
offline and exercise typed Camunda and Zeebe edits, run
`MIWG_REFERENCE_DIR=/path/to/Reference node --test compat/independent.test.mjs`.
These upstream tools run locally. Their results do not represent a review by
the MIWG or the tool maintainers.

## Observed with bpmn-js 18.33.1

- 22 reference documents, 27 authored diagrams. All passed schema validation
  and the library round trip with zero reported differences.
- Modeler added five diagrams across A.3.0, B.1.0, B.2.0 and C.3.0.
  C.7.0 produced one Modeler warning and C.8.1 produced three.
  Fourteen documents had at least one difference after Modeler serialization.
  These effects also occurred on direct import. The report separates those
  differences from changes introduced by the library.
- A separate offline test, `npx playwright test compat/miwg.spec.mjs`,
  compares fractional shape bounds and waypoints on two diagrams and checks
  nested foreign extension content after bidirectional editing.

This is a regression against the reference corpus. It does not establish
OMG certification, execution equivalence, compatibility with every vendor
extension, or visual fidelity against the reference PNGs.

The fixture uses namespaced extension elements with unqualified attributes.
With an attribute in the same namespace as its containing foreign element,
plain bpmn-js 18.33.1 strips the attribute prefix during export. This also
occurs on direct import. A dedicated regression checks library preservation
of the qualified attribute and compares the two Modeler paths. Use
unqualified attributes for this interchange profile or register an
appropriate extension descriptor in the external editor.

### Browser exchange with opaque vendor data

Use the exchange API when a third-party editor has no descriptor for your
vendor data. It works with XML strings in a browser with Web Crypto. The
library itself does not load an external editor.

```js
import { prepareModelerExchange } from '@f12o/bpmn/exchange';

const session = prepareModelerExchange(originalXml);
await modeler.importXML(session.xml);
// Rename Task_A to Approval in the editor.
const { xml } = await modeler.saveXML({ format: true });
const restoredXml = session.restore(xml, {
  expectedRenames: { Task_A: 'Approval' },
});
```

Keep the original XML and session until restoration and validation succeed.
Only persist the restored result. The transient XML contains random markers
and cannot recover the protected content on its own. If restoration throws,
keep the original and review the editor's changes. The session can be reused.

- `protectedCount` counts foreign subtrees directly inside BPMN
  `extensionElements`. The session preserves their XML content and ancestor
  namespace bindings, including qualified attributes.
- `protectedAttributeCount` counts foreign namespaced attributes on standard
  BPMN, BPMNDI, DI and DC elements outside those subtrees. The session hides
  these attributes by default, including vendor colors. Namespace declarations,
  XML and XML Schema instance attributes remain available to the editor.
  `prepareModelerExchange(xml, { protectVendorAttributes: false })` exposes
  attributes to editors that must interpret them and disables this protection.
- Keep IDs unique and stable. Anonymous subtree owners receive temporary
  IDs that restoration removes. References to these IDs are rejected.
  Anonymous attribute owners are matched by expanded element name and
  sibling position under their nearest ID-bearing ancestor. Missing,
  duplicated, reordered or moved placeholders, competing attributes with
  the same expanded name and conflicting prefix bindings can cause rejection.
  The namespace `urn:f12o:bpmn:exchange:1` is reserved.

### Checking external edits

Supply `expectedRenames` to require the listed ID-to-name changes and
reject other changes within `definitions`. An empty mapping checks an
unchanged round trip. This conservative comparison includes ordered child
elements, IDs, attribute values, text and DI geometry. It ignores attribute
order, equivalent element and attribute prefixes, indentation between
elements, CDATA boundaries and completely empty BPMNLabel elements
generated on rename. Namespace declarations are compared indirectly through
expanded names and recognized prefix-qualified values. Equivalent rewrites
such as changing numeric spellings or reordering children can be rejected.

Omitting `expectedRenames` permits structural edits and checks protected
content only. An arbitrary editor may still change other BPMN data. The
session cannot infer intent, determine the meaning of vendor expressions,
update references inside opaque data, preserve byte formatting or authenticate
an external editor. Validate restored XML and review changes before saving.

Run `npx playwright test compat/miwg-exchange.spec.mjs` to exercise the
adapter against a real Modeler and synthetic XML edits. The three-plane
fixture checks extension content and edits multiple task types. The pinned
MIWG suite exercises 873 extension subtrees in 12 documents and 2,416 vendor
attributes in 14 documents. In C.7.0 the pinned Modeler drops a BPMNEdge and
its BPMNLabel. Both own vendor attributes. The test requires default
restoration to reject this loss and separately checks the subtree-only
profile. Applications should never retry automatically with weaker checks.

Set `MIWG_EVIDENCE_DIR` to a fresh directory to export the roundtrip XML
and numbered import PNGs in XML diagram order. Verify uploads these files
as the miwg-roundtrip artifact for external review. They are derived from
the CC BY 3.0 references credited above. The run neither submits files
to the working group nor establishes third-party certification.
