import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { bareBoundaryExportReferences, boundaryExportSource } from './fixtures/boundary-export.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const cli = fileURLToPath(new URL('../dist/bin/bpmn', import.meta.url));
const run = promisify(execFile);

test('explicit boundary export agrees across Native CLI, JS and Wasm GC', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'bpmn-boundary-export-'));
  try {
    for (const [value, canonical] of [[' false ', 'false'], ['0', 'false'], ['1', 'true']]) {
      const source = boundaryExportSource(value);
      const input = join(tmp, 'source.bpmn');
      writeFileSync(input, source);
      const ordinary = bpmn.parse(source).xml;
      const previewPolicy = bareBoundaryExportReferences(ordinary);
      const expected = previewPolicy.replace(`cancelActivity="${value}"`, `cancelActivity="${canonical}"`);
      for (const api of [bpmn, wasm]) {
        const doc = api.parse(source);
        assert.equal(doc.xml, ordinary);
        const editor = api.createEditor(doc);
        try {
          editor.apply({ type: 'setProperty', id: 'Review', property: 'name', value: 'Reviewed' });
          const before = editor.undo();
          assert.equal(before.xml, ordinary);
          assert.equal(before.canRedo, true);
          assert.equal(api.stringifyInteroperable(before), expected);
          assert.equal(api.stringifyInteroperable(before, { preserveDocumentation: false }), expected);
          assert.equal(api.stringifyInteroperable(before, { preserveDocumentation: true }), previewPolicy);
          assert.equal(api.stringify(before), ordinary);
          assert.deepEqual(editor.state(), before);
          assert.match(editor.redo().xml, /name="Reviewed"/);
          assert.equal(editor.undo().xml, ordinary);
        } finally {
          editor.dispose();
        }
      }
      for (const [flags, output] of [[[], ordinary], [['--interoperable'], expected]]) {
        const { stdout } = await run(cli, ['normalize', ...flags, input]);
        assert.equal(stdout, output + '\n');
      }
    }
    const withDtd = boundaryExportSource('0').replace('<bpmn:definitions', '<!DOCTYPE bpmn:definitions>\n<bpmn:definitions');
    for (const api of [bpmn, wasm]) {
      assert.throws(() => api.stringifyInteroperable({ xml: withDtd }),
        error => error.diagnostic?.code === 'invalid-xml' && /DTD declarations are prohibited/.test(error.message));
    }
    const invalid = join(tmp, 'with-dtd.bpmn');
    writeFileSync(invalid, withDtd);
    await assert.rejects(run(cli, ['normalize', '--interoperable', invalid]), error => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, '');
      assert.match(error.stderr, /DTD declarations are prohibited/);
      return true;
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('descriptor-backed custom aliases and shadowed standard declarations stay literal', () => {
  const original = boundaryExportSource('0');
  const alias = {
    name: 'Vendor extension',
    prefix: 'vendor',
    uri: 'urn:vendor',
    xml: { tagAlias: 'lowerCase' },
    types: [{ name: 'BoundaryEvent', superClass: ['bpmn:BoundaryEvent'] }],
  };
  const shadow = { ...alias, prefix: 'bpmn' };
  const vendor = original.replace('xmlns:tns=', 'xmlns:vendor="urn:vendor" xmlns:tns=')
    .replaceAll('bpmn:boundaryEvent', 'vendor:boundaryEvent')
    .replace('cancelActivity=', 'vendor:cancelActivity="  false  " cancelActivity=');
  for (const api of [bpmn, wasm]) {
    const custom = api.parse(vendor, [alias]);
    assert.equal(custom.model.elements.find(e => e.id === 'Reminder').type_name, 'vendor:BoundaryEvent');
    assert.equal(api.stringifyInteroperable(custom), custom.xml
      .replace('sourceRef="tns:Reminder" targetRef="tns:Escalate"', 'sourceRef="Reminder" targetRef="Escalate"'));
    const replaced = api.parse(original, [shadow]);
    assert.equal(api.stringifyInteroperable(replaced), replaced.xml.replace('targetRef="tns:Escalate"', 'targetRef="Escalate"'));
    const standardWithExtension = api.parse(original, [alias]);
    assert.equal(api.stringifyInteroperable(standardWithExtension),
      bareBoundaryExportReferences(standardWithExtension.xml).replace('cancelActivity="0"', 'cancelActivity="false"'));
  }
});

const bpmnNamespace = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const schema = JSON.parse(readFileSync(new URL('../upstream/schema/bpmn.json', import.meta.url)));

function boundaryInProcess({
  event = '<b:boundaryEvent id="Reminder" attachedToRef="Host" cancelActivity="0"/>',
  parentTag = 'b:subProcess',
  parentScope = '',
  parentType = ' x:type="b:tTransaction"',
  processTag = 'b:process',
  processType = '',
} = {}) {
  return `<b:definitions xmlns:b="${bpmnNamespace}" xmlns:x="http://www.w3.org/2001/XMLSchema-instance" xmlns:v="urn:foreign" xmlns:t="urn:target" xmlns:q="${bpmnNamespace}" targetNamespace="urn:target"><${processTag} id="P"${processType}><${parentTag}${parentScope} id="Wrapper"${parentType}><b:userTask id="Host"/>${event}</${parentTag}></${processTag}></b:definitions>`;
}

test('explicit export accepts only canonical scoped subprocess and boundary event heads', () => {
  const event = (tag, type = '', scope = '') =>
    `<${tag}${scope} id="Reminder"${type} attachedToRef="Host" cancelActivity="0"/>`;
  const typedBoundary = ' x:type="b:tBoundaryEvent"';
  const contexts = [
    ['typed transaction', {}, true],
    ['concrete transaction', { parentTag: 'b:transaction', parentType: '' }, true],
    ['generic flowElement transaction', { parentTag: 'b:flowElement' }, true],
    ['foreign transaction head', { parentTag: 'v:subProcess' }, false],
    ['scoped transaction type', { parentType: ' x:type="q:tTransaction"' }, true],
    ['rebound transaction type', { parentScope: ' xmlns:q="urn:foreign"', parentType: ' x:type="q:tTransaction"' }, false],
    ['unrecognized transaction type', { parentType: ' x:type="b:tUnknown"' }, false],
    ['noncanonical transaction type', { parentType: ' x:type="b:Transaction"' }, false],
    ['scoped ad-hoc subprocess type', { parentType: ' x:type="q:tAdHocSubProcess"' }, true],
    ['concrete ad-hoc subprocess', { parentTag: 'b:adHocSubProcess', parentType: '' }, true],
    ['foreign ad-hoc subprocess head', { parentTag: 'v:subProcess', parentType: ' x:type="q:tAdHocSubProcess"' }, false],
    ['rebound ad-hoc subprocess type', { parentScope: ' xmlns:q="urn:foreign"', parentType: ' x:type="q:tAdHocSubProcess"' }, false],
    ['unbound ad-hoc subprocess type', { parentType: ' x:type="missing:tAdHocSubProcess"' }, false],
    ['noncanonical ad-hoc subprocess type', { parentType: ' x:type="q:AdHocSubProcess"' }, false],
    ['event head', { event: event('b:event', typedBoundary) }, true],
    ['generic flowElement boundary', { event: event('b:flowElement', typedBoundary) }, true],
    ['untyped event head', { event: event('b:event') }, false],
    ['catchEvent head', { event: event('b:catchEvent', typedBoundary) }, false],
    ['foreign event head', { event: event('v:event', typedBoundary) }, false],
    ['rebound boundary type', { event: event('b:event', ' x:type="q:tBoundaryEvent"', ' xmlns:q="urn:foreign"') }, false],
    ['unrecognized boundary type', { event: event('b:event', ' x:type="b:tUnknown"') }, false],
  ];
  for (const api of [bpmn, wasm]) {
    for (const [label, options, normalize] of contexts) {
      const source = boundaryInProcess(options);
      const doc = api.parse(source);
      assert.equal(doc.xml, source, label);
      assert.equal(api.stringifyInteroperable(doc), normalize
        ? source.replace('cancelActivity="0"', 'cancelActivity="false"')
        : source, label);
      assert.equal(api.stringifyInteroperable(doc, { preserveDocumentation: true }), source, label);
      assert.equal(api.stringify(doc), source, label);
    }
  }
});

test('typed event normalization requires effective derivation from Event', () => {
  const reparentedCatchEvent = {
    prefix: schema.prefix,
    uri: schema.uri,
    xml: schema.xml,
    types: [{
      ...schema.types.find(type => type.name === 'CatchEvent'),
      superClass: ['bpmn:FlowNode'],
    }],
  };
  for (const api of [bpmn, wasm]) {
    for (const value of ['0', ' false ']) {
      const directEvent = `<b:boundaryEvent id="Reminder" attachedToRef="Host" cancelActivity="${value}"/>`;
      const genericEvent = directEvent.replace('<b:boundaryEvent', '<b:event x:type="b:tBoundaryEvent"');
      const generic = boundaryInProcess({ event: genericEvent });
      const direct = boundaryInProcess({ event: directEvent });
      const authored = `cancelActivity="${value}"`;
      const canonical = 'cancelActivity="false"';

      assert.equal(api.stringifyInteroperable(api.parse(generic)), generic.replace(authored, canonical));
      const reparented = api.parse(generic, [reparentedCatchEvent]);
      assert.equal(reparented.model.elements.find(e => e.id === 'Reminder').type_name, 'bpmn:BoundaryEvent');
      assert.equal(api.stringifyInteroperable(reparented), generic);
      assert.equal(api.stringifyInteroperable(api.parse(direct, [reparentedCatchEvent])), direct.replace(authored, canonical));
    }
  }
});

test('canonical replacement keys block normalization while custom reference cleanup still runs', () => {
  const event = '<b:boundaryEvent id="Reminder" attachedToRef="t:Host" cancelActivity="0" exampleLink="t:Host"/>';
  const source = boundaryInProcess({ event });
  const boundary = schema.types.find(type => type.name === 'BoundaryEvent');
  const replacement = (prefix, type) => ({
    name: 'Custom declaration',
    prefix,
    uri: bpmnNamespace,
    xml: { tagAlias: 'lowerCase', typePrefix: 't' },
    types: [type],
  });
  const properties = [
    ...boundary.properties.map(property => property.name === 'cancelActivity'
      ? { ...property, default: false }
      : property),
    { name: 'exampleLink', type: 'bpmn:Activity', isAttr: true, isReference: true },
  ];
  const cases = [
    ['same key', source, replacement('bpmn', { ...boundary, properties }), true, false],
    ['explicit key', source, replacement('v', {
      ...boundary, name: 'bpmn:BoundaryEvent', superClass: ['bpmn:CatchEvent'], properties,
    }), true, false],
    ['harmless bpmn extension', source, replacement('bpmn', { name: 'OtherEvent' }), false, true],
  ];
  for (const [key, options, label = key] of [
    ['Definitions', {}],
    ['Process', {}],
    ['RootElement', { processTag: 'b:rootElement', processType: ' x:type="b:tProcess"' }],
    ['Transaction', {}],
    ['SubProcess', {}],
    ['AdHocSubProcess', { parentType: ' x:type="q:tAdHocSubProcess"' }],
    ['SubProcess', { parentType: ' x:type="q:tAdHocSubProcess"' }, 'SubProcess head for AdHocSubProcess'],
    ['FlowElement', { parentTag: 'b:flowElement' }],
    ['Event', { event: '<b:event id="Reminder" x:type="b:tBoundaryEvent" attachedToRef="t:Host" cancelActivity="0"/>' }],
  ]) {
    cases.push([label, boundaryInProcess(options),
      replacement('bpmn', schema.types.find(type => type.name === key)), false, false]);
  }
  for (const api of [bpmn, wasm]) {
    for (const [label, xml, extension, customRef, normalize] of cases) {
      const withBareAttachment = xml.replace('attachedToRef="t:Host"', 'attachedToRef="Host"');
      assert.equal(api.stringifyInteroperable(api.parse(xml)),
        withBareAttachment.replace('cancelActivity="0"', 'cancelActivity="false"'), label);
      const doc = api.parse(xml, [extension]);
      assert.equal(doc.xml, xml, label);
      assert.equal(doc.model.elements.find(e => e.id === 'Reminder').type_name, 'bpmn:BoundaryEvent', label);
      let expected = withBareAttachment;
      if (customRef) expected = expected.replace('exampleLink="t:Host"', 'exampleLink="Host"');
      if (normalize) expected = expected.replace('cancelActivity="0"', 'cancelActivity="false"');
      assert.equal(api.stringifyInteroperable(doc), expected, label);
      assert.equal(api.stringify(doc), xml, label);
    }
  }
});
