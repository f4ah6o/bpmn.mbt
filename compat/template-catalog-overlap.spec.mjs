import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const fixture = (name) => fileURLToPath(new URL('./fixtures/' + name, import.meta.url));
const base = JSON.parse(await readFile(fixture('vendor-template.json'), 'utf8'));
const definition = (version, worker, id = base.id) => ({
  ...base,
  id,
  version,
  properties: base.properties.map((property, index) => index === 0 ? { ...property, value: worker } : property),
});

const loadPicker = 'Load template catalog';
const applyPicker = 'Apply template';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const notice = (page, message) => page.getByText(message, { exact: true });
const updates = (page) => page.getByRole('combobox', { name: 'Template update' });
const expectVersions = (page, versions) => expect(updates(page).getByRole('option')).toHaveText([
  'Choose a version', ...versions.map(version => 'Version ' + version),
]);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const text = File.prototype.text;
    const held = new Map();
    window.heldTemplateReads = held;
    File.prototype.text = function () {
      if (!this.name.startsWith('held-template-')) return text.call(this);
      return new Promise((resolve, reject) => held.set(this.name, () => text.call(this).then(resolve, reject)));
    };
  });
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(fixture('extensions.bpmn'));
  await page.getByRole('button', { name: /^Perform work/ }).click();
});

async function hold(page, picker, name, value) {
  const filename = 'held-template-' + name + '.json';
  const input = page.getByLabel(picker, { exact: true });
  await input.setInputFiles({ name: filename, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
  await page.waitForFunction(filename => window.heldTemplateReads.has(filename), filename);
  return filename;
}

async function release(page, filename) {
  await page.evaluate(async filename => {
    const finish = window.heldTemplateReads.get(filename);
    window.heldTemplateReads.delete(filename);
    await finish();
    // The same success notice may already be visible from the first file.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, filename);
}

async function applyBase(page) {
  await page.getByLabel(applyPicker, { exact: true }).setInputFiles(fixture('vendor-template.json'));
  await expect(notice(page, 'Template applied')).toBeVisible();
}

async function downloadBpmn(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

for (const first of [0, 1]) {
  test(`overlapping catalog files retain distinct and identical keys when file ${first + 1} finishes first`, async ({ page }) => {
    await applyBase(page);
    const appliedXml = await downloadBpmn(page);
    const shared = definition(4, 'synthetic-shared');
    const other = definition(2, 'synthetic-other-id', 'worker.other');
    const reads = [
      await hold(page, loadPicker, 'v2', [definition(2, 'synthetic-v2'), shared, other]),
      await hold(page, loadPicker, 'v3', [definition(3, 'synthetic-v3'), { name: shared.name, ...shared }]),
    ];
    await release(page, reads[first]);
    await expectVersions(page, [first + 2, 4]);
    expect(await downloadBpmn(page)).toBe(appliedXml);
    await button(page, 'Undo').click();
    const undoneXml = await downloadBpmn(page);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeEnabled();

    await release(page, reads[1 - first]);
    await expect(notice(page, 'Template catalog loaded')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await downloadBpmn(page)).toBe(undoneXml);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeEnabled();
    await button(page, 'Redo').click();
    expect(await downloadBpmn(page)).toBe(appliedXml);
    await expectVersions(page, [2, 3, 4]);

    const conflictingApply = await hold(page, applyPicker, 'other-conflict', { ...other, name: 'Different worker' });
    await release(page, conflictingApply);
    await expect(page.getByRole('alert')).toContainText('Conflicting template definition for worker.other version 2');
    expect(await downloadBpmn(page)).toBe(appliedXml);
  });

  test(`a final catalog entry conflicts and rejects the entire second completion (file ${first + 1} wins)`, async ({ page }) => {
    const originalXml = await downloadBpmn(page);
    await applyBase(page);
    const appliedXml = await downloadBpmn(page);
    const workers = ['synthetic-first-worker', 'synthetic-second-worker'];
    const reads = [];
    for (const [index, worker] of workers.entries()) {
      reads.push(await hold(page, loadPicker, worker, [definition(index + 3, worker), definition(2, worker)]));
    }
    await release(page, reads[first]);
    await expectVersions(page, [2, first + 3]);
    await release(page, reads[1 - first]);
    await expect(page.getByRole('alert')).toContainText('Conflicting template definition for worker.example version 2');
    await expectVersions(page, [2, first + 3]);
    expect(await downloadBpmn(page)).toBe(appliedXml);

    await updates(page).selectOption({ label: 'Version 2' });
    await button(page, 'Update template').click();
    await expect(notice(page, 'Template updated')).toBeVisible();
    const updatedXml = await downloadBpmn(page);
    expect(updatedXml).toContain('modelerTemplateVersion="2"');
    expect(updatedXml).toContain('type="' + workers[first] + '"');
    expect(updatedXml).not.toContain(workers[1 - first]);

    await button(page, 'Undo').click();
    expect(await downloadBpmn(page)).toBe(appliedXml);
    await expectVersions(page, [2, first + 3]);
    await button(page, 'Undo').click();
    expect(await downloadBpmn(page)).toBe(originalXml);
    await expect(button(page, 'Undo')).toBeDisabled();
    await button(page, 'Redo').click();
    await button(page, 'Redo').click();
    expect(await downloadBpmn(page)).toBe(updatedXml);
  });
}

for (const applyFirst of [true, false]) {
  test(`overlapping Apply and Load retain both registrations when ${applyFirst ? 'Apply' : 'Load'} finishes first`, async ({ page }) => {
    const originalXml = await downloadBpmn(page);
    const load = await hold(page, loadPicker, 'load', definition(2, 'synthetic-next-worker'));
    const apply = await hold(page, applyPicker, 'apply', base);
    if (applyFirst) {
      await release(page, apply);
      await expect(button(page, 'Remove template values')).toBeEnabled();
      const appliedXml = await downloadBpmn(page);
      await release(page, load);
      await expect(notice(page, 'Template catalog loaded')).toBeVisible();
      expect(await downloadBpmn(page)).toBe(appliedXml);
    } else {
      await release(page, load);
      await expect(notice(page, 'Template catalog loaded')).toBeVisible();
      expect(await downloadBpmn(page)).toBe(originalXml);
      await expect(button(page, 'Undo')).toBeDisabled();
      await release(page, apply);
      await expect(notice(page, 'Template applied')).toBeVisible();
    }
    await expect(button(page, 'Remove template values')).toBeEnabled();
    await expectVersions(page, [2]);
    await button(page, 'Undo').click();
    expect(await downloadBpmn(page)).toBe(originalXml);
    await expect(button(page, 'Undo')).toBeDisabled();
    await button(page, 'Redo').click();
    await expectVersions(page, [2]);
  });
}

test('a delayed Apply checks the catalog before editing', async ({ page }) => {
  const originalXml = await downloadBpmn(page);
  const apply = await hold(page, applyPicker, 'apply', base);
  const load = await hold(page, loadPicker, 'load', definition(1, 'synthetic-registered-worker'));
  await release(page, load);
  await expect(notice(page, 'Template catalog loaded')).toBeVisible();
  await release(page, apply);
  await expect(page.getByRole('alert')).toContainText('Conflicting template definition for worker.example version 1');
  expect(await downloadBpmn(page)).toBe(originalXml);
  await expect(button(page, 'Undo')).toBeDisabled();
});

test('a failed Apply leaves its key available for a later Load', async ({ page }) => {
  const originalXml = await downloadBpmn(page);
  await page.getByRole('button', { name: /^Started\b/ }).click();
  await page.getByLabel(applyPicker, { exact: true }).setInputFiles(fixture('vendor-template.json'));
  await expect(page.getByRole('alert')).toContainText('Template does not apply to the selected BPMN type');
  const load = await hold(page, loadPicker, 'load', definition(1, 'synthetic-registered-worker'));
  await release(page, load);
  await expect(notice(page, 'Template catalog loaded')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await downloadBpmn(page)).toBe(originalXml);
  await expect(button(page, 'Undo')).toBeDisabled();
});
