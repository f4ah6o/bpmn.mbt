import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const svg = (page) => page.getByTestId('diagram').locator('svg');
const item = (page, id) => svg(page).locator(`[data-element="${id}"]`);
const shape = (page, id) => item(page, id).locator('rect').first();
const isGrid = (page) => page.getByRole('button', { name: 'Snap to grid', exact: true });
const isGuides = (page) => page.getByRole('button', { name: 'Snap to shapes', exact: true });
const undo = (page) => page.getByRole('button', { name: 'Undo', exact: true });

async function open(page, { fractional = false, boundary = false } = {}) {
  await page.goto('/');
  let xml = await readFile(new URL('./fixtures/arrange.bpmn', import.meta.url), 'utf8');
  xml = xml.replace('x="195" y="490"', 'x="245" y="490"');
  if (fractional) xml = xml.replace('x="80" y="60"', 'x="80.25" y="60"');
  if (boundary) {
    xml = xml
      .replace('<bpmn:flowNodeRef>B</bpmn:flowNodeRef>', '<bpmn:flowNodeRef>B</bpmn:flowNodeRef><bpmn:flowNodeRef>Timer</bpmn:flowNodeRef>')
      .replace('<bpmn:sequenceFlow', `<bpmn:boundaryEvent id="Timer" attachedToRef="B">
        <bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition>
      </bpmn:boundaryEvent><bpmn:sequenceFlow`)
      .replace('<bpmndi:BPMNEdge id="AB_di"', `<bpmndi:BPMNShape id="Timer_di" bpmnElement="Timer">
        <dc:Bounds x="297" y="142" width="36" height="36"/>
      </bpmndi:BPMNShape><bpmndi:BPMNEdge id="AB_di"`);
  }
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'snap.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { name: 'snap', exact: true })).toBeVisible();
}

async function screenPoint(page, x, y) {
  return svg(page).evaluate((el, { x, y }) => {
    const point = new DOMPoint(x, y).matrixTransform(el.getScreenCTM());
    return { x: point.x, y: point.y };
  }, { x, y });
}

async function drag(page, id, dx, dy, selector = 'rect') {
  const target = item(page, id).locator(selector).first();
  await expect(target).toBeVisible();
  const { x, y } = await target.evaluate(el => {
    const b = el.getBBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  const start = await screenPoint(page, x, y);
  const end = await screenPoint(page, x + dx, y + dy);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
}

test('grid is opt-in at any zoom and leaves clicks and exact inspector input alone', async ({ page }) => {
  await open(page);
  const a = shape(page, 'A');
  await expect(isGrid(page)).toHaveAttribute('aria-pressed', 'false');
  await drag(page, 'A', 15, 16);
  await page.mouse.up();
  await expect(a).not.toHaveAttribute('x', '100');
  await expect(a).not.toHaveAttribute('x', '80');
  await undo(page).click();
  await expect(a).toHaveAttribute('x', '80');

  await isGrid(page).press('Space');
  await expect(isGrid(page)).toHaveAttribute('aria-pressed', 'true');
  const fittedWidth = await svg(page).evaluate(el => el.viewBox.baseVal.width);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByLabel('Zoom level')).toHaveText('125%');
  await expect.poll(() => svg(page).evaluate(el => el.viewBox.baseVal.width)).toBeCloseTo(fittedWidth * 0.8);
  await drag(page, 'A', 15, 16);
  await expect(item(page, 'A')).toHaveAttribute('transform', 'translate(20 20)');
  await page.mouse.up();
  await expect(a).toHaveAttribute('x', '100');
  await expect(a).toHaveAttribute('y', '80');
  await undo(page).click();
  await expect(a).toHaveAttribute('x', '80');
  await expect(undo(page)).toBeDisabled();

  await item(page, 'A').click();
  await page.getByText('Size and position', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'X', exact: true }).fill('81.25');
  await page.getByRole('spinbutton', { name: 'Y', exact: true }).fill('63.5');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(a).toHaveAttribute('x', '81.25');
  await expect(a).toHaveAttribute('y', '63.5');
  await item(page, 'A').click();
  await undo(page).click();
  await expect(a).toHaveAttribute('x', '80');
  await expect(undo(page)).toBeDisabled();
});

test('shape guides preserve fractional coordinates and disappear on release or cancellation', async ({ page }) => {
  await open(page, { fractional: true });
  const b = shape(page, 'B');
  await isGuides(page).click();
  await expect(isGuides(page)).toHaveAttribute('aria-pressed', 'true');
  const lines = svg(page).locator('.drag-snap-guides');
  const guide = lines.locator('line[x1="80.25"][x2="80.25"]');
  await drag(page, 'B', -113, 3);
  await expect(guide).toHaveCSS('stroke', 'rgb(7, 92, 175)');
  await page.mouse.up();
  await expect(b).toHaveAttribute('x', '80.25');
  await expect(lines).toHaveCount(0);
  await undo(page).click();
  await expect(b).toHaveAttribute('x', '195');

  await drag(page, 'B', -113, 3);
  await expect(guide).toHaveCSS('stroke', 'rgb(7, 92, 175)');
  await page.getByTestId('diagram').dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true, pointerType: 'mouse' });
  await page.mouse.up();
  await expect(lines).toHaveCount(0);
  await expect(item(page, 'B')).not.toHaveAttribute('transform', /translate/);
  await expect(b).toHaveAttribute('x', '195');
  await expect(undo(page)).toBeDisabled();
});

test('a snapped group moves by one delta and undo restores the shapes and the connection', async ({ page }) => {
  await open(page);
  const a = shape(page, 'A');
  const b = shape(page, 'B');
  const edge = item(page, 'AB').locator('polyline').first();
  const points = await edge.getAttribute('points');
  await isGrid(page).click();
  await expect(isGrid(page)).toHaveAttribute('aria-pressed', 'true');
  await isGuides(page).click();
  await expect(isGuides(page)).toHaveAttribute('aria-pressed', 'true');
  const list = page.getByRole('complementary', { name: 'Diagram elements' });
  await list.getByRole('button', { name: /^First task/ }).click();
  await list.getByRole('button', { name: /^Middle task/ }).click({ modifiers: ['Shift'] });
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();

  await drag(page, 'A', 34, 16);
  // A's right edge is near B's original left edge, but B is moving with it.
  // A moving shape must not act as its own snap target.
  await expect(item(page, 'A')).toHaveAttribute('transform', 'translate(40 20)');
  await expect(item(page, 'B')).toHaveAttribute('transform', 'translate(40 20)');
  await page.mouse.up();
  await expect(a).toHaveAttribute('x', '120');
  await expect(a).toHaveAttribute('y', '80');
  await expect(b).toHaveAttribute('x', '235');
  await expect(b).toHaveAttribute('y', '140');
  await expect(edge).not.toHaveAttribute('points', points);
  await undo(page).click();
  await expect(b).toHaveAttribute('x', '195');
  await expect(a).toHaveAttribute('x', '80');
  await expect(edge).toHaveAttribute('points', points);
  await expect(undo(page)).toBeDisabled();
});

test('snapping cannot move a shape out of its lane', async ({ page }) => {
  await open(page);
  await isGrid(page).click();
  await expect(isGrid(page)).toHaveAttribute('aria-pressed', 'true');
  const b = shape(page, 'B');
  await drag(page, 'B', 7, 331);
  await page.mouse.up();
  await expect(page.getByRole('alert')).toContainText('Shape must fit inside its original container representation');
  await expect(b).toHaveAttribute('x', '195');
  await expect(b).toHaveAttribute('y', '120');
  await expect(undo(page)).toBeDisabled();
});

test('release outside before capture does not resume the drag on reentry', async ({ page }) => {
  await open(page, { fractional: true });
  await isGuides(page).click();
  await expect(isGuides(page)).toHaveAttribute('aria-pressed', 'true');
  const start = await screenPoint(page, 255, 160);
  const end = await screenPoint(page, 143, 163);
  const outside = await isGuides(page).boundingBox();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(outside.x + 3, outside.y + 3);
  await page.mouse.up();
  await page.mouse.move(end.x, end.y);
  await expect(svg(page).locator('.drag-snap-guides')).toHaveCount(0);
  await expect(item(page, 'B')).not.toHaveAttribute('transform', /translate/);
  await expect(shape(page, 'B')).toHaveAttribute('x', '195');
  await expect(undo(page)).toBeDisabled();

  // Ordinary shape clicks still reach the shape, including double-click editing.
  await item(page, 'B').dblclick();
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
});

test('an attached boundary event retains its unsnapped docking and undo', async ({ page }) => {
  await open(page, { boundary: true });
  await isGrid(page).click();
  await expect(isGrid(page)).toHaveAttribute('aria-pressed', 'true');
  await isGuides(page).click();
  await expect(isGuides(page)).toHaveAttribute('aria-pressed', 'true');
  const event = item(page, 'Timer').locator('ellipse').first();
  const cy = Number(await event.getAttribute('cy'));
  await drag(page, 'Timer', 0, 13, 'ellipse');
  await expect(svg(page).locator('.drag-snap-guides')).toHaveCount(0);
  await page.mouse.up();
  await expect(event).toHaveAttribute('cx', '315');
  await expect.poll(async () => Number(await event.getAttribute('cy')) - cy).toBeGreaterThanOrEqual(12);
  expect(Number(await event.getAttribute('cy')) - cy).toBeLessThanOrEqual(14);
  await undo(page).click();
  await expect(event).toHaveAttribute('cy', String(cy));
  await expect(undo(page)).toBeDisabled();
});
