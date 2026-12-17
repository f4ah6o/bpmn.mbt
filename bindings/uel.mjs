// Side-effect-free EL expressions over JSON data. No bean resolver, script
// host, callable values, assignments, class lookup or user-defined coercion.
const MAX_SOURCE = 8192, MAX_TOKENS = 1024, MAX_DEPTH = 64, MAX_TEXT = 16384;
const numeric = /^(?:[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)$/;
const aliases = new Map([
  ['or', '||'], ['and', '&&'], ['not', '!'], ['eq', '=='], ['ne', '!='],
  ['lt', '<'], ['gt', '>'], ['le', '<='], ['ge', '>='], ['div', '/'], ['mod', '%']
]);
const precedence = new Map([
  ['||', 1], ['&&', 2], ['==', 3], ['!=', 3],
  ['<', 4], ['>', 4], ['<=', 4], ['>=', 4], ['+=', 5],
  ['+', 6], ['-', 6], ['*', 7], ['/', 7], ['%', 7]
]);
const blocked = new Set(['__proto__', 'prototype', 'constructor', 'class', 'getClass']);
function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}
function finite(n) {
  if (!Number.isFinite(n)) fail('invalid', 'UEL requires a finite number');
  if (Number.isInteger(n) && !Number.isSafeInteger(n)) fail('limit', 'UEL integer exceeds the safe range');
  return n === 0 ? 0 : n;
}
function scalar(value) {
  if (value !== null && typeof value === 'object') fail('unsupported', 'UEL expected a scalar result');
  return value;
}
function asText(value) {
  return value === null ? '' : String(scalar(value));
}
function asNumber(value) {
  if (value === null || value === '') return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && numeric.test(value)) return finite(Number(value));
  fail('invalid', 'UEL expected a decimal number');
}
function asBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (value === null) return false;
  if (typeof value === 'string') return /^true$/i.test(value);
  fail('invalid', 'UEL expected a boolean or string');
}
function empty(value) {
  if (value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value !== 'object') return false;
  for (const key in value) if (Object.hasOwn(value, key)) return false;
  return true;
}
function equal(a, b) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a === 'number' || typeof b === 'number') return asNumber(a) === asNumber(b);
  if (typeof a === 'boolean' || typeof b === 'boolean') return asBoolean(a) === asBoolean(b);
  return scalar(a) === scalar(b);
}
function binary(op, a, b) {
  if (op === '==') return equal(a, b);
  if (op === '!=') return !equal(a, b);
  if (op === '+=') return asText(a) + asText(b);
  if (precedence.get(op) === 4) {
    if (a === b) return op === '<=' || op === '>=';
    if (a === null || b === null) return false;
    if (typeof a === 'number' || typeof b === 'number') {
      a = asNumber(a); b = asNumber(b);
    } else if (typeof a === 'string' || typeof b === 'string') {
      a = asText(a); b = asText(b);
    } else {
      scalar(a); scalar(b);
    }
    if (op === '<') return a < b;
    if (op === '>') return a > b;
    if (op === '<=') return a <= b;
    return a >= b;
  }
  if (a === null && b === null) return 0;
  const x = asNumber(a), y = asNumber(b);
  switch (op) {
    case '+': return finite(x + y);
    case '-': return finite(x - y);
    case '*': return finite(x * y);
    case '/': return finite(x / y);
    case '%': return finite(x % y);
    default: fail('unsupported', 'Unsupported UEL operator');
  }
}

// Parse both arms but only read variables and perform operations in the
// selected arm. The token and character budgets span all template segments.
export function evaluateUEL(expression, variables = {}) {
  if (typeof expression !== 'string') fail('invalid', 'UEL requires a string expression');
  if (expression.length > MAX_SOURCE) fail('limit', 'UEL expression is too long');
  const source = expression.trim();
  if (!source) fail('invalid', 'Empty UEL expression');
  let tokens = MAX_TOKENS, remaining = 262144;
  // Only this parser may construct maps and sets. Never invoke methods on
  // objects supplied as variables, even if they resemble collections.
  const literals = new WeakSet();
  function bounded(value) {
    if (literals.has(value)) return value;
    if (typeof value === 'string') {
      if (value.length > MAX_TEXT || (remaining -= value.length) < 0) fail('limit', 'UEL text budget exceeded');
    } else if (typeof value === 'number') {
      return finite(value);
    } else if (value !== null && typeof value !== 'boolean') {
      if (typeof value !== 'object') fail('unsupported', 'UEL accepts JSON data only');
      const proto = Object.getPrototypeOf(value);
      if (proto !== null && proto !== Object.prototype && !(Array.isArray(value) && proto === Array.prototype)) {
        fail('unsupported', 'UEL accepts plain JSON data only');
      }
    }
    return value;
  }
  if (!variables || typeof variables !== 'object' || Array.isArray(variables)) fail('invalid', 'Expected a UEL variable record');
  bounded(variables);
  function read(base, key, root = false) {
    if (key === null || base === null) return null;
    const name = asText(key);
    if (blocked.has(name)) fail('unsupported', 'Forbidden UEL property');
    if (literals.has(base)) {
      if (base instanceof Set) fail('unsupported', 'UEL sets cannot be indexed');
      return base.get(key) ?? null;
    }
    if (typeof base !== 'object') fail('unsupported', 'Only JSON arrays and objects have properties');
    if (Array.isArray(base) && !/^(?:0|[1-9][0-9]*)$/.test(name)) fail('invalid', 'Expected an array index');
    const own = Object.getOwnPropertyDescriptor(base, name);
    if (!own) {
      if (root) fail('invalid', 'Unknown UEL variable');
      return null;
    }
    if (!Object.hasOwn(own, 'value') || !own.enumerable) fail('unsupported', 'UEL requires enumerable data properties');
    return bounded(own.value);
  }

  const number = /(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/y;
  const name = /[$_\p{ID_Start}][$\p{ID_Continue}]*/uy;
  const operator = /&&|\|\||==|!=|<=|>=|\+=|[+\-*/%!.<>()[\]?:{},]/y;
  let at = 0, kind, value;
  function next() {
    if (--tokens < 0) fail('limit', 'Too many UEL tokens');
    while (at < source.length && /\s/.test(source[at])) at++;
    if (at === source.length) { kind = 'end'; return; }
    const c = source[at];
    if (c === "'" || c === '"') {
      at++;
      value = '';
      while (at < source.length) {
        let ch = source[at++];
        if (ch === c) { kind = 'literal'; return; }
        if (ch === '\\') {
          ch = source[at++];
          if (ch !== c && ch !== '\\') fail('invalid', 'Invalid UEL string escape');
        }
        value += ch;
      }
      fail('invalid', 'Unclosed UEL string');
    }
    number.lastIndex = at;
    const n = number.exec(source);
    if (n) {
      value = finite(Number(n[0])); kind = 'literal'; at = number.lastIndex; return;
    }
    name.lastIndex = at;
    const id = name.exec(source);
    if (id) {
      at = name.lastIndex;
      value = id[0];
      if (value === 'true' || value === 'false' || value === 'null') {
        kind = 'literal'; value = value === 'null' ? null : value === 'true';
      } else if (value === 'empty') kind = 'empty';
      else if (value === 'instanceof') fail('unsupported', 'UEL class checks are unavailable');
      else kind = aliases.get(value) ?? 'name';
      return;
    }
    operator.lastIndex = at;
    const op = operator.exec(source);
    if (!op) fail('unsupported', 'Unsupported UEL syntax at offset ' + at);
    kind = op[0]; at = operator.lastIndex;
  }
  function take(expected) {
    if (kind !== expected) fail('invalid', 'Unexpected UEL token at offset ' + at);
    next();
  }
  function collection(token, run, depth) {
    const list = token === '[';
    const close = list ? ']' : '}';
    next();
    let result, map;
    // In EL the first colon distinguishes a map from a set. An empty
    // braced literal is a set. Lists are directly indexable like JSON arrays.
    if (list) result = [];
    else if (kind === close) result = new Set();
    if (kind !== close) {
      for (;;) {
        const item = parse(0, run, depth + 1);
        if (!list && map === undefined) {
          map = kind === ':';
          result = map ? new Map() : new Set();
        }
        if (map) {
          take(':');
          const entry = parse(0, run, depth + 1);
          if (run) {
            if (item === null || blocked.has(scalar(item))) fail('unsupported', 'Invalid UEL map key');
            result.set(item, entry);
          }
        } else if (run) {
          if (list) result.push(item);
          else result.add(item);
        }
        if (kind !== ',') break;
        next();
      }
    }
    take(close);
    if (!list) literals.add(result);
    return run ? result : undefined;
  }
  function parse(minimum, run, depth) {
    if (depth > MAX_DEPTH) fail('limit', 'UEL expression is too deeply nested');
    let result;
    const token = kind, text = value;
    if (token === '!' || token === '-' || token === 'empty') {
      next();
      const operand = parse(8, run, depth + 1);
      if (run) result = token === '!' ? !asBoolean(operand) : token === 'empty' ? (literals.has(operand) ? operand.size === 0 : empty(operand)) : finite(-asNumber(operand));
    } else if (token === '(') {
      next(); result = parse(0, run, depth + 1); take(')');
    } else if (token === 'literal') {
      next(); if (run) result = text;
    } else if (token === 'name') {
      next();
      if (blocked.has(text) || kind === '(') fail('unsupported', 'UEL functions and reflection are unavailable');
      if (run) result = read(variables, text, true);
    } else if (token === '[' || token === '{') {
      result = collection(token, run, depth);
    } else fail('invalid', 'Expected a UEL operand at offset ' + at);
    while (kind === '.' || kind === '[' || kind === '(') {
      if (kind === '(') fail('unsupported', 'UEL method calls are unavailable');
      let key;
      if (kind === '.') {
        next();
        if (kind !== 'name') fail('invalid', 'Expected a UEL property name');
        key = value;
        next();
        if (blocked.has(key) || kind === '(') fail('unsupported', 'UEL methods and reflection are unavailable');
      } else {
        next(); key = parse(0, run, depth + 1); take(']');
      }
      if (run) result = read(result, key);
    }
    while ((precedence.get(kind) ?? -1) >= minimum) {
      const op = kind;
      next();
      const logical = op === '&&' || op === '||';
      const useRight = run && (!logical || asBoolean(result) === (op === '&&'));
      const rhs = parse(precedence.get(op) + 1, useRight, depth + 1);
      if (run) result = logical ? asBoolean(useRight ? rhs : result) : bounded(binary(op, result, rhs));
    }
    if (minimum === 0 && kind === '?') {
      next();
      const thenBranch = run && asBoolean(result);
      const yes = parse(0, thenBranch, depth + 1);
      take(':');
      const no = parse(0, run && !thenBranch, depth + 1);
      if (run) result = thenBranch ? yes : no;
    }
    return result;
  }

  function resolve(run) {
    at = 0;
    tokens = MAX_TOKENS;
    const marker = /[$#]\{/g;
    let opening = marker.exec(source);
    if (!opening) {
      next();
      const result = parse(0, run, 0);
      if (kind === ':') fail('unsupported', 'UEL qualified functions are unavailable');
      if (kind !== 'end') fail('invalid', 'Trailing UEL tokens');
      return scalar(result);
    }
    let out = '', delimiter;
    do {
      const start = opening.index;
      if (source[start - 1] === '\\') {
        out += source.slice(at, start - 1) + opening[0];
        at = marker.lastIndex;
      } else {
        if (delimiter && delimiter !== opening[0]) fail('invalid', 'Mixed UEL delimiters');
        delimiter = opening[0];
        out += source.slice(at, start);
        at = marker.lastIndex;
        next();
        const result = scalar(parse(0, run, 0));
        if (kind === ':') fail('unsupported', 'UEL qualified functions are unavailable');
        if (kind !== '}') fail('invalid', 'Unclosed or malformed UEL expression');
        if (start === 0 && at === source.length) return result;
        if (run) out = bounded(out + asText(result));
        marker.lastIndex = at;
      }
      opening = marker.exec(source);
    } while (opening);
    if (run) return bounded(out + source.slice(at));
  }
  // Reject malformed syntax and unsupported calls before any data lookup.
  resolve(false);
  return resolve(true);
}
