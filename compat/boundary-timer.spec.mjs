import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const draft = fileURLToPath(new URL('./engine-interchange/boundary-timer-draft.bpmn', import.meta.url));
const timerXml = /<bpmn:timerEventDefinition(?: xmlns:bpmn="[^"]+")?>\s*<bpmn:timeDuration(?: xmlns:bpmn="[^"]+")?>PT15M<\/bpmn:timeDuration>\s*<\/bpmn:timerEventDefinition>/g;

const element = (page, name) => page.getByRole('complementary', { name: 'Diagram elements', exact: true })
  .getByRole('button', { name, exact: true });
const boundaryItem = page => element(page, 'Boundary event Boundary Event');
const inspector = page => page.getByRole('complementary', { name: 'Inspector', exact: true });
const durationInput = page => inspector(page).getByRole('textbox', { name: 'Timer duration (minutes)', exact: true });
const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });
const upload = (page, name, file) => page.getByLabel('Open BPMN', { exact: true }).setInputFiles(
  typeof file === 'string' ? file : { name: name + '.bpmn', mimeType: 'application/xml', buffer: file },
);

async function open(page, name, file) {
  await page.goto('/');
  await expect(heading(page, 'Request intake')).toBeVisible();
  await upload(page, name, file);
  await expect(heading(page, name)).toBeVisible();
}

async function download(page, name = 'BPMN ↓') {
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.getByRole('button', { name, exact: true }).click(),
  ]);
  return readFile(await file.path());
}

async function placeBoundary(page) {
  await open(page, 'boundary-timer-draft', draft);
  await element(page, 'Review User Task').click();
  await expect(durationInput(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Boundary event', exact: true }).click();
  await expect(durationInput(page)).toBeVisible();
}

async function connectBoundary(page) {
  await page.getByText('Connect elements', { exact: true }).click();
  await page.getByRole('combobox', { name: 'From', exact: true }).selectOption('BoundaryEvent_1');
  await page.getByRole('combobox', { name: 'To', exact: true }).selectOption('Escalate');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
}

test('authors, reopens and updates an interrupting boundary timer', async ({ page, context }) => {
  await placeBoundary(page);
  const canvas = page.getByTestId('diagram').locator('svg');
  const review = canvas.locator('[data-element="Review"] rect').first();
  const boundary = canvas.locator('[data-element="BoundaryEvent_1"] ellipse').first();
  await expect(review).toBeVisible();
  await expect(boundary).toBeVisible();
  const bounds = node => {
    const { x, y, width, height } = node.getBBox();
    return { x, y, width, height };
  };
  const host = await review.evaluate(bounds);
  const event = await boundary.evaluate(bounds);
  const cx = event.x + event.width / 2;
  const cy = event.y + event.height / 2;
  expect(cx).toBeGreaterThan(host.x);
  expect(cx).toBeLessThan(host.x + host.width);
  expect(cy).toBeCloseTo(host.y + host.height);

  await connectBoundary(page);
  await expect(canvas.locator('[data-element="SequenceFlow_1"]')).toHaveCount(1);
  await boundaryItem(page).click();
  const before = await download(page);
  expect(before.toString()).toContain('attachedToRef="Review"');
  expect(before.toString()).not.toContain('<bpmn:timerEventDefinition');

  const minutes = durationInput(page);
  await minutes.fill('15');
  await minutes.press('Enter');
  await expect(page.getByRole('status', { name: '', exact: true })).toHaveText('Boundary timer added');
  await expect(minutes).toHaveValue('15');
  const after = await download(page);
  expect([...after.toString().matchAll(timerXml)]).toHaveLength(1);
  expect(after.toString().replace(timerXml, '')).toBe(before.toString());
  const interoperable = await download(page, 'Interoperable BPMN ↓');
  expect([...interoperable.toString().matchAll(timerXml)]).toHaveLength(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await download(page)).toEqual(before);
  await expect(minutes).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(await download(page)).toEqual(after);

  const reimport = await context.newPage();
  await open(reimport, 'authored-timer', after);
  await boundaryItem(reimport).click();
  const current = durationInput(reimport);
  const update = inspector(reimport).getByRole('button', { name: 'Update boundary timer', exact: true });
  const undo = reimport.getByRole('button', { name: 'Undo', exact: true });
  const redo = reimport.getByRole('button', { name: 'Redo', exact: true });
  await expect(current).toHaveValue('15');
  await expect(undo).toBeDisabled();
  expect(await download(reimport)).toEqual(after);

  await update.click();
  await expect(undo).toBeDisabled();
  await current.fill('030');
  await update.click();
  await expect(reimport.getByRole('alert')).toContainText('whole number of minutes');
  await expect(undo).toBeDisabled();
  expect(await download(reimport)).toEqual(after);
  await current.fill('30');
  await current.press('Enter');
  await expect(reimport.getByRole('status', { name: '', exact: true })).toHaveText('Boundary timer updated');
  await expect(current).toHaveValue('30');
  const updated = await download(reimport);
  expect(updated.toString()).toBe(after.toString().replace('>PT15M<', '>PT30M<'));
  const updatedInteroperable = await download(reimport, 'Interoperable BPMN ↓');
  expect(updatedInteroperable.toString()).toBe(interoperable.toString().replace('>PT15M<', '>PT30M<'));
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(current).toHaveValue('15');
  expect(await download(reimport)).toEqual(after);
  await redo.click();
  await expect(current).toHaveValue('30');
  expect(await download(reimport)).toEqual(updated);

  await upload(reimport, 'updated-timer', updatedInteroperable);
  await expect(heading(reimport, 'updated-timer')).toBeVisible();
  await boundaryItem(reimport).click();
  await expect(current).toHaveValue('30');
  await expect(undo).toBeDisabled();
  await current.fill('15');
  await update.click();
  await expect(current).toHaveValue('15');
  expect(await download(reimport, 'Interoperable BPMN ↓')).toEqual(interoperable);
  await reimport.getByRole('button', { name: 'Viewer', exact: true }).click();
  await boundaryItem(reimport).click();
  await expect(current).toHaveCount(0);
  await reimport.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(heading(reimport, 'Compare diagrams')).toBeVisible();
  await expect(current).toHaveCount(0);

  if (process.env.BOUNDARY_TIMER_BROWSER_XML) {
    await writeFile(process.env.BOUNDARY_TIMER_BROWSER_XML, interoperable);
  }
  if (process.env.BOUNDARY_TIMER_UPDATED_BROWSER_XML) {
    await writeFile(process.env.BOUNDARY_TIMER_UPDATED_BROWSER_XML, updatedInteroperable);
  }
});

test('keeps timer authoring in Modeler and rejects non-decimal minutes', async ({ page }) => {
  await placeBoundary(page);
  await connectBoundary(page);
  await boundaryItem(page).click();
  const before = await download(page);

  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await boundaryItem(page).click();
  const minutes = durationInput(page);
  await expect(minutes).toHaveCount(0);
  expect(await download(page)).toEqual(before);

  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(heading(page, 'Compare diagrams')).toBeVisible();
  await expect(minutes).toHaveCount(0);

  await page.getByRole('button', { name: 'Modeler', exact: true }).click();
  await boundaryItem(page).click();
  await minutes.fill('1e2');
  await inspector(page).getByRole('button', { name: 'Add boundary timer', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('whole number of minutes');
  expect(await download(page)).toEqual(before);
});

for (const [name, original, replacement] of [
  ['noninterrupting', 'attachedToRef="Review"', 'attachedToRef="Review" cancelActivity="false"'],
  ['numeric interrupting', 'attachedToRef="Review"', 'attachedToRef="Review" cancelActivity="1"'],
  ['padded interrupting', 'attachedToRef="Review"', 'attachedToRef="Review" cancelActivity=" true "'],
  ['ambiguous', 'id="Escalate"', 'id="Review"'],
  ['noncanonical duration', 'PT15M', 'PT0H15M'],
]) {
  test('hides timer authoring for the ' + name + ' boundary event', async ({ page }) => {
    await placeBoundary(page);
    await connectBoundary(page);
    if (original === 'PT15M') {
      await boundaryItem(page).click();
      await durationInput(page).fill('15');
      await inspector(page).getByRole('button', { name: 'Add boundary timer', exact: true }).click();
      await expect(durationInput(page)).toHaveValue('15');
    }
    const before = (await download(page)).toString();
    expect(before).toContain(original);
    await upload(page, name, Buffer.from(before.replace(original, replacement)));
    await expect(heading(page, name)).toBeVisible();
    const baseline = await download(page);
    const item = boundaryItem(page);
    await item.click();
    await expect(item).toHaveAttribute('aria-pressed', 'true');
    await expect(durationInput(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
    expect(await download(page)).toEqual(baseline);
  });
}
