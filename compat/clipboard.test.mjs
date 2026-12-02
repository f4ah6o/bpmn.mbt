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

function authored({ extraProcess = '', otherDiagram = '' } = {}) {
  return `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:custom="urn:custom" targetNamespace="urn:clipboard">
    <resource id="Resource" name="Example resource"/>
    <process id="P">
      <task id="A"/><task id="B"/><sequenceFlow id="F" sourceRef="A" targetRef="B"/>
      ${extraProcess}
    </process>
    <process id="Supported"/>
    <d:BPMNDiagram id="D1"><d:BPMNPlane id="Plane1" bpmnElement="P">
      <d:BPMNShape id="ShapeA" bpmnElement="A">
        <di:extension><custom:cache><dc:Bounds x="400" y="500" width="2" height="3"/></custom:cache></di:extension>
        <dc:Bounds x="0" y="0" width="120" height="76"/>
        <d:BPMNLabel><dc:Bounds x="3" y="4" width="14" height="12"/></d:BPMNLabel>
      </d:BPMNShape>
      <d:BPMNShape id="ShapeB" bpmnElement="B"><dc:Bounds x="200" y="0" width="120" height="76"/></d:BPMNShape>
      <d:BPMNEdge id="Edge" bpmnElement="F">
        <di:waypoint x="120" y="38"/><di:waypoint x="200" y="38"/>
        <d:BPMNLabel><dc:Bounds x="145" y="8" width="11" height="10"/></d:BPMNLabel>
      </d:BPMNEdge>
    </d:BPMNPlane></d:BPMNDiagram>
    ${otherDiagram}
  </definitions>`;
}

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
  test('clipboard moves only actual DI geometry and accepts small authored labels · ' + backend, () => {
    const editor = api.createEditor({ xml: authored() });
    try {
      const before = editor.state();
      const clip = editor.cutSelection(['A', 'B'], 'D1');
      const cut = editor.state();
      assert(!cut.xml.includes('id="ShapeA"'));
      const pasted = editor.pasteSelection(clip, 'D1', 10, 20);
      const match = (attrs) => new RegExp('<dc:Bounds ' + attrs + '/>');
      assert.match(pasted.xml, match('x="10" y="20" width="120" height="76"'));
      assert.match(pasted.xml, match('x="13" y="24" width="14" height="12"'));
      assert.match(pasted.xml, match('x="155" y="28" width="11" height="10"'));
      assert.match(pasted.xml, /<di:waypoint x="130" y="58"\/>/);
      assert.match(pasted.xml, /<custom:cache><dc:Bounds x="400" y="500" width="2" height="3"\/><\/custom:cache>/);
      assert.equal(editor.undo().xml, cut.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, cut.xml);
      assert.equal(editor.redo().xml, pasted.xml);
    } finally { editor.dispose(); }
  });

  test('pasted flow elements precede BPMN process artifacts and trailing properties · ' + backend, () => {
    const extraProcess = '<textAnnotation id="Annotation"><text>Keep</text></textAnnotation>' +
      '<resourceRole id="Role"><resourceRef>Resource</resourceRef></resourceRole>' +
      '<supports>Supported</supports>';
    const editor = api.createEditor({ xml: authored({ extraProcess }) });
    try {
      const clip = editor.copySelection(['A', 'B'], 'D1');
      const pasted = editor.pasteSelection(clip, 'D1', 10, 20);
      const process = pasted.xml.match(/<process id="P">[\s\S]*?<\/process>/)?.[0];
      const position = (value) => {
        const index = process.indexOf(value);
        assert(index >= 0, value + ' was not serialized');
        return index;
      };
      assert(position('id="A_copy"') < position('id="Annotation"'));
      assert(position('id="F_copy"') < position('id="Annotation"'));
      assert(position('id="Annotation"') < position('id="Role"'));
      assert(position('id="Role"') < position('<supports>Supported</supports>'));
    } finally { editor.dispose(); }
  });

  test('cut rejects dependencies represented in another diagram without changing history · ' + backend, () => {
    const externalGeometries = [
      '<d:BPMNShape id="ShapeA2" bpmnElement="A"><dc:Bounds x="50" y="50" width="120" height="76"/></d:BPMNShape>',
      '<d:BPMNEdge id="Edge2" bpmnElement="F"><di:waypoint x="120" y="38"/><di:waypoint x="200" y="38"/></d:BPMNEdge>',
    ];
    for (const representation of externalGeometries) {
      const otherDiagram = '<d:BPMNDiagram id="D2"><d:BPMNPlane id="Plane2" bpmnElement="P">' +
        representation + '</d:BPMNPlane></d:BPMNDiagram>';
      const editor = api.createEditor({ xml: authored({ otherDiagram }) });
      try {
        const before = editor.state();
        assert.match(editor.copySelection(['A'], 'D1'), /id="A"/);
        assert.throws(() => editor.cutSelection(['A'], 'D1'),
          e => e.diagnostic?.code === 'invalid-clipboard' && /another diagram/.test(e.message));
        assert.deepEqual(editor.state(), before);
      } finally { editor.dispose(); }
    }
  });

  test('cut checks paste geometry before deleting a selection or changing history · ' + backend, () => {
    const source = authored();
    const cases = [
      [source.replace('<di:waypoint x="200" y="38"/>',
        '<di:waypoint x="NaN" y="38"/><di:waypoint x="200" y="38"/>'), /waypoints must be finite/],
      [source.replace('x="3" y="4" width="14"', 'x="3" y="INF" width="14"'), /bounds require finite/],
    ];
    for (const [xml, message] of cases) {
      const editor = api.createEditor({ xml });
      try {
        const previous = editor.copySelection(['B'], 'D1');
        const beforeEdit = editor.state();
        editor.apply({ type: 'setName', id: 'B', name: 'Renamed' });
        const beforeCut = editor.undo();
        assert.equal(beforeCut.xml, beforeEdit.xml);
        assert.equal(beforeCut.canRedo, true);
        assert.throws(() => editor.cutSelection(['A', 'B'], 'D1'),
          e => e.diagnostic?.code === 'invalid-clipboard' && message.test(e.message));
        assert.deepEqual(editor.state(), beforeCut);
        const pasted = editor.pasteSelection(previous, 'D1', 0, 0);
        assert(pasted.model.elements.some(element => element.id === 'B_copy'));
      } finally { editor.dispose(); }
    }
  });

}
