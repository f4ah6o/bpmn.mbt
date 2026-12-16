import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
import { notationCases } from './notation-cases.mjs';
for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) notationCases(test, runtime, api);
