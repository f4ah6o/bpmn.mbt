// An explicit browser-side edit session. External editors see opaque markers,
// never the contents of the protected extension elements.
const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const RESERVED = 'urn:f12o:bpmn:exchange:1';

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
  for (const node of doc.getElementsByTagNameNS(MODEL, '*')) {
    const id = node.getAttribute('id');
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const id of owners) {
    if (counts.get(id) !== 1) throw new Error('Missing or ambiguous extension owner: ' + id);
  }
}

/**
 * Protect foreign extension subtrees while an external editor changes a
 * process. Keep this session in memory and restore its result before saving.
 */
export function prepareModelerExchange(xml) {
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
  uniqueOwners(doc, owners);
  return Object.freeze({
    xml: records.size ? serializer.serializeToString(doc) : xml,
    protectedCount: records.size,
    restore(editedXml) {
      const edited = parse(editedXml);
      uniqueOwners(edited, owners);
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
      if (!records.size) return editedXml;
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
      parse(result);
      return result;
    },
  });
}
