import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '@f12o/bpmn';
import { loadBpmn } from '@f12o/bpmn/wasm';

const wasm = await loadBpmn(readFileSync(new URL(import.meta.resolve('@f12o/bpmn/core.wasm'))));
const associationArrow = 'url(#association-arrow)';
const associations = [
  ['Implicit', '', undefined, undefined],
  ['None', ' associationDirection="None"', undefined, undefined],
  ['One', ' associationDirection="One"', undefined, associationArrow],
  ['Both', ' associationDirection="Both"', associationArrow, associationArrow],
];

const xml = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0"
  targetNamespace="urn:association-markers">
  <bpmn:process id="Process">
    <bpmn:task id="Work">
      <bpmn:ioSpecification>
        <bpmn:dataInput id="Input"/>
        <bpmn:dataOutput id="Output"/>
        <bpmn:inputSet><bpmn:dataInputRefs>Input</bpmn:dataInputRefs></bpmn:inputSet>
        <bpmn:outputSet><bpmn:dataOutputRefs>Output</bpmn:dataOutputRefs></bpmn:outputSet>
      </bpmn:ioSpecification>
      <bpmn:dataInputAssociation id="Read"><bpmn:sourceRef>DataRef</bpmn:sourceRef><bpmn:targetRef>Input</bpmn:targetRef></bpmn:dataInputAssociation>
      <bpmn:dataOutputAssociation id="Write"><bpmn:sourceRef>Output</bpmn:sourceRef><bpmn:targetRef>DataRef</bpmn:targetRef></bpmn:dataOutputAssociation>
    </bpmn:task>
    <bpmn:task id="Next"/>
    <bpmn:sequenceFlow id="Sequence" sourceRef="Work" targetRef="Next"/>
    <bpmn:dataObject id="Data"/>
    <bpmn:dataObjectReference id="DataRef" dataObjectRef="Data"/>
    ${associations.map(([id]) => `<bpmn:textAnnotation id="${id}Note"><bpmn:text>${id}</bpmn:text></bpmn:textAnnotation>`).join('')}
    ${associations.map(([id, direction]) => `<bpmn:association id="${id}" sourceRef="Work" targetRef="${id}Note"${direction}/>`).join('')}
  </bpmn:process>
  <bpmn:collaboration id="Collaboration">
    <bpmn:participant id="Pool" processRef="Process"/>
    <bpmn:participant id="External"/>
    <bpmn:messageFlow id="Message" sourceRef="Next" targetRef="External"/>
  </bpmn:collaboration>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane bpmnElement="Collaboration">
      ${[
        ['Pool', 20, 20, 440, 350], ['External', 20, 390, 440, 80],
        ['Work', 60, 70, 100, 100], ['Next', 300, 70, 100, 100], ['DataRef', 90, 215, 40, 50],
        ...associations.map(([id], i) => [`${id}Note`, 200, 70 + 25 * i, 80, 20]),
      ].map(([id, x, y, width, height]) => `<bpmndi:BPMNShape bpmnElement="${id}">
        <dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/>
      </bpmndi:BPMNShape>`).join('')}
      ${[
        ...associations.map(([id], i) => [id, 160, 80 + 25 * i, 200, 80 + 25 * i]),
        ['Read', 100, 215, 100, 170], ['Write', 120, 170, 120, 215],
        ['Sequence', 110, 70, 110, 55, 350, 55, 350, 70], ['Message', 350, 170, 350, 390],
      ].map(([id, ...points]) => `<bpmndi:BPMNEdge bpmnElement="${id}" color:border-color="#336699">
        ${points.filter((_, i) => i % 2 === 0).map((x, i) => `<di:waypoint x="${x}" y="${points[i * 2 + 1]}"/>`).join('')}
      </bpmndi:BPMNEdge>`).join('')}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

function edgeAttrs(svg, id) {
  const polyline = svg.match(new RegExp(`<g data-element="${id}"[^>]* data-kind="edge"[^>]*><polyline ([^>]*)/>`));
  assert.ok(polyline, `renderSvg includes the ${id} edge`);
  return Object.fromEntries(Array.from(polyline[1].matchAll(/([\w-]+)="([^"]*)"/g), ([, name, value]) => [name, value]));
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  const doc = api.parse(xml);
  const serialized = api.stringify(doc);
  const svg = api.renderSvg(doc, 'Diagram');

  for (const [i, [id, , start, end]] of associations.entries()) {
    test(`Association ${id} preserves its route and uses the expected endpoint markers · ${backend}`, () => {
      const { elements, references } = doc.model;
      const refs = references.filter(ref => elements[ref.owner].id === id);
      assert.deepEqual(refs.map(ref => [ref.property, elements[ref.target]?.id]), [
        ['sourceRef', 'Work'], ['targetRef', `${id}Note`],
      ]);
      const attrs = edgeAttrs(svg, id);
      assert.deepEqual(attrs, {
        points: `160,${80 + 25 * i} 200,${80 + 25 * i}`,
        fill: 'none', stroke: '#336699', 'stroke-width': '1.6', 'stroke-dasharray': '2 5',
        ...(start && { 'marker-start': start }), ...(end && { 'marker-end': end }),
      });
    });
  }

  test(`Association marker is an open, reversing chevron painted with the edge stroke · ${backend}`, () => {
    const marker = svg.match(/<marker id="association-arrow"([^>]*)><path ([^>]*)\/><\/marker>/);
    assert.ok(marker, 'renderSvg defines the Association marker');
    assert.match(marker[1], /\borient="auto-start-reverse"/);
    assert.match(marker[2], /\bfill="none"/);
    assert.match(marker[2], /\bstroke="context-stroke"/);
    const chevron = marker[2].match(/\bd="M(\d+) (\d+)L(\d+) (\d+)L\1 (\d+)"/);
    assert.ok(chevron, 'the marker path has two open legs');
    const [, tailX, topY, tipX, tipY, bottomY] = chevron.map(Number);
    assert.ok(tailX < tipX && topY < tipY && tipY < bottomY);
    assert.match(marker[1], new RegExp(`\\brefX="${tipX}"`));
    assert.match(marker[1], new RegExp(`\\brefY="${tipY}"`));
  });

  test(`Data input and output Associations use the target chevron · ${backend}`, () => {
    for (const id of ['Read', 'Write']) {
      const attrs = edgeAttrs(svg, id);
      assert.equal(attrs['marker-start'], undefined);
      assert.equal(attrs['marker-end'], associationArrow, id);
    }
  });

  test(`Message Flow and Sequence Flow keep their markers and rendering preserves XML · ${backend}`, () => {
    assert.equal(edgeAttrs(svg, 'Message')['marker-start'], 'url(#source-circle)');
    assert.equal(edgeAttrs(svg, 'Message')['marker-end'], 'url(#open-arrow)');
    assert.match(svg, /<marker id="open-arrow"[^>]*><path d="[^"]+Z" fill="white"/);
    assert.match(svg, /<marker id="source-circle"[^>]*><circle[^>]*fill="white"/);
    assert.equal(edgeAttrs(svg, 'Sequence')['marker-start'], undefined);
    assert.equal(edgeAttrs(svg, 'Sequence')['marker-end'], 'url(#sequence-arrow)');
    assert.equal(api.stringify(doc), serialized);
  });
}
