import { readFile } from 'node:fs/promises';
import { COMMAND_OPERATIONS, EDITOR_METHOD_OPERATIONS } from '../operations.mjs';
import { REVISION_ALGORITHM } from '../revision.mjs';
import { hasSchemaPeer } from '../runtime.mjs';
import { VALID_PRESETS } from '../validation.mjs';

export async function readPackageVersion() {
  for (const rel of ['../../package.json', '../../../package.json']) {
    try {
      const pkg = JSON.parse(await readFile(new URL(rel, import.meta.url), 'utf8'));
      if (pkg?.name === '@f12o/bpmn' && typeof pkg.version === 'string') {
        return pkg.version;
      }
    } catch {
      // Try next relative location
    }
  }
  return '0.0.0';
}

export async function runCapabilities(args) {
  let json = false;
  for (const arg of args) {
    if (arg === '--json') {
      json = true;
    } else {
      return { exitCode: 2, error: `Unknown option for capabilities: ${arg}` };
    }
  }

  const [version, schemaPeer] = await Promise.all([readPackageVersion(), hasSchemaPeer()]);

  const payload = {
    ok: true,
    cli: 'bpmn',
    package: '@f12o/bpmn',
    version,
    sourceOfTruth: 'bpmn',
    engines: ['js', 'wasm'],
    defaultEngine: 'js',
    revision: {
      algorithm: REVISION_ALGORITHM,
      format: `${REVISION_ALGORITHM}:<hex>`,
    },
    validation: {
      presets: VALID_PRESETS,
      strictTreatsWarningsAsErrors: true,
      optionalPeers: {
        'xmllint-wasm': schemaPeer,
      },
    },
    commands: {
      init: {
        available: true,
        options: ['--collaboration', '--process-id', '--name', '--namespace', '--direction', '--force'],
      },
      inspect: {
        available: true,
        options: ['--summary', '--full', '--format'],
        includesRevision: true,
      },
      apply: {
        available: true,
        options: [
          '--ops', '--expect-revision', '-i', '--in-place', '-o', '--output', '--force', '--dry-run',
          '--layout', '--regenerate', '--direction', '--diagram-id', '--diagram-key',
          '--preset', '--profile', '--view-config', '--semantics', '--no-semantics',
          '--diagram', '--no-diagram', '--appearance', '--schema', '--all', '--strict',
        ],
        atomicWrite: true,
        supportsExpectRevision: true,
        preservesExistingDiByDefault: true,
      },
      diff: {
        available: true,
        options: ['--summary', '--di-identity', '--xml', '--format'],
        supportsSummary: true,
      },
      lint: {
        available: true,
        options: ['--preset', '--profile', '--view-config', '--semantics', '--diagram', '--appearance', '--schema', '--all', '--strict', '--format'],
      },
      schema: {
        available: true,
        subcommands: ['commands'],
        options: ['--kind', '--name', '--format'],
      },
      capabilities: {
        available: true,
        options: ['--json'],
      },
    },
    operations: {
      commandCount: COMMAND_OPERATIONS.length,
      editorMethodCount: EDITOR_METHOD_OPERATIONS.length,
      totalCount: COMMAND_OPERATIONS.length + EDITOR_METHOD_OPERATIONS.length,
    },
  };

  if (json) {
    return { exitCode: 0, output: payload };
  }

  const lines = [
    `bpmn (${payload.package}@${payload.version})`,
    `engines: ${payload.engines.join(', ')} (default: ${payload.defaultEngine})`,
    `revision: ${payload.revision.format}`,
    `commands: ${Object.keys(payload.commands).join(', ')}`,
    `operations: ${payload.operations.commandCount} commands + ${payload.operations.editorMethodCount} editor methods`,
    `xmllint-wasm: ${schemaPeer ? 'available' : 'not installed'}`,
  ];
  return { exitCode: 0, text: lines.join('\n') };
}
