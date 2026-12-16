import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { layoutMetrics } from './layout-metrics.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const directions = ['LR', 'RL', 'TB', 'BT'];
const right = b => b.x + b.width;
const bottom = b => b.y + b.height;
const contains = (a, b) => a.x <= b.x && a.y <= b.y && right(a) >= right(b) && bottom(a) >= bottom(b);
const definitions = inner => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:layout-complex">${inner}</definitions>`;

const tasks = Array.from({ length: 201 }, (_, i) => `T${i + 1}`);
const chainXml = definitions(`<process id="ChainProcess">
  ${tasks.map(id => `<task id="${id}"/>`).join('')}
  ${tasks.slice(1).map((id, i) => `<sequenceFlow id="F${i + 1}" sourceRef="${tasks[i]}" targetRef="${id}"/>`).join('')}
  <sequenceFlow id="Skip" sourceRef="T1" targetRef="T201"/>
</process>`);

const nestedXml = definitions(`<process id="NestedProcess">
  <laneSet id="ProcessLanes">
    <lane id="ProcessLane">
      <flowNodeRef>Start</flowNodeRef><flowNodeRef>OuterSub</flowNodeRef><flowNodeRef>End</flowNodeRef>
      <childLaneSet id="ProcessChildLanes">
        <lane id="BeforeLane"><flowNodeRef>Start</flowNodeRef><flowNodeRef>OuterSub</flowNodeRef></lane>
        <lane id="AfterLane"><flowNodeRef>End</flowNodeRef></lane>
      </childLaneSet>
    </lane>
  </laneSet>
  <startEvent id="Start"/>
  <subProcess id="OuterSub">
    <laneSet id="OuterSubLanes">
      <lane id="InputLane"><flowNodeRef>InnerStart</flowNodeRef><flowNodeRef>Prep</flowNodeRef><flowNodeRef>InnerSub</flowNodeRef></lane>
      <lane id="OutputLane"><flowNodeRef>Review</flowNodeRef><flowNodeRef>InnerEnd</flowNodeRef></lane>
    </laneSet>
    <startEvent id="InnerStart"/>
    <task id="Prep"/>
    <subProcess id="InnerSub">
      <startEvent id="NestedStart"/>
      <task id="NestedWork"/>
      <endEvent id="NestedEnd"/>
      <sequenceFlow id="NestedFlowA" sourceRef="NestedStart" targetRef="NestedWork"/>
      <sequenceFlow id="NestedFlowB" sourceRef="NestedWork" targetRef="NestedEnd"/>
    </subProcess>
    <task id="Review"/>
    <endEvent id="InnerEnd"/>
    <sequenceFlow id="InnerFlowA" sourceRef="InnerStart" targetRef="Prep"/>
    <sequenceFlow id="InnerFlowB" sourceRef="Prep" targetRef="InnerSub"/>
    <sequenceFlow id="InnerFlowC" sourceRef="InnerSub" targetRef="Review"/>
    <sequenceFlow id="InnerFlowD" sourceRef="Review" targetRef="InnerEnd"/>
  </subProcess>
  <endEvent id="End"/>
  <sequenceFlow id="StartFlow" sourceRef="Start" targetRef="OuterSub"/>
  <sequenceFlow id="EndFlow" sourceRef="OuterSub" targetRef="End"/>
</process>`);

const entersInterior = (a, b, box) => {
  let lo = 0, hi = 1;
  for (const [p, d, min, max] of [
    [a.x, b.x - a.x, box.x, right(box)],
    [a.y, b.y - a.y, box.y, bottom(box)],
  ]) {
    if (d === 0) {
      if (p <= min || p >= max) return false;
      continue;
    }
    let u = (min - p) / d, v = (max - p) / d;
    if (u > v) [u, v] = [v, u];
    lo = Math.max(lo, u);
    hi = Math.min(hi, v);
    if (lo >= hi) return false;
  }
  return lo < hi;
};

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('201-task chain skip flow avoids unrelated task interiors · ' + backend, async () => {
    const doc = api.layout({ xml: chainXml });
    const drawing = api.draw(doc);
    assert.deepEqual((await validateSchema(doc)).errors, []);
    assert.equal(doc.xml, bpmn.layout({ xml: chainXml }).xml);
    assert.deepEqual(doc.diagnostics, []);
    const skip = drawing.edges.find(e => e.id === 'Skip');
    assert.ok(skip);
    assert.equal(drawing.shapes.length, 201);
    assert.equal(drawing.edges.length, 201);
    const offenders = [];
    for (const shape of drawing.shapes) {
      if (!/^T\d+$/.test(shape.id) || shape.id === 'T1' || shape.id === 'T201') continue;
      for (let i = 1; i < skip.points.length; i++) {
        if (entersInterior(skip.points[i - 1], skip.points[i], shape.bounds)) offenders.push(shape.id);
      }
    }
    assert.deepEqual(offenders, []);
    const { overlaps, outside, undocked } = layoutMetrics(doc, drawing);
    assert.deepEqual([overlaps, outside, undocked], [0, 0, 0]);
  });

  test('nested expanded subprocess lane containment in four directions · ' + backend, async () => {
    const hierarchy = [
      ['ProcessLane', 'BeforeLane'], ['ProcessLane', 'AfterLane'],
      ['BeforeLane', 'Start'], ['BeforeLane', 'OuterSub'], ['AfterLane', 'End'],
      ['OuterSub', 'InputLane'], ['OuterSub', 'OutputLane'],
      ['InputLane', 'InnerStart'], ['InputLane', 'Prep'], ['InputLane', 'InnerSub'],
      ['OutputLane', 'Review'], ['OutputLane', 'InnerEnd'],
      ['InnerSub', 'NestedStart'], ['InnerSub', 'NestedWork'], ['InnerSub', 'NestedEnd'],
    ];
    for (const direction of directions) {
      const doc = api.layout({ xml: nestedXml }, { direction });
      const drawing = api.draw(doc);
      assert.deepEqual((await validateSchema(doc)).errors, []);
      assert.equal(doc.xml, bpmn.layout({ xml: nestedXml }, { direction }).xml);
      assert.deepEqual(doc.diagnostics, []);
      const boxes = Object.fromEntries(drawing.shapes.map(s => [s.id, s.bounds]));
      for (const [outer, inner] of hierarchy) {
        assert.ok(boxes[outer] && boxes[inner], `${direction}: ${outer} and ${inner} are drawn`);
        assert.ok(contains(boxes[outer], boxes[inner]), `${direction}: ${outer} contains ${inner}`);
      }
      const { overlaps, outside, undocked } = layoutMetrics(doc, drawing);
      assert.deepEqual([overlaps, outside, undocked], [0, 0, 0]);
    }
  });
}
