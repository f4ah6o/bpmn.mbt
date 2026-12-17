import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { notationCases } from './notation-cases.mjs';
import { compareInteriors } from './notation-interiors.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
// These are the call activities and participant bands whose bpmn-js rendering
// is compared without a minimum interior score in notation-external.spec.mjs.
const expected = {
  globalTask: 8,
  globalUserTask: 8,
  globalManualTask: 8,
  globalScriptTask: 8,
  globalBusinessRuleTask: 8,
  unspecifiedCall: 2,
  processCall: 2,
  externalCall: 2,
  top: 4,
  middle: 4,
  bottom: 4,
};

test('independent interiors of the 58 outline-only specimens', async ({ page }, info) => {
  const gallery = [];
  notationCases((title,run) => gallery.push({ title, run }), 'Chromium', bpmn);
  const records = [];
  for (const {title,run} of gallery) {
    for (const {xml,svg,regions} of run()) {
      if (!xml.includes('<callActivity') && !xml.includes('participantBandKind=')) continue;
      // Only run the shared pixel checks once after proving both engines
      // emitted byte-identical SVG from the same source.
      expect(wasm.renderSvg(wasm.parse(xml),'D')).toEqual(svg);
      const {rows,comparison} = await page.evaluate(compareInteriors, {xml,svg,regions});
      if (!rows.length) continue;
      const prefix = 'interior-' + rows[0].id;
      for (const [name,data,contentType] of [
        [prefix + '-comparison.png', Buffer.from(comparison,'base64'), 'image/png'],
        [prefix + '-rendered.svg', svg, 'image/svg+xml']
      ]) {
        const path = info.outputPath(name);
        await writeFile(path,data);
        await info.attach(name,{path,contentType});
      }
      records.push(...rows.map(row => ({ title, ...row })));
    }
  }
  const counts = {};
  for (const {kind} of records) counts[kind] = (counts[kind] ?? 0)+1;
  const controls = records.flatMap(row => row.controls);
  const summary = {
    source: 'https://www.omg.org/spec/BPMN/2.0.2/PDF',
    counts, regions:records.length, parts:records.reduce((sum,row)=>sum+row.parts.length,0),
    controls:controls.length, detected:controls.filter(c=>c.rejected).length,
    failed:records.filter(r=>r.failures.length).length,
  };
  const path = info.outputPath('interiors.json');
  await writeFile(path, JSON.stringify({summary, records},null,2));
  await info.attach('interiors.json', {path,contentType:'application/json'});
  expect(counts).toEqual(expected);
  expect(records).toHaveLength(58);
  const variants = records.map(r => r.band ? [r.band,r.visible] : [r.kind,r.expanded,...r.marks]);
  expect(new Set(variants.map(v => JSON.stringify(v))).size).toBe(58);
  expect(records.filter(r=>r.failures.length).map(r=>[r.id,...r.failures])).toEqual([]);
  expect(summary.parts).toBe(234);
  expect(summary.controls).toBe(summary.parts);
  expect(records.filter(r=>!r.controls.length).map(r=>r.id)).toEqual([]);
  expect(records.flatMap(r=>r.controls.filter(c=>!c.rejected).map(c=>[r.id,c.name]))).toEqual([]);
});
