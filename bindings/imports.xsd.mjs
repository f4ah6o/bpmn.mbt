// Synchronous, offline checks on XSD 1.0 schema *documents*. Namespace
// binding and the declaration graph have already been built by checkExternal.
// Never evaluate user regular expressions or XPath as JavaScript.
import { XSD } from './imports.external.mjs';

const children = node => node.children.filter(c => c.uri === XSD && c.tag !== 'annotation');
const facets = new Set([
  'length', 'minLength', 'maxLength', 'pattern', 'enumeration', 'whiteSpace',
  'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive', 'totalDigits', 'fractionDigits',
]);
const particles = ['sequence', 'choice', 'all', 'group'];
const declarations = ['element', 'attribute', 'simpleType', 'complexType', 'group', 'attributeGroup'];
// Qualified extension attributes are intentionally absent from node.attrs.
const allowed = new Map(Object.entries({
  schema: 'targetNamespace version finalDefault blockDefault attributeFormDefault elementFormDefault',
  include: 'schemaLocation', import: 'namespace schemaLocation', redefine: 'schemaLocation',
  element: 'name ref type default fixed form nillable abstract final block substitutionGroup',
  attribute: 'name ref type default fixed form use',
  group: 'name ref', attributeGroup: 'name ref',
  any: 'namespace processContents', anyAttribute: 'namespace processContents',
  simpleType: 'name final', complexType: 'name final abstract block mixed',
  union: 'memberTypes', list: 'itemType', extension: 'base', restriction: 'base',
  complexContent: 'mixed', key: 'name', keyref: 'name refer', unique: 'name',
  selector: 'xpath', field: 'xpath', notation: 'name public system',
}).map(([name, keys]) => [name, new Set(keys.split(' '))]));
const bool = ['true', 'false', '0', '1'];
const space = ['preserve', 'replace', 'collapse'];
const has = (attrs, name) => Object.hasOwn(attrs, name);
const own = (attrs, names) => names.some(key => has(attrs, key));
const ncName = /^[A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}][A-Z_a-z0-9.\-\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]*$/u;
const nonNegative = s => /^([+]?\d+|-0+)$/.test(s);
const integer = s => /^[+-]?\d+$/.test(s);

// Compare arbitrary precision decimal values without rounding to a Number.
function decimal(s) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return;
  const [i, f = ''] = s.replace(/^[+-]/, '').split('.');
  const whole = i.replace(/^0+/, '') || '0';
  let end = f.length;
  while (end && f[end - 1] === '0') end--;
  const fraction = f.slice(0, end);
  return { sign: s[0] === '-' && (whole !== '0' || fraction) ? -1 : 1, whole, fraction };
}
function compare(a, b) {
  if (a.sign !== b.sign) return a.sign - b.sign;
  const cmp = (x, y) => x < y ? -1 : x > y ? 1 : 0;
  return a.sign * (a.whole.length - b.whole.length || cmp(a.whole, b.whole) || cmp(a.fraction, b.fraction));
}
const order = (a, b) => compare(decimal(a), decimal(b));

function occurrences(node, parent, fail) {
  const { attrs, tag } = node;
  const global = parent?.tag === 'schema' || parent?.tag === 'redefine';
  if (global || ![...particles, 'element', 'any'].includes(tag) || parent?.tag === 'group') {
    if (own(attrs, ['minOccurs', 'maxOccurs'])) fail('xsd-occurs', 'Occurrence not allowed on ' + tag);
    return;
  }
  const min = (attrs.minOccurs ?? '1').trim(), max = (attrs.maxOccurs ?? '1').trim();
  if (!nonNegative(min) || (max !== 'unbounded' && (!nonNegative(max) || order(min, max) > 0))) {
    fail('xsd-occurs', 'Invalid occurrence range on ' + tag);
  } else if ((tag === 'all' && (max === 'unbounded' || order(max, '1') !== 0)) ||
      (parent.tag === 'all' && (max === 'unbounded' || order(max, '1') > 0))) {
    fail('xsd-occurs', 'An all model group and its elements can occur at most once');
  }
}

// XSD Part 1 §§3.2–3.11. Consume the allowed ordered particle sequence;
// annotations are metadata, not embedded schema declarations.
function content(node, parent, fail) {
  const { tag, attrs: a } = node;
  const global = ['schema', 'redefine'].includes(parent?.tag);
  const kids = children(node);
  const error = message => fail('xsd-content', tag + ': ' + message);
  for (const name of Object.keys(a)) {
    if (['id', 'minOccurs', 'maxOccurs'].includes(name) || allowed.get(tag)?.has(name)) continue;
    if (facets.has(tag) && ['fixed', 'value'].includes(name)) continue;
    error('unknown attribute ' + name);
  }
  for (const name of ['ref', 'type', 'base', 'itemType', 'substitutionGroup', 'refer']) {
    if (!has(a, name)) continue;
    const parts = a[name].trim().split(':');
    if (parts.length > 2 || parts.some(value => !ncName.test(value))) error('invalid QName for ' + name);
  }
  if (node.text?.trim()) error('unexpected character data');
  if (node.children.some(c => c.uri !== XSD)) error('unexpected foreign child');
  if (tag !== 'schema' && tag !== 'redefine' &&
      node.children.some((c, i) => i > 0 && c.tag === 'annotation')) error('misplaced annotation');
  let i = 0;
  const take = names => {
    if (!names.includes(kids[i]?.tag)) return false;
    i++;
    return true;
  };
  const many = names => { while (take(names)) { /* consume */ } };
  const need = names => { if (!take(names)) error('expected ' + names.join(' or ')); };
  function attributes() {
    many(['attribute', 'attributeGroup']);
    take(['anyAttribute']);
  }
  for (const name of ['mixed', 'abstract', 'nillable']) {
    if (has(a, name) && !bool.includes(a[name].trim())) error('invalid ' + name);
  }
  for (const name of ['form', 'elementFormDefault', 'attributeFormDefault']) {
    if (has(a, name) && !['qualified', 'unqualified'].includes(a[name].trim())) error('invalid ' + name);
  }
  if (has(a, 'name') && !ncName.test(a.name.trim())) error('invalid declaration name');
  if (has(a, 'id') && !ncName.test(a.id.trim())) error('invalid ID');
  if (global && [...declarations, 'notation'].includes(tag) && !a.name) error('missing global name');
  if (['simpleType', 'complexType'].includes(tag) && !global && own(a, ['name', 'final', 'block', 'abstract'])) {
    error('inline types must be anonymous');
  }
  switch (tag) {
    case 'schema':
      many(['include', 'import', 'redefine']);
      many([...declarations, 'notation']);
      break;
    case 'redefine':
      many(['simpleType', 'complexType', 'group', 'attributeGroup']);
      break;
    case 'element':
    case 'attribute': {
      const element = tag === 'element';
      if (global ? has(a, 'ref') || has(a, 'form') : has(a, 'ref') === has(a, 'name')) {
        error('expected a name or local reference');
      }
      if (has(a, 'default') && has(a, 'fixed')) error('default and fixed are exclusive');
      if (element) {
        if (!global && own(a, ['abstract', 'final', 'substitutionGroup'])) error('global-only attribute');
        if (has(a, 'ref') && own(a, ['nillable', 'default', 'fixed', 'block'])) error('invalid reference attributes');
      } else {
        const use = a.use?.trim() ?? 'optional';
        if (!['optional', 'required', 'prohibited'].includes(use) || (global && has(a, 'use'))) error('invalid use');
        if (has(a, 'default') && use !== 'optional') error('only optional attributes may have a default');
        if (a.name === 'xmlns') error('reserved attribute name');
      }
      if (has(a, 'ref')) {
        if (own(a, ['type', 'form'])) error('reference cannot redeclare a type or form');
      } else {
        if (!has(a, 'type')) take(element ? ['complexType', 'simpleType'] : ['simpleType']);
        if (element) many(['unique', 'key', 'keyref']);
      }
      break;
    }
    case 'simpleType':
      need(['restriction', 'list', 'union']);
      break;
    case 'complexType':
      if (!take(['simpleContent', 'complexContent'])) {
        take(particles);
        attributes();
      }
      break;
    case 'simpleContent':
    case 'complexContent':
      need(['restriction', 'extension']);
      break;
    case 'restriction':
    case 'extension': {
      const simple = parent.tag === 'simpleType';
      if (!a.base && !simple) error('missing base');
      if (parent.tag === 'complexContent') take(particles);
      else if (tag === 'restriction') {
        if (simple && !a.base) need(['simpleType']);
        if (!simple) take(['simpleType']);
        many([...facets]);
      }
      if (!simple) attributes();
      break;
    }
    case 'list':
      if (!a.itemType) need(['simpleType']);
      break;
    case 'union':
      if (!a.memberTypes?.trim() && !kids.length) error('missing union member');
      many(['simpleType']);
      break;
    case 'group':
    case 'attributeGroup':
      if (global) {
        if (has(a, 'ref')) error('global group cannot be a reference');
        if (tag === 'group') need(['sequence', 'choice', 'all']);
        else attributes();
      } else if (!a.ref || has(a, 'name')) error('expected group reference');
      break;
    case 'all':
      many(['element']);
      break;
    case 'choice':
    case 'sequence':
      many(['element', 'group', 'choice', 'sequence', 'any']);
      break;
    case 'any':
    case 'anyAttribute': {
      if (has(a, 'processContents') && !['lax', 'skip', 'strict'].includes(a.processContents.trim())) {
        error('invalid processContents');
      }
      const ns = a.namespace?.trim().split(/\s+/) ?? [];
      if (ns.some(n => n.startsWith('##') && !['##local', '##targetNamespace'].includes(n) &&
          (ns.length !== 1 || !['##any', '##other'].includes(n)))) error('invalid namespace wildcard');
      break;
    }
    case 'key':
    case 'unique':
    case 'keyref':
      if (!a.name || (tag === 'keyref' && !a.refer)) error('missing identity constraint name or refer');
      need(['selector']);
      need(['field']);
      many(['field']);
      break;
    case 'selector':
    case 'field':
      if (!a.xpath?.trim()) error('missing XPath');
      break;
    case 'notation':
      if (!has(a, 'public') && !has(a, 'system')) error('expected a public or system identifier');
      break;
  }
  if (i < kids.length) error('unexpected ' + kids[i].tag);
}

const integers = new Map([
  ['integer', []], ['nonPositiveInteger', [null, '0']], ['negativeInteger', [null, '-1']],
  ['long', ['-9223372036854775808', '9223372036854775807']], ['int', ['-2147483648', '2147483647']],
  ['short', ['-32768', '32767']], ['byte', ['-128', '127']], ['nonNegativeInteger', ['0']],
  ['unsignedLong', ['0', '18446744073709551615']], ['unsignedInt', ['0', '4294967295']],
  ['unsignedShort', ['0', '65535']], ['unsignedByte', ['0', '255']], ['positiveInteger', ['1']],
]);
const ordered = new Set(['decimal', 'float', 'double', 'duration', 'dateTime', 'date', 'time', 'gYearMonth',
  'gYear', 'gMonthDay', 'gDay', 'gMonth']);
const strings = new Set(['string', 'normalizedString', 'token', 'language', 'NMTOKEN', 'Name', 'NCName',
  'ID', 'IDREF', 'ENTITY']);
const lists = new Set(['list', 'NMTOKENS', 'IDREFS', 'ENTITIES']);

function builtin(kind) {
  const result = { kind, fixed: new Set() };
  if (kind && kind !== 'union') {
    result.whiteSpace = kind === 'string' ? 'preserve' : kind === 'normalizedString' ? 'replace' : 'collapse';
  }
  if (integers.has(kind)) {
    const [min, max] = integers.get(kind);
    if (min) result.lower = { value: min, open: false };
    if (max) result.upper = { value: max, open: false };
    result.fractionDigits = '0';
  }
  if (lists.has(kind) && kind !== 'list') result.minLength = '1';
  return result;
}

function allows(kind, tag) {
  if (!kind || kind === 'anySimpleType' || tag === 'pattern') return true;
  if (tag === 'enumeration') return kind !== 'boolean';
  if (tag === 'whiteSpace') return kind !== 'union';
  if (tag.endsWith('Digits')) return kind === 'decimal' || integers.has(kind);
  if (tag.endsWith('clusive')) return ordered.has(kind) || integers.has(kind);
  return kind !== 'boolean' && kind !== 'union' && !ordered.has(kind) && !integers.has(kind);
}

function outside(value, type) {
  if (type.lower && order(value, type.lower.value) < (type.lower.open ? 1 : 0)) return true;
  if (type.upper && order(value, type.upper.value) > (type.upper.open ? -1 : 0)) return true;
  return false;
}

// The value must belong to the base value space. In particular, enumeration
// values are interpreted against the base, not the other facets in this step.
function lexical(raw, type) {
  const { kind } = type;
  const value = raw.trim();
  if (type.enumeration && !type.enumeration.has(canonical(raw, type))) return false;
  if (kind === 'boolean') return bool.includes(value);
  if (['date', 'time', 'dateTime'].includes(kind)) {
    const parts = value.replace(/(?:Z|[+-](?:(?:0[0-9]|1[0-3]):[0-5]\d|14:00))$/, '').split('T');
    if (parts.length !== (kind === 'dateTime' ? 2 : 1)) return false;
    if (kind !== 'time') {
      const date = /^(-?)(\d{4}|[1-9]\d{4,})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(parts[0]);
      if (!date || date[2] === '0000') return false;
      const year = Number(date[2].slice(-4));
      const leap = date[1] || (!(year % 4) && (year % 100 || !(year % 400)));
      if (+date[4] > [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][+date[3]]) return false;
    }
    return kind === 'date' || /^(?:(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?|24:00:00(?:\.0+)?)$/.test(parts.at(-1));
  }
  if (integers.has(kind) || kind === 'decimal') {
    const d = decimal(value);
    if (!d || (integers.has(kind) && !integer(value)) || outside(value, type)) return false;
    const digits = (d.whole + d.fraction).replace(/^0+/, '').length || 1;
    return (!type.totalDigits || order(String(digits), type.totalDigits) <= 0) &&
      (!type.fractionDigits || order(String(d.fraction.length), type.fractionDigits) <= 0);
  }
  if (kind === 'float' || kind === 'double') {
    return /^(?:NaN|-?INF|[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?)$/.test(value);
  }
  if (kind === 'hexBinary') return /^(?:[0-9A-Fa-f]{2})*$/.test(value);
  if (kind === 'base64Binary') return /^(?:[a-zA-Z0-9+/]{4})*(?:[a-zA-Z0-9+/]{2}==|[a-zA-Z0-9+/]{3}=)?$/.test(value.replace(/[ \n\r\t]/g, ''));
  if (['ID', 'IDREF', 'ENTITY', 'NCName'].includes(kind) && !ncName.test(value)) return false;
  if (kind === 'language' && !/^[a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(value)) return false;
  if (strings.has(kind) || lists.has(kind)) {
    const normalized = type.whiteSpace === 'collapse' ? raw.replace(/[ \n\r\t]+/g, ' ').replace(/^ | $/g, '') : raw;
    const length = String(lists.has(kind) ? (normalized ? normalized.split(' ').length : 0) : [...normalized].length);
    if (type.length && order(length, type.length) !== 0) return false;
    if (type.minLength && order(length, type.minLength) < 0) return false;
    if (type.maxLength && order(length, type.maxLength) > 0) return false;
  }
  return true;
}

// Compare enumerations only when the value-space representation is known.
// QName, binary and temporal equality are left to a full schema processor.
function canonical(value, type) {
  if (integers.has(type.kind) || type.kind === 'decimal') {
    const parsed = decimal(value.trim());
    return parsed && JSON.stringify(parsed);
  }
  if (strings.has(type.kind)) {
    if (type.whiteSpace === 'collapse') return value.replace(/[ \n\r\t]+/g, ' ').replace(/^ | $/g, '');
    if (type.whiteSpace === 'replace') return value.replace(/[\n\r\t]/g, ' ');
    return value;
  }
}

function restrict(base, restriction, fail) {
  const type = { ...base, fixed: new Set(base.fixed) };
  const seen = new Set();
  const error = message => fail('xsd-facet', message);
  for (const facet of children(restriction)) {
    const { tag, attrs } = facet;
    if (!facets.has(tag)) continue;
    const repeated = tag === 'pattern' || tag === 'enumeration';
    if (!repeated && seen.has(tag)) error('Repeated ' + tag + ' facet');
    seen.add(tag);
    if (!allows(base.kind, tag)) error(tag + ' is not applicable to ' + base.kind);
    if (!has(attrs, 'value')) { error('Missing value on ' + tag); continue; }
    if (has(attrs, 'fixed') && (repeated || !bool.includes(attrs.fixed.trim()))) error('Invalid fixed on ' + tag);
    if (tag === 'enumeration' && !lexical(attrs.value, base)) error('Enumeration outside the base value space');
    if (repeated) continue;
    const value = attrs.value.trim();
    if (['true', '1'].includes(attrs.fixed?.trim())) type.fixed.add(tag);
    if (tag === 'whiteSpace') {
      if (!space.includes(value) || space.indexOf(value) < space.indexOf(base.whiteSpace) ||
          (base.fixed.has(tag) && base.whiteSpace !== value)) error('Invalid whiteSpace restriction');
      type.whiteSpace = value;
    } else if (tag.endsWith('clusive')) {
      if (base.kind !== 'decimal' && !integers.has(base.kind)) {
        if (!lexical(value, base)) error('Invalid bound for ' + base.kind);
        continue;
      }
      if (!decimal(value) || (integers.has(base.kind) && !integer(value))) {
        error('Invalid numeric bound for ' + base.kind);
        continue;
      }
      const lower = tag.startsWith('min');
      const key = lower ? 'lower' : 'upper';
      const open = tag.endsWith('Exclusive');
      const previous = base[key];
      if (previous) {
        const cmp = order(value, previous.value) * (lower ? 1 : -1);
        if (cmp < 0 || (!cmp && previous.open && !open) ||
            (base.fixed.has(tag) && cmp !== 0)) error('Invalid derived ' + tag);
      }
      type[key] = { value, open };
    } else {
      if (!nonNegative(value) || (tag === 'totalDigits' && !order(value, '0'))) {
        error('Invalid integer on ' + tag);
        continue;
      }
      if (base[tag]) {
        const cmp = order(value, base[tag]);
        if (cmp && (base.fixed.has(tag) || tag === 'length' ||
            (tag === 'minLength' ? cmp < 0 : cmp > 0))) error('Invalid derived ' + tag);
      }
      type[tag] = value;
    }
  }
  for (const side of ['min', 'max']) {
    if (seen.has(side + 'Inclusive') && seen.has(side + 'Exclusive')) error('Conflicting ' + side + ' bounds');
  }
  if (seen.has('enumeration')) {
    const values = children(restriction).filter(c => c.tag === 'enumeration')
      .map(c => canonical(c.attrs.value ?? '', base));
    if (!values.includes(undefined)) type.enumeration = new Set(values);
  }
  if (type.lower && type.upper) {
    const cmp = order(type.lower.value, type.upper.value);
    // Part 2 §4.3.10 permits equal minExclusive/maxExclusive; unlike a
    // mixed pair of bounds they describe an empty (but legal) value space.
    if (cmp > 0 || (cmp === 0 && type.lower.open !== type.upper.open)) error('Conflicting range bounds');
  }
  if (type.fractionDigits && type.totalDigits && order(type.fractionDigits, type.totalDigits) > 0) {
    error('fractionDigits exceeds totalDigits');
  }
  if (type.minLength && type.maxLength && order(type.minLength, type.maxLength) > 0) error('Inverted length bounds');
  for (const size of ['minLength', 'maxLength']) {
    if (!type.length || !type[size]) continue;
    if ((seen.has('length') && seen.has(size) && !base.length && !base[size]) ||
        order(type.length, type[size]) * (size === 'minLength' ? 1 : -1) < 0) error('Inconsistent length and ' + size);
  }
  return type;
}

function declaration(doc, node, token, space = 'type') {
  if (!token) return;
  const parts = token.trim().split(':');
  const prefix = parts.length === 2 ? parts[0] : '';
  const name = parts.at(-1);
  if (parts.length > 2 || (prefix && !node.scope.has(prefix))) return;
  const uri = node.scope.get(prefix) ?? (doc.chameleon ? doc.namespace : '');
  if (space === 'type' && uri === XSD) return name;
  const matches = [];
  for (const peer of doc.visible) {
    if (peer.namespace !== uri || peer.type !== XSD) continue;
    for (const item of peer.symbols.get(name) ?? []) {
      if (space === 'type' ? ['simpleType', 'complexType'].includes(item.tag) : item.tag === space) matches.push(item);
    }
  }
  if (matches.length === 1) return matches[0];
}

// Evaluate shared restriction chains once, iteratively. Unresolved and
// cyclic bases are diagnosed by the linker; never infer an arbitrary type.
export function checkSchemaConstraints(docs, issue) {
  const types = new Map(), checked = new Map(), values = [], listItems = [];
  const edges = new Map();
  for (const doc of docs) {
    const ids = new Set();
    function walk(node, parent, owner) {
      if (node.uri !== XSD || node.tag === 'annotation') return;
      const { attrs, tag } = node;
      owner = attrs.name || owner;
      const fail = (code, message) => issue(code, message, doc.location, doc.namespace, owner);
      if (attrs.id) {
        const id = attrs.id.trim();
        if (ids.has(id)) fail('xsd-content', 'Duplicate schema ID');
        ids.add(id);
      }
      content(node, parent, fail);
      occurrences(node, parent, fail);
      uniqueNames(doc, node, fail);
      if (parent?.tag === 'schema') indexEdges(doc, node, edges, fail);
      if (tag === 'group' && attrs.ref) {
        const target = declaration(doc, node, attrs.ref, 'group');
        if (target && children(target)[0]?.tag === 'all') {
          if (['choice', 'sequence'].includes(parent.tag)) fail('xsd-content', 'An all group cannot be nested');
          const max = (attrs.maxOccurs ?? '1').trim();
          if (max === 'unbounded' || (nonNegative(max) && order(max, '1') > 0)) {
            fail('xsd-occurs', 'An all group cannot be repeated');
          }
        }
      }
      if (tag === 'list') {
        const item = children(node)[0] ?? declaration(doc, node, attrs.itemType);
        listItems.push({ item, fail });
      }
      if (tag === 'simpleType' || tag === 'complexType') {
        let body = children(node)[0];
        if (body?.tag === 'simpleContent') body = children(body)[0];
        if (body?.tag === 'restriction' || body?.tag === 'extension') {
          const base = children(body).find(c => c.tag === 'simpleType') ?? declaration(doc, body, body.attrs.base);
          types.set(node, { base, body, fail });
        } else if (body?.tag === 'union' || body?.tag === 'list') {
          checked.set(node, builtin(body.tag));
        }
      }
      if (['element', 'attribute'].includes(tag) && own(attrs, ['default', 'fixed'])) {
        const type = children(node).find(c => c.tag === 'simpleType') ?? declaration(doc, node, attrs.type);
        values.push({ type, value: attrs.default ?? attrs.fixed, fail });
      }
      for (const child of node.children) walk(child, node, owner);
    }
    walk(doc.tree);
  }
  checkCycles(edges);
  const info = item => typeof item === 'string' ? builtin(item) : checked.get(item) ?? builtin();
  for (const node of types.keys()) {
    const path = new Set();
    let current = node;
    while (types.has(current) && !checked.has(current) && !path.has(current)) {
      path.add(current);
      current = types.get(current).base;
    }
    for (const declaration of [...path].reverse()) {
      const { base, body, fail } = types.get(declaration);
      checked.set(declaration, body.tag === 'restriction' ? restrict(info(base), body, fail) : info(base));
    }
  }
  for (const { item, fail } of listItems) {
    if (lists.has(info(item).kind)) fail('xsd-type', 'A list cannot have a list item type');
  }
  for (const { type, value, fail } of values) {
    if (!lexical(value, info(type))) fail('xsd-value', 'Value constraint is outside the declared type');
  }
}

// Expanded names matter: local declarations with different qualification
// are distinct even when their local names are identical.
function uniqueNames(doc, node, fail) {
  const tag = ['choice', 'all'].includes(node.tag) ? 'element' : 'attribute';
  const names = new Set();
  for (const child of children(node)) {
    if (child.tag !== tag || node.tag === 'schema' || node.tag === 'redefine') continue;
    const a = child.attrs;
    if (a.use === 'prohibited' || (nonNegative(a.maxOccurs) && !order(a.maxOccurs, '0'))) continue;
    const form = a.form ?? doc.tree.attrs[tag + 'FormDefault'];
    const target = a.ref && declaration(doc, child, a.ref, tag);
    if (a.ref && !target) continue;
    const name = target ? target.attrs.name : a.name;
    if (!name) continue;
    const namespace = target ? target.doc.namespace : form === 'qualified' ? doc.namespace : '';
    const key = JSON.stringify([namespace, name]);
    if (names.has(key)) fail('xsd-content', 'Duplicate ' + tag + ' in ' + node.tag + ': ' + name);
    names.add(key);
  }
}

// Model-group references, attribute-group references, and substitution
// affiliations are acyclic. Traversal stops at element declarations: a
// recursive complex type containing an element of its own type is legal.
function indexEdges(doc, node, edges, fail) {
  const links = new Set();
  if (node.tag === 'element' && node.attrs.substitutionGroup) {
    const head = declaration(doc, node, node.attrs.substitutionGroup, 'element');
    if (head) links.add(head);
  } else if (node.tag === 'group' || node.tag === 'attributeGroup') {
    const walk = current => {
      for (const child of children(current)) {
        if (child.tag === node.tag && child.attrs.ref) {
          const next = declaration(doc, child, child.attrs.ref, node.tag);
          if (next) links.add(next);
        } else if (['sequence', 'choice'].includes(child.tag)) walk(child);
      }
    };
    walk(node);
  }
  if (links.size) edges.set(node, { links, fail });
}

function checkCycles(edges) {
  const visited = new Set(), active = new Set();
  for (const start of edges.keys()) {
    const stack = [start];
    while (stack.length) {
      const node = stack.at(-1);
      if (visited.has(node)) {
        active.delete(node);
        stack.pop();
        continue;
      }
      visited.add(node);
      active.add(node);
      const entry = edges.get(node);
      if (!entry) continue;
      for (const target of entry.links) {
        if (active.has(target)) entry.fail('xsd-cycle', 'Circular ' + node.tag + ' dependency');
        else if (!visited.has(target)) stack.push(target);
      }
    }
  }
}
