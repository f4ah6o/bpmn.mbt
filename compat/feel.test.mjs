import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFeel as feel } from '../bindings/feel.mjs';

test('FEEL precedence, exact common decimal arithmetic and lazy three-valued conditions', () => {
  const variables = { 'total amount': 500, 注文: { 税率: 0.1, 明細: [{ 金額: 120 }, { 金額: 200 }] } };
  for (const [expr, expected] of [
    ['= total amount * (1 + 注文.税率)', 550],
    ['注文.明細[-1].金額', 200],
    ['注文.明細[3]', null],
    ['0.1 + 0.2 = 0.3', true],
    ['-2 ** 2', -4],
    ['2 ** 3 ** 2', 512],
    ['modulo(-6, 5)', 4],
    ['if false then 1 / 0 else if true then 1 else missing', 1],
    ['false and missing', false],
    ['true or missing', true],
    ['true and null', null],
    ['not(null)', null],
    ['null or false', null],
    ['null and false', false],
    ['null = null', true],
    ['null != false', true],
    ['3 between 2 and 3 and true', true],
    ['3 in (2..3]', true],
    ['3 in [3..5)', true],
    ['3 in (1, 2, 3)', true],
    ['3 in []', false],
    ['3 in [4, 5]', false],
  ]) assert.equal(feel(expr, variables), expected, expr);
});

test('FEEL scalar results from lists, number and Unicode string functions', () => {
  for (const [expr, expected] of [
    ['sum(values)', 10], ['mean(values)', 2.5], ['count(values)', 4], ['min(values)', 1], ['max(values)', 4],
    ['list contains(values, 3)', true], ['sum([])', null], ['any([false, null, true])', true],
    ['all([true, null])', null], ['odd(-3) and even(4)', true],
    ['abs(-2.5) + sqrt(4) + floor(1.2) + ceiling(1.2)', 7.5],
    ['number("2.5") * 2', 5], ['string(3) + "月"', '3月'],
    ['upper case("a") + lower case("B")', 'Ab'],
    ['starts with("hello", "he") and ends with("hello", "lo")', true],
    ['substring before("a/b", "/") + substring after("a/b", "/")', 'ab'],
    ['substring("A😀Z", -2, 1)', '😀'], ['string length("A😀Z")', 3],
    ['"a\\"b"', 'a"b'],
  ]) assert.equal(feel(expr, { values: [1, 2, 3, 4] }), expected, expr);
});

test('FEEL deterministic ISO date, time and duration arithmetic', () => {
  for (const [expr, expected] of [
    ['date(2024, 2, 29)', '2024-02-29'],
    ['date("2024-02-29") + duration("P1Y")', '2025-02-28'],
    ['@"2024-03-31" - @"P1M"', '2024-02-29'],
    ['duration("P1D") + date("2024-02-29")', '2024-03-01'],
    ['time(23, 59, 58) + duration("PT3S")', '00:00:01'],
    ['date and time(date(2025,1,1),time("10:20:30+09:00"))', '2025-01-01T10:20:30+09:00'],
    ['date and time("2025-01-01T01:20:30Z") = @"2025-01-01T10:20:30+09:00"', true],
    ['date and time("2025-01-01T00:30:00+09:00") - duration("PT1H")', '2024-12-31T23:30:00+09:00'],
    ['@"2025-03-01" - @"2025-02-28"', 'P1D'],
    ['(@"2025-03-01" - @"2025-02-28").days', 1],
    ['@"2025-03-01".month', 3],
    ['@"P14M".years', 1],
    ['@"PT1.125S".seconds', 1.125],
    ['day of week(@"2025-03-01")', 'Saturday'],
    ['month of year(@"2025-03-01")', 'March'],
    ['day of year(@"2024-12-31")', 366],
    ['@"2025-02-28" in [@"2025-01-01"..@"2025-03-01")', true],
  ]) assert.equal(feel(expr), expected, expr);
});

test('FEEL rejects invalid or unsupported results without coercion or code execution', () => {
  let touched = false;
  const data = {
    fn() { touched = true; },
    get secret() { touched = true; },
    valueOf() { touched = true; },
  };
  for (const expr of [
    'data.fn()', 'data.__proto__', 'data.constructor', 'data.prototype', 'data.fn',
    'now()', 'today()', 'matches("abc","abc")', 'if true then 1 else fetch("url")',
    '["bad"]', 'data', 'data.secret()', 'new Date()', 'true; false',
  ]) assert.throws(() => feel(expr, { data }), { code: 'unsupported' }, expr);
  for (const expr of [
    'data.secret', 'data + 1', 'data.toString', '1/0', '1e10000', 'modulo(1, 0)',
    '1 + "x"', 'if true then 1', 'if 1 then true else false', 'number("0x11")',
    'date("2025-02-29")', 'time("25:00:00")', 'time("00:00:00+14:01")',
    'duration("P")', 'duration("P1YT1H")', '@"P1M" + @"PT1S"',
    '@"2025-01-01" + @"12:00:00"', 'sum([1, false])', 'not()', '1 +', '',
  ]) assert.throws(() => feel(expr, { data }), { code: 'invalid' }, expr);
  assert.equal(touched, false);
});

test('FEEL limits expression size, depth, list size, intermediate strings and total work', () => {
  for (const [expr, variables] of [
    [' '.repeat(8192) + '1'], ['1+'.repeat(512) + '1'], ['-'.repeat(65) + '1'],
    ['count(items)', { items: Array(257).fill(1) }],
    ['x + x', { x: 'x'.repeat(4097) }],
    ['string length(x) + '.repeat(9) + '0', { x: 'x'.repeat(8192) }],
  ]) assert.throws(() => feel(expr, variables), /limit exceeded/);
});

test('FEEL scale-aware rounding and signed ties', () => {
  for (const [expr, expected] of [
    ['decimal(2.5, 0)', 2], ['decimal(3.5, 0)', 4], ['decimal(-3.5, 0)', -4],
    ['round half up(1.005, 2)', 1.01], ['round half down(-1.005, 2)', -1],
    ['round up(-1.121, 2)', -1.13], ['round down(-1.129, 2)', -1.12],
    ['floor(-10.011, 2)', -10.02], ['ceiling(120.01, -1)', 130],
  ]) assert.equal(feel(expr), expected, expr);
  assert.throws(() => feel('decimal(1, 1000000000)'), /limit exceeded/);
});

test('FEEL bounded list quantifiers and scoped projections', () => {
  const variables = { x: 50, lines: [{ price: 40 }, { price: 60 }] };
  for (const [expr, expected] of [
    ['some line in lines satisfies line.price > 50', true],
    ['every line in lines satisfies line.price > 50', false],
    ['some x in [] satisfies x > 1', false],
    ['every x in [] satisfies x > 1', true],
    ['sum(for x in lines return x.price) + x', 150],
    ['every x in [1,2] satisfies (some x in [3] satisfies x = 3) and x < 3', true],
  ]) assert.equal(feel(expr, variables), expected, expr);
  assert.throws(() => feel('every a in xs satisfies every b in xs satisfies a = b', { xs: Array(100).fill(1) }), /limit exceeded/);
});

test('FEEL list projection and explicit item filters are bounded and scoped', () => {
  const variables = { lines: [{ price: 25 }, { price: 75 }], item: 5 };
  assert.equal(feel('sum(lines.price)', variables), 100);
  assert.equal(feel('sum(lines[item.price > 50].price) + item', variables), 80);
  assert.equal(feel('count(lines[item.price < 10])', variables), 0);
  assert.equal(feel('sum([1, 2, 3][item != 2])', variables), 4);
  assert.throws(() => feel('lines[item.constructor = "x"]', variables), { code: 'unsupported' });
});

test('FEEL contexts retain typed values and restore outer names', () => {
  const variables = { x: 7, lines: [{ amount: 9 }] };
  for (const [expr, expected] of [
    ['{x: x + 1, y: {x: x + 1}.x + x}.y + x', 24],
    ['{日付: @"2025-02-01", 月: 日付.month}.月', 2],
    ['{"total amount": sum(lines.amount)}.total amount', 9],
    ['{nested: {lines: lines}}.nested.lines[1].amount', 9],
    ['sum((for i in 1..3 return {n: i * i}).n)', 14],
    ['sum(for i in 1..3, j in 1..i return j)', 10],
    ['(for i in 3..1, j in [5,6] return [i,j])[3][1]', 2],
    ['every i in [1,2], j in [] satisfies false', true],
    ['some i in [1,2], j in [i] satisfies i = 1 or missing', true],
  ]) assert.equal(feel(expr, variables), expected, expr);
});

test('FEEL context safety, duplicate bindings and cartesian bounds', () => {
  for (const expr of [
    '{"__proto__": 0}.x', '{constructor:1}.constructor', '{x: 1, "x": 2}.x',
    'count(for i in 1..2, i in 1..2 return i)', 'sum(for i in 1.5..2 return i)',
    'count(for i in 0..256 return i)', 'count(for i in 1..17,j in 1..16 return i)',
    'count(for i in 0..1e25 return i)',
  ]) assert.throws(() => feel(expr), undefined, expr);
});

test('FEEL duration scaling, ratios and ISO week year boundaries', () => {
  for (const [expr, expected] of [
    ['@"P1D" / 2', 'PT12H'], ['1.5 * @"PT1H"', 'PT1H30M'],
    ['@"P1Y" * 2', 'P2Y0M'], ['@"P1Y" / @"P3M"', 4], ['@"PT12H" / @"P1D"', 0.5],
    ['@"10:00:00+09:30".time offset', 'PT9H30M'], ['@"10:00:00".time offset', null],
    ['week of year(@"2021-01-01")', 53], ['week of year(@"2021-01-04")', 1],
    ['week of year(@"2024-12-30")', 1],
  ]) assert.equal(feel(expr), expected, expr);
  for (const expr of ['@"PT1S" / 0', '@"P1Y" / @"P1D"', '@"PT0.001S" / 2'])
    assert.throws(() => feel(expr), { code: 'invalid' }, expr);
});
