/** A browser-only edit session. Always restore the external editor's output before saving. */
export interface ModelerExchange {
  /** Transient BPMN with opaque extension placeholders. */
  readonly xml: string;
  readonly protectedCount: number;
  /** Throws on missing, ambiguous or moved protected content. */
  restore(editedXml: string): string;
}
/** Protect direct vendor subtrees in BPMN extensionElements during third-party editing. */
export declare function prepareModelerExchange(xml: string): ModelerExchange;
