import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const shape = (id, bounds, horizontal) => `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${horizontal === undefined ? '' : ` isHorizontal="${horizontal}"`}>${bounds ? `<dc:Bounds x="${bounds[0]}" y="${bounds[1]}" width="${bounds[2]}" height="${bounds[3]}"/>` : ''}</bpmndi:BPMNShape>`;
const poolA = shape('PoolA', [100, 100, 780, 180], true);
const diagram = (suffix, body) => `<bpmndi:BPMNDiagram id="D${suffix}"><bpmndi:BPMNPlane id="Plane${suffix}" bpmnElement="C${suffix}">${body}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`;
const diagramA = diagram('A', poolA + shape('A', [270, 145, 120, 75]));
const fixture = ({ pool = [100, 100, 780, 180], horizontal = true, child = [270, 145, 120, 75], extra = '' } = {}) => `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:placement">
  <bpmn:process id="PA"><bpmn:task id="A" name="Existing A"/></bpmn:process>
  <bpmn:process id="PB"><bpmn:task id="B" name="Existing B"/></bpmn:process>
  <bpmn:collaboration id="CA"><bpmn:participant id="PoolA" processRef="PA"/></bpmn:collaboration>
  <bpmn:collaboration id="CB"><bpmn:participant id="PoolB" processRef="PB"/></bpmn:collaboration>
  ${diagramA}
  ${diagram('B', (pool ? shape('PoolB', pool, horizontal) : '') + shape('B', child) + extra)}
</bpmn:definitions>`;

const button = (page, name) => page.getByRole('button', { name, exact: true });
const diagramPicker = page => page.getByRole('combobox', { name: 'Diagram', exact: true });
const canvasShape = (page, id) => page.getByTestId('diagram').locator(`[data-element="${id}"]`);
const rect = async (page, id) => canvasShape(page, id).locator('rect').first().evaluate(element => {
  const value = name => Number(element.getAttribute(name));
  return { x: value('x'), y: value('y'), width: value('width'), height: value('height') };
});

async function open(page, fileName, xml) {
  await page.getByLabel('Open BPMN').setInputFiles({
    name: fileName + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { level: 1, name: fileName, exact: true })).toBeVisible();
}

async function save(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x &&
  a.y < b.y + b.height && a.y + a.height > b.y;

function expectInside(rect, pool, horizontal) {
  expect(rect.x).toBeGreaterThanOrEqual(pool.x + (horizontal ? 28 : 0));
  expect(rect.y).toBeGreaterThanOrEqual(pool.y + (horizontal ? 0 : 28));
  expect(rect.x + rect.width).toBeLessThanOrEqual(pool.x + pool.width);
  expect(rect.y + rect.height).toBeLessThanOrEqual(pool.y + pool.height);
}

for (const [direction, pool, horizontal] of [
  ['horizontal', [100, 100, 780, 180], true],
  ['vertical', [100, 100, 300, 520], false],
]) {
  test(`palette places successive tasks inside the ${direction} pool without moving existing DI`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'pool-position', fixture({ pool, horizontal }));
    await diagramPicker(page).selectOption('DB');
    const baseline = await save(page);
    const poolBounds = await rect(page, 'PoolB');
    const oldTaskBounds = await rect(page, 'B');

    const occupied = [oldTaskBounds];
    for (const [label, id] of [['Task', 'Task_1'], ['User task', 'UserTask_1'], ['Service task', 'ServiceTask_1']]) {
      await button(page, label).click();
      await expect(canvasShape(page, id)).toBeVisible();
      const position = await rect(page, id);
      expect(position).toMatchObject({ width: 120, height: 76 });
      expectInside(position, poolBounds, horizontal);
      expect(occupied.some(obstacle => overlaps(position, obstacle))).toBe(false);
      occupied.push(position);
    }
    expect(await rect(page, 'PoolB')).toEqual(poolBounds);
    expect(await rect(page, 'B')).toEqual(oldTaskBounds);

    const beforeMove = await save(page);
    await page.keyboard.press('ArrowRight');
    const moved = await rect(page, 'ServiceTask_1');
    expect(moved).toEqual({ ...occupied.at(-1), x: occupied.at(-1).x + 4 });
    expectInside(moved, poolBounds, horizontal);
    expect(occupied.slice(0, -1).some(obstacle => overlaps(moved, obstacle))).toBe(false);
    const afterMove = await save(page);
    expect(afterMove).toContain(diagramA);
    expect(afterMove).toContain(shape('PoolB', pool, horizontal));
    expect(afterMove).toContain(shape('B', [270, 145, 120, 75]));

    const { elements, references } = bpmn.parse(afterMove).model;
    for (const id of ['Task_1', 'UserTask_1', 'ServiceTask_1']) {
      const index = elements.findIndex(element => element.id === id);
      expect(elements[elements[index].parent].id).toBe('PB');
      const di = references.filter(ref => ref.property === 'bpmnElement' && ref.target === index);
      expect(di.map(ref => elements[elements[ref.owner].parent].id)).toEqual(['PlaneB']);
    }

    await button(page, 'Undo').click();
    expect(await save(page)).toBe(beforeMove);
    await button(page, 'Undo').click();
    await expect(canvasShape(page, 'ServiceTask_1')).toHaveCount(0);
    await button(page, 'Undo').click();
    await button(page, 'Undo').click();
    expect(await save(page)).toBe(baseline);
    for (let redo = 0; redo < 4; redo++) await button(page, 'Redo').click();
    expect(await save(page)).toBe(afterMove);

    await open(page, 'pool-position-reopened', afterMove);
    await expect(canvasShape(page, 'Task_1')).toHaveCount(0);
    await diagramPicker(page).selectOption('DB');
    expect(await rect(page, 'ServiceTask_1')).toEqual(moved);
    expect(await save(page)).toBe(afterMove);
  });
}

for (const [reason, options, alert] of [
  ['full pool', { pool: [100, 100, 180, 120], child: [128, 100, 152, 120] }, 'No free space in this pool'],
  ['unplaced pool', { pool: null }, 'without one visible pool shape on this diagram'],
  ['invalid duplicate pool shape', { extra: shape('PoolB', [100, 100, 0, 180], true).replace('PoolB_di', 'DuplicatePoolB_di') },
    'without one visible pool shape on this diagram'],
]) {
  test(`palette does not change DI when placement is not known or possible · ${reason}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'pool-position-unavailable', fixture(options));
    await diagramPicker(page).selectOption('DB');
    const before = await save(page);
    await button(page, 'Task').click();
    await expect(page.getByRole('alert')).toContainText(alert);
    await expect(canvasShape(page, 'Task_1')).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await save(page)).toBe(before);
  });
}

test('palette can use an exact fit after the title band when no padded fit exists', async ({ page }) => {
  await page.goto('/');
  await open(page, 'exact-pool-position', fixture({ pool: [100, 100, 148, 76], child: [280, 100, 120, 76] }));
  await diagramPicker(page).selectOption('DB');
  await button(page, 'User task').click();
  await expect(canvasShape(page, 'UserTask_1')).toBeVisible();
  expect(await rect(page, 'UserTask_1')).toEqual({ x: 128, y: 100, width: 120, height: 76 });
});

for (const hasLabel of [false, true]) {
  test(`transparent groups do not fill the pool${hasLabel ? ' but an authored label is avoided' : ''}`, async ({ page }) => {
    const bounds = [138, 104, 728, 172];
    const label = { x: 130, y: 100, width: 128, height: 76 };
    const group = shape('Area', bounds).replace('</bpmndi:BPMNShape>', (hasLabel
      ? '<bpmndi:BPMNLabel><dc:Bounds x="130" y="100" width="128" height="76"/></bpmndi:BPMNLabel>' : '') +
      '</bpmndi:BPMNShape>');
    const xml = fixture({ extra: group }).replace('name="Existing B"/></bpmn:process>',
      'name="Existing B"/><bpmn:group id="Area" categoryValueRef="AreaValue"/></bpmn:process>')
      .replace(diagramA, '<bpmn:category id="AreaCategory"><bpmn:categoryValue id="AreaValue" value="Scope area"/></bpmn:category>' + diagramA);
    await page.goto('/');
    await open(page, 'pool-with-group', xml);
    await diagramPicker(page).selectOption('DB');
    const before = await save(page);
    const oldTask = await rect(page, 'B');
    const area = await rect(page, 'Area');
    const outline = canvasShape(page, 'Area').locator('rect');
    expect(await outline.evaluate(element => element.getAttribute('fill') ?? getComputedStyle(element).fill)).toBe('none');
    await button(page, 'Task').click();
    await expect(canvasShape(page, 'Task_1')).toBeVisible();
    const position = await rect(page, 'Task_1');
    expectInside(position, await rect(page, 'PoolB'), true);
    expect(overlaps(position, area)).toBe(true);
    expect(overlaps(position, oldTask)).toBe(false);
    expect(overlaps(position, label)).toBe(!hasLabel);
    expect(await save(page)).toContain(group);
    await button(page, 'Undo').click();
    expect(await save(page)).toBe(before);
  });
}
