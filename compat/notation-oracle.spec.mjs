import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { bpmn } from '../dist/bindings/js.mjs';
import { notationCases } from './notation-cases.mjs';
import { inspectNotation } from './notation-oracle.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
function gallery(api) {
  const cases = [];
  notationCases((title, run) => cases.push({ title, run }), 'Chromium', api);
  return cases;
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('BPMN glyph landmarks and polarities from semantic XML and DI · ' + runtime, async ({ page }, info) => {
    const cases = gallery(api);
    const report = [];
    for (const {title, run} of cases) {
      for (const sheet of run()) {
        const rows = await page.evaluate(inspectNotation, sheet);
        report.push(...rows.map(row => ({ ...row, title })));
      }
    }
    expect(report).toHaveLength(327);

    // Table 12.30 adds the four loop variants for an atomic choreography
    // call. The ordinary gallery uses a full referenced choreography instead.
    const [base] = cases.find(c => c.title.startsWith('choreography loop')).run();
    const xml = base.xml.replace('<choreography id="Detail"/>', `<globalChoreographyTask id="Detail" initiatingParticipantRef="Sender">
      <participant id="Sender"/><participant id="Recipient"/>
      <messageFlow id="Delivery" sourceRef="Sender" targetRef="Recipient"/>
    </globalChoreographyTask>`);
    expect((await validateSchema({ xml })).errors).toEqual([]);
    const regions = base.regions.filter(r => xml.includes('<callChoreography id="' + r.id + '"') &&
      xml.includes('bpmnElement="' + r.id + '" isExpanded="false"'));
    expect(regions).toHaveLength(4);
    const svg = api.renderSvg(api.parse(xml),'D');
    const calls = await page.evaluate(inspectNotation, { svg, regions, xml });
    report.push(...calls.map(row => ({ ...row, title: 'Global choreography call' })));
    const source = 'https://www.omg.org/spec/BPMN/2.0.2/PDF';
    const tables = new Set(report.flatMap(row => row.tables));
    // Keep the evidence in test-results even with a console-only reporter.
    const name = 'notation-checks-' + runtime + '.json';
    const path = info.outputPath(name);
    const summary = {
      specimens: report.length,
      fallbacks: report.filter(r => r.scope === 'renderer fallback').length,
      checks: report.reduce((count,r) => count + r.checks, 0),
      failures: report.reduce((count,r) => count + r.failures.length, 0),
    };
    await writeFile(path, JSON.stringify({ source, runtime, summary, report }, null, 2));
    await info.attach(name, { path, contentType: 'application/json' });
    // Assert that each table has at least one specimen. This does not imply
    // that every normative condition or every combination has been proven.
    expect(tables).toEqual(new Set(Array.from({length: 28}, (_,i) => '12.' + (i+8))));
    const failures = report.filter(row => !row.checks || row.failures.length);
    expect(failures.map(r => r.id + ' ' + r.tag + ': ' + r.failures.join(', '))).toEqual([]);
  });
}

// Negative controls operate on the actual artwork after rendering. Keep the
// semantic source, positions and all IDs intact so metadata-only checks fail
// to distinguish each pair.
test('reject swapped, missing or recolored glyphs without snapshot evidence', async ({ page }) => {
  const cases = gallery(bpmn);
  const samples = [
    ['gateway variants', 'Marked', 'path', 'remove', 'gateway center'],
    ['event rings', 'Event1', 'g', 'fill', 'message catch/throw polarity'],
    ['task and subprocess', 'Node4', '[data-marker="parallel"]', 'rotate', 'vertical triples'],
    ['connector heads', 'Plain', 'polyline', 'arrow', 'closed solid arrow'],
    ['participant band', 'Band2', 'path[fill="currentColor"]', 'white', 'band message polarity'],
    ['data objects', 'Outgoing', 'path[fill="currentColor"]', 'white', 'data input/output polarity'],
    ['pool, lane', 'Call', 'polygon', 'thin', 'conversation border weight'],
  ];
  for (const [prefix, id, selector, change, violation] of samples) {
    const [sheet] = cases.find(c => c.title.startsWith(prefix)).run();
    const svg = await page.evaluate(({ svg, id, selector, change }) => {
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const target = doc.querySelector(`[data-element="${id}"] ${selector}`);
      if (!target) throw Error('Missing mutation target ' + id);
      switch (change) {
        case 'remove': target.remove(); break;
        case 'fill': target.setAttribute('fill','currentColor'); break;
        case 'rotate': target.setAttribute('transform', target.getAttribute('transform') + ' rotate(90)'); break;
        case 'arrow': target.removeAttribute('marker-end'); break;
        case 'white': target.setAttribute('fill','white'); break;
        case 'thin': target.setAttribute('stroke-width','1'); break;
      }
      return new XMLSerializer().serializeToString(doc);
    }, { svg: sheet.svg, id, selector, change });
    const rows = await page.evaluate(inspectNotation, { ...sheet, svg });
    const errors = rows.filter(row => row.failures.length);
    expect(errors.map(r => r.id), prefix).toEqual([id]);
    expect(errors[0].failures.some(s => s.startsWith(violation)), prefix).toBe(true);
  }
});
