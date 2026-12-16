import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const growthFixture = await readFile(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8');

async function downloadXml(page) {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  return readFile(await (await downloaded).path(), 'utf8');
}

for (const [label, value, typed] of [
  ['literal true', 'true'],
  ['XML whitespace around true', ' &#9;true&#10;&#13; '],
  ['XML whitespace around one', '&#13;&#10;1&#9; '],
  ['DI DiagramElement with BPMNShape xsi:type', 'true', true],
]) {
  test('explicit subprocess growth keeps plain Move, routes, lane, and undo behavior · ' + label, async ({ page }) => {
    await page.goto('/');
    let xml = growthFixture.replace('id="S_di" bpmnElement="S" isExpanded="true"',
      `id="S_di" bpmnElement="S" isExpanded="${value}"`);
    if (typed) {
      xml = xml.replace(/<bpmndi:BPMNShape id="S_di"([^\n]*?)<\/bpmndi:BPMNShape>/,
        '<di:DiagramElement xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmndi:BPMNShape" id="S_di"$1</di:DiagramElement>');
    }
    await page.getByLabel('Open BPMN').setInputFiles({
      name: 'subprocess-growth.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
    });
    await expect(page.getByRole('heading', { name: 'subprocess-growth', exact: true })).toBeVisible();
    const before = await downloadXml(page);
    expect(before).toContain(`isExpanded="${value}"`);
    if (typed) expect(before).toContain('xsi:type="bpmndi:BPMNShape" id="S_di"');
    const stage = page.getByTestId('diagram');
    const subprocess = stage.locator('[data-element="S"]');
    const marker = subprocess.locator('[data-marker="collapsed"]');
    await page.getByRole('button', { name: 'Viewer', exact: true }).click();
    await expect(subprocess).toBeVisible();
    await expect(marker).toHaveCount(0);
    await page.getByRole('button', { name: 'Modeler', exact: true }).click();
    const list = page.getByRole('complementary', { name: 'Diagram elements' });
    await list.getByRole('button', { name: /^Move me/ }).click();
    await page.getByText('Size and position', { exact: true }).click();
    await expect(subprocess).toBeVisible();
    await expect(marker).toHaveCount(0);
    const outline = (id) => stage.locator(`[data-element="${id}"] rect`).first();
    const route = stage.locator('[data-element="UC"] polyline').first();
    await expect(route).toBeVisible();
    const routeBefore = await route.getAttribute('points');
    const x = page.getByRole('spinbutton', { name: 'X', exact: true });
    const y = page.getByRole('spinbutton', { name: 'Y', exact: true });
    await x.fill('290');
    await y.fill('240');
    await page.getByRole('button', { name: 'Move', exact: true }).press('Enter');
    await expect(page.getByRole('alert')).toContainText('original container representation');
    await expect(outline('A')).toHaveAttribute('x', '110');
    await expect(outline('S')).toHaveAttribute('width', '240');

    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeDisabled();

    await page.getByRole('button', { name: 'Move and expand subprocess', exact: true }).press('Enter');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(outline('S')).toHaveAttribute('width', '314');
    await expect(outline('S')).toHaveAttribute('height', '226');
    await expect(outline('A')).toHaveAttribute('x', '290');
    await expect(outline('A')).toHaveAttribute('y', '240');
    await expect(outline('Lane')).toHaveAttribute('width', '640');
    await expect(route).toHaveAttribute('points', routeBefore);

    const diagram = page.getByRole('combobox', { name: 'Diagram', exact: true });
    await diagram.selectOption('Alternate');
    await expect(outline('S')).toHaveAttribute('x', '700');
    await expect(outline('S')).toHaveAttribute('width', '240');
    await expect(outline('S')).toHaveAttribute('height', '190');
    await expect(outline('A')).toHaveAttribute('x', '730');
    await expect(outline('A')).toHaveAttribute('y', '120');
    await diagram.selectOption('D');
    await undo.click();
    await expect(outline('S')).toHaveAttribute('width', '240');
    await expect(outline('A')).toHaveAttribute('x', '110');
    await expect(undo).toBeDisabled();
    expect(await downloadXml(page)).toBe(before);
  });
}

test('explicit nested growth resizes both frames in one undo and redo', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(fileURLToPath(new URL('./fixtures/nested-subprocess-growth.bpmn', import.meta.url)));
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
