import type { Diagnostic, XmlDocument } from './api.mjs';

export type ImportSource = string | XmlDocument;
/** Locations are resolved relative to the root document. Namespace URIs are fallback keys. */
export type ImportCatalog = Readonly<Record<string, ImportSource>>;
export interface ImportOptions { baseURI?: string }
export interface ImportDiagnostic extends Diagnostic {
  location: string;
  namespace: string;
  element_id: string;
}
export interface ImportGraph {
  diagnostics: ImportDiagnostic[];
  /** Reachable BPMN imports only. Foreign documents use their own symbol tables. */
  documents: { location: string; xml: string }[];
  /** Successfully linked root diagnostic keys, JSON-encoded [element_id, message]. */
  resolved: Set<string>;
}
/**
 * Link BPMN definitions, XML Schema 1.0 and WSDL 2.0 declarations.
 * No URI is fetched. Cycles produce a warning. This checks symbol names and
 * types, not full XSD or WSDL document conformance.
 */
export function validateImports(document: ImportSource, imports?: ImportCatalog, options?: ImportOptions): ImportDiagnostic[];
export function validateImportGraph(document: ImportSource, imports?: ImportCatalog, options?: ImportOptions): ImportGraph;
