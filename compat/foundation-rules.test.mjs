import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateSchema } from "../dist/bindings/schema.mjs";
import { bpmn } from "../dist/bindings/js.mjs";
import { loadBpmn } from "../dist/bindings/wasm.mjs";

const wasm = await loadBpmn(readFileSync(new URL("../dist/bindings/core.wasm", import.meta.url)));

const xml = (proc, defs = "") =>
  `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:tests">${defs}<process id="p">${proc}</process></definitions>`;

const note = format => xml(`<textAnnotation id="Annotation" textFormat="${format}"><text>x</text></textAnnotation>`);
const documents = language => xml("").replace("targetNamespace=", `${language} targetNamespace=`);
const association = target => xml(`<task id="Work"/><textAnnotation id="Text"/><association id="A" sourceRef="Work" targetRef="${target}"/>`)
  .replace('</definitions>', '<di:BPMNDiagram id="Root" xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI"><di:BPMNPlane bpmnElement="p"/></di:BPMNDiagram></definitions>');
const byCategory = target => xml(`<task id="Task"><extensionElements><z:extra xmlns:z="urn:extra"><categoryValue id="Hidden"/></z:extra></extensionElements></task>
  <group id="G" categoryValueRef="${target}"/>`, '<category id="C"><categoryValue id="Visible"/></category>');
const item = ref => xml("", `<itemDefinition id="Type"/><message id="Msg"/><signal id="S" structureRef="${ref}"/>`);
const formal = language => xml(`<task id="Work"><standardLoopCharacteristics>
  <loopCondition xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="m:tFormalExpression" language="${language}">test</loopCondition>
</standardLoopCharacteristics></task>`);
const copy = (type, mapping = "") => xml(`<dataObject id="Object" itemSubjectRef="TypeA"/>
  <dataObjectReference id="Data" dataObjectRef="Object"/>
  <task id="Work"><ioSpecification><dataInput id="Port" itemSubjectRef="${type}"/>
    <inputSet><dataInputRefs>Port</dataInputRefs></inputSet><outputSet/></ioSpecification>
    <dataInputAssociation id="Read"><sourceRef>Data</sourceRef><targetRef>Port</targetRef>${mapping}</dataInputAssociation>
  </task>`, '<itemDefinition id="TypeA"/><itemDefinition id="TypeB"/>');

const write = (type, source) => xml(`<dataStoreReference id="Destination" dataStoreRef="Store"/>
  <task id="Work"><ioSpecification><dataOutput id="Result" itemSubjectRef="${type}"/>
    <inputSet/><outputSet><dataOutputRefs>Result</dataOutputRefs></outputSet></ioSpecification>
    <dataOutputAssociation id="Write">${source}</dataOutputAssociation></task>`,
  '<itemDefinition id="TypeA"/><itemDefinition id="TypeB"/><dataStore id="Store" itemSubjectRef="TypeA"/>');
const direct = '<sourceRef>Result</sourceRef><targetRef>Destination</targetRef>';
const noSource = '<targetRef>Destination</targetRef>';
const imported = type => xml("", `<import namespace="urn:catalog" location="types.xsd" importType="${type}"/>`);
const immediate = (value, executable = "true") => xml(`<subProcess id="Sub">
  <task id="S"/><task id="T"/><sequenceFlow id="Edge" sourceRef="S" targetRef="T" ${value}/></subProcess>`)
  .replace('<process id="p"', `<process id="p" isExecutable="${executable}"`);
const itemType = (type, collection) => `<itemDefinition id="Type" xmlns:s="http://www.w3.org/2001/XMLSchema"
  xmlns:ext="urn:external" structureRef="${type}" isCollection="${collection}"/>`;
const condition = (type, collection = false) => xml(`<task id="S"/><task id="T"/><task id="U"/>
  <sequenceFlow id="Edge" sourceRef="S" targetRef="T">
    <conditionExpression xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="m:tFormalExpression"
      evaluatesToTypeRef="Type">true()</conditionExpression>
  </sequenceFlow><sequenceFlow id="Else" sourceRef="S" targetRef="U"/>`, itemType(type, collection));

const cases = [
  ["import-type-uri", imported("types/schema"), imported("http://www.w3.org/2001/XMLSchema")],
  ["import-type-uri", imported("urn:domain#part"), imported("urn:domain")],
  ["item-collection-type", xml("", itemType("s:IDREF", true)), xml("", itemType("s:IDREFS", true))],
  ["item-collection-type", xml("", itemType("s:string", true)), xml("", itemType("ext:string", true))],
  ["sequence-immediate", immediate('isImmediate="false"'), immediate('isImmediate="false"', "false")],
  ["sequence-immediate", immediate('isImmediate="0"'), immediate('isImmediate="1"')],
  ["sequence-immediate", immediate('isImmediate="false"'), immediate("")],
  ["sequence-condition-type", condition("s:int"), condition("s:boolean")],
  ["sequence-condition-type", condition("s:IDREFS", true), condition("ext:predicate")],
  ["data-transformation", write("TypeB", direct), write("TypeA", direct)],
  ["data-source", write("TypeA", noSource), write("TypeA", noSource + '<transformation>constant()</transformation>')],
  ["data-source", write("TypeA", noSource), write("TypeA", noSource + '<assignment><from>1</from><to>field</to></assignment>')],
  ["item-definition-target", item("Msg"), item("ext:Remote").replace("<signal ", '<signal xmlns:ext="urn:external" ')],

  ["text-format", note("invalid"), note("text/plain; charset=UTF-8")],
  ["language-uri", documents('expressionLanguage="not-a-uri"'), documents('expressionLanguage="urn:language:xpath"')],
  ["language-uri", documents('typeLanguage="relative-language"'), documents('typeLanguage="https://types/%20"')],
  ["language-uri", formal("local/expression"), formal("urn:example:expression")],
  ["association-endpoint", association("Root"), association("Text")],
  ["category-owner", byCategory("Hidden"), byCategory("Visible")],
  ["item-definition-target", item("Msg"), item("Type")],
  ["extension-definition", xml("", '<extension mustUnderstand="1"/>'), xml("", '<extension/>')],
  ["extension-understanding", xml("", '<extension xmlns:e="urn:add" definition="e:Extra" mustUnderstand="true"/>'),
    xml("", '<extension xmlns:e="urn:add" definition="e:Extra" mustUnderstand="false"/>')],
  ["data-transformation", copy("TypeB"), copy("TypeA")],
  ["data-transformation", copy("TypeB"), copy("TypeB", "<transformation>convert()</transformation>")],
  ["text-format",
    xml(`<task id="a"><documentation textFormat="bogus">x</documentation></task>`),
    xml(`<task id="a"><documentation textFormat="text/plain">x</documentation></task>`)],
  ["conditional-activity-flow",
    xml(`<task id="a"/><task id="b"/><sequenceFlow id="f" sourceRef="a" targetRef="b"><conditionExpression>true</conditionExpression></sequenceFlow>`),
    xml(`<task id="a"/><task id="b"/><task id="c"/><sequenceFlow id="f" sourceRef="a" targetRef="b"><conditionExpression>true</conditionExpression></sequenceFlow><sequenceFlow id="g" sourceRef="a" targetRef="c"/>`)],
  ["data-source",
    xml(`<dataObject id="ds"/><task id="a"><ioSpecification><dataInput id="di"/><inputSet><dataInputRefs>di</dataInputRefs></inputSet><outputSet/></ioSpecification><dataInputAssociation id="d"><targetRef>di</targetRef></dataInputAssociation></task>`),
    xml(`<dataObject id="ds"/><task id="a"><ioSpecification><dataInput id="di"/><inputSet><dataInputRefs>di</dataInputRefs></inputSet><outputSet/></ioSpecification><dataInputAssociation id="d"><sourceRef>ds</sourceRef><targetRef>di</targetRef></dataInputAssociation></task>`)],
  ["resource-required-parameter",
    xml(`<task id="a"><performer id="pr"><resourceRef>r</resourceRef></performer></task>`,
      `<resource id="r" name="Reviewer"><resourceParameter id="rp" isRequired="true"/></resource>`),
    xml(`<task id="a"><performer id="pr"><resourceRef>r</resourceRef><resourceParameterBinding parameterRef="rp"><expression>true</expression></resourceParameterBinding></performer></task>`,
      `<resource id="r" name="Reviewer"><resourceParameter id="rp" isRequired="true"/></resource>`)],
];

const clauses = {
  "import-type-uri": "8.2.2",
  "item-collection-type": "8.4.10",
  "sequence-immediate": "8.4.13",
  "sequence-condition-type": "8.4.13",
  "language-uri": "8.2.1, 8.4.6",
  "text-format": "8.3.2, 8.4.1",
  "extension-definition": "8.3.3",
  "extension-understanding": "8.3.3",
  "association-endpoint": "8.4.1",
  "category-owner": "8.4.1",
  "item-definition-target": "8.4.10, Table 8.43",
  "conditional-activity-flow": "8.4.13",
  "resource-required-parameter": "8.4.12, 10.3.1",
  "data-source": "10.4.2",
  "data-transformation": "10.4.1",
};

test("every foundation diagnostic has a specification reference and paired evidence", () => {
  const source = readFileSync(new URL("../internal/lint/foundation_rules.mbt", import.meta.url), "utf8");
  const codes = new Set(Array.from(source.matchAll(/"([a-z]+(?:-[a-z]+)+)"/g), m => m[1]));
  assert.deepEqual(new Set(Object.keys(clauses)), codes);
  assert.deepEqual(new Set(cases.map(([code]) => code)), codes);
});

const warnings = new Set(["resource-required-parameter", "data-transformation", "extension-understanding"]);
test("foundation controls and violations pass XSD validation", async () => {
  for (const [code, bad, good] of cases) {
    for (const model of [bad, good]) {
      const checked = await validateSchema({ xml: model });
      assert(checked.valid, code + JSON.stringify(checked.errors));
    }
  }
});

for (const [name, api] of [["js", bpmn], ["wasm", wasm]]) {
  for (const [index, [code, bad, good]] of cases.entries()) {
    test(`§${clauses[code]} · ${code} #${index + 1} · ${name}`, () => {
      const findings = api.validateSemantics({ xml: bad });
      assert.deepEqual(findings.map(d => [d.code, d.severity]),
        [[code, warnings.has(code) ? "warning" : "error"]]);
      assert.deepEqual(api.validateSemantics({ xml: good }), []);
    });
  }
}
