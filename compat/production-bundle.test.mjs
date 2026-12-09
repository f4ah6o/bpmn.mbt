import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

test('the shipped workbench excludes the development comparison engines', async () => {
  const root = fileURLToPath(new URL('../site/', import.meta.url));
  const revisions = JSON.parse(readFileSync(new URL('../upstream/revisions.json', import.meta.url)));
  const oracles = new Set(revisions.map(entry => entry.package));
  const result = await build({ root, logLevel: 'silent', build: { write: false } });
  const chunks = result.output.filter(entry => entry.type === 'chunk');
  assert.ok(chunks.some(chunk => chunk.isEntry), 'expected a workbench entry chunk');
  for (const chunk of chunks) {
    for (const id of Object.keys(chunk.modules)) {
      for (const match of id.matchAll(/[/\\]node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)/g)) {
        const name = match[1].replaceAll('\\', '/');
        assert.ok(!oracles.has(name), `${chunk.fileName} includes upstream comparison package ${name}`);
      }
    }
  }
});
