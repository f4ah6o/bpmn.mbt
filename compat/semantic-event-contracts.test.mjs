import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const model = (inside, extra = '', flags = 'isExecutable="true"') =>
  `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:m="urn:contracts"
    xmlns:vendor="urn:observer" targetNamespace="urn:contracts">${extra}<process id="P" ${flags}>${inside}</process></definitions>`;
const starts = trigger => `<startEvent id="s">${trigger}</startEvent><endEvent id="e"/>
  <sequenceFlow id="f" sourceRef="s" targetRef="e"/>`;
const timer = (name, text, attrs = '') => model(starts('<eventDefinitionRef>m:wait</eventDefinitionRef>'),
  `<timerEventDefinition id="wait"><${name} ${attrs}>${text}</${name}></timerEventDefinition>`);

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  const codes = xml => api.validateSemantics({ xml }).map(d => d.code);
  test('§10.5.5 timer literals, global definitions and unevaluated expressions · ' + backend, () => {
    for (const [kind, valid, invalid] of [
      ['timeDuration', 'P2W', 'P2W3D'],
      ['timeDuration', 'PT1.5H', 'PT1.5H20M'],
      ['timeDuration', 'P1Y2M3DT4H5M6,7S', 'P1Y3D2M'],
      ['timeDuration', 'PT0S', 'P1DT'],
      ['timeDate', '2024-02-29T00:00:00Z', '2100-02-29T00:00:00Z'],
      ['timeDate', '2000-02-29T23:59:00+09:00', '2024-04-31T14:00:00+09:00'],
      ['timeDate', '2024-12-31T24:00:00Z', '2024-12-31T24:01:00Z'],
      ['timeCycle', 'R3/2024-02-29T12:00:00Z/P1D', 'R3/2023-02-29T12:00:00Z/P1D'],
      ['timeCycle', 'R/PT30M', 'R3//PT30M'],
    ]) {
      assert.deepEqual(codes(timer(kind, valid)), [], valid);
      assert.deepEqual(codes(timer(kind, invalid)), ['timer-literal'], invalid);
    }
    assert.deepEqual(codes(timer('timeDuration', '${delay}')), []);
    assert.deepEqual(codes(timer('timeDuration', 'PT1Y', 'language="urn:custom"')), []);
    assert.deepEqual(codes(timer('timeCycle', '')), ['timer-expression']);
    assert.deepEqual(codes(timer('timeCycle', '').replace('isExecutable="true"', 'processType="Public"')), []);
  });

  test('§10.8 independent and nested lane sets may repeat node membership · ' + backend, () => {
    const node = '<flowNodeRef>A</flowNodeRef>';
    const independent = model(`<laneSet><lane>${node}<childLaneSet><lane>${node}</lane></childLaneSet></lane></laneSet>
      <laneSet><lane>${node}</lane></laneSet><task id="A"/>`);
    assert.deepEqual(codes(independent), []);
    assert.deepEqual(codes(independent.replace(node, node + node)), ['lane-duplicate']);
  });

  test('§§10.9–10.12 open and closed processes preserve audit and monitoring policies · ' + backend, () => {
    const audit = '<auditing id="log"><extensionElements><vendor:log when="end"/></extensionElements></auditing>';
    const monitor = '<monitoring id="watch"><extensionElements><vendor:trace sample="daily"/></extensionElements></monitoring>';
    for (const closed of [true, false]) {
      const xml = model(audit + monitor + '<task id="A">' + audit.replace('id="log"', 'id="taskLog"') + '</task>',
        '', `isClosed="${closed}"`);
      assert.deepEqual(codes(xml), []);
      const saved = api.stringify(api.parse(xml));
      assert.match(saved, /vendor:log[^>]*when="end"/);
      assert.match(saved, /vendor:trace[^>]*sample="daily"/);
      assert.equal(api.stringify(api.parse(saved)), saved);
    }
  });
}
