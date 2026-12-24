import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const doc = { xml: readFileSync('compat/fixtures/BFV-001.bpmn', 'utf8') };
const graph = () => ({
  nodes: ['startEvent', 'task', 'userTask', 'endEvent', 'dataStoreReference'].map((kind, i) => ({
    id: 'N' + i,
    kind,
    lane: 'L',
    value: { index: i },
  })),
  edges: [
    [0, 1],
    [1, 2],
    [2, 3],
    [4, 2],
    [1, 4],
  ].map(([a, b], i) => ({
    id: 'F' + i,
    source: 'N' + a,
    target: 'N' + b,
    kind: i < 3 ? 'sequenceFlow' : 'association',
    name: 'Label ' + i,
  })),
});
for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
  const backend = api === bpmn ? 'JS' : 'Wasm';
  test(backend + ' registry, safe custom paths, embedded settings and target resolution', () => {
    const reg = api.createIconRegistry();
    reg.register('custom', { path: 'M1 4H10', color: '#ABCdef' });
    assert.equal(api.createIconRegistry().resolve('custom'), undefined);
    const options = {
      icons: reg.entries(),
      config: { version: '1.0', profile: 'business-flow', elements: { S: { icon: 'custom' } } },
    };
    const embedded = { xml: doc.xml.replace('operation="share"', 'operation="share" icon="share"') };
    const model = api.formatView(embedded, options);
    assert.equal(model.nodes.find((n) => n.id === 'S').icon, 'custom');
    assert.equal(api.viewTarget(model, 'T2').id, 'T1');
    assert.equal(api.viewTarget(model, 'F1').id, 'T1');
    assert.equal(api.viewTarget(model, { element_id: 'L1' }).kind, 'lane');
    assert.equal(api.viewTarget(model, 'missing'), null);
    assert.equal(api.viewTarget(model, 'F2').kind, 'edge');
    const svg = api.renderView(embedded, options);
    assert.match(svg, /data-icon='custom'[^>]*#ABCdef/);
    assert.match(svg, /data-icon='share'/);
    options.icons.custom = { path: "M0 0'/><script/>", color: 'url(#x)' };
    assert.doesNotMatch(api.renderView(doc, options), /<script|url\(#x\)/);
    const sub = {
      xml: '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><process id="P"><subProcess id="X"><task id="Y"/></subProcess></process></definitions>',
    };
    assert.equal(api.viewTarget(api.formatView(sub), 'Y').id, 'X');
  });
  test(backend + ' explicit hierarchy keeps ports, labels and identities', () => {
    const g = graph(),
      initial = structuredClone(g);
    const result = api.groupProcedures(g);
    assert.deepEqual(g, initial);
    const p = result.nodes[1];
    assert.equal(p.kind, 'subProcess');
    assert.deepEqual(p.body.edges, [g.edges[1]]);
    assert.equal(result.edges[0].target, p.id);
    assert.equal(result.edges[1].source, p.id);
    assert.equal(result.edges[2].reader, 'N2');
    assert.equal(result.edges[3].writer, 'N1');
    assert.equal(api.groupProcedures(result), result);
    const flat = api.ungroupProcedure(result, p.id);
    assert.deepEqual(
      flat.edges.sort((a, b) => a.id.localeCompare(b.id)),
      g.edges,
    );
    assert.deepEqual(
      flat.nodes.map((n) => n.value),
      g.nodes.map((n) => n.value),
    );
    assert.equal(api.groupProcedures(flat), flat);
    assert.throws(() => api.groupProcedures(g, { id: () => 'F1' }));
    result.edges[2].reader = 'missing';
    assert.throws(() => api.ungroupProcedure(result, p.id));
  });
  test(backend + ' boundaries, branches and cycles stay independent', () => {
    for (const change of [
      (g) => (g.nodes[2].lane = 'B'),
      (g) => (g.nodes[2].pool = 'B'),
      (g) => (g.nodes[2].system = 'B'),
      (g) => (g.nodes[1].operation = 'share'),
      (g) => (g.nodes[1].kind = 'serviceTask'),
      (g) => (g.nodes[4].kind = 'dataObjectReference'),
      (g) => (g.edges[1].condition = 'x'),
      (g) => (g.edges[1].default = true),
      (g) => (g.edges[1].kind = 'messageFlow'),
      (g) => g.nodes.push({ id: 'E', kind: 'boundaryEvent', attachedToRef: 'N1' }),
      (g) => g.edges.push({ source: 'N1', target: 'N3', kind: 'sequenceFlow' }),
      (g) => g.edges.push({ source: 'N0', target: 'N2', kind: 'sequenceFlow' }),
      (g) => (g.edges = [g.edges[1], { source: 'N2', target: 'N1', kind: 'sequenceFlow' }]),
    ]) {
      const g = graph();
      change(g);
      assert.equal(api.groupProcedures(g), g);
    }
  });
}
