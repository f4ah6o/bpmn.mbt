import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const xml = readFileSync(new URL('./fixtures/group-move-routes.bpmn', import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const diagram = 'Diagram1';
const authored = [[260, 175], [280, 175], [280, 95], [350, 95], [350, 200], [380, 200]];
const label = { x: 295, y: 72, width: 60, height: 18 };
const edgeHead = '<bpmndi:BPMNEdge id="Route_di" bpmnElement="Route">';
const shapeA = xml.match(/<bpmndi:BPMNShape id="A_di".*?<\/bpmndi:BPMNShape>/)[0];
const destinations = (dx, dy) => [
  { diKey: 'A_di', x: 150 + dx, y: 140 + dy },
  { diKey: 'B_di', x: 380 + dx, y: 165 + dy },
];
const route = (editor, id = 'Route') => editor.draw(diagram).edges.find(e => e.id === id);
const coordinates = edge => edge.points.map(({ x, y }) => [x, y]);
const semantic = ({ model }) => {
  const elements = model.elements.filter(element => element.uri === 'http://www.omg.org/spec/BPMN/20100524/MODEL');
  const references = model.references.filter(ref => elements.includes(model.elements[ref.owner]));
  return { elements, references };
};
const legacyMove = (editor, moves) => editor.applyBatchOnDiagram(
  moves.map(move => ({ type: 'moveDi', diagramKey: diagram, ...move })), diagram,
);

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('selected task moves preserve all authored route points and label bounds · ' + backend, () => {
    const source = xml
      .replace(edgeHead, edgeHead.replace('>', ' sourceElement="A_di" targetElement="B_di">'))
      .replace('<di:waypoint x="280" y="95"/>', '<di:waypoint x="280" y="95" xmlns:v="urn:test" v:handle="keep"/>')
      .replace('width="60" height="18"', 'width="060" height="18.0"');
    for (const [dx, dy] of [[20, 0], [27, 16], [-29, -13], [0, -20]]) {
      for (const reverse of [false, true]) {
        const editor = api.createEditor({ xml: source });
        const legacy = api.createEditor({ xml: source });
        try {
          const before = editor.state();
          const primary = editor.draw(diagram);
          const alternate = editor.draw('Alternate');
          const moves = destinations(dx, dy);
          if (reverse) moves.reverse();
          assert.deepEqual(coordinates(route(editor)), authored);
          assert.deepEqual(route(editor).label_bounds, label);
          legacyMove(legacy, moves);
          const after = editor.moveSelection(moves, diagram);
          const drawing = editor.draw(diagram);
          assert.deepEqual(drawing.shapes, primary.shapes.map(shape => ({
            ...shape,
            bounds: ['A', 'B'].includes(shape.id)
              ? { ...shape.bounds, x: shape.bounds.x + dx, y: shape.bounds.y + dy }
              : shape.bounds,
          })));
          assert.deepEqual(coordinates(route(editor)), authored.map(([x, y]) => [x + dx, y + dy]));
          assert.deepEqual(route(editor).label_bounds, { ...label, x: label.x + dx, y: label.y + dy });
          assert.match(after.xml, /v:handle="keep"/);
          assert.match(after.xml, /width="060" height="18.0"/);
          assert.match(after.xml, /sourceElement="A_di" targetElement="B_di"/);
          for (const id of ['ToReview', 'ToEnd']) assert.deepEqual(route(editor, id), route(legacy, id));
          assert.deepEqual(editor.draw('Alternate'), alternate);
          assert.deepEqual(semantic(after), semantic(before));
          assert.equal(after.canUndo, true);
          assert.equal(after.canRedo, false);
          const undone = editor.undo();
          assert.equal(undone.xml, before.xml);
          assert.equal(undone.canUndo, false);
          assert.equal(undone.canRedo, true);
          const redone = editor.redo();
          assert.equal(redone.xml, after.xml);
          assert.equal(redone.canRedo, false);
          assert.deepEqual(editor.draw(diagram), drawing);
          const reopened = api.createEditor({ xml: after.xml });
          try {
            assert.equal(reopened.state().xml, after.xml);
            assert.deepEqual(semantic(reopened.state()), semantic(before));
            assert.deepEqual(reopened.draw(diagram), drawing);
            assert.deepEqual(reopened.draw('Alternate'), alternate);
          } finally { reopened.dispose(); }
        } finally {
          legacy.dispose();
          editor.dispose();
        }
      }
    }
  });

  test('group move retains ordinary rerouting and atomic failure handling · ' + backend, () => {
    const moves = destinations(20, 0);
    const duplicateShape = xml.replace(shapeA, shapeA + shapeA.replace('id="A_di"', 'id="A_copy"'));
    const cases = [
      ['one selected endpoint', xml, moves.slice(0, 1)],
      ['one stationary endpoint', xml, [moves[0], destinations(0, 0)[1]]],
      ['unequal deltas', xml, [moves[0], destinations(21, 0)[1]]],
      ['duplicate selection key', xml, [moves[0], ...moves]],
      ['ambiguous implicit DI', duplicateShape, moves],
      ['explicit DI pointing to an unselected shape', duplicateShape.replace(edgeHead,
        edgeHead.replace('>', ' sourceElement="A_copy">')), moves],
      ['explicit DI pointing to another plane', xml.replace(edgeHead,
        edgeHead.replace('>', ' sourceElement="A_other">')), moves],
      ['duplicate DI ID in another plane', xml.replace('id="A_other"', 'id="A_di"'), moves],
      ['multiple edge representations', xml.replace('</bpmndi:BPMNPlane>',
        '<bpmndi:BPMNEdge id="Route_copy" bpmnElement="Route"><di:waypoint x="260" y="175"/>' +
        '<di:waypoint x="380" y="200"/></bpmndi:BPMNEdge></bpmndi:BPMNPlane>'), moves],
      ['unsupported task head', xml.replace('<bpmn:userTask id="A"',
        '<bpmn:userTask xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:v="urn:test" xsi:type="v:UserTask" id="A"'), moves],
      ['incomplete waypoint', xml.replace('<di:waypoint x="280" y="95"/>', '<di:waypoint y="95"/>'), moves],
    ];
    for (const [name, source, positions] of cases) {
      const editor = api.createEditor({ xml: source });
      const legacy = api.createEditor({ xml: source });
      try {
        const before = editor.state();
        const expected = legacyMove(legacy, positions);
        const after = editor.moveSelection(positions, diagram);
        assert.equal(after.xml, expected.xml, name);
        assert.equal(editor.undo().xml, before.xml, name);
        assert.equal(editor.state().canUndo, false, name);
        const undone = editor.state();
        assert.throws(() => editor.moveSelection([...positions, { diKey: 'Missing', x: 10, y: 10 }], diagram));
        assert.deepEqual(editor.state(), undone, name);
        assert.equal(editor.redo().xml, after.xml, name);
      } finally {
        legacy.dispose();
        editor.dispose();
      }
    }
    const duplicateTask = xml.replace('<bpmn:endEvent id="End"/>',
      '<bpmn:endEvent id="End"/><bpmn:task id="A"/>');
    const ambiguous = api.createEditor({ xml: duplicateTask });
    try {
      const before = ambiguous.state();
      const duplicateId = error => error.diagnostic?.code === 'duplicate-id' &&
        error.diagnostic.element_id === 'A';
      assert.throws(() => legacyMove(ambiguous, moves), duplicateId);
      assert.deepEqual(ambiguous.state(), before);
      assert.throws(() => ambiguous.moveSelection(moves, diagram), duplicateId);
      assert.deepEqual(ambiguous.state(), before);
    } finally { ambiguous.dispose(); }
    const generic = api.createEditor({ xml });
    try {
      legacyMove(generic, moves);
      assert.deepEqual(coordinates(route(generic)), [[280, 175], [340, 175], [340, 200], [400, 200]]);
      assert.deepEqual(route(generic).label_bounds, label);
    } finally { generic.dispose(); }
  });
}
