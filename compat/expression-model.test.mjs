import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';
import { evaluateExpressions } from '@f12o/bpmn/expressions';

const ns = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const example = (expr, imports = '', namespace = 'urn:root') => ({
  xml: `<definitions xmlns="${ns}" targetNamespace="${namespace}">
  ${imports}<process id="P"><task id="A"/><task id="B"/><task id="C"/>
    <sequenceFlow id="Flow" sourceRef="A" targetRef="B">
      <conditionExpression>${expr}</conditionExpression>
    </sequenceFlow><sequenceFlow id="Other" sourceRef="A" targetRef="C"/>
  </process></definitions>`,
});

test('sampled false and unevaluable do not change structural validity', async () => {
  const document = example('$total &gt; 10');
  const plain = await validateModel(bpmn, document);
  assert.equal(plain.valid, true);
  assert(!('expressions' in plain));
  const sample = await validateModel(bpmn, document, { variables: { total: 5 } });
  assert.equal(sample.valid, true);
  assert.equal(sample.expressions.length, 1);
  assert.equal(sample.expressions[0].value, false);
  assert.equal(sample.expressions[0].location, 'diagram.bpmn');
  assert.equal(evaluateExpressions(document, { total: 20 })[0].value, true);
  const missing = await validateModel(bpmn, document, { variables: {} });
  assert.notEqual(missing.expressions[0].status, 'evaluated');
  assert.equal(missing.valid, true);
});

test('evaluate only reachable and schema-valid models and keep overlapping IDs separate', async () => {
  const root = example('$x = 2', `<import namespace="urn:b" location="b.bpmn" importType="${ns}"/>`);
  const imports = { 'b.bpmn': example('$x = 3', '', 'urn:b'), 'unused.bpmn': example('false()') };
  const report = await validateModel(bpmn, root, { imports, variables: { x: 2 } });
  assert.deepEqual(report.expressions.map(r => [r.location, r.value]), [['diagram.bpmn', true], ['b.bpmn', false]]);
  const invalid = await validateModel(bpmn, {xml:'<invalid/>'}, { variables: {} });
  assert.equal(invalid.checked, false);
  assert(!('expressions' in invalid));
});

test('local XOR vs OR matches, default and incomplete input are distinguishable', async () => {
  const xml = `<definitions xmlns="${ns}" targetNamespace="urn:root"><process id="p">
    <exclusiveGateway id="decision" default="fallback"/><task id="A"/><task id="B"/><task id="C"/>
    <sequenceFlow id="small" sourceRef="decision" targetRef="A">
      <conditionExpression id="lower">$x &lt; 10</conditionExpression></sequenceFlow>
    <sequenceFlow id="medium" sourceRef="decision" targetRef="B">
      <conditionExpression>$y &gt; 0</conditionExpression></sequenceFlow>
    <sequenceFlow id="fallback" sourceRef="decision" targetRef="C"/>
    </process></definitions>`;
  const sample = async (variables, text = xml) => {
    const report = await validateModel(bpmn, { xml: text }, { variables });
    assert.equal(report.branches.length, 1);
    const [{ status, selected }] = report.branches;
    return [status, selected];
  };
  assert.deepEqual(await sample({ x: 11 }), ['unknown', []]);
  assert.deepEqual(await sample({ x: 11, y: 0 }), ['default', ['fallback']]);
  assert.deepEqual(await sample({ x: 11, y: 0 }, xml.replace(' default="fallback"', '').replace(/<sequenceFlow id="fallback"[^>]*\/>/, '')), ['none', []]);
  assert.deepEqual(await sample({ x: 9, y: 0 }), ['matched', ['small']]);
  assert.deepEqual(await sample({ x: 9, y: 1 }), ['overlap', []]);
  assert.deepEqual(await sample({ x: 9, y: 1 }, xml.replace('exclusiveGateway', 'inclusiveGateway')), ['matched', ['small','medium']]);
});
