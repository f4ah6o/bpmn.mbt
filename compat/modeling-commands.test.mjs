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
  for (const [spelling, ownerRef] of [
    ['exact QName', 's:Collaboration'],
    ['space-padded QName', ' s:Collaboration '],
    ['XML-whitespace character references', ' &#x9;s:Collaboration&#xD;&#xA; '],
  ]) {
    for (const command of [
      { type: 'create', parent: 'Process', id: 'Created', elementType: 'Task', x: 390, y: 42 },
      { type: 'append', source: 'Task', id: 'Appended', flowId: 'AddedFlow', x: 390, y: 42 },
    ]) test(command.type + ' requires a unique resolved plane owner (' + spelling + ') · ' + backend, () => {
      const xml = fixture('lane-transfer.bpmn').replace(
        'bpmnElement="Collaboration"',
        'xmlns:s="urn:lane-transfer" bpmnElement="' + ownerRef + '"',
      );
      const duplicate = '<bpmn:collaboration id="Collaboration"/>';
      const unrelated = '<bpmn:collaboration id="Unrelated"/>';
      for (const [variant, source] of [
        ['unique owner', xml.replace('</bpmn:collaboration>', '</bpmn:collaboration>' + unrelated.repeat(2))],
        ['empty duplicate first', xml.replace('<bpmn:collaboration', duplicate + '<bpmn:collaboration')],
        ['empty duplicate last', xml.replace('</bpmn:collaboration>', '</bpmn:collaboration>' + duplicate)],
      ]) {
        const editor = api.createEditor({ xml: source });
        try {
          const original = editor.state();
          const checkpoint = editor.apply({ type: 'setName', id: 'Task', name: 'First edit' });
          const future = editor.apply({ type: 'setName', id: 'Task', name: 'Second edit' });
          const before = editor.undo();
          assert.deepEqual(before, { ...checkpoint, canRedo: true });
          if (variant === 'unique owner') {
            const after = editor.applyOnDiagram(command, 'Diagram');
            const created = after.model.elements.find(e => e.id === command.id);
            assert.equal(after.model.elements[created?.parent]?.id, 'Process');
            if (command.flowId) {
              const flow = after.model.elements.find(e => e.id === command.flowId);
              const ref = property => flow?.attributes.find(a => a.name === property)?.value;
              assert.equal(ref('sourceRef'), 'Task');
              assert.equal(ref('targetRef'), command.id);
            }
            assertHistory(editor, before, after);
          } else {
            assert.throws(() => editor.applyOnDiagram(command, 'Diagram'), code('invalid-containment'), variant);
            assert.deepEqual(editor.state(), before);
            assert.deepEqual(editor.redo(), future);
            assert.equal(editor.undo().xml, before.xml);
            assert.equal(editor.undo().xml, original.xml);
            assert.equal(editor.state().canUndo, false);
          }
        } finally { editor.dispose(); }
      }
    });
  }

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

  test('auto-place treats missing lane orientation as horizontal, but respects explicit vertical · ' + backend, () => {
    const xml = fixture('auto-placement.bpmn').replace('x="260" y="100"', 'x="390" y="100"');
    const command = { type: 'appendAuto', source: 'Source', id: 'Next', flowId: 'NextFlow' };
    for (const [orientation, expected] of [
      ['', { x: 260, y: 100 }],
      [' isHorizontal="true"', { x: 260, y: 100 }],
      [' isHorizontal="false"', { x: 100, y: 216 }],
    ]) {
      const source = xml.replace('bpmnElement="SourceLane" isHorizontal="true"', 'bpmnElement="SourceLane"' + orientation);
      const editor = api.createEditor({ xml: source });
      try {
        editor.apply(command);
        const { x, y } = editor.draw().shapes.find((shape) => shape.id === 'Next').bounds;
        assert.deepEqual({ x, y }, expected);
      } finally { editor.dispose(); }
    }
  });

  test('manual and automatic append preserve ordering before trailing process properties · ' + backend, () => {
    const base = fixture('auto-placement.bpmn')
      .replace('<bpmn:process id="Placement">', '<bpmn:resource id="R" name="Example resource"/><bpmn:process id="Placement">');
    const trailers = [
      '<bpmn:resourceRole id="Role"><bpmn:resourceRef>R</bpmn:resourceRef></bpmn:resourceRole>',
      '<bpmn:correlationSubscription id="Subscription" correlationKeyRef="Key"/>',
      '<bpmn:supports>Other</bpmn:supports>',
    ];
    const common = { source: 'Source', id: 'Next', flowId: 'NextFlow' };
    for (const trailer of trailers) {
      const xml = base.replace('</bpmn:process>', trailer + '</bpmn:process>');
      const tag = '<bpmn:' + trailer.split(':')[1].split(/[ >]/)[0];
      for (const command of [{ type: 'appendAuto', ...common }, { type: 'append', ...common, x: 100, y: 220 }]) {
        const editor = api.createEditor({ xml });
        try {
          const result = editor.apply(command).xml;
          const following = result.indexOf(tag);
          assert(following >= 0);
          for (const id of ['Next', 'NextFlow']) {
            const index = result.indexOf('id="' + id + '"');
            assert(index >= 0 && index < following);
          }
        } finally { editor.dispose(); }
      }
    }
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

  test('waypoints accept event and gateway outlines and reject bounding-box corners · ' + backend, () => {
    const editor = api.createEditor(api.layout({ xml: intake }));
    try {
      const diagramKey = editor.drawDetailed().diagram_key;
      const { drawing, edge_keys } = editor.drawDetailed(diagramKey);
      for (const [node, flow, endpoint, [x, y]] of [
        ['Received', 'ToReview', 0, [0.6, 0.8]],
        ['Decision', 'ToDecision', -1, [-0.25, 0.75]],
      ]) {
        const shape = drawing.shapes.find(s => s.id === node).bounds;
        const edge = drawing.edges.findIndex(e => e.id === flow);
        const points = drawing.edges[edge].points.slice();
        const index = endpoint === 0 ? 0 : points.length - 1;
        points[index] = {
          x: shape.x + shape.width * (1 + x) / 2,
          y: shape.y + shape.height * (1 + y) / 2,
        };
        const before = editor.state();
        const command = { type: 'updateWaypoints', diagramKey, diKey: edge_keys[edge], points };
        const after = editor.apply(command);
        assertHistory(editor, before, after);
        const invalid = points.slice();
        invalid[index] = { x: shape.x + shape.width, y: shape.y };
        assert.throws(() => editor.apply({ ...command, points: invalid }), code('invalid-docking'));
        assert.deepEqual(editor.state(), after);
      }
    } finally { editor.dispose(); }
  });

  test('middle edits preserve the authored rounded ends of a discussion link · ' + backend, () => {
    const editor = api.createEditor({ xml: fixture('notation.bpmn') });
    try {
      const before = editor.state();
      const diagramKey = 'Diagram_C';
      const diKey = 'Discussion_di';
      const { drawing, edge_keys } = editor.drawDetailed(diagramKey);
      const original = drawing.edges[edge_keys.indexOf(diKey)].points;
      assert.deepEqual(original, [{ x: 135, y: 62 }, { x: 420, y: 62 }]);
      const points = [original[0], { x: 270, y: 72 }, original[1]];
      const command = { type: 'updateWaypoints', diagramKey, diKey, points };
      const after = editor.apply(command);
      assert.deepEqual(editor.drawDetailed(diagramKey).drawing.edges[edge_keys.indexOf(diKey)].points, points);
      assertHistory(editor, before, after);
      const checkpoint = editor.undo();
      for (const invalid of [[{ x: 135, y: 30 }, points[1], original[1]], [original[0], points[1], { x: 421, y: 31 }]]) {
        assert.throws(() => editor.apply({ ...command, points: invalid }), code('invalid-docking'));
        assert.deepEqual(editor.state(), checkpoint);
      }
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
      assert.throws(() => editor.apply({ ...edit, id: 'ToRevise' }), code('conditioned-default-flow'));
      assert.deepEqual(editor.state(), after);
      const withoutDefault = editor.apply({ type: 'setGatewayDefault', id: 'Decision', flowId: null });
      editor.apply({ ...edit, id: 'ToRevise' });
      const cleared = editor.apply({ ...edit, id: 'ToRevise', value: '' });
      assert.equal(cleared.xml, withoutDefault.xml);
    } finally { editor.dispose(); }
  });
}
