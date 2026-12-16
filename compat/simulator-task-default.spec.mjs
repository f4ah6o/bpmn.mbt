import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });

for (const [name, routes, history] of [
  ['default-with-ordinary', ['3 · Accepted'], ['flow Accepted']],
  ['typed-padded', ['3 · Accepted'], ['flow Accepted']],
  ['no-default', ['3 · Accepted', '4 · Exception'], ['flow Accepted', 'flow Exception']],
  ['sole-fallback', ['3 · Exception'], ['flow Exception']],
]) {
  test(`task default simulation routes and resets · ${name}`, async ({ page }) => {
    await page.goto('/');
    const fixture = new URL(`./fixtures/task-default/${name}.bpmn`, import.meta.url);
    await page.getByLabel('Open BPMN', { exact: true }).setInputFiles(fileURLToPath(fixture));
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await button(page, 'Simulate').click();
    await button(page, 'Start simulation').click();

    const tokens = page.getByRole('combobox', { name: 'Token', exact: true }).locator('option');
    const transitions = page.getByRole('list', { name: 'Token transitions', exact: true }).getByRole('listitem');
    await expect(tokens).toHaveText(['1 · Start']);
    await button(page, 'Step').click();
    await expect(tokens).toHaveText(['2 · Review']);
    await button(page, 'Step').click();
    await expect(tokens).toHaveText(routes);
    await expect(transitions).toHaveText(['start Start', 'flow Review', ...history]);

    await button(page, 'Reset').click();
    await expect(tokens).toHaveText(['1 · Start']);
    await expect(transitions).toHaveText(['start Start']);
  });
}

test('edit the standard User Task default in Modeler, undo and verify routing', async ({ page }) => {
  const open = page.getByLabel('Open BPMN', { exact: true });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  const selectReview = () => button(elements, 'Review User Task').click();
  const current = inspector.getByText(/^Current default /);
  const choice = inspector.getByRole('combobox', { name: 'Outgoing sequence flow' });
  const undo = button(page, 'Undo');
  const clear = button(inspector, 'Clear default flow');

  async function downloadBpmn() {
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'BPMN ↓').click()]);
    return readFile(await download.path(), 'utf8');
  }

  async function expectRoutes(routes) {
    await button(page, 'Simulate').click();
    await button(page, 'Start simulation').click();
    await button(page, 'Step').click();
    await button(page, 'Step').click();
    await expect(page.getByRole('combobox', { name: 'Token', exact: true }).locator('option')).toHaveText(routes);
  }

  await page.goto('/');
  await open.setInputFiles(fileURLToPath(new URL('./fixtures/task-default/no-default.bpmn', import.meta.url)));
  await selectReview();
  await expect(current).toHaveText('Current default None');
  await expect(choice.getByRole('option')).toHaveText(['Choose a flow', 'Proceed', 'Fallback']);
  const before = await downloadBpmn();
  await choice.selectOption('Fallback');
  await button(inspector, 'Save default flow').click();
  await expect(current).toHaveText('Current default Fallback');
  const saved = await downloadBpmn();
  expect(saved).toBe(before.replace('id="Review" name="Review"', 'id="Review" name="Review" default="Fallback"'));
  await undo.click();
  await expect(current).toHaveText('Current default None');
  await expect(undo).toBeDisabled();
  expect(await downloadBpmn()).toBe(before);

  await open.setInputFiles({ name: 'reopened-default.bpmn', mimeType: 'application/xml', buffer: Buffer.from(saved) });
  await selectReview();
  await expect(current).toHaveText('Current default Fallback');
  await expect(undo).toBeDisabled();
  await expectRoutes(['3 · Accepted']);
  await button(inspector, 'Properties').click();
  await selectReview();
  await clear.click();
  await expect(current).toHaveText('Current default None');
  expect(await downloadBpmn()).toBe(before);
  await undo.click();
  await expect(current).toHaveText('Current default Fallback');
  await expect(undo).toBeDisabled();
  await clear.click();
  await expectRoutes(['3 · Accepted', '4 · Exception']);
});
