import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { corpus } from './benchmark-corpus.mjs';

const [target, operation, path] = process.argv.slice(2);
if (target) {
  const xml = readFileSync(path, 'utf8');
  let work;
  if (target === 'upstream') {
    const { BpmnModdle } = await import('bpmn-moddle');
    const moddle = new BpmnModdle();
    if (operation === 'parse') work = () => moddle.fromXML(xml);
    if (operation === 'layout') {
      const { layoutProcess } = await import('bpmn-auto-layout');
      work = () => layoutProcess(xml);
    }
    if (operation === 'lint') {
      const { Linter } = await import('bpmnlint');
      const { default: Resolver } = await import('bpmnlint/lib/resolver/node-resolver');
      const linter = new Linter({ config: { extends: 'bpmnlint:recommended' }, resolver: new Resolver() });
      work = async () => linter.lint((await moddle.fromXML(xml)).rootElement);
    }
  } else {
    const api =
      target === 'js'
        ? (await import('../dist/bindings/js.mjs')).bpmn
        : await (await import('../dist/bindings/wasm.mjs')).loadBpmn(readFileSync('dist/bindings/core.wasm'));
    work = () => (operation === 'parse' ? api.parse(xml) : api[operation]({ xml }));
  }
  const start = performance.now();
  await work();
  console.log(
    JSON.stringify({ ms: +(performance.now() - start).toFixed(2), peakKiB: process.resourceUsage().maxRSS }),
  );
} else {
  const directory = mkdtempSync(join(tmpdir(), 'bpmn-scale-'));
  const sizes = (process.env.BPMN_SIZES ?? '100,1000,10000').split(',').map(Number);
  try {
    for (const size of sizes) {
      const input = join(directory, 'input.bpmn');
      writeFileSync(input, corpus(size));
      for (const target of ['js', 'wasm', 'upstream', 'native-cli', 'native-core']) {
        for (const operation of ['parse', 'lint', 'layout', 'renderSvg']) {
          if (target === 'upstream' && operation === 'renderSvg') continue;
          const native = target.startsWith('native');
          const core = target === 'native-core';
          const command = native ? '/usr/bin/time' : process.execPath;
          const args = native
            ? [
                '-f',
                '%M',
                '-o',
                join(directory, 'rss'),
                core ? '_build/native/release/build/bench/native/native.exe' : 'dist/bin/bpmn',
                core ? operation : ({ parse: 'inspect', renderSvg: 'render' }[operation] ?? operation),
                input,
              ]
            : [fileURLToPath(import.meta.url), target, operation, input];
          const start = performance.now();
          const r = spawnSync(command, args, {
            encoding: 'utf8',
            timeout: 120000,
            stdio: ['ignore', native && !core ? 'ignore' : 'pipe', 'ignore'],
          });
          const success =
            r.status === 0 || (target === 'native-cli' && operation === 'lint' && r.status === 1);
          if (!success) process.exitCode = 1;
          const metrics = !success
            ? { status: r.error?.code ?? r.signal ?? r.status }
            : native
              ? {
                  ms: core ? +Number(r.stdout).toFixed(2) : +(performance.now() - start).toFixed(2),
                  peakKiB: Number(readFileSync(join(directory, 'rss'), 'utf8').trim().split('\n').at(-1)),
                }
              : JSON.parse(r.stdout);
          console.log(JSON.stringify({ size, target, operation, ...metrics }));
        }
      }
    }
    for (const file of [
      'dist/bindings/core.mjs',
      'dist/bindings/core.wasm',
      'dist/bin/bpmn',
      'node_modules/bpmn-js/dist/bpmn-navigated-viewer.production.min.js',
      'node_modules/bpmn-auto-layout/dist/index.js',
      'node_modules/bpmn-moddle/dist/index.js',
    ])
      console.log(
        JSON.stringify({ file, bytes: statSync(file).size, gzip: gzipSync(readFileSync(file)).length }),
      );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
