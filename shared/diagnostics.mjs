/**
 * Structured error codes and diagnostic helpers shared by CLI and WebMCP.
 */

export const ERROR_CODES = Object.freeze([
  'unsupported',
  'invalid-input',
  'unknown-operation',
  'invalid-operation',
  'element-not-found',
  'diagram-not-found',
  'revision-mismatch',
  'permission-denied',
  'validation-failed',
  'layout-failed',
  'host-rejected',
  'cancelled',
  'disposed',
  'internal-error',
]);

export function sanitizeErrorMessage(message) {
  const text = String(message ?? 'An unexpected error occurred.');
  const firstLine = text.split('\n')[0].trim();
  return firstLine
    .replace(/file:\/\/\/[^\s)'"]+/g, '<path>')
    .replace(/(\/[A-Za-z0-9._-]+){3,}/g, '<path>')
    .replace(/[A-Za-z]:\\[^\s)'"]+/g, '<path>');
}

export function mapErrorCode(error, fallback = 'internal-error') {
  const rawCode = error?.diagnostic?.code ?? error?.code;
  if (typeof rawCode === 'string') {
    if (ERROR_CODES.includes(rawCode)) return rawCode;
    if (rawCode.includes('not-found') || rawCode.includes('unknown-element') || rawCode.includes('missing-element') || rawCode === 'unknown-id') {
      return 'element-not-found';
    }
    if (rawCode.includes('diagram') && (rawCode.includes('not-found') || rawCode.includes('unknown') || rawCode.includes('missing'))) {
      return 'diagram-not-found';
    }
    if (rawCode.includes('layout')) return 'layout-failed';
    if (rawCode.includes('invalid') || rawCode.includes('missing-operation') || rawCode.includes('unexpected-operation')) {
      return 'invalid-operation';
    }
    if (rawCode === 'unknown-editor') return 'disposed';
  }
  if (error?.name === 'AbortError') return 'cancelled';
  if (error instanceof TypeError || error instanceof RangeError) return 'invalid-input';
  return fallback;
}

export function makeErrorResult(code, message, extra = {}) {
  return {
    ok: false,
    error: {
      code,
      message: sanitizeErrorMessage(message),
      ...extra,
    },
  };
}

export function normalizeDiagnostic(error, fallbackCode = 'internal-error') {
  if (error?.diagnostic && typeof error.diagnostic === 'object') {
    return {
      code: error.diagnostic.code ?? fallbackCode,
      severity: error.diagnostic.severity ?? 'error',
      message: sanitizeErrorMessage(error.diagnostic.message ?? error.message),
      ...(error.diagnostic.element_id ? { elementId: error.diagnostic.element_id } : {}),
    };
  }
  return {
    code: mapErrorCode(error, fallbackCode),
    severity: 'error',
    message: sanitizeErrorMessage(error instanceof Error ? error.message : String(error)),
  };
}

export function createDiagnostic(code, message, severity = 'error', extra = {}) {
  return {
    code,
    severity,
    message: sanitizeErrorMessage(message),
    ...extra,
  };
}

export function isAbortError(error) {
  return Boolean(error && typeof error === 'object' && (error.name === 'AbortError' || error.code === 'ABORT_ERR'));
}

export function errorFromException(error, fallbackCode = 'internal-error') {
  return normalizeDiagnostic(error, fallbackCode);
}
