import type { ImportCatalog, ImportOptions } from './imports.mjs';
export interface SchemaError {
  message: string;
  /** One-based line number, when reported by the validator. */
  line?: number;
}

export interface SchemaResult {
  valid: boolean;
  errors: SchemaError[];
}

/** Validate a UTF-8 document against BPMN20.xsd. Requires the xmllint-wasm peer. */
export function validateSchema(document: { xml: string }): Promise<SchemaResult>;

import type { BpmnApi, Diagnostic, XmlDocument } from './api.mjs';
/** A passing result covers implemented checks only. checked=false skips model checks after an XSD failure. */
export function validateModel(api: BpmnApi, document: XmlDocument, options?: ImportOptions & { imports?: ImportCatalog }): Promise<{
  valid: boolean;
  schema: SchemaResult;
  diagnostics: Diagnostic[];
  checked: boolean;
}>;
