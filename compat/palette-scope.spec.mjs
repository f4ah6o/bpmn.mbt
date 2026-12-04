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

test('palette uses the collaboration for Pool and the selected owners in a subprocess drilldown', async ({ page }) => {
  const xml = await readFile(new URL('./fixtures/nested-subprocess-growth.bpmn', import.meta.url), 'utf8');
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
});
