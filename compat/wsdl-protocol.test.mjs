import assert from 'node:assert/strict';
import test from 'node:test';
import { validateImports } from '../dist/bindings/imports.mjs';

const bpmn = (importType) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:root">
  <import namespace="urn:api" location="api.wsdl" importType="${importType}"/>
</definitions>`;

const codes = (xml, wsdl) => validateImports(xml, { 'api.wsdl': wsdl })
  .filter((diagnostic) => diagnostic.severity === 'error')
  .map((diagnostic) => diagnostic.code);

const wsdl11 = `<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:tns="urn:api" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" targetNamespace="urn:api">
  <message name="Ping"><part name="text" type="xs:string"/></message>
  <portType name="Api"><operation name="Ping"><input message="tns:Ping"/></operation></portType>
  <binding name="ApiBinding" type="tns:Api">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="Ping"><soap:operation soapAction="urn:ping"/><input><soap:body use="literal"/></input></operation>
  </binding>
  <service name="ApiService"><port name="ApiPort" binding="tns:ApiBinding"><soap:address location="http://example.com/api"/></port></service>
</definitions>`;

const wsdl20 = `<description xmlns="http://www.w3.org/ns/wsdl" xmlns:tns="urn:api" xmlns:whttp="http://www.w3.org/ns/wsdl/http" targetNamespace="urn:api">
  <interface name="Api"><operation name="Call" pattern="http://www.w3.org/ns/wsdl/in-out"><input element="#any"/><output element="#any"/></operation></interface>
  <binding name="ApiBinding" interface="tns:Api" type="http://www.w3.org/ns/wsdl/http"><operation ref="tns:Call" whttp:method="POST"/></binding>
  <service name="ApiService" interface="tns:Api"><endpoint name="ApiEndpoint" binding="tns:ApiBinding" address="http://example.com/api"/></service>
</description>`;

test('WSDL 1.1 protocol binding validation', () => {
  const xml = bpmn('http://schemas.xmlsoap.org/wsdl/');
  assert.deepEqual(codes(xml, wsdl11), []);

  const noTransport = wsdl11.replace(' transport="http://schemas.xmlsoap.org/soap/http"', '');
  assert.ok(codes(xml, noTransport).includes('wsdl-soap'));

  const typedAndElement = wsdl11.replace('<part name="text" type="xs:string"/>', '<part name="text" type="xs:string" element="xs:string"/>');
  assert.ok(codes(xml, typedAndElement).includes('wsdl-message'));

  const wrongPortType = wsdl11.replace('binding name="ApiBinding" type="tns:Api"', 'binding name="ApiBinding" type="tns:Missing"');
  assert.ok(codes(xml, wrongPortType).includes('wsdl-reference'));
});

test('WSDL 2.0 protocol binding validation', () => {
  const xml = bpmn('http://www.w3.org/TR/wsdl20/');
  assert.deepEqual(codes(xml, wsdl20), []);

  const missingOutput = wsdl20.replace('<output element="#any"/>', '');
  assert.ok(codes(xml, missingOutput).includes('wsdl-mep'));

  const badMethod = wsdl20.replace('whttp:method="POST"', 'whttp:method="P O S T"');
  assert.ok(codes(xml, badMethod).includes('wsdl-http'));
});

const v1 = 'http://schemas.xmlsoap.org/wsdl/';
const v2 = 'http://www.w3.org/TR/wsdl20/';
const xsd = 'http://www.w3.org/2001/XMLSchema';
const soap = 'http://www.w3.org/ns/wsdl/soap';
const http = 'http://www.w3.org/ns/wsdl/http';
const test11 = source => codes(bpmn(v1), source);
const test20 = source => codes(bpmn(v2), source);

test('WSDL 1.1 imports an external schema by namespace and links its port type to BPMN', () => {
  const root = bpmn(v1).replace('</definitions>', `
    <message id="M"/><interface xmlns:s="urn:api" name="Api" id="I" implementationRef="s:Api">
      <operation name="Ping" id="Op" implementationRef="s:Ping"><inMessageRef>M</inMessageRef></operation>
    </interface></definitions>`);
  const schema = `<schema xmlns="${xsd}" targetNamespace="urn:model"><element name="Request" type="string"/></schema>`;
  const service = wsdl11.replace('<message ', '<import namespace="urn:model" location="request.xsd"/><message ')
    .replace('type="xs:string"', 'xmlns:m="urn:model" element="m:Request"');
  const catalog = { 'api.wsdl': service, 'request.xsd': schema };
  assert.deepEqual(validateImports(root, catalog), []);
  const invalid = { ...catalog, 'api.wsdl': service.replace('m:Request', 'm:Missing') };
  assert.ok(validateImports(root, invalid).some(d => d.code === 'wsdl-reference'));
});

test('WSDL 1.1 MIME, SOAP body, header, action, address and overload identity', () => {
  const service = wsdl11.replace('<soap:body use="literal"/>', `
    <soap:header message="tns:Ping" part="text" use="literal"/>
    <soap:body parts="text" use="literal"/>
  `);
  assert.deepEqual(test11(service), []);
  for (const [from, to, code] of [
    ['parts="text"', 'parts="missing"', 'wsdl-message'],
    ['part="text"', 'part="missing"', 'wsdl-message'],
    ['use="literal"', 'use="invalid"', 'wsdl-soap'],
    ['soapAction="urn:ping"', '', 'wsdl-soap'],
    ['http://example.com/api', '/relative', 'wsdl-address'],
    ['<input message="tns:Ping"/>', '<input message="tns:Ping"/><input message="tns:Ping"/>', 'wsdl-mep'],
    ['<input message="tns:Ping"/>', '<input message="tns:Ping"/></operation><operation name="Ping"><input message="tns:Ping"/>', 'wsdl-duplicate'],
    ['<input message="tns:Ping"/>', '<input message="tns:Missing"/>', 'wsdl-reference'],
    ['<portType name="Api">', '<portType name="Api"><operation name="X" parameterOrder="no"><input message="tns:Ping"/></operation>', 'wsdl-message'],
  ]) assert.ok(test11(service.replace(from, to)).includes(code), from);
  const mime = wsdl11.replace('<soap:body use="literal"/>', '<content xmlns="http://schemas.xmlsoap.org/wsdl/mime/" part="missing" type="text/plain"/>');
  assert.ok(test11(mime).includes('wsdl-message'));
});

test('WSDL 1.1 HTTP verb and URL replacement use the abstract input parts', () => {
  const source = wsdl11.replaceAll('soap:', 'http:').replace('xmlns:soap=', 'xmlns:http=')
    .replace('/wsdl/soap/', '/wsdl/http/')
    .replace(/style="document" transport="[^"]+"/, 'verb="GET"')
    .replace('soapAction="urn:ping"', 'location="/ping/(text)"')
    .replace('http:body use="literal"', 'http:urlReplacement');
  assert.deepEqual(test11(source), []);
  assert.ok(test11(source.replace('(text)', '(missing)')).includes('wsdl-http'));
  assert.ok(test11(source.replace('verb="GET"', 'verb="G ET"')).includes('wsdl-http'));
  assert.ok(test11(source.replace('<http:urlReplacement/>', '<http:urlEncoded/><http:urlReplacement/>')).includes('wsdl-http'));
});

test('WSDL 2.0 standard message patterns enforce labels and directions', () => {
  const one = '<input element="#any"/>';
  const two = '<output element="#any"/>';
  for (const [pattern, messages] of [
    ['in-only', one], ['robust-in-only', one], ['in-out', one + two],
    ['out-only', two], ['robust-out-only', two], ['out-in', two + one],
  ]) {
    const source = wsdl20.replace('in-out', pattern).replace(one + two, messages);
    assert.deepEqual(test20(source), [], pattern);
    assert.ok(test20(source.replace(messages, '')).includes('wsdl-mep'), pattern);
  }
  assert.ok(test20(wsdl20.replace('<input ', '<input messageLabel="Out" ')).includes('wsdl-mep'));
  assert.ok(test20(wsdl20.replace('whttp:method="POST"', 'whttp:location="/{open"')).includes('wsdl-http'));
  assert.ok(test20(wsdl20.replace('whttp:method="POST"', 'whttp:outputSerialization="application/x-www-form-urlencoded"')).includes('wsdl-http'));
});

test('WSDL 2.0 SOAP protocol and default request-response mapping', () => {
  const service = wsdl20.replace(`type="${http}"`, `type="${soap}" xmlns:s="${soap}" s:protocol="http://www.w3.org/2003/05/soap/bindings/HTTP/"`)
    .replace('whttp:method="POST"', 's:action="urn:call"');
  assert.deepEqual(test20(service), []);
  assert.ok(test20(service.replace(/ s:protocol="[^"]+"/, '')).includes('wsdl-soap'));
  assert.ok(test20(service.replace('s:protocol=', 's:version="9.0" s:protocol=')).includes('wsdl-soap'));
  const oneWay = service.replace('in-out', 'in-only').replace('<output element="#any"/>', '');
  assert.ok(test20(oneWay).includes('wsdl-mep'));
  assert.deepEqual(test20(oneWay.replace('s:action=', 's:mep="http://www.w3.org/2006/08/soap/mep/one-way/" s:action=')), []);
});
