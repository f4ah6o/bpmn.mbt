// Reference models © BPMN MIWG contributors, CC BY 3.0.
// https://github.com/bpmn-miwg/bpmn-miwg-test-suite/blob/4d7d9ffd33387613bf865d791c84c0c67ced03a3/LICENSE.txt
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { evidence } from './miwg-evidence.mjs';
import { compareIndependent } from './independent.mjs';
import { prepareExchange, prepareModeler, modelerRoundtrip } from './miwg-browser.mjs';

const manifest = JSON.parse(await readFile(new URL('./miwg.json', import.meta.url)));
const base = 'https://raw.githubusercontent.com/bpmn-miwg/bpmn-miwg-test-suite/' + manifest.commit + '/Reference/';

async function download(file) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(base + file, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(file + ': HTTP ' + response.status);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt >= 2) throw error;
      await delay(1000 * (2 ** attempt));
    }
  }
}

async function reference(file, hash) {
  const directory = process.env.MIWG_REFERENCE_DIR;
  const bytes = directory ? await readFile(join(directory, file)) : await download(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, file + ' checksum');
  // Both APIs consume Unicode strings. Transcode the six Latin-1 originals
  // and update their declaration before either tool processes them.
  if (/^<\?xml[^?]+encoding="ISO-8859-1"/i.test(bytes.toString('ascii', 0, 128))) {
    return bytes.toString('latin1').replace(/encoding="ISO-8859-1"/i, 'encoding="UTF-8"');
  }
  return bytes.toString('utf8');
}

function changes(a, b) {
  const { added, removed, semantic, geometry } = bpmn.diffDetailed(a, b);
  return [added, removed, semantic, geometry].reduce((n, group) => n + group.length, 0);
}

function stable(doc) {
  const xml = bpmn.stringify(doc);
  const next = bpmn.parse(xml);
  assert.deepEqual(next.diagramIds, doc.diagramIds);
  assert.equal(changes(doc, next), 0);
  assert.equal(bpmn.stringify(next), xml);
  return xml;
}

async function check(page, source, file) {
  const doc = bpmn.parse(source);
  const xml = stable(doc);
  const baselineLint = await compareIndependent(source, xml);
  const sourceSchema = await validateSchema({ xml: source });
  const outputSchema = await validateSchema({ xml });
  assert.ok(sourceSchema.valid, 'unexpected schema errors in reference');
  assert.ok(outputSchema.valid, 'lost schema validity');
  const errors = doc.diagnostics.filter(d => d.severity === 'error');
  assert.equal(errors.length, 0, JSON.stringify(errors.slice(0, 2)));
  assert.deepEqual(bpmn.validateDiagram(doc), []);
  const errorsFor = model => bpmn.validateSemantics(model)
    .filter(d => d.severity === 'error').map(d => [d.code, d.element_id]).sort();
  if (file === 'C.8.1.bpmn') {
    // §10.9. Match the exact affected IDs in the pinned source, then
    // isolate the cause in memory without touching the interchange paths.
    const affected = Array.from(source.matchAll(/<semantic:sequenceFlow [^>]*isImmediate="false"[^>]*>/g),
      ([tag]) => ['sequence-immediate', tag.match(/ id="([^"]+)"/)[1]]);
    assert.equal(affected.length, 16);
    assert.deepEqual(errorsFor(doc), affected.sort());
    assert.deepEqual(errorsFor(bpmn.parse(source.replaceAll('isImmediate="false"', 'isImmediate="true"'))), []);
  } else {
    assert.deepEqual(errorsFor(doc), []);
  }
  const direct = await modelerRoundtrip(page, source);
  const actual = await modelerRoundtrip(page, xml);
  const imported = bpmn.parse(actual.xml);
  stable(imported);
  const modelerSchema = await validateSchema({ xml: actual.xml });
  assert.ok(modelerSchema.valid, 'invalid Modeler export');
  const taskIds = new Set(doc.model.elements
    .filter(e => e.id && /Task$/.test(e.type_name))
    .map(e => e.id));
  const { id } = bpmn.draw(doc).shapes.find(s => taskIds.has(s.id) && direct.visible.includes(s.id));
  const editor = bpmn.createEditor(doc);
  let protectedCount, protectedAttributeCount;
  try {
    const changed = editor.apply({ type: 'setName', id, name: 'MIWG library edit' });
    const libraryXml = stable(changed);
    const edit = { id, previous: 'MIWG library edit', name: 'MIWG browser edit' };
    const edited = await modelerRoundtrip(page, libraryXml, edit);
    const exchange = protectVendorAttributes => page.evaluate(([value, protectVendorAttributes]) => {
      window.exchange = window.prepareExchange(value, { protectVendorAttributes });
      return {
        xml: window.exchange.xml, count: window.exchange.protectedCount,
        attributes: window.exchange.protectedAttributeCount,
      };
    }, [libraryXml, protectVendorAttributes]);
    let temporary = await exchange(true);
    if (file === 'C.7.0.bpmn') {
      // The pinned Modeler removes this edge and its label on export.
      // Both own vendor data, so a protected import must fail closed.
      const external = await modelerRoundtrip(page, temporary.xml, edit);
      const edge = '_985753e3-a4ce-486b-908a-509d382259ed';
      // Locally the graphical Data Association must still be visible,
      // even though the edge has no bpmnElement attribute.
      const link = bpmn.draw(doc).edges.find(e => e.id === edge);
      assert.equal(link?.kind, 'association');
      assert.equal(link.source_id, '_c68abea8-c5b4-4aef-b1a5-1e81caec0cba');
      assert.equal(link.target_id, '_64ac4473-a38f-4043-973a-69c497adc88a');
      assert.equal(link.points.length, 4);
      assert.ok(bpmn.renderSvg(doc).includes('data-element="' + edge + '"'));
      assert.ok(temporary.xml.includes(edge) && !external.xml.includes(edge));
      await assert.rejects(page.evaluate(value => window.exchange.restore(value), external.xml),
        new RegExp('Missing or ambiguous extension owner: ' + edge));
      // Independently exercise the previous extension-subtree-only contract.
      temporary = await exchange(false);
    }
    protectedCount = temporary.count;
    protectedAttributeCount = temporary.attributes;
    if (protectedCount || protectedAttributeCount) {
      const external = await modelerRoundtrip(page, temporary.xml, edit);
      const restored = await page.evaluate(value => window.exchange.restore(value), external.xml);
      assert.ok((await validateSchema({ xml: restored })).valid, 'invalid restored exchange');
      const roundtrip = bpmn.parse(restored);
      assert.ok(roundtrip.model.elements.find(e => e.id === id).attributes
        .some(a => a.name === 'name' && a.value === edit.name), 'lost exchange edit');
    }
    const returned = bpmn.parse(edited.xml);
    const element = returned.model.elements.find(e => e.id === id);
    assert.ok(element.attributes.some(a => a.name === 'name' && a.value === 'MIWG browser edit'));
    assert.ok((await validateSchema({ xml: stable(returned) })).valid, 'invalid edited export');
  } finally {
    editor.dispose();
  }
  assert.equal(actual.diagrams, direct.diagrams);
  for (const id of doc.diagramIds) assert.ok(imported.diagramIds.includes(id), 'lost diagram ' + id);
  assert.deepEqual(actual.warnings, direct.warnings);
  assert.equal(changes(bpmn.parse(direct.xml), imported), 0, 'changes beyond Modeler baseline');
  return {
    diagrams: doc.diagramIds.length, extraDiagrams: actual.diagrams - doc.diagramIds.length, elements: doc.model.elements.length,
    baselineLint, sourceXsd: sourceSchema.valid, outputXsd: outputSchema.valid,
    protectedCount, protectedAttributeCount, modelerXsd: modelerSchema.valid, modelerWarnings: actual.warnings.length, modelerChanges: changes(doc, imported),
  };
}

const browser = await chromium.launch();
const rows = [];
try {
  const page = await browser.newPage();
  await prepareModeler(page);
  await prepareExchange(page);
  for (const [file, hash] of Object.entries(manifest.files)) {
    const xml = await reference(file, hash);
    try {
      rows.push({ file, ...await check(page, xml, file) });
      if (process.env.MIWG_EVIDENCE_DIR) await evidence(browser, process.env.MIWG_EVIDENCE_DIR, file, xml);
    } catch (error) {
      console.error(file, error.message.slice(0, 450));
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
console.table(rows);
