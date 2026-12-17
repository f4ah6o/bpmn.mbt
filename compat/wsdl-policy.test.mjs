import test from 'node:test';
import assert from 'node:assert/strict';
import { validateImports } from '../dist/bindings/imports.mjs';

const bpmn = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:root">
  <import namespace="urn:api" location="api.wsdl" importType="http://schemas.xmlsoap.org/wsdl/"/>
</definitions>`;
const policy = '<wsp:Policy wsu:Id="P"><wsp:ExactlyOne><wsp:All/></wsp:ExactlyOne></wsp:Policy>';
const refPolicy = (id, target) => `<wsp:Policy wsu:Id="${id}"><wsp:ExactlyOne><wsp:All><wsp:PolicyReference URI="#${target}"/></wsp:All></wsp:ExactlyOne></wsp:Policy>`;
const withAssertion = (xml) => policy.replace('<wsp:All/>', `<wsp:All>${xml}</wsp:All>`);
const wsdl = (extra, binding = '<wsp:PolicyReference URI="#P"/>') => `
<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:tns="urn:api"
  xmlns:wsp="http://www.w3.org/ns/ws-policy"
  xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"
  xmlns:v="urn:vendor" targetNamespace="urn:api">
  <wsdl:portType name="PT"/>
  <wsdl:binding name="B" type="tns:PT">${binding}</wsdl:binding>
  ${extra}
</wsdl:definitions>`;
const diagnostics = (document) => validateImports(bpmn, { 'api.wsdl': document });
const codes = (result) => result.map(({ code }) => code);
const expectDiagnostic = async (document, code, severity) => {
  const result = await diagnostics(document);
  assert.ok(codes(result).includes(code), `expected ${code}, got ${codes(result).join(', ') || 'none'}`);
  if (severity) assert.equal(result.find((d) => d.code === code)?.severity, severity);
};

test('valid same-document policy reference has no errors', async () => {
  const result = await diagnostics(wsdl(policy));
  assert.deepEqual(result.filter(({ severity }) => severity === 'error'), []);
});

test('missing local policy target is reported', async () => {
  await expectDiagnostic(wsdl(policy, '<wsp:PolicyReference URI="#missing"/>'), 'ws-policy-reference');
});

test('duplicate policy ids are reported', async () => {
  await expectDiagnostic(wsdl(policy + policy), 'ws-policy-id');
});

test('cyclic policy references are reported', async () => {
  const cyclic = refPolicy('A', 'B') + refPolicy('B', 'A');
  await expectDiagnostic(wsdl(cyclic, '<wsp:PolicyReference URI="#A"/>'), 'ws-policy-cycle');
});

test('invalid assertion optional boolean is reported', async () => {
  await expectDiagnostic(wsdl(withAssertion('<v:Assertion wsp:Optional="perhaps"/>')), 'ws-policy-boolean');
});

test('unknown custom assertion is an uninterpreted warning', async () => {
  await expectDiagnostic(wsdl(withAssertion('<v:Assertion wsp:Optional="true"/>')), 'ws-policy-uninterpreted', 'warning');
});

test('required unknown WSDL extension is an error', async () => {
  const binding = '<wsp:PolicyReference URI="#P"/><v:Extension wsdl:required="true"/>';
  await expectDiagnostic(wsdl(policy, binding), 'wsdl-extension-required', 'error');
});

test('optional unknown WSDL extension is an uninterpreted warning', async () => {
  const binding = '<wsp:PolicyReference URI="#P"/><v:Extension wsdl:required="false"/>';
  await expectDiagnostic(wsdl(policy, binding), 'wsdl-extension-uninterpreted', 'warning');
});

const wsp = 'http://www.w3.org/ns/ws-policy';
const oldWsp = 'http://schemas.xmlsoap.org/ws/2004/09/policy';
const contract = 'http://schemas.microsoft.com/ws/2005/12/wsdl/contract';
const attached = (body, extra = {}) => validateImports(bpmn, { 'api.wsdl': wsdl('', body), ...extra });
const external = (body, name = 'External') => `<Policy xmlns="${wsp}" xml:id="${name}">${body}</Policy>`;

test('external expressions honor xml:base, ID fragments, legacy attachments and policy URI lists', () => {
  const binding = '<wsp:PolicyReference xml:base="policies/" URI="auth.xml#External"/>';
  const files = {
    'policies/auth.xml': external('<PolicyReference URI="nested.xml"/>'),
    'policies/nested.xml': external('<All/>'),
  };
  assert.deepEqual(attached(binding, files), []);
  assert.deepEqual(attached('<v:Subject wsp:PolicyURIs="policies/auth.xml#External policies/nested.xml"/>', files)
    .map(d => d.code), ['wsdl-extension-uninterpreted']);
  const legacy = wsdl(policy, '<wsp:PolicyReference URI="#P"/>').replace(wsp, oldWsp);
  assert.deepEqual(diagnostics(legacy), []);
  const cyclic = attached(binding, { ...files, 'policies/nested.xml': external('<PolicyReference URI="auth.xml#External"/>') });
  assert.ok(cyclic.some(d => d.code === 'ws-policy-cycle' && d.location === 'policies/auth.xml'));
  const missing = attached(binding, { ...files, 'policies/nested.xml': '<!DOCTYPE bad><bad/>' });
  assert.ok(missing.some(d => d.code === 'ws-policy-reference' && d.location === 'policies/auth.xml'));
});

test('named policies, attachments, digest diagnostics and distinct alternatives', () => {
  const named = policy.replace('wsu:Id="P"', 'Name="urn:auth"');
  assert.deepEqual(diagnostics(wsdl(named, '<wsp:PolicyReference URI="urn:auth"/>')), []);
  assert.ok(codes(diagnostics(wsdl(policy, '<wsp:PolicyAttachment/>'))).includes('ws-policy-attachment'));
  assert.ok(codes(diagnostics(wsdl(policy, '<wsp:PolicyReference URI="#P" DigestAlgorithm="urn:sha"/>'))).includes('ws-policy-digest'));
  assert.deepEqual(codes(diagnostics(wsdl(policy, '<wsp:PolicyReference URI="#P" Digest="YQ=="/>'))), ['ws-policy-digest-unverified']);
  const modes = '<AnonymousResponses xmlns="http://www.w3.org/2007/05/addressing/metadata"/>' +
    '<NonAnonymousResponses xmlns="http://www.w3.org/2007/05/addressing/metadata"/>';
  assert.ok(codes(diagnostics(wsdl(withAssertion(modes)))).includes('ws-policy-addressing'));
  assert.deepEqual(diagnostics(wsdl(policy.replace('<wsp:All/>', modes))), []);
});

const wcf = `<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" targetNamespace="urn:api"
  xmlns:t="urn:api" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:msc="${contract}"
  xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap12/" xmlns:wsp="${wsp}"
  xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:wsaw="http://www.w3.org/2006/05/addressing/wsdl">
  <wsdl:message name="Msg"><wsdl:part name="body" type="xs:string"/></wsdl:message>
  <wsdl:portType name="Port" msc:usingSession="true">
    <wsdl:operation name="Read" msc:isInitiating="true" msc:isTerminating="false">
      <wsdl:input message="t:Msg" wsaw:Action="urn:Read"/>
    </wsdl:operation>
  </wsdl:portType>
  <wsdl:binding name="Binding" type="t:Port">
    <wsp:Policy>
      <Streamed xmlns="http://schemas.microsoft.com/ws/2006/05/framing/policy"/>
      <WindowsTransportSecurity xmlns="http://schemas.microsoft.com/ws/2006/05/framing/policy"/>
    </wsp:Policy>
    <wsaw:UsingAddressing wsdl:required="true"/>
    <soap:binding transport="http://schemas.microsoft.com/soap/tcp"/>
    <wsdl:operation name="Read"><wsdl:input><soap:body use="literal"/></wsdl:input></wsdl:operation>
  </wsdl:binding>
  <wsdl:service name="Query"><wsdl:port name="Client" binding="t:Binding">
    <soap:address location="net.tcp://example.invalid/Query"/>
    <a:EndpointReference><a:Address>net.tcp://example.invalid/Query</a:Address></a:EndpointReference>
  </wsdl:port></wsdl:service>
</wsdl:definitions>`;

test('WCF session flags, transport declarations and WS-Addressing are scoped by namespace', () => {
  assert.deepEqual(diagnostics(wcf), []);
  for (const [from, to, code] of [
    ['msc:isInitiating="true"', 'msc:isInitiating="yes"', 'wsdl-wcf-session'],
    ['msc:usingSession="true"', 'msc:usingSession="2"', 'wsdl-wcf-session'],
    ['wsaw:Action="urn:Read"', 'wsaw:Action="relative"', 'wsdl-addressing'],
    ['location="net.tcp:', 'location="https:', 'wsdl-wcf-address'],
    ['<a:Address>net.tcp://example.invalid/Query</a:Address>', '', 'wsdl-addressing'],
    ['transport="http://schemas.microsoft.com/soap/tcp"', 'transport="urn:other"', 'wsdl-transport-uninterpreted'],
    ['WindowsTransportSecurity', 'VendorToken', 'ws-policy-uninterpreted'],
    [contract, 'urn:vendor', 'wsdl-extension-uninterpreted'],
  ]) assert.ok(codes(diagnostics(wcf.replace(from, to))).includes(code), code);
  for (const [name, scheme] of [['named-pipe', 'net.pipe'], ['msmq', 'net.msmq']]) {
    const model = wcf.replace('soap/tcp', 'soap/' + name).replaceAll('net.tcp:', scheme + ':');
    assert.deepEqual(diagnostics(model), []);
  }
});

test('WS-SecurityPolicy structural checks expose unsupported assertions and protect documentation', () => {
  const sp = 'http://docs.oasis-open.org/ws-sx/ws-securitypolicy/200702';
  const token = `<sp:TransportToken xmlns:sp="${sp}"><wsp:Policy><sp:HttpsToken/></wsp:Policy></sp:TransportToken>`;
  assert.deepEqual(diagnostics(wsdl(withAssertion(token))), []);
  assert.ok(codes(diagnostics(wsdl(withAssertion(`<TransportToken xmlns="${sp}"/>`)))).includes('ws-policy-security'));
  assert.ok(codes(diagnostics(wsdl(withAssertion(`<HttpsToken xmlns="${sp}" RequireClientCertificate="Y"/>`)))).includes('ws-policy-boolean'));
  assert.deepEqual(diagnostics(wsdl(policy + '<wsdl:documentation><v:Example wsdl:required="true"/></wsdl:documentation>')), []);
});

test('reliable messaging and identity extensions check declarations without contacting a service', () => {
  const declaration = `<rm:RMAssertion xmlns:rm="http://docs.oasis-open.org/ws-rx/wsrmp/200702"
    xmlns:m="http://schemas.microsoft.com/ws-rx/wsrmp/200702">
    <wsp:Policy><rm:DeliveryAssurance><wsp:Policy><rm:ExactlyOnce/><rm:InOrder/></wsp:Policy></rm:DeliveryAssurance></wsp:Policy>
    <m:InactivityTimeout Milliseconds="30000"/>
  </rm:RMAssertion>`;
  const check = xml => codes(diagnostics(wsdl(withAssertion(xml))));
  assert.deepEqual(check(declaration), []);
  assert.ok(check(declaration.replace('30000', '-10')).includes('ws-policy-reliable'));
  assert.ok(check(declaration.replace('<rm:InOrder/>', '<rm:AtMostOnce/>')).includes('ws-policy-reliable'));
  const identity = wcf.replace('</a:EndpointReference>', `<Identity xmlns="http://schemas.xmlsoap.org/ws/2006/02/addressingidentity">
    <Dns>example.invalid</Dns></Identity></a:EndpointReference>`);
  assert.deepEqual(diagnostics(identity), []);
  assert.ok(codes(diagnostics(identity.replace('<Dns>example.invalid</Dns>', '<Dns/>'))).includes('wsdl-wcf-identity'));
  assert.ok(codes(diagnostics(wsdl(policy.replace('wsu:Id="P"', 'wsu:Id="P" xml:id="Q"')))).includes('ws-policy-id'));
});
