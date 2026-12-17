import type { Diagnostic, Document } from './api.mjs';

/** String arrays enumerate allowed literal values. Expressions are never executed. */
export type VendorValue = 'string' | 'nonempty' | 'boolean' | 'integer' |
  'nonNegativeInteger' | 'positiveInteger' | readonly string[];
export interface VendorElement {
  /** Allowed owning BPMN local names, for example ['userTask']. */
  owners?: readonly string[];
  /** Allowed direct parent local names (same namespace, or extensionElements). */
  parents?: readonly string[];
  /** Unqualified attributes whose values cannot be blank. */
  required?: readonly string[];
  /** Exactly one of these unqualified attributes must have a nonblank value. */
  oneOf?: readonly string[];
  attributes?: Readonly<Record<string, VendorValue>>;
  text?: VendorValue;
  /** Direct children in this namespace. Keys are unqualified attribute names. */
  children?: Readonly<Record<string, {
    min?: number;
    max?: number;
    uniqueBy?: readonly string[];
  }>>;
  /** Conditional dependencies on literal attribute values. */
  when?: readonly { attribute: string; equals: string; required: readonly string[] }[];
  /** Declare and reference document-local symbols by unqualified attribute.
   * Values name symbol tables scoped to this namespace. */
  defines?: Readonly<Record<string, string>>;
  references?: Readonly<Record<string, string>>;
}
export interface VendorNamespace {
  /** Qualified vendor attributes on standard BPMN and DI elements. */
  attributes?: Readonly<Record<string, VendorValue>>;
  /** Foreign elements inside BPMN extensionElements. */
  elements?: Readonly<Record<string, VendorElement>>;
}
export interface VendorOptions {
  /** Emit warnings for uninterpreted declarations. Disabled by default. */
  warnUnknown?: boolean;
  /** Additional or overriding per-name declarations keyed by exact namespace URI. */
  namespaces?: Readonly<Record<string, VendorNamespace>>;
}
export function validateVendors(document: Document, options: boolean | VendorOptions, location: string):
  (Diagnostic & { location: string; namespace: string })[];
