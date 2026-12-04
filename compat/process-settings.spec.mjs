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

const executableLexicalCases = [
  ['missing', '', 'Unspecified'],
  ['qualified-only', ' xmlns:x="urn:external" x:isExecutable="true"', 'Unspecified'],
  ['one', ' isExecutable=" &#9;1&#13;&#10; "', 'Yes'],
  ['zero', ' isExecutable="&#10;&#13;0&#9; "', 'No'],
  ['explicit-empty', ' isExecutable=""', 'Invalid'],
  ['xml-whitespace-only', ' isExecutable=" &#9;&#10;&#13; "', 'Invalid'],
  ['nbsp', ' isExecutable="&#160;true"', 'Invalid'],
  ['unknown', ' isExecutable="yes"', 'Invalid'],
];

for (const [name, attribute, label] of executableLexicalCases) {
  test(`read and safely repair the isExecutable lexical case: ${name}`, async ({ page }) => {
    await page.goto('/');
    const source = authored.replace(' isExecutable="false"', attribute);
    await load(page, name, source);
    const before = bpmn.parse(source).xml;
    const selectedOption = executable(page).locator('option:checked');
    const invalid = label === 'Invalid';
    const explanation = 'Choose Unspecified, Yes, or No to replace the invalid value.';

    expect(await exportBpmn(page)).toBe(before);
    await settings(page).press('Enter');
    await expect(executable(page)).toBeVisible();
    await expect(selectedOption).toHaveText(label);
    if (invalid) {
      await expect(page.getByText(explanation, { exact: true })).toBeVisible();
      await expect(executable(page)).toHaveAccessibleDescription(explanation);
      await expect(save(page)).toBeDisabled();
      await executable(page).press('Enter');
      await executable(page).press('Escape');
      // Exercise the submit handler even when the disabled button prevents implicit submission.
      await executable(page).evaluate(select => select.form.requestSubmit());
      await expect(selectedOption).toHaveText('Invalid');
    } else {
      await expect(page.getByText(explanation, { exact: true })).toHaveCount(0);
      await expect(save(page)).toBeEnabled();
      await executable(page).focus();
    }
    await page.getByRole('button', { name: 'Viewer', exact: true }).click();
    await expect(executable(page)).toHaveCount(0);
    expect(await exportBpmn(page)).toBe(before);
    await page.getByRole('button', { name: 'Modeler', exact: true }).click();
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();

    if (invalid) {
      await settings(page).press('Enter');
      await expect(selectedOption).toHaveText('Invalid');
      await executable(page).selectOption({ label: 'Yes' });
      await expect(save(page)).toBeEnabled();
      await save(page).press('Enter');
      const repaired = before.replace(/ isExecutable="[^"]*"/, ' isExecutable="true"');
      expect(await exportBpmn(page)).toBe(repaired);
      await expect(selectedOption).toHaveText('Yes');
      await expect(undo(page)).toBeEnabled();
      await undo(page).press('Enter');
      expect(await exportBpmn(page)).toBe(before);
      await expect(selectedOption).toHaveText('Invalid');
      await expect(save(page)).toBeDisabled();
      await expect(undo(page)).toBeDisabled();
      await expect(redo(page)).toBeEnabled();
    }
  });
}

test('keep the executable draft when an unrelated edit is undone', async ({ page }) => {
  await page.goto('/');
  await load(page, 'executable-draft-redraw', authored);
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  await elements.getByRole('button', { name: /^Review\b/ }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Renamed review');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(undo(page)).toBeEnabled();

  await settings(page).press('Enter');
  await executable(page).selectOption({ label: 'Yes' });
  await undo(page).press('Enter');
  await expect(undo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(authored);
  await expect(executable(page)).toHaveValue('true');
  await save(page).press('Enter');
  expect(await exportBpmn(page)).toBe(authored.replace('isExecutable="false"', 'isExecutable="true"'));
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

const pooled = await readFile(new URL('./fixtures/modeler/pool-process-settings.bpmn', import.meta.url), 'utf8');
const pooledSettings = page => page.getByRole('button', { name: /^Process settings for pool / });
const diagramElements = page => page.getByRole('complementary', { name: 'Diagram elements' });

test('edit only the explicitly selected pool process, without changing simulation or diagram layout', async ({ page }) => {
  const before = bpmn.parse(pooled).xml;
  const enabled = before.replace('name="Review process" isExecutable="0"', 'name="Review process" isExecutable="true"');
  await page.goto('/');
  await load(page, 'pooled-workflow', pooled);
  await expect(settings(page)).toHaveCount(0);
  await expect(pooledSettings(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save BPMN with preview layout', exact: true })).toHaveCount(0);

  await diagramElements(page).getByRole('button', { name: /^Reviewer\b/ }).press('Enter');
  await expect(pooledSettings(page)).toHaveAccessibleName('Process settings for pool Reviewer');
  await pooledSettings(page).press('Enter');
  const heading = page.getByRole('heading', { name: 'Review process', exact: true });
  await expect(heading).toBeFocused();
  await expect(executable(page)).toHaveValue('false');
  expect(await exportBpmn(page)).toBe(before);
  await save(page).press('Enter');
  expect(await exportBpmn(page)).toBe(before); // Saving the equivalent value preserves lexical "0".
  await expect(undo(page)).toBeDisabled();

  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Process', exact: true })).toHaveValue('PA');
  await pooledSettings(page).press('Enter');
  await expect(heading).toBeFocused();
  await executable(page).selectOption({ label: 'Yes' });
  await save(page).press('Enter');
  await expect(heading).toBeFocused();
  expect(await exportBpmn(page)).toBe(enabled);
  await undo(page).press('Enter');
  await expect(executable(page)).toHaveValue('false');
  expect(await exportBpmn(page)).toBe(before);
  await redo(page).press('Enter');
  await expect(executable(page)).toHaveValue('true');
  expect(await exportBpmn(page)).toBe(enabled);

  await load(page, 'pooled-review-reopened', enabled);
  await expect(executable(page)).toHaveCount(0);
  const customer = page.locator('.stage-drawing [data-element="PoolA"]');
  await customer.click({ position: { x: 15, y: 25 } });
  await expect(pooledSettings(page)).toHaveAccessibleName('Process settings for pool Customer');
  await pooledSettings(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Intake process', exact: true })).toBeFocused();
  await expect(executable(page)).toHaveValue('true');
  await diagramElements(page).getByRole('button', { name: /^Existing A\b/ }).click();
  await expect(executable(page)).toHaveCount(0);
  await expect(pooledSettings(page)).toHaveCount(0);
  await diagramElements(page).getByRole('button', { name: /^Reviewer\b/ }).click();
  await pooledSettings(page).press('Enter');
  await expect(executable(page)).toHaveValue('true');
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await expect(pooledSettings(page)).toHaveCount(0);
  await expect(executable(page)).toHaveCount(0);
  expect(await exportBpmn(page)).toBe(enabled);
});

test('do not offer pool settings for ambiguous ownership or selection', async ({ page }) => {
  const reviewer = /^Reviewer\b/;
  const cases = {
    'black-box': pooled.replace(' processRef="tns:PB"', ''),
    'unresolved': pooled.replace('processRef="tns:PB"', 'processRef="Missing"'),
    'external-qname': pooled.replace('processRef="tns:PB"', 'xmlns:ext="urn:foreign" processRef="ext:PB"'),
    'shared-process': pooled.replace('processRef="PA"', 'processRef="tns:PB"'),
    'shared-across-collaboration': pooled.replace('<bpmndi:BPMNDiagram',
      '<bpmn:collaboration id="Other"><bpmn:participant id="OtherPool" processRef="PB"/></bpmn:collaboration><bpmndi:BPMNDiagram'),
    'duplicate-process': pooled.replace('<bpmn:collaboration', '<bpmn:process id="PB"/><bpmn:collaboration'),
    'duplicate-representation': pooled.replace('</bpmndi:BPMNPlane>',
      '<bpmndi:BPMNShape id="Duplicate" bpmnElement="PoolB"/></bpmndi:BPMNPlane>'),
    'duplicate-di-identity': pooled.replace('id="A_di"', 'id="PoolB_di"'),
    'duplicate-participant': pooled.replace('</bpmn:collaboration>',
      '<bpmn:participant id="PoolB" name="Ambiguous" processRef="PA"/></bpmn:collaboration>'),
  };
  await page.goto('/');
  for (const [name, source] of Object.entries(cases)) {
    await test.step(name, async () => {
      await load(page, 'pool-' + name, source);
      await diagramElements(page).getByRole('button', { name: /^Reviewer\b|^Ambiguous\b/ }).first().click();
      await expect(pooledSettings(page)).toHaveCount(0);
      await expect(executable(page)).toHaveCount(0);
      await expect(undo(page)).toBeDisabled();
    });
  }
  await load(page, 'pool-multiple-selections', pooled);
  const list = diagramElements(page);
  await list.getByRole('button', { name: reviewer }).click();
  await expect(pooledSettings(page)).toBeVisible();
  await list.getByRole('button', { name: /^Customer\b/ }).click({ modifiers: ['Shift'] });
  await expect(pooledSettings(page)).toHaveCount(0);
  await expect(executable(page)).toHaveCount(0);
});

test('revoke open pool settings on diagram switch but keep drafts across unrelated undo', async ({ page }) => {
  const multi = pooled.replace(end, diagram('Direct', plane('PB', 'DirectPlane')) + end);
  await page.goto('/');
  await load(page, 'pool-stale-target', multi);
  const list = diagramElements(page);
  await list.getByRole('button', { name: /^Reviewer\b/ }).click();
  await pooledSettings(page).press('Enter');
  await executable(page).selectOption({ label: 'Yes' });
  const diagrams = page.getByRole('combobox', { name: 'Diagram', exact: true });
  await diagrams.selectOption('Direct');
  await expect(executable(page)).toHaveCount(0);
  await expect(pooledSettings(page)).toHaveCount(0);
  await expect(settings(page)).toBeVisible();
  await diagrams.selectOption('ActiveDiagram');
  await expect(pooledSettings(page)).toHaveCount(0);
  await expect(executable(page)).toHaveCount(0);
  expect(await exportBpmn(page)).toBe(bpmn.parse(multi).xml);

  // Rename a pool without changing its semantic settings owner, then undo this
  // unrelated edit while a draft executable value is open.
  await list.getByRole('button', { name: /^Reviewer\b/ }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Reviewer renamed');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await list.getByRole('button', { name: /^Reviewer renamed\b/ }).click();
  await pooledSettings(page).press('Enter');
  await executable(page).selectOption({ label: 'Yes' });
  await undo(page).press('Enter');
  await expect(executable(page)).toHaveValue('true');
  await expect(pooledSettings(page)).toHaveAccessibleName('Process settings for pool Reviewer');
  expect(await exportBpmn(page)).toBe(bpmn.parse(multi).xml);
});

test('edit a pool process with an authored lane and clear only its executable flag', async ({ page }) => {
  const withLane = pooled.replace('<bpmn:task id="A"', '<bpmn:laneSet id="LS"><bpmn:lane id="LaneA">' +
    '<bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet><bpmn:task id="A"')
    .replace('<bpmndi:BPMNShape id="A_di"', '<bpmndi:BPMNShape id="Lane_di" bpmnElement="LaneA" isHorizontal="true">' +
      '<dc:Bounds x="130" y="100" width="750" height="180"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="A_di"');
  const before = bpmn.parse(withLane).xml;
  await page.goto('/');
  await load(page, 'pool-with-lane', withLane);
  const list = diagramElements(page);
  await expect(page.locator('.stage-drawing [data-element="LaneA"]')).toBeVisible();
  await list.getByRole('button', { name: /^LaneA\b/ }).click();
  await expect(pooledSettings(page)).toHaveCount(0);
  await list.getByRole('button', { name: /^Customer\b/ }).click();
  await pooledSettings(page).press('Enter');
  await expect(executable(page)).toHaveValue('true');
  await executable(page).selectOption({ label: 'Unspecified' });
  await save(page).press('Enter');
  expect(await exportBpmn(page)).toBe(before.replace('name="Intake process" isExecutable="1"', 'name="Intake process"'));
});
