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
  ['alternate namespace prefixes', `xmlns:paint="${colorUri}" xmlns:bio="${biocUri}" bio:stroke="#ff0000" paint:border-color="#00ff00"`, '#00ff00'],
  ['standard only', border, '#00ff00'],
  ['legacy only', legacy, '#ff0000'],
  ['malformed standard', `color:border-color="#00gg00" ${legacy}`, '#ff0000'],
  ['malformed legacy', `bioc:stroke="#ffgg00" ${border}`, '#00ff00'],
  ['invalid colors', 'bioc:stroke="#ffgg00" color:border-color="transparent"', '', '#344c63'],
  ['no colors', '', '', '#344c63'],
  ['legacy namespace compatibility alias only', alias, '#0000ff'],
  ['standard namespace compatibility alias only', 'color:stroke="#0000ff"', '#0000ff'],
  ['compatibility alias before standard without true legacy', `${alias} ${border}`, '#0000ff'],
  ['standard before compatibility alias without true legacy', `${border} ${alias}`, '#00ff00'],
  ['compatibility alias before standard with malformed true legacy', `${alias} bioc:stroke="#ffgg00" ${border}`, '#0000ff'],
  ['compatibility alias before standard with foreign stroke', `${alias} xmlns:bio="urn:foreign" bio:stroke="#ff0000" ${border}`, '#0000ff'],
  ['foreign border color with legacy', `xmlns:paint="urn:foreign" paint:border-color="#00ff00" ${legacy}`, '#ff0000'],
];

function source(attributes) {
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
      xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      xmlns:color="${colorUri}" xmlns:bioc="${biocUri}"
      id="Definitions" targetNamespace="urn:example">
    <bpmn:process id="Process"><bpmn:task id="Task"/></bpmn:process>
    <bpmndi:BPMNDiagram id="Diagram">
      <bpmndi:BPMNPlane id="Plane" bpmnElement="Process">
        <bpmndi:BPMNShape id="Shape" bpmnElement="Task" ${attributes}>
          <dc:Bounds x="20" y="20" width="100" height="80"/>
        </bpmndi:BPMNShape>
      </bpmndi:BPMNPlane>
    </bpmndi:BPMNDiagram>
  </bpmn:definitions>`;
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [label, attributes, stroke, svgStroke = stroke] of cases) {
    test(`BPMNShape stroke with ${label} · ${backend}`, () => {
      const doc = api.parse(source(attributes));
      const task = api.draw(doc, 'Diagram').shapes.find(shape => shape.id === 'Task');
      assert.ok(task, 'draw includes the task');
      const renderedStroke = api.renderSvg(doc, 'Diagram')
        .match(/<g data-element="Task"[^>]* stroke="([^"]*)"/)?.[1];
      assert.deepEqual({ draw: task.stroke, svg: renderedStroke }, { draw: stroke, svg: svgStroke });
    });
  }
}
