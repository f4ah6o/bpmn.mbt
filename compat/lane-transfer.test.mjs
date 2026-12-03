import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/lane-transfer.bpmn', import.meta.url), 'utf8');
const address = { diagramKey: 'Diagram', diKey: 'Task_di' };
const point = { x: 250, y: 178 };
const hasCode = code => error => error.diagnostic?.code === code;
const drawing = editor => editor.draw('Diagram');
const laneMembers = ({ model }, id) => model.references
  .filter(r => r.property === 'flowNodeRef' && model.elements[r.owner].id === id)
  .map(r => model.elements[r.target]?.id);

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('lane transfer preserves task and flow semantics, reimports DI, and undoes once · ' + name, () => {
    const editor = api.createEditor({ xml });
    try {
      const before = editor.state();
      const beforeDrawing = drawing(editor);
      assert.deepEqual(laneMembers(before, 'Lane_A'), ['Start', 'Task']);
      assert.deepEqual(laneMembers(before, 'Lane_B'), ['End']);
      assert.throws(() => editor.applyOnDiagram({ type: 'moveDi', ...address, ...point }, 'Diagram'), hasCode('outside-container'));
      assert.deepEqual(editor.state(), before);
      const after = editor.moveTaskToLane(address, 'Lane_B', point);
      const imported = api.createEditor({ xml: after.xml });
      try {
        const importedState = imported.state();
        assert.deepEqual(laneMembers(importedState, 'Lane_A'), ['Start']);
        assert.deepEqual(laneMembers(importedState, 'Lane_B'), ['End', 'Task']);
        assert.deepEqual(importedState.diagnostics, before.diagnostics);
        const semantic = ({ model }) => model.elements.filter(e => ['Process', 'Task', 'Incoming', 'Outgoing'].includes(e.id))
          .map(({ id, type_name, attributes }) => ({ id, type_name, attributes }));
        assert.deepEqual(semantic(importedState), semantic(before));
        const { model } = importedState;
        assert.equal(model.elements[model.elements.find(e => e.id === 'Task').parent].id, 'Process');
        const afterDrawing = drawing(imported);
        assert.deepEqual(afterDrawing, drawing(editor));
        assert.deepEqual(afterDrawing.shapes.find(s => s.id === 'Task').bounds, { ...point, width: 100, height: 62 });
        assert.deepEqual(afterDrawing.shapes.filter(s => s.id !== 'Task'), beforeDrawing.shapes.filter(s => s.id !== 'Task'));
        assert.deepEqual(afterDrawing.edges.map(e => [e.id, e.source_id, e.target_id]),
          [['Incoming', 'Start', 'Task'], ['Outgoing', 'Task', 'End']]);
        for (const edge of afterDrawing.edges) {
          assert.notDeepEqual(edge.points, beforeDrawing.edges.find(e => e.id === edge.id).points);
        }
      } finally { imported.dispose(); }
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      const undone = editor.state();
      for (const [lane, position, code] of [
        ['Lane_A', point, 'invalid-lane-transfer'],
        ['Lane_B', { x: 250, y: 120 }, 'outside-container'],
        ['Lane_B', { x: NaN, y: 150 }, 'invalid-geometry'],
        ['Unknown', point, 'invalid-lane-transfer'],
      ]) {
        assert.throws(() => editor.moveTaskToLane(address, lane, position), hasCode(code));
        assert.deepEqual(editor.state(), undone);
      }
      assert.equal(editor.redo().xml, after.xml);
      assert.throws(() => editor.applyOnDiagram({ type: 'moveDi', ...address, x: 250, y: 50 }, 'Diagram'), hasCode('outside-container'));
    } finally { editor.dispose(); }
  });

  test('rejects scope changes and ambiguous membership or DI atomically · ' + name, () => {
    const taskShape = '<bpmndi:BPMNShape id="SecondTask_di" bpmnElement="Task"><dc:Bounds x="250" y="50" width="100" height="62"/></bpmndi:BPMNShape>';
    const cases = [
      [xml.replace('</bpmn:lane>\n    </bpmn:laneSet>', '<bpmn:flowNodeRef>Task</bpmn:flowNodeRef></bpmn:lane>\n    </bpmn:laneSet>'), 'Lane_B'],
      [xml.replace('</bpmn:process>', '</bpmn:process><bpmn:process id="Foreign"><bpmn:laneSet><bpmn:lane id="ForeignLane"/></bpmn:laneSet></bpmn:process>'), 'ForeignLane'],
      [xml.replace('<bpmn:userTask', '<bpmn:subProcess id="Nested"><bpmn:userTask').replace('</bpmn:userTask>', '</bpmn:userTask></bpmn:subProcess>'), 'Lane_B'],
      [xml.replace('</bpmndi:BPMNPlane>', taskShape + '</bpmndi:BPMNPlane>'), 'Lane_B'],
      [xml.replace('</bpmn:definitions>', '<bpmndi:BPMNDiagram id="Alternate"><bpmndi:BPMNPlane bpmnElement="Process">' + taskShape + '</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>'), 'Lane_B'],
      [xml.replace('x="50" y="150"', 'x="50" y="140"'), 'Lane_B'],
      [xml.replace('<bpmn:sequenceFlow id="Incoming"', '<bpmn:boundaryEvent id="Boundary" attachedToRef="Task"/><bpmn:sequenceFlow id="Incoming"'), 'Lane_B'],
    ];
    for (const [source, target] of cases) {
      assert.notEqual(source, xml);
      const editor = api.createEditor({ xml: source });
      try {
        const before = editor.state();
        assert.throws(() => editor.moveTaskToLane(address, target, point), hasCode('invalid-lane-transfer'));
        assert.deepEqual(editor.state(), before);
      } finally { editor.dispose(); }
    }
  });
}
