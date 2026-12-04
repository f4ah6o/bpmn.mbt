import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import {
  boundaryNotationCases, boundaryNotationSource,
  boundaryParentNotationCases, boundaryParentNotationSource,
} from './fixtures/boundary-notation.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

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
const plainTrait = {
  ...override,
  types: [{ ...override.types[0], properties: [booleanProperty] }],
};
const unrelatedTrait = {
  ...plainTrait,
  types: [{
    ...plainTrait.types[0],
    properties: [{ name: 'unrelated', type: 'Boolean', isAttr: true }],
  }],
};
const taskCancelTrait = {
  ...plainTrait,
  types: [{ ...plainTrait.types[0], extends: ['bpmn:UserTask'] }],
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
  ['same-URI plain trait property', paddedTrue, [plainTrait], true],
  ['same-URI unrelated trait', paddedTrue, [unrelatedTrait], false],
  ['later foreign plain trait property', paddedTrue, [{ ...plainTrait, uri: 'urn:foreign' }], false],
  ['foreign trait override', foreignOverride, [{ ...override, uri: 'urn:foreign' }], true],
]) {
  test(`BoundaryEvent ring notation with ${name}`, () => {
    assertNotation(bpmn.parse(source, extensions), dashed, expectedGeometry);
  });
}

test('Both rendering backends require the winning built-in cancelActivity declaration', () => {
  const source = paddedTrue.replace('cancelActivity=" true "', 'cancelActivity=" 1 "');
  for (const api of [bpmn, wasm]) {
    for (const [trait, dashed] of [
      [plainTrait, true], [override, true], [unrelatedTrait, false], [taskCancelTrait, false],
    ]) {
      const doc = api.parse(source, [trait]);
      assert.deepEqual(rings(api, doc).map(tag => tag.includes(' stroke-dasharray="5 3"')), [dashed, dashed]);
      assert.equal(api.stringify(doc), source);
      assert.equal(api.stringifyInteroperable(doc), source.replace('cancelActivity=" 1 "', 'cancelActivity="true"'));
    }
  }
});

const schema = JSON.parse(readFileSync(new URL('../upstream/schema/bpmn.json', import.meta.url)));
const replaceBuiltin = name => ({
  prefix: schema.prefix, uri: schema.uri, xml: schema.xml,
  types: [schema.types.find(type => type.name === name)],
});
const paddedParent = { type: ' bpmn:tTransaction ' };
for (const [name, options, indexedType, dashed, extension] of [
  ...boundaryParentNotationCases.map(([name, options, indexedType]) => [name, options, indexedType, false]),
  ['locally bound type', { type: ' q:tTransaction ', attributes: ` xmlns:q="${standardUri}"` }, 'SubProcess', false],
  ['NBSP', { type: '\u00a0bpmn:tTransaction\u00a0' }, 'SubProcess', true],
  ['malformed QName', { type: ' :tTransaction ' }, 'SubProcess', true],
  ['embedded QName whitespace', { type: ' bpmn: tTransaction ' }, 'SubProcess', true],
  ['foreign namespace', { type: ' f:tTransaction ', attributes: ' xmlns:f="urn:foreign"' }, 'SubProcess', true],
  ['rebound QName', { type: ' q:tTransaction ', rootAttributes: ` xmlns:q="${standardUri}"`,
    attributes: ' xmlns:q="urn:foreign"' }, 'SubProcess', true],
  ['unresolved prefix', { type: ' missing:tTransaction ' }, 'SubProcess', true],
  ['descriptor alias', { type: ' bpmn:Transaction ' }, 'SubProcess', true],
  ['unsupported physical head', { ...paddedParent, tag: 'bpmn:task' }, 'Task', true],
  ['non-nillable subprocess', { ...paddedParent, attributes: ' xsi:nil="false"' }, 'SubProcess', true],
  ['same-key head replacement', paddedParent, 'SubProcess', true, replaceBuiltin('SubProcess')],
  ['same-key subtype replacement', paddedParent, 'SubProcess', true, replaceBuiltin('Transaction')],
  ['same-key ad-hoc subtype replacement', { type: ' bpmn:tAdHocSubProcess ', adHoc: true },
    'SubProcess', true, replaceBuiltin('AdHocSubProcess')],
]) {
  test(`BoundaryEvent ring notation inside ${name}`, () => {
    const source = boundaryParentNotationSource(bpmn, options);
    for (const api of [bpmn, wasm]) {
      const doc = api.parse(source, extension ? [extension] : []);
      assert.equal(doc.model.elements.find(e => e.id === 'Wrapper')?.type_name, `bpmn:${indexedType}`);
      assert.deepEqual(rings(api, doc).map(tag => tag.includes(' stroke-dasharray="5 3"')), [dashed, dashed]);
      assert.equal(api.stringify(doc), source);
      assert.equal(api.stringifyInteroperable(doc), indexedType === 'Transaction'
        ? source.replace('cancelActivity=" true "', 'cancelActivity="true"')
        : source);
    }
  });
}

for (const [name, source] of [
  ['process', paddedTrue],
  ['padded typed transaction', boundaryParentNotationSource(bpmn, paddedParent)],
]) {
  test(`Rendering padded cancelActivity in a ${name} preserves authored XML and editor history`, () => {
    const editor = bpmn.createEditor(bpmn.parse(source));
    try {
      editor.apply({ type: 'setProperty', id: 'Review', property: 'name', value: 'Reviewed' });
      const before = editor.undo();
      assert.equal(before.xml, source);
      assert.equal(before.canRedo, true);
      const canonicalValue = bpmn.parse(source.replace('cancelActivity=" true "', 'cancelActivity="true"'));
      assert.equal(editor.renderSvg(), bpmn.renderSvg(canonicalValue));
      assert.deepEqual(editor.state(), before);
      assert.match(editor.redo().xml, /name="Reviewed"/);
      assert.equal(editor.undo().xml, source);
    } finally {
      editor.dispose();
    }
  });
}
