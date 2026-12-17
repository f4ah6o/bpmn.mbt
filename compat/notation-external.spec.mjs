import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { notationCases } from './notation-cases.mjs';
import { referenceCases } from './reference-cases.mjs';
import { referenceComparison } from './notation-reference.mjs';
import { prepareModeler } from './miwg-browser.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));

// The internal gallery intentionally omits the surrounding diagram. Give
// both importers the same additional DI for required hosts and endpoints,
// outside the sampled areas. bpmn-js imports a data object's reference.
function withContext(xml) {
  const shape = (id, x, y) => `<d:BPMNShape id="${id}_context" bpmnElement="${id}">
    <dc:Bounds xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" x="${x}" y="${y}" width="80" height="60"/>
  </d:BPMNShape>`;
  if (xml.includes('attachedToRef="Host"')) {
    return xml.replace('</d:BPMNPlane>', shape('Host', -120, 0) + '</d:BPMNPlane>');
  }
  if (xml.includes('<d:BPMNEdge')) {
    return xml.replace('<dataObject id="Data"/>', '<dataObject id="SourceData"/><dataObjectReference id="Data" dataObjectRef="SourceData"/>')
      .replace('<d:BPMNEdge', ['A','B','Left','Right','Data'].map((id,i) => shape(id, -120, i*90)).join('') + '<d:BPMNEdge');
  }
  return xml;
}

// Serialize the actual graphics, without diagram-js hit targets, handles,
// view zoom, and system fonts. Preserve markers, stroke widths and fills.
async function compare({ xml, local, regions }) {
  const parser = new DOMParser();
  const localRoot = parser.parseFromString(local, 'image/svg+xml').documentElement;
  const modeler = new window.BpmnJS({container:'#canvas'});
  try {
    const { warnings } = await modeler.importXML(xml);
    const registry = modeler.get('elementRegistry');
    const visible = [];
    const graphics = [];
    for (const r of regions) {
      const element = registry.get(r.id);
      if (!element) continue;
      const visual = registry.getGraphics(element).querySelector('.djs-visual');
      if (!visual) throw new Error('Missing visual: ' + r.id);
      const path = element.waypoints;
      const x = path ? 0 : element.x, y = path ? 0 : element.y;
      graphics.push(`<g transform="translate(${x} ${y})">${visual.outerHTML}</g>`);
      const primitive = visual.querySelector(':scope > :is(path,rect,circle,polygon,polyline)');
      const stroke = primitive?.style;
      const ours = localRoot.querySelector('[data-element="' + r.id + '"]');
      if (!ours || !primitive) throw new Error('Missing geometry: ' + r.id);
      const line = ours.querySelector('polyline');
      const event = element.type.endsWith('Event');
      const rings = [...visual.children].filter(n => n.localName === 'circle' && n.r.baseVal.value > 13);
      const localRings = ours.querySelectorAll('ellipse');
      const filled = [...visual.children].some(n => {
        const fill = n.style.fill;
        return fill && !['none', 'white', 'rgb(255, 255, 255)'].includes(fill);
      });
      const localFill = !!ours.querySelector('g[fill="currentColor"]');
      visible.push({
        id: r.id, type: element.type,
        geometry: path ? path.map(p => [p.x,p.y]) : [x,y,element.width,element.height],
        ...(path || event || ['bpmn:SubProcess', 'bpmn:Group'].includes(element.type) ? {
          dashed: [!!ours.querySelector('[stroke-dasharray]'), !!stroke?.strokeDasharray && stroke.strokeDasharray !== '0']
        } : {}),
        ...(path ? {
          start: [line.hasAttribute('marker-start'), !!stroke?.markerStart],
          end: [line.hasAttribute('marker-end'), !!stroke?.markerEnd]
        } : {}),
        ...(event ? {rings: [localRings.length, rings.length], filled: [localFill, filled]} : {}),
        ...(element.type === 'bpmn:Transaction' ? {
          outlines: [ours.querySelectorAll('rect').length,
            [...visual.querySelectorAll('rect')].filter(n => n.width.baseVal.value > 50).length]
        } : {}),
      });
    }
    const view = localRoot.getAttribute('viewBox');
    const external = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + view + '">' + graphics.join('') + '</svg>';
    const [x, y, w, h] = view.split(/[ ,]+/).map(Number);
    async function render(source) {
      const root = parser.parseFromString(source, 'image/svg+xml').documentElement;
      if (root.localName !== 'svg') throw new Error(root.textContent.slice(0,200));
      root.querySelectorAll('text').forEach(node => node.remove());
      root.setAttribute('width', w);
      root.setAttribute('height', h);
      root.setAttribute('viewBox', view);
      const image = new Image();
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(w);
      canvas.height = Math.ceil(h);
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,w,h);
      ctx.drawImage(image,0,0);
      return ctx;
    }
    const [a,b] = await Promise.all([render(local),render(external)]);
    function mask(ctx, region, inset) {
      const pixels = ctx.getImageData(region.x-x+inset,region.y-y+inset,region.width-inset*2,region.height-inset*2);
      const result = [];
      for (let i = 0; i < pixels.data.length; i+=4) {
        if (pixels.data[i] < 190) result.push(i/4);
      }
      return result;
    }
    // Fraction of ink within three pixels of ink in the other direction.
    // Check both directions so neither missing nor extra ink is free.
    function overlap(left, right, width, height) {
      if (!left.length || !right.length) return +(left.length === right.length);
      const hits = new Uint8Array(width*height);
      for (const p of right) {
        const x = p%width, y = Math.floor(p/width);
        for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++) {
          if (i*i+j*j<=9 && x+i>=0 && x+i<width && y+j>=0 && y+j<height) hits[p+j*width+i] = 1;
        }
      }
      return +(left.reduce((n,p) => n+hits[p],0)/left.length).toFixed(3);
    }
    for (const row of visible) {
      const r = regions.find(r => r.id === row.id);
      const score = inset => {
        const left = mask(a,r,inset), right = mask(b,r,inset);
        const size = [r.width-2*inset,r.height-2*inset];
        return [left.length,right.length,overlap(left,right,...size),overlap(right,left,...size)];
      };
      row.full = score(-3);
      row.inner = score(row.type.endsWith('Event') ? 8 : 4);
    }
    return { visible, warnings: warnings.map(w=>w.message), external };
  } finally { modeler.destroy(); }
}

// Of 327 gallery regions, bpmn-js omits 20 choreography activities,
// two direct DataObjects, three conversations, a Message, and one
// ConversationLink. A participant band also loses its special styling.
// Explicit inventory for bpmn-js 18.33.1. If its importer gains support,
// require review rather than silently losing or claiming comparison cases.
function omissions(xml) {
  if (xml.includes('id="Interaction0"')) {
    return Array.from({ length: 20 }, (_,i) => 'Interaction' + i);
  }
  if (xml.includes('<dataObject id="Many"')) return ['Object', 'Many'];
  if (xml.includes('<conversation id="Topic"') && xml.includes('id="Column"')) {
    return ['Topic', 'Sub', 'Call', 'Envelope'];
  }
  if (xml.includes('<conversationLink id="Link"')) return ['Link'];
  return [];
}

function limits(row) {
  // Industry renderers differ in pen width, radius, glyph proportions and
  // icon placement. Keep minimum bidirectional coverage per individual region.
  if (row.type === 'bpmn:CallActivity') {
    return [0.8, null, 'bpmn-js always draws a boxed plus, including atomic global tasks'];
  }
  if (row.type === 'bpmn:ExclusiveGateway' && row.id === 'Empty') {
    return [0.55, 0.45, 'bpmn-js adds X when the DI marker is unspecified'];
  }
  if (row.type === 'bpmn:DataObjectReference' && row.id === 'Data') {
    return [0.8, 0.2, 'oversized collection: fold and collection symbol positions differ'];
  }
  if (row.type === 'bpmn:Participant' && row.id.startsWith('Band')) {
    return [0.8, null, 'bpmn-js draws a plain participant, not a choreography band'];
  }
  if (row.type.endsWith('Event')) return [0.8, 0.6];
  return [0.75, 0.4];
}

function referenceMinimum(score) {
  return score.name.startsWith('symbol') ? 0.94 : 0.9;
}

notationCases((title,run) => {
  test(title, async ({page}, info) => {
    await prepareModeler(page);
    for (const [i, {xml, regions}] of run().entries()) {
      const source = withContext(xml);
      const document = bpmn.parse(source);
      const local = bpmn.renderSvg(document, 'D');
      // Compare the raster once, only after proving both public runtimes
      // emitted the same paths, fills, positions and marker definitions.
      expect(wasm.renderSvg(wasm.parse(source), 'D')).toBe(local);
      const { shapes, edges } = bpmn.draw(document, 'D');
      const result = await page.evaluate(compare, {xml:source, local, regions});
      const { visible, warnings, external } = result;
      const ids = new Set(visible.map(r => r.id));
      const missing = regions.map(r => r.id).filter(id => !ids.has(id));
      for (const row of visible) {
        const [full, inner, difference] = limits(row);
        Object.assign(row, { limits: {full, inner}, difference });
      }
      const cases = referenceCases.filter(entry => missing.includes(entry.id));
      expect(cases.map(entry => entry.id)).toEqual(missing);
      let scores = [], features = [];
      if (cases.length) {
        const comparison = await page.evaluate(referenceComparison, { xml: source, cases, observed: local });
        scores = comparison.scores;
        features = comparison.features;
        await info.attach('hand-rendered-' + i + '.svg', {
          body: Buffer.from(comparison.reference), contentType: 'image/svg+xml'
        });
      }
      const report = {
        requested: regions.length, compared: visible.length,
        interiors: visible.filter(row => row.limits.inner !== null).length,
        missing, warnings, visible,
        handRendered: {
          regions: cases.length, scores, features,
          metric: 'Ink proximity at 2x scale, 1 diagram unit for individual symbols and 2 elsewhere'
        },
        metric: '[local ink count, bpmn-js ink count, local within 3px of bpmn-js, reverse]',
      };
      await info.attach('comparison-' + i, {body:Buffer.from(JSON.stringify(report, null, 2)), contentType:'application/json'});
      for (const [name, svg] of Object.entries({local, external})) {
        await info.attach(name + '-' + i + '.svg', {body:Buffer.from(svg), contentType:'image/svg+xml'});
      }
      if (missing.length) info.annotations.push({
        type: 'not drawn by bpmn-js', description: missing.join(', ')
      });
      expect(missing, 'Unexpected change in bpmn-js support').toEqual(omissions(source));
      expect(visible.length + cases.length).toBe(regions.length);
      expect(scores.filter(s => s.name === 'body').map(s => s.id)).toEqual(missing);
      for (const probe of features) {
        expect(probe.actual, probe.id + ' ' + probe.name).toBe(probe.expected);
      }
      for (const score of scores) {
        const message = score.id + ' ' + score.name;
        if (score.name === 'body') expect(score.expected, message).toBeGreaterThan(0);
        expect(Math.min(score.precision, score.recall), message).toBeGreaterThanOrEqual(
          referenceMinimum(score)
        );
      }
      if (visible.length) expect(warnings).toEqual([]);
      else expect(missing).toHaveLength(20);
      for (const row of visible) {
        const {id, geometry, full, inner, limits} = row;
        const edge = edges.find(e => e.id === id);
        const bounds = shapes.find(s => s.id === id)?.bounds;
        const label = row.type + ' ' + id;
        expect(edge ? edge.points.map(p => [p.x,p.y]) : [bounds.x,bounds.y,bounds.width,bounds.height], label).toEqual(geometry);
        for (const property of ['dashed','start','end','rings','filled','outlines']) {
          if (row[property]) expect(row[property][0], label + ' ' + property).toBe(row[property][1]);
        }
        expect(Math.min(full[0], full[1]), label + ' blank').toBeGreaterThan(12);
        expect(Math.min(full[2], full[3]), label + ' full coverage').toBeGreaterThanOrEqual(limits.full);
        if (limits.inner !== null) {
          expect(Math.min(inner[2], inner[3]), label + ' inner coverage').toBeGreaterThanOrEqual(limits.inner);
        }
      }
    }
  });
}, 'bpmn-js', bpmn);

// Negative control. A full-ring score alone can miss the disappearance of
// a small trigger. The independent renderer must still see the inner icon.
test('external comparison detects a missing trigger inside an unchanged event ring', async ({ page }) => {
  await prepareModeler(page);
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    targetNamespace="urn:negative">
    <process id="P"><startEvent id="Start"><messageEventDefinition/></startEvent></process>
    <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
      <d:BPMNShape id="StartDI" bpmnElement="Start"><dc:Bounds x="20" y="20" width="40" height="40"/></d:BPMNShape>
    </d:BPMNPlane></d:BPMNDiagram>
  </definitions>`;
  const regions = [{ id:'Start', x:20, y:20, width:40, height:40 }];
  const damaged = xml.replace('<messageEventDefinition/>', '');
  const local = bpmn.renderSvg(bpmn.parse(damaged), 'D');
  const { visible: [row], warnings } = await page.evaluate(compare, { xml, local, regions });
  expect(warnings).toEqual([]);
  expect(row.rings).toEqual([1, 1]);
  expect(row.inner[0]).toBe(0);
  expect(row.inner[1]).toBeGreaterThan(20);
  expect(Math.min(row.inner[2], row.inner[3])).toBeLessThan(limits(row)[1]);
});

// Independent negative controls: retain the same perimeter and DI, change
// the loop orientation, remove the heavy outline and erase the band tint.
test('reference detects wrong loop orientation, call border and band shading', async ({page}) => {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    targetNamespace="urn:negative">
    <choreography id="Target"/>
    <choreography id="P"><participant id="A"/><participant id="B"/>
      <callChoreography id="Interaction19" loopType="MultiInstanceParallel" calledChoreographyRef="Target"
        initiatingParticipantRef="A"><participantRef>A</participantRef><participantRef>B</participantRef></callChoreography>
    </choreography>
    <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
      <d:BPMNShape id="Owner" bpmnElement="Interaction19" isExpanded="true">
        <dc:Bounds x="0" y="0" width="120" height="80"/>
      </d:BPMNShape>
      <d:BPMNShape id="Band" bpmnElement="B" participantBandKind="bottom_non_initiating" choreographyActivityShape="Owner">
        <dc:Bounds x="0" y="60" width="120" height="20"/>
      </d:BPMNShape>
    </d:BPMNPlane></d:BPMNDiagram>
  </definitions>`;
  const damaged = xml.replaceAll('callChoreography', 'subChoreography')
    .replace(' calledChoreographyRef="Target"', '')
    .replace('MultiInstanceParallel', 'MultiInstanceSequential')
    .replace('bottom_non_initiating', 'bottom_initiating');
  const observed = bpmn.renderSvg(bpmn.parse(damaged), 'D');
  const cases = referenceCases.filter(entry => entry.id === 'Interaction19');
  const { scores, features } = await page.evaluate(referenceComparison, {xml, cases, observed});
  const symbol = scores.find(row => row.name === 'symbol 1');
  expect(Math.min(symbol.recall, symbol.precision)).toBeLessThan(referenceMinimum(symbol));
  expect(features.filter(f => f.expected !== f.actual).map(f => f.name))
    .toEqual(['non-initiating band shading', 'call border']);
});
