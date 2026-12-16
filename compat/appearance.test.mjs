import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const shape = (id, model, x, y, size, flags = '') =>
  `<d:BPMNShape id="${id}" bpmnElement="${model}" ${flags}><c:Bounds x="${x}" y="${y}" width="${size}" height="${size}"/></d:BPMNShape>`;
const doc = (shapes, elements = '<task id="Work"/>') => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
 xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:c="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:appearance">
 <process id="P">${elements}</process>
 <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">${shapes}</d:BPMNPlane></d:BPMNDiagram></definitions>`;
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test(runtime + ' §12.2.3.3 checks DI recommendations separately from validity', async () => {
    const xml = doc(shape('Box', 'Work', 0, 0, 100,
      'isHorizontal="false" isExpanded="false" isMarkerVisible="true" isMessageVisible="false"'));
    const model = api.parse(xml);
    const editor = api.createEditor(model);
    try {
      const issues = api.validateAppearance(model);
      assert.deepEqual(editor.validateAppearance(), issues);
      assert.deepEqual(issues.map(d => d.code).sort(), ['appearance-envelope', 'appearance-expansion', 'appearance-marker', 'appearance-orientation']);
      assert.ok(issues.every(d => d.severity === 'warning' && d.element_id === 'Box'));
      const normal = await validateModel(api, { xml });
      const result = await validateModel(api, { xml }, { appearance: true, imports: {} });
      assert.equal(normal.valid, true);
      assert.deepEqual(normal.diagnostics, []);
      assert.equal(result.valid, true);
      assert.deepEqual(result.diagnostics.map(d => d.code), issues.map(d => d.code));
    } finally { editor.dispose(); }
  });

  test(runtime + ' §10.5.4 check boundary placement for each host representation', () => {
    const host = shape('A', 'Work', 20, 20, 100);
    const check = (views, x, y) => api.validateAppearance({ xml: doc(views + shape('B', 'Alarm', x, y, 30),
      '<task id="Work"/><boundaryEvent id="Alarm" attachedToRef="Work"><timerEventDefinition/></boundaryEvent>') }).map(d => d.code);
    assert.deepEqual(check(host, 60, 105), []);
    assert.deepEqual(check(host, 50, 50), ['appearance-boundary']);
    assert.deepEqual(check(host, 180, 105), ['appearance-boundary']);
    assert.deepEqual(check('', 60, 105), ['appearance-host']);
    assert.deepEqual(check(host + shape('A2', 'Work', 150, 20, 100), 180, 105), []);
  });

  test(runtime + ' §12.2.3.4 participant band edge follows owning frame', () => {
    const xml = doc(shape('Act', 'T', 30, 10, 100) + shape('Band', 'A', 30, 10, 100,
      'participantBandKind="top_initiating" choreographyActivityShape="Act" isMessageVisible="true"'),
      '<participant id="A"/><participant id="B"/><choreographyTask id="T" initiatingParticipantRef="A"><participantRef>A</participantRef><participantRef>B</participantRef></choreographyTask>')
      .replace('<process ', '<choreography ').replace('</process>', '</choreography>').replace('height="100"/></d:BPMNShape></d:BPMNPlane>', 'height="20"/></d:BPMNShape></d:BPMNPlane>');
    assert.deepEqual(api.validateAppearance({ xml }), []);
    assert.deepEqual(api.validateAppearance({ xml: xml.replace('top_initiating', 'bottom_initiating') }).map(d => d.code), ['appearance-band']);
  });
}
