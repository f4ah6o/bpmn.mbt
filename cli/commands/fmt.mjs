import { readFile } from 'node:fs/promises';
import { guardedWrite, revisionMismatch, readBpmnSource } from '../io.mjs';
import { computeRevision } from '../revision.mjs';
import { evaluateValidation } from '../validation.mjs';

export async function runFmt(api, args, { defaultInteroperable = false, commandName = 'fmt' } = {}) {
  let filePath;
  let profile;
  let viewConfigPath;
  let strict = false;
  let interoperable = defaultInteroperable;
  let preserveDocumentation;
  let inPlace = false;
  let outputPath;
  let checkOnly = false;
  let expectRevision;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--profile' && i + 1 < args.length) {
      profile = args[++i];
      if (profile !== 'business-flow') {
        return { exitCode: 2, error: `Unsupported --profile "${profile}" for ${commandName}. Expected "business-flow".` };
      }
    } else if (arg === '--view-config' && i + 1 < args.length) {
      viewConfigPath = args[++i];
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--interoperable') {
      interoperable = true;
    } else if (arg === '--preserve-documentation') {
      preserveDocumentation = true;
    } else if (arg === '--no-preserve-documentation') {
      preserveDocumentation = false;
    } else if (arg === '-i' || arg === '--in-place') {
      inPlace = true;
    } else if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputPath = args[++i];
    } else if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--expect-revision' && i + 1 < args.length) {
      expectRevision = args[++i];
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for ${commandName}: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for ${commandName}: ${arg}` };
    }
  }

  if (!filePath) {
    return {
      exitCode: 2,
      error: commandName === 'normalize'
        ? 'Usage: bpmn normalize [--interoperable] [-i|--in-place|-o FILE] [--expect-revision REV] <file>'
        : 'Usage: bpmn fmt <file> [--profile business-flow [--view-config FILE] [--strict]] [--interoperable] [--check|-i|-o FILE] [--expect-revision REV]',
    };
  }

  if (Number(checkOnly) + Number(inPlace) + Number(outputPath !== undefined) > 1) {
    return { exitCode: 2, error: 'Choose only one of --check, --in-place or --output.' };
  }
  if (profile && (inPlace || checkOnly)) {
    return { exitCode: 2, error: 'View output requires stdout or --output. Use --strict for validation.' };
  }

  const { xml: beforeXml, revision: beforeRevision } = await readBpmnSource(filePath);

  if (expectRevision !== undefined && expectRevision !== beforeRevision) {
    return revisionMismatch(filePath, expectRevision, beforeRevision);
  }

  const doc = api.parse(beforeXml);

  if (profile === 'business-flow') {
    const viewOptions = {};
    if (viewConfigPath) {
      viewOptions.config = JSON.parse(await readFile(viewConfigPath, 'utf8'));
    }
    if (strict) {
      const diagnostics = api.lintView(doc, viewOptions);
      const verdict = evaluateValidation(diagnostics, { strict: true });
      if (!verdict.ok) {
        return {
          exitCode: 1,
          output: {
            ok: false,
            file: filePath,
            revision: beforeRevision,
            profile,
            strict: true,
            counts: verdict.counts,
            diagnostics,
          },
        };
      }
    }
    const formatted = api.formatView(doc, viewOptions);
    if (outputPath) {
      const result = await guardedWrite(outputPath, `${JSON.stringify(formatted, null, 2)}\n`, filePath, expectRevision);
      if (result.exitCode) return result;
    }
    return { exitCode: 0, output: formatted };
  }

  const formattedXml = interoperable
    ? api.stringifyInteroperable(
        doc,
        preserveDocumentation === undefined ? undefined : { preserveDocumentation },
      )
    : api.stringify(doc);

  // Re-parse formatted XML to guarantee round-trip integrity before writing.
  api.parse(formattedXml);

  const afterRevision = computeRevision(formattedXml);
  const changed = afterRevision !== beforeRevision;

  if (checkOnly) {
    return {
      exitCode: changed ? 1 : 0,
      output: {
        ok: !changed,
        file: filePath,
        beforeRevision,
        revision: afterRevision,
        changed,
        interoperable,
      },
    };
  }

  if (inPlace || outputPath) {
    const targetFile = outputPath ?? filePath;
    const result = await guardedWrite(targetFile, formattedXml, filePath, expectRevision);
    if (result.exitCode) return result;
    return {
      exitCode: 0,
      output: {
        ok: true,
        file: filePath,
        targetFile,
        beforeRevision,
        revision: afterRevision,
        changed,
        interoperable,
      },
    };
  }

  return { exitCode: 0, text: formattedXml };
}
