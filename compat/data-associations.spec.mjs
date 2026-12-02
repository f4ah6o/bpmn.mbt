import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test('the Reconnect form uses visual data association endpoints', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(fileURLToPath(new URL('./fixtures/data-associations.bpmn', import.meta.url)));
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  await elements.getByRole('button', { name: /^Read\b/ }).click();
  await page.getByRole('button', { name: 'Properties', exact: true }).click();
  await page.getByRole('button', { name: 'Reconnect flow' }).click();
  const from = page.getByRole('combobox', { name: 'From', exact: true });
  const to = page.getByRole('combobox', { name: 'To', exact: true });
  const occurrence = page.getByRole('combobox', { name: 'Source reference', exact: true });
  await expect(from).toBeDisabled();
  await expect(occurrence).toHaveValue('');
  await occurrence.selectOption('0');
  await expect(from).toHaveValue('First');
  await expect(to).toHaveValue('Work');
  await from.selectOption('Third');
  await to.selectOption('Other');
  await page.getByRole('button', { name: 'Reconnect', exact: true }).click();
  await expect(page.getByText('Diagram updated', { exact: true })).toBeVisible();
  await elements.getByRole('button', { name: /^Write\b/ }).click();
  await page.getByRole('button', { name: 'Reconnect flow' }).click();
  await expect(from).toHaveValue('Work');
  await expect(to).toHaveValue('Second');
});

test('chooses the later source reference before reconnecting', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(fileURLToPath(new URL('./fixtures/data-associations.bpmn', import.meta.url)));
  await page.getByRole('complementary', { name: 'Diagram elements' }).getByRole('button', { name: /^Read\b/ }).click();
  await page.getByRole('button', { name: 'Reconnect flow' }).click();
  const occurrence = page.getByRole('combobox', { name: 'Source reference', exact: true });
  const from = page.getByRole('combobox', { name: 'From', exact: true });
  await occurrence.selectOption('1');
  await expect(from).toHaveValue('Second');
  await from.selectOption('Third');
  await page.getByRole('button', { name: 'Reconnect', exact: true }).click();
  await page.getByText('Source references', { exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: /^First$/ })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: /^Third$/ })).toBeVisible();
});
