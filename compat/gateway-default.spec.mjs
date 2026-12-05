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
  await elements.getByRole('button', { name: /^Submitted\b/ }).click();
  await expect(inspector.getByText('Default sequence flow', { exact: true })).toHaveCount(0);
});

for (const importedCondition of ['', 'imported condition']) {
  test(importedCondition ? 'clear an imported condition and author after clearing the gateway default'
    : 'explain the locked condition and allow authoring after moving the default', async ({ page }) => {
    const defaultAttr = ' default=" &#9;local:ToEscalate&#13; "';
    const source = (await readFile(draft, 'utf8'))
      .replace('<bpmn:userTask id="Escalate"', '<bpmn:userTask id="Manual" name="Manual review"/><bpmn:userTask id="Escalate"')
      .replace('</bpmn:process>', '<bpmn:sequenceFlow id="ToManual" name="Manual fallback" sourceRef="Decision" targetRef="Manual"/></bpmn:process>');
    const layout = bpmn.layout(bpmn.parse(source)).xml;
    const flow = '<bpmn:sequenceFlow id="ToEscalate" name="Escalate &amp; review" sourceRef="local:Decision" targetRef="local:Escalate"/>';
    const withExpression = (text, attributes = '') => flow.replace('/>',
      '><bpmn:conditionExpression' + attributes + '>' + text + '</bpmn:conditionExpression></bpmn:sequenceFlow>');
    const before = layout.replace('id="Decision"', 'id="Decision"' + defaultAttr)
      .replace(flow, importedCondition ? withExpression(importedCondition) : flow);
    await page.goto('/');
    await load(page, 'default-condition', before);
    const elements = page.getByRole('complementary', { name: 'Diagram elements' });
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    const flowButton = elements.getByRole('button', { name: /^Escalate & review/ });
    const decision = elements.getByRole('button', { name: /^Approval decision/ });
    const expression = inspector.getByRole('textbox', { name: 'Condition expression' });
    const save = inspector.getByRole('button', { name: 'Save condition expression' });
    const clear = inspector.getByRole('button', { name: 'Clear condition expression' });
    const explanation = 'Change or clear the gateway’s default flow before adding or editing a condition.';

    await flowButton.click();
    await expect(expression).toHaveValue(importedCondition);
    await expect(inspector.getByText(explanation, { exact: true })).toBeVisible();
    await expect(expression).toHaveAccessibleDescription(explanation);
    await expect(expression).not.toBeEditable();
    await expect(save).toHaveCount(0);
    await expression.press('X');
    await expect(expression).toHaveValue(importedCondition);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    expect(await exportBpmn(page)).toBe(before);

    if (importedCondition) {
      await clear.press('Enter');
      await expect(inspector.getByRole('heading', { name: 'Escalate & review' })).toBeFocused();
      await expect(expression).toHaveValue('');
      await expect(expression).not.toBeEditable();
      expect(await exportBpmn(page)).toBe(before.replace(withExpression(importedCondition), flow));
    } else {
      await expect(clear).toHaveCount(0);
    }

    await decision.click();
    if (importedCondition) {
      await inspector.getByRole('button', { name: 'Clear default flow' }).click();
    } else {
      await inspector.getByRole('combobox', { name: 'Outgoing sequence flow' }).selectOption('ToManual');
      await inspector.getByRole('button', { name: 'Save default flow' }).click();
    }
    await flowButton.click();
    await expect(inspector.getByText(explanation, { exact: true })).toHaveCount(0);
    const authored = 'score > 2';
    await expression.fill(authored);
    await save.click();
    const exported = await exportBpmn(page);
    expect(exported).toBe(layout
      .replace('id="Decision"', 'id="Decision"' + (importedCondition ? '' : ' default="ToManual"'))
      .replace(flow, withExpression('score &gt; 2', ' xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"')));
    await page.reload();
    await load(page, 'default-condition-reimport', exported);
    await flowButton.click();
    await expect(expression).toHaveValue(authored);
    await expect(expression).toBeEditable();
    expect(await exportBpmn(page)).toBe(exported);
  });
}

test('warn about the earlier unconditional flow after clearing the default', async ({ page }) => {
  const xml = bpmn.layout(bpmn.parse(await readFile(draft, 'utf8'))).xml;
  await page.goto('/');
  await load(page, 'xor-branch-order', xml);
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const decision = elements.getByRole('button', { name: /^Approval decision/ });
  const edge = elements.getByRole('button', { name: /^Escalate & review/ });
  const properties = inspector.getByRole('button', { name: 'Properties', exact: true });
  const lint = inspector.getByRole('button', { name: /^Lint \(/ });
  const warning = inspector.getByRole('button', {
    name: 'This unconditional flow can run before a later conditional flow. Add a condition or set this flow as the default. ToEscalate',
  });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });

  await decision.press('Enter');
  await inspector.getByRole('combobox', { name: 'Outgoing sequence flow' }).selectOption('ToEscalate');
  await inspector.getByRole('button', { name: 'Save default flow' }).press('Enter');
  await lint.press('Enter');
  await expect(warning).toHaveCount(0);

  await properties.press('Enter');
  await inspector.getByRole('button', { name: 'Clear default flow' }).press('Enter');
  await lint.press('Enter');
  await expect(warning).toHaveClass('warning');
  expect(await exportBpmn(page)).toBe(xml);

  await warning.press('Enter');
  await expect(edge).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector.getByRole('heading', { name: 'Escalate & review', exact: true })).toBeFocused();

  await undo.press('Enter');
  await lint.press('Enter');
  await expect(warning).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).press('Enter');
  await expect(warning).toBeVisible();
  await warning.press('Enter');

  await inspector.getByRole('textbox', { name: 'Condition expression' }).fill('${!approved}');
  await inspector.getByRole('button', { name: 'Save condition expression' }).press('Enter');
  await lint.press('Enter');
  await expect(warning).toHaveCount(0);
  expect(await exportBpmn(page)).toContain('${!approved}');
  await undo.press('Enter');
  await expect(warning).toBeVisible();
  expect(await exportBpmn(page)).toBe(xml);
});
