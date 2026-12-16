import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"
 xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:c="http://www.omg.org/spec/DD/20100524/DC"
 xmlns:i="http://www.omg.org/spec/DD/20100524/DI">
 <process id="p"><task id="a"/><task id="b"/><sequenceFlow id="f" sourceRef="a" targetRef="b"/></process>
 <d:BPMNDiagram id="diagram"><d:BPMNPlane id="plane" bpmnElement="p">
 <d:BPMNShape id="s" bpmnElement="a"><c:Bounds x="1" y="1" width="80" height="50"/></d:BPMNShape>
 <d:BPMNShape id="t" bpmnElement="b"><c:Bounds x="120" y="1" width="80" height="50"/></d:BPMNShape>
 <d:BPMNEdge id="e" bpmnElement="f" sourceElement="s" targetElement="t">
 <i:waypoint x="81" y="26"/><i:waypoint x="120" y="26"/></d:BPMNEdge>
 </d:BPMNPlane></d:BPMNDiagram></definitions>`;

for (const [name, api] of Object.entries({ js: bpmn, wasm })) {
  test(name + ' validates authored DI without requiring or generating a diagram', () => {
    assert.deepEqual(api.createEditor(api.parse(xml)).validateDiagram(), []);
    assert.deepEqual(api.validateDiagram(api.parse(xml.split('<d:BPMNDiagram')[0] + '</definitions>')), []);
    for (const [attr, bad, code, id] of [
      ['bpmnElement="p"', 'bpmnElement="a"', 'di-plane-root', 'plane'],
      ['bpmnElement="a"', 'bpmnElement="f"', 'di-shape-target', 's'],
      ['width="80"', 'width="0"', 'di-bounds', 's'],
      ['sourceElement="s"', 'sourceElement="a"', 'di-endpoint', 'e'],
      ['x="81"', 'x="-2"', 'di-waypoints', 'e'],
      ['bpmnElement="f"', 'bpmnElement="b"', 'di-edge-target', 'e'],
    ]) {
      const issues = api.validateDiagram(api.parse(xml.replace(attr, bad)));
      assert.ok(issues.some(d => d.code === code && d.element_id === id), JSON.stringify(issues));
    }
  });
}
test('model report separates XSD failures from invalid graphical references', async () => {
  assert.equal((await validateModel(bpmn, { xml: '<wrong/>' })).checked, false);
  const report = await validateModel(bpmn, { xml: xml.replace('sourceElement="s"', 'sourceElement="a"') });
  assert.equal(report.schema.valid, true, JSON.stringify(report.schema));
  assert.equal(report.valid, false);
  assert.ok(report.diagnostics.some(d => d.code === 'di-endpoint'));
});
test('checks label metrics, bands, message visibility and DI references across planes', () => {
  const second = '<d:BPMNDiagram id="other"><d:BPMNPlane bpmnElement="p"><d:BPMNShape id="foreign" bpmnElement="a"><c:Bounds x="1" y="1" width="80" height="50"/></d:BPMNShape></d:BPMNPlane></d:BPMNDiagram>';
  const edited = xml.replace('</definitions>', second + '</definitions>')
    .replace('sourceElement="s"', 'sourceElement="foreign" messageVisibleKind="initiating"')
    .replace('id="s"', 'id="s" participantBandKind="top_initiating"')
    .replace('</d:BPMNShape>', '<d:BPMNLabel labelStyle="t"><c:Bounds x="1" y="0" width="-1" height="20"/></d:BPMNLabel></d:BPMNShape>');
  const codes = bpmn.validateDiagram(bpmn.parse(edited)).map(d => d.code);
  for (const rule of ['di-label-style', 'di-label-bounds', 'di-band', 'di-message-visibility', 'di-endpoint']) {
    assert.ok(codes.includes(rule), JSON.stringify(codes));
  }
});
