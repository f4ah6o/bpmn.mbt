import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const model = (roots, root, entries) => `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:visual"
  xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:c="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:i="http://www.omg.org/spec/DD/20100524/DI">${roots}
  <d:BPMNDiagram id="diagram"><d:BPMNPlane bpmnElement="${root}">${entries}</d:BPMNPlane></d:BPMNDiagram>
  </definitions>`;
const shape = (id, x, y, width, height, attrs = '') =>
  `<d:BPMNShape id="${id}_di" bpmnElement="${id}" ${attrs}>
    <c:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/>
  </d:BPMNShape>`;
const points = route => route.map(([x,y]) => `<i:waypoint x="${x}" y="${y}"/>`).join('');

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('choreography bands have straight inner seams and leave room for the caption · ' + backend, () => {
    const band = kind => `participantBandKind="${kind}" choreographyActivityShape="work_di"`;
    const xml = model(`<choreography id="C">
      <participant id="A" name="Client"/><participant id="B" name="Team"/><participant id="D" name="Partner"/>
      <subChoreography id="work" name="Book" initiatingParticipantRef="A">
        <participantRef>A</participantRef><participantRef>B</participantRef><participantRef>D</participantRef>
      </subChoreography></choreography>`, 'C',
      shape('work', 20, 20, 160, 140) +
      shape('A', 20, 20, 160, 20, band('top_initiating')) +
      shape('B', 20, 40, 160, 24, band('middle_non_initiating') + ' isMessageVisible="true"') +
      shape('D', 20, 140, 160, 20, band('bottom_non_initiating')));
    const doc = api.parse(xml);
    const svg = api.renderSvg(doc);
    assert.equal(api.draw(doc).shapes.filter(s => s.band_owner === 'work_di').length, 3);
    assert.match(svg, /translate\(20 20\).*?Q0 0 8 0H152Q160 0 160 8/);
    assert.match(svg, /translate\(20 160\) scale\(1 -1\)/);
    assert.match(svg, /translate\(180 52\).*?M0 0L24 0/);
    assert.match(svg, /<tspan x="100" y="98">Book<\/tspan>/);
  });

  test('horizontal and vertical pools keep headers inside narrow bounds · ' + backend, () => {
    const xml = model(`<process id="P"/><process id="Q"/><collaboration id="C">
      <participant id="A" processRef="P" name="Left"/><participant id="B" processRef="Q" name="Top"/>
      <participant id="X" name="Closed"/></collaboration>`, 'C',
      shape('A', 10, 10, 40, 160, 'isHorizontal="true"') +
      shape('B', 80, 20, 160, 40, 'isHorizontal="false"') +
      shape('X', 300, 20, 160, 40, 'isHorizontal="false"'));
    const svg = api.renderSvg(api.parse(xml));
    assert.match(svg, /d="M30,10v160"/);
    assert.match(svg, /translate\(23 90\) rotate\(-90\)/);
    assert.match(svg, /d="M80,40h160"/);
    assert.match(svg, /<tspan x="160" y="34">Top<\/tspan>/);
    assert.doesNotMatch(svg, /d="M300,40h160"/);
  });

  test('message labels follow arc length and stay clear of envelopes · ' + backend, () => {
    const render = (route, label = '') => api.renderSvg(api.parse(model(
      `<message id="letter"/><collaboration id="C"><participant id="A"/><participant id="B"/>
       <messageFlow id="m" sourceRef="A" targetRef="B" name="Mail" messageRef="letter"/></collaboration>`,
      'C', shape('A', 20, 20, 40, 30) + shape('B', 240, 20, 40, 30) +
      `<d:BPMNEdge bpmnElement="m">${points(route)}${label}</d:BPMNEdge>`)));
    for (const route of [[[60, 35], [240, 35]], [[60, 35], [61, 35], [70, 35], [240, 35]]]) {
      assert.match(render(route), /<tspan x="150" y="21">Mail<\/tspan>/);
    }
    assert.match(render([[60, 35], [60, 235]]), /<text x="76" y="139" text-anchor="start"/);
    const bounds = '<d:BPMNLabel><c:Bounds x="8" y="55" width="100" height="30"/></d:BPMNLabel>';
    assert.match(render([[60, 35], [240, 35]], bounds), /<tspan x="58" y="68">Mail<\/tspan>/);
  });

  test('graphical data associations attached to a sequence flow keep their own DI route · ' + backend, () => {
    const xml = model(`<process id="P"><task id="A"/><task id="B"/><dataObject id="Data"/>
      <dataObjectReference id="Item" dataObjectRef="Data"/>
      <sequenceFlow id="f" sourceRef="A" targetRef="B"/></process>`, 'P',
      shape('A', 20, 20, 80, 50) + shape('B', 220, 20, 80, 50) + shape('Item', 135, 125, 50, 60) +
      `<d:BPMNEdge bpmnElement="f" id="f_di">${points([[100,45],[220,45]])}</d:BPMNEdge>
       <d:BPMNEdge id="link" sourceElement="Item_di" targetElement="f_di">${points([[160,125],[160,45]])}</d:BPMNEdge>`);
    const doc = api.parse(xml);
    const before = api.stringify(doc);
    const drawing = api.draw(doc);
    assert.deepEqual(drawing.diagnostics, []);
    const link = drawing.edges.find(e => e.id === 'link');
    assert.deepEqual([link.source_id, link.target_id, link.kind], ['Item', 'f', 'association']);
    assert.match(api.renderSvg(doc), /data-element="link"[^>]*><polyline points="160,125 160,45"[^>]*stroke-dasharray="2 5"/);
    assert.equal(api.stringify(doc), before);
    const malformed = api.parse(xml.replace('targetElement="f_di"', 'targetElement="A_di"'));
    assert.ok(api.draw(malformed).diagnostics.some(d => d.code === 'render-unresolved-element'));
  });
}
