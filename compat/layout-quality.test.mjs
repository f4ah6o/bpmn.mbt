import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { layoutMetrics } from './layout-metrics.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const nodes = [['startEvent', 'Start'], ['exclusiveGateway', 'First'], ['exclusiveGateway', 'Second'],
  ['exclusiveGateway', 'Third'], ['task', 'Upper'], ['endEvent', 'UpperEnd'],
  ['task', 'Lower'], ['endEvent', 'LowerEnd'], ['task', 'Loop']];
const links = [['Start', 'First'], ['First', 'Second'], ['Second', 'Third'], ['Second', 'Upper'],
  ['Upper', 'UpperEnd'], ['Third', 'Lower'], ['Lower', 'LowerEnd'], ['Third', 'Loop'], ['Loop', 'First']];
const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P">
  ${nodes.map(([tag, id]) => `<${tag} id="${id}"/>`).join('')}
  ${links.map(([source, target], i) => `<sequenceFlow id="F${i}" sourceRef="${source}" targetRef="${target}"/>`).join('')}
  </process></definitions>`;

test('bounded rerouting removes crossings while retaining coverage and docking', () => {
  const root = mkdtempSync(join(tmpdir(), 'bpmn-crossings-'));
  const path = join(root, 'input.bpmn');
  try {
    writeFileSync(path, xml);
    const base = bpmn.layout({ xml }, { regenerate: true, rootId: 'P' });
    const metrics = layoutMetrics(base, bpmn.draw(base));
    const { shapes, edges, overlaps, outside, undocked, crossings } = metrics;
    assert.deepEqual({ shapes, edges, overlaps, outside, undocked, crossings },
      { shapes: 9, edges: 9, overlaps: 0, outside: 0, undocked: 0, crossings: 0 });
    const cli = new URL('../dist/bin/bpmn', import.meta.url);
    assert.equal(execFileSync(fileURLToPath(cli), ['layout', path, '--regenerate', 'P'], { encoding: 'utf8' }), base.xml + '\n');
    for (const api of [bpmn, wasm]) {
      assert.equal(api.layout({ xml }, { regenerate: true, rootId: 'P' }).xml, base.xml);
      const authored = base.xml.replace(/<di:waypoint /, '<di:waypoint xmlns:extra="urn:edge" extra:preserve="yes" ');
      assert.equal(api.layout({ xml: authored }).xml, api.stringify({ xml: authored }));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('generated annotation routes avoid an unrelated participant', () => {
  const xml = readFileSync(new URL('./fixtures/collaboration.bpmn', import.meta.url), 'utf8');
  const doc = bpmn.layout({ xml });
  const drawing = bpmn.draw(doc);
  const edge = drawing.edges.find((edge) => edge.id === 'NoteLink');
  const pool = drawing.shapes.find((shape) => shape.id === 'Partner').bounds;
  for (let i = 1; i < edge.points.length; i++) {
    const [a, b] = edge.points.slice(i - 1, i + 1);
    const through = a.x === b.x
      ? pool.x < a.x && a.x < pool.x + pool.width &&
        Math.max(a.y, b.y) > pool.y && Math.min(a.y, b.y) < pool.y + pool.height
      : pool.y < a.y && a.y < pool.y + pool.height &&
        Math.max(a.x, b.x) > pool.x && Math.min(a.x, b.x) < pool.x + pool.width;
    assert.equal(through, false);
  }
  assert.equal(layoutMetrics(doc, drawing).crossings, 0);
});


test('layout metrics distinguish crossings, touches and collinear overlaps', () => {
  const points = (...pairs) => pairs.map(([x, y]) => ({ x, y }));
  const drawing = { shapes: [], edges: [
    { id: 'horizontal', points: points([0, 0], [12, 0]) },
    { id: 'turn', points: points([2, 0], [6, 0], [6, 0], [6, 3]) },
    { id: 'cross', points: points([8, -2], [8, 3]) },
    { id: 'touch', points: points([12, 0], [15, 0]) },
  ] };
  const metrics = layoutMetrics({ model: { elements: [], references: [] } }, drawing);
  assert.equal(metrics.crossings, 1);
  assert.equal(metrics.overlappingSegments, 1);
  assert.equal(metrics.touchingSegments, 2);
  assert.equal(metrics.routeLength, 27);
  assert.equal(metrics.bends, 1);
  assert.equal(metrics.area, 75);
});


test('decimal DI uses roundoff-sized orientation without hiding real near misses', () => {
  const doc = { model: { elements: [], references: [] } };
  const line = [[0.1, 0.1], [0.7, 0.3]];
  for (const [scale, offset] of [[1e-6, 0], [1, 0], [1e6, 0], [1, 1e6]]) {
    const geometry = (...paths) => layoutMetrics(doc, { shapes: [], edges: paths.map((path, i) => ({
      id: 'E' + i,
      points: path.map(([x, y]) => ({ x: x * scale + offset, y: y * scale + offset })),
    })) });
    assert.equal(geometry([[0.1, 0.1], [0.4, 0.2], [0.7, 0.3]]).bends, 0);
    assert.equal(geometry([[0.1, 0.1], [0.4, 0.2], [0.7, 0.30000008]]).bends, 1);
    const overlap = geometry(line, [[0.4, 0.2], [1, 0.4]]);
    assert.deepEqual([overlap.crossings, overlap.touchingSegments, overlap.overlappingSegments], [0, 0, 1]);
    const touch = geometry(line, [[0.4, 0.2], [0.4, 0.5]]);
    assert.deepEqual([touch.crossings, touch.touchingSegments, touch.overlappingSegments], [0, 1, 0]);
    const miss = geometry(line, [[0.4, 0.20000008], [0.4, 0.5]]);
    assert.deepEqual([miss.crossings, miss.touchingSegments, miss.overlappingSegments], [0, 0, 0]);
    assert.equal(geometry(line, [[0.4, 0], [0.4, 0.4]]).crossings, 1);
  }
});

test('route length rounds once across edges and bends stay within each edge', () => {
  const doc = { model: { elements: [], references: [] } };
  const edges = Array.from({ length: 23 }, (_, x) => ({
    id: String(x),
    points: [{ x, y: 0 }, { x, y: 0.0004 }],
  }));
  const metrics = layoutMetrics(doc, { shapes: [], edges });
  assert.equal(metrics.routeLength, 0.009);
  assert.equal(metrics.bends, 0);
});

test('layout direction controls flow ranks, including nested processes, lanes and pools', () => {
  const xml = readFileSync(new URL('./fixtures/collaboration.bpmn', import.meta.url), 'utf8');
  const original = bpmn.layout({ xml });
  assert.equal(original.xml, bpmn.layout({ xml }, { direction: 'LR' }).xml);
  for (const direction of ['LR', 'RL', 'TB', 'BT']) {
    const vertical = direction === 'TB' || direction === 'BT';
    const reverse = direction === 'BT' || direction === 'RL';
    const axis = vertical ? 'y' : 'x';
    const across = vertical ? 'x' : 'y';
    const doc = bpmn.layout({ xml }, { direction });
    for (const api of [bpmn, wasm]) {
      assert.equal(api.layout(original, { direction }).xml, original.xml);
      const regenerated = api.layout(original, { direction, rootId: 'Collaboration', regenerate: true });
      assert.equal(regenerated.xml, doc.xml);
      const drawing = api.draw(regenerated);
      const { overlaps, outside, undocked } = layoutMetrics(regenerated, drawing);
      assert.deepEqual({ overlaps, outside, undocked }, { overlaps: 0, outside: 0, undocked: 0 });
      const shapes = Object.fromEntries(drawing.shapes.map(s => [s.id, s]));
      const box = id => shapes[id].bounds;
      for (const id of ['Operations', 'Partner', 'FirstLane', 'SecondLane']) {
        assert.equal(shapes[id].horizontal, !vertical);
      }
      assert.ok(box('FirstLane')[across] < box('SecondLane')[across]);
      assert.ok(box('Operations')[across] < box('Partner')[across]);
      for (const ids of [['Start', 'Sub', 'End'], ['SubStart', 'SubWork', 'SubEnd']]) {
        const [a, b, c] = ids.map(id => box(id)[axis] * (reverse ? -1 : 1));
        assert.ok(a < b && b < c);
      }
      assert.equal(box('SubWork').width, 128);
      assert.equal(box('SubWork').height, 76);
      const subA = drawing.edges.find(e => e.id === 'SubA').points;
      assert.equal(subA[0][axis], box('SubStart')[axis] + (reverse ? 0 : 40));
    }
  }
  for (const api of [bpmn, wasm]) {
    assert.throws(() => api.layout({ xml }, { direction: 'up' }),
      error => error.diagnostic?.code === 'invalid-layout-direction');
  }
});
