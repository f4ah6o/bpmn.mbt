import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8')
  .replace(/<bpmndi:BPMNDiagram id="Alternate">[\s\S]*?<\/bpmndi:BPMNDiagram>/, '');
const shape = 'id="S_di" bpmnElement="S"';
const child = '<bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="';
const options = {
  preset: 'none',
  rules: { 'no-overlapping-elements': 'warn', 'standard-size': 'warn' },
};
const cases = [
  ['true', 'isExpanded="true"', true],
  ['one', 'isExpanded="1"', true],
  ['padded true', 'isExpanded=" &#9;true&#10;&#13; "', true],
  ['padded one', 'isExpanded="&#13;&#10;1&#9; "', true],
  ['false', 'isExpanded="false"', false],
  ['zero', 'isExpanded="0"', false],
  ['padded false', 'isExpanded=" &#9;false&#10;&#13; "', false],
  ['padded zero', 'isExpanded="&#13;&#10;0&#9; "', false],
  ['absent', '', false],
  ['NBSP', 'isExpanded="\u00a0true\u00a0"', false],
  ['capital True', 'isExpanded="True"', false],
  ['foreign attribute', 'foreign:isExpanded="true"', false],
  ['foreign and unqualified attributes', 'foreign:isExpanded="true" isExpanded="0"', false],
];

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('uses the XML boolean value only for subprocess expansion · ' + name, () => {
    for (const [label, attributes, expanded] of cases) {
      const source = xml.replace('<bpmn:definitions ', '<bpmn:definitions xmlns:foreign="urn:foreign" ')
        .replace(`${shape} isExpanded="true"`, attributes ? `${shape} ${attributes}` : shape);
      const inside = api.parse(source);
      const outside = api.parse(source.replace(`${child}110"`, `${child}350"`));
      const drawnShape = api.draw(inside, 'D').shapes.find(item => item.id === 'S');
      assert.equal(drawnShape.expanded, expanded, label);

      for (const [doc, isOutside] of [[inside, false], [outside, true]]) {
        const issues = api.lint(doc, options);
        const boundary = issues.filter(d => d.element_id === 'A' && d.code === 'no-overlapping-elements'
          && d.message === 'Element is outside of parent boundary');
        const size = issues.filter(d => d.element_id === 'S' && d.code === 'standard-size');
        assert.equal(boundary.length, expanded && isOutside ? 1 : 0, label);
        assert.equal(size.length, expanded ? 0 : 1, label);
      }

      const saved = api.stringify(inside);
      const savedShape = saved.match(/<bpmndi:BPMNShape id="S_di"[^>]*>/)?.[0];
      assert.equal(savedShape, `<bpmndi:BPMNShape ${shape}${attributes ? ' ' + attributes : ''}>`, label);

      const editor = api.createEditor(inside);
      try {
        const grow = () => editor.moveTaskGrowingSubprocess({ diagramKey: 'D', diKey: 'A_di' }, { x: 290, y: 240 });
        const before = editor.state();
        if (expanded) {
          grow();
          assert.deepEqual(editor.draw('D').shapes.find(item => item.id === 'S').bounds,
            { x: 80, y: 80, width: 314, height: 226 }, label);
          assert.equal(editor.undo().xml, before.xml, label);
        } else {
          assert.throws(grow, error => error.diagnostic?.code === 'invalid-container-growth', label);
          assert.deepEqual(editor.state(), before, label);
        }
      } finally {
        editor.dispose();
      }
    }
  });
}
