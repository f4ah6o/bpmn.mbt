import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

function messageFlowSource(points, withMessage) {
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:message-flow">
  <bpmn:message id="Message"/>
  <bpmn:collaboration id="Collaboration">
    <bpmn:participant id="Sender"/>
    <bpmn:participant id="Receiver"/>
    <bpmn:messageFlow id="Flow" sourceRef="Sender" targetRef="Receiver"${withMessage ? ' messageRef="Message"' : ''}/>
  </bpmn:collaboration>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Collaboration">
      <bpmndi:BPMNShape id="Sender_di" bpmnElement="Sender"><dc:Bounds x="20" y="40" width="80" height="100"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Receiver_di" bpmnElement="Receiver"><dc:Bounds x="300" y="40" width="80" height="100"/></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_di" bpmnElement="Flow">
        ${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('\n        ')}
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

function envelopeCenter(api, points, withMessage = true) {
  const svg = api.renderSvg(api.parse(messageFlowSource(points, withMessage)), 'Diagram');
  const flow = svg.match(/<g data-element="Flow"[^>]* data-kind="edge"[^>]*>(.*?)<\/g>/s);
  assert.ok(flow, 'renderSvg includes the Message Flow');
  assert.match(flow[1], /<polyline points="[^"]+"/);
  const envelope = flow[1].match(/<g transform="translate\(([^)]+)\)"><path d="M-9-6H9V6H-9Z"/);
  return envelope ? envelope[1].split(',').map(Number) : null;
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`Message Flow envelope is invariant under uneven collinear waypoints · ${backend}`, () => {
    const center = envelopeCenter(api, [[100, 80], [300, 80]]);
    assert.deepEqual(center, [200, 80]);
    assert.deepEqual(envelopeCenter(api, [[100, 80], [120, 80], [300, 80]]), center);
  });

  const cases = [
    ['uneven bend', [[100, 80], [100, 120], [300, 120]], [180, 120]],
    ['diagonal segment', [[100, 80], [130, 40], [300, 40], [300, 80]], [210, 40]],
    ['duplicate waypoints', [[100, 80], [100, 80], [120, 80], [120, 80], [300, 80]], [200, 80]],
    ['coincident waypoints', [[100, 80], [100, 80], [100, 80]], [100, 80]],
    ['no message reference', [[100, 80], [300, 80]], null],
  ];
  for (const [name, points, expected] of cases) {
    test(`Message Flow envelope with ${name} · ${backend}`, () => {
      assert.deepEqual(envelopeCenter(api, points, expected !== null), expected);
    });
  }
}
