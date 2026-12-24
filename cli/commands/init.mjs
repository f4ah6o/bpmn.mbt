import { atomicWriteText, fileExists } from '../io.mjs';
import { runValidation } from '../validation.mjs';
import { buildInitialBpmnXml } from '../../shared/init.mjs';

export async function runInit(api, args) {
  let filePath;
  let collaboration = false;
  let processId = 'Process_1';
  let name;
  let targetNamespace = 'https://example.com/bpmn';
  let direction = 'LR';
  let force = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--collaboration') collaboration = true;
    else if (arg === '--force') force = true;
    else if (arg === '--process-id' && i + 1 < args.length) processId = args[++i];
    else if (arg === '--name' && i + 1 < args.length) name = args[++i];
    else if (arg === '--namespace' && i + 1 < args.length) targetNamespace = args[++i];
    else if (arg === '--direction' && i + 1 < args.length) {
      direction = args[++i];
      if (!['LR', 'RL', 'TB', 'BT'].includes(direction)) {
        return { exitCode: 2, error: `Invalid --direction "${direction}". Expected LR, RL, TB, or BT.` };
      }
    } else if (arg.startsWith('-')) return { exitCode: 2, error: `Unknown option for init: ${arg}` };
    else if (!filePath) filePath = arg;
    else return { exitCode: 2, error: `Unexpected argument for init: ${arg}` };
  }

  if (!filePath) {
    return { exitCode: 2, error: 'Usage: bpmn init <file> [--collaboration] [--process-id ID] [--name NAME] [--direction LR|RL|TB|BT] [--force]' };
  }

  if (!force && (await fileExists(filePath))) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        diagnostics: [{ code: 'file-exists', severity: 'error', message: `Refusing to overwrite existing file "${filePath}". Pass --force to overwrite.` }],
      },
    };
  }

  const rawXml = buildInitialBpmnXml({ collaboration, processId, name, targetNamespace });
  const parsed = api.parse(rawXml);
  const laidOut = api.layout(parsed, { direction });
  const finalXml = api.stringify(laidOut);
  const verified = api.parse(finalXml);
  const validation = await runValidation(api, verified, { preset: 'recommended', semantics: true, diagram: true, strict: true });

  if (!validation.ok) {
    return { exitCode: 1, output: { ok: false, file: filePath, diagnostics: validation.diagnostics } };
  }

  const { revision } = await atomicWriteText(filePath, finalXml);
  return {
    exitCode: 0,
    output: { ok: true, file: filePath, revision, kind: collaboration ? 'collaboration' : 'process', processId, diagramIds: verified.diagramIds },
  };
}
