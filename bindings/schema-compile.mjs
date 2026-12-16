// The catalog linker resolves all source locations. The compiler only ever
// sees generated, flat filenames in xmllint-wasm's per-call memory FS.
import { validateXML } from 'xmllint-wasm';
import { XSD } from './imports.external.mjs';

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll('\n', '&#10;')
  .replaceAll('\r', '&#13;').replaceAll('\t', '&#9;');
const attr = (name, value) => ' ' + name + '="' + escape(value) + '"';
const declaration = (namespace, body) => '<xs:schema xmlns:xs="' + XSD + '"' +
  (namespace ? attr('targetNamespace', namespace) : '') + '>' + body + '</xs:schema>';

function schemaFile(doc, paths, imports) {
  const lines = [null];
  let index = 0;
  const write = (node, depth) => {
    const root = depth === 0;
    const directive = node.uri === XSD && ['include', 'import', 'redefine'].includes(node.tag);
    // The linker records directives in document order, including duplicates.
    const edge = directive && depth === 1 ? doc.imports[index++] : undefined;
    let start = '<' + node.qualified;
    for (const [key, value] of root ? node.scope : Object.entries(node.xmlns)) {
      start += attr(key ? 'xmlns:' + key : 'xmlns', value);
    }
    for (const [name, value] of node.allAttrs) {
      if (name === 'xml:base' || (directive && name === 'schemaLocation')) continue;
      start += attr(name, value);
    }
    if (directive) {
      const path = edge?.include ? paths.get(edge.target) : imports.get(edge?.namespace);
      // Nested directives outside xs:schema cannot introduce new loaders.
      start += attr('schemaLocation', path ?? 'unavailable.xsd');
    }
    lines.push(node.line);
    // Keep one opening tag per line for diagnostics. Annotation text is
    // opaque to the schema compiler. Nonblank text elsewhere must survive.
    const contents = escape(node.text) + node.children.map(c => write(c, depth + 1)).join('');
    return (root ? '' : '\n') + start + '>' + contents + '</' + node.qualified + '>';
  };
  const contents = write(doc.tree, 0);
  return { file: { fileName: paths.get(doc), contents }, lines, doc };
}

// Compile an entry schema together with its reachable declarations. In
// particular, never compile a chameleon include in isolation: references in
// that fragment may rely on the target namespace or on sibling declarations.
async function compile(entry) {
  const paths = new Map([[entry, 'source0.xsd']]);
  const groups = new Map();
  for (const doc of paths.keys()) {
    for (const edge of doc.imports) {
      if (!edge.target) return []; // The linker has already reported this edge.
      const target = edge.target;
      if (!paths.has(target)) paths.set(target, 'source' + paths.size + '.xsd');
      if (!edge.include) {
        if (!groups.has(edge.namespace)) groups.set(edge.namespace, new Set());
        groups.get(edge.namespace).add(target);
      }
    }
  }
  // libxml2 uses only the first schemaLocation for each imported namespace.
  // Combine split declarations of a namespace under one generated include set.
  const imports = new Map(), preload = [];
  for (const [ns, docs] of groups) {
    if (docs.size === 1) {
      imports.set(ns, paths.get(docs.values().next().value));
    } else {
      const fileName = 'bundle' + imports.size + '.xsd';
      const body = [...docs].map(d => '<xs:include schemaLocation="' + paths.get(d) + '"/>').join('');
      preload.push({ fileName, contents: declaration(ns, body) });
      imports.set(ns, fileName);
    }
  }
  const sources = new Map();
  for (const doc of paths.keys()) {
    const source = schemaFile(doc, paths, imports);
    sources.set(source.file.fileName, source);
    preload.push(source.file);
  }
  // A distinct, valid probe document makes schema compilation independent of
  // whether the catalog exposes global elements or only abstract types.
  let ns = 'urn:f12o:bpmn:compile-probe';
  while (ns === entry.namespace || groups.has(ns)) ns += '_';
  const driver = declaration(ns, '<xs:import' + (entry.namespace ? attr('namespace', entry.namespace) : '') +
    ' schemaLocation="source0.xsd"/><xs:element name="probe" type="xs:string"/>');
  const diagnostic = (message, doc = entry, line) => ({
    code: 'xsd-compile', severity: 'error', message, location: doc.location, namespace: doc.namespace,
    ...(line ? { line } : {}),
  });
  try {
    const result = await validateXML({
      xml: { fileName: 'probe.xml', contents: '<probe xmlns="' + ns + '"/>' },
      schema: { fileName: 'driver.xsd', contents: driver },
      preload, maxMemoryPages: 2048,
      modifyArguments: args => ['--nonet', ...args],
    });
    if (!result.valid || /failed to load|failed to locate|skipping import/i.test(result.rawOutput)) {
      return [diagnostic('Unable to compile the complete XML Schema dependency graph')];
    }
    return [];
  } catch (error) {
    // xmllint exits with code 5 on a schema compilation failure. Return
    // structured diagnostics only, never parser excerpts or worker stacks.
    const diagnostics = [];
    if (error.code === 5) {
      for (const line of error.message.split('\n')) {
        const match = /^(source\d+\.xsd):(\d+): .*?Schemas parser error\s*:\s*(.+)$/.exec(line);
        if (!match) continue;
        const source = sources.get(match[1]);
        if (source) diagnostics.push(diagnostic(match[3], source.doc, source.lines[Number(match[2])]));
      }
    }
    return diagnostics.length ? diagnostics : [diagnostic('XML Schema compilation failed')];
  }
}

export async function compileSchemas(models) {
  const parents = new Set(models), roots = new Set();
  for (const parent of parents) {
    for (const { target } of parent.imports) {
      if (!target) continue;
      if (target.type === XSD) roots.add(target);
      else parents.add(target);
    }
  }
  const diagnostics = new Map();
  for (const root of roots) {
    for (const issue of await compile(root)) diagnostics.set(JSON.stringify(issue), issue);
  }
  return [...diagnostics.values()];
}
