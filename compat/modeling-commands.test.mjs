import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const intake = fixture('intake.bpmn');
const code = (expected) => (error) => error.diagnostic?.code === expected;

function assertHistory(editor, before, after) {
  assert.equal(editor.undo().xml, before.xml);
  assert.equal(editor.redo().xml, after.xml);
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('append creates the task and flow inside the source lane in one edit · ' + backend, async () => {
    const xml = intake.replace('<bpmn:startEvent', '<bpmn:laneSet id="Lanes"><bpmn:lane id="Lane"><bpmn:flowNodeRef>Review</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet><bpmn:startEvent');
    const editor = api.createEditor(api.layout({ xml }));
    try {
      const before = editor.state();
      const lane = editor.draw().shapes.find((s) => s.id === 'Lane').bounds;
      const command = { type: 'append', source: 'Review', id: 'AfterReview', flowId: 'Link', x: lane.x + 48, y: lane.y + 22, name: 'Follow up' };
      const after = editor.apply(command);
      const { elementsById: e } = await new BpmnModdle().fromXML(after.xml);
      assert.equal(e.AfterReview.$parent, e.Review.$parent);
      assert.equal(e.Link.sourceRef, e.Review);
      assert.equal(e.Link.targetRef, e.AfterReview);
      assert.deepEqual(e.Lane.flowNodeRef, [e.Review, e.AfterReview]);
      assert(editor.draw().edges.some((edge) => edge.id === 'Link'));
      assertHistory(editor, before, after);
      const checkpoint = editor.undo();
      assert.throws(() => editor.apply({ ...command, flowId: 'ToReview' }), code('invalid-id'));
      assert.throws(() => editor.apply({ ...command, x: lane.x + lane.width }), code('outside-container'));
      assert.deepEqual(editor.state(), checkpoint);
      assert.equal(editor.redo().xml, after.xml);
    } finally { editor.dispose(); }
  });

  test('auto-place appends into free space in the source lane, deterministically · ' + backend, async () => {
    const xml = fixture('auto-placement.bpmn');
    const command = { type: 'appendAuto', source: 'Source', id: 'First', flowId: 'FirstFlow' };
    const editor = api.createEditor({ xml });
    try {
      const before = editor.state();
      const first = editor.applyOnDiagram(command, 'PlacementDiagram');
      const second = editor.apply({ ...command, id: 'Second', flowId: 'SecondFlow' });
      const { elementsById: e } = await new BpmnModdle().fromXML(second.xml);
      assert.deepEqual(e.SourceLane.flowNodeRef, [e.Source, e.Occupied, e.First, e.Second]);
      assert.equal(e.FirstFlow.sourceRef, e.Source);
      assert.equal(e.SecondFlow.targetRef, e.Second);
      const shapes = new Map(editor.draw().shapes.map(({ id, bounds }) => [id, bounds]));
      const lane = shapes.get('SourceLane');
      assert.notDeepEqual(shapes.get('First'), shapes.get('Second'));
      for (const id of ['First', 'Second']) {
        const a = shapes.get(id);
        assert(a && a.x >= lane.x && a.y >= lane.y &&
          a.x + a.width <= lane.x + lane.width && a.y + a.height <= lane.y + lane.height);
        for (const other of ['Source', 'Occupied', id === 'First' ? 'Second' : 'First']) {
          const b = shapes.get(other);
          assert(a.x + a.width <= b.x || b.x + b.width <= a.x ||
            a.y + a.height <= b.y || b.y + b.height <= a.y, id + ' overlaps ' + other);
        }
      }
      assert.equal(editor.undo().xml, first.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.apply(command).xml, first.xml);
      assert.equal(editor.apply({ ...command, id: 'Second', flowId: 'SecondFlow' }).xml, second.xml);
    } finally { editor.dispose(); }
  });

  test('auto-place fails atomically if a lane is full or source DI is ambiguous · ' + backend, () => {
    const xml = fixture('auto-placement.bpmn');
    const command = { type: 'appendAuto', source: 'Source', id: 'Next', flowId: 'NextFlow' };
    const cases = [
      [xml.replace('x="0" y="0" width="540" height="330"', 'x="72" y="100" width="148" height="76"'),
        'no-auto-placement'],
      [xml.replace('    </bpmndi:BPMNPlane>',
        '      <bpmndi:BPMNShape id="DuplicateSourceShape" bpmnElement="Source"><dc:Bounds x="120" y="110" width="120" height="76"/></bpmndi:BPMNShape>\n    </bpmndi:BPMNPlane>'),
        'ambiguous-auto-placement'],
    ];
    for (const [input, diagnostic] of cases) {
      const editor = api.createEditor({ xml: input });
      try {
        const before = editor.state();
        assert.throws(() => editor.apply(command), code(diagnostic));
        assert.deepEqual(editor.state(), before);
      } finally { editor.dispose(); }
    }
  });

  test('compatible task replacement keeps semantic ID, extension and DI · ' + backend, async () => {
    const original = api.layout({ xml: intake.replace('<bpmn:incoming>ToReview</bpmn:incoming>', '<bpmn:extensionElements><vendor:tag xmlns:vendor="urn:fixture" keep="yes"/></bpmn:extensionElements><bpmn:incoming>ToReview</bpmn:incoming>') });
    const editor = api.createEditor(original);
    try {
      const before = editor.state();
      const after = editor.apply({ type: 'replaceTask', id: 'Review', elementType: 'ServiceTask' });
      assert.match(after.xml, /<vendor:tag xmlns:vendor="urn:fixture" keep="yes"\/>/);
      assert.deepEqual(api.diffDetailed(before, after).geometry, []);
      const { elementsById: e } = await new BpmnModdle().fromXML(after.xml);
      assert.equal(e.Review.$type, 'bpmn:ServiceTask');
      assert.deepEqual(e.Review.incoming, [e.ToReview]);
      assert.deepEqual(e.Review.outgoing, [e.ToDecision]);
      assert.equal(e.ToDecision.sourceRef, e.Review);
      assertHistory(editor, before, after);
      assert.throws(() => editor.apply({ type: 'replaceTask', id: 'Review', elementType: 'SubProcess' }), code('unsupported-task-replacement'));
      assert.deepEqual(editor.state(), after);
    } finally { editor.dispose(); }
    const decorated = api.createEditor({ xml: intake.replace('<bpmn:userTask id="Review"', '<bpmn:userTask xmlns:c="http://camunda.org/schema/1.0/bpmn" c:assignee="reviewer" id="Review"') });
    try {
      const before = decorated.state();
      assert.throws(() => decorated.apply({ type: 'replaceTask', id: 'Review', elementType: 'ManualTask' }), code('incompatible-task-data'));
      assert.deepEqual(decorated.state(), before);
    } finally { decorated.dispose(); }
  });

  test('waypoint editing addresses one DI edge and requires docked finite endpoints · ' + backend, () => {
    const editor = api.createEditor({ xml: fixture('data-associations.bpmn') });
    try {
      const before = editor.state();
      const drawing = editor.drawDetailed('Diagram1');
      const edge = drawing.drawing.edges[drawing.edge_keys.indexOf('Keep1')];
      const points = [edge.points[0], { x: 290, y: 192 }, edge.points.at(-1)];
      const command = { type: 'updateWaypoints', diagramKey: 'Diagram1', diKey: 'Keep1', points };
      const after = editor.apply(command);
      assert.equal(api.diffDetailed(before, after).geometry.length, 1);
      assert.deepEqual(editor.draw('Diagram1').edges.find((edge) => edge.id === 'Keep').points, points);
      assertHistory(editor, before, after);
      const checkpoint = editor.undo();
      assert.throws(() => editor.apply({ ...command, points: [{ x: 0, y: 0 }, points.at(-1)] }), code('invalid-docking'));
      assert.throws(() => editor.apply({ ...command, points: [points[0], { x: Infinity, y: 0 }, points.at(-1)] }), code('invalid-waypoints'));
      assert.deepEqual(editor.state(), checkpoint);
      assert.equal(editor.redo().xml, after.xml);
    } finally { editor.dispose(); }
  });

  test('condition expression edits preserve its type, language, comments and history · ' + backend, async () => {
    const xml = intake.replace('<bpmn:conditionExpression>approved</bpmn:conditionExpression>',
      '<bpmn:conditionExpression xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmn:tFormalExpression" language="urn:example"><![CDATA[approved]]><!--retained--></bpmn:conditionExpression>');
    const editor = api.createEditor({ xml });
    try {
      const before = editor.state();
      assert.equal(editor.properties('ToApprove').find((p) => p.key === 'conditionExpression').value, 'approved');
      const edit = { type: 'setProperty', id: 'ToApprove', property: 'conditionExpression', value: 'score > 2\n&& approved' };
      const after = editor.apply(edit);
      const { elementsById: e } = await new BpmnModdle().fromXML(after.xml);
      assert.equal(e.ToApprove.conditionExpression.$type, 'bpmn:FormalExpression');
      assert.equal(e.ToApprove.conditionExpression.language, 'urn:example');
      assert.equal(e.ToApprove.conditionExpression.body, edit.value);
      assert.match(after.xml, /<!--retained-->/);
      assertHistory(editor, before, after);
      assert.throws(() => editor.apply({ ...edit, value: '' }), code('decorated-condition'));
      assert.deepEqual(editor.state(), after);
      editor.apply({ ...edit, id: 'ToRevise' });
      const cleared = editor.apply({ ...edit, id: 'ToRevise', value: '' });
      assert.equal(cleared.xml, after.xml);
    } finally { editor.dispose(); }
  });
}
