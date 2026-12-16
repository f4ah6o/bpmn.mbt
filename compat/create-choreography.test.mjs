import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/choreo-empty.bpmn', import.meta.url), 'utf8');
const command = {
  type: 'createChoreographyActivity', parent: 'Dance', id: 'Request',
  initiator: 'Buyer', receiver: 'Seller', name: 'Order', x: 40, y: 30
};
for (const [backend, api] of Object.entries({ js: bpmn, wasm })) {
  test('two-party choreography bands and sequence flow · ' + backend, async () => {
    const editor = api.createEditor(api.parse(xml));
    assert.throws(() => editor.apply({ ...command, receiver: 'Buyer' }));
    assert.equal(editor.state().canUndo, false);
    const state = editor.applyBatch([
      command,
      { ...command, id: 'Accept', elementType: 'SubChoreography', x: 320 },
      { ...command, id: 'Call', elementType: 'CallChoreography', x: 600 },
      { type: 'connect', id: 'Next', source: 'Request', target: 'Accept' },
      { type: 'reconnect', id: 'Next', source: 'Request', target: 'Call' }
    ]);
    const output = api.stringify(state);
    const result = await validateSchema({ xml: output });
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.equal(output.match(/participantBandKind=/g)?.length, 6);
    assert.match(output, /targetRef="Call"/);
    assert.deepEqual(api.parse(output).diagnostics, []);
    assert.equal(editor.undo().canUndo, false);
    assert.equal(api.stringify(editor.redo()), output);
    const moved = editor.apply({ type: "move", id: "Request", x: 62, y: 40 });
    assert.equal(api.draw(moved).shapes.filter(s => ["Buyer", "Seller"].includes(s.id) && s.bounds.x === 62).length, 2);
    const removed = editor.apply({ type: "delete", id: "Request" });
    assert.equal(api.stringify(removed).match(/participantBandKind=/g)?.length, 4);
  });
}
