import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const definitions = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="urn:semantic-rules">${body}</definitions>`;
const process = body => definitions(`<process id="P" isExecutable="true">${body}</process>`);
const flow = (id, source, target, body = '') => `<sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}">${body}</sequenceFlow>`;
const linear = `
  <startEvent id="Start"/><task id="Work"/><endEvent id="End"/>
  ${flow('StartToWork', 'Start', 'Work')}${flow('WorkToEnd', 'Work', 'End')}`;
const valid = process(linear);
const subprocess = crossFlow => process(`
  <startEvent id="Start"/>
  <subProcess id="Sub">
    <startEvent id="InnerStart"/><task id="InnerWork"/><endEvent id="InnerEnd"/>
    ${flow('InnerIn', 'InnerStart', 'InnerWork')}${flow('InnerOut', 'InnerWork', 'InnerEnd')}
  </subProcess>
  <task id="After"/><endEvent id="End"/>
  ${flow('ToSub', 'Start', 'Sub')}${flow('FromSub', 'Sub', 'After')}${flow('ToEnd', 'After', 'End')}${crossFlow}`);

const cases = [
  {
    code: 'start-incoming',
    element_id: 'Start',
    xml: process(linear + flow('Return', 'Work', 'Start')),
  },
  {
    code: 'end-outgoing',
    element_id: 'End',
    xml: process(linear + flow('Again', 'End', 'Work')),
  },
  {
    code: 'sequence-scope',
    element_id: 'CrossOut',
    xml: subprocess(flow('CrossOut', 'InnerWork', 'After')),
  },
  {
    code: 'sequence-scope',
    element_id: 'CrossIn',
    xml: subprocess(flow('CrossIn', 'After', 'InnerWork')),
  },
  {
    code: 'message-same-participant',
    element_id: 'Message',
    xml: definitions(`
      <process id="P" isExecutable="true">
        <startEvent id="Start"/><userTask id="First"/><userTask id="Second"/><endEvent id="End"/>
        ${flow('StartToFirst', 'Start', 'First')}${flow('FirstToSecond', 'First', 'Second')}${flow('SecondToEnd', 'Second', 'End')}
      </process>
      <collaboration id="C">
        <participant id="Pool" processRef="P"/>
        <messageFlow id="Message" sourceRef="First" targetRef="Second"/>
      </collaboration>`),
  },
  {
    code: 'boundary-host',
    element_id: 'Boundary',
    xml: process(`
      <startEvent id="Start"/><parallelGateway id="Gateway"/><task id="Work"/><endEvent id="End"/>
      <boundaryEvent id="Boundary" attachedToRef="Gateway"><timerEventDefinition><timeDuration>PT1M</timeDuration></timerEventDefinition></boundaryEvent>
      ${flow('In', 'Start', 'Gateway')}${flow('Next', 'Gateway', 'Work')}${flow('Split', 'Gateway', 'End')}${flow('Done', 'Work', 'End')}${flow('Timeout', 'Boundary', 'End')}`),
  },
  {
    code: 'gateway-direction',
    element_id: 'Gateway',
    xml: process(`
      <startEvent id="StartA"/><startEvent id="StartB"/><exclusiveGateway id="Gateway" gatewayDirection="Diverging"/>
      <task id="A"/><task id="B"/><endEvent id="End"/>
      ${flow('InA', 'StartA', 'Gateway')}${flow('InB', 'StartB', 'Gateway')}
      ${flow('OutA', 'Gateway', 'A')}${flow('OutB', 'Gateway', 'B')}
      ${flow('DoneA', 'A', 'End')}${flow('DoneB', 'B', 'End')}`),
  },
  {
    code: 'event-gateway-target',
    element_id: 'EventGateway',
    xml: process(`
      <startEvent id="Start"/><eventBasedGateway id="EventGateway"/>
      <intermediateCatchEvent id="Wait"><timerEventDefinition><timeDuration>PT1M</timeDuration></timerEventDefinition></intermediateCatchEvent><task id="Work"/><endEvent id="End"/>
      ${flow('In', 'Start', 'EventGateway')}${flow('GoodTarget', 'EventGateway', 'Wait')}
      ${flow('BadTarget', 'EventGateway', 'Work')}${flow('Done', 'Wait', 'End')}`),
  },
  {
    code: 'conditional-flow-source',
    element_id: 'Conditional',
    xml: process(`
      <startEvent id="Start"/><parallelGateway id="Fork"/><task id="A"/><task id="B"/><parallelGateway id="Join"/><endEvent id="End"/>
      ${flow('In', 'Start', 'Fork')}
      ${flow('Conditional', 'Fork', 'A', '<conditionExpression xsi:type="bpmn:tFormalExpression">true</conditionExpression>')}
      ${flow('ToB', 'Fork', 'B')}${flow('FromA', 'A', 'Join')}${flow('FromB', 'B', 'Join')}${flow('Out', 'Join', 'End')}`),
  },
  {
    code: 'lane-scope',
    element_id: 'Lane',
    xml: definitions(`
      <process id="P" isExecutable="true">
        <laneSet><lane id="Lane"><flowNodeRef>Foreign</flowNodeRef></lane></laneSet>
        ${linear}
      </process>
      <process id="Other"><task id="Foreign"/></process>`),
  },
];

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`valid linear flow without explicit incoming or outgoing records · ${backend}`, () => {
    assert.deepEqual(api.validateSemantics({ xml: valid }), []);
  });
  for (const { code, element_id, xml } of cases) {
    test(`${code}: ${element_id} · ${backend}`, () => {
      const findings = api.validateSemantics({ xml })
        .map(({ code, severity, element_id }) => ({ code, severity, element_id }));
      assert.deepEqual(findings, [{ code, severity: 'error', element_id }]);
    });
  }
}
