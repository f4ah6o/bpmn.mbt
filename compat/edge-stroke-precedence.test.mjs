import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '@f12o/bpmn';
import { loadBpmn } from '@f12o/bpmn/wasm';

const wasm = await loadBpmn(readFileSync(new URL(import.meta.resolve('@f12o/bpmn/core.wasm'))));
const colorUri = 'http://www.omg.org/spec/BPMN/non-normative/color/1.0';
const biocUri = 'http://bpmn.io/schema/bpmn/biocolor/1.0';
const border = 'color:border-color="#00ff00"';
const legacy = 'bioc:stroke="#ff0000"';
const alias = 'bioc:border-color="#0000ff"';

const cases = [
  ['legacy before standard', `${legacy} ${border}`, '#00ff00'],
  ['standard before legacy', `${border} ${legacy}`, '#00ff00'],
  ['alternate prefixes', 'bio:stroke="#ff0000" paint:border-color="#00ff00"', '#00ff00'],
  ['standard only', border, '#00ff00'],
  ['legacy only', legacy, '#ff0000'],
  ['alias before both exact colors', `${alias} ${legacy} ${border}`, '#00ff00'],
  ['alias before standard without legacy', `${alias} ${border}`, '#0000ff'],
  ['standard before alias without legacy', `${border} ${alias}`, '#00ff00'],
  ['alias before standard with malformed legacy', `${alias} bioc:stroke="#ffgg00" ${border}`, '#0000ff'],
  ['alias before legacy with malformed standard', `color:stroke="#0000ff" color:border-color="#00gg00" ${legacy}`, '#0000ff'],
  ['foreign stroke before standard', `${alias} ext:stroke="#ff0000" ${border}`, '#0000ff'],
  ['foreign border before legacy', `ext:border-color="#00ff00" ${legacy}`, '#ff0000'],
  ['invalid colors', 'bioc:stroke="#ffgg00" color:border-color="transparent"', '', '#344c63'],
  ['no colors', '', '', '#344c63'],
];

function source(attributes) {
  const namespaces = [
    'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"',
    'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"',
    'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"',
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI"',
    `xmlns:color="${colorUri}"`,
    `xmlns:bioc="${biocUri}"`,
    `xmlns:paint="${colorUri}"`,
    `xmlns:bio="${biocUri}"`,
    'xmlns:ext="urn:foreign"',
  ].join(' ');
  return `<bpmn:definitions ${namespaces} id="Definitions" targetNamespace="urn:example">
    <bpmn:process id="Process">
      <bpmn:task id="Source"/>
      <bpmn:task id="Target"/>
      <bpmn:sequenceFlow id="Flow" sourceRef="Source" targetRef="Target"/>
    </bpmn:process>
    <bpmndi:BPMNDiagram id="Diagram">
      <bpmndi:BPMNPlane id="Plane" bpmnElement="Process">
        <bpmndi:BPMNShape id="Source_di" bpmnElement="Source">
          <dc:Bounds x="20" y="20" width="100" height="80"/>
        </bpmndi:BPMNShape>
        <bpmndi:BPMNShape id="Target_di" bpmnElement="Target">
          <dc:Bounds x="200" y="20" width="100" height="80"/>
        </bpmndi:BPMNShape>
        <bpmndi:BPMNEdge id="Flow_di" bpmnElement="Flow"${attributes ? ` ${attributes}` : ''}>
          <di:waypoint x="120" y="60"/>
          <di:waypoint x="200" y="60"/>
        </bpmndi:BPMNEdge>
      </bpmndi:BPMNPlane>
    </bpmndi:BPMNDiagram>
  </bpmn:definitions>`;
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [label, attributes, stroke, svgStroke = stroke] of cases) {
    test(`BPMNEdge stroke with ${label} · ${backend}`, () => {
      const xml = source(attributes);
      const doc = api.parse(xml);
      const flow = api.draw(doc, 'Diagram').edges.find(edge => edge.id === 'Flow');
      assert.equal(flow?.kind, 'sequence');
      const renderedStroke = api.renderSvg(doc, 'Diagram')
        .match(/<g data-element="Flow"[^>]*>\s*<polyline[^>]*\sstroke="([^"]*)"/)?.[1];
      assert.equal(api.stringify(doc), xml);
      assert.deepEqual({ draw: flow.stroke, svg: renderedStroke }, { draw: stroke, svg: svgStroke });
    });
  }
}
