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
