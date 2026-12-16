import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateImports } from '../dist/bindings/imports.mjs';

const xsd = 'http://www.w3.org/2001/XMLSchema';
const wsdl = 'http://www.w3.org/TR/wsdl20/';
const wsdlNs = 'http://www.w3.org/ns/wsdl';
const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

const types = `<xs:schema xmlns:xs="${xsd}" targetNamespace="urn:types">
  <xs:include schemaLocation="chameleon.xsd"/>
</xs:schema>`;
const chameleon = `<xs:schema xmlns:xs="${xsd}" xmlns:t="urn:types">
  <xs:include schemaLocation="nested.xsd"/>
  <xs:simpleType name="Identifier"><xs:restriction base="xs:string"/></xs:simpleType>
  <xs:element name="Order" type="t:Identifier"/>
</xs:schema>`;
const nested = `<xs:schema xmlns:xs="${xsd}" xmlns:t="urn:types">
  <xs:complexType name="Payload"><xs:sequence><xs:element name="id" type="t:Identifier"/></xs:sequence></xs:complexType>
  <xs:element name="Nested" type="t:Payload"/>
</xs:schema>`;
const contract = `<description xmlns="${wsdlNs}" xmlns:tns="urn:service" xmlns:m="urn:messages" targetNamespace="urn:service">
  <types><xs:schema xmlns:xs="${xsd}" targetNamespace="urn:messages">
    <xs:element name="Input" type="xs:string"/><xs:element name="Output" type="xs:string"/>
  </xs:schema></types>
  <interface name="Mail">
    <operation name="Notify" pattern="${wsdlNs}/in-out">
      <input element="m:Input"/><output element="m:Output"/>
    </operation>
  </interface>
  <interface name="Other">
    <operation name="Elsewhere" pattern="${wsdlNs}/in-only"><input element="m:Input"/></operation>
  </interface>
  <binding name="MailBinding" interface="tns:Mail" type="${wsdlNs}/soap" xmlns:wsoap="http://www.w3.org/ns/wsdl/soap" wsoap:protocol="http://www.w3.org/2003/05/soap/bindings/HTTP/">
    <operation ref="tns:Notify"/>
  </binding>
  <binding name="OtherBinding" wsoap:mepDefault="http://www.w3.org/2006/08/soap/mep/one-way/" interface="tns:Other" type="${wsdlNs}/soap" xmlns:wsoap="http://www.w3.org/ns/wsdl/soap" wsoap:protocol="http://www.w3.org/2003/05/soap/bindings/HTTP/">
    <operation ref="tns:Elsewhere"/>
  </binding>
  <service name="MailService" interface="tns:Mail">
    <endpoint name="MailEndpoint" binding="tns:MailBinding" address="urn:mail"/>
  </service>
</description>`;
const root = `<definitions xmlns="${model}" xmlns:t="urn:types" targetNamespace="urn:root">
  <import namespace="urn:types" location="types.xsd" importType="${xsd}"/>
  <import namespace="urn:service" location="service.wsdl" importType="${wsdl}"/>
  <itemDefinition id="NestedPayload" structureRef="t:Nested"/><process id="P"/>
</definitions>`;
const fixtures = {
  'types.xsd': types,
  'chameleon.xsd': chameleon,
  'nested.xsd': nested,
  'service.wsdl': contract,
};
const codes = patches => validateImports(root, { ...fixtures, ...patches }).map(d => d.code);

test('namespace-less nested XSD includes adopt the surrounding target namespace', () => {
  assert.deepEqual(codes({}), []);
  const missingType = chameleon.replace('type="t:Identifier"', 'type="t:Missing"');
  assert.ok(codes({ 'chameleon.xsd': missingType }).includes('xsd-reference'));
  const missingBase = chameleon.replace('base="xs:string"', 'base="t:Missing"');
  assert.ok(codes({ 'chameleon.xsd': missingBase }).includes('xsd-reference'));
  const complexBase = chameleon.replace('base="xs:string"', 'base="t:Payload"');
  assert.ok(codes({ 'chameleon.xsd': complexBase }).includes('xsd-type'));
  const cycle = '<xs:simpleType name="A"><xs:restriction base="t:B"/></xs:simpleType>' +
    '<xs:simpleType name="B"><xs:restriction base="t:A"/></xs:simpleType>';
  assert.ok(codes({ 'nested.xsd': nested.replace('</xs:schema>', cycle + '</xs:schema>') }).includes('xsd-cycle'));
});

test('WSDL 2.0 internal QName links are resolved and interface compatibility is checked', () => {
  assert.deepEqual(codes({}), []);
  const referenceCases = [
    ['operation', 'ref="tns:Notify"', 'ref="tns:Missing"'],
    ['input element', 'element="m:Input"', 'element="m:Missing"'],
    ['output element', 'element="m:Output"', 'element="m:Missing"'],
    ['endpoint binding', 'binding="tns:MailBinding"', 'binding="tns:Missing"'],
    ['binding interface', '<binding name="MailBinding" interface="tns:Mail"', '<binding name="MailBinding" interface="tns:Missing"'],
    ['service interface', '<service name="MailService" interface="tns:Mail"', '<service name="MailService" interface="tns:Missing"'],
  ];
  for (const [label, from, to] of referenceCases) {
    assert.ok(codes({ 'service.wsdl': contract.replace(from, to) }).includes('wsdl-reference'), label);
  }
  const wrongOperation = contract.replace('ref="tns:Notify"', 'ref="tns:Elsewhere"');
  assert.ok(codes({ 'service.wsdl': wrongOperation }).includes('wsdl-interface'));
  const wrongBinding = contract.replace('binding="tns:MailBinding"', 'binding="tns:OtherBinding"');
  assert.ok(codes({ 'service.wsdl': wrongBinding }).includes('wsdl-interface'));
});
