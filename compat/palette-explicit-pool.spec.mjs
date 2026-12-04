import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const firstProcess = '<bpmn:process id="PA"><bpmn:task id="A" name="Prepare"/><bpmn:task id="A2" name="Publish"/><bpmn:sequenceFlow id="KeepFlow" name="Approved" sourceRef="A" targetRef="A2"/></bpmn:process>';
const flow = '<bpmndi:BPMNEdge id="KeepFlow_di" bpmnElement="KeepFlow"><di:waypoint x="390" y="182"/><di:waypoint x="540" y="182"/></bpmndi:BPMNEdge>';
const shape = (id, [x, y, w, h], orientation = '') =>
  `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${orientation}><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/></bpmndi:BPMNShape>`;
const firstPool = shape('PoolA', [100, 100, 780, 180], ' isHorizontal="true"');
const fixture = ({ vertical = false, processRef = 'PB', lane = '', duplicate = false, otherOwner = false, otherView = false,
  typed = false } = {}) => {
  const laneSet = '<bpmn:laneSet id="LaneSet"><bpmn:lane id="Assigned" name="Assigned"/></bpmn:laneSet>';
  const poolBox = vertical ? [100, 330, 300, 520] : [100, 330, 780, 180];
  const secondPool = shape('PoolB', poolBox, ` isHorizontal="${!vertical}"`);
  const lanes = lane === 'first'
    ? shape('Assigned', [128, 100, 752, 180], ' isHorizontal="true"')
    : lane === 'second' ? shape('Assigned', [128, 330, 752, 180], ' isHorizontal="true"') : '';
  const collaboration = typed ? 'rootElement' : 'collaboration';
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:tns="urn:explicit" xmlns:foreign="urn:foreign" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="urn:explicit">
  ${lane === 'first' ? firstProcess.replace('<bpmn:task id="A"', laneSet + '<bpmn:task id="A"') : firstProcess}
  ${lane === 'second' ? `<bpmn:process id="PB">${laneSet}</bpmn:process>` : '<bpmn:process id="PB"/>'}
  <bpmn:${collaboration} id="Shared"${typed ? ' xsi:type="bpmn:tCollaboration"' : ''}><bpmn:participant id="PoolA" name="Customer" processRef="PA"/><bpmn:participant id="PoolB" name="Reviewer"${processRef ? ` processRef="${processRef}"` : ''}/></bpmn:${collaboration}>
  ${otherOwner ? '<bpmn:collaboration id="Other"><bpmn:participant id="OtherPool" processRef="tns:PB"/></bpmn:collaboration>' : ''}
  <bpmndi:BPMNDiagram id="ActiveDiagram"><bpmndi:BPMNPlane id="ActivePlane" bpmnElement="Shared">
    ${firstPool}${shape('A', [270, 145, 120, 75])}${shape('A2', [540, 145, 120, 75])}${secondPool}${lanes}
    ${duplicate ? shape('PoolB', [100, 330, 780, 0]).replace('PoolB_di', 'PoolB_duplicate_di') : ''}
    ${flow}
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
  ${otherOwner ? `<bpmndi:BPMNDiagram id="OtherDiagram"><bpmndi:BPMNPlane id="OtherPlane" bpmnElement="Other">${shape('OtherPool', poolBox)}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>` : ''}
  ${otherView ? `<bpmndi:BPMNDiagram id="CustomerDiagram"><bpmndi:BPMNPlane id="CustomerPlane" bpmnElement="Shared">${firstPool}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>` : ''}
</bpmn:definitions>`;
};

const button = (page, name) => page.getByRole('button', { name, exact: true });
const sidebar = (page, name) => page.getByRole('complementary', {name: 'Diagram elements', exact: true})
  .getByRole('button', { name: name + ' Participant', exact: true });
const shapeGroup = (page, id) => page.getByTestId('diagram').locator(`[data-element="${id}"]`);
const boundsOf = (page, id, select = 'rect, ellipse, polygon') => shapeGroup(page, id).locator(select).first().evaluate(element => {
  const { x, y, width, height } = element.getBBox();
  return { x, y, width, height };
});
async function open(page, name, xml) {
  await page.getByLabel('Open BPMN').setInputFiles({ name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}
async function save(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

const supported = [
  ['User task', 'UserTask'], ['Start event', 'StartEvent'], ['Task', 'Task'], ['Service task', 'ServiceTask'],
  ['End event', 'EndEvent'], ['Catch event', 'IntermediateCatchEvent'], ['Exclusive gateway', 'ExclusiveGateway'],
  ['Parallel gateway', 'ParallelGateway'],
];
const overlaps = (a, b) => a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y;

for (const [source, vertical] of [['sidebar', false], ['canvas', true]]) {
  test(`selecting an empty white-box pool from the ${source} allows explicit palette placement`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'choose-reviewer-pool', fixture({ vertical, typed: vertical, processRef: vertical ? 'tns:PB' : 'PB' }));
    const before = await save(page);
    const pool = await boundsOf(page, 'PoolB');
    const firstBounds = await boundsOf(page, 'PoolA');
    const obstacles = [];
    for (const [label, type] of supported) {
      if (source === 'sidebar') await sidebar(page, 'Reviewer').click();
      else await shapeGroup(page, 'PoolB').locator('rect').first().click({ position: { x: 8, y: 8 } });
      await expect(shapeGroup(page, 'PoolB')).toHaveClass(/\bselected\b/);
      await button(page, label).click();
      const id = type + '_1';
      await expect(shapeGroup(page, id)).toHaveClass(/\bselected\b/);
      const boxes = [await boundsOf(page, id)];
      if (/Event$|Gateway$/.test(type)) boxes.push(await boundsOf(page, id, 'text'));
      for (const box of boxes) {
        expect(box.x).toBeGreaterThanOrEqual(pool.x + (vertical ? 0 : 28));
        expect(box.y).toBeGreaterThanOrEqual(pool.y + (vertical ? 28 : 0));
        expect(box.x + box.width).toBeLessThanOrEqual(pool.x + pool.width);
        expect(box.y + box.height).toBeLessThanOrEqual(pool.y + pool.height);
        expect(obstacles.some(obstacle => overlaps(box, obstacle))).toBe(false);
      }
      obstacles.push(...boxes);
      if (type === 'UserTask') {
        const first = await save(page);
        // Placement selects the created node; another click must not infer its pool.
        await button(page, 'Start event').click();
        await expect(page.getByRole('alert')).toContainText('multiple pools');
        expect(await save(page)).toBe(first);
      }
    }
    const after = await save(page);
    expect(after).toContain(firstProcess);
    expect(after).toContain(firstPool);
    expect(after).toContain(flow);
    expect(await boundsOf(page, 'PoolA')).toEqual(firstBounds);
    expect(await boundsOf(page, 'PoolB')).toEqual(pool);
    const { elements, references } = bpmn.parse(after).model;
    for (const [, type] of supported) {
      const index = elements.findIndex(element => element.id === type + '_1');
      expect(elements[elements[index].parent].id).toBe('PB');
      const di = references.filter(ref => ref.property === 'bpmnElement' && ref.target === index);
      expect(di.map(ref => elements[elements[ref.owner].parent].id)).toEqual(['ActivePlane']);
    }

    for (const _ of supported) await button(page, 'Undo').click();
    expect(await save(page)).toBe(before);
    for (const _ of supported) await button(page, 'Redo').click();
    expect(await save(page)).toBe(after);
    await open(page, 'reviewer-pool-reopened', after);
    await expect(shapeGroup(page, 'ParallelGateway_1')).toBeVisible();
    expect(await save(page)).toBe(after);
  });
}

for (const [name, options] of [
  ['no selection', {}], ['multiple selected pools', {}],
  ['black-box pool', { processRef: '' }], ['unresolved process', { processRef: 'Missing' }],
  ['foreign process QName', { processRef: 'foreign:PB' }], ['shared process in the same collaboration', { processRef: 'tns:PA' }],
  ['shared process in another diagram', { otherOwner: true }], ['selected pool has a lane', { lane: 'second' }],
  ['duplicate DI with invalid bounds', { duplicate: true }], ['selection from a different plane', { otherView: true }],
]) {
  test(`palette does not infer or guess a multi-pool owner · ${name}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'no-explicit-pool', fixture(options));
    if (name !== 'no selection') await sidebar(page, 'Reviewer').click();
    if (name === 'multiple selected pools') await sidebar(page, 'Customer').click({ modifiers: ['Shift'] });
    if (name === 'selection from a different plane') {
      await page.getByRole('combobox', { name: 'Diagram', exact: true }).selectOption('CustomerDiagram');
      await expect(shapeGroup(page, 'PoolB')).toHaveCount(0);
    }
    const before = await save(page);
    await button(page, 'User task').click();
    await expect(page.getByRole('alert')).toContainText('multiple pools');
    await expect(shapeGroup(page, 'UserTask_1')).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await save(page)).toBe(before);
  });
}

test('a lane in the other pool does not block the selected lane-free pool', async ({ page }) => {
  await page.goto('/');
  await open(page, 'other-pool-has-lane', fixture({ lane: 'first' }));
  await expect(shapeGroup(page, 'Assigned')).toBeVisible();
  const lane = await boundsOf(page, 'Assigned');
  await sidebar(page, 'Reviewer').click();
  await button(page, 'Task').click();
  await expect(shapeGroup(page, 'Task_1')).toBeVisible();
  expect(await boundsOf(page, 'Assigned')).toEqual(lane);
  const { elements } = bpmn.parse(await save(page)).model;
  const task = elements.find(element => element.id === 'Task_1');
  expect(elements[task.parent].id).toBe('PB');
});
