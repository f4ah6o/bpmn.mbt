import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { bareBoundaryExportReferences, boundaryExportSource } from './fixtures/boundary-export.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const cli = fileURLToPath(new URL('../dist/bin/bpmn', import.meta.url));
const run = promisify(execFile);

test('explicit boundary export agrees across Native CLI, JS and Wasm GC', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'bpmn-boundary-export-'));
  try {
    for (const [value, canonical] of [[' false ', 'false'], ['0', 'false'], ['1', 'true']]) {
      const source = boundaryExportSource(value);
      const input = join(tmp, 'source.bpmn');
      writeFileSync(input, source);
      const ordinary = bpmn.parse(source).xml;
      const previewPolicy = bareBoundaryExportReferences(ordinary);
      const expected = previewPolicy.replace(`cancelActivity="${value}"`, `cancelActivity="${canonical}"`);
      for (const api of [bpmn, wasm]) {
        const doc = api.parse(source);
        assert.equal(doc.xml, ordinary);
        const editor = api.createEditor(doc);
        try {
          editor.apply({ type: 'setProperty', id: 'Review', property: 'name', value: 'Reviewed' });
          const before = editor.undo();
          assert.equal(before.xml, ordinary);
          assert.equal(before.canRedo, true);
          assert.equal(api.stringifyInteroperable(before), expected);
          assert.equal(api.stringifyInteroperable(before, { preserveDocumentation: false }), expected);
          assert.equal(api.stringifyInteroperable(before, { preserveDocumentation: true }), previewPolicy);
          assert.equal(api.stringify(before), ordinary);
          assert.deepEqual(editor.state(), before);
          assert.match(editor.redo().xml, /name="Reviewed"/);
          assert.equal(editor.undo().xml, ordinary);
        } finally {
          editor.dispose();
        }
      }
      for (const [flags, output] of [[[], ordinary], [['--interoperable'], expected]]) {
        const { stdout } = await run(cli, ['normalize', ...flags, input]);
        assert.equal(stdout, output + '\n');
      }
    }
    const withDtd = boundaryExportSource('0').replace('<bpmn:definitions', '<!DOCTYPE bpmn:definitions>\n<bpmn:definitions');
    for (const api of [bpmn, wasm]) {
      assert.throws(() => api.stringifyInteroperable({ xml: withDtd }),
        error => error.diagnostic?.code === 'invalid-xml' && /DTD declarations are prohibited/.test(error.message));
    }
    const invalid = join(tmp, 'with-dtd.bpmn');
    writeFileSync(invalid, withDtd);
    await assert.rejects(run(cli, ['normalize', '--interoperable', invalid]), error => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, '');
      assert.match(error.stderr, /DTD declarations are prohibited/);
      return true;
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('descriptor-backed custom aliases and shadowed standard declarations stay literal', () => {
  const original = boundaryExportSource('0');
  const alias = {
    name: 'Vendor extension',
    prefix: 'vendor',
    uri: 'urn:vendor',
    xml: { tagAlias: 'lowerCase' },
    types: [{ name: 'BoundaryEvent', superClass: ['bpmn:BoundaryEvent'] }],
  };
  const shadow = { ...alias, prefix: 'bpmn' };
  const vendor = original.replace('xmlns:tns=', 'xmlns:vendor="urn:vendor" xmlns:tns=')
    .replaceAll('bpmn:boundaryEvent', 'vendor:boundaryEvent')
    .replace('cancelActivity=', 'vendor:cancelActivity="  false  " cancelActivity=');
  for (const api of [bpmn, wasm]) {
    const custom = api.parse(vendor, [alias]);
    assert.equal(custom.model.elements.find(e => e.id === 'Reminder').type_name, 'vendor:BoundaryEvent');
    assert.equal(api.stringifyInteroperable(custom), custom.xml
      .replace('sourceRef="tns:Reminder" targetRef="tns:Escalate"', 'sourceRef="Reminder" targetRef="Escalate"'));
    const replaced = api.parse(original, [shadow]);
    assert.equal(api.stringifyInteroperable(replaced), replaced.xml.replace('targetRef="tns:Escalate"', 'targetRef="Escalate"'));
    const standardWithExtension = api.parse(original, [alias]);
    assert.equal(api.stringifyInteroperable(standardWithExtension),
      bareBoundaryExportReferences(standardWithExtension.xml).replace('cancelActivity="0"', 'cancelActivity="false"'));
  }
});
