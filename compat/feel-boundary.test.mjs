import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateFeel } from '../bindings/feel.mjs';
import { evaluateExpressions } from '../dist/bindings/expressions.mjs';

test('FEEL Unicode code point string semantics and surrogate pairs', () => {
  // Code point length and 1-based substring across supplementary-plane emoji (U+1F600)
  assert.equal(evaluateFeel('string length("a😀b")'), 3);
  assert.equal(evaluateFeel('substring("a😀b", 2, 1)'), '😀');
  assert.equal(evaluateFeel('substring("a😀b", 3, 1)'), 'b');
  assert.equal(evaluateFeel('substring("a😀b", -1, 1)'), 'b');
  assert.equal(evaluateFeel('substring("a😀b", -2, 1)'), '😀');

  // contains / starts with / ends with on supplementary-plane strings
  assert.equal(evaluateFeel('contains("📚みどり図書館😀", "😀")'), true);
  assert.equal(evaluateFeel('starts with("😀book", "😀")'), true);
  assert.equal(evaluateFeel('ends with("book😀", "😀")'), true);
  assert.equal(evaluateFeel('substring before("😀:ok", ":")'), '😀');
  assert.equal(evaluateFeel('substring after("😀:ok", ":")'), 'ok');

  // DMN FEEL §10.3.2.15 Unicode code point ordering: U+10000 > U+E000
  // (JS UTF-16 code unit ordering would wrongly say '\u{10000}' < '\uE000').
  assert.equal(evaluateFeel('a > b', { a: '\u{10000}', b: '\uE000' }), true);
  assert.equal(evaluateFeel('a < b', { a: '\u{10000}', b: '\uE000' }), false);
  assert.equal(evaluateFeel('a >= b', { a: '\u{1F600}', b: '\uFFFD' }), true);
  assert.equal(evaluateFeel('a <= b', { a: '\uFFFD', b: '\u{1F600}' }), true);
  assert.equal(evaluateFeel('"abc" < "abd"'), true);
});

test('FEEL temporal arithmetic boundaries: leap years, month ends, offsets, negative durations, midnight', () => {
  // Leap year and month-end clamping
  assert.equal(evaluateFeel('date("2024-01-31") + duration("P1M")'), '2024-02-29');
  assert.equal(evaluateFeel('date("2025-01-31") + duration("P1M")'), '2025-02-28');
  assert.equal(evaluateFeel('date("2024-02-29") + duration("P4Y")'), '2028-02-29');
  assert.equal(evaluateFeel('date("2024-02-29") - duration("P1Y")'), '2023-02-28');

  // Negative durations
  assert.equal(evaluateFeel('date("2024-03-01") + duration("-P1D")'), '2024-02-29');
  assert.equal(evaluateFeel('date("2025-03-01") + duration("-P1D")'), '2025-02-28');
  assert.equal(evaluateFeel('time("00:30:00") + duration("-PT1H")'), '23:30:00');
  assert.equal(evaluateFeel('date("2024-03-31") + duration("-P1M")'), '2024-02-29');

  // Midnight rollover and timezone offsets
  assert.equal(evaluateFeel('time("23:30:00+09:00") + duration("PT1H")'), '00:30:00+09:00');
  assert.equal(evaluateFeel('date and time("2024-02-29T23:30:00+09:00") + duration("PT1H")'), '2024-03-01T00:30:00+09:00');
  assert.equal(evaluateFeel('date and time("2024-03-01T00:30:00-05:00") - duration("PT1H")'), '2024-02-29T23:30:00-05:00');
  assert.equal(evaluateFeel('day of year(date and time("2024-03-01T15:45:30+09:00"))'), 61);
  assert.equal(evaluateFeel('day of year(date and time("2025-03-01T23:59:59Z"))'), 60);
  // Proleptic Gregorian year 0000 is a leap year (must not map to 1900 via Date.UTC).
  assert.equal(evaluateFeel('day of year(date("0000-03-01"))'), 61);
  assert.equal(evaluateFeel('day of year(date("0000-12-31"))'), 366);

  // Invalid calendar dates and offset mismatches rejected with invalid_operand
  assert.throws(() => evaluateFeel('date("2025-02-29")'), { code: 'invalid', kind: 'invalid_operand' });
  assert.throws(() => evaluateFeel('date("2024-04-31")'), { code: 'invalid', kind: 'invalid_operand' });
  assert.throws(
    () => evaluateFeel('date and time("2025-01-01T10:00:00Z") = date and time("2025-01-01T10:00:00")'),
    { code: 'invalid', kind: 'invalid_operand' },
  );
});

test('FEEL 3-valued logic, short-circuit, some/every null propagation, nested contexts and empty lists', () => {
  // Kleene 3-valued logic and short-circuiting
  assert.equal(evaluateFeel('false and missingVar'), false);
  assert.equal(evaluateFeel('true or missingVar'), true);
  assert.equal(evaluateFeel('null and true'), null);
  assert.equal(evaluateFeel('null and false'), false);
  assert.equal(evaluateFeel('null or true'), true);
  assert.equal(evaluateFeel('null or false'), null);
  assert.equal(evaluateFeel('not(null)'), null);

  // Quantifier 3-valued logic: some / every with null
  assert.equal(evaluateFeel('every x in [true, null] satisfies x'), null);
  assert.equal(evaluateFeel('every x in [true, null, false] satisfies x'), false);
  assert.equal(evaluateFeel('every x in [false, null] satisfies x'), false);
  assert.equal(evaluateFeel('every x in [true, true] satisfies x'), true);
  assert.equal(evaluateFeel('every x in [] satisfies x'), true);

  assert.equal(evaluateFeel('some x in [false, null] satisfies x'), null);
  assert.equal(evaluateFeel('some x in [false, null, true] satisfies x'), true);
  assert.equal(evaluateFeel('some x in [true, null] satisfies x'), true);
  assert.equal(evaluateFeel('some x in [false, false] satisfies x'), false);
  assert.equal(evaluateFeel('some x in [] satisfies x'), false);
  // Multi-binding quantifiers and short-circuiting past non-booleans
  assert.equal(evaluateFeel('some a in [false, true], b in [1, "bad"] satisfies a or b'), true);
  assert.equal(evaluateFeel('every a in [false, true], b in ["bad"] satisfies a'), false);
  assert.throws(() => evaluateFeel('every x in [true, 42] satisfies x'), { code: 'invalid', kind: 'invalid_operand' });
});

test('FEEL nested contexts and iterators preserve scoping', () => {
  assert.equal(
    evaluateFeel('({ outer: 10, inner: { val: outer + 5 } }).inner.val'),
    15,
  );
  assert.equal(
    evaluateFeel('some a in [1, 2] satisfies every b in [1, 2] satisfies a >= b'),
    true,
  );
  assert.equal(
    evaluateFeel('some a in [1, null] satisfies every b in [1] satisfies a = b'),
    true,
  );
  assert.equal(
    evaluateFeel('every a in [1, null] satisfies some b in [1] satisfies a = b'),
    false,
  );
});

test('FEEL and evaluateExpressions distinguish diagnostic error_kind and preserve metadata', () => {
  assert.throws(() => evaluateFeel('unknownVar > 1', {}), { code: 'invalid', kind: 'missing_variable' });
  assert.throws(() => evaluateFeel('1 +', {}), { code: 'invalid', kind: 'invalid_expression' });
  assert.throws(() => evaluateFeel('now()', {}), { code: 'unsupported', kind: 'unsupported_expression' });
  assert.throws(() => evaluateFeel('1 + "x"', {}), { code: 'invalid', kind: 'invalid_operand' });
  assert.throws(() => evaluateFeel('-'.repeat(65) + '1', {}), { code: 'invalid', kind: 'resource_limit' });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                  id="Defs_diag"
                  expressionLanguage="feel">
  <bpmn:process id="P_diag" isExecutable="true">
    <bpmn:startEvent id="Start_1"/>
    <bpmn:exclusiveGateway id="Gw_1"/>
    <bpmn:endEvent id="End_1"/>
    <bpmn:sequenceFlow id="Flow_missing" sourceRef="Gw_1" targetRef="End_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">=missingVar = true</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_syntax" sourceRef="Gw_1" targetRef="End_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">=1 +</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_unsupported" sourceRef="Gw_1" targetRef="End_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">=now()</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_operand" sourceRef="Gw_1" targetRef="End_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">=1 + "abc"</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_nonbool" sourceRef="Gw_1" targetRef="End_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">=42</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_limit" sourceRef="Gw_1" targetRef="End_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">=${'-'.repeat(65)}1 = 0</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
  </bpmn:process>
</bpmn:definitions>`;

  const results = evaluateExpressions({ xml }, {});
  const byId = Object.fromEntries(results.map(r => [r.element_id, r]));

  assert.equal(byId.Flow_missing.status, 'error');
  assert.equal(byId.Flow_missing.error_kind, 'missing_variable');
  assert.equal(byId.Flow_missing.role, 'conditionExpression');
  assert.equal(byId.Flow_missing.language, 'feel');

  assert.equal(byId.Flow_syntax.status, 'error');
  assert.equal(byId.Flow_syntax.error_kind, 'invalid_expression');

  assert.equal(byId.Flow_unsupported.status, 'unsupported');
  assert.equal(byId.Flow_unsupported.error_kind, 'unsupported_expression');

  assert.equal(byId.Flow_operand.status, 'error');
  assert.equal(byId.Flow_operand.error_kind, 'invalid_operand');

  assert.equal(byId.Flow_nonbool.status, 'error');
  assert.equal(byId.Flow_nonbool.error_kind, 'non_boolean_condition');

  assert.equal(byId.Flow_limit.status, 'error');
  assert.equal(byId.Flow_limit.error_kind, 'resource_limit');
});
