import { readBpmnSource } from '../io.mjs';
import { inspectDocument } from '../../shared/inspect.mjs';

export async function runInspect(api, args) {
  let filePath;
  let mode = 'summary';

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--summary') mode = 'summary';
    else if (arg === '--full') mode = 'full';
    else if (arg === '--format' && i + 1 < args.length) {
      mode = args[++i];
      if (!['summary', 'full'].includes(mode)) return { exitCode: 2, error: `Invalid --format "${mode}". Expected "summary" or "full".` };
    } else if (arg.startsWith('-')) return { exitCode: 2, error: `Unknown option for inspect: ${arg}` };
    else if (!filePath) filePath = arg;
    else return { exitCode: 2, error: `Unexpected argument for inspect: ${arg}` };
  }

  if (!filePath) return { exitCode: 2, error: 'Usage: bpmn inspect <file> [--summary|--full]' };

  const { xml, revision } = await readBpmnSource(filePath);
  const parsed = api.parse(xml);
  const editor = api.createEditor(parsed, { historyLimit: 0 });
  try {
    const output = inspectDocument(api, editor.state(), { detail: mode, file: filePath, revision });
    return { exitCode: 0, output };
  } finally {
    editor.dispose();
  }
}
