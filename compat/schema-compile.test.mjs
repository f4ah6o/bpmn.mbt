import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const XSD = 'http://www.w3.org/2001/XMLSchema';
const WSDL = 'http://www.w3.org/TR/wsdl20/';
const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const root = (location = 'types.xsd', type = XSD) => ({
  xml: `<definitions xmlns="${model}" targetNamespace="urn:example">
    <import namespace="urn:data" location="${location}" importType="${type}"/>
  </definitions>`,
});
const schema = (body, namespace = 'urn:data') => `<xs:schema xmlns:xs="${XSD}" xmlns:d="urn:data"
  ${namespace ? 'targetNamespace="' + namespace + '"' : ''}>
  ${body}
</xs:schema>`;
const valid = '<xs:element name="order" type="xs:integer"/>';
const invalid = '<xs:element name="order" type="xs:integer" default="not-an-integer"/>';
function compileError(result, location) {
  assert.equal(result.valid, false, JSON.stringify(result));
  const d = result.diagnostics.find(d => d.code === 'xsd-compile' && d.location === location);
  assert.ok(d, JSON.stringify(result));
  assert.equal(d.severity, 'error');
  return d;
}

test('validates declarations with no instances and reports the actual schema, not the BPMN document', async () => {
  const result = await validateModel(bpmn, root(), { imports: { 'types.xsd': schema(invalid) } });
  const problem = compileError(result, 'types.xsd');
  assert.equal(problem.namespace, 'urn:data');
  assert.equal(problem.line, 3);
  assert.ok(result.schema.valid);
  assert.doesNotMatch(problem.message, /<xs:element|\.wasm|data:application/);
  const ok = await validateModel(bpmn, root(), { imports: { 'types.xsd': schema(valid) } });
  assert.equal(ok.valid, true, JSON.stringify(ok));
});

test('compiles content-model constraints, identity selectors and forbidden text', async () => {
  for (const body of [
    '<xs:complexType name="Bad"><xs:sequence><xs:element name="n" minOccurs="2" maxOccurs="1"/></xs:sequence></xs:complexType>',
    '<xs:element name="e"><xs:key name="K"><xs:selector xpath="//bad"/><xs:field xpath="@id"/></xs:key></xs:element>',
    '<xs:element name="e">stray character data</xs:element>',
  ]) {
    compileError(await validateModel(bpmn, root(), { imports: { 'types.xsd': schema(body) } }), 'types.xsd');
  }
});

test('nested includes use the including context, and a child failure retains its relative catalog path', async () => {
  const source = root('schemas/main.xsd');
  const imports = {
    'schemas/main.xsd': schema(`<xs:include schemaLocation="../common/parts.xsd"/>
      <xs:simpleType name="Code"><xs:restriction base="xs:string"/></xs:simpleType>`),
    'common/parts.xsd': schema(`<xs:include schemaLocation="values.xsd"/>
      <xs:element name="code" type="d:Code"/>`, ''),
    'common/values.xsd': schema(valid, ''),
  };
  const ok = await validateModel(bpmn, source, { imports });
  assert.equal(ok.valid, true, JSON.stringify(ok));
  imports['common/values.xsd'] = schema(invalid, '');
  compileError(await validateModel(bpmn, source, { imports }), 'common/values.xsd');
});

test('network-shaped URLs, namespace-only imports and unreachable catalog entries stay offline', async () => {
  const address = 'https://schemas.invalid/a/main.xsd';
  for (const [attribute, key] of [
    ['schemaLocation="../b/values.xsd"', 'https://schemas.invalid/b/values.xsd'],
    ['', 'urn:values'],
  ]) {
    const imports = {
      [address]: schema(`<xs:import namespace="urn:values" ${attribute}/>
        <xs:element xmlns:v="urn:values" name="order" type="v:Code"/>`),
      [key]: schema('<xs:simpleType name="Code"><xs:restriction base="xs:integer"/></xs:simpleType>', 'urn:values'),
      'unused.xsd': schema(invalid),
    };
    const ok = await validateModel(bpmn, root(address), { imports });
    assert.equal(ok.valid, true, JSON.stringify(ok));
    delete imports[key];
    const missing = await validateModel(bpmn, root(address), { imports });
    assert.ok(missing.diagnostics.some(d => d.code === 'import-missing'));
  }
});

test('WSDL embedded schemas retain inherited bindings and are individually compiled', async () => {
  const inline = body => `<description xmlns="http://www.w3.org/ns/wsdl" xmlns:xs="${XSD}" targetNamespace="urn:data">
    <types>
      <xs:schema targetNamespace="urn:payload">${valid}</xs:schema>
      <xs:schema targetNamespace="urn:other">${body}</xs:schema>
    </types>
  </description>`;
  const document = root('data.wsdl', WSDL);
  const check = body => validateModel(bpmn, document, { imports: { 'data.wsdl': inline(body) } });
  const ok = await check(valid);
  assert.equal(ok.valid, true, JSON.stringify(ok));
  const error = compileError(await check(invalid), 'data.wsdl');
  assert.equal(error.namespace, 'urn:other');
});

test('doctype and undeclared catalog documents cannot become compiler inputs', async () => {
  const input = schema('<xs:include schemaLocation="file:///not-a-catalog-file.xsd"/>');
  const unknown = await validateModel(bpmn, root(), { imports: { 'types.xsd': input } });
  assert.equal(unknown.valid, false);
  assert.ok(unknown.diagnostics.some(d => d.code === 'import-missing'));
  const dtd = await validateModel(bpmn, root(), { imports: { 'types.xsd': '<!DOCTYPE schema>' + schema(valid) } });
  assert.ok(dtd.diagnostics.some(d => d.code === 'import-document'));
});

test('same-namespace split imports keep every reachable declaration available', async () => {
  const imports = {
    'types.xsd': schema(`<xs:import namespace="urn:other" schemaLocation="a.xsd"/>
      <xs:import namespace="urn:other" schemaLocation="b.xsd"/>
      <xs:element xmlns:v="urn:other" name="a" type="v:A"/>
      <xs:element xmlns:v="urn:other" name="b" type="v:B"/>`),
    'a.xsd': schema('<xs:complexType name="A"/>', 'urn:other'),
    'b.xsd': schema('<xs:complexType name="B"/>', 'urn:other'),
  };
  const result = await validateModel(bpmn, root(), { imports });
  assert.equal(result.valid, true, JSON.stringify(result));
  imports['b.xsd'] = schema('<xs:complexType name="B"/>' + invalid, 'urn:other');
  compileError(await validateModel(bpmn, root(), { imports }), 'b.xsd');
});

test('compiles a redefinition against its local base and preserves opaque annotations', async () => {
  const source = schema(`<xs:redefine schemaLocation="base.xsd">
    <xs:simpleType name="Code"><xs:restriction base="d:Code"><xs:maxLength value="2"/></xs:restriction></xs:simpleType>
  </xs:redefine>
  <xs:annotation><xs:documentation xml:lang="ja">例 &amp; 確認</xs:documentation>
    <xs:appinfo><meta:doc xmlns:meta="urn:meta" sample="&quot;X&quot;"/></xs:appinfo>
  </xs:annotation>
  <xs:element name="code" type="d:Code" default="OK"/>`);
  const check = xml => validateModel(bpmn, root(), { imports: {
    'types.xsd': xml,
    'base.xsd': schema('<xs:simpleType name="Code"><xs:restriction base="xs:string"/></xs:simpleType>'),
  } });
  const ok = await check(source);
  assert.equal(ok.valid, true, JSON.stringify(ok));
  compileError(await check(source.replace('default="OK"', 'default="ABCD"')), 'types.xsd');
});

test('WSDL 1.1 embedded schemas can include declarations from a relative catalog entry', async () => {
  const language = 'http://schemas.xmlsoap.org/wsdl/';
  const document = root('contracts/data.wsdl', language);
  const wsdl = `<definitions xmlns="${language}" xmlns:xs="${XSD}" targetNamespace="urn:data">
    <types><xs:schema targetNamespace="urn:messages"><xs:include schemaLocation="../shared.xsd"/></xs:schema></types>
  </definitions>`;
  const check = body => validateModel(bpmn, document, { imports: {
    'contracts/data.wsdl': wsdl, 'shared.xsd': schema(body, ''),
  } });
  const ok = await check(valid);
  assert.equal(ok.valid, true, JSON.stringify(ok));
  compileError(await check(invalid), 'shared.xsd');
});

test('mutual namespace imports compile once per entry without treating the import cycle as a type cycle', async () => {
  const imports = {
    'types.xsd': schema('<xs:import namespace="urn:other" schemaLocation="other.xsd"/>' + valid),
    'other.xsd': schema('<xs:import namespace="urn:data" schemaLocation="types.xsd"/>' + valid, 'urn:other'),
  };
  const ok = await validateModel(bpmn, root(), { imports });
  assert.equal(ok.valid, true, JSON.stringify(ok));
  assert.ok(ok.diagnostics.some(d => d.code === 'import-cycle' && d.severity === 'warning'));
});
