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

const wrap = (body) => ({
  xml:
    '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><dataStore id="D"/><process id="P">' +
    body +
    '</process></definitions>',
});
const nested = wrap(`<dataStoreReference id="A" dataStoreRef="D"/>
<subProcess id="X"><dataStoreReference id="B" dataStoreRef="D"/>
<task id="T1" name="Task 1"><dataInputAssociation id="I"><sourceRef>B</sourceRef><targetRef>Port</targetRef></dataInputAssociation></task>
<task id="T2"/><serviceTask id="T3"/>
<sequenceFlow id="F" sourceRef="T1" targetRef="T2"/>
<sequenceFlow id="G" sourceRef="T2" targetRef="T3"/></subProcess>`);
test('authored scopes project endpoints and align leaf changes', async () => {
  const after = {
    xml: nested.xml
      .replace('<task id="T2"/>', '')
      .replace(/<sequenceFlow id="G"[^>]*\/>/, '')
      .replace('targetRef="T2"', 'targetRef="T3"')
      .replace('Task 1', 'Task A'),
  };
  for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const v = api.formatView(nested);
    assert.deepEqual(v.edges[0].origin, ['T1', 'B']);
    assert.deepEqual([v.edges[0].source, v.edges[0].target], ['A', 'X']);
    assert.deepEqual([v.counts.human, v.counts.automatic, v.counts.stores], [2, 1, 1]);
    assert.equal(api.formatView(nested, { scope: 'X', collapseProcedures: false }).nodes.length, 4);
    const diff = api.compareViews(nested, after);
    assert.deepEqual(diff.summary.task, { added: 0, removed: 1, modified: 1 });
    assert.equal(diff.changes.length, 2);
    assert.deepEqual(diff.procedures[0].before, ['T1', 'T2', 'T3']);
    assert.equal(diff.procedures[0].guides.length, 2);
    assert.equal(diff.groups[0][0].changes.length, 2);
    assert.deepEqual(api.compareViews(nested, nested).changes, []);
  }
});

test('directed chains are opt-in and retain labels, conditions and branches', () => {
  const doc = wrap(
    '<task id="X"/><task id="Y"/><dataObject id="A"/><dataObject id="B"/><sequenceFlow id="F" name="Label" sourceRef="X" targetRef="Y"/>' +
      ['XA', 'AB', 'BY']
        .map(
          ([a, b]) =>
            `<association id="${a + b}" associationDirection="One" sourceRef="${a}" targetRef="${b}"/>`,
        )
        .join(''),
  );
  const opt = { directedAssociations: true };
  assert.equal(bpmn.formatView(doc).edges.length, 1);
  const v = bpmn.formatView(doc, opt);
  assert.deepEqual(v.edges[0].path, ['A', 'B']);
  assert.deepEqual(v.edges.find((e) => e.id === 'XA').inherited, ['Label']);
  assert.ok(v.edges.slice(1).every((e) => e.anchor.length === 3));
  assert.deepEqual(
    ['X', 'A', 'B', 'Y'].map((id) => v.nodes.find((n) => n.id === id).y),
    [80, 226, 372, 518],
  );
  assert.match(bpmn.renderView(doc, opt), />Label</);
  for (const xml of [
    doc.xml.replace(
      'targetRef="Y"/>',
      'targetRef="Y"><conditionExpression>true</conditionExpression></sequenceFlow>',
    ),
    doc.xml.replace('<task id="X"/>', '<task id="X" default="F"/>'),
    doc.xml.replace(
      '</process>',
      '<association id="AX" associationDirection="One" sourceRef="A" targetRef="X"/></process>',
    ),
  ]) {
    const guarded = bpmn.formatView({ xml }, opt);
    assert.equal(guarded.edges[0].omitted, '');
    assert.ok(guarded.diagnostics.some((d) => d.code === 'ambiguous-handoff'));
  }
});

test('comparison viewport ratios, axis selection, disposal and shared zoom', async () => {
  for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const listeners = new Set();
    const root = {
      addEventListener: (_, fn) => listeners.add(fn),
      removeEventListener: (_, fn) => listeners.delete(fn),
    };
    const pane = size => ({clientWidth:100, clientHeight:100, scrollWidth:size, scrollHeight:size, scrollLeft:0, scrollTop:0});
    const a = pane(300), b = pane(600);
    const emit = target => listeners.forEach(fn=>fn({target}));
    const stop = api.connectViewScroll(root,()=>[a,b]);
    a.scrollLeft=50; a.scrollTop=100; emit(a);
    assert.deepEqual([b.scrollLeft,b.scrollTop],[125,250]);
    b.scrollTop=500; emit(b);
    assert.equal(a.scrollTop,200);
    stop();
    assert.equal(listeners.size,0);
    const release = api.connectViewScroll(root,()=>[a,b],'x');
    a.scrollLeft=100; a.scrollTop=0; emit(a);
    assert.deepEqual([b.scrollLeft,b.scrollTop],[250,500]);
    release();
    assert.equal(api.comparisonZoom(null,'in',{fit:0.5}),0.6);
    assert.equal(api.comparisonZoom(3,'in'),3);
    assert.equal(api.comparisonZoom(0.15,'out'),0.15);
    assert.equal(api.comparisonZoom(2,'fit'),1);
    assert.throws(()=>api.comparisonZoom(1,'in',{step:-1}),RangeError);
  }
});

test('multiple starts enter a shared gateway without routing through another start', async () => {
  const source = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
  <process id="P"><laneSet id="LS">
  <lane id="L"><flowNodeRef>S</flowNodeRef><flowNodeRef>A</flowNodeRef></lane>
  <lane id="R"><flowNodeRef>T</flowNodeRef><flowNodeRef>G</flowNodeRef></lane></laneSet>
  <startEvent id="S"/><task id="A"/><startEvent id="T"/><exclusiveGateway id="G"/>
  <sequenceFlow id="F" sourceRef="S" targetRef="A"/>
  <sequenceFlow id="J" sourceRef="A" targetRef="G"/>
  <sequenceFlow id="K" sourceRef="T" targetRef="G"/>
  <textAnnotation id="N"><text>Note</text></textAnnotation>
  <association id="C" sourceRef="T" targetRef="N"/></process></definitions>`;
  for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const doc = api.parse(source);
    const view = api.formatView(doc);
    const start = view.nodes.find(n=>n.id==='T');
    const path = view.edges.find(e=>e.id==='J').points;
    for(let i=1;i<path.length;i++) {
      const [[x,y],[u,v]]=path.slice(i-1,i+1);
      assert.ok(Math.max(x,u)<=start.x || Math.min(x,u)>=start.x+220 ||
        Math.max(y,v)<=start.y || Math.min(y,v)>=start.y+start.height);
    }
    const diagram = api.drawDetailed(api.layout(doc,{direction:'TB',rootId:'P',regenerate:true})).drawing;
    const flow = diagram.edges.find(e=>e.id==='K').points;
    assert.ok(flow.every(p=>p.x===flow[0].x));
    const note = diagram.edges.find(e=>e.id==='C').points;
    assert.ok(note.every(p=>p.y>=flow[0].y-40));
  }
});

test('plain joins are view-only and opt-in across bindings', async () => {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><process id="P">
    <startEvent id="A"/><startEvent id="B"/><exclusiveGateway id="J"/><task id="T"/>
    <sequenceFlow id="X" sourceRef="A" targetRef="J" name="Path A"/>
    <sequenceFlow id="Y" sourceRef="B" targetRef="J"/>
    <sequenceFlow id="Z" sourceRef="J" targetRef="T"/>
    </process></definitions>`;
  for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const doc = api.parse(xml), initial = api.stringify(doc), opts = {hidePlainMerges:true};
    const view = api.formatView(doc,opts);
    assert.deepEqual(view.edges.map(e=>[e.id,e.target,e.name]),[['X','T','Path A'],['Y','T','']]);
    assert.equal(view.nodes.length,3);
    assert.equal(api.formatView(doc).nodes.length,4);
    assert.ok(!api.renderView(doc,opts).includes('data-node="J"'));
    assert.equal(api.stringify(doc),initial);
    for(const changed of [xml.replace('exclusiveGateway','parallelGateway'),xml.replace('exclusiveGateway','inclusiveGateway'),
      xml.replace('id="J"','id="J" name="Join"'),xml.replace('id="Z"','id="Z" name="Exit"'),
      xml.replace('targetRef="T"/>','targetRef="T"><conditionExpression>true</conditionExpression></sequenceFlow>'),
      xml.replace('</process>','<sequenceFlow id="W" sourceRef="J" targetRef="T"/></process>')])
      assert.ok(api.formatView(api.parse(changed),opts).nodes.some(n=>n.id==='J'));
  }
});

test('comparison links round trip only allowlisted settings', async () => {
  for (const api of [bpmn, await loadBpmn(readFileSync('dist/bindings/core.wasm'))]) {
    const state={primary:'A&B',secondary:'B + C',standard:[false,true],fontSize:16,align:false,highlight:false,zoom:0.65,expanded:true};
    const url=api.comparisonLink('https://example.org/view?private=1#local=private',{...state,xml:'private'},'item');
    assert.ok(!url.includes('private'));
    assert.deepEqual(api.readComparisonLink(url,'item'),state);
    assert.equal(api.clearComparisonLink(url+'&other=1','item'),'#item=A%26B&other=1');
    assert.equal(api.readComparisonLink(url+'&bfCompare=D','item'),null);
    assert.equal(api.readComparisonLink('#bfBase=A&bfCompare=B&bfZoom=9999').zoom,undefined);
    assert.throws(()=>api.comparisonLink('javascript:void(0)',state));
    assert.throws(()=>api.comparisonLink('https://example.org/',state,'bfCompare'));
  }
});
