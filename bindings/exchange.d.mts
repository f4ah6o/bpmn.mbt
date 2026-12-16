export interface ModelerExchangeOptions {
  /** Defaults to true. Disable only for editors that must see vendor attributes. */
  readonly protectVendorAttributes?: boolean;
}

export interface RestoreOptions {
  /** If supplied, reject all edits except these exact BPMN ID-to-name changes. */
  readonly expectedRenames?: Readonly<Record<string, string>>;
}

/** A browser-only edit session. Always restore the external editor's output before saving. */
export interface ModelerExchange {
  /** Transient BPMN with opaque extension placeholders. */
  readonly xml: string;
  /** Number of protected vendor subtrees. */
  readonly protectedCount: number;
  /** Number of protected attributes on standard elements, outside those subtrees. */
  readonly protectedAttributeCount: number;
  /** Throws on missing, ambiguous, moved or conflicting protected content. */
  restore(editedXml: string, options?: RestoreOptions): string;
}
/** Protect foreign extension subtrees and vendor attributes during third-party editing. */
export declare function prepareModelerExchange(xml: string, options?: ModelerExchangeOptions): ModelerExchange;
