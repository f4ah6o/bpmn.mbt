export { REVISION_ALGORITHM, computeRevision, computeRevisionAsync } from './revision.mjs';
export { createDiagnostic, errorFromException, isAbortError, sanitizeErrorMessage } from './diagnostics.mjs';
export { VALID_PRESETS, runValidation } from './validation.mjs';
export { buildInitialBpmnXml, buildInitialXml, createDiagramDocument, escapeXmlAttr } from './init.mjs';
export {
  ALL_CLI_OPERATIONS,
  ALL_SHARED_OPERATIONS,
  COMMAND_OPERATIONS,
  EDITOR_METHOD_OPERATIONS,
  HELPER_OPERATIONS,
  classifyOperation,
  executeOperations,
  getOperationsSchema,
  normalizeOperationsPayload,
  validateOperations,
} from './operations.mjs';
export { buildInspectSummary, collectDetailedDiagrams, inspectDocument } from './inspect.mjs';
export { buildDiffSummary, diffDocuments } from './diff-summary.mjs';
export { analyzeDocument } from './analyze.mjs';
export { runAtomicTransaction } from './transaction.mjs';
