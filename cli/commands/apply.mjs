import { readFile } from 'node:fs/promises';
import { atomicWriteText, fileExists, readBpmnSource } from '../io.mjs';
import { executeCliOperations, validateCliOperations } from '../operations.mjs';
import { computeRevision } from '../revision.mjs';
import { BpmnError } from '../runtime.mjs';
import { VALID_PRESETS, runValidation } from '../validation.mjs';

async function readStdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseOperationsPayload(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{
        code: 'invalid-json',
        severity: 'error',
        message: `Failed to parse operations JSON: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
  const operations = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray(parsed.operations) ? parsed.operations : null);
  const diagnostics = validateCliOperations(operations);
  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }
  return { ok: true, operations };
}

export async function runApply(api, args) {
  let filePath;
  let opsSource;
  let expectRevision;
  let outputPath;
  let force = false;
  let dryRun = false;
  let applyLayout = false;
  let regenerateRootId;
  let direction;
  let diagramId;
  let diagramKey;
  let preset = 'none';
  let strict = false;
  let semantics = true;
  let diagram = true;
  let appearance = false;
  let schema = false;
  let viewConfigPath;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--ops' && i + 1 < args.length) {
      opsSource = args[++i];
    } else if (arg === '--expect-revision' && i + 1 < args.length) {
      expectRevision = args[++i];
    } else if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputPath = args[++i];
    } else if (arg === '-i' || arg === '--in-place') {
      outputPath = undefined;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--layout') {
      applyLayout = true;
    } else if (arg === '--regenerate') {
      if (i + 1 >= args.length || args[i + 1].startsWith('-')) {
        return { exitCode: 2, error: '--regenerate requires a ROOT_ID argument.' };
      }
      applyLayout = true;
      regenerateRootId = args[++i];
    } else if (arg === '--direction' && i + 1 < args.length) {
      direction = args[++i];
      if (!['LR', 'RL', 'TB', 'BT'].includes(direction)) {
        return { exitCode: 2, error: `Invalid --direction "${direction}". Expected LR, RL, TB, or BT.` };
      }
    } else if (arg === '--diagram-id' && i + 1 < args.length) {
      diagramId = args[++i];
    } else if (arg === '--diagram-key' && i + 1 < args.length) {
      diagramKey = args[++i];
    } else if ((arg === '--preset' || arg === '--profile') && i + 1 < args.length) {
      preset = args[++i];
    } else if (arg === '--view-config' && i + 1 < args.length) {
      viewConfigPath = args[++i];
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--semantics') {
      semantics = true;
    } else if (arg === '--no-semantics') {
      semantics = false;
    } else if (arg === '--diagram') {
      diagram = true;
    } else if (arg === '--no-diagram') {
      diagram = false;
    } else if (arg === '--appearance') {
      appearance = true;
    } else if (arg === '--schema') {
      schema = true;
    } else if (arg === '--all') {
      semantics = true;
      diagram = true;
      appearance = true;
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for apply: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for apply: ${arg}` };
    }
  }

  if (!filePath) {
    return {
      exitCode: 2,
      error: 'Usage: bpmn apply <file> [--ops FILE|-] [--expect-revision REV] [-i|--in-place|-o FILE] [--dry-run] [--layout] [--regenerate ROOT_ID] [--direction LR|RL|TB|BT] [--preset recommended|correctness|business-flow|none] [--strict]',
    };
  }

  if (!VALID_PRESETS.includes(preset)) {
    return { exitCode: 2, error: `Invalid preset "${preset}". Expected one of: ${VALID_PRESETS.join(', ')}.` };
  }

  if (outputPath && !force && !dryRun && outputPath !== filePath && (await fileExists(outputPath))) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        targetFile: outputPath,
        diagnostics: [{
          code: 'file-exists',
          severity: 'error',
          message: `Refusing to overwrite existing output file "${outputPath}". Pass --force to overwrite.`,
        }],
      },
    };
  }

  // 1. Read original file bytes and compute revision before any mutations.
  const { xml: beforeXml, revision: beforeRevision } = await readBpmnSource(filePath);

  // 2. Optimistic concurrency check via --expect-revision.
  if (expectRevision !== undefined && expectRevision !== beforeRevision) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        expectedRevision: expectRevision,
        actualRevision: beforeRevision,
        diagnostics: [{
          code: 'revision-mismatch',
          severity: 'error',
          message: `Revision mismatch for "${filePath}": expected ${expectRevision}, found ${beforeRevision}.`,
        }],
      },
    };
  }

  // 3. Read and validate CliOperation[] payload before touching the document.
  let rawOpsText;
  if (opsSource && opsSource !== '-') {
    rawOpsText = await readFile(opsSource, 'utf8');
  } else {
    rawOpsText = await readStdinText();
  }
  const parsedOps = parseOperationsPayload(rawOpsText);
  if (!parsedOps.ok) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        revision: beforeRevision,
        diagnostics: parsedOps.diagnostics,
      },
    };
  }

  let viewConfig;
  if (viewConfigPath) {
    viewConfig = JSON.parse(await readFile(viewConfigPath, 'utf8'));
  }

  // 4. Execute all operations on a temporary Editor instance.
  const beforeDoc = api.parse(beforeXml);
  const editor = api.createEditor(beforeDoc, { historyLimit: 0 });
  let candidateDoc;
  let applied;
  try {
    const execResult = executeCliOperations(editor, parsedOps.operations, { diagramId, diagramKey });
    candidateDoc = execResult.state;
    applied = execResult.applied;
  } catch (error) {
    const diagnostic = error instanceof BpmnError
      ? error.diagnostic
      : {
          code: 'apply-failed',
          severity: 'error',
          message: error instanceof Error ? error.message : String(error),
        };
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        revision: beforeRevision,
        diagnostics: [diagnostic],
      },
    };
  } finally {
    editor.dispose();
  }

  // 5. Optional layout: preserve existing DI by default; regenerate only when explicitly requested.
  if (applyLayout) {
    const layoutOptions = {};
    if (direction !== undefined) layoutOptions.direction = direction;
    if (regenerateRootId !== undefined) {
      layoutOptions.rootId = regenerateRootId;
      layoutOptions.regenerate = true;
    }
    try {
      candidateDoc = api.layout(candidateDoc, layoutOptions);
    } catch (error) {
      const diagnostic = error instanceof BpmnError
        ? error.diagnostic
        : {
            code: 'layout-failed',
            severity: 'error',
            message: error instanceof Error ? error.message : String(error),
          };
      return {
        exitCode: 1,
        output: {
          ok: false,
          file: filePath,
          revision: beforeRevision,
          diagnostics: [diagnostic],
        },
      };
    }
  }

  // 6. Stringify and re-parse before validation and atomic commit.
  const nextXml = api.stringify(candidateDoc);
  const reparsed = api.parse(nextXml);

  // 7. Run shared validation policy (strict treats warnings as failures).
  const validation = await runValidation(api, reparsed, {
    preset,
    strict,
    semantics,
    diagram,
    appearance,
    schema,
    viewConfig,
  });

  if (!validation.ok) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        revision: beforeRevision,
        applied,
        validation,
        diagnostics: validation.diagnostics,
      },
    };
  }

  const diff = api.diffDetailed(beforeDoc, reparsed);
  const targetFile = outputPath ?? filePath;

  // 8. Commit atomically only after operations, re-parse, and validation all pass.
  let afterRevision;
  if (dryRun) {
    afterRevision = computeRevision(nextXml);
  } else {
    const written = await atomicWriteText(targetFile, nextXml);
    afterRevision = written.revision;
  }

  return {
    exitCode: 0,
    output: {
      ok: true,
      file: filePath,
      targetFile,
      dryRun,
      beforeRevision,
      revision: afterRevision,
      changed: afterRevision !== beforeRevision,
      applied,
      layout: {
        applied: applyLayout,
        regenerated: regenerateRootId !== undefined,
        ...(regenerateRootId !== undefined ? { rootId: regenerateRootId } : {}),
        ...(direction !== undefined ? { direction } : {}),
      },
      diff: {
        added: diff.added,
        removed: diff.removed,
        semanticCount: diff.semantic.length,
        geometryCount: diff.geometry.length,
      },
      validation,
    },
  };
}
