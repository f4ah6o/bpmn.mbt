import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');

function additionalSimulation() {
  const diagram = fixture('intake.bpmn');
  for (const gateway of ['eventBasedGateway', 'complexGateway']) {
    const xml = diagram.replaceAll('exclusiveGateway', gateway);
    assert(bpmn.validateSimulation({ xml }, 'Intake').some((issue) =>
      issue.code === 'simulation-unsupported' && issue.element_id === 'Decision'));
  }
}

const probes = { additionalSimulation };
const { positionals } = parseArgs({ allowPositionals: true });
for (const name of positionals.length ? positionals : Object.keys(probes)) {
  assert(Object.hasOwn(probes, name), 'Unknown probe: ' + name);
  await probes[name]();
  console.log(name + ' · confirmed');
}
