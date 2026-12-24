/**
 * Browser-safe atomic BPMN edit transaction runner.
 */

import { buildDiffSummary } from './diff-summary.mjs';
import { createDiagnostic, errorFromException, isAbortError } from './diagnostics.mjs';
import { executeOperations, normalizeOperationsPayload, validateOperations } from './operations.mjs';
import { computeRevision } from './revision.mjs';
import { VALID_PRESETS, runValidation } from './validation.mjs';

function checkAborted(signal) {
  if (signal?.aborted) {
    const err = new Error('Operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
}

export async function runAtomicTransaction({
  api,
  editor = undefined,
  sourceXml = undefined,
  operations: rawOperations,
  expectedRevision = undefined,
  dryRun = false,
  layout = false,
  regenerateRootId = undefined,
  direction = undefined,
  diagramId = undefined,
  diagramKey = undefined,
  preset = 'none',
  strict = false,
  semantics = true,
  diagram = true,
  appearance = false,
  schema = false,
  viewConfig = undefined,
  schemaValidator = undefined,
  palette = [],
  allowHelpers = true,
  maxOperations = undefined,
  maxXmlBytes = undefined,
  beforeCommit = undefined,
  signal = undefined,
  commitFn = undefined,
} = {}) {
  checkAborted(signal);

  if (!VALID_PRESETS.includes(preset)) {
    return {
      ok: false,
      code: 'invalid-argument',
      diagnostics: [createDiagnostic('invalid-argument', `Invalid preset "${preset}". Expected one of: ${VALID_PRESETS.join(', ')}.`)],
    };
  }

  if (direction !== undefined && !['LR', 'RL', 'TB', 'BT'].includes(direction)) {
    return {
      ok: false,
      code: 'invalid-argument',
      diagnostics: [createDiagnostic('invalid-argument', `Invalid direction "${direction}". Expected LR, RL, TB, or BT.`)],
    };
  }

  const beforeXml = sourceXml !== undefined ? sourceXml : api.stringify(editor.state());
  const beforeRevision = computeRevision(beforeXml);

  if (expectedRevision !== undefined && expectedRevision !== beforeRevision) {
    return {
      ok: false,
      code: 'revision-mismatch',
      expectedRevision,
      actualRevision: beforeRevision,
      revision: beforeRevision,
      diagnostics: [createDiagnostic('revision-mismatch', `Revision mismatch: expected ${expectedRevision}, found ${beforeRevision}.`)],
    };
  }

  const operations = normalizeOperationsPayload(rawOperations);
  const validationDiagnostics = validateOperations(operations, { allowHelpers });
  if (validationDiagnostics.length > 0) {
    return { ok: false, code: validationDiagnostics[0].code, revision: beforeRevision, diagnostics: validationDiagnostics };
  }

  if (maxOperations !== undefined && operations.length > maxOperations) {
    return {
      ok: false,
      code: 'limit-exceeded',
      revision: beforeRevision,
      diagnostics: [createDiagnostic('limit-exceeded', `Operation count (${operations.length}) exceeds configured limit (${maxOperations}).`)],
    };
  }

  checkAborted(signal);

  const beforeDoc = api.parse(beforeXml);
  const tempEditor = api.createEditor(beforeDoc, { historyLimit: 0 });
  let candidateDoc;
  let applied;
  try {
    const execResult = executeOperations(tempEditor, operations, { diagramId, diagramKey, palette, api });
    candidateDoc = execResult.state;
    applied = execResult.applied;
  } catch (error) {
    if (isAbortError(error)) throw error;
    const diag = errorFromException(error, 'apply-failed');
    return { ok: false, code: diag.code, revision: beforeRevision, diagnostics: [diag] };
  } finally {
    tempEditor.dispose();
  }

  checkAborted(signal);

  const shouldLayout = Boolean(layout) || regenerateRootId !== undefined;
  if (shouldLayout) {
    const layoutOptions = {};
    if (direction !== undefined) layoutOptions.direction = direction;
    if (regenerateRootId !== undefined) {
      layoutOptions.rootId = regenerateRootId;
      layoutOptions.regenerate = true;
    }
    try {
      candidateDoc = api.layout(candidateDoc, layoutOptions);
    } catch (error) {
      if (isAbortError(error)) throw error;
      const diag = errorFromException(error, 'layout-failed');
      return { ok: false, code: diag.code, revision: beforeRevision, diagnostics: [diag] };
    }
  }

  let nextXml;
  let reparsed;
  try {
    nextXml = api.stringify(candidateDoc);
    if (maxXmlBytes !== undefined) {
      const byteLength = new TextEncoder().encode(nextXml).length;
      if (byteLength > maxXmlBytes) {
        return {
          ok: false,
          code: 'limit-exceeded',
          revision: beforeRevision,
          diagnostics: [createDiagnostic('limit-exceeded', `Resulting BPMN XML size (${byteLength} bytes) exceeds configured limit (${maxXmlBytes} bytes).`)],
        };
      }
    }
    reparsed = api.parse(nextXml);
  } catch (error) {
    if (isAbortError(error)) throw error;
    const diag = errorFromException(error, 'xml-roundtrip-failed');
    return { ok: false, code: diag.code, revision: beforeRevision, diagnostics: [diag] };
  }

  checkAborted(signal);

  const validation = await runValidation(api, reparsed, {
    preset, strict, semantics, diagram, appearance, schema, viewConfig, schemaValidator,
  });

  if (!validation.ok) {
    return {
      ok: false,
      code: 'validation-failed',
      revision: beforeRevision,
      applied,
      validation,
      diagnostics: validation.diagnostics,
    };
  }

  const afterRevision = computeRevision(nextXml);
  const diff = buildDiffSummary(api, beforeDoc, reparsed, { beforeRevision, afterRevision });
  const changed = afterRevision !== beforeRevision;
  const layoutMeta = {
    applied: shouldLayout,
    regenerated: regenerateRootId !== undefined,
    ...(regenerateRootId !== undefined ? { rootId: regenerateRootId } : {}),
    ...(direction !== undefined ? { direction } : {}),
  };

  if (dryRun) {
    return { ok: true, dryRun: true, beforeRevision, revision: afterRevision, changed, applied, layout: layoutMeta, diff, validation, xml: nextXml };
  }

  checkAborted(signal);

  if (typeof beforeCommit === 'function') {
    const decision = await beforeCommit({
      beforeXml, afterXml: nextXml, beforeRevision, revision: afterRevision, changed, operations, applied, layout: layoutMeta, diff, validation,
    });
    if (decision === false || (decision && typeof decision === 'object' && decision.allow === false)) {
      const reason = typeof decision === 'object' && typeof decision.reason === 'string'
        ? decision.reason
        : 'Host beforeCommit hook rejected the transaction.';
      return { ok: false, code: 'host-rejected', revision: beforeRevision, diagnostics: [createDiagnostic('host-rejected', reason)] };
    }
  }

  checkAborted(signal);

  if (editor) {
    const liveRevision = computeRevision(api.stringify(editor.state()));
    if (liveRevision !== beforeRevision) {
      return {
        ok: false,
        code: 'revision-mismatch',
        expectedRevision: beforeRevision,
        actualRevision: liveRevision,
        revision: liveRevision,
        diagnostics: [createDiagnostic('revision-mismatch', `Concurrent modification detected before commit: expected ${beforeRevision}, found ${liveRevision}.`)],
      };
    }
  }

  if (typeof commitFn === 'function') {
    await commitFn({ nextXml, reparsed, beforeRevision, afterRevision, diff, validation });
  } else if (editor && changed) {
    if (typeof editor.commitDocument === 'function') {
      editor.commitDocument(reparsed);
    } else {
      executeOperations(editor, operations, { diagramId, diagramKey, palette, api });
    }
  }

  return { ok: true, dryRun: false, beforeRevision, revision: afterRevision, changed, applied, layout: layoutMeta, diff, validation, xml: nextXml };
}
