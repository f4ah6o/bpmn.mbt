import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateFeel as feel } from "../bindings/feel.mjs";

const run = (cases) => cases.forEach(([expr, ctx, expected]) => assert.equal(feel(expr, ctx), expected));

test("arithmetic and comparisons", () => run([
  ["1 + 2 * 3", {}, 7],
  ["(1 + 2) * 3", {}, 9],
  ["10 / 4", {}, 2.5],
  ["-5 + 2", {}, -3],
  ["price * (1 - discount)", { price: 200, discount: 0.25 }, 150],
  ['if amount >= 50 then "yes" else "no"', { amount: 75 }, "yes"],
  ['if amount >= 50 then "yes" else "no"', { amount: 20 }, "no"],
]));

test("booleans, ranges, = prefix", () => run([
  ["true and false", {}, false],
  ["true or false", {}, true],
  ["not false", {}, true],
  ["false = false", {}, true],
  ["5 in [1..10]", {}, true],
  ["5 in (1..5)", {}, false],
  ["age in [18..65]", { age: 30 }, true],
  ["= 1 + 1", {}, 2],
]));

test("unicode strings and string functions", () => run([
  ['"日本語" = "日本語"', {}, true],
  ['"héllo" != "hello"', {}, true],
  ['contains("abcdef", "cde")', {}, true],
  ['contains("日本語の文字列", "文字")', {}, true],
  ['string length("日本語")', {}, 3],
  ['substring("hello world", 7, 5)', {}, "world"],
  ['substring("abcdef", 2)', {}, "bcdef"],
]));

test("rejects constructor access, arbitrary calls, deep parentheses", () => {
  const bad = [
    '"x".constructor',
    "foo.constructor.constructor",
    'eval("1")',
    "process.exit(0)",
    'require("fs")',
    "(".repeat(200) + "1" + ")".repeat(200),
  ];
  for (const expr of bad) assert.throws(() => feel(expr), undefined, expr);
});
