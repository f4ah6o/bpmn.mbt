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
