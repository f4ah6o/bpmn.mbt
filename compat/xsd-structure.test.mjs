import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { validateImports } from "../dist/bindings/imports.mjs";

const XSD = "http://www.w3.org/2001/XMLSchema";
const root = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:main"><import namespace="urn:test" location="a.xsd" importType="${XSD}"/></definitions>`;
const xsd = (body) => `<xs:schema xmlns:xs="${XSD}" targetNamespace="urn:test" elementFormDefault="qualified">${body}</xs:schema>`;
const run = (body) => validateImports(root, { "a.xsd": xsd(body) });

const validCases = [
  ["pattern and enumeration repetition", '<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{2}"/><xs:pattern value="[0-9]{2}"/><xs:enumeration value="AB"/><xs:enumeration value="12"/></xs:restriction></xs:simpleType>'],
  ["valid choice and optional sequence", '<xs:complexType name="Pick"><xs:choice><xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/></xs:choice></xs:complexType><xs:complexType name="Opt"><xs:sequence minOccurs="0"><xs:element name="c" type="xs:string"/></xs:sequence></xs:complexType>'],
];
for (const [name, body] of validCases) {
  test(`valid: ${name}`, () => assert.deepEqual(run(body), []));
}

const invalidCases = [
  ["fractionDigits greater than totalDigits", '<xs:simpleType name="D"><xs:restriction base="xs:decimal"><xs:totalDigits value="2"/><xs:fractionDigits value="3"/></xs:restriction></xs:simpleType>', "xsd-facet"],
  ["minExclusive together with minInclusive", '<xs:simpleType name="R"><xs:restriction base="xs:decimal"><xs:minExclusive value="0"/><xs:minInclusive value="0"/></xs:restriction></xs:simpleType>', "xsd-facet"],
  ["duplicate maxLength facets", '<xs:simpleType name="L"><xs:restriction base="xs:string"><xs:maxLength value="4"/><xs:maxLength value="8"/></xs:restriction></xs:simpleType>', "xsd-facet"],
  ["length facet on boolean", '<xs:simpleType name="B"><xs:restriction base="xs:boolean"><xs:length value="1"/></xs:restriction></xs:simpleType>', "xsd-facet"],
  ["minOccurs greater than maxOccurs", '<xs:complexType name="O"><xs:sequence><xs:element name="e" type="xs:string" minOccurs="2" maxOccurs="1"/></xs:sequence></xs:complexType>', "xsd-occurs"],
  ["xs:all invalid bounds", '<xs:complexType name="A"><xs:all minOccurs="0" maxOccurs="2"><xs:element name="e" type="xs:string"/></xs:all></xs:complexType>', "xsd-occurs"],
  ["type attribute competing with inline simpleType", '<xs:element name="bad" type="xs:string"><xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="1"/></xs:restriction></xs:simpleType></xs:element>', "xsd-content"],
  ["sequence and choice siblings on one complexType", '<xs:complexType name="Mixed"><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence><xs:choice><xs:element name="b" type="xs:string"/></xs:choice></xs:complexType>', "xsd-content"],
  ["xs:list with itemType and nested simpleType", '<xs:simpleType name="BadList"><xs:list itemType="xs:string"><xs:simpleType><xs:restriction base="xs:string"/></xs:simpleType></xs:list></xs:simpleType>', "xsd-content"],
];
for (const [name, body, code] of invalidCases) {
  test(`invalid: ${name}`, () => {
    assert.ok(run(body).some((d) => d.code === code), `expected ${code}`);
  });
}

const restriction = (base, facets) =>
  `<xs:simpleType name="Limited"><xs:restriction base="xs:${base}">${facets}</xs:restriction></xs:simpleType>`;

for (const [name, base, body, invalid] of [
  ['unsigned precision', 'unsignedLong', '<xs:maxInclusive value="18446744073709551615"/>', '18446744073709551616'],
  ['integer consistency', 'int', '<xs:fractionDigits value="0"/>', '1'],
  ['lexical numeric range', 'decimal', '<xs:maxExclusive value="-12.25"/>', 'NaN'],
  ['whitespace narrowing', 'normalizedString', '<xs:whiteSpace value="collapse"/>', 'preserve'],
  ['enumerated value space', 'byte', '<xs:enumeration value="-128"/>', '-129'],
]) {
  test('facet: ' + name, () => {
    assert.deepEqual(run(restriction(base, body)), []);
    const [finding] = run(restriction(base, body.replace(/value="[^"]*"/, 'value="' + invalid + '"')));
    assert.equal(finding?.code, 'xsd-facet');
    assert.equal(finding.location, 'a.xsd');
    assert.equal(finding.element_id, 'Limited');
  });
}

test('arbitrary precision decimal bounds compare canonical values without a JS Number round trip', () => {
  const bounds = high => restriction('decimal',
    '<xs:minExclusive value="-0.23000000000000000000000001"/><xs:maxInclusive value="' + high + '"/>');
  assert.deepEqual(run(bounds('-0.23')), []);
  assert.equal(run(bounds('-0.2300000000000000000000000100'))[0]?.code, 'xsd-facet');
});

test('facets and default values inherit through a chameleon include', () => {
  const graph = (max, value) => validateImports(root, {
    'a.xsd': xsd('<xs:include schemaLocation="common.xsd"/>' +
      '<xs:element name="Text" xmlns:t="urn:test" type="t:Short" default="' + value + '"/>'),
    'common.xsd': `<xs:schema xmlns:xs="${XSD}">
      <xs:simpleType name="Short"><xs:restriction base="Base"><xs:maxLength value="${max}"/></xs:restriction></xs:simpleType>
      <xs:simpleType name="Base"><xs:restriction base="xs:token"><xs:maxLength value="4"/></xs:restriction></xs:simpleType>
    </xs:schema>`,
  });
  assert.deepEqual(graph(3, '   a   b  '), []);
  assert.deepEqual(graph(2, 'ABC').map(d => d.code), ['xsd-value']);
  assert.deepEqual(graph(5, '').map(d => [d.code, d.location]), [['xsd-facet', 'common.xsd']]);
});

test('checks only reachable schema components; documentation and extension data are opaque', () => {
  const sample = '<xs:annotation><xs:appinfo><xs:complexType name="Ignored"><xs:all maxOccurs="9"/>' +
    '</xs:complexType></xs:appinfo></xs:annotation><xs:element xmlns:v="urn:vendor" v:tag="ok" name="Begin"/>';
  assert.deepEqual(validateImports(root, { 'a.xsd': xsd(sample), unused: xsd('<xs:garbage/>') }), []);
});

test('types may be recursive while substitution groups and model groups must be acyclic', () => {
  const cycle = body => run(body).map(d => d.code);
  const scope = 'xmlns:t="urn:test"';
  assert.deepEqual(run(`<xs:complexType name="Tree" ${scope}><xs:sequence>
    <xs:element name="child" type="t:Tree" minOccurs="0" maxOccurs="unbounded"/>
  </xs:sequence></xs:complexType>`), []);
  for (const body of [
    `<xs:group name="G" ${scope}><xs:choice><xs:group ref="t:G"/></xs:choice></xs:group>`,
    `<xs:attributeGroup name="Attrs" ${scope}><xs:attributeGroup ref="t:Attrs"/></xs:attributeGroup>`,
    `<xs:element name="A" ${scope} substitutionGroup="t:B"/><xs:element name="B" ${scope} substitutionGroup="t:A"/>`,
  ]) assert.deepEqual(cycle(body), ['xsd-cycle']);
});

test('inline WSDL types receive the same structural validation as standalone imports', () => {
  const wsdl = 'http://www.w3.org/TR/wsdl20/';
  const inline = `<description xmlns="http://www.w3.org/ns/wsdl" targetNamespace="urn:test">
    <types>${xsd('<xs:element name="Bad" type="xs:unsignedShort" fixed="-1"/>')}</types>
  </description>`;
  const findings = validateImports(root.replace(XSD, wsdl), { 'a.xsd': inline });
  assert.deepEqual(findings.map(d => d.code), ['xsd-value']);
});

test('valid local references, default values and anonymous alternatives remain supported', () => {
  const good = '<xs:complexType name="Fields"><xs:sequence>' +
    '<xs:element name="opt" minOccurs="0" maxOccurs="unbounded"><xs:simpleType>' +
    '<xs:union memberTypes="xs:string"><xs:simpleType><xs:list itemType="xs:integer"/></xs:simpleType></xs:union>' +
    '</xs:simpleType></xs:element></xs:sequence><xs:attribute name="flag" type="xs:boolean" default="1"/></xs:complexType>';
  assert.deepEqual(run(good), []);
  assert.equal(run(good.replace('default="1"', 'default="no"'))[0].code, 'xsd-value');
  assert.equal(run(good.replace('default="1"', 'default="1" fixed="0"'))[0].code, 'xsd-content');
  assert.equal(run(good.replace('itemType="xs:integer"', 'itemType="xs:IDREFS"'))[0].code, 'xsd-type');
});

test('detects duplicate direct particles and attributes without rejecting repeated sequence positions', () => {
  const element = '<xs:element name="x" type="xs:string"/>';
  const declaration = (model, attrs = '') => `<xs:complexType name="T">
    <xs:${model}>${element.repeat(2)}</xs:${model}>${attrs}</xs:complexType>`;
  assert.deepEqual(run(declaration('sequence')), []);
  assert.equal(run(declaration('choice'))[0].code, 'xsd-content');
  assert.equal(run(declaration('sequence', '<xs:attribute name="key"/>'.repeat(2)))[0].code, 'xsd-content');
});

test('the five linked OMG BPMN 2.0 schemas pass the offline schema checks', () => {
  const files = Object.fromEntries(['BPMN20', 'Semantic', 'BPMNDI', 'DI', 'DC'].map(name => {
    const file = name + '.xsd';
    const source = new URL('../node_modules/bpmn-moddle/resources/bpmn/xsd/' + file, import.meta.url);
    return [file, readFileSync(source, 'utf8')];
  }));
  const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
  assert.deepEqual(validateImports(root.replace('urn:test', model).replace('a.xsd', 'BPMN20.xsd'), files), []);
});

test('content model includes all group uses, attributes, and value declarations', () => {
  const group = '<xs:group name="Fields"><xs:all><xs:element name="x" type="xs:string"/></xs:all></xs:group>';
  const usage = '<xs:complexType name="FieldsType" xmlns:t="urn:test"><xs:group ref="t:Fields"/></xs:complexType>';
  assert.deepEqual(run(group + usage), []);
  assert.equal(run(group + usage.replace('ref=', 'maxOccurs="2" ref='))[0]?.code, 'xsd-occurs');
  assert.equal(run(group + usage.replace('<xs:group ref="t:Fields"/>',
    '<xs:choice><xs:group ref="t:Fields"/></xs:choice>'))[0]?.code, 'xsd-content');
  assert.equal(run('<xs:element name="value" nillabl="yes"/>')[0]?.code, 'xsd-content');
  assert.equal(run('<xs:complexType name="T"><xs:attribute name="lang" use="required" default="en"/></xs:complexType>')[0]?.code, 'xsd-content');
});

test('imported facets narrow by expanded name and numeric enumeration compares values', () => {
  function check(inline) {
    return validateImports(root, {
      'a.xsd': xsd(`<xs:import namespace="urn:base" schemaLocation="base.xsd"/>
        <xs:simpleType name="Choice" xmlns:r="urn:base"><xs:restriction base="r:Prices">
          ${inline}</xs:restriction></xs:simpleType>`),
      'base.xsd': xsd('<xs:simpleType name="Prices"><xs:restriction base="xs:decimal">' +
        '<xs:enumeration value="2.00"/><xs:enumeration value="4.25"/>' +
        '<xs:totalDigits value="3" fixed="true"/></xs:restriction></xs:simpleType>').replace('urn:test', 'urn:base'),
    });
  }
  assert.deepEqual(check('<xs:enumeration value="+02.0"/>'), []);
  assert.equal(check('<xs:enumeration value="3"/>')[0]?.code, 'xsd-facet');
  assert.equal(check('<xs:totalDigits value="2"/>')[0]?.code, 'xsd-facet');
});

test('simple calendar bounds, non-particle text and equal exclusive limits', () => {
  assert.deepEqual(run(restriction('date', '<xs:minInclusive value="2000-02-29Z"/>')), []);
  assert.equal(run(restriction('date', '<xs:minInclusive value="1900-02-29"/>'))[0]?.code, 'xsd-facet');
  assert.deepEqual(run(restriction('decimal', '<xs:minExclusive value="1"/><xs:maxExclusive value="1"/>')), []);
  assert.equal(run('<xs:complexType name="Bad">unexpected</xs:complexType>')[0]?.code, 'xsd-content');
});
