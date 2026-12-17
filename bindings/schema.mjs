import { validateXML } from 'xmllint-wasm';
import files from './xsd.mjs';

const [schema, ...preload] = files;

export async function validateSchema({ xml }) {
  if (typeof xml !== 'string') throw new TypeError('Expected an XML string');
  if (/<!DOCTYPE/i.test(xml)) {
    return { valid: false, errors: [{ message: 'DOCTYPE is not supported' }] };
  }
  const result = await validateXML({
    xml: { fileName: 'diagram.bpmn', contents: xml },
    schema,
    preload,
    maxMemoryPages: 2048,
    modifyArguments: args => ['--nonet', ...args],
  });
  // Parser output may include copies of XML source lines after a diagnostic.
  const errors = result.errors.filter(error => error.loc).map(({ message, loc }) => {
    const line = loc?.lineNumber;
    return Number.isInteger(line) && line > 0 ? { message, line } : { message };
  });
  if (!result.valid && !errors.length) {
    errors.push({ message: 'XML validation failed' });
  }
  return { valid: result.valid, errors };
}

// Structural checks run only after the document passes XSD validation.
// Warnings remain visible even when they do not block interchange.
export async function validateModel(api, document, options = {}) {
  const schema = await validateSchema(document);
  if (!schema.valid) return { valid: false, schema, diagnostics: [], checked: false };
  const doc = api.parse(document.xml, document.extensions);
  const samples = [];
  const collect = options.variables === undefined ? undefined : (source, model) => samples.push({ source, model });
  const diagnostics = options.imports === undefined
    ? [...doc.diagnostics, ...api.validateSemantics(doc), ...api.validateDiagram(doc),
      ...(options.appearance ? api.validateAppearance(doc) : [])]
    : await (await import('./linked.mjs')).validateLinked(api, doc, options, validateSchema, collect);
  if (options.imports === undefined) {
    const location = options.baseURI ?? 'diagram.bpmn';
    collect?.({ xml: document.xml, location }, doc);
    if (options.vendors) {
      const { validateVendors } = await import('./vendors.mjs');
      diagnostics.push(...validateVendors(doc, options.vendors, location));
    }
  }
  const valid = !diagnostics.some(d => d.severity === 'error' || d.code === 'unresolved-reference');
  const result = { valid, schema, diagnostics, checked: true };
  if (collect) {
    const { evaluateExpressions } = await import('./expressions.mjs');
    const { branchSamples } = await import('./branches.mjs');
    result.expressions = [];
    result.branches = [];
    for (const { source, model } of samples) {
      const rows = evaluateExpressions(source, options.variables);
      result.branches.push(...branchSamples(model, source.location, rows));
      for (const row of rows) {
        result.expressions.push({ ...row, location: source.location });
      }
    }
  }
  return result;
}
