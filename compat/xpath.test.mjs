import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateXPath as evaluate, evaluateXPathBoolean as condition } from '../bindings/xpath.mjs';

const invoice = {
  '@xml:lang': 'ja-JP',
  item: [
    { '@xml:id': 'line1', '@type': 'tax', amount: 30, name: '甲' },
    { '@xml:id': 'line2', '@type': 'base', amount: 80, name: '乙' },
    { '@xml:id': 'line3', '@type': 'base', amount: 20, name: '丙' },
  ],
  notes: { '#text': 'memo' },
};
const vars = { invoice, threshold: 25, empty: '', absent: null };
for (const [expression, expected] of [
  ['sum($invoice/item[amount > $threshold]/amount)', 110],
  ['count(//item[@type="base"][position() < last()])', 1],
  ['count(//item[2]/preceding-sibling::item)', 1],
  ['//item[3]/preceding-sibling::*[1]/name', '乙'],
  ['(//item[3]/preceding-sibling::*)[1]/name', '甲'],
  ['//item[2]/following-sibling::*[1]/name/text()', '丙'],
  ['//item[2]/following::amount[1]', '20'],
  ['//item[2]/preceding::amount[1]', '30'],
  ['//item[2]/../notes/text()', 'memo'],
  ['//item[2]/ancestor::invoice/notes', 'memo'],
  ['count(//amount/ancestor-or-self::*)', 7],
  ['count(descendant::item/self::item/attribute::type)', 3],
  ['count(//item/amount | //item/amount)', 3],
  ['(//item[3] | //item[1])/name', '甲'],
  ['count(//item[lang("JA")])', 3],
  ['id("line3 line1 line3")/name', '甲'],
  ['count(id(//item/@xml:id))', 3],
  ['name(//item[1]/@xml:id)', 'xml:id'],
  ['local-name(//item[1]/@xml:id)', 'id'],
  ['namespace-uri(//item[1]/@xml:id)', 'http://www.w3.org/XML/1998/namespace'],
  ['count(//comment() | //processing-instruction())', 0],
  ['//amount = 30 and //amount != 30', true],
  ['//amount < //amount', true],
  ['//missing = false()', true],
  ['//missing != "no"', false],
  ['count($absent)', 0],
  ['2 + 3 * 4 div 2 mod 5', 3],
  ['false() and $missing', false],
  ['true() or $missing', true],
  ['string(1 div 10000000)', '0.0000001'],
  ['string(1000000000000000000000)', '1000000000000000000000'],
  ['string(-0)', '0'],
  ['number("+3")', NaN],
  ['substring("12345", 0, 3)', '12'],
  ['substring("12345", -1 div 0, 1 div 0)', ''],
  ['translate("abc","aba","XYZ")', 'XYc'],
  ['normalize-space("  仕入   金額  ")', '仕入 金額'],
  ['string-length("🦉")', 1],
  ['substring("a🦉b",2,1)', '🦉'],
]) test('XPath 1.0 · ' + expression, () => assert.equal(evaluate(expression, vars), expected));

test('condition preserves node-set presence, including an empty string-valued element', () => {
  assert.equal(evaluate('/empty', vars), '');
  assert.equal(condition('/empty', vars), true);
  assert.equal(condition('$empty', vars), false);
  assert.equal(condition('number("abc")'), false);
  assert.equal(condition('/missing', vars), false);
});

test('BPMN 2.0.2 §10.4.3 · accessors use explicit tables and scoped names', () => {
  const data = {
    getDataObject: { Order: invoice, Parent: { Order: { total: 5 } } },
    getDataInput: { threshold: 30 }, getDataOutput: { decision: true },
    getActivityProperty: { Review: { user: 'A' } },
    getEventProperty: { Sent: { state: 'B' } },
    getProcessProperty: { user: 'C', Parent: { user: 'D' } },
    getActivityInstanceAttribute: { Review: { state: 'active' } },
    getProcessInstanceAttribute: { id: 8, Parent: { id: 7 } },
    getChoreographyInstanceAttribute: { id: 10 },
    key: 'threshold',
  };
  for (const [expr, value] of [
    ['sum(bpmn:getDataObject("Order")/item/amount)', 130],
    ['m:getDataObject("Parent", "Order")/total', '5'],
    ['getDataInput($key) + 1', 31],
    ['getDataOutput(concat("deci","sion"))', true],
    ['getActivityProperty("Review","user")', 'A'],
    ['getEventProperty("Sent","state")', 'B'],
    ['getProcessProperty("user")', 'C'],
    ['getProcessProperty("Parent","user")', 'D'],
    ['getActivityInstanceAttribute("Review","state")', 'active'],
    ['getProcessInstanceAttribute("id")', 8],
    ['getProcessInstanceAttribute("Parent","id")', 7],
    ['getChoreographyInstanceAttribute("id")', 10],
    ['count(getDataObject("unknown"))', 0],
  ]) assert.equal(evaluate(expr, data), value, expr);
  assert.equal(evaluate('sum(getDataObject("invoice")/item/amount)', vars), 130);
});

test('untrusted expression text cannot call host facilities or follow inherited keys', () => {
  for (const expr of ['document("foo")', 'eval("1")', 'fetch("foo")', 'constructor("x")', 'js:getDataObject("name")', 'namespace::*']) {
    assert.throws(() => evaluate(expr), { code: 'xpath-unsupported' });
  }
  for (const expr of ['$constructor', '$__proto__', '$toString']) {
    assert.throws(() => evaluate(expr), { code: 'xpath-variable' });
  }
  for (const expr of ['1e3', '1 === 2', 'true(1)', 'getDataObject()', '1;', 'a[', '5/', '$x:*', '(1', '"']) {
    assert.throws(() => evaluate(expr, vars), { code: 'xpath-syntax' });
  }
  for (const expr of ['getProcessProperty($empty)', 'count(1)', '$threshold/item', '1 | 2']) {
    assert.throws(() => evaluate(expr, vars), { code: 'xpath-type' });
  }
  assert.equal(evaluate('getDataObject("constructor")'), '');
  let called = false;
  const obj = { get x() { called = true; return 42; } };
  assert.throws(() => evaluate('$x', obj), { code: 'xpath-type' });
  assert.equal(called, false);
  assert.throws(() => evaluate('$x', { x() {} }), { code: 'xpath-type' });
  assert.throws(() => evaluate('$x', { x: new Date() }), { code: 'xpath-type' });
});

test('limits bound expression, recursion, data size and fan-out', () => {
  const cycle = {};
  cycle.next = cycle;
  for (const [expr, data] of [
    ['x'.repeat(4097)], ['1+'.repeat(260)+'1'], ['('.repeat(50)+'0'+')'.repeat(50)],
    ['$x', {x: cycle}], ['$x', {x: 'x'.repeat(1_000_001)}],
    ['$x', {x: Array(4097).fill(1)}],
    ['//x[//x[//x]]', {x: Array(120).fill(1)}],
  ]) assert.throws(() => evaluate(expr, data), { code: 'xpath-limit' });
});

test('prefix bindings use namespace URIs and reject spoofed BPMN functions', () => {
  const ns = {
    bpmn: 'urn:other', proc: 'http://www.omg.org/spec/BPMN/20100524/MODEL',
    a: 'urn:order', b: 'urn:order', c: 'urn:other-order',
  };
  const data = { invoice: { 'a:amount': 3, 'c:amount': 6 } };
  assert.equal(evaluate('sum(proc:getDataObject("invoice")/b:amount)', data, ns), 3);
  assert.equal(evaluate('count(//b:*)', data, ns), 1);
  assert.equal(evaluate('namespace-uri(//a:amount)', data, ns), 'urn:order');
  assert.throws(() => evaluate('bpmn:getDataObject("invoice")', data, ns), { code: 'xpath-unsupported' });
  assert.throws(() => evaluate('m:getDataObject("invoice")', data, {}), { code: 'xpath-unsupported' });
  assert.throws(() => evaluate('proc:count(//*)', data, ns), { code: 'xpath-unsupported' });
  assert.throws(() => evaluate('//unknown:amount', data, ns), { code: 'xpath-unsupported' });
});

// Scalar variables, conversions, precedence and signed rounding.
for (const [expression, values, expected] of [
  ["concat('alpha', '-', $suffix)", { suffix: "beta" }, "alpha-beta"],
  ["starts-with($input, 'pre')", { input: "prefix value" }, true],
  ["contains('東京タワー', 'タワー')", {}, true],
  ["substring-before('1999/04/01', '/')", {}, "1999"],
  ["substring-after('1999/04/01', '/')", {}, "04/01"],
  ["substring('12345', 2, 3)", {}, "234"],
  ["substring('12345', 1.5, 2.6)", {}, "234"],
  ["substring('あいうえお', 2, 2)", {}, "いう"],
  ["string-length($text)", { text: "こんにちは" }, 5],
  ["normalize-space($text)", { text: "  alpha\t beta\n gamma  " }, "alpha beta gamma"],
  ["translate('abracadabra', 'ab', 'AB')", {}, "ABrAcAdABrA"],
  ["translate('bar', 'abc', 'A')", {}, "Ar"],
  ["string($flag)", { flag: true }, "true"],
  ["number($text)", { text: "  12.5  " }, 12.5],
  ["number($text)", { text: "abc" }, NaN],
  ["$x + $y * 2", { x: 3, y: 4 }, 11],
  ["$total - $x - $y", { total: 20, x: 3, y: 4 }, 13],
  ["$total div $count", { total: 7, count: 2 }, 3.5],
  ["-10 mod 3", {}, -1],
  ["0 div 0", {}, NaN],
  ["floor($n)", { n: -1.2 }, -2],
  ["ceiling($n)", { n: -1.2 }, -1],
  ["round(-1.5)", {}, -1],
  ["round(-0.5)", {}, -0],
  ["'10' = 10", {}, true],
  ["'10' < '2'", {}, false],
  ["'a' < 'b'", {}, false],
  ["'é' = 'é'", {}, false],
  ["$n <= 5", { n: 5 }, true],
  ["$status != 'error'", { status: "ok" }, true],
  ["boolean($text)", { text: "" }, false],
  ["boolean($text)", { text: "false" }, true],
  ["boolean($n)", { n: 0 }, false],
  ["true() or false() and false()", {}, true],
  ["not($flag)", { flag: false }, true],
]) test('Scalar · ' + expression + ' · ' + JSON.stringify(values), () => {
  assert.equal(evaluate(expression, values), expected);
});
