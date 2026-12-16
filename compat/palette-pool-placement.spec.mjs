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

const nodeBounds = (page, id) => canvasShape(page, id).locator('ellipse, polygon, rect').first().evaluate(element => {
  const { x, y, width, height } = element.getBBox();
  return { x, y, width, height };
});
const labelBounds = (page, id) => canvasShape(page, id).locator('text').first().evaluate(element => {
  const { x, y, width, height } = element.getBBox();
  return { x, y, width, height };
});

for (const [direction, pool, horizontal] of [
  ['horizontal', [100, 100, 780, 180], true],
  ['vertical', [100, 100, 300, 520], false],
]) {
  test(`palette places events, gateways and their outside labels inside a ${direction} pool`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'pool-event-placement', fixture({ pool, horizontal }));
    await diagramPicker(page).selectOption('DB');
    const poolBounds = await rect(page, 'PoolB');
    const oldTask = await rect(page, 'B');
    const baseline = await save(page);
    const obstacles = [oldTask];
    const entries = [
      ['Start event', 'StartEvent_1', 36], ['Task', 'Task_1'],
      ['End event', 'EndEvent_1', 36], ['Catch event', 'IntermediateCatchEvent_1', 36],
      ['Exclusive gateway', 'ExclusiveGateway_1', 54], ['Parallel gateway', 'ParallelGateway_1', 54],
    ];
    for (const [name, id, size] of entries) {
      await button(page, name).click();
      const body = await nodeBounds(page, id);
      expect(body.width).toBeCloseTo(size ?? 120, 3);
      expect(body.height).toBeCloseTo(size ?? 76, 3);
      const footprint = [body];
      if (size) {
        const label = await labelBounds(page, id);
        expect(label.y).toBeGreaterThanOrEqual(body.y + body.height);
        expect(label.width).toBeGreaterThan(0);
        await expect(canvasShape(page, id).locator('text')).toHaveText(name);
        footprint.push(label);
      }
      for (const bounds of footprint) {
        expectInside(bounds, poolBounds, horizontal);
        expect(obstacles.some(obstacle => overlaps(bounds, obstacle))).toBe(false);
      }
      obstacles.push(...footprint);
    }
    expect(await rect(page, 'PoolB')).toEqual(poolBounds);
    expect(await rect(page, 'B')).toEqual(oldTask);
    const initialGateway = await nodeBounds(page, 'ParallelGateway_1');
    const beforeMove = await save(page);
    await page.keyboard.press('ArrowRight');
    const moved = await nodeBounds(page, 'ParallelGateway_1');
    expect(moved.x).toBeCloseTo(initialGateway.x + 4, 3);
    expect(moved.y).toBeCloseTo(initialGateway.y, 3);
    expectInside(await labelBounds(page, 'ParallelGateway_1'), poolBounds, horizontal);
    const after = await save(page);
    expect(after).toContain(diagramA);
    expect(after).toContain(shape('PoolB', pool, horizontal));
    expect(after).toContain(shape('B', [270, 145, 120, 75]));
    const { elements, references } = bpmn.parse(after).model;
    for (const [, id] of entries) {
      const element = elements.findIndex(entry => entry.id === id);
      expect(elements[elements[element].parent].id).toBe('PB');
      const di = references.filter(ref => ref.property === 'bpmnElement' && ref.target === element);
      expect(di.map(ref => elements[elements[ref.owner].parent].id)).toEqual(['PlaneB']);
      expect(elements.some(entry => entry.type_name === 'bpmndi:BPMNLabel' && entry.parent === di[0].owner)).toBe(false);
    }
    await button(page, 'Undo').click();
    expect(await save(page)).toBe(beforeMove);
    for (let index = 0; index < entries.length; index++) await button(page, 'Undo').click();
    expect(await save(page)).toBe(baseline);
    for (let index = 0; index <= entries.length; index++) await button(page, 'Redo').click();
    expect(await save(page)).toBe(after);
    await open(page, 'pool-event-placement-reopened', after);
    await expect(canvasShape(page, 'ParallelGateway_1')).toHaveCount(0);
    await diagramPicker(page).selectOption('DB');
    expect(await nodeBounds(page, 'ParallelGateway_1')).toEqual(moved);
    expect(await save(page)).toBe(after);
  });
}

test('a narrow pool can fit a labelled end event without fitting a task', async ({ page }) => {
  await page.goto('/');
  await open(page, 'narrow-event-pool', fixture({ pool: [100, 100, 119, 90] }));
  await diagramPicker(page).selectOption('DB');
  await button(page, 'End event').click();
  expectInside(await nodeBounds(page, 'EndEvent_1'), await rect(page, 'PoolB'), true);
  expectInside(await labelBounds(page, 'EndEvent_1'), await rect(page, 'PoolB'), true);
  const after = await save(page);
  await button(page, 'Task').click();
  await expect(page.getByRole('alert')).toContainText('No free space in this pool for Task');
  expect(await save(page)).toBe(after);
});

for (const [reason, options, name, error] of [
  ['body fits but label does not', { pool: [100, 100, 105, 51] }, 'End event', 'No free space in this pool'],
  ['pool has no visible shape', { pool: null }, 'Exclusive gateway', 'without one visible pool shape on this diagram'],
]) {
  test(`palette leaves document and history unchanged if ${reason}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'no-event-placement', fixture(options));
    await diagramPicker(page).selectOption('DB');
    const baseline = await save(page);
    await button(page, name).click();
    await expect(page.getByRole('alert')).toContainText(error);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await save(page)).toBe(baseline);
  });
}

for (const colliding of [false, true]) {
  test(`a task ${colliding ? 'moves only to avoid' : 'keeps its previous position beside'} the outside label of an existing event`, async ({ page }) => {
    const extra = shape('Prior', [colliding ? 190 : 550, 64, 36, 36]);
    const input = fixture({ extra }).replace('<bpmn:process id="PB">',
      '<bpmn:process id="PB"><bpmn:startEvent id="Prior" name="Preexisting start"/>');
    await page.goto('/');
    await open(page, 'task-next-to-outside-label', input);
    await diagramPicker(page).selectOption('DB');
    const previousTask = { x: 136, y: 108, width: 120, height: 76 };
    const external = await labelBounds(page, 'Prior');
    expect(overlaps(external, previousTask)).toBe(colliding);
    await button(page, 'Task').click();
    const task = await rect(page, 'Task_1');
    if (colliding) expect(task).not.toEqual(previousTask);
    else expect(task).toEqual(previousTask);
    expect(overlaps(task, external)).toBe(false);
    expect(await save(page)).toContain(extra);
  });
}

for (const [kind, labelX, collision] of [
  ['near authored', 128, true], ['far authored', 615, false], ['implicit near', undefined, true], ['implicit far', undefined, false],
]) {
  test(`palette avoids existing ${kind} flow lettering, not its line`, async ({ page }) => {
    const breakPoint = { x: 165, y: 120 };
    const edgeLabel = labelX === undefined ? '' :
      `<bpmndi:BPMNLabel><dc:Bounds x="${labelX}" y="100" width="100" height="28"/></bpmndi:BPMNLabel>`;
    // Balance the two path lengths at the candidate for the near case.
    // With no detour the same bend lies well before the label anchor.
    const detour = kind === 'implicit near' ? '<di:waypoint x="390" y="303"/>' : '';
    const edge = `<bpmndi:BPMNEdge id="Flow_di" bpmnElement="Flow"><di:waypoint x="390" y="182.5"/>${detour}<di:waypoint x="${breakPoint.x}" y="${breakPoint.y}"/><di:waypoint x="570" y="182.5"/>${edgeLabel}</bpmndi:BPMNEdge>`;
    const next = shape('Next', [570, 145, 120, 75]);
    const input = name => fixture({ extra: next + edge }).replace('targetNamespace="urn:placement"',
      'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:placement"')
      .replace('name="Existing B"/></bpmn:process>', 'name="Existing B"/><bpmn:task id="Next" name="Next task"/>' +
        `<bpmn:sequenceFlow id="Flow" sourceRef="B" targetRef="Next"${name ? ' name="Urgent requests"' : ''}/></bpmn:process>`);
    await page.goto('/');
    await open(page, 'unnamed-flow', input(false));
    await diagramPicker(page).selectOption('DB');
    await expect(canvasShape(page, 'Flow').locator('text')).toHaveCount(0);
    await button(page, 'Start event').click();
    const originalBody = await nodeBounds(page, 'StartEvent_1');
    const originalLabel = await labelBounds(page, 'StartEvent_1');
    // The edge can cross the old candidate without acting as an obstacle.
    expect(breakPoint.x).toBeGreaterThan(originalBody.x);
    expect(breakPoint.x).toBeLessThan(originalBody.x + originalBody.width);
    expect(breakPoint.y).toBeGreaterThan(originalBody.y);
    expect(breakPoint.y).toBeLessThan(originalBody.y + originalBody.height);
    await save(page);

    await open(page, 'named-flow', input(true));
    await diagramPicker(page).selectOption('DB');
    const baseline = await save(page);
    const flowText = await labelBounds(page, 'Flow');
    expect(overlaps(flowText, originalBody) || overlaps(flowText, originalLabel)).toBe(collision);
    await button(page, 'Start event').click();
    const body = await nodeBounds(page, 'StartEvent_1');
    const label = await labelBounds(page, 'StartEvent_1');
    if (collision) expect(body).not.toEqual(originalBody);
    else expect(body).toEqual(originalBody);
    for (const placed of [body, label]) {
      expectInside(placed, await rect(page, 'PoolB'), true);
      expect(overlaps(placed, flowText)).toBe(false);
    }
    expect(await labelBounds(page, 'Flow')).toEqual(flowText);
    expect(await save(page)).toContain(edge);
    await button(page, 'Undo').click();
    expect(await save(page)).toBe(baseline);
  });
}
