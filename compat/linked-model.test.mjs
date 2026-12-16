import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const ns = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const definitions = (name, body) => `<definitions xmlns="${ns}" targetNamespace="urn:${name}"
  xmlns:l="urn:lib" xmlns:d="urn:deep" xmlns:x="http://www.w3.org/2001/XMLSchema"
  xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC">${body}</definitions>`;
const include = name => `<import namespace="urn:${name}" location="${name}.bpmn" importType="${ns}"/>`;
const io = (port, type, collection = false) => `<ioSpecification>
  <dataInput id="${port}" itemSubjectRef="${type}" isCollection="${collection}"/>
  <inputSet><dataInputRefs>${port}</dataInputRefs></inputSet><outputSet/>
</ioSpecification>`;
const item = type => `<itemDefinition id="Type" structureRef="x:${type}"/>`;
const root = (body, executable = true) => definitions('root', include('lib') + item('string') +
  `<process id="Root" isExecutable="${executable}">${body}</process>`);
const called = (type = 'string', collection = false) =>
  definitions('lib', item(type) + `<process id="Child">${io('ChildInput', 'Type', collection)}</process>`);
const call = binding => `<callActivity id="Call" calledElement="l:Child">${binding}</callActivity>`;
const run = (xml, lib, extra = {}, api = bpmn) => validateModel(api, { xml }, {
  baseURI: 'main.bpmn', imports: { 'lib.bpmn': lib, ...extra },
});
function failure(result, code, location = 'main.bpmn') {
  assert.equal(result.valid, false, JSON.stringify(result));
  const problem = result.diagnostics.find(d => d.code === code && d.location === location);
  assert.ok(problem, JSON.stringify(result));
  return problem;
}
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('linked calls compare cardinality, collection and item types with document-scoped IDs · ' + runtime, async () => {
    const xml = root(call(io('Input', 'Type')));
    const good = await run(xml, called(), {}, api);
    assert.equal(good.valid, true, JSON.stringify(good));
    for (const [input, lib] of [[root(call('')), called()], [xml, called('int')], [xml, called('string', true)]]) {
      const error = failure(await run(input, lib, {}, api), 'call-io');
      assert.equal(error.element_id, 'Call');
      assert.equal(error.targetLocation, 'lib.bpmn');
      assert.equal(error.targetId, 'Child');
    }
  });
}

test('linked call set membership uses corresponding port positions', async () => {
  const spec = (a, b) => `<ioSpecification>
    <dataInput id="A"/><dataInput id="B"/>
    <inputSet><dataInputRefs>${a}</dataInputRefs></inputSet>
    <inputSet><dataInputRefs>${b}</dataInputRefs></inputSet><outputSet/>
  </ioSpecification>`;
  const lib = definitions('lib', '<process id="Child">' + spec('A', 'B') + '</process>');
  failure(await run(root(call(spec('B', 'A'))), lib), 'call-set');
});

test('transitive messages resolve in their declaring document without hiding imported model errors', async () => {
  const deep = type => definitions('deep', item(type) + '<message id="News" itemRef="Type"/>');
  const lib = definitions('lib', include('deep') + `
    <interface id="Service" name="Service"><operation id="Op" name="Post">
      <inMessageRef>d:News</inMessageRef>
    </operation></interface>`);
  const service = input => root(`<serviceTask id="Task" operationRef="l:Op">${input}</serviceTask>`);
  const input = service(io('Input', 'Type'));
  const ok = await run(input, lib, { 'deep.bpmn': deep('string') });
  assert.equal(ok.valid, true, JSON.stringify(ok));
  assert.ok(!ok.diagnostics.some(d => d.code === 'unresolved-reference'));
  failure(await run(input, lib, { 'deep.bpmn': deep('int') }), 'task-message-type');
  failure(await run(service(''), lib, { 'deep.bpmn': deep('string') }), 'task-message-io');
  failure(await run(input, lib, { 'deep.bpmn': definitions('deep', '<process id="News"/>') }),
    'import-type', 'lib.bpmn');
});

test('send tasks and referenced event definitions check imported message types and contexts', async () => {
  const lib = definitions('lib', item('int') + '<message id="News" itemRef="Type"/><terminateEventDefinition id="Stop"/>');
  const send = root('<sendTask id="Send" messageRef="l:News">' + io('Input', 'Type') + '</sendTask>');
  failure(await run(send, lib), 'task-message-type');
  const flow = root(`<startEvent id="Start"><eventDefinitionRef>l:Stop</eventDefinitionRef></startEvent>
    <endEvent id="End"/><sequenceFlow sourceRef="Start" targetRef="End"/>`);
  failure(await run(flow, lib), 'event-trigger');
});

test('imported diagnostics carry the original location and namespace through duplicate dependency paths', async () => {
  const deep = definitions('deep', `<process id="P"><startEvent id="Start"/></process>
    <di:BPMNDiagram id="D"><di:BPMNPlane id="Plane" bpmnElement="P">
      <di:BPMNShape id="Shape" bpmnElement="Start">
        <dc:Bounds x="0" y="0" width="0" height="30"/>
      </di:BPMNShape>
    </di:BPMNPlane></di:BPMNDiagram>`);
  const result = await run(definitions('root', include('lib') + include('deep')),
    definitions('lib', include('deep')), { 'deep.bpmn': deep });
  const problem = failure(result, 'start-outgoing', 'deep.bpmn');
  assert.equal(problem.namespace, 'urn:deep');
  assert.equal(result.diagnostics.filter(d => d.code === 'start-outgoing').length, 1);
  assert.ok(result.diagnostics.some(d => d.location === 'deep.bpmn' && d.code.startsWith('di-')), JSON.stringify(result));
});

test('an XSD declaration with the right name cannot serve as a BPMN message', async () => {
  const xml = root('<sendTask id="Send" messageRef="l:News"/>')
    .replace('importType="' + ns + '"', 'importType="http://www.w3.org/2001/XMLSchema"');
  failure(await run(xml, '<schema xmlns="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:lib"><element name="News" type="string"/></schema>'),
    'import-type');
});

test('message flows use imported endpoints, participant ownership and shared message identity', async () => {
  const lib = definitions('lib', `<message id="News"/><message id="Other"/>
    <process id="Sender"><sendTask id="Send" messageRef="News"/></process>
    <process id="Receiver"><receiveTask id="Receive" messageRef="News"/></process>`);
  const xml = definitions('root', include('lib') + `<collaboration id="Exchange">
    <participant id="A" processRef="l:Sender"/><participant id="B" processRef="l:Receiver"/>
    <messageFlow id="F" sourceRef="l:Send" targetRef="l:Receive" messageRef="l:News"/>
  </collaboration>`);
  const ok = await run(xml, lib);
  assert.equal(ok.valid, true, JSON.stringify(ok));
  failure(await run(xml.replace('messageRef="l:News"', 'messageRef="l:Other"'), lib), 'message-flow-contract');
  failure(await run(xml.replace('targetRef="l:Receive"', 'targetRef="l:Send"'), lib), 'message-same-participant');
  failure(await run(xml.replace(' messageRef="l:News"', ''), lib.replace('id="Receive" messageRef="News"',
    'id="Receive" messageRef="Other"')), 'message-flow-contract');
});

test('an invalid imported child reports its actual location and target across multiple boundaries', async () => {
  const lib = definitions('lib', include('deep') + '<process id="P"><callActivity id="Use" calledElement="d:Work"/></process>');
  const deep = definitions('deep', '<process id="Work">' + io('Input', 'Type') + '</process>').replace(
    '<process', item('int') + '<process');
  const problem = failure(await run(root(''), lib, { 'deep.bpmn': deep }), 'call-io', 'lib.bpmn');
  assert.equal(problem.targetLocation, 'deep.bpmn');
  assert.equal(problem.targetId, 'Work');
});

test('linked reference warnings are removed only for the exact resolved event', async () => {
  const lib = definitions('lib', '<message id="Mail"/><messageEventDefinition id="Notice" messageRef="Mail"/>');
  const xml = root(`<startEvent id="Begin"><eventDefinitionRef>l:Notice</eventDefinitionRef></startEvent>
    <endEvent id="End"/><sequenceFlow id="F" sourceRef="Begin" targetRef="End"/>`);
  const good = await run(xml, lib);
  assert.equal(good.valid, true, JSON.stringify(good));
  assert.ok(!good.diagnostics.some(d => d.code === 'event-definition-external'));
  const broken = await run(xml.replace('l:Notice', 'l:Unknown'), lib);
  failure(broken, 'import-reference');
  assert.ok(broken.diagnostics.some(d => d.code === 'event-definition-external'));
});

test('imported callable bindings require an operation from one of the supported interfaces', async () => {
  const lib = definitions('lib', `<message id="News"/>
    <interface id="Service" name="Service"><operation id="Op" name="Post"><inMessageRef>News</inMessageRef></operation></interface>
    <interface id="Other" name="Other"><operation id="OtherOp" name="Ping"><inMessageRef>News</inMessageRef></operation></interface>`);
  const xml = definitions('root', include('lib') + `<process id="Root">
    <supportedInterfaceRef>l:Service</supportedInterfaceRef>
    <ioSpecification><inputSet id="In"/><outputSet id="Out"/></ioSpecification>
    <ioBinding id="Binding" operationRef="l:Op" inputDataRef="In" outputDataRef="Out"/>
  </process>`);
  const good = await run(xml, lib);
  assert.equal(good.valid, true, JSON.stringify(good));
  failure(await run(xml.replace('l:Service', 'l:Other'), lib), 'binding-interface');
});
