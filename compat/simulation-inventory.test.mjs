import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';

const definitions = (middle, root = '', start = '', end = '') => ({
  xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:tns="urn:sim" targetNamespace="urn:sim">${root}<process id="P">
    <startEvent id="S">${start}</startEvent>${middle}<endEvent id="E">${end}</endEvent>
    <sequenceFlow id="In" sourceRef="S" targetRef="Middle"/>
    <sequenceFlow id="Out" sourceRef="Middle" targetRef="E"/>
    </process></definitions>`,
});

for (const [name, middle] of Object.entries({
  'event-based gateway': '<eventBasedGateway id="Middle"/>',
  'complex gateway': '<complexGateway id="Middle"/>',
  'call activity': '<callActivity id="Middle" calledElement="tns:Called"/>',
  'standard loop': '<task id="Middle"><standardLoopCharacteristics/></task>',
  'sequential multi-instance': '<task id="Middle"><multiInstanceLoopCharacteristics isSequential="true"/></task>',
  'parallel multi-instance': '<task id="Middle"><loopCharacteristics xsi:type="bpmn:tMultiInstanceLoopCharacteristics" isSequential="false"/></task>',
  'compensation activity': '<task id="Middle" isForCompensation="true"/>',
  'transaction': '<transaction id="Middle"><startEvent id="Inner"/></transaction>',
  'event subprocess': '<subProcess id="Middle" triggeredByEvent="true"><startEvent id="Inner"/></subProcess>',
  'ad hoc subprocess': '<adHocSubProcess id="Middle"><startEvent id="Inner"/></adHocSubProcess>',
})) {
  test('simulation preflight rejects ' + name, () => {
    const root = name === 'call activity' ? '<process id="Called"/>' : '';
    const diagnostics = bpmn.validateSimulation(definitions(middle, root), 'P');
    assert(diagnostics.some((issue) => issue.code === 'simulation-unsupported' &&
      issue.element_id === 'Middle' && issue.message.startsWith('Unsupported execution semantics')));
  });
}

test('a plain none intermediate throw advances and leaves a flow transition', () => {
  const xml = readFileSync(new URL('./fixtures/simulation/none-milestone.bpmn', import.meta.url), 'utf8');
  assert.deepEqual(bpmn.validateSimulation({ xml }, 'Approval'), []);
  const simulator = bpmn.createSimulator({ xml }, 'Approval');
  try {
    for (const at of ['Recorded', 'Review', 'End']) {
      const state = simulator.step();
      assert.deepEqual(state.diagnostics, []);
      assert.deepEqual(state.tokens.map(token => token.at), [at]);
    }
    const state = simulator.step();
    assert.deepEqual(state.tokens, []);
    assert.deepEqual(state.transitions.map(step => [step.action, step.from, step.to, step.via]), [
      ['start', undefined, 'Start', undefined],
      ['flow', 'Start', 'Recorded', 'A'],
      ['flow', 'Recorded', 'Review', 'B'],
      ['flow', 'Review', 'End', 'C'],
      ['end', 'End', undefined, undefined],
    ]);
  } finally {
    simulator.dispose();
  }
});

const eventTypes = [
  'timer', 'message', 'signal', 'conditional', 'link', 'escalation',
  'error', 'cancel', 'compensate', 'terminate',
];

for (const type of eventTypes) {
  for (const referenced of [false, true]) {
    const tag = type + 'EventDefinition';
    const root = referenced ? `<${tag} id="Definition"/>` : '';
    const child = referenced ? '<eventDefinitionRef>tns:Definition</eventDefinitionRef>' : `<${tag}/>`;
    const variant = referenced ? 'referenced' : 'inline';
    test(`simulation ${variant} ${type} catch is manual and type-specific lifecycle events are rejected`, () => {
      const marker = `<intermediateCatchEvent id="Middle">${child}</intermediateCatchEvent>`;
      const graph = definitions(marker, root);
      assert.deepEqual(bpmn.validateSimulation(graph, 'P'), []);
      const simulator = bpmn.createSimulator(graph, 'P');
      try {
        simulator.step();
        assert.equal(simulator.state().tokens[0].at, 'Middle');
        assert.equal(simulator.step().tokens[0].at, 'Middle');
        assert.equal(simulator.step({ trigger: true }).tokens[0].at, 'E');
      } finally {
        simulator.dispose();
      }
      for (const [id, start, end] of [['S', child, ''], ['E', '', child]]) {
        const diagnostics = bpmn.validateSimulation(definitions('<task id="Middle"/>', root, start, end), 'P');
        assert(diagnostics.some((issue) => issue.code === 'simulation-unsupported' && issue.element_id === id));
      }
      const throwDiagnostics = bpmn.validateSimulation(
        definitions(`<intermediateThrowEvent id="Middle">${child}</intermediateThrowEvent>`, root), 'P');
      assert(throwDiagnostics.some((issue) => issue.code === 'simulation-unsupported' && issue.element_id === 'Middle'));
    });
  }
}

test('simulation preflight rejects unresolved event definition references at a manual catch', () => {
  const doc = definitions('<intermediateCatchEvent id="Middle"><eventDefinitionRef>tns:Missing</eventDefinitionRef></intermediateCatchEvent>');
  assert(bpmn.validateSimulation(doc, 'P').some((issue) => issue.code === 'simulation-unsupported' &&
    issue.element_id === 'Middle' && issue.message === 'Unresolved event definition'));
});
