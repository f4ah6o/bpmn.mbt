# Opt-in vendor declaration checks

Pass `vendors: true` to `validateModel` from `@f12o/bpmn/schema` to
check recognized declarations in the root document and schema-valid BPMN
imports. This uses the parsed model. Listener classes, scripts, expressions
and services are never run by this check.

```js
const result = await validateModel(api, { xml }, {
  vendors: {
    warnUnknown: true,
    namespaces: {
      'urn:example:approvals': {
        attributes: { version: 'positiveInteger' },
        elements: {
          approval: {
            owners: ['userTask'],
            parents: ['extensionElements'],
            required: ['id'],
            oneOf: ['role', 'group'],
            attributes: { decision: ['approve', 'reject'] },
          },
          attempts: { parents: ['approval'], text: 'nonNegativeInteger' },
        },
      },
    },
  },
});
```

Rules match namespace URIs and local names. Namespace-level `attributes`
match qualified attributes. Element rules check unqualified attributes,
text, direct parents and the owning BPMN element. A custom rule replaces
the corresponding built-in rule for that local name. Values can be string
enumerations or `string`, `nonempty`, `boolean`, `integer`,
`nonNegativeInteger` or `positiveInteger`. Required values must be nonblank.

Unknown declarations produce `vendor-unknown` warnings only when requested.
An unknown element's subtree is opaque to avoid interpreting embedded
examples or application metadata. Known violations produce errors with the
vendor namespace, document location and owner ID where present.

The built-ins cover selected fields from
[Camunda 7](https://docs.camunda.org/manual/7.24/reference/bpmn20/custom-extensions/extension-elements/),
[Zeebe service tasks](https://docs.camunda.io/docs/components/modeler/bpmn/service-tasks/),
[Zeebe execution listeners](https://docs.camunda.io/docs/components/concepts/execution-listeners/),
[Flowable](https://www.flowable.com/open-source/docs/bpmn/ch07b-BPMN-Constructs/)
and [Activiti](https://www.activiti.org/userguide/). These checks cannot
establish deployment compatibility or verify runtime expression values.

### Structural dependencies and symbols

For proprietary dialects, the following fragment belongs inside a
namespace's `elements` object. Rules apply to direct children of the same
namespace. A composite key uses the exact values of all listed attributes.
Declare key attributes as required on the child to disallow missing keys.

```js
{
  rules: { children: { rule: { min: 1, max: 3, uniqueBy: ['id'] } } },
  rule: {
    required: ['id'],
    defines: { id: 'rules' },
    attributes: { mode: ['local', 'remote'], endpoint: 'nonempty' },
    when: [{ attribute: 'mode', equals: 'remote', required: ['endpoint'] }],
  },
  use: { required: ['ref'], references: { ref: 'rules' } },
}
```

Symbols use trimmed nonblank attribute values. Each symbol table is local
to one namespace URI and one document, and supports forward references.
Unknown payloads remain opaque. Missing targets, duplicate declarations
and children outside the specified count range are errors.

Built-in checks use these rules for Camunda connector IDs and
[Zeebe resource binding](https://docs.camunda.io/docs/components/best-practices/modeling/choosing-the-resource-binding-type/).
A version tag must accompany a `versionTag` binding. Resource availability
and the version selected by a running engine remain external to the model.
