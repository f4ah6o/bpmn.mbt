import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { runApply } from '../dist/cli/commands/apply.mjs';
import { readBpmnSource } from '../dist/cli/io.mjs';

test('apply detects edits made after parsing and cleans up temporary files', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'a.bpmn');
  const ops = join(dir, 'ops.json');
  writeFileSync(ops, '[]');
  writeFileSync(path, '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><process id="P"/></definitions>');
  const { revision, xml } = await readBpmnSource(path);
  const changed = xml + '<!-- update -->';
  const api = { ...bpmn, diffDetailed(...args) {
    writeFileSync(path, changed);
    return bpmn.diffDetailed(...args);
  } };
  const result = await runApply(api, [path, '--ops', ops, '--expect-revision', revision, '--preset', 'none']);
  assert.equal(result.exitCode, 1);
  assert.equal(result.output.diagnostics[0].code, 'revision-mismatch');
  assert.equal(readFileSync(path, 'utf8'), changed);
  assert.deepEqual(readdirSync(dir).sort(), ['a.bpmn', 'ops.json']);
});
