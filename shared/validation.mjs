/**
 * Shared validation pipeline for CLI (`bpmn lint`, `bpmn apply`) and WebMCP (`bpmn_validate`, `bpmn_apply`).
 * Browser-safe: optional XSD validation is injected via `schemaValidator`.
 */

export const VALID_PRESETS = ['recommended', 'correctness', 'business-flow', 'none'];

export function isBlockingDiagnostic(diagnostic, { strict = false } = {}) {
  if (!diagnostic) return false;
  if (diagnostic.severity === 'error' || diagnostic.code === 'unresolved-reference') {
    return true;
  }
  if (strict && diagnostic.severity === 'warning') {
    return true;
  }
  return false;
}

export function countDiagnostics(diagnostics) {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const item of diagnostics) {
    if (item.severity === 'error') counts.error += 1;
    else if (item.severity === 'warning') counts.warning += 1;
    else counts.info += 1;
  }
  return counts;
}

export function evaluateValidation(diagnostics, { strict = false } = {}) {
  const counts = countDiagnostics(diagnostics);
  const ok = !diagnostics.some((item) => isBlockingDiagnostic(item, { strict }));
  return { ok, strict, counts };
}

export async function runValidation(api, doc, options = {}) {
  const {
    preset = 'recommended',
    strict = false,
    semantics = false,
    diagram = false,
    appearance = false,
    schema = false,
    viewConfig = undefined,
    schemaValidator = undefined,
  } = options;

  if (!VALID_PRESETS.includes(preset)) {
    throw new RangeError(`Unsupported lint preset "${preset}". Expected one of: ${VALID_PRESETS.join(', ')}`);
  }

  const diagnostics = [...(doc.diagnostics ?? [])];
  const checks = ['parse'];

  if (schema) {
    checks.push('schema');
    const validator = typeof schemaValidator === 'function' ? await schemaValidator() : schemaValidator;
    if (!validator || !validator.available) {
      diagnostics.push({
        code: 'schema-peer-unavailable',
        severity: 'error',
        message: 'Optional peer dependency "xmllint-wasm" is required for XSD schema validation.',
      });
    } else {
      const schemaResult = await validator.validateSchema(doc);
      if (!schemaResult.valid) {
        for (const err of schemaResult.errors) {
          diagnostics.push({
            code: 'xsd-schema',
            severity: 'error',
            message: err.message,
            ...(err.line !== undefined ? { line: err.line } : {}),
          });
        }
      }
    }
  }

  if (preset === 'business-flow') {
    checks.push('lint:business-flow');
    const viewOpts = viewConfig ? { profile: 'business-flow', config: viewConfig } : { profile: 'business-flow' };
    diagnostics.push(...api.lintView(doc, viewOpts));
  } else if (preset !== 'none') {
    checks.push(`lint:${preset}`);
    diagnostics.push(...api.lint(doc, { preset }));
  }

  if (semantics) {
    checks.push('semantics');
    diagnostics.push(...api.validateSemantics(doc));
  }

  if (diagram) {
    checks.push('diagram');
    diagnostics.push(...api.validateDiagram(doc));
  }

  if (appearance) {
    checks.push('appearance');
    diagnostics.push(...api.validateAppearance(doc));
  }

  const verdict = evaluateValidation(diagnostics, { strict });
  return {
    ...verdict,
    preset,
    checks,
    diagnostics,
  };
}
