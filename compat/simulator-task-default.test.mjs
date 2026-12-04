import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const fixture = (name) => readFileSync(new URL(`./fixtures/task-default/${name}.bpmn`, import.meta.url), 'utf8');
const bpmnUri = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const bpmnExtension = {
  name: 'Replacement', prefix: 'bpmn', uri: bpmnUri,
  xml: { tagAlias: 'lowerCase', typePrefix: 't' },
};

// These XSD-valid fixtures were also run on Camunda 7.24.0 and Flowable 7.2.0.
const cases = [
  ['default-with-ordinary', [['Proceed', 'Accepted']]],
  ['typed-padded', [['Proceed', 'Accepted']]],
  ['no-default', [['Proceed', 'Accepted'], ['Fallback', 'Exception']]],
  ['sole-fallback', [['Fallback', 'Exception']]],
];

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`task default routes engine comparison fixtures · ${backend}`, () => {
    for (const [name, expected] of cases) {
      const doc = api.parse(fixture(name));
      assert.deepEqual(api.validateSimulation(doc, 'P'), [], name);
      const before = api.stringify(doc);
      const sim = api.createSimulator(doc, 'P');
      try {
        assert.deepEqual(sim.step().tokens.map((token) => token.at), ['Review'], name);
        assert.deepEqual(sim.step().tokens.map((token) => [token.arrived_by, token.at]), expected, name);
        assert.equal(api.stringify(doc), before, name);
      } finally { sim.dispose(); }
    }

    for (const xml of [
      fixture('wrong-default'),
      fixture('typed-padded').replace('default="Fallback"', 'default="AcceptedDone"'),
    ]) {
      const doc = api.parse(xml);
      const issues = api.validateSimulation(doc, 'P');
      assert.deepEqual(issues.map(({ code, element_id }) => [code, element_id]), [
        ['simulation-unsupported', 'Review'],
      ]);
      assert.match(issues[0].message, /^Task default must reference/);
      assert.throws(() => api.createSimulator(doc, 'P'), (error) => {
        return error.diagnostic?.message === issues[0].message;
      });
    }
  });

  test(`padded task defaults preserve public descriptor overrides · ${backend}`, () => {
    const xml = fixture('typed-padded');
    const legacyRoutes = ['Proceed', 'Fallback'];
    const userTask = { name: 'UserTask', superClass: ['ReceiveTask'] };
    const task = {
      name: 'Task', superClass: ['Activity', 'InteractionNode'], extends: ['UserTask'],
      properties: [{ name: 'default', type: 'String', isAttr: true }],
    };
    const variants = [
      ['replacement subtype', [{ ...bpmnExtension, types: [userTask] }], legacyRoutes],
      ['replacement head', [{ ...bpmnExtension, types: [task] }], legacyRoutes],
      ['qualified replacement head', [{
        ...bpmnExtension, prefix: 'vendor', types: [{
          ...task, name: 'bpmn:Task', superClass: ['bpmn:Activity', 'bpmn:InteractionNode'],
          extends: ['bpmn:UserTask'],
        }],
      }], legacyRoutes],
      ['unrelated and nonmatching descriptor entries', [
        { name: 'Vendor', prefix: 'vendor', uri: 'urn:vendor', types: [task, userTask] },
        { ...bpmnExtension, types: [{ name: 'OtherTask', superClass: ['Task'] }] },
        { ...bpmnExtension, types: [{ name: ' Task' }, { name: 'UserTask ' }, { name: ['Task'] }] },
        { ...bpmnExtension, prefix: ['bpmn'], uri: 'urn:nonmatching', types: [userTask] },
        { ...bpmnExtension, types: { name: 'UserTask' } },
      ], ['Proceed']],
    ];
    for (const [label, extensions, expected] of variants) {
      const defaults = expected === legacyRoutes ? ['Fallback', 'AcceptedDone'] : ['Fallback'];
      for (const value of defaults) {
        const context = `${label} / ${value}`;
        const doc = api.parse(xml.replace('default="Fallback"', `default="${value}"`), extensions);
        assert.deepEqual(api.validateSimulation(doc, 'P'), [], context);
        const before = api.stringify(doc);
        const sim = api.createSimulator(doc, 'P');
        try {
          assert.deepEqual(sim.step().tokens.map((token) => token.at), ['Review'], context);
          assert.deepEqual(sim.step().tokens.map((token) => token.arrived_by), expected, context);
          assert.equal(api.stringify(doc), before, context);
        } finally { sim.dispose(); }
      }
    }
  });
}
