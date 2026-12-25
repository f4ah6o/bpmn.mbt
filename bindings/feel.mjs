// A bounded expression interpreter. Parsing builds closures over trusted
// operators only. No host expression compiler or user-defined functions.
const MAX_STRING = 8192;
const MAX_LIST = 256;
const blocked = new Set(['__proto__', 'prototype', 'constructor']);
const invalid = (message = 'Invalid FEEL expression', kind = 'invalid_expression') => {
  throw Object.assign(new Error(message), { code: 'invalid', kind });
};
const operand = (message = 'Invalid FEEL operand') => invalid(message, 'invalid_operand');
const missingVariable = (key) => invalid(`Missing FEEL variable: ${key}`, 'missing_variable');
const unsupported = (message = 'Unsupported FEEL expression') => {
  throw Object.assign(new Error(message), { code: 'unsupported', kind: 'unsupported_expression' });
};
const limit = () => invalid('FEEL evaluation limit exceeded', 'resource_limit');
const numeric = x => Number.isFinite(x) ? x : operand('Expected a finite number');
const integer = x => Number.isSafeInteger(x) ? x : operand('Expected a safe integer');
const string = x => typeof x === 'string' ? (x.length <= MAX_STRING ? x : limit()) : operand('Expected a string');
const logical = x => x === null || typeof x === 'boolean' ? x : operand('Expected a Boolean');
const list = x => Array.isArray(x) ? x : operand('Expected a list');

// DMN FEEL §10.3.2.15 compares strings lexicographically by Unicode code point,
// not UTF-16 code unit order (where U+10000..U+10FFFF sort below U+E000..U+FFFF).
function compareCodePoints(left, right) {
  const a = Array.from(left);
  const b = Array.from(right);
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const ca = a[i].codePointAt(0);
    const cb = b[i].codePointAt(0);
    if (ca !== cb) return ca - cb;
  }
  return a.length - b.length;
}

function scan(source) {
  if (typeof source !== 'string') invalid();
  if (source.length > MAX_STRING) limit();
  // The alternatives have disjoint leading characters, except digits
  // followed by a dot, where a range ".." takes precedence.
  const token = /\s+|"(?:[^"\\\r\n]|\\.)*"|(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[\p{L}_][\p{L}\p{N}\p{M}_]*|\.\.|\*\*|!=|<=|>=|[.(){}:\[\],=<>+*/@-]/uy;
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    token.lastIndex = i;
    const match = token.exec(source);
    if (!match) unsupported();
    i = token.lastIndex;
    if (/^\s/u.test(match[0])) continue;
    if (tokens.length >= 1024) limit();
    tokens.push(match[0]);
  }
  return tokens;
}

// Keep decimal addition, subtraction, multiplication and remainder
// independent of binary rounding for common business amounts. Public
// numeric inputs and results still have JavaScript Number precision.
function decimal(value) {
  const [mantissa, exponent = '0'] = numeric(value).toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return [BigInt(whole + fraction), Number(exponent) - fraction.length];
}

function round(name, value, scale = 0) {
  const [coefficient, exponent] = decimal(value);
  if (Math.abs(integer(scale)) > 324) limit();
  if (exponent + scale >= 0) return value;
  const unit = 10n ** BigInt(-exponent - scale);
  const magnitude = coefficient < 0n ? -coefficient : coefficient;
  const whole = magnitude / unit, remainder = magnitude % unit;
  let up;
  switch (name) {
    case 'floor': up = coefficient < 0n; break;
    case 'ceiling': up = coefficient > 0n; break;
    case 'round down': up = false; break;
    case 'round up': up = true; break;
    case 'round half up': up = remainder * 2n >= unit; break;
    case 'round half down': up = remainder * 2n > unit; break;
    case 'decimal': up = remainder * 2n > unit || (remainder * 2n === unit && whole % 2n === 1n); break;
    default: unsupported();
  }
  const absolute = whole + (up && remainder ? 1n : 0n);
  return numeric(Number(String(coefficient < 0n ? -absolute : absolute) + 'e' + (-scale)));
}

function calculate(op, a, b) {
  numeric(a);
  numeric(b);
  if (op === '/') return numeric(a / b);
  if (op === '**') return numeric(a ** b);
  const [x, p] = decimal(a), [y, q] = decimal(b);
  if (op === '*') return numeric(Number(String(x * y) + 'e' + (p + q)));
  const exponent = Math.min(p, q);
  const left = x * 10n ** BigInt(p - exponent), right = y * 10n ** BigInt(q - exponent);
  if (op === 'modulo' && !right) operand('Modulo by zero');
  const result = op === '+' ? left + right : op === '-' ? left - right : ((left % right) + right) % right;
  return numeric(Number(String(result) + 'e' + exponent));
}

// Temporal values are internal only. Compare instants in UTC, while
// preserving the explicit offset when reading components or adding time.
const DAY = 86400000;
class Temporal {
  constructor(kind, value, offset = '') {
    this.kind = kind;
    this.value = integer(value);
    this.offset = offset;
  }
  local() {
    const local = new Date(this.value + zoneMinutes(this.offset) * 60000);
    if (!Number.isFinite(local.getTime()) || local.getUTCFullYear() < 0 || local.getUTCFullYear() > 9999) invalid();
    return local;
  }
  text() {
    if (this.kind === 'duration' || this.kind === 'months') {
      const n = Math.abs(this.value);
      const sign = this.value < 0 ? '-' : '';
      if (this.kind === 'months') return sign + 'P' + Math.floor(n / 12) + 'Y' + (n % 12) + 'M';
      const d = Math.floor(n / DAY), h = Math.floor(n / 3600000) % 24;
      const m = Math.floor(n / 60000) % 60, s = (n % 60000) / 1000;
      return sign + 'P' + (d ? d + 'D' : '') +
        (!d || h || m || s ? 'T' + (h ? h + 'H' : '') + (m ? m + 'M' : '') + (s || !n ? s + 'S' : '') : '');
    }
    const iso = this.local().toISOString();
    if (this.kind === 'date') return iso.slice(0, 10);
    return iso.slice(this.kind === 'time' ? 11 : 0, -1).replace(/\.000$/, '') + this.offset;
  }
}

function zoneMinutes(zone) {
  if (!zone || zone === 'Z') return 0;
  const hour = Number(zone.slice(1, 3)), minute = Number(zone.slice(4));
  if (hour > 14 || minute > 59 || (hour === 14 && minute !== 0)) operand('Invalid timezone offset');
  return (zone[0] === '-' ? -1 : 1) * (hour * 60 + minute);
}

function temporal(text, expected) {
  string(text);
  const duration = /^(-?)P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d{1,3})?)S)?)?$/.exec(text);
  if (duration) {
    if (expected && expected !== 'duration') operand('Expected a duration');
    const sign = duration[1] ? -1 : 1;
    if (text.endsWith('T') || !duration.slice(2).some(Boolean)) operand('Invalid duration');
    const [years, months, days, hours, minutes, seconds] = duration.slice(2).map(n => Number(n || 0));
    if (duration[2] || duration[3]) {
      if (duration.slice(4).some(Boolean)) operand('Mixed year-month and day-time duration');
      return new Temporal('months', sign * (12 * years + months));
    }
    return new Temporal('duration', sign * (DAY * days + hours * 3600000 + minutes * 60000 + Math.round(seconds * 1000)));
  }
  const parts = /^(?:(\d{4}-\d\d-\d\d)T?)?(?:(\d\d):(\d\d):(\d\d)(?:\.(\d{1,3}))?(Z|[+-]\d\d:\d\d)?)?$/.exec(text);
  if (!parts || !text || text.endsWith('T')) operand('Invalid temporal value');
  const [, date, hour, minute, second, fraction = '', zone = ''] = parts;
  const kind = date ? hour ? 'date and time' : 'date' : 'time';
  if (expected && expected !== kind || (date && hour && text[10] !== 'T')) operand('Invalid temporal value');
  const midnight = Date.parse((date || '1970-01-01') + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || (date && new Date(midnight).toISOString().slice(0, 10) !== date)) operand('Invalid calendar date');
  if (!hour) return new Temporal(kind, midnight);
  if (+hour > 23 || +minute > 59 || +second > 59) operand('Invalid time component');
  const ms = (+hour * 60 + +minute - zoneMinutes(zone)) * 60000 + +second * 1000 + Number(fraction.padEnd(3, '0'));
  return new Temporal(kind, midnight + ms, zone);
}

function temporalMath(op, left, right) {
  if (op !== '+' && op !== '-') unsupported();
  const sign = op === '+' ? 1 : -1;
  if (left.kind === right.kind) {
    if (['months', 'duration'].includes(left.kind)) return new Temporal(left.kind, left.value + sign * right.value);
    if (op === '+' || Boolean(left.offset) !== Boolean(right.offset)) operand('Incompatible temporal operands');
    return new Temporal('duration', left.value - right.value);
  }
  if (op === '+' && ['months', 'duration'].includes(left.kind) && ['date', 'time', 'date and time'].includes(right.kind)) return temporalMath('+', right, left);
  if (right.kind === 'months' && ['date', 'date and time'].includes(left.kind)) {
    const date = left.local();
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + sign * right.value);
    const max = new Date(date);
    max.setUTCMonth(date.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(day, max.getUTCDate()));
    return new Temporal(left.kind, date.getTime() - zoneMinutes(left.offset) * 60000, left.offset);
  }
  if (right.kind !== 'duration' || left.kind === 'months') operand('Incompatible duration operand');
  let value = left.value + sign * right.value;
  if (left.kind === 'date') value = Math.floor(value / DAY) * DAY;
  if (left.kind === 'time') {
    const offset = zoneMinutes(left.offset) * 60000;
    value = ((value + offset) % DAY + DAY) % DAY - offset;
  }
  return new Temporal(left.kind, value, left.offset);
}

function compare(op, left, right) {
  const equality = op === '=' || op === '!=';
  if (left === null || right === null) {
    return equality ? (left === right) === (op === '=') : null;
  }
  if (left instanceof Temporal && right instanceof Temporal) {
    if (left.kind !== right.kind || Boolean(left.offset) !== Boolean(right.offset)) operand('Incompatible temporal operands');
    left = left.value;
    right = right.value;
  }
  if (typeof left !== typeof right) return equality ? op === '!=' : operand('Incompatible comparison operands');
  if (typeof left === 'object' || (!equality && typeof left === 'boolean')) unsupported();
  if (typeof left === 'string' && !equality) {
    const diff = compareCodePoints(left, right);
    switch (op) {
      case '<': return diff < 0;
      case '>': return diff > 0;
      case '<=': return diff <= 0;
      case '>=': return diff >= 0;
      default: unsupported();
    }
  }
  switch (op) {
    case '=': return left === right;
    case '!=': return left !== right;
    case '<': return left < right;
    case '>': return left > right;
    case '<=': return left <= right;
    case '>=': return left >= right;
    default: unsupported();
  }
}

function binary(op, a, b) {
  if (op === 'and' || op === 'or') {
    const decisive = op === 'or';
    if (logical(a) === decisive) return decisive;
    const other = logical(b());
    if (other === decisive) return decisive;
    return a === null ? null : other;
  }
  const right = b();
  if (op === 'in') return list(right).some(item => compare('=', a, item));
  if (['=', '!=', '>', '<', '>=', '<='].includes(op)) return compare(op, a, right);
  if (a === null || right === null) return null;
  if (op === '+' && typeof a === 'string' && typeof right === 'string') return string(a + right);
  if (op === '*' || op === '/') {
    const duration = value => value instanceof Temporal && ['months', 'duration'].includes(value.kind);
    if (op === '/' && duration(a) && duration(right) && a.kind === right.kind)
      return calculate('/', a.value, right.value);
    if (duration(a)) return new Temporal(a.kind, calculate(op, a.value, right));
    if (op === '*' && duration(right)) return new Temporal(right.kind, calculate(op, a, right.value));
  }
  if (a instanceof Temporal && right instanceof Temporal) return temporalMath(op, a, right);
  return calculate(op, a, right);
}

function format(value) {
  if (value instanceof Temporal) return value.text();
  if (value === null || typeof value !== 'object') return String(value);
  unsupported();
}

function aggregate(name, values) {
  const items = values.length === 1 && Array.isArray(values[0]) ? values[0] : values;
  if (name === 'all' || name === 'any') {
    const op = name === 'all' ? 'and' : 'or';
    return items.reduce((a, b) => binary(op, a, () => b), name === 'all');
  }
  if (!items.length) return null;
  if (name === 'min' || name === 'max') {
    return items.reduce((a, b) => compare(name === 'min' ? '<' : '>', a, b) ? a : b);
  }
  const sum = items.reduce((a, b) => calculate('+', a, b), 0);
  return name === 'mean' ? numeric(sum / items.length) : sum;
}

const functions = new Map([
  ['not', [1]], ['number', [1]], ['string', [1]], ['abs', [1]], ['sqrt', [1]],
  ['floor', [1, 2]], ['ceiling', [1, 2]], ['decimal', [2]],
  ['round down', [1, 2]], ['round up', [1, 2]], ['round half up', [1, 2]], ['round half down', [1, 2]],
  ['modulo', [2]], ['odd', [1]], ['even', [1]],
  ['upper case', [1]], ['lower case', [1]], ['string length', [1]], ['substring', [2, 3]],
  ['contains', [2]], ['starts with', [2]], ['ends with', [2]],
  ['substring before', [2]], ['substring after', [2]], ['list contains', [2]],
  ['count', [1]], ['all', []], ['any', []], ['min', []], ['max', []], ['mean', []], ['sum', []],
  ['date', [1, 3]], ['date and time', [1, 2]], ['time', [1, 3]], ['duration', [1]],
  ['week of year', [1]], ['day of year', [1]], ['day of week', [1]], ['month of year', [1]],
]);
const pad = (n, width = 2) => String(integer(n)).padStart(width, '0');

function call(name, args) {
  const [a, b, c] = args;
  switch (name) {
    case 'not': return logical(a) === null ? null : !a;
    case 'number':
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(string(a))) invalid();
      return numeric(Number(a));
    case 'string': return format(a);
    case 'abs': return Math.abs(numeric(a));
    case 'sqrt': return numeric(Math.sqrt(numeric(a)));
    case 'floor':
    case 'ceiling':
    case 'decimal':
    case 'round up':
    case 'round down':
    case 'round half up':
    case 'round half down': return round(name, a, b);
    case 'modulo': return calculate('modulo', a, b);
    case 'odd': return Math.abs(integer(a) % 2) === 1;
    case 'even': return integer(a) % 2 === 0;
    case 'upper case': return string(string(a).toUpperCase());
    case 'lower case': return string(a).toLowerCase();
    case 'string length': return Array.from(string(a)).length;
    case 'contains': return string(a).includes(string(b));
    case 'starts with': return string(a).startsWith(string(b));
    case 'ends with': return string(a).endsWith(string(b));
    case 'substring before':
    case 'substring after': {
      const index = string(a).indexOf(string(b));
      return index < 0 ? '' : name === 'substring before' ? a.slice(0, index) : a.slice(index + b.length);
    }
    case 'substring': {
      if (integer(b) === 0 || c !== undefined && integer(c) < 0) operand('Invalid substring bounds');
      return Array.from(string(a)).slice(b > 0 ? b - 1 : b).slice(0, c).join('');
    }
    case 'count': return list(a).length;
    case 'list contains': return list(a).some(x => compare('=', b, x));
    case 'date':
    case 'time':
      if (args.length === 3) return temporal(name === 'date'
        ? pad(a, 4) + '-' + pad(b) + '-' + pad(c)
        : pad(a) + ':' + pad(b) + ':' + pad(c), name);
      if (a instanceof Temporal && a.kind === 'date and time') {
        return temporal(name === 'date' ? a.text().slice(0, 10) : a.text().slice(11), name);
      }
      return temporal(a, name);
    case 'date and time':
      if (args.length === 1) return temporal(a, name);
      if (!(a instanceof Temporal && b instanceof Temporal && a.kind === 'date' && b.kind === 'time')) operand('Expected date and time operands');
      return temporal(a.text() + 'T' + b.text(), name);
    case 'duration': return temporal(a, name);
    case 'week of year':
    case 'day of year':
    case 'day of week':
    case 'month of year': {
      if (!(a instanceof Temporal && ['date', 'date and time'].includes(a.kind))) operand('Expected a date or date and time');
      const d = a.local();
      if (name === 'day of week') return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()];
      if (name === 'month of year') return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()];
      if (name === 'week of year') {
        // ISO week year is determined by the Thursday of this week.
        d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
        const thursday = d.getTime();
        return 1 + Math.floor((thursday - d.setUTCMonth(0, 1)) / (7 * DAY));
      }
      // Use setUTCFullYear instead of Date.UTC so proleptic years 0000..0099 are not shifted to 1900..1999.
      const dayStart = new Date(0);
      dayStart.setUTCFullYear(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const yearStart = new Date(0);
      yearStart.setUTCFullYear(d.getUTCFullYear(), 0, 1);
      return 1 + Math.floor((dayStart.getTime() - yearStart.getTime()) / DAY);
    }
    default: return aggregate(name, args);
  }
}

class Context {
  constructor(object) { this.object = object; }
}

function component(value, key) {
  if (value.kind === 'duration') {
    const n = value.value;
    if (key === 'days') return Math.trunc(n / DAY);
    if (key === 'hours') return Math.trunc(n / 3600000) % 24;
    if (key === 'minutes') return Math.trunc(n / 60000) % 60;
    if (key === 'seconds') return n % 60000 / 1000;
    unsupported();
  }
  if (value.kind === 'months') {
    if (key === 'years') return Math.trunc(value.value / 12);
    if (key === 'months') return value.value % 12;
    unsupported();
  }
  const d = value.local();
  if (value.kind !== 'time') {
    if (key === 'year') return d.getUTCFullYear();
    if (key === 'month') return d.getUTCMonth() + 1;
    if (key === 'day') return d.getUTCDate();
  }
  if (value.kind !== 'date') {
    if (key === 'time offset') return value.offset ? new Temporal('duration', zoneMinutes(value.offset) * 60000) : null;
    if (key === 'hour') return d.getUTCHours();
    if (key === 'minute') return d.getUTCMinutes();
    if (key === 'second') return d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;
  }
  unsupported();
}

const precedence = new Map([
  ['or', 1], ['and', 2], ['in', 3], ['between', 3], ['=', 3], ['!=', 3],
  ['>', 3], ['>=', 3], ['<', 3], ['<=', 3], ['+', 4], ['-', 4], ['*', 5], ['/', 5], ['**', 7],
]);
const word = token => !!token && /^[\p{L}_]/u.test(token) && !blocked.has(token);

function quoted(token) {
  if (!token?.startsWith('"')) invalid();
  try { return JSON.parse(token); } catch { invalid(); }
}

// Values supplied by the host are data, never executable functions. Only
// own data descriptors are read. Arrays are copied into bounded plain lists.
// As with any JS API, the caller must not supply hostile Proxy objects.
export function evaluateFeel(expression, variables = {}) {
  if (variables === null || typeof variables !== 'object') invalid();
  let budget = 65536;
  function charge(value) {
    budget -= typeof value === 'string' ? string(value).length + 1 : Array.isArray(value) ? value.length + 1 : 1;
    if (budget < 0) limit();
    return value;
  }
  // Only contexts constructed by the interpreter contain already checked
  // FEEL values, including temporals and references to other contexts.
  const computed = new WeakSet();
  function access(context, key, depth = 0) {
    if (blocked.has(key)) unsupported();
    if (context instanceof Temporal) return component(context, key);
    if (!(context instanceof Context)) invalid();
    const descriptor = Object.getOwnPropertyDescriptor(context.object, key);
    if (!descriptor) missingVariable(key);
    if (!Object.hasOwn(descriptor, 'value')) operand('Expected a FEEL data property');
    const value = descriptor.value;
    if (computed.has(context)) return charge(value);
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return charge(value);
    if (typeof value === 'number') return charge(numeric(value));
    if (typeof value !== 'object') unsupported();
    charge(null);
    const wrapped = new Context(value);
    if (!Array.isArray(value)) return wrapped;
    const length = integer(Object.getOwnPropertyDescriptor(value, 'length')?.value);
    if (depth >= 16 || length > MAX_LIST) limit();
    return Array.from({ length }, (_, i) => access(wrapped, String(i), depth + 1));
  }

  const locals = new Map();
  let iterations = 2048;
  const root = new Context(variables);
  const tokens = scan(expression);
  let index = tokens[0] === '=' ? 1 : 0;
  const accept = t => {
    if (tokens[index] !== t) return false;
    index++;
    return true;
  };
  const expect = t => { if (!accept(t)) invalid(); };

  function sequence(end, depth, first) {
    if (!first && accept(end)) return [];
    const entries = [first || parse(0, depth)];
    while (accept(',')) {
      if (entries.length >= MAX_LIST) limit();
      entries.push(parse(0, depth));
    }
    expect(end);
    return entries;
  }
  function restore(key, previous) {
    if (previous === undefined) locals.delete(key);
    else locals.set(key, previous);
  }

  function contextLiteral(depth) {
    const fields = new Map();
    if (!accept('}')) {
      do {
        const start = index;
        while (word(tokens[index])) index++;
        const name = start === index ? quoted(tokens[index++]) : tokens.slice(start, index).join(' ');
        if (blocked.has(name)) unsupported();
        if (fields.has(name)) invalid('Duplicate FEEL context field');
        if (fields.size >= MAX_LIST) limit();
        expect(':');
        fields.set(name, parse(0, depth));
      } while (accept(','));
      expect('}');
    }
    return () => {
      const values = Object.create(null);
      const saved = new Map();
      try {
        for (const [name, expression] of fields) {
          values[name] = charge(expression());
          saved.set(name, locals.get(name));
          locals.set(name, values[name]);
        }
        const result = new Context(values);
        computed.add(result);
        return result;
      } finally {
        for (const [name, previous] of saved) restore(name, previous);
      }
    };
  }

  function range(first, last) {
    const start = integer(first()), end = integer(last());
    const length = Math.abs(end - start) + 1;
    if (length > MAX_LIST) limit();
    return charge(Array.from({ length }, (_, i) => start + (end < start ? -i : i)));
  }

  // Evaluate each dependent source in the scope of the preceding bindings.
  // A single result buffer bounds the product, without flattening list values.
  function iterate(mode, bindings, body) {
    const result = [];
    let sawNull = false;
    function visit(i) {
      const { key, source } = bindings[i];
      const previous = locals.get(key);
      try {
        for (const item of list(source())) {
          if (--iterations < 0) limit();
          locals.set(key, item);
          if (i + 1 < bindings.length) {
            if (visit(i + 1)) return true;
            continue;
          }
          const value = body();
          if (mode === 'for') {
            if (result.length >= MAX_LIST) limit();
            result.push(charge(value));
          } else if (mode === 'filter') {
            if (logical(value) === true) result.push(charge(item));
          } else {
            const cond = logical(value);
            if (cond === null) {
              sawNull = true;
            } else if (cond === (mode === 'some')) {
              return true;
            }
          }
        }
        return false;
      } finally {
        restore(key, previous);
      }
    }
    const decisive = visit(0);
    if (mode === 'some') return decisive ? true : sawNull ? null : false;
    if (mode === 'every') return decisive ? false : sawNull ? null : true;
    return result;
  }

  function primary(depth) {
    const token = tokens[index++];
    if (token === undefined) invalid();
    if (token === '(') {
      const inner = parse(0, depth);
      expect(')');
      return inner;
    }
    if (token === '[') {
      const items = sequence(']', depth);
      return () => items.map(entry => entry());
    }
    if (token === '{') return contextLiteral(depth);
    if (token === 'some' || token === 'every' || token === 'for') {
      const bindings = [];
      do {
        if (bindings.length >= 16) limit();
        const key = tokens[index++];
        if (!word(key)) unsupported();
        if (bindings.some(b => b.key === key)) invalid('Duplicate FEEL iterator');
        expect('in');
        const first = parse(0, depth);
        if (token === 'for' && accept('..')) {
          const last = parse(0, depth);
          bindings.push({ key, source: () => range(first, last) });
        } else bindings.push({ key, source: first });
      } while (accept(','));
      expect(token === 'for' ? 'return' : 'satisfies');
      const body = parse(0, depth);
      return () => iterate(token, bindings, body);
    }
    if (token === 'if') {
      const condition = parse(0, depth);
      expect('then');
      const yes = parse(0, depth);
      expect('else');
      const no = parse(0, depth);
      return () => logical(condition()) ? yes() : no();
    }
    if (token === '-' || token === '+') {
      const operand = parse(6, depth);
      return () => {
        const value = operand();
        if (value instanceof Temporal && ['duration', 'months'].includes(value.kind)) {
          return token === '-' ? new Temporal(value.kind, -value.value) : value;
        }
        return token === '-' ? -numeric(value) : numeric(value);
      };
    }
    if (token === 'true') return () => true;
    if (token === 'false') return () => false;
    if (token === 'null') return () => null;
    if (token === '@') {
      const value = temporal(quoted(tokens[index++]));
      return () => value;
    }
    if (token.startsWith('"')) {
      const value = quoted(token);
      return () => value;
    }
    if (/^(?:\d|\.\d)/.test(token)) {
      const value = numeric(Number(token));
      return () => value;
    }
    if (!word(token)) unsupported();
    if (token === 'not' && tokens[index] !== '(') {
      const operand = parse(3, depth);
      return () => call('not', [operand()]);
    }
    // Only explicitly registered multi-word functions consume keywords
    // such as "and" in "date and time".
    for (let extra = 2; extra >= 0; extra--) {
      if (tokens[index + extra] !== '(') continue;
      const name = tokens.slice(index - 1, index + extra).join(' ');
      const arities = functions.get(name);
      if (!arities) {
        if (!extra) unsupported();
        continue;
      }
      index += extra + 1;
      const args = sequence(')', depth);
      if (arities.length ? !arities.includes(args.length) : !args.length) invalid('Invalid FEEL argument count');
      return () => charge(call(name, args.map(arg => arg())));
    }
    const start = index - 1;
    while (word(tokens[index]) && !precedence.has(tokens[index]) && !['then', 'else', 'satisfies', 'return'].includes(tokens[index])) index++;
    const name = tokens.slice(start, index).join(' ');
    return () => locals.has(name) ? charge(locals.get(name)) : access(root, name);
  }

  function membership(left, depth) {
    const open = tokens[index++];
    const end = open === '(' ? ')' : ']';
    if (open === '[' && accept(']')) return () => { left(); return false; };
    const first = parse(0, depth);
    if (!accept('..')) {
      const values = sequence(end, depth, first);
      return () => binary('in', left(), () => values.map(entry => entry()));
    }
    const last = parse(0, depth);
    const close = tokens[index++];
    if (close !== ']' && close !== ')') invalid();
    return () => {
      const value = left();
      return binary('and', compare(open === '[' ? '>=' : '>', value, first()),
        () => compare(close === ']' ? '<=' : '<', value, last()));
    };
  }

  function parse(min, depth) {
    if (depth >= 64) limit();
    const atom = primary(depth + 1);
    let result = () => { charge(null); return atom(); };
    for (;;) {
      const left = result;
      if (accept('.')) {
        const start = index;
        while (word(tokens[index]) && !precedence.has(tokens[index]) &&
          !['then', 'else', 'satisfies', 'return'].includes(tokens[index])) index++;
        const key = tokens.slice(start, index).join(' ');
        if (!word(key) || tokens[index] === '(') unsupported();
        result = () => {
          const value = left();
          if (!Array.isArray(value)) return access(value, key);
          charge(value);
          return value.map(item => access(item, key));
        };
        continue;
      }
      if (accept('[')) {
        const start = index;
        const at = parse(0, depth + 1);
        // Filter syntax uses an explicit item reference. An unqualified
        // numeric selector continues to use FEEL's one-based indexing.
        const filter = tokens.slice(start, index).some((t, i) => t === 'item' && tokens[start + i - 1] !== '.');
        expect(']');
        if (filter) {
          result = () => iterate('filter', [{ key: 'item', source: left }], at);
          continue;
        }
        result = () => {
          const values = list(left()), i = integer(at());
          return i === 0 ? null : values.at(i > 0 ? i - 1 : i) ?? null;
        };
        continue;
      }
      const op = tokens[index];
      const rank = precedence.get(op);
      if (!rank || rank < min) return result;
      index++;
      if (op === 'in' && ['(', '['].includes(tokens[index])) {
        result = membership(left, depth + 1);
      } else if (op === 'between') {
        const low = parse(4, depth + 1);
        expect('and');
        const high = parse(4, depth + 1);
        result = () => {
          const value = left();
          return binary('and', compare('>=', value, low()), () => compare('<=', value, high()));
        };
      } else {
        const right = parse(op === '**' ? rank : rank + 1, depth + 1);
        result = () => charge(binary(op, left(), right));
      }
    }
  }

  const run = parse(0, 0);
  if (index !== tokens.length) unsupported();
  const output = run();
  if (output instanceof Temporal) return output.text();
  if (output === null || ['number', 'string', 'boolean'].includes(typeof output)) return output;
  unsupported();
}
