import { readFile } from 'node:fs/promises';
import { BpmnError, bpmn as jsBpmn } from '../bindings/js.mjs';
import { loadBpmn } from '../bindings/wasm.mjs';

export { BpmnError };

let cachedWasmApi = null;

export async function loadRuntime(engine = 'js') {
  if (engine === 'js') {
    return { engine: 'js', api: jsBpmn };
  }
  if (engine === 'wasm') {
    if (!cachedWasmApi) {
      const wasmUrl = new URL('../bindings/core.wasm', import.meta.url);
      const bytes = await readFile(wasmUrl);
      cachedWasmApi = await loadBpmn(bytes);
    }
    return { engine: 'wasm', api: cachedWasmApi };
  }
  throw new RangeError(`Unsupported engine "${engine}". Expected "js" or "wasm".`);
}

export async function loadSchemaValidator() {
  try {
    const mod = await import('../bindings/schema.mjs');
    return { available: true, validateSchema: mod.validateSchema, validateModel: mod.validateModel };
  } catch (error) {
    return { available: false, error };
  }
}

export async function hasSchemaPeer() {
  try {
    await import('xmllint-wasm');
    return true;
  } catch {
    return false;
  }
}
