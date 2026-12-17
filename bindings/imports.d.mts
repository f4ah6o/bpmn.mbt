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
 * Link BPMN definitions, XML Schema 1.0, WSDL 1.1/2.0 and WS-Policy.
 * Supply external policy documents by location in the same offline catalog.
 * Unsupported required WSDL extensions are errors. Uninterpreted assertions
 * and optional extensions are reported as warnings. Policy checks cover
 * declaration structure and references, not negotiation or enforcement.
 * No URI is fetched. Import cycles produce warnings. Type derivation and
 * interface inheritance cycles produce errors. Includes, declaration kinds,
 * message elements, bindings and endpoint references are checked. This is
 * not a full XML Schema or WSDL document validator.
 */
export function validateImports(document: ImportSource, imports?: ImportCatalog, options?: ImportOptions): ImportDiagnostic[];
export function validateImportGraph(document: ImportSource, imports?: ImportCatalog, options?: ImportOptions): ImportGraph;
