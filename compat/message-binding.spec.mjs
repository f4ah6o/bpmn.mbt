import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const fixture = fileURLToPath(new URL('./fixtures/message-binding.bpmn', import.meta.url));
const boundFixture = new URL('./fixtures/message-rebinding.bpmn', import.meta.url);
const waitId = 'WaitForNotification';

async function exportBpmn(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  return readFile(await (await pending).path(), 'utf8');
}

for (const mode of ['create', 'reuse']) {
  test(`bind a message from Properties (${mode}) and export through undo, redo and reload`, async ({ page }) => {
    await page.goto('/');
    const open = page.getByLabel('Open BPMN');
    await open.setInputFiles(fixture);
    await expect(page.getByRole('heading', { name: 'message-binding', exact: true })).toBeVisible();
    const original = await exportBpmn(page);
    const elements = page.getByRole('complementary', { name: 'Diagram elements' });
    const event = elements.getByRole('button', { name: /^Wait for notification/ });
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    const binding = inspector.getByText('Bind message', { exact: true });
    await event.click();
    await binding.press('Enter');

    const messageId = mode === 'create' ? 'Message' : 'Notification';
    if (mode === 'create') {
      await inspector.getByRole('textbox', { name: 'New message name' }).fill('Review & approve');
      await inspector.getByRole('button', { name: 'Create and bind message' }).press('Enter');
    } else {
      const choice = inspector.getByRole('combobox', { name: 'Existing message' });
      await expect(choice.getByRole('option', { name: 'Existing notification (Notification)' })).toHaveAttribute('value', messageId);
      await choice.selectOption(messageId);
      await inspector.getByRole('button', { name: 'Use existing message' }).press('Enter');
    }
    await expect(binding).toHaveCount(0);
    await expect(inspector.getByRole('heading', { name: 'Wait for notification' })).toBeFocused();
    const authored = await exportBpmn(page);
    expect(authored).toContain(`messageRef="${messageId}"`);
    const { model } = bpmn.parse(authored);
    const catchIndex = model.elements.findIndex(entry => entry.id === waitId);
    const definitions = model.elements.filter(entry => entry.parent === catchIndex);
    expect(definitions.map(entry => entry.type_name)).toEqual(['bpmn:MessageEventDefinition']);
    const ref = model.references.find(ref => ref.owner === model.elements.indexOf(definitions[0]) && ref.property === 'messageRef');
    const message = model.elements[ref.target];
    expect(message.id).toBe(messageId);
    expect(message.attributes.find(attr => attr.name === 'name').value)
      .toBe(mode === 'create' ? 'Review & approve' : 'Existing notification');
    const before = bpmn.parse(original);
    const after = bpmn.parse(authored);
    expect(bpmn.diffDetailed(before, after).geometry).toEqual([]);
    expect(bpmn.drawDetailed(after).drawing.edges).toEqual(bpmn.drawDetailed(before).drawing.edges);

    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect(undo).toBeDisabled();
    await expect(binding).toBeVisible();
    expect(await exportBpmn(page)).toBe(original);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await exportBpmn(page)).toBe(authored);
    await open.setInputFiles({ name: 'message-binding-reloaded.bpmn', mimeType: 'application/xml', buffer: Buffer.from(authored) });
    await expect(page.getByRole('heading', { name: 'message-binding-reloaded', exact: true })).toBeVisible();
    await event.click();
    await expect(binding).toHaveCount(0);
    expect(await exportBpmn(page)).toBe(authored);
  });

  test(`rebind a shared message in the Inspector (${mode})`, async ({ page }) => {
    const source = await readFile(boundFixture, 'utf8');
    await page.goto('/');
    const open = page.getByLabel('Open BPMN');
    const input = (name, xml) => ({ name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
    await open.setInputFiles(input('message-rebinding', mode === 'create'
      ? source.replace(/ *<bpmn:message id="Approval"[^\n]+\n/, '') : source));
    await expect(page.getByRole('heading', { name: 'message-rebinding', exact: true })).toBeVisible();
    const original = await exportBpmn(page);
    const elements = page.getByRole('complementary', { name: 'Diagram elements' });
    const event = elements.getByRole('button', { name: /^Wait for notification/ });
    const sibling = elements.getByRole('button', { name: /^Sibling catch/ });
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    const binding = inspector.getByText('Rebind message', { exact: true });
    const current = inspector.getByText('Current message Existing notification (Notification)', { exact: true });
    await event.click();
    await expect(current).toBeVisible();
    await binding.press('Enter');

    const alternatives = inspector.getByRole('combobox', { name: 'Existing message' });
    const [messageId, messageName] = mode === 'create'
      ? ['Message', 'Review & approve'] : ['Approval', 'Approval received'];
    if (mode === 'create') {
      await expect(alternatives).toHaveCount(0);
      await inspector.getByRole('textbox', { name: 'New message name' }).fill(messageName);
      await inspector.getByRole('button', { name: 'Create and rebind message' }).press('Enter');
    } else {
      await expect(alternatives.getByRole('option', { name: /Existing notification/ })).toHaveCount(0);
      await alternatives.selectOption(messageId);
      await inspector.getByRole('button', { name: 'Rebind to existing message' }).press('Enter');
    }
    await expect(inspector.getByRole('heading', { name: 'Wait for notification' })).toBeFocused();
    const rebound = inspector.getByText(`Current message ${messageName} (${messageId})`, { exact: true });
    await expect(rebound).toBeVisible();
    const authored = await exportBpmn(page);
    expect(authored).toContain(`id="WaitDefinition" messageRef="${messageId}"`);
    expect(authored).toContain('id="SiblingDefinition" messageRef="Notification"');
    expect(bpmn.diffDetailed(bpmn.parse(original), bpmn.parse(authored)).geometry).toEqual([]);
    await sibling.click();
    await expect(current).toBeVisible();
    await event.click();
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect(undo).toBeDisabled();
    await expect(current).toBeVisible();
    expect(await exportBpmn(page)).toBe(original);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(rebound).toBeVisible();
    expect(await exportBpmn(page)).toBe(authored);

    await open.setInputFiles(input('message-rebinding-reloaded', authored));
    await expect(page.getByRole('heading', { name: 'message-rebinding-reloaded', exact: true })).toBeVisible();
    await event.click();
    await expect(rebound).toBeVisible();
    expect(await exportBpmn(page)).toBe(authored);
  });
}

test('hide message controls for an unsupported mixed-definition catch', async ({ page }) => {
  const source = (await readFile(boundFixture, 'utf8')).replace('</bpmn:messageEventDefinition>',
    '</bpmn:messageEventDefinition><bpmn:timerEventDefinition/>');
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'unsupported-message-catch.bpmn', mimeType: 'application/xml', buffer: Buffer.from(source),
  });
  await page.getByRole('button', { name: /^Wait for notification/ }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector.getByRole('heading', { name: 'Wait for notification' })).toBeVisible();
  await expect(inspector.getByText('Rebind message', { exact: true })).toHaveCount(0);
  await expect(inspector.getByText('Bind message', { exact: true })).toHaveCount(0);
  await expect(inspector.getByRole('textbox', { name: 'New message name' })).toHaveCount(0);
});
