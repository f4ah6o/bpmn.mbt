import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const shapes = [
  ['Call', 10],
  ['Task', 130],
  ['Sub', 250],
  ['LoopCall', 370],
];
const boxedPlus = 'M-6-6H6V6H-6ZM-4 0H4M0-4V4';
const extensions = [{
  prefix: 'review', uri: 'urn:review',
  types: [{ name: 'SubChoreography', superClass: ['bpmn:CallActivity'] }],
}];
const marker = (kind, x, path) =>
  `<path data-marker="${kind}" transform="translate(${x} 90)" fill="none" d="${path}"/>`;

function fixture(expansion, call = '<bpmn:callActivity id="Call" calledElement="tns:Called"/>') {
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:tns="urn:call-activity-marker" targetNamespace="urn:call-activity-marker">
    <bpmn:process id="P">
      ${call}
      <bpmn:task id="Task"/>
      <bpmn:subProcess id="Sub"/>
      <bpmn:callActivity id="LoopCall" calledElement="tns:Called">
        <bpmn:standardLoopCharacteristics/>
      </bpmn:callActivity>
    </bpmn:process>
    <bpmn:process id="Called"/>
    <bpmndi:BPMNDiagram id="D">
      <bpmndi:BPMNPlane id="Plane" bpmnElement="P">
        ${shapes.map(([id, x]) => `
          <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${expansion}>
            <dc:Bounds x="${x}" y="20" width="100" height="80"/>
          </bpmndi:BPMNShape>`).join('')}
      </bpmndi:BPMNPlane>
    </bpmndi:BPMNDiagram>
  </bpmn:definitions>`;
}

function renderedShape(svg, id) {
  const shape = svg.match(new RegExp(`<g data-element="${id}"[^>]*>(.*?)</g>`, 's'));
  assert.ok(shape, `SVG includes ${id}`);
  return shape[1];
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const expanded of [undefined, false, true]) {
    const expansion = expanded === undefined ? '' : ` isExpanded="${expanded}"`;
    test(`Call Activity expansion marker with isExpanded=${expanded} · ${backend}`, () => {
      const doc = api.parse(fixture(expansion));
      const before = api.stringify(doc);
      const drawing = api.draw(doc, 'D');
      const svg = api.renderSvg(doc, 'D');

      for (const [id] of shapes) {
        assert.equal(drawing.shapes.find(shape => shape.id === id)?.expanded, expanded === true, id);
      }
      assert.equal(api.stringify(doc), before);

      assert.doesNotMatch(renderedShape(svg, 'Task'), /data-marker="collapsed"/);
      const sub = renderedShape(svg, 'Sub');
      if (expanded) {
        assert.doesNotMatch(sub, /data-marker="collapsed"/);
      } else {
        assert.ok(sub.includes(marker('collapsed', 300, boxedPlus)), 'SubProcess boxed plus');
      }

      const call = renderedShape(svg, 'Call');
      assert.match(call, /<rect[^>]*stroke-width="3"/);
      const collapsed = expanded !== true;
      assert.equal((call.match(/data-marker="collapsed"/g) ?? []).length, Number(collapsed));
      assert.equal(call.includes(marker('collapsed', 60, boxedPlus)), collapsed);
      const loopCall = renderedShape(svg, 'LoopCall');
      assert.ok(loopCall.includes(marker('loop', collapsed ? 412 : 420, 'M4 3A5 5 0 1 0-4 3L-6 0M-4 3L-1 1')));
      assert.equal(loopCall.includes(marker('collapsed', 428, boxedPlus)), collapsed);
      for (const id of ['Call', 'LoopCall']) {
        assert.equal(drawing.shapes.find(s => s.id === id).markers.includes('collapsed'), collapsed);
      }
      const atomic = api.parse(fixture(expansion, '<bpmn:callActivity id="Call"/>'));
      const atomicCall = renderedShape(api.renderSvg(atomic, 'D'), 'Call');
      assert.match(atomicCall, /<rect[^>]*stroke-width="3"/);
      assert.doesNotMatch(atomicCall, /data-marker="collapsed"/);
    });

    test(`Typed Call Activity expansion marker with isExpanded=${expanded} · ${backend}`, () => {
      const xml = fixture(expansion, `<bpmn:callActivity xmlns:q="urn:review"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="q:SubChoreography" id="Call"/>`);
      const doc = api.parse(xml, extensions);
      assert.deepEqual(doc.diagnostics, []);
      assert.equal(api.draw(doc, 'D').shapes.find(shape => shape.id === 'Call')?.symbol, 'SubChoreography');

      const call = renderedShape(api.renderSvg(doc, 'D'), 'Call');
      assert.equal((call.match(/data-marker="collapsed"/g) ?? []).length, 1);
      assert.ok(call.includes(marker('collapsed', 60, boxedPlus)), 'Typed Call Activity boxed plus');
    });
  }
}
