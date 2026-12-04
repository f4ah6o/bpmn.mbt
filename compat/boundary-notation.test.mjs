import assert from 'node:assert/strict';
import test from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { boundaryNotationCases, boundaryNotationSource } from './fixtures/boundary-notation.mjs';

const namespaces = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:f="urn:foreign"';
const withType = (source, tag, type) => source
  .replace('<bpmn:boundaryEvent ', `<${tag} ${namespaces} xsi:type="${type}" `)
  .replace('</bpmn:boundaryEvent>', `</${tag}>`);

function rings(api, doc) {
  const svg = api.renderSvg(doc);
  const boundary = svg.match(/<g data-element="Reminder" data-kind="boundary"[^>]*>(.*?)<\/g>/s);
  assert.ok(boundary, 'Reminder is rendered as a boundary event');
  const ellipses = boundary[1].match(/<ellipse[^>]+\/>/g);
  assert.equal(ellipses?.length, 2);
  return ellipses;
}

function assertNotation(doc, dashed, expectedGeometry) {
  const ellipses = rings(bpmn, doc);
  assert.deepEqual(ellipses.map(tag => tag.includes(' stroke-dasharray="5 3"')), [dashed, dashed]);
  assert.deepEqual(ellipses.map(tag => tag.replace(' stroke-dasharray="5 3"', '')), expectedGeometry);
  assert.equal(bpmn.stringify(doc), doc.xml);
}

const canonical = bpmn.parse(boundaryNotationSource(bpmn, 'true'));
const expectedGeometry = rings(bpmn, canonical);
for (const [name, value, dashed] of boundaryNotationCases) {
  test(`BoundaryEvent ring notation for ${name}`, () => {
    const source = boundaryNotationSource(bpmn, value);
    const doc = bpmn.parse(source);
    assert.equal(doc.xml, source);
    assertNotation(doc, dashed, expectedGeometry);
  });
}

const paddedTrue = boundaryNotationSource(bpmn, ' true ');
const standardUri = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const booleanProperty = { name: 'cancelActivity', type: 'Boolean', isAttr: true, default: true };
const sameKey = {
  prefix: 'bpmn', uri: standardUri, xml: { tagAlias: 'lowerCase', typePrefix: 't' },
  types: [{ name: 'BoundaryEvent', superClass: ['CatchEvent'], properties: [booleanProperty] }],
};
const override = {
  prefix: 'trait', uri: standardUri,
  types: [{
    name: 'CancelOverride', extends: ['bpmn:BoundaryEvent'],
    properties: [{ ...booleanProperty, redefines: 'bpmn:BoundaryEvent#cancelActivity' }],
  }],
};
const foreignOverride = paddedTrue.replace('cancelActivity=', 'xmlns:f="urn:foreign" f:cancelActivity=" true " cancelActivity=');

for (const [name, source, extensions, dashed] of [
  ['explicit standard type', withType(paddedTrue, 'bpmn:boundaryEvent', 'bpmn:tBoundaryEvent'), [], false],
  ['standard flowElement head', withType(paddedTrue, 'bpmn:flowElement', 'bpmn:tBoundaryEvent'), [], false],
  ['standard event head', withType(paddedTrue, 'bpmn:event', 'bpmn:tBoundaryEvent'), [], false],
  ['foreign physical tag', withType(paddedTrue, 'f:boundaryEvent', 'bpmn:tBoundaryEvent'), [], true],
  ['foreign type namespace', withType(paddedTrue, 'bpmn:boundaryEvent', 'f:tBoundaryEvent'), [], true],
  ['unbound type prefix', withType(paddedTrue, 'bpmn:boundaryEvent', 'missing:tBoundaryEvent'), [], true],
  ['unbound default type namespace', withType(paddedTrue, 'bpmn:boundaryEvent', 'tBoundaryEvent'), [], true],
  ['malformed type QName', withType(paddedTrue, 'bpmn:boundaryEvent', ':tBoundaryEvent'), [], true],
  ['descriptor alias for type', withType(paddedTrue, 'bpmn:boundaryEvent', 'bpmn:BoundaryEvent'), [], true],
  ['unsupported physical tag', withType(paddedTrue, 'bpmn:task', 'bpmn:tBoundaryEvent'), [], true],
  ['non-nillable declaration', paddedTrue.replace('<bpmn:boundaryEvent ', `<bpmn:boundaryEvent ${namespaces} xsi:nil="false" `), [], true],
  ['qualified lookalike attribute', paddedTrue.replace('cancelActivity=', 'xmlns:f="urn:foreign" f:cancelActivity='), [], false],
  ['same-key replacement descriptor', paddedTrue, [sameKey], true],
  ['effective trait override', paddedTrue, [override], true],
  ['foreign trait override', foreignOverride, [{ ...override, uri: 'urn:foreign' }], true],
]) {
  test(`BoundaryEvent ring notation with ${name}`, () => {
    assertNotation(bpmn.parse(source, extensions), dashed, expectedGeometry);
  });
}

test('Rendering padded cancelActivity preserves authored XML and editor history', () => {
  const editor = bpmn.createEditor(bpmn.parse(paddedTrue));
  try {
    editor.apply({ type: 'setProperty', id: 'Review', property: 'name', value: 'Reviewed' });
    const before = editor.undo();
    assert.equal(before.xml, paddedTrue);
    assert.equal(before.canRedo, true);
    assert.equal(editor.renderSvg(), bpmn.renderSvg(canonical));
    assert.deepEqual(editor.state(), before);
    assert.match(editor.redo().xml, /name="Reviewed"/);
    assert.equal(editor.undo().xml, paddedTrue);
  } finally {
    editor.dispose();
  }
});
