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

test('explicit nested growth resizes both frames in one undo and redo', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(new URL('./fixtures/nested-subprocess-growth.bpmn', import.meta.url).pathname);
  await expect(page.getByRole('heading', { name: 'nested-subprocess-growth', exact: true })).toBeVisible();
  await page.getByRole('complementary', { name: 'Diagram elements' })
    .getByRole('button', { name: /^Move me/ }).click();
  await page.getByText('Size and position', { exact: true }).click();
  const stage = page.getByTestId('diagram');
  const outline = id => stage.locator(`[data-element="${id}"] rect`).first();
  const route = stage.locator('[data-element="UC"] polyline').first();
  const routeBefore = await route.getAttribute('points');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await page.getByRole('spinbutton', { name: 'X', exact: true }).fill('290');
  await page.getByRole('spinbutton', { name: 'Y', exact: true }).fill('240');
  await page.getByRole('button', { name: 'Move', exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('original container representation');
  await expect(undo).toBeDisabled();

  await page.getByRole('button', { name: 'Move and expand subprocess', exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(outline('S')).toHaveAttribute('width', '314');
  await expect(outline('S')).toHaveAttribute('height', '226');
  await expect(outline('Outer')).toHaveAttribute('width', '373');
  await expect(outline('Outer')).toHaveAttribute('height', '300');
  await expect(outline('A')).toHaveAttribute('x', '290');
  await expect(outline('A')).toHaveAttribute('y', '240');
  await expect(route).toHaveAttribute('points', routeBefore);
  await expect(outline('Lane')).toHaveAttribute('width', '640');
  await expect(outline('Pool')).toHaveAttribute('width', '660');

  await undo.click();
  await expect(outline('S')).toHaveAttribute('width', '240');
  await expect(outline('Outer')).toHaveAttribute('width', '320');
  await expect(outline('A')).toHaveAttribute('x', '110');
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(outline('S')).toHaveAttribute('width', '314');
  await expect(outline('Outer')).toHaveAttribute('width', '373');
  await expect(outline('A')).toHaveAttribute('x', '290');
  await expect(route).toHaveAttribute('points', routeBefore);
  await expect(redo).toBeDisabled();
});
