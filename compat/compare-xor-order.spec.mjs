import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const fixture = name => new URL(`./fixtures/compare-xor-order/${name}.bpmn`, import.meta.url);
const before = await readFile(fixture('before'), 'utf8');
const after = await readFile(fixture('after'), 'utf8');

async function choose(page, side, name, xml) {
  await page.getByLabel(`${side} BPMN file`, { exact: true }).setInputFiles({
    name, mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

test('Compare shows conditional branch order and preserves the original XML diff', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await choose(page, 'Before', 'before.bpmn', before);
  await choose(page, 'After', 'after.bpmn', after);

  const counters = page.locator('.summary-item strong');
  const view = page.getByLabel('Difference view');
  await expect(counters).toHaveText(['0', '0', '1', '0']);
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).getByRole('cell')).toHaveText([
    'Decision', 'Conditional branch order', 'ToPay → ToEscalate', 'ToEscalate → ToPay',
  ]);

  await view.selectOption('geometry');
  await expect(page.getByText('No geometry changes.', { exact: true })).toBeVisible();

  await view.selectOption('xml');
  const xmlDiff = page.locator('pre.xml-diff');
  await expect(xmlDiff).toBeVisible();
  const lines = (await xmlDiff.textContent()).split('\n');
  expect(lines.some(line => line.startsWith('-') && line.includes('id="ToPay"'))).toBe(true);
  expect(lines.some(line => line.startsWith('+') && line.includes('id="ToEscalate"'))).toBe(true);
  const reconstruct = excluded => lines.filter(line => line[0] !== excluded).map(line => line.slice(1)).join('\n');
  expect(reconstruct('+')).toBe(before);
  expect(reconstruct('-')).toBe(after);

  await view.selectOption('semantic');
  await choose(page, 'After', 'whitespace-only.bpmn', before.replace(/^ +(?=<bpmn:)/gm, '  '));
  await expect(counters).toHaveText(['0', '0', '0', '0']);
  await expect(page.getByRole('heading', { name: 'Semantic changes' })).toHaveCount(0);

  const ordinaryReorder = before.replace(/(^    <bpmn:userTask id="Pay"[^\n]+)\n(^    <bpmn:userTask id="Escalate"[^\n]+)/m, '$2\n$1');
  expect(ordinaryReorder).not.toBe(before);
  await choose(page, 'After', 'task-order-only.bpmn', ordinaryReorder);
  await expect(counters).toHaveText(['0', '0', '0', '0']);
  await expect(page.getByRole('heading', { name: 'Semantic changes' })).toHaveCount(0);
});

test('Compare shows mixed XOR branch selection order without changing source', async ({ page }) => {
  const mixed = name => new URL(`./fixtures/compare-xor-mixed-order/${name}.bpmn`, import.meta.url);
  const left = await readFile(mixed('before'), 'utf8');
  const right = await readFile(mixed('after'), 'utf8');
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await choose(page, 'Before', 'conditional-first.bpmn', left);
  await choose(page, 'After', 'unconditional-first.bpmn', right);
  await expect(page.locator('.summary-item strong')).toHaveText(['0', '0', '1', '0']);
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).getByRole('cell')).toHaveText([
    'Decision', 'Branch selection order', 'ToPay → ToReview', 'ToReview → ToPay',
  ]);

  await page.getByLabel('Difference view').selectOption('xml');
  const lines = (await page.locator('pre.xml-diff').textContent()).split('\n');
  const reconstruct = excluded => lines
    .filter(line => line[0] !== excluded).map(line => line.slice(1)).join('\n');
  expect(reconstruct('+')).toBe(left);
  expect(reconstruct('-')).toBe(right);
});
