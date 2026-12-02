import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
 xmlns:tns="urn:clipboard" xmlns:custom="urn:authored" targetNamespace="urn:clipboard">
 <process id="P"><task id="A"><outgoing>tns:F</outgoing>
 <extensionElements><!--retain--><custom:tag data="keep"/></extensionElements></task>
 <task id="B"><incoming>F</incoming><outgoing>Outside</outgoing></task>
 <task id="Unselected" name="do not copy"/><sequenceFlow id="F" sourceRef="tns:A" targetRef="B"/>
 <sequenceFlow id="Outside" sourceRef="B" targetRef="Unselected"/></process></definitions>`;

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('clipboard copies a connected fragment and cuts and pastes in single history steps · ' + backend, () => {
    const editor = api.createEditor(api.layout({ xml }));
    try {
      const before = editor.state();
      const d = editor.drawDetailed();
      const ids = ['A', 'B', 'F'];
      const clip = editor.copySelection(ids, d.diagram_key);
      assert.deepEqual(editor.state(), before);
      assert.match(clip, /<!--retain-->/);
      assert.match(clip, /<custom:tag data="keep"\/>/);
      assert.doesNotMatch(clip, /Unselected|Outside/);
      const pasted = editor.pasteSelection(clip, d.diagram_key, 35, 50);
      const drawn = editor.draw();
      const original = d.drawing.shapes.find(shape => shape.id === 'A').bounds;
      assert.deepEqual(drawn.shapes.find(shape => shape.id === 'A_copy').bounds,
        { ...original, x: original.x + 35, y: original.y + 50 });
      const cloned = drawn.edges.find(edge => edge.id === 'F_copy');
      assert.equal(cloned.source_id, 'A_copy');
      assert.equal(cloned.target_id, 'B_copy');
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, pasted.xml);
      editor.undo();
      const checkpoint = editor.state();
      assert.throws(() => editor.cutSelection(['F', 'A'], d.diagram_key),
        e => e.diagnostic?.code === 'invalid-clipboard');
      assert.throws(() => editor.pasteSelection(clip, d.diagram_key, Infinity, 0));
      assert.deepEqual(editor.state(), checkpoint);

      assert.equal(editor.cutSelection(ids, d.diagram_key), clip);
      const cut = editor.state();
      assert(!cut.model.elements.some(element => ids.includes(element.id)));
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, cut.xml);
    } finally { editor.dispose(); }
  });
}
