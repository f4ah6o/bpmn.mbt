import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const errorCode = (code) => (error) => error.diagnostic?.code === code;

function templates() {
  const xml = fixture('extensions.bpmn');
  const first = JSON.parse(fixture('vendor-template.json'));
  const second = { ...first, version: 2, properties: [first.properties[0]] };
  const editor = bpmn.createEditor({ xml });
  try {
    const applied = editor.apply({ type: 'applyTemplate', id: 'Work', template: first });
    assert.match(applied.xml, /modelerTemplateVersion="1"/);
    assert.match(applied.xml, /key="queue"/);
    for (const type of ['unlinkTemplate', 'removeTemplate']) {
      assert.throws(() => editor.apply({ type, id: 'Work' }), errorCode('invalid-command'));
    }
    const reopened = bpmn.createEditor(applied);
    try {
      assert.throws(() => reopened.apply({
        type: 'applyTemplate', id: 'Work', template: second,
      }), errorCode('previous-template-required'));
      const updated = reopened.apply({ type: 'applyTemplate', id: 'Work', template: second, previous: first });
      assert.match(updated.xml, /modelerTemplateVersion="2"/);
      assert.doesNotMatch(updated.xml, /key="queue"/);
      assert.equal(reopened.undo().xml, applied.xml);
    } finally {
      reopened.dispose();
    }
    const conditional = structuredClone(first);
    conditional.properties[0].id = 'mode';
    conditional.properties[1].condition = { property: 'mode', equals: 'enabled' };
    assert(bpmn.validateTemplate(conditional).some((issue) => /conditional fields/.test(issue.message)));
    const generated = structuredClone(first);
    generated.properties[1].generatedValue = { type: 'uuid' };
    assert(bpmn.validateTemplate(generated).some((issue) => /Generated/.test(issue.message)));
  } finally {
    editor.dispose();
  }
}

function simulation() {
  const boundary = { xml: fixture('collaboration.bpmn') };
  assert(bpmn.validateSimulation(boundary, 'Process').some((d) =>
    d.code === 'simulation-unsupported' && d.element_id === 'Boundary'));
  const xml = fixture('intake.bpmn').replaceAll('exclusiveGateway', 'inclusiveGateway');
  assert(bpmn.validateSimulation({ xml }, 'Intake').some((d) =>
    d.code === 'simulation-unsupported' && d.element_id === 'Decision'));
}

const probes = { templates, simulation };
const { positionals } = parseArgs({ allowPositionals: true });
for (const name of positionals.length ? positionals : Object.keys(probes)) {
  assert(Object.hasOwn(probes, name), 'Unknown probe: ' + name);
  await probes[name]();
  console.log(name + ' · confirmed');
}
