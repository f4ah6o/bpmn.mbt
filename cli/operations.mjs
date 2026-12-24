export {
  ALL_CLI_OPERATIONS,
  ALL_SHARED_OPERATIONS,
  COMMAND_OPERATIONS,
  EDITOR_METHOD_OPERATIONS,
  HELPER_OPERATIONS,
  classifyOperation,
  normalizeOperationsPayload,
} from '../shared/operations.mjs';

import { executeOperations, getOperationsSchema, validateOperations } from '../shared/operations.mjs';

export function validateCliOperations(operations) {
  return validateOperations(operations, { allowHelpers: true });
}

export function executeCliOperations(editor, operations, options = {}) {
  return executeOperations(editor, operations, options);
}

export function getCliOperationsSchema({ kind = 'all', name = undefined, includeHelpers = false } = {}) {
  return getOperationsSchema({ kind, name, includeHelpers });
}
