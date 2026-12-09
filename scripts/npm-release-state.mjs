import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { setTimeout as delay } from 'node:timers/promises';

const [version, tarball, mode] = process.argv.slice(2);
const name = '@f12o/bpmn';
async function lookup(selector) {
  const response = await fetch(`https://registry.npmjs.org/${name}/${selector}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (selector === version && response.status === 404) {
    assert.equal(data, 'version not found: ' + version);
    return null;
  }
  assert.equal(response.status, 200, 'Unable to read npm metadata for ' + selector);
  assert.equal(data.name, name);
  assert.ok(data.version && data.dist.integrity);
  return data;
}

// npm exposes the staged placeholder through /latest before listing package versions.
const digest = createHash('sha512').update(await readFile(tarball)).digest('base64');
for (let attempt = 0; ; attempt++) {
  const latest = await lookup('latest');
  const release = await lookup(version);
  if (release) {
    assert.equal(release.version, version);
    assert.equal(release.dist.integrity, 'sha512-' + digest, 'Published tarball differs');
    if (mode === 'before' || latest.version === version) {
      if (latest.version === version) assert.equal(latest.dist.integrity, release.dist.integrity);
      console.log('published');
      break;
    }
  } else if (mode === 'before') {
    assert.notEqual(latest.version, version, 'Inconsistent npm metadata');
    console.log('absent');
    break;
  }
  assert.ok(attempt < 20, 'Timed out waiting for npm to expose the release as latest');
  console.error('Waiting for npm to expose the release as latest');
  await delay(15000);
}
