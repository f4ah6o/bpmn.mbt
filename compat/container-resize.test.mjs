import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8');
const address = { diagramKey: 'D', diKey: 'A_di' };
const bounds = (editor, id) => editor.draw('D').shapes.find(shape => shape.id === id).bounds;
const route = (editor, id) => editor.draw('D').edges.find(edge => edge.id === id).points;
const hasCode = (code) => error => error.diagnostic?.code === code;

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('grows only the active subprocess, preserves stationary routes, and undoes once · ' + name, () => {
    const editor = api.createEditor({ xml });
    try {
      const before = editor.state();
      const alternate = editor.draw('Alternate');
      const routes = Object.fromEntries(['AC', 'UC', 'External'].map(id => [id, route(editor, id)]));
      const point = { x: 290, y: 240 };
      assert.throws(() => editor.apply({ type: 'moveDi', ...address, ...point }), hasCode('outside-container'));
      assert.deepEqual(editor.state(), before);
      const moved = editor.moveTaskGrowingSubprocess(address, point);
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 314, height: 226 });
      assert.deepEqual(bounds(editor, 'A'), { ...point, width: 80, height: 42 });
      assert.deepEqual(bounds(editor, 'U'), { x: 205, y: 115, width: 75, height: 35 });
      assert.deepEqual(bounds(editor, 'Lane'), { x: 0, y: 0, width: 640, height: 500 });
      assert.deepEqual(editor.draw('Alternate'), alternate);
      assert.deepEqual(route(editor, 'UC'), routes.UC);
      assert.notDeepEqual(route(editor, 'AC'), routes.AC);
      assert.equal(route(editor, 'External')[0].x, 394);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, moved.xml);
      assert.equal(editor.moveTaskGrowingSubprocess(address, point).xml, moved.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
    } finally { editor.dispose(); }
  });

  test('checks only the added area, preserving an existing boundary overlap · ' + name, () => {
    const withTimer = xml.replace('x="213" y="180" width="75"', 'x="240" y="180" width="80"')
      .replace('<bpmn:sequenceFlow id="AC"', '<bpmn:boundaryEvent id="Timer" attachedToRef="C"><bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:boundaryEvent><bpmn:sequenceFlow id="AC"')
      .replace('<bpmndi:BPMNEdge id="AC_di"', '<bpmndi:BPMNShape id="Timer_di" bpmnElement="Timer"><dc:Bounds x="302" y="183" width="36" height="36"/></bpmndi:BPMNShape><bpmndi:BPMNEdge id="AC_di"');
    const editor = api.createEditor({ xml: withTimer });
    try {
      const checkpoint = editor.state();
      const timer = bounds(editor, 'Timer');
      // Only the bottom grows; the timer overlaps the unchanged right edge.
      editor.moveTaskGrowingSubprocess(address, { x: 110, y: 250 });
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 240, height: 236 });
      assert.deepEqual(bounds(editor, 'Timer'), timer);
      assert.equal(editor.undo().xml, checkpoint.xml);
      const undone = editor.state();
      // The added right band, unlike the bottom, would cover part of the timer.
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 260, y: 120 }), hasCode('invalid-container-growth'));
      assert.deepEqual(editor.state(), undone);
    } finally { editor.dispose(); }
  });

  test('rejects left, sibling overlap, lane overflow, and invalid coordinates without losing redo · ' + name, () => {
    const editor = api.createEditor({ xml });
    try {
      editor.moveTaskGrowingSubprocess(address, { x: 125, y: 130 });
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 240, height: 190 });
      const checkpoint = editor.undo();
      for (const point of [{ x: 72, y: 127 }, { x: 530, y: 145 }, { x: 300, y: 450 }]) {
        assert.throws(() => editor.moveTaskGrowingSubprocess(address, point), hasCode('invalid-container-growth'));
        assert.deepEqual(editor.state(), checkpoint);
      }
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: Number.NaN, y: 200 }), hasCode('invalid-geometry'));
      assert.deepEqual(editor.state(), checkpoint);
      assert.throws(() => editor.moveTaskGrowingSubprocess({ diagramKey: 'D', diKey: 'Outside_di' }, { x: 300, y: 300 }), hasCode('invalid-container-growth'));
      assert.deepEqual(editor.state(), checkpoint);
    } finally { editor.dispose(); }
  });

  test('rolls back parent growth when the child move fails its own lane check · ' + name, () => {
    const childLane = xml.replace('<bpmn:flowNodeRef>S</bpmn:flowNodeRef>', '')
      .replace(/<bpmndi:BPMNShape id="Lane_di".*?<\/bpmndi:BPMNShape>/, '')
      .replace('<bpmn:task id="A"', '<bpmn:laneSet id="Inner"><bpmn:lane id="TaskLane"><bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet><bpmn:task id="A"')
      .replace('<bpmndi:BPMNShape id="A_di"', '<bpmndi:BPMNShape id="TaskLane_di" bpmnElement="TaskLane" isHorizontal="true"><dc:Bounds x="90" y="100" width="135" height="65"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="A_di"');
    const editor = api.createEditor({ xml: childLane });
    try {
      const checkpoint = editor.state();
      // The parent may grow; the addressed child still cannot leave its lane.
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 290, y: 240 }), hasCode('outside-container'));
      assert.deepEqual(editor.state(), checkpoint);
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 240, height: 190 });
    } finally { editor.dispose(); }
  });

  test('refuses growth with attached boundary events instead of redocking them implicitly · ' + name, () => {
    const boundary = '<bpmn:boundaryEvent id="Boundary" attachedToRef="A"><bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:boundaryEvent>';
    const editor = api.createEditor({ xml: xml.replace('<bpmn:sequenceFlow id="AC"', boundary + '<bpmn:sequenceFlow id="AC"') });
    try {
      const checkpoint = editor.state();
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 290, y: 240 }),
        error => hasCode('invalid-container-growth')(error) && error.message.includes('boundary event'));
      assert.deepEqual(editor.state(), checkpoint);
    } finally { editor.dispose(); }
  });

  test('does not guess between expanded representations or move a collapsed frame · ' + name, () => {
    const duplicate = xml.replace('<bpmndi:BPMNShape id="A_di"', '<bpmndi:BPMNShape id="S_2" bpmnElement="S" isExpanded="true"><dc:Bounds x="95" y="95" width="230" height="170"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="A_di"');
    const collapsed = xml.replace('id="S_di" bpmnElement="S" isExpanded="true"', 'id="S_di" bpmnElement="S" isExpanded="false"');
    for (const [source, code] of [[duplicate, 'ambiguous-container'], [collapsed, 'invalid-container-growth']]) {
      const editor = api.createEditor({ xml: source });
      try {
        const checkpoint = editor.state();
        assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 285, y: 235 }), hasCode(code));
        assert.deepEqual(editor.state(), checkpoint);
      } finally { editor.dispose(); }
    }
  });
}
