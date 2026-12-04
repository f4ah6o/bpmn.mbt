import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const base = JSON.parse(await readFile(new URL('./fixtures/vendor-template.json', import.meta.url), 'utf8'));
const button = (page, name) => page.getByRole('button', { name, exact: true });
const item = (page, name) => button(page.getByRole('complementary', { name: 'Diagram elements' }), name);
const serviceTask = page => item(page, 'Service task Service Task');
const status = page => page.locator('.canvas-footer').getByRole('status');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const text = File.prototype.text;
    const held = new Map();
    window.heldApplyReads = held;
    File.prototype.text = function () {
      if (!this.name.startsWith('held-apply-')) return text.call(this);
      return new Promise((resolve, reject) => held.set(this.name, {
        release: () => text.call(this).then(resolve, reject),
        reject,
      }));
    };
  });
  await page.goto('/');
  await button(page, 'New').click();
  await button(page, 'Service task').click();
  await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'true');
});

async function holdApply(page, name = 'first', template = base) {
  const filename = `held-apply-${name}.json`;
  await page.getByLabel('Apply template', { exact: true }).setInputFiles({
    name: filename, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(template)),
  });
  await page.waitForFunction(filename => window.heldApplyReads.has(filename), filename);
  return filename;
}

async function settle(page, filename, error) {
  await page.evaluate(async ({ filename, error }) => {
    const read = window.heldApplyReads.get(filename);
    window.heldApplyReads.delete(filename);
    if (error) read.reject(new DOMException(error, 'NotReadableError'));
    else await read.release();
    // Wait for the file handler and its UI updates before asserting no side effects.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { filename, error });
}

async function downloadBpmn(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

async function loadCatalog(page, template) {
  await page.getByLabel('Load template catalog', { exact: true }).setInputFiles({
    name: 'catalog.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(template)),
  });
  await expect(status(page)).toHaveText('Template catalog loaded');
  await expect(page.getByRole('alert')).toHaveCount(0);
}

async function confirmNavigation(page, action, accept, xml) {
  const opened = page.waitForEvent('dialog');
  page.once('dialog', dialog => accept ? dialog.accept() : dialog.dismiss());
  if (action === 'New') await button(page, 'New').click();
  else await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: 'Replacement.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  expect((await opened).message()).toContain(`continue with ${action}`);
}

function deliverBeforeRender(page, filename, keys, template = base) {
  return page.getByLabel('Apply template', { exact: true }).evaluate((input, { filename, keys, template }) => {
    const handled = keys.map(key => {
      const event = new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    });
    const inputStillConnected = input.isConnected;

    // Deliver the file to the existing input in the same task, before Preact renders the edits.
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(template)], filename, { type: 'application/json' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      handled,
      inputStillConnected,
      inputCleared: input.files.length === 0,
      readStarted: window.heldApplyReads.has(filename),
    };
  }, { filename, keys, template });
}

test('Apply from the previous input after deletion does not read or edit a recreated target', async ({ page }) => {
  const original = await downloadBpmn(page);
  const filename = 'held-apply-after-delete.json';
  const delivery = await deliverBeforeRender(page, filename, [{ key: 'Delete' }]);
  expect(delivery).toMatchObject({ handled: [true], inputStillConnected: true, inputCleared: true });
  await expect(serviceTask(page)).toHaveCount(0);
  const deleted = await downloadBpmn(page);
  expect(deleted).not.toContain('id="ServiceTask_1"');
  await button(page, 'Service task').click();
  await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'true');
  const recreated = await downloadBpmn(page);
  expect(recreated).toBe(original);

  // On the old implementation a read starts. Finish it after ID reuse to exercise the stale write.
  if (delivery.readStarted) await settle(page, filename);
  expect(await downloadBpmn(page)).toBe(recreated);
  await expect(status(page)).toHaveText('Service task added');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'true');
  expect(delivery.readStarted).toBe(false);
  await expect(button(page, 'Redo')).toBeDisabled();
  await button(page, 'Undo').click();
  expect(await downloadBpmn(page)).toBe(deleted);
  await button(page, 'Redo').click();
  expect(await downloadBpmn(page)).toBe(recreated);

  await loadCatalog(page, { ...base, name: 'Different definition at the same key' });
});

test('Delete and Undo in the same task invalidate the previous Apply input', async ({ page }) => {
  const original = await downloadBpmn(page);
  const filename = 'held-apply-after-delete-undo.json';
  const delivery = await deliverBeforeRender(page, filename, [{ key: 'Delete' }, { key: 'z', ctrlKey: true }]);
  expect(delivery).toMatchObject({ handled: [true, true], inputStillConnected: true, inputCleared: true });
  await expect(serviceTask(page)).toHaveCount(1);

  if (delivery.readStarted) await settle(page, filename);
  expect(await downloadBpmn(page)).toBe(original);
  await expect(status(page)).toHaveText('Edit undone');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(button(page, 'Redo')).toBeEnabled();
  expect(delivery.readStarted).toBe(false);

  const fresh = { ...base, name: 'Different definition at the same key' };
  await loadCatalog(page, fresh);
  await serviceTask(page).click();
  await settle(page, await holdApply(page, 'fresh-after-undo', fresh));
  await expect(status(page)).toHaveText('Template applied');
  const applied = await downloadBpmn(page);
  expect(applied).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_1"[^>]*modelerTemplate="worker\.example"/);
  expect(applied).toContain('type="new-worker"');
  await button(page, 'Undo').click();
  expect(await downloadBpmn(page)).toBe(original);
});

test('removing another target before render keeps the surviving Apply input current', async ({ page }) => {
  await page.getByLabel('Name', { exact: true }).fill('Surviving task');
  await button(page, 'Save name').click();
  const survivor = item(page, 'Surviving task Service Task');
  const original = await downloadBpmn(page);
  await button(page, 'Service task').click();
  await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'true');
  await survivor.click();
  await expect(survivor).toHaveAttribute('aria-pressed', 'true');

  const filename = 'held-apply-survivor-before-render.json';
  const delivery = await deliverBeforeRender(page, filename, [{ key: 'z', ctrlKey: true }]);
  expect(delivery).toEqual({ handled: [true], inputStillConnected: true, inputCleared: true, readStarted: true });
  await expect(serviceTask(page)).toHaveCount(0);
  expect(await downloadBpmn(page)).toBe(original);

  await settle(page, filename);
  await expect(status(page)).toHaveText('Template applied');
  expect(await downloadBpmn(page)).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_1"[^>]*modelerTemplate="worker\.example"/);
});

test('deleting one target invalidates only its pending Apply read', async ({ page }) => {
  await page.getByLabel('Name', { exact: true }).fill('Removed task');
  await button(page, 'Save name').click();
  const removed = item(page, 'Removed task Service Task');
  await expect(removed).toHaveAttribute('aria-pressed', 'true');
  const dropped = await holdApply(page, 'removed');

  await button(page, 'Service task').click();
  await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'true');
  const survivor = { ...base, id: 'surviving.worker' };
  const retained = await holdApply(page, 'surviving', survivor);
  const bothTargets = await downloadBpmn(page);
  expect(bothTargets).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_1"[^>]*name="Removed task"/);
  expect(bothTargets).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_2"[^>]*name="Service task"/);

  await removed.click();
  await page.keyboard.press('Delete');
  await expect(removed).toHaveCount(0);
  await button(page, 'Service task').click();
  const current = await downloadBpmn(page);
  expect(current).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_1"[^>]*name="Service task"/);
  await settle(page, dropped, 'Removed target could not read the file');
  await expect(status(page)).toHaveText('Service task added');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await downloadBpmn(page)).toBe(current);

  await settle(page, retained);
  await expect(status(page)).toHaveText('Template applied');
  await expect(page.getByRole('alert')).toHaveCount(0);
  const applied = await downloadBpmn(page);
  expect(applied).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_2"[^>]*modelerTemplate="surviving\.worker"/);
  expect(applied).not.toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_1"[^>]*modelerTemplate=/);
  await button(page, 'Undo').click();
  expect(await downloadBpmn(page)).toBe(current);
  await button(page, 'Redo').click();
  expect(await downloadBpmn(page)).toBe(applied);
});

for (const replacement of ['identical', 'distinct']) {
  test(`pending Apply ignores immediate ${replacement} recreation of its target`, async ({ page }) => {
    const original = await downloadBpmn(page);
    const pending = await holdApply(page);
    await serviceTask(page).click();
    await page.keyboard.press('Delete');
    await expect(serviceTask(page)).toHaveCount(0);
    const deleted = await downloadBpmn(page);
    await button(page, 'Service task').click();
    if (replacement === 'distinct') {
      const originalName = page.getByLabel('Name', { exact: true });
      await originalName.fill('Replacement task');
      await button(page, 'Save name').click();
    }
    const current = await downloadBpmn(page);
    expect(current).toContain('id="ServiceTask_1"');
    if (replacement === 'identical') expect(current).toBe(original);
    else expect(current).not.toBe(original);
    const selected = item(page, `${replacement === 'distinct' ? 'Replacement task' : 'Service task'} Service Task`);

    const notice = await status(page).textContent();
    await settle(page, pending);
    await expect(status(page)).toHaveText(notice);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(await downloadBpmn(page)).toBe(current);
    await expect(button(page, 'Redo')).toBeDisabled();
    await button(page, 'Undo').click();
    expect(await downloadBpmn(page)).toBe(replacement === 'identical' ? deleted : original);
    await button(page, 'Redo').click();
    expect(await downloadBpmn(page)).toBe(current);

    await loadCatalog(page, { ...base, name: 'Different definition at the same key' });
  });
}

for (const removal of ['Cut selection', 'Redo']) {
  test(`undoing removal by ${removal} keeps the old Apply stale and preserves Redo`, async ({ page }) => {
    const original = await downloadBpmn(page);
    if (removal === 'Redo') {
      await button(page, 'Cut selection').click();
      await button(page, 'Undo').click();
      await serviceTask(page).click();
    }
    const pending = await holdApply(page);
    await button(page, removal).click();
    await expect(serviceTask(page)).toHaveCount(0);
    const deleted = await downloadBpmn(page);
    await button(page, 'Undo').click();
    await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'false');
    await settle(page, pending);
    await expect(status(page)).toHaveText('Edit undone');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await downloadBpmn(page)).toBe(original);
    await button(page, 'Redo').click();
    expect(await downloadBpmn(page)).toBe(deleted);
  });
}

for (const action of ['New', 'Open']) {
  test(`${action} discards both successful and rejected reads from the replaced editor`, async ({ page }) => {
    const original = await downloadBpmn(page);
    const success = await holdApply(page);
    const rejection = await holdApply(page, 'unreadable');
    await button(page, 'Start event').click();
    await confirmNavigation(page, action, true, original);
    await expect(status(page)).toHaveText('Diagram opened');
    if (action === 'Open') await expect(serviceTask(page)).toHaveAttribute('aria-pressed', 'false');
    const current = await downloadBpmn(page);
    if (action === 'Open') expect(current).toBe(original);

    await settle(page, success);
    await settle(page, rejection, 'Stale unreadable template');
    await expect(status(page)).toHaveText('Diagram opened');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('.element-list [aria-pressed="true"]')).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await downloadBpmn(page)).toBe(current);
    await loadCatalog(page, { ...base, name: 'Different definition at the same key' });
  });
}

test('canceled navigation, selection changes, Viewer and a catalog load preserve a surviving target', async ({ page }) => {
  const original = await downloadBpmn(page);
  const pending = await holdApply(page);
  await page.getByLabel('Name', { exact: true }).fill('Retained task');
  await button(page, 'Save name').click();
  await button(page, 'Start event').click();
  const start = item(page, 'Start event Start Event');
  await expect(start).toHaveAttribute('aria-pressed', 'true');
  await confirmNavigation(page, 'New', false);
  await confirmNavigation(page, 'Open', false, original);
  await loadCatalog(page, { ...base, version: 2 });
  await button(page, 'Viewer').click();
  await settle(page, pending);
  await expect(status(page)).toHaveText('Template applied');
  await expect(start).toHaveAttribute('aria-pressed', 'true');
  const applied = await downloadBpmn(page);
  expect(applied).toMatch(/<bpmn:serviceTask\b[^>]*id="ServiceTask_1"[^>]*modelerTemplate="worker\.example"/);
  expect(applied).toContain('name="Retained task"');
  expect(applied).toContain('id="StartEvent_1"');

  await button(page, 'Modeler').click();
  await item(page, 'Retained task Service Task').click();
  await expect(page.getByRole('combobox', { name: 'Template update' }).getByRole('option')).toHaveText([
    'Choose a version', 'Version 2',
  ]);
  const unreadable = await holdApply(page, 'unreadable');
  await settle(page, unreadable, 'Current unreadable template');
  await expect(page.getByRole('alert')).toContainText('Current unreadable template');
  expect(await downloadBpmn(page)).toBe(applied);
});
