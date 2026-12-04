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
const vendor = {
  name: 'Vendor', prefix: 'vendor', uri: 'urn:vendor',
  types: [timerType, { name: 'Expression' }],
};

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [label, suffix] of [['task', ''], ['subprocess', '-frame']]) {
    test(`one-shot ${label} boundary duration · ${backend}`, () => {
      const padded = suffix ? '&#9;0&#10;&#13;' : ' false ';
      const doc = api.parse(fixture(suffix).replace('cancelActivity="false"', `cancelActivity="${padded}"`));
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

    test(`XML-padded ${label} completes like its interoperable export · ${backend}`, () => {
      const padded = suffix ? '&#9;0&#10;&#13;' : ' false ';
      const doc = api.parse(fixture(suffix).replace('cancelActivity="false"', `cancelActivity="${padded}"`));
      const before = api.stringify(doc);
      const exported = api.stringifyInteroperable(doc);
      assert.equal(exported, before.replace(`cancelActivity="${padded}"`, 'cancelActivity="false"'));

      function run(model) {
        const sim = api.createSimulator(model, 'BoundaryTimerProcess');
        try {
          sim.step();
          if (suffix) sim.step({ serial: 2 });
          const ordinary = suffix ? [3, 'SubStart'] : [2, 'Review'];
          const timeout = suffix ? 4 : 3;
          const host = suffix ? { frameId: 3 } : { tokenSerial: 2 };
          const fired = sim.triggerBoundary('Reminder', host);
          assert.deepEqual(tokens(fired), [ordinary, [timeout, 'Escalate']]);
          assert.deepEqual(sim.boundaryTargets(), []);
          sim.step({ serial: timeout });
          const endedTimeout = sim.state().tokens.find(token => token.at === 'TimeoutEnd');
          assert.ok(endedTimeout);
          assert.deepEqual(tokens(sim.step({ serial: endedTimeout.serial })), [ordinary]);
          for (let step = 0; step < (suffix ? 4 : 2); step++) sim.step();
          const complete = sim.state();
          assert.deepEqual(complete.tokens, []);
          assert.deepEqual(complete.diagnostics, []);
          assert.equal(complete.transitions.at(-1).action, 'end');
          assert.equal(complete.transitions.at(-1).from, 'NormalEnd');
          assert.ok(complete.transitions.every(transition => transition.action !== 'cancel'));
          return complete;
        } finally {
          sim.dispose();
        }
      }
      assert.deepEqual(run(doc), run(api.parse(exported)));
      assert.equal(api.stringify(doc), before);
    });
  }

  const xml = fixture().replace('<bpmn:definitions ', `<bpmn:definitions xmlns:xsi="${xsiUri}" `);
  const typed = type => xml.replace('<bpmn:timeDuration>', `<bpmn:timeDuration xsi:type="${type}">`);
  const vendorRef = xml
    .replace('<bpmn:definitions ', '<bpmn:definitions xmlns:v="urn:vendor" ')
    .replace('<bpmn:boundaryEvent ', '<bpmn:boundaryEvent v:eventDefinitionRef="custom-policy" ');
  const inline = '<bpmn:timerEventDefinition><bpmn:timeDuration>PT15M</bpmn:timeDuration></bpmn:timerEventDefinition>';
  const referenced = xml
    .replace(inline, '<bpmn:eventDefinitionRef>q:SharedTimer</bpmn:eventDefinitionRef>')
    .replace('<bpmn:definitions ', '<bpmn:definitions xmlns:q="urn:bpmn-mbt:boundary-timer" ')
    .replace('</bpmn:definitions>', inline.replace('<bpmn:timerEventDefinition>',
      '<bpmn:timerEventDefinition id="SharedTimer">') + '</bpmn:definitions>');
  const generic = xml
    .replace('<bpmn:boundaryEvent ', '<bpmn:flowElement xsi:type="bpmn:tBoundaryEvent" ')
    .replace('</bpmn:boundaryEvent>', '</bpmn:flowElement>')
    .replace('<bpmn:timerEventDefinition>', '<bpmn:eventDefinition xsi:type="bpmn:tTimerEventDefinition">')
    .replace('</bpmn:timerEventDefinition>', '</bpmn:eventDefinition>');

  const schema = JSON.parse(readFileSync(new URL('../upstream/schema/bpmn.json', import.meta.url)));
  const replacement = (name, overrides = {}) => ({
    ...descriptor, types: [{ ...schema.types.find(type => type.name === name), ...overrides }],
  });
  const flag = 'cancelActivity="false"';
  const paddedFlag = 'cancelActivity="&#9;0&#10;&#13;"';
  const paddedFalse = xml.replace(flag, 'cancelActivity=" false "');
  const boundaryPolicy = properties => ({
    name: 'Custom', uri: bpmnUri, prefix: 'custom',
    types: [{ name: 'BoundaryPolicy', extends: ['bpmn:BoundaryEvent'], properties }],
  });
  const redefinedFlag = boundaryPolicy([{
    name: 'cancelActivity', isAttr: true, redefines: 'bpmn:BoundaryEvent#cancelActivity',
    type: 'Boolean', default: true,
  }]);
  const typedEvent = xml
    .replace('<bpmn:boundaryEvent ', `<bpmn:event xmlns:t="${bpmnUri}" xsi:type="t:tBoundaryEvent" `)
    .replace('</bpmn:boundaryEvent>', '</bpmn:event>');
  const paddedEvent = typedEvent.replace(flag, paddedFlag);
  const paddingCases = [
    ['canonical substitution heads', generic.replace(flag, paddedFlag), undefined, true],
    ['an Event head with identical replacement metadata', paddedEvent, replacement('Event'), false],
    ['an Event head with a qualified replacement key', paddedEvent, {
      ...descriptor, prefix: 'vendor', types: [{
        name: 'bpmn:Event', superClass: ['bpmn:FlowNode'],
      }],
    }, false],
    ['a typed event without Event ancestry', paddedEvent,
      replacement('CatchEvent', { superClass: ['FlowNode'] }), false],
    ['a same-URI custom event tag coerced by xsi:type', paddedEvent.replaceAll('bpmn:event', 'bpmn:customEvent'),
      undefined, false],
    ['an unrelated vendor extension', xml.replace(flag, paddedFlag), vendor, true],
    ['padded false on an explicitly redefined Boolean flag', paddedFalse, redefinedFlag, false],
    ['exact false on an explicitly redefined Boolean flag', xml, redefinedFlag, true],
    ['padded false with an unrelated same-URI trait', paddedFalse,
      boundaryPolicy([{ name: 'otherFlag', isAttr: true, type: 'Boolean', default: true }]), true],
    ['a referenced timer', referenced.replace(flag, paddedFlag), undefined, false],
    ['the exact false on a referenced timer', referenced, undefined, true],
    ['a replacement boundary with identical metadata', xml.replace(flag, paddedFlag), replacement('BoundaryEvent'), false],
    ['the exact false on a replacement boundary', xml, replacement('BoundaryEvent'), true],
    ['a replacement timer with identical metadata', xml.replace(flag, paddedFlag), replacement('TimerEventDefinition'), false],
    ['a replacement flow element head', generic.replace(flag, paddedFlag), replacement('FlowElement'), false],
    ['a replacement event definition head', generic.replace(flag, paddedFlag), replacement('EventDefinition'), false],
    ['a boundary without FlowElement ancestry', generic.replace(flag, paddedFlag),
      replacement('FlowNode', { superClass: ['BaseElement'] }), false],
    ['a rebound type prefix', xml.replace(flag, paddedFlag)
      .replace('<bpmn:boundaryEvent ', '<bpmn:boundaryEvent xmlns:t="urn:custom" xsi:type="t:tBoundaryEvent" '),
    undefined, false],
    ['a noncanonical xsi:type', xml.replace(flag, paddedFlag)
      .replace('<bpmn:timerEventDefinition>', '<bpmn:timerEventDefinition xsi:type="bpmn:TimerEventDefinition">'),
    undefined, false],
    ['a same-URI custom timer tag coerced by xsi:type', xml.replace(flag, paddedFlag)
      .replaceAll('bpmn:timerEventDefinition', 'bpmn:customTimer')
      .replace('<bpmn:customTimer>', '<bpmn:customTimer xsi:type="bpmn:tTimerEventDefinition">'),
    undefined, false],
    ['a descriptor-backed BPMN attribute override', xml.replace(flag, paddedFlag), {
      ...descriptor, prefix: 'custom', types: [{
        name: 'Policy', extends: ['bpmn:BoundaryEvent'],
        properties: [{ name: 'cancelActivity', type: 'String', isAttr: true }],
      }],
    }, false],
  ];
  const lexicalControls = [
    '', 'cancelActivity=" true "', 'cancelActivity="&#9;1&#13;"', 'cancelActivity=" False "',
    'cancelActivity="&#xA0;false&#xA0;"', 'cancelActivity="fa&#9;lse"',
    'bpmn:cancelActivity=" false "', 'xmlns:v="urn:vendor" v:cancelActivity="false"',
  ];
  for (const attr of lexicalControls) {
    paddingCases.push([attr || 'an omitted flag', xml.replace(flag, attr), undefined, false]);
  }
  for (const [label, source, extension, keepsHost] of paddingCases) {
    test(`manual boundary trigger with ${label} · ${backend}`, () => {
      const doc = api.parse(source, extension ? [extension] : []);
      assert.deepEqual(api.validateSimulation(doc, 'BoundaryTimerProcess'), []);
      const sim = api.createSimulator(doc, 'BoundaryTimerProcess');
      try {
        assert.deepEqual(tokens(sim.step()), [[2, 'Review']]);
        const fired = sim.triggerBoundary('Reminder', { tokenSerial: 2 });
        assert.deepEqual(tokens(fired), keepsHost ? [[2, 'Review'], [3, 'Escalate']] : [[3, 'Escalate']]);
        assert.equal(fired.transitions.some(transition => transition.action === 'cancel'), !keepsHost);
      } finally {
        sim.dispose();
      }
    });
  }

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
    ['canonical typed Event with exact false', typedEvent, undefined, 'bpmn:Expression', true],
    ['canonical typed Event with padded false', typedEvent.replace(flag, 'cancelActivity=" false "'),
      undefined, 'bpmn:Expression', true],
    ['canonical typed Event with padded zero', paddedEvent, undefined, 'bpmn:Expression', true],
    ['generic boundary head replacement', generic, {
      ...descriptor, types: [{ name: 'FlowElement', superClass: ['BaseElement'] }],
    }, 'bpmn:Expression', true],
    ['generic timer head replacement', generic, {
      ...descriptor, types: [{ name: 'EventDefinition', superClass: ['RootElement'] }],
    }, 'bpmn:Expression', true],
    ['generic boundary head shadowed by a different prefix', generic, {
      ...descriptor, prefix: 'vendor', types: [{ name: 'FlowElement', superClass: ['bpmn:BaseElement'] }],
    }, 'bpmn:Expression', true],
    ['generic timer head shadowed by a different prefix', generic, {
      ...descriptor, prefix: 'vendor', types: [{ name: 'EventDefinition', superClass: ['bpmn:RootElement'] }],
    }, 'bpmn:Expression', true],
    ['unrelated vendor extension', xml, vendor, 'bpmn:Expression', false],
    ['generic boundary and timer with an unrelated vendor extension',
      generic, vendor, 'bpmn:Expression', false],
    ['foreign eventDefinitionRef attribute', vendorRef, undefined, 'bpmn:Expression', false],
    ['genuine referenced timer', referenced, undefined, 'bpmn:Expression', true],
    ['padded canonical formal expression', typed('  bpmn:tFormalExpression  '), undefined, 'bpmn:Expression', false],
  ];
  for (const [tag, customType, xsiType, superclass, durationKind] of [
    ['boundaryEvent', 'BoundaryEvent', 'BoundaryEvent', 'CatchEvent', 'bpmn:Expression'],
    ['timerEventDefinition', 'TimerEventDefinition', 'TimerEventDefinition', 'EventDefinition', 'bpmn:Expression'],
    ['timeDuration', 'TimeDuration', 'FormalExpression', 'Expression', 'bpmn:FormalExpression'],
  ]) {
    const source = xml.replace(`<bpmn:${tag}`, `<bpmn:${tag} xsi:type="bpmn:t${xsiType}"`);
    const extension = {
      ...descriptor, prefix: 'vendor', xml: { ...descriptor.xml, typePrefix: 'v' },
      types: [{ name: customType, superClass: [`bpmn:${superclass}`] }],
    };
    cases.push([`canonical xsi:type on ${tag}`, source, undefined, durationKind, false]);
    cases.push([`canonical xsi:type on a shadowed ${tag}`, source, extension, durationKind, true]);
  }
  for (const [value, repeatable] of [
    ['PT0.5S', false], ['PT0H15M', false], ['P1D', false],
    ['P2W', true], ['PT0,5S', true], ['P1.5D', true], ['-PT15M', true],
    ['PT0S', true], ['P0D', true], ['PT0.000S', true],
  ]) {
    cases.push([`literal text ${value}`, xml.replace('>PT15M<', `>${value}<`),
      undefined, 'bpmn:Expression', repeatable, value]);
  }
  for (const [label, source, extension, durationKind, repeatable, value = 'PT15M'] of cases) {
    test(`boundary duration with ${label} · ${backend}`, () => {
      const doc = api.parse(source, extension ? [extension] : []);
      const duration = doc.model.elements.find(element =>
        element.uri === bpmnUri && element.tag === 'timeDuration');
      assert.ok(duration);
      assert.equal(duration.type_name, durationKind);
      assert.equal(duration.text, value);
      assert.equal(doc.model.elements[duration.parent].type_name, 'bpmn:TimerEventDefinition');
      assert.deepEqual(api.validateSimulation(doc, 'BoundaryTimerProcess'), []);
      const before = api.stringify(doc);
      if (source === vendorRef) assert.match(before, /v:eventDefinitionRef="custom-policy"/);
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
        assert.equal(api.stringify(doc), before);
      } finally {
        sim.dispose();
      }
    });
  }

  test(`inline timer with a genuine reference stays unsupported · ${backend}`, () => {
    const source = referenced.replace('<bpmn:eventDefinitionRef>',
      inline + '<bpmn:eventDefinitionRef>');
    assert.ok(api.validateSimulation(api.parse(source), 'BoundaryTimerProcess').some(issue =>
      issue.code === 'simulation-unsupported' && issue.element_id === 'Reminder'));
  });

  for (const [tag, type, superclass] of [
    ['timerEventDefinition', 'TimerEventDefinition', 'EventDefinition'],
    ['boundaryEvent', 'BoundaryEvent', 'CatchEvent'],
  ]) {
    test(`shadowed concrete ${tag} stays unsupported · ${backend}`, () => {
      const extension = {
        ...descriptor, prefix: 'vendor', types: [{ name: type, superClass: [`bpmn:${superclass}`] }],
      };
      const source = xml.replace(`<bpmn:${tag}`, `<bpmn:${tag} xsi:type="bpmn:t${type}"`);
      assert.ok(api.validateSimulation(api.parse(source, [extension]), 'BoundaryTimerProcess').some(issue =>
        issue.code === 'simulation-unsupported' && issue.element_id === 'Reminder'));
    });
  }
}
