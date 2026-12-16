import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:c="http://www.omg.org/spec/DD/20100524/DC">
<process id="p"><documentation>A</documentation><!--keep--><documentation>B</documentation><documentation>C</documentation><task id="task"/><task id="second"/><sequenceFlow id="f" sourceRef="task" targetRef="second"/><userTask id="single"/></process>
<d:BPMNDiagram><d:BPMNPlane bpmnElement="p"><d:BPMNShape bpmnElement="single"><c:Bounds x="1" y="1" width="30" height="30"/></d:BPMNShape></d:BPMNPlane></d:BPMNDiagram></definitions>`;
const path = (tag, index = 0) => [{ tag: 'process' }, { tag, index }];
for (const [name, api] of Object.entries({ js: bpmn, wasm })) {
  test(name + ' reorder and remove anonymous siblings with history and dependency guards', () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const before = editor.state();
      const move = { type: 'moveModelElement', path: path('documentation'), index: 2 };
      const remove = { type: 'removeModelElement', path: path('documentation', 1) };
      const after = editor.applyBatch([move, remove]);
      assert.match(after.xml, />B<.*<!--keep-->.*>A</s);
      assert.doesNotMatch(after.xml, />C</);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, after.xml);
      for (const invalid of [
        { ...move, index: 2 }, { ...move, index: -1 }, { ...move, index: null },
        { ...move, index: 0.5 }, { ...remove, path: [] }, { ...remove, path: path('userTask') },
        { ...remove, path: path('task') }, { ...remove, path: [{ tag: 'process' }] },
      ]) {
        assert.throws(() => editor.apply(invalid), JSON.stringify(invalid));
        assert.deepEqual(editor.state(), after);
      }
    } finally { editor.dispose(); }
  });
}
