import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateBpmnWithJaxp } from './fixtures/validate-bpmn.mjs';

const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
const fixture = readFileSync(new URL('./fixtures/sequence-flow-ref-order.bpmn', import.meta.url), 'utf8');
const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const categoryRef = '<bpmn:categoryValueRef>CV</bpmn:categoryValueRef>';
const bpmnNamespace = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"';
const incoming = `<bpmn:incoming ${bpmnNamespace}>F</bpmn:incoming>`;
const outgoing = `<bpmn:outgoing ${bpmnNamespace}>F</bpmn:outgoing>`;
const flow = `<bpmn:sequenceFlow ${bpmnNamespace} id="F" sourceRef="A" targetRef="B"/>`;
const edge = /<bpmndi:BPMNEdge [^>]*\bid="F_di" bpmnElement="F">.*?<\/bpmndi:BPMNEdge>/s;

async function validateExports(documents) {
  const directory = mkdtempSync(join(tmpdir(), 'sequence-flow-ref-order-'));
  try {
    const files = Object.entries(documents).map(([name, xml]) => {
      const path = join(directory, `${name}.bpmn`);
      writeFileSync(path, xml);
      return path;
    });
    try {
      execFileSync('xmllint', ['--nonet', '--noout', '--schema', schema, ...files], { timeout: 10_000 });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      assert.equal(await validateBpmnWithJaxp(schema, ...files), undefined);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

for (const [backend, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  for (const [variant, baseChildren] of [
    ['categorized tasks', categoryRef],
    ['uncategorized tasks', ''],
    ['audited and monitored tasks', '<bpmn:auditing/><bpmn:monitoring/>'],
  ]) {
    test(`connect orders new sequence flow references on ${variant} · ${backend}`, async () => {
      const xml = fixture.replaceAll(categoryRef, baseChildren);
      const editor = api.createEditor({ xml });
      try {
        const before = editor.state();
        const after = editor.applyOnDiagram({
          type: 'connect', id: 'F', source: 'A', target: 'B', elementType: 'SequenceFlow',
        }, 'D');
        const normal = api.stringify(after);
        const interoperable = api.stringifyInteroperable(after);
        for (const [output, original] of [
          [normal, api.stringify(before)],
          [interoperable, api.stringifyInteroperable(before)],
        ]) {
          const sourceChildren = output.match(/<bpmn:userTask id="A" name="Review">(.*?)<\/bpmn:userTask>/s)?.[1];
          const targetChildren = output.match(/<bpmn:userTask id="B" name="Approve">(.*?)<\/bpmn:userTask>/s)?.[1];
          assert.equal(sourceChildren, `${baseChildren}<bpmn:incoming>In</bpmn:incoming>${outgoing}`);
          assert.equal(targetChildren, `${baseChildren}${incoming}<bpmn:outgoing>Out</bpmn:outgoing>`);
          assert(output.includes(flow));
          assert.match(output, edge);
          assert.equal(output.replace(incoming, '').replace(outgoing, '').replace(flow, '').replace(edge, ''), original);
        }
        const undone = editor.undo();
        assert.equal(undone.xml, before.xml);
        assert.equal(undone.canUndo, false);
        await validateExports({ input: xml, normal, interoperable });
      } finally {
        editor.dispose();
      }
    });
  }
}
