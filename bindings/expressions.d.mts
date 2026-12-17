/** Only decoded JSON values should be supplied. Never pass a live application object. */
export type ExpressionValue = string | boolean | number | null;
export type ExpressionData = ExpressionValue | readonly ExpressionData[] | { readonly [key: string]: ExpressionData };
export type ExpressionVariables = Readonly<Record<string, ExpressionData>>;
export interface ExpressionResult {
  element_id: string;
  language: string;
  role: string;
  expression: string;
  status: 'evaluated' | 'unsupported' | 'error';
  value?: ExpressionValue;
  message?: string;
}
/** Evaluate expressions against a single sample. Does not advance process state. */
export function evaluateExpressions(document: { xml: string }, variables?: ExpressionVariables): ExpressionResult[];
