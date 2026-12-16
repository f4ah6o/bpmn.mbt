import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

test('parallel multiple transitions, shared inline definitions and extension safety', async () => {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    <process id="P">
      <startEvent id="A"><timerEventDefinition id="Timer"><timeDuration>PT1H</timeDuration></timerEventDefinition></startEvent>
      <startEvent id="B"><eventDefinitionRef>Timer</eventDefinitionRef></startEvent>
      <startEvent id="C"><messageEventDefinition><extensionElements><custom xmlns="urn:foreign"/></extensionElements></messageEventDefinition></startEvent>
    </process></definitions>`;
  const ed = bpmn.createEditor(bpmn.parse(xml));
  const edit = (id, action, opts = {}) => ed.apply({ type: 'editEventDefinition', id, action, ...opts });
  try {
    for (const id of ['A', 'C']) assert.throws(() => edit(id, 'clear'));
    assert.equal(ed.state().canUndo, false);
    const state = edit('A', 'add', {definitionType: 'SignalEventDefinition', parallelMultiple: true});
    assert.match(state.xml, /parallelMultiple="true"/);
    assert.deepEqual((await validateSchema(state)).errors, []);
    assert.throws(() => edit('A', 'remove', {index: -1}));
    assert.throws(() => edit('A', 'remove', {index: 0.2}));
    assert.throws(() => edit('A', 'add', {definitionType:'TimerEventDefinition',timerKind:'bogus',value:'x'}));
    assert.equal(ed.state().xml, state.xml);
    const single = edit('A', 'remove', {index:1});
    assert.doesNotMatch(single.xml, /parallelMultiple/);
    edit('B', 'clear');
    assert.doesNotMatch(edit('A', 'clear').xml, /timerEventDefinition/);
  } finally { ed.dispose(); }
});

test('inline and root references maintain XSD order across replacement and undo', async () => {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    <signalEventDefinition id="S"/>
    <process id="P">
      <startEvent id="E"/>
      <task id="A"/>
      <boundaryEvent id="B" attachedToRef="A"><compensateEventDefinition/></boundaryEvent>
    </process></definitions>`;
  const ed = bpmn.createEditor(bpmn.parse(xml));
  const edit = (action, opts = {}) => ed.apply({type:'editEventDefinition', id:'E', action, ...opts});
  try {
    assert.throws(() => edit('clear', {id:'B'}));
    assert.throws(() => edit('add', {ref:'A'}));
    const reference = edit('add', {ref:'S'});
    const date = edit('add', {definitionType:'TimerEventDefinition', timerKind:'timeDate', value:'2027-01-01'});
    assert.match(date.xml, /timeDate[^>]*>2027-01-01<.*eventDefinitionRef[^>]*>S</s);
    assert.deepEqual((await validateSchema(date)).errors, []);
    const cycle = edit('replace', {index:0, definitionType:'TimerEventDefinition', timerKind:'timeCycle', value:'R3/PT1H'});
    assert.match(cycle.xml, /timeCycle[^>]*>R3\/PT1H</);
    assert.equal(ed.undo().xml, date.xml);
    assert.equal(ed.undo().xml, reference.xml);
    assert.equal(ed.redo().xml, date.xml);
    const removed = edit('clear');
    assert.doesNotMatch(removed.xml, /timeDate|eventDefinitionRef/);
    assert.match(removed.xml, /signalEventDefinition/);
  } finally { ed.dispose(); }
});
