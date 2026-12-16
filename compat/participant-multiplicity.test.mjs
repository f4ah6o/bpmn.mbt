import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const rows = [
  ['Single', '', false],
  ['OnlyOne', '<participantMultiplicity maximum="1"/>', false],
  ['Open', '<participantMultiplicity/>', true],
  ['Many', '<participantMultiplicity minimum="1" maximum="2"/>', true],
  ['Padded', '<participantMultiplicity maximum=" 002 "/>', true]
];
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:multiplicity">
  <collaboration id="Exchange">
    ${rows.map(([id, child]) => `<participant id="${id}">${child}</participant>`).join('')}
  </collaboration>
  <di:BPMNDiagram id="Diagram"><di:BPMNPlane id="Plane" bpmnElement="Exchange">
    ${rows.map(([id], i) => `<di:BPMNShape id="${id}_di" bpmnElement="${id}" isHorizontal="true">
      <dc:Bounds x="30" y="${i * 100}" width="200" height="80"/></di:BPMNShape>`).join('')}
  </di:BPMNPlane></di:BPMNDiagram>
</definitions>`;

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('§9.3.1 pool marker follows the explicit upper bound · ' + runtime, async () => {
    const doc = api.parse(xml);
    assert.equal((await validateSchema(doc)).valid, true);
    const drawing = api.draw(doc);
    const svg = api.renderSvg(doc);
    for (const [i, [id, , expected]] of rows.entries()) {
      assert.equal(drawing.shapes.find(s => s.id === id).markers.includes('parallel'), expected, id);
      assert.equal(svg.includes(`data-marker="parallel" transform="translate(130 ${i * 100 + 70})"`), expected, id);
    }
  });

  test('§9.3.1 participant bands follow multiplicity independently · ' + runtime, () => {
    const input = readFileSync(new URL('./fixtures/choreo-empty.bpmn', import.meta.url), 'utf8')
      .replace('id="Buyer" />', 'id="Buyer"><bpmn:participantMultiplicity maximum="1"/></bpmn:participant>')
      .replace('id="Seller" />', 'id="Seller"><bpmn:participantMultiplicity/></bpmn:participant>');
    const editor = api.createEditor(api.parse(input));
    try {
      const state = editor.apply({ type: 'createChoreographyActivity', parent: 'Dance', id: 'Sale',
        initiator: 'Buyer', receiver: 'Seller', x: 40, y: 20 });
      const marked = api.draw(state).shapes.filter(s => s.markers.includes('parallel'));
      assert.deepEqual(marked.map(s => s.id), ['Seller']);
      assert.equal((api.renderSvg(state).match(/data-marker="parallel"/g) ?? []).length, 1);
    } finally {
      editor.dispose();
    }
  });
}
