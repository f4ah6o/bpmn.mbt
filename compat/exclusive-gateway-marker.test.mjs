import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/notation.bpmn', import.meta.url), 'utf8');
const shape = 'id="exclusiveGateway_di" bpmnElement="exclusiveGateway"';
const vendorShape = {
  prefix: 'v', uri: 'urn:vendor',
  types: [{
    name: 'MarkerOverride', extends: ['bpmndi:BPMNShape'],
    properties: [{
      name: 'isMarkerVisible', type: 'Boolean', isAttr: true,
      redefines: 'bpmndi:BPMNShape#isMarkerVisible',
    }],
  }],
};
const vendorGateway = {
  prefix: 'v', uri: 'urn:vendor',
  types: [{ name: 'ExclusiveGateway', superClass: ['bpmn:Gateway'] }],
};
const vendorDiShape = {
  prefix: 'v', uri: 'urn:vendor',
  types: [{ name: 'BPMNShape', superClass: ['bpmndi:BPMNShape'] }],
};
const xsi = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const typedGateway = (qname, declaration = '') =>
  `<bpmn:exclusiveGateway id="exclusiveGateway" ${xsi} ${declaration} xsi:type="${qname}"/>`;
const cases = [
  ['true', 'isMarkerVisible="true"', true],
  ['one', 'isMarkerVisible="1"', true],
  ['space-padded true', 'isMarkerVisible=" true "', true],
  ['tab- and newline-padded one', 'isMarkerVisible=" &#9;1&#10; "', true],
  ['carriage-return-padded true', 'isMarkerVisible="&#13;true&#13;"', true],
  ['false', 'isMarkerVisible="false"', false],
  ['zero', 'isMarkerVisible="0"', false],
  ['padded false', 'isMarkerVisible=" &#9;false&#10;&#13; "', false],
  ['padded zero', 'isMarkerVisible=" &#9;0&#10;&#13; "', false],
  ['absent', '', false],
  ['invalid value', 'isMarkerVisible=" True "', false],
  ['internal whitespace', 'isMarkerVisible="tr&#9;ue"', false],
  ['non-XML whitespace', 'isMarkerVisible="&#160;true&#160;"', false],
  ['foreign attribute', 'xmlns:f="urn:foreign" f:isMarkerVisible=" true "', false],
  ['BPMN DI qualified attribute', 'bpmndi:isMarkerVisible=" 1 "', false],
  ['foreign attribute alongside unqualified zero',
    'xmlns:f="urn:foreign" f:isMarkerVisible="true" isMarkerVisible=" 0 "', false],
  ['vendor descriptor true', 'xmlns:v="urn:vendor" v:isMarkerVisible="true"', true, [vendorShape]],
  ['vendor descriptor false alongside unqualified true',
    'xmlns:v="urn:vendor" v:isMarkerVisible="false" isMarkerVisible="true"', false, [vendorShape]],
  ['vendor descriptor false alongside padded unqualified true',
    'xmlns:v="urn:vendor" v:isMarkerVisible="false" isMarkerVisible=" true "', false, [vendorShape]],
  ['vendor gateway and padded one', 'isMarkerVisible=" 1 "', false, [vendorGateway],
    '<v:ExclusiveGateway xmlns:v="urn:vendor" id="exclusiveGateway"/>'],
  ['vendor gateway xsi:type and padded one', 'isMarkerVisible=" 1 "', false, [vendorGateway],
    typedGateway('v:ExclusiveGateway', 'xmlns:v="urn:vendor"')],
  ['padded vendor gateway xsi:type and padded one', 'isMarkerVisible=" 1 "', false, [vendorGateway],
    typedGateway(' v:ExclusiveGateway ', 'xmlns:v="urn:vendor"')],
  ['padded vendor DI shape xsi:type and padded one',
    `${xsi} xmlns:v="urn:vendor" xsi:type=" v:BPMNShape " isMarkerVisible=" 1 "`, false, [vendorDiShape]],
  ['padded standard gateway and DI shape xsi:types with scoped aliases',
    `${xsi} xmlns:shapeType="http://www.omg.org/spec/BPMN/20100524/DI" xsi:type="&#13;shapeType:BPMNShape&#10;" isMarkerVisible=" 1 "`,
    true, undefined,
    typedGateway('&#9;gatewayType:tExclusiveGateway ', 'xmlns:gatewayType="http://www.omg.org/spec/BPMN/20100524/MODEL"')],
  ['padded standard DI shape xsi:type with a default namespace',
    `${xsi} xmlns="http://www.omg.org/spec/BPMN/20100524/DI" xsi:type=" BPMNShape " isMarkerVisible=" 1 "`, true],
  ['gateway xsi:type with an undeclared prefix', 'isMarkerVisible=" 1 "', false, undefined,
    typedGateway(' missing:tExclusiveGateway ')],
  ['gateway xsi:type with an empty prefix', 'isMarkerVisible=" 1 "', false, undefined,
    typedGateway(' :tExclusiveGateway ', 'xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"')],
  ['DI shape xsi:type with an unknown standard kind',
    `${xsi} xsi:type=" bpmndi:UnknownShape " isMarkerVisible=" 1 "`, false],
  ['gateway xsi:type padded with non-XML whitespace', 'isMarkerVisible=" 1 "', false, undefined,
    typedGateway('&#160;bpmn:tExclusiveGateway&#160;')],
  ['padded vendor gateway xsi:type and legacy one', 'isMarkerVisible="1"', true, [vendorGateway],
    typedGateway(' v:ExclusiveGateway ', 'xmlns:v="urn:vendor"')],
];

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [label, attributes, marked, extensions, gatewayMarkup] of cases) {
    test(`Exclusive Gateway marker with ${label} · ${backend}`, () => {
      let source = xml.replace(`${shape} isMarkerVisible="true"`, [shape, attributes].filter(Boolean).join(' '));
      if (gatewayMarkup) source = source.replace('<bpmn:exclusiveGateway id="exclusiveGateway" />', gatewayMarkup);
      const doc = api.parse(source, extensions);
      const serialized = api.stringify(doc);
      const gateway = api.draw(doc, 'Diagram_P').shapes.find(item => item.id === 'exclusiveGateway');
      assert.ok(gateway, 'draw includes the Exclusive Gateway');
      assert.equal(gateway.symbol, 'ExclusiveGateway');

      const svg = api.renderSvg(doc, 'Diagram_P');
      const rendered = svg.match(/<g data-element="exclusiveGateway" data-kind="gateway"[^>]*>(.*?)<\/g>/s);
      assert.ok(rendered, 'renderSvg includes the Exclusive Gateway');
      assert.match(rendered[1], /<polygon\b/);
      assert.equal(rendered[1].includes('d="M-7-7L7 7M7-7L-7 7"'), marked, 'SVG X marker');
      assert.equal(gateway.marked, marked, 'draw marker flag');
      assert.equal(api.stringify(doc), serialized, 'rendering preserves serialized XML');
    });
  }
}
