import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const definitions = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="urn:semantic-advanced">${body}</definitions>`;
const process = body => definitions(`<process id="P" isExecutable="true">${body}</process>`);
const flow = (id, source, target) => `<sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}"/>`;
const receive = instantiate => process(`
  <startEvent id="Start"/><task id="Prepare"/><receiveTask id="Receive" instantiate="${instantiate}"/><endEvent id="End"/>
  ${flow('StartToPrepare', 'Start', 'Prepare')}${flow('PrepareToReceive', 'Prepare', 'Receive')}${flow('ReceiveToEnd', 'Receive', 'End')}`);
const links = catches => process(`
  <startEvent id="Start"/>
  <intermediateThrowEvent id="Throw"><linkEventDefinition id="ThrowLink" name="Handoff"/></intermediateThrowEvent>
  ${catches.map(([id, name]) => `<intermediateCatchEvent id="${id}"><linkEventDefinition id="${id}Link" name="${name}"/></intermediateCatchEvent>`).join('')}
  <endEvent id="End"/>
  ${flow('StartToThrow', 'Start', 'Throw')}${catches.map(([id]) => flow(`${id}ToEnd`, id, 'End')).join('')}`);
const duration = '<timeDuration xsi:type="bpmn:tFormalExpression">PT10M</timeDuration>';
const cycle = '<timeCycle xsi:type="bpmn:tFormalExpression">R3/PT5M</timeCycle>';
const timer = definition => process(`
  <startEvent id="Start"/>
  <intermediateCatchEvent id="Timer"><timerEventDefinition id="TimerDefinition">${definition}</timerEventDefinition></intermediateCatchEvent>
  <endEvent id="End"/>
  ${flow('StartToTimer', 'Start', 'Timer')}${flow('TimerToEnd', 'Timer', 'End')}`);
const compensation = marker => process(`
  <startEvent id="Start"/><task id="Work"/><endEvent id="End"/>
  <boundaryEvent id="CompensationBoundary" attachedToRef="Work"><compensateEventDefinition id="CompensationDefinition"/></boundaryEvent>
  <task id="CompensationHandler"${marker}/>
  ${flow('StartToWork', 'Start', 'Work')}${flow('WorkToEnd', 'Work', 'End')}
  <association id="CompensationAssociation" sourceRef="CompensationBoundary" targetRef="CompensationHandler" associationDirection="One"/>`);
const adHoc = inner => process(`
  <startEvent id="Start"/><adHocSubProcess id="AdHoc">${inner}</adHocSubProcess><endEvent id="End"/>
  ${flow('StartToAdHoc', 'Start', 'AdHoc')}${flow('AdHocToEnd', 'AdHoc', 'End')}`);
const eventGateway = (instantiate, start) => process(`
  ${start ? '<startEvent id="Start"/>' : ''}
  <eventBasedGateway id="EventGateway" eventGatewayType="Parallel" instantiate="${instantiate}"/>
  <receiveTask id="WaitFirst"/><receiveTask id="WaitSecond"/><endEvent id="End"/>
  ${start ? flow('StartToGateway', 'Start', 'EventGateway') : ''}
  ${flow('GatewayToFirst', 'EventGateway', 'WaitFirst')}${flow('GatewayToSecond', 'EventGateway', 'WaitSecond')}
  ${flow('FirstToEnd', 'WaitFirst', 'End')}${flow('SecondToEnd', 'WaitSecond', 'End')}`);

const legalLink = links([['Catch', 'Handoff']]);
const legalAdHoc = adHoc('<task id="InnerWork"/>');
const cases = [
  {
    code: 'receive-task-instantiate',
    name: 'incoming flow',
    invalid: receive('true'),
    legal: receive('false'),
  },
  {
    code: 'link-pair',
    name: 'no matching catch',
    invalid: links([['Catch', 'Other']]),
    legal: legalLink,
  },
  {
    code: 'link-pair',
    name: 'multiple matching catches',
    invalid: links([['FirstCatch', 'Handoff'], ['SecondCatch', 'Handoff']]),
    legal: legalLink,
  },
  {
    code: 'timer-choice',
    name: 'cycle and duration',
    invalid: timer(cycle + duration),
    legal: timer(duration),
  },
  {
    code: 'compensation-target',
    name: 'plain target task',
    invalid: compensation(''),
    legal: compensation(' isForCompensation="true"'),
  },
  {
    code: 'adhoc-member',
    name: 'start event',
    invalid: adHoc(`<startEvent id="InnerStart"/><task id="InnerWork"/>${flow('InnerStartToWork', 'InnerStart', 'InnerWork')}`),
    legal: legalAdHoc,
  },
  {
    code: 'adhoc-member',
    name: 'end event',
    invalid: adHoc(`<task id="InnerWork"/><endEvent id="InnerEnd"/>${flow('InnerWorkToEnd', 'InnerWork', 'InnerEnd')}`),
    legal: legalAdHoc,
  },
  {
    code: 'event-gateway-type',
    name: 'parallel without instantiation',
    invalid: eventGateway('false', true),
    legal: eventGateway('true', false),
  },
];

const codes = (api, xml) => api.validateSemantics({ xml }).map(d => d.code);
for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const { code, name, invalid, legal } of cases) {
    test(`${code}: ${name} · ${backend}`, () => {
      assert.ok(codes(api, invalid).includes(code), code);
    });
    test(`${code}: ${name} legal counterpart · ${backend}`, () => {
      assert.deepEqual(codes(api, legal), []);
    });
  }
}

const io = inputs => {
  const refs = [...inputs.matchAll(/<dataInput id="([^"]+)"/g)].map(([, id]) => `<dataInputRefs>${id}</dataInputRefs>`);
  return `<ioSpecification>${inputs}<inputSet>${refs.join('')}</inputSet><outputSet/></ioSpecification>`;
};
const task = body => process(`<task id="Work">${body}</task>`);
const instantiation = ref => process(`
  <startEvent id="Start"><eventDefinitionRef xmlns:ext="urn:elsewhere">${ref}</eventDefinitionRef></startEvent>
  <endEvent id="End"/>${flow('Flow', 'Start', 'End')}`);
const cancel = id => `<boundaryEvent id="${id}" attachedToRef="Tx"><cancelEventDefinition/></boundaryEvent>
  ${flow(id + 'Out', id, 'After')}`;
const transaction = extra => process(`
  <transaction id="Tx">
    <startEvent id="Start"/><endEvent id="End"><cancelEventDefinition/></endEvent>
    ${flow('Cancel', 'Start', 'End')}
  </transaction>
  <task id="After"/>${cancel('A')}${extra}`);
const call = collection => definitions(`
  <process id="Callee">${io('<dataInput id="Input" isCollection="true"/>')}</process>
  <process id="Caller" isExecutable="true">
    <callActivity id="Call" calledElement="Callee">${io(`<dataInput id="Actual" isCollection="${collection}"/>`)}</callActivity>
  </process>`);
const loop = (collection, ref = 'Items') => process(`<task id="Work">
  ${io(`<dataInput id="Items" isCollection="${collection}"/>`)}
  <multiInstanceLoopCharacteristics><loopDataInputRef>${ref}</loopDataInputRef></multiInstanceLoopCharacteristics>
</task><dataObject id="Elsewhere" isCollection="true"/>`);
const complexGateway = condition => process(`
  <task id="A"/><task id="B"/><complexGateway id="G" default="Else">
    <activationCondition>true</activationCondition>
  </complexGateway>
  <task id="C"/><task id="D"/>
  ${flow('F1', 'A', 'G')}${flow('F2', 'B', 'G')}${flow('F3', 'G', 'C')}
  <sequenceFlow id="Else" sourceRef="G" targetRef="D">${condition}</sequenceFlow>`);
const handlers = interrupt => definitions(`
  <signal id="S1"/><signal id="S2"/><process id="P"><task id="Work"/><task id="After"/>
  <boundaryEvent id="A" attachedToRef="Work" cancelActivity="${interrupt}">
    <signalEventDefinition signalRef="S1"/><signalEventDefinition signalRef="S2"/>
  </boundaryEvent>
  <boundaryEvent id="B" attachedToRef="Work" cancelActivity="false">
    <signalEventDefinition signalRef="S2"/><signalEventDefinition signalRef="S1"/>
  </boundaryEvent>
  ${flow('FromA', 'A', 'After')}${flow('FromB', 'B', 'After')}</process>`);
const invalid = [
  ['event-handler-conflict', handlers(true)],
  ['process-reference', loop(true, 'Missing')],
  ['compensation-orphan', process('<task id="Undo" isForCompensation="true"/>')],
  ['multi-instance-collection', loop(false)],
  ['multi-instance-io', loop(true, 'Elsewhere')],
  ['multi-instance-item', task('<multiInstanceLoopCharacteristics><loopCardinality>2</loopCardinality><inputDataItem isCollection="true"/></multiInstanceLoopCharacteristics>')],
  ['multi-instance-definition', task('<multiInstanceLoopCharacteristics behavior="Complex"><loopCardinality>3</loopCardinality><complexBehaviorDefinition/></multiInstanceLoopCharacteristics>')],
  ['standard-loop-criteria', task('<standardLoopCharacteristics/>')],
  ['activity-quantity', process('<task id="A" startQuantity="0"/>')],
  ['activity-quantity', process('<task id="A" completionQuantity="-1"/>')],
  ['process-end', process(`<startEvent id="A"/><task id="B"/>${flow('F', 'A', 'B')}`)],
  ['process-start', process(`<task id="A"/><endEvent id="B"/>${flow('F', 'A', 'B')}`)],
  ['adhoc-activity', adHoc('')],
  ['event-definition-ref', instantiation('missing')],
  ['event-definition-ref', instantiation('End')],
  ['event-handler-conflict', transaction(cancel('B'))],
  ['multi-instance-input', task('<multiInstanceLoopCharacteristics/>')],
  ['multi-instance-complex', task('<multiInstanceLoopCharacteristics behavior="Complex"><loopCardinality>3</loopCardinality></multiInstanceLoopCharacteristics>')],
  ['script-format', process('<scriptTask id="A"><script>work()</script></scriptTask>')],
  ['call-io', call(false)],
  ['call-target', process('<task id="T"/><callActivity id="Call" calledElement="T"/>')],
  ['task-message-io', definitions(`<message id="M"/><process id="P"><sendTask id="Send" messageRef="M">${io('<dataInput id="A"/><dataInput id="B"/>')}</sendTask></process>`)],
  ['task-message-type', definitions(`<itemDefinition id="Single"/><itemDefinition id="Many" isCollection="true"/>
    <message id="M" itemRef="Many"/><process id="P"><sendTask id="Send" messageRef="M">${io('<dataInput id="A" itemSubjectRef="Single"/>')}</sendTask></process>`)],
  ['compensation-handler', process(`<startEvent id="A"/><task id="T"/><endEvent id="B"><compensateEventDefinition activityRef="T"/></endEvent>${flow('F', 'A', 'T')}${flow('G', 'T', 'B')}`)],
  ['compensation-direction', compensation(' isForCompensation="true"').replace('associationDirection="One"', 'associationDirection="None"')],
  ['link-reference', legalLink.replace('name="Handoff"/>', 'name="Handoff"><target>ThrowLink</target></linkEventDefinition>')],
  ['parallel-multiple', timer(duration).replace('id="Timer"', 'id="Timer" parallelMultiple="true"')],
  ['end-message-multiple', definitions(`<message id="M"/>
    <process id="P"><startEvent id="A"/><endEvent id="B"><messageEventDefinition messageRef="M"/></endEvent>${flow('F', 'A', 'B')}</process>
    <collaboration id="C"><participant id="Sender" processRef="P"/><participant id="R1"/><participant id="R2"/>
      <messageFlow id="M1" sourceRef="B" targetRef="R1"/><messageFlow id="M2" sourceRef="B" targetRef="R2"/>
    </collaboration>`)],
];

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [index, [code, xml]] of invalid.entries()) {
    test(`§10 ${index + 1} · ${code} · ${backend}`, () => {
      const findings = api.validateSemantics({ xml });
      assert.ok(findings.some(d => d.code === code && d.severity === 'error'), JSON.stringify(findings));
    });
  }
  test(`complex gateway default ignores its condition · ${backend}`, () => {
    assert.deepEqual(codes(api, complexGateway('')), []);
    const issues = api.validateSemantics({ xml: complexGateway('<conditionExpression>true</conditionExpression>') });
    assert.deepEqual(issues.map(d => [d.code, d.severity, d.element_id]), [['default-condition', 'warning', 'Else']]);
  });
  test(`unavailable external trigger remains unknown · ${backend}`, () => {
    const issues = api.validateSemantics({ xml: instantiation('ext:trigger') });
    assert.deepEqual(issues.map(d => [d.code, d.severity]), [['event-definition-external', 'warning']]);
  });
  test(`valid transaction, invocation, script and multi-instance contracts · ${backend}`, () => {
    for (const xml of [
      handlers(false), transaction(''), call(true), loop(true), task('<standardLoopCharacteristics loopMaximum="3"/>'),
      process('<scriptTask id="A" scriptFormat="application/javascript"><script>work()</script></scriptTask>'),
      task('<multiInstanceLoopCharacteristics><loopCardinality>3</loopCardinality></multiInstanceLoopCharacteristics>'),
    ]) assert.deepEqual(api.validateSemantics({ xml }), []);
  });
}
