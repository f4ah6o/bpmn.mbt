import { expect, test } from '@playwright/test';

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

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const text = File.prototype.text;
    const heldReads = new Map();
    window.heldCompareReads = heldReads;
    File.prototype.text = function () {
      if (!this.name.startsWith('held-')) return text.call(this);
      return new Promise((resolve, reject) => heldReads.set(this.name, {
        release: () => text.call(this).then(resolve, reject),
        reject,
      }));
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
});

const inputFor = (page, side) => page.getByLabel(`${side} BPMN file`);

async function choose(page, side, file) {
  const input = inputFor(page, side);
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
  const warning = await alert.innerText();
  await settle(page, older);
  await expect(alert).toHaveText(warning);
  await expectPair(page, before, after);
  await expect(alert).toHaveText(warning);

  await choose(page, 'Before', diagram('replacement', 'Replacement review', 700));
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('after.bpmn', { exact: true })).toBeVisible();
});
