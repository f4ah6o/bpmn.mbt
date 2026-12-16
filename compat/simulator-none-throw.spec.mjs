import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const fixture = new URL('./fixtures/simulation/none-milestone.bpmn', import.meta.url);
const button = (page, name) => page.getByRole('button', { name, exact: true });

for (const mode of ['Modeler', 'Viewer']) {
  test(mode + ' steps across a none intermediate throw without changing BPMN', async ({ page }) => {
    await page.goto('/');
    await button(page, mode).click();
    await page.getByLabel('Open BPMN', { exact: true }).setInputFiles(fileURLToPath(fixture));
    await expect(page.getByRole('heading', { name: 'none-milestone', exact: true })).toBeVisible();
    async function downloadBpmn() {
      const pending = page.waitForEvent('download');
      await button(page, 'BPMN ↓').click();
      return readFile(await (await pending).path());
    }
    const before = await downloadBpmn();
    await button(page, 'Simulate').click();
    await button(page, 'Start simulation').click();

    const options = page.getByRole('combobox', { name: 'Token', exact: true }).locator('option');
    const transitions = page.getByRole('list', { name: 'Token transitions', exact: true }).getByRole('listitem');
    for (const [serial, id, label] of [
      [1, 'Start', 'Start'], [2, 'Recorded', 'Application recorded'],
      [3, 'Review', 'Review'], [4, 'End', 'End'],
    ]) {
      await expect(options).toHaveText([serial + ' · ' + label]);
      await expect(page.getByTestId('diagram').locator('.has-token')).toHaveCount(1);
      await expect(page.getByTestId('diagram').locator('[data-element="' + id + '"].has-token')).toBeVisible();
      await button(page, 'Step').click();
    }
    await expect(options).toHaveCount(0);
    await expect(transitions).toHaveText(['start Start', 'flow Recorded', 'flow Review', 'flow End', 'end End']);
    if (mode === 'Modeler') await expect(button(page, 'Undo')).toBeDisabled();
    expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
    expect(await downloadBpmn()).toEqual(before);
  });

  test(mode + ' leaves a signal intermediate throw unsupported', async ({ page }) => {
    await page.goto('/');
    await button(page, mode).click();
    const xml = (await readFile(fixture, 'utf8')).replace(
      '<intermediateThrowEvent id="Recorded" name="Application recorded"/>',
      '<intermediateThrowEvent id="Recorded"><signalEventDefinition/></intermediateThrowEvent>',
    );
    await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
      name: 'signal-milestone.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
    });
    await expect(page.getByRole('heading', { name: 'signal-milestone', exact: true })).toBeVisible();
    await button(page, 'Simulate').click();
    await expect(button(page, 'Start simulation')).toBeDisabled();
    await expect(page.getByText(/Unsupported execution semantics for bpmn:IntermediateThrowEvent/)).toBeVisible();
  });
}
