import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const fixture = (name) => readFileSync(new URL(`./fixtures/task-default/${name}.bpmn`, import.meta.url), 'utf8');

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
}
