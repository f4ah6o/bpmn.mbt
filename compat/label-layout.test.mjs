import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const original = readFileSync(new URL('./fixtures/japanese-labels.bpmn', import.meta.url), 'utf8');
const xml = (text) => original.replace(/<text>[\s\S]*?<\/text>/, '<text>' + text + '</text>');
const lines = (svg) => [...svg.matchAll(/<tspan x="48" y="([^"]+)">([^<]*)<\/tspan>/g)]
  .map(([, y, text]) => ({ y: Number(y), text }));

test('line wrapping preserves graphemes and differentiates half-width kana across all targets', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bpmn-label-'));
  const path = join(directory, 'input.bpmn');
  function render(text) {
    const doc = { xml: xml(text) };
    writeFileSync(path, doc.xml);
    const svg = bpmn.renderSvg(doc);
    assert.equal(wasm.renderSvg(doc), svg);
    const cli = new URL('../dist/bin/bpmn', import.meta.url);
    assert.equal(execFileSync(fileURLToPath(cli), ['render', path], { encoding: 'utf8' }), svg + '\n');
    return lines(svg).map((line) => line.text);
  }
  try {
    const long = 'W'.repeat(80);
    const wrapped = render(long);
    assert(wrapped.length > 1);
    assert.equal(wrapped.join(''), long);
    assert(render('ｶ'.repeat(30))[0].length > render('カ'.repeat(30))[0].length);
    for (const cluster of ['ｶﾞ', 'か\u3099', '葛\u{E0100}', '❤️', '👩‍👩‍👧‍👧', '🇯🇵', 'क्ष']) {
      const count = 35;
      const wrappedClusters = render(cluster.repeat(count));
      assert(wrappedClusters.length > 1);
      for (const value of wrappedClusters) {
        assert.equal(value, cluster.repeat(value.length / cluster.length), JSON.stringify(value));
      }
      assert.equal(wrappedClusters.join(''), cluster.repeat(count));
    }
    assert(render('資料（確認）、次へ'.repeat(15)).every((line) => !line.startsWith('、') && !line.endsWith('（')));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the visual viewport includes late baselines and preserves authored DI', () => {
  const doc = bpmn.parse(xml(Array(18).fill('行').join('&#10;')));
  const before = doc.xml;
  const svg = bpmn.renderSvg(doc);
  const viewport = bpmn.draw(doc).viewport;
  assert.deepEqual(wasm.draw(doc).viewport, viewport);
  assert.equal(lines(svg).length, 18);
  assert(lines(svg).at(-1).y + 4 < viewport.y + viewport.height);
  assert.equal(bpmn.stringify(doc), before);
  assert.equal(wasm.stringify(doc), before);
});
