import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BpmnModdle } from 'bpmn-moddle';
import { validateBpmnWithJaxp } from './fixtures/validate-bpmn.mjs';
import {
  documentation, editedInstructions, escapedInstructions, intake,
  qualifiedHtml, withReviewDocumentation, workInstructions,
} from './fixtures/user-task-documentation.mjs';

const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
const button = (within, name) => within.getByRole('button', { name, exact: true });
const inspector = page => page.getByRole('complementary', { name: 'Inspector' });
const elements = page => page.getByRole('complementary', { name: 'Diagram elements' });
const instructions = page => inspector(page).getByRole('textbox', { name: 'Work instructions', exact: true });
const save = page => button(inspector(page), 'Save work instructions');

async function openXml(page, name, xml) {
  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();
}

async function downloadXml(page, path) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  const download = await pending;
  if (path) await download.saveAs(path);
  return readFile(path ?? await download.path(), 'utf8');
}

test('User Task work instructions save explicitly, undo, redo and reopen in Chromium', async ({ page }, info) => {
  await page.goto('/');
  await openXml(page, 'intake-input', intake);
  const inputPath = info.outputPath('intake-input.bpmn');
  const before = await downloadXml(page, inputPath);
  const undo = button(page, 'Undo');
  const redo = button(page, 'Redo');
  const selectReview = () => button(elements(page), 'Review request User Task').click();

  await selectReview();
  const field = instructions(page);
  await expect(field.and(inspector(page).locator('textarea'))).toBeVisible();
  await expect(field).toHaveValue('');
  await save(page).click();
  await expect(undo).toBeDisabled();
  await field.fill(workInstructions.split('\n')[0]);
  await field.press('End');
  await field.press('Enter');
  await expect(field).toHaveValue(workInstructions.split('\n')[0] + '\n');
  await field.fill(workInstructions);
  await field.press('Tab');
  await expect(field).toHaveValue(workInstructions);
  await expect(undo).toBeDisabled();
  expect(await downloadXml(page)).toBe(before);

  await save(page).click();
  await expect(field).toHaveValue(workInstructions);
  const addedPath = info.outputPath('intake-added.bpmn');
  const added = await downloadXml(page, addedPath);
  expect(added).toBe(before.replace('<!-- keep task comment -->',
    '<!-- keep task comment -->' + documentation(workInstructions)));
  await save(page).click();
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(field).toHaveValue('');
  expect(await downloadXml(page)).toBe(before);
  await redo.click();
  await expect(redo).toBeDisabled();
  await expect(field).toHaveValue(workInstructions);
  expect(await downloadXml(page)).toBe(added);

  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles(addedPath);
  await expect(page.getByRole('heading', { name: 'intake-added', level: 1, exact: true })).toBeVisible();
  await selectReview();
  await expect(field).toHaveValue(workInstructions);
  await expect(undo).toBeDisabled();
  await field.fill(editedInstructions);
  await save(page).click();
  const updatedPath = info.outputPath('intake-updated.bpmn');
  const updated = await downloadXml(page, updatedPath);
  expect(updated).toBe(added.replace(documentation(workInstructions), documentation(escapedInstructions)));
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(field).toHaveValue(workInstructions);
  await redo.click();
  await expect(field).toHaveValue(editedInstructions);
  expect(await downloadXml(page)).toBe(updated);

  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles(updatedPath);
  await expect(page.getByRole('heading', { name: 'intake-updated', level: 1, exact: true })).toBeVisible();
  await selectReview();
  await expect(field).toHaveValue(editedInstructions);
  expect(await downloadXml(page)).toBe(updated);

  const paths = [inputPath, addedPath, updatedPath];
  const unavailable = await validateBpmnWithJaxp(schema, ...paths);
  if (unavailable) execFileSync('xmllint', ['--nonet', '--noout', '--schema', schema, ...paths]);
  const moddle = new BpmnModdle();
  for (const [xml, text] of [[before, undefined], [added, workInstructions], [updated, editedInstructions]]) {
    const { elementsById, warnings } = await moddle.fromXML(xml);
    expect(warnings).toEqual([]);
    const docs = elementsById.Review.get('documentation');
    expect(docs.map(doc => [doc.textFormat, doc.text])).toEqual(text === undefined ? [] : [['text/plain', text]]);
  }
});

test('User Task Inspector hides work instructions for HTML, qualified HTML, multiple and mixed XML documentation', async ({ page }) => {
  await page.goto('/');
  for (const [name, fragment] of [
    ['html-doc', '<bpmn:documentation textFormat="text/html">&lt;b&gt;HTML&lt;/b&gt;</bpmn:documentation>'],
    ['qualified-html-doc', qualifiedHtml],
    ['multiple-docs', documentation('One') + documentation('Two')],
    ['mixed-doc', documentation('A<ext:emphasis>nested</ext:emphasis>B')],
  ]) {
    await openXml(page, name, withReviewDocumentation(fragment));
    const before = await downloadXml(page);
    await button(elements(page), 'Review request User Task').click();
    await expect(instructions(page)).toHaveCount(0);
    await expect(save(page)).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(before).toContain(fragment);
    expect(await downloadXml(page)).toBe(before);
  }
});

test('Viewer shows saved User Task work instructions after switching from an unsaved Modeler draft', async ({ page }) => {
  const approved = 'Approved instructions';
  await page.goto('/');
  await openXml(page, 'intake-approved', withReviewDocumentation(documentation(approved)));
  const workspace = page.getByRole('navigation', { name: 'Workspace' });
  await button(workspace, 'Modeler').click();
  const before = await downloadXml(page);
  await button(elements(page), 'Review request User Task').click();
  const field = instructions(page);
  await expect(field).toHaveValue(approved);
  await field.fill('UNSAVED instructions');
  await expect(field).toHaveValue('UNSAVED instructions');

  await button(workspace, 'Viewer').click();
  await expect(button(workspace, 'Viewer')).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toBeVisible();
  await expect(field).not.toBeEditable();
  await expect(field).toHaveValue(approved);
  await expect(save(page)).toHaveCount(0);
  expect(await downloadXml(page)).toBe(before);

  await button(workspace, 'Modeler').click();
  await expect(field).toHaveValue(approved);
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(button(page, 'Redo')).toBeDisabled();
});
