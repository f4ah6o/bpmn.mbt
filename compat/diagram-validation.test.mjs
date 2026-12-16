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

const shape = (id, ref) => `<d:BPMNShape id="${id}" bpmnElement="${ref}">
  <c:Bounds x="220" y="1" width="80" height="50"/></d:BPMNShape>`;
const edge = (id, ref, source, target) => `<d:BPMNEdge id="${id}" ${ref ? 'bpmnElement="' + ref + '"' : ''}
  sourceElement="${source}" targetElement="${target}">
  <i:waypoint x="81" y="26"/><i:waypoint x="120" y="26"/></d:BPMNEdge>`;
const withSymbols = (base, symbols) => base.replace('</d:BPMNPlane>', symbols + '</d:BPMNPlane>');
const other = '<process id="other"><task id="x"/><task id="y"/><sequenceFlow id="z" sourceRef="x" targetRef="y"/></process>';

for (const [name, api] of Object.entries({ js: bpmn, wasm })) {
  const check = source => api.validateDiagram(api.parse(source));
  const errors = (source, code) => check(source).filter(d => d.code === code).map(d => d.element_id);

  test(name + ' checks local semantic endpoints even on the same plane', () => {
    const wrong = xml.replace('sourceElement="s" targetElement="t"', 'sourceElement="t" targetElement="s"');
    assert.deepEqual(errors(wrong, 'di-endpoint-reference'), ['e', 'e']);
    const repeat = withSymbols(xml.replace('sourceElement="s"', 'sourceElement="second"'), shape('second', 'a'));
    assert.deepEqual(check(repeat), []);
    assert.deepEqual(check(xml.replace('sourceElement="s" targetElement="t"', '')), []);
    const omitted = xml.replace('targetElement="t"', '').replace(/<d:BPMNShape id="t".*?<\/d:BPMNShape>/, '');
    assert.deepEqual(errors(omitted, 'di-endpoint-missing'), ['e']);
    const otherView = '<d:BPMNDiagram><d:BPMNPlane bpmnElement="p">' + shape('remote', 'b') +
      '</d:BPMNPlane></d:BPMNDiagram>';
    assert.deepEqual(errors(omitted.replace('</definitions>', otherView + '</definitions>'), 'di-endpoint-missing'), ['e']);
    const qualified = xml.replace('<definitions ', '<definitions xmlns:m="urn:test" ')
      .replace('sourceRef="a"', 'sourceRef="m:a"').replace('sourceElement="s"', 'sourceElement="m:s"');
    assert.deepEqual(check(qualified), []);
  });

  test(name + ' scopes planes through participants, message endpoints and recursive call activities', () => {
    const source = xml.replace('<process id="p">', other + '<process id="p">');
    const mixed = withSymbols(source, shape('u', 'x') + shape('v', 'y') + edge('w', 'z', 'u', 'v'));
    assert.deepEqual(errors(mixed, 'di-plane-scope'), ['u', 'v', 'w']);
    const collaboration = mixed.replace('id="plane" bpmnElement="p"', 'id="plane" bpmnElement="col"')
      .replace('<d:BPMNDiagram', '<collaboration id="col"><participant id="pool" processRef="p"/>' +
        '<messageFlow id="m" sourceRef="a" targetRef="x"/></collaboration><d:BPMNDiagram');
    assert.deepEqual(check(collaboration), []);
    assert.deepEqual(check(mixed
      .replace('<task id="a"/>', '<callActivity id="a" calledElement="other"/>')
      .replace('<task id="x"/>', '<callActivity id="x" calledElement="p"/>')), []);
    assert.deepEqual(check(mixed.replace(' bpmnElement="p"', '')), []);
  });

  test(name + ' handles nonvisual IO, alternate data sources and graphical data associations', () => {
    const data = xml.replace('<task id="a"/>', `<task id="a">
      <ioSpecification><dataInput id="in"/><dataOutput id="out"/><inputSet/><outputSet/></ioSpecification>
      <dataInputAssociation id="read"><sourceRef>d1</sourceRef><sourceRef>d2</sourceRef><targetRef>in</targetRef></dataInputAssociation>
      <dataOutputAssociation id="write"><sourceRef>out</sourceRef><targetRef>d1</targetRef></dataOutputAssociation>
      </task><dataObject id="data"/><dataObjectReference id="d1" dataObjectRef="data"/>
      <dataObjectReference id="d2" dataObjectRef="data"/>`);
    const valid = withSymbols(data, shape('first', 'd1') + shape('second', 'd2') +
      edge('input', 'read', 'second', 's') + edge('output', 'write', 's', 'first') +
      edge('graphical', null, 'e', 'first'));
    assert.deepEqual(check(valid), []);
    assert.deepEqual(errors(valid.replace('sourceElement="second"', 'sourceElement="t"'), 'di-endpoint-reference'), ['input']);
    assert.deepEqual(errors(valid.replace('sourceElement="e" targetElement="first"', 'sourceElement="e" targetElement="s"'), 'di-edge-target'), ['graphical']);
  });

  test(name + ' requires a band to depict a participant of the referenced activity', () => {
    const notation = readFileSync(new URL('./fixtures/notation.bpmn', import.meta.url), 'utf8');
    assert.deepEqual(check(notation), []);
    const wrong = notation.replace('<bpmn:participant id="Band0"', '<bpmn:participant id="extra"/><bpmn:participant id="Band0"')
      .replace('bpmnElement="Band0"', 'bpmnElement="extra"');
    assert.deepEqual(errors(wrong, 'di-band'), ['BandShape0']);
  });
}

for (const [name, api] of Object.entries({ js: bpmn, wasm })) {
  test(name + ' accepts pool projections and association ends on a sequence flow', () => {
    const source = xml.replace('<process id="p">', other + '<process id="p">')
      .replace('</process>\n <d:BPMNDiagram', '<textAnnotation id="note"/>' +
        '<association id="assoc" sourceRef="note" targetRef="f"/></process>' +
        '<collaboration id="c"><participant id="first" processRef="p"/>' +
        '<participant id="second" processRef="other"/>' +
        '<messageFlow id="message" sourceRef="a" targetRef="x"/></collaboration><d:BPMNDiagram')
      .replace('id="plane" bpmnElement="p"', 'id="plane" bpmnElement="c"');
    const valid = withSymbols(source, shape('pool', 'second') + shape('label', 'note') +
      edge('m', 'message', 's', 'pool') + edge('link', 'assoc', 'label', 'e'));
    const check = text => api.validateDiagram(api.parse(text));
    assert.deepEqual(check(valid), []);
    assert.deepEqual(check(valid.replace('targetElement="pool"', '')), []);
    const wrong = valid.replace('targetElement="pool"', 'targetElement="s"');
    assert.ok(check(wrong).some(d => d.element_id === 'm' && d.code === 'di-endpoint-reference'));
  });
}
