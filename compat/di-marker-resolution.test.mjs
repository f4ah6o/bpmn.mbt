import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';


const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
function fixture(body, shapes) {
  return `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    targetNamespace="urn:di-markers" xmlns:tns="urn:di-markers">
    ${body}
    <d:BPMNDiagram id="D"><d:BPMNPlane id="Plane" bpmnElement="P">
      ${shapes.map(([id, target, x, y, width, height, attrs = '']) => `
        <d:BPMNShape id="${id}" bpmnElement="${target}" ${attrs}>
          <dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/>
        </d:BPMNShape>`).join('')}
    </d:BPMNPlane></d:BPMNDiagram>
  </definitions>`;
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('use explicit band owner even for inset bounds and overlapping DI views · ' + backend, () => {
    const doc = api.parse(fixture(`
      <choreography id="P">
        <participant id="A"/><participant id="B"/>
        <choreographyTask id="Work" initiatingParticipantRef="A" loopType="Standard">
          <participantRef>A</participantRef><participantRef>B</participantRef>
        </choreographyTask>
      </choreography>`, [
        ['First', 'Work', 0, 0, 100, 100],
        ['Second', 'Work', 0, 0, 100, 100],
        ['Inset', 'A', 1, 70, 98, 29, 'participantBandKind="bottom_initiating" choreographyActivityShape="First"'],
        ['Full', 'B', 0, 80, 100, 20, 'participantBandKind="bottom_non_initiating" choreographyActivityShape="Second"']
      ]));
    const bands = api.draw(doc).shapes.filter(s => s.kind === 'participant-band');
    assert.deepEqual(bands.map(s => [s.di_id, s.band_owner, s.band_kind, s.band_message]), [
      ['Inset', 'First', 'bottom_initiating', ''],
      ['Full', 'Second', 'bottom_non_initiating', '']
    ]);
    const svg = api.renderSvg(doc);
    assert.deepEqual([...svg.matchAll(/data-marker="loop" transform="translate\(50 (\d+)\)"/g)].map(m => m[1]), ['60', '70']);
  });

  test('only a called collaboration shows a conversation expansion marker · ' + backend, () => {
    const doc = api.parse(fixture(`
      <globalConversation id="Global"/><collaboration id="Collab"/>
      <collaboration id="P">
        <callConversation id="Atomic" calledCollaborationRef="tns:Global"/>
        <callConversation id="Composite" calledCollaborationRef="tns:Collab"/>
      </collaboration>`, [
        ['First', 'Atomic', 0, 0, 60, 50],
        ['Second', 'Composite', 100, 0, 60, 50]
      ]));
    assert.deepEqual(api.draw(doc).shapes.map(s => s.markers), [[], ['collapsed']]);
    assert.match(api.renderSvg(doc), /data-marker="collapsed" transform="translate\(130 40\)"/);
  });

  test('fit event gateway rings to narrow and rectangular DI diamonds · ' + backend, () => {
    const doc = api.parse(fixture('<process id="P"><eventBasedGateway id="Choice"/></process>', [
      ['Small', 'Choice', 0, 0, 24, 36],
      ['Large', 'Choice', 80, 0, 60, 60]
    ]));
    const svg = api.renderSvg(doc);
    assert.match(svg, /scale\(0.5\).*?<circle r="14"/);
    assert.equal([...svg.matchAll(/transform="scale\(/g)].length, 1);
  });
}
