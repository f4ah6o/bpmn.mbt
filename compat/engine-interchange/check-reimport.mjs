import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bpmn } from '../../dist/bindings/js.mjs';

function graph(file) {
  const { model } = bpmn.parse(readFileSync(join(process.argv[2], file), 'utf8'));
  const types = new Set(['bpmn:Process', 'bpmn:StartEvent', 'bpmn:ExclusiveGateway',
    'bpmn:UserTask', 'bpmn:EndEvent', 'bpmn:SequenceFlow']);
  return {
    elements: model.elements.filter(entry => types.has(entry.type_name))
      .map(entry => [entry.id, entry.type_name].join('|')).sort(),
    references: model.references.flatMap(ref => {
      const owner = model.elements[ref.owner];
      const endpoint = owner.type_name === 'bpmn:SequenceFlow' && ['sourceRef', 'targetRef'].includes(ref.property);
      const defaultFlow = owner.type_name === 'bpmn:ExclusiveGateway' && ref.property === 'default';
      if (!endpoint && !defaultFlow) return [];
      const target = model.elements[ref.target];
      assert(target, file + ': unresolved ' + owner.id + '.' + ref.property);
      return [[owner.id, ref.property, target.id].join('|')];
    }).sort(),
    conditions: model.elements.filter(entry => entry.property === 'conditionExpression').map(entry => {
      const owner = model.elements[entry.parent];
      assert.equal(owner?.type_name, 'bpmn:SequenceFlow', file + ': condition owner');
      return [owner.id, entry.text.trim()];
    }),
  };
}

function verify(suffix, expected) {
  const original = graph('exported' + suffix + '.bpmn');
  assert.deepEqual(original, expected, 'Native export' + suffix);
  for (const engine of ['camunda', 'flowable']) {
    assert.deepEqual(graph(engine + suffix + '.bpmn'), original, engine + suffix + ' model reimport');
    console.log(engine + suffix + ' model reimport retained flow elements, endpoints, defaults and conditions');
  }
}

function expectedGraph(elements, flows, defaults = [], conditions = []) {
  return {
    elements: [
      ...elements.map(([id, kind]) => id + '|bpmn:' + kind),
      ...flows.map(([id]) => id + '|bpmn:SequenceFlow'),
    ].sort(),
    references: [
      ...flows.flatMap(([id, source, target]) => [id + '|sourceRef|' + source, id + '|targetRef|' + target]),
      ...defaults.map(([id, flow]) => id + '|default|' + flow),
    ].sort(),
    conditions,
  };
}

verify('', expectedGraph([
  ['InterchangeProcess', 'Process'], ['Start', 'StartEvent'], ['Review', 'UserTask'], ['Done', 'EndEvent'],
], [
  ['ToReview', 'Start', 'Review'], ['ToDone', 'Review', 'Done'],
]));

verify('-approval', expectedGraph([
  ['ApprovalProcess', 'Process'], ['Submitted', 'StartEvent'], ['Decision', 'ExclusiveGateway'],
  ['Approve', 'UserTask'], ['Rework', 'UserTask'], ['Approved', 'EndEvent'], ['Returned', 'EndEvent'],
], [
  ['ToDecision', 'Submitted', 'Decision'], ['ToApprove', 'Decision', 'Approve'],
  ['ToRework', 'Decision', 'Rework'], ['ToApproved', 'Approve', 'Approved'],
  ['ToReturned', 'Rework', 'Returned'],
], [
  ['Decision', 'ToRework'],
], [
  ['ToApprove', '${approved}'],
]));
