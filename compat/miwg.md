# BPMN MIWG round-trip regression

Run `npm ci`, `npm run build:bindings`, `npx playwright install chromium` and
`npm run test:miwg` from the repository root. The runner fetches all 22 BPMN
documents from the pinned [BPMN MIWG Reference directory](https://github.com/bpmn-miwg/bpmn-miwg-test-suite/tree/4d7d9ffd33387613bf865d791c84c0c67ced03a3/Reference).
Credit to the BPMN Model Interchange Working Group contributors,
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Set
`MIWG_REFERENCE_DIR` to a local copy of that directory for offline runs.
Both paths verify each file against the SHA-256 digests in `miwg.json`.
The six ISO-8859-1 declarations are converted to UTF-8 for the string APIs.

The test checks parser errors, semantic diagnostics, schema validity, diagram
IDs, detailed semantic and geometric differences, and serialization stability.
Each model passes through a fresh bpmn-js Modeler in Chromium twice, directly
and after library serialization. The two paths must agree on Modeler warnings,
diagram counts, and detailed model differences. A third import exercises
an actual task rename in each editor and verifies the result back in the
library. Only the in-memory copy changes.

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

When no matching descriptor is available, protect foreign child elements of
BPMN `extensionElements` for the duration of a browser editing session.

```js
import { prepareModelerExchange } from '@f12o/bpmn/exchange';

const session = prepareModelerExchange(originalXml);
await modeler.importXML(session.xml);
// Edit standard BPMN elements in the external modeler.
const { xml } = await modeler.saveXML({ format: true });
const restoredXml = session.restore(xml);
```

Keep the original and the session until restoration succeeds. Only persist
the restored result. The transient XML contains random placeholders, so
sharing or saving it alone will lose the protected data. The vendor subtrees
are opaque to the external editor. Keep owner IDs stable and unique. Anonymous owners receive temporary
IDs during exchange. Restoration removes them and rejects new references to them. Deleting, renumbering or duplicating a protected owner, changing
its type, or moving or reordering placeholders can cause restoration to
throw. The exchange namespace `urn:f12o:bpmn:exchange:1` is reserved.

The session uses the browser XML DOM and Web Crypto. It preserves namespace
bindings and XML content within protected subtrees, including qualified
attributes. It does not preserve byte formatting, guard foreign attributes
directly on BPMN nodes, update references inside opaque data, or validate
the rest of a third-party edit. Validate restored XML before accepting it.
Run `npx playwright test compat/miwg-exchange.spec.mjs` to exercise this path.

The 22 pinned MIWG documents are checked for diagram diagnostics and semantic
errors. Twelve include foreign extension data (873 protected subtrees).
The suite additionally edits these twelve through the session, restores
the XML, validates its schema and checks the edited task name. The local
three-plane fixture compares extension contents and edits multiple task
types, including service, script and manual tasks.
