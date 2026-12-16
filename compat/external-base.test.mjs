import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const xsd = 'http://www.w3.org/2001/XMLSchema';
const root = { xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
  <import namespace="urn:service" location="api/service.wsdl" importType="http://www.w3.org/TR/wsdl20/"/>
</definitions>` };
const wsdl = `<description xmlns="http://www.w3.org/ns/wsdl" targetNamespace="urn:service"
  xmlns:x="${xsd}" xml:base="../common/">
  <types xml:base="dto/"><x:schema targetNamespace="urn:data" xml:base="v2/">
    <x:include xml:base="local/" schemaLocation="part.xsd"/>
  </x:schema></types>
</description>`;
test('nested XML Base in WSDL and embedded schema resolves only within the supplied catalog', async () => {
  const imports = { 'api/service.wsdl': wsdl, 'api/part.xsd': '<bad/>' };
  const missing = await validateModel(bpmn, root, { imports });
  assert(missing.diagnostics.some(d => d.code === 'import-missing'));
  imports['common/dto/v2/local/part.xsd'] = `<schema xmlns="${xsd}"><element name="n" type="int"/></schema>`;
  const linked = await validateModel(bpmn, root, { imports });
  assert.deepEqual(linked.diagnostics, []);
});
