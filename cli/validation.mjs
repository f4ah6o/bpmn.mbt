import { loadSchemaValidator } from './runtime.mjs';
import {
  VALID_PRESETS,
  countDiagnostics,
  evaluateValidation,
  isBlockingDiagnostic,
  runValidation as runSharedValidation,
} from '../shared/validation.mjs';

export { VALID_PRESETS, countDiagnostics, evaluateValidation, isBlockingDiagnostic };

export async function runValidation(api, doc, options = {}) {
  return runSharedValidation(api, doc, {
    ...options,
    schemaValidator: options.schemaValidator ?? loadSchemaValidator,
  });
}
