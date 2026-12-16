import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/choreo-empty.bpmn', import.meta.url), 'utf8')
  .replace('</bpmn:choreography>', '$&<bpmn:message id="Order"/><bpmn:message id="Reply"/>');
const task = {
  type: 'createChoreographyActivity', parent: 'Group', id: 'Task',
  initiator: 'Buyer', receiver: 'Seller', x: 80, y: 100
};
const change = {
  type: 'configureChoreographyActivity', id: 'Task', participants: ['Seller', 'Vendor']
};

for (const [backend, api] of Object.entries({ js: bpmn, wasm })) {
  test('nested request and reply, participant dependencies and rollback · ' + backend, async () => {
    const editor = api.createEditor(api.parse(xml));
    const before = editor.applyBatch([
      { type: 'createChoreographyParticipant', id: 'Vendor', parent: 'Dance' },
      { ...task, parent: 'Dance', id: 'Group', elementType: 'SubChoreography', additionalParticipants: ['Vendor'] },
      { ...task, requestMessageId: 'Order', responseMessageId: 'Reply' }
    ]);
    const original = api.stringify(before);
    for (const invalid of [
      { ...change, id: 'Group' },
      { ...change, responseMessageId: 'Buyer' },
      { ...change, participants: ['Buyer', 'Buyer'] },
      { type: 'delete', id: 'Buyer' }
    ]) {
      assert.throws(() => editor.apply(invalid));
      assert.equal(api.stringify(editor.state()), original);
    }
    const changed = editor.apply(change);
    const output = api.stringify(changed);
    assert.match(output, /sourceRef="Seller" targetRef="Vendor" messageRef="Order"/);
    assert.match(output, /sourceRef="Vendor" targetRef="Seller" messageRef="Reply"/);
    assert.equal((output.match(/isMessageVisible="true"/g) ?? []).length, 2);
    assert.equal((await validateSchema({ xml: output })).valid, true);
    assert.deepEqual(api.parse(output).diagnostics, []);
    const oneWay = api.stringify(editor.apply({ ...change, responseMessageId: '' }));
    assert.doesNotMatch(oneWay, /messageRef="Reply"/);
    assert.equal((oneWay.match(/isMessageVisible="true"/g) ?? []).length, 1);
    assert.equal((await validateSchema({ xml: oneWay })).valid, true);
    assert.equal(api.stringify(editor.undo()), output);
    const removed = api.stringify(editor.apply({ type: 'delete', id: 'Group' }));
    assert.doesNotMatch(removed, /messageFlow|participantBandKind/);
    assert.equal((await validateSchema({ xml: removed })).valid, true);
    assert.equal(api.stringify(editor.undo()), output);
  });
  test('multi-party bands follow the selected host · ' + backend, async () => {
    const editor = api.createEditor(api.parse(xml));
    const group = {
      ...task, parent: 'Dance', id: 'Group', elementType: 'SubChoreography',
      additionalParticipants: ['Vendor']
    };
    const participant = { type: 'createChoreographyParticipant', id: 'Vendor', parent: 'Dance' };
    editor.apply(participant);
    assert.throws(() => editor.apply(participant));
    assert.throws(() => editor.apply({ ...group, additionalParticipants: 'Vendor' }));
    assert.throws(() => editor.apply({ ...group, elementType: 'ChoreographyTask' }));
    const initial = editor.applyBatch([
      group, { ...group, id: 'Call', elementType: 'CallChoreography', x: 450 }
    ]);
    const before = api.stringify(initial);
    const state = editor.applyBatch([
      { ...change, id: 'Group', participants: ['Seller', 'Buyer', 'Vendor'] },
      { type: 'move', id: 'Group', x: 110, y: 120 },
      { type: 'resize', id: 'Group', width: 240, height: 180 }
    ]);
    const output = api.stringify(state);
    assert.equal((await validateSchema({ xml: output })).valid, true);
    assert.deepEqual(api.parse(output).diagnostics, []);
    const bands = api.draw(state).shapes.filter(shape => !['Group', 'Call'].includes(shape.id));
    assert.deepEqual(bands.filter(s => s.bounds.x === 110).sort((a,b) => a.bounds.y - b.bounds.y)
      .map(s => [s.id, s.bounds.y, s.bounds.width, s.bounds.height]), [
        ['Seller', 120, 240, 30], ['Buyer', 240, 240, 30], ['Vendor', 270, 240, 30]
      ]);
    assert.equal(bands.filter(s => s.bounds.x === 450 && s.bounds.width === 150).length, 3);
    assert.equal(api.stringify(editor.undo()), before);
    assert.equal(api.stringify(editor.redo()), output);
    const fewer = editor.apply({ ...change, id: 'Group' });
    assert.equal(api.draw(fewer).shapes.filter(s => s.id === 'Buyer').length, 1);
    const gone = editor.apply({ type: 'delete', id: 'Group' });
    assert.equal(api.draw(gone).shapes.length, 4);
    assert.equal((await validateSchema({ xml: api.stringify(gone) })).valid, true);
  });
}
