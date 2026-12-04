import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { validateBpmnWithJaxp } from './fixtures/validate-bpmn.mjs';

async function useJavaStub(t, commands) {
  const bin = await mkdtemp(join(tmpdir(), 'bpmn-java-stub-'));
  const path = process.env.PATH;
  t.after(async () => {
    if (path === undefined) delete process.env.PATH;
    else process.env.PATH = path;
    await rm(bin, { recursive: true, force: true });
  });
  await writeFile(join(bin, 'java'), `#!/bin/sh\n${commands}`, { mode: 0o700 });
  process.env.PATH = path ? bin + delimiter + path : bin;
}

for (const { language, diagnostic, versionRedirect } of [
  { language: 'English', diagnostic: 'Error: Could not find or load main class %s', versionRedirect: '>&2' },
  { language: 'Japanese', diagnostic: 'エラー: メイン・クラス%sを検出およびロードできませんでした', versionRedirect: '' },
]) {
  test(`Java source probe skips confirmed Java 8 with the ${language} launcher diagnostic`, async t => {
    await useJavaStub(t, `
      if [ "$1" = '-version' ]; then
        printf '%s\\n' 'openjdk version "1.8.0_452"' ${versionRedirect}
        exit 0
      fi
      printf '${diagnostic}\\n' "$1" >&2
      exit 1
    `);
    assert.equal(await validateBpmnWithJaxp('schema.xsd', 'input.bpmn'), 'Java source-file launch requires Java 11 or later.');
  });
}

for (const { name, version, versionExit = 0, probeExit = 1 } of [
  { name: 'failed version probe', version: 'java version "1.8.0_452"', versionExit: 2 },
  { name: 'unknown version', version: 'unknown Java version' },
  { name: 'malformed version', version: 'java version "10.0' },
  { name: 'modern version', version: 'openjdk version "21.0.13.1"' },
  { name: 'unexpected source probe exit', version: 'java version "1.8.0_452"', probeExit: 2 },
]) {
  test(`Java source probe preserves its original failure with ${name}`, async t => {
    await useJavaStub(t, `
      if [ "$1" = '-version' ]; then
        printf '%s\\n' '${version}' >&2
        exit ${versionExit}
      fi
      printf 'Error: Could not find or load main class %s\\n' "$1" >&2
      exit ${probeExit}
    `);
    await assert.rejects(validateBpmnWithJaxp('schema.xsd', 'input.bpmn'), {
      code: probeExit,
      stderr: /^Error: Could not find or load main class .*ValidateBpmn\.java\n$/,
    });
  });
}
