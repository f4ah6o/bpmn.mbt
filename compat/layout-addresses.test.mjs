import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { layoutMetrics } from './layout-metrics.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const definitions = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:layout">${body}</definitions>`;
const view = index => `<d:BPMNShape id="A${index}" bpmnElement="A">
    <dc:Bounds x="1" y="1" width="80" height="50"/>
  </d:BPMNShape>
  <d:BPMNEdge id="F${index}" bpmnElement="F" sourceElement="A${index}">
    <di:waypoint x="81" y="26"/><di:waypoint x="99" y="26"/>
  </d:BPMNEdge>`;

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('repeated DI shapes and edges keep explicit references on regeneration · ' + backend, async () => {
    const xml = definitions(`<process id="P"><task id="A"/><task id="B"/>
      <sequenceFlow id="F" sourceRef="A" targetRef="B"/></process>
      <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">${view(1)}${view(2)}</d:BPMNPlane></d:BPMNDiagram>`);
    for (const direction of ['LR', 'TB', 'RL', 'BT']) {
      const options = { rootId: 'P', regenerate: true, direction };
      const doc = api.layout({ xml }, options);
      assert.deepEqual(doc.diagnostics, []);
      assert.equal(api.layout(doc, options).xml, doc.xml);
      assert.deepEqual((await validateSchema(doc)).errors, []);
      const { elementsById: elements, warnings } = await new BpmnModdle().fromXML(doc.xml);
      assert.deepEqual(warnings, []);
      const vertical = direction === 'TB' || direction === 'BT';
      const cross = vertical ? 'x' : 'y';
      const size = vertical ? 'width' : 'height';
      assert.ok(elements.A1.bounds[cross] + elements.A1.bounds[size] < elements.A2.bounds[cross]);
      for (const i of [1, 2]) {
        const edge = elements['F' + i];
        assert.equal(edge.sourceElement.id, 'A' + i);
        const box = edge.sourceElement.bounds;
        const p = edge.waypoint[0];
        assert.ok(p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height);
        assert.ok(p.x === box.x || p.x === box.x + box.width || p.y === box.y || p.y === box.y + box.height);
      }
    }
  });

  test('separate subprocess view leaves parent diagram untouched · ' + backend, async () => {
    const xml = definitions(`<process id="P"><subProcess id="S">
      <task id="A"/><task id="B"/><sequenceFlow id="F" sourceRef="A" targetRef="B"/>
      </subProcess></process>`);
    const parent = api.layout({ xml });
    const both = api.layout(parent, { rootId: 'S', direction: 'TB' });
    assert.deepEqual(both.diagnostics, []);
    assert.deepEqual(both.diagramIds, ['P_diagram', 'S_diagram']);
    assert.deepEqual(api.draw(both, 'P_diagram'), api.draw(parent, 'P_diagram'));
    assert.deepEqual(api.draw(both, 'S_diagram').shapes.map(s => s.id), ['A', 'B']);
    assert.deepEqual((await validateSchema(both)).errors, []);
  });

  test('empty deeply nested lane keeps room for its body · ' + backend, async () => {
    let content = '<lane id="Inner"/>';
    for (let i = 0; i < 10; ++i) {
      content = `<lane id="L${i}"><childLaneSet>${content}</childLaneSet></lane>`;
    }
    const xml = definitions(`<process id="P"><subProcess id="S">
      <laneSet>${content}</laneSet></subProcess></process>`);
    for (const direction of ['LR', 'TB']) {
      const doc = api.layout({ xml }, { direction });
      const { bounds } = api.draw(doc).shapes.find(shape => shape.id === 'Inner');
      assert.ok(bounds.width > 28 && bounds.height > 28);
      assert.deepEqual((await validateSchema(doc)).errors, []);
    }
  });

  test('parallel task connections have separate ports · ' + backend, () => {
    const xml = definitions(`<process id="P"><task id="A"/><task id="B"/>
      <sequenceFlow id="F1" sourceRef="A" targetRef="B"/>
      <sequenceFlow id="F2" sourceRef="A" targetRef="B"/></process>`);
    const doc = api.layout({ xml });
    const metrics = layoutMetrics(doc, api.draw(doc));
    assert.equal(metrics.overlappingSegments, 0);
    assert.equal(metrics.undocked, 0);
  });
}
