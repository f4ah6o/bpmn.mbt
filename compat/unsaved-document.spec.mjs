import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const intake = fileURLToPath(new URL('./fixtures/intake.bpmn', import.meta.url));
const xml = await readFile(intake, 'utf8');
const fixture = (name, label = name) => ({
  name: name + '.bpmn',
  mimeType: 'application/xml',
  buffer: Buffer.from(xml.replace('name="Review request"', 'name="' + label + '"')),
});

const button = (page, name) => page.getByRole('button', { name, exact: true });
const title = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });
const review = (page, name) => page.getByRole('complementary', { name: 'Diagram elements' })
  .getByRole('button', { name: name + ' User Task', exact: true });
const open = (page, file) => page.getByLabel('Open BPMN').setInputFiles(file);
const create = page => button(page, 'New').click();

async function rename(page, from, to) {
  await review(page, from).click();
  await page.keyboard.press('F2');
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill(to);
  await name.press('Enter');
  await expect(review(page, to)).toBeVisible();
}

async function confirm(page, action, discard, trigger) {
  const pending = page.waitForEvent('dialog').then(async dialog => {
    const type = dialog.type();
    const message = dialog.message();
    if (discard) await dialog.accept();
    else await dialog.dismiss();
    expect(type).toBe('confirm');
    expect(message).toContain('OK to discard them and continue with ' + action);
    expect(message).toContain('Cancel to keep editing');
  });
  await Promise.all([pending, trigger()]);
}

async function download(page, label) {
  const pending = page.waitForEvent('download');
  await button(page, label).click();
  const file = await pending;
  return { name: file.suggestedFilename(), xml: await readFile(await file.path(), 'utf8') };
}

function observeReloadDialogs(page, discard) {
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type());
    if (discard) await dialog.accept();
    else await dialog.dismiss();
  });
  return dialogs;
}

async function expectHistory(page, canUndo, canRedo) {
  await expect(button(page, 'Undo')).toHaveJSProperty('disabled', !canUndo);
  await expect(button(page, 'Redo')).toHaveJSProperty('disabled', !canRedo);
}

async function editWithUndoAndRedo(page) {
  await rename(page, 'Review request', 'Draft');
  await rename(page, 'Draft', 'Second edit');
  await button(page, 'Undo').click();
  await expectDraft(page);
}

async function expectDraft(page) {
  await expect(review(page, 'Draft')).toHaveAttribute('aria-pressed', 'true');
  await expectHistory(page, true, true);
}

async function deferReads(page, names) {
  await page.addInitScript(names => {
    const arrayBuffer = File.prototype.arrayBuffer;
    window.pendingBpmnReads = new Map();
    File.prototype.arrayBuffer = function () {
      if (!names.includes(this.name)) return arrayBuffer.call(this);
      return new Promise((resolve, reject) => {
        window.pendingBpmnReads.set(this.name, () => arrayBuffer.call(this).then(resolve, reject));
      });
    };
  }, names.map(name => name + '.bpmn'));
}

async function startRead(page, name) {
  await open(page, fixture(name));
  await page.waitForFunction(name => window.pendingBpmnReads.has(name), name + '.bpmn');
}

async function finishRead(page, name) {
  await page.evaluate(async name => {
    const release = window.pendingBpmnReads.get(name);
    window.pendingBpmnReads.delete(name);
    await release();
    // Let the Open continuation and Preact render finish before asserting no replacement.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, name + '.bpmn');
}

test('New opens clean initial and new documents without a prompt', async ({ page }) => {
  await page.goto('/');
  await expect(title(page, 'Request intake')).toBeVisible();
  await review(page, 'Review request').click();
  await create(page);
  await expect(title(page, 'Untitled process')).toBeVisible();
  await expectHistory(page, false, false);
  await open(page, intake);
  await expect(title(page, 'intake')).toBeVisible();
});

test('New cancel retains the diagram and both history directions, and discard replaces it', async ({ page }) => {
  await page.goto('/');
  const original = await download(page, 'BPMN ↓');
  await editWithUndoAndRedo(page);

  await confirm(page, 'New', false, () => create(page));
  await expect(title(page, 'Request intake')).toBeVisible();
  await expectDraft(page);
  expect(await download(page, 'BPMN ↓')).toEqual({
    name: original.name,
    xml: original.xml.replace('name="Review request"', 'name="Draft"'),
  });
  await button(page, 'Redo').click();
  await expect(review(page, 'Second edit')).toHaveAttribute('aria-pressed', 'true');

  await confirm(page, 'New', true, () => create(page));
  await expect(title(page, 'Untitled process')).toBeVisible();
  await expect(page.getByText('Nothing selected', { exact: true })).toBeVisible();
  await expect(review(page, 'Draft')).toHaveCount(0);
  await expectHistory(page, false, false);
});

test('Open cancel retains the filename, selection and history and the same file can be chosen again', async ({ page }) => {
  await page.goto('/');
  await editWithUndoAndRedo(page);

  await confirm(page, 'Open', false, () => open(page, intake));
  await expect(title(page, 'Request intake')).toBeVisible();
  await expectDraft(page);
  await expect(page.getByLabel('Open BPMN')).toHaveValue('');

  await confirm(page, 'Open', true, () => open(page, intake));
  await expect(title(page, 'intake')).toBeVisible();
  await expect(review(page, 'Review request')).toHaveAttribute('aria-pressed', 'false');
  await expectHistory(page, false, false);

  await review(page, 'Review request').click();
  await open(page, intake);
  await expect(review(page, 'Review request')).toHaveAttribute('aria-pressed', 'false');
  await expect(title(page, 'intake')).toBeVisible();
});

test('ordinary BPMN download sets an XML checkpoint across Undo and Redo', async ({ page }) => {
  await page.goto('/');
  await open(page, intake);
  await expect(title(page, 'intake')).toBeVisible();
  await rename(page, 'Review request', 'Saved revision');
  const saved = await download(page, 'BPMN ↓');
  expect(saved.name).toBe('intake.bpmn');
  expect(saved.xml).toContain('name="Saved revision"');

  await button(page, 'Undo').click();
  await expectHistory(page, false, true);
  await confirm(page, 'New', false, () => create(page));
  await expect(review(page, 'Review request')).toHaveAttribute('aria-pressed', 'true');

  await button(page, 'Redo').click();
  await expectHistory(page, true, false);
  await rename(page, 'Saved revision', 'Later edit');
  await button(page, 'Undo').click();
  await expectHistory(page, true, true);
  await expect(review(page, 'Saved revision')).toBeVisible();
  await button(page, 'Redo').click();
  await confirm(page, 'Open', false, () => open(page, intake));
  await expect(review(page, 'Later edit')).toBeVisible();
  await button(page, 'Undo').click();
  await create(page);
  await expect(title(page, 'Untitled process')).toBeVisible();
});

test('cancelling a browser reload keeps the edited XML and working Undo', async ({ page }) => {
  await page.goto('/');
  const original = await download(page, 'BPMN ↓');
  await rename(page, 'Review request', 'Draft');
  await expectHistory(page, true, false);

  const dialogs = observeReloadDialogs(page, false);
  const pending = page.waitForEvent('dialog', { timeout: 5000 });
  // A cancelled reload never reaches a navigation commit.
  await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
  await pending;
  await expect(review(page, 'Draft')).toBeVisible();
  expect(await download(page, 'BPMN ↓')).toEqual({
    name: original.name,
    xml: original.xml.replace('name="Review request"', 'name="Draft"'),
  });
  await button(page, 'Undo').click();
  await expect(review(page, 'Review request')).toBeVisible();
  await expectHistory(page, false, true);
  expect(dialogs).toEqual(['beforeunload']);
});

test('accepting a browser reload from Compare discards the Modeler edit', async ({ page }) => {
  await page.goto('/');
  await rename(page, 'Review request', 'Draft');
  await button(page, 'Compare').click();
  await expect(button(page, 'Compare')).toHaveAttribute('aria-pressed', 'true');

  const dialogs = observeReloadDialogs(page, true);
  await page.reload();
  await expect(review(page, 'Review request')).toBeVisible();
  await expect(review(page, 'Draft')).toHaveCount(0);
  await expectHistory(page, false, false);
  expect(dialogs).toEqual(['beforeunload']);
});

for (const checkpoint of ['selection in an imported document', 'ordinary BPMN download', 'Undo to the saved XML']) {
  test('browser reload shows no warning after ' + checkpoint, async ({ page }) => {
    await page.goto('/');
    await open(page, intake);
    await expect(title(page, 'intake')).toBeVisible();
    if (checkpoint === 'selection in an imported document') {
      await review(page, 'Review request').click();
    } else {
      await rename(page, 'Review request', 'Saved revision');
      await download(page, 'BPMN ↓');
      if (checkpoint === 'Undo to the saved XML') {
        await rename(page, 'Saved revision', 'Later edit');
        await button(page, 'Undo').click();
        await expect(review(page, 'Saved revision')).toBeVisible();
        await expectHistory(page, true, true);
      }
    }

    const dialogs = observeReloadDialogs(page, true);
    await page.reload();
    await expect(title(page, 'Request intake')).toBeVisible();
    expect(dialogs).toEqual([]);
  });
}

for (const [label, extension] of [
  ['SVG ↓', '.svg'],
  ['Interoperable BPMN ↓', '.interoperable.bpmn'],
  ['Save BPMN with preview layout', '.preview-layout.bpmn'],
]) {
  test(label + ' leaves the Modeler draft dirty after downloading', async ({ page }) => {
    await page.goto('/');
    await open(page, intake);
    await expect(title(page, 'intake')).toBeVisible();
    await editWithUndoAndRedo(page);
    const file = await download(page, label);
    expect(file.name).toBe('intake' + extension);
    expect(file.xml).toContain('Draft');

    await confirm(page, 'New', false, () => create(page));
    await expect(title(page, 'intake')).toBeVisible();
    await expectDraft(page);

    const dialogs = observeReloadDialogs(page, true);
    await page.reload();
    await expect(title(page, 'Request intake')).toBeVisible();
    expect(dialogs).toEqual(['beforeunload']);
  });
}

test('Open checks edits made during a pending read, even after switching modes', async ({ page }) => {
  await deferReads(page, ['delayed']);
  await page.goto('/');
  await startRead(page, 'delayed');
  await expectHistory(page, false, false);
  await editWithUndoAndRedo(page);

  await button(page, 'Compare').click();
  await expect(button(page, 'Compare')).toHaveAttribute('aria-pressed', 'true');
  await confirm(page, 'Open', false, () => finishRead(page, 'delayed'));
  await expect(button(page, 'Compare')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Modeler').click();
  await expect(title(page, 'Request intake')).toBeVisible();
  await expectDraft(page);

  await button(page, 'Viewer').click();
  await startRead(page, 'delayed');
  await confirm(page, 'Open', true, () => finishRead(page, 'delayed'));
  await expect(button(page, 'Viewer')).toHaveAttribute('aria-pressed', 'true');
  await expect(title(page, 'delayed')).toBeVisible();
});

test('a clean Open from Compare shows the selected document in Viewer', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Compare').click();
  await open(page, intake);
  await expect(button(page, 'Viewer')).toHaveAttribute('aria-pressed', 'true');
  await expect(title(page, 'intake')).toBeVisible();
});

test('the newer Open wins when two reads finish out of order', async ({ page }) => {
  await deferReads(page, ['older', 'newer']);
  await page.goto('/');
  await startRead(page, 'older');
  await startRead(page, 'newer');
  await finishRead(page, 'newer');
  await expect(title(page, 'newer')).toBeVisible();
  await finishRead(page, 'older');
  await expect(title(page, 'newer')).toBeVisible();
  await expect(review(page, 'newer')).toBeVisible();
  await expectHistory(page, false, false);
});

for (const action of ['successful New', 'cancelled New', 'cancelled Open', 'closed file picker', 'invalid Open']) {
  test(action + ' retires an older pending Open', async ({ page }) => {
    await deferReads(page, ['older']);
    await page.goto('/');
    await startRead(page, 'older');
    await editWithUndoAndRedo(page);

    const unexpectedDialogs = [];
    const watchForDialogs = () => page.on('dialog', async dialog => {
      unexpectedDialogs.push(dialog.message());
      await dialog.dismiss();
    });
    if (action === 'successful New' || action === 'cancelled New') {
      await confirm(page, 'New', action === 'successful New', () => create(page));
      watchForDialogs();
    } else if (action === 'cancelled Open') {
      await confirm(page, 'Open', false, () => open(page, fixture('newer')));
      watchForDialogs();
    } else if (action === 'closed file picker') {
      watchForDialogs();
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByLabel('Open BPMN').click(),
      ]);
      await chooser.setFiles([]);
    } else {
      watchForDialogs();
      await open(page, fileURLToPath(new URL('./fixtures/invalid.bpmn', import.meta.url)));
      await expect(page.getByRole('alert')).toBeVisible();
    }
    await finishRead(page, 'older');
    expect(unexpectedDialogs).toEqual([]);

    if (action === 'successful New') {
      await expect(title(page, 'Untitled process')).toBeVisible();
      await expectHistory(page, false, false);
    } else {
      await expect(title(page, 'Request intake')).toBeVisible();
      await expectDraft(page);
    }
  });
}

for (const key of ['Enter', 'Space']) {
  test(`${key} opens the native file picker once and retires an older pending Open`, async ({ page }) => {
    await deferReads(page, ['older']);
    await page.goto('/');
    await startRead(page, 'older');
    await editWithUndoAndRedo(page);

    const picker = page.getByLabel('Open BPMN');
    await picker.evaluate(input => {
      input.addEventListener('change', () => { input.dataset.changed = 'true'; });
    });
    const unexpectedDialogs = [];
    page.on('dialog', async dialog => {
      unexpectedDialogs.push(dialog.message());
      await dialog.dismiss();
    });
    let chooserCount = 0;
    page.on('filechooser', () => { chooserCount++; });
    await button(page, 'New').focus();
    await page.keyboard.press('Tab');
    await expect(picker).toBeFocused();
    await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press(key)]);

    await finishRead(page, 'older');
    expect(chooserCount).toBe(1);
    expect(await picker.evaluate(input => ({ files: input.files.length, changed: input.dataset.changed })))
      .toEqual({ files: 0, changed: undefined });
    expect(unexpectedDialogs).toEqual([]);
    await expect(title(page, 'Request intake')).toBeVisible();
    await expectDraft(page);
  });
}

test('Open can replace a dirty diagram with valid XML that has recoverable BPMN errors', async ({ page }) => {
  await page.goto('/');
  await rename(page, 'Review request', 'Draft');
  const recoverable = { ...fixture('duplicate'), buffer: Buffer.from(xml.replace('id="Revise"', 'id="Review"')) };
  await confirm(page, 'Open', true, () => open(page, recoverable));
  await expect(title(page, 'duplicate')).toBeVisible();
  await expectHistory(page, false, false);
  await page.getByRole('button', { name: /^Lint \(/ }).click();
  await expect(page.getByText('Duplicate ID Review', { exact: true })).toBeVisible();
});
