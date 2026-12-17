// Bounded XPath 1.0 interpreter over caller-supplied JSON values.
// No host objects, dynamic code, resolvers or user-defined functions.
function fail(code, detail) {
  throw Object.assign(new Error('XPath: ' + detail), { code: 'xpath-' + code });
}
function limit() { fail('limit', 'resource limit exceeded'); }
function syntax() { fail('syntax', 'invalid expression'); }
function type() { fail('type', 'unexpected value type'); }
function unsupported() { fail('unsupported', 'unsupported function, axis or syntax'); }

const precedence = new Map([
  ['or', 1], ['and', 2], ['=', 3], ['!=', 3],
  ['<', 4], ['<=', 4], ['>', 4], ['>=', 4],
  ['+', 5], ['-', 5], ['*', 6], ['div', 6], ['mod', 6], ['|', 8],
]);
const axes = new Set(['child', 'attribute', 'self', 'parent', 'ancestor', 'ancestor-or-self',
  'descendant', 'descendant-or-self', 'following-sibling', 'preceding-sibling', 'following', 'preceding']);
const nodeTests = new Set(['text', 'node', 'comment', 'processing-instruction']);
const arities = new Map();
for (const [min, max, names] of [
  [0, 0, 'last position true false'],
  [0, 1, 'name local-name namespace-uri string string-length normalize-space number'],
  [1, 1, 'count boolean not lang sum floor ceiling round id'],
  [2, 2, 'starts-with contains substring-before substring-after'],
  [2, 3, 'substring'], [2, Infinity, 'concat'], [3, 3, 'translate'],
]) for (const name of names.split(' ')) arities.set(name, [min, max]);

const accessors = new Map([
  ['getDataObject', [1, 2]], ['getDataInput', [1, 1]], ['getDataOutput', [1, 1]],
  ['getProcessProperty', [1, 2]], ['getActivityProperty', [2, 2]], ['getEventProperty', [2, 2]],
  ['getProcessInstanceAttribute', [1, 2]], ['getActivityInstanceAttribute', [2, 2]],
  ['getChoreographyInstanceAttribute', [1, 1]],
]);

const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const xml = 'http://www.w3.org/XML/1998/namespace';

// The enclosing XML element supplies in-scope prefixes. Only standalone
// callers without a namespace context get the conventional BPMN aliases.
function namespaceContext(input) {
  const table = new Map([['xml', xml]]);
  if (input === undefined) input = { bpmn: model, bpmn2: model, m: model };
  if (!input || typeof input !== 'object' || Array.isArray(input)) type();
  let remaining = 65536;
  for (const key of Object.keys(input)) {
    const uri = Object.getOwnPropertyDescriptor(input, key)?.value;
    if (typeof uri !== 'string' || (key === 'xml' && uri !== xml)) type();
    if ((remaining -= key.length + uri.length + 1) < 0) limit();
    if (key && uri) table.set(key, uri);
  }
  return table;
}
function namespaceOf(key, ns) {
  const separator = key.indexOf(':');
  if (separator < 0) return '';
  return ns.get(key.slice(0, separator)) ?? unsupported();
}
function parse(source, ns) {
  if (typeof source !== 'string') type();
  if (source.length > 4096) limit();
  const token = /[ \t\r\n]+|"[^"]*"|'[^']*'|\/\/|::|\.\.|!=|<=|>=|(?:\d+(?:\.\d*)?|\.\d+)|[\p{L}_][\p{L}\p{N}\p{M}_.-]*(?::(?:[\p{L}_][\p{L}\p{N}\p{M}_.-]*|\*))?|[-+*/=<>|@.,$()[\]]/uy;
  const tokens = [];
  while (token.lastIndex < source.length) {
    const match = token.exec(source);
    if (!match) syntax();
    if (!/^[ \t\r\n]/.test(match[0])) tokens.push(match[0]);
    if (tokens.length > 512) limit();
  }
  let i = 0, depth = 0;
  const peek = () => tokens[i];
  const take = t => peek() === t && (++i, true);
  const expect = t => { if (!take(t)) syntax(); };
  const isName = t => t && /^[\p{L}_]/u.test(t);
  const name = () => {
    if (!isName(peek())) syntax();
    return tokens[i++];
  };
  function predicates() {
    const list = [];
    while (take('[')) {
      list.push(expression());
      expect(']');
    }
    return list;
  }
  function isStep() {
    return ['.', '..', '@', '*'].includes(peek()) ||
      (isName(peek()) && (tokens[i + 1] !== '(' || nodeTests.has(peek())));
  }
  function step() {
    if (take('.')) return ['self', 'node()', []];
    if (take('..')) return ['parent', 'node()', []];
    let axis = 'child';
    if (take('@')) axis = 'attribute';
    else if (tokens[i + 1] === '::') {
      axis = name();
      expect('::');
    }
    if (!axes.has(axis)) unsupported();
    let test = take('*') ? '*' : name();
    namespaceOf(test, ns);
    if (take('(')) {
      if (!nodeTests.has(test)) unsupported();
      if (test === 'processing-instruction' && /^['"]/.test(peek())) i++;
      expect(')');
      test += '()';
    }
    return [axis, test, predicates()];
  }
  function primary() {
    if (take('(')) {
      const value = expression();
      expect(')');
      return value;
    }
    if (take('$')) {
      const key = name();
      if (key.endsWith(':*')) syntax();
      return { kind: 'var', key };
    }
    if (/^['"]/.test(peek())) return { kind: 'value', value: tokens[i++].slice(1, -1) };
    if (/^[\d.]/.test(peek())) return { kind: 'value', value: Number(tokens[i++]) };
    let fn = name();
    if (fn.includes(':')) {
      if (namespaceOf(fn, ns) !== model) unsupported();
      fn = fn.slice(fn.indexOf(':') + 1);
      if (!accessors.has(fn)) unsupported();
    }
    const arity = arities.get(fn) ?? accessors.get(fn);
    if (!arity) unsupported();
    expect('(');
    const args = [];
    if (!take(')')) {
      do { args.push(expression()); } while (take(','));
      expect(')');
    }
    if (args.length < arity[0] || args.length > arity[1]) syntax();
    if (accessors.has(fn) && fn !== 'getDataInput' && fn !== 'getDataOutput' &&
        args.some(arg => arg.kind !== 'value' || typeof arg.value !== 'string')) type();
    return { kind: 'call', fn, args };
  }
  function path() {
    let base;
    const steps = [];
    if (take('/')) {
      base = { kind: 'root' };
      if (isStep()) steps.push(step());
    } else if (peek() === '//') {
      // An initial // starts at the document root, even inside a predicate.
      base = { kind: 'root' };
    } else if (isStep()) {
      base = { kind: 'context' };
      steps.push(step());
    } else {
      base = primary();
      const tests = predicates();
      if (tests.length) base = { kind: 'filter', base, tests };
    }
    while (peek() === '/' || peek() === '//') {
      if (tokens[i++] === '//') steps.push(['descendant-or-self', 'node()', []]);
      steps.push(step());
    }
    return steps.length ? { kind: 'path', base, steps } : base;
  }
  function expression(min = 1) {
    if (++depth > 48) limit();
    let left = take('-') ? { kind: 'neg', value: expression(7) } : path();
    while (precedence.get(peek()) >= min) {
      const op = tokens[i++];
      left = { kind: 'op', op, left, right: expression(precedence.get(op) + 1) };
    }
    depth--;
    return left;
  }
  const ast = expression();
  if (i !== tokens.length) syntax();
  return ast;
}

const nodes = value => Array.isArray(value) ? value : type();
const bool = value => Array.isArray(value) ? value.length !== 0 : Boolean(value);
function string(value) {
  if (Array.isArray(value)) return value[0]?.text ?? '';
  if (typeof value !== 'number') return String(value);
  // XPath decimal notation never uses an exponent.
  const [mantissa, power] = String(Math.abs(value)).split('e');
  if (!power) return String(value);
  const digits = mantissa.replace('.', '');
  const point = Number(power) + 1;
  const body = point <= 0 ? '0.' + '0'.repeat(-point) + digits :
    point >= digits.length ? digits.padEnd(point, '0') : digits.slice(0, point) + '.' + digits.slice(point);
  return value < 0 ? '-' + body : body;
}
function toNumber(value) {
  if (typeof value === 'boolean' || typeof value === 'number') return Number(value);
  const s = string(value);
  return /^[ \t\r\n]*-?(?:\d+(?:\.\d*)?|\.\d+)[ \t\r\n]*$/.test(s) ? Number(s) : NaN;
}

function run(source, variables, namespaces) {
  const ns = namespaceContext(namespaces);
  const ast = parse(source, ns);
  let remaining = 1_000_000;
  function charge(amount = 1) { if ((remaining -= amount) < 0) limit(); }
  function number(value) {
    if (typeof value !== 'number' && typeof value !== 'boolean') charge(string(value).length);
    return toNumber(value);
  }
  const all = [];
  const ids = new Map();
  const fields = new Map();
  function add(parent, kind, key, text = '') {
    if (all.length >= 4096) limit();
    charge(text.length + key.length);
    const node = { parent, kind, key, text, index: all.length, children: [], attrs: [] };
    all.push(node);
    if (parent) (kind === 'attribute' ? parent.attrs : parent.children).push(node);
    return node;
  }
  const root = add(null, 'root', '');
  function record(parent, object, depth) {
    if (depth > 48) limit();
    if (!object || typeof object !== 'object' || Array.isArray(object) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(object))) type();
    const members = new Map();
    fields.set(parent, members);
    // Attribute nodes precede child nodes in document order, regardless
    // of their key order. Only xml:id has a known ID type in JSON input.
    const keys = Object.keys(object);
    if (keys.length > 4096) limit();
    const attributes = keys.filter(key => key.startsWith('@'));
    const children = keys.filter(key => !key.startsWith('@'));
    for (const key of [...attributes, ...children]) {
      charge(key.length + 1);
      const value = Object.getOwnPropertyDescriptor(object, key);
      if (!value || !Object.hasOwn(value, 'value')) type();
      const raw = value.value;
      if (typeof raw === 'number' && !Number.isFinite(raw)) type();
      if (key === '#text' || key.startsWith('@')) {
        if (!['string', 'number', 'boolean'].includes(typeof raw)) type();
        const value = string(raw);
        if (key === '@xml:id' && !ids.has(value)) ids.set(value, parent);
        if (key !== '#text' || value !== '') {
          add(parent, key === '#text' ? 'text' : 'attribute', key.slice(1), value);
        }
        continue;
      }
      const group = [];
      const repeated = Array.isArray(raw);
      const length = repeated ? raw.length : 1;
      if (length > 4096) limit();
      charge(length);
      for (let i = 0; i < length; i++) {
        const item = repeated ? Object.getOwnPropertyDescriptor(raw, i)?.value : raw;
        if (item === null) continue;
        if (typeof item === 'number' && !Number.isFinite(item)) type();
        const element = add(parent, 'element', key);
        group.push(element);
        if (typeof item === 'object') record(element, item, depth + 1);
        else if (['string', 'number', 'boolean'].includes(typeof item)) {
          element.text = string(item);
          if (element.text) add(element, 'text', '', element.text);
        } else type();
      }
      members.set(key, raw == null || typeof raw === 'object' ? group : raw);
    }
    let size = 0;
    for (const child of parent.children) size += child.text.length;
    charge(size);
    parent.text = parent.children.map(child => child.text).join('');
  }
  record(root, variables, 0);

  function select(node, axis) {
    const parent = node.parent;
    if (axis === 'self') return [node];
    if (axis === 'child') return node.children;
    if (axis === 'parent') return parent ? [parent] : [];
    if (axis === 'attribute') return node.attrs;
    if (axis === 'ancestor' || axis === 'ancestor-or-self') {
      const items = axis === 'ancestor' ? [] : [node];
      for (let p = parent; p; p = p.parent) items.push(p);
      return items;
    }
    if (axis === 'descendant' || axis === 'descendant-or-self') {
      const items = axis === 'descendant' ? [] : [node];
      function visit(n) {
        charge();
        for (const child of n.children) {
          items.push(child);
          visit(child);
        }
      }
      visit(node);
      return items;
    }
    if (axis.endsWith('-sibling')) {
      if (!parent || node.kind === 'attribute') return [];
      charge(parent.children.length);
      const i = parent.children.indexOf(node);
      return axis === 'following-sibling' ? parent.children.slice(i + 1) :
        parent.children.slice(0, i).reverse();
    }
    charge(all.length);
    if (axis === 'following') {
      const excluded = new Set(select(node, 'descendant'));
      return all.slice(node.index + 1).filter(n => n.kind !== 'attribute' && !excluded.has(n));
    }
    const excluded = new Set(select(node, 'ancestor'));
    return all.slice(0, node.index).reverse().filter(n => n.kind !== 'attribute' && !excluded.has(n));
  }
  function matches(node, axis, test) {
    charge(1 + test.length);
    if (test === 'node()') return true;
    if (test === 'text()') return node.kind === 'text';
    if (test.endsWith('()')) return false;
    if (node.kind !== (axis === 'attribute' ? 'attribute' : 'element')) return false;
    if (test === '*' || node.key === test) return true;
    if (!test.includes(':') || !node.key.includes(':')) return false;
    charge(node.key.length);
    const prefix = node.key.slice(0, node.key.indexOf(':'));
    return ns.get(prefix) === namespaceOf(test, ns) &&
      (test.endsWith(':*') || test.slice(test.indexOf(':')) === node.key.slice(node.key.indexOf(':')));
  }
  function filter(items, tests) {
    for (const test of tests) {
      charge(items.length);
      items = items.filter((node, index) => {
        const value = evaluate(test, { node, position: index + 1, size: items.length });
        return typeof value === 'number' ? value === index + 1 : bool(value);
      });
    }
    return items;
  }
  function ordered(items) {
    charge(items.size);
    return Array.from(items).sort((a, b) => a.index - b.index);
  }
  function compare(op, a, b) {
    charge();
    const equality = op === '=' || op === '!=';
    if (equality && (typeof a === 'boolean' || typeof b === 'boolean')) {
      return (bool(a) === bool(b)) === (op === '=');
    }
    // Each relation, including !=, is existential for two node sets.
    if (Array.isArray(a)) return a.some(n => compare(op, n.text, b));
    if (Array.isArray(b)) return b.some(n => compare(op, a, n.text));
    if (typeof a === 'string') charge(a.length);
    if (typeof b === 'string') charge(b.length);
    if (equality) {
      const same = typeof a === 'number' || typeof b === 'number' ?
        number(a) === number(b) : string(a) === string(b);
      return op === '=' ? same : !same;
    }
    const x = number(a), y = number(b);
    switch (op) {
      case '<': return x < y;
      case '<=': return x <= y;
      case '>': return x > y;
      case '>=': return x >= y;
    }
  }
  function lookup(fn, args) {
    const env = fields.get(root);
    // An explicit function table takes priority over shorthand variables.
    const table = env.get(fn);
    let container = env;
    if (table !== undefined) container = fields.get(nodes(table)[0]);
    let result;
    for (const arg of args) {
      result = container?.get(string(arg));
      container = Array.isArray(result) ? fields.get(result[0]) : null;
    }
    return result ?? [];
  }
  function call(fn, args, ctx) {
    if (accessors.has(fn)) return lookup(fn, args);
    const [x = [ctx.node], y, z] = args;
    const text = () => string(x);
    switch (fn) {
      case 'last': return ctx.size;
      case 'position': return ctx.position;
      case 'count': return nodes(x).length;
      case 'id': {
        const result = new Set();
        const values = Array.isArray(x) ? x.map(n => n.text) : [string(x)];
        for (const value of values) {
          charge(value.length + 1);
          for (const key of value.split(/[ \t\n\r]+/)) {
            if (key && ids.has(key)) result.add(ids.get(key));
          }
        }
        return ordered(result);
      }
      case 'name':
      case 'local-name':
      case 'namespace-uri': {
        const first = nodes(x)[0];
        if (!first || first.kind === 'text') return '';
        if (fn === 'local-name') return first.key.slice(first.key.indexOf(':') + 1);
        if (fn === 'namespace-uri') return namespaceOf(first.key, ns);
        return first.key;
      }
      case 'string': return text();
      case 'concat': return args.map(string).join('');
      case 'starts-with': return text().startsWith(string(y));
      case 'contains': return text().includes(string(y));
      case 'substring-before':
      case 'substring-after': {
        const input = text(), search = string(y);
        const i = input.indexOf(search);
        if (i < 0) return '';
        return fn === 'substring-before' ? input.slice(0, i) : input.slice(i + search.length);
      }
      case 'substring': {
        const from = Math.round(number(y));
        const end = z === undefined ? Infinity : from + Math.round(number(z));
        return Array.from(text()).filter((_, i) => i + 1 >= from && i + 1 < end).join('');
      }
      case 'string-length': return Array.from(text()).length;
      case 'normalize-space': return text().replace(/[ \t\n\r]+/g, ' ').replace(/^ | $/g, '');
      case 'translate': {
        const mapping = new Map();
        const replacement = Array.from(string(z));
        Array.from(string(y)).forEach((c, i) => {
          if (!mapping.has(c)) mapping.set(c, replacement[i] ?? '');
        });
        return Array.from(text(), c => mapping.get(c) ?? c).join('');
      }
      case 'boolean': return bool(x);
      case 'not': return !bool(x);
      case 'true': return true;
      case 'false': return false;
      case 'lang': {
        const target = text().toLowerCase();
        for (let n = ctx.node; n; n = n.parent) {
          charge(n.attrs.length);
          const attr = n.attrs.find(a => a.key === 'xml:lang');
          if (attr) {
            charge(attr.text.length);
            const lang = attr.text.toLowerCase();
            return lang === target || lang.startsWith(target + '-');
          }
        }
        return false;
      }
      case 'number': return number(x);
      case 'sum': return nodes(x).reduce((total, n) => {
        charge(n.text.length + 1);
        return total + number(n.text);
      }, 0);
      case 'floor': return Math.floor(number(x));
      case 'ceiling': return Math.ceil(number(x));
      case 'round': return Math.round(number(x));
      default: unsupported();
    }
  }
  function evaluate(ast, ctx) {
    charge();
    switch (ast.kind) {
      case 'value': return ast.value;
      case 'root': return [root];
      case 'context': return [ctx.node];
      case 'var': {
        const env = fields.get(root);
        if (!env.has(ast.key)) fail('variable', 'missing variable');
        return env.get(ast.key);
      }
      case 'neg': return -number(evaluate(ast.value, ctx));
      case 'filter': return filter(nodes(evaluate(ast.base, ctx)), ast.tests);
      case 'path': {
        let items = nodes(evaluate(ast.base, ctx));
        for (const [axis, test, tests] of ast.steps) {
          const set = new Set();
          charge(items.length + 1);
          for (const node of items) {
            const candidates = select(node, axis).filter(n => matches(n, axis, test));
            for (const hit of filter(candidates, tests)) set.add(hit);
          }
          items = ordered(set);
        }
        return items;
      }
      case 'call': {
        const args = ast.args.map(arg => evaluate(arg, ctx));
        const useContext = !args.length && arities.get(ast.fn)?.[1] === 1;
        for (const arg of useContext ? [[ctx.node]] : args) {
          if (Array.isArray(arg)) charge(arg[0]?.text.length ?? 0);
          else if (typeof arg === 'string') charge(arg.length);
        }
        const value = call(ast.fn, args, ctx);
        if (typeof value === 'string') charge(value.length);
        return value;
      }
      case 'op': {
        const a = evaluate(ast.left, ctx);
        if (ast.op === 'and') return bool(a) && bool(evaluate(ast.right, ctx));
        if (ast.op === 'or') return bool(a) || bool(evaluate(ast.right, ctx));
        const b = evaluate(ast.right, ctx);
        if (ast.op === '|') {
          charge(nodes(a).length + nodes(b).length);
          return ordered(new Set([...a, ...b]));
        }
        switch (ast.op) {
          case '+': return number(a) + number(b);
          case '-': return number(a) - number(b);
          case '*': return number(a) * number(b);
          case 'div': return number(a) / number(b);
          case 'mod': return number(a) % number(b);
          default: return compare(ast.op, a, b);
        }
      }
      default: syntax();
    }
  }
  return evaluate(ast, { node: root, position: 1, size: 1 });
}

export function evaluateXPath(expression, variables = {}, namespaces) {
  const value = run(expression, variables, namespaces);
  return Array.isArray(value) ? string(value) : value;
}

export function evaluateXPathBoolean(expression, variables = {}, namespaces) {
  return bool(run(expression, variables, namespaces));
}
