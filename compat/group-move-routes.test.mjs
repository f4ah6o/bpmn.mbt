import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const xml = readFileSync(new URL('./fixtures/group-move-routes.bpmn', import.meta.url), 'utf8');
const fractionalXml = readFileSync(new URL('./fixtures/group-move-routes-fractional.bpmn', import.meta.url), 'utf8');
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

  test('a physical task head requires a canonical built-in Task subtype · ' + backend, () => {
    const uri = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
    const typedTask = (type, declarations = '', head = 'bpmn:task') =>
      xml.replace('<bpmn:userTask id="A"',
        `<${head} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ${declarations} xsi:type="${type}" id="A"`);
    const typed = typedTask('bpmn:tUserTask');
    const schema = JSON.parse(readFileSync(new URL('../upstream/schema/bpmn.json', import.meta.url)));
    const shadow = (name, prefix = 'bpmn', typePrefix = 't') => {
      const type = schema.types.find(type => type.name === name);
      return [{
        name: 'Shadow', uri, prefix, xml: { tagAlias: 'lowerCase', typePrefix },
        types: [{ ...type, superClass: type.superClass.map(parent => 'bpmn:' + parent) }],
      }];
    };
    const moves = destinations(20, 0);
    const cases = [
      ['scoped standard type', typed, true, 'bpmn:UserTask'],
      ['bare type in the default BPMN namespace', typedTask('tUserTask', `xmlns="${uri}"`), true, 'bpmn:UserTask'],
      ['existing flowElement head', typedTask('bpmn:tUserTask', '', 'bpmn:flowElement'), true, 'bpmn:UserTask'],
      ['foreign type', typedTask('v:tUserTask', 'xmlns:v="urn:vendor"'), false, 'bpmn:Task'],
      ['rebound type prefix', typedTask('bpmn:tUserTask', `xmlns:bpmn="urn:vendor" xmlns:m="${uri}"`, 'm:task'),
        false, 'bpmn:Task'],
      ['bare type outside the default BPMN namespace', typedTask('tUserTask'), false, 'bpmn:Task'],
      ['noncanonical alias', typedTask('bpmn:UserTask'), false, 'bpmn:UserTask'],
      ['unknown type', typedTask('bpmn:tMissingTask'), false, 'bpmn:Task'],
      ['invalid QName', typedTask('bpmn:tUserTask:extra'), false, 'bpmn:Task'],
      ['non-Task derivation', typedTask('bpmn:tExclusiveGateway'), false, 'bpmn:ExclusiveGateway'],
      ['same-key replacement of the physical head', typed, false, 'bpmn:UserTask', shadow('Task')],
      ['same-key replacement of the subtype', typed, false, 'bpmn:UserTask', shadow('UserTask')],
      ['qualified replacement key under another prefix', typed, false, 'bpmn:UserTask', [{
        name: 'Shadow', uri: 'urn:vendor', prefix: 'vendor',
        types: [{ name: 'bpmn:UserTask', superClass: ['bpmn:Task'] }],
      }]],
      ['shadowed physical tag', typed, false, 'bpmn:UserTask', shadow('Task', 'vendor')],
      ['shadowed physical schema type', typed, false, 'bpmn:UserTask', [{
        name: 'Shadow', uri, prefix: 'vendor', types: [{ name: 'tTask' }],
      }]],
      ['shadowed subtype tag with canonical xsi:type still indexed', typed, false, 'bpmn:UserTask',
        shadow('UserTask', 'vendor', 'vendor')],
    ];
    for (const [name, source, preserves, kind, extensions] of cases) {
      const editor = api.createEditor({ xml: source, extensions });
      const legacy = api.createEditor({ xml: source, extensions });
      try {
        assert.equal(editor.state().model.elements.find(element => element.id === 'A').type_name, kind, name);
        const before = editor.state();
        assert.equal(editor.draw(diagram).shapes.filter(shape => ['A', 'B'].includes(shape.id)).length, 2, name);
        const ordinary = legacyMove(legacy, moves);
        const after = editor.moveSelection(moves, diagram);
        if (preserves) {
          assert.deepEqual(coordinates(route(editor)), authored.map(([x, y]) => [x + 20, y]), name);
          assert.deepEqual(route(editor).label_bounds, { ...label, x: 315 }, name);
          assert.deepEqual(semantic(after), semantic(before), name);
          assert.equal(editor.undo().xml, before.xml, name);
          assert.equal(editor.redo().xml, after.xml, name);
        } else {
          assert.equal(after.xml, ordinary.xml, name);
          assert.equal(route(editor).points.length, 4, name);
          assert.deepEqual(route(editor).label_bounds, label, name);
        }
      } finally {
        legacy.dispose();
        editor.dispose();
      }
    }
  });

  test('group routes require built-in task and sequence flow declarations · ' + backend, () => {
    const schema = JSON.parse(readFileSync(new URL('../upstream/schema/bpmn.json', import.meta.url)));
    const replacement = name => {
      const type = schema.types.find(type => type.name === name);
      return [{
        name: 'Shadow', uri: schema.uri, prefix: schema.prefix, xml: schema.xml,
        types: [{
          ...type,
          properties: [...type.properties, { name: 'shadowMarker', type: 'String', isAttr: true }],
        }],
      }];
    };
    const xsiType = name => `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmn:t${name}"`;
    const typedTask = xml.replace('<bpmn:userTask id="A"', `<bpmn:userTask ${xsiType('UserTask')} id="A"`);
    const genericTask = typedTask.replace('<bpmn:userTask xmlns:xsi', '<bpmn:flowElement xmlns:xsi');
    const genericFlow = xml.replace('<bpmn:sequenceFlow id="Route"',
      `<bpmn:flowElement ${xsiType('SequenceFlow')} id="Route"`);
    const traits = [{
      name: 'RouteTraits', uri: 'urn:route-traits', prefix: 'traits', xml: schema.xml,
      types: ['FlowElement', 'UserTask', 'SequenceFlow'].map(name => ({
        name, extends: ['bpmn:' + name],
      })),
    }];
    const cases = [
      ['direct task', xml, 'UserTask'],
      ['typed direct task', typedTask, 'UserTask'],
      ['generic task', genericTask, 'UserTask'],
      ['generic task head', genericTask, 'FlowElement'],
      ['direct sequence flow', xml, 'SequenceFlow'],
      ['generic sequence flow', genericFlow, 'SequenceFlow'],
      ['generic sequence flow head', genericFlow, 'FlowElement'],
    ];
    const delta = { x: 20, y: 0 };
    const moves = destinations(delta.x, delta.y);
    for (const [name, source, replaced] of cases) {
      for (const extensions of [[], traits, replacement(replaced)]) {
        const editor = api.createEditor({ xml: source, extensions });
        const legacy = api.createEditor({ xml: source, extensions });
        const context = `${name} / ${extensions[0]?.name ?? 'built-ins'}`;
        try {
          const before = editor.state();
          for (const [id, kind] of [['A', 'UserTask'], ['Route', 'SequenceFlow']]) {
            assert.equal(before.model.elements.find(element => element.id === id).type_name, 'bpmn:' + kind, context);
          }
          const ordinary = legacyMove(legacy, moves);
          const after = editor.moveSelection(moves, diagram, delta);
          if (extensions[0]?.name === 'Shadow') {
            assert.equal(after.xml, ordinary.xml, context);
            assert.equal(route(editor).points.length, 4, context);
            assert.deepEqual(route(editor).label_bounds, label, context);
          } else {
            assert.deepEqual(coordinates(route(editor)), authored.map(([x, y]) => [x + delta.x, y]), context);
            assert.deepEqual(route(editor).label_bounds, { ...label, x: label.x + delta.x }, context);
          }
          assert.equal(editor.undo().xml, before.xml, context);
          assert.equal(editor.redo().xml, after.xml, context);
        } finally {
          legacy.dispose();
          editor.dispose();
        }
      }
    }
  });

  test('fractional group moves use the exact shared operation delta · ' + backend, () => {
    const delta = { x: 20, y: -20 };
    const moves = [
      { diKey: 'A_di', x: 250.1 + delta.x, y: 140.1 + delta.y },
      { diKey: 'B_di', x: 380.2 + delta.x, y: 165.2 + delta.y },
    ];
    const editor = api.createEditor({ xml: fractionalXml });
    const legacy = api.createEditor({ xml: fractionalXml });
    try {
      const before = editor.state();
      const original = editor.draw(diagram);
      const base = ['A', 'B'].map(id => original.shapes.find(shape => shape.id === id).bounds);
      const edge = route(editor);
      assert.deepEqual(base.map(({ x }) => x), [250.1, 380.2]);
      const ordinary = legacyMove(legacy, moves);
      const after = editor.moveSelection(moves, diagram, delta);
      const drawing = editor.draw(diagram);
      const next = ['A', 'B'].map(id => drawing.shapes.find(shape => shape.id === id).bounds);
      assert.deepEqual(next, base.map(box => ({ ...box, x: box.x + delta.x, y: box.y + delta.y })));
      assert.notEqual(next[0].x - base[0].x, next[1].x - base[1].x);
      assert.deepEqual(coordinates(route(editor)), coordinates(edge).map(([x, y]) => [x + delta.x, y + delta.y]));
      assert.deepEqual(route(editor).label_bounds, {
        ...edge.label_bounds, x: edge.label_bounds.x + delta.x, y: edge.label_bounds.y + delta.y,
      });
      for (const id of ['ToReview', 'ToEnd']) assert.deepEqual(route(editor, id), route(legacy, id));
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, after.xml);
      assert.equal(editor.state().canRedo, false);

      const mismatch = [moves[0], { ...moves[1], y: moves[1].y + 1 }];
      assert.equal(legacy.undo().xml, before.xml);
      const ordinaryMismatch = legacyMove(legacy, mismatch);
      for (const [positions, hint, expected] of [
        [moves, undefined, ordinary],
        [moves, { x: delta.x + 1, y: delta.y }, ordinary],
        [mismatch, delta, ordinaryMismatch],
      ]) {
        assert.equal(editor.undo().xml, before.xml);
        assert.equal(editor.moveSelection(positions, diagram, hint).xml, expected.xml);
      }
    } finally {
      legacy.dispose();
      editor.dispose();
    }

    // These destinations would preserve the route if an invalid hint were
    // treated as absent, since both subtractions yield exactly the same delta.
    const invalidHintEditor = api.createEditor({ xml });
    const ordinaryEditor = api.createEditor({ xml });
    try {
      const positions = destinations(20, 0);
      const expected = legacyMove(ordinaryEditor, positions);
      for (const hint of [{ x: 21, y: 0 }, { x: Infinity, y: 0 }, { x: 20, y: NaN }]) {
        assert.equal(invalidHintEditor.moveSelection(positions, diagram, hint).xml, expected.xml);
        invalidHintEditor.undo();
      }
    } finally {
      ordinaryEditor.dispose();
      invalidHintEditor.dispose();
    }
  });
}
