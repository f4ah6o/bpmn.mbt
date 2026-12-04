import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const bpmndi = 'http://www.omg.org/spec/BPMN/20100524/DI';
const xml = readFileSync(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8')
  .replace(/<bpmndi:BPMNDiagram id="Alternate">[\s\S]*?<\/bpmndi:BPMNDiagram>/, '')
  .replace('<bpmn:definitions ', `<bpmn:definitions xmlns:d="${bpmndi}" xmlns:foreign="urn:foreign" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" `);
const shape = 'id="S_di" bpmnElement="S"';
const child = '<bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="';
const subprocessShape = /<bpmndi:BPMNShape id="S_di"[^>]*>(.*?)<\/bpmndi:BPMNShape>/;
const options = {
  preset: 'none',
  rules: { 'no-overlapping-elements': 'warn', 'standard-size': 'warn' },
};
const cases = [
  ['true', 'isExpanded="true"', true],
  ['one', 'isExpanded="1"', true],
  ['padded true', 'isExpanded=" &#9;true&#10;&#13; "', true],
  ['padded one', 'isExpanded="&#13;&#10;1&#9; "', true],
  ['false', 'isExpanded="false"', false],
  ['zero', 'isExpanded="0"', false],
  ['padded false', 'isExpanded=" &#9;false&#10;&#13; "', false],
  ['padded zero', 'isExpanded="&#13;&#10;0&#9; "', false],
  ['absent', '', false],
  ['NBSP', 'isExpanded="\u00a0true\u00a0"', false],
  ['capital True', 'isExpanded="True"', false],
  ['foreign attribute', 'foreign:isExpanded="true"', false],
  ['foreign and unqualified attributes', 'foreign:isExpanded="true" isExpanded="0"', false],
];

// The pinned BPMN20.xsd accepts this DiagramElement substitution via xsi:type.
// Before 3600583, it rendered expanded, emitted boundary lint and allowed growth.
const sameNamedType = {
  prefix: 'bpmndi',
  uri: 'urn:foreign',
  types: [{
    name: 'BPMNShape',
    superClass: ['di:LabeledShape'],
    properties: [{ name: 'bpmnElement', isAttr: true, isReference: true, type: 'bpmn:BaseElement' }],
  }],
};
const typedCases = [
  ['canonical xsi:type', 'di:DiagramElement', 'xsi:type="bpmndi:BPMNShape" isExpanded="true"', true],
  ['namespace aliases', 'dd:DiagramElement',
    `xmlns:dd="http://www.omg.org/spec/DD/20100524/DI" xmlns:schema="http://www.w3.org/2001/XMLSchema-instance" xmlns:d="${bpmndi}" schema:type="d:BPMNShape" isExpanded=" &#9;1&#10;&#13; "`,
    true],
  ['unprefixed QName', 'di:DiagramElement', `xmlns="${bpmndi}" xsi:type="BPMNShape" isExpanded="true"`, true],
  ['empty QName prefix', 'di:DiagramElement', `xmlns="${bpmndi}" xsi:type=":BPMNShape" isExpanded="true"`, false],
  ['aliased direct shape', 'd:BPMNShape', `xmlns:d="${bpmndi}" isExpanded="true"`, true],
  ['plain DiagramElement', 'di:DiagramElement', 'isExpanded="true"', undefined],
  ['foreign DiagramElement', 'foreign:DiagramElement', 'xsi:type="bpmndi:BPMNShape" isExpanded="true"', false],
  ['foreign type attribute', 'di:DiagramElement', 'foreign:type="bpmndi:BPMNShape" isExpanded="true"', undefined],
  ['foreign expansion attribute', 'di:DiagramElement', 'xsi:type="bpmndi:BPMNShape" foreign:isExpanded="true"', false],
  ['foreign QName namespace', 'di:DiagramElement', 'xsi:type="foreign:BPMNShape" isExpanded="true"', undefined],
  ['shadowed QName prefix', 'di:DiagramElement',
    'xmlns:bpmndi="urn:foreign" xsi:type="bpmndi:BPMNShape" isExpanded="true"', undefined],
  ['same named external type with canonical registry kind', 'di:DiagramElement',
    'xsi:type="foreign:BPMNShape" isExpanded="true"', false, [sameNamedType]],
  ['registry type alias in the standard namespace', 'di:DiagramElement',
    'xsi:type="bpmndi:tBPMNShape" isExpanded="true"', false,
    [{ ...sameNamedType, uri: bpmndi, xml: { typePrefix: 't' } }]],
  ['XML whitespace around the type is preserved by the existing index', 'di:DiagramElement',
    'xsi:type=" &#9;bpmndi:BPMNShape&#10;&#13; " isExpanded="true"', undefined],
];
const directTypeCases = [
  ['registered same-name foreign type', 'xmlns:out="urn:foreign" xsi:type="out:BPMNShape"', false, [sameNamedType]],
  ['shadowed type alias', 'xmlns:d="urn:foreign" xsi:type="d:BPMNShape"', false, [sameNamedType]],
  ['undeclared type prefix', 'xsi:type="missing:BPMNShape"', false],
  ['empty type prefix', 'xsi:type=":BPMNShape"', false],
  ['internal type whitespace', 'xsi:type="bpmndi: BPMNShape"', false],
  ['non-XML type whitespace', 'xsi:type="\u00a0bpmndi:BPMNShape"', false],
  ['foreign type attribute', 'foreign:type="foreign:BPMNShape"', true, [sameNamedType]],
  ['foreign type attribute alongside xsi:type',
    'foreign:type="bpmndi:BPMNShape" xsi:type="foreign:BPMNShape"', false, [sameNamedType]],
  ['canonical type via namespace aliases',
    `xmlns:d="${bpmndi}" xmlns:schema="http://www.w3.org/2001/XMLSchema-instance" schema:type=" &#9;d:BPMNShape&#10;&#13; "`, true],
  ['canonical unprefixed type', `xmlns="${bpmndi}" xsi:type="BPMNShape"`, true],
];

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('uses the XML boolean value only for subprocess expansion · ' + name, () => {
    for (const [label, attributes, expanded] of cases) {
      const open = `<bpmndi:BPMNShape ${shape}${attributes ? ' ' + attributes : ''}>`;
      checkExpansion(api, label, 'bpmndi:BPMNShape', open, expanded);
    }
  });
  test('requires the standard DiagramElement and canonical BPMNShape type for expansion · ' + name, () => {
    for (const [label, tag, attributes, expanded, extensions] of typedCases) {
      const open = `<${tag} ${attributes} ${shape}>`;
      checkExpansion(api, label, tag, open, expanded, extensions);
    }
  });
  for (const [label, declaration, expanded, extensions] of directTypeCases) {
    for (const [valueLabel, value] of [['true', 'true'], ['padded 1', ' &#9;1&#10;&#13; ']]) {
      test(`direct BPMNShape expansion with ${label} and ${valueLabel} · ${name}`, () => {
        const open = `<bpmndi:BPMNShape ${declaration} ${shape} isExpanded="${value}">`;
        checkExpansion(api, label, 'bpmndi:BPMNShape', open, expanded, extensions);
      });
    }
  }
}

function checkExpansion(api, label, tag, open, expanded, extensions) {
  const fragment = `${open}${xml.match(subprocessShape)[1]}</${tag}>`;
  const source = xml.replace(subprocessShape, fragment);
  const inside = api.parse(source, extensions);
  const outside = api.parse(source.replace(`${child}110"`, `${child}350"`), extensions);
  const drawnShape = api.draw(inside, 'D').shapes.find(item => item.id === 'S');
  assert.equal(drawnShape?.expanded, expanded, label);

  for (const [doc, isOutside] of [[inside, false], [outside, true]]) {
    const issues = api.lint(doc, options);
    const boundary = issues.filter(d => d.element_id === 'A' && d.code === 'no-overlapping-elements'
      && d.message === 'Element is outside of parent boundary');
    const size = issues.filter(d => d.element_id === 'S' && d.code === 'standard-size');
    assert.equal(boundary.length, expanded && isOutside ? 1 : 0, label);
    assert.equal(size.length, expanded === false ? 1 : 0, label);
  }

  const serialized = api.stringify(inside);
  assert.ok(serialized.includes(fragment), label);
  const editor = api.createEditor(inside);
  try {
    const grow = () => editor.moveTaskGrowingSubprocess({ diagramKey: 'D', diKey: 'A_di' }, { x: 290, y: 240 });
    const before = editor.state();
    assert.equal(before.xml, serialized, label);
    if (expanded) {
      grow();
      assert.deepEqual(editor.draw('D').shapes.find(item => item.id === 'S').bounds,
        { x: 80, y: 80, width: 314, height: 226 }, label);
      assert.equal(editor.undo().xml, before.xml, label);
    } else {
      const first = editor.apply({ type: 'setName', id: 'Outside', name: 'First' });
      const second = editor.apply({ type: 'setName', id: 'Outside', name: 'Second' });
      const checkpoint = editor.undo();
      assert.ok(checkpoint.canUndo && checkpoint.canRedo, label);
      assert.throws(grow, error => error.diagnostic?.code === 'invalid-container-growth', label);
      assert.deepEqual(editor.state(), checkpoint, label);
      assert.equal(editor.redo().xml, second.xml, label);
      assert.equal(editor.undo().xml, first.xml, label);
      assert.equal(editor.undo().xml, before.xml, label);
    }
  } finally {
    editor.dispose();
  }
}
