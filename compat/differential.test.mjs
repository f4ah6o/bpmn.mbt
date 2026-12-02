import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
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

const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const schema = (name) => JSON.parse(readFileSync(new URL('../upstream/schema/' + name + '.json', import.meta.url)));
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const cli = new URL('../_build/native/release/build/cmd/cmd.exe', import.meta.url).pathname;
const fixturePath = (name) => new URL('./fixtures/' + name, import.meta.url).pathname;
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

function descend(node, visit, owner) {
  visit(node, owner);
  for (const property of node.$descriptor.properties ?? []) {
    if (property.isAttr || property.isReference || property.isVirtual || property.isBody) continue;
    const children = property.isMany ? node.get(property.name) : [node.get(property.name)];
    for (const child of children ?? []) {
      if (child?.$descriptor) descend(child, visit, node);
    }
  }
}

function upstreamProjection(root) {
  const elements = [];
  const references = [];
  descend(root, (node, parent) => {
    if (!node.id || node.$descriptor.isGeneric) return;
    elements.push([node.id, node.$type, parent?.id ?? '', node.name ?? ''].join('|'));
    for (const property of node.$descriptor.properties) {
      if (!property.isReference || property.isVirtual) continue;
      const values = property.isMany ? node.get(property.name) : [node.get(property.name)];
      for (const target of values) if (target?.id) references.push([node.id, property.name, target.id].join('|'));
    }
  });
  return { elements: elements.sort(), references: references.sort() };
}

function localProjection(document) {
  const { elements, references } = document.model;
  return {
    elements: elements.filter((e) => e.id && e.type_name).map((e) => [
      e.id, e.type_name, elements[e.parent]?.id ?? '',
      e.attributes.find((attr) => attr.name === 'name' && attr.uri === '')?.value ?? '',
    ].join('|')).sort(),
    references: references.flatMap((r) => {
      const owner = elements[r.owner]?.id;
      const target = elements[r.target]?.id;
      return owner && target ? [[owner, r.property, target].join('|')] : [];
    }).sort(),
  };
}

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
