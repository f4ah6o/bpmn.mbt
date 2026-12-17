import { checkPolicies } from './imports.policy.mjs';
import { checkWsdlProtocol, prepareWsdl11 } from './imports.wsdl.mjs';

// Offline declaration linking only. No schema or extension code is executed.
export const XSD = 'http://www.w3.org/2001/XMLSchema';
export const WSDL11 = 'http://schemas.xmlsoap.org/wsdl/';
export const WSDL = 'http://www.w3.org/TR/wsdl20/';
export const builtins = new Set((
  'anyType anySimpleType string boolean decimal float double duration dateTime time date gYearMonth gYear gMonthDay ' +
  'gDay gMonth hexBinary base64Binary anyURI QName NOTATION normalizedString token language NMTOKEN NMTOKENS Name ' +
  'NCName ID IDREF IDREFS ENTITY ENTITIES integer nonPositiveInteger negativeInteger long int short byte ' +
  'nonNegativeInteger unsignedLong unsignedInt unsignedShort unsignedByte positiveInteger'
).split(' '));

const children = (node, tag) => node.children.filter(c => c.uri === node.uri && (!tag || c.tag === tag));
const words = value => value?.trim().split(/\s+/).filter(Boolean) ?? [];

function scope(node, inherited) {
  const declarations = Object.entries(node.xmlns);
  node.scope = declarations.length ? new Map([...inherited, ...declarations]) : inherited;
  for (const child of node.children) scope(child, node.scope);
}

// Chameleon inclusion assigns a namespace to otherwise namespace-less
// declarations and their unqualified internal references, per XSD §4.2.1.
export function indexExternal(tree, type, adopted = '') {
  if (!tree.scope) scope(tree, new Map());
  const namespace = tree.attrs.targetNamespace ?? adopted;
  const imports = [], ids = [], declarations = [];
  for (const node of children(tree)) {
    const { tag, attrs } = node;
    // Apply each ancestor once. An embedded schema applies its own base
    // when indexing its directives, after the WSDL and types bases.
    const bases = [tree, node].flatMap(item => item.allAttrs
      .filter(([key]) => key === 'xml:base').map(([, value]) => value));
    if (tag === 'include' || tag === 'import' || (type === XSD && tag === 'redefine')) {
      const include = tag !== 'import';
      imports.push({ bases, type, include, redefine: tag === 'redefine', namespace: include ? namespace : attrs.namespace ?? '',
        location: (type === XSD ? attrs.schemaLocation : attrs.location) ?? '' });
    } else if ((type === WSDL || type === WSDL11) && tag === 'types') {
      for (const schema of node.children.filter(c => c.uri === XSD && c.tag === 'schema')) {
        imports.push({ bases, type: XSD, namespace: schema.attrs.targetNamespace ?? '', inline: schema });
      }
    } else if (attrs.name) {
      declarations.push(node);
      if (type === XSD && ['complexType', 'simpleType', 'element'].includes(tag)) {
        ids.push([attrs.name, 'xsd:structure']);
      } else if (type === WSDL || type === WSDL11) {
        const iface = tag === (type === WSDL11 ? 'portType' : 'interface');
        ids.push([attrs.name, 'wsdl:' + (iface ? 'interface' : tag)]);
        const nested = iface ? 'operation' : tag === 'service' ? (type === WSDL11 ? 'port' : 'endpoint') : null;
        if (nested) for (const item of children(node, nested)) {
          if (item.attrs.name) ids.push([item.attrs.name, iface ? 'wsdl:operation' : 'wsdl:endpoint']);
        }
      }
    }
  }
  return { namespace, type, tree, declarations, imports, ids, types: {}, references: [],
    chameleon: !tree.attrs.targetNamespace && !!adopted };
}

function nameOf(doc, node, value) {
  const parts = value.trim().split(':');
  if (parts.length > 2 || parts.some(p => !p || /\s/.test(p))) return {};
  const [prefix, name] = parts.length === 2 ? parts : ['', parts[0]];
  const uri = node.scope.get(prefix) ?? (prefix ? undefined : doc.chameleon ? doc.namespace : '');
  return { uri, name };
}

// A visited set permits mutually recursive element types while detecting
// cycles on the narrower derivation and interface-inheritance graphs.
function closure(start, edges) {
  const seen = new Set(start);
  for (const item of seen) for (const next of edges(item)) seen.add(next);
  return seen;
}

function space(node) {
  return ['complexType', 'simpleType'].includes(node.tag) ? 'type' : node.tag;
}

function checkSchema(doc, resolve, issue) {
  function walk(node, top, parent) {
    const { tag, attrs } = node;
    if (tag === 'annotation') return;
    const lookup = (token, kind, simple = false, base = false) => {
      const target = resolve(doc, node, token, XSD, kind, 'xsd');
      if (!target) return;
      if (simple && target.tag !== 'simpleType') {
        issue('xsd-type', 'Expected a simple type for ' + token, doc.location, doc.namespace, top.attrs.name);
      }
      if (base && top.tag === 'complexType' && parent?.tag === 'complexContent' && target.tag !== 'complexType') {
        issue('xsd-type', 'A complex content base must be complex', doc.location, doc.namespace, top.attrs.name);
      }
      if (base && space(top) === 'type') top.bases.add(target);
    };
    if (attrs.type && ['element', 'attribute'].includes(tag)) lookup(attrs.type, 'type', tag === 'attribute');
    if (attrs.ref && ['attribute', 'element', 'attributeGroup', 'group'].includes(tag)) lookup(attrs.ref, tag);
    if (attrs.substitutionGroup) lookup(attrs.substitutionGroup, 'element');
    if (attrs.base && ['extension', 'restriction'].includes(tag)) {
      lookup(attrs.base, 'type', parent?.tag === 'simpleType', parent === top || top.children.includes(parent));
    }
    if (attrs.itemType) lookup(attrs.itemType, 'type', true, parent === top);
    for (const member of words(attrs.memberTypes)) lookup(member, 'type', true, parent === top);
    for (const child of children(node)) walk(child, top, node);
  }
  for (const top of doc.declarations) walk(top, top);
}

function checkWsdl(doc, resolve, issue) {
  const lookup = (node, token, kind) => resolve(doc, node, token, WSDL, kind, 'wsdl');
  const fail = (code, message, node) => issue(code, message, doc.location, doc.namespace, node.attrs.name);
  for (const port of children(doc.tree, 'interface')) {
    const ops = new Set();
    for (const op of children(port, 'operation')) {
      if (ops.has(op.attrs.name)) fail('wsdl-duplicate', 'Duplicate operation in interface', op);
      ops.add(op.attrs.name);
      for (const entry of children(op)) {
        if (['input', 'output'].includes(entry.tag) && entry.attrs.element &&
            !['#none', '#any'].includes(entry.attrs.element)) {
          resolve(doc, entry, entry.attrs.element, XSD, 'element', 'wsdl');
        }
        if (['infault', 'outfault'].includes(entry.tag)) checkMember(entry, port, 'fault');
      }
    }
    for (const fault of children(port, 'fault')) {
      if (fault.attrs.element) resolve(doc, fault, fault.attrs.element, XSD, 'element', 'wsdl');
    }
  }
  function checkMember(node, port, kind) {
    if (!node.attrs.ref) return fail('wsdl-reference', 'Missing ' + kind + ' reference', node);
    const { uri, name } = nameOf(doc, node, node.attrs.ref);
    const member = p => p.doc?.namespace === uri && children(p, kind).find(c => c.attrs.name === name);
    if (port) {
      for (const parent of closure([port], p => p.bases ?? [])) {
        const declaration = member(parent);
        if (declaration) return declaration;
      }
    }
    const known = [...doc.visible].some(d => d.type === WSDL && children(d.tree, 'interface').some(member));
    fail(known ? 'wsdl-interface' : 'wsdl-reference', 'Unresolved ' + kind + ' on the bound interface', node);
  }
  for (const binding of children(doc.tree, 'binding')) {
    const bound = new Set();
    for (const ref of children(binding)) {
      if (!['operation', 'fault'].includes(ref.tag)) continue;
      const declaration = checkMember(ref, binding.port, ref.tag);
      if (!declaration) continue;
      ref.declaration = declaration;
      if (bound.has(declaration)) fail('wsdl-duplicate', 'Duplicate binding member', binding);
      bound.add(declaration);
      if (ref.tag !== 'operation') continue;
      const messages = new Set();
      for (const message of children(ref)) {
        if (['infault', 'outfault'].includes(message.tag)) {
          checkMember(message, binding.port, 'fault');
          continue;
        }
        if (!['input', 'output'].includes(message.tag)) continue;
        const label = message.attrs.messageLabel;
        const matches = children(declaration, message.tag).filter(item => {
          const fallback = item.tag === 'input' ? 'In' : 'Out';
          return !label || label === (item.attrs.messageLabel ?? fallback);
        });
        if (matches.length !== 1) fail('wsdl-reference', 'Unknown or ambiguous message label', ref);
        else if (messages.has(matches[0])) fail('wsdl-duplicate', 'Message is bound twice', ref);
        else messages.add(matches[0]);
      }
    }
  }
  for (const service of children(doc.tree, 'service')) {
    const port = lookup(service, service.attrs.interface ?? '', 'interface');
    for (const endpoint of children(service, 'endpoint')) {
      const binding = lookup(endpoint, endpoint.attrs.binding ?? '', 'binding');
      if (port && binding?.port && binding.port !== port) {
        fail('wsdl-interface', 'Endpoint binding does not implement the service interface', endpoint);
      }
    }
  }
}

export function checkExternal(docs, issue, readPolicy) {
  const external = docs.filter(d => d.type === XSD || d.type === WSDL || d.type === WSDL11);
  for (const doc of external) {
    doc.peers = new Set();
    doc.symbols = new Map();
    for (const item of doc.declarations) {
      if (!doc.symbols.has(item.attrs.name)) doc.symbols.set(item.attrs.name, []);
      doc.symbols.get(item.attrs.name).push(item);
      item.doc = doc;
      item.bases = new Set();
    }
  }
  for (const doc of external) {
    for (const peer of doc.includes) {
      doc.peers.add(peer);
      peer.peers.add(doc);
    }
  }
  for (const doc of external) {
    doc.visible = closure([doc, ...[...doc.dependencies.values()].flatMap(s => [...s])], d => d.peers ?? []);
    // Imported schemas within an inline schema also supply message elements.
    if (doc.type !== XSD) for (const schema of doc.inline) {
      for (const dep of schema.dependencies.values()) for (const item of dep) {
        for (const peer of closure([item], d => d.peers ?? [])) doc.visible.add(peer);
      }
    }
    const names = new Set();
    for (const node of doc.declarations) {
      const key = space(node) + ':' + node.attrs.name;
      if (names.has(key)) issue(doc.type === XSD ? 'xsd-duplicate' : 'wsdl-duplicate',
        'Duplicate declaration ' + key, doc.location, doc.namespace, node.attrs.name);
      names.add(key);
    }
  }

  function resolve(doc, node, token, type, kind, language) {
    const { uri, name } = nameOf(doc, node, token);
    if (uri === XSD && type === XSD && kind === 'type' && builtins.has(name)) {
      return { tag: name === 'anyType' ? 'complexType' : 'simpleType', bases: [] };
    }
    const found = [...doc.visible].filter(d => d.type === type && d.namespace === uri)
      .flatMap(d => d.symbols.get(name) ?? []);
    const matches = found.filter(n => space(n) === kind);
    if (matches.length === 1) return matches[0];
    issue(language + (found.length && language === 'xsd' ? '-type' : '-reference'),
      'Expected one ' + kind + ' declaration for ' + token, doc.location, uri ?? '', node.attrs.name);
  }

  // Link all interface parents and bindings before resolving inherited
  // operations or endpoints in other (possibly cyclic) documents.
  for (const doc of external) {
    if (doc.type === XSD) {
      if (doc.tree.children.some(child => child.uri === XSD && child.tag === 'import' &&
          (child.attrs.namespace ?? '') === doc.namespace)) {
        issue('xsd-namespace', 'An XML Schema import must name a different namespace', doc.location, doc.namespace);
      }
      checkSchema(doc, resolve, issue);
    }
    else if (doc.type === WSDL11) prepareWsdl11(doc, resolve, issue);
    else for (const node of doc.declarations) {
      if (node.tag === 'interface') for (const parent of words(node.attrs.extends)) {
        const target = resolve(doc, node, parent, WSDL, 'interface', 'wsdl');
        if (target) node.bases.add(target);
      }
      if (node.tag === 'binding' && node.attrs.interface) {
        node.port = resolve(doc, node, node.attrs.interface, WSDL, 'interface', 'wsdl');
      }
    }
  }
  checkPolicies(external.filter(doc => doc.type !== XSD), issue, readPolicy);
  const completed = new Set(), active = new Set();
  for (const doc of external) {
    if (doc.type === WSDL) checkWsdl(doc, resolve, issue);
    if (doc.type !== XSD) checkWsdlProtocol(doc, resolve, issue);
    for (const node of doc.declarations) {
      if (completed.has(node)) continue;
      const stack = [{ node, done: false }];
      while (stack.length) {
        const { node: item, done } = stack.pop();
        if (completed.has(item)) continue;
        if (done) {
          completed.add(item);
          active.delete(item);
        } else if (active.has(item)) {
          issue(item.doc.type === XSD ? 'xsd-cycle' : 'wsdl-cycle', 'Circular derivation or extension',
            item.doc.location, item.doc.namespace, item.attrs.name);
        } else {
          active.add(item);
          stack.push({ node: item, done: true });
          for (const base of item.bases) stack.push({ node: base, done: false });
        }
      }
    }
  }
}

// A WSDL operation name alone need not be unique across interfaces.
export function checkImplementations(doc, issue) {
  const interfaces = new Map();
  for (const ref of doc.references) {
    if (ref.expected === 'wsdl:interface' && [WSDL, WSDL11].includes(ref.target?.type)) {
      const port = ref.target.declarations.find(n => ['portType', 'interface'].includes(n.tag) && n.attrs.name === ref.name);
      if (port) interfaces.set(ref.ownerIndex, port);
    }
  }
  for (const ref of doc.references) {
    if (ref.expected !== 'wsdl:operation' || ![WSDL, WSDL11].includes(ref.target?.type)) continue;
    const port = interfaces.get(ref.parentIndex);
    if (port && ![...closure([port], p => p.bases)].some(p =>
      p.doc.namespace === ref.uri && children(p, 'operation').some(op => op.attrs.name === ref.name))) {
      issue('wsdl-interface', 'Operation does not belong to the implemented interface',
        doc.location, ref.uri, ref.owner);
    }
  }
}
