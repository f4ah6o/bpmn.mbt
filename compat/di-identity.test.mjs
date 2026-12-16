import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bpmn, diffDetailed } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const cli = new URL('../dist/bin/bpmn', import.meta.url);
const color = 'http://bpmn.io/schema/bpmn/biocolor/1.0';

const id = (value) => value ? ` id="${value}"` : '';
const shape = (value, stroke = 'blue') =>
  `<d:BPMNShape${id(value)} bpmnElement="A" c:stroke="${stroke}"><dc:Bounds x="10" y="20" width="80" height="60"/></d:BPMNShape>`;
const edge = (value, x = 100) =>
  `<d:BPMNEdge${id(value)} bpmnElement="F"><di:waypoint x="90" y="30"/><di:waypoint x="${x}" y="30"/></d:BPMNEdge>`;
const style = (value, size = 12) =>
  `<d:BPMNLabelStyle${id(value)}><dc:Font name="sans-serif" size="${size}"/></d:BPMNLabelStyle>`;
const diagram = (value, plane, labelStyles = '') =>
  `<d:BPMNDiagram${id(value)}><d:BPMNPlane bpmnElement="P">${plane}</d:BPMNPlane>${labelStyles}</d:BPMNDiagram>`;
const doc = (geometry) => ({
  xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
    xmlns:c="${color}" targetNamespace="urn:di-identity">
    <process id="P"><task id="A"/><task id="B"/><sequenceFlow id="F" sourceRef="A" targetRef="B"/></process>
    ${geometry}</definitions>`,
});

function compare(before, after, expectedLegacy) {
  const result = diffDetailed(before, after);
  const legacy = bpmn.diff(before, after);
  assert.deepEqual(wasm.diffDetailed(before, after), result);
  assert.deepEqual(wasm.diff(before, after), legacy);
  assert.deepEqual({
    ...result,
    geometry: result.geometry.map(({ di_id, di_key, di_kind, ...row }) => row),
  }, legacy);
  const directory = mkdtempSync(join(tmpdir(), 'bpmn-diff-'));
  try {
    const a = join(directory, 'a.bpmn');
    const b = join(directory, 'b.bpmn');
    writeFileSync(a, before.xml);
    writeFileSync(b, after.xml);
    assert.deepEqual(JSON.parse(execFileSync(fileURLToPath(cli), ['diff', '--di-identity', a, b], { encoding: 'utf8' })), result);
    const raw = execFileSync(fileURLToPath(cli), ['diff', a, b], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(raw), legacy);
    if (expectedLegacy) {
      assert.equal(JSON.stringify(legacy), expectedLegacy);
      assert.equal(raw, expectedLegacy + '\n');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  return result.geometry;
}

for (const [first, second, key] of [
  ['S1', 'S2', 'S2'],
  [null, 'S2', 'S2'],
  ['S1', null, '#bpmndi:BPMNShape/A/0'],
  [null, null, '#bpmndi:BPMNShape/A/1'],
]) {
  test(`geometry diff identifies one repeat · ${first ?? 'anonymous'}/${second ?? 'anonymous'}`, () => {
    const before = doc(diagram('D', shape(first) + shape(second)));
    const after = doc(diagram('D', shape(first) + shape(second, 'red')));
    const expected = {
      id: 'A', diagram_id: 'D', property: color + '#stroke', before: 'blue', after: 'red',
    };
    const legacy = JSON.stringify({ added: [], removed: [], semantic: [], geometry: [expected] });
    assert.deepEqual(compare(before, after, legacy), [{
      ...expected, di_kind: 'bpmndi:BPMNShape', di_key: key, ...(second ? { di_id: second } : {}),
    }]);
  });
}

test('detailed geometry retains anonymous diagram order, repeated edges, label styles and removed identities', () => {
  const before = doc(diagram('Named', shape('Anchor')) + diagram(null, edge(null) + edge('Removed'), style(null)));
  const after = doc(diagram('Named', shape('Anchor')) + diagram(null, edge(null, 120) + edge('Added'), style(null, 16)));
  const rows = compare(before, after);
  assert.deepEqual([...new Set(rows.map((row) => row.diagram_id))], ['#P/0']);
  assert.deepEqual(rows.find((row) => row.di_key === '#bpmndi:BPMNEdge/F/0'), {
    id: 'F', diagram_id: '#P/0', property: 'waypoints',
    before: [{ x: 90, y: 30 }, { x: 100, y: 30 }],
    after: [{ x: 90, y: 30 }, { x: 120, y: 30 }],
    di_kind: 'bpmndi:BPMNEdge', di_key: '#bpmndi:BPMNEdge/F/0',
  });
  assert.deepEqual(rows.find((row) => row.di_kind === 'bpmndi:BPMNLabelStyle'), {
    id: '#bpmndi:BPMNLabelStyle//0', diagram_id: '#P/0', property: 'dc:Font/size',
    before: '12', after: '16', di_kind: 'bpmndi:BPMNLabelStyle', di_key: '#bpmndi:BPMNLabelStyle//0',
  });
  assert(rows.some((row) => row.di_id === 'Removed' && row.property === 'waypoints' && row.after === null));
  assert(rows.some((row) => row.di_id === 'Added' && row.property === 'waypoints' && row.before === null));
});

const targetShape = '<d:BPMNShape id="Target" bpmnElement="B"><dc:Bounds x="400" y="20" width="80" height="60"/></d:BPMNShape>';
const route = (id, source, y) =>
  `<d:BPMNEdge id="${id}" bpmnElement="F" ${source ? 'sourceElement="' + source + '"' : ''} targetElement="Target"><di:waypoint x="90" y="${y}"/><di:waypoint x="400" y="50"/><d:BPMNLabel><dc:Bounds x="200" y="50" width="80" height="20"/></d:BPMNLabel></d:BPMNEdge>`;
const repeated = (second, diagramId = 'D') =>
  doc(diagram(diagramId, shape('S1') + shape(second).replace('y="20"', 'y="170"') +
    targetShape + route('FirstRoute', 'S1', 50) + route('SecondRoute', second, 200)) +
    diagram('OtherD', shape('Other')));

for (const api of [bpmn, wasm]) {
  for (const [diagramId, second, diagramKey, diKey] of [
    ['D', 'S2', 'D', 'S2'],
    [null, null, '#P/0', '#bpmndi:BPMNShape/A/0'],
  ]) {
    test(`draw and edit only the addressed DI representation · ${api === bpmn ? 'JS' : 'Wasm GC'} · ${diKey}`, () => {
      const source = repeated(second, diagramId);
      const editor = api.createEditor(source);
      try {
        const before = editor.state();
        const original = editor.drawDetailed(diagramKey);
        assert.deepEqual(original, api.drawDetailed(source, diagramKey));
        assert.deepEqual(original.drawing, editor.draw(diagramId ?? undefined));
        assert.deepEqual(original.shape_keys, ['S1', diKey, 'Target']);
        assert.deepEqual(original.edge_keys, ['FirstRoute', 'SecondRoute']);
        assert(editor.renderSvgDetailed(diagramKey).includes('data-di-key="' + diKey + '"'));
        assert(!editor.renderSvg(diagramId ?? undefined).includes('data-di-key'));
        const address = { diagramKey, diKey };
        const moved = editor.apply({ type: 'moveDi', ...address, x: 120, y: 160 });
        const resized = editor.apply({ type: 'resizeDi', ...address, width: 95, height: 60 });
        const changed = editor.drawDetailed(diagramKey);
        assert.deepEqual(changed.drawing.shapes[0], original.drawing.shapes[0]);
        assert.deepEqual(changed.drawing.shapes[1].bounds, { x: 120, y: 160, width: 95, height: 60 });
        assert.deepEqual(changed.drawing.edges[0], original.drawing.edges[0]);
        assert.notDeepEqual(changed.drawing.edges[1].points, original.drawing.edges[1].points);
        assert.deepEqual(changed.drawing.edges[1].label_bounds, original.drawing.edges[1].label_bounds);
        const diff = api.diffDetailed(before, resized);
        assert.deepEqual(diff.semantic, []);
        assert.deepEqual(new Set(diff.geometry.map((row) => row.diagram_id + ':' + row.di_key)),
          new Set([diagramKey + ':SecondRoute', diagramKey + ':' + diKey]));
        assert.equal(editor.undo().xml, moved.xml);
        const checkpoint = editor.state();
        for (const [pair, error] of [
          [{ diagramKey: 'missing', diKey }, 'unknown-diagram'],
          [{ diagramKey, diKey: 'missing' }, 'unknown-di'],
          [{ diagramKey, diKey: 'SecondRoute' }, 'wrong-di-kind'],
          [{ diagramKey: 'OtherD', diKey }, 'unknown-di'],
        ]) {
          assert.throws(() => editor.apply({ type: 'moveDi', ...pair, x: 0, y: 0 }), (issue) => issue.diagnostic?.code === error);
          assert.deepEqual(editor.state(), checkpoint);
        }
        assert.equal(editor.redo().xml, resized.xml);
        assert.equal(editor.undo().xml, moved.xml);
        assert.equal(editor.undo().xml, before.xml);
        editor.apply({ type: 'move', id: 'A', x: 20, y: 20 }, diagramId ?? undefined);
        const legacy = editor.drawDetailed(diagramKey).drawing;
        assert.equal(legacy.shapes[0].bounds.x, 20);
        assert.equal(legacy.shapes[1].bounds.x, 10);
      } finally {
        editor.dispose();
      }
    });
  }
}

test('duplicate diagram keys and duplicate DI keys are rejected atomically', () => {
  for (const [source, code] of [
    [doc(diagram('D', shape('S1')) + diagram('D', shape('S2'))), 'ambiguous-diagram'],
    [doc(diagram('D', shape('S1') + shape('S1'))), 'ambiguous-di'],
  ]) {
    for (const api of [bpmn, wasm]) {
      const editor = api.createEditor(source);
      try {
        const before = editor.state();
        assert.throws(() => editor.apply({ type: 'resizeDi', diagramKey: 'D', diKey: 'S1', width: 120, height: 60 }), (issue) => issue.diagnostic?.code === code);
        assert.deepEqual(editor.state(), before);
      } finally {
        editor.dispose();
      }
    }
  }
});

function containedRepresentations(kind, overlap = false) {
  const positions = [0, overlap ? 0 : 500];
  const parentShape = (id, element, x) =>
    `<d:BPMNShape id="${id}" bpmnElement="${element}"><dc:Bounds x="${x}" y="0" width="460" height="240"/></d:BPMNShape>`;
  const contents = positions.map((x, i) => [
    parentShape('Container' + i, 'Container', x),
    ...[['A', 30], ['B', 250]].map(([id, offset]) =>
      `<d:BPMNShape id="${id}${i}" bpmnElement="${id}"><dc:Bounds x="${x + offset}" y="60" width="80" height="60"/></d:BPMNShape>`),
    `<d:BPMNEdge id="Link${i}" bpmnElement="F" sourceElement="A${i}" targetElement="B${i}">
      <di:waypoint x="${x + 110}" y="90"/><di:waypoint x="${x + 250}" y="90"/>
    </d:BPMNEdge>`,
  ].join('')).join('');
  const semantic = '<task id="A"/><task id="B"/><sequenceFlow id="F" sourceRef="A" targetRef="B"/>';
  const body = kind === 'participant'
    ? `<collaboration id="C"><participant id="Container" processRef="P"/></collaboration><process id="P">${semantic}</process>`
    : kind === 'lane'
      ? `<process id="P"><laneSet><lane id="Container"><flowNodeRef>A</flowNodeRef><flowNodeRef>B</flowNodeRef></lane></laneSet>${semantic}</process>`
      : `<process id="P"><subProcess id="Container">${semantic}</subProcess></process>`;
  return { xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:containment">
    ${body}<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="${kind === 'participant' ? 'C' : 'P'}">${contents}</d:BPMNPlane></d:BPMNDiagram></definitions>` };
}

for (const api of [bpmn, wasm]) {
  for (const kind of ['lane', 'participant', 'subprocess']) {
    test(`addressed containment selects the original ${kind} and its children · ${api === bpmn ? 'JS' : 'Wasm GC'}`, () => {
      const editor = api.createEditor(containedRepresentations(kind));
      const movedKeys = (before, after) => new Set(api.diffDetailed(before, after).geometry.map(row => row.di_key));
      try {
        const before = editor.state();
        const moved = editor.apply({ type: 'moveDi', diagramKey: 'D', diKey: 'A1', x: 560, y: 80 });
        assert.deepEqual(movedKeys(before, moved), new Set(['A1', 'Link1']));
        const resized = editor.apply({ type: 'resizeDi', diagramKey: 'D', diKey: 'A1', width: 110, height: 70 });
        assert.deepEqual(movedKeys(moved, resized), new Set(['A1', 'Link1']));
        const container = editor.apply({ type: 'moveDi', diagramKey: 'D', diKey: 'Container1', x: 600, y: 20 });
        assert.deepEqual(movedKeys(resized, container), new Set(['Container1', 'A1', 'B1', 'Link1']));
        assert.equal(editor.undo().xml, resized.xml);
        const checkpoint = editor.state();
        assert.throws(() => editor.apply({ type: 'moveDi', diagramKey: 'D', diKey: 'A1', x: 40, y: 80 }),
          error => error.diagnostic?.code === 'outside-container');
        assert.deepEqual(editor.state(), checkpoint);
        assert.equal(editor.undo().xml, moved.xml);
        assert.equal(editor.undo().xml, before.xml);
        assert.equal(editor.redo().xml, moved.xml);
        assert.equal(editor.redo().xml, resized.xml);
        assert.equal(editor.redo().xml, container.xml);
      } finally {
        editor.dispose();
      }

      const ambiguous = api.createEditor(containedRepresentations(kind, true));
      try {
        const before = ambiguous.state();
        for (const diKey of ['A1', 'Container1']) {
          assert.throws(() => ambiguous.apply({ type: 'moveDi', diagramKey: 'D', diKey, x: 40, y: 30 }),
            error => error.diagnostic?.code === 'ambiguous-container');
          assert.deepEqual(ambiguous.state(), before);
        }
      } finally {
        ambiguous.dispose();
      }
    });
  }
}
