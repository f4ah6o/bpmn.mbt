import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { fixture, paddedReference, paddedExpansion } from './fixtures/subprocess-di-whitespace.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const clean = fixture.replace(/    <bpmn:extensionElements>[\s\S]*?<\/bpmn:extensionElements>\n/, '');
const expanded = clean.replace('isExpanded="false"', 'isExpanded="true"');
const withoutDi = clean.replace(/  <bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>\n/, '');
const withMetadata = (xml, content) => xml.replace('<bpmn:process id="P">', `<bpmn:process id="P">
  <bpmn:extensionElements><ext:meta>${content}</ext:meta></bpmn:extensionElements>`);
const metadataShape = '<bpmndi:BPMNShape id="OnlyMetadata" bpmnElement="Sub" isExpanded="false"><dc:Bounds x="0" y="0" width="80" height="60"/></bpmndi:BPMNShape>';
const plane = `<bpmndi:BPMNPlane bpmnElement="P">${metadataShape}</bpmndi:BPMNPlane>`;
const view = `<bpmndi:BPMNDiagram>${plane}</bpmndi:BPMNDiagram>`;
const addView = (xml, di) => xml.replace('</bpmn:definitions>', di + '</bpmn:definitions>');
const xsi = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const competingView = view.replace('id="OnlyMetadata"', 'id="CompetingShape"').replace('isExpanded="false"', 'isExpanded="true"');
const overrideShape = (tag, type) => view
  .replace('<bpmndi:BPMNShape id=', `<${tag} ${xsi} xsi:type="bpmndi:${type}" id=`)
  .replace('</bpmndi:BPMNShape>', `</${tag}>`);

function assertCollapsed(api, xml) {
  const doc = { xml };
  const issues = api.validateSimulation(doc, 'P');
  assert.deepEqual(issues.map(({ code, element_id }) => [code, element_id]), [['simulation-unsupported', 'Sub']]);
  assert.throws(() => api.createSimulator(doc, 'P'), error =>
    error.diagnostic?.code === 'simulation-unsupported' && error.diagnostic.element_id === 'Sub');
}

function assertRuns(api, xml) {
  const doc = { xml };
  assert.deepEqual(api.validateSimulation(doc, 'P'), []);
  const sim = api.createSimulator(doc, 'P');
  try {
    assert.deepEqual(sim.state().tokens.map(token => token.at), ['Start']);
    for (const at of ['Sub', 'SubStart', 'Inner', 'InnerStart', 'InnerEnd', 'SubEnd', 'End']) {
      const state = sim.step();
      assert.deepEqual(state.diagnostics, []);
      assert.deepEqual(state.tokens.map(token => token.at), [at]);
    }
    assert.deepEqual(sim.step().tokens, []);
  } finally { sim.dispose(); }
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('metadata leaves collapsed subprocess rendering and simulation unchanged · ' + backend, () => {
    const doc = api.parse(fixture);
    assert.equal(api.draw(doc).shapes.find(shape => shape.id === 'Sub').expanded, false);
    assert.equal(api.renderSvg(doc), api.renderSvg({ xml: clean }));
    for (const xml of [doc.xml, api.stringify(doc), api.stringifyInteroperable(doc)]) {
      assert.match(xml, /<ext:meta[\s>][\s\S]*?<bpmndi:BPMNShape\b[^>]*id="MetadataShape"[^>]*isExpanded="true"/);
    }
    assertCollapsed(api, clean);
    assertCollapsed(api, fixture);
  });

  for (const attribute of [
    'xsi:type="ext:NotShape"',
    'xsi:type="ext:BPMNShape"',
    'xsi:type="bpmndi:NotShape"',
    'xsi:type="bpmndi:BPMNPlane"',
    'xsi:nil="true"',
    'xsi:nil="false"',
  ]) {
    test(`competing expanded DI shape with ${attribute} leaves the subprocess collapsed · ${backend}`, () => {
      const xml = addView(clean, competingView.replace('id="CompetingShape"', `${xsi} ${attribute} id="CompetingShape"`));
      const doc = api.parse(xml);
      for (const serialized of [doc.xml, api.stringify(doc), api.stringifyInteroperable(doc)]) {
        assert.ok(serialized.includes(attribute));
        assert.ok(serialized.includes('id="CompetingShape"'));
        assertCollapsed(api, serialized);
      }
    });
  }

  for (const type of ['bpmndi:BPMNShape', 'd:BPMNShape']) {
    test(`competing expanded DI shape with same-type QName ${type} opens the subprocess · ${backend}`, () => {
      const typedView = competingView.replace('id="CompetingShape"',
        `${xsi} xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xsi:type="${type}" id="CompetingShape"`);
      assertRuns(api, addView(clean, typedView));
    });
  }

  test('subprocess DI requires canonical root definitions · ' + backend, () => {
    assertCollapsed(api, clean.replace('<bpmn:definitions ', `<bpmn:definitions ${xsi} xsi:type="bpmn:tDefinitions" `));
    assertRuns(api, clean.replace('<bpmn:definitions ', `<bpmn:definitions ${xsi} xsi:type="ext:Definitions" `));
    assertRuns(api, clean.replace('<bpmn:definitions ', `<bpmn:definitions ${xsi} xsi:type="bpmn:tProcess" `));
  });

  for (const tag of ['BPMNDiagram', 'BPMNPlane']) {
    test(`competing expanded view requires a canonical ${tag} type · ${backend}`, () => {
      const start = `<bpmndi:${tag}`;
      const typedView = type => competingView.replace(start, `${start} ${xsi} xsi:type="${type}"`);
      assertCollapsed(api, addView(clean, typedView(`ext:${tag}`)));
      assertCollapsed(api, addView(clean, typedView('bpmndi:BPMNShape')));
      assertRuns(api, addView(clean, typedView(`bpmndi:${tag}`)));
    });
  }

  for (const [name, xml] of [
    ['genuine expanded nested subprocesses', expanded],
    ['no DI', withoutDi],
    ['expanded genuine view after a collapsed view', addView(clean, view.replace('isExpanded="false"', 'isExpanded="true"'))],
    ['expanded genuine view before a collapsed view', addView(expanded, view)],
    ['opaque false shape without genuine DI', withMetadata(withoutDi, metadataShape)],
    ['opaque complete diagram without genuine DI', withMetadata(withoutDi, view)],
    ['plane below a foreign wrapper', addView(withoutDi, view.replace(plane, `<ext:meta>${plane}</ext:meta>`))],
    ['shape below a foreign wrapper', addView(withoutDi, view.replace(metadataShape, `<ext:meta>${metadataShape}</ext:meta>`))],
    ['DI under nested definitions', withMetadata(withoutDi, `<bpmn:definitions targetNamespace="urn:simulation">${view}</bpmn:definitions>`)],
    ['foreign element URI despite DI xsi:type', addView(withoutDi, overrideShape('ext:BPMNShape', 'BPMNShape'))],
    ['different element name despite DI xsi:type', addView(withoutDi, overrideShape('bpmndi:BPMNEdge', 'BPMNShape'))],
    ['DI element with a different canonical kind', addView(withoutDi, overrideShape('bpmndi:BPMNShape', 'BPMNPlane'))],
    ['QName prefix shadowed with a foreign namespace', clean.replace('targetNamespace=', 'xmlns:local="urn:simulation" targetNamespace=')
      .replace('id="SubShape" xmlns:local="urn:simulation"', 'id="SubShape" xmlns:local="urn:foreign"')],
    ['space-padded QName with a locally shadowed prefix', paddedReference
      .replace('targetNamespace=', 'xmlns:local="urn:simulation" targetNamespace=')
      .replace('id="SubShape" xmlns:local="urn:simulation"', 'id="SubShape" xmlns:local="urn:foreign"')],
    ['undeclared QName prefix', clean.replace('bpmnElement="local:Sub"', 'bpmnElement="unbound:Sub"')],
    ['qualified bpmnElement attribute', clean.replace('bpmnElement="local:Sub"', 'ext:bpmnElement="local:Sub"')],
    ['numeric true with an alternate DI prefix', expanded.replaceAll('bpmndi:', 'd:').replace('xmlns:bpmndi=', 'xmlns:d=').replace('isExpanded="true"', 'isExpanded="1"')],
    ['space-padded true', paddedExpansion],
  ]) {
    test(`simulation accepts ${name} · ${backend}`, () => assertRuns(api, xml));
  }

  test('genuine DI without isExpanded remains collapsed · ' + backend, () => {
    assertCollapsed(api, clean.replace(' isExpanded="false"', ''));
    assertCollapsed(api, clean.replace('isExpanded="false"', 'ext:isExpanded="true"'));
  });

  for (const value of ['0', 'True', ' false ', '&#9;0&#13;&#10;']) {
    test(`genuine DI remains collapsed with isExpanded=${JSON.stringify(value)} · ${backend}`, () => {
      assertCollapsed(api, clean.replace('isExpanded="false"', `isExpanded="${value}"`));
    });
  }

  test('space-padded shape reference still identifies a collapsed subprocess · ' + backend, () => {
    assertCollapsed(api, paddedReference);
  });

  for (const [name, xml, attributes, check] of [
    ['XML whitespace entities in a QName', paddedReference.replace('local:Sub "', '&#x9;local:Sub&#xD;&#xA; "'),
      'bpmnElement="&#9;local:Sub&#13;&#10; " isExpanded="false"', assertCollapsed],
    ['XML whitespace entities around numeric true', paddedExpansion.replace(' true ', ' &#x9;1&#xD;&#xA;'),
      'bpmnElement="local:Sub" isExpanded=" &#9;1&#13;&#10;"', assertRuns],
    ['NBSP in a QName', paddedReference.replace('local:Sub "', 'local:Sub&#160; "'),
      'bpmnElement="local:Sub\u00a0 " isExpanded="false"', assertRuns],
    ['NBSP around true', paddedExpansion.replace(' true ', ' &#160;true '),
      'bpmnElement="local:Sub" isExpanded=" \u00a0true "', assertCollapsed],
  ]) {
    test(`${name} preserves authored attribute values through parse and save · ${backend}`, () => {
      const doc = api.parse(xml);
      const saved = api.stringify(doc);
      assert.ok(doc.xml.includes(attributes));
      assert.ok(saved.includes(attributes));
      check(api, xml);
      check(api, saved);
    });
  }
}
