import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const xml = readFileSync(new URL('./fixtures/data-associations.bpmn', import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const qnames = xml.replace('<sourceRef>First</sourceRef>', '<sourceRef xmlns:child="urn:association-fixture">child:First</sourceRef>')
  .replace('<sourceRef>Second</sourceRef>', '<sourceRef>local:Second</sourceRef>')
  .replace('<targetRef>Second</targetRef>', '<targetRef xmlns:child="urn:association-fixture">child:Second</targetRef>');

function endpoints(api, doc, diagram, id) {
  const drawing = api.draw(doc, diagram);
  const edge = drawing.edges.find((edge) => edge.id === id);
  return [edge.source_id, edge.target_id];
}

function edges(state, id) {
  return state.model.elements.filter((e) => e.type_name === 'bpmndi:BPMNEdge' && e.id?.startsWith(id));
}
function ref(edge, name) {
  return edge.attributes.find((a) => a.name === name)?.value;
}
function model(state, id) {
  return state.model.elements.find((entry) => entry.id === id);
}
function refs(state, id) {
  const { elements, references } = state.model;
  return references.filter((r) => elements[r.owner].id === id)
    .map((r) => [r.property, elements[r.target]?.id]);
}
function docked(point, bounds) {
  const { x, y, width, height } = bounds;
  return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height &&
    [point.x - x, x + width - point.x, point.y - y, y + height - point.y].some((offset) => offset < 1e-7);
}
function assertDocking(api, state, diagram, id) {
  const { shapes, edges } = api.draw(state, diagram);
  const edge = edges.find((e) => e.id === id);
  assert(docked(edge.points[0], shapes.find((s) => s.id === edge.source_id).bounds));
  assert(docked(edge.points.at(-1), shapes.find((s) => s.id === edge.target_id).bounds));
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`visual data associations move and resize on just the edited plane · ${backend}`, () => {
    const editor = api.createEditor({ xml: qnames });
    try {
      const before = editor.state();
      assert.deepEqual(endpoints(api, before, 'Diagram1', 'Read'), ['First', 'Work']);
      assert.deepEqual(endpoints(api, before, 'Diagram1', 'Write'), ['Work', 'Second']);
      const diagram2 = api.draw(before, 'Diagram2');
      const moved = editor.apply({ type: 'move', id: 'Work', x: 200, y: 120 }, 'Diagram1');
      const resized = editor.apply({ type: 'resize', id: 'Work', width: 122, height: 70 }, 'Diagram1');
      for (const state of [moved, resized]) {
        assert.deepEqual(api.draw(state, 'Diagram2'), diagram2);
        for (const id of ['Read', 'Write']) assertDocking(api, state, 'Diagram1', id);
        assert.deepEqual(edges(state, 'Read').map((edge) => ref(edge, 'targetElement')), ['Work1', 'Work2']);
      }
      assert.equal(editor.undo().xml, moved.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, moved.xml);
      assert.equal(editor.redo().xml, resized.xml);
    } finally {
      editor.dispose();
    }
  });

  test(`legacy reconnect edits input occurrence zero and preserves the remaining sources and subtree scope · ${backend}`, () => {
    const editor = api.createEditor({ xml: qnames });
    try {
      const original = editor.state();
      const inputData = editor.apply({ type: 'reconnect', id: 'Read', source: 'Third', target: 'Work' }, 'Diagram1');
      assert.deepEqual(refs(inputData, 'Read'), [['sourceRef', 'Third'], ['sourceRef', 'Second'], ['targetRef', 'WorkInput']]);
      assert.deepEqual(edges(inputData, 'Read').map((e) => ref(e, 'sourceElement')), ['Third1', 'Third2']);
      const inputOwner = editor.apply({ type: 'reconnect', id: 'Read', source: 'Third', target: 'Other' }, 'Diagram1');
      assert.equal(inputOwner.model.elements[model(inputOwner, 'Read').parent].id, 'Other');
      assert.deepEqual(refs(inputOwner, 'Read'), [['sourceRef', 'Third'], ['sourceRef', 'Second'], ['targetRef', 'OtherInput']]);
      assert.deepEqual(edges(inputOwner, 'Read').map((e) => ref(e, 'targetElement')), ['Other1', 'Other2']);
      assert.equal(inputOwner.model.elements.find(e => e.tag.endsWith('tag'))?.uri, 'urn:old-owner');
      assert.match(inputOwner.xml, /<sourceRef>local:Second<\/sourceRef>/);
      for (const text of ['original transformation', 'from expression', 'to expression', '<custom:tag data="keep"/>', '<x:edgeNote xmlns:x="urn:di-example" flag="keep"/>', '<d:BPMNLabel><dc:Bounds x="90" y="112" width="60" height="15"/></d:BPMNLabel>']) {
        assert(inputOwner.xml.includes(text));
      }
      const outputOwner = editor.apply({ type: 'reconnect', id: 'Write', source: 'Catch', target: 'Third' }, 'Diagram2');
      assert.equal(outputOwner.model.elements[model(outputOwner, 'Write').parent].id, 'Catch');
      assert.deepEqual(refs(outputOwner, 'Write'), [['sourceRef', 'CatchOutput'], ['targetRef', 'Third']]);
      assert.deepEqual(edges(outputOwner, 'Write').map((e) => [ref(e, 'sourceElement'), ref(e, 'targetElement')]), [['Catch1', 'Third1'], ['Catch2', 'Third2']]);
      for (const diagram of ['Diagram1', 'Diagram2']) {
        for (const id of ['Read', 'Write']) assertDocking(api, outputOwner, diagram, id);
        assert.deepEqual(api.draw(outputOwner, diagram).edges.find(e => e.id === 'Keep'), api.draw(original, diagram).edges.find(e => e.id === 'Keep'));
      }
      assert.equal(editor.undo().xml, inputOwner.xml);
      assert.equal(editor.undo().xml, inputData.xml);
      assert.equal(editor.undo().xml, original.xml);
      assert.equal(editor.redo().xml, inputData.xml);
      assert.equal(editor.redo().xml, inputOwner.xml);
      assert.equal(editor.redo().xml, outputOwner.xml);
    } finally {
      editor.dispose();
    }
  });
}

test('moves edges docked to the edited representation and respects explicit references and plane order', () => {
  const repeated = xml.replace('<d:BPMNShape id="Second1"', '<d:BPMNShape id="RepeatFirst" bpmnElement="First"><dc:Bounds x="40" y="250" width="36" height="50"/></d:BPMNShape><d:BPMNShape id="Second1"')
    .replace('<d:BPMNEdge id="Write1"', `<d:BPMNEdge id="NearestRead" bpmnElement="Read"><di:waypoint x="76" y="275"/><di:waypoint x="180" y="130"/></d:BPMNEdge>
      <d:BPMNEdge id="TiedRead" bpmnElement="Read"><di:waypoint x="76" y="200"/><di:waypoint x="180" y="130"/></d:BPMNEdge>
      <d:BPMNEdge id="ExplicitRead" bpmnElement="Read" xmlns:q="urn:association-fixture" sourceElement="q:First1"><di:waypoint x="76" y="275"/><di:waypoint x="180" y="130"/></d:BPMNEdge>
      <d:BPMNEdge id="Write1"`);
  const editor = bpmn.createEditor({ xml: repeated });
  const routes = (state) => bpmn.draw(state, 'Diagram1').edges.filter(e => e.id === 'Read').map(e => e.points);
  try {
    const before = routes(editor.state());
    const moved = editor.apply({ type: 'move', id: 'First', x: 70, y: 110 }, 'Diagram1');
    const after = routes(moved);
    const movedShape = bpmn.draw(moved, 'Diagram1').shapes.find(s => s.id === 'First');
    assert.equal(after.length, 4);
    assert.deepEqual(after[1], before[1]);
    for (const i of [0, 2, 3]) {
      assert.notDeepEqual(after[i], before[i]);
      assert(docked(after[i][0], movedShape.bounds));
    }
    assert.equal(ref(model(moved, 'ExplicitRead'), 'sourceElement'), 'q:First1');
  } finally {
    editor.dispose();
  }
});

test('rejects missing or ambiguous ports, invalid scopes and retained references into the former owner', () => {
  for (const [source, target, code] of [
    [xml, 'NoPort', 'invalid-data-port'],
    [xml.replace('<dataInput id="OtherInput"/>', '<dataInput id="OtherInput"/><dataInput id="AnotherInput"/>'), 'Other', 'invalid-data-port'],
    [xml, 'Nested', 'invalid-containment'],
    [xml.replace('<sourceRef>Second</sourceRef>', '<sourceRef>WorkProperty</sourceRef>'), 'Other', 'invalid-data-port'],
  ]) {
    const editor = bpmn.createEditor({ xml: source });
    try {
      const before = editor.state();
      assert.throws(() => editor.apply({ type: 'reconnect', id: 'Read', source: 'First', target }, 'Diagram1'),
        (error) => error.diagnostic.code === code);
      assert.deepEqual(editor.state(), before);
    } finally {
      editor.dispose();
    }
  }
});

test('a routing failure on the later plane rolls back XML and both history stacks', () => {
  const withoutTarget = xml.replace(/^.*id="Other2".*\n/m, '');
  const editor = bpmn.createEditor({ xml: withoutTarget });
  try {
    editor.apply({ type: 'setName', id: 'Work', name: 'Prior edit' });
    const next = editor.apply({ type: 'setName', id: 'Work', name: 'Next edit' });
    const before = editor.undo();
    assert(before.canUndo && before.canRedo);
    assert.throws(() => editor.apply({ type: 'reconnect', id: 'Read', source: 'Third', target: 'Other' }, 'Diagram1'),
      (error) => error.diagnostic.code === 'missing-shape');
    assert.deepEqual(editor.state(), before);
    assert.equal(editor.redo().xml, next.xml);
    assert.equal(editor.undo().xml, before.xml);
  } finally {
    editor.dispose();
  }
});

test('bpmn-moddle reparses edited semantics, ports and DI references', async () => {
  const editor = bpmn.createEditor({ xml });
  try {
    editor.apply({ type: 'reconnect', id: 'Read', source: 'Third', target: 'Other' }, 'Diagram1');
    const edited = editor.apply({ type: 'reconnect', id: 'Write', source: 'Catch', target: 'First' }, 'Diagram2');
    // The fixture's unknown vendor element is covered by local preservation
    // assertions. Check that the pinned upstream parser resolves the BPMN/DI.
    const { elementsById: e, warnings } = await new BpmnModdle().fromXML(edited.xml);
    assert(!warnings.some((w) => w.message.includes('unresolved reference')), JSON.stringify(warnings.map(w => w.message)));
    assert.deepEqual(e.Read.sourceRef.map(ref => ref.id), ['Third', 'Second']);
    assert.equal(e.Read.targetRef.id, 'OtherInput');
    assert.equal(e.Read.$parent.id, 'Other');
    assert.equal(e.Read.transformation.body, 'original transformation');
    assert.equal(e.Assignment.from.body, 'from expression');
    assert.equal(e.Assignment.to.body, 'to expression');
    assert.deepEqual(e.Write.sourceRef.map(ref => ref.id), ['CatchOutput']);
    assert.equal(e.Write.targetRef.id, 'First');
    assert.equal(e.Write.$parent.id, 'Catch');
    for (const n of [1, 2]) {
      assert.equal(e['Read' + n].sourceElement.id, 'Third' + n);
      assert.equal(e['Read' + n].targetElement.id, 'Other' + n);
      assert.equal(e['Write' + n].sourceElement.id, 'Catch' + n);
      assert.equal(e['Write' + n].targetElement.id, 'First' + n);
    }
  } finally {
    editor.dispose();
  }
});

test('reconnects to the nearest differing shape on each plane, repairing or clearing existing DI references', () => {
  const repeated = xml
    .replace('<d:BPMNShape id="Catch1"', '<d:BPMNShape id="OtherNear1" bpmnElement="Other"><dc:Bounds x="180" y="100" width="100" height="60"/></d:BPMNShape><d:BPMNShape id="Catch1"')
    .replace('<d:BPMNShape id="Catch2"', '<d:BPMNShape bpmnElement="Other"><dc:Bounds x="180" y="500" width="100" height="60"/></d:BPMNShape><d:BPMNShape id="Catch2"');
  const editor = bpmn.createEditor({ xml: repeated });
  try {
    const after = editor.apply({ type: 'reconnect', id: 'Read', source: 'First', target: 'Other' }, 'Diagram1');
    for (const n of [1, 2]) {
      const geometry = model(after, 'Read' + n);
      assert.equal(ref(geometry, 'sourceElement'), 'First' + n);
      assert.equal(ref(geometry, 'targetElement'), n === 1 ? 'OtherNear1' : undefined);
      const { edges, shapes } = bpmn.draw(after, 'Diagram' + n);
      const candidates = shapes.filter((s) => s.id === 'Other');
      const read = edges.find((e) => e.id === 'Read');
      assert(docked(read.points.at(-1), candidates[1].bounds));
      assert(!docked(read.points.at(-1), candidates[0].bounds));
    }
  } finally {
    editor.dispose();
  }
});

test('changing only a data output target preserves the authored owner port reference', () => {
  const editor = bpmn.createEditor({
    xml: qnames.replace('<sourceRef>WorkOutput</sourceRef>', '<sourceRef>local:WorkOutput</sourceRef>'),
  });
  try {
    const edited = editor.apply({ type: 'reconnect', id: 'Write', source: 'Work', target: 'Third' }, 'Diagram1');
    assert.match(edited.xml, /<sourceRef>local:WorkOutput<\/sourceRef>/);
    assert.deepEqual(refs(edited, 'Write'), [['sourceRef', 'WorkOutput'], ['targetRef', 'Third']]);
    for (const n of [1, 2]) assertDocking(bpmn, edited, 'Diagram' + n, 'Write');
  } finally {
    editor.dispose();
  }
});

const orderedSources = qnames
  .replace('<d:BPMNEdge id="Write1"', '<d:BPMNEdge id="ReadAlt1" bpmnElement="Read" sourceElement="Second1" targetElement="Work1"><di:waypoint x="420" y="125"/><di:waypoint x="280" y="130"/></d:BPMNEdge><d:BPMNEdge id="Write1"')
  .replace(' sourceElement="First2" targetElement="Work2"', ' targetElement="Work2"')
  .replace('<dataOutput id="WorkOutput"/>', '<dataOutput id="WorkOutput"/><dataOutput id="AlternateOutput"/>')
  .replace('<sourceRef>WorkOutput</sourceRef>', '<sourceRef>local:WorkOutput</sourceRef><sourceRef>local:AlternateOutput</sourceRef>');

function visualEdge(editor, diagram, diKey) {
  const drawing = editor.drawDetailed(diagram);
  return drawing.drawing.edges[drawing.edge_keys.indexOf(diKey)];
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('ordered source edit affects only its mapped visual representation · ' + backend, async () => {
    const editor = api.createEditor({ xml: orderedSources });
    try {
      const before = editor.state();
      const first = visualEdge(editor, 'Diagram1', 'Read1');
      const fallback = visualEdge(editor, 'Diagram2', 'Read2');
      const second = visualEdge(editor, 'Diagram1', 'ReadAlt1');
      const output = visualEdge(editor, 'Diagram1', 'Write1');
      assert.equal(second.source_id, 'Second');
      const edited = editor.apply({ type: 'setDataSource', id: 'Read', occurrence: 1, source: 'Third' });
      assert.deepEqual(visualEdge(editor, 'Diagram1', 'Read1'), first);
      assert.deepEqual(visualEdge(editor, 'Diagram2', 'Read2'), fallback);
      const newRoute = visualEdge(editor, 'Diagram1', 'ReadAlt1');
      assert.notDeepEqual(newRoute.points, second.points);
      assert.equal(newRoute.source_id, 'Third');
      assert.equal(ref(model(edited, 'ReadAlt1'), 'sourceElement'), 'Third1');
      assert.match(edited.xml, /<sourceRef xmlns:child="urn:association-fixture">child:First<\/sourceRef><sourceRef>local:Third<\/sourceRef>/);
      const { elementsById: e } = await new BpmnModdle().fromXML(api.stringifyInteroperable(edited));
      assert.deepEqual(e.Read.sourceRef.map((source) => source.id), ['First', 'Third']);
      assert.equal(e.ReadAlt1.sourceElement.id, 'Third1');
      const portChange = editor.apply({ type: 'setDataSource', id: 'Write', occurrence: 1, source: 'WorkOutput' });
      assert.deepEqual(visualEdge(editor, 'Diagram1', 'Write1'), output);
      assert.equal(editor.undo().xml, edited.xml);
      const state = editor.state();
      for (const [id, occurrence, source, code] of [
        ['Read', -1, 'First', 'invalid-source-occurrence'],
        ['Read', 0.5, 'First', 'invalid-source-occurrence'],
        ['Read', 2, 'First', 'invalid-source-occurrence'],
        ['Read', 1, 'First', 'ambiguous-data-source'],
        ['Write', 1, 'CatchOutput', 'invalid-data-port'],
      ]) {
        assert.throws(() => editor.apply({ type: 'setDataSource', id, occurrence, source }),
          (error) => error.diagnostic?.code === code);
        assert.deepEqual(editor.state(), state);
      }
      assert.equal(editor.redo().xml, portChange.xml);
      assert.equal(editor.undo().xml, edited.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.redo().xml, edited.xml);
    } finally {
      editor.dispose();
    }
  });
}
