import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const draft = new URL('./engine-interchange/approval-xor-draft.bpmn', import.meta.url);
const load = (page, name, xml) => page.getByLabel('Open BPMN').setInputFiles({
  name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
});

async function exportBpmn(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  return readFile(await (await pending).path(), 'utf8');
}

test('change and clear the default flow with the keyboard, undo and reimport', async ({ page }) => {
  const source = (await readFile(draft, 'utf8'))
    .replace('<bpmn:userTask id="Escalate"', '<bpmn:userTask id="Manual" name="Manual review"/><bpmn:userTask id="Escalate"')
    .replace('</bpmn:process>', '<bpmn:sequenceFlow id="ToManual" name="Manual fallback" sourceRef="Decision" targetRef="Manual"/></bpmn:process>');
  const original = bpmn.stringifyInteroperable(bpmn.layout(bpmn.parse(source)))
    .replace('id="Decision"', 'id="Decision" default="  ToManual  "')
    .replace('sourceRef="Decision" targetRef="Escalate"', 'sourceRef="  Decision  " targetRef="Escalate  "')
    .replace('sourceRef="Decision" targetRef="Manual"', 'sourceRef="  Decision  " targetRef="Manual  "');
  await page.goto('/');
  await load(page, 'gateway-default', original);
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const decision = elements.getByRole('button', { name: /^Approval decision/ });
  const current = inspector.getByText(/^Current default /);
  const choice = inspector.getByRole('combobox', { name: 'Outgoing sequence flow' });
  const clear = inspector.getByRole('button', { name: 'Clear default flow' });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  const slash = page.locator('.stage-drawing [data-kind="edge"] [marker-start="url(#default-flow)"]');
  const route = id => page.locator(`.stage-drawing [data-element="${id}"] polyline[marker-end]`);
  const expectSlash = id => expect(route(id)).toHaveAttribute('marker-start', 'url(#default-flow)');

  await decision.press('Enter');
  await expect(current).toHaveText('Current default Manual fallback (ToManual)');
  await expectSlash('ToManual');
  await expect(choice.getByRole('option')).toHaveText(['Choose a flow', 'Escalate & review (ToEscalate)']);
  const before = await exportBpmn(page);
  expect(before).toBe(original);
  const points = await route('ToEscalate').getAttribute('points');
  expect(points).toBeTruthy();

  await choice.press('ArrowDown');
  await expect(choice).toHaveValue('ToEscalate');
  await inspector.getByRole('button', { name: 'Save default flow' }).press('Enter');
  await expect(inspector.getByRole('heading', { name: 'Approval decision' })).toBeFocused();
  await expect(current).toHaveText('Current default Escalate & review (ToEscalate)');
  await expectSlash('ToEscalate');
  await expect(slash).toHaveCount(1);
  await expect(route('ToEscalate')).toHaveAttribute('points', points);
  const authored = await exportBpmn(page);
  expect(authored).toBe(before.replace('default="  ToManual  "', 'default="ToEscalate"'));

  await elements.getByRole('button', { name: /^Escalate & review/ }).click();
  await inspector.getByRole('button', { name: 'Reconnect flow' }).click();
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue('Decision');
  await expect(page.getByRole('combobox', { name: 'To', exact: true })).toHaveValue('Escalate');
  await decision.press('Enter');

  await clear.press('Enter');
  await expect(current).toHaveText('Current default None');
  await expect(slash).toHaveCount(0);
  await undo.press('Enter');
  await expectSlash('ToEscalate');
  await undo.press('Enter');
  await expectSlash('ToManual');
  expect(await exportBpmn(page)).toBe(before);
  await expect(undo).toBeDisabled();
  await redo.press('Enter');
  await expect(current).toHaveText('Current default Escalate & review (ToEscalate)');
  expect(await exportBpmn(page)).toBe(authored);

  await page.reload();
  await load(page, 'gateway-default-reloaded', authored);
  await decision.press('Enter');
  await expect(current).toHaveText('Current default Escalate & review (ToEscalate)');
  await expectSlash('ToEscalate');
  await expect(undo).toBeDisabled();
  await elements.getByRole('button', { name: /^Approve\b/ }).click();
  await expect(inspector.getByText('Default sequence flow', { exact: true })).toHaveCount(0);
});
