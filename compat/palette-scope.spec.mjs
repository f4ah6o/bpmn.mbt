import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const firstProcess = '<bpmn:process id="First"><bpmn:startEvent id="A"/></bpmn:process>';
const firstDiagram = '<bpmndi:BPMNDiagram id="FirstDiagram"><bpmndi:BPMNPlane id="FirstPlane" bpmnElement="First"><bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="120" y="120" width="36" height="36"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram>';
const secondProcess = '<bpmn:process id="Second"><bpmn:startEvent id="B"/></bpmn:process>';
const secondRef = 'bpmnElement="scope:Second"';
const fixture = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:tns="urn:scope" xmlns:scope="urn:scope" targetNamespace="urn:scope">
  ${firstProcess}
  ${secondProcess}
  ${firstDiagram}
  <bpmndi:BPMNDiagram id="SecondDiagram"><bpmndi:BPMNPlane id="SecondPlane" ${secondRef}><bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="120" y="120" width="36" height="36"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const button = (page, name) => page.getByRole('button', { name, exact: true });
const item = (page, name, pressed) => page.getByRole('complementary', { name: 'Diagram elements', exact: true })
  .getByRole('button', { name, exact: true, pressed });
const diagram = page => page.getByRole('combobox', { name: 'Diagram', exact: true });

async function open(page, name, xml) {
  await page.getByLabel('Open BPMN').setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

async function exportedXml(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

const collaborationFixture = (twoPools = true) => `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:scope="urn:scoped-pools" targetNamespace="urn:scoped-pools">
  <bpmn:process id="First"><bpmn:task id="A" name="First task"/></bpmn:process>
  ${twoPools ? '<bpmn:process id="Second"><bpmn:task id="B" name="Second task"/></bpmn:process>' : ''}
  ${twoPools ? '' : '<bpmn:collaboration id="Other"><bpmn:participant id="OtherA"/><bpmn:participant id="OtherB"/></bpmn:collaboration>'}
  <bpmn:collaboration id="C">
    <bpmn:participant id="PoolA" name="First pool" processRef="First"/>
    ${twoPools ? '<bpmn:participant id="PoolB" name="Second pool" processRef="Second"/>' : ''}
  </bpmn:collaboration>
  <bpmndi:BPMNDiagram id="Diagram"><bpmndi:BPMNPlane id="Plane" bpmnElement="${twoPools ? 'C' : 'scope:C'}">
    <bpmndi:BPMNShape id="PoolA_di" bpmnElement="PoolA" isHorizontal="true"><dc:Bounds x="100" y="100" width="780" height="180"/></bpmndi:BPMNShape>
    ${twoPools ? '<bpmndi:BPMNShape id="PoolB_di" bpmnElement="PoolB" isHorizontal="true"><dc:Bounds x="100" y="330" width="780" height="180"/></bpmndi:BPMNShape>' : ''}
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="270" y="145" width="120" height="75"/></bpmndi:BPMNShape>
    ${twoPools ? '<bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="270" y="375" width="120" height="75"/></bpmndi:BPMNShape>' : ''}
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
  ${twoPools ? '' : '<bpmndi:BPMNDiagram id="OtherDiagram"><bpmndi:BPMNPlane id="OtherPlane" bpmnElement="Other"/></bpmndi:BPMNDiagram>'}
</bpmn:definitions>`;

const twoPools = collaborationFixture();
const typedCollaboration = twoPools.replace('<bpmn:collaboration id="C">', '<bpmn:rootElement xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmn:tCollaboration" id="C">')
  .replace('</bpmn:collaboration>', '</bpmn:rootElement>');
const taskAction = ['Task', 'Task'];
const standaloneActions = [
  taskAction, ['UserTask', 'User task'], ['ServiceTask', 'Service task'],
  ['StartEvent', 'Start event'], ['EndEvent', 'End event'], ['IntermediateCatchEvent', 'Catch event'],
  ['ExclusiveGateway', 'Exclusive gateway'], ['ParallelGateway', 'Parallel gateway'],
  ['SubProcess', 'Subprocess'], ['TextAnnotation', 'Annotation'], ['Lane', 'Lane'],
];
for (const [label, xml, name, id, kind, actions] of [
  ['Collaboration', twoPools, 'Second pool', 'PoolB', 'Participant', [taskAction]],
  ['Collaboration', twoPools, 'Second task', 'B', 'Task', standaloneActions],
  ['explicit Collaboration type', typedCollaboration, 'Second pool', 'PoolB', 'Participant', [taskAction]],
  ['explicit Collaboration type', typedCollaboration, 'Second task', 'B', 'Task', [taskAction]],
]) {
  for (const [type, action] of actions) {
    test(`standalone palette preserves the document, selection and history when ${name} is selected · ${label} · ${action}`, async ({ page }) => {
      await page.goto('/');
      await open(page, 'two-pools', xml);
      const original = await exportedXml(page);
      await item(page, 'First task Task').click();
      const nameField = page.getByRole('textbox', { name: 'Name', exact: true });
      await nameField.fill('First edit');
      await button(page, 'Save name').click();
      const firstEdit = await exportedXml(page);
      expect(firstEdit).toContain('name="First edit"');
      await nameField.fill('Second edit');
      await button(page, 'Save name').click();
      const secondEdit = await exportedXml(page);
      expect(secondEdit).toContain('name="Second edit"');
      await button(page, 'Undo').click();
      expect(await exportedXml(page)).toBe(firstEdit);
      await expect(button(page, 'Undo')).toBeEnabled();
      await expect(button(page, 'Redo')).toBeEnabled();

      await item(page, name + ' ' + kind).click();
      const selectedShape = page.getByTestId('diagram').locator(`[data-element="${id}"][data-di-key="${id}_di"]`);
      await expect(selectedShape).toHaveClass(/\bselected\b/);

      await button(page, action).click();
      await expect(page.getByRole('alert')).toContainText(`Cannot add a standalone ${action} on a collaboration diagram with multiple pools.`);
      await expect(item(page, name + ' ' + kind, true)).toBeVisible();
      await expect(selectedShape).toHaveClass(/\bselected\b/);
      await expect(page.getByRole('complementary', { name: 'Inspector' }).getByText(`${kind} · ${id}`, { exact: true })).toBeVisible();
      await expect(page.getByTestId('diagram').locator(`[data-element="${type}_1"]`)).toHaveCount(0);
      await expect(button(page, 'Undo')).toBeEnabled();
      await expect(button(page, 'Redo')).toBeEnabled();
      expect(await exportedXml(page)).toBe(firstEdit);

      await button(page, 'Undo').click();
      expect(await exportedXml(page)).toBe(original);
      await expect(button(page, 'Undo')).toBeDisabled();
      await button(page, 'Redo').click();
      expect(await exportedXml(page)).toBe(firstEdit);
      await button(page, 'Redo').click();
      expect(await exportedXml(page)).toBe(secondEdit);
      await expect(button(page, 'Redo')).toBeDisabled();
    });
  }
}

test('standalone Task and User task use the active one-pool collaboration despite an unrelated multi-pool diagram', async ({ page }) => {
  await page.goto('/');
  await open(page, 'one-pool', collaborationFixture(false));
  await expect(diagram(page)).toHaveValue('Diagram');
  await item(page, 'First pool Participant').click();
  await button(page, 'Task').click();
  await expect(item(page, 'Task Task', true)).toBeVisible();
  await item(page, 'First pool Participant').click();
  await button(page, 'User task').click();
  await expect(item(page, 'User task User Task', true)).toBeVisible();
  const { elements, references } = bpmn.parse(await exportedXml(page)).model;
  for (const id of ['Task_1', 'UserTask_1']) {
    const task = elements.findIndex(element => element.id === id);
    expect(elements[elements[task].parent].id).toBe('First');
    const shapes = references.filter(ref => ref.property === 'bpmnElement' && ref.target === task)
      .map(ref => elements[ref.owner]);
    expect(shapes.map(shape => [shape.type_name, elements[shape.parent].id])).toEqual([['bpmndi:BPMNShape', 'Plane']]);
  }
});

const separateProcessA = '<bpmn:process id="PA"><bpmn:task id="A" name="Existing A"/></bpmn:process>';
const poolShape = (pool, node) => `<bpmndi:BPMNShape id="${pool}_di" bpmnElement="${pool}" isHorizontal="true"><dc:Bounds x="100" y="100" width="780" height="180"/></bpmndi:BPMNShape>
  <bpmndi:BPMNShape id="${node}_di" bpmnElement="${node}"><dc:Bounds x="270" y="145" width="120" height="75"/></bpmndi:BPMNShape>`;
const separateDiagramA = `<bpmndi:BPMNDiagram id="DA"><bpmndi:BPMNPlane id="PlaneA" bpmnElement="CA">${poolShape('PoolA', 'A')}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`;
const separateCollaborations = (poolAttributes, extraProcess = '') => `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:separate">
  ${separateProcessA}
  <bpmn:process id="PB"><bpmn:task id="B" name="Existing B"/></bpmn:process>
  ${extraProcess}
  <bpmn:collaboration id="CA"><bpmn:participant id="PoolA" processRef="PA"/></bpmn:collaboration>
  <bpmn:collaboration id="CB"><bpmn:participant id="PoolB" ${poolAttributes}/></bpmn:collaboration>
  ${separateDiagramA}
  <bpmndi:BPMNDiagram id="DB"><bpmndi:BPMNPlane id="PlaneB" bpmnElement="CB">${poolShape('PoolB', 'B')}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

for (const [name, poolAttributes] of [
  ['bare processRef', 'processRef="PB"'],
  ['locally declared QName', 'xmlns:scope="urn:separate" processRef="scope:PB"'],
]) {
  test(`palette uses the second independent single-pool diagram · ${name}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'separate-collaborations', separateCollaborations(poolAttributes));
    await diagram(page).selectOption('DB');
    await expect(item(page, 'Existing B Task')).toBeVisible();
    const before = await exportedXml(page);

    await button(page, 'Task').click();
    await expect(item(page, 'Task Task', true)).toBeVisible();
    const afterTask = await exportedXml(page);
    await button(page, 'User task').click();
    await expect(item(page, 'User task User Task', true)).toBeVisible();
    const after = await exportedXml(page);
    const { elements, references } = bpmn.parse(after).model;
    for (const id of ['Task_1', 'UserTask_1']) {
      const index = elements.findIndex(element => element.id === id);
      expect(elements[elements[index]?.parent]?.id).toBe('PB');
      const shapes = references.filter(ref => ref.property === 'bpmnElement' && ref.target === index)
        .map(ref => elements[ref.owner]);
      expect(shapes.map(shape => [shape.type_name, elements[shape.parent].id])).toEqual([['bpmndi:BPMNShape', 'PlaneB']]);
    }
    expect(after).toContain(separateProcessA);
    expect(after).toContain(separateDiagramA);
    const authoredPool = /<bpmn:participant\b[^>]*\bid="PoolB"[^>]*\/>/;
    expect(before.match(authoredPool)?.[0]).toBeTruthy();
    expect(after.match(authoredPool)?.[0]).toBe(before.match(authoredPool)?.[0]);

    await button(page, 'Undo').click();
    expect(await exportedXml(page)).toBe(afterTask);
    await button(page, 'Undo').click();
    expect(await exportedXml(page)).toBe(before);
    await expect(button(page, 'Undo')).toBeDisabled();
    await button(page, 'Redo').click();
    expect(await exportedXml(page)).toBe(afterTask);
    await button(page, 'Redo').click();
    expect(await exportedXml(page)).toBe(after);
    await expect(button(page, 'Redo')).toBeDisabled();

    await open(page, 'separate-collaborations-reopened', after);
    await expect(item(page, 'Existing A Task')).toBeVisible();
    await expect(item(page, 'Task Task')).toHaveCount(0);
    await diagram(page).selectOption('DB');
    await expect(item(page, 'Task Task')).toBeVisible();
    await expect(item(page, 'User task User Task')).toBeVisible();
    expect(await exportedXml(page)).toBe(after);
  });
}

for (const [name, attributes, extraProcess] of [
  ['black-box pool', ''],
  ['unresolved processRef', 'processRef="Missing"'],
  ['foreign QName with a local lookalike', 'xmlns:scope="urn:foreign" processRef="scope:PB"'],
  ['duplicate local process ID', 'processRef="PB"', '<bpmn:process id="PB"/>'],
]) {
  test(`palette leaves collaboration unchanged · ${name}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'separate-collaborations-invalid', separateCollaborations(attributes, extraProcess));
    await diagram(page).selectOption('DB');
    const before = await exportedXml(page);
    await button(page, 'Task').click();
    await expect(page.getByRole('alert')).toContainText('Select a compatible process, subprocess or collaboration.');
    await expect(item(page, 'Task Task')).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await exportedXml(page)).toBe(before);
  });
}

const typedProcess = secondProcess.replace('<bpmn:process', '<bpmn:rootElement xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmn:tProcess"')
  .replace('</bpmn:process>', '</bpmn:rootElement>');
const padding = '&#32;&#9;&#10;&#13;';
const secondPlaneTag = /<bpmndi:BPMNPlane id="SecondPlane"[^>]*>/;

for (const [name, xml, ref] of [
  ['bare', fixture.replace(secondRef, 'bpmnElement="Second"'), 'Second'],
  ['local QName alias', fixture, 'scope:Second'],
  ['padded bare', fixture.replace(secondRef, `bpmnElement="${padding}Second${padding}"`), ' \t\n\rSecond \t\n\r'],
  ['padded local QName', fixture.replace(secondRef, `bpmnElement="${padding}tns:Second${padding}"`), ' \t\n\rtns:Second \t\n\r'],
  ['explicit process type', fixture.replace(secondProcess, typedProcess), 'scope:Second'],
]) {
  test(`palette creates Task on the second process plane · ${name}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'palette-scope', xml);
    await diagram(page).selectOption('SecondDiagram');
    await expect(item(page, 'B Start Event')).toBeVisible();
    const before = await exportedXml(page);

    await button(page, 'Task').click();
    await expect(item(page, 'Task Task')).toBeVisible();
    const after = await exportedXml(page);
    const { elements } = bpmn.parse(after).model;
    const task = elements.find(element => element.id === 'Task_1');
    expect(elements[task?.parent]?.id).toBe('Second');
    const shapes = elements.filter(element => element.type_name === 'bpmndi:BPMNShape' &&
      element.attributes.some(attr => attr.uri === '' && attr.name === 'bpmnElement' && attr.value === 'Task_1'));
    expect(shapes.map(shape => elements[shape.parent]?.id)).toEqual(['SecondPlane']);
    const secondPlane = elements.find(element => element.id === 'SecondPlane');
    expect(secondPlane.attributes.find(attr => attr.uri === '' && attr.name === 'bpmnElement')?.value).toBe(ref);
    expect(after.match(secondPlaneTag)?.[0]).toBe(before.match(secondPlaneTag)?.[0]);
    expect(after).toContain(firstProcess);
    expect(after).toContain(firstDiagram);

    await button(page, 'Undo').click();
    await expect(button(page, 'Undo')).toBeDisabled();
    expect(await exportedXml(page)).toBe(before);
    await button(page, 'Redo').click();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await exportedXml(page)).toBe(after);

    await open(page, 'palette-reopened', after);
    await expect(item(page, 'A Start Event')).toBeVisible();
    await expect(item(page, 'Task Task')).toHaveCount(0);
    await diagram(page).selectOption('SecondDiagram');
    await expect(item(page, 'Task Task')).toBeVisible();
    expect(await exportedXml(page)).toBe(after);
  });
}

test('plane containment rejects NBSP padding before editing', () => {
  const xml = fixture.replace(secondRef, 'bpmnElement="&#xA0;scope:Second&#xA0;"');
  const editor = bpmn.createEditor(bpmn.parse(xml));
  try {
    const before = editor.state();
    expect(() => editor.applyOnDiagram({
      type: 'create', id: 'Task_1', parent: 'Second', elementType: 'Task', x: 220, y: 220,
    }, 'SecondDiagram')).toThrow('The selected container cannot contain this element in the diagram');
    expect(editor.state()).toEqual(before);
  } finally {
    editor.dispose();
  }
});

for (const [name, xml] of [
  ['foreign shadowing', fixture.replace(secondRef, 'xmlns:scope="urn:foreign" ' + secondRef)],
  ['unresolved target', fixture.replace(secondRef, 'bpmnElement="scope:Missing"')],
  ['NBSP padding in the palette', fixture.replace(secondRef, 'bpmnElement="&#xA0;scope:Second&#xA0;"')],
  ['duplicate target ID', fixture.replace(secondProcess, secondProcess + '<bpmn:process id="Second"/>')],
  ['multiple planes', fixture.replace('</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>\n</bpmn:definitions>',
    '</bpmndi:BPMNPlane><bpmndi:BPMNPlane id="ExtraPlane" bpmnElement="First"/></bpmndi:BPMNDiagram>\n</bpmn:definitions>')],
]) {
  test(`palette leaves the document and history unchanged for ${name}`, async ({ page }) => {
    await page.goto('/');
    await open(page, 'palette-invalid', xml);
    await diagram(page).selectOption('SecondDiagram');
    await expect(item(page, 'B Start Event')).toBeVisible();
    const before = await exportedXml(page);
    await button(page, 'Task').click();
    await expect(page.getByRole('alert')).toContainText('Select a compatible process, subprocess or collaboration.');
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await exportedXml(page)).toBe(before);
  });
}

test('palette uses explicit owners in a multi-pool collaboration and subprocess drilldown', async ({ page }) => {
  const nested = await readFile(new URL('./fixtures/nested-subprocess-growth.bpmn', import.meta.url), 'utf8');
  const xml = nested.replace('</bpmn:collaboration>', '<bpmn:participant id="SecondPool"/></bpmn:collaboration>');
  await page.goto('/');
  await open(page, 'palette-containers', xml);
  await button(page, 'Pool').click();
  await expect(item(page, 'Pool Participant', true)).toBeVisible();
  await diagram(page).selectOption('Drilldown');
  await item(page, 'Expanded subprocess Sub Process').click();
  await button(page, 'Task').click();
  await expect(item(page, 'Task Task')).toBeVisible();
  await item(page, 'Move me Task').click();
  await button(page, 'Boundary event').click();
  await expect(item(page, 'Boundary event Boundary Event')).toBeVisible();
  const { elements } = bpmn.parse(await exportedXml(page)).model;
  for (const [id, parentId] of [['Participant_1', 'Collaboration'], ['Task_1', 'S'], ['BoundaryEvent_1', 'S']]) {
    const element = elements.find(element => element.id === id);
    expect(elements[element?.parent]?.id).toBe(parentId);
  }

  await diagram(page).selectOption('D');
  await item(page, 'Expanded subprocess Sub Process').click();
  await button(page, 'Task').click();
  await item(page, 'Expanded subprocess Sub Process').click();
  await button(page, 'User task').click();
  await expect(item(page, 'User task User Task', true)).toBeVisible();
  await item(page, 'Move me Task').click();
  await button(page, 'Boundary event').click();
  await expect(page.getByTestId('diagram').locator('[data-element="BoundaryEvent_2"]')).toBeVisible();
  const { elements: collaborationElements } = bpmn.parse(await exportedXml(page)).model;
  for (const id of ['Task_2', 'UserTask_1', 'BoundaryEvent_2']) {
    const element = collaborationElements.find(element => element.id === id);
    expect(collaborationElements[element?.parent]?.id).toBe('S');
  }
  const boundary = collaborationElements.find(element => element.id === 'BoundaryEvent_2');
  expect(boundary.attributes.find(attr => attr.uri === '' && attr.name === 'attachedToRef')?.value).toBe('A');
});
