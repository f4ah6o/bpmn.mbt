import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../../dist/bindings/js.mjs';

const catchId = 'WaitForNotification';
const ready = { id: 'Notification', name: 'review-ready' };
const pendingName = 'review-pending';

function bindAndSave() {
  const draft = readFileSync(new URL('./message-catch.bpmn', import.meta.url), 'utf8');
  const editor = bpmn.createEditor(bpmn.parse(draft));
  try {
    assert.deepEqual(editor.messageBindingOptions(catchId), [ready], 'blank catch with declared Message');
    editor.apply({ type: 'bindMessage', id: catchId, binding: { kind: 'create', name: pendingName } });
    const pending = editor.messageRebindingOptions(catchId)?.current;
    assert.equal(pending?.name, pendingName, 'draft must link to the newly created Message');
    assert.notEqual(pending.id, ready.id);
    return { xml: editor.state().xml, pending };
  } finally {
    editor.dispose();
  }
}

function rebindAndExport({ xml, pending }) {
  const editor = bpmn.createEditor(bpmn.parse(xml));
  try {
    assert.deepEqual(editor.messageRebindingOptions(catchId), { current: pending, alternatives: [ready] },
      'reopened draft must link to the same pending Message');
    editor.apply({ type: 'rebindMessage', id: catchId, binding: { kind: 'existing', id: ready.id } });
    assert.deepEqual(editor.messageRebindingOptions(catchId), { current: ready, alternatives: [pending] },
      'rebinding must link to the existing ready Message and preserve the pending declaration');
    return bpmn.stringifyInteroperable(editor.state());
  } finally {
    editor.dispose();
  }
}

process.stdout.write(rebindAndExport(bindAndSave()));
