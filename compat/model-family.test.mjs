import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const fixture = (process = '', roots = '') => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
 xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:v="urn:vendor" targetNamespace="urn:families">
 <process id="P">${process}</process><collaboration id="C"/>${roots}
 <d:BPMNDiagram id="Dp"><d:BPMNPlane id="PlaneP" bpmnElement="P"/></d:BPMNDiagram>
 <d:BPMNDiagram id="Dc"><d:BPMNPlane id="PlaneC" bpmnElement="C"/></d:BPMNDiagram></definitions>`;
async function validate(xml) {
  const { valid, errors } = await validateSchema({ xml });
  assert.ok(valid, JSON.stringify(errors));
  const { warnings } = await new BpmnModdle().fromXML(xml);
  assert.deepEqual(warnings, []);
}
const set = (id, definitionType, value) => ({ type: 'setEventDefinition', id, definitionType, value });
const change = (id, elementType) => ({ type: 'replaceElement', id, elementType });

for (const [backend, api] of [['JS', bpmn], ['Wasm', wasm]]) {
  test('conversation lifecycle, ordering and group categories · ' + backend, async () => {
    const editor = api.createEditor(api.parse(fixture()));
    try {
      const create = (id, elementType, x) => editor.apply({ type: 'create', id, parent: 'C',
        elementType, name: id + ' title', x, y: 30 }, 'Dc');
      create('Chat', 'Conversation', 420);
      create('Pool', 'Participant', 0);
      editor.apply({ type: 'connect', id: 'Link', source: 'Pool', target: 'Chat', elementType: 'ConversationLink' }, 'Dc');
      create('Other', 'SubConversation', 530);
      create('Frame', 'Group', 370);
      editor.apply({ type: 'setName', id: 'Frame', name: 'Updated' });
      assert.equal(editor.draw('Dc').shapes.find(shape => shape.id === 'Frame').label, 'Updated');
      editor.apply(change('Chat', 'CallConversation'));
      editor.apply({ type: 'reconnect', id: 'Link', source: 'Pool', target: 'Other' }, 'Dc');
      await validate(editor.state().xml);
      const before = editor.state().xml;
      editor.apply({ type: 'delete', id: 'Other' });
      assert.equal(editor.state().model.elements.some(e => e.id === 'Link'), false);
      assert.equal(editor.draw('Dc').edges.length, 0);
      await validate(editor.state().xml);
      assert.equal(editor.undo().xml, before);
    } finally { editor.dispose(); }
  });

  test('reject incompatible morphs and retain references and extensions · ' + backend, async () => {
    const editor = api.createEditor(api.parse(fixture(`
      <exclusiveGateway id="G" default="F"><extensionElements><v:info value="keep"/></extensionElements></exclusiveGateway>
      <sequenceFlow id="F" sourceRef="G" targetRef="T"/>
      <task id="T"/><transaction id="Tx"><task id="Child"/></transaction>
      <adHocSubProcess id="Sub"><completionCondition>done</completionCondition></adHocSubProcess>`)));
    try {
      const before = editor.state().xml;
      for (const cmd of [change('G', 'ParallelGateway'), change('G', 'Task'), change('Sub', 'SubProcess')]) {
        assert.throws(() => editor.apply(cmd));
        assert.equal(editor.state().xml, before);
      }
      editor.apply(change('G', 'InclusiveGateway'));
      editor.apply(change('Tx', 'SubProcess'));
      const state = editor.state();
      assert.match(state.xml, /value="keep"/);
      assert.match(state.xml, /default="F"/);
      assert.match(state.xml, /id="Child"/);
      await validate(state.xml);
    } finally { editor.dispose(); }
  });

  test('validated inline triggers with reference types, expressions and undo · ' + backend, async () => {
    const editor = api.createEditor(api.parse(fixture(`
      <startEvent id="S"/><endEvent id="E"/><intermediateCatchEvent id="C1"/>
      <intermediateCatchEvent id="C2"/><intermediateThrowEvent id="T1"/>
      <intermediateThrowEvent id="T2"/><endEvent id="E2"/>
      <transaction id="Tx"><endEvent id="Cancel"/></transaction>
      <task id="A"/><boundaryEvent id="B" attachedToRef="A"/>`,
      '<message id="M"/><signal id="Signal"/><error id="Error"/><escalation id="Esc"/>')));
    try {
      for (const cmd of [set('S', 'TerminateEventDefinition'), set('C1', 'TimerEventDefinition', ''),
        set('C2', 'SignalEventDefinition', 'M'), set('E', 'CancelEventDefinition'),
        set('S', 'ErrorEventDefinition'), set('A', 'TimerEventDefinition', 'PT1H')]) {
        assert.throws(() => editor.apply(cmd));
      }
      assert.equal(editor.state().canUndo, false);
      editor.applyBatch([
        set('S', 'ConditionalEventDefinition', 'x < 1'), set('E', 'TerminateEventDefinition'),
        set('C1', 'MessageEventDefinition', 'M'), set('C2', 'SignalEventDefinition', 'Signal'),
        set('T1', 'LinkEventDefinition', 'Back'), set('T2', 'CompensateEventDefinition', 'A'),
        set('E2', 'EscalationEventDefinition', 'Esc'), set('Cancel', 'CancelEventDefinition'),
        set('B', 'ErrorEventDefinition', 'Error'),
      ]);
      const xml = editor.state().xml;
      assert.throws(() => editor.apply(set('C1', 'TimerEventDefinition', 'PT10M')));
      assert.equal(editor.state().xml, xml);
      await validate(xml);
      assert.equal(editor.undo().canUndo, false);
      assert.equal(editor.redo().xml, xml);
    } finally { editor.dispose(); }
  });

  test('event morphs preserve valid triggers and reject unsafe changes · ' + backend, async () => {
    const editor = api.createEditor(api.parse(fixture(`
      <startEvent id="S"><timerEventDefinition><timeDuration>PT5M</timeDuration></timerEventDefinition></startEvent>
      <intermediateCatchEvent id="Catch"><messageEventDefinition/></intermediateCatchEvent>
      <sequenceFlow id="F" sourceRef="S" targetRef="Catch"/>
      <subProcess id="Sub"><startEvent id="Child"/></subProcess>
      <endEvent id="End"><terminateEventDefinition/></endEvent>`)));
    try {
      const original = editor.state().xml;
      assert.throws(() => editor.apply(change('Catch', 'StartEvent')));
      assert.throws(() => editor.apply(change('End', 'IntermediateThrowEvent')));
      assert.throws(() => editor.apply(set('Child', 'TimerEventDefinition', 'PT5M')));
      assert.equal(editor.state().xml, original);
      editor.applyBatch([change('S', 'IntermediateCatchEvent'), set('S', 'TimerEventDefinition', 'PT30M')]);
      const state = editor.state();
      assert.equal(state.model.elements.find(e => e.id === 'S').type_name, 'bpmn:IntermediateCatchEvent');
      assert.match(state.xml, /PT30M/);
      assert.doesNotMatch(state.xml, /PT5M/);
      await validate(state.xml);
      assert.equal(editor.undo().xml, original);
    } finally { editor.dispose(); }
  });
}
