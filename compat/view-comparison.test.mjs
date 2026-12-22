import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const xml = readFileSync('compat/fixtures/BFV-001.bpmn', 'utf8');
const object = xml.replace(
  /<dataStoreReference id="A"[^>]+\/>/,
  '<dataObject id="D"/><dataObjectReference id="A" name="Object A" dataObjectRef="D"/>',
);
const options = (medium) => ({
  config: { version: '1.0', profile: 'business-flow', elements: { A: { medium } } },
});

test('BFV comparison keeps identities and aligns routes across bindings', async () => {
  const wasm = await loadBpmn(readFileSync('dist/bindings/core.wasm'));
  const a = Object.freeze({ xml: object }),
    b = Object.freeze({ xml: xml.replace('Task 2', 'Task B') });
  const opts = { before: options('paper') };
  const result = bpmn.compareViews(a, b, opts);
  assert.deepEqual(result, wasm.compareViews(a, b, opts));
  assert.deepEqual(result, bpmn.compareViews(a, b, opts));
  assert.equal(result.changes.find((c) => c.category === 'paper').removed.length, 2);
  assert.equal(result.changes.find((c) => c.category === 'store').added.length, 2);
  assert.deepEqual(result.changes.find((c) => c.before === 'T2').fields, ['name']);
  assert.equal(result.before.edges.find((e) => e.id === 'WT2').change, 'removed');
  assert.equal(result.after.edges.find((e) => e.id === 'WT2').change, 'added');
  assert.ok(result.guides.some((g) => g.before !== g.after));
  for (const g of result.guides)
    assert.equal(bpmn.mapViewY(result.shifts[0], g.before), bpmn.mapViewY(result.shifts[1], g.after));
  const raw = bpmn.formatView(b);
  assert.deepEqual(
    bpmn.compareViews(a, b, { ...opts, align: false }).after.edges.map((e) => e.points),
    raw.edges.map((e) => e.points),
  );
  assert.ok(
    result.after.edges.some((e, i) => JSON.stringify(e.points) !== JSON.stringify(raw.edges[i].points)),
  );
  assert.deepEqual(
    bpmn
      .compareViews(a, a, { before: opts.before, after: options('electronic') })
      .changes.map((c) => c.category),
    ['paper', 'electronic'],
  );
  assert.deepEqual(bpmn.compareViews(b, b).changes, []);
});

test('custom attributes, independent IDs, ambiguity, order and endpoint changes', () => {
  const item = (id, name, category = 'task') => ({ id, name, category });
  const rows = (ids) => ids.map((id, i) => ({ members: [id], y: 80 + 146 * i }));
  const a = {
    elements: [item('a', 'A'), item('b', 'B'), item('c', 'C', 'store')],
    rows: rows(['a', 'b']),
    connections: [{ source: 'a', target: 'c' }],
  };
  const b = {
    elements: [item('d', 'Ａ'), { ...item('b', 'B'), fields: { x: '1' } }, item('c', 'C', 'store')],
    rows: rows(['b', 'd']),
    connections: [{ source: 'd', target: 'c' }],
  };
  const diff = bpmn.compareViewModels(a, b);
  assert.equal(diff.guides.length, 1);
  assert.deepEqual(
    diff.changes.map((c) => c.fields),
    [['x']],
  );
  assert.equal(
    bpmn.compareViewModels(a, { ...b, connections: [] }).changes.find((c) => c.before === 'c').removed.length,
    1,
  );
  const repeated = { elements: [item('u', 'A'), item('v', 'A')], rows: [] };
  assert.equal(bpmn.compareViewModels(a, repeated).matches.length, 0);
});
