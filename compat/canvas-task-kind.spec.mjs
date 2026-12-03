import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BpmnModdle } from 'bpmn-moddle';

const stage = page => page.getByTestId('diagram');
const element = (page, id) => stage(page).locator(`[data-element="${id}"]`);
const item = (page, name) => page.getByRole('complementary', { name: 'Diagram elements' }).getByRole('button', { name });
const trigger = page => stage(page).getByRole('button', { name: 'Change task type', exact: true });
const options = page => stage(page).getByRole('group', { name: 'Task types' });
const append = page => stage(page).getByRole('button', { name: 'Append user task', exact: true });
const undo = page => page.getByRole('button', { name: 'Undo', exact: true });
const redo = page => page.getByRole('button', { name: 'Redo', exact: true });

async function open(page, xml, title) {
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

const di = xml => xml.match(/<bpmndi:BPMNDiagram\b[\s\S]*<\/bpmndi:BPMNDiagram>/)?.[0];

test('pointer replacement preserves identity, connections, extension and DI in one edit', async ({ page }) => {
  await page.goto('/');
  const original = (await exportedXml(page)).replace('<bpmn:incoming>ToReview</bpmn:incoming>',
    '<bpmn:extensionElements><vendor:tag xmlns:vendor="urn:fixture" keep="yes"/></bpmn:extensionElements><bpmn:incoming>ToReview</bpmn:incoming>');
  await open(page, original, 'replace-compatible');
  const before = await exportedXml(page);
  await element(page, 'Review').click();
  const key = await element(page, 'Review').getAttribute('data-di-key');
  await expect(append(page)).toBeVisible();
  await trigger(page).click();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
  await trigger(page).click();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(options(page)).toHaveCount(0);
  await expect(stage(page)).toBeFocused();
  await expect(undo(page)).toBeDisabled();
  await trigger(page).click();
  await expect(options(page).getByRole('button', { name: 'User task', exact: true })).toHaveCount(0);
  await options(page).getByRole('button', { name: 'Service task', exact: true }).click();
  await expect(options(page)).toHaveCount(0);
  await expect(stage(page)).toBeFocused();
  await expect(element(page, 'Review')).toHaveClass(/selected/);
  await expect(element(page, 'Review')).toHaveAttribute('data-di-key', key);
  await expect(item(page, /Review request.*Service Task/)).toHaveAttribute('aria-pressed', 'true');
  const after = await exportedXml(page);
  expect(after).toContain('<vendor:tag xmlns:vendor="urn:fixture" keep="yes"/>');
  expect(di(before)).toBeTruthy();
  expect(di(after)).toBe(di(before));
  const { elementsById: e } = await new BpmnModdle().fromXML(after);
  expect(e.Review.$type).toBe('bpmn:ServiceTask');
  expect(e.Review.incoming).toEqual([e.ToReview]);
  expect(e.Review.outgoing).toEqual([e.ToDecision]);
  expect(e.ToReview.targetRef).toBe(e.Review);
  expect(e.ToDecision.sourceRef).toBe(e.Review);
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
  await redo(page).click();
  await expect(redo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(after);
});

test('Tab and Enter open and choose a type, while Escape restores focus and keeps the selection', async ({ page }) => {
  await page.goto('/');
  const before = await exportedXml(page);
  await item(page, /^Review request/).focus();
  await page.keyboard.press('Enter');
  await stage(page).focus();
  const openWithKeyboard = async () => {
    await page.keyboard.press('Tab');
    await expect(append(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(trigger(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(options(page).getByRole('button', { name: 'Task', exact: true })).toBeFocused();
  };
  await openWithKeyboard();
  await page.keyboard.press('Escape');
  await expect(options(page)).toHaveCount(0);
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(stage(page)).toBeFocused();
  await expect(element(page, 'Review')).toHaveClass(/selected/);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);

  await stage(page).focus();
  await openWithKeyboard();
  await page.keyboard.press('Shift+Tab');
  await expect(trigger(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(options(page)).toHaveCount(0);
  await expect(stage(page)).toBeFocused();

  await openWithKeyboard();
  await page.keyboard.press('Tab');
  await expect(options(page).getByRole('button', { name: 'Service task', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(item(page, /Review request.*Service Task/)).toHaveAttribute('aria-pressed', 'true');
  await expect(stage(page)).toBeFocused();
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
});

test('incompatible task data keeps the original XML, selection and history', async ({ page }) => {
  await page.goto('/');
  await open(page, (await exportedXml(page)).replace('<bpmn:userTask id="Review"',
    '<bpmn:userTask xmlns:c="http://camunda.org/schema/1.0/bpmn" c:assignee="reviewer" id="Review"'), 'replace-incompatible');
  const before = await exportedXml(page);
  await item(page, /^Review request/).click();
  await stage(page).focus();
  await page.keyboard.press('ArrowRight');
  await undo(page).click();
  await expect(redo(page)).toBeEnabled();
  await trigger(page).click();
  await options(page).getByRole('button', { name: 'Manual task', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('The new task type cannot retain assignee');
  await expect(stage(page)).toBeFocused();
  await expect(element(page, 'Review')).toHaveClass(/selected/);
  await expect(item(page, /Review request.*User Task/)).toHaveAttribute('aria-pressed', 'true');
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  expect(await exportedXml(page)).toBe(before);
});

test('the open panel leaves shape, route and label clicks available through zoom and scroll', async ({ page }) => {
  await page.goto('/');
  await page.setViewportSize({ width: 1440, height: 580 });
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const before = await exportedXml(page);
  for (const [id, selector] of [['Decision', 'polygon'], ['ToRevise', 'polyline'], ['ToApprove', 'text']]) {
    await item(page, /^Review request/).click();
    await trigger(page).click({ trial: true });
    const appendBox = await append(page).boundingBox();
    await trigger(page).click();
    await expect(options(page)).toBeVisible();
    expect(await append(page).boundingBox()).toEqual(appendBox);
    await stage(page).evaluate(el => el.scrollIntoView({ block: 'end' }));
    const target = element(page, id).locator(selector).first();
    const hit = await target.evaluate((node, selector) => {
      const rect = node.getBoundingClientRect();
      // Hit the route's bounding box away from the stroke and label.
      return selector === 'polyline'
        ? { x: rect.x + rect.width * 0.75, y: rect.y + rect.height * 0.25 }
        : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }, selector);
    const hitElement = await page.evaluate(({ x, y }) => {
      const node = document.elementFromPoint(x, y);
      return { id: node?.closest('[data-element]')?.getAttribute('data-element'), tag: node?.tagName };
    }, hit);
    expect(hitElement.id).toBe(id);
    if (selector === 'polyline') expect(hitElement.tag).toBe('polyline');
    if (selector === 'text') expect(hitElement.tag).toMatch(/^(?:text|tspan)$/);
    await page.mouse.click(hit.x, hit.y);
    await expect(element(page, id)).toHaveClass(/selected/);
    await expect(options(page)).toHaveCount(0);
  }
  await expect(undo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
  await item(page, /^Review request/).click();
  await append(page).click();
  await expect(element(page, 'UserTask_1')).toHaveClass(/selected/);
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
});

const lanePanelStyles = {
  normal: '',
  '299px footprint': '.canvas-kind-options { width: 299px; }',
  'monospace fallback': '.canvas-kind-options { font-family: "Missing BPMN test font", monospace; font-size: 15px; }',
};

for (const [variant, style] of Object.entries(lanePanelStyles)) {
  test(`a task in its own lane offers replacement alongside Append (${variant})`, async ({ page }) => {
    await page.goto('/');
    const fixture = await readFile(new URL('./fixtures/auto-placement.bpmn', import.meta.url), 'utf8');
    await open(page, fixture, 'replace-lane');
    if (style) await page.addStyleTag({ content: style });
    const before = await exportedXml(page);
    await item(page, /^Source task/).click();
    await append(page).click({ trial: true });
    const appendBox = await append(page).boundingBox();
    await trigger(page).click();
    await expect(options(page)).toBeVisible();
    await expect(append(page)).toBeVisible();
    expect(await append(page).boundingBox()).toEqual(appendBox);

    const panel = await options(page).boundingBox();
    const frame = await stage(page).boundingBox();
    expect(panel.width).toBeLessThanOrEqual(Math.min(280, frame.width - 16));
    if (variant === '299px footprint') expect(panel.width).toBe(280);
    expect(panel.x).toBeGreaterThanOrEqual(frame.x);
    expect(panel.y).toBeGreaterThanOrEqual(frame.y);
    expect(panel.x + panel.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(panel.y + panel.height).toBeLessThanOrEqual(frame.y + frame.height);
    const layout = await options(page).evaluate(panel => ({
      overflow: [panel.scrollWidth - panel.clientWidth, panel.scrollHeight - panel.clientHeight],
      buttons: Array.from(panel.querySelectorAll('button'), button => {
        const bounds = button.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(button);
        const lines = Array.from(range.getClientRects());
        return {
          name: button.textContent,
          height: bounds.height,
          overflow: [button.scrollWidth - button.clientWidth, button.scrollHeight - button.clientHeight],
          lines: lines.length,
          textFits: lines.length > 0 && lines.every(line => line.left >= bounds.left &&
            line.top >= bounds.top && line.right <= bounds.right && line.bottom <= bounds.bottom),
        };
      }),
    }));
    expect(layout.overflow).toEqual([0, 0]);
    expect(layout.buttons).toHaveLength(7);
    for (const button of layout.buttons) {
      expect(button.height, button.name).toBeGreaterThanOrEqual(36);
      expect(button.overflow, button.name).toEqual([0, 0]);
      expect(button.textFits, button.name).toBe(true);
    }
    const longLabel = 'Business rule task';
    if (variant === 'monospace fallback') {
      expect(layout.buttons.find(button => button.name === longLabel).lines).toBeGreaterThan(1);
    }

    if (style) {
      const neighbor = element(page, 'Occupied').locator('tspan').first();
      await neighbor.hover();
      await expect(neighbor.and(page.locator(':hover'))).toHaveCount(1);
      await neighbor.click();
      await expect(element(page, 'Occupied')).toHaveClass(/selected/);
      await expect(options(page)).toHaveCount(0);
      await item(page, /^Source task/).click();
      await stage(page).focus();
      await page.keyboard.press('Tab');
      await expect(append(page)).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(trigger(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(options(page).getByRole('button', { name: 'User task', exact: true })).toBeFocused();
      for (let index = 0; index < 4; index++) await page.keyboard.press('Tab');
      await expect(options(page).getByRole('button', { name: longLabel, exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(item(page, /Source task.*Business Rule Task/)).toHaveAttribute('aria-pressed', 'true');
    } else {
      await options(page).getByRole('button', { name: 'User task', exact: true }).click();
      await expect(item(page, /Source task.*User Task/)).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(stage(page)).toBeFocused();
    await undo(page).click();
    await expect(undo(page)).toBeDisabled();
    expect(await exportedXml(page)).toBe(before);

    if (style) {
      await item(page, /^Source task/).click();
      expect(await append(page).boundingBox()).toEqual(appendBox);
      await append(page).click();
      await expect(element(page, 'UserTask_1')).toHaveClass(/selected/);
      await undo(page).click();
      await expect(undo(page)).toBeDisabled();
      expect(await exportedXml(page)).toBe(before);
    }
  });
}

test('a dense lane keeps the existing Append button and neighboring task available', async ({ page }) => {
  await page.goto('/');
  const fixture = await readFile(new URL('./fixtures/auto-placement.bpmn', import.meta.url), 'utf8');
  const blockers = [['TopTask', 0, 55], ['BottomTask', 200, 130]];
  const dense = fixture
    .replace('</bpmn:lane>', blockers.map(([id]) => `<bpmn:flowNodeRef>${id}</bpmn:flowNodeRef>`).join('') + '</bpmn:lane>')
    .replace('</bpmn:process>', blockers.map(([id]) => `<bpmn:task id="${id}"/>`).join('') + '</bpmn:process>')
    .replace('</bpmndi:BPMNPlane>', blockers.map(([id, y, height]) =>
      `<bpmndi:BPMNShape id="${id}Shape" bpmnElement="${id}"><dc:Bounds x="0" y="${y}" width="540" height="${height}"/></bpmndi:BPMNShape>`,
    ).join('') + '</bpmndi:BPMNPlane>');
  await open(page, dense, 'replace-dense');
  const before = await exportedXml(page);
  // The tasks above and below leave room for Append but no safe panel footprint.
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await item(page, /^Source task/).click();
  await expect(append(page)).toBeVisible();
  await expect(trigger(page)).toHaveCount(0);
  await element(page, 'Occupied').click();
  await expect(element(page, 'Occupied')).toHaveClass(/selected/);
  await expect(undo(page)).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);
});

test('only a single eligible Task with unique authored DI offers replacement', async ({ page }) => {
  await page.goto('/');
  const original = await exportedXml(page);
  await item(page, /^Review request/).click();
  await expect(trigger(page)).toBeVisible();
  await item(page, /^Request received/).click({ modifiers: ['Shift'] });
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await expect(trigger(page)).toHaveCount(0);
  for (const name of [/^Request received/, /^Accept request\?/, /^ToReview/]) {
    await item(page, name).click();
    await expect(item(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(trigger(page)).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Viewer', exact: true }).click();
  await item(page, /^Review request/).click();
  await expect(trigger(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Modeler', exact: true }).click();
  const duplicateBounds = '<dc:Bounds xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" x="100" y="200" width="120" height="76"/>';
  for (const [i, bounds] of [duplicateBounds, ''].entries()) {
    await open(page, original.replace('</bpmndi:BPMNPlane>',
      `<bpmndi:BPMNShape id="DuplicateReview" bpmnElement="Review">${bounds}</bpmndi:BPMNShape></bpmndi:BPMNPlane>`), 'replace-ambiguous-' + i);
    await expect(element(page, 'Review')).toHaveCount(bounds ? 2 : 1);
    await item(page, /^Review request/).first().click();
    await expect(item(page, /^Review request/).first()).toHaveAttribute('aria-pressed', 'true');
    await expect(stage(page).locator('.canvas-kind-trigger')).toHaveCount(0);
  }
});
