import assert from 'node:assert/strict';
import { BpmnModdle } from 'bpmn-moddle';
import { Linter } from 'bpmnlint';
import NodeResolver from 'bpmnlint/lib/resolver/node-resolver';

// Compare the upstream typed graph, serialized model and correctness findings
// on both sides. Existing findings in a reference need not be zero.
async function upstream(xml) {
  const reader = new BpmnModdle();
  const { rootElement, elementsById, warnings } = await reader.fromXML(xml);
  const checker = new Linter({ config: { extends: 'bpmnlint:correctness' }, resolver: new NodeResolver() });
  return {
    warnings: warnings.map(w => w.message),
    types: Object.entries(elementsById).map(([id, node]) => [id, node.$type]).sort(),
    xml: (await reader.toXML(rootElement)).xml,
    issues: await checker.lint(rootElement),
  };
}
export async function compareIndependent(source, exported) {
  const direct = await upstream(source);
  const viaLibrary = await upstream(exported);
  assert.deepEqual(viaLibrary, direct);
  return Object.values(direct.issues).flat().length;
}
