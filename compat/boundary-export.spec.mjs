import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { bpmn } from '../dist/bindings/js.mjs';
import { bareBoundaryExportReferences, boundaryExportSource } from './fixtures/boundary-export.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function upload(page, name, bytes) {
  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: bytes,
  });
}

async function open(page, name, bytes) {
  await upload(page, name, bytes);
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

async function download(page, label, filename, path) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, label).click()]);
  expect(file.suggestedFilename()).toBe(filename);
  if (path) await file.saveAs(path);
  return readFile(path ?? await file.path());
}

async function expectBoundaryTrace(page, tasks) {
  await button(page, 'Simulate').click();
  await button(page, 'Start simulation').click();
  await button(page, 'Step').click();
  const tokens = page.getByRole('combobox', { name: 'Token', exact: true }).locator('option');
  await expect(tokens).toHaveText(['2 · Review']);
  await page.getByRole('combobox', { name: 'Boundary timer', exact: true }).selectOption('0');
  await button(page, 'Trigger boundary timer').click();
  await expect(tokens).toHaveText(tasks);
}

const bothTasks = ['2 · Review', '3 · Escalate'];
const escalation = ['3 · Escalate'];

for (const [name, value, canonical, authoredTasks, exportedTasks] of [
  ['padded-false', ' false ', 'false', escalation, bothTasks],
  ['standard-0', '0', 'false', bothTasks, bothTasks],
  ['standard-1', '1', 'true', escalation, escalation],
]) {
  test('Workbench exports standard cancelActivity · ' + name, async ({ page }, info) => {
    const source = boundaryExportSource(value);
    const doc = bpmn.parse(source);
    const heading = page.getByRole('heading', { level: 1, name, exact: true });
    const ordinaryName = name + '.bpmn';
    const exportName = name + '.interoperable.bpmn';
    const previewName = name + '.preview-layout.bpmn';
    const before = Buffer.from(doc.xml);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Request intake', exact: true })).toBeVisible();
    await open(page, name, Buffer.from(source));

    const review = page.getByRole('complementary', { name: 'Diagram elements', exact: true })
      .getByRole('button', { name: 'Review User Task', exact: true });
    await review.click();
    await page.keyboard.press('F2');
    const editName = page.getByRole('textbox', { name: 'Name', exact: true });
    await editName.fill('Review draft');
    await editName.press('Enter');
    const undo = button(page, 'Undo');
    const redo = button(page, 'Redo');
    await undo.click();
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();

    const ordinary = await download(page, 'BPMN ↓', ordinaryName, info.outputPath(ordinaryName));
    expect(ordinary).toEqual(before);
    const exported = await download(page, 'Interoperable BPMN ↓', exportName, info.outputPath(exportName));
    const expected = bareBoundaryExportReferences(doc.xml)
      .replace(`cancelActivity="${value}"`, `cancelActivity="${canonical}"`);
    expect(exported).toEqual(Buffer.from(expected));
    const preview = await download(page, 'Save BPMN with preview layout', previewName, info.outputPath(previewName));
    expect(preview).toEqual(Buffer.from(bareBoundaryExportReferences(bpmn.layout(doc).xml)));
    expect(bpmn.parse(preview.toString()).diagramIds).toHaveLength(1);

    expect(await download(page, 'BPMN ↓', ordinaryName)).toEqual(ordinary);
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();
    await redo.click();
    expect((await download(page, 'BPMN ↓', ordinaryName)).toString()).toContain('name="Review draft"');
    await undo.click();
    expect(await download(page, 'BPMN ↓', ordinaryName)).toEqual(before);
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();
    await expect(heading).toBeVisible();
    await expectBoundaryTrace(page, authoredTasks);

    await open(page, name + '-reopened', exported);
    expect(await download(page, 'BPMN ↓', name + '-reopened.bpmn')).toEqual(exported);
    await expectBoundaryTrace(page, exportedTasks);
  });
}

test('Workbench rejects DTD input and retains the previous export', async ({ page }) => {
  const name = 'boundary-without-dtd';
  const source = boundaryExportSource('0');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Request intake', exact: true })).toBeVisible();
  await open(page, name, Buffer.from(source));
  const before = await download(page, 'BPMN ↓', name + '.bpmn');
  const exported = await download(page, 'Interoperable BPMN ↓', name + '.interoperable.bpmn');
  const withDtd = source.replace('<bpmn:definitions', '<!DOCTYPE bpmn:definitions>\n<bpmn:definitions');
  await upload(page, 'boundary-with-dtd', Buffer.from(withDtd));
  await expect(page.getByRole('alert')).toContainText('DTD declarations are prohibited');
  expect(await download(page, 'BPMN ↓', name + '.bpmn')).toEqual(before);
  expect(await download(page, 'Interoperable BPMN ↓', name + '.interoperable.bpmn')).toEqual(exported);
});
