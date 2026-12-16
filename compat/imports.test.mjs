import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateImportGraph, validateImports } from '../dist/bindings/imports.mjs';
import { bpmn } from '../dist/bindings/js.mjs';
import { readFileSync } from 'node:fs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateModel, validateSchema } from '../dist/bindings/schema.mjs';

const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const xml = (ns, body) => `<definitions xmlns="${model}" targetNamespace="${ns}" xmlns:e="urn:ext">${body}</definitions>`;
const include = (ns = 'urn:ext', file = 'lib.bpmn', type = model) =>
  `<import namespace="${ns}" location="${file}" importType="${type}"/>`;
const local = (body, decl = include()) => xml('urn:root', decl + `<process id="P">${body}</process>`);
const lib = xml('urn:ext', '<message id="News"/><process id="Work"/><globalUserTask id="Review"/>');
const send = (value = 'e:News') => `<sendTask id="Sender" messageRef="${value}"/>`;
const call = value => `<callActivity id="Call" calledElement="${value}"/>`;
const catalog = { 'lib.bpmn': lib };
const codes = (...args) => validateImports(...args).map(d => d.code);

test('external QName matching uses the declaring scope and registry subtypes', async () => {
  const document = { xml: local(send() + call('e:Review')) };
  for (const xml of [document.xml, lib]) assert.equal((await validateSchema({ xml })).valid, true);
  const linked = validateImportGraph(document, { 'urn:ext': { xml: lib } });
  assert.deepEqual(linked.diagnostics, []);
  assert.equal(linked.documents.length, 1);
  const [missing] = bpmn.parse(document.xml).diagnostics;
  assert.ok(linked.resolved.has(JSON.stringify([missing.element_id, missing.message])));
  assert.deepEqual(codes(local(call('e:Work')), catalog), []);
  assert.deepEqual(codes(local(call('Work')), catalog), ['import-unqualified']);
  assert.deepEqual(codes(local(call('e:News')), catalog), ['import-type']);
  assert.deepEqual(codes(local(send('e:Work')), catalog), ['import-type']);
  assert.deepEqual(codes(local(send('e:Missing')), catalog), ['import-reference']);
  assert.deepEqual(codes(local(send('x:News')), catalog), ['import-qname']);
  assert.deepEqual(codes(local(send(), ''), catalog), ['import-undeclared']);
  assert.deepEqual(codes(local(send('X'), '')), ['import-reference']);
});

test('child QName scope, anonymous diagnostics and extension isolation', () => {
  const child = xml('urn:root', include() + `
    <interface id="Api" name="Api"><operation id="Op" name="Op">
      <inMessageRef xmlns:p="urn:ext">p:News</inMessageRef>
    </operation></interface>
    <process id="P"><extensionElements><sendTask messageRef="e:Missing"/></extensionElements></process>`);
  assert.deepEqual(codes(child, catalog), []);
  const duplicate = local('<sendTask messageRef="e:News"/><sendTask xmlns:e="urn:other" messageRef="e:News"/>');
  const linked = validateImportGraph(duplicate, catalog);
  assert.deepEqual(linked.diagnostics.map(d => d.code), ['import-undeclared']);
  assert.equal(linked.resolved.size, 0);
});

test('relative imports are resolved against each document, with no transitive scope leakage', () => {
  const baseURI = 'https://example.invalid/path/root.bpmn';
  const files = {
    'shared/a.bpmn': xml('urn:a', include('urn:ext', '../types/b.bpmn') + '<process id="A">' + send() + '</process>'),
    'https://example.invalid/path/types/b.bpmn': lib,
  };
  const decl = include('urn:a', './shared/a.bpmn');
  const linked = validateImportGraph(local('', decl), files, { baseURI });
  assert.deepEqual(linked.diagnostics, []);
  assert.deepEqual(linked.documents.map(d => d.location), [
    'https://example.invalid/path/shared/a.bpmn', 'https://example.invalid/path/types/b.bpmn',
  ]);
  assert.deepEqual(codes(local(send(), decl), files, { baseURI }), ['import-undeclared']);
  const invalid = { ...files, 'https://example.invalid/path/types/b.bpmn': xml('urn:ext', '') };
  const [failure] = validateImports(local('', decl), invalid, { baseURI });
  assert.equal(failure.code, 'import-reference');
  assert.equal(failure.location, 'https://example.invalid/path/shared/a.bpmn');
  assert.equal(failure.element_id, 'Sender');
});

test('cycles and repeated imports terminate, while ambiguous IDs are reported', () => {
  const root = local(call('e:Work'), include() + include());
  const cycle = xml('urn:ext', include('urn:root', 'root.bpmn') +
    '<process id="Work"><callActivity xmlns:r="urn:root" calledElement="r:P"/></process>');
  const graph = validateImportGraph(root, { 'lib.bpmn': cycle }, { baseURI: 'root.bpmn' });
  assert.deepEqual(graph.diagnostics.map(d => [d.code, d.severity]), [['import-cycle', 'warning']]);
  assert.equal(graph.documents.length, 1);
  assert.deepEqual(codes(local(send(), include() + include('urn:ext', 'other.bpmn')),
    { ...catalog, 'other.bpmn': lib }), ['import-ambiguous']);
  assert.deepEqual(codes(local(''), { 'lib.bpmn': xml('urn:ext', '<message id="M"/><message id="M"/>') }), ['import-duplicate-id']);
});

test('catalog-only validation rejects invalid declarations, documents, and namespaces', () => {
  assert.deepEqual(codes(local('', include('', 'lib.bpmn')), catalog), ['import-declaration']);
  assert.deepEqual(codes(local('', include('urn:ext', 'external.dmn', 'https://www.omg.org/spec/DMN/20191111/MODEL/'))), ['import-unsupported']);
  assert.deepEqual(codes(local('', include('urn:ext', 'https://example.invalid/remote.bpmn'))), ['import-missing']);
  assert.deepEqual(codes(local('', include('urn:ext', '__proto__')), {}), ['import-missing']);
  assert.deepEqual(codes(local(''), { 'lib.bpmn': xml('urn:wrong', '') }), ['import-namespace']);
  assert.deepEqual(codes(local(''), { 'lib.bpmn': '<!DOCTYPE test><test/>' }), ['import-document']);
  assert.deepEqual(codes(local(''), { 'lib.bpmn': '<invalid/>' }), ['import-document']);
  assert.deepEqual(codes(local(''), { ...catalog, 'unused.bpmn': '<invalid/>' }), []);
});

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('validateModel filters only successfully linked references and checks imported XSD · ' + runtime, async () => {
    const doc = { xml: local(send()) };
    const options = { imports: catalog };
    assert.equal((await validateModel(api, doc)).valid, false);
    const result = await validateModel(api, doc, options);
    assert.equal(result.valid, true, JSON.stringify(result.diagnostics));
    assert.ok(!result.diagnostics.some(d => d.code === 'unresolved-reference'));
    const missing = await validateModel(api, { xml: local(send('e:Unknown')) }, options);
    assert.equal(missing.valid, false);
    assert.ok(missing.diagnostics.some(d => d.code === 'import-reference'));
    const invalid = await validateModel(api, doc, { imports: {
      'lib.bpmn': xml('urn:ext', '<message id="News"/><invalidRootElement/>'),
    } });
    assert.equal(invalid.valid, false);
    assert.ok(invalid.diagnostics.some(d => d.code === 'import-schema'));
  });
}

const xsd = 'http://www.w3.org/2001/XMLSchema';
const wsdl = 'http://www.w3.org/TR/wsdl20/';
const service = `<description xmlns="http://www.w3.org/ns/wsdl" targetNamespace="urn:service">
  <interface name="Mail"><operation name="Notify" pattern="http://www.w3.org/ns/wsdl/in-only"><input element="#any"/></operation></interface>
</description>`;
const types = `<xs:schema xmlns:xs="${xsd}" targetNamespace="urn:types">
  <xs:complexType name="Envelope"/><xs:element name="Letter" type="xs:string"/>
</xs:schema>`;
const contracts = { 'types.xsd': types, 'mail.wsdl': service };
const order = xml('urn:root', include('urn:types', 'types.xsd', xsd) + include('urn:service', 'mail.wsdl', wsdl) + `
  <itemDefinition xmlns:t="urn:types" id="Payload" structureRef="t:Envelope"/>
  <itemDefinition xmlns:xs="${xsd}" id="Text" structureRef="xs:string"/>
  <message id="MailMessage" itemRef="Payload"/>
  <interface id="Mail" name="Mail" xmlns:s="urn:service" implementationRef="s:Mail">
    <operation id="Notify" name="Notify" implementationRef="s:Notify"><inMessageRef>MailMessage</inMessageRef></operation>
  </interface>`);

test('XSD 1.0 types and WSDL 2.0 symbols are linked without loading them as BPMN models', async () => {
  assert.deepEqual(codes(order, contracts), []);
  assert.deepEqual(codes(order.replace('t:Envelope', 't:Letter'), contracts), []);
  assert.deepEqual(codes(order.replace('t:Envelope', 't:Unknown'), contracts), ['import-reference']);
  assert.deepEqual(codes(order.replace('xs:string', 'xs:Unknown'), contracts), ['import-reference']);
  assert.deepEqual(codes(order.replace('s:Notify', 's:Mail'), contracts), ['import-type']);
  assert.deepEqual(codes(order.replace('s:Mail', 's:Missing'), contracts), ['import-reference']);
  assert.ok(codes(order, { ...contracts, 'mail.wsdl': types }).includes('import-type'));
  const linked = await validateModel(bpmn, { xml: order }, { imports: contracts });
  assert.equal(linked.valid, true, JSON.stringify(linked));
});

test('XML Schema includes expose same-namespace declarations only once', () => {
  const files = {
    ...contracts,
    'types.xsd': `<schema xmlns="${xsd}" targetNamespace="urn:types">
      <include schemaLocation="shared/shapes.xsd"/><include schemaLocation="shared/shapes.xsd"/>
    </schema>`,
    'shared/shapes.xsd': types,
  };
  assert.deepEqual(codes(order, files), []);
  assert.ok(codes(order, { ...files, 'shared/shapes.xsd': types.replace('urn:types', 'urn:wrong') })
    .includes('import-namespace'));
});

test('the same included XSD can adopt different namespaces without replacing the original declarations', () => {
  const body = xml('urn:root',
    include('urn:a', 'a.xsd', xsd) + include('urn:b', 'b.xsd', xsd) + `
      <itemDefinition id="A" xmlns:t="urn:a" structureRef="t:Envelope"/>
      <itemDefinition id="B" xmlns:t="urn:b" structureRef="t:Envelope"/>`);
  const files = {
    'a.xsd': `<xs:schema xmlns:xs="${xsd}" targetNamespace="urn:a">
      <xs:include schemaLocation="shared.xsd"/><xs:simpleType name="Key"><xs:restriction base="xs:ID"/></xs:simpleType>
    </xs:schema>`,
    'b.xsd': `<xs:schema xmlns:xs="${xsd}" targetNamespace="urn:b">
      <xs:include schemaLocation="shared.xsd"/><xs:simpleType name="Key"><xs:restriction base="xs:integer"/></xs:simpleType>
    </xs:schema>`,
    'shared.xsd': `<xs:schema xmlns:xs="${xsd}">
      <xs:complexType name="Envelope"><xs:sequence><xs:element name="key" type="Key"/>
        <xs:element name="nested" type="Envelope" minOccurs="0"/></xs:sequence></xs:complexType>
    </xs:schema>`,
  };
  assert.deepEqual(codes(body, files), []);
  const broken = { ...files, 'b.xsd': files['b.xsd'].replace('name="Key"', 'name="Other"') };
  assert.deepEqual(validateImports(body, broken).map(d => [d.code, d.namespace]), [['xsd-reference', 'urn:b']]);
});

test('XML Schema checks symbol spaces, declaration categories, list/union and QName rebinding', () => {
  const schema = `<xs:schema xmlns:xs="${xsd}" targetNamespace="urn:types" xmlns:t="urn:types">
    <xs:element name="Envelope" type="t:Envelope"/>
    <xs:complexType name="Envelope"><xs:attribute name="key" type="xs:ID"/></xs:complexType>
    <xs:simpleType name="Keys"><xs:list itemType="xs:positiveInteger"/></xs:simpleType>
    <xs:simpleType name="Either"><xs:union memberTypes="xs:string t:Keys"/></xs:simpleType>
  </xs:schema>`;
  const check = text => codes(order, { ...contracts, 'types.xsd': text });
  assert.deepEqual(check(schema), []);
  assert.ok(check(schema.replace('itemType="xs:positiveInteger"', 'itemType="t:Envelope"')).includes('xsd-type'));
  assert.ok(check(schema.replace('xs:string t:Keys', 'xs:string t:Missing')).includes('xsd-reference'));
  assert.ok(check(schema.replace('type="xs:ID"', 'xmlns:t="urn:other" type="t:Keys"')).includes('xsd-reference'));
  assert.ok(check(schema.replace('type="xs:ID"', 'type="t:Envelope"')).includes('xsd-type'));
  assert.ok(check(schema.replace('name="Keys"', 'name="Either"')).includes('xsd-duplicate'));
});

test('interface operation identity is scoped to the BPMN implementation and inherited WSDL ports', () => {
  const description = service.replace('<interface name="Mail">', `
    <interface name="Mail" extends="tns:Parent" xmlns:tns="urn:service"/>
    <interface name="Parent">`);
  assert.deepEqual(codes(order, { ...contracts, 'mail.wsdl': description }), []);
  const orphan = description.replace('extends="tns:Parent"', '');
  assert.ok(codes(order, { ...contracts, 'mail.wsdl': orphan }).includes('wsdl-interface'));
  const cycle = description.replace('extends="tns:Parent"', 'extends="tns:Mail"');
  assert.ok(codes(order, { ...contracts, 'mail.wsdl': cycle }).includes('wsdl-cycle'));
});

test('WSDL bindings select message labels of inherited operations and obey service interfaces', () => {
  const description = `<description xmlns="http://www.w3.org/ns/wsdl" targetNamespace="urn:service"
    xmlns:s="urn:service" xmlns:m="urn:messages">
    <types><xs:schema xmlns:xs="${xsd}" targetNamespace="urn:messages">
      <xs:element name="Mail" type="xs:string"/>
    </xs:schema></types>
    <interface name="Base">
      <operation name="Notify" pattern="http://www.w3.org/ns/wsdl/in-only"><input element="m:Mail"/></operation>
    </interface>
    <interface name="Mail" extends="s:Base"/>
    <binding name="Bound" wsoap:mepDefault="http://www.w3.org/2006/08/soap/mep/one-way/" interface="s:Mail" type="http://www.w3.org/ns/wsdl/soap" xmlns:wsoap="http://www.w3.org/ns/wsdl/soap" wsoap:protocol="http://www.w3.org/2003/05/soap/bindings/HTTP/">
      <operation ref="s:Notify"><input messageLabel="In"/></operation>
    </binding>
    <service name="Server" interface="s:Mail">
      <endpoint name="Public" binding="s:Bound" address="https://example.invalid/"/>
    </service>
  </description>`;
  const check = text => codes(order, { ...contracts, 'mail.wsdl': text });
  assert.deepEqual(check(description), []);
  assert.ok(check(description.replace('messageLabel="In"', 'messageLabel="Invalid"')).includes('wsdl-reference'));
  assert.ok(check(description.replace('element="m:Mail"', 'element="m:Missing"')).includes('wsdl-reference'));
  assert.ok(check(description.replace('binding="s:Bound"', 'binding="s:Unknown"')).includes('wsdl-reference'));
  assert.ok(check(description.replace('name="Server" interface="s:Mail"', 'name="Server" interface="s:Base"')).includes('wsdl-interface'));
  assert.ok(check(description.replace('<input messageLabel="In"/>', '<input/><input/>')).includes('wsdl-duplicate'));
});
