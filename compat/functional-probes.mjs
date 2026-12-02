import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');

function simulation() {
  const boundary = { xml: fixture('collaboration.bpmn') };
  assert(bpmn.validateSimulation(boundary, 'Process').some((d) =>
    d.code === 'simulation-unsupported' && d.element_id === 'Boundary'));
  const xml = fixture('intake.bpmn').replaceAll('exclusiveGateway', 'inclusiveGateway');
  assert(bpmn.validateSimulation({ xml }, 'Intake').some((d) =>
    d.code === 'simulation-unsupported' && d.element_id === 'Decision'));
}

const probes = { simulation };
const { positionals } = parseArgs({ allowPositionals: true });
for (const name of positionals.length ? positionals : Object.keys(probes)) {
  assert(Object.hasOwn(probes, name), 'Unknown probe: ' + name);
  await probes[name]();
  console.log(name + ' · confirmed');
}
