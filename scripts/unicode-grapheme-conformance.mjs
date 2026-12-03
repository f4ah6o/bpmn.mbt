import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const expectedHash = 'e2d134d2c52919bace503ebb6a551c1855fe1a1faec18478c78fff254a1793ec';
const input = readFileSync(process.argv[2]);
if (createHash('sha256').update(input).digest('hex') !== expectedHash) {
  throw new Error('Expected Unicode 17.0.0 GraphemeBreakTest.txt');
}
const cases = input.toString().split('\n').flatMap((line, index) => {
  const content = line.split('#')[0].trim();
  if (!content) return [];
  const codePoints = [];
  const boundaries = [];
  for (const token of content.split(/\s+/)) {
    if (token === '÷') boundaries.push(codePoints.length);
    else if (token !== '×') codePoints.push('0x' + token.toLowerCase());
  }
  return [`  (${index + 1}, [${codePoints.join(', ')}], [${boundaries.join(', ')}]),`];
});
if (cases.length !== 766) throw new Error('Incomplete Unicode conformance input');

console.log(`// Generated from Unicode 17.0.0 GraphemeBreakTest.txt.
// Copyright © 2025 Unicode, Inc. Unicode License V3 (upstream/licenses/unicode.txt).
// See upstream/README.md for regeneration instructions.

///|
let grapheme_conformance : Array[(Int, Array[Int], Array[Int])] = [
${cases.join('\n')}
]`);
