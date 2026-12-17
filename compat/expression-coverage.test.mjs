import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExpressions } from '../dist/bindings/expressions.mjs';
import { modelCatalog } from '../dist/bindings/catalog.mjs';

function document(body) {
  return { xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ext="urn:other" targetNamespace="urn:test">
    ${body}</definitions>` };
}
function condition(body, attributes = '') {
  return `<sequenceFlow><conditionExpression ${attributes}>${body}</conditionExpression></sequenceFlow>`;
}

test('extracts every expression slot in the BPMN schema', () => {
  const rows = evaluateExpressions(document(`
    <correlationProperty><correlationPropertyRetrievalExpression>
      <messagePath>1</messagePath></correlationPropertyRetrievalExpression></correlationProperty>
    <timerEventDefinition><timeDate>2024-02-29T13:00Z</timeDate></timerEventDefinition>
    <timerEventDefinition><timeDuration>PT1H</timeDuration></timerEventDefinition>
    <timerEventDefinition><timeCycle>R/PT10M</timeCycle></timerEventDefinition>
    <conditionalEventDefinition><condition>true()</condition></conditionalEventDefinition>
    <process>
      <complexGateway><activationCondition>true()</activationCondition></complexGateway>
      <task><dataInputAssociation><transformation>1</transformation>
        <assignment><from>1</from><to>2</to></assignment></dataInputAssociation>
        <resourceRole><resourceAssignmentExpression><formalExpression>1</formalExpression>
        </resourceAssignmentExpression></resourceRole>
        <resourceRole><resourceParameterBinding><expression>1</expression></resourceParameterBinding></resourceRole>
        <multiInstanceLoopCharacteristics><loopCardinality>2</loopCardinality>
        <completionCondition>false()</completionCondition></multiInstanceLoopCharacteristics></task>
      <task><standardLoopCharacteristics><loopCondition>true()</loopCondition></standardLoopCharacteristics></task>
      ${condition('false()')}
      <correlationSubscription><correlationPropertyBinding><dataPath>1</dataPath>
      </correlationPropertyBinding></correlationSubscription>
    </process>`));
  const tags = Object.values(modelCatalog).flatMap(type => type.children
    .filter(c => ['tExpression', 'tFormalExpression'].includes(c.kind)).map(c => c.tag));
  assert.ok(tags.length > 10);
  assert.deepEqual(new Set(rows.map(x => x.role)), new Set(tags));
  for (const row of rows) assert.equal(row.status, 'evaluated', JSON.stringify(row));
});

test('wrappers infer the language only on implicit defaults; foreign markup cannot run', () => {
  const rows = evaluateExpressions(document(`<process id="P">
    ${condition('=flag')}${condition('${flag}')}${condition('#{flag}')}
    ${condition('=flag', 'language="urn:custom"')}
    ${condition('true()', 'xsi:type="ext:tFormalExpression"')}
    ${condition('true()<ext:script/>')}
    ${condition('$flag', 'id="Own"')}
    </process>`), { flag: true });
  assert.deepEqual(rows.map(x => x.value ?? x.status), [true, true, true, 'unsupported', 'unsupported', 'unsupported', true]);
  assert.equal(rows[0].element_id, 'P');
  assert.equal(rows.at(-1).element_id, 'Own');
});

test('bounded variables, aggregate evaluation and extraction limits', () => {
  let called = false;
  const variables = { get flag() { called = true; return true; } };
  const process = n => document('<process>' + condition('$flag').repeat(n) + '</process>');
  assert.equal(evaluateExpressions(process(1), variables)[0].status, 'error');
  assert.equal(called, false);
  const results = evaluateExpressions(process(257), { flag: true });
  assert.equal(results[255].value, true);
  assert.equal(results[256].status, 'error');
  assert.throws(() => evaluateExpressions(process(1025)), e => e.diagnostic?.code === 'expression-limit');
  assert.throws(() => evaluateExpressions({ xml: '<broken' }), { name: 'BpmnError' });
});

test('BPMN XPath accessors follow the in-scope binding, not a hard-coded prefix', () => {
  const rows = evaluateExpressions(document(`
    <process xmlns:a="urn:data" xmlns:b="urn:data" xmlns:real="http://www.omg.org/spec/BPMN/20100524/MODEL">
      ${condition('real:getDataObject("order")/price &gt; 2')}
      ${condition('real:getDataObject("order")/a:amount &gt; 2')}
      ${condition('real:getDataObject("order")/price &gt; 2', 'xmlns:real="urn:other"')}
      ${condition('bpmn:getDataObject("order")/price &gt; 2', 'xmlns:bpmn="urn:spoof"')}
    </process>`), { order: { price: 3, 'b:amount': 4 } });
  assert.deepEqual(rows.map(x => x.value ?? x.status), [true, true, 'unsupported', 'unsupported']);
});

test('invalid timer, fractional cardinality and nonfinite results are reported per expression', () => {
  const rows = evaluateExpressions(document(`
    <timerEventDefinition><timeDate>$date</timeDate></timerEventDefinition>
    <process>
      <task><multiInstanceLoopCharacteristics><loopCardinality>2.1</loopCardinality>
      </multiInstanceLoopCharacteristics></task>
      <task><dataInputAssociation><transformation>1 div 0</transformation></dataInputAssociation></task>
      ${condition('false()')}
    </process>`), { date: '2023-02-29' });
  assert.deepEqual(rows.map(x => x.value ?? x.status), ['error', 'error', 'error', false]);
});

test('sequence flow language override takes precedence over definitions', () => {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    expressionLanguage="uel" targetNamespace="urn:test">
    <process id="p">
      <documentation>${condition('false()')}</documentation>
      <extensionElements><payload xmlns="urn:ext">
        <bpmn:sequenceFlow><bpmn:conditionExpression>true()</bpmn:conditionExpression></bpmn:sequenceFlow>
      </payload></extensionElements>
      <task id="A"/><task id="B"/><task id="C"/>
      <sequenceFlow id="a" sourceRef="A" targetRef="B">
        <conditionExpression>\${price > 3}</conditionExpression>
      </sequenceFlow>
      <sequenceFlow id="b" sourceRef="A" targetRef="C">
        <conditionExpression xsi:type="bpmn:tFormalExpression" language="feel"><![CDATA[price > 10]]></conditionExpression>
      </sequenceFlow>
    </process></definitions>`;
  const results = evaluateExpressions({ xml }, { price: 5 });
  assert.deepEqual(results.map(({ element_id, status, value }) => ({ element_id, status, value })), [
    { element_id: 'a', status: 'evaluated', value: true },
    { element_id: 'b', status: 'evaluated', value: false },
  ]);
});

test('unqualified and foreign lookalikes ignored; a bad condition does not suppress valid siblings', () => {
  const rows = evaluateExpressions(document(`<process>
    <conditionExpression xmlns="" id="unqualifiedFake">false()</conditionExpression>
    <ext:conditionExpression id="foreignFake">false()</ext:conditionExpression>
    <sequenceFlow id="badFlow"><conditionExpression>$price</conditionExpression></sequenceFlow>
    <sequenceFlow id="goodFlow"><conditionExpression>$price &gt; 10</conditionExpression></sequenceFlow>
    <userTask id="task"><multiInstanceLoopCharacteristics id="loop">
      <loopCardinality>-2</loopCardinality>
    </multiInstanceLoopCharacteristics></userTask>
  </process>`), { price: 11 });
  assert.deepEqual(rows.map(x => [x.element_id, x.status]), [
    ['badFlow', 'error'], ['goodFlow', 'evaluated'], ['loop', 'error'],
  ]);
  assert.equal(typeof rows[0].message, 'string');
  assert.equal(rows[1].value, true);
  assert.equal(rows[1].expression, '$price > 10');
  assert.equal(rows[1].language, 'http://www.w3.org/1999/XPath');
});
