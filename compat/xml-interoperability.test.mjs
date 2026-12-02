import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BpmnModdle } from 'bpmn-moddle';
import { bpmn } from '../dist/bindings/js.mjs';

const body = (content) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL">${content}</definitions>`;

test('XML acceptance keeps strict declaration, name and namespace rules', () => {
  const definitions = body('<process id="P"/>');
  for (const xml of [
    ' \n<?xml version="1.0"?>' + definitions,
    '<?xml version="1.0"encoding="UTF-8"?>' + definitions,
    body('<p:process id="P"/>'),
    body('<process bad$="invalid"/>'),
    definitions.replace('<definitions ', '<definitions xmlns="urn:duplicate" '),
  ]) {
    assert.throws(() => bpmn.parse(xml));
  }
});

test('attribute normalization distinguishes literal lines and character references', async () => {
  const xml = body('<process id="P"><task id="A" name="literal\r\nline&#10;quoted&#13;&#10;line"/></process>');
  const parsed = bpmn.parse(xml);
  const expected = 'literal line\nquoted\r\nline';
  const name = doc => doc.model.elements.find(element => element.id === 'A')
    .attributes.find(attribute => attribute.name === 'name').value;
  assert.equal(name(parsed), expected);
  assert.equal(name(bpmn.parse(bpmn.stringify(parsed))), expected);
  const moddle = new BpmnModdle();
  const upstream = await moddle.fromXML(bpmn.stringify(parsed));
  assert.equal(upstream.elementsById.A.name, expected);
  const rewritten = await moddle.toXML(upstream.rootElement);
  assert.notEqual(name(bpmn.parse(rewritten.xml)), expected);
});

test('default serialization preserves duplicate IDs for diagnosis and repair', () => {
  const parsed = bpmn.parse(body('<process id="P"><task id="A"/><task id="A"/></process>'));
  assert.equal((parsed.xml.match(/id="A"/g) ?? []).length, 2);
  assert(parsed.diagnostics.some(diagnostic => diagnostic.code === 'duplicate-id'));
});
