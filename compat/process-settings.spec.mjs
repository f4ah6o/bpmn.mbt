import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const draft = await readFile(new URL('./engine-interchange/fixture.bpmn', import.meta.url), 'utf8');
const authored = bpmn.layout(bpmn.parse(draft)).xml;
const activeDiagram = 'InterchangeProcess_diagram';
const activePlane = 'InterchangeProcess_plane';
const activeProcess = 'InterchangeProcess';
const sibling = '<bpmn:process id="Sibling" name="Sibling process" isExecutable="true"/>';
const rootRef = `bpmnElement="${activeProcess}"`;
const end = '</bpmn:definitions>';
const local = 'urn:bpmn-mbt:interchange';
const di = 'http://www.omg.org/spec/BPMN/20100524/DI';
const diagram = (id, planes) => `<d:BPMNDiagram xmlns:d="${di}"${id ? ` id="${id}"` : ''}>${planes}</d:BPMNDiagram>`;
const plane = (ref, id = '') => `<d:BPMNPlane${id ? ` id="${id}"` : ''}${ref ? ` bpmnElement="${ref}"` : ''}/>`;

async function load(page, name, xml) {
  await page.getByLabel('Open BPMN').setInputFiles({ name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

async function exportBpmn(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  return readFile(await (await pending).path(), 'utf8');
}

const settings = page => page.getByRole('button', { name: 'Process settings', exact: true });
const executable = page => page.getByRole('combobox', { name: 'isExecutable', exact: true });
const save = page => page.getByRole('button', { name: 'Save isExecutable', exact: true });
const undo = page => page.getByRole('button', { name: 'Undo', exact: true });
const redo = page => page.getByRole('button', { name: 'Redo', exact: true });

test('open Process settings by keyboard, enable the process and reimport exact BPMN', async ({ page }) => {
  const source = bpmn.parse(authored.replace('<bpmn:process', sibling + '<bpmn:process')
    .replace(rootRef, `xmlns:scope="${local}" bpmnElement=" scope:${activeProcess} "`)).xml;
  const enabled = source.replace('isExecutable="false"', 'isExecutable="true"');
  await page.goto('/');
  await load(page, 'executable-draft', source);
  await expect(page.locator('.stage-drawing [data-element="Review"]')).toBeVisible();
  await expect(undo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(source);

  await page.getByRole('button', { name: /^Lint \(/ }).click();
  await page.getByLabel('Open BPMN').focus();
  await page.keyboard.press('Tab');
  await expect(settings(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const heading = page.getByRole('heading', { name: activeProcess, exact: true });
  await expect(heading).toBeFocused();
  await expect(executable(page).getByRole('option')).toHaveText(['Unspecified', 'Yes', 'No']);
  await expect(executable(page)).toHaveValue('false');
  await settings(page).press('Space');
  await expect(heading).toBeFocused();
  await expect(undo(page)).toBeDisabled();

  await page.keyboard.press('Delete');
  await expect(undo(page)).toBeDisabled();
  await executable(page).press('ArrowUp');
  await expect(executable(page)).toHaveValue('true');
  await save(page).press('Enter');
  await expect(heading).toBeFocused();
  await expect(undo(page)).toBeEnabled();
  const saved = await exportBpmn(page);
  expect(saved).toBe(enabled);

  await undo(page).press('Enter');
  await expect(executable(page)).toHaveValue('false');
  await expect(undo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(source);
  await redo(page).press('Enter');
  await expect(executable(page)).toHaveValue('true');
  await expect(redo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(saved);

  await page.reload();
  await load(page, 'executable-reimport', saved);
  await settings(page).press('Enter');
  await expect(heading).toBeFocused();
  await expect(executable(page)).toHaveValue('true');
  await expect(undo(page)).toBeDisabled();
  await executable(page).selectOption({ label: 'Unspecified' });
  await save(page).press('Enter');
  const cleared = enabled.replace(`id="${activeProcess}" isExecutable="true"`, `id="${activeProcess}"`);
  expect(await exportBpmn(page)).toBe(cleared);
  await expect(executable(page)).toHaveValue('');
  await undo(page).press('Enter');
  await expect(executable(page)).toHaveValue('true');
  await expect(undo(page)).toBeDisabled();
  await redo(page).press('Enter');
  expect(await exportBpmn(page)).toBe(cleared);
});

test('retarget Process settings on explicit diagram switches and restrict it to Modeler', async ({ page }) => {
  const source = authored.replace(end, sibling + diagram('', plane('Sibling')) + end);
  const anonymousKey = '#Sibling/0';
  await page.goto('/');
  await load(page, 'switched-process', source);
  const diagrams = page.getByRole('combobox', { name: 'Diagram', exact: true });
  await expect(diagrams).toHaveValue(activeDiagram);
  await settings(page).press('Enter');
  await expect(executable(page)).toHaveValue('false');

  await diagrams.selectOption(anonymousKey);
  await expect(executable(page)).toHaveCount(0);
  await settings(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Sibling process', exact: true })).toBeFocused();
  await expect(executable(page)).toHaveValue('true');
  await executable(page).selectOption({ label: 'No' });
  await save(page).press('Enter');
  expect(await exportBpmn(page)).toBe(bpmn.parse(source).xml.replace(sibling, sibling.replace('true', 'false')));

  await diagrams.selectOption(activeDiagram);
  await settings(page).press('Enter');
  await expect(page.getByRole('heading', { name: activeProcess, exact: true })).toBeFocused();
  await expect(executable(page)).toHaveValue('false');
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await expect(settings(page)).toHaveCount(0);
  await expect(executable(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(settings(page)).toHaveCount(0);
  await expect(executable(page)).toHaveCount(0);
});

test('use the generated New preview without persisting DI', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Untitled process', level: 1 })).toBeVisible();
  const before = await exportBpmn(page);
  await settings(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Untitled process', level: 2 })).toBeFocused();
  await expect(executable(page)).toHaveValue('');
  await executable(page).selectOption({ label: 'Yes' });
  await save(page).press('Enter');
  expect(before).not.toContain('BPMNDiagram');
  expect(await exportBpmn(page)).toBe(before.replace('name="Untitled process"', 'name="Untitled process" isExecutable="true"'));
  await undo(page).press('Enter');
  expect(await exportBpmn(page)).toBe(before);

  await load(page, 'ambiguous-preview', draft.replace(end, sibling + end));
  await expect(settings(page)).toHaveCount(0);
});

test('omit Process settings for unsupported or ambiguous authored plane targets', async ({ page }) => {
  const cases = {
    'missing-plane': authored.replace(/<bpmndi:BPMNPlane\b.*<\/bpmndi:BPMNPlane>/s, ''),
    'missing-reference': authored.replace(rootRef, ''),
    'unresolved-reference': authored.replace(rootRef, 'bpmnElement="Missing"'),
    'foreign-qname': authored.replace(rootRef, `xmlns:local="urn:foreign" bpmnElement="local:${activeProcess}"`),
    'foreign-target': authored.replace('<bpmn:process', '<external:process xmlns:external="urn:foreign"')
      .replace('</bpmn:process>', '</external:process>'),
    'nested-process': authored.replace('<bpmn:process', '<bpmn:extensionElements><bpmn:process')
      .replace('</bpmn:process>', '</bpmn:process></bpmn:extensionElements>'),
    'subprocess-plane': authored.replace('</bpmn:process>', '<bpmn:subProcess id="Sub"/></bpmn:process>')
      .replace(rootRef, 'bpmnElement="Sub"'),
    'collaboration-plane': authored.replace(end,
      `<bpmn:collaboration id="Collaboration"><bpmn:participant id="Pool" processRef="local:${activeProcess}"/></bpmn:collaboration>` + end)
      .replace(rootRef, 'bpmnElement="Collaboration"').replace('bpmnElement="Start"', 'bpmnElement="Pool"'),
    'duplicate-process-id': authored.replace(end, `<bpmn:process id="${activeProcess}"/>` + end),
    'duplicate-diagram-id': authored.replace(end, sibling + diagram(activeDiagram, plane('Sibling')) + end),
    'duplicate-plane-id': authored.replace(end, sibling + diagram('Another', plane('Sibling', activePlane)) + end),
    'multiple-planes': authored.replace('</bpmndi:BPMNDiagram>',
      `<bpmndi:BPMNPlane xmlns:bpmndi="${di}" bpmnElement="Sibling"/></bpmndi:BPMNDiagram>`).replace(end, sibling + end),
    'orphan-plane': draft.replace(end, `<d:BPMNPlane xmlns:d="${di}" ${rootRef}/>` + end),
  };
  await page.goto('/');
  for (const [name, xml] of Object.entries(cases)) {
    await test.step(name, async () => {
      await load(page, name, xml);
      await expect(settings(page)).toHaveCount(0);
      await expect(executable(page)).toHaveCount(0);
      if (name === 'duplicate-diagram-id') {
        const matches = page.getByRole('option', { name: activeDiagram, exact: true });
        await expect(matches).toHaveCount(2);
        await expect(matches.nth(0)).toBeDisabled();
        await expect(matches.nth(1)).toBeDisabled();
      }
    });
  }
});
