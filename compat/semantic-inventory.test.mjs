import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

// BPMN 2.0.2 process semantics. Every row has a clean control and a
// counterexample checked against both engines. Some violations necessarily
// entail others, so the counterexample must include the named diagnostic.
const rows = [];
function pair(clause, code, control, violation, severity = 'error') {
  assert.notEqual(control, violation, code);
  rows.push({ clause, code, control, violation, severity });
}
const doc = (body, roots = '', attrs = '') => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:other="urn:external" targetNamespace="urn:inventory">${roots}<process id="P" ${attrs}>${body}</process></definitions>`;
const flow = (from, to, content = '') => `<sequenceFlow id="F${from}${to}" sourceRef="${from}" targetRef="${to}">${content}</sequenceFlow>`;
const task = id => `<task id="${id}"/>`;
const start = '<startEvent id="S"/>';
const end = '<endEvent id="E"/>';
const a = task('A');
const b = task('B');
const linear = start + a + end + flow('S', 'A') + flow('A', 'E');
const simple = doc(linear);
const condition = '<conditionExpression>true</conditionExpression>';
const executable = 'isExecutable="true"';
const message = '<message id="M"/>';
const definition = '<messageEventDefinition messageRef="M"/>';
const timer = '<timerEventDefinition><timeDuration>PT1M</timeDuration></timerEventDefinition>';

// Process scope, sequence topology and conditional/default flow.
pair('10.1', 'public-executable', doc(a, '', 'processType="Public"'), doc(a, '', 'processType="Public" ' + executable));
pair('10.5.2', 'process-start', simple, doc(a + end + flow('A', 'E')));
pair('10.5.3', 'process-end', simple, doc(start + a + flow('S', 'A')));
pair('10.5.2', 'start-incoming', simple, doc(linear + flow('A', 'S')));
pair('10.5.2', 'start-outgoing', simple, simple.replace(flow('S', 'A'), ''));
pair('10.5.3', 'end-incoming', simple, simple.replace(flow('A', 'E'), ''));
pair('10.5.3', 'end-outgoing', simple, doc(linear + flow('E', 'A')));
pair('8.4', 'sequence-endpoint', simple, simple.replace('targetRef="A"', 'targetRef="Missing"'));
pair('8.4', 'sequence-reference', simple.replace(a, '<task id="A"><incoming>FSA</incoming></task>'),
  simple.replace(a, '<task id="A"><incoming>FAE</incoming></task>'));
const sub = doc(`<subProcess id="Sub">${linear}</subProcess>${b}${flow('Sub', 'B')}`);
pair('10.3.5', 'sequence-scope', sub, sub.replace('sourceRef="Sub"', 'sourceRef="A"'));
pair('10.5.2', 'conditional-flow-source', simple, simple.replace(flow('S', 'A'), flow('S', 'A', condition)));
const split = doc(a + '<exclusiveGateway id="G" default="FGC"/>' + b + task('C') +
  flow('A', 'G') + flow('G', 'B', condition) + flow('G', 'C'));
pair('10.6', 'gateway-direction', split, split.replace('id="G"', 'id="G" gatewayDirection="Converging"'));
pair('10.6', 'default-flow', split, split.replace('default="FGC"', 'default="FAG"'));
pair('10.6', 'default-source', split, split.replace('exclusiveGateway', 'parallelGateway'));
pair('10.6', 'default-condition', split, split.replace(flow('G', 'C'), flow('G', 'C', condition)), 'warning');

// Tasks, nested processes and their data contracts.
pair('10.3', 'activity-quantity', doc(a), doc('<task id="A" completionQuantity="0"/>'));
pair('10.3.3', 'receive-task-instantiate', doc('<receiveTask id="R" instantiate="true"/>'),
  doc(a + '<receiveTask id="R" instantiate="true"/>' + flow('A', 'R')));
const script = doc('<scriptTask id="T" scriptFormat="application/javascript"><script>run()</script></scriptTask>');
pair('10.3.3', 'script-format', script, script.replace('application/javascript', 'javascript'));
const adhoc = body => doc(`<adHocSubProcess id="H">${body}</adHocSubProcess>`);
pair('10.3.5', 'adhoc-activity', adhoc(a), adhoc(''));
pair('10.3.5', 'adhoc-member', adhoc(a), adhoc(linear));
const io = (prefix, inputs, refs) => `<ioSpecification>
  ${inputs.map(i => `<dataInput id="${prefix}${i}"/>`).join('')}
  <inputSet>${refs.map(i => `<dataInputRefs>${prefix}${i}</dataInputRefs>`).join('')}</inputSet>
  <outputSet/></ioSpecification>`;
const callee = `<process id="Q">${io('Q', [1, 2], [1, 2])}</process>`;
const call = (inputs, refs) => doc(`<callActivity id="Call" calledElement="Q">${io('A', inputs, refs)}</callActivity>`, callee);
const validCall = call([1, 2], [1, 2]);
pair('10.3.6', 'call-set', validCall, call([1, 2], [2]));
pair('10.3.6', 'call-io', validCall, call([1], [1]));
pair('10.3.6', 'call-target', validCall, validCall.replace('calledElement="Q"', 'calledElement="A1"'));
const send = inputs => doc(`<sendTask id="Send" messageRef="M">${io('D', inputs, inputs)}</sendTask>`, message);
pair('10.3.3', 'task-message-io', send([1]), send([1, 2]));
const typed = send([1]).replace(message, '<itemDefinition id="I"/><itemDefinition id="J" isCollection="true"/><message id="M" itemRef="I"/>')
  .replace('id="D1"', 'id="D1" itemSubjectRef="I"');
pair('10.3.3', 'task-message-type', typed, typed.replace('itemRef="I"', 'itemRef="J"'));

const resources = '<resource id="R" name="R"><resourceParameter id="Param" name="region"/></resource><resource id="Other" name="Other"/>';
const role = body => doc(`<userTask id="Work"><performer id="Owner">${body}</performer></userTask>`, resources);
const assignment = '<resourceAssignmentExpression><expression>owner</expression></resourceAssignmentExpression>';
const ref = '<resourceRef>R</resourceRef>';
const bind = '<resourceParameterBinding parameterRef="Param"><expression>west</expression></resourceParameterBinding>';
pair('10.3.1', 'resource-choice', role(assignment), role(ref + assignment), 'warning');
pair('10.3.1', 'resource-expression', role(assignment), role('<resourceAssignmentExpression/>'));
pair('10.3.1', 'resource-binding', role(ref + bind), role(bind));
pair('10.3.1', 'resource-binding', role(ref + bind), role('<resourceRef>Other</resourceRef>' + bind));

// Standard loops, multiple instances and complex completion.
const loop = body => doc(`<task id="Work">${body}</task>`, '', executable);
pair('10.3.8', 'standard-loop-criteria', loop('<standardLoopCharacteristics loopMaximum="2"/>'), loop('<standardLoopCharacteristics/>'));
const mi = (body, attrs = '') => `<multiInstanceLoopCharacteristics ${attrs}>${body}</multiInstanceLoopCharacteristics>`;
const cardinality = '<loopCardinality>3</loopCardinality>';
const counted = loop(mi(cardinality));
pair('10.3.8', 'multi-instance-input', counted, loop(mi('')));
const complex = body => loop(mi(cardinality + body, 'behavior="Complex"'));
const behavior = '<complexBehaviorDefinition><condition>true</condition><event/></complexBehaviorDefinition>';
pair('10.3.8', 'multi-instance-complex', complex(behavior), complex(''));
pair('10.3.8', 'multi-instance-definition', complex(behavior), complex(behavior.replace('<event/>', '')));
const onFirst = loop(mi(cardinality, 'behavior="One" oneBehaviorEventRef="Def"'))
  .replace('<process ', '<signalEventDefinition id="Def"/><process ');
pair('10.3.8', 'multi-instance-event', onFirst, onFirst.replace('oneBehaviorEventRef="Def"', 'oneBehaviorEventRef="Work"'));
const list = loop(io('I', [1], [1]).replace('id="I1"', 'id="I1" isCollection="true"') +
  mi('<loopDataInputRef>I1</loopDataInputRef><inputDataItem id="Single"/>'));
pair('10.3.8', 'multi-instance-collection', list, list.replace('isCollection="true"', 'isCollection="false"'));
pair('10.3.8', 'multi-instance-io', list, list.replace('>I1</loopDataInputRef>', '>Single</loopDataInputRef>'));
pair('10.3.8', 'multi-instance-item', list, list.replace('id="Single"', 'id="Single" isCollection="true"'));
pair('10.3.8', 'process-reference', list, list.replace('>I1</loopDataInputRef>', '>Missing</loopDataInputRef>'));
pair('10.3.8', 'process-reference-external', list, list.replace('>I1</loopDataInputRef>', '>other:Items</loopDataInputRef>'), 'warning');

// Event type and context, including global declarations used in a local scope.
const triggered = doc(`<subProcess id="Sub" triggeredByEvent="true">
  <startEvent id="S"><errorEventDefinition/></startEvent>${end}${flow('S','E')}</subProcess>`);
pair('10.3.5', 'event-subprocess-start', triggered, doc('<subProcess id="Sub" triggeredByEvent="true"/>'));
pair('10.3.5', 'event-subprocess-flow', triggered, triggered.replace('</process>', a + flow('A', 'Sub') + '</process>'));
pair('10.5.2', 'error-start-interrupting', triggered, triggered.replace('id="S"', 'id="S" isInterrupting="false"'));
pair('10.5.2', 'subprocess-start', triggered, triggered.replace('<errorEventDefinition/>', ''));
pair('10.5.2', 'event-trigger', simple, simple.replace(start, '<startEvent id="S"><errorEventDefinition/></startEvent>'));
const receiver = ref => doc(`<startEvent id="S"><eventDefinitionRef>${ref}</eventDefinitionRef></startEvent>
  ${end}${flow('S','E')}`, message + `<messageEventDefinition id="Def" messageRef="M"/>`);
pair('10.5', 'event-definition-ref', receiver('Def'), receiver('A'));
pair('10.5', 'event-definition-external', receiver('Def'), receiver('other:Def'), 'warning');
const messageOperation = '<operationRef>EventOp</operationRef>';
const messages = doc(`<startEvent id="S"><messageEventDefinition messageRef="M">${messageOperation}</messageEventDefinition></startEvent>${end}${flow('S', 'E')}`,
  message + '<message id="N"/><interface id="I" name="I"><operation id="EventOp" name="Receive"><inMessageRef>M</inMessageRef></operation></interface>', executable);
pair('10.5', 'executable-message', messages, messages.replace(' messageRef="M"', ''), 'warning');
const signalPair = doc(`<startEvent id="S" parallelMultiple="true">
  <signalEventDefinition signalRef="X"/><signalEventDefinition signalRef="Y"/></startEvent>
  ${end}${flow('S','E')}`, '<signal id="X"/><signal id="Y"/>');
pair('10.5', 'parallel-multiple', signalPair, signalPair.replace('<signalEventDefinition signalRef="Y"/>', ''));
for (const name of ['error', 'escalation']) {
  const throwing = doc(`<startEvent id="S"/><endEvent id="E"><${name}EventDefinition ${name}Ref="Code"/></endEvent>
    ${flow('S','E')}`, `<${name} id="Code" ${name}Code="X"/>`, executable);
  pair('8.4 / 10.5', 'throw-code', throwing, throwing.replace(` ${name}Code="X"`, ''));
}
const waiting = doc(start + `<intermediateCatchEvent id="W">${timer}</intermediateCatchEvent>` +
  end + flow('S', 'W') + flow('W', 'E'));
pair('10.5.4', 'intermediate-flow', waiting, waiting.replace(flow('W', 'E'), ''));
pair('10.5.5', 'timer-choice', waiting, waiting.replace('</timeDuration>', '</timeDuration><timeCycle>R/PT5M</timeCycle>'));
const boundary = doc(linear + `<boundaryEvent id="B" attachedToRef="A"><errorEventDefinition/></boundaryEvent>` + flow('B', 'E'));
pair('10.5.4', 'boundary-host', boundary, boundary.replace('attachedToRef="A"', 'attachedToRef="E"'));
pair('10.5.4', 'boundary-outgoing', boundary, boundary.replace(flow('B', 'E'), ''));
pair('10.5.4', 'boundary-incoming', boundary, boundary.replace('</process>', flow('A', 'B') + '</process>'));
pair('10.5.4', 'boundary-interrupting', boundary, boundary.replace('id="B"', 'id="B" cancelActivity="false"'));
const cancel = doc(`<transaction id="T">${start}<endEvent id="E"><cancelEventDefinition/></endEvent>${flow('S','E')}</transaction>
  <boundaryEvent id="B" attachedToRef="T"><cancelEventDefinition/></boundaryEvent>${a}${flow('B','A')}`);
pair('10.5.5', 'cancel-scope', cancel, cancel.replaceAll('transaction', 'subProcess'));
const duplicate = id => `<boundaryEvent id="${id}" attachedToRef="A"><errorEventDefinition errorRef="${id}Error"/></boundaryEvent>${flow(id, 'B')}`;
const handlers = doc(a + b + duplicate('X') + duplicate('Y'), '<error id="XError" errorCode="x"/><error id="YError" errorCode="y"/>');
pair('10.5.6', 'event-handler-conflict', handlers, handlers.replace('errorCode="y"', 'errorCode="x"'));
const link = doc(`<intermediateThrowEvent id="T"><linkEventDefinition id="TD" name="Go"><target>CD</target></linkEventDefinition></intermediateThrowEvent>
  <intermediateCatchEvent id="C"><linkEventDefinition id="CD" name="Go"><source>TD</source></linkEventDefinition></intermediateCatchEvent>
  ${a}${b}${flow('A','T')}${flow('C','B')}`);
pair('10.5.5', 'link-name', link, link.replace('name="Go"', 'name=""'));
pair('10.5.5', 'link-pair', link, link.replace('name="Go"', 'name="Else"'));
pair('10.5.5', 'link-reference', link, link.replace('>CD</target>', '>TD</target>'));
pair('10.5.5', 'link-direction', link, link.replace('</process>', flow('T', 'C') + '</process>'));

// Compensation scopes and handler topology.
const association = '<association id="Assoc" sourceRef="B" targetRef="H" associationDirection="One"/>';
const compensation = doc(`<startEvent id="S"/>${a}
  <boundaryEvent id="B" attachedToRef="A"><compensateEventDefinition/></boundaryEvent>
  <task id="H" isForCompensation="true"/>
  <endEvent id="E"><compensateEventDefinition activityRef="A"/></endEvent>
  ${flow('S','A')}${flow('A','E')}${association}`);
pair('10.7', 'compensation-association', compensation, compensation.replace(association, ''));
pair('10.7', 'compensation-orphan', compensation, compensation.replace(association, ''));
pair('10.7', 'compensation-flow', compensation, compensation.replace('</process>', flow('H', 'E') + '</process>'));
pair('10.7', 'compensation-direction', compensation, compensation.replace('associationDirection="One"', 'associationDirection="None"'));
pair('10.7', 'compensation-target', compensation, compensation.replace('isForCompensation="true"', 'isForCompensation="false"'));
pair('10.7', 'compensation-handler', compensation, compensation.replace('activityRef="A"', 'activityRef="H"'));
pair('10.7', 'compensation-scope', compensation, compensation.replace('activityRef="A"', 'activityRef="I"')
  .replace('</process>', '<subProcess id="Sub"><task id="I"/></subProcess></process>'));

// Exchanges between pools and lane membership.
const pool = '<participant id="Local" processRef="P"/>';
const remote = '<participant id="Remote" processRef="Q"/>';
const exchange = doc(a, `<process id="Q">${b}</process><collaboration id="Collab">${pool}${remote}
  <messageFlow id="Send" sourceRef="A" targetRef="B"/></collaboration>`);
pair('9.4', 'message-participant', exchange, exchange.replace(pool, '').replace(remote, ''));
pair('9.4', 'message-same-participant', exchange, exchange.replace('targetRef="B"', 'targetRef="A"'));
pair('9.4', 'message-endpoint', exchange, exchange.replace(a, '<receiveTask id="A"/>'));
const broadcast = doc(start + `<endEvent id="E">${definition}<messageEventDefinition messageRef="N"/></endEvent>` +
  flow('S','E'), message + `<message id="N"/><collaboration id="C">${pool}<participant id="X"/><participant id="Y"/>
  <messageFlow id="FX" sourceRef="E" targetRef="X" messageRef="M"/>
  <messageFlow id="FY" sourceRef="E" targetRef="Y" messageRef="N"/></collaboration>`);
pair('10.5.3', 'end-message-multiple', broadcast, broadcast.replace('<messageEventDefinition messageRef="N"/>', ''));
const lanes = doc(`<laneSet id="Set"><lane id="First" partitionElementRef="R1"><flowNodeRef>A</flowNodeRef></lane>
  <lane id="Second" partitionElementRef="R2"><flowNodeRef>B</flowNodeRef></lane></laneSet>${a}${b}`,
  '<resource id="R1" name="R1"/><resource id="R2" name="R2"/><process id="Other"><task id="Foreign"/></process>');
pair('10.8', 'lane-scope', lanes, lanes.replace('>B</flowNodeRef>', '>Foreign</flowNodeRef>'));
pair('10.8', 'lane-partition-type', lanes, lanes.replace('partitionElementRef="R2"', 'partitionElementRef="Other"'));
const gateway = doc(`<eventBasedGateway id="G" instantiate="true" eventGatewayType="Parallel"/>
  <receiveTask id="R1"/><receiveTask id="R2"/>${flow('G', 'R1')}${flow('G', 'R2')}`);
pair('10.6.6', 'event-gateway-type', gateway, gateway.replace('instantiate="true"', 'instantiate="false"'));
pair('10.6.6', 'event-gateway-target', gateway, gateway.replace('<receiveTask id="R2"/>', task('R2')));

pair('10.4.1', 'io-unused-port', send([1]), send([1]).replace('<dataInputRefs>D1</dataInputRefs>', ''));
const payloads = '<itemDefinition id="I"/><itemDefinition id="J" isCollection="true"/>' +
  '<message id="M" itemRef="I"/><signal id="Y" structureRef="J"/>';
for (const input of [true, false]) {
  const direction = input ? 'Input' : 'Output';
  const port = i => `<data${direction} id="Port${i}" itemSubjectRef="${i}" isCollection="${i === 'J'}"/>`;
  const body = port('I') + port('J') + definition + '<signalEventDefinition signalRef="Y"/>';
  const graph = input ? start + `<endEvent id="E">${body}</endEvent>` : `<startEvent id="S">${body}</startEvent>` + end;
  const many = doc(graph + flow('S', 'E'), payloads);
  pair('10.4.1', 'event-port-count', many, many.replace(port('J'), ''));
  pair('10.4.1', 'event-port-type', many, many.replace('itemSubjectRef="J"', 'itemSubjectRef="I"'));
}

// §10.6.6. Start with complete branches, then alter a single constraint.
const receive = id => `<receiveTask id="${id}"/>`;
const caught = (id, trigger) => `<intermediateCatchEvent id="${id}">${trigger}</intermediateCatchEvent>`;
const branch = (first, second, extra = '') => doc(start + '<eventBasedGateway id="G"/>' + first + second + end +
  flow('S', 'G') + flow('G', 'R1') + flow('R1', 'E') + (second ? flow('G', 'R2') + flow('R2', 'E') : '') + extra, message);
const receivers = branch(receive('R1'), receive('R2'));
const mixed = branch(caught('R1', timer), caught('R2', definition));
pair('10.6.6', 'event-gateway-boundary', receivers, branch(receive('R1'), receive('R2'),
  `<boundaryEvent id="Timeout" attachedToRef="R1">${timer}</boundaryEvent>${flow('Timeout','E')}`));
pair('10.6.6', 'event-gateway-branches', mixed, branch(caught('R1', timer), ''));
pair('10.6.6', 'event-gateway-incoming', mixed, mixed.replace('id="G"', 'id="G" instantiate="true"'));
const bypass = receivers.replace(flow('S', 'G'), '<parallelGateway id="Fork"/>' + a +
  flow('S', 'Fork') + flow('Fork', 'G') + flow('Fork', 'A') + flow('A', 'E'));
pair('10.6.6', 'event-gateway-join', bypass, bypass.replace(flow('A', 'E'), flow('A', 'R1')));
pair('10.6.6', 'event-gateway-mixed', mixed, branch(receive('R1'), caught('R2', definition)));
pair('10.6.6', 'event-gateway-trigger', mixed, branch(caught('R1', ''), caught('R2', timer)));

const scriptTask = (format, script = '<script>run()</script>') => doc(start + `<scriptTask id="A" scriptFormat="${format}">${script}</scriptTask>` + end + flow('S', 'A') + flow('A', 'E'));
const ports = (content, inputSet = '<inputSet/>', outputSet = '<outputSet/>') => doc(`<task id="A"><ioSpecification>${content}${inputSet}${outputSet}</ioSpecification></task>`);
const emptyIo = (inputSet, outputSet) => ports('', inputSet, outputSet);
const item = '<itemDefinition id="Items" isCollection="true"/>';
const port = (direction, collection) => {
  const input = direction === 'Input';
  const declaration = `<data${direction} id="D" itemSubjectRef="Items" isCollection="${collection}"/>`;
  const inputSet = input ? '<inputSet><dataInputRefs>D</dataInputRefs></inputSet>' : '<inputSet/>';
  const outputSet = input ? '<outputSet/>' : '<outputSet><dataOutputRefs>D</dataOutputRefs></outputSet>';
  return doc(`<task id="A"><ioSpecification>${declaration}${inputSet}${outputSet}</ioSpecification></task>`, item, executable);
};

const objectState = '<dataState name="approved"/>';
pair('10.4.1', 'data-object-state',
  doc(`<dataObject id="Object"/><dataObjectReference id="Reference" dataObjectRef="Object">${objectState}</dataObjectReference>`),
  doc(`<dataObject id="Object">${objectState}</dataObject><dataObjectReference id="Reference" dataObjectRef="Object"/>`));
const objectType = '<itemDefinition id="Type"/>';
pair('10.4.1', 'object-reference-type',
  doc('<dataObject id="Object" itemSubjectRef="Type"/><dataObjectReference id="Reference" dataObjectRef="Object"/>', objectType),
  doc('<dataObject id="Object"/><dataObjectReference id="Reference" dataObjectRef="Object" itemSubjectRef="Type"/>', objectType));
const serviceTech = tech => doc(`<serviceTask id="Task" implementation="${tech}"/>`);
pair('10.3.3', 'task-implementation', serviceTech('urn:tech:abc'), serviceTech('##Unknown'));
pair('10.3.3', 'task-implementation', serviceTech('##WebService'), serviceTech('webService'), 'warning');
const callEmpty = ports => doc(`<callActivity id="Call" calledElement="Callee">${ports}</callActivity>`, '<process id="Callee"/>');
pair('10.3.6', 'call-io', callEmpty(''),
  callEmpty('<ioSpecification><dataInput id="Input"/><inputSet><dataInputRefs>Input</dataInputRefs></inputSet><outputSet/></ioSpecification>'), 'warning');

const extraFixtures = [
  ['10.3.3', 'script-format', scriptTask('text/javascript'), scriptTask('text/javascript/garbage')],
  ['10.3.3', 'script-format', scriptTask('text/javascript', ''), scriptTask('garbage', '')],
  ['10.4.1', 'io-required', emptyIo('<inputSet/>', '<outputSet/>'), emptyIo('', '<outputSet/>')],
  ['10.4.1', 'io-required', emptyIo('<inputSet/>', '<outputSet/>'), emptyIo('<inputSet/>', '')],
  ['10.4.1', 'port-collection', port('Input', 'true'), port('Input', 'false')],
  ['10.4.1', 'port-collection', port('Output', 'true'), port('Output', 'false')],
];
for (const fixture of extraFixtures) pair(...fixture);
pair('10.4.1', 'port-collection', port('Input', 'true').replace(executable, ''), port('Input', 'false').replace(executable, ''), 'warning');
pair('10.4.1', 'embedded-io', send([1]), send([1]).replaceAll('sendTask', 'subProcess').replace(' messageRef="M"', ''));
pair('10.3.3', 'task-message-type', typed, typed.replace(' itemSubjectRef="I"', ''));

// Bindings belong to a callable element's I/O specification and supported interface.
const binding = doc(`<supportedInterfaceRef>API</supportedInterfaceRef>
  <ioSpecification><inputSet id="In"/><outputSet id="Out"/></ioSpecification>
  <ioBinding operationRef="Op" inputDataRef="In" outputDataRef="Out"/>`, message + `
  <interface id="API" name="API"><operation id="Op" name="Place"><inMessageRef>M</inMessageRef></operation></interface>
  <interface id="OtherAPI" name="OtherAPI"><operation id="OtherOp" name="OtherPlace"><inMessageRef>M</inMessageRef></operation></interface>
  <process id="Q"><ioSpecification><inputSet id="Wrong"/><outputSet/></ioSpecification></process>`);
pair('10.3.6', 'binding-io', binding, binding.replace('inputDataRef="In"', 'inputDataRef="Wrong"'));
pair('10.3.6', 'binding-interface', binding, binding.replace('>API</supportedInterfaceRef>', '>OtherAPI</supportedInterfaceRef>'));

const scalar = list.replace('<definitions ', '<definitions xmlns:xs="http://www.w3.org/2001/XMLSchema" ')
  .replace('<process ', '<itemDefinition id="Many" isCollection="true" structureRef="xs:IDREFS"/><itemDefinition id="One" structureRef="xs:IDREF"/><process ')
  .replace('id="I1"', 'id="I1" itemSubjectRef="Many"').replace('id="Single"', 'id="Single" itemSubjectRef="One"');
pair('10.3.8', 'multi-instance-item-type', scalar, scalar.replace('id="One" structureRef="xs:IDREF"', 'id="One" structureRef="xs:date"'));

pair('10.3.6', 'callable-binding', binding, binding.replace('<ioBinding operationRef="Op" inputDataRef="In" outputDataRef="Out"/>', ''), 'warning');
const store = doc('', '<dataStore id="Files" name="Files" capacity="10" isUnlimited="false"/>');
pair('10.4.1', 'store-capacity', store, store.replace('isUnlimited="false"', 'isUnlimited="true"'), 'warning');
for (const [collection, member] of [['NMTOKENS','NMTOKEN'], ['ENTITIES','ENTITY']]) {
  const valid = scalar.replace('xs:IDREFS', 'xs:' + collection).replace('xs:IDREF', 'xs:' + member);
  pair('10.3.8', 'multi-instance-item-type', valid, valid.replace('xs:' + member + '"', 'xs:date"'));
}

// BPMN XPath extensions. Quoted examples and foreign languages are opaque.
const xpath = (value, attrs = '') => `<conditionExpression xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="m:tFormalExpression" ${attrs}>${value}</conditionExpression>`;
const decision = expr => doc(a + b + task('C') + flow('A', 'B', expr) + flow('A', 'C'));
const dynamic = 'm:getActivityProperty("Review", $dynamic)';
pair('10.4.3', 'xpath-arguments', decision(xpath('m:getActivityProperty("Review","status")')), decision(xpath(dynamic)));
pair('10.4.3', 'xpath-arguments', decision(xpath(dynamic, 'language="urn:custom"')), decision(xpath('m:getProcessProperty("X","Y","Z")')));
pair('10.4.3', 'xpath-arguments', decision(xpath(`'${dynamic}'`)), decision(xpath('m:getDataObject(concat("obj","ect"))')));
const parentData = expr => doc(`<dataObject id="ParentObject" name="Invoice"/><subProcess id="Sub">
  ${a}${b}${task('C')}${flow('A','B',xpath(expr))}${flow('A','C')}</subProcess>`, '', 'name="Outer"');
pair('10.4.3', 'xpath-process', parentData('m:getDataObject("Outer", "Invoice")'), parentData('m:getDataObject("Invoice")'));
pair('10.4.3', 'xpath-process', decision(xpath('getProcessInstanceAttribute("id")')), decision(xpath('getProcessInstanceAttribute("P","id")')));
pair('10.4.3', 'xpath-process', parentData('getProcessInstanceAttribute("Outer","id")'), parentData('getProcessInstanceAttribute("Other","id")'));
pair('10.4.3', 'xpath-arguments', decision(xpath('getDataInput(concat("a,", $suffix))')), decision(xpath('getDataInput(concat("a,", $suffix), $extra)')));
pair('10.4.3', 'xpath-arguments', decision(xpath('getDataOutput($name)')), decision(xpath('getDataOutput($name, "extra")')));
const typedCall = validCall.replace('<process id="Q"', '<itemDefinition id="Payload"/><process id="Q"')
  .replace('id="A1"', 'id="A1" itemSubjectRef="Payload"').replace('id="Q1"', 'id="Q1" itemSubjectRef="Payload"');
pair('10.3.6', 'call-io', typedCall, typedCall.replace(' itemSubjectRef="Payload"', ''), 'warning');
const conditional = expr => doc(`<startEvent id="S"><conditionalEventDefinition><condition>${expr}</condition></conditionalEventDefinition></startEvent>${end}${flow('S','E')}`);
pair('10.5.2', 'start-instance-data', conditional('other:getDataObject("external")'), conditional('getDataObject("Invoice")'));

pair('10.3.3', 'script-format', scriptTask('text/javascript; charset=utf-8'), scriptTask('text/javascript; charset'));
pair('10.3.3', 'script-format', scriptTask('text/javascript; charset=&quot;utf-8&quot;'), scriptTask('text/javascript; charset=&quot;unterminated'));
pair('10.3.8', 'multi-instance-integer', loop(mi('<loopCardinality>2.0</loopCardinality>')), loop(mi('<loopCardinality>2.5</loopCardinality>')));
pair('10.3.8', 'multi-instance-integer', loop(mi('<loopCardinality>2.5 * 2</loopCardinality>')), loop(mi('<loopCardinality>.25</loopCardinality>')));
const formal = conditional('true()').replace('<process id="P" ', '<process id="P" isExecutable="true" ')
  .replace('<condition>', '<condition xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL" xsi:type="m:tFormalExpression">');
pair('10.5.5', 'conditional-formal', formal, formal.replace(' xsi:type="m:tFormalExpression"', ''));
pair('10.5.5', 'conditional-formal', formal, formal.replace('true()', ''));

// §§10.5–10.8. Keep executable contracts separate from interchange warnings.
pair('10.5.2', 'start-interruption', simple, simple.replace(start, '<startEvent id="S" isInterrupting="false"/>'), 'warning');
pair('10.5.4', 'intermediate-catch-trigger', waiting, waiting.replace(timer, ''));
pair('10.5.5', 'executable-event-operation', messages, messages.replace(messageOperation, ''), 'warning');
pair('10.5.5', 'event-operation-message', messages, messages.replace('messageRef="M"', 'messageRef="N"'));
const signals = signalPair.replace('<process id="P"', '<process id="P" isExecutable="true"');
pair('10.5.5', 'executable-event-signal', signals, signals.replace(' signalRef="X"', ''), 'warning');
const timed = waiting.replace('<process id="P"', '<process id="P" isExecutable="true"');
pair('10.5.5', 'timer-expression', timed, timed.replace(timer, '<timerEventDefinition/>'), 'warning');
pair('10.5.5', 'timer-literal', timed, timed.replace('PT1M', 'PT1Y'));
pair('10.5.5', 'timer-choice', timed, timed.replace('</timeDuration>', '</timeDuration><timeDuration>PT2M</timeDuration>'));
const complexJoin = split.replace('<exclusiveGateway id="G" default="FGC"/>',
  '<complexGateway id="G" default="FGC">' + xpath('true()', 'evaluatesToTypeRef="Result"').replaceAll('conditionExpression', 'activationCondition') + '</complexGateway>')
  .replace('<process ', '<itemDefinition id="Result" xmlns:xs="http://www.w3.org/2001/XMLSchema" structureRef="xs:boolean"/><process ');
pair('10.6.5', 'activation-boolean', complexJoin, complexJoin.replace('xs:boolean','xs:integer'));
pair('10.7.1', 'compensation-interruption', compensation, compensation.replace('attachedToRef="A"', 'attachedToRef="A" cancelActivity="false"'), 'warning');
pair('10.7.1', 'compensation-association-scope', compensation, compensation.replace(association, '<subProcess id="Wrong">' + association + '</subProcess>'));
pair('10.8', 'lane-partition-incomplete', lanes, lanes.replace(' partitionElementRef="R1"', ''));
pair('10.8', 'lane-partition-instance', lanes, lanes.replace('partitionElementRef="R1"', 'partitionElementRef="R2"'), 'warning');
pair('10.8', 'lane-partition-source', lanes, lanes.replace('<flowNodeRef>A', '<partitionElement id="part"/><flowNodeRef>A'), 'warning');

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [i, { clause, code, control, violation, severity }] of rows.entries()) {
    test(`§${clause} · ${code} #${i + 1} · ${backend}`, () => {
      assert.deepEqual(api.validateSemantics({ xml: control }), []);
      const findings = api.validateSemantics({ xml: violation });
      assert.ok(findings.some(d => d.code === code && d.severity === severity), JSON.stringify(findings));
    });
  }
}

test('every process diagnostic has a clause and paired cases', () => {
  const names = ['advanced', 'semantics', 'process_references', 'process_expressions'];
  const codes = new Set();
  for (const name of names) {
    const source = readFileSync(new URL(`../internal/lint/${name}.mbt`, import.meta.url), 'utf8');
    for (const match of source.matchAll(/"([a-z]+(?:-[a-z]+)+)"/g)) codes.add(match[1]);
  }
  assert.deepEqual(new Set(rows.map(row => row.code)), codes);
});

// §10.4.2 allows a callable process's message start to fill its inputs
// and message end to consume its outputs. A different process has no access.
const exchangePorts = prefix => `<ioSpecification>
  <dataInput id="${prefix}In"/><dataOutput id="${prefix}Out"/>
  <inputSet><dataInputRefs>${prefix}In</dataInputRefs></inputSet>
  <outputSet><dataOutputRefs>${prefix}Out</dataOutputRefs></outputSet>
</ioSpecification>`;
const processPorts = doc(`${exchangePorts('P')}
  <startEvent id="S"><dataOutput id="Caught"/>
    <dataOutputAssociation id="Fill"><sourceRef>Caught</sourceRef><targetRef>PIn</targetRef></dataOutputAssociation>
    ${definition}</startEvent>
  <endEvent id="E"><dataInput id="Thrown"/>
    <dataInputAssociation id="Send"><sourceRef>POut</sourceRef><targetRef>Thrown</targetRef></dataInputAssociation>
    ${definition}</endEvent>${flow('S','E')}`, message + `<process id="Q">${exchangePorts('Q')}</process>`);
for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`§10.4.2 · data-port exceptions are local to the owning process · ${backend}`, () => {
    assert.deepEqual(api.validateSemantics({ xml: processPorts }), []);
    const invalidTask = doc(`${exchangePorts('P')}
      <task id="Work">${exchangePorts('Work')}
        <dataInputAssociation id="Read"><sourceRef>POut</sourceRef><targetRef>WorkIn</targetRef></dataInputAssociation>
        <dataOutputAssociation id="Write"><sourceRef>WorkOut</sourceRef><targetRef>PIn</targetRef></dataOutputAssociation>
      </task>`);
    const nested = processPorts.replace('<startEvent', '<subProcess id="Nested"><startEvent')
      .replace('</sequenceFlow></process>', '</sequenceFlow></subProcess></process>');
    for (const [xml, expected] of [[invalidTask, ['Read', 'Write']], [nested, ['Fill', 'Send']]]) {
      assert.deepEqual(api.validateSemantics({ xml }).filter(d => d.code === 'data-port')
        .map(d => d.element_id).sort(), expected);
    }
    for (const [id, before, after] of [
      ['Fill', '<targetRef>PIn', '<targetRef>QIn'],
      ['Send', '<sourceRef>POut', '<sourceRef>QOut'],
    ]) {
      const issues = api.validateSemantics({ xml: processPorts.replace(before, after) });
      assert.deepEqual(issues.map(d => [d.code, d.element_id]), [['data-port', id]]);
    }
  });
}
