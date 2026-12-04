import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateBpmnWithJaxp } from './fixtures/validate-bpmn.mjs';

const xor = new URL('./engine-interchange/approval-xor.bpmn', import.meta.url);
const payment = new URL('./fixtures/compare-xor-order/before.bpmn', import.meta.url);
const schema = fileURLToPath(import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd'));
const formal = text => '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">' +
  text + '</bpmn:conditionExpression>';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const element = (page, name) => page.getByRole('complementary', { name: 'Diagram elements' })
  .getByRole('button', { name });
const condition = page => page.getByRole('textbox', { name: 'Condition expression', exact: true });

async function openXml(page, name, xml) {
  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible();
}

async function downloadXml(page, path) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'BPMN ↓').click()]);
  if (path) await download.saveAs(path);
  return readFile(path ?? await download.path(), 'utf8');
}

test('Modeler clears an imported formal condition and explicitly swaps the XOR default', async ({ page }, info) => {
  // The engine fixture uses qualified local references. Give both engines its
  // interoperable IDREF spelling while retaining the imported formal expression.
  const xml = (await readFile(xor, 'utf8')).replace(/Ref="local:/g, 'Ref="');
  await page.goto('/');
  await openXml(page, 'formal-xor-review', xml);
  const inputPath = info.outputPath('input.bpmn');
  const before = await downloadXml(page, inputPath);
  const existing = formal('${approved}');
  expect(before).toContain(existing);

  const chooseDefault = page.getByRole('combobox', { name: 'Outgoing sequence flow', exact: true });
  const toApproveOption = chooseDefault.getByRole('option', { name: 'ToApprove', exact: true });
  await element(page, /^Decision\b/).click();
  await expect(toApproveOption).toHaveCount(0);
  await element(page, /^ToApprove\b/).click();
  await expect(condition(page)).toHaveValue('${approved}');
  await condition(page).fill('');
  await button(page, 'Save condition expression').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const cleared = await downloadXml(page);
  expect(cleared).toBe(before.replace(existing, ''));

  await element(page, /^Decision\b/).click();
  await expect(toApproveOption).toHaveCount(1);
  await chooseDefault.selectOption('ToApprove');
  await button(page, 'Save default flow').click();
  const newDefault = await downloadXml(page);
  expect(newDefault).toBe(cleared.replace('default="ToRework"', 'default="ToApprove"'));

  await element(page, /^ToRework\b/).click();
  await expect(condition(page)).toHaveValue('');
  await condition(page).fill('${needsRework}');
  await button(page, 'Save condition expression').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const finalPath = info.outputPath('output.bpmn');
  const finalXml = await downloadXml(page, finalPath);
  const formerDefault = '<bpmn:sequenceFlow id="ToRework" sourceRef="Decision" targetRef="Rework"';
  const newCondition = '<bpmn:conditionExpression xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">' +
    '${needsRework}</bpmn:conditionExpression>';
  expect(newDefault).toContain(formerDefault + '/>');
  expect(finalXml).toBe(newDefault.replace(formerDefault + '/>',
    formerDefault + '>' + newCondition + '</bpmn:sequenceFlow>'));

  for (const checkpoint of [newDefault, cleared, before]) {
    await button(page, 'Undo').click();
    expect(await downloadXml(page)).toBe(checkpoint);
  }
  await expect(button(page, 'Undo')).toBeDisabled();
  for (const checkpoint of [cleared, newDefault, finalXml]) {
    await button(page, 'Redo').click();
    expect(await downloadXml(page)).toBe(checkpoint);
  }
  await expect(button(page, 'Redo')).toBeDisabled();

  await page.reload();
  await openXml(page, 'formal-xor-reopened', finalXml);
  await element(page, /^ToRework\b/).click();
  await expect(condition(page)).toHaveValue('${needsRework}');
  expect(await downloadXml(page)).toBe(finalXml);
  const unavailable = await validateBpmnWithJaxp(schema, inputPath, finalPath);
  if (unavailable) execFileSync('xmllint', ['--nonet', '--noout', '--schema', schema, inputPath, finalPath]);
});

test('Modeler preserves the other imported condition when clearing the payment route', async ({ page }) => {
  await page.goto('/');
  await openXml(page, 'formal-payment-review', await readFile(payment, 'utf8'));
  const before = await downloadXml(page);
  expect(before).toContain(formal('${aboveApprovalLimit}'));
  await element(page, /^ToPay\b/).click();
  await expect(condition(page)).toHaveValue('${invoiceVerified}');
  await condition(page).fill('');
  await button(page, 'Save condition expression').click();
  expect(await downloadXml(page)).toBe(before.replace(formal('${invoiceVerified}'), ''));
  await button(page, 'Undo').click();
  await expect(button(page, 'Undo')).toBeDisabled();
  expect(await downloadXml(page)).toBe(before);
});
