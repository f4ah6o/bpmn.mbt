import { atomicWriteText, readBpmnSource } from '../io.mjs';
import { computeRevision } from '../revision.mjs';

export async function runLayout(api, args) {
  let filePath;
  let regenerateRootId;
  let direction;
  let inPlace = false;
  let outputPath;
  let dryRun = false;
  let expectRevision;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--regenerate') {
      if (i + 1 >= args.length || args[i + 1].startsWith('-')) {
        return { exitCode: 2, error: '--regenerate requires a ROOT_ID argument.' };
      }
      regenerateRootId = args[++i];
    } else if (arg === '--direction' && i + 1 < args.length) {
      direction = args[++i];
      if (!['LR', 'RL', 'TB', 'BT'].includes(direction)) {
        return { exitCode: 2, error: `Invalid --direction "${direction}". Expected LR, RL, TB, or BT.` };
      }
    } else if (arg === '-i' || arg === '--in-place') {
      inPlace = true;
    } else if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputPath = args[++i];
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--expect-revision' && i + 1 < args.length) {
      expectRevision = args[++i];
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for layout: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for layout: ${arg}` };
    }
  }

  if (!filePath) {
    return {
      exitCode: 2,
      error: 'Usage: bpmn layout <file> [--regenerate ROOT_ID] [--direction LR|RL|TB|BT] [--expect-revision REV] [-i|--in-place|-o FILE] [--dry-run]',
    };
  }

  const { xml: beforeXml, revision: beforeRevision } = await readBpmnSource(filePath);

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

  const beforeDoc = api.parse(beforeXml);
  const layoutOptions = {};
  if (direction !== undefined) layoutOptions.direction = direction;
  if (regenerateRootId !== undefined) {
    layoutOptions.rootId = regenerateRootId;
    layoutOptions.regenerate = true;
  }

  const laidOut = api.layout(beforeDoc, layoutOptions);
  const nextXml = api.stringify(laidOut);
  const reparsed = api.parse(nextXml);
  const diff = api.diffDetailed(beforeDoc, reparsed);
  const afterRevision = computeRevision(nextXml);

  if (inPlace || outputPath || dryRun) {
    const targetFile = outputPath ?? filePath;
    if (!dryRun) {
      await atomicWriteText(targetFile, nextXml);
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
        layout: {
          regenerated: regenerateRootId !== undefined,
          ...(regenerateRootId !== undefined ? { rootId: regenerateRootId } : {}),
          ...(direction !== undefined ? { direction } : {}),
        },
        diff: {
          geometryCount: diff.geometry.length,
        },
      },
    };
  }

  return { exitCode: 0, text: nextXml };
}
