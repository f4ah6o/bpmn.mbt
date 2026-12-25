// Optional, synchronous previews. The core parser, editor and simulator do
// not evaluate document text. An explicit language always wins over wrappers.
import { invoke } from './core.mjs';
import { BpmnError } from './api.mjs';
import { evaluateXPath } from './xpath.mjs';
import { evaluateFeel } from './feel.mjs';
import { evaluateUEL } from './uel.mjs';

const xpath = 'http://www.w3.org/1999/XPath';
const conditions = new Set(['conditionExpression', 'condition', 'loopCondition', 'completionCondition', 'activationCondition']);
const timers = new Set(['timeDuration', 'timeDate', 'timeCycle']);
const validErrorKinds = new Set([
  'missing_variable',
  'invalid_expression',
  'unsupported_expression',
  'invalid_operand',
  'resource_limit',
  'non_boolean_condition',
]);

function interpreter(language) {
  const name = language.toLowerCase();
  if (language === xpath || language === 'https://www.w3.org/1999/XPath' ||
      ['xpath', 'xpath1.0', 'xpath 1.0', 'urn:xpath'].includes(name)) return evaluateXPath;
  if (['feel', 'urn:feel'].includes(name) ||
      /^https?:\/\/www\.omg\.org\/spec\/(?:DMN\/\d{8}\/FEEL|FEEL\/\d{8})\/?$/i.test(language)) return evaluateFeel;
  if (['uel', 'juel', 'urn:uel', 'urn:juel', 'http://www.java.com/javaee/uel'].includes(name)) return evaluateUEL;
}

function inferLanguage(expression) {
  if (/^[#$]\{/.test(expression)) return 'uel';
  if (expression.startsWith('=')) return 'feel';
  return xpath;
}

// Take a bounded snapshot of own JSON data properties. Avoid inherited
// properties, accessor execution, and user-controlled coercion or toJSON.
function inputs(variables) {
  if (!variables || typeof variables !== 'object' || Array.isArray(variables)) throw new TypeError();
  let count = 8192, characters = 262144;
  function copy(value, depth) {
    if (depth > 32 || --count < 0) throw new RangeError();
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      if ((characters -= value.length) < 0) throw new RangeError();
      return value;
    }
    if (typeof value !== 'object') throw new TypeError();
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== null && proto !== Object.prototype) throw new TypeError();
    if (array && value.length > count) throw new RangeError();
    const out = array ? [] : Object.create(null);
    const keys = Object.keys(value);
    if (keys.length > count || (array && keys.length !== value.length)) throw new RangeError();
    for (const key of keys) {
      if ((characters -= key.length) < 0) throw new RangeError();
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError();
      if (array && !/^(?:0|[1-9]\d*)$/.test(key)) throw new TypeError();
      out[key] = copy(descriptor.value, depth + 1);
    }
    return out;
  }
  return copy(variables, 0);
}

// ISO 8601 literals in timer slots do not need an expression interpreter.
// Validate their shape without scheduling a timer or looking up a time zone.
function duration(value) {
  return /^P(?:\d+(?:[.,]\d+)?W|(?=\d|T\d)(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:[.,]\d+)?S)?)?)$/.test(value);
}
function date(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:[.,]\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day > 0 && day <= [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
}
function validTimer(role, value) {
  if (typeof value !== 'string' || value.length > 8192) return false;
  if (role === 'timeDuration') return duration(value);
  if (role === 'timeDate') return date(value);
  const parts = value.split('/');
  if (!/^R\d*$/.test(parts[0])) return false;
  if (parts.length === 2) return duration(parts[1]);
  if (parts.length !== 3) return false;
  return (date(parts[1]) && (duration(parts[2]) || date(parts[2]))) || (duration(parts[1]) && date(parts[2]));
}

function violation(role, value) {
  if (value !== null && !Number.isFinite(value) && !['string', 'boolean'].includes(typeof value)) {
    return { kind: 'invalid_operand', message: 'Expected a finite JSON scalar result' };
  }
  if (conditions.has(role) && typeof value !== 'boolean') {
    return { kind: 'non_boolean_condition', message: 'A condition must return a boolean' };
  }
  if (role === 'loopCardinality' && (!Number.isSafeInteger(value) || value < 0)) {
    return { kind: 'invalid_operand', message: 'Loop cardinality must be a nonnegative safe integer' };
  }
  if (timers.has(role) && !validTimer(role, value)) {
    return { kind: 'invalid_operand', message: 'Expected an ISO 8601 value for ' + role };
  }
  return null;
}

function snapshot(xml) {
  if (typeof xml !== 'string') throw new TypeError('Expected a document with XML text');
  if (xml.length > 8 * 1024 * 1024) {
    throw new BpmnError({ severity: 'error', code: 'expression-limit', message: 'Document exceeds the expression preview limit' });
  }
  const reply = JSON.parse(invoke(JSON.stringify({ op: 'expressionSnapshot', xml })));
  if (!reply.ok) throw new BpmnError(reply.diagnostic);
  return reply.value;
}

/** Evaluate each BPMN expression independently in document order. No
 * assignment is applied and no data is shared between expression results.
 * In addition to engine-specific limits, each document has a shared budget. */
export function evaluateExpressions(document, variables = {}) {
  const items = snapshot(document?.xml);
  if (!items.length) return [];
  let context;
  try { context = inputs(variables); } catch { /* untrusted or oversized input */ }
  let evaluations = 256, source = 65536, output = 262144;
  return items.map(({ element_id, role, language: declared, expression, unsupported, namespaces }) => {
    const language = declared?.trim() ?? inferLanguage(expression);
    const row = { element_id, role, language, expression };
    const error = (message, error_kind = 'invalid_expression') => ({ ...row, status: 'error', error_kind, message });
    const skip = message => ({ ...row, status: 'unsupported', error_kind: 'unsupported_expression', message });
    if (unsupported) return skip('Unsupported expression type or embedded markup');
    const evaluate = interpreter(language);
    if (!evaluate) return skip('Unsupported expression language');
    if (!expression) return error('Expression is empty', 'invalid_expression');
    if (!context) return error('Variables must be bounded JSON data', 'invalid_operand');
    if (expression.length > 8192 || --evaluations < 0 || (source -= expression.length) < 0) {
      return error('Expression evaluation budget exceeded', 'resource_limit');
    }
    try {
      const literal = timers.has(role) && validTimer(role, expression);
      const value = literal ? expression : evaluate(expression, context, namespaces);
      const issue = violation(role, value);
      if (issue) return error(issue.message, issue.kind);
      if (typeof value === 'string' && (output -= value.length) < 0) {
        return error('Expression result budget exceeded', 'resource_limit');
      }
      return { ...row, status: 'evaluated', value };
    } catch (cause) {
      if (['unsupported', 'xpath-unsupported'].includes(cause?.code)) return skip('Unsupported expression syntax or function');
      const kind = validErrorKinds.has(cause?.kind) ? cause.kind : 'invalid_expression';
      return error(typeof cause?.message === 'string' ? cause.message.slice(0, 240) : 'Expression evaluation failed', kind);
    }
  });
}
