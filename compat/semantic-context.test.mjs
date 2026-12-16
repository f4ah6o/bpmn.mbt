import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, validateSemantics, createEditor, stringify } from '../dist/bindings/js.mjs';

function model(body) {
  return parse(`<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:self="urn:rules" targetNamespace="urn:rules">${body}</definitions>`);
}

test('semantic checks use edge references with local QNames and ignore foreign metadata', () => {
  const doc = model(`<process id="P">
    <extensionElements><ex:state xmlns:ex="urn:custom"><startEvent id="Ignored"/></ex:state></extensionElements>
    <startEvent id="Start"/><endEvent id="End"/>
    <sequenceFlow id="F" sourceRef="self:Start" targetRef="self:End"/>
  </process>`);
  assert.deepEqual(validateSemantics(doc), []);
  const editor = createEditor(doc);
  try {
    const before = stringify(editor.state());
    assert.deepEqual(editor.validateSemantics(), []);
    assert.equal(stringify(editor.state()), before);
    assert.equal(editor.state().canUndo, false);
  } finally {
    editor.dispose();
  }
});

test('one unbounded internal process may exchange messages with a separate pool (MIWG A.4.0)', () => {
  const doc = model(`<collaboration id="C">
    <participant id="External" processRef="Remote"/>
    <messageFlow id="Request" sourceRef="A" targetRef="B"/>
    <messageFlow id="Reply" sourceRef="B" targetRef="A"/>
  </collaboration>
  <process id="Local"><task id="A"/></process>
  <process id="Remote"><task id="B"/></process>`);
  assert.deepEqual(validateSemantics(doc), []);
});

test('event gateway with receive task and timer is valid', () => {
  const doc = model(`<process id="P">
    <eventBasedGateway id="G" instantiate="true"/><receiveTask id="R"/>
    <intermediateCatchEvent id="Timer"><timerEventDefinition/></intermediateCatchEvent>
    <sequenceFlow id="F" sourceRef="G" targetRef="R"/>
    <sequenceFlow id="T" sourceRef="G" targetRef="Timer"/>
    <endEvent id="E"/><sequenceFlow id="Z" sourceRef="Timer" targetRef="E"/>
  </process>`);
  assert.deepEqual(validateSemantics(doc), []);
});

test('invalid references, event semantics and event subprocess scope have distinct diagnostics', () => {
  const doc = model(`<process id="P">
    <task id="A" default="G"><incoming>F</incoming></task>
    <sequenceFlow id="F" sourceRef="A" targetRef="G"/>
    <subProcess id="G" triggeredByEvent="true"><startEvent id="S"/></subProcess>
    <boundaryEvent id="B" attachedToRef="A" cancelActivity="false"><errorEventDefinition/></boundaryEvent>
    <endEvent id="E"><timerEventDefinition/></endEvent>
  </process>`);
  const codes = validateSemantics(doc).map(d => d.element_id + ':' + d.code);
  for (const code of ['A:default-flow', 'A:sequence-reference', 'G:event-subprocess-flow',
    'S:subprocess-start', 'B:boundary-interrupting', 'E:event-trigger']) {
    assert.ok(codes.includes(code), code);
  }
});

test('only an expanded subprocess with matching border events permits these outer flows', () => {
  const body = `<process id="P">
    <task id="Before"/><subProcess id="Sub">
      <startEvent id="S"/><endEvent id="E"/>
      <sequenceFlow id="Internal" sourceRef="S" targetRef="E"/>
    </subProcess><task id="After"/>
    <sequenceFlow id="In" sourceRef="Before" targetRef="S"/>
    <sequenceFlow id="Out" sourceRef="E" targetRef="After"/>
  </process>
  <d:BPMNDiagram xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC">
    <d:BPMNPlane bpmnElement="P">
      <d:BPMNShape bpmnElement="Sub" isExpanded="true"><dc:Bounds x="100" y="50" width="200" height="100"/></d:BPMNShape>
      <d:BPMNShape bpmnElement="S"><dc:Bounds x="82" y="82" width="36" height="36"/></d:BPMNShape>
      <d:BPMNShape bpmnElement="E"><dc:Bounds x="282" y="82" width="36" height="36"/></d:BPMNShape>
    </d:BPMNPlane>
  </d:BPMNDiagram>`;
  assert.deepEqual(validateSemantics(model(body)), []);
  const errors = validateSemantics(model(body.replace('isExpanded="true"', 'isExpanded="false"')));
  assert.deepEqual(errors.map(d => d.code).sort(),
    ['end-outgoing', 'sequence-scope', 'sequence-scope', 'start-incoming']);
});
