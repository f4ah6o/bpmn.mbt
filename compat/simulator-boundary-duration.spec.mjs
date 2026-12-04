import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tokens = page => page.getByRole('combobox', { name: 'Token', exact: true });
const timer = page => page.getByRole('combobox', { name: 'Boundary timer', exact: true });
const trace = page => page.getByRole('list', { name: 'Token transitions', exact: true }).getByRole('listitem');

async function openSimulation(page, suffix = '', transform = xml => xml) {
  const name = 'simulator-boundary-duration' + suffix;
  const fixture = new URL('./fixtures/' + name + '.bpmn', import.meta.url);
  await page.goto('/');
  await page.getByLabel('Open BPMN', { exact: true }).setInputFiles({
    name: name + '.bpmn',
    mimeType: 'application/xml',
    buffer: Buffer.from(transform(await readFile(fixture, 'utf8'))),
  });
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await button(page, 'Simulate').click();
  await button(page, 'Start simulation').click();
  await button(page, 'Step').click();
  await expect(tokens(page).locator('option')).toHaveText(['2 · Review']);
}

async function fire(page, host) {
  await expect(timer(page).locator('option')).toHaveText(['Choose an active timer', `Reminder · Review · ${host}`]);
  await timer(page).selectOption('0');
  await button(page, 'Trigger boundary timer').click();
}

async function downloadBpmn(page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'BPMN ↓').click(),
  ]);
  return readFile(await file.path(), 'utf8');
}

test('a task duration fires once, including after resetting the simulation', async ({ page }) => {
  await openSimulation(page);
  for (let run = 0; run < 2; run++) {
    await fire(page, 'Token 2');
    await expect(tokens(page).locator('option')).toHaveText(['2 · Review', '3 · Escalate']);
    await expect(timer(page)).toHaveCount(0);
    await expect(button(page, 'Trigger boundary timer')).toHaveCount(0);
    await expect(trace(page)).toHaveText(['start Start', 'flow Review', 'trigger-boundary Reminder', 'flow Escalate']);
    if (run === 0) {
      await button(page, 'Reset').click();
      await expect(tokens(page).locator('option')).toHaveText(['1 · Start']);
      await button(page, 'Step').click();
    }
  }
});

test('entering a subprocess preserves consumption for its activation', async ({ page }) => {
  await openSimulation(page, '-frame');
  await fire(page, 'Token 2');
  await tokens(page).selectOption('2');
  await button(page, 'Step').click();
  await expect(tokens(page).locator('option')).toHaveText(['3 · Escalate', '4 · SubStart']);
  await expect(timer(page)).toHaveCount(0);
  await expect(trace(page)).toHaveText([
    'start Start', 'flow Review', 'trigger-boundary Reminder', 'flow Escalate', 'enter-subprocess SubStart',
  ]);

  await button(page, 'Reset').click();
  await button(page, 'Step').click();
  await button(page, 'Step').click();
  await fire(page, 'Frame 3');
  await expect(tokens(page).locator('option')).toHaveText(['3 · SubStart', '4 · Escalate']);
  await expect(timer(page)).toHaveCount(0);
  await expect(trace(page)).toHaveText([
    'start Start', 'flow Review', 'enter-subprocess SubStart', 'trigger-boundary Reminder', 'flow Escalate',
  ]);
});

test('a foreign eventDefinitionRef attribute survives one-shot simulation', async ({ page }) => {
  await openSimulation(page, '', xml => xml
    .replace('<bpmn:definitions ', '<bpmn:definitions xmlns:v="urn:vendor" ')
    .replace('<bpmn:boundaryEvent ', '<bpmn:boundaryEvent v:eventDefinitionRef="custom-policy" '));
  const before = await downloadBpmn(page);
  expect(before).toContain('v:eventDefinitionRef="custom-policy"');
  await fire(page, 'Token 2');
  await expect(tokens(page).locator('option')).toHaveText(['2 · Review', '3 · Escalate']);
  await expect(timer(page)).toHaveCount(0);
  await expect(button(page, 'Trigger boundary timer')).toHaveCount(0);
  expect(await downloadBpmn(page)).toBe(before);
});

for (const [label, suffix, padded, host, active, timeout, normalSteps] of [
  ['task', '', ' false ', 'Token 2', '2 · Review', '3', 2],
  ['expanded subprocess', '-frame', '&#9;0&#10;&#13;', 'Frame 3', '3 · SubStart', '4', 4],
]) {
  test(`XML-padded cancelActivity preserves the ${label} path`, async ({ page }) => {
    await openSimulation(page, suffix, xml => xml.replace('cancelActivity="false"', `cancelActivity="${padded}"`));
    const before = await downloadBpmn(page);
    if (suffix) await button(page, 'Step').click();
    await fire(page, host);
    await expect(tokens(page).locator('option')).toHaveText([active, `${timeout} · Escalate`]);
    await expect(timer(page)).toHaveCount(0);
    await expect(button(page, 'Trigger boundary timer')).toHaveCount(0);

    await tokens(page).selectOption(timeout);
    await button(page, 'Step').click();
    await tokens(page).selectOption({ label: `${Number(timeout) + 1} · TimeoutEnd` });
    await button(page, 'Step').click();
    await expect(trace(page).last()).toHaveText('end TimeoutEnd');
    await expect(tokens(page).locator('option')).toHaveText([active]);
    for (let step = 0; step < normalSteps; step++) await button(page, 'Step').click();
    await expect(trace(page).last()).toHaveText('end NormalEnd');
    await expect(trace(page).filter({ hasText: /^cancel / })).toHaveCount(0);
    await expect(tokens(page)).toHaveCount(0);
    await expect(button(page, 'Step')).toBeDisabled();
    expect(await downloadBpmn(page)).toBe(before);
  });
}

test('a repeating cycle keeps its host available', async ({ page }) => {
  await openSimulation(page, '', xml => xml
    .replace('cancelActivity="false"', 'cancelActivity="&#9;0&#10;&#13;"')
    .replace('<bpmn:timeDuration>PT15M</bpmn:timeDuration>', '<bpmn:timeCycle>R2/PT15M</bpmn:timeCycle>'));
  await fire(page, 'Token 2');
  await fire(page, 'Token 2');
  await expect(tokens(page).locator('option')).toHaveText(['2 · Review', '3 · Escalate', '4 · Escalate']);
  await expect(trace(page).filter({ hasText: 'trigger-boundary Reminder' })).toHaveCount(2);
});

test('an interrupting duration cancels its host', async ({ page }) => {
  await openSimulation(page, '', xml => xml.replace('cancelActivity="false"', 'cancelActivity="true"'));
  await fire(page, 'Token 2');
  await expect(tokens(page).locator('option')).toHaveText(['3 · Escalate']);
  await expect(timer(page)).toHaveCount(0);
  await expect(trace(page)).toHaveText([
    'start Start', 'flow Review', 'cancel Review', 'trigger-boundary Reminder', 'flow Escalate',
  ]);
});
