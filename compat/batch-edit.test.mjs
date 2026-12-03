import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const xml = readFileSync(new URL('./fixtures/intake.bpmn', import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('batch move and delete use one history step and roll back late errors · ' + backend, () => {
    const laidOut = api.layout({ xml });
    const editor = api.createEditor({ xml: laidOut.xml.replace(/(<bpmndi:BPMNDiagram) id="[^"]+"/, '$1') });
    try {
      const initial = editor.state();
      const { diagram_key: key, drawing, shape_keys } = editor.drawDetailed();
      const moves = ['Review', 'Decision'].map(id => {
        const index = drawing.shapes.findIndex(s => s.id === id);
        const { x, y } = drawing.shapes[index].bounds;
        return { type: 'moveDi', diagramKey: key, diKey: shape_keys[index], x: x + 12, y: y - 12 };
      });
      const moved = editor.applyBatchOnDiagram(moves, key);
      assert.notEqual(moved.xml, initial.xml);
      assert.equal(editor.undo().xml, initial.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, moved.xml);
      const deleted = editor.applyBatch(['Review', 'Decision'].map(id => ({ type: 'delete', id })));
      for (const id of ['Review', 'Decision', 'ToDecision']) {
        assert(!deleted.model.elements.some(element => element.id === id));
      }
      assert.equal(editor.undo().xml, moved.xml);
      const before = editor.state();
      assert.throws(() => editor.applyBatch([{ type: 'setName', id: 'Review', name: 'Discard' },
        { type: 'delete', id: 'Absent' }]));
      assert.deepEqual(editor.state(), before);
      assert.deepEqual(editor.applyBatch([]), before);
      assert.equal(editor.redo().xml, deleted.xml);
    } finally { editor.dispose(); }
  });
}
