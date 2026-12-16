import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const model = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:interaction">${body}</definitions>`;
const flow = '<messageFlow id="Exchange" sourceRef="A" targetRef="B"/>';
const parties = '<participant id="A"/><participant id="B"/>';
const participants = '<participantRef>A</participantRef><participantRef>B</participantRef>';
const messages = '<messageFlowRef>Exchange</messageFlowRef>';
const communication = `<conversation id="Topic">${participants}${messages}</conversation>`;
const dance = `<choreography id="Dance" isClosed="true">${parties}${flow}${communication}</choreography>`;
const collaboration = content => `<collaboration id="Outer">${parties}${flow}${content}</collaboration>`;
const choreographyRef = '<choreographyRef>Dance</choreographyRef>';
const mapping = (inner, outer) => `<participantAssociation id="Map${inner}">
  <innerParticipantRef>${inner}</innerParticipantRef><outerParticipantRef>${outer}</outerParticipantRef>
</participantAssociation>`;
const mapped = `${dance}
  <process id="Order"><task id="Work"/></process>
  <collaboration id="Outer" isClosed="true">
    <participant id="Buyer" processRef="Order"/><participant id="Seller"/>
    <messageFlow id="Submit" sourceRef="Work" targetRef="Seller"/>
    <conversation id="Sale"><participantRef>Buyer</participantRef><participantRef>Seller</participantRef>
      <messageFlowRef>Submit</messageFlowRef></conversation>
    <conversationAssociation id="Topics" innerConversationNodeRef="Topic" outerConversationNodeRef="Sale"/>
    ${mapping('A', 'Buyer')}${mapping('B', 'Seller')}
    <messageFlowAssociation id="Flows" innerMessageFlowRef="Exchange" outerMessageFlowRef="Submit"/>
    ${choreographyRef}
  </collaboration>`;
const lane = `<process id="P">
    <laneSet><lane id="Lane" partitionElementRef="Parent"><flowNodeRef>Nested</flowNodeRef></lane></laneSet>
    <subProcess id="Nested"><task id="Send"/></subProcess>
  </process>
  <collaboration id="Outer">
    <participant id="A" processRef="P"/><participant id="B"/>
    <messageFlow id="Exchange" sourceRef="Send" targetRef="B"/>
    <subConversation id="Parent">${participants}${communication}</subConversation>
  </collaboration>`;
const global = '<globalConversation id="Reusable"><participant id="X"/><participant id="Y"/></globalConversation>';
const call = '<callConversation id="Call" calledCollaborationRef="Reusable">';
const linked = collaboration(`<conversation id="Topic"/>
  <conversationLink id="First" sourceRef="A" targetRef="Topic"/>
  <conversationLink id="Second" sourceRef="Topic" targetRef="B"/>`);
const childLane = lane.replace('<flowNodeRef>Nested</flowNodeRef>',
  '<childLaneSet><lane id="Child"><flowNodeRef>Nested</flowNodeRef></lane></childLaneSet>');
const valid = [
  linked, childLane,
  mapped, lane,
  global + collaboration(call + participants + '</callConversation>'),
  // A flow can participate in overlapping conversations (§9.5).
  collaboration(communication + communication.replace('Topic', 'Other')),
  '<process id="P"><task id="Work"/><dataObject id="Order"/></process>' + dance,
  '<choreography id="Dance"><participant id="A"/><participant id="B"/>' +
    '<subChoreography id="Group" initiatingParticipantRef="A">' + participants + '</subChoreography></choreography>'
];

// Each negative specimen passes BPMN20.xsd. Check the semantic diagnostic's
// owner as well as its code so a different error cannot satisfy the test.
const invalid = [
  ['flow-container-member', 'Work', '<choreography id="Dance"><task id="Work"/></choreography>'],
  ['flow-container-member', 'Data', '<choreography id="Dance"><dataObject id="Data"/></choreography>'],
  ['flow-container-member', 'Group', `<process id="P"><subProcess id="Sub"><subChoreography id="Group"
      initiatingParticipantRef="A">${participants}</subChoreography></subProcess></process>${dance}`],
  ['collaboration-choreography', 'Wrong', dance + `<choreography id="Wrong" isClosed="true">${choreographyRef}</choreography>`],
  ['collaboration-choreography', 'Wrong', dance + `<globalConversation id="Wrong" isClosed="true">${choreographyRef}</globalConversation>`],
  ['collaboration-closed', 'Outer', mapped.replace('id="Outer" isClosed="true"', 'id="Outer"')],
  ['global-conversation-member', 'Topic', `<globalConversation id="Global">${parties}${flow}${communication}</globalConversation>`],
  ['call-conversation-message', 'Call', global + collaboration(call + participants + messages + '</callConversation>')],
  ['collaboration-mapping', 'Topics', mapped.replace('outerConversationNodeRef="Sale"', 'outerConversationNodeRef="Topic"')],
  ['collaboration-mapping', 'MapA', mapped.replace(mapping('A', 'Buyer'), mapping('A', 'B'))],
  ['collaboration-mapping', 'Flows', mapped.replace('outerMessageFlowRef="Submit"', 'outerMessageFlowRef="Exchange"')],
  ['collaboration-mapping', 'Flows', mapped.replace(choreographyRef, '')],
  ['message-flow-mapping', 'Flows', mapped.replace('sourceRef="Work" targetRef="Seller"', 'sourceRef="Seller" targetRef="Work"')],
  ['conversation-participants', 'Topic', collaboration(communication.replace('<participantRef>B', '<participantRef>A'))],
  ['conversation-participants', 'Sale', mapped.replace('<messageFlow id="Submit"', '<participant id="Other"/><messageFlow id="Submit"')
    .replace('targetRef="Seller"', 'targetRef="Other"')],
  ['conversation-participants', 'Topic', linked.replace('targetRef="B"/></collaboration>', 'targetRef="A"/></collaboration>')],
  ['conversation-participants', 'Second', linked.replace(parties, parties + '<participant id="C"/>')
    .replace('<conversation id="Topic"/>', communication).replace('id="Second" sourceRef="Topic" targetRef="B"', 'id="Second" sourceRef="Topic" targetRef="C"')],
  ['conversation-lane', 'Exchange', childLane.replace(messages, '')],
  ['conversation-lane', 'Exchange', lane.replace(messages, '')]
];
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('collaboration membership and mappings · ' + runtime, async () => {
    for (const body of valid) {
      const parsed = api.parse(model(body));
      const checked = await validateSchema(parsed);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));
      assert.deepEqual(parsed.diagnostics, []);
      assert.deepEqual(api.validateSemantics(parsed), []);
    }
  });
  test('an unresolved link does not prove a one-party conversation · ' + runtime, () => {
    const xml = model(linked.replace('id="Second" sourceRef="Topic" targetRef="B"',
      'id="Second" sourceRef="Topic" targetRef="ext:Seller" xmlns:ext="urn:remote"'));
    const parsed = api.parse(xml);
    assert.ok(parsed.diagnostics.some(d => d.code === 'unresolved-reference'));
    assert.ok(!api.validateSemantics(parsed).some(d => d.code === 'conversation-participants'));
  });
  test('schema-valid interaction violations · ' + runtime, async () => {
    for (const [code, id, body] of invalid) {
      const parsed = api.parse(model(body));
      const checked = await validateSchema(parsed);
      assert.equal(checked.valid, true, code + JSON.stringify(checked.errors));
      const diagnostics = api.validateSemantics(parsed);
      assert.ok(diagnostics.some(d => d.code === code && d.element_id === id && d.severity === 'error'),
        code + ' on ' + id + ' ' + JSON.stringify(diagnostics));
    }
  });
}
