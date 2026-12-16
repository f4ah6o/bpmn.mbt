import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xmlDocument = (root, body) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" targetNamespace="urn:model-elements">
  ${body}
  <bpmndi:BPMNDiagram id="Diagram"><bpmndi:BPMNPlane id="Plane" bpmnElement="${root}"/></bpmndi:BPMNDiagram>
</definitions>`;
const processDocument = (body, id = 'Process') => xmlDocument(id, `<process id="${id}">${body}</process>`);
const roundtrip = async (api, state) => {
  const { valid, errors } = await validateSchema({ xml: state.xml });
  assert.ok(valid, JSON.stringify(errors));
  const { elementsById, warnings } = await new BpmnModdle().fromXML(api.stringifyInteroperable(state));
  assert.deepEqual(warnings, []);
  return elementsById;
};
const assertHistory = (editor, before, after) => {
  assert.equal(editor.undo().xml, before.xml);
  assert.equal(editor.redo().xml, after.xml);
};
const positions = (editor, expected) => {
  const shapes = new Map(editor.draw().shapes.map((shape) => [shape.id, shape.bounds]));
  for (const [id, x, y] of expected) {
    assert.equal(shapes.get(id)?.x, x);
    assert.equal(shapes.get(id)?.y, y);
  }
};

for (const [target, api] of [['js', bpmn], ['wasm-gc', wasm]]) {
  test(target + ' creates process gateways, subprocess variants and groups', async () => {
    const editor = api.createEditor(api.parse(processDocument('')));
    try {
      const before = editor.state();
      const created = editor.applyBatch([
        { type: 'create', elementType: 'ComplexGateway', id: 'Complex', parent: 'Process', x: 100, y: 100 },
        { type: 'create', elementType: 'Transaction', id: 'Tx', parent: 'Process', x: 220, y: 100 },
        { type: 'create', elementType: 'AdHocSubProcess', id: 'AdHoc', parent: 'Process', x: 420, y: 100 },
        { type: 'create', elementType: 'Group', id: 'Grouped', parent: 'Process', x: 620, y: 80 },
      ]);
      const byId = await roundtrip(api, created);
      assert.equal(byId.Complex.$type, 'bpmn:ComplexGateway');
      assert.equal(byId.Tx.$type, 'bpmn:Transaction');
      assert.equal(byId.AdHoc.$type, 'bpmn:AdHocSubProcess');
      assert.equal(byId.Grouped.$type, 'bpmn:Group');
      for (const id of ['Complex', 'Tx', 'AdHoc', 'Grouped']) assert.equal(byId[id].$parent, byId.Process);
      positions(editor, [['Complex', 100, 100], ['Tx', 220, 100], ['AdHoc', 420, 100], ['Grouped', 620, 80]]);
      assertHistory(editor, before, created);
    } finally {
      editor.dispose();
    }
  });

  test(target + ' creates conversation elements in a collaboration', async () => {
    const xml = xmlDocument('Collaboration', '<collaboration id="Collaboration"/>');
    const editor = api.createEditor(api.parse(xml));
    try {
      const before = editor.state();
      const created = editor.applyBatch([
        { type: 'create', elementType: 'Conversation', id: 'Conversation', parent: 'Collaboration', x: 100, y: 100 },
        { type: 'create', elementType: 'SubConversation', id: 'SubConversation', parent: 'Collaboration', x: 260, y: 100 },
        { type: 'create', elementType: 'CallConversation', id: 'CallConversation', parent: 'Collaboration', x: 420, y: 100 },
      ]);
      const byId = await roundtrip(api, created);
      assert.equal(byId.Conversation.$type, 'bpmn:Conversation');
      assert.equal(byId.SubConversation.$type, 'bpmn:SubConversation');
      assert.equal(byId.CallConversation.$type, 'bpmn:CallConversation');
      for (const id of ['Conversation', 'SubConversation', 'CallConversation']) assert.equal(byId[id].$parent, byId.Collaboration);
      positions(editor, [['Conversation', 100, 100], ['SubConversation', 260, 100], ['CallConversation', 420, 100]]);
      assertHistory(editor, before, created);
    } finally {
      editor.dispose();
    }
  });

  test(target + ' replaces an exclusive gateway with a parallel gateway and undoes it', async () => {
    const xml = processDocument(`
      <startEvent id="Start"><outgoing>ToDecision</outgoing></startEvent>
      <exclusiveGateway id="Decision"><incoming>ToDecision</incoming><outgoing>ToEnd</outgoing></exclusiveGateway>
      <endEvent id="End"><incoming>ToEnd</incoming></endEvent>
      <sequenceFlow id="ToDecision" sourceRef="Start" targetRef="Decision"/>
      <sequenceFlow id="ToEnd" sourceRef="Decision" targetRef="End"/>`);
    const editor = api.createEditor(api.parse(xml));
    try {
      const before = editor.state();
      const after = editor.apply({ type: 'replaceElement', id: 'Decision', elementType: 'ParallelGateway' });
      const byId = await roundtrip(api, after);
      assert.equal(byId.Decision.$type, 'bpmn:ParallelGateway');
      assert.deepEqual(byId.Decision.incoming, [byId.ToDecision]);
      assert.deepEqual(byId.Decision.outgoing, [byId.ToEnd]);
      assert.equal(byId.ToDecision.targetRef, byId.Decision);
      assert.equal(byId.ToEnd.sourceRef, byId.Decision);
      assertHistory(editor, before, after);
    } finally {
      editor.dispose();
    }
  });

  test(target + ' sets a timer event definition on a start event', async () => {
    const editor = api.createEditor(api.parse(processDocument('<startEvent id="Start"/>')));
    try {
      const before = editor.state();
      const after = editor.apply({ type: 'setEventDefinition', id: 'Start', definitionType: 'TimerEventDefinition', value: 'PT1H' });
      const byId = await roundtrip(api, after);
      assert.equal(byId.Start.eventDefinitions?.length, 1);
      const definition = byId.Start.eventDefinitions[0];
      assert.equal(definition.$type, 'bpmn:TimerEventDefinition');
      assert.equal(definition.timeDuration?.body, 'PT1H');
      assertHistory(editor, before, after);
    } finally {
      editor.dispose();
    }
  });
}
