#!/usr/bin/env bash
# Install either an absolute tarball path or an exact registry version in isolation.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
project=$(mktemp -d)
trap 'rm -rf "$project"' EXIT
cd "$project"
echo '{"private":true,"type":"module"}' > package.json
npm install --registry=https://registry.npmjs.org --cache "$project/cache" --ignore-scripts --no-audit --no-fund "$1"

cat > smoke.mjs <<'JS'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bpmn } from '@f12o/bpmn';
import { modelType } from '@f12o/bpmn/catalog';
import { evaluateExpressions } from '@f12o/bpmn/expressions';
import { validateImports } from '@f12o/bpmn/imports';
import { loadBpmn } from '@f12o/bpmn/wasm';

const bytes = await readFile(new URL(import.meta.resolve('@f12o/bpmn/core.wasm')));
const xml = '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><process id="P"/></definitions>';
assert.equal(modelType("process").kind, "tProcess");
assert.deepEqual(validateImports(xml), []);
assert.deepEqual(evaluateExpressions({ xml }, {}), []);
for (const api of [bpmn, await loadBpmn(bytes)]) {
  assert.deepEqual(api.compareViews({xml}, {xml}).changes, []);
  const invalid = xml.replace('<process id="P"/>', '<process id="P"><task id="T"/><startEvent id="S"/><sequenceFlow id="F" sourceRef="T" targetRef="S"/></process>');
  assert.ok(api.validateSemantics(api.parse(invalid)).some(d => d.code === 'start-incoming'));
  assert.deepEqual(api.validateDiagram(api.parse(xml)), []);
  assert.deepEqual(api.validateAppearance(api.parse(xml)), []);
  const saved = api.stringify(api.parse(xml));
  const reopened = api.parse(saved);
  assert.ok(reopened.model.elements.some(element => element.id === 'P' && element.tag === 'process'));
}
JS
node smoke.mjs
cat > types.mts <<'TS'
import { bpmn, type BpmnApi } from '@f12o/bpmn';
import { loadBpmn } from '@f12o/bpmn/wasm';
import { validateModel, validateSchema, type SchemaResult } from '@f12o/bpmn/schema';
declare const bytes: ArrayBuffer;
const wasm: BpmnApi = await loadBpmn(bytes);
const serialized: string = wasm.stringify(bpmn.parse(''));
const validation: SchemaResult = await validateSchema({ xml: serialized });
const checked: boolean = (await validateModel(wasm, { xml: serialized })).checked;
TS
"$root/node_modules/.bin/tsc" --strict --noEmit --module nodenext --target esnext types.mts
