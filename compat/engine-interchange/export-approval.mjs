import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../../dist/bindings/js.mjs';

const draft = readFileSync(new URL('./approval-xor-draft.bpmn', import.meta.url), 'utf8');
const editor = bpmn.createEditor(bpmn.parse(draft));
try {
  assert.deepEqual(editor.gatewayDefaultOptions('Decision'), {
    alternatives: [{ id: 'ToEscalate', name: 'Escalate & review' }],
  });
  editor.apply({ type: 'setGatewayDefault', id: 'Decision', flowId: 'ToEscalate' });
  assert.equal(editor.gatewayDefaultOptions('Decision').current.id, 'ToEscalate');
  const beforeCondition = editor.state();
  assert.throws(() => editor.apply({
    type: 'setProperty', id: 'ToEscalate', property: 'conditionExpression', value: '${false}',
  }), error => error.diagnostic?.code === 'conditioned-default-flow');
  const preserved = editor.state();
  assert.deepEqual(preserved, beforeCondition, 'the rejected expression leaves XML and history unchanged');
  process.stdout.write(bpmn.stringifyInteroperable(preserved));
} finally {
  editor.dispose();
}
