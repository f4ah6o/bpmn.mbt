import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const cli = new URL('../dist/bin/bpmn', import.meta.url).pathname;
const names = ['intake', 'collaboration', 'parallel', 'extensions'];
const paths = names.map((name) => new URL('../compat/fixtures/' + name + '.bpmn', import.meta.url).pathname);
const xml = paths.map((path) => readFileSync(path, 'utf8'));
const iterations = Number(process.env.BPMN_BENCH_ITERATIONS ?? 30);
if (!Number.isSafeInteger(iterations) || iterations < 1) throw new Error('BPMN_BENCH_ITERATIONS must be a positive integer');

function measure(name, operation, work) {
  const samples = [];
  for (let iteration = 0; iteration < iterations + 5; iteration++) {
    const index = iteration % xml.length;
    const start = performance.now();
    work(index);
    if (iteration >= 5) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  const percentile = (p) => samples[Math.ceil(p * samples.length) - 1].toFixed(3);
  return { target: name, operation, p50_ms: percentile(.5), p95_ms: percentile(.95) };
}

const results = [];
for (const [name, api] of [['JS', js], ['Wasm GC', wasm]]) {
  const parsed = xml.map((text) => api.parse(text));
  results.push(measure(name, 'parse', (i) => api.parse(xml[i])));
  results.push(measure(name, 'layout', (i) => api.layout(parsed[i])));
  results.push(measure(name, 'render', (i) => api.renderSvg(parsed[i])));
}
for (const [operation, command] of [['parse', 'inspect'], ['layout', 'layout'], ['render', 'render']]) {
  results.push(measure('Native CLI', operation,
    (i) => execFileSync(cli, [command, paths[i]], { stdio: ['ignore', 'pipe', 'pipe'] })));
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, iterations, corpus: names, results }, null, 2));
