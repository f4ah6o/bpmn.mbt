import type { ExpressionResult, ExpressionVariables } from './expressions.mjs';
import type { VendorOptions } from './vendors.mjs';
export type { VendorOptions } from './vendors.mjs';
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
/** The source document is present when checking a caller-supplied import catalog. */
export interface ModelDiagnostic extends Diagnostic {
  location?: string;
  namespace?: string;
  /** Other side of a cross-document contract, when known. */
  targetLocation?: string;
  targetId?: string;
}
/** A passing result covers implemented checks only. checked=false skips model checks after an XSD failure. */
export function validateModel(api: BpmnApi, document: XmlDocument, options?: ImportOptions & {
  /** Offline catalog. Reachable XML Schema declarations are compiled with xmllint-wasm. */
  imports?: ImportCatalog;
  /** Include optional appearance recommendations on the root and reachable BPMN imports. */
  appearance?: boolean;
  /** Interpret known extension declarations. Off unless requested. */
  vendors?: boolean | VendorOptions;
  /** Sample data for expression evaluation on schema-valid BPMN documents. */
  variables?: ExpressionVariables;
}): Promise<{
  valid: boolean;
  schema: SchemaResult;
  diagnostics: ModelDiagnostic[];
  checked: boolean;
  /** Present only with variables after root schema validation. Sample outcomes do not affect validity. */
  branches?: {
    location: string;
    element_id: string;
    status: 'unknown' | 'overlap' | 'matched' | 'default' | 'none';
    matches: string[];
    selected: string[];
  }[];
  expressions?: (ExpressionResult & { location: string })[];
}>;
