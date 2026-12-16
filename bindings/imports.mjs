import { invoke } from './core.mjs';
import { XSD, WSDL, builtins, checkExternal, checkImplementations, indexExternal } from './imports.external.mjs';

const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const LOCAL = 'bpmn://offline/';

// URL is used for resolving relative references only. There is deliberately no
// loader, filesystem access or fallback to a remote location in this module.
function absolute(location, base) {
  try { return new URL(location, base).href; }
  catch { return location; }
}

function sourceOf(source) {
  return typeof source === 'string' ? { xml: source } : source;
}

/**
 * Validate the reachable graph of BPMN definitions against a caller-provided
 * catalog. A QName is scoped to the declaring element, and must be declared
 * by a direct import of that document. Shared dependencies are linked once.
 */
export function validateImportGraph(document, imports = {}, { baseURI = 'diagram.bpmn' } = {}) {
  const diagnostics = [], documents = [];
  const resolved = new Set(), models = [];
  const result = { diagnostics, documents, resolved };
  // Internal linking state has cycles. Keep the public result serializable.
  Object.defineProperty(result, 'models', { value: models });
  const catalog = new Map(Object.entries(imports));
  const rootURL = absolute(baseURI, LOCAL);
  const locations = new Map();
  for (const [key, value] of catalog) locations.set(absolute(key, rootURL), value);

  function issue(code, message, location, namespace = '', element_id = '', severity = 'error') {
    diagnostics.push({ code, severity, message, location, namespace, element_id });
  }

  function read(source, location, url, type = MODEL, adopted = '', inline) {
    const input = sourceOf(source);
    if (typeof input?.xml !== 'string' || /<!DOCTYPE/i.test(input.xml)) {
      issue('import-document', 'Expected an XML document without a DOCTYPE', location);
      return null;
    }
    const { ok, value: snapshot, diagnostic } = inline ? { ok: true, value: { type, tree: inline } }
      : JSON.parse(invoke(JSON.stringify({
          op: type === MODEL ? 'importSnapshot' : 'externalSnapshot', xml: input.xml, extensions: input.extensions ?? [],
        })));
    if (!ok) {
      issue('import-document', 'Invalid imported document: ' + diagnostic.code, location);
      return null;
    }
    if ((snapshot.type ?? MODEL) !== type) {
      issue('import-type', 'Imported document language does not match declaration', location);
      return null;
    }
    const value = type === MODEL ? snapshot : indexExternal(snapshot.tree, type, adopted);
    if (!value.namespace && type !== XSD) issue('import-namespace', 'Missing target namespace', location);
    const ids = new Map();
    for (const [id, kind] of value.ids) {
      if (type === MODEL && ids.has(id)) issue('import-duplicate-id', 'ID is not unique', location, value.namespace, id);
      if (!ids.has(id)) ids.set(id, new Set());
      ids.get(id).add(kind);
    }
    return { ...value, type, ids, url, location, xml: input.xml, extensions: input.extensions ?? [],
      resolved: new Set(), dependencies: new Map(), includes: new Set(), inline: new Set() };
  }

  const root = read(document, baseURI, rootURL);
  if (!root) return result;
  root.resolved = resolved;
  const loaded = new Map([[rootURL, root]]);
  // Iterative DFS keeps cycles and deeply nested catalogs off the JS stack.
  const visiting = new Set([root]);
  const stack = [{ doc: root, index: 0 }];
  while (stack.length) {
    const frame = stack.at(-1);
    const doc = frame.doc;
    const entry = doc.imports[frame.index++];
    if (!entry) {
      visiting.delete(doc);
      stack.pop();
      continue;
    }
    const { namespace, location, type } = entry;
    if (!type || (!namespace && !(entry.inline || (doc.type === XSD && location))) ||
        (entry.include && !location)) {
      issue('import-declaration', 'Missing import namespace, type or include location', doc.location, namespace);
      continue;
    }
    if (![MODEL, XSD, WSDL].includes(type)) {
      issue('import-unsupported', 'Only BPMN, XSD and WSDL 2.0 declarations can be linked', doc.location, namespace, '', 'warning');
      continue;
    }
    const url = entry.inline ? doc.url : location ? absolute(location, doc.url) : namespace;
    // A namespace fallback has a stable cache key even if a cyclic graph
    // spells the same document with different relative locations.
    const byLocation = locations.has(url) || url === rootURL;
    const catalogKey = byLocation ? url : 'namespace:' + namespace;
    // Chameleon schemas can contribute to different target namespaces.
    // Embedded schemas inherit the WSDL base URI, but have their own identity.
    const key = entry.inline ? entry.inline : type === XSD ? JSON.stringify([catalogKey, namespace]) : catalogKey;
    const source = entry.inline ? doc.xml : byLocation ? locations.get(url)
      : entry.include ? undefined : catalog.get(namespace);
    const fresh = !loaded.has(key);
    if ((fresh || entry.include) && source === undefined) {
      issue('import-missing', 'No catalog document for ' + location, doc.location, namespace);
      continue;
    }
    if (fresh) {
      const path = url.startsWith(LOCAL) ? url.slice(LOCAL.length) : url;
      loaded.set(key, read(source, path, url, type, type === XSD && entry.include ? namespace : '', entry.inline));
    }
    const child = loaded.get(key);
    if (!child) continue;
    if (child.type !== type) {
      issue('import-type', 'Imported document language does not match declaration', doc.location, namespace);
      continue;
    }
    if (child.namespace !== namespace) {
      issue('import-namespace', 'Imported target namespace does not match declaration', doc.location, namespace);
      continue;
    }
    if (!doc.dependencies.has(namespace)) doc.dependencies.set(namespace, new Set());
    doc.dependencies.get(namespace).add(child);
    if (entry.include) doc.includes.add(child);
    if (entry.inline) doc.inline.add(child);
    if (visiting.has(child)) {
      issue('import-cycle', 'Cyclic import via ' + location, doc.location, namespace, '', 'warning');
    } else if (!child.visited) {
      child.visited = true;
      if (child.type === MODEL) documents.push({ location: child.location, xml: child.xml });
      visiting.add(child);
      stack.push({ doc: child, index: 0 });
    }
  }

  checkExternal([...loaded.values()].filter(d => d?.visited), issue);

  // XSD/WSDL includes expose declarations of the same namespace. Imports
  // of other namespaces do not re-export their symbols to a BPMN caller.
  for (const doc of loaded.values()) {
    if (!doc || doc.type !== MODEL || (doc !== root && !doc.visited)) continue;
    for (const [namespace, candidates] of doc.dependencies) {
      for (const item of candidates) {
        if (item.type === MODEL) continue;
        for (const nested of item.includes) {
          if (nested.type === item.type) candidates.add(nested);
        }
      }
    }
    models.push(doc);
    const failed = new Set();
    for (const ref of doc.references) {
      const { owner, property, uri, name, value, expected } = ref;
      const key = JSON.stringify([owner, 'Unresolved ' + property + ' reference ' + value]);
      const error = (code, message) => {
        failed.add(key);
        issue(code, message, doc.location, uri, owner);
      };
      if (!uri || !name || name.includes(':')) {
        error('import-qname', 'Invalid QName or undeclared prefix for ' + property);
        continue;
      }
      if (uri === XSD && expected === 'xsd:structure') {
        if (!builtins.has(name)) error('import-reference', 'Unknown XML Schema 1.0 built-in type');
        continue;
      }
      const local = uri === doc.namespace;
      let candidates = local ? [doc] : doc.dependencies.get(uri);
      // Some interchange tools (MIWG C.9.2) use an unqualified process ID
      // for a called element. Never infer a namespace for a prefixed value.
      if (local && property === 'calledElement' && !value.includes(':') && !doc.ids.has(name)) {
        candidates = [...doc.dependencies.values()].flatMap(set => [...set]).filter(other => other.type === MODEL);
        if (candidates.filter(other => other.ids.has(name)).length === 1) {
          issue('import-unqualified', 'Unqualified call matched one imported definition', doc.location, uri, owner, 'warning');
        }
      }
      if (!candidates) {
        error('import-undeclared', 'No matching direct import for ' + property);
        continue;
      }
      const targets = [...candidates].filter(other => other.ids.has(name));
      if (targets.length !== 1) {
        error(targets.length ? 'import-ambiguous' : 'import-reference', 'Expected one target for ' + property + ' ' + value);
        continue;
      }
      const [target] = targets;
      const kinds = [...target.ids.get(name)];
      if ((expected.startsWith('bpmn:') && target.type !== MODEL) ||
          (expected.includes(':') && !kinds.some(kind => kind === expected || target.types[kind]?.includes(expected)))) {
        error('import-type', property + ' requires ' + expected + ', received ' + kinds.join(', '));
        continue;
      }
      ref.target = target;
      if (doc !== target) doc.resolved.add(key);
    }
    // Anonymous owners may share a diagnostic key with different bindings.
    for (const key of failed) doc.resolved.delete(key);
    checkImplementations(doc, issue);
  }
  return result;
}

export function validateImports(document, imports, options) {
  return validateImportGraph(document, imports, options).diagnostics;
}
