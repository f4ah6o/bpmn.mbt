import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { atomicWriteText } from '../dist/cli/io.mjs';

test('replacement retains file permissions', { skip: process.platform === 'win32' }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'a.bpmn');
  writeFileSync(path, 'a');
  for (const mode of [0o600, 0o640, 0o664]) {
    chmodSync(path, mode);
    await atomicWriteText(path, 'b');
    assert.equal(statSync(path).mode & 0o777, mode);
  }
});
