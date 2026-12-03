import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../../dist/bindings/js.mjs';

const draft = readFileSync(new URL('./approval-xor-draft.bpmn', import.meta.url), 'utf8');
const editor = bpmn.createEditor(bpmn.parse(draft));
try {
  assert.deepEqual(editor.gatewayDefaultOptions('Decision'), {
    alternatives: [{ id: 'ToEscalate', name: 'Escalate & review' }],
  });
  const authored = editor.apply({ type: 'setGatewayDefault', id: 'Decision', flowId: 'ToEscalate' });
  assert.equal(editor.gatewayDefaultOptions('Decision').current.id, 'ToEscalate');
  process.stdout.write(bpmn.stringifyInteroperable(authored));
} finally {
  editor.dispose();
}
