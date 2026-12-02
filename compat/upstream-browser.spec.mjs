import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { bpmn } from '../dist/bindings/js.mjs';

for (const [filename, options] of [
  ['intake.bpmn', { process: 'Intake', start: 'Received', gateway: 'Decision', flow: 'ToApprove' }],
  ['parallel.bpmn', { process: 'Process', start: 'Start', trigger: 'Catch' }],
]) {
  test('compares sequence-flow trace with upstream · ' + filename, async ({ page }, testInfo) => {
    const xml = await readFile(new URL('./fixtures/' + filename, import.meta.url), 'utf8');
    const doc = bpmn.layout(bpmn.parse(xml));
    const simulator = bpmn.createSimulator(doc, options.process, options.start);
    let state = simulator.state();
    for (let step = 0; state.tokens.length && step < 40; step++) {
      const token = state.tokens[0];
      state = simulator.step({
        serial: token.serial,
        choice: token.at === options.gateway ? options.flow : undefined,
        trigger: token.at === options.trigger,
      });
      if (state.diagnostics[0]?.code === 'simulation-join') {
        const other = state.tokens.find(t => t.at !== token.at);
        if (!other) break;
        state = simulator.step({ serial: other.serial, trigger: other.at === options.trigger });
      }
    }
    expect(state.tokens).toEqual([]);
    const local = state.transitions.flatMap((transition) => transition.via ? [transition.via] : []);
    simulator.dispose();

    await page.goto('/compat.html');
    await page.waitForFunction(() => typeof window.runUpstream === 'function');
    const upstream = await page.evaluate(([xml, options]) => window.runUpstream(xml, options), [doc.xml, options]);
    await expect(page.locator('.bjs-powered-by')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('upstream-' + filename + '.png'), animations: 'disabled' });
    // Independent parallel paths may interleave differently. Compare the
    // transitions taken on each branch and the order of the shared prefix/suffix.
    if (filename === 'parallel.bpmn') {
      expect(upstream[0]).toBe(local[0]);
      expect(upstream.at(-1)).toBe(local.at(-1));
      expect([...upstream].sort()).toEqual([...local].sort());
    } else expect(upstream).toEqual(local);
  });
}
