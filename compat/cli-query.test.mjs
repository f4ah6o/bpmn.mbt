import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bpmn } from '../dist/bindings/js.mjs';
import { runQuery } from '../dist/cli/commands/query.mjs';
import { runInit } from '../dist/cli/commands/init.mjs';

test('query bounds context and preserves revision and order', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'query-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'a.bpmn');
  const { output: init } = await runInit(bpmn, [file]);
  const query = (...flags) => runQuery(bpmn, [file, ...flags]);
  const { output } = await query('--type', 'task', '--depth', '1', '--limit', '2');
  assert.equal(output.revision, init.revision);
  assert.deepEqual(output.matches, ['Task_1']);
  assert.equal(output.truncated, true);
  assert.equal(output.nodes.length, 2);
  assert.equal(output.flows.length, 1);
  assert.deepEqual((await query('--name', 'START')).output.matches, ['StartEvent_1']);
  assert.equal((await query('--lane', 'Missing')).output.totalMatches, 0);
  assert.equal((await query('--depth', '11')).exitCode, 2);
});
