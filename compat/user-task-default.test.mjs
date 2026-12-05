import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateBpmnWithJaxp } from './fixtures/validate-bpmn.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/task-default/${name}.bpmn`, import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const source = fixture('no-default');
const review = '<bpmn:userTask id="Review" name="Review"/>';
const fallback = '<bpmn:sequenceFlow id="Fallback" sourceRef="Review" targetRef="Exception"/>';
const target = '<bpmn:userTask id="Exception" name="Exception"/>';
const incoming = '<bpmn:sequenceFlow id="In" sourceRef="Start" targetRef="Review"/>';
const namespaces = source.replace('<bpmn:definitions ', '<bpmn:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:ext="urn:ext" xmlns:local="urn:sim-default" ');
const withIncomingCondition = (id, type) => namespaces.replace(incoming,
  incoming.replace('/>', `><bpmn:conditionExpression id="${id}" xsi:type="${type}"/></bpmn:sequenceFlow>`));
const command = flowId => ({ type: 'setUserTaskDefault', id: 'Review', flowId });
const choice = id => ({ id, name: '' });
const diagnostic = code => error => error.diagnostic?.code === code;

const diagramNamespaces = namespaces.replace('<bpmn:definitions ',
  '<bpmn:definitions xmlns:viz="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" ');
const withDiagram = (xml, diagram) => xml.replace('</bpmn:definitions>', diagram + '</bpmn:definitions>');
const bounds = '<dc:Bounds x="10" y="20" width="100" height="80"/>';
const waypoints = '<di:waypoint x="110" y="60"/><di:waypoint x="200" y="60"/>';
const padQName = name => ` &#9;${name}&#10;&#13; `;
const padTypes = xml => xml.replaceAll(/xsi:type="([^"]+)"/g, (_, name) => `xsi:type="${padQName(name)}"`);
const typedEndpoint = (tag, type, declarations = '') => namespaces.replace(target,
  `<bpmn:${tag}${declarations} id="Exception" name="Exception" xsi:type="${type}"/>`);
const endpointQNames = [
  ['padded derived task', typedEndpoint('task', ' bpmn:tUserTask '), true],
  ['padded type on abstract declaration', typedEndpoint('flowElement', padQName('bpmn:tUserTask')), true],
  ['padded unprefixed type in the BPMN namespace', typedEndpoint('task', padQName('tUserTask'),
    ' xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"'), true],
  ['wrong local name', typedEndpoint('task', padQName('bpmn:UserTask')), false],
  ['wrong namespace binding', typedEndpoint('task', padQName('ext:tUserTask')), false],
  ['unbound prefix', typedEndpoint('task', padQName('missing:tUserTask')), false],
  ['internal XML whitespace', typedEndpoint('task', padQName('bpmn:&#9;tUserTask')), false],
  ['non-XML whitespace', typedEndpoint('task', '&#160;bpmn:tUserTask&#160;'), false],
  ['incompatible derivation', typedEndpoint('userTask', padQName('bpmn:tManualTask')), false],
];

test('User Task default BPMN and DI QName cases against BPMN20.xsd with JAXP', async t => {
  const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
  const directory = mkdtempSync(join(tmpdir(), 'bpmn-default-qnames-'));
  try {
    const documents = [
      ...endpointQNames,
      ['padded DI types with distinct IDs', withDiagram(diagramNamespaces, padTypes(standardDiagram({}, true))), true],
      ['padded DI type with a colliding ID',
        withDiagram(diagramNamespaces, padTypes(standardDiagram({ Shape: ' Exception ' }, true))), false],
    ];
    const cases = documents.map(([label, xml, valid], index) => {
      const file = join(directory, index + '.bpmn');
      writeFileSync(file, xml);
      return { label, file, valid };
    });
    const unavailable = await validateBpmnWithJaxp(schema, ...cases.filter(c => c.valid).map(c => c.file));
    if (unavailable) {
      t.skip(unavailable);
      return;
    }
    for (const { label, file, valid } of cases) {
      if (!valid) {
        await assert.rejects(validateBpmnWithJaxp(schema, file),
          error => error.code === 1 && /org\.xml\.sax\.SAXParseException/.test(error.stderr), label);
      }
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

function standardDiagram(idOverrides = {}, typed = false) {
  const ids = { Diagram: 'Diagram', Plane: 'Plane', Shape: 'Shape', Edge: 'Edge',
    ShapeLabel: 'ShapeLabel', EdgeLabel: 'EdgeLabel', LabelStyle: 'LabelStyle',
    NestedPlane: 'NestedPlane', PlaneLabel: 'PlaneLabel', ...idOverrides };
  const member = (name, content, reference) => {
    const tag = typed ? 'di:DiagramElement' : `viz:BPMN${name}`;
    const type = typed ? ` xsi:type="viz:BPMN${name}"` : '';
    return `<${tag}${type} id="${ids[name]}" bpmnElement="${reference}">${content}<viz:BPMNLabel id="${ids[name + 'Label']}" labelStyle="LabelStyle"/></${tag}>`;
  };
  const members = member('Shape', bounds, 'Review') + member('Edge', waypoints, 'Fallback');
  const planeContent = typed
    ? `<di:DiagramElement xsi:type="viz:BPMNPlane" id="${ids.NestedPlane}">`
      + `<di:DiagramElement xsi:type="viz:BPMNLabel" id="${ids.PlaneLabel}"/>`
      + members + '</di:DiagramElement>'
    : members;
  return `<viz:BPMNDiagram id="${ids.Diagram}" documentation="Diagram metadata">`
    + `<viz:BPMNPlane id="${ids.Plane}" bpmnElement="P">`
    + planeContent
    + '</viz:BPMNPlane>'
    + `<viz:BPMNLabelStyle id="${ids.LabelStyle}"><dc:Font name="Example" size="12"/></viz:BPMNLabelStyle>`
    + '</viz:BPMNDiagram>';
}

function assertRoutes(api, xml, expected) {
  const doc = api.parse(xml);
  assert.deepEqual(api.validateSimulation(doc, 'P'), []);
  const simulator = api.createSimulator(doc, 'P');
  try {
    assert.deepEqual(simulator.step().tokens.map(token => token.at), ['Review']);
    assert.deepEqual(simulator.step().tokens.map(token => token.at), expected);
  } finally { simulator.dispose(); }
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`User Task default endpoint xsi:type uses XML QName whitespace · ${backend}`, async t => {
    for (const [label, xml, valid] of endpointQNames) {
      await t.test(label, () => {
        const doc = api.parse(xml);
        const editor = api.createEditor(doc);
        try {
          const before = editor.state();
          assert.deepEqual(editor.userTaskDefaultOptions('Review')?.alternatives,
            valid ? [choice('Proceed'), choice('Fallback')] : [choice('Proceed')]);
          if (!valid) {
            assert.throws(() => editor.apply(command('Fallback')), diagnostic('invalid-default-flow'));
            assert.deepEqual(editor.state(), before);
            return;
          }
          assert.ok(before.xml.includes(xml.match(/xsi:type="[^"]+"/)[0]));
          const saved = editor.apply(command('Fallback')).xml;
          assert.equal(saved, before.xml.replace(review, review.replace('/>', ' default="Fallback"/>')));
          const reopened = api.createEditor(api.parse(saved));
          try {
            assert.equal(reopened.userTaskDefaultOptions('Review')?.current?.id, 'Fallback');
            assert.equal(reopened.apply(command(null)).xml, before.xml);
          } finally { reopened.dispose(); }
          assert.equal(editor.undo().xml, before.xml);
        } finally { editor.dispose(); }
      });
    }
  });

  test(`set, undo, reopen and clear the User Task default · ${backend}`, () => {
    const editor = api.createEditor(api.parse(source));
    try {
      const before = editor.state().xml;
      assert.deepEqual(editor.userTaskDefaultOptions('Review'), { alternatives: [choice('Proceed'), choice('Fallback')] });
      assert.equal(editor.gatewayDefaultOptions('Review'), null);
      assertRoutes(api, before, ['Accepted', 'Exception']);
      assert.throws(() => editor.apply(command(undefined)), diagnostic('invalid-default-flow'));
      assert.throws(() => editor.apply(command(null)), diagnostic('unchanged-default-flow'));
      assert.equal(editor.state().canUndo, false);

      const saved = editor.apply(command('Fallback')).xml;
      assert.equal(saved, before.replace(review, review.replace('/>', ' default="Fallback"/>')));
      assert.equal(saved, api.stringify(api.parse(fixture('default-with-ordinary'))));
      assert.equal(editor.undo().xml, before);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, saved);

      const reopened = api.createEditor(api.parse(saved));
      try {
        assert.deepEqual(reopened.userTaskDefaultOptions('Review'), {
          reference: 'Fallback', current: choice('Fallback'), alternatives: [choice('Proceed')],
        });
        assertRoutes(api, saved, ['Accepted']);
        assert.throws(() => reopened.apply(command('Fallback')), diagnostic('unchanged-default-flow'));
        assert.equal(reopened.state().canUndo, false);
        const cleared = reopened.apply(command(null)).xml;
        assert.equal(cleared, before);
        assertRoutes(api, cleared, ['Accepted', 'Exception']);
        assert.equal(reopened.undo().xml, saved);
        assert.equal(reopened.state().canUndo, false);
      } finally { reopened.dispose(); }
    } finally { editor.dispose(); }
  });

  test(`User Task options and commands reject the same unsupported owners · ${backend}`, async t => {
    const variants = [
      ['generic task', '<bpmn:task id="Review"/>'],
      ['exclusive gateway', '<bpmn:exclusiveGateway id="Review"/>'],
      ['foreign QName', '<ext:userTask id="Review"/>'],
      ['typed task', '<bpmn:task id="Review" xsi:type="bpmn:tUserTask"/>'],
      ['unknown xsi:type', '<bpmn:userTask id="Review" xsi:type="ext:Unknown"/>'],
      ['nil', '<bpmn:userTask id="Review" xsi:nil="true"/>'],
      ['metadata owner', `<bpmn:extensionElements>${review}</bpmn:extensionElements>`],
      ['foreign default', '<bpmn:userTask id="Review" ext:default="Fallback"/>'],
      ['qualified default collision', '<bpmn:userTask id="Review" default="Fallback" bpmn:default="Proceed"/>'],
      ['default child', '<bpmn:userTask id="Review" default="Fallback"><bpmn:default>Proceed</bpmn:default></bpmn:userTask>'],
      ['id collision', '<bpmn:userTask id="Review" ext:id="Other"/>'],
      ['duplicate ID', review + review],
      ['duplicate ID omitted from the index', review + '<bpmn:userTask id="Review" xsi:type="dc:Bounds"/>'],
      ['duplicate owner ID on a malformed condition expression', review,
        () => withIncomingCondition('Review', 'dc:Bounds')],
      ['process in metadata', review, xml => xml.replace('<bpmn:process ', '<ext:metadata><bpmn:process ')
        .replace('</bpmn:process>', '</bpmn:process></ext:metadata>')],
    ];
    for (const [label, replacement, wrap = xml => xml] of variants) {
      await t.test(label, () => {
        const editor = api.createEditor(api.parse(wrap(namespaces.replace(review, replacement))));
        try {
          const before = editor.state().xml;
          assert.equal(editor.userTaskDefaultOptions('Review'), null, label);
          assert.throws(() => editor.apply(command('Fallback')), undefined, label);
          assert.throws(() => editor.apply(command(null)), undefined, label);
          assert.equal(editor.state().xml, before, label);
          assert.equal(editor.state().canUndo, false, label);
        } finally { editor.dispose(); }
      });
    }
  });

  test(`User Task defaults require effective single BPMN FlowNode endpoint references · ${backend}`, async t => {
    const reference = { type: 'FlowNode', isAttr: true, isReference: true };
    for (const endpoint of ['sourceRef', 'targetRef']) {
      for (const [label, property, prefix, uri] of [
        ['string', { type: 'String', isAttr: true }],
        ['many', { ...reference, isMany: true }],
        ['wrong reference type', { ...reference, type: 'SequenceFlow' }],
        ['reference element', { ...reference, isAttr: false }],
        ['fabricated FlowNode type', { ...reference, type: 'ext:FlowNode' }],
        ['foreign declaration', { ...reference, type: 'bpmn:FlowNode', replaces: `bpmn:SequenceFlow#${endpoint}` }, 'ext', 'urn:ext'],
        ['standard semantics', reference],
      ]) {
        await t.test(`${endpoint} · ${label}`, () => {
          const supported = label === 'standard semantics';
          const descriptor = {
            name: 'EndpointTrait', prefix: prefix ?? 'bpmn',
            uri: uri ?? 'http://www.omg.org/spec/BPMN/20100524/MODEL',
            types: [{
              name: 'EndpointTrait', extends: ['bpmn:SequenceFlow'],
              properties: [{ name: endpoint, ...property }],
            }],
          };
          const extensions = [descriptor];
          if (label === 'fabricated FlowNode type') {
            extensions.push({
              name: 'FakeNode', prefix: 'ext', uri: 'urn:ext',
              types: [{ name: 'FlowNode' }],
            });
          }
          const doc = api.parse(source, extensions);
          if (label === 'string' || label === 'foreign declaration') {
            assert.equal(doc.model.references.filter(ref => ref.property === endpoint).length, 0);
          }
          const editor = api.createEditor(doc);
          try {
            const before = editor.state();
            assert.deepEqual(editor.userTaskDefaultOptions('Review'), {
              alternatives: supported ? [choice('Proceed'), choice('Fallback')] : [],
            });
            if (supported) {
              assert.equal(editor.apply(command('Fallback')).xml,
                before.xml.replace(review, review.replace('/>', ' default="Fallback"/>')));
            } else {
              assert.throws(() => editor.apply(command('Fallback')), diagnostic('invalid-default-flow'));
              assert.deepEqual(editor.state(), before);
            }
          } finally { editor.dispose(); }
        });
      }
    }
  });

  test(`User Task defaults require an effective single BPMN SequenceFlow reference · ${backend}`, async t => {
    const replacement = {
      name: 'Replacement', prefix: 'bpmn', uri: 'http://www.omg.org/spec/BPMN/20100524/MODEL',
      xml: { tagAlias: 'lowerCase', typePrefix: 't' },
    };
    for (const [label, property] of [
      ['string (Task replacement)', { type: 'String', isAttr: true }],
      ['many', { type: 'SequenceFlow', isAttr: true, isReference: true, isMany: true }],
      ['wrong reference type', { type: 'FlowNode', isAttr: true, isReference: true }],
      ['reference element', { type: 'SequenceFlow', isReference: true }],
      ['standard semantics', { type: 'SequenceFlow', isAttr: true, isReference: true }],
    ]) {
      await t.test(label, () => {
        const supported = label === 'standard semantics';
        const descriptor = { ...replacement, types: [{
          name: 'Task', superClass: ['Activity', 'InteractionNode'], extends: ['UserTask'],
          properties: [{ name: 'default', ...property }],
        }] };
        const raw = supported ? 'Proceed' : 'custom text';
        const doc = api.parse(source.replace(review, review.replace('/>', ` default="${raw}"/>`)), [descriptor]);
        assert.equal(doc.model.references.filter(ref => ref.property === 'default').length,
          property.isReference && property.isAttr ? (property.isMany ? 2 : 1) : 0, label);
        const editor = api.createEditor(doc);
        try {
          const before = editor.state();
          if (!supported) {
            assert.equal(editor.userTaskDefaultOptions('Review'), null, label);
            assert.throws(() => editor.apply(command('Fallback')), diagnostic('invalid-default-user-task'), label);
            assert.throws(() => editor.apply(command(null)), diagnostic('invalid-default-user-task'), label);
            assert.deepEqual(editor.state(), before, label);
            return;
          }
          assert.deepEqual(editor.userTaskDefaultOptions('Review'), {
            reference: 'Proceed', current: choice('Proceed'), alternatives: [choice('Fallback')],
          });
          const saved = editor.apply(command('Fallback')).xml;
          assert.equal(saved, before.xml.replace('default="Proceed"', 'default="Fallback"'));
          assert.equal(editor.undo().xml, before.xml);
          assert.equal(editor.redo().xml, saved);
          assert.equal(editor.apply(command(null)).xml, saved.replace(' default="Fallback"', ''));
          assert.equal(editor.undo().xml, saved);
          assert.equal(api.stringify(doc), before.xml);
        } finally { editor.dispose(); }
      });
    }
  });

  test(`User Task options and commands reject the same ineligible flows · ${backend}`, async t => {
    const variants = [
      ['baseline', namespaces, ['In', 'AcceptedDone']],
      ['condition', namespaces.replace(fallback, fallback.replace('/>', '><bpmn:conditionExpression/></bpmn:sequenceFlow>'))],
      ['expression property', namespaces.replace(fallback, fallback.replace('/>', '><bpmn:formalExpression/></bpmn:sequenceFlow>'))],
      ['condition attribute', namespaces.replace(fallback, fallback.replace('/>', ' conditionExpression="true"/>'))],
      ['duplicate flow', namespaces.replace(fallback, fallback + fallback)],
      ['duplicate target', namespaces.replace(target, target + target)],
      ['duplicate flow omitted from the index', namespaces.replace(fallback, fallback + '<bpmn:sequenceFlow id="Fallback" xsi:type="dc:Bounds"/>')],
      ['duplicate target omitted from the index', namespaces.replace(target, target + '<bpmn:userTask id="Exception" xsi:type="dc:Bounds"/>')],
      ['duplicate flow ID on a malformed condition expression', withIncomingCondition('Fallback', 'dc:Bounds')],
      ['duplicate target ID on a malformed condition expression', withIncomingCondition('Exception', 'dc:Bounds')],
      ['duplicate target ID on a standard condition expression', withIncomingCondition('Exception', 'bpmn:tFormalExpression')],
      ['duplicate ID below an unindexed BPMN property QName', namespaces.replace(target,
        target + '<bpmn:task><bpmn:ioSpecification xsi:type="dc:Bounds"><bpmn:dataInput id="Exception" xsi:type="dc:Bounds"/></bpmn:ioSpecification></bpmn:task>')],
      ['raw ID collision in another process', namespaces.replace('</bpmn:definitions>',
        '<bpmn:process id="Other"><bpmn:task id="Exception" xsi:type="dc:Bounds"/></bpmn:process></bpmn:definitions>')],
      ['missing target', namespaces.replace(target, '')],
      ['non-node target', namespaces.replace(target, '<bpmn:dataObject id="Exception"/>')],
      ['invalid target QName/type pair', namespaces.replace(target, '<bpmn:dataObject id="Exception" xsi:type="bpmn:tTask"/>')],
      ['interactionNode is not a FlowElement declaration', namespaces.replace(target, '<bpmn:interactionNode id="Exception" xsi:type="bpmn:tTask"/>')],
      ['baseElement is not a FlowElement declaration', namespaces.replace(target, '<bpmn:baseElement id="Exception" xsi:type="bpmn:tUserTask"/>')],
      ['BPMN QName in extension data', namespaces.replace(target, `<bpmn:extensionElements>${target}</bpmn:extensionElements>`)],
      ['foreign QName with a BPMN type', namespaces.replace(target, '<ext:task id="Exception" xsi:type="bpmn:tTask"/>')],
      ['unknown target xsi:type', namespaces.replace(target, '<bpmn:userTask id="Exception" xsi:type="ext:Unknown"/>')],
      ['abstract target without a concrete xsi:type', namespaces.replace(target, '<bpmn:flowElement id="Exception" xsi:type="bpmn:tFlowNode"/>')],
      ['padded Start Event type', typedEndpoint('flowElement', padQName('bpmn:tStartEvent'))],
      ['padded Boundary Event type', typedEndpoint('flowElement', padQName('bpmn:tBoundaryEvent'))
        .replace('id="Exception"', 'id="Exception" attachedToRef="Review"')],
      ['padded event Subprocess type', typedEndpoint('flowElement', padQName('bpmn:tSubProcess'))
        .replace('id="Exception"', 'id="Exception" triggeredByEvent=" &#9;1 "')],
      ['nil target', namespaces.replace(target, '<bpmn:userTask id="Exception" xsi:nil="true"/>')],
      ...['true', ' true ', ' &#x9;1&#xA;&#xD; '].map(raw => [
        `event subprocess target (${raw})`, namespaces.replace(target, `<bpmn:subProcess id="Exception" triggeredByEvent="${raw}"/>`),
      ]),
      ['cross-scope target', namespaces.replace(target, `<bpmn:subProcess id="Nested">${target}</bpmn:subProcess>`)],
      ['cross-scope flow', namespaces.replace(fallback, `<bpmn:subProcess id="Nested">${fallback}</bpmn:subProcess>`)],
      ['foreign flow', namespaces.replace(fallback, fallback.replace('bpmn:', 'ext:'))],
      ['typed flow', namespaces.replace(fallback, fallback.replace('bpmn:sequenceFlow', 'bpmn:flowElement xsi:type="bpmn:tSequenceFlow"'))],
      ['foreign source', namespaces.replace(fallback, fallback.replace('sourceRef="Review"', 'sourceRef="ext:Review"'))],
      ['foreign target', namespaces.replace(fallback, fallback.replace('targetRef="Exception"', 'targetRef="ext:Exception"'))],
      ['attribute collision', namespaces.replace(fallback, fallback.replace('/>', ' bpmn:targetRef="Accepted"/>'))],
      ['endpoint child', namespaces.replace(fallback, fallback.replace('/>', '><bpmn:sourceRef>Accepted</bpmn:sourceRef></bpmn:sequenceFlow>'))],
    ];
    for (const [label, xml, rejected = ['Fallback']] of variants) {
      await t.test(label, () => {
        const editor = api.createEditor(api.parse(xml));
        try {
          const before = editor.state().xml;
          const allowed = label === 'baseline' ? ['Proceed', 'Fallback'] : ['Proceed'];
          assert.deepEqual(editor.userTaskDefaultOptions('Review')?.alternatives.map(flow => flow.id), allowed, label);
          for (const id of rejected) assert.throws(() => editor.apply(command(id)), undefined, label);
          assert.equal(editor.state().xml, before, label);
          assert.equal(editor.state().canUndo, false, label);
          for (const id of allowed) {
            editor.apply(command(id));
            assert.equal(editor.userTaskDefaultOptions('Review')?.current?.id, id, label);
            assert.equal(editor.undo().xml, before, label);
          }
        } finally { editor.dispose(); }
      });
    }
  });

  test(`eligible endpoints and failed batches preserve XML and history · ${backend}`, () => {
    for (const endpoint of [
      '<bpmn:task id="Exception" xsi:type="bpmn:tUserTask"/>',
      '<bpmn:flowElement id="Exception" xsi:type="bpmn:tTask"/>',
      '<bpmn:flowElement id="Exception" xsi:type="bpmn:tUserTask"/>',
      '<bpmn:subProcess id="Exception" triggeredByEvent=" &#x9;false&#xA; "/>',
    ]) {
      const xml = namespaces.replace(target, endpoint).replace(review,
        '<bpmn:extensionElements><bpmn:userTask id="Review" xsi:type="dc:Bounds"/><bpmn:conditionExpression id="Fallback" xsi:type="dc:Bounds"/></bpmn:extensionElements>' + review);
      const doc = api.parse(xml);
      const editor = api.createEditor(doc);
      try {
        const before = editor.state().xml;
        assert.deepEqual(editor.userTaskDefaultOptions('Review'), { alternatives: [choice('Proceed'), choice('Fallback')] });
        const saved = editor.apply(command('Fallback')).xml;
        assert.equal(saved, before.replace(review, review.replace('/>', ' default="Fallback"/>')));
        const undone = editor.undo();
        assert.equal(undone.xml, before);
        assert.equal(undone.canRedo, true);
        assert.throws(() => editor.applyBatch([command('Proceed'), command('In')]), diagnostic('invalid-default-flow'));
        assert.deepEqual(editor.state(), undone);
        assert.equal(editor.redo().xml, saved);
        assert.equal(api.stringify(doc), before);
      } finally { editor.dispose(); }
    }
  });

  test(`User Task default IDs are compared with XML whitespace normalization · ${backend}`, async t => {
    const documentedTask = (id, attributes = '') => review.replace('/>',
      `${attributes}><bpmn:documentation id="${id}">note</bpmn:documentation></bpmn:userTask>`);
    for (const [role, id] of [['owner', 'Review'], ['flow', 'Fallback'], ['endpoint', 'Exception']]) {
      for (const location of ['documentation', 'unindexed condition']) {
        await t.test(`${role} collision in ${location}`, () => {
          const hasDefault = role === 'owner' || location === 'unindexed condition';
          const defaultAttribute = hasDefault ? ' default="Fallback"' : '';
          const xml = location === 'documentation'
            ? namespaces.replace(review, documentedTask(` ${id} `, defaultAttribute))
            : withIncomingCondition(` &#x9;${id}&#xA;&#xD; `, 'dc:Bounds')
              .replace(review, review.replace('/>', `${defaultAttribute}/>`));
          const doc = api.parse(xml);
          if (location === 'unindexed condition') {
            const condition = doc.model.elements.find(element => element.tag === 'conditionExpression');
            assert.equal(condition.id, undefined);
            assert.equal(condition.attributes.find(attribute => attribute.name === 'id').value, ` \t${id}\n\r `);
          }
          const editor = api.createEditor(doc);
          try {
            const before = editor.state();
            if (role === 'owner') {
              assert.equal(editor.userTaskDefaultOptions('Review'), null);
              assert.throws(() => editor.apply(command('Fallback')), diagnostic('invalid-default-user-task'));
              assert.throws(() => editor.apply(command(null)), diagnostic('invalid-default-user-task'));
            } else {
              const expected = { alternatives: [choice('Proceed')] };
              if (hasDefault) expected.reference = 'Fallback';
              assert.deepEqual(editor.userTaskDefaultOptions('Review'), expected);
              assert.throws(() => editor.apply(command('Fallback')), diagnostic('invalid-default-flow'));
            }
            assert.deepEqual(editor.state(), before);
          } finally { editor.dispose(); }
        });
      }
    }

    await t.test('distinct padded ID and concrete typed FlowNode', () => {
      const xml = namespaces.replace(review, documentedTask(' Note '))
        .replace(target, '<bpmn:flowElement id="Exception" xsi:type="bpmn:tTask"/>');
      const editor = api.createEditor(api.parse(xml));
      try {
        const before = editor.state().xml;
        assert.ok(before.includes('<bpmn:documentation id=" Note ">note</bpmn:documentation>'));
        assert.deepEqual(editor.userTaskDefaultOptions('Review'), { alternatives: [choice('Proceed'), choice('Fallback')] });
        const saved = editor.apply(command('Fallback')).xml;
        assert.equal(saved, before.replace('<bpmn:userTask id="Review" name="Review">',
          '<bpmn:userTask id="Review" name="Review" default="Fallback">'));
        assert.equal(editor.apply(command(null)).xml, before);
      } finally { editor.dispose(); }
    });
  });

  test(`recognize local QName references and clear an unavailable default · ${backend}`, () => {
    const input = namespaces.replace(review, review.replace('/>', ' default="  local:Fallback  "/>'))
      .replace(fallback, fallback.replace('="Review"', '="  local:Review  "').replace('="Exception"', '="local:Exception"'))
      .replace('<bpmn:startEvent', '<bpmn:subProcess id="Nested"><bpmn:startEvent')
      .replace('</bpmn:process>', '</bpmn:subProcess></bpmn:process>');
    for (const [raw, expected] of [['  local:Fallback  ', choice('Fallback')], ['ext:Fallback', undefined]]) {
      const editor = api.createEditor(api.parse(input.replace('  local:Fallback  ', raw)));
      try {
        const before = editor.state().xml;
        const options = editor.userTaskDefaultOptions('Review');
        assert.equal(options.reference, raw);
        assert.deepEqual(options.current, expected);
        assert.equal(editor.apply(command(null)).xml, before.replace(` default="${raw}"`, ''));
        assert.equal(editor.undo().xml, before);
      } finally { editor.dispose(); }
    }
  });

  test(`User Task defaults detect xs:ID collisions throughout standard diagrams · ${backend}`, async t => {
    const typedElements = ['NestedPlane', 'PlaneLabel', 'Shape', 'Edge', 'ShapeLabel', 'EdgeLabel'];
    for (const [spelling, elements] of [
      ['direct', ['Diagram', 'Plane', 'Shape', 'Edge', 'ShapeLabel', 'EdgeLabel', 'LabelStyle']],
      ['typed', typedElements],
      ['padded', typedElements],
    ]) {
      for (const element of elements) {
        for (const [role, id] of [['owner', 'Review'], ['flow', 'Fallback'], ['endpoint', 'Exception']]) {
          await t.test(`${element} (${spelling}) · ${role}`, () => {
            const diagram = standardDiagram({ [element]: ` &#x9;${id}&#xA;&#xD; ` }, spelling !== 'direct');
            const xml = withDiagram(diagramNamespaces, spelling === 'padded' ? padTypes(diagram) : diagram);
            const doc = api.parse(xml);
            const editor = api.createEditor(doc);
            try {
              const before = editor.state();
              const code = role === 'owner' ? 'invalid-default-user-task' : 'invalid-default-flow';
              assert.deepEqual(editor.userTaskDefaultOptions('Review'),
                role === 'owner' ? null : { alternatives: [choice('Proceed')] });
              assert.throws(() => editor.apply(command('Fallback')), diagnostic(code));
              assert.deepEqual(editor.state(), before);
              assert.equal(api.stringify(doc), before.xml);
              if (role !== 'owner') {
                assert.equal(editor.apply(command('Proceed')).xml,
                  before.xml.replace(review, review.replace('/>', ' default="Proceed"/>')));
                assert.equal(editor.undo().xml, before.xml);
              }

              const resetEditor = api.createEditor(api.parse(
                xml.replace(review, review.replace('/>', ' default="  local:Fallback  "/>'))));
              try {
                const beforeReset = resetEditor.state();
                assert.deepEqual(resetEditor.userTaskDefaultOptions('Review'), role === 'owner'
                  ? null : { reference: '  local:Fallback  ', alternatives: [choice('Proceed')] });
                assert.throws(() => resetEditor.apply(command(null)), diagnostic(code));
                assert.deepEqual(resetEditor.state(), beforeReset);
              } finally { resetEditor.dispose(); }
            } finally { editor.dispose(); }
          });
        }
      }
    }
  });

  test(`User Task defaults preserve distinct diagram IDs and ignore non-owned IDs · ${backend}`, async t => {
    const nestedDiagram = standardDiagram({ Diagram: 'Review', Plane: 'Fallback', Shape: 'Exception' });
    const metadata = `<bpmn:extensionElements>${nestedDiagram}${review}${fallback}${target}</bpmn:extensionElements>`;
    const mixed = `<bpmn:documentation><ext:note>${nestedDiagram}${review}${fallback}${target}</ext:note></bpmn:documentation>`;
    const task = '<bpmn:task id="Exception" name="Exception"/>';
    const withOrdinaryEndpoint = diagramNamespaces.replace(target, task);
    for (const [label, xml] of [
      ['distinct padded IDs', withDiagram(withOrdinaryEndpoint, standardDiagram({
        Diagram: ' Diagram ', Plane: ' Plane ', Shape: ' Shape ', Edge: ' Edge ',
        ShapeLabel: ' ShapeLabel ', EdgeLabel: ' EdgeLabel ', LabelStyle: ' LabelStyle ',
      }))],
      ['distinct typed diagram IDs', withDiagram(withOrdinaryEndpoint, standardDiagram({
        NestedPlane: ' NestedPlane ', PlaneLabel: ' PlaneLabel ',
      }, true))],
      ['extension and mixed markup before semantic IDs', withDiagram(
        withOrdinaryEndpoint.replace('<bpmn:startEvent', metadata + mixed + '<bpmn:startEvent'),
        standardDiagram())],
      ['diagram extension markup', withDiagram(withOrdinaryEndpoint,
        standardDiagram().replace(bounds,
          '<di:extension><viz:BPMNLabel id="Review"/><viz:BPMNEdge id="Fallback"/><viz:BPMNShape id="Exception"/></di:extension>' + bounds))],
      ['diagram QNames in other parent contexts', withDiagram(
        withOrdinaryEndpoint.replace('<bpmn:startEvent', nestedDiagram + '<bpmn:startEvent'),
        standardDiagram().replace('</viz:BPMNPlane>', '<viz:BPMNLabelStyle id="Review"/><viz:BPMNLabel id="Fallback"/></viz:BPMNPlane>')
          .replace('</viz:BPMNDiagram>', '<viz:BPMNShape id="Exception"/></viz:BPMNDiagram>'))],
      ['invalid QName spellings on di:DiagramElement', withDiagram(withOrdinaryEndpoint,
        standardDiagram().replace('</viz:BPMNPlane>',
          '<di:DiagramElement id="Review" xsi:type=" viz:BPMNshape "/>'
          + '<di:DiagramElement id="Fallback" xsi:type=" ext:BPMNShape "/>'
          + '<di:DiagramElement id="Exception" xsi:type=" viz:&#9;BPMNShape "/></viz:BPMNPlane>'))],
      ['foreign QName, abstract DI, DC geometry and qualified IDs', withDiagram(withOrdinaryEndpoint,
        standardDiagram()
          .replace(bounds, bounds.replace('/>', ' id="Review"/>'))
          .replace(waypoints, waypoints.replace('/>', ' id="Fallback"/>'))
          .replace('<dc:Font ', '<dc:Font id="Exception" ')
          .replace('<viz:BPMNLabelStyle ', '<viz:BPMNLabelStyle ext:id="Review" ')
          .replace('</viz:BPMNPlane>', '<di:DiagramElement id="Fallback"/><di:DiagramElement id="Review" xsi:type="viz:BPMNDiagram"/><ext:BPMNShape id="Exception" xsi:type="viz:BPMNShape"/></viz:BPMNPlane>'))],
    ]) {
      await t.test(label, () => {
        const doc = api.parse(xml);
        const editor = api.createEditor(doc);
        try {
          const before = editor.state();
          if (label === 'distinct padded IDs') {
            assert.ok(before.xml.includes('id=" Diagram "'));
            assert.ok(before.xml.includes('id=" EdgeLabel "'));
          }
          const savedReview = review.replace('/>', ' default="Fallback"/>');
          const offset = before.xml.lastIndexOf(review);
          assert.ok(offset >= 0);
          const expected = before.xml.slice(0, offset) + savedReview + before.xml.slice(offset + review.length);
          assert.deepEqual(editor.userTaskDefaultOptions('Review'), { alternatives: [choice('Proceed'), choice('Fallback')] });
          assert.equal(editor.apply(command('Fallback')).xml, expected);
          assert.equal(editor.undo().xml, before.xml);
          assert.equal(editor.redo().xml, expected);
          assert.equal(editor.apply(command(null)).xml, before.xml);
          assert.equal(api.stringify(doc), before.xml);
        } finally { editor.dispose(); }
      });
    }
  });
}
