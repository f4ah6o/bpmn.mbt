import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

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

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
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
