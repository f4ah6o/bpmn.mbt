import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bpmn } from '../../dist/bindings/js.mjs';

function graph(file) {
  const { model } = bpmn.parse(readFileSync(join(process.argv[2], file), 'utf8'));
  const types = new Set(['bpmn:Process', 'bpmn:StartEvent', 'bpmn:ExclusiveGateway',
    'bpmn:UserTask', 'bpmn:EndEvent', 'bpmn:SequenceFlow', 'bpmn:IntermediateCatchEvent']);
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
    messageCatches: model.elements.flatMap((entry, index) => {
      if (entry.type_name !== 'bpmn:MessageEventDefinition') return [];
      const owner = model.elements[entry.parent];
      assert.equal(owner?.type_name, 'bpmn:IntermediateCatchEvent', file + ': message catch owner');
      const references = model.references.filter(ref => ref.owner === index && ref.property === 'messageRef');
      assert.equal(references.length, 1, file + ': expected one messageRef on ' + owner.id);
      const [reference] = references;
      const message = model.elements[reference.target];
      assert.equal(message?.type_name, 'bpmn:Message', file + ': unresolved messageRef on ' + owner.id);
      if (file === 'exported-message.bpmn') {
        assert.equal(message.id, 'Notification', file + ': expected the predeclared Message');
        assert.equal(reference.text, message.id, file + ': editor export must normalize the local messageRef');
        const pending = model.elements.filter(entry => entry.type_name === 'bpmn:Message'
          && entry.parent === message.parent
          && entry.attributes.some(attr => attr.name === 'name' && attr.uri === '' && attr.value === 'review-pending'));
        assert.equal(pending.length, 1, file + ': expected the pending Message declaration to survive export');
      }
      // Flowable may serialize an alias message ID. Compare the name of the resolved target.
      const name = message.attributes.find(attr => attr.name === 'name' && attr.uri === '')?.value;
      return [[owner.id, name]];
    }),
    conditions: model.elements.filter(entry => entry.property === 'conditionExpression').map(entry => {
      const owner = model.elements[entry.parent];
      assert.equal(owner?.type_name, 'bpmn:SequenceFlow', file + ': condition owner');
      return [owner.id, entry.text.trim()];
    }),
  };
}

function verify(suffix, expected) {
  const original = graph('exported' + suffix + '.bpmn');
  assert.deepEqual(original, expected, 'exported' + suffix + '.bpmn');
  for (const engine of ['camunda', 'flowable']) {
    assert.deepEqual(graph(engine + suffix + '.bpmn'), original, engine + suffix + ' model reimport');
    console.log(engine + suffix + ' model reimport retained flow elements, endpoints, defaults, conditions and message links');
  }
}

function expectedGraph(elements, flows, defaults = [], conditions = [], messageCatches = []) {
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
    messageCatches,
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

verify('-authored-approval', expectedGraph([
  ['AuthoredApprovalProcess', 'Process'], ['Submitted', 'StartEvent'], ['Decision', 'ExclusiveGateway'],
  ['Approve', 'UserTask'], ['Escalate', 'UserTask'], ['Approved', 'EndEvent'], ['Returned', 'EndEvent'],
], [
  ['ToDecision', 'Submitted', 'Decision'], ['ToApprove', 'Decision', 'Approve'],
  ['ToEscalate', 'Decision', 'Escalate'], ['ToApproved', 'Approve', 'Approved'],
  ['ToReturned', 'Escalate', 'Returned'],
], [
  ['Decision', 'ToEscalate'],
], [
  ['ToApprove', '${approved}'],
]));

verify('-message', expectedGraph([
  ['NotificationProcess', 'Process'], ['Received', 'StartEvent'],
  ['WaitForNotification', 'IntermediateCatchEvent'], ['ReviewNotification', 'UserTask'], ['Done', 'EndEvent'],
], [
  ['ToWait', 'Received', 'WaitForNotification'], ['ToReview', 'WaitForNotification', 'ReviewNotification'],
  ['ToDone', 'ReviewNotification', 'Done'],
], [], [], [
  ['WaitForNotification', 'review-ready'],
]));
