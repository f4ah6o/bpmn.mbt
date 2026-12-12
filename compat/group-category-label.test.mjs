import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '@f12o/bpmn';
import { loadBpmn } from '@f12o/bpmn/wasm';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const authored = '<bpmndi:BPMNLabel labelStyle="CaptionStyle"><dc:Bounds x="10" y="8" width="150" height="24"/></bpmndi:BPMNLabel>';
const extensions = [{
  prefix: 'custom', uri: 'urn:custom',
  types: [
    { name: 'DerivedValue', superClass: ['bpmn:CategoryValue'] },
    { name: 'CategoryValue', superClass: ['bpmn:BaseElement'] },
    { name: 'Group', superClass: ['bpmn:Artifact'] },
  ],
}];

function fixture(groupAttributes, label = '', value = '<bpmn:categoryValue id="Value" value="Category caption"/>') {
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:local="urn:group-caption" xmlns:external="urn:elsewhere"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="urn:group-caption">
    <bpmn:process id="P">
      <bpmn:task id="Task" name="Named task" />
      <bpmn:group id="Group"${groupAttributes} />
    </bpmn:process>
    <bpmn:category id="Category" name="Category name">${value}</bpmn:category>
    <bpmndi:BPMNDiagram id="D">
      <bpmndi:BPMNPlane id="Plane" bpmnElement="P">
        <bpmndi:BPMNShape id="Group_di" bpmnElement="Group">
          <dc:Bounds x="20" y="40" width="200" height="160" />${label}
        </bpmndi:BPMNShape>
        <bpmndi:BPMNShape id="Task_di" bpmnElement="Task">
          <dc:Bounds x="60" y="90" width="100" height="60" />
        </bpmndi:BPMNShape>
      </bpmndi:BPMNPlane>
      <bpmndi:BPMNLabelStyle id="CaptionStyle">
        <dc:Font name="serif" size="16" isBold="true" />
      </bpmndi:BPMNLabelStyle>
    </bpmndi:BPMNDiagram>
  </bpmn:definitions>`;
}

function renderedShape(svg, id) {
  const shape = svg.match(new RegExp(`<g data-element="${id}"[^>]*>(.*?)</g>`, 's'));
  assert.ok(shape, `SVG includes ${id}`);
  return shape[1];
}

function drawAndRender(api, xml, extensions) {
  const doc = api.parse(xml, extensions);
  const source = api.stringify(doc);
  const drawing = api.draw(doc, 'D');
  const svg = api.renderSvg(doc, 'D');
  assert.equal(api.stringify(doc), source, 'drawing does not change source or DI');
  assert.equal(drawing.shapes.find(shape => shape.id === 'Task')?.label, 'Named task');
  assert.match(renderedShape(svg, 'Task'), />Named task<\/tspan>/);
  const shape = drawing.shapes.find(shape => shape.id === 'Group');
  assert.ok(shape);
  return { shape, svg: renderedShape(svg, 'Group') };
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test(`Group draws its category caption with authored DI bounds and font · ${backend}`, () => {
    const { shape, svg } = drawAndRender(api, fixture(' categoryValueRef="Value"', authored));
    assert.equal(shape.kind, 'group');
    assert.equal(shape.label, 'Category caption');
    assert.deepEqual(shape.label_bounds, { x: 10, y: 8, width: 150, height: 24 });
    assert.equal(shape.label_style.family, 'serif');
    assert.match(svg, /<text x="85" y="25" text-anchor="middle"[^>]*font-family="serif" font-size="16" font-weight="bold"/);
    assert.match(svg, />Category caption<\/tspan>/);
  });

  for (const attrs of [
    ' categoryValueRef="local:Value"',
    ' xmlns:external="urn:group-caption" categoryValueRef="external:Value"',
  ]) {
    test(`Group centers its local QName caption (${attrs.trim()}) · ${backend}`, () => {
      const { shape, svg } = drawAndRender(api, fixture(attrs));
      assert.equal(shape.label, 'Category caption');
      assert.match(svg, /<text x="120" y="124" text-anchor="middle"[^>]*><tspan[^>]*>Category caption<\/tspan>/);
    });
  }

  for (const [scenario, attrs, value] of [
    ['absent reference', ''],
    ['empty reference', ' categoryValueRef=""'],
    ['unresolved reference', ' categoryValueRef="Missing"'],
    ['external reference with a matching local ID', ' categoryValueRef="external:Value"'],
    ['local prefix rebound to an external namespace', ' xmlns:local="urn:elsewhere" categoryValueRef="local:Value"'],
    ['wrong target type with a value attribute', ' categoryValueRef="Category"'],
    ['missing category value', ' categoryValueRef="Value"', '<bpmn:categoryValue id="Value"/>'],
    ['empty category value', ' categoryValueRef="Value"', '<bpmn:categoryValue id="Value" value=""/>'],
  ]) {
    test(`Group stays unlabeled for ${scenario} · ${backend}`, () => {
      const xml = fixture(attrs + ' name="Ignored name"', authored, value)
        .replace('name="Category name"', 'name="Category name" value="Wrong caption"');
      const { shape, svg } = drawAndRender(api, xml);
      assert.equal(shape.label, '');
      assert.doesNotMatch(svg, /<text\b/);
    });
  }

  test(`Group checks the resolved registry type · ${backend}`, () => {
    const xml = fixture(' categoryValueRef="Value"',
      '', '<bpmn:categoryValue id="Value" value="Category caption" xmlns:q="urn:custom" xsi:type="q:DerivedValue"/>');
    assert.equal(drawAndRender(api, xml, extensions).shape.label, 'Category caption');
    const redefiningExtensions = [{
      ...extensions[0],
      types: [{
        name: 'DerivedValue', superClass: ['bpmn:CategoryValue'],
        properties: [{ name: 'value', type: 'String', isAttr: true, redefines: 'bpmn:CategoryValue#value' }],
      }],
    }];
    for (const xsiType of ['q:DerivedValue', ' &#x9;q:DerivedValue&#xA;&#xD; ']) {
      const { shape, svg } = drawAndRender(api, xml.replace('q:DerivedValue', xsiType), redefiningExtensions);
      assert.equal(shape.label, '', xsiType);
      assert.doesNotMatch(svg, /<text\b/, xsiType);
    }
    assert.equal(drawAndRender(api, xml.replace('q:DerivedValue', 'q:CategoryValue'), extensions).shape.label, '');
    const foreign = xml.replace('id="Group"', 'id="Group" name="Foreign name" xmlns:q="urn:custom" xsi:type="q:Group"');
    const { shape, svg } = drawAndRender(api, foreign, extensions);
    assert.equal(shape.label, 'Foreign name');
    assert.match(svg, /<text x="120" y="124" text-anchor="middle"[^>]*><tspan[^>]*>Foreign name<\/tspan>/);
  });

  for (const [type, namespace, expected] of [
    [' q:CategoryValue ', 'urn:custom', ''],
    [' q:DerivedValue ', 'urn:elsewhere', ''],
    [' &#x9;q:DerivedValue&#xA;&#xD; ', 'urn:custom', 'Category caption'],
    [' q:tCategoryValue ', 'http://www.omg.org/spec/BPMN/20100524/MODEL', 'Category caption'],
  ]) {
    test(`Group caption checks padded value type ${type.trim()} in ${namespace} · ${backend}`, () => {
      const xml = fixture(' categoryValueRef="Value"', '',
        `<bpmn:categoryValue id="Value" value="Category caption" xmlns:q="${namespace}" xsi:type="${type}"/>`);
      const { shape, svg } = drawAndRender(api, xml, extensions);
      assert.equal(shape.label, expected);
      if (expected) assert.match(svg, />Category caption<\/tspan>/);
      else assert.doesNotMatch(svg, /<text\b/);
    });
  }

  for (const [type, namespace, expected] of [
    [' q:Group ', 'urn:custom', 'Foreign name'],
    [' q:tGroup ', 'urn:elsewhere', 'Foreign name'],
    [' q:tGroup ', 'http://www.omg.org/spec/BPMN/20100524/MODEL', 'Category caption'],
  ]) {
    test(`Group caption checks padded owner type ${type.trim()} in ${namespace} · ${backend}`, () => {
      const xml = fixture(` categoryValueRef="Value" name="Foreign name" xmlns:q="${namespace}" xsi:type="${type}"`, '',
        '<bpmn:categoryValue id="Value" value="Category caption" xmlns:q="urn:custom" xsi:type=" q:DerivedValue "/>');
      const { shape, svg } = drawAndRender(api, xml, extensions);
      assert.equal(shape.label, expected);
      assert.match(svg, new RegExp(`<text x="120" y="124" text-anchor="middle"[^>]*><tspan[^>]*>${expected}</tspan>`));
    });
  }

  test(`Group captions use existing default and authored label positions · ${backend}`, () => {
    const foreign = ' name="Foreign name" xmlns:q="urn:custom" xsi:type="q:Group"';
    const paddedForeign = foreign.replace('q:Group', ' q:Group ');
    for (const [attrs, label, caption, position] of [
      [foreign, '', 'Foreign name', '120" y="124'],
      [paddedForeign, '', 'Foreign name', '120" y="124'],
      ['', '', 'Category caption', '120" y="124'],
      [paddedForeign, authored, 'Foreign name', '85" y="25'],
      ['', authored, 'Category caption', '85" y="25'],
    ]) {
      const doc = api.parse(fixture(' categoryValueRef="Value"' + attrs, label), extensions);
      const source = api.stringify(doc);
      const editor = api.createEditor(doc);
      try {
        const drawing = api.drawDetailed(doc);
        if (attrs === paddedForeign) {
          const shape = drawing.drawing.shapes.find(shape => shape.id === 'Group');
          assert.equal(shape.kind, 'group');
          assert.equal(shape.label, caption);
          if (!label) assert.equal(shape.label_bounds, undefined);
        }
        for (const [path, svg] of [
          ['renderSvg', api.renderSvg(doc, 'D')],
          ['renderSvgDetailed', api.renderSvgDetailed(doc, drawing.diagram_key)],
          ['editor.renderSvgDetailed', editor.renderSvgDetailed(drawing.diagram_key)],
        ]) {
          const group = renderedShape(svg, 'Group');
          assert.equal((group.match(/<text\b/g) ?? []).length, 1, path);
          assert.match(group,
            new RegExp(`<text x="${position}"[^>]*><tspan[^>]*>${caption}</tspan>`), path);
        }
        assert.equal(api.stringify(doc), source, 'rendering does not change source or DI');
        assert.equal(api.stringify(editor.state()), source, 'editor rendering does not change source or DI');
      } finally {
        editor.dispose();
      }
    }
  });
}
