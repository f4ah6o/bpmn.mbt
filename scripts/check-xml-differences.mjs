import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../compat/' + name, import.meta.url), 'utf8');
const inventory = read('results/upstream-inventory.jsonl').trimEnd().split('\n').map(JSON.parse);
const audit = JSON.parse(read('xml-differences.json'));
const classifications = new Set([
  'local implementation defect', 'upstream limitation', 'invalid input', 'intentional difference', 'insufficient evidence',
]);

const expected = [];
for (const row of inventory) {
  const differences = ['original', 'localToUpstream', 'upstreamToLocal'].filter(key => row[key] === false);
  if (row.parse && row.parse.local !== row.parse.upstream) differences.push('parse');
  if (row.comparisonError) differences.push('comparisonError');
  if (differences.length) expected.push({ package: row.package, path: row.path, differences, source: row.source });
}
assert.equal(audit.inventoryRows, inventory.length);
const actual = audit.differences.map(({ classification, evidence, ...entry }) => {
  assert(classifications.has(classification), 'Invalid XML difference classification: ' + entry.path);
  assert(typeof evidence === 'string' && evidence.trim(), 'Missing XML difference evidence: ' + entry.path);
  return entry;
});
assert.deepEqual(actual, expected);
