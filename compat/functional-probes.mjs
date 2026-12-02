import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const errorCode = (code) => (error) => error.diagnostic?.code === code;

function commands() {
  const editor = bpmn.createEditor({ xml: fixture('intake.bpmn') });
  try {
    const before = editor.state();
    for (const command of [
      { type: 'append', id: 'Added', source: 'Review', elementType: 'Task' },
      { type: 'replace', id: 'Review', elementType: 'ServiceTask' },
      { type: 'updateWaypoints', id: 'ToReview', points: [{ x: 10, y: 20 }, { x: 40, y: 20 }] },
    ]) {
      assert.throws(() => editor.apply(command), errorCode('invalid-command'));
      assert.equal(editor.state().xml, before.xml);
    }
  } finally {
    editor.dispose();
  }
}

async function qnames() {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:tns="urn:test" targetNamespace="urn:test">
    <process id="P"><task id="A"/><task id="B"/><sequenceFlow id="F" sourceRef="tns:A" targetRef="B"/></process>
    </definitions>`;
  const source = (doc) => doc.model.references.find((r) => r.property === 'sourceRef');
  const local = bpmn.parse(xml);
  assert.equal(local.model.elements[source(local).target].id, 'A');
  const moddle = new BpmnModdle();
  const reserialized = bpmn.stringify(local);
  assert.match(reserialized, /sourceRef="tns:A"/);
  const parsed = await moddle.fromXML(reserialized);
  assert(parsed.warnings.some((w) => w.message.includes('unresolved reference <tns:A>')));
  assert.equal(parsed.elementsById.F.sourceRef, undefined);
  const converted = await moddle.toXML(parsed.rootElement);
  assert.equal(source(bpmn.parse(converted.xml)), undefined);
  const unqualified = await moddle.fromXML(reserialized.replace('sourceRef="tns:A"', 'sourceRef="A"'));
  assert.equal(unqualified.elementsById.F.sourceRef.id, 'A');
}

function properties() {
  const editor = bpmn.createEditor({ xml: fixture('intake.bpmn') });
  try {
    assert.match(editor.state().xml, /<bpmn:conditionExpression>approved<\/bpmn:conditionExpression>/);
    assert.deepEqual(editor.properties('ToApprove').map((property) => property.key), ['name']);
    assert.throws(() => editor.apply({
      type: 'setProperty', id: 'ToApprove', property: 'conditionExpression', value: 'revised',
    }), errorCode('unsupported-property'));
  } finally {
    editor.dispose();
  }
}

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

const probes = { commands, qnames, properties, templates, simulation };
const { positionals } = parseArgs({ allowPositionals: true });
for (const name of positionals.length ? positionals : Object.keys(probes)) {
  assert(Object.hasOwn(probes, name), 'Unknown probe: ' + name);
  await probes[name]();
  console.log(name + ' · confirmed');
}
