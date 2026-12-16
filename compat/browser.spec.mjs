import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { paddedReference, paddedExpansion } from './fixtures/subprocess-di-whitespace.mjs';

const fixture = (name) => fileURLToPath(new URL('./fixtures/' + name, import.meta.url));
const svg = (page) => page.getByTestId('diagram').locator('svg');
const item = (page, id) => svg(page).locator(`[data-element="${id}"]`);
const open = async (page, name) => {
  await page.getByLabel('Open BPMN').setInputFiles(fixture(name));
  await expect(page.getByRole('heading', { name: name.split('.')[0], exact: true })).toBeVisible();
};

test('opens authored and unlaid files, preserves the open document on failed import, and exports', async ({ page }) => {
  await page.goto('/');
  await expect(svg(page)).toBeVisible();
  await expect(item(page, 'Review')).toBeVisible();
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await open(page, 'collaboration.bpmn');
  await expect(item(page, 'FirstLane')).toBeVisible();
  await expect(item(page, 'Send')).toBeVisible();
  await page.getByLabel('Open BPMN').setInputFiles(fixture('invalid.bpmn'));
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'collaboration', exact: true })).toBeVisible();
  await expect(item(page, 'Operations')).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByLabel('Zoom level')).toHaveText('125%');
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(page.getByLabel('Zoom level')).toHaveText('100%');
  const originalViewBox = await svg(page).getAttribute('viewBox');
  const stage = await page.getByTestId('diagram').boundingBox();
  await page.mouse.move(stage.x + 8, stage.y + 8);
  await page.mouse.down();
  await page.mouse.move(stage.x + 45, stage.y + 30, { steps: 4 });
  await page.mouse.up();
  await expect(svg(page)).not.toHaveAttribute('viewBox', originalViewBox);
  for (const [button, name, pattern] of [['BPMN ↓', 'collaboration.bpmn', /<collaboration/], ['SVG ↓', 'collaboration.svg', /<svg/]]) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: button, exact: true }).click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe(name);
    expect(await readFile(await download.path(), 'utf8')).toMatch(pattern);
  }
});

test('selects, renames by keyboard, drags, and reimports edited BPMN', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('complementary', { name: 'Diagram elements' });
  const select = list.getByRole('button', { name: /Review request/ });
  await select.focus();
  await page.keyboard.press('Enter');
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F2');
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).toBeFocused();
  await name.fill('Verify form');
  await name.press('Enter');
  await expect(item(page, 'Review')).toContainText('Verify form');
  const node = item(page, 'Review').locator('rect');
  const x = Number(await node.getAttribute('x'));
  const rect = await node.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 + 32, rect.y + rect.height / 2 + 70, { steps: 6 });
  await page.mouse.up();
  await expect(node).not.toHaveAttribute('x', String(x));
  await page.keyboard.press('Control+z');
  await expect(node).toHaveAttribute('x', String(x));
  await page.keyboard.press('Control+Shift+z');
  await expect(node).not.toHaveAttribute('x', String(x));
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  const download = await pending;
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'edited.bpmn', mimeType: 'application/xml', buffer: await readFile(await download.path()),
  });
  await expect(page.getByRole('heading', { name: 'edited', exact: true })).toBeVisible();
  await expect(item(page, 'Review')).toContainText('Verify form');
});

test('creates and connects elements and deletes dependent edges transactionally', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('button', { name: 'Start event', exact: true }).click();
  await page.getByRole('button', { name: 'Task', exact: true }).click();
  await page.getByText('Connect elements', { exact: true }).click();
  await page.getByRole('combobox', { name: 'From', exact: true }).selectOption('StartEvent_1');
  await page.getByRole('combobox', { name: 'To', exact: true }).selectOption('Task_1');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(item(page, 'SequenceFlow_1')).toHaveCount(1);
  await page.getByRole('button', { name: /Task Task/ }).click();
  await page.keyboard.press('Delete');
  await expect(item(page, 'SequenceFlow_1')).toHaveCount(0);
  await expect(item(page, 'Task_1')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(item(page, 'SequenceFlow_1')).toHaveCount(1);
});

test('shows findings and applies a template with exact undo', async ({ page }) => {
  await page.goto('/');
  await open(page, 'extensions.bpmn');
  await page.getByRole('button', { name: /Lint \(/ }).click();
  await expect(page.getByRole('button', { name: /Unresolved targetRef reference Unknown/ })).toBeVisible();
  await page.getByRole('button', { name: /^Perform work/ }).click();
  await page.getByRole('button', { name: 'Properties', exact: true }).click();
  const worker = page.getByLabel('zeebe:taskDefinition:type', { exact: true });
  await expect(worker).toHaveValue('processing');
  await page.getByLabel('Apply template').setInputFiles(fixture('vendor-template.json'));
  await expect(worker).toHaveValue('new-worker');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(worker).toHaveValue('processing');
});

test('compares two files and shows semantic changes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await page.getByLabel('Before BPMN file').setInputFiles(fixture('intake.bpmn'));
  const xml = await readFile(fixture('intake.bpmn'), 'utf8');
  await page.getByLabel('After BPMN file').setInputFiles({
    name: 'after.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml.replace('Review request', 'Verify request')),
  });
  await expect(page.getByRole('heading', { name: 'Semantic changes' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '"Verify request"' })).toBeVisible();
  await page.getByLabel('Difference view').selectOption('xml');
  await expect(page.locator('pre')).toContainText('+    <bpmn:userTask');
  await page.getByLabel('Difference view').selectOption('geometry');
  await expect(page.locator('pre')).toHaveCount(0);
});

test('steps and resets exclusive execution in the UI', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(item(page, 'Received')).toHaveClass(/has-token/);
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await expect(item(page, 'Decision')).toHaveClass(/has-token/);
  await page.getByLabel('Outgoing flow').selectOption('ToApprove');
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await expect(item(page, 'Approve')).toHaveClass(/has-token/);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(item(page, 'Received')).toHaveClass(/has-token/);
});

test('captures representative desktop and mobile diagrams with keyboard focus and no horizontal overflow', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(svg(page)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('intake-desktop.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 375, height: 825 });
  await open(page, 'collaboration.bpmn');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Modeler', exact: true })).toBeFocused();
  const width = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  await page.screenshot({ path: testInfo.outputPath('collaboration-mobile.png'), fullPage: true, animations: 'disabled' });
});

test('shows the unsupported boundary event before a token can start', async ({page}) => {
  await page.goto('/');
  const xml = (await readFile(fixture('collaboration.bpmn'), 'utf8'))
    .replace('<timerEventDefinition id="Timer"><timeDuration>PT15M</timeDuration></timerEventDefinition>', '<signalEventDefinition/>');
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'unsupported-boundary.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await page.getByRole('button',{name:'Simulate',exact:true}).click();
  await expect(page.getByRole('button',{name:'Start simulation'})).toBeDisabled();
  await expect(page.locator('.diagnostics').getByRole('button',{name:/Unsupported execution semantics.*Boundary/})).toBeVisible();
  await expect(page.locator('.has-token')).toHaveCount(0);
});

test('shows which DI shape changed in the Geometry view', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const xml = await readFile(fixture('notation.bpmn'), 'utf8');
  const before = xml.replace('<bpmndi:BPMNShape id="sendTask_di"', '<bpmndi:BPMNShape xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" bioc:stroke="blue" id="sendTask_di"');
  expect(before).not.toBe(xml);
  for (const [name, contents] of [['Before', before], ['After', before.replace('bioc:stroke="blue"', 'bioc:stroke="red"')]]) {
    await page.getByLabel(name + ' BPMN file').setInputFiles({
      name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(contents),
    });
  }
  await page.getByLabel('Difference view').selectOption('geometry');
  await expect(page.getByRole('columnheader', { name: 'DI identity' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'sendTask_di' });
  await expect(row).toContainText('bpmndi:BPMNShape');
  await expect(row.getByRole('cell', { name: '"red"', exact: true })).toBeVisible();
});

test('downloads an explicit interoperable BPMN export and retains the default export', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles(fixture('qnames.bpmn'));
  for (const [label, filename, source, child] of [
    ['Interoperable BPMN ↓', 'qnames.interoperable.bpmn', 'A', 'F'],
    ['BPMN ↓', 'qnames.bpmn', 'tns:A', 'tns:F'],
  ]) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact: true }).click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe(filename);
    const xml = await readFile(await download.path(), 'utf8');
    expect(xml).toContain('sourceRef="' + source + '"');
    expect(xml).toContain('<outgoing>' + child + '</outgoing>');
  }
});

test('selects and edits the second repeated representation in an anonymous diagram', async ({ page }) => {
  const xml = (await readFile(fixture('data-associations.bpmn'), 'utf8'))
    .replace(' id="Diagram2"', '')
    .replace('<d:BPMNShape id="Second2"', '<d:BPMNShape bpmnElement="First"><dc:Bounds x="310" y="610" width="36" height="50"/></d:BPMNShape><d:BPMNShape id="Second2"');
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'repeated.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await page.getByLabel('Diagram', { exact: true }).selectOption('#Process/0');
  const anonymous = svg(page).locator('[data-di-key="#bpmndi:BPMNShape/First/0"]');
  const first = svg(page).locator('[data-di-key="First2"]');
  const route = svg(page).locator('[data-di-key="Read2"] polyline');
  const originalRoute = await route.getAttribute('points');
  await anonymous.click();
  await expect(anonymous).toHaveClass(/\bselected\b/);
  await expect(first).not.toHaveClass(/\bselected\b/);
  await page.getByText('Size and position', { exact: true }).click();
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('310');
  await page.getByLabel('X', { exact: true }).fill('330');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('330');
  await page.getByLabel('Width', { exact: true }).fill('52');
  await page.getByRole('button', { name: 'Resize', exact: true }).click();
  await expect(page.getByLabel('Width', { exact: true })).toHaveValue('52');
  await expect(route).toHaveAttribute('points', originalRoute);
});

test('appends, replaces, and edits an expression and waypoints in the workbench', async ({ page }) => {
  await page.goto('/');
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  await elements.getByRole('button', { name: /^Review request\b/ }).click();
  await page.getByText('Append connected task', { exact: true }).click();
  await page.getByLabel('New task name').fill('Follow up');
  await page.getByLabel('Append X').fill('240');
  await page.getByLabel('Append Y').fill('330');
  await page.getByRole('button', { name: 'Append task', exact: true }).click();
  await expect(elements.getByRole('button', { name: /^Follow up\b/ })).toBeVisible();

  await elements.getByRole('button', { name: /^Review request\b/ }).click();
  await page.getByText('Replace task type', { exact: true }).click();
  await page.getByLabel('Replacement type').selectOption('ServiceTask');
  await page.getByRole('button', { name: 'Replace task', exact: true }).click();
  await expect(elements.getByRole('button', { name: /Review request.*Service Task/ })).toBeVisible();

  await elements.getByRole('button', { name: /^Yes\b/ }).click();
  await page.getByRole('textbox', { name: 'Condition expression', exact: true }).fill('approved && checked');
  await page.getByRole('button', { name: 'Save condition expression' }).click();
  await expect(page.getByRole('textbox', { name: 'Condition expression', exact: true })).toHaveValue('approved && checked');

  await elements.getByRole('button', { name: /^ToReview\b/ }).click();
  await page.getByText('Edit waypoints', { exact: true }).click();
  const waypoints = page.getByRole('textbox', { name: 'Waypoints (x, y per line)', exact: true });
  const previous = (await waypoints.inputValue()).split('\n');
  const edited = [previous[0], '200, 180', previous.at(-1)].join('\n');
  await waypoints.fill(edited);
  await page.getByRole('button', { name: 'Update waypoints', exact: true }).click();
  await expect(svg(page).locator('[data-element="ToReview"] polyline')).toHaveAttribute('points', /200,180/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(svg(page).locator('[data-element="ToReview"] polyline')).not.toHaveAttribute('points', /200,180/);
});

test('auto-places a task in the workbench without manual coordinates and undoes the complete edit', async ({ page }) => {
  await page.goto('/');
  await open(page, 'auto-placement.bpmn');
  const select = page.getByRole('complementary', { name: 'Diagram elements' });
  await select.getByRole('button', { name: /^Source task\b/ }).click();
  await page.getByText('Append connected task', { exact: true }).click();
  await page.getByLabel('New task name').fill('Automatically placed');
  await page.getByLabel('Append X').fill('');
  await page.getByLabel('Append Y').fill('');
  await page.getByRole('button', { name: 'Auto-place task', exact: true }).press('Enter');
  const task = item(page, 'Task_1');
  await expect(select.getByRole('button', { name: /^Automatically placed\b/ })).toBeVisible();
  await expect(task.locator('rect')).toHaveAttribute('y', '216');
  await expect(item(page, 'SequenceFlow_1')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(task).toHaveCount(0);
  await expect(item(page, 'SequenceFlow_1')).toHaveCount(0);
});

test('loads an exact session template catalog and resolves a reopened version', async ({ page }) => {
  await page.goto('/');
  await open(page, 'extensions.bpmn');
  const selectWork = () => page.getByRole('button', { name: /^Perform work/ }).click();
  const editorFile = page.getByLabel('Apply template');
  const loadCatalog = page.getByLabel('Load template catalog');
  const first = JSON.parse(await readFile(fixture('vendor-template.json'), 'utf8'));
  const second = { ...first, version: 2, properties: [first.properties[0]] };
  const upload = (value) => ({ name: 'catalog.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
  await selectWork();
  await editorFile.setInputFiles(fixture('vendor-template.json'));
  await expect(page.getByText('Template applied', { exact: true })).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  const saved = await pending;
  const xml = await readFile(await saved.path(), 'utf8');

  // A page reload starts a new catalog session. BPMN still records the exact version.
  await page.reload();
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'reopened.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await selectWork();
  await expect(page.getByRole('button', { name: 'Remove template values' })).toBeDisabled();
  await loadCatalog.setInputFiles(upload([second]));
  await expect(page.getByRole('combobox', { name: 'Template update' })).toHaveCount(0);
  await loadCatalog.setInputFiles(upload([first, second]));
  await page.getByRole('combobox', { name: 'Template update' }).selectOption({ label: 'Version 2' });
  await page.getByRole('button', { name: 'Update template', exact: true }).click();
  await expect(page.getByText('Template updated', { exact: true })).toBeVisible();
  await loadCatalog.setInputFiles(upload([{ ...second, name: 'Conflicting' }]));
  await expect(page.getByRole('alert')).toContainText('Conflicting template definition');
  await page.getByRole('button', { name: 'Remove template values' }).click();
  await expect(page.getByText('Template removed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Unlink template' }).click();
  await expect(page.getByText('Template unlinked', { exact: true })).toBeVisible();
  await expect(page.getByLabel('zeebe:taskDefinition:type', { exact: true })).toHaveValue('new-worker');
});

test('fires a timer against the selected subprocess frame and resets the simulation', async ({ page }) => {
  await page.goto('/');
  await open(page, 'collaboration.bpmn');
  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  const boundary = page.getByRole('combobox', { name: 'Boundary timer', exact: true });
  await boundary.selectOption({ label: 'Timeout · Check · Frame 3' });
  await page.getByRole('button', { name: 'Trigger boundary timer' }).click();
  await expect(page.getByRole('list', { name: 'Token transitions' })).toContainText('trigger-boundary Boundary');
  await expect(page.getByRole('combobox', { name: 'Token', exact: true })).toContainText('Done');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(boundary).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Token', exact: true })).toContainText('Received');
});

test('refuses a collapsed subprocess despite expanded DI in metadata', async ({ page }) => {
  await page.goto('/');
  await open(page, 'simulator-subprocess-di.bpmn');
  await expect(item(page, 'Sub')).toBeVisible();
  await expectCollapsedSubprocess(page);
});

async function expectCollapsedSubprocess(page) {
  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await expect(page.getByText('Subprocess requires expanded notation and one outgoing flow', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start simulation', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Step', exact: true })).toHaveCount(0);
}

test('refuses a collapsed subprocess with a space-padded DI reference', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'padded-reference.bpmn', mimeType: 'application/xml', buffer: Buffer.from(paddedReference),
  });
  await expect(page.getByRole('heading', { name: 'padded-reference', exact: true })).toBeVisible();
  await expectCollapsedSubprocess(page);
});

async function expectExpandedSubprocess(page) {
  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await page.getByRole('button', { name: 'Start simulation', exact: true }).click();
  const tokens = page.getByRole('combobox', { name: 'Token', exact: true });
  const step = page.getByRole('button', { name: 'Step', exact: true });
  await expect(tokens).toContainText('Process start');
  for (const name of ['Outer subprocess', 'Outer start', 'Inner subprocess', 'Inner start', 'Inner end', 'Outer end', 'Process end']) {
    await step.click();
    await expect(tokens).toContainText(name);
  }
  await step.click();
  await expect(tokens).toHaveCount(0);
  await expect(step).toBeDisabled();
  await expect(page.getByRole('list', { name: 'Token transitions' })).toContainText('enter-subprocess InnerStart');
}

test('steps through genuinely expanded nested subprocesses', async ({ page }) => {
  await page.goto('/');
  const xml = (await readFile(fixture('simulator-subprocess-di.bpmn'), 'utf8')).replace('isExpanded="false"', 'isExpanded="true"');
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'expanded-subprocess.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { name: 'expanded-subprocess', exact: true })).toBeVisible();
  await expectExpandedSubprocess(page);
});

test('steps through nested subprocesses with a space-padded DI boolean', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'padded-expansion.bpmn', mimeType: 'application/xml', buffer: Buffer.from(paddedExpansion),
  });
  await expect(page.getByRole('heading', { name: 'padded-expansion', exact: true })).toBeVisible();
  await expectExpandedSubprocess(page);
});

test('selects several outgoing flows at an inclusive gateway', async ({ page }) => {
  await page.goto('/');
  const xml = (await readFile(fixture('intake.bpmn'), 'utf8')).replaceAll('exclusiveGateway', 'inclusiveGateway');
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'inclusive.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await page.getByRole('button', { name: 'Simulate', exact: true }).click();
  await page.getByRole('button', { name: 'Start simulation' }).click();
  const step = page.getByRole('button', { name: 'Step', exact: true });
  await step.click();
  await step.click();
  await page.getByRole('checkbox', { name: 'Yes', exact: true }).check();
  await page.getByRole('checkbox', { name: 'No', exact: true }).check();
  await step.click();
  const tokens = page.getByRole('combobox', { name: 'Token', exact: true });
  await expect(tokens).toContainText('Record approval');
  await expect(tokens).toContainText('Request changes');
});

test('adds to the selection, moves it as one edit, and deletes a lasso selection', async ({ page }) => {
  await page.goto('/');
  const stage = page.getByTestId('diagram');
  const review = item(page, 'Review');
  const decision = item(page, 'Decision');
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  await elements.getByRole('button', { name: /^Review request/ }).click();
  await elements.getByRole('button', { name: /^Accept request/ }).click({ modifiers: ['Shift'] });
  await expect(review).toHaveClass(/selected/);
  await expect(decision).toHaveClass(/selected/);
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  const original = await review.locator('rect').first().getAttribute('x');
  const polygon = await decision.locator('polygon').getAttribute('points');
  await stage.press('ArrowRight');
  await expect(review.locator('rect').first()).toHaveAttribute('x', String(Number(original) + 4));
  await expect(decision.locator('polygon')).not.toHaveAttribute('points', polygon);
  const movedPolygon = await decision.locator('polygon').getAttribute('points');
  const drag = await review.locator('rect').first().boundingBox();
  await page.mouse.move(drag.x + drag.width / 2, drag.y + drag.height / 2);
  await page.mouse.down();
  await page.mouse.move(drag.x + drag.width / 2 + 27, drag.y + drag.height / 2 + 12, { steps: 6 });
  await page.mouse.up();
  await expect(review.locator('rect').first()).not.toHaveAttribute('x', String(Number(original) + 4));
  await expect(decision.locator('polygon')).not.toHaveAttribute('points', movedPolygon);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(review.locator('rect').first()).toHaveAttribute('x', String(Number(original) + 4));
  await expect(decision.locator('polygon')).toHaveAttribute('points', movedPolygon);
  await undo.click();
  await expect(review.locator('rect').first()).toHaveAttribute('x', original);
  await expect(decision.locator('polygon')).toHaveAttribute('points', polygon);

  await page.getByRole('button', { name: 'Select area', exact: true }).click();
  const a = await review.locator('rect').first().boundingBox();
  const b = await decision.locator('polygon').boundingBox();
  await page.mouse.move(Math.min(a.x, b.x) - 4, Math.min(a.y, b.y) - 4);
  await page.mouse.down();
  await page.mouse.move(Math.max(a.x + a.width, b.x + b.width) + 4,
    Math.max(a.y + a.height, b.y + b.height) + 4, { steps: 5 });
  await page.mouse.up();
  await expect(review).toHaveClass(/selected/);
  await expect(decision).toHaveClass(/selected/);
  await page.getByRole('button', { name: 'Delete selected elements' }).click();
  await expect(review).toHaveCount(0);
  await expect(decision).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(review).toBeVisible();
  await expect(decision).toBeVisible();
});

test('cuts a selection into the session clipboard and pastes it as one edit', async ({ page }) => {
  await page.goto('/');
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  await elements.getByRole('button', { name: /^Review request/ }).click();
  await page.getByRole('button', { name: 'Copy selection', exact: true }).click();
  await page.getByRole('button', { name: 'Paste selection', exact: true }).click();
  await expect(item(page, 'Review_copy')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(item(page, 'Review_copy')).toHaveCount(0);
  await elements.getByRole('button', { name: /^Review request/ }).click();
  await page.getByRole('button', { name: 'Cut selection', exact: true }).click();
  await expect(item(page, 'Review')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(item(page, 'Review')).toBeVisible();
  await expect(item(page, 'ToReview')).toHaveCount(1);
});

test('a refused cut preserves the source and the previous session clipboard', async ({ page }) => {
  await page.goto('/');
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    targetNamespace="urn:clipboard-regression">
    <process id="P"><task id="Safe" name="Safe task"/><task id="Bad" name="Malformed label"/></process>
    <d:BPMNDiagram id="D"><d:BPMNPlane id="Plane" bpmnElement="P">
      <d:BPMNShape id="SafeShape" bpmnElement="Safe"><dc:Bounds x="20" y="20" width="120" height="76"/></d:BPMNShape>
      <d:BPMNShape id="BadShape" bpmnElement="Bad"><dc:Bounds x="240" y="20" width="120" height="76"/>
        <d:BPMNLabel><dc:Bounds x="250" y="NaN" width="14" height="12"/></d:BPMNLabel>
      </d:BPMNShape>
    </d:BPMNPlane></d:BPMNDiagram>
  </definitions>`;
  await page.getByLabel('Open BPMN').setInputFiles({ name: 'cut-check.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  await elements.getByRole('button', { name: /^Safe task/ }).click();
  await page.getByRole('button', { name: 'Copy selection', exact: true }).click();
  await elements.getByRole('button', { name: /^Malformed label/ }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeDisabled();
  await page.getByRole('button', { name: 'Cut selection', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Clipboard bounds require finite');
  await expect(item(page, 'Bad')).toBeVisible();
  await expect(undo).toBeDisabled();
  await page.getByRole('button', { name: 'Paste selection', exact: true }).click();
  await expect(item(page, 'Safe_copy')).toBeVisible();
  await expect(item(page, 'Bad_copy')).toHaveCount(0);
});

test('moves a task and selected boundary timer once in either selection order', async ({ page }) => {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:b="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    targetNamespace="urn:boundary-selection">
    <process id="P">
      <task id="Host" name="Host task"/>
      <boundaryEvent id="Boundary" name="Boundary timer" attachedToRef="Host">
        <timerEventDefinition><timeDuration>PT5M</timeDuration></timerEventDefinition>
      </boundaryEvent>
    </process>
    <b:BPMNDiagram id="D"><b:BPMNPlane id="DP" bpmnElement="P">
      <b:BPMNShape id="HostDi" bpmnElement="Host"><dc:Bounds x="100" y="100" width="120" height="76"/></b:BPMNShape>
      <b:BPMNShape id="BoundaryDi" bpmnElement="Boundary"><dc:Bounds x="202" y="120" width="36" height="36"/></b:BPMNShape>
    </b:BPMNPlane></b:BPMNDiagram>
  </definitions>`;
  for (const order of [['Boundary timer', 'Host task'], ['Host task', 'Boundary timer']]) {
    await page.goto('/');
    await page.getByLabel('Open BPMN').setInputFiles({
      name: 'boundary-selection.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
    });
    const elements = page.getByRole('complementary', { name: 'Diagram elements' });
    await elements.getByRole('button', { name: new RegExp('^' + order[0]) }).click();
    await elements.getByRole('button', { name: new RegExp('^' + order[1]) }).click({ modifiers: ['Shift'] });
    await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
    const stage = page.getByTestId('diagram');
    const host = item(page, 'Host').locator('rect').first();
    const boundary = item(page, 'Boundary').locator('ellipse').first();
    const y = Number(await host.getAttribute('y'));
    const cy = Number(await boundary.getAttribute('cy'));
    await stage.press('ArrowDown');
    await expect(host).toHaveAttribute('y', String(y + 4));
    await expect(boundary).toHaveAttribute('cy', String(cy + 4));
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect(host).toHaveAttribute('y', String(y));
    await expect(boundary).toHaveAttribute('cy', String(cy));
    await expect(undo).toBeDisabled();
  }
});

test('arranges a multi-selection with the keyboard and one undo per operation', async ({ page }) => {
  await page.goto('/');
  await open(page, 'arrange.bpmn');
  const elements = page.getByRole('complementary', { name: 'Diagram elements' });
  const select = async () => {
    await elements.getByRole('button', { name: /^Last task/ }).click();
    await elements.getByRole('button', { name: /^First task/ }).click({ modifiers: ['Shift'] });
    await elements.getByRole('button', { name: /^Middle task/ }).click({ modifiers: ['Shift'] });
    await expect(page.getByText('3 selected', { exact: true })).toBeVisible();
    await page.getByText('Arrange selection', { exact: true }).press('Enter');
  };
  const shape = (id) => item(page, id).locator('rect').first();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await select();
  await page.getByRole('button', { name: 'Align left', exact: true }).press('Enter');
  for (const id of ['A', 'B', 'C']) await expect(shape(id)).toHaveAttribute('x', '80');
  await expect(shape('D')).toHaveAttribute('x', '195');
  await undo.click();
  await expect(shape('B')).toHaveAttribute('x', '195');
  await expect(shape('C')).toHaveAttribute('x', '380');
  await expect(undo).toBeDisabled();

  await select();
  await page.getByRole('button', { name: 'Distribute horizontally', exact: true }).press('Enter');
  await expect(shape('A')).toHaveAttribute('x', '80');
  await expect(shape('B')).toHaveAttribute('x', '210');
  await expect(shape('C')).toHaveAttribute('x', '380');
  await undo.click();
  await expect(shape('B')).toHaveAttribute('x', '195');
  await expect(undo).toBeDisabled();
});

test('arranges lassoed tasks even when their sequence flow is also selected', async ({ page }) => {
  await page.goto('/');
  await open(page, 'arrange.bpmn');
  const shape = (id) => item(page, id).locator('rect').first();
  const lasso = async (ids, expected) => {
    const area = page.getByRole('button', { name: 'Select area', exact: true });
    await area.click();
    await expect(area).toHaveAttribute('aria-pressed', 'true');
    const bounds = await Promise.all(ids.map(id => shape(id).boundingBox()));
    await page.mouse.move(Math.min(...bounds.map(b => b.x)) - 4, Math.min(...bounds.map(b => b.y)) - 4);
    await page.mouse.down();
    await page.mouse.move(
      Math.max(...bounds.map(b => b.x + b.width)) + 4,
      Math.max(...bounds.map(b => b.y + b.height)) + 4,
      { steps: 5 },
    );
    await page.mouse.up();
    await expect(page.getByText(expected + ' selected', { exact: true })).toBeVisible();
    await expect(item(page, 'AB')).toHaveClass(/\bselected\b/);
    await page.getByText('Arrange selection', { exact: true }).click();
  };
  const distribute = page.getByRole('button', { name: 'Distribute horizontally', exact: true });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await lasso(['A', 'B'], 3);
  await expect(distribute).toBeDisabled();
  await page.getByRole('button', { name: 'Align left', exact: true }).click();
  await expect(shape('B')).toHaveAttribute('x', '80');
  await expect(shape('C')).toHaveAttribute('x', '380');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await undo.click();
  await expect(shape('B')).toHaveAttribute('x', '195');
  await expect(undo).toBeDisabled();

  await lasso(['A', 'B', 'C'], 4);
  await expect(distribute).toBeEnabled();
  await distribute.click();
  await expect(shape('B')).toHaveAttribute('x', '210');
  await undo.click();
  await expect(shape('B')).toHaveAttribute('x', '195');
  await expect(undo).toBeDisabled();
});
