import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const definitions = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:interaction">${body}</definitions>`;
const scenarios = [];
function pair(clause, code, control, change, severity = 'error') {
  const variant = control.replace(...change);
  assert.notEqual(control, variant, code);
  scenarios.push({ clause, code, severity, control: definitions(control), variant: definitions(variant) });
}

const work = '<process id="P"><task id="Work"/></process>';
const parties = '<participant id="A" processRef="P"/><participant id="B"/><participant id="C"/>';
const members = '<participantRef>A</participantRef><participantRef>B</participantRef>';
const flow = '<messageFlow id="F" sourceRef="Work" targetRef="B" messageRef="Order"/>';
const topic = `<conversation id="Topic">${members}<messageFlowRef>F</messageFlowRef></conversation>`;
const link = '<conversationLink id="L" sourceRef="A" targetRef="Topic"/>';
const messages = '<message id="Order"/><message id="Reply"/>';
const order = `${messages}${work}<collaboration id="Outer">${parties}${flow}${topic}${link}</collaboration>`;
pair('9.3.1', 'participant-process', order, ['processRef="P"', 'processRef="Work"']);
pair('9.3.1', 'participant-multiplicity', order.replace('<participant id="B"/>',
  '<participant id="B"><participantMultiplicity minimum="1" maximum="2"/></participant>'), ['maximum="2"', 'maximum="0"']);
pair('9.4', 'message-reference', order, ['messageRef="Order"', 'messageRef="P"']);
pair('9.5.6', 'conversation-link', order, ['targetRef="Topic"', 'targetRef="B"']);
pair('9.5.1', 'conversation-participants', order, ['targetRef="B"', 'targetRef="C"']);
pair('9.5.1', 'conversation-scope', order + '<collaboration id="Other"><participant id="Remote"/></collaboration>',
  ['<participantRef>A', '<participantRef>Remote']);
pair('9.3.1', 'reference-type', '<endPoint id="Endpoint"/>' + order.replace('<participant id="B"/>',
  '<participant id="B"><endPointRef>Endpoint</endPointRef></participant>'), ['>Endpoint<', '>P<']);
pair('9.5.1', 'conversation-membership', order.replace(topic, `<subConversation id="Parent">${members}${topic}</subConversation>`),
  ['<participantRef>B', '<participantRef>C']);
pair('9.5.5', 'global-conversation-member', order, [/<(\/?)collaboration/g, '<$1globalConversation']);
pair('8.4.8', 'flow-container-member', work, [/<(\/?)process/g, '<$1choreography']);

const dance = `<choreography id="Dance">
  <participant id="X"/><participant id="Y"/>
  <messageFlow id="Inner" sourceRef="X" targetRef="Y"/>
</choreography>`;
const mapping = (inner, outer) => `<participantAssociation>
  <innerParticipantRef>${inner}</innerParticipantRef><outerParticipantRef>${outer}</outerParticipantRef>
</participantAssociation>`;
const maps = mapping('X', 'A') + mapping('Y', 'B');
const wire = '<messageFlowAssociation innerMessageFlowRef="Inner" outerMessageFlowRef="F"/>';
const wired = dance + order.replace(link, `${maps}${wire}<choreographyRef>Dance</choreographyRef>${link}`);
pair('9.1', 'collaboration-choreography', wired, [/<(\/?)collaboration/g, '<$1choreography']);
pair('9.5.8', 'collaboration-closed', wired, ['id="Dance"', 'id="Dance" isClosed="true"']);
pair('9.7', 'collaboration-mapping', wired, ['outerMessageFlowRef="F"', 'outerMessageFlowRef="Inner"']);
pair('9.7', 'message-flow-mapping', wired, ['sourceRef="X" targetRef="Y"', 'sourceRef="Y" targetRef="X"']);

const reusable = dance.replaceAll('choreography', 'globalConversation');
const call = `<callConversation id="Topic" calledCollaborationRef="Dance">${members}${maps}</callConversation>`;
const called = reusable + order.replace(topic, call + wire);
pair('9.5.4', 'participant-mapping', called, ['>X</innerParticipantRef>', '>B</innerParticipantRef>']);
pair('9.5.4', 'conversation-membership', called, ['>B</outerParticipantRef>', '>C</outerParticipantRef>']);
pair('9.5.4', 'call-conversation-message', called, [members, members + '<messageFlowRef>F</messageFlowRef>']);
pair('9.5.4', 'collaboration-reference', called, [reusable, dance]);
const partition = '<laneSet><lane id="Lane" partitionElementRef="Topic"><flowNodeRef>Work</flowNodeRef></lane></laneSet>';
const lane = called.replace('<task id="Work"/>', partition + '<task id="Work"/>');
pair('9.6', 'conversation-lane', lane, [flow, flow + '<messageFlow id="Extra" sourceRef="Work" targetRef="C"/>']);
pair('9.6', 'conversation-lane-unresolved', lane, [wire, ''], 'warning');
pair('9.4.2', 'message-flow-mapping', called,
  ['sourceRef="X" targetRef="Y"', 'sourceRef="Y" targetRef="X"']);
// The called diagram may represent its participant indirectly, via a task.
const innerTask = called.replace('<participant id="X"/>', '<participant id="X" processRef="Inside"/>')
  .replace('sourceRef="X"', 'sourceRef="InnerWork"').replaceAll('globalConversation', 'collaboration') +
  '<process id="Inside"><task id="InnerWork"/></process>';
pair('9.4.2', 'message-flow-mapping', innerTask,
  ['sourceRef="InnerWork" targetRef="Y"', 'sourceRef="Y" targetRef="InnerWork"']);
// The alternatives are A→B and C→D. A→D combines unrelated calls.
const repeated = called.replace(parties, parties + '<participant id="D"/>').replace(wire,
  `<callConversation id="Again" calledCollaborationRef="Dance">
    <participantRef>C</participantRef><participantRef>D</participantRef>
    ${mapping('X','C')}${mapping('Y','D')}
  </callConversation>` + wire);
pair('9.4.2', 'message-flow-mapping', repeated, ['targetRef="B"', 'targetRef="D"']);
pair('9.4.2', 'message-ownership-ambiguous', repeated.replace('id="C"', 'id="C" processRef="P"')
  .replace('id="B"', 'id="B" processRef="Q"').replace('targetRef="B"', 'targetRef="Read"') +
  '<process id="Q"><task id="Read"/></process>', ['id="D"', 'id="D" processRef="Q"'], 'warning');
pair('10.8', 'lane-duplicate', lane, ['</lane>', '<flowNodeRef>Work</flowNodeRef></lane>']);

const delegated = dance + `<choreography id="Delivery">
  <participant id="A"/><participant id="B"/><participant id="C"/>
  <callChoreography id="Deliver" initiatingParticipantRef="A" calledChoreographyRef="Dance">
    ${members}${maps}
  </callChoreography></choreography>`;
pair('9.3.1', 'participant-mapping', delegated, ['>B</outerParticipantRef>', '>C</outerParticipantRef>']);
const service = `${messages}<error id="Fault"/><interface name="API" id="API">
  <operation id="ProcessOrder" name="ProcessOrder">
    <inMessageRef>Order</inMessageRef><outMessageRef>Reply</outMessageRef><errorRef>Fault</errorRef>
  </operation></interface>
  <collaboration id="Service"><participant id="Provider"><interfaceRef>API</interfaceRef></participant></collaboration>`;
pair('8.5.3', 'message-reference', service, ['>Order</inMessageRef>', '>Fault</inMessageRef>']);
pair('8.5.3', 'message-reference', service, ['>Reply</outMessageRef>', '>API</outMessageRef>']);
pair('8.5.3', 'reference-type', service, ['>Fault</errorRef>', '>Order</errorRef>']);
pair('9.3.1', 'reference-type', service, ['>API</interfaceRef>', '>ProcessOrder</interfaceRef>']);
const hidden = service.replace('<participant id="Provider">', `<participant id="Provider">
  <extensionElements><ext:data xmlns:ext="urn:opaque"><interface id="Hidden" name="Hidden">
    <operation name="Internal"><inMessageRef>Order</inMessageRef></operation>
  </interface></ext:data></extensionElements>`);
pair('8.3.3', 'reference-type', hidden, ['>API</interfaceRef>', '>Hidden</interfaceRef>']);
const linkOwner = order.replace(flow, '').replace('<messageFlowRef>F</messageFlowRef>', '')
  .replace('id="C"', 'id="C" processRef="P"').replace('sourceRef="A"', 'sourceRef="Work"');
pair('9.5.6', 'conversation-ownership-ambiguous', linkOwner, [members, members + '<participantRef>C</participantRef>'], 'warning');

// Table 7.4 and §9.4. Different pools can share one process definition.
// A conversation or an explicit participant mapping can narrow the candidates.
const shared = order.replace('id="C"', 'id="C" processRef="P"');
const unresolved = shared.replace(topic + link, '');
pair('7.6.2', 'message-ownership-ambiguous', shared, [topic + link, ''], 'warning');
pair('9.7', 'message-ownership-ambiguous', wired.replace('id="C"', 'id="C" processRef="P"')
  .replace(topic, '').replace(link, ''), [maps, ''], 'warning');
pair('9.5.1', 'message-ownership-conflict', shared, ['</conversation>',
  '</conversation><conversation id="Other"><participantRef>B</participantRef><participantRef>C</participantRef><messageFlowRef>F</messageFlowRef></conversation>']);
pair('9.4', 'message-ownership-ambiguous', unresolved.replace('targetRef="B"', 'targetRef="C"'),
  ['targetRef="C"', 'targetRef="B"'], 'warning');
const send = order.replace('<task id="Work"/>', '<sendTask id="Work" messageRef="Order"/>');
pair('9.4', 'message-flow-contract', send, ['id="Work" messageRef="Order"', 'id="Work" messageRef="Reply"']);
const direct = send.replace('<participant id="B"/>', '<participant id="B" processRef="Q"/>')
  .replace('targetRef="B" messageRef="Order"', 'targetRef="Read"') +
  '<process id="Q"><receiveTask id="Read" messageRef="Order"/></process>';
pair('9.4', 'message-flow-contract', direct, ['id="Read" messageRef="Order"', 'id="Read" messageRef="Reply"']);
const events = order.replace('<task id="Work"/>', `<startEvent id="Start"/><endEvent id="Work">
  <messageEventDefinition messageRef="Reply"/><messageEventDefinition messageRef="Order"/>
</endEvent><sequenceFlow id="Next" sourceRef="Start" targetRef="Work"/>`);
pair('9.4', 'message-flow-contract', events, ['<messageEventDefinition messageRef="Order"/>', '']);

const property = id => `<correlationProperty id="${id}"><correlationPropertyRetrievalExpression messageRef="Order">
  <messagePath>/order/id</messagePath></correlationPropertyRetrievalExpression></correlationProperty>`;
const subscriptions = messages + property('Id') + property('Date') + `
  <collaboration id="Model"><correlationKey id="Key"><correlationPropertyRef>Id</correlationPropertyRef></correlationKey></collaboration>
  <process id="P"><correlationSubscription correlationKeyRef="Key">
    <correlationPropertyBinding correlationPropertyRef="Id"><dataPath>/id</dataPath></correlationPropertyBinding>
  </correlationSubscription></process>`;
pair('8.4.2', 'correlation-binding', subscriptions, ['correlationPropertyRef="Id"', 'correlationPropertyRef="Date"']);

const objects = `<itemDefinition id="Kind"/><process id="P">
  <dataObject id="Original" itemSubjectRef="Kind"/>
  <dataObjectReference id="Copy" dataObjectRef="Original"/>
</process><process id="Q"><dataObject id="Other"/></process>`;
pair('10.4', 'data-collection', objects, ['id="Kind"', 'id="Kind" isCollection="true"'], 'warning');
pair('10.4', 'data-reference', objects, ['dataObjectRef="Original"', 'dataObjectRef="Kind"']);
pair('10.4', 'data-scope', objects, ['dataObjectRef="Original"', 'dataObjectRef="Other"']);
const ports = objects.replace('</process>', `<task id="Work">
  <ioSpecification><dataInput id="Port"/><dataInput id="Second"/><dataOutput id="Out"/>
    <inputSet><dataInputRefs>Port</dataInputRefs><optionalInputRefs>Port</optionalInputRefs></inputSet>
    <inputSet><dataInputRefs>Second</dataInputRefs></inputSet><outputSet><dataOutputRefs>Out</dataOutputRefs></outputSet>
  </ioSpecification>
  <dataInputAssociation><sourceRef>Original</sourceRef><targetRef>Port</targetRef></dataInputAssociation>
</task></process>`);
pair('10.4.1', 'io-set', ports, ['</outputSet>', '<dataOutputRefs>Port</dataOutputRefs></outputSet>']);
pair('10.4.1', 'io-member', ports, ['<optionalInputRefs>Port', '<optionalInputRefs>Second']);
pair('10.4.1', 'data-port', ports, ['<targetRef>Port', '<targetRef>Out']);
pair('10.4.1', 'data-transformation', ports, ['<targetRef>', '<sourceRef>Copy</sourceRef><targetRef>']);

test('every collaboration diagnostic has a clause and executable paired evidence', () => {
  const source = readFileSync(new URL('../internal/lint/collaboration_rules.mbt', import.meta.url), 'utf8');
  const declared = new Set(Array.from(source.matchAll(/"([a-z]+(?:-[a-z]+)+)"/g), m => m[1]));
  assert.deepEqual(new Set(scenarios.map(s => s.code)), declared);
});
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  for (const [i, row] of scenarios.entries()) {
    test(`§${row.clause} · ${row.code} #${i + 1} · ${runtime}`, () => {
      for (const xml of [row.control, row.variant]) assert.deepEqual(api.parse(xml).diagnostics, []);
      assert.deepEqual(api.validateSemantics({ xml: row.control }), []);
      const findings = api.validateSemantics({ xml: row.variant });
      assert.ok(findings.some(d => d.code === row.code && d.severity === row.severity), JSON.stringify(findings));
    });
  }
}
test('both sides of every collaboration pair pass BPMN20.xsd', async () => {
  for (const xml of new Set(scenarios.flatMap(s => [s.control, s.variant]))) {
    const checked = await validateSchema({ xml });
    assert.ok(checked.valid, JSON.stringify(checked.errors));
  }
});
