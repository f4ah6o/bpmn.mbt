import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cliBin = join(root, 'dist', 'cli', 'bpmn.mjs');

function runCli(args, { cwd = root } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [cliBin, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: error.status ?? 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'bpmn-node-cli-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Node CLI (M1A)', () => {
  it('supports --help, --version, and returns exit code 2 on invalid usage', () => {
    const help = runCli(['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage: bpmn /);

    const version = runCli(['--version']);
    assert.equal(version.status, 0);
    assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+/);

    const empty = runCli([]);
    assert.equal(empty.status, 2);

    const unknown = runCli(['does-not-exist']);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /Unknown command/);
  });

  it('reports CLI capabilities in JSON and text formats', () => {
    const res = runCli(['capabilities', '--json']);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.ok, true);
    assert.equal(data.cli, 'bpmn');
    assert.equal(data.package, '@f12o/bpmn');
    assert.equal(data.sourceOfTruth, 'bpmn');
    assert.deepEqual(data.engines, ['js', 'wasm']);
    assert.equal(data.revision.algorithm, 'sha256');
    assert.equal(data.validation.strictTreatsWarningsAsErrors, true);
    assert.equal(data.commands.init.available, true);
    assert.equal(data.commands.inspect.includesRevision, true);
    assert.equal(data.commands.lint.available, true);
    assert.equal(data.commands.schema.available, true);
    assert.ok(data.operations.commandCount >= 35);
    assert.equal(data.operations.editorMethodCount, 4);

    const text = runCli(['capabilities']);
    assert.equal(text.status, 0);
    assert.match(text.stdout, /bpmn \(@f12o\/bpmn@/);
  });

  it('exposes explicit CliOperation schema distinguishing Command[] and Editor methods', () => {
    const allRes = runCli(['schema', 'commands']);
    assert.equal(allRes.status, 0);
    const all = JSON.parse(allRes.stdout);
    assert.equal(all.ok, true);
    assert.equal(all.format, 'CliOperation');
    assert.equal(all.counts.total, all.counts.command + all.counts.editorMethod);
    assert.ok(all.counts.command >= 35);
    assert.equal(all.counts.editorMethod, 4);
    assert.equal(all.jsonSchema.type, 'array');
    assert.equal(all.jsonSchema.items.oneOf.length, all.counts.total);

    const cmdOnly = JSON.parse(runCli(['schema', 'commands', '--kind', 'command']).stdout);
    assert.equal(cmdOnly.counts.editorMethod, 0);
    assert.ok(cmdOnly.operations.every((op) => op.kind === 'command' && op.executor === 'Editor.applyBatch'));

    const methodOnly = JSON.parse(runCli(['schema', 'commands', '--kind', 'editorMethod']).stdout);
    assert.equal(methodOnly.counts.command, 0);
    assert.deepEqual(
      methodOnly.operations.map((op) => op.type),
      ['editor.moveSelection', 'editor.moveTaskGrowingSubprocess', 'editor.moveTaskToLane', 'editor.arrangeSelection'],
    );
    assert.ok(methodOnly.operations.every((op) => op.kind === 'editorMethod' && op.executor.startsWith('Editor.')));

    const single = JSON.parse(runCli(['schema', 'commands', '--name', 'editor.moveTaskToLane']).stdout);
    assert.equal(single.operations.length, 1);
    assert.equal(single.operations[0].kind, 'editorMethod');

    const missing = runCli(['schema', 'commands', '--name', 'noSuchOp']);
    assert.equal(missing.status, 1);
    assert.equal(JSON.parse(missing.stdout).diagnostics[0].code, 'unknown-operation');
  });

  it('initializes valid process and collaboration BPMN files without overwriting by default', () => {
    withTempDir((dir) => {
      const procFile = join(dir, 'order.bpmn');
      const initRes = runCli(['init', procFile, '--name', 'Order Flow']);
      assert.equal(initRes.status, 0);
      const initData = JSON.parse(initRes.stdout);
      assert.equal(initData.ok, true);
      assert.equal(initData.kind, 'process');
      assert.match(initData.revision, /^sha256:[0-9a-f]{64}$/);
      assert.ok(initData.diagramIds.length >= 1);

      const originalBytes = readFileSync(procFile);
      const dupRes = runCli(['init', procFile, '--name', 'Other']);
      assert.equal(dupRes.status, 1);
      assert.equal(JSON.parse(dupRes.stdout).diagnostics[0].code, 'file-exists');
      assert.deepEqual(readFileSync(procFile), originalBytes);

      const forceRes = runCli(['init', procFile, '--collaboration', '--name', 'Updated Pool', '--direction', 'TB', '--force']);
      assert.equal(forceRes.status, 0);
      const forceData = JSON.parse(forceRes.stdout);
      assert.equal(forceData.kind, 'collaboration');
      assert.notEqual(forceData.revision, initData.revision);

      const lintRes = runCli(['lint', procFile, '--semantics', '--diagram', '--schema', '--strict']);
      assert.equal(lintRes.status, 0, lintRes.stdout + lintRes.stderr);
      const lintData = JSON.parse(lintRes.stdout);
      assert.equal(lintData.ok, true);
      assert.equal(lintData.revision, forceData.revision);
    });
  });

  it('inspects BPMN models with deterministic revision using public model and drawDetailed APIs', () => {
    const fixture = join(root, 'compat', 'fixtures', 'lane-transfer.bpmn');
    const summaryRes = runCli(['inspect', fixture, '--summary']);
    assert.equal(summaryRes.status, 0);
    const summary = JSON.parse(summaryRes.stdout);
    assert.equal(summary.ok, true);
    assert.match(summary.revision, /^sha256:[0-9a-f]{64}$/);
    assert.ok(summary.counts.lanes >= 2);
    assert.ok(summary.counts.nodes >= 1);
    assert.ok(summary.nodes.some((n) => n.laneId !== null && n.di?.diKey));

    const fullRes = runCli(['inspect', fixture, '--full']);
    assert.equal(fullRes.status, 0);
    const full = JSON.parse(fullRes.stdout);
    assert.equal(full.revision, summary.revision);
    assert.ok(Array.isArray(full.model.elements));
    assert.ok(Array.isArray(full.diagrams));
    assert.ok(full.diagrams.length >= 1);

    withTempDir((dir) => {
      const copyPath = join(dir, 'copy.bpmn');
      const xml = readFileSync(fixture, 'utf8');
      writeFileSync(copyPath, xml);
      const rev1 = JSON.parse(runCli(['inspect', copyPath, '--summary']).stdout).revision;
      assert.equal(rev1, summary.revision);
      writeFileSync(copyPath, `${xml}\n`);
      const rev2 = JSON.parse(runCli(['inspect', copyPath, '--summary']).stdout).revision;
      assert.notEqual(rev2, rev1);
    });
  });

  it('enforces shared validation policy where --strict treats warnings as failures', () => {
    withTempDir((dir) => {
      const warnFixture = join(root, 'compat', 'fixtures', 'lint.bpmn');
      const nonStrict = runCli(['lint', warnFixture, 'recommended']);
      const nonStrictData = JSON.parse(nonStrict.stdout);
      assert.ok(nonStrictData.diagnostics.length > 0);

      const warnOnlyPath = join(dir, 'warn-only.bpmn');
      assert.equal(runCli(['init', warnOnlyPath]).status, 0);
      const baseXml = readFileSync(warnOnlyPath, 'utf8');
      const withWarning = baseXml.replace('<process ', '<message id="UnusedMsg" name="Unused"/>\n  <process ');
      writeFileSync(warnOnlyPath, withWarning);

      const loose = runCli(['lint', warnOnlyPath, '--preset', 'recommended']);
      const looseData = JSON.parse(loose.stdout);
      assert.equal(looseData.counts.error, 0);
      assert.ok(looseData.counts.warning > 0, `Expected warning(s), got: ${loose.stdout}`);
      assert.equal(loose.status, 0);
      assert.equal(looseData.ok, true);

      const strict = runCli(['lint', warnOnlyPath, '--preset', 'recommended', '--strict']);
      const strictData = JSON.parse(strict.stdout);
      assert.equal(strict.status, 1);
      assert.equal(strictData.ok, false);
      assert.equal(strictData.strict, true);
    });
  });

  it('produces matching results across js and wasm engines', () => {
    const fixture = join(root, 'compat', 'fixtures', 'intake.bpmn');
    const jsInspect = JSON.parse(runCli(['--engine', 'js', 'inspect', fixture, '--summary']).stdout);
    const wasmInspect = JSON.parse(runCli(['--engine', 'wasm', 'inspect', fixture, '--summary']).stdout);
    assert.deepEqual(wasmInspect, jsInspect);

    const jsLint = JSON.parse(runCli(['--engine', 'js', 'lint', fixture, '--semantics']).stdout);
    const wasmLint = JSON.parse(runCli(['--engine', 'wasm', 'lint', fixture, '--semantics']).stdout);
    assert.deepEqual(wasmLint, jsLint);
  });
});
