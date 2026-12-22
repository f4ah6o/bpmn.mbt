import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import recommended from 'bpmnlint/config/recommended';
import correctness from 'bpmnlint/config/correctness';
import { layoutProcess } from 'bpmn-auto-layout';
import { diff as upstreamDiff } from 'bpmn-js-differ';
import { BpmnModdle } from 'bpmn-moddle';
import { Linter } from 'bpmnlint';
import NodeResolver from 'bpmnlint/lib/resolver/node-resolver';
import { bpmn, BpmnError } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { documentation, legacyDocumentation, withDocumentationQNames } from './fixtures/documentation-qnames.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const schema = (name) => JSON.parse(readFileSync(new URL('../upstream/schema/' + name + '.json', import.meta.url)));
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const cli = fileURLToPath(new URL('../_build/native/release/build/cmd/cmd.exe', import.meta.url));
const fixturePath = (name) => fileURLToPath(new URL('./fixtures/' + name, import.meta.url));
const read = (name) => bpmn.parse(fixture(name));
const xmlOf = (root) => root.xml;
const compare = (actual, expected) => assert.deepEqual([...actual].sort(), [...expected].sort());

function invokeCLI(command, ...args) {
  const result = spawnSync(cli, [command, ...args], { encoding: 'utf8', maxBuffer: 8_000_000 });
  if (result.error) throw result.error;
  return result;
}

const registered = {
  name: 'Synthetic custom extension',
  uri: 'urn:fixture:custom',
  prefix: 'custom',
  xml: { tagAlias: 'lowerCase' },
  types: [{
    name: 'Tracking', superClass: ['Element'],
    properties: [{ name: 'target', type: 'bpmn:BaseElement', isAttr: true, isReference: true }],
  }],
};

import { upstreamProjection, localProjection } from './projection.mjs';

for (const filename of ['intake.bpmn', 'collaboration.bpmn', 'parallel.bpmn', 'lint.bpmn']) {
  test('XML and references reparse both ways · ' + filename, async () => {
    const moddle = new BpmnModdle();
    const original = fixture(filename);
    const local = bpmn.parse(original);
    const { rootElement } = await moddle.fromXML(original);
    assert.deepEqual(localProjection(local), upstreamProjection(rootElement));
    const localRoundTrip = await moddle.fromXML(xmlOf(local));
    assert.deepEqual(upstreamProjection(localRoundTrip.rootElement), upstreamProjection(rootElement));
    const { xml } = await moddle.toXML(rootElement, { format: true });
    assert.deepEqual(localProjection(bpmn.parse(xml)), localProjection(local));
  });
}

test('XML vendor and unresolved references · extensions.bpmn', async (t) => {
  const original = fixture('extensions.bpmn');
  const local = bpmn.parse(original, [registered]);
  assert(local.diagnostics.some((issue) => issue.code === 'unresolved-reference' && issue.element_id === 'Missing'));
  assert(local.model.elements.some((entry) => entry.type_name === 'bpmn:FormalExpression'));
  assert(local.model.elements.some((entry) => entry.uri === 'urn:fixture:inner'));
  const mixed = original.match(/<custom:blob[^>]*>.*?<\/custom:blob>/s)?.[0];
  assert(local.xml.includes(mixed));
  assert(local.xml.includes('<!-- Preserve this document comment. -->'));
  for (const vendor of ['zeebe', 'camunda']) {
    const moddle = new BpmnModdle({ [vendor]: schema(vendor), custom: registered });
    for (const xml of [original, local.xml]) {
      const upstream = await moddle.fromXML(xml);
      assert(upstream.warnings.some((w) => w.message.includes('unresolved reference <Unknown>')));
      const task = upstream.elementsById.Work;
      assert.equal(task.$type, 'bpmn:ServiceTask');
      assert.equal(upstream.elementsById.ToEnd.conditionExpression.$type, 'bpmn:FormalExpression');
      assert.equal(task.extensionElements.values.find((v) => v.$type === 'custom:Tracking').target.id, 'Work');
      if (vendor === 'zeebe') assert.equal(task.extensionElements.values[0].type, 'processing');
      if (vendor === 'camunda') assert.equal(task.asyncBefore, true);
      const roundTrip = bpmn.parse((await moddle.toXML(upstream.rootElement)).xml, [registered]);
      assert.equal(roundTrip.model.elements.find((e) => e.id === 'Work')?.type_name, 'bpmn:ServiceTask');
    }
  }
  t.diagnostic('Upstream registers Camunda and Zeebe separately because combining these versions collides on modelerTemplate. Upstream XML writing drops unresolved references and does not preserve arbitrary mixed extension order.');
});

for (const filename of ['invalid.bpmn', 'dtd.bpmn']) {
  test('XML rejection has a location · ' + filename, async (t) => {
    const xml = fixture(filename);
    for (const api of [bpmn, wasm]) assert.throws(() => api.parse(xml), (error) =>
      error instanceof BpmnError && error.diagnostic.code === 'invalid-xml' &&
      Number.isInteger(error.diagnostic.line) && Number.isInteger(error.diagnostic.column));
    const result = invokeCLI('normalize', fixturePath(filename));
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /"code":"invalid-xml"/);
    if (filename === 'invalid.bpmn') await assert.rejects(() => new BpmnModdle().fromXML(xml));
    else t.diagnostic('DTD rejection is a local input contract. The upstream parser does not provide the same prohibition.');
  });
}

const lintKey = (rule, id, severity, message) => [rule, id, severity === 'warn' ? 'warning' : severity, message].join('|');

for (const filename of ['intake.bpmn', 'lint.bpmn', 'collaboration.bpmn', 'parallel.bpmn']) {
  for (const preset of ['recommended', 'correctness']) {
    test('lint by rule, ID, severity and message · ' + filename + ' ' + preset, async () => {
      const xml = fixture(filename);
      const { rootElement } = await new BpmnModdle().fromXML(xml);
      const linter = new Linter({ config: { extends: 'bpmnlint:' + preset }, resolver: new NodeResolver() });
      const external = await linter.lint(rootElement);
      const expected = Object.entries(external).flatMap(([rule, issues]) =>
        issues.map((issue) => lintKey(rule, issue.id, issue.category, issue.message)));
      const actual = bpmn.lint(bpmn.parse(xml), { preset })
        .map((issue) => lintKey(issue.code, issue.element_id, issue.severity, issue.message));
      compare(actual, expected);
    });
  }
}

function checkWaypoints(drawing) {
  for (const edge of drawing.edges) {
    assert(edge.points.length >= 2, edge.id);
    edge.points.forEach((p, i) => {
      assert(Number.isFinite(p.x) && Number.isFinite(p.y), edge.id);
      if (i) {
        const previous = edge.points[i - 1];
        assert(p.x === previous.x || p.y === previous.y, 'Orthogonal ' + edge.id);
        assert(p.x !== previous.x || p.y !== previous.y, 'Nonzero segment ' + edge.id);
      }
    });
  }
}

function inside(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height;
}

for (const filename of ['intake.bpmn', 'collaboration.bpmn', 'parallel.bpmn']) {
  test('layout coverage, CLI and deterministic JS/Wasm GC · ' + filename, async (t) => {
    const original = read(filename);
    const local = bpmn.layout(original);
    assert.equal(bpmn.layout(local).xml, local.xml);
    assert.equal(wasm.layout(wasm.parse(fixture(filename))).xml, local.xml);
    const native = invokeCLI('layout', fixturePath(filename));
    assert.equal(native.status, 0, native.stderr);
    assert.equal(native.stdout.trim(), local.xml.trim());
    const drawing = bpmn.draw(local);
    checkWaypoints(drawing);
    assert.equal(wasm.renderSvg(local), bpmn.renderSvg(local));
    if (filename === 'intake.bpmn') {
      const upstream = bpmn.draw(bpmn.parse(await layoutProcess(fixture(filename))));
      compare(drawing.shapes.map(s => s.id), upstream.shapes.map(s => s.id));
      compare(drawing.edges.map(e => e.id), upstream.edges.map(e => e.id));
    } else if (filename === 'collaboration.bpmn') {
      compare(drawing.shapes.map(s => s.id), ['Operations', 'FirstLane', 'SecondLane', 'Start', 'Sub', 'SubStart',
        'SubWork', 'SubEnd', 'Boundary', 'End', 'Partner', 'Note']);
      compare(drawing.edges.map(e => e.id), ['A', 'B', 'C', 'SubA', 'SubB', 'Send', 'NoteLink']);
      assert.equal(drawing.shapes.find(s=>s.id==='Operations').pool_with_process,true);
      assert.equal(drawing.shapes.find(s=>s.id==='Partner').pool_with_process,false);
      const bounds = (id) => drawing.shapes.find((s) => s.id === id).bounds;
      assert(inside(bounds('Operations'), bounds('FirstLane')));
      assert(inside(bounds('FirstLane'), bounds('Sub')));
      assert(inside(bounds('Sub'), bounds('SubWork')));
      assert(inside(bounds('SecondLane'), bounds('End')));
      t.diagnostic('Upstream auto-layout omits collaboration pools, lanes, annotations and message flows. This fixture uses an explicit coverage and containment oracle.');
    } else {
      const upstream = bpmn.draw(bpmn.parse(await layoutProcess(fixture(filename))));
      for (const shape of upstream.shapes) assert(drawing.shapes.some((s) => s.id === shape.id));
      for (const edge of upstream.edges) assert(drawing.edges.some((e) => e.id === edge.id));
      t.diagnostic('Preserve local expanded subprocess internals even when omitted by upstream auto-layout.');
    }
  });
}

test('CLI exit codes and lint overrides', () => {
  assert.equal(invokeCLI().status, 2);
  assert.match(invokeCLI().stderr, /Usage: bpmn /);
  const lint = invokeCLI('lint', fixturePath('lint.bpmn'), 'correctness');
  assert.equal(lint.status, 1);
  assert.match(lint.stderr, /conditional-event/);
  const diagnostics = bpmn.lint(read('lint.bpmn'), {
    preset: 'none', rules: { 'conditional-event': 'warn', 'no-bpmndi': 'off' },
  });
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].severity, 'warning');
});

test('semantic and layout diff agree with upstream on identified edits', async () => {
  const doc = bpmn.layout(read('intake.bpmn'));
  const editor = bpmn.createEditor(doc);
  const shape = editor.draw().shapes.find((shape) => shape.id === 'Review');
  editor.apply({ type: 'move', id: 'Review', x: shape.bounds.x + 12, y: shape.bounds.y + 90 });
  editor.apply({ type: 'setName', id: 'Review', name: 'Verify details' });
  const after = editor.state();
  const actual = bpmn.diff(doc, after);
  const moddle = new BpmnModdle();
  const a = (await moddle.fromXML(doc.xml)).rootElement;
  const b = (await moddle.fromXML(after.xml)).rootElement;
  const expected = upstreamDiff(a, b);
  compare(new Set(actual.semantic.map((change) => change.id)), Object.keys(expected._changed));
  compare(new Set(actual.geometry.map((change) => change.id)), Object.keys(expected._layoutChanged));
  assert.deepEqual(actual.added, []);
  assert.deepEqual(actual.removed, []);
  editor.dispose();
});

test('authored overlap and conditional-flow findings cover the remaining preset rules', async () => {
  const xml = fixture('intake.bpmn').replace('<bpmn:conditionExpression>approved</bpmn:conditionExpression>', '');
  const doc = bpmn.layout(bpmn.parse(xml));
  const editor = bpmn.createEditor(doc);
  const { x, y } = editor.draw().shapes.find((shape) => shape.id === 'Approve').bounds;
  const state = editor.apply({ type: 'move', id: 'Revise', x, y });
  const expected = await new Linter({ config: { extends: 'bpmnlint:recommended' }, resolver: new NodeResolver() })
    .lint((await new BpmnModdle().fromXML(state.xml)).rootElement);
  const actual = bpmn.lint(state);
  compare(actual.map((d) => lintKey(d.code, d.element_id, d.severity, d.message)),
    Object.entries(expected).flatMap(([rule, items]) => items.map((d) => lintKey(rule, d.id, d.category, d.message))));
  for (const [name, preset] of [['recommended', recommended], ['correctness', correctness]]) {
    const seen = new Set([...actual, ...bpmn.lint(read('lint.bpmn'), { preset: name })].map((d) => d.code));
    for (const rule of Object.keys(preset.rules)) assert(seen.has(rule), 'Missing positive test for ' + rule);
  }
  editor.dispose();
});

test('template fixture validates against the pinned Camunda 8 JSON schema', () => {
  const schema = JSON.parse(readFileSync(new URL(
    '../node_modules/@camunda/zeebe-element-templates-json-schema/resources/schema.json', import.meta.url)));
  const validate = new Ajv({ strict: false }).compile(schema);
  const template = JSON.parse(fixture('vendor-template.json'));
  assert(validate([template]), JSON.stringify(validate.errors));
  assert.deepEqual(bpmn.validateTemplate(template), []);
  assert(bpmn.validateTemplate({ ...template, properties: [{ type: 'Number', value: 'string', binding: { type: 'unknown' } }] }).length >= 2);
});

test('vendor template replacement retains unrelated extension nodes and undoes exactly', () => {
  const doc = read('extensions.bpmn');
  const editor = bpmn.createEditor(doc);
  const template = JSON.parse(fixture('vendor-template.json'));
  assert.deepEqual(bpmn.validateTemplate(template), []);
  const first = editor.apply({ type: 'applyTemplate', id: 'Work', template });
  assert(first.xml.includes('new-worker'));
  assert(first.xml.includes('retries="4"'));
  assert(first.xml.includes('source" value="fixture'));
  const replacement = { ...template, id: 'other.worker', properties: template.properties.slice(0, 1) };
  assert.throws(() => editor.apply({ type: 'applyTemplate', id: 'Work', template: replacement }), BpmnError);
  assert.equal(editor.state().xml, first.xml);
  const second = editor.apply({ type: 'applyTemplate', id: 'Work', template: replacement, previous: template });
  assert(!second.xml.includes('key="queue"'));
  assert(second.xml.includes('retries="4"'));
  assert(second.xml.includes('source" value="fixture'));
  assert.equal(editor.undo().xml, first.xml);
  assert.equal(editor.undo().xml, doc.xml);
  assert.equal(editor.redo().xml, first.xml);
  editor.dispose();
});

test('step/reset parallel split, join, subprocess and manual catch', () => {
  const doc = bpmn.layout(read('parallel.bpmn'));
  const sim = wasm.createSimulator(doc, 'Process');
  const locations = (state) => state.tokens.map((token) => token.at).sort();
  assert.deepEqual(locations(sim.step()), ['Split']);
  assert.deepEqual(locations(sim.step()), ['A', 'Sub']);
  assert.deepEqual(locations(sim.step()), ['Join', 'Sub']);
  const stepAt = (id, options) => sim.step({ serial: sim.state().tokens.find((t) => t.at === id).serial, ...options });
  assert.equal(stepAt('Join').diagnostics[0].code, 'simulation-join');
  assert.deepEqual(locations(stepAt('Sub')), ['Join', 'SubStart']);
  assert.deepEqual(locations(stepAt('SubStart')), ['Catch', 'Join']);
  assert.equal(stepAt('Catch').diagnostics[0].code, 'simulation-waiting');
  assert.deepEqual(locations(stepAt('Catch', { trigger: true })), ['Join', 'SubEnd']);
  assert.deepEqual(locations(stepAt('SubEnd')), ['Join', 'Join']);
  assert.deepEqual(locations(sim.step()), ['End']);
  assert.deepEqual(locations(sim.step()), []);
  assert(sim.state().transitions.some((transition) => transition.action === 'leave-subprocess'));
  assert.deepEqual(locations(sim.reset()), ['Start']);
  assert.equal(bpmn.stringify(doc), doc.xml);
  sim.dispose();
});

test('moving a lane moves the complete subtree of a lane-member subprocess', () => {
  const doc = bpmn.layout(read('collaboration.bpmn'));
  const editor = bpmn.createEditor(doc);
  const bounds = () => new Map(editor.draw().shapes.map((shape) => [shape.id, shape.bounds]));
  const before = bounds();
  const lane = before.get('FirstLane');
  editor.apply({ type: 'move', id: 'FirstLane', x: lane.x, y: lane.y + 10 });
  const after = bounds();
  for (const id of ['FirstLane', 'Sub', 'SubStart', 'SubWork', 'SubEnd', 'Boundary']) {
    assert.equal(after.get(id).y, before.get(id).y + 10, id);
  }
  assert.deepEqual(after.get('SecondLane'), before.get('SecondLane'));
  assert.equal(editor.undo().xml, doc.xml);
  editor.dispose();
});

test('DI identity and style-only changes stay in geometry', () => {
  const doc = bpmn.layout(read('intake.bpmn'));
  const shape = doc.xml.match(/<(?:\w+:)?BPMNShape\b[^>]*bpmnElement="Review"[\s\S]*?<\/(?:\w+:)?BPMNShape>/)[0];
  const repeat = shape.replace(/ id="[^"]*"/,' id="SecondReview"');
  const before = {xml:doc.xml.replace(shape,shape+repeat)};
  const painted = shape.replace('bpmnElement=', 'xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0" color:background-color="red" bpmnElement=');
  const after = {xml:doc.xml.replace(shape,painted+repeat)};
  const diff = bpmn.diff(before,after);
  assert.equal(diff.geometry.length,1);
  assert.equal(diff.geometry[0].after,'red');
  assert.deepEqual(diff.semantic,[]);
  assert.match(bpmn.renderSvg(after), /fill="red"/);
});

test('notation distinguishes event direction, activity markers and non-interrupting rings', () => {
  const doc = read('notation.bpmn');
  for (const api of [bpmn,wasm]) {
    const drawing = api.draw(doc,'Diagram_P');
    const shapes = Object.fromEntries(drawing.shapes.map(s => [s.id,s]));
    assert.deepEqual(drawing.diagnostics,[]);
    assert.equal(shapes.message.throwing,false);
    assert.equal(shapes.ThrowMessage.throwing,true);
    assert.equal(shapes.NonInterrupting.dashed,true);
    for (const [id,marker] of [['Multi_true','sequential'],['Multi_false','parallel'],['Loop','loop'],['Compensation','compensation']])
      assert.deepEqual(shapes[id].markers,[marker]);
    for (const symbol of ['ParallelMultiple','Multiple']) assert.equal(shapes[symbol].symbol,symbol);
    assert.match(api.renderSvg(doc,'Diagram_P'),/stroke-dasharray="5 3"/);
    for (const diagram of ['Diagram_C','Diagram_Ch']) assert.deepEqual(api.draw(doc,diagram).diagnostics,[]);
  }
});

test('preflight and start agree across bindings for malformed and nested flows', () => {
  const original = fixture('parallel.bpmn');
  for (const [from,to,id] of [
    ['targetRef="SubEnd"','targetRef="End"','G2'],
    ['targetRef="Join"','targetRef="Missing"','F4'],
    ['<task id="A"','<callActivity id="A"','A'],
    ['<endEvent id="SubEnd"','<startEvent id="SubEnd"','Sub'],
    ['</process>','<boundaryEvent id="Boundary" attachedToRef="A"/></process>','Boundary'],
  ]) {
    for (const api of [bpmn,wasm]) {
      const doc = {xml:original.replace(from,to)};
      const issues = api.validateSimulation(doc,'Process');
      assert(issues.some(issue => issue.element_id === id),JSON.stringify(issues));
      assert.throws(() => api.createSimulator(doc,'Process'),e => e.diagnostic.code === issues[0].code);
    }
  }
});

test('line diff preserves whitespace, insertions and the final newline', () => {
  const before = 'one\ntwo\nthree\n';
  const after = 'zero\none\nthree';
  for (const api of [bpmn,wasm]) {
    const edits = api.diffXml(before,after);
    assert.equal(edits.filter(x => x[0] !== '+').map(x => x.slice(1)).join('\n'),before);
    assert.equal(edits.filter(x => x[0] !== '-').map(x => x.slice(1)).join('\n'),after);
    assert(edits.includes(' one'));
  }
});

test('layout quality on the branching intake process', async () => {
  const {layoutMetrics} = await import('./layout-metrics.mjs');
  const source = fixture('intake.bpmn');
  const local = bpmn.layout({ xml: source });
  const upstream = bpmn.parse(await layoutProcess(source));
  const common = { shapes: 7, edges: 6, overlaps: 0, outside: 0, undocked: 0, crossings: 0,
    overlappingSegments: 0, touchingSegments: 0 };
  assert.deepEqual(layoutMetrics(local, bpmn.draw(local)), { ...common, routeLength: 742, bends: 5, area: 174340 });
  assert.deepEqual(layoutMetrics(upstream, bpmn.draw(upstream)), { ...common, routeLength: 611, bends: 1, area: 139920 });
});

test('reconnect updates local inverse and DI references and preserves rebinding', () => {
  const original = bpmn.layout(read('intake.bpmn')).xml;
  const xml = original.replace('<bpmn:incoming>ToReview</bpmn:incoming>',
    '<bpmn:incoming xmlns:q="urn:bpmn-mbt:intake">q:ToReview</bpmn:incoming>' +
    '<bpmn:incoming xmlns:q="urn:unrelated">q:ToReview</bpmn:incoming>')
    .replace('bpmnElement="ToReview"', 'bpmnElement="ToReview" sourceElement="Received_di" targetElement="Review_di"');
  const editor = bpmn.createEditor({xml});
  try {
    const result = editor.apply({type:'reconnect',id:'ToReview',source:'Received',target:'Decision'});
    const refs = result.model.references.filter(r=>r.text==='q:ToReview');
    assert.equal(refs.length,1);
    assert.equal(refs[0].target,undefined);
    assert(result.xml.includes('targetElement="Decision_di"'));
    assert(result.model.references.some(r=>r.property==='incoming' && r.text==='ToReview' && result.model.elements[r.owner].id==='Decision'));
    assert.equal(editor.undo().xml,bpmn.stringify({xml}));
  } finally { editor.dispose(); }
});

test('both bindings bound default history and discard redo only on a successful branch', () => {
  for (const api of [bpmn,wasm]) {
    const editor = api.createEditor({xml:'<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:h"><process id="P"/></definitions>'});
    try {
      for (let i=0;i<51;i++) editor.apply({type:'setName',id:'P',name:String(i)});
      for (let i=0;i<50;i++) assert(editor.undo().canRedo);
      assert.equal(editor.state().canUndo,false);
      assert.throws(()=>editor.apply({type:'delete',id:'none'}));
      assert.equal(editor.state().canRedo,true);
      assert.equal(editor.apply({type:'setName',id:'P',name:'branch'}).canRedo,false);
    } finally {editor.dispose();}
  }
});

test('label style and anonymous repeated shape occurrences are reported separately', () => {
  const original = bpmn.layout(read('intake.bpmn')).xml;
  const shape = original.match(/<(?:\w+:)?BPMNShape\b[^>]*bpmnElement="Review"[\s\S]*?<\/(?:\w+:)?BPMNShape>/)[0];
  const anon = shape.replace(/ id="[^"]+"/,'');
  const before = original.replace(shape,anon+anon);
  const tinted = anon.replace('bpmnElement=', 'xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" bioc:stroke="blue" bpmnElement=');
  assert.equal(bpmn.diff({xml:before},{xml:original.replace(shape,tinted+anon)}).geometry.length,1);
  const styled = original.replace('</bpmndi:BPMNDiagram>','<bpmndi:BPMNLabelStyle id="style"><dc:Font xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" name="serif" size="14"/></bpmndi:BPMNLabelStyle></bpmndi:BPMNDiagram>')
    .replace(shape,shape.replace('</bpmndi:BPMNShape>','<bpmndi:BPMNLabel labelStyle="style" xmlns:c="http://www.omg.org/spec/BPMN/non-normative/color/1.0" c:color="blue"/></bpmndi:BPMNShape>'));
  const after = styled.replace('size="14"','size="17"');
  assert.equal(bpmn.diff({xml:styled},{xml:after}).geometry[0].id,'style');
  assert.match(bpmn.renderSvg({xml:after}),/font-size="17"/);
  assert.match(bpmn.renderSvg({xml:after}),/fill="blue"/);
});

test('DI glyph variants remain distinguishable for instantiation, bands and collections', () => {
  const doc = read('notation.bpmn');
  const process = bpmn.draw(doc,'Diagram_P');
  const byId = Object.fromEntries(process.shapes.map(s=>[s.id,s]));
  assert.equal(byId.InstantiateExclusive.symbol,'InstantiatingEventGateway');
  assert.equal(byId.InstantiateParallel.symbol,'ParallelEventGateway');
  assert.equal(byId.InstantiateReceive.symbol,'InstantiatingReceiveTask');
  assert.deepEqual(byId.Collection.markers,['parallel']);
  assert(byId.TriggeredSub.dashed);
  assert(byId.NonInterruptingStart.dashed);
  const choreography = bpmn.draw(doc,'Diagram_Ch');
  assert.deepEqual(choreography.shapes.filter(s=>s.kind==='participant-band').map(s=>s.band_message),['top_initiating','bottom_non_initiating']);
  assert.deepEqual(choreography.shapes.find(s=>s.id==='RepeatingChoreography').markers,['sequential']);
  assert.equal(bpmn.draw(doc,'Diagram_C').edges[0].kind,'conversation-link');
});

test('interoperable export preserves reference targets through pinned bpmn-moddle', async () => {
  const input = fixture('qnames.bpmn')
    .replace('sourceRef="tns:A"', 'sourceRef="&#9;tns:A  "')
    .replace('targetRef="tns:B"', 'targetRef=" B&#10;"')
    .replace('<incoming>tns:F</incoming>', '<incoming> \nF\t </incoming>')
    .replace('<outgoing>tns:F</outgoing>', '<outgoing> \ntns:F\t </outgoing>');
  const original = bpmn.parse(input);
  const output = bpmn.stringifyInteroperable(original);
  assert.equal(bpmn.stringify(original), original.xml);
  assert.match(original.xml, /sourceRef="[^"]*tns:A  "/);
  assert.deepEqual(localProjection(bpmn.parse(output)), localProjection(original));
  for (const api of [bpmn, wasm]) {
    assert.equal(api.stringifyInteroperable(original), output);
    assert.equal(api.stringifyInteroperable(original, { preserveDocumentation: true }), output);
    assert.equal(api.stringifyInteroperable({ xml: output }), output);
  }
  const moddle = new BpmnModdle();
  for (const xml of [output, (await moddle.toXML((await moddle.fromXML(output)).rootElement)).xml]) {
    const { elementsById: e, warnings } = await moddle.fromXML(xml);
    assert.deepEqual(warnings, []);
    assert.equal(e.F.sourceRef, e.A);
    assert.equal(e.F.targetRef, e.B);
    assert.deepEqual(e.A.outgoing, [e.F]);
    assert.deepEqual(e.B.incoming, [e.F]);
    assert.deepEqual(e.Lane.flowNodeRef, [e.A, e.B]);
    assert.equal(e.Plane.bpmnElement, e.P);
    assert.equal(e.Shape.bpmnElement, e.A);
  }
  const result = invokeCLI('normalize', '--interoperable', fixturePath('qnames.bpmn'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, bpmn.stringifyInteroperable({ xml: fixture('qnames.bpmn') }) + '\n');
});

test('interoperable export preserves unresolved spelling, scopes and XML fragments', () => {
  const input = fixture('qnames.bpmn')
    .replace('<process id="P">', '<process id="P" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:custom="urn:fixture:custom">')
    .replace('<task id="A"><outgoing>tns:F</outgoing></task>', '<task id="A"><extensionElements><custom:tracking target="tns:A"/></extensionElements><outgoing> \n<![CDATA[tn]]><!--keep--><?hint keep?>s:F\t </outgoing></task>')
    .replace('<incoming>tns:F</incoming>', '<incoming xmlns:tns="urn:external">tns:F</incoming>')
    .replace('sourceRef="tns:A" targetRef="tns:B"/>', 'sourceRef="&#9;tns:A  " targetRef="tns:B" custom:target="tns:A"><conditionExpression xsi:type="formalExpression">tns:A</conditionExpression></sequenceFlow><task id="B"/><sequenceFlow id="Unresolved" sourceRef="tns:Missing"/>');
  for (const api of [bpmn, wasm]) {
    const doc = api.parse(input, [registered]);
    const expected = doc.xml
      .replace(/sourceRef="(?:&#x9;|&#9;)tns:A  "/, 'sourceRef="A"')
      .replace('<flowNodeRef>tns:A</flowNodeRef>', '<flowNodeRef>A</flowNodeRef>')
      .replace(/<outgoing>\s*<!\[CDATA\[tn\]\]><!--keep--><\?hint keep\?>s:F\s*<\/outgoing>/, '<outgoing><![CDATA[]]><!--keep--><?hint keep?>F</outgoing>')
      .replace('bpmnElement="tns:P"', 'bpmnElement="P"')
      .replace('bpmnElement="tns:A"', 'bpmnElement="A"');
    assert.notEqual(expected, doc.xml);
    assert.equal(api.stringifyInteroperable(doc), expected);
    assert.equal(api.stringify(doc), doc.xml);
  }
});

test('interoperable export preserves BPMN documentation only when opted in', () => {
  const extension = '<bpmn:extensionElements><bpmn:relationship type="example"><bpmn:source>flow:Review</bpmn:source><bpmn:target>flow:Decision</bpmn:target></bpmn:relationship></bpmn:extensionElements>';
  const input = withDocumentationQNames(fixture('intake.bpmn')).replace(documentation, documentation + extension);
  for (const api of [bpmn, wasm]) {
    const doc = api.parse(input);
    const original = doc.xml;
    const expected = original
      .replace('>flow:ToDecision<', '>ToDecision<')
      .replace('messageRef="flow:Request"', 'messageRef="Request"');
    assert(original.includes('messageRef="flow:Request"'));
    assert(original.includes('>flow:ToDecision<'));
    const legacy = expected.replace(documentation, legacyDocumentation);
    assert(original.includes(documentation));
    assert(expected.includes(extension));
    assert.equal(api.stringifyInteroperable(doc), legacy);
    assert.equal(api.stringifyInteroperable(doc, { preserveDocumentation: false }), legacy);
    assert.equal(api.stringifyInteroperable(doc, { preserveDocumentation: true }), expected);
    assert.equal(api.stringify(doc), original);
    assert.equal(doc.xml, original);
  }
});
