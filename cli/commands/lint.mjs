import { readFile } from 'node:fs/promises';
import { readBpmnSource } from '../io.mjs';
import { VALID_PRESETS, runValidation } from '../validation.mjs';

export async function runLint(api, args) {
  let filePath;
  let preset = 'recommended';
  let presetSet = false;
  let strict = false;
  let semantics = false;
  let diagram = false;
  let appearance = false;
  let schema = false;
  let viewConfigPath;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--strict') {
      strict = true;
    } else if (arg === '--semantics') {
      semantics = true;
    } else if (arg === '--diagram') {
      diagram = true;
    } else if (arg === '--appearance') {
      appearance = true;
    } else if (arg === '--schema') {
      schema = true;
    } else if (arg === '--all') {
      semantics = true;
      diagram = true;
      appearance = true;
    } else if ((arg === '--preset' || arg === '--profile') && i + 1 < args.length) {
      preset = args[++i];
      presetSet = true;
    } else if (arg === '--view-config' && i + 1 < args.length) {
      viewConfigPath = args[++i];
    } else if (arg === '--format' && i + 1 < args.length) {
      const fmt = args[++i];
      if (fmt !== 'json') {
        return { exitCode: 2, error: `Unsupported --format "${fmt}" for lint. Expected "json".` };
      }
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for lint: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else if (!presetSet && ['recommended', 'correctness'].includes(arg)) {
      preset = arg;
      presetSet = true;
    } else {
      return { exitCode: 2, error: `Unexpected argument for lint: ${arg}` };
    }
  }

  if (!filePath) {
    return {
      exitCode: 2,
      error: 'Usage: bpmn lint <file> [recommended|correctness] [--preset recommended|correctness|business-flow|none] [--view-config FILE] [--semantics] [--diagram] [--appearance] [--schema] [--all] [--strict]',
    };
  }

  if (!VALID_PRESETS.includes(preset)) {
    return {
      exitCode: 2,
      error: `Invalid preset "${preset}". Expected one of: ${VALID_PRESETS.join(', ')}.`,
    };
  }

  let viewConfig;
  if (viewConfigPath) {
    viewConfig = JSON.parse(await readFile(viewConfigPath, 'utf8'));
  }

  const { xml, revision } = await readBpmnSource(filePath);
  const doc = api.parse(xml);
  const result = await runValidation(api, doc, {
    preset,
    strict,
    semantics,
    diagram,
    appearance,
    schema,
    viewConfig,
  });

  return {
    exitCode: result.ok ? 0 : 1,
    output: {
      file: filePath,
      revision,
      ...result,
    },
  };
}
