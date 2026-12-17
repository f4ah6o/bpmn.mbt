# Offline XPath previews

The optional [expression evaluator](../bindings/expressions.mjs) can preview a BPMN condition with sample data. It runs synchronously. Supply decoded JSON from a trusted parser. Do not pass proxies or live application objects. The XML parser and model editor do not evaluate expressions when opening a diagram.

```js
import { evaluateExpressions } from '@f12o/bpmn/expressions';

const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  targetNamespace="urn:example">
  <process id="P">
    <task id="A"/><task id="B"/><task id="C"/>
    <sequenceFlow id="Approve" sourceRef="A" targetRef="B">
      <conditionExpression>sum(getDataObject("Invoice")/line/amount) &gt; $limit</conditionExpression>
    </sequenceFlow>
    <sequenceFlow id="Other" sourceRef="A" targetRef="C"/>
  </process>
</definitions>`;

const results = evaluateExpressions({ xml }, {
  getDataObject: { Invoice: { line: [{ amount: 80 }, { amount: 30 }] } },
  limit: 100
});
// The condition evaluates to true for this sample.
```

## Data and results

- A top-level key creates a variable. String, finite number and boolean variables preserve their scalar types. Objects become element nodes. Arrays represent repeated sibling elements with the same name. Null and empty arrays represent empty node sets. Nested arrays require a named wrapper.
- The context document exposes top-level fields as elements. `$limit` above is a number, while `/limit` is a node set. Use `@name` keys for attributes and `#text` for a text child. Child order follows enumerable keys. Attributes precede children in document order. The projection supports `xml:lang` and `xml:id` as attributes.
- A bare node set returns the string value of its first node in document order, or an empty string. Use `boolean(path)` to check existence and `number(path)` for a numeric result. Conditions require booleans. Division by zero follows XPath floating point rules internally. The public preview rejects nonfinite results.
- A missing variable is an error. A missing BPMN getter entry returns an empty node set. Use one table per function. For example, `getActivityProperty("Review", "owner")` reads `{ getActivityProperty: { Review: { owner: "Alice" } } }`. Without the function table the evaluator looks up the same keys directly in the supplied variables. A scoped lookup uses the outer name first. Values are supplied by the caller. The evaluator neither infers a live process context nor updates any data.

## Supported operations

The [interpreter](../bindings/xpath.mjs) implements [XPath 1.0](https://www.w3.org/TR/1999/REC-xpath-19991116/) arithmetic, boolean operations with short circuiting, comparisons, node-set union, filters, predicates, absolute and relative paths, and the core function library over this data projection. It supports all axes except the namespace axis. The projection contains no comment or processing instruction nodes. Only `xml:id` supplies ID typing. It does not load DTDs, schemas or external documents.

[BPMN 2.0.2 §10.4.3, tables 10.65–10.68](https://www.omg.org/spec/BPMN/2.0.2/PDF) defines nine additional functions. The names are `getDataObject`, `getDataInput`, `getDataOutput`, `getProcessProperty`, `getActivityProperty`, `getEventProperty`, `getProcessInstanceAttribute`, `getActivityInstanceAttribute` and `getChoreographyInstanceAttribute`. Only input and output accessors accept computed names. Use unprefixed functions or a prefix bound to the BPMN model namespace. Qualified element and attribute names use the supplied namespace bindings. Variable names match JSON keys literally. The supported name grammar covers common Unicode letters, digits and combining marks.

## Limits and evidence

The interpreter bounds an expression to 4,096 UTF-16 code units and 512 tokens, recursive expression depth to 48 and the projected tree to 4,096 nodes. A shared per-expression counter charges up to one million units for parsing input data, visiting nodes, processing strings and applying operations. The public preview has separate document and sample limits. Unknown extension functions and unsupported axes are reported as unsupported. Syntax, variable, type and budget failures are errors. No JavaScript source is compiled from expressions.

[Unit tests](xpath.test.mjs) exercise data conversion, node-set comparison, predicates, namespace handling, accessors and limits. The [browser comparison](xpath-reference.spec.mjs) runs 32 queries against equivalent XML and JSON trees. These tests cover a bounded sample. The implementation does not model arbitrary XML mixed content, XML Schema variable construction or a complete workflow execution environment.
