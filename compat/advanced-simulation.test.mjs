import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const graph = (body, links, root = '') => ({ xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:q="urn:simulation" targetNamespace="urn:simulation">${root}<process id="P">${body}${links.map(([id, source, target]) => `<sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}"/>`).join('')}</process></definitions>` });
const inclusive = graph('<startEvent id="Start"/><inclusiveGateway id="Split"/><task id="A"/><task id="B"/><task id="C"/><inclusiveGateway id="Join"/><endEvent id="Done"/>', [
  ['In', 'Start', 'Split'], ['ToA', 'Split', 'A'], ['ToB', 'Split', 'B'], ['ToC', 'Split', 'C'],
  ['FromA', 'A', 'Join'], ['FromB', 'B', 'Join'], ['FromC', 'C', 'Join'], ['Out', 'Join', 'Done'],
]);
const boundaryTask = (interrupting) => graph(`<startEvent id="Start"/><parallelGateway id="Fork"/>
  <task id="Host"/><boundaryEvent id="Timer" attachedToRef="Host" cancelActivity="${interrupting}">
    <eventDefinitionRef>q:Definition</eventDefinitionRef></boundaryEvent><endEvent id="Expired"/><endEvent id="Normal"/>`,
  [['In', 'Start', 'Fork'], ['A', 'Fork', 'Host'], ['B', 'Fork', 'Host'], ['Event', 'Timer', 'Expired'], ['Next', 'Host', 'Normal']], '<timerEventDefinition id="Definition"/>');
const code = (name) => (error) => error.diagnostic?.code === name;
const at = (sim, name) => sim.state().tokens.find((token) => token.at === name);
const locations = (state) => state.tokens.map((t) => t.at).sort();

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('inclusive joins follow selected paths and leave unselected paths out · ' + backend, () => {
    const sim = api.createSimulator(inclusive, 'P');
    try {
      assert.deepEqual(api.validateSimulation(inclusive, 'P'), []);
      sim.step();
      assert.equal(sim.step().diagnostics[0].code, 'simulation-choice');
      const before = sim.state();
      for (const choices of [[], ['ToA', 'ToA'], ['Unknown']]) {
        assert.throws(() => sim.step({ choices }), code('invalid-choice'));
        assert.deepEqual(sim.state(), before);
      }
      assert.throws(() => sim.step({ choices: ['ToA'], choice: 'ToB' }), code('invalid-choice'));
      const selected = sim.step({ choices: ['ToB', 'ToA'] });
      assert.deepEqual(selected.tokens.map((t) => t.arrived_by), ['ToA', 'ToB']);
      sim.step({ serial: at(sim, 'A').serial });
      assert.equal(sim.step({ serial: at(sim, 'Join').serial }).diagnostics[0].code, 'simulation-join');
      sim.step({ serial: at(sim, 'B').serial });
      assert.deepEqual(locations(sim.step({ serial: at(sim, 'Join').serial })), ['Done']);
      assert.deepEqual(locations(sim.step()), []);
      assert.deepEqual(locations(sim.reset()), ['Start']);
      sim.step();
      assert.deepEqual(locations(sim.step({ choice: 'ToC' })), ['C']);
      sim.step();
      assert.deepEqual(locations(sim.step()), ['Done']);
    } finally { sim.dispose(); }
  });

  for (const interrupting of [true, false]) {
    test(`boundary timer ${interrupting ? 'interrupts only' : 'preserves'} the selected host · ${backend}`, () => {
      const sim = api.createSimulator(boundaryTask(interrupting), 'P');
      try {
        assert.throws(() => sim.triggerBoundary('Timer'), code('inactive-boundary-host'));
        sim.step();
        sim.step();
        const hosts = sim.boundaryTargets();
        assert.equal(hosts.length, 2);
        const before = sim.state();
        assert.throws(() => sim.triggerBoundary('Timer'), code('ambiguous-boundary-host'));
        assert.throws(() => sim.triggerBoundary('Timer', { tokenSerial: 999 }), code('inactive-boundary-host'));
        assert.throws(() => sim.triggerBoundary('Timer', { tokenSerial: 1, frameId: 1 }), code('invalid-simulation-address'));
        assert.deepEqual(sim.state(), before);
        const after = sim.triggerBoundary('Timer', { tokenSerial: hosts[1].token_serial });
        assert.deepEqual(locations(after), interrupting ? ['Expired', 'Host'] : ['Expired', 'Host', 'Host']);
        assert(after.tokens.some(t => t.serial === hosts[0].token_serial));
        assert.equal(after.transitions.at(-1).via, 'Event');
        assert.deepEqual(locations(sim.reset()), ['Start']);
        assert.deepEqual(sim.boundaryTargets(), []);
      } finally { sim.dispose(); }
    });
  }

  test('interrupting a subprocess frame cancels only its descendants · ' + backend, () => {
    const graphXml = graph(`<startEvent id="Start"/><parallelGateway id="Fork"/><subProcess id="Outer">
      <startEvent id="OuterStart"/><subProcess id="Inner"><startEvent id="InnerStart"/><task id="InnerWork"/><endEvent id="InnerEnd"/>
        <sequenceFlow id="Inside" sourceRef="InnerStart" targetRef="InnerWork"/><sequenceFlow id="InnerDone" sourceRef="InnerWork" targetRef="InnerEnd"/>
      </subProcess><endEvent id="OuterEnd"/><sequenceFlow id="Enter" sourceRef="OuterStart" targetRef="Inner"/><sequenceFlow id="Leave" sourceRef="Inner" targetRef="OuterEnd"/>
      </subProcess><boundaryEvent id="Timer" attachedToRef="Outer"><timerEventDefinition/></boundaryEvent>
      <endEvent id="Expired"/><endEvent id="Done"/>`,
      [['In', 'Start', 'Fork'], ['A', 'Fork', 'Outer'], ['B', 'Fork', 'Outer'], ['Event', 'Timer', 'Expired'], ['Next', 'Outer', 'Done']]);
    const sim = api.createSimulator(graphXml, 'P');
    try {
      sim.step(); sim.step();
      for (let i = 0; i < 2; i++) {
        sim.step({ serial: at(sim, 'Outer').serial });
        sim.step({ serial: at(sim, 'OuterStart').serial });
        sim.step({ serial: at(sim, 'Inner').serial });
        sim.step({ serial: at(sim, 'InnerStart').serial });
      }
      const before = sim.state();
      const [{ frame_id: cancel }, { frame_id: keep }] = sim.boundaryTargets();
      assert.notEqual(cancel, keep);
      const after = sim.triggerBoundary('Timer', { frameId: cancel });
      assert.deepEqual(locations(after), ['Expired', 'InnerWork']);
      assert.equal(after.tokens.find(t => t.at === 'InnerWork').serial, before.tokens.filter(t => t.at === 'InnerWork')[1].serial);
      assert.equal(sim.boundaryTargets()[0].frame_id, keep);
      let state = sim.step({ serial: at(sim, 'InnerWork').serial });
      state = sim.step({ serial: at(sim, 'InnerEnd').serial });
      assert.deepEqual(locations(state), ['Expired', 'OuterEnd']);
      assert.deepEqual(locations(sim.step({ serial: at(sim, 'OuterEnd').serial })), ['Done', 'Expired']);
    } finally { sim.dispose(); }
  });
}

test('inclusive join ignores tokens in another instance of the same subprocess', () => {
  const nested = inclusive.xml.match(/<process id="P">([\s\S]*)<\/process>/)[1];
  const doc = graph('<startEvent id="OuterStart"/><parallelGateway id="Fork"/><subProcess id="Sub">' +
    nested + '</subProcess><endEvent id="OuterEnd"/>',
    [['EnterFork', 'OuterStart', 'Fork'], ['First', 'Fork', 'Sub'], ['Second', 'Fork', 'Sub'], ['Leave', 'Sub', 'OuterEnd']]);
  const sim = bpmn.createSimulator(doc, 'P');
  try {
    sim.step();
    sim.step();
    for (const branch of ['ToA', 'ToB']) {
      sim.step({ serial: at(sim, 'Sub').serial });
      sim.step({ serial: at(sim, 'Start').serial });
      sim.step({ serial: at(sim, 'Split').serial, choices: [branch] });
    }
    sim.step({ serial: at(sim, 'A').serial });
    const joined = sim.step({ serial: at(sim, 'Join').serial });
    assert.deepEqual(locations(joined), ['B', 'Done']);
    assert.notEqual(at(sim, 'B').frame, at(sim, 'Done').frame);
  } finally { sim.dispose(); }
});

test('inclusive joins consume just one arrival per participating flow', () => {
  const doc = graph('<startEvent id="Start"/><parallelGateway id="Fork"/><task id="A"/><task id="B"/><inclusiveGateway id="Join"/><endEvent id="Done"/>',
    [['In', 'Start', 'Fork'], ['A1', 'Fork', 'A'], ['A2', 'Fork', 'A'], ['B1', 'Fork', 'B'],
      ['FromA', 'A', 'Join'], ['FromB', 'B', 'Join'], ['Out', 'Join', 'Done']]);
  const sim = bpmn.createSimulator(doc, 'P');
  try {
    sim.step(); sim.step(); sim.step(); sim.step(); sim.step();
    assert.deepEqual(locations(sim.state()), ['Join', 'Join', 'Join']);
    assert.deepEqual(locations(sim.step()), ['Done', 'Join']);
    assert.equal(at(sim, 'Join').arrived_by, 'FromA');
    assert.deepEqual(locations(sim.step({ serial: at(sim, 'Join').serial })), ['Done', 'Done']);
  } finally { sim.dispose(); }
});

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const interrupting of [true, false]) {
    test(`inclusive join reevaluates a scope after a boundary timer · ${interrupting} · ${backend}`, () => {
      const doc = graph(`<startEvent id="Start"/><parallelGateway id="Fork"/>
        <task id="Ready"/><task id="Host"/>
        <boundaryEvent id="Timer" attachedToRef="Host" cancelActivity="${interrupting}"><timerEventDefinition/></boundaryEvent>
        <inclusiveGateway id="Join"/><endEvent id="Done"/>`,
        [['In', 'Start', 'Fork'], ['ToReady', 'Fork', 'Ready'], ['ToHost', 'Fork', 'Host'],
          ['FromReady', 'Ready', 'Join'], ['FromHost', 'Host', 'Join'], ['FromTimer', 'Timer', 'Join'], ['Out', 'Join', 'Done']]);
      const sim = api.createSimulator(doc, 'P');
      try {
        sim.step();
        sim.step();
        sim.step({ serial: at(sim, 'Ready').serial });
        const join = at(sim, 'Join').serial;
        assert.equal(sim.step({ serial: join }).diagnostics[0].code, 'simulation-join');
        const fired = sim.triggerBoundary('Timer', { tokenSerial: at(sim, 'Host').serial });
        assert.deepEqual(locations(fired), interrupting ? ['Join', 'Join'] : ['Host', 'Join', 'Join']);
        assert(fired.tokens.some(token => token.arrived_by === 'FromTimer'));
        if (!interrupting) {
          assert.equal(sim.step({ serial: join }).diagnostics[0].code, 'simulation-join');
          sim.step({ serial: at(sim, 'Host').serial });
        }
        assert.deepEqual(locations(sim.step({ serial: join })), ['Done']);
      } finally { sim.dispose(); }
    });
  }
}
