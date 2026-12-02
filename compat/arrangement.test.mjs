import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/arrange.bpmn', import.meta.url), 'utf8');
const keys = ['A_di', 'B_di', 'C_di'];
const rects = (editor) => new Map(editor.draw('Arrangement').shapes.map(({ id, bounds }) => [id, bounds]));
const invalid = (message) => (error) => error.diagnostic?.code === 'invalid-arrangement' && message.test(error.message);

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('aligns specified DI, reroutes a flow, preserves other diagrams and undoes once · ' + backend, () => {
    const editor = api.createEditor({ xml });
    try {
      const before = editor.state();
      const other = editor.draw('Alternate');
      const beforeRoute = editor.draw('Arrangement').edges.find(e => e.id === 'AB').points;
      const left = editor.arrangeSelection([...keys].reverse(), 'Arrangement', 'alignLeft');
      const boxes = rects(editor);
      assert.deepEqual(['A','B','C'].map(id => boxes.get(id).x), [80, 80, 80]);
      assert.equal(boxes.get('D').x, 195);
      assert.deepEqual(editor.draw('Alternate'), other);
      const routed = editor.draw('Arrangement').edges.find(e => e.id === 'AB');
      assert.equal(routed.target_id, 'B');
      assert.notDeepEqual(routed.points, beforeRoute);
      const b = boxes.get('B');
      const p = routed.points.at(-1);
      assert(p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height);
      assert(p.x === b.x || p.x === b.x + b.width || p.y === b.y || p.y === b.y + b.height);
      assert.equal(editor.arrangeSelection(keys, 'Arrangement', 'alignLeft').xml, left.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, left.xml);
      editor.undo();
      editor.arrangeSelection(keys, 'Arrangement', 'alignTop');
      assert.deepEqual(['A','B','C'].map(id => rects(editor).get(id).y), [60, 60, 60]);
    } finally { editor.dispose(); }
  });

  test('distributes unequal-sized shapes by edge gap with fixed outer shapes · ' + backend, () => {
    const editor = api.createEditor({ xml });
    try {
      const original = rects(editor);
      for (const [mode, axis, size, expected] of [
        ['distributeHorizontal', 'x', 'width', 210],
        ['distributeVertical', 'y', 'height', 180],
      ]) {
        const changed = editor.arrangeSelection(['C_di', 'A_di', 'B_di'], 'Arrangement', mode);
        const boxes = rects(editor);
        const [a, b, c] = ['A', 'B', 'C'].map(id => boxes.get(id));
        assert.deepEqual(a, original.get('A'));
        assert.deepEqual(c, original.get('C'));
        assert.equal(b[axis], expected);
        assert.equal(b[axis] - a[axis] - a[size], c[axis] - b[axis] - b[size]);
        editor.undo();
        const repeated = editor.arrangeSelection(keys, 'Arrangement', mode);
        assert.equal(changed.xml, repeated.xml);
        editor.undo();
      }
    } finally { editor.dispose(); }
  });

  test('arranges one addressed representation without translating its sibling DI · ' + backend, () => {
    const repeated = xml.replace('      <bpmndi:BPMNEdge id="AB_di"', `      <bpmndi:BPMNShape id="B_second" bpmnElement="B"><dc:Bounds x="380" y="135" width="85" height="65"/></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="AB_di"`);
    const editor = api.createEditor({ xml: repeated });
    try {
      const checkpoint = editor.state();
      assert.throws(() => editor.arrangeSelection(['B_di', 'B_second'], 'Arrangement', 'alignLeft'), invalid(/one representation/));
      assert.deepEqual(editor.state(), checkpoint);
      editor.arrangeSelection(['A_di', 'B_di'], 'Arrangement', 'alignLeft');
      const detailed = editor.drawDetailed('Arrangement');
      const bounds = (key) => detailed.drawing.shapes[detailed.shape_keys.indexOf(key)].bounds;
      assert.equal(bounds('B_di').x, 80);
      assert.deepEqual(bounds('B_second'), { x: 380, y: 135, width: 85, height: 65 });
      assert.equal(editor.undo().xml, checkpoint.xml);
    } finally { editor.dispose(); }
  });

  test('rejects mixed lanes, duplicate DI selections, too few shapes, and overcrowding without history · ' + backend, () => {
    const editor = api.createEditor({ xml });
    try {
      editor.arrangeSelection(keys, 'Arrangement', 'alignLeft');
      const checkpoint = editor.undo();
      assert.equal(checkpoint.canRedo, true);
      assert.throws(() => editor.arrangeSelection(['A_di', 'D_di'], 'Arrangement', 'alignLeft'), invalid(/same flow container and lane/));
      assert.throws(() => editor.arrangeSelection(['A_di', 'A_di'], 'Arrangement', 'alignTop'), invalid(/one representation/));
      assert.throws(() => editor.arrangeSelection(['A_di', 'B_di'], 'Arrangement', 'distributeHorizontal'), invalid(/at least three/));
      assert.throws(() => editor.arrangeSelection(['A_di', 'AB_di'], 'Arrangement', 'alignLeft'),
        e => e.diagnostic?.code === 'wrong-di-kind');
      assert.throws(() => editor.arrangeSelection(['A_di', 'Other_B'], 'Arrangement', 'alignLeft'));
      assert.deepEqual(editor.state(), checkpoint);
    } finally { editor.dispose(); }
    const overcrowded = api.createEditor({ xml: xml.replace('x="195" y="120" width="120"', 'x="195" y="120" width="250"') });
    try {
      const checkpoint = overcrowded.state();
      assert.throws(() => overcrowded.arrangeSelection(keys, 'Arrangement', 'distributeHorizontal'), invalid(/not enough space/i));
      assert.deepEqual(overcrowded.state(), checkpoint);
    } finally { overcrowded.dispose(); }
  });
}
