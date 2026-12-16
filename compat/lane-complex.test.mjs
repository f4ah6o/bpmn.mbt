import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateSchema } from "../dist/bindings/schema.mjs";
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

const nestedXml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
  targetNamespace="urn:lane-complex-nested">
  <bpmn:collaboration id="Collaboration">
    <bpmn:participant id="Pool" processRef="Process" />
  </bpmn:collaboration>
  <bpmn:process id="Process">
    <bpmn:laneSet id="Lanes">
      <bpmn:lane id="Lane_A" name="Alpha">
        <bpmn:childLaneSet id="Lane_A_children">
          <bpmn:lane id="Lane_A1" name="Alpha one" />
          <bpmn:lane id="Lane_A2" name="Alpha two" />
        </bpmn:childLaneSet>
      </bpmn:lane>
      <bpmn:lane id="Lane_B" name="Beta">
        <bpmn:childLaneSet id="Lane_B_children">
          <bpmn:lane id="Lane_B1" name="Beta one" />
        </bpmn:childLaneSet>
      </bpmn:lane>
    </bpmn:laneSet>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Collaboration">
      <bpmndi:BPMNShape id="Pool_di" isHorizontal="true" bpmnElement="Pool"><dc:Bounds x="20" y="20" width="760" height="420" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A_di" isHorizontal="true" bpmnElement="Lane_A"><dc:Bounds x="50" y="20" width="730" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A1_di" isHorizontal="true" bpmnElement="Lane_A1"><dc:Bounds x="80" y="20" width="700" height="100" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A2_di" isHorizontal="true" bpmnElement="Lane_A2"><dc:Bounds x="80" y="120" width="700" height="100" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_B_di" isHorizontal="true" bpmnElement="Lane_B"><dc:Bounds x="50" y="220" width="730" height="220" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_B1_di" isHorizontal="true" bpmnElement="Lane_B1"><dc:Bounds x="80" y="220" width="700" height="220" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const crossPoolXml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
  targetNamespace="urn:lane-complex-cross-pool">
  <bpmn:collaboration id="Collaboration">
    <bpmn:participant id="Pool_A" name="Alpha pool" processRef="Process_A" />
    <bpmn:participant id="Pool_B" name="Beta pool" processRef="Process_B" />
  </bpmn:collaboration>
  <bpmn:process id="Process_A">
    <bpmn:laneSet id="Lanes_A">
      <bpmn:lane id="Lane_A" name="Alpha lane">
        <bpmn:flowNodeRef>Start_A</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Unconnected</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>ConnectedIn</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>ConnectedOut</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_A</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_A"><bpmn:outgoing>Incoming_Flow</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Unconnected" name="Portable work" />
    <bpmn:task id="ConnectedIn" name="Incoming work"><bpmn:incoming>Incoming_Flow</bpmn:incoming></bpmn:task>
    <bpmn:task id="ConnectedOut" name="Outgoing work"><bpmn:outgoing>Outgoing_Flow</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="End_A"><bpmn:incoming>Outgoing_Flow</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Incoming_Flow" sourceRef="Start_A" targetRef="ConnectedIn" />
    <bpmn:sequenceFlow id="Outgoing_Flow" sourceRef="ConnectedOut" targetRef="End_A" />
  </bpmn:process>
  <bpmn:process id="Process_B">
    <bpmn:laneSet id="Lanes_B">
      <bpmn:lane id="Lane_B" name="Beta lane" />
    </bpmn:laneSet>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Collaboration">
      <bpmndi:BPMNShape id="Pool_A_di" isHorizontal="true" bpmnElement="Pool_A"><dc:Bounds x="20" y="20" width="700" height="260" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A_di" isHorizontal="true" bpmnElement="Lane_A"><dc:Bounds x="50" y="20" width="670" height="260" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Pool_B_di" isHorizontal="true" bpmnElement="Pool_B"><dc:Bounds x="20" y="320" width="700" height="260" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_B_di" isHorizontal="true" bpmnElement="Lane_B"><dc:Bounds x="50" y="320" width="670" height="260" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_A_di" bpmnElement="Start_A"><dc:Bounds x="90" y="80" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Unconnected_di" bpmnElement="Unconnected"><dc:Bounds x="220" y="70" width="100" height="62" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="ConnectedIn_di" bpmnElement="ConnectedIn"><dc:Bounds x="390" y="70" width="100" height="62" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="ConnectedOut_di" bpmnElement="ConnectedOut"><dc:Bounds x="220" y="170" width="100" height="62" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_A_di" bpmnElement="End_A"><dc:Bounds x="500" y="183" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Incoming_Flow_di" bpmnElement="Incoming_Flow"><di:waypoint x="126" y="98" /><di:waypoint x="390" y="101" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Outgoing_Flow_di" bpmnElement="Outgoing_Flow"><di:waypoint x="320" y="201" /><di:waypoint x="500" y="201" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const subprocessXml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
  targetNamespace="urn:lane-complex-subprocess">
  <bpmn:collaboration id="Collaboration">
    <bpmn:participant id="Pool" processRef="Process" />
  </bpmn:collaboration>
  <bpmn:process id="Process">
    <bpmn:laneSet id="Lanes">
      <bpmn:lane id="SourceLane" name="Source">
        <bpmn:flowNodeRef>Sub</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Boundary</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="TargetLane" name="Target" />
    </bpmn:laneSet>
    <bpmn:subProcess id="Sub" name="Nested work">
      <bpmn:task id="Child" name="Child work" />
    </bpmn:subProcess>
    <bpmn:boundaryEvent id="Boundary" attachedToRef="Sub"><bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:boundaryEvent>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Collaboration">
      <bpmndi:BPMNShape id="Pool_di" isHorizontal="true" bpmnElement="Pool"><dc:Bounds x="20" y="20" width="700" height="300" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="SourceLane_di" isHorizontal="true" bpmnElement="SourceLane"><dc:Bounds x="50" y="20" width="670" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="TargetLane_di" isHorizontal="true" bpmnElement="TargetLane"><dc:Bounds x="50" y="170" width="670" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_di" bpmnElement="Sub" isExpanded="true"><dc:Bounds x="180" y="40" width="180" height="100" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Child_di" bpmnElement="Child"><dc:Bounds x="220" y="70" width="100" height="62" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Boundary_di" bpmnElement="Boundary"><dc:Bounds x="260" y="122" width="36" height="36" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const hasCode = code => error => error.diagnostic?.code === code;
const drawing = editor => editor.draw('Diagram');
const laneMembers = ({ model }, id) => model.references
  .filter(r => r.property === 'flowNodeRef' && model.elements[r.owner].id === id)
  .map(r => model.elements[r.target]?.id);
const parentId = ({ model }, id) => {
  const entry = model.elements.find(e => e.id === id);
  return entry?.parent === undefined ? undefined : model.elements[entry.parent]?.id;
};
const shapeBounds = (picture, id) => picture.shapes.find(shape => shape.id === id)?.bounds;
const shifted = (bounds, dx, dy) => ({
  x: bounds.x + dx,
  y: bounds.y + dy,
  width: bounds.width,
  height: bounds.height,
});

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('nested leaf creation and cross-branch transfer update leaf and ancestor memberships · ' + name, async () => {
    const editor = api.createEditor({ xml: nestedXml });
    try {
      const created = editor.apply({
        type: 'create',
        id: 'NewTask',
        elementType: 'Task',
        parent: 'Process',
        laneId: 'Lane_A1',
        x: 180,
        y: 30,
      }, 'Diagram');

      for (const state of [created, api.parse(created.xml)]) {
        assert.deepEqual(laneMembers(state, 'Lane_A1'), ['NewTask']);
        assert.deepEqual(laneMembers(state, 'Lane_A'), ['NewTask']);
        assert.deepEqual(laneMembers(state, 'Lane_A2'), []);
        assert.deepEqual(laneMembers(state, 'Lane_B1'), []);
        assert.deepEqual(laneMembers(state, 'Lane_B'), []);
      }

      const moved = editor.moveTaskToLane(
        { diagramKey: 'Diagram', diKey: 'NewTask_di' },
        'Lane_B1',
        { x: 180, y: 240 },
      );

      assert.deepEqual((await validateSchema(moved)).errors, []);
      for (const state of [moved, api.parse(moved.xml)]) {
        assert.deepEqual(laneMembers(state, 'Lane_A1'), []);
        assert.deepEqual(laneMembers(state, 'Lane_A'), []);
        assert.deepEqual(laneMembers(state, 'Lane_A2'), []);
        assert.deepEqual(laneMembers(state, 'Lane_B1'), ['NewTask']);
        assert.deepEqual(laneMembers(state, 'Lane_B'), ['NewTask']);
        assert.equal(parentId(state, 'NewTask'), 'Process');
      }
      assert.deepEqual(shapeBounds(drawing(editor), 'NewTask'), { x: 180, y: 240, width: 120, height: 76 });
    } finally { editor.dispose(); }
  });

  test('cross-pool transfer of an unconnected task updates process parent and memberships · ' + name, async () => {
    const editor = api.createEditor({ xml: crossPoolXml });
    try {
      assert.equal(parentId(editor.state(), 'Unconnected'), 'Process_A');
      assert.deepEqual(laneMembers(editor.state(), 'Lane_A'), ['Start_A', 'Unconnected', 'ConnectedIn', 'ConnectedOut', 'End_A']);
      assert.deepEqual(laneMembers(editor.state(), 'Lane_B'), []);

      const moved = editor.moveTaskToLane(
        { diagramKey: 'Diagram', diKey: 'Unconnected_di' },
        'Lane_B',
        { x: 220, y: 350 },
      );

      assert.deepEqual((await validateSchema(moved)).errors, []);
      for (const state of [moved, api.parse(moved.xml)]) {
        assert.equal(parentId(state, 'Unconnected'), 'Process_B');
        assert.deepEqual(laneMembers(state, 'Lane_A'), ['Start_A', 'ConnectedIn', 'ConnectedOut', 'End_A']);
        assert.deepEqual(laneMembers(state, 'Lane_B'), ['Unconnected']);
      }
      assert.deepEqual(shapeBounds(drawing(editor), 'Unconnected'), { x: 220, y: 350, width: 100, height: 62 });
    } finally { editor.dispose(); }
  });

  test('cross-pool transfer of tasks with incoming or outgoing flows rejects atomically · ' + name, async () => {
    const editor = api.createEditor({ xml: crossPoolXml });
    try {
      const before = editor.state();
      for (const id of ['ConnectedIn', 'ConnectedOut']) {
        assert.throws(
          () => editor.moveTaskToLane({ diagramKey: 'Diagram', diKey: id + '_di' }, 'Lane_B', { x: 220, y: 350 }),
          hasCode('invalid-lane-transfer'),
        );
        assert.deepEqual(editor.state(), before);
        assert.equal(parentId(editor.state(), id), 'Process_A');
      }
    } finally { editor.dispose(); }
  });

  test('subprocess transfer moves child and attached boundary shapes with one undo step · ' + name, async () => {
    const editor = api.createEditor({ xml: subprocessXml });
    try {
      const before = editor.state();
      const beforeDrawing = drawing(editor);
      const subBefore = shapeBounds(beforeDrawing, 'Sub');
      const childBefore = shapeBounds(beforeDrawing, 'Child');
      const boundaryBefore = shapeBounds(beforeDrawing, 'Boundary');
      const dx = 120;
      const dy = 150;

      assert.deepEqual(laneMembers(before, 'SourceLane'), ['Sub', 'Boundary']);
      assert.deepEqual(laneMembers(before, 'TargetLane'), []);

      const moved = editor.moveTaskToLane(
        { diagramKey: 'Diagram', diKey: 'Sub_di' },
        'TargetLane',
        { x: subBefore.x + dx, y: subBefore.y + dy },
      );

      assert.deepEqual((await validateSchema(moved)).errors, []);
      for (const state of [moved, api.parse(moved.xml)]) {
        assert.deepEqual(laneMembers(state, 'SourceLane'), []);
        assert.deepEqual(laneMembers(state, 'TargetLane'), ['Sub', 'Boundary']);
        assert.equal(parentId(state, 'Sub'), 'Process');
        assert.equal(parentId(state, 'Child'), 'Sub');
        assert.equal(parentId(state, 'Boundary'), 'Process');
      }

      const afterDrawing = drawing(editor);
      assert.deepEqual(shapeBounds(afterDrawing, 'Sub'), shifted(subBefore, dx, dy));
      assert.deepEqual(shapeBounds(afterDrawing, 'Child'), shifted(childBefore, dx, dy));
      assert.deepEqual(shapeBounds(afterDrawing, 'Boundary'), shifted(boundaryBefore, dx, dy));

      assert.equal(editor.undo().xml, before.xml);
      assert.deepEqual(drawing(editor), beforeDrawing);
      assert.equal(editor.redo().xml, moved.xml);
      assert.deepEqual(drawing(editor), afterDrawing);
    } finally { editor.dispose(); }
  });
}
