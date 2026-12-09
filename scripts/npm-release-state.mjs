// A missing version in a valid packument is the only permission to publish.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const [version, tarball, mode] = process.argv.slice(2);
const name = '@f12o/bpmn';
const response = await fetch('https://registry.npmjs.org/@f12o%2fbpmn', {
  cache: 'no-store',
  signal: AbortSignal.timeout(30000),
});
assert.equal(response.status, 200, 'Unable to read the npm package');
const pkg = await response.json();
assert.equal(pkg.name, name);
assert.ok(pkg.versions && typeof pkg.versions === 'object' && !Array.isArray(pkg.versions));
assert.ok(Object.keys(pkg.versions).length > 0);
if (Object.hasOwn(pkg.versions, version)) {
  const release = pkg.versions[version];
  assert.equal(release.version, version);
  const digest = createHash('sha512').update(await readFile(tarball)).digest('base64');
  assert.equal(release.dist.integrity, 'sha512-' + digest, 'Published tarball differs');
  if (mode === 'verify') assert.equal(pkg['dist-tags'].latest, version);
  console.log('published');
} else {
  assert.equal(mode, 'before', 'Release is missing from npm');
  console.log('absent');
}
