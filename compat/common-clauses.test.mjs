import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateSchema } from '../dist/bindings/schema.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
test('common review includes every local foundation and collaboration rule', () => {
  const review = read('clauses-common.md');
  for (const name of ['foundation_rules', 'collaboration_rules']) {
    for (const [, code] of read('../internal/lint/' + name + '.mbt').matchAll(/"([a-z]+(?:-[a-z]+)+)"/g)) {
      assert.ok(review.includes('`' + code + '`'), 'missing diagnostic ' + code);
    }
  }
  for (const [, link] of review.matchAll(/\]\(([^)]+)\)/g)) {
    if (!link.startsWith('https:')) assert.ok(read(link).length, link);
  }
});

const model = body => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:common">${body}</definitions>`;
const relation = '<process id="P"/><process id="Q"/><relationship type="trace"><source>P</source><target>Q</target></relationship>';
const operation = '<operation name="Order"><inMessageRef>Request</inMessageRef><outMessageRef>Reply</outMessageRef></operation>';
const contract = `<message id="Request"/><message id="Reply"/><interface name="Service">${operation}</interface>`;
const collaboration = '<collaboration id="C"><participant id="A"/><participant id="B"/><messageFlow sourceRef="A" targetRef="B"/></collaboration>';
for (const [rule, control, before, after] of [
  ['8.3.4 source', relation, '<source>P</source>', ''],
  ['8.3.4 target', relation, '<target>Q</target>', ''],
  ['8.3.5 root placement', relation, '<process id="P"/>', '<process id="P"><message id="Nested"/></process>'],
  ['8.5.1 operation', contract, operation, ''],
  ['8.5.3 input', contract, '<inMessageRef>Request</inMessageRef>', ''],
  ['8.5.3 output', contract, '</operation>', '<outMessageRef>Reply</outMessageRef></operation>'],
  ['9.8 participant order', collaboration, '</collaboration>', '<participant id="Late"/></collaboration>'],
]) {
  test('BPMN20.xsd §' + rule, async () => {
    const good = await validateSchema({ xml: model(control) });
    assert.ok(good.valid, JSON.stringify(good.errors));
    const bad = await validateSchema({ xml: model(control.replace(before, after)) });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length);
  });
}
