import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { bpmn } from '../dist/bindings/js.mjs';

const modelUri = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const original = '確認事項 & 承認\n設計変更は追記';
const metadata = '<extensionElements><meta:text>Foreign body</meta:text><meta:payload><text>Wrapped body</text></meta:payload></extensionElements>';
const originalBody = '<text><![CDATA[確認事項 &]]> 承認<!-- keep this comment -->\n設計変更は追記</text>';
const noteDi = '<bpmndi:BPMNShape id="NoteShape" bpmnElement="Note"><dc:Bounds x="240" y="130" width="240" height="96"/></bpmndi:BPMNShape>';
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="${modelUri}" xmlns:meta="urn:annotation-metadata"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  id="Definitions" targetNamespace="urn:annotation-edit">
  <process id="Process">
    <task id="Review" name="Review request"/>
    <textAnnotation id="Note" textFormat="text/plain">${metadata}${originalBody}</textAnnotation>
  </process>
  <bpmndi:BPMNDiagram id="Diagram"><bpmndi:BPMNPlane id="Plane" bpmnElement="Process">
    <bpmndi:BPMNShape id="ReviewShape" bpmnElement="Review"><dc:Bounds x="60" y="50" width="120" height="80"/></bpmndi:BPMNShape>
    ${noteDi}
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</definitions>
`;

const areaSelectionXml = `<definitions xmlns="${modelUri}"
  xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  targetNamespace="urn:annotation-lasso">
  <process id="Process">
    <textAnnotation id="A"><text>Alpha</text></textAnnotation>
    <textAnnotation id="B"><text>Beta</text></textAnnotation>
  </process>
  <d:BPMNDiagram id="Diagram"><d:BPMNPlane id="Plane" bpmnElement="Process">
    <d:BPMNShape id="Da" bpmnElement="A"><dc:Bounds x="60" y="80" width="135" height="80"/></d:BPMNShape>
    <d:BPMNShape id="Db" bpmnElement="B"><dc:Bounds x="280" y="100" width="135" height="80"/></d:BPMNShape>
  </d:BPMNPlane></d:BPMNDiagram>
</definitions>`;

const button = (within, name) => within.getByRole('button', { name, exact: true });
const inspector = page => page.getByRole('complementary', { name: 'Inspector' });
const elements = page => page.getByRole('complementary', { name: 'Diagram elements' });
const nameField = page => inspector(page).getByRole('textbox', { name: 'Name', exact: true });
const save = page => button(inspector(page), 'Save name');
const shape = (page, id) => page.getByTestId('diagram').locator(`[data-element="${id}"]`);
const note = page => button(elements(page), 'Note Text Annotation');

async function open(page, contents = xml, name = 'annotation-edit') {
  await page.getByLabel('Open BPMN').setInputFiles({
    name: name + '.bpmn', mimeType: 'application/xml', buffer: Buffer.from(contents),
  });
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function downloadBpmn(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path(), 'utf8');
}

async function selectArea(page, start, end) {
  await button(page, 'Select area').click();
  const svg = page.getByTestId('diagram').locator('svg');
  const [from, to] = await svg.evaluate((element, points) => points.map(([x, y]) => {
    const point = new DOMPoint(x, y).matrixTransform(element.getScreenCTM());
    return [point.x, point.y];
  }), [start, end]);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

function body(contents, id = 'Note') {
  const { elements } = bpmn.parse(contents).model;
  const index = elements.findIndex(element => element.id === id);
  return elements.find(element => element.parent === index && element.uri === modelUri && element.tag === 'text')?.text;
}

async function expectVisibleBody(page, ...lines) {
  const labels = shape(page, 'Note').locator('text > tspan');
  await expect(labels).toHaveText(lines);
  for (const label of await labels.all()) await expect(label).toBeVisible();
}

for (const route of ['Inspector', 'F2']) {
  test(`${route} unchanged annotation save preserves raw BPMN, authored DI, and both history branches`, async ({ page }) => {
    await page.goto('/');
    await open(page);
    const initial = await downloadBpmn(page);
    expect(initial).toContain(originalBody);
    expect(initial).toContain(metadata);
    expect(initial).toContain(noteDi);
    expect(body(initial)).toBe(original);

    await note(page).click();
    if (route === 'F2') await note(page).press('F2');
    await expect(nameField(page).and(inspector(page).locator('textarea'))).toHaveValue(original);
    await save(page).click();
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeDisabled();
    expect(await downloadBpmn(page)).toBe(initial);

    await button(elements(page), 'Review request Task').click();
    await nameField(page).fill('First edit');
    await save(page).click();
    const first = await downloadBpmn(page);
    await nameField(page).fill('Second edit');
    await save(page).click();
    const second = await downloadBpmn(page);
    await button(page, 'Undo').click();

    await note(page).click();
    if (route === 'F2') await note(page).press('F2');
    await expect(nameField(page)).toHaveValue(original);
    await save(page).click();
    await expect(button(page, 'Undo')).toBeEnabled();
    await expect(button(page, 'Redo')).toBeEnabled();
    expect(await downloadBpmn(page)).toBe(first);
    await button(page, 'Undo').click();
    expect(await downloadBpmn(page)).toBe(initial);
    await button(page, 'Redo').click();
    expect(await downloadBpmn(page)).toBe(first);
    await button(page, 'Redo').click();
    expect(await downloadBpmn(page)).toBe(second);
  });
}

test('Inspector edits the existing multiline annotation and restores it with undo and redo', async ({ page }) => {
  await page.goto('/');
  await open(page);
  await note(page).click();
  const edited = 'Updated & ready\nFollow up';
  await nameField(page).fill(edited);
  await save(page).click();
  await expect(nameField(page)).toHaveValue(edited);
  await expectVisibleBody(page, 'Updated & ready', 'Follow up');
  const saved = await downloadBpmn(page);
  expect(body(saved)).toBe(edited);
  expect(saved).toContain(noteDi);
  expect(saved).toContain(metadata);

  await button(page, 'Undo').click();
  await expect(nameField(page)).toHaveValue(original);
  await expectVisibleBody(page, ...original.split('\n'));
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click();
  await expect(nameField(page)).toHaveValue(edited);
  await expectVisibleBody(page, 'Updated & ready', 'Follow up');
  expect(await downloadBpmn(page)).toBe(saved);
});

test('F2 loads both lines, Enter inserts a newline, and Tab reaches Save', async ({ page }) => {
  await page.goto('/');
  await open(page);
  const listedNote = note(page);
  await listedNote.click();
  await listedNote.press('F2');
  const field = nameField(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(original);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Third line');
  const edited = original + '\nThird line';
  await expect(field).toHaveValue(edited);
  await expectVisibleBody(page, ...original.split('\n'));
  await expect(button(page, 'Undo')).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(save(page)).toBeFocused();
  await page.keyboard.press('Enter');
  expect(body(await downloadBpmn(page))).toBe(edited);
});

test('area selection of another annotation abandons the previous F2 edit', async ({ page }) => {
  await page.goto('/');
  await open(page, areaSelectionXml);
  const before = await downloadBpmn(page);
  expect(body(before, 'A')).toBe('Alpha');
  expect(body(before, 'B')).toBe('Beta');
  const a = button(elements(page), 'A Text Annotation');
  const b = button(elements(page), 'B Text Annotation');
  const field = nameField(page).and(inspector(page).locator('textarea'));
  await a.click();
  await a.press('F2');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Alpha');

  await selectArea(page, [270, 90], [425, 190]);
  await expect(b).toHaveAttribute('aria-pressed', 'true');
  await expect(a).toHaveAttribute('aria-pressed', 'false');
  await expect(field).toHaveValue('Beta');
  await field.fill('');
  await a.click();
  const reselected = await field.inputValue();
  await save(page).click();

  // Raw equality covers both bodies and their authored DI.
  expect(await downloadBpmn(page)).toBe(before);
  expect(reselected).toBe('Alpha');
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(button(page, 'Redo')).toBeDisabled();
});

test('area selection of the same annotation keeps its unsaved F2 draft', async ({ page }) => {
  await page.goto('/');
  await open(page, areaSelectionXml);
  const before = await downloadBpmn(page);
  const a = button(elements(page), 'A Text Annotation');
  const b = button(elements(page), 'B Text Annotation');
  const field = nameField(page).and(inspector(page).locator('textarea'));
  await a.click();
  await a.press('F2');
  await expect(field).toBeFocused();
  await field.fill('Alpha draft\nStill local');

  await selectArea(page, [50, 70], [205, 170]);
  await expect(button(page, 'Select area')).toHaveAttribute('aria-pressed', 'false');
  await expect(a).toHaveAttribute('aria-pressed', 'true');
  await expect(b).toHaveAttribute('aria-pressed', 'false');
  // Remount the field so the assertion checks the draft held by the editor.
  await button(inspector(page), 'Simulate').click();
  await expect(field).toHaveCount(0);
  await button(inspector(page), 'Properties').click();
  await expect(field).toHaveValue('Alpha draft\nStill local');
  expect(await downloadBpmn(page)).toBe(before);
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(button(page, 'Redo')).toBeDisabled();
});

test('saves a new multiline annotation and intentionally clears it', async ({ page }) => {
  await page.goto('/');
  await open(page);
  await button(elements(page), 'Annotation').click();
  const id = 'TextAnnotation_1';
  const edited = '\n First line \nSecond line  \n';
  await expect(nameField(page)).toHaveValue('Annotation');
  await nameField(page).fill(edited);
  await save(page).click();
  expect(body(await downloadBpmn(page), id)).toBe(edited);
  await expect(nameField(page)).toHaveValue(edited);
  await nameField(page).fill('');
  await save(page).click();
  expect(body(await downloadBpmn(page), id)).toBe('');
  await expect(nameField(page)).toHaveValue('');
  await button(page, 'Undo').click();
  await expect(nameField(page)).toHaveValue(edited);
  await button(page, 'Redo').click();
  await expect(nameField(page)).toHaveValue('');
});

test('uses only the standard direct body, including when an import has a legacy name', async ({ page }) => {
  await page.goto('/');
  const legacy = xml.replace('id="Note" textFormat', 'id="Note" name="Legacy name" textFormat');
  const unusual = '<text>\n <![CDATA[First &]]>&#13;\nSecond  \n</text>';
  for (const [variant, authored, expected, parsed] of [
    ['line-endings', unusual, '\n First &\nSecond  \n', '\n First &\r\nSecond  \n'],
    ['empty-body', '<text/>', '', ''],
    ['missing-body', '', '', undefined],
  ]) {
    await open(page, legacy.replace(originalBody, authored), variant);
    const before = await downloadBpmn(page);
    expect(body(before)).toBe(parsed);
    const listedNote = button(elements(page), 'Legacy name Text Annotation');
    await listedNote.click();
    await expect(nameField(page)).toHaveValue(expected);
    await listedNote.press('F2');
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue(expected);
    await save(page).click();
    await expect(button(page, 'Undo')).toBeDisabled();
    expect(await downloadBpmn(page)).toBe(before);
  }
});

test('ordinary task Name stays an input and F2 keeps Enter-to-save', async ({ page }) => {
  await page.goto('/');
  await open(page);
  const field = nameField(page).and(inspector(page).locator('input'));
  await button(elements(page), 'Review request Task').click();
  await expect(field).toHaveValue('Review request');
  await field.fill('Inspector edit');
  await save(page).click();
  await expect(shape(page, 'Review')).toContainText('Inspector edit');

  await button(elements(page), 'Inspector edit Task').press('F2');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Inspector edit');
  await field.fill('Keyboard edit');
  await field.press('Enter');
  await expect(shape(page, 'Review')).toContainText('Keyboard edit');
});

test('Viewer has no annotation editor and shows both lines after reimport', async ({ page }) => {
  await page.goto('/');
  await open(page);
  await note(page).click();
  await save(page).click();
  const saved = await downloadBpmn(page);
  await button(page, 'Viewer').click();
  await open(page, saved, 'annotation-viewer');
  await expectVisibleBody(page, ...original.split('\n'));
  await note(page).click();
  await note(page).press('F2');
  await note(page).dblclick();
  await expect(nameField(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expectVisibleBody(page, ...original.split('\n'));
  expect(await downloadBpmn(page)).toBe(saved);
});
