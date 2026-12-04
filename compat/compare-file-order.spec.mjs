import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const diagram = (name, title, x) => ({
  name: `${name}.bpmn`, title, x,
  xml: `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    targetNamespace="urn:compare-file-order">
    <process id="Process"><task id="Review" name="${title}"/></process>
    <di:BPMNDiagram id="Diagram"><di:BPMNPlane id="Plane" bpmnElement="Process">
      <di:BPMNShape id="ReviewShape" bpmnElement="Review"><dc:Bounds x="${x}" y="30" width="120" height="80"/></di:BPMNShape>
    </di:BPMNPlane></di:BPMNDiagram>
  </definitions>`,
});
const malformed = name => ({ name: `${name}.bpmn`, xml: '<broken' });
const before = diagram('before', 'Before review', 200);
const after = diagram('after', 'After review', 300);
const older = diagram('held-older', 'Older review', 400);
const latest = diagram('held-latest', 'Latest review', 500);
const parallel = diagram('held-parallel', 'Parallel review', 600);
const invalidXml = await readFile(new URL('./fixtures/invalid.bpmn', import.meta.url), 'utf8');
const unreadable = 'Could not read selected file';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const arrayBuffer = File.prototype.arrayBuffer;
    const heldReads = new Map();
    window.heldCompareReads = heldReads;
    File.prototype.arrayBuffer = function () {
      if (!this.name.startsWith('held-')) return arrayBuffer.call(this);
      return new Promise((resolve, reject) => heldReads.set(this.name, {
        release: () => arrayBuffer.call(this).then(resolve, reject),
        reject,
      }));
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
});

const inputFor = (page, picker) => page.getByLabel(
  picker === 'Open' ? 'Open BPMN' : `${picker} BPMN file`, { exact: true },
);

async function choose(page, picker, file) {
  const input = inputFor(page, picker);
  await input.setInputFiles({ name: file.name, mimeType: 'application/xml', buffer: Buffer.from(file.xml) });
  if (file.name.startsWith('held-')) {
    await page.waitForFunction(name => window.heldCompareReads.has(name), file.name);
    await expect(input).toHaveValue('');
  }
}

async function settle(page, file, readError) {
  await page.evaluate(async ({ name, readError }) => {
    const read = window.heldCompareReads.get(name);
    window.heldCompareReads.delete(name);
    if (readError) read.reject(new DOMException(readError, 'NotReadableError'));
    else await read.release();
    // Let the change handler and the resulting render finish before asserting stale effects.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { name: file.name, readError });
}

async function expectPair(page, beforeFile, afterFile) {
  const view = page.getByLabel('Difference view');
  for (const file of [beforeFile, afterFile]) {
    await expect(page.getByText(file.name, { exact: true })).toBeVisible();
  }
  await view.selectOption('semantic');
  await expect(page.getByRole('heading', { name: 'Semantic changes' })).toBeVisible();
  const semanticRow = page.getByRole('row').filter({ hasText: `"${beforeFile.title}"` });
  await expect(semanticRow.getByRole('cell').nth(2)).toHaveText(`"${beforeFile.title}"`);
  await expect(semanticRow.getByRole('cell').nth(3)).toHaveText(`"${afterFile.title}"`);
  await view.selectOption('geometry');
  await expect(page.getByRole('heading', { name: 'Geometry changes' })).toBeVisible();
  const geometryRow = page.getByRole('row').filter({ hasText: `"x":${beforeFile.x}` });
  await expect(geometryRow.getByRole('cell').nth(3)).toContainText(`"x":${beforeFile.x}`);
  await expect(geometryRow.getByRole('cell').nth(4)).toContainText(`"x":${afterFile.x}`);
  await view.selectOption('xml');
  const xmlDiff = page.locator('pre.xml-diff');
  await expect(xmlDiff).toContainText(`name="${beforeFile.title}"`);
  await expect(xmlDiff).toContainText(`name="${afterFile.title}"`);
  await expect(xmlDiff).toContainText(`x="${beforeFile.x}"`);
  await expect(xmlDiff).toContainText(`x="${afterFile.x}"`);
  await expect(xmlDiff).not.toContainText(older.title);
}

for (const [side, other] of [['Before', 'After'], ['After', 'Before']]) {
  test(`Compare keeps the latest ${side} file while both sides read independently`, async ({ page }) => {
    await choose(page, 'Before', before);
    await choose(page, 'After', after);
    await expectPair(page, before, after);
    await choose(page, side, older);
    await choose(page, other, parallel);
    await choose(page, side, latest);
    await inputFor(page, side).dispatchEvent('change'); // The cleared input has no new selection.
    await settle(page, latest);
    await expect(page.getByText(latest.name, { exact: true })).toBeVisible();
    await expect(page.getByText((other === 'Before' ? before : after).name, { exact: true })).toBeVisible();
    await settle(page, parallel);
    await settle(page, older);
    await expect(page.getByLabel('Difference view')).toHaveValue('xml');
    await expectPair(page, ...(side === 'Before' ? [latest, parallel] : [parallel, latest]));
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

for (const [failure, readError] of [['malformed XML', undefined], ['read rejection', 'Synthetic read failure']]) {
  test(`Compare ignores stale ${failure} after a newer file succeeds`, async ({ page }) => {
    const invalid = malformed('held-invalid');
    await choose(page, 'Before', before);
    await choose(page, 'After', invalid);
    await choose(page, 'After', after);
    await expectPair(page, before, after);
    await settle(page, invalid, readError);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expectPair(page, before, after);
  });
}

test('Compare keeps the latest parse warning and accepted pair after an older valid read', async ({ page }) => {
  await choose(page, 'Before', before);
  await choose(page, 'After', after);
  await expectPair(page, before, after);
  await choose(page, 'After', older);
  await choose(page, 'After', malformed('latest-invalid'));
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('InvalidSyntax');
  const warning = await alert.textContent();
  await settle(page, older);
  expect(await alert.textContent()).toBe(warning);
  await expectPair(page, before, after);
  expect(await alert.textContent()).toBe(warning);

  await choose(page, 'Before', diagram('replacement', 'Replacement review', 700));
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('after.bpmn', { exact: true })).toBeVisible();
});

const modeButton = (page, mode) => page.getByRole('button', { name: mode, exact: true });
const dismissOpen = page => page.getByRole('button', { name: 'Dismiss error', exact: true });
const openAlert = page => page.getByRole('alert').filter({ has: dismissOpen(page) });
const sideAlert = page => page.getByRole('main').getByRole('alert');

for (const [view, readError, staleError] of [
  ['semantic', undefined, unreadable],
  ['geometry', unreadable, undefined],
  ['xml', undefined, unreadable],
]) {
  test(`Open failure preserves the Compare ${view} view and pair`, async ({ page }) => {
    await choose(page, 'Before', before);
    await choose(page, 'After', after);
    await expectPair(page, before, after);
    const viewPicker = page.getByLabel('Difference view');
    await viewPicker.selectOption(view);
    const diff = view === 'xml' ? page.locator('pre.xml-diff') : page.getByRole('table');
    await expect(diff).toBeVisible();
    const diffText = await diff.textContent();
    const stale = { name: 'held-stale-open.bpmn', xml: view === 'geometry' ? older.xml : invalidXml };
    const latest = { name: 'held-latest-open.bpmn', xml: invalidXml };
    await choose(page, 'Open', stale);
    await choose(page, 'Open', latest);
    await settle(page, latest, readError);

    const alert = openAlert(page);
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(readError ?? 'InvalidSyntax');
    await expect(page.getByRole('alert')).toHaveCount(1);
    const warning = await alert.textContent();
    await settle(page, stale, staleError);
    expect(await alert.textContent()).toBe(warning);
    await expect(modeButton(page, 'Compare')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(before.name, { exact: true })).toBeVisible();
    await expect(page.getByText(after.name, { exact: true })).toBeVisible();
    await expect(viewPicker).toHaveValue(view);
    expect(await diff.textContent()).toBe(diffText);

    await choose(page, 'Open', stale);
    await choose(page, 'Open', diagram('opened', 'Opened review', 200));
    await expect(modeButton(page, 'Viewer')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { level: 1, name: 'opened', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await settle(page, stale, staleError);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('Open and Compare file warnings clear independently', async ({ page }) => {
  await choose(page, 'Before', before);
  await choose(page, 'After', after);
  const topInvalid = { name: 'invalid-open.bpmn', xml: invalidXml };
  const alert = openAlert(page);
  const shared = sideAlert(page);
  await choose(page, 'Open', topInvalid);
  await expect(alert).toContainText('InvalidSyntax');
  for (const [acceptedSide, failedSide] of [['Before', 'After'], ['After', 'Before']]) {
    await choose(page, failedSide, malformed('invalid-side'));
    await expect(shared).toContainText('InvalidSyntax');
    await expect(page.getByRole('alert')).toHaveCount(2);
    const replacement = diagram(`replacement-${acceptedSide.toLowerCase()}`, 'Replacement review', 700);
    await choose(page, acceptedSide, replacement);
    await expect(page.getByText(replacement.name, { exact: true })).toBeVisible();
    await expect(shared).toHaveCount(0);
    await expect(alert).toContainText('InvalidSyntax');
  }

  await choose(page, 'After', malformed('invalid-side'));
  await expect(shared).toContainText('InvalidSyntax');
  await dismissOpen(page).click();
  await expect(alert).toHaveCount(0);
  await expect(shared).toContainText('InvalidSyntax');
  await expect(page.getByRole('alert')).toHaveCount(1);
});

test('Compare hides Modeler edit errors', async ({ page }) => {
  await modeButton(page, 'Modeler').click();
  await choose(page, 'Open', { ...before, xml: before.xml.replace('bpmnElement="Process"', 'bpmnElement="Missing"') });
  await expect(page.getByRole('heading', { level: 1, name: 'before', exact: true })).toBeVisible();
  await page.getByRole('complementary', { name: 'Diagram elements' }).getByRole('button', { name: 'Task', exact: true }).click();
  const alert = page.getByRole('alert');
  const editError = 'Select a compatible process, subprocess or collaboration.';
  await expect(alert).toContainText(editError);
  await modeButton(page, 'Compare').click();
  await expect(page.getByRole('heading', { name: 'Compare diagrams', exact: true })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await modeButton(page, 'Modeler').click();
  await expect(alert).toContainText(editError);
});
