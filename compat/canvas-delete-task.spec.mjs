import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const stage = page => page.getByTestId('diagram');
const element = (page, id) => stage(page).locator(`[data-element="${id}"]`);
const removeTask = page => stage(page).getByRole('button', { name: 'Delete task', exact: true });
const undo = page => page.getByRole('button', { name: 'Undo', exact: true });
const connectedIds = ['Review', 'ToReview', 'ToDecision'];

async function exportedXml(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  return readFile(await (await pending).path(), 'utf8');
}

for (const input of ['pointer', 'keyboard']) {
  test(`${input} deletes Review and its sequence flows in one undoable edit`, async ({ page }) => {
    await page.goto('/');
    const before = await exportedXml(page);
    await expect(undo(page)).toBeDisabled();
    await element(page, 'Review').click();
    await expect(element(page, 'Review')).toHaveClass(/selected/);
    const append = stage(page).getByRole('button', { name: 'Append user task', exact: true });
    const kind = stage(page).getByRole('button', { name: 'Change task type', exact: true });
    await expect(removeTask(page)).toBeVisible();
    if (input === 'keyboard') {
      await stage(page).focus();
      for (const button of [append, kind, removeTask(page)]) {
        await page.keyboard.press('Tab');
        await expect(button).toBeFocused();
      }
      await page.keyboard.press('Enter');
    } else {
      await kind.click();
      const options = stage(page).getByRole('group', { name: 'Task types' });
      await expect(options).toBeVisible();
      const { x, y, width, height } = await removeTask(page).boundingBox();
      const frame = await stage(page).boundingBox();
      expect(x - frame.x).toBeGreaterThanOrEqual(4);
      expect(y - frame.y).toBeGreaterThanOrEqual(4);
      expect(frame.x + frame.width - x - width).toBeGreaterThanOrEqual(4);
      expect(frame.y + frame.height - y - height).toBeGreaterThanOrEqual(4);
      for (const control of [append, kind, options, element(page, 'Review')]) {
        const box = await control.boundingBox();
        expect(x >= box.x + box.width || x + width <= box.x ||
          y >= box.y + box.height || y + height <= box.y).toBe(true);
      }
      await page.getByRole('button', { name: 'Select area', exact: true }).click();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await expect(stage(page).locator('.selection-area')).toHaveCount(0);
      await expect(element(page, 'Review')).toHaveClass(/selected/);
      await page.mouse.up();
    }
    await expect(stage(page)).toBeFocused();
    await expect(removeTask(page)).toHaveCount(0);
    for (const id of connectedIds) await expect(element(page, id)).toHaveCount(0);
    const after = await exportedXml(page);
    for (const id of connectedIds) expect(after).not.toContain(`id="${id}"`);
    await expect(element(page, 'Decision')).toHaveCount(1);
    await undo(page).click();
    await expect(undo(page)).toBeDisabled();
    for (const id of connectedIds) await expect(element(page, id)).toHaveCount(1);
    expect(await exportedXml(page)).toBe(before);
  });
}

test('a drag from Review into Delete task moves the shape without deleting it', async ({ page }) => {
  await page.goto('/');
  const review = element(page, 'Review');
  await review.click();
  await expect(removeTask(page)).toBeVisible();
  const shape = await review.boundingBox();
  const button = await removeTask(page).boundingBox();
  await page.mouse.move(shape.x + shape.width / 2, shape.y + shape.height / 2);
  await page.mouse.down();
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.up();
  await expect(undo(page)).toBeEnabled();
  for (const id of connectedIds) await expect(element(page, id)).toHaveCount(1);
});

test('Delete task is absent for multiple selections, non-tasks and Viewer', async ({ page }) => {
  await page.goto('/');
  await element(page, 'Review').click();
  await expect(removeTask(page)).toBeVisible();
  await element(page, 'Decision').locator('polygon').click({ modifiers: ['Shift'] });
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await expect(removeTask(page)).toHaveCount(0);
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  for (const name of [/^Request received/, /^Accept request\?/, /^ToReview/]) {
    const item = elements.getByRole('button', { name });
    await item.click();
    await expect(item).toHaveAttribute('aria-pressed', 'true');
    await expect(removeTask(page)).toHaveCount(0);
  }
  await element(page, 'Review').click();
  await expect(removeTask(page)).toBeVisible();
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await element(page, 'Review').click();
  await expect(element(page, 'Review')).toHaveClass(/selected/);
  await expect(removeTask(page)).toHaveCount(0);
  for (const id of connectedIds) await expect(element(page, id)).toHaveCount(1);
});
