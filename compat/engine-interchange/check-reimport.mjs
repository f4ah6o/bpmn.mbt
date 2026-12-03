import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bpmn } from '../../dist/bindings/js.mjs';

function graph(file) {
  const { model } = bpmn.parse(readFileSync(join(process.argv[2], file), 'utf8'));
  const types = new Set(['bpmn:Process', 'bpmn:StartEvent', 'bpmn:UserTask', 'bpmn:EndEvent', 'bpmn:SequenceFlow']);
  const elements = model.elements.filter(entry => types.has(entry.type_name));
  return {
    elements: elements.map(entry => [entry.id, entry.type_name].join('|')).sort(),
    flows: model.references.flatMap(ref => {
      const owner = model.elements[ref.owner];
      if (owner.type_name !== 'bpmn:SequenceFlow' || !['sourceRef', 'targetRef'].includes(ref.property)) return [];
      assert(model.elements[ref.target], 'Unresolved sequence flow in ' + file);
      return [[owner.id, ref.property, model.elements[ref.target].id].join('|')];
    }).sort(),
  };
}
const original = graph('exported.bpmn');
assert.equal(original.elements.length, 6);
assert.equal(original.flows.length, 4);
for (const engine of ['camunda', 'flowable']) {
  assert.deepEqual(graph(engine + '.bpmn'), original);
  console.log(engine + ' model reimport retained all BPMN flow elements and endpoints');
}
