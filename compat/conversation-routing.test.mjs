import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const notation = readFileSync(new URL('./fixtures/notation.bpmn', import.meta.url), 'utf8');
const xml = notation
  .replace('<di:waypoint x="135" y="62" />', '<di:waypoint xmlns:x="urn:fixture" x="135" y="62" x:note="source"/>\n<di:waypoint xmlns:x="urn:fixture" x="300" y="62"><x:note>middle</x:note></di:waypoint>')
  .replace('<di:waypoint x="420" y="62" />', '<di:waypoint xmlns:x="urn:fixture" x="420" y="62" x:note="target"/><bpmndi:BPMNLabel><dc:Bounds x="250" y="45" width="80" height="20"/></bpmndi:BPMNLabel>');
const link = (editor) => editor.draw('Diagram_C').edges.find((edge) => edge.id === 'Discussion');

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('conversation links reroute and preserve authored waypoint content · ' + name, async () => {
    const editor = api.createEditor({ xml });
    try {
      const original = editor.state();
      const prior = link(editor);
      assert.equal(prior.source_id, 'conversation');
      assert.equal(prior.target_id, 'participant');
      const other = editor.draw('Diagram_Ch');
      const moved = editor.apply({ type: 'move', id: 'participant', x: 440, y: 50 }, 'Diagram_C');
      assert.equal(link(editor).points.at(-1).x, 440);
      const resized = editor.apply({ type: 'resizeDi', diagramKey: 'Diagram_C', diKey: 'conversation_di', width: 130, height: 65 });
      assert.equal(link(editor).points[0].x, 160);
      const edited = editor.apply({ type: 'reconnect', id: 'Discussion', source: 'participant', target: 'callConversation' }, 'Diagram_C');
      assert.equal(link(editor).source_id, 'participant');
      assert.equal(link(editor).target_id, 'callConversation');
      assert.deepEqual(editor.draw('Diagram_Ch'), other);
      assert.deepEqual(link(editor).label_bounds, prior.label_bounds);
      for (const state of [moved, resized, edited]) {
        for (const fragment of ['x:note="source"', '<x:note>middle</x:note>', 'x:note="target"']) {
          assert(state.xml.includes(fragment));
        }
      }
      const { elementsById: e } = await new BpmnModdle().fromXML(edited.xml);
      assert.equal(e.Discussion.sourceRef.id, 'participant');
      assert.equal(e.Discussion.targetRef.id, 'callConversation');
      assert.equal(editor.undo().xml, resized.xml);
      const beforeFailure = editor.state();
      for (const [source, target] of [
        ['participant', 'participant'],
        ['conversation', 'callConversation'],
        ['task', 'conversation'],
      ]) {
        assert.throws(() => editor.apply({ type: 'reconnect', id: 'Discussion', source, target }, 'Diagram_C'),
          (error) => error.diagnostic?.code === 'invalid-connection');
        assert.deepEqual(editor.state(), beforeFailure);
      }
      assert.equal(editor.redo().xml, edited.xml);
      assert.equal(editor.undo().xml, resized.xml);
      assert.equal(editor.undo().xml, moved.xml);
      assert.equal(editor.undo().xml, original.xml);
    } finally {
      editor.dispose();
    }
  });
}

test('conversation reconnect validates every DI plane and unsupported edge edits have a diagnostic', () => {
  const otherPlane = xml.match(/<bpmndi:BPMNDiagram id="Diagram_C">[\s\S]*?<\/bpmndi:BPMNDiagram>/)[0]
    .replaceAll(/id="([^"]+)"/g, (_, id) => 'id="' + id + '_other"')
    .replace(/<bpmndi:BPMNShape id="callConversation_di_other"[\s\S]*?<\/bpmndi:BPMNShape>/, '');
  const editor = bpmn.createEditor({ xml: xml.replace('</bpmn:definitions>', otherPlane + '</bpmn:definitions>') });
  try {
    const before = editor.state();
    assert.throws(() => editor.apply({ type: 'reconnect', id: 'Discussion', source: 'callConversation', target: 'participant' }, 'Diagram_C'),
      (error) => error.diagnostic?.code === 'missing-shape');
    assert.throws(() => editor.apply({ type: 'reconnect', id: 'task', source: 'callConversation', target: 'participant' }, 'Diagram_C'),
      (error) => error.diagnostic?.code === 'unsupported-edge-edit');
    assert.deepEqual(editor.state(), before);
  } finally {
    editor.dispose();
  }
});
