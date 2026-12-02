import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';
import { corpus } from './benchmark-corpus.mjs';
import { bpmn } from '../dist/bindings/js.mjs';
import { createServer } from 'vite';

const server = await createServer({
  root: 'site',
  configFile: 'site/vite.config.mjs',
  server: { host: '127.0.0.1', port: 4187, strictPort: true },
  logLevel: 'error',
});
const directory = mkdtempSync(join(tmpdir(), 'bpmn-native-display-'));
const input = join(directory, 'diagram.bpmn');
const run = promisify(execFile);
try {
  await server.listen();
  for (const size of [100, 1000, 10000]) {
    const xml = bpmn.layout({ xml: corpus(size) }).xml;
    writeFileSync(input, xml);
    for (const target of ['js', 'wasm', 'native-cli', 'upstream']) {
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        if (target === 'native-cli') {
          await page.exposeFunction('renderNativeBenchmark', async () => {
            const { stdout } = await run('dist/bin/bpmn', ['render', input], { maxBuffer: 64 * 1024 * 1024 });
            return stdout;
          });
        }
        await page.goto('http://127.0.0.1:4187/compat.html');
        await page.waitForFunction(() => typeof window.paintBenchmark === 'function');
        const result = await page.evaluate(
          ([xml, target]) => window.paintBenchmark(xml, target),
          [xml, target],
        );
        const cdp = await browser.newBrowserCDPSession();
        const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
        const peaks = processInfo
          .filter((p) => p.type === 'renderer')
          .map((p) => {
            const status = readFileSync('/proc/' + p.id + '/status', 'utf8');
            return Number(status.match(/^VmHWM:\s+(\d+)/m)[1]);
          });
        if (!peaks.length) throw new Error('Cannot measure renderer high-water RSS');
        console.log(JSON.stringify({ size, target, ...result, rendererPeakKiB: Math.max(...peaks) }));
      } finally {
        await browser.close();
      }
    }
  }
} finally {
  await server.close();
  rmSync(directory, { recursive: true, force: true });
}
