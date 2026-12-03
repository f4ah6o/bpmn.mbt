import { expect, test } from '@playwright/test';

test('explicit subprocess growth keeps plain Move, routes, lane, and undo behavior', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url).pathname);
  await expect(page.getByRole('heading', { name: 'subprocess-growth', exact: true })).toBeVisible();
  const list = page.getByRole('complementary', { name: 'Diagram elements' });
  await list.getByRole('button', { name: /^Move me/ }).click();
  await page.getByText('Size and position', { exact: true }).click();
  const stage = page.getByTestId('diagram');
  const outline = (id) => stage.locator(`[data-element="${id}"] rect`).first();
  const route = stage.locator('[data-element="UC"] polyline').first();
  const routeBefore = await route.getAttribute('points');
  const x = page.getByRole('spinbutton', { name: 'X', exact: true });
  const y = page.getByRole('spinbutton', { name: 'Y', exact: true });
  await x.fill('290');
  await y.fill('240');
  await page.getByRole('button', { name: 'Move', exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('original container representation');
  await expect(outline('A')).toHaveAttribute('x', '110');
  await expect(outline('S')).toHaveAttribute('width', '240');

  await page.getByRole('button', { name: 'Move and expand subprocess', exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(outline('S')).toHaveAttribute('width', '314');
  await expect(outline('S')).toHaveAttribute('height', '226');
  await expect(outline('A')).toHaveAttribute('x', '290');
  await expect(outline('A')).toHaveAttribute('y', '240');
  await expect(outline('Lane')).toHaveAttribute('width', '640');
  await expect(route).toHaveAttribute('points', routeBefore);

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(outline('S')).toHaveAttribute('width', '240');
  await expect(outline('A')).toHaveAttribute('x', '110');
  await expect(undo).toBeDisabled();
});
