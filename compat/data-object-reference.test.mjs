import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:files">
  <process id="Process">
    <dataObject id="Original"/>
    <textAnnotation id="Note"><text>Unchanged</text></textAnnotation>
  </process>
</definitions>`;

for (const [target, api] of [['js', bpmn], ['wasm-gc', wasm]]) {
  test(target + ' creates, shares and rebinds data objects across a round-trip', async () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const create = { type: 'createDataObjectReference', id: 'First', parent: 'Process',
        dataObjectId: 'File', name: 'CSV & TXT', x: 100, y: 200 };
      const created = editor.applyBatch([create, { ...create, id: 'Second', x: 300 }]);
      const shapes = editor.draw().shapes;
      assert.equal(shapes.filter(s => s.kind === 'data').length, 2);
      assert.equal(shapes.some(s => s.id === 'File'), false);
      assert.ok(created.xml.indexOf('id="File"') < created.xml.indexOf('id="Note"'));
      const changed = editor.apply({ type: 'bindDataObject', id: 'Second', dataObjectId: 'Original' });
      assert.deepEqual(editor.draw().shapes, shapes);
      assert.equal(editor.undo().xml, created.xml);
      assert.equal(editor.redo().xml, changed.xml);
      const { elementsById: byId, warnings } = await new BpmnModdle().fromXML(api.stringifyInteroperable(changed));
      assert.deepEqual(warnings, []);
      assert.equal(byId.First.name, 'CSV & TXT');
      assert.equal(byId.First.dataObjectRef, byId.File);
      assert.equal(byId.Second.dataObjectRef, byId.Original);
      assert.throws(() => editor.applyBatch([
        { ...create, id: 'Third', dataObjectId: 'Temp' },
        { type: 'bindDataObject', id: 'Third', dataObjectId: 'Note' },
      ]), /DataObject/);
      assert.equal(editor.state().xml, changed.xml);
    } finally {
      editor.dispose();
    }
  });
}
