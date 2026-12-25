/** Only decoded JSON values should be supplied. Never pass a live application object. */
export type ExpressionValue = string | boolean | number | null;
export type ExpressionData = ExpressionValue | readonly ExpressionData[] | { readonly [key: string]: ExpressionData };
export type ExpressionVariables = Readonly<Record<string, ExpressionData>>;
export type ExpressionErrorKind =
  | 'missing_variable'
  | 'invalid_expression'
  | 'unsupported_expression'
  | 'invalid_operand'
  | 'resource_limit'
  | 'non_boolean_condition';
export interface ExpressionResult {
  element_id: string;
  language: string;
  role: string;
  expression: string;
  status: 'evaluated' | 'unsupported' | 'error';
  error_kind?: ExpressionErrorKind;
  value?: ExpressionValue;
  message?: string;
}
/** Evaluate expressions against a single sample. Does not advance process state. */
export function evaluateExpressions(document: { xml: string }, variables?: ExpressionVariables): ExpressionResult[];
