// An explicit browser-side edit session. External editors see opaque markers,
// never the contents of the protected extension elements.
const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const RESERVED = 'urn:f12o:bpmn:exchange:1';

const BPMNDI = 'http://www.omg.org/spec/BPMN/20100524/DI';
const STANDARD = new Set([MODEL, BPMNDI,
  'http://www.omg.org/spec/DD/20100524/DI', 'http://www.omg.org/spec/DD/20100524/DC']);
const INFRASTRUCTURE = new Set([XMLNS, 'http://www.w3.org/XML/1998/namespace',
  'http://www.w3.org/2001/XMLSchema-instance', RESERVED]);

// Anonymous labels and other DI nodes can be identified by their position
// under an ID-bearing parent. Never assign IDs to arbitrary XML types.
function attributeOwner(node) {
  const path = [];
  for (let parent = node; parent; parent = parent.parentElement) {
    const id = parent.getAttribute('id');
    let ordinal = 0;
    if (!id) {
      for (let sibling = parent.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.localName === parent.localName && sibling.namespaceURI === parent.namespaceURI) ordinal++;
      }
    }
    path.push([parent.namespaceURI, parent.localName, id, ordinal]);
    if (id) break;
  }
  return JSON.stringify(path);
}

function referencedPrefixes(node, value) {
  const prefixes = new Map();
  for (const [, prefix] of value.matchAll(/(?:^|[^\p{L}\p{N}_.-])([\p{L}_][\p{L}\p{N}_.-]*):(?=[\p{L}_])/gu)) {
    const uri = node.lookupNamespaceURI(prefix);
    if (uri) prefixes.set(prefix, uri);
  }
  return prefixes;
}

function protectAttributes(doc, records, owners) {
  let count = 0;
  for (const node of doc.getElementsByTagName('*')) {
    if (!STANDARD.has(node.namespaceURI)) continue;
    const attributes = Array.from(node.attributes).filter(a =>
      a.namespaceURI && !STANDARD.has(a.namespaceURI) && !INFRASTRUCTURE.has(a.namespaceURI));
    if (!attributes.length) continue;
    const id = node.closest('[id]')?.getAttribute('id');
    if (id) owners.add(id);
    const bindings = new Map();
    const key = randomKey();
    for (const a of attributes) {
      bindings.set(a.prefix, a.namespaceURI);
      for (const [prefix, uri] of referencedPrefixes(node, a.value)) bindings.set(prefix, uri);
      node.removeAttributeNode(a);
    }
    records.set(key, { owner: attributeOwner(node), attributes, bindings });
    let prefix = 'f12oExchange';
    while (node.lookupNamespaceURI(prefix) && node.lookupNamespaceURI(prefix) !== RESERVED) prefix += '_';
    node.setAttributeNS(RESERVED, prefix + ':attributes', key);
    count += attributes.length;
  }
  return count;
}

function restoreAttributes(doc, records) {
  const remaining = new Map(records);
  for (const node of doc.getElementsByTagName('*')) {
    for (const slot of Array.from(node.attributes).filter(a => a.namespaceURI === RESERVED)) {
      const record = remaining.get(slot.value);
      if (slot.localName !== 'attributes' || !record || record.owner !== attributeOwner(node)) {
        throw new Error('Unknown, duplicated or moved attribute marker');
      }
      remaining.delete(slot.value);
      node.removeAttributeNode(slot);
      for (const [prefix, uri] of record.bindings) {
        const bound = node.lookupNamespaceURI(prefix);
        if (bound && bound !== uri) throw new Error('Conflicting vendor namespace binding');
        if (!bound) node.setAttributeNS(XMLNS, 'xmlns:' + prefix, uri);
      }
      for (const a of record.attributes) {
        if (node.hasAttributeNS(a.namespaceURI, a.localName)) throw new Error('Conflicting vendor attribute');
        node.setAttributeNS(a.namespaceURI, a.name, a.value);
      }
    }
  }
  if (remaining.size) throw new Error('An attribute marker was lost');
}

// A conservative XML comparison for a known set of name changes. This is
// intentionally stricter than testing semantic validity of the returned BPMN.
function projection(node) {
  const attrs = Array.from(node.attributes)
    .filter(a => a.namespaceURI !== XMLNS)
    .map(a => JSON.stringify([a.namespaceURI, a.localName, a.value, [...referencedPrefixes(node, a.value)]]))
    .sort();
  const children = [];
  let text = '';
  function flush() {
    if (text && (text.trim() || !node.childElementCount || node.closest('[xml\\:space="preserve"]'))) {
      children.push(['text', text, [...referencedPrefixes(node, text)]]);
    }
    text = '';
  }
  for (const child of node.childNodes) {
    if (child.nodeType === 3 || child.nodeType === 4) {
      text += child.data;
      continue;
    }
    flush();
    // bpmn-js creates an empty BPMNLabel on rename. An ID, bounds, text
    // or foreign metadata makes the label significant and must be checked.
    if (child.namespaceURI === BPMNDI && child.localName === 'BPMNLabel' &&
        !child.childNodes.length && !Array.from(child.attributes).some(a => a.namespaceURI !== XMLNS)) continue;
    children.push(child.nodeType === 1 ? projection(child) : [child.nodeName, child.nodeValue]);
  }
  flush();
  return [node.namespaceURI, node.localName, attrs, children];
}

function verifyRenames(xml, result, expectedRenames) {
  if (!expectedRenames || typeof expectedRenames !== 'object' || Array.isArray(expectedRenames)) {
    throw new TypeError('Expected a mapping from BPMN IDs to new names');
  }
  const expected = parse(xml);
  const changes = new Map(Object.entries(expectedRenames));
  uniqueOwners(expected, changes.keys());
  for (const node of expected.getElementsByTagNameNS(MODEL, '*')) {
    const id = node.getAttribute('id');
    if (!changes.has(id) || insideExtension(node)) continue;
    const name = changes.get(id);
    if (typeof name !== 'string') throw new TypeError('Expected a BPMN name');
    node.setAttribute('name', name);
    changes.delete(id);
  }
  if (changes.size) throw new Error('Expected a BPMN ID for each rename');
  if (JSON.stringify(projection(expected.documentElement)) !== JSON.stringify(projection(result.documentElement))) {
    throw new Error('Unexpected changes outside the requested BPMN renames');
  }
}

function parse(xml) {
  if (typeof xml !== 'string') throw new TypeError('Expected BPMN XML');
  if (/<!DOCTYPE/i.test(xml)) throw new Error('DOCTYPE is not supported');
  if (typeof DOMParser !== 'function' || typeof XMLSerializer !== 'function') {
    throw new Error('Exchange sessions require browser XML DOM APIs');
  }
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (root?.namespaceURI !== MODEL || root.localName !== 'definitions' ||
      doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml', 'parsererror').length ||
      doc.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'parsererror').length) {
    throw new Error('Expected well-formed BPMN definitions');
  }
  return doc;
}

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    value => value.toString(16).padStart(2, '0')).join('');
}

function anchor(container) {
  if (container?.namespaceURI !== MODEL || container.localName !== 'extensionElements') {
    throw new Error('Misplaced exchange marker');
  }
  const owner = container.parentElement;
  // An anonymous owner has no stable identity across third-party reordering.
  const id = owner?.getAttribute('id');
  if (owner?.namespaceURI !== MODEL || !id) throw new Error('An extension owner needs a BPMN ID');
  return JSON.stringify([owner.localName, id]);
}

function copyWithBindings(node) {
  // A prefix may occur only in a QName-valued text node. Keep ancestor
  // bindings even if a generic XML writer would consider them unused.
  const copy = node.cloneNode(true);
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    for (const attr of parent.attributes) {
      if (attr.namespaceURI === XMLNS && !copy.hasAttributeNS(XMLNS, attr.localName)) {
        copy.setAttributeNS(XMLNS, attr.name, attr.value);
      }
    }
  }
  if (!copy.hasAttributeNS(XMLNS, 'xmlns')) copy.setAttributeNS(XMLNS, 'xmlns', '');
  return copy;
}

function insideExtension(container) {
  for (let parent = container.parentElement; parent; parent = parent.parentElement) {
    if (parent.namespaceURI !== MODEL || parent.localName === 'extensionElements') return true;
  }
  return false;
}

function uniqueOwners(doc, owners) {
  const counts = new Map();
  for (const node of doc.getElementsByTagName('*')) {
    if (!STANDARD.has(node.namespaceURI)) continue;
    const id = node.getAttribute('id');
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const id of owners) {
    if (counts.get(id) !== 1) throw new Error('Missing or ambiguous extension owner: ' + id);
  }
}

/**
 * Protect foreign extension subtrees and attributes during external edits.
 * Keep this session in memory and restore its result before saving.
 */
export function prepareModelerExchange(xml, { protectVendorAttributes = true } = {}) {
  const doc = parse(xml);
  const serializer = new XMLSerializer();
  const records = new Map();
  const owners = new Set();
  const temporaryIds = new Set();
  for (const node of doc.getElementsByTagName('*')) {
    if (node.namespaceURI === RESERVED || Array.from(node.attributes).some(
      a => a.namespaceURI === RESERVED || (a.namespaceURI === XMLNS && a.value === RESERVED))) {
      throw new Error('Reserved exchange namespace');
    }
  }
  for (const container of Array.from(doc.getElementsByTagNameNS(MODEL, 'extensionElements'))) {
    if (insideExtension(container)) continue;
    let index = 0;
    for (const node of Array.from(container.children)) {
      if (!node.namespaceURI || node.namespaceURI === MODEL) continue;
      const parent = container.parentElement;
      if (!parent.hasAttribute('id')) {
        const id = 'Exchange_' + randomKey();
        parent.setAttribute('id', id);
        temporaryIds.add(id);
      }
      const owner = anchor(container);
      owners.add(container.parentElement.getAttribute('id'));
      const marker = doc.createElementNS(RESERVED, 'f12oExchange:preserved');
      const key = randomKey();
      records.set(key, { owner, index: index++, copy: copyWithBindings(node) });
      marker.setAttribute('slot', key);
      container.replaceChild(marker, node);
    }
  }
  const attributeRecords = new Map();
  const protectedAttributeCount = protectVendorAttributes ? protectAttributes(doc, attributeRecords, owners) : 0;
  uniqueOwners(doc, owners);
  return Object.freeze({
    xml: records.size || protectedAttributeCount ? serializer.serializeToString(doc) : xml,
    protectedCount: records.size,
    protectedAttributeCount,
    restore(editedXml, { expectedRenames } = {}) {
      const edited = parse(editedXml);
      uniqueOwners(edited, owners);
      restoreAttributes(edited, attributeRecords);
      const indices = new Map();
      const remaining = new Map(records);
      const markers = Array.from(edited.getElementsByTagNameNS(RESERVED, '*'));
      for (const marker of markers) {
        const key = marker.getAttribute('slot');
        const record = remaining.get(key);
        if (marker.localName !== 'preserved' || !record || marker.childNodes.length ||
            Array.from(marker.attributes).some(a => a.namespaceURI !== XMLNS && a.name !== 'slot')) {
          throw new Error('Unknown, duplicated or altered exchange marker');
        }
        const container = marker.parentElement;
        if (anchor(container) !== record.owner || insideExtension(container)) {
          throw new Error('Changed extension owner');
        }
        if ((indices.get(record.owner) ?? 0) !== record.index) throw new Error('Changed extension order');
        indices.set(record.owner, record.index + 1);
        container.replaceChild(edited.importNode(record.copy, true), marker);
        remaining.delete(key);
      }
      if (remaining.size) throw new Error('An exchange marker was lost');
      if (!records.size && !protectedAttributeCount) {
        if (expectedRenames !== undefined) verifyRenames(xml, edited, expectedRenames);
        return editedXml;
      }
      // Generic serializers sometimes hoist the placeholder declaration.
      for (const node of edited.getElementsByTagName('*')) {
        if (node.namespaceURI === MODEL && temporaryIds.has(node.getAttribute('id'))) node.removeAttribute('id');
        for (const attr of Array.from(node.attributes)) {
          if (attr.namespaceURI === XMLNS && attr.value === RESERVED) node.removeAttributeNode(attr);
        }
      }
      const result = serializer.serializeToString(edited);
      for (const id of temporaryIds) {
        if (result.includes(id)) throw new Error('Reference to a temporary exchange ID');
      }
      const restored = parse(result);
      if (expectedRenames !== undefined) verifyRenames(xml, restored, expectedRenames);
      return result;
    },
  });
}
