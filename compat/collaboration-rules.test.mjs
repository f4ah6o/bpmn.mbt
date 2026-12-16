import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

const inDefinitions = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:reference-scope">${body}</definitions>`;
const referenceCases = [
  ['data-reference', '<process id="P"><task id="NotData"/><dataObjectReference id="Copy" dataObjectRef="NotData"/></process>'],
  ['participant-mapping', '<collaboration id="C"><participant id="A"/></collaboration><collaboration id="D"><participant id="B"/><callConversation id="Call" calledCollaborationRef="C"><participantAssociation><innerParticipantRef>B</innerParticipantRef><outerParticipantRef>A</outerParticipantRef></participantAssociation></callConversation></collaboration>'],
  ['participant-multiplicity', '<collaboration id="C"><participant id="Buyer"><participantMultiplicity minimum="3" maximum="2"/></participant></collaboration>'],
  ['conversation-scope', '<collaboration id="C"><participant id="A"/><participant id="B"/><messageFlow id="F" sourceRef="A" targetRef="B"/></collaboration><collaboration id="D"><conversation id="Topic"><messageFlowRef>F</messageFlowRef></conversation></collaboration>'],
  ['collaboration-reference', '<choreography id="Ch"/><collaboration id="C"><callConversation id="Call" calledCollaborationRef="Ch"/></collaboration>'],
  ['reference-type', '<collaboration id="C"><participant id="Buyer"><endPointRef>C</endPointRef></participant></collaboration>'],
  ['data-scope', '<process id="P"><dataObject id="Source"/></process><process id="Q"><dataObjectReference id="Copy" dataObjectRef="Source"/></process>'],
  ['io-member', '<process id="P"><ioSpecification><dataInput id="D"/><inputSet><optionalInputRefs>D</optionalInputRefs></inputSet><outputSet/></ioSpecification></process>'],
  ['data-transformation', '<process id="P"><dataObject id="A"/><dataObject id="B"/><task id="Work"><ioSpecification><dataInput id="D"/><inputSet><dataInputRefs>D</dataInputRefs></inputSet><outputSet/></ioSpecification><dataInputAssociation><sourceRef>A</sourceRef><sourceRef>B</sourceRef><targetRef>D</targetRef></dataInputAssociation></task></process>'],
];
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('resolved collaboration and data references · ' + runtime, async () => {
    for (const [expected, body] of referenceCases) {
      const model = api.parse(inDefinitions(body));
      const schema = await validateSchema(model);
      assert.equal(schema.valid, true, JSON.stringify(schema.errors));
      const rules = api.validateSemantics(model);
      assert.ok(rules.some(d => d.code === expected && d.severity === 'error'), expected + JSON.stringify(rules));
    }
  });
  test('standard singular references follow renamed IDs · ' + runtime, async () => {
    const model = api.parse(inDefinitions(`
      <endPoint id="Endpoint"/><collaboration id="C">
        <participant id="A"><endPointRef>Endpoint</endPointRef></participant>
        <participant id="B"/>
        <messageFlow id="Flow" sourceRef="A" targetRef="B"/>
        <conversation id="Topic"><participantRef>A</participantRef><participantRef>B</participantRef><messageFlowRef>Flow</messageFlowRef></conversation>
      </collaboration>
      <collaboration id="Outer"><participant id="Caller"/>
        <callConversation id="Call" calledCollaborationRef="C">
          <participantAssociation><innerParticipantRef>A</innerParticipantRef><outerParticipantRef>Caller</outerParticipantRef></participantAssociation>
        </callConversation>
      </collaboration>`));
    const editor = api.createEditor(model);
    try {
      const renamed = editor.applyBatch([
        { type: 'renameId', id: 'A', newId: 'NewParticipant' },
        { type: 'renameId', id: 'Endpoint', newId: 'NewEndpoint' },
        { type: 'renameId', id: 'Flow', newId: 'NewFlow' }
      ]);
      assert.match(renamed.xml, /<innerParticipantRef>NewParticipant<\/innerParticipantRef>/);
      assert.match(renamed.xml, /<endPointRef>NewEndpoint<\/endPointRef>/);
      assert.match(renamed.xml, /<messageFlowRef>NewFlow<\/messageFlowRef>/);
      assert.equal((await validateSchema(renamed)).valid, true);
      assert.deepEqual(api.validateSemantics(renamed), []);
    } finally { editor.dispose(); }
  });
}

const definitions = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:collaboration-rules">${body}</definitions>`;
const process = body => definitions(`<process id="P">${body}</process>`);

const validCases = [
  {
    name: 'valid balanced participant and conversation links',
    xml: definitions(`
      <collaboration id="C">
        <participant id="Buyer"/>
        <participant id="Seller"/>
        <conversation id="Negotiation">
          <participantRef>Buyer</participantRef>
          <participantRef>Seller</participantRef>
        </conversation>
        <conversationLink id="BuyerToNegotiation" sourceRef="Buyer" targetRef="Negotiation"/>
        <conversationLink id="NegotiationToSeller" sourceRef="Negotiation" targetRef="Seller"/>
      </collaboration>`),
  },
  {
    name: 'valid input and output data associations',
    xml: process(`
      <dataObject id="InputObject"/>
      <dataObjectReference id="InputReference" dataObjectRef="InputObject"/>
      <dataObject id="OutputObject"/>
      <dataObjectReference id="OutputReference" dataObjectRef="OutputObject"/>
      <task id="Work">
        <ioSpecification>
          <dataInput id="WorkInput"/>
          <dataOutput id="WorkOutput"/>
          <inputSet id="Inputs"><dataInputRefs>WorkInput</dataInputRefs></inputSet>
          <outputSet id="Outputs"><dataOutputRefs>WorkOutput</dataOutputRefs></outputSet>
        </ioSpecification>
        <dataInputAssociation id="Read">
          <sourceRef>InputReference</sourceRef>
          <targetRef>WorkInput</targetRef>
        </dataInputAssociation>
        <dataOutputAssociation id="Write">
          <sourceRef>WorkOutput</sourceRef>
          <targetRef>OutputReference</targetRef>
        </dataOutputAssociation>
      </task>`),
  },
];

const cases = [
  {
    code: 'participant-process',
    element_id: 'Pool',
    xml: definitions(`
      <collaboration id="C">
        <participant id="Pool" processRef="Work"/>
      </collaboration>
      <process id="P"><task id="Work"/></process>`),
  },
  {
    code: 'conversation-link',
    element_id: 'Link',
    xml: definitions(`
      <collaboration id="C">
        <participant id="Buyer"/>
        <participant id="Seller"/>
        <conversationLink id="Link" sourceRef="Buyer" targetRef="Seller"/>
      </collaboration>`),
  },
  {
    code: 'lane-duplicate',
    element_id: 'Lane',
    xml: process(`
      <laneSet id="Lanes">
        <lane id="Lane">
          <flowNodeRef>Work</flowNodeRef>
          <flowNodeRef>Work</flowNodeRef>
        </lane>
      </laneSet>
      <task id="Work"/>`),
  },
  {
    code: 'data-port',
    element_id: 'BadRead',
    xml: process(`
      <dataObject id="Data"/>
      <dataObjectReference id="InputData" dataObjectRef="Data"/>
      <task id="Work">
        <ioSpecification>
          <dataInput id="WorkInput"/>
          <inputSet><dataInputRefs>WorkInput</dataInputRefs></inputSet>
          <outputSet/>
        </ioSpecification>
        <dataInputAssociation id="BadRead">
          <sourceRef>InputData</sourceRef>
          <targetRef>OtherInput</targetRef>
        </dataInputAssociation>
      </task>
      <task id="Other">
        <ioSpecification>
          <dataInput id="OtherInput"/>
          <inputSet><dataInputRefs>OtherInput</dataInputRefs></inputSet>
          <outputSet/>
        </ioSpecification>
      </task>`),
  },
  {
    code: 'io-set',
    element_id: 'Outputs',
    xml: process(`
      <task id="Work">
        <ioSpecification>
          <dataInput id="Input"/>
          <dataOutput id="Output"/>
          <inputSet id="Inputs"><dataInputRefs>Input</dataInputRefs></inputSet>
          <outputSet id="Outputs"><dataOutputRefs>Output</dataOutputRefs><dataOutputRefs>Input</dataOutputRefs></outputSet>
        </ioSpecification>
      </task>`),
  },
  {
    code: 'message-reference',
    element_id: 'Message',
    xml: definitions(`
      <collaboration id="C">
        <participant id="Buyer"/>
        <participant id="Seller"/>
        <messageFlow id="Message" sourceRef="Buyer" targetRef="Seller" messageRef="P"/>
      </collaboration>
      <process id="P"><task id="Work"/></process>`),
  },
];

for (const { name, code, xml } of [...validCases, ...cases]) {
  test(`${name ?? code} is XSD-valid`, async () => {
    assert.deepEqual(await validateSchema({ xml }), { valid: true, errors: [] });
  });
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const { name, xml } of validCases) {
    test(`${name} · ${backend}`, () => {
      assert.deepEqual(api.validateSemantics({ xml }), []);
    });
  }
  for (const { code, element_id, xml } of cases) {
    test(`${code}: ${element_id} · ${backend}`, () => {
      const findings = api.validateSemantics({ xml })
        .map(({ code, severity, element_id }) => ({ code, severity, element_id }));
      assert.deepEqual(findings, [{ code, severity: 'error', element_id }]);
    });
  }
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('data-item warnings distinguish explicit collection and transformation mismatches · ' + runtime, async () => {
    const control = inDefinitions(`
      <itemDefinition id="A" isCollection="true"/>
      <itemDefinition id="B"/>
      <process id="P">
        <dataObject id="Data" itemSubjectRef="A" isCollection="true"/>
        <task id="Input">
          <ioSpecification><dataInput id="Port" itemSubjectRef="A"/>
            <inputSet><dataInputRefs>Port</dataInputRefs></inputSet><outputSet/>
          </ioSpecification>
          <dataInputAssociation id="Read"><sourceRef>Data</sourceRef><targetRef>Port</targetRef></dataInputAssociation>
        </task>
      </process>`);
    assert.deepEqual(api.validateSemantics({ xml: control }), []);
    for (const [code, xml] of [
      ['data-collection', control.replace('id="A" isCollection="true"', 'id="A" isCollection="false"')],
      ['data-transformation', control.replace('id="Port" itemSubjectRef="A"', 'id="Port" itemSubjectRef="B"')],
    ]) {
      const schema = await validateSchema({ xml });
      assert.equal(schema.valid, true, JSON.stringify(schema.errors));
      assert.deepEqual(api.validateSemantics({ xml }).map(d => [d.code, d.severity]), [[code, 'warning']]);
    }
  });
}

test('every collaboration diagnostic has a regression case', () => {
  const source = readFileSync(new URL('../internal/lint/collaboration_rules.mbt', import.meta.url), 'utf8');
  const declared = new Set(Array.from(source.matchAll(/(?:=>|(?:report|warn)\()\s*"([a-z]+(?:-[a-z]+)+)"/g), m => m[1]));
  const tested = new Set(cases.map(row => row.code));
  for (const file of ['./interaction-semantics.test.mjs', './collaboration-rules.test.mjs']) {
    const tests = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const [, code] of tests.matchAll(/\['([a-z]+(?:-[a-z]+)+)',/g)) tested.add(code);
  }
  assert.deepEqual([...declared].filter(code => !tested.has(code)), []);
});
