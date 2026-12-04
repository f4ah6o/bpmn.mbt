import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

function source(value, typed) {
  const tag = typed ? 'di:DiagramElement' : 'd:BPMNShape';
  const type = typed ? ' xsi:type="d:BPMNShape"' : '';
  const expanded = value === null ? '' : ` isExpanded="${value}"`;
  return `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  targetNamespace="urn:compare-expansion">
  <process id="P"><subProcess id="S"><task id="T"/></subProcess></process>
  <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
    <${tag}${type} id="S_di" bpmnElement="S"${expanded}><dc:Bounds x="30" y="30" width="240" height="160"/></${tag}>
    <d:BPMNShape id="T_di" bpmnElement="T"><dc:Bounds x="80" y="70" width="100" height="80"/></d:BPMNShape>
  </d:BPMNPlane></d:BPMNDiagram>
  <d:BPMNDiagram id="Other"><d:BPMNPlane bpmnElement="P">
    <d:BPMNShape id="S_other" bpmnElement="S" isExpanded="true"><dc:Bounds x="300" y="30" width="240" height="160"/></d:BPMNShape>
  </d:BPMNPlane></d:BPMNDiagram>
</definitions>
`;
}

async function choose(page, label, name, xml) {
  await page.getByLabel(label, { exact: true }).setInputFiles({
    name: `${name}.bpmn`, mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
}

async function expectComparison(page, before, after, index, values) {
  await choose(page, 'Before BPMN file', `before-${index}`, before);
  await choose(page, 'After BPMN file', `after-${index}`, after);
  await expect(page.getByText(`before-${index}.bpmn`, { exact: true })).toBeVisible();
  await expect(page.getByText(`after-${index}.bpmn`, { exact: true })).toBeVisible();
  await expect(page.locator('.summary-item strong')).toHaveText(['0', '0', '0', values ? '1' : '0']);

  const view = page.getByLabel('Difference view');
  await view.selectOption('geometry');
  if (values) {
    const rows = page.getByRole('table').getByRole('row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1).getByRole('cell')).toHaveText([
      'SD', 'S_dibpmndi:BPMNShape', 'isExpanded', ...values,
    ]);
  } else {
    await expect(page.getByText('No geometry changes.', { exact: true })).toBeVisible();
  }

  await view.selectOption('xml');
  const diff = page.locator('pre.xml-diff');
  await expect(diff).toBeVisible();
  const lines = (await diff.textContent()).split('\n');
  for (const [prefix, xml] of [['-', before], ['+', after]]) {
    const shapeLine = xml.split('\n').find(line => line.includes('id="S_di"'));
    expect(lines).toContain(prefix + shapeLine);
  }
  const reconstruct = excluded => lines.filter(line => line[0] !== excluded).map(line => line.slice(1)).join('\n');
  expect(reconstruct('+')).toBe(before);
  expect(reconstruct('-')).toBe(after);
}

for (const [kind, typed, plain] of [['direct', false, 'true'], ['typed', true, '1']]) {
  test(`${kind} subprocess expansion agrees between Viewer and Compare`, async ({ page }) => {
    const padded = ` &#9;${plain}&#10;&#13; `;
    await page.goto('/');
    await page.getByRole('button', { name: 'Viewer', exact: true }).click();
    const shape = page.locator('svg [data-element="S"][data-di-key="S_di"]');
    const marker = shape.locator('[data-marker="collapsed"]');
    for (const [name, value, collapsed] of [
      ['collapsed', 'false', 1], ['expanded', padded, 0], ['non-XML-space', '&#160;true', 1],
    ]) {
      await choose(page, 'Open BPMN', name, source(value, typed));
      await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
      await expect(shape).toBeVisible();
      await expect(marker).toHaveCount(collapsed);
      if (name === 'expanded') {
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
        const file = await downloaded;
        expect(file.suggestedFilename()).toBe('expanded.bpmn');
        expect(await readFile(await file.path(), 'utf8')).toContain(`isExpanded="${padded}"`);
      }
    }

    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    const pairs = [
      ['false', padded, ['false', 'true']],
      [plain, padded, null],
      ['false', ' &#9;0&#10;&#13; ', null],
      [null, 'false', ['null', 'false']],
    ];
    for (const [index, [before, after, values]] of pairs.entries()) {
      await expectComparison(page, source(before, typed), source(after, typed), index, values);
    }
  });
}
