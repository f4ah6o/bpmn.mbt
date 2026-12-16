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
export async function validateModel(api, document) {
  const schema = await validateSchema(document);
  if (!schema.valid) return { valid: false, schema, diagnostics: [], checked: false };
  const doc = api.parse(document.xml, document.extensions);
  const diagnostics = [
    ...doc.diagnostics,
    ...api.validateSemantics(doc),
    ...api.validateDiagram(doc),
  ];
  const valid = !diagnostics.some(d => d.severity === 'error' || d.code === 'unresolved-reference');
  return { valid, schema, diagnostics, checked: true };
}
