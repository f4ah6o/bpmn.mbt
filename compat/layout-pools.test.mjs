import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { layoutMetrics } from './layout-metrics.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const fixture = name => readFileSync(new URL('./fixtures/' + name + '.bpmn', import.meta.url), 'utf8');
const xml = fixture('nested-pool-directions');
const directions = ['LR', 'RL', 'TB', 'BT'];
const right = b => b.x + b.width;
const bottom = b => b.y + b.height;
const contains = (a, b) => a.x <= b.x && a.y <= b.y && right(a) >= right(b) && bottom(a) >= bottom(b);

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('nested lane containment, pool alignment and boundary spacing · ' + backend, async () => {
    for (const direction of directions) {
      const doc = api.layout({ xml }, { direction });
      const drawing = api.draw(doc);
      assert.deepEqual((await validateSchema(doc)).errors, []);
      assert.equal(doc.xml, bpmn.layout({ xml }, { direction }).xml);
      assert.deepEqual(doc.diagnostics, []);
      const boxes = Object.fromEntries(drawing.shapes.map(s => [s.id, s.bounds]));
      const { PoolOne, PoolTwo, Parent, A, B, C, D, Task1, Task2, Timer1, Timer2 } = boxes;
      const vertical = direction === 'TB' || direction === 'BT';
      const end = vertical ? bottom : right;
      assert.equal(end(PoolTwo), end(D));
      assert.equal(end(PoolOne), end(A));
      assert.ok(contains(PoolOne, Parent) && contains(PoolOne, C));
      assert.ok(contains(Parent, A) && contains(Parent, B));
      assert.ok(contains(A, Task1) && contains(B, Task2));
      assert.ok(contains(A, Timer1) && contains(A, Timer2));
      assert.ok(vertical ? bottom(Timer1) < Timer2.y : right(Timer1) < Timer2.x);
      const edge = drawing.edges.find(e => e.id === 'MessageFlow_Task2_Receive');
      assert.deepEqual([edge.source_id, edge.target_id], ['Task2', 'Receive']);
      const { overlaps, outside, undocked } = layoutMetrics(doc, drawing);
      assert.deepEqual([overlaps, outside, undocked], [0, 0, 0]);
    }
  });

  test('regeneration preserves multiple views of one process and authored DI · ' + backend, async () => {
    const base = api.layout({ xml });
    const first = base.xml.match(/<bpmndi:BPMNDiagram[^]*?<\/bpmndi:BPMNDiagram>/)[0];
    const second = first.replaceAll(' id="', ' id="Copy_')
      .replace('<bpmndi:BPMNEdge ', '<bpmndi:BPMNEdge xmlns:ext="urn:style" ext:flag="saved" ');
    const source = base.xml.replace(first, first + second);
    const options = { direction: 'TB', regenerate: true, rootId: 'Collaboration' };
    const doc = api.layout({ xml: source }, options);
    assert.deepEqual(doc.diagramIds, ['Collaboration_diagram', 'Copy_Collaboration_diagram']);
    assert.match(doc.xml, /id="Copy_Task1_di"/);
    assert.match(doc.xml, /flag="saved"/);
    assert.equal(api.layout(doc, options).xml, doc.xml);
    for (const diagramId of doc.diagramIds) {
      const shapes = api.draw(doc, diagramId).shapes;
      assert.equal(shapes.find(s => s.id === 'PoolOne').horizontal, false);
    }
    assert.deepEqual((await validateSchema(doc)).errors, []);
  });

  test('rank exception paths after the host, route data associations · ' + backend, async () => {
    const process = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
      <process id="Process">
        <startEvent id="Start"/>
        <task id="Work">
          <ioSpecification><dataInput id="In"/><dataOutput id="Out"/><inputSet/><outputSet/></ioSpecification>
          <dataInputAssociation id="Read"><sourceRef>Src</sourceRef><targetRef>In</targetRef></dataInputAssociation>
          <dataOutputAssociation id="Write"><sourceRef>Out</sourceRef><targetRef>Dest</targetRef></dataOutputAssociation>
        </task>
        <boundaryEvent id="Timeout" attachedToRef="Work"><timerEventDefinition><timeDuration>PT1M</timeDuration></timerEventDefinition></boundaryEvent>
        <endEvent id="Failed"/>
        <sequenceFlow id="Begin" sourceRef="Start" targetRef="Work"/>
        <sequenceFlow id="Handle" sourceRef="Timeout" targetRef="Failed"/>
        <dataObject id="Data"/>
        <dataObjectReference id="Src" dataObjectRef="Data"/>
        <dataObjectReference id="Dest" dataObjectRef="Data"/>
      </process></definitions>`;
    for (const direction of directions) {
      const doc = api.layout({ xml: process }, { direction });
      const drawing = api.draw(doc);
      assert.deepEqual(doc.diagnostics, []);
      const { Work, Failed } = Object.fromEntries(drawing.shapes.map(s => [s.id, s.bounds]));
      const axis = direction === 'TB' || direction === 'BT' ? 'y' : 'x';
      assert.equal(Work[axis] < Failed[axis], direction === 'LR' || direction === 'TB');
      const ends = id => {
        const edge = drawing.edges.find(e => e.id === id);
        return [edge.source_id, edge.target_id];
      };
      assert.deepEqual(ends('Read'), ['Src', 'Work']);
      assert.deepEqual(ends('Write'), ['Work', 'Dest']);
      assert.deepEqual((await validateSchema(doc)).errors, []);
    }
  });
}
