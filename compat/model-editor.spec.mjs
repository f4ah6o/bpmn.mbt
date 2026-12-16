import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { validateSchema } from '../dist/bindings/schema.mjs';

test('edit BPMN model and verify undo/redo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit model', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'BPMN model', exact: true });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('combobox', { name: 'Child element', exact: true }).selectOption('message');
  await dialog.getByRole('button', { name: 'Add child', exact: true }).click();

  const newMessageGroup = dialog.getByRole('group', { name: 'New message', exact: true });
  await newMessageGroup.getByRole('textbox', { name: 'id', exact: true }).fill('NewMessage');

  await dialog.getByRole('button', { name: 'Save model', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Saved');

  await dialog.getByRole('button', { name: 'Close model', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
});

test('build a nested resource and repair a duplicate ID without losing the draft', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit model', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'BPMN model' });
  const button = name => dialog.getByRole('button', { name, exact: true });
  await dialog.getByLabel('Child element').selectOption('resource');
  await button('Add child').click();
  await dialog.getByLabel('name', { exact: true }).fill('Reviewer');
  await dialog.getByLabel('id', { exact: true }).fill('Intake');
  await dialog.getByLabel('Child element').selectOption('resourceParameter');
  await button('Add child').click();
  const nested = dialog.getByRole('group', { name: 'New resourceParameter' });
  await nested.getByLabel('name', { exact: true }).fill('Region');
  await nested.getByLabel('isRequired').selectOption('true');
  await button('Save model').click();
  await expect(dialog.getByRole('alert')).toContainText(/duplicate/i);
  await expect(nested.getByLabel('name', { exact: true })).toHaveValue('Region');
  await dialog.getByLabel('id', { exact: true }).first().fill('ReviewerResource');
  await button('Save model').click();
  await expect(dialog.getByRole('status')).toHaveText('Saved');
  await button('Rename ID').click();
  await dialog.getByLabel('New ID').fill('TeamResource');
  await button('Save model').click();
  await expect(dialog.getByRole('heading', { name: 'resource TeamResource' })).toBeVisible();
  await dialog.getByLabel('Find model elements').fill('Region');
  await dialog.getByRole('button', { name: /resourceParameter/ }).click();
  await expect(dialog.getByLabel('isRequired')).toHaveValue('true');
  await dialog.getByLabel('name', { exact: true }).fill('Department');
  await button('Save model').click();
  await expect(dialog.getByRole('status')).toHaveText('Saved');
  await button('Close model').click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Edit model', exact: true }).click();
  await expect(dialog.getByRole('button', { name: /resourceParameter Region/ })).toBeVisible();
});

test('move and remove anonymous siblings with undo and mixed text preservation', async ({ page }) => {
  await page.goto('/');
  const source = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
    <process id="Process"><documentation>A</documentation><documentation>B</documentation>
    <documentation><p xmlns="urn:rich">C</p></documentation><task id="Task"/></process></definitions>`;
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'docs.bpmn', mimeType: 'application/xml', buffer: Buffer.from(source) });
  await expect(page.getByRole('heading', { level: 1, name: 'docs', exact: true })).toBeVisible();
  const open = page.getByRole('button', { name: 'Edit model', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'BPMN model' });
  const docs = dialog.getByRole('button', { name: /documentation/ });
  await docs.nth(2).click();
  await expect(dialog.getByText('Mixed XML content is preserved.')).toBeVisible();
  await docs.nth(1).click();
  await expect(dialog.getByLabel('Text', { exact: true })).toHaveValue('B');
  await dialog.getByLabel('Text', { exact: true }).fill('Updated');
  await dialog.getByRole('button', { name: 'Save model' }).click();
  await dialog.getByRole('button', { name: 'Move earlier' }).click();
  await expect(docs.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('Text', { exact: true })).toHaveValue('Updated');
  page.once('dialog', prompt => prompt.accept());
  await dialog.getByRole('button', { name: 'Remove element' }).click();
  await expect(docs).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Close model' }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await open.click();
  await expect(docs).toHaveCount(3);
  await docs.first().click();
  await expect(dialog.getByLabel('Text', { exact: true })).toHaveValue('Updated');
});

test('add a typed expression to the selected event, export valid BPMN and reopen it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.stage-drawing [data-element="Received"]').first().click();
  await page.getByRole('button', { name: 'Edit model', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'BPMN model' });
  await expect(dialog.getByRole('heading', { name: 'startEvent Received' })).toBeVisible();
  await dialog.getByLabel('Child element').selectOption('timerEventDefinition');
  await dialog.getByRole('button', { name: 'Add child' }).click();
  await dialog.getByLabel('Child element').selectOption('timeCycle');
  await dialog.getByRole('button', { name: 'Add child' }).click();
  const cycle = dialog.getByRole('group', { name: 'New timeCycle' });
  await cycle.getByLabel('Schema type').selectOption('tFormalExpression');
  await cycle.getByLabel('language').fill('urn:iso8601');
  await cycle.getByLabel('Text', { exact: true }).fill('R3/PT1H');
  await dialog.getByRole('button', { name: 'Save model' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Saved');
  await dialog.getByRole('button', { name: /timeCycle/ }).click();
  await expect(dialog.getByLabel('language')).toHaveValue('urn:iso8601');
  await page.keyboard.press('Escape');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  const xml = await readFile(await (await pending).path(), 'utf8');
  expect(xml).toContain('R3/PT1H');
  expect((await validateSchema({ xml })).errors).toEqual([]);
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'timer.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('heading', { level: 1, name: 'timer', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit model', exact: true }).click();
  await dialog.getByRole('button', { name: /timeCycle/ }).click();
  await expect(dialog.getByLabel('Text', { exact: true })).toHaveValue('R3/PT1H');
});
