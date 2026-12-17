import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateUEL as uel } from '../dist/bindings/uel.mjs';

function rejects(code, expressions, variables = {}) {
  for (const expr of expressions) {
    assert.throws(() => uel(expr, variables), { code }, String(expr).slice(0, 90));
  }
}

test('JUEL wrapped value expressions and equivalent operator spellings', () => {
  for (const [expr, vars, expected] of [
    ["${user.name}", {"user": {"name": "Ada"}}, "Ada"],
    ["#{user['name']}", {"user": {"name": "Ada"}}, "Ada"],
    ["${items[1]}", {"items": [10, 20, 30]}, 20],
    ["#{user.roles[0]}", {"user": {"roles": ["admin", "dev"]}}, "admin"],
    ["${flag ? 'yes' : ('x' + 1)}", {"flag": true}, "yes"],
    ["#{!flag ? ('x' + 1) : 'no'}", {"flag": true}, "no"],
    ["${empty nothing}", {"nothing": null}, true],
    ["#{empty items}", {"items": []}, true],
    ["${(a eq b) and (a == b) and (c ne d) and (c != d)}", {"a": 2, "b": 2, "c": 3, "d": 4}, true],
    ["#{(a lt b) and (a < b) and (b gt a) and (b > a)}", {"a": 2, "b": 3}, true],
    ["${(a le b) and (a <= b) and (b ge a) and (b >= a)}", {"a": 2, "b": 3}, true],
    ["#{((8 + 4) * 2 - 6) / 3}", {}, 6],
    ["${(20 div 4) + (20 mod 6) + (20 % 6)}", {}, 9],
    ["#{(true and (not false) and (!false)) && ((false or true) || false)}", {}, true],
  ]) assert.equal(uel(expr, vars), expected, expr);
});

test('UEL arithmetic, coercion and operator precedence', () => {
  for (const [expr, expected] of [
    ['${2 + 3 * 4 - 2}', 12], ['#{(4 + 2) / -2}', -3],
    ['.50e+2 div 5 mod 3', 1], ['7 % 4', 3],
    ["'42' + 1", 43], ["'42' += 1 + 2", '423'], ['null + null', 0],
    ["'' - '1.25'", -1.25], ["'4' > 3 && '10' < '4'", true],
    ['1 lt 2 and 2 le 2 and 3 gt 2 and 4 ge 3', true],
    ['2 >= 2 && 1 <= 2 && 3 == 3 && 4 != 3', true],
    ["'02' eq 2 and false ne 'TrUe'", true], ['null eq 0', false],
    ['!true or false and true', false], ["not 'FALSE' && 'True' || false", true],
    ["'it\\'s' += \"\\\\\"", "it's\\"], ['#{null}', null],
  ]) assert.equal(uel(expr), expected, expr);
});

test('UEL resolves only plain JSON data and returns primitives', () => {
  const vars = { 申請: { 'line-items': [{ amount: 70 }, { amount: 90 }] }, i: 0, field: 'amount' };
  assert.equal(uel("${申請['line-items'][i + 1][field]}", vars), 90);
  assert.equal(uel("#{申請['line-items'][10].amount}", vars), null);
  assert.equal(uel('申請.toString', vars), null);
  assert.equal(uel('empty 申請.未定義', vars), true);
  for (const item of ['', null, [], {}]) assert.equal(uel('empty item', { item }), true);
  for (const item of [' ', 0, false, [null], { a: 0 }]) assert.equal(uel('empty item', { item }), false);
  rejects('unsupported', ['申請', "申請['line-items']", '申請 += 1'], vars);
  rejects('invalid', ['unknown', "申請['line-items']['length']"], vars);
});

test('UEL composites, escaped delimiters and quoted closing braces', () => {
  assert.equal(uel('合計 ${n * 2} 円 (${null})', { n: 24 }), '合計 48 円 ()');
  assert.equal(uel('a#{true}b#{1}'), 'atrueb1');
  assert.equal(uel("\\${x} ${'}'}"), '${x} }');
  assert.equal(uel('${"a#{x}b"}'), 'a#{x}b');
  rejects('invalid', ['#{a}${b}', '${}', '${1', '#{1 2}', '1 2', '1+', '(1', 'true ? 1', "'abc", "'\\n'"]);
});

test('UEL short-circuiting skips runtime errors but validates both arms', () => {
  assert.equal(uel('false and unavailable'), false);
  assert.equal(uel('true || 1 div 0'), true);
  assert.equal(uel('true ? false ? 0 : 1 : unavailable'), 1);
  assert.equal(uel('false ? 0 : true ? 2 : unavailable'), 2);
  rejects('invalid', ['true && unavailable', 'false || 1 div 0', 'true ? 1 : (2+)']);
  rejects('unsupported', ['false && f()', 'true ? 1 : x.run()']);
});

test('UEL blocks reflection, code execution, assignment and implicit host coercion', () => {
  let calls = 0;
  const trap = () => { calls++; throw new Error('unexpected call'); };
  const vars = { obj: { get bad() { return trap(); }, toString: trap }, f: trap, key: 'constructor', n: 3 };
  rejects('unsupported', [
    'obj.bad', 'f', 'f()', 'obj.toString()', 'obj += 1', 'obj.constructor',
    "obj['__proto__']", 'obj[key]', 'obj.class', 'obj.getClass()', 'obj.prototype',
    'execution.getVariable("x")', '${fn:contains(x)}', 'n = 4', 'n; 4', '[1,2]', 'n instanceof x',
  ], vars);
  rejects('unsupported', ['x'], { x: new Date(0) });
  assert.equal(uel('true ? 1 : obj.bad', vars), 1);
  assert.equal(vars.n, 3);
  assert.equal(calls, 0);
});

test('UEL limits expression complexity and string growth and rejects invalid arithmetic', () => {
  rejects('limit', [' '.repeat(8193), '1+'.repeat(600) + '1', '!'.repeat(80) + 'true',
    '9007199254740992', '9007199254740991+1', '${1}'.repeat(600)]);
  rejects('limit', ['s'], { s: 'x'.repeat(16385) });
  rejects('limit', ['s += s'], { s: 'x'.repeat(9000) });
  rejects('limit', ['s == s && '.repeat(20) + 'true'], { s: 'x'.repeat(10000) });
  rejects('invalid', ['', null, '1e999', '1 % 0', '1 / 0', 'true + 1', '1 && true', "'0x10' + 1"]);
  for (const n of [NaN, Infinity, -Infinity]) rejects('invalid', ['n'], { n });
});

test('EL lists, sets and typed maps can be composed into scalar decisions', () => {
  for (const [expr, expected] of [
    ['empty [] && empty {}', true],
    ['empty {null, null}', false],
    ['${[amount * 2, amount][0]}', 84],
    ["#{[{'price': amount}, {'price': 1}][0].price}", 42],
    ["{1: 'a', '1': 'b'}[1]", 'a'],
    ["{1: 'a', '1': 'b'}['1']", 'b'],
    ["{field: {'nested': [true, false]}}.name.nested[1]", false],
    ["{'x': 1, 'x': 2}.x", 2],
    ["{'value': amount > 20 ? 'yes' : 'no'}.value", 'yes'],
    ["{'a': 1}.missing", null],
    ["empty {'a': []}.a", true],
    ["empty [{1, 2}][0]", false],
    ["false && empty {'a': unavailable}", false],
    ["${{'a': 2}.a} - ${[1, 2][0]}", '2 - 1'],
  ]) assert.equal(uel(expr, { amount: 42, field: 'name' }), expected, expr);
});

test('EL literal values stay internal, bounded and protected from host lookups', () => {
  rejects('unsupported', [
    '[1,2]', '{}', "{'a': 1}", '{1,2}[0]', "{'constructor': 1}.x",
    "{'__proto__': 1}.x", "{'x': 1}.class", "false && empty [run()]",
    "empty {[1]: 1}", "empty {null: 1}", "empty {forbidden: 1}",
  ], { forbidden: 'prototype' });
  rejects('invalid', ['[1,]', '[,1]', '{1,2:3}', "{'a':1,2}", 'empty [1', "true || empty {'a':}"]);
  rejects('limit', ['['.repeat(70) + '1' + ']'.repeat(70), '[' + '1,'.repeat(600) + '1]']);
  for (const v of [new Set(), new Map()]) rejects('unsupported', ['empty v'], { v });
});
