import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const [version, tarball, mode] = process.argv.slice(2);
const name = '@f12o/bpmn';
async function lookup(selector) {
  const response = await fetch(`https://registry.npmjs.org/${name}/${selector}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (mode === 'before' && selector === version && response.status === 404) {
    assert.equal(data, 'version not found: ' + version);
    return null;
  }
  assert.equal(response.status, 200, 'Unable to read npm metadata for ' + selector);
  assert.equal(data.name, name);
  assert.ok(data.version && data.dist.integrity);
  return data;
}

// npm exposes the staged placeholder through /latest before listing package versions.
const latest = await lookup('latest');
const release = await lookup(version);
if (release === null) {
  assert.notEqual(latest.version, version, 'Inconsistent npm metadata');
  console.log('absent');
} else {
  const digest = createHash('sha512').update(await readFile(tarball)).digest('base64');
  assert.equal(release.version, version);
  assert.equal(release.dist.integrity, 'sha512-' + digest, 'Published tarball differs');
  if (mode === 'verify') {
    assert.equal(latest.version, version);
    assert.equal(latest.dist.integrity, release.dist.integrity);
  }
  console.log('published');
}
