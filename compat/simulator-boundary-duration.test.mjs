import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const fixture = (suffix = '') => readFileSync(
  new URL('./fixtures/simulator-boundary-duration' + suffix + '.bpmn', import.meta.url), 'utf8',
);
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const tokens = state => state.tokens.map(({ serial, at }) => [serial, at]);
const target = { boundary_id: 'Reminder', host_id: 'Review' };
const inactive = error => error.diagnostic?.code === 'inactive-boundary-host' &&
  error.diagnostic.element_id === 'Reminder';

const bpmnUri = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const xsiUri = 'http://www.w3.org/2001/XMLSchema-instance';
const descriptor = {
  name: 'Replacement', prefix: 'bpmn', uri: bpmnUri,
  xml: { tagAlias: 'lowerCase', typePrefix: 't' },
};
const timerType = {
  name: 'TimerEventDefinition', superClass: ['EventDefinition'],
  properties: [{ name: 'customTimeSpec', type: 'Expression' }],
};
const durationProperty = { name: 'timeDuration', type: 'Expression', xml: { serialize: 'xsi:type' } };
const timerWithDuration = { ...timerType, properties: [...timerType.properties, durationProperty] };

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [label, suffix] of [['task', ''], ['subprocess', '-frame']]) {
    test(`one-shot ${label} boundary duration · ${backend}`, () => {
      const doc = api.parse(fixture(suffix));
      assert.deepEqual(api.validateSimulation(doc, 'BoundaryTimerProcess'), []);
      const sim = api.createSimulator(doc, 'BoundaryTimerProcess');
      try {
        assert.deepEqual(tokens(sim.step()), [[2, 'Review']]);
        assert.deepEqual(sim.boundaryTargets(), [{ ...target, token_serial: 2 }]);
        const first = sim.triggerBoundary('Reminder', { tokenSerial: 2 });
        assert.deepEqual(tokens(first), [[2, 'Review'], [3, 'Escalate']]);
        assert.deepEqual(first.transitions.slice(-2), [
          { token: 2, from: 'Review', to: 'Reminder', action: 'trigger-boundary' },
          { token: 3, from: 'Reminder', to: 'Escalate', via: 'FromReminder', action: 'flow' },
        ]);
        assert.deepEqual(sim.boundaryTargets(), []);
        assert.throws(() => sim.triggerBoundary('Reminder', { tokenSerial: 2 }), inactive);
        assert.throws(() => sim.triggerBoundary('Reminder'), inactive);
        assert.deepEqual(sim.state(), first);

        if (suffix) {
          const inside = sim.step({ serial: 2 });
          assert.deepEqual(tokens(inside), [[3, 'Escalate'], [4, 'SubStart']]);
          assert.equal(inside.tokens[1].frame, 4);
          assert.equal(inside.transitions.at(-1).action, 'enter-subprocess');
          assert.deepEqual(sim.boundaryTargets(), []);
          assert.throws(() => sim.triggerBoundary('Reminder', { frameId: 4 }), inactive);
          assert.deepEqual(sim.state(), inside);
        }

        assert.deepEqual(tokens(sim.reset()), [[1, 'Start']]);
        sim.step();
        if (suffix) {
          const inside = sim.step({ serial: 2 });
          assert.deepEqual(tokens(inside), [[3, 'SubStart']]);
          assert.deepEqual(sim.boundaryTargets(), [{ ...target, frame_id: 3 }]);
          const fired = sim.triggerBoundary('Reminder', { frameId: 3 });
          assert.deepEqual(tokens(fired), [[3, 'SubStart'], [4, 'Escalate']]);
          assert.equal(fired.transitions.at(-2).token, 2);
          assert.equal(fired.tokens[1].frame, 0);
          assert.deepEqual(sim.boundaryTargets(), []);
          assert.throws(() => sim.triggerBoundary('Reminder', { frameId: 3 }), inactive);
          assert.deepEqual(sim.state(), fired);
        } else {
          assert.deepEqual(tokens(sim.triggerBoundary('Reminder')), [[2, 'Review'], [3, 'Escalate']]);
        }
      } finally {
        sim.dispose();
      }
    });
  }

  const xml = fixture().replace('<bpmn:definitions ', `<bpmn:definitions xmlns:xsi="${xsiUri}" `);
  const typed = type => xml.replace('<bpmn:timeDuration>', `<bpmn:timeDuration xsi:type="${type}">`);
  const generic = xml
    .replace('<bpmn:boundaryEvent ', '<bpmn:flowElement xsi:type="bpmn:tBoundaryEvent" ')
    .replace('</bpmn:boundaryEvent>', '</bpmn:flowElement>')
    .replace('<bpmn:timerEventDefinition>', '<bpmn:eventDefinition xsi:type="bpmn:tTimerEventDefinition">')
    .replace('</bpmn:timerEventDefinition>', '</bpmn:eventDefinition>');
  const cases = [
    ['replacement timer without duration property', xml, { ...descriptor, types: [timerType] }, '', true],
    ['replacement timer with duration property', xml,
      { ...descriptor, types: [timerWithDuration] }, 'bpmn:Expression', true],
    ['custom kind in the duration slot', xml, {
      ...descriptor, prefix: 'vendor', types: [{ name: 'TimeDuration' }],
    }, 'vendor:TimeDuration', true],
    ['qualified expression replacement', xml, {
      ...descriptor, prefix: 'vendor', uri: 'urn:vendor',
      types: [{ name: 'bpmn:Expression', superClass: ['bpmn:BaseElement'] }],
    }, 'bpmn:Expression', true],
    ['formal expression replacement', typed('bpmn:tFormalExpression'), {
      ...descriptor, types: [{ name: 'FormalExpression', superClass: ['Expression'] }],
    }, 'bpmn:FormalExpression', true],
    ['boundary replacement', xml, { ...descriptor, types: [{
      name: 'BoundaryEvent', superClass: ['CatchEvent'],
      properties: [
        { name: 'attachedToRef', type: 'Activity', isAttr: true, isReference: true },
        { name: 'cancelActivity', type: 'Boolean', isAttr: true },
      ],
    }] }, 'bpmn:Expression', true],
    ['generic boundary and timer', generic, undefined, 'bpmn:Expression', false],
    ['generic boundary head replacement', generic, {
      ...descriptor, types: [{ name: 'FlowElement', superClass: ['BaseElement'] }],
    }, 'bpmn:Expression', true],
    ['generic timer head replacement', generic, {
      ...descriptor, types: [{ name: 'EventDefinition', superClass: ['RootElement'] }],
    }, 'bpmn:Expression', true],
    ['unrelated vendor extension', xml, {
      name: 'Vendor', prefix: 'vendor', uri: 'urn:vendor',
      types: [timerType, { name: 'Expression' }],
    }, 'bpmn:Expression', false],
    ['canonical formal expression', typed('bpmn:tFormalExpression'), undefined, 'bpmn:FormalExpression', false],
    ['padded canonical formal expression', typed('  bpmn:tFormalExpression  '), undefined, 'bpmn:Expression', false],
  ];
  for (const [label, source, extension, durationKind, repeatable] of cases) {
    test(`boundary duration with ${label} · ${backend}`, () => {
      const doc = api.parse(source, extension ? [extension] : []);
      const duration = doc.model.elements.find(element =>
        element.uri === bpmnUri && element.tag === 'timeDuration');
      assert.ok(duration);
      assert.equal(duration.type_name, durationKind);
      assert.equal(duration.text, 'PT15M');
      assert.equal(doc.model.elements[duration.parent].type_name, 'bpmn:TimerEventDefinition');
      assert.deepEqual(api.validateSimulation(doc, 'BoundaryTimerProcess'), []);
      const sim = api.createSimulator(doc, 'BoundaryTimerProcess');
      try {
        const host = { tokenSerial: 2 };
        const targets = [{ ...target, token_serial: 2 }];
        assert.deepEqual(tokens(sim.step()), [[2, 'Review']]);
        assert.deepEqual(sim.boundaryTargets(), targets);
        const first = sim.triggerBoundary('Reminder', host);
        assert.deepEqual(tokens(first), [[2, 'Review'], [3, 'Escalate']]);
        if (repeatable) {
          assert.deepEqual(sim.boundaryTargets(), targets);
          const second = sim.triggerBoundary('Reminder', host);
          assert.deepEqual(tokens(second), [[2, 'Review'], [3, 'Escalate'], [4, 'Escalate']]);
          assert.deepEqual(second.transitions.slice(-2), [
            { token: 2, from: 'Review', to: 'Reminder', action: 'trigger-boundary' },
            { token: 4, from: 'Reminder', to: 'Escalate', via: 'FromReminder', action: 'flow' },
          ]);
          assert.deepEqual(sim.boundaryTargets(), targets);
        } else {
          assert.deepEqual(sim.boundaryTargets(), []);
          assert.throws(() => sim.triggerBoundary('Reminder', host), inactive);
          assert.deepEqual(sim.state(), first);
        }
      } finally {
        sim.dispose();
      }
    });
  }
}
