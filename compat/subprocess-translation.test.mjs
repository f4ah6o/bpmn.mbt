import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { subprocessRouteHeads } from './fixtures/subprocess-route-heads.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8');
const move = { type: 'moveDi', diagramKey: 'D', diKey: 'S_di', x: 120, y: 100 };
const authored = [[210, 150], [210, 165], [250, 165], [250, 180]];
const translated = [[250, 170], [250, 185], [290, 185], [290, 200]];
const legacyMove = [[320, 152.5], [344, 152.5], [344, 111], [229, 111], [229, 221], [253, 221]];
const bend = '<di:waypoint x="210" y="165"/>';
const ucDi = '<bpmndi:BPMNEdge id="UC_di" bpmnElement="UC">';
const ucSemantics = '<bpmn:sequenceFlow id="UC" sourceRef="U" targetRef="C"/>';
const acDi = '<bpmndi:BPMNEdge id="AC_di" bpmnElement="AC">';
const duplicateU = '<bpmndi:BPMNShape id="U_copy" bpmnElement="U"><dc:Bounds x="204" y="115" width="75" height="35"/></bpmndi:BPMNShape>';
const label = '<bpmndi:BPMNLabel labelStyle="RouteStyle"><dc:Bounds x="198" y="181" width="064" height="18.0"/></bpmndi:BPMNLabel>';
const labelStyle = '<bpmndi:BPMNLabelStyle id="RouteStyle"><dc:Font name="Arial" size="12" isBold="true"/></bpmndi:BPMNLabelStyle>';
const decorateBend = '<di:waypoint x="210" y="165" xmlns:example="urn:test" example:control="keep"/>';
const route = (editor, id) => editor.draw('D').edges.find(edge => edge.id === id);
const coordinates = (editor, id = 'UC') => route(editor, id).points.map(({ x, y }) => [x, y]);
const heads = subprocessRouteHeads(xml);
const vendorShapes = [{ prefix: 'v', uri: 'urn:vendor', types: [
  { name: 'VendorShape', superClass: ['bpmndi:BPMNShape'], properties: [] },
] }];

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('requires standard physical flow and DI heads · ' + backend, () => {
    const typedFlow = heads['typed-flow'];
    const typedEdge = heads['typed-edge'];
    const typedShape = heads['typed-shape'];
    const bpmnUri = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
    const bpmndiUri = 'http://www.omg.org/spec/BPMN/20100524/DI';
    const cases = [
      ['standard typed flow', typedFlow, translated],
      ['unprefixed flow type with scoped default namespace', typedFlow.replace(
        'xsi:type="bpmn:tSequenceFlow"', `xmlns="${bpmnUri}" xsi:type="tSequenceFlow"`), translated],
      ['standard typed edge', typedEdge, translated],
      ['unprefixed edge type with scoped default namespace', typedEdge.replace(
        'xsi:type="bpmndi:BPMNEdge"', `xmlns="${bpmndiUri}" xsi:type="BPMNEdge"`), translated],
      ['standard typed endpoint', typedShape, translated],
      ['standard typed frame', heads['typed-frame'], translated],
      ['foreign edge head', heads['foreign-edge'], legacyMove],
      ['foreign endpoint head', heads['foreign-shape'], legacyMove],
      ['foreign frame head', heads['foreign-frame'], legacyMove],
      ['foreign semantic head', typedFlow.replace('<bpmn:flowElement', '<v:flowElement'), legacyMove],
      ['foreign explicit edge type on standard head', typedEdge.replace(
        '<di:DiagramElement xsi:type="bpmndi:BPMNEdge" id="UC_di"',
        '<bpmndi:BPMNEdge xsi:type="v:BPMNEdge" id="UC_di"').replace(
        '</di:DiagramElement>', '</bpmndi:BPMNEdge>'), legacyMove],
      ['shadowed explicit endpoint type on standard head', typedShape.replace(
        '<bpmn:definitions ', `<bpmn:definitions xmlns:s="${bpmndiUri}" `).replace(
        '<di:DiagramElement xsi:type="bpmndi:BPMNShape"',
        '<bpmndi:BPMNShape xmlns:s="urn:vendor" xsi:type="s:BPMNShape"').replace(
        '</di:DiagramElement>', '</bpmndi:BPMNShape>'), legacyMove],
      ['shadowed flow type on standard head', typedFlow.replace(
        '<bpmn:definitions ', `<bpmn:definitions xmlns:t="${bpmnUri}" `).replace(
        '<bpmn:flowElement xsi:type="bpmn:tSequenceFlow"',
        '<bpmn:sequenceFlow xmlns:t="urn:shadowed" xsi:type="t:tSequenceFlow"'), legacyMove],
      ['XML whitespace around a canonical type on the direct head', typedFlow.replace(
        '<bpmn:flowElement xsi:type="bpmn:tSequenceFlow"',
        '<bpmn:sequenceFlow xsi:type=" &#x9;bpmn:tSequenceFlow&#xD;&#xA; "'), translated],
      ['non-XML whitespace around a type on the direct head', typedFlow.replace(
        '<bpmn:flowElement xsi:type="bpmn:tSequenceFlow"',
        '<bpmn:sequenceFlow xsi:type="&#xA0;bpmn:tSequenceFlow"'), legacyMove],
    ];
    for (const [name, source, expected] of cases) {
      const editor = api.createEditor({ xml: source });
      try {
        const before = editor.state();
        assert.deepEqual(coordinates(editor), authored, name);
        const after = editor.apply(move);
        assert.deepEqual(coordinates(editor), expected, name);
        const type = /<[^>]+ xsi:type="([^"]+)"[^>]+id="(?:UC|UC_di|U_di|S_di)"/;
        const originalType = before.xml.match(type)?.[1];
        assert.ok(originalType, name);
        assert.equal(after.xml.match(type)?.[1], originalType, name);
        assert.equal(editor.undo().xml, before.xml, name);
        assert.equal(editor.redo().xml, after.xml, name);
      } finally { editor.dispose(); }
    }
  });

  test('counts derived endpoint representations in the implicit routing pool · ' + backend, () => {
    const source = heads['typed-flow'].replace('<bpmn:flowElement xsi:type="bpmn:tSequenceFlow"', '<bpmn:sequenceFlow');
    const shape = source.match(/<bpmndi:BPMNShape id="U_di".*?<\/bpmndi:BPMNShape>/)[0];
    const copy = shape.replace('id="U_di"', 'id="U_copy" xsi:type="v:VendorShape"');
    const standardFirst = source.replace(shape, shape + copy);
    const derivedFirst = source.replace(shape, copy + shape);
    const explicit = (input, id) => input.replace(ucDi, ucDi.replace('>',
      ` xmlns:ref="urn:bpmn-mbt:subprocess-growth" sourceElement="ref:${id}" targetElement="ref:C_di">`));
    // The standard shape moves. The derived representation keeps its old bounds.
    const legacyUsingDerived = [[280, 132.5], [304, 132.5], [304, 91], [229, 91], [229, 221], [253, 221]];
    const cases = [
      ['implicit, standard first', standardFirst, legacyMove],
      ['implicit, derived first', derivedFirst, legacyUsingDerived],
      ['implicit, derived with unusable bounds', source.replace(shape, shape + copy.replace('width="75"', 'width="0"')), translated],
      ['explicit standard, standard first', explicit(standardFirst, 'U_di'), translated],
      ['explicit standard, derived first', explicit(derivedFirst, 'U_di'), translated],
      ['explicit derived', explicit(standardFirst, 'U_copy'), legacyUsingDerived],
    ];
    for (const [name, xml, expected] of cases) {
      const editor = api.createEditor({ xml, extensions: vendorShapes });
      try {
        const before = editor.state();
        assert.equal(before.model.elements.find(element => element.id === 'U_copy').type_name, 'v:VendorShape');
        assert.deepEqual(coordinates(editor), authored, name);
        const after = editor.apply(move);
        assert.deepEqual(coordinates(editor), expected, name);
        const reopened = api.createEditor({ xml: after.xml, extensions: vendorShapes });
        try {
          assert.deepEqual(reopened.draw('D'), editor.draw('D'), name);
        } finally { reopened.dispose(); }
        assert.equal(editor.undo().xml, before.xml, name);
        assert.equal(editor.redo().xml, after.xml, name);
      } finally { editor.dispose(); }
    }
  });

  test('requires a unique usable representation for an implicit frame move · ' + backend, () => {
    const source = xml.replace('<bpmn:definitions ',
      '<bpmn:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:v="urn:vendor" ');
    const shape = source.match(/<bpmndi:BPMNShape id="S_di".*?<\/bpmndi:BPMNShape>/)[0];
    const copy = shape.replace('id="S_di"', 'id="S_copy" xsi:type="v:VendorShape"');
    const implicitMove = { type: 'move', id: 'S', x: 120, y: 100 };
    const cases = [
      ['standard first', shape + copy, implicitMove, legacyMove],
      ['derived first', copy + shape, implicitMove, legacyMove],
      ['addressed, standard first', shape + copy, move, translated],
      ['addressed, derived first', copy + shape, move, translated],
      ['derived with unusable bounds', shape + copy.replace('width="240"', 'width="0"'), implicitMove, translated],
      ['single standard frame', shape, implicitMove, translated],
    ];
    for (const [name, frames, command, expected] of cases) {
      const editor = api.createEditor({ xml: source.replace(shape, frames), extensions: vendorShapes });
      try {
        const before = editor.state();
        if (frames !== shape) {
          assert.equal(before.model.elements.find(element => element.id === 'S_copy').type_name, 'v:VendorShape', name);
        }
        assert.deepEqual(coordinates(editor), authored, name);
        const after = editor.apply(command);
        assert.deepEqual(coordinates(editor), expected, name);
        assert.equal(editor.undo().xml, before.xml, name);
        assert.deepEqual(coordinates(editor), authored, name);
        assert.equal(editor.redo().xml, after.xml, name);
        assert.deepEqual(coordinates(editor), expected, name);
      } finally { editor.dispose(); }
    }
  });

  test('translates the existing route, styled label and decorated waypoint · ' + backend, () => {
    const source = xml.replace('id="AC" sourceRef', 'id="AC" name="Review" sourceRef')
      .replace('</bpmndi:BPMNPlane>', '</bpmndi:BPMNPlane>' + labelStyle)
      .replace('<di:waypoint x="213" y="202"/>', '<di:waypoint x="213" y="202"/>' + label)
      .replace(bend, decorateBend)
      .replace(ucDi, ucDi.replace('>', ' sourceElement="U_di" targetElement="C_di">'));
    const editor = api.createEditor({ xml: source });
    try {
      const before = editor.state();
      const style = route(editor, 'AC').label_style;
      assert.deepEqual(coordinates(editor), authored);
      assert.deepEqual(coordinates(editor, 'AC'), [[190, 141], [200, 141], [200, 202], [213, 202]]);
      const after = editor.apply(move);
      assert.deepEqual(coordinates(editor), translated);
      assert.deepEqual(coordinates(editor, 'AC'), [[230, 161], [240, 161], [240, 222], [253, 222]]);
      assert.deepEqual(route(editor, 'AC').label_bounds, { x: 238, y: 201, width: 64, height: 18 });
      assert.deepEqual(route(editor, 'AC').label_style, style);
      assert.deepEqual(coordinates(editor, 'External'), [[360, 195], [455, 195], [455, 172.5], [550, 172.5]]);
      assert.ok(after.xml.includes(label.replace('x="198" y="181"', 'x="238" y="201"')));
      assert.ok(after.xml.includes(labelStyle));
      assert.ok(after.xml.includes('sourceElement="U_di" targetElement="C_di"'));
      assert.ok(after.xml.includes('x="250" y="185" example:control="keep"'));
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, after.xml);
      const reopened = api.createEditor({ xml: after.xml });
      try {
        assert.equal(reopened.state().xml, after.xml);
        assert.deepEqual(reopened.draw('D'), editor.draw('D'));
      } finally { reopened.dispose(); }
    } finally { editor.dispose(); }
  });

  test('preserves legacy rerouting when translation cannot be established · ' + backend, () => {
    const wrongOwner = xml.replace(ucSemantics, '').replace('<bpmn:task id="Outside"/>',
      ucSemantics + '<bpmn:task id="Outside"/>');
    const redocked = xml.replace('<bpmn:userTask id="U" name="Keep my route"/>',
      '<bpmn:boundaryEvent id="U" attachedToRef="A"/>')
      .replace('x="205" y="115" width="75" height="35"', 'x="156" y="111" width="30" height="30"');
    const cases = [
      ['multiple endpoint shapes', xml.replace(ucDi, duplicateU + ucDi), [move], legacyMove],
      ['explicit reference to another plane', xml.replace(ucDi, ucDi.replace('>', ' sourceElement="S_other">')), [move], legacyMove],
      ['flow in another container', wrongOwner, [move], legacyMove],
      ['association', xml.replace(ucSemantics, ucSemantics.replace('sequenceFlow', 'association')), [move], legacyMove],
      ['collapsed frame', xml.replace('id="S_di" bpmnElement="S" isExpanded="true"', 'id="S_di" bpmnElement="S" isExpanded="false"'), [move], legacyMove],
      ['incomplete waypoint', xml.replace(bend, '<di:waypoint y="165"/>'), [move], legacyMove],
      ['crossing bend', xml.replace(bend, '<di:waypoint x="210" y="75"/>'), [move], legacyMove],
      ['redocked endpoint', redocked, [move], [[226, 140], [239.5, 140], [239.5, 221], [253, 221]]],
      ['resize', xml, [{ type: 'resizeDi', diagramKey: 'D', diKey: 'S_di', width: 250, height: 195 }],
        [[280, 132.5], [304, 132.5], [304, 91], [189, 91], [189, 201], [213, 201]]],
      ['batch move', xml, [move, { ...move, diKey: 'Outside_di', x: 575, y: 145 }], legacyMove],
    ];
    for (const [name, source, commands, expected] of cases) {
      const editor = api.createEditor({ xml: source });
      try {
        if (commands.length === 1) editor.apply(commands[0]);
        else editor.applyBatch(commands);
        assert.deepEqual(coordinates(editor), expected, name);
      } finally { editor.dispose(); }
    }
  });
}
