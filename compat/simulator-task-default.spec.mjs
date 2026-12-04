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
    await page.getByLabel('Open BPMN', { exact: true }).setInputFiles(fixture.pathname);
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
