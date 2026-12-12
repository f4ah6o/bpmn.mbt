import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const colorUri = 'http://www.omg.org/spec/BPMN/non-normative/color/1.0';
const biocUri = 'http://bpmn.io/schema/bpmn/biocolor/1.0';
const background = 'color:background-color="#00ff00"';
const legacy = 'bioc:fill="#ff0000"';
const alias = 'bioc:background-color="#ff0000"';

const cases = [
  ['legacy before standard', `${legacy} ${background}`, '#00ff00'],
  ['standard before legacy', `${background} ${legacy}`, '#00ff00'],
  ['standard only', background, '#00ff00'],
  ['legacy only', legacy, '#ff0000'],
  ['aliased standard prefix', `${legacy} xmlns:paint="${colorUri}" paint:background-color="#00ff00"`, '#00ff00'],
  ['aliased legacy prefix', `${alias} xmlns:bio="${biocUri}" bio:fill="#ff0000" ${background}`, '#00ff00'],
  ['malformed standard color', `color:background-color="#00gg00" ${legacy}`, '#ff0000'],
  ['foreign background', `xmlns:color="urn:foreign" ${background} ${legacy}`, '#ff0000'],
  ['compatibility alias', alias, '#ff0000'],
  ['compatibility alias before standard without legacy fill', `${alias} ${background}`, '#ff0000'],
  ['standard before compatibility alias without legacy fill', `${background} ${alias}`, '#00ff00'],
  ['compatibility alias before standard with invalid legacy fill', `${alias} xmlns:bio="${biocUri}" bio:fill="#ffgg00" ${background}`, '#ff0000'],
  ['compatibility alias before standard with foreign fill', `${alias} xmlns:bio="urn:foreign" bio:fill="#ff0000" ${background}`, '#ff0000'],
  ['transparent standard color', 'color:background-color="transparent"', '', '#ffffff'],
];

function source(attributes) {
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
      xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      xmlns:color="${colorUri}" xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0"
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
  for (const [label, attributes, fill, svgFill = fill] of cases) {
    test(`BPMNShape fill with ${label} · ${backend}`, () => {
      const doc = api.parse(source(attributes));
      const serialized = api.stringify(doc);
      const task = api.draw(doc, 'Diagram').shapes.find(shape => shape.id === 'Task');
      assert.ok(task, 'draw includes the task');
      const renderedFill = api.renderSvg(doc, 'Diagram')
        .match(/<g data-element="Task"[^>]* fill="([^"]*)"/)?.[1];
      assert.deepEqual({ draw: task.fill, svg: renderedFill }, { draw: fill, svg: svgFill });
      assert.equal(api.stringify(doc), serialized, 'rendering preserves serialized XML');
    });
  }
}
