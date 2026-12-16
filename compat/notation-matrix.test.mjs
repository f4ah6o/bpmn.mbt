import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { notationCases } from './notation-cases.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  notationCases((title, run) => test(title, async () => {
    const sheets = run();
    // The same generated fixtures run on both backends. Check each sheet once.
    if (runtime === 'js') {
      for (const { xml } of sheets) assert.deepEqual((await validateSchema({ xml })).errors, []);
    }
  }), runtime, api);
}
