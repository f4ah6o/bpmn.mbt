import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';
import { compareIndependent } from './independent.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
for (const vendor of ['camunda', 'zeebe']) {
  test('typed interchange using the upstream ' + vendor + ' descriptor', async () => {
    const descriptor = json(new URL(import.meta.resolve(vendor + '-bpmn-moddle/resources/' + vendor + '.json')));
    const classic = vendor === 'camunda';
    const payload = classic
      ? '<v:executionListener event="start" class="sample.Listener"/><v:inputOutput><v:inputParameter name="id">${order.id}</v:inputParameter></v:inputOutput>'
      : '<v:taskDefinition type="submit" retries="3"/><v:ioMapping><v:input source="=order.id" target="id"/></v:ioMapping>';
    const source = `<definitions xmlns="${model}" xmlns:v="${descriptor.uri}" targetNamespace="urn:test">
      <process id="P"><serviceTask id="T" ${classic ? 'v:asyncBefore="true" v:class="sample.Worker"' : ''}>
        <extensionElements>${payload}</extensionElements>
      </serviceTask></process></definitions>`;
    const reader = new BpmnModdle({ [vendor]: descriptor });
    const exported = bpmn.stringify(bpmn.parse(source));
    const { rootElement, elementsById, warnings } = await reader.fromXML(exported);
    assert.deepEqual(warnings, []);
    const task = elementsById.T;
    const [first, second] = task.extensionElements.values;
    if (classic) {
      assert.equal(task.asyncBefore, true);
      assert.equal(task.class, 'sample.Worker');
      assert.equal(first.$type, 'camunda:ExecutionListener');
      assert.equal(first.event, 'start');
      assert.equal(first.class, 'sample.Listener');
      assert.equal(second.$type, 'camunda:InputOutput');
      assert.equal(second.inputParameters[0].name, 'id');
      assert.equal(second.inputParameters[0].value, '${order.id}');
      first.event = 'end';
    } else {
      assert.equal(first.$type, 'zeebe:TaskDefinition');
      assert.equal(first.type, 'submit');
      assert.equal(first.retries, '3');
      assert.equal(second.$type, 'zeebe:IoMapping');
      assert.equal(second.inputParameters[0].target, 'id');
      assert.equal(second.inputParameters[0].source, '=order.id');
      first.retries = '4';
    }
    const { xml } = await reader.toXML(rootElement);
    const valid = await validateModel(bpmn, { xml }, { vendors: { warnUnknown: true } });
    assert.deepEqual(valid.diagnostics.filter(d => d.code.startsWith('vendor-')), []);
    assert.equal(valid.valid, true, JSON.stringify(valid.diagnostics));
    const reread = await reader.fromXML(bpmn.stringify(bpmn.parse(xml)));
    const edited = reread.elementsById.T.extensionElements.values[0];
    assert.equal(classic ? edited.event : edited.retries, classic ? 'end' : '4');
    if (classic) first.event = 'wrong';
    else first.retries = '-3';
    const invalid = await validateModel(bpmn, await reader.toXML(rootElement), { vendors: true });
    assert.ok(invalid.diagnostics.some(d => d.code.startsWith('vendor-') && d.severity === 'error'));
  });
}

function compare(source) {
  return compareIndependent(source, bpmn.stringify(bpmn.parse(source)));
}
for (const name of ['miwg-elements.bpmn', 'miwg-fixture.bpmn']) {
  test('bpmnlint and bpmn-moddle exchange ' + name, () => compare(readFileSync(new URL(name, import.meta.url), 'utf8')));
}

// MIWG references © BPMN MIWG contributors (CC BY 3.0). See miwg.md.
if (process.env.MIWG_REFERENCE_DIR) {
  const manifest = json(new URL('miwg.json', import.meta.url));
  for (const [name, hash] of Object.entries(manifest.files)) {
    test('bpmnlint and bpmn-moddle MIWG ' + name, async () => {
      const bytes = readFileSync(join(process.env.MIWG_REFERENCE_DIR, name));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
      const latin = /^<\?xml[^?]+encoding="ISO-8859-1"/i.test(bytes.toString('ascii', 0, 128));
      await compare(latin ? bytes.toString('latin1').replace(/encoding="ISO-8859-1"/i, 'encoding="UTF-8"') : bytes.toString('utf8'));
    });
  }
}
