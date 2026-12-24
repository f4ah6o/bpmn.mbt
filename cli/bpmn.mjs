#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BpmnError, loadRuntime } from './runtime.mjs';
import { runOpen } from './commands/open.mjs';
import { runQuery } from './commands/query.mjs';
import { runApply } from './commands/apply.mjs';
import { runCapabilities, readPackageVersion } from './commands/capabilities.mjs';
import { runCompare } from './commands/compare.mjs';
import { runDiff } from './commands/diff.mjs';
import { runFmt } from './commands/fmt.mjs';
import { runInit } from './commands/init.mjs';
import { runInspect } from './commands/inspect.mjs';
import { runLayout } from './commands/layout.mjs';
import { runLint } from './commands/lint.mjs';
import { runRender } from './commands/render.mjs';
import { runSchema } from './commands/schema.mjs';

const HELP_TEXT = `Usage: bpmn [--engine js|wasm] COMMAND [OPTIONS]

Commands:
  bpmn init <file> [--collaboration] [--process-id ID] [--name NAME]
                   [--direction LR|RL|TB|BT] [--force]
  bpmn open <file.bpmn> [--no-browser]
  bpmn query <file> [--id ID] [--type TAG] [--lane ID] [--name TEXT] [--depth N] [--limit N]
  bpmn inspect <file> [--summary|--full]
  bpmn apply <file> [--ops FILE|-] [--expect-revision REV]
                   [-i|--in-place|-o FILE] [--force] [--dry-run]
                   [--layout] [--regenerate ROOT_ID] [--direction LR|RL|TB|BT]
                   [--diagram-id ID|--diagram-key KEY]
                   [--preset recommended|correctness|business-flow|none]
                   [--view-config FILE] [--semantics|--no-semantics]
                   [--diagram|--no-diagram] [--appearance] [--schema] [--all]
                   [--strict]
  bpmn layout <file> [--regenerate ROOT_ID] [--direction LR|RL|TB|BT]
                   [--expect-revision REV] [-i|--in-place|-o FILE] [--dry-run]
  bpmn render <file> [DIAGRAM_ID] [--profile business-flow [--view-config FILE] [--strict]]
                   [--animation static|autoplay|interactive]
                   [--kind expand-collapse|process-playback|path-highlight|diff|semantic-zoom|guided-tour]
                   [--expand ID] [--collapse-all] [--expand-depth N]
                   [--collapse-lane ID] [--collapse-pool ID]
                   [--focus-lane ID] [--focus-element ID] [--dim-others] [--collapse-others]
                   [--playback] [--scenario FILE] [--metadata FILE] [--tour FILE]
                   [--semantic-zoom] [--duration MS] [--speed N]
                   [--repeat|--no-repeat] [--reduced-motion] [--no-links] [-o FILE]
  bpmn diff <before> <after> [--summary|--di-identity|--xml|--format json|svg]
                   [--animation static|autoplay|interactive] [--duration MS]
                   [--speed N] [--repeat|--no-repeat] [--reduced-motion] [-o FILE]
  bpmn compare <as-is> <to-be> [--as-is-config FILE] [--to-be-config FILE]
                   [--mapping FILE] [--effort FILE] [--monthly-volume N]
                   [--hourly-rate N] [--currency CODE] [--format json|md|svg]
                   [--no-label-match] [-o FILE]
  bpmn fmt <file> [--profile business-flow [--view-config FILE] [--strict]]
                   [--interoperable] [--check|-i|--in-place|-o FILE]
                   [--expect-revision REV]
  bpmn normalize [--interoperable] [-i|--in-place|-o FILE] [--expect-revision REV] <file>
  bpmn lint <file> [recommended|correctness]
                   [--preset recommended|correctness|business-flow|none]
                   [--view-config FILE] [--semantics] [--diagram]
                   [--appearance] [--schema] [--all] [--strict]
  bpmn schema commands [--kind all|command|editorMethod] [--name TYPE]
  bpmn capabilities [--json]

Global options:
  --engine js|wasm   Select execution engine (default: js)
  -h, --help         Show this help text
  -v, --version      Show CLI version

Exit codes:
  0  Success
  1  Validation, lint, or execution error
  2  Invalid CLI usage`;

function writeJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function writeError(message, diagnostic) {
  if (diagnostic) {
    process.stderr.write(`${JSON.stringify(diagnostic)}\n`);
  } else {
    process.stderr.write(`${message}\n`);
  }
}

export async function runCli(argv) {
  let engine = 'js';
  const rest = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--engine' && i + 1 < argv.length && rest.length === 0) {
      engine = argv[++i];
    } else if (arg.startsWith('--engine=') && rest.length === 0) {
      engine = arg.slice('--engine='.length);
    } else {
      rest.push(arg);
    }
  }

  if (rest.length === 0 || rest[0] === '--help' || rest[0] === '-h') {
    process.stdout.write(`${HELP_TEXT}\n`);
    return rest.length === 0 ? 2 : 0;
  }

  if (rest[0] === '--version' || rest[0] === '-v') {
    const version = await readPackageVersion();
    process.stdout.write(`${version}\n`);
    return 0;
  }

  const [command, ...cmdArgs] = rest;

  if (cmdArgs.includes('--help') || cmdArgs.includes('-h')) {
    process.stdout.write(`${HELP_TEXT}\n`);
    return 0;
  }

  let result;
  if (command === 'schema') {
    result = await runSchema(cmdArgs);
  } else if (command === 'capabilities') {
    result = await runCapabilities(cmdArgs);
  } else if (['open', 'query', 'init', 'inspect', 'apply', 'layout', 'render', 'diff', 'compare', 'fmt', 'normalize', 'lint'].includes(command)) {
    const { api } = await loadRuntime(engine);
    if (command === 'open') result = await runOpen(api, cmdArgs);
    else if (command === 'query') result = await runQuery(api, cmdArgs);
    else if (command === 'init') result = await runInit(api, cmdArgs);
    else if (command === 'inspect') result = await runInspect(api, cmdArgs);
    else if (command === 'apply') result = await runApply(api, cmdArgs);
    else if (command === 'layout') result = await runLayout(api, cmdArgs);
    else if (command === 'render') result = await runRender(api, cmdArgs);
    else if (command === 'diff') result = await runDiff(api, cmdArgs);
    else if (command === 'compare') result = await runCompare(api, cmdArgs);
    else if (command === 'fmt') result = await runFmt(api, cmdArgs, { commandName: 'fmt' });
    else if (command === 'normalize') result = await runFmt(api, cmdArgs, { commandName: 'normalize' });
    else if (command === 'lint') result = await runLint(api, cmdArgs);
  } else {
    writeError(`Unknown command "${command}".\n\n${HELP_TEXT}`);
    return 2;
  }

  if (result.error) {
    writeError(result.error);
  }
  if (result.output !== undefined) {
    writeJson(result.output);
  } else if (result.text !== undefined) {
    process.stdout.write(`${result.text}\n`);
  }
  return result.exitCode;
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  try {
    const exitCode = await runCli(process.argv.slice(2));
    process.exitCode = exitCode;
  } catch (error) {
    if (error instanceof BpmnError) {
      writeError(error.message, error.diagnostic);
      process.exitCode = 1;
    } else if (error instanceof RangeError) {
      writeError(error.message);
      process.exitCode = 2;
    } else {
      const diagnostic = {
        code: error?.code ?? 'cli-error',
        severity: 'error',
        message: error instanceof Error ? error.message : String(error),
      };
      writeError(diagnostic.message, diagnostic);
      process.exitCode = 1;
    }
  }
}
