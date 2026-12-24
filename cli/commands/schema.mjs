import { getCliOperationsSchema } from '../operations.mjs';

export async function runSchema(args) {
  const topic = args[0];
  if (topic !== 'commands') {
    return {
      exitCode: 2,
      error: 'Usage: bpmn schema commands [--kind all|command|editorMethod] [--name TYPE]',
    };
  }

  let kind = 'all';
  let name;

  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--kind' && i + 1 < args.length) {
      kind = args[++i];
      if (!['all', 'command', 'editorMethod'].includes(kind)) {
        return { exitCode: 2, error: `Invalid --kind "${kind}". Expected "all", "command", or "editorMethod".` };
      }
    } else if (arg === '--name' && i + 1 < args.length) {
      name = args[++i];
    } else if (arg === '--format' && i + 1 < args.length) {
      const fmt = args[++i];
      if (fmt !== 'json') {
        return { exitCode: 2, error: `Unsupported --format "${fmt}". Expected "json".` };
      }
    } else {
      return { exitCode: 2, error: `Unknown option for schema commands: ${arg}` };
    }
  }

  const schema = getCliOperationsSchema({ kind, name });
  if (name !== undefined && schema.operations.length === 0) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        diagnostics: [{
          code: 'unknown-operation',
          severity: 'error',
          message: `Unknown CliOperation "${name}".`,
        }],
      },
    };
  }

  return {
    exitCode: 0,
    output: {
      ok: true,
      ...schema,
    },
  };
}
