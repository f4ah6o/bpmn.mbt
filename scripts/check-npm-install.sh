#!/usr/bin/env bash
# Install either an absolute tarball path or an exact registry version in isolation.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
project=$(mktemp -d)
trap 'rm -rf "$project"' EXIT
cd "$project"
echo '{"private":true,"type":"module"}' > package.json
npm install --registry=https://registry.npmjs.org --cache "$project/cache" --ignore-scripts --no-audit --no-fund "$1"

cat > smoke.mjs <<'JS'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bpmn } from '@f12o/bpmn';
import { modelType } from '@f12o/bpmn/catalog';
import { evaluateExpressions } from '@f12o/bpmn/expressions';
import { validateImports } from '@f12o/bpmn/imports';
import { loadBpmn } from '@f12o/bpmn/wasm';

const bytes = await readFile(new URL(import.meta.resolve('@f12o/bpmn/core.wasm')));
const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><process id="P"/></definitions>';
assert.equal(modelType("process").kind, "tProcess");
assert.deepEqual(validateImports(xml), []);
assert.deepEqual(evaluateExpressions({ xml }, {}), []);
for (const api of [bpmn, await loadBpmn(bytes)]) {
  assert.deepEqual(api.compareViews({xml}, {xml}).changes, []);
  const invalid = xml.replace('<process id="P"/>', '<process id="P"><task id="T"/><startEvent id="S"/><sequenceFlow id="F" sourceRef="T" targetRef="S"/></process>');
  assert.ok(api.validateSemantics(api.parse(invalid)).some(d => d.code === 'start-incoming'));
  assert.deepEqual(api.validateDiagram(api.parse(xml)), []);
  assert.deepEqual(api.validateAppearance(api.parse(xml)), []);
  const saved = api.stringify(api.parse(xml));
  const reopened = api.parse(saved);
  assert.ok(reopened.model.elements.some(element => element.id === 'P' && element.tag === 'process'));
}
JS
node smoke.mjs

cat > cli-smoke.mjs <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const bin = './node_modules/.bin/bpmn';
const run = (args, expectStatus = 0, input = undefined) => {
  try {
    const stdout = execFileSync(bin, args, {
      encoding: 'utf8',
      input,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    assert.equal(expectStatus, 0, `Expected exit ${expectStatus} for ${args.join(' ')}`);
    return stdout;
  } catch (error) {
    assert.equal(error.status, expectStatus, `Unexpected exit ${error.status} for ${args.join(' ')}: ${error.stderr}`);
    return error.stdout ?? '';
  }
};

const help = run(['--help']);
assert.match(help, /Usage: bpmn /);

const caps = JSON.parse(run(['capabilities', '--json']));
assert.equal(caps.ok, true);
assert.equal(caps.cli, 'bpmn');
assert.equal(caps.commands.open.available, true);
assert.equal(caps.commands.query.available, true);
assert.match(readFileSync('./node_modules/@f12o/bpmn/skills/bpmn/SKILL.md', 'utf8'), /--expect-revision/);
assert.equal(caps.validation.strictTreatsWarningsAsErrors, true);
assert.equal(caps.commands.inspect.includesRevision, true);
assert.equal(caps.commands.apply.supportsExpectRevision, true);
assert.equal(caps.commands.diff.supportsSummary, true);

const schema = JSON.parse(run(['schema', 'commands']));
assert.equal(schema.ok, true);
assert.ok(schema.counts.command >= 35);
assert.equal(schema.counts.editorMethod, 4);

const initOut = JSON.parse(run(['init', 'sample.bpmn']));
assert.equal(initOut.ok, true);
assert.match(initOut.revision, /^sha256:[0-9a-f]{64}$/);

const context = JSON.parse(run(['query', 'sample.bpmn', '--id', 'Task_1', '--depth', '1']));
assert.equal(context.revision, initOut.revision);
assert.equal(context.flows.length, 2);
const { startWorkbench } = await import('./node_modules/@f12o/bpmn/dist/cli/commands/open.mjs');
const { bpmn } = await import('@f12o/bpmn');
const { url, server } = await startWorkbench(bpmn, 'sample.bpmn');
try {
  const index = await (await fetch(url)).text();
  const assets = [...index.matchAll(/(?:src|href)="([.][/]assets[/][^"]+)"/g)];
  assert.ok(assets.length >= 2);
  for (const [, path] of assets) {
    const response = await fetch(new URL(path, url));
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
} finally {
  server.close();
}

// Non-overwrite by default
const initDup = JSON.parse(run(['init', 'sample.bpmn'], 1));
assert.equal(initDup.ok, false);
assert.equal(initDup.diagnostics[0].code, 'file-exists');

const inspectOut = JSON.parse(run(['inspect', 'sample.bpmn', '--summary']));
assert.equal(inspectOut.ok, true);
assert.equal(inspectOut.revision, initOut.revision);
assert.ok(inspectOut.nodes.some((n) => n.id === 'Task_1'));

// Keep before copy for diff --summary
copyFileSync('sample.bpmn', 'before.bpmn');

// Apply with --expect-revision and --layout (preserving existing DI)
const applyOut = JSON.parse(run(
  ['apply', 'sample.bpmn', '--ops', '-', '--expect-revision', initOut.revision, '--layout', '--preset', 'recommended', '--strict'],
  0,
  JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Review Request' }]),
));
assert.equal(applyOut.ok, true);
assert.equal(applyOut.beforeRevision, initOut.revision);
assert.notEqual(applyOut.revision, initOut.revision);

// Stale --expect-revision must fail without modifying bytes
const bytesAfterFirstApply = readFileSync('sample.bpmn');
const conflictOut = JSON.parse(run(
  ['apply', 'sample.bpmn', '--ops', '-', '--expect-revision', initOut.revision],
  1,
  JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Should Fail' }]),
));
assert.equal(conflictOut.ok, false);
assert.equal(conflictOut.diagnostics[0].code, 'revision-mismatch');
assert.deepEqual(readFileSync('sample.bpmn'), bytesAfterFirstApply);

// diff --summary detects rename
const diffSummary = JSON.parse(run(['diff', 'before.bpmn', 'sample.bpmn', '--summary']));
assert.equal(diffSummary.ok, true);
assert.equal(diffSummary.changed, true);
assert.ok(diffSummary.semantic.some((c) => c.id === 'Task_1' && c.property === '@name' && c.after === 'Review Request'));

const lintStrict = JSON.parse(run(['lint', 'sample.bpmn', '--semantics', '--diagram', '--strict']));
assert.equal(lintStrict.ok, true);
assert.equal(lintStrict.revision, applyOut.revision);

// Wasm engine smoke
const inspectWasm = JSON.parse(run(['--engine', 'wasm', 'inspect', 'sample.bpmn', '--summary']));
assert.equal(inspectWasm.revision, applyOut.revision);

// Warning-only file passes non-strict and fails under --strict
const baseXml = readFileSync('sample.bpmn', 'utf8');
writeFileSync('warn.bpmn', baseXml.replace('<process ', '<message id="UnusedMsg" name="Unused"/>\n  <process '));
const warnNonStrict = JSON.parse(run(['lint', 'warn.bpmn', '--preset', 'recommended']));
assert.equal(warnNonStrict.counts.error, 0);
assert.ok(warnNonStrict.counts.warning > 0);
assert.equal(warnNonStrict.ok, true);
const warnStrict = JSON.parse(run(['lint', 'warn.bpmn', '--preset', 'recommended', '--strict'], 1));
assert.equal(warnStrict.ok, false);

// M1C smoke: render, diff --format svg, fmt, normalize, compare, layout
const svgOut = run(['render', 'sample.bpmn', '--animation', 'interactive']);
assert.match(svgOut, /<svg[\s>]/);
const diffSvg = run(['diff', 'before.bpmn', 'sample.bpmn', '--format', 'svg']);
assert.match(diffSvg, /<svg[\s>]/);
const fmtOut = JSON.parse(run(['fmt', 'sample.bpmn', '--in-place']));
assert.equal(fmtOut.ok, true);
const normOut = run(['normalize', '--interoperable', 'sample.bpmn']);
assert.match(normOut, /<(?:bpmn:)?definitions/);
const cmpOut = JSON.parse(run(['compare', 'before.bpmn', 'sample.bpmn']));
assert.ok(cmpOut.metrics);
const layoutOut = JSON.parse(run(['layout', 'sample.bpmn', '--dry-run']));
assert.equal(layoutOut.ok, true);
assert.equal(layoutOut.layout.regenerated, false);
JS
node cli-smoke.mjs

cat > types.mts <<'TS'
import { bpmn, type BpmnApi } from '@f12o/bpmn';
import { loadBpmn } from '@f12o/bpmn/wasm';
import { validateModel, validateSchema, type SchemaResult } from '@f12o/bpmn/schema';
declare const bytes: ArrayBuffer;
const wasm: BpmnApi = await loadBpmn(bytes);
const serialized: string = wasm.stringify(bpmn.parse(''));
const validation: SchemaResult = await validateSchema({ xml: serialized });
const checked: boolean = (await validateModel(wasm, { xml: serialized })).checked;
TS
"$root/node_modules/.bin/tsc" --strict --noEmit --module nodenext --target esnext types.mts
