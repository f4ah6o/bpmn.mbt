import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BpmnModdle } from 'bpmn-moddle';

const placement = await readFile(new URL('./fixtures/auto-placement.bpmn', import.meta.url), 'utf8');
const buttonName = 'Append user task';
const stage = page => page.getByTestId('diagram');
const action = page => stage(page).getByRole('button', { name: buttonName, exact: true });
const shape = (page, id) => stage(page).locator(`[data-element="${id}"]:not([data-kind="edge"])`);
const item = (page, name) => page.getByRole('complementary', { name: 'Diagram elements' }).getByRole('button', { name });
const undo = page => page.getByRole('button', { name: 'Undo', exact: true });
const redo = page => page.getByRole('button', { name: 'Redo', exact: true });

async function open(page, xml, title = 'canvas-append') {
  await page.getByLabel('Open BPMN').setInputFiles({
    name: title + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
}

async function exportedXml(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'BPMN ↓', exact: true }).click();
  return readFile(await (await pending).path(), 'utf8');
}

test('mouse appends once in the active diagram and source lane, with one Undo and Redo', async ({ page }) => {
  await page.goto('/');
  const original = placement
    .replace('<bpmn:process', '<bpmn:resource id="UserTask_1"/><bpmn:process')
    .replace('id="PlacementPlane"', 'id="SequenceFlow_1"');
  const second = placement.match(/<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/)[0]
    .replace(/id="([^"]+)"/g, 'id="$1_Second"');
  await open(page, original.replace('</bpmn:definitions>', second + '</bpmn:definitions>'));
  await page.getByLabel('Diagram', { exact: true }).selectOption('PlacementDiagram_Second');
  const before = await exportedXml(page);
  await shape(page, 'Source').click();
  await expect(action(page)).toBeVisible();
  await expect(page.getByRole('button', { name: buttonName, exact: true })).toHaveCount(1);
  const selectArea = page.getByRole('button', { name: 'Select area', exact: true });
  await selectArea.click();
  const svg = stage(page).locator('svg');
  const viewBox = await svg.getAttribute('viewBox');
  const button = await action(page).boundingBox();
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await page.mouse.move(button.x + button.width / 2 + 6, button.y + button.height / 2, { steps: 3 });
  await expect(stage(page).locator('.selection-area')).toHaveCount(0);
  await expect(shape(page, 'Source')).toHaveClass(/selected/);
  await page.mouse.up();

  await expect(shape(page, 'UserTask_2')).toHaveClass(/selected/);
  await expect(item(page, /^UserTask_2/)).toHaveAttribute('aria-pressed', 'true');
  await expect(selectArea).toHaveAttribute('aria-pressed', 'true');
  await expect(svg).toHaveAttribute('viewBox', viewBox);
  const after = await exportedXml(page);
  const moddle = new BpmnModdle();
  const { elementsById: prior } = await moddle.fromXML(before);
  const { elementsById: e } = await moddle.fromXML(after);
  expect(e.UserTask_2.$type).toBe('bpmn:UserTask');
  expect(e.UserTask_2.$parent).toBe(e.Source.$parent);
  expect(e.SequenceFlow_2.$parent).toBe(e.Source.$parent);
  expect(e.SequenceFlow_2.sourceRef).toBe(e.Source);
  expect(e.SequenceFlow_2.targetRef).toBe(e.UserTask_2);
  expect(e.SourceLane.flowNodeRef.map(node => node.id)).toEqual(['Source', 'Occupied', 'UserTask_2']);
  expect(e.OtherLane.flowNodeRef ?? []).toEqual([]);

  expect(e.PlacementDiagram.plane.planeElement.map(di => di.id)).toEqual(
    prior.PlacementDiagram.plane.planeElement.map(di => di.id));
  const contents = e.PlacementDiagram_Second.plane.planeElement;
  expect(contents).toHaveLength(prior.PlacementDiagram_Second.plane.planeElement.length + 2);
  const box = node => contents.find(di => di.bpmnElement === node).bounds;
  const lane = box(e.SourceLane);
  const task = box(e.UserTask_2);
  expect(task.x).toBeGreaterThanOrEqual(lane.x);
  expect(task.y).toBeGreaterThanOrEqual(lane.y);
  expect(task.x + task.width).toBeLessThanOrEqual(lane.x + lane.width);
  expect(task.y + task.height).toBeLessThanOrEqual(lane.y + lane.height);
  for (const node of [e.Source, e.Occupied]) {
    const old = box(node);
    expect({ ...old }).toEqual({ ...prior[node.id + 'Shape_Second'].bounds });
    expect(task.x + task.width <= old.x || old.x + old.width <= task.x ||
      task.y + task.height <= old.y || old.y + old.height <= task.y).toBe(true);
  }
  const route = contents.find(di => di.bpmnElement === e.SequenceFlow_2);
  expect(route.$type).toBe('bpmndi:BPMNEdge');
  expect(route.waypoint.length).toBeGreaterThanOrEqual(2);
  for (const point of route.waypoint) {
    expect(point.x).toBeGreaterThanOrEqual(lane.x);
    expect(point.y).toBeGreaterThanOrEqual(lane.y);
    expect(point.x).toBeLessThanOrEqual(lane.x + lane.width);
    expect(point.y).toBeLessThanOrEqual(lane.y + lane.height);
  }

  // The new route and neighboring shapes leave no collision-free anchor near Source.
  // Suppress the action rather than covering an existing hit target.
  await item(page, /^Source task/).click();
  await expect(shape(page, 'Source')).toHaveClass(/selected/);
  await expect(action(page)).toHaveCount(0);

  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
  await redo(page).click();
  await expect(redo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(after);
});

test('clicking the neighboring task where the first anchor would overlap selects it without editing', async ({ page }) => {
  await page.goto('/');
  await open(page, placement.replace('x="260" y="100" width="120" height="76"', 'x="100" y="25" width="120" height="65"'));
  const before = await exportedXml(page);
  await shape(page, 'Source').click();
  await expect(shape(page, 'Source')).toHaveClass(/selected/);
  await action(page).click({ trial: true });
  await stage(page).focus();

  const source = await shape(page, 'Source').locator('rect').first().boundingBox();
  const neighbor = await shape(page, 'Occupied').locator('rect').first().boundingBox();
  const button = await action(page).boundingBox();
  const svg = stage(page).locator('svg');
  const viewBox = await svg.getAttribute('viewBox');
  // This point struck the button's original above-source anchor in Chromium.
  await page.mouse.click(neighbor.x + 24, neighbor.y + neighbor.height - 12);
  await expect(shape(page, 'Occupied')).toHaveClass(/selected/);
  await expect(shape(page, 'Source')).not.toHaveClass(/selected/);
  await expect(shape(page, 'UserTask_1')).toHaveCount(0);
  await expect(stage(page)).toBeFocused();
  await expect(stage(page).locator('[data-element][transform]')).toHaveCount(0);
  await expect(svg).toHaveAttribute('viewBox', viewBox);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);

  // The nearest remaining anchor puts the native button below the source.
  expect(button.y).toBeGreaterThan(source.y + source.height + 7);
  expect(button.y).toBeGreaterThan(neighbor.y + neighbor.height + 4);
});

test('Tab and Enter append from a StartEvent and return focus to the Canvas', async ({ page }) => {
  await page.goto('/');
  await open(page, placement
    .replace('<bpmn:task id="Source" name="Source task"/>', '<bpmn:startEvent id="Source" name="Source start"/>')
    .replace('x="100" y="100" width="120" height="76"', 'x="100" y="100" width="36" height="36"'));
  await item(page, /^Source start/).click();
  await stage(page).focus();
  await page.keyboard.press('Enter');
  await expect(undo(page)).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(action(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(shape(page, 'UserTask_1')).toHaveClass(/selected/);
  await expect(stage(page)).toBeFocused();
  await expect(stage(page).locator('[data-kind="edge"][data-element="SequenceFlow_1"]')).toHaveCount(1);
});

test('the button follows its shape through zoom, pan and viewport resize without enlarging the stage', async ({ page }) => {
  await page.goto('/');
  await open(page, placement);
  await item(page, /^Source task/).click();
  async function measure() {
    await expect(action(page)).toBeVisible();
    const sourceRect = shape(page, 'Source').locator('rect').first();
    // The renderer rounds SVG coordinates while the anchor uses the model bounds.
    // Wait for ResizeObserver and allow CSS-pixel rounding at fractional zoom.
    await expect.poll(async () => {
      const task = await sourceRect.boundingBox();
      const button = await action(page).boundingBox();
      return Math.max(Math.abs(button.x - task.x), Math.abs(task.y - button.y - button.height - 8));
    }).toBeLessThan(1.5);
    const frame = await stage(page).boundingBox();
    const task = await sourceRect.boundingBox();
    const button = await action(page).boundingBox();
    expect(button.x).toBeGreaterThanOrEqual(frame.x);
    expect(button.y).toBeGreaterThanOrEqual(frame.y);
    expect(button.x + button.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(button.y + button.height).toBeLessThanOrEqual(frame.y + frame.height);
    expect(await stage(page).evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
    return { frame, task, button };
  }
  const before = await measure();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const zoomed = await measure();
  expect(zoomed.task.width).toBeGreaterThan(before.task.width);

  await page.mouse.move(zoomed.frame.x + 10, zoomed.frame.y + 10);
  await page.mouse.down();
  await page.mouse.move(zoomed.frame.x + 42, zoomed.frame.y + 34, { steps: 4 });
  await page.mouse.up();
  const panned = await measure();
  expect(panned.task.x - zoomed.task.x).toBeCloseTo(32, 0);
  expect(panned.task.y - zoomed.task.y).toBeCloseTo(24, 0);
  await page.setViewportSize({ width: 900, height: 800 });
  await measure();
  await stage(page).focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Alt+ArrowRight');
  await expect(action(page)).toHaveCount(0);
  await expect(shape(page, 'Source')).toHaveClass(/selected/);
  await expect(undo(page)).toBeDisabled();
});

test('the action is absent for multiple selections, other element types, edges, Viewer and Compare', async ({ page }) => {
  await page.goto('/');
  await item(page, /^Review request/).click();
  await expect(action(page)).toBeVisible();
  await item(page, /^Request received/).click({ modifiers: ['Shift'] });
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await expect(action(page)).toHaveCount(0);
  for (const name of [/^Accept request\?/, /^ToReview/]) {
    await item(page, name).click();
    await expect(item(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(action(page)).toHaveCount(0);
  }
  await item(page, /^Review request/).click();
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await item(page, /^Review request/).click();
  await expect(item(page, /^Review request/)).toHaveAttribute('aria-pressed', 'true');
  await expect(action(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('button', { name: buttonName, exact: true })).toHaveCount(0);
});

test('the action is absent for duplicate DI, including unrendered shapes', async ({ page }) => {
  await page.goto('/');
  const cases = ['<dc:Bounds x="100" y="200" width="120" height="76"/>', ''].map(bounds => placement.replace(
    '</bpmndi:BPMNPlane>',
    `<bpmndi:BPMNShape id="DuplicateSourceShape" bpmnElement="Source">${bounds}</bpmndi:BPMNShape></bpmndi:BPMNPlane>`));
  for (const [index, xml] of cases.entries()) {
    await open(page, xml, 'ambiguous-' + index);
    await item(page, /^Source task/).first().click();
    await expect(item(page, /^Source task/).first()).toHaveAttribute('aria-pressed', 'true');
    await expect(stage(page).locator('button')).toHaveCount(0);
  }
});

test('no placement retains XML, selection and history and shows the existing error', async ({ page }) => {
  await page.goto('/');
  await open(page, placement.replace('x="0" y="0" width="540" height="330"', 'x="72" y="100" width="148" height="76"'));
  const before = await exportedXml(page);
  await item(page, /^Source task/).click();
  await action(page).click();
  await expect(page.getByRole('alert')).toContainText('No nearby space for a connected task in this container');
  await expect(action(page)).toBeFocused();
  await expect(shape(page, 'Source')).toHaveClass(/selected/);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
});
